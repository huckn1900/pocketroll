# POCKETROLL 35 — UI LAYOUT STANDARDS

Permanent standard established by the V66.1 global layout engineering & alignment audit.
Every new or changed component must satisfy these rules; the regression suites named in §7
enforce them on every release. Functional tests passing is **not** release approval —
a component can be functionally correct and still fail visual acceptance.

## 1. Sizing model

1. **Intrinsic content sizing first.** A component's natural size comes from its content;
   fixed dimensions are reserved for physically meaningful parts (icons, LED numerals,
   film-strip cells, touch floors) — never used as a substitute for a working layout.
2. **Equal columns are grid, not flex.** Any row of peer columns uses
   `display:grid; grid-template-columns:repeat(N, minmax(0,1fr))`. Flex `1 1 0` tracks with
   independent min-widths (the old control bar) drift apart as content changes.
3. **`min-width:0` on every grid/flex child that contains text.** Without it, intrinsic text
   width breaks constrained layouts (overflow, sibling displacement).
4. **Long values are absorbed by typography or by an accurate compact label**, never by
   moving neighbours: responsive `clamp()` sizes, a condensed face at narrow viewports, or
   a declared short label. Ellipsis is the last guard, not the design.
5. **Separators live on column boundaries** as borders or pseudo-elements of the columns.
   A separator element that participates in layout (flex item, extra grid track) shifts the
   columns it sits between and must not be introduced.

## 2. Alignment and centering

1. **Center a group, not a wrapper.** Measure the union of the visible content (icon + text,
   number + divider + label) and compare its center with the container's content center.
   Tolerance 1–2 CSS px; optical adjustments must be documented here with a reason.
2. **Vertical alignment:** instrument rows align on baselines; interactive rows use
   `align-items:center`; form labels align to the first line of their field (baseline).
3. **Bottom navigation and dock side entries** center inside their half of the `1fr auto 1fr`
   grid; no fixed widths, no new layout tokens.
4. **Retro remaining-number + divider + FRAMES LEFT** is one visual group, centered as a unit.

## 3. Touch and legibility floors

1. Interactive controls in the primary chrome: **≥44px** hit height.
2. Secondary surfaces: informational floor 24px; anything below is reported, not shipped
   silently.
3. Smallest rendered text 8px, reserved for structural micro-labels (column keys, edge印);
   prose never goes below the type scale tokens (`--fs-micro` … `--fs-page`).

## 4. Spacing, safe areas, scroll

1. Spacing uses the existing tokens and clamps (`--gap`, `clamp(…)`); ad-hoc pixel margins
   between peers are forbidden.
2. Safe areas: `env(safe-area-inset-*)` on the fixed dock and body padding only; sheets never
   paint under a notch.
3. **Scroll containers are explicit.** One axis per container (`overflow-x:auto` on the deck
   track, `overflow-y:auto` on deck pages); a page that scrolls behind an open sheet is a
   defect. The main camera page must never scroll (`scrollHeight == innerHeight`).
4. Responsive breakpoints are declared once per concern (short-height media, narrow-width
   media) and later in the file than the rules they tighten — cascade order is part of the
   contract (see the v66.1 lesson: a short-height media silently overrode a narrow-width
   rule placed earlier).

## 5. Modals and overlays

1. A sheet fits the viewport: `top >= 0`, `bottom <= innerHeight`, close control reachable.
2. No horizontal overflow inside a sheet except declared scroll containers and approved
   truncation.
3. Fixed docks and overlays never cover essential controls; overlap is asserted on visible
   descendants, not on parent boxes.

## 6. Theme and cascade isolation

1. **Legacy keeps its production architecture.** `#ifaceLegacy` markup and rules are not
   restyled to match V4; shared structure applies to Day/Night/Retro only.
2. **Retro styling is scoped** to `[data-theme=retro]` and never touches Day/Night geometry;
   Day and Night share the `ui/v4.css` base without theme-conditional geometry.
3. No conflicting `!important` wars; no obsolete inline dimensions left behind by interface
   switching; JavaScript-generated dimensions are written only through the renderer that owns
   the component.
4. Removing a rule is part of fixing a layout: dead separators, dead min-widths and dead
   right-align overrides were deleted with the v66.1 control-bar rebuild, not left commented.

## 7. Regression suite (release gate)

| Suite | Proves |
|---|---|
| `test/device-matrix.mjs` (day/night/retro) | 38 viewports: no scroll, no overflow, deck/gallery/settings fit, tap & type floors |
| `test/layout-geometry-check.mjs` | four equal columns, group centering ≤2px, stable boundaries under content change, touch floor, no clipping, dock centering, retro counter group |
| `test/layout-stress-check.mjs` | every camera profile, the six longest film names, a roll walked to its last frame, and an empty roll on a clean database |
| `test/layout-surface-sweep.mjs` | every secondary surface (deck pages, backroom, darkroom, develop, gallery, frame detail, settings, manual, retro EV) fits in all four interfaces |
| `test/retro-acceptance.mjs` | retro interface acceptance incl. documented ellipsis cases |
| `test/viewport-stress.mjs` | extreme viewports; the 390×480 instrument spill is a registered pre-existing limitation |

Before/after screenshots for any layout change live in `test/out/` and are referenced by the
release manifest. Approved visual references for all four interfaces are captured per release
into `releases/vN/evidence/`.

## 8. Intentional differences (documented, not defects)

- Legacy control architecture differs from the V4 quick bar by design (production screen).
- Retro chin counter is a grid (`58px minmax(0,1fr)`); Day/Night instrument band is not.
- Three retro long-name ellipsis cases are approved truncation; full names live in the
  detail pages.