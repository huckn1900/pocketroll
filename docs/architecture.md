# POCKETROLL 35 — architecture & business model (Round⑦ plan, user-defined)

**Product principle:** A little camera. A lot of memories. Sell the experience of shooting film, not filters.

## Business model — three tiers

| Tier | Price | Distribution | Contents |
|---|---|---|---|
| **Free Web Demo** | US$0 | https://huckn1900.github.io/pocketroll/ | classic 5 films + 5 cameras, full core ritual (shoot → latent → develop → contact sheet → archive) |
| **POCKETROLL 35 PRO** | **US$4.99 one-time** | Payhip product with auto-generated license key → the code unlocks THIS web app | full finished library: all film profiles + all camera profiles, permanent — no subscription. Profiles still in development carry `status:"coming"` and show as Coming Soon (not included in Pro until released) |
| **Expansion Packs** | per pack, optional | future, same Payhip product template ($2.49 class) | Film Packs (new stocks/color science/grain) & Camera Packs (new bodies/imaging character); each purchase permanently unlocks its pack |

Flow: **TRY IT** (free web) → **OWN IT** (one-time Pro unlock on Payhip, code entered in Settings) → **EXPAND IT** (content packs).
The free demo is the storefront: it demonstrates the ritual and locks the rest of the library behind a visible PRO tag + a PRO block in Settings. That block is now a real purchase: **GET PRO** opens the Payhip product (code arrives with the receipt) and **CHECK CODE** verifies it against Payhip's license API — an honest answer for unknown, refunded or offline states, never silence.

**Platform boundary:** the Pro unlock lives in the browser, so it covers every platform the web
app runs on — no APK build, no store fees. A native wrapper (Capacitor/TWA) can reuse the same
Payhip code later; iOS store rules only matter if a native listing is ever made — deferred, not blocking.

## Module architecture

**Conceptual shape (unchanged):** App owns CameraEngine · FilmEngine · Gallery · RollManager;
Licensing owns LicenseManager · PurchaseVerification · PackEntitlements; Content is profile
files only — engines never hardcode content. Adding a film = adding a Film Profile; adding a
pack = adding pack files + entitlement info. Core stays stable.

**Implemented file layout (Round⑯, stage 1 — storage, roll and camera extraction):**

```
pocketroll/
├── index.html          loads plain scripts in order: storage → film → camera → licensing → app.js
├── app.js              FilmEngine, profiles/casts, app state, every renderer, boot & wiring
├── storage/
│   ├── database.js     IndexedDB v2 (rolls + scans), openDB/getAll/put/delete, storage estimate
│   ├── current-roll.js the roll in the camera: identity, record, save/drop/restore, scan save,
│   │                   plus the waiting shelf: pending-marked rolls and loading one when the chamber is empty
│   ├── archive.js      developed rolls, legacy migration, thumbs, whole-roll zip export
│   └── backup.js       schemaVersion 2 payload (rolls + scans + inCamera + waiting), validation,
│                       restore plan, merge committed in one transaction; size gates before parsing
├── film/
│   ├── roll-manager.js applying stock, threading a new roll, the lifecycle gate
│   └── development.js  back door, the one-tank develop run, bell, contact sheet
├── camera/
│   ├── viewfinder.js   the body's own finder: boundary from its optics, its focusing aid,
│   │                   its lamps, its instruments — read from cameras.json, nothing invented
│   ├── camera-manager.js sensor lifecycle, demo fallback, body swap, background pause/resume
│   └── capture.js      the moment of exposure: frame, leak, date stamp, thumbnail, roll record
├── assets/             cameras.json · films.json · samples · fonts
├── sw.js               shell pre-cache + network-first for code
├── scripts/            idempotent profile patches + make-brand.mjs (renders the brand mark)
├── assets/brand/    the launcher master + generated derivatives — never hand-edited
└── licensing/          license.js — Payhip license-key verification (data only; UI copy is app.js/index.html)
```

Rules that keep the split honest:
- Plain scripts sharing one global scope, no bundler — the web demo ships as files, and the
  service worker serves code network-first. `index.html` loads storage → film → camera → licensing → app;
  nothing runs at load time, only at `boot()`, so load order is readability, not a dependency.
- `app.js` owns the engine, the state object and every renderer; modules own device and data
  behaviour and call renderers by name. A module never writes DOM copy — that is UI.
- Anything that exists only at the shutter lives in `camera/capture.js`; anything that changes
  what is on record lives in `storage/`.
- Stage 2 (when Pro/licensing lands): `app/state.js`, `app/ui/*`, `film/film-preview.js`
  (the swap gate choices), `film/scan.js` (the lab-scan path), `licensing/*`. Extracting on
  demand beats a big-bang rewrite: the regression suite stays green at every step.

## Content entitlement contract

Every content item/pack carries:
- Content ID (`gold200`, `contaxt2`, future `pack-film-01`…)
- Version
- License requirement (`free` | `pro` | `expansion:<pack>`)
- Configuration / parameter files (existing `assets/films.json` / `assets/cameras.json` schema)
- Purchase entitlement (how the buyer is proven to own it)

## Current implementation status (web prototype)

- The shipped library is measured from `assets/`, not written in docs: **51 film profiles** and
  **18 camera bodies**. Distribution today — films: 5 `free/current`, 27 `pro/current` (including
  the five 120 medium-format stocks, `format:['120']`), 5
  `pro/discontinued` (Kodachrome 64 D-70 shut down 2009; Kodacolor 1955; Scala 200 2005;
  Vericolor; HiE-100 2007 — each rendered as an approximation, stated on the shelf), 13
  `pro/original` (the Cinema Collection: original POCKETROLL stocks carrying
  `collection:'cinema'`, never a real brand stock), 1 `expansion/coming` (Coming Soon, not
  purchasable). Bodies: 5 `free/ready`, 13 `pro` (premium compacts such as Contax T2,
  MJU-II, GR1v, TC-01, L35AF). The status fields — current / original / discontinued / expansion —
  are kept distinct in the data; the shelf prints what each record actually says.
  `scripts/patch-tiers.mjs` tags every profile with
  `tier: free|pro|expansion` — the free five are gold200, portra400, hp5plus, velvia50, colorplus
  (one per film family) and trip35, instamatic, af35m, lca, t4. Adding content = adding a profile
  file plus its entitlement; nothing else changes.
- Every body carries its own **viewfinder design** (`viewfinder` in `assets/cameras.json`, one
  design per body, kept by `scripts/patch-viewfinders.mjs` from manuals and authentic finder
  descriptions, drawn by `camera/viewfinder.js`). Selecting a body in the bag selects its finder
  with it; `test/viewfinder-check.mjs` compares what is drawn against what the profile declares
  and refuses marks no source states (see *Camera-specific viewfinder system* below).
- `buildLists()` shows locked Pro profiles with an amber `PRO` tag; tapping one hints the Pro code purchase instead of loading (`proHint()`). URL hooks (`?cam=`, `?film=`) bypass gating for testing/development only.
- Settings carries the real purchase block: `#getPro` (GET PRO · US$4.99 ONE-TIME, opens the Payhip product), a code entry (`#proCode` + `#verifyCode`), and one honest status line `#proStatus`. Payhip auto-generates a license key per sale and mails it with the receipt; the code unlocks this browser.
- License state: `licensing/license.js` verifies via Payhip's v2 license API (`GET /api/v2/license/verify`, `product-secret-key` header — the per-product secret is documented for public apps; empty answer = not a key, `enabled:false` = refunded). A verified code is cached in localStorage (`pocketroll-license`) and keeps the unlock across visits and offline; on boot it is re-checked and an unknown/refunded code locks the shelves again. `?code=<key>` runs the check for tests. `test/probe-pro.txt` asserts the wiring and that a bad code never changes camera or roll state.
- **User Manual (`#manualModal`)** — opened from SETTINGS (`#openManual`), which closes the settings page so closing the manual lands back on the camera; `?page=manual` opens it directly for tests. The copy is print in `index.html`: a booklet on the same cream sheet (a dark cover panel carrying **text only** — kicker, name, two tagline lines — with sprocket bands as printed edges, exposure-numbered steps, hairline-divided spec rows, an edition line at the foot). It reuses `.modal/.sheet/.closebtn[data-close]/.divide`, the two type faces and the existing tokens — no new hue, no new layout token, no engine/roll/archive/storage code. The edition number exists in exactly one place: `app.js MANUAL_EDITION`; the markup carries no number. Reading the manual must never change camera or roll state (`test/probe-manual.txt` asserts open → state identical → close → shutter still answers).

## Film library roadmap (Round⑰, user-defined)

**Web licensing gate (web only).** `app.js` carries `const WEB_LICENSE` and `entitled()` is the
only place entitlement is decided. `'free'` is the released gate: the classic five stocks and
five bodies load, every PRO stock and body stays visible on the shelf reading `Locked · Pro`,
and its preview offers `UNLOCK WITH PRO` instead of loading. `'all'` opens every finished
profile in the browser so each one's colour science and operation can be tried and calibrated;
profiles keep their `tier`, and that mode prints the one-line note saying it is a test build so
opening everything never reads as "the free web owns the full library". Shipping either way
changes that single constant only — pricing and entitlements are untouched. Both shelves use the
same gate: a profile is a profile. `test/roll-check.mjs` asserts it: every PRO card reads
Locked · Pro, the free tier stays Available / Selected, the unfinished stock stays Coming Soon,
the release build prints no test-build note, and trying a PRO stock or body never touches the
roll or the camera.
**Every stock owns its own parameters.** No shared colour preset: white balance, exposure bias,
toe/shoulder curve, `rgb_matrix`, split-tone tint, grain size + ISO response, highlight and
shadow behaviour, leak probability are per-profile numbers (`scripts/patch-films.mjs` keeps
matrix rows summing to 1). The spread below is a *simulated* target direction, not published
manufacturer data.

**Grain pipeline + calibration (spec part 2, v62).** All shipped grain reads one constant —
`GRAIN` in `app.js` (amp 22 · size 1.3 · chromatic 0.18 · isoAmp 0.35 · base 0.85 · tile false
· fineMax 1.6); `FilmEngine.setGrain()` is a calibration-only override the app never calls, so
every stock renders with the same physical model and its own `grain_strength`/`grain_size`.
Grain responds to ISO through clump SIZE first (a fast stock reads coarse, not loud) and to
exposure through `ampMul`, which follows `totalExp` — the stock's own bias **plus the EV dial**
(v62: the dial's underexposure now pushes grain, exactly as the comment always promised; at
ev=0 the formula is identical to before, so nothing shifts for untouched captures). Visibility
follows printed luminance: the bell peaks in midtones and fades toward both extremes, so a
blown highlight carries no grain and a crushed toe carries little — the shadow/highlight
differentiation is the curve, measured per zone. `test/film-cal.html` renders the eight scene
types the spec names (portrait · skin tones · blue sky · vegetation · tungsten · backlit · low
light · high contrast) plus the real street reference, every scene deterministic and **identical
for every stock**, on a neutral body; `test/film-cal-check.mjs` asserts what the numbers claim:
every stock's grain signature unique at reported precision, B&W pure luminance, colour dye
speckle present, skin never dyed cold (r−b ≥ −1 on all three patches — a warm split-tone is
craft, a cool dye is a failure), tungsten warmth kept by colour stocks, backlight rolls off
without frame clipping while the silhouette keeps shadow grain, low light stays dark with grain
present, high contrast peaks in the midtones with shadows surviving (the dark-vs-light ORDER is
film character — a slide crushes its toe, a halation-heavy negative bleeds into the dark band —
reported, not asserted), vegetation and portrait structure kept with grain on top (detail ≥
0.80/0.85), ISO raising clump size 1→1.46px and amplitude mildly on an identical source, the EV
dial moving exposure and reaching the grain path (highlight grain 2.7→7.3 underexposed; a
negative-bias stock pushes grain on −EV and clears it on +EV), and ρ ≈ 0 at the legacy tile
period — nothing repeats. Near-twin grain pairs exist (e100≈kodacolor, cinestill50d≈umi at
phone size): their difference lives in colour science, which `test/calibration.html` proves
separately; the checker reports them instead of failing.

| Image route | Stocks covering it |
| --- | --- |
| Warm everyday | Gold 200, ColorPlus 200 |
| Natural portrait | Portra 160 / 400 / 800 |
| Vivid colour | Ektar 100, UltraMax 400 |
| Classic B&W | Tri-X 400, HP5 Plus, FP4 Plus |
| Fine B&W | Delta 100, Acros II, T-Max 100 |
| Dramatic B&W | Delta 3200, Ferrania P30 |
| Slide film | Velvia 50, Provia 100F, Ektachrome E100 |
| Cinema | Vision3 500T, Cinestill 800T / 400D / 50D |
| Experimental | LomoChrome Metropolis, LomoChrome Purple |

Brand grouping stays in the shelf (it scales to dozens of expansion packs); what the library
must actually cover is the **image route**, so a stock is added only where a route is thin —
Portra 800 fills low-light portraiture, Delta 3200 the only dramatic high-speed B&W, 400D the
daylight side of the cinema pair.

**Candidates, in priority order (12).** Kodak Portra 800 · Kodak UltraMax 400 · Ilford FP4
Plus · Ilford Delta 3200 · Fujifilm Neopan Acros II 100 · Cinestill 400D · Cinestill 50D ·
Foma Fomapan 100 Classic · LomoChrome Metropolis · LomoChrome Purple · Ferrania P30 · Kodak
T-Max 100. Each arrives as a profile carrying `tier`, `process` and tuned parameters — never a
copy of another stock's preset, and preview samples are always rendered by this engine on a
neutral body (never stock photos).

**Lab process is part of the identity.** `assets/films.json` carries `process`
(`scripts/patch-film-process.mjs` validates it against the profile type): **C-41** (consumer
colour negative), **ECN-2** (motion-picture negative — Vision3 and Cinestill are a separate
system, not ordinary C-41), **E-6** (transparency), **B&W**, **D-70** (Kodachrome 64: retired
2009, its processing lines no longer exist anywhere, so its render is stated as an
approximation). The shelf prints the process beside the ISO and the preview prints it in the
meta line, so a lab result can never be confused with a filter preset.

## Cinema Collection — a second kind of film stock (user-defined, 2026-11-27)

The film library is two libraries on one shelf:

- **CLASSIC FILM** — real stocks, each labelled with its lab process (C-41 / ECN-2 / E-6 / B&W /
  D-70), grouped by maker on the shelf.
- **Cinema Collection** — original POCKETROLL film stocks inspired by the visual language of
  films. Not a movie filter, not a post-processing preset: a loadable, shootable, developable
  roll like any other stock, rendered by our own Film Engine.

Contract for a collection profile in `assets/films.json`:

- `type: "cinema_original"`, `collection: "cinema"`, `version`, `tier` (`pro`), `iso` with
  `iso_sim: true` — a simulated speed, stated as such (shelf prints `ISO · SIM`, preview prints
  `SIMULATED ISO`). There is no lab process for a simulation, so `process` is absent and the
  shelf prints none; `scripts/patch-film-process.mjs` skips collection profiles and refuses a
  cinema profile without an `inspiration` reference.
- independent `filter_params` (WB, toe/shoulder curve, `rgb_matrix` with rows summing to 1,
  split-tone, grain, halation…) derived from a visual study of that film — never a copy of
  another stock's recipe. Every future collection roll gets its own research and colour
  development; one shared "cinematic" formula across several rolls is forbidden.
- `inspiration`: film title + director + cinematographer, framed as inspiration reference only.
  No frames, stills, posters, official logos or studio branding anywhere in UI or marketing;
  no implication of endorsement, sponsorship or licensing; legal review is required before any
  commercial use of a film title. Card artwork follows the existing type/colour/card language —
  never a poster or screenshot as card background.
- shelf grouping: collection rolls get their own caption line and their own COLLECTION tab;
  the CINEMA tab stays reserved for real cinema negative stocks (Vision3, Cinestill). The two
  never mix — `filmCat()` routes by `collection`, not by brand, and grouping uses the internal
  `COL_KEY` sentinel, so a profile carries only `collection`, no UI strings.
- samples are rendered by the engine itself on a neutral body (`NEUTRAL_CAM` + street.jpg) like
  classic stocks, and the same profile runs through the viewfinder live preview and the
  capture/develop path — one pipeline, no second filter system.
- adding a collection roll = adding a profile + parameters + entitlement. Camera Engine, Roll
  Manager, Archive, storage and UI stay untouched; nothing about a single cinema roll is
  hard-coded into the interface. All existing behaviour (36-frame roll, latent, darkroom,
  contact sheet, archive, classic profiles, free/pro gate) is unchanged.

First stock: **HANABI 250** — inspiration: HANA-BI (1997, directed by Takeshi Kitano,
cinematography Hideo Yamamoto). From a verified visual study (Blu-ray transfer notes, the
cinematographer's own interviews, scholarly work on Kitano's colours): bright cool daylight exteriors,
solid blacks kept open with midtones intact, near-neutral warm skin, isolated warm accents (bonfire,
only heat in the frame — expressed as a mild cool WB gain, a channel response matrix that lets warm hues survive,
low saturation, a soft shoulder with a slightly lifted toe, warm-highlight / cool-shadow split-tone, and a
restrained grain amp inferred from a 35mm negative at the period's practical speeds. Grain and
bloom are our own inference, documented nowhere for the film; profile copy never states them as
fact. Tuning a profile's parameters bumps its `version`. It is an original colour science; no
frame, still or grade from the film was copied.

Second stock: **HUAYANG 500** — inspiration: In the Mood for Love (花樣年華, 2000, directed by
Wong Kar-wai; cinematography Christopher Doyle, Pung-Leung Kwan, Mark Lee Ping-bin; production
design William Chang). From verified technical specs (ShotOnWhat / Wikipedia): shot on 35mm
Kodak Vision 500T 5279 and 800T 5289 on Arriflex 35 BL4/535 bodies with Zeiss lenses, released
in 1.66:1. The palette lives in production design, costumes and practical tungsten light — not a
post tint — so the profile expresses amber tungsten warmth via a warm WB gain and warm-highlight
split-tone, a green-teal shadow tone for the walls and rooms, a channel matrix whose red row stays
strong so the cheongsam red survives global desaturation, dense blacks with a slightly lifted toe
so cloth texture stays readable, and grain following the documented behaviour of a fast tungsten
negative. Bloom around practical lamps is our own inference; the profile copy states it as such.
Verified against the engine: skin-band stays warm on the SUBJECT crop (`test/probe-skin.txt`,
`skinBias >= 0`, compared against Gold 200), tones sit darker than Gold 200 but faces stay in the
readable band. Tuning bumps `version`; no frame, still or grade from the film was copied.

Third stock: **LEGENDA 400** — inspiration: The Legend of 1900 (La leggenda del pianista
sull'oceano, 1998, directed by Giuseppe Tornatore; cinematography Lajos Koltai, 1999 European
Film Award and David di Donatello for Best Cinematography; production design Francesco Frigeri,
costumes Maurizio Millenotti — credits verified via IMDb, the Italian Cinema Database and the
URANIA cinematographer interview). The negative stock is **not documented** anywhere for this
film, so the speed is ours (`iso_sim`) and grain/bloom are stated as our inference from early-90s
35mm practice, never as facts about the film. The documented visual language (ColorCulture
colourist analysis + Koltai interviews): one consistent golden glow across the ship's interiors
from practical gaslight and incandescent sources, heavy contrast yet shadow detail kept — never
crushed — highlights blooming gently around lamps, skin warm and natural against mahogany and
gold, evening light turning melancholic blue, a slight desaturation across the whole frame. The
profile expresses this with a warm WB gain, amber highlight split-tone against a blue shadow tone,
a gentle halation, a lifted toe for engine-room blacks, and muted-but-rich saturation. Verified
against the engine with `test/probe-skin.txt` (now checks all three collection stocks against
Gold 200): skin-band stays warm, tones darker than Gold 200 but readable. Tuning bumps
`version`; no frame, still or grade from the film was copied.

Fourth stock: **CHUNHING 400** — inspiration: Chungking Express (重慶森林 / Chun Hing Sam Lam,
literally "Chungking Jungle", 1994, directed by Wong Kar-wai; cinematography Andrew Lau Wai-keung
on the first story and Christopher Doyle on the second — credits verified via the Criterion
technical listing and IMDb). Facts from the BFI interviews (Wong's own 1995 Sight & Sound
interview and Doyle's restoration interview): shot in ~23 days during a break from Ashes of Time,
largely handheld with no tripod, available light "grabbing what we can get", improvised coverage;
the second story shot at night for night using street sodium lamps plus a little fill; Wong
deliberately uses wide-angle lenses for people and hand movement for a sense of motion. Released
1.66:1 (Criterion). The negative stock is **not documented** (no ShotOnWhat entry exists), so the
speed is ours (`iso_sim`) and grain/bloom are inference from fast-period night practice. The
profile expresses the documented neon-drenched night with an amber highlight split-tone against a
blue-shadow tone, a warm WB gain, stronger halation than any other stock (glow around practical
neon), and a channel matrix that keeps saturated hues alive; the specific neon hues are our
reading of the documented look, stated nowhere as facts about the film. Verified with
`test/probe-skin.txt`: skin-band stays warm (`skinBias 26–37`). Tuning bumps `version`; no
frame, still or grade from the film was copied.

Fifth stock: **CHUKLOK 800** — inspiration: Fallen Angels (墜落天使, 1995, directed by
Wong Kar-wai; cinematography Christopher Doyle, who left the shoot in April 1995 for Chen Kaige
and reshoots were done later with him; production design and editing William Chang — all from the
BFI Sight & Sound interview filmed on this film's set). Verified specs (ShotOnWhat): shot on
35mm with ARRI camera bodies and Kinoptik lenses, theatrical release 1.85:1. Documented practice:
night-for-night shooting into the small hours (a TST beauty salon scene shot at 2 a.m. in a real
grimy salon with lurid green walls chosen by Chang), almost no static shots, characters carried
over from Chungking Express. The negative stock is **not documented**, so the speed is ours
(`iso_sim`) and the heavy grain is inference from night-for-night at fast speeds, never stated as
a fact about the film. This profile is deliberately *not* a twin of CHUNHING: a cold nocturne —
cool WB, muted saturation, deep cold shadows, a sage-to-parchment highlight tone so faces stay
un-dyed against green rooms, heavier grain. Verified with `test/probe-skin.txt`: skin-band stays
warm (`skinBias ≥ 0`), visibly distinct from every other collection stock. Tuning bumps
`version`; no frame, still or grade from the film was copied.

Sixth stock: **UMI 100** — inspiration: A Scene at the Sea (あの夏、静かな海 / Ano Natsu,
Ichiban Shizukana Umi — literally "That Summer, the Quietest Sea", 1991, directed and edited by
Takeshi Kitano; cinematography Katsumi Yanagijima, art direction Osamu Sasaki, music Joe
Hisaishi — credits verified via the BFI Sight & Sound review and IMDb). Verified specs (IMDb
technical listing): 35mm spherical on Arriflex cameras at Tokyo Laboratory Ltd., theatrical
release 1.85:1; the negative stock is **not documented**, so the speed is ours (`iso_sim`) and
the fine grain is inference from period low-speed daylight practice. Documented visual language
(BFI review): the film is built almost entirely of fixed-frame compositions — the only camera
movements are lateral tracking shots — its emphasis on seascapes (its first shot is the glittering
sea through a garbage-truck windshield) is what reviewers called its visual restraint, and its
structure is the deliberate converse of Kids Return, with the two Hisaishi scores deliberately
similar. The profile expresses a bright, calm, low-saturation daylight with clean highlight
roll-off, minimal grain and halation, cool sea-shadow tone and near-neutral skin (verified:
`skinBias >= 0`, env cooler than skin). Tuning bumps `version`; no frame, still or grade from the
film was copied.

Seventh stock: **RETURN 400** — inspiration: Kids Return (キッズ・リターン, 1996, directed and
edited by Takeshi Kitano; cinematography Katsumi Yanagijima — the same DP as A Scene at the Sea,
whose sea is the conceptual opposite of this film's stylised urban backdrop, per the BFI review;
art direction Norihiro Isoda — credits verified via Kinema Club and IMDb). Verified specs (IMDb
technical listing): 35mm negatives **Eastman EXR 100T 5248 and EXR 500T 5296** on Arriflex 35
BL4/535B bodies with Zeiss Super Speed and Angenieux HR lenses at Tokyo Laboratory Ltd.,
theatrical release 1.85:1; Kitano's first film after his 1995 scooter accident, laconic long
takes trimmed to a minimum by editing (Kinema Club review). Because two speeds were documented,
no single stock speed can be read off the film: the simulated 400 is explicitly our blend between
the documented 100T and 500T negatives (`iso_sim`), grain follows their mixed-speed practice as
our inference. The profile sits apart from every other collection stock: concrete-grey urban
daylight, punchier contrast, gritty grain, a warm sodium-leaning highlight tone against cool
urban shadows, faces un-dyed (`skinBias >= 0`). Tuning bumps `version`; no frame, still or grade
from the film was copied.

Eighth stock: **ANIKI 200** — inspiration: Brother (大佬, released as Brother, 2000–2001,
written, directed and edited by Takeshi Kitano — his first film outside Japan and first in
English; set in Los Angeles; cinematography Katsumi Yanagijima, the same DP as the earlier Kitano
studies — credits verified via IMDb fullcredits and NZIFF). Verified specs (IMDb technical
listing): 35mm spherical negatives **Eastman EXR 100T 5248 and Kodak Vision 320T 5277** on
Arriflex 35 III/535B and Moviecam Compact bodies with Cooke S4 and Revolution lenses, graded at
Consolidated Film Industries (Hollywood) and printed at Tokyo Laboratory Ltd. on Vision Premier,
theatrical release 1.85:1. Because two speeds were documented, no single stock speed can be read
off the film: the simulated 200 is explicitly our blend between them (`iso_sim`). Documented
visual language: Kitano composes static group shots as tableaux — "a strange Noh cinema-drama"
rather than a realistic crime film (The Guardian review), built on long quiet passages in which
violence coils out of sight (Ebert review); a period trade magazine (InCamera, April 2001)
called its colour his "trade mark blues". Kitano's yakuza character is addressed in the film as
"aniki" — the slang behind the Chinese title's "big brother" (NY Times review) — which is where
the roll's name comes from; the film title stays an inspiration reference only. The blue-steel
night tones with sodium practicals are our own reading of that documented headline and LA
setting, never stated as facts about the film; heavier grain is inference from mixed-speed night
practice. Faces stay un-dyed against cold rooms (`skinBias >= 0`, same lesson as CHUKLOK);
visibly darker, cooler and grainier than CHUKLOK and RETURN. Tuning bumps `version`; no frame,
still or grade from the film was copied.

Ninth stock: **NATSU 100** — inspiration: Kikujiro (菊次郎の夏 / Kikujiro no Natsu, lit.
"Kikujiro's Summer", 1999, written, directed and co-edited by Takeshi Kitano, who stars;
cinematography Katsumi Yanagijima; music Joe Hisaishi; entered in competition at Cannes 1999 —
verified via Wikipedia and the Cannes catalogue). The name is a common noun inside the title
("夏" = summer); the proper name Kikujiro — Kitano's own father, a fact the director
acknowledged — stays in the inspiration reference only. Verified technology (Sightlines): shot on
35mm photochemical film finished by traditional lab means, just before digital intermediate
workflows became standard; the negative stock itself is **not documented**, so the speed is ours
(`iso_sim`) and fine grain is inference from period low-speed daylight practice. Documented
visual language (Sightlines craft notes; MUBI Notebook close-up): the film borrows its structure
from the boy's summer-vacation diary ("What I Did Last Summer"), its camera is static, its
compositions frontal and symmetrical, its blocking tableaus in a stillness reviewers trace to
Ozu; Kitano described in a Sight & Sound interview wanting a road movie something like The
Wizard of Oz, and The Guardian noted the same tableau staging runs through Brother. The profile
expresses an unhurried warm summer daylight — lifted airy blacks, soft contrast, living greens
under cream highlights, fine grain, gentle sun halation, warm skin (`skinBias 17`) — our own
reading of the documented summer setting and diary structure, stated nowhere as facts about the
film, and clearly apart from GOLD 200's denser neutral-warm shape and from the cold Kitano
night stock above. Tuning bumps `version`; no frame, still or grade from the film was copied.

Tenth stock: **BUDAPEST 200** — inspiration: The Grand Budapest Hotel (2014, written and directed
by Wes Anderson; cinematography Robert Yeoman ASC, his eighth Anderson film, Oscar and BAFTA
nominated for this one — verified via the Kodak interview and IMDb). Verified specs (American
Cinematographer March 2014; IMDb technical listing): shot entirely in Germany in a fictional
Eastern-European mountain resort; Anderson's reference library was mainly the Library of Congress
photochrom-print collection of alpine resorts ("sort of like Google Earth for 1905", Yeoman said)
plus Ernst Lubitsch's 1930s comedies, studied to work in the 1.37:1 ratio used for the 1930s
chapter with unusually generous headroom, while the 1960s chapter is 2.40:1 anamorphic on
Technovision Techno-Cookes chosen precisely because they "are not sharp and crisp like Panavision
Primo anamorphics" and fall off at the edges in a quality Yeoman found interesting; camera bodies
Arricam ST with Cooke S4 and Angenieux Optimo lenses. Unlike every earlier study, this film
documents **one** negative: Kodak Vision3 200T 5213, with a 2K digital intermediate at ARRI Film
& TV Services Berlin and theatrical prints on Vision 2383 — so the simulated 200 follows the
documented speed, stated as a simulation, not a claim to the stock. The rose-and-lilac split-tone,
the matte flat curve with lifted blacks, the soft shoulder and gentle halation are our own reading
of that documented picture-book style and tinted-print library, never stated as facts about the
film; fine grain is inference from the documented 200-speed negative. Visibly apart from every
other stock — the only airy pastel matte here; faces stay un-dyed (`test/probe-skin.txt`:
`skinBias >= 0`). The name is the city word inside the title, not the title itself. Tuning bumps
`version`; no frame, still or grade from the film was copied.

Eleventh stock: **ASTEROID 200** — inspiration: Asteroid City (2023, written and directed by Wes
Anderson; cinematography Robert Yeoman ASC, his eleventh Anderson feature, all of them shot on
film — Kodak). Verified specs (Kodak interview with Yeoman; Cinematography World no. 16;
IndieWire on the production design): shot on Kodak 35mm colour **and** black-and-white film stocks
on an Arricam ST, framing variously at 1.37:1 with Cooke S4 primes and 2.40:1 with ARRI Master
Anamorphics; the eponymous town was built from scratch in the Spanish desert near Chinchón over
35 shooting days from August 30, 2021, its design drawn from Bad Day at Black Rock "down to the
tar paper"; Yeoman names Bad Day at Black Rock (DP William C. Mellor ASC) and Paris, Texas (DP
Robby Müller) as references because "they were not afraid to shoot in the harsh midday sun in the
desert and actively used that as an expressive element in their stories"; premiered in competition
at Cannes 2023 to a six-minute standing ovation. The exact negative speeds are **not documented**
in any source found, so this 200 is ours (`iso_sim`); grain is inference from period desert
practice. The profile expresses that documented hard-noon practice as we read it — punchy contrast,
chalky whites, warm ochre highlights against cool dusty shade, dry low-saturation midtones — never
stated as facts about the film; skin stays warm (`skinBias 21`), apart from RETURN's concrete grey
and GOLD's dense neutral-warm. The name is the common noun inside the title. Tuning bumps
`version`; no frame, still or grade from the film was copied.

Twelfth stock: **CODE 500** — inspiration: The Matrix (1999, written and directed by the
Wachowskis; cinematography Bill Pope ASC) — the *simulated* world. Verified specs (American
Cinematographer production notes via Special Features 35mm; ShotOnWhat technical listing;
Mental Floss): scenes inside the simulated world were given a deliberate **green cast** while
the real world was made bluer and darker — an intentional colour separation, not a filter; on
screen the film renders that world as falling green code; shot entirely in Sydney (118
first-unit days on Fox stages and converted warehouses, 90-day second unit, four months of
martial-arts training under Yuen Woo-ping); the lobby shootout was filmed at 300 fps lit by
~1,000 ceiling PAR cans; bullet time used a rig of 120 still cameras plus two film cameras.
The negative is documented as Kodak Vision **200T 5274, 500T 5279 and 800T 5289** on Super 35
and VistaVision apertures (Pan-Arri 435, Panaflex Platinum/Panastar, Photo-Sonics; Panavision
Primo spherical primes; digital intermediate; released 2.39:1). No source maps a speed to a
scene, so the simulated 500 is stated as the **midpoint blend of the documented range — ours**,
not a claim about any scene (`iso_sim`). The green split-tone, deep-but-open blacks and low
saturation are our own reading of that documented green cast; grain/halation are inference from
a mid-speed negative finished in a DI — never stated as facts about the film. Skin stays
un-dyed (`skinBias 7`, green is not a cool cast in the r−b metric); visibly apart from GOLD's
olive warmth and from NATSU/UMI's daylight greens on the same scene
(`test/probe-skin.txt` 14 stocks, `scratch/matrix-compare.png`). The name is the common noun
for what the film itself shows that world as — not the title, no claim to it. Tuning bumps
`version`; no frame, still or grade from the film was copied.

Thirteenth stock: **DESERT 800** — inspiration: the same picture's *other* world (The Matrix
1999, same directors and same cinematographer Bill Pope ASC), which the film itself names
"the desert of the real". A separate study with its own formula — the two worlds of one film
never share a profile. Verified specs: the real world was made **bluer and darker** than the
simulated one (American Cinematographer); the pod wall held six liquid-filled pods on a
30-by-60-foot wall lit from inside with underwater lights. The documented negative range is
the same three Kodak Vision speeds (ShotOnWhat); mapping a speed to the real-world scenes is
**our inference, not documented** — dark blue interiors imply high-speed negative, so the
simulated 800 sits at the **top of the documented range and is ours**, not a claim to any
stock (`iso_sim`). The cool steel curve, crushed-but-open blacks, teal-shifted midtones and
coarse grain are our own reading of that documented bluer-and-darker world — never stated as
facts about the film. Skin stays un-dyed (`skinBias 2`, critical pass like ANIKI/CHUKLOK);
apart from ANIKI (pale grey-blue night with sodium accents) and from CODE (green vs blue).
The name is the common noun from the line inside the film — not the title, no claim to it.
Tuning bumps `version`; no frame, still or grade from the film was copied.

Future directions (not confirmed): Lost in Translation, Paris, Texas. Each would arrive as its
own studied profile under the same contract.

## Landmark stocks in the classic library (added 2026-11-29, v52)

Five real brand stocks chosen for what they changed about film, not for popularity. They are
**ordinary catalog profiles** — they carry `brand` and `process`, sit in the CLASSIC library
under their real categories (B&W / COLOR tabs), and take no `collection:'cinema'`; the naming
rule is the same as the rest of the library (real stock names in descriptions, covered by the
MANUAL TRADEMARKS section; product/Pack titles never use them).

| id | stock | why it is a landmark | documented facts | process |
|---|---|---|---|---|
| `doublex` | Eastman Double-X 25 (5222) | the B&W negative Hollywood still shoots today | datasheet H-1-5222 (thegrainarchive / Kodak PDF): since 1959, EI 250 daylight / 200 tungsten at gamma 0.65, RMS granularity 14 in D-96, long toe; contrast readings diverge because development changes it | plain `B&W` — its identity is the emulsion, not a lab, so no third shelf line |
| `kodacolor` | Kodak Kodacolor | first colour negative sold to consumers | launched 1941-12-08 the day after Pearl Harbor, ASA 25 daylight, early colours muted, improved around 1950; sold 1942–1955 (Talbert chronology); the C-22 name belongs to the 1956 Universal ASA 32 | `C-22` |
| `scala200` | Agfa Scala 200 | the only B&W slide film ever sold commercially — develops straight to a positive | rated 200, push/pull accepted; fine grain, deep blacks, thin midtones reputation; processed only in Agfa-Gevaert's "Scala process AP-44" at designated labs; discontinued 2005 (5ftmag / 125px datasheet / iconpublications) | `AP-44` |
| `vericolor` | Kodak Vericolor | a colour negative built so indoor tungsten light prints without a colour-correction filter | Kodak E-37 datasheet: own chemistry Type I (VR) at ~100°F on the Vericolor Color Processor Model 145 — never Ektacolor chemistry; red-filter readings slightly lower than Ektacolor; Talbert: from 1971 USA / 1972 UK, Vericolor II Professional Type S / Type L and Commercial SO-172, Type L replaced by Ektacolor Pro Gold 100T. II box-speed numbers are not readable in the sources reached, so its 100 is `iso_sim` | `VERICOLOR` |
| `hie100` | Kodak HIE | pushed still photography into infrared and out again | B&W + IR to ~900 nm and some UV; still sensitive to visible light but greens fall away; foliage goes white, water and sky go dark; the highlight "glow" is the HIE emulsion's own artefact, not a property of IR light; needs strong filters; Kodak published no usable box speed → the 100 card is `iso_sim`, a working convention of ours; discontinued 2007, replaced by Ilford SFX (Wikipedia / Lomography / 35mmc) | plain `B&W` |

**Historical-stock convention.** A discontinued stock uses `status: 'discontinued (YYYY)'` +
`era`, and the preview then prints the existing approximation line ("its original lab process
no longer exists, so this is an approximation"); stocks still in production (Double-X) carry no
status. The shelf prints the lab only when the category does not imply it (`IMPLIED_LAB`), which
is why C-22 / AP-44 / VERICOLOR print as a third dark line and the two B&W stocks do not.

**Tuning lesson (Scala).** The engine's curve semantics are sign-based (`app.js` L90–102):
`shadows` negative **lifts** the whole shadow range (negative-fade), positive **crushes** the
toe toward black; `highlights` positive rolls the shoulder off, while a reversal clips near-hard
at a lowered `white_point`. A direct positive is therefore `shadows:+`, low `highlights`, high
contrast, lowered white point — the first Scala profile used `shadows:-0.55`, which is fade, and
read as a washed grey print (verified on the six-grid real-scene render, not by assertions).

## Photo persistence & backup layer (Round⑨, tightened in Round⑮)

- **Storage**: IndexedDB `pocketroll-db` (version 3) holds three stores — `rolls`, `scans` and
  `journals`. Images rest in the store as **Blob objects**, never base64 strings (v61): a frame's
  stored shape is `{u: Blob, t: Blob, fav, meta?}` — the original at export quality (0.95) and a
  separate small thumbnail (0.75). In memory a frame carries both display strings (tracked
  `blob:` object URLs) and hidden Blob handles (`Object.defineProperty`, non-enumerable — no
  serialization of a record ever sees a Blob), so the display path and the store path never
  conflict; legacy records and restored files (data-URL strings) pass through every reader
  unchanged. `hydrateFrames()` turns stored Blobs into object URLs on load; `dehydrateFrames()`
  puts the Blobs back on every write. Object URLs are tracked in `liveBlobURLs` and revoked when
  a record leaves memory for good (fog, delete, restore-replace) — `releaseFrameImages()`.
  Every shutter press asks the **persist queue** (`queueSaveRoll()`) for a write: one write runs
  at a time, always of the latest state — a request that arrives mid-write coalesces into a re-run,
  so rapid exposures can never interleave into a half-old record — and each write waits for frames
  whose image is still encoding (`frameReady()`), so a record never lands half-written. The queue
  reports honestly: while a write is pending the roll page says "saving to device…", a failed write
  says "NOT SAVED" in the same line and toasts the rescue (export a backup), frames stay in memory
  either way, and the next press retries. `flushRollQueue()` drains the queue on `pagehide` and
  tab-hide, so a refresh taken immediately after the last exposure keeps it (verified by
  `test/storage-blob-check.mjs`). Reopening restores the same roll, same counter, same latent
  frames (`restoreCurrentRoll()`). A roll in the camera is a **record with an identity**, not a
  scratch array: `{id, camId, cam, filmId, film, iso, loadedAt, developedAt, status, notes,
  format, capacity, shotsLeft, frames}`.
  localStorage holds settings only (options incl. sensor choice). Without IndexedDB the app says
  plainly that nothing persists and points at EXPORT BACKUP instead of pretending to keep things.
- **Two kinds of images, never mixed**: `roll.frames` = real shutter exposures (36 max, counted);
  `scans` = photos run through the loaded film by SCAN IN PHOTO — lab prints, stored in the `scans`
  store and shown on their own shelf — a scan rests as a Blob like a frame (`scanRecord()`), and
  an encode that fails is stated, never filed as a blank card. An import never changes the roll
  count and never turns a 36-frame roll into 46.
- **Roll lifecycle gate**: an empty camera may take any stock; an exposed, undeveloped roll must be
  resolved first — DEVELOP it or open the back door (frames fog); a developed roll is archived
  before anything new is threaded. The film preview offers those choices instead of a generic
  confirm dialog, because this is the product's physical lifecycle.
- **Removing a roll from the shelf**: `deleteArchivedRoll()` in `storage/archive.js` takes the
  record and its prints out of the store together, so a half-deleted shelf never holds missing
  photos; a failed write puts the roll back exactly where it was. DELETE is offered on developed
  records only -- the roll still in the camera is resolved on the deck roll page (DEVELOP or back
  door), never deleted here. The button arms on the first press and only the second press removes,
  which keeps the physical-choice language instead of adding a generic confirm dialog.
- **One developer tank**: `developRoll()` is guarded by `isDeveloping` — a second tap is refused,
  related actions go disabled while the tank runs, and a thrown step leaves the roll latent rather
  than half-developed, so a retry is safe. The tank waits for every exposure's image to settle
  before the first phase (`frameReady()`), so the archive and the contact sheet never file a blank
  where light hit. One develop → one archive record → one contact sheet.
- **Roll record schema** (`status` distinguishes a live roll from an archived one) — this is the
  same record the Pro APK's RollManager/gallery will ship, so the archive format doubles as the
  interchange format.
- **Backup & Restore** (`schemaVersion: 2`): one JSON export carrying counts + rolls + scans + the
  roll currently in the camera + the **waiting rolls** — a user holding only undeveloped rolls is
  exportable, because the exposures in the chamber and the ones on the waiting shelf are what they
  own right now (`backupPayload()` answers eligibility, `counts.latent` = chamber + waiting frames).
  A file over 40 MB is refused before parsing; frames beyond 6 MB in one roll are refused, not
  half-read. Import validates structure first: shelf records, the `inCamera` record and every
  `waiting` entry are held to the same standard (identity, body, stock, gate, real exposures with
  an image source this app can actually write) **and the gear they name must really exist**:
  `validateCurrentRoll()` resolves `camId`/`filmId` through the library — or, for legacy backups
  without ids, the exact printed names — and refuses a record naming a body or stock this app does
  not have, naming what is missing. A bad gear record is never silently loaded into whichever
  camera happens to be selected. Unusable records are reported as skipped, usable ones are kept; a
  file with nothing usable leaves the archive intact. The plan — "will restore N rolls · N frames ·
  N scans · latent frames go back into the camera / wait in storage until this roll resolves ·
  N undeveloped roll(s) rejoin the waiting shelf · what you already kept stays kept" — is shown
  before CONFIRM, including the case where the file names the very roll the camera holds (that
  entry is skipped and the plan says so). Re-imports merge by id (refresh, never pile up).
- **Pending rolls — a camera never holds two shooting rolls**: the chamber is exactly one record
  with no marker; any other undeveloped roll carries `pending: true` in its store record and shows
  on the **waiting shelf** of the deck roll page, stating why it waits (a roll is in the camera —
  resolve it first) until LOAD is allowed. Waiting rolls survive refresh and restart
  (`loadArchives()` keeps the newest shooting record as the chamber and demotes the rest, marked,
  with a plain note). `loadWaitingRoll()` only loads into an empty, undeveloped camera and clears
  the marker when the store agrees. An import into an occupied camera never overwrites the chamber
  roll; an import whose roll is the chamber's own id is skipped.
- **The restore is atomic**: the merged shelf is computed in memory, then committed as **one**
  IndexedDB readwrite transaction across all three stores (`idbApply()`) — the waiting records, the
  **journals** (merged purely: `mergeJournalsPure()` never touches the live `state.journals` while
  planning, and a journal is committed only inside the same transaction that writes its roll), and
  the delete that clears the chamber's old record when an empty camera takes the imported roll.
  Memory is updated only after the store agrees, so a failed write leaves the database, the camera
  and every notebook exactly as they were — tested explicitly: `test/backup-check.mjs` fails a
  write mid-restore and asserts journals, shelf and camera are untouched, then asserts a successful
  restore commits the journal together with the records.
- **On a degraded device nothing is claimed that did not land**: with no IndexedDB the app never
  reports scans or undeveloped rolls as restored. Developed rolls go into the small localStorage
  shelf (up to six, survives a refresh); scans and undeveloped rolls stay in the file; the toast
  says exactly what stayed in the file instead of reporting success.
- **Backup data is untrusted**: image URLs are validated against the formats the app writes
  (`safeImageURL()`) and placed through real elements
  (`document.createElement('img')` + `img.src`) or an escaped CSS `url()` (`cssUrl()`), never
  interpolated into HTML. A crafted backup file therefore cannot inject markup, CSS, or a link.
  A **file** is held to self-contained data URLs only — `externalImageURL()` refuses `blob:` from
  outside, because an object URL inside a backup file points at blobs of a page that is gone (or
  never was). The export is async (`backupPayload()`): every image leaves as a data URL via
  `imageToDataURL()`, whether it rests as a Blob or displays through an object URL, so a
  device-local URL never ships — the storage test asserts the whole payload leaks no `blob:`
  string anywhere. A per-roll `.zip` export (frames + roll.json) stays the sharing escape hatch.
- **Camera**: `playsInline` + `muted` and an awaited `play()`; rear/front sensor choice persists in
  settings. There is **no stand-in scene** — the finder shows the sensor or it shows nothing, so a
  drawn picture never claims a camera that is not working. An interrupted stream retries; the state
  is stated plainly ("camera: live feed · rear sensor" / "camera: blocked · no feed in the finder")
  with RETRY CAMERA; unused tracks are stopped when switching; the preview pauses when the page goes
  to the background; a shutter press with no feed prints no frame and says why; with no signal the
  screen goes dark instead of holding its last frame, so a dead sensor never looks like a live one.
- **Opening the app**: the first screen is a film leader (`#bootScreen`) that says what the app is
  waiting for — "starting camera…" — instead of showing a placeholder image. It ends the moment the
  sensor answers either way (feed in hand, green LED; blocked, red LED and the retry path), so the
  page opens directly into a camera you can press.
- **Storage management**: the archive page shows rolls/frames/scans plus approximate bytes used,
  **free space** and quota (`navigator.storage.estimate()`), warns when usage passes 85% ("export a
  backup from GALLERY, then prune rolls you no longer need" — originals are never auto-deleted to
  make room; that decision belongs to the user with a backup file in hand), asks for
  `navigator.storage.persist()`, and states what survives refresh and offline. Deleting a roll
  removes its image data from the store and revokes its display URLs.
- **Brand mark**: the single source of truth is the owner-approved raster master
  `assets/brand/pocketroll-logo-master.png` (1254×1254, cream ground #fef5eb, dark-brown P with
  the integrated 35mm canister, orange label, six sprocket holes). Every derivative is a
  **downscale of the master only** — `node scripts/make-brand.mjs` regenerates
  `pocketroll-logo.png` (1024), `pocketroll-icon-512.png` (any maskable; artwork bbox measured
  inside the inner-80% safe zone), `pocketroll-icon-192.png`, `pocketroll-favicon.png` (64) and
  `pocketroll-apple-touch-icon.png` (180) in `assets/brand/`. Rasters are never hand-edited and
  the mark is never redrawn as SVG. The manifest points at both sizes, iOS reads
  `apple-touch-icon`, and the splash ground (`manifest.background_color`) is the logo cream so an
  installed shortcut blends into the mark. Chrome caches the icon of an already-installed app, so
  a new mark needs a re-install.
- **Build notice**: `sw.js` only caches `res.ok` responses and never fails a request over a cache
  write; `CACHE` in sw.js and `BUILD` in app.js are bumped together on deploy, and a mismatch shows
  "NEW VERSION AVAILABLE · RELOAD" instead of quietly running an older build.

## Camera bag roadmap (Round⑱)

The bag started as a shelf of 35mm fixed-lens point-and-shoots. The expansion round is about
**different operations**, not different-looking compacts: different lens angles, focus systems,
body structures and imaging character. A body that only changes the name on the nameplate is a
filter with a label, so every profile states its own machine-readable parameters
(`assets/cameras.json`, maintained by `scripts/patch-new-cameras.mjs`, which refuses two bodies
sharing the same operation signature).

**Five experience routes** (`route`, shown as captions in CAMERA BAG):

| route | what it is | bodies now |
|---|---|---|
| `everyday` | automatic pocket cameras, one job: point and press | Big Mini BM-201, QuickSnap CL, AF35M, Instamatic, Trip 35, LC-A |
| `rangefinder` | focus by coinciding two images; you choose the light | Olympus XA, Canonet QL17 GIII |
| `mechanical` | clockwork and scales, no electronics between you and the film | Rollei 35 |
| `premium` | engineering and character, quiet operation | 35Ti, Hexar AF, μ II, Contax T2, GR1V, T4, TC-1 |
| `medium` | a bigger negative — a different frame shape, not just a bigger camera | Pentax 6×7, GA645 Professional |

**Per-body parameters.** Each profile carries: `route`, `focus_mode` (`af` | `scale` |
`rangefinder` | `slr`), `focus_system`, `exposure_system`, `shutter_character`, `frames`,
optional `gate` `{film, short_mm, long_mm, aspect}`, `viewfinder` (see the next section — what
that body's finder really shows), `hud` (flash availability, shutter readout, focus hint) and
`camera_character` (`color_cast`, `vignette`, `sharpness`, `halation_bias`, optional
`grain_bias`). The glass is not derived from `focus_mode`: it is declared per body, because two
bodies with the same focus system can show completely different things on it.

**The nameplate is data, not a guess.** The status plate prints the body's own nameplate:
`plate` when the model string is only a number or a print format (`PENTAX 6×7`, `OLYMPUS XA`,
`ROLLEI 35`, `NIKON 35Ti`, `KONICA HEXAR AF` — scripts/patch-nameplates.mjs), otherwise the
model, which is already self-identifying (`TRIP 35`, `CANONET QL17 GIII`). The finder stage
keeps a compact's LCD box (clamped 0.72–1.34) for 135 bodies, and shows a gate's real shape for
medium-format bodies — 6×7 at 1.273, 6×4.5 at 1.349 — never trimmed to 4:3.

**A gate is real.** A body with `gate` crops the view *before* film science runs, drives the
finder stage ratio, and sets the export frame ratio and the roll capacity — `rollCapacity()`
reads the profile, never 36. Pentax 6×7 prints 55×70mm on 120 (eight exposures, waist-level
screen, TTL metering, interchangeable lens); GA645 Professional prints 41.5×56mm on 120
(sixteen exposures, per its manual). An archive record carries the `format` it was shot on, so
a 120 roll never comes back labelled as 35mm. Swapping to a body with a different gate is
refused while an exposed roll is loaded; after DEVELOP or a back-door fog, the empty roll is
exchanged and the new body holds its own capacity — the counter follows the gate, never a
hardcoded 36.

**The format contract (MEDIUM FORMAT — 120 FILM).** The camera determines the frame geometry;
the film determines the photographic characteristics. Every film profile declares an explicit
`format` (`['135']` or `['120']`, a missing field reads as `['135']` so old data and old
backups keep working — no storage migration) and a `film_family` linking related emulsions.
Compatibility is a machine check, never a name guess: `filmFits(f, cam)` asks whether the
profile's declared formats include the body's roll size (`gate.film`, default `135`). A 35mm
body lists only 135 stock; a medium-format body only 120; loading a stock made for the other
size is refused with the reason stated and the roll in the camera untouched. The shelf on the
ROLL page lists only stock the body in hand takes and states its roll size; the Medium tab
appears only for 120 bodies. The 120 collection (Portra 400, Ektar 100, HP5 Plus, Tri-X 400,
Velvia 50 — all Pro initially) is not a renamed copy: each variant keeps its family's emulsion
identity (ISO, type, saturation, contrast, white balance, colour response) and is re-calibrated
for the larger negative — grain size and strength are *lower*, because a 55×70mm negative reads
finer at comparable output pixels, never exaggerated; highlights and halation are tuned per
stock. `scripts/patch-medium-films.mjs` maintains the variants and rejects any copy that only
changed the film name. `test/medium-check.mjs` measures the whole contract in real use:
8-frame and 16-frame roll counters, refusal with an untouched roll, gate-aware body switching,
export/restore round-trips, contact-sheet cells at the body's true proportions, and legacy
backups without format fields loading unchanged.

**Candidates, in priority order (8).** Olympus XA ✓ · Rollei 35 ✓ · Canonet QL17 GIII ✓ ·
Konica Big Mini BM-201 ✓ · Pentax 6×7 ✓ · Fujifilm GA645 ✓ · Nikon 35Ti ✓ · Konica Hexar AF ✓.
Specs are quoted only where a source states them; an interchangeable system says so instead of
inventing a focal length. Shutter *sound* is a separate track: per-body character (a near-silent
Hexar, a mechanical Rollei, the mirror-slap of a 6×7) is prototyped in `sounds.html` first and
merged into `app.js` only after the variants are chosen.

## Camera-specific viewfinder system (Round㊷, user-defined)

*"The viewfinder should not be a universal interface shared by every camera. It should be part of
each camera's identity."* One camera · one identity · one dedicated viewfinder: selecting a body
in the bag selects its finder with it, and that finder stays until another body is chosen.

**The config, per body** (`viewfinder` in `assets/cameras.json`, kept by
`scripts/patch-viewfinders.mjs`, which is idempotent and refuses any mark no source states):

- `id` — the design id (`<body>-vf`). The built stage carries it as `data-vf`, so the design on
  screen and the selected profile cannot drift apart.
- `optics` — `window` | `albada` | `field` | `rf` | `screen`. The boundary style is the optical
  construction, not a colour scheme: an Albada projects a bright frame, a rangefinder projects
  thin framelines, a Galilean whose window *is* the field draws the viewfield edge, a
  waist-level body draws a ground screen, a plain window draws nothing.
- `frame` — the projected frame's inset as a fraction of the displayed picture; a number, or
  `{h,v}` when a source measured the two axes differently (GR1v: 83% horizontal / 81% vertical
  coverage); `false` = the body projects no frame at all, `0` = the viewfield edge *is* the frame.
  An inset derived from a quoted coverage figure states the derivation in its source comment
  (L35AF: ~85% coverage at ∞ ⇒ lines sit ~7.5% inside each side).
- `parallax` / `parallaxPos` / `nearShift` / `closeFrame` / `ghosts` — near-focus marks printed at
  the focusing moment (top-edge-only where a manual describes a single line), a frame that slides
  for close focus, a permanent inner close-range frame, and the duplicate images a beam-splitter
  viewfinder really throws.
- `focus` + `focusShape` + `focusGeom` + `focusTone` + `focusConfirm` — the aid the body has: a
  coincident patch (soft-edged spot, oval reticle, central rectangle, Canonet's yellow patch), an
  AF frame, AF boxes that square-lock at focus (GR1v), a crosshair, zone indicators lit by the
  knob's real detents, or a ground screen. Geometry is the aid's own size, as a fraction of the picture.
- `spotMeter` + `spotGeom` — a projected spot-meter circle, drawn round regardless of the window
  aspect (TC-01).
- `lamps` — `af` | `flash` | `battery` | `slow` | `over` | `under` | `ok`, lit by the camera's own
  state (a meter out of range lights the warning; a three-LED meter lights exactly one of
  over/in-range/under), never by a tap. A lamp only exists where the manual or a first-hand
  description places it, and `flash` requires the body to have a flash.
- `readout` — `needle` (a scale with a pole, optional striped over-exposure zone, optional stop
  labels) or `lcd` (illuminated numerals, optionally along the display's edge, optionally with the
  compensation mark), with `shows`, `onPress` (a display that answers the half-press),
  `shutterScale` (a body's own LED steps) and `derive` (the aperture or shutter its meter works
  at, quoted from that body's specification).
- `warn` — the body's own out-of-range behaviour quoted from its manual: slower/faster than a
  stated exposure at its stated working aperture, what the display prints instead (`L.T.` on the
  Contax, blinking `30`/`500` on the GR1v), whether it blinks.
- `meter` / `meterScale` / `meterTicks` — an aperture scale lit inside the same window, reading
  against the shutter the EE program holds; a scale with skips in it prints only its own steps.

Numerals are measurements, not strings: the meter samples the light **arriving at the sensor**
(the live feed before the film pass — sampling the rendered field would read the film's toe lift,
not the scene), and the design's declared meter turns it into a shutter step or an f-stop on that
body's own scale. A focus needle rests at the far end with nothing locked, and an exposure-compensation or AF mark
stays unlit because the app is at compensation 0 and has no focus sensor — never faked on.

**Authenticity over decoration is the rule.** No artificial focus points, exposure marks or grids
added to make a finder look sophisticated; nothing invented. Consequences that are enforced, not
styled: the Trip 35's exposure zone sits on the top plate, not in the glass; XA has no bright-line
frame; a Hexar shows crosshairs but no shutter numerals in the finder; TC-1's display is dark
until the shutter is half-pressed; μ II and T4 draw no projected picture frame; a body with no
readout shows nothing. Complexity follows the machine — a rangefinder carries frame lines plus a
patch, a waist-level body carries a screen, pocket cameras stay minimal — and no body gets corner
brackets, because none of these bodies prints them.

**Research sources**, each kept in the patch script beside the design it produced (18 bodies):
Contax T2 (manual "Display in the Viewfinder" — Picture/Focus/Close-range frames, shutter display
at the edge, **L.T.** below 1/30 s, blinking 1/500, focus-lock lamp; camera-wiki: program
**1 s–1/500** at f/2.8, ±3 EV, **built-in flash** GN 4.6 @ ISO 100; no aperture readout in the
finder), Yashica T4/T5 (manual cameramanuals.org + authentic finder description — close-range
picture frame, focusing frame with oval reticle, parallax marks; green focus lamp and red flash
lamp at half-press; flash built in; no normal projected picture frame, so none is drawn),
Nikon L35AF (Nikon instruction sheet, cameramanuals.org — reverse-Galilean Albada bright-frame
finder **0.52×, approx. 85% coverage at ∞, −1 dioptre**; window information verbatim: picture
frame marks, parallax compensation frame marks, autofocus frame marks, focus symbols, focus
indicator needle — nothing else, so no lamps are drawn in the glass; the sheet also states
active AF 0.7 m–∞ with focus locking at half-press, a **10-second self-timer with indicator
light**, and an automatic pop-up **integral flash** GN 10 @ ISO 100 that locks the shutter while
charging), Ricoh GR1v (manual "Viewfinder Indicators": illuminated LCD overlay carrying the
field-of-view frame — measured **83% horizontal / 81% vertical** coverage, 0.43× — parallax lines
top-edge and near-focus only (0.7 m / 1.5 m), auto-focus boxes that square-lock, shutter digits
at the **left edge** blinking 30/500, AE and compensation indicators; lens f/2.8; no aperture
readout), Olympus XA (manual + test report: 0.55× brightline Albada, parallax arrows, the
double-image rectangle that fuses, a shutter needle with a striped over-exposure warnzone),
Canonet QL17 GIII (camera-wiki.org: 0.6× rangefinder with parallax-compensating moving lines,
**yellow** soft-edged coincident patch, beam-splitter ghosts, aperture scale lit by the same
window that skips f/2, readout active only with the aperture ring at "A"), Konica Hexar AF
(cameraquest.com + Wikipedia: motorised projected lines, centre crosshairs as the AF area,
± over/under LEDs and a focus-distance indicator, speeds only in the top plate LCD — no numerals
in glass; flash is the optional HX-14, so the profile carries none), Fujifilm **FUJIFILM** GA645
(dantestella.com: portrait-oriented 0.5× reverse-Galilean, static far frame plus a **moving**
parallax-corrected near frame, centre crosshair, LED readout along the bottom with
aperture/shutter/distance and a lightning-bolt flash ready mark; TTF metering; coverage 93% at
3 m–∞ / 91% near; attribution corrected from "Fuji" to Fujifilm), Nikon 35Ti (kenrockwell.com:
projected LCD framelines, shutter **or** aperture — one at a time —, flash-ready and
compensation marks, AF frame; corrected from the mistaken "Canon L35AF/AL-35AF" premise),
Pentax 6×7 waist-level ground screen (100% coverage; interchangeable DP finder system), Minolta
**TC-01 / TC-1** (camera-wiki.org: **not** an LCD viewfinder — an aspheric/roof-prism optical
real-image finder; half-press reveals shutter speeds 8/30/125/500, flash and AF O.K. lamps and a
focus scale; the **spot-meter circle is projected in the glass**; frame lines could not be
established, so none are drawn; built-in flash GN 7 @ ISO 100), Konica **KONICA** Big Mini
BM-201 (michaelfil.com + manual: bright-frame Albada with picture frame, autofocus frame and
close-up compensation marks; lamp colour semantics conflict between sources — flagged, not
resolved; all numeric status lives on an external LCD panel; attribution corrected from "Minolta"
to Konica), Olympus **μ II (MJU-II / Stylus Epic)** ("the whole viewfinder is the field of view
and picture frame" — no projected frame, near-focus/parallax lines, centre crosshair doubling as
the spot-meter area, green AF lamp flashing on failure, red flash lamp; built-in flash GN 12 @
ISO 100; the earlier "Minolta MJU-II / Leica Minica" premise was wrong), Canon AF35M
(camera-wiki.org verbatim: reversed Galilean **with** frame lines, parallax marks toward the
upper-left, centre AF spot, green zone index jumping at release, red battery lamp lit at
half-press, no focus-confirm lamp), Olympus Trip 35 (Albada bright frame + parallax marks +
zone-focus icons; the red under-exposure is a **mechanical flag behind an opening below the
finder that locks the release**, not a projected line; AUTO/"A" and the read window sit on the
top plate → nothing in glass), Ricoh Rollei 35 (bright-line finder, no focusing aid; three LEDs
stacked on the right edge red/green/red for over/correct/under per a first-hand Rollei-L report;
meter read in the top-plate cut-out), LOMO LC-A (camera-wiki.org verbatim: frame lines, parallax
error marks, **battery LED upper-left lit at half-press**, a second indicator warning shutter
below 1/30 s whose position is not stated, focus-zone indicators; zone focus
**0.8 / 1.5 / 3 m / ∞** — the detents are sourced, not invented).

**Where the marks sit.** The overlay is a separate DOM layer positioned to the contained, centred
picture, so frame lines and focusing aids line up with what the body displays and never land on
the black bars, and no finder graphic ever reaches the captured photograph. Geometry is a
fraction of the picture, so a body switch scales marks without restyling the page: placement is
keyed on the geometry and the design id, and the page never scrolls. Readouts stay behind the
tap (a real camera keeps its display dark until asked); lamps and the half-press display answer
the camera itself. The finder box stays the body's own frame shape — 135 bodies the compact-LCD
box following the displayed feed, gated bodies their real print ratio — and the overlay never
crops, stretches or distorts the captured image.

**Module ownership.** `camera/viewfinder.js` builds and paints a design; `app.js` calls it from
`renderHud()` (which runs on every body swap, so the two stay synchronised) and from the render
loop for placement. There is no `CAMERA_HUD` map, no `.focusbox`, no corner-bracket variant, and
no shared overlay component. `test/viewfinder-check.mjs` derives its assertions from each
profile's own design — a finder drawn from a guessed universal template passes the eye and fails
that gate.

## The body's own controls, the frame record and the shooting journal (added 2026-11-29, v56)

The development pass added four behaviours. All are physical, capability-gated, tested in
actual use (`test/controls-check.mjs`), and none of them touches the viewfinder system or the
film simulation.

**Capability table.** `assets/cameras.json` gains three profile fields, written only by
`scripts/patch-camera-controls.mjs` (it replaces the earlier draft `patch-controls.mjs`, which
is not shipped in the source package) and refused if a marker has no source. The researched
table, per body: `ev_comp` (range in stops, step in the body's own detents — Contax T2 ±2
**half-stops** on its rotating compensation dial · Ricoh GR1v ±2 **half-stops**, the top dial
clicks in half EV increments · Minolta TC-01 ±4 **half-stops**, the widest dial in the bag ·
Nikon 35Ti ±2 **third-stops** on the Command Dial · Hexar AF ±2 third-stops — the compensation
is real but on the machine it is set by the up/down grip buttons, stated in the profile note as
an abstraction; bodies whose compensation was *not a dial* declare nothing: the Big Mini's ±1.5
is a flash-off mode property, and the GA645's claimed ±2 could not be confirmed; the L35AF's
backlight compensation is a **lever held while pressing** whose magnitude the scanned sheet
truncates, so it is described in the profile but not modelled as a dial); `self_timer`
(Minolta TC-01 `[2,10]` — its spec states a dual-mode, cancellable, lamp-signalled countdown;
AF35M, MJU-II, XA, GA645, 35Ti, Hexar and **Nikon L35AF** declare a single `[10]` delay — the
L35AF's is stated verbatim by its instruction sheet ("10-second delay with indicator light"),
while AF35M's is existence-without-duration and MJU-II's true ~12 s is stated in the note;
bodies whose timer existence could not be established declare nothing); and
`focus_sys` (`af`/`screen` bodies carry no marks — a distance knob they never had must not
appear; zone-focus Trip 35 carries its own two zones `1.2 m → ∞`, `∞` always last; LC-A carries
its zone scale **as sourced** — camera-wiki states the detents 0.8 / 1.5 / 3 m / ∞ verbatim, so
the lever has exactly those four; XA / Rollei 35 / Canonet QL17 really focus by patch or
printed scale but no readable source states the graduations, so they carry **no marks and no
knob**, and their frames state the method as *user-selected/simulated*, never a measurement).
Internal state is always held in 1/3-stop integers; a half-stop body rounds on its own 1.5-stop
scale (`evGrad()`), so a dial only lands on detents the real machine had. A body that declared
a control not in the researched table is rejected by the patch. The controls live in the CAMERA
deck, never on the main screen. Half-pressing the shutter is the AF body's focus moment: a
projected finder confirmation stays locked while the button is held, and a display that only
answers the half-press (TC-1) lights for exactly the press — releasing or cancelling clears
both, and the half-press never exposes a frame (`controls-check` asserts all of it).

**What stays UNKNOWN — deliberately undeclared.** Timer *existence* could not be established
for Contax T2, GR1v, Big Mini, P67 and Canonet QL17 (the 10 s line quoted for the T2 belongs
to the TVS); delay *seconds* could not be established for AF35M, XA, 35Ti, Hexar (MJU-II's is
~12 s by user reports, stated in the note); *printed focus graduations* could not be
established for XA's distance-scale window, Rollei 35's scale or QL17's patch; the GA645's
claimed ±2 EV dial could not be confirmed; the L35AF's backlight-lever magnitude is truncated
in the scanned sheet, so it stays unmodelled. In the glass: **TC-01 frame lines** could not be
established — not drawn; the **Hexar's AF-confirm lamp** may be in the finder but no source
places it there — not drawn; the **LC-A's >1/30 s warning LED** position and colour are not
stated — drawn only as a lamp the meter itself drives; the **Rollei 35 LED geometry** rests on
one first-hand account (red/green/red stacked on the right edge) without a manual diagram; the
**Big Mini lamp colours** conflict between sources (manual vs reviewer) and no tie-break exists;
the **Pentax needle's marking style** is described but not drawn exactly; frame/needle/lamp
*colours* are quoted only where a description names them. Frame **coverage and magnification**
could not be measured for Trip 35, AF35M, LC-A, Rollei 35, TC-01, Contax T2, XA, QL17, 35Ti and
Hexar — their insets follow the smallest honest reading of their descriptions, not invented
precision. Those bodies show no control beyond what is sourced, and the docs claim nothing for
them — a guess is not a capability.

**Exposure compensation is an exposure stage, not a filter.** `FilmEngine.setEV(ev)` recomputes
the same linear `2^stops` gain the film's own `filter_params.exposure` uses, applied before the
tone curve — the live finder feed runs through it, so the meter reading moves with the dial.
Thirds are held as integer state (`state.ev` in 1/3 stops); a body without `ev_comp` clamps to
zero. **Ownership: the dial belongs to the body.** Changing bodies returns EV, timer and focus to
their rest positions (`resetBodyControls()` in `loadCamera`); changing film never moves them —
the new stock keeps being compensated. The manual states exactly this and `controls-check`
asserts both directions, including that the gain equals `2^(filmBase + dialled)`.

**AE lock is the body's frozen meter — and only on the bodies that really have it (added 2026-12-06, v63).** `assets/cameras.json` gains an `ae_lock` field under the same "source or nothing" discipline as the control table: the **Contax T2** ("AE Lock — freezes exposure via half-press", easymanua.ls manual p.27, confirmed by the kitamura.jp review) and the **Konica Hexar AF** ("AE lock combined with AF lock by slightly depressing shutter release", cameraquest.com/konhex.htm + Wikipedia) both hold the exposure at a half-press. No other body in the bag documents one — the GR1v has compensation and bracketing but no lock, the Nikon 35Ti's "AF lock" is a *focus* lock, and no readable source states an exposure lock for the TC-1 or the rest — so those bodies offer nothing and `toggleAeLock()` does nothing on them (no invented controls). **The meter is display-only by design** — the look is the film's own curve plus the EV dial (`FilmEngine.setEV`), never a meter-driven aperture/shutter — so the lock is faithful to what it can honestly be: it **freezes the reading** (`vfSceneLuma()` returns the held value, so the finder's own numerals, warnings and lamps stop tracking the scene and hold — on the T2 that freezes the edge shutter numeral, the in-finder evidence of a lock), the **housing states it** (a `#hudAeLock` "AE-L" diagnostic beside the ISO and flash marks — a housing statement, not a mark in the glass, honouring "no numerals in the glass" and "no invented engravings"; the Hexar's finder gets no new mark), the **frame records it** (`meta.aeLock` plus `meta.meterEv`, the meter's own scene EV at the held instant, computed the way the finder computes it — never a fabricated sensor value), and it **releases after the exposure** (the lock served that composition) or on a body change (it belongs to the body, like the EV dial, via `resetBodyControls()`). The control is an `AE LOCK` lever in the CAMERA deck, shown only where the profile declares `ae_lock`. Stated plainly as a limitation: because the image was never meter-driven, AE lock holds the *reading and the record*, not an exposure override. `test/ae-lock-check.mjs` asserts the gating, the freeze, the finder follow-through, the frame record, the auto-release and the body-change reset in a real browser.

**Self timer** (`camera/self-timer.js`, one instance, single countdown): a press with a lever
set starts the **body's own declared delay** and exposes nothing — TC-01 counts its real 2 s or
10 s, single-delay bodies count their one delay, and a value the body never declared is refused
(`selectTimer` only accepts that profile's `modes`; the lever cycles OFF → declared delays → OFF,
no invented detents). The finished countdown **is** the exposure —
`finishSelfTimer()` calls `capture({ timerFired: true })` and the shutter gate in
`camera/capture.js` treats that release as the frame itself, never as a new press (an earlier
build re-counted forever; the regression asserts exactly one frame per press and real elapsed
time). Pressing again while counting cancels; changing bodies and backgrounding the page cancel.
The lamp and the seconds count sit inside the shutter; the tick and last-seconds double chirp
are the integrated variant currently in `sounds.js` (a mechanical-relay alternative is offered
in `sounds.html` pending an audition choice).

**Frame record** (`camera/capture.js`, `exposureMeta()`): every exposure stores body id/name,
stock id/name, ISO, timestamp, EV as dialed, flash state, focus mode and distance at the
moment of capture. It is frozen per frame — a later body or film swap never rewrites earlier
frames (asserted). `storage/backup.js` whitelists the fields on export — names bounded, ISO 6–12000, timestamp finite, flash `on|off`, distances ≤24 chars — and the EV field is bounded by the **widest dial any body declares** (±4, the TC-01): a value outside every real dial is refused, not quietly clamped down. Old
backups without `meta` restore unchanged. The frame detail in the archive prints the record,
marking a dialled distance `SIMULATED` — the app never claims a measured distance (no device
API is used).

**Shooting journal** (`storage/journal.js`): a notebook per roll — title, place, weather,
subject, notes, all optional, no geolocation — in its own IndexedDB store (`journals`) mirrored
to localStorage when IDB is unavailable; `journalShape()` is the single validator used by both
the backup path and the store. Empty fields delete the notebook (an all-empty notebook is the
absence of a journal). The journal travels in the backup payload; an entry with no roll to
belong to is refused with a named reason rather than dropped silently. Editing stays available
after developing and never touches the roll record. The deck prints the notebook beside the
contact sheet; a roll with a notebook prints its line on the sheet's film-edge right band —
the top band is pixel-checked to stay untouched.

**License behaviour reviewed (PART C, unchanged code):** activation/redemption via
`licensing/license.js`, offline boot keeps a cached grant (only `unknown`/`disabled` re-lock and
clear the cache), a refund (`enabled:false`) re-locks honestly — both paths are now tested by
replacing the payhip fetch *before* app scripts run (`Page.addScriptToEvaluateOnNewDocument` in
`controls-check`). No backend was added; the account API key is not in the app; the only
external identifiers shipped are the public store URL and the product secret.

## Typography hierarchy and casing (added 2026-12-03, v60 — refinement, not a redesign)

The user's rule: **"A status label is read, not stamped."** Casing is decided by what the text
*is*, not by decoration — and no two consecutive levels of one hierarchy may both be uppercase:

- **READ in sentence case**: page titles (`Load a Film`, `Waiting Rolls`), section headings
  (`The Shooting Journal`, group captions like `Cinema Collection`, `Everyday Compact`), category
  names (`All Films / Color / B&W / Medium / Cine Neg / Collection`), status labels
  (`Selected · Available · Unlocked · Locked · Pro · Coming Soon`), preview status lines and
  prose hints. Sentence case applies identically to Classic Film, Cinema Collection and
  Medium Format — one vocabulary, one ladder.
- **PRINT in ALL CAPS**: the two deck tabs (`THE ROLL`, `CAMERA BAG`) are the page identity;
  the compact technical identity line (`400 ISO · CINEMA COLLECTION`), instrument print (counter
  labels, strip edge print), spec keys (`FOCUS · EXPOSURE · FILM`), action buttons (`LOAD FILM`,
  `DEVELOP`, `OPEN BACK DOOR`) and the manual booklet, which is printed matter. The maker line
  above a shelf group is prose instruction, not print — it sits in sentence-case prose.
- **Scale** (the `:root` ladder is still the single source): page title 24–26px bold condensed,
  section heading 15–17px bold with quiet tracking (.03em), film name 18–20px bold, technical
  metadata 11–12px medium uppercase, description 14–15px prose regular with **no letter spacing**,
  status labels 11–12px medium with .04em. Font roles unchanged (PC Cond / PC Mono / prose);
  colour tokens unchanged; no layout changes.
- **Regression**: `test/controls-check.mjs` section 8b asserts the tabs join, the deck tabs stay
  uppercase, heading sizes/tracking, the chip vocabulary regex, the name-vs-identity size split,
  zero letter spacing on descriptions, and the preview title at 24–26px.

## Release surfaces — two pages, one version (user-defined, 2026-11-28)

POCKETROLL ships on two surfaces and they must move together on every version:
1. **Production release** — https://pocketroll35.pages.dev (Cloudflare Pages, serves `master`).
   Free gate: the classic five stocks and five bodies; PRO unlocks with the Payhip licence code.
2. **Personal test line** — https://huckn1900.github.io/pocketroll/ (GitHub Pages, owner only).
   Same code; `?key=<owner secret>` opens every finished profile, and the match is kept in
   localStorage. A visitor without the key sees the released free tier. The repo stays PUBLIC:
   GitHub's Free plan does not support Pages on a private repo (the API rejects it, and flipping
   to private deletes the site). Only the SHA-256 of the secret ships in app.js
   (`OWNER_KEY_HASH`), so a public repo leaks nothing.

A release is ONE command: `node scripts/release.mjs --cf-token <cfat> --gh-token <gh PAT>` —
production first, then the `gh-test` branch (which only renames BUILD/CACHE to
`pocketroll-test-<n>`, never licensing), and both steps verify their served build marker.
Never ship one surface alone: a drift means either the owner is calibrating an old build or
the public is served content the owner has not tried. The two cache names are deliberately
different (`pocketroll-v<n>` vs `pocketroll-test-<n>`) so one browser can never mix them.

## Future content updates

New film → new profile JSON only. New camera → same. New pack → pack folder + entitlement. FilmEngine/CameraEngine keep reading configs; no core rewrite.
## Stage 5 — per-body shutter voice (audition stage, added 2026-12-06)

Every body profile carries a sourced `shutter_character` — leaf vs focal-plane,
silent vs audible — but the app has always played one generic "mirror slap + snap"
for all eighteen, which is wrong for leaf-shutter compacts (they have no mirror)
and contradicts the Hexar's famously silent electronic leaf. Stage 5 derives each
body's voice from its own documented words.

**The mapping is ours; the words are the source.** `sounds.js shutterVoice()`
reads the character string and returns synthesis parameters: loudness from the
adjectives (near-silent / famously silent 0.05, silent 0.07, quiet / measured
0.14, soft 0.2, audible 0.34, else 0.3), timbre from the noun (snap / quick /
functional 1750 Hz fast, tight / dry / small 1900 Hz short, clack 1200 Hz,
clunk / thud dark 650 Hz with a longer decay; measured lengthens the click,
functional tightens Q, dry shortens the decay), and mechanism from the
construction (focal-plane adds curtain travel, mirror slap a 190 Hz knock before
the click, thud a 95 Hz tail that outlasts the voice, metallic a 3.4 kHz
shimmer, electronic a barely-there 5.2 kHz whisper, motorized flags the wind as
advance-sound territory). Two bodies sharing a character string share a voice by
design (AF35M / L35AF); every distinct string must produce a distinct recipe —
`test/shutter-voice-check.mjs` pins all of it.

**Measured, not assumed.** The check renders all eighteen voices through an
OfflineAudioContext in headless Chrome and asserts: nothing renders silence, the
silent family (Trip35 / GR1v / Hexar) is quieter than the quiet family
(T4 / T2 / 35Ti), which is quieter than the audible family (LC-A / Rollei 35) in
rendered RMS, and the Pentax 6×7's thud really extends its voice (0.48 s vs
0.12 s). The first run failed exactly where it should have: the Hexar's whisper
tone dominated its RMS — a pure 5 kHz sine is perceptually loud at equal gain —
so the whisper (0.02 → 0.01) and the QL17's ring (×0.25 → ×0.12) came down until
"famously silent" measured silent.

**Not merged yet — the sound workflow holds.** Per the Round④ rule these voices
live in `sounds.html` (new "Shutter voice · per body" card: one button per body,
the sourced character string printed under it, plus the app's current generic
click as an A/B baseline) until the user has heard them and picked. On merge,
`app.js shutterSound()` calls the same `shutterVoice()` mapping for `state.cam`
and keeps the universal haptics (press feedback is the app's, not the body's
voice). The advance / focus / timer variants on the same page remain pending the
same audition.
## Stage 6 — metadata export: JSON sidecars (2026-12-06)

The archive already recorded everything worth keeping (per-frame `exposureMeta`:
body, film, ISO, EV dial, flash, focus, AE lock + meter reading, timestamp) but
could only export pixels. Stage 6 makes the record itself exportable — as JSON
sidecars that pair with each image.

**What ships.** `storage/archive.js` gains `frameSidecar(r, i)` (one frame's
record: the file name its image downloads as, numbering, UTC exposure time,
camera identity from the catalog — id/name/year/format/lens, film identity —
id/name/ISO/process, and the exposure block — ISO in use, EV comp, flash, focus
mode/distance, `focus_simulated`, `ae_lock`, `meter_ev`) and `rollMetadata(r)`
(roll block + every sidecar + the journal). `metadataBytes()` encodes either.
The roll viewer grows a METADATA (.json) button beside DOWNLOAD ROLL (.zip):
roll-level export from the roll view, the single frame's sidecar from the frame
view; scans hide it.

**The honesty clause.** Every sidecar and every roll export carries the same
note: these are simulation images, the metadata describes the simulated
exposure and the real camera/stock it references, it is not sensor data from a
physical camera. The key set is fixed — `test/metadata-check.mjs` pins the
exact schema, walks the whole export for any sensor-ish key (gps/serial/sensor/
imei/owner/mac/lens_code), and traces every value back to the frame's `meta`
and the catalogs. Nothing is invented: focus distances are settings (marked
`focus_simulated` when the body's distance was a simulation), exposures are
computations, and no GPS, serials, or measured values ever appear.

**Naming fix that came with it.** Archive downloads used to go through
`download(url, n)`, which prefixes the CURRENTLY LOADED film's id — a Portra
frame downloaded while Gold 200 sat in the camera came down wearing the wrong
film's name. `downloadFile(url, name)` now names archive exports exactly
(`roll_<id>_<n>.jpg`, `scan_<id>.jpg`), matching the sidecar's `file` field;
the current-camera escape-hatch download keeps the film-id naming, where it is
correct. Contact-sheet naming is Stage 7 territory.

**Tests.** `test/metadata-check.mjs` (headless Chrome, real shot+developed
roll): schema pinned, values traced to `meta` and the catalogs, honesty note
present, file names match, JSON round-trips, METADATA button wired in both
viewers. archive-check (10/10) and controls-check (70/70) still green.

**Not yet:** the whole-roll ZIP still carries the flat `frame_NN.jpg` +
roll.json shape. Stage 7 folds these sidecars into the
`POCKETROLL_ROLL_001/{Originals,Developed,ContactSheet,Metadata,Journal.json}`
archive with the contact sheet inside and the optional PDF.
## Stage 7 (part 1) — whole-roll archive & photo book (2026-12-06)

The whole-roll export grew from a flat pile of JPEGs into an honest archive
folder, and the roll gained a book.

**The ZIP.** `rollZip()` now writes one folder, `POCKETROLL_<roll id>/`:
`Developed/frame_NN.jpg` (the prints, full resolution, untouched bytes),
`ContactSheet/contact_sheet.jpg` (rebuilt from the record by the same darkroom
generator — `buildSheet()` took an optional label source so an archived roll's
sheet carries the record's own camera/film/journal labels), `Metadata/` (one
JSON sidecar per frame + `roll.json`), `Journal.json` when the roll has a
notebook, and a `README.txt` that states plainly what the folder is and is not.
Still stored, never compressed: the prints are already JPEG.

**The honesty question, settled in the open.** The update spec listed an
`Originals/` folder next to `Developed/`. POCKETROLL applies the film
simulation AT capture — the stored blob IS the developed render; there is no
separate pre-simulation artifact on the shelf. Shipping an `Originals/` folder
would mean either duplicating `Developed/` or storing every frame twice (2×
device storage — a product decision), and an empty or duplicated folder is
exactly the kind of pretense this app refuses. The archive carries what exists;
the README says what it is. Storing digital negatives (raw captures) alongside
the renders is a candidate follow-up if the user wants it.

**The photo book.** `pdfFor()` writes a minimal PDF with no library and no
re-encoding: a cover (roll facts + the honesty clause) then one page per frame
at the frame's own proportions, each frame's JPEG embedded as a DCTDecode
stream — the very bytes the archive holds. Byte offsets are tracked exactly;
`test/zip-pdf-check.mjs` re-reads every xref offset against the object it
claims to point at, counts the DCTDecode images, and checks the cover states
what the book is. A frame whose image never settled gets no page, and the
cover says how many pages the book could print. Cover text is ASCII
(Helvetica's standard encoding) — an em dash prints as a dash, nothing else is
dropped. The roll viewer grows a PHOTO BOOK (.pdf) button beside the zip and
the metadata button.

**Frame details.** The frame viewer now carries the catalog facts behind the
frame's record: LENS (focal + aperture + year) and PROCESS (the stock's
development), from the material library only.

**Naming.** Contact-sheet downloads were named `<current film id>_sheet.jpg` —
the same mislabeling family Stage 6 fixed for frames. The sheet on the deck
belongs to the roll most recently developed; that record now names it
(`roll_<id>_contact_sheet.jpg`).

**Tests.** `test/zip-pdf-check.mjs` (new): ZIP central-directory parse, JPEG
SOI on prints + sheet, sidecar/roll.json/README content, xref offset
verification, page count, viewer wiring. Pitfall worth keeping: a regex inside
an evalIn template literal loses its backslashes (`\s` arrives as `s`) —
double them (`\\s`) or the page gets a different regex than the file shows.
Regressions: metadata-check, archive-check, controls-check 70/70,
deploy-surface green.

**Not yet:** a PDF *toggle* (the book is an export action today), PDF
visual-render verification (structure is machine-checked; a human should open
one), and the `Originals/` decision above.
## Stage 5 (merged) & Stage 8 — per-body shutter voice in the app, usage statistics (2026-12-06, v64)

**The shutter voice merged.** The user picked the measured defaults, so the
per-body voice left the lab: `shutterVoice()` + `renderShutter()` moved
verbatim out of sounds.js into `camera/shutter-voice.js` — a SHELL module both
surfaces load. The app's `shutterSound()` now renders the body in hand's own
voice from its sourced `shutter_character` (a body with no character falls back
to the old generic click — the defaults are the defaults); the haptic stays
universal because it is the app's, not the body's. sounds.html keeps its
audition wrappers (`bodyShutter`/`genericShutter`) around the same module, so
per-body tuning stays one edit away and the A/B page never diverges from what
the app plays.

**Stage 8 — camera usage statistics, local only.** `usageStats()` counts what
the records already hold: developed rolls plus, while it is undeveloped, the
roll still in the camera (its live frames — once a roll meets the developer its
frames live in the archive record and the strip keeps showing them, so counting
both would double the shelf). Per-frame `meta` names the body and the film at
the moment of exposure, so the tallies are per-body honest; a frame whose
record never settled still counts as an exposure, and the body/film tallies
only name what was actually recorded. The gallery grows one note under the
shelf — `ON THIS DEVICE — N exposures · N rolls developed · most-shot body: X
(n) · most-used film: Y (n) · … nothing is tracked, nothing leaves here` — and
hides itself entirely on an empty archive. Camera display names are
`brand + model` (the profiles have no `name` field; the same construction the
roll records use).

**Tests.** `test/shutter-merge-check.mjs` (module loaded in the app context,
mapping deterministic, shutterSound runs, app source wires the character into
renderShutter, old generic click gone, SHELL + index carry the module, a real
capture still works end to end) and `test/usage-check.mjs` (counts on a real
developed roll, the double-count guard, the undeveloped-roll path, favorites,
the note renders in catalog words and hides when empty). Harness lessons kept
in the files: autoshot tests need `--use-fake-device-for-media-stream` (the app
has no stand-in scene — "the finder shows the sensor or it shows nothing"), a
live frame's `url` settles only once its jpeg has encoded, and live frame
fields are `url`/`t` while archive-record frames are `u`/`t`.

Regressions all green: zip-pdf, metadata, archive, controls 70/70,
portrait-sheet, deploy-surface (24 shell entries), features, export
(1920×1080 native), pwa, roll, sound-smoke, shutter-voice-check. v64 ships to
both surfaces together.
