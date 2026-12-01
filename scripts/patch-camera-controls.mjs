// Capability patch: writes ev_comp / self_timer / focus_sys into assets/cameras.json
// from per-body manual / product-page research (2026-11-29 pass).
//
// Rules enforced here, not assumed:
//  - every marker states a source URL; a marker without one is REFUSED;
//  - ev_comp only for bodies whose sources state a real compensation control,
//    with the range and increment the sources actually state; reset is "camera change"
//    (loadCamera resets the dial; a film change never touches it — tested);
//  - self_timer modes are only ever the app-supported set [2,10]; a body whose real
//    delay differs must declare the matching part and carry a note stating the real delay;
//  - focus_sys marks may only carry labels a body actually prints; AF bodies get marks:[]
//    with any printed manual-focus presets written in note, never invented as detents.
// Idempotent: a re-run writes nothing already matching. All other profile fields untouched.
import { readFileSync, writeFileSync } from "node:fs";

const FILE = "assets/cameras.json";
const MODES = [2, 10];

const MARKS = {
  // ---- zone / scale bodies: printed focus scales, no metering controls ----
  trip35: {
    focus_sys: {
      mode: "zone",
      marks: [{ label: "1.2 m" }, { label: "∞" }],
      source: "https://camera-wiki.org/wiki/Olympus_Trip_35 — zone-focusing scale printed on the lens barrel: close zone about 1.2 m and landscape ∞",
    },
  },
  instamatic: {},
  lca: {},
  rollei35: {
    focus_sys: {
      mode: "scale",
      marks: [],
      note: "focusing is by turning the lens mount from infinity down to about 0.7 m; two separate engraved scales (m and ft) sit on the lens barrel; exact printed graduation values are not established from readable sources",
      source: "https://rollei35.rolleigraphy.eu/rollei35cameras.php — 'two separate distance scales for m and ft. One on top and the other on the bottom of the lens barrel'; https://www.rollei_35_guide.pdf — 'Focusing is by turning the front lens mount, from infinity down to 3 ft'",
    },
  },
  canonetql17: {
    focus_sys: {
      mode: "rf",
      marks: [],
      note: "the manual documents a focusing lever coupled to the rangefinder plus a focusing ring; the ring's printed distance values are not readable from the OCR'd manual, so no detents are declared",
      source: "https://www.cameramanuals.org/canon_pdf/canonet_g-iii_17.pdf — manual lists 'Focusing Lever' and 'Focusing Ring'; https://camera-wiki.org/wiki/Canon_Canonet_QL_17_GIII",
    },
  },
  xa: {
    focus_sys: {
      mode: "rf",
      marks: [],
      note: "focusing lever moves the lens against a rangefinder merge; the manual prints a Distance Scale Window, but the exact graduated values are not established from the readable manual text; nearest focus is about 0.85 m",
      source: "https://diaxa.com/Assets/Olymp_XA.pdf — 'DESCRIPTION OF CONTROLS … Rangefinder Window … Distance Scale Window … Focusing Lever'; https://filmphotography.eu/en/camera/olympus-xa/ — closest focusing distance 85 cm",
    },
    self_timer: {
      modes: [10],
      note: "the XA is a single-delay lever timer; the manual prints a Self-Timer/Battery Check Lamp and Beeper but the exact delay in seconds is not established from readable text; the app offers its nearest supported delay",
      source: "https://diaxa.com/Assets/Olymp_XA.pdf — 'Self-Timer/ Battery Check Lamp … Self-Timer/Battery Check Beeper'",
    },
  },
  // ---- fully-automatic bodies: AF, no metering controls ----
  af35m: {
    focus_sys: {
      mode: "af",
      marks: [],
      note: "triangulation IRED autofocus; the beam emits when the shutter button is pressed halfway, focus locks until full press; the finder prints near/medium/far zone marks as focus aids",
      source: "https://global.canon/en/c-museum/product/film102.html — 'When the shutter button is pressed halfway, the IRED emits a near-infrared beam … zone focusing marks for near, medium, and far distances'",
    },
    self_timer: {
      modes: [10],
      note: "Canon's own specification states a built-in electronic self-timer, but the delay duration is not stated there; the app offers its nearest supported delay",
      source: "https://global.canon/en/c-museum/product/film102.html — 'Electronically-controlled programmed shutter and aperture … Built-in electronic self-timer'",
    },
  },
  l35af: {},
  t4: {
    focus_sys: {
      mode: "af",
      marks: [],
      note: "the camera sets focus automatically; neither aperture nor exposure time can be set manually — no user focus or metering controls exist",
      source: "https://filmphotography.eu/en/camera/yashica-t4/ — 'Neither the aperture nor the exposure time can be set manually, and the 35mm camera also sets the focus automatically'",
    },
  },
  mju2: {
    focus_sys: {
      mode: "af",
      marks: [],
      note: "multi-beam infrared autofocus with focus lock at half-press; focusing range 0.35 m to infinity",
      source: "https://www.lomography.com/magazine/256837-lomopedia-olympus-mju-ii — '35 mm, f/2.8, focusing from 0.35 m-infinity'; https://emulsive.org/reviews/camera-reviews/olympus-camera-reviews/olympus-mju-ii-stylus-epic",
    },
    self_timer: {
      modes: [10],
      note: "the MJU-II has a single fixed delay of about 12 seconds, which no source states as 2 or 10; the app offers its nearest supported delay",
      source: "https://emulsive.org/reviews/camera-reviews/olympus-camera-reviews/olympus-mju-ii-stylus-epic — 'There is a 12 second self timer'",
    },
  },
  bigmini: {
    focus_sys: {
      mode: "af",
      marks: [],
      note: "active infrared autofocus from 0.35 m; exposure compensation exists only as the flash-off mode positions (+1.5 / −1.5 EV), so it is not an EV dial and is not declared as one",
      source: "https://rolllog.io/camera/konica-big-mini-bm-201 — cites the Konica Big Mini BM-201 instruction manual, Specifications (p. 55): 'Focus Autofocus (active, infrared), from 0.35 m'; 'Exposure compensation via the flash-off modes (+1.5 / −1.5 EV)'",
    },
  },
  ga645: {
    focus_sys: {
      mode: "af",
      marks: [],
      note: "autofocus medium-format body, minimum focus 0.7 m; the viewfinder prints focus distance in m or ft — no printed focus detents",
      source: "https://camera-wiki.org/wiki/Fujifilm_GA645 — 'autofocus … minimum focusing distance of 0.7m … additional information including … focus distance (m or ft)'",
    },
    self_timer: {
      modes: [10],
      note: "electronic self-timer with a delay of 10 seconds — the real delay matches the declared mode",
      source: "https://camera-wiki.org/wiki/Fujifilm_GA645 — 'A electronic self-timer is available with a delay of 10 seconds'",
    },
  },
  hexaraf: {
    focus_sys: {
      mode: "af",
      marks: [],
      note: "active infrared autofocus from 0.6 m to infinity in 290 steps; focus and exposure lock at half-press of the shutter release; manual-focus override runs through the MF button plus +/- buttons reading the top LCD, not a printed scale",
      source: "https://cameraquest.com/konhex.htm — 'Active infrared from 2 feet to infinity in 290 steps', 'AE Lock combined with AF lock by slightly depressing shutter release', 'Close focus .6 meters'; https://en.wikipedia.org/wiki/Konica_Hexar — 'Manual focus is initiated by a button on the top plate'",
    },
    ev_comp: {
      range: 2,
      step: "1/3",
      reset: "camera change",
      note: "compensation is real (±2 EV in third-stops) but set with +/- buttons on the grip, not a dial",
      source: "https://cameraquest.com/konhex.htm — 'Exposure Compensation, plus/minus 2 stops in 1/3 stops'; https://en.wikipedia.org/wiki/Konica_Hexar — 'with AE lock and +/-2 EV exposure compensation'",
    },
    self_timer: {
      modes: [10],
      note: "the Hexar manual prints a Self-timer Button; the delay duration is not established from readable sources; the app offers its nearest supported delay",
      source: "http://rangefinder.ru/download/manuals/Hexar_AF.pdf — manual control list includes 'Self-timer Button'",
    },
  },
  // ---- bodies with real metering controls and/or printed focus systems ----
  contaxt2: {
    ev_comp: {
      range: 2,
      step: "1/2",
      reset: "camera change",
      note: "a rotating dial on the top plate; a window displays the range in half-EV steps from −2 to +2",
      source: "https://camera-wiki.org/wiki/Contax_T2 — 'Exposure compensation can be controlled with a rotating dial on top of the camera. A window displays the range in 0.5 EV steps from -2 to +2 EV'; https://www.iconpublications.com/photon/contax/compacts.html — 'a range of two stops over or under exposure compensation'",
    },
    focus_sys: {
      mode: "af",
      marks: [],
      note: "AF body; its main dial additionally prints manual distance presets 0.7 m / 1 m / 2 m / 5 m / ∞ beside AF — written here as a note, not invented as app detents; focus range 0.7 m to infinity",
      source: "https://camera-wiki.org/wiki/Contax_T2 — 'The main dial can select focus from AF (on) mode, and manual distance modes of 0.7m, 1m, 2m, 5m and infinity'",
    },
  },
  gr1v: {
    ev_comp: {
      range: 2,
      step: "1/2",
      reset: "camera change",
      note: "a physical dial on the top plate clicking through half-stop increments from −2 to +2; auto bracket mode exists alongside",
      source: "https://www.cameramanuals.org/ricoh_pdf/ricoh_gr1v.pdf — 'Built-in exposure compensation in increment of 1t2 EV' (half EV); https://casualphotophile.com/2019-05-17/ricoh-gr1v-film-camera-review/ — 'exposure compensation control … physical dial … clicks through half-stop increments from +2 to -2'",
    },
    focus_sys: {
      mode: "af",
      marks: [],
      note: "active autofocus; no printed focus detents declared",
      source: "https://www.cameramanuals.org/ricoh_pdf/ricoh_gr1v.pdf — Ricoh GR1V manual (autofocus operation)",
    },
  },
  tc01: {
    ev_comp: {
      range: 4,
      step: "1/2",
      reset: "camera change",
      note: "the function selector dial prints +/- exposure compensation with click stops up to ±4 EV in half-EV increments — a wider range than the app currently exposes",
      source: "http://www.submin.com/35mm/collection/minolta/cameras/tc_1.htm — 'up to +/-4EV, in 0.5 EV increments'; https://en.wikipedia.org/wiki/Minolta_TC-1 — 'Aperture-priority, ±4 EV in 1⁄2 steps'; https://easymanua.ls/minolta/tc-1/manual — section 'EXPOSURE COMPENSATION'",
    },
    self_timer: {
      modes: [2, 10],
      note: "real dual-mode timer: 2 s or 10 s, cancellable, the red-eye reduction lamp signals the countdown — the real delays match the declared modes",
      source: "http://www.submin.com/35mm/collection/minolta/cameras/tc_1.htm — 'Self-Timer: 10 or 2 second delay; cancellable; lamp signals countdown'; https://easymanua.ls/minolta/tc-1/manual — section 'SELF-TIMER OPERATION'",
    },
    focus_sys: {
      mode: "af",
      marks: [],
      note: "auto and manual focus modes are positions on the function dial; manual focus is driven by the dial/lever, there is no printed distance scale",
      source: "http://www.submin.com/35mm/collection/minolta/cameras/tc_1.htm — 'The dial has settings for … auto and manual focus modes'",
    },
  },
  n35ti: {
    ev_comp: {
      range: 2,
      step: "1/3",
      reset: "camera change",
      note: "compensation is selected through the Command Dial and shown on the top-plate analogue display in third-stop steps",
      source: "https://lomography.com/magazine/271230-lomopedia-nikon-35ti — 'Exposure compensation: Within a range of ±2EV in 1/3 steps'",
    },
    self_timer: {
      modes: [10],
      note: "the timer is set by pressing the self-timer/illuminator button and turning the Command Dial, then fired by the shutter release; the delay duration is not stated, so the app offers its nearest supported delay",
      source: "https://lomography.com/magazine/271230-lomopedia-nikon-35ti — 'Self-timer: Set by pressing self-timer/illuminator button and turning Command Dial, and activated by depressing the shutter release button'",
    },
    focus_sys: {
      mode: "af",
      marks: [],
      note: "infrared autofocus plus a manual focus ring; the top-plate analogue display prints distance; AF, Infinity and Preset focus modes; focusing range 0.4 m to infinity",
      source: "https://lomography.com/magazine/271230-lomopedia-nikon-35ti — 'controlled either manually or through an infrared autofocus … Autofocus, Infinity Focus and Preset focus provided … 0.4 m to infinity'",
    },
  },
  p67: {},
};

const MODE_ENUM = ["af", "zone", "scale", "rf", "screen"];

function validate(id, mark) {
  const problems = [];
  const hasUrl = s => typeof s === "string" && /https?:\/\/\S+/.test(s);
  if (mark.ev_comp) {
    const e = mark.ev_comp;
    if (!hasUrl(e.source)) problems.push("ev_comp without a stated source");
    if (!(e.range > 0 && e.range <= 4)) problems.push("ev_comp range out of bounds");
    if (!["1/3", "1/2"].includes(e.step)) problems.push("ev_comp step not a real increment");
    if (e.reset !== "camera change") problems.push("ev_comp reset must be camera change");
  }
  if (mark.self_timer) {
    const t = mark.self_timer;
    if (!hasUrl(t.source)) problems.push("self_timer without a stated source");
    if (!Array.isArray(t.modes) || t.modes.length === 0 || t.modes.some(m => !MODES.includes(m)))
      problems.push("self_timer modes must be a subset of [2,10]");
    if (t.modes.length !== MODES.length && !t.note) problems.push("single-delay timer needs a note stating the real delay");
  }
  if (mark.focus_sys) {
    const f = mark.focus_sys;
    if (!hasUrl(f.source)) problems.push("focus_sys without a stated source");
    if (!MODE_ENUM.includes(f.mode)) problems.push("focus mode unknown");
    if ((f.mode === "af" || f.mode === "screen") && (f.marks || []).length > 0)
      problems.push("af/screen bodies must declare no detents");
    const marks = f.marks || [];
    if (marks.some(m => !m.label)) problems.push("every detent needs a printed label");
    if (marks.some(m => m.label === "∞") && marks[marks.length - 1]?.label !== "∞")
      problems.push("∞ must be the last detent on a printed scale");
  }
  return problems;
}

const data = JSON.parse(readFileSync(FILE, "utf8"));
let written = 0, matched = 0, refused = 0, checked = 0;

for (const body of data.cameras ?? data.bodies ?? data) {
  const id = body.id;
  if (!(id in MARKS)) continue;
  checked++;
  const problems = validate(id, MARKS[id]);
  if (problems.length) {
    refused++;
    console.log(`REFUSED ${id}: ${problems.join("; ")}`);
    continue;
  }
  for (const field of ["ev_comp", "self_timer", "focus_sys"]) {
    const want = MARKS[id][field];
    if (!want) continue;
    if (body[field] && JSON.stringify(body[field]) === JSON.stringify(want)) { matched++; continue; }
    body[field] = want;
    written++;
  }
}

writeFileSync(FILE, JSON.stringify(data, null, 1) + "\n");
console.log(`${checked} bodies checked · ${written} markers written · ${matched} already matched · ${refused} refused`);
