#!/usr/bin/env node
// Fire Sharker — Round 2 Wave 3 Shard R2-3B:
// Live Nano Banana 3 (`gemini-nano-banana-3`) Builder for:
//   - `assets/sprites/c-seaair/` (11 capital naval & heavy airborne hero hulls/banks/wreck)
//   - `assets/sprites/core-a/`   (7 sprites: 3 freight train cars + 4-frame S-1 Colossus boss drone)
//
// Pipeline:
//   1. Extracts pristine 4d0e92c Track L/S baseline sheets into gitignored
//      `agents/graphics-review/nb3-raw/r2-w3-seaair-core/orig/` and upscaled padded
//      conditioning references into `refs/`.
//   2. `--generate`: Calls live `callNanoBanana3Api({ model: 'gemini-nano-banana-3', background: 'TRANSPARENT' })`
//      in two phases:
//        Phase 1: Independent hero hulls (`sky_frigate_hull`, `glacier_gunship_b0`, `sea_convoy_hull`,
//                 `missile_corvette_hull`, `slag_minelayer`, `torpedo_bomber_d08`,
//                 `freight_loco`, `freight_tarp_car`, `freight_tank_car`, `boss_drone_0`).
//        Phase 2: Dependent coherent variants conditioned on BOTH their Track L reference AND their
//                 NB3 hero painting (`glacier_gunship_bm1`, `glacier_gunship_bp1`, `sea_convoy_wreck`,
//                 `torpedo_bomber_bm1`, `torpedo_bomber_bp1`).
//   3. `--build` (default): Tight-bbox-registers each 1K NB3 painting onto its exact 1x baseline
//      alpha silhouette (0-pixel alpha drift), palette-vote snaps onto curated <=16-color `units.json`
//      ramps, enforces crisp selective directional outline (NW sunlit rim > SE #0b0d1a shadow edge,
//      darkEdgeFrac in [0.35, 0.85], litDelta > 0.08 on live units; charred darker wreck contrast),
//      composites the NB3 boss drone frame 0 metallic hull onto frames 1..3 preserving the exact
//      animated spinning rotors (zero hull jitter!), eliminates 100% of 4-connected & 8-connected
//      orphans, writes `nb3_sources/{config.json,*.png}`, and renders a zoomed 4x Before vs After
//      QA board into `agents/graphics-review/nb3-raw/r2-w3-seaair-core/qa_seaair_core_4x.png`.
//   4. `--check`: Offline verification of every committed `nb3_sources/*.png` and `config.json`
//      against all art-bible, silhouette-lock, wreck-darkness, and boss-drone coherence gates.
//
// Usage:
//   GEMINI_API_KEY_FILE=... node tools/artgen/enemies/build_nb3_seaair_core.mjs --generate [--only sky_frigate_hull] [--force]
//   node tools/artgen/enemies/build_nb3_seaair_core.mjs --build
//   node tools/artgen/enemies/build_nb3_seaair_core.mjs --check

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
  eliminateAllOrphans,
  NB3_RAW_ROOT,
  REPO_ROOT,
} from '../nb3.mjs';

const BASELINE_REF = '4d0e92c';
const RAW_DIR = join(NB3_RAW_ROOT, 'r2-w3-seaair-core');
const ORIG_DIR = join(RAW_DIR, 'orig');
const REFS_DIR = join(RAW_DIR, 'refs');
const GEN_DIR = join(RAW_DIR, 'raw');
const QA_BOARD_PATH = join(RAW_DIR, 'qa_seaair_core_4x.png');

const UNITS = loadPaletteFile(join(REPO_ROOT, 'assets/palettes/units.json'));
const OUTLINE = UNITS.shared.outline.toLowerCase(); // #0b0d1a
const ALLOWED_UNITS = new Set([OUTLINE]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) {
    for (const c of v) ALLOWED_UNITS.add(c.toLowerCase());
  }
}

const PACK_CONFIG = {
  maxColors: 16,
  alphaLock: true,
  zeroOrphans: true,
};

// Shared material ramps (validated against assets/palettes/units.json on load)
const PAL_SKY_FRIGATE = [
  '#0b0d1a',
  '#141c2c', '#3e5270', '#607a98', '#9ab4cc', // navy_hull steel-blue plates
  '#383e54', '#687088', '#cad0de', '#fafaf4', // livery_ivory armored bridge & nacelles
  '#5c3520', '#8c5a32', '#bb8650', '#e0b878', // teak flight deck planking
  '#7a1420', '#b8202a',                       // livery_red turbine nose cones
  '#d8f4ff',                                  // bridge window glass glint
];

const PAL_GLACIER_GUNSHIP = [
  '#0b0d1a',
  '#141c2c', '#26344c', '#3e5270', '#607a98', '#9ab4cc', '#d0dce8', // frost-steel / navy armor
  '#22262e', '#5a6270',                                             // dark engine intakes
  '#441418', '#882a16', '#cc581a', '#f89828',                       // arctic orange wingtip/nose trim
  '#0e2a4a', '#58a8d8', '#d8f4ff',                                  // dark glazed cockpit glass
];

const PAL_SEA_CONVOY = [
  '#0b0d1a',
  '#241f18', '#4e4638', '#867b64', '#eee6cc', // naval_deck hull & bow deck
  '#383e54', '#687088', '#cad0de', '#fafaf4', // steel bridgehouse
  '#d8f4ff',                                  // bridge windows
  '#7a1420', '#e2483a',                       // waterline hull trim
  '#f0c020', '#58b4c4', '#882a16', '#f89828', // stacked deck cargo containers
];

const PAL_SEA_CONVOY_WRECK = [
  '#0b0d1a',
  '#0e1016', '#22262e', '#3c424e', '#5a6270', // soot & charred steel
  '#383e54', '#687088', '#9ca4b8',            // dead weathered bridge iron
  '#241f18', '#4e4638', '#867b64', '#bfb498', // scorched deck planking
  '#57231a', '#8a3a22', '#1a4a64', '#2c7c96', // rusted cargo wreckage & flooded breach
];

const PAL_MISSILE_CORVETTE = [
  '#0b0d1a',
  '#141b26', '#303d52', '#62758e', '#a4b8ce', '#eaf2fa', // naval_steel hull
  '#0e1016', '#22262e', '#3c424e',                       // recessed vents & turret ring
  '#0e2438', '#1a4a64', '#2c7c96', '#58b4c4', '#a8e6e8', // angled teal VLS pods
  '#b8860b', '#f0c020',                                  // VLS hatch warhead markings
];

const PAL_SLAG_MINELAYER = [
  '#0b0d1a',
  '#0e1016', '#1a2030', '#38445a', '#5a6270', '#93a4b8', '#d0dce8', // dark iron ribs & steel wings
  '#362018', '#643c22', '#9e662e', '#d49844', '#f8d47c',            // foundry ochre mine bay
  '#73200c', '#cc581a', '#58a8d8', '#d8f4ff',                       // furnace vents & cockpit visor
];

const PAL_TORPEDO_BOMBER = [
  '#0b0d1a',
  '#383e54', '#687088', '#9ca4b8', '#cad0de', '#fafaf4', // pale ivory-silver fuselage & wings
  '#141c2c', '#26344c', '#3e5270', '#607a98', '#9ab4cc', // steel-blue undersides & twin nacelles
  '#b8860b', '#f0c020', '#fff0a0',                       // yellow recognition wingtips
  '#1f5a8a', '#d8f4ff',                                  // glazed cockpit canopy
];

const PAL_FREIGHT_LOCO = [
  '#0b0d1a',
  '#0e1016', '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', // foundry gunmetal chassis
  '#2b0f0d', '#581d15', '#8c301e', '#bb5330', '#e5925e',            // oxide-iron boiler & armored cab
  '#5c431e', '#b8860b', '#f2d482', '#d8f4ff',                       // brass trim & front lamps
];

const PAL_FREIGHT_TARP = [
  '#0b0d1a',
  '#0e1016', '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', // gunmetal bogie frame & straps
  '#2e1a12', '#5c3520', '#8c5a32', '#bb8650', '#e0b878',            // timber flatbed deck
  '#4a4236', '#827660', '#bfb296', '#f2e8cc',                       // taut ribbed cream canvas tarp
];

const PAL_FREIGHT_TANK = [
  '#0b0d1a',
  '#0e1016', '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', '#dfe6ee', // pressurized steel cylinder & bogie
  '#2b0f0d', '#581d15', '#8c301e', '#bb5330', '#e5925e',                       // oxide top hatch & dome
  '#b8860b', '#f0c020', '#fff0a0',                                             // yellow hazard band
];

const PAL_BOSS_DRONE = [
  '#0b0d1a',
  '#0e1016', '#252c39', '#414a5a', '#677284', '#a2adbb', '#dfe6ee', // metallic armored steel dome & rotors
  '#3a0a12', '#7a1420', '#b8202a', '#e2483a', '#ff8a5a',            // crimson armored shrouds & arms
  '#73200c', '#b84410', '#e0821c', '#fff0a8',                       // glowing amber sensor core
];

export const UNIT_SPECS = [
  // ── c-seaair (11 sprites) ──
  {
    key: 'sky_frigate_hull',
    pack: 'c-seaair',
    id: 'v8l_sky_frigate_hull',
    refScale: 4,
    palette: PAL_SKY_FRIGATE,
    accentHex: ['#d8f4ff', '#b8202a', '#7a1420'],
    nwFallback: '#9ab4cc',
    isWreck: false,
    promptCore:
      'colossal top-down flying armored warship dreadnought facing straight DOWN (pointed bow at bottom, stern at top). ' +
      'Riveted navy steel-blue & slate perimeter armor hull plates, warm weathered teak wood deck planking with fine seam grooves, ' +
      'central elevated pale-steel armored bridge superstructure with recessed dark louver radiator vents and crisp icy-cyan glazed bridge window, ' +
      'four cantilevered outboard pale-steel jet turbine nacelles with dark crimson nose cones, and three empty recessed dark circular steel turret mounting rings on deck (two stern, one bow — NO gun turrets mounted inside the rings)',
  },
  {
    key: 'glacier_gunship_b0',
    pack: 'c-seaair',
    id: 'v8l_glacier_gunship_b0',
    refScale: 6,
    palette: PAL_GLACIER_GUNSHIP,
    accentHex: ['#d8f4ff', '#58a8d8', '#f89828', '#cc581a'],
    nwFallback: '#9ab4cc',
    isWreck: false,
    promptCore:
      'heavy arctic twin-engine delta-wing assault gunship facing straight DOWN (pointed nose at bottom, twin rear thruster exhausts at top), level flight (0 degree roll). ' +
      'Riveted frost-steel and dark slate-blue angular armor plating, bold high-contrast safety-orange swept wingtip & nose trim panels, ' +
      'dark recessed twin engine intake ducts, and sleek dark glazed arctic cockpit canopy near the forward nose with crisp specular glass highlight',
  },
  {
    key: 'glacier_gunship_bm1',
    pack: 'c-seaair',
    id: 'v8l_glacier_gunship_bm1',
    refScale: 6,
    heroKey: 'glacier_gunship_b0',
    palette: PAL_GLACIER_GUNSHIP,
    accentHex: ['#d8f4ff', '#58a8d8', '#f89828', '#cc581a'],
    nwFallback: '#9ab4cc',
    isWreck: false,
    promptCore:
      'heavy arctic twin-engine delta-wing assault gunship facing straight DOWN, banked left (-18 degree roll, matching Image 1 silhouette & foreshortening while preserving Image 2 exact frost-steel armor plates, orange wingtips, and dark glazed cockpit). ' +
      'Keep top-left (NW) warm sunlight consistent with Image 2 so banking animation has zero flicker',
  },
  {
    key: 'glacier_gunship_bp1',
    pack: 'c-seaair',
    id: 'v8l_glacier_gunship_bp1',
    refScale: 6,
    heroKey: 'glacier_gunship_b0',
    palette: PAL_GLACIER_GUNSHIP,
    accentHex: ['#d8f4ff', '#58a8d8', '#f89828', '#cc581a'],
    nwFallback: '#9ab4cc',
    isWreck: false,
    promptCore:
      'heavy arctic twin-engine delta-wing assault gunship facing straight DOWN, banked right (+18 degree roll, matching Image 1 silhouette & foreshortening while preserving Image 2 exact frost-steel armor plates, orange wingtips, and dark glazed cockpit). ' +
      'Keep top-left (NW) warm sunlight consistent with Image 2 so banking animation has zero flicker',
  },
  {
    key: 'sea_convoy_hull',
    pack: 'c-seaair',
    id: 'v8l_sea_convoy_hull',
    refScale: 6,
    palette: PAL_SEA_CONVOY,
    accentHex: ['#d8f4ff', '#e2483a', '#f0c020', '#58b4c4', '#f89828'],
    nwFallback: '#eee6cc',
    isWreck: false,
    promptCore:
      'armored naval military cargo supply ship facing straight DOWN (pointed bow with anchor winch at bottom, flat stern at top). ' +
      'Pale cream-steel hull deck with crimson-red waterline rim, crisp aft white-steel armored bridgehouse superstructure with cyan glazed bridge windows, ' +
      'and three distinct corrugated armored deck cargo shipping containers midships (top yellow, middle teal, bottom orange) framed by riveted steel deck hatches and catwalks',
  },
  {
    key: 'sea_convoy_wreck',
    pack: 'c-seaair',
    id: 'v8l_sea_convoy_wreck',
    refScale: 6,
    heroKey: 'sea_convoy_hull',
    palette: PAL_SEA_CONVOY_WRECK,
    accentHex: ['#8a3a22', '#2c7c96'],
    nwFallback: '#867b64',
    isWreck: true,
    promptCore:
      'charred, soot-blackened, sinking blasted ruin wreck of the naval cargo supply ship from Image 2, strictly matching Image 1 silhouette (pointed bow at bottom, stern at top). ' +
      'Torn darkened gunmetal steel deck, collapsed smoky cargo hold craters, blackened charred bridgehouse walls, rusted twisted ribs, and murky sea-flooded hull breaches. ' +
      'MUST be substantially darker, sootier, and lower-contrast than the live ship — NO bright white highlights, NO bright yellow or glowing fire',
  },
  {
    key: 'missile_corvette_hull',
    pack: 'c-seaair',
    id: 'v8l_missile_corvette_hull',
    refScale: 6,
    palette: PAL_MISSILE_CORVETTE,
    accentHex: ['#58b4c4', '#a8e6e8', '#f0c020'],
    nwFallback: '#a4b8ce',
    isWreck: false,
    promptCore:
      'sleek armored naval-air missile corvette warship facing straight DOWN (pointed prow at bottom, twin dark exhaust thruster bays at top). ' +
      'Riveted pale steel-blue angular central fuselage & stepped armored superstructure, empty dark circular steel bow turret mounting ring near the front (NO turret mounted), ' +
      'and twin angled teal-steel flank wing sponsons loaded with recessed vertical-launch (VLS) missile tube hatches with subtle amber-yellow cell caps',
  },
  {
    key: 'slag_minelayer',
    pack: 'c-seaair',
    id: 'v8l_slag_minelayer',
    refScale: 6,
    palette: PAL_SLAG_MINELAYER,
    accentHex: ['#d8f4ff', '#58a8d8', '#d49844', '#f8d47c', '#cc581a'],
    nwFallback: '#93a4b8',
    isWreck: false,
    promptCore:
      'heavy foundry industrial armored minelayer vessel facing straight DOWN (armored prow at bottom, twin thruster nacelles flanking the hull). ' +
      'Dark forged iron structural ribs and riveted gunmetal swept stub-wings flanking a central weathered ochre-gold hazard-striped armored mine chute bay, ' +
      'recessed dark furnace radiator vents with subtle burnt-orange heat louvers, and compact armored cyan-glass command slit visor',
  },
  {
    key: 'torpedo_bomber_d08',
    pack: 'c-seaair',
    id: 'v8l_torpedo_bomber_d08',
    refScale: 6,
    palette: PAL_TORPEDO_BOMBER,
    accentHex: ['#f0c020', '#fff0a0', '#d8f4ff'],
    nwFallback: '#cad0de',
    isWreck: false,
    promptCore:
      'classic 1990s arcade WWII-inspired heavy twin-engine military torpedo bomber facing straight DOWN (rounded nose at bottom, cruciform tailplane at top), level flight. ' +
      'Crisp pale silver-ivory riveted aluminum wing & fuselage panels with steel-blue shaded trailing edges and twin wing-mounted cylindrical engine nacelles, ' +
      'high-contrast yellow painted recognition wingtips, dark recessed aileron/flap panel seams, and glazed blue-white pilot greenhouse canopy (NO propeller discs in front of engines)',
  },
  {
    key: 'torpedo_bomber_bm1',
    pack: 'c-seaair',
    id: 'v8l_torpedo_bomber_bm1',
    refScale: 6,
    heroKey: 'torpedo_bomber_d08',
    palette: PAL_TORPEDO_BOMBER,
    accentHex: ['#f0c020', '#fff0a0', '#d8f4ff'],
    nwFallback: '#cad0de',
    isWreck: false,
    promptCore:
      'twin-engine military torpedo bomber facing straight DOWN, banked left (-18 degree roll, strictly matching Image 1 banked silhouette while copying Image 2 exact silver-ivory riveted aluminum skin, steel-blue engine nacelles, yellow wingtips, and canopy gloss — NO propeller discs)',
  },
  {
    key: 'torpedo_bomber_bp1',
    pack: 'c-seaair',
    id: 'v8l_torpedo_bomber_bp1',
    refScale: 6,
    heroKey: 'torpedo_bomber_d08',
    palette: PAL_TORPEDO_BOMBER,
    accentHex: ['#f0c020', '#fff0a0', '#d8f4ff'],
    nwFallback: '#cad0de',
    isWreck: false,
    promptCore:
      'twin-engine military torpedo bomber facing straight DOWN, banked right (+18 degree roll, strictly matching Image 1 banked silhouette while copying Image 2 exact silver-ivory riveted aluminum skin, steel-blue engine nacelles, yellow wingtips, and canopy gloss — NO propeller discs)',
  },

  // ── core-a (4 generated targets -> 7 committed sprites!) ──
  {
    key: 'freight_loco',
    pack: 'core-a',
    id: 'v8l_freight_loco',
    refScale: 8,
    palette: PAL_FREIGHT_LOCO,
    accentHex: ['#f2d482', '#d8f4ff', '#e5925e', '#bb5330'],
    nwFallback: '#a2adbb',
    isWreck: false,
    toneBoost: { contrast: 1.12, lift: 6 },
    promptCore:
      'heavy armored military rail freight locomotive seen strictly top-down facing DOWN (armored cowcatcher & twin small headlamps at bottom, rectangular cab roof at top). ' +
      'Dark riveted foundry gunmetal steel side armor frame and wheel bogies, weathered rust-oxide armored boiler casing & cab roof hatch, ' +
      'dark iron smokestack chimney ring, raised maintenance hatch grate, and subtle brass trim along the buffer beam',
  },
  {
    key: 'freight_tarp_car',
    pack: 'core-a',
    id: 'v8l_freight_tarp_car',
    refScale: 8,
    palette: PAL_FREIGHT_TARP,
    accentHex: ['#f2e8cc', '#bfb296', '#bb8650'],
    nwFallback: '#a2adbb',
    isWreck: false,
    promptCore:
      'armored military flatbed rail supply car seen strictly top-down aligned vertically. ' +
      'Dark riveted gunmetal steel armored bogie perimeter frame, weathered warm timber deck planking along the side borders, ' +
      'and a bulky taut ribbed cream-canvas cargo tarp stretched over supplies and cinched tightly with three crisp dark iron crosswise tie-down straps',
  },
  {
    key: 'freight_tank_car',
    pack: 'core-a',
    id: 'v8l_freight_tank_car',
    refScale: 8,
    palette: PAL_FREIGHT_TANK,
    accentHex: ['#f0c020', '#fff0a0', '#bb5330', '#e5925e', '#dfe6ee'],
    nwFallback: '#a2adbb',
    isWreck: false,
    toneBoost: { contrast: 1.26, lift: 16 },
    promptCore:
      'armored pressurized military fuel tank rail car seen strictly top-down aligned vertically. ' +
      'Dark riveted gunmetal steel armored bogie perimeter frame matching a freight train, gleaming cylindrical riveted steel pressure tank with rounded end domes and crisp cylindrical specular sheen on the left side, ' +
      'raised rust-oxide top valve hatch dome, longitudinal steel catwalk seam, and one crisp painted yellow horizontal hazard band around the tank waist',
  },
  {
    key: 'boss_drone_0',
    pack: 'core-a',
    id: 'v8s_boss_drone_0',
    refScale: 8,
    palette: PAL_BOSS_DRONE,
    accentHex: ['#e2483a', '#ff8a5a', '#e0821c', '#fff0a8', '#dfe6ee'],
    nwFallback: '#a2adbb',
    isWreck: false,
    isBossDrone: true,
    toneBoost: { contrast: 1.24, lift: 18 },
    promptCore:
      'compact menacing 16-bit arcade S-1 Colossus escort quad-rotor attack drone seen strictly top-down facing DOWN. ' +
      'Heavy riveted steel central armored dome with beveled panel seams, four sturdy crimson-red armored outboard circular rotor shroud rings housing recessed dark steel rotor wells, ' +
      'and a bright faceted glowing amber-orange forward sensor eye emitter at the lower center — crisp high-contrast metallic depth, ZERO blurred trails or glowing halo outside the silhouette',
  },
];

// Validate all curated palettes strictly against assets/palettes/units.json on load
for (const spec of UNIT_SPECS) {
  if (spec.palette.length > 16) {
    throw new Error(`${spec.key}: curated palette has ${spec.palette.length} > 16 colors`);
  }
  for (const hx of spec.palette) {
    if (!ALLOWED_UNITS.has(hx.toLowerCase())) {
      throw new Error(`${spec.key}: palette color ${hx} is not in assets/palettes/units.json`);
    }
  }
}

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

function countOrphans8(img) {
  const { width: w, height: h, data } = img;
  let orphans = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (data[o + 3] === 0) continue;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      let same = false;
      for (let oy = -1; oy <= 1 && !same; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (!ox && !oy) continue;
          const nx = x + ox, ny = y + oy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const no = (ny * w + nx) * 4;
          if (data[no + 3] && data[no] === r && data[no + 1] === g && data[no + 2] === b) {
            same = true;
            break;
          }
        }
      }
      if (!same) orphans++;
    }
  }
  return orphans;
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
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  let lumaSum = 0, opaqueN = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = px(x, y);
      if (a === 0) continue;
      opaqueN++;
      lumaSum += (0.299 * r + 0.587 * g + 0.114 * b) / 255;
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
  const shadowMean = shN ? shV / Math.max(1, shN) : 0;
  return {
    colours,
    darkEdgeFrac: edge ? darkEdge / edge : 0,
    litMean,
    shadowMean,
    litDelta: litN ? litMean - shadowMean : 0,
    meanLuma: opaqueN ? lumaSum / opaqueN : 0,
    opaqueN,
    orphans4: countOrphanPixels(img),
    orphans8: countOrphans8(img),
    bbox: [x1 - x0 + 1, y1 - y0 + 1],
    bboxRect: { x0, y0, x1, y1, bw: x1 - x0 + 1, bh: y1 - y0 + 1 },
  };
}

/** Load pristine 4d0e92c Track L/S baseline pack so `--build` is 100% idempotent even after patching. */
function loadBaselinePack(packName) {
  mkdirSync(ORIG_DIR, { recursive: true });
  const origPngPath = join(ORIG_DIR, `${packName}.sheet.png`);
  const origManPath = join(ORIG_DIR, `${packName}.manifest.json`);
  if (!existsSync(origPngPath) || !existsSync(origManPath)) {
    const pngBuf = execFileSync('git', ['show', `${BASELINE_REF}:assets/sprites/${packName}/sheet.png`], {
      cwd: REPO_ROOT,
      maxBuffer: 16 * 1024 * 1024,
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

function padSquare(img, scale = 6, marginRatio = 0.16) {
  const up = scaleNearest(img, scale);
  const side = Math.ceil(Math.max(up.width, up.height) * (1 + marginRatio * 2));
  const out = new Uint8Array(side * side * 4);
  const ox = Math.floor((side - up.width) / 2);
  const oy = Math.floor((side - up.height) / 2);
  for (let y = 0; y < up.height; y++) {
    for (let x = 0; x < up.width; x++) {
      const si = (y * up.width + x) * 4;
      if (up.data[si + 3] === 0) continue;
      const di = ((oy + y) * side + (ox + x)) * 4;
      out[di] = up.data[si];
      out[di + 1] = up.data[si + 1];
      out[di + 2] = up.data[si + 2];
      out[di + 3] = up.data[si + 3];
    }
  }
  return { width: side, height: side, data: out };
}

function prepareReferences() {
  mkdirSync(REFS_DIR, { recursive: true });
  const packs = {
    'c-seaair': loadBaselinePack('c-seaair'),
    'core-a': loadBaselinePack('core-a'),
  };
  for (const spec of UNIT_SPECS) {
    const pack = packs[spec.pack];
    const entry = pack.byId.get(spec.id);
    if (!entry) throw new Error(`Missing sprite ${spec.id} in ${spec.pack}`);
    const spr = cropRect(pack.sheet, entry.x, entry.y, entry.w, entry.h);
    writePng(join(REFS_DIR, `${spec.id}_1x.png`), spr);
    writePng(join(REFS_DIR, `${spec.id}_ref.png`), padSquare(spr, spec.refScale, 0.16));
  }
  return packs;
}

function buildPrompt(spec) {
  const styleBlock =
    `Authentic 1990s 16-bit Japanese vertical shoot-em-up arcade pixel-art sprite (Toaplan Fire Shark / Twin Cobra / Batsugun / Raizing Battle Garegga aesthetic). ` +
    `Lighting: crisp top-left (NW 45-degree) warm sunlight catching upper-left armored bevels, rivets, deck ridges, and glass speculars; deep navy-black (#0b0d1a) shadow edge along lower-right (SE) sides. ` +
    `Material craft: tactile riveted steel plating, clean panel seams, recessed vents, mechanical bolt heads, disciplined military steel/navy/oxide/brass tones. ` +
    `CRITICAL RULES: Match the EXACT top-down silhouette, facing direction, proportions, and layout of Image 1! ` +
    `Pure transparent background, NO water wake, NO cast drop shadow, NO glowing fake bullets, NO weapon tracers, NO muzzle flash, NO white-yellow sparkle noise, NO magenta/pink, NO text or frame.`;

  if (spec.heroKey) {
    return (
      `Image 1 is the EXACT target pixel-art silhouette & layout (${spec.id}). ` +
      `Image 2 is the high-detail repainted companion hero version of this exact unit. ` +
      `Repaint Image 1 strictly locked to Image 1's exact silhouette and pose while maintaining material and structural coherence with Image 2: ${spec.promptCore}. ` +
      styleBlock
    );
  }
  return (
    `Repaint Image 1 (exact top-down pixel-art enemy sprite reference) into a rich, unmistakable 16-bit Japanese arcade pixel-art masterpiece while preserving its EXACT silhouette, orientation, proportions, and signature color accents: ${spec.promptCore}. ` +
    styleBlock
  );
}

async function generateAll(onlyKeys, { force = false } = {}) {
  prepareReferences();
  mkdirSync(GEN_DIR, { recursive: true });
  const targets = onlyKeys.length
    ? UNIT_SPECS.filter((s) => onlyKeys.includes(s.key) || onlyKeys.includes(s.id))
    : UNIT_SPECS;

  const phase1 = targets.filter((s) => !s.heroKey);
  const phase2 = targets.filter((s) => Boolean(s.heroKey));

  const runOne = async (spec, refs) => {
    const outPath = join(GEN_DIR, `${spec.id}.png`);
    if (!force && existsSync(outPath)) {
      console.log(`  [SKIP] ${spec.id} (cached)`);
      return;
    }
    const prompt = buildPrompt(spec);
    const res = await callNanoBanana3Api({
      model: 'gemini-nano-banana-3',
      prompt,
      background: 'TRANSPARENT',
      aspectRatio: '1:1',
      imageSize: '1K',
      referenceImages: refs,
      timeoutMs: 90000,
    });
    if (!res.images.length) throw new Error(`No image returned for ${spec.id}`);
    writeFileSync(outPath, res.images[0].buffer);
    console.log(`  [OK] ${spec.id} (${res.images[0].buffer.length} bytes)`);
  };

  if (phase1.length > 0) {
    console.log(`[NB3] Phase 1: Generating ${phase1.length} hero sprite(s)...`);
    // Run in batches of 5 to stay well within concurrency limits
    for (let i = 0; i < phase1.length; i += 5) {
      const batch = phase1.slice(i, i + 5);
      await Promise.all(
        batch.map((spec) => runOne(spec, [join(REFS_DIR, `${spec.id}_ref.png`)])),
      );
    }
  }

  if (phase2.length > 0) {
    console.log(`[NB3] Phase 2: Generating ${phase2.length} coherent variant sprite(s)...`);
    await Promise.all(
      phase2.map((spec) => {
        const heroSpec = UNIT_SPECS.find((s) => s.key === spec.heroKey);
        if (!heroSpec) throw new Error(`Unknown heroKey ${spec.heroKey}`);
        const heroRaw = join(GEN_DIR, `${heroSpec.id}.png`);
        if (!existsSync(heroRaw)) {
          throw new Error(`Hero raw missing for ${spec.id}: ${heroRaw}`);
        }
        return runOne(spec, [join(REFS_DIR, `${spec.id}_ref.png`), heroRaw]);
      }),
    );
  }
}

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

function eliminateOrphansInPlace(img, maxPasses = 24) {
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

/**
 * Tight-bbox-register a 1K transparent NB3 painting onto its exact 1x baseline alpha silhouette,
 * palette-vote snap onto curated <=16-color `units.json` palette, enforce directional selective
 * outline (`darkEdgeFrac ∈ [0.35, 0.85]`, `litDelta > 0.08` on live units), and eliminate 100%
 * of 4-connected & 8-connected orphans.
 */
function snapUnitToSilhouette(origImg, nb3Raw, spec) {
  const { width: w, height: h, data: tdata } = origImg;
  const stOrig = spriteStats(origImg);
  const { x0, y0, bw, bh } = stOrig.bboxRect;

  const cropped = cropToAlpha(nb3Raw, { alphaThreshold: 120, pad: 0 });
  const { width: sw, height: sh, data: sdata } = cropped;
  const palEntries = buildPaletteEntries(spec.palette);
  const outlineIdx = palEntries.findIndex((e) => e.hex === OUTLINE);
  const accentSet = new Set((spec.accentHex ?? []).map((h) => h.toLowerCase()));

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
          let r = sdata[o], g = sdata[o + 1], b = sdata[o + 2];
          if (spec.isWreck) {
            // Keep charred wreck authentically dark & soot-muted
            r = Math.round(r * 0.78);
            g = Math.round(g * 0.78);
            b = Math.round(b * 0.80);
          } else if (spec.toneBoost) {
            const { contrast = 1.0, lift = 0 } = spec.toneBoost;
            r = Math.max(0, Math.min(255, Math.round((r - 118) * contrast + 118 + lift)));
            g = Math.max(0, Math.min(255, Math.round((g - 118) * contrast + 118 + lift)));
            b = Math.max(0, Math.min(255, Math.round((b - 118) * contrast + 118 + lift)));
          }
          const pi = lookupPalIdx(r, g, b);
          const hx = palEntries[pi].hex;
          const wVote = pi === outlineIdx ? 0.62 : accentSet.has(hx) ? 1.32 : 1.0;
          votes[pi] += wVote;
        }
      }
      if (opaqueN === 0 || opaqueN / Math.max(1, totalN) < 0.25) continue;
      rawMask[by * bw + bx] = 1;

      let bestI = 0, bestV = -1;
      let bestBrightI = 0, bestBrightV = -1;
      for (let k = 0; k < palEntries.length; k++) {
        if (votes[k] > bestV) { bestV = votes[k]; bestI = k; }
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

  // Raw bbox-registered IoU against baseline silhouette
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

  // Lock 100% strictly onto baseline alpha mask (0-pixel alpha drift)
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
  //   - Pure SE shadow edge (`shadow && !lit`) -> #0b0d1a
  //   - Pure NW sunlit rim (`lit && !shadow`) -> brighten if too dark (< 0.34 value on live units)
  //   - Corner/tip pixels (`lit && shadow`) -> follow baseline outline polarity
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
      const origHex = rgbToHex(tdata[o], tdata[o + 1], tdata[o + 2]);
      if (shadow && !lit) {
        out[o] = outlineRgb[0];
        out[o + 1] = outlineRgb[1];
        out[o + 2] = outlineRgb[2];
      } else if (lit && !shadow) {
        const [, , v] = hsv(out[o], out[o + 1], out[o + 2]);
        const minV = spec.isWreck ? 0.24 : 0.36;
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
      } else if (origHex === OUTLINE) {
        out[o] = outlineRgb[0];
        out[o + 1] = outlineRgb[1];
        out[o + 2] = outlineRgb[2];
      }
    }
  }

  // Eliminate 100% of 4-connected orphans (which guarantees 0 8-connected orphans too)
  let img = eliminateAllOrphans({ width: w, height: h, data: out }, { maxPasses: 12 });
  img = eliminateOrphansInPlace(img, 24);

  // Guard darkEdgeFrac & litDelta bounds cleanly if orphan cleanup shifted edge balance
  let st = spriteStats(img);
  if (st.darkEdgeFrac < 0.37) {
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
  if (!spec.isWreck && st.litDelta <= 0.10) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!isOpaque(x, y)) continue;
        const lit = !isOpaque(x - 1, y) || !isOpaque(x, y - 1);
        const shadow = !isOpaque(x + 1, y) || !isOpaque(x, y + 1);
        if (lit && !shadow) {
          const o = (y * w + x) * 4;
          if (hsv(img.data[o], img.data[o + 1], img.data[o + 2])[2] < 0.55) {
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
 * Derive all 4 coherent S-1 Colossus boss drone frames (`v8s_boss_drone_0..3`) from the NB3
 * frame-0 armored hull + the exact animated spinning rotor interiors from Track S frames 0..3.
 * Guarantees ZERO hull jitter across the 4-frame pulse loop and 0 orphans on every frame.
 */
function buildCoherentBossDroneFrames(nb3Frame0, origFrames) {
  const w = nb3Frame0.width;
  const h = nb3Frame0.height;
  // Detect exact animated rotor mask: every pixel that differs across baseline frames 0..3
  const animMask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const r0 = origFrames[0].data[o];
      const g0 = origFrames[0].data[o + 1];
      const b0 = origFrames[0].data[o + 2];
      let varies = false;
      for (let k = 1; k < 4; k++) {
        if (
          origFrames[k].data[o] !== r0 ||
          origFrames[k].data[o + 1] !== g0 ||
          origFrames[k].data[o + 2] !== b0
        ) {
          varies = true;
          break;
        }
      }
      if (varies) animMask[y * w + x] = 1;
    }
  }

  // Protect the static NB3 hull pixels (animMask === 0) so rotor frames NEVER cause hull jitter!
  // Any isolated 1px rotor-center axle hub surrounded solely by animMask inherits Track S's
  // constant hub color so it stays connected to the spinning rotor blades with 0 jitter & 0 orphans.
  const staticMask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) staticMask[i] = animMask[i] ? 0 : 1;

  const staticHull = nb3Frame0.data.slice();
  const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const staticKeyAt = (buf, x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return -1;
    const idx = y * w + x;
    if (!staticMask[idx] || buf[idx * 4 + 3] < 128) return -1;
    const o = idx * 4;
    return (buf[o] << 16) | (buf[o + 1] << 8) | buf[o + 2];
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (!staticMask[idx] || staticHull[idx * 4 + 3] < 128) continue;
      let staticNb = 0;
      for (const [dx, dy] of DIRS4) {
        if (staticKeyAt(staticHull, x + dx, y + dy) >= 0) staticNb++;
      }
      if (staticNb === 0) {
        // Isolated 1px rotor center axle surrounded by spinning blades -> use exact Track S axle pixel
        const o = idx * 4;
        staticHull[o] = origFrames[0].data[o];
        staticHull[o + 1] = origFrames[0].data[o + 1];
        staticHull[o + 2] = origFrames[0].data[o + 2];
        staticHull[o + 3] = origFrames[0].data[o + 3];
      }
    }
  }
  for (let pass = 0; pass < 16; pass++) {
    let changed = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const c = staticKeyAt(staticHull, x, y);
        if (c < 0) continue;
        let same = 0;
        const counts = new Map();
        for (const [dx, dy] of DIRS4) {
          const nc = staticKeyAt(staticHull, x + dx, y + dy);
          if (nc < 0) continue;
          if (nc === c) same++;
          counts.set(nc, (counts.get(nc) || 0) + 1);
        }
        if (same === 0 && counts.size > 0) {
          let bestCol = c, bestN = -1;
          for (const [k, n] of counts) {
            if (n > bestN || (n === bestN && k < bestCol)) { bestN = n; bestCol = k; }
          }
          const o = (y * w + x) * 4;
          staticHull[o] = (bestCol >> 16) & 255;
          staticHull[o + 1] = (bestCol >> 8) & 255;
          staticHull[o + 2] = bestCol & 255;
          changed++;
        }
      }
    }
    if (changed === 0) break;
  }

  const outFrames = [];
  for (let k = 0; k < 4; k++) {
    const data = staticHull.slice();
    for (let i = 0; i < w * h; i++) {
      if (!animMask[i]) continue;
      const o = i * 4;
      data[o] = origFrames[k].data[o];
      data[o + 1] = origFrames[k].data[o + 1];
      data[o + 2] = origFrames[k].data[o + 2];
      data[o + 3] = origFrames[k].data[o + 3];
    }
    // Eliminate any rotor-well orphans strictly inside animMask (staticMask 100% locked!)
    let img = eliminateAllOrphans({ width: w, height: h, data }, { maxPasses: 16, protectedMask: staticMask });
    if (countOrphanPixels(img) > 0) {
      // In-place sweep strictly inside animMask so staticMask stays bit-exact across all 4 frames
      const d = img.data.slice();
      for (let pass = 0; pass < 16; pass++) {
        let ch = 0;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const idx = y * w + x;
            if (!animMask[idx] || d[idx * 4 + 3] < 128) continue;
            const c = (d[idx * 4] << 16) | (d[idx * 4 + 1] << 8) | d[idx * 4 + 2];
            let same = 0;
            const counts = new Map();
            for (const [dx, dy] of DIRS4) {
              const nx = x + dx, ny = y + dy;
              if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
              const no = (ny * w + nx) * 4;
              if (d[no + 3] < 128) continue;
              const nc = (d[no] << 16) | (d[no + 1] << 8) | d[no + 2];
              if (nc === c) same++;
              counts.set(nc, (counts.get(nc) || 0) + 1);
            }
            if (same === 0 && counts.size > 0) {
              let bestCol = c, bestN = -1;
              for (const [kc, n] of counts) {
                if (n > bestN || (n === bestN && kc < bestCol)) { bestN = n; bestCol = kc; }
              }
              const o = idx * 4;
              d[o] = (bestCol >> 16) & 255;
              d[o + 1] = (bestCol >> 8) & 255;
              d[o + 2] = bestCol & 255;
              ch++;
            }
          }
        }
        if (ch === 0) break;
      }
      img = { width: w, height: h, data: d };
    }
    outFrames.push(img);
  }
  return { frames: outFrames, animMask };
}

function validateSpriteGate(id, img, origImg, { isWreck = false } = {}) {
  const audit = auditAsset(img);
  const st = spriteStats(img);
  const errs = [];
  if (img.width !== origImg.width || img.height !== origImg.height) {
    errs.push(`size ${img.width}x${img.height} !== ${origImg.width}x${origImg.height}`);
  }
  if (audit.semiAlphaPixels > 0) errs.push(`semiAlpha=${audit.semiAlphaPixels}`);
  if (audit.forbiddenMagenta > 0) errs.push(`magenta=${audit.forbiddenMagenta}`);
  if (audit.uniqueColors > 16) errs.push(`colors=${audit.uniqueColors}>16`);
  if (st.orphans4 > 0) errs.push(`orphans4=${st.orphans4}`);
  if (st.orphans8 > 0) errs.push(`orphans8=${st.orphans8}`);
  const strays = audit.colors.filter((c) => !ALLOWED_UNITS.has(c.toLowerCase()));
  if (strays.length > 0) errs.push(`strayColors=${strays.join(',')}`);
  if (st.darkEdgeFrac < 0.35 || st.darkEdgeFrac > 0.85) {
    errs.push(`darkEdgeFrac=${st.darkEdgeFrac.toFixed(3)} outside [0.35, 0.85]`);
  }
  if (!isWreck && st.litDelta <= 0.08) {
    errs.push(`litDelta=${st.litDelta.toFixed(3)} <= 0.08`);
  }
  // Exact 0-pixel alpha lock vs 4d0e92c baseline
  let alphaDiff = 0;
  for (let i = 0; i < img.width * img.height; i++) {
    if ((img.data[i * 4 + 3] > 0) !== (origImg.data[i * 4 + 3] > 0)) alphaDiff++;
  }
  if (alphaDiff > 0) errs.push(`alphaDiff=${alphaDiff}`);

  if (errs.length > 0) {
    throw new Error(`Art-bible gate failed for ${id}: ${errs.join('; ')}`);
  }
  return { audit, st };
}

/** Render a crisp 4x Before vs After QA contact board for all 18 upgraded sprites. */
function renderQaBoard(pairs, outPath) {
  const scale = 4;
  const pad = 16;
  const cols = 3; // 3 Before|After pairs per row -> 6 rows for 18 sprites
  const maxSprW = Math.max(...pairs.map((p) => p.before.width));
  const maxSprH = Math.max(...pairs.map((p) => p.before.height));
  const pairW = maxSprW * scale * 2 + 12;
  const cellH = maxSprH * scale + 12;
  const rows = Math.ceil(pairs.length / cols);
  const W = pad + cols * (pairW + pad);
  const H = pad + rows * (cellH + pad);
  const data = new Uint8Array(W * H * 4);

  // Subtle dark slate checkerboard so both pale steel & #0b0d1a shadow outlines read clearly
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const chk = ((x >> 4) ^ (y >> 4)) & 1;
      const o = (y * W + x) * 4;
      const c = chk ? [30, 38, 52] : [22, 28, 40];
      data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
    }
  }

  const blitScaled = (spr, cx, cy) => {
    const up = scaleNearest(spr, scale);
    const ox = Math.floor(cx - up.width / 2);
    const oy = Math.floor(cy - up.height / 2);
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

  for (let idx = 0; idx < pairs.length; idx++) {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const xBase = pad + c * (pairW + pad);
    const yBase = pad + r * (cellH + pad);
    const cy = yBase + Math.floor(cellH / 2);
    const halfW = Math.floor(pairW / 2);

    // Gold vertical divider between BEFORE (left) and AFTER (right) in each cell
    const divX = xBase + halfW;
    for (let y = yBase + 4; y < yBase + cellH - 4; y++) {
      for (let dx = -1; dx <= 1; dx++) {
        const o = (y * W + divX + dx) * 4;
        data[o] = 242; data[o + 1] = 196; data[o + 2] = 44; data[o + 3] = 255;
      }
    }
    // Cell border frame
    for (let x = xBase; x < xBase + pairW; x++) {
      for (const yy of [yBase, yBase + cellH - 1]) {
        const o = (yy * W + x) * 4;
        data[o] = 74; data[o + 1] = 88; data[o + 2] = 112; data[o + 3] = 255;
      }
    }
    for (let y = yBase; y < yBase + cellH; y++) {
      for (const xx of [xBase, xBase + pairW - 1]) {
        const o = (y * W + xx) * 4;
        data[o] = 74; data[o + 1] = 88; data[o + 2] = 112; data[o + 3] = 255;
      }
    }

    blitScaled(pairs[idx].before, xBase + Math.floor(halfW / 2), cy);
    blitScaled(pairs[idx].after, xBase + halfW + Math.floor(halfW / 2), cy);
  }

  writePng(outPath, { width: W, height: H, data });
}

function buildAll() {
  const packs = prepareReferences();
  for (const packName of ['c-seaair', 'core-a']) {
    const srcDir = join(REPO_ROOT, 'assets/sprites', packName, 'nb3_sources');
    mkdirSync(srcDir, { recursive: true });
    writeFileSync(join(srcDir, 'config.json'), JSON.stringify(PACK_CONFIG, null, 2) + '\n');
  }

  const qaPairs = [];
  const builtById = new Map();
  const iouMap = new Map();

  for (const spec of UNIT_SPECS) {
    const pack = packs[spec.pack];
    const srcDir = join(REPO_ROOT, 'assets/sprites', spec.pack, 'nb3_sources');
    const rawPath = join(GEN_DIR, `${spec.id}.png`);
    if (!existsSync(rawPath)) {
      throw new Error(`Missing raw NB3 generation ${rawPath}. Run with --generate first.`);
    }
    const entry = pack.byId.get(spec.id);
    const origImg = cropRect(pack.sheet, entry.x, entry.y, entry.w, entry.h);
    const nb3Raw = decodeImageAny(rawPath);

    const { img: snapped, rawIoU } = snapUnitToSilhouette(origImg, nb3Raw, spec);
    iouMap.set(spec.id, rawIoU);

    if (spec.isBossDrone) {
      const origFrames = [0, 1, 2, 3].map((k) => {
        const e = pack.byId.get(`v8s_boss_drone_${k}`);
        return cropRect(pack.sheet, e.x, e.y, e.w, e.h);
      });
      const { frames } = buildCoherentBossDroneFrames(snapped, origFrames);
      for (let k = 0; k < 4; k++) {
        const fid = `v8s_boss_drone_${k}`;
        const gate = validateSpriteGate(fid, frames[k], origFrames[k], { isWreck: false });
        writePng(join(srcDir, `${fid}.png`), frames[k]);
        builtById.set(fid, { img: frames[k], gate });
        qaPairs.push({ id: fid, before: origFrames[k], after: frames[k] });
        console.log(
          `  [OK] ${fid.padEnd(28)} IoU=${rawIoU.toFixed(2)} cols=${String(gate.audit.uniqueColors).padStart(2)} ` +
            `de=${gate.st.darkEdgeFrac.toFixed(2)} lit=${gate.st.litDelta.toFixed(2)} luma=${gate.st.meanLuma.toFixed(2)} ` +
            `orph=${gate.st.orphans4}/${gate.st.orphans8}`,
        );
      }
      continue;
    }

    const gate = validateSpriteGate(spec.id, snapped, origImg, { isWreck: spec.isWreck });
    writePng(join(srcDir, `${spec.id}.png`), snapped);
    builtById.set(spec.id, { img: snapped, gate });
    qaPairs.push({ id: spec.id, before: origImg, after: snapped });
    console.log(
      `  [OK] ${spec.id.padEnd(28)} IoU=${rawIoU.toFixed(2)} cols=${String(gate.audit.uniqueColors).padStart(2)} ` +
        `de=${gate.st.darkEdgeFrac.toFixed(2)} lit=${gate.st.litDelta.toFixed(2)} luma=${gate.st.meanLuma.toFixed(2)} ` +
        `orph=${gate.st.orphans4}/${gate.st.orphans8}`,
    );
  }

  // Verify wreck darkness invariant: sea_convoy_wreck must be darker than live sea_convoy_hull
  const liveLuma = builtById.get('v8l_sea_convoy_hull').gate.st.meanLuma;
  const wreckLuma = builtById.get('v8l_sea_convoy_wreck').gate.st.meanLuma;
  if (!(wreckLuma < liveLuma - 0.08)) {
    throw new Error(
      `Wreck contrast check failed: v8l_sea_convoy_wreck luma (${wreckLuma.toFixed(3)}) not distinctly darker than live hull (${liveLuma.toFixed(3)})`,
    );
  }
  console.log(
    `[COHERENCE OK] sea_convoy_wreck luma=${wreckLuma.toFixed(3)} < sea_convoy_hull luma=${liveLuma.toFixed(3)}`,
  );

  renderQaBoard(qaPairs, QA_BOARD_PATH);
  console.log(`[QA] Wrote 4x Before/After board (${qaPairs.length} sprites) -> ${QA_BOARD_PATH}`);
}

function checkAll() {
  const packs = {
    'c-seaair': loadBaselinePack('c-seaair'),
    'core-a': loadBaselinePack('core-a'),
  };
  for (const packName of ['c-seaair', 'core-a']) {
    const cfgPath = join(REPO_ROOT, 'assets/sprites', packName, 'nb3_sources/config.json');
    if (!existsSync(cfgPath)) throw new Error(`Missing ${cfgPath}`);
    const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
    if (cfg.alphaLock !== true || cfg.zeroOrphans !== true || cfg.maxColors !== 16) {
      throw new Error(`${cfgPath}: expected { alphaLock: true, zeroOrphans: true, maxColors: 16 }`);
    }
  }

  let count = 0;
  const checked = new Map();
  for (const spec of UNIT_SPECS) {
    const pack = packs[spec.pack];
    const srcDir = join(REPO_ROOT, 'assets/sprites', spec.pack, 'nb3_sources');
    const ids = spec.isBossDrone
      ? ['v8s_boss_drone_0', 'v8s_boss_drone_1', 'v8s_boss_drone_2', 'v8s_boss_drone_3']
      : [spec.id];
    for (const id of ids) {
      const filePath = join(srcDir, `${id}.png`);
      if (!existsSync(filePath)) throw new Error(`Missing committed overlay ${filePath}`);
      const ov = readPng(filePath);
      const entry = pack.byId.get(id);
      const orig = cropRect(pack.sheet, entry.x, entry.y, entry.w, entry.h);
      const gate = validateSpriteGate(id, ov, orig, { isWreck: spec.isWreck });
      checked.set(id, { ov, orig, gate });
      count++;
    }
  }

  // Verify sea_convoy_wreck is darker than live sea_convoy_hull
  const liveLuma = checked.get('v8l_sea_convoy_hull').gate.st.meanLuma;
  const wreckLuma = checked.get('v8l_sea_convoy_wreck').gate.st.meanLuma;
  if (!(wreckLuma < liveLuma - 0.08)) {
    throw new Error(`Wreck luma ${wreckLuma.toFixed(3)} not darker than live hull ${liveLuma.toFixed(3)}`);
  }

  // Verify S-1 boss drone 0..3 static hull pixels are 100% identical (zero hull jitter)
  const droneOrigs = [0, 1, 2, 3].map((k) => checked.get(`v8s_boss_drone_${k}`).orig);
  const droneOvs = [0, 1, 2, 3].map((k) => checked.get(`v8s_boss_drone_${k}`).ov);
  let hullJitter = 0;
  for (let i = 0; i < 24 * 24; i++) {
    const o = i * 4;
    let baselineVaries = false;
    for (let k = 1; k < 4; k++) {
      if (
        droneOrigs[k].data[o] !== droneOrigs[0].data[o] ||
        droneOrigs[k].data[o + 1] !== droneOrigs[0].data[o + 1] ||
        droneOrigs[k].data[o + 2] !== droneOrigs[0].data[o + 2]
      ) {
        baselineVaries = true;
        break;
      }
    }
    if (baselineVaries) continue;
    for (let k = 1; k < 4; k++) {
      if (
        droneOvs[k].data[o] !== droneOvs[0].data[o] ||
        droneOvs[k].data[o + 1] !== droneOvs[0].data[o + 1] ||
        droneOvs[k].data[o + 2] !== droneOvs[0].data[o + 2]
      ) {
        hullJitter++;
      }
    }
  }
  if (hullJitter > 0) {
    throw new Error(`v8s_boss_drone_0..3 static hull jitter detected (${hullJitter} differing pixels)`);
  }

  console.log(
    `[CHECK OK] All ${count} committed NB3 sprites (11 c-seaair + 7 core-a) pass art-bible, 0-px alpha lock, wreck darkness, and boss-drone coherence gates.`,
  );
}

async function main() {
  const args = process.argv.slice(2);
  const doCheck = args.includes('--check');
  const doGen = args.includes('--generate');
  const doBuild = args.includes('--build') || (!doCheck && !doGen);
  const onlyIdx = args.indexOf('--only');
  const onlyKeys = onlyIdx >= 0 && args[onlyIdx + 1] ? args[onlyIdx + 1].split(',') : [];

  if (doCheck) {
    checkAll();
    return;
  }
  if (doGen) {
    await generateAll(onlyKeys, { force: args.includes('--force') });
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
