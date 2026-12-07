/* test/worker-license-check.mjs — the license Worker's real integration test (v65.1).
   ------------------------------------------------------------------
   The browser suites stub the network; this one runs the ACTUAL worker module: its fetch
   handler, its Payhip call shape, its KV records and its ECDSA signing, against a mock KV and
   a stubbed Payhip. The signing key is a FRESH P-256 pair generated here (the operator key is
   never touched), and every credential the worker issues is verified against the matching
   public JWK the same way the client verifies — signature, product, type, device id, expiry.
   A green run here means the deployed code path signs, binds, renews and refuses correctly.

   usage: node test/worker-license-check.mjs        (no server, no network, no secrets)
*/
import worker from '../licensing/server/worker.js';

let pass = 0, failures = 0;
const ok = (cond, label) => { if (cond) { pass++; console.log('PASS ' + label); } else { failures++; console.log('FAIL ' + label); } };

/* ---------- mocks ---------- */
function mockKV(){
  const m = new Map();
  return {
    m,
    async get(k){ return m.has(k) ? m.get(k) : null; },
    async put(k, v){ m.set(k, v); },
    async delete(k){ m.delete(k); },
  };
}
const realFetch = globalThis.fetch;
let payhipCalls = 0;
function stubPayhip(fn){ payhipCalls = 0; globalThis.fetch = fn; }
const payhipReply = (body, status = 200) => stubPayhip(async () => { payhipCalls++; return new Response(body, { status }); });
/* The OFFICIAL verify shape (help.payhip.com article 317, read 2026-12): a valid key answers
   {data:{enabled, product_link, license_key, buyer_email, uses, date}} — an OBJECT, snake_case.
   An unknown key answers an EMPTY body per the docs; the live service was also observed answering
   {"data":[],"error":true} for one, and the worker must refuse both as "unknown". */
const payhipValid = (link = 'ajTMF', enabled = true) =>
  payhipReply(JSON.stringify({ data: { enabled, product_link: link, license_key: 'X-1', buyer_email: 'nobody@example.com', uses: 0, date: '2026-12-01T00:00:00+00:00' } }));
const payhipMissing = () => payhipReply('');
const payhipMissingAlt = () => payhipReply(JSON.stringify({ data: [], error: true }));

/* ---------- a fresh signing key for this run (operator key never touched) ---------- */
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const privJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
const pubJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);

let kv = mockKV();
const makeEnv = (over = {}) => ({
  PAYHIP_PRODUCT_SECRET: 'test-secret',
  LICENSE_SIGNING_KEY: JSON.stringify(privJwk),
  LICENSE_KV: kv,
  ...over,
});

const b64urlToBytes = (s) => {
  let t = String(s).replace(/-/g, '+').replace(/_/g, '/');
  while (t.length % 4) t += '=';
  const bin = atob(t);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
};
/* The client's verification, mirrored: signature + product + type + device + expiry. */
async function verifyCred(cred, deviceId){
  try {
    const dot = cred.lastIndexOf('.');
    if (dot <= 0) return false;
    const bodyStr = cred.slice(0, dot), sigStr = cred.slice(dot + 1);
    const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(bodyStr)));
    if (payload.p !== 'pocketroll35-pro' || payload.t !== 'pro') return false;
    if (deviceId && payload.d !== deviceId) return false;
    const key = await crypto.subtle.importKey('jwk', pubJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const sigOk = await crypto.subtle.verify({ name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' }, key, b64urlToBytes(sigStr), new TextEncoder().encode(bodyStr));
    if (!sigOk) return false;
    return Number(payload.exp) > Date.now() && payload.exp - payload.iat === 30 * 24 * 3600 * 1000;
  } catch { return false; }
}

async function call(path, body, opts = {}){
  const headers = { Origin: opts.origin || 'https://pocketroll35.pages.dev', 'CF-Connecting-IP': opts.ip || '1.2.3.4' };
  if (body) headers['Content-Type'] = 'application/json';
  const req = new Request('https://pocketroll-license.test' + path, {
    method: opts.method || (body ? 'POST' : 'GET'), headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const res = await worker.fetch(req, opts.env || makeEnv(), {});
  let json = null; try { json = await res.json(); } catch {}
  return { status: res.status, json, headers: res.headers };
}
const actKeys = () => [...kv.m.keys()].filter(k => k.startsWith('act:'));

/* ---------- the suite ---------- */
try {
  /* health */
  { const r = await call('/health', null); ok(r.status === 200 && r.json && r.json.ok === true, 'GET /health answers ok'); }

  /* a valid purchase activates and the credential verifies client-side */
  {
    kv = mockKV(); payhipValid();
    const r = await call('/activate', { code: 'ABCD-1234', deviceId: 'dev-a' });
    ok(r.status === 200 && r.json.ok === true && typeof r.json.credential === 'string', 'valid purchase → 200 + credential');
    ok(await verifyCred(r.json.credential, 'dev-a'), 'issued credential verifies: signature, product, type, device, 30-day expiry');
    ok(actKeys().length === 1, 'the activation wrote exactly one device record');
  }

  /* /status renews the same device */
  {
    payhipValid();
    const r = await call('/status', { code: 'ABCD-1234', deviceId: 'dev-a' });
    ok(r.status === 200 && r.json.ok === true && r.json.valid === true, '/status renews a bound device');
    ok(await verifyCred(r.json.credential, 'dev-a'), 'the renewed credential verifies');
    ok(actKeys().length === 1, 'renewal did not duplicate the device record');
  }

  /* Payhip re-verification is cached: two statuses, one store call */
  { payhipValid(); await call('/status', { code: 'CACHE-1', deviceId: 'dev-c' }); await call('/status', { code: 'CACHE-1', deviceId: 'dev-c' });
    ok(payhipCalls === 1, 'second /status inside the window reuses the cached verdict'); }

  /* wrong code / wrong product / refunded: refused, and nothing is bound.
     Both unknown-key shapes are refused identically: the empty body the docs promise and the
     {"data":[],"error":true} the live service was observed answering. */
  { kv = mockKV(); payhipMissing();
    const r = await call('/activate', { code: 'NOPE-0000', deviceId: 'dev-x' });
    ok(r.json && r.json.ok === false && r.json.reason === 'unknown', 'unknown code (empty body) refused');
    ok(actKeys().length === 0, 'a refused code leaves no device binding'); }
  { kv = mockKV(); payhipMissingAlt();
    const r = await call('/activate', { code: 'NOPE-1111', deviceId: 'dev-x' });
    ok(r.json && r.json.ok === false && r.json.reason === 'unknown', 'unknown code ({data:[],error}) refused');
    ok(actKeys().length === 0, 'the second unknown shape also leaves no binding'); }
  { kv = mockKV(); payhipReply(JSON.stringify({ data: [], error: true }), 400);
    const r = await call('/activate', { code: 'LIVE-400', deviceId: 'dev-x' });
    ok(r.json && r.json.ok === false && r.json.reason === 'unknown', 'the LIVE 400 + {data:[],error} shape is a verdict, not a blip'); }
  { kv = mockKV(); payhipValid('other-product');
    const r = await call('/activate', { code: 'WRONG-PROD', deviceId: 'dev-x' });
    ok(r.json.reason === 'wrong-product', 'a code for another product refused');
    ok(actKeys().length === 0, 'wrong-product leaves no binding'); }
  { kv = mockKV(); payhipValid('ajTMF', false);
    const r = await call('/activate', { code: 'REFUND-1', deviceId: 'dev-x' });
    ok(r.json.reason === 'refunded', 'a disabled (refunded) code refused');
    ok(actKeys().length === 0, 'refunded leaves no binding'); }

  /* store blips are transient, never a verdict on the buyer */
  { kv = mockKV(); payhipReply('', 429);
    const r = await call('/activate', { code: 'BLIP-1', deviceId: 'dev-x' });
    ok(r.json.reason === 'server-offline', 'Payhip 429 → server-offline (transient)');
    ok(actKeys().length === 0, '429 leaves no binding'); }
  { payhipReply('boom', 500);
    const r = await call('/activate', { code: 'BLIP-2', deviceId: 'dev-x' });
    ok(r.json.reason === 'server-offline', 'Payhip 5xx → server-offline'); }
  { payhipReply('not json at all');
    const r = await call('/activate', { code: 'BLIP-3', deviceId: 'dev-x' });
    ok(r.json.reason === 'server-offline', 'unparseable 200 body → server-offline, not unknown'); }
  { stubPayhip(async () => { payhipCalls++; throw new Error('timeout'); });
    const r = await call('/activate', { code: 'BLIP-4', deviceId: 'dev-x' });
    ok(r.json.reason === 'server-offline' && r.status === 502, 'Payhip timeout → server-offline 502'); }

  /* a signing failure must not leave a binding behind */
  { kv = mockKV(); payhipValid();
    const r = await call('/activate', { code: 'SIG-FAIL', deviceId: 'dev-x' }, { env: makeEnv({ LICENSE_SIGNING_KEY: '{not a jwk}' }) });
    ok(r.status === 500 && r.json.reason === 'server-error', 'broken signing key → 500 server-error');
    ok(actKeys().length === 0, 'signing failure leaves no device binding'); }

  /* one active device per key, including a simultaneous attempt */
  { kv = mockKV(); payhipValid();
    const [a, b] = await Promise.all([
      call('/activate', { code: 'RACE-1', deviceId: 'dev-a' }),
      call('/activate', { code: 'RACE-1', deviceId: 'dev-b' }),
    ]);
    const oks = [a, b].filter(r => r.json.ok === true);
    const limits = [a, b].filter(r => r.json.reason === 'device-limit');
    ok(oks.length === 1 && limits.length === 1, 'simultaneous activation grants exactly one device');
    const granted = oks[0].json.credential;
    ok(actKeys().length === 1, 'the race left exactly one device record');
    ok(await verifyCred(granted, 'dev-a') || await verifyCred(granted, 'dev-b'), 'the granted credential names the granted device');
    const other = oks[0].json.credential && (await verifyCred(granted, 'dev-a') ? 'dev-b' : 'dev-a');
    const again = await call('/activate', { code: 'RACE-1', deviceId: other });
    ok(again.json.reason === 'device-limit', 'the losing device stays locked out'); }

  /* the bound device refreshes; a support reset (record deleted) re-binds a new device */
  { payhipValid();
    const rec = JSON.parse([...kv.m.entries()].find(([k]) => k.startsWith('act:'))[1]);
    const r = await call('/status', { code: 'RACE-1', deviceId: rec.dev });
    ok(r.json.ok === true, 'the bound device can /status');
    const other = await call('/status', { code: 'RACE-1', deviceId: 'dev-stranger' });
    ok(other.json.reason === 'device-limit', 'a stranger device is refused at /status');
    const actKey = [...kv.m.keys()].find(k => k.startsWith('act:'));
    await kv.delete(actKey); // what `license-admin.mjs reset` does
    const rebind = await call('/activate', { code: 'RACE-1', deviceId: 'dev-new-phone' });
    ok(rebind.json.ok === true, 'after a support reset the new device activates');
    ok(JSON.parse(kv.m.get(actKey)).dev === 'dev-new-phone', 'the binding now names the new device'); }

  /* rate cap per IP per day */
  { kv = mockKV(); payhipMissing();
    let last = null;
    for (let i = 0; i < 30; i++) last = await call('/activate', { code: 'FLOOD-' + i, deviceId: 'dev-f' }, { ip: '9.9.9.9' });
    const capped = await call('/activate', { code: 'FLOOD-31', deviceId: 'dev-f' }, { ip: '9.9.9.9' });
    ok(last.json.reason === 'unknown', 'the flood burns its quota on unknown codes');
    ok(capped.status === 429 && capped.json.reason === 'rate-limited', 'the 31st activation from one IP is rate-limited'); }

  /* a KV blip on the rate counter fails open, not shut */
  { kv = mockKV(); payhipValid();
    const flaky = { async get(k){ return kv.get(k); }, async put(k, v){ if (k.startsWith('rl:')) throw new Error('kv blip'); return kv.put(k, v); }, async delete(k){ return kv.delete(k); } };
    const r = await call('/activate', { code: 'FLAKY-1', deviceId: 'dev-k' }, { env: makeEnv({ LICENSE_KV: flaky }) });
    ok(r.json.ok === true, 'rate-counter KV failure does not block activation'); }

  /* ---- KV outage on the DEVICE BINDING store: never a credential, never a bypass ----
     The rate counter and the daily verdict cache fail open (abuse prevention / optimization).
     The one-device record must NOT: issuing a Pro credential without a reliable binding would
     silently defeat the one-device limit, and reading a failure as "no record" would overwrite a
     legitimate buyer's binding on a blip. Both directions are pinned here. */
  { kv = mockKV(); payhipValid();
    const down = { async get(){ throw new Error('kv down'); }, async put(){ throw new Error('kv down'); }, async delete(){ throw new Error('kv down'); } };
    const r = await call('/activate', { code: 'KV-DOWN-1', deviceId: 'dev-d' }, { env: makeEnv({ LICENSE_KV: down }) });
    ok(r.status === 503 && r.json.reason === 'server-offline', 'KV outage at activation withholds the credential (503, transient)');
    ok(r.json.ok === false && !('credential' in r.json), 'no credential is issued without a device binding'); }

  { kv = mockKV(); payhipValid();
    const r0 = await call('/activate', { code: 'KV-DOWN-2', deviceId: 'dev-d' });
    ok(r0.json.ok === true, 'baseline: a healthy KV binds the device');
    const down = { async get(k){ if (k.startsWith('act:')) throw new Error('kv down'); return kv.get(k); }, async put(k, v){ if (k.startsWith('act:')) throw new Error('kv down'); return kv.put(k, v); }, async delete(k){ return kv.delete(k); } };
    const r = await call('/status', { code: 'KV-DOWN-2', deviceId: 'dev-d' }, { env: makeEnv({ LICENSE_KV: down }) });
    ok(r.status === 503 && r.json.reason === 'server-offline', 'KV outage at /status is transient, never a revocation'); }

  { kv = mockKV(); payhipValid();
    /* our own write cannot be verified (the read-back comes back empty): withhold, do not guess */
    const blind = { async get(k){ return k.startsWith('act:') ? null : kv.get(k); }, async put(k, v){ return kv.put(k, v); }, async delete(k){ return kv.delete(k); } };
    const r = await call('/activate', { code: 'BLIND-1', deviceId: 'dev-b1' }, { env: makeEnv({ LICENSE_KV: blind }) });
    ok(r.status === 503 && r.json.reason === 'server-offline', 'unverifiable binding write withholds the credential');
    ok(!('credential' in r.json), 'the withheld response carries no credential'); }

  { kv = mockKV(); payhipValid();
    await call('/activate', { code: 'KEEP-1', deviceId: 'dev-keep' });
    const recKey = actKeys()[0];
    const before = JSON.parse(kv.m.get(recKey)).dev;
    /* a failed read of an EXISTING binding must not look like "no record" and overwrite it */
    const flaky = { async get(k){ if (k.startsWith('act:')) throw new Error('kv down'); return kv.get(k); }, async put(k, v){ if (k.startsWith('act:')) throw new Error('kv down'); return kv.put(k, v); }, async delete(k){ return kv.delete(k); } };
    const r = await call('/activate', { code: 'KEEP-1', deviceId: 'dev-invader' }, { env: makeEnv({ LICENSE_KV: flaky }) });
    ok(r.status === 503 && r.json.reason === 'server-offline', 'an invading device is refused while the binding read is down');
    ok(JSON.parse(kv.m.get(recKey)).dev === before, 'the existing binding is untouched by a KV blip'); }

  { kv = mockKV(); payhipValid();
    /* the daily verdict cache is an optimization: a blip writing it must not fail /status */
    const vcFlaky = { async get(k){ return kv.get(k); }, async put(k, v){ if (k.startsWith('vc:')) throw new Error('kv down'); return kv.put(k, v); }, async delete(k){ return kv.delete(k); } };
    const s = await call('/status', { code: 'VC-FLAKY-1', deviceId: 'dev-vc' }, { env: makeEnv({ LICENSE_KV: vcFlaky }) });
    ok(s.json.ok === true, 'verdict-cache write failure does not fail /status'); }

  /* CORS: the browser gets headers only for known origins; preflight answers 204 */
  { const evil = await call('/health', null, { origin: 'https://evil.example', method: 'GET' });
    ok(evil.headers.get('Access-Control-Allow-Origin') === null, 'unknown origin gets no CORS header');
    const good = await call('/health', null, { origin: 'https://pocketroll35.pages.dev', method: 'GET' });
    ok(good.headers.get('Access-Control-Allow-Origin') === 'https://pocketroll35.pages.dev', 'known origin gets its own CORS header');
    const pre = await call('/activate', null, { origin: 'https://pocketroll35.pages.dev', method: 'OPTIONS' });
    ok(pre.status === 204, 'preflight answers 204'); }

  /* misconfiguration says so and leaks nothing */
  { kv = mockKV();
    const r = await call('/activate', { code: 'NOENV-1', deviceId: 'dev-e' }, { env: { PAYHIP_PRODUCT_SECRET: '', LICENSE_SIGNING_KEY: '', LICENSE_KV: kv } });
    ok(r.status === 500 && r.json.reason === 'server-config', 'missing secrets → 500 server-config');
    ok(!JSON.stringify(r.json).includes('test-secret'), 'the error body carries no secret'); }

  /* bad requests are answered, not crashed */
  { kv = mockKV(); payhipValid();
    const r = await call('/activate', { code: 'NO-DEV' });
    ok(r.status === 400 && r.json.reason === 'bad-request', 'missing deviceId → 400'); }
} finally {
  globalThis.fetch = realFetch;
}

console.log(`\n${pass} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);