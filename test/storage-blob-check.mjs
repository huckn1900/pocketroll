/* test/storage-blob-check.mjs — the storage layer's new guarantees (Part 1):
   1) captured originals and thumbnails rest in IndexedDB as Blob objects, never base64 strings;
   2) frames display through object URLs and decode;
   3) the persist queue keeps order under rapid exposures and reports when a write is pending;
   4) a refresh taken IMMEDIATELY after the last exposure does not lose it (the pagehide flush);
   5) a quota failure is stated, never silent — frames stay in memory, the next exposure retries.
   Usage: node test/storage-blob-check.mjs <base-url> */
import { spawn } from 'node:child_process';
import { chromeBin, tmpProfile } from './browser.mjs';

const base = process.argv[2];
const chrome = chromeBin();
const port = 9433 + Math.floor(Math.random() * 60);
const proc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  `--user-data-dir=${tmpProfile('sb', port)}`,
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
const evalIn = async (expr, timeout = 40000) => {
  const p = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout });
  return (p.result && p.result.result && p.result.result.value) ?? p.result?.value;
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
await send('Page.enable');
const ok = [];
const check = (cond, pass, fail) => { const line = cond ? `PASS ${pass}` : `FAIL ${fail}`; ok.push(line); console.log(line); };

/* ── 1. rapid exposures: Blobs at rest, order kept, display through object URLs ── */
await send('Page.navigate', { url: `${base}/index.html?cam=trip35&film=gold200&autoshot=1&shots=2` });
await sleep(3200);
const shoot = JSON.parse(await evalIn(`(async () => { try {
  const before = state.frames.length;
  await capture(); await capture(); await capture();   // rapid consecutive exposures
  await sleep(350);                                    // let the queue settle
  const recs = await idbGetAll(DB_STORE);
  const fr = recs.flatMap(r => r.frames || []);
  const st = rollPersistState();
  const f0 = state.frames[0];
  const im = new Image(); im.src = f0.url; try { await im.decode(); } catch {}
  const it = new Image(); it.src = f0.t; try { await it.decode(); } catch {}
  return JSON.stringify({
    autoshot: before, total: state.frames.length, id: state.rollId,
    uTypes: [...new Set(fr.map(f => f.u instanceof Blob ? 'Blob' : typeof f.u))],
    tTypes: [...new Set(fr.map(f => f.t instanceof Blob ? 'Blob' : typeof f.t))],
    storedFrames: fr.length,
    displayBlob: typeof f0.url === 'string' && f0.url.startsWith('blob:'),
    displayDecodes: im.naturalWidth > 0,
    thumbDecodes: it.naturalWidth > 0,
    orderOk: state.frames.every((f, i) => i === 0 || (f.meta && state.frames[i - 1].meta && f.meta.ts >= state.frames[i - 1].meta.ts)),
    saved: st.lastSaved > 0 && !st.saving,
    err: st.error ? String(st.error) : null,
    statusLine: document.getElementById('rollStatus').textContent,
  });
} catch (e) { return JSON.stringify({ error: String(e) }); } })()`));
console.log('rapid capture:', JSON.stringify(shoot));

/* ── 2. refresh taken immediately: the pagehide flush keeps the final exposure ── */
await send('Page.navigate', { url: `${base}/index.html` }); // no params: the chamber roll restores
await sleep(3500);
const back = JSON.parse(await evalIn(`(async () => { try {
  renderArchive();
  const f0 = state.frames[0];
  const im = new Image(); im.src = f0.url; try { await im.decode(); } catch {}
  const recs = await idbGetAll(DB_STORE);
  const stored = recs.find(r => r.status === 'shooting');
  return JSON.stringify({
    frames: state.frames.length, id: state.rollId, shotsLeft: state.shotsLeft,
    displayBlob: typeof f0.url === 'string' && f0.url.startsWith('blob:'),
    decodes: im.naturalWidth > 0,
    storedU: stored ? (stored.frames[0].u instanceof Blob ? 'Blob' : typeof stored.frames[0].u) : 'none',
    storedFrames: stored ? stored.frames.length : 0,
    cells: document.querySelectorAll('#stripFrames .frame.latent').length,
  });
} catch (e) { return JSON.stringify({ error: String(e) }); } })()`));
console.log('refresh after capture:', JSON.stringify(back));

/* ── 3. a full device: stated honestly, frames kept, next exposure retries ── */
const quota = JSON.parse(await evalIn(`(async () => { try {
  const trace = [];
  const orig = idbPut;
  let calls = 0;
  const qe = new Error('the quota has been exceeded'); qe.name = 'QuotaExceededError';
  idbPut = (rec, store) => { calls++; return Promise.reject(qe); };
  const before = state.frames.length;
  await capture();
  const st0 = rollPersistState();
  trace.push('t0 calls=' + calls + ' err=' + !!st0.error + ' saving=' + st0.saving);
  await sleep(150);
  const st1 = rollPersistState();
  trace.push('t150 calls=' + calls + ' err=' + !!st1.error + ' saving=' + st1.saving);
  await sleep(300);
  const st = rollPersistState();
  trace.push('t450 calls=' + calls + ' err=' + !!st.error + ' saving=' + st.saving);
  const framesKept = state.frames.length;
  const toastTxt = document.getElementById('toast').textContent;
  const statusTxt = document.getElementById('rollStatus').textContent;
  idbPut = orig;
  await capture();                       // the next exposure is the retry
  await sleep(450);
  const st2 = rollPersistState();
  return JSON.stringify({
    before, framesKept, framesAfter: state.frames.length, calls, trace,
    errSet: !!st.error, errIsQuota: !!(st.error && st.error.name === 'QuotaExceededError'),
    toastFull: /full/i.test(toastTxt), statusHonest: /NOT SAVED/.test(statusTxt),
    recovered: !st2.error && st2.lastSaved > 0,
  });
} catch (e) { return JSON.stringify({ error: String(e) }); } })()`));
console.log('quota handling:', JSON.stringify(quota));

/* ── 4. lab scans rest as Blobs too, and the whole backup file stays self-contained ── */
const scanPhase = JSON.parse(await evalIn(`(async () => { try {
  const c = document.createElement('canvas'); c.width = 640; c.height = 480;
  const g = c.getContext('2d'); g.fillStyle = '#7d8899'; g.fillRect(0, 0, 640, 480);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
  await importPhoto(new File([blob], 'scan.jpg', { type: 'image/jpeg' }));
  await new Promise(r => setTimeout(r, 300));
  const s0 = state.scans[0];
  const memBlob = typeof s0.u === 'string' && s0.u.indexOf('blob:') === 0;
  const stored = await idbGetAll(SCAN_STORE);
  const storedBlob = stored.some(s => s.id === s0.id && s.u instanceof Blob);
  const payload = await backupPayload();
  const fileScan = (payload.scans || []).find(s => s.id === s0.id);
  const fileDataURL = !!(fileScan && typeof fileScan.u === 'string' && fileScan.u.indexOf('data:image/') === 0);
  const fileLeaksBlob = JSON.stringify(payload).indexOf('blob:') >= 0;
  return JSON.stringify({ memBlob, storedBlob, fileDataURL, fileLeaksBlob, scans: state.scans.length });
} catch (e) { return JSON.stringify({ error: String(e) }); } })()`));
console.log('scan storage:', JSON.stringify(scanPhase));

/* ── 5. the scan comes back from the store as a displayable image ── */
await send('Page.navigate', { url: `${base}/index.html` });
await sleep(3500);
const scanBack = JSON.parse(await evalIn(`(async () => { try {
  renderArchive();
  const s0 = state.scans[0];
  const im = new Image(); im.src = s0.u; try { await im.decode(); } catch {}
  return JSON.stringify({ scans: state.scans.length, memBlob: typeof s0.u === 'string' && s0.u.indexOf('blob:') === 0, decodes: im.naturalWidth > 0 });
} catch (e) { return JSON.stringify({ error: String(e) }); } })()`));
console.log('scan after reload:', JSON.stringify(scanBack));

const want = (shoot.autoshot || 0) + 3;
if (shoot.error || back.error || quota.error || scanPhase.error || scanBack.error) ok.push('FAIL ' + (shoot.error || back.error || quota.error || scanPhase.error || scanBack.error));
else {
  check(shoot.total === want && shoot.storedFrames === want, `rapid exposures all landed (${shoot.total} frames, ${shoot.storedFrames} stored)`, `lost rapid frames (${shoot.total}/${shoot.storedFrames} of ${want})`);
  check(shoot.uTypes.length === 1 && shoot.uTypes[0] === 'Blob', `originals rest in IndexedDB as Blobs (${shoot.uTypes})`, `originals not Blob (${shoot.uTypes})`);
  check(shoot.tTypes.length === 1 && shoot.tTypes[0] === 'Blob', `thumbnails rest in IndexedDB as Blobs (${shoot.tTypes})`, `thumbnails not Blob (${shoot.tTypes})`);
  check(shoot.displayBlob && shoot.displayDecodes, 'frames display through object URLs and decode', `display broken (${shoot.displayBlob}, ${shoot.displayDecodes})`);
  check(shoot.thumbDecodes, 'the thumbnail the peek glass holds decodes', 'thumbnail does not decode');
  check(shoot.orderOk, 'capture order preserved under rapid presses', 'frame order scrambled');
  check(shoot.saved && !shoot.err, `the queue reported every frame saved (last write settled)`, `queue state wrong (${JSON.stringify(shoot.err)})`);
  check(/saving to device|frames exposed/.test(shoot.statusLine), `the roll page states its status honestly: "${shoot.statusLine}"`, 'roll status line missing');
  check(back.frames === want && back.id === shoot.id, `refresh kept every exposure including the final one (${back.frames} frames, same roll)`, `refresh lost frames (${back.frames}/${want}, id ${back.id})`);
  check(back.displayBlob && back.decodes, 'restored frames hydrate through object URLs and decode', `hydration broken (${back.displayBlob}, ${back.decodes})`);
  check(back.storedU === 'Blob' && back.storedFrames === want, 'the store keeps Blobs across the reload', `store shape wrong (${back.storedU}, ${back.storedFrames})`);
  check(back.cells === want, `filmstrip rebuilt with ${want} latent frames`, `strip wrong (${back.cells})`);
  check(quota.framesKept === want + 1 && quota.framesAfter === want + 2, 'a quota failure keeps every frame in memory', `frames lost on quota (${quota.framesKept}, ${quota.framesAfter})`);
  check(quota.errSet && quota.errIsQuota, 'the queue names the quota failure', `quota error not surfaced (${JSON.stringify(quota)})`);
  check(quota.toastFull && quota.statusHonest, 'the failure is stated where the user looks (toast + roll page)', `honesty missing (${quota.toastFull}, ${quota.statusHonest})`);
  check(quota.recovered, 'the next exposure retries and clears the failure', 'queue did not recover after the device answered again');
  check(scanPhase.memBlob && scanPhase.storedBlob, 'a lab scan displays through an object URL and rests in the store as a Blob', `scan storage wrong (${JSON.stringify(scanPhase)})`);
  check(scanPhase.fileDataURL && !scanPhase.fileLeaksBlob, 'the backup file carries the scan as a data URL and leaks no device-local URL anywhere', `backup not self-contained (${JSON.stringify(scanPhase)})`);
  check(scanBack.scans >= 1 && scanBack.memBlob && scanBack.decodes, 'the scan survives a reload as a displayable image', `scan reload broken (${JSON.stringify(scanBack)})`);
}
console.log(ok.join('\n'));
ws.close(); proc.kill();
setTimeout(() => process.exit(0), 300);