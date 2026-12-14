/* test/device-matrix.mjs — run the live page across mainstream phone viewports (iPhone / Android /
   foldables / iPad) and report the layout invariants, once per device in a single Chrome instance.

   node test/device-matrix.mjs [baseUrl] [day|night|retro]   default theme: day.
   night appends &night=1, retro appends &retro=1 to the page URL (the app honors both hooks).
   Per viewport the V4.6.1 §6 checks are measured as well: vfWhitespace (retro chin ≤8px),
   qclip (.v4qrow inside the .vfcard, ≥44px) and countOverflow (.v4count / .num wrap) — every
   result is machine-reported in the row objects and written to test/out/matrix-<theme>.json.
   DSH_MATRIX_EXPR_FILE=<file> overrides the probe expression (default test/probe-device-fit.txt).

   Each device is measured twice in spirit: the panel size, and the same size minus the browser's
   own toolbars — because the height a page actually gets on a phone is smaller than the screen,
   and that is where a camera layout breaks. iOS Safari's bars cost ~110px, Chrome Android's ~90px.
   Safe-area insets are emulated (iPhone home indicator 48px / notch 32px) so the reserved padding
   can be verified, not assumed. */
import { spawn } from 'node:child_process';
import { chromeBin, tmpProfile } from './browser.mjs';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';

const base = process.argv[2] || 'https://huckn1900.github.io/pocketroll/index.html';
/* V4.6.1 §6 three-theme regression: the theme is the second argument, default day. */
const theme = (process.argv[3] || 'day').toLowerCase();
if (!['day', 'night', 'retro'].includes(theme)) {
  console.error(`theme must be day|night|retro (got "${process.argv[3]}")`);
  process.exit(2);
}
const themeParam = theme === 'night' ? '&night=1' : theme === 'retro' ? '&retro=1' : '';
const exprFile = process.env.DSH_MATRIX_EXPR_FILE || 'test/probe-device-fit.txt';
const expr = readFileSync(exprFile, 'utf8');
const waitMs = Number(process.env.WAIT_MS || 5000);

/* viewport sizes from Panescope's 2026 device library (CSS px, portrait) — https://panescope.com/blog/viewport-sizes/ */
const DEVICES = [
  { name: 'iPhone SE (3rd gen)', w: 375, h: 667, dpr: 2, ios: true },
  { name: 'iPhone SE 3 · Safari bars', w: 375, h: 557, dpr: 2, ios: true },
  { name: 'iPhone 13 mini', w: 375, h: 812, dpr: 3, ios: true },
  { name: 'iPhone 14 / 16e', w: 390, h: 844, dpr: 3, ios: true },
  { name: 'iPhone 14 · Safari bars', w: 390, h: 734, dpr: 3, ios: true },
  { name: 'iPhone 15 / 16', w: 393, h: 852, dpr: 3, ios: true },
  { name: 'iPhone 16 · Safari bars', w: 393, h: 742, dpr: 3, ios: true },
  { name: 'iPhone 17 / 17 Pro', w: 402, h: 874, dpr: 3, ios: true },
  { name: 'iPhone Air', w: 420, h: 912, dpr: 3, ios: true },
  { name: 'iPhone 17 Pro Max', w: 440, h: 956, dpr: 3, ios: true },
  { name: 'Galaxy S24 / S25', w: 360, h: 780, dpr: 3 },
  { name: 'Galaxy S24 · Chrome bars', w: 360, h: 690, dpr: 3 },
  { name: 'Generic Android', w: 360, h: 800, dpr: 3 },
  { name: 'Galaxy S25 Ultra / A55', w: 384, h: 832, dpr: 2.625 },
  { name: 'Galaxy Z Flip 6', w: 360, h: 880, dpr: 3 },
  { name: 'Galaxy Z Fold 6 (folded)', w: 369, h: 905, dpr: 2.625 },
  { name: 'Pixel 8 / 9 / 10', w: 412, h: 915, dpr: 2.625 },
  { name: 'Pixel 10 · Chrome bars', w: 412, h: 825, dpr: 2.625 },
  { name: 'Pixel 9 Pro', w: 427, h: 952, dpr: 3 },
  { name: 'Pixel 9 Pro XL', w: 448, h: 997, dpr: 3 },
  { name: 'iPhone SE 3 · landscape', w: 667, h: 375, dpr: 2, ios: true },
  { name: 'iPhone 17 Pro · landscape', w: 874, h: 402, dpr: 3, ios: true },
  { name: 'iPhone 17 Pro · landscape, Safari bars', w: 874, h: 340, dpr: 3, ios: true },
  { name: 'iPhone 17 Pro Max · landscape', w: 956, h: 440, dpr: 3, ios: true },
  { name: 'Galaxy S24 · landscape', w: 780, h: 360, dpr: 3 },
  { name: 'Galaxy S24 · landscape, Chrome bars', w: 780, h: 300, dpr: 3 },
  { name: 'Pixel 8 · landscape', w: 915, h: 412, dpr: 2.625 },
  { name: 'Galaxy Z Fold 6 (unfolded)', w: 707, h: 823, dpr: 2.625 },
  { name: 'Pixel 9 Pro Fold (unfolded)', w: 791, h: 820, dpr: 2.625 },
  { name: 'iPad Air 11 · landscape', w: 1180, h: 820, dpr: 2 },
  /* the short tail: phones still in use with the smallest viewports, browser chrome included */
  { name: 'iPhone 8 / SE 2 · Safari bars', w: 375, h: 580, dpr: 2, ios: true },
  { name: 'iPhone 5-class', w: 320, h: 568, dpr: 2, ios: true },
  { name: 'Galaxy S8 / A-series', w: 360, h: 640, dpr: 3 },
  { name: 'Galaxy S8 · Chrome bars', w: 360, h: 560, dpr: 3 },
  { name: 'iPhone SE 3 · landscape, Safari bars', w: 667, h: 320, dpr: 2, ios: true },
  { name: 'Galaxy S8 · landscape, Chrome bars', w: 640, h: 300, dpr: 3 },
  { name: 'iPhone 14 · short', w: 390, h: 700, dpr: 3, ios: true },
  { name: 'iPhone 15 Pro Max', w: 430, h: 932, dpr: 3, ios: true },
];

/* Real insets, not placeholders: iPhone portrait reserves the notch and the home indicator;
   iPhone landscape moves the notch to a side edge; Android reports nothing — its navigation bar
   lives outside the web viewport, so env(safe-area-inset-*) is zero there. */
const insetsFor = d => {
  if (!d.ios) return { top: 0, bottom: 0, left: 0, right: 0 };
  return d.w > d.h ? { top: 0, bottom: 21, left: 44, right: 44 } : { top: 50, bottom: 34, left: 0, right: 0 };
};

/* ── V4.6.1 §6 per-viewport checks, measured after the main probe on the settled page.
   Kept here (not in probe-device-fit.txt) so the matrix stays self-contained:
   · vfWhitespace — the empty region inside .vfcard below the quick-control row:
     card rect height − stage rect height − qrow rect height − card padding.
     Retro must not show a dead chin (>8px fails); day/night keep their approved chin
     and are measured but never failed on it.
   · qclip — the .v4qrow rect must sit fully inside the .vfcard rect (the metallic
     frame border clips anything that spills) and the row must stay ≥44px tall.
   · countOverflow — #v4count (resolved as .v4count; the element carries no id) must
     not overflow horizontally and its .num must not wrap (offsetHeight ≤ 1.6×line-height). */
const V461_EXPR = `(() => {
  const out = {};
  try {
    const rc = el => el.getBoundingClientRect();
    const card = document.querySelector('.vfcard');
    const stage = document.getElementById('vfStage');
    const qrow = document.querySelector('.v4qrow');
    const count = document.getElementById('v4count') || document.querySelector('.v4count');
    const num = count ? count.querySelector('.num') : document.getElementById('counter');
    out.themeSeen = document.documentElement.getAttribute('data-theme') || 'day';
    if (card && stage && qrow) {
      const cs = getComputedStyle(card);
      const padV = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
      const cr = rc(card), sr = rc(stage), qr = rc(qrow);
      out.vfWhitespace = Math.round((cr.height - sr.height - qr.height - padV) * 100) / 100;
      out.vfWhitespaceMeasure = { cardH: +cr.height.toFixed(2), stageH: +sr.height.toFixed(2), qrowH: +qr.height.toFixed(2), padV: padV };
      out.qclip = {
        inside: qr.top >= cr.top - 0.5 && qr.bottom <= cr.bottom + 0.5 && qr.left >= cr.left - 0.5 && qr.right <= cr.right + 0.5,
        qrowH: +qr.height.toFixed(2),
        hOk: qr.height >= 44,
        spill: { top: +(cr.top - qr.top).toFixed(2), bottom: +(qr.bottom - cr.bottom).toFixed(2), left: +(cr.left - qr.left).toFixed(2), right: +(qr.right - cr.right).toFixed(2) }
      };
    }
    if (count) {
      out.countOverflow = count.scrollWidth > count.clientWidth + 1;
      out.countMeasure = { scrollW: count.scrollWidth, clientW: count.clientWidth };
    }
    if (num) {
      const lh = parseFloat(getComputedStyle(num).lineHeight) || 0;
      out.numWrapped = num.offsetHeight > 1.6 * lh;
      out.numMeasure = { offsetH: num.offsetHeight, lineHeight: lh, text: (num.textContent || '').trim() };
    }
  } catch (e) { out.v461Error = String((e && e.message) || e); }
  return JSON.stringify(out);
})()`;

const chrome = chromeBin(); // DSH_CHROME overrides the browser executable — see test/browser.mjs
const port = 9333 + Math.floor(Math.random() * 60);
const proc = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox',
  `--user-data-dir=${tmpProfile('mc', port)}`, `--remote-debugging-port=${port}`,
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], { stdio: 'ignore', detached: true });

async function waitPort() {
  for (let i = 0; i < 20; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/json/list`); if (r.ok) return await r.json(); } catch {} await new Promise(r => setTimeout(r, 400)); }
  throw new Error('no devtools');
}
const list = await waitPort();
const target = list.find(t => t.type === 'page') || list[0];
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pend = new Map(); const exceptions = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') exceptions.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
};
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Page.enable');
await send('Runtime.enable');

const rows = [];
/* DEVICE_FILTER=<substring> tests only the named devices — for chasing one layout case without
   re-running the whole matrix. */
const TESTS = process.env.DEVICE_FILTER
  ? DEVICES.filter(d => d.name.toLowerCase().includes(process.env.DEVICE_FILTER.toLowerCase()))
  : DEVICES;

for (let i = 0; i < TESTS.length; i++) {
  const d = TESTS[i];
  await send('Emulation.setDeviceMetricsOverride', { width: d.w, height: d.h, deviceScaleFactor: d.dpr, mobile: true });
  // iPhone home indicator / notch, Android 3-button bar; a page must reserve them.
  await send('Emulation.setSafeAreaInsetsOverride', { insets: insetsFor(d) }).catch(() => {});
  exceptions.length = 0;
  await send('Page.navigate', { url: `${base}?cam=trip35&film=gold200&autoshot=1&shots=3&date=1&dev=1&_cb=${i}${themeParam}` });
  await new Promise(r => setTimeout(r, waitMs));
  const r = await send('Runtime.evaluate', { expression: expr.replace('__INSETS__', JSON.stringify(insetsFor(d))), returnByValue: true, awaitPromise: true });
  const ex = r.result && r.result.exceptionDetails;
  const raw = (r.result && r.result.result) || r.result;
  const val = raw && typeof raw.value !== 'undefined' ? raw.value : raw;
  const out = typeof val === 'string' ? JSON.parse(val)
    : (val && typeof val === 'object' ? val : { error: (ex && (ex.exception?.description || ex.text)) || (raw && raw.description) || String(raw) });
  /* the V4.6.1 §6 checks ride the same settled page as a second evaluate and merge into the row */
  const r2 = await send('Runtime.evaluate', { expression: V461_EXPR, returnByValue: true });
  const raw2 = r2.result && r2.result.result;
  const val2 = raw2 && typeof raw2.value !== 'undefined' ? raw2.value : null;
  if (val2) { try { Object.assign(out, JSON.parse(val2)); } catch (e) { out.v461Error = 'merge: ' + e.message; } }
  else out.v461Error = (r2.result && r2.result.exceptionDetails && ((r2.result.exceptionDetails.exception && r2.result.exceptionDetails.exception.description) || r2.result.exceptionDetails.text)) || 'no v4.6.1 result';
  out.exceptions = exceptions.slice(0, 2);
  rows.push({ device: d.name, css: `${d.w}x${d.h}`, dpr: d.dpr, ...out });
}

/* ── verdict table ── one line per device; a FAIL means an invariant a phone would hit. */
const flag = (ok) => ok ? 'ok' : 'FAIL';
/* a window wider than any body shape prints means the room ran out and the shape was lost */
const shapeOk = (a) => a <= 1.36;
for (const r of rows) {
  if (r.error) { console.log(`${(r.device + '            ').slice(0, 38)} ${r.css}  PROBE ERROR: ${r.error}${r.exceptions && r.exceptions.length ? ' | ' + r.exceptions.join(' | ') : ''}${r.v461Error ? ' | v461: ' + r.v461Error : ''}`); continue; }
  const geom = r.portrait
    ? `dock ${r.dockInView ? 'ok' : 'FAIL'} shutter ${flag(Math.abs(r.shutterCentreOff) <= 3)} symmetric ${flag(r.symmetric)} strip ${flag(r.stripClearsDock)}`
    : `rail ${flag(r.railOnAppEdge)} rightOfStage ${flag(r.controlsRightOfStage)} railSym ${flag(r.railSymmetric)} strip ${flag(r.stripClearsRail)}`;
  const v461 = `vfVoid ${r.vfWhitespace === undefined ? '–' : r.vfWhitespace}${theme === 'retro' && typeof r.vfWhitespace === 'number' && r.vfWhitespace > 8 ? ' FAIL' : ''}`
    + ` qclip ${r.qclip ? flag(r.qclip.inside && r.qclip.hOk) : '–'}`
    + ` count ${r.countOverflow === undefined && r.numWrapped === undefined ? '–' : flag(r.countOverflow === false && r.numWrapped === false)}`;
  console.log(`${(r.device + '            ').slice(0, 38)} ${r.css}  noScroll ${flag(r.noScroll)} overflowX ${flag(!r.overflowX)} `
    + `stage ${r.stage.w}x${r.stage.h} a=${r.stage.aspect} ${flag(r.stage.inView)} shape ${flag(shapeOk(r.stage.aspect))} safePad ${r.dockPadBottom} `
    + `deck ${flag(r.deck.fits)} tabs ${flag(r.deck.tabsInView)} gallery ${flag(r.gallery.fits)} inset ${flag(!r.insetClash?.count)} minTap ${r.minTapPx} text ${r.smallestText.px}px  ${geom}  ${v461}${r.v461Error ? '  v461Error: ' + r.v461Error : ''}`);
  if (r.exceptions.length) console.log(`  ! exceptions: ${r.exceptions.join(' | ')}`);
}
const bad = rows.filter(r => !r.error && (!r.noScroll || r.overflowX || !r.dockInView || !r.stage.inView || !shapeOk(r.stage.aspect)
  || (r.portrait ? !r.stripClearsDock : !r.stripClearsRail)
  || !r.deck?.fits || !r.deck?.tabsInView || !r.gallery?.fits || !!r.insetClash?.count
  || (r.portrait && (Math.abs(r.shutterCentreOff) > 3 || !r.symmetric))
  || (!r.portrait && (!r.railOnAppEdge || !r.controlsRightOfStage || !r.railSymmetric))
  || r.barGone !== true || r.countOneLine === false || r.plateOverflow === true
  || (r.overlaps && r.overlaps.length) || r.stripUsable === false || (r.textOverflow && r.textOverflow.length)
  /* V4.6.1 §6: qclip and countOverflow fail in every theme; the retro chin fails only in retro */
  || (r.qclip && (!r.qclip.inside || !r.qclip.hOk))
  || r.countOverflow === true || r.numWrapped === true
  || (theme === 'retro' && typeof r.vfWhitespace === 'number' && r.vfWhitespace > 8)));
const errs = rows.filter(r => r.error);
console.log(`\n${rows.length} viewports tested · ${rows.length - bad.length - errs.length} clean · ${bad.length} with a problem${errs.length ? ` · ${errs.length} PROBE ERRORS` : ''}`);
if (bad.length) for (const b of bad) console.log(`  problem: ${b.device} → ` + JSON.stringify({
  noScroll: b.noScroll, overflowX: b.overflowX, dockInView: b.dockInView,
  stripClears: b.portrait ? b.stripClearsDock : b.stripClearsRail,
  bodyPadBottom: b.bodyPadBottom, dockTop: b.dockTop, stripBottom: b.stripBottom,
  stage: b.stage, shapeOk: shapeOk(b.stage.aspect), deck: b.deck?.fits, tabs: b.deck?.tabsInView, gallery: b.gallery?.fits,
  insetClash: b.insetClash, centring: b.portrait ? [b.shutterCentreOff, b.symmetric] : [b.railOnAppEdge, b.controlsRightOfStage, b.railSymmetric],
  smallestText: b.smallestText, minTap: b.minTapPx, footOneLine: b.footOneLine, plateOverflow: b.plateOverflow,
  barGone: b.barGone, countOneLine: b.countOneLine, barDbg: b.barDbg, numFont: b.numFont,
  overlaps: b.overlaps, stripH: b.stripH, bandH: b.bandH, instrScroll: b.instrScroll, instrClient: b.instrClient, colH: b.colH, textOverflow: b.textOverflow,
  vfWhitespace: b.vfWhitespace, vfWhitespaceMeasure: b.vfWhitespaceMeasure, qclip: b.qclip,
  countOverflow: b.countOverflow, countMeasure: b.countMeasure, numWrapped: b.numWrapped, numMeasure: b.numMeasure }));
/* usability floor, informational: iOS guidance is 44px, Android Material 48dp; small print is a
   legibility limit on a real handset, not a style note */
const tight = rows.filter(r => !r.error && r.minTapPx !== null && r.minTapPx < 44);
if (tight.length) console.log(`  tap floor: ${tight.length}/${rows.length} viewports have a control under 44px (smallest ${Math.min(...tight.map(r => r.minTapPx))}px)`);
const tiny = rows.filter(r => !r.error && r.smallestText.px < 9);
if (tiny.length) console.log(`  small print: ${tiny.length}/${rows.length} viewports render text at ${Math.min(...tiny.map(r => r.smallestText.px))}px (${tiny[0].smallestText.where})`);

/* machine-readable results: always written, whatever the verdict — the rows carry every
   measurement the console prints, plus the V4.6.1 §6 check fields. */
const clean = rows.length - bad.length - errs.length;
const outDir = 'test/out';
mkdirSync(outDir, { recursive: true });
const jsonPath = `${outDir}/matrix-${theme}.json`;
writeFileSync(jsonPath, JSON.stringify({
  suite: 'device-matrix', theme, baseUrl: base, generatedAt: new Date().toISOString(),
  summary: { total: rows.length, clean, problems: bad.length, probeErrors: errs.length },
  rows,
}, null, 2));
console.log(`\njson: ${jsonPath}`);
console.log('\nfull json:\n' + JSON.stringify(rows));

ws.close(); proc.kill();
setTimeout(() => process.exit(0), 300);
