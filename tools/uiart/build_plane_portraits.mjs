#!/usr/bin/env node
// Fire Sharker — Round 2 Shard R2-1A: 6 Heroic 3/4 Flight Deck Hangar Portraits Builder (56x38 1x RGBA).
//
// Generates & deterministically builds 6 bespoke 16-bit Japanese arcade 3/4 front-above hangar portraits
// (one per weapon plane, plus deterministic D-100 P2 wingman livery variants with exact 0-px alpha parity)
// sized at 56x38 1x so they render at exact integer `--px` scale (112x76 at 720p, 168x114 at 1080p)
// inside `.fs-v8-plane-bay` (`height: calc(40 * var(--px))`) with ZERO clipping and ZERO overflow.
//
// Pipeline:
//   - `--generate`: Calls `callNanoBanana3Api({ model: 'gemini-nano-banana-3', background: 'TRANSPARENT',
//     aspectRatio: '4:3', imageSize: '1K' })` and writes raw 1K PNGs to gitignored
//     `agents/graphics-review/nb3-raw/r2-w1-planes/hangar-raw/`.
//   - `--snap`: Aspect-preserving snaps raw 1K NB3 portraits onto 56x38 1x transparent RGBA locked
//     strictly to curated `units.json` ramps (<=32 colors, crisp #0b0d1a outer outline, 0 semi-alpha,
//     0 forbidden magenta, 0 4-connected orphans), writes committed 1x P1 sources into
//     `assets/ui/portraits/sources/`, rebuilds final P1 + P2 PNGs + `portraits.manifest.json`, and renders
//     a 4x QA contact sheet to `agents/graphics-review/nb3-raw/r2-w1-planes/qa_hangar_portraits.png`.
//   - Default: Offline deterministic rebuild from committed `assets/ui/portraits/sources/` -> final
//     PNGs + `portraits.manifest.json`.
//   - `--check`: Offline verification of decoded pixels + manifest (never writes files, exits non-zero on mismatch).
//
// Usage:
//   GEMINI_API_KEY_FILE=... node tools/uiart/build_plane_portraits.mjs --generate --snap
//   node tools/uiart/build_plane_portraits.mjs
//   node tools/uiart/build_plane_portraits.mjs --check

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, pngPixelsEqual, readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import { buildPaletteEntries, hexToRgb, loadPaletteFile, rgbToHex, rgbToOklab } from '../artgen/clean.mjs';
import {
  auditAsset,
  callNanoBanana3Api,
  chromaSalientSnap,
  cropToAlpha,
  decodeImageAny,
  eliminateAllOrphans,
  NB3_RAW_ROOT,
  recolorSpriteByRamps,
  REPO_ROOT,
} from '../artgen/nb3.mjs';

export const PORTRAIT_W = 56;
export const PORTRAIT_H = 38;
export const MAX_PORTRAIT_COLORS = 32;

const PORTRAITS_DIR = join(REPO_ROOT, 'assets/ui/portraits');
const SOURCES_DIR = join(PORTRAITS_DIR, 'sources');
const MANIFEST_PATH = join(PORTRAITS_DIR, 'portraits.manifest.json');
const RAW_DIR = join(NB3_RAW_ROOT, 'r2-w1-planes');
const HANGAR_RAW_DIR = join(RAW_DIR, 'hangar-raw');

const UNITS = loadPaletteFile(join(REPO_ROOT, 'assets/palettes/units.json'));
const OUTLINE = UNITS.shared.outline.toLowerCase(); // #0b0d1a
const ALLOWED_UNITS = new Set([OUTLINE]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) for (const c of v) ALLOWED_UNITS.add(c.toLowerCase());
}

// D-100: Per-plane deterministic P1 signature livery -> P2 high-contrast wingman livery remaps (0-px alpha parity).
const P2_HANGAR_MAP_WASP = {
  '#44260e': '#0e2438', // pickup_gold[0] -> livery_teal[0]
  '#845014': '#1a4a64', // pickup_gold[1] -> livery_teal[1]
  '#b8860b': '#2c7c96', // marking_yellow[0] -> livery_teal[2]
  '#f2c42c': '#62758e', // pickup_gold[3] -> naval_steel[2]
  '#f0c020': '#a4b8ce', // marking_yellow[1] -> naval_steel[3]
  '#fff0a0': '#eaf2fa', // marking_yellow[2] -> naval_steel[4]
  '#fafaf4': '#22b4e0', // livery_ivory[4] -> jets_cyan[2]
};

const P2_HANGAR_MAP_LANCER = {
  '#06301c': '#0e2438', // jets_emerald[0] -> livery_teal[0]
  '#0c2a20': '#0e2438', // pickup_emerald[0] -> livery_teal[0]
  '#185838': '#2c7c96', // pickup_emerald[1] -> livery_teal[2]
  '#0e7a3c': '#2c7c96', // jets_emerald[1] -> livery_teal[2]
  '#28904c': '#a4b8ce', // pickup_emerald[2] -> naval_steel[3]
  '#50c862': '#eaf2fa', // pickup_emerald[3] -> naval_steel[4]
  '#a8f494': '#22b4e0', // pickup_emerald[4] -> jets_cyan[2]
  '#b8ffd4': '#1fd068', // glowing mint spine -> vivid emerald on white P2
  '#fafaf4': '#b8ffd4', // bright spine core -> luminous mint on white P2
};

// FS-2 Cyan Shrike P1 is crisp Arctic White + Electric Cyan, so P2 flips to high-contrast Deep Marine-Teal + Ice-Cyan
const P2_HANGAR_MAP_SHRIKE = {
  '#1a4a64': '#0e2438', // livery_teal[1] -> livery_teal[0]
  '#303d52': '#0e2438', // naval_steel[1] -> livery_teal[0]
  '#62758e': '#1a4a64', // naval_steel[2] -> livery_teal[1]
  '#9ca4b8': '#2c7c96', // livery_ivory[2] -> livery_teal[2]
  '#cad0de': '#2c7c96', // livery_ivory[3] -> livery_teal[2]
  '#eaf2fa': '#58b4c4', // naval_steel[4] -> livery_teal[3]
  '#eef6fc': '#a8e6e8', // cryo_frost[4] -> livery_teal[4]
  '#fafaf4': '#a8e6e8', // livery_ivory[4] -> livery_teal[4]
  '#0c6890': '#22b4e0', // jets_cyan[1] -> jets_cyan[2]
  '#22b4e0': '#b8f6ff', // jets_cyan[2] -> jets_cyan[3]
  '#b8f6ff': '#fafaf4', // jets_cyan[3] -> crisp white leading-edge glint
};

// MK-I Fire Shark keeps classic P1 Crimson -> P2 cool white/pale-steel + cyan-teal trim
const P2_HANGAR_MAP_FLAMER = {
  '#3a0a12': '#0e2438', // livery_red[0] -> livery_teal[0]
  '#7a1420': '#1a4a64', // livery_red[1] -> livery_teal[1]
  '#b8202a': '#62758e', // livery_red[2] -> naval_steel[2]
  '#e2483a': '#a4b8ce', // livery_red[3] -> naval_steel[3]
  '#ff8a5a': '#eaf2fa', // livery_red[4] -> naval_steel[4]
  '#6b1d20': '#1a4a64', // blimp_oxide[1] -> livery_teal[1]
  '#a6322c': '#2c7c96', // blimp_oxide[2] -> livery_teal[2]
  '#d85c44': '#a4b8ce', // blimp_oxide[3] -> naval_steel[3]
  '#f59c78': '#eaf2fa', // blimp_oxide[4] -> naval_steel[4]
  '#bfb296': '#0c6890', // canvas_cream[2] -> jets_cyan[1]
  '#f2e8cc': '#22b4e0', // canvas_cream[3] -> jets_cyan[2]
  '#f0c020': '#22b4e0', // marking_yellow[1] -> jets_cyan[2]
  '#946d2e': '#1a4a64', // brass_bronze[2] -> livery_teal[1]
  '#f2d482': '#58b4c4', // brass_bronze[4] -> livery_teal[3]
};

// HG-9 Iron Bastion P2: crisp pale naval-steel armor + rich teal-cyan engine trim & flak pods
const P2_HANGAR_MAP_BASTION = {
  '#0e1016': '#0e2438', // dark_metal[0] -> livery_teal[0]
  '#22262c': '#303d52', // carrier_deck[0] -> naval_steel[1]
  '#464c54': '#a4b8ce', // carrier_deck[1] -> naval_steel[3]
  '#737a80': '#eaf2fa', // carrier_deck[2] -> naval_steel[4]
  '#a7aaa6': '#fafaf4', // carrier_deck[3] -> livery_ivory[4]
  '#d8d6cc': '#fafaf4', // carrier_deck[4] -> livery_ivory[4]
  '#5c431e': '#0e2438', // brass_bronze[1] -> livery_teal[0]
  '#946d2e': '#1a4a64', // brass_bronze[2] -> livery_teal[1]
  '#c99c46': '#2c7c96', // brass_bronze[3] -> livery_teal[2]
  '#f2d482': '#58b4c4', // brass_bronze[4] -> livery_teal[3]
  '#f0c020': '#22b4e0', // marking_yellow[1] -> jets_cyan[2]
  '#fff0a0': '#b8f6ff', // marking_yellow[2] -> jets_cyan[3]
  '#827660': '#62758e', // canvas_cream[1] -> naval_steel[2]
  '#f2e8cc': '#eaf2fa', // canvas_cream[3] -> naval_steel[4]
  '#fff0a8': '#b8f6ff', // core_amber[4] -> jets_cyan[3]
};

const P2_HANGAR_MAP_CHAKRAM = {
  '#0a1230': '#0e2438', // ace_navy[0] -> livery_teal[0]
  '#0e1e52': '#1a4a64', // ace_cobalt[0] -> livery_teal[1]
  '#142a66': '#62758e', // ace_navy[1] -> naval_steel[2]
  '#1f45a0': '#9ca4b8', // ace_navy[2] -> livery_ivory[2]
  '#2a5cc4': '#cad0de', // ace_cobalt[1] -> livery_ivory[3]
  '#4383e2': '#eaf2fa', // ace_cobalt[2] -> naval_steel[4]
  '#78acf2': '#0c6890', // blade shadow -> jets_cyan[1]
  '#c2dcfa': '#22b4e0', // blade mid -> jets_cyan[2]
  '#eef6fc': '#b8f6ff', // blade rim -> jets_cyan[3]
  '#fafaf4': '#b8f6ff', // blade glint -> jets_cyan[3]
};

export const HANGAR_SPECS = [
  {
    weaponId: 'wpn_seeker',
    callsign: 'VX-5 Volt Wasp',
    fileBase: 'portrait_wpn_seeker',
    p2Map: P2_HANGAR_MAP_WASP,
    palette: [
      '#0b0d1a',
      ...UNITS.pickup_gold,
      ...UNITS.marking_yellow,
      ...UNITS.steel,
      ...UNITS.dark_metal.slice(0, 3),
      ...UNITS.glass,
      ...UNITS.jets_volt,
      '#fafaf4',
    ],
    prompt:
      'Heroic 16-bit Japanese arcade aircraft select-screen portrait (Toaplan Fire Shark / Raizing Battle Garegga / Metal Slug pixel art style) of the VX-5 Volt Wasp fighter jet seen from a dramatic 3/4 front-above angle banking slightly toward lower-left. ' +
      'Design: compact electric yellow-gold twin-boom interceptor jet with twin forward nose prongs, bright glowing lime-green wingtip lightning pods, glowing yellow-green striped tail reactor core, riveted metallic wasp-yellow fuselage armor plates, recessed dark steel air intakes, and glossy blue-cyan specular bubble canopy. ' +
      'Lighting: warm crisp sunlight from top-left highlighting beveled golden-yellow edges and canopy glass glint, rich dark shadows on underside, crisp dark navy-black pixel outline (#0b0d1a). ' +
      'Composition: fills ~85% of the 4:3 frame cleanly with no cropped wingtips, pure transparent background, ZERO pedestal, ZERO floor, ZERO smoke/clouds, ZERO text, ZERO magenta/pink.',
  },
  {
    weaponId: 'wpn_beam',
    callsign: 'PL-7 Prism Lancer',
    fileBase: 'portrait_wpn_beam',
    p2Map: P2_HANGAR_MAP_LANCER,
    palette: [
      '#0b0d1a',
      ...UNITS.pickup_emerald,
      ...UNITS.jets_emerald,
      ...UNITS.steel,
      ...UNITS.dark_metal.slice(0, 3),
      ...UNITS.glass,
      '#fafaf4', '#fff0a0',
    ],
    prompt:
      'Heroic 16-bit Japanese arcade aircraft select-screen portrait (Toaplan Fire Shark / Raizing Battle Garegga / Metal Slug pixel art style) of the PL-7 Prism Lancer interceptor jet seen from a dramatic 3/4 front-above angle banking slightly toward lower-left. ' +
      'Design: sleek elongated emerald-jade delta-wing needle interceptor with razor-sharp nose lance, forward nose canards, incandescent glowing mint-white dorsal prism rail running along the spine, beveled metallic emerald delta wings, recessed gunmetal steel vents, and sleek specular glass canopy. ' +
      'Lighting: warm crisp sunlight from top-left highlighting beveled emerald wings and canopy glass reflection, rich dark shadows underneath, crisp dark navy-black pixel outline (#0b0d1a). ' +
      'Composition: fills ~85% of the 4:3 frame cleanly with no cropped nose or wingtips, pure transparent background, ZERO pedestal, ZERO floor, ZERO smoke/clouds, ZERO text, ZERO magenta/pink.',
  },
  {
    weaponId: 'wpn_spread',
    callsign: 'FS-2 Cyan Shrike',
    fileBase: 'portrait_wpn_spread',
    p2Map: P2_HANGAR_MAP_SHRIKE,
    palette: [
      '#0b0d1a',
      ...UNITS.naval_steel,
      ...UNITS.livery_ivory,
      ...UNITS.livery_teal.slice(1, 3),
      ...UNITS.steel,
      ...UNITS.dark_metal.slice(0, 3),
      ...UNITS.glass,
      ...UNITS.jets_cyan,
      '#eef6fc',
    ],
    prompt:
      'Heroic 16-bit Japanese arcade aircraft select-screen portrait (Toaplan Fire Shark / Raizing Battle Garegga / Metal Slug pixel art style) of the FS-2 Cyan Shrike tactical fighter jet seen from a dramatic 3/4 front-above angle banking slightly toward lower-left. ' +
      'Design: wide swept-wing arctic pearl-white tactical strike fighter with vivid electric-cyan glowing leading wing edges, twin angled vertical tailfins, twin boxy recessed gunmetal engine intakes, riveted metallic white-silver wing armor plates, and gleaming specular glass cockpit canopy. ' +
      'Lighting: warm crisp sunlight from top-left highlighting beveled pearl-white wing edges and canopy glint, deep cool steel shadows below, crisp dark navy-black pixel outline (#0b0d1a). ' +
      'Composition: fills ~85% of the 4:3 frame cleanly with no cropped wingtips, pure transparent background, ZERO pedestal, ZERO floor, ZERO smoke/clouds, ZERO text, ZERO magenta/pink.',
  },
  {
    weaponId: 'wpn_flamer',
    callsign: 'MK-I Fire Shark',
    fileBase: 'portrait_wpn_flamer',
    p2Map: P2_HANGAR_MAP_FLAMER,
    palette: [
      '#0b0d1a',
      ...UNITS.livery_red,
      ...UNITS.blimp_oxide.slice(1, 4),
      ...UNITS.steel,
      ...UNITS.dark_metal.slice(0, 3),
      ...UNITS.glass,
      ...UNITS.canvas_cream.slice(1),
      ...UNITS.brass_bronze.slice(2),
      '#fafaf4', '#f0c020',
    ],
    prompt:
      'Heroic 16-bit Japanese arcade aircraft select-screen portrait (Toaplan 1989 Fire Shark / Raizing Battle Garegga / Metal Slug pixel art style) of the iconic MK-I Fire Shark crimson twin-wing biplane fighter seen from a dramatic 3/4 front-above angle banking slightly toward lower-left. ' +
      'Design: chunky muscular 1989 crimson twin-wing biplane with bold painted shark-eye and ferocious white shark-tooth grin on the radial nose cowling, spinning metallic silver nose propeller blades, crisp white-and-gold double wing stripes, riveted crimson metal wings with interplane struts, and specular glossy glass bubble canopy. ' +
      'Lighting: warm crisp sunlight from top-left illuminating upper wing ribs, gold trim, and canopy glint, deep dark shadows below, crisp dark navy-black pixel outline (#0b0d1a). ' +
      'Composition: fills ~85% of the 4:3 frame cleanly with no cropped wingtips, pure transparent background, ZERO pedestal, ZERO floor, ZERO smoke/clouds, ZERO text, ZERO magenta/pink.',
  },
  {
    weaponId: 'wpn_flame',
    callsign: 'HG-9 Iron Bastion',
    fileBase: 'portrait_wpn_flame',
    p2Map: P2_HANGAR_MAP_BASTION,
    // STRICT: ZERO cobalt/blue ramps on HG-9 Iron Bastion P1 (D-098 / D-100)!
    palette: [
      '#0b0d1a',
      ...UNITS.carrier_deck,
      ...UNITS.dark_metal.slice(0, 2),
      ...UNITS.foundry_iron.slice(0, 4),
      ...UNITS.canvas_cream.slice(1),
      ...UNITS.brass_bronze,
      ...UNITS.marking_yellow,
      ...UNITS.core_amber.slice(3),
      '#fafaf4',
    ],
    prompt:
      'Heroic 16-bit Japanese arcade aircraft select-screen portrait (Toaplan Fire Shark / Raizing Battle Garegga / Metal Slug pixel art style) of the HG-9 Iron Bastion heavy armored twin-boom flak gunship seen from a dramatic 3/4 front-above angle banking slightly toward lower-left. ' +
      'Design: massive wide heavy armored battleship gunmetal-steel twin-boom assault prop gunship with two thick armored charcoal engine pods and twin propellers, gleaming solar-brass and gold pressurized flak canisters mounted along the wings, thick riveted battleship gunmetal armor plates, warm amber-gold armored cockpit visor glass, twin tail booms joined by heavy stabilizer bar. ' +
      'CRITICAL COLOR CONSTRAINT: Strictly neutral battleship gunmetal steel, dark charcoal iron, warm solar brass-gold, and cream-white ONLY — ABSOLUTELY ZERO blue, ZERO cobalt, ZERO cyan, ZERO teal anywhere on the plane! ' +
      'Lighting: warm crisp sunlight from top-left highlighting beveled gunmetal armor and solar brass canisters, deep dark shadows underneath, crisp dark navy-black pixel outline (#0b0d1a). ' +
      'Composition: fills ~85% of the 4:3 frame cleanly with no cropped wingtips, pure transparent background, ZERO pedestal, ZERO floor, ZERO smoke/clouds, ZERO text, ZERO magenta/pink.',
  },
  {
    weaponId: 'wpn_chakram',
    callsign: 'KX-6 Cobalt Glaive',
    fileBase: 'portrait_wpn_chakram',
    p2Map: P2_HANGAR_MAP_CHAKRAM,
    palette: [
      '#0b0d1a',
      ...UNITS.ace_navy.slice(0, 3),
      ...UNITS.ace_cobalt,
      ...UNITS.steel,
      ...UNITS.dark_metal.slice(0, 3),
      ...UNITS.glass,
      '#eef6fc', '#fafaf4',
    ],
    prompt:
      'Heroic 16-bit Japanese arcade aircraft select-screen portrait (Toaplan Fire Shark / Raizing Battle Garegga / Metal Slug pixel art style) of the KX-6 Cobalt Glaive crescent flying-wing interceptor jet seen from a dramatic 3/4 front-above angle banking slightly toward lower-left. ' +
      'Design: razor-wide royal cobalt-blue crescent boomerang flying wing with forward-curving crescent blade prongs, gleaming ice-silver leading wing edges, open circular ice-cobalt chakram launcher bay in the central hub, twin angled gunmetal rear nacelles with small canted tailfins, riveted metallic royal-cobalt armor panels, and glossy cyan-blue glass bubble canopy. ' +
      'Lighting: warm crisp sunlight from top-left highlighting beveled cobalt wings and ice-silver blade glint, deep navy shadows underneath, crisp dark navy-black pixel outline (#0b0d1a). ' +
      'Composition: fills ~85% of the 4:3 frame cleanly with no cropped wingtips, pure transparent background, ZERO pedestal, ZERO floor, ZERO smoke/clouds, ZERO text, ZERO magenta/pink.',
  },
];

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function reduceColors(img, paletteHexes, maxColors) {
  const { width: w, height: h, data } = img;
  const counts = new Map();
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (data[o + 3] < 128) continue;
    const hx = rgbToHex(data[o], data[o + 1], data[o + 2]);
    counts.set(hx, (counts.get(hx) || 0) + 1);
  }
  if (counts.size <= maxColors) return img;
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const kept = new Set();
  if (counts.has(OUTLINE)) kept.add(OUTLINE);
  for (const [hx] of sorted) {
    if (kept.size >= maxColors) break;
    kept.add(hx);
  }
  const entries = buildPaletteEntries([...kept]);
  const out = data.slice();
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (out[o + 3] < 128) continue;
    const hx = rgbToHex(out[o], out[o + 1], out[o + 2]);
    if (kept.has(hx)) continue;
    const lab = rgbToOklab(out[o], out[o + 1], out[o + 2]);
    let best = entries[0], bestD = Infinity;
    for (const e of entries) {
      const d = (lab[0] - e.lab[0]) ** 2 * 1.1 + (lab[1] - e.lab[1]) ** 2 * 1.4 + (lab[2] - e.lab[2]) ** 2 * 1.4;
      if (d < bestD) { bestD = d; best = e; }
    }
    out[o] = best.rgb[0]; out[o + 1] = best.rgb[1]; out[o + 2] = best.rgb[2]; out[o + 3] = 255;
  }
  return { width: w, height: h, data: out };
}

function classifySignatureFeature(r, g, b, weaponId) {
  // Electric cyan (Shrike leading edges) & glossy cyan-blue glass canopy
  if (weaponId !== 'wpn_flame' && b > r + 28 && g > r + 10) return 'cyan_glass';
  if (weaponId !== 'wpn_flame' && b > r + 32) return 'cyan_glass';
  // Emerald rail (Lancer) / Volt lime pods & reactor (Wasp)
  if (g > r + 18 || (g > 165 && r > 130 && b < 115)) return 'green_energy';
  // Bright cream/white stripes, shark teeth, specular canopy glint
  if (r > 215 && g > 200 && b > 175) return 'bright_trim';
  // Warm gold/brass trim & fuel canisters (Fire Shark stripes, Torch Bulwark canisters/visor)
  if (r > 185 && g > 135 && b < 110 && r - g < 75) return 'gold_trim';
  return null;
}

function nearestPal(r, g, b, palEntries, lWeight = 1.05, cWeight = 1.55) {
  const lab = rgbToOklab(r, g, b);
  let best = palEntries[0], bestD = Infinity;
  for (const e of palEntries) {
    const dL = (lab[0] - e.lab[0]) * lWeight;
    const dA = (lab[1] - e.lab[1]) * cWeight;
    const dB = (lab[2] - e.lab[2]) * cWeight;
    const d = dL * dL + dA * dA + dB * dB;
    if (d < bestD) { bestD = d; best = e; }
  }
  return best;
}

/**
 * Aspect-preserving feature-aware snap of a 1K transparent NB3 hangar portrait into exact
 * `PORTRAIT_W x PORTRAIT_H` (`56x38`) with 1px transparent safety margin, crisp 1px `#0b0d1a`
 * outer silhouette outline, strict `units.json` palette membership, `<= 32` colors, 0 semi-alpha,
 * 0 magenta, and 0 4-connected orphans.
 */
function snapHangarPortrait(rawImg, spec) {
  const alphaThresh = spec.weaponId === 'wpn_flamer' ? 145 : 105;
  const cropped = cropToAlpha(rawImg, { alphaThreshold: alphaThresh, pad: 0 });
  // Fit strictly inside (PORTRAIT_W - 2) x (PORTRAIT_H - 2) = 54 x 36 so 1px outer outline never clips!
  const innerMaxW = PORTRAIT_W - 2;
  const innerMaxH = PORTRAIT_H - 2;
  const scale = Math.min(innerMaxW / cropped.width, innerMaxH / cropped.height);
  const fitW = Math.max(8, Math.round(cropped.width * scale));
  const fitH = Math.max(8, Math.round(cropped.height * scale));

  // Slight contrast punch so metallic bevels, intakes & highlights stay vivid at 56x38
  const sw = cropped.width, sh = cropped.height;
  const sdata = cropped.data.slice();
  for (let i = 0; i < sw * sh; i++) {
    const o = i * 4;
    if (sdata[o + 3] < alphaThresh) continue;
    for (let c = 0; c < 3; c++) {
      sdata[o + c] = Math.max(0, Math.min(255, Math.round((sdata[o + c] - 122) * 1.15 + 122)));
    }
  }

  const dedupPal = [...new Set(spec.palette.map((c) => c.toLowerCase()))];
  const palEntries = buildPaletteEntries(dedupPal);
  const snappedData = new Uint8Array(fitW * fitH * 4);
  const accentTag = new Array(fitW * fitH).fill(null);

  for (let ty = 0; ty < fitH; ty++) {
    const y0 = Math.floor((ty * sh) / fitH);
    const y1 = Math.max(y0 + 1, Math.floor(((ty + 1) * sh) / fitH));
    const stepY = Math.max(1, Math.floor((y1 - y0) / 6));
    for (let tx = 0; tx < fitW; tx++) {
      const x0 = Math.floor((tx * sw) / fitW);
      const x1 = Math.max(x0 + 1, Math.floor(((tx + 1) * sw) / fitW));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 6));

      const all = [];
      const feats = new Map();
      let totalCells = 0;
      for (let sy = y0; sy < y1; sy += stepY) {
        for (let sx = x0; sx < x1; sx += stepX) {
          totalCells++;
          const o = (sy * sw + sx) * 4;
          if (sdata[o + 3] >= alphaThresh) {
            const r = sdata[o], g = sdata[o + 1], b = sdata[o + 2];
            all.push([r, g, b, 0.299 * r + 0.587 * g + 0.114 * b]);
            const f = classifySignatureFeature(r, g, b, spec.weaponId);
            if (f) {
              if (!feats.has(f)) feats.set(f, []);
              feats.get(f).push([r, g, b, 0.299 * r + 0.587 * g + 0.114 * b]);
            }
          }
        }
      }
      if (all.length === 0 || all.length / Math.max(1, totalCells) < 0.38) continue;

      // Pick the strongest non-crimson signature feature if it occupies >= 18% of opaque cell pixels
      let chosenFeat = null;
      let chosenList = null;
      for (const [fname, flist] of feats) {
        if (flist.length >= Math.max(2, Math.ceil(all.length * 0.18))) {
          if (!chosenList || flist.length > chosenList.length) {
            chosenFeat = fname;
            chosenList = flist;
          }
        }
      }

      let rep;
      if (chosenList) {
        chosenList.sort((a, b) => a[3] - b[3]);
        rep = chosenList[Math.floor(chosenList.length * 0.6)];
        accentTag[ty * fitW + tx] = chosenFeat;
      } else {
        // Dark mechanical/recess contrast: preserve crisp interior shadow lines
        const darks = all.filter((s) => s[3] < 48);
        if (darks.length >= all.length * 0.48) {
          darks.sort((a, b) => a[3] - b[3]);
          rep = darks[Math.floor(darks.length / 2)];
        } else {
          all.sort((a, b) => a[3] - b[3]);
          rep = all[Math.floor(all.length / 2)];
        }
      }

      const p = nearestPal(rep[0], rep[1], rep[2], palEntries);
      const d = (ty * fitW + tx) * 4;
      snappedData[d] = p.rgb[0];
      snappedData[d + 1] = p.rgb[1];
      snappedData[d + 2] = p.rgb[2];
      snappedData[d + 3] = 255;
    }
  }

  // Preserve 1px-thin diagonal signature stripes (e.g. Shrike electric-cyan leading edges, Fire Shark
  // white/gold stripes) by bridging diagonal accent pixels orthogonally so 0-orphan cleanup keeps them!
  const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const DIAG4 = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  const snapCopy = snappedData.slice();
  const keyBuf = (buf, x, y) => {
    if (x < 0 || y < 0 || x >= fitW || y >= fitH) return -1;
    const o = (y * fitW + x) * 4;
    if (buf[o + 3] < 128) return -1;
    return (buf[o] << 16) | (buf[o + 1] << 8) | buf[o + 2];
  };
  for (let y = 0; y < fitH; y++) {
    for (let x = 0; x < fitW; x++) {
      const f = accentTag[y * fitW + x];
      if (!f) continue;
      const c = keyBuf(snapCopy, x, y);
      if (c < 0) continue;
      let hasOrthoSame = false;
      for (const [dx, dy] of DIRS4) {
        if (keyBuf(snappedData, x + dx, y + dy) === c) { hasOrthoSame = true; break; }
      }
      if (hasOrthoSame) continue;
      // Check if it's part of a diagonal accent line; if so, bridge one adjacent opaque non-accent pixel
      for (const [dx, dy] of DIAG4) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < fitW && ny < fitH && accentTag[ny * fitW + nx] === f) {
          // Bridge through (x + dx, y) if opaque and not already an accent
          const bx = x + dx, by = y;
          const bo = (by * fitW + bx) * 4;
          if (snappedData[bo + 3] >= 128 && !accentTag[by * fitW + bx]) {
            snappedData[bo] = (c >> 16) & 255;
            snappedData[bo + 1] = (c >> 8) & 255;
            snappedData[bo + 2] = c & 255;
            break;
          }
          const bx2 = x, by2 = y + dy;
          const bo2 = (by2 * fitW + bx2) * 4;
          if (snappedData[bo2 + 3] >= 128 && !accentTag[by2 * fitW + bx2]) {
            snappedData[bo2] = (c >> 16) & 255;
            snappedData[bo2 + 1] = (c >> 8) & 255;
            snappedData[bo2 + 2] = c & 255;
            break;
          }
        }
      }
    }
  }

  // Center on 56x38 canvas
  const out = new Uint8Array(PORTRAIT_W * PORTRAIT_H * 4);
  const ox = Math.floor((PORTRAIT_W - fitW) / 2);
  const oy = Math.floor((PORTRAIT_H - fitH) / 2);
  for (let y = 0; y < fitH; y++) {
    for (let x = 0; x < fitW; x++) {
      const si = (y * fitW + x) * 4;
      if (snappedData[si + 3] < 128) continue;
      const di = ((oy + y) * PORTRAIT_W + (ox + x)) * 4;
      out[di] = snappedData[si];
      out[di + 1] = snappedData[si + 1];
      out[di + 2] = snappedData[si + 2];
      out[di + 3] = 255;
    }
  }

  // Add crisp 1px #0b0d1a dark outer outline on transparent pixels orthogonally adjacent to opaque body
  const snapMask = new Uint8Array(PORTRAIT_W * PORTRAIT_H);
  for (let i = 0; i < PORTRAIT_W * PORTRAIT_H; i++) {
    if (out[i * 4 + 3] >= 128) snapMask[i] = 1;
  }
  const outlineRgb = hexToRgb(OUTLINE);
  for (let y = 0; y < PORTRAIT_H; y++) {
    for (let x = 0; x < PORTRAIT_W; x++) {
      const i = y * PORTRAIT_W + x;
      if (snapMask[i]) continue;
      let touches = false;
      for (const [dx, dy] of DIRS4) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < PORTRAIT_W && ny < PORTRAIT_H && snapMask[ny * PORTRAIT_W + nx]) {
          touches = true;
          break;
        }
      }
      if (touches) {
        const o = i * 4;
        out[o] = outlineRgb[0];
        out[o + 1] = outlineRgb[1];
        out[o + 2] = outlineRgb[2];
        out[o + 3] = 255;
      }
    }
  }

  let img = reduceColors({ width: PORTRAIT_W, height: PORTRAIT_H, data: out }, dedupPal, MAX_PORTRAIT_COLORS);
  img = eliminateAllOrphans(img, { maxPasses: 12 });
  img = eliminateOrphansInPlace(img);
  return img;
}

/** Gauss-Seidel in-place 4-connected orphan elimination (converges even on alternating pairs). */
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

function validatePortrait(label, img, { forbidBlue = false } = {}) {
  if (img.width !== PORTRAIT_W || img.height !== PORTRAIT_H) {
    throw new Error(`${label}: expected ${PORTRAIT_W}x${PORTRAIT_H}, got ${img.width}x${img.height}`);
  }
  const audit = auditAsset(img);
  if (audit.semiAlphaPixels > 0) throw new Error(`${label}: ${audit.semiAlphaPixels} semi-alpha pixels`);
  if (audit.forbiddenMagenta > 0) throw new Error(`${label}: ${audit.forbiddenMagenta} forbidden magenta pixels`);
  if (audit.uniqueColors > MAX_PORTRAIT_COLORS) {
    throw new Error(`${label}: ${audit.uniqueColors} colors > max ${MAX_PORTRAIT_COLORS}`);
  }
  if (audit.orphans > 0) throw new Error(`${label}: ${audit.orphans} 4-connected orphan pixels`);
  if (audit.opaquePixels < 200) throw new Error(`${label}: too few opaque pixels (${audit.opaquePixels})`);
  for (const c of audit.colors) {
    if (!ALLOWED_UNITS.has(c.toLowerCase())) {
      throw new Error(`${label}: color ${c} outside assets/palettes/units.json`);
    }
    if (forbidBlue) {
      const [r, g, b] = hexToRgb(c);
      if (b > r + 24 && b > g + 16) {
        throw new Error(`${label}: cobalt/blue color ${c} forbidden on HG-9 Torch Bulwark P1`);
      }
    }
  }
  return audit;
}

async function generateRawPortraits(onlyWeapons) {
  mkdirSync(HANGAR_RAW_DIR, { recursive: true });
  const targets = onlyWeapons.length
    ? HANGAR_SPECS.filter((s) => onlyWeapons.includes(s.weaponId))
    : HANGAR_SPECS;
  console.log(`[NB3] Generating ${targets.length} heroic 3/4 hangar portraits (4:3, TRANSPARENT)...`);
  await Promise.all(
    targets.map(async (spec) => {
      const outPath = join(HANGAR_RAW_DIR, `${spec.fileBase}.png`);
      const res = await callNanoBanana3Api({
        model: 'gemini-nano-banana-3',
        prompt: spec.prompt,
        background: 'TRANSPARENT',
        aspectRatio: '4:3',
        imageSize: '1K',
      });
      if (!res.images.length) throw new Error(`No image returned for ${spec.fileBase}`);
      writeFileSync(outPath, res.images[0].buffer);
      console.log(`  [OK] ${spec.fileBase} (${res.images[0].buffer.length} bytes)`);
    }),
  );
}

function snapRawToSources(onlyWeapons = []) {
  mkdirSync(SOURCES_DIR, { recursive: true });
  const targets = onlyWeapons.length
    ? HANGAR_SPECS.filter((s) => onlyWeapons.includes(s.weaponId))
    : HANGAR_SPECS;
  for (const spec of targets) {
    const rawPath = join(HANGAR_RAW_DIR, `${spec.fileBase}.png`);
    if (!existsSync(rawPath)) {
      throw new Error(`Missing raw hangar portrait ${rawPath}. Run with --generate first.`);
    }
    const rawImg = decodeImageAny(rawPath);
    const snapped = snapHangarPortrait(rawImg, spec);
    const audit = validatePortrait(spec.fileBase, snapped, { forbidBlue: spec.weaponId === 'wpn_flame' });
    writePng(join(SOURCES_DIR, `${spec.fileBase}.png`), snapped);
    console.log(
      `  [SNAPPED] ${spec.fileBase}: ${PORTRAIT_W}x${PORTRAIT_H} cols=${audit.uniqueColors} opaque=${audit.opaquePixels} orphans=${audit.orphans}`,
    );
  }
}

/** Render a 4x QA contact sheet showing all 5 hangar portraits (P1 top row, P2 bottom row) on dark flight deck bays. */
function renderHangarQaBoard(entries, outPath) {
  const scale = 4;
  const bayW = (PORTRAIT_W + 12) * scale;
  const bayH = (PORTRAIT_H + 10) * scale;
  const pad = 16;
  const W = pad + entries.length * (bayW + pad);
  const H = pad + 2 * (bayH + pad);
  const data = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const o = i * 4;
    data[o] = 17; data[o + 1] = 21; data[o + 2] = 30; data[o + 3] = 255;
  }
  const drawBay = (spr, bx, by) => {
    // Dark Flight Deck radar bay background (#0b0e18 with faint grid lines)
    for (let y = 0; y < bayH; y++) {
      for (let x = 0; x < bayW; x++) {
        const o = ((by + y) * W + (bx + x)) * 4;
        const border = x < scale || y < scale || x >= bayW - scale || y >= bayH - scale;
        const grid = !border && ((x % (8 * scale)) < scale || (y % (8 * scale)) < scale);
        if (border) {
          data[o] = 65; data[o + 1] = 74; data[o + 2] = 90; data[o + 3] = 255;
        } else if (grid) {
          data[o] = 19; data[o + 1] = 25; data[o + 2] = 38; data[o + 3] = 255;
        } else {
          data[o] = 11; data[o + 1] = 14; data[o + 2] = 24; data[o + 3] = 255;
        }
      }
    }
    const up = scaleNearest(spr, scale);
    const ox = bx + Math.floor((bayW - up.width) / 2);
    const oy = by + Math.floor((bayH - up.height) / 2);
    for (let y = 0; y < up.height; y++) {
      for (let x = 0; x < up.width; x++) {
        const si = (y * up.width + x) * 4;
        if (up.data[si + 3] < 128) continue;
        const di = ((oy + y) * W + (ox + x)) * 4;
        data[di] = up.data[si];
        data[di + 1] = up.data[si + 1];
        data[di + 2] = up.data[si + 2];
        data[di + 3] = 255;
      }
    }
  };
  entries.forEach((e, idx) => {
    const bx = pad + idx * (bayW + pad);
    drawBay(e.p1, bx, pad);
    drawBay(e.p2, bx, pad * 2 + bayH);
  });
  writePng(outPath, { width: W, height: H, data });
}

export function buildFromSources({ checkOnly = false } = {}) {
  if (!checkOnly) mkdirSync(PORTRAITS_DIR, { recursive: true });
  const manifestPortraits = [];
  const qaEntries = [];

  for (const spec of HANGAR_SPECS) {
    const srcPath = join(SOURCES_DIR, `${spec.fileBase}.png`);
    if (!existsSync(srcPath)) {
      throw new Error(`Missing committed 1x hangar source: ${srcPath}`);
    }
    const srcBuf = readFileSync(srcPath);
    const p1 = readPng(srcPath);
    const a1 = validatePortrait(`${spec.fileBase}.png`, p1, { forbidBlue: spec.weaponId === 'wpn_flame' });

    const p2 = recolorSpriteByRamps(p1, spec.p2Map);
    const a2 = validatePortrait(`${spec.fileBase}_p2.png`, p2);

    // Exact 0-px alpha parity between P1 & P2 portraits
    let alphaDiff = 0;
    for (let i = 0; i < PORTRAIT_W * PORTRAIT_H; i++) {
      if ((p1.data[i * 4 + 3] > 0) !== (p2.data[i * 4 + 3] > 0)) alphaDiff++;
    }
    if (alphaDiff !== 0) throw new Error(`${spec.fileBase}: P1/P2 alpha diff ${alphaDiff}`);

    const p1Buf = encodePng(p1);
    const p2Buf = encodePng(p2);
    const p1Path = join(PORTRAITS_DIR, `${spec.fileBase}.png`);
    const p2Path = join(PORTRAITS_DIR, `${spec.fileBase}_p2.png`);

    let finalP1Buf = p1Buf;
    let finalP2Buf = p2Buf;
    if (checkOnly) {
      if (!existsSync(p1Path)) throw new Error(`Hangar portrait missing: ${p1Path}`);
      const diskP1 = readFileSync(p1Path);
      const eq1 = pngPixelsEqual(diskP1, p1Buf);
      if (!eq1.equal) throw new Error(`Hangar portrait out of date: ${p1Path} (${eq1.reason})`);
      finalP1Buf = diskP1;

      if (!existsSync(p2Path)) throw new Error(`Hangar P2 portrait missing: ${p2Path}`);
      const diskP2 = readFileSync(p2Path);
      const eq2 = pngPixelsEqual(diskP2, p2Buf);
      if (!eq2.equal) throw new Error(`Hangar P2 portrait out of date: ${p2Path} (${eq2.reason})`);
      finalP2Buf = diskP2;
    } else {
      if (existsSync(p1Path) && pngPixelsEqual(readFileSync(p1Path), p1Buf).equal) {
        finalP1Buf = readFileSync(p1Path);
      } else {
        writeFileSync(p1Path, p1Buf);
      }
      if (existsSync(p2Path) && pngPixelsEqual(readFileSync(p2Path), p2Buf).equal) {
        finalP2Buf = readFileSync(p2Path);
      } else {
        writeFileSync(p2Path, p2Buf);
      }
    }

    qaEntries.push({ spec, p1, p2 });
    manifestPortraits.push({
      weaponId: spec.weaponId,
      callsign: spec.callsign,
      source: `sources/${spec.fileBase}.png`,
      sourceSha256: sha256(srcBuf),
      p1: `${spec.fileBase}.png`,
      p1Sha256: sha256(finalP1Buf),
      p1Colors: a1.uniqueColors,
      p2: `${spec.fileBase}_p2.png`,
      p2Sha256: sha256(finalP2Buf),
      p2Colors: a2.uniqueColors,
      width: PORTRAIT_W,
      height: PORTRAIT_H,
      semiAlphaPixels: 0,
      forbiddenMagenta: 0,
      orphans: 0,
    });
  }

  const manifest = {
    version: 1,
    generator: 'tools/uiart/build_plane_portraits.mjs',
    dimensions: { width: PORTRAIT_W, height: PORTRAIT_H },
    maxColors: MAX_PORTRAIT_COLORS,
    portraits: manifestPortraits,
  };
  const manText = JSON.stringify(manifest, null, 2) + '\n';

  if (checkOnly) {
    if (!existsSync(MANIFEST_PATH) || readFileSync(MANIFEST_PATH, 'utf8') !== manText) {
      throw new Error(`Hangar manifest out of date: ${MANIFEST_PATH}`);
    }
    console.log(`[CHECK OK] All ${manifestPortraits.length * 2} aircraft portraits + portraits.manifest.json verified byte-for-byte.`);
    return manifest;
  }

  writeFileSync(MANIFEST_PATH, manText);
  mkdirSync(RAW_DIR, { recursive: true });
  const qaPath = join(RAW_DIR, 'qa_hangar_portraits.png');
  renderHangarQaBoard(qaEntries, qaPath);
  console.log(`[BUILT] ${manifestPortraits.length * 2} aircraft portraits + portraits.manifest.json | QA -> ${qaPath}`);
  return manifest;
}

async function main() {
  const args = process.argv.slice(2);
  const checkOnly = args.includes('--check');
  const doGen = args.includes('--generate');
  const doSnap = args.includes('--snap');
  const onlyIdx = args.indexOf('--only');
  const onlyWeapons = onlyIdx >= 0 && args[onlyIdx + 1] ? args[onlyIdx + 1].split(',') : [];

  if (checkOnly) {
    buildFromSources({ checkOnly: true });
    return;
  }
  if (doGen) {
    await generateRawPortraits(onlyWeapons);
  }
  if (doSnap) {
    snapRawToSources(onlyWeapons);
  }
  buildFromSources({ checkOnly: false });
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
