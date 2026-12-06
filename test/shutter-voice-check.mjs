/* test/shutter-voice-check.mjs — Stage 5: every body's shutter voice is its own.
   Loads sounds.html, renders all 18 bodies' voices through an OfflineAudioContext
   in the page, and asserts: distinct sourced shutter_character strings map to
   distinct recipes, the golden mechanism flags per body, the loudness families
   order as the words say in rendered RMS, and the Pentax 6x7's thud really
   extends its voice. Usage: node test/shutter-voice-check.mjs <url-of-sounds-html> */
import { spawn } from 'node:child_process';
import { chromeBin, tmpProfile } from './browser.mjs';

const url = process.argv[2];
const chrome = chromeBin(); // DSH_CHROME overrides the browser executable — see test/browser.mjs
const port = 9333 + Math.floor(Math.random() * 60);
const proc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  `--user-data-dir=${tmpProfile('sv', port)}`,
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
await send('Page.navigate', { url });
await new Promise(r => setTimeout(r, 2000));
const probe = await send('Runtime.evaluate', {
  expression: `(async () => {
    const failures = [], stats = {};
    const ok = (cond, msg) => { if (!cond) failures.push(msg); };
    try {
      const j = await (await fetch('assets/cameras.json')).json();
      const cams = j.cameras;
      ok(cams.length === 18, 'expected 18 bodies, got ' + cams.length);
      /* 1. distinct sourced characters must map to distinct voices */
      const byString = new Map();
      for (const c of cams) byString.set(c.shutter_character, JSON.stringify(Sounds.shutterVoice(c.shutter_character)));
      ok(new Set(byString.values()).size === byString.size,
        byString.size + ' distinct shutter_character strings must produce ' + byString.size + ' distinct voices, got ' + new Set(byString.values()).size);
      /* 2. golden mechanism flags — the mapping docs/architecture.md records */
      const voice = id => Sounds.shutterVoice(cams.find(c => c.id === id).shutter_character);
      const p67 = voice('p67');
      ok(p67.slap === 1 && p67.thud === 1 && p67.curtain === 1, 'Pentax 6x7 must have mirror slap + thud + curtain, got ' + JSON.stringify(p67));
      const hx = voice('hexaraf');
      ok(hx.whisper === 1 && hx.gain === 0.05, 'Hexar must be a famously-silent electronic whisper, got ' + JSON.stringify(hx));
      ok(voice('canonetql17').ring === 1, 'Canonet QL17 must ring metallic');
      ok(voice('xa').curtain === 1, 'XA is focal-plane — curtain travel expected');
      ok(voice('gr1v').gain === 0.07 && voice('gr1v').f1 === 1750, 'GR1v silent-snap mapping drifted');
      ok(voice('trip35').gain === 0.05, 'Trip35 near-silent mapping drifted');
      /* 3. render every voice offline — nothing may be accidentally silent */
      const sr = 48000, len = sr; // 1 s
      const rms = {}, end = {};
      for (const c of cams) {
        const oc = new OfflineAudioContext(1, len, sr);
        end[c.id] = Sounds.renderShutter(oc, 0, c.shutter_character);
        const buf = await oc.startRendering();
        const d = buf.getChannelData(0);
        let sum = 0;
        for (let i = 0; i < d.length; i++) sum += d[i] * d[i];
        rms[c.id] = Math.sqrt(sum / d.length);
        ok(rms[c.id] > 0, c.id + ' rendered silence');
      }
      stats.rms = Object.fromEntries(Object.entries(rms).map(([k, v]) => [k, +v.toFixed(5)]));
      stats.end = end;
      /* 4. loudness families must order as the sourced words say */
      const maxOf = ids => Math.max(...ids.map(i => rms[i]));
      const minOf = ids => Math.min(...ids.map(i => rms[i]));
      const silent = ['trip35', 'hexaraf', 'gr1v'], quiet = ['t4', 'contaxt2', 'n35ti'], audible = ['lca', 'rollei35'];
      ok(maxOf(silent) < minOf(quiet), 'silent family louder than quiet family: ' + maxOf(silent) + ' vs ' + minOf(quiet));
      ok(maxOf(quiet) < minOf(audible), 'quiet family louder than audible family: ' + maxOf(quiet) + ' vs ' + minOf(audible));
      /* 5. the 6x7's thud really extends its voice past a leaf compact's */
      ok(end.p67 > end.trip35 * 2, 'Pentax 6x7 voice should outlast Trip35 (thud), got ' + end.p67 + ' vs ' + end.trip35);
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