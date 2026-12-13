/* viewport-stress: the regression the matrix cannot see — a viewport that CHANGES while the
   page is live (Android toolbar collapsing/expanding, rotation) and text that is larger than
   the design assumes (OS font scaling). Each step resizes the emulated viewport, optionally
   inflates every computed font size (the OS font-scale proxy: Chrome's font scaling multiplies
   computed sizes the same way), lets the rAF layout loop settle, then asserts the three
   regions still do not intersect and nothing spills out of its own box.
   usage: node test/viewport-stress.mjs <baseUrl>                                          */
import { spawn } from 'node:child_process';
import { chromeBin, tmpProfile } from './browser.mjs';

const base = process.argv[2];
if (!base) { console.error('usage: node test/viewport-stress.mjs <baseUrl>'); process.exit(2); }

const STEPS = [
  { w: 390, h: 844, zoom: 1.0,  label: '390x844 baseline' },
  { w: 390, h: 844, zoom: 1.3,  label: '390x844 font-scale 1.3' },
  { w: 390, h: 640, zoom: 1.3,  label: '390x640 toolbar expanded + font-scale' },
  { w: 390, h: 900, zoom: 1.3,  label: '390x900 toolbar collapsed + font-scale' },
  { w: 375, h: 557, zoom: 1.3,  label: '375x557 short + font-scale' },
  { w: 320, h: 568, zoom: 1.3,  label: '320x568 smallest + font-scale' },
  { w: 844, h: 390, zoom: 1.3,  label: '844x390 landscape + font-scale' },
  { w: 390, h: 480, zoom: 1.0,  label: '390x480 fallback-scroll valve' },
];

const CHECK = `(() => {
  const r = e => e.getBoundingClientRect();
  const hit = (a, b) => { const x = r(a), y = r(b); return !(x.right <= y.left + .5 || y.right <= x.left + .5 || x.bottom <= y.top + .5 || y.bottom <= x.top + .5); };
  const band = document.querySelector('.v4band'), isl = document.querySelector('.v4island');
  const ins = document.getElementById('v4instr'), sh = document.getElementById('shutter');
  const ov = [];
  if (band && isl && hit(band, isl)) ov.push('band-island');
  if (ins && isl && hit(ins, isl)) ov.push('instr-island');
  const bandScroll = band ? ['auto','scroll'].includes(getComputedStyle(band).overflowY) : false;
  if (ins && band && ins.scrollHeight > band.clientHeight + 2 && !bandScroll) ov.push('instr-spill');
  if (ins && sh && hit(ins, sh)) ov.push('instr-shutter');
  const s = r(document.getElementById('vfStage'));
  const bar = document.querySelector('#v4instr .bar');
  return {
    ov,
    noScroll: document.documentElement.scrollHeight <= innerHeight + 2,
    stripH: Math.round(r(document.querySelector('.v4stripwrap')).height),
    stage: [Math.round(s.width), Math.round(s.height)],
    aspect: +(s.width / s.height).toFixed(3),
    barIn: bar ? (r(bar).bottom <= r(ins).bottom + 1 || bandScroll) : false,
  };
})()`;

const inflateExpr = z => `(z => { [...document.querySelectorAll('body *')].forEach(e => {
  const fs = parseFloat(getComputedStyle(e).fontSize); if (fs > 1) e.style.fontSize = (fs * z) + 'px'; }); return 'ok'; })(${z})`;

const chrome = chromeBin();
const port = 9411 + Math.floor(Math.random() * 60);
const proc = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox',
  `--user-data-dir=${tmpProfile('vs', port)}`, `--remote-debugging-port=${port}`,
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], { stdio: 'ignore', detached: true });

async function waitPort() {
  for (let i = 0; i < 20; i++) { try { const res = await fetch(`http://127.0.0.1:${port}/json/list`); if (res.ok) return await res.json(); } catch {} await new Promise(r => setTimeout(r, 400)); }
  throw new Error('no devtools');
}
const list = await waitPort();
const target = list.find(t => t.type === 'page') || list[0];
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pend = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Page.enable'); await send('Runtime.enable');

let fails = 0;
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
await send('Page.navigate', { url: `${base}?cam=trip35&film=gold200&autoshot=1&shots=3` });
await new Promise(r => setTimeout(r, 4000));

for (const [i, st] of STEPS.entries()) {
  await send('Emulation.setDeviceMetricsOverride', { width: st.w, height: st.h, deviceScaleFactor: 3, mobile: true });
  if (st.zoom !== 1) await send('Runtime.evaluate', { expression: inflateExpr(st.zoom) });
  await new Promise(r => setTimeout(r, 1600));   /* the rAF layout loop converges within a frame or two */
  const res = await send('Runtime.evaluate', { expression: CHECK, returnByValue: true });
  const v = res.result?.result?.value || { err: res.exceptionDetails?.exception?.description || res.exceptionDetails?.text || JSON.stringify(res).slice(0, 300) };
  const valve = st.h <= 500;   /* the deliberate scroll valve: overlapping is the only failure here */
  const ok = (v.ov || ['err']).length === 0 && (valve || v.noScroll) && (v.stripH ?? 0) >= 100 && v.barIn === true;
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${st.label} → ${JSON.stringify(v)}`);
}
console.log(fails ? `\n${fails} STEP(S) FAILED` : '\nALL STEPS PASS · regions independent under resize and font scaling');
proc.kill();
process.exit(fails ? 1 : 0);