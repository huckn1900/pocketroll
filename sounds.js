/* sounds.js — procedural camera sounds (WebAudio synthesis, no audio assets).
   Same physical-modelling approach as app.js shutterSound/ding: tiny throwaway
   contexts, noise bursts through bandpass filters = mechanical parts.
   Variants are A/B so the user can audition and pick before integration. */
const S = {
  ac(){ return new (window.AudioContext || window.webkitAudioContext)(); },
  burst(ac, t, dur, freq, gain, q){ // mechanical click: filtered noise with sharp decay
    const buf = ac.createBuffer(1, Math.max(1, Math.round(ac.sampleRate * dur)), ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (dur * ac.sampleRate * 0.3));
    const src = ac.createBufferSource(); src.buffer = buf;
    const bi = ac.createBiquadFilter(); bi.type = 'bandpass'; bi.frequency.value = freq; bi.Q.value = q || 1.2;
    const g = ac.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(bi); bi.connect(g); g.connect(ac.destination); src.start(t);
  },
  tone(ac, t, f, dur, gain, type){ // electronic beep
    const o = ac.createOscillator(); o.type = type || 'sine'; o.frequency.value = f;
    const g = ac.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + dur);
  },
  whir(ac, t, dur, baseF, amHz, gain){ // gear/motor whir: saw through bandpass, tremolo = tooth meshing
    const o = ac.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(baseF, t); o.frequency.linearRampToValueAtTime(baseF * 0.85, t + dur);
    const bi = ac.createBiquadFilter(); bi.type = 'bandpass'; bi.frequency.value = baseF * 3.2; bi.Q.value = 2.5;
    const g = ac.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    const lfo = ac.createOscillator(); lfo.frequency.value = amHz;
    const lg = ac.createGain(); lg.gain.value = gain * 0.55;
    lfo.connect(lg); lg.connect(g.gain);
    o.connect(bi); bi.connect(g); g.connect(ac.destination);
    o.start(t); lfo.start(t); o.stop(t + dur); lfo.stop(t + dur);
  },

  /* ---------- film advance ---------- */
  advanceLever(){ // manual lever / spring wind: heavy ratchet clicks, slightly irregular, stop-thud at end
    const ac = this.ac(); const t0 = ac.currentTime;
    for (let i = 0; i < 9; i++)
      this.burst(ac, t0 + i * 0.075 + Math.random() * 0.03, 0.055, 1250 - i * 70, 0.30 - i * 0.022, 1.4);
    this.burst(ac, t0 + 0.72, 0.09, 480, 0.28, 0.9); // the lever snaps back home
    setTimeout(() => ac.close(), 1300);
  },
  advanceMotor(){ // motorized compact (AF35M character): smooth gear whir + stop click
    const ac = this.ac(); const t0 = ac.currentTime;
    this.whir(ac, t0, 0.42, 95, 46, 0.11);
    this.burst(ac, t0 + 0.45, 0.05, 1400, 0.2, 1.3);
    setTimeout(() => ac.close(), 800);
  },

  /* ---------- focus ---------- */
  focusChirp(){ // quiet AF confirmation chirp in the viewfinder (2-tone, low level)
    const ac = this.ac(); const t0 = ac.currentTime;
    this.tone(ac, t0, 1760, 0.05, 0.055);
    this.tone(ac, t0 + 0.09, 2200, 0.05, 0.05);
    setTimeout(() => ac.close(), 400);
  },
  focusWhir(){ // lens motor adjusting, tiny stop-click at lock
    const ac = this.ac(); const t0 = ac.currentTime;
    this.whir(ac, t0, 0.22, 70, 30, 0.09);
    this.burst(ac, t0 + 0.23, 0.035, 1800, 0.13, 1.5);
    setTimeout(() => ac.close(), 600);
  },

  /* ---------- self timer ---------- */
  timerTick(){ // what the app now plays: quiet electronic tick each second, rising double chirp, release blip
    const ac = this.ac(); const t0 = ac.currentTime;
    this.tone(ac, t0, 1200, 0.03, 0.04, 'square');
    this.tone(ac, t0 + 1.0, 1200, 0.03, 0.04, 'square');
    this.tone(ac, t0 + 1.0, 1700, 0.05, 0.05, 'square');
    this.tone(ac, t0 + 1.14, 1700, 0.05, 0.05, 'square');
    this.tone(ac, t0 + 2.0, 880, 0.08, 0.06); // the release cue
    setTimeout(() => ac.close(), 2600);
  },
  timerRelay(){ // alternative: a mechanical lamp relay — soft noise ticks, low final tone, no beep
    const ac = this.ac(); const t0 = ac.currentTime;
    this.burst(ac, t0, 0.04, 900, 0.05, 1.1);
    this.burst(ac, t0 + 1.0, 0.04, 900, 0.05, 1.1);
    this.burst(ac, t0 + 1.9, 0.06, 620, 0.07, 1.0);
    setTimeout(() => ac.close(), 2600);
  },

  /* ---------- per-body shutter voice (Stage 5) ----------
     Every profile carries a sourced shutter_character; today the app plays one
     generic "mirror slap + snap" for all eighteen bodies, which is wrong for
     leaf-shutter compacts and contradicts the Hexar's famously silent electronic
     leaf. These functions derive a voice from the body's own documented words.
     AUDITION ONLY — per the sound workflow they merge into app.js shutterSound()
     after the user has heard them here and picked. The word->parameter mapping
     is ours (the words are the sourced facts); docs/architecture.md records it. */
  shutterVoice(char){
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
  },
  renderShutter(ctx, t0, char){ // draws one body's shutter into any AudioContext; returns the end time
    const r = this.shutterVoice(char);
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
  },
  bodyShutter(char){ // realtime audition wrapper
    const ac = this.ac(); const t0 = ac.currentTime;
    const end = this.renderShutter(ac, t0, char);
    setTimeout(() => ac.close(), Math.max(400, (end - t0 + 0.3) * 1000));
  },
  genericShutter(){ // exactly what the app plays today for every body — the A/B baseline
    const ac = this.ac(); const t = ac.currentTime;
    for (const [off, gain, freq] of [[0, 0.3, 1400], [0.07, 0.14, 700]]){
      const buf = ac.createBuffer(1, Math.round(ac.sampleRate * 0.06), ac.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random()*2 - 1) * Math.exp(-i / (d.length * 0.22));
      const src = ac.createBufferSource(); src.buffer = buf;
      const bi = ac.createBiquadFilter(); bi.type = 'bandpass'; bi.frequency.value = freq;
      const g = ac.createGain(); g.gain.value = gain;
      src.connect(bi); bi.connect(g); g.connect(ac.destination);
      src.start(t + off);
    }
    setTimeout(() => ac.close(), 400);
  },

  /* ---------- real-use combo: shutter click THEN advance (the actual sequence) ---------- */
  combo(mode){ // mode: 'lever' | 'motor'
    const ac = this.ac(); const t0 = ac.currentTime;
    for (const [off, gain, freq] of [[0, 0.3, 1400], [0.07, 0.14, 700]]) { // mirror slap + snap (app.js shutter)
      const buf = ac.createBuffer(1, Math.round(ac.sampleRate * 0.06), ac.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (buf.length * 0.22));
      const src = ac.createBufferSource(); src.buffer = buf;
      const bi = ac.createBiquadFilter(); bi.type = 'bandpass'; bi.frequency.value = freq;
      const g = ac.createGain(); g.gain.value = gain;
      src.connect(bi); bi.connect(g); g.connect(ac.destination); src.start(t0 + off);
    }
    if (mode === 'motor') { this.whir(ac, t0 + 0.14, 0.42, 95, 46, 0.11); this.burst(ac, t0 + 0.59, 0.05, 1400, 0.2, 1.3); }
    else { for (let i = 0; i < 9; i++) this.burst(ac, t0 + 0.14 + i * 0.075 + Math.random() * 0.03, 0.055, 1250 - i * 70, 0.30 - i * 0.022, 1.4); this.burst(ac, t0 + 0.86, 0.09, 480, 0.28, 0.9); }
    setTimeout(() => ac.close(), 1500);
  }
};
window.Sounds = S;
