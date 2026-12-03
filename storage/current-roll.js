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
    // older records simply have no meta key — the shape stays valid without it
    frames: state.frames.map(f => ({ u: f.url, t: f.t || f.url, fav: false, ...(f.meta ? { meta: f.meta } : {}) })) };
}
async function saveCurrentRoll(){
  if (!db || !state.rollId) return;
  try { await idbPut(rollRecord()); }
  catch { toast('could not save this roll · export a backup from GALLERY to keep it'); }
}
async function dropCurrentRoll(){
  const id = state.rollId; state.rollId = null;
  if (db && id){ try { await idbDelete(id); } catch {} }
}
async function saveScan(s){
  if (!db) return;
  try { await idbPut(s, SCAN_STORE); }
  catch { toast('could not save the scan · export a backup from GALLERY'); }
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
  applyFilm(f);
  loadCamera(c, { quiet: true });
  state.rollId = rec.id; state.loadedAt = rec.loadedAt || Date.now();
  state.frames = (rec.frames || []).map(fr => ({ url: fr.u, t: fr.t || fr.u, ...(fr.meta ? { meta: fr.meta } : {}) }));
  const cap = Number(rec.capacity) || rollCapacity();
  state.shotsLeft = Math.max(0, Math.min(cap, Number(rec.shotsLeft) || 0));
  state.developed = false; state.sheet = null;
  renderCounter(); renderStrip(); renderRollPage();
  if (state.frames.length) toast(`picked up where you left off · ${state.frames.length} frames still latent`);
  return true;
}
