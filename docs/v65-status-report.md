# POCKETROLL 35 v65 — release status report

Date: 2026-12-06 · Base: v64 (a1c4c95) · v65 commit: 7d47d98 (+ follow-up: page-shots, reel spec, store copy)
Surfaces: production https://pocketroll35.pages.dev (BUILD pocketroll-v65, BUILD_MODE production) ·
test line https://huckn1900.github.io/pocketroll (BUILD pocketroll-test-65, BUILD_MODE test) — both
verified post-deploy by `scripts/release.mjs` (served-marker checks, per-file 200 + DOCTYPE fallback check).

## P0 — security & licensing

| # | item | status |
|---|------|--------|
| P0-1 | Payhip product secret out of public JS → Worker env only | **DONE** — `licensing/server/worker.js` deployed (secrets via env); `licensing/license.js` served secret-free (deploy script asserts) |
| P0-2 | URL-parameter Pro bypass closed in production | **DONE** — test hooks read through `Q` (empty when `BUILD_MODE='production'`); deploy rewrites the marker; production verified to carry `BUILD_MODE = 'production'` |
| P0-3 | Signed credentials replace localStorage trust | **DONE** — ECDSA P-256 (raw r‖s, `hash:'SHA-256'` mandatory), embedded public JWK, 30-day offline grace, online re-check ≤1×/24 h/key, legacy-key migration |
| P0-4 | Device limit | **DONE with honest caveat** — KV `act:` binding enforced at activation (one device per key); Payhip exposes no usage API, so the server cannot observe post-activation reuse; transfer = support email + `license-admin.mjs reset` |

## P1 — commercial structure

- Catalog counts derived from JSON (films 50 finished + 1 expansion; bodies 18) — no hand-typed totals.
- Free/Pro split stated everywhere it matters: shelf chips (Locked · Pro), previews, settings PRO facts, manual PRO ACCESS section.
- Locked-item previews render engine samples on a neutral body + `UNLOCK PRO — US$4.99` (film and body modals).
- `payhip/PocketRoll35-Pro-Activation-Guide.txt` (3.2 KB) is the delivery file: activation, one-device rule, refund + transfer policy, trademarks.
- Unified copy: `docs/store-copy.md` now carries the same numbers/steps as the guide and the app.

## P2 — store assets

- **Screenshots:** 9 real v65 product shots in `payhip/page-shots/` (finder with a real scene, shelf, locked-stock preview, bag, body preview, settings, manual, archive, contact sheet). Headless Chrome, phone viewport, app's own street sample as the sensor feed (no fake-device pattern in any shot).
- **Demo video:** `reels/demo-15s.mp4` (+ .gif) — ~15 s: real scene in finder → shutter → latent frames → darkroom → developed roll on the deck → locked Pro stock held on its UNLOCK PRO button. Rendered by `scripts/make-reels.mjs --only demo-15s`.
- **Payhip page audit (read-only, no store changes made):** price US$4.99 one-time ✓, unique-license-keys dependency documented ✓, trademark disclaimer ✓, no fake reviews ✓. **Stale items needing owner action:** page still says 15 films / 10 bodies (v42 numbers); delivery file is still the old 1 KB TXT (replace with the Activation Guide); an "On Sale" badge shows $4.99/$4.99 with no discount.

## Testing

All 26 suites green against the dev server (http://127.0.0.1:8123):
license-check **25/25** (fresh-browser gates, fabricated localStorage refused, signed credential
grants, offline grace, refund re-lock, tamper/expiry/wrong-product refusal, legacy migration) ·
migration-check **13/13** (v64 seed profile reads, exports and restores under v65 untouched —
IDB records, identity, favorites, first frame byte-for-byte, latent roll back in camera,
nothing demoted, journal + persisted options survive, backup round-trip, restore merge clean) ·
controls-check 68/68 · roll-check · medium · viewfinder · ae-lock · film-cal · cans · metadata ·
zip-pdf · usage · mobile · device-matrix · portrait-sheet · shutter-voice · shutter-merge ·
sound-smoke · export · features · storage-blob · deploy-surface · archive · waiting · backup · pwa.
Engine suites run entitled via `test/test-credential.mjs` (operator key, gitignored) — they test
Pro content as a buyer sees it, not by weakening the gate.

Boot-order fix verified: `verifyStoredLicense()` awaits before the first shelf/gear decision, so a
verified buyer's in-camera roll is no longer demoted to waiting on reload.

## Changed files (v65 commit 7d47d98 + follow-ups)

app.js · index.html · sw.js · licensing/license.js · licensing/server/worker.js (new) ·
camera/camera-manager.js · film/roll-manager.js · storage/backup.js · storage/current-roll.js ·
scripts/deploy-cloudflare.mjs · scripts/push-github-test.mjs · scripts/deploy-license-worker.mjs (new) ·
scripts/license-admin.mjs (new) · scripts/make-reels.mjs (demo-15s spec) ·
test/license-check.mjs (new) · test/test-credential.mjs (new) · test/migration-check.mjs (new) ·
test/controls-check.mjs · test/medium-check.mjs · test/viewfinder-check.mjs · test/ae-lock-check.mjs ·
test/roll-check.mjs · payhip/PocketRoll35-Pro-Activation-Guide.txt (new) ·
payhip/PocketRoll35-Pro-License-README.txt (deleted) · payhip/page-shots/* (new, 9) ·
docs/license-service.md (new) · docs/store-copy.md (updated)

## Deliverables

- `pocketroll-source-v65.zip` (123 entries; v64 zips untouched)
- `pocketroll-v65-production.zip` (served CF surface, markers verified)
- `pocketroll-github-test-65.zip` (served GH test surface, markers verified)
- Config/ops: `docs/license-service.md` (Worker env, KV keys, deploy + transfer + refund flows, build-mode separation)

## Open risks

1. Payhip page copy/delivery file stale (see P2) — owner action; no store config was changed.
2. One-device limit is activation-time only (KV); Payhip has no usage API — reuse after data
   clear is detectable only via re-activation attempts or support email.
3. 30-day credential expiry is an offline grace, not a subscription: a buyer offline >30 days
   re-verifies on next online contact (expected behavior, documented in the guide).
4. Signing key lives in Worker env + `scratch/license-key.json` (gitignored); rotation = regenerate
   pair + embedded constant + Worker secret together (deploy script refuses mismatches).
5. Migration proven against a seeded v64 baseline, not against live user devices; the seed is
   reproducible via `scratch/seed-v64.mjs`.
6. GitHub test repo is public by necessity (GH Free has no private-repo Pages); owner-key gates
   content, and the test surface carries a different BUILD/CACHE name by design.