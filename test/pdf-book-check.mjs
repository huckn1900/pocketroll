/* test/pdf-book-check.mjs — V4.6.1 §5: the photo book's reliability contract.
   Builds synthetic rolls in the page (1 / 3 / 36 frames, mixed landscape ~4:3 and
   portrait ~3:4 solid-colour JPEGs from canvases, so every page's ink is a known
   colour), runs the real pdfFor over them, and holds the result to the manifest
   contract: the resolved value is the PDF bytes (Uint8Array) carrying
   { bytes, embedded, intended, missing }. Complete rolls must embed every frame;
   a roll with a frame whose bytes never arrived (revoked blob url) or no url at
   all must report that frame in `missing` instead of silently shipping a smaller
   book — and the PHOTO BOOK handler must refuse it by count, with no download.
   The saved books (test/out/pdf-book-{1,3,36}.pdf) are re-read byte by byte:
   xref offsets vs the objects they claim, /Kids `0 R` references, page and image
   counts, embedded JPEG SOI/EOI and dimensions vs the source canvases, cover
   text — then cross-checked with the two parsers the repo already carries under
   scratch/node_modules (pdf.js operator lists, pdf-lib page count). A real
   rasterisation through pdf.js + @napi-rs/canvas measures the ink ratio of every
   frame page when the platform allows it; a failure there is recorded, not fatal.
   Usage: node test/pdf-book-check.mjs [base-url]   (default http://127.0.0.1:8123) */
import { spawn } from 'node:child_process';
import { chromeBin, tmpProfile } from './browser.mjs';
import { writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';

const base = (process.argv[2] || 'http://127.0.0.1:8123').replace(/\/+$/, '');
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const outDir = resolve(here, 'out');
mkdirSync(outDir, { recursive: true });
const req = createRequire(import.meta.url);

const report = {
  startedAt: new Date().toISOString(),
  base,
  contract: 'pdfFor resolves the PDF bytes (Uint8Array) with the manifest attached as properties: bytes / embedded / intended / missing (0-based frame indexes). app.js PHOTO BOOK refuses a book whose missing list is non-empty, naming the count; no silent partial download.',
  inspections: [],
  files: {},
  rolls: {},
  broken: {},
  noUrl: {},
  ui: {},
  parsers: {},
  render: { attempted: false },
  failures: [],
};
const ok = (c, m) => { if (!c) report.failures.push(m); };

const chrome = chromeBin(); // DSH_CHROME overrides the browser executable — see test/browser.mjs
const port = 9333 + Math.floor(Math.random() * 60);
const proc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  `--user-data-dir=${tmpProfile('pb', port)}`,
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
/* Expressions answer with a JSON string; an eval that throws is a harness error,
   not a silent undefined (the older suites swallowed it and misreported). */
const evalJson = async (expr, timeout = 60000) => {
  const p = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout });
  if (p.result && p.result.exceptionDetails) throw new Error('page eval threw: ' + (p.result.exceptionDetails.exception && p.result.exceptionDetails.exception.description || p.result.exceptionDetails.text));
  const v = p.result && p.result.result && p.result.result.value;
  if (typeof v !== 'string') throw new Error('page eval did not return a string: ' + JSON.stringify(p.result && p.result.result));
  return JSON.parse(v);
};

await send('Page.enable');
await send('Page.navigate', { url: `${base}/index.html` });
// the app's globals exist as soon as the classic scripts have run; poll anyway
for (let i = 0; i < 40; i++) {
  try {
    const p = await send('Runtime.evaluate', { expression: `typeof pdfFor === 'function' && typeof openRoll === 'function' && !!document.getElementById('pdfBtn')`, returnByValue: true });
    if (p.result && p.result.result && p.result.result.value === true) break;
  } catch {}
  await new Promise(r => setTimeout(r, 500));
}
ok(await evalJson(`(async () => JSON.stringify({ ready: typeof pdfFor === 'function' && typeof openRoll === 'function' }))()`, 5000).then(r => r.ready) === true,
  'page never exposed pdfFor/openRoll — is the static server up?');

try {
  /* ---------- synthetic rolls: mixed orientations, distinct solid colours ---------- */
  const meta = await evalJson(`(async () => {
    const frame = (w, h, hue) => {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const g = c.getContext('2d');
      g.fillStyle = 'hsl(' + hue + ' 72% 46%)';
      g.fillRect(0, 0, w, h);
      return { u: c.toDataURL('image/jpeg', 0.82), w, h, hue };
    };
    const mkRoll = (id, n) => {
      const frames = [];
      for (let i = 0; i < n; i++){
        const land = i % 2 === 0;
        const f = land ? frame(320, 240, (i * 37) % 360) : frame(240, 320, (i * 53 + 180) % 360);
        f.landscape = land;
        frames.push(f);
      }
      return { id, status: 'developed', camId: 'trip35', cam: 'PB Test Body', filmId: 'gold200',
        film: 'PB Test Stock', iso: 200, format: '35mm (135)',
        loadedAt: Date.now() - 86400000, developedAt: Date.now() - 3600000, notes: '', frames };
    };
    const A = mkRoll('PB-A', 1), B = mkRoll('PB-B', 3), C = mkRoll('PB-C', 36);
    window.__pb = { rolls: { A, B, C }, mkRoll };
    const m = (r) => ({ id: r.id, frames: r.frames.map(f => ({ w: f.w, h: f.h, landscape: f.landscape, hue: f.hue })) });
    return JSON.stringify({ A: m(A), B: m(B), C: m(C) });
  })()`, 60000);
  report.rolls.meta = meta;
  const orientations = (m) => m.frames.map(f => f.landscape ? 'L' : 'P').join('');
  ok(orientations(meta.A) === 'L', 'roll A orientation pattern unexpected: ' + orientations(meta.A));
  ok(orientations(meta.B) === 'LPL', 'roll B orientation pattern unexpected: ' + orientations(meta.B));
  ok(orientations(meta.C) === 'LP'.repeat(18), 'roll C orientation pattern unexpected');
  ok(new Set(meta.C.frames.map(f => f.hue)).size === 36, 'roll C frames do not all carry a distinct hue');

  /* ---------- run the real pdfFor over each roll, keep the bytes ---------- */
  const b64ToBytes = (b64) => new Uint8Array(Buffer.from(b64, 'base64'));
  const exportExpr = (key) => `(async () => {
    const res = await pdfFor(window.__pb.rolls.${key});
    let s = ''; const CH = 32768;
    for (let i = 0; i < res.length; i += CH) s += String.fromCharCode.apply(null, res.subarray(i, i + CH));
    return JSON.stringify({
      b64: btoa(s), len: res.length,
      embedded: res.embedded, intended: res.intended, missing: res.missing,
      bytesPropIsSelf: res.bytes === res,
      isArrayBufferView: res instanceof Uint8Array,
    });
  })()`;
  for (const [key, n, file] of [['A', 1, 'pdf-book-1.pdf'], ['B', 3, 'pdf-book-3.pdf'], ['C', 36, 'pdf-book-36.pdf']]) {
    const out = await evalJson(exportExpr(key), 120000);
    const bytes = b64ToBytes(out.b64);
    writeFileSync(resolve(outDir, file), bytes);
    report.files[file] = { bytes: out.len };
    report.rolls[key] = out;
    ok(out.intended === n, 'roll ' + key + ': intended ' + out.intended + ' != ' + n);
    ok(out.embedded === n, 'roll ' + key + ': embedded ' + out.embedded + ' != ' + n + ' (a complete roll must embed every frame)');
    ok(Array.isArray(out.missing) && out.missing.length === 0, 'roll ' + key + ': missing list not empty: ' + JSON.stringify(out.missing));
    ok(out.bytesPropIsSelf === true && out.isArrayBufferView === true, 'roll ' + key + ': manifest contract shape broken (bytes must ride on the Uint8Array itself)');
  }

  /* ---------- byte-level structure of one saved book ---------- */
  /* latin1 maps bytes 0-255 to char codes 0-255 one-to-one, so string indices in
     the decoded text ARE byte offsets (a UTF-8 decode of binary is lossy and its
     indices are not — the zip-pdf-check pitfall). Offsets are still verified
     against the raw bytes, never against the decoded string alone. */
  const latin = new TextDecoder('latin1');
  function analyzePdf(bytes, want) {
    const fails = [];
    const wok = (c, m) => { if (!c) fails.push(m); };
    const txt = latin.decode(bytes);
    wok(bytes[0] === 0x25 && txt.startsWith('%PDF-1.4'), 'pdf header wrong');
    wok(txt.trimEnd().endsWith('%%EOF'), 'pdf does not end with %%EOF');
    const sx = txt.lastIndexOf('startxref');
    wok(sx >= 0, 'no startxref');
    const xrefOff = parseInt(txt.slice(sx + 9), 10);
    wok(Number.isFinite(xrefOff) && xrefOff > 0 && txt.startsWith('xref', xrefOff), 'startxref does not point at the xref table');
    // xref table → object offsets, every one byte-matched against "N 0 obj"
    const lines = txt.slice(xrefOff).split('\n');
    wok(lines[0] === 'xref', 'xref keyword missing at startxref');
    const hdr = (lines[1] || '').split(' ');
    const nObj = parseInt(hdr[1], 10);
    wok(hdr[0] === '0' && Number.isFinite(nObj), 'xref subsection header unreadable: ' + lines[1]);
    wok(nObj === 6 + 3 * want.images, 'xref size ' + nObj + ' != 6 + 3*' + want.images + ' (free + catalog/pages/font/cover + 3 per frame)');
    const offs = [0];
    for (let n = 1; n < nObj; n++) {
      const ent = lines[n + 2] || ''; // lines[2] is the free entry; object n sits at lines[n+2]
      const o = parseInt(ent.slice(0, 10), 10);
      const wantHdr = n + ' 0 obj';
      let match = wantHdr.length > 0;
      for (let k = 0; match && k < wantHdr.length; k++) if (bytes[o + k] !== wantHdr.charCodeAt(k)) match = false;
      wok(match, 'xref offset for object ' + n + ' does not point at "' + wantHdr + '"');
      offs[n] = o;
    }
    // pages tree: cover + one page per frame, every kid an indirect reference
    const pagesObj = txt.slice(offs[2], offs[3]);
    const kidsM = pagesObj.match(/\/Kids \[([^\]]*)\]/);
    wok(!!kidsM, 'no /Kids array on the pages object');
    // each kid is an indirect reference — three tokens ("4 0 R"), not one
    const kids = kidsM ? (kidsM[1].trim().match(/\d+ 0 R/g) || []).map(s => parseInt(s, 10)) : [];
    wok(kids.length === want.images + 1, '/Kids length ' + kids.length + ' != cover + ' + want.images);
    wok(kids[0] === 4, 'kids do not start at the cover object 4');
    wok(/\/Kids \[\d+ 0 R( \d+ 0 R)*\]/.test(pagesObj), '/Kids entries are not indirect references ("0 R")');
    const countM = pagesObj.match(/\/Count (\d+)/);
    wok(countM && parseInt(countM[1], 10) === want.images + 1, '/Count does not claim cover + ' + want.images);
    wok((txt.match(/\/Type \/Page\b/g) || []).length === want.images + 1, 'page object count wrong');
    wok((txt.match(/\/Type \/XObject/g) || []).length === want.images, '/Type /XObject count != embedded photographs');
    wok((txt.match(/DCTDecode/g) || []).length === want.images, 'DCTDecode count != embedded photographs');
    // cover page + its text
    const coverBody = txt.slice(offs[4], offs[5]);
    wok(coverBody.includes('/Type /Page') && coverBody.includes('595 842') && coverBody.includes('/F1 3 0 R'), 'cover page object malformed');
    const csStart = txt.indexOf('stream\n', offs[5]) + 'stream\n'.length;
    const csLenM = txt.slice(offs[5], csStart).match(/\/Length (\d+)/);
    wok(!!csLenM, 'cover content stream has no /Length');
    if (csLenM) {
      const cs = txt.slice(csStart, csStart + (+csLenM[1]));
      wok(cs.includes('POCKETROLL 35') && cs.includes('ROLL ARCHIVE') && cs.includes('film-simulation engine'), 'cover text missing');
      if (want.expectPartial) wok(cs.includes(want.expectPartial) && cs.includes('never settled'), 'cover does not state the partial count ' + want.expectPartial);
      else wok(!cs.includes('never settled'), 'a complete book cover claims a frame never settled');
    }
    // every frame page: resources reference the image, the image is a real DCT stream
    const imgDims = [];
    kids.slice(1).forEach((pg, i) => {
      const end = offs[pg + 1] !== undefined ? offs[pg + 1] : xrefOff;
      const body = txt.slice(offs[pg], end);
      const imM = body.match(/\/Im0 (\d+) 0 R/), ctM = body.match(/\/Contents (\d+) 0 R/);
      wok(!!imM && !!ctM, 'frame page ' + i + ' lacks /Im0 or /Contents reference');
      if (!imM || !ctM) return;
      const im = parseInt(imM[1], 10), ct = parseInt(ctM[1], 10);
      const ctBody = txt.slice(offs[ct], offs[ct + 1] !== undefined ? offs[ct + 1] : xrefOff);
      wok(ctBody.includes('/Im0 Do'), 'frame page ' + i + ' content stream never draws /Im0');
      const imBody = txt.slice(offs[im], offs[im + 1] !== undefined ? offs[im + 1] : xrefOff);
      wok(imBody.includes('/Type /XObject') && imBody.includes('/Filter /DCTDecode'), 'image object for frame ' + i + ' is not a DCTDecode XObject');
      const wM = imBody.match(/\/Width (\d+)/), hM = imBody.match(/\/Height (\d+)/), lM = imBody.match(/\/Length (\d+)/);
      wok(!!wM && !!hM && !!lM, 'image object for frame ' + i + ' lacks Width/Height/Length');
      if (!wM || !hM || !lM) return;
      const W = +wM[1], H = +hM[1], L = +lM[1];
      imgDims.push({ w: W, h: H });
      const src = want.dims[i];
      wok(src && W === src.w && H === src.h, 'frame ' + i + ' image dims ' + W + 'x' + H + ' != source canvas ' + (src ? src.w + 'x' + src.h : '?'));
      const kw = 'stream\n';
      wok(txt.startsWith(kw, offs[im] + imBody.indexOf(kw)), 'no stream keyword where expected for frame ' + i);
      const dataStart = offs[im] + imBody.indexOf(kw) + kw.length;
      wok(dataStart + L <= bytes.length, 'stream /Length runs past the file for frame ' + i);
      wok(bytes[dataStart] === 0xFF && bytes[dataStart + 1] === 0xD8, 'frame ' + i + ' embedded jpeg does not start FFD8');
      wok(bytes[dataStart + L - 2] === 0xFF && bytes[dataStart + L - 1] === 0xD9, 'frame ' + i + ' embedded jpeg does not end FFD9');
      wok(txt.startsWith('\nendstream', dataStart + L), 'stream /Length does not match the bytes before endstream (frame ' + i + ')');
    });
    wok(txt.includes('/Root 1 0 R'), 'trailer does not root at the catalog');
    return { fails, imgDims };
  }
  report.inspections.push('byte-level structure per saved book: %PDF-1.4 header, %%EOF, startxref→xref, every xref offset byte-matched against "N 0 obj", /Kids indirect references ("0 R"), /Count + page-object count = frames+1, /Type /XObject and DCTDecode counts = frames, cover text + honesty line, per-page /Im0 reference + content-stream draw');
  report.inspections.push('embedded JPEG per stream: starts FFD8, ends FFD9, /Length matches the bytes before endstream, /Width /Height cross-checked against the source canvas dimensions stored in the synthetic roll meta');
  for (const [key, n, file, dims] of [
    ['A', 1, 'pdf-book-1.pdf', meta.A.frames.map(f => ({ w: f.w, h: f.h }))],
    ['B', 3, 'pdf-book-3.pdf', meta.B.frames.map(f => ({ w: f.w, h: f.h }))],
    ['C', 36, 'pdf-book-36.pdf', meta.C.frames.map(f => ({ w: f.w, h: f.h }))],
  ]) {
    const bytes = b64ToBytes(report.rolls[key].b64);
    const r = analyzePdf(bytes, { images: n, dims });
    report.rolls[key].structure = { fails: r.fails, imgDims: r.imgDims };
    r.fails.forEach(f => report.failures.push(file + ': ' + f));
    ok(r.imgDims.length === n, file + ': analysed ' + r.imgDims.length + ' image streams, expected ' + n);
  }

  /* ---------- injected broken frames: the manifest must tell the truth ---------- */
  const brok = await evalJson(`(async () => {
    const mk = window.__pb.mkRoll;
    const roll = mk('PB-BROKEN', 3);
    // frame 1: a blob url whose blob has been revoked — fetch() must reject
    const url = URL.createObjectURL(new Blob([new Uint8Array([1, 2, 3])]));
    URL.revokeObjectURL(url);
    roll.frames[1].u = url;
    window.__pb.rolls.BROKEN = roll;
    const res = await pdfFor(roll);
    let s = ''; const CH = 32768;
    for (let i = 0; i < res.length; i += CH) s += String.fromCharCode.apply(null, res.subarray(i, i + CH));
    // and the other way a frame produces no jpeg: no url at all
    const nou = mk('PB-NOURL', 2);
    nou.frames[0].u = '';
    const res2 = await pdfFor(nou);
    return JSON.stringify({
      broken: { embedded: res.embedded, intended: res.intended, missing: res.missing, len: res.length, b64: btoa(s) },
      noUrl: { embedded: res2.embedded, intended: res2.intended, missing: res2.missing },
    });
  })()`, 60000);
  report.broken = { embedded: brok.broken.embedded, intended: brok.broken.intended, missing: brok.broken.missing, bytes: brok.broken.len };
  report.noUrl = brok.noUrl;
  ok(brok.broken.intended === 3 && brok.broken.embedded === 2, 'broken roll: expected intended 3 / embedded 2, got ' + brok.broken.intended + '/' + brok.broken.embedded);
  ok(JSON.stringify(brok.broken.missing) === '[1]', 'broken roll: missing must name frame index 1, got ' + JSON.stringify(brok.broken.missing));
  ok(brok.noUrl.intended === 2 && brok.noUrl.embedded === 1 && JSON.stringify(brok.noUrl.missing) === '[0]', 'no-url roll: expected intended 2 / embedded 1 / missing [0]');
  // the broken book is still a legal book — but an honest one: 2 pages of images,
  // and a cover that says 2 of 3. pdfFor never claims success for fewer photos.
  const brokenBytes = b64ToBytes(brok.broken.b64);
  const brokStruct = analyzePdf(brokenBytes, {
    images: 2,
    dims: [meta.B.frames[0], meta.B.frames[2]].map(f => ({ w: f.w, h: f.h })),
    expectPartial: '2 of 3',
  });
  brokStruct.fails.forEach(f => report.failures.push('broken book: ' + f));
  report.broken.structure = { fails: brokStruct.fails, imgDims: brokStruct.imgDims };
  report.inspections.push('broken frame: revoked blob url (fetch rejects) + empty url → pdfFor resolves with missing=[idx], embedded< intended; the partial book is still structurally legal and its cover names the partial count');

  /* ---------- the UI contract: PHOTO BOOK refuses by count, or downloads ---------- */
  const ui = await evalJson(`(async () => {
    const cap = { toasts: [], downloads: [] };
    const origToast = window.toast, origDl = window.downloadBytes;
    window.toast = (m) => { cap.toasts.push(String(m)); };
    window.downloadBytes = (b, n) => { cap.downloads.push({ len: b && b.length, name: String(n) }); };
    const out = {};
    try {
      openRoll(window.__pb.rolls.BROKEN);
      const pb = document.getElementById('pdfBtn');
      out.wired = !!(pb && pb.style.display !== 'none' && typeof pb.onclick === 'function');
      await pb.onclick();
      out.broken = { toasts: cap.toasts.slice(), downloads: cap.downloads.slice() };
      cap.toasts.length = 0; cap.downloads.length = 0;
      openRoll(window.__pb.rolls.B);
      await document.getElementById('pdfBtn').onclick();
      out.good = { toasts: cap.toasts.slice(), downloads: cap.downloads.slice() };
    } finally {
      window.toast = origToast; window.downloadBytes = origDl;
    }
    return JSON.stringify(out);
  })()`, 120000);
  report.ui = ui;
  ok(ui.wired === true, 'roll view: PHOTO BOOK button not wired');
  ok(ui.broken.downloads.length === 0, 'UI contract: a book with missing frames must NOT download — got ' + JSON.stringify(ui.broken.downloads));
  ok(ui.broken.toasts.some(t => /photo book refused/.test(t) && /1 of 3/.test(t)), 'UI contract: refusal toast must name the count (1 of 3) — got ' + JSON.stringify(ui.broken.toasts));
  ok(ui.good.downloads.length === 1 && ui.good.downloads[0].name === 'roll_PB-B.pdf' && ui.good.downloads[0].len > 512, 'UI contract: a complete book must download once — got ' + JSON.stringify(ui.good.downloads));
  ok(ui.good.toasts.some(t => /photo book exported/.test(t)), 'UI contract: success toast missing for the complete book');
  report.inspections.push('UI contract: openRoll + the real pdfBtn handler — broken roll refuses with a count-naming toast and zero downloads; complete roll downloads once and toasts success (toast/downloadBytes intercepted in the page)');

  /* ---------- independent parsers the repo already carries ---------- */
  let pdfjs = null;
  try {
    pdfjs = await import(pathToFileURL(resolve(root, 'scratch/node_modules/pdfjs-dist/legacy/build/pdf.mjs')).href);
  } catch (e) {
    report.failures.push('pdfjs-dist import failed: ' + (e && e.message || e));
  }
  if (pdfjs) {
    report.parsers.pdfjs = { version: '4.10.38 (scratch/node_modules/pdfjs-dist, legacy build)' };
    report.inspections.push('pdf.js independent parse: page count + operator-list image draws per page (no rasterisation)');
    for (const [key, n, file] of [['A', 1, 'pdf-book-1.pdf'], ['B', 3, 'pdf-book-3.pdf'], ['C', 36, 'pdf-book-36.pdf']]) {
      try {
        const bytes = b64ToBytes(report.rolls[key].b64);
        const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0, isEvalSupported: false }).promise;
        ok(doc.numPages === n + 1, 'pdf.js ' + file + ': sees ' + doc.numPages + ' pages, expected ' + (n + 1));
        let imgOps = 0;
        for (let p = 1; p <= doc.numPages; p++) {
          const page = await doc.getPage(p);
          const ops = await page.getOperatorList();
          for (let i = 0; i < ops.fnArray.length; i++) if (ops.fnArray[i] === pdfjs.OPS.paintImageXObject) imgOps++;
        }
        ok(imgOps === n, 'pdf.js ' + file + ': operator lists show ' + imgOps + ' image draws, expected ' + n);
        report.parsers.pdfjs[file] = { pages: doc.numPages, imgOps };
        await doc.destroy();
      } catch (e) {
        report.failures.push('pdf.js ' + file + ': ' + (e && e.message || e));
      }
    }
  }
  try {
    const { PDFDocument } = req('../scratch/node_modules/pdf-lib/cjs/index.js');
    report.parsers.pdfLib = { version: '1.17.1 (scratch/node_modules/pdf-lib)' };
    report.inspections.push('pdf-lib independent load: page count cross-check per book');
    for (const [key, n, file] of [['A', 1, 'pdf-book-1.pdf'], ['B', 3, 'pdf-book-3.pdf'], ['C', 36, 'pdf-book-36.pdf']]) {
      try {
        const bytes = b64ToBytes(report.rolls[key].b64);
        const d = await PDFDocument.load(bytes, { throwOnObjectNotFound: false });
        ok(d.getPageCount() === n + 1, 'pdf-lib ' + file + ': page count ' + d.getPageCount() + ' != ' + (n + 1));
        report.parsers.pdfLib[file] = { pages: d.getPageCount() };
      } catch (e) {
        report.failures.push('pdf-lib ' + file + ': ' + (e && e.message || e));
      }
    }
  } catch (e) {
    report.failures.push('pdf-lib unavailable: ' + (e && e.message || e));
  }

  /* ---------- render inspection (best effort): rasterise every frame page ---------- */
  /* Pages are exactly the image size and the content stream fills them with the
     one XObject, so a page that renders shows ~all ink and a blank page shows
     none — the ink ratio is the blank-page detector, and the frame's own colour
     proves the right pixels arrived. pdf.js + @napi-rs/canvas may not rasterise
     DCT streams on every platform; a failure here is recorded, not fatal (the
     required inspections above are parse-based and already done). */
  report.render = { attempted: true, perRoll: {}, note: null };
  try {
    if (!pdfjs) throw new Error('pdf.js unavailable');
    const { createCanvas } = req('../scratch/node_modules/@napi-rs/canvas/index.js');
    const canvasFactory = {
      create(w, h) { const c = createCanvas(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h))); return { canvas: c, context: c.getContext('2d') }; },
      reset(o, w, h) { o.canvas.width = Math.max(1, Math.ceil(w)); o.canvas.height = Math.max(1, Math.ceil(h)); },
      destroy(o) { o.canvas.width = 0; o.canvas.height = 0; },
    };
    for (const [key, n] of [['A', 1], ['B', 3], ['C', 36]]) {
      const bytes = b64ToBytes(report.rolls[key].b64);
      const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0, isEvalSupported: false }).promise;
      const ratios = [];
      for (let p = 2; p <= n + 1; p++) { // page 1 is the cover; frame pages follow
        const page = await doc.getPage(p);
        const vp = page.getViewport({ scale: 1 });
        const canvas = createCanvas(Math.max(1, Math.round(vp.width)), Math.max(1, Math.round(vp.height)));
        await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp, canvasFactory, background: '#ffffff' }).promise;
        const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        let ink = 0, total = 0;
        for (let i = 0; i < data.length; i += 4) { total++; const a = data[i + 3]; if (a > 16 && (data[i] < 250 || data[i + 1] < 250 || data[i + 2] < 250)) ink++; }
        ratios.push(+(ink / total).toFixed(3));
      }
      await doc.destroy();
      report.render.perRoll[key] = ratios;
      ok(ratios.every(r => r > 0.5), 'render ' + key + ': frame page ink ratio too low — ' + JSON.stringify(ratios) + ' (blank pages?)');
    }
    report.render.note = 'rasterised every frame page of all three books through pdf.js + @napi-rs/canvas; ink ratio asserted > 0.5 per page';
    report.inspections.push('render: ' + report.render.note);
  } catch (e) {
    report.render.note = 'SKIPPED — ' + (e && e.message || e);
    report.inspections.push('render: ' + report.render.note + ' (parse-based inspections above are the authoritative ones)');
  }
} catch (e) {
  report.failures.push('HARNESS: ' + (e && e.stack || e));
}

report.finishedAt = new Date().toISOString();
// the books themselves live on disk as test/out/pdf-book-*.pdf; the results file
// carries their measurements, not their payloads
for (const k of ['A', 'B', 'C']) if (report.rolls[k]) delete report.rolls[k].b64;
writeFileSync(resolve(outDir, 'pdf-book-check.json'), JSON.stringify(report, null, 1));
const bad = report.failures.length;
if (bad) console.log(report.failures.map(f => 'FAIL ' + f).join('\n'));
else console.log('PDF BOOK OK — manifest contract holds: ' +
  ['A:1/1', 'B:3/3', 'C:36/36'].join(' · ') + ' embedded/intended, ' +
  'broken frame reported missing=[1] and refused by the UI · ' +
  Object.keys(report.files).map(k => k + ' ' + report.files[k].bytes + 'B').join(' · '));
if (report.render.note) console.log('render: ' + report.render.note);
console.log('results → test/out/pdf-book-check.json');
ws.close(); proc.kill();
setTimeout(() => process.exit(bad ? 1 : 0), 300);