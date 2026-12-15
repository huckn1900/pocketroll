/* POCKETROLL — camera layer 3: the self timer. A delay lever, not a checkbox:
   pressing the shutter while the lever is set starts a real countdown, and the exposure
   happens ONLY when the countdown finishes — one press never becomes two frames.
   Pressing again while it counts cancels it; leaving the camera cancels it; starting a
   second countdown while one is running is refused, so two timers never overlap.
   Feedback is what a real camera gives: a lamp beside the lever, the remaining seconds
   printed, a quiet tick each second and a double chirp over the last two. */
'use strict';

let timerRun = null; // { mode, left, interval } — exactly one can exist at a time

function timerRunning(){ return !!timerRun; }

/* The two modes the bodies offer: 2 s for a quick self-portrait, 10 s to walk into the frame. */
function startSelfTimer(mode){
  if (timerRun) return false;               // no overlapping countdowns — refuse, never stack
  if (mode !== 2 && mode !== 10) return false;
  timerRun = { mode, left: mode };
  showTimer(mode);
  tick(1);                                 // the first tick is heard at start
  timerRun.interval = setInterval(() => {
    if (!timerRun) return;
    timerRun.left -= 1;
    showTimer(timerRun.left);
    if (timerRun.left <= 0){ finishSelfTimer(); return; }
    tick(timerRun.left <= 2 ? 2 : 1);      // double chirp over the last two seconds
  }, 1000);
  return true;
}
/* Cancel without exposing anything: a cancelled timer took no photograph. */
function cancelSelfTimer(){
  if (!timerRun) return false;
  clearInterval(timerRun.interval);
  timerRun = null;
  showTimer(null);
  return true;
}
/* Countdown over: the release cue, then the real exposure — exactly one frame.
   capture() is told this call IS the release, so the finished countdown never reads
   as a fresh press and starts counting again. */
function finishSelfTimer(){
  if (!timerRun) return;
  clearInterval(timerRun.interval);
  timerRun = null;
  showTimer(null);
  releaseCue();
  capture({ timerFired: true });
}

function showTimer(left){
  const lamps = typeof twin === 'function' ? twin('timerLamp') : [$('timerLamp')];
  const nums = typeof twin === 'function' ? twin('timerCount') : [$('timerCount')];
  lamps.forEach(l => { if (l) l.classList.toggle('on', left != null); });
  nums.forEach(n => { if (n) n.textContent = left != null ? String(left) : ''; });
  /* While the deck is closed the countdown is still visible where a real camera shows it:
     beside the shutter. A quiet red pulse on the shutter ring says "it is counting".
     Both roots carry a shutter; the pulse belongs to the one that is live. */
  document.querySelectorAll('#shutter, #lgShutter').forEach(sh => sh.classList.toggle('pending', left != null));
}

/* Subtle audio through WebAudio, no files: a soft tick per second and a rising double
   chirp at the end — quieter than the shutter sound, the way a real delay lamp is. */
let tickCtx = null;
function blip(freq, dur, gain){
  try {
    if (!tickCtx) tickCtx = new (window.AudioContext || window.webkitAudioContext)();
    const o = tickCtx.createOscillator(), g = tickCtx.createGain();
    o.type = 'square'; o.frequency.value = freq;
    g.gain.value = gain;
    g.gain.setValueAtTime(gain, tickCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, tickCtx.currentTime + dur);
    o.connect(g).connect(tickCtx.destination);
    o.start(); o.stop(tickCtx.currentTime + dur);
  } catch {}
}
function tick(n){ blip(1200, 0.03, 0.04); if (n === 2) setTimeout(() => blip(1700, 0.05, 0.05), 140); }
function releaseCue(){ blip(880, 0.08, 0.06); }
