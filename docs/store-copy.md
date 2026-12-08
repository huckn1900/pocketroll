# Store listing copy — POCKETROLL 35

**Current distribution (revised 2026-11-27):** free **Web Demo** (this PWA) → **Pro unlock US$4.99 one-time on Payhip** (license key arrives with the receipt; entering it in Settings unlocks every finished stock and body in the web app, permanent) → **Expansion Packs** (Film/Camera packs, same Payhip template, purchased individually, permanently unlocked). Store listings below stay **deferred** — selling happens off-store, so no Play/Apple fees are paid; a native wrapper would reuse the same license code. See `docs/architecture.md`.

App name **POCKETROLL** is invented (no third-party trademark collision found in initial web checks; re-check exact name in Play Console / App Store search before committing). Brand/model names below are used **descriptively** (nominative use): no logos, no implied endorsement, disclaimer included — per docs/research.md trademark analysis (risk: LOW).

## Google Play
- **Title (≤80):** `POCKETROLL — 35mm Film Camera Experience`
- **Short description (≤80):** `A real film camera on your phone: 36 frames per roll, develop later, keep the sheet.`
- **Full description (≤4000):**
  > POCKETROLL is not a filter app. It is the experience of shooting film — the look comes from the experience, not the other way around.
  > Pick a body from 18 camera bodies (5 free; 13 more with Pro — Olympus Trip 35, Canon AF35M, Yashica T4, Contax T2, Ricoh GR1v, Minolta TC-01, Lomo LC-A…) and load one of 50 finished film stocks (5 free; 45 more with Pro — Ilford HP5+ & FP4, Kodak Gold, Portra, Ektar, Fujifilm Velvia, Cinestill 800T…). Each stock has its own color science — tone curves, split-toning, halation, ISO-appropriate grain — and your roll keeps it from loading to archive.
  > The ritual is the product: only 36 exposures per roll; shutter and film-advance feedback with every shot; frames stay LATENT until you develop the whole roll in the darkroom; every developed roll prints an automatic contact sheet and lands in a dated film archive. Opening the back door before developing fogs your frames — like a real camera. The interface is the back of a compact camera: LCD viewfinder readout, frame counter, DX canister label, film door. Your roll follows the film, not the camera — swapping bodies never resets it. Works offline. No account. Your photographs, rolls and archive stay on your device; the only network calls are license checks (your code and a random device id go to our license service, which verifies with the store).
  > Full roll: the free set is 5 films + 5 bodies so you can feel the whole ritual first; the Pro unlock (US$4.99 one-time) adds every other finished film stock — the classic library and the Cinema Collection, our own original stocks inspired by cinema's visual language (no film frames, stills or studio branding used) — and the other 13 camera bodies; your code unlocks the app, permanently, on one device.
  > *Kodak, Fujifilm, Ilford, Olympus, Canon, Nikon, Yashica, Contax, Ricoh, Minolta and Lomo are trademarks of their respective owners. POCKETROLL is independent and not affiliated with or endorsed by any brand; names are used descriptively only.*
- **Category:** Apps for Entertainment → Photography. **Pricing:** deferred — today the web demo sells off-store (Payhip license code); if listed later: free app (classic 5+5) + one-time Pro unlock IAP.
- **Privacy:** photographs and processing stay on-device (browser storage); the license service receives the code and a random device id for activation checks and stores a hash of the key plus the device id — no name, email or payment details. Declare accordingly in the data-safety form (not a bare "No data collected"): activation records exist server-side.

## App Store
- **Title (≤30):** `POCKETROLL Film Camera`
- **Subtitle (≤30):** `Shoot film, not filters`
- **Promo text (≤170):** `Only 36 exposures per roll. Frames stay latent until you develop the whole roll — then it prints a contact sheet and joins your film archive.`
- **Keywords:** film, analog, 35mm, grain, retro, camera, vintage, roll, develop, halation, kodak
- **Description:** same body as Play full description, trimmed to ~3 paragraphs + the trademark disclaimer line. Category: Photo & Video. Pricing: free + one-time "full film shelf" IAP.
- Screenshots: use `test/calibration.html` grid crops + app UI shots (cream body, viewfinder, counter).

## Payhip product page (live: https://payhip.com/b/ajTMF)

The live page is the store. Its copy must stay in step with the app and with the delivery
file (`payhip/PocketRoll35-Pro-Activation-Guide.txt`) — one story, three places.

**Update 2026-12-07:** the live page was re-captured read-only (`scratch/payhip-before.mjs`
→ `scratch/payhip-before.json` + desktop/mobile screenshots): the v42-era numbers, the
"On Sale" $4.99/$4.99 badge and the "You will get a TXT (1KB) file" line are all still
there, exactly as the 12-06 audit found. The full replacement copy, image order, video
options and dashboard walkthrough are prepared in `payhip/STORE-UPDATE-PACKET.md`; nothing
on the live store has been changed yet — Payhip's API cannot edit products (coupons +
license keys only, help.payhip.com/article/347) and the dashboard edit needs the owner's
login. Note: payhip.com is Cloudflare-blocked for headless Chrome and datacenter fetchers,
but a headed browser on this machine reaches it fine.

**Update 2026-12-07 (images, owner-final):** the store's image set is **done and frozen**. The
owner designed, uploaded and approved a 10-image set (`PocketRoll35_Portrait_Reference_Style_NoFooter.zip`:
01 cover + 02–10 content) in a simple, real, photography-magazine style — real PocketRoll 35
sample frames, full-bleed with sparse text, original proportions (no crop/stretch), grain kept.
The cover keeps POCKETROLL 35 · "A camera, not a filter." · Shoot · Develop · Archive · 50 film
profiles · 18 cameras; the nine content images carry independent theme titles and no repeated
brand/tagline/footer furniture. The packet's §5 screenshot order is superseded. **These images
are not to be redesigned, and any future product image must stay in this style.** The remaining
packet edits (title/description/FAQ/delivery file/price display) are still pending owner action.
With the visuals closed, the phase focus is traffic and the first real sale
(`docs/commercialization-progress.md`).

**Unified numbers (v65):** 50 finished film stocks (5 free + 45 with Pro) · 18 camera bodies
(5 free + 13 with Pro) · US$4.99 one-time · one device per license · Expansion Packs sold
separately and never folded into the Pro promise.

**Activation steps (identical in page, guide and app):** buy → unique license key in the
receipt → open https://pocketroll35.pages.dev → SETTINGS → ENTER YOUR PRO CODE → CHECK CODE.
One device per key; changing phone or clearing site data = email the receipt to
pocketroll35@gmail.com and the operator releases the binding (`license-admin.mjs reset`).
Refund = key deactivated at the next online check; offline never revokes.

**Audit findings (2026-12-06, read-only — store changes need the owner's confirmation):**
1. Live page still says **15 FILM STOCKS / 10 CAMERA BODIES** (v42-era numbers). Replace with
   the unified numbers above.
2. Delivery file on the page is still the old **1 KB TXT** (pre-v65 README). Replace with
   `payhip/PocketRoll35-Pro-Activation-Guide.txt` (3.2 KB: activation, one-device rule,
   refund + transfer policy, trademarks).
3. The page shows an **"On Sale" badge at $4.99 / $4.99** — no discount exists. Remove the
   sale pricing so the one-time price reads clean.
4. Keep: "Generate unique license keys" checked (the whole license chain depends on it),
   trademark disclaimer, contact route pocketroll35@gmail.com.
5. Product imagery: nine real v65 screenshots in `payhip/page-shots/` (finder, shelf with
   Locked · Pro chips, locked-stock preview with UNLOCK PRO, camera bag, body preview,
   settings PRO facts, manual PRO ACCESS, archive, contact sheet) + the 15 s demo
   `reels/demo-15s.mp4` are ready to upload.

## If store review pushes back on brand names
Fallback plan (invented shelf names, same params in films.json): `Tri-X → TRINITY 400`, `HP5+ → SILVERLINE 400`, `Portra 160 → PORCELAIN 160`, `Gold 200 → MARIGOLD 200`, `Velvia → VERDE 50`, `Cinestill 800T → CINEBURG 800T`, etc. — keep `story`/`status` metadata internal only. The engine reads ids, so renaming display names is a JSON-only change.

## Submission checklist
1. Play Console account ($25 one-time) → fill data-safety form → closed testing 12 testers × 14 days → open testing → production.
2. Apple Developer ($99/yr) — deferred; distribution today is web + Payhip license keys. A Capacitor wrap reusing the same engine and the same code is possible later, no store fees yet.
3. Icon: `assets/brand/pocketroll-icon-512.png` (512×512, downscaled from the approved master by `scripts/make-brand.mjs`). App screenshots from the running app.
4. Re-verify "POCKETROLL" availability in both stores before paying fees.
