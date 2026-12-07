/* test/medium-check.mjs — the MEDIUM FORMAT 120 system (Round 48), scenarios A–F from the spec:
    A) Pentax 6×7 + Portra 400 120: counter starts at 8, frames print at the 6×7 gate,
       the developed roll keeps its format and the contact sheet keeps the frame proportions;
    B) GA645 Professional + HP5 Plus 120: counter starts at 16, the archive names the right
       camera, film and frame size;
    C) compatibility: a 35mm body refuses a 120-only stock and hides it from the shelf;
       a 120 body refuses 135-only stock and its shelf shows only 120; a refusal never touches
       the roll in the camera;
    D) gate-aware switching with an empty roll AND with an exposed roll — same-format bodies
       re-thread, incompatible bodies refuse (exposed) or unload honestly (empty); nothing lost;
    E) export a developed 120 roll, restore it: camera, film, capacity, frame count and format
       come back exactly; a legacy backup without format/capacity fields still loads as 135/36;
    F) a standard 36-frame 35mm roll is unchanged end to end.
   Plus a static pass on the data: formats are declared on every profile, the 120 variants are
   genuinely re-calibrated (not copies of their families), and capacity lives on the camera.
   Usage: node test/medium-check.mjs <base-url> */
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { chromeBin, tmpProfile } from './browser.mjs';
import { entitleInit } from './test-credential.mjs';

const base = process.argv[2];
const ok = [];
const check = (cond, pass, fail) => { const line = cond ? `PASS ${pass}` : `FAIL ${fail}`; ok.push(line); console.log(line); };
const phase = (name, obj) => check(!obj.error, `${name} ran`, `${name} phase error (${obj.error})`);

/* ── 0. static: the format declarations themselves ──────────────────────── */
const films = JSON.parse(fs.readFileSync('assets/films.json', 'utf8')).films;
const cams = JSON.parse(fs.readFileSync('assets/cameras.json', 'utf8')).cameras;
check(films.every(f => Array.isArray(f.format) && f.format.every(t => t === '135' || t === '120')),
  `every profile declares its roll formats (${films.length} profiles)`, 'a profile has no machine-readable format');
const mf = films.filter(f => f.format.includes('120'));
check(mf.length === 5 && mf.every(f => f.film_family && f.tier === 'pro'),
  `120 collection ships as five Pro profiles linked to their families (${mf.map(f => f.id).join(', ')})`,
  `120 collection incomplete or not Pro (${JSON.stringify(mf.map(f => [f.id, f.tier, f.film_family]))})`);
check(mf.every(f => {
  const fam = films.find(x => x.id === f.film_family);
  const fp = f.filter_params, gp = fam.filter_params;
  return fp.grain_size < gp.grain_size && fp.grain_strength < gp.grain_strength
    && fp.highlights !== gp.highlights && fp.halation !== gp.halation
    && fp.saturation === gp.saturation && fp.contrast === gp.contrast
    && JSON.stringify(fp.wb) === JSON.stringify(gp.wb) && f.iso === fam.iso && f.type === fam.type;
}), 'each 120 profile is re-calibrated for the format — grain finer, never louder — not a renamed copy',
  'a 120 profile merely copies its 35mm parameters');
const p67 = cams.find(c => c.id === 'p67'), ga = cams.find(c => c.id === 'ga645');
check(p67.frames === 8 && p67.gate.film === '120' && Math.abs(p67.gate.aspect - 70 / 55) < 0.001 && p67.gate.aspect > 1,
  `6×7 body holds ${p67.frames} frames at ${p67.gate.short_mm}×${p67.gate.long_mm}mm`, `p67 gate/capacity wrong (${JSON.stringify([p67.frames, p67.gate])})`);
check(ga.frames === 16 && ga.gate.film === '120' && Math.abs(ga.gate.aspect - 56 / 41.5) < 0.001,
  `GA645 body holds ${ga.frames} frames at ${ga.gate.short_mm}×${ga.gate.long_mm}mm`, `ga645 gate/capacity wrong (${JSON.stringify([ga.frames, ga.gate])})`);
check(cams.filter(c => !c.gate || c.gate.film === '135').every(c => c.frames === 36),
  'every 135 body keeps its 36-frame capacity', 'a 35mm body changed capacity');
check(films.filter(f => f.tier === 'free').every(f => !f.format.includes('120')),
  'no 120 stock is free content — the free demo stays exactly as before', 'a 120 profile is tier free');

/* ── browser run ────────────────────────────────────────────────────────── */
const chrome = chromeBin(); // DSH_CHROME overrides the browser executable — see test/browser.mjs
const port = 9333 + Math.floor(Math.random() * 60);
const proc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  `--user-data-dir=${tmpProfile('mc', port)}`,
  `--remote-debugging-port=${port}`,
], { stdio: 'ignore', detached: true });

async function waitPort() {
  for (let i = 0; i < 20; i++) {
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
const evalIn = async (expr, timeout = 30000) => {
  const p = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout });
  return (p.result && p.result.result && p.result.result.value) ?? p.result?.value;
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
await send('Page.enable');
/* v65: the medium-format bodies and 120 stocks are Pro — this suite runs entitled via a
   locally signed test credential (see test-credential.mjs); the gating itself is asserted
   by license-check.mjs. */
const entitleSrc = await entitleInit('medium-check');
if (entitleSrc) await send('Page.addScriptToEvaluateOnNewDocument', { source: entitleSrc });
else console.log('WARNING: scratch/license-key.json not found — running free; medium-format checks will fail');

/* ── A. Pentax 6×7 + Portra 400 120 ───────────────────────────────────── */
await send('Page.navigate', { url: `${base}/index.html?cam=p67&film=portra400-120&autoshot=1&shots=3` });
await sleep(4200);
const a = JSON.parse(await evalIn(`(async () => { try {
  const rec = (await idbGetAll('rolls')).find(r => r.id === state.rollId);
  const im = new Image(); im.src = state.frames[0].url; await im.decode();
  return JSON.stringify({ cam: state.cam.id, film: state.film.id, cap: state.cam.frames,
    shotsLeft: state.shotsLeft, frames: state.frames.length,
    rollCount: document.getElementById('rollCount').textContent,
    stored: rec ? { capacity: rec.capacity, format: rec.format, filmId: rec.filmId, frames: rec.frames.length } : null,
    frameAspect: im.naturalWidth / im.naturalHeight,
    scrollH: document.documentElement.scrollHeight, innerH: innerHeight,
    vfAspect: parseFloat(document.getElementById('vfStage').style.aspectRatio || '0') });
} catch (e) { return JSON.stringify({ error: String(e) }); } })()`));
phase('A shoot', a);
check(a.cam === 'p67' && a.film === 'portra400-120', `6×7 booted with its 120 stock (${a.cam} + ${a.film})`, `boot gear wrong (${JSON.stringify(a)})`);
check(a.cap === 8 && a.shotsLeft === 5 && /of 8/.test(a.rollCount || ''), `counter starts at 8 and took exactly 3 exposures (${a.rollCount})`, `capacity/counter wrong (${JSON.stringify(a)})`);
check(a.stored && a.stored.capacity === 8 && /120/.test(a.stored.format) && a.stored.filmId === 'portra400-120', `roll stored with its own format and capacity (${JSON.stringify(a.stored)})`, 'stored record lost format/capacity');
check(Math.abs(a.frameAspect - 1.2727) < 0.06, `frames print at the 6×7 gate (${a.frameAspect.toFixed(3)})`, `frame aspect wrong (${a.frameAspect})`);
check(a.scrollH === a.innerH && Math.abs(a.vfAspect - 1.2727) < 0.02, `finder shows the 6×7 gate, page does not scroll`, `geometry broke (${JSON.stringify([a.vfAspect, a.scrollH, a.innerH])})`);

const ad = JSON.parse(await evalIn(`(async () => { try {
  await developRoll();
  await new Promise(r => setTimeout(r, 4000));
  renderArchive();
  const rec = state.rolls.find(r => r.rollId === undefined || true);
  const card = [...document.querySelectorAll('.roll-card')].map(el => el.textContent);
  const im = new Image(); im.src = state.sheet; await im.decode();
  const cw = (im.width - 96) / 3, ch = im.height - 110; // single-row 3-cell sheet: c.width = 2*edge+3*cw+2*gap, c.height = bandTop+ch+gap+bandBot
  return JSON.stringify({ rolls: state.rolls.length, rec: rec ? { cam: rec.cam, film: rec.film, iso: rec.iso, format: rec.format, frames: rec.frames.length } : null,
    cardHas120: card.some(t => /120 rollfilm/.test(t)), cardHasModel: card.some(t => /6×7|6X7/i.test(t)),
    sheetAspect: cw / ch });
} catch (e) { return JSON.stringify({ error: String(e) }); } })()`));
phase('A develop', ad);
check(ad.rolls >= 1 && ad.rec && /120/.test(ad.rec.format) && ad.rec.frames === 3 && ad.rec.iso === 400,
  `developed 6×7 roll archived with format, camera, film and ISO (${JSON.stringify(ad.rec)})`, `archive record wrong (${JSON.stringify(ad)})`);
check(ad.cardHas120 && ad.cardHasModel, 'the archive prints the roll as a 120 roll of the real camera model', 'archive card does not identify the 120 roll');
check(Math.abs(ad.sheetAspect - 1.2727) < 0.06, `contact sheet keeps the 6×7 proportions (${ad.sheetAspect.toFixed(3)})`, `sheet squashed (${ad.sheetAspect})`);

/* ── B. GA645 Professional + HP5 Plus 120 ─────────────────────────────── */
await send('Page.navigate', { url: `${base}/index.html?cam=ga645&film=hp5plus-120&autoshot=1&shots=2` });
await sleep(3600);
const b = JSON.parse(await evalIn(`(async () => { try {
  await developRoll();
  await new Promise(r => setTimeout(r, 4000));
  const rec = state.rolls[0];
  const im = new Image(); im.src = state.frames[0]?.url || rec.frames[0].u; await im.decode();
  return JSON.stringify({ cam: state.cam.id, film: state.film?.id, cap: state.cam.frames,
    shotsLeft: state.shotsLeft, frameAspect: im.naturalWidth / im.naturalHeight,
    rec: rec ? { cam: rec.cam, film: rec.film, iso: rec.iso, format: rec.format, frames: rec.frames.length } : null,
    sheetMeta: (state.sheet ? 'sheet exists' : 'no sheet') });
} catch (e) { return JSON.stringify({ error: String(e) }); } })()`));
phase('B', b);
check(b.cam === 'ga645' && b.film === 'hp5plus-120' && b.cap === 16 && b.shotsLeft === 14,
  `GA645 holds 16 exposures and counted exactly 2 (${b.shotsLeft} left)`, `capacity/counter wrong (${JSON.stringify(b)})`);
check(Math.abs(b.frameAspect - 1.3494) < 0.06, `6×4.5 frames print at their gate (${b.frameAspect.toFixed(3)})`, `frame aspect wrong (${b.frameAspect})`);
check(b.rec && /41\.5×56/.test(b.rec.format) && /GA645/i.test(b.rec.cam) && /HP5/i.test(b.rec.film) && b.rec.iso === 400 && b.rec.frames === 2,
  `archive names camera, film, frame size and exposures (${JSON.stringify(b.rec)})`, `archive record wrong (${JSON.stringify(b)})`);

/* ── C. compatibility on the shelf and in the preview ──────────────────── */
await send('Page.navigate', { url: `${base}/index.html?cam=trip35&film=gold200&fresh=1` });
await sleep(2600);
const c = JSON.parse(await evalIn(`(async () => { try {
  document.getElementById('openDeck').click();
  const mfTab = document.querySelector('#filmTabs .tab[data-cat="medium"]');
  const cardsShown = () => [...document.querySelectorAll('.filmitem')].map(el => el.textContent);
  const shown35 = cardsShown();
  const mfHidden = mfTab.style.display === 'none';
  const before = { film: state.film?.id, frames: state.frames.length, rollId: state.rollId, shotsLeft: state.shotsLeft };
  const refused = loadFilm(state.films.find(f => f.id === 'portra400-120'));
  const afterRefuse = { film: state.film?.id, frames: state.frames.length, rollId: state.rollId, shotsLeft: state.shotsLeft };
  await openFilmPreview(state.films.find(f => f.id === 'portra400-120'));
  const pvBtn = document.getElementById('pvLoad').textContent;
  const pvHint = document.getElementById('pvHint').textContent;
  document.getElementById('pvLoad').click();
  const afterPvTry = { film: state.film?.id, rollId: state.rollId };
  document.querySelector('#filmPreview [data-close]').click();
  const gateNote = document.getElementById('filmGate').textContent;
  const chipSel35 = [...document.querySelectorAll('.filmitem .stchip')].some(el => /Selected/.test(el.textContent));
  // switch to the medium-format body: the shelf flips to 120 stock only
  loadCamera(state.cameras.find(x => x.id === 'p67'), { quiet: true });
  const mfShown = mfTab.style.display !== 'none';
  const shown120 = cardsShown();
  const all120 = shown120.length === 5 && shown120.every(t => /120 ROLLFILM/.test(t));
  const refusedBack = loadFilm(state.films.find(f => f.id === 'hp5plus')); // 135-only in a 120 chamber
  const card120 = [...document.querySelectorAll('.filmitem')].some(el => /120 ROLLFILM/.test(el.textContent));
  document.querySelector('#deckModal [data-close]').click();
  return JSON.stringify({ mfHidden, shown35, before, refused, afterRefuse, pvBtn, pvHint, afterPvTry, gateNote, chipSel35,
    mfShown, shown120, all120, refusedBack, card120 });
} catch (e) { return JSON.stringify({ error: String(e) }); } })()`));
phase('C', c);
check(c.mfHidden && !c.shown35.some(t => /120 ROLLFILM/.test(t)) && c.chipSel35,
  `a 35mm body's shelf lists only 135 stock (${c.shown35.length} cards, loaded one says Selected) and hides the Medium tab`, `120 stock visible in a 35mm shelf`);
check(c.refused === false && c.afterRefuse?.film === c.before?.film && c.afterRefuse?.rollId === c.before?.rollId && c.afterRefuse?.shotsLeft === c.before?.shotsLeft,
  'a 120-only stock cannot load into a 35mm body · the roll in the camera is untouched', `incompatible load changed state (${JSON.stringify(c)})`);
check(c.pvBtn === 'NOT FOR THIS BODY' && /120/.test(c.pvHint || ''), `the preview names the refusal: "${c.pvBtn}"`, `preview does not explain the format (${c.pvBtn})`);
check(c.afterPvTry?.film === c.before?.film, 'clicking a refused preview loads nothing', 'preview button loaded a mismatched stock');
check(/takes 135 rollfilm/.test(c.gateNote || ''), `the shelf states the body's roll size: "${c.gateNote.slice(0, 80)}…"`, 'shelf does not state compatibility');
check(c.mfShown && c.all120 && c.card120,
  `the 6×7 shelf lists the 120 collection only (${c.shown120.length} cards, 120 label printed)`, `MF shelf wrong (${JSON.stringify(c.shown120)})`);
check(c.refusedBack === false, 'a 135-only stock cannot load into the 120 chamber', '135 stock loaded into a 120 body');

/* ── D. gate-aware switching, empty roll and exposed roll ──────────────── */
const d = JSON.parse(await evalIn(`(async () => { try {
  const f120 = state.films.find(f => f.id === 'portra400-120');
  loadFilm(f120, { force: true }); // empty chamber in p67
  const loaded = { film: state.film.id, rollId: state.rollId, shotsLeft: state.shotsLeft };
  // same roll size, different gate, nothing exposed: the empty roll re-threads, the stock stays
  const okSameSize = loadCamera(state.cameras.find(x => x.id === 'ga645'), { quiet: true });
  const afterSame = { film: state.film?.id, rollId: state.rollId, shotsLeft: state.shotsLeft, frames: state.frames.length, newRoll: state.rollId !== loaded.rollId };
  // different roll size, still empty: the chamber unloads honestly — nothing is reinterpreted
  const okSwap = loadCamera(state.cameras.find(x => x.id === 'trip35'), { quiet: true });
  const afterSwap = { film: state.film, rollId: state.rollId, frames: state.frames.length,
    plate: document.getElementById('filmLine').textContent, cap: state.cam.frames };
  // an exposed 120 roll refuses both an incompatible body AND a different gate; photos stay
  loadCamera(state.cameras.find(x => x.id === 'p67'), { quiet: true });
  loadFilm(f120, { force: true });
  await capture(); await new Promise(r => setTimeout(r, 700)); await capture(); await new Promise(r => setTimeout(r, 700));
  const exposed = { rollId: state.rollId, frames: state.frames.length, shotsLeft: state.shotsLeft };
  const refuse35 = loadCamera(state.cameras.find(x => x.id === 'trip35'));
  const afterRefuse35 = { film: state.film?.id, rollId: state.rollId, frames: state.frames.length };
  const refuseGate = loadCamera(state.cameras.find(x => x.id === 'ga645'));
  const afterRefuseGate = { rollId: state.rollId, frames: state.frames.length };
  const rollsBefore = state.rolls.length;
  backDoor(); // resolving through the back door is the only way out, and it says so
  const afterFog = { rollId: state.rollId, frames: state.frames.length, fogged: state.fogged, rolls: state.rolls.length };
  const okAfterResolve = loadCamera(state.cameras.find(x => x.id === 'trip35'), { quiet: true });
  const afterResolve = { film: state.film, cap: state.cam?.frames, rolls: state.rolls.length };
  return JSON.stringify({ loaded, okSameSize, afterSame, okSwap, afterSwap, exposed, refuse35, afterRefuse35,
    refuseGate, afterRefuseGate, rollsBefore, afterFog, okAfterResolve, afterResolve });
} catch (e) { return JSON.stringify({ error: String(e) }); } })()`));
phase('D', d);
check(d.okSameSize && d.afterSame?.film === 'portra400-120' && d.afterSame?.shotsLeft === 16 && d.afterSame?.newRoll,
  `empty 120 roll across 120 bodies: stock stays, the new body's own capacity takes over (${d.afterSame?.shotsLeft})`, `same-size switch wrong (${JSON.stringify(d)})`);
check(d.okSwap && d.afterSwap?.film === null && d.afterSwap?.rollId === null && d.afterSwap?.frames === 0 && /NO FILM/.test(d.afterSwap?.plate || ''),
  'empty roll switching to a 35mm body: the 120 stock leaves the chamber and the plate states it', `unload wrong (${JSON.stringify(d.afterSwap)})`);
check(d.refuse35 === false && d.afterRefuse35?.frames === 2 && d.afterRefuse35?.rollId === d.exposed?.rollId,
  `an exposed 120 roll refuses a 35mm body · ${d.afterRefuse35?.frames} frames kept`, 'incompatible switch destroyed the roll');
check(d.refuseGate === false && d.afterRefuseGate?.frames === 2, 'an exposed roll also refuses a different 120 gate (6×7 ≠ 6×4.5)', 'gate switch destroyed an exposed roll');
check(d.afterFog?.frames === 0 && d.afterFog?.fogged === 2 && d.afterFog?.rolls === d.rollsBefore,
  'the back door fogs the exposed frames as the only honest exit · nothing archived silently', `resolve wrong (${JSON.stringify(d.afterFog)})`);
check(d.okAfterResolve && d.afterResolve?.film === null && d.afterResolve?.cap === 36, 'after resolving, the 35mm body loads with its own empty chamber', 'post-resolve switch wrong');

/* ── E. backup round-trip for a 120 roll + legacy without format ───────── */
await send('Page.navigate', { url: `${base}/index.html?cam=p67&film=portra400-120&autoshot=1&shots=2&fresh=1` });
await sleep(3600);
const e = JSON.parse(await evalIn(`(async () => { try {
  await developRoll();
  await new Promise(r => setTimeout(r, 4000));
  const payload = await backupPayload();
  const src = payload.rolls.find(r => /120/.test(r.format || ''));
  await restoreFile(new File([JSON.stringify(payload)], 'mf.json', { type: 'application/json' }), { preview: true });
  const plan = document.getElementById('restorePlanText').textContent;
  await applyBackup(pendingBackup);
  const got = state.rolls.find(r => r.id === src.id);
  // a legacy record written before format/capacity existed must still load as 135/36
  loadCamera(state.cameras.find(x => x.id === 'trip35'), { quiet: true });
  const legacy = { id: 'roll-legacy-9', status: 'shooting', filmId: 'gold200', camId: 'trip35',
    shotsLeft: 34, loadedAt: 5, developed: false, frames: [{ u: 'data:image/jpeg,x' }] };
  const okLegacy = restoreCurrentRoll(legacy);
  const afterLegacy = { film: state.film?.id, rollId: state.rollId, shotsLeft: state.shotsLeft, cap: state.cam?.frames };
  return JSON.stringify({ src: src ? { cam: src.cam, film: src.film, format: src.format, frames: src.frames.length, iso: src.iso } : null,
    plan, got: got ? { cam: got.cam, film: got.film, format: got.format, frames: got.frames.length, iso: got.iso } : null,
    okLegacy, afterLegacy });
} catch (e2) { return JSON.stringify({ error: String(e2) }); } })()`));
phase('E', e);
check(e.src && e.got && e.got.cam === e.src.cam && e.got.film === e.src.film && /120 rollfilm/.test(e.got.format)
  && e.got.frames === e.src.frames && e.got.iso === e.src.iso,
  `exported 120 roll restored intact: ${e.got?.cam} · ${e.got?.film} · ${e.got?.frames} frames · ${e.got?.format}`, `round-trip wrong (${JSON.stringify(e)})`);
check(e.okLegacy && e.afterLegacy?.film === 'gold200' && e.afterLegacy?.shotsLeft === 34 && e.afterLegacy?.cap === 36,
  `a legacy backup record without format/capacity fields still loads as a 135 roll (${e.afterLegacy?.shotsLeft} of 36)`, `legacy record refused or reinterpreted (${JSON.stringify({ okLegacy: e.okLegacy, afterLegacy: e.afterLegacy, error: e.error })})`);

/* ── F. the 35mm path is unchanged end to end ──────────────────────────── */
await send('Page.navigate', { url: `${base}/index.html?cam=trip35&film=gold200&autoshot=1&shots=3&fresh=1` });
await sleep(4200);
const f = JSON.parse(await evalIn(`(async () => { try {
  await developRoll();
  await new Promise(r => setTimeout(r, 4000));
  const rec = state.rolls[0];
  return JSON.stringify({ cap: state.cam.frames, film: state.film?.id,
    rec: rec ? { format: rec.format, frames: rec.frames.length, cam: rec.cam } : null,
    mfRecords: state.rolls.filter(r => /120/.test(r.format || '')).length,
    scrollH: document.documentElement.scrollHeight, innerH: innerHeight });
} catch (e) { return JSON.stringify({ error: String(e) }); } })()`));
phase('F', f);
check(f.cap === 36 && f.rec && /35mm/.test(f.rec.format) && f.rec.frames === 3,
  `a standard 36-frame 35mm roll loads, shoots and develops unchanged (${f.rec?.frames} frames, ${f.rec?.format})`, `35mm path changed (${JSON.stringify(f)})`);
check(f.mfRecords >= 2, 'earlier archived 120 rolls were not reclassified by the 35mm run', '120 records lost');
check(f.scrollH === f.innerH, 'the main screen still does not scroll', 'page scrolls');

const fails = ok.filter(l => l.startsWith('FAIL'));
console.log(fails.length ? `${fails.length} FAILURES` : 'ALL GREEN');
ws.close(); proc.kill();
setTimeout(() => process.exit(fails.length ? 1 : 0), 300);
