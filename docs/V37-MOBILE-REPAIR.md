# V37 — Mobile Layout Structural Repair (owner brief, v67)

Baseline: v36 deliverable (release/four-interface @ dd7ea6c lineage). Rule from the owner:
no more local CSS patches — structural fixes only. Photographic engine, film parameters,
user data and licensing are untouched by every change below (protected dirs byte-identical).

## 1 · Legacy structural layout (portrait feed cannot squeeze or cover anything)

The legacy root was a flow stack with a fixed-position dock and a JS vertical budget
(`finderSlack`) that let a portrait sensor grow the glass until the plates, the film strip
or the shutter dock fell under the dock or off-screen. It is now a **viewport-locked grid**
(`#ifaceLegacy` portrait block in index.html):

- rows: head / finder `minmax(0,1fr)` / status / strip / develop / dock — the finder row is
  the only flexible one; every other row owns its intrinsic height;
- the dock is an **in-flow row**, not a fixed overlay, so it can neither be covered nor cover;
- the stage fills the finder row (`height:100%`) and the engine's contain draw letterboxes
  the feed inside it; `legacyLive()` in app.js stands the JS vertical budget down while the
  legacy root is live, so nothing fights the grid;
- `grid-template-columns:minmax(0,1fr)` stops the strip's 36-frame min-content from
  blowing the track open (this was the 3721px overflow the first probe caught).

Evidence: `test/portrait-feed-cross.mjs` legacy cases (720×1280 stream injected through
`window.__vfVideo`): zones disjoint, dock on screen, glass inside housing, no scroll, at
390×640/740/844/932. Screenshots `test/out/portrait-cross/legacy-*.png`.

## 2 · Settings exit navigation

The close button was `position:absolute` inside the scrolling sheet — it travelled away with
the content. It now lives in a **zero-height sticky rail** (`.setnav`, v4.css) pinned to the
scrollport: visible at any scroll depth, no layout shift, own circular chip for legibility.
Cross-suite asserts the rail is on screen after scrolling settings to the bottom, in all
four interfaces.

## 3 · Retro counter centring

`36` + divider + `FRAMES LEFT` is now one group centred **on both axes inside the orange
window**: `place-content:center` on `.v4count`, the label kept on a single line (nowrap +
tighter tracking so it cannot wrap into the old two-line block), and the geometry suite
measures the group's union against the window's centre on X and Y (the previous check
unioned dial+counter against the whole `.retro-reading` host — trivially centred, measuring
nothing; fixed per owner item 6).

## 4 · Interface picker redesign

The colour-bar-plus-dot tiles are gone. The picker is now four **full-width row cards**:
mode name in condensed caps, one mono line of character text, and a check ring in a right
rail; selection inverts the whole row in the accent (the app's established selection
vocabulary). Class name `.segopt` kept so bindings and aria sync are untouched.
Screenshot: `scratch/shot-cards.png` (evidence copy in releases/v37).

## 5 · Four-mode alignment / whitespace / sizing / crop / weight pass

- Cross matrix (4 modes × 4 heights, portrait feed) green: no scroll, no sideways overflow,
  glass inside housing, v4 control bar four columns, island on screen.
- Retro portrait: the instrument bay no longer stretches with a dead void — the leftover
  height is distributed as section spacing (`#v4col` `justify-content:space-between` with
  content-sized card and bay). The device matrix's viewfinder-whitespace check
  (`cardH − stageH − qrowH ≤ 8`) failed 24/38 when the card was stretched to absorb the
  leftover on landscape feeds, so the card stays content-sized; on a real portrait feed the
  column is already full and the spacing collapses to the column gap.
- Legacy: see §1; the develop button row collapses to zero when hidden without leaving a
  double gap (margins come from `> * + *`, hidden elements contribute nothing).
- Registered, not defects: the three retro ellipsis labels (owner-known), gate-body
  locked origins, and the V4 island chin proportion (owner decision, three options
  quantified in docs/LAYOUT-AUDIT-V66.1.md §6). The 390×480 instrument spill is now
  closed structurally: the instrument band takes a scroll valve at ≤500px portrait
  (overflow-y:auto), so viewport-stress passes its fallback-scroll step; at that extreme
  height the glass stays budget-sized (≈70px) because the fixed furniture consumes the
  column — inherent to ultra-short viewports, and the page scroll valve covers it.

## 6 · Test-methodology repairs

- `layout-geometry-check`: retro counter check now measures the group inside `.v4count` on
  both axes; dock side-entry check queries `.dockrow .sidebtn, .v4island .v4side` and
  **fails on an empty list** (the old selector matched nothing in v4 themes, so
  `every()` over `[]` passed vacuously).
- New `test/portrait-feed-cross.mjs` (item 7): injects a real portrait MediaStream
  (canvas captureStream 720×1280) via the `window.__vfVideo` hook exposed by
  `camera/camera-manager.js`, then asserts the structural guarantees above per
  theme × height and writes 16 screenshots for the evidence pack.

## 7 · Acceptance

Automated ALL GREEN is necessary but **not sufficient**: the owner's real-phone screenshots
remain the acceptance gate (RELEASE-GATES.md Gate 1). The cross suite's screenshots are
simulator evidence only.