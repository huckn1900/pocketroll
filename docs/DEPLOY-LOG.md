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

## V66.1 layout stabilization window (test line + refreshed preview)

Owner addendum (global layout engineering & alignment audit) landed on the release branch
after Stage C; the test line and preview were refreshed, production untouched.

- Test line pushes (main): `8819b23` control-bar grid rebuild + v66.1 markers;
  `27383bd` layout-geometry suite; `f46c412` stress + surface-sweep suites + standards +
  audit report; `4a59f74` settings/manual exit-button paint-order fix + sweep hit-test.
- Live test site verified per push: BUILD `pocketroll-v66.1`, grid rule present, `v4qsep`
  gone, both close-button rules served.
- Suites on the window's tree: device-matrix day/night/retro 38/38 each;
  layout-geometry-check ALL GREEN; layout-stress-check ALL GREEN;
  layout-surface-sweep ALL GREEN incl. close-control hit-test; controls 68/68;
  iface-switch ALL GREEN; retro-acceptance 14/17 (registered approved ellipsis);
  pwa-check offline nav PASS; export-check stream == export 1920x1080;
  license-check 50/0; worker-license-check green; viewfinder-check 18 bodies 0 failures;
  features-check 0 FAIL; cans-check 51 cans 0 overflow/ragged/off-baseline;
  medium-check ALL GREEN (earlier archived 120 rolls not reclassified by the 35mm run,
  main screen does not scroll);
  e2e-live probe phase ALL GREEN on both the test line and the v66.1 Stage C preview
  (real free browser, no owner override, garbage code refused by the live service through
  the real UI). Activate/persist/offline/renew/second/revoke remain owner-run with the
  test key (scratch/e2e-key.txt), as designed.
- Live test-site boot probe, all four interfaces: theme/data-interface correct, legacy root
  toggles, BUILD `pocketroll-v66.1` served, and the control bar computes a four-column grid
  live (88.5px x4 day/night, 90px x4 retro).
- Refreshed Stage C preview: **https://probe-mxodo3pt.pocketroll35.pages.dev**
  (deployment `c2fe3ed3-76c2-4505-9a84-aa1ab633786c`, branch `probe-mxodo3pt`),
  production-mode build, marker `pocketroll-v66.1`, all SHELL files 200, license.js
  secret-free. The earlier v66.0 preview (`probe-mxo8i3tg`) is superseded but kept.

## Regression scope, v66.0 (b6aa5fa) → v66.1 (e29bab6)

`git diff --name-only b6aa5fa..HEAD` = 13 files, and every one of them is in the changed
surface or the documentation: markers (README-RUN.txt, app.js BUILD, sw.js CACHE),
index.html (v4qsep removal + manual close-button rule), ui/v4.css + ui/retro.css
(control-bar grid, close-button paint order), three new test suites, four docs.
The protected dirs — camera/, film/, licensing/, storage/, assets/, scripts/ — show
ZERO changed files, so the photographic engine, film/camera data, licence chain,
storage schema and deploy scripts are byte-identical to the v66.0 tree whose full
inventory was green (releases/v34 + v35 manifests); those suites inherit that green
and were spot-re-checked anyway (pwa, export, license, viewfinder, features, cans).
The changed surface is covered by the layout window's own suites (device-matrix,
geometry, stress, surface-sweep with close hit-test, controls, iface-switch,
retro-acceptance) plus visual QA passes 1–2.

Read against production master (088f01c, v65.2) the same HEAD also carries the whole
v66.0 integration surface — storage/*.js, film/roll-manager.js, ui/legacy.js,
camera/viewfinder.js, camera/self-timer.js, server.mjs, scripts — which is the approved
release scope recorded in the v34/v35 manifests, not new drift; the v66.1 window's scope
remains the thirteen-file claim above. One clarification for anyone diffing against
master: the legacy root's markup was restructured in v66.0 for twin-root rendering
(display:contents root, #vfStage subtree move); its parity is behavioural — verified by
the iface-switch suite and the legacy boot probes — not byte-identical.

## Stage D — production promote (GATED, not executed)

Awaiting owner real-device acceptance (docs/RELEASE-GATES.md). On approval:
`node scripts/deploy-cloudflare.mjs --token <cfat token>` from the release tree, then
post-deploy verification (marker, interfaces, SW cache swap, offline boot) and the
final v36 deliverable zip. Stop-ship conditions: §23 list in RELEASE-GATES.md.