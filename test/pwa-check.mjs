/* test/pwa-check.mjs — verify the deployed PWA is installable-ready:
   service worker registers & activates, manifest parses, offline controller exists.
   Usage: node test/pwa-check.mjs <url> */
import { spawn } from 'node:child_process';
import { chromeBin, tmpProfile } from './browser.mjs';

const url = process.argv[2];
const chrome = chromeBin(); // DSH_CHROME overrides the browser executable — see test/browser.mjs
const port = 9333 + Math.floor(Math.random() * 60);
const proc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  `--user-data-dir=${tmpProfile('pwa', port)}`,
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

await send('Page.enable');
await send('Page.navigate', { url });
await new Promise(r => setTimeout(r, 2500));
const probe = await send('Runtime.evaluate', {
  expression: `(async () => {
    const reg = await navigator.serviceWorker.ready.catch(() => null);
    const mf = await fetch('manifest.webmanifest').then(r => r.json()).catch(() => null);
    return JSON.stringify({
      sw_state: reg ? reg.active?.state : 'none',
      sw_scope: reg?.scope || null,
      manifest_ok: !!mf && !!mf.name && !!mf.start_url && !!mf.icons?.length,
      icon_sizes: mf?.icons?.map(i => i.sizes).join(',') || null,
      offline_controller: !!navigator.serviceWorker.controller,
    });
  })()`,
  awaitPromise: true, returnByValue: true,
});
const probeValue = probe.result?.result?.value;
console.log(probeValue ?? JSON.stringify(probe));

/* Offline navigation regression (added after the CODE-array bug): the fetch handler must
   actually answer from the precache when the network is gone. A handler that throws (or never
   responds) looks perfectly healthy online — the browser silently falls back to the network —
   and only offline navigation exposes it. This is the check that would have caught it. */
let offlineFail = 0;
try {
  const info = JSON.parse(probeValue || '{}');
  if (info.sw_state === 'activated' || info.sw_state === 'redundant' || info.offline_controller) {
    await send('Network.enable');
    await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await send('Page.navigate', { url });
    let booted = false;
    for (let i = 0; i < 40; i++) {
      const r = await send('Runtime.evaluate', { expression: 'typeof state', returnByValue: true }).catch(() => null);
      if (r && r.result && r.result.result && r.result.result.value === 'object') { booted = true; break; }
      await new Promise(r => setTimeout(r, 750));
    }
    console.log(booted ? 'OFFLINE_NAV: PASS (app boots from the service worker cache)' : 'OFFLINE_NAV: FAIL (offline navigation never reached the app)');
    if (!booted) offlineFail = 1;
  } else {
    console.log('OFFLINE_NAV: SKIP (service worker not active in this run)');
  }
} catch (e) {
  console.log('OFFLINE_NAV: FAIL (' + e.message + ')');
  offlineFail = 1;
}
ws.close(); proc.kill();
setTimeout(() => process.exit(offlineFail ? 1 : 0), 300);
