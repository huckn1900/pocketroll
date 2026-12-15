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

- two equal 50% zones (`grid-template-columns:minmax(0,1fr) minmax(0,1fr)`);
- left zone: the numeral, `700 italic` condensed, `font-variant-numeric:tabular-nums`
  (so 36 / 29 / 18 / 09 / 01 / 00 never shift the layout — measured width spread ≤1.5px),
  centred both axes inside its zone;
- right zone: FRAMES / LEFT as two left-aligned tracked lines forming one group, the
  group centred in the zone; numeral and group share one horizontal centre line
  (measured offset ≤4px at 390×844 and 320×568);
- divider: 1px champagne rule on `.cmeta`'s left edge, `height:65%`, vertically centred;
- face: burnt-orange radial with an inset top shadow (recessed feel), champagne 1px
  hairline border inside a 2px dark outer outline (`box-shadow:0 0 0 2px #201810`);
- ink: warm cream `#f6ecd7`;
- the single-line `36 | FRAMES LEFT` layout is gone; no hardcoded offsets anywhere —
  every alignment comes from the grid/flex laws above.

Superseded: the V37 "whole counter centred as one unit inside the window" rule.
`test/layout-geometry-check.mjs` now asserts the V38 plate law instead (numeral centred
in the left zone, label group on the same centre line, divider present) at both viewports.

## 02 · Settings exit — real top navigation bar

`index.html` (`.setnav` now a flex bar: SETTINGS title + orange `DONE ×`; the old
zero-height sticky rail and floating close button are deleted; the former dark `.shead`
title block is gone — the nav carries the title) + `ui/v4.css`:

- `#settingsModal .sheet` becomes `display:flex; flex-direction:column; overflow:hidden;
  padding:0` — the nav owns its layout space above the scrollport;
- `.setbody` is the only scrolling region (`flex:1; min-height:0; overflow-y:auto`),
  with its own safe-area bottom padding; the nav keeps `env(safe-area-inset-top)`;
- `DONE ×`: brand orange (`--red`) on cream ink, `min-width:84px; min-height:44px`
  (hit area ≥44×44 measured), `data-close` → returns straight to the camera main screen;
  settings persist across open/close (verified per theme);
- the exit never overlaps a row or switch: rows scrolled past above the scrollport report
  unclipped rects, so the overlap assertion clips row rects to the body box first —
  with the bar layout, visible-slice overlap is 0 at top/mid/bottom on all four themes;
- retro's dark sheet bar needed a title-ink override (`[data-theme=retro] .setnav-t` →
  `--on-dark`); day/night/legacy keep `--v4-ink`.

## 03 · Acceptance evidence (headless simulator; real-phone shots remain the owner's)

`test/v38-check.mjs` — 133 checks, all green:

- counter plate geometry + zoom shot; numeral centred in left zone; 50/50 zones;
  divider ≈65% of inner height; two left-aligned lines sharing the numeral's centre line;
  tabular figures; italic face;
- digit states 36 / 18 / 09 / 01 / 00 (fresh roll per state via IndexedDB wipe):
  readings correct, numeral box width spread ≤1.5px, plate height spread ≤1px;
- settings top/mid/bottom on all four themes: DONE on screen, ≥44×44, centre-point hit
  test passes, zero clipped-row overlaps, body scrolls; DONE closes to main; theme persists;
- widths 320 / 360 / 390 / 412 / 430: no horizontal overflow, numeral and label zone never
  touch, label lines stay one line each and inside the plate, exit visible + hittable.

Screenshots in `test/out/v38/` (counter-zoom, count-36/18/09/01/00, set-<theme>-top/mid/bottom,
set-bottom-320/430). Regression re-run after the change: layout-geometry ALL GREEN,
device-matrix retro 38/38 clean, portrait-feed-cross 16/16 ALL GREEN (its settings-exit
check now targets the new bar), layout-surface-sweep ALL GREEN, iface-switch-check 12/12 +
reload ALL GREEN, pwa-check offline PASS on the v68 cache.

## 04 · Deployment state

BUILD/CACHE = `pocketroll-v68` (bumped together per invariant). Test site + CF preview
carry v68; **production pocketroll35.pages.dev untouched** (owner gate). Verify with
`node scripts/verify-live.mjs <url> pocketroll-v68`.