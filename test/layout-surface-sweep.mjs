/* test/layout-surface-sweep.mjs — V66.1 §02/§08: every secondary surface, measured as rendered.

   device-matrix proves the main screen; this sweep opens each secondary surface in all four
   interfaces and measures what the user actually sees: the sheet inside the viewport, no
   horizontal overflow inside it, no page scroll behind it, and its close control reachable.
   Surfaces: deck roll page, deck bag page, backroom, darkroom, develop, gallery (archive),
   frame detail, settings (pro + license block), manual, retro EV (retro only).
*/
import { spawn } from 'node:child_process';
import { chromeBin, tmpProfile } from './browser.mjs';

const base = process.argv[2] || 'http://127.0.0.1:8123';
const port = 9481 + Math.floor(Math.random() * 40);
const proc = spawn(chromeBin(), ['--headless=new', '--disable-gpu', '--no-sandbox',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  `--user-data-dir=${tmpProfile('lsweep', port)}`, `--remote-debugging-port=${port}`], { stdio: 'ignore' });

async function waitPort() {
  for (let i = 0; i < 20; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/json/list`); if (r.ok) return await r.json(); } catch {} await new Promise(r => setTimeout(r, 400)); }
  throw new Error('no devtools');
}

const fails = [];
const check = (ok, name, detail) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' → ' + detail)); if (!ok) fails.push(name); };

const MEASURE = `(async () => {
  const w = ms => new Promise(r => setTimeout(r, ms));
  await w(700);
  const R = e => e.getBoundingClientRect();
  const open = document.querySelector('.modal.open');
  if (!open) return { open: false };
  const sheet = open.querySelector('.sheet') || open;
  const q = R(sheet);
  const vh = window.innerHeight, vw = window.innerWidth;
  let minTap = 999;
  for (const b of sheet.querySelectorAll('button, [role=button], input')) {
    if (!b.getClientRects().length) continue;
    const r = R(b); minTap = Math.min(minTap, Math.min(r.width, r.height));
  }
  let hOverflow = false;
  for (const e of sheet.querySelectorAll('*')) {
    const ox = getComputedStyle(e).overflowX;
    /* only truly spilling content counts: scroll containers scroll by design and
       ellipsised names are the approved truncation (UI-LAYOUT-STANDARDS) */
    if (ox === 'visible' && e.scrollWidth > e.clientWidth + 2) { hOverflow = true; break; }
  }
  const close = sheet.querySelector('.closebtn, [data-close]');
  let closeHits = false;
  if (close) {
    const cr = R(close);
    const hit = document.elementFromPoint(cr.left + cr.width / 2, cr.top + cr.height / 2);
    closeHits = !!hit && (hit === close || close.contains(hit));
  }
  return {
    open: true, id: open.id,
    fits: q.top >= -1 && q.bottom <= vh + 1,
    top: +q.top.toFixed(1), bottom: +q.bottom.toFixed(1), vh,
    hOverflow,
    pageScroll: document.documentElement.scrollHeight <= vh + 1,
    closeReachable: close ? R(close).top >= -1 && R(close).bottom <= vh + 1 : false,
    closeHits,
    minTap: minTap === 999 ? null : +minTap.toFixed(1),
  };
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
await send('Runtime.enable');
const errs = [];
await send('Runtime.addBinding', { name: '__lgeoErr' });
await send('Runtime.evaluate', { expression: `window.addEventListener('error', e => window.__lgeoErr && window.__lgeoErr(String(e.message))); 0` });
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__lgeoErrs = []; window.addEventListener('error', e => window.__lgeoErrs.push(String(e.message)));` });
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });

const SURFACES = [
  ['main', ''],
  ['deck-roll', 'page=roll'],
  ['deck-bag', 'page=bag'],
  ['backroom', 'page=backroom'],
  ['darkroom', 'page=darkroom'],
  ['develop', 'page=develop'],
  ['gallery', 'page=gallery'],
  ['settings', 'page=settings'],
  ['manual', 'page=manual'],
];

for (const theme of ['day', 'night', 'retro', 'legacy']) {
  for (const [name, q] of SURFACES) {
    const url = `${base}/index.html?cam=trip35&film=gold200&autoshot=1&shots=2&${theme === 'day' ? '' : theme + '=1'}${q ? '&' + q : ''}`;
    await send('Page.navigate', { url });
    await new Promise(r => setTimeout(r, 5000));
    if (name === 'main') { const m = await ev(MEASURE.replace('const open = document.querySelector(\'.modal.open\');', 'const open = null;')); check(m && m.open === false, theme + ': main shows no modal', JSON.stringify(m)); continue; }
    let m = await ev(MEASURE);
    if (name === 'gallery') { /* archive empty on a fresh origin: the empty state must still fit */ }
    const tag = `${theme} ${name}`;
    check(m && m.open, tag + ': surface opens', JSON.stringify(m));
    if (m && m.open) {
      check(m.fits, tag + ': sheet inside viewport', JSON.stringify({ top: m.top, bottom: m.bottom, vh: m.vh }));
      check(!m.hOverflow, tag + ': no horizontal overflow inside sheet', '');
      check(m.pageScroll, tag + ': no page scroll behind sheet', '');
      check(m.closeReachable && m.closeHits, tag + ': close control reachable and hit-testable', JSON.stringify({ reach: m.closeReachable, hits: m.closeHits }));
      check(m.minTap === null || m.minTap >= 24, tag + ': touch floor (informational 24)', String(m.minTap));
    }
  }
  /* frame detail and retro EV need in-page opens */
  await send('Page.navigate', { url: `${base}/index.html?cam=trip35&film=gold200&autoshot=1&shots=2&${theme === 'day' ? '' : theme + '=1'}` });
  await new Promise(r => setTimeout(r, 5200));
  const fm = await ev(`(async () => { const i = state.frames.length - 1;
    if (i >= 0 && typeof openFrameDetail === 'function') openFrameDetail({ kind: 'camera', i });
    await new Promise(r => setTimeout(r, 600)); return ${MEASURE}; })()`);
  check(fm && fm.open && fm.fits && !fm.hOverflow, theme + ' frame-detail: sheet fits, no overflow', JSON.stringify(fm));
  if (theme === 'retro') {
    const em = await ev(`(async () => { $('retroEVModal').classList.add('open'); await new Promise(r => setTimeout(r, 500)); return ${MEASURE}; })()`);
    check(em && em.open && em.fits && !em.hOverflow, 'retro EV modal: sheet fits, no overflow', JSON.stringify(em));
  }
  const r = await ev(`(window.__lgeoErrs || []).join(' | ')`);
  check(!r, theme + ': no page errors during sweep', String(r));
}

proc.kill('SIGKILL');
console.log(fails.length ? fails.length + ' FAILURES' : 'ALL GREEN — every secondary surface fits in all four interfaces');
process.exit(fails.length ? 1 : 0);