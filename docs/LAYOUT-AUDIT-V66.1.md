# V66.1 GLOBAL LAYOUT AUDIT — REPORT

Audit of rendered layouts across Legacy / Day / Night / Retro. All measurements are automated
browser (headless Chromium) geometry reads — **simulator evidence**, not physical-device
evidence; physical-device acceptance remains an owner step (docs/RELEASE-GATES.md).

## 1. Method

- Rendered-rectangle measurement, never source reading alone: column rects, group unions,
  boundary deltas under content change, scroll/overflow witnesses on real DOM.
- Four suites added or extended (see docs/UI-LAYOUT-STANDARDS.md §7): geometry, stress,
  surface sweep, plus the existing 38-viewport device matrix per theme.
- Before/after screenshots per interface in `test/out/qbar-before-*.png` / `qbar-after-*.png`.

## 2. Structural problems found and root causes

| # | Problem | Root cause | Fix |
|---|---|---|---|
| 1 | Control bar visually unbalanced: FLASH/FOCUS/TIMER groups unevenly spaced, ISO pushed right | `.v4qrow` was flex; `.v4q{flex:1 1 0}` tracks plus `.v4qiso{min-width:74px; justify-content:flex-end}` and three `.v4qsep` flex items — five layout participants for four visual columns | `.v4qrow` → `grid repeat(4, minmax(0,1fr))`; ISO joins the grid centered; separators removed from markup |
| 2 | Dividers moved with content | `.v4qsep` were flex items between tracks | hairlines now pseudo-elements on column boundaries (`.v4q:not(:first-child)::before`, `.v4qiso::before`), inset 10px top/bottom as before |
| 3 | Long focus values could clip or displace | fixed 10.5px mono value in a shrinking column | `clamp()` sizes + condensed face (`PC Cond` 9px) at ≤360px and short-height media; ellipsis kept only as last guard |
| 4 | Icon+text stack left-aligned inside its column | `.qt{align-items:flex-start}` | `align-items:center` — the group centers as one unit |
| 5 | Retro carried its own ISO min-width/padding override | retro.css restated geometry instead of colour | retro override reduced to colour/border/padding; geometry inherited from the shared grid |
| 6 | Settings and Manual exit buttons (✕) invisible and unclickable although present in the DOM and in the accessibility tree | base `.closebtn` is `float:right`; `.shead` (settings) and `.manualcover` (manual) are `position:relative` with opaque grounds — CSS paint order puts positioned elements above floats, so the dark/cover ground painted over the ✕ and hit-testing returned the header | both close buttons positioned (`position:absolute` + z-index) in their sheet scope; the surface sweep now hit-tests the close control (`elementFromPoint` must return it), which is what caught both instances |

Cascade findings: retro rules are `[data-theme=retro]`-scoped and now colour-only; the
`@media (orientation:portrait) and (max-height:620px)` block sits **after** the narrow-width
media in the file and owns the short-viewport value sizing (cascade order documented in the
standards, §4.4). Legacy root untouched — its control architecture is production's own.

## 3. Results (all green unless stated)

- device-matrix: day 38/38, night 38/38, retro 38/38 clean, 0 probe errors.
- layout-geometry-check: day/night/retro × 390×844 & 320×568 — four equal columns
  (88.5/88.5/88.5/88.5 day-night, 90 retro, 71/72.5 at 320), group centering ≤0.01px,
  boundaries stable under body/timer/film change, touch 44–46px, no clipping, dock centered,
  retro counter group centered.
- layout-stress-check: 18 cameras × 3 themes, six longest film names × 3 themes, roll walked
  to its last frame (count 00 of 36), empty roll on a clean database — all hold.
- layout-surface-sweep: main + deck-roll + deck-bag + backroom + darkroom + develop + gallery
  + settings + manual + frame detail (+ retro EV in retro) × four interfaces — every sheet
  inside the viewport, no horizontal spill, no page scroll behind, close reachable, no page
  errors.

## 4. Registered limitations (pre-existing, not release regressions)

- `viewport-stress` 390×480 instrument spill: byte-identical on the pre-release baseline
  (worktree a891d08); registered in docs/RELEASE-GATES.md, outside §07's viewport list.
- Three retro long-name ellipsis cases: approved truncation; full names in detail pages.
- Gate-body profiles (Pro tier) unreachable on locked origins by design; their layouts were
  measured by direct state assignment in the stress suite.

## 5. Modified files (v66.1 layout window)

- `ui/v4.css` — control-bar grid rebuild, pseudo-element hairlines, clamp/condensed value
  typography, short-height media owns narrow sizing.
- `ui/retro.css` — retro override reduced to colour/border/padding; retro hairline colour.
- `index.html` — three `.v4qsep` spans removed.
- `app.js`, `sw.js`, `README-RUN.txt` — BUILD/CACHE marker `pocketroll-v66.1`.
- `test/layout-geometry-check.mjs`, `test/layout-stress-check.mjs`,
  `test/layout-surface-sweep.mjs` — permanent suites.
- `docs/UI-LAYOUT-STANDARDS.md` — this standard.

## 6. Visual QA

**Pass 1 (automated capture + reviewer inspection, headless simulator):** four interfaces at
320×568 and 430×932 (`test/out/qa1-<iface>-<width>.png`) plus 390×844 before/after pairs.
Findings:

- Control bar: four columns visually equal at every captured size; dividers evenly spaced;
  values whole (no ellipsis) at 320 with the condensed face; active/off states legible.
- Legacy at 320: production architecture intact (cream chassis, LED plate, strip, three-button
  dock), no V4 styling bleed.
- Retro at 320: chin group (EV dial + remaining-number + divider + FRAMES LEFT) reads as one
  centered unit; strip column separate and aligned.
- Observation for owner decision, unchanged in this window: on tall viewports the V4 island
  leaves a dark housing chin below the quick bar. Measured ownership at 390×844: `.vfcard`
  is `flex:1 1 auto` inside the column's flex stack and stretches to 607px while its content
  (stage 271.6px capped by the 4:3 box + 46px bar) ends at 329.6px — the 289px of dark ground
  below the bar belongs to the card itself, not to a spacer. It is consistent across
  Day/Night/Retro and part of the approved island identity ("the dark housing is the
  ground"); three resolutions exist for the owner — keep as-is, let the stage grow to fill
  (changes the viewfinder shape), or make the card content-sized and move the slack to the
  spacer (moves the dark gap between card and instrument). Resizing it would be a redesign,
  not a layout fix, so it is registered here rather than changed.
- Pass 2 (secondary surfaces, eight captures `test/out/qa2-<iface>-{settings,roll,gallery,framedetail}.png`
  for day and retro, reviewed in full): sheets fit and align in both skins; the 2×2 interface
  selector reads as one unit with the active tile ringed; deck legend, library tabs, archive
  stats and frame-detail meta grid all hold baseline alignment; no new structural defect.
  Pass 2 is also what surfaced problem 6 above — a component can render, measure and hit its
  rect correctly and still be invisible to the eye, which is why the sweep now hit-tests.
- Pass 3 (after any proportion decision) and the physical-device pass remain open; the
  device checklist lives in docs/RELEASE-GATES.md.