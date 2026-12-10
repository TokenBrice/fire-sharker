#!/usr/bin/env node
// Fire Sharker — Round 2 Shard R2-4A: Core S1–S4 Bosses Round 2 (Cores, Shutters, Bridges, Batteries & Charred Hulks).
//
// Upgrades 40 boss component & hulk sprites across:
//   - assets/sprites/core-s1-boss/  (8 R2 sprites: 3 cores, 2 shutters, 2 turret wrecks, 1 hulk)
//   - assets/sprites/core-s2-boss/  (11 R2 sprites: 2 batteries, 1 battery wreck, 2 turret wrecks, 3 cores, 2 shutters, 1 hulk)
//   - assets/sprites/core-s3-boss/  (6 R2 sprites: 3 cores, 2 doors, 1 hulk)
//   - assets/sprites/core-s4-boss/  (15 R2 sprites: 4 bridges, 2 dead hulls, 4 cores, 2 shutters, 2 turret wrecks, 1 hulk)
//
// Strictly preserves all Round 1 NB3 `hull*` and `dmg_*` files inside `nb3_sources/`.
//
// Pipeline:
//   1. Cache pristine pre-R2 sheets/manifests from git HEAD under gitignored `agents/graphics-review/nb3-raw/r2-w4-bosses-1/orig/`
//      and upscale 1x baseline sprites (3x/4x/6x/8x padded square) into `refs/`.
//   2. `--generate`: Calls live `callNanoBanana3Api({ model: 'gemini-nano-banana-3', background: 'TRANSPARENT' })`
//      conditioned on the exact upscaled Track L sprite silhouette (+ the Round 1 NB3 live hull for material unity).
//   3. `--build` (default): Tight-bbox-registers each raw NB3 painting onto the exact baseline silhouette alpha mask,
//      applies role-tuned contrast/darkening (charred dark hulks, recessed dark core_bay, radiant core_exposed),
//      chroma-salient palette-snaps strictly onto each pack's curated existing `units.json` palette (<= 32 pack machine colors!),
//      enforces crisp directional NW > SE lighting, selective outline, value range, zero olive (S1), zero tan (S4),
//      zero 4-connected orphans, and zero forbidden magenta, writes all 40 1x PNGs into `nb3_sources/`, and renders
//      zoomed 3x/4x Before vs After QA contact boards under `agents/graphics-review/nb3-raw/r2-w4-bosses-1/`.
//   4. `--check`: Offline verification of committed `nb3_sources/` against every art-bible & Round 1 preservation gate
//      (zero network calls, never writes files).
//
// Usage:
//   GEMINI_API_KEY_FILE=... node tools/artgen/bosses/build_nb3_boss_r2_1.mjs --generate [--only <pack|id>] [--force]
//   node tools/artgen/bosses/build_nb3_boss_r2_1.mjs --build [--only <pack|id>]
//   node tools/artgen/bosses/build_nb3_boss_r2_1.mjs --check

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import {
  buildPaletteEntries,
  countOrphanPixels,
  hexToRgb,
  isForbiddenMagenta,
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
  floodKeyBackground,
  NB3_RAW_ROOT,
  REPO_ROOT,
} from '../nb3.mjs';

const RAW_DIR = join(NB3_RAW_ROOT, 'r2-w4-bosses-1');
const ORIG_DIR = join(RAW_DIR, 'orig');
const REFS_DIR = join(RAW_DIR, 'refs');
const GEN_DIR = join(RAW_DIR, 'raw');
const QA_DIR = join(RAW_DIR, 'qa');

const UNITS = loadPaletteFile(join(REPO_ROOT, 'assets/palettes/units.json'));
const OUTLINE = UNITS.shared.outline.toLowerCase(); // #0b0d1a
const ALLOWED_UNITS = new Set([OUTLINE]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) for (const c of v) ALLOWED_UNITS.add(c.toLowerCase());
}

// Existing Round 1 NB3 files that MUST remain untouched in each pack's nb3_sources/
const ROUND1_PRESERVED = {
  'core-s1-boss': ['v8b_s1_hull.png', 'v8b_s1_dmg_1.png', 'v8b_s1_dmg_2.png', 'v8b_s1_dmg_3.png'],
  'core-s2-boss': ['v8b_cs2_hull.png', 'v8b_cs2_dmg_1.png', 'v8b_cs2_dmg_2.png', 'v8b_cs2_dmg_3.png'],
  'core-s3-boss': ['v8b_cs3_hull.png', 'v8b_cs3_dmg_1.png', 'v8b_cs3_dmg_2.png', 'v8b_cs3_dmg_3.png'],
  'core-s4-boss': [
    'v8b_s4_hull_l.png',
    'v8b_s4_hull_r.png',
    'v8b_s4_dmg_l_1.png',
    'v8b_s4_dmg_l_2.png',
    'v8b_s4_dmg_l_3.png',
    'v8b_s4_dmg_r_1.png',
    'v8b_s4_dmg_r_2.png',
    'v8b_s4_dmg_r_3.png',
  ],
};

// ─────────────────────────────────────────────────────────────────────────────
// Curated per-pack palettes (strictly subsets of each pack's existing machine
// colors so pack machineColors NEVER increases past <= 32!)
// ─────────────────────────────────────────────────────────────────────────────

// core-s1-boss existing machine palette (27 colors, 0 olive):
// #0b0d1a, #0e1016, #11151e, #22262e, #252c39, #2b0f0d, #380e08, #383e54, #3c424e, #414a5a,
// #581d15, #5a6270, #677284, #73200c, #8c301e, #a2adbb, #b84410, #b8860b, #bb5330, #cad0de,
// #dfe6ee, #e0821c, #e5925e, #f0c020, #fafaf4, #fff0a0, #fff0a8
const S1_STEEL_HAZARD = [
  '#0b0d1a', '#0e1016', '#11151e', '#22262e', '#252c39', '#3c424e', '#414a5a', '#5a6270',
  '#677284', '#a2adbb', '#dfe6ee', '#b8860b', '#f0c020', '#fff0a0',
];
const S1_CORE_LOCKED = [
  '#0b0d1a', '#0e1016', '#11151e', '#252c39', '#3c424e', '#414a5a', '#677284', '#a2adbb',
  '#dfe6ee', '#2b0f0d', '#581d15', '#8c301e', '#b8860b', '#f0c020', '#fff0a0',
];
const S1_CORE_BAY = [
  '#0b0d1a', '#0e1016', '#11151e', '#22262e', '#252c39', '#3c424e', '#414a5a', '#677284',
  '#a2adbb', '#380e08', '#73200c', '#b84410', '#e0821c', '#b8860b', '#f0c020',
];
const S1_CORE_EXPOSED = [
  '#0b0d1a', '#0e1016', '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb',
  '#380e08', '#73200c', '#b84410', '#e0821c', '#f0c020', '#fff0a0', '#fff0a8', '#fafaf4',
];
const S1_TURRET_WRECK = [
  '#0b0d1a', '#0e1016', '#11151e', '#22262e', '#252c39', '#3c424e', '#414a5a', '#5a6270',
  '#677284', '#a2adbb', '#380e08', '#73200c', '#b84410', '#e0821c', '#fff0a8',
];
const S1_WRECK = [
  '#0b0d1a', '#0e1016', '#11151e', '#22262e', '#252c39', '#3c424e', '#414a5a', '#5a6270',
  '#677284', '#a2adbb', '#dfe6ee',
  '#2b0f0d', '#581d15', '#8c301e', '#bb5330',
  '#380e08', '#73200c', '#b84410', '#e0821c', '#b8860b', '#f0c020', '#fff0a8',
];

// core-s2-boss existing machine palette (31 colors):
// #0b0d1a, #0e1016, #101822, #141c2c, #22262e, #26344c, #263646, #283038, #2e0c0e, #380e08,
// #3c424e, #3e5270, #4e6678, #56616e, #607a98, #6e1a1a, #73200c, #8aa4b4, #909ca8, #9ab4cc,
// #ac2e26, #b84410, #b8860b, #c8d0d6, #d0e2ea, #d85a3c, #e0821c, #f0c020, #f4f6f0, #fff0a0, #fff0a8
const S2_BATTERY = [
  '#0b0d1a', '#141c2c', '#26344c', '#3e5270', '#607a98', '#9ab4cc', '#d0e2ea', '#f4f6f0',
  '#2e0c0e', '#6e1a1a', '#ac2e26', '#d85a3c', '#b8860b', '#f0c020', '#fff0a0',
];
const S2_WRECK_PART = [
  '#0b0d1a', '#0e1016', '#101822', '#141c2c', '#22262e', '#26344c', '#3c424e', '#3e5270',
  '#607a98', '#9ab4cc', '#380e08', '#73200c', '#b84410', '#e0821c', '#fff0a8',
];
const S2_CORE_LOCKED = [
  '#0b0d1a', '#0e1016', '#141c2c', '#26344c', '#3e5270', '#607a98', '#9ab4cc', '#d0e2ea',
  '#f4f6f0', '#b8860b', '#f0c020', '#fff0a0',
];
const S2_CORE_BAY = [
  '#0b0d1a', '#0e1016', '#101822', '#141c2c', '#22262e', '#26344c', '#3c424e', '#3e5270',
  '#607a98', '#9ab4cc', '#2e0c0e', '#380e08', '#73200c', '#b84410', '#e0821c',
];
const S2_CORE_EXPOSED = [
  '#0b0d1a', '#0e1016', '#141c2c', '#26344c', '#3e5270', '#607a98', '#9ab4cc',
  '#380e08', '#73200c', '#ac2e26', '#b84410', '#d85a3c', '#e0821c', '#f0c020', '#fff0a8', '#f4f6f0',
];
const S2_SHUTTER = [
  '#0b0d1a', '#141c2c', '#26344c', '#3e5270', '#607a98', '#9ab4cc', '#d0e2ea',
  '#f0c020', '#fff0a0',
];
const S2_WRECK = [
  '#0b0d1a', '#0e1016', '#101822', '#141c2c', '#22262e', '#26344c', '#263646', '#3c424e',
  '#3e5270', '#4e6678', '#607a98', '#8aa4b4', '#9ab4cc', '#c8d0d6', '#f4f6f0',
  '#0a1230', '#142a66', '#1f45a0', // submerged naval hull under dark sea
  '#2e0c0e', '#6e1a1a', '#73200c', '#b84410', '#e0821c', '#f0c020',
];

// core-s3-boss existing machine palette (30 colors):
// #0b090d, #0b0d1a, #1c171a, #252c39, #2a1210, #2b2012, #2e2624, #380e08, #414a5a, #4a4236,
// #4f4038, #57231a, #5c431e, #677284, #73200c, #827660, #8a3a22, #946d2e, #9c7a5c, #a2adbb,
// #b84410, #b8602c, #bfb296, #c99c46, #dfe6ee, #e0821c, #e09048, #f2d482, #f2e8cc, #fff0a8
const S3_CORE_LOCKED = [
  '#0b090d', '#0b0d1a', '#1c171a', '#2e2624', '#4a4236', '#4f4038', '#827660', '#9c7a5c',
  '#bfb296', '#f2e8cc', '#5c431e', '#946d2e', '#c99c46', '#73200c', '#b84410', '#e0821c',
];
const S3_CORE_BAY = [
  '#0b090d', '#0b0d1a', '#1c171a', '#2e2624', '#4a4236', '#4f4038', '#827660', '#9c7a5c',
  '#2a1210', '#380e08', '#57231a', '#73200c', '#8a3a22', '#b84410', '#e0821c',
];
const S3_CORE_EXPOSED = [
  '#0b090d', '#0b0d1a', '#1c171a', '#2e2624', '#4f4038', '#9c7a5c',
  '#380e08', '#57231a', '#73200c', '#b84410', '#b8602c', '#c99c46', '#e0821c', '#f2d482', '#fff0a8', '#f2e8cc',
];
const S3_DOOR = [
  '#0b090d', '#0b0d1a', '#1c171a', '#2e2624', '#4a4236', '#4f4038', '#827660', '#9c7a5c',
  '#bfb296', '#f2e8cc', '#5c431e', '#946d2e', '#c99c46',
];
const S3_WRECK = [
  '#0b090d', '#0b0d1a', '#1c171a', '#2e2624', '#4a4236', '#4f4038', '#827660', '#9c7a5c',
  '#bfb296', '#f2e8cc', '#252c39', '#414a5a', '#677284',
  '#2a1210', '#380e08', '#57231a', '#73200c', '#8a3a22', '#b84410', '#b8602c', '#e0821c', '#f2d482', '#fff0a8',
];

// core-s4-boss existing machine palette (24 colors, excluding #fff0a8 on STRUCTURE sprites to guarantee 0% tan!):
// #0b0d1a, #0e1016, #1a2030, #22262e, #380e08, #383e54, #38445a, #3c424e, #441418, #5a6270,
// #62728a, #687088, #73200c, #882a16, #93a4b8, #9ca4b8, #b84410, #cad0de, #cc581a, #d0dce8,
// #e0821c, #f89828, #fafaf4, (#fff0a8 only on core sprites!)
const S4_BRIDGE = [
  '#0b0d1a', '#0e1016', '#1a2030', '#22262e', '#383e54', '#38445a', '#3c424e', '#5a6270',
  '#62728a', '#687088', '#93a4b8', '#9ca4b8', '#cad0de', '#d0dce8', '#fafaf4',
  '#441418', '#882a16', '#cc581a', '#f89828',
];
const S4_DEAD_HULL = [
  '#0b0d1a', '#0e1016', '#1a2030', '#22262e', '#383e54', '#38445a', '#3c424e', '#5a6270',
  '#62728a', '#687088', '#93a4b8', '#9ca4b8', '#cad0de', '#d0dce8',
  '#380e08', '#441418', '#73200c', '#882a16', '#b84410', '#cc581a', '#e0821c',
];
const S4_CORE_LOCKED = [
  '#0b0d1a', '#0e1016', '#1a2030', '#22262e', '#38445a', '#3c424e', '#5a6270', '#62728a',
  '#93a4b8', '#cad0de', '#d0dce8', '#fafaf4', '#cc581a', '#f89828',
];
const S4_CORE_BAY = [
  '#0b0d1a', '#0e1016', '#1a2030', '#22262e', '#38445a', '#3c424e', '#5a6270', '#62728a',
  '#93a4b8', '#380e08', '#73200c', '#b84410', '#e0821c',
];
const S4_CORE_EXPOSED = [
  '#0b0d1a', '#0e1016', '#1a2030', '#22262e', '#3c424e', '#62728a', '#93a4b8',
  '#380e08', '#73200c', '#b84410', '#cc581a', '#e0821c', '#f89828', '#fff0a8', '#fafaf4',
];
const S4_CORE_DEAD = [
  '#0b0d1a', '#0e1016', '#1a2030', '#22262e', '#38445a', '#3c424e', '#5a6270', '#62728a',
  '#93a4b8', '#380e08', '#73200c', '#b84410', '#e0821c',
];
const S4_SHUTTER = [
  '#0b0d1a', '#1a2030', '#22262e', '#38445a', '#62728a', '#93a4b8', '#d0dce8', '#fafaf4',
  '#441418', '#882a16', '#cc581a', '#f89828',
];
const S4_TURRET_WRECK = [
  '#0b0d1a', '#0e1016', '#1a2030', '#22262e', '#38445a', '#3c424e', '#5a6270', '#62728a',
  '#93a4b8', '#d0dce8', '#380e08', '#73200c', '#b84410', '#e0821c',
];

const ARCADE_STYLE =
  'Strict top-down 90-degree vertical-scroller 16-bit Japanese arcade pixel-art style (Toaplan Fire Shark / Batsugun / Raizing Battle Garegga / Metal Slug). ' +
  'Crisp chunky metallic shading, bold riveted panel seams, recessed mechanical vents, specular top-left (NW 45-degree) sunlight bevels, deep shadowed lower-right (SE) edges with dark navy-black outline (#0b0d1a). ' +
  'Match the EXACT silhouette, orientation, proportions, and layout of Image 1. Pure transparent background, NO ground shadow, NO text, NO border, NO magenta/pink colors.';

export const TARGET_SPECS = [
  // ── core-s1-boss (8 sprites) ──────────────────────────────────────────────
  {
    pack: 'core-s1-boss',
    id: 'v8b_s1_core_locked',
    role: 'core_locked',
    maxColors: 16,
    palette: S1_CORE_LOCKED,
    refScale: 8,
    useLiveHullRef: 'v8b_s1_hull',
    prompt:
      'Image 1 is the exact silhouette of the S-1 Colossus boss armored reactor cupola in its LOCKED state; Image 2 is the boss hull for material matching. ' +
      'Repaint Image 1 as a heavy sealed circular gunmetal-steel blast hatch with bold black-and-yellow hazard chevron warning ring around the outer perimeter, 4 thick interlocked riveted steel quadrant iris blast plates bolted shut over a dark rust-iron cross seam, heavy central lock hub, NW metallic glint and SE shadow. NO glowing open plasma center — it is sealed shut. ' +
      ARCADE_STYLE + ' NO green or olive colors.',
  },
  {
    pack: 'core-s1-boss',
    id: 'v8b_s1_core_bay',
    role: 'core_bay',
    maxColors: 16,
    palette: S1_CORE_BAY,
    refScale: 8,
    useLiveHullRef: 'v8b_s1_hull',
    prompt:
      'Image 1 is the exact silhouette of the S-1 Colossus boss reactor socket BAY (recessed unpowered/shielded socket); Image 2 is the boss hull. ' +
      'Repaint Image 1 as a deep, shadowed, recessed mechanical circular reactor cavity framed by the bold black-and-yellow hazard collar ring: dark armored interior pit, exposed radial cooling fins, copper/iron turbine conduits, and only a faint dim deep-amber pilot glow deep in the recessed center (clearly darker and more mechanical than an exposed glowing core — NO bright white-yellow flare). ' +
      ARCADE_STYLE + ' NO green or olive colors.',
  },
  {
    pack: 'core-s1-boss',
    id: 'v8b_s1_core_exposed',
    role: 'core_exposed',
    maxColors: 16,
    palette: S1_CORE_EXPOSED,
    refScale: 8,
    useLiveHullRef: 'v8b_s1_hull',
    prompt:
      'Image 1 is the exact silhouette of the S-1 Colossus boss EXPOSED glowing reactor core; Image 2 is the boss hull. ' +
      'Repaint Image 1 as a dazzling, jewel-like incandescent glowing amber-orange-white plasma reactor sphere blazing at maximum power inside a dark riveted gunmetal cupola collar with bold black-and-yellow hazard warning stripes around the outer rim: blinding cream-white incandescent center with crystalline specular highlight, fiery golden-orange glowing plasma halo, metallic containment claws gripping the glowing orb. ' +
      ARCADE_STYLE + ' NO green or olive colors.',
  },
  {
    pack: 'core-s1-boss',
    id: 'v8b_s1_shutter_l',
    role: 'shutter',
    maxColors: 12,
    palette: S1_STEEL_HAZARD,
    refScale: 8,
    prompt:
      'Image 1 is the exact silhouette of a narrow vertical LEFT sliding armored blast-door shutter leaf. ' +
      'Repaint Image 1 as a heavy riveted cool gunmetal-steel rectangular armor blast door leaf with horizontal reinforcing ribs, recessed bolts, bright sunlit top-left (NW) metallic bevel, dark shadowed bottom-right (SE) edge, and a crisp vertical bright yellow warning stripe strictly along the RIGHT inner meeting edge (matching Image 1). ' +
      ARCADE_STYLE + ' NO green or olive colors.',
  },
  {
    pack: 'core-s1-boss',
    id: 'v8b_s1_shutter_r',
    role: 'shutter',
    maxColors: 12,
    palette: S1_STEEL_HAZARD,
    refScale: 8,
    prompt:
      'Image 1 is the exact silhouette of a narrow vertical RIGHT sliding armored blast-door shutter leaf. ' +
      'Repaint Image 1 as a heavy riveted cool gunmetal-steel rectangular armor blast door leaf with horizontal reinforcing ribs, recessed bolts, bright sunlit top-left (NW) metallic bevel, dark shadowed bottom-right (SE) edge, and a crisp vertical bright yellow warning stripe strictly along the LEFT inner meeting edge (matching Image 1). ' +
      ARCADE_STYLE + ' NO green or olive colors.',
  },
  {
    pack: 'core-s1-boss',
    id: 'v8b_s1_turret_wreck_0',
    role: 'turret_wreck',
    maxColors: 15,
    palette: S1_TURRET_WRECK,
    refScale: 8,
    useLiveHullRef: 'v8b_s1_hull',
    minLitDelta: 0.06,
    maxDarkEdge: 0.90,
    prompt:
      'Image 1 is the exact silhouette of a destroyed boss turret barbette crater with a broken gun barrel jutting toward the bottom-left; Image 2 is the boss hull. ' +
      'Repaint Image 1 as a heavily blasted, charred circular gunmetal-steel turret ring crater with jagged torn armor plates, rivets, bright NW metallic edge highlights on torn upper-left steel lip, deep scorched dark interior pit, glowing orange-amber smoldering fire in the center crater, and a twisted snapped steel barrel jutting bottom-left. ' +
      ARCADE_STYLE + ' NO green or olive colors.',
  },
  {
    pack: 'core-s1-boss',
    id: 'v8b_s1_turret_wreck_1',
    role: 'turret_wreck',
    maxColors: 15,
    palette: S1_TURRET_WRECK,
    refScale: 8,
    useLiveHullRef: 'v8b_s1_hull',
    minLitDelta: 0.06,
    maxDarkEdge: 0.90,
    prompt:
      'Image 1 is the exact silhouette of a destroyed boss turret barbette crater with a broken gun barrel jutting toward the bottom-right; Image 2 is the boss hull. ' +
      'Repaint Image 1 as a heavily blasted, charred circular gunmetal-steel turret ring crater with jagged torn armor plates, rivets, bright NW metallic edge highlights on torn upper-left steel lip, deep scorched dark interior pit, glowing orange-amber smoldering fire in the center crater, and a twisted snapped steel barrel jutting bottom-right. ' +
      ARCADE_STYLE + ' NO green or olive colors.',
  },
  {
    pack: 'core-s1-boss',
    id: 'v8b_s1_wreck',
    role: 'hulk',
    maxColors: 22,
    palette: S1_WRECK,
    refScale: 3,
    useLiveHullRef: 'v8b_s1_hull',
    minVRange: 0.52,
    minLitDelta: 0.06,
    targetMaxLuma: 0.23,
    prompt:
      'Image 1 is the EXACT silhouette and layout of the destroyed, split-in-half S-1 Colossus land-battleship hulk (including its 4 corner treads, diagonal fracture crack, broken bottom-left track, blown turret craters, and knocked-off rear turret); Image 2 is the intact live boss hull for material and architectural continuity. ' +
      'Repaint Image 1 as a dramatically blasted, blackened, scorched, charred iron-and-dark-oxide dreadnought ruin: heavily soot-darkened burnt red-oxide deck plates, twisted cracked gunmetal superstructure ribs, blown-out jagged dark craters with faint dying orange-amber ember crevices in the four turret pits and along the deep jagged diagonal fracture chasm, scorched treads, visibly much darker and more ruined than Image 2, while preserving crisp NW metallic edge highlights on torn steel plates and a dark navy-black SE shadow rim. ' +
      ARCADE_STYLE + ' NO green or olive colors whatsoever.',
  },

  // ── core-s2-boss (11 sprites) ─────────────────────────────────────────────
  {
    pack: 'core-s2-boss',
    id: 'v8b_cs2_battery_l',
    role: 'battery',
    maxColors: 15,
    palette: S2_BATTERY,
    refScale: 8,
    useLiveHullRef: 'v8b_cs2_hull',
    minLitDelta: 0.06,
    maxDarkEdge: 0.86,
    prompt:
      'Image 1 is the exact silhouette of the S-2 Dreadnought left armored naval missile launcher battery pod; Image 2 is the naval dreadnought hull. ' +
      'Repaint Image 1 as a crisp, detailed 16-bit armored naval missile battery housing: pale blue-grey naval steel armored casing with rivets, crimson-red forward brow armor plate at the top edge, twin recessed vertical-launch missile bay hatches split by a crisp central yellow warning stripe, crisp NW top-left metallic highlight bevels and deep SE shadow rim. ' +
      ARCADE_STYLE,
  },
  {
    pack: 'core-s2-boss',
    id: 'v8b_cs2_battery_r',
    role: 'battery',
    maxColors: 15,
    palette: S2_BATTERY,
    refScale: 8,
    useLiveHullRef: 'v8b_cs2_hull',
    minLitDelta: 0.06,
    maxDarkEdge: 0.86,
    prompt:
      'Image 1 is the exact silhouette of the S-2 Dreadnought right armored naval missile launcher battery pod; Image 2 is the naval dreadnought hull. ' +
      'Repaint Image 1 as a crisp, detailed 16-bit armored naval missile battery housing matching the dreadnought armor: pale blue-grey naval steel armored casing with rivets, crimson-red forward brow armor plate at the top edge, twin recessed vertical-launch missile bay hatches split by a crisp central yellow warning stripe, crisp NW top-left metallic highlight bevels and deep SE shadow rim. ' +
      ARCADE_STYLE,
  },
  {
    pack: 'core-s2-boss',
    id: 'v8b_cs2_battery_wreck',
    role: 'turret_wreck',
    maxColors: 14,
    palette: S2_WRECK_PART,
    refScale: 8,
    useLiveHullRef: 'v8b_cs2_hull',
    minLitDelta: 0.06,
    maxDarkEdge: 0.86,
    prompt:
      'Image 1 is the exact silhouette of a destroyed naval missile battery crater; Image 2 is the naval dreadnought hull. ' +
      'Repaint Image 1 as a blasted, charred rectangular dark navy-steel missile silo crater with torn bent steel ribs, scorched armor edges with NW steel highlights, shattered debris struts, and a smoldering deep orange-red ember pit in the center. ' +
      ARCADE_STYLE,
  },
  {
    pack: 'core-s2-boss',
    id: 'v8b_cs2_turret_wreck_0',
    role: 'turret_wreck',
    maxColors: 15,
    palette: S2_WRECK_PART,
    refScale: 6,
    useLiveHullRef: 'v8b_cs2_hull',
    minLitDelta: 0.06,
    maxDarkEdge: 0.86,
    prompt:
      'Image 1 is the exact silhouette of a destroyed S-2 naval battleship turret barbette crater with a broken gun barrel sticking out toward the bottom-left; Image 2 is the naval dreadnought hull. ' +
      'Repaint Image 1 as a scorched, blasted octagonal dark navy-steel turret ring crater with jagged sheared armor edges catching NW steel light, charred riveted rim, deep glowing orange-red smoldering ammo pit inside, and a bent snapped naval cannon barrel pointing bottom-left. ' +
      ARCADE_STYLE,
  },
  {
    pack: 'core-s2-boss',
    id: 'v8b_cs2_turret_wreck_1',
    role: 'turret_wreck',
    maxColors: 15,
    palette: S2_WRECK_PART,
    refScale: 6,
    useLiveHullRef: 'v8b_cs2_hull',
    minLitDelta: 0.06,
    maxDarkEdge: 0.86,
    prompt:
      'Image 1 is the exact silhouette of a destroyed S-2 naval battleship turret barbette crater with a broken gun barrel sticking out toward the bottom-right; Image 2 is the naval dreadnought hull. ' +
      'Repaint Image 1 as a scorched, blasted octagonal dark navy-steel turret ring crater with jagged sheared armor edges catching NW steel light, charred riveted rim, deep glowing orange-red smoldering ammo pit inside, and a bent snapped naval cannon barrel pointing bottom-right. ' +
      ARCADE_STYLE,
  },
  {
    pack: 'core-s2-boss',
    id: 'v8b_cs2_core_locked',
    role: 'core_locked',
    maxColors: 12,
    palette: S2_CORE_LOCKED,
    refScale: 8,
    useLiveHullRef: 'v8b_cs2_hull',
    prompt:
      'Image 1 is the exact silhouette of the S-2 Dreadnought circular reactor cupola in its LOCKED state; Image 2 is the naval dreadnought hull. ' +
      'Repaint Image 1 as a heavy sealed circular blue-grey naval steel blast cupola covered by twin bolted armored blast doors meeting along a crisp vertical yellow hazard seam in the middle, heavy corner rivets, beveled steel panel lines, NW sunlit sheen and SE deep shadow. Sealed shut — NO exposed glowing plasma. ' +
      ARCADE_STYLE,
  },
  {
    pack: 'core-s2-boss',
    id: 'v8b_cs2_core_bay',
    role: 'core_bay',
    maxColors: 15,
    palette: S2_CORE_BAY,
    refScale: 8,
    useLiveHullRef: 'v8b_cs2_hull',
    prompt:
      'Image 1 is the exact silhouette of the S-2 Dreadnought open circular reactor BAY (recessed unpowered socket); Image 2 is the naval dreadnought hull. ' +
      'Repaint Image 1 as a deep, shadowed, recessed circular naval-steel reactor socket with thick riveted steel collar, four diagonal crimson-and-iron mechanical containment struts pointing inward, dark mechanical turbine rings, and only a dim recessed dark-amber cavity at the bottom (clearly much darker and recessed compared to a blazing exposed core — NO bright white-yellow orb). ' +
      ARCADE_STYLE,
  },
  {
    pack: 'core-s2-boss',
    id: 'v8b_cs2_core_exposed',
    role: 'core_exposed',
    maxColors: 16,
    palette: S2_CORE_EXPOSED,
    refScale: 8,
    useLiveHullRef: 'v8b_cs2_hull',
    prompt:
      'Image 1 is the exact silhouette of the S-2 Dreadnought EXPOSED glowing reactor core; Image 2 is the naval dreadnought hull. ' +
      'Repaint Image 1 as a blazing, jewel-like incandescent glowing amber-orange-white plasma reactor core nestled inside a dark riveted circular naval-steel well with four diagonal crimson-iron clamping prongs: blinding cream-white incandescent core center with crisp specular glint, fiery golden-amber energy halo, glowing heat reflection on the inner steel ring. ' +
      ARCADE_STYLE,
  },
  {
    pack: 'core-s2-boss',
    id: 'v8b_cs2_shutter_l',
    role: 'shutter',
    maxColors: 10,
    palette: S2_SHUTTER,
    refScale: 8,
    prompt:
      'Image 1 is the exact silhouette of the S-2 Dreadnought narrow vertical LEFT sliding naval blast shutter leaf. ' +
      'Repaint Image 1 as a heavy riveted blue-grey naval steel armored sliding shutter plate with horizontal armor grooves, corner bolts, NW sunlit steel bevel, SE shadowed rim, and a bold vertical yellow warning stripe strictly along the RIGHT inner meeting edge (matching Image 1). ' +
      ARCADE_STYLE,
  },
  {
    pack: 'core-s2-boss',
    id: 'v8b_cs2_shutter_r',
    role: 'shutter',
    maxColors: 10,
    palette: S2_SHUTTER,
    refScale: 8,
    prompt:
      'Image 1 is the exact silhouette of the S-2 Dreadnought narrow vertical RIGHT sliding naval blast shutter leaf. ' +
      'Repaint Image 1 as a heavy riveted blue-grey naval steel armored sliding shutter plate with horizontal armor grooves, corner bolts, NW sunlit steel bevel, SE shadowed rim, and a bold vertical yellow warning stripe strictly along the LEFT inner meeting edge (matching Image 1). ' +
      ARCADE_STYLE,
  },
  {
    pack: 'core-s2-boss',
    id: 'v8b_cs2_wreck',
    role: 'hulk',
    maxColors: 24,
    palette: S2_WRECK,
    refScale: 3,
    useLiveHullRef: 'v8b_cs2_hull',
    minVRange: 0.48,
    minLitDelta: 0.06,
    targetMaxLuma: 0.24,
    prompt:
      'Image 1 is the EXACT silhouette and two-piece split layout of the destroyed, sinking S-2 Dreadnought sea-fortress hulk (pointed bow half at top, broken stern half below separated by an open water gap, shattered outrigger pontoons on left and right); Image 2 is the intact pale-steel live dreadnought hull for architectural continuity. ' +
      'Repaint Image 1 as a dramatically blasted, charred, flooded sinking naval battleship ruin: heavily soot-blackened dark navy-steel deck plates, shattered jagged bulkheads along the split hull break, submerged deep-blue flooded stern & pontoon sections beneath dark sea water, blown-out dark turret craters with dying deep-orange embers, twisted girders, visibly MUCH darker and more ruined than the pale live hull in Image 2, with crisp NW steel rim highlights on torn armor edges. ' +
      ARCADE_STYLE,
  },

  // ── core-s3-boss (6 sprites) ──────────────────────────────────────────────
  {
    pack: 'core-s3-boss',
    id: 'v8b_cs3_core_locked',
    role: 'core_locked',
    maxColors: 16,
    palette: S3_CORE_LOCKED,
    refScale: 6,
    useLiveHullRef: 'v8b_cs3_hull',
    minVRange: 0.48,
    prompt:
      'Image 1 is the exact silhouette of the S-3 Rail-Fortress heavy circular furnace dome hatch in its LOCKED state; Image 2 is the foundry war-engine hull. ' +
      'Repaint Image 1 as a massive circular industrial foundry blast hatch sealing the central blast furnace: two thick semicircular D-shaped weathered cream-steel armored dome leaves with heavy rivets, beveled panel plates, and bronze-iron rim collar framed in blackened soot-stained foundry iron, meeting along a deep vertical central slot with faint furnace heat glow trapped inside the dark seam. Sealed shut! ' +
      ARCADE_STYLE,
  },
  {
    pack: 'core-s3-boss',
    id: 'v8b_cs3_core_bay',
    role: 'core_bay',
    maxColors: 15,
    palette: S3_CORE_BAY,
    refScale: 6,
    useLiveHullRef: 'v8b_cs3_hull',
    prompt:
      'Image 1 is the exact silhouette of the S-3 Rail-Fortress recessed circular furnace crucible BAY (unlit/recessed socket); Image 2 is the foundry war-engine hull. ' +
      'Repaint Image 1 as a deep, shadowed, recessed circular cast-iron blast-furnace well: thick dark soot-blackened foundry-iron collar with heavy bolts, dark iron grate bars and slag vents descending into a shadowy deep pit with only dim smoldering dark-rust and dull ember glow along the recessed rim (clearly much darker and deeper than the blazing molten exposed core — NO bright cream-white center). ' +
      ARCADE_STYLE,
  },
  {
    pack: 'core-s3-boss',
    id: 'v8b_cs3_core_exposed',
    role: 'core_exposed',
    maxColors: 16,
    palette: S3_CORE_EXPOSED,
    refScale: 6,
    useLiveHullRef: 'v8b_cs3_hull',
    minVRange: 0.50,
    prompt:
      'Image 1 is the exact silhouette of the S-3 Rail-Fortress EXPOSED molten foundry core; Image 2 is the foundry war-engine hull. ' +
      'Repaint Image 1 as a blinding, molten, incandescent foundry furnace reactor core erupting inside a heavy dark cast-iron and brass-clamped crucible ring (with side locking lugs matching Image 1): dazzling white-hot cream incandescent molten metal pool at the center, churning bright orange-amber liquid slag glow ring, radiant heat illuminating the riveted iron furnace rim. ' +
      ARCADE_STYLE,
  },
  {
    pack: 'core-s3-boss',
    id: 'v8b_cs3_door_l',
    role: 'shutter',
    maxColors: 13,
    palette: S3_DOOR,
    refScale: 8,
    useLiveHullRef: 'v8b_cs3_hull',
    prompt:
      'Image 1 is the exact silhouette of the S-3 Rail-Fortress LEFT semicircular D-shaped armored furnace dome door; Image 2 is the foundry hull. ' +
      'Repaint Image 1 as a thick curved half-dome foundry blast shield door: weathered cream-white armored steel plate with recessed rivets, soot streaks, beveled NW sunlit upper-left curvature, framed by a heavy dark cast-iron and bronze-riveted rim along the curved left edge and thick straight iron edge on the right. ' +
      ARCADE_STYLE,
  },
  {
    pack: 'core-s3-boss',
    id: 'v8b_cs3_door_r',
    role: 'shutter',
    maxColors: 13,
    palette: S3_DOOR,
    refScale: 8,
    useLiveHullRef: 'v8b_cs3_hull',
    prompt:
      'Image 1 is the exact silhouette of the S-3 Rail-Fortress RIGHT semicircular D-shaped armored furnace dome door; Image 2 is the foundry hull. ' +
      'Repaint Image 1 as a thick curved half-dome foundry blast shield door: weathered cream-white armored steel plate with recessed rivets, soot streaks, beveled NW sunlit upper-left highlight, dark shadowed SE lower-right curvature, framed by a heavy dark cast-iron and bronze-riveted rim along the curved right edge and thick straight iron edge on the left. ' +
      ARCADE_STYLE,
  },
  {
    pack: 'core-s3-boss',
    id: 'v8b_cs3_wreck',
    role: 'hulk',
    maxColors: 23,
    palette: S3_WRECK,
    refScale: 3,
    useLiveHullRef: 'v8b_cs3_hull',
    minVRange: 0.48,
    targetMaxLuma: 0.23,
    prompt:
      'Image 1 is the EXACT silhouette and tilted derailed layout of the destroyed S-3 Rail-Fortress foundry war-engine hulk (tilted slightly counter-clockwise, shattered central furnace cavity, blown turret pits, derailed iron wheel on left, collapsed smokestacks); Image 2 is the intact live foundry boss hull for material continuity. ' +
      'Repaint Image 1 as a dramatically blasted, charred, blackened industrial foundry ruin: heavily soot-darkened cast iron frame, cracked blackened boiler plates, gutted dark hollow central furnace crucible with only faint dying orange-amber slag embers cracking through cooled ash, twisted shattered turret craters, scorched cream-steel plating darkened by smoke, visibly darker and more ruined than Image 2. ' +
      ARCADE_STYLE,
  },

  // ── core-s4-boss (15 sprites) ─────────────────────────────────────────────
  {
    pack: 'core-s4-boss',
    id: 'v8b_s4_bridge_intact',
    role: 'bridge',
    maxColors: 19,
    palette: S4_BRIDGE,
    refScale: 6,
    useLiveHullRef: 'v8b_s4_hull_l',
    minVRange: 0.48,
    minLitDelta: 0.06,
    maxDarkEdge: 0.86,
    prompt:
      'Image 1 is the exact silhouette of the S-4 Twin-Hull Leviathan intact armored central command bridge spanning between twin hulls; Image 2 is the boss hull for material continuity. ' +
      'Repaint Image 1 as a crisp, detailed 16-bit armored industrial command bridge and steel lattice girder truss: cool blue-steel structural framework, gleaming crisp ivory-white armored central command bunker roof with ventilation louvers and rivets, bold signal-orange trim stripes, exposed heavy steel cross-girders spanning the right bay, crisp NW sunlight bevels and deep SE shadow. ' +
      ARCADE_STYLE + ' NO tan, khaki, or beige colors.',
  },
  {
    pack: 'core-s4-boss',
    id: 'v8b_s4_bridge_brk_l',
    role: 'bridge',
    maxColors: 19,
    palette: S4_BRIDGE,
    refScale: 6,
    useLiveHullRef: 'v8b_s4_hull_l',
    minLitDelta: 0.06,
    maxDarkEdge: 0.86,
    prompt:
      'Image 1 is the exact silhouette of the S-4 Twin-Hull Leviathan command bridge with its LEFT wing sheared off; Image 2 is the boss hull for material continuity. ' +
      'Repaint Image 1 as the armored blue-steel and crisp ivory-white central command bridge with signal-orange trim and right-side girder truss, where the LEFT side is violently torn and scorched away with jagged dark twisted steel girders and soot marks along the broken left edge, NW lit top-left bevels and SE shadow. ' +
      ARCADE_STYLE + ' NO tan, khaki, or beige colors.',
  },
  {
    pack: 'core-s4-boss',
    id: 'v8b_s4_bridge_brk_r',
    role: 'bridge',
    maxColors: 19,
    palette: S4_BRIDGE,
    refScale: 6,
    useLiveHullRef: 'v8b_s4_hull_r',
    minLitDelta: 0.06,
    maxDarkEdge: 0.86,
    prompt:
      'Image 1 is the exact silhouette of the S-4 Twin-Hull Leviathan command bridge with its RIGHT truss sheared off; Image 2 is the boss hull for material continuity. ' +
      'Repaint Image 1 as the armored blue-steel and crisp ivory-white central command bridge with signal-orange trim and intact left span, where the RIGHT side is violently torn and scorched open with jagged dark twisted steel beams and blackened soot along the broken right edge, NW lit top-left bevels and SE shadow. ' +
      ARCADE_STYLE + ' NO tan, khaki, or beige colors.',
  },
  {
    pack: 'core-s4-boss',
    id: 'v8b_s4_bridge_wreck',
    role: 'bridge',
    maxColors: 18,
    palette: S4_BRIDGE,
    refScale: 6,
    useLiveHullRef: 'v8b_s4_hull_l',
    minLitDelta: 0.06,
    maxDarkEdge: 0.86,
    prompt:
      'Image 1 is the exact silhouette of the S-4 Twin-Hull Leviathan completely wrecked central command bridge pod (both side spans torn away); Image 2 is the boss hull. ' +
      'Repaint Image 1 as a shattered, heavily scorched blue-steel and soot-blackened ivory armored central command pod ruin with jagged sheared girder stubs on both sides, cracked roof plating, deep blast burns, and torn orange trim, crisp NW steel edge highlights and SE shadow. ' +
      ARCADE_STYLE + ' NO tan, khaki, or beige colors.',
  },
  {
    pack: 'core-s4-boss',
    id: 'v8b_s4_dead_l',
    role: 'dead_hull',
    maxColors: 21,
    palette: S4_DEAD_HULL,
    refScale: 4,
    useLiveHullRef: 'v8b_s4_hull_l',
    targetMaxLuma: 0.22,
    prompt:
      'Image 1 is the EXACT silhouette of the destroyed, charred LEFT twin-hull of the S-4 Leviathan (elongated vertical hull with side treads, blown front/rear turret craters, and circular dead reactor pit on its inner right edge); Image 2 is the intact live left hull for exact structural matching. ' +
      'Repaint Image 1 as a heavily scorched, blackened, blasted steel armored hull ruin being dragged dead across the ground: soot-darkened dark gunmetal-blue steel plates, burnt-off ivory panels, blasted hollow turret craters, dull smoldering dark-amber dead core crater on the right side, shattered side treads, faint ember cracks along torn armor seams, visibly much darker and more charred than Image 2. ' +
      ARCADE_STYLE + ' NO tan, khaki, or beige colors.',
  },
  {
    pack: 'core-s4-boss',
    id: 'v8b_s4_dead_r',
    role: 'dead_hull',
    maxColors: 21,
    palette: S4_DEAD_HULL,
    refScale: 4,
    useLiveHullRef: 'v8b_s4_hull_r',
    targetMaxLuma: 0.22,
    prompt:
      'Image 1 is the EXACT silhouette of the destroyed, charred RIGHT twin-hull of the S-4 Leviathan (elongated vertical hull with side treads, blown front/rear turret craters, and circular dead reactor pit on its inner left edge); Image 2 is the intact live right hull for exact structural matching. ' +
      'Repaint Image 1 as a heavily scorched, blackened, blasted steel armored hull ruin being dragged dead across the ground: soot-darkened dark gunmetal-blue steel plates, burnt-off ivory panels, blasted hollow turret craters, dull smoldering dark-amber dead core crater on the left side, shattered side treads, faint ember cracks along torn armor seams, visibly much darker and more charred than Image 2. ' +
      ARCADE_STYLE + ' NO tan, khaki, or beige colors.',
  },
  {
    pack: 'core-s4-boss',
    id: 'v8b_s4_core_locked',
    role: 'core_locked',
    maxColors: 14,
    palette: S4_CORE_LOCKED,
    refScale: 8,
    useLiveHullRef: 'v8b_s4_hull_l',
    minVRange: 0.48,
    prompt:
      'Image 1 is the exact silhouette of the S-4 Leviathan circular reactor cupola in its LOCKED state; Image 2 is the boss hull. ' +
      'Repaint Image 1 as a compact, rugged circular cool-steel and crisp ivory-white armored blast hatch with horizontal ribbed louver plates, heavy central vertical steel locking bar, fine orange warning dashes, rivets, NW specular glint and SE shadow. Sealed shut — NO exposed glowing plasma. ' +
      ARCADE_STYLE + ' NO tan, khaki, or beige colors.',
  },
  {
    pack: 'core-s4-boss',
    id: 'v8b_s4_core_bay',
    role: 'core_bay',
    maxColors: 13,
    palette: S4_CORE_BAY,
    refScale: 8,
    useLiveHullRef: 'v8b_s4_hull_l',
    prompt:
      'Image 1 is the exact silhouette of the S-4 Leviathan open circular reactor BAY (recessed unpowered socket); Image 2 is the boss hull. ' +
      'Repaint Image 1 as a deep, shadowed, recessed circular dark-steel reactor socket cavity with thick riveted gunmetal housing ring, mechanical interior baffles, and only a dim recessed deep-amber glow deep inside the dark well (clearly much darker and mechanical compared to the blazing exposed core — NO bright white-yellow center). ' +
      ARCADE_STYLE + ' NO tan, khaki, or beige colors.',
  },
  {
    pack: 'core-s4-boss',
    id: 'v8b_s4_core_exposed',
    role: 'core_exposed',
    maxColors: 15,
    palette: S4_CORE_EXPOSED,
    refScale: 8,
    useLiveHullRef: 'v8b_s4_hull_l',
    prompt:
      'Image 1 is the exact silhouette of the S-4 Leviathan EXPOSED glowing reactor core; Image 2 is the boss hull. ' +
      'Repaint Image 1 as a vivid, jewel-like incandescent glowing amber-orange-white plasma reactor orb blazing inside a dark riveted steel circular housing ring: blinding white-cream incandescent center with sharp specular star highlight, radiant golden-orange plasma halo, glowing heat rim on the dark metal collar. ' +
      ARCADE_STYLE + ' NO tan, khaki, or beige colors.',
  },
  {
    pack: 'core-s4-boss',
    id: 'v8b_s4_core_dead',
    role: 'core_dead',
    maxColors: 13,
    palette: S4_CORE_DEAD,
    refScale: 8,
    useLiveHullRef: 'v8b_s4_hull_l',
    prompt:
      'Image 1 is the exact silhouette of the S-4 Leviathan destroyed, burnt-out DEAD reactor core crater; Image 2 is the boss hull. ' +
      'Repaint Image 1 as a scorched, blackened, blown-out circular dark steel reactor crater with cracked soot-covered metal rim, charred shattered interior coils, and only a faint dying deep-red-orange ember glow in the ash-filled pit (dark, burnt-out, clearly dead). ' +
      ARCADE_STYLE + ' NO tan, khaki, or beige colors.',
  },
  {
    pack: 'core-s4-boss',
    id: 'v8b_s4_shutter_l',
    role: 'shutter',
    maxColors: 10,
    palette: S4_SHUTTER,
    refScale: 8,
    prompt:
      'Image 1 is the exact silhouette of the S-4 Leviathan narrow vertical LEFT sliding steel blast shutter leaf. ' +
      'Repaint Image 1 as a crisp riveted cool blue-steel and pale-steel armored blast door leaf with horizontal seam ribs, bright NW sunlit metallic bevel, dark SE shadow edge, and a bold vertical signal-orange warning stripe strictly along the RIGHT inner meeting edge (matching Image 1). ' +
      ARCADE_STYLE + ' NO tan, khaki, or beige colors.',
  },
  {
    pack: 'core-s4-boss',
    id: 'v8b_s4_shutter_r',
    role: 'shutter',
    maxColors: 10,
    palette: S4_SHUTTER,
    refScale: 8,
    prompt:
      'Image 1 is the exact silhouette of the S-4 Leviathan narrow vertical RIGHT sliding steel blast shutter leaf. ' +
      'Repaint Image 1 as a crisp riveted cool blue-steel and pale-steel armored blast door leaf with horizontal seam ribs, bright NW sunlit metallic bevel, dark SE shadow edge, and a bold vertical signal-orange warning stripe strictly along the LEFT inner meeting edge (matching Image 1). ' +
      ARCADE_STYLE + ' NO tan, khaki, or beige colors.',
  },
  {
    pack: 'core-s4-boss',
    id: 'v8b_s4_turret_wreck_0',
    role: 'turret_wreck',
    maxColors: 14,
    palette: S4_TURRET_WRECK,
    refScale: 8,
    useLiveHullRef: 'v8b_s4_hull_l',
    prompt:
      'Image 1 is the exact silhouette of a destroyed S-4 Leviathan circular turret barbette crater; Image 2 is the boss hull. ' +
      'Repaint Image 1 as a blasted, jagged dark gunmetal-steel circular turret ring crater with torn bent steel petals, rivets, NW steel edge glint, charred black hollow interior pit with faint smoldering ember sparks. ' +
      ARCADE_STYLE + ' NO tan, khaki, or beige colors.',
  },
  {
    pack: 'core-s4-boss',
    id: 'v8b_s4_turret_wreck_1',
    role: 'turret_wreck',
    maxColors: 14,
    palette: S4_TURRET_WRECK,
    refScale: 8,
    useLiveHullRef: 'v8b_s4_hull_r',
    prompt:
      'Image 1 is the exact silhouette of a second destroyed S-4 Leviathan circular turret barbette crater variant; Image 2 is the boss hull. ' +
      'Repaint Image 1 as a blasted, jagged dark gunmetal-steel circular turret ring crater with asymmetric torn steel shards, scorched riveted rim, NW steel edge glint, and charred hollow pit with faint dying ember crevices. ' +
      ARCADE_STYLE + ' NO tan, khaki, or beige colors.',
  },
  {
    pack: 'core-s4-boss',
    id: 'v8b_s4_wreck',
    role: 'hulk',
    maxColors: 21,
    palette: S4_DEAD_HULL,
    refScale: 3,
    useLiveHullRef: 'v8b_s4_hull_l',
    minVRange: 0.48,
    targetMaxLuma: 0.22,
    prompt:
      'Image 1 is the EXACT silhouette and twin-hull layout of the destroyed S-4 Twin-Hull Leviathan charred hulk (two parallel dark tracked hulls connected by a ruined central bridge, four blown turret craters, two burnt circular core pits facing inward); Image 2 is one of the intact live hulls for material continuity. ' +
      'Repaint Image 1 as a dramatically blasted, blackened, scorched steel twin-hull armored ruin: soot-darkened dark blue-steel hull plates, shattered central bridge truss, charred blown-out turret craters, dull smoldering dark-amber dead reactor pits on both inner flanks, broken blackened tank treads, faint ember cracks across twisted skeletal armor ribs, visibly MUCH darker and lower contrast than the crisp live hull in Image 2. ' +
      ARCADE_STYLE + ' NO tan, khaki, or beige colors whatsoever.',
  },
];

// ─────────────────────────────────────────────────────────────────────────────
// Helpers: Pristine baseline caching, reference prep, color & art-bible metrics
// ─────────────────────────────────────────────────────────────────────────────

function loadPristinePack(packName) {
  mkdirSync(ORIG_DIR, { recursive: true });
  const origPngPath = join(ORIG_DIR, `${packName}.sheet.png`);
  const origManPath = join(ORIG_DIR, `${packName}.manifest.json`);
  if (!existsSync(origPngPath) || !existsSync(origManPath)) {
    const pngBuf = execFileSync('git', ['show', `HEAD:assets/sprites/${packName}/sheet.png`], {
      cwd: REPO_ROOT,
      maxBuffer: 32 * 1024 * 1024,
    });
    const manBuf = execFileSync('git', ['show', `HEAD:assets/sprites/${packName}/manifest.json`], {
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

function padSquare(img, scale = 6, marginRatio = 0.16) {
  const up = scaleNearest(img, scale);
  const side = Math.ceil(Math.max(up.width, up.height) * (1 + marginRatio * 2));
  const out = new Uint8Array(side * side * 4);
  const ox = Math.floor((side - up.width) / 2);
  const oy = Math.floor((side - up.height) / 2);
  for (let y = 0; y < up.height; y++) {
    for (let x = 0; x < up.width; x++) {
      const si = (y * up.width + x) * 4;
      if (up.data[si + 3] < 128) continue;
      const di = ((oy + y) * side + (ox + x)) * 4;
      out[di] = up.data[si];
      out[di + 1] = up.data[si + 1];
      out[di + 2] = up.data[si + 2];
      out[di + 3] = 255;
    }
  }
  return { width: side, height: side, data: out };
}

function getOpaqueBBox(img) {
  const { width: w, height: h, data } = img;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] >= 128) {
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < x0) return { x0: 0, y0: 0, x1: w - 1, y1: h - 1, bw: w, bh: h };
  return { x0, y0, x1, y1, bw: x1 - x0 + 1, bh: y1 - y0 + 1 };
}

function rgbValue(r, g, b) {
  return Math.max(r, g, b) / 255;
}

function rgbLuma(r, g, b) {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function rgbHueSatVal(r, g, b) {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const v = mx / 255;
  if (mx - mn < 1) return [0, 0, v];
  let h = 0;
  if (mx === r) h = (60 * ((g - b) / (mx - mn)) + 360) % 360;
  else if (mx === g) h = 60 * ((b - r) / (mx - mn)) + 120;
  else h = 60 * ((r - g) / (mx - mn)) + 240;
  return [h, (mx - mn) / mx, v];
}

function isS1Olive(r, g, b) {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  if (mx - mn < 24) return false;
  const [h, s] = rgbHueSatVal(r, g, b);
  return h >= 60 && h <= 170 && s > 0.25;
}

function isS4Tan(r, g, b) {
  const [h, s, v] = rgbHueSatVal(r, g, b);
  return h >= 25 && h <= 60 && s > 0.2 && s < 0.6 && v > 0.3;
}

function inspectSprite(img) {
  const { width: w, height: h, data } = img;
  const px = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return [0, 0, 0, 0];
    const o = (y * w + x) * 4;
    return [data[o], data[o + 1], data[o + 2], data[o + 3]];
  };
  const colours = new Set();
  let opaque = 0, semi = 0, edge = 0, darkEdge = 0, litN = 0, litV = 0, shN = 0, shV = 0;
  let vMin = 1, vMax = 0, lumaSum = 0, olive = 0, tan = 0, forbidden = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = px(x, y);
      if (a === 0) continue;
      if (a !== 255) semi++;
      opaque++;
      lumaSum += rgbLuma(r, g, b);
      colours.add(rgbToHex(r, g, b));
      if (isForbiddenMagenta(r, g, b)) forbidden++;
      if (isS1Olive(r, g, b)) olive++;
      if (isS4Tan(r, g, b)) tan++;
      const v = rgbValue(r, g, b);
      if (r !== 0x0b || g !== 0x0d || b !== 0x1a) {
        if (v < vMin) vMin = v;
        if (v > vMax) vMax = v;
      }
      const open = (dx, dy) => px(x + dx, y + dy)[3] === 0;
      const lit = open(-1, 0) || open(0, -1);
      const sh = open(1, 0) || open(0, 1);
      if (lit || sh) {
        edge++;
        if (v < 0.3) darkEdge++;
      }
      if (lit && !sh) { litN++; litV += v; }
      if (sh && !lit) { shN++; shV += v; }
    }
  }
  return {
    opaque,
    semi,
    uniqueColors: colours.size,
    colours,
    orphans: countOrphanPixels(img),
    forbidden,
    oliveFrac: opaque ? olive / opaque : 0,
    tanFrac: opaque ? tan / opaque : 0,
    vMin,
    vMax,
    vSpan: vMax - vMin,
    meanLuma: opaque ? lumaSum / opaque : 0,
    darkEdgeFrac: edge ? darkEdge / edge : 0,
    litDelta: (litN ? litV / litN : 0) - (shN ? shV / shN : 0),
  };
}

function innerDiscLuma(img, radiusFrac = 0.35) {
  const { width: w, height: h, data } = img;
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const rMax = Math.min(w, h) * radiusFrac;
  let sum = 0, n = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (data[o + 3] < 128) continue;
      if (Math.hypot(x - cx, y - cy) <= rMax) {
        sum += rgbLuma(data[o], data[o + 1], data[o + 2]);
        n++;
      }
    }
  }
  return n ? sum / n : 0;
}

function prepareReferences(targets) {
  mkdirSync(REFS_DIR, { recursive: true });
  const packs = new Map();
  const getPack = (p) => {
    if (!packs.has(p)) packs.set(p, loadPristinePack(p));
    return packs.get(p);
  };
  for (const spec of targets) {
    const pack = getPack(spec.pack);
    const entry = pack.byId.get(spec.id);
    if (!entry) throw new Error(`Missing sprite ${spec.id} in ${spec.pack}`);
    const spr = cropRect(pack.sheet, entry.x, entry.y, entry.w, entry.h);
    writePng(join(REFS_DIR, `${spec.id}_1x.png`), spr);
    writePng(join(REFS_DIR, `${spec.id}_ref.png`), padSquare(spr, spec.refScale ?? 6, 0.16));

    if (spec.useLiveHullRef) {
      const hullRefPath = join(REFS_DIR, `${spec.useLiveHullRef}_hullref.png`);
      if (!existsSync(hullRefPath)) {
        const hullPngPath = join(REPO_ROOT, 'assets/sprites', spec.pack, 'nb3_sources', `${spec.useLiveHullRef}.png`);
        const hullImg = readPng(hullPngPath);
        writePng(hullRefPath, padSquare(hullImg, 3, 0.10));
      }
    }
  }
  return packs;
}

// ─────────────────────────────────────────────────────────────────────────────
// Phase 1: Live Nano Banana 3 Generation (`--generate`)
// ─────────────────────────────────────────────────────────────────────────────

async function runWithConcurrency(items, limit, worker) {
  let idx = 0;
  const runNext = async () => {
    while (idx < items.length) {
      const cur = idx++;
      await worker(items[cur], cur);
    }
  };
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => runNext());
  await Promise.all(workers);
}

async function generateAll(targets, { force = false } = {}) {
  prepareReferences(targets);
  mkdirSync(GEN_DIR, { recursive: true });

  const todo = targets.filter((s) => force || !existsSync(join(GEN_DIR, `${s.id}.png`)));
  console.log(`[NB3] Generating ${todo.length}/${targets.length} R2 boss sprite(s) via gemini-nano-banana-3...`);
  if (todo.length === 0) return;

  await runWithConcurrency(todo, 4, async (spec) => {
    const outPath = join(GEN_DIR, `${spec.id}.png`);
    const refPath = join(REFS_DIR, `${spec.id}_ref.png`);
    const refs = [refPath];
    if (spec.useLiveHullRef) {
      refs.push(join(REFS_DIR, `${spec.useLiveHullRef}_hullref.png`));
    }
    let lastErr = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await callNanoBanana3Api({
          model: 'gemini-nano-banana-3',
          prompt: spec.prompt,
          background: 'TRANSPARENT',
          aspectRatio: '1:1',
          imageSize: '1K',
          referenceImages: refs,
          timeoutMs: 90000,
        });
        if (!res.images.length) throw new Error(`Empty images array for ${spec.id}`);
        writeFileSync(outPath, res.images[0].buffer);
        console.log(`  [OK] ${spec.pack}/${spec.id} (${res.images[0].buffer.length} bytes)`);
        return;
      } catch (err) {
        lastErr = err;
        console.warn(`  [RETRY ${attempt}/3] ${spec.id}: ${err.message}`);
        await new Promise((r) => setTimeout(r, 2500 * attempt));
      }
    }
    throw lastErr;
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Phase 2: Deterministic Silhouette-Locked Registration, Snapping & Guards
// ─────────────────────────────────────────────────────────────────────────────

function nearestPaletteEntry(r, g, b, entries, lWeight = 1.08, cWeight = 1.45) {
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

function reducePaletteToMax(img, paletteEntries, maxColors) {
  const { width: w, height: h, data } = img;
  const counts = new Map();
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (data[o + 3] < 128) continue;
    const hx = rgbToHex(data[o], data[o + 1], data[o + 2]);
    counts.set(hx, (counts.get(hx) || 0) + 1);
  }
  if (counts.size <= maxColors) return img;

  const byHex = new Map(paletteEntries.map((e) => [e.hex, e]));
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const kept = new Set();
  if (counts.has(OUTLINE)) kept.add(OUTLINE);
  for (const [hx] of sorted) {
    if (kept.size >= maxColors) break;
    kept.add(hx);
  }
  const keptEntries = [...kept].map((hx) => byHex.get(hx) ?? buildPaletteEntries([hx])[0]);
  const out = data.slice();
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (out[o + 3] < 128) continue;
    const hx = rgbToHex(out[o], out[o + 1], out[o + 2]);
    if (kept.has(hx)) continue;
    const e = nearestPaletteEntry(out[o], out[o + 1], out[o + 2], keptEntries, 1.15, 1.25);
    out[o] = e.rgb[0];
    out[o + 1] = e.rgb[1];
    out[o + 2] = e.rgb[2];
    out[o + 3] = 255;
  }
  return { width: w, height: h, data: out };
}

/**
 * Tone-map raw NB3 RGBA crop according to sprite role before downsampling & palette snapping:
 *  - hulks / dead_hulls: deepen shadows & tone down highlights so charred hulks read visibly darker than live hulls
 *  - core_bay: darken & suppress bright specular blowouts in the inner socket so it reads recessed
 *  - core_exposed: boost warm incandescent highlights & contrast so plasma core pops like a jewel
 *  - structures / shutters: gentle S-curve contrast boost so rivets and metallic bevels stay crisp at 1x
 */
function toneMapForRole(img, role) {
  const { width: w, height: h, data } = img;
  const out = data.slice();
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const rMax = Math.max(1, Math.min(w, h) * 0.5);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (out[o + 3] < 128) continue;
      let r = out[o], g = out[o + 1], b = out[o + 2];

      if (role === 'hulk' || role === 'dead_hull') {
        // Darken into charred ruin tones while preserving twisted metal detail & dying ember crevices
        const warmEmber = r > 135 && r - b > 45;
        if (warmEmber) {
          r = Math.min(255, r * 1.10);
          g = Math.min(255, g * 1.04);
          b = b * 0.92;
        } else {
          r = Math.pow(r / 255, 1.06) * 255 * 0.88;
          g = Math.pow(g / 255, 1.08) * 255 * 0.87;
          b = Math.pow(b / 255, 1.06) * 255 * 0.88;
        }
      } else if (role === 'core_bay') {
        const dist = Math.hypot(x - cx, y - cy) / rMax;
        const innerScale = dist < 0.62 ? 0.64 : 0.86;
        r = r * innerScale;
        g = g * innerScale;
        b = b * innerScale;
      } else if (role === 'core_dead') {
        // Keep cracked dark-steel rim readable & dying red-orange ember center visible
        const warmEmber = r > 110 && r - b > 35;
        if (warmEmber) {
          r = Math.min(255, r * 1.35 + 16);
          g = Math.min(255, g * 1.15);
          b = b * 0.85;
        } else {
          r = (r - 105) * 1.18 + 115;
          g = (g - 105) * 1.18 + 115;
          b = (b - 105) * 1.18 + 115;
        }
      } else if (role === 'core_exposed') {
        const dist = Math.hypot(x - cx, y - cy) / rMax;
        if (dist < 0.56) {
          r = Math.min(255, r * 1.14 + 14);
          g = Math.min(255, g * 1.10 + 10);
          b = Math.min(255, b * 1.04 + 6);
        } else {
          r = (r - 120) * 1.15 + 120;
          g = (g - 120) * 1.15 + 120;
          b = (b - 120) * 1.15 + 120;
        }
      } else {
        // Gentle arcade metal S-curve contrast boost
        r = (r - 122) * 1.14 + 122;
        g = (g - 122) * 1.14 + 122;
        b = (b - 122) * 1.14 + 122;
      }

      out[o] = Math.max(0, Math.min(255, Math.round(r)));
      out[o + 1] = Math.max(0, Math.min(255, Math.round(g)));
      out[o + 2] = Math.max(0, Math.min(255, Math.round(b)));
    }
  }
  return { width: w, height: h, data: out };
}

/**
 * Register raw NB3 image onto baseline sprite's exact silhouette via tight-bbox mapping,
 * chroma-salient cell snapping onto curated palette, directional outline & NW > SE lighting guard,
 * and 0-orphan cleanup.
 */
function buildOverlayFromRaw(baseImg, rawImg, spec) {
  const { width: w, height: h, data: bdata } = baseImg;
  const paletteEntries = buildPaletteEntries(spec.palette);

  // Key background if not already transparent, then crop tightly to opaque NB3 pixels
  let cleanedRaw = rawImg;
  let cornerOpaque = 0;
  for (const [cx, cy] of [[0, 0], [rawImg.width - 1, 0], [0, rawImg.height - 1], [rawImg.width - 1, rawImg.height - 1]]) {
    if (rawImg.data[(cy * rawImg.width + cx) * 4 + 3] >= 128) cornerOpaque++;
  }
  if (cornerOpaque >= 3) {
    cleanedRaw = floodKeyBackground(rawImg, { tol: 38 });
  }
  const nbCrop = toneMapForRole(cropToAlpha(cleanedRaw, { alphaThreshold: 128, pad: 0 }), spec.role);
  const bBox = getOpaqueBBox(baseImg);

  const lWeight = spec.role === 'hulk' || spec.role === 'dead_hull' ? 1.14 : 1.08;
  const cWeight = spec.role === 'core_exposed' || spec.role === 'shutter' ? 1.85 : 1.48;
  const saliencyChroma = spec.role === 'shutter' ? 42 : spec.role === 'core_exposed' || spec.role === 'core_dead' ? 40 : 54;
  const saliencyLuma = spec.role === 'hulk' || spec.role === 'dead_hull' ? 232 : 210;
  const saliencyFrac = spec.role === 'shutter' ? 0.08 : spec.role === 'core_exposed' || spec.role === 'core_dead' ? 0.14 : 0.22;

  const out = new Uint8Array(w * h * 4);
  const { width: sw, height: sh, data: sdata } = nbCrop;

  for (let ty = 0; ty < h; ty++) {
    for (let tx = 0; tx < w; tx++) {
      const bo = (ty * w + tx) * 4;
      if (bdata[bo + 3] < 128) continue; // strict 0-px alpha lock

      // Map (tx, ty) relative to baseline tight bbox onto nbCrop
      const u0 = (tx - bBox.x0) / bBox.bw;
      const u1 = (tx + 1 - bBox.x0) / bBox.bw;
      const v0 = (ty - bBox.y0) / bBox.bh;
      const v1 = (ty + 1 - bBox.y0) / bBox.bh;

      const sx0 = Math.max(0, Math.min(sw - 1, Math.floor(u0 * sw)));
      const sx1 = Math.max(sx0 + 1, Math.min(sw, Math.ceil(u1 * sw)));
      const sy0 = Math.max(0, Math.min(sh - 1, Math.floor(v0 * sh)));
      const sy1 = Math.max(sy0 + 1, Math.min(sh, Math.ceil(v1 * sh)));
      const stepX = w <= 48 ? Math.max(1, Math.floor((sx1 - sx0) / 10)) : Math.max(1, Math.floor((sx1 - sx0) / 5));
      const stepY = h <= 48 ? Math.max(1, Math.floor((sy1 - sy0) / 10)) : Math.max(1, Math.floor((sy1 - sy0) / 5));

      const samples = [];
      for (let sy = sy0; sy < sy1; sy += stepY) {
        for (let sx = sx0; sx < sx1; sx += stepX) {
          const so = (sy * sw + sx) * 4;
          if (sdata[so + 3] >= 128) {
            const r = sdata[so], g = sdata[so + 1], b = sdata[so + 2];
            const chroma = Math.max(r, g, b) - Math.min(r, g, b);
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            samples.push([r, g, b, chroma, lum]);
          }
        }
      }

      let repRgb;
      if (samples.length > 0) {
        const salient = samples.filter((s) => s[3] > saliencyChroma || s[4] > saliencyLuma);
        let rep;
        if (salient.length >= Math.max(1, Math.floor(samples.length * saliencyFrac))) {
          salient.sort((a, b) => (a[3] * 1.4 + a[4] * 0.6) - (b[3] * 1.4 + b[4] * 0.6));
          rep = salient[Math.floor(salient.length / 2)];
        } else {
          samples.sort((a, b) => a[4] - b[4]);
          rep = samples[Math.floor(samples.length / 2)];
        }
        repRgb = [rep[0], rep[1], rep[2]];
      } else {
        // Gap fallback: search small expanding window in nbCrop before falling back to baseline pixel
        let found = null;
        const cx = Math.floor(((u0 + u1) * 0.5) * sw);
        const cy = Math.floor(((v0 + v1) * 0.5) * sh);
        for (let rad = 2; rad <= 14 && !found; rad += 3) {
          for (const [dx, dy] of [[-rad, 0], [rad, 0], [0, -rad], [0, rad], [-rad, -rad], [rad, rad]]) {
            const nx = Math.max(0, Math.min(sw - 1, cx + dx));
            const ny = Math.max(0, Math.min(sh - 1, cy + dy));
            const so = (ny * sw + nx) * 4;
            if (sdata[so + 3] >= 128) {
              found = [sdata[so], sdata[so + 1], sdata[so + 2]];
              break;
            }
          }
        }
        if (found) {
          repRgb = found;
        } else {
          const dim = spec.role === 'hulk' || spec.role === 'dead_hull' ? 0.8 : 1.0;
          repRgb = [
            Math.round(bdata[bo] * dim),
            Math.round(bdata[bo + 1] * dim),
            Math.round(bdata[bo + 2] * dim),
          ];
        }
      }

      const ent = nearestPaletteEntry(repRgb[0], repRgb[1], repRgb[2], paletteEntries, lWeight, cWeight);
      out[bo] = ent.rgb[0];
      out[bo + 1] = ent.rgb[1];
      out[bo + 2] = ent.rgb[2];
      out[bo + 3] = 255;
    }
  }

  let img = { width: w, height: h, data: out };

  // Selective directional outline & NW > SE lighting guard
  img = enforceDirectionalOutlineAndLighting(img, paletteEntries, spec);

  // Enforce color cap & value contrast
  img = reducePaletteToMax(img, paletteEntries, spec.maxColors);

  // Eliminate 100% of 4-connected orphans (including 2-pixel oscillating pairs via sequential sweep)
  img = eliminateAllOrphansStrict(img);

  // Re-verify lighting / darkEdge after orphan cleanup if a structure sprite drifted on edges
  const stAfter = inspectSprite(img);
  if (needsEdgeGuard(spec) && (
    stAfter.darkEdgeFrac < 0.31 ||
    (spec.maxDarkEdge && stAfter.darkEdgeFrac > spec.maxDarkEdge) ||
    (spec.minLitDelta && stAfter.litDelta <= spec.minLitDelta)
  )) {
    img = enforceDirectionalOutlineAndLighting(img, paletteEntries, spec, true);
    img = reducePaletteToMax(img, paletteEntries, spec.maxColors);
    img = eliminateAllOrphansStrict(img);
  }

  // Ensure hulks aren't brighter than targetMaxLuma
  if (spec.targetMaxLuma && inspectSprite(img).meanLuma > spec.targetMaxLuma) {
    img = darkenExcessLuma(img, paletteEntries, spec.targetMaxLuma);
    img = enforceDirectionalOutlineAndLighting(img, paletteEntries, spec, false);
    img = reducePaletteToMax(img, paletteEntries, spec.maxColors);
    img = eliminateAllOrphansStrict(img);
  }

  return img;
}

/**
 * Strictly eliminate 100% of 4-connected orphans by running `eliminateAllOrphans` followed by
 * sequential (in-place Gauss-Seidel) sweeps so 2-pixel checkerboard oscillations converge to 0.
 */
function eliminateAllOrphansStrict(img) {
  let cur = eliminateAllOrphans(img, { maxPasses: 12 });
  if (countOrphanPixels(cur) === 0) return cur;

  const { width: w, height: h } = cur;
  const data = cur.data.slice();
  const ORTHO = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const keyAt = (x, y) => {
    const o = (y * w + x) * 4;
    if (data[o + 3] < 128) return -1;
    return (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
  };

  for (let pass = 0; pass < 16; pass++) {
    let fixed = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const c = keyAt(x, y);
        if (c < 0) continue;
        let same = false;
        const counts = new Map();
        for (const [dx, dy] of ORTHO) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nc = keyAt(nx, ny);
          if (nc < 0) continue;
          if (nc === c) { same = true; break; }
          counts.set(nc, (counts.get(nc) || 0) + 1);
        }
        if (same || counts.size === 0) continue;
        let bestCol = c, bestN = -1;
        for (const [k, n] of counts) {
          if (n > bestN) { bestN = n; bestCol = k; }
        }
        const o = (y * w + x) * 4;
        data[o] = (bestCol >> 16) & 255;
        data[o + 1] = (bestCol >> 8) & 255;
        data[o + 2] = bestCol & 255;
        data[o + 3] = 255;
        fixed++;
      }
    }
    if (fixed === 0) break;
  }
  return { width: w, height: h, data };
}

function needsEdgeGuard(spec) {
  return (
    spec.role === 'hulk' ||
    spec.role === 'dead_hull' ||
    spec.role === 'bridge' ||
    spec.role === 'battery' ||
    spec.role === 'turret_wreck' ||
    spec.role === 'shutter'
  );
}

function enforceDirectionalOutlineAndLighting(img, paletteEntries, spec, strong = false) {
  if (!needsEdgeGuard(spec)) return img;
  const { width: w, height: h } = img;
  const data = img.data.slice();

  // Sort palette entries by HSV value to find clean dark outline and clean NW lit metal tones
  const sortedByV = [...paletteEntries].sort(
    (a, b) => rgbValue(...a.rgb) - rgbValue(...b.rgb),
  );
  const darkEntry = sortedByV.find((e) => e.hex === OUTLINE) ?? sortedByV[0];
  // Pick a crisp mid-light metallic neutral tone from the sprite's palette for NW lit bevel lifts
  const neutralLightCandidates = sortedByV.filter((e) => {
    const [r, g, b] = e.rgb;
    const v = rgbValue(r, g, b);
    const sat = Math.max(r, g, b) > 0 ? (Math.max(r, g, b) - Math.min(r, g, b)) / Math.max(r, g, b) : 0;
    return v >= 0.42 && v <= 0.85 && sat <= 0.42;
  });
  const nwMidLit = neutralLightCandidates[Math.floor(neutralLightCandidates.length * 0.5)] ?? sortedByV[sortedByV.length - 1];
  const nwBrightLit = neutralLightCandidates[neutralLightCandidates.length - 1] ?? nwMidLit;

  const isAlpha = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    return data[(y * w + x) * 4 + 3] >= 128;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isAlpha(x, y)) continue;
      const openNW = !isAlpha(x - 1, y) || !isAlpha(x, y - 1);
      const openSE = !isAlpha(x + 1, y) || !isAlpha(x, y + 1);
      if (!openNW && !openSE) continue;

      const o = (y * w + x) * 4;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      const v = rgbValue(r, g, b);
      // Preserve vivid warning/hazard stripes (yellow/orange) on shutter meeting edges
      const isShutterHazard = spec.role === 'shutter' && r > 150 && r - b > 70;
      if (isShutterHazard) continue;

      if (openSE && !openNW) {
        // SE shadow edge: enforce crisp selective dark outline (#0b0d1a)
        if (strong || v > 0.28) {
          data[o] = darkEntry.rgb[0];
          data[o + 1] = darkEntry.rgb[1];
          data[o + 2] = darkEntry.rgb[2];
        }
      } else if (openNW && !openSE) {
        // NW sunlit edge: lift dark outline pixels so NW > SE litDelta stays crisp & selective!
        const liftThresh = strong ? 0.44 : spec.role === 'hulk' || spec.role === 'dead_hull' ? 0.24 : 0.30;
        if (v < liftThresh) {
          const target = strong ? nwBrightLit : nwMidLit;
          data[o] = target.rgb[0];
          data[o + 1] = target.rgb[1];
          data[o + 2] = target.rgb[2];
        }
      }
    }
  }
  return { width: w, height: h, data };
}

function darkenExcessLuma(img, paletteEntries, maxLuma) {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  const darkerPool = paletteEntries.filter((e) => rgbLuma(...e.rgb) < 0.48);
  if (darkerPool.length < 4) return img;

  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (data[o + 3] < 128) continue;
    const lum = rgbLuma(data[o], data[o + 1], data[o + 2]);
    // Keep very small hot embers intact, step down overly bright armor fills
    const r = data[o], g = data[o + 1], b = data[o + 2];
    const isEmber = r > 170 && r - b > 80;
    if (!isEmber && lum > 0.40) {
      const e = nearestPaletteEntry(
        Math.round(r * 0.72),
        Math.round(g * 0.72),
        Math.round(b * 0.72),
        darkerPool,
        1.15,
        1.25,
      );
      data[o] = e.rgb[0];
      data[o + 1] = e.rgb[1];
      data[o + 2] = e.rgb[2];
    }
  }
  return { width: w, height: h, data };
}

// ─────────────────────────────────────────────────────────────────────────────
// Phase 3: Zoomed 3x/4x Before vs After QA Contact Boards
// ─────────────────────────────────────────────────────────────────────────────

function drawBoard(packName, pairs) {
  mkdirSync(QA_DIR, { recursive: true });
  // Each pair: { id, before (1x), after (1x) }
  const cells = pairs.map(({ id, before, after }) => {
    const scale = before.width > 120 ? 3 : 4;
    const bUp = scaleNearest(before, scale);
    const aUp = scaleNearest(after, scale);
    const gap = 8;
    const pad = 10;
    const cw = bUp.width * 2 + gap + pad * 2;
    const ch = Math.max(bUp.height, aUp.height) + pad * 2;
    return { id, bUp, aUp, gap, pad, cw, ch };
  });

  const maxRowW = 1600;
  const margin = 14;
  let cx = margin, cy = margin, rowH = 0, boardW = 0;
  const placed = [];
  for (const c of cells) {
    if (cx + c.cw + margin > maxRowW && cx > margin) {
      cy += rowH + margin;
      cx = margin;
      rowH = 0;
    }
    placed.push({ ...c, x: cx, y: cy });
    cx += c.cw + margin;
    boardW = Math.max(boardW, cx);
    rowH = Math.max(rowH, c.ch);
  }
  const boardH = cy + rowH + margin;
  const data = new Uint8Array(boardW * boardH * 4);
  for (let i = 0; i < boardW * boardH; i++) {
    data[i * 4] = 22;
    data[i * 4 + 1] = 26;
    data[i * 4 + 2] = 36;
    data[i * 4 + 3] = 255;
  }

  const fillRect = (x0, y0, rw, rh, r, g, b) => {
    for (let y = y0; y < y0 + rh; y++) {
      for (let x = x0; x < x0 + rw; x++) {
        if (x < 0 || y < 0 || x >= boardW || y >= boardH) continue;
        const o = (y * boardW + x) * 4;
        data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = 255;
      }
    }
  };
  const blit = (src, ox, oy) => {
    for (let y = 0; y < src.height; y++) {
      for (let x = 0; x < src.width; x++) {
        const si = (y * src.width + x) * 4;
        if (src.data[si + 3] < 128) continue;
        const di = ((oy + y) * boardW + (ox + x)) * 4;
        data[di] = src.data[si];
        data[di + 1] = src.data[si + 1];
        data[di + 2] = src.data[si + 2];
        data[di + 3] = 255;
      }
    }
  };

  for (const p of placed) {
    // Subtle dark card frame with divider line between BEFORE (left) and AFTER (right)
    fillRect(p.x, p.y, p.cw, p.ch, 34, 40, 54);
    fillRect(p.x + p.pad + p.bUp.width + Math.floor(p.gap / 2), p.y + 4, 2, p.ch - 8, 72, 84, 110);
    blit(p.bUp, p.x + p.pad, p.y + p.pad);
    blit(p.aUp, p.x + p.pad + p.bUp.width + p.gap, p.y + p.pad);
  }

  const outPath = join(QA_DIR, `${packName}_before_after.png`);
  writePng(outPath, { width: boardW, height: boardH, data });
  console.log(`[QA] Wrote ${outPath} (${boardW}x${boardH}, ${pairs.length} pairs)`);
}

// ─────────────────────────────────────────────────────────────────────────────
// Build & Offline Verification (`--build`, `--check`)
// ─────────────────────────────────────────────────────────────────────────────

function verifySprite(spec, img, baseImg, liveHullImg) {
  const errors = [];
  if (img.width !== baseImg.width || img.height !== baseImg.height) {
    errors.push(`size mismatch ${img.width}x${img.height} vs ${baseImg.width}x${baseImg.height}`);
  }
  let alphaDiff = 0;
  for (let i = 0; i < img.width * img.height; i++) {
    const a1 = img.data[i * 4 + 3] >= 128;
    const a2 = baseImg.data[i * 4 + 3] >= 128;
    if (a1 !== a2) alphaDiff++;
  }
  if (alphaDiff > 0) errors.push(`alpha drift ${alphaDiff}px`);

  const st = inspectSprite(img);
  if (st.semi > 0) errors.push(`${st.semi} semi-alpha px`);
  if (st.orphans > 0) errors.push(`${st.orphans} orphans`);
  if (st.forbidden > 0) errors.push(`${st.forbidden} forbidden magenta px`);
  const strays = [...st.colours].filter((c) => !ALLOWED_UNITS.has(c));
  if (strays.length > 0) errors.push(`stray colors: ${strays.join(',')}`);
  if (st.uniqueColors > spec.maxColors) errors.push(`${st.uniqueColors} colors > cap ${spec.maxColors}`);

  if (spec.pack === 'core-s1-boss' && st.oliveFrac > 0) {
    errors.push(`S1 oliveFrac ${(st.oliveFrac * 100).toFixed(2)}% > 0%`);
  }
  if (spec.pack === 'core-s4-boss' && (spec.role === 'bridge' || spec.role === 'hulk' || spec.role === 'dead_hull') && st.tanFrac >= 0.02) {
    errors.push(`S4 tanFrac ${(st.tanFrac * 100).toFixed(2)}% >= 2%`);
  }
  if (spec.minVRange && st.vSpan < spec.minVRange) {
    errors.push(`vSpan ${st.vSpan.toFixed(3)} < ${spec.minVRange}`);
  }
  if (spec.minLitDelta && st.litDelta <= spec.minLitDelta) {
    errors.push(`litDelta ${st.litDelta.toFixed(3)} <= ${spec.minLitDelta}`);
  }
  if ((spec.role === 'bridge' || spec.role === 'battery' || spec.role === 'turret_wreck' || spec.role === 'hulk' || spec.role === 'dead_hull') && st.darkEdgeFrac < 0.30) {
    errors.push(`darkEdgeFrac ${st.darkEdgeFrac.toFixed(3)} < 0.30`);
  }
  if (spec.maxDarkEdge && st.darkEdgeFrac > spec.maxDarkEdge) {
    errors.push(`darkEdgeFrac ${st.darkEdgeFrac.toFixed(3)} > ${spec.maxDarkEdge}`);
  }
  if ((spec.role === 'hulk' || spec.role === 'dead_hull') && liveHullImg) {
    const hullLuma = inspectSprite(liveHullImg).meanLuma;
    if (st.meanLuma >= hullLuma - 0.05) {
      errors.push(`hulk meanLuma ${st.meanLuma.toFixed(3)} not visibly darker than live hull ${hullLuma.toFixed(3)}`);
    }
  }
  return { st, errors };
}

function buildAll(targets) {
  const packs = prepareReferences(targets);
  const byPack = new Map();
  for (const spec of targets) {
    if (!byPack.has(spec.pack)) byPack.set(spec.pack, []);
    byPack.get(spec.pack).push(spec);
  }

  let totalErrors = 0;
  for (const [packName, specs] of byPack) {
    const pack = packs.get(packName);
    const liveHullId = packName === 'core-s4-boss' ? 'v8b_s4_hull_l' : specs.find((s) => s.useLiveHullRef)?.useLiveHullRef;
    const liveHullImg = liveHullId
      ? readPng(join(REPO_ROOT, 'assets/sprites', packName, 'nb3_sources', `${liveHullId}.png`))
      : null;

    const pairs = [];
    console.log(`\n[BUILD] ${packName} (${specs.length} R2 sprites)`);
    for (const spec of specs) {
      const rawPath = join(GEN_DIR, `${spec.id}.png`);
      if (!existsSync(rawPath)) {
        throw new Error(`Missing raw NB3 generation: ${rawPath} (run with --generate first)`);
      }
      const entry = pack.byId.get(spec.id);
      const baseImg = cropRect(pack.sheet, entry.x, entry.y, entry.w, entry.h);
      const rawImg = decodeImageAny(rawPath);
      const built = buildOverlayFromRaw(baseImg, rawImg, spec);
      const { st, errors } = verifySprite(spec, built, baseImg, liveHullImg);

      const outPath = join(REPO_ROOT, 'assets/sprites', packName, 'nb3_sources', `${spec.id}.png`);
      writePng(outPath, built);
      pairs.push({ id: spec.id, before: baseImg, after: built });

      const status = errors.length === 0 ? 'OK' : `WARN(${errors.join('; ')})`;
      if (errors.length > 0) totalErrors += errors.length;
      console.log(
        `  ${status} ${spec.id} (${built.width}x${built.height}) cols=${st.uniqueColors}/${spec.maxColors} luma=${st.meanLuma.toFixed(3)} vSpan=${st.vSpan.toFixed(2)} dEdge=${st.darkEdgeFrac.toFixed(2)} litD=${st.litDelta.toFixed(2)}`,
      );
    }

    // Verify 3-state core luminance progression
    const coreBaySpec = specs.find((s) => s.role === 'core_bay');
    const coreExpSpec = specs.find((s) => s.role === 'core_exposed');
    if (coreBaySpec && coreExpSpec) {
      const bayImg = readPng(join(REPO_ROOT, 'assets/sprites', packName, 'nb3_sources', `${coreBaySpec.id}.png`));
      const expImg = readPng(join(REPO_ROOT, 'assets/sprites', packName, 'nb3_sources', `${coreExpSpec.id}.png`));
      const bayLum = innerDiscLuma(bayImg);
      const expLum = innerDiscLuma(expImg);
      console.log(`  [CORE PROGRESSION] ${packName}: bayInnerLuma=${bayLum.toFixed(3)} < exposedInnerLuma=${expLum.toFixed(3)}`);
      if (expLum <= bayLum + 0.08) {
        console.warn(`  [WARN] ${packName}: exposed core center not sufficiently brighter than core_bay!`);
        totalErrors++;
      }
    }

    drawBoard(packName, pairs);
  }

  if (totalErrors > 0) {
    throw new Error(`Build completed with ${totalErrors} verification issue(s).`);
  }
  console.log('\n[BUILD OK] All 40 R2 boss sprites built & verified cleanly.');
}

function checkAll() {
  const byPack = new Map();
  for (const spec of TARGET_SPECS) {
    if (!byPack.has(spec.pack)) byPack.set(spec.pack, []);
    byPack.get(spec.pack).push(spec);
  }

  const failures = [];
  for (const [packName, specs] of byPack) {
    const packDir = join(REPO_ROOT, 'assets/sprites', packName);
    const srcDir = join(packDir, 'nb3_sources');
    const manifest = JSON.parse(readFileSync(join(packDir, 'manifest.json'), 'utf8'));
    const sheet = readPng(join(packDir, manifest.image));
    const byId = new Map(manifest.sprites.map((s) => [s.id, s]));

    // 1. Verify Round 1 preserved files all exist
    for (const r1 of ROUND1_PRESERVED[packName]) {
      if (!existsSync(join(srcDir, r1))) {
        failures.push(`${packName}: missing preserved Round 1 file nb3_sources/${r1}`);
      }
    }

    const liveHullId = packName === 'core-s4-boss' ? 'v8b_s4_hull_l' : specs.find((s) => s.useLiveHullRef)?.useLiveHullRef;
    const liveHullImg = liveHullId ? readPng(join(srcDir, `${liveHullId}.png`)) : null;

    // 2. Verify every R2 sprite in nb3_sources/
    for (const spec of specs) {
      const p = join(srcDir, `${spec.id}.png`);
      if (!existsSync(p)) {
        failures.push(`${packName}: missing R2 overlay nb3_sources/${spec.id}.png`);
        continue;
      }
      const entry = byId.get(spec.id);
      if (!entry) {
        failures.push(`${packName}: missing manifest entry ${spec.id}`);
        continue;
      }
      const overlay = readPng(p);
      const sheetCrop = cropRect(sheet, entry.x, entry.y, entry.w, entry.h);
      const { errors } = verifySprite(spec, overlay, sheetCrop, liveHullImg);
      for (const e of errors) failures.push(`${packName}/${spec.id}: ${e}`);

      // Verify sheet.png pixel-identical to nb3_sources/<id>.png
      let diff = 0;
      for (let i = 0; i < overlay.data.length; i++) {
        if (overlay.data[i] !== sheetCrop.data[i]) diff++;
      }
      if (diff > 0) failures.push(`${packName}/${spec.id}: sheet.png out of sync with nb3_sources (${diff} byte diff)`);
    }

    // 3. Verify 3-state core progression
    const coreBaySpec = specs.find((s) => s.role === 'core_bay');
    const coreExpSpec = specs.find((s) => s.role === 'core_exposed');
    if (coreBaySpec && coreExpSpec) {
      const bayPath = join(srcDir, `${coreBaySpec.id}.png`);
      const expPath = join(srcDir, `${coreExpSpec.id}.png`);
      if (existsSync(bayPath) && existsSync(expPath)) {
        const bayLum = innerDiscLuma(readPng(bayPath));
        const expLum = innerDiscLuma(readPng(expPath));
        if (expLum <= bayLum + 0.08) {
          failures.push(`${packName}: core_exposed inner luma (${expLum.toFixed(3)}) not > core_bay (${bayLum.toFixed(3)}) + 0.08`);
        }
      }
    }

    // 4. Verify whole-pack machine color cap <= 32
    const machineCols = new Set();
    for (const e of manifest.sprites) {
      if (e.tags?.some((t) => t === 'fx' || t === 'hulk' || t === 'shadow')) continue;
      for (let y = 0; y < e.h; y++) {
        for (let x = 0; x < e.w; x++) {
          const o = ((e.y + y) * sheet.width + (e.x + x)) * 4;
          if (sheet.data[o + 3] < 128) continue;
          machineCols.add(rgbToHex(sheet.data[o], sheet.data[o + 1], sheet.data[o + 2]));
        }
      }
    }
    if (machineCols.size > 32) {
      failures.push(`${packName}: machine color count ${machineCols.size} > 32`);
    }
    console.log(`[CHECK] ${packName}: ${specs.length} R2 overlays verified | machineCols=${machineCols.size}/32`);
  }

  if (failures.length > 0) {
    for (const f of failures) console.error(`  [FAIL] ${f}`);
    process.exit(1);
  }
  console.log('[OK] All 4 Core S1-S4 boss packs (40 R2 sprites + Round 1 preserved) passed offline --check.');
}

// ─────────────────────────────────────────────────────────────────────────────
// CLI Entrypoint
// ─────────────────────────────────────────────────────────────────────────────

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  const doCheck = args.includes('--check');
  const doGenerate = args.includes('--generate');
  const doBuild = args.includes('--build') || (!doCheck && !doGenerate);
  const force = args.includes('--force');

  const onlyFilters = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--only' && args[i + 1]) {
      onlyFilters.push(...args[i + 1].split(',').map((s) => s.trim()).filter(Boolean));
      i++;
    }
  }
  const targets = onlyFilters.length
    ? TARGET_SPECS.filter((s) => onlyFilters.some((f) => s.pack === f || s.id === f || s.id.includes(f)))
    : TARGET_SPECS;

  if (doCheck) {
    checkAll();
  } else {
    if (doGenerate) {
      await generateAll(targets, { force });
    }
    if (doBuild) {
      buildAll(targets);
    }
  }
}
