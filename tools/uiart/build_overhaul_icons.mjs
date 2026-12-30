#!/usr/bin/env node
// Fire Sharker (Wave B1 + Roster v2) — 54 Bespoke Weapon Overhaul Icons Builder (18 families x 3 ranks = 54 28x28 PNGs).
//
// Pipeline:
//   1. (--extract) Extracts 18 borderless 24x24 1x family sources (`assets/ui/refit/sources/family_<familyId>.png`)
//      from the 6 gitignored Nano Banana 3 3x1 raw sheets (`agents/graphics-review/nb3-raw/wB-overhaul-icons/sheet_<w>.jpg`)
//      via `tools/artgen/nb3.mjs` (`decodeImageAny`, `cropRect`, `floodKeyBackground`, `cropToAlpha`, `chromaSalientSnap`).
//   2. (default / --check) Deterministically builds all 54 28x28 binary-alpha Overhaul icons
//      (`assets/ui/refit/overhaul_wu_<familyId>_{1,2,3}.png`) + `assets/ui/refit/overhauls.manifest.json`
//      from the 18 committed 24x24 family sources, or the bespoke
//      `family_<familyId>_r{2,3}.png` rank source where one is committed (24 today), with clear visual rank escalation:
//        - Rank 1 (_1): steel riveted bezel (`wrapRivetedBezel(..., { theme: 'steel', rank: 1 })`) + 1 rank pip
//        - Rank 2 (_2): brass riveted bezel (`theme: 'brass', rank: 2`) + warm inner glow rim + 2 rank pips
//        - Rank 3 (_3): gold Capstone bezel (`theme: 'gold', rank: 3`) + incandescent weapon-accent core boost
//                       + glowing weapon-accent aura + golden corner flares + 3 gold rank pips
//   3. (--contact) Writes a 4x nearest-neighbor contact sheet of all 54 icons (+ 6x sources sheet) to
//      gitignored `agents/graphics-review/nb3-raw/wB-overhaul-icons/contact_4x.png` for visual review.
//
// Usage:
//   node tools/uiart/build_overhaul_icons.mjs             # deterministic rebuild of 54 icons + manifest
//   node tools/uiart/build_overhaul_icons.mjs --check     # verify 42 sources + 54 icons + manifest byte-for-byte
//   node tools/uiart/build_overhaul_icons.mjs --extract   # re-extract 18 24x24 sources from raw NB3 sheets + rebuild
//   node tools/uiart/build_overhaul_icons.mjs --contact   # rebuild + write 4x inspection contact sheet

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, writePng } from '../gfx/png.mjs';
import {
  hexToRgb,
  loadPaletteFile,
  rgbToHex,
  selectPaletteColors,
} from '../artgen/clean.mjs';
import {
  auditAsset,
  chromaSalientSnap,
  cropRect,
  cropToAlpha,
  decodeImageAny,
  floodKeyBackground,
  wrapRivetedBezel,
} from '../artgen/nb3.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const REFIT_DIR = join(ROOT, 'assets/ui/refit');
const SRC_DIR = join(REFIT_DIR, 'sources');
const MANIFEST_PATH = join(REFIT_DIR, 'overhauls.manifest.json');
const RAW_DIR = join(ROOT, 'agents/graphics-review/nb3-raw/wB-overhaul-icons');

export const SOURCE_SIZE = 24;
export const ICON_SIZE = 28;
const DARK_WELL = '#120f0d';
const OUTLINE = '#0b0d1a';

// Safe non-magenta weapon highlights explicitly permitted alongside assets/palettes/units.json + #120f0d.
const SAFE_WEAPON_HIGHLIGHTS = [
  '#08e8dc',
  '#22b4e0',
  '#d8f4ff',
  '#009e4a',
  '#28f078',
  '#d8fff0',
  '#a8e030',
  '#fffaf0',
];

const UNITS = loadPaletteFile(join(ROOT, 'assets/palettes/units.json'));
const ALLOWED_HEX = new Set([
  UNITS.shared.outline.toLowerCase(),
  DARK_WELL,
  ...SAFE_WEAPON_HIGHLIGHTS.map((c) => c.toLowerCase()),
]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) {
    for (const c of v) ALLOWED_HEX.add(c.toLowerCase());
  }
}

// Per-weapon snapping sub-palettes (strict subsets of ALLOWED_HEX) & rank escalation ramps.
// Torch Bulwark (wpn_flame) strictly excludes all blue/cobalt ramps!
const WEAPON_PROFILES = {
  wpn_spread: {
    sheet: 'sheet_spread.jpg',
    subPalettes: ['steel', 'dark_metal', 'jets_cyan', 'livery_teal', 'glass', 'pickup_gold', 'marking_yellow', 'livery_orange'],
    extraColors: ['#08e8dc', '#22b4e0', '#d8f4ff', '#fffaf0'],
    // Rank 2 inner well rim + aura + specular boost
    r2Rim: '#5c431e',
    r2Aura: '#062a44',
    // Rank 3 incandescent core escalation map & glowing aura
    r3AuraOuter: '#062a44',
    r3AuraInner: '#0c6890',
    r3CoreMap: {
      '#0c6890': '#22b4e0',
      '#1a4a64': '#2c7c96',
      '#1f5a8a': '#22b4e0',
      '#2c7c96': '#22b4e0',
      '#22b4e0': '#08e8dc',
      '#58a8d8': '#08e8dc',
      '#58b4c4': '#08e8dc',
      '#08e8dc': '#b8f6ff',
      '#a8e6e8': '#d8f4ff',
      '#b8f6ff': '#d8f4ff',
      '#d8f4ff': '#fffaf0',
      '#c48c1a': '#f2c42c',
      '#f0c020': '#fff0a0',
      '#f2c42c': '#fff0a0',
    },
    r3CornerAccent: '#08e8dc',
  },
  wpn_flame: {
    sheet: 'sheet_flame.jpg',
    // HG-9 Iron Bastion (wpn_flame): cold gunmetal steel + solar brass-gold + tungsten white (ZERO orange/crimson/rust/blue).
    subPalettes: ['dark_metal', 'foundry_iron', 'carrier_deck', 'pickup_gold', 'marking_yellow'],
    extraColors: ['#fffaf0'],
    // Deterministically remap legacy warm flame tones in committed 24x24 sources into gunmetal steel + brass-gold.
    sourceColorMap: {
      '#2a1210': '#22262e',
      '#380e08': '#22262e',
      '#3a1e06': '#22262e',
      '#441418': '#22262e',
      '#57231a': '#3c424e',
      '#73200c': '#464c54',
      '#882a16': '#464c54',
      '#8a3a22': '#5a6270',
      '#7a4a0c': '#845014',
      '#b84410': '#737a80',
      '#b8602c': '#845014',
      '#bf7a14': '#c48c1a',
      '#cc581a': '#845014',
      '#e0821c': '#c48c1a',
      '#e09048': '#c48c1a',
      '#eba021': '#f0c020',
      '#f89828': '#f2c42c',
      '#ffd46a': '#fff0a0',
      '#fff0a8': '#fff0a0',
    },
    r2Rim: '#5c431e',
    r2Aura: '#22262c',
    r3AuraOuter: '#22262c',
    r3AuraInner: '#845014',
    r3CoreMap: {
      '#464c54': '#737a80',
      '#5a6270': '#a7aaa6',
      '#737a80': '#a7aaa6',
      '#a7aaa6': '#d8d6cc',
      '#44260e': '#845014',
      '#845014': '#c48c1a',
      '#b8860b': '#f2c42c',
      '#c48c1a': '#f2c42c',
      '#f0c020': '#fff0a0',
      '#f2c42c': '#fff0a0',
      '#fff0a0': '#fffaf0',
    },
    r3CornerAccent: '#f2c42c',
  },
  wpn_beam: {
    sheet: 'sheet_beam.jpg',
    subPalettes: ['steel', 'dark_metal', 'crane_gunmetal', 'jets_emerald', 'pickup_emerald'],
    extraColors: ['#009e4a', '#28f078', '#d8fff0', '#fffaf0'],
    r2Rim: '#5c431e',
    r2Aura: '#06301c',
    r3AuraOuter: '#06301c',
    r3AuraInner: '#0e7a3c',
    r3CoreMap: {
      '#0c2a20': '#0e7a3c',
      '#0e7a3c': '#009e4a',
      '#185838': '#009e4a',
      '#28904c': '#28f078',
      '#009e4a': '#28f078',
      '#1fd068': '#28f078',
      '#50c862': '#28f078',
      '#28f078': '#b8ffd4',
      '#a8f494': '#d8fff0',
      '#b8ffd4': '#d8fff0',
      '#d8fff0': '#fffaf0',
    },
    r3CornerAccent: '#28f078',
  },
  wpn_seeker: {
    sheet: 'sheet_seeker_pods.jpg',
    subPalettes: ['steel', 'dark_metal', 'crane_gunmetal', 'olive', 'armor_khaki', 'jets_volt', 'marking_yellow'],
    extraColors: ['#a8e030', '#fffaf0'],
    r2Rim: '#5c431e',
    r2Aura: '#26360a',
    r3AuraOuter: '#26360a',
    r3AuraInner: '#5a8410',
    r3CoreMap: {
      '#34421e': '#5a8410',
      '#52642c': '#7a8c40',
      '#5a7028': '#a0d620',
      '#5a8410': '#a8e030',
      '#7a8c40': '#a8e030',
      '#96ad46': '#a8e030',
      '#a0d620': '#e8ff80',
      '#a8e030': '#e8ff80',
      '#a8b860': '#e8ff80',
      '#d8e686': '#fff0a0',
      '#e8ff80': '#fffaf0',
      '#fff0a0': '#fffaf0',
    },
    r3CornerAccent: '#a8e030',
  },
  wpn_flamer: {
    sheet: 'sheet_flamer.jpg',
    subPalettes: ['dark_metal', 'crane_gunmetal', 'steel', 'livery_red', 'ship_boot_red', 'livery_orange', 'core_amber', 'livery_amber', 'pickup_gold', 'marking_yellow'],
    extraColors: ['#fffaf0'],
    r2Rim: '#5c431e',
    r2Aura: '#3a0a12',
    r3AuraOuter: '#3a0a12',
    r3AuraInner: '#7a1420',
    r3CoreMap: {
      '#6e1a1a': '#b8202a',
      '#7a1420': '#b8202a',
      '#ac2e26': '#e2483a',
      '#b8202a': '#e2483a',
      '#d85a3c': '#f89828',
      '#e2483a': '#ff8a5a',
      '#cc581a': '#f89828',
      '#ff8a5a': '#ffd46a',
      '#f89828': '#ffd46a',
      '#f2c42c': '#fff0a0',
      '#ffd46a': '#fff0a8',
      '#fff0a0': '#fffaf0',
      '#fff0a8': '#fffaf0',
    },
    r3CornerAccent: '#f89828',
  },
  wpn_chakram: {
    sheet: 'sheet_chakram.jpg',
    subPalettes: ['steel', 'dark_metal', 'crane_gunmetal', 'ace_navy', 'ace_cobalt', 'glass'],
    extraColors: ['#d8f4ff', '#fffaf0'],
    r2Rim: '#5c431e',
    r2Aura: '#0a1230',
    r3AuraOuter: '#0a1230',
    r3AuraInner: '#1f45a0',
    r3CoreMap: {
      '#0e1e52': '#1f45a0',
      '#142a66': '#2a5cc4',
      '#1f45a0': '#4383e2',
      '#2a5cc4': '#4383e2',
      '#3570d0': '#78acf2',
      '#4383e2': '#78acf2',
      '#78acf2': '#c2dcfa',
      '#82b0f4': '#c2dcfa',
      '#c2dcfa': '#d8f4ff',
      '#d8f4ff': '#fffaf0',
    },
    r3CornerAccent: '#78acf2',
  },
};

export const FAMILY_SPECS = [
  // Cyan Shrike (wpn_spread)
  { familyId: 'spread_flak',       weaponId: 'wpn_spread',  col: 0, label: 'Flak',       yShift: 0, padFrac: 0.05 },
  { familyId: 'spread_buckshot',   weaponId: 'wpn_spread',  col: 1, label: 'Buckshot',   yShift: 0, padFrac: 0.05 },
  { familyId: 'spread_ricochet',   weaponId: 'wpn_spread',  col: 2, label: 'Ricochet',   yShift: 0, padFrac: 0.05 },
  // Torch Bulwark (wpn_flame)
  { familyId: 'flame_napalm',      weaponId: 'wpn_flame',   col: 0, label: 'Napalm',     yShift: 0, padFrac: 0.05 },
  { familyId: 'flame_backdraft',   weaponId: 'wpn_flame',   col: 1, label: 'Backdraft',  yShift: 0, padFrac: 0.05 },
  { familyId: 'flame_lance',       weaponId: 'wpn_flame',   col: 2, label: 'Lance',      yShift: 0, padFrac: 0.05 },
  // Prism Lancer (wpn_beam)
  { familyId: 'beam_rail',         weaponId: 'wpn_beam',    col: 0, label: 'Rail',       yShift: 0, padFrac: 0.05 },
  { familyId: 'beam_arc',          weaponId: 'wpn_beam',    col: 1, label: 'Arc',        yShift: 0, padFrac: 0.05 },
  { familyId: 'beam_refr',         weaponId: 'wpn_beam',    col: 2, label: 'Refraction', yShift: 0, padFrac: 0.05 },
  // Volt Wasp (wpn_seeker — Roster v2 Wing-Pods families)
  { familyId: 'seeker_vector',     weaponId: 'wpn_seeker',  col: 0, label: 'Vector',     yShift: 0, padFrac: 0.05 },
  { familyId: 'seeker_whip',       weaponId: 'wpn_seeker',  col: 1, label: 'Whip',       yShift: 0, padFrac: 0.05 },
  { familyId: 'seeker_escort',     weaponId: 'wpn_seeker',  col: 2, label: 'Escort',     yShift: 0, padFrac: 0.05 },
  // MK-I Fire Shark (wpn_flamer)
  { familyId: 'flamer_hydra',      weaponId: 'wpn_flamer',  col: 0, label: 'Hydra',      yShift: 0, padFrac: 0.05 },
  { familyId: 'flamer_nova',       weaponId: 'wpn_flamer',  col: 1, label: 'Nova',       yShift: 0, padFrac: 0.04 },
  { familyId: 'flamer_dragon',     weaponId: 'wpn_flamer',  col: 2, label: 'Dragon',     yShift: -1, padFrac: 0.02, trimRightFrac: 0.14 },
  // KX-6 Cobalt Glaive (wpn_chakram)
  { familyId: 'chakram_sawlance',  weaponId: 'wpn_chakram', col: 0, label: 'Sawlance',   yShift: 0, padFrac: 0.05 },
  { familyId: 'chakram_slingshot', weaponId: 'wpn_chakram', col: 1, label: 'Slingshot',  yShift: 0, padFrac: 0.05 },
  { familyId: 'chakram_aegis',     weaponId: 'wpn_chakram', col: 2, label: 'Aegis',      yShift: 0, padFrac: 0.05 },
];

function sha256Buf(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function getWeaponPaletteEntries(weaponId) {
  const prof = WEAPON_PROFILES[weaponId];
  return selectPaletteColors(UNITS, {
    subPalettes: prof.subPalettes,
    includeShared: true,
    extraColors: prof.extraColors,
  });
}

/**
 * Center a tightly cropped RGBA sprite inside a square canvas with `padFrac` breathing margin,
 * preserving exact 1:1 aspect ratio so non-square emblems (e.g., dragon jaw) never distort.
 */
function padToSquare(img, { padFrac = 0.05, yShiftFrac = 0 } = {}) {
  const maxDim = Math.max(img.width, img.height);
  const pad = Math.max(2, Math.round(maxDim * padFrac));
  const side = maxDim + pad * 2;
  const out = new Uint8Array(side * side * 4);
  const ox = Math.floor((side - img.width) / 2);
  const oy = Math.max(0, Math.min(side - img.height, Math.floor((side - img.height) / 2 + side * yShiftFrac)));
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const si = (y * img.width + x) * 4;
      if (img.data[si + 3] < 128) continue;
      const di = ((oy + y) * side + (ox + x)) * 4;
      out[di] = img.data[si];
      out[di + 1] = img.data[si + 1];
      out[di + 2] = img.data[si + 2];
      out[di + 3] = 255;
    }
  }
  return { width: side, height: side, data: out };
}

/**
 * Remove tiny disconnected 1px floating specks (components of size 1 with no 8-connected neighbors)
 * that occasionally survive background flood-keying from JPEG compression noise.
 */
function removeIsolatedSpecks(img) {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  const isOn = (x, y) => x >= 0 && y >= 0 && x < w && y < h && img.data[(y * w + x) * 4 + 3] >= 128;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isOn(x, y)) continue;
      let nb = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (isOn(x + dx, y + dy)) nb++;
        }
      }
      if (nb === 0) {
        const o = (y * w + x) * 4;
        data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 0;
      }
    }
  }
  return { width: w, height: h, data };
}

/**
 * Extract all 15 borderless 24x24 1x family sources from the 5 raw NB3 3x1 sheets.
 */
function extractAllSources(onlyWeapons = null) {
  mkdirSync(SRC_DIR, { recursive: true });
  const sheetCache = new Map();

  for (const spec of FAMILY_SPECS) {
    if (onlyWeapons && !onlyWeapons.has(spec.weaponId)) continue;
    const prof = WEAPON_PROFILES[spec.weaponId];
    const rawPath = join(RAW_DIR, prof.sheet);
    if (!existsSync(rawPath)) {
      throw new Error(`Missing raw NB3 sheet: ${rawPath}`);
    }
    let sheet = sheetCache.get(rawPath);
    if (!sheet) {
      sheet = decodeImageAny(rawPath);
      sheetCache.set(rawPath, sheet);
    }

    const third = Math.floor(sheet.width / 3);
    const x0 = spec.col * third;
    const cw = spec.col === 2 ? sheet.width - x0 : third;
    const cell = cropRect(sheet, x0, 0, cw, sheet.height);

    // Key flat #120f0d background cleanly to transparent alpha
    const keyed = floodKeyBackground(cell, { tol: 30, seedRgb: [18, 15, 13] });
    let tight = cropToAlpha(keyed, { alphaThreshold: 128, pad: 0 });
    if (spec.trimRightFrac) {
      const keepW = Math.max(1, Math.round(tight.width * (1 - spec.trimRightFrac)));
      tight = cropToAlpha(cropRect(tight, 0, 0, keepW, tight.height), { alphaThreshold: 128, pad: 0 });
    }
    const squared = padToSquare(tight, {
      padFrac: spec.padFrac,
      yShiftFrac: spec.yShift / SOURCE_SIZE,
    });

    const palEntries = getWeaponPaletteEntries(spec.weaponId);
    let snapped = chromaSalientSnap(squared, SOURCE_SIZE, SOURCE_SIZE, palEntries, {
      lWeight: 1.06,
      chromaWeight: 2.2,
      saliencyChroma: 46,
      saliencyLuma: 208,
      saliencyFrac: 0.2,
      alphaThreshold: 128,
      alphaCoverage: 0.34,
      zeroOrphans: false,
    });
    snapped = removeIsolatedSpecks(snapped);

    const st = auditAsset(snapped);
    if (st.forbiddenMagenta > 0) {
      throw new Error(`Source ${spec.familyId}: ${st.forbiddenMagenta} forbidden magenta px`);
    }
    if (st.semiAlphaPixels > 0) {
      throw new Error(`Source ${spec.familyId}: ${st.semiAlphaPixels} semi-alpha px`);
    }
    const offPal = st.colors.filter((c) => !ALLOWED_HEX.has(c.toLowerCase()));
    if (offPal.length > 0) {
      throw new Error(`Source ${spec.familyId}: off-palette colors ${offPal.join(', ')}`);
    }

    const outPath = join(SRC_DIR, `family_${spec.familyId}.png`);
    writePng(outPath, snapped);
    console.log(
      `  source family_${spec.familyId}.png ${SOURCE_SIZE}x${SOURCE_SIZE} (${st.opaquePixels} px, ${st.uniqueColors} cols, 0 magenta)`,
    );
  }
}

function setPx(img, x, y, hexStr) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const [r, g, b] = hexToRgb(hexStr);
  const o = (y * img.width + x) * 4;
  img.data[o] = r;
  img.data[o + 1] = g;
  img.data[o + 2] = b;
  img.data[o + 3] = 255;
}

function getPxHex(img, x, y) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return null;
  const o = (y * img.width + x) * 4;
  if (img.data[o + 3] < 128) return null;
  return rgbToHex(img.data[o], img.data[o + 1], img.data[o + 2]);
}

/**
 * Draw crisp bottom-right rank pips (1 / 2 / 3) as 2x2 glowing jewels in a dark #0b0d1a micro-tray
 * tucked cleanly inside the 24x24 inner well without overlapping the (25,25) corner rivet.
 */
function drawRankPips(iconImg, rank) {
  // Each pip is 2x2 at y=23..24, spaced by 1px #0b0d1a separator:
  //   pip 0 (rightmost): x=22..23
  //   pip 1 (middle):    x=19..20
  //   pip 2 (leftmost):  x=16..17
  const pipCols =
    rank === 3
      ? { top: '#fffaf0', bot: '#f2c42c' }
      : rank === 2
        ? { top: '#fff0a0', bot: '#c99c46' }
        : { top: '#d0dce8', bot: '#93a4b8' };

  const xLeft = 24 - rank * 3; // rank 1 -> 21, rank 2 -> 18, rank 3 -> 15
  // Dark #0b0d1a backing tray (1px border above & left & between pips; bottom touches y=25 well edge)
  for (let y = 22; y <= 25; y++) {
    for (let x = xLeft; x <= 24; x++) {
      setPx(iconImg, x, y, OUTLINE);
    }
  }
  for (let i = 0; i < rank; i++) {
    const px = 22 - i * 3;
    setPx(iconImg, px, 23, pipCols.top);
    setPx(iconImg, px + 1, 23, pipCols.top);
    setPx(iconImg, px, 24, pipCols.bot);
    setPx(iconImg, px + 1, 24, pipCols.bot);
  }
}

/**
 * Build one 28x28 ranked icon deterministically from its committed 24x24 borderless source.
 *
 * Visual escalation across Ranks 1 -> 2 -> 3:
 *   - Rank 1: steel riveted bezel, clean #120f0d well with 1px SE drop shadow, 1 steel pip.
 *   - Rank 2: brass riveted bezel, warm recessed inner glow rim + tight weapon-dark halo,
 *             subtle bright-core lift, 2 brass-gold pips.
 *   - Rank 3 Capstone: gold riveted bezel, incandescent weapon-accent core boost inside emblem,
 *             vivid 2-ring weapon-accent aura in well, golden corner flares + bevel gleam, 3 gold pips.
 */
function buildRankedIcon(srcImg, spec, rank) {
  const prof = WEAPON_PROFILES[spec.weaponId];
  const W = SOURCE_SIZE;
  const H = SOURCE_SIZE;

  // Apply deterministic profile sourceColorMap (e.g. wpn_flame gunmetal-steel + brass-gold remap) before aura & rank boost.
  let mappedSrc = srcImg;
  if (prof.sourceColorMap) {
    mappedSrc = { width: W, height: H, data: srcImg.data.slice() };
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const hx = getPxHex(srcImg, x, y);
        if (hx && prof.sourceColorMap[hx]) {
          setPx(mappedSrc, x, y, prof.sourceColorMap[hx]);
        }
      }
    }
  }

  const isSrcOpaque = (x, y) =>
    x >= 0 && y >= 0 && x < W && y < H && mappedSrc.data[(y * W + x) * 4 + 3] >= 128;

  // Build 24x24 interior composite (opaque with #120f0d well + rank-specific backdrop + boosted emblem)
  const inner = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      setPx(inner, x, y, DARK_WELL);
    }
  }

  // Classify emissive (high-chroma or incandescent) source pixels vs dark neutral steel/iron hardware
  // so Rank 2 / Rank 3 energy auras radiate vividly around weapon energy without muddying steel hulls!
  const isSrcEmissive = (x, y) => {
    if (!isSrcOpaque(x, y)) return false;
    const o = (y * W + x) * 4;
    const r = mappedSrc.data[o];
    const g = mappedSrc.data[o + 1];
    const b = mappedSrc.data[o + 2];
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    return chroma >= 58 || lum >= 220;
  };

  // Compute Manhattan distance (1 or 2) from emissive energy pixels and opaque silhouette
  const nearEnergy1 = new Uint8Array(W * H);
  const nearEnergy2 = new Uint8Array(W * H);
  const nearBody1 = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (isSrcOpaque(x, y)) continue;
      let e1 = false;
      let e2 = false;
      let b1 = false;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const man = Math.abs(dx) + Math.abs(dy);
          if (man === 0 || man > 2) continue;
          if (man === 1 && isSrcOpaque(x + dx, y + dy)) b1 = true;
          if (isSrcEmissive(x + dx, y + dy)) {
            if (man === 1) e1 = true;
            else e2 = true;
          }
        }
      }
      if (e1) nearEnergy1[y * W + x] = 1;
      else if (e2) nearEnergy2[y * W + x] = 1;
      if (b1) nearBody1[y * W + x] = 1;
    }
  }

  // Backdrop treatment per rank
  if (rank === 1) {
    // Crisp 1px SE hard drop shadow for figure-ground pop on #120f0d well
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (!isSrcOpaque(x, y) && isSrcOpaque(x - 1, y - 1)) {
          setPx(inner, x, y, OUTLINE);
        }
      }
    }
  } else if (rank === 2) {
    // Tight weapon-dark energy halo around luminous energy pixels + crisp shadow on steel hardware
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = y * W + x;
        if (nearEnergy1[idx]) {
          setPx(inner, x, y, prof.r2Aura);
        } else if (!isSrcOpaque(x, y) && isSrcOpaque(x - 1, y - 1)) {
          setPx(inner, x, y, OUTLINE);
        }
      }
    }
    // Warm inner glow rim along the inner perimeter (x=0,23 / y=0,23 of the 24x24 well)
    for (let i = 1; i < W - 1; i++) {
      setPx(inner, i, 0, '#946d2e');
      setPx(inner, 0, i, '#946d2e');
      setPx(inner, i, H - 1, prof.r2Rim);
      setPx(inner, W - 1, i, prof.r2Rim);
    }
  } else {
    // Rank 3 Capstone: vivid weapon-accent aura around luminous energy + deep dark-accent lift around hardware
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = y * W + x;
        if (nearEnergy1[idx]) {
          setPx(inner, x, y, prof.r3AuraInner);
        } else if (nearEnergy2[idx] && ((x + y) & 1) === 0) {
          setPx(inner, x, y, prof.r3AuraOuter);
        } else if (nearBody1[idx]) {
          setPx(inner, x, y, OUTLINE);
        }
      }
    }
    // Warm golden inner glow border along recessed well edge
    for (let i = 1; i < W - 1; i++) {
      setPx(inner, i, 0, '#c99c46');
      setPx(inner, 0, i, '#c99c46');
      setPx(inner, i, H - 1, '#946d2e');
      setPx(inner, W - 1, i, '#946d2e');
    }
  }

  // Composite emblem foreground with rank-specific incandescent escalation
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!isSrcOpaque(x, y)) continue;
      let hx = getPxHex(mappedSrc, x, y);
      if (rank === 2) {
        // Gentle Rank 2 energy polish: promote mid-bright highlights only when surrounded by interior pixels
        if (
          isSrcOpaque(x - 1, y) &&
          isSrcOpaque(x + 1, y) &&
          isSrcOpaque(x, y - 1) &&
          isSrcOpaque(x, y + 1) &&
          prof.r3CoreMap[hx] &&
          prof.r3CoreMap[hx] !== '#fffaf0'
        ) {
          // Subtle inner glow without matching Rank 3's full white-hot capstone surge
          const [r, g, b] = hexToRgb(hx);
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          if (lum > 145) {
            hx = prof.r3CoreMap[hx];
          }
        }
      } else if (rank === 3) {
        // Vivid Capstone incandescent weapon-accent core boost!
        if (prof.r3CoreMap[hx]) {
          hx = prof.r3CoreMap[hx];
        }
      }
      setPx(inner, x, y, hx);
    }
  }

  // Wrap in Fire Sharker's deterministic 28x28 riveted cabinet bezel
  const theme = rank === 3 ? 'gold' : rank === 2 ? 'brass' : 'steel';
  const wrapped = wrapRivetedBezel(inner, { theme, rank, bgHex: DARK_WELL });

  // Additional Rank 2 / Rank 3 bezel polish (strictly within ALLOWED_HEX)
  if (rank === 2) {
    // Crisp top-left brass rail shine
    setPx(wrapped, 2, 1, '#fff0a0');
    setPx(wrapped, 3, 1, '#fff0a0');
    setPx(wrapped, 1, 2, '#fff0a0');
    setPx(wrapped, 1, 3, '#fff0a0');
  } else if (rank === 3) {
    // Golden Capstone corner flares + bright incandescent top-left rail gleam + weapon-accent notch pips
    // Top-left golden flare
    setPx(wrapped, 1, 1, '#fffaf0');
    setPx(wrapped, 2, 1, '#fffaf0');
    setPx(wrapped, 3, 1, '#fff0a0');
    setPx(wrapped, 1, 2, '#fffaf0');
    setPx(wrapped, 1, 3, '#fff0a0');
    setPx(wrapped, 2, 2, '#fffaf0');
    // Top-right golden flare
    setPx(wrapped, ICON_SIZE - 2, 1, '#fff0a0');
    setPx(wrapped, ICON_SIZE - 3, 1, '#f2c42c');
    setPx(wrapped, ICON_SIZE - 2, 2, '#f89828');
    setPx(wrapped, ICON_SIZE - 3, 2, '#fffaf0');
    // Bottom-left golden flare
    setPx(wrapped, 1, ICON_SIZE - 2, '#fff0a0');
    setPx(wrapped, 2, ICON_SIZE - 2, '#f89828');
    setPx(wrapped, 1, ICON_SIZE - 3, '#f2c42c');
    setPx(wrapped, 2, ICON_SIZE - 3, '#fff0a0');
    // Bottom-right corner gleam
    setPx(wrapped, ICON_SIZE - 2, ICON_SIZE - 2, '#f89828');
    setPx(wrapped, ICON_SIZE - 3, ICON_SIZE - 3, '#fff0a0');
    // Subtle weapon-accent center crown pips on top & left bezel rails (2px wide so 0 orphans!)
    setPx(wrapped, 13, 1, prof.r3CornerAccent);
    setPx(wrapped, 14, 1, prof.r3CornerAccent);
    setPx(wrapped, 1, 13, prof.r3CornerAccent);
    setPx(wrapped, 1, 14, prof.r3CornerAccent);
  }

  // Crisp bottom-right rank pips (1 / 2 / 3)
  drawRankPips(wrapped, rank);

  return wrapped;
}

/**
 * Nearest-neighbor upscale helper for crisp pixel-art contact sheets.
 */
function blitScaled(dst, src, dx, dy, scale) {
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const si = (y * src.width + x) * 4;
      if (src.data[si + 3] < 128) continue;
      for (let sy = 0; sy < scale; sy++) {
        for (let sx = 0; sx < scale; sx++) {
          const di = ((dy + y * scale + sy) * dst.width + (dx + x * scale + sx)) * 4;
          dst.data[di] = src.data[si];
          dst.data[di + 1] = src.data[si + 1];
          dst.data[di + 2] = src.data[si + 2];
          dst.data[di + 3] = 255;
        }
      }
    }
  }
}

/**
 * Write 4x nearest-neighbor contact sheet (5 planes x 3 families x 3 ranks = 45 icons)
 * plus a 6x sources inspection sheet into gitignored RAW_DIR.
 */
function writeContactSheets(builtIcons, loadedSources) {
  mkdirSync(RAW_DIR, { recursive: true });
  const scale = 4;
  const cell = ICON_SIZE * scale; // 112px
  const rankGap = 6;
  const famGap = 20;
  const rowGap = 16;
  const pad = 16;

  const famW = cell * 3 + rankGap * 2;
  const sheetW = pad * 2 + famW * 3 + famGap * 2;
  const weaponOrder = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer', 'wpn_chakram'];
  const sheetH = pad * 2 + cell * weaponOrder.length + rowGap * (weaponOrder.length - 1);
  const sheet = { width: sheetW, height: sheetH, data: new Uint8Array(sheetW * sheetH * 4) };
  for (let y = 0; y < sheetH; y++) {
    for (let x = 0; x < sheetW; x++) {
      setPx(sheet, x, y, '#0b0d1a');
    }
  }

  for (let r = 0; r < weaponOrder.length; r++) {
    const fams = FAMILY_SPECS.filter((f) => f.weaponId === weaponOrder[r]);
    const y0 = pad + r * (cell + rowGap);
    for (let f = 0; f < fams.length; f++) {
      const fam = fams[f];
      const fx = pad + f * (famW + famGap);
      for (let rk = 1; rk <= 3; rk++) {
        const icon = builtIcons.get(`wu_${fam.familyId}_${rk}`);
        blitScaled(sheet, icon, fx + (rk - 1) * (cell + rankGap), y0, scale);
      }
    }
  }
  const contactPath = join(RAW_DIR, 'contact_4x.png');
  writePng(contactPath, sheet);
  console.log(`Wrote 4x contact sheet: ${contactPath} (${sheetW}x${sheetH})`);

  // Also write 6x borderless sources inspection sheet (6 planes x 3 families)
  const sScale = 6;
  const sCell = SOURCE_SIZE * sScale; // 144px
  const sGap = 14;
  const sW = pad * 2 + sCell * 3 + sGap * 2;
  const sH = pad * 2 + sCell * weaponOrder.length + sGap * (weaponOrder.length - 1);
  const sSheet = { width: sW, height: sH, data: new Uint8Array(sW * sH * 4) };
  for (let y = 0; y < sH; y++) {
    for (let x = 0; x < sW; x++) {
      setPx(sSheet, x, y, DARK_WELL);
    }
  }
  for (let r = 0; r < weaponOrder.length; r++) {
    const fams = FAMILY_SPECS.filter((f) => f.weaponId === weaponOrder[r]);
    const y0 = pad + r * (sCell + sGap);
    for (let f = 0; f < fams.length; f++) {
      const srcImg = loadedSources.get(fams[f].familyId);
      blitScaled(sSheet, srcImg, pad + f * (sCell + sGap), y0, sScale);
    }
  }
  const srcSheetPath = join(RAW_DIR, 'sources_6x.png');
  writePng(srcSheetPath, sSheet);
  console.log(`Wrote 6x sources sheet: ${srcSheetPath} (${sW}x${sH})`);
}

function main() {
  const argv = process.argv.slice(2);
  const args = new Set(argv);
  const checkOnly = args.has('--check');
  const doExtract = args.has('--extract');
  const doContact = args.has('--contact');
  const onlyIdx = argv.indexOf('--only');
  const onlyWeapons = onlyIdx >= 0 && argv[onlyIdx + 1] ? new Set(argv[onlyIdx + 1].split(',')) : null;

  if (doExtract) {
    if (checkOnly) throw new Error('--extract and --check are mutually exclusive');
    extractAllSources(onlyWeapons);
  }

  mkdirSync(REFIT_DIR, { recursive: true });
  const existingManifest =
    checkOnly && existsSync(MANIFEST_PATH) ? JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) : null;

  const sourcesManifest = [];
  const iconsManifest = [];
  const builtIcons = new Map();
  const loadedSources = new Map();

  const loadValidatedSource = (spec, srcRel) => {
    const srcPath = join(ROOT, srcRel);
    if (!existsSync(srcPath)) {
      throw new Error(`Missing 24x24 source: ${srcPath}`);
    }
    const srcBuf = readFileSync(srcPath);
    const srcImg = readPng(srcPath);
    if (srcImg.width !== SOURCE_SIZE || srcImg.height !== SOURCE_SIZE) {
      throw new Error(`${srcRel}: expected ${SOURCE_SIZE}x${SOURCE_SIZE}, got ${srcImg.width}x${srcImg.height}`);
    }
    const srcAudit = auditAsset(srcImg);
    if (srcAudit.forbiddenMagenta > 0) {
      throw new Error(`${srcRel}: ${srcAudit.forbiddenMagenta} forbidden magenta px`);
    }
    if (srcAudit.semiAlphaPixels > 0) {
      throw new Error(`${srcRel}: ${srcAudit.semiAlphaPixels} semi-alpha px`);
    }
    const srcOffPal = srcAudit.colors.filter((c) => !ALLOWED_HEX.has(c.toLowerCase()));
    if (srcOffPal.length > 0) {
      throw new Error(`${srcRel}: off-palette colors ${srcOffPal.join(', ')}`);
    }
    if (spec.weaponId === 'wpn_flame') {
      const profile = WEAPON_PROFILES.wpn_flame;
      const flameAllowed = new Set([
        ...selectPaletteColors(UNITS, {
          subPalettes: profile.subPalettes,
          includeShared: true,
          extraColors: [DARK_WELL, ...profile.extraColors],
        }).map((e) => e.hex.toLowerCase()),
        ...Object.keys(profile.sourceColorMap ?? {}).map((c) => c.toLowerCase()),
      ]);
      const badFlame = srcAudit.colors.filter((c) => !flameAllowed.has(c.toLowerCase()));
      if (badFlame.length > 0) {
        throw new Error(`${srcRel}: wpn_flame source violates zero-blue iron-bastion palette: ${badFlame.join(', ')}`);
      }
    }
    return { srcRel, srcImg, srcAudit, srcHash: sha256Buf(srcBuf) };
  };

  for (const spec of FAMILY_SPECS) {
    const baseSrc = loadValidatedSource(spec, `assets/ui/refit/sources/family_${spec.familyId}.png`);
    loadedSources.set(spec.familyId, baseSrc.srcImg);
    sourcesManifest.push({
      familyId: spec.familyId,
      weaponId: spec.weaponId,
      rank: 1,
      path: baseSrc.srcRel,
      width: SOURCE_SIZE,
      height: SOURCE_SIZE,
      opaquePixels: baseSrc.srcAudit.opaquePixels,
      uniqueColors: baseSrc.srcAudit.uniqueColors,
      forbiddenMagenta: 0,
      semiAlphaPixels: 0,
      sha256: baseSrc.srcHash,
    });

    for (const rank of [1, 2, 3]) {
      let rankSrc = baseSrc;
      if (rank === 2 || rank === 3) {
        const overrideRel = `assets/ui/refit/sources/family_${spec.familyId}_r${rank}.png`;
        if (existsSync(join(ROOT, overrideRel))) {
          rankSrc = loadValidatedSource(spec, overrideRel);
          sourcesManifest.push({
            familyId: spec.familyId,
            weaponId: spec.weaponId,
            rank,
            path: rankSrc.srcRel,
            width: SOURCE_SIZE,
            height: SOURCE_SIZE,
            opaquePixels: rankSrc.srcAudit.opaquePixels,
            uniqueColors: rankSrc.srcAudit.uniqueColors,
            forbiddenMagenta: 0,
            semiAlphaPixels: 0,
            sha256: rankSrc.srcHash,
          });
        }
      }
      const id = `wu_${spec.familyId}_${rank}`;
      const iconImg = buildRankedIcon(rankSrc.srcImg, spec, rank);
      if (iconImg.width !== ICON_SIZE || iconImg.height !== ICON_SIZE) {
        throw new Error(`${id}: expected ${ICON_SIZE}x${ICON_SIZE}, got ${iconImg.width}x${iconImg.height}`);
      }
      const st = auditAsset(iconImg);
      if (st.forbiddenMagenta > 0) {
        throw new Error(`${id}: ${st.forbiddenMagenta} forbidden magenta px`);
      }
      if (st.semiAlphaPixels > 0) {
        throw new Error(`${id}: ${st.semiAlphaPixels} semi-alpha px`);
      }
      const offPal = st.colors.filter((c) => !ALLOWED_HEX.has(c.toLowerCase()));
      if (offPal.length > 0) {
        throw new Error(`${id}: off-palette colors ${offPal.join(', ')}`);
      }

      const buf = encodePng(iconImg);
      const hash = sha256Buf(buf);
      const rel = `overhaul_${id}.png`;
      const outPath = join(REFIT_DIR, rel);

      if (checkOnly) {
        if (!existsSync(outPath)) throw new Error(`Missing ${outPath}`);
        const diskHash = sha256Buf(readFileSync(outPath));
        if (diskHash !== hash) {
          throw new Error(`Mismatch ${rel}: disk ${diskHash} vs built ${hash}`);
        }
        const mEntry = existingManifest?.icons?.find((e) => e.id === id);
        if (mEntry?.outputSha256 !== hash) {
          throw new Error(`Manifest SHA mismatch for ${rel}`);
        }
      } else {
        writePng(outPath, iconImg);
      }

      builtIcons.set(id, iconImg);
      iconsManifest.push({
        id,
        weaponId: spec.weaponId,
        familyId: spec.familyId,
        rank,
        isCapstone: rank === 3,
        output: `assets/ui/refit/${rel}`,
        source: rankSrc.srcRel,
        width: ICON_SIZE,
        height: ICON_SIZE,
        uniqueColors: st.uniqueColors,
        colors: [...st.colors].sort(),
        orphans: st.orphans,
        forbiddenMagenta: 0,
        semiAlphaPixels: 0,
        outputSha256: hash,
      });
    }
  }

  const manifest = {
    version: 1,
    task: 'wB-overhaul-icons',
    generator: 'tools/uiart/build_overhaul_icons.mjs',
    paletteFile: 'assets/palettes/units.json',
    darkWell: DARK_WELL,
    safeWeaponHighlights: SAFE_WEAPON_HIGHLIGHTS,
    sourceDimensions: { width: SOURCE_SIZE, height: SOURCE_SIZE },
    dimensions: { width: ICON_SIZE, height: ICON_SIZE },
    familyCount: FAMILY_SPECS.length,
    iconCount: iconsManifest.length,
    sources: sourcesManifest,
    icons: iconsManifest,
  };
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;

  if (checkOnly) {
    if (!existsSync(MANIFEST_PATH)) throw new Error(`Missing ${MANIFEST_PATH}`);
    if (readFileSync(MANIFEST_PATH, 'utf8') !== manifestText) {
      throw new Error('overhauls.manifest.json does not match deterministic build');
    }
    console.log(
      `overhaul-icons --check OK (${sourcesManifest.length} sources + ${iconsManifest.length} 28x28 icons verified, strict palette, 0 magenta, 0 semi-alpha)`,
    );
  } else {
    writeFileSync(MANIFEST_PATH, manifestText, 'utf8');
    console.log(
      `Built ${iconsManifest.length} overhaul icons (${ICON_SIZE}x${ICON_SIZE}) + ${MANIFEST_PATH}`,
    );
    if (doContact) {
      writeContactSheets(builtIcons, loadedSources);
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
