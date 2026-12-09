#!/usr/bin/env node
// Fire Sharker (Wave B2) — Deterministic System Module Icons (28x28) & Debrief Award Stamps (36x36) Builder.
//
// Builds:
//   - 18 bespoke System Module icons (`assets/ui/refit/mod_<moduleId>.png`, 28x28 binary-alpha)
//     by wrapping committed 24x24 borderless NB3 sources (`assets/ui/refit/sources/mod_<moduleId>.png`)
//     in category-themed Fire Sharker riveted bezels (`wrapRivetedBezel`, rank 1).
//   - 4 bespoke Debrief Award stamps (`assets/ui/debrief/stamp_<kind>.png`, 36x36 transparent binary-alpha)
//     from committed 36x36 NB3 sources (`assets/ui/debrief/sources/stamp_<kind>.png`) with crisp `#0b0d1a`
//     outline, strict palette lock, and 0 magenta / 0 semi-alpha guarantees.
//   - Deterministic SHA-256 + audit manifests:
//       * `assets/ui/refit/modules.manifest.json`
//       * `assets/ui/debrief/stamps.manifest.json`
//
// Usage:
//   node tools/uiart/build_module_icons.mjs               # deterministic rebuild from committed sources
//   node tools/uiart/build_module_icons.mjs --check       # verify committed PNGs + manifests byte-for-byte
//   node tools/uiart/build_module_icons.mjs --import-raw  # re-extract committed sources from gitignored raw NB3 sheets + build + contact sheet

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import {
  hexToRgb,
  loadPaletteFile,
  selectPaletteColors,
} from '../artgen/clean.mjs';
import {
  auditAsset,
  chromaSalientSnap,
  cropRect,
  cropToAlpha,
  decodeImageAny,
  floodKeyBackground,
  NB3_RAW_ROOT,
  wrapRivetedBezel,
} from '../artgen/nb3.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const REFIT_DIR = join(ROOT, 'assets/ui/refit');
const REFIT_SRC_DIR = join(REFIT_DIR, 'sources');
const MODULES_MANIFEST_PATH = join(REFIT_DIR, 'modules.manifest.json');

const DEBRIEF_DIR = join(ROOT, 'assets/ui/debrief');
const DEBRIEF_SRC_DIR = join(DEBRIEF_DIR, 'sources');
const STAMPS_MANIFEST_PATH = join(DEBRIEF_DIR, 'stamps.manifest.json');

const RAW_DIR = join(NB3_RAW_ROOT, 'wB-module-debrief-icons');
const CONTACT_SHEET_PATH = join(RAW_DIR, 'contact_4x.png');

export const MODULE_INNER_SIZE = 24;
export const MODULE_FINAL_SIZE = 28;
export const MODULE_MINI_SIZE = 16;
export const STAMP_SIZE = 36;

// 1px crisp category rim colors for 16x16 SWAP drawer mini icons (exact units.json + EXTRA_PALETTE_COLORS hexes)
const MINI_RIM_COLORS = {
  aegis: { hi: '#58d8f0', mid: '#22b4e0', lo: '#0e2438' },
  thrusters: { hi: '#f2c42c', mid: '#f89828', lo: '#57231a' },
  ordnance: { hi: '#ff8a5a', mid: '#e2483a', lo: '#7a1420' },
  cap_graze: { hi: '#a8e030', mid: '#7a8c40', lo: '#34421e' },
  utility: { hi: '#f2e8cc', mid: '#bfb296', lo: '#4f4038' },
};

// Strict palette lock: assets/palettes/units.json + #120f0d dark well + safe non-magenta weapon/bezel highlights
export const EXTRA_PALETTE_COLORS = [
  '#120f0d', // dark icon well
  '#08e8dc', // cyan highlight
  '#58d8f0', // aegis bezel / cyan mid-hi
  '#22b4e0', // cyan mid
  '#d8f4ff', // cyan bright core
  '#009e4a', // emerald mid
  '#28f078', // emerald bright
  '#d8fff0', // emerald core
  '#a8e030', // volt-lime cap_graze
  '#fffaf0', // warm specular white
];

// Curated cohesive 16-bit material ramps from assets/palettes/units.json so all 18 modules & 4 stamps
// share unified steel, brass, crimson, flame, cyan, cryo, olive, emerald, and volt-lime shading without speckle.
const COHESIVE_SUB_PALETTES = [
  'steel',
  'crane_gunmetal',
  'brass_bronze',
  'pickup_gold',
  'marking_yellow',
  'livery_red',
  'livery_orange',
  'core_amber',
  'olive',
  'pickup_emerald',
  'jets_emerald',
  'jets_volt',
  'jets_cyan',
  'glass',
  'cryo_frost',
  'canvas_cream',
  'rust',
];

const UNITS = loadPaletteFile(join(ROOT, 'assets/palettes/units.json'));
const SNAP_PALETTE_ENTRIES = selectPaletteColors(UNITS, {
  subPalettes: COHESIVE_SUB_PALETTES,
  includeShared: true,
  extraColors: EXTRA_PALETTE_COLORS,
});
// Verification set accepts any colour in units.json + EXTRA_PALETTE_COLORS
const FULL_PALETTE_ENTRIES = selectPaletteColors(UNITS, {
  includeShared: true,
  extraColors: EXTRA_PALETTE_COLORS,
});
const ALLOWED_HEX = new Set(FULL_PALETTE_ENTRIES.map((e) => e.hex.toLowerCase()));

// Exact 18 System Modules matching src/content/systemModules.ts (canonical ordinal order)
export const MODULE_SPECS = [
  // Sheet 1 (3x2): Aegis (4) + Thrusters (2)
  { id: 'sys_aegis_cell',            ordinal: 0,  category: 'aegis',     name: 'Aegis Cell',            sheet: 'sheet_mod_1.jpg', col: 0, row: 0 },
  { id: 'sys_aegis_fast_lockout',    ordinal: 1,  category: 'aegis',     name: 'Reinforced Capacitor',  sheet: 'sheet_mod_1.jpg', col: 1, row: 0 },
  { id: 'sys_aegis_shield_ram',      ordinal: 2,  category: 'aegis',     name: 'Aegis Ramming Prow',    sheet: 'sheet_mod_1.jpg', col: 2, row: 0 },
  { id: 'sys_aegis_quick_mint',      ordinal: 3,  category: 'aegis',     name: 'Cryo-Cooled Cells',     sheet: 'sheet_mod_1.jpg', col: 0, row: 1 },
  { id: 'sys_thruster_afterburner',  ordinal: 4,  category: 'thrusters', name: 'Afterburner Thrusters', sheet: 'sheet_mod_1.jpg', col: 1, row: 1 },
  { id: 'sys_thruster_overdrive',    ordinal: 5,  category: 'thrusters', name: 'Vector Thrusters',      sheet: 'sheet_mod_1.jpg', col: 2, row: 1 },
  // Sheet 2 (3x2): Thrusters (1) + Ordnance (4) + Cap/Graze (1)
  { id: 'sys_thruster_stabilizers',  ordinal: 6,  category: 'thrusters', name: 'All-Weather Stabilizers', sheet: 'sheet_mod_2.jpg', col: 0, row: 0 },
  { id: 'sys_ord_bay_expansion',     ordinal: 7,  category: 'ordnance',  name: 'Ordnance Rack',         sheet: 'sheet_mod_2.jpg', col: 1, row: 0 },
  { id: 'sys_ord_napalm_barrage',    ordinal: 8,  category: 'ordnance',  name: 'Napalm Barrage',        sheet: 'sheet_mod_2.jpg', col: 2, row: 0 },
  { id: 'sys_ord_shrapnel_burst',    ordinal: 9,  category: 'ordnance',  name: 'Bomb Shrapnel',         sheet: 'sheet_mod_2.jpg', col: 0, row: 1 },
  { id: 'sys_ord_score_emp',         ordinal: 10, category: 'ordnance',  name: 'EMP Harvester',         sheet: 'sheet_mod_2.jpg', col: 1, row: 1 },
  { id: 'sys_cap_graze_radar',       ordinal: 11, category: 'cap_graze', name: 'Graze Radar',           sheet: 'sheet_mod_2.jpg', col: 2, row: 1 },
  // Sheet 3 (3x2): Cap/Graze (3) + Utility (3)
  { id: 'sys_cap_graze_siphon',      ordinal: 12, category: 'cap_graze', name: 'Graze Siphon',          sheet: 'sheet_mod_3.jpg', col: 0, row: 0 },
  { id: 'sys_cap_kill_surge',        ordinal: 13, category: 'cap_graze', name: 'Kill Surge',            sheet: 'sheet_mod_3.jpg', col: 1, row: 0 },
  { id: 'sys_cap_emergency_bulwark', ordinal: 14, category: 'cap_graze', name: 'Emergency Bulwark',     sheet: 'sheet_mod_3.jpg', col: 2, row: 0 },
  { id: 'sys_util_medal_tractor',    ordinal: 15, category: 'utility',   name: 'Tractor Array',         sheet: 'sheet_mod_3.jpg', col: 0, row: 1 },
  { id: 'sys_util_point_defense',    ordinal: 16, category: 'utility',   name: 'Point-Defense Drone',   sheet: 'sheet_mod_3.jpg', col: 1, row: 1 },
  { id: 'sys_util_ace_telemetry',    ordinal: 17, category: 'utility',   name: 'Ace Telemetry',         sheet: 'sheet_mod_3.jpg', col: 2, row: 1 },
];

export const STAMP_SPECS = [
  { kind: 'full_dismantle', label: 'Full Dismantle', sheet: 'sheet_stamps.jpg', col: 0, row: 0 },
  { kind: 'no_hit',         label: 'Stage No-Hit',   sheet: 'sheet_stamps.jpg', col: 1, row: 0 },
  { kind: 'victory',        label: 'Campaign Clear', sheet: 'sheet_stamps.jpg', col: 0, row: 1 },
  { kind: 'threat',         label: 'Threat Rank',    sheet: 'sheet_stamps.jpg', col: 1, row: 1 },
];

function sha256Buf(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

/**
 * Pad an image symmetrically onto a square canvas with `padFrac` margin on each side,
 * preserving exact aspect ratio so circular badges/radars never distort.
 */
function padToSquare(img, { padFrac = 0.05, fillRgba = [0, 0, 0, 0] } = {}) {
  const maxDim = Math.max(img.width, img.height);
  const padPx = Math.max(1, Math.round(maxDim * padFrac));
  const side = maxDim + padPx * 2;
  const out = new Uint8Array(side * side * 4);
  if (fillRgba[3] > 0) {
    for (let i = 0; i < side * side; i++) {
      const o = i * 4;
      out[o] = fillRgba[0];
      out[o + 1] = fillRgba[1];
      out[o + 2] = fillRgba[2];
      out[o + 3] = fillRgba[3];
    }
  }
  const ox = Math.floor((side - img.width) / 2);
  const oy = Math.floor((side - img.height) / 2);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const si = (y * img.width + x) * 4;
      const di = ((oy + y) * side + (ox + x)) * 4;
      if (img.data[si + 3] >= 128 || fillRgba[3] === 0) {
        out[di] = img.data[si];
        out[di + 1] = img.data[si + 1];
        out[di + 2] = img.data[si + 2];
        out[di + 3] = img.data[si + 3];
      }
    }
  }
  return { width: side, height: side, data: out };
}

/**
 * Add a crisp 1px 4-connected `#0b0d1a` silhouette outline around opaque pixels of a transparent sprite,
 * centering `innerImg` (e.g. 34x34) into `targetW x targetH` (e.g. 36x36).
 */
function addCrispOutline(innerImg, targetW, targetH, outlineHex = '#0b0d1a') {
  const out = new Uint8Array(targetW * targetH * 4);
  const ox = Math.floor((targetW - innerImg.width) / 2);
  const oy = Math.floor((targetH - innerImg.height) / 2);
  // Copy opaque pixels first
  for (let y = 0; y < innerImg.height; y++) {
    for (let x = 0; x < innerImg.width; x++) {
      const si = (y * innerImg.width + x) * 4;
      if (innerImg.data[si + 3] < 128) continue;
      const dx = ox + x;
      const dy = oy + y;
      if (dx < 0 || dy < 0 || dx >= targetW || dy >= targetH) continue;
      const di = (dy * targetW + dx) * 4;
      out[di] = innerImg.data[si];
      out[di + 1] = innerImg.data[si + 1];
      out[di + 2] = innerImg.data[si + 2];
      out[di + 3] = 255;
    }
  }
  // Stamp crisp 4-connected `#0b0d1a` outline into transparent neighbours
  const [or, og, ob] = hexToRgb(outlineHex);
  const snap = out.slice();
  const ORTHO = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (let y = 0; y < targetH; y++) {
    for (let x = 0; x < targetW; x++) {
      const di = (y * targetW + x) * 4;
      if (snap[di + 3] >= 128) continue;
      let touchesOpaque = false;
      for (const [dx, dy] of ORTHO) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < targetW && ny < targetH) {
          if (snap[(ny * targetW + nx) * 4 + 3] >= 128) {
            touchesOpaque = true;
            break;
          }
        }
      }
      if (touchesOpaque) {
        out[di] = or;
        out[di + 1] = og;
        out[di + 2] = ob;
        out[di + 3] = 255;
      }
    }
  }
  return { width: targetW, height: targetH, data: out };
}

/**
 * Remove tiny isolated specks (alpha pixels with 0 opaque 4-neighbors) from transparent keyed sprites
 * before cropping so JPEG compression noise on flat backgrounds never skews the bounding box.
 */
function cleanKeySpecks(img) {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  const ORTHO = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (data[o + 3] < 128) continue;
      let nb = 0;
      for (const [dx, dy] of ORTHO) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && img.data[(ny * w + nx) * 4 + 3] >= 128) nb++;
      }
      if (nb <= 1) {
        data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 0;
      }
    }
  }
  return { width: w, height: h, data };
}

/** Extract all 18 module 24x24 sources + 4 stamp 36x36 sources from raw NB3 sheets in RAW_DIR. */
function importRawSheets() {
  mkdirSync(REFIT_SRC_DIR, { recursive: true });
  mkdirSync(DEBRIEF_SRC_DIR, { recursive: true });

  const sheetCache = new Map();
  const loadSheet = (filename) => {
    if (!sheetCache.has(filename)) {
      const p = join(RAW_DIR, filename);
      if (!existsSync(p)) throw new Error(`Missing raw NB3 sheet: ${p}`);
      sheetCache.set(filename, decodeImageAny(p));
    }
    return sheetCache.get(filename);
  };

  // Palette for module icons: units.json + #120f0d + non-magenta highlights
  const bgRgb = hexToRgb('#120f0d');

  for (const spec of MODULE_SPECS) {
    const sheet = loadSheet(spec.sheet);
    const cellW = Math.floor(sheet.width / 3);
    const cellH = Math.floor(sheet.height / 2);
    const cell = cropRect(sheet, spec.col * cellW, spec.row * cellH, cellW, cellH);

    // Key background strictly to compute tight artwork bounds (preserves dark interior pixels)
    const keyed = cleanKeySpecks(floodKeyBackground(cell, { tol: 24, seedRgb: bgRgb }));
    const tight = cropToAlpha(keyed, { alphaThreshold: 128, pad: 4 });
    // Pad symmetrically to square on `#120f0d` well with ~5% breathing room so corner rivets never clip
    const squared = padToSquare(tight, { padFrac: 0.06, fillRgba: [bgRgb[0], bgRgb[1], bgRgb[2], 255] });

    // Chroma-salient snap to exact 24x24 using chromaWeight: 2.2 per proven recipe
    const snapped = chromaSalientSnap(squared, MODULE_INNER_SIZE, MODULE_INNER_SIZE, SNAP_PALETTE_ENTRIES, {
      chromaWeight: 2.2,
      lWeight: 1.08,
      saliencyChroma: 46,
      saliencyLuma: 205,
      saliencyFrac: 0.18,
      alphaCoverage: 0.35,
      zeroOrphans: false,
    });

    const outPath = join(REFIT_SRC_DIR, `mod_${spec.id}.png`);
    writePng(outPath, snapped);
    const st = auditAsset(snapped);
    console.log(
      `  [raw->src] assets/ui/refit/sources/mod_${spec.id}.png ` +
      `${st.width}x${st.height} (${st.uniqueColors} cols, ${st.forbiddenMagenta} mag, ${st.semiAlphaPixels} semi)`
    );
  }

  // Palette for Debrief stamps: strictly exclude `#120f0d` well so dark tones lock to `#0b0d1a` / units.json
  const stampPalette = SNAP_PALETTE_ENTRIES.filter((e) => e.hex !== '#120f0d');
  const stampBgRgb = hexToRgb('#0b0d1a');

  for (const spec of STAMP_SPECS) {
    const sheet = loadSheet(spec.sheet);
    const cellW = Math.floor(sheet.width / 2);
    const cellH = Math.floor(sheet.height / 2);
    const cell = cropRect(sheet, spec.col * cellW, spec.row * cellH, cellW, cellH);

    const keyed = cleanKeySpecks(floodKeyBackground(cell, { tol: 26, seedRgb: stampBgRgb }));
    const tight = cropToAlpha(keyed, { alphaThreshold: 128, pad: 2 });
    const squared = padToSquare(tight, { padFrac: 0.02, fillRgba: [0, 0, 0, 0] });

    // Snap artwork into 34x34, then wrap with crisp 1px #0b0d1a outline to exact 36x36 transparent PNG
    const inner = chromaSalientSnap(squared, STAMP_SIZE - 2, STAMP_SIZE - 2, stampPalette, {
      chromaWeight: 2.0,
      lWeight: 1.08,
      saliencyChroma: 46,
      saliencyLuma: 205,
      saliencyFrac: 0.2,
      alphaCoverage: 0.36,
      zeroOrphans: false,
    });
    const outlined = addCrispOutline(inner, STAMP_SIZE, STAMP_SIZE, '#0b0d1a');

    const outPath = join(DEBRIEF_SRC_DIR, `stamp_${spec.kind}.png`);
    writePng(outPath, outlined);
    const st = auditAsset(outlined);
    console.log(
      `  [raw->src] assets/ui/debrief/sources/stamp_${spec.kind}.png ` +
      `${st.width}x${st.height} (${st.uniqueColors} cols, ${st.opaquePixels} opaque, ${st.forbiddenMagenta} mag, ${st.semiAlphaPixels} semi)`
    );
  }
}

/** Assert strict palette, dimensions, binary alpha, and 0 forbidden magenta. */
function verifyStrictAudit(label, img, expectedW, expectedH) {
  const st = auditAsset(img);
  if (st.width !== expectedW || st.height !== expectedH) {
    throw new Error(`${label}: expected ${expectedW}x${expectedH}, got ${st.width}x${st.height}`);
  }
  if (st.forbiddenMagenta > 0) {
    throw new Error(`${label}: ${st.forbiddenMagenta} forbidden magenta pixels`);
  }
  if (st.semiAlphaPixels > 0) {
    throw new Error(`${label}: ${st.semiAlphaPixels} semi-alpha pixels`);
  }
  const offPal = st.colors.filter((c) => !ALLOWED_HEX.has(c.toLowerCase()));
  if (offPal.length > 0) {
    throw new Error(`${label}: off-palette colours ${offPal.join(', ')}`);
  }
  return st;
}

/** Build a 4x nearest-neighbor visual QA contact sheet of all 18 modules + 4 stamps in gitignored RAW_DIR. */
function writeContactSheet(moduleImgs, stampImgs) {
  mkdirSync(RAW_DIR, { recursive: true });
  const scale = 4;
  const cols = 6;
  const modRows = 3;
  const modTile = MODULE_FINAL_SIZE * scale; // 112
  const stampTile = STAMP_SIZE * scale;      // 144
  const gap = 16;
  const pad = 20;

  const gridW = Math.max(
    cols * modTile + (cols - 1) * gap,
    4 * stampTile + 3 * gap,
  );
  const modAreaH = modRows * modTile + (modRows - 1) * gap;
  const dividerH = 24;
  const totalW = pad * 2 + gridW;
  const totalH = pad * 2 + modAreaH + dividerH + stampTile;

  const canvas = new Uint8Array(totalW * totalH * 4);
  // Fill neutral mid-dark slate backdrop (#1e2433) so both #0b0d1a outlines and transparent corners are clearly visible
  for (let i = 0; i < totalW * totalH; i++) {
    const o = i * 4;
    canvas[o] = 0x1e;
    canvas[o + 1] = 0x24;
    canvas[o + 2] = 0x33;
    canvas[o + 3] = 255;
  }

  const blit = (img, dx, dy, checker = false) => {
    const up = scaleNearest(img, scale);
    for (let y = 0; y < up.height; y++) {
      for (let x = 0; x < up.width; x++) {
        const si = (y * up.width + x) * 4;
        const di = ((dy + y) * totalW + (dx + x)) * 4;
        if (up.data[si + 3] >= 128) {
          canvas[di] = up.data[si];
          canvas[di + 1] = up.data[si + 1];
          canvas[di + 2] = up.data[si + 2];
          canvas[di + 3] = 255;
        } else if (checker) {
          const dark = (((x >> 3) + (y >> 3)) & 1) === 0;
          const v = dark ? 0x28 : 0x36;
          canvas[di] = v;
          canvas[di + 1] = v + 4;
          canvas[di + 2] = v + 12;
          canvas[di + 3] = 255;
        }
      }
    }
  };

  for (let i = 0; i < moduleImgs.length; i++) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    blit(moduleImgs[i], pad + c * (modTile + gap), pad + r * (modTile + gap), false);
  }

  const stampRowY = pad + modAreaH + dividerH;
  const stampStartX = pad + Math.floor((gridW - (4 * stampTile + 3 * gap)) / 2);
  for (let i = 0; i < stampImgs.length; i++) {
    blit(stampImgs[i], stampStartX + i * (stampTile + gap), stampRowY, true);
  }

  writePng(CONTACT_SHEET_PATH, { width: totalW, height: totalH, data: canvas });
  console.log(`  Wrote 4x QA contact sheet: ${CONTACT_SHEET_PATH} (${totalW}x${totalH})`);
}

function buildMiniModuleIcon(srcImg, category) {
  const inner = chromaSalientSnap(srcImg, MODULE_MINI_SIZE - 2, MODULE_MINI_SIZE - 2, SNAP_PALETTE_ENTRIES, {
    chromaWeight: 2.2,
  });
  const rim = MINI_RIM_COLORS[category] ?? MINI_RIM_COLORS.utility;
  const hi = hexToRgb(rim.hi);
  const mid = hexToRgb(rim.mid);
  const lo = hexToRgb(rim.lo);
  const well = hexToRgb('#120f0d');
  const outline = hexToRgb('#0b0d1a');
  const w = MODULE_MINI_SIZE;
  const h = MODULE_MINI_SIZE;
  const data = new Uint8Array(w * h * 4);
  const setPx = (x, y, rgb) => {
    const o = (y * w + x) * 4;
    data[o] = rgb[0];
    data[o + 1] = rgb[1];
    data[o + 2] = rgb[2];
    data[o + 3] = 255;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const onTop = y === 0;
      const onBot = y === h - 1;
      const onLeft = x === 0;
      const onRight = x === w - 1;
      if ((onTop || onBot) && (onLeft || onRight)) {
        setPx(x, y, outline);
      } else if (onTop || onLeft) {
        setPx(x, y, (x === 1 || y === 1 || x === w - 2 || y === h - 2) ? mid : hi);
      } else if (onBot || onRight) {
        setPx(x, y, lo);
      } else {
        const si = ((y - 1) * inner.width + (x - 1)) * 4;
        if (inner.data[si + 3] >= 128) {
          setPx(x, y, [inner.data[si], inner.data[si + 1], inner.data[si + 2]]);
        } else {
          setPx(x, y, well);
        }
      }
    }
  }
  return { width: w, height: h, data };
}

function main() {
  const args = new Set(process.argv.slice(2));
  const checkOnly = args.has('--check');
  const importRaw = args.has('--import-raw');
  const writeSheet = args.has('--contact-sheet') || importRaw;

  if (importRaw) {
    if (checkOnly) throw new Error('Cannot combine --import-raw and --check');
    console.log('Importing raw NB3 sheets into committed 1x sources...');
    importRawSheets();
  }

  const existingModulesManifest = checkOnly && existsSync(MODULES_MANIFEST_PATH)
    ? JSON.parse(readFileSync(MODULES_MANIFEST_PATH, 'utf8'))
    : null;
  const existingStampsManifest = checkOnly && existsSync(STAMPS_MANIFEST_PATH)
    ? JSON.parse(readFileSync(STAMPS_MANIFEST_PATH, 'utf8'))
    : null;

  const moduleEntries = [];
  const builtModuleImgs = [];

  for (const spec of MODULE_SPECS) {
    const srcRel = `assets/ui/refit/sources/mod_${spec.id}.png`;
    const srcPath = join(ROOT, srcRel);
    if (!existsSync(srcPath)) throw new Error(`Missing committed module source: ${srcRel}`);

    const srcBuf = readFileSync(srcPath);
    const srcImg = readPng(srcPath);
    const srcAudit = verifyStrictAudit(srcRel, srcImg, MODULE_INNER_SIZE, MODULE_INNER_SIZE);

    // Deterministic category-themed 28x28 riveted bezel wrap (rank 1) + 16x16 SWAP mini icon
    const outImg = wrapRivetedBezel(srcImg, { theme: spec.category, rank: 1, bgHex: '#120f0d' });
    const outAudit = verifyStrictAudit(`mod_${spec.id}.png`, outImg, MODULE_FINAL_SIZE, MODULE_FINAL_SIZE);
    const miniImg = buildMiniModuleIcon(srcImg, spec.category);
    const miniAudit = verifyStrictAudit(`mod_mini_${spec.id}.png`, miniImg, MODULE_MINI_SIZE, MODULE_MINI_SIZE);

    const outRel = `assets/ui/refit/mod_${spec.id}.png`;
    const outPath = join(ROOT, outRel);
    const outBuf = encodePng(outImg);
    const outSha = sha256Buf(outBuf);
    const miniRel = `assets/ui/refit/mod_mini_${spec.id}.png`;
    const miniPath = join(ROOT, miniRel);
    const miniBuf = encodePng(miniImg);
    const miniSha = sha256Buf(miniBuf);
    const srcSha = sha256Buf(srcBuf);

    if (checkOnly) {
      if (!existsSync(outPath)) throw new Error(`Missing ${outRel}`);
      const diskSha = sha256Buf(readFileSync(outPath));
      if (diskSha !== outSha) {
        throw new Error(`SHA mismatch for ${outRel}: disk ${diskSha} vs built ${outSha}`);
      }
      if (!existsSync(miniPath)) throw new Error(`Missing ${miniRel}`);
      const miniDiskSha = sha256Buf(readFileSync(miniPath));
      if (miniDiskSha !== miniSha) {
        throw new Error(`SHA mismatch for ${miniRel}: disk ${miniDiskSha} vs built ${miniSha}`);
      }
      const mEntry = existingModulesManifest?.modules?.find((m) => m.id === spec.id);
      if (
        !mEntry ||
        mEntry.outputSha256 !== outSha ||
        mEntry.miniSha256 !== miniSha ||
        mEntry.sourceSha256 !== srcSha
      ) {
        throw new Error(`Manifest SHA mismatch for ${spec.id}`);
      }
    } else {
      writePng(outPath, outImg);
      writePng(miniPath, miniImg);
      console.log(
        `  ${outRel} ${outAudit.width}x${outAudit.height} + mini ${miniAudit.width}x${miniAudit.height} ` +
        `[${spec.category}] (${outAudit.uniqueColors} cols, 0 magenta)`
      );
    }

    builtModuleImgs.push(outImg);
    moduleEntries.push({
      id: spec.id,
      ordinal: spec.ordinal,
      category: spec.category,
      name: spec.name,
      bezelTheme: spec.category,
      bezelRank: 1,
      source: srcRel,
      sourceWidth: srcAudit.width,
      sourceHeight: srcAudit.height,
      sourceSha256: srcSha,
      output: outRel,
      width: outAudit.width,
      height: outAudit.height,
      uniqueColors: outAudit.uniqueColors,
      orphans: outAudit.orphans,
      forbiddenMagenta: 0,
      semiAlphaPixels: 0,
      outputSha256: outSha,
      miniOutput: miniRel,
      miniWidth: miniAudit.width,
      miniHeight: miniAudit.height,
      miniSha256: miniSha,
    });
  }

  const stampEntries = [];
  const builtStampImgs = [];

  for (const spec of STAMP_SPECS) {
    const srcRel = `assets/ui/debrief/sources/stamp_${spec.kind}.png`;
    const srcPath = join(ROOT, srcRel);
    if (!existsSync(srcPath)) throw new Error(`Missing committed debrief stamp source: ${srcRel}`);

    const srcBuf = readFileSync(srcPath);
    const srcImg = readPng(srcPath);
    verifyStrictAudit(srcRel, srcImg, STAMP_SIZE, STAMP_SIZE);

    // Deterministic clean binary-alpha pass (preserves exact pixels & verifies transparency + palette)
    const outData = new Uint8Array(STAMP_SIZE * STAMP_SIZE * 4);
    for (let i = 0; i < STAMP_SIZE * STAMP_SIZE; i++) {
      const o = i * 4;
      if (srcImg.data[o + 3] >= 128) {
        outData[o] = srcImg.data[o];
        outData[o + 1] = srcImg.data[o + 1];
        outData[o + 2] = srcImg.data[o + 2];
        outData[o + 3] = 255;
      }
    }
    const outImg = { width: STAMP_SIZE, height: STAMP_SIZE, data: outData };
    const outAudit = verifyStrictAudit(`stamp_${spec.kind}.png`, outImg, STAMP_SIZE, STAMP_SIZE);
    const corners = [
      [0, 0],
      [STAMP_SIZE - 1, 0],
      [0, STAMP_SIZE - 1],
      [STAMP_SIZE - 1, STAMP_SIZE - 1],
    ];
    for (const [cx, cy] of corners) {
      if (outData[(cy * STAMP_SIZE + cx) * 4 + 3] !== 0) {
        throw new Error(`stamp_${spec.kind}.png corner (${cx},${cy}) must be transparent`);
      }
    }

    const outRel = `assets/ui/debrief/stamp_${spec.kind}.png`;
    const outPath = join(ROOT, outRel);
    const outBuf = encodePng(outImg);
    const outSha = sha256Buf(outBuf);
    const srcSha = sha256Buf(srcBuf);

    if (checkOnly) {
      if (!existsSync(outPath)) throw new Error(`Missing ${outRel}`);
      const diskSha = sha256Buf(readFileSync(outPath));
      if (diskSha !== outSha) {
        throw new Error(`SHA mismatch for ${outRel}: disk ${diskSha} vs built ${outSha}`);
      }
      const mEntry = existingStampsManifest?.stamps?.find((s) => s.kind === spec.kind);
      if (!mEntry || mEntry.outputSha256 !== outSha || mEntry.sourceSha256 !== srcSha) {
        throw new Error(`Manifest SHA mismatch for stamp_${spec.kind}`);
      }
    } else {
      writePng(outPath, outImg);
      console.log(
        `  ${outRel} ${outAudit.width}x${outAudit.height} ` +
        `(${outAudit.uniqueColors} cols, ${outAudit.opaquePixels}/${STAMP_SIZE * STAMP_SIZE} opaque, 0 magenta)`
      );
    }

    builtStampImgs.push(outImg);
    stampEntries.push({
      kind: spec.kind,
      label: spec.label,
      source: srcRel,
      sourceSha256: srcSha,
      output: outRel,
      width: outAudit.width,
      height: outAudit.height,
      opaquePixels: outAudit.opaquePixels,
      uniqueColors: outAudit.uniqueColors,
      orphans: outAudit.orphans,
      forbiddenMagenta: 0,
      semiAlphaPixels: 0,
      outputSha256: outSha,
    });
  }

  const modulesManifest = {
    version: 1,
    task: 'wB-module-debrief-icons',
    generator: 'tools/uiart/build_module_icons.mjs',
    paletteFile: 'assets/palettes/units.json',
    extraPaletteColors: EXTRA_PALETTE_COLORS,
    dimensions: {
      source: { width: MODULE_INNER_SIZE, height: MODULE_INNER_SIZE },
      output: { width: MODULE_FINAL_SIZE, height: MODULE_FINAL_SIZE },
      mini: { width: MODULE_MINI_SIZE, height: MODULE_MINI_SIZE },
    },
    modules: moduleEntries,
  };
  const modulesManifestText = `${JSON.stringify(modulesManifest, null, 2)}\n`;

  const stampsManifest = {
    version: 1,
    task: 'wB-module-debrief-icons',
    generator: 'tools/uiart/build_module_icons.mjs',
    paletteFile: 'assets/palettes/units.json',
    extraPaletteColors: EXTRA_PALETTE_COLORS,
    dimensions: { width: STAMP_SIZE, height: STAMP_SIZE },
    stamps: stampEntries,
  };
  const stampsManifestText = `${JSON.stringify(stampsManifest, null, 2)}\n`;

  if (checkOnly) {
    if (!existsSync(MODULES_MANIFEST_PATH) || readFileSync(MODULES_MANIFEST_PATH, 'utf8') !== modulesManifestText) {
      throw new Error('assets/ui/refit/modules.manifest.json does not match deterministic build');
    }
    if (!existsSync(STAMPS_MANIFEST_PATH) || readFileSync(STAMPS_MANIFEST_PATH, 'utf8') !== stampsManifestText) {
      throw new Error('assets/ui/debrief/stamps.manifest.json does not match deterministic build');
    }
    console.log(
      `build_module_icons --check OK (${moduleEntries.length} modules @ ${MODULE_FINAL_SIZE}x${MODULE_FINAL_SIZE} + ` +
      `${MODULE_MINI_SIZE}x${MODULE_MINI_SIZE} mini, ${stampEntries.length} stamps @ ${STAMP_SIZE}x${STAMP_SIZE}, 0 magenta, 0 semi-alpha)`
    );
  } else {
    writeFileSync(MODULES_MANIFEST_PATH, modulesManifestText, 'utf8');
    writeFileSync(STAMPS_MANIFEST_PATH, stampsManifestText, 'utf8');
    console.log(`Wrote ${MODULES_MANIFEST_PATH}`);
    console.log(`Wrote ${STAMPS_MANIFEST_PATH}`);
    if (writeSheet) {
      writeContactSheet(builtModuleImgs, builtStampImgs);
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
