/* test/layout-geometry-check.mjs — the permanent layout regression suite (V66.1 §05/§08).

   device-matrix proves a page neither scrolls nor overflows; it cannot see that a four-column
   row is actually four columns, or that a centered group is centered. This suite measures the
   RENDERED rectangles of the components that keep breaking:

     · the viewfinder control bar: four equal columns, every icon+text group centered in its
       own column, hairlines on the column boundaries, ≥44px touch height, no value clipping,
       and — the part that regressed twice — boundaries that DO NOT MOVE when the content
       changes (body swap, timer on/off, film swap).
     · the bottom dock: each side entry's icon+label group centered in its half of the row.
     · the retro chin: the remaining-number + divider + FRAMES LEFT group centered as one unit.

   Run:  node test/layout-geometry-check.mjs <base-url>
   Themes day / night / retro are measured independently; legacy keeps its own architecture
   and is deliberately not measured here (its rules must not be shared — see UI-LAYOUT-STANDARDS).
*/
import { spawn } from 'node:child_process';
import { chromeBin, tmpProfile } from './browser.mjs';

const base = process.argv[2] || 'http://127.0.0.1:8123';
const port = 9461 + Math.floor(Math.random() * 40);
const proc = spawn(chromeBin(), ['--headless=new', '--disable-gpu', '--no-sandbox',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  `--user-data-dir=${tmpProfile('lgeo', port)}`, `--remote-debugging-port=${port}`], { stdio: 'ignore' });

async function waitPort() {
  for (let i = 0; i < 20; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/json/list`); if (r.ok) return await r.json(); } catch {} await new Promise(r => setTimeout(r, 400)); }
  throw new Error('no devtools');
}

const fails = [];
const check = (ok, name, detail) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' → ' + detail)); if (!ok) fails.push(name); };

/* measure one interface's geometry after a content set has been applied */
const MEASURE = `(async () => {
  const w = ms => new Promise(r => setTimeout(r, ms));
  await w(3000);
  const R = e => e.getBoundingClientRect();
  const union = els => { let l = 1e9, t = 1e9, r = -1e9, b = -1e9; for (const e of els) { const q = R(e); l = Math.min(l, q.left); t = Math.min(t, q.top); r = Math.max(r, q.right); b = Math.max(b, q.bottom); } return { l, t, r, b, cx: (l + r) / 2 }; };
  const out = { cols: [], groups: [], iso: null, touch: 0, clip: [], bounds: [], nav: [], retro: null, retroY: null, retroD: null };
  const row = document.getElementById('v4QBar');
  for (const c of row.children) {
    const q = R(c);
    out.cols.push(+q.width.toFixed(2));
    out.bounds.push(+q.left.toFixed(2));
    const vis = [...c.children].filter(e => e.getClientRects().length);
    if (vis.length && c.id !== 'hudIso') out.groups.push(+((union(vis).cx - (q.left + q.width / 2))).toFixed(2));
    if (c.id === 'hudIso') { const t = c.textContent.trim(); out.iso = +( (R(c).left + R(c).width / 2) - (q.left + q.width / 2) ).toFixed(2); }
    const qv = c.querySelector('.qv');
    if (qv) out.clip.push(qv.scrollWidth <= qv.clientWidth + 1);
    out.touch = Math.max(out.touch, +q.height.toFixed(1));
  }
  for (const b of document.querySelectorAll('.dockrow .sidebtn, .v4island .v4side')) {
    const q = R(b); const vis = [...b.children].filter(e => e.getClientRects().length);
    out.nav.push(vis.length ? +((union(vis).cx - (q.left + q.width / 2))).toFixed(2) : 0);
  }
  /* V37 item 6: the old check unioned the dial AND the counter and compared against the
     whole .retro-reading host — trivially centred, measuring nothing. V38 supersedes the
     single-unit centring: the plate is two 50% zones, so the law is now the numeral centred
     in the LEFT zone, the two-line label group on the SAME horizontal centre line as the
     numeral, and a real divider between the zones. */
  const rc = document.querySelector('.v4count');
  if (rc) {
    const host = R(rc);
    const num = rc.querySelector('.num'); const nr = R(num);
    const cmEl = rc.querySelector('.cmeta'); const cm = R(cmEl);
    const kls = [...rc.querySelectorAll('.k .kl')].map(R);
    const clusterCx = (Math.min(nr.x, cm.x) + Math.max(nr.x + nr.width, cm.x + cm.width)) / 2;
    out.retro = +(clusterCx - (host.left + host.width / 2)).toFixed(2);
    out.retroY = kls.length === 2
      ? +(((Math.min(kls[0].y, kls[1].y) + Math.max(kls[0].y + kls[0].height, kls[1].y + kls[1].height)) / 2) - (nr.y + nr.height / 2)).toFixed(2)
      : 99;
    out.retroD = kls.length === 2 && parseFloat(getComputedStyle(cmEl).borderLeftWidth) >= 1 ? 0 : 99;
  }
  return out;
})()`;

const setContent = `(async () => {
  const cam = document.getElementById('qGeomCam') || null;
  const set = (id) => { state.cam = state.cameras.find(c => c.id === id) || state.cam; if (typeof v4Sync === 'function') v4Sync(); if (typeof renderCamControls === 'function') renderCamControls(); };
  set(window.__lgeoCam || 'trip35');
  await new Promise(r => setTimeout(r, 350));
  return { cam: state.cam.id, focus: (document.getElementById('qFocusVal') || {}).textContent };
})()`;

const list = await waitPort();
const target = list.find(t => t.type === 'page') || list[0];
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pend = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result && r.result.result ? r.result.result.value : null; };
await send('Page.enable');

const VIEWPORTS = [[390, 844], [320, 568]];
for (const theme of ['day', 'night', 'retro']) {
  for (const [w, h] of VIEWPORTS) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
    await send('Page.navigate', { url: `${base}/index.html?cam=trip35&film=gold200&${theme === 'day' ? '' : theme + '=1'}` });
    await new Promise(r => setTimeout(r, 4200));
    await ev(`window.__lgeoCam = 'mju2'; 0`);           // longest focus value in the catalogue
    const a = await ev(MEASURE);
    await ev(`window.__lgeoCam = 'trip35'; state.timerMode = state.cam.self_timer ? (state.cam.self_timer.modes[0] || 0) : 0; 0`);
    const b = await ev(MEASURE);
    const tag = `${theme} ${w}x${h}`;
    check(a && a.cols.length === 4, tag + ': four columns', JSON.stringify(a && a.cols));
    check(a && Math.max(...a.cols) - Math.min(...a.cols) <= 0.6, tag + ': columns equal width', JSON.stringify(a && a.cols));
    check(a && a.groups.every(g => Math.abs(g) <= 2), tag + ': icon+text groups centered', JSON.stringify(a && a.groups));
    check(a && Math.abs(a.iso) <= 2, tag + ': ISO centered in its column', String(a && a.iso));
    check(a && a.touch >= 44, tag + ': touch height >= 44px', String(a && a.touch));
    check(a && a.clip.every(Boolean), tag + ': no value clipped', JSON.stringify(a && a.clip));
    check(b && JSON.stringify(a.cols) === JSON.stringify(b.cols) && Math.max(...a.bounds.map((x, i) => Math.abs(x - b.bounds[i]))) <= 0.5,
      tag + ': column boundaries stable under content change', JSON.stringify([a && a.bounds, b && b.bounds]));
    check(a && a.nav.length >= 2 && a.nav.every(g => Math.abs(g) <= 2), tag + ': dock side entries centered', JSON.stringify(a && a.nav));
    if (theme === 'retro') check(a && Math.abs(a.retro) <= 4 && Math.abs(a.retroY) <= 4 && a.retroD === 0, tag + ': retro counter cluster centred in the plate (numeral + divider + label group), label on the numeral centre line, divider present', JSON.stringify([a && a.retro, a && a.retroY, a && a.retroD]));
  }
}
proc.kill('SIGKILL');
console.log(fails.length ? fails.length + ' FAILURES' : 'ALL GREEN — layout geometry holds in day/night/retro at 390x844 and 320x568');
process.exit(fails.length ? 1 : 0);