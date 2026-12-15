/* test/iface-switch-check.mjs — cross-interface state safety (§18 of the release brief).
   Boots the app on a seeded profile origin, then drives all 12 directed interface pairs
   (legacy/day/night/retro) through the real Settings selector path, asserting after every
   switch: the roll identity and frame count survive, EV survives when it was set, no second
   camera stream exists, exactly one shutter binding is live (one exposure per press), no
   stale modal root, and the persisted preference restores after a reload.
   usage: node test/iface-switch-check.mjs <baseUrl>   (baseUrl must match the seed origin) */
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const base = process.argv[2];
if (!base) { console.error('usage: node test/iface-switch-check.mjs <baseUrl>'); process.exit(2); }
const PORT = 9473;
const prof = path.join(os.tmpdir(), 'iface-switch-' + Date.now());
fs.rmSync(prof, { recursive: true, force: true });
fs.mkdirSync(prof, { recursive: true });
const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const p = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  '--user-data-dir=' + prof, '--remote-debugging-port=' + PORT], { stdio: 'ignore', detached: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let list = null;
for (let i = 0; i < 30; i++) {
  try { const r = await fetch(`http://127.0.0.1:${PORT}/json/list`); if (r.ok) { list = await r.json(); break; } } catch {}
  await sleep(400);
}
if (!list) { console.log('devtools never came up'); p.kill('SIGKILL'); process.exit(1); }
const t = list.find(x => x.type === 'page') || list[0];
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pend = new Map(); const excs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; } if (m.method === 'Runtime.exceptionThrown') excs.push(((m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description) || m.params.exceptionDetails.text || '').slice(0, 160)); };
const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async ex => {
  const r = await send('Runtime.evaluate', { expression: ex, returnByValue: true, awaitPromise: true, timeout: 60000 });
  if (r.result && r.result.exceptionDetails) throw new Error('page exception: ' + ((r.result.exceptionDetails.exception && r.result.exceptionDetails.exception.description) || r.result.exceptionDetails.text));
  const ro = r.result && r.result.result; return ro ? ro.value : null;
};
await send('Page.enable');
await send('Runtime.enable');
let failures = 0;
const check = (cond, pass, fail) => { const line = cond ? `PASS ${pass}` : `FAIL ${fail}`; if (!cond) failures++; console.log(line); };

try {
  await send('Page.navigate', { url: base + '/index.html?cam=trip35&film=gold200' });
  let booted = false;
  for (let i = 0; i < 40; i++) { const b = await ev(`typeof state !== 'undefined' && !!state.film`); if (b === true) { booted = true; break; } await sleep(750); }
  check(booted, 'app boots on the test origin', 'app never booted');
  if (!booted) throw new Error('boot failed');
  await sleep(1500);

  /* instrument: count capture calls and camera streams from the core, not from a UI */
  await ev(`(() => { window.__shots = 0; window.__streams = 0;
    const oc = window.capture; window.capture = function (...a) { window.__shots++; return oc.apply(this, a); };
    const og = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = function (...a) { window.__streams++; return og(...a); };
    return true; })()`);

  const IFACES = ['legacy', 'day', 'night', 'retro'];
  const pairs = [];
  for (const a of IFACES) for (const b of IFACES) if (a !== b) pairs.push([a, b]);

  /* seed state: an EV offset checked on the EV-capable body, then the exposures on a FREE
     body: on a locked origin a roll shot through Pro gear stays on record by design (§14),
     so the roll this suite reloads must belong to gear a locked origin may load. */
  await ev(`(async () => {
    state.cam = state.cameras.find(c => c.id === 'contaxt2') || state.cam;
    if (typeof renderCamControls === 'function') renderCamControls();
    state.ev = 1; if (typeof applyEV === 'function') applyEV(1);
    state.cam = state.cameras.find(c => c.id === 'trip35') || state.cam;
    if (typeof renderCamControls === 'function') renderCamControls();
    for (let i = 0; i < 2; i++) { if (typeof shoot === 'function') shoot({ noLeak: true }); else if (typeof capture === 'function') capture({ noLeak: true }); }
    await new Promise(r => setTimeout(r, 600));
    return { roll: state.rollId, frames: state.frames.length, ev: state.ev };
  })()`);
  const before = await ev(`({ roll: state.rollId, frames: state.frames.length, ev: state.ev, film: state.film && state.film.id, cam: state.cam && state.cam.id })`);
  check(before.frames >= 1, `seeded exposures present (${before.frames})`, 'could not seed exposures');

  for (const [a, b] of pairs) {
    const r = await ev(`(async () => {
      applyTheme('${a}', false);
      await new Promise(r2 => setTimeout(r2, 250));
      const pre = { shots: window.__shots, streams: window.__streams, frames: state.frames.length, ev: state.ev,
                    roll: state.rollId, film: state.film && state.film.id, cam: state.cam && state.cam.id };
      document.querySelector('#segTheme .segopt[data-th="${b}"]').click();
      await new Promise(r2 => setTimeout(r2, 350));
      const post = { theme: document.documentElement.getAttribute('data-theme'), iface: document.documentElement.getAttribute('data-interface'),
                   frames: state.frames.length, ev: state.ev, roll: state.rollId, film: state.film && state.film.id, cam: state.cam && state.cam.id,
                   shotsDelta: window.__shots - pre.shots, streamsDelta: window.__streams - pre.streams,
                   v4hidden: document.getElementById('v4col').hidden,
                   legacyHidden: (document.getElementById('ifaceLegacy') || { hidden: true }).hidden,
                   openModals: [...document.querySelectorAll('.modal.open, .sheet.open')].length };
      /* one press on the live root must add exactly one frame */
      const sel = '${b}' === 'legacy' ? '#ifaceLegacy #lgShutter' : '#shutter';
      const btn = document.querySelector(sel);
      const preFrames = state.frames.length;
      if (btn) btn.click();
      await new Promise(r2 => setTimeout(r2, 700));
      return { ...post, preFrames, framesAfter: state.frames.length,
               modalsAfter: [...document.querySelectorAll('.modal.open, .sheet.open')].length };
    })()`);
    const ok = r.theme === b && r.iface === b && r.frames === r.preFrames && r.ev === before.ev &&
      r.roll === before.roll && r.film === before.film && r.cam === before.cam &&
      r.shotsDelta === 0 && r.streamsDelta === 0 &&
      r.v4hidden === (b === 'legacy') && r.legacyHidden === (b !== 'legacy') &&
      r.framesAfter === r.preFrames + 1 && r.modalsAfter === r.openModals;
    check(ok, `${a} → ${b}: state kept, one shutter press = +1 frame, one stream owner`,
      `${a} → ${b}: ${JSON.stringify(r)}`);
  }

  /* persistence + reload restore */
  await ev(`(() => { applyTheme('retro', true); return true; })()`);
  await send('Page.navigate', { url: base + '/index.html' });
  booted = false;
  /* restore is async by design: give the chamber restore time to land before reading state */
  for (let i = 0; i < 20; i++) { const b = await ev(`typeof state !== 'undefined' && !!(state.chamber || state.frames.length)`); if (b === true) { booted = true; break; } await sleep(750); }
  const after = await ev(`(async () => { let idbN = -1, idbF = -1; try { const rolls = await idbGetAll('rolls'); idbN = rolls.length; idbF = rolls.map(r => (r.frames || []).length).join(','); } catch (e) { idbN = -2; } return { theme: document.documentElement.getAttribute('data-theme'), roll: state.rollId, frames: state.frames.length, sb: storageBroken, idbRolls: idbN, idbFrames: idbF, chamber: state.chamber ? (state.chamber.frames || []).length : -1 }; })()`);
  check(booted && after.theme === 'retro' && after.roll === before.roll && after.frames >= before.frames + 1,
    `reload restores retro + the same roll (${after.frames} frames)`, `reload restore broken: ${JSON.stringify(after)} excs=${JSON.stringify(excs.slice(-4))}`);
} catch (e) {
  failures++; console.log('FAIL suite exception: ' + (e && e.message || e));
}
console.log(failures === 0 ? 'ALL GREEN — 12 directed interface pairs + reload restore' : failures + ' failures');
p.kill('SIGKILL');
process.exit(failures === 0 ? 0 : 1);