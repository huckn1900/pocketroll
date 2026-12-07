/* test/test-credential.mjs — shared entitlement seeding for the engine test suites.
   ------------------------------------------------------------------
   v65 gates every load path with entitlement (that is the security upgrade). Suites that
   test every body/stock — viewfinders, controls, calibration, lens geometry — must run
   entitled, the same state a verified buyer is in. This helper signs a test credential with
   the operator key (scratch/license-key.json — gitignored, never shipped) and returns the
   source of an init script that seeds it into localStorage BEFORE the app's scripts run and
   stubs the license service's /status answer, so boot's background re-check keeps the grant.

   Usage in a suite, right after Page.enable:
     import { entitleInit } from './test-credential.mjs';
     const src = await entitleInit('my-suite');
     if (src) await send('Page.addScriptToEvaluateOnNewDocument', { source: src });
     else console.log('WARNING: no operator key — running free; Pro-content checks will fail');

   The signature is made with webcrypto, NOT node's classic crypto API: WebCrypto (Chrome,
   the Workers runtime) emits ECDSA-P-256 signatures as raw 64-byte r||s while node's classic
   crypto.sign emits DER — the formats do not verify against each other (verified 2026-12).
   The Worker signs and the client verifies with webcrypto, so the suite signs with it too. */
import { existsSync, readFileSync } from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const KEY_PATH = fileURLToPath(new URL('../scratch/license-key.json', import.meta.url));
const { webcrypto } = crypto;
const DAY = 86400000;

export async function entitleInit(note = 'test-suite'){
  if (!existsSync(KEY_PATH)) return null;
  let pw;
  try {
    pw = await webcrypto.subtle.importKey('jwk', JSON.parse(readFileSync(KEY_PATH, 'utf8')),
      { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  } catch { return null; }
  const now = Date.now();
  const payload = { p: 'pocketroll35-pro', t: 'pro', d: 'suite-device', iat: now, exp: now + 30 * DAY, n: note };
  const bodyStr = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = await webcrypto.subtle.sign({ name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' }, pw, new TextEncoder().encode(bodyStr));
  const cred = bodyStr + '.' + Buffer.from(sig).toString('base64url');
  const rec = JSON.stringify({ key: 'SUITE-TEST-KEY', cred, dev: 'suite-device', got: now, expUntil: now + 30 * DAY });
  const statusAnswer = JSON.stringify({ ok: true, credential: cred, expUntil: now + 30 * DAY });
  return `
    /* Pin the installation id to the one this credential names: the client verifies
       payload.d against the page's device id before granting (v65.1), so the seeded grant
       must meet a page whose id IS 'suite-device'. */
    localStorage.setItem('pocketroll-device-id', 'suite-device');
    localStorage.setItem('pocketroll-license-v2', ${JSON.stringify(rec)});
    const f0 = window.fetch;
    window.fetch = (u, o) => String(u).includes('/status')
      ? Promise.resolve(new Response(${JSON.stringify(statusAnswer)}, { status: 200, headers: { 'content-type': 'application/json' } }))
      : f0(u, o);
  `;
}