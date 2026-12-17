/* POCKETROLL 35 — film filter engine + camera-back UI
   Data source of truth: assets/cameras.json + assets/films.json (material library). */
'use strict';

/* Build mode — the one switch that separates the released web from the test line.
   'test'  = development + the personal GitHub line: URL test hooks live, the owner key works.
   'production' = the released web: every test hook is inert, the owner override cannot answer,
   and Pro comes only from a server-verified license credential (licensing/license.js).
   The Cloudflare deploy rewrites this constant for the production upload and refuses to ship
   anything else (scripts/deploy-cloudflare.mjs); the committed source is the test mode the
   local suites run against. */
const BUILD_MODE = 'test';
const TEST_BUILD = BUILD_MODE === 'test';
/* Every test hook reads the URL through this one object. In production it is EMPTY, so
   ?cam= ?film= ?preview= ?gate= ?key= ?autoshot= ?shots= ?dev= ?date= ?hud= ?ev= ?timer=
   ?focus= ?code= ?scans= ?plan= ?page= ?feed= are inert no matter what a visitor types —
   the gate is checked where the parameter is read, never only in the UI. */
const Q = TEST_BUILD ? new URLSearchParams(location.search) : new URLSearchParams('');

const $ = (id) => document.getElementById(id);
const clamp01 = (x) => x < 0 ? 0 : x > 1 ? 1 : x;
const hexToRgb = (h) => ({ r: parseInt(h.slice(1,3),16)/255, g: parseInt(h.slice(3,5),16)/255, b: parseInt(h.slice(5,7),16)/255 });

/* numeric camera-side emulation derived from cameras.json character fields */
const CAMERA_CAST = {
  trip35:     { gain:[1.03,1.0,0.93] },
  instamatic: { gain:[1.06,1.0,0.84] },
  af35m:      { gain:[0.98,1.0,1.05], flash:true },
  l35af:      { gain:[0.97,1.0,1.04] },
  t4:         { gain:[1.02,1.0,0.97], micro:true },
  contaxt2:   { gain:[1.0,1.0,1.0] },
  mju2:       { gain:[0.98,1.0,1.03] },
  gr1v:       { gain:[1.0,1.0,1.0] },
  tc01:       { gain:[1.02,1.0,0.96] },
  lca:        { gain:[1.10,1.02,0.88], leaks:true },
  // bodies added in the camera-expansion round: each prime has its own cast, never a copy
  xa:         { gain:[1.02,1.0,0.96] },
  rollei35:   { gain:[1.05,1.0,0.92] },
  p67:        { gain:[1.01,1.0,0.98] },
  canonetql17:{ gain:[1.03,1.0,0.95] },   // bright f/1.7 prime, a faint warm bias
  bigmini:    { gain:[1.02,1.0,0.98] },   // four-element lens: flat rather than characterful
  ga645:      { gain:[1.0,1.0,1.0] },     // even coverage across a 6×4.5 negative
  n35ti:      { gain:[0.99,1.0,1.02] },   // exact, a touch cool — an instrument, not a toy
  hexaraf:    { gain:[1.01,1.0,0.99] },   // fast clean street prime
};

/* Grain calibration lives in ONE place, and the engine reads it instead of hard-coding
   numbers in the pixel pass. These are the shipped values; the calibration page renders the
   same frame twice with two configs and measures the difference before anything ships.
   Round ㉒ calibration: amplitude −35%, clumps finer, colour speckle well below luminance
   grain (grain is a brightness texture first), and the field no longer wraps. */
const GRAIN = {
  amp: 22,          // pixel units at the luminance bell peak (was 34)
  size: 1.3,        // clump size × resolution × ISO × body bias (was 1.7)
  chromatic: 0.18,  // colour speckle relative to luminance grain (was 0.35)
  isoAmp: 0.35,     // how much ISO raises amplitude — the SIZE keeps the physical scaling,
                    // so a fast stock reads bigger-grained without also reading louder
  base: 0.85,       // flat floor under the ISO term (was 0.75 with a 0.5 ISO slope: the two
                    // were compounded, which is what made fast stocks read loud as well as coarse)
  tile: false,      // false: field sized to the frame, nothing repeats. true: legacy 256 tile
  fineMax: 1.6      // below this clump size a grain cell is a pixel: no interpolation, no softening
};

class FilmEngine {
  constructor(canvas){ this.canvas = canvas; this.ctx = canvas.getContext('2d', {willReadFrequently:true}); this.ev = 0; }
  setCombo(cam, film){
    this.cam = cam; this.film = film;
    if (!film) return;
    this.lut = this.buildLUT(film);
    this.noise = this.makeNoise(film.filter_params);
  }
  /* The camera's EV dial enters the ACTUAL exposure, through the same 2^stops gain the
     film's own exposure bias uses — it is not a cosmetic brighten of the final image.
     The finder shows the compensation because the live feed runs through this engine:
     a real EV dial changes the exposure, so the preview and the frame change together. */
  setEV(ev){ this.ev = ev || 0; if (this.film) this.exposure = Math.pow(2, (this.baseExp || 0) + this.ev); }
  /* Calibration override only — the app never calls it, so every shipped film uses GRAIN. */
  setGrain(o){ this.grainCfg = o ? Object.assign({}, GRAIN, o) : null; }
  distMap(w, h, d){
    // barrel coefficient: dest pixel samples a src point pulled toward centre;
    // edges stay pinned (no gaps), the centre magnifies — plastic wide-angle look
    const key = w + 'x' + h + ':' + d.toFixed(3);
    if (this._dm && this._dm.key === key) return this._dm.idx;
    const idx = new Uint32Array(w * h);
    for (let y = 0; y < h; y++){
      const v = (y / h) * 2 - 1;
      const sv = 1 - d * (1 - v * v);
      for (let x = 0; x < w; x++){
        const u = (x / w) * 2 - 1;
        const s = sv * (1 - d * (1 - u * u));
        let sx = (u * s * 0.5 + 0.5) * w, sy = (v * s * 0.5 + 0.5) * h;
        sx = sx < 0 ? 0 : sx > w - 1 ? w - 1 : sx | 0;
        sy = sy < 0 ? 0 : sy > h - 1 ? h - 1 : sy | 0;
        idx[y * w + x] = sy * w + sx;
      }
    }
    this._dm = { key, idx };
    return idx;
  }
  buildLUT(f){
    const p = f.filter_params;
    const curve = new Uint8Array(256);
    const wH = new Float32Array(256), wS = new Float32Array(256);
    this.tintH = hexToRgb(p.tint_highlights); this.tintS = hexToRgb(p.tint_shadows);
    // Color Science modules: white balance response, exposure response, channel-mix matrix
    this.wb = p.wb || [1, 1, 1];
    // the stock's own exposure bias, plus whatever the camera's EV dial is set to
    this.baseExp = p.exposure || 0;
    this.exposure = Math.pow(2, this.baseExp + (this.ev || 0));
    this.matrix = p.rgb_matrix || [1,0,0, 0,1,0, 0,0,1];
    const sh = p.shadows ?? 0, hi = p.highlights ?? 0;
    for (let i = 0; i < 256; i++){
      let v = i/255;
      // midtone slope (film gamma)
      v = clamp01(0.5 + (v - 0.5) * p.contrast);
      // toe: characteristic-curve shadow response — crush (slide films) or lift (negative fade)
      if (sh > 0) v = clamp01(v - sh * Math.max(0, 0.30 - v) * 0.85);
      if (sh < 0) v = clamp01(v + (-sh) * Math.pow(1 - v, 2));
      v = clamp01(v + (p.black_lift || 0) * Math.pow(1 - v, 2));
      // shoulder: highlight rolloff — negatives roll off soft, slides clip harder
      if (hi > 0) v = clamp01(v - hi * Math.max(0, v - 0.72) * 0.55);
      if (hi < 0) v = clamp01(v + (-hi) * Math.max(0, v - 0.70) * 0.4);
      // white point compression
      v *= p.white_point;
      curve[i] = Math.round(v * 255);
      // split-tone tint weights: highlights & shadows
      wH[i] = Math.pow(clamp01((v - 0.62)/0.38), 1.3) * 0.45;
      wS[i] = Math.pow(clamp01((0.36 - v)/0.36), 1.3) * 0.55;
    }
    return { curve, wH, wS };
  }
  makeNoise(p){
    // legacy 256×256 field, kept so the calibration page can render the previous behaviour
    // against the current one; sampled with & 255 it wraps every 256 grain cells.
    const arr = new Uint8Array(256 * 256);
    for (let i = 0; i < arr.length; i++) arr[i] = 128 + Math.round((Math.random()*2 - 1) * 90);
    return arr;
  }
  /* The shipped grain field is one value per grain CELL, sized to the frame being printed: a
     1920px export has nothing to wrap around, so no speckle pattern ever repeats. Rebuilt
     only when the frame size or the clump size changes. Grain is still a fixed physical size
     on film — the cell size scales with resolution and ISO, the field just covers the frame. */
  grainField(w, h, cell){
    const key = w + 'x' + h + ':' + cell.toFixed(2);
    if (this._gf && this._gf.key === key) return this._gf;
    const lw = Math.min(w, Math.ceil(w / cell)) + 1, lh = Math.min(h, Math.ceil(h / cell)) + 1;
    const f = new Uint8Array(lw * lh);
    for (let i = 0; i < f.length; i++) f[i] = 128 + Math.round((Math.random()*2 - 1) * 90);
    this._gf = { key, f, lw, lh };
    return this._gf;
  }
  /* Colour grain is finer than the developed clump — the three dye layers read per pixel, not
     per cell — so it gets its own per-pixel field at a fraction of the luminance amplitude.
     A frame-sized field: nothing wraps, nothing repeats. */
  chromaField(w, h){
    const key = w + 'x' + h;
    if (this._cf && this._cf.key === key) return this._cf;
    const f = new Uint8Array(w * h);
    for (let i = 0; i < f.length; i++) f[i] = 128 + Math.round((Math.random()*2 - 1) * 90);
    this._cf = { key, f, w, h };
    return this._cf;
  }
  /* Interpolating four cell values gives a clump soft edges instead of a hard square, and it
     also lowers the clump's variance by however many pixels share a cell. Measuring the real
     sampling grid keeps `amp` meaning the amplitude it always meant, so the change under
     review here is the requested −35%, not that −35% multiplied by a second hidden factor. */
  smoothNorm(w, h, cell){
    const key = w + 'x' + h + ':' + cell.toFixed(2);
    if (this._sn && this._sn.key === key) return this._sn.n;
    let acc = 0, samples = 0;
    for (let i = 0; i < 2048; i++){       // positions across the actual sampling grid
      const gx = ((i * 97 + 13) % w) / cell, gy = ((i * 151 + 7) % h) / cell;
      const fx = gx - (gx | 0), fy = gy - (gy | 0);
      const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
      acc += (u * u + (1 - u) * (1 - u)) * (v * v + (1 - v) * (1 - v)); samples++;
    }
    const norm = 1 / Math.sqrt(Math.max(0.3, acc / samples));
    this._sn = { key, n: norm };
    return norm;
  }
  /* The viewfinder is a display, not a print. Whatever the sensor sends is drawn FULL, at
     its true aspect, centred inside the LCD box — never stretched to fill it, never trimmed
     to its corner. What the box itself is shaped like is decided outside this class — a
     print gate is the frame the film carries, a compact's window is the feed it is being
     handed — and anything that still does not fit gets the dark bars a real compact screen
     shows around a frame it cannot display. */
  _drawContained(src, sx, sy, sw2, sh2){
    const w = this.canvas.width, h = this.canvas.height;
    let dw = w, dh = Math.round(w * sh2 / sw2);
    if (dh > h){ dh = h; dw = Math.round(h * sw2 / sh2); }
    const dx = Math.round((w - dw) / 2), dy = Math.round((h - dh) / 2);
    this.ctx.fillStyle = '#0d0b09'; this.ctx.fillRect(0, 0, w, h);
    this.ctx.drawImage(src, sx, sy, sw2, sh2, dx, dy, dw, dh);
    // remember the bars so the effects pass cannot grain, bloom or vignette them: film grain
    // lives on the emulsion, not on the bezel of the screen
    this.bars = (dw < w || dh < h) ? { w, h, dw, dh, dx, dy } : null;
  }
  _repaintBars(){
    const b = this.bars; if (!b) return;
    this.ctx.fillStyle = '#0d0b09';
    this.ctx.fillRect(0, 0, b.w, b.dy);
    this.ctx.fillRect(0, b.dy + b.dh, b.w, b.h - b.dy - b.dh);
    this.ctx.fillRect(0, b.dy, b.dx, b.dh);
    this.ctx.fillRect(b.dx + b.dw, b.dy, b.w - b.dx - b.dw, b.dh);
  }
  /* A canvas cannot draw itself onto itself: _drawContained fills the bezel first, which
     wipes the scene before the copy ever happens. The preview samples and the shelf swatches
     render a film on its own canvas, so the frame is lifted out first and drawn back in. */
  _isolate(sx, sy, sw2, sh2){
    const off = this.off || (this.off = document.createElement('canvas'));
    off.width = sw2; off.height = sh2;
    const oc = off.getContext('2d');
    oc.clearRect(0, 0, sw2, sh2);
    oc.drawImage(this.canvas, sx, sy, sw2, sh2, 0, 0, sw2, sh2);
    return off;
  }
  process(src, srcW, srcH, opts){
    if (!this.film) {
      if (src === this.canvas) src = this._isolate(0, 0, srcW, srcH);
      this._drawContained(src, 0, 0, srcW, srcH); return;
    }
    const p = this.film.filter_params;
    const cast = (this.cam && CAMERA_CAST[this.cam.id]) || { gain:[1,1,1] };
    // on-camera electronic flash at the moment of capture: brightens & slightly cools
    // the subject center, desaturates the lit area, and lets the background drop deeper.
    const flash = !!(opts && opts.flash);
    // analysis/tests need the lens and colour science without the random light leaks the
    // cheap bodies seep every frame; the app itself never passes this.
    const noLeak = !!(opts && opts.noLeak);
    const w = this.canvas.width, h = this.canvas.height;
    // The print gate. A body that prints a different frame than the sensor sees — 6×7 on
    // 120 film — crops the view to that gate BEFORE any film science runs: the frame is
    // the gate, not a label on a nameplate. Bodies without a gate keep the sensor frame.
    let sx = 0, sy = 0, sw2 = srcW, sh2 = srcH;
    const gate = this.cam?.gate?.aspect;
    if (gate){
      if (srcW / srcH > gate){ sw2 = Math.round(srcH * gate); sx = Math.round((srcW - sw2) / 2); }
      else { sh2 = Math.round(srcW / gate); sy = Math.round((srcH - sh2) / 2); }
    }
    // lens softness from camera character — scaled with resolution, so a plastic
    // lens stays soft at export size while sharp primes (T*, GR) never blur
    const blur = (1 - (this.cam?.camera_character?.sharpness ?? 1)) * (2.0 + w / 420);
    if (src === this.canvas) { src = this._isolate(sx, sy, sw2, sh2); sx = 0; sy = 0; }
    this.ctx.filter = blur > 0.35 ? `blur(${blur.toFixed(1)}px)` : 'none';
    this._drawContained(src, sx, sy, sw2, sh2);
    this.ctx.filter = 'none';

    // pixel pass — full film pipeline:
    // color temperature (wb gains) + lens cast + exposure response
    // → tone curve (toe / midtone gamma / shoulder) → chroma scaled by saturation
    // → RGB color-response matrix → split-tone tint → luminance-dependent film grain
    const img = this.ctx.getImageData(0, 0, w, h);
    const d = img.data;
    // lens distortion: every body ships rectilinear today (distortion 0 in cameras.json —
    // the user asked for the plastic fisheye bulge gone, straight lines stay straight).
    // The map stays available for a future wide-angle pack that opts in with a small value;
    // sampling map is cached per canvas size + coefficient
    const dist = this.cam?.camera_character?.distortion ?? 0;
    if (dist > 0.02){
      const idx = this.distMap(w, h, dist);
      const out = new Uint8ClampedArray(d.length);
      for (let i = 0, p = 0; i < d.length; i += 4, p++){
        const s = idx[p] * 4;
        out[i] = d[s]; out[i + 1] = d[s + 1]; out[i + 2] = d[s + 2]; out[i + 3] = d[s + 3];
      }
      d.set(out);
    }
    const { curve, wH, wS } = this.lut;
    const sat = p.saturation;
    const ex = this.exposure;
    const g0 = this.wb[0]*cast.gain[0]*ex, g1 = this.wb[1]*cast.gain[1]*ex, g2 = this.wb[2]*cast.gain[2]*ex;
    const m = this.matrix;
    const hR = this.tintH.r*255, hG = this.tintH.g*255, hB = this.tintH.b*255;
    const sR = this.tintS.r*255, sG = this.tintS.g*255, sB = this.tintS.b*255;
    const grainOn = p.grain_strength > 0;
    const G = this.grainCfg || GRAIN;
    // grain follows the stock: higher-ISO films have physically bigger grains,
    // underexposure makes grain more visible in shadows (like a pushed print)
    // (iso lives at the film profile top level; filter_params.iso is legacy)
    // a negative EV dial underexposes too — a pushed print is grainier, so it counts here.
    const totalExp = (p.exposure || 0) + (this.ev || 0);
    const isoEff = this.film.iso || p.iso || 100;
    const isoScale = Math.min(1.6, Math.max(0.8, Math.pow(isoEff / 100, 0.32)));
    // grain is a fixed physical size on the film: a 55×70mm negative holds the same grain
    // over far more area than a 135 frame, so a medium-format scan reads finer per pixel.
    // That is the body's doing, not the stock's — grain_bias comes from camera_character.
    const grainBias = this.cam?.camera_character?.grain_bias ?? 1;
    const cell = Math.max(1, (p.grain_size || 1) * (w / 720) * G.size * isoScale * grainBias);
    // ISO raises clump SIZE physically (that is what a fast stock is); it raises amplitude
    // far less, so Tri-X reads coarse rather than loud. Underexposure still pushes grain —
    // and it counts the EV dial too: totalExp is the exposure the frame actually got.
    const ampMul = G.base + G.isoAmp * isoScale + Math.max(0, -totalExp) * 0.3;
    const grainColor = p.grain_color !== false; // B&W stocks get pure luminance grain
    const interpolate = cell > G.fineMax;       // below that a cell is a pixel: nothing to soften
    const noise = this.noise;
    const gf = grainOn && !G.tile ? this.grainField(w, h, cell) : null;
    const cf = grainOn && grainColor && !G.tile ? this.chromaField(w, h) : null;
    const smooth = interpolate && !G.tile ? this.smoothNorm(w, h, cell) / 90 : 1 / 90;
    const fl = this.cam?.camera_character?.flash || {};
    const fGain = fl.gain ?? 0.68, fSpread = fl.spread ?? 0.14;
    let col = 0, row = 0;
    for (let i = 0; i < d.length; i += 4){
      let fg = 1, satEff = sat, cool = 0;
      if (flash){
        const dx = col / w - 0.5, dy = row / h - 0.54;
        // flash coverage follows the body: hot centre + hard falloff (AF-35M type)
        // vs flat wide wash (Instamatic cube) — same film, different light
        const fm = Math.exp(-(dx * dx + dy * dy) / fSpread);
        fg = 0.86 + fGain * fm;              // subject pops, background drops deeper
        satEff = sat * (1 - 0.26 * fm);      // electronic flash neutralises the lit area
        cool = 0.05 * fm;                    // ~5500K flash: slight cool cast on lit parts
      }
      const r = d[i] * g0 * fg, g = d[i+1] * g1 * fg, b = d[i+2] * g2 * fg * (1 + cool);
      const v = Math.min(255, (r*0.299 + g*0.587 + b*0.114) | 0);
      const base = curve[v];
      const wh = wH[v], ws = wS[v], keep = 1 - wh - ws;
      const cr = (r - v) * satEff, cg = (g - v) * satEff, cb = (b - v) * satEff;
      const rr0 = (base + cr) * keep, rg0 = (base + cg) * keep, rb0 = (base + cb) * keep;
      let rr = rr0*m[0] + rg0*m[1] + rb0*m[2];
      let gg = rr0*m[3] + rg0*m[4] + rb0*m[5];
      let bb = rr0*m[6] + rg0*m[7] + rb0*m[8];
      rr = clamp01((rr + hR*wh + sR*ws) / 255) * 255;
      gg = clamp01((gg + hG*wh + sG*ws) / 255) * 255;
      bb = clamp01((bb + hB*wh + sB*ws) / 255) * 255;
      if (grainOn){
        // grain amplitude follows printed luminance: peaks in midtones/shadows,
        // fades out in blown highlights — like real grain on a scan
        const vo = (rr*0.299 + gg*0.587 + bb*0.114) / 255;
        const bell = 1 - clamp01(Math.abs(vo - 0.42) / 0.45);
        const amp = p.grain_strength * (0.30 + 0.80 * bell) * G.amp * ampMul;
        let nL;
        if (G.tile){                       // legacy tiled field — kept for calibration comparison
          const nx = (col / cell | 0) & 255, ny = (row / cell | 0) & 255;
          nL = (noise[ny*256 + nx] - 128) / 90;
        } else if (interpolate){
          // a grain cell is a CLUMP, not a pixel: interpolate between its four centres so the
          // clump has soft edges instead of a hard square of identical values. Hard squares at
          // 4–16px is exactly what read as coarse digital noise in skies and flat walls.
          const gx = col / cell, gy = row / cell;
          const xi = gx | 0, yi = gy | 0, fx = gx - xi, fy = gy - yi;
          const u = fx * fx * (3 - 2 * fx), vv = fy * fy * (3 - 2 * fy);
          const x1 = xi + 1 < gf.lw ? xi + 1 : gf.lw - 1, y1 = yi + 1 < gf.lh ? yi + 1 : gf.lh - 1;
          const r0 = yi * gf.lw, r1 = y1 * gf.lw;
          const t0 = gf.f[r0 + xi] + (gf.f[r0 + x1] - gf.f[r0 + xi]) * u;
          const t1 = gf.f[r1 + xi] + (gf.f[r1 + x1] - gf.f[r1 + xi]) * u;
          nL = (t0 + (t1 - t0) * vv - 128) * smooth;  // smooth returns the variance the softening
                                                    // took away, so amp still means the amp asked for
        } else {                           // a fine stock at this resolution: the cell is a pixel
          nL = (gf.f[(row / cell | 0) * gf.lw + (col / cell | 0)] - 128) / 90;
        }
        if (grainColor){ // luminance grain carries the texture; the dye layers add a far finer and
                         // far quieter colour speckle — that is what sprinkled magenta into skies
          const ampC = amp * G.chromatic;
          let nr, ng, nb;
          if (G.tile){
            const nx = (col / cell | 0) & 255, ny = (row / cell | 0) & 255;
            nr = (noise[((ny+53)&255)*256 + ((nx+91)&255)] - 128) / 90;
            ng = (noise[((ny+107)&255)*256 + ((nx+37)&255)] - 128) / 90;
            nb = (noise[((ny+171)&255)*256 + ((nx+13)&255)] - 128) / 90;
          } else {
            nr = (cf.f[(row % cf.h) * cf.w + ((col + 91) % cf.w)] - 128) / 90;
            ng = (cf.f[((row + 37) % cf.h) * cf.w + ((col + 13) % cf.w)] - 128) / 90;
            nb = (cf.f[((row + 71) % cf.h) * cf.w + ((col + 53) % cf.w)] - 128) / 90;
          }
          rr += nL*amp + nr*ampC; gg += nL*amp + ng*ampC; bb += nL*amp + nb*ampC;
        } else { rr += nL*amp; gg += nL*amp; bb += nL*amp; }
      }
      d[i] = rr; d[i+1] = gg; d[i+2] = bb;
      col++; if (col >= w){ col = 0; row++; }
    }
    this.ctx.putImageData(img, 0, 0);

    // halation: bright pass blurred & tinted, additive; bloom scales with resolution
    const hal = (p.halation || 0) + (this.cam?.camera_character?.halation_bias ?? 0) * 0.4;
    if (hal > 0.03){
      const resScale = Math.max(1, w / 720);
      const bw = Math.max(1, w>>2), bh = Math.max(1, h>>2);
      const bc = document.createElement('canvas'); bc.width = bw; bc.height = bh;
      const bctx = bc.getContext('2d');
      bctx.filter = `contrast(2.4) brightness(1.35) blur(${((3 + hal*6) * resScale).toFixed(1)}px)`;
      bctx.drawImage(this.canvas, 0, 0, bw, bh);
      bctx.filter = 'none';
      bctx.globalCompositeOperation = 'multiply';
      bctx.fillStyle = '#ff9a6a'; bctx.fillRect(0,0,bw,bh);
      this.ctx.globalCompositeOperation = 'lighter';
      this.ctx.globalAlpha = hal * 0.35;
      this.ctx.drawImage(bc, 0, 0, w, h);
      this.ctx.globalAlpha = 1; this.ctx.globalCompositeOperation = 'source-over';
    }

    // grain is handled inside the pixel pass (luminance-dependent, resolution-aware)

    // vignette: camera + film combined
    const vig = clamp01((p.vignette||0) + (this.cam?.camera_character?.vignette ?? 0));
    if (vig > 0.02){
      const grd = this.ctx.createRadialGradient(w/2, h/2, Math.min(w,h)*0.35, w/2, h/2, Math.max(w,h)*0.72);
      grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(1, `rgba(0,0,0,${(vig*0.85).toFixed(2)})`);
      this.ctx.fillStyle = grd; this.ctx.fillRect(0, 0, w, h);
    }

    // quirk overlays
    if (cast.leaks && !noLeak){ // LC-A light leaks
      const grd = this.ctx.createLinearGradient(w, 0, w*0.4, h*0.6);
      grd.addColorStop(0, 'rgba(255,120,40,0.30)'); grd.addColorStop(1, 'rgba(255,120,40,0)');
      this.ctx.globalCompositeOperation = 'screen'; this.ctx.fillStyle = grd; this.ctx.fillRect(0,0,w,h);
      this.ctx.globalCompositeOperation = 'source-over';
    }
    if (cast.flash){ // AF35M on-camera flash pop
      const grd = this.ctx.createRadialGradient(w/2, h/2, 0, w/2, h/2, Math.min(w,h)*0.6);
      grd.addColorStop(0, 'rgba(255,245,230,0.22)'); grd.addColorStop(1, 'rgba(255,245,230,0)');
      this.ctx.globalCompositeOperation = 'screen'; this.ctx.fillStyle = grd; this.ctx.fillRect(0,0,w,h);
      this.ctx.globalCompositeOperation = 'source-over';
    }
    // the LCD bars are the display, not the film: put them back pure black after every pass
    this._repaintBars();
  }
}

/* LCD finder readouts live in cameras.json per body (`hud`) — the panel shows what that
   camera actually reads out, not a plausible generic string. Bodies without a flash cannot
   fire one, and bodies without a meter cannot promise one. */

/* Light leaks: stray light seeping into the chamber between frames — probability
   & strength follow the film stock (cheap/expired stocks leak more) multiplied by
   the camera body (LC-A / cheap point-and-shoots leak through the door seal).
   Tight metal bodies leak little; a large 120 back lets light seep at the edges. */
const CAMERA_LEAK = { lca: 2.2, trip35: 1.4, instamatic: 1.2, af35m: 1.2, tc01: 1.3, t4: 0.45, contaxt2: 0.4, mju2: 0.45, gr1v: 0.4, l35af: 0.5, xa: 0.5, rollei35: 1.0, p67: 0.6, canonetql17: 1.2, bigmini: 0.35, ga645: 0.4, n35ti: 0.3, hexaraf: 0.35 };

const OPTS_KEY = 'pocketroll-opts-v1';
function loadOpts(){ try{ return Object.assign({ date: false, flash: true, facing: 'environment' }, JSON.parse(localStorage.getItem(OPTS_KEY)) || {}); }catch{ return { date: false, flash: true, facing: 'environment' }; } }
function saveOpts(){ try{ localStorage.setItem(OPTS_KEY, JSON.stringify(state.opts)); }catch{} }

/* ---------- app state ---------- */
/* The roll in the camera is an object with an identity, not a scratch array: `rollId` is
   the record persisted to IndexedDB on every exposure, and `scans` is separate data — a
   scan is processed by the film, it never consumes a frame of the roll. */
const state = { cameras: [], films: [], cam: null, film: null, shotsLeft: 36, frames: [], scans: [],
  rollId: null, developed: false, rolls: [], battery: 92, opts: loadOpts(), sheet: null, persisted: false,
  /* frames the light destroyed are a mark on the strip, not data in the roll: the count and
     the record stay empty, the cells stay visible until a fresh roll is threaded. */
  fogged: 0,
  /* chamber: the unmarked shooting record read at boot; waiting: pending rolls on the shelf.
     Both are classified by loadArchives — one camera holds exactly one chamber roll. */
  chamber: null, waiting: [],
  /* EV compensation: thirds of a stop (-6..+6 = -2..+2 EV) on the body in hand. The dial is
     the CAMERA's control, so the reset rule is explicit and consistent: switching bodies or a
     fresh boot returns it to 0 (a new body's dial rests at 0); loading, swapping or developing
     a roll never touches it. It is not persisted — like a real dial it rests when asked for. */
  ev: 0,
  /* AE lock: only a body whose profile declares an exposure lock (cameras.json `ae_lock`,
     researched from manuals — the Contax T2 and the Hexar AF both lock at a half-press) can
     hold one. Engaging freezes the meter at the current reading (aeLockLuma) so the frame can
     be recomposed; the lock releases after the exposure and clears with the body, like the EV
     dial. Not persisted — a real lock rests when the camera does. */
  aeLock: false,
  aeLockLuma: null,
  /* Focus chosen with the body's own system (zone detents / distance scale / RF knob), an index
     into cam.focus_sys.marks; null rests at the far detent, as the scale does in a pocket.
     Reset with the body like the EV dial. With no device sensor these are user selections —
     never presented as measurements. */
  focusSel: null,
  /* self timer: the delay lever of the body in hand (0 / 2 / 10 seconds), reset with the body;
     the countdown itself lives in camera/self-timer.js and dies with the camera. */
  timerMode: 0,
  /* Shooting journal: one notebook per roll, keyed by roll id — location, weather, subject,
     notes, an optional roll title. Manual entries only; no geolocation permission is ever
     asked. Edited after development too; kept out of the roll record so journaling never
     rewrites what was captured at the shutter. */
  journals: {} };
/* The helper pages (calibration grid, sound lab) load this file for FilmEngine and the cast
   table only — they have no viewfinder, so the engine is built when there is one to draw into. */
const vf = $('viewfinder');
const engine = vf ? new FilmEngine(vf) : null;
/* The modules below are loaded as plain scripts before this file and share one global
   scope: storage/database + current-roll + archive + backup, film/roll-manager +
   development, camera/camera-manager + capture. app.js owns the engine, the state object
   and every renderer — the modules own device and data behaviour. `pendingFilm` is the
   preview's pending choice, `pendingBackup` lives in storage/backup.js. */
let pendingFilm = null;

function toast(msg){ const t = $('toast'); t.textContent = msg; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 1800); }

/* The finder draws the design of the body in hand (cameras.json `viewfinder`), so switching a
   body in the bag switches the viewfinder with it — the two are never out of step. Only what
   that body's own finder shows is drawn; nothing is added for looks. Minimal by default, tap
   the finder for its readouts (a real camera keeps its display dark until asked); lamps answer
   the camera itself, not a tap. */
function renderHud(){
  const cam = state.cam;
  const spec = buildViewfinder(cam, $('vfStage'));   // same design id → no rebuild, no layout churn
  paintViewfinder(cam, state, spec);
  /* the housing carries the app's own readouts, not the camera's markings: the ISO of
   the film in the chamber. Flash and focus are not repeated on the glass — the quick
   row states them once, with the state the body in hand really has. */
  $('hudIso').textContent = state.film ? 'ISO ' + state.film.iso : 'no film';
  /* the exposure-lock mark: the housing states the meter is held, on a body that really has it */
  const ae = $('hudAeLock');
  if (ae) ae.style.display = (state.aeLock && cam?.ae_lock) ? 'block' : 'none';
  renderCamControls();
  v4Sync();
}
function renderOpts(){
  $('optDate').classList.toggle('on', state.opts.date);
  const capable = state.cam?.hud?.flash === 'on';
  $('optFlash').classList.toggle('disabled', !capable);
  $('optFlash').classList.toggle('on', capable && state.opts.flash);
  v4SwitchSync();
  v4Sync();
}
/* v4.5 §16: the setting switches announce their state to assistive tech and to any reader
   that can read an attribute — one sync, called wherever the options render */
function v4SwitchSync(){
  const set = (id, on) => { const el = $(id); if (el) el.setAttribute('aria-checked', String(!!on)); };
  set('optDate', state.opts.date);
  set('optFlash', state.cam?.hud?.flash === 'on' && state.opts.flash);
  set('optCamFlip', state.opts.facing === 'user');
}
/* v4 main screen: the three quick controls and the mode chip state what the body in hand
   really offers — a body with no flash or no delay says so, it does not pretend. */
function v4Sync(){
  const cam = state.cam;
  const capable = cam?.hud?.flash === 'on';
  const marks = cam?.focus_sys?.marks || [];
  const fm = cam?.viewfinder?.focus;
  const qv = (id, t) => { const el = $(id); if (el) el.textContent = t; };
  qv('qFlashVal', capable ? (state.opts.flash ? 'ON' : 'OFF') : '—');
  const fval = marks.length
    ? String(marks[state.focusSel == null ? marks.length - 1 : state.focusSel].label || fm || '—').toUpperCase()
    : fm ? String(fm).toUpperCase() : '—';
  qv('qFocusVal', fval);
  qv('qTimerVal', cam?.self_timer ? (state.timerMode ? state.timerMode + ' SEC' : 'OFF') : '—');
  /* the quick row's three states: live (rust), off (ink), unavailable (dim, inert — it never
     opens somewhere else). The title states the reason out loud for a long press or a reader. */
  const setq = (id, on, off, title) => {
    const el = $(id); if (!el) return;
    el.classList.toggle('on', on); el.classList.toggle('off', off); el.title = title;
  };
  setq('qFlash', capable && state.opts.flash, !capable,
    capable ? (state.opts.flash ? 'flash charging · tap to stop' : 'flash off · tap to arm') : 'this body has no flash');
  setq('qFocus', !!marks.length && state.focusSel != null, !marks.length,
    marks.length ? 'focus ' + fval + ' · tap to step the detents' : 'this body has no focus control');
  setq('qTimer', !!state.timerMode, !cam?.self_timer,
    cam?.self_timer ? (state.timerMode ? 'self-timer ' + state.timerMode + 's · tap to stop' : 'self-timer off · tap to arm') : 'this body has no self-timer');
  /* the card ellipsizes what the body and the stock are called; the title tells the truth */
  const cm = twin('camModel'), fl = twin('filmLine');
  const camName = state.cam ? (state.cam.plate || state.cam.model).toUpperCase() : '—';
  cm.forEach(n => { n.textContent = camName; n.title = camName; });
  fl.forEach(n => { n.title = n.textContent; });
  if (window.LegacyUI && window.LegacyUI.sync) window.LegacyUI.sync();
  /* the stock's identification colour on the instrument: its canister's own body colour,
     the one restrained piece of colour the panel is allowed */
  const sw = $('filmSwatch');
  if (sw) sw.style.background = (state.film?.can?.body) || 'var(--v4-sub)';
  v4NavInfo();
}
/* The two secondary sheets state live facts, not prose: what the body in hand is, what the
   chamber holds, what is ready for the tank, what the archive keeps. Filled on every render
   and every open, so a sheet never opens on a stale sentence. */
function v4NavInfo(){
  const t = (id, s) => { const e = $(id); if (e && e.textContent !== s) e.textContent = s; };
  const cam = state.cam;
  t('brCamNd', cam ? (cam.plate || cam.model).toUpperCase() + ' · in hand' : 'the bag of bodies');
  const cap = (cam && cam.frames) || 36;
  t('brFilmNd', state.film
    ? state.film.name.toUpperCase() + ' · ' + state.shotsLeft + '/' + cap + ' left'
    : 'no roll in the chamber');
  const n = (state.frames || []).length;
  t('drDevNd', state.developed ? 'roll developed · archived'
    : n ? n + ' exposed · ready for the tank' : 'no roll exposed yet');
  const rolls = state.rolls || [];
  const fr = rolls.reduce((a, r) => a + ((r.frames || []).length), 0);
  t('drArchNd', rolls.length ? rolls.length + ' rolls · ' + fr + ' frames archived' : 'nothing archived yet');
}
function v4TabsSync(){
  /* the tab tray is gone: navigation is sheets now (Backroom / Darkroom), and a sheet is
     either open or closed — there is no persistent tab state left to sync. */
}
/* the last exposed frame is the thumb: the roll's own memory on the main screen, and the
   way into the archive. No roll shots yet reads as what it is — nothing. */
function renderThumb(){
  const img = $('v4ThumbImg'), none = $('v4ThumbNone');
  if (!img || !none) return;
  const last = state.frames[state.frames.length - 1];
  const src = last ? (last.url || last.t || null) : null;
  if (src){
    if (img.getAttribute('src') !== src) img.setAttribute('src', src);
    img.style.display = ''; none.style.display = 'none';
  } else {
    img.removeAttribute('src'); img.style.display = 'none'; none.style.display = '';
  }
}

/* ---------- the body's own controls ----------
   Physical controls, not generic settings: an exposure-compensation dial, a delay lever and a
   focus selector appear ONLY on bodies whose profile declares they had them (cameras.json
   `ev_comp` / `self_timer` / `focus_sys`, researched from manuals). A camera that never had
   one offers nothing here — the control is the camera's, not the app's. */
function fmtEV(th){
  if (!th) return '0·0';
  const v = Math.abs(th) / 3;
  return (th > 0 ? '+' : '−') + v.toFixed(1);
}
/* The graduation of a body's compensation dial is its own: Contax T2 and GR1v click in
   half-stops, the Hexar and 35Ti in thirds, the TC-1's function dial ±4 EV in half-stops.
   Turning the app's control moves it one graduation of THAT body and can never leave the
   range the body's dial had. */
function evGrad(){ return state.cam?.ev_comp?.step === '1/2' ? 1.5 : 1; }
function applyEV(thirds){
  /* Only a body whose profile declares a compensation dial can hold an EV value. A body
     that never had one stays at the meter's own reading: state 0, no dial, no gain. */
  const cam = state.cam;
  const lim = cam?.ev_comp ? (cam.ev_comp.range || 2) * 3 : 0;
  const g = cam?.ev_comp ? evGrad() : 1;
  state.ev = Math.max(-lim, Math.min(lim, Math.round(thirds / g) * g));
  if (engine) engine.setEV(state.ev / 3);
  renderCamControls();
}
/* AE lock is the body's own: engaging holds the meter at the reading it has (the finder's
   instrument stops tracking the scene) so the frame can be recomposed, the housing states that
   it is held, and it releases after the exposure or when the body changes. Only a profile that
   declares `ae_lock` — researched from that body's manual — can hold one; a body without it
   offers nothing and this does nothing. */
function toggleAeLock(){
  if (!state.cam?.ae_lock) return;
  if (state.aeLock){ releaseAeLock(); return; }
  state.aeLockLuma = vfSceneLuma();   // freeze the meter at the reading on the glass now
  state.aeLock = true;
  renderHud();
}
function releaseAeLock(){
  if (!state.aeLock) return;
  state.aeLock = false;
  state.aeLockLuma = null;
  renderHud();
}
/* The dial belongs to the body: changing bodies returns EV, focus and the delay lever to
   their rest positions. Rolls are untouched by this — a roll never moves a camera's dial. */
function resetBodyControls(){
  state.focusSel = null; state.timerMode = 0;
  state.aeLock = false; state.aeLockLuma = null;   // the lock belongs to the body too
  cancelSelfTimer();
  applyEV(0);
}
/* The delay lever exists only on bodies whose profile declares a self timer, and only in
   the delays that body really offered — a camera with a single 10 s delay has no 2 s detent.
   2 s (a quick self-portrait) and 10 s (walk into the frame) are the app's supported delays;
   anything else is OFF. */
function selectTimer(sec){
  const modes = state.cam?.self_timer?.modes || [];
  state.timerMode = modes.includes(sec) ? sec : 0;
  renderCamControls();
  v4Sync();
}
/* The lever moves through this body's own detents: OFF then each delay it really had, back to OFF. */
function leverCycle(){
  const modes = state.cam?.self_timer?.modes || [];
  const detents = [0, ...modes];
  selectTimer(detents[(detents.indexOf(state.timerMode) + 1) % detents.length]);
}
/* The focus the shutter captured: the body's own system, and for a scale body which detent
   was set. No device reports a real distance, so zone/scale values are stated as the user's
   setting and the simulated rangefinder says so plainly. */
function focusInfo(){
  const fs = state.cam?.focus_sys;
  if (!fs) return { mode: 'unspecified', dist: null, sim: false };
  if (fs.mode === 'af') return { mode: 'autofocus', dist: null, sim: false };
  if (fs.mode === 'screen') return { mode: 'manual focus (through the focusing screen)', dist: null, sim: false };
  const marks = fs.marks || [];
  const idx = state.focusSel == null ? marks.length - 1 : Math.max(0, Math.min(marks.length - 1, state.focusSel));
  const dist = marks.length ? marks[idx].label : null;
  if (fs.mode === 'rf') return { mode: 'rangefinder patch (simulated)', dist, sim: true };
  if (fs.mode === 'zone') return { mode: 'zone focus', dist, sim: false };
  return { mode: 'distance scale', dist, sim: false };
}
function selectFocus(i){
  const marks = state.cam?.focus_sys?.marks || [];
  if (!marks.length) return;
  state.focusSel = Math.max(0, Math.min(marks.length - 1, i));
  renderHud(); // the body's own finder answers the knob: patch offset, needle, zone marks
}
function renderCamControls(){
  const cam = state.cam;
  const evCtl = $('evCtl');
  if (evCtl){
    const has = !!cam?.ev_comp;
    evCtl.style.display = has ? '' : 'none';
    if (has){
      const lim = (cam.ev_comp.range || 2) * 3;
      $('evDial').style.setProperty('--ang', String(state.ev / lim * 140));
      $('evVal').textContent = fmtEV(state.ev);
      $('evDown').disabled = state.ev <= -lim;
      $('evUp').disabled = state.ev >= lim;
    }
  }
  /* the retro theme puts the body's own compensation dial on the instrument row; the
     same gating rules as the bag control — a body without ev_comp shows a disabled dial */
  const rd = $('retroEV');
  if (rd){
    const has = !!cam?.ev_comp;
    const lim = has ? (cam.ev_comp.range || 2) * 3 : 0;
    rd.disabled = !has;
    rd.title = has ? 'Adjust exposure compensation' : 'This camera has no exposure compensation';
    rd.style.setProperty('--dial-angle', (has && lim ? state.ev / lim * 115 : 0) + 'deg');
    $('retroEVValue').textContent = has ? 'EV ' + fmtEV(state.ev) : 'EV —';
    $('retroEVReadout').textContent = has ? fmtEV(state.ev) : '—';
    $('retroMinus').disabled = !has || state.ev <= -lim;
    $('retroPlus').disabled = !has || state.ev >= lim;
  }
  const aeCtl = $('aeCtl');
  if (aeCtl){
    const has = !!cam?.ae_lock;
    aeCtl.style.display = has ? '' : 'none';
    if (has){
      $('aeLever').textContent = state.aeLock ? 'LOCK' : 'OFF';
      $('aeLever').classList.toggle('set', state.aeLock);
    }
  }
  const tCtl = $('timerCtl');
  if (tCtl){
    const has = !!cam?.self_timer;
    tCtl.style.display = has ? '' : 'none';
    if (has){
      $('timerLever').textContent = state.timerMode ? state.timerMode + ' SEC' : 'OFF';
      $('timerLever').classList.toggle('set', state.timerMode > 0);
    }
  }
  const fCtl = $('focusCtl');
  const fs = cam?.focus_sys;
  if (fCtl){
    const has = !!fs && Array.isArray(fs.marks) && fs.marks.length > 1;
    fCtl.style.display = has ? '' : 'none';
    if (has){
      const idx = state.focusSel == null ? fs.marks.length - 1 : state.focusSel;
      $('focusVal').textContent = fs.marks[idx].label;
      $('focusPrev').disabled = idx <= 0;
      $('focusNext').disabled = idx >= fs.marks.length - 1;
      $('focusNote').textContent = fs.mode === 'rf' ? 'SIMULATED' : 'SET';
      /* the hint says what THIS body's knob actually is: a zone scale prints its zones, a
         distance scale dials metres, a rangefinder patch merges — and none of them measures. */
      $('focusHint').textContent = fs.mode === 'rf'
        ? 'the patch in the finder slides as you turn · this app has no real rangefinder, so the merged image is simulated — the distance recorded is your dialled setting'
        : fs.mode === 'zone'
          ? 'this body has no measured focus — choose the zone its scale prints · the frame records the zone you chose, never a measured distance'
          : 'this body prints a distance scale · dialing it sets the focus the frame records · the value is your setting, not a measurement';
    }
  }
}

/* ---------- shooting journal ----------
   One notebook per roll: where it was shot, the weather, what the roll is about, personal
   notes, an optional roll title — all hand-written. The app never asks for geolocation:
   a location here is a place the user typed, not a measurement. The notebook belongs to the
   roll id, survives refresh and restart, travels in backups, and stays editable after the
   roll is developed — from its archive page, beside the contact sheet. Editing a journal
   never touches the roll record: what each shutter captured stays exactly as it was written. */
let viewerRoll = null; // the roll record being read in the archive viewer — its journal edits bind here
const JFIELDS = { title: 'jTitle', location: 'jLocation', weather: 'jWeather', subject: 'jSubject', notes: 'jNotes' };
let jOpen = false;
const JFIELDS_VIEW = { title: 'jRollTitle', location: 'jRollLocation', weather: 'jRollWeather', subject: 'jRollSubject', notes: 'jRollNotes' };
function fillJournalFields(map, j){
  for (const k in map){ const el = $(map[k]); if (el) el.value = (j && j[k]) || ''; }
}
function renderJournal(){
  const block = $('journalBlock');
  if (!block) return;
  /* v4.5: the journal is a disclosure now — the shelf stays reachable without scrolling
     past a form; opening it is one deliberate tap, and the toggle says which way it goes */
  const show = !!state.rollId && jOpen;
  block.style.display = show ? '' : 'none';
  const tg = $('jToggle');
  if (tg){
    tg.textContent = jOpen ? 'CLOSE THE JOURNAL' : 'OPEN THE JOURNAL';
    tg.setAttribute('aria-expanded', String(jOpen));
  }
  if (!show) return;
  fillJournalFields(JFIELDS, journalFor(state.rollId));
}
/* Writing in the notebook is one deliberate act — the SAVE button writes and says so; an
   edit ending without a press is still written quietly, so a journal never depends on
   remembering. Both forms write to their own roll id and nothing else — the roll record
   is untouched, and an all-empty notebook is no journal at all. */
function wireJournalForm(map, getRollId, btnId, confirmMsg){
  const save = async (announce) => {
    const rollId = getRollId();
    if (!rollId) return;
    const rec = { rollId };
    for (const kk in map){ const e = $(map[kk]); if (e) rec[kk] = e.value; }
    const ok = await saveJournal(rec);
    if (announce && ok) toast(confirmMsg);
  };
  for (const k in map){
    const el = $(map[k]);
    if (el) el.onchange = () => save(false);
  }
  const btn = $(btnId);
  if (btn) btn.onclick = () => save(true);
}

/* main-screen counters: the FRAMES LEFT plate, which states the roll's whole arithmetic in
   one place — what is left, of how many exposures, how many were taken. The bezel no longer
   repeats a count, so this plate is the only exposure readout on the main screen. */
/* two roots can carry the same reading (V4 card and legacy main screen); every renderer
   writes BOTH so an interface swap never leaves a stale number on a root that comes back */
function twin(id){
  const n = document.getElementById(id);
  return n ? [n, ...document.querySelectorAll('[data-twin="' + id + '"]')]
           : [...document.querySelectorAll('[data-twin="' + id + '"]')];
}
function renderCounter(){
  // no roll in the camera reads as a blank counter, the way a real camera does
  const threaded = !!state.rollId;
  const num = threaded ? String(state.shotsLeft).padStart(2, '0') : '—';
  const tot = threaded ? `OF ${rollCapacity()} EXP` : 'NO ROLL';
  const done = threaded ? `SHOT ${String(state.frames.length).padStart(2, '0')}` : '';
  twin('counter').forEach(n => { n.textContent = num; });
  twin('expTotal').forEach(n => { n.textContent = tot; });
  twin('shotDone').forEach(n => { n.textContent = done; });
  // a finished roll is a state, not a broken number: the LED goes dark instead of shouting
  const plate = $('counterPlate') || $('v4instr');
  if (plate) plate.classList.toggle('done', threaded && state.shotsLeft === 0);
  document.querySelectorAll('#ifaceLegacy .plate.counter').forEach(p => p.classList.toggle('done', threaded && state.shotsLeft === 0));
  renderThumb();
}
/* the shutter answers the counter: one short LED blink on the number that just changed.
   It is feedback at the number, not a dialog — the shot itself is shown on the glass. */
function pulseCounter(){
  twin('counter').forEach(n => {
    n.classList.remove('tick'); void n.offsetWidth;   // restart the animation on every frame
    n.classList.add('tick');
  });
}
/* the camera deck: one dock entry, two pages. The roll this body holds is the left page and
   the bag of bodies is the right page. A swipe moves the track; the tabs follow wherever the
   track actually is, so tapping a tab and dragging a page mean the same thing. */
function deckSync(){
  const track = $('deckTrack');
  if (!track || !track.clientWidth) return;
  const atCam = track.scrollLeft > track.clientWidth * 0.5;
  $('deckRollTab').classList.toggle('on', !atCam);
  $('deckCamTab').classList.toggle('on', atCam);
}
function deckShow(page){
  const track = $('deckTrack');
  if (!track || !track.clientWidth) return;
  track.scrollTo({ left: page === 'camera' ? track.clientWidth : 0, behavior: 'smooth' });
  deckSync();
}
function openDeck(page){
  $('deckModal').classList.add('open');
  deckShow(page === 'camera' ? 'camera' : 'roll');
  v4TabsSync();
}

/* the deck's roll page owns everything about the current roll: develop appears only
   after shooting, the contact sheet only after developing (the main screen
   is just the shutter — feature entries never share its visual weight). */
function renderRollPage(){
  const has = state.frames.length > 0;
  // a medium-format body says what its roll is, because its roll really is different
  const gateNote = state.cam?.gate ? ` · ${state.cam.gate.film} roll, ${state.cam.gate.short_mm}×${state.cam.gate.long_mm}mm gate` : '';
  /* Has the last exposure reached the device? A photo in memory is not a photo kept: while
     the persist queue is writing (or a write failed), the roll page says so — honestly. */
  const ps = rollPersistState();
  const persistNote = ps.error ? ' · NOT SAVED · export a backup from GALLERY' : ps.saving ? ' · saving to device…' : '';
  $('rollStatus').textContent = isDeveloping ? 'in the developer · wait for the fixer'
    : state.developed ? 'roll developed · archived · load a fresh roll'
    : !state.rollId ? 'no roll in the camera · load a film'
    : has ? `${state.frames.length} frames exposed · latent until developed${gateNote}${persistNote}`
    : state.shotsLeft === 0 ? 'roll finished · develop it' : `roll loaded · ${state.shotsLeft} frames left${gateNote}`;
  $('developRoll').style.display = has && !state.developed ? '' : 'none';
  $('developRoll').disabled = isDeveloping;
  $('developRoll').classList.toggle('ready', !!state.rollId && has && state.shotsLeft === 0 && !state.developed);
  /* The roll's own numbers, in the same LED tone the camera uses — here stated against this
     body's capacity, so 00 reads as finished rather than as a broken counter. */
  const rc = $('rollCount');
  rc.querySelector('b').textContent = state.rollId ? String(state.shotsLeft).padStart(2, '0') : '—';
  rc.querySelector('span').textContent = state.rollId
    ? `of ${rollCapacity()} left · ${state.cam?.gate ? state.cam.gate.film : '135'} roll`
    : 'no roll threaded';
  rc.classList.toggle('done', !!state.rollId && state.shotsLeft === 0);
  /* Before the tank runs, the page says what will happen to the roll and that it cannot be
     taken back: development is not a preview you can cancel. */
  $('devNote').style.display = has && !state.developed && !isDeveloping ? '' : 'none';
  /* v4.5 §8: the develop page states the roll it is about before the irreversible act —
     film, body, exposed, left, and the honest status of the chamber right now */
  const df = $('devFacts');
  if (df){
    const cap = rollCapacity();
    const rows = [];
    const r = (k, v) => rows.push(`<div class="fdrow"><span class="fk">${k}</span><span class="fv">${v}</span></div>`);
    r('FILM', state.film ? String(state.film.name).toUpperCase() : '—');
    r('BODY', state.cam ? String(state.cam.plate || state.cam.model).toUpperCase() : '—');
    r('EXPOSED', state.rollId ? `${state.frames.length} of ${cap}` : '—');
    r('LEFT', state.rollId ? String(state.shotsLeft) : '—');
    r('STATUS', isDeveloping ? 'IN THE DEVELOPER · WAIT FOR THE FIXER'
      : state.developed ? 'DEVELOPED · ARCHIVED'
      : !state.rollId ? 'NO ROLL IN CAMERA'
      : !state.frames.length ? 'NOTHING EXPOSED YET'
      : state.shotsLeft === 0 ? 'ROLL FINISHED · READY FOR THE TANK'
      : 'PARTIALLY EXPOSED · READY WHEN YOU ARE');
    df.innerHTML = rows.join('');
  }
  $('sheetBtn').style.display = state.sheet ? '' : 'none';
  /* the darkroom's red pulse is the roll's own warning: a finished roll sitting in this body
     is waiting for the developer, and the darkroom is where it is resolved */
  $('openDarkroom').classList.toggle('ready', !!state.rollId && has && state.shotsLeft === 0 && !state.developed);
  // standalone develop action on the main screen: shoot → develop, right here
  const devShow = !!state.rollId && has && state.shotsLeft === 0 && !state.developed;
  const devText = `DEVELOP ROLL · ${state.frames.length} EXPOSURES DONE`;
  twin('developMain').forEach(n => { n.style.display = devShow ? '' : 'none'; n.textContent = devText; n.disabled = isDeveloping; });
  /* The waiting shelf is part of this roll page: undeveloped rolls restored while the chamber
     was busy (or whose gear could not load) are stated here, and thread only once this camera
     is empty — one camera, one roll at a time. */
  const wr = $('waitingRoll');
  if (wr){
    const list = waitingRolls();
    $('waitingDiv').style.display = $('waitingHead').style.display = list.length ? '' : 'none';
    if (!list.length){ wr.style.display = 'none'; $('waitingLoad').style.display = 'none'; }
    else {
      const first = list[0];
      const gear = `${first.film || first.filmId || 'unknown stock'} · ${first.cam || first.camId || 'unknown body'}`;
      const frames = (first.frames || []).length;
      const gearOk = !!state.films.find(f => f.id === first.filmId) && !!state.cameras.find(c => c.id === first.camId);
      const why = isDeveloping ? ' · the developer is running · wait for the fixer'
        : state.developed ? ' · waits until this developed roll is archived'
        : rollInCamera() ? ' · waits until this roll develops or you open the back door'
        : gearOk ? ' · ready to thread into this camera'
        : ' · names gear this app no longer has · kept on record, not loaded';
      wr.textContent = `${gear} · ${frames} frame${frames === 1 ? '' : 's'} latent${why}${list.length > 1 ? ` · ${list.length - 1} more on the shelf` : ''}`;
      wr.style.display = '';
      $('waitingLoad').style.display = !isDeveloping && !state.developed && !rollInCamera() && gearOk ? '' : 'none';
    }
  }
  // the notebook of the roll in the camera, shown whenever one is threaded
  renderJournal();
}

/* sleep is a shared util: the developer phases and the preview both wait on it. */
function sleep(ms){ return new Promise(r => setTimeout(r, ms)); }

/* test hook: ?feed=0.56 pretends the sensor feed is a phone held portrait, so the window's
   tall path can be measured without a real camera. Nothing in the app ever passes a number. */
/* Test automation runs only where the app is under test: a local dev host, or a browser the
   owner key has unlocked (the key is only stored after its hash matches, so a public visitor
   cannot plant it). What is gated is the AUTOMATION — auto-shoot, auto-develop, clean-start
   gear, feed override — never the controls themselves. A public visitor typing ?autoshot=1
   gets a normal camera; the hook simply does not fire. */
const LOCAL_HOST = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  || /^192\.168\.\d{1,3}\.\d{1,3}$/.test(location.hostname)
  || /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(location.hostname)
  || location.hostname.endsWith('.local');
const HOOK_STORE = (() => { try { return localStorage.getItem('pocketroll-owner-key') != null; } catch { return false; } })();
const FEED_OVERRIDE = (LOCAL_HOST || HOOK_STORE) ? (parseFloat(Q.get('feed')) || 0) : 0; // test hook only

let vfAspect = 0;
/* The vertical room a screen leaves unused below the film strip belongs to the finder: the
   strip, the develop action and the reserved dock row are fixed, so whatever sits below them
   is slack nobody is using. The slack is signed — negative means the page has crossed the
   line the dock reserves and the window gives room back. Each frame moves toward zero, so the
   page never scrolls and the strip ends up resting above the thumb row. */
/* v4: the page is one column — finder card first, everything the shooter flips below it.
   The room a finder may take is the viewport minus whatever actually sits UNDER the card
   (measured by position, so the landscape grid's side column — beside the glass, spending
   width — is never counted as below it). Signed, per frame, converging to zero: the page
   never scrolls and the slack, when there is slack, sits above the thumb row. */
function v4Below(){
  const col = $('v4col'), card = $('v4vf');
  if (!col || !card || card.offsetParent === null) return 0;
  const vb = card.getBoundingClientRect();
  const gap = parseFloat(getComputedStyle(col).rowGap) || 0;
  let below = 0;
  for (const el of col.children){
    if (el === card) continue;
    if (el.classList.contains('v4band')){
      /* the band is a fixed-height rail now (portrait clamp, landscape grid row): it spends
         real vertical space, so finderSlack must see its height — skipping it here would let
         the glass count the band's pixels twice and overflow the page */
      below += el.offsetHeight + gap;
      continue;
    }
    if (el.offsetParent === null) continue;
    const r = el.getBoundingClientRect();
    // below the card in PORTRAIT, but in the rotated grid a rail sits BESIDE the card in
    // its own column — only rows that share the card's horizontal span spend its height
    if (r.top < vb.bottom - 2) continue;
    if (r.right < vb.left + 2 || r.left > vb.right - 2) continue;
    const cs = getComputedStyle(el);
    below += el.offsetHeight + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0) + gap;
  }
  return below;
}
function legacyLive(){
  /* V37: the legacy root owns its own structural grid (see the #ifaceLegacy block in
     index.html). While it is the live root, the finder row is sized by CSS, not by the
     JS vertical budget below — a portrait sensor letterboxes inside its row and can
     never push the plates, strip or shutter dock around. */
  const el = $('ifaceLegacy');
  return !!el && !el.hidden;
}
function finderSlack(){
  const stage = $('vfStage');
  if (!stage || stage.offsetParent === null) return 0;
  const col = $('v4col');
  const pb = (col ? parseFloat(getComputedStyle(col).paddingBottom) : 0) || 0;
  /* LEFTOVER, not available: the caller grows the room by this signed number, so a
     stack that already spends too much returns negative and the glass gives height
     back — available-minus-current, or the page overflows on the shortest windows.
     The instrument band is a fixed rail now: it is measured like every other row in
     v4Below(), and with the plate clamped to the band's height there is no reserve
     left to make — on brutally short pages the glass gives height back first (the
     feed stays contained) and the instrument keeps its full plate. */
  const available = innerHeight - pb - v4Below() - stage.getBoundingClientRect().top;
  return Math.floor(available - (stage.clientHeight || 0));
}
/* The rotated page spends its height on the thumb row under the glass and on the card's own
   chrome; the room the LCD may take is measured every frame from the page's own positions, so
   DEVELOP appearing takes room back and the page never scrolls. */
/* The rotated page spends its height on what sits below the glass: the thumb row, the
   develop bar and the tab bar — plus the quick row, which shares the thumb row's track.
   Measured by HEIGHT, never by position: in a grid the card's own bottom edge moves with
   the glass, and a position-based measure becomes self-fulfilling (a tall card reports
   nothing below it, so it stays tall). Portrait keeps the position-based measure, where
   the column is a flex stack and "below" is unambiguous. */
function v4BelowLand(){
  const h = sel => { const el = document.querySelector(sel); return el && el.offsetParent !== null ? el.offsetHeight : 0; };
  /* rotated, what sits below the glass is the thumb row, the develop bar and the tab bar;
     the instrument band rides BESIDE the glass in its own column and spends none of its height */
  return h('.v4island') + h('#developMain') + 20;   // two 10px row gaps
}
function landscapeRoom(){
  const stage = $('vfStage');
  if (!stage) return 140;
  const sr = stage.getBoundingClientRect();
  const col = $('v4col');
  const pb = (col ? parseFloat(getComputedStyle(col).paddingBottom) : 0) || 0;
  const housing = stage.parentElement;
  const chrome = housing ? Math.max(0, housing.offsetHeight - stage.offsetHeight) : 0;
  const below = matchMedia('(orientation:landscape)').matches ? v4BelowLand() : v4Below();
  return Math.max(100, Math.floor(innerHeight - pb - below - sr.top - chrome));
}
/* a screen with no signal is dark, not holding the last frame: a frozen picture on a dead
   sensor would claim the camera is still working. Painted once, until a feed comes back. */
let lcdDark = false;
function deadLCD(){
  if (lcdDark || !vf.width || !vf.height) return;
  const ctx = vf.getContext('2d');
  ctx.fillStyle = '#0d0b09';
  ctx.fillRect(0, 0, vf.width, vf.height);
  lcdDark = true;
}
function renderViewfinder(){
  // The finder box is the BODY's frame, not the sensor's: a gate body shows the shape it
  // prints (6×7 / 6×4.5 at real ratio), a 135 compact keeps a compact LCD box (~4:3). The
  // sensor feed is then drawn COMPLETE inside that box by the engine — centred at its true
  // aspect, never stretched to fill it, never trimmed to its corner. A phone sensor held
  // portrait therefore gets the dark bars a real compact screen shows around a frame it
  // cannot display, and the page never grows taller than the layout can hold.
  const src = video;
  if (!feedLive()){ deadLCD(); return; }   // no sensor means no picture: the LCD goes dark and the status line says so
  lcdDark = false;
  const sw = video.videoWidth;
  const sh = video.videoHeight;
  if (!sw || !sh) return;
  const gate = state.cam?.gate?.aspect;   // what this body prints, when it prints at all
  const stage = $('vfStage');
  let box = gate ? Math.min(1.6, Math.max(0.7, gate)) : 1.333;
  if (!gate && !legacyLive() && matchMedia('(orientation:portrait)').matches){
    // the window is the compact's own screen: it takes the feed's shape, standing tall when
    // the phone is held portrait, and grows only into the vertical space the page leaves free
    const feed = Math.min(1.333, Math.max(0.5, FEED_OVERRIDE || sw / sh));
    /* the page column's width is a layout fact (body is capped at 560 minus its padding);
       reading the stage's own width would be circular once this branch narrows it. v4: the
       finder card hugs its glass, so the column's own 14px padding is the only reserve. */
    const pageW = Math.max(120, Math.min(innerWidth, 560) - 28);
    /* region A (finder + quick row) is the flexible one, but it is flexible LAST: the
       instrument panel and the function island are measured first at their intrinsic
       heights (the band refuses to collapse below its content), and the glass takes
       exactly what remains of the dynamic viewport, at its own aspect — never a pixel
       more. This is the whole vertical budget: B and C first, A takes the remainder. */
    const qrow = $('v4QBar');
    const qh = qrow ? qrow.offsetHeight : 46;
    const cs = getComputedStyle($('v4col'));
    const budget = window.innerHeight - (parseFloat(cs.paddingTop) || 0)
                 - (parseFloat(cs.paddingBottom) || 0) - v4Below();
    /* the window takes the FEED's shape, so a portrait sensor fills the region it is given
       instead of living as a narrow column inside a landscape box with black either side */
    const h = Math.max(70, Math.min(budget - qh, Math.round(pageW / feed)));
    const w = Math.min(pageW, Math.round(h * feed));
    if (Math.abs(stage.offsetHeight - h) > 1 || Math.abs(stage.offsetWidth - w) > 1){
      stage.style.height = h + 'px';
      stage.style.width = w >= pageW ? '' : w + 'px';
      stage.style.marginInline = w >= pageW ? '' : 'auto';
    }
    box = feed;
  }
  if (legacyLive() && matchMedia('(orientation:portrait)').matches){
    /* V38 (owner real-phone report): the legacy window follows its feed too. The viewport
       grid still gives the row its height and the page never scrolls; the glass simply takes
       the feed's shape inside the space the row leaves, so a portrait sensor fills the card
       instead of living as a narrow column inside a landscape box with black either side.
       Gate bodies follow the feed here as well: in legacy portrait the window is the live
       viewfinder, and the print-ratio law governs the v4 interfaces' windows. */
    const shape = Math.min(1.333, Math.max(0.5, FEED_OVERRIDE || sw / sh));
    const host = stage.parentElement;
    const bw = host ? host.clientWidth : innerWidth;
    const bh = host ? host.clientHeight : 0;
    const h = Math.max(70, Math.min(bh, Math.round(bw / shape)));
    const w = Math.min(bw, Math.round(h * shape));
    if (Math.abs(stage.offsetHeight - h) > 1 || Math.abs(stage.offsetWidth - w) > 1){
      stage.style.height = h + 'px';
      stage.style.width = w + 'px';
      stage.style.marginInline = 'auto';
    }
    box = shape;
  }
  if (Math.abs(vfAspect - box) > 0.005){
    vfAspect = box;
    stage.style.aspectRatio = String(box);
  }
  if (!matchMedia('(orientation:portrait)').matches){
    // a rotated page sizes the box from the room it can spare, at this body's own shape —
    // the thumb rail is fixed and spends none of that room, so it only ever goes to the LCD
    const housing = stage.parentElement;
    if (housing.style.width) { housing.style.width = ''; housing.style.marginInline = ''; }   // a portrait narrowing must not survive the rotation
    const cs = getComputedStyle(housing);
    const availW = (housing.clientWidth || 320) - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    const w = Math.max(120, Math.min(availW, Math.round(landscapeRoom() * box)));
    const h = Math.max(96, Math.round(w / box));
    if (Math.abs(stage.offsetWidth - w) > 1 || Math.abs(stage.offsetHeight - h) > 1){
      stage.style.width = w + 'px';
      stage.style.height = h + 'px';
    }
  }
  const cw = previewW, ch = Math.max(2, Math.round(previewW / box));
  if (vf.width !== cw || vf.height !== ch){ vf.width = cw; vf.height = ch; }
  /* the finder marks sit on the picture, not on the housing: the overlay covers exactly the
     contained feed, so frame lines and focusing aids line up with what is displayed and never
     land on the black bars. Same geometry → no restyle, so a body switch cannot jitter. */
  placeViewfinder(stage, sw / sh);
  engine.process(src, sw, sh);
}
let frameMs = 16, previewW = 640;
function loop(){
  const t0 = performance.now();
  renderViewfinder();
  frameMs = frameMs * 0.8 + (performance.now() - t0) * 0.2;
  // graceful degradation on slow phones: lower preview res, keep the frame smooth
  if (frameMs > 60) previewW = 480; else if (frameMs < 30) previewW = 640;
  requestAnimationFrame(loop);
}

/* shutter ritual: the body in hand answers with its own documented voice — every
   profile carries a sourced shutter_character, and camera/shutter-voice.js derives
   the synthesis from those words (loudness from the adjectives, timbre from the
   nouns, mechanism from the construction). A body with no sourced character falls
   back to the old generic click. The haptic is the app's, not the body's: universal. */
function shutterSound(){
  if (navigator.vibrate) navigator.vibrate([12, 40, 18]);
  try{
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const t = ac.currentTime;
    const end = renderShutter(ac, t + 0.01, state.cam ? state.cam.shutter_character : '');
    setTimeout(() => ac.close(), Math.max(400, Math.ceil((end - t + 0.35) * 1000)));
  } catch(e){ /* silent on browsers without WebAudio */ }
}

/* The shutter itself lives in camera/capture.js: the frame, the leak, the stamp, the
   thumbnail and the roll record it writes. What stays here is the lab scan path. */
/* develop an imported photo through the loaded film — treated as a lab-developed
   scan (does not consume a frame from the roll; the roll counter stays honest). */
async function importPhoto(file){
  if (!state.film){ toast('load a film first'); return; }
  const url = URL.createObjectURL(file);
  const img = new Image(); img.src = url;
  try { await img.decode(); } catch { toast('could not read that image'); URL.revokeObjectURL(url); return; }
  const cap = document.createElement('canvas');
  const w = Math.min(2560, img.naturalWidth);
  const h = Math.round(w * img.naturalHeight / img.naturalWidth);
  cap.width = w; cap.height = h;
  const tmp = new FilmEngine(cap); tmp.setCombo(state.cam, state.film);
  tmp.process(img, img.naturalWidth, img.naturalHeight);
  if (state.opts.date) stampDate(cap.getContext('2d'), w, h); // lab print stamp on scans too
  /* The print is encoded off the main thread like any exposure: the scan rests in the store
     as a Blob and displays through an object URL. A scan that cannot be encoded is stated,
     never filed as a blank card. */
  const outBlob = await canvasToBlob(cap, 'image/jpeg', 0.95);
  URL.revokeObjectURL(url);
  if (!outBlob){ toast('could not encode that scan · try a smaller photo'); return; }
  /* A scan is a print the lab processed, not an exposure: it goes in the SCAN shelf with
     its own record (which stock ran it), so a 36-frame roll stays a 36-frame roll and the
     counter never lies. The filmstrip only ever shows what the shutter actually exposed. */
  const scan = { id: 'scan-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
    u: trackObjectURL(outBlob), t: thumbFromCanvas(cap), date: Date.now(),
    cam: state.cam ? `${state.cam.brand} ${state.cam.model}` : 'unknown body',
    film: state.film ? `${state.film.brand} ${state.film.name}` : 'unknown stock',
    iso: state.film ? (state.film.iso || state.film.filter_params?.iso || null) : null };
  Object.defineProperty(scan, 'blob', { value: outBlob, enumerable: false });
  state.scans.unshift(scan);
  saveScan(scan);
  renderArchive();
  toast('lab scan · the roll count stays honest');
}
/* ---------- film roll system ----------
   Exposed frames stay LATENT (dark, numbered, edge marks) until the whole roll
   is developed — the ritual the user asked for; tapping a latent frame only gives
   a brief preview pulse, never a full reveal. */
function renderStripInto(g){
  // A spool pulled out of the opened door stays out until a new one is threaded; rendering
  // the strip is the moment the chamber changes, so transient motion ends here — otherwise a
  // pulled strip keeps its transform and every later roll sits off the strip forever.
  g.classList.remove('advance', 'slidein', 'pullout'); g.innerHTML = '';
  // the strip shows the roll this body holds: 36 cells on a 135 camera, 8 on a 6×7.
  for (let i = 0, n = rollCapacity(); i < n; i++){
    const el = document.createElement('div');
    const f = state.frames[i];
    const dev = f && (f.developed || state.developed); // developing the roll reveals every exposed frame
    /* a frame the light destroyed stays on the strip as a mark: the roll did not lose those
       frames, it lost what was on them. Grey, hatched, still numbered where the light hit. */
    const foggedHere = !f && state.fogged > i;
    el.className = 'frame' + (f ? (dev ? ' developed' : ' latent') : foggedHere ? ' fogged' : '');
    const num = document.createElement('span'); num.className = 'num'; num.textContent = String(i + 1).padStart(2, '0');
    el.appendChild(num);
    /* the cut carries its own identity and nothing else: the number says where the camera
       is, the stock is named once on the instrument plate. Repeating the stock name down
       thirty-six cells was clutter, not edge print (owner review). */
    if (f && dev){
      el.title = `${state.film?.name || 'frame'} · frame ${i + 1} — tap for its details`;
      el.onclick = () => openFrameDetail({ kind: 'camera', i });
    } else if (f){
      el.title = `latent image · develop the roll to reveal`;
      el.onclick = () => openFrameDetail({ kind: 'camera', i });
    } else if (foggedHere){
      el.title = `frame ${i + 1} · fogged — the back door was opened before this roll was developed`;
      el.onclick = () => openFrameDetail({ kind: 'camera', i });
    } else {
      el.title = `frame ${i + 1} · not exposed`;
      el.onclick = () => openFrameDetail({ kind: 'camera', i });
    }
    g.appendChild(el);
  }
  /* the frame the camera is sitting on — the newest exposure — takes the selection hairline,
     the way a real camera knows which frame is under the gate. Tapping another cell moves it
     there until the chamber changes again. */
  if (state.frames.length) g.children[state.frames.length - 1]?.classList.add('sel');
}
function renderStrip(){
  renderStripInto($('stripFrames'));
  const lg = document.querySelector('#ifaceLegacy:not([hidden]) [data-twin="stripFrames"]');
  if (lg) renderStripInto(lg);
}
/* ---------- FRAME DETAIL ----------
   One exposure, told completely, from the records that exist: the gear named is the gear
   recorded at the shutter (frame.meta), never whatever the camera holds now; a latent
   frame never shows its print; an unexposed cell says so. Favorite rides the ONE archive
   mechanism — the same `fav` field on the same frame record, carried into the archive when
   the roll develops, so the sheet and FILM ARCHIVE can never disagree. */
let fdSrc = null;
function openFrameDetail(src){
  fdSrc = src;
  const cam = src.kind === 'camera';
  const roll = cam ? null : src.roll;
  const frames = cam ? state.frames : roll.frames;
  const f = frames[src.i];
  const cap = cam ? rollCapacity() : roll.frames.length;
  const dev = cam ? !!(f && (f.developed || state.developed)) : true;
  const fogged = cam && !f && state.fogged > src.i;
  const m = (f && f.meta) || null;
  const state4 = !f ? (fogged ? 'FOGGED' : 'UNEXPOSED') : dev ? 'DEVELOPED' : 'LATENT';
  /* the header speaks in human terms — stock and loaded date — while the internal roll id
     stays in the data structure where it belongs; the title is the frame, nothing else */
  const hm = (f && f.meta) || null;
  const filmName = cam ? (state.film && (state.film.name || state.film.brand)) : (roll.film || '');
  const loadedAt = cam ? state.loadedAt : roll.loadedAt;
  $('fdKick').textContent = !cam
    ? `${(roll.film || 'UNKNOWN STOCK').toUpperCase()} · LOADED ${roll.loadedAt ? fmtDate(roll.loadedAt) : '—'}`
    : (state.rollId
      ? `${(filmName || 'UNKNOWN STOCK').toUpperCase()} · LOADED ${loadedAt ? fmtDate(loadedAt) : '—'}`
      /* the roll has left the camera but the frame still knows its spool and its date */
      : ((hm && hm.ts)
        ? `${(hm.filmName || filmName || 'UNKNOWN STOCK').toUpperCase()} · EXPOSED ${fmtDate(hm.ts)}`
        : 'NO ROLL IN CAMERA'));
  $('fdNo').textContent = `Frame ${String(src.i + 1).padStart(2, '0')} / ${cap}`;
  const st = $('fdState'); st.textContent = state4; st.className = 'fdstate ' + state4.toLowerCase();
  /* the frame preview itself: every exposed frame carries its thumb the moment the shutter
     lands, so a latent frame shows its preview under the latent wash — the exposure is real,
     the print simply is not revealed yet; unexposed and fogged frames keep an honest empty */
  const wrap = $('fdPhotoWrap'), img = $('fdPhoto'), note = $('fdNote'), capEl = $('fdCap');
  const previewUrl = f ? (cam ? (f.url || f.t) : (f.u || f.url || f.t)) : null;
  wrap.classList.toggle('fog', state4 === 'FOGGED');
  if (previewUrl){
    wrap.hidden = false;
    img.hidden = false;
    img.src = safeImageURL(previewUrl) || previewUrl;
    const lat = !dev;
    img.classList.toggle('fdlat', lat);
    wrap.classList.toggle('fdlat', lat);
    capEl.hidden = !lat;
    note.hidden = true;
  } else if (state4 === 'FOGGED'){
    /* the honest damaged-state presentation: the hatch plate, never an invented photograph */
    wrap.hidden = false; img.hidden = true; capEl.hidden = true;
    note.hidden = false;
    note.textContent = 'exposed, then fogged by an open back · this frame is lost';
  } else if (!f){
    wrap.hidden = true; img.hidden = true; capEl.hidden = true;
    note.hidden = false;
    note.textContent = 'no exposure on this frame yet';
  } else {
    /* the exposure happened but nothing could be written — an honest mark, no pretence */
    wrap.hidden = false; img.hidden = true; wrap.classList.remove('fdlat'); capEl.hidden = true;
    note.hidden = false;
    note.textContent = 'preview unavailable · the exposure was recorded';
  }
  /* precision grid: only what this frame recorded at the shutter — never the camera's or
     the shelf's current settings; a missing field simply does not print a cell */
  const cell = (k, v, wide) => v ? `<div class="fdcell${wide ? ' wide' : ''}"><span class="fk">${k}</span><span class="fv">${v}</span></div>` : '';
  const stockAt = hm ? (hm.filmName || '') : (cam ? '' : (roll.film || ''));
  const isoAt = hm ? (hm.iso || (f && f.iso)) : (cam ? '' : (roll.iso || (f && f.iso)));
  const cells = [
    cell('CAMERA', hm ? esc(hm.camName || '') : (cam ? '' : esc(roll.cam || ''))),
    cell('FILM STOCK', stockAt ? esc(stockAt) : ''),
    cell('ISO', isoAt ? String(isoAt) : ''),
    cell('EXPOSURE', hm && hm.ev !== undefined ? `EV ${hm.ev > 0 ? '+' : ''}${hm.ev}` : ''),
    cell('FLASH', hm ? (hm.flash || '—') : ''),
    cell('FOCUS', hm ? (hm.focus || '') : ''),
    cell('CAPTURED', hm && hm.ts ? esc(new Date(hm.ts).toLocaleString()) : '', true),
    cell('ROLL', cam
      ? (state.loadedAt ? `LOADED ${fmtDate(state.loadedAt)} · ${state.frames.length} EXPOSED` : '')
      : `${roll.frames.length} FRAMES · LOADED ${fmtDate(roll.loadedAt)}${roll.developedAt ? ` · DEVELOPED ${fmtDate(roll.developedAt)}` : ''}`, true),
  ].filter(Boolean);
  $('fdMeta').innerHTML = cells.length
    ? `<div class="fdgrid">${cells.join('')}</div>`
    : '<div class="fdgrid"><div class="fdcell wide"><span class="fk">RECORD</span><span class="fv">nothing was recorded for this frame</span></div></div>';
  /* favorite: archive frames toggle the archive record directly; a developed in-camera
     frame toggles the roll record (carried into the archive at develop time) */
  const fav = $('fdFav');
  const showFav = dev && !!f;
  fav.hidden = !showFav;
  if (showFav){
    const on = cam ? !!f.fav : !!f.fav;
    fav.classList.toggle('on', on);
    fav.textContent = on ? '★ FAVORITED' : '☆ FAVORITE';
  }
  const view = $('fdView');
  view.hidden = !(cam === false && dev && f);
  /* same one-sheet-at-a-time rule as the island sheets (openSheet lives in the wiring
     closure; the frame sheet predates it and says the rule itself) */
  for (const m of ['deckModal','galleryModal','settingsModal','manualModal',
                   'backroomModal','darkroomModal','developModal','frameModal']) $(m)?.classList.remove('open');
  $('frameModal').classList.add('open');
  /* Android back closes the sheet before it leaves the page; the pushed entry is owned so
     every close path pops exactly one — no stale navigation states accumulate */
  try { history.pushState({ fd: 1 }, ''); fdHist = true; } catch { fdHist = false; }
}
let fdHist = false;
function closeFrameDetail(){
  const open = $('frameModal').classList.contains('open');
  closeSheetById('frameModal');
  fdSrc = null;
  /* the entry this sheet pushed is popped here, so Done / X / backdrop leave the history
     stack exactly as they found it; the popstate handler then sees a closed sheet and
     does nothing twice */
  if (open && fdHist){ fdHist = false; try { history.back(); } catch {} }
  return open;
}
function closeSheetById(id){ const el = $(id); if (el) el.classList.remove('open'); }
/* Top-level wiring must never assume the page carries every sheet: the calibration page
   loads app.js without the frame-detail sheet, and one null here takes down the whole
   script — including every constant declared below it. Guard each hookup. */
const fdDoneBtn = $('fdDone'); if (fdDoneBtn) fdDoneBtn.addEventListener('click', () => closeFrameDetail());
const fdCloseBtn = $('fdClose'); if (fdCloseBtn) fdCloseBtn.addEventListener('click', () => closeFrameDetail());

/* ---------- native interaction guards (v4.5.8) ----------
   A camera app does not offer browser menus, page magnification or text selection on
   its chrome. The guards below are scoped: editable fields, the manual and the viewer's
   own magnifier keep every legitimate gesture, and vertical scrolling is never touched. */
const EDITABLE_SEL = 'input, textarea, [contenteditable="true"], #manualModal';
document.addEventListener('contextmenu', (e) => {
  if (e.target.closest && e.target.closest(EDITABLE_SEL)) return; // text editing keeps its menu
  e.preventDefault();
});
/* iOS Safari fires gesturestart for pinch; the page must not magnify, but the fields and
   the manual keep their OS behaviour and OS accessibility zoom is a user setting we honour */
document.addEventListener('gesturestart', (e) => {
  if (e.target.closest && e.target.closest(EDITABLE_SEL)) return;
  e.preventDefault();
});
/* the full-frame viewer's own magnifier: pinch and double-tap on the print scale and pan
   it — the app's zoom, kept separate from the browser page zoom the viewport now forbids.
   A clean tap still means "download the print", exactly as before. */
(() => {
  let scale = 1, tx = 0, ty = 0, startD = 0, startS = 1, panning = false, px = 0, py = 0, moved = 0, lastTap = 0, onImg = false;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const apply = (img) => { img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`; };
  const reset = (img) => { scale = 1; tx = 0; ty = 0; if (img) img.style.transform = ''; };
  document.addEventListener('touchstart', (e) => {
    const img = e.target.closest && e.target.closest('#rollGrid img');
    onImg = !!img;
    if (!img) return;
    if (e.touches.length === 2){ startD = dist(e.touches); startS = scale; e.preventDefault(); }
    else if (e.touches.length === 1){
      panning = true; px = e.touches[0].clientX; py = e.touches[0].clientY; moved = 0;
      const now = Date.now();
      if (now - lastTap < 320){ // double tap: toggle the magnifier on the print itself
        lastTap = 0;
        if (scale > 1) reset(img);
        else { scale = 2.5; apply(img); }
        e.preventDefault();
      } else lastTap = now;
    }
  }, { passive: false });
  document.addEventListener('touchmove', (e) => {
    if (!onImg) return;
    const img = e.target.closest && e.target.closest('#rollGrid img');
    if (!img) return;
    if (e.touches.length === 2 && startD > 0){
      scale = Math.min(4, Math.max(1, startS * (dist(e.touches) / startD)));
      apply(img); e.preventDefault();
    } else if (e.touches.length === 1 && panning && scale > 1){
      const dx = e.touches[0].clientX - px, dy = e.touches[0].clientY - py;
      moved += Math.abs(dx) + Math.abs(dy);
      px = e.touches[0].clientX; py = e.touches[0].clientY;
      tx += dx; ty += dy;
      apply(img); e.preventDefault();
    }
  }, { passive: false });
  document.addEventListener('touchend', () => { panning = false; startD = 0; onImg = false; });
})();
const fdFavBtn = $('fdFav'); if (fdFavBtn) fdFavBtn.addEventListener('click', async () => {
  if (!fdSrc) return;
  if (fdSrc.kind === 'archive'){
    const f = fdSrc.roll.frames[fdSrc.i];
    f.fav = !f.fav;
    await updateRoll(fdSrc.roll); renderArchive();
    $('fdFav').classList.toggle('on', f.fav);
    $('fdFav').textContent = f.fav ? '★ FAVORITED' : '☆ FAVORITE';
    toast(f.fav ? 'favorited · it keeps its star on the archive shelf' : 'favorite removed');
  } else {
    const f = state.frames[fdSrc.i];
    if (!f) return;
    f.fav = !f.fav;
    await queueSaveRoll();
    $('fdFav').classList.toggle('on', f.fav);
    $('fdFav').textContent = f.fav ? '★ FAVORITED' : '☆ FAVORITE';
  }
});
const fdViewBtn = $('fdView'); if (fdViewBtn) fdViewBtn.addEventListener('click', () => {
  /* full frame replaces the detail sheet instead of stacking on it: the detail's own
     history entry is popped first, so the viewer's back returns to where the roll was */
  if (fdSrc && fdSrc.kind === 'archive'){ closeFrameDetail(); openFrame(fdSrc.roll, fdSrc.i); }
});
window.addEventListener('popstate', () => {
  /* the browser already consumed our entry; the sheet closes without popping again */
  if ($('frameModal') && $('frameModal').classList.contains('open')){ fdHist = false; closeFrameDetail(); }
});

/* ---------- INTERFACES (legacy / day / night / retro) ----------
   One application, one core, four interfaces. data-theme carries the day/night/retro
   token sets; "legacy" matches no token block so the pre-upgrade palette from the
   inline styles wins, and the main-screen root swaps to the legacy layout. The
   engine, the viewfinder glass and every print are untouched by any interface. */
const THEME_KEY = 'pocketroll-appearance';
const MIG_KEY = THEME_KEY + '-migrated';
const LEGACY_MARKERS = ['pocketroll-opts-v1', 'pocketroll-owner-key', '__cinema collection__'];
let ifaceManual = false;   // a real Settings tap — the auto-migration must never override it
let ifaceAutoDefault = null; // which interface the boot migration chose, if the user never had one
function applyTheme(t, persist){
  const theme = ['legacy', 'day', 'night', 'retro'].includes(t) ? t : 'day';
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.setAttribute('data-interface', theme);
  const meta = $('metaTheme'); if (meta) meta.content = { legacy: '#D8C9A9', day: '#D8C9A9', night: '#191B1C', retro: '#171613' }[theme];
  document.querySelectorAll('#segTheme .segopt').forEach(b => {
    const on = b.dataset.th === theme;
    b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false');
  });
  setInterfaceRoot(theme);
  if (persist !== false) { try { localStorage.setItem(THEME_KEY, theme); } catch {} }
}
/* exactly one main-screen root is live at a time, and only one camera/shutter path
   is bound: the legacy controller owns its own root and routes through the same
   core capture entry, the V4 root keeps its existing wiring */
function setInterfaceRoot(theme){
  const legacy = theme === 'legacy';
  const lroot = $('ifaceLegacy'), vroot = $('v4col');
  if (lroot){ lroot.hidden = !legacy; lroot.classList.toggle('off', !legacy); }
  if (vroot) vroot.hidden = legacy;
  if (window.LegacyUI){ if (legacy) LegacyUI.activate(); else LegacyUI.deactivate(); }
}
document.querySelectorAll('#segTheme .segopt').forEach(b => {
  b.addEventListener('click', () => { ifaceManual = true; applyTheme(b.dataset.th); });
});
/* migration (§10): a user who already owns production data keeps LEGACY unless they
   choose otherwise; a stranger gets DAY. The signal is durable storage, not a guess:
   any of the markers the production build writes, else an async IndexedDB roll count. */
(function(){
  let stored = null; try { stored = localStorage.getItem(THEME_KEY); } catch {}
  if (stored){ applyTheme(stored, false); return; }
  let auto = 'day';
  for (const k of LEGACY_MARKERS){ try { if (localStorage.getItem(k) != null){ auto = 'legacy'; break; } } catch {} }
  ifaceAutoDefault = auto;
  applyTheme(auto, false);
  try { localStorage.setItem(THEME_KEY, auto); localStorage.setItem(MIG_KEY, '1'); } catch {}
  try {
    /* The storage layer owns the one database connection and the schema. This read waits for
       that connection, counts PRE-EXISTING rolls and NEVER closes the connection (it is
       shared; closing it here would kill every later transaction). Only rolls older than this
       boot count: boot itself loads a fresh roll a moment later, and counting that one would
       make every stranger look like an existing user. No bare indexedDB.open() here — a bare
       open without the upgrade handler would create a store-less v3 shell on a fresh origin
       and break the whole storage layer. */
    const bootT = Date.now();
    window.__bootT = bootT;
    (async () => {
      for (let i = 0; i < 40; i++) {
        await new Promise(r => setTimeout(r, 250));
        if (typeof db !== 'undefined' && db && db.objectStoreNames && db.objectStoreNames.contains('rolls')) {
          try {
            const all = await new Promise((res2, rej2) => {
              const rq = db.transaction('rolls', 'readonly').objectStore('rolls').getAll();
              rq.onsuccess = () => res2(rq.result); rq.onerror = () => rej2(rq.error);
            });
            const prior = all.filter(r => (r.loadedAt || 0) < bootT).length;
            if (prior > 0 && !ifaceManual && ifaceAutoDefault === 'day') applyTheme('legacy', true);
          } catch {}
          return;
        }
      }
    })();
  } catch {}
})();
const QPARAMS = new URLSearchParams(location.search);
if (QPARAMS.get('legacy') === '1') applyTheme('legacy', false);
if (QPARAMS.get('night') === '1') applyTheme('night', false);
if (QPARAMS.get('retro') === '1') applyTheme('retro', false);
function scrollStripToLast(){
  for (const g of twin('stripFrames')){
    const el = g.children[state.frames.length - 1];
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
  }
}
/* Archive exports name their files exactly: a print from one roll must never come
   down wearing the film id currently loaded in the camera. */
function downloadFile(url, name){
  const href = safeImageURL(url);
  if (!href) { toast('this print cannot be downloaded · the record stays on the shelf'); return; }
  const a = document.createElement('a'); a.href = href; a.download = name; a.click();
}
function download(url, n){
  const href = safeImageURL(url);
  if (!href) { toast('this print cannot be downloaded · the record stays on the shelf'); return; }
  const a = document.createElement('a'); a.href = href;
  a.download = `${(state.film?.id || 'frame')}_${String(n).padStart(2, '0')}.jpg`; a.click();
}
/* light leak: 1–2 warm red/orange seeps drawn only at exposure (never in the
   live finder — leaks happen when light sneaks past the door seal between frames) */
/* Exposure-time prints (light leak, date stamp) live in camera/capture.js; the darkroom run
   (back door, develop tank, bell, contact sheet) lives in film/development.js. Both are
   plain scripts in the same global scope, so the UI calls them by name as before. */
/* ---------- darkroom shelf UI ----------
   The data layer is split into storage/database.js (the device store), storage/current-roll.js
   (the roll in the camera), storage/archive.js (developed rolls, scans, whole-roll zip) and
   storage/backup.js (export, validation, plan, restore). app.js keeps the shelf UI only. */
function esc(s){ return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
/* printed dates must not follow the browser locale — the whole app is printed in English, so
   a Chinese browser must still read "29 Nov 2026", not 2026年11月29日. */
const PRINT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function fmtDate(iso){ const d = new Date(iso); return `${d.getDate()} ${PRINT_MONTHS[d.getMonth()]} ${d.getFullYear()}`; }
/* Every picture the shelf shows comes from data — a record on the device or a crafted backup
   file — so its URL is validated against the formats this app writes and placed through a real
   element. An untrusted string never becomes markup, a CSS value, or a link. */
function imgEl(url, alt){
  const src = safeImageURL(url);
  if (!src) return null;
  const img = document.createElement('img'); img.src = src; img.alt = alt || '';
  img.draggable = false; // interface images never drag; the print manages itself by tap
  return img;
}
/* The strip of contact prints at the bottom of a record: prints that cannot be shown are left
   out rather than written as markup, and the record still names itself above them. */
function miniStrip(list, n){
  const box = document.createElement('div'); box.className = 'mini';
  for (const f of list.slice(0, n)) { const im = imgEl(f.t || f.u || f.url, ''); if (im) box.appendChild(im); }
  return box;
}
let archTab = 'rolls', favOnly = false;
let vJOpen = false;
function renderArchive(){
  const a = $('archive'); a.innerHTML = '';
  const t1 = $('tabRolls'), t2 = $('tabFrames'), t3 = $('tabScans'), chip = $('favChip');
  if (t1) t1.classList.toggle('on', archTab === 'rolls');
  if (t2) t2.classList.toggle('on', archTab === 'frames');
  if (t3) t3.classList.toggle('on', archTab === 'scans');
  /* v4.5 §9: the favorites filter only means something where frames are listed — outside
     ALL FRAMES it hides rather than pretending to filter rolls or scans. The scan shelf's
     import act lives with the shelf it feeds. */
  if (chip){ chip.classList.toggle('on', favOnly); chip.style.display = archTab === 'frames' ? '' : 'none'; }
  const sz = $('scanZone'); if (sz) sz.style.display = archTab === 'scans' ? '' : 'none';
  /* A roll still in the camera is shown here too — the archive answers "what do I have",
     and a half-shot roll is something the user owns, not a missing photo. */
  const live = state.rollId && state.frames.length && !state.developed;
  if (live){
    const el = document.createElement('div'); el.className = 'roll-card incamera';
    el.innerHTML = `<div class="meta"><span>IN CAMERA</span>`
      + `<span class="sub">${esc(state.film ? state.film.name : 'a roll')}</span></div>`
      + `<div class="rollmeta">${state.frames.length} FRAMES LATENT · DEVELOP IT TO ARCHIVE</div>`
      + `<button class="darkbtn small ghost incamdev">DEVELOP IT →</button>`;
    el.appendChild(miniStrip(state.frames, 8));
    /* a roll still in the camera is resolved on the deck's left page — unless the answer is
       the tank, which this button opens straight away (§9: an undeveloped roll in the
       archive always carries a clear route to Develop Roll) */
    el.querySelector('.incamdev').onclick = (e) => {
      e.stopPropagation();
      $('galleryModal').classList.remove('open');
      $('developModal').classList.add('open');
    };
    // a roll still in the camera is resolved on the deck's left page, not in the archive
    el.onclick = () => { $('galleryModal').classList.remove('open'); openDeck('roll'); };
    a.appendChild(el);
  }
  // an empty tab says so, but never over the roll that is still in the camera
  const note = t => { if (!live) a.insertAdjacentHTML('beforeend', `<div class="note">${t}</div>`); };
  if (archTab === 'scans') {
    if (!state.scans.length) { note('no lab scans yet — SCAN IN PHOTO runs a photo through the loaded film'); renderStorage(); return; }
    state.scans.forEach((s) => {
      const el = document.createElement('div'); el.className = 'framecell';
      el.innerHTML = `<button class="dlbtn" title="download full scan">↓</button>`
        + `<div class="fmeta">SCAN · ${esc(s.film)}${s.iso ? ' · ISO ' + s.iso : ''} · ${fmtDate(s.date)}</div>`;
      const im = imgEl(s.t || s.u, '');
      if (im) { im.onclick = () => openScan(s); el.insertBefore(im, el.firstChild); }
      el.querySelector('.dlbtn').onclick = (e) => { e.stopPropagation(); downloadFile(s.u, `scan_${s.id}.jpg`); };
      a.appendChild(el);
    });
    renderStorage(); return;
  }
  if (archTab === 'rolls') {
    if (!state.rolls.length) { note('no rolls developed yet — shoot a full roll, then DEVELOP it'); renderStorage(); return; }
    state.rolls.forEach(r => {
      const el = document.createElement('div'); el.className = 'roll-card';
      const favs = r.frames.filter(f => f.fav).length;
      el.innerHTML = `<div class="meta"><span>${esc(r.film)} · ${r.frames.length} frames</span><span class="sub">${esc(r.cam)} · ${fmtDate(r.loadedAt)}</span></div>`
        + `<div class="rollmeta">LOADED ${fmtDate(r.loadedAt)} · DEVELOPED ${fmtDate(r.developedAt)} · STATUS DEVELOPED${r.iso ? ' · ISO ' + r.iso : ''}${r.format && !/135/.test(r.format) ? ' · ' + esc(r.format) : ''}${favs ? ' · ★ ' + favs : ''}${r.notes ? ' · ' + esc(r.notes) : ''}</div>`;
      el.appendChild(miniStrip(r.frames, 8));
      el.onclick = () => openRoll(r);
      /* Taking a roll off the shelf is irreversible, so it lives in the roll's own record
         page behind one deliberate head (ARCHIVE MANAGEMENT), and the button arms on the
         first press and only the second press removes it — the shelf cards stay clean. */
      a.appendChild(el);
    });
  } else {
    const rows = [];
    state.rolls.forEach(r => r.frames.forEach((f, i) => rows.push({ r, f, i })));
    const list = favOnly ? rows.filter(x => x.f.fav) : rows;
    if (!list.length) { note(favOnly ? 'no favorited frames yet — ★ marks a keeper' : 'no frames yet — develop a roll to see its prints'); renderStorage(); return; }
    list.forEach(x => {
      const el = document.createElement('div'); el.className = 'framecell';
      el.innerHTML = `<button class="favbtn${x.f.fav ? ' on' : ''}" title="favorite">★</button>`
        + `<button class="dlbtn" title="download full frame">↓</button>`
        + `<div class="fmeta">${esc(x.r.film)} · FRAME ${x.i + 1} · ${fmtDate(x.r.loadedAt)}${x.f.fav ? ' · ★' : ''}</div>`;
      const im = imgEl(x.f.t || x.f.u, '');
      if (im) { im.onclick = () => openFrameDetail({ kind: 'archive', roll: x.r, i: x.i }); el.insertBefore(im, el.firstChild); }
      el.querySelector('.favbtn').onclick = async (e) => { e.stopPropagation(); x.f.fav = !x.f.fav; await updateRoll(x.r); renderArchive(); };
      el.querySelector('.dlbtn').onclick = (e) => { e.stopPropagation(); downloadFile(x.f.u, `roll_${x.r.id}_frame_${x.i + 1}.jpg`); };
      a.appendChild(el);
    });
  }
  renderStorage();
}
function openScan(s){
  $('rollTitle').textContent = `SCAN · ${s.film}`;
  $('rollMeta').innerHTML = `<div class="mrow"><span>SOURCE</span><span>imported print run through the film</span></div>`
    + `<div class="mrow"><span>FILM</span><span>${esc(s.film)}${s.iso ? ' · ISO ' + s.iso : ''}</span></div>`
    + `<div class="mrow"><span>BODY</span><span>${esc(s.cam)}</span></div>`
    + `<div class="mrow"><span>PROCESSED</span><span>${fmtDate(s.date)}</span></div>`
    + `<div class="mrow"><span>ROLL COUNT</span><span>not consumed — a scan is a lab print</span></div>`;
  const n = $('rollNotes'); if (n) { n.value = ''; }
  /* a scan is a lab print, not a roll: no notebook of its own, and the notebook of the
     roll last read must not linger on a scan page */
  viewerRoll = null;
  const jb = $('journalRollCtl'); if (jb) jb.style.display = 'none';
  const mb = $('metaBtn'); if (mb) mb.style.display = 'none';
  const pb = $('pdfBtn'); if (pb) pb.style.display = 'none';
  const z = $('zipBtn'); if (z) z.style.display = 'none';
  const grid = $('rollGrid'); grid.innerHTML = '';
  const img = imgEl(s.u, '');
  if (!img) { $('rollViewer').classList.remove('open'); toast('this scan has no image the app can show · the record stays on the shelf'); return; }
  img.title = 'tap to download full-res scan';
  img.onclick = () => downloadFile(s.u, `scan_${s.id}.jpg`);
  grid.appendChild(img);
  $('rollViewer').classList.add('open');
}
/* Usage statistics — counted from the records this device already keeps: the
   developed rolls in the archive plus the roll still in the camera (its live
   frames), and the lab scans. Nothing is tracked; the numbers are the archive's
   own and stay on this device (license checks are the app's only network
   calls — see the manual's WHAT LEAVES YOUR DEVICE). A frame whose record never
   settled still counts as an exposure — the count stays honest about what it
   knows, and the body/film tallies only name what was actually recorded. */
function usageStats(){
  const byBody = {}, byFilm = {};
  let exposures = 0, favorites = 0, recorded = 0;
  const rollList = state.rolls || [];
  const count = (frames) => {
    for (const f of frames || []){
      exposures++;
      if (f.fav) favorites++;
      const m = f.meta;
      if (m && m.camId){ byBody[m.camId] = (byBody[m.camId] || 0) + 1; recorded++; }
      if (m && m.filmId) byFilm[m.filmId] = (byFilm[m.filmId] || 0) + 1;
    }
  };
  for (const r of rollList) count(r.frames);
  /* The roll still in the camera counts from the live array — and only while it is
     undeveloped: once it meets the developer its frames live in the archive record,
     and the strip keeps showing them. Counting both would double the shelf. */
  if (!state.developed) count(state.frames);
  const top = (map) => {
    let best = null;
    for (const id in map) if (best === null || map[id] > map[best]) best = id;
    return best ? { id: best, count: map[best] } : null;
  };
  return {
    rolls: rollList.length, exposures, favorites, recorded,
    scans: (state.scans || []).length,
    topBody: top(byBody), topFilm: top(byFilm),
  };
}

/* The gallery says what the device has actually shot, in the archive's own words.
   Hidden entirely when there is nothing to count — an empty shelf says nothing. */
function renderUsage(){
  const el = $('usageNote'); if (!el) return;
  const u = usageStats();
  if (!u.exposures){ el.style.display = 'none'; el.textContent = ''; return; }
  const bodyName = (id) => { const c = (state.cameras || []).find(x => x.id === id); return c ? `${c.brand} ${c.model}` : id; };
  const filmName = (id) => { const f = (state.films || []).find(x => x.id === id); return f ? f.name : id; };
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  let txt = `ON THIS DEVICE — ${plural(u.exposures, 'exposure')} · ${plural(u.rolls, 'roll')} developed`;
  if (u.topBody) txt += ` · most-shot body: ${bodyName(u.topBody.id)} (${u.topBody.count})`;
  if (u.topFilm) txt += ` · most-used film: ${filmName(u.topFilm.id)} (${u.topFilm.count})`;
  if (u.favorites) txt += ` · ${plural(u.favorites, 'favorite')}`;
  if (u.scans) txt += ` · ${plural(u.scans, 'lab scan')}`;
  txt += ' — counted from the archive this device keeps; nothing is tracked, the archive stays here';
  el.style.display = '';
  el.textContent = txt;
}

async function renderStorage(){
  renderUsage();
  const el = $('storageNote'); if (!el) return;
  const frames = state.rolls.reduce((n, r) => n + (r.frames?.length || 0), 0);
  const counts = `${state.rolls.length} rolls · ${frames} frames · ${state.scans.length} scans`;
  let txt = `${counts} kept · survives refresh and offline`;
  const est = await storageEstimate(); // null when the browser cannot answer; we do not guess
  if (est) {
    const mb = v => Math.round((v || 0) / 1048576);
    const left = Math.max(0, (est.quota || 0) - (est.usage || 0));
    txt = `${counts} · ~${mb(est.usage)} MB used · ~${mb(left)} MB free of ~${mb(est.quota)} MB · survives refresh and offline`;
    /* Warned before the device runs out, not after: a roll that cannot be written says so
       in its own words at the shutter, and the shelf says it here first. Originals are never
       deleted to make room — that decision belongs to the user, with a backup file in hand. */
    if (est.quota && est.usage / est.quota > 0.85) txt += ' · device storage is getting full — export a backup from GALLERY, then prune rolls you no longer need';
  }
  if (navigator.storage && navigator.storage.persist && state.persisted) txt += ' · storage marked persistent';
  if (!db) txt += ' · device storage unavailable — export a backup to keep anything';
  el.textContent = txt;
}
/* Whole-roll zip export and the backup file are storage concerns — they live in
   storage/archive.js and storage/backup.js; this file only wires the buttons. */
function rollMetaBlock(r){
  return `<div class="mrow"><span>CAMERA</span><span>${esc(r.cam)}</span></div>`
    + (r.format && !/135/.test(r.format) ? `<div class="mrow"><span>NEGATIVE</span><span>${esc(r.format)}</span></div>` : '')
    + `<div class="mrow"><span>FILM</span><span>${esc(r.film)}${r.iso ? ' · ISO ' + r.iso : ''}</span></div>`
    + `<div class="mrow"><span>FRAMES</span><span>${r.frames.length}</span></div>`
    + `<div class="mrow"><span>DATE LOADED</span><span>${fmtDate(r.loadedAt)}</span></div>`
    + `<div class="mrow"><span>DATE DEVELOPED</span><span>${fmtDate(r.developedAt)}</span></div>`
    + `<div class="mrow"><span>STATUS</span><span>${r.status.toUpperCase()}</span></div>`;
}
/* What the shutter wrote down at this frame's instant: the body, the stock, the ISO in use,
   the timestamp, where the exposure dial stood, whether the flash fired, and how focus was
   set. A frame keeps its own record forever — later changes of body or film never rewrite a
   frame that already happened. Any distance here is a setting this app was dialled into,
   never a measurement; a simulated rangefinder says so. */
function frameMetaRows(m){
  if (!m || typeof m !== 'object') return '';
  const ev = Number.isFinite(m.ev) && m.ev ? fmtEV(Math.round(m.ev * 3)) : null;
  return `<div class="mrow"><span>EXPOSURE COMP</span><span>${ev ? ev + ' EV' : 'NONE · meter reading'}</span></div>`
    + `<div class="mrow"><span>FLASH</span><span>${m.flash === 'on' ? 'FIRED' : 'OFF'}</span></div>`
    + `<div class="mrow"><span>FOCUS</span><span>${esc(m.focus || 'unspecified')}${m.focusDist ? ' · ' + esc(m.focusDist) : ''}${m.sim ? ' · SIMULATED' : ''}</span></div>`
    + `<div class="mrow"><span>EXPOSED</span><span>${fmtDate(m.ts)}${m.iso ? ' · ISO ' + m.iso : ''}</span></div>`;
}
function openRoll(r){
  $('rollTitle').textContent = `${r.film} · ${r.frames.length} frames`;
  $('rollMeta').innerHTML = rollMetaBlock(r);
  viewerRoll = r;
  const jb = $('journalRollCtl');
  if (jb){ jb.style.display = vJOpen ? '' : 'none'; fillJournalFields(JFIELDS_VIEW, journalFor(r.id)); }
  const jt = $('jRollToggle');
  if (jt){ jt.textContent = vJOpen ? 'CLOSE THE JOURNAL' : 'OPEN THE JOURNAL'; jt.setAttribute('aria-expanded', String(vJOpen)); }
  /* §9/§10: the destructive act lives in the record's own management head, two presses by
     design — arm, then confirm — and the shelf card it came from stays clean */
  const vd = $('vDelBtn');
  if (vd){
    vd.style.display = '';
    vd.classList.remove('armed');
    vd.textContent = 'DELETE THIS ROLL FROM THE ARCHIVE';
    let armed = 0;
    vd.onclick = async () => {
      if (!armed){
        vd.classList.add('armed'); vd.textContent = 'CONFIRM — ITS PRINTS GO WITH IT';
        armed = setTimeout(() => { armed = 0; vd.classList.remove('armed'); vd.textContent = 'DELETE THIS ROLL FROM THE ARCHIVE'; }, 6000);
        return;
      }
      clearTimeout(armed); armed = 0;
      const gone = r.frames.length;
      if (await deleteArchivedRoll(r)){
        closeSheetById('rollViewer');
        renderArchive();
        toast(`${r.film} removed from the shelf · ${gone} prints gone · a backup file keeps anything you exported`);
      }
    };
  }
  const n = $('rollNotes');
  if (n) {
    n.value = r.notes || '';
    n.placeholder = 'roll notes — e.g. "Autumn weekend"';
    n.onchange = async () => { r.notes = n.value.trim(); await updateRoll(r); renderArchive(); toast('roll notes saved with the archive'); };
  }
  const z = $('zipBtn');
  if (z) { z.style.display = ''; z.onclick = async () => { downloadBytes(await rollZip(r), `roll_${r.id}.zip`); toast('roll exported as zip'); }; }
  const mb = $('metaBtn');
  if (mb){ mb.style.display = ''; mb.onclick = () => { downloadBytes(metadataBytes(rollMetadata(r)), `roll_${r.id}_metadata.json`); toast('roll metadata exported · every frame\'s record as JSON'); }; }
  const pb = $('pdfBtn');
  if (pb){ pb.style.display = ''; pb.onclick = async () => {
    /* the book is the one export that can fail halfway (a frame whose bytes never
       arrived, a blob the OS took back): pdfFor answers with the bytes plus their
       manifest — embedded / intended / missing — and a book that bound fewer photos
       than the roll carries is refused here, by the count. Of the two things the
       contract allows (refuse, or confirm a partial export) refusing is the simpler
       robust one: a confirmed partial book is still a book that misstates the roll,
       and the roll itself is untouched either way. No silent download, ever — and a
       big book reports its progress while it binds. */
    const total = (r.frames || []).length;
    toast(total > 8 ? `binding the photo book… 0/${total}` : 'binding the photo book…');
    try {
      const res = await pdfFor(r, (done, tot) => {
        if (done % 4 === 0 || done === tot) toast(`binding the photo book… ${done}/${tot}`);
      });
      const bytes = res.bytes || res; // the manifest rides on the bytes themselves
      if (!bytes || bytes.length < 512) throw new Error('photo book came back empty');
      if (res.missing && res.missing.length){
        const who = res.missing.map(i => i + 1).join(', ');
        toast(`photo book refused · ${res.missing.length} of ${res.intended} frames have no image to print (frame ${who}) · the roll is untouched · retry once those frames are back`);
        return;
      }
      downloadBytes(bytes, `roll_${r.id}.pdf`);
      toast('photo book exported · cover + every frame');
    } catch (err) {
      console.error('photo book export failed', err);
      toast('photo book failed · the roll is untouched · tap PHOTO BOOK to retry');
    }
  }; }
  const grid = $('rollGrid'); grid.innerHTML = '';
  r.frames.forEach((f, i) => {
    const img = imgEl(f.t || f.u, '');
    if (!img) return;
    img.title = `frame ${i + 1} · tap to download full-res print`;
    img.onclick = () => downloadFile(f.u, `roll_${r.id}_${i + 1}.jpg`);
    grid.appendChild(img);
  });
  $('rollViewer').classList.add('open');
}
/* The catalog facts behind a frame's record: the lens and year of the body the
   exposure names, the process the stock it ran through is developed by. Facts
   from the material library only — a frame never carries what the library does
   not say. */
function frameCatalogRows(m){
  if (!m || typeof m !== 'object') return '';
  const cam = (state.cameras || []).find(c => c.id === m.camId);
  const film = (state.films || []).find(x => x.id === m.filmId);
  const lens = cam && cam.lens ? `${cam.lens.focal_mm}mm ${cam.lens.aperture}` : null;
  return (lens ? `<div class="mrow"><span>LENS</span><span>${esc(lens)}${cam.year ? ' · ' + cam.year : ''}</span></div>` : '')
    + (film && film.process ? `<div class="mrow"><span>PROCESS</span><span>${esc(film.process)}</span></div>` : '');
}
function openFrame(r, i){
  $('rollTitle').textContent = `FRAME ${i + 1} · ${r.film}`;
  $('rollMeta').innerHTML = rollMetaBlock(r)
    + `<div class="mrow"><span>THIS FRAME</span><span>${esc(r.cam)} · frame ${i + 1} of ${r.frames.length}</span></div>`
    + frameMetaRows(r.frames[i] && r.frames[i].meta)
    + frameCatalogRows(r.frames[i] && r.frames[i].meta);
  viewerRoll = r;
  const jb = $('journalRollCtl');
  if (jb){ jb.style.display = vJOpen ? '' : 'none'; fillJournalFields(JFIELDS_VIEW, journalFor(r.id)); }
  const jt0 = $('jRollToggle');
  if (jt0){ jt0.textContent = vJOpen ? 'CLOSE THE JOURNAL' : 'OPEN THE JOURNAL'; jt0.setAttribute('aria-expanded', String(vJOpen)); }
  /* deleting a roll is a per-record act, not a per-frame one: the single-frame view hides it */
  const vd0 = $('vDelBtn'); if (vd0) vd0.style.display = 'none';
  const n = $('rollNotes'); if (n) { n.value = r.notes || ''; n.onchange = async () => { r.notes = n.value.trim(); await updateRoll(r); renderArchive(); }; }
  const mb = $('metaBtn');
  if (mb){ mb.style.display = ''; mb.onclick = () => { downloadBytes(metadataBytes(frameSidecar(r, i)), `roll_${r.id}_frame_${i + 1}_metadata.json`); toast('frame metadata exported · the sidecar for this print'); }; }
  const pb = $('pdfBtn'); if (pb) pb.style.display = 'none';
  const z = $('zipBtn'); if (z) z.style.display = 'none';
  const grid = $('rollGrid'); grid.innerHTML = '';
  const img = imgEl(r.frames[i].u, '');
  if (!img) { $('rollViewer').classList.remove('open'); toast('this frame has no image the app can show · the record stays on the shelf'); return; }
  img.title = 'tap to download full-res print';
  img.onclick = () => downloadFile(r.frames[i].u, `roll_${r.id}_${i + 1}.jpg`);
  grid.appendChild(img);
  $('rollViewer').classList.add('open');
}

/* Loading gear: film/roll-manager.js owns applying stock and threading a new roll (with the
   lifecycle gate), camera/camera-manager.js owns swapping bodies and the sensor. */

/* ---------- modals ---------- */
/* ---------- web entitlement ----------
   The released free web demo keeps the classic five stocks and five bodies; Pro content is
   shown but locked, and the same library unlocks IN THIS app with a purchased licence code:
   a one-time US$4.99 Payhip license key, verified online and kept working offline. Profiles
   keep their tier, so the business model is untouched — adding content = adding a profile+tier.
   One gate for both shelves: a profile is a profile. 'all' opens every finished stock and
   body in the browser so each one's colour science and operation can be tried and
   calibrated — set it back when that calibration work is done. */
let WEB_LICENSE = 'free'; // 'free' = production gate · 'all' = every finished profile loadable
let licenseOk = false; // a verified Payhip code unlocks this browser; cached across visits, re-checked online
/* Entitlement is four states, not two: a free profile is free to everyone; a Pro profile is
   open only to a verified grant; an EXPANSION tier is a separate future purchase and is never
   part of the Pro promise; a coming-soon profile is promised by nobody. (catalogCounts keeps
   expansion out of the "finished" totals the store copy prints; this keeps entitlement in
   agreement with it.) */
function entitled(item){ return WEB_LICENSE === 'all' || item.tier === 'free' || (licenseOk && item.tier === 'pro'); }
function cameraState(c){ return entitled(c) ? 'avail' : 'lock'; }
function proHint(){
  toast('PRO · one-time US$4.99 — buy once on Payhip, then enter your code in ⚙ Settings');
}
/* Licence UI helpers. The status line is the only place the credential state is narrated:
   expiry date when unlocked, the honest reason when it is not. */
function setProStatus(msg){ const el = $('proStatus'); if (el) el.textContent = msg; }
function credDate(ms){ try { return new Date(ms).toISOString().slice(0, 10); } catch { return '—'; } }
/* The online re-check behind an offline grant: refunds and device transfers surface here.
   Only the server's OWN verdict about the purchase may revoke a standing grant —
   LICENSE_REVOKE below. Offline, rate-limited, server-error, server-config and unknown are
   blips about our chain or about nothing; locking a legitimate buyer out because the store
   hiccuped is the failure this function exists to prevent. */
const LICENSE_REVOKE = new Set(['refunded', 'wrong-product', 'device-limit']);
/* Every grant, renewal or revocation bumps this generation. A response computed under an older
   generation is dropped on arrival: two rechecks in flight (boot + visibility) or a recheck
   overlapping a fresh CHECK CODE must never let a stale verdict overwrite newer license state. */
let licenseGen = 0;
/* A credential the server hands back is not trusted on arrival: it passes the same local
   signature + product + expiry check as a stored one, and names this installation. */
async function acceptServerCredential(r){
  const v = await verifyCredential(r.credential);
  if (!v.ok) return false;
  if (v.payload.d && v.payload.d !== licenseDeviceId()) return false;
  return true;
}
function revokeMessage(reason){
  return reason === 'refunded' ? 'this code was refunded · the camera is back to the free films'
    : reason === 'device-limit' ? 'this code is activated on another device · email your receipt to pocketroll35@gmail.com to transfer it'
    : 'that code is no longer recognised · enter the one on your receipt';
}
async function licenseRecheck(key){
  const gen = licenseGen;
  const r = await licenseStatus(key);
  if (gen !== licenseGen) return; // a newer grant or check happened while we were out — drop this verdict
  if (r.ok) {
    if (!await acceptServerCredential(r)) return; // refuse a credential this browser cannot verify
    licenseGen++;
    storeCredential(r); // sliding renewal: the credential in hand never goes stale while online
    setProStatus('unlocked · valid until ' + credDate(r.expUntil) + ' · re-checked when online');
    return;
  }
  if (!LICENSE_REVOKE.has(r.reason)) {
    if (licenseOk) setProStatus('unlocked · we could not confirm with the store right now · your grant stands until it can');
    return; // the grant stands; nothing about the purchase was decided
  }
  licenseGen++;
  licenseOk = false; clearCredential(); buildLists(); // photos, rolls and archives are never touched by a licence loss
  setProStatus(revokeMessage(r.reason));
}
/* An expired credential stops granting Pro, but the purchase CODE is kept and renews itself the
   moment we are online — the buyer never has to hunt for the receipt email again. Only a
   definitive server verdict clears the stored code; a blip leaves it pending. */
async function renewStored(key){
  const gen = licenseGen;
  const r = await licenseStatus(key);
  if (gen !== licenseGen) return;
  if (r.ok) {
    if (!await acceptServerCredential(r)) return;
    licenseGen++;
    licenseOk = true;
    storeCredential(r);
    buildLists();
    setProStatus('unlocked · renewed automatically · valid until ' + credDate(r.expUntil) + ' · re-checked when online');
    return;
  }
  if (LICENSE_REVOKE.has(r.reason)) { licenseGen++; clearCredential(); setProStatus(revokeMessage(r.reason)); }
}
/* Online, visible-on-screen and a six-hour timer feed one throttled entry point. The server
   already caps Payhip calls at one per day per key; this caps client chatter on top. */
let lastRecheckAt = 0;
async function recheckNow(force){
  const cred = storedCredential();
  if (!cred || !cred.key) return;
  const now = Date.now();
  if (!force && now - lastRecheckAt < 5 * 60 * 1000) return;
  lastRecheckAt = now;
  const v = await verifyCredential(cred.cred);
  if (v.ok) licenseRecheck(cred.key); else renewStored(cred.key);
}
window.addEventListener('online', () => { recheckNow(true); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') recheckNow(false); });
setInterval(() => recheckNow(false), 6 * 3600 * 1000);
/* The local half of the licence decision, awaited BEFORE the first shelf is drawn and before
   any gear decision (boot stock, in-camera roll restore). Only the signature check runs here —
   milliseconds, no network — so a verified buyer's shelves and rolls all see the grant from
   the first frame; without the await, boot would demote their Pro roll to "waiting" on every
   reload because licenseOk resolved one microtask too late. The online re-check and the
   legacy-key migration stay in the background: offline is never a revocation. */
async function verifyStoredLicense(){
  const cred = storedCredential();
  if (cred) {
    const v = await verifyCredential(cred.cred);
    if (v.ok && (!v.payload.d || v.payload.d === licenseDeviceId())) {
      licenseOk = true;
      setProStatus('unlocked · valid until ' + credDate(v.payload.exp) + ' · re-checked when online');
      if (cred.key) licenseRecheck(cred.key); // background: a refund surfaces at the next online check
    } else if (v.ok) {
      // signature good, but bound to a different installation id: not this browser's grant
      setProStatus('this license is bound to another installation · email your receipt to pocketroll35@gmail.com to move it');
      if (cred.key) licenseRecheck(cred.key); // the definitive device verdict, if real, arrives there
    } else if (v.reason === 'expired') {
      // the grace window closed: Pro stops, the CODE stays and renews itself online
      setProStatus('your Pro pass expired · we renew it automatically once you are online');
      if (cred.key) renewStored(cred.key);
    } else {
      clearCredential(); // tampered or unreadable: not a legitimate purchase, forget it
      setProStatus('the saved license could not be verified · enter the code from your receipt');
    }
  } else {
    migrateLegacyLicense().then(r => {
      if (r.migrated) {
        licenseOk = true; buildLists();
        setProStatus('unlocked · valid until ' + credDate(r.expUntil) + ' · re-checked when online');
      } else if (r.cleared) {
        setProStatus('that saved code is no longer recognised · enter the one on your receipt');
      }
      // pending (offline) or skipped: nothing granted, nothing deleted — the hint survives
    });
  }
}
/* The shelves are the catalogue: every number the store copy prints is counted from the
   profiles themselves, so adding a stock or a body can never leave a stale figure behind.
   Coming-soon profiles are not promised — Pro unlocks what is finished today. */
function catalogCounts(){
  const fin = (state.films || []).filter(f => f.status !== 'coming');
  const cams = (state.cameras || []).filter(c => c.status !== 'coming');
  return {
    films: fin.length,
    filmsFree: fin.filter(f => f.tier === 'free').length,
    filmsPro: fin.filter(f => f.tier === 'pro').length,
    filmsExpansion: fin.filter(f => f.tier === 'expansion').length,
    cams: cams.length,
    camsFree: cams.filter(c => c.tier === 'free').length,
    camsPro: cams.filter(c => c.tier === 'pro').length,
  };
}
/* Every count this app prints about its own library comes from the profiles themselves —
   the settings fact line and the manual's PRO section share one source, so shelves, store
   copy and booklet can never disagree about what is in the box. */
function fillCatalogFacts(){
  const n = catalogCounts();
  const pf = $('proFacts');
  if (pf) pf.textContent = `the free set: ${n.filmsFree} films + ${n.camsFree} bodies · Pro adds ${n.filmsPro} finished film profiles and ${n.camsPro} camera bodies · one-time US$4.99 · no subscription · Expansion Packs sold separately`;
  const mf = $('mkFreeSet'); if (mf) mf.textContent = `${n.filmsFree} free film profiles and ${n.camsFree} free camera bodies`;
  const mp = $('mkProFilms'); if (mp) mp.textContent = String(n.filmsPro);
  const mc = $('mkProCams'); if (mc) mc.textContent = String(n.camsPro);
}
/* The owner key: a personal unlock for the owner's own test instances (the GitHub line is
   one). The URL param `key` is checked against a SHA-256 hash, so the secret itself never
   ships in served code — a visitor without it keeps the released free tier. A match opens
   every finished profile in THIS browser and is remembered across visits; it is the owner's
   working unlock, not a store path — the product still unlocks with a Payhip licence code.
   THE PRODUCTION WEB HAS NO OWNER OVERRIDE: TEST_BUILD is false there, so this returns
   false for every input — URL param, cached key, anything. The released app answers only
   to a server-verified license credential. */
const OWNER_KEY_HASH = '0b1a73e81b373b4606fdefef1568a80fc3ef7ef4aa2632ca0799cb34002d8184';
async function ownerKeyOk(){
  if (!TEST_BUILD) return false; // the released web: nothing in the URL or storage opens this
  const cand = Q.get('key') || localStorage.getItem('pocketroll-owner-key');
  if (!cand) return false;
  try {
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(cand));
    const hex = [...new Uint8Array(d)].map(v => v.toString(16).padStart(2, '0')).join('');
    if (hex !== OWNER_KEY_HASH) return false;
    if (Q.get('key')) localStorage.setItem('pocketroll-owner-key', cand);
    return true;
  } catch { return false; } // no crypto.subtle (insecure context) → stay gated, never guess
}

/* ---------- shelf availability semantics ----------
   Three states, never mixed: AVAILABLE (usable right now) / LOCKED (finished, needs
   the Pro code — lock icon on the right, PRO tag next to the name only) / COMING SOON
   (still in development, not loadable). */
function filmCat(f){
  // Two libraries, one shelf: CLASSIC stocks group by lab category (their real-world identity);
  // Cinema Collection profiles are original simulations inspired by a film's visual language,
  // so they sit in their own tab and are never mixed into Kodak/Fuji/Ilford groups.
  if (f.collection === 'cinema') return 'collection';
  if (f.type === 'bw') return 'bw';
  if (f.type === 'motion_negative' || f.brand === 'Cinestill') return 'cinema';
  return 'color';
}
function filmState(f){
  if (f.status === 'coming') return 'soon';
  return entitled(f) ? 'avail' : 'lock';
}
/* cinema_original has no lab process — it is an original simulation, not a developed stock —
   so its tag names the collection; the shelf never prints a lab it does not have. */
const TYPE_TAG = { bw: 'b&w', slide: 'slide', motion_negative: 'cinema neg', color_negative: 'color neg', cinema_original: 'cinema collection' };
const canInk = (hex) => { const c = hexToRgb(hex); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b > 0.45 ? '#241f16' : '#efe6d2'; };
/* The label is printed INSIDE the band: font size is derived from the band width and
   textLength forces the exact run width, so long names wrap onto two lines like a real
   can instead of being clipped at the edge. Both boxes are measured inside the fixed
   32-unit band of the 48×72 print — a long name takes smaller type, never a wider can. */
const CAN_TEXT_BOX = 28;
const CAN_ISO_BOX = 22;
const monoFit = (t, box, maxFs, minFs) => {
  const n = Math.max(1, String(t).length);
  const fs = Math.max(minFs, Math.min(maxFs, box / (0.62 * n)));
  return { fs, w: Math.min(box, Math.round(n * 0.62 * fs)) };
};
/* long names wrap onto a readable syllable boundary (KENT|MERE, CINE|STILL,
   COLOR|PLUS, EKTA|CHROME) instead of being clipped at the band edge */
const CAN_BREAKS = ['CHROME', 'PLUS', 'STILL', 'MERE'];
const canLines = (label) => {
  const s = String(label || '35').toUpperCase().slice(0, 12);
  if (s.length <= 7) return [s];
  for (const part of CAN_BREAKS) {
    const i = s.indexOf(part);
    if (i > 0 && i <= 5) return [s.slice(0, i), s.slice(i)];
  }
  const cut = Math.ceil(s.length / 2);
  return [s.slice(0, cut), s.slice(cut)];
};
/* 35mm canister printed from the stock's own can colours — a collectible mark, not a photo
   of the film; the actual look is shown by the engine preview below.
   The geometry below is FIXED for every stock (one 48×72 print, cap/body/band/foot at the same
   coordinates), because a shelf of collectibles only reads as a row when every can is the same
   size: a longer film name shrinks its own type, never the can, and every ISO number sits on
   the same baseline. Brand colours and lettering stay per-stock. */
const CAN_GEO = {
  capY: 4, capH: 7,          // cap: 4→11
  bodyY: 11, bodyH: 52,      // body: 11→63, container 72 → identical bottom gap on every can
  bandY: 20, bandH: 26,      // label band: 20→46, centred at 33 whether the name is 1 or 2 lines
  label1: 34.2, labelTop: 29.6, labelLow: 36.2, // fixed baselines for both cases
  isoY: 56.5,                // every ISO number on the same baseline
  footY: 61, footH: 2,       // the dark end of the can, inside the body
};
function canSvg(f){
  const c = f.can || { body: '#2b2723', band: '#d8c9a9', label: '35' };
  const g = CAN_GEO;
  const lines = canLines(c.label);
  const ink = canInk(c.band);
  const two = lines.length > 1;
  let y = two ? g.labelTop : g.label1;
  const labelRuns = lines.map(l => {
    const fit = monoFit(l, CAN_TEXT_BOX, two ? 8.4 : 9.2, 5.4);
    const run = `<text x="24" y="${y.toFixed(1)}" text-anchor="middle" fill="${ink}" textLength="${fit.w}" lengthAdjust="spacingAndGlyphs"`
      + ` style="font-family:'PC Mono',ui-monospace,monospace;font-size:${fit.fs.toFixed(2)}px;font-weight:700">${esc(l)}</text>`;
    y += g.labelLow - g.labelTop;
    return run;
  }).join('');
  const isoFit = monoFit(String(f.iso || ''), CAN_ISO_BOX, 7.4, 4.6);
  return `<svg class="cansvg" viewBox="0 0 48 72" width="48" height="72" aria-hidden="1">`
    + `<rect x="8" y="${g.capY}" width="32" height="${g.capH}" rx="3" fill="${c.body}" opacity=".72"/>`
    + `<rect x="8" y="${g.bodyY}" width="32" height="${g.bodyH}" rx="3.5" fill="${c.body}"/>`
    + `<rect x="8" y="${g.bandY}" width="32" height="${g.bandH}" fill="${c.band}"/>`
    + labelRuns
    + `<text x="24" y="${g.isoY}" text-anchor="middle" fill="${canInk(c.body)}" opacity=".85" textLength="${isoFit.w}" lengthAdjust="spacingAndGlyphs"`
    + ` style="font-family:'PC Mono',ui-monospace,monospace;font-size:${isoFit.fs.toFixed(2)}px;font-weight:700">${esc(String(f.iso || ''))}</text>`
    + `<rect x="12" y="${g.footY}" width="24" height="${g.footH}" rx="1" fill="${c.band}" opacity=".5"/></svg>`;
}
/* the same canister at 18px for the nameplate chip: no text at that size (it would be
   unreadable), so the colour band is the identity; a hairline rim keeps dark cans legible
   on the dark plate */
function canMark(f){
  const c = f.can || { body: '#2b2723', band: '#d8c9a9', label: '35' };
  return `<svg viewBox="0 0 30 36" width="18" height="22" aria-hidden="1">`
    + `<rect x="5" y="2.5" width="20" height="5" rx="2" fill="${c.body}" opacity=".72"/>`
    + `<rect x="5" y="7" width="20" height="23" rx="2.5" fill="${c.body}"/>`
    + `<rect x="5" y="12" width="20" height="13" fill="${c.band}"/>`
    + `<rect x="9" y="30" width="12" height="1.6" rx="1" fill="${c.band}" opacity=".5"/>`
    + `<rect x="5" y="2.5" width="20" height="30" rx="2.5" fill="none" stroke="rgba(233,223,205,.22)" stroke-width="1"/></svg>`;
}
/* One badge component for both shelves, so a camera card and a film card say the same words
   in the same shape. A card states its relation to the camera in exactly one place, and the
   words never contradict each other:
   Selected (in the camera now) · Available (selectable now) · Unlocked (a Pro stock this
   build opened) · Locked · Pro (finished, needs Pro) · Coming Soon (still being made).
   Round 49 (typography): a status label is read, not stamped — Sentence case, medium weight,
   quiet tracking; ALL CAPS stays for the technical identity line above it.
   A LOCKED · PRO badge already names the tier, so a locked card never also carries the PRO
   tag — two marks saying one thing is exactly the confusion the user ruled out. */
function stateChip(st){
  if (st === 'sel') return '<span class="stchip sel">Selected</span>';
  if (st === 'unlock') return '<span class="stchip unlock">&#9679; Unlocked</span>';
  if (st === 'lock') return '<span class="stchip lock">&#128274; Locked · Pro</span>';
  if (st === 'soon') return '<span class="stchip soon">Coming Soon</span>';
  return '<span class="stchip avail">Available</span>';
}
/* The badge comes from the live camera, not from the profile alone: whatever is loaded says
   Selected, and an opened Pro stock says Unlocked instead of pretending it is free stock. */
function shelfState(kind, item){
  const active = kind === 'cam' ? (state.cam?.id === item.id) : (state.film?.id === item.id);
  if (active) return 'sel';
  const base = kind === 'cam' ? cameraState(item) : filmState(item);
  return base === 'avail' && item.tier !== 'free' ? 'unlock' : base;
}
/* The body glyph: every card in the bag is drawn on the same 44×44 plate, so the bag reads
   as a collection of equipment rather than a table of numbers. The silhouette is derived from
   the profile only — lens radius from the stated focal length, a rangefinder window for a
   rangefinder, a prism hump for an SLR, a film back for a gate body, a flash housing only
   where the body really has one. Nothing is invented for a body that does not state it. */
function camSvg(c){
  const focal = c.lens?.focal_mm || 35;
  const r = Math.max(7.5, Math.min(11.5, focal / 4.4));
  const med = !!c.gate;
  const by = med ? 8 : 11, bh = med ? 24 : 19;
  const cy = by + bh / 2;
  const prism = c.focus_mode === 'slr' ? `<rect x="16" y="${by - 5}" width="12" height="6" rx="1.5"/>` : '';
  const win = c.focus_mode === 'rangefinder' ? `<rect x="5" y="${by + 2}" width="7" height="4.5" rx="1"/>` : '';
  const flash = c.hud?.flash === 'on' ? `<rect x="30" y="${by - 4}" width="7" height="5" rx="1"/>` : '';
  const back = med ? `<rect x="31" y="${by + 7}" width="8" height="10" rx="1.5"/>` : '';
  const tag = med ? `<text x="22" y="40" font-family="IBM Plex Mono, ui-monospace, monospace" font-size="6" letter-spacing="1.2" fill="#9c917f" text-anchor="middle">${esc(c.gate.film)}</text>` : '';
  return `<svg viewBox="0 0 44 44" width="44" height="44" fill="none" stroke="#cfc5b4" stroke-width="1.2" aria-hidden="1">`
    + `<rect x="4" y="${by}" width="36" height="${bh}" rx="3"/>${prism}${win}${flash}${back}`
    + `<circle cx="22" cy="${cy}" r="${r}"/><circle cx="22" cy="${cy}" r="${Math.max(3, r - 4.5)}" stroke-opacity=".55"/>`
    + `<rect x="6" y="${by + bh - 3}" width="6" height="2.5" rx="1" stroke-opacity=".5"/>${tag}</svg>`;
}
/* What a stock actually does to a scene, in three swatches the engine itself rendered on a
   neutral card: shadow, midtone, highlight. It is the stock's identity, not a brand colour
   picked by hand — and the same parameters the preview meters show. Cached per stock. */
const LOOK_CACHE = {};
function lookSwatches(f){
  if (LOOK_CACHE[f.id]) return LOOK_CACHE[f.id];
  const cv = document.createElement('canvas'); cv.width = 39; cv.height = 8;
  const ctx = cv.getContext('2d');
  ['#3a3a3a', '#8a8a8a', '#e2cfa8'].forEach((hex, i) => { ctx.fillStyle = hex; ctx.fillRect(i * 13, 0, 13, 8); });
  try {
    const eng = new FilmEngine(cv); eng.setCombo(NEUTRAL_CAM, f); eng.process(cv, 39, 8);
    const px = cv.getContext('2d').getImageData(0, 0, 39, 8).data;
    const hex = x => { const i = (4 * 39 + x) * 4; return '#' + [px[i], px[i + 1], px[i + 2]].map(v => v.toString(16).padStart(2, '0')).join(''); };
    LOOK_CACHE[f.id] = [hex(6), hex(19), hex(32)];
  } catch { LOOK_CACHE[f.id] = null; }
  return LOOK_CACHE[f.id];
}
/* The card title. Some stocks carry the brand inside their own name (LomoChrome Metropolis,
   CineStill 400D, Kodacolor, Eastman Double-X), so printing brand + name says it twice and
   pushes the real name into an ellipsis — the title states the brand once, however the profile
   happens to be written: if any brand word already appears in the name, the name stands alone.
   A profile may also carry display_brand — the name that was actually printed on the box
   ("Kodak Kodacolor", "Kodak Vericolor") — when the rights holder is named differently
   ("Eastman Kodak"); the title uses the box name, the rights holder stays in the data. */
function filmTitle(f){
  const raw = String(f.display_brand || f.brand || '');
  const b = raw.toLowerCase(), n = String(f.name || '');
  if (b && (n.toLowerCase().includes(b) || b.split(/\s+/).some(t => t.length >= 4 && n.toLowerCase().includes(t)))) return n;
  return `${raw} ${n}`.trim();
}

/* One short line about how the stock behaves in use — taken from the profile's own text. The
   card gives it two wrapped lines of its own space, so the cut is sized to what those two
   lines hold at the narrowest shelf (~74 characters) and never lands mid-word: a description
   ends at a word boundary or not at all, and the browser never clips one itself. The full
   story belongs to the preview page. */
function vibeFor(f){
  const s = String(f.story || '').trim();
  if (!s) return '';
  const first = s.split(/(?<=[.!?])\s/)[0] || s;
  if (first.length <= 74) return first;
  const cut = first.slice(0, 74);
  return cut.slice(0, cut.lastIndexOf(' ')).trimEnd() + '…';
}
/* The card's last line: what the stock looks like (three colours the engine rendered from its
   own parameters) on the left, its relation to the camera on the right. Round 36 made the
   badge compact metadata instead of a column of its own — the film's identity now owns the
   width of the card, and the status still has one fixed right edge in both shelves. */
function statusLine(st, look){
  return `<div class="stline">${look || ''}${stateChip(st)}</div>`;
}
/* Every category already NAMES its lab — a colour negative is C-41, a slide is E-6, a cinema
   negative is ECN-2 — so the card states the category once and never prints its lab twice.
   A process is only printed when it is NOT the one the category implies: Kodachrome's retired
   D-70 lab (and its discontinued status) is the single case that adds information, and it gets
   its own dim third line so the name and the ISO stay the loudest things on the card. */
const IMPLIED_LAB = { color_negative: 'C-41', bw: 'B&W', motion_negative: 'ECN-2', slide: 'E-6' };
function labLine(f){
  const p = String(f.process || '');
  const parts = [];
  if (p && p.toUpperCase() !== String(IMPLIED_LAB[f.type] || '').toUpperCase()) parts.push(p);
  if (String(f.status || '').startsWith('disc')) parts.push(f.status);
  /* A 35mm shelf needs no format notice — every stock there is a cassette. A 120 stock
     names its roll on the card exactly as a real box does: the format is the fact that
     distinguishes it from its 35mm family, so it prints on its own dim line. */
  if (filmFormats(f).includes('120')) parts.push('120 ROLLFILM');
  return parts.length ? `<div class="d op">${esc(parts.join(' · '))}</div>` : '';
}
/* The category as the CARD prints it: caps, because the card is a shelf label, not a data
   dump — same tokens TYPE_TAG feeds the preview, never a second table that could drift. */
function categoryCap(f){ return String(TYPE_TAG[f.type] || '').toUpperCase(); }

/* ---------- film shelf: category tabs + brand caption groups ----------
   Built from profiles only, so it scales to dozens of expansion packs later. */
let filmCatOn = 'all';
/* ---------- camera bag: experience routes, not a flat list ----------
    A bag of bodies is organised by how it is used, and every item states its own
    operation — focal length, aperture, focusing system, exposure system, the gate the
    film prints at and how many frames that gate holds. Profiles drive it all, so a
    future camera pack only needs a profile. */
const BAG_ROUTES = [
  ['everyday', 'Everyday Compact'], ['rangefinder', 'Pocket Rangefinder'],
  ['mechanical', 'Mechanical Classic'], ['premium', 'Premium Compact'], ['medium', 'Medium Format'],
];
function lensLine(c){
  return c.lens.focal_mm ? `${c.lens.focal_mm}mm ${c.lens.aperture}` : String(c.lens.aperture);
}
function gateLine(c){
  const g = c.gate;
  return g ? `${g.film} · ${g.short_mm}×${g.long_mm}mm · ${c.frames} frames`
    : `135 film · ${c.frames} frames`;
}
/* The body's technical sheet, printed only when it is opened: one line per system, never a
   paragraph. The character line on the card comes from the profile's own vibe; the prose
   stays out of the collection view, which is what makes the bag scannable on a phone. */
function specRows(c){
  const rows = [['FOCUS', `${c.focus_system}${c.focus_mode ? ` · ${c.focus_mode}` : ''}`],
    ['EXPOSURE', c.exposure_system], ['FILM', gateLine(c)]];
  if (c.lens?.elements) rows.push(['LENS', `${lensLine(c)} · ${c.lens.elements}`]);
  if (c.features?.length) rows.push(['NOTES', c.features.join(' · ')]);
  if (c.price_usd) rows.push(['MARKET', String(c.price_usd)]);
  return rows;
}
function specLines(c){
  return specRows(c).map(([k, v]) => `<span>${k} · ${esc(v)}</span>`).join('');
}
function buildLists(){
  const cl = $('camList'); cl.innerHTML = '';
  BAG_ROUTES.forEach(([route, label]) => {
    const inRoute = state.cameras.filter(c => c.route === route);
    /* the body in hand leads its group: the bag answers "what am I holding" first */
    inRoute.sort((a, b) => (a === state.cam ? -1 : b === state.cam ? 1 : 0));
    if (!inRoute.length) return;
    const cap = document.createElement('div');
    cap.className = 'brandcap'; cap.textContent = label;
    cl.appendChild(cap);
    inRoute.forEach(c => {
      // the badge comes from the live camera (shelfState), so nothing on the card contradicts
      // what the camera actually holds: SELECTED, AVAILABLE, UNLOCKED, LOCKED · PRO
      const st = shelfState('cam', c);
      const el = document.createElement('div');
      el.className = 'item camitem' + (st === 'sel' ? ' active' : '') + (st === 'lock' ? ' locked' : '');
      /* A Pro body's tier is stated inside its one badge (LOCKED · PRO / UNLOCKED), so the
         card carries no second tier mark — two marks saying one thing is the confusion the
         user ruled out. */
      /* What a collector scans, in the same order as a film card: the name, the year and the
         lens, how the body behaves in hand — and its relation to the camera as a compact mark
         on the last line. The technical sheet stays behind a disclosure row, so the bag reads
         as equipment, not as a database. */
      el.innerHTML = `<div class="ic">${camSvg(c)}</div>`
        + `<div class="txt"><div class="t"><span class="nm">${esc(c.brand)} ${esc(c.model)}</span></div>`
        + `<div class="d">${c.year} · ${lensLine(c)}</div>`
        + `<div class="d vibe">${esc(c.vibe)}</div>` + statusLine(st)
        + `<div class="specrow" role="button" tabindex="0">SPECIFICATION<span>show</span></div>`
        + `<div class="spec">${specLines(c)}</div></div>`;
      const row = el.querySelector('.specrow'), spec = el.querySelector('.spec');
      const toggle = () => {
        spec.classList.toggle('on');
        row.querySelector('span').textContent = spec.classList.contains('on') ? 'hide' : 'show';
      };
      // opening the sheet must not swap the camera: the row answers its own click only
      row.onclick = e => { e.stopPropagation(); toggle(); };
      row.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); e.preventDefault(); toggle(); } };
      el.onclick = () => {
        // a locked body answers with its own preview page — the same logic the film shelf
        // uses: see what it is, see the price, decide. It never loads by accident.
        if (st === 'lock'){ openCamPreview(c); return; }
        // a body that holds a different roll refuses the swap until the roll is resolved
        if (!loadCamera(c)) return;
        // the deck stays open on its camera page: the shelf itself says Selected now,
        // so closing the page would be the page saying nothing at the moment it changed
        buildLists();
      };
      cl.appendChild(el);
    });
  });
  const bagGate = $('bagGate');
  if (bagGate) bagGate.textContent = WEB_LICENSE === 'all'
    ? 'test build · every finished body is open here so its operation can be tried. the released web keeps the free five; PRO bodies unlock with a Pro code.'
    : '';
  buildFilmList();
}
function buildFilmList(){
  const fl = $('filmList'); fl.innerHTML = '';
  /* A filter for a shelf with nothing in it is not a shelf fact — an empty tab would promise
     stock that does not exist. The collection tab hides until the first roll ships; the
     medium-format tab answers the body in hand: a 35mm camera cannot load a 120 stock, so
     its shelf has no medium-format page until a 120 body is in hand. A filter that stopped
     meaning anything falls back to the full shelf. */
  const mfTab = document.querySelector('#filmTabs .tab[data-cat="medium"]');
  const mediumOn = camFilmFormat(state.cam) === '120';
  if (filmCatOn === 'medium' && !mediumOn) filmCatOn = 'all';
  if (filmCatOn === 'collection' && !state.films.some(f => f.collection === 'cinema')) filmCatOn = 'all';
  if (mfTab) mfTab.style.display = mediumOn ? '' : 'none';
  const colTab = document.querySelector('#filmTabs .tab[data-cat="collection"]');
  if (colTab) colTab.style.display = state.films.some(f => f.collection === 'cinema') ? '' : 'none';
  document.querySelectorAll('#filmTabs .tab').forEach(t => t.classList.toggle('on', t.dataset.cat === filmCatOn));
  /* The shelf lists what the body in hand can actually load. A 35mm body shows its 135
     stocks and the 120-only stocks stay off; a 120 body shows the 120 collection. The rule
     is the two declared formats (filmFits) — never a guess from a name or an ISO. */
  /* v4.5: a lightweight name search over the shelf — it narrows the same filtered set,
     never bypasses format or category, and an empty box is the full shelf again. */
  const q = (($('filmSearch') || {}).value || '').trim().toLowerCase();
  const visible = state.films.filter(f => filmFits(f, state.cam)
    && (!q || ((f.name || '') + ' ' + (f.brand || '')).toLowerCase().includes(q))
    && (filmCatOn === 'all'
      || (filmCatOn === 'medium' ? filmFormats(f).includes('120') : filmCat(f) === filmCatOn)));
  /* A stock groups by its maker; a Cinema Collection roll groups by its collection — it must
     never sit under a Kodak or Ilford caption, because it is not that maker's film. The
     sentinel key lives only inside this function; profiles carry collection, not this string. */
  const COL_KEY = '__cinema collection__';
  const byGroup = {};
  visible.forEach(f => { const key = f.collection === 'cinema' ? COL_KEY : f.brand; (byGroup[key] = byGroup[key] || []).push(f); });
  const groups = Object.keys(byGroup).sort((a, b) => byGroup[b].length - byGroup[a].length || a.localeCompare(b));
  const makers = groups.filter(g => g !== COL_KEY);
  const capline = $('filmBrands');
  if (capline) capline.textContent = filmCatOn === 'collection'
    ? 'original simulations inspired by the visual language of film · no movie frames, stills, posters or grades used · not affiliated with, endorsed by, or licensed by any studio or filmmaker'
    : filmCatOn === 'medium'
      ? '120 rollfilm for the medium-format bodies in CAMERA · larger negatives, each stock calibrated for the 120 format'
      : makers.join(' · ');
  /* A test build has to say so: the shelf still shows which catalog tier each stock belongs
     to, so opening everything here never reads as "the web demo is the full library". */
  const gateNote = $('filmGate');
  if (gateNote) {
    /* The body's format is a shelf fact the user can see: stocks made for another roll size
       are hidden by the filter, and the line says why — switching bodies in CAMERA is what
       changes the shelf, not scrolling further down it. */
    const offShelf = state.films.filter(f => !filmFits(f, state.cam)).length;
    const fmtLine = offShelf
      ? `this body takes ${camFilmFormat(state.cam)} rollfilm · ${offShelf} stock${offShelf === 1 ? '' : 's'} made for other roll sizes stay off this shelf — change bodies in CAMERA to see them`
      : '';
    const testLine = WEB_LICENSE === 'all'
      ? 'test build · every finished stock is open here so the science can be checked. the released web keeps the free five; PRO stocks unlock with a Pro code.'
      : '';
    gateNote.textContent = [testLine, fmtLine].filter(Boolean).join(' · ');
  }
  groups.forEach(group => {
    const cap = document.createElement('div');
    cap.className = 'brandcap';
    cap.textContent = group === COL_KEY
      ? 'Cinema Collection'
      : String(group); /* maker names are proper nouns in the data — Sentence case is their own spelling */
    fl.appendChild(cap);
    byGroup[group].forEach(f => {
      /* The card leads with the film, not with its purchase status: the name is the loudest
         thing on the card, the identity line under it states ISO, the ISO label and the
         category once (see labLine, which never repeats a category), a short line describes
         how the stock behaves, and availability — including the catalog tier a stock belongs
         to, spelled inside the badge itself — is a compact mark on the last line beside the
         colour swatches, not a column of its own. */
      const st = shelfState('film', f);
      const el = document.createElement('div');
      el.className = 'item filmitem' + (st === 'sel' ? ' active' : '') + (st === 'lock' ? ' locked' : '');
      const meta = `<div class="d">${f.iso}${f.iso_sim ? ' SIM' : ' ISO'} · ${categoryCap(f)}</div>${labLine(f)}`;
      const vibe = vibeFor(f);
      const look = lookSwatches(f);
      el.innerHTML = `<div class="ic">${canSvg(f)}</div>`
        + `<div class="txt"><div class="t"><span class="nm">${esc(filmTitle(f))}</span></div>${meta}`
        + (vibe ? `<div class="d vibe">${esc(vibe)}</div>` : '')
        + statusLine(st, look ? look.map(h => `<i style="background:${h}"></i>`).join('') : '') + '</div>';
      // tapping a stock opens its preview first — never loads silently
      el.onclick = () => openFilmPreview(f);
      fl.appendChild(el);
    });
  });
}

/* ---------- film preview ----------
   Samples are rendered by this engine on a neutral body, so the colour shown is the
   film's own science with no camera cast mixed in — no stock photos from the web. */
const NEUTRAL_CAM = { id: 'neutral', brand: 'Neutral', model: 'neutral body', lens: { focal_mm: 35, aperture: 'f/8' }, camera_character: {} };
const PV_CROPS = [
  { x: 0, y: 0, w: 1280, h: 960, cap: 'FULL FRAME' },
  { x: 880, y: 470, w: 400, h: 300, cap: 'SUBJECT IN FRAME' },
  { x: 60, y: 300, w: 400, h: 300, cap: 'SHADOW TEXTURE' },
];
let sampleImg = null;
function loadSample(){
  return new Promise((res, rej) => {
    if (sampleImg) { res(sampleImg); return; }
    const img = new Image();
    img.onload = () => { sampleImg = img; res(img); };
    img.onerror = () => rej(new Error('sample unavailable'));
    img.src = 'assets/samples/street.jpg';
  });
}
function renderParamBars(f){
  const p = f.filter_params;
  const bars = [
    ['GRAIN', p.grain_strength],
    ['CONTRAST', (p.contrast - 0.75) / 0.5],
    ['SATURATION', p.saturation / 1.4],
    ['FADE', (p.fade || 0) / 0.35],
  ];
  $('pvBars').innerHTML = bars.map(([k, v]) => {
    const n = Math.round(clamp01(v) * 100);
    return `<div class="pvbar"><span class="lbl">${k}</span><span class="track"><i style="width:${n}%"></i></span><span class="val">${n}</span></div>`;
  }).join('');
}
async function renderSamples(f){
  const row = $('pvSamples'); row.innerHTML = '';
  let img;
  try { img = await loadSample(); }
  catch { row.innerHTML = '<div class="note">sample image unavailable offline</div>'; return; }
  PV_CROPS.forEach(c => {
    const cell = document.createElement('div'); cell.className = 'pvcell';
    const cv = document.createElement('canvas'); cv.width = 320; cv.height = 240; cv.className = 'pvimg';
    cv.getContext('2d').drawImage(img, c.x, c.y, c.w, c.h, 0, 0, 320, 240);
    const eng = new FilmEngine(cv); eng.setCombo(NEUTRAL_CAM, f);
    eng.process(cv, 320, 240);
    const cap = document.createElement('div'); cap.className = 'pvcap'; cap.textContent = c.cap;
    cell.appendChild(cv); cell.appendChild(cap);
    row.appendChild(cell);
  });
}
/* Loading a stock cannot quietly throw away a roll that is still exposed: the preview offers
   what a camera actually lets you do — develop the roll, or open the back door and fog it. */
function hideSwapGate(){
  pendingFilm = null;
  const gate = $('pvSwap'); if (gate) gate.style.display = 'none';
}
function tryLoadFilm(f){
  /* The entitlement gate answers before any lifecycle question: a Pro stock this browser
     has no verified code for is not "waiting on the roll" — it is locked, and the refusal
     leaves the camera untouched. Without this the swap gate would offer to develop or fog
     a roll for a stock that could never be loaded anyway. */
  if (!entitled(f)){
    toast(`${f.name} is a Pro stock · unlocks with a one-time Pro code — GET PRO in ⚙ Settings`);
    return;
  }
  /* A stock made for another roll size offers no physical choice here — developing or
     fogging the current roll would not make it loadable. The refusal says the format
     fact and leaves the roll untouched. */
  if (!filmFits(f, state.cam)){
    toast(`${f.name} is ${filmFormats(f).join('/')} film · ${state.cam?.model || 'this body'} takes ${camFilmFormat(state.cam)} rollfilm · nothing in the camera changed`);
    return;
  }
  if (loadFilm(f)) { buildFilmList(); $('filmPreview').classList.remove('open'); hideSwapGate(); return; }
  pendingFilm = f;
  const gate = $('pvSwap');
  if (!gate) { toast('finish the roll in the camera before loading another stock'); return; }
  $('pvSwapText').textContent = `${state.frames.length} frame${state.frames.length === 1 ? '' : 's'} still latent in the camera — choose what happens to them`;
  gate.style.display = '';
}
async function swapDevelop(){
  if (!pendingFilm) return;
  const f = pendingFilm;
  await developRoll(); // the roll comes out of the developer and into the archive
  hideSwapGate();
  loadFilm(f, { force: true });
  buildFilmList();
  $('filmPreview').classList.remove('open');
}
function swapFog(){
  if (!pendingFilm) return;
  const f = pendingFilm;
  backDoor();
  hideSwapGate();
  loadFilm(f, { force: true });
  buildFilmList();
  $('filmPreview').classList.remove('open');
}

async function openFilmPreview(f){
  // the preview answers the same vocabulary the shelf uses, including the stock in the camera
  const st = shelfState('film', f);
  hideSwapGate();
  $('pvTitle').textContent = filmTitle(f);
  /* The preview must say exactly what the shelf chip says. A finished Pro stock is not
     "in production" — that phrasing reads as unfinished, which is the confusion the user
     ruled out: Locked · Pro means finished and unlocked by buying Pro, Coming Soon means still
     being made. In a test build a Pro stock is open, and the line says exactly that —
     opening it here does not claim the free web demo owns it permanently. */
  let statusLine;
  /* status is optional on profiles that are still manufactured (Double-X 5222 still ships as
     Kodak's X-ray film) — never read it unguarded. */
  const disc = String(f.status || '').startsWith('disc');
  if (st === 'sel') statusLine = 'In the camera now';
  else if (st === 'soon') statusLine = 'In development';
  else if (st === 'lock') statusLine = disc ? 'Discontinued Pro stock · unlocks with your Pro code' : 'Pro stock · unlocks with your Pro code';
  else if (st === 'unlock') statusLine = disc ? 'Discontinued Pro stock · open for testing here' : 'Pro stock · open for testing here';
  else statusLine = 'Available now';
  // the lab process belongs with the stock's identity, not buried in a footnote
  $('pvMeta').textContent = `${f.iso_sim ? `${f.iso} · SIMULATED ISO` : `${f.iso}`} · ${TYPE_TAG[f.type]}${filmFormats(f).includes('120') ? ' · 120 ROLLFILM' : ''} · ${statusLine}${f.process ? ` · PROCESS ${f.process}` : ''} · samples rendered by the POCKETROLL engine on a neutral body`;
  /* A Cinema Collection roll names what inspired it and what we do not use — no footage, no
     grade, no affiliation. Real stocks have no inspiration line; the empty note stays hidden. */
  $('pvInsp').textContent = f.collection === 'cinema' && f.inspiration
    ? `Inspiration · ${f.inspiration} · an original POCKETROLL simulation of its visual language — no frames, stills, posters or grades from the film are used · not affiliated with, endorsed by or licensed by the film, its makers or any studio`
    : '';
  $('pvStory').textContent = f.story || '';
  renderParamBars(f);
  /* Previewing and loading are different acts, so the page says which one it is doing before
     any samples: opening a stock never threads anything into the camera. */
  const fits = filmFits(f, state.cam);
  $('pvNote').textContent = st === 'sel'
    ? 'Already loaded · this page loads nothing. The roll in the camera is untouched by opening it.'
    : !fits
      ? 'Preview only · this page loads nothing. This stock is made for a different roll size than the body in hand takes.'
      : 'Preview only · this page loads nothing. LOAD FILM below threads a fresh roll into the camera.';
  const btn = $('pvLoad');
  btn.classList.toggle('locked', st === 'lock' && fits);
  /* A stock made for another roll size cannot be threaded into the body in hand; the page
     says so plainly and loads nothing — this refusal never touches the current roll or its
     exposed frames. Compatibility is the two declared formats, never a guess. */
  if (!fits){
    btn.textContent = 'NOT FOR THIS BODY'; btn.disabled = true; btn.onclick = null;
    $('pvHint').textContent = `${f.name} is made for ${filmFormats(f).join(' or ')} rollfilm · ${state.cam?.model || 'this body'} takes ${camFilmFormat(state.cam)} — load a stock this gate takes, or change bodies in CAMERA`;
  } else if (st === 'sel'){
    // a stock already threaded cannot be "loaded" again; the roll it holds is the real state
    btn.textContent = 'ALREADY IN THE CAMERA'; btn.disabled = true; btn.onclick = null;
    $('pvHint').textContent = `threaded in ${state.cam?.model || 'this body'} · ${state.shotsLeft} frames left · develop or resolve the roll to change it`;
  } else if (st === 'avail' || st === 'unlock'){
    btn.textContent = 'LOAD FILM'; btn.disabled = false;
    btn.onclick = () => tryLoadFilm(f);
    $('pvHint').textContent = disc
      ? 'historical stock · its original lab process no longer exists, so this is an approximation — open here for testing'
      : f.tier !== 'free'
      ? 'test build: open here so the science can be checked · in the released web this stock unlocks with a Pro code'
      : `loads a fresh roll in this body · ${rollCapacity()} frames · swapping bodies never resets it`;
  } else if (st === 'lock'){
    /* The locked preview is the purchase decision point, not a dead end: the samples above
       are what the engine renders with this stock, and the button states the price and opens
       the store directly. The code line stays for buyers who already hold a code. */
    btn.textContent = 'UNLOCK PRO — US$4.99'; btn.disabled = false;
    btn.onclick = () => { window.open(PAYHIP_STORE_URL, '_blank', 'noopener'); };
    /* a discontinued stock must say what the rendering IS, on both states of the page: the
       original lab process no longer exists, so what the engine draws is an approximation —
       the same statement the historical-stock convention asks for in docs/architecture.md. */
    $('pvHint').textContent = disc
      ? 'discontinued stock · its original lab process no longer exists, so the rendering here is an approximation · unlocks with a one-time Pro code · already bought? enter your code in ⚙ Settings'
      : 'finished stock · unlocks with a one-time Pro code · already bought? enter your code in ⚙ Settings';
  } else {
    btn.textContent = 'COMING SOON'; btn.disabled = true; btn.onclick = null;
    $('pvHint').textContent = 'preview of the current tuned version · not loadable yet';
  }
  $('filmPreview').classList.add('open');
  await renderSamples(f);
}

/* The body preview — the bag's answer to "what is this body, and what does it take to
   carry it." The same logic the film shelf uses: the body's own drawing, its spec sheet,
   its character line, and when it is Pro, the price and the store, plainly. Opening it
   loads nothing; the camera in hand does not move. */
function openCamPreview(c){
  const st = shelfState('cam', c);
  const kick = $('cpKick');
  kick.textContent = st === 'lock' ? 'PRO BODY · ONE-TIME CODE' : st === 'unlock' ? 'UNLOCKED IN THIS BUILD' : 'IN THE FREE SET';
  kick.classList.toggle('pro', st === 'lock');
  $('cpTitle').textContent = `${c.brand} ${c.model}`;
  $('cpDraw').innerHTML = camSvg(c);
  /* the run-on meta line of the old sheet becomes fact chips: one fact per pill, so a phone
     reads year, gate, glass and focus without unpicking a sentence */
  const chips = [c.year, gateLine(c), lensLine(c), `${c.focus_system}${c.focus_mode ? ' · ' + c.focus_mode : ''}`]
    .filter(Boolean).map(t => `<span class="cpchip">${esc(String(t))}</span>`).join('');
  $('cpChips').innerHTML = chips;
  $('cpVibe').textContent = c.vibe || '';
  $('cpSpec').innerHTML = specRows(c).map(([k, v]) => `<span class="cpl">${k}</span><span class="cpv2">${esc(v)}</span>`).join('');
  const buy = $('cpBuy');
  if (st === 'lock'){
    buy.style.display = '';
    buy.onclick = () => { window.open(PAYHIP_STORE_URL, '_blank', 'noopener'); };
    $('cpHint').textContent = 'this body unlocks with a one-time Pro code · US$4.99, no subscription · already bought? enter your code in ⚙ Settings';
  } else {
    buy.style.display = 'none';
    $('cpHint').textContent = st === 'unlock'
      ? 'test build: open here so the body can be tried · in the released web this body unlocks with a Pro code'
      : 'this body is in the free set · close this page and pick it from the bag';
  }
  $('camPreview').classList.add('open');
}

/* ---------- the user manual ----------
   The booklet itself is print in index.html, not code; only its edition number is written
   here, in one place. Bump it when the camera bag, the film shelf, or the workflows the
   booklet describes change materially — updating a number needs no redesign. */
const MANUAL_EDITION = '05';

/* ---------- build notice ----------
   CACHE in sw.js is bumped on every deploy. The page compares it with the build it was
   shipped with, so a stale cached app says a newer one exists instead of quietly staying
   behind — the user reloads on purpose rather than serving old code forever. BUILD and
   CACHE must be equal in any shipped commit: bump the two together, never apart. */
const BUILD = 'pocketroll-v68.6';
async function checkNewVersion(){
  try {
    const res = await fetch('sw.js?cb=' + Date.now(), { cache: 'no-store' }); // a query bypasses the SW
    if (!res.ok) return;
    const txt = await res.text();
    const m = txt.match(/const CACHE = ['"]([^'"]+)['"]/);
    if (!m || m[1] === BUILD) return;
    const bar = $('updateBar');
    if (!bar) return;
    bar.textContent = 'NEW VERSION AVAILABLE · RELOAD';
    bar.style.display = '';
    bar.onclick = async () => {
      /* Only the registration that owns THIS page is unregistered. On a shared origin — the
         GitHub preview lines all live under huckn1900.github.io — unregistering every
         registration would take the other lines' workers down with this one's. */
      try {
        const base = location.pathname.endsWith('/') ? location.pathname : location.pathname.replace(/[^/]*$/, '');
        const scope = location.origin + base;
        const rs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(rs.filter(r => r.scope === scope).map(r => r.unregister()));
      } catch {}
      location.reload();
    };
  } catch {}
}

/* ---------- the leader screen ----------
   A film leader, not a spinner. The app has no picture to show before the sensor answers, and
   drawing a stand-in scene would claim the camera is working when it is not — so the first
   screen says what it is waiting for, quietly. It leaves once the camera has answered either
   way: a feed, or an honest blocked. The page then opens straight into the camera, ready to
   press the shutter. */
function bootSay(msg, st){
  const line = document.querySelector('.bootline');
  const msgEl = $('bootMsg');
  if (msgEl) msgEl.textContent = msg;
  if (line) line.className = 'bootline' + (st ? ' ' + st : '');
}
function bootHide(){
  const b = $('bootScreen');
  if (!b || b.classList.contains('gone')) return;
  b.classList.add('gone');
  setTimeout(() => { b.style.display = 'none'; }, 520); // out after the fade, never hidden underneath it
}
async function openCamera(){
  await initCamera();
  const live = await waitForFeed();
  bootSay(live ? 'camera ready · roll in chamber' : 'camera blocked · SETTINGS → RETRY CAMERA', live ? 'ready' : 'blocked');
  setTimeout(bootHide, live ? 420 : 950);
  return live;
}

/* ---------- wire up ---------- */
async function boot(){
  try{
    const [camRes, filmRes] = await Promise.all([fetch('assets/cameras.json'), fetch('assets/films.json')]);
    state.cameras = (await camRes.json()).cameras;
    state.films = (await filmRes.json()).films;
  }catch(e){
    bootSay('profiles failed to load', 'blocked');
    bootHide();
    toast('assets load failed: ' + (e && e.message ? e.message : String(e)));
    return;
  }
  /* The owner key (test builds only — production returns false for every input) opens this
     browser before the first shelf is drawn; visitors without it keep seeing the released
     free tier, and a cached key is re-checked by hash. */
  if (await ownerKeyOk()) WEB_LICENSE = 'all';
  const HOOKS_OK = LOCAL_HOST || HOOK_STORE || await ownerKeyOk();
  await verifyStoredLicense(); // local signature check first — shelves, boot stock and the restored roll all see the grant
  buildLists();
  fillCatalogFacts();
  /* Nothing stands in for the sensor. The finder waits for the feed, and the leader screen
     says what it is waiting for while profiles, the pending roll and storage are being read. */
  const cam = state.cameras.find(c => c.id === Q.get('cam')) || state.cameras.find(c => c.id === 'trip35');
  /* The stock chosen at boot must fit the body it will be threaded into: the camera states
     its roll size, so a medium-format ?cam= starts on a 120 stock, and an explicit ?film=
     that cannot fit this body is refused with the reason stated, never silently swapped
     into different gear. The free default stays Gold 200 for every 35mm body. */
  const reqFilm = state.films.find(f => f.id === Q.get('film'));
  if (reqFilm && !filmFits(reqFilm, cam))
    toast(`${reqFilm.name} is ${filmFormats(reqFilm).join('/')} film · ${cam.model} takes ${camFilmFormat(cam)} rollfilm · a stock made for this body was loaded instead`);
  /* The boot stock is chosen from what this browser may actually thread: a requested or
     default stock that is Pro without a verified code is never picked, so boot never
     trips the load gate and leaves the chamber empty. */
  const pref = state.films.find(f => f.id === 'gold200');
  const fil = (reqFilm && filmFits(reqFilm, cam) && entitled(reqFilm)) ? reqFilm
    : (pref && filmFits(pref, cam) && entitled(pref)) ? pref
    : (state.films.find(f => filmFits(f, cam) && entitled(f)) || state.films[0]);
  if (Q.get('date') === '1' && HOOKS_OK) state.opts.date = true; // test hook: force date stamp for this run
  loadCamera(cam, { quiet: true });
  if (Q.get('hud') === 'full') $('vfStage').classList.add('full');
  // tapping the finder asks the camera to show its readouts; a body whose finder has none
  // reveals nothing, because that is what its finder has
  $('vfStage').addEventListener('click', () => $('vfStage').classList.toggle('full'));
  renderCamState();
  await loadArchives();
  /* A half-shot roll belongs in the camera, not in the archive: reopening the app puts the
     same roll back with the same frames and the same counter — the ritual survives a refresh.
     Test hooks that name gear explicitly (?cam/?film/?autoshot/?dev/?fresh) start clean so
     checks stay deterministic. The roll in the camera is never replaced by a fresh one: a
     restore must not leave a second empty roll on record behind it. Waiting rolls (pending)
     stay on the shelf until the chamber resolves; if a record's gear is gone from the library
     it is demoted to waiting with the reason stated, never loaded into the wrong camera. */
  const freshIntent = HOOKS_OK && (Q.has('cam') || Q.has('film') || Q.has('autoshot') || Q.has('dev') || Q.has('fresh'));
  if (!freshIntent && state.chamber) {
    const rec = state.chamber; state.chamber = null;
    if (restoreCurrentRoll(rec)) {
      if (state.waiting.length) toast(`${state.waiting.length} undeveloped roll${state.waiting.length === 1 ? '' : 's'} waiting · they load on the ROLL page once this one resolves`);
    } else {
      rec.pending = true; state.waiting = [...waitingRolls(), rec];
      try { await idbPut(rec); } catch {}
      loadFilm(fil, { force: true });
      renderStrip();
      scrollStripToLast();
    }
  } else {
    loadFilm(fil, { force: true });
    renderStrip();
    scrollStripToLast();
  }
  renderHud();
  renderArchive();
  // ask the browser to keep our data; best effort, and the result is stated in the storage note
  if (navigator.storage && navigator.storage.persist) { try { state.persisted = await navigator.storage.persist(); } catch {} }
  /* The last exposure must not die with the page: when the document is going away — refresh,
     close, tab switch — the persist queue is given a bounded moment to drain. Frames stay in
     memory meanwhile, so a write that cannot finish is never silently lost either. */
  addEventListener('pagehide', () => { flushRollQueue(1200); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushRollQueue(800); });
  checkNewVersion();
  /* The licence decision already ran at the top of boot (verifyStoredLicense, awaited before
     the first shelf and every gear choice) — a verified buyer's shelves and in-camera roll see
     the grant from the first frame. What is left here is only the pagehide/visibility plumbing
     and the control hooks below. */
  // the finder sleeps when the page goes to the background and wakes on foreground:
  // sensor lifecycle is owned by camera/camera-manager.js
  wireCameraLifecycle();
  loop();
  /* Test hooks for the body's own controls (?ev=<stops>, ?timer=2|10, ?focus=<detent>):
     they pass through the same capability gate a tap does — a body without a dial, a lever
     or a focus knob ignores them, exactly as it has no such control. */
  const qev = Number(Q.get('ev')); if (HOOKS_OK && Number.isFinite(qev)) applyEV(qev * 3);
  const qtm = Number(Q.get('timer')); if (HOOKS_OK && (qtm === 2 || qtm === 10)) selectTimer(qtm);
  const qfc = Number(Q.get('focus')); if (HOOKS_OK && Number.isInteger(qfc)) selectFocus(qfc);
  /* The leader screen waits for the sensor; the shutter only answers when there is a feed.
     Test hooks fire after that same settlement, exactly as a real first press would. */
  openCamera().then(live => {
    if (!live) return;
    if (HOOKS_OK && Q.get('autoshot') === '1') {
      const shots = Math.max(1, Number(Q.get('shots')) || 3); // ?shots=36 to expose a whole roll
      setTimeout(() => { for (let i = 0; i < shots; i++) capture(); }, 900);
    }
    if (HOOKS_OK && Q.get('dev') === '1') setTimeout(developRoll, 2600); // test hook: develop the roll after autoshots
  });

  /* The shutter is the release, not a button with a feature menu behind it. Pressing it with
     the delay lever set starts the camera's countdown (the exposure comes only when the
     countdown finishes — a press never becomes a frame early). Pressing again while it counts
     cancels it, exactly as a real camera: no photo was taken, the lever stays where it was,
     pressing once more starts a fresh countdown. Bodies without a timer never take this path. */
  const pressRelease = () => {
    if (timerRunning()){ cancelSelfTimer(); return; }
    if (state.timerMode && state.cam?.self_timer){ startSelfTimer(state.timerMode); return; }
    capture();
  };
  $('shutter').onclick = pressRelease;
  /* The body's own controls, wired to the dials in the deck — not generic settings:
     the compensation dial turns in one-third stops, the delay lever moves through its
     detents OFF → 2 s → 10 s, and the focus knob only answers on bodies whose profile
     says it had one. Everything here passes through the same gating renderCamControls shows. */
  const evDown = $('evDown'), evUp = $('evUp');
  if (evDown) evDown.onclick = () => applyEV(state.ev - evGrad());
  if (evUp) evUp.onclick = () => applyEV(state.ev + evGrad());
  const retroEV = $('retroEV');
  let dragMoved = 0;
  if (retroEV){
    /* direct mechanical input: horizontal drag turns the knob through the same
       applyEV mechanism (camera range and graduation respected); the modal stays
       the precise mechanism. A drag never counts as a tap. */
    retroEV.addEventListener('pointerdown', (e) => {
      if (retroEV.disabled) return;
      dragMoved = 0;
      retroEV.dataset.dragEv = String(state.ev);
      retroEV.dataset.dragX = String(e.clientX);
      try { retroEV.setPointerCapture(e.pointerId); } catch {}
    });
    retroEV.addEventListener('pointermove', (e) => {
      if (retroEV.disabled || retroEV.dataset.dragEv === undefined) return;
      const dx = e.clientX - Number(retroEV.dataset.dragX);
      dragMoved = Math.max(dragMoved, Math.abs(dx));
      if (dragMoved > 6){ e.preventDefault(); applyEV(Number(retroEV.dataset.dragEv) + Math.round(dx / 14) * evGrad()); }
    });
    const endDrag = () => { retroEV.dataset.dragEv = undefined; };
    retroEV.addEventListener('pointerup', endDrag);
    retroEV.addEventListener('pointercancel', endDrag);
    retroEV.onclick = () => {
      if (dragMoved > 6){ dragMoved = 0; return; } // the gesture was a turn, not a tap
      if (state.cam?.ev_comp) $('retroEVModal').classList.add('open');
    };
  }
  const retroMinus = $('retroMinus'), retroPlus = $('retroPlus');
  if (retroMinus) retroMinus.onclick = () => applyEV(state.ev - evGrad());
  if (retroPlus) retroPlus.onclick = () => applyEV(state.ev + evGrad());
  const aeLever = $('aeLever');
  if (aeLever) aeLever.onclick = toggleAeLock;   // only a body whose profile declares ae_lock answers
  const lever = $('timerLever');
  if (lever) lever.onclick = leverCycle;
  const focusPrev = $('focusPrev'), focusNext = $('focusNext');
  const focusIdx = () => state.focusSel == null ? (state.cam?.focus_sys?.marks.length || 1) - 1 : state.focusSel;
  if (focusPrev) focusPrev.onclick = () => selectFocus(focusIdx() - 1);
  if (focusNext) focusNext.onclick = () => selectFocus(focusIdx() + 1);
  /* Half-press: holding the shutter lights the body's own focus answer for that moment —
     an AF body locks its confirmation aids (the merged green state of a real AF), and a
     body whose display answers the half-press (Minolta TC-1's manual says exactly this)
     lights its readout. Released or cancelled, they go dark again; the flash at the
     moment of exposure belongs to the viewfinder, which owns it separately. */
  const clearPress = () => {
    document.querySelectorAll('.vf-led.onpress.lit').forEach(el => el.classList.remove('lit'));
    document.querySelectorAll('[data-confirm]').forEach(el => el.classList.remove('lock'));
  };
  $('shutter').addEventListener('pointerdown', () => {
    const c = state.cam;
    if (!c) return;
    if (c.viewfinder?.readout?.onPress){ const led = document.querySelector('.vf-led.onpress'); if (led) led.classList.add('lit'); }
    if (c.focus_sys?.mode === 'af') document.querySelectorAll('[data-confirm]').forEach(el => el.classList.add('lock'));
  });
  window.addEventListener('pointerup', clearPress);
  window.addEventListener('pointercancel', clearPress);
  /* one island, one hand: BACKROOM prepares, the shutter releases, DARKROOM develops.
     The two sides open compact sheets; the entries inside reuse the deck, the archive and
     the settings page exactly as they were — moved, not rewritten. */
  function openSheet(id){
    for (const m of ['deckModal','galleryModal','settingsModal','manualModal',
                     'backroomModal','darkroomModal','developModal']) $(m)?.classList.remove('open');
    $(id)?.classList.add('open');
    if (id === 'backroomModal' || id === 'darkroomModal') v4NavInfo();
  }
  $('openBackroom').onclick = () => openSheet('backroomModal');
  $('openDarkroom').onclick = () => openSheet('darkroomModal');
  $('brCam').onclick = () => { $('backroomModal').classList.remove('open'); openDeck('camera'); };
  $('brFilm').onclick = () => { $('backroomModal').classList.remove('open'); openDeck('roll'); };
  $('brSettings').onclick = () => openSheet('settingsModal');
  $('drDev').onclick = () => openSheet('developModal');
  $('drArch').onclick = () => openSheet('galleryModal');
  $('devToArch').onclick = () => openSheet('galleryModal');
  /* the legacy main screen's dock reaches the SAME sheets through the same entries:
     the interface swap changes the chassis, never the navigation targets */
  const lgGal = $('openGallery'); if (lgGal) lgGal.onclick = () => openSheet('galleryModal');
  const lgSet = $('openSettings'); if (lgSet) lgSet.onclick = () => openSheet('settingsModal');
  const lgDeck = $('openDeck'); if (lgDeck) lgDeck.onclick = () => openDeck('roll');
  $('deckRollTab').onclick = () => deckShow('roll');
  $('deckCamTab').onclick = () => deckShow('camera');
  $('deckTrack').addEventListener('scroll', deckSync, { passive: true });
  // the journals: the deck's notebook writes to the roll in the camera; the archive page's
  // notebook writes to the roll being read — both stay editable after development.
  wireJournalForm(JFIELDS, () => state.rollId, 'journalSave', 'written in the journal · kept with this roll');
  $('jToggle').onclick = () => { jOpen = !jOpen; renderJournal(); };
  const fs = $('filmSearch');
  if (fs) fs.addEventListener('input', () => buildFilmList());
  wireJournalForm(JFIELDS_VIEW, () => viewerRoll && viewerRoll.id, 'jRollSave', 'journal saved with the roll record');
  $('jRollToggle').onclick = () => {
    vJOpen = !vJOpen;
    const jb = $('journalRollCtl'); if (jb) jb.style.display = vJOpen ? '' : 'none';
    const t = $('jRollToggle');
    if (t){ t.textContent = vJOpen ? 'CLOSE THE JOURNAL' : 'OPEN THE JOURNAL'; t.setAttribute('aria-expanded', String(vJOpen)); }
  };
  // v4 entries: the island's two sides carry the archive and the sections; the quick row
  // flips what the body in hand really offers.
  $('v4CamRow').onclick = () => openDeck('camera');
  $('v4FilmRow').onclick = () => {
    /* film selection: the roll page holds the shelf, so the row lands on the shelf itself */
    openDeck('roll');
    requestAnimationFrame(() => {
      const fl = $('filmList');
      if (fl && fl.scrollIntoView) fl.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
  };
  $('qFlash').onclick = () => {
    /* the quick row flips the real control and nothing else: a body with no flash stays
       inert — it does not open somewhere unrelated */
    if (state.cam?.hud?.flash === 'on') $('optFlash').click();
  };
  $('qFocus').onclick = () => {
    /* focus: step the body's own detents, wrapping; no focus control, no action */
    const marks = state.cam?.focus_sys?.marks;
    if (!marks || !marks.length) return;
    const idx = state.focusSel == null ? marks.length - 1 : state.focusSel;
    selectFocus((idx + 1) % marks.length);
  };
  $('qTimer').onclick = () => {
    const lv = $('timerLever');
    if (state.cam?.self_timer && lv) lv.click();
  };
  /* settings left the glass: the Backroom's utility rail carries it, two taps from the island */
  const brs = $('brSettings');
  if (brs) brs.setAttribute('aria-label', 'settings');
  // the manual is a page, not a feature: opening it changes nothing about camera or roll.
  // it replaces the settings page rather than stacking over it, so closing it lands on the camera.
  $('openManual').onclick = () => { $('settingsModal').classList.remove('open'); $('manualModal').classList.add('open'); };
  /* v4.5.4: the about/legal rows are the manual's own chapters — one route, no second copy */
  const toChapter = (id) => () => {
    $('settingsModal').classList.remove('open');
    $('manualModal').classList.add('open');
    const h = $(id); if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const av = $('aboutView'); if (av) av.onclick = toChapter('mAbout');
  const lv = $('legalView'); if (lv) lv.onclick = toChapter('mLegal');
  const sv = $('sVersion'); if (sv) sv.textContent = BUILD;
  const ed = $('manualEdition');
  if (ed) ed.textContent = 'POCKETROLL 35 · USER MANUAL · EDITION ' + MANUAL_EDITION;
  /* Pro access, live from here: GET PRO opens the Payhip product (the code arrives with the
     receipt); CHECK CODE verifies against Payhip — ok unlocks this browser and remembers the
     code; unknown says so; a refunded code locks again; offline keeps a cached unlock. */
  $('getPro').onclick = () => {
    if (!PAYHIP_STORE_URL) { toast('the store opens soon · codes arrive with receipts'); return; }
    window.open(PAYHIP_STORE_URL, '_blank', 'noopener');
  };
  $('verifyCode').onclick = async () => {
    const code = ($('proCode').value || '').trim();
    const ps = $('proStatus');
    if (!code) { ps.textContent = 'type the code from your receipt'; return; }
    ps.textContent = 'checking…';
    /* The code is verified by our own license service, which checks it with Payhip and,
       if it is good, signs a dated credential for this device. The browser never talks to
       Payhip and never sees a store secret. */
    const r = await licenseActivate(code);
    if (r.ok) {
      if (!await acceptServerCredential(r)) {
        ps.textContent = 'the license service returned a credential this browser could not verify · try again later';
        return;
      }
      licenseGen++;
      licenseOk = true; storeCredential(r); buildLists();
      ps.textContent = 'unlocked · every finished film and body is yours · valid until ' + credDate(r.expUntil);
      toast('pro unlocked');
    } else if (r.reason === 'unknown') {
      ps.textContent = 'no such code · check it against your receipt';
    } else if (r.reason === 'refunded') {
      licenseGen++;
      licenseOk = false; clearCredential(); buildLists();
      ps.textContent = 'this code was refunded · the camera is back to the free films';
    } else if (r.reason === 'device-limit') {
      ps.textContent = 'this code is activated on another device · email your receipt to pocketroll35@gmail.com to transfer it';
    } else if (r.reason === 'offline' || r.reason === 'server-offline') {
      ps.textContent = 'no network right now · codes are checked online — try again when connected';
    } else if (r.reason === 'rate-limited') {
      ps.textContent = 'too many checks from this device today · try again tomorrow';
    } else {
      ps.textContent = 'the store could not check codes right now · try again later';
    }
  };
  /* v4.5 §5/§14: the back door is destructive whenever undeveloped frames are in the light,
     so it arms on the first press and only the second press opens it — the same two-press
     language the archive delete uses; an empty spool needs no arm because nothing can be lost */
  let doorArm = 0;
  const doorLabel = 'OPEN BACK DOOR — spool out (undeveloped frames fog)';
  $('doorBtn').onclick = () => {
    const b = $('doorBtn');
    const fog = state.frames.length && !state.developed;
    if (!fog){ backDoor(); return; }
    if (!doorArm){
      doorArm = setTimeout(() => { doorArm = 0; b.classList.remove('armed'); b.textContent = doorLabel; }, 6000);
      b.classList.add('armed');
      b.textContent = `CONFIRM — FOG ${state.frames.length} UNDEVELOPED FRAMES?`;
      return;
    }
    clearTimeout(doorArm); doorArm = 0;
    b.classList.remove('armed'); b.textContent = doorLabel;
    backDoor();
  };
  // the waiting shelf threads a restored roll only into an empty chamber: the button on the
  // roll page appears exactly when the camera can accept it (see renderRollPage)
  const wl = $('waitingLoad'); if (wl) wl.onclick = loadWaitingRoll;
  $('developRoll').onclick = developRoll;
  twin('developMain').forEach(n => { n.onclick = () => openSheet('developModal'); });
  /* the sheet on the deck belongs to the roll most recently developed — that
     record is what names the download, never the film id in the camera now */
  $('sheetBtn').onclick = () => { if (!state.sheet){ toast('develop a roll first'); return; } const r0 = state.rolls[0]; downloadFile(state.sheet, r0 ? `roll_${r0.id}_contact_sheet.jpg` : 'pocketroll_contact_sheet.jpg'); };
  $('optDate').onclick = () => { state.opts.date = !state.opts.date; saveOpts(); renderOpts(); toast(state.opts.date ? "date stamp on · prints stamped at exposure" : 'date stamp off'); };
  $('optFlash').onclick = () => {
    if (!state.cam || state.cam.hud?.flash !== 'on'){ toast('this body has no built-in flash'); return; }
    state.opts.flash = !state.opts.flash; saveOpts(); renderHud(); renderOpts();
    toast(state.opts.flash ? 'flash on · fires at the shutter' : 'flash off');
  };
  $('loadPhoto').onclick = () => $('fileInput').click();
  $('fileInput').onchange = (e) => { const f = e.target.files && e.target.files[0]; if (f) importPhoto(f); e.target.value = ''; };
  // archive: split browsing (all frames vs by roll), favorites, backup/restore
  $('tabRolls').onclick = () => { archTab = 'rolls'; renderArchive(); };
  $('tabFrames').onclick = () => { archTab = 'frames'; renderArchive(); };
  $('tabScans').onclick = () => { archTab = 'scans'; renderArchive(); };
  $('favChip').onclick = () => { favOnly = !favOnly; renderArchive(); };
  $('backupBtn').onclick = backupAll;
  $('restoreBtn').onclick = () => $('restoreInput').click();
  // the file is read, shown as a plan, and only merged after the user agrees to it
  $('restoreInput').onchange = (e) => { const f = e.target.files && e.target.files[0]; if (f) restoreFile(f, { preview: true }); e.target.value = ''; };
  const rc = $('restoreConfirm'); if (rc) rc.onclick = async () => { await applyBackup(pendingBackup); };
  const rx = $('restoreCancel'); if (rx) rx.onclick = () => { pendingBackup = null; const p = $('restorePlan'); if (p) p.style.display = 'none'; };
  // film shelf: category tabs keep the list ready for dozens of expansion packs
  document.querySelectorAll('#filmTabs .tab').forEach(t => {
    t.onclick = () => { filmCatOn = t.dataset.cat; buildFilmList(); };
  });
  // camera plumbing: retry after a denial, and choose which sensor the finder uses
  const retry = $('optCamRetry');
  if (retry) retry.onclick = async () => { await initCamera(); renderCamState(); if (feedLive()) toast('camera feed restored'); };
  const flip = $('optCamFlip');
  if (flip) flip.onclick = async () => {
    state.opts.facing = state.opts.facing === 'user' ? 'environment' : 'user';
    saveOpts();
    await initCamera(); renderCamState();
    v4SwitchSync();
    toast(state.opts.facing === 'user' ? 'front sensor · self-portraits' : 'rear sensor · point and shoot');
  };
  /* v4.5 §16: switches answer a keyboard too — space or enter flips them, exactly like the tap */
  for (const id of ['optDate', 'optFlash', 'optCamFlip']){
    const el = $(id); if (!el) continue;
    el.onkeydown = (e) => { if (e.key === ' ' || e.key === 'Enter'){ e.preventDefault(); el.click(); } };
  }
  v4SwitchSync();
  /* v4.5 §13: the licence detail lives in the manual's PRO ACCESS chapter — this button is
     the route there; settings keeps entitlement, purchase and activation only */
  const pd = $('proDetails');
  if (pd) pd.onclick = () => {
    $('settingsModal').classList.remove('open');
    $('manualModal').classList.add('open');
    const h = $('mPro'); if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  /* v4.5 §14: the booklet's contents jump to their chapter inside the sheet's own scroller */
  document.querySelectorAll('#manualToc button').forEach(b => {
    b.onclick = () => { const h = $(b.dataset.go); if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  });
  // roll lifecycle: the preview asks what happens to latent frames before switching stock
  const sd = $('swapDevelop'); if (sd) sd.onclick = swapDevelop;
  const sf = $('swapFog'); if (sf) sf.onclick = swapFog;
  const sc = $('swapCancel'); if (sc) sc.onclick = () => { hideSwapGate(); toast('roll kept in the camera'); };
  document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => { hideSwapGate(); b.closest('.modal').classList.remove('open'); v4TabsSync(); });
  // test hook: ?page=roll|gallery|settings|bag|manual opens that page directly
  // (roll and bag are the two pages of the camera deck — bag lands on the right page)
  const page = Q.get('page');
  if (page === 'roll') openDeck('roll');
  if (page === 'gallery') $('galleryModal').classList.add('open');
  if (page === 'settings') $('settingsModal').classList.add('open');
  if (page === 'bag') openDeck('camera');
  if (page === 'manual') $('manualModal').classList.add('open');
  if (page === 'backroom') $('backroomModal').classList.add('open');
  if (page === 'backroom' || page === 'darkroom') v4NavInfo();
  if (page === 'darkroom') $('darkroomModal').classList.add('open');
  if (page === 'develop') $('developModal').classList.add('open');
  // test hook: ?code=<key> fills the code box in Settings and runs the check like a tap would
  if (Q.get('code')) { $('proCode').value = Q.get('code'); $('verifyCode').click(); }
  // test hook: ?preview=<film id> opens that stock's preview page (engine samples)
  const pvId = Q.get('preview');
  if (pvId){
    const pf = state.films.find(x => x.id === pvId);
    if (pf){
      const open = () => { openFilmPreview(pf); if (Q.get('gate') === '1') tryLoadFilm(pf); };
      // ?gate=1 needs a roll with latent frames, so it waits for the autoshots to land
      if (HOOKS_OK && Q.get('gate') === '1' && Q.get('autoshot') === '1') setTimeout(open, 2400); else open();
    }
  }
  // test hooks: ?scans=1 shows the lab-scan shelf; ?plan=1 shows a restore plan for a sample file
  if (Q.get('scans') === '1'){ $('galleryModal').classList.add('open'); $('tabScans').click(); }
  if (Q.get('plan') === '1'){
    const px = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2/BEDRwAAA';
    const demo = { app: 'pocketroll', schemaVersion: BACKUP_SCHEMA, exported: new Date().toISOString(),
      counts: { rolls: 1, frames: 2, scans: 1 },
      rolls: [{ id: 'roll-demo-1', status: 'developed', cam: 'Olympus Trip 35', film: 'Kodak Gold 200', iso: 200, loadedAt: 1, developedAt: 2, frames: [{ u: px, t: px }, { u: px, t: px }] }],
      scans: [{ id: 'scan-demo-1', u: px, t: px, date: 3, cam: 'Olympus Trip 35', film: 'Kodak Gold 200' }],
      inCamera: { id: 'roll-demo-cam', status: 'shooting', filmId: 'gold200', cameraId: 'trip35', shotsLeft: 34, loadedAt: 4, frames: [{ u: px, t: px }] } };
    restoreFile(new File([JSON.stringify(demo)], 'pocketroll-backup.json', { type: 'application/json' }), { preview: true });
  }
  // spacebar is the shutter — but never while a page (roll/gallery/settings) is open
  document.addEventListener('keydown', (e) => { if (e.code === 'Space' && !document.querySelector('.modal.open')) { e.preventDefault(); pressRelease(); } });
}
window.FilmEngine = FilmEngine;
window.CAMERA_CAST = CAMERA_CAST;
if (document.getElementById('viewfinder')) {
  /* The leader screen must never freeze silently: however boot ends — feed, honest blocked,
     or an unexpected throw on some browser's state — the page opens into the app with the
     truth stated. The watchdog covers the one path no catch can see: a promise that never
     settles (a sensor request some browser leaves pending), after which the leader says so
     and steps aside instead of holding the phone hostage on "starting camera…". */
  setTimeout(() => {
    const b = $('bootScreen'), m = $('bootMsg');
    if (!b || b.classList.contains('gone')) return;
    if (m && m.textContent.trim() !== 'starting camera…') return; // boot is still speaking honestly
    bootSay('camera not answering · SETTINGS → RETRY CAMERA', 'blocked');
    bootHide();
  }, 20000);
  boot().catch(e => {
    bootSay('startup failed · ' + (e && e.message ? e.message : String(e)) + ' · reload the page', 'blocked');
    bootHide();
  });
}
