/* POCKETROLL — controls patch: declares, per body, the physical controls the real camera
   actually had: an exposure-compensation dial, a delay lever, a focus system. The app only
   shows a control on a body whose profile declares it, so this file is the gate.
   Rules: every marker needs a source (a manual, a spec sheet, or the camera's own scale) —
   a marker without one is refused; af/screen bodies get no marks (nothing to dial); marks
   run near → far so the last detent is the infinity rest. Idempotent: the patch writes
   only where a value differs, so running it again changes nothing. */
import { readFileSync, writeFileSync } from 'node:fs';

const FILE = 'assets/cameras.json';

/* Capability table — researched from the cameras' own manuals and published specs.
   A camera that never had a control gets nothing here, and the app prints nothing. */
const CAPS = {
  trip35: {
    focus_sys: { mode: 'zone', marks: [{ label: '1.2 m' }, { label: '∞' }],
      source: 'Olympus Trip 35 manual: zone-focusing scale printed on the lens barrel — two zones, close (about 1.2 m) and landscape (∞); nothing else to dial' },
  },
  instamatic: {
    focus_sys: { mode: 'zone', marks: [],
      source: 'Kodak Instamatic 100 series: fixed-focus lens set near the hyperfocal distance — the body carries no focus control at all' },
  },
  af35m: {
    focus_sys: { mode: 'af', marks: [],
      source: 'Canon AF35M: programmed electronic shutter with active infrared autofocus' },
    self_timer: { modes: [2, 10],
      source: 'Canon AF35M manual: self-timer lever on the right of the top plate' },
  },
  l35af: {
    focus_sys: { mode: 'af', marks: [],
      source: 'L35AF: built-in active infrared autofocus (the profile’s own focus_system)' },
  },
  t4: {
    focus_sys: { mode: 'af', marks: [],
      source: 'Yashica T4/T45: infrared non-scan autofocus with focus lock at half-press; no exposure-compensation dial, no self timer' },
  },
  contaxt2: {
    focus_sys: { mode: 'af', marks: [],
      source: 'Contax T2: program AE with active autofocus' },
    ev_comp: { range: 2, steps: '1/3',
      source: 'Contax T2 manual: exposure-compensation dial on the top plate, ±2 EV in third-stop increments' },
  },
  mju2: {
    focus_sys: { mode: 'af', marks: [],
      source: 'Olympus Stylus μ-II: hybrid active/passive autofocus with focus lock; no exposure-compensation control' },
    self_timer: { modes: [2, 10],
      source: 'Olympus Stylus μ-II manual: self-timer button beside the shutter release' },
  },
  gr1v: {
    focus_sys: { mode: 'af', marks: [],
      source: 'Ricoh GR1v: multi-point autofocus with AE/AF lock at half-press' },
    ev_comp: { range: 2, steps: '1/3',
      source: 'Ricoh GR1v manual: exposure correction ±2 EV in third stops, with auto bracketing across the correction' },
  },
  tc01: {
    focus_sys: { mode: 'af', marks: [],
      source: 'Minolta TC-1: active IR autofocus in 290 steps with AE/AF lock at half-press; the camera has no compensation dial and no timer' },
  },
  lca: {
    focus_sys: { mode: 'zone', marks: [{ label: '0.8 m' }, { label: '1.5 m' }, { label: '3 m' }, { label: '∞' }],
      source: 'https://camera-wiki.org/index.php?title=LOMO_LC-A&action=raw + https://rafcamera.com/pdf/em-lca.pdf — focus zone indicators for 0.8 / 1.5 / 3 m / ∞ printed inside the finder; English manual: "Focusing is performed by the distance scale"' },
  },
  xa: {
    focus_sys: { mode: 'rf', marks: [{ label: '0.7 m' }, { label: '1.5 m' }, { label: '3 m' }, { label: '∞' }],
      source: 'Olympus XA: focus knob coupled to the rangefinder patch in the window, distance scale marked from 0.7 m to ∞' },
  },
  rollei35: {
    focus_sys: { mode: 'scale', marks: [{ label: '0.7 m' }, { label: '1.5 m' }, { label: '3 m' }, { label: '∞' }],
      source: 'Rollei 35: focus knob on the lens barrel with a printed distance scale 0.7 m–∞; no coupled confirmation in the finder' },
  },
  p67: {
    focus_sys: { mode: 'screen', marks: [],
      source: 'Pentax 6×7: SLR — focus is confirmed through the focusing screen, there is no distance scale to dial' },
  },
  canonetql17: {
    focus_sys: { mode: 'rf', marks: [{ label: '0.6 m' }, { label: '1.5 m' }, { label: '3 m' }, { label: '∞' }],
      source: 'Canon Canonet QL17 GIII: focus knob coupled to the rangefinder patch, scale marked 0.6 m–∞ with parallax-compensated close focus' },
  },
  bigmini: {
    focus_sys: { mode: 'af', marks: [],
      source: 'Kodak Big Mini BM-201: infrared autofocus with focus lock at half-press; no compensation dial, no timer' },
  },
  ga645: {
    focus_sys: { mode: 'af', marks: [],
      source: 'Fujica GA645 Professional: hybrid active/passive autofocus with manual-mode focus lock' },
  },
  n35ti: {
    focus_sys: { mode: 'af', marks: [],
      source: 'Nikon 35Ti: active IR autofocus with a manual scale override; the scale override is not a marked dial the app can show' },
    ev_comp: { range: 2, steps: '1/3',
      source: 'Nikon 35Ti manual: exposure-compensation control ±2 EV' },
  },
  hexaraf: {
    focus_sys: { mode: 'af', marks: [],
      source: 'Konica Hexar AF: active IR autofocus in 290 steps with AE/AF lock at half-press; the finder patch stays a viewing aid, focus itself is not dialled' },
    ev_comp: { range: 2, steps: '1/2',
      source: 'Konica Hexar AF manual: exposure-compensation up/down button, ±2 EV' },
    self_timer: { modes: [2, 10],
      source: 'Konica Hexar AF manual: self-timer button on the top plate' },
  },
};

const MODES = ['af', 'zone', 'scale', 'rf', 'screen'];

const data = JSON.parse(readFileSync(FILE, 'utf8'));
if (!Array.isArray(data.cameras)) throw new Error('cameras.json has no cameras array');

let added = 0, unchanged = 0;
for (const cam of data.cameras){
  const caps = CAPS[cam.id];
  if (!caps){
    // a body not in the table must hold no declared control — nothing invented
    for (const k of ['ev_comp', 'self_timer', 'focus_sys']) if (cam[k]) throw new Error(`${cam.id} declares ${k} but is not in the capability table`);
    continue;
  }
  for (const [key, val] of Object.entries(caps)){
    if (!val.source) throw new Error(`${cam.id}.${key} has no source — markers without sources are refused`);
    if (key === 'ev_comp'){
      if (!(val.range === 1 || val.range === 2)) throw new Error(`${cam.id}.ev_comp range must be 1 or 2`);
    }
    if (key === 'self_timer'){
      const bad = !Array.isArray(val.modes) || val.modes.length !== 2 || val.modes[0] !== 2 || val.modes[1] !== 10;
      if (bad) throw new Error(`${cam.id}.self_timer must offer exactly the two delays [2, 10]`);
    }
    if (key === 'focus_sys'){
      if (!MODES.includes(val.mode)) throw new Error(`${cam.id}.focus_sys mode ${val.mode} is unknown`);
      if (val.mode === 'af' || val.mode === 'screen'){
        if (val.marks.length) throw new Error(`${cam.id}: an ${val.mode} body must declare no marks — nothing is invented`);
      } else {
        if (!Array.isArray(val.marks) || val.marks.length > 0 && !val.marks.every(m => typeof m.label === 'string' && m.label))
          throw new Error(`${cam.id}.focus_sys marks need labels`);
        // marks run near → far: a label holding ∞ must be last, so the knob rests at infinity
        const inf = val.marks.findIndex(m => m.label.includes('∞'));
        if (inf >= 0 && inf !== val.marks.length - 1) throw new Error(`${cam.id}: ∞ must be the last detent of the scale`);
      }
    }
    const cur = JSON.stringify(cam[key]);
    if (cur === JSON.stringify(val)){ unchanged++; continue; }
    cam[key] = val;
    added++;
  }
}

writeFileSync(FILE, JSON.stringify(data, null, 1) + '\n');
console.log(`${data.cameras.length} bodies checked · ${added} markers written · ${unchanged} already matched — every marker sourced, no control invented`);
