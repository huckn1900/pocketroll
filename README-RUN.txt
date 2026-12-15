POCKETROLL 35 — FOUR-INTERFACE RELEASE · HOW TO RUN
====================================================

WHAT THIS IS
  The four-interface release of POCKETROLL 35: one application, one camera
  engine, one film engine, one data model, one licensing system, and four
  switchable interfaces — LEGACY (the production main screen, preserved
  verbatim), DAY, NIGHT and RETRO (the V4 line, v4.6.4 refinements included).
  Integration branch: release/four-interface. Build identifier:
  BUILD == sw.js CACHE == "pocketroll-v66.0".

RUN IT (one of three)
  1. Double-click start.cmd          (Windows; needs Node.js on PATH)
  2. node server.mjs [port]          (any platform; default port 8123)
  3. any static file server pointed at this folder
  Then open  http://127.0.0.1:8123  in Chrome or Edge.
  A real origin matters: the service worker and the IndexedDB roll need one.
  Opening index.html from disk (file://) will not boot the camera.

  The server binds localhost only and serves this folder with no-store cache
  headers, so an edit on disk is what the next reload sees.

WHAT YOU ARE LOOKING AT
  Main screen      finder card with ISO / settings / exposure-lock chips; the
                   instrument panel (body, stock, frames left, shot count, roll
                   capacity, progress bar) beside the roll's own strip — a real
                   cut of 35mm, sprocket rails and all; FLASH / FOCUS / TIMER
                   quick row; last-frame thumb, shutter, BODY; Camera / Darkroom
                   / Archive tabs.
  BODY             the bag of bodies (camera selection).
  CAMERA / FILM    the deck; FILM lands on the film shelf.
  Darkroom tab     the roll workflow: status, develop, back door, journal,
                   contact sheet.
  thumb            the most recent developed roll's viewer (or the shelf, when
                   nothing is developed yet).
  Landscape        glass left, instrument and strip right, tabs full width.
  Short windows    the instrument turns sideways and the strip goes horizontal;
                   nothing scrolls, touch targets never shrink below 44px.

TESTING NOTES
  Automation hooks (?autoshot=1, ?shots=N, ?dev=1, ?fresh, ?feed=, ?ev=, ?timer=,
  ?focus=, ?date=1) fire ONLY on localhost / LAN dev hosts, or in a browser the
  owner key has unlocked. On a public preview they do nothing — the camera stays
  a camera. The controls themselves are never gated.
  Owner key: append ?key=<key> once; it is hashed, stored, and re-checked.
  The preview shares no data with production: production lives on its own origin
  (Cloudflare Pages); the GitHub preview lines share an origin only with each
  other, and this line's service worker sweeps only its own caches and
  unregisters only its own registration.

BUILD / CACHE
  app.js BUILD and sw.js CACHE must always be equal; bump both together when
  shipping. The release zip is built from the committed tree (git archive), so
  what you unzip is what was pushed.