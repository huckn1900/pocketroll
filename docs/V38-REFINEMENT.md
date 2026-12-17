# POCKETROLL 35 — V38 UI Final Refinement (change report)

Baseline: v37 (`4eb9eab` … `819a614` window). Scope per owner brief: **only two surfaces**.
Legacy mode, the interface picker, day/night mains, viewfinder, flash/focus/timer/ISO,
camera/film shelves, EV dial, film strip, shutter island, engine, film parameters,
storage and licensing are untouched by this window (git diff proves it: only index.html,
ui/retro.css, ui/v4.css, app.js BUILD line, sw.js CACHE line, and test files changed).

## 01 · Retro FRAMES LEFT plate — rebuilt to the reference image

`ui/retro.css` (the `[data-theme=retro] .v4count` block) + `index.html` markup
(`.k` now holds two `.kl` lines). The plate keeps its outer position and size
(`min-height:60px`, same bay slot); the internals were rebuilt:

- v68.2 final law (owner real-phone round, clarification answer "numeral + label group
  centred as one unit in the plate"): the plate is a centred flex row — the numeral
  (`700 italic` condensed, `font-variant-numeric:tabular-nums`, so 36 / 29 / 18 / 09 / 01 /
  00 never shift the layout — measured width spread ≤1.5px), the divider and the two-line
  FRAMES / LEFT group (left-aligned tracked lines, one group) form ONE cluster centred
  horizontally in the plate with equal side margins; numeral and group share one horizontal
  centre line (measured cluster-centre offset ≤3px, centre-line offset ≤4px at 390×844 and
  320×568);
- divider: 1px champagne rule on `.cmeta`'s left edge, `height:72%` (v68.3 fill pass; the
  V38 brief's 65% was superseded by the owner's "fill the plate" instruction), vertically
  centred; numeral face `clamp(36px,11vw,52px)` italic, label lines `clamp(12px,3.6vw,16px)`
  so the cluster fills the plate instead of floating small inside it;
- face: burnt-orange radial with an inset top shadow (recessed feel), champagne 1px
  hairline border inside a 2px dark outer outline (`box-shadow:0 0 0 2px #201810`);
- ink: warm cream `#f6ecd7`;
- the single-line `36 | FRAMES LEFT` layout is gone; no hardcoded offsets anywhere —
  every alignment comes from the grid/flex laws above.

Superseded: the V37 "whole counter centred as one unit inside the window" rule and the V38
initial two-zone reading of the reference (owner clarification chose whole-cluster centring).
`test/layout-geometry-check.mjs` now asserts the cluster law (cluster centre on the plate
centre, label group on the numeral centre line, divider present) at both viewports.

## 02 · Settings exit — real top navigation bar

`index.html` (`.setnav` now a flex bar: SETTINGS title + orange `DONE ×`; the old
zero-height sticky rail and floating close button are deleted; the former dark `.shead`
title block is gone — the nav carries the title) + `ui/v4.css`:

- `#settingsModal .sheet` becomes `display:flex; flex-direction:column; overflow:hidden;
  padding:0` — the nav owns its layout space above the scrollport;
- `.setbody` is the only scrolling region (`flex:1; min-height:0; overflow-y:auto`),
  with its own safe-area bottom padding; the nav keeps `env(safe-area-inset-top)`;
- `DONE` (v68.1 redesign after the owner called the first cut crude): brand pill — orange
  gradient face, cream condensed type, inset circular ✕ badge, `min-width:92px;
  min-height:44px` (hit area ≥44×44 measured), pressed state, `data-close` → returns
  straight to the camera main screen; settings persist across open/close (verified per theme);
- the exit never overlaps a row or switch: rows scrolled past above the scrollport report
  unclipped rects, so the overlap assertion clips row rects to the body box first —
  with the bar layout, visible-slice overlap is 0 at top/mid/bottom on all four themes;
- retro's dark sheet bar needed a title-ink override (`[data-theme=retro] .setnav-t` →
  `--on-dark`); day/night/legacy keep `--v4-ink`.

## 03 · Acceptance evidence (headless simulator; real-phone shots remain the owner's)

`test/v38-check.mjs` — 132 checks, all green:

- counter plate geometry + zoom shot; numeral + divider + label cluster centred in the
  plate (equal side margins); divider ≈65% of inner height; two left-aligned lines sharing
  the numeral's centre line; tabular figures; italic face;
- digit states 36 / 18 / 09 / 01 / 00 (fresh roll per state via IndexedDB wipe):
  readings correct, numeral box width spread ≤1.5px, plate height spread ≤1px;
- settings top/mid/bottom on all four themes: DONE on screen, ≥44×44, centre-point hit
  test passes, zero clipped-row overlaps, body scrolls; DONE closes to main; theme persists;
- widths 320 / 360 / 390 / 412 / 430: no horizontal overflow, cluster keeps its inner gap,
  label lines stay one line each and inside the plate, exit visible + hittable.

Screenshots in `test/out/v38/` (counter-zoom, count-36/18/09/01/00, set-<theme>-top/mid/bottom,
set-bottom-320/430). Regression re-run after the change: layout-geometry ALL GREEN,
device-matrix retro 38/38 clean, portrait-feed-cross 16/16 ALL GREEN (its settings-exit
check now targets the new bar), layout-surface-sweep ALL GREEN, iface-switch-check 12/12 +
reload ALL GREEN, pwa-check offline PASS on the v68 cache.

## 04 · Owner real-phone round (v68.1 / v68.2)

Three complaints from the owner's device, all closed:

1. **legacy viewfinder too small** — the feed-following window law had excluded legacy, and
   a `width:100%!important` rule in `ui/v4.css` overrode any inline sizing. Now a legacy
   portrait branch in `app.js` fits the glass to the feed's shape inside the row height the
   viewport grid leaves (column width capped too), the dead letterbox is gone, and the glass
   hugs the feed like the other three interfaces; the `!important` pair is dropped so the fit
   wins. Gate bodies follow the feed in legacy portrait (the window is the live viewfinder);
   the print-ratio law still governs the v4 interfaces.
2. **settings exit too crude** — DONE redesigned as the brand pill described in §02.
3. **counter not centred** — clarified with the owner as whole-cluster centring (§01).

The same bump family (`pocketroll-v68.1` → `v68.2`, BUILD and CACHE together) also forces
cached phones to drop the stale cache-first CSS that made DONE render unstyled on the device.

Test-harness fix found the same round: `test/e2e-live.mjs` probe failed with a bare
`null.click()` because its persistent profile carried legacy, where the v4 island's
`#openBackroom` does not exist. `openSettings` is now interface-aware (v4 island: BACKROOM →
`brSettings`; legacy head: `#openSettings` straight to the sheet) and every click goes through
a named `clickId`. Probe ALL GREEN on legacy profile, fresh-day profile, test site and preview.

## 05 · Deployment state

BUILD/CACHE = `pocketroll-v68.2` (bumped together per invariant). Test site + CF preview
probe-mxplqnzs carry v68.2; **production pocketroll35.pages.dev untouched** (owner gate).
Verify with `node scripts/verify-live.mjs <url> pocketroll-v68.2`.