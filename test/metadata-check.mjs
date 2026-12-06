/* test/metadata-check.mjs — Stage 6: JSON sidecars tell the truth and nothing else.
   Shoots + develops a real roll, then asserts: the sidecar schema is exactly the fixed
   key set (no invented sensor field can sneak in), values match what the shutter
   recorded and what the catalogs say, the honesty note is present, file names match
   the download naming, and the viewer's METADATA button is wired in both the roll
   and the frame view. Usage: node test/metadata-check.mjs <base-url> */
import { spawn } from 'node:child_process';
import { chromeBin, tmpProfile } from './browser.mjs';

const base = process.argv[2];
const chrome = chromeBin(); // DSH_CHROME overrides the browser executable — see test/browser.mjs
const port = 9333 + Math.floor(Math.random() * 60);
const proc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  `--user-data-dir=${tmpProfile('mc', port)}`,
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
const evalIn = async (expr, timeout = 30000) => {
  const p = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout });
  return (p.result && p.result.result && p.result.result.value) ?? p.result?.value;
};

await send('Page.enable');

// shoot a short roll and develop it, then inspect the exports the archive can make
await send('Page.navigate', { url: `${base}/index.html?cam=trip35&autoshot=1&shots=3&dev=1` });
await new Promise(r => setTimeout(r, 11500)); // autoshots @900ms, dev @2600ms, develop ~7s + archive

const out = JSON.parse(await evalIn(`(async () => { try {
  const failures = [];
  const ok = (c, m) => { if (!c) failures.push(m); };
  const r = state.rolls[0];
  ok(!!r && r.frames.length === 3, 'expected a developed 3-frame roll on the shelf');
  if (!r) return JSON.stringify({ failures: ['NO ROLL ARCHIVED'], sample: null });

  const md = rollMetadata(r);
  const keys = (o) => Object.keys(o).sort().join(',');
  ok(keys(md) === 'frames,journal,roll,simulation', 'rollMetadata top-level keys: ' + keys(md));
  ok(/not sensor data/.test(md.simulation || ''), 'honesty note missing at roll level');
  ok(keys(md.roll) === 'camera,developed_utc,film,format,id,iso,loaded_utc,notes,status', 'roll block keys: ' + keys(md.roll));
  ok(md.roll.id === r.id && md.roll.film === r.film && md.roll.camera === r.cam, 'roll block does not match the record');
  ok(md.frames.length === r.frames.length, 'sidecar count != frame count');

  const camCat = state.cameras.find(c => c.id === r.frames[0].meta?.camId);
  const filmCat = state.films.find(f => f.id === r.frames[0].meta?.filmId);
  const EXP_SIDE = 'camera,exposed_utc,exposure,file,film,frame,of_frames,roll_id,simulation';
  const EXP_EXPO = 'ae_lock,ev_comp_stops,flash,focus,focus_dist,focus_simulated,iso_in_use,meter_ev';
  for (let i = 0; i < r.frames.length; i++){
    const sc = md.frames[i]; const m = r.frames[i].meta || {};
    const at = 'frame ' + (i + 1);
    ok(keys(sc) === EXP_SIDE, at + ' sidecar keys: ' + keys(sc));
    ok(keys(sc.exposure) === EXP_EXPO, at + ' exposure keys: ' + keys(sc.exposure));
    ok(sc.file === 'roll_' + r.id + '_' + (i + 1) + '.jpg', at + ' file name: ' + sc.file);
    ok(sc.frame === i + 1 && sc.of_frames === r.frames.length && sc.roll_id === r.id, at + ' numbering');
    ok(sc.exposed_utc === new Date(m.ts).toISOString(), at + ' exposed_utc vs meta.ts');
    ok(sc.camera && sc.camera.id === m.camId && sc.camera.name === (camCat ? camCat.brand + ' ' + camCat.model : null), at + ' camera identity');
    ok(sc.film && sc.film.id === m.filmId && sc.film.iso === m.iso, at + ' film identity vs record iso');
    ok(sc.exposure.ev_comp_stops === m.ev, at + ' ev comp');
    ok(sc.exposure.flash === (m.flash || 'off'), at + ' flash');
    ok(sc.exposure.focus_simulated === !!m.sim, at + ' focus_simulated flag');
    ok(sc.exposure.ae_lock === !!m.aeLock, at + ' ae_lock flag');
    ok(sc.exposure.meter_ev === (Number.isFinite(m.meterEv) ? m.meterEv : null), at + ' meter_ev');
    ok(sc.exposure.focus_dist === (m.focusDist ?? null), at + ' focus_dist');
    ok(/not sensor data/.test(sc.simulation || ''), at + ' honesty note missing in sidecar');
  }
  /* fabrication guard: nowhere in the export may a sensor-ish key appear —
     the sidecar set is fixed, so anything beyond it is invented data */
  const banned = /gps|serial|sensor|imei|owner|mac|lens_code/i;
  (function walk(o, path){
    if (!o || typeof o !== 'object') return;
    for (const k of Object.keys(o)){
      ok(!banned.test(k), 'banned key at ' + path + '.' + k);
      walk(o[k], path + '.' + k);
    }
  })(md, 'md');
  ok(JSON.stringify(JSON.parse(JSON.stringify(md))) === JSON.stringify(md), 'rollMetadata does not survive a JSON round-trip');

  /* UI wiring: the METADATA button lives in the roll viewer and the frame viewer */
  ok(typeof downloadFile === 'function' && typeof frameSidecar === 'function' && typeof metadataBytes === 'function', 'export helpers missing');
  openRoll(r);
  const mb1 = document.getElementById('metaBtn');
  ok(mb1 && mb1.style.display !== 'none' && typeof mb1.onclick === 'function', 'roll view: METADATA button not wired');
  openFrame(r, 0);
  const mb2 = document.getElementById('metaBtn');
  ok(mb2 && mb2.style.display !== 'none' && typeof mb2.onclick === 'function', 'frame view: METADATA button not wired');

  return JSON.stringify({ failures, sample: md.frames[0] });
} catch (e) { return JSON.stringify({ failures: ['THREW: ' + (e && e.message || e)], sample: null }); } })()`));

console.log('sample sidecar:', JSON.stringify(out.sample, null, 1));
if (out.failures.length) console.log(out.failures.map(f => 'FAIL ' + f).join('\n'));
else console.log('METADATA OK — sidecars tell the truth and nothing else (sample: ' + out.sample.file + ')');
ws.close(); proc.kill();
setTimeout(() => process.exit(out.failures.length ? 1 : 0), 300);
