/* POCKETROLL — storage layer 2/4: the roll sitting in the camera.
   An undeveloped roll is data, not scratch state: it is written down when loaded and on
   every exposure, so closing the page never costs a photo the user already took. The record
   is also the interchange format — backup files carry the same shape. */
'use strict';

/* Rolls marked pending:true in the store WAIT for an empty chamber: a latent roll restored
   from a backup while the camera is busy, or one whose gear could not be loaded. Their
   records live in IndexedDB with the pending mark, so they survive refreshes and restarts;
   the deck offers them only once the chamber resolves. Exactly one record may be a
   chamber roll (pending absent) — waiting records never compete with it. */
function waitingRolls(){ return state.waiting || []; }
async function saveWaitingRoll(rec){
  if (!db) return false;
  try {
    await idbPut({ ...rec, pending: true });
    state.waiting = [...waitingRolls().filter(w => w.id !== rec.id), rec];
    renderRollPage();
    return true;
  } catch { toast('could not put that roll on the waiting shelf · export a backup from GALLERY to keep it'); return false; }
}
async function loadWaitingRoll(){
  if (rollInCamera()){ toast('the camera already holds a roll · develop it or open the back door first'); return false; }
  if (state.developed){ toast('the developed roll still belongs to this camera · archive it first'); return false; }
  const rec = waitingRolls()[0];
  if (!rec) return false;
  state.fogged = 0; // fog marks leave with the next roll, as a fresh spool does
  if (!restoreCurrentRoll(rec)) return false; // the toast inside names the gear that is missing
  state.waiting = waitingRolls().filter(w => w.id !== rec.id);
  try { await idbPut({ ...rec, pending: false }); }
  catch {
    state.rollId = null; state.frames = []; renderCounter(); renderStrip(); renderRollPage();
    toast('could not move the waiting roll into storage · nothing changed');
    return false;
  }
  renderRollPage();
  return true;
}

function newRollId(){ return 'roll-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7); }
function rollInCamera(){ return !!state.rollId && state.frames.length > 0 && !state.developed; }
function rollRecord(){
  return { id: state.rollId, status: 'shooting', developed: false,
    camId: state.cam?.id || '', cam: state.cam ? `${state.cam.brand} ${state.cam.model}` : 'unknown body',
    filmId: state.film?.id || '', film: state.film ? `${state.film.brand} ${state.film.name}` : 'unknown stock',
    iso: state.film?.iso || null, shotsLeft: state.shotsLeft, loadedAt: state.loadedAt || Date.now(),
    // the gate belongs to the body: a record must say how many frames its camera holds,
    // so restoring a 6×7 roll never comes back as a 36-frame 135 roll.
    capacity: rollCapacity(), format: state.cam?.format || '35mm (135)',
    // frames carry the metadata captured at their shutter (body/film/ISO/time/EV/flash/focus);
    // older records simply have no meta key — the shape stays valid without it.
    // Images travel as the Blobs the store holds (dehydrateFrames); a frame still encoding is
    // never written — the queue waits for it before the record lands.
    frames: dehydrateFrames(state.frames) };
}

/* ---------- the persist queue ----------
   A shutter press is not "saved" because the frame is in memory. Every exposure asks the
   queue for a write; the queue runs ONE write at a time, always of the latest state (a
   request that arrives mid-write coalesces into a re-run, so rapid exposures can never
   interleave into a half-old record), waits for frames whose image is still encoding, and
   reports honestly when a write fails — the frames stay in the camera either way. */
let rollSaving = false, rollDirty = false, rollLastSaved = 0, rollLastErr = null;
function rollPersistState(){ return { saving: rollSaving || rollDirty, error: rollLastErr, lastSaved: rollLastSaved }; }
async function rollSaveOnce(){
  if (!db || !state.rollId) { rollDirty = false; return; }
  await Promise.all(state.frames.map(frameReady)); // the record never lands half-written
  await idbPut(rollRecord());
  rollLastSaved = Date.now(); rollLastErr = null;
}
function queueSaveRoll(){
  rollDirty = true;
  if (rollSaving) return; // the running loop sees the mark and re-runs with the latest state
  rollSaving = true;
  (async () => {
    try {
      while (rollDirty){ rollDirty = false; await rollSaveOnce(); }
    } catch (e) {
      rollLastErr = e;
      toast(isQuotaError(e)
        ? 'device storage is full · this roll could not be written — export a backup from GALLERY, then free space'
        : 'could not save this roll · export a backup from GALLERY to keep it');
    } finally {
      rollSaving = false;
      renderRollPage(); // the roll page answers whether the last exposure reached the device
      if (rollDirty) queueSaveRoll();
    }
  })();
}
/* The last exposure must not die with the page: refresh, close, tab switch — the queue is
   given a bounded moment to drain before the document goes away. Best effort the platform
   allows, and the frames stay in memory meanwhile so nothing is silently lost. */
async function flushRollQueue(timeoutMs){
  const deadline = Date.now() + (timeoutMs || 1500);
  while ((rollSaving || rollDirty) && Date.now() < deadline) await sleep(25);
  if (rollDirty && !rollSaving && db && state.rollId) {
    try { rollDirty = false; await rollSaveOnce(); } catch {}
  }
}
async function saveCurrentRoll(){ queueSaveRoll(); }
async function dropCurrentRoll(){
  const id = state.rollId; state.rollId = null;
  if (db && id){ try { await idbDelete(id); } catch {} }
}
/* A scan rests in the store as a Blob too — the same discipline as a frame: the display URL
   is device-local, the image itself is the Blob. */
function scanRecord(s){
  return { id: s.id, u: s.blob instanceof Blob ? s.blob : (s.u || null), t: s.t || null,
    date: s.date, cam: s.cam, film: s.film, iso: s.iso };
}
async function saveScan(s){
  if (!db) return;
  try { await idbPut(scanRecord(s), SCAN_STORE); }
  catch (e) { toast(isQuotaError(e) ? 'device storage is full · that scan could not be written — export a backup from GALLERY' : 'could not save the scan · export a backup from GALLERY'); }
}
function restoreCurrentRoll(rec){
  const f = state.films.find(x => x.id === rec.filmId);
  const c = state.cameras.find(x => x.id === rec.camId);
  /* A latent frame belongs to the stock and body it was shot through: never load it into
     whatever gear happens to be selected now. If either is gone from the library, say so and
     leave the record on the shelf instead of reprinting the frames through the wrong camera. */
  if (!f || !c) {
    toast(`this roll names gear this app does not have (${rec.cam || 'unknown body'} · ${rec.film || 'unknown stock'}) · it stays on record, not loaded`);
    return false;
  }
  /* The pair in the record is checked against the declared formats too: a 120 roll cannot be
     reloaded into a 135 body and a 135 roll into a 120 chamber. The record keeps its own
     camera and film unchanged on the shelf — nothing is silently reinterpreted. */
  if (!filmFits(f, c)) {
    toast(`this roll pairs a ${filmFormats(f).join('/')} stock with a ${camFilmFormat(c)} body · it stays on record, not loaded`);
    return false;
  }
  /* The entitlement gate follows the record: a roll shot with Pro gear stays on record —
     its photos are never touched — until a verified code opens that gear again. Every
     caller keeps the record safe when this returns false (the waiting shelf, the boot
     fallback): nothing is deleted, nothing is reinterpreted. */
  if (!entitled(f) || !entitled(c)) {
    toast('this roll was shot with Pro gear · it stays on your record — every photo is untouched · unlock Pro to load it again');
    return false;
  }
  applyFilm(f);
  loadCamera(c, { quiet: true });
  state.rollId = rec.id; state.loadedAt = rec.loadedAt || Date.now();
  /* A record's images arrive as Blobs (this device's store) or data-URL strings (an older
     record, a backup file). Either way the frame displays through a string source and keeps
     its Blob for the next write — the store never receives an object URL. */
  state.frames = (rec.frames || []).map(fr => {
    const ub = fr.u instanceof Blob, tb = fr.t instanceof Blob;
    return { url: ub ? trackObjectURL(fr.u) : (fr.u ?? null),
      t: tb ? trackObjectURL(fr.t) : (fr.t || fr.u || null),
      blob: ub ? fr.u : undefined, tblob: tb ? fr.t : undefined,
      ...(fr.fav ? { fav: true } : {}),
      ...(fr.meta ? { meta: fr.meta } : {}) };
  });
  const cap = Number(rec.capacity) || rollCapacity();
  state.shotsLeft = Math.max(0, Math.min(cap, Number(rec.shotsLeft) || 0));
  state.developed = false; state.sheet = null;
  renderCounter(); renderStrip(); renderRollPage();
  if (state.frames.length) toast(`picked up where you left off · ${state.frames.length} frames still latent`);
  return true;
}
