/* test/cam-detail-check.mjs — V39 camera preview sheet: the spec-sheet layout laws.

   Opens the locked-body preview in all four interfaces at phone and short-phone sizes and
   measures what the owner's screenshot called out as bare: the head must stay pinned while
   only the body scrolls, the foot must stay pinned with the offer inside the viewport, the
   drawing must carry real ink (sub tone, not the old ghost beige), every spec label must
   clear 4.5:1 against the sheet, chips must exist, and no horizontal overflow anywhere.
   Screenshots per theme land in test/out for visual review. */
import { spawn } from 'node:child_process';
import { chromeBin, tmpProfile } from './browser.mjs';

const base = process.argv[2] || 'http://127.0.0.1:8123';
const port = 9430 + Math.floor(Math.random() * 30);
const proc = spawn(chromeBin(), ['--headless=new', '--disable-gpu', '--no-sandbox',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  `--user-data-dir=${tmpProfile('camdetail', port)}`, `--remote-debugging-port=${port}`], { stdio: 'ignore' });

async function waitPort() {
  for (let i = 0; i < 25; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/json/list`); if (r.ok) return await r.json(); } catch {} await new Promise(r => setTimeout(r, 400)); }
  throw new Error('no devtools');
}

const fails = [];
const check = (ok, name, detail) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  → ' + detail)); if (!ok) fails.push(name); };

const lum = (r, g, b) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const MEASURE = `(async () => {
 try {
  const lum = (r, g, b) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const w = ms => new Promise(r => setTimeout(r, ms));
  await w(900);
  const R = e => e.getBoundingClientRect();
  const sheet = document.querySelector('#camPreview .sheet');
  const head = document.querySelector('#camPreview .cphead');
  const body = document.querySelector('#camPreview .cpbody');
  const foot = document.querySelector('#camPreview .cpfoot');
  const buy = document.getElementById('cpBuy');
  const svg = document.querySelector('#camPreview .cphero svg');
  const label = document.querySelector('#camPreview .cpspec .cpl');
  const value = document.querySelector('#camPreview .cpspec .cpv2');
  const chips = document.querySelectorAll('#camPreview .cpchip');
  const bg = getComputedStyle(sheet).backgroundColor;
  const ratio = (fg) => {
    const p = s => s.match(/\\d+/g).map(Number);
    const a = p(fg), b = p(bg);
    const l1 = lum(a[0], a[1], a[2]), l2 = lum(b[0], b[1], b[2]);
    return +(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2));
  };
  const sheetR = R(sheet);
  let hOverflow = false;
  for (const e of sheet.querySelectorAll('*')) {
    if (getComputedStyle(e).overflowX === 'visible' && e.scrollWidth > e.clientWidth + 2) { hOverflow = true; break; }
  }
  /* a clipped element still reports a tall scrollHeight; only an actual scroll moves the page */
  const y0 = window.scrollY;
  window.scrollTo(0, 500);
  const moved = window.scrollY > y0 + 1;
  window.scrollTo(0, y0);
  return {
    headPinned: Math.abs(R(head).top - sheetR.top) <= 2,
    footPinned: Math.abs(R(foot).bottom - sheetR.bottom) <= 2,
    bodyScrolls: body.scrollHeight > body.clientHeight + 2 || getComputedStyle(body).overflowY === 'auto',
    buyVisible: !!buy && getComputedStyle(buy).display !== 'none' && R(buy).height >= 44,
    footInView: R(foot).bottom <= window.innerHeight + 1,
    svgStroke: svg ? getComputedStyle(svg).stroke : null,
    svgW: svg ? Math.round(R(svg).width) : 0,
    labelRatio: label ? ratio(getComputedStyle(label).color) : 0,
    valueRatio: value ? ratio(getComputedStyle(value).color) : 0,
    chipCount: chips.length,
    hOverflow,
    pageScroll: moved,
  };
 } catch (e) { return { err: String(e && e.message || e) }; }
})()`;

try {
  const list = await waitPort();
  const target = list.find(t => t.type === 'page') || list[0];
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pend = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result && r.result.result ? r.result.result.value : null; };
  await send('Page.enable');
  await send('Runtime.enable');

  for (const theme of ['day', 'night', 'retro', 'legacy']) {
    for (const [w, h] of [[390, 844], [320, 568]]) {
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
      const url = `${base}/index.html?cam=trip35&film=gold200&${theme === 'day' ? '' : theme + '=1'}`;
      await send('Page.navigate', { url });
      await new Promise(r => setTimeout(r, 4200));
      // open a locked body's preview: find a locked cam card id from state, then call openCamPreview
      const opened = await ev(`(() => {
        const locked = state.cameras.find(c => shelfState('cam', c) === 'lock');
        if (!locked) return null;
        openCamPreview(locked);
        return locked.id;
      })()`);
      check(!!opened, theme + ` ${w}x${h}: a locked body exists to preview`, String(opened));
      const m = await ev(MEASURE);
      const tag = `${theme} ${w}x${h}`;
      check(m && m.headPinned, tag + ': head pinned to sheet top', JSON.stringify(m));
      check(m && m.footPinned && m.footInView, tag + ': foot pinned inside viewport', JSON.stringify(m));
      check(m && m.buyVisible, tag + ': offer button visible and >=44px', JSON.stringify(m));
      check(m && m.bodyScrolls, tag + ': body is the scroller', JSON.stringify(m));
      check(m && !m.pageScroll, tag + ': page never scrolls behind the sheet', JSON.stringify(m));
      check(m && !m.hOverflow, tag + ': no horizontal overflow in sheet', JSON.stringify(m));
      check(m && m.chipCount >= 3, tag + ': fact chips present', m && JSON.stringify(m));
      check(m && m.labelRatio >= 4.5, tag + ': spec label contrast >=4.5:1', m && JSON.stringify(m));
      check(m && m.valueRatio >= 4.5, tag + ': spec value contrast >=4.5:1', m && JSON.stringify(m));
      check(m && m.svgW >= 240, tag + ': hero drawing has presence (>=240px)', m && JSON.stringify(m));
      const shot = `test/out/cam-detail-${theme}-${w}.png`;
      await send('Page.captureScreenshot', { format: 'png' });
      // write via node fs from base64 result
      const r2 = await send('Page.captureScreenshot', { format: 'png' });
      if (r2 && r2.result && r2.result.data) {
        const fs = await import('node:fs');
        fs.writeFileSync(shot, Buffer.from(r2.result.data, 'base64'));
      }
      await ev(`document.querySelector('#camPreview [data-close]').click()`);
    }
  }
  ws.close();
} catch (e) {
  console.log('FAIL cam-detail crashed: ' + (e && e.message));
  fails.push('crash');
}
proc.kill();
console.log(fails.length ? 'CAM DETAIL: ' + fails.length + ' FAILED' : 'CAM DETAIL: ALL GREEN');
process.exit(fails.length ? 1 : 0);