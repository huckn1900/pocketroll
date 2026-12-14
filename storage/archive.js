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
    const rf = { u: f.url, t: f.t || await thumbOf(f.url), fav: !!f.fav, ...(f.meta ? { meta: f.meta } : {}) };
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
/* The contact sheet of an archived roll, rebuilt from the record itself: the same
   generator the darkroom ran, with the labels the record carries and the journal
   as it stands now — a sheet always tells what the roll holds today. */
async function sheetForRoll(r){
  const j = typeof journalFor === 'function' ? journalFor(r.id) : null;
  const filmLabel = `${r.film || 'CONTACT PRINT'}${r.iso && !String(r.film || '').includes(String(r.iso)) ? ' ' + r.iso : ''}`.toUpperCase();
  return buildSheet(r.frames.map(f => f.u), { filmLabel, camModel: r.cam || 'SCAN', journal: j || null });
}
/* The README every whole-roll archive carries: what the folder is, what is in it,
   and the honesty clause in plain words — no folder in this app pretends to hold
   something it does not. */
function zipReadme(r){
  const d = (t) => Number.isFinite(t) ? new Date(t).toISOString() : 'unknown';
  const lines = [
    `POCKETROLL ${r.id}`, '',
    `camera:    ${r.cam || 'unknown'}`,
    `film:      ${r.film || 'unknown'}${r.iso ? ' · ISO ' + r.iso : ''}`,
    `format:    ${r.format || ''}`,
    `loaded:    ${d(r.loadedAt)}`,
    `developed: ${d(r.developedAt)}`,
    `frames:    ${r.frames.length}`,
  ];
  if (r.notes) lines.push(`notes:     ${r.notes}`);
  lines.push(
    '',
    'WHAT THIS IS',
    'A whole-roll archive from POCKETROLL 35, a film-simulation app. The images',
    'here are rendered by its simulation engine — they are not photographs from a',
    'physical camera, and no sensor data ever left a device.',
    '',
    'FOLDERS',
    'Developed/     the developed prints, full resolution, one per frame',
    'ContactSheet/  the lab contact sheet, rebuilt from these frames',
    'Metadata/      frame_01.json … per-frame records, plus roll.json for the roll',
    'Journal.json   the roll\'s notebook, if it has one',
    '',
    'Every record describes the simulated exposure and the real camera and stock',
    'it references. Distances are settings, exposures are computations — nothing',
    'here is measured. The full honesty note is in Metadata/roll.json.',
    '',
    `exported: ${new Date().toISOString()}`,
  );
  return lines.join('\n');
}
/* Whole-roll archive: one folder, honest contents — the developed prints, the
   contact sheet rebuilt from them, a JSON sidecar per frame, the roll record,
   the notebook, and a README that says plainly what all of it is. Stored, no
   compression: the prints are already JPEG; zipping them again buys nothing. */
async function rollZip(r){
  const root = `POCKETROLL_${r.id}`;
  const nn = (i) => String(i + 1).padStart(2, '0');
  const entries = [];
  for (let i = 0; i < r.frames.length; i++) entries.push({ name: `${root}/Developed/frame_${nn(i)}.jpg`, data: await blobOf(r.frames[i].u) });
  const sheet = await sheetForRoll(r);
  if (sheet) entries.push({ name: `${root}/ContactSheet/contact_sheet.jpg`, data: await blobOf(sheet) });
  for (let i = 0; i < r.frames.length; i++){
    const sc = frameSidecar(r, i);
    if (sc) entries.push({ name: `${root}/Metadata/frame_${nn(i)}.json`, data: metadataBytes(sc) });
  }
  entries.push({ name: `${root}/Metadata/roll.json`, data: metadataBytes(rollMetadata(r)) });
  const j = typeof journalFor === 'function' ? journalFor(r.id) : null;
  if (j) entries.push({ name: `${root}/Journal.json`, data: new TextEncoder().encode(JSON.stringify(j, null, 2)) });
  entries.push({ name: `${root}/README.txt`, data: new TextEncoder().encode(zipReadme(r)) });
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

/* ---------- photo book: a minimal PDF of the roll ----------
   No library and no re-encoding: each frame's JPEG rides into the file as a
   DCTDecode stream — the very bytes the archive holds — one page per frame at
   the frame's own proportions, after a cover that states what the book is.
   The writer tracks byte offsets exactly; test/zip-pdf-check.mjs re-reads
   every xref offset against the object it claims to point at. Cover text is
   ASCII (Helvetica's standard encoding): an em dash in a roll note prints as a
   dash — nothing else is silently dropped. A frame whose image never settled
   gets no page, and the cover says how many pages the book could print. */
function pdfEsc(s){ return String(s).replace(/[^\x20-\x7E]/g, '-').replace(/([\\()])/g, '\\$1'); }
/* A canvas JPEG carries APP2 (ICC) and sometimes APP1 (EXIF) segments. PDFium-class
   viewers (Android Chrome's PDF viewer included) have been observed to drop the whole
   page's image when a DCTDecode stream carries an APP2 segment it cannot reconcile —
   the book opens with blank pages. The entropy-coded data is untouched by removing the
   two segment classes: pixels stay byte-identical, the stream stays a legal baseline
   JPEG (SOI → DQT/SOF/DHT → SOS → EOI), and a JPEG without ICC is read as sRGB, which
   is exactly what the encoder wrote. */
function pdfJpeg(bytes){
  const out = []; let i = 0; const n = bytes.length;
  while (i < n - 1){
    if (bytes[i] === 0xFF && bytes[i + 1] === 0xD9){ out.push(bytes.subarray(i, i + 2)); break; }
    if (bytes[i] === 0xFF && bytes[i + 1] === 0xDA){ out.push(bytes.subarray(i)); break; } // entropy data to EOI
    if (bytes[i] === 0xFF && (bytes[i + 1] === 0xE1 || bytes[i + 1] === 0xE2)){ i += 2 + ((bytes[i + 2] << 8) | bytes[i + 3]); continue; }
    if (bytes[i] === 0xFF && bytes[i + 1] >= 0xC0 && bytes[i + 1] <= 0xCF && bytes[i + 1] !== 0xC4 && bytes[i + 1] !== 0xC8 && bytes[i + 1] !== 0xCC){
      const len = 2 + ((bytes[i + 2] << 8) | bytes[i + 3]); out.push(bytes.subarray(i, i + len)); i += len; continue;
    }
    out.push(bytes.subarray(i, i + 1)); i++;
  }
  const total = out.reduce((a, b) => a + b.length, 0);
  const u8 = new Uint8Array(total); let q = 0; for (const p of out){ u8.set(p, q); q += p.length; }
  return u8;
}
async function pdfFor(r, onPage){
  const enc = new TextEncoder();
  const pages = [];   // { w, h, jpeg } for every frame whose image exists
  const missing = []; // 0-based indexes of frames that produced no printable jpeg
  /* V4.6.1 §5 photo book reliability: a frame whose bytes never arrived (a blob
     the OS took back, a url that no longer resolves — fetch throws here, and a
     throw used to sink the whole book) or whose image never settles is no longer
     fatal, and no longer silent either: it is counted in `missing`, and the
     manifest travels with the bytes so the caller can refuse the book or name
     the partial one. The book never claims to hold what it does not hold. */
  for (let i = 0; i < r.frames.length; i++){
    const f = r.frames[i];
    let jpeg = null;
    if (f.u){
      try { jpeg = pdfJpeg(new Uint8Array(await blobOf(f.u))); }
      catch { jpeg = null; }
    }
    let dim = null;
    if (jpeg){
      dim = await new Promise(res => {
        const im = new Image(); im.src = f.u;
        im.onload = () => res({ w: im.naturalWidth || 0, h: im.naturalHeight || 0 });
        im.onerror = () => res(null);
      });
    }
    if (jpeg && dim && dim.w > 0 && dim.h > 0) pages.push({ w: dim.w, h: dim.h, jpeg });
    else missing.push(i);
    if (onPage) onPage(pages.length, r.frames.length);
  }
  const offs = [0];            // offs[n] = byte offset of object n
  const parts = [];
  let off = 0;
  const push = (u8) => { parts.push(u8); off += u8.length; };
  const obj = (body) => { offs.push(off); push(enc.encode(body)); };
  const streamObj = (num, dict, data) => {
    offs.push(off);
    push(enc.encode(`${num} 0 obj\n${dict}\nstream\n`));
    push(data);
    push(enc.encode('\nendstream\nendobj\n'));
  };
  push(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // %PDF-1.4 + binary marker
  // 1 catalog · 2 pages · 3 font · 4-5 cover · then three objects per frame page
  const kids = [4]; for (let i = 0; i < pages.length; i++) kids.push(6 + i * 3);
  obj('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  /* Kids entries are INDIRECT references — `[4 6 9]` is an array of integers, and a
     parser (or PDFium) that reads it finds no Page objects at all: the viewer counts
     /Count pages and renders every one of them blank. Each kid carries its `0 R`. */
  obj(`2 0 obj\n<< /Type /Pages /Kids [${kids.map(k => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>\nendobj\n`);
  obj('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
  const cover = [
    ['POCKETROLL 35', 20], [`ROLL ARCHIVE - ${r.id}`, 12], ['', 10],
    [`camera       ${r.cam || 'unknown'}`, 11],
    [`film         ${r.film || 'unknown'}${r.iso ? '   ISO ' + r.iso : ''}`, 11],
    [`format       ${r.format || ''}`, 11],
    [`loaded       ${Number.isFinite(r.loadedAt) ? new Date(r.loadedAt).toISOString() : 'unknown'}`, 11],
    [`developed    ${Number.isFinite(r.developedAt) ? new Date(r.developedAt).toISOString() : 'unknown'}`, 11],
    [`frames       ${pages.length === r.frames.length ? r.frames.length : pages.length + ' of ' + r.frames.length + ' (an exposure whose image never settled)'}`, 11],
    ['', 10],
    ['These images are rendered by POCKETROLL 35, a film-simulation engine.', 9],
    ['They are not photographs from a physical camera; no sensor data ever left', 9],
    ['a device. Distances are settings, exposures are computations. The roll', 9],
    ["archive this book came from carries every frame's record as JSON.", 9],
  ];
  let cs = 'BT\n72 756 Td\n';
  cover.forEach(([txt, size], i) => {
    if (i > 0) cs += '0 -17 Td\n';
    cs += `/F1 ${size} Tf\n(${pdfEsc(txt)}) Tj\n`;
  });
  cs += 'ET';
  const csBytes = enc.encode(cs);
  obj('4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>\nendobj\n');
  streamObj(5, `<< /Length ${csBytes.length} >>`, csBytes);
  pages.forEach((p, i) => {
    const pg = 6 + i * 3, ct = pg + 1, im = pg + 2;
    const W = 540, H = Math.max(1, Math.round(540 * p.h / p.w));
    obj(`${pg} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${im} 0 R >> >> /Contents ${ct} 0 R >>\nendobj\n`);
    const ccs = enc.encode(`q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`);
    streamObj(ct, `<< /Length ${ccs.length} >>`, ccs);
    streamObj(im, `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`, p.jpeg);
  });
  const xrefOff = off;
  let xref = `xref\n0 ${offs.length}\n0000000000 65535 f \n`;
  for (let n = 1; n < offs.length; n++) xref += `${String(offs[n]).padStart(10, '0')} 00000 n \n`;
  push(enc.encode(xref));
  push(enc.encode(`trailer\n<< /Size ${offs.length} /Root 1 0 R >>\nstartxref\n${xrefOff}\n%%EOF\n`));
  const total = new Uint8Array(off);
  let q = 0; for (const b of parts){ total.set(b, q); q += b.length; }
  /* The resolved value is the PDF bytes themselves — a Uint8Array, so byte-level
     callers (test/zip-pdf-check.mjs reads the result as bytes) keep working
     untouched — carrying the export manifest as properties: bytes (this same
     array), embedded (photos actually bound), intended (frames the roll
     carries), missing (0-based frame indexes that produced no jpeg). A caller
     that ships these bytes without reading the manifest ships a partial book as
     if it were complete; app.js's PHOTO BOOK handler refuses on missing. */
  Object.defineProperties(total, {
    bytes: { value: total },
    embedded: { value: pages.length },
    intended: { value: r.frames.length },
    missing: { value: missing },
  });
  return total;
}
