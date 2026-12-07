/* test/ae-lock-check.mjs — AE lock is a real body feature, not a generic toggle: the Contax T2
   ("AE Lock — freezes exposure via half-press") and the Konica Hexar AF ("AE lock combined with
   AF lock by slightly depressing shutter release") both hold the exposure at a half-press. The
   app's lock must be faithful and gated, so this proves, in a real browser:

     1) the control is offered only by a body whose profile declares `ae_lock` — a body without
        it offers nothing and engaging does nothing (no invented controls)
     2) engaging on a locking body holds the meter (vfSceneLuma returns the frozen reading), the
        housing states that it is held, and the lever shows LOCK
     3) the freeze is real: the instrument reads the held value, and the finder's own numerals
        follow the held reading (a held near-dark reading still asks slower than 1/30)
     4) the frame records that the lock was held and the reading it was held at — the meter's own
        scene EV, never a fabricated sensor value; an unlocked frame claims no lock
     5) releasing clears the housing mark and the lever
     6) a real exposure releases the lock after the frame (the lock served that composition)
     7) changing the body clears the lock — it belongs to the body, like the EV dial

   Usage: node test/ae-lock-check.mjs "<url with ?cam=contaxt2&film=gold200&hud=full>" [out.png]
   Why: the spec allows AE lock only on cameras that really have it, and the meter is display-only
   by design — so the lock is a frozen reading + indicator + metadata, and this is what is measured. */
import { spawn } from 'node:child_process';
import { chromeBin, tmpProfile } from './browser.mjs';
import { writeFileSync } from 'node:fs';
import { entitleInit } from './test-credential.mjs';

const url = process.argv[2];
const out = process.argv[3] || 'test/out-ae-lock.png';
const chrome = chromeBin(); // DSH_CHROME overrides the browser executable — see test/browser.mjs
const port = 9333 + Math.floor(Math.random() * 60);
const proc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  `--user-data-dir=${tmpProfile('ael', port)}`,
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
  const F = [];
  const cam = id => state.cameras.find(c => c.id === id);
  const vis = el => !!el && getComputedStyle(el).display !== 'none';
  const aeCtl = () => document.getElementById('aeCtl');
  const hudAe = () => document.getElementById('hudAeLock');
  const lever = () => document.getElementById('aeLever');
  const shutterText = () => { const n = document.querySelector('#vfOverlay [data-show="shutter"]'); return n ? n.textContent : null; };

  /* 1. the control is offered only by a body whose profile declares ae_lock */
  loadCamera(cam('contaxt2'), { quiet: true }); renderHud();
  if (!vis(aeCtl())) F.push('contaxt2: the AE-L control is not offered on a body that has the lock');
  loadCamera(cam('hexaraf'), { quiet: true }); renderHud();
  if (!vis(aeCtl())) F.push('hexaraf: the AE-L control is not offered on a body that has the lock');
  loadCamera(cam('gr1v'), { quiet: true }); renderHud();
  if (vis(aeCtl())) F.push('gr1v: the AE-L control is offered on a body with no exposure lock');
  toggleAeLock();
  if (state.aeLock) F.push('gr1v: engaging the lock on a body without one changed state');

  /* 2. engaging on a locking body holds the meter and the housing states it */
  loadCamera(cam('contaxt2'), { quiet: true }); renderHud();
  toggleAeLock();
  if (!state.aeLock) F.push('contaxt2: toggleAeLock did not engage');
  if (typeof state.aeLockLuma !== 'number') F.push('contaxt2: no frozen reading was taken');
  if (!vis(hudAe())) F.push('contaxt2: the housing does not state the lock is held');
  if (lever().textContent !== 'LOCK' || !lever().classList.contains('set')) F.push('contaxt2: the lever does not show LOCK');
  if (vfSceneLuma() !== state.aeLockLuma) F.push('contaxt2: the meter does not read the frozen value');

  /* 3. the freeze is real: the instrument reads the held value and the finder's numerals follow it */
  state.aeLockLuma = 0.123456;
  if (vfSceneLuma() !== 0.123456) F.push('contaxt2: the meter drifted off the held reading');
  state.aeLockLuma = 0.01; renderHud();               // a held near-dark reading: slower than 1/30 at f/2.8
  const dark = shutterText();
  if (dark !== 'L.T.') F.push('contaxt2: a held dark reading does not drive the finder (shows ' + dark + ')');
  state.aeLockLuma = 0.55; renderHud();               // a held mid reading comes back into range
  const bright = shutterText();
  if (bright === 'L.T.') F.push('contaxt2: the finder stayed in L.T. after the held reading brightened');

  /* 4. the frame records the lock and the reading it was held at — the meter's own scene EV */
  state.aeLock = true; state.aeLockLuma = 0.5;
  const m2 = exposureMeta(false);
  if (m2.aeLock !== true) F.push('exposureMeta: the frame does not record that the lock was held');
  if (typeof m2.meterEv !== 'number') F.push('exposureMeta: the held reading is not recorded as a number');
  state.aeLock = false; state.aeLockLuma = null;
  if (exposureMeta(false).aeLock) F.push('exposureMeta: an unlocked frame claims a lock');

  /* 5. releasing clears the housing mark and the lever */
  loadCamera(cam('contaxt2'), { quiet: true }); renderHud();
  toggleAeLock(); releaseAeLock();
  if (state.aeLock) F.push('releaseAeLock: the lock is still held');
  if (vis(hudAe())) F.push('releaseAeLock: the housing still states the lock');
  if (lever().textContent !== 'OFF') F.push('releaseAeLock: the lever still shows LOCK');

  /* 6. a real exposure releases the lock after the frame (auto-release) */
  loadCamera(cam('contaxt2'), { quiet: true }); renderHud();
  toggleAeLock();
  const before = state.frames.length;
  capture();
  if (state.frames.length > before) {
    const f = state.frames[state.frames.length - 1];
    if (!f.meta || f.meta.aeLock !== true) F.push('capture: the exposed frame does not record the lock');
    if (typeof f.meta.meterEv !== 'number') F.push('capture: the exposed frame has no held reading');
    if (state.aeLock) F.push('capture: the lock was not released after the exposure');
  } else {
    F.push('capture: no frame was exposed (feedLive=' + feedLive() + ', film=' + !!state.film + ', roll=' + !!state.rollId + ', shotsLeft=' + state.shotsLeft + ')');
  }

  /* 7. changing the body clears the lock — it belongs to the body, like the EV dial */
  loadCamera(cam('contaxt2'), { quiet: true }); renderHud();
  toggleAeLock();
  if (!state.aeLock) F.push('contaxt2: could not engage the lock before the body change');
  loadCamera(cam('hexaraf'), { quiet: true });
  if (state.aeLock) F.push('changing the body did not release the lock');

  return JSON.stringify({ failures: F, feedLive: feedLive(), film: state.film && state.film.id, roll: !!state.rollId });
})()`;

await send('Page.enable');
/* v65: the AE-lock bodies (Contax T2, Hexar AF) are Pro — this suite runs entitled via a
   locally signed test credential (see test-credential.mjs); the gating itself is asserted
   by license-check.mjs. */
const entitleSrc = await entitleInit('ae-lock-check');
if (entitleSrc) await send('Page.addScriptToEvaluateOnNewDocument', { source: entitleSrc });
else console.log('WARNING: scratch/license-key.json not found — running free; AE-lock checks will fail');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url });
await new Promise(r => setTimeout(r, 4200)); // boot + sensor settlement + film threading
const res = await send('Runtime.evaluate', { expression: probe, awaitPromise: true, returnByValue: true, timeout: 40000 });
const val = (res.result && res.result.result && res.result.result.value) ?? res.result?.value;
const parsed = val ? JSON.parse(val) : { failures: ['probe returned no value'] };
console.log(JSON.stringify(parsed, null, parsed.failures.length ? 2 : 0));
await new Promise(r => setTimeout(r, 300));
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
console.log('ae-lock sheet → ' + out);
ws.close(); proc.kill();
setTimeout(() => process.exit(parsed.failures.length ? 1 : 0), 300);