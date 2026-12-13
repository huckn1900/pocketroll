# V4.5 Secondary Surface Inventory (Phase A)

Every secondary surface, how it opens, which spec section governs it, and what the
before-screenshots (test/out/v45-before-*.png, 390×844 Day) show today.

| Surface | Container id | Open hook | Spec | Before shot |
|---|---|---|---|---|
| Backroom sheet | #backroomModal | ?page=backroom / #openBackroom | §3 | v45-before-backroom.png |
| Darkroom sheet | #darkroomModal | ?page=darkroom / #openDarkroom | §3 | v45-before-darkroom.png |
| Camera Bag (deck page 2) | #deckModal | openDeck('camera') / ?page=camera | §4 | v45-before-bag.png |
| Film Roll (deck page 1) | #deckModal | openDeck('roll') / ?page=roll | §5 | v45-before-rolldeck.png |
| Film preview | (deck/preview page) | ?preview=<film id> | §6 | v45-before-filmpreview.png |
| Develop Roll | #developModal | ?page=develop / #developMain / #drDev | §8 | v45-before-develop.png |
| Film Archive | #galleryModal | ?page=gallery / #drArch | §9 | v45-before-gallery.png |
| Roll viewer | inside #galleryModal | openRoll(r) | §10 | v45-before-rollviewer.png |
| Frame Detail | #frameModal | openFrame(r,i) / openFrameDetail(src) | §11 | v45-before-framedetail.png |
| Shooting Journal | #journalBlock / #journalRollCtl | inside deck + roll viewer | §12 | (inside rolldeck shot) |
| Settings | #settingsModal | ?page=settings / #brSettings | §13 | v45-before-settings.png |
| User Manual | #manualModal | ?page=manual / #openManual | §14 | v45-before-manual.png |
| Export (ZIP/JSON/PDF/sheet) | roll viewer actions | buttons inside viewer | §15 | (inside rollviewer shot) |

## Shared layer (ui/v4.css, added this phase)
.v4head / .v4seclab / .v4hr / .v4btn(.primary/.ghost/.danger) / .v4field / .v4empty /
.v4note / .v4chipstate — one language for heads, section labels, dividers, buttons,
fields, empty states and status chips, on the existing V4 tokens so Day and Night stay
complete by construction. Containers round 12px, controls 8px, dividers square hairlines.

## Known issues to fix in B–D (from owner spec + code audit)
- Backroom/Darkroom entries carry static prose instead of live data (§3): Camera →
  selected model; Film Roll → stock + exposures left; Develop → exposed count / state;
  Archive → archived roll + frame counts.
- Deck roll page forces journal form + roll management + legend above the film library
  (§5): reorder to summary → library → filters/search → journal disclosure → secondary
  management (Open Back Door with its destructive warning).
- Film preview: samples first, one persistent primary action, never silent-load (§6).
- Develop: four-stage presentation must reflect real processing state; all six roll
  states addressed (§8).
- Archive: favOnly applies in All Frames only while the control shows elsewhere (§9);
  delete must move to secondary management; Backup+Restore group under Archive
  Management; Scan In Photo belongs to Lab Scans; undeveloped roll needs a Develop route.
- Roll viewer: metadata/notes/journal/export precede the photo grid (§10): reorder to
  title → compact meta → grid → journal/management → grouped export menu.
- Frame Detail: history entry pushed on open; close paths must not stack orphan states
  (§11); full-frame return must restore scroll context.
- Settings: one long button list (§13): group into Appearance / Camera / Print Options /
  Pro & License / About & Support; Pro detail moves to a secondary destination.
- Manual: no table of contents; navigation references obsolete (§14).
- Hardcoded legacy colors to audit (§2): .pvstory, active cards, inputs, muted text,
  ghost buttons, badges.