/* POCKETROLL — storage layer 3/4: developed rolls, scans, and whole-roll export.
   A developed roll replaces its shooting record under the SAME id — one roll, one record.
   A failed write never silently drops rolls: they stay visible and the user is told the one
   thing that actually rescues them (the backup export). */
'use strict';

function migrateRoll(r){
  // old shelf record → full roll record (nothing is lost on migration)
  const frames = (r.frames || []).map(u => typeof u === 'string' ? { u, t: u, fav: false } : { u: u.u, t: u.t || u.u, fav: !!u.fav, ...(u.meta ? { meta: u.meta } : {}) });
  return { id: r.id, status: 'developed', camId: r.camId || '', cam: r.cam || 'unknown body',
    filmId: r.filmId || '', film: r.film || 'unknown stock', iso: r.iso || null,
    format: r.format || '',
    loadedAt: r.loadedAt || r.date || Date.now(), developedAt: r.developedAt || r.date || Date.now(),
    notes: r.notes || '', frames };
}
async function loadArchives(){
  try {
    db = await openDB();
    let all = await idbGetAll(DB_STORE);
    const developed = all.filter(r => r.status !== 'shooting');
    if (!developed.length) { // one-time migration of the legacy localStorage shelf
      try {
        const legacy = JSON.parse(localStorage.getItem(ARCHIVE_KEY)) || [];
        for (const r of legacy) { const rec = migrateRoll(r); await idbPut(rec); developed.push(rec); }
        if (legacy.length) localStorage.removeItem(ARCHIVE_KEY);
      } catch {}
    }
    /* Undeveloped rolls are not archive. Exactly one record may be the camera's roll (no
       pending mark); anything else is a WAITING roll on the shelf. If storage ever holds more
       than one unmarked shooting record — a buggy older import — the newest one is the camera's
       roll and the rest are demoted to waiting right here, so storage never keeps ambiguous
       chamber rolls and a camera never accidentally has several shooting rolls. */
    const shooting = all.filter(r => r.status === 'shooting').sort((a, b) => (b.loadedAt || 0) - (a.loadedAt || 0));
    state.chamber = shooting[0] || null;
    state.waiting = shooting.slice(1);
    if (state.waiting.length) {
      for (const r of state.waiting) { r.pending = true; try { await idbPut(r); } catch {} }
      toast(`${state.waiting.length} undeveloped roll${state.waiting.length === 1 ? '' : 's'} found · the camera keeps its own roll · the others wait on the ROLL page`);
    }
    state.rolls = developed.map(r => ({ ...r, frames: hydrateFrames(r.frames) }))
      .sort((a, b) => (b.developedAt || 0) - (a.developedAt || 0));
    /* Scans rest as Blobs like frames: hydrate them back into object URLs for display, and
       the hidden Blob handle rides along so the next write stores the image again. */
    try { state.scans = hydrateFrames(await idbGetAll(SCAN_STORE)).sort((a, b) => (b.date || 0) - (a.date || 0)); } catch { state.scans = []; }
    try { await loadJournals(); } catch {}
  } catch (e) {
    db = null; storageBroken = true; // degraded environment: small local shelf, stated plainly
    try { state.rolls = JSON.parse(localStorage.getItem(ARCHIVE_KEY)) || []; } catch { state.rolls = []; }
    state.chamber = null; state.waiting = [];
    try { await loadJournals(); } catch {} // journals are text; they can live on a degraded device
    toast('device storage unavailable · photos live in this session only — export a backup from GALLERY');
  }
}
async function persistRoll(rec){
  state.rolls.unshift(rec);
  state.rolls.sort((a, b) => (b.developedAt || 0) - (a.developedAt || 0));
  if (db) {
    try { await idbPut(dehydrateRecord(rec)); }
    catch (e) { toast(isQuotaError(e) ? 'device storage is full · this roll could not be written — export a backup from GALLERY, then free space' : 'could not write to the archive · EXPORT BACKUP in GALLERY to keep this roll'); }
  } else {
    try { localStorage.setItem(ARCHIVE_KEY, JSON.stringify(await jsonRecords(state.rolls.slice(0, 6)))); } catch {}
    if (state.rolls.length > 6) toast('small local shelf holds only 6 rolls · export a backup from GALLERY');
  }
}
async function updateRoll(rec){
  if (db) { try { await idbPut(dehydrateRecord(rec)); } catch (e) { toast(isQuotaError(e) ? 'device storage is full · that change could not be written — export a backup from GALLERY' : 'could not save that change · export a backup from GALLERY'); } }
  else { try { localStorage.setItem(ARCHIVE_KEY, JSON.stringify(await jsonRecords(state.rolls.slice(0, 6)))); } catch {} }
}
/* In-memory record → IndexedDB shape: the Blobs go back in, the display object URLs stay out. */
function dehydrateRecord(rec){ return { ...rec, frames: dehydrateFrames(rec.frames) }; }
/* In-memory records → JSON-safe shape for the small degraded shelf: every image leaves as a
   data URL, the interchange format every version of this app has written. */
async function jsonRecords(list){
  return Promise.all((list || []).map(async r => ({ ...r, frames: await jsonFrames(r.frames) })));
}
/* A roll the user no longer wants. The record and its prints leave the store together — a
   half-deleted shelf would be a shelf of missing photos. A failed delete puts the roll back
   exactly where it was: nothing disappears until the store agrees. The roll still in the
   camera is never handled here; that one is resolved on the deck's roll page. */
async function deleteArchivedRoll(rec){
  const at = state.rolls.findIndex(r => r.id === rec.id);
  if (at < 0) return false;
  state.rolls.splice(at, 1);
  if (db) {
    try { await idbDelete(rec.id); }
    catch { state.rolls.splice(at, 0, rec); toast('could not remove that roll · export a backup from GALLERY to keep anything else'); return false; }
  } else {
    try { localStorage.setItem(ARCHIVE_KEY, JSON.stringify(await jsonRecords(state.rolls.slice(0, 6)))); } catch {}
  }
  // the record left the store for good: the object URLs its prints displayed through are
  // no longer needed and are revoked — the Blob data left with the record itself
  releaseFrameImages(rec.frames);
  // the journal belongs to the roll: it leaves with the roll it described
  await saveJournal({ rollId: rec.id });
  return true;
}
function thumbOf(url){
  return new Promise(res => {
    const img = new Image(); img.src = url;
    img.onload = () => {
      const c = document.createElement('canvas');
      const w = Math.min(320, img.naturalWidth);
      c.width = w; c.height = Math.round(w * img.naturalHeight / img.naturalWidth);
      c.getContext('2d').drawImage(img, 0, 0, w, c.height);
      res(c.toDataURL('image/jpeg', 0.75));
    };
    img.onerror = () => res(url);
  });
}
async function archiveRoll(){
  // the developed record replaces the shooting record under the SAME id — one roll, one record
  /* Frames keep their encoded Blobs and display sources: the record stores the Blob, the
     shelf displays through the object URL — and a frame whose image never settled is asked
     for one last time here, so the archive never files a blank where an exposure happened. */
  await Promise.all(state.frames.map(frameReady));
  const frames = [];
  for (const f of state.frames){
    const rf = { u: f.url, t: f.t || await thumbOf(f.url), fav: false, ...(f.meta ? { meta: f.meta } : {}) };
    /* The encoded Blobs ride along as hidden handles — not record data: the next write stores
       the image again from them, and no serialization of a record ever sees a Blob or a URL. */
    if (f.blob instanceof Blob) Object.defineProperty(rf, 'blob', { value: f.blob, enumerable: false });
    if (f.tblob instanceof Blob) Object.defineProperty(rf, 'tblob', { value: f.tblob, enumerable: false });
    frames.push(rf);
  }
  const rec = {
    id: state.rollId || ('roll-' + Date.now().toString(36)), status: 'developed', developed: true,
    camId: state.cam ? state.cam.id : '', cam: state.cam ? `${state.cam.brand} ${state.cam.model}` : 'scanned prints',
    filmId: state.film ? state.film.id : '', film: state.film ? `${state.film.brand} ${state.film.name}` : 'scanned prints',
    iso: state.film ? (state.film.iso || state.film.filter_params.iso || null) : null,
    // the negative the roll was shot on travels with the record: a 6×7 roll is not filed as 135
    format: state.cam?.format || '35mm (135)',
    loadedAt: state.loadedAt || Date.now(), developedAt: Date.now(),
    notes: '', frames,
  };
  state.rollId = null; // the roll has left the camera: it is archive now
  await persistRoll(rec);
  renderArchive();
}

/* ---------- whole-roll export: mini zip writer (stored, no compression) ---------- */
function crc32(buf){
  let c = ~0;
  for (let i = 0; i < buf.length; i++){ c ^= buf[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); }
  return (~c) >>> 0;
}
function zipStore(entries){
  const parts = [], central = [];
  let offset = 0;
  for (const e of entries){
    const nb = new TextEncoder().encode(e.name);
    const crc = crc32(e.data);
    const local = new Uint8Array(30 + nb.length);
    const dv = new DataView(local.buffer);
    dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true);
    dv.setUint32(14, crc, true); dv.setUint32(18, e.data.length, true); dv.setUint32(22, e.data.length, true);
    dv.setUint16(26, nb.length, true);
    local.set(nb, 30);
    parts.push(local, e.data);
    const cen = new Uint8Array(46 + nb.length);
    const cd = new DataView(cen.buffer);
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true);
    cd.setUint32(16, crc, true); cd.setUint32(20, e.data.length, true); cd.setUint32(24, e.data.length, true);
    cd.setUint16(28, nb.length, true); cd.setUint32(42, offset, true);
    cen.set(nb, 46);
    central.push(cen);
    offset += local.length + e.data.length;
  }
  const cenLen = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const ed = new DataView(end.buffer);
  ed.setUint32(0, 0x06054b50, true); ed.setUint16(8, entries.length, true); ed.setUint16(10, entries.length, true);
  ed.setUint32(12, cenLen, true); ed.setUint32(16, offset, true);
  const total = new Uint8Array(offset + cenLen + 22);
  let p = 0;
  for (const b of parts){ total.set(b, p); p += b.length; }
  for (const c of central){ total.set(c, p); p += c.length; }
  total.set(end, p);
  return total;
}
async function blobOf(dataUrl){
  if (dataUrl instanceof Blob) return new Uint8Array(await dataUrl.arrayBuffer()); // a record straight from the store
  const r = await fetch(dataUrl); return new Uint8Array(await r.arrayBuffer());
}
async function rollZip(r){
  const entries = [];
  for (let i = 0; i < r.frames.length; i++) entries.push({ name: `frame_${String(i + 1).padStart(2, '0')}.jpg`, data: await blobOf(r.frames[i].u) });
  entries.push({ name: 'roll.json', data: new TextEncoder().encode(JSON.stringify({ camera: r.cam, film: r.film, iso: r.iso, format: r.format || '', frames: r.frames.length, loaded: r.loadedAt, developed: r.developedAt, notes: r.notes, frames_meta: r.frames.map(f => f.meta || null) })) });
  const j = journalFor(r.id);
  if (j) entries.push({ name: 'journal.json', data: new TextEncoder().encode(JSON.stringify(j)) });
  return zipStore(entries);
}
function downloadBytes(bytes, name){
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes])); a.download = name; a.click();
}

/* ---------- metadata export (Stage 6): JSON sidecars ----------
   What the app actually knows about each frame, written down and nothing more:
   the simulated exposure recorded at the instant of the shutter, the real camera
   and stock it references (catalog facts), and an honest note that these are
   simulation images. Never sensor data from a physical camera — no invented GPS,
   serial numbers, or measured distances; the key set is fixed and pinned by
   test/metadata-check.mjs. Stage 7 folds these sidecars into the whole-roll zip. */
const SIDECAR_NOTE = 'POCKETROLL 35 renders these images with a film-simulation engine. '
  + 'This record describes the simulated exposure and the real camera and stock it '
  + 'references (catalog facts). It is not sensor data from a physical camera; '
  + 'distances are settings the app was dialled into, exposures are computed values.';
function frameSidecar(r, i){
  const f = r.frames[i]; if (!f) return null;
  const m = f.meta || {};
  const cam = (state.cameras || []).find(c => c.id === m.camId) || null;
  const film = (state.films || []).find(x => x.id === m.filmId) || null;
  return {
    file: `roll_${r.id}_${i + 1}.jpg`,
    frame: i + 1,
    of_frames: r.frames.length,
    roll_id: r.id,
    exposed_utc: Number.isFinite(m.ts) ? new Date(m.ts).toISOString() : null,
    camera: cam ? { id: cam.id, name: `${cam.brand} ${cam.model}`, year: cam.year ?? null,
                    format: cam.format || null,
                    lens: cam.lens ? `${cam.lens.focal_mm}mm ${cam.lens.aperture}` : null } : null,
    film: film ? { id: film.id, name: `${film.brand} ${film.name}`, iso: film.iso ?? null,
                   process: film.process ?? null } : null,
    exposure: {
      iso_in_use: m.iso ?? null,
      ev_comp_stops: Number.isFinite(m.ev) ? m.ev : 0,
      flash: m.flash || 'off',
      focus: m.focus || null,
      focus_dist: m.focusDist || null,
      focus_simulated: !!m.sim,
      ae_lock: !!m.aeLock,
      meter_ev: Number.isFinite(m.meterEv) ? m.meterEv : null,
    },
    simulation: SIDECAR_NOTE,
  };
}
function rollMetadata(r){
  const j = typeof journalFor === 'function' ? journalFor(r.id) : null;
  return {
    simulation: SIDECAR_NOTE,
    roll: {
      id: r.id, film: r.film, camera: r.cam, iso: r.iso ?? null, format: r.format || '',
      status: r.status || '', notes: r.notes || '',
      loaded_utc: Number.isFinite(r.loadedAt) ? new Date(r.loadedAt).toISOString() : null,
      developed_utc: Number.isFinite(r.developedAt) ? new Date(r.developedAt).toISOString() : null,
    },
    frames: r.frames.map((f, i) => frameSidecar(r, i)).filter(Boolean),
    journal: j || null,
  };
}
function metadataBytes(obj){ return new TextEncoder().encode(JSON.stringify(obj, null, 2)); }
