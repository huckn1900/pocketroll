# POCKETROLL 35 — license service & store configuration (v65)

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