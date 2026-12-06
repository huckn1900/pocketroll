/* POCKETROLL — camera layer 2/2: the moment of exposure.
   Everything that only exists at the shutter belongs here: the frame is processed at the
   stream's native pixels, light leak and date stamp are chance/opt-in prints that never
   enter the finder, and the thumbnail is made from the frame we already have — so restoring
   a half-shot roll never re-decodes twenty photos. The exposure then goes to the roll record. */
'use strict';

function thumbCanvasFrom(src){
  // thumbnail geometry: made at the moment of exposure, from the frame we already have on canvas
  const w = Math.min(320, src.width);
  const c = document.createElement('canvas'); c.width = w; c.height = Math.round(w * src.height / src.width);
  c.getContext('2d').drawImage(src, 0, 0, w, c.height);
  return c;
}
function thumbFromCanvas(src){
  return thumbCanvasFrom(src).toDataURL('image/jpeg', 0.75);
}
function rollLeak(ctx, w, h){
  const film = state.film;
  const prob = ((film?.leak_prob) ?? 0.12) * (CAMERA_LEAK[state.cam?.id] || 1);
  if (Math.random() > prob) return;
  const s = film?.leak_strength ?? 0.5;
  ctx.globalCompositeOperation = 'lighter';
  for (let k = 0; k < 1 + Math.floor(Math.random() * 2); k++){
    const x = Math.random() * w, y = Math.random() * h;
    const r = (0.25 + Math.random() * 0.5) * w;
    const hue = Math.random() < 0.55 ? '255,84,28' : '255,150,52';
    const grd = ctx.createRadialGradient(x, y, r * 0.08, x, y, r);
    grd.addColorStop(0, `rgba(${hue},${(0.38 * s).toFixed(2)})`);
    grd.addColorStop(1, 'rgba(255,120,40,0)');
    ctx.fillStyle = grd; ctx.fillRect(0, 0, w, h);
  }
  ctx.globalCompositeOperation = 'source-over';
}
/* date stamp: retro orange LCD-back print, e.g. "26 11 '26" bottom-right */
function stampDate(ctx, w, h){
  const d = new Date();
  const txt = `${String(d.getDate()).padStart(2, '0')} ${String(d.getMonth() + 1).padStart(2, '0')} '${String(d.getFullYear()).slice(2)}`;
  ctx.font = `bold ${Math.round(w * 0.024)}px ui-monospace, monospace`;
  const tw = ctx.measureText(txt).width;
  ctx.shadowColor = 'rgba(255,120,40,.75)'; ctx.shadowBlur = w * 0.006;
  ctx.fillStyle = 'rgba(255,138,61,.92)';
  ctx.fillText(txt, w - tw - w * 0.035, h - h * 0.045);
  ctx.shadowBlur = 0;
}
/* Per-frame metadata, captured at the instant of exposure: the body, the film, the ISO in use,
   the timestamp, where the EV dial stood, whether the flash fired, and how this body's focus
   was set. Written once when the shutter fires — changing bodies or films afterwards never
   rewrites a frame that already happened. The values ride into the roll record and the backup. */
function exposureMeta(flashShot){
  const fi = focusInfo();
  const m = {
    camId: state.cam?.id || null,
    camName: state.cam ? `${state.cam.brand} ${state.cam.model}` : null,
    filmId: state.film?.id || null,
    filmName: state.film ? `${state.film.brand} ${state.film.name}` : null,
    iso: state.film?.iso || null,
    ts: Date.now(),
    ev: state.ev / 3,
    flash: flashShot ? 'on' : 'off',
    focus: fi.mode,
  };
  if (fi.dist) m.focusDist = fi.dist;
  if (fi.sim) m.sim = true;   // a simulated rangefinder distance is marked, never a measurement
  /* the exposure lock the body really has: when AE lock held the meter, the frame records that
     it was locked and the reading it was held at — the meter's own scene EV at that instant,
     computed the same way the finder computes it, never a guess */
  if (state.aeLock){
    m.aeLock = true;
    const iso = state.film?.iso || 100;
    if (state.aeLockLuma != null) m.meterEv = Math.round((Math.log2(Math.max(0.01, state.aeLockLuma) * iso / 100) + 3.6) * 10) / 10;
  }
  return m;
}
function capture(opts){
  if (!state.film){ toast('load a film first'); return; }
  if (!state.rollId){ toast('no roll in the camera · load a film'); return; }
  if (state.shotsLeft <= 0){ toast('roll finished · develop it'); return; }
  /* An exposure needs a sensor. With no feed the shutter stays silent rather than
     "exposing" a frame nothing captured — the press would print a number for a photograph
     that never happened. */
  if (!feedLive()){ toast('no camera feed · allow camera access in SETTINGS → RETRY CAMERA'); return; }
  /* The delay lever of the body in hand: with it set, this press starts a countdown and
     exposes NOTHING — the frame happens only when the countdown finishes (one press, one
     frame, never two). Pressing again while it counts cancels the timer, and a cancelled
     timer took no photograph. Two countdowns can never overlap; leaving the camera cancels.
     The timer's own release comes through with timerFired set, so the finished countdown
     is the EXPOSURE itself — it must not be read as another press and start counting again. */
  if (!opts || !opts.timerFired){
    if (state.cam?.self_timer && state.timerMode){
      if (timerRunning()) cancelSelfTimer();
      else startSelfTimer(state.timerMode);
      return;
    }
  }
  shutterSound();
  // the half-press answers with whatever THIS body has: an AF frame snapping green, a
  // rangefinder spot fusing, an AF lamp lighting, a parallax-corrected frame sliding.
  // A scale-focus body has nothing on its glass to confirm, so nothing flashes.
  vfConfirm(state.cam);
  const flashShot = state.opts.flash && state.cam?.hud?.flash === 'on';
  state.battery = Math.max(4, state.battery - (flashShot ? 2 : 1));
  renderHud();
  const cap = document.createElement('canvas');
  // export at the stream's native pixel size (cap guards 4K+ streams from huge pixel loops),
  // cropped to the body's print gate when it prints one — the negative is that shape.
  const w = Math.min(2560, video.videoWidth);
  const gate = state.cam?.gate?.aspect;
  const h = gate ? Math.round(w / gate) : Math.round(w * (video.videoHeight / video.videoWidth));
  cap.width = w; cap.height = h;
  const tmp = new FilmEngine(cap); tmp.setCombo(state.cam, state.film);
  // the EV dial is part of the actual exposure — the frame runs through the same gain
  tmp.setEV(state.ev / 3);
  // a lens analysis may ask for the frame WITHOUT the chamber's quirk overlays: an LC-A light
  // leak seeps in from one edge and would read as a lighter vignette. The UI never asks — a
  // real exposure keeps its leaks, which is the whole point of the quirk.
  tmp.process(video, video.videoWidth, video.videoHeight, { flash: flashShot, noLeak: !!(opts && opts.noLeak) });
  const cctx = cap.getContext('2d');
  rollLeak(cctx, w, h);            // per-frame chance, tuned by film stock + body
  if (state.opts.date) stampDate(cctx, w, h);
  /* The negative is encoded OFF the main thread: the original becomes a Blob — the object
     IndexedDB stores directly, no multi-megabase64 string in memory, no encode blocking the
     finder. The small thumbnail stays a synchronous data URL (a few KB) so the peek glass has
     something to hold this very instant; its storage copy is a Blob like the original's.
     A frame whose encode fails stays on the roll as an honest mark — the exposure happened,
     the image could not be written, and nothing pretends otherwise. */
  const tc = thumbCanvasFrom(cap);
  const thumbUrl = tc.toDataURL('image/jpeg', 0.75);
  const origP = canvasToBlob(cap, 'image/jpeg', 0.95);   // export quality: full-res, never silently compressed
  const thumbP = canvasToBlob(tc, 'image/jpeg', 0.75);
  const frame = { url: null, t: thumbUrl, blob: null, tblob: null,
    brand: state.film.brand, iso: state.film.iso, meta: exposureMeta(flashShot) };
  frame._p = Promise.all([origP, thumbP]).then(([ob, tb]) => {
    if (ob){ frame.blob = ob; frame.url = trackObjectURL(ob); } else frame.failed = true;
    if (tb) frame.tblob = tb;
    return frame;
  }, () => { frame.failed = true; return frame; });
  state.frames.push(frame);
  state.shotsLeft--;
  renderCounter();
  renderStrip();
  const g = $('stripFrames'); g.classList.remove('advance'); void g.offsetWidth; g.classList.add('advance'); // film-advance tick
  scrollStripToLast();
  /* One press answers at three places at once: the dome flashes under the finger, the number
     that just changed blinks, and what the camera exposed is held on the glass for a moment
     before the live finder returns. The held frame stays dim — a latent negative is not a
     print yet, and the strip keeps its undeveloped mark while this fades. */
  const shutter = $('shutter');
  shutter.classList.remove('fired'); void shutter.offsetWidth; shutter.classList.add('fired');
  setTimeout(() => shutter.classList.remove('fired'), 400);
  pulseCounter();
  const peek = $('shotPeek'), last = state.frames[state.frames.length - 1];
  peek.style.backgroundImage = cssUrl(last.t);
  $('shotPeekCap').textContent = `${String(state.frames.length).padStart(2, '0')} · LATENT`;
  const stage = $('vfStage');   // the live meter and focus box step out while the frame is held
  peek.classList.add('on'); stage.classList.add('peeking');
  setTimeout(() => { peek.classList.remove('on'); stage.classList.remove('peeking'); }, 900);
  setTimeout(() => { peek.style.backgroundImage = ''; }, 1400);
  renderRollPage();
  queueSaveRoll(); // the exposure is written down as it happens — refresh loses nothing
  renderArchive();   // the shelf answers "what do I have" at any moment, not on reopen
  if (state.aeLock) releaseAeLock();   // the lock served this frame: the meter tracks the scene again
  if (state.shotsLeft === 0) toast(`roll finished · ${state.frames.length} frames exposed · ready to DEVELOP`);
  /* The caller gets the moment this frame's image is settled — tests and the developer wait
     on it; the shutter UI never does, because the exposure itself already answered above. */
  return frame._p;
}
