/* test/retro-acceptance.mjs — POCKETROLL V4.6.1 §6: the retro-theme acceptance suite.

   node test/retro-acceptance.mjs <baseUrl>        e.g. http://127.0.0.1:8123/index.html

   Runs its own headless chrome (the launch pattern is copied from test/device-matrix.mjs;
   only the processes this script spawns are ever killed) and records every check as a
   pass/fail row with measurements in test/out/retro-acceptance.json. Screenshots land in
   test/out/. The suite never touches product code — when a check fails because of the
   product layout it reports the measurement instead of weakening the check.

   Checks:
     1. theme persistence   Settings → RETRO writes localStorage 'pocketroll-appearance'
                            === 'retro'; a SECOND fresh navigate (new document, no ?retro=1)
                            restores data-theme="retro" via the head script and the
                            #segTheme retro option carries .on.
     2. EV bodies           renderCamControls enables #retroEV only for a body whose
                            profile declares ev_comp: contaxt2 → enabled, trip35 → disabled.
                            Pro-tier bodies can be gated on the free web line; when ?cam=
                            fails to load, the profile is injected directly and the report
                            says so.
     3. EV neutrality       day → retro → night never moves state.ev or the engine's EV.
     4. rolls               empty / partial / completed: #counter text and .v4count
                            readability in retro; the completed roll's develop flow reaches
                            the archive (galleryModal cards / archive records ≥ 1).
     5. Frame Detail        opens from a strip-frame click in retro (#frameModal.open) and
                            closes again through its own close button.
     6. long names          .v4row .v never overflows its column in retro: cam=contaxt2 &
                            film=portra400 as specced, plus the two longest names in
                            assets/films.json and the longest camera display name.
     7. short screen        320×568 retro: no page scroll, qrow visible, island in view,
                            screenshot test/out/retro-accept-320.png. */
import { spawn, execFile } from 'node:child_process';
import { chromeBin, tmpProfile } from './browser.mjs';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';

const base = process.argv[2];
if (!base) { console.error('usage: node test/retro-acceptance.mjs <baseUrl>'); process.exit(2); }

const WAIT_MS = Number(process.env.WAIT_MS || 4200); /* boot + fake-feed settle per navigation */
const OUT = 'test/out';
mkdirSync(OUT, { recursive: true });

/* ── the browser: same launch pattern as test/device-matrix.mjs ── */
const chrome = chromeBin();
const port = 9433 + Math.floor(Math.random() * 60);
const proc = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox',
  `--user-data-dir=${tmpProfile('ra', port)}`, `--remote-debugging-port=${port}`,
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], { stdio: 'ignore', detached: true });

async function waitPort() {
  for (let i = 0; i < 20; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/json/list`); if (r.ok) return await r.json(); } catch {} await new Promise(r => setTimeout(r, 400)); }
  throw new Error('no devtools');
}
const list = await waitPort();
const target = list.find(t => t.type === 'page') || list[0];
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pend = new Map(); const exceptions = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') exceptions.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
};
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Page.enable');
await send('Runtime.enable');

const sleep = ms => new Promise(r => setTimeout(r, ms));
/* every expression returns JSON.stringify(...); this parses it, or surfaces the exception */
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  const ex = r.result && r.result.exceptionDetails;
  const raw = (r.result && r.result.result) || r.result;
  const val = raw && typeof raw.value !== 'undefined' ? raw.value : raw;
  if (ex) return { __error: (ex.exception && ex.exception.description) || ex.text || String((raw && raw.description) || raw) };
  if (typeof val === 'string') { try { return JSON.parse(val); } catch { return val; } }
  return val;
}
let navCount = 0;
async function navigate(query) {
  /* query arrives as '?a=b&c=d' or '' — the cache-buster always joins with & */
  const qs = [String(query || '').replace(/^\?/, ''), `_cb=ra${++navCount}`].filter(Boolean).join('&');
  await send('Page.navigate', { url: `${base}?${qs}` });
  await sleep(WAIT_MS);
}
async function viewport(w, h, dpr, insets) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile: true });
  await send('Emulation.setSafeAreaInsetsOverride', { insets }).catch(() => {});
}
const IPHONE_PORTRAIT = { top: 50, bottom: 34, left: 0, right: 0 }; /* same emulation the matrix uses */
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  const data = r.result && r.result.data;
  if (!data) return null;
  const p = `${OUT}/${name}`;
  writeFileSync(p, Buffer.from(data, 'base64'));
  return p;
}

/* ── the report ── */
const checks = [];
const notes = [];
function check(name, pass, measure, note) {
  const row = { check: name, pass: !!pass, measure: measure === undefined ? null : measure };
  if (note) row.note = note;
  checks.push(row);
  console.log(`${row.pass ? 'PASS' : 'FAIL'}  ${name}` + (measure !== undefined ? `  ${JSON.stringify(measure)}` : '') + (note ? `  · ${note}` : ''));
  return !!row.pass;
}

/* in-page measurement snippets */
const COUNT_READ_EXPR = `(() => {
  const count = document.getElementById('v4count') || document.querySelector('.v4count');
  if (!count) return JSON.stringify({ error: 'no .v4count element' });
  const num = count.querySelector('.num') || document.getElementById('counter');
  const r = count.getBoundingClientRect();
  const lh = parseFloat(getComputedStyle(num).lineHeight) || 0;
  return JSON.stringify({
    theme: document.documentElement.getAttribute('data-theme') || 'day',
    visible: r.width > 0 && r.height > 0 && r.top >= -2 && r.bottom <= innerHeight + 2,
    scrollW: count.scrollWidth, clientW: count.clientWidth,
    noXOverflow: count.scrollWidth <= count.clientWidth + 1,
    counterText: (document.getElementById('counter') || {}).textContent,
    numText: (num.textContent || '').trim(),
    numOffsetH: num.offsetHeight, numLH: lh,
    numOneLine: num.offsetHeight <= 1.6 * lh,
    numFontPx: parseFloat(getComputedStyle(num).fontSize),
    state: { frames: state.frames.length, developed: !!state.developed, shotsLeft: state.shotsLeft, rollId: state.rollId }
  });
})()`;
const V_ROWS_EXPR = `(() => JSON.stringify([...document.querySelectorAll('.v4row .v')].map(el => ({
  id: el.id || el.className, text: (el.textContent || '').trim(),
  scrollW: el.scrollWidth, clientW: el.clientWidth, over: el.scrollWidth > el.clientWidth + 1
}))))()`;

let exitCode = 0;
try {
  await viewport(390, 844, 3, IPHONE_PORTRAIT);

  /* ── 1. theme persistence: Settings → RETRO, then a fresh document without ?retro=1 ── */
  await navigate('?cam=trip35&film=gold200');
  const before = await evaluate(`JSON.stringify({ ls: localStorage.getItem('pocketroll-appearance'), theme: document.documentElement.getAttribute('data-theme') || 'day' })`);
  await evaluate(`document.getElementById('openBackroom').click(); '1'`); await sleep(420);
  await evaluate(`document.getElementById('brSettings').click(); '1'`); await sleep(420);
  const seg = await evaluate(`(() => { const b = document.querySelector('#segTheme .segopt[data-th="retro"]'); const r = b.getBoundingClientRect(); return JSON.stringify({ w: Math.round(r.width), h: Math.round(r.height), inSettings: !!b.closest('#settingsModal'), sheetOpen: document.getElementById('settingsModal').classList.contains('open') }); })()`);
  await evaluate(`document.querySelector('#segTheme .segopt[data-th="retro"]').click(); '1'`); await sleep(300);
  const afterClick = await evaluate(`JSON.stringify({ ls: localStorage.getItem('pocketroll-appearance'), theme: document.documentElement.getAttribute('data-theme') || 'day' })`);
  check('theme.persistence.settingsWrite', afterClick.ls === 'retro' && afterClick.theme === 'retro', { before, afterClick, seg });
  await shot('retro-accept-settings-retro.png');
  /* a SECOND navigation — a fresh document in the same browser, not a reload of the evaluated
     context — to the base URL without ?retro=1: only the head script can restore the theme */
  await navigate('');
  const restored = await evaluate(`JSON.stringify({ theme: document.documentElement.getAttribute('data-theme') || 'day', segOn: (document.querySelector('#segTheme .segopt[data-th="retro"]') || { className: '' }).className, ls: localStorage.getItem('pocketroll-appearance') })`);
  check('theme.persistence.restoreOnFreshNavigate', restored.theme === 'retro' && /\bon\b/.test(restored.segOn), { restored, note: 'fresh Page.navigate, no ?retro=1 in the URL' });

  /* ── 2. EV bodies: #retroEV follows the profile's ev_comp declaration ── */
  await navigate('?cam=contaxt2&film=gold200&retro=1');
  let evA = await evaluate(`JSON.stringify({ camId: state.cam ? state.cam.id : null, hasEvComp: !!(state.cam && state.cam.ev_comp), disabled: (document.getElementById('retroEV') || {}).disabled })`);
  let injectedA = false;
  if (evA.camId !== 'contaxt2') {
    injectedA = true;
    notes.push('EV bodies: ?cam=contaxt2 did not load via URL (Contax T2 is a Pro body; the free web line refuses it at loadCamera). Profile injected directly per the task: state.cam = state.cameras.find(c=>c.id===\'contaxt2\'); renderCamControls();');
    await evaluate(`state.cam = state.cameras.find(c => c.id === 'contaxt2'); renderCamControls(); '1'`);
    evA = await evaluate(`JSON.stringify({ camId: state.cam ? state.cam.id : null, hasEvComp: !!(state.cam && state.cam.ev_comp), disabled: (document.getElementById('retroEV') || {}).disabled })`);
  }
  check('evBodies.contaxt2.enabled', evA.camId === 'contaxt2' && evA.hasEvComp === true && evA.disabled === false, { ...evA, loadedViaUrl: !injectedA });
  await navigate('?cam=trip35&film=gold200&retro=1');
  const evB = await evaluate(`(() => { renderCamControls(); const rd = document.getElementById('retroEV'); return JSON.stringify({ camId: state.cam ? state.cam.id : null, hasEvComp: !!(state.cam && state.cam.ev_comp), disabled: rd.disabled, dialText: (document.getElementById('retroEVValue') || {}).textContent }); })()`);
  check('evBodies.trip35.disabled', evB.camId === 'trip35' && evB.hasEvComp === false && evB.disabled === true, evB);

  /* ── 3. EV appearance neutrality: day → retro → night never moves the exposure ── */
  await navigate('?cam=contaxt2&film=gold200&retro=1');
  await evaluate(`state.cam = state.cameras.find(c => c.id === 'contaxt2'); renderCamControls(); applyEV(1.5); '1'`);
  const ev0 = await evaluate(`JSON.stringify({ stateEv: state.ev, engineEv: engine ? engine.ev : null })`);
  const steps = [];
  for (const t of ['day', 'retro', 'night']) {
    await evaluate(`document.querySelector('#segTheme .segopt[data-th="${t}"]').click(); '1'`);
    await sleep(250);
    steps.push(await evaluate(`JSON.stringify({ clicked: '${t}', theme: document.documentElement.getAttribute('data-theme') || 'day', stateEv: state.ev, engineEv: engine ? engine.ev : null })`));
  }
  check('evAppearance.neutrality', steps.length === 3
    && steps.every(s => s.theme === s.clicked && s.stateEv === ev0.stateEv && s.engineEv === ev0.engineEv),
    { seeded: ev0, steps });

  /* ── 4. rolls: empty / partial / completed, counter + .v4count readability in retro ── */
  await navigate('?cam=trip35&film=gold200&retro=1');
  const emptyCount = await evaluate(COUNT_READ_EXPR);
  check('rolls.empty.counterReadable', emptyCount.theme === 'retro' && emptyCount.counterText === '36'
    && emptyCount.state && emptyCount.state.frames === 0
    && emptyCount.visible && emptyCount.noXOverflow && emptyCount.numOneLine, emptyCount);
  await shot('retro-accept-roll-empty.png');

  await navigate('?cam=trip35&film=gold200&autoshot=1&shots=2&retro=1');
  await sleep(1600); /* autoshot fires at 900ms; two captures land, then settle */
  const partialCount = await evaluate(COUNT_READ_EXPR);
  check('rolls.partial.counterReadable', partialCount.theme === 'retro' && partialCount.counterText === '34'
    && partialCount.state && partialCount.state.frames === 2
    && partialCount.visible && partialCount.noXOverflow && partialCount.numOneLine, partialCount);
  await shot('retro-accept-roll-partial.png');

  /* ── 5. Frame Detail opens in retro from a strip-frame click and closes ── */
  const clickInfo = await evaluate(`(() => {
    const lat = [...document.querySelectorAll('#stripFrames .frame.latent')];
    const el = lat[lat.length - 1] || document.querySelectorAll('#stripFrames .frame')[0];
    if (!el) return JSON.stringify({ error: 'no strip frames' });
    el.click();
    return JSON.stringify({ clicked: el.className, latentFrames: lat.length });
  })()`);
  await sleep(500);
  const fd = await evaluate(`JSON.stringify({ open: document.getElementById('frameModal').classList.contains('open'), state: (document.getElementById('fdState') || {}).textContent, no: (document.getElementById('fdNo') || {}).textContent, theme: document.documentElement.getAttribute('data-theme') || 'day' })`);
  check('frameDetail.opensInRetro', fd.open === true && fd.theme === 'retro' && fd.state === 'LATENT', { clickInfo, fd });
  await shot('retro-accept-framedetail.png');
  await evaluate(`document.getElementById('fdClose').click(); '1'`); await sleep(500);
  const fdClosed = await evaluate(`JSON.stringify({ open: document.getElementById('frameModal').classList.contains('open') })`);
  check('frameDetail.closes', fdClosed.open === false, fdClosed);

  /* ── 4c. completed roll: 36 exposures + dev=1 → the archive ── */
  await navigate('?cam=trip35&film=gold200&autoshot=1&shots=36&dev=1&retro=1');
  let poll = null;
  for (let t = 0; t < 64; t++) { /* up to ~32s: 36 captures, the 4-phase tank, archive + sheet */
    poll = await evaluate(`JSON.stringify({ developed: !!state.developed, rolls: state.rolls.length, frames: state.frames.length, counter: (document.getElementById('counter') || {}).textContent })`);
    if (poll.developed && poll.rolls >= 1) break;
    await sleep(500);
  }
  const completedCount = await evaluate(COUNT_READ_EXPR);
  check('rolls.completed.counterReadable', completedCount.theme === 'retro' && completedCount.counterText === '00'
    && completedCount.state && completedCount.state.frames === 36 && completedCount.state.developed === true
    && completedCount.visible && completedCount.noXOverflow && completedCount.numOneLine,
    { counter: completedCount, poll });
  await evaluate(`document.getElementById('openDarkroom').click(); '1'`); await sleep(420);
  await evaluate(`document.getElementById('drArch').click(); '1'`); await sleep(500);
  const arch = await evaluate(`JSON.stringify({ open: document.getElementById('galleryModal').classList.contains('open'), cards: document.querySelectorAll('#archive .roll-card').length, stateRolls: state.rolls.length })`);
  check('rolls.completed.reachesArchive', arch.open === true && arch.cards >= 1 && poll && poll.developed === true && poll.rolls >= 1, { arch, poll });
  await shot('retro-accept-archive.png');
  await evaluate(`document.getElementById('galleryModal').classList.remove('open'); '1'`); await sleep(450);
  await shot('retro-accept-roll-completed.png');

  /* ── 6. long names in retro: .v4row .v never overflows its column ── */
  const films = JSON.parse(readFileSync(new URL('../assets/films.json', import.meta.url), 'utf8')).films;
  const cams = JSON.parse(readFileSync(new URL('../assets/cameras.json', import.meta.url), 'utf8')).cameras;

  /* 6a — as specced: cam=contaxt2 & film=portra400 (the Pro body injected when the free
        web line refuses it; portra400 is free and loads through the URL) */
  await navigate('?cam=contaxt2&film=portra400&retro=1');
  const st6a = await evaluate(`JSON.stringify({ camId: state.cam ? state.cam.id : null, filmId: state.film ? state.film.id : null })`);
  let inj6a = st6a.camId !== 'contaxt2';
  if (inj6a) {
    notes.push('long names: ?cam=contaxt2 refused by the free web line (Pro body) — injected state.cam directly + renderHud(); film=portra400 is free and loaded via URL.');
    await evaluate(`state.cam = state.cameras.find(c => c.id === 'contaxt2'); renderHud(); '1'`);
  }
  const rows6a = await evaluate(V_ROWS_EXPR);
  check('longNames.contaxt2_portra400', st6a.filmId === 'portra400' && rows6a.length >= 2 && rows6a.every(r => !r.over),
    { filmId: st6a.filmId, camId: st6a.camId, injectedCam: inj6a, rows: rows6a });

  /* 6b/6c — the two longest names in assets/films.json (both Pro stocks: the free web
           line's boot gate refuses them by URL, so the profile is injected for the check) */
  const longest = [...films].sort((a, b) => b.name.length - a.name.length || a.id.localeCompare(b.id)).slice(0, 2);
  for (const [ix, f] of longest.entries()) {
    await navigate(`?cam=trip35&film=${encodeURIComponent(f.id)}&retro=1`);
    const st = await evaluate(`JSON.stringify({ filmId: state.film ? state.film.id : null, filmText: (document.getElementById('filmLine') || {}).textContent })`);
    const gated = st.filmId !== f.id;
    if (gated) {
      notes.push(`long names: ?film=${f.id} ("${f.name}", Pro tier) refused by the free web line boot gate — injected state.film + applyFilm() to place the longest name on the plate for the overflow check.`);
      await evaluate(`state.film = state.films.find(x => x.id === '${f.id}'); applyFilm(state.film); '1'`);
    }
    const rows = await evaluate(V_ROWS_EXPR);
    check(`longNames.${f.id}`, rows.length >= 2 && rows.every(r => !r.over),
      { name: f.name, nameLen: f.name.length, loadedViaUrl: !gated, rows });
  }

  /* 6d — the longest camera display name (a free body, so it loads through the URL) */
  const longCam = cams.map(c => ({ id: c.id, disp: (c.plate || c.model || '').toUpperCase(), tier: c.tier }))
    .sort((a, b) => b.disp.length - a.disp.length)[0];
  await navigate(`?cam=${longCam.id}&film=gold200&retro=1`);
  const st6d = await evaluate(`JSON.stringify({ camId: state.cam ? state.cam.id : null, camText: (document.getElementById('camModel') || {}).textContent })`);
  const rows6d = await evaluate(V_ROWS_EXPR);
  check(`longNames.camera_${longCam.id}`, st6d.camId === longCam.id && rows6d.every(r => !r.over),
    { display: longCam.disp, tier: longCam.tier, camText: st6d.camText, rows: rows6d });

  /* ── 7. short screen: 320×568 retro ── */
  await viewport(320, 568, 2, IPHONE_PORTRAIT);
  await navigate('?cam=trip35&film=gold200&retro=1');
  const short = await evaluate(`(() => {
    const de = document.documentElement;
    const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top >= -2 && r.bottom <= innerHeight + 2 && r.left >= -2 && r.right <= innerWidth + 2; };
    const q = document.querySelector('.v4qrow'), isl = document.querySelector('.v4island');
    const qr = q && q.getBoundingClientRect(), ir = isl && isl.getBoundingClientRect();
    return JSON.stringify({
      scrollH: de.scrollHeight, innerH: innerHeight, scrollY: window.scrollY,
      noScroll: de.scrollHeight <= innerHeight + 2,
      qrowVisible: q ? vis(q) : false,
      qrowRect: qr ? { t: Math.round(qr.top), b: Math.round(qr.bottom), h: Math.round(qr.height) } : null,
      islandInView: isl ? vis(isl) : false,
      islandRect: ir ? { t: Math.round(ir.top), b: Math.round(ir.bottom) } : null
    });
  })()`);
  check('shortScreen.320x568.retro', short.noScroll === true && short.qrowVisible === true && short.islandInView === true, short);
  const shot320 = await shot('retro-accept-320.png');
  check('shortScreen.screenshot', !!shot320, { path: shot320 });
} catch (e) {
  exitCode = 1;
  checks.push({ check: 'suite.fatal', pass: false, measure: { error: String((e && e.stack) || e) } });
  console.error('FATAL:', e && e.stack || e);
}

/* ── the report: per-check rows, notes, screenshots, page exceptions ── */
const passed = checks.filter(c => c.pass).length;
const failed = checks.length - passed;
if (failed && exitCode === 0) exitCode = 1;
const report = {
  suite: 'retro-acceptance',
  spec: 'POCKETROLL V4.6.1 §6 — three-theme regression',
  baseUrl: base,
  generatedAt: new Date().toISOString(),
  summary: { total: checks.length, passed, failed },
  notes,
  screenshots: checks.map(c => c.measure && c.measure.path).filter(Boolean),
  pageExceptions: exceptions.slice(0, 20),
  checks,
};
const jsonPath = `${OUT}/retro-acceptance.json`;
writeFileSync(jsonPath, JSON.stringify(report, null, 2));
console.log(`\n${checks.length} checks · ${passed} passed · ${failed} failed`);
console.log(`json: ${jsonPath}`);

/* clean up only what this script spawned: the tree of our own headless chrome */
try { ws.close(); } catch {}
try { proc.kill(); } catch {}
try { execFile('taskkill', ['/pid', String(proc.pid), '/T', '/F'], () => {}); } catch {}
setTimeout(() => process.exit(exitCode), 400);