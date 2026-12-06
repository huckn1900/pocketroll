/* test/shutter-merge-check.mjs — Stage 5 merge: the app's shutter now speaks with
   the body in hand's own voice. Boots index.html with a real autoshot, asserts the
   shared module is loaded in the app context, the mapping still speaks the catalog's
   words, shutterSound() runs, the app source wires state.cam.shutter_character into
   renderShutter (and the old generic click is gone), the deploy surface carries the
   module, and a real capture still works end to end.
   Usage: node test/shutter-merge-check.mjs <full-url-of-index-html> */
import { spawn } from 'node:child_process';
import { chromeBin, tmpProfile } from './browser.mjs';

const url = process.argv[2];
if (!url) { console.error('usage: node test/shutter-merge-check.mjs <full-url-of-index-html>'); process.exit(2); }
const chrome = chromeBin(); // DSH_CHROME overrides the browser executable — see test/browser.mjs
const port = 9333 + Math.floor(Math.random() * 60);
const proc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  `--user-data-dir=${tmpProfile('sm', port)}`,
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
const val = (r) => (r.result && r.result.result && r.result.result.value) ?? r.result?.value;

const sep = url.includes('?') ? '&' : '?';
await send('Page.enable');
await send('Page.navigate', { url: url + sep + 'autoshot=1&shots=2' });
await new Promise(r => setTimeout(r, 2500));
const probe = await send('Runtime.evaluate', {
  expression: `(async () => {
    const failures = [], stats = {};
    const ok = (cond, msg) => { if (!cond) failures.push(msg); };
    try {
      /* 1. the shared module is loaded in the app context */
      ok(typeof shutterVoice === 'function', 'shutterVoice missing from app context — camera/shutter-voice.js not loaded');
      ok(typeof renderShutter === 'function', 'renderShutter missing from app context');
      /* 2. the mapping still speaks the catalog's words (pure, deterministic) */
      ok(shutterVoice('famously silent electronic leaf').gain === 0.05, 'silent mapping drifted');
      ok(shutterVoice('audible mechanical mirror slap').gain === 0.34, 'audible mapping drifted');
      ok(shutterVoice('').gain === 0.3, 'unknown character must fall back to the generic click defaults');
      /* 3. shutterSound runs in the app (headless AudioContext included) */
      try { shutterSound(); stats.shutterSound = 'ran'; } catch (e) { failures.push('shutterSound threw: ' + e.message); }
      /* 4. the app source wires the body's character into the module */
      const appSrc = await (await fetch('app.js?cb=' + Date.now())).text();
      ok(appSrc.includes('shutter_character'), 'app.js no longer reads shutter_character');
      ok(appSrc.includes('renderShutter(ac'), 'app.js no longer calls renderShutter');
      ok(!appSrc.includes('[0, 0.3, 1400]'), 'the old generic click is still inside shutterSound');
      /* 5. the deploy surface carries the module */
      const swSrc = await (await fetch('sw.js?cb=' + Date.now())).text();
      ok(swSrc.includes("'camera/shutter-voice.js'"), 'sw.js SHELL missing camera/shutter-voice.js');
      const idx = await (await fetch('index.html?cb=' + Date.now())).text();
      ok(idx.includes('camera/shutter-voice.js'), 'index.html missing the module script tag');
      /* 6. a real capture still works end to end with the new shutter path —
         the frame's url settles only once its jpeg has encoded */
      const t0 = Date.now();
      while ((state.frames.length < 2 || !state.frames.every(f => f.url)) && Date.now() - t0 < 20000) await new Promise(r => setTimeout(r, 300));
      stats.frames = state.frames.length;
      ok(state.frames.length >= 2, 'autoshot produced only ' + state.frames.length + ' frames');
      ok(state.frames.every(f => f.url), 'a frame lost its image — urls never settled');
      return JSON.stringify({ failures, stats });
    } catch (e) { return JSON.stringify({ failures: ['THREW: ' + e.message] }); }
  })()`,
  returnByValue: true,
  awaitPromise: true,
});
const out = JSON.parse(val(probe) ?? '{"failures":["no result"]}');
console.log(JSON.stringify(out, null, 1));
ws.close(); proc.kill();
setTimeout(() => process.exit(out.failures.length ? 1 : 0), 300);
