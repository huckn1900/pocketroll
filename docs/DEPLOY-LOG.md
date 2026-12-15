# POCKETROLL 35 four-interface release — deployment log

Release tree: branch `release/four-interface`, head `2dc578b`, marker `pocketroll-v66.0`.
Production https://pocketroll35.pages.dev = untouched `pocketroll-v65.2` until Stage D.

## Stage A — RC (local, complete)

- Freeze: tags `pre-upgrade-production` (088f01c, = production master) and
  `pre-upgrade-test` (93e7037, = gh-test); tar backups in `scratch/backup-phase0/`.
- Integration branch built from production lineage; V4.6.4 preview tree folded in
  (commits fcf3bbc → a891d08 carry the V4.6.x refinement chain).
- All suites green on the final tree (see releases/v35/MANIFEST.txt): iface-switch 12/12
  pairs + reload, pwa-upgrade, migration, roll, features, pwa-check, worker-license 50/50,
  browser license, export, pdf-book 1/3/36, zip-pdf, deploy-surface, device matrix 3×38,
  retro acceptance 14/17 (3 = approved ellipsis-policy failures), engine neutrality
  (static zero-theme-references + dynamic identical print metadata across interfaces).

## Stage B — test line (live, complete)

Repo: huckn1900/pocketroll (public, GitHub Pages, single-branch preview convention).
Pushes (force to main = integration branch):

| commit | content | Pages build |
|---|---|---|
| 04245e7 | PWA upgrade suite + activate sweep fix | built |
| 7e0ae35 | storage safety (single-flight openDB, shell heal, migration never bare-opens) | built |
| 7da5add | migration fix (only pre-boot rolls count as history; getAll promise) | built |
| 2dc578b | owner gates doc | built |

Live verifications (headless Chrome probes, fresh profiles):
- marker `pocketroll-v66.0`, `ui/legacy.js` 200, four interfaces present.
- fresh visitor migrates to DAY (§10); storage writes verified (`shooting:1` in IDB);
  storageBroken false.
- offline reload boots the new build (pwa-upgrade suite witness).

## Stage C — CF preview of the secure production build (live, complete)

Command: `node scratch/cf-stage-c.mjs --token <cfat token>` (variant of
scripts/deploy-cloudflare.mjs: probe-branch deployment + per-file verification +
production-mode assertions, then stop; probe kept, production untouched).

- Preview URL: **https://probe-mxo8i3tg.pocketroll35.pages.dev**
  (deployment `5567dc6c-2ea4-4388-baaa-5038929a4a65`, branch `probe-mxo8i3tg`).
- All 31 SHELL files + sw.js verified 200 and not an HTML fallback.
- Served app.js carries `BUILD_MODE = 'production'` and marker `pocketroll-v66.0`.
- Served licensing/license.js contains no store secret (`prod_sk_` absent).
- Boot probe on the preview: four interfaces, legacy root + viewfinder subtree move,
  meta theme-color per interface, fresh visitor = DAY.

## Stage D — production promote (GATED, not executed)

Awaiting owner real-device acceptance (docs/RELEASE-GATES.md). On approval:
`node scripts/deploy-cloudflare.mjs --token <cfat token>` from the release tree, then
post-deploy verification (marker, interfaces, SW cache swap, offline boot) and the
final v36 deliverable zip. Stop-ship conditions: §23 list in RELEASE-GATES.md.