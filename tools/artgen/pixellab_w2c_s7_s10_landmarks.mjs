#!/usr/bin/env node
// Lane W2C — Core S7–S10 landmark upgrade (PixelLab `/generate-image-v2`).
// Replaces the 19 procedural Track-L landmarks of Core S7 (4), S8 (8) and S9 (7) and adds 3 Core S7 volcanic
// and 2 Core S10 reactor-trench set-pieces (24 PixelLab landmarks). Every NB3 landmark source stays untouched.
//
// Modes:
//   --build (default)     Deterministic offline rebuild of all 4 packs from committed 1x sources only
//                         (`pl_sources/`, `nb3_sources/`, `sources/`) via tools/spritegen/buildCoreS{7,8,9,10}Landmarks.ts.
//                         Zero PixelLab API access, zero `agents/` cache.
//   --check               Validates every committed `pl_sources/*.png` (colours, forbidden bands, widths, ids) and
//                         verifies each pack's landmarks.png + manifest.json is byte-identical to the rebuild.
//   --generate [keys...]  Sequential cached PixelLab calls into gitignored `agents/pixellab-upgrade/w2c/`
//                         (LANE_CAP 420 gens, estCost 15 pre-call guard, subscription >= estCost + 50,
//                         USD credit untouched, every usage record `type === 'generations'`) + 4x contact sheets.
//   --sheets [keys...]    Rebuilds labelled 4x contact sheets from the raw cache.
//   --curate [types...]   Cleans the curated raw candidates into committed 1x `pl_sources/pl_<type>.png` (body only;
//                         the pack builders bake the unified #0b0d1a @ 150 45-degree SE cast shadow).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../gfx/cli.mjs';
import { readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import {
  analyzeImage,
  applySelectiveOutline,
  buildPaletteEntries,
  cleanImage,
  countOrphanPixels,
  hexToRgb,
  isForbiddenMagenta,
  quantiseToPalette,
  rgbToHsv,
  snapDownscale,
} from './clean.mjs';
import { trimAlpha } from './landmarkShadow.mjs';
import { eliminateAllOrphans } from './nb3.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..', '..');
const RAW_DIR = join(REPO_ROOT, 'agents', 'pixellab-upgrade', 'w2c');
const SHEETS_DIR = join(RAW_DIR, 'sheets');

const LANE_CAP = 420;
const EST_COST = 15;
const MIN_LEFT = 50;
const FORBIDDEN_ID_RE = /hangar|bunker|depot|battery/;
const K = '#0b0d1a';

// ── Palettes (<= 16 entries, all include the #0b0d1a outline; zero hazard yellow, zero bullet-band magenta) ──
// Core S7 palettes mirror the NB3 volcanic landmark palettes in buildCoreS7Landmarks.ts.
const PALS = {
  s7_foundry: [
    K, '#1c171a', '#2e2624', '#4f4038', '#9c7a5c', // foundry iron & basalt
    '#252c39', '#414a5a', '#677284', '#a2adbb',    // riveted steel
    '#581d15', '#8c301e', '#bb5330', '#e5925e',    // hammered copper
    '#b84410', '#e0821c',                          // molten glow (h <= 32)
  ],
  s7_coolant: [
    K, '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', // steel pad & bands
    '#0f242c', '#1c4752', '#2c707a', '#4ca0a4', '#8ed4cc',    // muted gunship teal
    '#581d15', '#8c301e', '#bb5330', '#e5925e',               // copper pipe
  ],
  s7_obsidian: [
    K, '#191724', '#2a2734', '#3b3640', '#4a4248', '#60545a', '#736563', '#927d6e', '#b8a287', // basalt ramp
    '#2e1e24', '#581d15', '#8c301e', '#b84410', '#e0821c',                                   // ember fissures
  ],
  s7_ash: [
    K, '#191724', '#2a2734', '#3b3640', '#60545a', '#927d6e', // basalt & ash
    '#252c39', '#414a5a', '#677284', '#a2adbb',               // steel
    '#581d15', '#8c301e', '#bb5330', '#e5925e',               // copper
    '#e0821c',                                                // ember accent
  ],
  // Core S8: core_s8.json steel + rig (oxide red, warm signal cream, sea teal)
  s8_rig: [
    K, '#101927', '#192939', '#283b4b', '#344858', '#495e68', '#768779', '#b7c2b3', '#d7dfcd',
    '#612527', '#87302a', '#aa3f2c', '#e5ac72',
    '#1d5f61', '#3a866d', '#c1e3d8',
  ],
  // Core S9: the NB3 fortress landmark palettes from buildCoreS9Landmarks.ts
  s9_casemate: [
    K, '#0a0d14', '#181d28', '#2b3242', '#525d70', '#b4bfce', // citadel iron
    '#252c39', '#414a5a', '#677284', '#a2adbb',               // crane gunmetal
    '#2a1210', '#57231a', '#8a3a22', '#b8602c',               // rust ribs
    '#4ca0a4',                                                // teal sensor
  ],
  s9_pylon: [
    K, '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', // crane gunmetal
    '#2a1210', '#57231a', '#8a3a22', '#b8602c', '#e09048',    // copper fins
    '#0f242c', '#1c4752', '#4ca0a4', '#8ed4cc',               // teal crystal
  ],
  s9_signal: [
    K, '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', // crane gunmetal
    '#2a1210', '#57231a', '#8a3a22', '#b8602c',               // copper trim
    '#0e2a4a', '#1f5a8a', '#58a8d8', '#d8f4ff',               // signal glass
  ],
  // Core S10: LM_PAL_GLOW from buildCoreS10Landmarks.ts
  s10_glow: [
    K, '#141c2c', '#26344c', '#3e5270', '#607a98', // obsidian steel
    '#3a0a12', '#7a1420', '#b8202a',               // crimson trim
    '#5c3520', '#8c5a32', '#bb8650', '#e0b878',    // antique brass
    '#1c4752', '#4ca0a4', '#8ed4cc',               // reactor teal
  ],
};

// ── Landmark specs: pack, palette, request canvas (= max 1x body box), prompt ──
const VIEW =
  'seen from a high-flying aircraft looking almost straight down, top-down plan view of the roof and deck, ' +
  'only a thin sliver of south edge visible, NOT a side elevation, NOT a front view, NOT isometric, ' +
  'for a vertical-scrolling 16-bit Toaplan / Raiden arcade shoot-em-up';
const STYLE =
  'crisp 1x pixel art, bold chunky clean pixel clusters, single key light from the top-left, bright lit north-west bevels, ' +
  'dark south-east edges with a selective dark outline, minimal dithering, no anti-aliasing, ' +
  'no ground shadow, no drop shadow, no text, no letters, no weapons, no turrets, no people, ' +
  'single isolated set-piece, large, filling about 90 percent of the canvas width, centred on a transparent background';
const S7_ENV = 'volcanic caldera geothermal works, dark violet-grey basalt, blue-grey riveted steel, hammered copper, restrained deep orange ember glow';
const S8_ENV = 'storm-battered offshore breakwater platform, wet navy-grey riveted steel, red oxide paint, pale salt-washed trim, muted sea-teal accents';
const S9_ENV = 'iron rail citadel fortress yard at night, moonlit gunmetal armour plate, rusted copper reinforcement ribs, small cool teal or blue signal lights';
const S10_ENV = 'crimson sovereign flying fortress reactor trench deck, blackened obsidian-blue hull steel, crimson trim, antique brass ribs, glowing teal reactor coolant';

const LM = [
  // Core S7 — 4 Track-L replacements
  { pack: 7, type: 'seismic_tower', pal: 's7_foundry', w: 40, h: 50, seed: 27101,
    subject: 'single tall riveted steel seismic monitoring tower, square braced lattice derrick frame tapering upward, copper cross-bands, small red beacon cap on top, heavy iron base plinth with a glass instrument hut' },
  { pack: 7, type: 'pipe_manifold', pal: 's7_coolant', w: 46, h: 40, seed: 27102,
    subject: 'single industrial geothermal pipe manifold, three parallel thick copper pipes running left to right across a riveted steel pad, flanged steel collars, a central valve housing with a round wheel, two teal coolant tanks at the back corners' },
  { pack: 7, type: 'magma_sluice', pal: 's7_foundry', w: 44, h: 46, seed: 27103,
    subject: 'single magma sluice gate, two heavy riveted steel gate towers flanking a short iron channel of glowing orange molten slag, copper hoist beam spanning across the top, iron grate bars over the channel' },
  { pack: 7, type: 'slag_kiln', pal: 's7_foundry', w: 44, h: 48, seed: 27104,
    subject: 'single industrial slag kiln, long rectangular iron furnace body with copper roof panels and steel ribs, two round iron chimney stacks at one end, a small glowing orange stoke door on the front' },
  // Core S7 — 3 new volcanic set-pieces
  { pack: 7, type: 'obsidian_pylon', pal: 's7_obsidian', w: 38, h: 50, seed: 27105,
    subject: 'single tall faceted black obsidian crystal pylon rising from a stepped basalt rock base, sharp glossy volcanic glass facets with pale highlights, thin glowing ember cracks at its foot' },
  { pack: 7, type: 'ash_collector', pal: 's7_ash', w: 42, h: 46, seed: 27106,
    subject: 'single volcanic ash precipitator, a round riveted steel cyclone separator hopper with a conical top and a copper intake duct, mounted on a square basalt-and-steel platform, grey ash heap spilling beside it' },
  { pack: 7, type: 'magma_turbine', pal: 's7_foundry', w: 46, h: 44, seed: 27107,
    subject: 'single geothermal magma turbine housing, large round ribbed copper turbine drum lying horizontally on a riveted steel cradle, glowing orange intake grille at one end, thick steel exhaust pipe at the other' },
  // Core S8 — 8 Track-L replacements (final width incl. shadow <= 48 px)
  { pack: 8, type: 'oil_derrick', pal: 's8_rig', w: 38, h: 46, seed: 28101,
    subject: 'single offshore oil derrick, square tapering steel lattice drilling tower painted red oxide, on a riveted steel deck pad with a small pump shed and pale crown block on top' },
  { pack: 8, type: 'radar_mast', pal: 's8_rig', w: 38, h: 42, seed: 28102,
    subject: 'single naval radar mast, round steel equipment base with a pale elliptical rotating radar dish on a short mast, small red beacon, on a square riveted steel deck pad' },
  { pack: 8, type: 'breakwater_crane', pal: 's8_rig', w: 40, h: 38, seed: 28103,
    subject: 'single dockside breakwater crane, red oxide crane cab with a small glass window on a steel gantry base, a long lattice boom reaching left with a hook block, on a riveted steel pad' },
  { pack: 8, type: 'storm_lighthouse', pal: 's8_rig', w: 36, h: 48, seed: 28104,
    subject: 'single storm lighthouse, round tower banded red oxide and pale white seen from above, glass lantern room on top with a red cap, octagonal steel base with a small side hut' },
  { pack: 8, type: 'helipad_deck', pal: 's8_rig', w: 40, h: 40, seed: 28105,
    subject: 'single offshore octagonal helipad deck, flat steel platform with a pale white circle and pale H marking on teal deck paint, red corner lights, a small control hut at one corner' },
  { pack: 8, type: 'mooring_buoy', pal: 's8_rig', w: 26, h: 30, seed: 28106,
    subject: 'single round red oxide and white striped navigation mooring buoy floating at sea, small steel cage mast with a light on top, wet steel rim' },
  { pack: 8, type: 'sonar_dome', pal: 's8_rig', w: 40, h: 40, seed: 28107,
    subject: 'single offshore sonar station, large pale white hemispherical sonar dome on a square riveted steel deck pad, red oxide equipment box and a thin antenna mast beside it' },
  { pack: 8, type: 'storm_silo', pal: 's8_rig', w: 38, h: 42, seed: 28108,
    subject: 'single offshore storage silo platform, large round riveted steel tank with a red oxide band and a pale domed top, a smaller pump house with two short pipes on a square steel deck pad' },
  // Core S9 — 7 Track-L replacements (final width incl. shadow <= 48 px)
  { pack: 9, type: 'signal_gantry', pal: 's9_signal', w: 40, h: 32, seed: 29101,
    subject: 'single railway signal gantry bridge, a horizontal riveted gunmetal steel beam on two armoured legs, three signal lamp housings with blue and teal glass lenses on top, copper cable trays' },
  { pack: 9, type: 'armored_vent', pal: 's9_casemate', w: 38, h: 40, seed: 29102,
    subject: 'single armoured ventilation block, heavy square gunmetal casemate with a large louvred steel grille in the roof, two round exhaust caps, rusted copper reinforcement ribs on the sides' },
  { pack: 9, type: 'switch_house', pal: 's9_casemate', w: 38, h: 40, seed: 29103,
    subject: 'single armoured railway switch house, small rectangular gunmetal building with a stepped steel roof, row of narrow blue-lit window slits on the front, a rusted copper chimney and roof lever frame' },
  { pack: 9, type: 'blast_pylon', pal: 's9_pylon', w: 36, h: 44, seed: 29104,
    subject: 'single tall octagonal armoured blast pylon, thick stepped gunmetal steel column with copper fin bands, glowing teal crystal emitter on its top, heavy square base plate' },
  { pack: 9, type: 'conduit_arch', pal: 's9_pylon', w: 40, h: 34, seed: 29105,
    subject: 'single armoured power conduit arch, two squat gunmetal piers joined by a bundle of rusted copper conduit pipes arching across, a small teal-glowing junction box in the middle' },
  { pack: 9, type: 'crane_hoist', pal: 's9_casemate', w: 40, h: 38, seed: 29106,
    subject: 'single railway crane hoist, two gunmetal steel legs carrying a horizontal beam with two round rusted copper winch drums on top, a hook block hanging in the middle, on an iron base plate' },
  { pack: 9, type: 'radar_array', pal: 's9_pylon', w: 38, h: 38, seed: 29107,
    subject: 'single fortress radar array, octagonal gunmetal armoured base with a rectangular slatted steel radar antenna bar on a round turntable, small teal indicator light, rusted copper skirt' },
  // Core S10 — 2 new reactor-trench set-pieces
  { pack: 10, type: 'coolant_conduit', pal: 's10_glow', w: 42, h: 40, seed: 30101,
    subject: 'single armoured reactor coolant conduit junction, square obsidian steel housing with brass-ribbed pipe stubs, a large round glass window showing glowing teal coolant, crimson trim plates on the corners' },
  { pack: 10, type: 'telemetry_spire', pal: 's10_glow', w: 38, h: 46, seed: 30102,
    subject: 'single tall reactor telemetry spire, slender stepped obsidian steel antenna tower with brass rings, small glowing teal sensor nodes, crimson trim, on an octagonal armoured base plate' },
];

const LM_BY_TYPE = new Map(LM.map((l) => [l.type, l]));
for (const l of LM) if (FORBIDDEN_ID_RE.test(l.type)) throw new Error(`Forbidden landmark id ${l.type}`);

const jobOf = (l, suffix = '', seedBump = 0) => ({
  cacheKey: `w2c_cs${l.pack}_${l.type}${suffix}`,
  type: l.type,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  body: {
    description: `${l.subject}, ${l.pack === 7 ? S7_ENV : l.pack === 8 ? S8_ENV : l.pack === 9 ? S9_ENV : S10_ENV}, ${VIEW}, ${STYLE}`,
    image_size: { width: l.w, height: l.h },
    no_background: true,
    target_palette: { colors: PALS[l.pal], max_colors: 16 },
    seed: l.seed + seedBump,
  },
});

// Base jobs (one per landmark) + reroll jobs (added only for genuine misses after inspection)
const REROLLS = {
  // type: { suffix, seedBump, subject?, w?, h? }
  seismic_tower: {
    suffix: '_v2', seedBump: 50, w: 44, h: 46,
    subject: 'single seismic monitoring station: a square riveted steel deck pad carrying a lattice derrick tower seen from directly above as nested square braced frames converging on a central red beacon cap, copper cross braces, a small glass-roofed instrument hut on one corner',
  },
  slag_kiln: {
    suffix: '_v2', seedBump: 50, w: 46, h: 46,
    subject: 'single wide industrial slag kiln shed: broad square iron furnace roof with hammered copper roof panels and riveted steel ribs, two round iron chimney stack tops in the top-right corner, a glowing orange stoke hatch on the south edge, on a dark basalt foundation pad',
  },
};
const JOBS = [
  ...LM.map((l) => jobOf(l)),
  ...Object.entries(REROLLS).map(([type, r]) => jobOf({
    ...LM_BY_TYPE.get(type),
    ...(r.subject ? { subject: r.subject } : {}),
    ...(r.w ? { w: r.w, h: r.h } : {}),
  }, r.suffix, r.seedBump)),
];

// ── Curation: chosen raw candidate per landmark (filled after visual inspection) ──
// { cacheKey, index, maxW?, maxH?, shadowThreshold?, orphanPasses?, zeroOrphans? }
const CURATION = {
  seismic_tower: { cacheKey: 'w2c_cs7_seismic_tower_v2', index: 9 },
  pipe_manifold: { cacheKey: 'w2c_cs7_pipe_manifold', index: 6 },
  magma_sluice: { cacheKey: 'w2c_cs7_magma_sluice', index: 21 },
  slag_kiln: { cacheKey: 'w2c_cs7_slag_kiln_v2', index: 14 },
  obsidian_pylon: { cacheKey: 'w2c_cs7_obsidian_pylon', index: 20 },
  ash_collector: { cacheKey: 'w2c_cs7_ash_collector', index: 17 },
  magma_turbine: { cacheKey: 'w2c_cs7_magma_turbine', index: 13 },
  oil_derrick: { cacheKey: 'w2c_cs8_oil_derrick', index: 24 },
  radar_mast: { cacheKey: 'w2c_cs8_radar_mast', index: 40 },
  breakwater_crane: { cacheKey: 'w2c_cs8_breakwater_crane', index: 6 },
  storm_lighthouse: { cacheKey: 'w2c_cs8_storm_lighthouse', index: 0 },
  helipad_deck: { cacheKey: 'w2c_cs8_helipad_deck', index: 23 },
  mooring_buoy: { cacheKey: 'w2c_cs8_mooring_buoy', index: 33 },
  sonar_dome: { cacheKey: 'w2c_cs8_sonar_dome', index: 18 },
  storm_silo: { cacheKey: 'w2c_cs8_storm_silo', index: 40 },
  signal_gantry: { cacheKey: 'w2c_cs9_signal_gantry', index: 8 },
  armored_vent: { cacheKey: 'w2c_cs9_armored_vent', index: 11 },
  switch_house: { cacheKey: 'w2c_cs9_switch_house', index: 5 },
  blast_pylon: { cacheKey: 'w2c_cs9_blast_pylon', index: 9 },
  conduit_arch: { cacheKey: 'w2c_cs9_conduit_arch', index: 5 },
  crane_hoist: { cacheKey: 'w2c_cs9_crane_hoist', index: 33 },
  radar_array: { cacheKey: 'w2c_cs9_radar_array', index: 29 },
  coolant_conduit: { cacheKey: 'w2c_cs10_coolant_conduit', index: 15 },
  telemetry_spire: { cacheKey: 'w2c_cs10_telemetry_spire', index: 21 },
};

// ── Contact sheets ───────────────────────────────────────────────────────────
const FONT_3X5 = {
  '0': ['111', '101', '101', '101', '111'], '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'], '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'], '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'], '7': ['111', '001', '001', '001', '001'],
  '8': ['111', '101', '111', '101', '111'], '9': ['111', '101', '111', '001', '111'],
  'A': ['010', '101', '111', '101', '101'], 'B': ['110', '101', '110', '101', '110'],
  'C': ['111', '100', '100', '100', '111'], 'D': ['110', '101', '101', '101', '110'],
  'E': ['111', '100', '110', '100', '111'], 'F': ['111', '100', '110', '100', '100'],
  'G': ['111', '100', '101', '101', '111'], 'H': ['101', '101', '111', '101', '101'],
  'I': ['111', '010', '010', '010', '111'], 'J': ['001', '001', '001', '101', '111'],
  'K': ['101', '101', '110', '101', '101'], 'L': ['100', '100', '100', '100', '111'],
  'M': ['101', '111', '111', '101', '101'], 'N': ['111', '101', '101', '101', '101'],
  'O': ['111', '101', '101', '101', '111'], 'P': ['111', '101', '111', '100', '100'],
  'Q': ['111', '101', '101', '111', '001'], 'R': ['110', '101', '110', '101', '101'],
  'S': ['111', '100', '111', '001', '111'], 'T': ['111', '010', '010', '010', '010'],
  'U': ['101', '101', '101', '101', '111'], 'V': ['101', '101', '101', '101', '010'],
  'W': ['101', '101', '111', '111', '101'], 'X': ['101', '101', '010', '101', '101'],
  'Y': ['101', '101', '010', '010', '010'], 'Z': ['111', '001', '010', '100', '111'],
  '_': ['000', '000', '000', '000', '111'], '-': ['000', '000', '111', '000', '000'],
  ':': ['000', '010', '000', '010', '000'], '.': ['000', '000', '000', '000', '010'],
  ' ': ['000', '000', '000', '000', '000'],
};

export function drawText(img, text, x0, y0, scale, rgb) {
  let cx = x0;
  for (const ch of text.toUpperCase()) {
    const g = FONT_3X5[ch] ?? FONT_3X5[' '];
    for (let ry = 0; ry < 5; ry++) for (let rx = 0; rx < 3; rx++) {
      if (g[ry][rx] !== '1') continue;
      for (let sy = 0; sy < scale; sy++) for (let sx = 0; sx < scale; sx++) {
        const x = cx + rx * scale + sx, y = y0 + ry * scale + sy;
        if (x < 0 || x >= img.width || y < 0 || y >= img.height) continue;
        img.data.set([rgb[0], rgb[1], rgb[2], 255], (y * img.width + x) * 4);
      }
    }
    cx += 4 * scale;
  }
}

export function alphaComposite(dst, src, dx, dy) {
  for (let y = 0; y < src.height; y++) {
    const ty = dy + y;
    if (ty < 0 || ty >= dst.height) continue;
    for (let x = 0; x < src.width; x++) {
      const tx = dx + x;
      if (tx < 0 || tx >= dst.width) continue;
      const so = (y * src.width + x) * 4;
      const sa = src.data[so + 3] / 255;
      if (sa === 0) continue;
      const o = (ty * dst.width + tx) * 4;
      for (let c = 0; c < 3; c++) dst.data[o + c] = Math.round(src.data[so + c] * sa + dst.data[o + c] * (1 - sa));
      dst.data[o + 3] = 255;
    }
  }
}

const SHEET_BG = { 7: [[74, 66, 72], [60, 54, 62]], 8: [[22, 70, 89], [16, 51, 71]], 9: [[45, 63, 86], [34, 49, 73]], 10: [[73, 86, 108], [60, 72, 92]] };

function buildContactSheet(cacheKey, scale = 4) {
  const dir = join(RAW_DIR, cacheKey);
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir).filter((f) => /^raw(_\d+)?\.png$/.test(f))
    .sort((a, b) => parseInt(a.replace(/\D+/g, '') || '0', 10) - parseInt(b.replace(/\D+/g, '') || '0', 10));
  if (!files.length) return null;
  const imgs = files.map((f) => ({ f, img: readPng(join(dir, f)) }));
  const maxW = Math.max(...imgs.map((x) => x.img.width));
  const maxH = Math.max(...imgs.map((x) => x.img.height));
  const cols = Math.min(6, imgs.length);
  const rows = Math.ceil(imgs.length / cols);
  const pad = 6, labelH = 16;
  const cellW = maxW * scale + pad * 2, cellH = maxH * scale + pad * 2 + labelH;
  const W = cols * cellW, H = rows * cellH + 20;
  const sheet = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  const pack = Number(/^w2c_cs(\d+)_/.exec(cacheKey)?.[1] ?? 7);
  const [bgA, bgB] = SHEET_BG[pack] ?? SHEET_BG[7];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4;
    if (y < 20) sheet.data.set([20, 24, 34, 255], o);
    else sheet.data.set([...((((x >> 4) + (y >> 4)) & 1) === 0 ? bgA : bgB), 255], o);
  }
  drawText(sheet, `${cacheKey} (${files.length})`, 6, 5, 2, [240, 244, 250]);
  imgs.forEach(({ f, img }, idx) => {
    const x0 = (idx % cols) * cellW, y0 = 20 + Math.floor(idx / cols) * cellH;
    for (let y = y0; y < y0 + labelH; y++) for (let x = x0; x < x0 + cellW; x++) sheet.data.set([28, 32, 44, 255], (y * W + x) * 4);
    const t = trimAlpha(img);
    drawText(sheet, `${f.replace(/\D+/g, '') || '0'} ${t.width}X${t.height}`, x0 + 5, y0 + 3, 2, [245, 224, 150]);
    const sc = scaleNearest(img, scale);
    alphaComposite(sheet, sc, x0 + pad + Math.floor((maxW * scale - sc.width) / 2), y0 + labelH + pad);
    for (let x = x0; x < x0 + cellW; x++) sheet.data.set([11, 13, 26, 255], (y0 * W + x) * 4);
    for (let y = y0; y < y0 + cellH; y++) sheet.data.set([11, 13, 26, 255], (y * W + x0) * 4);
  });
  mkdirSync(SHEETS_DIR, { recursive: true });
  const out = join(SHEETS_DIR, `${cacheKey}.png`);
  writePng(out, sheet);
  return out;
}

// ── Budget-guarded sequential PixelLab runner ────────────────────────────────
function readLaneSpent() {
  const p = join(RAW_DIR, 'usage-ledger.jsonl');
  if (!existsSync(p)) return 0;
  let total = 0;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const rec = JSON.parse(line);
    if (rec.usage?.type !== 'generations') {
      throw new Error(`ABORT: non-generation billing in ledger for ${rec.cacheKey}: ${JSON.stringify(rec.usage)}`);
    }
    total += rec.usage.generations ?? 0;
  }
  return total;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runGenerate(onlyKeys) {
  const { generateCached, getBalance } = await import('./pixellab.mjs');
  const selected = onlyKeys.length
    ? JOBS.filter((j) => onlyKeys.includes(j.cacheKey))
    : JOBS.slice(0, LM.length); // base jobs only; rerolls run by explicit cache key
  if (!selected.length) throw new Error(`No matching jobs for: ${onlyKeys.join(', ')}`);
  mkdirSync(RAW_DIR, { recursive: true });
  const initBal = await getBalance();
  const usd0 = initBal.credits?.usd;
  console.log(`[w2c] start: spent=${readLaneSpent()}/${LANE_CAP}, sub=${initBal.subscription?.generations}, usd=${usd0}`);

  for (const job of selected) {
    const metaPath = join(RAW_DIR, job.cacheKey, 'meta.json');
    if (existsSync(metaPath)) {
      console.log(`  CACHED ${job.cacheKey} -> ${buildContactSheet(job.cacheKey)}`);
      continue;
    }
    let meta = null;
    const delays = [4000, 8000, 16000, 32000];
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      const spent = readLaneSpent();
      if (spent + EST_COST > LANE_CAP) throw new Error(`LANE CAP: spent=${spent} + ${EST_COST} > ${LANE_CAP} on ${job.cacheKey}`);
      const bal = await getBalance();
      const sub = bal.subscription?.generations ?? 0;
      if (!(sub >= EST_COST + MIN_LEFT)) throw new Error(`BALANCE FLOOR: sub=${sub} < ${EST_COST} + ${MIN_LEFT} on ${job.cacheKey}`);
      if (bal.credits?.usd !== usd0) throw new Error(`USD CREDIT CHANGED: ${usd0} -> ${bal.credits?.usd}; aborting`);
      console.log(`  CALL ${job.cacheKey} (${job.body.image_size.width}x${job.body.image_size.height}, spent=${spent}/${LANE_CAP}, sub=${sub}, attempt=${attempt + 1})`);
      try {
        meta = await generateCached({ cacheKey: job.cacheKey, endpoint: job.endpoint, body: job.body, mode: job.mode, rawDir: RAW_DIR });
        break;
      } catch (err) {
        const retryable = err.status === 429 || (err.status >= 500 && err.status < 600);
        if (!retryable || attempt === delays.length) throw err;
        console.warn(`  RETRY ${job.cacheKey} after status=${err.status} in ${delays[attempt] / 1000}s`);
        await sleep(delays[attempt]);
      }
    }
    for (const u of meta.usage ?? []) {
      if (u.type !== 'generations') throw new Error(`ABORT: non-generation usage for ${job.cacheKey}: ${JSON.stringify(u)}`);
    }
    readLaneSpent(); // re-validates every ledger record type
    console.log(`  OK ${job.cacheKey}: ${meta.files.length} candidates, spent=${readLaneSpent()}/${LANE_CAP} -> ${buildContactSheet(job.cacheKey)}`);
  }
  const endBal = await getBalance();
  if (endBal.credits?.usd !== usd0) throw new Error(`USD CREDIT CHANGED: ${usd0} -> ${endBal.credits?.usd}`);
  console.log(`[w2c] done: spent=${readLaneSpent()}/${LANE_CAP}, sub=${endBal.subscription?.generations}, usd=${endBal.credits?.usd}`);
}

// ── Curation: raw candidate -> committed clean 1x body ───────────────────────
const isHazardYellow = (r, g, b) => {
  const { h, s, v } = rgbToHsv(r, g, b);
  return h >= 40 && h <= 62 && s > 0.6 && v > 0.7;
};

function countOpaqueColors(img) {
  const s = new Set();
  for (let i = 0; i < img.data.length; i += 4) if (img.data[i + 3] === 255) s.add((img.data[i] << 16) | (img.data[i + 1] << 8) | img.data[i + 2]);
  return s.size;
}

function binaryAlpha(img, threshold = 128) {
  const out = { width: img.width, height: img.height, data: img.data.slice() };
  for (let i = 0; i < out.data.length; i += 4) {
    if (out.data[i + 3] < threshold) out.data[i] = out.data[i + 1] = out.data[i + 2] = out.data[i + 3] = 0;
    else out.data[i + 3] = 255;
  }
  return out;
}

// Keep only the largest 8-connected opaque component plus any component of >= minKeep px (drops stray specks/flecks).
function dropSmallComponents(img, minKeep = 24) {
  const { width: w, height: h } = img;
  const lab = new Int32Array(w * h).fill(-1);
  const sizes = [];
  for (let i = 0; i < w * h; i++) {
    if (img.data[i * 4 + 3] === 0 || lab[i] >= 0) continue;
    const id = sizes.length;
    let n = 0;
    const stack = [i];
    lab[i] = id;
    while (stack.length) {
      const p = stack.pop();
      n++;
      const px = p % w, py = (p - px) / w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = px + dx, ny = py + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (lab[q] >= 0 || img.data[q * 4 + 3] === 0) continue;
        lab[q] = id;
        stack.push(q);
      }
    }
    sizes.push(n);
  }
  const big = sizes.indexOf(Math.max(...sizes));
  const out = { width: w, height: h, data: img.data.slice() };
  for (let i = 0; i < w * h; i++) {
    if (lab[i] < 0 || lab[i] === big || sizes[lab[i]] >= minKeep) continue;
    out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = out.data[i * 4 + 3] = 0;
  }
  return out;
}

function scrubForbidden(img, fallbackHex) {
  const out = { width: img.width, height: img.height, data: img.data.slice() };
  const fb = hexToRgb(fallbackHex);
  for (let i = 0; i < out.data.length; i += 4) {
    if (out.data[i + 3] === 0) continue;
    const r = out.data[i], g = out.data[i + 1], b = out.data[i + 2];
    const { h, s, v } = rgbToHsv(r, g, b);
    if ((h >= 38 && h <= 64 && s > 0.56 && v > 0.66) || isForbiddenMagenta(r, g, b)) out.data.set(fb, i);
  }
  return out;
}

// Zero orphan (mixel) pixels: majority-merge passes, then a sequential in-place sweep (as buildCoreS10Landmarks.ts).
function zeroOrphans(img) {
  let cur = eliminateAllOrphans(img, { maxPasses: 16 });
  for (let pass = 0; pass < 16 && countOrphanPixels(cur) > 0; pass++) {
    const { width: w, height: h } = cur;
    const data = cur.data.slice();
    const keyAt = (x, y) => {
      if (x < 0 || y < 0 || x >= w || y >= h) return -1;
      const o = (y * w + x) * 4;
      return data[o + 3] < 128 ? -1 : ((data[o] << 16) | (data[o + 1] << 8) | data[o + 2]);
    };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = keyAt(x, y);
      if (c < 0) continue;
      const counts = new Map();
      let same = false;
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nc = keyAt(x + dx, y + dy);
        if (nc < 0) continue;
        if (nc === c) { same = true; break; }
        counts.set(nc, (counts.get(nc) ?? 0) + 1);
      }
      if (same) continue;
      const o = (y * w + x) * 4;
      if (!counts.size) { data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0; continue; }
      let best = c, bestN = -1;
      for (const [k, n] of counts) if (n > bestN || (n === bestN && k < best)) { bestN = n; best = k; }
      data[o] = (best >> 16) & 255; data[o + 1] = (best >> 8) & 255; data[o + 2] = best & 255; data[o + 3] = 255;
    }
    cur = { width: w, height: h, data };
  }
  return cur;
}

function runCurate(onlyTypes) {
  const entries = Object.entries(CURATION).filter(([t]) => !onlyTypes.length || onlyTypes.includes(t));
  if (!entries.length) {
    console.log('No CURATION entries selected.');
    return;
  }
  for (const [type, sel] of entries) {
    const l = LM_BY_TYPE.get(type);
    if (!l) throw new Error(`Unknown landmark ${type}`);
    const meta = JSON.parse(readFileSync(join(RAW_DIR, sel.cacheKey, 'meta.json'), 'utf8'));
    const rawFile = meta.files[sel.index];
    if (!rawFile || !existsSync(rawFile)) throw new Error(`Missing raw candidate ${sel.cacheKey}[${sel.index}]`);
    let img = trimAlpha(dropSmallComponents(binaryAlpha(readPng(rawFile)), sel.minKeep ?? 24));
    const maxW = sel.maxW ?? l.w, maxH = sel.maxH ?? l.h;
    if (img.width > maxW || img.height > maxH) {
      const s = Math.min(maxW / img.width, maxH / img.height);
      img = snapDownscale(img, Math.max(1, Math.round(img.width * s)), Math.max(1, Math.round(img.height * s)), { alphaThreshold: 128 });
      img = binaryAlpha(img);
    }
    const pal = PALS[l.pal];
    const entriesPal = buildPaletteEntries(pal);
    img = scrubForbidden(img, pal[3]);
    const res = cleanImage(img, {
      paletteEntries: entriesPal,
      maxColors: 15,
      autoUnscale: false,
      lWeight: sel.lWeight ?? 1.15,
      orphanPasses: sel.orphanPasses ?? 1,
      removeStraySpecks: true,
      selectiveOutline: true,
      outlineHex: K,
      shadowThreshold: sel.shadowThreshold ?? 0.08,
    });
    let out = trimAlpha(binaryAlpha(res.image));
    if (countOpaqueColors(out) > 15) {
      out = quantiseToPalette(out, entriesPal, { maxColors: 14 });
      out = applySelectiveOutline(out, entriesPal, { outlineHex: K, shadowThreshold: sel.shadowThreshold ?? 0.08 });
    }
    if (sel.zeroOrphans) out = trimAlpha(zeroOrphans(out));
    const dst = join(REPO_ROOT, `assets/sprites/core_s${l.pack}-landmarks/pl_sources/pl_${type}.png`);
    mkdirSync(dirname(dst), { recursive: true });
    writePng(dst, out);
    const st = analyzeImage(out);
    console.log(`  curated cs${l.pack} ${type.padEnd(18)} <- ${sel.cacheKey}[${sel.index}] ${out.width}x${out.height} cols=${countOpaqueColors(out)} darkEdge=${st.darkEdgeFraction} orphans=${countOrphanPixels(out)}`);
  }
}

// ── Offline build / check (delegates to the pack builders; validates committed sources) ──
const BUILDERS = [7, 8, 9, 10].map((n) => `tools/spritegen/buildCoreS${n}Landmarks.ts`);
// Shadow lengths and the S8/S9 <= 48 px final-width caps live in the pack builders (they bake the shadow).

function validateSources() {
  let bad = 0;
  for (const l of LM) {
    const p = join(REPO_ROOT, `assets/sprites/core_s${l.pack}-landmarks/pl_sources/pl_${l.type}.png`);
    if (!existsSync(p)) { console.log(`MISSING   ${p}`); bad++; continue; }
    const img = readPng(p);
    const cols = new Set();
    let problem = '';
    for (let i = 0; i < img.data.length; i += 4) {
      const a = img.data[i + 3];
      if (a === 0) continue;
      if (a !== 255) { problem = `semi-alpha ${a}`; break; }
      const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
      if (isForbiddenMagenta(r, g, b)) { problem = 'forbidden magenta'; break; }
      if (isHazardYellow(r, g, b)) { problem = 'hazard yellow'; break; }
      cols.add((r << 16) | (g << 8) | b);
    }
    if (!problem && (cols.size === 0 || cols.size > 15)) problem = `${cols.size} colours`;
    if (problem) { console.log(`INVALID   ${p}: ${problem}`); bad++; }
    else console.log(`valid     cs${l.pack} pl_${l.type} ${img.width}x${img.height} cols=${cols.size}`);
  }
  return bad;
}

function runBuilders(check) {
  let bad = 0;
  for (const b of BUILDERS) {
    const r = spawnSync(process.execPath, [join(REPO_ROOT, b), ...(check ? ['--check'] : [])], { cwd: REPO_ROOT, encoding: 'utf8' });
    process.stdout.write(r.stdout);
    process.stderr.write(r.stderr);
    if (r.status !== 0) { console.log(`FAILED    ${b} (exit ${r.status})`); bad++; }
  }
  return bad;
}

// ── CLI ──────────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const positional = args.filter((a) => !a.startsWith('--'));

if (isMain(import.meta.url, { flags: ['--generate', '--sheets', '--curate', '--build', '--check'], positionals: true })) {
  if (has('--generate')) {
    await runGenerate(positional);
  } else if (has('--sheets')) {
    for (const k of positional.length ? positional : JOBS.map((j) => j.cacheKey)) {
      const sp = buildContactSheet(k);
      if (sp) console.log(`  sheet -> ${sp}`);
    }
  } else if (has('--curate')) {
    runCurate(positional);
  } else if (has('--check')) {
    const bad = validateSources() + runBuilders(true);
    console.log(bad ? `[w2c] CHECK FAILED (${bad})` : '[w2c] CHECK OK: 24 PixelLab sources valid, 4 packs match');
    process.exit(bad ? 1 : 0);
  } else {
    const bad = validateSources();
    if (bad) process.exit(1);
    process.exit(runBuilders(false) ? 1 : 0);
  }
}
