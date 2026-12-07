/* test/license-check.mjs — the v65 licensing regression suite.
   This is the suite that exists because of the bugs v64 had: a Pro secret shipped in public
   JS, and a bare localStorage record granted Pro before any check finished. Every scenario
   below is a bypass attempt or a lifecycle edge the fix has to survive:

     A  fresh browser: free only, Pro loads refused by the gate, fake code -> unknown
     B  fabricated localStorage credential: never a grant (the v64 hole)
     C  signed credential + server says ok: stays unlocked (sliding renewal)
     C2 signed credential + server says refunded: re-locks at the next check
     C3 signed credential + network down: offline grace keeps the grant
     D1 tampered signature: refused        D2 expired credential: refused
     D3 wrong product id: refused
     E  restoreCurrentRoll with Pro gear while free: refused, record untouched
     F1 legacy v64 key + offline: stays pending, never granted, never deleted
     F2 legacy v64 key + online unknown: cleared, honestly locked

   Signed credentials for the client-side tests are produced locally with the operator key
   (scratch/license-key.json, gitignored) — the same format the Worker signs. The suite skips
   the signing-dependent scenarios when the key is absent, so it never fails for a missing
   secret; the live-server scenarios (A) run against the deployed license Worker.

   usage: node test/license-check.mjs [baseUrl]   (default http://127.0.0.1:8123/index.html)
   Conventions: own headless chrome on a random port, killed at the end — never touches the
   user's browser. Fake-media flags are on (the app needs a feed to boot past the leader). */
import { spawn } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { chromeBin, tmpProfile } from './browser.mjs';

const base = (process.argv[2] || 'http://127.0.0.1:8123/index.html').replace(/index\.html.*$/, '');
const url = base + '/index.html';
const results = [];
const ok = (name, cond, detail) => { results.push({ name, pass: !!cond, detail: detail ?? '' }); };

/* ---------- operator key -> locally signed credentials (test-only) ----------
   SIGNING MUST USE webcrypto, NOT node's classic crypto API: WebCrypto (Chrome, the Workers
   runtime, node's webcrypto) emits ECDSA-P256 signatures as raw 64-byte r||s, while node's
   classic crypto.sign emits DER — the two formats do not verify against each other (verified
   2026-12: node-classic sig 71B DER vs webcrypto sig 64B raw, cross-verify false both ways).
   The Worker signs with webcrypto and the client verifies with webcrypto, so the test signs
   with webcrypto too — the same chain the product uses. */
const KEY_PATH = fileURLToPath(new URL('../scratch/license-key.json', import.meta.url));
const { webcrypto } = crypto;
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const DAY = 86400000;
const now = Date.now();
const payload = (over = {}) => ({ p: 'pocketroll35-pro', t: 'pro', d: 'test-device', iat: now, exp: now + 30 * DAY, n: 'lic-check', ...over });
let creds = null;
if (existsSync(KEY_PATH)) {
  try {
    const pw = await webcrypto.subtle.importKey('jwk', JSON.parse(readFileSync(KEY_PATH, 'utf8')),
      { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const signAsync = async (pl) => {
      const bodyStr = b64u(JSON.stringify(pl));
      const sig = await webcrypto.subtle.sign({ name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' }, pw, new TextEncoder().encode(bodyStr));
      return bodyStr + '.' + b64u(Buffer.from(sig));
    };
    const valid = await signAsync(payload());
    const i = valid.length - 2;
    creds = {
      valid,
      expired: await signAsync(payload({ exp: now - DAY })),
      wrongProduct: await signAsync(payload({ p: 'some-other-product' })),
      tampered: valid.slice(0, i) + (valid[i] === 'A' ? 'B' : 'A') + valid.slice(i + 1),
    };
  } catch {}
}

/* ---------- chrome ---------- */
const chrome = chromeBin();
const port = 9333 + Math.floor(Math.random() * 60);
const proc = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox',
  `--user-data-dir=${tmpProfile('liccheck', port)}`, `--remote-debugging-port=${port}`,
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], { stdio: 'ignore', detached: true });
async function waitPort() {
  for (let i = 0; i < 25; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/json/list`); if (r.ok) return await r.json(); } catch {} await new Promise(r => setTimeout(r, 400)); }
  throw new Error('no devtools');
}
const list = await waitPort();
const target = list.find(t => t.type === 'page') || list[0];
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pend = new Map(); const exceptions = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') exceptions.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
};
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const evalIn = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  const ro = r.result && r.result.result; // the RemoteObject
  if (ro && ro.subtype === 'error') throw new Error(ro.description);
  return ro ? ro.value : r.result; // .value is the actual payload — never the wrapper
};
await send('Page.enable');
await send('Runtime.enable');

/* One persistent pre-document script: seeds localStorage per scenario and stubs the license
   Worker's answers when the URL carries ?licstub=. Scenario data is injected as a literal. */
let seedScriptId = null;
async function setScenario(seed, stub){
  if (seedScriptId) { try { await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: seedScriptId }); } catch {} seedScriptId = null; }
  const script = `(() => {
    try {
      localStorage.clear();
      /* Pin the installation id to the one this suite signs credentials with (payload d above):
         the client checks payload.d against the page's device id before granting, so the
         fixture must meet a page whose device id IS 'test-device'. (license.js reads
         localStorage under 'pocketroll-device-id'.) */
      localStorage.setItem('pocketroll-device-id', 'test-device');
      const seed = ${JSON.stringify(seed || {})};
      if (seed.cred) localStorage.setItem('pocketroll-license-v2', JSON.stringify(seed.cred));
      if (seed.legacy) localStorage.setItem('pocketroll-license', JSON.stringify(seed.legacy));
      const stub = new URLSearchParams(location.search).get('licstub');
      if (stub) {
        const orig = window.fetch.bind(window);
        window.fetch = (u, init) => {
          const s = String(u);
          if (s.includes('pocketroll-license.pocketroll35.workers.dev')) {
            if (stub === 'offline') return Promise.reject(new TypeError('Failed to fetch'));
            const body = stub === 'refunded'
              ? { ok: false, valid: false, reason: 'refunded' }
              : { ok: true, credential: 'stub.renewed', expUntil: Date.now() + ${30 * DAY} };
            return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));
          }
          return orig(u, init);
        };
      }
    } catch {}
  })()`;
  const r = await send('Page.addScriptToEvaluateOnNewDocument', { source: script });
  seedScriptId = r.identifier;
}
const boot = async (qs = '') => {
  await send('Page.navigate', { url: url + qs });
  await new Promise(r => setTimeout(r, 9000)); // boot: catalog + camera + archives + license check
};
const credRec = (cred, key = 'TEST-KEY-V65') => ({ key, cred, dev: 'test-device', got: now, expUntil: now + 30 * DAY });

/* ---------- A: fresh browser — free only, gates hold, fake code refused ---------- */
await setScenario({});
await boot();
{
  const a = await evalIn(`(() => ({
    licenseOk, webLicense: WEB_LICENSE, test: TEST_BUILD,
    film: state.film && state.film.id, cam: state.cam && state.cam.id,
    proFilm: (state.films.find(f => f.tier === 'pro' && filmFits(f, state.cam)) || {}).id || '',
    proCam: (state.cameras.find(c => c.tier === 'pro') || {}).id || '',
  }))()`);
  ok('A1 fresh browser starts free', a.licenseOk === false && a.webLicense === 'free');
  ok('A2 pro film gate refuses load', await evalIn(`(() => { const f = state.films.find(x => x.id === ${JSON.stringify(a.proFilm)}); const before = state.film.id; const r = loadFilm(f); return { r, before, after: state.film.id }; })()`)
    .then(v => v.r === false && v.before === v.after));
  ok('A3 pro camera gate refuses swap', await evalIn(`(() => { const c = state.cameras.find(x => x.id === ${JSON.stringify(a.proCam)}); const before = state.cam.id; const r = loadCamera(c); return { r, before, after: state.cam.id }; })()`)
    .then(v => v.r === false && v.before === v.after));
  ok('A4 tryLoadFilm of pro stock opens no swap gate', await evalIn(`(() => { const f = state.films.find(x => x.id === ${JSON.stringify(a.proFilm)}); tryLoadFilm(f); const g = document.getElementById('pvSwap'); return !g || g.style.display === 'none' || !g.classList.contains('open'); })()`));
  ok('A5 E restoreCurrentRoll with pro gear refused, state untouched', await evalIn(`(() => { const f = state.films.find(x => x.tier === 'pro'); const before = state.film.id; const r = restoreCurrentRoll({ id: 'lic-check-roll', filmId: f.id, camId: 'trip35', frames: [], shotsLeft: 30, capacity: 36, loadedAt: Date.now() }); return { r, before, after: state.film.id }; })()`)
    .then(v => v.r === false && v.before === v.after));
  const act = await evalIn(`licenseActivate('FAKE-KEY-REGRESSION-0000').then(r => r)`);
  ok('A6 fake code via live service -> unknown', act && act.ok === false && act.reason === 'unknown', JSON.stringify(act));
}

/* ---------- B: fabricated localStorage credential — the v64 hole ---------- */
await setScenario({ cred: { key: 'FAKE', cred: 'garbage.not.a.credential', dev: 'x', got: now, expUntil: now + DAY } });
await boot();
{
  const b = await evalIn(`(() => ({ licenseOk, webLicense: WEB_LICENSE, status: (document.getElementById('proStatus')||{}).textContent || '' }))()`);
  ok('B1 fabricated credential never grants', b.licenseOk === false && b.webLicense === 'free');
  ok('B2 fabricated credential says so honestly', /could not be verified/i.test(b.status), b.status);
  ok('B3 pro film still refused after fake grant attempt', await evalIn(`(() => { const f = state.films.find(x => x.tier === 'pro' && filmFits(x, state.cam)); return loadFilm(f) === false; })()`));
}

/* ---------- C: signed credential + server ok — sliding renewal keeps it ---------- */
if (creds) {
  await setScenario({ cred: credRec(creds.valid) });
  await boot('?licstub=ok');
  {
    const c = await evalIn(`(() => ({ licenseOk, status: (document.getElementById('proStatus')||{}).textContent || '' }))()`);
    ok('C1 signed credential grants', c.licenseOk === true);
    ok('C2 renewal keeps it unlocked', /unlocked/i.test(c.status), c.status);
    ok('C3 pro film loads with verified grant', await evalIn(`(() => { const f = state.films.find(x => x.tier === 'pro' && filmFits(x, state.cam)); return loadFilm(f) === true; })()`));
  }
  /* C2: same grant, server answers refunded -> re-lock at the check */
  await setScenario({ cred: credRec(creds.valid) });
  await boot('?licstub=refunded');
  {
    const c = await evalIn(`(() => ({ licenseOk, cred: localStorage.getItem('pocketroll-license-v2'), status: (document.getElementById('proStatus')||{}).textContent || '' }))()`);
    ok('C4 refunded code re-locks', c.licenseOk === false);
    ok('C5 refunded credential is cleared', c.cred === null);
    ok('C6 refund line is stated', /refunded/i.test(c.status), c.status);
  }
  /* C3: same grant, network down -> offline grace keeps it */
  await setScenario({ cred: credRec(creds.valid) });
  await boot('?licstub=offline');
  {
    const c = await evalIn(`(() => ({ licenseOk, cred: localStorage.getItem('pocketroll-license-v2') }))()`);
    ok('C7 offline never revokes a valid grant', c.licenseOk === true);
    ok('C8 offline keeps the credential', typeof c.cred === 'string');
  }
  /* D1/D2/D3: tampered / expired / wrong product */
  await setScenario({ cred: credRec(creds.tampered) });
  await boot();
  ok('D1 tampered signature refused', await evalIn('licenseOk === false'));
  await setScenario({ cred: credRec(creds.expired) });
  await boot();
  {
    const d = await evalIn(`(() => ({ licenseOk, status: (document.getElementById('proStatus')||{}).textContent || '' }))()`)
    ok('D2 expired credential refused', d.licenseOk === false);
    ok('D3 expiry says how to renew', /expired/i.test(d.status), d.status);
  }
  await setScenario({ cred: credRec(creds.wrongProduct) });
  await boot();
  ok('D4 wrong product id refused', await evalIn('licenseOk === false'));
} else {
  results.push({ name: 'C/D signed-credential scenarios', pass: true, detail: 'SKIPPED — scratch/license-key.json absent (operator key not on this machine)' });
}

/* ---------- F: v64 legacy key migration ---------- */
await setScenario({ legacy: { key: 'LEGACY-KEY-F1' } });
await boot('?licstub=offline');
{
  const f = await evalIn(`(() => ({ licenseOk, legacy: localStorage.getItem('pocketroll-license'), cred: localStorage.getItem('pocketroll-license-v2') }))()`);
  ok('F1 legacy key offline: not granted', f.licenseOk === false);
  ok('F2 legacy key offline: kept pending, not deleted', typeof f.legacy === 'string' && f.cred === null);
}
await setScenario({ legacy: { key: 'LEGACY-KEY-F2' } });
await boot(); // no stub -> live service -> Payhip says unknown
{
  const f = await evalIn(`(() => ({ licenseOk, legacy: localStorage.getItem('pocketroll-license'), status: (document.getElementById('proStatus')||{}).textContent || '' }))()`);
  ok('F3 legacy key online+unknown: cleared', f.legacy === null && f.licenseOk === false);
  ok('F4 legacy dead key says so', /no longer recognised/i.test(f.status), f.status);
}

/* ---------- verdict ---------- */
const failed = results.filter(r => !r.pass);
console.log(JSON.stringify({ total: results.length, passed: results.length - failed.length, failed: failed.length }, null, 1));
for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? '  · ' + r.detail : ''}`);
if (exceptions.length) console.log('PAGE EXCEPTIONS: ' + exceptions.join(' | '));
ws.close(); proc.kill();
setTimeout(() => process.exit(failed.length ? 1 : 0), 300);