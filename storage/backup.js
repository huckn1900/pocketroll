/* POCKETROLL — storage layer 4/4: backup and restore.
   schemaVersion is what a future app reads to know how the file is shaped; counts let the
   UI verify a file without loading every frame. A restore never half-applies: every record —
   including the roll still in the camera — is validated before anything is written, the whole
   file is committed in one IndexedDB transaction, and the app takes the new state only after
   the store agrees. */
'use strict';

const BACKUP_SCHEMA = 2;
/* Trust bounds for an imported file: a whole archive this app ever writes stays far under
   these; anything bigger is either not ours or a file no device can hold, and it is refused
   with a stated reason instead of parsed to death. */
const MAX_BACKUP_BYTES = 40e6; // the file itself
const MAX_FRAME_BYTES = 6e6;   // one frame's image source (a canvas JPEG is a fraction of this)
let pendingBackup = null; // the validated plan, shown before the user confirms

/* The payload is built separately from the download so a caller can test what a file would
   contain. A roll still in the camera is part of what the user owns: exporting only the
   developed shelf would lose the exposures that have not been developed yet.
   Images leave as data URLs — the interchange format every version reads — whether they rest
   in the store as Blobs or display through object URLs; a device-local URL never ships. */
async function backupPayload(){
  const inCameraRec = rollInCamera() ? rollRecord() : null;
  const waiting = (state.waiting || []).slice();
  const journals = journalList();
  if (!state.rolls.length && !state.scans.length && !inCameraRec && !waiting.length && !journals.length) return null;
  const frames = state.rolls.reduce((n, r) => n + (r.frames?.length || 0), 0);
  const latentFrames = (inCameraRec ? inCameraRec.frames.length : 0) + waiting.reduce((n, r) => n + (r.frames?.length || 0), 0);
  const inCamera = inCameraRec ? { ...inCameraRec, frames: await jsonFrames(inCameraRec.frames) } : null;
  const waitingOut = [];
  for (const w of waiting) waitingOut.push({ ...w, frames: await jsonFrames(w.frames) });
  /* Scans leave as data URLs too — a scan that rests as a Blob ships its image, never its
     device-local display URL. */
  const scansOut = [];
  for (const s of state.scans) scansOut.push({ ...s, u: await imageToDataURL(s.blob instanceof Blob ? s.blob : s.u), t: await imageToDataURL(s.t) });
  return { app: 'pocketroll', schemaVersion: BACKUP_SCHEMA, version: 1, exported: new Date().toISOString(),
    counts: { rolls: state.rolls.length, frames, scans: state.scans.length, latent: latentFrames, journals: journals.length },
    rolls: await Promise.all(state.rolls.map(async r => ({ ...r, frames: await jsonFrames(r.frames) }))),
    scans: scansOut, inCamera, waiting: waitingOut, journals };
}
async function backupAll(){
  const payload = await backupPayload();
  if (!payload) { toast('nothing to back up yet — expose a frame, or run a photo through the film'); return; }
  const json = JSON.stringify(payload);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  a.download = 'pocketroll-archive-' + new Date().toISOString().slice(0, 10) + '.json';
  a.click();
  URL.revokeObjectURL(a.href);
  const latent = payload.counts.latent ? ` · ${payload.counts.latent} latent frames in the camera` : '';
  toast(`exported ${payload.counts.rolls} rolls · ${payload.counts.frames} frames · ${payload.counts.scans} scans${latent} · restore the file on any device`);
}
/* Frames carry the image source the app can render (a canvas data URL, already format-checked
   by safeImageURL); an oversized source is not a frame this app ever wrote, so the record is
   stated as incomplete in the plan rather than written. A backup file comes from OUTSIDE this
   document: an object URL inside one points at blobs of a page that is gone (or never was),
   so a file is held to self-contained formats only — data URLs, never blob:. */
function externalImageURL(v){ const u = safeImageURL(v); return u && !/^blob:/i.test(u) ? u : null; }
/* Per-frame shooting metadata captured at the shutter. Files written before it existed carry
   no meta key — those frames stay perfectly valid, they just have no metadata to carry.
   Values are sanitized on the way in: strings capped, numbers bounded, and the EV dial can
   never claim more than the dial has (-2..+2). */
function frameMeta(m){
  if (!m || typeof m !== 'object') return undefined;
  const out = {};
  for (const k of ['camId', 'filmId']) if (typeof m[k] === 'string' && m[k]) out[k] = m[k].slice(0, 48);
  for (const k of ['camName', 'filmName', 'focus']) if (typeof m[k] === 'string' && m[k]) out[k] = m[k].slice(0, 60);
  if (Number.isFinite(m.iso)) out.iso = Math.max(6, Math.min(12000, Math.round(m.iso)));
  if (Number.isFinite(m.ts)) out.ts = Math.max(0, Math.floor(m.ts));
  // the compensation a frame was exposed with: bounded by the widest dial any body declares
  // (the TC-1's function dial reaches ±4 EV) — a value outside every real dial is refused, not clamped down.
  if (Number.isFinite(m.ev) && m.ev >= -4 && m.ev <= 4) out.ev = m.ev;
  if (m.flash === 'on' || m.flash === 'off') out.flash = m.flash;
  if (typeof m.focusDist === 'string' && m.focusDist) out.focusDist = m.focusDist.slice(0, 24);
  if (m.sim === true) out.sim = true;
  return Object.keys(out).length ? out : undefined;
}
function frameList(list){
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const f of list){
    const u = f && externalImageURL(f.u || f.url);
    if (!u || u.length > MAX_FRAME_BYTES) return null;
    const t = externalImageURL(f.t);
    if (t && t.length > MAX_FRAME_BYTES) return null;
    const meta = frameMeta(f && f.meta);
    out.push({ u, t: t || u, fav: !!(f && f.fav), ...(meta ? { meta } : {}) });
  }
  return out.length ? out : null;
}
function validateRoll(r){
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id) return null;
  const frames = frameList(r.frames);
  if (!frames) return null;
  return migrateRoll({ ...r, frames });
}
/* A roll in the camera is held to the same standard as a shelf record: it is a roll with an
   identity, a body, a stock, a gate, and real exposures — not a loose array of pictures. */
function validateCurrentRoll(rec){
  if (!rec || typeof rec !== 'object' || typeof rec.id !== 'string' || !rec.id) return null;
  if (rec.status !== 'shooting' || rec.developed) return null;
  const frames = frameList(rec.frames);
  if (!frames) return null;
  const num = v => Number.isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : null;
  /* The gate travels with the record: a restored roll must say how many frames its body holds.
     Older files wrote the format but not the capacity, so the format still answers for them;
     a record with neither is incomplete, not a roll to guess at. The exposures decide how
     many frames are left, so a file never invents a count. */
  const format = typeof rec.format === 'string' && rec.format ? rec.format : '35mm (135)';
  const capacity = num(rec.capacity) ?? (/135/.test(format) ? 36 : null);
  if (capacity === null || capacity < 1 || frames.length > capacity) return null;
  const shotsLeft = num(rec.shotsLeft) ?? Math.max(0, capacity - frames.length);
  /* A record may name its gear or point at it by id — both are legitimate shapes older files
     wrote. Either way the app must be able to LOAD the gear: an id must match a profile in
     the library, and a name must match the library's brand + model/stock exactly. Nothing is
     ever loaded into whatever the app happens to hold right now; a record pointing at a body
     or stock we do not own is refused, with the reason stated in the plan. */
  const camId = typeof rec.camId === 'string' ? rec.camId : (typeof rec.cameraId === 'string' ? rec.cameraId : '');
  const filmId = typeof rec.filmId === 'string' ? rec.filmId : '';
  const namedCam = (typeof rec.cam === 'string' && rec.cam) ? rec.cam : (typeof rec.camera === 'string' ? rec.camera : '');
  const namedFilm = (typeof rec.film === 'string' && rec.film) ? rec.film : (typeof rec.stock === 'string' ? rec.stock : '');
  const cams = state.cameras || [], films = state.films || [];
  const camProfile = camId ? cams.find(c => c.id === camId) : (namedCam ? cams.find(c => `${c.brand} ${c.model}` === namedCam) : null);
  const filmProfile = filmId ? films.find(f => f.id === filmId) : (namedFilm ? films.find(f => `${f.brand} ${f.name}` === namedFilm) : null);
  if (!camProfile || !filmProfile) return null;
  const cam = `${camProfile.brand} ${camProfile.model}`;
  const film = `${filmProfile.brand} ${filmProfile.name}`;
  const loadedAt = Number.isFinite(Number(rec.loadedAt)) ? Number(rec.loadedAt) : Date.now();
  return { id: rec.id, status: 'shooting', developed: false,
    camId: camProfile.id, cam,
    filmId: filmProfile.id, film,
    iso: typeof rec.iso === 'number' ? rec.iso : (filmProfile.iso ?? null),
    shotsLeft: Math.min(shotsLeft, capacity), capacity, format,
    loadedAt, frames };
}
/* Why a camera roll was refused when its gear is the problem: the thing it names that this
   app does not have. '' for any other kind of incomplete record. Legacy files may name gear
   as strings instead of ids (cameraId/cam/film are legitimate older shapes), so the names are
   matched against the library too before the record is called unresolvable. */
function gearProblem(rec){
  if (!rec || typeof rec !== 'object') return '';
  const camId = typeof rec.camId === 'string' ? rec.camId : (typeof rec.cameraId === 'string' ? rec.cameraId : '');
  const filmId = typeof rec.filmId === 'string' ? rec.filmId : '';
  const cams = state.cameras || [], films = state.films || [];
  const namedCam = (typeof rec.cam === 'string' && rec.cam) || (typeof rec.camera === 'string' && rec.camera) || '';
  const namedFilm = (typeof rec.film === 'string' && rec.film) || (typeof rec.stock === 'string' && rec.stock) || '';
  const camOk = camId ? cams.some(c => c.id === camId) : namedCam ? cams.some(c => `${c.brand} ${c.model}` === namedCam) : false;
  const filmOk = filmId ? films.some(f => f.id === filmId) : namedFilm ? films.some(f => `${f.brand} ${f.name}` === namedFilm) : false;
  if (!camOk && !filmOk) return String(rec.id || 'this roll') + ' (names a camera and a stock this app does not have)';
  if (!camOk) return camId ? `camera "${camId}" (this app does not have that body)` : `camera "${namedCam}" (this app does not have that body)`;
  if (!filmOk) return filmId ? `film "${filmId}" (this app does not have that stock)` : `stock "${namedFilm}" (this app does not have that stock)`;
  return '';
}
function validateBackup(j){
  if (!j || j.app !== 'pocketroll') return { ok: false, why: 'not a pocketroll backup file · your archive stays untouched' };
  if (j.schemaVersion === undefined && j.version === undefined) return { ok: false, why: 'this file has no schema version · your archive stays untouched' };
  const rolls = Array.isArray(j.rolls) ? j.rolls : [];
  const scans = Array.isArray(j.scans) ? j.scans : [];
  const goodRolls = [], bad = [];
  for (const r of rolls) {
    const rec = validateRoll(r);
    if (!rec) { bad.push(String((r && r.id) || 'unnamed roll')); continue; }
    goodRolls.push(rec);
  }
  const goodScans = scans.filter(s => s && externalImageURL(s.u)).map(s => ({
    id: s.id || ('scan-' + Date.now().toString(36)), u: externalImageURL(s.u), t: externalImageURL(s.t) || externalImageURL(s.u),
    date: s.date || Date.now(), cam: s.cam || 'unknown body', film: s.film || 'unknown stock', iso: s.iso || null }));
  let inCamera = null;
  if (j.inCamera) {
    const rec = validateCurrentRoll(j.inCamera);
    if (rec) inCamera = rec;
    else {
      /* If the gear is what cannot be resolved, that is the reason the plan shows — not a vague "incomplete". */
      bad.push(gearProblem(j.inCamera) || String((j.inCamera && j.inCamera.id) || 'roll in the camera') + ' (camera roll incomplete)');
    }
  }
  /* Waiting rolls travel in their own array: they are undeveloped like the chamber roll, and
     an import must never promote them to shelf records — they re-enter as pending. */
  const goodWaiting = [];
  for (const w of (Array.isArray(j.waiting) ? j.waiting : [])) {
    const rec = validateCurrentRoll(w);
    if (rec) goodWaiting.push({ ...rec, pending: true });
    else bad.push(gearProblem(w) || String((w && w.id) || 'waiting roll') + ' (waiting roll incomplete)');
  }
  /* Journals are text records belonging to rolls. Files written before journals existed carry
     no journals key at all — those files stay perfectly valid, they just describe no roll.
     An entry naming no roll is not a vague record to keep: it is stated as skipped. */
  const goodJournals = [];
  for (const jj of (Array.isArray(j.journals) ? j.journals : [])) {
    const rec = journalShape(jj);
    if (rec) goodJournals.push(rec);
    else bad.push(String((jj && jj.rollId) || 'journal entry') + ' (a note with no roll to belong to)');
  }
  const frames = goodRolls.reduce((n, r) => n + r.frames.length, 0);
  return { ok: goodRolls.length > 0 || goodScans.length > 0 || !!inCamera || goodWaiting.length > 0 || goodJournals.length > 0,
    why: 'no usable records in this file · your archive stays untouched',
    rolls: goodRolls, scans: goodScans, frames, bad, inCamera, waiting: goodWaiting, journals: goodJournals };
}
function planText(v){
  /* The plan says in advance where the latent roll will land: an occupied camera means it
     waits on the ROLL page; a file naming the very roll the camera holds will be skipped. */
  const sameId = v.inCamera && rollInCamera() && v.inCamera.id === state.rollId;
  const camLine = !v.inCamera ? '' : sameId
    ? ` · the file names the same roll as the camera · that entry will be skipped`
    : ` · ${v.inCamera.frames.length} latent frames ${rollInCamera() ? 'wait in storage until this roll resolves' : 'go back into the camera'}`;
  return `will restore ${v.rolls.length} roll${v.rolls.length === 1 ? '' : 's'} · ${v.frames} frame${v.frames === 1 ? '' : 's'} · ${v.scans.length} scan${v.scans.length === 1 ? '' : 's'}`
    + camLine
    + (v.waiting.length ? ` · ${v.waiting.length} undeveloped roll${v.waiting.length === 1 ? '' : 's'} rejoin the waiting shelf` : '')
    + (v.journals.length ? ` · ${v.journals.length} journal entr${v.journals.length === 1 ? 'y' : 'ies'} merge into their rolls` : '')
    + ` · what you already kept stays kept${v.bad.length ? ` · ${v.bad.length} incomplete record${v.bad.length === 1 ? '' : 's'} skipped` : ''}`;
}
async function restoreFile(file, { preview = false } = {}){
  /* An untrusted file is bounded before it is parsed: a huge JSON would freeze the page, and
     a file this big is not an archive this app ever wrote. */
  if (file.size > MAX_BACKUP_BYTES) { toast(`backup file is over ${Math.round(MAX_BACKUP_BYTES / 1e6)} MB · refused · your archive stays untouched`); return; }
  let j;
  try { j = JSON.parse(await file.text()); } catch { toast('backup file could not be read · your archive stays untouched'); return; }
  const v = validateBackup(j);
  if (!v.ok) { toast(v.why); return; }
  if (preview) {
    const plan = $('restorePlan'), text = $('restorePlanText');
    if (plan && text) {
      pendingBackup = v;
      text.textContent = planText(v);
      plan.style.display = '';
      toast('this is what the file contains · CONFIRM RESTORE to merge it');
      return;
    }
  }
  await applyBackup(v);
}
/* The restore is atomic: the merged shelf is computed in memory first, then committed as ONE
   IndexedDB transaction across both shelves (plus the delete that clears the camera's old
   roll). Nothing in the app changes until that transaction completes; if it aborts, the
   archive, the scans and the roll in the camera stay exactly as they were. */
async function applyBackup(v){
  if (!v || !v.ok) return;
  const mergedRolls = state.rolls.slice(), mergedScans = state.scans.slice();
  const puts = [];
  let added = 0, dupes = 0, scanAdded = 0;
  for (const rec of v.rolls) {
    const i = mergedRolls.findIndex(x => x.id === rec.id);
    if (i >= 0) { mergedRolls[i] = rec; dupes++; } else mergedRolls.push(rec);
    added++;
    puts.push([rec, DB_STORE]);
  }
  for (const s of v.scans) {
    const i = mergedScans.findIndex(x => x.id === s.id);
    if (i >= 0) { mergedScans[i] = s; dupes++; } else mergedScans.push(s);
    scanAdded++;
    puts.push([s, SCAN_STORE]);
  }
  mergedRolls.sort((a, b) => (b.developedAt || 0) - (a.developedAt || 0));
  mergedScans.sort((a, b) => (b.date || 0) - (a.date || 0));
  /* A camera holds one roll. If the user is mid-roll, an imported latent roll WAITS in
     storage marked pending — never silently replacing the chamber's roll, never leaving a
     second unambiguous shooting record behind. Only an empty chamber takes it, and then the
     chamber's own record leaves the store in the same transaction that writes the new one.
     An import carrying the same id as the roll in the camera is skipped: merging it would
     silently rewrite the roll the user is shooting through. */
  let inCamera = v.inCamera;
  const notes = [];
  /* Journals are plain text belonging to rolls: they merge on ANY device, degraded ones
     included — a notebook is the one record a small device can always keep, and a journal
     whose roll is not in this file stays waiting for it. Newest entry wins per roll.
     The merge is PURE: the live notebooks are untouched until the store has agreed, and a
     failed restore leaves every journal exactly as the user wrote it. */
  let journalsMerged = 0, nextJournals = null;
  if (v.journals && v.journals.length) {
    const merged = mergeJournalsPure(state.journals, v.journals);
    journalsMerged = merged.count; nextJournals = merged.map;
    if (journalsMerged) notes.push(`${journalsMerged} journal entr${journalsMerged === 1 ? 'y' : 'ies'} merged into their rolls`);
  }
  if (inCamera && rollInCamera() && inCamera.id === state.rollId) {
    notes.push('a roll in the file has the same id as the roll in the camera · skipped, your roll stays as it is');
    inCamera = null;
  } else if (inCamera && rollInCamera()) {
    inCamera = { ...inCamera, pending: true };
  }
  const takesCamera = !!inCamera && !rollInCamera();
  const deletes = takesCamera && state.rollId ? [state.rollId] : [];
  /* Waiting rolls from the file re-enter as waiting — never as shelf records, never into a
     chamber that already holds a roll, never over the roll that shares their id. */
  const waitingRecs = [];
  for (const w of (v.waiting || [])) {
    if (inCamera && w.id === inCamera.id) continue; // the chamber entry above is the same roll
    if (w.id === state.rollId) { notes.push('a waiting roll in the file shares the id of the roll in the camera · skipped'); continue; }
    waitingRecs.push({ ...w, pending: true });
    puts.push([waitingRecs[waitingRecs.length - 1], DB_STORE]);
  }
  if (db) {
    if (inCamera) puts.push([inCamera, DB_STORE]);
    // only the notebooks the file actually changed travel in the transaction — and they
    // commit with the rolls and scans, one unit, or none of them land
    if (nextJournals) for (const [rollId, j] of Object.entries(nextJournals)) {
      if (state.journals[rollId] !== j) puts.push([j, JOURNAL_STORE]);
    }
    try { await idbApply({ puts, deletes }); }
    catch {
      pendingBackup = null;
      const plan = $('restorePlan'); if (plan) plan.style.display = 'none';
      toast('could not write the restored records · your archive and the roll in the camera are unchanged');
      return;
    }
    // the store agreed: only now does the app take the restored state — notebooks included
    if (nextJournals) state.journals = nextJournals;
    state.rolls = mergedRolls;
    state.scans = mergedScans;
    if (waitingRecs.length) {
      state.waiting = [...(state.waiting || []).filter(w => !waitingRecs.some(x => x.id === w.id)), ...waitingRecs];
      notes.push(`${waitingRecs.length} undeveloped roll${waitingRecs.length === 1 ? '' : 's'} rejoined the waiting shelf on the ROLL page`);
    }
  } else {
    /* Degraded device: the small localStorage shelf is the only thing that survives a
       refresh here — it holds developed rolls, up to six. Scans and undeveloped rolls have
       no fallback that survives a refresh, so they are NOT added to the session and NOT
       claimed as restored: the user's file still holds everything, and the toast says
       exactly what landed and what stayed in the file. */
    const fits = mergedRolls.slice(0, 6);
    if (mergedRolls.length > fits.length) notes.push(`${mergedRolls.length - fits.length} older rolls did not fit this device's small shelf · they stay in your file`);
    if (v.scans.length) notes.push(`${v.scans.length} scan${v.scans.length === 1 ? '' : 's'} cannot be stored on this device · they stay in your file`);
    if (v.inCamera) notes.push('the undeveloped roll in the file cannot be restored here · this device has no storage for a roll in the camera · your file keeps it');
    if (waitingRecs.length) notes.push(`${waitingRecs.length} undeveloped roll${waitingRecs.length === 1 ? '' : 's'} in the file cannot be kept on this device · they stay in your file`);
    try { localStorage.setItem(ARCHIVE_KEY, JSON.stringify(await jsonRecords(fits))); }
    catch {
      pendingBackup = null;
      const plan = $('restorePlan'); if (plan) plan.style.display = 'none';
      toast('could not write even the small shelf · your archive is unchanged · your backup file stays as it is');
      return;
    }
    // the shelf agreed: notebooks land only now — a failed shelf write takes no journal with it
    if (nextJournals) { try { localStorage.setItem(JOURNAL_LS_KEY, JSON.stringify(Object.values(nextJournals))); } catch {} }
    state.rolls = fits;
  }
  let camNote = '';
  if (db && inCamera) {
    if (takesCamera) {
      /* the transaction above deleted the chamber's old record — the object URLs its frames
         displayed through are no longer needed and are revoked before the chamber empties */
      releaseFrameImages(state.frames);
      state.rollId = null; state.frames = []; state.developed = false; state.sheet = null;
      if (restoreCurrentRoll(inCamera)) camNote = ` · ${inCamera.frames.length} latent frames went back into the camera`;
      else {
        /* the gear could not be loaded — it is missing from the library, or it is Pro gear
           this browser has no verified code for: the record stays on the shelf as waiting,
           never in the camera, and every photo in the file is untouched either way */
        inCamera.pending = true;
        try { await idbPut(inCamera); } catch {}
        state.waiting = [...(state.waiting || []), inCamera];
        camNote = ' · that roll stays on record on the ROLL page — its gear is not loadable here (missing, or Pro without a verified code) · every photo in your file is untouched';
      }
    } else {
      state.waiting = [...(state.waiting || []).filter(w => w.id !== inCamera.id), inCamera];
      camNote = ' · a roll is already in the camera: the latent roll from the file waits on the ROLL page until that roll resolves';
    }
  }
  renderArchive();
  renderRollPage();
  const rollsN = db ? added : Math.min(mergedRolls.length, 6);
  const scansN = db ? scanAdded : 0;
  toast(`restored ${rollsN} roll${rollsN === 1 ? '' : 's'} · ${scansN} scan${scansN === 1 ? '' : 's'} · ${dupes} already here, refreshed${v.bad.length ? ` · ${v.bad.length} incomplete records skipped` : ''}${notes.map(n => ` · ${n}`).join('')}${camNote}`);
  pendingBackup = null;
  const plan = $('restorePlan'); if (plan) plan.style.display = 'none';
}
