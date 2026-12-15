# POCKETROLL 35 four-interface release — owner gates & acceptance checklist

Release line: branch `release/four-interface`, commit `7da5add`, marker `pocketroll-v66.0`.
Stages already executed (simulator evidence only; see releases/v35/MANIFEST.txt):
A local acceptance · B test line https://huckn1900.github.io/pocketroll/ (live, verified) ·
C isolated CF preview of the SECURE production build:
**https://probe-mxof74xi.pocketroll35.pages.dev** (deployment 4830b6c7-5ac5-4b20-859e-c8183c814cfc,
marker pocketroll-v66.1). Earlier previews (probe-mxo8i3tg v66.0, probe-mxodo3pt,
probe-mxoeo8u9, probe-mxoeuvui) are superseded but kept for comparison.
Production https://pocketroll35.pages.dev is still the untouched v65.2 build.

## Gate 1 — real-device acceptance on the TEST line (owner)

Open https://huckn1900.github.io/pocketroll/ on a real phone (Android Chrome, iOS Safari,
and the installed PWA if you have it), portrait and landscape:

1. Boot: no white screen; camera image appears; counter reads FRAMES LEFT.
2. Settings → Interface: the 2×2 selector shows LEGACY / DAY / NIGHT / RETRO with preview
   swatches; switching changes only the interface — body, stock, roll, counter, EV survive.
3. Press the shutter once on each interface: exactly +1 frame each time; the film strip
   advances; no double capture.
4. Legacy interface: the production main screen (cream chassis, red DEVELOP plate,
   landscape right-rail dock) — this is the screen current users know.
5. Kill and reopen the app: same roll, same frames (persistence).
6. Offline (airplane mode): reopen — app boots from cache, no white screen.
7. Licence spot-check: a Pro stock/film shows LOCKED·PRO and refuses to load; free ones load.
8. Control bar on each interface: four equal columns, every icon+text group centered, values
   whole (no ellipsis) at the narrowest width your line serves; dividers evenly spaced.
9. Exit buttons: Settings and Manual ✕ are visible and tap-close on each interface.
10. Proportion decision for pass 3: the V4 island's dark housing chin below the quick bar
    (`.vfcard` flex slack, measured in docs/LAYOUT-AUDIT-V66.1.md §6) — keep as-is, let the
    stage grow to fill, or move the slack to the spacer. Then approve or hold Stage D.

The public test line has automation hooks disabled (production posture); shoot manually.
With `?key=<owner key>` appended once, the hooks (?autoshot=1&shots=N etc.) unlock on the
test line only.

## Gate 2 — real-device acceptance on the STAGE C preview (owner, optional but recommended)

The preview URL above serves the exact SECURE production build (BUILD_MODE='production':
no owner override, no dev hooks). Same checklist as Gate 1. This is the build Stage D would
promote; testing it now means Stage D carries no surprises.

## Gate 2V — V37 mobile structural repair acceptance (owner, real-phone screenshots)

The V37 brief (owner) forbade further local CSS patching and set seven structural repairs;
all are implemented on test main (commits dd7ea6c / 092213d / a878a45, BUILD/CACHE
pocketroll-v67) and verified on the test site and Stage C preview probe-mxp6ncrq
(verify-live ALL GREEN on the marker). Agent-side evidence: portrait-feed cross suite
(real 720x1280 MediaStream x 4 viewport heights x 4 interfaces, 16 screenshots),
strengthened geometry suite (retro counter group centred on both axes inside the orange
window; non-vacuous dock selector), device matrix day 38/38 clean, pwa offline PASS,
export stream==export, stress and sweep ALL GREEN. Details: docs/V37-MOBILE-REPAIR.md.

Owner acceptance requires REAL-PHONE screenshots of, held portrait:
1. each of the four interfaces' main screen — finder, plates, FRAMES LEFT, film strip and
   shutter all fully visible, nothing squeezed or covered;
2. Settings scrolled to the bottom — the exit control still on screen;
3. Retro main screen — "36 | FRAMES LEFT" centred inside the orange counter window;
4. Settings > Interface — the four row cards, selection state obvious.
Automated ALL GREEN is necessary but NOT sufficient (owner rule). Any screenshot that
disagrees with the simulator evidence is a defect to fix, not to document.

## Gate 3 — promote to production (owner approval, then agent executes)

Say "approve D" (or equivalent) and the agent will:
1. `git checkout` nothing — run `node scripts/deploy-cloudflare.mjs --token <cfat token>`
   from the release tree: it derives the file list from sw.js SHELL, rewrites
   BUILD_MODE to 'production' in memory, probes every file on a throwaway branch, uploads
   production, verifies per-file (200 + not-an-HTML-fallback + marker + production-mode +
   secret-free license.js), and drops stale deployments.
2. Re-verify live: `node scripts/verify-live.mjs https://pocketroll35.pages.dev pocketroll-v66.1`
   — one command covering the marker on app.js + sw.js, the css MIME and non-truncated
   content-length, and the four-interface boot probe (theme, root toggle, column grid).
   It must print VERIFY-LIVE: ALL GREEN before the release is called done.
3. Delete the Stage C probe deployment (or leave it until production verifies).

Stop-ship conditions (§23): user data inaccessible · Pro entitlement lost · Free bypass ·
camera will not start · photos will not save · develop fails · white screen · severe UI
regression · core export fails.

## Known limitations (accepted, not regressions)

- migration-check is red on both the release tree and the untouched production baseline:
  its v64 seed chamber (scratch/profile-seed) has drifted from the current storage schema,
  so it cannot judge either tree (on master the seeded roll never returns at all). User-data
  safety on this line is carried by backup-check / archive-check / storage-blob-check /
  roll-check, all green. Re-seeding the chamber is queued as a maintenance window.

- **viewport-stress 390×480 `instr-spill`**: at a 480px-tall viewport the instrument row is
  taller than its band and the band does not scroll internally. Verified identical on the
  v4.6.4 baseline (byte-for-byte same failure) — pre-existing, not introduced by this
  release; layout is not touched inside the release window.
- **Gate bodies on locked origins**: p67 (6×7) and ga645 (6×4.5) are Pro tier and no free
  120 film exists, so a locked origin cannot load them (by design, §14). Their legacy
  aspect layout is therefore an unlocked-environment / real-device check only.
- **Retro acceptance 14/17**: the 3 failures are the approved long-name ellipsis policy,
  identical to the v4.6.4 baseline.
- **Headless cache witnesses**: `caches.keys()` inside a fresh headless context can lag the
  worker; upgrade-path assertions use user-visible witnesses (offline boot marker,
  controller) instead.

## Rollback

scratch/ROLLBACK-PLAN.md (also copied into every release zip): production re-deploys from
tag `pre-upgrade-production` (088f01c) with the same script; test line re-pushes tag
`pre-upgrade-test`; no data-destructive rollback exists by design. Verified executable
again on the v67 line: a throwaway worktree of `master` (088f01c) passes
deploy-surface-check (27 SHELL entries / 14 page scripts), so the rollback source is
self-consistent and re-deployable through the same script.