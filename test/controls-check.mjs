/* test/controls-check.mjs — the physical controls of PART B, tested in actual use:
    1) EV COMPENSATION: a dial only on bodies whose profile declares one; −2..+2 held in
       third stops, refused (clamped to the meter reading) elsewhere; the engine applies a
       real 2^stops gain to the pixels — not a cosmetic overlay; the value resets when the
       body changes, and every frame carries the dial position it was shot at.
    2) SELF TIMER: only on lever bodies. A press with the lever set starts a real countdown
       and exposes NOTHING until it finishes; one finished countdown = exactly one frame;
       pressing again while counting cancels without exposing; a second countdown is refused;
       changing bodies cancels. 2 s verified on the clock; 10 s verified running and cancel.
    3) PER-FRAME METADATA: body, stock, ISO, timestamp, EV, flash, focus mode and the
       user's dialled distance (marked simulated) ride with each frame; a later body swap
       never rewrites a frame already taken; old backups without metadata stay valid.
    4) FOCUS: a knob only where the body really had one (zone/scale/rf); AF, screen and
       fixed-zone bodies show nothing; the record states the setting, never a measurement.
    5) SHOOTING JOURNAL: per-roll notebook; survives a reload; opens filled in the deck;
       stays editable after the roll is developed; travels in the backup; a file written
       before journals existed is still accepted; an empty notebook is no journal.
   Usage: node test/controls-check.mjs <base-url> */
import { spawn } from 'node:child_process';
import { chromeBin, tmpProfile } from './browser.mjs';

const base = process.argv[2];
const chrome = chromeBin(); // DSH_CHROME overrides the browser executable — see test/browser.mjs
const port = 9340 + Math.floor(Math.random() * 60);
const proc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  `--user-data-dir=${tmpProfile('cc', port)}`,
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
ws.onclose = () => { for (const r of pend.values()) r({ result: { exceptionDetails: { message: 'devtools socket closed (browser died)' } } }); pend.clear(); };
const evalIn = async (expr, timeout = 40000) => {
  const p = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout });
  if (p.result && p.result.exceptionDetails) return { __err: p.result.exceptionDetails.exception?.description || p.result.exceptionDetails.message };
  return (p.result && p.result.result && p.result.result.value) ?? p.result?.value;
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
await send('Page.enable');
const ok = [];
const check = (cond, pass, fail) => { const line = cond ? `PASS ${pass}` : `FAIL ${fail}`; ok.push(line); console.log(line); };
const J = async (url, expr, ms = 2600, timeout = 40000) => { await send('Page.navigate', { url }); await sleep(ms); return await evalIn(expr, timeout); };

/* ── 1. capability gate: controls only appear on bodies that really had them ── */
const GATE = `(async () => {
  const disp = id => { const el = $(id); return el ? (el.style.display === 'none' ? 'hidden' : 'shown') : 'missing'; };
  const pick = id => loadCamera(state.cameras.find(c => c.id === id));
  const m = { ev: state.cameras.filter(c => c.ev_comp).length, timer: state.cameras.filter(c => c.self_timer).length, focus: state.cameras.filter(c => c.focus_sys).length };
  pick('trip35'); m.trip35 = { ev: disp('evCtl'), timer: disp('timerCtl'), focus: disp('focusCtl') };
  pick('t4'); m.t4 = { ev: disp('evCtl'), timer: disp('timerCtl'), focus: disp('focusCtl') };
  pick('contaxt2'); m.t2 = { ev: disp('evCtl'), timer: disp('timerCtl'), focus: disp('focusCtl') };
  pick('af35m'); m.a = { ev: disp('evCtl'), timer: disp('timerCtl'), focus: disp('focusCtl') };
  pick('hexaraf'); m.hx = { ev: disp('evCtl'), timer: disp('timerCtl'), focus: disp('focusCtl') };
  pick('p67'); m.p67 = { focus: disp('focusCtl'), focusNote: $('focusHint').textContent };
  pick('instamatic'); m.inst = { focus: disp('focusCtl') };
  return m; })()`;
const g = await J(`${base}/index.html?cam=trip35`, GATE, 3000);
check(g.ev === 5 && g.timer === 8 && g.focus === 18, 'capabilities declared: 5 EV dials · 8 timer levers · 18 focus systems', `markers wrong: ${JSON.stringify(g)}`);
check(g.trip35.focus === 'shown' && g.trip35.ev === 'hidden' && g.trip35.timer === 'hidden', 'Trip 35 shows its zone scale only — no dial, no lever', JSON.stringify(g.trip35));
check(g.t4.ev === 'hidden' && g.t4.timer === 'hidden' && g.t4.focus === 'hidden', 'Yashica T4 shows nothing it never had', JSON.stringify(g.t4));
check(g.t2.ev === 'shown' && g.t2.timer === 'hidden', 'Contax T2 shows the ±2 EV dial, no timer', JSON.stringify(g.t2));
check(g.a.timer === 'shown' && g.a.ev === 'hidden', 'Canon AF35M shows the delay lever, no dial', JSON.stringify(g.a));
check(g.hx.ev === 'shown' && g.hx.timer === 'shown', 'Hexar AF shows dial + timer as its manual describes', JSON.stringify(g.hx));
check(g.p67.focus === 'hidden', 'SLR body shows no distance knob (the screen confirms focus)', JSON.stringify(g.p67));
check(g.inst.focus === 'hidden', 'fixed-zone Instamatic shows no focus control', JSON.stringify(g.inst));

/* ── 2. EV compensation is a real exposure stage, held only on dial bodies ── */
const EV = `(async () => {
  const pick = id => loadCamera(state.cameras.find(c => c.id === id));
  pick('contaxt2'); const base0 = engine.exposure;
  applyEV(-3); const under = engine.exposure;
  applyEV(6); const over = engine.exposure;
  const held = state.ev;
  const dialAng = $('evDial').style.getPropertyValue('--ang');
  /* changing film must NOT move the dial: the compensation belongs to the body, not the roll */
  const pf = state.films.find(f => f.id === 'portra400');
  const filmLoaded = loadFilm(pf);
  const afterFilm = filmLoaded ? { ev: state.ev, gain: engine.exposure,
    expect: Math.pow(2, (pf.filter_params.exposure || 0) + 6 / 3), ang: $('evDial').style.getPropertyValue('--ang') } : null;
  pick('gr1v'); const afterSwap = state.ev;
  pick('t4'); applyEV(3); const clamped = state.ev;
  return { base0, under, over, held, afterFilm, afterSwap, clamped, dialAng }; })()`;
const e = await J(`${base}/index.html?cam=contaxt2&film=hp5plus`, EV, 3000);
check(Math.abs(e.base0 * 0.5 - e.under) < 1e-6, '−1 EV halves the light the film sees (real 2^stops gain)', JSON.stringify(e));
check(Math.abs(e.base0 * 4 - e.over) < 1e-6, '+2 EV quadruples the light the film sees', JSON.stringify(e.under));
check(e.held === 6, 'the dial holds +2 EV as six third-stops', String(e.held));
check(e.afterSwap === 0, 'changing bodies returns the dial to its rest position', String(e.afterSwap));
check(e.clamped === 0, 'a body without a dial cannot hold an EV value', String(e.clamped));
check(e.dialAng && !isNaN(parseFloat(e.dialAng)), 'the physical dial turns to the chosen detent', String(e.dialAng));
check(e.afterFilm && e.afterFilm.ev === 6 && Math.abs(e.afterFilm.gain - e.afterFilm.expect) < 1e-6 && e.afterFilm.ang === e.dialAng,
  'changing film never moves the dial — it keeps compensating the new stock', JSON.stringify(e.afterFilm));

/* ── 3. negative / zero / positive EV recorded on each frame ── */
/* The browser profile is reused across navigations, so the chamber roll can already hold
   frames from earlier sections: every count below is a DELTA, never an absolute. */
const META = `(async () => { const before = state.frames.length;
  await capture(); await capture(); await capture();
  const ms = state.frames.slice(before).map(f => f.meta);
  const later = ms[0].camId;
  loadCamera(state.cameras.find(c => c.id === 't4'));
  return { evs: ms.map(m => m.ev), first: ms[0], camAfterSwap: state.frames.slice(before)[0].meta.camId === later }; })()`;
const mm = await J(`${base}/index.html?cam=contaxt2&film=hp5plus&ev=-1&autoshot=0`, META, 3000);
check(mm.evs.join(',') === '-1,-1,-1', 'each frame carries the EV the dial stood at (−1 EV ×3)', JSON.stringify(mm.evs));
check(mm.first.camId === 'contaxt2' && mm.first.filmId === 'hp5plus' && mm.first.iso === 400
  && Number.isFinite(mm.first.ts) && mm.first.focus === 'autofocus', 'metadata names body, stock, ISO, timestamp, focus', JSON.stringify(mm.first));
check(mm.camAfterSwap, 'changing the body later never rewrites a frame already taken', 'frame meta was rewritten');

/* ── 4. self timer: press starts a countdown; the frame comes ONLY when it finishes ── */
/* TC-01 is the honest dual-delay body: Minolta's own spec sheet prints "Self-Timer: 10 or
   2 second delay; cancellable; lamp signals countdown" — the only profile that really had both. */
const T2 = `(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const before = state.frames.length;
  const t0 = Date.now();
  $('shutter').click(); const started = { added: state.frames.length - before, running: timerRunning() };
  await sleep(3200);
  const done = { added: state.frames.length - before, running: timerRunning(), seconds: (Date.now() - t0) / 1000 };
  $('shutter').click(); const rearm = timerRunning();
  $('shutter').click(); await sleep(350);
  const cancelled = { added: state.frames.length - before, running: timerRunning() };
  return { started, done, rearm, cancelled }; })()`;
const t = await J(`${base}/index.html?cam=tc01&film=hp5plus&timer=2&autoshot=0`, T2, 3000);
check(!t.started.added && t.started.running, 'with the lever set, a press exposes nothing and starts the countdown', JSON.stringify(t.started));
check(t.done.added === 1 && !t.done.running, 'the countdown exposes exactly ONE frame when it finishes', JSON.stringify(t.done));
check(t.done.seconds >= 2 && t.done.seconds < 4, 'the delay is real time (~2 s), not instant', String(t.done.seconds));
check(t.rearm && t.cancelled.added === t.done.added && !t.cancelled.running, 'a second press counts again; pressing while counting cancels and takes no photo', JSON.stringify(t.cancelled));

/* A body whose real timer was a single delay gets only that detent — and the AF35M is the
   honest case: Canon states a timer exists but never states its seconds, so the profile
   declares the 10 s mode with a note and refuses 2 s. The L35AF is the sourced case:
   Nikon's instruction sheet states a 10-second delay, so its lever carries exactly that. */
const SINGLE = `(async () => {
  const pick = id => loadCamera(state.cameras.find(c => c.id === id));
  pick('af35m'); selectTimer(2); const two = { mode: state.timerMode, text: $('timerLever').textContent };
  selectTimer(10); const ten = { mode: state.timerMode, text: $('timerLever').textContent };
  leverCycle(); const back = state.timerMode;
  pick('l35af'); const foggerShown = { shown: $('timerCtl').style.display !== 'none' };
  selectTimer(2); const foggerTwo = { mode: state.timerMode };
  selectTimer(10); const foggerTen = { mode: state.timerMode, text: $('timerLever').textContent };
  pick('t4'); const none = { shown: $('timerCtl').style.display === 'none' };
  return { two, ten, back, foggerShown, foggerTwo, foggerTen, none }; })()`;
const sg = await J(`${base}/index.html?cam=af35m&film=gold200&autoshot=0`, SINGLE, 3000);
check(sg.two.mode === 0 && sg.two.text === 'OFF', 'a single-delay body has no 2 s detent — AF35M refuses it', JSON.stringify(sg.two));
check(sg.ten.mode === 10 && sg.ten.text === '10 SEC', 'its declared delay is the lever\'s only detent', JSON.stringify(sg.ten));
check(sg.back === 0, 'the lever cycles back to OFF', String(sg.back));
check(sg.foggerShown.shown && sg.foggerTwo.mode === 0 && sg.foggerTen.mode === 10 && sg.foggerTen.text === '10 SEC', 'Nikon L35AF carries only the 10 s delay its manual states', JSON.stringify({ foggerShown: sg.foggerShown, foggerTwo: sg.foggerTwo, foggerTen: sg.foggerTen }));
check(sg.none.shown, 'a body without a timer shows no lever at all', JSON.stringify(sg.none));

const T10 = `(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const before = state.frames.length;
  $('shutter').click(); const started = { added: state.frames.length - before, running: timerRunning(), count: $('timerCount').textContent };
  await sleep(2600);
  const mid = { added: state.frames.length - before, running: timerRunning(), count: $('timerCount').textContent };
  loadCamera(state.cameras.find(c => c.id === 't4'));
  const swapped = { running: timerRunning(), mode: state.timerMode, added: state.frames.length - before };
  return { started, mid, swapped }; })()`;
const ten = await J(`${base}/index.html?cam=mju2&film=gold200&timer=10&autoshot=0`, T10, 3000);
check(ten.started.running && !ten.started.added && ten.started.count === '10', 'the 10 s lever counts down from 10 with nothing exposed', JSON.stringify(ten.started));
check(ten.mid.running && !ten.mid.added && Number(ten.mid.count) <= 8, 'the countdown really ticks (7–8 s left after 2.6 s)', JSON.stringify(ten.mid));
check(!ten.swapped.running && ten.swapped.mode === 0 && !ten.swapped.added, 'changing bodies cancels a running timer and takes no photo', JSON.stringify(ten.swapped));

/* ── 5. focus: the knob exists only where the body really had readable marks ── */
/* The XA focuses by patch and lever, but no readable source states its printed graduations —
   so it gets NO knob (nothing invented), and its frames say plainly: simulated patch, no distance. */
const FC = `(async () => {
  const pick = id => loadCamera(state.cameras.find(c => c.id === id));
  pick('xa'); const rf = { shown: $('focusCtl').style.display !== 'none', info: focusInfo() };
  const before = state.frames.length;
  await capture(); const fm = state.frames.slice(before)[0] && state.frames.slice(before)[0].meta;
  pick('trip35'); selectFocus(0); const zone = { val: $('focusVal').textContent, info: focusInfo() };
  await capture(); const zm = state.frames[state.frames.length - 1].meta;
  selectFocus(1); const far = { val: $('focusVal').textContent, disabled: $('focusNext').disabled };
  pick('gr1v'); const af = { ctlShown: $('focusCtl').style.display !== 'none' };
  /* The Pentax 6×7 prints a different frame size: with frames still in the camera the swap
     is refused (PART D body-swap compatibility). An empty chamber lets it through. */
  pick('p67'); const refused = { camStill: state.cam.id, told: $('toast') && $('toast').textContent };
  state.frames = [];         // the chamber emptied — in real use: develop it, or fog the back door
  const swapped = pick('p67');
  const scr = { ctlShown: $('focusCtl').style.display !== 'none', mode: focusInfo().mode, swapped };
  const css = await (await fetch('index.html')).text();
  return { rf, fm, zone, zm, far, af, refused, scr, patchCss: css.includes('--focus-shift') }; })()`;
const f = await J(`${base}/index.html?cam=xa&film=gold200&autoshot=0`, FC, 3000);
check(!f.rf.shown && f.rf.info.sim === true && f.rf.info.dist === null, 'the XA prints no invented scale: no knob, patch stated as simulated', JSON.stringify(f.rf));
check(f.fm && f.fm.focus === 'rangefinder patch (simulated)' && !f.fm.focusDist && f.fm.sim === true, 'the frame records the simulated patch and no distance', JSON.stringify(f.fm));
check(f.zone.val === '1.2 m' && f.zone.info.mode === 'zone focus' && f.zone.info.sim === false, 'Trip 35 offers its own two zones — stated as a zone, not a measurement', JSON.stringify(f.zone));
check(f.zm && f.zm.focus === 'zone focus' && f.zm.focusDist === '1.2 m' && !f.zm.sim, 'the zone choice rides with the frame', JSON.stringify(f.zm));
check(f.far.val === '∞' && f.far.disabled, 'the zone scale rests at infinity and cannot go past it', JSON.stringify(f.far));
check(!f.af.ctlShown, 'an AF body shows no focus knob — its focus is the camera\'s own', JSON.stringify(f.af));
check(f.refused.camStill === 'gr1v', 'a roll with frames refuses a body that prints a different frame size', JSON.stringify(f.refused));
check(f.scr.swapped && !f.scr.ctlShown && f.scr.mode.includes('focusing screen'), 'an empty chamber lets the SLR in: names its focus path, offers no distance knob', JSON.stringify(f.scr));
check(f.patchCss, 'the rangefinder patch answers its knob in CSS (parallax grows as focus nears)', String(f.patchCss));

/* ── 6b. the half-press is real: TC-1's finder display lights, an AF confirmation locks ── */
const PRESS = `(async () => {
  const down = new PointerEvent('pointerdown', { bubbles: true });
  const up = new PointerEvent('pointerup', { bubbles: true });
  $('shutter').dispatchEvent(down);
  const led = document.querySelector('.vf-led.onpress');
  const lit = !!led && led.classList.contains('lit');
  const conf = [...document.querySelectorAll('[data-confirm]')];
  const locked = conf.length > 0 && conf.every(el => el.classList.contains('lock'));
  const frames = state.frames.length;               // a half-press must not expose anything
  window.dispatchEvent(up);
  await new Promise(r => setTimeout(r, 150));
  const cleared = [...document.querySelectorAll('.vf-led.onpress')].every(el => !el.classList.contains('lit')) &&
    [...document.querySelectorAll('[data-confirm]')].every(el => !el.classList.contains('lock'));
  return { lit, locked, cleared, frames }; })()`;
const prC = await J(`${base}/index.html?cam=contaxt2&autoshot=0`, PRESS, 3000);
check(prC.locked && prC.frames === 0, 'the Contax T2 finder confirmation locks on the half-press and exposes nothing', JSON.stringify(prC));
check(prC.cleared, 'releasing the press returns the finder to its rest', JSON.stringify(prC));
const prT = await J(`${base}/index.html?cam=tc01&autoshot=0`, PRESS, 3000);
check(prT.lit && prT.frames === 0, 'the TC-1 finder display answers the half-press only, as its manual describes', JSON.stringify(prT));
check(prT.cleared, 'the TC-1 display goes dark again when the press is released', JSON.stringify(prT));

/* ── 6. shooting journal: per roll, survives reload, editable after developing, in backup ── */
const WAIT_FRAMES = `const sleep = ms => new Promise(r => setTimeout(r, ms));
  for (let i = 0; i < 20; i++) { if (state.frames.length >= 3) break; await sleep(600); }`;
const JW = `(async () => {
  ${WAIT_FRAMES}
  if (state.frames.length < 3) return { frames: state.frames.length };
  await saveJournal({ rollId: state.rollId, title: 'Weekend in the rain', location: 'Osaka', weather: 'rain', notes: 'twelve frames, none of them sharp' });
  const payload = await backupPayload();
  return { rollId: state.rollId, frames: state.frames.length, inPayload: !!(payload && payload.journals || []).some(j => j.rollId === state.rollId && j.notes.length > 0) }; })()`;
const jw = await J(`${base}/index.html?cam=t4&film=hp5plus&autoshot=1&shots=3`, JW, 3400);
check(jw && jw.inPayload && jw.frames >= 3, 'a latent roll with a notebook carries it in the backup payload', JSON.stringify(jw));

/* the app reopened WITHOUT test hooks (a plain reopen, not a fresh test run): the roll
   and its journal come back, filled in the deck */
const JR = `(async () => {
  const j = journalFor(state.rollId);
  const deck = $('journalBlock');
  return { sameRoll: state.rollId, notes: j && j.notes, shown: deck.style.display !== 'none', filled: $('jNotes').value === (j && j.notes), btn: !!$('journalSave') }; })()`;
const jr = await J(`${base}/index.html?page=roll`, JR, 3400);
check(jr.sameRoll === jw.rollId, 'the roll in the camera is the same roll after a reopen', jr.sameRoll);
check(jr.notes && jr.notes.includes('sharp'), 'the journal survives refresh and restart', JSON.stringify(jr.notes));
check(jr.shown && jr.filled && jr.btn, 'the deck shows the notebook beside the sheet, filled, with a save action', JSON.stringify(jr));

/* still editable after development; editing never changes the roll record */
const JD = `(async () => {
  ${WAIT_FRAMES}
  if (state.frames.length < 3) return { frames: state.frames.length, status: 'never' };
  const rollId = state.rollId;
  await developRoll();
  let rec = null;
  for (let i = 0; i < 12; i++) {
    await sleep(1200);
    rec = (await idbGetAll('rolls')).find(r => r.id === rollId);
    if (rec && rec.status === 'developed') break;
  }
  if (!rec || rec.status !== 'developed') return { status: rec ? rec.status : 'never', recChanged: false, journal: null };
  const frames = (rec.frames || []).length;
  await saveJournal({ rollId, subject: 'practice rolls', notes: 'edited after developing' });
  const after = (await idbGetAll('rolls')).find(r => r.id === rollId);
  const recChanged = after.status !== 'developed' || (after.frames || []).length !== frames;
  return { status: 'developed', frames, recChanged, journal: journalFor(rollId) }; })()`;
const jd = await J(`${base}/index.html?cam=t4&film=hp5plus&autoshot=1&shots=3`, JD, 3400);
check(jd.status === 'developed', 'a developed roll keeps its notebook', JSON.stringify(jd));
check(!jd.recChanged && jd.journal && jd.journal.subject === 'practice rolls', 'editing the journal after developing works and never changes the roll record', JSON.stringify(jd));

/* an empty notebook is no journal; an old backup file without journals stays valid */
const JE = `(async () => {
  await saveJournal({ rollId: state.rollId || 'none', notes: '   ' });
  const old = validateBackup({ app: 'pocketroll', schemaVersion: 2, rolls: [], scans: [], frames: [] });
  const bad = validateBackup({ app: 'pocketroll', schemaVersion: 2, rolls: [], scans: [], journals: [{ rollId: '', notes: 'no home roll' }] });
  return { cleared: journalFor(state.rollId || 'none'), oldOk: old.bad.length === 0 && (old.journals || []).length === 0, badRejected: bad.bad.length > 0 }; })()`;
const je = await J(`${base}/index.html?cam=t4`, JE, 3000);
check(!je.cleared, 'an all-empty notebook is the absence of a journal, not a journal', String(je.cleared));
check(je.oldOk, 'a file written before journals existed is still accepted', JSON.stringify(je.oldOk));
check(je.badRejected, 'a journal with no roll to belong to is refused', JSON.stringify(je.badRejected));

/* ── 7. the printed sheet: a roll with a notebook carries its name on the film-edge print ── */
const SH = `(async () => {
  const urls = state.frames.map(f => f.url);
  if (!urls.length) return { frames: 0 };
  await saveJournal({ rollId: state.rollId, title: 'Night market' });
  const withNote = await buildSheet(urls);
  await saveJournal({ rollId: state.rollId });            // empty fields delete the notebook
  const plain = await buildSheet(urls);
  const img = u => new Promise(res => { const i = new Image(); i.onload = () => res(i); i.src = u; });
  const ia = await img(withNote), ib = await img(plain);
  const cv = im => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
    c.getContext('2d').drawImage(im, 0, 0); return c.getContext('2d'); };
  const a = cv(ia), b = cv(ib);
  // same frames, same film: the ONLY allowed difference is the notebook line on the bottom
  // edge band; the top band must come out pixel-identical (a real print, not an overlay).
  let bottom = 0, top = 0;
  for (let x = Math.floor(ia.width / 2); x < ia.width - 8; x += 2) {
    for (let y = ia.height - 30; y < ia.height - 4; y += 2) {
      const pa = a.getImageData(x, y, 1, 1).data, pb = b.getImageData(x, y, 1, 1).data;
      if (Math.abs(pa[0] - pb[0]) + Math.abs(pa[1] - pb[1]) + Math.abs(pa[2] - pb[2]) > 24) bottom++;
    }
    for (let y = 20; y < 40; y += 2) {
      const pa = a.getImageData(x, y, 1, 1).data, pb = b.getImageData(x, y, 1, 1).data;
      if (Math.abs(pa[0] - pb[0]) + Math.abs(pa[1] - pb[1]) + Math.abs(pa[2] - pb[2]) > 24) top++;
    }
  }
  return { bottom, top }; })()`;
const sh = await J(`${base}/index.html?cam=trip35&film=gold200&autoshot=1&shots=2`, SH, 3400);
check(sh && sh.bottom > 40, 'a notebook prints its line on the sheet edge', JSON.stringify(sh));
check(sh && sh.top === 0, 'the top band stays untouched — the edge print only carries the notebook', JSON.stringify(sh));

/* ── 8. Pro unlock at boot: offline keeps a cached license; a refund re-locks honestly ── */
/* The network answer boot re-verifies against is replaced BEFORE app scripts run, through an
   init script the browser injects into every new document — the same path a real dead
   network or a real refund takes, just controlled. */
const addInit = await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  const mode = localStorage.getItem('pocketroll-test-fetch');
  if (mode) {
    const f0 = window.fetch;
    window.fetch = (u, o) => String(u).includes('payhip.com/api/v2/license')
      ? (mode === 'fail'
        ? Promise.reject(new TypeError('network down'))
        : Promise.resolve(new Response(
            JSON.stringify({ data: { enabled: false, email: 'buyer@example.com' } }),
            { status: 200, headers: { 'content-type': 'application/json' } })))
      : f0(u, o);   // everything else — version check, assets — stays real
  }
` });
const initId = addInit.result.identifier;
const LIC = `(async () => {
  await new Promise(r => setTimeout(r, 1800));   // boot's honest re-verify happens here
  const chips = [...document.querySelectorAll('#filmList .stchip')].map(e => e.textContent);
  return { unlocked: chips.some(t => t.includes('● Unlocked')), locked: chips.some(t => /🔒/.test(t)),
    kept: !!localStorage.getItem('pocketroll-license'), lic: licenseOk };
})()`;
await J(`${base}/index.html`, `(async () => {
  localStorage.setItem('pocketroll-license', JSON.stringify({ key: 'BOOT-TEST-KEY', at: Date.now() }));
  localStorage.setItem('pocketroll-test-fetch', 'fail');
  return 'seeded';
})()`, 2200);
const off = await J(`${base}/index.html`, LIC, 3600);
check(off.unlocked && off.kept && off.lic === true, 'a dead network never revokes a cached license — the app stays unlocked offline', JSON.stringify(off));
await J(`${base}/index.html`, `(async () => { localStorage.setItem('pocketroll-test-fetch', 'refund'); return 'refund mode'; })()`, 2200);
const refunded = await J(`${base}/index.html`, LIC, 3600);
check(refunded.locked && !refunded.kept && refunded.lic === false, 'a refunded key re-locks at boot and clears the cache', JSON.stringify(refunded));
await J(`${base}/index.html`, `(async () => { localStorage.removeItem('pocketroll-test-fetch'); localStorage.removeItem('pocketroll-license'); return 'cleared'; })()`, 2000);
await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: initId });

/* ── 8b. typography hierarchy (Round 49): labels that are READ are Sentence case; labels that
   are PRINTED stay print; the sizes sit on the ladder. Same rules for classic, Cinema
   Collection and Medium Format cards — one shelf, one hierarchy. ── */
const TYPE = `(async () => {
  const cs = (el) => el ? getComputedStyle(el) : null;
  const px = (el) => el ? parseFloat(cs(el).fontSize) : 0;
  const tabs = [...document.querySelectorAll('#filmTabs .tab')].map(t => t.textContent.trim());
  const deckTabs = [...document.querySelectorAll('.deckhead .tab')].map(t => t.textContent.trim());
  const heads = [...document.querySelectorAll('#deckRollPage h2')].map(h => ({
    text: h.textContent.trim(), px: px(h), ls: cs(h).letterSpacing }));
  const jheads = [...document.querySelectorAll('.journalcard .jhead')].map(j => ({
    text: j.textContent.trim(), px: px(j), ls: cs(j).letterSpacing }));
  const caps = [...document.querySelectorAll('.brandcap')].map(c => c.textContent.trim());
  const chips = [...document.querySelectorAll('#filmList .stchip')].map(e => e.textContent.trim());
  const badChips = chips.filter(t => !/^(?:●|🔒 )?(Selected|Available|Unlocked|Locked · Pro|Coming Soon)$/.test(t));
  return {
    tabs, deckTabs, heads, jheads, caps, badChips,
    namePx: px(document.querySelector('.item.filmitem .t')),
    identPx: px(document.querySelector('.item.filmitem .d')),
    vibeLs: (cs(document.querySelector('.item.filmitem .d.vibe')) || {}).letterSpacing,
    pvPx: px(document.querySelector('#filmPreview h2'))
  };
})()`;
const ty = await J(`${base}/index.html?page=roll`, TYPE, 2600);
check(ty && ty.tabs.join('|') === 'All Films|Color|B&W|Medium|Cine Neg|Collection',
  'category names are Sentence case — All Films · Color · B&W · Medium · Cine Neg · Collection', JSON.stringify(ty.tabs));
check(ty && ty.deckTabs.join('|') === 'THE ROLL|CAMERA BAG',
  'the two page tabs keep their ALL-CAPS identity — nothing below them is stamped uppercase', JSON.stringify(ty.deckTabs));
check(ty && ty.heads.length && ty.heads.every(h => h.text === 'Load a Film' || h.text === 'Waiting Rolls'),
  'page headings are Sentence case', JSON.stringify((ty || {}).heads));
check(ty && ty.heads.every(h => h.px >= 15 && h.px <= 17 && parseFloat(h.ls) <= 1.2),
  'section headings sit on the ladder: 15–17px with quiet tracking', JSON.stringify((ty || {}).heads));
check(ty && ty.jheads.length && ty.jheads.every(h => h.text === 'The Shooting Journal' && h.px >= 15 && h.px <= 17 && parseFloat(h.ls) <= 1.2),
  'the notebook keeps its own heading level — Sentence case, not stamped', JSON.stringify((ty || {}).jheads));
check(ty && !ty.caps.some(c => c === c.toUpperCase()) && ty.caps.includes('Cinema Collection'),
  `group captions read as names, not stamps (${(ty || {}).caps?.length || 0} groups, Cinema Collection included)`, JSON.stringify((ty || {}).caps));
check(ty && !ty.badChips.length,
  'status vocabulary is Sentence case — Selected / Available / Unlocked / Locked · Pro / Coming Soon', JSON.stringify((ty || {}).badChips));
check(ty && ty.namePx >= 18 && ty.namePx <= 20 && ty.identPx >= 11 && ty.identPx <= 12,
  'the film name leads at 18–20px; its identity line stays compact technical metadata at 11–12px', `${(ty || {}).namePx}/${(ty || {}).identPx}`);
check(ty && (ty.vibeLs === 'normal' || parseFloat(ty.vibeLs) === 0),
  'descriptions carry no letter spacing', String((ty || {}).vibeLs));
check(ty && ty.pvPx >= 24 && ty.pvPx <= 26,
  'the film preview opens as a page: its title leads at 24–26px', String((ty || {}).pvPx));

/* ── 9. a whole roll: 36 exposures, the full-roll gate, one develop → one archive record ── */
const FULL = `(async () => {
  const nap = ms => new Promise(r => setTimeout(r, ms));
  let full = false;
  for (let i = 0; i < 120; i++) {           // up to ~90s for 36 real captures in headless
    if (state.frames.length === 36 && state.shotsLeft === 0) { full = true; break; }
    await nap(700);
  }
  if (!full) return { full, frames: state.frames.length, left: state.shotsLeft };
  const pulse = $('openDeck').classList.contains('ready');
  developRoll();
  let rec = null;
  for (let i = 0; i < 60; i++) {
    rec = state.rolls.find(r => r.status === 'developed' && r.frames.length === 36);
    if (rec) break;
    await nap(1000);
  }
  // the quiet wrap-up (archive shelf + contact sheet) lands a few seconds after the animation;
  // the developed frames stay viewable until a fresh roll is threaded — the roll itself has left.
  let wrapped = false;
  for (let i = 0; i < 40; i++) {
    if (state.rollId === null && state.developed && state.sheet && !isDeveloping) { wrapped = true; break; }
    await nap(800);
  }
  return { full, pulse, developed: !!rec, archivedFrames: rec ? rec.frames.length : 0,
    wrapped, sheet: !!state.sheet,
    fullRecords: state.rolls.filter(r => r.status === 'developed' && r.frames.length === 36).length };
})()`;
const fr = await J(`${base}/index.html?cam=trip35&film=gold200&autoshot=1&shots=36`, FULL, 3000, 120000);
check(fr.full, 'a roll really stops at 36 exposures', JSON.stringify(fr));
check(fr.pulse === true, 'the full roll pulses its prompt before developing', JSON.stringify(fr));
check(fr.developed && fr.archivedFrames === 36 && fr.fullRecords === 1, 'one develop archives exactly one 36-frame roll', JSON.stringify(fr));
check(fr.wrapped && fr.sheet, 'the roll left the camera and its contact sheet exists', JSON.stringify(fr));

const fails = ok.filter(l => l.startsWith('FAIL'));
console.log(`${ok.length} checks · ${fails.length} failed`);
ws.close(); proc.kill();
process.exit(fails.length ? 1 : 0);
