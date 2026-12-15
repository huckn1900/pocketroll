/* test/layout-stress-check.mjs — V66.1 §06 dynamic content stress.

   Every camera profile and every long film name is pushed through the rendered layout, not
   the default combination: the control bar must keep four equal columns and clipped-value
   freedom, the instrument plate and the count must stay on one line, and nothing may grow a
   page scroll. Runs in one browser session per theme; cameras and films are swapped in place
   through the app's own renderers so what is measured is what a user would see.
*/
import { spawn } from 'node:child_process';
import { chromeBin, tmpProfile } from './browser.mjs';
import { readFileSync } from 'node:fs';

const base = process.argv[2] || 'http://127.0.0.1:8123';
const port = 9471 + Math.floor(Math.random() * 40);
const proc = spawn(chromeBin(), ['--headless=new', '--disable-gpu', '--no-sandbox',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  `--user-data-dir=${tmpProfile('lstress', port)}`, `--remote-debugging-port=${port}`], { stdio: 'ignore' });

async function waitPort() {
  for (let i = 0; i < 20; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/json/list`); if (r.ok) return await r.json(); } catch {} await new Promise(r => setTimeout(r, 400)); }
  throw new Error('no devtools');
}

const fails = [];
const check = (ok, name, detail) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' → ' + detail)); if (!ok) fails.push(name); };

const CAMS = JSON.parse(readFileSync('assets/cameras.json', 'utf8')).cameras.map(c => c.id);
const FILMS = JSON.parse(readFileSync('assets/films.json', 'utf8')).films
  .sort((a, b) => (b.name || '').length - (a.name || '').length).slice(0, 6).map(f => f.id);

const MEASURE = `(async () => {
  const w = ms => new Promise(r => setTimeout(r, ms));
  await w(250);
  const R = e => e.getBoundingClientRect();
  const row = document.getElementById('v4QBar');
  const cols = [...row.children].map(c => +R(c).width.toFixed(2));
  const clip = [...row.querySelectorAll('.qv')].map(q => q.scrollWidth <= q.clientWidth + 1);
  const plate = document.querySelector('.plate');
  const count = document.getElementById('v4count') || document.querySelector('.v4count');
  const num = count ? count.querySelector('.num') : null;
  const lh = num ? (parseFloat(getComputedStyle(num).lineHeight) || 0) : 0;
  return {
    colsEqual: Math.max(...cols) - Math.min(...cols) <= 0.6,
    cols, clip: clip.every(Boolean),
    plateOneLine: plate ? plate.scrollWidth <= plate.clientWidth + 1 : true,
    countOverflow: count ? count.scrollWidth > count.clientWidth + 1 : false,
    numWrapped: num ? num.offsetHeight > 1.6 * lh : false,
    pageScroll: document.documentElement.scrollHeight <= window.innerHeight + 1,
    overflowX: document.documentElement.scrollWidth <= window.innerWidth + 1,
    focus: (document.getElementById('qFocusVal') || {}).textContent,
    iso: (document.getElementById('hudIso') || {}).textContent,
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
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });

for (const theme of ['day', 'night', 'retro']) {
  await send('Page.navigate', { url: `${base}/index.html?cam=trip35&film=gold200&${theme === 'day' ? '' : theme + '=1'}` });
  await new Promise(r => setTimeout(r, 4200));
  const badCams = [], badFilms = [];
  for (const cam of CAMS) {
    const m = await ev(`(async () => { state.cam = state.cameras.find(c => c.id === '${cam}') || state.cam;
      if (typeof v4Sync === 'function') v4Sync(); if (typeof renderCamControls === 'function') renderCamControls();
      if (typeof renderCounter === 'function') renderCounter(); if (typeof renderHud === 'function') renderHud();
      return ${MEASURE}; })()`);
    if (!m || !m.colsEqual || !m.clip || !m.plateOneLine || !m.pageScroll || !m.overflowX) badCams.push(cam + ':' + JSON.stringify(m));
  }
  check(badCams.length === 0, theme + ': all ' + CAMS.length + ' camera profiles hold the layout', badCams.slice(0, 3).join(' | '));
  for (const film of FILMS) {
    const m = await ev(`(async () => { state.film = state.films.find(f => f.id === '${film}') || state.film;
      if (typeof renderCounter === 'function') renderCounter(); if (typeof renderStrip === 'function') renderStrip();
      if (typeof renderThumb === 'function') renderThumb(); if (typeof v4Sync === 'function') v4Sync();
      return ${MEASURE}; })()`);
    if (!m || !m.colsEqual || !m.clip || !m.plateOneLine || !m.pageScroll) badFilms.push(film + ':' + JSON.stringify(m));
  }
  check(badFilms.length === 0, theme + ': six longest film names hold the layout', badFilms.slice(0, 3).join(' | '));
}

/* frames full → empty: the empty roll as a user meets it — a clean database, not state surgery */
await send('Page.navigate', { url: `${base}/index.html?cam=trip35&film=gold200&autoshot=1&shots=2` });
await new Promise(r => setTimeout(r, 5200));
const full = await ev(`(async () => { const m0 = await ${MEASURE};
  await new Promise(res => { const d = indexedDB.deleteDatabase('pocketroll-db'); d.onsuccess = d.onerror = d.onblocked = () => res(); });
  return { m0 }; })()`);
check(full && full.m0 && full.m0.colsEqual && full.m0.plateOneLine, 'two exposed frames: layout holds', JSON.stringify(full && full.m0));
await send('Page.navigate', { url: `${base}/index.html?cam=trip35&film=gold200` });
await new Promise(r => setTimeout(r, 4800));
await send('Page.navigate', { url: `${base}/index.html?cam=trip35&film=gold200&autoshot=1&shots=36` });
await new Promise(r => setTimeout(r, 62000));
const fullRoll = await ev(MEASURE);
const numTxt = await ev(`(document.querySelector('.v4count .num') || { textContent: '' }).textContent.trim()`);
check(fullRoll && fullRoll.colsEqual && !fullRoll.countOverflow && !fullRoll.numWrapped && fullRoll.plateOneLine && fullRoll.pageScroll && Number(numTxt) === 0,
  'roll walked to its last frame (count 0 of 36): layout holds', JSON.stringify({ numTxt, fullRoll }));
await send('Page.navigate', { url: `${base}/index.html?cam=trip35&film=gold200` });
await new Promise(r => setTimeout(r, 4800));
await ev(`(async () => { await new Promise(res => { const d = indexedDB.deleteDatabase('pocketroll-db'); d.onsuccess = d.onerror = d.onblocked = () => res(); }); return 1; })()`);
await send('Page.navigate', { url: `${base}/index.html?cam=trip35&film=gold200` });
await new Promise(r => setTimeout(r, 5200));
const empty = await ev(MEASURE);
check(empty && empty.colsEqual && !empty.countOverflow && !empty.numWrapped && empty.plateOneLine && empty.pageScroll, 'empty roll on clean database: layout holds', JSON.stringify(empty));

proc.kill('SIGKILL');
console.log(fails.length ? fails.length + ' FAILURES' : 'ALL GREEN — stress holds across cameras, films and frame counts');
process.exit(fails.length ? 1 : 0);