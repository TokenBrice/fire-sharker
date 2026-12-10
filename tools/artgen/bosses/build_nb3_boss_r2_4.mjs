#!/usr/bin/env node
// Fire Sharker — Round 2 Wave 4 Shard R2-4D:
// Live Nano Banana 3 (`gemini-nano-banana-3`) Builder, Verifier & QA Board Generator for:
//   - `assets/sprites/c7-boss/`  (7 R2 overlays: cores, shutters, glove wrecks)
//   - `assets/sprites/c8-boss/`  (8 R2 overlays: cores, shutters, lift wrecks, colossal split supercarrier hulk)
//   - `assets/sprites/c9-boss/`  (12 R2 overlays: cores, shutters, gun wrecks, dead fans, escort & command hovercraft hulks)
//   - `assets/sprites/c10-boss/` (9 R2 overlays: cores, shutters, bastion & quad siege turret wrecks, final citadel hulk)
//
// Preserves ALL existing Round 1 `nb3_sources/*.png` hulls & battle-damage scars untouched.
//
// Usage:
//   GEMINI_API_KEY_FILE=... node tools/artgen/bosses/build_nb3_boss_r2_4.mjs --generate [--only id1,id2] [--force]
//   node tools/artgen/bosses/build_nb3_boss_r2_4.mjs --build [--apply]
//   node tools/artgen/bosses/build_nb3_boss_r2_4.mjs --check

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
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
  NB3_RAW_ROOT,
  REPO_ROOT,
} from '../nb3.mjs';
import { applyNb3BossPack } from './apply_nb3_boss.mjs';

const BASELINE_REF = '6da8569';
const RAW_DIR = join(NB3_RAW_ROOT, 'r2-w4-bosses-4');
const ORIG_DIR = join(RAW_DIR, 'orig');
const REFS_DIR = join(RAW_DIR, 'refs');
const GEN_DIR = join(RAW_DIR, 'raw');
const QA_DIR = join(RAW_DIR, 'qa');

const UNITS = loadPaletteFile(join(REPO_ROOT, 'assets/palettes/units.json'));
const OUTLINE = UNITS.shared.outline.toLowerCase();
const ALLOWED_UNITS = new Set([OUTLINE]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) {
    for (const c of v) ALLOWED_UNITS.add(c.toLowerCase());
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Curated Units.json Palettes (Strict <=16 parts, <=24 hulks, <=32 pack machine)
// ─────────────────────────────────────────────────────────────────────────────

// C7-boss (Silver Heavy Bomber Wing — matches Round 1 silver/slate/brass/amber airframe)
const PAL_C7_GLOVE_WRECK = [
  '#0b0d1a', '#0e1016', '#11151e', '#22262e', '#3c424e', '#5a6270', '#909ca8',
  '#380e08', '#73200c', '#b84410', '#e0821c', '#f89828',
];
const PAL_C7_CORE_LOCKED = [
  '#0b0d1a', '#0e1016', '#22262e', '#252c39', '#414a5a', '#677284', '#a2adbb', '#c8d0d6', '#f4f6f0',
  '#5c431e', '#946d2e', '#c99c46', '#f2d482', '#e0821c',
];
const PAL_C7_CORE_BAY = [
  '#0b0d1a', '#0e1016', '#11151e', '#22262e', '#252c39', '#414a5a', '#677284', '#a2adbb', '#c8d0d6',
  '#380e08', '#73200c', '#b84410', '#946d2e', '#c99c46',
];
const PAL_C7_CORE_EXPOSED = [
  '#0b0d1a', '#0e1016', '#252c39', '#414a5a', '#677284', '#a2adbb', '#c8d0d6',
  '#946d2e', '#c99c46', '#380e08', '#73200c', '#b84410', '#e0821c', '#f89828', '#fff0a8', '#f4f6f0',
];
const PAL_C7_SHUTTER = [
  '#0b0d1a', '#0e1016', '#252c39', '#414a5a', '#677284', '#909ca8', '#c8d0d6', '#f4f6f0',
  '#946d2e', '#c99c46', '#f2d482',
];

// C8-boss (Reef Supercarrier — non-hulk sprites stay strictly inside existing 30 machine cols + #380e08 = 31 <= 32!)
const PAL_C8_LIFT_WRECK = [
  '#0b0d1a', '#0e1016', '#11151e', '#22262e', '#252c39', '#3c424e', '#5a6270', '#737a80', '#a7aaa6',
  '#380e08', '#73200c', '#b84410', '#e0821c', '#f0c020',
];
const PAL_C8_CORE_LOCKED = [
  '#0b0d1a', '#0e1016', '#22262c', '#22262e', '#3c424e', '#464c54', '#5a6270', '#737a80', '#a7aaa6', '#d8d6cc',
  '#e0821c', '#f0c020',
];
const PAL_C8_CORE_BAY = [
  '#0b0d1a', '#0e1016', '#11151e', '#22262e', '#252c39', '#3c424e', '#5a6270', '#737a80', '#a4b8ce',
  '#380e08', '#73200c', '#b84410', '#e0821c', '#f0c020',
];
const PAL_C8_CORE_EXPOSED = [
  '#0b0d1a', '#0e1016', '#22262e', '#3c424e', '#5a6270', '#a2adbb',
  '#380e08', '#73200c', '#b84410', '#d85a3c', '#e0821c', '#f0c020', '#fff0a8', '#fafaf4', '#eaf2fa',
];
const PAL_C8_SHUTTER = [
  '#0b0d1a', '#0e1016', '#22262e', '#3c424e', '#464c54', '#677284', '#737a80', '#a7aaa6', '#d8d6cc',
  '#e0821c', '#f0c020',
];
// Hulk exempt from 32-col machine cap; strictly <=24 cols
const PAL_C8_WRECK = [
  '#0b0d1a', '#0e1016', '#11151e', '#22262c', '#22262e', '#252c39', '#3c424e', '#464c54', '#5a6270', '#737a80', '#a7aaa6', '#d8d6cc',
  '#141b26', '#303d52', '#62758e', '#a4b8ce',
  '#2e0c0e', '#6e1a1a', '#b84410', '#e0821c',
  '#0e2438', '#1a4a64', '#2c7c96', '#58b4c4',
];

// C9-boss (Glacier Hovercraft Trio — dark naval/frost steel + red/amber/emerald livery + amber reactor)
const PAL_C9_GUN_WRECK = [
  '#0b0d1a', '#0e1016', '#141b26', '#22262e', '#303d52', '#3c424e', '#5a6270', '#a4b8ce',
  '#380e08', '#73200c', '#b84410', '#e0821c', '#f0c020',
];
const PAL_C9_CORE_LOCKED = [
  '#0b0d1a', '#0e1016', '#141b26', '#141c2c', '#26344c', '#303d52', '#3e5270', '#607a98', '#9ab4cc', '#a4b8ce', '#eaf2fa',
  '#b84410', '#e0821c',
];
const PAL_C9_CORE_BAY = [
  '#0b0d1a', '#0e1016', '#141b26', '#141c2c', '#22262e', '#26344c', '#3e5270', '#607a98', '#9ab4cc', '#eaf2fa',
  '#380e08', '#73200c', '#b84410', '#e0821c',
];
const PAL_C9_CORE_EXPOSED = [
  '#0b0d1a', '#0e1016', '#141c2c', '#26344c', '#3e5270', '#607a98', '#9ab4cc',
  '#380e08', '#73200c', '#b84410', '#e0821c', '#f0c020', '#fff0a0', '#fff0a8', '#eaf2fa',
];
const PAL_C9_SHUTTER = [
  '#0b0d1a', '#0e1016', '#141c2c', '#26344c', '#3e5270', '#607a98', '#9ab4cc', '#eaf2fa',
  '#3a0a12', '#7a1420', '#b8202a', '#e2483a', '#ff8a5a',
];
const PAL_C9_FAN_DEAD = [
  '#0b0d1a', '#0e1016', '#141b26', '#22262e', '#303d52', '#3c424e', '#5a6270', '#62758e', '#a4b8ce', '#eaf2fa',
  '#73200c', '#b84410', '#e0821c',
];
const PAL_C9_WRECK = [
  '#0b0d1a', '#0e1016', '#141b26', '#141c2c', '#22262e', '#26344c', '#303d52', '#3c424e', '#3e5270', '#5a6270', '#607a98', '#9ab4cc', '#a4b8ce', '#eaf2fa',
  '#3a0a12', '#7a1420', '#b8202a', '#e2483a',
  '#380e08', '#73200c', '#b84410', '#e0821c', '#f0c020',
];
const PAL_C9_EWRECK_A = [
  '#0b0d1a', '#0e1016', '#141b26', '#141c2c', '#22262e', '#26344c', '#303d52', '#3c424e', '#3e5270', '#5a6270', '#607a98', '#9ab4cc', '#a4b8ce',
  '#2e1a0c', '#623c16', '#a46e22', '#e0ab3c', '#fce28c',
  '#380e08', '#73200c', '#b84410', '#e0821c',
];
const PAL_C9_EWRECK_G = [
  '#0b0d1a', '#0e1016', '#141b26', '#141c2c', '#22262e', '#26344c', '#303d52', '#3c424e', '#3e5270', '#5a6270', '#607a98', '#9ab4cc', '#a4b8ce',
  '#0c2a20', '#185838', '#28904c', '#50c862', '#a8f494',
  '#380e08', '#73200c', '#b84410', '#e0821c',
];

// C10-boss (Final Boss Citadel Mega Fortress — 25 existing machine cols + #22262e, #f89828, #fafaf4 = 28 <= 32!)
const PAL_C10_GUN_WRECK = [
  '#0b0d1a', '#0a0d14', '#181d28', '#22262e', '#2b3242', '#3c424e', '#525d70', '#b4bfce',
  '#24100e', '#4a2219', '#763826', '#73200c', '#b84410', '#e0821c',
];
const PAL_C10_MAIN_WRECK = [
  '#0b0d1a', '#0a0d14', '#181d28', '#22262e', '#2b3242', '#3c424e', '#525d70', '#b4bfce',
  '#24100e', '#4a2219', '#5c431e', '#946d2e', '#73200c', '#b84410', '#e0821c',
];
const PAL_C10_CORE_LOCKED = [
  '#0b0d1a', '#0a0d14', '#181d28', '#2b3242', '#3c424e', '#525d70', '#b4bfce',
  '#2b2012', '#5c431e', '#946d2e', '#c99c46', '#f2d482', '#73200c', '#b84410', '#e0821c',
];
const PAL_C10_CORE_BAY = [
  '#0b0d1a', '#0a0d14', '#181d28', '#2b3242', '#3c424e', '#525d70', '#b4bfce',
  '#2b2012', '#5c431e', '#946d2e', '#c99c46', '#f2d482', '#380e08', '#73200c', '#b84410',
];
const PAL_C10_CORE_EXPOSED = [
  '#0b0d1a', '#181d28', '#2b3242', '#525d70',
  '#2b2012', '#5c431e', '#946d2e', '#c99c46', '#f2d482',
  '#380e08', '#73200c', '#b84410', '#e0821c', '#f89828', '#fff0a8', '#fafaf4',
];
const PAL_C10_SHUTTER = [
  '#0b0d1a', '#0a0d14', '#181d28', '#2b3242', '#3c424e', '#525d70', '#b4bfce',
  '#2b2012', '#5c431e', '#946d2e', '#c99c46', '#f2d482', '#fff0a0',
];
const PAL_C10_WRECK = [
  '#0b0d1a', '#0a0d14', '#181d28', '#22262e', '#2b3242', '#3c424e', '#525d70', '#b4bfce',
  '#24100e', '#4a2219', '#763826', '#a0553a', '#cc8660',
  '#2b2012', '#5c431e', '#946d2e', '#c99c46',
  '#380e08', '#73200c', '#b84410', '#e0821c', '#f89828', '#fff0a8',
];

// ─────────────────────────────────────────────────────────────────────────────
// 36 Target Specs (Phase 1 independent heroes -> Phase 2 coherent companions)
// ─────────────────────────────────────────────────────────────────────────────

export const SPECS = [
  // ═══════════════════════════════════════════════════════════════════════════
  // C7-BOSS: Silver Heavy Bomber Wing (7 sprites)
  // ═══════════════════════════════════════════════════════════════════════════
  {
    pack: 'c7-boss',
    id: 'v8b_c7_glove_wreck_0',
    kind: 'wreck_part',
    refScale: 8,
    maxColors: 16,
    palette: PAL_C7_GLOVE_WRECK,
    accentHex: ['#e0821c', '#f89828', '#b84410'],
    nwFallback: '#5a6270',
    darken: 0.86,
    promptCore:
      'top-down blown-out bomber wing-turret blister crater ruin, variant A. Jagged torn dark gunmetal armor rim with scorched curled alloy shards surrounding a blackened blast pit with glowing orange-amber embers at the core',
  },
  {
    pack: 'c7-boss',
    id: 'v8b_c7_glove_wreck_1',
    kind: 'wreck_part',
    refScale: 8,
    companionOf: 'v8b_c7_glove_wreck_0',
    maxColors: 16,
    palette: PAL_C7_GLOVE_WRECK,
    accentHex: ['#e0821c', '#f89828', '#b84410'],
    nwFallback: '#5a6270',
    darken: 0.86,
    promptCore:
      'top-down blown-out bomber wing-turret blister crater ruin, variant B matching Image 2 metallic soot & ember craft but with asymmetric torn plating and distinct jagged steel ribs around the smoldering amber crater',
  },
  {
    pack: 'c7-boss',
    id: 'v8b_c7_core_locked',
    kind: 'core_locked',
    refScale: 6,
    maxColors: 16,
    palette: PAL_C7_CORE_LOCKED,
    accentHex: ['#c99c46', '#f2d482', '#e0821c'],
    nwFallback: '#a2adbb',
    preserveRimPx: 1,
    promptCore:
      'top-down sealed rectangular heavy bomber fuselage core armor hatch (LOCKED state). Heavy riveted brushed silver-slate steel blast doors clamped tight with horizontal armor ribs, four bolted brass-gold corner latches, and a narrow dark vertical center seam showing only a tiny hint of locked amber latch bolt',
  },
  {
    pack: 'c7-boss',
    id: 'v8b_c7_core_bay',
    kind: 'core_bay',
    refScale: 6,
    companionOf: 'v8b_c7_core_locked',
    maxColors: 16,
    palette: PAL_C7_CORE_BAY,
    accentHex: ['#c99c46', '#b84410', '#73200c'],
    nwFallback: '#a2adbb',
    preserveRimPx: 1,
    darken: 0.86,
    promptCore:
      'top-down OPEN recessed mechanical bomber core socket (BAY state, before ignition), preserving Image 2 exact outer riveted silver-slate frame and brass corner latches. Inside the frame is a DEEP DARK recessed gunmetal mechanical bay with ribbed cooling conduits, steel clamps, and a dormant dark-bronze unlit reactor cradle with only faint dark-red warning glow',
  },
  {
    pack: 'c7-boss',
    id: 'v8b_c7_core_exposed',
    kind: 'core_exposed',
    refScale: 6,
    companionOf: 'v8b_c7_core_locked',
    maxColors: 16,
    palette: PAL_C7_CORE_EXPOSED,
    accentHex: ['#fff0a8', '#f89828', '#e0821c', '#f4f6f0'],
    nwFallback: '#c8d0d6',
    preserveRimPx: 1,
    promptCore:
      'top-down EXPOSED incandescent glowing heavy bomber reactor core (ACTIVE EXPOSED state), preserving Image 2 exact outer riveted silver-slate frame and brass corner latches. Inside blazes a vivid jewel-like superheated molten-amber-orange-white plasma reactor cylinder with incandescent white-gold core center, ribbed glowing coils, and hot amber light spilling onto the inner steel rails',
  },
  {
    pack: 'c7-boss',
    id: 'v8b_c7_shutter_l',
    kind: 'shutter',
    refScale: 8,
    maxColors: 16,
    palette: PAL_C7_SHUTTER,
    accentHex: ['#f2d482', '#c99c46'],
    nwFallback: '#c8d0d6',
    promptCore:
      'top-down LEFT sliding armored blast door leaf for a silver heavy bomber fuselage bay. Brushed silver-steel horizontal corrugated armor ribs with crisp rivets, bright sunlit top-left steel bevel, and a bolted brass-gold interlocking inner lip along the RIGHT vertical edge',
  },
  {
    pack: 'c7-boss',
    id: 'v8b_c7_shutter_r',
    kind: 'shutter',
    refScale: 8,
    companionOf: 'v8b_c7_shutter_l',
    maxColors: 16,
    palette: PAL_C7_SHUTTER,
    accentHex: ['#f2d482', '#c99c46'],
    nwFallback: '#c8d0d6',
    promptCore:
      'top-down RIGHT sliding armored blast door leaf matching Image 2 exact riveted silver-steel armor ribs, material shading, and NW sunlight, mirrored so the bolted brass-gold interlocking inner lip sits along the LEFT vertical edge',
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // C8-BOSS: Reef Supercarrier (8 sprites)
  // ═══════════════════════════════════════════════════════════════════════════
  {
    pack: 'c8-boss',
    id: 'v8b_c8_lift_wreck_0',
    kind: 'wreck_part',
    refScale: 6,
    maxColors: 16,
    palette: PAL_C8_LIFT_WRECK,
    accentHex: ['#f0c020', '#e0821c', '#b84410'],
    nwFallback: '#737a80',
    darken: 0.86,
    promptCore:
      'top-down blasted aircraft carrier deck elevator wreck pit, variant A. Perimeter rim has scorched diagonal black-and-yellow hazard stripes; inside is a deep soot-blackened hangar abyss with a twisted collapsed steel elevator platform, sheared hydraulic beams, and smoldering orange-amber embers',
  },
  {
    pack: 'c8-boss',
    id: 'v8b_c8_lift_wreck_1',
    kind: 'wreck_part',
    refScale: 6,
    companionOf: 'v8b_c8_lift_wreck_0',
    maxColors: 16,
    palette: PAL_C8_LIFT_WRECK,
    accentHex: ['#f0c020', '#e0821c', '#b84410'],
    nwFallback: '#737a80',
    darken: 0.86,
    promptCore:
      'top-down blasted aircraft carrier deck elevator wreck pit, variant B matching Image 2 hazard-striped rim and scorched carrier hangar craft, with shattered steel deck plates buckled at the opposite diagonal angle over a deep blackened smoldering pit with glowing embers',
  },
  {
    pack: 'c8-boss',
    id: 'v8b_c8_core_locked',
    kind: 'core_locked',
    refScale: 6,
    maxColors: 16,
    palette: PAL_C8_CORE_LOCKED,
    accentHex: ['#f0c020', '#e0821c'],
    nwFallback: '#a7aaa6',
    darken: 0.90,
    promptCore:
      'top-down SEALED square naval supercarrier reactor blast hatch (LOCKED state). Heavy twin riveted gunmetal-grey steel deck doors clamped shut down the center seam, reinforced with heavy horizontal steel ribs and crisp yellow-and-black industrial chevron warning markings painted across the closed plates',
  },
  {
    pack: 'c8-boss',
    id: 'v8b_c8_core_bay',
    kind: 'core_bay',
    refScale: 6,
    companionOf: 'v8b_c8_core_locked',
    maxColors: 16,
    palette: PAL_C8_CORE_BAY,
    accentHex: ['#f0c020', '#b84410', '#73200c'],
    nwFallback: '#737a80',
    darken: 0.84,
    promptCore:
      'top-down OPEN recessed square carrier reactor mechanical socket (BAY state, unlit/dormant), matching Image 2 carrier steel frame. Deep dark gunmetal recessed pit with symmetrical armored busbar/cooling rails on left and right sides, dark warning rim, and a recessed unlit dark iron circular containment well in the center with only faint dim crimson-ember glow',
  },
  {
    pack: 'c8-boss',
    id: 'v8b_c8_core_exposed',
    kind: 'core_exposed',
    refScale: 6,
    companionOf: 'v8b_c8_core_locked',
    maxColors: 16,
    palette: PAL_C8_CORE_EXPOSED,
    accentHex: ['#fafaf4', '#fff0a8', '#f0c020', '#e0821c'],
    nwFallback: '#a2adbb',
    promptCore:
      'top-down EXPOSED supercarrier reactor core (ACTIVE EXPOSED state), matching Image 2 square carrier armored frame. Inside the open square well blazes a HUGE, brilliant jewel-like incandescent molten-gold-amber-white plasma reactor sphere filling most of the bay, with a large blinding white-gold incandescent center, radiant yellow-orange plasma corona, and bright warm golden light flooding the flanked metallic power rails and deck collar',
  },
  {
    pack: 'c8-boss',
    id: 'v8b_c8_shutter_l',
    kind: 'shutter',
    refScale: 8,
    maxColors: 16,
    palette: PAL_C8_SHUTTER,
    accentHex: ['#f0c020', '#e0821c'],
    nwFallback: '#a7aaa6',
    promptCore:
      'top-down LEFT sliding steel carrier reactor blast door leaf. Heavy riveted naval grey steel plate with panel seams, bright sunlit NW bevel, and crisp diagonal yellow-and-black industrial hazard stripe band running vertically down the RIGHT meeting edge',
  },
  {
    pack: 'c8-boss',
    id: 'v8b_c8_shutter_r',
    kind: 'shutter',
    refScale: 8,
    companionOf: 'v8b_c8_shutter_l',
    maxColors: 16,
    palette: PAL_C8_SHUTTER,
    accentHex: ['#f0c020', '#e0821c'],
    nwFallback: '#a7aaa6',
    promptCore:
      'top-down RIGHT sliding steel carrier reactor blast door leaf matching Image 2 exact riveted naval steel plates and NW sunlight, mirrored so the diagonal yellow-and-black industrial hazard stripe band runs vertically down the LEFT meeting edge',
  },
  {
    pack: 'c8-boss',
    id: 'v8b_c8_wreck',
    kind: 'hulk',
    refScale: 3,
    liveHullRef: 'assets/sprites/c8-boss/nb3_sources/v8b_c8_hull.png',
    maxColors: 24,
    palette: PAL_C8_WRECK,
    accentHex: ['#e0821c', '#b84410', '#58b4c4', '#2c7c96'],
    nwFallback: '#737a80',
    darken: 0.78,
    aspectRatio: '3:4',
    promptCore:
      'colossal ruined top-down naval supercarrier hulk BROKEN IN HALF (matching Image 1 exact split silhouette and broken bow/stern halves, derived from Image 2 live supercarrier architecture). ' +
      'Dramatically charred, blackened, soot-stained flight deck with gaping blasted bomb craters, buckled torn steel girders, shattered port-side island command tower reduced to a smoking blackened shell, ' +
      'faint glowing dying orange embers deep inside the ruined craters and torn bulkhead ribs, and choppy dark teal-blue ocean water pouring through the jagged snapped midship breach. ' +
      'MUST be visibly darker, charred, and lower-contrast than the intact live carrier in Image 2 while preserving crisp NW top-left sunlight on jagged broken steel edges',
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // C9-BOSS: Glacier Hovercraft Trio (12 sprites)
  // ═══════════════════════════════════════════════════════════════════════════
  {
    pack: 'c9-boss',
    id: 'v8b_c9_gun_wreck_0',
    kind: 'wreck_part',
    refScale: 8,
    maxColors: 16,
    palette: PAL_C9_GUN_WRECK,
    accentHex: ['#e0821c', '#b84410', '#f0c020'],
    nwFallback: '#5a6270',
    darken: 0.85,
    promptCore:
      'top-down blasted circular hovercraft deck-gun turret wreck, variant A. Shattered dark frost-steel armored turret ring with a bent broken gun barrel stub jutting lower-left and a charred blackened breach crater glowing with dying orange embers inside',
  },
  {
    pack: 'c9-boss',
    id: 'v8b_c9_gun_wreck_1',
    kind: 'wreck_part',
    refScale: 8,
    companionOf: 'v8b_c9_gun_wreck_0',
    maxColors: 16,
    palette: PAL_C9_GUN_WRECK,
    accentHex: ['#e0821c', '#b84410', '#f0c020'],
    nwFallback: '#5a6270',
    darken: 0.85,
    promptCore:
      'top-down blasted circular hovercraft deck-gun turret wreck, variant B matching Image 2 scorched frost-steel & glowing ember craft, with a broken stub barrel jutting lower-right and jagged torn steel around the smoldering pit',
  },
  {
    pack: 'c9-boss',
    id: 'v8b_c9_core_locked',
    kind: 'core_locked',
    refScale: 6,
    maxColors: 16,
    palette: PAL_C9_CORE_LOCKED,
    accentHex: ['#eaf2fa', '#e0821c'],
    nwFallback: '#9ab4cc',
    promptCore:
      'top-down SEALED circular arctic hovercraft reactor iris hatch (LOCKED state). Heavy interlocked segmented frost-steel and dark navy-steel armored radial iris blades clamped shut inside a bolted circular steel collar, with crisp metallic bevels and only tiny locked seam slits',
  },
  {
    pack: 'c9-boss',
    id: 'v8b_c9_core_bay',
    kind: 'core_bay',
    refScale: 6,
    companionOf: 'v8b_c9_core_locked',
    maxColors: 16,
    palette: PAL_C9_CORE_BAY,
    accentHex: ['#b84410', '#73200c'],
    nwFallback: '#607a98',
    darken: 0.82,
    promptCore:
      'top-down OPEN circular recessed hovercraft reactor socket (BAY state, unlit/dormant), preserving Image 2 exact outer bolted frost-steel ring. The radial iris blades are retracted wide open revealing a deep dark mechanical steel pit with dark turbine vanes and a dormant darkened inner socket ring with faint dark-amber warning rim',
  },
  {
    pack: 'c9-boss',
    id: 'v8b_c9_core_exposed',
    kind: 'core_exposed',
    refScale: 6,
    companionOf: 'v8b_c9_core_locked',
    maxColors: 16,
    palette: PAL_C9_CORE_EXPOSED,
    accentHex: ['#fff0a8', '#fff0a0', '#f0c020', '#e0821c', '#eaf2fa'],
    nwFallback: '#9ab4cc',
    promptCore:
      'top-down EXPOSED incandescent circular hovercraft reactor core (ACTIVE EXPOSED state), preserving Image 2 exact outer bolted frost-steel ring. Inside the retracted iris blazes a vivid jewel-like radiant amber-orange-white plasma reactor orb with blinding white-gold center and bright fiery radial energy flares reflecting off the steel iris jaws',
  },
  {
    pack: 'c9-boss',
    id: 'v8b_c9_shutter_l',
    kind: 'shutter',
    refScale: 8,
    maxColors: 16,
    palette: PAL_C9_SHUTTER,
    accentHex: ['#e2483a', '#ff8a5a', '#b8202a'],
    nwFallback: '#9ab4cc',
    promptCore:
      'top-down LEFT sliding arctic hovercraft armored blast door leaf. Heavy riveted frost-steel & slate-blue plate with recessed armored bolt channels and a bold crimson-red interlocking warning trim strip along the RIGHT meeting edge',
  },
  {
    pack: 'c9-boss',
    id: 'v8b_c9_shutter_r',
    kind: 'shutter',
    refScale: 8,
    companionOf: 'v8b_c9_shutter_l',
    maxColors: 16,
    palette: PAL_C9_SHUTTER,
    accentHex: ['#e2483a', '#ff8a5a', '#b8202a'],
    nwFallback: '#9ab4cc',
    promptCore:
      'top-down RIGHT sliding arctic hovercraft armored blast door leaf matching Image 2 exact riveted frost-steel plate and NW sunlight, mirrored so the bold crimson-red interlocking warning trim strip runs along the LEFT meeting edge',
  },
  {
    pack: 'c9-boss',
    id: 'v8b_c9_fan_dead',
    kind: 'wreck_part',
    refScale: 6,
    maxColors: 16,
    palette: PAL_C9_FAN_DEAD,
    accentHex: ['#e0821c', '#b84410', '#a4b8ce'],
    nwFallback: '#62758e',
    darken: 0.85,
    promptCore:
      'top-down shattered dead command hovercraft lift-fan shroud. Circular dented frost-steel turbine cowling rimmed with soot, housing jammed bent broken dark-steel propeller blades inside a charred blackened duct with faint glowing ember sparks in the jammed central hub',
  },
  {
    pack: 'c9-boss',
    id: 'v8b_c9_efan_dead',
    kind: 'wreck_part',
    refScale: 8,
    companionOf: 'v8b_c9_fan_dead',
    maxColors: 16,
    palette: PAL_C9_FAN_DEAD,
    accentHex: ['#e0821c', '#b84410', '#a4b8ce'],
    nwFallback: '#62758e',
    darken: 0.85,
    promptCore:
      'top-down smaller shattered dead escort hovercraft lift-fan shroud matching Image 2 dented frost-steel cowling and soot-blackened jammed broken blades craft, scaled cleanly to Image 1 compact circular fan ring',
  },
  {
    pack: 'c9-boss',
    id: 'v8b_c9_wreck',
    kind: 'hulk',
    refScale: 4,
    liveHullRef: 'assets/sprites/c9-boss/nb3_sources/v8b_c9_hull.png',
    maxColors: 24,
    palette: PAL_C9_WRECK,
    accentHex: ['#e0821c', '#b84410', '#b8202a', '#e2483a'],
    nwFallback: '#607a98',
    darken: 0.78,
    aspectRatio: '3:4',
    promptCore:
      'top-down blasted, charred, ruined arctic command hovercraft hulk (matching Image 1 exact silhouette including torn rubber skirt and knocked-loose lower-left fan duct, derived from Image 2 live command hovercraft). ' +
      'Deflated ripped black rubber air-cushion skirt, crumpled soot-blackened frost-steel armor plates, scorched crimson-red livery remnants, gaping blasted central reactor crater with twisted skeletal steel ribs, wrecked twin rear lift ducts, and faint dying orange ember crevices. ' +
      'Visibly darker and more scorched than Image 2 live hull, crisp NW highlight on jagged broken metal',
  },
  {
    pack: 'c9-boss',
    id: 'v8b_c9_ewreck_a',
    kind: 'hulk',
    refScale: 4,
    liveHullRef: 'assets/sprites/c9-boss/nb3_sources/v8b_c9_escort_a.png',
    maxColors: 24,
    palette: PAL_C9_EWRECK_A,
    accentHex: ['#e0ab3c', '#a46e22', '#e0821c', '#b84410'],
    nwFallback: '#607a98',
    darken: 0.78,
    promptCore:
      'top-down crashed, charred, diagonally-tilted escort hovercraft hulk (AMBER unit, matching Image 1 exact diagonal ~35-degree wrecked silhouette and Image 2 amber-striped arctic hovercraft materials). ' +
      'Torn deflated black rubber hover skirt, blackened cratered dark-steel hull plates, scorched amber-gold livery stripes remaining identifiable on the ruined armor, blown-out turret mount, twisted rear fans, and faint glowing orange embers inside blast breaches. ' +
      'Visibly darker & heavily charred compared to live hull in Image 2',
  },
  {
    pack: 'c9-boss',
    id: 'v8b_c9_ewreck_g',
    kind: 'hulk',
    refScale: 4,
    liveHullRef: 'assets/sprites/c9-boss/nb3_sources/v8b_c9_escort_g.png',
    maxColors: 24,
    palette: PAL_C9_EWRECK_G,
    accentHex: ['#50c862', '#28904c', '#e0821c', '#b84410'],
    nwFallback: '#607a98',
    darken: 0.78,
    promptCore:
      'top-down crashed, charred, diagonally-tilted escort hovercraft hulk (EMERALD unit, matching Image 1 exact diagonal wrecked silhouette and Image 2 emerald-striped arctic hovercraft materials). ' +
      'Torn deflated black rubber hover skirt, blackened cratered dark-steel hull plates, scorched emerald-green livery stripes remaining identifiable on the ruined armor, blown-out turret mount, twisted rear fans, and faint glowing orange embers inside blast breaches. ' +
      'Visibly darker & heavily charred compared to live hull in Image 2',
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // C10-BOSS: Final Boss Citadel Mega Fortress (9 sprites)
  // ═══════════════════════════════════════════════════════════════════════════
  {
    pack: 'c10-boss',
    id: 'v8b_c10_gun_wreck_0',
    kind: 'wreck_part',
    refScale: 6,
    maxColors: 16,
    palette: PAL_C10_GUN_WRECK,
    accentHex: ['#e0821c', '#b84410', '#763826'],
    nwFallback: '#525d70',
    darken: 0.85,
    promptCore:
      'top-down blasted octagonal fortress bastion turret ruin, variant A. Shattered dark charcoal citadel-iron turret casing with torn jagged steel plates, bent sheared twin gun barrel stubs protruding downward, cracked masonry rubble, and faint glowing furnace embers inside the blackened blast pit',
  },
  {
    pack: 'c10-boss',
    id: 'v8b_c10_gun_wreck_1',
    kind: 'wreck_part',
    refScale: 6,
    companionOf: 'v8b_c10_gun_wreck_0',
    maxColors: 16,
    palette: PAL_C10_GUN_WRECK,
    accentHex: ['#e0821c', '#b84410', '#763826'],
    nwFallback: '#525d70',
    darken: 0.85,
    promptCore:
      'top-down blasted octagonal fortress bastion turret ruin, variant B matching Image 2 dark citadel-iron and terracotta rubble craft, with torn jagged iron casing, broken red-brick masonry chunks, bent gun barrel stub, and smoldering furnace embers in the crater',
  },
  {
    pack: 'c10-boss',
    id: 'v8b_c10_main_wreck',
    kind: 'wreck_part',
    refScale: 5,
    maxColors: 16,
    palette: PAL_C10_MAIN_WRECK,
    accentHex: ['#e0821c', '#b84410', '#946d2e'],
    nwFallback: '#525d70',
    darken: 0.84,
    promptCore:
      'top-down blasted colossal quad-cannon citadel siege turret ruin (matching Image 1 exact silhouette with single remaining crooked barrel extending lower-left). ' +
      'Cracked massive charcoal-iron armored cupola with blown-out right flank exposing blackened gears, sheared bronze breech rings, scorched crater vents with glowing dying amber embers, and one twisted split heavy siege gun barrel jutting lower-left',
  },
  {
    pack: 'c10-boss',
    id: 'v8b_c10_core_locked',
    kind: 'core_locked',
    refScale: 6,
    maxColors: 16,
    palette: PAL_C10_CORE_LOCKED,
    accentHex: ['#f2d482', '#c99c46', '#e0821c'],
    nwFallback: '#c99c46',
    promptCore:
      'top-down monumental circular final-boss citadel reactor vault (LOCKED state). Heavy ornate riveted brass-gold circular containment collar framing interlocking dark charcoal-iron spiral blast iris shutters bolted tight, with only a tiny central locked pressure key glinting dim amber',
  },
  {
    pack: 'c10-boss',
    id: 'v8b_c10_core_bay',
    kind: 'core_bay',
    refScale: 6,
    companionOf: 'v8b_c10_core_locked',
    maxColors: 16,
    palette: PAL_C10_CORE_BAY,
    accentHex: ['#c99c46', '#f2d482', '#b84410', '#73200c'],
    nwFallback: '#c99c46',
    darken: 0.84,
    promptCore:
      'top-down monumental circular final-boss citadel reactor pit (BAY state, unlit/dormant), preserving Image 2 exact ornate riveted brass-gold outer containment collar. The heavy iron iris plates have retracted into the collar revealing a DEEP DARK recessed circular furnace shaft with armored iron ribs and a dim smoldering dark-red/bronze reactor housing at the bottom',
  },
  {
    pack: 'c10-boss',
    id: 'v8b_c10_core_exposed',
    kind: 'core_exposed',
    refScale: 6,
    companionOf: 'v8b_c10_core_locked',
    maxColors: 16,
    palette: PAL_C10_CORE_EXPOSED,
    accentHex: ['#fafaf4', '#fff0a8', '#f89828', '#e0821c', '#f2d482'],
    nwFallback: '#f2d482',
    promptCore:
      'top-down MONUMENTAL FINAL-BOSS citadel reactor core (ACTIVE EXPOSED state), preserving Image 2 exact ornate riveted brass-gold outer containment collar. Inside blazes an unmistakable jewel-like incandescent golden-amber-white plasma furnace sphere with blinding white-gold center, churning molten-gold energy arcs, and radiant amber fire illuminating the brass containment teeth',
  },
  {
    pack: 'c10-boss',
    id: 'v8b_c10_shutter_l',
    kind: 'shutter',
    refScale: 8,
    maxColors: 16,
    palette: PAL_C10_SHUTTER,
    accentHex: ['#f2d482', '#c99c46', '#fff0a0'],
    nwFallback: '#b4bfce',
    promptCore:
      'top-down LEFT sliding heavy citadel fortress blast door leaf. Massive riveted charcoal-iron horizontal armored ribs with crisp sunlit NW steel highlights and an ornate bolted brass-gold interlocking vertical trim bar along the RIGHT meeting edge',
  },
  {
    pack: 'c10-boss',
    id: 'v8b_c10_shutter_r',
    kind: 'shutter',
    refScale: 8,
    companionOf: 'v8b_c10_shutter_l',
    maxColors: 16,
    palette: PAL_C10_SHUTTER,
    accentHex: ['#f2d482', '#c99c46', '#fff0a0'],
    nwFallback: '#b4bfce',
    promptCore:
      'top-down RIGHT sliding heavy citadel fortress blast door leaf matching Image 2 exact riveted charcoal-iron ribs and NW sunlight, mirrored so the ornate bolted brass-gold interlocking vertical trim bar runs along the LEFT meeting edge',
  },
  {
    pack: 'c10-boss',
    id: 'v8b_c10_wreck',
    kind: 'hulk',
    refScale: 3,
    liveHullRef: 'assets/sprites/c10-boss/nb3_sources/v8b_c10_hull.png',
    maxColors: 24,
    palette: PAL_C10_WRECK,
    accentHex: ['#fff0a8', '#f89828', '#e0821c', '#b84410', '#c99c46'],
    nwFallback: '#525d70',
    darken: 0.86,
    aspectRatio: '3:4',
    promptCore:
      'colossal ruined top-down FINAL-BOSS citadel mega fortress hulk (matching Image 1 exact silhouette and collapsed craters, derived from Image 2 live terracotta-brick and charcoal-iron fortress citadel). ' +
      'Shattered soot-blackened red-brick battlements and collapsed bastion towers, blasted open central keep reduced to twisted charcoal-iron girders and rubble, ' +
      'cracked molten orange-amber lava/furnace fissures splitting the blackened courtyard floor, four gutted corner turret pits ringed with scorched masonry, and smoldering dying embers deep in the ruins. ' +
      'MUST be richly charred and visibly darker than the intact citadel in Image 2, while preserving crisp NW top-left sunlight along jagged broken parapets and bastion walls',
  },
];

// Validate all palette entries against assets/palettes/units.json at load time
for (const spec of SPECS) {
  for (const hx of spec.palette) {
    if (!ALLOWED_UNITS.has(hx.toLowerCase())) {
      throw new Error(`Invalid units.json hex ${hx} in spec ${spec.id}`);
    }
  }
  if (spec.palette.length > spec.maxColors) {
    throw new Error(`Palette length ${spec.palette.length} exceeds maxColors ${spec.maxColors} for ${spec.id}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers: Color / Stats / CVD Audit / Baseline Extraction
// ─────────────────────────────────────────────────────────────────────────────

function hsv(r, g, b) {
  const rf = r / 255, gf = g / 255, bf = b / 255;
  const max = Math.max(rf, gf, bf), min = Math.min(rf, gf, bf);
  const d = max - min;
  const s = max === 0 ? 0 : d / max;
  let h = 0;
  if (d > 0) {
    if (max === rf) h = ((gf - bf) / d + (gf < bf ? 6 : 0)) * 60;
    else if (max === gf) h = ((bf - rf) / d + 2) * 60;
    else h = ((rf - gf) / d + 4) * 60;
  }
  return [h, s, max];
}

function spriteStats(img) {
  const { width: w, height: h, data } = img;
  const px = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return [0, 0, 0, 0];
    const i = (y * w + x) * 4;
    return [data[i], data[i + 1], data[i + 2], data[i + 3]];
  };
  const colours = new Set();
  let opaqueN = 0, lumSum = 0, vMin = 1, vMax = 0;
  let edge = 0, darkEdge = 0, litN = 0, litV = 0, shN = 0, shV = 0;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = px(x, y);
      if (a === 0) continue;
      opaqueN++;
      lumSum += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      const hx = rgbToHex(r, g, b);
      colours.add(hx);
      const v = Math.max(r, g, b) / 255;
      if (hx !== OUTLINE) { vMin = Math.min(vMin, v); vMax = Math.max(vMax, v); }
      const open = (dx, dy) => px(x + dx, y + dy)[3] === 0;
      const lit = open(-1, 0) || open(0, -1);
      const sh = open(1, 0) || open(0, 1);
      if (lit || sh) { edge++; if (v < 0.3) darkEdge++; }
      if (lit && !sh) { litN++; litV += v; }
      if (sh && !lit) { shN++; shV += v; }
    }
  }
  return {
    colours,
    opaqueN,
    meanLum: opaqueN ? lumSum / opaqueN : 0,
    vMin,
    vMax,
    vSpan: vMax - vMin,
    darkEdgeFrac: edge ? darkEdge / edge : 0,
    litDelta: (litN ? litV / litN : 0) - (shN ? shV / shN : 0),
    orphans4: countOrphanPixels(img),
    bboxRect: { x0, y0, x1, y1, bw: x1 - x0 + 1, bh: y1 - y0 + 1 },
  };
}

/** Load pristine pre-R2 baseline pack from git ref so `--build` is 100% idempotent. */
function loadBaselinePack(packName) {
  mkdirSync(ORIG_DIR, { recursive: true });
  const origPngPath = join(ORIG_DIR, `${packName}.sheet.png`);
  const origManPath = join(ORIG_DIR, `${packName}.manifest.json`);
  if (!existsSync(origPngPath) || !existsSync(origManPath)) {
    const pngBuf = execFileSync('git', ['show', `${BASELINE_REF}:assets/sprites/${packName}/sheet.png`], {
      cwd: REPO_ROOT,
      maxBuffer: 32 * 1024 * 1024,
    });
    const manBuf = execFileSync('git', ['show', `${BASELINE_REF}:assets/sprites/${packName}/manifest.json`], {
      cwd: REPO_ROOT,
      maxBuffer: 32 * 1024 * 1024,
    });
    writeFileSync(origPngPath, pngBuf);
    writeFileSync(origManPath, manBuf);
  }
  const sheet = readPng(origPngPath);
  const manifest = JSON.parse(readFileSync(origManPath, 'utf8'));
  const byId = new Map(manifest.sprites.map((s) => [s.id, s]));
  return { sheet, manifest, byId };
}

function padCanvas(img, scale = 6, marginRatio = 0.14, aspectRatio = '1:1') {
  const up = scaleNearest(img, scale);
  let targetW, targetH;
  if (aspectRatio === '3:4') {
    const reqH = Math.ceil(up.height * (1 + marginRatio * 2));
    const reqW = Math.ceil(up.width * (1 + marginRatio * 2));
    targetH = Math.max(reqH, Math.ceil((reqW * 4) / 3));
    targetW = Math.ceil((targetH * 3) / 4);
  } else {
    const side = Math.ceil(Math.max(up.width, up.height) * (1 + marginRatio * 2));
    targetW = side;
    targetH = side;
  }
  const out = new Uint8Array(targetW * targetH * 4);
  const ox = Math.floor((targetW - up.width) / 2);
  const oy = Math.floor((targetH - up.height) / 2);
  for (let y = 0; y < up.height; y++) {
    for (let x = 0; x < up.width; x++) {
      const si = (y * up.width + x) * 4;
      if (up.data[si + 3] === 0) continue;
      const di = ((oy + y) * targetW + (ox + x)) * 4;
      out[di] = up.data[si];
      out[di + 1] = up.data[si + 1];
      out[di + 2] = up.data[si + 2];
      out[di + 3] = up.data[si + 3];
    }
  }
  return { width: targetW, height: targetH, data: out };
}

function prepareReferences() {
  mkdirSync(REFS_DIR, { recursive: true });
  const packs = {
    'c7-boss': loadBaselinePack('c7-boss'),
    'c8-boss': loadBaselinePack('c8-boss'),
    'c9-boss': loadBaselinePack('c9-boss'),
    'c10-boss': loadBaselinePack('c10-boss'),
  };
  for (const spec of SPECS) {
    const pack = packs[spec.pack];
    const entry = pack.byId.get(spec.id);
    if (!entry) throw new Error(`Missing sprite ${spec.id} in ${spec.pack}`);
    const spr = cropRect(pack.sheet, entry.x, entry.y, entry.w, entry.h);
    writePng(join(REFS_DIR, `${spec.id}_1x.png`), spr);
    writePng(join(REFS_DIR, `${spec.id}_ref.png`), padCanvas(spr, spec.refScale, 0.14, spec.aspectRatio ?? '1:1'));
    if (spec.liveHullRef) {
      const hullImg = readPng(resolve(REPO_ROOT, spec.liveHullRef));
      writePng(join(REFS_DIR, `${spec.id}_livehull_ref.png`), padCanvas(hullImg, Math.min(spec.refScale, 4), 0.12, spec.aspectRatio ?? '1:1'));
    }
  }
  return packs;
}

// ─────────────────────────────────────────────────────────────────────────────
// Phase 1 & Phase 2 Live Nano Banana 3 Generation
// ─────────────────────────────────────────────────────────────────────────────

function buildPrompt(spec) {
  const styleBlock =
    `Authentic 1990s 16-bit Japanese vertical shoot-em-up arcade pixel-art boss component sprite ` +
    `(Toaplan Fire Shark / Tatsujin / Batsugun / Raizing Battle Garegga aesthetic). ` +
    `Crisp top-left (NW 45-degree) warm directional sunlight catching upper-left armored bevels, rivets, and broken steel edges; ` +
    `deep navy-black (#0b0d1a) shadow contour along lower-right (SE) edges. ` +
    `Tactile riveted armor plates, mechanical seams, crisp pixel clusters, ZERO airbrush haze. ` +
    `CRITICAL: Match the EXACT top-down silhouette, aspect ratio, orientation, and feature layout of Image 1! ` +
    `Pure transparent background, NO cast drop shadow, NO smoke plumes extending outside Image 1 silhouette, NO magenta/pink, NO text or borders.`;

  if (spec.liveHullRef) {
    return (
      `Image 1 is the EXACT target top-down silhouette & damaged wreck layout (${spec.id}). ` +
      `Image 2 is the intact live Round 1 boss hull of this exact war machine. ` +
      `Paint Image 1 strictly locked to Image 1's exact silhouette, cracks, and orientation as the destroyed, charred, blackened ruin of Image 2: ${spec.promptCore}. ` +
      styleBlock
    );
  }
  if (spec.companionOf) {
    return (
      `Image 1 is the EXACT target top-down silhouette & layout (${spec.id}). ` +
      `Image 2 is the high-detail repainted companion sprite from the same boss assembly (${spec.companionOf}). ` +
      `Repaint Image 1 strictly locked to Image 1's exact silhouette while maintaining exact material & structural continuity with Image 2: ${spec.promptCore}. ` +
      styleBlock
    );
  }
  return (
    `Repaint Image 1 (exact top-down pixel-art boss sprite reference) into a rich, dramatic 16-bit Japanese arcade pixel-art masterpiece while preserving its EXACT silhouette, proportions, and orientation: ${spec.promptCore}. ` +
    styleBlock
  );
}

async function generateAll(onlyIds, { force = false } = {}) {
  prepareReferences();
  mkdirSync(GEN_DIR, { recursive: true });
  const targets = onlyIds.length
    ? SPECS.filter((s) => onlyIds.includes(s.id))
    : SPECS;

  const phase1 = targets.filter((s) => !s.companionOf);
  const phase2 = targets.filter((s) => Boolean(s.companionOf));

  const runOne = async (spec, refs) => {
    const outPath = join(GEN_DIR, `${spec.id}.png`);
    if (!force && existsSync(outPath)) {
      console.log(`  [SKIP] ${spec.id} (cached)`);
      return;
    }
    const prompt = buildPrompt(spec);
    let lastErr = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await callNanoBanana3Api({
          model: 'gemini-nano-banana-3',
          prompt,
          background: 'TRANSPARENT',
          aspectRatio: spec.aspectRatio ?? '1:1',
          imageSize: '1K',
          referenceImages: refs,
          timeoutMs: 120000,
        });
        if (!res.images.length) throw new Error(`No image returned for ${spec.id}`);
        writeFileSync(outPath, res.images[0].buffer);
        console.log(`  [OK] ${spec.id} (${res.images[0].buffer.length} bytes)`);
        return;
      } catch (err) {
        lastErr = err;
        console.warn(`  [RETRY ${attempt}/3] ${spec.id}: ${err.message}`);
        if (attempt < 3) await new Promise((r) => setTimeout(r, 2500 * attempt));
      }
    }
    throw lastErr;
  };

  if (phase1.length > 0) {
    console.log(`[NB3] Phase 1: Generating ${phase1.length} primary boss R2 sprite(s)...`);
    for (let i = 0; i < phase1.length; i += 6) {
      const batch = phase1.slice(i, i + 6);
      await Promise.all(
        batch.map((spec) => {
          const refs = [join(REFS_DIR, `${spec.id}_ref.png`)];
          if (spec.liveHullRef) refs.push(join(REFS_DIR, `${spec.id}_livehull_ref.png`));
          return runOne(spec, refs);
        }),
      );
    }
  }

  if (phase2.length > 0) {
    console.log(`[NB3] Phase 2: Generating ${phase2.length} companion boss R2 sprite(s)...`);
    for (let i = 0; i < phase2.length; i += 6) {
      const batch = phase2.slice(i, i + 6);
      await Promise.all(
        batch.map((spec) => {
          const compRaw = join(GEN_DIR, `${spec.companionOf}.png`);
          if (!existsSync(compRaw)) {
            throw new Error(`Missing Phase 1 companion raw for ${spec.id}: ${compRaw}`);
          }
          return runOne(spec, [join(REFS_DIR, `${spec.id}_ref.png`), compRaw]);
        }),
      );
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Deterministic 1x Snapping, Exact Silhouette Lock, Lighting & Zero-Orphan Pass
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
    if (d < bestD) { bestD = d; best = e; }
  }
  return best;
}

function eliminateOrphans4(img, maxPasses = 24) {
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
        const c = keyAt(x, y);
        if (c < 0) continue;
        let same = 0;
        const counts = new Map();
        for (const [dx, dy] of DIRS4) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nc = keyAt(nx, ny);
          if (nc < 0) continue;
          if (nc === c) same++;
          counts.set(nc, (counts.get(nc) || 0) + 1);
        }
        if (same === 0 && counts.size > 0) {
          let bestCol = c, bestN = -1;
          for (const [k, n] of counts) {
            if (n > bestN || (n === bestN && k < bestCol)) {
              bestN = n;
              bestCol = k;
            }
          }
          const o = (y * w + x) * 4;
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

function snapOverlayToBaseline(origImg, nb3Raw, spec) {
  const { width: w, height: h, data: tdata } = origImg;
  const stOrig = spriteStats(origImg);
  const { x0, y0, bw, bh } = stOrig.bboxRect;

  const cropped = cropToAlpha(nb3Raw, { alphaThreshold: 110, pad: 0 });
  const { width: sw, height: sh, data: sdata } = cropped;
  const palEntries = buildPaletteEntries(spec.palette);
  const outlineIdx = palEntries.findIndex((e) => e.hex === OUTLINE);
  const accentSet = new Set((spec.accentHex ?? []).map((hx) => hx.toLowerCase()));

  const cache = new Map();
  const lookupPalIdx = (r, g, b) => {
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let idx = cache.get(key);
    if (idx === undefined) {
      const lab = rgbToOklab(r, g, b);
      let bestI = 0, bestD = Infinity;
      for (let k = 0; k < palEntries.length; k++) {
        const e = palEntries[k];
        const dL = (lab[0] - e.lab[0]) * 1.15;
        const dA = (lab[1] - e.lab[1]) * 1.45;
        const dB = (lab[2] - e.lab[2]) * 1.45;
        const d = dL * dL + dA * dA + dB * dB;
        if (d < bestD) { bestD = d; bestI = k; }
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

  const isWreck = spec.kind === 'hulk' || spec.kind === 'wreck_part';
  const isExposed = spec.kind === 'core_exposed';
  const darken = spec.darken ?? 1.0;

  for (let by = 0; by < bh; by++) {
    const cy0 = Math.floor((by * sh) / bh);
    const cy1 = Math.max(cy0 + 1, Math.floor(((by + 1) * sh) / bh));
    const stepY = Math.max(1, Math.floor((cy1 - cy0) / 7));
    for (let bx = 0; bx < bw; bx++) {
      const cx0 = Math.floor((bx * sw) / bw);
      const cx1 = Math.max(cx0 + 1, Math.floor(((bx + 1) * sw) / bw));
      const stepX = Math.max(1, Math.floor((cx1 - cx0) / 7));

      votes.fill(0);
      let opaqueN = 0, totalN = 0;
      for (let sy = cy0; sy < cy1; sy += stepY) {
        for (let sx = cx0; sx < cx1; sx += stepX) {
          totalN++;
          const o = (sy * sw + sx) * 4;
          if (sdata[o + 3] < 110) continue;
          opaqueN++;
          let r = sdata[o], g = sdata[o + 1], b = sdata[o + 2];
          if (darken !== 1.0) {
            // Preserve hot glowing embers/accents while darkening charred steel & soot
            const chroma = Math.max(r, g, b) - Math.min(r, g, b);
            const isEmber = r > 150 && r > g * 1.15 && chroma > 55;
            const mul = isEmber ? Math.min(1.0, darken + 0.16) : darken;
            r = Math.round(r * mul);
            g = Math.round(g * mul);
            b = Math.round(b * mul);
          } else if (isExposed) {
            // Boost incandescent core brilliance slightly
            r = Math.min(255, Math.round(r * 1.06));
            g = Math.min(255, Math.round(g * 1.04));
            b = Math.min(255, Math.round(b * 1.02));
          }
          const pi = lookupPalIdx(r, g, b);
          const hx = palEntries[pi].hex;
          const wVote = pi === outlineIdx ? 0.65 : accentSet.has(hx) ? 1.35 : 1.0;
          votes[pi] += wVote;
        }
      }
      if (opaqueN === 0 || opaqueN / Math.max(1, totalN) < 0.22) continue;
      rawMask[by * bw + bx] = 1;

      let bestI = 0, bestV = -1;
      let bestBrightI = 0, bestBrightV = -1;
      for (let k = 0; k < palEntries.length; k++) {
        if (votes[k] > bestV) { bestV = votes[k]; bestI = k; }
        const [pr, pg, pb] = palEntries[k].rgb;
        if (k !== outlineIdx && hsv(pr, pg, pb)[2] >= 0.34 && votes[k] > bestBrightV) {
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

  let inter = 0, union = 0;
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      const tOn = tdata[((y0 + by) * w + (x0 + bx)) * 4 + 3] >= 128;
      const nOn = rawMask[by * bw + bx] === 1;
      if (tOn && nOn) inter++;
      if (tOn || nOn) union++;
    }
  }
  const rawIoU = union ? inter / union : 0;

  // Lock 100% strictly onto baseline binary alpha mask (0-pixel alpha drift)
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

  // Selective directional outline on outer 1px silhouette edge:
  //   - Pure SE shadow edge -> #0b0d1a
  //   - Pure NW sunlit rim -> ensure crisp sunlit bevel (litDelta > 0.05 & darkEdgeFrac in [0.3, 0.9])
  //   - If preserveRimPx === 1 (e.g. c7 rectangular core bay frame), keep baseline outer rim polarity
  const outlineRgb = hexToRgb(OUTLINE);
  const nwFallbackRgb = hexToRgb(spec.nwFallback);
  const isOpaque = (x, y) => x >= 0 && y >= 0 && x < w && y < h && out[(y * w + x) * 4 + 3] >= 128;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isOpaque(x, y)) continue;
      const lit = !isOpaque(x - 1, y) || !isOpaque(x, y - 1);
      const shadow = !isOpaque(x + 1, y) || !isOpaque(x, y + 1);
      if (!lit && !shadow) continue;
      const o = (y * w + x) * 4;
      const origV = Math.max(tdata[o], tdata[o + 1], tdata[o + 2]) / 255;
      if (shadow && !lit) {
        out[o] = outlineRgb[0];
        out[o + 1] = outlineRgb[1];
        out[o + 2] = outlineRgb[2];
      } else if (lit && !shadow) {
        const [, , v] = hsv(out[o], out[o + 1], out[o + 2]);
        const minV = isWreck ? 0.30 : 0.38;
        if (v < minV) {
          const bx = x - x0, by = y - y0;
          const scIdx = (bx >= 0 && bx < bw && by >= 0 && by < bh) ? brightRunnerUp[by * bw + bx] : -1;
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
      } else if (lit && shadow) {
        if (origV < 0.25) {
          out[o] = outlineRgb[0];
          out[o + 1] = outlineRgb[1];
          out[o + 2] = outlineRgb[2];
        } else {
          out[o] = nwFallbackRgb[0];
          out[o + 1] = nwFallbackRgb[1];
          out[o + 2] = nwFallbackRgb[2];
        }
      }
    }
  }

  let img = eliminateOrphans4({ width: w, height: h, data: out }, 24);
  const st = spriteStats(img);
  const audit = auditAsset(img);
  return { img, rawIoU: Number(rawIoU.toFixed(4)), st, audit };
}

// ─────────────────────────────────────────────────────────────────────────────
// Zoomed Before vs After QA Contact Boards (Per-Boss + Full Combined)
// ─────────────────────────────────────────────────────────────────────────────

function renderQaBoards(packs) {
  mkdirSync(QA_DIR, { recursive: true });
  const byPack = new Map();
  for (const spec of SPECS) {
    if (!byPack.has(spec.pack)) byPack.set(spec.pack, []);
    byPack.get(spec.pack).push(spec);
  }

  for (const [packName, specs] of byPack) {
    const pack = packs[packName];
    const pad = 16;
    const pairGap = 8;
    const rows = [];

    // Separate small parts (4x zoom) and large hulks (2x zoom) into clean rows
    const parts = specs.filter((s) => s.kind !== 'hulk');
    const hulks = specs.filter((s) => s.kind === 'hulk');

    const makePairTile = (spec, zoom) => {
      const e = pack.byId.get(spec.id);
      const before = scaleNearest(cropRect(pack.sheet, e.x, e.y, e.w, e.h), zoom);
      const after = scaleNearest(readPng(join(REPO_ROOT, 'assets/sprites', packName, 'nb3_sources', `${spec.id}.png`)), zoom);
      const tw = before.width * 2 + pairGap + 8;
      const th = before.height + 8;
      const buf = new Uint8Array(tw * th * 4);
      // Slate card with subtle border: left = Before (dark navy-grey), right = After (slightly warmer slate)
      for (let y = 0; y < th; y++) {
        for (let x = 0; x < tw; x++) {
          const i = (y * tw + x) * 4;
          const border = x === 0 || y === 0 || x === tw - 1 || y === th - 1;
          const divider = x >= 4 + before.width && x < 4 + before.width + pairGap;
          if (border) { buf[i] = 90; buf[i + 1] = 104; buf[i + 2] = 132; buf[i + 3] = 255; }
          else if (divider) { buf[i] = 48; buf[i + 1] = 56; buf[i + 2] = 74; buf[i + 3] = 255; }
          else { buf[i] = 26; buf[i + 1] = 30; buf[i + 2] = 44; buf[i + 3] = 255; }
        }
      }
      const blit = (src, ox, oy) => {
        for (let y = 0; y < src.height; y++) {
          for (let x = 0; x < src.width; x++) {
            const si = (y * src.width + x) * 4;
            if (src.data[si + 3] < 128) continue;
            const di = ((oy + y) * tw + (ox + x)) * 4;
            buf[di] = src.data[si];
            buf[di + 1] = src.data[si + 1];
            buf[di + 2] = src.data[si + 2];
            buf[di + 3] = 255;
          }
        }
      };
      blit(before, 4, 4);
      blit(after, 4 + before.width + pairGap, 4);
      return { width: tw, height: th, data: buf };
    };

    // Pack parts into rows of at most 3 pairs
    for (let i = 0; i < parts.length; i += 3) {
      rows.push(parts.slice(i, i + 3).map((s) => makePairTile(s, 4)));
    }
    if (hulks.length > 0) {
      rows.push(hulks.map((s) => makePairTile(s, 2)));
    }

    const totalW = Math.max(...rows.map((r) => r.reduce((acc, t) => acc + t.width + pad, pad)));
    const totalH = rows.reduce((acc, r) => acc + Math.max(...r.map((t) => t.height)) + pad, pad);
    const out = new Uint8Array(totalW * totalH * 4);
    for (let i = 0; i < totalW * totalH; i++) {
      out[i * 4] = 16; out[i * 4 + 1] = 19; out[i * 4 + 2] = 28; out[i * 4 + 3] = 255;
    }
    let cy = pad;
    for (const r of rows) {
      let cx = pad;
      const rh = Math.max(...r.map((t) => t.height));
      for (const t of r) {
        for (let y = 0; y < t.height; y++) {
          for (let x = 0; x < t.width; x++) {
            const si = (y * t.width + x) * 4;
            const di = ((cy + y) * totalW + (cx + x)) * 4;
            out[di] = t.data[si];
            out[di + 1] = t.data[si + 1];
            out[di + 2] = t.data[si + 2];
            out[di + 3] = 255;
          }
        }
        cx += t.width + pad;
      }
      cy += rh + pad;
    }
    const qaPath = join(QA_DIR, `qa_${packName}_before_after.png`);
    writePng(qaPath, { width: totalW, height: totalH, data: out });
    console.log(`[QA] Wrote ${qaPath} (${totalW}x${totalH})`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Build & Offline --check Verifier
// ─────────────────────────────────────────────────────────────────────────────

function buildAll({ apply = false } = {}) {
  const packs = prepareReferences();
  const summary = [];

  for (const spec of SPECS) {
    const rawPath = join(GEN_DIR, `${spec.id}.png`);
    if (!existsSync(rawPath)) {
      throw new Error(`Missing raw NB3 image for ${spec.id}: ${rawPath}. Run --generate first.`);
    }
    const pack = packs[spec.pack];
    const entry = pack.byId.get(spec.id);
    const orig = cropRect(pack.sheet, entry.x, entry.y, entry.w, entry.h);
    const nb3Raw = decodeImageAny(rawPath);
    const { img, rawIoU, st, audit } = snapOverlayToBaseline(orig, nb3Raw, spec);

    const outPath = join(REPO_ROOT, 'assets/sprites', spec.pack, 'nb3_sources', `${spec.id}.png`);
    writePng(outPath, img);
    summary.push({
      pack: spec.pack,
      id: spec.id,
      dims: `${img.width}x${img.height}`,
      cols: audit.uniqueColors,
      orphans: audit.orphans,
      meanLum: Number(st.meanLum.toFixed(3)),
      vSpan: Number(st.vSpan.toFixed(3)),
      darkEdge: Number(st.darkEdgeFrac.toFixed(3)),
      litDelta: Number(st.litDelta.toFixed(3)),
      rawIoU,
    });
    console.log(
      `  [BUILT] ${spec.pack}/${spec.id.padEnd(22)} ${String(img.width + 'x' + img.height).padEnd(8)} ` +
      `cols=${String(audit.uniqueColors).padEnd(2)}/${spec.maxColors} orph=${audit.orphans} ` +
      `lum=${st.meanLum.toFixed(3)} vSpan=${st.vSpan.toFixed(3)} darkEdge=${st.darkEdgeFrac.toFixed(3)} ` +
      `litD=${st.litDelta.toFixed(3)} IoU=${rawIoU.toFixed(3)}`,
    );
  }

  renderQaBoards(packs);

  if (apply) {
    for (const packName of ['c7-boss', 'c8-boss', 'c9-boss', 'c10-boss']) {
      const res = applyNb3BossPack(packName, { checkOnly: false });
      console.log(
        `[APPLIED] ${res.packName}: ${res.applied.length} overlays | machineCols=${res.machineColors} | ` +
        `image=${res.sha256} | manifest=${res.manifestSha256}`,
      );
    }
  }
  return summary;
}

function checkAll() {
  const packNames = ['c7-boss', 'c8-boss', 'c9-boss', 'c10-boss'];
  const coreLum = new Map();
  const errors = [];

  for (const spec of SPECS) {
    const filePath = join(REPO_ROOT, 'assets/sprites', spec.pack, 'nb3_sources', `${spec.id}.png`);
    if (!existsSync(filePath)) {
      errors.push(`Missing committed overlay: ${filePath}`);
      continue;
    }
    const img = readPng(filePath);
    const audit = auditAsset(img);
    const st = spriteStats(img);
    if (audit.semiAlphaPixels > 0) errors.push(`${spec.id}: ${audit.semiAlphaPixels} semi-alpha pixels`);
    if (audit.forbiddenMagenta > 0) errors.push(`${spec.id}: ${audit.forbiddenMagenta} forbidden magenta pixels`);
    if (audit.orphans > 0) errors.push(`${spec.id}: ${audit.orphans} 4-connected orphans`);
    if (audit.uniqueColors > spec.maxColors) {
      errors.push(`${spec.id}: ${audit.uniqueColors} colors > cap ${spec.maxColors}`);
    }
    const strays = audit.colors.filter((c) => !ALLOWED_UNITS.has(c.toLowerCase()));
    if (strays.length > 0) errors.push(`${spec.id}: colors outside units.json: ${strays.join(', ')}`);

    // Boss-specific art-bible checks
    if (spec.pack === 'c7-boss' && spec.id.includes('_core_')) {
      if (st.darkEdgeFrac < 0.3 || st.darkEdgeFrac > 0.9) {
        errors.push(`${spec.id}: darkEdgeFrac ${st.darkEdgeFrac.toFixed(3)} outside [0.3, 0.9]`);
      }
    }
    if (spec.pack === 'c8-boss') {
      if (spec.id === 'v8b_c8_wreck') {
        if (st.vSpan < 0.45) errors.push(`${spec.id}: vSpan ${st.vSpan.toFixed(3)} < 0.45`);
        if (st.darkEdgeFrac < 0.3) errors.push(`${spec.id}: darkEdgeFrac ${st.darkEdgeFrac.toFixed(3)} < 0.3`);
        if (st.litDelta <= 0.05) errors.push(`${spec.id}: litDelta ${st.litDelta.toFixed(3)} <= 0.05`);
      }
      if (spec.id.includes('_shutter_')) {
        if (st.darkEdgeFrac < 0.3 || st.darkEdgeFrac > 0.9) {
          errors.push(`${spec.id}: darkEdgeFrac ${st.darkEdgeFrac.toFixed(3)} outside [0.3, 0.9]`);
        }
      }
    }
    if (spec.pack === 'c9-boss' && spec.id === 'v8b_c9_wreck') {
      if (st.vSpan < 0.5) errors.push(`${spec.id}: vSpan ${st.vSpan.toFixed(3)} < 0.50`);
    }
    if (spec.pack === 'c10-boss') {
      if (spec.id === 'v8b_c10_wreck') {
        if (st.vSpan < 0.45) errors.push(`${spec.id}: vSpan ${st.vSpan.toFixed(3)} < 0.45`);
        if (st.darkEdgeFrac < 0.3) errors.push(`${spec.id}: darkEdgeFrac ${st.darkEdgeFrac.toFixed(3)} < 0.3`);
        if (st.litDelta <= 0.05) errors.push(`${spec.id}: litDelta ${st.litDelta.toFixed(3)} <= 0.05`);
      }
      if (spec.id.includes('_shutter_')) {
        if (st.darkEdgeFrac < 0.3 || st.darkEdgeFrac > 0.9) {
          errors.push(`${spec.id}: darkEdgeFrac ${st.darkEdgeFrac.toFixed(3)} outside [0.3, 0.9]`);
        }
        if (st.litDelta <= 0.05) errors.push(`${spec.id}: litDelta ${st.litDelta.toFixed(3)} <= 0.05`);
      }
      if (spec.kind === 'wreck_part') {
        if (st.darkEdgeFrac < 0.3) errors.push(`${spec.id}: darkEdgeFrac ${st.darkEdgeFrac.toFixed(3)} < 0.3`);
      }
    }

    // Track core brightness progression & hulk darkness vs live hull
    if (spec.kind.startsWith('core_')) {
      coreLum.set(`${spec.pack}:${spec.kind}`, st.meanLum);
    }
    if (spec.liveHullRef) {
      const liveSt = spriteStats(readPng(resolve(REPO_ROOT, spec.liveHullRef)));
      if (st.meanLum >= liveSt.meanLum) {
        errors.push(`${spec.id}: charred hulk meanLum ${st.meanLum.toFixed(3)} not darker than live hull ${liveSt.meanLum.toFixed(3)}`);
      }
    }
  }

  for (const packName of packNames) {
    const bay = coreLum.get(`${packName}:core_bay`);
    const exp = coreLum.get(`${packName}:core_exposed`);
    const loc = coreLum.get(`${packName}:core_locked`);
    if (bay !== undefined && exp !== undefined && exp <= bay + 0.03) {
      errors.push(`${packName}: core_exposed (${exp.toFixed(3)}) must be visibly brighter than core_bay (${bay.toFixed(3)})`);
    }
    if (loc !== undefined && exp !== undefined && exp <= loc) {
      errors.push(`${packName}: core_exposed (${exp.toFixed(3)}) must be brighter than core_locked (${loc.toFixed(3)})`);
    }
  }

  // Verify deterministic apply_nb3_boss.mjs --check on all 4 packs
  for (const packName of packNames) {
    try {
      const res = applyNb3BossPack(packName, { checkOnly: true });
      console.log(
        `[OK] ${res.packName}: ${res.applied.length} overlays | machineCols=${res.machineColors} | ` +
        `image=${res.sha256.slice(0, 12)}...`,
      );
    } catch (err) {
      errors.push(`apply_nb3_boss --check ${packName}: ${err.message}`);
    }
  }

  if (errors.length > 0) {
    console.error(`[FAIL] ${errors.length} verification error(s):`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log(`[OK] All ${SPECS.length} R2-4D C7-C10 boss overlays verified cleanly!`);
}

// ─────────────────────────────────────────────────────────────────────────────
// CLI Entrypoint (guarded by fileURLToPath)
// ─────────────────────────────────────────────────────────────────────────────

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  const doGenerate = args.includes('--generate');
  const doBuild = args.includes('--build') || (!doGenerate && !args.includes('--check'));
  const doCheck = args.includes('--check');
  const doApply = args.includes('--apply');
  const force = args.includes('--force');
  const onlyIdx = args.indexOf('--only');
  const onlyIds = onlyIdx >= 0 && args[onlyIdx + 1] ? args[onlyIdx + 1].split(',').filter(Boolean) : [];

  (async () => {
    if (doGenerate) await generateAll(onlyIds, { force });
    if (doBuild) buildAll({ apply: doApply });
    if (doCheck) checkAll();
  })().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
