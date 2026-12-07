/* POCKETROLL license service — the server-side half of the Pro unlock (Cloudflare Worker).
   ------------------------------------------------------------------
   WHY THIS FILE EXISTS
   v64 verified license keys by calling Payhip from the browser with the product secret key
   baked into public JavaScript. That leaks the secret to anyone who opens devtools, and it let
   a fabricated localStorage record grant Pro before any verification happened. v65 moves the
   whole trust chain server-side:

     browser ──POST /activate {key, deviceId}──▶ this Worker ──GET license/verify──▶ Payhip
     browser ◀──{ok, credential (ECDSA-signed)}──┤            (product secret stays here, in env)

   The browser never sees the Payhip secret and never talks to Payhip. What it gets back is a
   short-lived credential signed with this service's ECDSA P-256 key; the client verifies the
   signature with the matching PUBLIC key embedded in licensing/license.js. A credential is
   proof that the server verified a real purchase — a hand-edited localStorage entry can never
   produce one.

   DEVICE RULE (honest scope)
   One active device per key, recorded server-side in KV (act:<sha256 of the key> → deviceId).
   The deviceId is a random per-install identifier, NOT a browser fingerprint: clearing site
   data creates a new one, which is why the product terms say "one device at a time, transfer
   via support" instead of claiming DRM. Recovery after a cache wipe or a phone change:
   the buyer emails the receipt to pocketroll35@gmail.com; the operator deletes the act: record
   (scripts/license-admin.mjs reset) and the buyer activates again. Payhip's own license/usage
   counter is deliberately NOT used for enforcement: its product secret is product-wide, so
   anyone holding it could inflate or deflate the counter — enforcement lives in our KV only.

   SECRETS (set via `wrangler secret` / the deploy script — never in this file)
     PAYHIP_PRODUCT_SECRET  — Payhip product secret key (verify header)
     LICENSE_SIGNING_KEY    — EC P-256 private key as a JWK JSON string (signs credentials)
   BINDING
     LICENSE_KV             — KV namespace "pocketroll-license" (device records, verify cache,
                              rate counters; only SHA-256 hashes of keys are ever stored)

   ENDPOINTS
     GET  /health    → {ok, service, v}                       (deployment probe, no secrets)
     POST /activate  → verify the key with Payhip (always fresh), bind/refresh the device,
                       return a signed credential. Rate-limited per IP per day.
     POST /status    → re-check a key (Payhip at most once per 24h per key, cached in KV),
                       refresh the device, return a fresh credential. Used for the offline
                       grace re-check and for refund detection once the user is back online.

   HYGIENE
   No response or log ever contains the Payhip secret, the signing key, a stack trace, or
   buyer PII (the verify response's buyer_email is dropped — only enabled/product_link are
   read). CORS answers only the known app origins. */

const PRODUCT_KEY = 'ajTMF';                    // the Payhip product this service unlocks — a key for any other product is refused
const CRED_TTL_MS = 30 * 24 * 3600 * 1000;      // credential validity = the offline grace window (30 days)
const RECHECK_MS = 24 * 3600 * 1000;            // Payhip is re-verified at most once per this per key
const RATE_CAP_ACTIVATE = 30;                   // activations per IP per day
const RATE_CAP_STATUS = 120;                    // status checks per IP per day
const PAYHIP_VERIFY = 'https://payhip.com/api/v2/license/verify';

const ORIGIN_EXACT = new Set(['https://pocketroll35.pages.dev', 'https://huckn1900.github.io']);
function originAllowed(o){
  if (!o) return false;
  if (ORIGIN_EXACT.has(o)) return true;
  if (/^https:\/\/[a-z0-9-]+\.pocketroll35\.pages\.dev$/.test(o)) return true; // preview deployments
  try {
    const u = new URL(o);
    if (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) return true; // local dev server
  } catch {}
  return false;
}
function corsHeaders(origin){
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}
function json(obj, cors, status){
  return new Response(JSON.stringify(obj), { status: status || 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors } });
}

/* ---------- encoding helpers ---------- */
const b64url = (buf) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
async function sha256Hex(s){
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function nonce(){
  const b = crypto.getRandomValues(new Uint8Array(12));
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
}

/* ---------- signing (the private key never leaves env) ---------- */
async function signingKeys(env){
  /* The private key stays NON-extractable and nothing else is derived here: the client verifies
     with the PUBLIC half embedded in licensing/license.js, so the server never needs the public
     key at all. (v65.1: an earlier version exported SPKI from this non-extractable key to rebuild
     a verify-only copy — exportKey on a non-extractable key throws InvalidAccessException, which
     turned every real activation into a 500. Found by independent review, fixed here. Never make
     the private key extractable to work around this; the public half is not needed.) */
  const priv = await crypto.subtle.importKey('jwk', JSON.parse(env.LICENSE_SIGNING_KEY), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  return { priv };
}
/* credential = B64URL(payloadJSON) + "." + B64URL(ECDSA signature over those exact bytes).
   The client verifies with the public half — same format, defined once here.
   NOTE: hash: 'SHA-256' is REQUIRED in EcdsaParams — Chrome and the Workers runtime both
   throw "EcdsaParams: hash: Missing" without it (verified 2026-12). Never drop it. */
async function signCredential(env, payload){
  const { priv } = await signingKeys(env);
  const bodyStr = b64url(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' }, priv, new TextEncoder().encode(bodyStr));
  return bodyStr + '.' + b64url(sig);
}

/* ---------- Payhip (the only place the product secret is used) ---------- */
async function payhipVerifyCode(env, code){
  const res = await fetch(PAYHIP_VERIFY + '?license_key=' + encodeURIComponent(code), {
    headers: { 'product-secret-key': env.PAYHIP_PRODUCT_SECRET },
  });
  const text = await res.text();
  /* Body first, status second. The LIVE service answers an unknown key with HTTP 400 and
     {"data":[],"error":true} — a verdict, not a blip — so a non-2xx carrying a verdict-shaped
     body is judged by its body; a non-2xx without one (429, 5xx, gateway garbage) is the store
     speaking badly and maps to the transient server-offline reason no client may revoke over.
     An empty body on 2xx is the documented "no such key" shape. */
  let body = null;
  if (text) { try { body = JSON.parse(text); } catch { body = null; } }
  if (!body) return { status: res.ok ? (text ? 'server-offline' : 'unknown') : 'server-offline' };
  if (!res.ok && body.data === undefined && body.error === undefined) return { status: 'server-offline' };
  const data = body.data;
  /* Live behaviour (verified 2026-12): a missing key answers {"data":[],"error":true} — [] is
     truthy, so the not-found test must look at error/array. {"code":...} is an authentication
     or parameter problem = OUR configuration, not the buyer's key. */
  if (!data || Array.isArray(data) || body.error) return body.code ? { status: 'server-config' } : { status: 'unknown' };
  // PII discipline: only these two fields are ever read; buyer_email is dropped here, not stored.
  return data.enabled ? { status: 'ok', productLink: String(data.product_link || '') } : { status: 'disabled' };
}

/* ---------- KV records ---------- */
async function kvGetJSON(kv, key){
  try {
    const raw = await kv.get(key);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

/* A KV read that throws stays distinguishable from "no record": bindDevice reads with this so a
   KV blip is never mistaken for an empty store. kvGetJSON (catch → null) remains for the places
   where a miss and a failure mean the same thing: the rate counter (fail open, abuse prevention
   only) and the daily Payhip verdict cache (a miss just costs one store call). */
async function kvGetStrict(kv, key){
  const raw = await kv.get(key);
  return raw ? JSON.parse(raw) : null;
}

/* One active device per key. KV is eventually consistent, so read-then-write is NOT atomic:
   two devices activating in the same instant can both see "no record" and both write. The
   read-back after our write catches the common interleaving (the other device's record landed
   before we wrote) and withholds the credential. It narrows the race; it does not close it —
   closing it needs a strongly consistent store (Durable Object). Evaluated for v65.1 and
   deliberately NOT migrated: the exposure is a same-instant double activation on one key, the
   consequence is one extra device holding a credential until its 30-day expiry, and a DO
   migration is a larger change than this release should carry. Stated as a limitation, not
   claimed as absolute DRM.

   Three outcomes, deliberately: `true` bound · `false` another device holds the key ·
   `'unavailable'` the record could not be read, written or verified. 'unavailable' WITHHOLDS the
   credential: a Pro grant is never issued without a reliable device binding (a KV outage must
   not become a one-device-limit bypass), and a failed read never overwrites an existing binding
   (that would lock a legitimate buyer out on a blip and corrupt the support-reset record). */
async function bindDevice(kv, recKey, deviceId, now){
  let existing;
  try { existing = await kvGetStrict(kv, recKey); } catch { return 'unavailable'; }
  if (existing && existing.dev && existing.dev !== deviceId) return false;
  try {
    await kv.put(recKey, JSON.stringify({
      dev: deviceId,
      since: existing && existing.since ? existing.since : now,
      lastSeen: now,
      resets: existing && typeof existing.resets === 'number' ? existing.resets : 0,
    }));
  } catch { return 'unavailable'; }
  let back;
  try { back = await kvGetStrict(kv, recKey); } catch { return 'unavailable'; }
  if (!back) return 'unavailable'; // our own write cannot be verified: withhold, the buyer retries online
  return back.dev === deviceId;
}

/* ---------- endpoints ---------- */
async function handleActivate(request, env, cors){
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, reason: 'bad-request' }, cors, 400); }
  const code = String(body.code || '').trim().toUpperCase();
  const deviceId = String(body.deviceId || '').trim();
  if (!code || code.length > 128 || !deviceId || deviceId.length > 128) return json({ ok: false, reason: 'bad-request' }, cors, 400);

  // rate limit: one buyer needs one activation; thirty a day from one IP is already abuse
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const rlKey = 'rl:a:' + await sha256Hex(ip) + ':' + new Date().toISOString().slice(0, 10);
  const rl = await kvGetJSON(env.LICENSE_KV, rlKey);
  const rlN = rl && typeof rl.n === 'number' ? rl.n : 0;
  if (rlN >= RATE_CAP_ACTIVATE) return json({ ok: false, reason: 'rate-limited' }, cors, 429);
  // fail open on a KV blip: the cap is abuse prevention, not a security boundary; a store outage
  // must not block the first paying customer from activating
  try { await env.LICENSE_KV.put(rlKey, JSON.stringify({ n: rlN + 1 }), { expirationTtl: 172800 }); } catch {}

  // 1. the purchase must be real, enabled, and for THIS product
  let v;
  try { v = await payhipVerifyCode(env, code); }
  catch { return json({ ok: false, reason: 'server-offline' }, cors, 502); } // Payhip unreachable — never blame the buyer's key
  if (v.status === 'server-offline') return json({ ok: false, reason: 'server-offline' }, cors, 502); // 429/5xx/garbage: the store spoke badly, not the buyer
  if (v.status === 'unknown') return json({ ok: false, reason: 'unknown' }, cors);
  if (v.status === 'server-config') return json({ ok: false, reason: 'server-config' }, cors, 502);
  if (v.status === 'disabled') return json({ ok: false, reason: 'refunded' }, cors);
  if (v.productLink !== PRODUCT_KEY) return json({ ok: false, reason: 'wrong-product' }, cors);

  // 2. the grant is signed FIRST: a signing failure must not leave a device binding behind
  const now = Date.now();
  const payload = { p: 'pocketroll35-pro', t: 'pro', d: deviceId, iat: now, exp: now + CRED_TTL_MS, n: await nonce() };
  const credential = await signCredential(env, payload); // throws → outer catch → 500, nothing bound

  // 3. then the one-active-device record (read-back narrows the KV race; see bindDevice)
  const recKey = 'act:' + await sha256Hex(code);
  const bind = await bindDevice(env.LICENSE_KV, recKey, deviceId, now);
  if (bind === 'unavailable') return json({ ok: false, reason: 'server-offline' }, cors, 503); // no reliable binding, no credential — transient, retry online
  if (bind === false) return json({ ok: false, reason: 'device-limit' }, cors);
  return json({ ok: true, credential, expUntil: payload.exp }, cors);
}

async function handleStatus(request, env, cors){
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, valid: false, reason: 'bad-request' }, cors, 400); }
  const code = String(body.code || '').trim().toUpperCase();
  const deviceId = String(body.deviceId || '').trim();
  if (!code || code.length > 128 || !deviceId || deviceId.length > 128) return json({ ok: false, valid: false, reason: 'bad-request' }, cors, 400);

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const rlKey = 'rl:s:' + await sha256Hex(ip) + ':' + new Date().toISOString().slice(0, 10);
  const rl = await kvGetJSON(env.LICENSE_KV, rlKey);
  const rlN = rl && typeof rl.n === 'number' ? rl.n : 0;
  if (rlN >= RATE_CAP_STATUS) return json({ ok: false, valid: false, reason: 'rate-limited' }, cors, 429);
  try { await env.LICENSE_KV.put(rlKey, JSON.stringify({ n: rlN + 1 }), { expirationTtl: 172800 }); } catch {}

  const now = Date.now();
  const keyHash = await sha256Hex(code);
  const cacheKey = 'vc:' + keyHash;

  /* Re-check Payhip at most once per RECHECK_MS per key: a refund is caught within a day of
     the user being online, without every page load becoming a store API call. A cache MISS
     always verifies; a cache HIT younger than the window is trusted. */
  const cached = await kvGetJSON(env.LICENSE_KV, cacheKey);
  let v = null;
  if (!cached || now - (cached.at || 0) > RECHECK_MS) {
    try { v = await payhipVerifyCode(env, code); }
    catch { v = { status: 'server-offline' }; }
    // only positive/negative outcomes are cached — an unreachable store must not freeze a verdict
    if (v.status === 'ok' || v.status === 'disabled') {
      // the cache write is an optimization: a KV blip here must not fail the check itself
      try { await env.LICENSE_KV.put(cacheKey, JSON.stringify({ ok: v.status === 'ok', link: v.productLink || '', at: now }), { expirationTtl: Math.round(RECHECK_MS / 1000) + 3600 }); } catch {}
    }
  } else {
    v = cached.ok ? { status: cached.link === PRODUCT_KEY ? 'ok' : 'wrong-product', productLink: cached.link } : { status: 'disabled' };
  }

  if (v.status === 'unknown') return json({ ok: false, valid: false, reason: 'unknown' }, cors);
  if (v.status === 'server-config') return json({ ok: false, valid: false, reason: 'server-config' }, cors, 502);
  if (v.status === 'server-offline') {
    /* The store could not be reached. A cached credential keeps its grace (the client never
       loses a legitimate unlock because of a network blip); without one there is nothing to
       confirm, so the client stays free and tries again later. */
    return json({ ok: false, valid: false, reason: 'server-offline' }, cors);
  }
  if (v.status === 'disabled') return json({ ok: false, valid: false, reason: 'refunded' }, cors);
  if (v.productLink !== PRODUCT_KEY) return json({ ok: false, valid: false, reason: 'wrong-product' }, cors);

  // device record: same device refreshes; a missing record re-binds (that is the support-reset
  // recovery path); a record naming another device is the one-device rule doing its job. The
  // credential is signed before the binding is written, so a signing failure binds nothing.
  const payload = { p: 'pocketroll35-pro', t: 'pro', d: deviceId, iat: now, exp: now + CRED_TTL_MS, n: await nonce() };
  const credential = await signCredential(env, payload);
  const recKey = 'act:' + keyHash;
  const bind = await bindDevice(env.LICENSE_KV, recKey, deviceId, now);
  if (bind === 'unavailable') return json({ ok: false, valid: false, reason: 'server-offline' }, cors, 503); // transient: the client's cached grant keeps its grace
  if (bind === false) return json({ ok: false, valid: false, reason: 'device-limit' }, cors);
  return json({ ok: true, valid: true, credential, expUntil: payload.exp }, cors);
}

export default {
  async fetch(request, env, cors0){
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const cors = originAllowed(origin) ? corsHeaders(origin) : {};
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (!env.PAYHIP_PRODUCT_SECRET || !env.LICENSE_SIGNING_KEY || !env.LICENSE_KV) {
      return json({ ok: false, valid: false, reason: 'server-config' }, cors, 500); // secrets not configured — say so, leak nothing
    }
    try {
      if (url.pathname === '/health' && request.method === 'GET') return json({ ok: true, service: 'pocketroll-license', v: 1 }, cors);
      if (url.pathname === '/activate' && request.method === 'POST') return await handleActivate(request, env, cors);
      if (url.pathname === '/status' && request.method === 'POST') return await handleStatus(request, env, cors);
      return json({ ok: false, valid: false, reason: 'not-found' }, cors, 404);
    } catch {
      /* A stack trace would be a leak (it can carry request context). The client shows one
         honest line; the operator reads logs in the dashboard, not from this response. */
      return json({ ok: false, valid: false, reason: 'server-error' }, cors, 500);
    }
  },
};