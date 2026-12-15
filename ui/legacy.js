/* POCKETROLL — the legacy interface controller (four-interface release).
   The legacy root in index.html is the production main screen, restored verbatim from the
   pre-upgrade-production tag. This module owns exactly two things:
     1. the viewfinder subtree move — the engine-owned #vfStage (canvas, glass, per-body
        overlay, peek, housing readouts) is relocated between the V4 card and the legacy
        vfbox, so ONE canvas, ONE stream and ONE id set exist at every moment;
     2. the legacy dock wiring — its shutter delegates to the single existing release path
        instead of binding a second camera operation, so a press is always one exposure.
   Everything else (counter, strip, plates, deck, gallery, settings, license) is shared:
   the renderers write both roots through the twin() helper in app.js. */
'use strict';
(function(){
  const $id = (s) => document.getElementById(s);
  let home = null;   // where #vfStage lives in the V4 card, remembered for the way back
  let bound = false;

  function stage(){ return $id('vfStage'); }
  function box(){ return $id('lgVfBox'); }

  function sync(){
    /* the legacy film name above the glass: same stock the camera holds, named once */
    const vf = $id('vfFilm');
    if (vf) vf.textContent = (state.film && (state.film.name || state.film.brand) || '').toUpperCase() || '—';
    const mark = document.querySelector('#ifaceLegacy [data-twin="filmMark"]');
    if (mark) mark.textContent = (state.film && state.film.mark) || '';
    const iso = document.querySelector('#ifaceLegacy [data-twin="filmIso"]');
    if (iso) iso.textContent = state.film ? 'ISO ' + state.film.iso : '';
  }

  function moveStageIn(){
    const st = stage(), b = box();
    if (!st || !b || st.parentElement === b) return;
    if (!home) home = { parent: st.parentElement, next: st.nextSibling };
    b.appendChild(st);
  }
  function moveStageHome(){
    const st = stage();
    if (!st || !home) return;
    if (home.next && home.next.parentElement === home.parent) home.parent.insertBefore(st, home.next);
    else home.parent.appendChild(st);
    home = null;
  }

  window.LegacyUI = {
    activate(){
      moveStageIn();
      if (!bound){
        bound = true;
        /* one release path: delegate to the existing shutter handler, never a second one */
        const lg = $id('lgShutter');
        if (lg) lg.addEventListener('click', () => { const s = $id('shutter'); if (s) s.click(); });
      }
      sync();
      if (typeof renderCounter === 'function') renderCounter();
      if (typeof renderStrip === 'function') renderStrip();
    },
    deactivate(){
      moveStageHome();
      sync();
    },
    sync
  };
})();