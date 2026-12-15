/* POCKETROLL — camera layer 1/2: the sensor and the body.
   The feed is a device resource, not a page element. Tracks are released when we switch
   sensors or the browser interrupts them; play() is awaited so the finder never shows a
   black panel that was promised but not started; the preview sleeps while the page sits in
   the background, because a live sensor burning battery nobody asked for is a bug on a
   phone, not a feature. What the finder is doing is stated plainly in #camState. */
'use strict';

let video = null;
let stream = null, camPaused = false;

/* There is no stand-in scene. The finder shows the sensor or it shows nothing, because a
   drawn picture would claim the camera is working when it is not. Waiting for the sensor is
   what the leader screen (index.html #bootScreen) is for; a blocked camera says so plainly. */
function feedLive(){ return !!(video && video.videoWidth && video.videoHeight && stream); }
function stopStream(){ if (!stream) return; for (const t of stream.getTracks()) t.stop(); stream = null; }
async function initCamera(){
  stopStream();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){
    renderCamState(); toast('this browser has no camera · the finder stays dark'); return;
  }
  const rear = state.opts.facing !== 'user';
  try{
    // ask the sensor for its native resolution so exports are full-pixel, not 640×480
    const ideal = rear ? { width: { ideal: 1920 }, height: { ideal: 1080 } } : { width: { ideal: 1280 }, height: { ideal: 960 } };
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: rear ? 'environment' : 'user', ...ideal }, audio: false });
    if (!video){ video = document.createElement('video'); video.playsInline = true; video.muted = true; }
    /* test hook: the finder's feed element is off-DOM, so cross tests inject a synthetic
       portrait stream through this handle instead of scraping document for a <video>. */
    if (typeof window !== 'undefined') window.__vfVideo = video;
    video.srcObject = stream;
    for (const t of stream.getTracks()) t.onended = () => {
      if (camPaused || !stream) return; // an intentional stop is not an interruption
      renderCamState(); toast('camera interrupted · retrying'); setTimeout(initCamera, 800);
    };
    await video.play();
    renderCamState();
  }catch(e){
    stopStream();
    renderCamState();
    toast('camera blocked · allow camera access, then SETTINGS → RETRY CAMERA');
  }
}
function renderCamState(){
  const el = $('camState'); if (!el) return;
  el.textContent = camPaused ? 'camera: resting · sensor released while the page is in the background'
    : feedLive() ? 'camera: live feed · ' + (state.opts.facing === 'user' ? 'front sensor' : 'rear sensor')
    : 'camera: blocked · no feed in the finder';
  const flip = $('optCamFlip'); if (flip) flip.classList.toggle('on', state.opts.facing === 'user');
}
/* The app waits for the sensor before it opens: the feed is the product, so an unanswered
   request is a real state worth waiting on, and it must not hang forever — a permission prompt
   the user ignores ends as a blocked camera, which the app then states and offers to retry. */
async function waitForFeed(capMs = 5000){
  const t0 = performance.now();
  while (!feedLive() && performance.now() - t0 < capMs) await new Promise(r => setTimeout(r, 120));
  return feedLive();
}
function wireCameraLifecycle(){
  /* Background means nobody is looking at the finder: pause the feed and hand the sensor
     back, so the phone stops spending battery on a preview no one can see. Coming back
     re-acquires the stream — a paused video with a dead track would show a frozen frame. */
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      camPaused = true;
      if (video) video.pause();
      stopStream();
      /* leaving the camera cancels a running self timer — nobody is walking into the frame,
         and an exposure nobody is looking at should not happen behind the closed page */
      cancelSelfTimer();
      renderCamState();
    } else {
      camPaused = false;
      initCamera().then(renderCamState).catch(() => {});
    }
  });
}
/* Swapping bodies never touches the roll — the film in the camera is the product.
   The one exception is physical: a body prints a different gate, so it holds a different
   roll. A 6×7 back cannot carry a 135 roll that already has exposures on it, and neither
   can a 6×4.5 back carry a 6×7 one — both are 120 film, but the negatives differ. */
function rollCapacity(){ return (state.cam && state.cam.frames) || 36; }
/* The roll a body takes is stated by its gate — the machine-readable film code the print
   geometry itself names. Bodies without a gate are 135 cameras; this is the body's own
   declaration, never a guess from the model name. */
function camFilmFormat(c){ return (c && c.gate && c.gate.film) || '135'; }
function gateKey(c){ return c?.gate ? `${c.gate.film}:${Math.round(c.gate.aspect * 1000) / 1000}` : '135'; }
function loadCamera(c, { quiet = false } = {}){
  /* The entitlement gate is the gate everywhere: a Pro body cannot be picked up by ANY
     route — bag tap, boot parameter, restored record. The refusal changes nothing: the
     body in hand and the roll it holds stay exactly as they are. */
  if (!entitled(c)){
    toast(`${c.brand} ${c.model} is a Pro body · unlocks with a one-time Pro code — GET PRO in ⚙ Settings`);
    return false;
  }
  const otherGate = state.cam ? gateKey(c) !== gateKey(state.cam) : false;
  let unloaded = false, hadRoll = false, rethreaded = false;
  if (state.rollId && otherGate){
    if (state.frames.length){ toast('that body prints a different frame size · develop it or open the back door first'); return false; }
    // nothing exposed yet: the empty roll comes out and the new body holds its own gate
    state.frames = []; state.developed = false; state.sheet = null;
    // an empty chamber re-threaded into a new body leaves nothing behind, marks included
    state.fogged = 0;
    hadRoll = true;
    /* A spool made for a different roll size cannot sit in this chamber — with nothing
       exposed it simply comes out, and the chamber states its own format. A stock that
       does fit this gate is re-threaded as the new body's own roll, with that body's
       own capacity: a fresh roll starts whole, never carrying the old body's count. */
    if (state.film && !filmFits(state.film, c)) { unloaded = true; dropCurrentRoll(); unloadFilm(); }
    else { state.rollId = newRollId(); state.loadedAt = Date.now(); rethreaded = true; }
  }
  /* No roll in the chamber, but a spool made for another roll size still sits applied to
     the engine (a developed 120 roll's film, say): it cannot stay on a body that takes a
     different film either — the plate states the chamber that is actually in hand. */
  if (!state.rollId && state.film && !filmFits(state.film, c)) { unloaded = true; unloadFilm(); }
  state.cam = c;
  /* the body's own dials rest when the body changes: an EV dial, a delay lever and a focus
     knob belong to the camera in hand, not to the roll — the new body starts at its rest. */
  resetBodyControls();
  engine.setCombo(c, state.film);
  // the status plate reads like the body's own nameplate. A model string that is only a
  // number or a print format ("6×7", "35", "35Ti") is not a name by itself, so those
  // profiles carry `plate` with the maker on it; self-identifying models print as-is.
  $('camModel').textContent = (c.plate || c.model).toUpperCase();
  // the counter follows the gate this body holds, never a hardcoded 36; a roll re-threaded
  // into this body just now is a fresh roll, so its count starts whole
  state.shotsLeft = (state.rollId && !rethreaded) ? Math.min(state.shotsLeft, rollCapacity()) : rollCapacity();
  renderHud();
  renderOpts();
  renderCounter();
  renderStrip();
  renderRollPage();
  if (state.rollId) saveCurrentRoll();
  /* the bag's badges answer the camera too: the body now in hand says SELECTED, the one it
     replaced stops saying so — no stale badge left on the shelf */
  buildLists();
  /* The swap answers in one line at the place the user already is: which body is now in
     hand, and whether the film stayed. No full-page transition — the bag closes and the
     camera screen updates in place. */
  if (!quiet) toast(otherGate
    ? unloaded
      ? `${c.brand} ${c.model} · this body takes ${camFilmFormat(c)} rollfilm — ${hadRoll ? 'the empty roll came out · ' : ''}load a stock made for this gate`
      : `${c.brand} ${c.model} · different gate — this body holds ${rollCapacity()} frames`
    : `${c.brand} ${c.model} selected · ${state.film ? `${state.film.name} stays loaded, ${state.shotsLeft} frames left` : 'no film loaded'}`);
  return true;
}
