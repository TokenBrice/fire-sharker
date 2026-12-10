#!/usr/bin/env node
// Fire Sharker — Round 2 Shard R2-3A: Nano Banana 3 Stage 2 Capital Ships, Landships,
// Bunkers & Giant Air Fleet Builder (`s2-air` + `s2-ground`).
//
// Upgrades all 30 hero/capital sprites across:
//   - assets/sprites/s2-air/    (8 giant airframe sprites; 4 prop-blur frames untouched)
//   - assets/sprites/s2-ground/ (22 capital ship, landship, hangar, depot, bunker & wreck sprites;
//                                16-dir rotating turrets & small 16-dir hulls untouched)
//
// Pipeline:
//   1. Extract pristine 4d0e92c Track L baseline sprites (1x + aspect-matched upscaled PNGs)
//      into gitignored `agents/graphics-review/nb3-raw/r2-w3-s2-fleet/refs/`.
//   2. `--generate`: Calls live `callNanoBanana3Api({ model: 'gemini-nano-banana-3', background: 'TRANSPARENT' })`
//      in two phases:
//        - Phase 1: Hero live units & standalone tank wrecks conditioned on upscaled Track L refs.
//        - Phase 2: Banked airframes (`bm1`/`bp1` conditioned on NB3 `b0`), animated shutter bunker
//          (`half`/`open` conditioned on NB3 `closed`), and paired wrecks conditioned on NB3 live hulls.
//   3. `--build` (default): Tight-bbox-registers each raw NB3 generation onto its exact Track L alpha
//      silhouette (0-px alpha drift), palette-vote snaps into each unit's curated <=16-color
//      `units.json` palette, locks shutter bunker `half`/`open` outer masonry 100% identically to
//      `closed` (0-px frame-to-frame flicker), enforces directional selective outline
//      (`darkEdgeFrac` in [0.35, 0.85], `litDelta > 0.12` on `s2-air` / `> 0.08` on `s2-ground`),
//      eliminates 100% of 4-connected orphans, writes all 30 1x PNGs + `config.json` into
//      `nb3_sources/`, and renders a 4x Before/After QA contact board.
//   4. `--check`: Offline verification of committed `nb3_sources/` against every art-bible gate,
//      alpha-lock, wreck-darker-than-live check, and shutter-bunker outer masonry lock.
//
// Usage:
//   GEMINI_API_KEY_FILE=... node tools/artgen/enemies/build_nb3_s2_fleet.mjs --generate [--only id1,id2] [--force]
//   node tools/artgen/enemies/build_nb3_s2_fleet.mjs --build
//   node tools/artgen/enemies/build_nb3_s2_fleet.mjs --check

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, hexToRgb, loadPaletteFile, rgbToHex, rgbToOklab } from '../clean.mjs';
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

const BASELINE_REF = '4d0e92c';
const RAW_DIR = join(NB3_RAW_ROOT, 'r2-w3-s2-fleet');
const REFS_DIR = join(RAW_DIR, 'refs');
const GEN_DIR = join(RAW_DIR, 'raw');
const ORIG_DIR = join(RAW_DIR, 'orig');

const UNITS = loadPaletteFile(join(REPO_ROOT, 'assets/palettes/units.json'));
const OUTLINE = UNITS.shared.outline.toLowerCase(); // #0b0d1a
const ALLOWED_UNITS = new Set([OUTLINE]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) for (const c of v) ALLOWED_UNITS.add(c.toLowerCase());
}

// ─────────────────────────────────────────────────────────────────────────────
// Curated <= 16-Color Material Palettes (strictly verified subsets of units.json)
// ─────────────────────────────────────────────────────────────────────────────

const PALETTES = {
  blimp_red_carrier: [
    '#0b0d1a',
    '#341016', '#6b1d20', '#a6322c', '#d85c44', '#f59c78', // blimp_oxide
    '#bfb296', '#f2e8cc', '#946d2e', '#c99c46',            // canvas_cream + brass markings
    '#1a2030', '#38445a', '#62728a', '#93a4b8', '#d0dce8', // steel
    '#d8f4ff',                                             // glass highlight
  ],
  zeppelin_retrofit: [
    '#0b0d1a',
    '#141b26', '#303d52', '#62758e', '#a4b8ce', '#eaf2fa', // naval_steel
    '#2b2012', '#5c431e', '#946d2e', '#c99c46', '#f2d482', // brass_bronze
    '#0e2a4a', '#1f5a8a', '#58a8d8', '#d8f4ff',            // glass
  ],
  super_bomber: [
    '#0b0d1a',
    '#141c0c', '#2d3c16', '#5a7028', '#96ad46', '#d8e686', // armor_khaki
    '#2e281a', '#594e32', '#8c7d50', '#bfa96c', '#ead898', // bomber_tan
    '#b8860b', '#f0c020',                                  // marking_yellow
    '#0e2a4a', '#58a8d8', '#d8f4ff',                       // glass
  ],
  heavy_gunship: [
    '#0b0d1a',
    '#101a28', '#283e58', '#507898', '#92bed6', '#dceefa', // gunship_slate
    '#1a2030', '#38445a', '#62728a', '#93a4b8', '#d0dce8', // steel
    '#882a16', '#cc581a', '#f89828',                       // livery_orange
    '#0e2a4a', '#d8f4ff',                                  // glass
  ],
  heavy_cruiser_hull: [
    '#0b0d1a',
    '#141b26', '#303d52', '#62758e', '#a4b8ce', '#eaf2fa', // naval_steel
    '#3b4252', '#646d7c', '#959da6',                       // navy_grey
    '#2e1a12', '#5c3520', '#8c5a32', '#bb8650', '#e0b878', // teak
    '#6e1a1a', '#ac2e26',                                  // ship_boot_red
  ],
  destroyer_hull: [
    '#0b0d1a',
    '#141b26', '#303d52', '#62758e', '#a4b8ce',            // naval_steel
    '#56616e', '#909ca8', '#c8d0d6', '#f4f6f0',            // ship_upper_pale
    '#2c1c12', '#64432a', '#a0744a', '#d2a66e', '#f6dca4', // ship_deck_warm
    '#6e1a1a', '#ac2e26',                                  // ship_boot_red
  ],
  naval_wreck: [
    '#0b0d1a',
    '#0e1016', '#22262e', '#3c424e', '#5a6270',            // dark_metal
    '#141b26', '#303d52', '#62758e', '#a4b8ce',            // naval_steel (darkened)
    '#2e1a12', '#5c3520', '#8c5a32',                       // charred teak
    '#57231a', '#8a3a22',                                  // scorch rust
  ],
  heavy_landship_hull: [
    '#0b0d1a',
    '#2a1210', '#57231a', '#8a3a22', '#b8602c', '#e09048', // rust armor
    '#0e1016', '#22262e', '#3c424e', '#5a6270',            // dark_metal treads
    '#62728a', '#93a4b8', '#d0dce8',                       // steel trim/barbettes
    '#946d2e', '#c99c46',                                  // brass markings
  ],
  heavy_landship_wreck: [
    '#0b0d1a',
    '#0e1016', '#22262e', '#3c424e', '#5a6270',            // dark_metal
    '#2a1210', '#57231a', '#8a3a22', '#b8602c',            // scorched rust
    '#1c171a', '#2e2624', '#4f4038',                       // foundry_iron soot
  ],
  hangar: [
    '#0b0d1a',
    '#2a1210', '#57231a', '#8a3a22', '#b8602c', '#e09048', // corrugated terracotta roof
    '#262428', '#4c4846', '#7a7468', '#a8a08e', '#d4ccb4', // concrete apron
    '#0e1016', '#3c424e', '#5a6270',                       // dark_metal bay
    '#93a4b8', '#d0dce8',                                  // steel beams
  ],
  hangar_wreck: [
    '#0b0d1a',
    '#0e1016', '#22262e', '#3c424e', '#5a6270',            // blackened steel
    '#262428', '#4c4846', '#7a7468', '#a8a08e',            // soot-stained concrete
    '#2a1210', '#57231a', '#8a3a22', '#4f4038',            // charred rubble
  ],
  fuel_depot: [
    '#0b0d1a',
    '#4c4846', '#7a7468', '#a8a08e', '#d4ccb4',            // concrete pad
    '#1a2030', '#38445a', '#62728a', '#93a4b8', '#d0dce8', // riveted steel tanks
    '#7a1420', '#b8202a', '#e2483a',                       // hazard red stripes
    '#b8860b', '#f0c020',                                  // hazard yellow valves
    '#22262e',                                             // dark piping shadow
  ],
  fuel_depot_wreck: [
    '#0b0d1a',
    '#0e1016', '#22262e', '#3c424e', '#5a6270',            // charred tanks
    '#262428', '#4c4846', '#7a7468', '#a8a08e',            // cracked concrete
    '#2a1210', '#57231a', '#8a3a22',                       // scorched oxide
  ],
  rocket_battery_base: [
    '#0b0d1a',
    '#2e1a12', '#5c3520', '#8c5a32', '#bb8650',            // timber/revetment
    '#3a2a1c', '#6b5034', '#9e7a4c', '#c9a66c', '#ecd49a', // desert sandbags
    '#4c4846', '#7a7468', '#a8a08e',                       // concrete pit rim
    '#0e1016', '#3c424e', '#5a6270',                       // steel turret well
  ],
  rocket_battery_wreck: [
    '#0b0d1a',
    '#0e1016', '#22262e', '#3c424e', '#5a6270',            // blasted crater
    '#2e1a12', '#3a2a1c', '#6b5034', '#9e7a4c',            // scorched revetment
    '#262428', '#4c4846', '#7a7468',                       // cracked concrete
  ],
  aa_base: [
    '#0b0d1a',
    '#3a2a1c', '#6b5034', '#9e7a4c', '#c9a66c', '#ecd49a', // sandbag ring
    '#262428', '#4c4846', '#7a7468', '#a8a08e', '#d4ccb4', // concrete emplacement
    '#1c2412', '#34421e', '#52642c', '#7a8c40',            // camo netting/olive trim
    '#22262e',                                             // dark gun well
  ],
  aa_wreck: [
    '#0b0d1a',
    '#0e1016', '#22262e', '#3c424e', '#5a6270',            // blasted pit
    '#262428', '#4c4846', '#7a7468', '#a8a08e',            // rubble concrete
    '#3a2a1c', '#6b5034', '#57231a',                       // scorched sandbags
  ],
  heavy_tank_wreck: [
    '#0b0d1a',
    '#0e1016', '#22262e', '#3c424e', '#5a6270',            // burnt treads & pit
    '#101822', '#263646', '#4e6678', '#8aa4b4',            // charred heavy_slate armor
    '#2a1210', '#57231a', '#8a3a22',                       // scorch rust
  ],
  light_tank_wreck: [
    '#0b0d1a',
    '#0e1016', '#22262e', '#3c424e', '#5a6270',            // burnt treads & pit
    '#1c2412', '#34421e', '#52642c', '#7a8c40',            // charred olive armor
    '#2a1210', '#57231a', '#8a3a22',                       // scorch rust
  ],
  shutter_bunker: [
    '#0b0d1a',
    '#3a2a1c', '#6b5034', '#9e7a4c', '#c9a66c',            // desert sandbag perimeter
    '#262428', '#4c4846', '#7a7468', '#a8a08e', '#d4ccb4', // armored concrete dome
    '#38445a', '#62728a', '#93a4b8', '#d0dce8',            // sliding steel doors & gun
    '#0e1016', '#22262e',                                  // deep recessed gun bay
  ],
  shutter_bunker_wreck: [
    '#0b0d1a',
    '#0e1016', '#22262e', '#3c424e', '#5a6270',            // collapsed blast crater
    '#262428', '#4c4846', '#7a7468', '#a8a08e',            // shattered concrete
    '#3a2a1c', '#6b5034', '#57231a',                       // scorched earth/rust
  ],
};

// Verify every palette at load time
for (const [k, list] of Object.entries(PALETTES)) {
  const uniq = new Set(list.map((c) => c.toLowerCase()));
  if (uniq.size > 16) throw new Error(`Palette ${k} has ${uniq.size} > 16 colors`);
  for (const c of uniq) {
    if (!ALLOWED_UNITS.has(c)) throw new Error(`Palette ${k} contains invalid color ${c} not in units.json`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// All 30 Target Sprites (8 s2-air + 22 s2-ground)
// ─────────────────────────────────────────────────────────────────────────────

const COMMON_STYLE_LIVE =
  'Top-down 16-bit Japanese arcade shoot-em-up sprite (Toaplan Fire Shark / Tatsujin / Raizing Battle Garegga / Metal Slug style). ' +
  'Strong crisp top-left (NW 45-degree) warm sunlight illuminating upper-left armor edges, rivets, bevels, and metallic highlights; ' +
  'deep shadowed lower-right (SE) edges with dark navy-black outline (#0b0d1a). ' +
  'Bold hand-crafted 16-bit military metallic shading, riveted armor plate seams, recessed vents, realistic weathered steel/olive/navy/brass materials. ' +
  'CRITICAL: Match the EXACT silhouette, proportions, orientation, and feature placement of the pixel-art reference sprite! ' +
  'Pure transparent background, NO glowing bullets, NO muzzle flash, NO baked tracers, NO white-yellow spark noise, NO ground shadow, NO text, NO border, NO magenta/pink colors.';

const COMMON_STYLE_WRECK =
  'Top-down 16-bit Japanese arcade shoot-em-up DESTROYED WRECK sprite (Toaplan Fire Shark / Metal Slug style). ' +
  'Charred, soot-blackened, blasted military ruin with blown-out dark interior cavity, twisted blackened steel ribs, scorched dark rust/ash, and cracked armor plates. ' +
  'Significantly DARKER and lower-contrast than the intact live unit, with subdued top-left (NW) moonlight/daylight rim on shattered upper-left edges and deep #0b0d1a SE shadow outline. ' +
  'CRITICAL: Match the EXACT silhouette and footprint of the pixel-art wreck reference sprite! ' +
  'Pure transparent background, NO bright fire flames, NO glowing yellow-white embers, NO bright red LEDs, NO smoke clouds extending outside silhouette, NO text, NO magenta/pink.';

export const SPRITE_SPECS = [
  // ── s2-air (8 sprites) ────────────────────────────────────────────────────
  {
    id: 'v8l_blimp_red_carrier',
    pack: 's2-air',
    phase: 1,
    aspectRatio: '1:1',
    scale: 6,
    paletteKey: 'blimp_red_carrier',
    accentHexes: ['#f2e8cc', '#c99c46', '#d8f4ff'],
    prompt:
      'Repaint this exact top-down iconic 1989 crimson Fire Shark red blimp supply carrier airship pointing straight DOWN (south). ' +
      'Gleaming riveted crimson-oxide segmented gasbag ribs with sunlit upper-left sheen, crisp cream-white and brass dorsal cross emblem and trim bands, ' +
      'riveted dark steel side thruster pods and tailfins, small glossy glass nose observation dome at bottom. ' +
      COMMON_STYLE_LIVE,
  },
  {
    id: 'v8l_zeppelin_retrofit',
    pack: 's2-air',
    phase: 1,
    aspectRatio: '3:4',
    scale: 6,
    paletteKey: 'zeppelin_retrofit',
    accentHexes: ['#f2d482', '#c99c46', '#58a8d8', '#d8f4ff'],
    prompt:
      'Repaint this exact top-down colossal armored military dreadnought zeppelin pointing straight DOWN (south). ' +
      'Heavily plated naval-steel ribbed gasbag armor with riveted longitudinal steel dorsal spine, gleaming brass-bronze circumferential rib bands and rear tailfins, ' +
      'twin armored steel outboard engine gondolas, central dorsal turret cupola, and glazed cyan-blue armored nose bridge at bottom. ' +
      COMMON_STYLE_LIVE,
  },
  {
    id: 'v8l_super_bomber_b0',
    pack: 's2-air',
    phase: 1,
    aspectRatio: '4:3',
    scale: 6,
    paletteKey: 'super_bomber',
    accentHexes: ['#f0c020', '#58a8d8', '#d8f4ff'],
    prompt:
      'Repaint this exact top-down iconic twin-boom four-engine military heavy super-bomber in LEVEL flight pointing straight DOWN (south). ' +
      'Riveted olive-khaki and warm bomber-tan camouflaged wing panels and twin tail booms, four detailed radial engine cowlings along the leading edge (NO spinning propeller discs), ' +
      'crisp yellow military wingtip recognition bands, dorsal turret cupola, and gleaming glazed cyan-blue greenhouse nose cockpit at bottom. ' +
      COMMON_STYLE_LIVE,
  },
  {
    id: 'v8l_super_bomber_bm1',
    pack: 's2-air',
    phase: 2,
    condFrom: 'v8l_super_bomber_b0',
    aspectRatio: '4:3',
    scale: 6,
    paletteKey: 'super_bomber',
    accentHexes: ['#f0c020', '#58a8d8', '#d8f4ff'],
    prompt:
      'Image 1 is the exact target silhouette & bank-left pose (bm1, wings foreshortened, hull rolled away from the top-left NW sun so the aircraft body and starboard/right wing cast noticeably deeper olive-brown shadow, matching Image 1 darker tone). ' +
      'Image 2 is the high-detail repainted level-flight super-bomber. ' +
      'Repaint Image 1 with the EXACT same riveted olive-khaki/tan wing panels, four engine cowlings, yellow wingtip bands, and glazed cyan nose cockpit as Image 2, strictly locked to Image 1 silhouette and clearly deeper shadowed left-bank lighting. ' +
      COMMON_STYLE_LIVE,
  },
  {
    id: 'v8l_super_bomber_bp1',
    pack: 's2-air',
    phase: 2,
    condFrom: 'v8l_super_bomber_b0',
    aspectRatio: '4:3',
    scale: 6,
    paletteKey: 'super_bomber',
    accentHexes: ['#f0c020', '#58a8d8', '#d8f4ff'],
    prompt:
      'Image 1 is the exact target silhouette & bank-right pose (bp1, wings foreshortened, hull rolled directly INTO the top-left NW sun so the upper fuselage, tail booms, and wings catch noticeably BRIGHTER warm pale-tan & pale-khaki sunlit specular sheen than Image 2, matching Image 1 brighter tone). ' +
      'Image 2 is the high-detail repainted level-flight super-bomber. ' +
      'Repaint Image 1 with the EXACT same riveted olive-khaki/tan wing panels, four engine cowlings, yellow wingtip bands, and glazed cyan nose cockpit as Image 2, strictly locked to Image 1 silhouette and clearly brighter sunlit right-bank highlight shift. ' +
      COMMON_STYLE_LIVE,
  },
  {
    id: 'v8l_heavy_gunship_b0',
    pack: 's2-air',
    phase: 1,
    aspectRatio: '1:1',
    scale: 6,
    paletteKey: 'heavy_gunship',
    accentHexes: ['#f89828', '#cc581a', '#d8f4ff'],
    prompt:
      'Repaint this exact top-down heavy twin-boom assault gunship aircraft in LEVEL flight pointing straight DOWN (south). ' +
      'Riveted blue-slate military armor panels with crisp beveled plate seams, twin metallic steel outboard engine pods, bold burnt-orange wing identification stripes, ' +
      'central circular steel dorsal turret housing, twin rear tailfins, and glazed specular nose cockpit at bottom. ' +
      COMMON_STYLE_LIVE,
  },
  {
    id: 'v8l_heavy_gunship_bm1',
    pack: 's2-air',
    phase: 2,
    condFrom: 'v8l_heavy_gunship_b0',
    aspectRatio: '1:1',
    scale: 6,
    paletteKey: 'heavy_gunship',
    accentHexes: ['#f89828', '#cc581a', '#d8f4ff'],
    prompt:
      'Image 1 is the exact target silhouette & bank-left pose (bm1, tilted away from the top-left NW sun so the blue-slate armor hull and right wing are noticeably deeper shadowed navy-slate than Image 2, matching Image 1 darker shaded tone). ' +
      'Image 2 is the high-detail repainted level-flight heavy assault gunship. ' +
      'Repaint Image 1 with the EXACT same riveted blue-slate armor, steel engine pods, burnt-orange wing stripes, dorsal turret housing, and glazed nose cockpit as Image 2, strictly locked to Image 1 silhouette and deeper shadowed bank angle. ' +
      COMMON_STYLE_LIVE,
  },
  {
    id: 'v8l_heavy_gunship_bp1',
    pack: 's2-air',
    phase: 2,
    condFrom: 'v8l_heavy_gunship_b0',
    aspectRatio: '1:1',
    scale: 6,
    paletteKey: 'heavy_gunship',
    accentHexes: ['#f89828', '#cc581a', '#d8f4ff'],
    prompt:
      'Image 1 is the exact target silhouette & bank-right pose (bp1, tilted directly INTO the top-left NW sun so the blue-slate hull, engine nacelles, and wings catch noticeably BRIGHTER icy pale-blue/silver metallic highlights than Image 2, matching Image 1 brighter sunlit tone). ' +
      'Image 2 is the high-detail repainted level-flight heavy assault gunship. ' +
      'Repaint Image 1 with the EXACT same riveted blue-slate armor, steel engine pods, burnt-orange wing stripes, dorsal turret housing, and glazed nose cockpit as Image 2, strictly locked to Image 1 silhouette and brighter sunlit bank angle. ' +
      COMMON_STYLE_LIVE,
  },

  // ── s2-ground: Capital Naval Ships (6 sprites) ────────────────────────────
  {
    id: 'v8l_heavy_cruiser_hull',
    pack: 's2-ground',
    phase: 1,
    aspectRatio: '9:16',
    scale: 5,
    paletteKey: 'heavy_cruiser_hull',
    accentHexes: ['#ac2e26', '#eaf2fa'],
    prompt:
      'Repaint this exact top-down massive WWII-style heavy naval cruiser warship hull pointing straight DOWN (bow at bottom, stern at top). ' +
      'Rich weathered warm teak wooden deck planks with fine lengthwise seams, riveted naval-steel superstructure island with bridge catwalks, vents, smokestack grating, and railings, ' +
      'clean circular dark-steel turret barbette mounting rings fore and aft (ready for separate rotating turrets), and subtle deep-red waterline hull trim along the outer gunwale. ' +
      COMMON_STYLE_LIVE,
  },
  {
    id: 'v8l_heavy_cruiser_wreck',
    pack: 's2-ground',
    phase: 2,
    condFrom: 'v8l_heavy_cruiser_hull',
    isWreck: true,
    livePairId: 'v8l_heavy_cruiser_hull',
    aspectRatio: '9:16',
    scale: 5,
    paletteKey: 'naval_wreck',
    prompt:
      'Image 1 is the exact target silhouette of the destroyed heavy cruiser wreck. Image 2 is the intact heavy cruiser hull. ' +
      'Paint Image 1 as the charred, soot-blackened, torpedoed and shelled ruin of Image 2: shattered blackened steel bridge superstructure, scorched dark burnt teak deck with gaping dark blast craters at the turret wells, twisted dark steel girders. ' +
      COMMON_STYLE_WRECK,
  },
  {
    id: 'v8l_destroyer_hull',
    pack: 's2-ground',
    phase: 1,
    aspectRatio: '9:16',
    scale: 6,
    paletteKey: 'destroyer_hull',
    accentHexes: ['#ac2e26', '#f4f6f0'],
    prompt:
      'Repaint this exact top-down sleek naval destroyer warship hull pointing straight DOWN (pointed bow at bottom, rounded stern at top). ' +
      'Warm planked teak deck with crisp deck hatches, pale naval-steel central bridge superstructure, twin smokestack vents, catwalks, dark steel circular turret barbette mounts fore and aft, ' +
      'and thin crimson-oxide waterline trim along the hull edge. ' +
      COMMON_STYLE_LIVE,
  },
  {
    id: 'v8l_destroyer_wreck',
    pack: 's2-ground',
    phase: 2,
    condFrom: 'v8l_destroyer_hull',
    isWreck: true,
    livePairId: 'v8l_destroyer_hull',
    aspectRatio: '9:16',
    scale: 6,
    paletteKey: 'naval_wreck',
    prompt:
      'Image 1 is the exact target silhouette of the destroyed naval destroyer wreck. Image 2 is the intact destroyer hull. ' +
      'Paint Image 1 as the charred, soot-blackened blasted hulk of Image 2: scorched dark deck planking, collapsed blackened bridge and funnels, gaping dark explosion holes, dark rust-streaked steel hull. ' +
      COMMON_STYLE_WRECK,
  },
  {
    id: 'v8l_patrol_gunboat_hull',
    pack: 's2-ground',
    phase: 1,
    aspectRatio: '9:16',
    scale: 8,
    paletteKey: 'destroyer_hull',
    accentHexes: ['#ac2e26', '#f4f6f0'],
    prompt:
      'Repaint this exact top-down compact armored naval patrol gunboat hull pointing straight DOWN (bow at bottom, stern at top). ' +
      'Warm planked deck, compact pale-steel armored pilothouse bridge with roof hatches, forward dark-steel turret ring mount, engine deck vents, and crisp crimson-red hull waterline trim. ' +
      COMMON_STYLE_LIVE,
  },
  {
    id: 'v8l_patrol_gunboat_wreck',
    pack: 's2-ground',
    phase: 2,
    condFrom: 'v8l_patrol_gunboat_hull',
    isWreck: true,
    livePairId: 'v8l_patrol_gunboat_hull',
    aspectRatio: '9:16',
    scale: 8,
    paletteKey: 'naval_wreck',
    prompt:
      'Image 1 is the exact target silhouette of the destroyed patrol gunboat wreck. Image 2 is the intact patrol gunboat hull. ' +
      'Paint Image 1 as the charred, soot-blackened sunken-deck ruin of Image 2: burnt dark wood deck, blown-out blackened pilothouse, jagged charred steel gunwales. ' +
      COMMON_STYLE_WRECK,
  },

  // ── s2-ground: Heavy Landships & Bases (12 sprites) ───────────────────────
  {
    id: 'v8l_heavy_landship_hull',
    pack: 's2-ground',
    phase: 1,
    aspectRatio: '1:1',
    scale: 6,
    paletteKey: 'heavy_landship_hull',
    accentHexes: ['#c99c46', '#d0dce8'],
    prompt:
      'Repaint this exact top-down colossal armored military heavy landship tracked hull facing DOWN (south). ' +
      'Massive riveted terracotta-rust/ochre steel armor deck plates with recessed engine cooling louvers, bolted steel hatches, heavy ribbed dark-iron caterpillar tracks flanking left and right sides, ' +
      'subtle circular turret barbette rings and brass trim accents. ' +
      COMMON_STYLE_LIVE,
  },
  {
    id: 'v8l_heavy_landship_wreck',
    pack: 's2-ground',
    phase: 2,
    condFrom: 'v8l_heavy_landship_hull',
    isWreck: true,
    livePairId: 'v8l_heavy_landship_hull',
    aspectRatio: '1:1',
    scale: 6,
    paletteKey: 'heavy_landship_wreck',
    prompt:
      'Image 1 is the exact target silhouette of the destroyed heavy landship wreck. Image 2 is the intact heavy landship hull. ' +
      'Paint Image 1 as the charred, soot-blackened, gutted ruin of Image 2: shattered dark rust-oxide deck armor with gaping blackened engine/turret blast craters, snapped dark iron caterpillar treads. ' +
      COMMON_STYLE_WRECK,
  },
  {
    id: 'v8l_hangar',
    pack: 's2-ground',
    phase: 1,
    aspectRatio: '1:1',
    scale: 6,
    paletteKey: 'hangar',
    accentHexes: ['#d0dce8', '#e09048'],
    prompt:
      'Repaint this exact top-down military aircraft hangar building. ' +
      'Bold, unmistakable horizontal CORRUGATED rust-terracotta steel roof ribs with strong alternating dark-shadow and sunlit sheet-metal ridge seams, riveted steel roof hatches and vents across the upper roof, ' +
      'a weathered cracked concrete apron slab along the bottom with yellow/steel taxi markings, and a sharp dark recessed open hangar bay threshold with steel door guide rails. ' +
      COMMON_STYLE_LIVE,
  },
  {
    id: 'v8l_hangar_wreck',
    pack: 's2-ground',
    phase: 2,
    condFrom: 'v8l_hangar',
    isWreck: true,
    livePairId: 'v8l_hangar',
    aspectRatio: '1:1',
    scale: 6,
    paletteKey: 'hangar_wreck',
    prompt:
      'Image 1 is the exact target silhouette of the destroyed hangar ruin. Image 2 is the intact military hangar. ' +
      'Paint Image 1 as the bombed-out, soot-blackened collapsed ruin of Image 2: caved-in blackened steel roof girders, dark scorched blast craters across the floor, cracked soot-stained concrete foundation walls, significantly darker than Image 2. ' +
      COMMON_STYLE_WRECK,
  },
  {
    id: 'v8l_fuel_depot',
    pack: 's2-ground',
    phase: 1,
    aspectRatio: '1:1',
    scale: 8,
    paletteKey: 'fuel_depot',
    accentHexes: ['#e2483a', '#b8202a', '#f0c020'],
    prompt:
      'Repaint this exact top-down military fuel storage depot compound matching the EXACT reference layout (outer rectangular concrete containment wall frame with open interior around three circular tanks). ' +
      'Three gleaming riveted cylindrical silver-white steel fuel storage tanks (one large tank upper-left, two smaller tanks on right) with BOLD vivid crimson-red hazard stripes/rings and bright yellow pressure valve caps clearly visible on every tank roof, ' +
      'connected by dark steel manifold pipes inside the weathered concrete perimeter retaining wall. Keep the empty gaps between the wall and tanks transparent just like the reference! ' +
      COMMON_STYLE_LIVE,
  },
  {
    id: 'v8l_fuel_depot_wreck',
    pack: 's2-ground',
    phase: 2,
    condFrom: 'v8l_fuel_depot',
    isWreck: true,
    livePairId: 'v8l_fuel_depot',
    aspectRatio: '1:1',
    scale: 8,
    paletteKey: 'fuel_depot_wreck',
    prompt:
      'Image 1 is the exact target silhouette of the destroyed fuel depot wreck. Image 2 is the intact fuel depot. ' +
      'Paint Image 1 as the exploded, soot-blackened ruin of Image 2: three blown-open charred blackened steel tank rims filled with dark scorched craters on a cracked ash-covered concrete pad, twisted dark pipes. ' +
      COMMON_STYLE_WRECK,
  },
  {
    id: 'v8l_rocket_battery_base',
    pack: 's2-ground',
    phase: 1,
    aspectRatio: '1:1',
    scale: 8,
    paletteKey: 'rocket_battery_base',
    prompt:
      'Repaint this exact top-down square fortified military rocket battery emplacement base. ' +
      'Reinforced timber and sandbag parapet walls around a beveled concrete slab with corner ammo lockers and a deep dark recessed circular steel turntable pit in the center (empty base ready for rotating launcher). ' +
      COMMON_STYLE_LIVE,
  },
  {
    id: 'v8l_rocket_battery_wreck',
    pack: 's2-ground',
    phase: 2,
    condFrom: 'v8l_rocket_battery_base',
    isWreck: true,
    livePairId: 'v8l_rocket_battery_base',
    aspectRatio: '1:1',
    scale: 8,
    paletteKey: 'rocket_battery_wreck',
    prompt:
      'Image 1 is the exact target silhouette of the destroyed rocket battery emplacement wreck. Image 2 is the intact rocket battery base. ' +
      'Paint Image 1 as the blasted, soot-blackened cratered ruin of Image 2: shattered charred sandbag walls, blown-out dark blackened turntable pit, cracked soot-stained concrete rubble. ' +
      COMMON_STYLE_WRECK,
  },
  {
    id: 'v8l_aa_base',
    pack: 's2-ground',
    phase: 1,
    aspectRatio: '1:1',
    scale: 8,
    paletteKey: 'aa_base',
    prompt:
      'Repaint this exact top-down circular fortified anti-aircraft gun emplacement pit. ' +
      'Stacked woven desert-tan sandbag ring reinforced with weathered concrete blocks, dark olive camouflage tarp strips tucked on edges, and a recessed circular timber-and-steel gun pit floor in the center. ' +
      COMMON_STYLE_LIVE,
  },
  {
    id: 'v8l_aa_wreck',
    pack: 's2-ground',
    phase: 2,
    condFrom: 'v8l_aa_base',
    isWreck: true,
    livePairId: 'v8l_aa_base',
    aspectRatio: '1:1',
    scale: 8,
    paletteKey: 'aa_wreck',
    prompt:
      'Image 1 is the exact target silhouette of the destroyed AA gun pit wreck. Image 2 is the intact AA gun base. ' +
      'Paint Image 1 as the blasted, soot-blackened ruin of Image 2: torn scorched sandbags, shattered dark concrete ring, deep charred blast crater with twisted dark metal scrap inside. ' +
      COMMON_STYLE_WRECK,
  },
  {
    id: 'v8l_heavy_tank_wreck',
    pack: 's2-ground',
    phase: 1,
    isWreck: true,
    extraTrackLRef: 'v8l_heavy_tank_hull_d08',
    aspectRatio: '1:1',
    scale: 8,
    paletteKey: 'heavy_tank_wreck',
    prompt:
      'Image 1 is the exact target silhouette of the destroyed heavy tank wreck. Image 2 shows the intact heavy blue-slate tank hull style. ' +
      'Paint Image 1 as the charred, knocked-out ruin of this heavy blue-slate armored tank: scorched dark slate glacis plates with soot streaks, blown-out blackened circular turret ring hole in center, torn blackened steel treads. ' +
      COMMON_STYLE_WRECK,
  },
  {
    id: 'v8l_light_tank_wreck',
    pack: 's2-ground',
    phase: 1,
    isWreck: true,
    extraTrackLRef: 'v8l_light_tank_hull_d08',
    aspectRatio: '1:1',
    scale: 10,
    paletteKey: 'light_tank_wreck',
    prompt:
      'Image 1 is the exact target silhouette of the destroyed light tank wreck. Image 2 shows the intact olive-green light tank hull style. ' +
      'Paint Image 1 as the charred, knocked-out ruin of this olive-green light tank: scorched dark olive hull plates, blown-out blackened turret ring pit, soot-blackened caterpillar tracks. ' +
      COMMON_STYLE_WRECK,
  },

  // ── s2-ground: Animated Shutter Bunker (4 sprites) ────────────────────────
  {
    id: 'v8l_shutter_bunker_closed',
    pack: 's2-ground',
    phase: 1,
    aspectRatio: '1:1',
    scale: 8,
    paletteKey: 'shutter_bunker',
    accentHexes: ['#d0dce8', '#93a4b8'],
    prompt:
      'Repaint this exact top-down circular desert armored concrete shutter bunker in its CLOSED state. ' +
      'Outer ring of stacked warm desert-tan sandbags and beveled concrete masonry dome, framing a CRISP HIGH-CONTRAST bright riveted silver-steel rectangular sliding blast-shutter door tightly SEALED CLOSED in the lower-center bay (clearly distinct cool metallic silver-steel against the warm tan concrete dome, matching the reference hatch placement). ' +
      COMMON_STYLE_LIVE,
  },
  {
    id: 'v8l_shutter_bunker_half',
    pack: 's2-ground',
    phase: 2,
    condFrom: 'v8l_shutter_bunker_closed',
    lockOuterFrom: 'v8l_shutter_bunker_closed',
    aspectRatio: '1:1',
    scale: 8,
    paletteKey: 'shutter_bunker',
    accentHexes: ['#d0dce8', '#93a4b8'],
    prompt:
      'Image 1 is the exact target silhouette of the shutter bunker HALF-OPEN frame. Image 2 is the high-detail repainted CLOSED bunker. ' +
      'Keep the outer concrete masonry and sandbag perimeter IDENTICAL to Image 2, while sliding the bright riveted silver-steel twin blast doors halfway apart to clearly reveal a deep dark-black recessed interior gun pit between the parted silver door panels. ' +
      COMMON_STYLE_LIVE,
  },
  {
    id: 'v8l_shutter_bunker_open',
    pack: 's2-ground',
    phase: 2,
    condFrom: 'v8l_shutter_bunker_closed',
    lockOuterFrom: 'v8l_shutter_bunker_closed',
    aspectRatio: '1:1',
    scale: 8,
    paletteKey: 'shutter_bunker',
    accentHexes: ['#d0dce8', '#93a4b8'],
    prompt:
      'Image 1 is the exact target silhouette of the shutter bunker FULLY-OPEN frame with heavy cannon barrel extended straight DOWN (south). Image 2 is the high-detail repainted CLOSED bunker. ' +
      'Keep the outer concrete masonry and sandbag perimeter IDENTICAL to Image 2, with the silver-steel blast doors fully retracted left and right, exposing a deep dark recessed gun bay and a bold, crisp riveted gunmetal-steel heavy artillery breech and thick highlighted steel cannon barrel protruding clearly south out the bottom edge. ' +
      COMMON_STYLE_LIVE,
  },
  {
    id: 'v8l_shutter_bunker_wreck',
    pack: 's2-ground',
    phase: 2,
    condFrom: 'v8l_shutter_bunker_closed',
    isWreck: true,
    livePairId: 'v8l_shutter_bunker_closed',
    aspectRatio: '1:1',
    scale: 8,
    paletteKey: 'shutter_bunker_wreck',
    prompt:
      'Image 1 is the exact target silhouette of the destroyed shutter bunker wreck. Image 2 is the intact shutter bunker. ' +
      'Paint Image 1 as the blasted, soot-blackened collapsed ruin of Image 2: shattered concrete dome, torn charred steel shutter doors blown inward into a deep blackened crater, scorched dark sandbags. ' +
      COMMON_STYLE_WRECK,
  },
];

// ─────────────────────────────────────────────────────────────────────────────
// Helpers: HSV, Stats, Pristine Baseline Loader, Aspect-Matched Ref Padding
// ─────────────────────────────────────────────────────────────────────────────

function hsv(r, g, b) {
  const mx = Math.max(r, g, b) / 255;
  const mn = Math.min(r, g, b) / 255;
  const d = mx - mn;
  let h = 0;
  if (d > 0) {
    if (mx === r / 255) h = 60 * (((g - b) / 255 / d) % 6);
    else if (mx === g / 255) h = 60 * ((b - r) / 255 / d + 2);
    else h = 60 * ((r - g) / 255 / d + 4);
  }
  return [(h + 360) % 360, mx === 0 ? 0 : d / mx, mx];
}

function spriteStats(img) {
  const { width: w, height: h, data } = img;
  const px = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return [0, 0, 0, 0];
    const o = (y * w + x) * 4;
    return [data[o], data[o + 1], data[o + 2], data[o + 3]];
  };
  const colours = new Set();
  let edge = 0, darkEdge = 0, litN = 0, litV = 0, shN = 0, shV = 0;
  let lumSum = 0, opaqueN = 0;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = px(x, y);
      if (a === 0) continue;
      opaqueN++;
      lumSum += 0.299 * r + 0.587 * g + 0.114 * b;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      colours.add(rgbToHex(r, g, b));
      const [, , v] = hsv(r, g, b);
      const open = (dx, dy) => px(x + dx, y + dy)[3] === 0;
      const lit = open(-1, 0) || open(0, -1);
      const shadow = open(1, 0) || open(0, 1);
      if (lit || shadow) { edge++; if (v < 0.3) darkEdge++; }
      if (lit && !shadow) { litN++; litV += v; }
      if (shadow && !lit) { shN++; shV += v; }
    }
  }
  const litMean = litN ? litV / litN : 0;
  const shadowMean = shN ? shV / shN : 0;
  return {
    colours,
    darkEdgeFrac: edge ? darkEdge / edge : 0,
    litMean,
    shadowMean,
    litDelta: litMean - shadowMean,
    meanLum: opaqueN ? lumSum / opaqueN : 0,
    bbox: [x1 - x0 + 1, y1 - y0 + 1],
    bboxRect: { x0, y0, x1, y1, bw: x1 - x0 + 1, bh: y1 - y0 + 1 },
  };
}

/** Load pristine 4d0e92c Track L sheet + manifest so rebuilds never drift after pack apply. */
function loadPristinePack(packName) {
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

function parseAspectRatio(ar) {
  const [a, b] = ar.split(':').map(Number);
  return a / b;
}

/** Upscale a Track L sprite and center it on an aspect-ratio-matched transparent RGBA canvas. */
function padToAspect(img, scale = 6, aspectRatio = '1:1', marginRatio = 0.14) {
  const up = scaleNearest(img, scale);
  const ratio = parseAspectRatio(aspectRatio);
  let cw = Math.ceil(up.width * (1 + marginRatio * 2));
  let ch = Math.ceil(up.height * (1 + marginRatio * 2));
  if (cw / ch < ratio) {
    cw = Math.ceil(ch * ratio);
  } else {
    ch = Math.ceil(cw / ratio);
  }
  const out = new Uint8Array(cw * ch * 4);
  const ox = Math.floor((cw - up.width) / 2);
  const oy = Math.floor((ch - up.height) / 2);
  for (let y = 0; y < up.height; y++) {
    for (let x = 0; x < up.width; x++) {
      const si = (y * up.width + x) * 4;
      if (up.data[si + 3] === 0) continue;
      const di = ((oy + y) * cw + (ox + x)) * 4;
      out[di] = up.data[si];
      out[di + 1] = up.data[si + 1];
      out[di + 2] = up.data[si + 2];
      out[di + 3] = up.data[si + 3];
    }
  }
  return { width: cw, height: ch, data: out };
}

function prepareReferences() {
  mkdirSync(REFS_DIR, { recursive: true });
  const packs = {
    's2-air': loadPristinePack('s2-air'),
    's2-ground': loadPristinePack('s2-ground'),
  };
  for (const spec of SPRITE_SPECS) {
    const pack = packs[spec.pack];
    const entry = pack.byId.get(spec.id);
    if (!entry) throw new Error(`Missing sprite ${spec.id} in ${spec.pack}`);
    const spr = cropRect(pack.sheet, entry.x, entry.y, entry.w, entry.h);
    writePng(join(REFS_DIR, `${spec.id}_1x.png`), spr);
    writePng(join(REFS_DIR, `${spec.id}_ref.png`), padToAspect(spr, spec.scale, spec.aspectRatio));
    if (spec.extraTrackLRef) {
      const ee = pack.byId.get(spec.extraTrackLRef);
      if (!ee) throw new Error(`Missing extra ref ${spec.extraTrackLRef} in ${spec.pack}`);
      const espr = cropRect(pack.sheet, ee.x, ee.y, ee.w, ee.h);
      writePng(join(REFS_DIR, `${spec.extraTrackLRef}_ref.png`), padToAspect(espr, spec.scale, spec.aspectRatio));
    }
  }
  return packs;
}

// ─────────────────────────────────────────────────────────────────────────────
// Live Nano Banana 3 Generation (Phased + Concurrency-Controlled)
// ─────────────────────────────────────────────────────────────────────────────

async function runPool(items, concurrency, fn) {
  const queue = items.slice();
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length > 0) {
      const item = queue.shift();
      await fn(item);
    }
  });
  await Promise.all(workers);
}

async function generateSprite(spec, { force = false } = {}) {
  const outPath = join(GEN_DIR, `${spec.id}.png`);
  if (!force && existsSync(outPath)) {
    console.log(`  [SKIP] ${spec.id} (cached)`);
    return;
  }
  const refs = [join(REFS_DIR, `${spec.id}_ref.png`)];
  if (spec.condFrom) {
    const condPath = join(GEN_DIR, `${spec.condFrom}.png`);
    if (!existsSync(condPath)) throw new Error(`Missing Phase 1 conditioning image ${condPath} for ${spec.id}`);
    refs.push(condPath);
  }
  if (spec.extraTrackLRef) {
    refs.push(join(REFS_DIR, `${spec.extraTrackLRef}_ref.png`));
  }

  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await callNanoBanana3Api({
        model: 'gemini-nano-banana-3',
        prompt: spec.prompt,
        background: 'TRANSPARENT',
        aspectRatio: spec.aspectRatio,
        imageSize: '1K',
        referenceImages: refs,
        timeoutMs: 120000,
      });
      if (!res.images.length) throw new Error(`Empty image response for ${spec.id}`);
      writeFileSync(outPath, res.images[0].buffer);
      console.log(`  [OK]   ${spec.id.padEnd(28)} (${res.images[0].buffer.length} bytes, ${spec.aspectRatio})`);
      return;
    } catch (err) {
      lastErr = err;
      console.warn(`  [RETRY ${attempt}/3] ${spec.id}: ${err.message}`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
  throw lastErr;
}

async function generateAll(onlyIds, { force = false } = {}) {
  prepareReferences();
  mkdirSync(GEN_DIR, { recursive: true });
  const filter = onlyIds.length ? new Set(onlyIds) : null;
  const targets = filter ? SPRITE_SPECS.filter((s) => filter.has(s.id)) : SPRITE_SPECS;

  const p1 = targets.filter((s) => s.phase === 1);
  const p2 = targets.filter((s) => s.phase === 2);

  if (p1.length > 0) {
    console.log(`[NB3] Phase 1: Generating ${p1.length} hero sprite(s)...`);
    await runPool(p1, 4, (spec) => generateSprite(spec, { force }));
  }
  if (p2.length > 0) {
    console.log(`[NB3] Phase 2: Generating ${p2.length} conditioned bank/shutter/wreck sprite(s)...`);
    await runPool(p2, 4, (spec) => generateSprite(spec, { force }));
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Palette-Vote Cell Snapping, Silhouette Alpha Lock & Selective Outline
// ─────────────────────────────────────────────────────────────────────────────

function nearestInPalette(r, g, b, entries, lWeight = 1.1, cWeight = 1.45) {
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

function eliminateOrphansInPlace(img, { maxPasses = 24, protectedMask = null } = {}) {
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

/**
 * Find the brightest non-outline, non-overbright material highlight color in `palEntries`
 * (or closest material ramp step >= minV) for NW sunlit silhouette rim pixels.
 */
function pickLitRimEntry(r, g, b, palEntries, minV = 0.36) {
  const lab = rgbToOklab(r, g, b);
  let best = null;
  let bestScore = Infinity;
  for (const e of palEntries) {
    if (e.hex === OUTLINE) continue;
    const [, , v] = hsv(e.rgb[0], e.rgb[1], e.rgb[2]);
    if (v < minV) continue;
    // Prefer closest hue/chroma to the pixel while stepping brightness up cleanly
    const dL = (e.lab[0] - Math.max(lab[0], 0.55)) * 0.9;
    const dA = (lab[1] - e.lab[1]) * 1.8;
    const dB = (lab[2] - e.lab[2]) * 1.8;
    const score = dL * dL + dA * dA + dB * dB;
    if (score < bestScore) {
      bestScore = score;
      best = e;
    }
  }
  return best ?? palEntries.find((e) => e.hex !== OUTLINE) ?? palEntries[0];
}

function snapUnitToSilhouette(trackL, nb3Raw, spec, { outerLockImg = null, outerLockOrigTrackL = null } = {}) {
  const { width: w, height: h, data: tdata } = trackL;
  const stOrig = spriteStats(trackL);
  const { x0, y0, bw, bh } = stOrig.bboxRect;

  const cropped = cropToAlpha(nb3Raw, { alphaThreshold: 120, pad: 0 });
  const { width: sw, height: sh, data: sdata } = cropped;
  const palHexes = PALETTES[spec.paletteKey];
  const palEntries = buildPaletteEntries(palHexes);
  const outlineIdx = palEntries.findIndex((e) => e.hex === OUTLINE);
  const accentSet = new Set((spec.accentHexes ?? []).map((c) => c.toLowerCase()));

  const cache = new Map();
  const lookupPalIdx = (r, g, b) => {
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let idx = cache.get(key);
    if (idx === undefined) {
      const lab = rgbToOklab(r, g, b);
      let bestI = 0, bestD = Infinity;
      for (let k = 0; k < palEntries.length; k++) {
        const e = palEntries[k];
        const dL = (lab[0] - e.lab[0]) * 1.12;
        const dA = (lab[1] - e.lab[1]) * 1.42;
        const dB = (lab[2] - e.lab[2]) * 1.42;
        const d = dL * dL + dA * dA + dB * dB;
        if (d < bestD) { bestD = d; bestI = k; }
      }
      cache.set(key, bestI);
      idx = bestI;
    }
    return idx;
  };

  const snappedData = new Uint8Array(bw * bh * 4);
  const secondChoice = new Uint8Array(bw * bh);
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
      let opaqueN = 0, totalN = 0;
      for (let sy = cy0; sy < cy1; sy += stepY) {
        for (let sx = cx0; sx < cx1; sx += stepX) {
          totalN++;
          const o = (sy * sw + sx) * 4;
          if (sdata[o + 3] < 120) continue;
          opaqueN++;
          const pi = lookupPalIdx(sdata[o], sdata[o + 1], sdata[o + 2]);
          const hx = palEntries[pi].hex;
          const outlineW = spec.isWreck ? 0.85 : 0.62;
          const wVote = pi === outlineIdx ? outlineW : accentSet.has(hx) ? 1.32 : 1.0;
          votes[pi] += wVote;
        }
      }
      if (opaqueN === 0 || opaqueN / Math.max(1, totalN) < 0.25) continue;
      rawMask[by * bw + bx] = 1;

      let bestI = 0, bestV = -1;
      let bestBrightI = -1, bestBrightV = -1;
      for (let k = 0; k < palEntries.length; k++) {
        if (votes[k] > bestV) { bestV = votes[k]; bestI = k; }
        const [r, g, b] = palEntries[k].rgb;
        if (k !== outlineIdx && hsv(r, g, b)[2] >= 0.34 && votes[k] > bestBrightV) {
          bestBrightV = votes[k];
          bestBrightI = k;
        }
      }
      const di = (by * bw + bx) * 4;
      snappedData[di] = palEntries[bestI].rgb[0];
      snappedData[di + 1] = palEntries[bestI].rgb[1];
      snappedData[di + 2] = palEntries[bestI].rgb[2];
      snappedData[di + 3] = 255;
      secondChoice[by * bw + bx] = bestBrightI >= 0 ? bestBrightI : bestI;
    }
  }

  // Raw bbox-registered IoU before alpha-locking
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

  // Composite strictly onto Track L alpha silhouette (0-pixel alpha drift!)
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

  // Optional outer-casing pixel lock (for animated shutter bunker half/open -> 0 masonry flicker!)
  let lockedMask = null;
  if (outerLockImg && outerLockOrigTrackL) {
    lockedMask = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const o = i * 4;
        if (tdata[o + 3] < 128) continue;
        const sameInTrackL =
          tdata[o] === outerLockOrigTrackL.data[o] &&
          tdata[o + 1] === outerLockOrigTrackL.data[o + 1] &&
          tdata[o + 2] === outerLockOrigTrackL.data[o + 2] &&
          tdata[o + 3] === outerLockOrigTrackL.data[o + 3];
        if (sameInTrackL) {
          out[o] = outerLockImg.data[o];
          out[o + 1] = outerLockImg.data[o + 1];
          out[o + 2] = outerLockImg.data[o + 2];
          out[o + 3] = 255;
          lockedMask[i] = 1;
        }
      }
    }
  }

  // Selective directional outline on 1px outer silhouette boundary (only touching unlocked pixels)
  const outlineRgb = hexToRgb(OUTLINE);
  const isOpaque = (x, y) => x >= 0 && y >= 0 && x < w && y < h && out[(y * w + x) * 4 + 3] >= 128;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (!isOpaque(x, y)) continue;
      if (lockedMask && lockedMask[idx]) continue;
      const lit = !isOpaque(x - 1, y) || !isOpaque(x, y - 1);
      const shadow = !isOpaque(x + 1, y) || !isOpaque(x, y + 1);
      if (!lit && !shadow) continue;
      const o = idx * 4;
      const origHex = rgbToHex(tdata[o], tdata[o + 1], tdata[o + 2]);
      if (shadow && !lit) {
        out[o] = outlineRgb[0];
        out[o + 1] = outlineRgb[1];
        out[o + 2] = outlineRgb[2];
      } else if (lit && !shadow) {
        const curHex = rgbToHex(out[o], out[o + 1], out[o + 2]);
        const [, , v] = hsv(out[o], out[o + 1], out[o + 2]);
        const minRimV = spec.isWreck ? 0.32 : 0.38;
        if (curHex === OUTLINE || v < minRimV) {
          const bx = x - x0, by = y - y0;
          const scIdx = (bx >= 0 && bx < bw && by >= 0 && by < bh) ? secondChoice[by * bw + bx] : -1;
          if (scIdx >= 0 && palEntries[scIdx].hex !== OUTLINE && hsv(...palEntries[scIdx].rgb)[2] >= minRimV) {
            out[o] = palEntries[scIdx].rgb[0];
            out[o + 1] = palEntries[scIdx].rgb[1];
            out[o + 2] = palEntries[scIdx].rgb[2];
          } else {
            const rim = pickLitRimEntry(out[o], out[o + 1], out[o + 2], palEntries, minRimV);
            out[o] = rim.rgb[0];
            out[o + 1] = rim.rgb[1];
            out[o + 2] = rim.rgb[2];
          }
        }
      } else if (origHex === OUTLINE) {
        out[o] = outlineRgb[0];
        out[o + 1] = outlineRgb[1];
        out[o + 2] = outlineRgb[2];
      }
    }
  }

  // Eliminate 100% of 4-connected orphans (protecting locked masonry first, then full pass if any seam orphan remains)
  let img = eliminateAllOrphans({ width: w, height: h, data: out }, { maxPasses: 12, protectedMask: lockedMask });
  img = eliminateOrphansInPlace(img, { maxPasses: 24, protectedMask: lockedMask });
  if (auditAsset(img).orphans > 0) {
    img = eliminateAllOrphans(img, { maxPasses: 12 });
    img = eliminateOrphansInPlace(img, { maxPasses: 24 });
  }

  // Re-verify darkEdgeFrac & litDelta bounds after orphan cleanup
  let st = spriteStats(img);
  const minLitDelta = spec.pack === 's2-air' ? 0.14 : 0.10;
  if (st.darkEdgeFrac < 0.36 || st.litDelta <= minLitDelta) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        if (!isOpaque(x, y)) continue;
        if (lockedMask && lockedMask[idx]) continue;
        const lit = !isOpaque(x - 1, y) || !isOpaque(x, y - 1);
        const shadow = !isOpaque(x + 1, y) || !isOpaque(x, y + 1);
        const o = idx * 4;
        if (shadow && !lit) {
          img.data[o] = outlineRgb[0];
          img.data[o + 1] = outlineRgb[1];
          img.data[o + 2] = outlineRgb[2];
        } else if (lit && !shadow && st.litDelta <= minLitDelta) {
          const rim = pickLitRimEntry(img.data[o], img.data[o + 1], img.data[o + 2], palEntries, 0.48);
          img.data[o] = rim.rgb[0];
          img.data[o + 1] = rim.rgb[1];
          img.data[o + 2] = rim.rgb[2];
        }
      }
    }
    img = eliminateAllOrphans(img, { maxPasses: 12, protectedMask: lockedMask });
    img = eliminateOrphansInPlace(img, { maxPasses: 24, protectedMask: lockedMask });
    if (auditAsset(img).orphans > 0) {
      img = eliminateAllOrphans(img, { maxPasses: 12 });
      img = eliminateOrphansInPlace(img, { maxPasses: 24 });
    }
    st = spriteStats(img);
  }

  return { img, rawIoU, stats: st, audit: auditAsset(img) };
}

// ─────────────────────────────────────────────────────────────────────────────
// Validation & 4x Before vs After QA Contact Board
// ─────────────────────────────────────────────────────────────────────────────

function validateSpriteGate(spec, img, origAlphaImg = null) {
  const audit = auditAsset(img);
  const st = spriteStats(img);
  const errs = [];
  if (audit.semiAlphaPixels > 0) errs.push(`semiAlpha=${audit.semiAlphaPixels}`);
  if (audit.forbiddenMagenta > 0) errs.push(`magenta=${audit.forbiddenMagenta}`);
  if (audit.uniqueColors > 16) errs.push(`colors=${audit.uniqueColors}>16`);
  if (audit.orphans > 0) errs.push(`4connOrphans=${audit.orphans}`);
  const strays = audit.colors.filter((c) => !ALLOWED_UNITS.has(c.toLowerCase()));
  if (strays.length > 0) errs.push(`strayColors=${strays.join(',')}`);
  if (st.darkEdgeFrac < 0.35 || st.darkEdgeFrac > 0.85) {
    errs.push(`darkEdgeFrac=${st.darkEdgeFrac.toFixed(3)} outside [0.35, 0.85]`);
  }
  if (spec.pack === 's2-air' && !(st.litDelta > 0.12)) {
    errs.push(`s2-air litDelta=${st.litDelta.toFixed(3)} <= 0.12`);
  }
  if (spec.pack === 's2-ground' && !spec.isWreck && !(st.litDelta > 0.08)) {
    errs.push(`s2-ground litDelta=${st.litDelta.toFixed(3)} <= 0.08`);
  }
  if (origAlphaImg) {
    if (img.width !== origAlphaImg.width || img.height !== origAlphaImg.height) {
      errs.push(`size ${img.width}x${img.height} !== ${origAlphaImg.width}x${origAlphaImg.height}`);
    } else {
      let diff = 0;
      for (let i = 0; i < img.width * img.height; i++) {
        if ((img.data[i * 4 + 3] > 0) !== (origAlphaImg.data[i * 4 + 3] > 0)) diff++;
      }
      if (diff > 0) errs.push(`alphaLockDiff=${diff}`);
    }
  }
  if (errs.length > 0) {
    throw new Error(`Art-bible gate failed for ${spec.pack}/${spec.id}: ${errs.join('; ')}`);
  }
  return { audit, st };
}

/**
 * Render a clean zoomed 4x Before vs After QA board grouping all 30 sprites in tidy rows
 * with a gold divider between BEFORE (left) and AFTER (right) for every pair.
 */
function renderQaBoard(items, outPath) {
  const scale = 4;
  const pad = 16;
  const pairGap = 8;
  const rowMaxW = 2400;

  // Pack pairs (BEFORE | AFTER) into variable-height shelves
  const shelves = [];
  let curShelf = { pairs: [], w: pad, h: 0 };
  for (const item of items) {
    const sw = item.before.width * scale;
    const sh = item.before.height * scale;
    const pw = sw * 2 + pairGap + pad;
    if (curShelf.pairs.length > 0 && curShelf.w + pw > rowMaxW) {
      shelves.push(curShelf);
      curShelf = { pairs: [], w: pad, h: 0 };
    }
    curShelf.pairs.push({ ...item, sw, sh, x: curShelf.w });
    curShelf.w += pw;
    curShelf.h = Math.max(curShelf.h, sh);
  }
  if (curShelf.pairs.length > 0) shelves.push(curShelf);

  const W = Math.max(...shelves.map((s) => s.w));
  const H = pad + shelves.reduce((acc, s) => acc + s.h + pad, 0);
  const data = new Uint8Array(W * H * 4);

  // Dark slate checkerboard so both dark #0b0d1a outlines and bright sunlit rims read crisply
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const chk = ((x >> 4) ^ (y >> 4)) & 1;
      const o = (y * W + x) * 4;
      const c = chk ? [32, 38, 50] : [22, 27, 38];
      data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
    }
  }

  const blit = (spr, ox, oy) => {
    const up = scaleNearest(spr, scale);
    for (let y = 0; y < up.height; y++) {
      for (let x = 0; x < up.width; x++) {
        const si = (y * up.width + x) * 4;
        if (up.data[si + 3] < 128) continue;
        const tx = ox + x, ty = oy + y;
        if (tx < 0 || ty < 0 || tx >= W || ty >= H) continue;
        const di = (ty * W + tx) * 4;
        data[di] = up.data[si];
        data[di + 1] = up.data[si + 1];
        data[di + 2] = up.data[si + 2];
        data[di + 3] = 255;
      }
    }
  };

  let curY = pad;
  for (const shelf of shelves) {
    for (const p of shelf.pairs) {
      const oy = curY + Math.floor((shelf.h - p.sh) / 2);
      blit(p.before, p.x, oy);
      // Thin gold divider between BEFORE (left) and AFTER (right)
      const divX = p.x + p.sw + Math.floor(pairGap / 2);
      for (let y = oy; y < oy + p.sh; y++) {
        const o = (y * W + divX) * 4;
        data[o] = 242; data[o + 1] = 196; data[o + 2] = 44; data[o + 3] = 255;
      }
      blit(p.after, p.x + p.sw + pairGap, oy);
    }
    curY += shelf.h + pad;
  }

  writePng(outPath, { width: W, height: H, data });
}

// ─────────────────────────────────────────────────────────────────────────────
// Build & Offline Check Entrypoints
// ─────────────────────────────────────────────────────────────────────────────

function eliminateOrphansWithinMask(img, mask, maxPasses = 24) {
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
        if (!mask[idx]) continue;
        const c = keyAt(x, y);
        if (c < 0) continue;
        let same = 0;
        const counts = new Map();
        for (const [dx, dy] of DIRS4) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nidx = ny * w + nx;
          if (!mask[nidx]) continue;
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

function buildAll() {
  const packs = prepareReferences();
  const cfgObj = { alphaLock: true, zeroOrphans: true, maxColors: 16 };
  for (const packName of ['s2-air', 's2-ground']) {
    const srcDir = join(REPO_ROOT, 'assets/sprites', packName, 'nb3_sources');
    mkdirSync(srcDir, { recursive: true });
    writeFileSync(join(srcDir, 'config.json'), JSON.stringify(cfgObj, null, 2) + '\n');
  }

  const builtById = new Map();
  const origById = new Map();
  const qaItems = [];
  const summary = [];

  // Preload all pristine Track L crops so multi-frame outer-lock masks are known up front
  for (const spec of SPRITE_SPECS) {
    const pack = packs[spec.pack];
    const entry = pack.byId.get(spec.id);
    origById.set(spec.id, cropRect(pack.sheet, entry.x, entry.y, entry.w, entry.h));
  }

  // Compute shared static outer-masonry masks for shutter bunker (pixels identical across closed/half and closed/half/open)
  const sbClosedOrig = origById.get('v8l_shutter_bunker_closed');
  const sbHalfOrig = origById.get('v8l_shutter_bunker_half');
  const sbOpenOrig = origById.get('v8l_shutter_bunker_open');
  const sbHalfMask = new Uint8Array(sbClosedOrig.width * sbClosedOrig.height);
  const sbStaticMask = new Uint8Array(sbClosedOrig.width * sbClosedOrig.height);
  for (let i = 0; i < sbStaticMask.length; i++) {
    const o = i * 4;
    if (sbClosedOrig.data[o + 3] < 128) continue;
    const sameH =
      sbClosedOrig.data[o] === sbHalfOrig.data[o] &&
      sbClosedOrig.data[o + 1] === sbHalfOrig.data[o + 1] &&
      sbClosedOrig.data[o + 2] === sbHalfOrig.data[o + 2] &&
      sbClosedOrig.data[o + 3] === sbHalfOrig.data[o + 3];
    const sameO =
      sbClosedOrig.data[o] === sbOpenOrig.data[o] &&
      sbClosedOrig.data[o + 1] === sbOpenOrig.data[o + 1] &&
      sbClosedOrig.data[o + 2] === sbOpenOrig.data[o + 2] &&
      sbClosedOrig.data[o + 3] === sbOpenOrig.data[o + 3];
    if (sameH) sbHalfMask[i] = 1;
    if (sameH && sameO) sbStaticMask[i] = 1;
  }

  // Process Phase 1 before Phase 2 so `lockOuterFrom` (shutter_bunker_closed) is built first
  const ordered = [
    ...SPRITE_SPECS.filter((s) => s.phase === 1),
    ...SPRITE_SPECS.filter((s) => s.phase === 2),
  ];

  for (const spec of ordered) {
    const orig = origById.get(spec.id);

    const rawPath = join(GEN_DIR, `${spec.id}.png`);
    if (!existsSync(rawPath)) {
      throw new Error(`Missing raw NB3 generation ${rawPath}. Run with --generate first.`);
    }
    const nb3Raw = decodeImageAny(rawPath);

    const lockOpts = spec.lockOuterFrom
      ? {
          outerLockImg: builtById.get(spec.lockOuterFrom),
          outerLockOrigTrackL: origById.get(spec.lockOuterFrom),
        }
      : {};

    let { img: next, rawIoU } = snapUnitToSilhouette(orig, nb3Raw, spec, lockOpts);
    if (spec.id === 'v8l_shutter_bunker_closed') {
      // Ensure every pixel in the shared outer masonry masks has a 4-connected partner INSIDE the mask
      // so copying it verbatim onto half/open can NEVER create a seam orphan!
      next = eliminateOrphansWithinMask(next, sbStaticMask);
      next = eliminateOrphansWithinMask(next, sbHalfMask);
      next = eliminateOrphansInPlace(next, { maxPasses: 24, protectedMask: sbStaticMask });
    }
    const gate = validateSpriteGate(spec, next, orig);

    const srcDir = join(REPO_ROOT, 'assets/sprites', spec.pack, 'nb3_sources');
    writePng(join(srcDir, `${spec.id}.png`), next);
    builtById.set(spec.id, next);
    summary.push({ spec, rawIoU, gate });
  }

  // Verify every paired wreck is darker than its live unit
  for (const spec of SPRITE_SPECS) {
    if (!spec.livePairId) continue;
    const liveSt = spriteStats(builtById.get(spec.livePairId));
    const wreckSt = spriteStats(builtById.get(spec.id));
    if (wreckSt.meanLum >= liveSt.meanLum) {
      throw new Error(
        `Wreck ${spec.id} (meanLum=${wreckSt.meanLum.toFixed(1)}) is not darker than live ${spec.livePairId} (${liveSt.meanLum.toFixed(1)})`,
      );
    }
  }

  // Verify shutter bunker half/open outer masonry has 0-pixel flicker vs closed
  for (const frameId of ['v8l_shutter_bunker_half', 'v8l_shutter_bunker_open']) {
    const cOrig = origById.get('v8l_shutter_bunker_closed');
    const fOrig = origById.get(frameId);
    const cBuilt = builtById.get('v8l_shutter_bunker_closed');
    const fBuilt = builtById.get(frameId);
    let flicker = 0;
    for (let i = 0; i < cOrig.width * cOrig.height; i++) {
      const o = i * 4;
      const sameOrig =
        cOrig.data[o] === fOrig.data[o] &&
        cOrig.data[o + 1] === fOrig.data[o + 1] &&
        cOrig.data[o + 2] === fOrig.data[o + 2] &&
        cOrig.data[o + 3] === fOrig.data[o + 3];
      if (!sameOrig) continue;
      if (
        cBuilt.data[o] !== fBuilt.data[o] ||
        cBuilt.data[o + 1] !== fBuilt.data[o + 1] ||
        cBuilt.data[o + 2] !== fBuilt.data[o + 2] ||
        cBuilt.data[o + 3] !== fBuilt.data[o + 3]
      ) {
        flicker++;
      }
    }
    if (flicker > 0) {
      throw new Error(`Shutter bunker ${frameId}: ${flicker} outer-masonry flicker pixels vs closed`);
    }
  }

  // Preserve original SPRITE_SPECS ordering for logs & QA board
  const byIdSummary = new Map(summary.map((s) => [s.spec.id, s]));
  for (const spec of SPRITE_SPECS) {
    const { rawIoU, gate } = byIdSummary.get(spec.id);
    qaItems.push({ id: spec.id, before: origById.get(spec.id), after: builtById.get(spec.id) });
    console.log(
      `  [OK] ${spec.pack.padEnd(9)} ${spec.id.padEnd(28)} IoU=${rawIoU.toFixed(2)} ` +
        `cols=${String(gate.audit.uniqueColors).padStart(2)} de=${gate.st.darkEdgeFrac.toFixed(2)} ` +
        `lit=${gate.st.litDelta.toFixed(2)} lum=${gate.st.meanLum.toFixed(1)}`,
    );
  }

  const qaPath = join(RAW_DIR, 'qa_s2_fleet_4x.png');
  renderQaBoard(qaItems, qaPath);
  console.log(`[QA] Wrote 4x Before/After board (${qaItems.length} sprites) -> ${qaPath}`);
}

function checkAll() {
  const sheets = {};
  for (const packName of ['s2-air', 's2-ground']) {
    const packDir = join(REPO_ROOT, 'assets/sprites', packName);
    const cfgPath = join(packDir, 'nb3_sources/config.json');
    if (!existsSync(cfgPath)) throw new Error(`Missing ${cfgPath}`);
    const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
    if (!cfg.alphaLock || !cfg.zeroOrphans || cfg.maxColors !== 16) {
      throw new Error(`${cfgPath} must enforce { alphaLock: true, zeroOrphans: true, maxColors: 16 }`);
    }
    const manifest = JSON.parse(readFileSync(join(packDir, 'manifest.json'), 'utf8'));
    const sheet = readPng(join(packDir, manifest.image));
    const byId = new Map(manifest.sprites.map((s) => [s.id, s]));
    sheets[packName] = { sheet, byId };
  }

  const committed = new Map();
  for (const spec of SPRITE_SPECS) {
    const srcPath = join(REPO_ROOT, 'assets/sprites', spec.pack, 'nb3_sources', `${spec.id}.png`);
    if (!existsSync(srcPath)) throw new Error(`Missing committed NB3 source ${srcPath}`);
    const img = readPng(srcPath);
    const { sheet, byId } = sheets[spec.pack];
    const entry = byId.get(spec.id);
    if (!entry) throw new Error(`Missing manifest entry ${spec.id} in ${spec.pack}`);
    const sheetCrop = cropRect(sheet, entry.x, entry.y, entry.w, entry.h);
    validateSpriteGate(spec, img, sheetCrop);
    committed.set(spec.id, img);
  }

  // Verify every paired wreck is darker than its live unit
  for (const spec of SPRITE_SPECS) {
    if (!spec.livePairId) continue;
    const liveSt = spriteStats(committed.get(spec.livePairId));
    const wreckSt = spriteStats(committed.get(spec.id));
    if (wreckSt.meanLum >= liveSt.meanLum) {
      throw new Error(
        `Check failed: ${spec.id} (meanLum=${wreckSt.meanLum.toFixed(1)}) not darker than ${spec.livePairId} (${liveSt.meanLum.toFixed(1)})`,
      );
    }
  }

  // Verify shutter bunker half/open share outer bunker perimeter with closed (zero flicker on perimeter)
  const closed = committed.get('v8l_shutter_bunker_closed');
  for (const frameId of ['v8l_shutter_bunker_half', 'v8l_shutter_bunker_open']) {
    const frame = committed.get(frameId);
    let outerDiff = 0;
    for (let y = 0; y < closed.height; y++) {
      for (let x = 0; x < closed.width; x++) {
        // Outer perimeter ring outside central shutter/barrel zone [10..37, 12..42]
        const inShutterBox = x >= 10 && x <= 37 && y >= 12 && y <= 42;
        if (inShutterBox) continue;
        const o = (y * closed.width + x) * 4;
        if (
          closed.data[o] !== frame.data[o] ||
          closed.data[o + 1] !== frame.data[o + 1] ||
          closed.data[o + 2] !== frame.data[o + 2] ||
          closed.data[o + 3] !== frame.data[o + 3]
        ) {
          outerDiff++;
        }
      }
    }
    if (outerDiff > 0) {
      throw new Error(`Check failed: ${frameId} has ${outerDiff} outer-casing pixel diffs vs closed`);
    }
  }

  const airCount = SPRITE_SPECS.filter((s) => s.pack === 's2-air').length;
  const groundCount = SPRITE_SPECS.filter((s) => s.pack === 's2-ground').length;
  console.log(
    `[CHECK OK] All ${SPRITE_SPECS.length} committed NB3 S2 fleet sprites (${airCount} s2-air + ${groundCount} s2-ground) pass every art-bible, alpha-lock, wreck-contrast, and shutter-coherence gate.`,
  );
}

async function main() {
  const args = process.argv.slice(2);
  const doCheck = args.includes('--check');
  const doGen = args.includes('--generate');
  const doBuild = args.includes('--build') || (!doCheck && !doGen);
  const onlyIdx = args.indexOf('--only');
  const onlyIds = onlyIdx >= 0 && args[onlyIdx + 1] ? args[onlyIdx + 1].split(',') : [];

  if (doCheck) {
    checkAll();
    return;
  }
  if (doGen) {
    await generateAll(onlyIds, { force: args.includes('--force') });
  }
  if (doBuild || args.includes('--build')) {
    buildAll();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
