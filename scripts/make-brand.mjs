// make-brand.mjs — single generator for every PocketRoll 35 brand raster.
// Source of truth = assets/brand/pocketroll-logo-master.png (owner-approved final logo,
// 1254x1254). Derivatives are DOWNSCALED FROM THE MASTER ONLY — never redrawn, never
// re-encoded from a screenshot of a preview. Stepwise halving keeps small sizes sharp.
//
//   node scripts/make-brand.mjs
//
// Outputs (assets/brand/):
//   pocketroll-logo.png             1024  working copy of the master
//   pocketroll-icon-512.png          512  PWA "any maskable"
//   pocketroll-icon-192.png          192  PWA "any"
//   pocketroll-favicon.png            64  browser tab
//   pocketroll-apple-touch-icon.png  180  iOS home screen
// Also prints: corner/center color samples (cream + brown) and the artwork bounding box
// as fractions of the canvas, so the maskable safe zone (inner 80%) can be verified.
import { spawn } from 'node:child_process';
import { writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const MASTER = path.join(ROOT, 'assets', 'brand', 'pocketroll-logo-master.png');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
if (!existsSync(MASTER)) { console.error('master missing:', MASTER); process.exit(1); }

const SIZES = [
  ['pocketroll-logo.png', 1024],
  ['pocketroll-icon-512.png', 512],
  ['pocketroll-icon-192.png', 192],
  ['pocketroll-favicon.png', 64],
  ['pocketroll-apple-touch-icon.png', 180],
];

const proc = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=9557',
  '--allow-file-access-from-files',
  '--user-data-dir=' + path.join(ROOT, 'scratch', 'brand-profile'),
  '--window-size=400,400', 'about:blank',
], { stdio: 'ignore', detached: true });

async function waitPort(ms = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      const r = await fetch('http://127.0.0.1:9557/json/version');
      if (r.ok) return r.json();
    } catch {}
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error('chrome devtools port never came up');
}

const wsUrl = async () => (await (await fetch('http://127.0.0.1:9557/json/new?about:blank', { method: 'PUT' })).json()).webSocketDebuggerUrl;

let id = 0;
const pending = new Map();
function rpc(ws, method, params) {
  return new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
}

const versions = await waitPort();
console.log('chrome', versions['Chrome-Version']);
const ws = new WebSocket(await wsUrl());
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const p = pending.get(msg.id); pending.delete(msg.id);
    msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
  }
};

await rpc(ws, 'Page.enable', {});
const fileUrl = 'file:///' + MASTER.replace(/\\/g, '/');
await rpc(ws, 'Page.navigate', { url: fileUrl });
await new Promise(r => setTimeout(r, 800));

const out = await rpc(ws, 'Runtime.evaluate', {
  expression: `(async () => {
    const img = new Image();
    img.src = ${JSON.stringify(fileUrl)};
    await img.decode();
    const W = img.naturalWidth, H = img.naturalHeight;
    // color samples: corner (background cream) + center of the P stem (brown) + label (orange)
    const s = document.createElement('canvas'); s.width = W; s.height = H;
    const sc = s.getContext('2d', { willReadFrequently: true }); sc.drawImage(img, 0, 0);
    const px = (x, y) => Array.from(sc.getImageData(x, y, 1, 1).data).slice(0, 3);
    const hex = (c) => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
    const samples = { corner: hex(px(4, 4)), center: hex(px(Math.round(W/2), Math.round(H/2))), label: hex(px(Math.round(W*0.36), Math.round(H*0.45))) };
    // artwork bbox: any pixel differing from the corner background by > 24 per channel
    const d = sc.getImageData(0, 0, W, H).data;
    const bg = px(4, 4);
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
      const i = (y * W + x) * 4;
      if (Math.abs(d[i]-bg[0]) + Math.abs(d[i+1]-bg[1]) + Math.abs(d[i+2]-bg[2]) > 60) {
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    const bbox = { x0: +(x0/W).toFixed(3), y0: +(y0/H).toFixed(3), x1: +(x1/W).toFixed(3), y1: +(y1/H).toFixed(3) };
    // stepwise downscale, high quality
    const results = {};
    for (const [name, target] of ${JSON.stringify(SIZES)}) {
      let cw = W, ch = H, cur = s;
      while (Math.max(cw, ch) / 2 >= target) {
        const next = document.createElement('canvas');
        next.width = Math.max(1, Math.round(cw / 2)); next.height = Math.max(1, Math.round(ch / 2));
        const nc = next.getContext('2d'); nc.imageSmoothingEnabled = true; nc.imageSmoothingQuality = 'high';
        nc.drawImage(cur, 0, 0, next.width, next.height);
        cur = next; cw = next.width; ch = next.height;
      }
      if (cw !== target) {
        const fin = document.createElement('canvas'); fin.width = target; fin.height = target;
        const fc = fin.getContext('2d'); fc.imageSmoothingEnabled = true; fc.imageSmoothingQuality = 'high';
        fc.drawImage(cur, 0, 0, target, target);
        cur = fin;
      }
      results[name] = cur.toDataURL('image/png');
    }
    return { W, H, samples, bbox, results };
  })()`,
  awaitPromise: true, returnByValue: true,
});

if (out.exceptionDetails) { console.error('page eval failed:', JSON.stringify(out.exceptionDetails).slice(0, 600)); process.exit(1); }
const r = out.result.value;
console.log(`master ${r.W}x${r.H}  samples ${JSON.stringify(r.samples)}  bbox ${JSON.stringify(r.bbox)}`);
const safe = r.bbox.x0 >= 0.1 && r.bbox.y0 >= 0.1 && r.bbox.x1 <= 0.9 && r.bbox.y1 <= 0.9;
console.log('maskable safe zone (inner 80%):', safe ? 'OK' : 'OUT OF SAFE ZONE');
for (const [name] of SIZES) {
  const b64 = r.results[name].split(',')[1];
  writeFileSync(path.join(ROOT, 'assets', 'brand', name), Buffer.from(b64, 'base64'));
  console.log('wrote assets/brand/' + name);
}
ws.close();
proc.kill('SIGKILL');