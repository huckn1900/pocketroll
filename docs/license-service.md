# POCKETROLL 35 — license service & store configuration (v65.1)

Operations doc for the Pro unlock chain. Nothing in this file is secret; every secret named
here lives only in the places listed.

## The chain

```
buyer → Payhip (US$4.99, unique license keys)
      → browser POSTs the code to OUR license Worker (never to Payhip)
      → Worker verifies with Payhip (product secret in Worker env)
      → Worker records the device binding (KV) and returns an ECDSA-signed credential
      → browser verifies the credential with the embedded PUBLIC key, stores it
      → 30-day offline grace; online re-check at most once per day per key
```

- License Worker: `licensing/server/worker.js`, deployed as Cloudflare Worker
  `pocketroll-license` → https://pocketroll-license.pocketroll35.workers.dev
- Client module: `licensing/license.js` (public key embedded; no secrets, no Payhip calls)
- KV namespace `pocketroll-license` (id `2f056fdbf87a4c9f94790f15202e684b`):
  - `act:<sha256(key)>` → device binding (one device per key)
  - `vc:<key>` → Payhip re-verification cache (≤ 1×/day/key)
  - `rl:a:<ip>` / `rl:s:<ip>` → rate caps (30 activations / 120 status per IP-day)

## Worker environment (set via `scripts/deploy-license-worker.mjs`)

| secret | value source | where it lives |
|---|---|---|
| `PAYHIP_PRODUCT_SECRET` | Payhip product page → API → product secret (`prod_sk_…`) | Worker env only |
| `LICENSE_SIGNING_KEY` | `scratch/license-key.json` (private JWK, gitignored) | Worker env + this machine |

The client embeds only the PUBLIC half (`LICENSE_PUB_JWK` in `licensing/license.js`).
Regenerating the key pair = regenerate `scratch/license-key.json` AND the embedded constant
AND the Worker secret together; `deploy-license-worker.mjs` refuses a mismatch.

## Deploying / re-deploying

```
node scripts/deploy-license-worker.mjs --cf-token <cfat> --payhip-secret <prod_sk_…>
```
Uploads the Worker, sets both secrets, enables the per-script workers.dev subdomain,
verifies `/health`. KV is found or created; existing bindings are preserved.

## Device transfer & refunds (support flow)

- One active device per key, enforced in KV at activation. Clearing site data creates a new
  device id — a buyer who changed phone or cleared data emails the receipt to
  pocketroll35@gmail.com; the operator runs:
  `node scripts/license-admin.mjs --cf-token <cfat> reset --key <BUYER_KEY>`
  (deletes the `act:` record; the buyer activates again on the new device).
  `uncache` clears the daily Payhip re-check cache for a key.
- Refund on Payhip → `enabled:false` → the Worker answers `refunded` → the buyer's shelves
  re-lock at the next online check (never offline — offline is not a revocation).

## Payhip product (https://payhip.com/b/ajTMF)

- US$4.99 one-time. "Generate unique license keys" MUST stay checked — the whole chain
  depends on per-buyer keys.
- Delivery file: `payhip/PocketRoll35-Pro-Activation-Guide.txt` (activation steps, one-device
  rule, refund + transfer policy, Expansion Packs are separate).
- Changing price/refund settings or anything else on the live store requires the owner's
  explicit confirmation — the deploy scripts never touch store configuration.

## Build-mode separation (production vs test)

- `app.js` carries `BUILD_MODE = 'test'` in the repository. `scripts/deploy-cloudflare.mjs`
  rewrites the uploaded bytes to `'production'` (refuses if the marker is missing) — the
  production surface has inert URL hooks, no owner override, and is verified post-deploy
  (served `BUILD_MODE = 'production'`, served `licensing/license.js` secret-free).
- `scripts/push-github-test.mjs` refuses non-test-mode source and verifies the served test
  line still answers `BUILD_MODE = 'test'`.
- Test hooks (`?cam=&film=&preview=&gate=&key=…`) are read through the `Q` object, which is
  empty in production — hooks cannot fire on the production surface at all.

## Verification

- `test/license-check.mjs` — the licensing regression suite (fresh-browser gates, fabricated
  localStorage refused, signed credential grants, offline grace, refund re-lock, tamper /
  expiry / wrong-product refusal, legacy-key migration). Run against a local dev server:
  `node test/license-check.mjs http://127.0.0.1:8123`
- `test/migration-check.mjs` — v64 data survives v65 (needs `scratch/profile-seed`,
  created by `scratch/seed-v64.mjs`).
- Worker health: `curl https://pocketroll-license.pocketroll35.workers.dev/health`
- `test/worker-license-check.mjs` — the Worker's own integration suite (v65.1): imports the
  real worker module and runs its fetch handler against a mock KV and a stubbed Payhip with a
  FRESH test signing key (the operator key is never touched). 41 cases: credential issuance and
  client-side verification (signature, product, type, device id, 30-day expiry), /status renewal
  and its daily cache, unknown/wrong-product/refused shapes (empty body, `{"data":[],"error":true}`,
  and the LIVE `400 + {"data":[],"error":true}`), Payhip 429/5xx/timeout/unparseable as transient
  `server-offline`, signing failure leaving no binding, simultaneous two-device activation
  granting exactly one, support-reset re-binding, per-IP rate cap, rate-counter KV failure
  failing open, CORS allowlist, missing-secrets and bad-request answers. No secrets, no codes,
  no PII in its output.

## v65.1 hotfix notes (the first-customer-safety pass)

- **Signing fix (P0).** v65's `signingKeys()` exported the private key (`exportKey('spki', …)`)
  after importing it non-extractable, which throws `InvalidAccessException` — every real
  activation died with a 500 before signing. v65.1 imports with `extractable:false` and returns
  the key object directly; the private key is never exportable, and the exported/imported
  round-trip is gone. The deployed script was byte-compared against the fixed source before and
  after (scratch/cmp-worker.mjs): identical, sha256 recorded in the v65.1 report.
- **Payhip verdicts vs blips.** The LIVE service answers an unknown key with `HTTP 400` +
  `{"data":[],"error":true}` (the docs promise an empty body; both shapes are treated as
  `unknown`). A non-2xx WITHOUT a verdict-shaped body (429, 5xx, gateway garbage, timeout) is
  `server-offline` — transient, and no client-side rule may revoke a grant over it. A 2xx with
  an unparseable body is also `server-offline`, never a verdict on the buyer.
- **Binding order.** The credential is signed BEFORE the `act:` record is written, so a signing
  failure leaves no device binding behind. `bindDevice()` reads the record back after writing and
  refuses when the stored device is not the caller's — this narrows the KV race window but does
  not close it: KV get/put is not atomic. True atomicity would need a Durable Object; deliberately
  not adopted this round (migration risk > residual race risk at current traffic). The honest
  claim is therefore "one active device per key, enforced with a read-back check", never absolute DRM.
- **Client lifecycle (app.js).** Only the server's deterministic verdicts (`refunded`,
  `wrong-product`, `device-limit`) revoke a standing grant. `server-offline`, `server-config`,
  rate-limited and `unknown` never lock a legitimate buyer out. An expired credential stops
  granting Pro but KEEPS the purchase code and renews itself automatically once online. Re-checks
  fire on boot, on `online`, on tab visibility and on a 6-hour timer, throttled to 5 minutes and
  guarded by a generation counter so a stale in-flight response can never overwrite a newer
  license state. Server-returned credentials pass the same local signature + product + device-id
  verification as stored ones before Pro moves. A credential whose `payload.d` names a different
  installation is not granted on this browser (transfer goes through support). No licence event
  ever touches photos, rolls or the archive.
- **Payhip License Usage API (re-checked 2026-12 against help.payhip.com article 317).** It
  exists: `PUT /api/v2/license/usage` raises a key's `uses`, `PUT /api/v2/license/decrease`
  lowers it. Sanitized live probe with the product secret and a NON-EXISTENT key: both endpoints
  answer `400 {"data":[],"error":true}` — the same not-found shape as verify — so they are
  reachable and keyed. Per the docs `uses` is seller-managed bookkeeping, not an enforced
  activation limit, so it cannot replace the KV device record; we do not claim Payhip enforces
  one-device-per-key. We have not incremented `uses` for any real key (no controlled test order
  exists yet); the counter stays unused rather than be written against a buyer's key by guesswork.
- **Product-secret rotation.** The v64-era secret was briefly public in shipped JS (v42–v64).
  Rotation is not self-service in the v2 docs (no rotate endpoint); the docs' path for exposed
  secrets is contact@payhip.com. Rotating or not does not invalidate existing buyer keys —
  keys are per-license, the secret only authenticates our server — so a rotation can be done
  without touching any purchase, but it needs Payhip's side (or a new product, which we avoid).