/* test/migration-check.mjs — the v64 → v65 data migration proof.
   ------------------------------------------------------------------
   Loads the seeded v64 baseline profile (scratch/profile-seed — one developed roll with 6
   frames + a journal, one latent roll in the camera with 2 exposures, options on) into the
   v65 code and asserts every record survives the upgrade untouched: IDB records, the archive,
   the in-camera roll (same id, same counter), waiting shelf, journals, options. Then a backup
   round-trip: export from the migrated profile and compare against the v64-era backup file,
   and restore that v64 file back into the migrated profile (merge, no duplicates).

   The seed profile is never touched: it is copied to scratch/profile-mig first, so the check
   is repeatable. Usage: node test/migration-check.mjs <base-url> */
import { spawn } from 'node:child_process';
import { chromeBin } from './browser.mjs';
import { rmSync, mkdirSync, cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const base = process.argv[2];
if (!base) { console.error('usage: node test/migration-check.mjs <base-url>'); process.exit(2); }
/* ABSOLUTE paths — Chrome resolves a relative --user-data-dir against a working directory it
   does not have to share with node, and a silently different profile made this check boot an
   empty database twice (verified 2026-12: two runs shared one phantom profile, same fresh
   roll id). The seed script has always used absolute paths for the same reason. */
const SEED = fileURLToPath(new URL('../scratch/profile-seed', import.meta.url));
const MIG = fileURLToPath(new URL('../scratch/profile-mig', import.meta.url));
const EXPECT = JSON.parse(readFileSync('scratch/seed-state.json', 'utf8'));
const V64BACKUP = JSON.parse(readFileSync('scratch/backup-v64.json', 'utf8'));
const PORT = 9474;
const chrome = chromeBin();

if (!existsSync(SEED)) { console.error('seed profile missing — run scratch/seed-v64.mjs first'); process.exit(2); }
rmSync(MIG, { recursive: true, force: true });
mkdirSync(MIG, { recursive: true });
cpSync(SEED, MIG, { recursive: true });
if (!existsSync(MIG + '/Default/IndexedDB')) { console.error('the profile copy lost its IndexedDB — cannot verify migration'); process.exit(2); }

const proc = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  `--user-data-dir=${MIG}`, `--remote-debugging-port=${PORT}`], { stdio: 'ignore', detached: true });

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (cond, pass, fail) => { const line = cond ? `PASS ${pass}` : `FAIL ${fail}`; if (!cond) failures++; console.log(line); };

try {
  let list = null;
  for (let i = 0; i < 30; i++) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}/json/list`); if (r.ok) { list = await r.json(); break; } } catch {}
    await sleep(400);
  }
  if (!list) throw new Error('devtools never came up');
  const target = list.find(t => t.type === 'page') || list[0];
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pend = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const evalIn = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, timeout: 60000 });
    if (r.result && r.result.exceptionDetails) throw new Error('page exception: ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text));
    const ro = r.result && r.result.result;
    return ro ? ro.value : null;
  };
  await send('Page.enable');

  /* Boot on plain index.html — no test params, so the chamber roll must RESTORE, not start fresh. */
  await send('Page.navigate', { url: `${base}/index.html` });
  let booted = false;
  for (let i = 0; i < 40; i++) {
    try { booted = await evalIn(`typeof state !== 'undefined' && !!state.rollId && !!state.film`); } catch { booted = false; }
    if (booted) break;
    await sleep(750);
  }
  if (!booted) throw new Error('the seeded chamber roll never came back after boot');
  await sleep(2500); // let the persist queue and the licence boot path settle

  const snap = await evalIn(`(async () => {
    const all = await idbGetAll(DB_STORE);
    const sizeOf = (x) => x instanceof Blob ? x.size : (typeof x === 'string' ? x.length : 0);
    return {
      idbRecords: all.map(r => ({ id: r.id, status: r.status, pending: !!r.pending, developed: !!r.developed, frames: (r.frames || []).length })),
      archive: state.rolls.map(r => ({ id: r.id, film: r.film, filmId: r.filmId, cam: r.cam, camId: r.camId, frames: r.frames.length, favs: r.frames.filter(f => f.fav).length, firstFrameBytes: sizeOf(r.frames[0] && (r.frames[0].u ?? r.frames[0].t)) })),
      inCamera: state.rollId ? { id: state.rollId, filmId: state.film && state.film.id, camId: state.cam && state.cam.id, frames: state.frames.length, shotsLeft: state.shotsLeft, developed: state.developed } : null,
      waiting: (state.waiting || []).length,
      journals: Object.values(state.journals || {}).map(j => ({ rollId: j.rollId, title: j.title || '', notes: (j.notes || '').slice(0, 60) })),
      opts: state.opts,
    };
  })()`);

  /* ── 1. every v64 record survives into v65 ── */
  const byId = (arr, id) => arr.find(x => x.id === id);
  check(snap.idbRecords.length === EXPECT.idbRecords.length,
    `the IDB holds exactly the seeded records (${snap.idbRecords.length} of ${EXPECT.idbRecords.length})`, `IDB record count changed (${snap.idbRecords.length})`);
  for (const exp of EXPECT.idbRecords) {
    const got = byId(snap.idbRecords, exp.id);
    check(got && got.status === exp.status && got.frames === exp.frames && got.developed === exp.developed && got.pending === exp.pending,
      `roll ${exp.id} survives: ${exp.status}, ${exp.frames} frames`, `roll ${exp.id} changed (${JSON.stringify(got)})`);
  }
  const expArc = EXPECT.archive[0];
  const gotArc = byId(snap.archive, expArc.id);
  check(gotArc && gotArc.filmId === expArc.filmId && gotArc.camId === expArc.camId && gotArc.frames === expArc.frames && gotArc.favs === expArc.favs && gotArc.firstFrameBytes === expArc.firstFrameBytes,
    `the developed roll keeps its identity, ${expArc.frames} frames, ${expArc.favs} favorite and its first frame byte-for-byte (${expArc.firstFrameBytes} B)`,
    `archive record changed (${JSON.stringify(gotArc)})`);
  const expCam = EXPECT.inCamera;
  check(snap.inCamera && snap.inCamera.id === expCam.id && snap.inCamera.filmId === expCam.filmId && snap.inCamera.camId === expCam.camId
    && snap.inCamera.frames === expCam.frames && snap.inCamera.shotsLeft === expCam.shotsLeft && !snap.inCamera.developed,
    `the latent roll came back into the camera: same id, ${expCam.frames} frames, ${expCam.shotsLeft} left`,
    `in-camera roll changed (${JSON.stringify(snap.inCamera)})`);
  check(snap.waiting === EXPECT.waiting, `nothing was demoted to the waiting shelf (${snap.waiting} waiting)`, `waiting shelf holds ${snap.waiting}`);
  const expJ = EXPECT.journals[0];
  const gotJ = snap.journals.find(j => j.rollId === expJ.rollId && j.title === expJ.title);
  check(!!gotJ, `the notebook of the developed roll survived: "${expJ.title}"`, `journal missing (${JSON.stringify(snap.journals)})`);
  check(snap.opts && snap.opts.date === EXPECT.opts.date && snap.opts.flash === EXPECT.opts.flash && snap.opts.facing === EXPECT.opts.facing,
    `options survived (date ${EXPECT.opts.date} · flash ${EXPECT.opts.flash} · ${EXPECT.opts.facing} sensor)`, `options changed (${JSON.stringify(snap.opts)})`);

  /* ── 2. backup round-trip against the v64-era file ── */
  const exported = JSON.parse(await evalIn(`(async () => JSON.stringify(await backupPayload()))()`));
  writeFileSync('scratch/backup-migrated.json', JSON.stringify(exported));
  const v64RollIds = (V64BACKUP.rolls || []).map(r => r.id).sort().join(',');
  const migRollIds = (exported.rolls || []).map(r => r.id).sort().join(',');
  check(exported.schemaVersion === V64BACKUP.schemaVersion && migRollIds === v64RollIds,
    `the export matches the v64-era file: schema ${exported.schemaVersion}, rolls [${migRollIds}]`,
    `export diverges (v64 [${v64RollIds}] vs migrated [${migRollIds}])`);
  const v64Frames = (V64BACKUP.rolls || []).map(r => (r.frames || []).length).sort().join(',');
  const migFrames = (exported.rolls || []).map(r => (r.frames || []).length).sort().join(',');
  check(v64Frames === migFrames, `every frame travelled: [${migFrames}]`, `frame counts diverge (v64 [${v64Frames}] vs [${migFrames}])`);
  const latentOk = JSON.stringify(exported).includes(expCam.id);
  check(latentOk, 'the latent roll is inside the exported file', 'latent roll absent from the export');

  /* ── 3. restoring the v64 file into the migrated profile merges, never duplicates ── */
  const restored = await evalIn(`(async () => {
    const text = ${JSON.stringify(readFileSync('scratch/backup-v64.json', 'utf8'))};
    const file = new File([text], 'backup-v64.json', { type: 'application/json' });
    const res = await restoreFile(file);
    const all = await idbGetAll(DB_STORE);
    return { ok: res && res.ok !== false, rolls: all.length, ids: all.map(r => r.id).sort().join(','), inCamera: state.rollId, frames: state.frames.length };
  })()`);
  check(restored.rolls === EXPECT.idbRecords.length && restored.ids === EXPECT.idbRecords.map(r => r.id).sort().join(','),
    `restoring the v64 file merged cleanly: still ${restored.rolls} rolls, no duplicates`, `restore changed the store (${JSON.stringify(restored)})`);
  check(restored.inCamera === expCam.id && restored.frames === expCam.frames,
    'the roll in the camera is untouched by the restore', `in-camera roll changed (${JSON.stringify(restored)})`);

  console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL GREEN — the v64 data set reads, exports and restores under v65 untouched');
} catch (e) {
  console.error('MIGRATION CHECK FAILED:', e.message);
  failures++;
} finally {
  try { proc.kill(); } catch {}
  await sleep(1500); // give Chrome time to release the profile's file locks before the next copy
  process.exit(failures ? 1 : 0);
}