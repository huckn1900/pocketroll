/* test/viewfinder-check.mjs — the viewfinder is a per-body system, so the assertions are derived
   from each profile's own `viewfinder` design rather than from a hardcoded list: what the manual
   says the body shows must be exactly what the screen draws, and nothing more.

     1) design follows the body: dataset.vf equals the profile's design id, every body has its own
     2) marks equal the design: boundary style from the optical construction, the focusing aid the
        body has, the lamps and instruments it really reads out — no invented marks
     3) nothing left over from the old universal finder (.focusbox / .vf-corners / data-focus / #hud)
     4) marks sit on the displayed picture, not on the black bars: overlay rect == contained feed
     5) switching bodies changes the design without moving the layout (stage rect + scroll unchanged)
     6) a display that answers the half-press stays dark until the shutter is pressed
     7) numerals come from the declared meter scale, never from a scale the body does not have
     8) the finder graphics never reach the photograph

   Usage: node test/viewfinder-check.mjs "<url with ?hud=full>" [out.png]
   Why: "authenticity over decoration" is the hard rule of this round — a design drawn from a
   guessed universal template would pass a visual check and fail this one. */
import { spawn } from 'node:child_process';
import { chromeBin, tmpProfile } from './browser.mjs';
import { writeFileSync } from 'node:fs';
import { entitleInit } from './test-credential.mjs';

const url = process.argv[2];
const out = process.argv[3] || 'test/out-viewfinder.png';
const chrome = chromeBin(); // DSH_CHROME overrides the browser executable — see test/browser.mjs
const port = 9333 + Math.floor(Math.random() * 60);
const proc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  `--user-data-dir=${tmpProfile('vfc', port)}`,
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
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) pend.get(m.id)(m); };
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });

const probe = `(async () => {
  const stage = document.getElementById('vfStage');
  const host = document.getElementById('vfOverlay');
  const cv = document.getElementById('viewfinder');
  const failures = [];
  const ids = new Set();
  const marks = [];

  /* what a design must draw, derived from the profile itself */
  const expect = (v) => {
    const need = [];
    if (v.optics === 'screen') need.push('vf-screen', 'vf-fresnel', 'vf-screenedge');
    else if (typeof v.frame === 'number' || (v.frame && typeof v.frame.h === 'number')) need.push(v.optics === 'rf' ? 'vf-lines' : 'vf-frame');
    if (v.closeFrame) need.push('vf-close');
    if ((v.parallax || []).length) need.push('vf-parallax');
    if (v.spotMeter) need.push('vf-spot');
    if (v.ghosts) need.push('vf-ghost', 'vf-ghost');
    if (v.focus === 'patch') need.push('vf-patch');
    if (v.focus === 'afFrame') need.push('vf-af');
    if (v.focus === 'afMarks') need.push('vf-afmarks');
    if (v.focus === 'zone') need.push('vf-zones');
    if (v.focus === 'crosshair') need.push('vf-cross');
    for (const l of v.lamps || []) need.push('vf-lamp');
    if (v.readout?.kind === 'needle') {
      need.push('vf-needle');
      if (v.readout.shows.includes('focus') && v.readout.shows.includes('shutter')) need.push('vf-needle');
    }
    if (v.readout?.kind === 'lcd') need.push('vf-led');
    if (v.meter === 'aperture') need.push('vf-meter');
    return need.sort();
  };

  const sameGate = (a, b) => (a?.gate ? String(a.gate.aspect) : '135') === (b?.gate ? String(b.gate.aspect) : '135');
  let gateStage = null;
  for (const c of state.cameras) {
    if (!loadCamera(c, { quiet: true })) continue;
    const v = c.viewfinder;
    ids.add(stage.dataset.vf);
    if (stage.dataset.vf !== v.id) failures.push(c.id + ': design id is ' + stage.dataset.vf + ', profile says ' + v.id);
    if (stage.dataset.optics !== v.optics) failures.push(c.id + ': optics mismatch');
    const got = [...host.children].map(n => n.className.split(' ')[0]).sort();
    const want = expect(v);
    marks.push({ id: c.id, optics: v.optics, design: stage.dataset.vf, drawn: got.length, declared: want.length });
    if (got.join('|') !== want.join('|')) {
      failures.push(c.id + ': draws [' + got.join(' ') + '] but its design declares [' + want.join(' ') + ']');
    }
    /* instruments and readouts stay behind the tap; boundaries are optics and always visible */
    for (const n of host.querySelectorAll('.vf-needle,.vf-meter,.vf-led')) {
      if (!n.className.includes('full-only')) failures.push(c.id + ': ' + n.className.split(' ')[0] + ' is lit without being asked');
    }
    /* a plain window must not be given a frame to look sophisticated */
    if (v.frame === false && host.querySelector('.vf-frame,.vf-lines,.vf-screenedge')) {
      failures.push(c.id + ': a window that projects no frame is drawing a boundary');
    }
    /* the spot keeps its own shape, and only a projected frame can shift for near focus */
    if (v.focusShape === 'oval' && !host.querySelector('.vf-patch.oval')) failures.push(c.id + ': oval reticle drawn as a rectangle');
    if (v.focusShape !== 'oval' && host.querySelector('.vf-patch.oval')) failures.push(c.id + ': rectangular spot drawn as an oval');
    if (!v.nearShift && host.querySelector('.nearshift')) failures.push(c.id + ': a frame that does not correct for near focus is sliding');
    /* marks line up with the displayed picture, never with the letterbox bars */
    const w = stage.clientWidth, h = stage.clientHeight;
    const aspect = (video.videoWidth || cv.width) / (video.videoHeight || cv.height);
    let pw = w, ph = h;
    if (aspect > w / h) ph = Math.round(w / aspect); else pw = Math.round(h * aspect);
    const dx = parseFloat(host.style.left) - (w - pw) / 2, dy = parseFloat(host.style.top) - (h - ph) / 2;
    const dw = parseFloat(host.style.width) - pw, dh = parseFloat(host.style.height) - ph;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2 || Math.abs(dw) > 2 || Math.abs(dh) > 2) {
      failures.push(c.id + ': marks are off the picture by ' + dx + ',' + dy + ',' + dw + ',' + dh);
    }
    /* switching bodies of the same gate must not move anything */
    const rect = stage.getBoundingClientRect();
    if (gateStage && sameGate(gateStage, c)) {
      if (Math.abs(rect.width - gateStage.rect.width) > 1 || Math.abs(rect.height - gateStage.rect.height) > 1) {
        failures.push(c.id + ': switching the body moved the finder window');
      }
    }
    gateStage = { rect, gate: c.gate };
    if (document.documentElement.scrollHeight > innerHeight + 1) failures.push(c.id + ': the page scrolled while switching');
  }
  if (ids.size !== state.cameras.length) failures.push('only ' + ids.size + ' distinct designs for ' + state.cameras.length + ' bodies');

  /* the old universal interface must be gone */
  for (const sel of ['.focusbox', '.vf-corners', '.vf-brackets', '[data-focus]', '#hud', '#hudReadout']) {
    if (document.querySelector(sel)) failures.push('leftover universal finder markup: ' + sel);
  }

  /* TC-1's numerals answer the half-press: dark until pressed, lit for that moment */
  loadCamera(state.cameras.find(c => c.id === 'tc01'), { quiet: true });
  const led = host.querySelector('.vf-led.onpress');
  if (!led) failures.push('tc01: its half-press display is missing');
  else {
    const dark = Number(getComputedStyle(led).opacity);
    vfConfirm(state.cam);
    await new Promise(r => setTimeout(r, 320));   // the reveal fades in over .18s
    const lit = Number(getComputedStyle(led).opacity);
    if (dark > 0.01) failures.push('tc01: display is lit without a press (opacity ' + dark + ')');
    if (lit < 0.5) failures.push('tc01: half-press does not light the display');
  }

  /* a focus needle rests at infinity with nothing locked, and an EE meter only prints stops
     its own scale has (the Canonet scale skips f/2) */
  loadCamera(state.cameras.find(c => c.id === 'l35af'), { quiet: true });
  for (const n of host.querySelectorAll('.vf-needle')) {
    if (n.style.getPropertyValue('--kind') === 'focus') {
      const p = n.querySelector('.vf-needlepole').style.getPropertyValue('--pos');
      if (p !== '1') failures.push('l35af: focus needle reads ' + p + ' with nothing locked');
    }
  }
  loadCamera(state.cameras.find(c => c.id === 'canonetql17'), { quiet: true });
  renderHud();
  const tick = host.querySelector('.vf-mtick')?.textContent || '';
  const scale = state.cameras.find(c => c.id === 'canonetql17').viewfinder.meterScale;
  const printed = parseFloat(tick.replace('f', ''));
  if (!scale.includes(printed)) failures.push('canonetql17: meter printed ' + tick + ', not on its scale ' + scale.join(','));

  /* the marks the new schema declares are drawn from each body's own evidence, not from a
     universal template: an asymmetric frame, top-edge compensation lines, a spot circle, a
     yellow Canonet spot, AF boxes that turn square, zone ticks that follow the lever */
  const cam = (id) => state.cameras.find(x => x.id === id);
  loadCamera(cam('gr1v'), { quiet: true }); renderHud();
  const hr = host.getBoundingClientRect();
  const gv = cam('gr1v').viewfinder;
  const fr = host.querySelector('.vf-frame').getBoundingClientRect();
  if (Math.abs((fr.left - hr.left) - hr.width * gv.frame.h) > 3) failures.push('gr1v: horizontal inset does not follow the measured coverage');
  if (Math.abs((fr.top - hr.top) - hr.height * gv.frame.v) > 3) failures.push('gr1v: vertical inset does not follow the measured coverage');
  const pxr = host.querySelector('.vf-parallax').getBoundingClientRect();
  if (pxr.top > hr.top + hr.height * 0.25) failures.push('gr1v: top-edge compensation marks are drawn at the bottom');
  if (!host.querySelector('.vf-led.edge')) failures.push('gr1v: the shutter digits are not printed along the edge of the frame');
  vfConfirm(cam('gr1v'));
  await new Promise(r => setTimeout(r, 60));
  if (!host.querySelector('.vf-afmarks.lock')) failures.push('gr1v: the half-press does not confirm the AF boxes');
  const mid = host.querySelector('.vf-afmarks.boxes.sq i:nth-child(2)').getBoundingClientRect();
  if (Math.abs(mid.width - mid.height) > 3) failures.push('gr1v: the locked centre box stays a rectangle: ' + mid.width + 'x' + mid.height);

  loadCamera(cam('tc01'), { quiet: true }); renderHud();
  const sp = host.querySelector('.vf-spot').getBoundingClientRect();
  if (Math.abs(sp.width - sp.height) > 3 || Math.abs(sp.width - hr.width * cam('tc01').viewfinder.spotGeom.w) > 3)
    failures.push('tc01: the spot-meter circle is not the declared round size');

  loadCamera(cam('canonetql17'), { quiet: true }); renderHud();
  if (!host.querySelector('.vf-patch.yellow')) failures.push('canonetql17: the rangefinder spot is not the yellow its finder shows');
  for (const t of host.querySelectorAll('.vf-ticks span')) if (t.textContent === '2') failures.push('canonetql17: printed an f-stop its scale skips');

  /* zone icons answer the detents the lens really has: the near zone lights at 0.8 m and
     infinity at ∞ — an indicator that follows a setting the body does not have is refused */
  loadCamera(cam('lca'), { quiet: true }); renderHud();
  const zn = host.querySelector('.vf-zones');
  if (!zn || zn.children.length !== 4) failures.push('lca: the zone indicator does not carry the four detents the lever has');
  else {
    selectFocus(0);
    if (!zn.children[0].classList.contains('on')) failures.push('lca: the near zone is not lit at its detent');
    selectFocus(3);
    if (!zn.children[3].classList.contains('on') || zn.children[0].classList.contains('on')) failures.push('lca: infinity does not move the indicator');
  }

  /* the LC-A battery lamp answers the half-press at the UPPER-LEFT corner (manual verbatim) */
  const batt = host.querySelector('[data-lamp="battery"]');
  if (!batt) failures.push('lca: the battery lamp the manual describes is missing');
  else {
    const br = batt.getBoundingClientRect();
    if (br.left > hr.left + hr.width * 0.25 || br.top > hr.top + hr.height * 0.25) failures.push('lca: the battery lamp is not at the upper-left corner');
    const restLamp = Number(getComputedStyle(batt).opacity);
    vfConfirm(cam('lca'));
    await new Promise(r => setTimeout(r, 120));
    if (restLamp > 0.3 || Number(getComputedStyle(batt).opacity) < 0.5) failures.push('lca: the half-press does not light the battery lamp');
  }

  /* Exposure warnings read the SCENE, not a tap: a dim field asks slower than 1/30, so the
     Contax display flashes its own L.T. numeral and the Rollei's red under lamp lights.
     A headless browser cannot rasterize a canvas captureStream into the sensor element
     (frames flow but drawImage sees nothing), so the meter is fed scene luminances through
     its own sampler — every number downstream (EV, shutter, thresholds, lamps) is still the
     app's own computation, nothing is hardcoded. */
  let sceneLuma = 0.35;
  vfSceneLuma = () => sceneLuma;
  sceneLuma = 0.01;                                  // near-dark field: slower than 1/30 at f/2.8
  await new Promise(r => setTimeout(r, 500));
  loadCamera(cam('contaxt2'), { quiet: true }); renderHud();
  const sh = host.querySelector('[data-show="shutter"]');
  if (!sh || sh.textContent !== 'L.T.') failures.push('contaxt2: a scene slower than 1/30 shows ' + (sh && sh.textContent) + ' instead of flashing L.T.');
  loadCamera(cam('rollei35'), { quiet: true }); renderHud();
  if (!host.querySelector('[data-lamp="under"]').classList.contains('on')) failures.push('rollei35: a dim scene does not light the under lamp');
  /* a mid-grey scene sits inside the body's own range: exactly the middle lamp of a
     three-LED meter answers, and never two at once */
  sceneLuma = 0.45;
  await new Promise(r => setTimeout(r, 500));
  renderHud();
  if (!host.querySelector('[data-lamp="ok"]').classList.contains('on')) failures.push('rollei35: an in-range scene does not light the middle lamp');
  if (host.querySelector('[data-lamp="under"]').classList.contains('on') || host.querySelector('[data-lamp="over"]').classList.contains('on'))
    failures.push('rollei35: a three-LED meter lit two lamps at once');
  loadCamera(cam('contaxt2'), { quiet: true }); renderHud();
  const shBright = host.querySelector('[data-show="shutter"]');
  if (shBright && shBright.textContent === 'L.T.') failures.push('contaxt2: the display stayed in L.T. after the scene brightened');
  /* The finder graphics never reach the photograph. The synthetic sensor drifts frame to
     frame, so release it first: every canvas frame redraws as empty bars, and hiding the
     marks must not change what gets drawn. */
  try { video.srcObject = null; } catch {}
  await new Promise(r => setTimeout(r, 400));
  const meanOf = () => {
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    let s = 0; for (let i = 0; i < d.length; i += 4) s += (d[i] + d[i + 1] + d[i + 2]) / 3;
    return s / (d.length / 4);
  };
  const withMarks = meanOf();
  host.style.display = 'none';
  await new Promise(r => setTimeout(r, 400));
  const withoutMarks = meanOf();
  host.style.display = '';
  if (Math.abs(withMarks - withoutMarks) > 0.6) {
    failures.push('the photograph changed when the finder marks were hidden: ' + withMarks.toFixed(1) + ' vs ' + withoutMarks.toFixed(1));
  }

  loadCamera(state.cameras.find(c => c.id === 'contaxt2'), { quiet: true });
  return JSON.stringify({ bodies: state.cameras.length, designs: [...ids], marks, failures });
})()`;

await send('Page.enable');
/* v65: every body's viewfinder is asserted, Pro bodies included — the suite runs entitled via
   a locally signed test credential (see test-credential.mjs); the gating itself is asserted
   by license-check.mjs. */
const entitleSrc = await entitleInit('viewfinder-check');
if (entitleSrc) await send('Page.addScriptToEvaluateOnNewDocument', { source: entitleSrc });
else console.log('WARNING: scratch/license-key.json not found — running free; Pro-body viewfinders will fail');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url });
await new Promise(r => setTimeout(r, 3500)); // boot + assets fetch
const res = await send('Runtime.evaluate', { expression: probe, awaitPromise: true, returnByValue: true, timeout: 40000 });
const val = (res.result && res.result.result && res.result.result.value) ?? res.result?.value;
const parsed = val ? JSON.parse(val) : { failures: ['probe returned no value'] };
console.log(JSON.stringify(parsed, null, parsed.failures.length ? 2 : 0));
await new Promise(r => setTimeout(r, 400));
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
console.log('finder sheet → ' + out);
ws.close(); proc.kill();
setTimeout(() => process.exit(parsed.failures.length ? 1 : 0), 300);
