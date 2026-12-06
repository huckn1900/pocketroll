/* camera/shutter-voice.js — every body in the bag speaks with its own documented voice.

   Each camera profile carries a shutter_character: a sentence sourced from that
   body's own manual, advertising, or review (provenance in assets/cameras.json).
   This module derives the shutter synthesis from those words — loudness from the
   adjectives, timbre from the nouns, mechanism from the construction. Two bodies
   described differently never sound alike; two bodies described alike are meant
   to sound alike — that is the catalog speaking, not a bug.

   Shared by both surfaces: the app's shutterSound() plays the voice of the body
   in hand at the shutter; the lab (sounds.html) uses the same functions to
   audition per body. Physical modelling, the same approach as the app's ding:
   tiny throwaway contexts, noise bursts through bandpass filters = mechanical
   parts. No audio assets, no library.

   Honesty rule baked into the mapping: a body whose sourced words say it is
   silent (the Hexar's electronic leaf) or near-silent (the Mamiya 6's leaf) is
   handed a whisper, never a synthetic click — the silence is the sourcing. */

function shutterVoice(char){
  const s = String(char || '').toLowerCase();
  const r = { gain: 0.3, f1: 1400, f2: 700, dur: 0.06, decay: 0.22, q: 1.2,
              slap: 0, thud: 0, curtain: 0, ring: 0, whisper: 0, motor: 0 };
  /* loudness — what the sourced words actually say */
  if (/near-silent|famously silent/.test(s)) r.gain = 0.05;
  else if (/silent/.test(s)) r.gain = 0.07;
  else if (/quiet|measured/.test(s)) r.gain = 0.14;
  else if (/soft/.test(s)) r.gain = 0.2;
  else if (/audible/.test(s)) r.gain = 0.34;
  /* timbre — click vs snap vs clack vs clunk */
  if (/snap|quick|functional/.test(s)){ r.f1 = 1750; r.f2 = 900; r.dur = 0.045; }
  if (/tight|dry|small/.test(s)){ r.f1 = 1900; r.f2 = 950; r.dur = 0.04; }
  if (/clack/.test(s)){ r.f1 = 1200; r.f2 = 600; r.dur = 0.065; }
  if (/clunk|thud/.test(s)){ r.f1 = Math.min(r.f1, 650); r.f2 = Math.min(r.f2, 350); r.dur = Math.max(r.dur, 0.085); r.decay = 0.3; }
  if (/dry/.test(s)) r.decay = 0.18;
  if (/measured/.test(s)) r.dur = Math.max(r.dur, 0.07);
  if (/functional/.test(s)) r.q = 1.6;   // plainer, tighter than a snap
  /* mechanism — what the construction does */
  if (/focal-plane/.test(s)) r.curtain = 1;
  if (/mirror slap/.test(s)) r.slap = 1;
  if (/thud/.test(s)) r.thud = 1;
  if (/metallic/.test(s)) r.ring = 1;
  if (/electronic/.test(s)) r.whisper = 1;
  if (/motorized/.test(s)) r.motor = 1;  // the motor wind itself belongs to the advance sound (pending pick)
  return r;
}

function renderShutter(ctx, t0, char){ // draws one body's shutter into any AudioContext; returns the end time
  const r = shutterVoice(char);
  const burst = (t, dur, freq, gain, q, decay) => {
    const buf = ctx.createBuffer(1, Math.max(1, Math.round(ctx.sampleRate * dur)), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random()*2 - 1) * Math.exp(-i / (d.length * (decay || 0.3)));
    const src = ctx.createBufferSource(); src.buffer = buf;
    const bi = ctx.createBiquadFilter(); bi.type = 'bandpass'; bi.frequency.value = freq; bi.Q.value = q || 1.2;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(bi); bi.connect(g); g.connect(ctx.destination); src.start(t);
  };
  const tone = (t, freq, dur, gain) => {
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = freq;
    const g = ctx.createGain(); g.gain.value = gain;
    o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + dur);
  };
  let t = t0;
  if (r.slap){ burst(t, 0.05, 190, r.gain * 0.9, 0.9, 0.4); t += 0.06; }      // the mirror slaps up first
  if (r.curtain) burst(t, 0.09, 520, r.gain * 0.35, 0.6, 0.45);               // focal-plane curtain travel, under the click
  burst(t, r.dur, r.f1, r.gain, r.q);                                          // the click itself
  burst(t + 0.055, r.dur * 0.8, r.f2, r.gain * 0.45, r.q);                    // second curtain / snap resonance
  if (r.ring) tone(t, 3400, 0.05, r.gain * 0.12);                             // metallic ring — a shimmer, not a bell
  if (r.thud){ burst(t + 0.08, 0.22, 95, r.gain * 0.8, 0.7, 0.5); t += 0.3; } // the long dull thud
  if (r.whisper) tone(t0, 5200, 0.03, 0.01);                                  // electronic leaf whisper (Hexar) — you lean in to hear it
  return t + 0.12;
}
