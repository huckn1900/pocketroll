/* POCKETROLL — film layer 1/2: the roll that is loaded in the camera.
   A roll has a lifecycle, so changing stock cannot silently destroy one:
   · empty camera → load freely
   · exposed and undeveloped → develop it first, or open the back door and fog it
   · developed → it is already archived; a fresh roll may go in
   loadFilm returns false when the caller has to resolve the roll first — the UI (film
   preview) offers the physical choices, this module only enforces the rule. */
'use strict';

/* Film format is a declared fact on the profile, never inferred from a name or an ISO number.
   A stock states the rolls it is made for ('135' cassette or '120' rollfilm); a body states
   the roll its gate takes (see camFilmFormat in camera-manager). Compatibility is the
   intersection of those two declarations — nothing in this app guesses it. Profiles written
   before the format field existed are 135 stocks, so a missing field reads as ['135']: old
   data and old backups keep working without a migration. */
function filmFormats(f){ return Array.isArray(f.format) && f.format.length ? f.format : ['135']; }
function filmFits(f, cam){ return filmFormats(f).includes(camFilmFormat(cam)); }

function applyFilm(f){
  state.film = f;
  engine.setCombo(state.cam, f);
  // v4 main screen states the film once, in the info card; the old bezel caption, nameplate
  // iso and can mark are gone — guarded so a removed node never takes the roll down with it
  const vfEl = $('vfFilm'); if (vfEl) vfEl.textContent = f.name.toUpperCase();
  // the nameplate prints the same noun in the same face; ISO is a number, so it stays mono
  $('filmLine').textContent = f.name.toUpperCase();
  const isoEl = $('filmIso'); if (isoEl) isoEl.textContent = 'ISO ' + f.iso;
  const mkEl = $('filmMark'); if (mkEl) mkEl.innerHTML = canMark(f);
  renderHud();
}
/* Taking a stock out of the chamber leaves the plate stating an empty chamber — the same
   readouts a camera with no film shows. Only ever called when a loaded stock cannot stay
   in a body whose gate takes a different roll, so nothing is silently swapped. */
function unloadFilm(){
  state.film = null;
  engine.setCombo(state.cam, null);
  const vfEl = $('vfFilm'); if (vfEl) vfEl.textContent = 'NO FILM';
  $('filmLine').textContent = 'NO FILM';
  const isoEl = $('filmIso'); if (isoEl) isoEl.textContent = '—';
  const mkEl = $('filmMark'); if (mkEl) mkEl.innerHTML = '';
  renderHud();
}
function loadFilm(f, { force = false } = {}){
  /* The entitlement gate is the gate everywhere: a Pro stock cannot be threaded into the
     camera by ANY route — shelf button, boot parameter, restored record, backup. The
     refusal changes nothing: the roll in the camera and its exposed frames stay exactly as
     they are, and the shelf keeps saying LOCKED until a verified code opens it. Note what
     `force` is and is not: it governs the roll lifecycle (an empty chamber versus a roll
     that must be resolved first) — it never governs the entitlement. */
  if (!entitled(f)){
    toast(`${f.name} is a Pro stock · unlocks with a one-time Pro code — GET PRO in ⚙ Settings`);
    return false;
  }
  /* A stock made for another roll size cannot be threaded into this body — and this refusal
     changes nothing: the roll in the camera and its exposed frames stay exactly as they are. */
  if (!filmFits(f, state.cam)){
    toast(`${f.name} is ${filmFormats(f).join('/')} film · ${state.cam?.model || 'this body'} takes ${camFilmFormat(state.cam)} rollfilm · the roll in the camera is untouched`);
    return false;
  }
  if (!force && rollInCamera()) return false; // the caller has to resolve the roll first
  applyFilm(f);
  state.rollId = newRollId(); state.shotsLeft = rollCapacity();
  state.frames = []; state.developed = false;
  /* a fresh roll takes the strip with it: the marks of frames that fogged belong to the spool
     that just left the camera, not to the one now threaded. */
  state.fogged = 0;
  state.loadedAt = Date.now(); // roll record: the date this roll was loaded
  state.sheet = null;
  renderCounter();
  // a fresh roll clears the darkroom's warning: nothing is waiting for the developer any more
  $('openDarkroom')?.classList.remove('ready');
  renderStrip();
  const g = $('stripFrames'); g.classList.remove('slidein'); void g.offsetWidth; g.classList.add('slidein'); // film threading in
  $('stripFrames').scrollLeft = 0;
  renderRollPage();
  saveCurrentRoll(); // a threaded roll is on record before the first shutter press
  renderArchive();   // the shelf shows the roll sitting in the camera, stock and all
  /* The badges answer the camera, not the catalog: whatever is now threaded says SELECTED,
     and the stock it replaced stops saying so — a shelf that keeps an old badge is a lie. */
  buildLists();
  /* Loading answers in one line at the screen the user is already on: the stock now threaded,
     what it replaces with, and that the body in hand did not change. */
  toast(`loaded ${f.name} · fresh roll in ${state.cam?.model || 'this body'} · ${rollCapacity()} frames`);
  return true;
}
