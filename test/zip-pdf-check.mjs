/* test/zip-pdf-check.mjs — Stage 7: the whole-roll archive and the photo book.
   Shoots + develops a real roll, then verifies: the ZIP is one honest folder —
   Developed/ prints (real JPEG bytes), ContactSheet/ rebuilt from the record,
   Metadata/ sidecars + roll.json, README with the honesty clause — and the PDF
   is structurally sound: every xref offset points at the object it claims,
   one DCTDecode image per frame, a cover, a clean EOF. Also: the frame viewer
   carries its catalog facts and the PHOTO BOOK button is wired.
   Usage: node test/zip-pdf-check.mjs <base-url> */
import { spawn } from 'node:child_process';
import { chromeBin, tmpProfile } from './browser.mjs';

const base = process.argv[2];
const chrome = chromeBin(); // DSH_CHROME overrides the browser executable — see test/browser.mjs
const port = 9333 + Math.floor(Math.random() * 60);
const proc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  `--user-data-dir=${tmpProfile('zp', port)}`,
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
const evalIn = async (expr, timeout = 60000) => {
  const p = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout });
  return (p.result && p.result.result && p.result.result.value) ?? p.result?.value;
};

await send('Page.enable');

// shoot a short roll and develop it, then take the archive apart byte by byte
await send('Page.navigate', { url: `${base}/index.html?cam=trip35&autoshot=1&shots=3&dev=1` });
await new Promise(r => setTimeout(r, 11500)); // autoshots @900ms, dev @2600ms, develop ~7s + archive

const out = JSON.parse(await evalIn(`(async () => { try {
  const failures = [];
  const ok = (c, m) => { if (!c) failures.push(m); };
  const td = new TextDecoder();
  const r = state.rolls[0];
  ok(!!r && r.frames.length === 3, 'expected a developed 3-frame roll on the shelf');
  if (!r) return JSON.stringify({ failures: ['NO ROLL ARCHIVED'] });
  const root = 'POCKETROLL_' + r.id;

  /* ---------- the whole-roll ZIP ---------- */
  const zip = await rollZip(r);
  const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--){
    if (dv.getUint32(i, true) === 0x06054b50){ eocd = i; break; }
  }
  ok(eocd >= 0, 'no EOCD record — the zip is malformed');
  const entries = [];
  if (eocd >= 0){
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    for (let k = 0; k < count; k++){
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      entries.push({ name: td.decode(zip.slice(p + 46, p + 46 + nlen)), lho: dv.getUint32(p + 42, true), csize: dv.getUint32(p + 20, true) });
      p += 46 + nlen + elen + clen;
    }
  }
  const dataOf = (e) => {
    const nlen = dv.getUint16(e.lho + 26, true), elen = dv.getUint16(e.lho + 28, true);
    const start = e.lho + 30 + nlen + elen;
    return zip.slice(start, start + e.csize);
  };
  const byName = (n) => entries.find(e => e.name === n);
  for (let i = 1; i <= 3; i++){
    const jpg = byName(root + '/Developed/frame_0' + i + '.jpg');
    ok(!!jpg, 'missing Developed/frame_0' + i + '.jpg');
    if (jpg){
      const d = dataOf(jpg);
      ok(d[0] === 0xff && d[1] === 0xd8, 'Developed/frame_0' + i + '.jpg does not start with a JPEG SOI marker');
      ok(d.length > 1000, 'Developed/frame_0' + i + '.jpg is implausibly small');
    }
    const side = byName(root + '/Metadata/frame_0' + i + '.json');
    ok(!!side, 'missing Metadata/frame_0' + i + '.json');
    if (side){
      const sc = JSON.parse(td.decode(dataOf(side)));
      ok(sc.frame === i && sc.file === 'roll_' + r.id + '_' + i + '.jpg', 'sidecar ' + i + ' does not describe frame ' + i);
      ok(/not sensor data/.test(sc.simulation || ''), 'sidecar ' + i + ' lost the honesty note');
    }
  }
  const sheet = byName(root + '/ContactSheet/contact_sheet.jpg');
  ok(!!sheet, 'missing ContactSheet/contact_sheet.jpg');
  if (sheet){
    const d = dataOf(sheet);
    ok(d[0] === 0xff && d[1] === 0xd8, 'the contact sheet is not a JPEG');
    ok(d.length > 5000, 'the contact sheet is implausibly small for 3 frames');
  }
  const rollJson = byName(root + '/Metadata/roll.json');
  ok(!!rollJson, 'missing Metadata/roll.json');
  if (rollJson){
    const md = JSON.parse(td.decode(dataOf(rollJson)));
    ok(md.roll.id === r.id && md.frames.length === 3, 'Metadata/roll.json does not describe this roll');
  }
  const readme = byName(root + '/README.txt');
  ok(!!readme, 'missing README.txt');
  if (readme){
    const txt = td.decode(dataOf(readme));
    ok(/they are not photographs from a\\s+physical camera/.test(txt), 'README lost the honesty clause');
    ok(txt.includes(r.film) && txt.includes(String(r.frames.length)), 'README does not describe this roll');
  }
  ok(entries.filter(e => e.name.endsWith('Journal.json')).length === (journalFor(r.id) ? 1 : 0), 'Journal.json presence does not match the notebook');
  const sh = await sheetForRoll(r);
  ok(typeof sh === 'string' && sh.indexOf('data:image/jpeg') === 0, 'sheetForRoll did not rebuild a JPEG sheet');

  /* ---------- the photo book ---------- */
  const pdf = await pdfFor(r);
  const head = td.decode(pdf.slice(0, 8));
  ok(head === '%PDF-1.4', 'pdf header: ' + head);
  const txt = td.decode(pdf);
  ok(txt.includes('/Type /Pages') && txt.includes('/Count 4'), 'pages tree does not claim cover + 3 frames');
  // bare integers in /Kids parse as literals, not references: viewers count /Count pages
  // and render every one of them blank. Every kid must carry its "0 R".
  ok(/Kids \\[\\d+ 0 R( \\d+ 0 R)*\\]/.test(txt), 'pages /Kids entries are not indirect references');
  ok((txt.match(/DCTDecode/g) || []).length === 3, 'expected exactly 3 DCTDecode images, found ' + (txt.match(/DCTDecode/g) || []).length);
  ok(txt.trimEnd().endsWith('%%EOF'), 'pdf does not end with %%EOF');
  // the xref table lives in the ASCII tail: offsets must point at real objects
  const tailStr = td.decode(pdf.slice(Math.max(0, pdf.length - 1000)));
  const sx = tailStr.lastIndexOf('startxref');
  ok(sx >= 0, 'no startxref in the pdf tail');
  const xrefOff = parseInt(tailStr.slice(sx + 9), 10);
  ok(Number.isFinite(xrefOff) && xrefOff > 0, 'startxref is not a number');
  const xrefStr = td.decode(pdf.slice(xrefOff));
  ok(xrefStr.slice(0, 4) === 'xref', 'startxref does not point at the xref table');
  const lines = xrefStr.split('\\n');
  const nObj = parseInt(lines[1].split(' ')[1], 10);
  ok(nObj === 6 + 3 * 3, 'xref table size (free + 5 + 3 per frame): ' + lines[1]);
  const encB = new TextEncoder();
  for (let n = 1; n < nObj; n++){
    const ent = lines[n + 2] || ''; // lines[2] is the free entry; object n sits at lines[n+2]
    const o = parseInt(ent.slice(0, 10), 10);
    const want = encB.encode(n + ' 0 obj');
    let match = want.length > 0;
    for (let k = 0; match && k < want.length; k++) if (pdf[o + k] !== want[k]) match = false;
    ok(match, 'xref offset for object ' + n + ' does not point at "' + n + ' 0 obj"');
  }
  ok(/ROLL ARCHIVE/.test(txt) && /film-simulation engine/.test(txt), 'cover does not state what the book is');

  /* ---------- viewer wiring + frame details ---------- */
  ok(typeof pdfFor === 'function' && typeof sheetForRoll === 'function' && typeof zipReadme === 'function', 'export helpers missing');
  openRoll(r);
  const pb = document.getElementById('pdfBtn');
  ok(pb && pb.style.display !== 'none' && typeof pb.onclick === 'function', 'roll view: PHOTO BOOK button not wired');
  openFrame(r, 0);
  const meta = document.getElementById('rollMeta').textContent;
  ok(/LENS/.test(meta) && /40mm/.test(meta), 'frame view does not carry the lens');
  ok(/PROCESS/.test(meta) && /C-41/.test(meta), 'frame view does not carry the process');
  const pb2 = document.getElementById('pdfBtn');
  ok(pb2 && pb2.style.display === 'none', 'frame view should hide the PHOTO BOOK button');

  return JSON.stringify({ failures, zipEntries: entries.map(e => e.name), pdfLen: pdf.length });
} catch (e) { return JSON.stringify({ failures: ['THREW: ' + (e && e.message || e)] }); } })()`));

console.log('zip entries:', JSON.stringify(out.zipEntries, null, 1));
if (out.failures && out.failures.length) console.log(out.failures.map(f => 'FAIL ' + f).join('\n'));
else console.log('ZIP/PDF OK — the archive folder and the photo book hold together (' + out.pdfLen + ' byte pdf)');
ws.close(); proc.kill();
setTimeout(() => process.exit(out.failures && out.failures.length ? 1 : 0), 300);
