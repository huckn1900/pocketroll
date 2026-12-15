/* POCKETROLL — storage layer 1/4: the device store.
   IndexedDB is the real store; localStorage holds settings and the legacy shelf being
   migrated once. If IDB is unavailable the app says so plainly instead of pretending the
   photos are safe, and asks for a backup export. Nothing here knows about the UI. */
'use strict';

const ARCHIVE_KEY = 'pocketroll-archive-v1'; // legacy shelf: migrated into IDB once
const DB_NAME = 'pocketroll-db', DB_STORE = 'rolls', SCAN_STORE = 'scans', JOURNAL_STORE = 'journals';
let db = null, storageBroken = false;
/* Single-flight: boot and the interface-migration read both touch the database at start;
   two concurrent opens of a shell database would each run the heal (delete + recreate) and
   one caller would keep an orphaned handle. One promise, one connection, one heal. */
let openPromise = null;
function openDB(){
  if (!openPromise) openPromise = doOpen().catch(e => { openPromise = null; throw e; });
  return openPromise;
}
function doOpen(){
  return new Promise((res, rej) => {
    if (!('indexedDB' in window)) { rej(new Error('no indexedDB')); return; }
    const rq = indexedDB.open(DB_NAME, 3);
    rq.onupgradeneeded = () => {
      const d = rq.result; // v2 adds the scan shelf, v3 the journal shelf; existing rolls are untouched
      if (!d.objectStoreNames.contains(DB_STORE)) d.createObjectStore(DB_STORE, { keyPath: 'id' });
      if (!d.objectStoreNames.contains(SCAN_STORE)) d.createObjectStore(SCAN_STORE, { keyPath: 'id' });
      if (!d.objectStoreNames.contains(JOURNAL_STORE)) d.createObjectStore(JOURNAL_STORE, { keyPath: 'rollId' });
    };
    rq.onerror = () => rej(rq.error || new Error('db open failed'));
    rq.onsuccess = () => {
      const d = rq.result;
      /* One targeted heal: a v3 database with NONE of the three stores is a shell (a buggy
         build once opened v3 without the upgrade handler); it cannot hold user data, so it
         is rebuilt once instead of leaving every transaction broken forever. Any database
         with at least one store is user data and is never touched here. */
      if (d.version === 3 && !d.objectStoreNames.contains(DB_STORE) &&
          !d.objectStoreNames.contains(SCAN_STORE) && !d.objectStoreNames.contains(JOURNAL_STORE)) {
        const name = d.name, v = d.version; d.close();
        const del = indexedDB.deleteDatabase(name);
        del.onsuccess = () => doOpen().then(res).catch(rej);
        del.onerror = () => rej(del.error || new Error('db heal failed'));
        del.onblocked = () => rej(new Error('db heal blocked'));
        return;
      }
      res(d);
    };
  });
}
function idbGetAll(store){
  return new Promise((res, rej) => {
    const rq = db.transaction(store, 'readonly').objectStore(store).getAll();
    rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
  });
}
function idbPut(rec, store){
  return new Promise((res, rej) => {
    const rq = db.transaction(store || DB_STORE, 'readwrite').objectStore(store || DB_STORE).put(rec);
    rq.onsuccess = () => res(true); rq.onerror = () => rej(rq.error);
  });
}
function idbDelete(key, store){
  return new Promise((res, rej) => {
    const rq = db.transaction(store || DB_STORE, 'readwrite').objectStore(store || DB_STORE).delete(key);
    rq.onsuccess = () => res(true); rq.onerror = () => rej(rq.error);
  });
}
/* One readwrite transaction over both shelves. A restore uses this so the whole file lands
   together or not at all — several separate transactions can half-apply, and a half-written
   archive is the thing users cannot recover from by themselves. */
function idbApply({ puts = [], deletes = [] }){
  return new Promise((res, rej) => {
    if (!db) { rej(new Error('no device store')); return; }
    let tx;
    try { tx = db.transaction([DB_STORE, SCAN_STORE, JOURNAL_STORE], 'readwrite'); } catch (e) { rej(e); return; }
    for (const key of deletes) tx.objectStore(DB_STORE).delete(key);
    for (const [rec, store] of puts) tx.objectStore(store || DB_STORE).put(rec);
    // the transaction, not each request, is the unit of truth: it completes or aborts as one
    tx.oncomplete = () => res(true);
    tx.onerror = () => rej(tx.error || new Error('store write failed'));
    tx.onabort = () => rej(tx.error || new Error('store write aborted'));
  });
}
/* Only the shapes this app ever writes are accepted as image sources: frames are canvas data
   URLs or object URLs this app issued for a stored Blob (the display form of every capture),
   an imported file is a blob URL for one decode. A backup file is untrusted data, so anything
   else — including a string built to break out of an HTML attribute — is refused here, before
   it can reach markup, a CSS value, or a navigation. (External files never carry blob: URLs:
   the backup boundary rejects them — see externalImageURL.) */
function safeImageURL(v){
  if (typeof v !== 'string') return null;
  if (/["'<>\\\s]/.test(v)) return null; // markup or whitespace: never a source this app writes
  if (/^data:image\/(png|jpe?g|gif|webp)(;base64)?[,]/i.test(v)) return v;
  if (/^blob:/.test(v)) return v;
  return null;
}
/* A CSS url() value quoted and escaped, so a stored string cannot close the declaration
   early and write styles it did not own. */
function cssUrl(v){
  const u = safeImageURL(v);
  if (!u) return '';
  return 'url("' + u.replace(/[\\"]/g, c => '\\' + c) + '")';
}
/* What the settings page states: how much the shelf holds and how much room is left.
   Returns null when the browser cannot answer — the UI then says so instead of guessing. */
async function storageEstimate(){
  try {
    if (!navigator.storage || !navigator.storage.estimate) return null;
    const est = await navigator.storage.estimate();
    return { usage: est.usage || 0, quota: est.quota || 0 };
  } catch { return null; }
}
/* A write refused because the device is full says so in its own words, not the generic one —
   the user can act on "full" (export, prune) where they cannot act on "failed". */
function isQuotaError(e){
  const n = (e && e.name) || '';
  return n === 'QuotaExceededError' || /quota|storage.*(full|exceeded)/i.test((e && e.message) || '');
}

/* ---------- image plumbing: Blobs at rest, object URLs on screen ----------
   A captured frame is a Blob in IndexedDB and an object URL in the DOM — never a
   multi-megabase64 string sitting in memory twice. Legacy records and backup files
   keep their data-URL strings, and every reader here accepts both shapes. */
const liveBlobURLs = new Set(); // object URLs this app handed out, so they can be revoked
function trackObjectURL(blob){ const u = URL.createObjectURL(blob); liveBlobURLs.add(u); return u; }
function untrackObjectURL(v){
  if (typeof v === 'string' && v.indexOf('blob:') === 0 && liveBlobURLs.has(v)) { URL.revokeObjectURL(v); liveBlobURLs.delete(v); }
}
/* A record is leaving memory for good (fogged, deleted, replaced): the URLs it displayed
   through stop being needed and are revoked. Data URLs are not tracked — nothing to revoke. */
function releaseFrameImages(frames){
  for (const f of frames || []) for (const v of [f.url, f.u, f.t]) untrackObjectURL(v);
}
/* canvas → Blob, off the main thread. The old toDataURL blocked the finder for the length
   of the encode; a null result (a browser without toBlob, an exotic failure) is reported,
   never papered over — the caller marks the frame and says so. */
function canvasToBlob(canvas, type, quality){
  return new Promise(res => {
    if (typeof canvas.toBlob === 'function') {
      try { canvas.toBlob(b => res(b || null), type, quality); return; } catch { /* fall through */ }
    }
    // no toBlob: encode synchronously once and hand back the same bytes as a Blob
    try {
      const url = canvas.toDataURL(type, quality);
      res(fetch(url).then(r => r.blob()).catch(() => null));
    } catch { res(null); }
  });
}
function blobToDataURL(blob){
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error || new Error('image could not be read'));
    r.readAsDataURL(blob);
  });
}
/* IndexedDB shape → in-memory shape: a Blob image becomes an object URL to display, and the
   Blob itself stays on the frame as a HIDDEN handle (not enumerable, not serializable) so the
   next write stores the Blob again — never the URL. Strings pass through untouched. */
function hydrateFrames(list){
  return (list || []).map(f => {
    const out = { ...f };
    if (out.u instanceof Blob){ Object.defineProperty(out, 'blob', { value: out.u, enumerable: false }); out.u = trackObjectURL(out.u); }
    if (out.t instanceof Blob){ Object.defineProperty(out, 'tblob', { value: out.t, enumerable: false }); out.t = trackObjectURL(out.t); }
    return out;
  });
}
/* In-memory shape → IndexedDB shape: the Blob goes back in; a frame whose encode failed
   keeps whatever source it has (u null) so the record stays honest about the exposure. */
function dehydrateFrames(list){
  return (list || []).map(f => ({
    u: f.blob instanceof Blob ? f.blob : (f.u !== undefined ? f.u : f.url) || null,
    t: f.tblob instanceof Blob ? f.tblob : f.t || null,
    fav: !!f.fav,
    ...(f.meta ? { meta: f.meta } : {}),
  }));
}
/* Any image source this app holds → the data-URL interchange form. JSON cannot carry a Blob
   or a device-local object URL, so a backup file (and the degraded shelf) never sees either. */
async function imageToDataURL(v){
  if (v instanceof Blob) return await blobToDataURL(v);
  if (typeof v === 'string' && v.indexOf('blob:') === 0) {
    try { return await blobToDataURL(await (await fetch(v)).blob()); } catch { return null; }
  }
  return v || null;
}
/* Backup-file shape: every image leaves as a data URL — the same interchange format every
   version of this app has written. */
async function jsonFrames(list){
  const out = [];
  for (const f of list || []) {
    const u = await imageToDataURL(f.blob instanceof Blob ? f.blob : (f.u !== undefined ? f.u : f.url));
    const t = await imageToDataURL(f.tblob instanceof Blob ? f.tblob : f.t);
    out.push({ u, t: t || u, fav: !!f.fav, ...(f.meta ? { meta: f.meta } : {}) });
  }
  return out;
}
/* The promise a frame's encoding settles on — always resolves (a failed encode marks the
   frame, it does not throw). The persist queue and the developer wait on this, so a record
   never lands half-written and a contact sheet never misses an exposure. */
function frameReady(f){ return f && f._p ? f._p.then(() => true, () => false) : Promise.resolve(true); }
