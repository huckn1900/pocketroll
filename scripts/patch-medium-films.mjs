// scripts/patch-medium-films.mjs — idempotent: give every film profile an explicit format,
// and ship the first MEDIUM FORMAT (120) collection as independently calibrated variants.
// Why a format field exists: compatibility must be a machine-readable fact, never inferred
// from a film's name or ISO number. A 135 cassette fits 35mm bodies; a 120 roll fits the
// medium-format bodies whose gate names 120. The camera still decides frame geometry and
// capacity; a film profile states only which rolls it is made for.
//
// Why the 120 variants are calibrated separately: a 120 negative is roughly twice the linear
// size of a 135 frame of the SAME emulsion. Rendered into comparable output pixels, grain
// clumps read finer, and highlight gradation on a larger negative is longer — so grain size
// and strength come down (~0.6× size, ~0.8× strength: the density stays close, the clumps
// shrink) and highlights rise slightly, while the emulsion's colour response, white balance,
// contrast curve and saturation stay shared with its family (film_family links them).
// Copying the 35mm numbers and changing the film name would claim a format that changes
// nothing, which is not true of a larger negative.
import fs from 'node:fs';

const FORMAT_135 = ['135'];
// The first twelve medium-format collection: five emulsions that ship as 120 rollfilm in
// real life too. Each id is its family id + '-120'; each is Pro content (patch-tiers).
const MF = {
  'portra400-120': {
    family: 'portra400',
    story: "Portra's latitude on a 6×7 negative: peachy highlights, olive shadows, grain finer where a larger negative prints. Same emulsion family as Portra 400 35mm; these parameters are calibrated for the 55×70mm gate.",
    grain_size: 0.68, grain_strength: 0.26, highlights: 0.56, halation: 0.16,
  },
  'ektar100-120': {
    family: 'ektar100',
    story: "Ektar's dense saturation on 120: vivid reds and greens on a 6×4.5 negative, finer grain at print scale. Same emulsion family as Ektar 100 35mm; these parameters are calibrated for the 41.5×56mm gate.",
    grain_size: 0.44, grain_strength: 0.15, highlights: 0.33, halation: 0.11,
  },
  'hp5plus-120': {
    family: 'hp5plus',
    story: 'HP5 Plus on 120: softer midtones than Tri-X, forgiving and pushable, with grain finer where a larger negative prints. Same emulsion family as HP5 Plus 35mm; these parameters are calibrated for 120 rollfilm.',
    grain_size: 0.78, grain_strength: 0.38, highlights: 0.40, halation: 0.09,
  },
  'trix400-120': {
    family: 'trix400',
    story: 'Tri-X at medium-format scale: the grain of reportage, present but finer on a 6×7 negative, dramatic midtones intact. Same emulsion family as Tri-X 400 35mm; these parameters are calibrated for the 55×70mm gate.',
    grain_size: 0.98, grain_strength: 0.44, highlights: 0.26, halation: 0.11,
  },
  'velvia50-120': {
    family: 'velvia50',
    story: "Velvia's punch on 120: extreme saturation and deep blacks laid on a larger negative, grain nearly invisible at print scale. Same emulsion family as Velvia 50 35mm; these parameters are calibrated for 120 rollfilm.",
    grain_size: 0.34, grain_strength: 0.11, highlights: 0.33, halation: 0.06,
  },
};

const doc = JSON.parse(fs.readFileSync('assets/films.json', 'utf8'));
let changed = 0;

// 1. Every existing profile declares its format explicitly — never inferred.
for (const f of doc.films) {
  if (!Array.isArray(f.format)) { f.format = FORMAT_135; changed++; }
  // 2. Emulsion families: a base stock names the family its format variants belong to.
  if (MF[f.id] === undefined && !f.film_family && Object.keys(MF).some(k => MF[k].family === f.id)) {
    f.film_family = f.id; changed++;
  }
}

// 3. The 120 variants: built from the family's own parameters, then format-calibrated.
// A variant keeps the emulsion identity (type, ISO, tone response, can, lab chemistry later)
// and changes only what the format physically changes. Independent profile ids, so each
// can be tuned without touching its 35mm sibling.
for (const [id, m] of Object.entries(MF)) {
  if (doc.films.some(f => f.id === id)) continue;
  const base = doc.films.find(f => f.id === m.family);
  if (!base) throw new Error(`medium-format variant ${id} has no family profile ${m.family}`);
  doc.films.push({
    id, brand: base.brand, name: base.name, type: base.type, iso: base.iso,
    status: base.status || 'current', era: base.era, story: m.story,
    filter_params: { ...base.filter_params,
      grain_size: m.grain_size, grain_strength: m.grain_strength,
      highlights: m.highlights, halation: m.halation },
    leak_prob: base.leak_prob, leak_strength: base.leak_strength,
    format: ['120'], film_family: m.family,
    tier: 'pro', can: base.can,
  });
  changed++;
}

fs.writeFileSync('assets/films.json', JSON.stringify(doc, null, 1));

// sanity: formats are declared on every profile, tokens are real format codes only,
// a variant's speed and emulsion type match its family, and colour matrices stay valid.
const again = JSON.parse(fs.readFileSync('assets/films.json', 'utf8')).films;
const bad = again.filter(f =>
  !Array.isArray(f.format) || f.format.length === 0 || !f.format.every(t => t === '135' || t === '120')
  || (f.film_family !== undefined && !again.some(x => x.id === f.film_family)));
if (bad.length) throw new Error('bad format/family declaration: ' + bad.map(f => f.id).join(', '));
for (const f of again) {
  if (f.format.includes('120')) {
    const base = again.find(x => x.id === f.film_family);
    if (!base) throw new Error(`${f.id} names no family`);
    if (f.iso !== base.iso) throw new Error(`${f.id} changes the family's emulsion speed`);
    if (f.type !== base.type) throw new Error(`${f.id} changes the family's emulsion type`);
    if (f.id !== `${base.id}-120`) throw new Error(`${f.id} does not follow the <family>-120 id rule`);
  }
  const m = f.filter_params.rgb_matrix;
  const rows = [0, 1, 2].map(i => m[i * 3] + m[i * 3 + 1] + m[i * 3 + 2]);
  if (rows.some(v => Math.abs(v - 1) > 0.02)) throw new Error(`${f.id} colour matrix row does not sum to 1`);
}
if (bad.some(f => f.format.includes('120') && !f.film_family)) throw new Error('120 profile without film_family');
const ids = again.map(f => f.id);
if (new Set(ids).size !== ids.length) throw new Error('duplicate film ids');
const mfCount = again.filter(f => f.format.includes('120')).length;
console.log(`assets/films.json: ${again.length} films (${again.length - mfCount} 135 · ${mfCount} 120), ${changed} changes`);
if (mfCount !== Object.keys(MF).length) throw new Error('120 collection incomplete');
