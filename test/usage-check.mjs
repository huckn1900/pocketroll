/* test/usage-check.mjs — Stage 8: camera usage statistics, local only. Shoots and
   develops a real roll, then asserts usageStats() counts it (exposures, rolls,
   recorded frames, top body, top film), the favorites tally, the live-roll path
   (the roll still in the camera counts from state.frames, not double-counted with
   the archive), and that the gallery note renders in catalog words — and hides
   itself when the archive is empty. Usage: node test/usage-check.mjs <base-url> */
import { spawn } from 'node:child_process';
import { chromeBin, tmpProfile } from './browser.mjs';

const base = process.argv[2];
if (!base) { console.error('usage: node test/usage-check.mjs <base-url>'); process.exit(2); }
const chrome = chromeBin(); // DSH_CHROME overrides the browser executable — see test/browser.mjs
const port = 9333 + Math.floor(Math.random() * 60);
const proc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  `--user-data-dir=${tmpProfile('us', port)}`,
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

await send('Page.enable');
await send('Page.navigate', { url: `${base.replace(/\/+$/, '')}/index.html?cam=trip35&autoshot=1&shots=3&dev=1` });
await new Promise(r => setTimeout(r, 2500));
const probe = await send('Runtime.evaluate', {
  expression: `(async () => {
    const failures = [], stats = {};
    const ok = (cond, msg) => { if (!cond) failures.push(msg); };
    try {
      /* wait for the autoshot roll to finish developing */
      const t0 = Date.now();
      while (state.rolls.length < 1 && Date.now() - t0 < 30000) await new Promise(r => setTimeout(r, 500));
      ok(state.rolls.length === 1, 'expected 1 developed roll, got ' + state.rolls.length);
      /* the developed roll's frames stay on the strip — the count must not take them twice */
      ok(state.developed === true, 'developed flag should be set after develop');
      ok(state.frames.length === 3, 'the strip keeps the developed frames, got ' + state.frames.length);
      const u = usageStats();
      stats.u = u;
      ok(u.exposures === 3, 'exposures should be 3, got ' + u.exposures);
      ok(u.rolls === 1, 'rolls should be 1, got ' + u.rolls);
      ok(u.recorded === 3, 'recorded should be 3, got ' + u.recorded);
      ok(u.topBody && u.topBody.id === 'trip35' && u.topBody.count === 3,
        'topBody should be trip35 x3, got ' + JSON.stringify(u.topBody));
      ok(u.topFilm && u.topFilm.count === 3, 'topFilm should count 3, got ' + JSON.stringify(u.topFilm));
      ok(u.favorites === 0 && u.scans === 0, 'fresh archive should have no favorites/scans');
      /* favorites tally */
      state.rolls[0].frames[0].fav = true;
      ok(usageStats().favorites === 1, 'favorites should count 1 after marking, got ' + usageStats().favorites);
      state.rolls[0].frames[0].fav = false;
      /* an undeveloped roll in the camera counts from the live array (synthetic scene) */
      const savedFrames = state.frames, savedDev = state.developed;
      state.developed = false;
      state.frames = [{ u: 'blob:a', meta: { camId: 'af35m' } }, { u: 'blob:b', meta: { camId: 'af35m' } }];
      const u2 = usageStats();
      ok(u2.exposures === 5 && u2.recorded === 5, 'undeveloped roll frames must count: ' + u2.exposures + '/' + u2.recorded);
      ok(u2.topBody.id === 'trip35' && u2.topBody.count === 3, 'topBody must stay trip35 (3 vs 2): ' + JSON.stringify(u2.topBody));
      state.frames = savedFrames; state.developed = savedDev;
      /* the gallery note renders and names the body in catalog words */
      renderUsage();
      const el = document.getElementById('usageNote');
      ok(el.style.display === '', 'usage note should be visible with data');
      ok(el.textContent.includes('ON THIS DEVICE'), 'usage note missing header: ' + el.textContent);
      ok(el.textContent.includes('3 exposures'), 'usage note missing exposure count: ' + el.textContent);
      ok(el.textContent.includes('Olympus Trip 35'), 'usage note must name the body from the catalog, got: ' + el.textContent);
      ok(el.textContent.includes('nothing is tracked'), 'usage note must state it is local');
      stats.note = el.textContent;
      /* an empty archive hides the note — an empty shelf says nothing */
      const keepRolls = state.rolls, keepFrames = state.frames;
      state.rolls = []; state.frames = [];
      renderUsage();
      ok(el.style.display === 'none' && !el.textContent, 'empty archive must hide the usage note');
      state.rolls = keepRolls; state.frames = keepFrames;
      return JSON.stringify({ failures, stats });
    } catch (e) { return JSON.stringify({ failures: ['THREW: ' + e.message] }); }
  })()`,
  returnByValue: true,
  awaitPromise: true,
});
const raw = val(probe);
const out = JSON.parse(raw ?? JSON.stringify({ failures: ['no result: ' + JSON.stringify(probe).slice(0, 600)] }));
console.log(JSON.stringify(out, null, 1));
ws.close(); proc.kill();
setTimeout(() => process.exit(out.failures.length ? 1 : 0), 300);
