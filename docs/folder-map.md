# folder-map — authoritative map of the POCKETROLL 35 tree

Owner rule (2026-12-10): every delivery = a new `releases/vN/` folder
(`pocketroll35-ui-preview-vN.zip` lineage + `MANIFEST.txt`), presented from that folder;
old `vN` folders are never overwritten. `releases/` and `archive/` are gitignored.
This file supersedes the old single-file `scratch/pocketroll35-ui-preview-vN.zip` convention.

## Top level

| path | what it is |
|---|---|
| `index.html` | app shell: inline `<style>` (legacy grid, settings modal, interface picker), then `ui/v4.css`, `ui/retro.css` (load order matters: later stylesheet wins ties) |
| `app.js` | core runtime: state, roll lifecycle, four interfaces, `BUILD` constant (must equal `sw.js` CACHE) |
| `sw.js` | service worker: `CACHE` constant + `SHELL` precache list (deploy script derives its upload manifest from SHELL; sw.js itself is pushed explicitly) |
| `server.mjs` | local static server (`node server.mjs <port>`), test target |
| `camera/` | photographic engine (protected: viewfinder drawing, camera-manager incl. the `window.__vfVideo` test hook, self-timer) |
| `film/` | film engine + roll manager (protected) |
| `storage/` | IndexedDB layer: rolls, archive, journal, backup schema |
| `licensing/` | license verification (production build rewrites BUILD_MODE='production'; secret-free) |
| `assets/` | cameras.json, films.json, brand PNGs (make-brand.mjs derivatives only) |
| `ui/` | `v4.css` (day/night + legacy overrides), `retro.css` (retro skin + portrait rules) |
| `sounds.js` | shutter/advance sound engine |
| `scripts/` | deploy (`deploy-cloudflare.mjs`), icon/brand makers, film patchers, `push-github-test.mjs` |
| `test/` | regression suites (`.mjs`), probes (`.txt`), `browser.mjs` (chromeBin/tmpProfile), `page-probe.mjs` (env-driven probe); artifacts live in `test/out/` (gitignored content) |
| `docs/` | gates, audits, repair docs, deploy log, architecture, store copy |
| `payhip/` | store assets + frozen 10-image visual set (owner-frozen, do not redesign) |
| `releases/` | delivered zip folders vN (gitignored) |
| `archive/` | historical loose zips/shots (gitignored) |
| `scratch/` | disposable probes, stage scripts (`cf-stage-c.mjs`), evidence shots (gitignored) |

## releases/ convention

`releases/vN/` = fresh source copy + `evidence/` screenshots + `MANIFEST.txt` (what changed,
deployment state, rollback pointer) + `ROLLBACK-PLAN.md` + the zip `pocketroll35-…-vN.zip`.
Never overwrite an old vN. Current line: v38.2 = V38 final (v68.2: counter cluster centred
as one unit + legacy portrait glass follows its feed + DONE brand pill); previous: v38.1 =
v68.1 (legacy fit + first DONE cut), v38 = v68 (plate rebuild + settings nav bar);
v37 = V37 mobile structural repair (v67).

## Git topology

| branch | meaning |
|---|---|
| `release/four-interface` | integration branch: one core + four interfaces; pushed to GitHub `main` (test line) |
| GitHub `main` | test site https://huckn1900.github.io/pocketroll/ |
| `master` | production baseline v65.2 (`088f01c`), untouched until Stage D |
| CF preview branches | `probe-*` snapshots from Stage C deploys |
| CF production | `pocketroll35.pages.dev`, only moved by owner-approved Stage D |

## Where results live

- suite verdicts: console summary + `test/out/*.json` (device matrix rows in `matrix-<theme>.json`)
- deployment history: `docs/DEPLOY-LOG.md`
- acceptance gates and their current state: `docs/RELEASE-GATES.md` (Gate 1/2/2V/3)
- layout law and repairs: `docs/UI-LAYOUT-STANDARDS.md`, `docs/LAYOUT-AUDIT-V66.1.md`, `docs/V37-MOBILE-REPAIR.md`, `docs/V38-REFINEMENT.md` (V38 plate + nav-bar law)