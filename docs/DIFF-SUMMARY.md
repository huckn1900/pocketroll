# Diff summary — production → four-interface release

`git diff --stat pre-upgrade-production..release/four-interface`:
**95 files changed, 4855 insertions(+), 438 deletions(-)**

## Commit chain (newest first)

- `2dc578b` owner gates doc (RELEASE-GATES.md)
- `7da5add` migration fix: async fallback counts only pre-boot rolls; awaited getAll
- `7e0ae35` storage safety: single-flight openDB + one-shot shell heal; migration
  read never opens a bare connection; iface-switch seeds free gear + waits for restore
- `04245e7` PWA installed-user upgrade suite + activate sweep clears pocketroll-test caches
- `f38edb2` v66.0 marker unification (BUILD/CACHE/README); ui/legacy.js into SHELL + CODE
- `29e8e68` legacy interface: production screen restored as fourth interface
- `71f18f0` four-interface framework: state on html, 2×2 selector, migration, root swap
- `a891d08`…`fcf3bbc` V4.6.0→V4.6.4 refinement chain (retro theme, counter window,
  EV dial, shutter polish, acceptance suites) folded from the v4 preview line

## Largest changes

| file | Δ | what |
|---|---|---|
| ui/v4.css | +580 | day/night interface skins, legacy chassis overrides, 2×2 selector |
| app.js | ~+400 | interface state + migration + twin renderers + dock bindings |
| index.html | ~+200 | legacy root markup, selector, head restore |
| ui/retro.css | +66 | selector base columns |
| ui/legacy.js | new | root swap + viewfinder subtree move + delegation |
| storage/database.js | ~+40 | single-flight openDB + shell heal |
| sw.js | ~+15 | CACHE v66.0, SHELL + CODE entries, activate sweep fix |
| test/*.mjs | new | iface-switch, pwa-upgrade suites; diagnostics in others |

## Untouched by design

- camera/ and film/ engines: zero theme/interface references (engine neutrality, §12,
  verified statically and dynamically).
- storage keys, IDB schema (`pocketroll-db` v3), origin, license plumbing.
- production site content until Stage D.