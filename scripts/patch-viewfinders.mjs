#!/usr/bin/env node
/* POCKETROLL — keeps the per-body viewfinder design in assets/cameras.json.
   A viewfinder is part of the body, not a shared interface: each profile declares what its
   own finder really shows, taken from the maker's manual or an authentic finder description.
   Nothing is added to make a finder look sophisticated: where a manual states a marking the
   entry uses its wording, where a finder is bare the entry says bare, and where a detail is
   unverifiable it is left out and recorded as UNKNOWN in docs/architecture.md.
   Idempotent: a profile that already carries a design with this id is left alone; `--check`
   only reports, `--rewrite` re-applies the table (used when research changes a design). */
import { readFileSync, writeFileSync } from 'node:fs';

const FILE = new URL('../assets/cameras.json', import.meta.url);
const CHECK = process.argv.includes('--check');
const REWRITE = process.argv.includes('--rewrite');

/* Schema — the per-camera viewfinder config, all geometry as a fraction of the picture the
   body displays, never pixels:
      id         design id, one per body
      optics     how the finder is built, and therefore how its boundary is drawn
      frame      false = a bare peep window with no projected boundary; a number = inset of the
                 picture boundary (0 = the viewfield edge or the ground screen IS the frame);
                 { h, v } = the boundary inset differently per axis, where a measurement gave an
                 asymmetric coverage (a GR1v prints 83% across and 81% down)
      parallax   subject distances (metres) at which the finder prints compensation marks
      parallaxPos 'top' = the compensation lines run along the TOP edge of the frame
      spotMeter  a spot meter's aiming circle projected in the glass; spotGeom declares its size
      nearShift  the projected boundary slides for close focus (a parallax-corrected frame)
      closeFrame a permanent second, inner close-range frame printed in the finder
      focus      none | afFrame | afMarks | crosshair | patch | zone | screen — the focusing aid
      focusShape rect | oval — the shape of a rangefinder spot; boxes — separate AF boxes
      focusGeom  the size of that aid, as fractions of the frame
      focusTone  'yellow' — a spot that appears in its own colour (a Canonet's)
      focusConfirm 'square' — an AF aid whose shape changes when focus locks (a GR1v's box)
      lamps      af | flash | battery | slow | over | under | ok — indicator lamps in the finder
      warn       the body's own mechanical exposure range: the scene is read at at_aperture, and
                 a lamp or a display answers when it asks slower_than / faster_than than the body
                 can show; text_slow / text_fast are the body's own boundary numerals, blink if
                 the body blinks them
      readout    null, or { kind: lcd | needle, shows: [...], striped: over-exposure zone,
               onPress: numerals appear on the half-press only, shutterScale: the fixed steps an
               LED scale prints, scale: the stops a needle scale prints, place: bottom | edge,
               compMark: the display prints a direction mark, not a value,
               derive: what its meter reads the scene at }
      meter      'aperture' + meterScale (+ meterTicks: the scale carries its own printed stops) —
               an aperture scale lit in the same window as the frame, reading against the shutter
               declared in derive
      ghosts     persistent beam-splitter ghost images in the field */

/* How the finder is built — the boundary style follows the optics, never a colour scheme:
   window   a plain peep window that projects nothing (a bare glass, no marks at all)
   albada   a projected bright picture frame (the Albada / reverse-Galilean finder)
   field    a Galilean whose window IS the field: the viewfield edge is the picture frame
   rf       thin projected framelines from the rangefinder window
   screen   a waist-level ground screen: the screen edge is the frame */
const OPTICS = ['window', 'albada', 'field', 'rf', 'screen'];
const FOCUS = ['none', 'afFrame', 'afMarks', 'crosshair', 'patch', 'zone', 'screen'];
const SHAPES = ['rect', 'oval', 'boxes'];   // a spot declares rect/oval; AF boxes belong to AF marks
const SHOWS = ['shutter', 'aperture', 'ev', 'iso', 'battery', 'focus', 'comp', 'af'];
const LAMPS = ['af', 'flash', 'battery', 'slow', 'over', 'under', 'ok'];
const KINDS = ['lcd', 'needle'];

/* One entry per body. Sources: maker manuals (cameramanuals.org / butkus.org / diaxa.com),
   camera-wiki.org, and authentic finder descriptions; sources are listed in
   docs/architecture.md. A lens aperture written here is the widest aperture that body's own
   meter reads at, quoted from its specification — it is what makes a derived numeral a
   reading of the scene instead of a decoration. Every mark carries its source; a detail that
   could not be verified is absent here and recorded as UNKNOWN in the docs. */
const VF = {
  // Olympus Trip 35 (camera-wiki.org, kataan.co.uk, manual) — an Albada finder projecting its
  // bright picture frame, parallax compensation marks for near focus (zone starts at 1.2 m), and
  // the zone-focus icons printed inside the glass. The icons' exact shapes are UNKNOWN, so the
  // indicator draws plain marks that follow the lens's two real detents. The red under-exposure
  // flag is a mechanical flag behind an opening below the finder that locks the release — it is
  // not projected, so nothing is drawn for it; the AUTO/"A" mark and read window are on the top
  // plate, not in glass.
  trip35: { optics: 'albada', frame: 0.035, parallax: [1.2], focus: 'zone', lamps: [] },
  // Kodak Instamatic — a plain peep window: no projected frame line, no marks, no readout.
  instamatic: { optics: 'window', frame: false, focus: 'none', lamps: [] },
  // Canon AF35M (manual: "shift the subject slightly to the lower right", camera-wiki.org:
  // "a red lamp glows on the left in the viewfinder" at half-press) — a reverse Galilean that
  // DOES print frame lines, with parallax compensation marks toward the top edge. Its infrared
  // AF works off the glass through separate windows and nothing in the glass confirms focus, so
  // no AF aid is drawn; the green zone index that jumps at release cannot be measured here and
  // stays UNKNOWN — not drawn. The red lamp answers the half-press.
  af35m: { optics: 'albada', frame: 0.03, parallax: [1.0], parallaxPos: 'top',
    focus: 'none', lamps: ['battery'] },
  // Nikon L35AF (Nikon instruction sheet, cameramanuals.org) — reverse-Galilean Albada-type
  // bright-frame finder, 0.52x magnification, approx. 85% frame coverage at infinity (frame
  // lines therefore sit ~7.5% inside the picture on each side), -1 dioptre. The sheet lists
  // the window's information verbatim: picture frame marks, parallax compensation frame
  // marks, autofocus frame marks, focus symbols and a focus indicator needle — nothing else,
  // so no lamps are drawn in the glass (flash ready light and battery warning live elsewhere).
  l35af: { optics: 'albada', frame: 0.075, parallax: [0.8, 1.0], focus: 'afFrame',
    focusGeom: { w: 0.26, h: 0.2 }, readout: { kind: 'needle', shows: ['focus'] } },
  // Yashica T4 Super / T5 (manual + authentic finder description) — a small Galilean window
  // that prints a close-range picture frame and a focusing frame with an OVAL reticle, plus
  // parallax correction marks; it projects no normal frame line, so no frame is drawn. At
  // half-press a green lamp lights for focus readiness and a red lamp for flash readiness
  // (red-eye mode) — the T4's flash is built in, so its profile carries it.
  t4: { optics: 'window', frame: false, closeFrame: true, focus: 'patch', focusShape: 'oval',
    focusGeom: { w: 0.16, h: 0.12 }, parallax: [0.7], lamps: ['af', 'flash'] },
  // Contax T2 (manual: "Display in the Viewfinder"; camera-wiki; program AE 1s–1/500 at the
  // Sonnar T* 38mm f/2.8) — projected picture frame, inner close-range frame, a focus frame
  // for the infrared AF, shutter numerals printed along the edge of the frame, a green focus
  // lamp and a flash lamp. L.T. appears when the scene asks slower than 1/30 s; over-exposure
  // blinks the body's own ceiling numeral, 1/500. No aperture display in the glass; the EV
  // compensation dial and battery state are top-plate, so nothing prints for them here.
  contaxt2: { optics: 'rf', frame: 0.02, closeFrame: true, focus: 'afFrame',
    focusGeom: { w: 0.22, h: 0.16 }, lamps: ['af', 'flash'],
    readout: { kind: 'lcd', shows: ['shutter'], place: 'edge', derive: { at_aperture: 2.8 } },
    warn: { at_aperture: 2.8, slower_than: 30, text_slow: 'L.T.', faster_than: 500,
      text_fast: '1/500', blink: true } },
  // Olympus Stylus / MJU-II (authentic finder description: "the whole viewfinder is the field
  // of view and picture frame; the lines are the close-up frame lines; the green dot indicates
  // focus lock") — the frame IS the viewfield edge; a centre crosshair doubles as the spot
  // meter's aiming area; a green AF lamp (blinking when focus fails) and a red flash-ready
  // lamp; the built-in flash is carried on the profile. No numerals in the glass.
  mju2: { optics: 'field', frame: 0, closeFrame: true, parallax: [0.9], focus: 'crosshair',
    focusGeom: { w: 0.14, h: 0.14 }, lamps: ['af', 'flash'] },
  // Ricoh GR1v (manual, cameramanuals.org — "High-resolution GR Lens 28mm F2.8") — a reverse
  // Galilean with an illuminated LCD overlay printing the frame, parallax correction marks at
  // 1.5 m and 0.7 m along the TOP edge (only shown for near focus), shutter numerals at the
  // left edge of the glass, distance symbols and an exposure-compensation indicator; it blinks
  // its own boundaries, 30 and 1/500. The AF indicator is a centre box that turns to a square
  // when focus locks. Measured coverage is 83% horizontally and 81% vertically, so the frame
  // inset is not a square. No aperture display in the glass.
  gr1v: { optics: 'albada', frame: { h: 0.085, v: 0.095 }, parallax: [0.7, 1.5],
    parallaxPos: 'top', focus: 'afMarks', focusShape: 'boxes', focusGeom: { w: 0.42, h: 0.22 },
    focusConfirm: 'square', lamps: [],
    readout: { kind: 'lcd', shows: ['shutter', 'comp'], place: 'edge', derive: { at_aperture: 2.8 } },
    warn: { at_aperture: 2.8, slower_than: 30, text_slow: '30', faster_than: 500,
      text_fast: '500', blink: true } },
  // Minolta TC-1 (camera-wiki.org: "half pressing the shutter button will display the shutter
  // speed, focus distance, focus confirmation in the viewfinder… Inside it displays the shutter
  // speed 8, 30, 125 and 500") — an aspheric/roof-prism real-image finder, NOT an LCD window:
  // the numerals answer the half-press only, so they stay dark until then; the meter reads at
  // the lens's own f/3.5. A spot meter aims through a circle projected in the glass — its size
  // is not quoted anywhere, so it is declared, drawn small, and marked UNKNOWN. Whether the
  // finder prints frame lines could not be verified: none are drawn. Its flash is built in;
  // the over/under lamps sit on the top plate, not in glass.
  tc01: { optics: 'window', frame: false, spotMeter: true, spotGeom: { w: 0.12 },
    focus: 'none', lamps: ['af'],
    readout: { kind: 'lcd', shows: ['shutter'], onPress: true, shutterScale: [8, 30, 125, 500],
      derive: { at_aperture: 3.5 } } },
  // Lomo LC-A (camera-wiki.org: frame lines, parallax error, Battery LED, low-light warning
  // LED, focus zone indicators printed inside the finder; manual verbatim: the red indicator
  // "should shine at the upper left corner" when the release knob is pressed part way) — an
  // Albada-type finder with frame lines, parallax marks toward the near-focus zones, and zone
  // focus icons that follow the lever's detents (0.8 / 1.5 / 3 m / infinity). The second
  // indicator warns a shutter slower than 1/30 s at the fixed f/2.8; its position and colour
  // are UNKNOWN, so it is drawn as an unplaced slow lamp.
  lca: { optics: 'albada', frame: 0.03, parallax: [0.8], focus: 'zone',
    lamps: ['battery', 'slow'], warn: { at_aperture: 2.8, slower_than: 30 } },
  // Olympus XA (instruction book, diaxa.com: "Confirm the shutter speed in the viewfinder… If
  // the shutter speed needle enters the striped, over-exposure warning zone…"; "the arrows
  // indicate parallax correction marks… frame the subject in the area under the 2 parallax
  // correction marks"; "turn the focusing lever until the double image in the central
  // rectangle fuses into one") — camera-wiki and first-hand accounts describe an Albada
  // brightline finder at about 0.55×; the instruction book is silent on frame lines, and that
  // tension is documented in the docs. The needle prints the body's own shutter scale, 1s to
  // 1/500, with the striped over-exposure zone at the bright end; the meter reads at the
  // Zuiko 35mm f/2.8's widest setting.
  xa: { optics: 'albada', frame: 0.03, parallax: [0.85, 1.0], focus: 'patch',
    focusShape: 'rect', focusGeom: { w: 0.2, h: 0.12 },
    readout: { kind: 'needle', shows: ['shutter'], striped: true,
      scale: [1, 2, 4, 8, 15, 30, 60, 125, 250, 500], derive: { at_aperture: 2.8 } } },
  // Rollei 35 (camera-wiki.org verbatim: "Bright line with no focussing aid or supplementary
  // information (later cameras had LED exposure indicators)") — a brightline finder with no
  // focusing aid. The LED variant prints three lamps stacked along the right edge, per a
  // first-hand Rollei-L account: red for over, green for correct, red for under. They are
  // driven by where the scene falls against the body's own leaf-shutter range at the fixed
  // Cassar f/3.5; the exact LED geometry is UNKNOWN, and the meter itself is read on the top
  // plate cut-out, not in glass.
  rollei35: { optics: 'albada', frame: 0.03, focus: 'none', lamps: ['over', 'ok', 'under'],
    warn: { at_aperture: 3.5, slower_than: 30, faster_than: 500 } },
  // Pentax 6×7 — an interchangeable finder system over a 6×7 ground screen: prism finders
  // cover about 90%, the waist-level finder 100%, magnification near 1.0×; TTL prism meters
  // carry a needle gauge without numerals; screens come micro-prism / grid / split-image.
  // Drawn as the waist-level body: the screen edge IS the frame, no projected lines, no
  // aid box, no readout.
  p67: { optics: 'screen', frame: 0, focus: 'screen', lamps: [] },
  // Canon Canonet QL17 GIII (camera-wiki.org) — "bright frame-lines that move diagonally
  // down and to the right when the camera is focused in the near-field, to correct for
  // parallax… Also lit by the same window is the meter, which shows the aperture being
  // selected… curiously, the scale skips f/2… The rangefinder spot is fairly large, bright
  // and rectangular, with soft edges, appearing yellow… persistent ghost images caused by the
  // beam-splitter." Shutter-priority EE, so the aperture is derived at the dial's 1/125; the
  // meter window carries its own printed f-stops.
  canonetql17: { optics: 'rf', frame: 0.03, nearShift: true, focus: 'patch',
    focusShape: 'rect', focusGeom: { w: 0.22, h: 0.16 }, focusTone: 'yellow', ghosts: true,
    meter: 'aperture', meterScale: [1.7, 2.8, 4, 5.6, 8, 11, 16], meterTicks: true,
    derive: { at_shutter: 125 } },
  // Konica Big Mini BM-201 (manual section "Finder frame and marks"; half-press account:
  // "trigger the auto-focus mechanism and allow the viewfinder to tell you whether the subject
  // is in focus") — a bright-frame finder printing a picture frame, an autofocus frame and
  // close-up compensation marks; a green AF lamp and a red flash-ready lamp are documented,
  // while the manual and a reviewer disagree on the close-up lamp's colour, so no close-up
  // lamp is drawn (UNKNOWN). Every numeral lives on an external LCD panel; the glass shows none.
  bigmini: { optics: 'albada', frame: 0.03, parallax: [0.6], focus: 'afFrame',
    focusGeom: { w: 0.2, h: 0.16 }, lamps: ['af', 'flash'] },
  // Fujifilm GA645 (authentic finder description; dantestella/glassbodies: Super EBC Fujinon
  // 60mm f/4) — a three-element reverse Galilean built in PORTRAIT orientation, about 0.5×,
  // with a static far frame (93% coverage) and a MOVING parallax-corrected near frame for
  // close focus (nearShift), a centre crosshair marking the AF area, and an LED readout along
  // the bottom edge giving aperture, shutter speed and focus distance with arrows — the
  // distance has nothing measurable to read from here, so it is not printed; a lightning-bolt
  // flash lamp; metering is through-the-finder at the lens's widest f/4. Fuji's documented
  // finder blue cast is a screen-tint question and stays UNKNOWN.
  ga645: { optics: 'rf', frame: 0.035, nearShift: true, focus: 'crosshair',
    focusGeom: { w: 0.12, h: 0.12 }, lamps: ['flash'],
    readout: { kind: 'lcd', shows: ['aperture', 'shutter'],
      derive: { at_aperture: 4, at_shutter: 125 } } },
  // Nikon 35Ti (authentic finder description; maker materials: projected LCD frame lines with
  // a display along the edge) — the LCD prints frame lines in the glass and, at near focus,
  // parallax compensation marks (the distance is not quoted; marks answer the focusing moment,
  // UNKNOWN). The display shows shutter speed OR aperture — only one at a time, and which one
  // is chosen is UNKNOWN, so the shutter side is drawn; a flash-ready lamp; the compensation
  // indicator is a direction mark, not a value. Auto-exposure reads at the Nikkor's widest
  // f/2.8. AF confirmation is the frame itself, not a numeral slot.
  n35ti: { optics: 'rf', frame: 0.03, parallax: [1.0], focus: 'afFrame',
    focusGeom: { w: 0.2, h: 0.16 }, lamps: ['flash'],
    readout: { kind: 'lcd', shows: ['shutter', 'comp'], compMark: true,
      derive: { at_aperture: 2.8 } } },
  // Konica Hexar AF (Wikipedia + cameraquest + manual) — motorized parallax-corrected
  // brightline framelines that slide for near focus (nearShift), centre crosshairs marking
  // the AF point, a green lamp lit at half-press, and ± LEDs for over/under against the
  // body's own exposure range, 30 s to 1/250 at the Hexar Lens f/2. Shutter speeds print on
  // the top-plate LCD, NOT in the finder; the focus-distance indicator's geometry is UNKNOWN,
  // so nothing is drawn for it. No numerals in the glass.
  hexaraf: { optics: 'rf', frame: 0.03, nearShift: true, focus: 'crosshair',
    focusGeom: { w: 0.14, h: 0.14 }, lamps: ['af', 'over', 'under'],
    warn: { at_aperture: 2, slower_than: 30, faster_than: 250 } },
};

/* Reject anything that would be an invented marking: an aid with no size, a size with no aid,
   an instrument the body does not have, a lamp on a body without a flash, a lamp warning about
   a bound that was never declared, two needles in one window, a frame on a window that projects
   none, a mark that follows no detent the body has. */
function bad(v, c){
  const p = [];
  if (!OPTICS.includes(v.optics)) p.push(`${c.id} unknown optics ${v.optics}`);
  if (v.optics === 'window' && v.frame !== false) p.push(`${c.id} a plain window projects no boundary`);
  if (v.optics === 'field' && v.frame !== 0) p.push(`${c.id} a field-frame body has no inset to declare`);
  if (v.optics === 'screen' && v.frame !== 0) p.push(`${c.id} a ground screen's edge is the frame`);
  if ((v.optics === 'albada' || v.optics === 'rf') && !(typeof v.frame === 'number' || (v.frame && typeof v.frame.h === 'number'))) p.push(`${c.id} a projected-frame finder needs a frame inset`);
  if (typeof v.frame === 'object'){
    if (v.optics !== 'albada') p.push(`${c.id} a per-axis frame belongs to a projected-frame finder`);
    for (const k of ['h', 'v']) if (!(+v.frame[k] > 0 && +v.frame[k] < 0.5)) p.push(`${c.id} frame ${k} must be a small inset fraction`);
  }
  if (v.parallaxPos){
    if (v.parallaxPos !== 'top') p.push(`${c.id} unknown parallax position ${v.parallaxPos}`);
    if (!(v.parallax || []).length) p.push(`${c.id} a parallax position without any marks`);
    if (!v.frame) p.push(`${c.id} an edge mark needs a frame to sit on`);
  }
  if (v.focus === 'screen' && v.optics !== 'screen') p.push(`${c.id} a focusing screen only exists behind a ground screen`);
  if (v.optics === 'screen' && v.focus !== 'screen') p.push(`${c.id} a ground screen has no other focusing aid`);
  if (v.spotMeter){
    if (!v.spotGeom || !(+v.spotGeom.w > 0.02 && +v.spotGeom.w < 0.3)) p.push(`${c.id} a spot circle needs a declared size`);
    if (v.optics === 'screen') p.push(`${c.id} a ground screen projects nothing`);
  } else if (v.spotGeom) p.push(`${c.id} a spot size given to a finder with no spot`);
  const aid = ['afFrame', 'afMarks', 'crosshair', 'patch'].includes(v.focus);
  if (aid && !v.focusGeom) p.push(`${c.id} a focusing aid without a size`);
  if (!aid && v.focusGeom) p.push(`${c.id} a size given to a finder that has no aid`);
  if (v.focus === 'zone' && !((c.focus_sys?.marks || []).length)) p.push(`${c.id} a zone indicator follows detents the knob does not have`);
  if (v.focusShape === 'boxes'){
    if (v.focus !== 'afMarks') p.push(`${c.id} AF boxes belong to AF marks, not this aid`);
  } else if (v.focusShape){
    if (v.focus !== 'patch') p.push(`${c.id} a spot shape is only declared for a rangefinder patch`);
  }
  if (v.focusShape && !SHAPES.includes(v.focusShape)) p.push(`${c.id} unknown spot shape ${v.focusShape}`);
  if (v.focusConfirm){
    if (v.focusConfirm !== 'square') p.push(`${c.id} unknown focus confirm ${v.focusConfirm}`);
    if (!(v.focus === 'afMarks' && v.focusShape === 'boxes')) p.push(`${c.id} a square lock needs AF boxes to turn into it`);
  }
  if (v.focusTone){
    if (v.focusTone !== 'yellow') p.push(`${c.id} unknown spot tone ${v.focusTone}`);
    if (v.focus !== 'patch') p.push(`${c.id} a spot tone is only declared for a rangefinder patch`);
  }
  /* a close-range frame needs a boundary to sit inside; bodies whose close-range frame IS
     the boundary they show (T4, MJU-II) declare none, so a bare window may still carry one */
  if (v.closeFrame && !(typeof v.frame === 'number' || v.frame === false)) p.push(`${c.id} a close-range frame needs a picture boundary to sit inside`);
  if (v.nearShift && typeof v.frame !== 'number') p.push(`${c.id} only a projected frame can slide for near focus`);
  if (v.ghosts && v.optics !== 'rf') p.push(`${c.id} ghost images come from a beam-splitter, not this optics`);
  if (v.meterTicks && v.meter !== 'aperture') p.push(`${c.id} printed meter ticks need a meter scale`);
  for (const l of v.lamps || []){
    if (!LAMPS.includes(l)) p.push(`${c.id} unknown lamp ${l}`);
    if (l === 'flash' && c.hud?.flash !== 'on') p.push(`${c.id} a flash lamp needs a body that has a flash`);
    if (l === 'battery' && !v.readout && !['af', 'zone'].includes(c.focus_sys?.mode)) p.push(`${c.id} a battery lamp needs a body whose electronics are powered`);
    if ((l === 'slow' || l === 'under') && !v.warn?.slower_than) p.push(`${c.id} a slow/under lamp with no slow bound to warn about`);
    if (l === 'over' && !v.warn?.faster_than) p.push(`${c.id} an over lamp with no bright bound to warn about`);
    if (l === 'ok' && !(v.warn?.slower_than && v.warn?.faster_than)) p.push(`${c.id} an in-range lamp needs both bounds`);
  }
  if (v.warn){
    const w = v.warn;
    if (!(+w.at_aperture > 0)) p.push(`${c.id} a warning needs the aperture its meter reads at`);
    if (!w.slower_than && !w.faster_than) p.push(`${c.id} a warning with no bound to warn about`);
    if (w.slower_than && !(+w.slower_than > 0)) p.push(`${c.id} slower_than must be a shutter time in seconds`);
    if (w.faster_than && !(+w.faster_than > 0)) p.push(`${c.id} faster_than must be a shutter denominator`);
    if ((w.text_slow || w.text_fast) && !(v.readout?.kind === 'lcd' && v.readout.shows.includes('shutter'))) p.push(`${c.id} warning numerals need a shutter display to blink in`);
    if (w.blink && !(w.text_slow || w.text_fast)) p.push(`${c.id} a blink needs a numeral to blink`);
  }
  if (v.meter){
    if (v.meter !== 'aperture') p.push(`${c.id} unknown meter ${v.meter}`);
    if (!Array.isArray(v.meterScale) || !v.meterScale.length) p.push(`${c.id} an aperture scale must print the f-stops it has`);
    for (const f of v.meterScale || []) if (!(+f > 0)) p.push(`${c.id} meter scale has a non-aperture value`);
    if (v.readout?.kind === 'needle') p.push(`${c.id} two needles in one window`);
  }
  const r = v.readout;
  if (r){
    if (!KINDS.includes(r.kind)) p.push(`${c.id} unknown readout kind ${r.kind}`);
    if (!Array.isArray(r.shows) || !r.shows.length) p.push(`${c.id} a readout that shows nothing is not a readout`);
    for (const s of r.shows || []) if (!SHOWS.includes(s)) p.push(`${c.id} unknown readout mark ${s}`);
    if (r.kind === 'needle' && (r.shows.includes('aperture') || r.shows.includes('battery'))) p.push(`${c.id} a needle shows the exposure scale, not numerals`);
    if (r.striped && !(r.kind === 'needle' && r.shows.includes('shutter'))) p.push(`${c.id} a striped warning zone belongs to a shutter needle`);
    if (r.place){
      if (r.kind !== 'lcd') p.push(`${c.id} a display placement belongs to a display`);
      if (!['bottom', 'edge'].includes(r.place)) p.push(`${c.id} unknown readout place ${r.place}`);
    }
    if (r.compMark && !r.shows.includes('comp')) p.push(`${c.id} a direction mark needs a compensation slot`);
    if (r.scale){
      if (r.kind !== 'needle' || !r.shows.includes('shutter')) p.push(`${c.id} a printed scale belongs to a shutter needle`);
      for (const s of r.scale) if (!(+s > 0)) p.push(`${c.id} needle scale values must be shutter denominators`);
    }
    if (r.shutterScale){
      if (!r.shows.includes('shutter')) p.push(`${c.id} a shutter scale with no shutter numeral`);
      for (const s of r.shutterScale) if (!(+s > 0)) p.push(`${c.id} shutter scale values must be shutter denominators`);
    }
    const d = r.derive;
    if (r.kind === 'lcd' && !d && r.shows.includes('shutter') && !c.hud?.shutter) p.push(`${c.id} a shutter numeral with nothing to read from`);
  }
  /* a meter reads the scene at the aperture or the shutter its body is built around; that is
     declared on the readout, or on the design when the meter itself is the only display */
  const d = v.derive || r?.derive;
  if (d){
    if (d.at_aperture !== undefined && !(+d.at_aperture > 0)) p.push(`${c.id} derive at_aperture must be an aperture`);
    if (d.at_shutter !== undefined && !(+d.at_shutter > 0)) p.push(`${c.id} derive at_shutter must be a shutter denominator`);
    if (d.at_aperture && !r?.shows.includes('shutter')) p.push(`${c.id} deriving a shutter needs a shutter numeral`);
    if (d.at_shutter && !r?.shows.includes('aperture') && v.meter !== 'aperture') p.push(`${c.id} deriving an aperture needs an aperture display`);
  }
  return p;
}

const j = JSON.parse(readFileSync(FILE, 'utf8'));
let added = 0, kept = 0;
const problems = [];
for (const c of j.cameras){
  const spec = VF[c.id];
  if (!spec){ problems.push(`${c.id} has no viewfinder research`); continue; }
  const full = { id: `${c.id}-vf`, closeFrame: false, nearShift: false, ghosts: false,
    parallax: [], parallaxPos: null, lamps: [], spotMeter: false, spotGeom: null,
    focus: 'none', focusShape: null, focusGeom: null, focusTone: null, focusConfirm: null,
    warn: null, readout: null, meter: null, meterScale: null, meterTicks: false, ...spec };
  problems.push(...bad(full, c));
  if (c.viewfinder && c.viewfinder.id === full.id && !REWRITE){ kept++; continue; }
  c.viewfinder = full;
  added++;
}
for (const p of problems) console.log('PROBLEM', p);
if (problems.length){ console.log('NOT WRITTEN — fix the table above'); process.exit(1); }
if (CHECK){ console.log(`viewfinders ok · ${kept} kept · ${added} would be applied · ${j.cameras.length} bodies`); process.exit(0); }
writeFileSync(FILE, JSON.stringify(j, null, 2) + '\n');
console.log(`cameras.json · ${added} viewfinder designs applied · ${kept} kept · ${j.cameras.length} bodies`);
