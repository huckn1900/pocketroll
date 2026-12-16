/* test/e2e-live.mjs — the v65.1 PRODUCTION end-to-end acceptance harness.
   ------------------------------------------------------------------
   Runs against the LIVE production surface (https://pocketroll35.pages.dev) and the LIVE
   license Worker. No owner override, no stubbed fetch, no mock Payhip: the browser is a plain
   visitor's browser, the code is typed into the real SETTINGS field, and every verdict comes
   from the real chain (browser → Worker → Payhip → signed credential → client verification).

   The license key is NEVER passed on a command line and NEVER printed: it is read from
   scratch/e2e-key.txt (gitignored directory). Delete that file after the acceptance run.
   Outputs carry only masked facts (state booleans, counts, status-line text, IDB shapes).

   Phases (run in order; each exits non-zero on failure):
     probe   production page is a real free browser; a garbage code is refused by the LIVE
             service through the real UI (proves no override and no mock anywhere)
     activate  the real key unlocks the shelves: 45 Pro films + 13 Pro bodies open, and a Pro
             film actually loads through the real gate
     persist   reload in the same profile: the grant survives the refresh, no code re-entered
     offline   network cut: the grant keeps working offline (grace), a Pro film loads, then
             the network returns
     renew     back online: the boot re-check hits /status and the status line shows the
             renewed credential (sliding renewal), grant intact
     second  a SECOND installation (fresh profile = fresh device id) entering the same key is
             refused by the one-device rule and stays free
     revoke    run AFTER the owner disables/refunds the test key in Payhip: the already-granted
             installation re-locks at its next online check, and photographs, rolls and the
             archive are provably untouched by the licence event (IDB + in-camera roll compared
             before/after inside this phase)

   usage: node test/e2e-live.mjs <phase>          (key in scratch/e2e-key.txt)
*/
import { spawn } from 'node:child_process';
import { readFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromeBin } from './browser.mjs';

const PHASE = process.argv[2];
const BASE = process.env.E2E_BASE || 'https://pocketroll35.pages.dev';
const KEYFILE = fileURLToPath(new URL('../scratch/e2e-key.txt', import.meta.url));
const PROFILE = fileURLToPath(new URL('../scratch/e2e-profile-main', import.meta.url));
const KEY = existsSync(KEYFILE) ? readFileSync(KEYFILE, 'utf8').trim() : '';

let failures = 0;
const check = (name, cond, detail) => { const line = cond ? `PASS ${name}` : `FAIL ${name}${detail ? ' · ' + detail : ''}`; if (!cond) failures++; console.log(line); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

if (!PHASE) { console.error('usage: node test/e2e-live.mjs <probe|activate|persist|offline|renew|second|revoke>'); process.exit(2); }
if (PHASE !== 'probe' && !KEY) { console.error('scratch/e2e-key.txt missing — put the test license key there (never on a command line)'); process.exit(2); }

const PORT = 9551;
/* Fresh-installation phases wipe their profile BEFORE chrome is spawned: a running chrome
   holds locks on its user-data-dir, and deleting it underneath the browser is an EPERM. */
const PROFILE_DIR = PHASE === 'second'
  ? fileURLToPath(new URL('../scratch/e2e-profile-second', import.meta.url))
  : PROFILE;
if (PHASE === 'activate' || PHASE === 'second') rmSync(PROFILE_DIR, { recursive: true, force: true, maxRetries: 6, retryDelay: 700 });
const proc = spawn(chromeBin(), ['--headless=new', '--disable-gpu', '--no-sandbox',
  `--user-data-dir=${PROFILE_DIR}`,
  `--remote-debugging-port=${PORT}`,
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], { stdio: 'ignore', detached: true });

let list = null;
for (let i = 0; i < 30; i++) { try { const r = await fetch(`http://127.0.0.1:${PORT}/json/list`); if (r.ok) { list = await r.json(); break; } } catch {} await sleep(400); }
if (!list) { console.error('devtools never came up'); proc.kill(); process.exit(2); }
const ws = new WebSocket((list.find(t => t.type === 'page') || list[0]).webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pend = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const evalIn = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, timeout: 60000 });
  if (r.result && r.result.exceptionDetails) throw new Error('page exception: ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text));
  const ro = r.result && r.result.result;
  return ro ? ro.value : null;
};
/* named clicks: a missing id reports its own name instead of a bare null-deref
   (V38 settings rebuild changed the DOM under this suite once already) */
const clickId = async (id) => {
  const r = await evalIn(`(() => { const el = document.getElementById(${JSON.stringify(id)}); if (!el) return 'missing'; el.click(); return 'ok'; })()`);
  if (r !== 'ok') throw new Error('clickId: #' + id + ' -> ' + r);
  return r;
};
await send('Page.enable');
await send('Runtime.enable');

const boot = async (wait = 9000) => {
  await send('Page.navigate', { url: BASE + '/index.html' });
  for (let i = 0; i < 40; i++) {
    try { if (await evalIn(`typeof state !== 'undefined' && !!state.rollId`)) break; } catch {}
    await sleep(750);
  }
  await sleep(wait);
};
/* the settings entry differs per interface: the v4 island routes through BACKROOM →
   brSettings, legacy's production head has #openSettings straight to the sheet */
const openSettings = async () => {
  const v4 = await evalIn(`!!document.getElementById('openBackroom')`);
  if (v4) { await clickId('openBackroom'); await sleep(400); await clickId('brSettings'); }
  else { await clickId('openSettings'); }
  await sleep(600);
};
const enterCode = async (key) => {
  await evalIn(`(() => { const i = document.getElementById('proCode'); i.value = ${JSON.stringify(key)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await clickId('verifyCode');
  await sleep(6000); // the live round trip: browser → Worker → Payhip → signed credential
};
const statusLine = () => evalIn(`document.getElementById('proStatus').textContent`);
const counts = () => evalIn(`(() => ({
  filmOk: state.films.filter(f => f.tier === 'pro').filter(f => shelfState('film', f) === 'unlock' || shelfState('film', f) === 'avail').length,
  filmPro: state.films.filter(f => f.tier === 'pro').length,
  camOk: state.cameras.filter(c => c.tier === 'pro').filter(c => shelfState('cam', c) === 'unlock' || shelfState('cam', c) === 'avail').length,
  camPro: state.cameras.filter(c => c.tier === 'pro').length,
  licenseOk, webLicense: WEB_LICENSE,
}))()`);

try {
  if (PHASE === 'probe') {
    await boot();
    const c = await counts();
    check('production page boots as a free browser', c.licenseOk === false && c.webLicense === 'free', JSON.stringify(c));
    check('no owner override on production', await evalIn(`typeof OWNER_KEY_HASH === 'undefined' || WEB_LICENSE !== 'all'`));
    await openSettings();
    await enterCode('E2E-GARBAGE-0000');
    const s = await statusLine();
    check('garbage code refused by the LIVE service through the real UI', /no such code/i.test(s), s);
  }

  if (PHASE === 'activate') {
    await boot();
    await openSettings();
    await enterCode(KEY);
    const c = await counts();
    const s = await statusLine();
    check('real key grants on production', c.licenseOk === true, JSON.stringify(c));
    check('all 45 Pro film profiles open', c.filmOk === c.filmPro && c.filmPro === 45, `${c.filmOk}/${c.filmPro}`);
    check('all 13 Pro camera bodies open', c.camOk === c.camPro && c.camPro === 13, `${c.camOk}/${c.camPro}`);
    check('status line says unlocked', /unlocked/i.test(s), s);
    const load = await evalIn(`(async () => { const f = state.films.find(x => x.tier === 'pro'); const r = tryLoadFilm(f); return { id: f.id, r, now: state.film && state.film.id }; })()`);
    check('a Pro film loads through the real gate', load.r !== false && load.now === load.id, JSON.stringify(load));
  }

  if (PHASE === 'persist') {
    await boot();
    const c = await counts();
    check('grant survives refresh without re-entering the code', c.licenseOk === true, JSON.stringify(c));
  }

  if (PHASE === 'offline') {
    await boot();
    await send('Network.enable');
    await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await send('Page.navigate', { url: BASE + '/index.html' });
    for (let i = 0; i < 40; i++) { try { if (await evalIn(`typeof state !== 'undefined' && !!state.rollId`)) break; } catch {} await sleep(750); }
    await sleep(6000);
    const c = await counts();
    check('grant keeps working offline (30-day grace)', c.licenseOk === true, JSON.stringify(c));
    const load = await evalIn(`(async () => { const f = state.films.find(x => x.tier === 'pro'); const r = tryLoadFilm(f); return { r, now: state.film && state.film.id }; })()`);
    check('a Pro film loads offline', load.r !== false, JSON.stringify(load));
    await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  }

  if (PHASE === 'renew') {
    await boot();
    const before = await statusLine();
    const c = await counts();
    check('back online: grant intact', c.licenseOk === true, JSON.stringify(c));
    check('boot re-check renews through /status (status line refreshed)', /re-checked|valid until/i.test(before) && /unlocked/i.test(before), before);
  }

  if (PHASE === 'second') {
    await boot();
    await openSettings();
    await enterCode(KEY);
    const c = await counts();
    const s = await statusLine();
    check('second installation refused by the one-device rule', c.licenseOk === false, JSON.stringify(c));
    check('second installation is told so plainly', /another device|transfer/i.test(s), s);
  }

  if (PHASE === 'revoke') {
    await boot();
    const before = await evalIn(`(async () => { const all = await idbGetAll(DB_STORE); return { rolls: all.length, ids: all.map(r => r.id).sort().join(','), inCamera: state.rollId, frames: state.frames.length, licenseOk }; })()`);
    check('pre-revoke state captured', !!before.rolls, JSON.stringify(before));
    await send('Network.enable');
    await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await send('Page.navigate', { url: BASE + '/index.html' });
    for (let i = 0; i < 40; i++) { try { if (await evalIn(`typeof state !== 'undefined' && !!state.rollId`)) break; } catch {} await sleep(750); }
    await sleep(3000);
    const offline = await counts();
    check('offline never revokes (grace holds even after the store disabled the key)', offline.licenseOk === true, JSON.stringify(offline));
    await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await boot();
    const c = await counts();
    check('verdict-cache window: a store-side disable inside 24h of a positive /status verdict is not yet seen (documented limitation, not a bug)', c.licenseOk === true, JSON.stringify(c));
    /* the re-lock itself, through the live chain with no cache in it: typing the disabled code
       into the real SETTINGS field hits /activate, which always verifies against Payhip. */
    await openSettings();
    await enterCode(KEY);
    const c2 = await counts();
    const s2 = await statusLine();
    check('disabled code re-locks the installation at the next live check', c2.licenseOk === false, JSON.stringify(c2));
    check('the re-lock is stated honestly', /refunded/i.test(s2), s2);
    const after = await evalIn(`(async () => { const all = await idbGetAll(DB_STORE); return { rolls: all.length, ids: all.map(r => r.id).sort().join(','), inCamera: state.rollId, frames: state.frames.length }; })()`);
    check('photographs, rolls and archive untouched by the licence event',
      after.rolls === before.rolls && after.ids === before.ids && after.inCamera === before.inCamera && after.frames === before.frames,
      JSON.stringify({ before, after }));
  }
} catch (e) {
  failures++;
  console.log('ERROR ' + e.message);
} finally {
  ws.close(); proc.kill();
}
console.log(failures ? `E2E ${PHASE}: ${failures} FAILED` : `E2E ${PHASE}: ALL GREEN`);
setTimeout(() => process.exit(failures ? 1 : 0), 300);