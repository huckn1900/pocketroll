/* test/camera-diff.mjs — Camera Bag: same film, different bodies must render visibly differently.
    Deterministic synthetic scene captured through the real pipeline on T4 (sharp prime) vs
    LC-A+ (soft plastic lens), measured in TWO passes so one effect is never read as another:
    1) vignette — FLAT gray with no bright subject, so only the lens darkening the corners is
       measurable (a bright line halates and warms the whole frame, which is glow, not vignette);
    2) softness — a white vertical line at x=0.25W, whose run width is the lens' blur;
    3) rectilinear: every body ships distortion 0 today, so the vertical line must stay
       straight on both — the fisheye bulge was removed on request (see scripts/patch-distortion.mjs).
    Two effects that would be mistaken for lens behaviour are switched off for the analysis: the
    chamber's light leaks (an LC-A seep brightens one edge and reads as a lighter vignette) and
    this run's leak probability — the app never asks for either. We still measure the EXPORTED
    frame, because the finder canvas is small and grain breaks the line into sub-6px fragments.
    Usage: node test/camera-diff.mjs <base-url> — pass the DIRECTORY url (http://127.0.0.1:8129/),
    not a built index.html url: this harness appends index.html?cam=… itself, so a base that already
    carries a query makes the second ? a dead parameter and every body loads as the default one. */
import { spawn } from 'node:child_process';
import { chromeBin, tmpProfile } from './browser.mjs';

const base = process.argv[2];
const chrome = chromeBin(); // DSH_CHROME overrides the browser executable — see test/browser.mjs
const port = 9333 + Math.floor(Math.random() * 60);
const proc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  `--user-data-dir=${tmpProfile('cd', port)}`,
  `--remote-debugging-port=${port}`,
], { stdio: 'ignore', detached: true });

async function waitPort() {
  for (let i = 0; i < 20; i++) {
    try { const r = await fetch(`http://127.0.1:${port}/json/list`); } catch {}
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
const evalIn = async (expr, timeout = 25000) => {
  const p = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout });
  return (p.result && p.result.result && p.result.result.value) ?? p.result?.value;
};

const SCENE = `
  const cv = document.createElement('canvas'); cv.width = 1280; cv.height = 960;
  const cx2 = cv.getContext('2d');
  const paint = (withLine) => {
    cx2.fillStyle = '#707070'; cx2.fillRect(0, 0, 1280, 960);
    if (withLine){ cx2.fillStyle = '#ffffff'; cx2.fillRect(300, 0, 8, 960); } // vertical line at 0.2344W
  };
  /* The cheap-body light leaks the finder seeps every frame, and the warm seep drawn at the
     moment of exposure, would both read as lens behaviour: the analysis asks for noLeak and
     zeroes this run's leak probability. The app never does either. */
  const orig = engine.process.bind(engine);
  engine.process = (s, sw, sh, o) => orig(s, sw, sh, { ...o, noLeak: true });
  state.film.leak_prob = 0;
  video.srcObject = cv.captureStream(30); video.play();
  const shoot = async (withLine, settle) => {
    paint(withLine); await new Promise(r => setTimeout(r, settle));
    await capture({ noLeak: true }); // the exposure itself, minus the chamber's quirk overlays
    await new Promise(r => setTimeout(r, 120));
    const im = new Image(); im.src = state.frames[state.frames.length - 1].url; await im.decode();
    const W = im.naturalWidth, H = im.naturalHeight;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d'); ctx.drawImage(im, 0, 0);
    return { W, H, full: ctx.getImageData(0, 0, W, H).data };
  };

  /* pass 1 — flat gray, no bright subject: only the lens' corner darkening is measurable */
  const flat = await shoot(false, 450);
  const cornerL = (() => { let l = 0, n = 0;
    for (let y = flat.H - 60; y < flat.H - 30; y++) for (let x = flat.W - 120; x < flat.W - 90; x++) {
      const i = (y * flat.W + x) * 4; l += flat.full[i] * .299 + flat.full[i + 1] * .587 + flat.full[i + 2] * .114; n++;
    }
    return Math.round(l / n); })();

  /* pass 2 — the hard line: its run width is softness, its straightness is geometry. Light
     leaks are off, so no warm blob can beat the real line; halation warms the line itself,
     which a chromatic filter would wrongly reject. Grain splits runs shorter than 6px. */
  const lined = await shoot(true, 250);
  const lineAt = (yFrac) => {
    const y = Math.round(lined.H * yFrac);
    const want = Math.round(lined.W * 300 / 1280);
    let best = null, mn = -1, mx = -1;
    const take = (a, b) => {
      const len = b - a + 1;
      if (len < 6) return;
      const c = (a + b) / 2, d = Math.abs(c - want);
      if (!best || d < best.dist) best = { min: a, max: b, spread: len, centre: c, dist: d };
    };
    for (let x = Math.round(lined.W * 0.14); x <= Math.round(lined.W * 0.36); x++) {
      const i = (y * lined.W + x) * 4;
      const bright = lined.full[i] * .299 + lined.full[i + 1] * .587 + lined.full[i + 2] * .114 > 150;
      if (bright) { if (mn < 0) mn = x; mx = x; }
      else if (mn >= 0) { take(mn, mx); mn = -1; }
    }
    if (mn >= 0) take(mn, mx);
    return best;
  };
  /* Straightness is read as the luminance PEAK of each row, not a bright-run centre:
     grain and halation lift the whole middle band above the bright threshold (the scene's
     centre is unvignetted), so the line merges into one wide run there and its run centre
     is meaningless. The peak IS the line: a real barrel bulge moves the peak tens of px
     between rows; a rectilinear lens keeps it on the same column. */
  const peakAt = (yFrac) => {
    const y = Math.round(lined.H * yFrac);
    let bx = -1, bv = -1;
    for (let x = Math.round(lined.W * 0.14); x <= Math.round(lined.W * 0.36); x++) {
      const i = (y * lined.W + x) * 4;
      const v = lined.full[i] * .299 + lined.full[i + 1] * .587 + lined.full[i + 2] * .114;
      if (v > bv) { bv = v; bx = x; }
    }
    return { x: bx, v: Math.round(bv) };
  };
  engine.process = orig;
  return JSON.stringify({ cam: state.cam.id, cornerL, top: lineAt(0.10), mid: lineAt(0.50), bot: lineAt(0.90),
    peakTop: peakAt(0.10), peakMid: peakAt(0.50), peakBot: peakAt(0.90) });`;

async function shootBody(camId) {
  await send('Page.enable');
  await send('Page.navigate', { url: `${base}/index.html?cam=${camId}` });
  /* V37 methodology fix: a fixed sleep races a cold headless boot — app.js's top-level
     bindings (engine/state/capture) simply do not exist yet when the sleep expires, and the
     SCENE then dies with "engine is not defined". Poll for the boot witness instead. */
  for (let i = 0; i < 40; i++) {
    const up = await evalIn(`typeof state !== 'undefined' && !!state.rollId`).catch(() => false);
    if (up) break;
    await new Promise(r => setTimeout(r, 500));
  }
  await new Promise(r => setTimeout(r, 1200));
  return JSON.parse(await evalIn(`(async () => { try { ${SCENE} } catch (e) { return JSON.stringify({ error: String(e) }); } })()`));
}

const t4 = await shootBody('t4');
const lca = await shootBody('lca');
console.log('t4:', JSON.stringify(t4));
console.log('lca:', JSON.stringify(lca));
const ok = [];
if (t4.error || lca.error) { console.log('FAIL boot', t4.error || lca.error); }
else {
  ok.push(lca.cornerL < t4.cornerL - 5 ? `PASS vignette: LC-A corner ${lca.cornerL} < T4 ${t4.cornerL}` : `FAIL vignette (${lca.cornerL} vs ${t4.cornerL})`);
  /* Softness is measured on the top and bottom rows: the middle band is lifted wholesale
     by grain + halation (no vignette there), so its run width measures the noise, not the
     lens. On the vignetted rows only the line itself is bright — a soft lens spreads its
     bright run wider than a sharp one. The margin is +1, not +2: the spread difference is
     blur-dominated but grain jitters the run edges by ~1px between runs (measured: LC-A
     10/10 vs T4 8/8 consistently, +2 actual separation, so +1 keeps the directional claim
     with a noise floor instead of demanding past what the physics gives). */
  ok.push(lca.top && lca.bot && t4.top && t4.bot &&
    lca.top.spread >= t4.top.spread + 1 && lca.bot.spread >= t4.bot.spread + 1
    ? `PASS softness: LC-A line run ${lca.top.spread}px/${lca.bot.spread}px > T4 ${t4.top.spread}px/${t4.bot.spread}px`
    : `FAIL softness (lca ${lca.top?.spread}/${lca.bot?.spread} vs t4 ${t4.top?.spread}/${t4.bot?.spread})`);
  const pull = (s) => Math.max(Math.abs(s.peakMid.x - s.peakTop.x), Math.abs(s.peakMid.x - s.peakBot.x));
  const pullL = pull(lca);
  const pullT = pull(t4);
  // Bodies ship rectilinear today (distortion 0 for every profile): the plastic fisheye
  // bulge read as warped buildings, so both bodies must keep the line's column straight
  // across rows. A few px of peak tracking jitter from grain is expected; a real bulge
  // pulls the middle row's column tens of px away from the top and bottom rows.
  ok.push(pullL <= 6 && pullT <= 6 ? `PASS rectilinear: LC-A line column drift ${pullL}px, T4 ${pullT}px (no bulge)` : `FAIL rectilinear (${pullL} vs ${pullT})`);
  console.log(ok.join('\n'));
}
ws.close(); proc.kill();
