/* POCKETROLL licensing v65 — the Pro unlock, verified server-side.
   ------------------------------------------------------------------
   THE TRUST CHAIN (why this file no longer talks to Payhip directly)
   v64 verified keys from the browser with the Payhip product secret baked into this public
   file, and granted Pro from a bare localStorage record before any check finished. Both were
   holes: the secret was readable by anyone, and a fabricated localStorage entry unlocked Pro
   offline. v65 closes them:

     · The Payhip product secret lives ONLY in the license Worker's environment
       (licensing/server/worker.js). This file never sees it and never calls payhip.com.
     · What the browser gets back is a CREDENTIAL: a JSON payload signed with the service's
       ECDSA P-256 key. verifyCredential() below checks that signature with the PUBLIC half
       (embedded here — public by design) plus the product id and the expiry. A credential is
       therefore proof a real purchase was verified; a hand-edited localStorage record cannot
       produce one, because forging it would require the private key.
     · A credential is valid for 30 days — that is the offline grace window. A buyer who is
       offline keeps shooting; when they are back online the app re-checks the key, so a
       refunded or disabled code locks the shelves again at the next successful check. A
       network blip never removes a grant: only the server's own verdict does.
     · One active device per key is recorded server-side (the Worker's KV). The device id is
       a random per-install identifier, not a fingerprint — clearing site data creates a new
       one, so transferring a phone or a cleared browser goes through support (receipt email →
       the operator resets the device record → activate again). The product terms say exactly
       this; no DRM claim is made anywhere.

   This module returns data only — every UI line lives in app.js / index.html. */

const PAYHIP_STORE_URL = 'https://payhip.com/b/ajTMF';    // the Pro product, US$4.99 one-time (public link — buyers visit it)
const LICENSE_API = 'https://pocketroll-license.pocketroll35.workers.dev'; // our own license service — the only endpoint this module talks to
const LICENSE_PRODUCT = 'pocketroll35-pro';               // the product id inside every credential
const CRED_STORE_KEY = 'pocketroll-license-v2';           // {key, cred, dev, got, expUntil} — the verified grant
const LEGACY_STORE_KEY = 'pocketroll-license';            // v64 bare key: a re-verification hint, never a grant on its own
const DEVICE_STORE_KEY = 'pocketroll-device-id';          // random per-install id sent to the server for device binding

/* The public half of the credential signing key. Public by design: anyone may embed it, and
   it unlocks nothing — only the Worker holding the private key can produce a valid credential.
   Regenerating the key pair means regenerating this constant AND the Worker secret together
   (scripts/deploy-license-worker.mjs refuses to deploy a mismatch). */
const LICENSE_PUB_JWK = { kty: 'EC', x: 'JYtFWOfDFgu0kT9vq2OFihTLY2kMpXjrFZ2I2phsWP4', y: 'egmn4MqSal4ZyEoF8bM1FybLCZCa2TRzqLUDNsfr2rU', crv: 'P-256' };

/* A random per-install device id. Not a fingerprint: it identifies an INSTALLATION for the
   server-side one-device record, and it is replaced (with a support-mediated transfer) when
   the buyer changes phone or clears site data. */
function licenseDeviceId(){
  try {
    let id = localStorage.getItem(DEVICE_STORE_KEY);
    if (!id) {
      id = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID()
        : 'dev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
      localStorage.setItem(DEVICE_STORE_KEY, id);
    }
    return id;
  } catch { return 'dev-nostore'; } // private mode: binding degrades to "this session", the grant still works
}

const b64urlBytes = (s) => {
  let t = String(s).replace(/-/g, '+').replace(/_/g, '/');
  while (t.length % 4) t += '=';
  const bin = atob(t);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
};

/* The local half of verification — what lets a verified buyer stay unlocked offline.
   Checks format, signature (public key), product id and expiry. Returns {ok, payload} or
   {ok:false, reason}: 'tampered' (signature/product wrong — forged or edited) or 'expired'
   (the grace window closed; the next online re-check renews it). */
async function verifyCredential(cred){
  try {
    if (typeof cred !== 'string') return { ok: false, reason: 'bad-format' };
    const dot = cred.lastIndexOf('.');
    if (dot <= 0 || dot === cred.length - 1) return { ok: false, reason: 'bad-format' };
    const bodyStr = cred.slice(0, dot), sigStr = cred.slice(dot + 1);
    const payload = JSON.parse(new TextDecoder().decode(b64urlBytes(bodyStr)));
    if (!payload || payload.p !== LICENSE_PRODUCT || payload.t !== 'pro') return { ok: false, reason: 'tampered' };
    const key = await crypto.subtle.importKey('jwk', LICENSE_PUB_JWK, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    /* hash is REQUIRED in EcdsaParams for verify too — Chrome throws "hash: Missing" without
       it, which would read as a tampered credential for every genuine one (verified 2026-12). */
    const okSig = await crypto.subtle.verify({ name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' }, key, b64urlBytes(sigStr), new TextEncoder().encode(bodyStr));
    if (!okSig) return { ok: false, reason: 'tampered' };
    if (!(Number(payload.exp) > Date.now())) return { ok: false, reason: 'expired' };
    return { ok: true, payload };
  } catch { return { ok: false, reason: 'tampered' }; }
}

function storedCredential(){
  try {
    const v = JSON.parse(localStorage.getItem(CRED_STORE_KEY));
    return v && typeof v.cred === 'string' && v.cred ? v : null;
  } catch { return null; }
}
function storeCredential(rec){
  try {
    localStorage.setItem(CRED_STORE_KEY, JSON.stringify({ key: rec.key || '', cred: rec.credential, dev: licenseDeviceId(), got: Date.now(), expUntil: rec.expUntil || null }));
  } catch {}
}
function clearCredential(){ try { localStorage.removeItem(CRED_STORE_KEY); } catch {} }
function storedLegacyKey(){
  try {
    const v = JSON.parse(localStorage.getItem(LEGACY_STORE_KEY));
    return v && typeof v.key === 'string' && v.key.trim() ? v.key.trim() : null;
  } catch { return null; }
}
function clearLegacyKey(){ try { localStorage.removeItem(LEGACY_STORE_KEY); } catch {} }

/* Network calls — to our own service only, never to Payhip, never carrying a secret.
   A fetch that cannot complete is 'offline': the caller keeps any existing grant (offline is
   never a revocation) and simply grants nothing new. */
async function licensePost(path, payload){
  try {
    const res = await fetch(LICENSE_API + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    let body = null;
    try { body = await res.json(); } catch {}
    return body || { ok: false, valid: false, reason: 'server-error' };
  } catch { return { ok: false, valid: false, reason: 'offline' }; }
}

/* Activation — the buyer's key, checked by the store through our server. On success the
   device is bound (or refreshed) and a signed credential comes back. Reasons map to UI lines
   in app.js: unknown / refunded / wrong-product / device-limit / rate-limited / server-config /
   server-offline / offline / empty. */
async function licenseActivate(rawKey){
  const key = String(rawKey || '').trim().toUpperCase();
  if (!key) return { ok: false, reason: 'empty' };
  const r = await licensePost('/activate', { code: key, deviceId: licenseDeviceId() });
  if (r.ok && r.credential) return { ok: true, key, credential: r.credential, expUntil: r.expUntil || null };
  return { ok: false, reason: (r && r.reason) || 'server-error' };
}

/* Periodic re-check — refunds and disabled codes surface the next time the user is online.
   The server re-verifies with Payhip at most once per day per key, so page loads stay cheap. */
async function licenseStatus(rawKey){
  const key = String(rawKey || '').trim().toUpperCase();
  if (!key) return { ok: false, reason: 'empty' };
  const r = await licensePost('/status', { code: key, deviceId: licenseDeviceId() });
  if (r.ok && r.credential) return { ok: true, key, credential: r.credential, expUntil: r.expUntil || null };
  return { ok: false, reason: (r && r.reason) || 'server-error' };
}

/* v64 → v65 migration. The old bare key is NEVER a grant on its own (that was the hole); it
   is a hint the server re-verifies. Online with a valid key it upgrades to a signed credential;
   online with a dead key it is cleared (locked, honestly); offline it stays pending — the user
   is free until the re-check succeeds, and nothing is deleted. */
async function migrateLegacyLicense(){
  const key = storedLegacyKey();
  if (!key) return { skipped: true };
  const r = await licenseStatus(key);
  if (r.ok) { storeCredential(r); clearLegacyKey(); return { migrated: true, expUntil: r.expUntil || null }; }
  if (r.reason === 'unknown' || r.reason === 'refunded' || r.reason === 'wrong-product') { clearLegacyKey(); return { cleared: true, reason: r.reason }; }
  return { pending: true, reason: r.reason };
}