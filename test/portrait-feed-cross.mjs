/* V37 item 7 — portrait-feed cross test.
 *
 * The owner's phone holds the sensor portrait, so every layout claim has to survive a
 * 720x1280 feed at many viewport heights, in all four interfaces. This suite injects a
 * real portrait MediaStream (canvas captureStream, 720x1280) into the engine's off-DOM
 * video element (window.__vfVideo, exposed by camera/camera-manager.js) and then measures
 * the structural guarantees per theme x height:
 *   · the portrait feed really reached the engine (videoWidth 720)
 *   · the page never scrolls and never overflows sideways
 *   · the finder zone owns its row: the glass stays inside its housing
 *   · legacy: plates / strip / shutter dock never overlap and the dock stays on screen
 *   · v4: the four-column control bar survives and the island stays inside the viewport
 *   · settings: the sticky exit rail is on screen after scrolling to the bottom
 * Every case also writes a screenshot under test/out/portrait-cross/ for the evidence pack.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { chromeBin, tmpProfile } from './browser.mjs';

const base = process.argv[2] || 'http://127.0.0.1:8123';
const PORT = 9471;
const OUT = 'test/out/portrait-cross';
mkdirSync(OUT, { recursive: true });
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const proc = spawn(chromeBin(), [
  '--headless=new', `--remote-debugging-port=${PORT}`,
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  `--user-data-dir=${tmpProfile('pfc', PORT)}`, '--no-first-run', '--no-default-browser-check',
], { stdio: 'ignore', detached: true });

const waitPort = async () => {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}/json/list`); return r.json(); }
    catch { await new Promise(r => setTimeout(r, 500)); }
  }
  throw new Error('devtools port never came up');
};

const list = await waitPort();
const target = list.find(t => t.type === 'page') || list[0];
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pend = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result && r.result.result ? r.result.result.value : null; };
await send('Page.enable');

const fails = [];
const check = (ok, name, detail) => { if (!ok) fails.push(name + ' · ' + detail); };

/* inject a real portrait stream and measure the structural guarantees */
const PROBE = `(async () => {
  const w = ms => new Promise(r => setTimeout(r, ms));
  await w(3000);
  const v = window.__vfVideo;
  const cv = document.createElement('canvas'); cv.width = 720; cv.height = 1280;
  const cx = cv.getContext('2d'); let t = 0;
  const draw = () => { t += 0.04; const g = cx.createLinearGradient(0, 0, 720, 1280);
    g.addColorStop(0, '#7fb2d9'); g.addColorStop(0.5, '#d9c07f'); g.addColorStop(1, '#3a3a3a');
    cx.fillStyle = g; cx.fillRect(0, 0, 720, 1280);
    cx.fillStyle = '#f4efe7'; cx.fillRect(220 + 140 * Math.sin(t), 520, 130, 130);
    requestAnimationFrame(draw); };
  requestAnimationFrame(draw);
  if (v) { v.srcObject = cv.captureStream(30); v.play().catch(() => {}); }
  await w(2500);
  const R = s => { const el = document.querySelector(s); if (!el) return null; const b = el.getBoundingClientRect();
    return { l: b.left, t: b.top, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
  const legacy = !document.getElementById('ifaceLegacy').hidden;
  const out = {
    legacy,
    feed: v ? v.videoWidth + 'x' + v.videoHeight : 'none',
    noScroll: document.documentElement.scrollHeight <= innerHeight + 1,
    noHOverflow: document.documentElement.scrollWidth <= innerWidth + 1,
    stage: R('#vfStage'), box: R(legacy ? '.vfbox' : '.vfcard'),
  };
  if (legacy) {
    out.status = R('.status'); out.strip = R('.strip'); out.dock = R('.dock');
    const ov = (a, b) => a && b && a.t < b.b - 1 && b.t < a.b - 1 && a.l < b.r - 1 && b.l < a.r - 1;
    out.zonesDisjoint = !ov(out.stage, out.status) && !ov(out.stage, out.strip) && !ov(out.status, out.strip)
      && !ov(out.strip, out.dock) && !ov(out.stage, out.dock);
    out.dockOnScreen = out.dock ? out.dock.b <= innerHeight + 1 && out.dock.t >= 0 : null;
    out.stageInBox = out.stage && out.box ? out.stage.t >= out.box.t - 1 && out.stage.b <= out.box.b + 1 : null;
  } else {
    const row = document.getElementById('v4QBar');
    out.cols = row ? [...row.children].filter(e => e.getClientRects().length).length : -1;
    out.island = R('.v4island');
    out.islandOnScreen = out.island ? out.island.b <= innerHeight + 1 : null;
    out.stageInBox = out.stage && out.box ? out.stage.t >= out.box.t - 1 && out.stage.b <= out.box.b + 1 : null;
  }
  return out;
})()`;

/* settings sticky-exit regression inside the cross matrix */
const SETNAV = `(async () => {
  const w = ms => new Promise(r => setTimeout(r, ms));
  await w(600);
  const open = document.getElementById('openSettings') || document.getElementById('brSettings');
  if (open) open.click();
  await w(700);
  const s = document.querySelector('#settingsModal .setbody'); if (!s) return { opened: false };
  s.scrollTop = s.scrollHeight; await w(400);
  const b = document.querySelector('#settingsModal .setnav .donebtn');
  const r = b ? b.getBoundingClientRect() : null;
  return { opened: true, btnVisible: !!r && r.top >= 0 && r.bottom <= innerHeight };
})()`;

const THEMES = [
  { q: '', name: 'day' }, { q: 'night=1', name: 'night' },
  { q: 'retro=1', name: 'retro' }, { q: 'legacy=1', name: 'legacy' },
];
const HEIGHTS = [640, 740, 844, 932];

for (const th of THEMES) {
  for (const h of HEIGHTS) {
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: h, deviceScaleFactor: 2, mobile: true });
    await send('Page.navigate', { url: `${base}/index.html?cam=trip35&film=gold200&${th.q}` });
    await new Promise(r => setTimeout(r, 4200));
    const tag = `${th.name} 390x${h}`;
    const a = await ev(PROBE);
    check(a && a.feed === '720x1280', tag + ': portrait feed reached the engine', String(a && a.feed));
    check(a && a.noScroll, tag + ': page does not scroll with a portrait feed', JSON.stringify(a && a.noScroll));
    check(a && a.noHOverflow, tag + ': no horizontal overflow', String(a && a.noHOverflow));
    check(a && a.stageInBox, tag + ': glass stays inside its housing', JSON.stringify(a && [a.stage, a.box]));
    if (th.name === 'legacy') {
      check(a && a.zonesDisjoint, tag + ': plates/strip/dock never overlap the feed zones', JSON.stringify(a && [a.stage, a.status, a.strip, a.dock]));
      check(a && a.dockOnScreen, tag + ': shutter dock on screen', JSON.stringify(a && a.dock));
    } else {
      check(a && a.cols === 4, tag + ': control bar keeps four columns', String(a && a.cols));
      check(a && a.islandOnScreen, tag + ': island on screen', JSON.stringify(a && a.island));
    }
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    if (shot.result && shot.result.data) {
      const { writeFileSync } = await import('node:fs');
      writeFileSync(`${OUT}/${th.name}-${h}.png`, Buffer.from(shot.result.data, 'base64'));
    }
    const sn = await ev(SETNAV);
    check(sn && sn.opened && sn.btnVisible, tag + ': settings exit rail visible at scroll bottom', JSON.stringify(sn));
  }
}

proc.kill('SIGKILL');
console.log(fails.length ? fails.join('\n') + '\n' + fails.length + ' FAILURES'
  : 'ALL GREEN — portrait feed x 4 heights x 4 interfaces holds structural layout');
process.exit(fails.length ? 1 : 0);