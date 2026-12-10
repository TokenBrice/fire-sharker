#!/usr/bin/env node
// Fire Sharker — Round 2 Wave 4 Shard R2-4C:
// Live Nano Banana 3 (`gemini-nano-banana-3`) Builder, Verifier & QA Board Generator for Classic C3–C6 Bosses:
//   - `c3-boss` (Emerald Dreadnought Battleship): 9 R2 overlays (hatch, turret_wreck_0/1, core_locked/bay/exposed, shutter_l/r, wreck)
//   - `c4-boss` (Rail Siege Dome): 12 R2 overlays (bank_l/r, bank_wreck_l/r, gun_car, gun_car_wreck, core_locked/bay/exposed, shutter_l/r, wreck)
//   - `c5-boss` (Vanguard Hover-Tank): 8 R2 overlays (pod_wreck_0/1, core_locked/bay/exposed, shutter_l/r, wreck)
//   - `c6-boss` (Dune Camo Super-Bomber): 8 R2 overlays (gun_wreck_0/1, core_locked/bay/exposed, shutter_l/r, wreck)
//
// Preserves ALL existing Round 1 `hull`, `trestle` & `dmg_1/2/3` overlays untouched.
// Enforces:
//   - 0-pixel binary alpha-mask drift against baseline `6da8569` Track L silhouettes
//   - Strict `assets/palettes/units.json` membership (`<= 16` colors on parts, `<= 24` on hulks)
//   - Whole-pack machine color cap strictly `<= 32` (all 4 packs add 0 new machine colors: c3=30, c4=32, c5=30, c6=32)
//   - 0 4-connected & 8-connected orphans, 0 semi-alpha, 0 forbidden magenta
//   - Per-boss art-bible gates (`c5` zero olive & zero cyan/aqua per MAPPING.md:63, `c6` zero sand tones + dV >= 0.50, `darkEdgeFrac`, `litDelta`, hulk darkness vs live hull, core progression)
//
// Usage:
//   GEMINI_API_KEY_FILE=... node tools/artgen/bosses/build_nb3_boss_r2_3.mjs --generate [--only <id>] [--force]
//   node tools/artgen/bosses/build_nb3_boss_r2_3.mjs --build
//   node tools/artgen/bosses/build_nb3_boss_r2_3.mjs --check

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import {
  buildPaletteEntries,
  countOrphanPixels,
  hexToRgb,
  loadPaletteFile,
  rgbToHex,
  rgbToOklab,
} from '../clean.mjs';
import {
  auditAsset,
  callNanoBanana3Api,
  cropRect,
  cropToAlpha,
  decodeImageAny,
  eliminateAllOrphans,
  NB3_RAW_ROOT,
  REPO_ROOT,
} from '../nb3.mjs';

const BASELINE_REF = '6da8569';
const RAW_DIR = join(NB3_RAW_ROOT, 'r2-w4-bosses-3');
const ORIG_DIR = join(RAW_DIR, 'orig');
const REFS_DIR = join(RAW_DIR, 'refs');
const GEN_DIR = join(RAW_DIR, 'raw');

const UNITS = loadPaletteFile(join(REPO_ROOT, 'assets/palettes/units.json'));
const OUTLINE = UNITS.shared.outline.toLowerCase(); // #0b0d1a
const ALLOWED_UNITS = new Set([OUTLINE]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) {
    for (const c of v) ALLOWED_UNITS.add(c.toLowerCase());
  }
}

const C6_SANDY_HEX = new Set();
for (const r of ['desert_tan', 'bomber_tan', 'armor_khaki', 'canvas_cream', 'naval_deck', 'ship_deck_warm']) {
  for (const c of UNITS[r]) C6_SANDY_HEX.add(c.toLowerCase());
}

export const PACKS = ['c3-boss', 'c4-boss', 'c5-boss', 'c6-boss'];

// Round 1 files that MUST NEVER be overwritten or modified
export const ROUND1_PROTECTED = {
  'c3-boss': ['v8b_c3_hull.png', 'v8b_c3_dmg_1.png', 'v8b_c3_dmg_2.png', 'v8b_c3_dmg_3.png'],
  'c4-boss': ['v8b_c4_hull.png', 'v8b_c4_trestle.png', 'v8b_c4_dmg_1.png', 'v8b_c4_dmg_2.png', 'v8b_c4_dmg_3.png'],
  'c5-boss': ['v8b_c5_hull.png', 'v8b_c5_dmg_1.png', 'v8b_c5_dmg_2.png', 'v8b_c5_dmg_3.png'],
  'c6-boss': ['v8b_c6_hull.png', 'v8b_c6_dmg_1.png', 'v8b_c6_dmg_2.png', 'v8b_c6_dmg_3.png'],
};

// ─────────────────────────────────────────────────────────────────────────────
// Curated Per-Sprite Palettes (ALL validated against units.json & pack caps)
// ─────────────────────────────────────────────────────────────────────────────

// c3-boss: ALL machine palettes strictly subset of c3-boss's existing 30 machine colors (0 new machine colors)
const PAL_C3_HATCH = [
  '#0b0d1a', '#0e1016', '#11151e', '#252c39', '#3c424e', '#414a5a', '#677284', '#a2adbb', '#eaf2fa',
  '#2b0f0d', '#581d15', '#8c301e', '#bb5330', '#e5925e',
];
const PAL_C3_TURRET_WRECK = [
  '#0b0d1a', '#0e1016', '#11151e', '#22262e', '#252c39', '#3c424e', '#414a5a', '#5a6270', '#677284', '#a2adbb',
  '#380e08', '#73200c', '#b84410', '#e0821c',
];
const PAL_C3_CORE_LOCKED = [
  '#0b0d1a', '#0e1016', '#11151e', '#252c39', '#3c424e', '#414a5a', '#677284', '#a2adbb', '#eaf2fa',
  '#bb5330', '#e5925e', '#fff0a8',
];
const PAL_C3_CORE_BAY = [
  '#0b0d1a', '#0e1016', '#11151e', '#22262e', '#252c39', '#3c424e', '#414a5a', '#677284', '#a2adbb',
  '#380e08', '#73200c', '#b84410', '#e0821c',
];
const PAL_C3_CORE_EXPOSED = [
  '#0b0d1a', '#0e1016', '#11151e', '#252c39', '#3c424e', '#414a5a', '#677284', '#a2adbb',
  '#380e08', '#73200c', '#b84410', '#e0821c', '#e5925e', '#fff0a8',
];
const PAL_C3_SHUTTER = [
  '#0b0d1a', '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', '#eaf2fa',
  '#581d15', '#8c301e', '#bb5330', '#e5925e',
];
const PAL_C3_WRECK = [
  '#0b0d1a', '#0e1016', '#11151e', '#22262e', '#252c39', '#3c424e', '#414a5a', '#5a6270', '#677284', '#a2adbb',
  '#0e2438', '#1a4a64', '#2c7c96',
  '#2c1c12', '#64432a', '#a0744a',
  '#380e08', '#581d15', '#73200c', '#b84410', '#e0821c', '#cad0de',
];

// c4-boss: ALL machine palettes strictly subset of c4-boss's existing 32 machine colors (0 new machine colors!)
const PAL_C4_BANK = [
  '#0b0d1a', '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', '#dfe6ee',
  '#2b2012', '#5c431e', '#946d2e', '#c99c46', '#f2d482', '#8c301e', '#e5925e',
];
const PAL_C4_BANK_WRECK = [
  '#0b0d1a', '#0e1016', '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb',
  '#2b2012', '#5c431e', '#946d2e', '#c99c46', '#380e08', '#73200c', '#b84410',
];
const PAL_C4_GUN_CAR = [
  '#0b0d1a', '#11151e', '#252c39', '#3c424e', '#414a5a', '#677284', '#a2adbb', '#dfe6ee',
  '#2b0f0d', '#8c301e', '#bb5330', '#e5925e', '#b8860b', '#f0c020', '#fff0a0', '#5c431e',
];
const PAL_C4_GUN_CAR_WRECK = [
  '#0b0d1a', '#0e1016', '#11151e', '#22262e', '#252c39', '#414a5a', '#677284', '#a2adbb',
  '#2b0f0d', '#581d15', '#73200c', '#b84410', '#b8860b', '#e0821c', '#f0c020',
];
const PAL_C4_CORE_LOCKED = [
  '#0b0d1a', '#0e1016', '#11151e', '#22262e', '#3c424e', '#5a6270', '#677284', '#a2adbb', '#dfe6ee',
  '#946d2e', '#c99c46', '#f2d482',
];
const PAL_C4_CORE_BAY = [
  '#0b0d1a', '#0e1016', '#11151e', '#22262e', '#3c424e', '#5a6270', '#677284',
  '#2b2012', '#946d2e', '#380e08', '#73200c', '#b84410', '#e0821c',
];
const PAL_C4_CORE_EXPOSED = [
  '#0b0d1a', '#0e1016', '#22262e', '#3c424e', '#5a6270', '#a2adbb',
  '#2b2012', '#946d2e', '#c99c46', '#380e08', '#73200c', '#b84410', '#e0821c', '#fff0a8',
];
const PAL_C4_SHUTTER = [
  '#0b0d1a', '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', '#dfe6ee', '#c99c46',
];
const PAL_C4_WRECK = [
  '#0b0d1a', '#0e1016', '#11151e', '#22262e', '#252c39', '#3c424e', '#414a5a', '#5a6270', '#677284', '#a2adbb', '#dfe6ee',
  '#2b0f0d', '#581d15', '#8c301e', '#bb5330',
  '#2b2012', '#5c431e', '#946d2e',
  '#380e08', '#73200c', '#b84410', '#e0821c',
];

// c5-boss: ALL machine palettes strictly subset of c5-boss's existing 30 machine colors (0 new machine colors -> 30/32)!
// ZERO olive, ZERO magenta, ZERO cyan/aqua (MAPPING.md:63: amber core rather than cyan so weak point contrasts with aqua shots).
const PAL_C5_POD_WRECK = [
  '#0b0d1a', '#0e1016', '#22262e', '#3c424e', '#5a6270', '#38445a', '#62728a', '#93a4b8',
  '#4a4236', '#827660', '#bfb296', '#380e08', '#73200c', '#b84410',
];
const PAL_C5_CORE_LOCKED = [
  '#0b0d1a', '#0e1016', '#1a2030', '#22262e', '#38445a', '#5a6270', '#62728a', '#93a4b8', '#d0dce8',
  '#4a4236', '#827660', '#bfb296', '#f2e8cc', '#882a16', '#cc581a', '#f89828',
];
const PAL_C5_CORE_BAY = [
  '#0b0d1a', '#0e1016', '#1a2030', '#22262e', '#38445a', '#5a6270', '#62728a', '#93a4b8', '#d0dce8',
  '#4a4236', '#827660', '#bfb296', '#882a16', '#cc581a', '#f89828',
];
const PAL_C5_CORE_EXPOSED = [
  '#0b0d1a', '#0e1016', '#1a2030', '#22262e', '#38445a', '#5a6270', '#62728a', '#93a4b8', '#d0dce8',
  '#4a4236', '#827660', '#bfb296', '#cc581a', '#e0821c', '#f89828', '#fff0a8',
];
const PAL_C5_SHUTTER = [
  '#0b0d1a', '#1a2030', '#38445a', '#62728a', '#93a4b8', '#d0dce8',
  '#441418', '#882a16', '#cc581a', '#f89828',
];
const PAL_C5_WRECK = [
  '#0b0d1a', '#0e1016', '#1a2030', '#22262e', '#38445a', '#3c424e', '#5a6270', '#62728a', '#93a4b8', '#d0dce8',
  '#3a2a1c', '#4a4236', '#6b5034', '#827660', '#bfb296',
  '#380e08', '#73200c', '#b84410', '#e0821c', '#882a16',
];

// c6-boss: ALL machine palettes strictly subset of c6-boss's existing 32 machine colors (0 new machine colors!), ZERO sand tones on wreck!
const PAL_C6_GUN_WRECK = [
  '#0b0d1a', '#0e1016', '#141b26', '#22262e', '#303d52', '#3c424e', '#5a6270', '#62758e', '#a4b8ce', '#eaf2fa',
  '#73200c', '#b84410', '#e0821c', '#fff0a8',
];
const PAL_C6_CORE_LOCKED = [
  '#0b0d1a', '#0e1016', '#1c171a', '#22262e', '#3c424e', '#5a6270',
  '#182018', '#2f3d2c', '#4c6142', '#748c5e', '#a8bd88',
  '#b8202a', '#e2483a', '#ff8a5a',
];
const PAL_C6_CORE_BAY = [
  '#0b0d1a', '#0e1016', '#141b26', '#22262e', '#303d52', '#3c424e', '#5a6270', '#62758e', '#a4b8ce',
  '#73200c', '#b84410', '#e0821c', '#2f3d2c',
];
const PAL_C6_CORE_EXPOSED = [
  '#0b0d1a', '#0e1016', '#141b26', '#22262e', '#303d52', '#3c424e', '#5a6270', '#62758e', '#a4b8ce',
  '#73200c', '#b84410', '#e0821c', '#fff0a0', '#fff0a8',
];
const PAL_C6_SHUTTER = [
  '#0b0d1a', '#182018', '#2f3d2c', '#4c6142', '#748c5e', '#a8bd88', '#3c424e',
  '#b8202a', '#e2483a', '#ff8a5a',
];
const PAL_C6_WRECK = [
  '#0b0d1a', '#0e1016', '#141b26', '#182018', '#1c171a', '#22262e', '#2e2624', '#2f3d2c',
  '#303d52', '#3c424e', '#4c6142', '#4f4038', '#5a6270', '#62758e', '#748c5e', '#9c7a5c', '#a4b8ce',
  '#0e2a4a', '#58a8d8', '#73200c', '#b84410', '#e0821c',
];

// ─────────────────────────────────────────────────────────────────────────────
// Exact 37 Sprite Specifications across C3–C6 Bosses
// ─────────────────────────────────────────────────────────────────────────────

export const BOSS_SPECS = [
  // ═══════════════════ c3-boss (9 sprites) ═══════════════════
  {
    pack: 'c3-boss',
    id: 'v8b_c3_hatch',
    refScale: 8,
    palette: PAL_C3_HATCH,
    accentHex: ['#e5925e', '#bb5330', '#eaf2fa'],
    nwFallback: '#a2adbb',
    kind: 'part',
    promptCore:
      'top-down heavy naval battleship armored 6-tube missile/mortar launcher deck hatch (2 rows of 3 recessed dark cylindrical launch tubes with riveted steel collars and bolt hinges), ' +
      'with a crisp rusted copper-orange armored upper cowling lip along the top edge and heavy dark cast-steel lower chassis base. Chunky 16-bit Japanese arcade naval steel details',
  },
  {
    pack: 'c3-boss',
    id: 'v8b_c3_turret_wreck_0',
    refScale: 8,
    palette: PAL_C3_TURRET_WRECK,
    accentHex: ['#b84410', '#e0821c', '#73200c'],
    nwFallback: '#677284',
    kind: 'wreck_part',
    promptCore:
      'top-down blasted, destroyed battleship main turret barbette crater: jagged torn dark gunmetal circular armor ring with a shattered bent gun barrel stub sticking out to the lower-left, ' +
      'soot-blackened twisted inner bulkheads, and a smoldering deep burnt-orange ember-lit magazine pit in the center',
  },
  {
    pack: 'c3-boss',
    id: 'v8b_c3_turret_wreck_1',
    refScale: 8,
    heroId: 'v8b_c3_turret_wreck_0',
    palette: PAL_C3_TURRET_WRECK,
    accentHex: ['#b84410', '#e0821c', '#73200c'],
    nwFallback: '#677284',
    kind: 'wreck_part',
    promptCore:
      'top-down blasted, destroyed battleship main turret barbette crater (variant matching Image 1 silhouette & orientation with broken barrel stump sticking out to the lower-right, ' +
      'matching Image 2 charred gunmetal armor style, twisted torn metal edges, and smoldering burnt-orange ember magazine cavity)',
  },
  {
    pack: 'c3-boss',
    id: 'v8b_c3_core_locked',
    refScale: 8,
    palette: PAL_C3_CORE_LOCKED,
    accentHex: ['#fff0a8', '#e5925e', '#eaf2fa'],
    nwFallback: '#a2adbb',
    kind: 'core_locked',
    promptCore:
      'top-down armored circular naval battleship boiler-reactor housing SEALED SHUT with heavy riveted gunmetal blast-door plates bolted over the center, ' +
      'three thin horizontal warm glowing furnace ventilation slits with central vertical locking bolt latches, heavy industrial beveled steel outer collar ring',
  },
  {
    pack: 'c3-boss',
    id: 'v8b_c3_core_bay',
    refScale: 8,
    heroId: 'v8b_c3_core_locked',
    palette: PAL_C3_CORE_BAY,
    accentHex: ['#b84410', '#73200c', '#e0821c'],
    nwFallback: '#677284',
    kind: 'core_bay',
    toneScale: 0.88,
    promptCore:
      'top-down circular naval battleship reactor bay OPEN AND RECESSED (matching Image 2 exact outer riveted gunmetal collar ring, with the blast doors removed to reveal a DEEP DARK sunken mechanical reactor socket pit), ' +
      'dark cast-iron inner cooling baffles, heavy clamping lugs, and only a dim deep-crimson/burnt-amber recessed warning glow in the bottom shadow (visibly dark recessed pit, NOT blazing bright)',
  },
  {
    pack: 'c3-boss',
    id: 'v8b_c3_core_exposed',
    refScale: 8,
    heroId: 'v8b_c3_core_locked',
    palette: PAL_C3_CORE_EXPOSED,
    accentHex: ['#fff0a8', '#e0821c', '#b84410'],
    nwFallback: '#a2adbb',
    kind: 'core_exposed',
    toneBoost: { contrast: 1.12, lift: 8 },
    promptCore:
      'top-down circular naval battleship reactor core FULLY EXPOSED AND BLAZING (matching Image 2 exact outer riveted gunmetal collar ring): ' +
      'inside the socket sits a vivid jewel-like incandescent glowing amber-orange-white plasma reactor orb/crystal radiating hot golden-white furnace energy with bright radial facets and hot rim reflections on the steel collar',
  },
  {
    pack: 'c3-boss',
    id: 'v8b_c3_shutter_l',
    refScale: 10,
    palette: PAL_C3_SHUTTER,
    accentHex: ['#e5925e', '#bb5330', '#eaf2fa'],
    nwFallback: '#a2adbb',
    kind: 'shutter',
    promptCore:
      'top-down left sliding rectangular armored naval steel blast shutter door: heavy riveted slate-steel bevel plate with recessed panel grooves and corner bolts, ' +
      'bright warm sunlit top-left (NW) bevel, dark shadow bottom-right edge, and a crisp rust-copper/orange armored interlocking seal strip strictly along the RIGHT vertical edge',
  },
  {
    pack: 'c3-boss',
    id: 'v8b_c3_shutter_r',
    refScale: 10,
    heroId: 'v8b_c3_shutter_l',
    palette: PAL_C3_SHUTTER,
    accentHex: ['#e5925e', '#bb5330', '#eaf2fa'],
    nwFallback: '#a2adbb',
    kind: 'shutter',
    promptCore:
      'top-down right sliding rectangular armored naval steel blast shutter door (mirror counterpart to Image 2, strictly matching Image 1): ' +
      'heavy riveted slate-steel bevel plate matching Image 2 texture & bolts, with the crisp rust-copper/orange interlocking seal strip strictly along the LEFT vertical edge, keeping consistent top-left (NW) lighting',
  },
  {
    pack: 'c3-boss',
    id: 'v8b_c3_wreck',
    refScale: 3,
    hullRefPack: 'c3-boss',
    hullRefId: 'v8b_c3_hull',
    palette: PAL_C3_WRECK,
    accentHex: ['#b84410', '#e0821c', '#2c7c96', '#cad0de'],
    nwFallback: '#677284',
    kind: 'hulk',
    toneScale: 0.78,
    promptCore:
      'top-down blasted, broken-in-half, sinking charred battleship dreadnought hulk strictly matching Image 1 split two-part silhouette (derived from the live battleship in Image 2, pointed bow at top, sinking stern at bottom). ' +
      'The upper bow half has scorched, blackened teak deck planking, jagged blasted steel ribs along the midship break, charred ruined bridge & smoldering dark-orange turret craters; ' +
      'the detached lower stern half is partially submerged under murky dark teal-blue seawater with shattered funnel, broken seaplane wreckage, and faint dying ember crevices. ' +
      'MUST be dramatically darker, sootier, and lower-contrast than Image 2 live battleship',
  },

  // ═══════════════════ c4-boss (12 sprites) ═══════════════════
  {
    pack: 'c4-boss',
    id: 'v8b_c4_bank_l',
    refScale: 8,
    palette: PAL_C4_BANK,
    accentHex: ['#f2d482', '#c99c46', '#dfe6ee'],
    nwFallback: '#a2adbb',
    kind: 'part',
    promptCore:
      'top-down left-shoulder heavy industrial railway fortress armored radiator/capacitor bank (matching Image 1 bevelled housing silhouette): ' +
      'chunky riveted dark gunmetal steel armor casing framing four horizontal recessed warm brass-gold high-voltage cooling louver slats with crisp metallic rivets and sunlit NW top-left bevel',
  },
  {
    pack: 'c4-boss',
    id: 'v8b_c4_bank_r',
    refScale: 8,
    heroId: 'v8b_c4_bank_l',
    palette: PAL_C4_BANK,
    accentHex: ['#f2d482', '#c99c46', '#dfe6ee'],
    nwFallback: '#a2adbb',
    kind: 'part',
    promptCore:
      'top-down right-shoulder heavy industrial railway fortress armored radiator/capacitor bank (mirror counterpart to Image 2, strictly matching Image 1 silhouette): ' +
      'matching Image 2 riveted gunmetal steel armor casing and four horizontal warm brass-gold cooling louver slats, keeping top-left (NW) key sunlight consistent',
  },
  {
    pack: 'c4-boss',
    id: 'v8b_c4_bank_wreck_l',
    refScale: 8,
    heroId: 'v8b_c4_bank_l',
    palette: PAL_C4_BANK_WRECK,
    accentHex: ['#b84410', '#c99c46', '#73200c'],
    nwFallback: '#677284',
    kind: 'wreck_part',
    promptCore:
      'top-down blown-open, wrecked left radiator/capacitor bank from Image 2, strictly matching Image 1 silhouette: ' +
      'shattered soot-blackened gunmetal casing, two jagged snapped brass-gold girders poking outward, and a scorched dark burnt-orange glowing ruined interior pit',
  },
  {
    pack: 'c4-boss',
    id: 'v8b_c4_bank_wreck_r',
    refScale: 8,
    heroId: 'v8b_c4_bank_l',
    palette: PAL_C4_BANK_WRECK,
    accentHex: ['#b84410', '#c99c46', '#73200c'],
    nwFallback: '#677284',
    kind: 'wreck_part',
    promptCore:
      'top-down blown-open, wrecked right radiator/capacitor bank from Image 2, strictly matching Image 1 silhouette: ' +
      'shattered soot-blackened gunmetal casing, two jagged snapped brass-gold girders poking outward, and a scorched dark burnt-orange glowing ruined interior pit',
  },
  {
    pack: 'c4-boss',
    id: 'v8b_c4_gun_car',
    refScale: 6,
    palette: PAL_C4_GUN_CAR,
    accentHex: ['#f0c020', '#fff0a0', '#e5925e', '#dfe6ee'],
    nwFallback: '#a2adbb',
    kind: 'part',
    promptCore:
      'top-down heavy armored railway gun-train car strictly matching Image 1 vertical rectangular silhouette: ' +
      'riveted gunmetal steel armored railcar body with bold yellow-gold industrial hazard bumper beams at top and bottom, rust-oxide red armored rear engine louver hatch near the top, ' +
      'and a raised circular steel twin-barrel artillery turret mounted mid-lower chassis with two crisp pale-steel gun barrels angled down-left',
  },
  {
    pack: 'c4-boss',
    id: 'v8b_c4_gun_car_wreck',
    refScale: 6,
    heroId: 'v8b_c4_gun_car',
    palette: PAL_C4_GUN_CAR_WRECK,
    accentHex: ['#b84410', '#e0821c', '#f0c020'],
    nwFallback: '#677284',
    kind: 'wreck_part',
    toneScale: 0.84,
    promptCore:
      'top-down derailed, tilted, blasted wreck of the armored railway gun-train car from Image 2, strictly matching Image 1 slanted silhouette: ' +
      'charred soot-blackened twisted steel hull with the turret completely blown off leaving a gaping jagged dark crater with smoldering burnt-orange embers, scuffed bent yellow bumper beams at top and bottom',
  },
  {
    pack: 'c4-boss',
    id: 'v8b_c4_core_locked',
    refScale: 8,
    palette: PAL_C4_CORE_LOCKED,
    accentHex: ['#f2d482', '#c99c46', '#dfe6ee'],
    nwFallback: '#a2adbb',
    kind: 'core_locked',
    promptCore:
      'top-down heavy industrial steel circular reactor dome hatch SEALED SHUT: chunky riveted dark gunmetal armored cap with three horizontal recessed glowing brass/amber cooling vents and bolted lock seams',
  },
  {
    pack: 'c4-boss',
    id: 'v8b_c4_core_bay',
    refScale: 8,
    heroId: 'v8b_c4_core_locked',
    palette: PAL_C4_CORE_BAY,
    accentHex: ['#b84410', '#e0821c', '#946d2e'],
    nwFallback: '#677284',
    kind: 'core_bay',
    toneScale: 0.82,
    promptCore:
      'top-down circular railway fortress reactor socket OPEN AND RECESSED (matching Image 1 silhouette and Image 2 industrial steel & brass style): ' +
      'six radial brass-steel clamping fins around a DEEP DARK recessed mechanical well with dim glowing burnt-orange conduit rings in the dark shadow (clearly darker and recessed, NOT blazing bright white)',
  },
  {
    pack: 'c4-boss',
    id: 'v8b_c4_core_exposed',
    refScale: 8,
    heroId: 'v8b_c4_core_locked',
    palette: PAL_C4_CORE_EXPOSED,
    accentHex: ['#fff0a8', '#e0821c', '#b84410', '#c99c46'],
    nwFallback: '#a2adbb',
    kind: 'core_exposed',
    toneBoost: { contrast: 1.15, lift: 10 },
    promptCore:
      'top-down circular railway fortress reactor core FULLY EXPOSED AND INCANDESCENT (matching Image 1 silhouette and Image 2 industrial steel & brass style): ' +
      'six radial clamping teeth gripping a vivid jewel-like blazing molten amber-gold-white plasma reactor sphere radiating intense golden-white core energy',
  },
  {
    pack: 'c4-boss',
    id: 'v8b_c4_shutter_l',
    refScale: 10,
    palette: PAL_C4_SHUTTER,
    accentHex: ['#dfe6ee', '#a2adbb', '#c99c46'],
    nwFallback: '#dfe6ee',
    kind: 'shutter',
    promptCore:
      'top-down small triangular beveled armored steel dome iris shutter petal wedge strictly matching Image 1 angled wedge silhouette: ' +
      'crisp sunlit pale-steel NW bevel, riveted gunmetal facet groove, subtle brass hinge pin, dark SE shadow rim',
  },
  {
    pack: 'c4-boss',
    id: 'v8b_c4_shutter_r',
    refScale: 10,
    heroId: 'v8b_c4_shutter_l',
    palette: PAL_C4_SHUTTER,
    accentHex: ['#a2adbb', '#dfe6ee', '#c99c46'],
    nwFallback: '#a2adbb',
    kind: 'shutter',
    promptCore:
      'top-down small triangular beveled armored steel dome iris shutter petal wedge strictly matching Image 1 angled wedge silhouette (shaded right counterpart to Image 2): ' +
      'riveted medium-dark gunmetal steel plate with crisp NW sunlit bevel rim and dark SE shadow edge',
  },
  {
    pack: 'c4-boss',
    id: 'v8b_c4_wreck',
    refScale: 3,
    hullRefPack: 'c4-boss',
    hullRefId: 'v8b_c4_hull',
    palette: PAL_C4_WRECK,
    accentHex: ['#b84410', '#e0821c', '#bb5330', '#dfe6ee'],
    nwFallback: '#677284',
    kind: 'hulk',
    toneScale: 0.78,
    promptCore:
      'top-down blasted, blackened, gutted industrial railway siege dome fortress hulk strictly matching Image 1 exact silhouette (derived from the live fortress in Image 2). ' +
      'The huge central ribbed steel dome is caved in and blown open into a jagged blackened crater with faint dying ember crevices; ' +
      'the rear rust-oxide engine house is scorched dark, front cannon mounts are blown craters, bottom-left bogie is twisted off-track, and the derailed blackened gun-car lies diagonally across the broken right rail spur. ' +
      'MUST be visibly darker, sootier, and lower-contrast than Image 2 live fortress',
  },

  // ═══════════════════ c5-boss (8 sprites) ═══════════════════
  {
    pack: 'c5-boss',
    id: 'v8b_c5_pod_wreck_0',
    refScale: 8,
    palette: PAL_C5_POD_WRECK,
    accentHex: ['#b84410', '#73200c', '#bfb296', '#0e1016'],
    nwFallback: '#93a4b8',
    kind: 'wreck_part',
    toneScale: 0.85,
    promptCore:
      'top-down blown-out, gutted armored hover-tank missile pod blast crater (matching Image 1 silhouette): ' +
      'riveted jagged torn gunmetal & scuffed cream-tan outer armor wall surrounding a DEEP BLACKENED CHARRED CRATER filled with twisted dark steel rubble, shattered missile tubes, and a small glowing burnt-orange ember core crack deep in the soot (NOT a flat orange circle — rich dark soot depth & broken steel fragments). NO green or olive tones',
  },
  {
    pack: 'c5-boss',
    id: 'v8b_c5_pod_wreck_1',
    refScale: 8,
    heroId: 'v8b_c5_pod_wreck_0',
    palette: PAL_C5_POD_WRECK,
    accentHex: ['#b84410', '#73200c', '#bfb296', '#0e1016'],
    nwFallback: '#93a4b8',
    kind: 'wreck_part',
    toneScale: 0.85,
    promptCore:
      'top-down blown-out, gutted armored hover-tank missile pod blast crater (mirror counterpart to Image 2, strictly matching Image 1 silhouette): ' +
      'riveted jagged torn gunmetal & scuffed cream-tan outer armor wall surrounding a DEEP BLACKENED CHARRED CRATER matching Image 2 dark soot rubble, broken steel ribs, and small smoldering burnt-orange ember cracks. NO green or olive tones',
  },
  {
    pack: 'c5-boss',
    id: 'v8b_c5_core_locked',
    refScale: 6,
    palette: PAL_C5_CORE_LOCKED,
    accentHex: ['#f89828', '#cc581a', '#d0dce8', '#f2e8cc'],
    nwFallback: '#d0dce8',
    kind: 'core_locked',
    promptCore:
      'top-down heavy armored hover-tank central twin-barrel main turret housing strictly matching Image 1 silhouette (compact octagonal riveted steel & desert-sand turret body on top, twin long straight pale-steel gun barrels extending straight down at bottom). ' +
      'On top of the turret roof sits a SEALED SHUT heavy riveted slate-steel armored blast hatch with bolted locking bars and subtle safety-orange trim stripe near the rear. NO green, NO olive, NO pink or magenta',
  },
  {
    pack: 'c5-boss',
    id: 'v8b_c5_core_bay',
    refScale: 6,
    heroId: 'v8b_c5_core_locked',
    palette: PAL_C5_CORE_BAY,
    accentHex: ['#f89828', '#cc581a', '#d0dce8'],
    nwFallback: '#d0dce8',
    kind: 'core_bay',
    c5ChassisLock: true,
    promptCore:
      'top-down heavy armored hover-tank central twin-barrel turret (matching Image 2 exact steel/sand turret chassis and twin downward gun barrels), ' +
      'with the central roof blast hatch OPEN revealing a DEEP DARK recessed circular mechanical reactor socket pit with heavy steel containment rings, burnt-orange warning collar, and deep dark shadow well (clearly dark recessed bay, NOT fully lit). Strictly NO cyan/aqua, NO magenta/pink, NO olive/green',
  },
  {
    pack: 'c5-boss',
    id: 'v8b_c5_core_exposed',
    refScale: 6,
    heroId: 'v8b_c5_core_locked',
    palette: PAL_C5_CORE_EXPOSED,
    accentHex: ['#fff0a8', '#f89828', '#e0821c', '#cc581a'],
    nwFallback: '#d0dce8',
    kind: 'core_exposed',
    c5ChassisLock: true,
    toneBoost: { contrast: 1.08, lift: 4 },
    promptCore:
      'top-down heavy armored hover-tank central twin-barrel turret (matching Image 2 exact steel/sand turret chassis and twin downward gun barrels): ' +
      'inside the open central circular roof bay glows a VIVID, LUMINOUS, JEWEL-LIKE INCANDESCENT GOLDEN-AMBER plasma reactor core sphere (white-gold core highlight grading to molten solar amber and deep orange rim) matching the amber core light! ' +
      'Strictly ZERO cyan, ZERO aqua, ZERO blue glow, ZERO magenta/pink, ZERO olive/green',
  },
  {
    pack: 'c5-boss',
    id: 'v8b_c5_shutter_l',
    refScale: 10,
    palette: PAL_C5_SHUTTER,
    accentHex: ['#f89828', '#cc581a', '#d0dce8'],
    nwFallback: '#d0dce8',
    kind: 'shutter',
    promptCore:
      'top-down compact rectangular armored hover-tank sliding blast shutter leaf strictly matching Image 1: ' +
      'riveted cool blue-steel beveled armor plate with crisp sunlit NW highlight, recessed seam, and a bold safety-orange inner edge trim strip along the RIGHT vertical border',
  },
  {
    pack: 'c5-boss',
    id: 'v8b_c5_shutter_r',
    refScale: 10,
    heroId: 'v8b_c5_shutter_l',
    palette: PAL_C5_SHUTTER,
    accentHex: ['#f89828', '#cc581a', '#d0dce8'],
    nwFallback: '#d0dce8',
    kind: 'shutter',
    promptCore:
      'top-down compact rectangular armored hover-tank sliding blast shutter leaf (mirror counterpart to Image 2, strictly matching Image 1): ' +
      'riveted cool blue-steel beveled armor plate matching Image 2 bolts & texture, with the bold safety-orange inner edge trim strip along the LEFT vertical border, keeping consistent NW top-left lighting',
  },
  {
    pack: 'c5-boss',
    id: 'v8b_c5_wreck',
    refScale: 3,
    hullRefPack: 'c5-boss',
    hullRefId: 'v8b_c5_hull',
    palette: PAL_C5_WRECK,
    accentHex: ['#b84410', '#e0821c', '#73200c', '#93a4b8'],
    nwFallback: '#62728a',
    kind: 'hulk',
    toneScale: 0.76,
    promptCore:
      'top-down charred, blackened, cracked-in-half hover-tank fortress hulk strictly matching Image 1 exact silhouette (derived from the live hovercraft fortress in Image 2). ' +
      'Deflated crumpled dark charcoal rubber hover-skirt around the perimeter, soot-blackened steel and scorched weathered tan deck plates split diagonally by a jagged blown-out chasm across the middle, ' +
      'shattered central core turret with faint dying orange ember glow in the fracture, and dark blasted empty turbine holes. ' +
      'MUST be dramatically darker, sootier, and lower-contrast than Image 2 live hover-tank. Strictly NO olive or green hues',
  },

  // ═══════════════════ c6-boss (8 sprites) ═══════════════════
  {
    pack: 'c6-boss',
    id: 'v8b_c6_gun_wreck_0',
    refScale: 8,
    palette: PAL_C6_GUN_WRECK,
    accentHex: ['#e0821c', '#b84410', '#eaf2fa'],
    nwFallback: '#a4b8ce',
    kind: 'wreck_part',
    promptCore:
      'top-down blasted, destroyed bomber wing-turret crater strictly matching Image 1 silhouette: ' +
      'jagged charred dark naval-steel circular turret ring with two bent broken pale-steel gun barrel stubs protruding downward and a smoldering dark ember blast pit in the center',
  },
  {
    pack: 'c6-boss',
    id: 'v8b_c6_gun_wreck_1',
    refScale: 8,
    heroId: 'v8b_c6_gun_wreck_0',
    palette: PAL_C6_GUN_WRECK,
    accentHex: ['#e0821c', '#b84410', '#eaf2fa'],
    nwFallback: '#a4b8ce',
    kind: 'wreck_part',
    promptCore:
      'top-down blasted, destroyed bomber wing-turret crater (variant matching Image 1 silhouette with twisted broken barrels sticking out at different angles, ' +
      'matching Image 2 charred naval-steel turret ring and smoldering dark amber-orange blast pit)',
  },
  {
    pack: 'c6-boss',
    id: 'v8b_c6_core_locked',
    refScale: 8,
    palette: PAL_C6_CORE_LOCKED,
    accentHex: ['#ff8a5a', '#e2483a', '#a8bd88'],
    nwFallback: '#748c5e',
    kind: 'core_locked',
    promptCore:
      'top-down heavy circular super-bomber dorsal reactor bay SEALED SHUT strictly matching Image 1 silhouette: ' +
      'riveted olive-drab & dark gunmetal armored split blast hatch doors with bolted reinforcing ribs, central sealed seam, and bold crimson-orange identification warning trim along the left and right outer rails',
  },
  {
    pack: 'c6-boss',
    id: 'v8b_c6_core_bay',
    refScale: 8,
    heroId: 'v8b_c6_core_locked',
    palette: PAL_C6_CORE_BAY,
    accentHex: ['#b84410', '#e0821c', '#a4b8ce'],
    nwFallback: '#62758e',
    kind: 'core_bay',
    toneScale: 0.80,
    promptCore:
      'top-down circular super-bomber dorsal reactor socket OPEN AND RECESSED (matching Image 1 silhouette): ' +
      'dark riveted naval-steel outer bezel with four diagonal bolt clamps surrounding a DEEP DARK recessed cylindrical mechanical core well with dark shadowed cooling fins and only a dim burnt-amber rim glow inside (clearly dark recessed socket, NOT blazing bright)',
  },
  {
    pack: 'c6-boss',
    id: 'v8b_c6_core_exposed',
    refScale: 8,
    heroId: 'v8b_c6_core_locked',
    palette: PAL_C6_CORE_EXPOSED,
    accentHex: ['#fff0a8', '#fff0a0', '#e0821c', '#b84410'],
    nwFallback: '#a4b8ce',
    kind: 'core_exposed',
    toneBoost: { contrast: 1.14, lift: 10 },
    promptCore:
      'top-down circular super-bomber dorsal reactor core FULLY EXPOSED AND INCANDESCENT (matching Image 1 silhouette): ' +
      'dark riveted naval-steel outer bezel with four diagonal bolt clamps surrounding a vivid jewel-like blazing incandescent amber-gold-white plasma reactor orb radiating fiery golden-white heat onto the bevelled steel collar',
  },
  {
    pack: 'c6-boss',
    id: 'v8b_c6_shutter_l',
    refScale: 10,
    palette: PAL_C6_SHUTTER,
    accentHex: ['#ff8a5a', '#e2483a', '#a8bd88'],
    nwFallback: '#a8bd88',
    kind: 'shutter',
    promptCore:
      'top-down left sliding rectangular armored super-bomber dorsal bay shutter door strictly matching Image 1: ' +
      'riveted olive-green aircraft aluminum armor plate with crisp sunlit NW highlight, recessed panel bolts, and a bold coral-orange/red warning stripe strictly along the LEFT vertical edge',
  },
  {
    pack: 'c6-boss',
    id: 'v8b_c6_shutter_r',
    refScale: 10,
    heroId: 'v8b_c6_shutter_l',
    palette: PAL_C6_SHUTTER,
    accentHex: ['#ff8a5a', '#e2483a', '#a8bd88'],
    nwFallback: '#a8bd88',
    kind: 'shutter',
    promptCore:
      'top-down right sliding rectangular armored super-bomber dorsal bay shutter door (mirror counterpart to Image 2, strictly matching Image 1): ' +
      'riveted olive-green aircraft aluminum armor plate matching Image 2 bolts & texture, with the bold coral-orange/red warning stripe strictly along the RIGHT vertical edge, keeping consistent NW top-left lighting',
  },
  {
    pack: 'c6-boss',
    id: 'v8b_c6_wreck',
    refScale: 3,
    hullRefPack: 'c6-boss',
    hullRefId: 'v8b_c6_hull',
    palette: PAL_C6_WRECK,
    accentHex: ['#e0821c', '#b84410', '#58a8d8', '#a4b8ce'],
    nwFallback: '#62758e',
    kind: 'hulk',
    toneScale: 0.78,
    promptCore:
      'top-down charred, broken, wing-sheared super-bomber central fuselage hulk strictly matching Image 1 exact silhouette (derived from the live camo super-bomber in Image 2, shattered nose at bottom, torn tail at top). ' +
      'Dark scorched forest-olive & charcoal-brown military camo fuselage with blackened blast craters, sheared jagged wing-root ribs glowing with tiny dying amber sparks along the left and right snapped edges, ' +
      'two burnt dark naval-steel inner engine nacelles, hollow blackened central dorsal core hole, and cracked dim blue-steel glazed cockpit canopy at bottom. ' +
      'MUST be visibly darker, sootier, and lower-contrast than Image 2 live bomber. Strictly NO tan, NO sand, NO khaki, NO cream colors',
  },
];

// Validate all palettes on module load
for (const spec of BOSS_SPECS) {
  const maxC = spec.kind === 'hulk' ? 24 : 16;
  if (spec.palette.length > maxC) {
    throw new Error(`${spec.id}: palette has ${spec.palette.length} colors (max ${maxC})`);
  }
  for (const hex of spec.palette) {
    if (!ALLOWED_UNITS.has(hex.toLowerCase())) {
      throw new Error(`${spec.id}: color ${hex} is outside assets/palettes/units.json`);
    }
    if (spec.pack === 'c6-boss' && spec.kind === 'hulk' && C6_SANDY_HEX.has(hex.toLowerCase())) {
      throw new Error(`${spec.id}: forbidden sandy color ${hex} on c6 wreck`);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers: Color Math, Metrics, Baseline Extraction, Conditioning Refs
// ─────────────────────────────────────────────────────────────────────────────

function hsv(r, g, b) {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const d = mx - mn;
  const v = mx / 255;
  const s = mx === 0 ? 0 : d / mx;
  let h = 0;
  if (d > 0) {
    if (mx === r) h = (60 * ((g - b) / d) + 360) % 360;
    else if (mx === g) h = 60 * ((b - r) / d) + 120;
    else h = 60 * ((r - g) / d) + 240;
  }
  return [h, s, v];
}

function isCyanAquaRgb(r, g, b) {
  const [h, s, v] = hsv(r, g, b);
  // Matches player aqua shot / jets_cyan band (#08e8dc, #8efcf4, #22b4e0, #b8f6ff) without flagging neutral blue-slate armor (#62728a at h=216, v=0.54)
  return h >= 165 && h <= 205 && s > 0.22 && v > 0.65;
}

function isOliveRgb(r, g, b) {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  if (mx - mn < 24) return false;
  let h = 0;
  if (mx === r) h = (60 * ((g - b) / (mx - mn)) + 360) % 360;
  else if (mx === g) h = 60 * ((b - r) / (mx - mn)) + 120;
  else h = 60 * ((r - g) / (mx - mn)) + 240;
  return h >= 60 && h <= 150 && (mx - mn) / mx > 0.25;
}

function spriteStats(img) {
  const { width: w, height: h, data } = img;
  const px = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return [0, 0, 0, 0];
    const i = (y * w + x) * 4;
    return [data[i], data[i + 1], data[i + 2], data[i + 3]];
  };
  const colors = new Set();
  let opaque = 0;
  let semi = 0;
  let edge = 0;
  let darkEdge = 0;
  let litN = 0;
  let litV = 0;
  let shN = 0;
  let shV = 0;
  let vMin = 1;
  let vMax = 0;
  let lumSum = 0;
  let olivePx = 0;
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = px(x, y);
      if (!a) continue;
      if (a !== 255) semi++;
      opaque++;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
      colors.add(rgbToHex(r, g, b));
      lumSum += (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      if (isOliveRgb(r, g, b)) olivePx++;
      const open = (dx, dy) => px(x + dx, y + dy)[3] === 0;
      const lit = open(-1, 0) || open(0, -1);
      const sh = open(1, 0) || open(0, 1);
      const v = Math.max(r, g, b) / 255;
      if (r !== 0x0b || g !== 0x0d || b !== 0x1a) {
        vMin = Math.min(vMin, v);
        vMax = Math.max(vMax, v);
      }
      if (lit || sh) {
        edge++;
        if (v < 0.3) darkEdge++;
      }
      if (lit && !sh) {
        litN++;
        litV += v;
      }
      if (sh && !lit) {
        shN++;
        shV += v;
      }
    }
  }
  return {
    opaque,
    semi,
    uniqueColors: colors.size,
    colors,
    vMin,
    vMax,
    dV: vMax - vMin,
    meanLum: opaque ? lumSum / opaque : 0,
    olivePx,
    darkEdgeFrac: edge ? darkEdge / edge : 0,
    litDelta: (litN ? litV / litN : 0) - (shN ? shV / shN : 0),
    bboxRect: x1 >= x0 ? { x0, y0, bw: x1 - x0 + 1, bh: y1 - y0 + 1 } : { x0: 0, y0: 0, bw: 1, bh: 1 },
  };
}

function padTransparent(img, pad) {
  const W = img.width + pad * 2;
  const H = img.height + pad * 2;
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < img.height; y++) {
    const sOff = y * img.width * 4;
    const dOff = ((y + pad) * W + pad) * 4;
    data.set(img.data.subarray(sOff, sOff + img.width * 4), dOff);
  }
  return { width: W, height: H, data };
}

function ensureBaselinePacks() {
  mkdirSync(ORIG_DIR, { recursive: true });
  mkdirSync(REFS_DIR, { recursive: true });
  mkdirSync(GEN_DIR, { recursive: true });

  const loaded = {};
  for (const pack of PACKS) {
    const pDir = join(ORIG_DIR, pack);
    mkdirSync(pDir, { recursive: true });
    const mPath = join(pDir, 'manifest.json');
    const sPath = join(pDir, 'sheet.png');
    if (!existsSync(mPath)) {
      const mBuf = execFileSync('git', ['show', `${BASELINE_REF}:assets/sprites/${pack}/manifest.json`], {
        cwd: REPO_ROOT,
        maxBuffer: 32 * 1024 * 1024,
      });
      writeFileSync(mPath, mBuf);
    }
    if (!existsSync(sPath)) {
      const sBuf = execFileSync('git', ['show', `${BASELINE_REF}:assets/sprites/${pack}/sheet.png`], {
        cwd: REPO_ROOT,
        maxBuffer: 64 * 1024 * 1024,
      });
      writeFileSync(sPath, sBuf);
    }
    const manifest = JSON.parse(readFileSync(mPath, 'utf8'));
    const sheet = readPng(sPath);
    const byId = new Map(manifest.sprites.map((s) => [s.id, s]));
    loaded[pack] = { manifest, sheet, byId };
  }
  return loaded;
}

function getBaselineSprite(baselines, pack, id) {
  const b = baselines[pack];
  const e = b.byId.get(id);
  if (!e) throw new Error(`Missing baseline sprite ${pack}/${id}`);
  return cropRect(b.sheet, e.x, e.y, e.w, e.h);
}

function writeConditioningRefs(baselines) {
  for (const spec of BOSS_SPECS) {
    const refPath = join(REFS_DIR, `${spec.id}_ref.png`);
    if (!existsSync(refPath)) {
      const orig = getBaselineSprite(baselines, spec.pack, spec.id);
      const up = scaleNearest(orig, spec.refScale);
      const pad = Math.max(24, Math.round(Math.max(up.width, up.height) * 0.12));
      writePng(refPath, padTransparent(up, pad));
    }
    if (spec.hullRefPack && spec.hullRefId) {
      const hullRefPath = join(REFS_DIR, `${spec.hullRefId}_ref.png`);
      if (!existsSync(hullRefPath)) {
        const hull1x = readPng(join(REPO_ROOT, 'assets/sprites', spec.hullRefPack, 'nb3_sources', `${spec.hullRefId}.png`));
        const up = scaleNearest(hull1x, 3);
        writePng(hullRefPath, padTransparent(up, 24));
      }
    }
  }
}

function buildPrompt(spec, hasSecondRef) {
  const aspectHint =
    spec.kind === 'hulk'
      ? 'STRICTLY match the exact top-down 2D orthogonal outline, split/broken proportions, and orientation of Image 1 (the silhouette template), painting it as the scorched, blasted, charred ruin of the live boss warship shown in Image 2.'
      : hasSecondRef
        ? 'STRICTLY match the exact top-down 2D orthogonal outline, proportions, and element placement of Image 1 (the silhouette template), while matching the exact material palette, rivets, and lighting style of Image 2.'
        : 'STRICTLY match the exact top-down 2D orthogonal outline, proportions, and element placement of Image 1 (the silhouette template).';

  return (
    `Crisp 1990s 16-bit Japanese arcade top-down shmup boss pixel-art sprite (Toaplan / Cave / Raizing style) on a 100% pure transparent background. ` +
    `${aspectHint} ` +
    `Subject: ${spec.promptCore}. ` +
    `Lighting: strong crisp top-left (NW 45-degree) key light with bright specular steel/armor bevels on top-left edges and deep navy-black (#0b0d1a) shadow contour on bottom-right (SE) edges. ` +
    `Style rules: hand-crafted chunky arcade pixel-art readability, zero anti-aliased haze, zero drop shadows outside the silhouette, zero floating background debris, zero text/labels, strictly NO neon magenta/hot-pink.`
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Phase 1 & Phase 2 Live Nano Banana 3 Generation
// ─────────────────────────────────────────────────────────────────────────────

async function generateAll({ only = null, force = false } = {}) {
  const baselines = ensureBaselinePacks();
  writeConditioningRefs(baselines);

  const selected = only
    ? BOSS_SPECS.filter((s) => s.id === only || s.pack === only)
    : BOSS_SPECS;
  if (selected.length === 0) throw new Error(`No specs matched --only ${only}`);

  const phase1 = selected.filter((s) => !s.heroId);
  const phase2 = selected.filter((s) => Boolean(s.heroId));

  const runOne = async (spec, refs) => {
    const outPath = join(GEN_DIR, `${spec.id}.png`);
    if (!force && existsSync(outPath)) {
      console.log(`  [SKIP] ${spec.id} (exists; use --force to regenerate)`);
      return;
    }
    const prompt = buildPrompt(spec, refs.length > 1);
    const orig = getBaselineSprite(baselines, spec.pack, spec.id);
    const ratio = orig.width / orig.height;
    const aspectRatio = ratio > 1.25 ? '4:3' : ratio < 0.78 ? '3:4' : '1:1';

    let lastErr = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        console.log(`  [GEN] ${spec.id} (${orig.width}x${orig.height}, refs=${refs.length}, attempt=${attempt})...`);
        const res = await callNanoBanana3Api({
          model: 'gemini-nano-banana-3',
          background: 'TRANSPARENT',
          aspectRatio,
          imageSize: '1K',
          referenceImages: refs,
          prompt,
          timeoutMs: 90000,
        });
        if (!res.images || res.images.length === 0) {
          throw new Error(`No images returned for ${spec.id}`);
        }
        writeFileSync(outPath, res.images[0].buffer);
        console.log(`  [SAVED] ${spec.id} (${res.images[0].buffer.length} bytes)`);
        return;
      } catch (err) {
        lastErr = err;
        console.warn(`  [RETRY] ${spec.id} attempt ${attempt} failed: ${err.message}`);
        await new Promise((r) => setTimeout(r, 2000 * attempt));
      }
    }
    throw lastErr;
  };

  if (phase1.length > 0) {
    console.log(`[NB3] Phase 1: Generating ${phase1.length} primary sprite(s)...`);
    for (let i = 0; i < phase1.length; i += 4) {
      const batch = phase1.slice(i, i + 4);
      await Promise.all(
        batch.map((spec) => {
          const refs = [join(REFS_DIR, `${spec.id}_ref.png`)];
          if (spec.hullRefId) refs.push(join(REFS_DIR, `${spec.hullRefId}_ref.png`));
          return runOne(spec, refs);
        }),
      );
    }
  }

  if (phase2.length > 0) {
    console.log(`[NB3] Phase 2: Generating ${phase2.length} coherent variant sprite(s)...`);
    for (let i = 0; i < phase2.length; i += 4) {
      const batch = phase2.slice(i, i + 4);
      await Promise.all(
        batch.map((spec) => {
          const heroRaw = join(GEN_DIR, `${spec.heroId}.png`);
          if (!existsSync(heroRaw)) {
            throw new Error(`Missing Phase 1 raw output ${heroRaw} required by ${spec.id}`);
          }
          return runOne(spec, [join(REFS_DIR, `${spec.id}_ref.png`), heroRaw]);
        }),
      );
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Deterministic 1x Silhouette-Locked Palette-Vote Snapper & Art-Bible Polisher
// ─────────────────────────────────────────────────────────────────────────────

function nearestInPalette(r, g, b, entries, lWeight = 1.12, cWeight = 1.45) {
  const lab = rgbToOklab(r, g, b);
  let best = entries[0];
  let bestD = Infinity;
  for (const e of entries) {
    const dL = (lab[0] - e.lab[0]) * lWeight;
    const dA = (lab[1] - e.lab[1]) * cWeight;
    const dB = (lab[2] - e.lab[2]) * cWeight;
    const d = dL * dL + dA * dA + dB * dB;
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

function eliminateOrphansInPlace(img, maxPasses = 24, protectedMask = null) {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const keyAt = (x, y) => {
    const o = (y * w + x) * 4;
    if (data[o + 3] < 128) return -1;
    return (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
  };
  for (let pass = 0; pass < maxPasses; pass++) {
    let changed = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        if (protectedMask && protectedMask[idx]) continue;
        const c = keyAt(x, y);
        if (c < 0) continue;
        let same = 0;
        const counts = new Map();
        for (const [dx, dy] of DIRS4) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nc = keyAt(nx, ny);
          if (nc < 0) continue;
          if (nc === c) same++;
          counts.set(nc, (counts.get(nc) || 0) + 1);
        }
        if (same === 0 && counts.size > 0) {
          let bestCol = c;
          let bestN = -1;
          for (const [k, n] of counts) {
            if (n > bestN || (n === bestN && k < bestCol)) {
              bestN = n;
              bestCol = k;
            }
          }
          const o = idx * 4;
          data[o] = (bestCol >> 16) & 255;
          data[o + 1] = (bestCol >> 8) & 255;
          data[o + 2] = bestCol & 255;
          data[o + 3] = 255;
          changed++;
        }
      }
    }
    if (changed === 0) break;
  }
  return { width: w, height: h, data };
}

function snapBossOverlay(origImg, nb3Raw, spec) {
  const { width: w, height: h, data: tdata } = origImg;
  const stOrig = spriteStats(origImg);
  const { x0, y0, bw, bh } = stOrig.bboxRect;

  const cropped = cropToAlpha(nb3Raw, { alphaThreshold: 110, pad: 0 });
  const { width: sw, height: sh, data: sdata } = cropped;
  const palEntries = buildPaletteEntries(spec.palette);
  const outlineIdx = palEntries.findIndex((e) => e.hex === OUTLINE);
  const accentSet = new Set((spec.accentHex ?? []).map((c) => c.toLowerCase()));

  const cache = new Map();
  const lookupPalIdx = (r, g, b) => {
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let idx = cache.get(key);
    if (idx === undefined) {
      const lab = rgbToOklab(r, g, b);
      let bestI = 0;
      let bestD = Infinity;
      for (let k = 0; k < palEntries.length; k++) {
        const e = palEntries[k];
        const dL = (lab[0] - e.lab[0]) * 1.15;
        const dA = (lab[1] - e.lab[1]) * 1.48;
        const dB = (lab[2] - e.lab[2]) * 1.48;
        const d = dL * dL + dA * dA + dB * dB;
        if (d < bestD) {
          bestD = d;
          bestI = k;
        }
      }
      cache.set(key, bestI);
      idx = bestI;
    }
    return idx;
  };

  const snappedData = new Uint8Array(bw * bh * 4);
  const brightRunnerUp = new Uint8Array(bw * bh);
  const rawMask = new Uint8Array(bw * bh);
  const votes = new Float64Array(palEntries.length);

  for (let by = 0; by < bh; by++) {
    const cy0 = Math.floor((by * sh) / bh);
    const cy1 = Math.max(cy0 + 1, Math.floor(((by + 1) * sh) / bh));
    const stepY = Math.max(1, Math.floor((cy1 - cy0) / 7));
    for (let bx = 0; bx < bw; bx++) {
      const cx0 = Math.floor((bx * sw) / bw);
      const cx1 = Math.max(cx0 + 1, Math.floor(((bx + 1) * sw) / bw));
      const stepX = Math.max(1, Math.floor((cx1 - cx0) / 7));

      votes.fill(0);
      let opaqueN = 0;
      let totalN = 0;
      for (let sy = cy0; sy < cy1; sy += stepY) {
        for (let sx = cx0; sx < cx1; sx += stepX) {
          totalN++;
          const o = (sy * sw + sx) * 4;
          if (sdata[o + 3] < 110) continue;
          opaqueN++;
          let r = sdata[o];
          let g = sdata[o + 1];
          let b = sdata[o + 2];
          if (spec.toneScale) {
            r = Math.max(0, Math.min(255, Math.round(r * spec.toneScale)));
            g = Math.max(0, Math.min(255, Math.round(g * spec.toneScale)));
            b = Math.max(0, Math.min(255, Math.round(b * spec.toneScale)));
          } else if (spec.toneBoost) {
            const { contrast = 1.0, lift = 0 } = spec.toneBoost;
            r = Math.max(0, Math.min(255, Math.round((r - 118) * contrast + 118 + lift)));
            g = Math.max(0, Math.min(255, Math.round((g - 118) * contrast + 118 + lift)));
            b = Math.max(0, Math.min(255, Math.round((b - 118) * contrast + 118 + lift)));
          }
          const pi = lookupPalIdx(r, g, b);
          const hx = palEntries[pi].hex;
          const wVote = pi === outlineIdx ? 0.64 : accentSet.has(hx) ? 1.35 : 1.0;
          votes[pi] += wVote;
        }
      }
      if (opaqueN === 0 || opaqueN / Math.max(1, totalN) < 0.22) continue;
      rawMask[by * bw + bx] = 1;

      let bestI = 0;
      let bestV = -1;
      let bestBrightI = 0;
      let bestBrightV = -1;
      for (let k = 0; k < palEntries.length; k++) {
        if (votes[k] > bestV) {
          bestV = votes[k];
          bestI = k;
        }
        const [r, g, b] = palEntries[k].rgb;
        if (k !== outlineIdx && hsv(r, g, b)[2] >= 0.38 && votes[k] > bestBrightV) {
          bestBrightV = votes[k];
          bestBrightI = k;
        }
      }
      const di = (by * bw + bx) * 4;
      snappedData[di] = palEntries[bestI].rgb[0];
      snappedData[di + 1] = palEntries[bestI].rgb[1];
      snappedData[di + 2] = palEntries[bestI].rgb[2];
      snappedData[di + 3] = 255;
      brightRunnerUp[by * bw + bx] = bestBrightV > 0 ? bestBrightI : bestI;
    }
  }

  let inter = 0;
  let union = 0;
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      const tOn = tdata[((y0 + by) * w + (x0 + bx)) * 4 + 3] >= 128;
      const nOn = rawMask[by * bw + bx] === 1;
      if (tOn && nOn) inter++;
      if (tOn || nOn) union++;
    }
  }
  const rawIoU = union ? inter / union : 0;

  // Lock 100% strictly onto baseline binary alpha mask (0-pixel alpha drift!)
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ti = (y * w + x) * 4;
      if (tdata[ti + 3] < 128) continue;
      const bx = x - x0;
      const by = y - y0;
      const si = (by * bw + bx) * 4;
      if (bx >= 0 && bx < bw && by >= 0 && by < bh && snappedData[si + 3] >= 128) {
        out[ti] = snappedData[si];
        out[ti + 1] = snappedData[si + 1];
        out[ti + 2] = snappedData[si + 2];
        out[ti + 3] = 255;
      } else {
        const fb = nearestInPalette(tdata[ti], tdata[ti + 1], tdata[ti + 2], palEntries);
        out[ti] = fb.rgb[0];
        out[ti + 1] = fb.rgb[1];
        out[ti + 2] = fb.rgb[2];
        out[ti + 3] = 255;
      }
    }
  }

  // Selective directional outline on outer 1px silhouette boundary:
  //   - Pure SE shadow edge -> #0b0d1a
  //   - Pure NW sunlit rim -> keep lit (>= minV)
  //   - Corner pixels -> follow baseline outline polarity
  const outlineRgb = hexToRgb(OUTLINE);
  const nwFallbackRgb = hexToRgb(spec.nwFallback);
  const isOpaque = (x, y) => x >= 0 && y >= 0 && x < w && y < h && out[(y * w + x) * 4 + 3] >= 128;
  const isDarkRole = spec.kind === 'hulk' || spec.kind === 'wreck_part' || spec.kind === 'core_bay';

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isOpaque(x, y)) continue;
      const lit = !isOpaque(x - 1, y) || !isOpaque(x, y - 1);
      const shadow = !isOpaque(x + 1, y) || !isOpaque(x, y + 1);
      if (!lit && !shadow) continue;
      const o = (y * w + x) * 4;
      const origHex = rgbToHex(tdata[o], tdata[o + 1], tdata[o + 2]);
      if (shadow && !lit) {
        out[o] = outlineRgb[0];
        out[o + 1] = outlineRgb[1];
        out[o + 2] = outlineRgb[2];
      } else if (lit && !shadow) {
        const [, , v] = hsv(out[o], out[o + 1], out[o + 2]);
        const minV = isDarkRole ? 0.28 : 0.42;
        if (v < minV) {
          const bx = x - x0;
          const by = y - y0;
          const scIdx = bx >= 0 && bx < bw && by >= 0 && by < bh ? brightRunnerUp[by * bw + bx] : -1;
          if (scIdx >= 0 && palEntries[scIdx].hex !== OUTLINE && hsv(...palEntries[scIdx].rgb)[2] >= minV) {
            out[o] = palEntries[scIdx].rgb[0];
            out[o + 1] = palEntries[scIdx].rgb[1];
            out[o + 2] = palEntries[scIdx].rgb[2];
          } else {
            out[o] = nwFallbackRgb[0];
            out[o + 1] = nwFallbackRgb[1];
            out[o + 2] = nwFallbackRgb[2];
          }
        }
      } else if (origHex === OUTLINE) {
        out[o] = outlineRgb[0];
        out[o + 1] = outlineRgb[1];
        out[o + 2] = outlineRgb[2];
      }
    }
  }

  let img = eliminateAllOrphans({ width: w, height: h, data: out }, { maxPasses: 12 });
  img = eliminateOrphansInPlace(img, 24);

  // Guard darkEdgeFrac in [0.34, 0.86] (non-hulk) or >= 0.34 (hulk), and litDelta > 0.08
  let st = spriteStats(img);
  if (st.darkEdgeFrac < 0.34) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!isOpaque(x, y)) continue;
        const shadow = !isOpaque(x + 1, y) || !isOpaque(x, y + 1);
        if (shadow) {
          const o = (y * w + x) * 4;
          img.data[o] = outlineRgb[0];
          img.data[o + 1] = outlineRgb[1];
          img.data[o + 2] = outlineRgb[2];
        }
      }
    }
    img = eliminateOrphansInPlace(eliminateAllOrphans(img, { maxPasses: 12 }), 24);
    st = spriteStats(img);
  }
  if (st.litDelta <= 0.09 || (spec.kind !== 'hulk' && st.darkEdgeFrac > 0.86)) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!isOpaque(x, y)) continue;
        const lit = !isOpaque(x - 1, y) || !isOpaque(x, y - 1);
        const shadow = !isOpaque(x + 1, y) || !isOpaque(x, y + 1);
        if (lit && !shadow) {
          const o = (y * w + x) * 4;
          if (hsv(img.data[o], img.data[o + 1], img.data[o + 2])[2] < 0.48) {
            img.data[o] = nwFallbackRgb[0];
            img.data[o + 1] = nwFallbackRgb[1];
            img.data[o + 2] = nwFallbackRgb[2];
          }
        }
      }
    }
    img = eliminateOrphansInPlace(eliminateAllOrphans(img, { maxPasses: 12 }), 24);
    st = spriteStats(img);
  }

  return { img, rawIoU, stats: st, audit: auditAsset(img) };
}

/**
 * Keep the twin downward gun barrels & lower turret housing (y >= 38) pixel-locked across
 * `v8b_c5_core_locked`, `v8b_c5_core_bay`, and `v8b_c5_core_exposed` so switching core state
 * in-game has zero barrel flicker while the roof reactor bay transitions cleanly.
 */
function lockC5TurretBarrels(stateImg, lockedImg) {
  const { width: w, height: h } = stateImg;
  const data = stateImg.data.slice();
  const protectedMask = new Uint8Array(w * h);
  for (let y = 38; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const o = idx * 4;
      data[o] = lockedImg.data[o];
      data[o + 1] = lockedImg.data[o + 1];
      data[o + 2] = lockedImg.data[o + 2];
      data[o + 3] = lockedImg.data[o + 3];
      protectedMask[idx] = 1;
    }
  }
  let img = eliminateAllOrphans({ width: w, height: h, data }, { maxPasses: 12, protectedMask });
  img = eliminateOrphansInPlace(img, 24, protectedMask);
  if (countOrphanPixels(img) > 0) {
    img = eliminateOrphansInPlace(eliminateAllOrphans(img, { maxPasses: 12 }), 24);
  }
  return img;
}

// ─────────────────────────────────────────────────────────────────────────────
// Zoomed 3x/4x Before vs After QA Contact Boards (Per-Boss)
// ─────────────────────────────────────────────────────────────────────────────

function blitOnto(dst, dstW, src, ox, oy) {
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const si = (y * src.width + x) * 4;
      if (src.data[si + 3] < 128) continue;
      const di = ((oy + y) * dstW + (ox + x)) * 4;
      dst[di] = src.data[si];
      dst[di + 1] = src.data[si + 1];
      dst[di + 2] = src.data[si + 2];
      dst[di + 3] = 255;
    }
  }
}

function drawRectFrame(buf, W, x0, y0, rw, rh, rgb) {
  const set = (x, y) => {
    if (x < 0 || y < 0 || x >= W) return;
    const o = (y * W + x) * 4;
    if (o + 3 >= buf.length) return;
    buf[o] = rgb[0];
    buf[o + 1] = rgb[1];
    buf[o + 2] = rgb[2];
    buf[o + 3] = 255;
  };
  for (let x = x0; x < x0 + rw; x++) {
    set(x, y0);
    set(x, y0 + rh - 1);
  }
  for (let y = y0; y < y0 + rh; y++) {
    set(x0, y);
    set(x0 + rw - 1, y);
  }
}

function renderQaBoards(baselines) {
  for (const pack of PACKS) {
    const specs = BOSS_SPECS.filter((s) => s.pack === pack);
    const hulkSpec = specs.find((s) => s.kind === 'hulk');
    const partSpecs = specs.filter((s) => s.kind !== 'hulk');

    // Top row: Live Round 1 Hull (2x) | Before Hulk (2x) | After NB3 Hulk (2x)
    const hullId = hulkSpec.hullRefId;
    const hullImg = scaleNearest(readPng(join(REPO_ROOT, 'assets/sprites', pack, 'nb3_sources', `${hullId}.png`)), 2);
    const hulkBefore = scaleNearest(getBaselineSprite(baselines, pack, hulkSpec.id), 2);
    const hulkAfter = scaleNearest(readPng(join(REPO_ROOT, 'assets/sprites', pack, 'nb3_sources', `${hulkSpec.id}.png`)), 2);

    // Part pairs: Before (4x) next to After (4x), arranged 3 pairs per row
    const pairs = partSpecs.map((spec) => {
      const scale = spec.id.includes('shutter') ? 6 : 4;
      const before = scaleNearest(getBaselineSprite(baselines, pack, spec.id), scale);
      const after = scaleNearest(readPng(join(REPO_ROOT, 'assets/sprites', pack, 'nb3_sources', `${spec.id}.png`)), scale);
      return { id: spec.id, before, after };
    });

    const pad = 16;
    const gap = 8;
    const topW = pad * 4 + hullImg.width + hulkBefore.width + hulkAfter.width;
    const topH = pad * 2 + Math.max(hullImg.height, hulkBefore.height, hulkAfter.height);

    const perRow = 3;
    const rows = [];
    for (let i = 0; i < pairs.length; i += perRow) {
      rows.push(pairs.slice(i, i + perRow));
    }

    const rowDims = rows.map((row) => {
      const rw = row.reduce((acc, p) => acc + p.before.width + gap + p.after.width + pad * 2, pad);
      const rh = row.reduce((acc, p) => Math.max(acc, Math.max(p.before.height, p.after.height)), 0) + pad * 2;
      return { rw, rh };
    });

    const W = Math.max(topW, ...rowDims.map((d) => d.rw));
    const H = topH + rowDims.reduce((a, d) => a + d.rh, 0) + pad;
    const data = new Uint8Array(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      data[i * 4] = 22;
      data[i * 4 + 1] = 26;
      data[i * 4 + 2] = 36;
      data[i * 4 + 3] = 255;
    }

    // Blit top hulk showcase (Hull | Before Wreck | After Wreck)
    let tx = pad;
    blitOnto(data, W, hullImg, tx, pad);
    drawRectFrame(data, W, tx - 2, pad - 2, hullImg.width + 4, hullImg.height + 4, [90, 120, 160]);
    tx += hullImg.width + pad;
    blitOnto(data, W, hulkBefore, tx, pad);
    drawRectFrame(data, W, tx - 2, pad - 2, hulkBefore.width + 4, hulkBefore.height + 4, [150, 90, 90]);
    tx += hulkBefore.width + pad;
    blitOnto(data, W, hulkAfter, tx, pad);
    drawRectFrame(data, W, tx - 2, pad - 2, hulkAfter.width + 4, hulkAfter.height + 4, [90, 190, 120]);

    // Blit part Before|After pairs
    let curY = topH;
    for (let r = 0; r < rows.length; r++) {
      let cx = pad;
      for (const p of rows[r]) {
        blitOnto(data, W, p.before, cx, curY + pad);
        drawRectFrame(data, W, cx - 2, curY + pad - 2, p.before.width + 4, p.before.height + 4, [150, 90, 90]);
        cx += p.before.width + gap;
        blitOnto(data, W, p.after, cx, curY + pad);
        drawRectFrame(data, W, cx - 2, curY + pad - 2, p.after.width + 4, p.after.height + 4, [90, 190, 120]);
        cx += p.after.width + pad * 2;
      }
      curY += rowDims[r].rh;
    }

    const outPath = join(RAW_DIR, `qa_${pack.replace('-', '_')}.png`);
    writePng(outPath, { width: W, height: H, data });
    console.log(`[QA] Wrote ${outPath} (${W}x${H})`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Build All 37 Overlays into `assets/sprites/<pack>/nb3_sources/<id>.png`
// ─────────────────────────────────────────────────────────────────────────────

function buildAll() {
  const baselines = ensureBaselinePacks();
  const builtById = new Map();

  for (const spec of BOSS_SPECS) {
    const rawPath = join(GEN_DIR, `${spec.id}.png`);
    if (!existsSync(rawPath)) {
      throw new Error(`Missing raw NB3 image ${rawPath}. Run with --generate first.`);
    }
    const origImg = getBaselineSprite(baselines, spec.pack, spec.id);
    const nb3Raw = decodeImageAny(rawPath);
    let { img, rawIoU, stats, audit } = snapBossOverlay(origImg, nb3Raw, spec);

    if (spec.c5ChassisLock) {
      const lockedImg = builtById.get('v8b_c5_core_locked');
      if (!lockedImg) throw new Error('v8b_c5_core_locked must be built before bay/exposed');
      img = lockC5TurretBarrels(img, lockedImg);
      stats = spriteStats(img);
      audit = auditAsset(img);
    }

    builtById.set(spec.id, img);
    const destPath = join(REPO_ROOT, 'assets/sprites', spec.pack, 'nb3_sources', `${spec.id}.png`);
    writePng(destPath, img);

    console.log(
      `[BUILT] ${spec.pack}/${spec.id} (${img.width}x${img.height}) | IoU=${rawIoU.toFixed(3)} cols=${audit.uniqueColors} orphans=${audit.orphans} dV=${stats.dV.toFixed(2)} darkEdge=${stats.darkEdgeFrac.toFixed(2)} litDelta=${stats.litDelta.toFixed(3)} lum=${stats.meanLum.toFixed(3)}`,
    );
  }

  renderQaBoards(baselines);
}

// ─────────────────────────────────────────────────────────────────────────────
// Offline `--check` Verifier
// ─────────────────────────────────────────────────────────────────────────────

export function checkAll() {
  const baselines = ensureBaselinePacks();
  const failures = [];

  // 1. Verify Round 1 protected files exist and match baseline git blobs
  for (const [pack, files] of Object.entries(ROUND1_PROTECTED)) {
    for (const file of files) {
      const diskPath = join(REPO_ROOT, 'assets/sprites', pack, 'nb3_sources', file);
      if (!existsSync(diskPath)) {
        failures.push(`${pack}: missing protected Round 1 file ${file}`);
        continue;
      }
      const origBuf = execFileSync('git', ['show', `${BASELINE_REF}:assets/sprites/${pack}/nb3_sources/${file}`], {
        cwd: REPO_ROOT,
        maxBuffer: 16 * 1024 * 1024,
      });
      const diskBuf = readFileSync(diskPath);
      if (!origBuf.equals(diskBuf)) {
        failures.push(`${pack}: Round 1 file ${file} was modified!`);
      }
    }
  }

  // 2. Verify every R2 overlay
  const lumById = new Map();
  for (const spec of BOSS_SPECS) {
    const p = join(REPO_ROOT, 'assets/sprites', spec.pack, 'nb3_sources', `${spec.id}.png`);
    if (!existsSync(p)) {
      failures.push(`${spec.pack}/${spec.id}: missing nb3_sources PNG`);
      continue;
    }
    const img = readPng(p);
    const orig = getBaselineSprite(baselines, spec.pack, spec.id);
    if (img.width !== orig.width || img.height !== orig.height) {
      failures.push(`${spec.pack}/${spec.id}: size mismatch ${img.width}x${img.height} vs ${orig.width}x${orig.height}`);
      continue;
    }

    let alphaDrift = 0;
    for (let i = 0; i < img.width * img.height; i++) {
      const a0 = orig.data[i * 4 + 3] >= 128;
      const a1 = img.data[i * 4 + 3] >= 128;
      if (a0 !== a1) alphaDrift++;
    }
    if (alphaDrift > 0) failures.push(`${spec.pack}/${spec.id}: alpha drift ${alphaDrift}px`);

    const audit = auditAsset(img);
    const st = spriteStats(img);
    lumById.set(spec.id, st.meanLum);

    if (audit.semiAlphaPixels > 0) failures.push(`${spec.pack}/${spec.id}: ${audit.semiAlphaPixels} semi-alpha px`);
    if (audit.forbiddenMagenta > 0) failures.push(`${spec.pack}/${spec.id}: ${audit.forbiddenMagenta} magenta px`);
    if (audit.orphans > 0) failures.push(`${spec.pack}/${spec.id}: ${audit.orphans} 4-connected orphans`);

    const maxC = spec.kind === 'hulk' ? 24 : 16;
    if (audit.uniqueColors > maxC) {
      failures.push(`${spec.pack}/${spec.id}: ${audit.uniqueColors} colors > cap ${maxC}`);
    }
    const strays = audit.colors.filter((c) => !ALLOWED_UNITS.has(c.toLowerCase()));
    if (strays.length > 0) failures.push(`${spec.pack}/${spec.id}: colors outside units.json: ${strays.join(',')}`);

    // Pack-specific art-bible rules
    if (spec.pack === 'c5-boss') {
      if ((spec.kind === 'hulk' || spec.kind === 'wreck_part') && st.olivePx > 0) {
        failures.push(`${spec.pack}/${spec.id}: ${st.olivePx} olive pixels`);
      }
      // MAPPING.md:63: c5 core light is amber rather than cyan so it never blends with pilot's aqua shots
      let cyanPx = 0;
      for (let i = 0; i < img.width * img.height; i++) {
        if (img.data[i * 4 + 3] < 128) continue;
        if (isCyanAquaRgb(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2])) cyanPx++;
      }
      if (cyanPx > 0) {
        failures.push(`${spec.pack}/${spec.id}: ${cyanPx} forbidden cyan/aqua pixels (MAPPING.md:63 requires amber core)`);
      }
    }
    if (spec.pack === 'c6-boss' && spec.kind === 'hulk') {
      const sandy = [...st.colors].filter((c) => C6_SANDY_HEX.has(c.toLowerCase()));
      if (sandy.length > 0) failures.push(`${spec.pack}/${spec.id}: sandy colors ${sandy.join(',')}`);
      if (st.dV < 0.5) failures.push(`${spec.pack}/${spec.id}: dV=${st.dV.toFixed(3)} < 0.50`);
    }
    if (spec.kind === 'hulk') {
      if (st.dV < 0.45) failures.push(`${spec.pack}/${spec.id}: dV=${st.dV.toFixed(3)} < 0.45`);
      const hullImg = readPng(join(REPO_ROOT, 'assets/sprites', spec.pack, 'nb3_sources', `${spec.hullRefId}.png`));
      const hullLum = spriteStats(hullImg).meanLum;
      if (st.meanLum >= hullLum) {
        failures.push(`${spec.pack}/${spec.id}: hulk lum ${st.meanLum.toFixed(3)} not darker than live hull ${hullLum.toFixed(3)}`);
      }
    }
    if (spec.id === 'v8b_c4_gun_car' || spec.id === 'v8b_c5_core_locked') {
      if (st.dV < 0.45) failures.push(`${spec.pack}/${spec.id}: dV=${st.dV.toFixed(3)} < 0.45`);
    }
  }

  // 3. Core progression check: core_exposed brighter than core_bay on all 4 bosses
  for (const tag of ['c3', 'c4', 'c5', 'c6']) {
    const lBay = lumById.get(`v8b_${tag}_core_bay`);
    const lExp = lumById.get(`v8b_${tag}_core_exposed`);
    if (lBay !== undefined && lExp !== undefined && lExp <= lBay) {
      failures.push(`${tag}-boss: core_exposed lum (${lExp.toFixed(3)}) must exceed core_bay (${lBay.toFixed(3)})`);
    }
  }

  // 4. Whole-pack machine color cap (<= 32) on live committed sheets
  for (const pack of PACKS) {
    const manifest = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/sprites', pack, 'manifest.json'), 'utf8'));
    const sheet = decodePng(readFileSync(join(REPO_ROOT, 'assets/sprites', pack, manifest.image)));
    const machineSprites = manifest.sprites.filter(
      (e) => !e.tags?.some((t) => t === 'fx' || t === 'hulk' || t === 'shadow'),
    );
    const cols = new Set();
    for (const e of machineSprites) {
      for (let y = 0; y < e.h; y++) {
        for (let x = 0; x < e.w; x++) {
          const o = ((e.y + y) * sheet.width + (e.x + x)) * 4;
          if (sheet.data[o + 3] < 128) continue;
          cols.add(rgbToHex(sheet.data[o], sheet.data[o + 1], sheet.data[o + 2]));
        }
      }
    }
    if (cols.size > 32) {
      failures.push(`${pack}: pack machine colors ${cols.size} > 32`);
    }
    console.log(`[CHECK] ${pack}: machineCols=${cols.size}/32`);
  }

  if (failures.length > 0) {
    throw new Error(`R2-4C Boss check FAILED (${failures.length} error(s)):\n  - ${failures.join('\n  - ')}`);
  }
  console.log(`[OK] All ${BOSS_SPECS.length} R2-4C C3–C6 boss overlays & Round 1 protections verified!`);
}

// ─────────────────────────────────────────────────────────────────────────────
// CLI Entrypoint (Guarded via fileURLToPath(import.meta.url))
// ─────────────────────────────────────────────────────────────────────────────

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  const doGenerate = args.includes('--generate');
  const doCheck = args.includes('--check');
  const force = args.includes('--force');
  const onlyIdx = args.indexOf('--only');
  const only = onlyIdx >= 0 ? args[onlyIdx + 1] : null;

  if (doGenerate) {
    await generateAll({ only, force });
  } else if (doCheck) {
    checkAll();
  } else {
    buildAll();
  }
}
