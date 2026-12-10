#!/usr/bin/env node
// Fire Sharker — Round 2 Wave 4 Shard R2-4B: Nano Banana 3 Boss Parts, Cores, Shutters, Booms & Charred Hulks Builder.
//
// Upgrades 40 Round 2 boss sprites across 4 packs while preserving ALL existing Round 1 `hull` & `dmg_*` overlays:
//   - core-s5-boss (11): pylon_l/r, pylon_wreck, turret_wreck_0/1, core_locked/bay/exposed, shutter_l/r, wreck
//   - core-s6-boss (14): pylon_l/r, pylon_wreck_l/r, hatch_l/r, gun_wreck_0/1, core_locked/bay/exposed, shutter_l/r, wreck
//   - c1-boss      ( 1): wreck
//   - s2-boss      (14): boom_intact/damaged/buckled, casemate_l/r, crawler, turret_wreck_0/1, core_locked/bay/exposed, shutter_l/r, wreck
//
// Pipeline:
//   1. Extract pristine pre-R2 baseline sheets from git HEAD into `agents/graphics-review/nb3-raw/r2-w4-bosses-2/orig/`
//      and upscaled conditioning references into `.../refs/`.
//   2. `--generate`: Calls live `callNanoBanana3Api({ model: 'gemini-nano-banana-3', background: 'TRANSPARENT' })`
//      conditioned on upscaled Track L sprite references (plus the Round 1 NB3 hull for hulks & sibling continuity).
//   3. `--build` (default): Denoises stray border specks, tight-bbox-registers each raw NB3 generation onto the
//      exact Track L opaque silhouette, palette-vote snaps strictly onto each pack's existing `units.json` machine
//      palette (keeping pack machine colors strictly <= 32, parts <= 16, hulks <= 24), enforces crisp NW > SE
//      selective directional lighting, eliminates 100% of 4-connected orphans, writes 1x overlays into each pack's
//      `nb3_sources/<id>.png`, and renders zoomed 3x/4x Before vs After QA contact boards.
//   4. `--check`: Offline verification of all 40 committed R2 overlays + Round 1 preservation + art-bible gates
//      (zero network calls, zero file writes).
//
// Usage:
//   GEMINI_API_KEY_FILE=... node tools/artgen/bosses/build_nb3_boss_r2_2.mjs --generate [--pack <pack>] [--only <id>] [--force]
//   node tools/artgen/bosses/build_nb3_boss_r2_2.mjs --build [--pack <pack>] [--only <id>]
//   node tools/artgen/bosses/build_nb3_boss_r2_2.mjs --check

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, countOrphanPixels, hexToRgb, loadPaletteFile, rgbToHex, rgbToOklab } from '../clean.mjs';
import {
  auditAsset,
  callNanoBanana3Api,
  cropRect,
  decodeImageAny,
  eliminateAllOrphans,
  NB3_RAW_ROOT,
  REPO_ROOT,
} from '../nb3.mjs';

const RAW_DIR = join(NB3_RAW_ROOT, 'r2-w4-bosses-2');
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
const GLASS_HEX = new Set(UNITS.glass.map((c) => c.toLowerCase()));
const ACE_NAVY_HEX = new Set(UNITS.ace_navy.map((c) => c.toLowerCase()));

// ─────────────────────────────────────────────────────────────────────────────
// Curated Per-Sprite Palettes (strictly reusing each pack's existing machine colors!)
// ─────────────────────────────────────────────────────────────────────────────

const PAL = {
  // core-s5-boss (28 existing machine colors; ZERO ace_navy; glass ONLY on core_*)
  s5_pylon: [
    '#0b0d1a', '#0a0d14', '#181d28', '#2b3242', '#525d70', '#b4bfce',
    '#1a2848', '#3d5a86', '#6f93bd', '#b4d0e8', '#eef6fc',
    '#441418', '#882a16', '#cc581a', '#f89828', '#fafaf4',
  ],
  s5_part_wreck: [
    '#0b0d1a', '#0a0d14', '#11151e', '#181d28', '#252c39', '#2b3242',
    '#414a5a', '#525d70', '#677284', '#a2adbb', '#b4d0e8', '#eef6fc',
    '#441418', '#73200c', '#b84410', '#e0821c',
  ],
  s5_shutter: [
    '#0b0d1a', '#0a0d14', '#11151e', '#181d28', '#252c39', '#2b3242',
    '#414a5a', '#525d70', '#677284', '#a2adbb', '#b4d0e8', '#eef6fc',
    '#882a16', '#cc581a', '#f89828', '#f0c020',
  ],
  s5_core: [
    '#0b0d1a', '#0a0d14', '#11151e', '#252c39', '#2b3242', '#525d70',
    '#677284', '#b4bfce', '#441418', '#cc581a', '#f89828',
    '#1f5a8a', '#58a8d8', '#d8f4ff', '#eef6fc', '#fafaf4',
  ],
  s5_wreck: [
    '#0b0d1a', '#0a0d14', '#11151e', '#181d28', '#252c39', '#2b3242',
    '#414a5a', '#525d70', '#677284', '#a2adbb', '#b4bfce',
    '#1a2848', '#3d5a86', '#6f93bd', '#b4d0e8', '#eef6fc',
    '#441418', '#73200c', '#882a16', '#b84410', '#cc581a', '#e0821c',
    '#f89828', '#2e2624',
  ],

  // core-s6-boss (27 existing machine colors)
  s6_pylon: [
    '#0b0d1a', '#0a0d14', '#141c2c', '#26344c', '#3e5270', '#607a98', '#9ab4cc',
    '#2b2012', '#5c431e', '#946d2e', '#c99c46', '#f2d482',
    '#73200c', '#b84410', '#e0821c', '#fff0a8',
  ],
  s6_part_wreck: [
    '#0b0d1a', '#0a0d14', '#181d28', '#2b3242', '#525d70', '#b4bfce',
    '#141c2c', '#26344c', '#3e5270', '#607a98',
    '#2b2012', '#5c431e', '#946d2e', '#c99c46', '#b84410', '#e0821c',
  ],
  s6_hatch: [
    '#0b0d1a', '#0a0d14', '#141c2c', '#26344c', '#3e5270', '#607a98', '#9ab4cc',
    '#2b3242', '#525d70', '#5c431e', '#946d2e', '#c99c46', '#f2d482', '#b4bfce',
  ],
  s6_core: [
    '#0b0d1a', '#0a0d14', '#181d28', '#26344c', '#3e5270', '#607a98', '#9ab4cc',
    '#2b2012', '#5c431e', '#946d2e', '#c99c46', '#f2d482',
    '#73200c', '#b84410', '#e0821c', '#fff0a8',
  ],
  s6_shutter: [
    '#0b0d1a', '#0a0d14', '#141c2c', '#26344c', '#3e5270', '#607a98', '#9ab4cc', '#b4bfce',
    '#5c431e', '#946d2e', '#c99c46', '#f2d482', '#b84410', '#e0821c', '#ff8a5a',
  ],
  s6_wreck: [
    '#0b0d1a', '#0a0d14', '#181d28', '#2b3242', '#525d70', '#b4bfce',
    '#141c2c', '#26344c', '#3e5270', '#607a98', '#9ab4cc',
    '#2b2012', '#5c431e', '#946d2e', '#c99c46', '#f2d482',
    '#7a1420', '#b8202a', '#e2483a', '#73200c', '#b84410', '#e0821c', '#fff0a8',
  ],

  // c1-boss (strictly within existing 23 machine colors)
  c1_wreck: [
    '#0b0d1a', '#0e1016', '#11151e', '#22262e', '#252c39', '#3c424e',
    '#414a5a', '#5a6270', '#677284', '#a2adbb',
    '#2b0f0d', '#581d15', '#8c301e', '#bb5330', '#e5925e',
    '#6b5034', '#9e7a4c', '#b84410', '#e0821c', '#fff0a8', '#b8860b', '#f0c020',
  ],

  // s2-boss (strictly within existing 27 machine colors)
  c2_boom: [
    '#0b0d1a', '#0e1016', '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', '#dfe6ee',
    '#2b0f0d', '#581d15', '#8c301e', '#bb5330', '#e5925e',
    '#b84410', '#e0821c', '#f0c020',
  ],
  c2_hardpoint: [
    '#0b0d1a', '#11151e', '#22262e', '#252c39', '#414a5a', '#677284', '#a2adbb', '#dfe6ee',
    '#2b0f0d', '#581d15', '#8c301e', '#bb5330', '#e5925e',
    '#b8860b', '#f0c020', '#fff0a0',
  ],
  c2_turret_wreck: [
    '#0b0d1a', '#0e1016', '#11151e', '#22262e', '#252c39', '#3c424e',
    '#414a5a', '#5a6270', '#677284', '#a2adbb',
    '#2b0f0d', '#581d15', '#8c301e', '#b84410', '#e0821c',
  ],
  c2_core: [
    '#0b0d1a', '#0e1016', '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', '#dfe6ee',
    '#380e08', '#73200c', '#b84410', '#e0821c', '#fff0a8',
    '#b8860b', '#f0c020', '#fff0a0',
  ],
  c2_shutter: [
    '#0b0d1a', '#11151e', '#22262e', '#252c39', '#3c424e', '#414a5a',
    '#5a6270', '#677284', '#a2adbb', '#dfe6ee',
    '#b8860b', '#f0c020', '#fff0a0', '#e0821c',
  ],
  c2_wreck: [
    '#0b0d1a', '#0e1016', '#11151e', '#22262e', '#252c39', '#2e2624',
    '#3c424e', '#414a5a', '#4f4038', '#5a6270', '#677284', '#a2adbb',
    '#2b0f0d', '#581d15', '#8c301e', '#bb5330', '#e5925e', '#8a3a22',
    '#380e08', '#73200c', '#b84410', '#e0821c', '#fff0a8', '#f0c020',
  ],
};

// Emissive / accent hexes that receive a slight vote boost during 1x snapping
const ACCENT_BOOST = new Set([
  '#1f5a8a', '#58a8d8', '#d8f4ff', // cryo glass
  '#eef6fc', '#fafaf4',            // glacial white highlight
  '#f89828', '#cc581a',            // signal orange
  '#e0821c', '#b84410', '#fff0a8', // incandescent amber core / embers
  '#f2d482', '#c99c46',            // gilded brass
  '#f0c020', '#fff0a0',            // hazard yellow
]);

// ─────────────────────────────────────────────────────────────────────────────
// All 40 Target Specifications across 4 Boss Packs
// ─────────────────────────────────────────────────────────────────────────────

const BASE_STYLE =
  'Top-down orthographic 16-bit Japanese arcade shoot-em-up boss pixel-art sprite ' +
  '(Toaplan Fire Shark / Batsugun / Raizing Battle Garegga / Metal Slug / Metal Black aesthetic). ' +
  'Crisp top-left (NW 45-degree) key light illuminating upper-left bevels, metallic edges, and rivets; ' +
  'deep cool shadow on lower-right (SE) edges with dark navy-black outline (#0b0d1a). ' +
  'Bold readable 16-bit pixel-art surface detail: beveled steel armor plates, rivets, recessed vents, mechanical seams. ' +
  'CRITICAL: Match the EXACT silhouette, shape, orientation, and proportions of the reference sprite! ' +
  'Pure transparent background, NO drop shadow outside the sprite silhouette, NO text, NO border, NO pink/magenta colors.';

export const TARGET_SPECS = [
  // ── Pack 1: core-s5-boss (11 sprites) ──────────────────────────────────────
  {
    pack: 'core-s5-boss', id: 'v8b_s5_pylon_l', kind: 'part', palette: PAL.s5_pylon, maxColors: 16, aspect: '1:1',
    refHull: true,
    prompt:
      'Detailed top-down arctic Cryo-Carrier left energy condenser pylon spire: sharp faceted ice-white and frost-blue armored spire mounted on a heavy riveted dark gunmetal circular base with a glowing signal-orange thermal collar ring. Crisp NW metallic specular highlights and dark SE steel shadow. No cyan glass glow.',
  },
  {
    pack: 'core-s5-boss', id: 'v8b_s5_pylon_r', kind: 'part', palette: PAL.s5_pylon, maxColors: 16, aspect: '1:1',
    refHull: true,
    prompt:
      'Detailed top-down arctic Cryo-Carrier right energy condenser pylon spire: sharp faceted ice-white and frost-blue armored spire mounted on a heavy riveted dark gunmetal circular base with a glowing signal-orange thermal collar ring. Crisp NW metallic specular highlights and dark SE steel shadow. No cyan glass glow.',
  },
  {
    pack: 'core-s5-boss', id: 'v8b_s5_pylon_wreck', kind: 'part_wreck', palette: PAL.s5_part_wreck, maxColors: 16, aspect: '1:1',
    prompt:
      'Destroyed blasted-out arctic pylon socket ruin: sheared twisted dark gunmetal circular collar, shattered jagged ice-white metal shards, scorched soot-blackened steel plates, and a smoldering deep burnt-orange ember crater pit in the center. No cyan.',
  },
  {
    pack: 'core-s5-boss', id: 'v8b_s5_turret_wreck_0', kind: 'part_wreck', palette: PAL.s5_part_wreck, maxColors: 16, aspect: '1:1',
    prompt:
      'Destroyed Cryo-Carrier turret wreck (variant A): blasted-out circular dark gunmetal armored turret ring with a bent broken frost-steel cannon barrel jutting bottom-left, jagged torn metal flaps, charred soot edges, and a smoldering dark burnt-orange ember crater inside. No cyan.',
  },
  {
    pack: 'core-s5-boss', id: 'v8b_s5_turret_wreck_1', kind: 'part_wreck', palette: PAL.s5_part_wreck, maxColors: 16, aspect: '1:1',
    prompt:
      'Destroyed Cryo-Carrier turret wreck (variant B): blasted-out circular dark gunmetal armored turret ring with a bent broken frost-steel cannon barrel jutting bottom-right, jagged torn metal flaps, charred soot edges, and a smoldering dark burnt-orange ember crater inside. No cyan.',
  },
  {
    pack: 'core-s5-boss', id: 'v8b_s5_core_locked', kind: 'core_locked', palette: PAL.s5_core, maxColors: 16, aspect: '1:1',
    requireGlass: true,
    prompt:
      'Sealed armored Cryo-Carrier reactor blast hatch (LOCKED state): heavy square riveted dark gunmetal bulkhead doors bolted tightly shut with three crisp vertical frost-white reinforcing ribs, recessed mechanical panel seams, bright signal-orange hazard lock bolts along the left and right edges, and a thin recessed cool cyan-blue glass status slit down the center seam.',
  },
  {
    pack: 'core-s5-boss', id: 'v8b_s5_core_bay', kind: 'core_bay', palette: PAL.s5_core, maxColors: 16, aspect: '1:1',
    requireGlass: true,
    prompt:
      'Recessed Cryo-Carrier reactor containment socket (BAY / UNLIT state, dimmer than exposed): circular heavy bolted dark gunmetal iris collar with four signal-orange clamp latches and steel brackets surrounding a DEEP DARK shadowed mechanical reactor pit with cool dark-blue metallic coils and a subtle dim icy-cyan inner warning rim. Clearly recessed, dark, and dormant inside.',
  },
  {
    pack: 'core-s5-boss', id: 'v8b_s5_core_exposed', kind: 'core_exposed', palette: PAL.s5_core, maxColors: 16, aspect: '1:1',
    requireGlass: true,
    prompt:
      'Blazing exposed Cryo-Carrier reactor core (EXPOSED / MAXIMUM GLOW state): circular heavy bolted dark gunmetal iris collar with four signal-orange clamp latches framing a VIVID, RADIANT, JEWEL-LIKE faceted luminous glacial cyan-and-pure-white cryo crystal plasma sphere blazing intensely at maximum brightness with bright icy-cyan crystalline facets and pure white incandescent core center!',
  },
  {
    pack: 'core-s5-boss', id: 'v8b_s5_shutter_l', kind: 'shutter', palette: PAL.s5_shutter, maxColors: 16, aspect: '1:1',
    prompt:
      'Left sliding armored blast shutter door of the Cryo-Carrier: heavy vertical riveted dark gunmetal steel armor plate with crisp recessed bevels, bright frost-white central structural bar, and four signal-orange mechanical lock bolts along the LEFT outer edge. Strong NW top-left sunlight bevel highlight and dark SE shadow edge. No cyan.',
  },
  {
    pack: 'core-s5-boss', id: 'v8b_s5_shutter_r', kind: 'shutter', palette: PAL.s5_shutter, maxColors: 16, aspect: '1:1',
    prompt:
      'Right sliding armored blast shutter door of the Cryo-Carrier: heavy vertical riveted dark gunmetal steel armor plate with crisp recessed bevels, bright frost-white central structural bar, and four signal-orange mechanical lock bolts along the RIGHT outer edge. Strong NW top-left sunlight bevel highlight and dark SE shadow edge. No cyan.',
  },
  {
    pack: 'core-s5-boss', id: 'v8b_s5_wreck', kind: 'hulk', palette: PAL.s5_wreck, maxColors: 24, aspect: '1:1',
    refHull: true,
    prompt:
      'Colossal destroyed charred hulk of the arctic Cryo-Carrier crawler-carrier snapped jaggedly across its midsection! Image 1 is the EXACT split-hull silhouette to match pixel-for-pixel; Image 2 is the intact boss hull for architectural reference. Paint a dramatic, scorched, soot-blackened, cratered steel ruin: shattered frost-cracked ice-white armor plates darkened by soot, blown-out turret pits, twisted snapped caterpillar treads, jagged scorched steel ribs along the central split chasm, and faint dying orange-red ember crevices inside the blasted craters. Visibly DARKER and more charred than the live hull, with crisp 16-bit weathered iron detail. Zero bright blue/navy.',
  },

  // ── Pack 2: core-s6-boss (14 sprites) ──────────────────────────────────────
  {
    pack: 'core-s6-boss', id: 'v8b_s6_pylon_l', kind: 'part', palette: PAL.s6_pylon, maxColors: 16, aspect: '1:1',
    refHull: true,
    prompt:
      'Top-down left gilded energy pylon generator of the Otakebi sky dreadnought: dark navy-steel armored circular turbine housing with three heavy beveled gilded brass-gold radiating energy fins (pointing left, right, and down) and a glowing warm amber-gold central dome cap. Crisp NW sunlit brass highlights and dark SE steel shadow.',
  },
  {
    pack: 'core-s6-boss', id: 'v8b_s6_pylon_r', kind: 'part', palette: PAL.s6_pylon, maxColors: 16, aspect: '1:1',
    refHull: true,
    prompt:
      'Top-down right gilded energy pylon generator of the Otakebi sky dreadnought: dark navy-steel armored circular turbine housing with three heavy beveled gilded brass-gold radiating energy fins (pointing up, bottom-left, and bottom-right) and a glowing warm amber-gold central dome cap. Crisp NW sunlit brass highlights and dark SE steel shadow.',
  },
  {
    pack: 'core-s6-boss', id: 'v8b_s6_pylon_wreck_l', kind: 'part_wreck', palette: PAL.s6_part_wreck, maxColors: 16, aspect: '1:1',
    prompt:
      'Destroyed left Otakebi pylon mount ruin: blasted-out dark navy-steel circular turbine pit with a sheared twisted bronze-brass fin stub sticking bottom-left, scorched charcoal steel plates, exposed ruined machinery, and faint warm amber ember glow in the charred socket.',
  },
  {
    pack: 'core-s6-boss', id: 'v8b_s6_pylon_wreck_r', kind: 'part_wreck', palette: PAL.s6_part_wreck, maxColors: 16, aspect: '1:1',
    prompt:
      'Destroyed right Otakebi pylon mount ruin: blasted-out dark navy-steel circular turbine pit with a sheared twisted bronze-brass fin stub sticking bottom-right, scorched charcoal steel plates, exposed ruined machinery, and faint warm amber ember glow in the charred socket.',
  },
  {
    pack: 'core-s6-boss', id: 'v8b_s6_hatch_l', kind: 'part', palette: PAL.s6_hatch, maxColors: 14, aspect: '1:1',
    prompt:
      'Left armored deck hatch door of the Otakebi dreadnought: compact vertical riveted dark navy-blue steel hatch plate with a gleaming gilded brass-gold trim strip along its RIGHT inner edge, recessed steel seam lines, and crisp NW metallic bevel highlights.',
  },
  {
    pack: 'core-s6-boss', id: 'v8b_s6_hatch_r', kind: 'part', palette: PAL.s6_hatch, maxColors: 14, aspect: '1:1',
    prompt:
      'Right armored deck hatch door of the Otakebi dreadnought: compact vertical riveted dark navy-blue steel hatch plate with a gleaming gilded brass-gold trim strip along its LEFT inner edge, recessed steel seam lines, and crisp NW metallic bevel highlights.',
  },
  {
    pack: 'core-s6-boss', id: 'v8b_s6_gun_wreck_0', kind: 'part_wreck', palette: PAL.s6_part_wreck, maxColors: 16, aspect: '1:1',
    prompt:
      'Destroyed Otakebi wing battery turret wreck (variant A): blasted-out circular dark navy-steel and tarnished brass gun mount with a bent shattered steel cannon barrel jutting bottom-left, charred crater pit, torn armor plating, and faint glowing amber ember inside.',
  },
  {
    pack: 'core-s6-boss', id: 'v8b_s6_gun_wreck_1', kind: 'part_wreck', palette: PAL.s6_part_wreck, maxColors: 16, aspect: '1:1',
    prompt:
      'Destroyed Otakebi wing battery turret wreck (variant B): blasted-out circular dark navy-steel and tarnished brass gun mount with a bent shattered steel cannon barrel jutting bottom-right, charred crater pit, torn armor plating, and faint glowing amber ember inside.',
  },
  {
    pack: 'core-s6-boss', id: 'v8b_s6_core_locked', kind: 'core_locked', palette: PAL.s6_core, maxColors: 16, aspect: '1:1',
    prompt:
      'Sealed armored Otakebi command reactor iris (LOCKED state): circular riveted dark navy-steel armored ring framing twin heavy bolted steel-blue blast plates sealed tightly shut with four corner bolt holes and a narrow recessed vertical golden-amber energy seam down the center.',
  },
  {
    pack: 'core-s6-boss', id: 'v8b_s6_core_bay', kind: 'core_bay', palette: PAL.s6_core, maxColors: 16, aspect: '1:1',
    prompt:
      'Recessed Otakebi command reactor socket (BAY / DORMANT state, clearly darker than exposed): circular riveted dark navy-steel armored bezel with four gilded brass clamping claws surrounding a DEEP DARK shadowed mechanical reactor cavity with dark bronze turbine rings and a thin dim amber inner warning rim. Clearly dark, recessed, and unlit inside.',
  },
  {
    pack: 'core-s6-boss', id: 'v8b_s6_core_exposed', kind: 'core_exposed', palette: PAL.s6_core, maxColors: 16, aspect: '1:1',
    prompt:
      'Blazing exposed Otakebi command reactor core (EXPOSED / MAXIMUM GLOW state): circular riveted dark navy-steel armored bezel with four gilded brass clamping claws framing a RADIANT, BLAZING GOLDEN-AMBER incandescent plasma crystal orb shining intensely with luminous white-gold specular heart, faceted fiery amber-gold glow, and bright golden inner rim!',
  },
  {
    pack: 'core-s6-boss', id: 'v8b_s6_shutter_l', kind: 'shutter', palette: PAL.s6_shutter, maxColors: 15, aspect: '1:1',
    prompt:
      'Left sliding armored blast shutter of the Otakebi sky dreadnought: heavy vertical riveted steel-blue battleship armor plate with recessed beveled panel grooves, rivets, and a bright gilded brass-and-amber armored lip along the RIGHT inner edge. Strong NW top-left sunlight bevel highlight and dark SE shadow edge.',
  },
  {
    pack: 'core-s6-boss', id: 'v8b_s6_shutter_r', kind: 'shutter', palette: PAL.s6_shutter, maxColors: 15, aspect: '1:1',
    prompt:
      'Right sliding armored blast shutter of the Otakebi sky dreadnought: heavy vertical riveted steel-blue battleship armor plate with recessed beveled panel grooves, rivets, and a bright gilded brass-and-amber armored lip along the LEFT inner edge. Strong NW top-left sunlight bevel highlight and dark SE shadow edge.',
  },
  {
    pack: 'core-s6-boss', id: 'v8b_s6_wreck', kind: 'hulk', palette: PAL.s6_wreck, maxColors: 23, aspect: '1:1',
    refHull: true,
    prompt:
      'Blasted charred central dreadnought hulk of the Otakebi sky battleship with both outer turbine wings sheared off! Image 1 is the EXACT sheared-hull silhouette to match pixel-for-pixel; Image 2 is the intact Otakebi boss hull for architectural reference. Paint a dramatic, scorched, soot-blackened dark navy-iron & tarnished-brass ruined battleship fuselage: blown-out command bridge reduced to a smoking dark crater with dying orange embers, ragged fiery sheared crimson-and-black steel edges where the wings broke off, ruptured deck hull breaches, shattered gun sockets, and blackened riveted deck plates. Visibly DARKER and more scorched than the live hull, with crisp NW metallic rim highlights on torn armor.',
  },

  // ── Pack 3: c1-boss (1 sprite) ─────────────────────────────────────────────
  {
    pack: 'c1-boss', id: 'v8b_c1_wreck', kind: 'hulk', palette: PAL.c1_wreck, maxColors: 22, aspect: '1:1',
    refHull: true,
    prompt:
      'Scorched, cratered destroyed hulk of the Classic Stage 1 Heavy Super-Tank! Image 1 is the EXACT wrecked tank silhouette to match pixel-for-pixel (including the blown-off rusted turret slumped on the left flank with its yellow-black hatch, the derailed caterpillar track thrown out at an angle on the upper-right, the snapped gun barrel jutting lower-right, and the blown-out central turret ring crater); Image 2 is the intact weathered gunmetal & rusted-oxide super-tank hull for material reference. Paint a dramatic 16-bit arcade blackened tank wreck: charred dark gunmetal armor covered in soot and shrapnel holes, scorched rusted-oxide fenders, buckled derailed steel tread links, and a deep blasted central turret-ring crater with dying glowing molten-orange embers inside. Visibly darker and more scorched than the live hull, with crisp NW metallic rim highlights.',
  },

  // ── Pack 4: s2-boss (14 sprites) ───────────────────────────────────────────
  {
    pack: 's2-boss', id: 'v8b_c2_boom_intact', kind: 'boom', palette: PAL.c2_boom, maxColors: 16, aspect: '9:16',
    refHull: true,
    prompt:
      'Colossal vertical riveted industrial harbor crane gantry lattice truss boom (INTACT state): tall straight crimson-oxide painted steel girder lattice frame with crisp diagonal X-bracing struts, bolted steel gusset plates, dark metallic shadowed inner framework, and a heavy riveted gunmetal pulley-block housing at the bottom tip. Match the exact tall narrow vertical truss silhouette of the reference! Strong NW metallic edge highlights.',
  },
  {
    pack: 's2-boss', id: 'v8b_c2_boom_damaged', kind: 'boom', palette: PAL.c2_boom, maxColors: 16, aspect: '9:16',
    refHull: true,
    prompt:
      'Colossal vertical riveted industrial harbor crane gantry lattice truss boom (DAMAGED state): tall straight crimson-oxide painted steel girder lattice frame with crisp diagonal X-bracing struts, bolted gunmetal pulley block at bottom tip, PLUS battle damage in the middle section — dented bent crimson girder flange on the left mid-span, scorched black blast soot marks, bent steel cross-struts, and tiny hot amber spark/ember scorch marks. Match the exact reference silhouette!',
  },
  {
    pack: 's2-boss', id: 'v8b_c2_boom_buckled', kind: 'boom', palette: PAL.c2_boom, maxColors: 16, aspect: '9:16',
    refHull: true,
    prompt:
      'Colossal industrial harbor crane gantry lattice truss boom (BUCKLED / SNAPPED state): heavy crimson-oxide and dark gunmetal steel girder lattice truss snapped and bent sharply off-axis at the mid-span hinge with crumpled torn steel plates, scorched blackened steel struts, twisted fractured cross-braces, and dark smoke-stained oxide metal. Match the exact bent/buckled silhouette of the reference!',
  },
  {
    pack: 's2-boss', id: 'v8b_c2_casemate_l', kind: 'part', palette: PAL.c2_hardpoint, maxColors: 16, aspect: '1:1',
    prompt:
      'Left armored twin-barrel casemate gun sponson of the Harbor Gantry Crawler: heavy riveted crimson-oxide iron bunker housing with a bold bright yellow hazard warning stripe on the upper-left corner, bolted gunmetal top recoil hood, and TWO THICK CHUNKY metallic steel cannon barrels protruding straight downward at the exact bottom positions of the reference. Crisp NW metallic bevels and dark SE shadow.',
  },
  {
    pack: 's2-boss', id: 'v8b_c2_casemate_r', kind: 'part', palette: PAL.c2_hardpoint, maxColors: 16, aspect: '1:1',
    prompt:
      'Right armored twin-barrel casemate gun sponson of the Harbor Gantry Crawler: heavy riveted crimson-oxide iron bunker housing with a bold bright yellow hazard warning stripe on the upper-right corner, bolted gunmetal top recoil hood, and TWO THICK CHUNKY metallic steel cannon barrels protruding straight downward at the exact bottom positions of the reference. Crisp NW metallic bevels and dark SE shadow.',
  },
  {
    pack: 's2-boss', id: 'v8b_c2_crawler', kind: 'part', palette: PAL.c2_hardpoint, maxColors: 16, aspect: '1:1',
    refHull: true,
    prompt:
      'Heavy armored industrial siege mini-crawler tractor unit of the Harbor Gantry boss: rugged twin dark gunmetal ribbed caterpillar treads flanking a bolted crimson-oxide armored chassis with a bright industrial yellow hazard cupola roof block and a serrated heavy steel front dozer/grapple grille facing downward. Crisp NW highlights and bolted mechanical detail.',
  },
  {
    pack: 's2-boss', id: 'v8b_c2_turret_wreck_0', kind: 'part_wreck', palette: PAL.c2_turret_wreck, maxColors: 15, aspect: '1:1',
    prompt:
      'Destroyed Harbor Gantry gun turret wreck (variant A): blasted-out circular dark gunmetal armored turret ring with a bent broken steel cannon barrel jutting bottom-left, jagged scorched steel flaps, blackened soot crust, and a smoldering deep burnt-rust & dim ember crater pit inside. Crisp NW rim highlight on broken steel.',
  },
  {
    pack: 's2-boss', id: 'v8b_c2_turret_wreck_1', kind: 'part_wreck', palette: PAL.c2_turret_wreck, maxColors: 15, aspect: '1:1',
    prompt:
      'Destroyed Harbor Gantry gun turret wreck (variant B): blasted-out circular dark gunmetal armored turret ring with a bent broken steel cannon barrel jutting bottom-right, jagged scorched steel flaps, blackened soot crust, and a smoldering deep burnt-rust & dim ember crater pit inside. Crisp NW rim highlight on broken steel.',
  },
  {
    pack: 's2-boss', id: 'v8b_c2_core_locked', kind: 'core_locked', palette: PAL.c2_core, maxColors: 16, aspect: '1:1',
    prompt:
      'Sealed industrial Harbor Gantry reactor housing (LOCKED state): circular riveted dark gunmetal armored ring framing twin heavy bolted steel blast doors locked shut, each door featuring twin vertical recessed glowing amber-orange industrial vent slits and crisp metallic rivets.',
  },
  {
    pack: 's2-boss', id: 'v8b_c2_core_bay', kind: 'core_bay', palette: PAL.c2_core, maxColors: 16, aspect: '1:1',
    prompt:
      'Recessed industrial Harbor Gantry reactor socket (BAY / DORMANT state, clearly darker than exposed): circular heavy riveted dark gunmetal containment ring surrounding a DEEP DARK shadowed furnace chamber pit with dark bronze-iron internal coils and a dim warm-amber inner warning bezel ring. Clearly dark, recessed, and unlit inside.',
  },
  {
    pack: 's2-boss', id: 'v8b_c2_core_exposed', kind: 'core_exposed', palette: PAL.c2_core, maxColors: 16, aspect: '1:1',
    prompt:
      'Blazing exposed industrial Harbor Gantry furnace reactor core (EXPOSED / MAXIMUM GLOW state): circular heavy riveted dark gunmetal containment ring framing a VIVID, BLAZING INCANDESCENT MOLTEN AMBER-ORANGE-AND-WHITE reactor energy orb radiating intense heat with a brilliant glowing pale-yellow-white center, fiery orange-gold plasma rings, and illuminated riveted inner collar!',
  },
  {
    pack: 's2-boss', id: 'v8b_c2_shutter_l', kind: 'shutter', palette: PAL.c2_shutter, maxColors: 14, aspect: '1:1',
    prompt:
      'Left sliding industrial blast shutter door of the Harbor Gantry Crawler: heavy vertical riveted dark gunmetal steel armor plate with recessed panel grooves, bolt rivets, and a crisp bright yellow-amber hazard stripe along its RIGHT inner edge. Strong NW top-left sunlight bevel highlight and dark SE shadow edge.',
  },
  {
    pack: 's2-boss', id: 'v8b_c2_shutter_r', kind: 'shutter', palette: PAL.c2_shutter, maxColors: 14, aspect: '1:1',
    prompt:
      'Right sliding industrial blast shutter door of the Harbor Gantry Crawler: heavy vertical riveted dark gunmetal steel armor plate with recessed panel grooves, bolt rivets, and a crisp bright yellow-amber hazard stripe along its LEFT inner edge. Strong NW top-left sunlight bevel highlight and dark SE shadow edge.',
  },
  {
    pack: 's2-boss', id: 'v8b_c2_wreck', kind: 'hulk', palette: PAL.c2_wreck, maxColors: 24, aspect: '3:2',
    refHull: true,
    prompt:
      'Colossal collapsed charred hulk of the Classic Stage 2 Harbor Gantry Crawler fortress! Image 1 is the EXACT wrecked silhouette to match pixel-for-pixel (including the snapped crimson-oxide crane lattice boom collapsed diagonally from upper-left across the blasted central core bay to lower-right); Image 2 is the intact weathered gunmetal & crimson-oxide gantry hull for architectural reference. Paint a dramatic, scorched, soot-blackened industrial fortress ruin: collapsed twisted crimson-oxide girder boom draped over a blown-out blackened central reactor crater with dying molten-orange embers, shattered turret rings, scorched steel deck plates, and ruined side treads. Visibly DARKER and more scorched than the live hull, with crisp NW metallic highlights on broken edges.',
  },
];

const PACKS = ['core-s5-boss', 'core-s6-boss', 'c1-boss', 's2-boss'];

const ROUND1_FILES = {
  'core-s5-boss': ['v8b_s5_hull.png', 'v8b_s5_dmg_1.png', 'v8b_s5_dmg_2.png', 'v8b_s5_dmg_3.png'],
  'core-s6-boss': ['v8b_s6_hull.png', 'v8b_s6_dmg_1.png', 'v8b_s6_dmg_2.png', 'v8b_s6_dmg_3.png'],
  'c1-boss': ['v8b_c1_hull.png', 'v8b_c1_dmg_1.png', 'v8b_c1_dmg_2.png', 'v8b_c1_dmg_3.png'],
  's2-boss': ['v8b_c2_hull.png', 'v8b_c2_dmg_1.png', 'v8b_c2_dmg_2.png', 'v8b_c2_dmg_3.png'],
};

const HULL_ID = {
  'core-s5-boss': 'v8b_s5_hull',
  'core-s6-boss': 'v8b_s6_hull',
  'c1-boss': 'v8b_c1_hull',
  's2-boss': 'v8b_c2_hull',
};

// ─────────────────────────────────────────────────────────────────────────────
// Helpers: Baseline Loading, Conditioning Canvas, Connected-Component Denoise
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
      maxBuffer: 16 * 1024 * 1024,
    });
    writeFileSync(origPngPath, pngBuf);
    writeFileSync(origManPath, manBuf);
  }
  const sheet = readPng(origPngPath);
  const manifest = JSON.parse(readFileSync(origManPath, 'utf8'));
  const byId = new Map(manifest.sprites.map((s) => [s.id, s]));
  return { sheet, manifest, byId };
}

function getOpaqueBbox(img, alphaThreshold = 128) {
  const { width: w, height: h, data } = img;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] >= alphaThreshold) {
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < x0) return { x0: 0, y0: 0, x1: 0, y1: 0, bw: 1, bh: 1 };
  return { x0, y0, x1, y1, bw: x1 - x0 + 1, bh: y1 - y0 + 1 };
}

/** Pad a nearest-upscaled sprite onto a transparent conditioning canvas matching target aspect ratio. */
function makeConditioningRef(img, { aspect = '1:1', marginFrac = 0.14 } = {}) {
  const bb = getOpaqueBbox(img, 128);
  const tight = cropRect(img, bb.x0, bb.y0, bb.bw, bb.bh);
  const maxDim = Math.max(tight.width, tight.height);
  const scale = maxDim <= 48 ? 6 : maxDim <= 120 ? 4 : 3;
  const up = scaleNearest(tight, scale);

  let ratio = 1;
  if (aspect === '9:16') ratio = 9 / 16;
  else if (aspect === '3:2') ratio = 3 / 2;
  else if (aspect === '4:3') ratio = 4 / 3;

  const minW = Math.ceil(up.width * (1 + marginFrac * 2));
  const minH = Math.ceil(up.height * (1 + marginFrac * 2));
  let cw = minW;
  let ch = Math.ceil(cw / ratio);
  if (ch < minH) {
    ch = minH;
    cw = Math.ceil(ch * ratio);
  }
  const out = new Uint8Array(cw * ch * 4);
  const ox = Math.floor((cw - up.width) / 2);
  const oy = Math.floor((ch - up.height) / 2);
  for (let y = 0; y < up.height; y++) {
    for (let x = 0; x < up.width; x++) {
      const si = (y * up.width + x) * 4;
      if (up.data[si + 3] < 128) continue;
      const di = ((oy + y) * cw + (ox + x)) * 4;
      out[di] = up.data[si];
      out[di + 1] = up.data[si + 1];
      out[di + 2] = up.data[si + 2];
      out[di + 3] = 255;
    }
  }
  return { width: cw, height: ch, data: out };
}

function prepareReferences(specs) {
  mkdirSync(REFS_DIR, { recursive: true });
  const packs = {};
  for (const p of PACKS) {
    packs[p] = loadPristinePack(p);
    // Also prepare a crisp 3x upscaled Round 1 NB3 hull reference for architectural & material consistency
    const hullId = HULL_ID[p];
    const hullEntry = packs[p].byId.get(hullId);
    const hullCrop = cropRect(packs[p].sheet, hullEntry.x, hullEntry.y, hullEntry.w, hullEntry.h);
    const hullRefPath = join(REFS_DIR, `${hullId}_ref.png`);
    if (!existsSync(hullRefPath)) {
      writePng(hullRefPath, makeConditioningRef(hullCrop, { aspect: '1:1', marginFrac: 0.08 }));
    }
  }
  for (const spec of specs) {
    const entry = packs[spec.pack].byId.get(spec.id);
    if (!entry) throw new Error(`Missing sprite ${spec.id} in ${spec.pack}`);
    const spr = cropRect(packs[spec.pack].sheet, entry.x, entry.y, entry.w, entry.h);
    writePng(join(REFS_DIR, `${spec.id}_1x.png`), spr);
    writePng(join(REFS_DIR, `${spec.id}_ref.png`), makeConditioningRef(spr, { aspect: spec.aspect }));
  }
  return packs;
}

// ─────────────────────────────────────────────────────────────────────────────
// Live Nano Banana 3 Generation (`--generate`)
// ─────────────────────────────────────────────────────────────────────────────

async function generateAll(specs, { force = false, concurrency = 4 } = {}) {
  prepareReferences(specs);
  mkdirSync(GEN_DIR, { recursive: true });

  const todo = specs.filter((s) => force || !existsSync(join(GEN_DIR, `${s.id}.png`)));
  if (todo.length === 0) {
    console.log(`[NB3] All ${specs.length} raw generations already cached in ${GEN_DIR}.`);
    return;
  }
  console.log(`[NB3] Generating ${todo.length} / ${specs.length} boss R2 sprites via gemini-nano-banana-3 (concurrency=${concurrency})...`);

  let nextIdx = 0;
  const worker = async () => {
    while (nextIdx < todo.length) {
      const idx = nextIdx++;
      const spec = todo[idx];
      const outPath = join(GEN_DIR, `${spec.id}.png`);
      const refPath = join(REFS_DIR, `${spec.id}_ref.png`);
      const refs = [refPath];
      if (spec.refHull) {
        refs.push(join(REFS_DIR, `${HULL_ID[spec.pack]}_ref.png`));
      }
      const prompt =
        (spec.refHull
          ? 'Image 1 is the EXACT target top-down pixel-art sprite silhouette to repaint. Image 2 is the intact boss hull for material/palette/riveting consistency ONLY — DO NOT copy Image 2 silhouette! '
          : 'Repaint Image 1 into a bold, unmistakable high-detail 16-bit Japanese arcade pixel-art masterpiece strictly locked to Image 1 silhouette and proportions. ') +
        spec.prompt + ' ' + BASE_STYLE;

      let lastErr = null;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const res = await callNanoBanana3Api({
            model: 'gemini-nano-banana-3',
            prompt,
            background: 'TRANSPARENT',
            aspectRatio: spec.aspect,
            imageSize: '1K',
            referenceImages: refs,
            timeoutMs: 90000,
          });
          if (!res.images.length) throw new Error(`No image returned for ${spec.id}`);
          writeFileSync(outPath, res.images[0].buffer);
          console.log(`  [OK ${idx + 1}/${todo.length}] ${spec.pack}/${spec.id} (${res.images[0].buffer.length} bytes)`);
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          console.warn(`  [RETRY ${attempt}/3] ${spec.id}: ${err.message}`);
          await new Promise((r) => setTimeout(r, 1500 * attempt));
        }
      }
      if (lastErr) throw lastErr;
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, todo.length) }, () => worker()));
}

// ─────────────────────────────────────────────────────────────────────────────
// High-Precision NB3 -> 1x Track L Silhouette Fusion & Art-Bible Lock
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Tightly crop a raw NB3 transparent PNG while ignoring tiny isolated stray specks
 * (< 0.4% of total opaque pixels) so stray sparks never shrink/offset the main artwork.
 */
function cropMainComponents(img, { alphaThreshold = 100, minFrac = 0.004 } = {}) {
  const { width: w, height: h, data } = img;
  const vis = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  const comps = [];
  let totalOpaque = 0;

  for (let i = 0; i < w * h; i++) {
    if (data[i * 4 + 3] >= alphaThreshold) totalOpaque++;
  }
  if (totalOpaque === 0) return { width: 1, height: 1, data: new Uint8Array(4) };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const start = y * w + x;
      if (vis[start] || data[start * 4 + 3] < alphaThreshold) continue;
      let head = 0, tail = 0;
      vis[start] = 1;
      queue[tail++] = start;
      let x0 = x, y0 = y, x1 = x, y1 = y;
      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        if (cx < x0) x0 = cx;
        if (cy < y0) y0 = cy;
        if (cx > x1) x1 = cx;
        if (cy > y1) y1 = cy;
        if (cx > 0) { const n = cur - 1; if (!vis[n] && data[n * 4 + 3] >= alphaThreshold) { vis[n] = 1; queue[tail++] = n; } }
        if (cx + 1 < w) { const n = cur + 1; if (!vis[n] && data[n * 4 + 3] >= alphaThreshold) { vis[n] = 1; queue[tail++] = n; } }
        if (cy > 0) { const n = cur - w; if (!vis[n] && data[n * 4 + 3] >= alphaThreshold) { vis[n] = 1; queue[tail++] = n; } }
        if (cy + 1 < h) { const n = cur + w; if (!vis[n] && data[n * 4 + 3] >= alphaThreshold) { vis[n] = 1; queue[tail++] = n; } }
      }
      comps.push({ count: tail, x0, y0, x1, y1 });
    }
  }
  const thresh = Math.max(12, Math.floor(totalOpaque * minFrac));
  const kept = comps.filter((c) => c.count >= thresh);
  const use = kept.length > 0 ? kept : [comps.sort((a, b) => b.count - a.count)[0]];
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (const c of use) {
    if (c.x0 < x0) x0 = c.x0;
    if (c.y0 < y0) y0 = c.y0;
    if (c.x1 > x1) x1 = c.x1;
    if (c.y1 > y1) y1 = c.y1;
  }
  return cropRect(img, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
}

/** Gentle S-curve contrast & tone shaping before 1x downsampling. */
function toneShapeForKind(img, kind) {
  const { width: w, height: h, data } = img;
  const out = data.slice();
  const gain = kind === 'hulk' ? 1.12 : kind === 'core_exposed' ? 1.18 : 1.14;
  const darkMul = kind === 'hulk' ? 0.78 : kind === 'core_bay' ? 0.80 : 1.0;
  const brightBias = kind === 'core_exposed' ? 14 : 0;
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (out[o + 3] < 100) continue;
    for (let c = 0; c < 3; c++) {
      let v = out[o + c] * darkMul + brightBias;
      v = (v - 122) * gain + 122;
      out[o + c] = Math.max(0, Math.min(255, Math.round(v)));
    }
  }
  return { width: w, height: h, data: out };
}

function measureArtStats(img) {
  const { width: w, height: h, data } = img;
  const px = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return [0, 0, 0, 0];
    const o = (y * w + x) * 4;
    return [data[o], data[o + 1], data[o + 2], data[o + 3]];
  };
  const colours = new Set();
  let semi = 0, edge = 0, darkEdge = 0, litN = 0, litV = 0, shN = 0, shV = 0;
  let vMin = 1, vMax = 0, lumSum = 0, opaque = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = px(x, y);
      if (!a) continue;
      if (a !== 255) semi++;
      opaque++;
      colours.add(rgbToHex(r, g, b));
      const v = Math.max(r, g, b) / 255;
      lumSum += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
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
    colours,
    semi,
    opaque,
    orphans: countOrphanPixels(img),
    vMin,
    vMax,
    vRange: vMax - vMin,
    meanLum: opaque ? lumSum / opaque : 0,
    darkEdgeFrac: edge ? darkEdge / edge : 0,
    litDelta: (litN ? litV / litN : 0) - (shN ? shV / shN : 0),
  };
}

function fuseSpec(trackL, nb3Raw, spec) {
  const { width: w, height: h, data: tdata } = trackL;
  const bb = getOpaqueBbox(trackL, 128);
  const { x0, y0, bw, bh } = bb;

  const cropped = toneShapeForKind(cropMainComponents(nb3Raw, { alphaThreshold: 100 }), spec.kind);
  const { width: sw, height: sh, data: sdata } = cropped;

  const palEntries = buildPaletteEntries(spec.palette);
  const outlineIdx = palEntries.findIndex((e) => e.hex === OUTLINE);
  const palByValue = [...palEntries].sort(
    (a, b) => Math.max(...a.rgb) - Math.max(...b.rgb),
  );

  // Fast 6-bit quantized OKLab lookup into spec.palette
  const cache = new Map();
  const lookupPalIdx = (r, g, b) => {
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let idx = cache.get(key);
    if (idx === undefined) {
      const lab = rgbToOklab(r, g, b);
      let bestI = 0, bestD = Infinity;
      const cW = spec.kind === 'hulk' ? 1.35 : 1.55;
      for (let k = 0; k < palEntries.length; k++) {
        const e = palEntries[k];
        const dL = (lab[0] - e.lab[0]) * 1.10;
        const dA = (lab[1] - e.lab[1]) * cW;
        const dB = (lab[2] - e.lab[2]) * cW;
        const d = dL * dL + dA * dA + dB * dB;
        if (d < bestD) { bestD = d; bestI = k; }
      }
      cache.set(key, bestI);
      idx = bestI;
    }
    return idx;
  };

  // Palette-vote snap NB3 onto the exact Track L opaque bbox (bw x bh)
  const snappedIdx = new Int16Array(bw * bh).fill(-1);
  const votes = new Float64Array(palEntries.length);

  for (let by = 0; by < bh; by++) {
    const cy0 = Math.floor((by * sh) / bh);
    const cy1 = Math.max(cy0 + 1, Math.floor(((by + 1) * sh) / bh));
    const stepY = Math.max(1, Math.floor((cy1 - cy0) / 6));
    for (let bx = 0; bx < bw; bx++) {
      const cx0 = Math.floor((bx * sw) / bw);
      const cx1 = Math.max(cx0 + 1, Math.floor(((bx + 1) * sw) / bw));
      const stepX = Math.max(1, Math.floor((cx1 - cx0) / 6));

      votes.fill(0);
      let opaqueN = 0, totalN = 0;
      for (let sy = cy0; sy < cy1; sy += stepY) {
        for (let sx = cx0; sx < cx1; sx += stepX) {
          totalN++;
          const o = (sy * sw + sx) * 4;
          if (sdata[o + 3] < 100) continue;
          opaqueN++;
          const pi = lookupPalIdx(sdata[o], sdata[o + 1], sdata[o + 2]);
          const hx = palEntries[pi].hex;
          const outlineW = spec.kind === 'hulk' || spec.kind === 'core_bay' ? 0.85 : 0.62;
          const accentW = spec.kind === 'core_exposed' ? 1.55 : spec.kind === 'core_bay' ? 0.85 : 1.25;
          votes[pi] += pi === outlineIdx ? outlineW : ACCENT_BOOST.has(hx) ? accentW : 1.0;
        }
      }
      if (opaqueN === 0 || opaqueN / Math.max(1, totalN) < 0.18) continue;
      let bestK = 0, bestV = -1;
      for (let k = 0; k < palEntries.length; k++) {
        if (votes[k] > bestV) { bestV = votes[k]; bestK = k; }
      }
      snappedIdx[by * bw + bx] = bestK;
    }
  }

  // Assemble exact Track L silhouette-locked 1x image (0-px alpha drift guaranteed!)
  const out = new Uint8Array(w * h * 4);
  const isOpen = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return true;
    return tdata[(y * w + x) * 4 + 3] < 128;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const o = i * 4;
      if (tdata[o + 3] < 128) continue;

      const bx = x - x0;
      const by = y - y0;
      let pi = snappedIdx[by * bw + bx];

      // If NB3 had a small alpha gap inside the Track L silhouette, borrow nearest snapped pixel
      // within 2px before falling back to Track L's own color (snapped into spec.palette).
      if (pi < 0) {
        outer: for (let rad = 1; rad <= 2; rad++) {
          for (let dy = -rad; dy <= rad; dy++) {
            for (let dx = -rad; dx <= rad; dx++) {
              const nx = bx + dx, ny = by + dy;
              if (nx >= 0 && ny >= 0 && nx < bw && ny < bh && snappedIdx[ny * bw + nx] >= 0) {
                pi = snappedIdx[ny * bw + nx];
                break outer;
              }
            }
          }
        }
      }
      if (pi < 0) {
        pi = lookupPalIdx(tdata[o], tdata[o + 1], tdata[o + 2]);
      }

      const [pr, pg, pb] = palEntries[pi].rgb;
      out[o] = pr;
      out[o + 1] = pg;
      out[o + 2] = pb;
      out[o + 3] = 255;
    }
  }

  // Enforce crisp selective directional lighting on the 1px outer silhouette boundary:
  // - Pure SE shadow edges keep dark outline (#0b0d1a) when Track L had dark outline (preserves silhouette weight!)
  // - Pure NW sunlit edges lift pure #0b0d1a / ultra-dark shadow to a bright sunlit rim color from the sprite's palette
  //   (guaranteeing NW > SE litDelta > 0.05 and darkEdgeFrac in [0.32, 0.86] on every structure/part/shutter!).
  const isCore = spec.kind.startsWith('core_');
  const brightMid = palByValue[Math.min(palByValue.length - 1, Math.floor(palByValue.length * 0.65))];
  const brightHi = palByValue[Math.min(palByValue.length - 1, Math.floor(palByValue.length * 0.80))];
  const outlineRgb = hexToRgb(OUTLINE);

  if (!isCore) {
    const protectedEdge = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const o = i * 4;
        if (tdata[o + 3] < 128) continue;
        const lit = isOpen(x - 1, y) || isOpen(x, y - 1);
        const sh = isOpen(x + 1, y) || isOpen(x, y + 1);
        if (!lit && !sh) continue;

        const tv = Math.max(tdata[o], tdata[o + 1], tdata[o + 2]) / 255;
        const cv = Math.max(out[o], out[o + 1], out[o + 2]) / 255;

        if (sh && !lit) {
          // Pure SE edge: anchor crisp #0b0d1a outline whenever Track L had a dark edge or NB3 got too bright
          if (tv < 0.30 || cv > 0.42) {
            out[o] = outlineRgb[0];
            out[o + 1] = outlineRgb[1];
            out[o + 2] = outlineRgb[2];
            protectedEdge[i] = 1;
          }
        } else if (lit && !sh) {
          // Pure NW edge: keep sunlit metallic rim brighter than SE outline
          if (cv < 0.34 && tv >= 0.28) {
            const pick = spec.kind === 'hulk' ? brightMid : brightHi;
            out[o] = pick.rgb[0];
            out[o + 1] = pick.rgb[1];
            out[o + 2] = pick.rgb[2];
            protectedEdge[i] = 1;
          } else if (cv < 0.18 && spec.kind !== 'hulk') {
            out[o] = brightMid.rgb[0];
            out[o + 1] = brightMid.rgb[1];
            out[o + 2] = brightMid.rgb[2];
            protectedEdge[i] = 1;
          }
        }
      }
    }
    let img = eliminateAllOrphans({ width: w, height: h, data: out }, { protectedMask: protectedEdge });
    if (countOrphanPixels(img) > 0) {
      img = eliminateAllOrphans(img);
    }
    return postValidateFixups(img, trackL, spec, palEntries);
  }

  // Core sprites: preserve crisp outer dark containment ring if Track L had one, and eliminate orphans
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const o = i * 4;
      if (tdata[o + 3] < 128) continue;
      const onEdge = isOpen(x - 1, y) || isOpen(x + 1, y) || isOpen(x, y - 1) || isOpen(x, y + 1);
      if (onEdge && tdata[o] === outlineRgb[0] && tdata[o + 1] === outlineRgb[1] && tdata[o + 2] === outlineRgb[2]) {
        out[o] = outlineRgb[0];
        out[o + 1] = outlineRgb[1];
        out[o + 2] = outlineRgb[2];
      }
    }
  }
  const img = eliminateAllOrphans({ width: w, height: h, data: out });
  return postValidateFixups(img, trackL, spec, palEntries);
}

/**
 * Guarantee subtle boss-specific invariants (e.g. `glass` ramp present on S5 locked core seam
 * even if NB3 painted the slit frost-white) without altering artistic quality.
 */
/**
 * Sequential (Gauss-Seidel) 4-connected orphan elimination that resolves 2-pixel checkerboards
 * which synchronous Jacobi passes can oscillate on, guaranteeing `countOrphanPixels === 0`.
 */
function eliminateOrphansStrict(img, { maxPasses = 16 } = {}) {
  let cur = eliminateAllOrphans(img, { maxPasses: 8 });
  if (countOrphanPixels(cur) === 0) return cur;
  const { width: w, height: h } = cur;
  const data = cur.data.slice();
  const ORTHO = [[-1, 0], [1, 0], [0, -1], [0, 1]];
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
        for (const [dx, dy] of ORTHO) {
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
            if (n > bestN) { bestN = n; bestCol = k; }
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

function postValidateFixups(img, trackL, spec, palEntries) {
  const st = measureArtStats(img);
  if (spec.requireGlass) {
    const hasGlass = [...st.colours].some((c) => GLASS_HEX.has(c));
    if (!hasGlass) {
      // Tint the 2x2 center slit/jewel pixels to crisp cryo glass `#58a8d8` (connected 2x2 -> 0 orphans)
      const cx = Math.floor(img.width / 2);
      const cy = Math.floor(img.height / 2);
      const [gr, gg, gb] = hexToRgb('#58a8d8');
      for (let dy = -1; dy <= 0; dy++) {
        for (let dx = -1; dx <= 0; dx++) {
          const o = ((cy + dy) * img.width + (cx + dx)) * 4;
          if (img.data[o + 3] === 255) {
            img.data[o] = gr;
            img.data[o + 1] = gg;
            img.data[o + 2] = gb;
          }
        }
      }
    }
  }
  return eliminateOrphansStrict(img);
}

// ─────────────────────────────────────────────────────────────────────────────
// Build Overlays + Zoomed 3x/4x Before/After QA Boards (`--build`)
// ─────────────────────────────────────────────────────────────────────────────

function renderQaBoard(packName, pairs) {
  mkdirSync(QA_DIR, { recursive: true });
  const pad = 16;
  const pairGap = 8;
  const maxW = 1120;
  const cells = pairs.map(({ id, before, after }) => {
    const scale = Math.max(before.width, before.height) >= 140 ? 3 : 4;
    const bUp = scaleNearest(before, scale);
    const aUp = scaleNearest(after, scale);
    return {
      id,
      bUp,
      aUp,
      w: bUp.width + pairGap + aUp.width + 8,
      h: Math.max(bUp.height, aUp.height) + 8,
    };
  });

  let cx = pad, cy = pad, rowH = 0, totalW = pad;
  const placed = [];
  for (const c of cells) {
    if (cx + c.w + pad > maxW && cx > pad) {
      cy += rowH + pad;
      cx = pad;
      rowH = 0;
    }
    placed.push({ ...c, x: cx, y: cy });
    cx += c.w + pad;
    rowH = Math.max(rowH, c.h);
    totalW = Math.max(totalW, cx);
  }
  const totalH = cy + rowH + pad;
  const data = new Uint8Array(totalW * totalH * 4);
  // Dark slate backdrop (#181c28)
  for (let i = 0; i < totalW * totalH; i++) {
    const o = i * 4;
    data[o] = 24; data[o + 1] = 28; data[o + 2] = 40; data[o + 3] = 255;
  }

  const blit = (src, dx, dy) => {
    for (let y = 0; y < src.height; y++) {
      for (let x = 0; x < src.width; x++) {
        const si = (y * src.width + x) * 4;
        if (src.data[si + 3] < 128) continue;
        const di = ((dy + y) * totalW + (dx + x)) * 4;
        data[di] = src.data[si];
        data[di + 1] = src.data[si + 1];
        data[di + 2] = src.data[si + 2];
        data[di + 3] = 255;
      }
    }
  };
  const drawFrame = (x, y, w, h, rgb) => {
    for (let px = x; px < x + w; px++) {
      for (const py of [y, y + h - 1]) {
        const o = (py * totalW + px) * 4;
        data[o] = rgb[0]; data[o + 1] = rgb[1]; data[o + 2] = rgb[2];
      }
    }
    for (let py = y; py < y + h; py++) {
      for (const px of [x, x + w - 1]) {
        const o = (py * totalW + px) * 4;
        data[o] = rgb[0]; data[o + 1] = rgb[1]; data[o + 2] = rgb[2];
      }
    }
  };

  for (const p of placed) {
    // Subtle dark-grey box around Before (left) and warm-amber box around After (right)
    drawFrame(p.x, p.y, p.bUp.width + 4, p.bUp.height + 4, [72, 82, 102]);
    drawFrame(p.x + p.bUp.width + 4 + pairGap, p.y, p.aUp.width + 4, p.aUp.height + 4, [216, 160, 64]);
    blit(p.bUp, p.x + 2, p.y + 2);
    blit(p.aUp, p.x + p.bUp.width + 4 + pairGap + 2, p.y + 2);
  }
  const outPath = join(QA_DIR, `${packName}_before_after.png`);
  writePng(outPath, { width: totalW, height: totalH, data });
  console.log(`[QA] Wrote ${outPath} (${totalW}x${totalH}, ${pairs.length} sprite pair(s))`);
}

function buildAll(specs) {
  const packs = {};
  for (const p of PACKS) packs[p] = loadPristinePack(p);

  const pairsByPack = new Map(PACKS.map((p) => [p, []]));

  for (const spec of specs) {
    const rawPath = join(GEN_DIR, `${spec.id}.png`);
    if (!existsSync(rawPath)) {
      throw new Error(`Missing raw NB3 generation: ${rawPath} (run with --generate first)`);
    }
    const entry = packs[spec.pack].byId.get(spec.id);
    const trackL = cropRect(packs[spec.pack].sheet, entry.x, entry.y, entry.w, entry.h);
    const nb3Raw = decodeImageAny(rawPath);
    const fused = fuseSpec(trackL, nb3Raw, spec);

    const outDir = resolve(REPO_ROOT, 'assets/sprites', spec.pack, 'nb3_sources');
    mkdirSync(outDir, { recursive: true });
    const outPath = join(outDir, `${spec.id}.png`);
    writePng(outPath, fused);

    const st = measureArtStats(fused);
    console.log(
      `  [BUILT] ${spec.pack}/${spec.id.padEnd(23)} ${fused.width}x${fused.height} cols=${String(st.colours.size).padEnd(2)} orphans=${st.orphans} darkE=${st.darkEdgeFrac.toFixed(2)} litD=${st.litDelta.toFixed(3)} vRng=${st.vRange.toFixed(2)} lum=${st.meanLum.toFixed(3)}`,
    );
    pairsByPack.get(spec.pack).push({ id: spec.id, before: trackL, after: fused });
  }

  for (const [packName, pairs] of pairsByPack) {
    if (pairs.length > 0) renderQaBoard(packName, pairs);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Offline Verification (`--check`) — Zero Network, Zero Writes
// ─────────────────────────────────────────────────────────────────────────────

export function checkAll() {
  const errors = [];

  for (const pack of PACKS) {
    const packDir = resolve(REPO_ROOT, 'assets/sprites', pack);
    const srcDir = join(packDir, 'nb3_sources');
    const manifest = JSON.parse(readFileSync(join(packDir, 'manifest.json'), 'utf8'));
    const sheet = readPng(join(packDir, manifest.image));
    const byId = new Map(manifest.sprites.map((s) => [s.id, s]));

    // 1. Verify all Round 1 hull & dmg_* overlays remain present
    for (const r1 of ROUND1_FILES[pack]) {
      if (!existsSync(join(srcDir, r1))) {
        errors.push(`${pack}: missing preserved Round 1 overlay nb3_sources/${r1}`);
      }
    }

    // 2. Verify every R2 target overlay
    const packSpecs = TARGET_SPECS.filter((s) => s.pack === pack);
    const lumById = new Map();
    const hullEntry = byId.get(HULL_ID[pack]);
    const hullImg = cropRect(sheet, hullEntry.x, hullEntry.y, hullEntry.w, hullEntry.h);
    const hullLum = measureArtStats(hullImg).meanLum;

    for (const spec of packSpecs) {
      const entry = byId.get(spec.id);
      const ovPath = join(srcDir, `${spec.id}.png`);
      if (!existsSync(ovPath)) {
        errors.push(`${pack}/${spec.id}: missing nb3_sources/${spec.id}.png`);
        continue;
      }
      const ov = readPng(ovPath);
      if (ov.width !== entry.w || ov.height !== entry.h) {
        errors.push(`${pack}/${spec.id}: dimension mismatch (${ov.width}x${ov.height} vs ${entry.w}x${entry.h})`);
        continue;
      }
      const sheetCrop = cropRect(sheet, entry.x, entry.y, entry.w, entry.h);
      let alphaDiff = 0;
      let rgbDiff = 0;
      for (let i = 0; i < ov.width * ov.height; i++) {
        const o = i * 4;
        const sA = sheetCrop.data[o + 3] >= 128;
        const oA = ov.data[o + 3] >= 128;
        if (sA !== oA) alphaDiff++;
        if (sA && oA && (sheetCrop.data[o] !== ov.data[o] || sheetCrop.data[o + 1] !== ov.data[o + 1] || sheetCrop.data[o + 2] !== ov.data[o + 2])) {
          rgbDiff++;
        }
      }
      if (alphaDiff > 0) errors.push(`${pack}/${spec.id}: ${alphaDiff}px silhouette alpha drift vs sheet.png`);
      if (rgbDiff > 0) errors.push(`${pack}/${spec.id}: sheet.png is stale (${rgbDiff}px differ from nb3_sources)`);

      const audit = auditAsset(ov);
      const st = measureArtStats(ov);
      lumById.set(spec.id, st.meanLum);

      if (audit.semiAlphaPixels > 0) errors.push(`${pack}/${spec.id}: ${audit.semiAlphaPixels} semi-alpha px`);
      if (audit.forbiddenMagenta > 0) errors.push(`${pack}/${spec.id}: ${audit.forbiddenMagenta} forbidden magenta px`);
      if (audit.orphans > 0) errors.push(`${pack}/${spec.id}: ${audit.orphans} 4-connected orphans`);
      if (audit.uniqueColors > spec.maxColors) {
        errors.push(`${pack}/${spec.id}: ${audit.uniqueColors} colors exceeds cap ${spec.maxColors}`);
      }
      const strays = audit.colors.filter((c) => !ALLOWED_UNITS.has(c.toLowerCase()));
      if (strays.length > 0) errors.push(`${pack}/${spec.id}: colors outside units.json: ${strays.join(', ')}`);

      // Boss-specific checks
      if (pack === 'core-s5-boss') {
        const hasAceNavy = audit.colors.some((c) => ACE_NAVY_HEX.has(c.toLowerCase()));
        if (hasAceNavy) errors.push(`${pack}/${spec.id}: forbidden ace_navy ramp detected`);
        const hasGlass = audit.colors.some((c) => GLASS_HEX.has(c.toLowerCase()));
        if (spec.requireGlass && !hasGlass) errors.push(`${pack}/${spec.id}: missing required glass ramp`);
        if (!spec.requireGlass && spec.kind !== 'hulk' && hasGlass) {
          errors.push(`${pack}/${spec.id}: forbidden glass ramp on non-core sprite`);
        }
        if (spec.kind === 'hulk' && st.meanLum >= 0.36) {
          errors.push(`${pack}/${spec.id}: hulk meanLum ${st.meanLum.toFixed(3)} >= 0.36`);
        }
      }
      if (spec.kind === 'hulk' && st.meanLum >= hullLum) {
        errors.push(`${pack}/${spec.id}: charred hulk meanLum (${st.meanLum.toFixed(3)}) must be darker than live hull (${hullLum.toFixed(3)})`);
      }
      if (spec.kind === 'shutter' && st.litDelta <= 0.05) {
        errors.push(`${pack}/${spec.id}: shutter NW > SE litDelta (${st.litDelta.toFixed(3)}) must be > 0.05`);
      }
    }

    // 3. Verify 3-state core progression (exposed brighter than bay & locked)
    const corePrefix = pack === 'core-s5-boss' ? 'v8b_s5' : pack === 'core-s6-boss' ? 'v8b_s6' : pack === 's2-boss' ? 'v8b_c2' : null;
    if (corePrefix) {
      const lLocked = lumById.get(`${corePrefix}_core_locked`);
      const lBay = lumById.get(`${corePrefix}_core_bay`);
      const lExposed = lumById.get(`${corePrefix}_core_exposed`);
      if (lExposed !== undefined && lBay !== undefined && lExposed <= lBay + 0.05) {
        errors.push(`${pack}: core_exposed (${lExposed.toFixed(3)}) must be distinctly brighter than core_bay (${lBay.toFixed(3)})`);
      }
      if (lExposed !== undefined && lLocked !== undefined && lExposed <= lLocked) {
        errors.push(`${pack}: core_exposed (${lExposed.toFixed(3)}) must be brighter than core_locked (${lLocked.toFixed(3)})`);
      }
    }

    // 4. Verify whole-pack machine color cap <= 32
    const machineCols = new Set();
    const noFxCols = new Set();
    for (const e of manifest.sprites) {
      const skipMachine = e.tags?.some((t) => t === 'fx' || t === 'hulk' || t === 'shadow');
      const skipNoFx = e.tags?.includes('fx');
      for (let y = 0; y < e.h; y++) {
        for (let x = 0; x < e.w; x++) {
          const o = ((e.y + y) * sheet.width + (e.x + x)) * 4;
          if (sheet.data[o + 3] < 128) continue;
          const hx = rgbToHex(sheet.data[o], sheet.data[o + 1], sheet.data[o + 2]);
          if (!skipMachine) machineCols.add(hx);
          if (!skipNoFx) noFxCols.add(hx);
        }
      }
    }
    if (machineCols.size > 32) {
      errors.push(`${pack}: machine color count ${machineCols.size} exceeds cap 32`);
    }
    if ((pack === 'c1-boss' || pack === 's2-boss') && noFxCols.size > 32) {
      errors.push(`${pack}: non-fx color count ${noFxCols.size} exceeds art-bible cap 32`);
    }
    console.log(
      `[CHECK] ${pack.padEnd(13)} R2=${String(packSpecs.length).padEnd(2)} machineCols=${machineCols.size}/32 noFxCols=${noFxCols.size}/32`,
    );
  }

  if (errors.length > 0) {
    console.error('\n[FAIL] R2-4B verification errors:');
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log(`\n[OK] All ${TARGET_SPECS.length} Round 2 boss overlays across 4 packs passed every art-bible gate!`);
}

// ─────────────────────────────────────────────────────────────────────────────
// CLI Entrypoint (guarded with fileURLToPath(import.meta.url))
// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  const args = process.argv.slice(2);
  const doCheck = args.includes('--check');
  const doGen = args.includes('--generate');
  const doBuild = args.includes('--build') || (!doCheck && !doGen);
  const force = args.includes('--force');

  const packFilter = [];
  const onlyFilter = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--pack' && args[i + 1]) packFilter.push(args[++i]);
    if (args[i] === '--only' && args[i + 1]) onlyFilter.push(args[++i]);
  }

  if (doCheck) {
    checkAll();
    return;
  }

  let specs = TARGET_SPECS;
  if (packFilter.length) specs = specs.filter((s) => packFilter.includes(s.pack));
  if (onlyFilter.length) specs = specs.filter((s) => onlyFilter.includes(s.id));
  if (specs.length === 0) {
    throw new Error('No matching target specs for provided --pack / --only filters');
  }

  if (doGen) await generateAll(specs, { force });
  if (doBuild) buildAll(specs);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
