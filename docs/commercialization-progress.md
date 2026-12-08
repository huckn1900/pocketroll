# POCKETROLL 35 — commercialization progress

Authoritative status for everything commercial. Technical/release truth lives in
`docs/v65.1-status-report.md`; store copy canon in `docs/store-copy.md`; the pending Payhip
dashboard edits in `payhip/STORE-UPDATE-PACKET.md`.

## 1. Surfaces & offer (live)

| thing | value |
|---|---|
| product site | https://pocketroll35.pages.dev/ (production, v65.1) |
| personal test line | https://huckn1900.github.io/pocketroll/ (owner-key unlocked) |
| Payhip store | https://payhip.com/PocketRoll35 |
| Pro product | https://payhip.com/b/ajTMF — US$4.99 one-time license key, one device per license |
| positioning | "Turn your phone into a 35mm film camera." · "A camera, not a filter." |
| offer contents | 50 finished film profiles (5 free + 45 Pro) · 18 camera bodies (5 free + 13 Pro); darkroom/contact sheet/36-frame rolls are free forever |

## 2. Acceptance & trust (done)

- v65.1 Production E2E: seven phases green against the live store chain with a real 100%-off
  test order — activation, 45+13 unlock, refresh persistence, offline grace, online renewal,
  second-device refusal, revocation re-lock with photo/roll/archive integrity. Report:
  `docs/v65.1-status-report.md`.
- License service hardening: KV device-binding fails closed (no credential without a reliable
  binding), rate-limit and verdict caches fail open, 50/50 Worker regression cases.
- Offline PWA bug (SW fetch handler) found by E2E and fixed; regression test now pins offline
  navigation.
- Trademark compliance shipped (manual section + Settings notice + delivery README).

## 3. Store visuals (DONE — FROZEN 2026-12-07)

The final 10-image set (`PocketRoll35_Portrait_Reference_Style_NoFooter.zip`: 01 cover,
02–10 content) was designed, uploaded by the owner and approved. Spec and freeze rule are
recorded in `payhip/STORE-UPDATE-PACKET.md` §13: real PocketRoll 35 sample frames, full-bleed
with sparse text, original proportions (no crop/stretch), grain kept; cover keeps POCKETROLL 35
· "A camera, not a filter." · Shoot · Develop · Archive · 50 film profiles · 18 cameras; content
images carry independent theme titles, no repeated brand/tagline/footer furniture.
**Not to be redesigned. Future product images must stay inside this style.**

Still pending owner action (dashboard, ~10 min): packet §2–§4, §7, §8 (title, description,
FAQ, delivery-file replacement, fake "On Sale" badge removal). Payhip's API cannot edit products;
the edit is dashboard-only.

## 4. Phase pivot (active from 2026-12-07)

Visual polish is closed. The phase goal is **the first real sale**: traffic and conversion,
not more design. Working plan from the researched growth playbook (competitor-verified formats):

- **F1 Kapi-style clips**: shoot-a-scene → shutter → cut → name the look; borrowed verified hook
  syntax, our engine as the subject.
- **F2 develop ritual**: latent → develop → contact sheet — the format nobody else has.
- **F3 named looks**: "Gold 200 street look" as a searchable aesthetic genre.
- Content factory: engine render-reel + real-device screen capture; 5–6 persona accounts,
  1–2 posts/day each; copy whatever pops.
- Creators: Pro codes in exchange for posts (20–30 codes per creator).
- Benchmark: ~$0.04/download; 1M views ≈ 25K downloads ≈ $1–1.5K at current funnel.

First actions when this phase starts: pick the channel/order, produce the first reel batch
from the existing factory scripts, draft the creator outreach pack. Persona accounts and
any store/dashboard change remain owner-side actions.

## 5. Change log

| date | change |
|---|---|
| 2026-12-07 | brand refresh: every launcher/PWA icon now downscaled from the owner-approved logo master (`assets/brand/`, `scripts/make-brand.mjs`); review-only cover variant in `payhip/brand-refresh/` (store image set untouched); BUILD v65.2 prepared locally, both-surface release pending owner approval |
| 2026-12-07 | this doc created; image set marked done+frozen; pivot to first sale recorded |
| 2026-12-07 | v65.1 E2E seven-phase acceptance recorded in v65.1 report |