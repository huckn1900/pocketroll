/* test/v38-check.mjs — V38 acceptance: the retro FRAMES LEFT plate rebuilt to the owner's
   reference (two 50% zones, thin centred divider at 65% inner height, tabular italic numeral
   left, two-line left-aligned FRAMES / LEFT group right, no layout jump across 36/18/09/01/00)
   and the settings exit rebuilt as a real top navigation bar (own layout space, only the body
   scrolls, DONE × ≥44×44, always visible, never overlapping a row, closes to the main screen,
   settings persist) across four themes and five widths. Writes screenshots to test/out/v38/. */
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { chromeBin, tmpProfile } from './browser.mjs';

const base = process.argv[2] || 'http://127.0.0.1:8123';
const OUT = 'test/out/v38';
mkdirSync(OUT, { recursive: true });
const port = 9410 + Math.floor(Math.random() * 60);
const proc = spawn(chromeBin(), [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  `--user-data-dir=${tmpProfile('v38', port)}`,
  `--remote-debugging-port=${port}`, 'about:blank',
], { stdio: 'ignore' });

const ok = [];
const bad = [];
const check = (cond, label, detail) => { (cond ? ok : bad).push(label); if (!cond) console.log('FAIL', label, '→', detail); };

async function waitPort() {
  for (let i = 0; i < 30; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/json/list`); if (r.ok) return await r.json(); } catch {}
    await new Promise(r => setTimeout(r, 400));
  }
  throw new Error('chrome devtools port never came up');
}
const list = await waitPort();
const target = list.find(t => t.type === 'page') || list[0];
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pend = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => {
  const p = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout: 25000 });
  return p.result && p.result.result ? p.result.result.value : undefined;
};
const shoot = async (name, clip) => {
  const params = { format: 'png' };
  if (clip) params.clip = { x: clip.x, y: clip.y, width: clip.w, height: clip.h, scale: 1 };
  const s = await send('Page.captureScreenshot', params);
  if (s.result && s.result.data) writeFileSync(`${OUT}/${name}.png`, Buffer.from(s.result.data, 'base64'));
};
const boot = async (url, w, h) => {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url });
  for (let i = 0; i < 40; i++) {
    const up = await ev(`typeof state !== 'undefined' && !!state.rollId`).catch(() => false);
    if (up) break;
    await new Promise(r => setTimeout(r, 400));
  }
  await new Promise(r => setTimeout(r, 900));
};

/* ── 1 · counter plate geometry + zoom shot ─────────────────────────────── */
await boot(`${base}/index.html?cam=trip35&film=gold200&retro=1`, 390, 844);
const geo = await ev(`(() => {
  const pl = document.querySelector('[data-theme=retro] .v4count');
  if (!pl) return { err: 'no plate' };
  const r = pl.getBoundingClientRect();
  const cs = getComputedStyle(pl);
  const num = pl.querySelector('.num'); const nr = num.getBoundingClientRect();
  const cm = pl.querySelector('.cmeta'); const cr = cm.getBoundingClientRect();
  const kls = [...pl.querySelectorAll('.k .kl')].map(k => k.getBoundingClientRect());
  const inner = r.height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  return {
    plate: { x: r.x, y: r.y, w: r.width, h: r.height },
    cols: cs.gridTemplateColumns,
    num: { cx: nr.x + nr.width / 2, cy: nr.y + nr.height / 2, w: nr.width },
    meta: { x: cr.x, right: cr.right, h: cr.height, borderLeft: getComputedStyle(cm).borderLeftWidth, dividerH: cr.height / inner },
    lines: kls.map(k => ({ x: k.x, y: k.y, w: k.width, h: k.height })),
    tabular: getComputedStyle(num).fontVariantNumeric,
    italic: getComputedStyle(num).fontStyle,
    text: num.textContent,
  };
})()`);
geo.groupCy = geo.lines && geo.lines.length === 2
  ? (Math.min(geo.lines[0].y, geo.lines[1].y) + Math.max(geo.lines[0].y + geo.lines[0].h, geo.lines[1].y + geo.lines[1].h)) / 2
  : null;
check(geo && !geo.err, 'plate present', JSON.stringify(geo));
if (geo && !geo.err) {
  const clusterL = Math.min(geo.num.cx - geo.num.w / 2, geo.meta.x);
  const clusterR = Math.max(geo.num.cx + geo.num.w / 2, geo.meta.right);
  check(Math.abs((clusterL + clusterR) / 2 - (geo.plate.x + geo.plate.w / 2)) <= 3, 'numeral + divider + label cluster centred in the plate (equal side margins)', JSON.stringify([(clusterL + clusterR) / 2, geo.plate.x + geo.plate.w / 2]));
  check(parseFloat(geo.meta.borderLeft) >= 1, 'thin divider present', geo.meta.borderLeft);
  check(Math.abs(geo.meta.dividerH - 0.72) <= 0.06, 'divider ≈72% of inner height (v68.3 fill pass)', String(geo.meta.dividerH));
  check(geo.lines.length === 2, 'FRAMES LEFT is two lines', String(geo.lines.length));
  check(geo.lines.length === 2 && Math.abs(geo.lines[0].x - geo.lines[1].x) <= 1, 'label lines left-aligned', JSON.stringify(geo.lines));
  check(geo.groupCy !== null && Math.abs(geo.groupCy - geo.num.cy) <= 4, 'numeral and label share one horizontal centre line', JSON.stringify([geo.num.cy, geo.groupCy]));
  check(/tabular/.test(geo.tabular || ''), 'numeral uses tabular figures', geo.tabular);
  check(geo.italic === 'italic', 'numeral slightly italic', geo.italic);
}
await shoot('counter-zoom', { x: geo.plate.x - 8, y: geo.plate.y - 8, w: geo.plate.w + 16, h: geo.plate.h + 16 });

/* ── 2 · digit states 36 / 18 / 09 / 01 / 00 — no layout jump ───────────── */
const widths = [];
check(geo && geo.text === '36', 'fresh roll reads 36 before any shot', JSON.stringify(geo && geo.text));
for (const shots of [18, 27, 35, 36]) {
  /* the chrome profile lives for the whole run: wipe IndexedDB so each state boots a
     fresh roll, otherwise shots accumulate and every reading is wrong */
  await ev(`indexedDB.databases().then(ds => Promise.all(ds.map(d => new Promise(res => {
    const rq = indexedDB.deleteDatabase(d.name); rq.onsuccess = rq.onerror = rq.onblocked = res;
  }))))`).catch(() => {});
  await boot(`${base}/index.html?cam=trip35&film=gold200&retro=1&autoshot=1&shots=${shots}`, 390, 844);
  const st = await ev(`(() => {
    const pl = document.querySelector('[data-theme=retro] .v4count');
    const num = pl.querySelector('.num'); const nr = num.getBoundingClientRect();
    return { text: num.textContent, w: nr.width, h: nr.height, plateH: pl.getBoundingClientRect().height };
  })()`);
  const want = String(36 - shots).padStart(2, '0');
  check(st.text === want, `counter reads ${want} after ${shots} shots`, JSON.stringify(st));
  widths.push(st);
  await shoot(`count-${want}`);
}
const wmax = Math.max(...widths.map(w => w.w)), wmin = Math.min(...widths.map(w => w.w));
check(wmax - wmin <= 1.5, 'numeral box width stable across states (no jump)', JSON.stringify([wmin, wmax]));
const hmax = Math.max(...widths.map(w => w.plateH)), hmin = Math.min(...widths.map(w => w.plateH));
check(hmax - hmin <= 1, 'plate height stable across states', JSON.stringify([hmin, hmax]));

/* ── 3 · settings top bar across the four themes ────────────────────────── */
const THEMES = [{ q: '', name: 'day' }, { q: 'night=1', name: 'night' }, { q: 'retro=1', name: 'retro' }, { q: 'legacy=1', name: 'legacy' }];
for (const th of THEMES) {
  await boot(`${base}/index.html?cam=trip35&film=gold200&${th.q}`, 390, 844);
  const open = await ev(`(async () => {
    const w = ms => new Promise(r => setTimeout(r, ms));
    const o = document.getElementById('openSettings') || document.getElementById('brSettings');
    if (!o) return { opened: false };
    o.click(); await w(700);
    return { opened: !!document.querySelector('#settingsModal.open') };
  })()`);
  check(open && open.opened, `${th.name}: settings opens`, JSON.stringify(open));
  const probes = {};
  for (const pos of ['top', 'mid', 'bottom']) {
    probes[pos] = await ev(`(async () => {
      const w = ms => new Promise(r => setTimeout(r, ms));
      const body = document.querySelector('#settingsModal .setbody');
      const nav = document.querySelector('#settingsModal .setnav');
      const btn = document.querySelector('#settingsModal .donebtn');
      if (!body || !nav || !btn) return { missing: true };
      body.scrollTop = ${pos === 'top' ? '0' : pos === 'mid' ? '(body.scrollHeight - body.clientHeight) / 2' : 'body.scrollHeight'};
      await w(350);
      const br = btn.getBoundingClientRect(); const nr = nav.getBoundingClientRect();
      const hit = document.elementFromPoint(br.x + br.width / 2, br.y + br.height / 2);
      const overlaps = [...document.querySelectorAll('#settingsModal .srow, #settingsModal .swx, #settingsModal .segopt')]
        .filter(el => {
          const r = el.getBoundingClientRect(); const bb = body.getBoundingClientRect();
          /* rows scrolled past above the scrollport report unclipped rects above the body
             box; only the visible slice of a row can visually collide with the nav */
          const v = { top: Math.max(r.top, bb.top), bottom: Math.min(r.bottom, bb.bottom), left: Math.max(r.left, bb.left), right: Math.min(r.right, bb.right) };
          if (v.bottom <= v.top || v.right <= v.left) return false;
          return !(v.bottom <= br.top || v.top >= br.bottom || v.right <= br.left || v.left >= br.right);
        }).length;
      return {
        btnW: br.width, btnH: br.height,
        onScreen: br.top >= 0 && br.bottom <= innerHeight,
        navH: nr.height, navOnScreen: nr.top >= 0 && nr.bottom <= innerHeight,
        hitOk: !!hit && (hit === btn || btn.contains(hit)),
        overlaps, scrollable: body.scrollHeight > body.clientHeight,
        scroll: Math.round(body.scrollTop),
      };
    })()`);
    const p = probes[pos];
    check(p && !p.missing, `${th.name}/${pos}: nav + body present`, JSON.stringify(p));
    if (p && !p.missing) {
      check(p.onScreen, `${th.name}/${pos}: DONE visible on screen`, JSON.stringify(p));
      check(p.navOnScreen, `${th.name}/${pos}: nav bar on screen`, JSON.stringify(p));
      check(p.btnW >= 44 && p.btnH >= 44, `${th.name}/${pos}: hit area ≥44×44`, JSON.stringify([p.btnW, p.btnH]));
      check(p.hitOk, `${th.name}/${pos}: centre point hits the button`, JSON.stringify(p));
      check(p.overlaps === 0, `${th.name}/${pos}: DONE overlaps nothing`, String(p.overlaps));
      check(p.scrollable, `${th.name}/${pos}: body scrolls`, JSON.stringify(p));
    }
    await shoot(`set-${th.name}-${pos}`);
  }
  const closed = await ev(`(async () => {
    const w = ms => new Promise(r => setTimeout(r, ms));
    document.querySelector('#settingsModal .donebtn').click(); await w(600);
    const modalGone = !document.querySelector('#settingsModal.open');
    const main = document.querySelector('[data-theme] #v4col, [data-theme=legacy] .legacyroot, body');
    return { modalGone, mainVisible: !!main && main.getBoundingClientRect().height > 0 };
  })()`);
  check(closed.modalGone && closed.mainVisible, `${th.name}: DONE returns to the camera main screen`, JSON.stringify(closed));
  const persisted = await ev(`(async () => {
    const w = ms => new Promise(r => setTimeout(r, ms));
    const o = document.getElementById('openSettings') || document.getElementById('brSettings'); o.click(); await w(600);
    const theme = document.documentElement.dataset.theme || document.body.dataset.theme;
    document.querySelector('#settingsModal .donebtn').click(); await w(400);
    return { theme };
  })()`);
  check(persisted.theme === th.name, `${th.name}: theme setting persisted across open/close`, JSON.stringify(persisted));
}

/* ── 4 · five widths: counter plate + settings exit ─────────────────────── */
for (const w of [320, 360, 390, 412, 430]) {
  await boot(`${base}/index.html?cam=trip35&film=gold200&retro=1`, w, 844);
  const c = await ev(`(() => {
    const pl = document.querySelector('[data-theme=retro] .v4count');
    const num = pl.querySelector('.num'); const nr = num.getBoundingClientRect();
    const cm = pl.querySelector('.cmeta'); const cr = cm.getBoundingClientRect();
    const kl = [...pl.querySelectorAll('.k .kl')].map(k => k.getBoundingClientRect());
    return {
      noH: document.documentElement.scrollWidth <= innerWidth + 1,
      gap: cr.x - (nr.x + nr.width),
      wrapped: kl.some(k => k.height > 20),
      clipped: kl.some(k => k.right > cr.right + 1),
    };
  })()`);
  check(c.noH, `${w}px: no horizontal overflow on retro main`, JSON.stringify(c));
  check(c.gap >= 2, `${w}px: numeral and label zone never touch`, String(c.gap));
  check(!c.wrapped && !c.clipped, `${w}px: label lines stay one line each and inside the plate`, JSON.stringify(c));
  const s = await ev(`(async () => {
    const w2 = ms => new Promise(r => setTimeout(r, ms));
    const o = document.getElementById('openSettings') || document.getElementById('brSettings'); o.click(); await w2(700);
    const body = document.querySelector('#settingsModal .setbody');
    body.scrollTop = body.scrollHeight; await w2(350);
    const btn = document.querySelector('#settingsModal .donebtn');
    const br = btn.getBoundingClientRect();
    const hit = document.elementFromPoint(br.x + br.width / 2, br.y + br.height / 2);
    return { onScreen: br.top >= 0 && br.bottom <= innerHeight, hitOk: !!hit && (hit === btn || btn.contains(hit)), w: br.width, h: br.height };
  })()`);
  check(s.onScreen && s.hitOk && s.w >= 44 && s.h >= 44, `${w}px: settings exit visible, hittable, ≥44×44`, JSON.stringify(s));
  if (w === 320 || w === 430) await shoot(`set-bottom-${w}`);
}

console.log(ok.length + ' checks passed, ' + bad.length + ' failed');
if (bad.length) { console.log('FAILED:', bad.join(' | ')); }
else console.log('V38 CHECK: ALL GREEN');
ws.close(); proc.kill('SIGKILL');
process.exit(bad.length ? 1 : 0);