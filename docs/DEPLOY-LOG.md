# POCKETROLL 35 four-interface release — deployment log

Release tree: branch `release/four-interface`, head `2dc578b`, marker `pocketroll-v66.0`.
Production https://pocketroll35.pages.dev = untouched `pocketroll-v65.2` until Stage D.

## Stage D — production promotion (v68.4, owner-confirmed)

Owner said "确认走生产". `node scripts/deploy-cloudflare.mjs` promoted the v68.4 tree
(commit 4034b1e product bytes; CSS links `?v=68.4`) to production; the script re-verified all
31 SHELL entries + sw.js at 200 with non-DOCTYPE bodies and dropped 14 stale deployments.
Post-deploy verification, all green: `verify-live https://pocketroll35.pages.dev
pocketroll-v68.4` ALL GREEN (boot + marker); `/sw.js` CACHE = pocketroll-v68.4; `/app.js`
BUILD = pocketroll-v68.4; root `/` index carries both `?v=68.4` stylesheet links; `ui/v4.css`
and `ui/retro.css` served bytes equal the HEAD blobs (an apparent length mismatch during the
check was a PowerShell codepage decoding artifact, not drift — the first-difference scan
showed the live em-dash vs a mis-decoded look-alike at byte 17).
Rollback if ever needed: redeploy `master@088f01c` (v65.2) with the same script; it
re-verified self-consistent at freeze time and in the v38 window.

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

## V38 window (owner brief: retro plate rebuild + settings top bar)

- v68 committed `100e28f` and pushed to test main; BUILD/CACHE bumped together.
- Test site https://huckn1900.github.io/pocketroll verify-live ALL GREEN on pocketroll-v68;
  Stage C preview **https://probe-mxpbk85s.pocketroll35.pages.dev** (deployment 9e376846,
  branch probe-mxpbk85s) ALL GREEN; SW CACHE v68 + plate-law CSS + nav-bar CSS strictly
  content-matched on both surfaces; production pocketroll35 untouched (owner gate).
- Regression after the change: layout-geometry ALL GREEN (retro law updated to the V38
  plate), device-matrix retro 38/38 clean, portrait-feed-cross 16/16 ALL GREEN,
  layout-surface-sweep ALL GREEN, iface-switch-check 12/12 + reload, pwa-check offline
  PASS, v38-check 133/0.

## V37 mobile structural repair (v67)

- Commits dd7ea6c (legacy structural grid, sticky settings exit rail, retro counter
  centring, interface row cards) and 092213d (retro bay void fix, geometry methodology
  repairs, portrait-feed cross suite, V37 repair doc) on test main.
- Refreshed Stage C preview: **https://probe-mxp6ncrq.pocketroll35.pages.dev**
  (deployment 29c6686e-57e0-4503-a264-9b763b59bdaf, branch probe-mxp6ncrq), marker
  pocketroll-v67; verify-live ALL GREEN on the preview and on the test site.
- New regression surface: test/portrait-feed-cross.mjs (real 720x1280 MediaStream via the
  window.__vfVideo hook, 4 heights x 4 modes, 16 screenshots) ALL GREEN; layout-geometry
  suite strengthened (retro counter both axes inside the window; non-vacuous dock
  selector); stress and sweep re-run ALL GREEN after the retro layout change;
  retro-acceptance unchanged at 14/17 (the three registered ellipsis labels).
- Engine-internal suites re-run on the v67 tree rather than carried over: ae-lock
  (failures []), film-cal (all green), shutter-voice, camera-diff (vignette/softness/
  rectilinear all PASS) — camera-diff needed two methodology repairs: a boot poll for the
  state.rollId witness instead of a fixed 3.6s sleep (a cold headless boot races it), and
  the base URL must carry NO trailing slash (the harness appends /index.html; a trailing
  slash makes //index.html 404 and every body loads nothing). probe-grain-inline is a
  page-side helper for test/grain-cal.html (grain-cal-check covers it), not a node suite.
- Full-suite sweep on the v67 tree completed: viewfinder-check (18 bodies, 0 failures),
  mobile-check, cans-check (51 cans, no overflow/ragged/off-baseline), medium-check,
  metadata-check, zip-pdf-check, pdf-book-check (every frame page rasterised, ink ratio
  asserted), portrait-sheet, shutter-merge, sound-smoke (8 paths), usage-check — all exit 0.
  Supporting carry evidence: `git diff 8e66ad3..HEAD -- camera/ film/` shows only the
  3-line `window.__vfVideo` test hook in camera-manager.js, nothing else.
- Refreshed Stage C preview after the band-valve commit: **https://probe-mxp951t5.pocketroll35.pages.dev**
  (deployment 5c53193c-1764-4ac8-9449-d72cc8c748c7, branch probe-mxp951t5); valve css and
  marker verified live; verify-live ALL GREEN.
- Refreshed Stage C preview after the retro fix: **https://probe-mxp8dwjm.pocketroll35.pages.dev**
  (deployment c5d37471-a93a-4b16-8d47-df314817441f, branch probe-mxp8dwjm); retro.css
  space-between fix confirmed live on both surfaces by strict content match; verify-live
  ALL GREEN on that preview (marker pocketroll-v67).
- Live license gate verified without the owner key: `e2e-live.mjs probe` ALL GREEN on both
  the v67 preview and the test site (free browser boots, no owner override on production
  builds, garbage code refused by the LIVE Payhip service through the real UI);
  license-check suite also exit 0 against the preview's production build.
- Data-safety suites on the v67 tree: backup-check, archive-check, storage-blob-check,
  roll-check ALL GREEN, worker-license 50/0. migration-check was RED on the v67 tree AND on
  the untouched master baseline (v65.2, failure even earlier: the seeded chamber roll never
  returns) — the scratch/profile-seed v64 chamber had drifted from the current storage
  schema. The chamber was re-seeded from the v64 tree (a1c4c95, worktree with server.mjs
  copied in, seed-v64.mjs re-run, seed-state.json regenerated) and the suite is now
  ALL GREEN on the v67 tree: the v64 dataset reads, exports and restores untouched. The
  regression matrix is fully green apart from the three registered retro ellipsis labels.
- Regression closure post-V37: device matrix day/night/retro 38/38 clean each (the first
  retro run failed 24/38 on the viewfinder-whitespace check when the card was stretched to
  absorb leftover height — fixed by distributing leftover as section spacing instead,
  ui/retro.css); pwa offline PASS; export stream==export; license E2E (F1–F4 offline/online/
  dead-key paths) exit 0; features capture suite (autoshot/date stamp/contact sheet) exit 0;
  cross suite re-green after the retro fix; geometry, stress, sweep, iface-switch, controls
  green. The v67 tree has now passed the full regression matrix end to end.
- Production pocketroll35 still v65.2, untouched; Stage D remains owner-gated.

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
  deploy-surface-check ok (31 shell entries, 15 page scripts; index.html scripts ⊆ SHELL,
  every SHELL entry on disk, sw.js explicitly uploaded);
  e2e-live probe phase ALL GREEN on both the test line and the v66.1 Stage C preview
  (real free browser, no owner override, garbage code refused by the live service through
  the real UI). Activate/persist/offline/renew/second/revoke remain owner-run with the
  test key (scratch/e2e-key.txt), as designed.
- Live test-site boot probe, all four interfaces: theme/data-interface correct, legacy root
  toggles, BUILD `pocketroll-v66.1` served, and the control bar computes a four-column grid
  live (88.5px x4 day/night, 90px x4 retro).
- Refreshed Stage C preview: **https://probe-mxof74xi.pocketroll35.pages.dev**
  (deployment `4830b6c7-5ac5-4b20-859e-c8183c814cfc`, branch `probe-mxof74xi`),
  production-mode build, marker `pocketroll-v66.1`, all SHELL files 200, license.js
  secret-free. Earlier previews (probe-mxo8i3tg v66.0, probe-mxodo3pt, probe-mxoeo8u9,
  probe-mxoeuvui) are superseded but kept.
- Asset MIME defect found and fixed on this window: the deploy scripts' MIME map lacked
  `css` and `webp`, so CF stored those blobs as `application/octet-stream` +
  `X-Content-Type-Options: nosniff`, which makes Chromium refuse the stylesheet and the
  grain texture while node fetch tolerates it (the page renders unstyled in a real browser).
  CF asset blobs are content-addressed and immutable, so fixing the map alone was not
  enough: a `v66.1b` marker comment was appended to ui/v4.css and ui/retro.css and one
  trailing byte to assets/retro-grain.webp to force fresh blobs under the corrected
  `text/css` / `image/webp` metadata. `scripts/verify-live.mjs` (new) now asserts the
  served MIME and a non-truncated content-length, so this class cannot pass silently on
  any line; both the test site and the refreshed preview verify ALL GREEN with it.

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