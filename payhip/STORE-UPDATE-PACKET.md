# POCKETROLL 35 — PAYHIP STORE UPDATE PACKET

Prepared 2026-12-07 · Status update 2026-12-07 (owner): **IMAGES DONE** — the owner's final
10-image set (`PocketRoll35_Portrait_Reference_Style_NoFooter.zip`) is uploaded to the live
store and approved; §5 below is superseded by it (§13). The title / description / FAQ /
delivery-file / price-display edits in this packet remain **pending owner action**.
Every number below was verified against the app's own data and the live page was captured
read-only before writing this (evidence in `scratch/payhip-before.json` + 2 screenshots).

---

## 0. The access reality (why this is a packet and not "already done")

- Payhip's public API covers **coupons + license keys only** — there is no product-edit
  endpoint ([help.payhip.com/article/347](https://help.payhip.com/article/347-public-api),
  last updated 2025-08-05: "In the future, we plan to expand the API"). The product page
  therefore **cannot** be edited through the API, with any key.
- No Payhip dashboard credentials exist on this machine. The product secret (`prod_sk_…`)
  lives only in the Worker env (`docs/license-service.md`) and authenticates license calls
  (verify/enable/disable/usage) — it cannot edit a product.
- payhip.com is Cloudflare-blocked for headless Chrome and datacenter fetchers, but a
  **headed** browser on this machine reaches it fine (verified 2026-12-07 with
  `scratch/payhip-before.mjs`). So the live edit is doable from here **with the owner's
  login in the window**.

**Two ways to apply — owner picks:**

- **A (agent edits, owner logs in):** a Chrome window is launched here with CDP; the owner
  types their Payhip login **themselves into that window** (the agent never sees or stores
  credentials); the agent then navigates Products → PocketRoll 35 Pro and performs every
  edit below via CDP, **pausing before the final Save** so the owner can review the filled
  form. Existing orders, customers and licenses are never touched.
- **B (owner edits, agent prepares):** the owner applies §2–§8 in their own browser.
  Estimated time: ~10 minutes. Everything needed is below, paste-ready.

---

## 1. Before → after (live page captured 2026-12-07, read-only)

| item | BEFORE (live, captured) | AFTER (this packet) |
|---|---|---|
| Title | "PocketRoll 35 Pro License — every film & camera, one-time US$4.99" | "PocketRoll 35 Pro — Unlock 50 Film Profiles & 18 Cameras" |
| Film count | **"15 FILM STOCKS"** (v42-era) | **50 FINISHED FILM PROFILES** (5 free + 45 Pro) |
| Camera count | **"10 CAMERA BODIES"** (v42-era) | **18 CAMERA BODIES** (5 free + 13 Pro) |
| Darkroom / contact sheet / 36-frame rolls | listed **under** "What's included in pro?" → reads as Pro-only | explicitly **FREE, forever** — part of the camera itself |
| Price display | **"On Sale" badge** + $4.99 / US$4.99 (fake discount) | single **US$4.99**, no sale badge, no struck-through price |
| Delivery file | **"You will get a TXT (1KB) file"** (pre-v65 README) | `payhip/PocketRoll35-Pro-Activation-Guide.txt` (4,006 B, complete) |
| Images | 3 old v42-era images (1254×1254 cover + two 1080×~22xx phone shots) | brand cover + **9 real v65 screenshots** in the §5 order |
| FAQ | none | 8 Q&As (§4), all verified against real app behaviour |
| Video | empty iframe, nothing embedded | see §6 — needs an owner decision |
| Site link in description | https://pocketroll35.pages.dev/ ✓ | unchanged ✓ |
| Trademark NOTICE | present ✓ | kept verbatim ✓ |
| "Generate unique license keys" | on ✓ | **must stay on — do not touch** |
| Price amount | US$4.99 | **unchanged — US$4.99** |

---

## 2. New title (paste into the product Name field)

```
PocketRoll 35 Pro — Unlock 50 Film Profiles & 18 Cameras
```

---

## 3. New description (paste-ready; replaces the current description in full)

```
POCKETROLL 35 PRO — THE COMPLETE FILM CAMERA EXPERIENCE

A camera, not a filter.

POCKETROLL 35 turns your phone into a 35mm film camera. Choose your camera body, load your
film stock, and shoot — one frame at a time, 36 exposures to a roll. Every shutter press
captures a latent frame; the whole roll develops in the darkroom, and every developed roll
prints an automatic contact sheet and joins your personal film archive. Shoot first,
develop later. Keep the ritual.

WHAT PRO ADDS — US$4.99, ONE-TIME
• 45 additional finished film profiles — the Classic Film Library (Kodak, Ilford, Fujifilm,
  CineStill, LomoChrome, Agfa, Ferrania, Foma and more) and the Cinema Collection: our own
  original stocks inspired by cinema's visual language
• 13 additional camera bodies — from the Olympus Trip 35 and Canon AF35M to the Contax T2,
  Ricoh GR1v, Minolta TC-01, Nikon 35Ti and Pentax 6×7
• 50 finished film profiles and 18 camera bodies in total
• Each body keeps its own viewfinder, lens character and controls; each stock keeps its own
  colour science, split-toning, halation and ISO-appropriate grain
• Your roll follows the film, not the camera — swapping bodies never resets it

WHAT STAYS FREE, FOREVER
• 5 film profiles and 5 camera bodies — the complete 36-frame shooting experience
• Darkroom development, automatic contact sheets and the personal film archive — they are
  part of the camera itself, never a paid add-on
• No install: PocketRoll 35 works directly in your mobile or desktop browser
• Offline shooting, no account — your photographs, rolls and archive stay on your device

THE DETAILS
• US$4.99 — one-time purchase. No subscription. No recurring payments.
• One license per device. Changed phones or cleared your browser? Email your receipt to
  pocketroll35@gmail.com and the binding is released for re-activation.
• The unlock works offline for up to 30 days; whenever you are back online it re-checks and
  renews itself. A refunded code is the only thing that re-locks the Pro shelves — your
  photographs are never touched.
• Expansion Packs are separate products, sold individually. They are not included in Pro,
  and a Pro code never unlocks them.

HOW TO ACTIVATE — about two minutes
1. Your unique license key arrives with your Payhip receipt.
2. Open https://pocketroll35.pages.dev/ — iPhone, Android, tablet or desktop browser;
   no APK download.
3. SETTINGS → ENTER YOUR PRO CODE → paste your key → CHECK CODE.
4. Start shooting. The unlock is kept on your device.

FAQ

Do I need to install an app?
No. PocketRoll 35 works directly in your mobile or desktop browser.

Is this a subscription?
No. Pro is a one-time US$4.99 purchase.

How many films and cameras are included?
50 finished film profiles and 18 camera bodies in total (5 films + 5 bodies are free;
Pro adds 45 films + 13 bodies).

Are the darkroom and contact sheets included in Free?
Yes. They are part of the core camera experience and remain free.

How do I activate Pro?
A unique license key is delivered with your purchase receipt. Enter it in Settings and
press Check Code.

Can I use it offline?
Yes. Pro remains available offline for up to 30 days before online renewal is needed.

What happens if I change phones?
Contact pocketroll35@gmail.com with your purchase receipt to request a license transfer.

Are my photographs uploaded?
No. Photographs, rolls and archives remain on your device. License checks send your code
and a random installation ID to the license service.

Load a roll. Choose your camera. Make every frame count.
Welcome to PocketRoll 35.

NOTICE: POCKETROLL is an independent emulation project — not affiliated with, endorsed by,
or sponsored by Eastman Kodak, Fujifilm, Harman (Ilford), CineStill, Lomography, Foma,
Ferrania or any camera maker. Film and camera names used here (Kodak Gold, Portra, Ilford
HP5 Plus, Fujifilm Velvia, CineStill 800T, Olympus Trip 35…) identify the real products our
engine models after and are trademarks of their respective owners. Every image the app
produces is generated by its own code — not a photograph taken on film.
```

Notes on the copy:
- The trademark NOTICE is the **live page's existing text, kept verbatim** (it is accurate
  and complete; the full version also ships in the delivery guide and the app's manual).
- No unverified promises: nothing about "instant" refunds, anti-cracking, or features beyond
  what the v65.1 production E2E actually proved (7/7 phases green, `docs/v65.1-status-report.md`).
- Darkroom / contact sheets / 36-frame rolls are explicitly FREE — never Pro-exclusive.
- Expansion Packs are explicitly NOT included in Pro.

---

## 4. FAQ

The 8 Q&As are inside the §3 description (Payhip's product editor has no dedicated FAQ
field — the description is where they live). Every answer was verified against the real
system: counts from `assets/films.json` / `assets/cameras.json` (§12), activation flow from
`licensing/license.js` + the live SETTINGS UI, 30-day grace + renewal from the license
Worker (E2E-verified), transfer route from `scripts/license-admin.mjs`, privacy from
`docs/license-service.md` (KV keeps only a SHA-256 hash of the key + device id — no PII).

---

## 5. Images — upload order

> **SUPERSEDED 2026-12-07 (owner):** the live store now carries the owner's final set —
> `PocketRoll35_Portrait_Reference_Style_NoFooter.zip`, 10 images (01 cover + 02–10 content) —
> uploaded by the owner and approved as final. The table below is kept only as the historical
> plan; do not upload these. See §13 and the freeze rule there.

Delete the 3 old v42-era images, upload these in this order (all real app captures, nothing
drawn or generated):

| # | file | shows | size |
|---|---|---|---|
| 1 | `payhip/PocketRoll35-cover.png` | brand cover | 1000×1250, 2.1 MB |
| 2 | `payhip/page-shots/01-main-ui.png` | finder / main camera UI | 780×1688 |
| 3 | `payhip/page-shots/02-film-shelf.png` | Film Library (shelf with Locked · Pro chips) | 780×1688 |
| 4 | `payhip/page-shots/03-film-preview-locked.png` | Pro film preview (UNLOCK PRO) | 780×1688 |
| 5 | `payhip/page-shots/04-camera-bag.png` | Camera Collection (the bag) | 780×1688 |
| 6 | `payhip/page-shots/05-camera-preview.png` | Camera body preview | 780×1688 |
| 7 | `payhip/page-shots/06-settings-pro.png` | Pro unlock page (SETTINGS → PRO) | 780×1688 |
| 8 | `payhip/page-shots/08-archive.png` | Film Archive | 780×1688 |
| 9 | `payhip/page-shots/09-contact-sheet.png` | Contact Sheet | 780×1688 |

**Open question for the owner:** `payhip/page-shots/07-manual-pro.png` (the manual's PRO
ACCESS page) is the only one of the nine shots not in the recommended display order above.
Payhip's gallery accepts more images — say the word and it goes in as #8 (between the
settings-pro shot and the archive), completing the Pro story. Default: follow the order
exactly as listed (9 images).

---

## 6. Video — what Payhip supports (researched 2026-12-07)

Finding: Payhip product pages **do not display an uploaded MP4 directly**. The official
product guide says video is embedded "by adding a link from platforms such as YouTube,
Vimeo, or SoundCloud" ([help.payhip.com/article/59](https://help.payhip.com/article/59-adding-a-digital-product)).
Two native facts that matter:
- Product **files** can include video (up to 5 GB each) — `reels/demo-15s.mp4` (2.5 MB,
  15 s, 1080p: finder → shutter → latent frames → darkroom → finished roll → unlock Pro)
  can be shipped as an extra download, natively, no third party.
- The **Beta Content Editor** (post-purchase download page) supports embedded videos —
  that is after the sale, not on the sales page.

Options (owner picks; per the brief, no unconfirmed third-party service is used):
- **A — YouTube (unlisted) or Vimeo:** owner uploads `reels/demo-15s.mp4` to their own
  YouTube/Vimeo, pastes the link into Payhip's video field → the demo plays **on the product
  page**. Needs the owner's account + explicit OK (third-party service).
- **B — bundle as a product file (native, no third party):** `reels/demo-15s.mp4` is added
  to the product's download files → every buyer receives the demo. Not visible on the sales
  page, but zero dependencies. Recommended even if A is declined.
- **C — both.** Recommendation: **C** (A for the sales page, B as a bonus file).

---

## 7. Price display fix — remove the fake "On Sale"

The live page shows an **"On Sale" badge with $4.99 / $4.99** — a discount that does not
exist. Fix in the product's pricing settings:
- Clear/remove any **sale price / compare-at price** field so the product shows the single
  price **US$4.99** with no badge and no struck-through number.
- **Do not** change the $4.99 amount, add a discount, or create a coupon code.
- The "US$4.99 — ONE-TIME PURCHASE" line in the description stays as is.

---

## 8. Delivery file replacement

1. In the product's files/downloads section, **remove the old ~1 KB TXT** (the pre-v65
   README — the page currently advertises "You will get a TXT (1KB) file").
2. Upload **`payhip/PocketRoll35-Pro-Activation-Guide.txt`** (4,006 bytes). Content
   checklist — all eight required items verified present:
   - [x] activation steps (open site → SETTINGS → ENTER YOUR PRO CODE → CHECK CODE)
   - [x] one-device-per-license rule (+ how to get it released)
   - [x] offline usage instructions
   - [x] 30-day offline grace + automatic online renewal
   - [x] refund & re-activation explanation ("already bought before this guide" carry-over)
   - [x] privacy statement (what leaves the device; license service keeps no PII)
   - [x] support contact (pocketroll35@gmail.com + Payhip receipt reply)
   - [x] full trademark disclaimer
   - [x] Expansion Packs explicitly separate from Pro
3. If the **Beta Content Editor** is enabled for this product, the file must be re-uploaded
   **inside the editor** (files added via the simple uploader are hidden while it is on —
   [help.payhip.com/article/361](https://help.payhip.com/article/361-content-editor)).
4. **Keep "Generate unique license keys for each sale" CHECKED** (Advanced options) — the
   whole license chain depends on per-buyer keys.
5. Do **not** touch existing orders, customers, licenses or the refund policy.

---

## 9. Dashboard walkthrough (click-by-click, for option B or for review of option A)

1. payhip.com → log in → **Products** → **Edit** on "PocketRoll 35 Pro License…".
2. **Name** → replace with the §2 title.
3. **Description** → select all, replace with the §3 block (it contains the FAQ).
4. **Images** → delete the 3 old images; upload the §5 list in order (drag to reorder if
   the uploader does not keep order).
5. **Video** (only if §6 option A/C was approved) → paste the YouTube/Vimeo link.
6. **Pricing** → remove the sale/compare-at price per §7. Amount stays US$4.99.
7. **Files** → per §8 (remove 1 KB TXT, upload the Activation Guide, keep license-key
   generation checked).
8. **Review the whole form**, then save. (Option A: the agent stops here and asks the owner
   to confirm before clicking save.)
9. After saving: run the §11 checklist on the live page, desktop + phone.

---

## 10. DO NOT TOUCH (owner-confirmation-only list, per the brief)

- Product price amount (stays US$4.99) · refund policy · payout account
- License-key generation rules (stays: unique keys per sale, checked)
- Existing customer orders, licenses, downloads
- Anything that costs money
- The product itself is never deleted or recreated (a new product would orphan the
  `PRODUCT_KEY = 'ajTMF'` binding in the license Worker and every existing key)

---

## 11. Verification checklist after the edit goes live

- [ ] Title reads "PocketRoll 35 Pro — Unlock 50 Film Profiles & 18 Cameras"
- [ ] Description shows **50** film profiles / **18** camera bodies; the strings
      "15 FILM STOCKS" and "10 CAMERA BODIES" appear nowhere
- [ ] Darkroom / contact sheets / 36-frame rolls are presented as **free**, not Pro-only
- [ ] Price shows a single **US$4.99** — no "On Sale" badge, no struck-through price
- [ ] Images: cover first, then the 9 shots in §5 order; all sharp on a phone
- [ ] Download is `PocketRoll35-Pro-Activation-Guide.txt` (~4 KB); the 1 KB TXT is gone
- [ ] "Generate unique license keys" still checked (verify in the product's Advanced options)
- [ ] https://pocketroll35.pages.dev/ link in the description opens the app
- [ ] The app's Pro buttons still open https://payhip.com/b/ajTMF (source-verified:
      `licensing/license.js` PAYHIP_STORE_URL — unchanged by this packet)
- [ ] Mobile: product page renders, buy button obvious, text readable (owner's phone)
- [ ] Checkout + license delivery + activation: not re-run here (no unauthorized purchase);
      last proven green in the v65.1 production E2E, 7/7 phases

---

## 12. Numbers audit (verified 2026-12-07 against the app's own data)

`node scratch/store-packet-check.mjs`:
- `assets/films.json`: 51 entries = **5 free + 45 pro + 1 expansion** (the expansion entry
  `superia400` is tier "coming" — correctly excluded from "finished"; store copy never
  advertises it as purchasable, per v65.1 report §10.5) → **50 FINISHED FILM PROFILES** ✓
- `assets/cameras.json`: **18 = 5 free + 13 pro** ✓
- `payhip/PocketRoll35-Pro-Activation-Guide.txt`: "Pro adds 45 finished film profiles and
  13 camera bodies to the free set (5 films + 5 bodies)" ✓ consistent
- Title, description, FAQ, delivery file all state the same numbers ✓

---

## 13. Progress log

| date | item | state |
|---|---|---|
| 2026-12-07 | live page captured read-only; packet prepared | done (this file) |
| 2026-12-07 | **final product image set designed + uploaded by owner + approved**: `PocketRoll35_Portrait_Reference_Style_NoFooter.zip`, 10 images — 01 cover, 02–10 content | **DONE, live, FROZEN** |
| 2026-12-07 | title / description / FAQ / delivery-file / price-display edits (§2–§4, §7, §8) | pending owner action |
| 2026-12-07 | phase pivot: visual polish closed; focus = traffic + first real sale | active |

### The approved image spec (freeze rule — binding for all future product images)

- Simple, real, photography-magazine feel; real PocketRoll 35 sample frames as the subject.
- Full-bleed photo + sparse text overlay; **original photo proportions kept — no crop, no
  stretch, no change to what the photo actually shows**; tone / contrast / clarity may be
  adjusted; the original film-grain texture stays.
- Cover (01) keeps exactly: POCKETROLL 35 · "A camera, not a filter." · Shoot · Develop ·
  Archive · 50 film profiles · 18 cameras. Layout is confirmed — not to be redesigned.
- The nine content images (02–10): no repeated brand name, no repeated tagline; each carries
  its own photography-theme title + one short subtitle; the meaningless footer furniture
  (35MM FILM STUDY · FRAME XX / 09 · centre rule) is gone and stays gone.
- **Do not redesign the approved cover or the nine content images. Do not drift the confirmed
  brand-visual direction.** Any future product image must stay inside this style.

Authoritative commercialisation status lives in `docs/commercialization-progress.md`.
