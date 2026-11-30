/* test/waiting-check.mjs — the pending-roll mechanism (PART A):
   1) importing a latent roll while the camera is busy NEVER replaces the roll in the
      camera: the import waits in storage, marked pending, and the store never holds two
      ambiguous shooting records;
   2) a waiting roll survives a reload and is offered (LOAD WAITING ROLL) only once the
      chamber resolves (here: opening the back door);
   3) loading a waiting roll puts that exact gear and frames into the camera and leaves a
      single unambiguous shooting record;
   4) an imported roll whose id equals the roll in the camera is skipped, never merged,
      and the plan says so;
   5) a record naming a body or stock the library does not have is refused with a stated
      reason; a legacy record naming gear by name restores through the library.
   Usage: node test/waiting-check.mjs <base-url> */
import { spawn } from 'node:child_process';
import { chromeBin, tmpProfile } from './browser.mjs';

const base = process.argv[2];
const chrome = chromeBin(); // DSH_CHROME overrides the browser executable — see test/browser.mjs
const port = 9333 + Math.floor(Math.random() * 60);
const proc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  `--user-data-dir=${tmpProfile('wc', port)}`,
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
const ok = [];
const check = (cond, pass, fail) => { const line = cond ? `PASS ${pass}` : `FAIL ${fail}`; ok.push(line); console.log(line); }
// the small latent frame, drawn by the page itself (same pipeline as any print)
const MAKE_FRAME = `const c = document.createElement('canvas'); c.width = 16; c.height = 12;
  const g = c.getContext('2d'); g.fillStyle = '#3a3a3a'; g.fillRect(0, 0, 16, 12);
  g.fillStyle = '#8a8a8a'; g.fillRect(2, 2, 8, 6); const px = c.toDataURL('image/jpeg', 0.7);`;
const STORED = `const rec = await idbGetAll('rolls');
  const stored = rec.map(r => ({ id: r.id, status: r.status, pending: !!r.pending, frames: (r.frames || []).length }));`;
const SHELF = `const shelfShown = (document.getElementById('waitingRoll') || {}).style
  ? document.getElementById('waitingRoll').style.display !== 'none' : false;
  const shelfText = (document.getElementById('waitingRoll') || {}).textContent || '';
  const loadShown = (document.getElementById('waitingLoad') || {}).style
  ? document.getElementById('waitingLoad').style.display !== 'none' : false;`;

/* ── 1. busy chamber: an imported latent roll waits, it never replaces the camera's roll ── */
await send('Page.navigate', { url: `${base}/index.html?cam=trip35&film=gold200&autoshot=1&shots=2` });
await sleep(3200);
const busy = JSON.parse(await evalIn(`(async () => { try {
  ${MAKE_FRAME}
  const before = { rollId: state.rollId, frames: state.frames.length, shotsLeft: state.shotsLeft };
  const v = validateBackup({ app: 'pocketroll', schemaVersion: 2, rolls: [], scans: [],
    inCamera: { id: 'roll-wait-1', status: 'shooting', camId: 'af35m', filmId: 'portra400', iso: 400,
      capacity: 36, format: '35mm (135)', shotsLeft: 35, loadedAt: Date.now() - 5e5, frames: [{ u: px, t: px }] } });
  const plan = planText(v);
  await applyBackup(v);
  ${STORED}
  ${SHELF}
  return JSON.stringify({ before, after: { rollId: state.rollId, frames: state.frames.length, shotsLeft: state.shotsLeft },
    filmKept: state.film?.id, waiting: (state.waiting || []).map(w => ({ id: w.id, frames: w.frames.length })),
    stored, plan, shelfShown, shelfText, loadShown });
} catch (e) { return JSON.stringify({ error: String(e) }); } })()`));
check(!busy.error, `import phase ran`, `import phase error (${busy.error})`);
check(busy.before && busy.after && busy.after.rollId === busy.before.rollId && busy.after.frames === busy.before.frames
  && busy.after.shotsLeft === busy.before.shotsLeft && busy.filmKept === 'gold200',
  `the roll in the camera is untouched (${busy.before.frames} frames, stock kept)`, `camera roll was overwritten (${JSON.stringify(busy.after)})`);
check((busy.waiting || []).length === 1 && busy.waiting[0].id === 'roll-wait-1',
  `the imported roll waits in storage: ${JSON.stringify(busy.waiting)}`, `no waiting record (${JSON.stringify(busy.waiting)})`);
const shooting = (busy.stored || []).filter(r => r.status === 'shooting');
check(shooting.length === 2 && shooting.some(r => r.pending) && !shooting.some(r => !r.pending && r.id === 'roll-wait-1'),
  `store holds one chamber roll + one marked waiting record`, `ambiguous shooting records (${JSON.stringify(shooting)})`);
check(/wait in storage until/.test(busy.plan || ''),
  `the plan says the latent roll waits instead of landing in the camera`, `plan misleading (${busy.plan})`);
check(busy.shelfShown && /until/.test(busy.shelfText) && !busy.loadShown,
  `deck says it waits (no LOAD button while the chamber is busy)`, `waiting card wrong (${JSON.stringify(busy)})`);

/* ── 2. reload: the chamber roll comes back, the waiting roll stays on record ── */
await send('Page.navigate', { url: `${base}/index.html` });
await sleep(3200);
const re = JSON.parse(await evalIn(`(async () => { try {
  ${STORED}
  ${SHELF}
  return JSON.stringify({ rollId: state.rollId, frames: state.frames.length, film: state.film?.id,
    waiting: (state.waiting || []).map(w => w.id), stored, shelfShown, loadShown });
} catch (e) { return JSON.stringify({ error: String(e) }); } })()`));
check(!re.error && re.rollId === busy.before.rollId && re.frames === busy.before.frames,
  `chamber roll picked up after reload (${re.frames} frames)`, `chamber roll lost (${JSON.stringify(re)})`);
check((re.waiting || []).length === 1 && re.waiting[0] === 'roll-wait-1' && !re.loadShown,
  `waiting roll survives the restart, still not loadable`, `waiting state wrong after reload (${JSON.stringify(re.waiting)})`);

/* ── 3. resolve the chamber (back door), then load the waiting roll ─────── */
const load = JSON.parse(await evalIn(`(async () => { try {
  backDoor();
  await new Promise(r => setTimeout(r, 300));
  const btn = document.getElementById('waitingLoad');
  if (!btn || btn.style.display === 'none') return JSON.stringify({ error: 'no LOAD button after the chamber resolved' });
  await loadWaitingRoll();
  ${STORED}
  ${SHELF}
  return JSON.stringify({ rollId: state.rollId, frames: state.frames.length, film: state.film?.id, cam: state.cam?.id,
    shotsLeft: state.shotsLeft, waiting: (state.waiting || []).map(w => w.id),
    stored, shelfShown });
} catch (e) { return JSON.stringify({ error: String(e) }); } })()`));
check(!load.error && load.rollId === 'roll-wait-1' && load.frames === 1 && load.film === 'portra400' && load.cam === 'af35m',
  `waiting roll loaded into the camera (Portra 400 · Canon AF35M · 1 latent frame)`, `load wrong (${JSON.stringify(load)})`);
check((load.stored || []).filter(r => r.status === 'shooting').length === 1 && !(load.stored || []).some(r => r.pending),
  `exactly one shooting record, no pending marks left`, `store ambiguous (${JSON.stringify(load.stored)})`);
check((load.waiting || []).length === 0 && !load.shelfShown, `the waiting shelf is empty after loading`, `waiting still listed (${JSON.stringify(load.waiting)})`);

/* ── 4. duplicate id: the camera's own id in a file is skipped, not merged ── */
const dup = JSON.parse(await evalIn(`(async () => { try {
  ${MAKE_FRAME}
  const before = { rollId: state.rollId, frames: state.frames.length };
  const v = validateBackup({ app: 'pocketroll', schemaVersion: 2, rolls: [], scans: [],
    inCamera: { id: 'roll-wait-1', status: 'shooting', camId: 'af35m', filmId: 'portra400', iso: 400,
      capacity: 36, format: '35mm (135)', shotsLeft: 35, loadedAt: Date.now(), frames: [{ u: px, t: px }, { u: px, t: px }] } });
  const plan = planText(v);
  await applyBackup(v);
  ${STORED}
  ${SHELF}
  return JSON.stringify({ before, after: { rollId: state.rollId, frames: state.frames.length },
    plan, waiting: (state.waiting || []).map(w => w.id), stored, shelfShown });
} catch (e) { return JSON.stringify({ error: String(e) }); } })()`));
check(!dup.error && dup.after && dup.after.rollId === 'roll-wait-1' && dup.after.frames === 1,
  `the roll in the camera survived its own id appearing in a file`, `camera roll changed (${JSON.stringify(dup.after)})`);
check(/same roll as the camera/.test(dup.plan || '') && !dup.shelfShown,
  `the plan states the same-id entry is skipped`, `duplicate not stated (${JSON.stringify(dup)})`);
check((dup.stored || []).filter(r => r.id === 'roll-wait-1').length === 1,
  `one record for that id in the store`, `records piled up (${JSON.stringify(dup.stored)})`);

/* ── 5. gear the library does not have is refused with a reason; legacy names resolve ── */
const miss = JSON.parse(await evalIn(`(async () => { try {
  ${MAKE_FRAME}
  const badId = validateCurrentRoll({ id: 'roll-x', status: 'shooting', camId: 'no-such-body', filmId: 'gold200',
    capacity: 36, format: '35mm (135)', frames: [{ u: px }] });
  const legacy = validateCurrentRoll({ id: 'roll-y', status: 'shooting', cameraId: 'no-such-body',
    capacity: 36, frames: [{ u: px }] });
  const noGear = validateCurrentRoll({ id: 'roll-z', status: 'shooting', capacity: 36, frames: [{ u: px }] });
  const msgId = gearProblem({ id: 'roll-x', camId: 'no-such-body', filmId: 'gold200', frames: [{ u: px }] });
  const msgLegacy = gearProblem({ id: 'roll-y', cameraId: 'no-such-body', frames: [{ u: px }] });
  const okRec = validateCurrentRoll({ id: 'roll-ok', status: 'shooting', camId: 'trip35', filmId: 'gold200',
    capacity: 36, format: '35mm (135)', frames: [{ u: px }] });
  const namedRec = validateCurrentRoll({ id: 'roll-n', status: 'shooting', camera: 'Canon AF35M', film: 'Kodak Portra 400',
    capacity: 36, frames: [{ u: px }] });
  const oversized = validateCurrentRoll({ id: 'roll-o', status: 'shooting', camId: 'trip35', filmId: 'gold200',
    capacity: 36, format: '35mm (135)', frames: Array.from({ length: 40 }, () => ({ u: px })) });
  return JSON.stringify({ badId, legacy, noGear, msgId, msgLegacy,
    okId: okRec && okRec.id, namedId: namedRec && namedRec.id, namedCam: namedRec && namedRec.camId, namedFilm: namedRec && namedRec.filmId,
    oversized });
} catch (e) { return JSON.stringify({ error: String(e) }); } })()`));
check(!miss.error && miss.badId === null && miss.legacy === null,
  `unknown camera id refused; a legacy cameraId pointing at a missing body is refused too`, `gear validation weak (${JSON.stringify(miss)})`);
check(/does not have that body/.test(miss.msgId || '') && /roll-y/.test(miss.msgLegacy || ''),
  `the refusal names the gear that is missing`, `reason not stated (${JSON.stringify(miss)})`);
check(miss.noGear === null, `a record naming no gear at all is refused`, `no-gear record accepted`);
check(miss.okId === 'roll-ok' && miss.namedId === 'roll-n' && miss.namedCam === 'af35m' && miss.namedFilm === 'portra400',
  `a valid record restores; a legacy record naming gear by name resolves through the library`, `valid paths wrong (${JSON.stringify(miss)})`);
check(miss.oversized === null, `a roll over its own gate is refused`, `over-gate record accepted`);

/* ── 6. degraded device (no IndexedDB): no false claims, the file keeps what cannot land ── */
const deg = JSON.parse(await evalIn(`(async () => { try {
  ${MAKE_FRAME}
  const before = { rolls: state.rolls.length, scans: state.scans.length, rollId: state.rollId, frames: state.frames.length, waiting: (state.waiting || []).length };
  db = null; storageBroken = true;
  const v = validateBackup({ app: 'pocketroll', schemaVersion: 2,
    rolls: [{ id: 'deg-1', status: 'developed', developed: true, camera: 'Trip 35', film: 'Gold 200', iso: 200,
      developedAt: Date.now(), frames: [{ u: px, t: px }] }],
    scans: [{ id: 'deg-s1', u: px, date: Date.now() }, { id: 'deg-s2', u: px, date: Date.now() - 1 }],
    inCamera: { id: 'deg-latent', status: 'shooting', camId: 'trip35', filmId: 'gold200',
      capacity: 36, format: '35mm (135)', frames: [{ u: px, t: px }] },
    waiting: [{ id: 'deg-wait', status: 'shooting', camId: 'af35m', filmId: 'portra400',
      capacity: 36, frames: [{ u: px, t: px }] }] });
  await applyBackup(v);
  const shelf = JSON.parse(localStorage.getItem('pocketroll-archive-v1') || '[]');
  return JSON.stringify({ before, after: { rolls: state.rolls.length, scans: state.scans.length,
      rollId: state.rollId, frames: state.frames.length, waiting: (state.waiting || []).length },
    shelfIds: shelf.map(r => r.id), toast: (document.getElementById('toast') || {}).textContent || '' });
} catch (e) { return JSON.stringify({ error: String(e) }); } })()`));
check(!deg.error, `degraded restore ran`, `degraded phase error (${deg.error})`);
check(deg.after && deg.after.scans === deg.before.scans && deg.after.waiting === deg.before.waiting
  && deg.after.rollId === deg.before.rollId && deg.after.frames === (deg.before.frames ?? deg.after.frames),
  `scans, waiting rolls and the camera are NOT claimed as restored on a degraded device`, `false claims (${JSON.stringify(deg.after)})`);
check((deg.shelfIds || []).includes('deg-1'), `the developed roll lands in the small shelf that survives a refresh`, `small shelf empty (${JSON.stringify(deg.shelfIds)})`);
check(/stay in your file/.test(deg.toast || ''), `the toast says what stayed in the file instead of success`, `toast dishonest (${JSON.stringify(deg.toast)})`);

proc.kill();
console.log(ok.every(l => l.startsWith('PASS')) ? 'ALL GREEN' : 'FAILURES');
process.exit(ok.every(l => l.startsWith('PASS')) ? 0 : 1);
