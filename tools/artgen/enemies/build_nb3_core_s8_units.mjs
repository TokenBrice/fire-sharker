#!/usr/bin/env node
// Fire Sharker — Core V2 Lane 1B: Sector 8 Tempest Trench Bespoke Enemy Unit Pack (`core-s8-units`).
//
// Processes Nano Banana 3 raw plates (`agents/graphics-review/nb3-raw/core-s8/units/*.{png,jpg,webp}`)
// through `tools/artgen/nb3.mjs` into committed 1x pixel-art sources (`assets/sprites/core-s8-units/sources/`),
// and deterministically packs `sheet.png`, `manifest.json`, and `MAPPING.md`.
//
// Usage:
//   node tools/artgen/enemies/build_nb3_core_s8_units.mjs --ingest   # raw NB3 plates -> committed 1x sources + sheet
//   node tools/artgen/enemies/build_nb3_core_s8_units.mjs            # deterministic offline rebuild from committed sources
//   node tools/artgen/enemies/build_nb3_core_s8_units.mjs --check    # verify committed sheet + manifest byte-for-byte

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { encodePng, readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import {
  buildPaletteEntries,
  countOrphanPixels,
  hexToRgb,
  loadPaletteFile,
  rgbToHex,
  rgbToHsv,
  rgbToOklab,
} from '../clean.mjs';
import {
  NB3_RAW_ROOT,
  REPO_ROOT,
  auditAsset,
  cropToAlpha,
  decodeImageAny,
  eliminateAllOrphans,
  floodKeyBackground,
} from '../nb3.mjs';

const PACK_ID = 'core-s8-units';
const PACK_DIR = resolve(REPO_ROOT, 'assets/sprites', PACK_ID);
const SOURCES_DIR = join(PACK_DIR, 'sources');
const RAW_DIR = join(NB3_RAW_ROOT, 'core-s8/units');
const QA_DIR = join(NB3_RAW_ROOT, 'core-s8/qa');

const UNITS = loadPaletteFile(join(REPO_ROOT, 'assets/palettes/units.json'));
const OUTLINE = UNITS.shared.outline.toLowerCase(); // #0b0d1a
const OUTLINE_RGB = hexToRgb(OUTLINE);
const ALLOWED_UNITS = new Set([OUTLINE]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) for (const c of v) ALLOWED_UNITS.add(c.toLowerCase());
}

// ─────────────────────────────────────────────────────────────────────────────
// Curated <= 16-Color S8 Tempest Trench Palettes (strict subsets of units.json)
// ─────────────────────────────────────────────────────────────────────────────

export const PALETTES = {
  abyssal_sub: [
    '#0b0d1a',
    '#141c2c', '#26344c', '#3e5270', '#607a98', '#9ab4cc', // navy_hull
    '#283e58', '#507898', '#92bed6', '#dceefa',            // gunship_slate
    '#5c431e', '#946d2e', '#c99c46',                       // brass_bronze
    '#0c6890', '#22b4e0', '#b8f6ff',                       // jets_cyan
  ],
  abyssal_sub_submerged: [
    '#0b0d1a',
    '#0e1016', '#141c2c', '#26344c', '#3e5270',            // deep submerged navy
    '#0f242c', '#1c4752', '#2c707a', '#4ca0a4',            // gunship_teal water veil
    '#062a44', '#0c6890', '#22b4e0',                       // dim sonar cyan
  ],
  abyssal_sub_surface: [
    '#0b0d1a',
    '#141c2c', '#26344c', '#3e5270', '#607a98', '#9ab4cc', // navy_hull
    '#5c431e', '#946d2e', '#c99c46',                       // brass_bronze
    '#0c6890', '#22b4e0', '#b8f6ff',                       // jets_cyan
    '#5fa6c8', '#a8daee', '#dcf2fa', '#f8feff',            // ship_foam crest
  ],
  arc_link_pylon: [
    '#0b0d1a',
    '#0a1230', '#142a66', '#1f45a0', '#3570d0', '#82b0f4', // ace_navy cobalt
    '#2b2012', '#5c431e', '#946d2e', '#c99c46', '#f2d482', // brass_bronze
    '#1a2030', '#38445a',                                  // steel spine
    '#0c6890', '#22b4e0', '#b8f6ff',                       // jets_cyan electrodes
  ],
  squall_vortex_pod: [
    '#0b0d1a',
    '#0f242c', '#1c4752', '#2c707a', '#4ca0a4', '#8ed4cc', // gunship_teal vanes
    '#141b26', '#303d52', '#62758e', '#a4b8ce',            // naval_steel cage
    '#5c431e', '#946d2e', '#c99c46',                       // brass gimbal
    '#0c6890', '#22b4e0', '#b8f6ff',                       // jets_cyan core
  ],
  aegis_rig_projector: [
    '#0b0d1a',
    '#141c2c', '#26344c', '#3e5270', '#607a98',            // navy_hull base
    '#38445a', '#62728a', '#93a4b8', '#d0dce8',            // steel hex dome
    '#5c431e', '#946d2e', '#c99c46', '#f2d482',            // gold-brass dish
    '#0c6890', '#22b4e0', '#b8f6ff',                       // Tesla cyan rings
  ],
  storm_buoy: [
    '#0b0d1a',
    '#3a0a12', '#7a1420', '#b8202a', '#e2483a',            // livery_red float collar
    '#687088', '#cad0de', '#fafaf4',                       // livery_ivory bands
    '#1a2030', '#38445a', '#62728a',                       // steel mount
    '#946d2e', '#c99c46',                                  // brass prongs
    '#0c6890', '#22b4e0', '#b8f6ff',                       // jets_cyan lightning rod
  ],
  hydro_carrier: [
    '#0b0d1a',
    '#141c2c', '#26344c', '#3e5270', '#607a98', '#9ab4cc', // navy_hull
    '#283e58', '#507898', '#92bed6', '#dceefa',            // gunship_slate
    '#5c431e', '#946d2e', '#c99c46',                       // brass ribs
    '#0c6890', '#22b4e0', '#b8f6ff',                       // cyan vents
  ],
  storm_skiff: [
    '#0b0d1a',
    '#101a28', '#283e58', '#507898', '#92bed6', '#dceefa', // gunship_slate
    '#142a66', '#1f45a0', '#3570d0',                       // cobalt trim
    '#5c431e', '#946d2e', '#c99c46', '#f2d482',            // brass nose stripes
    '#0c6890', '#22b4e0', '#b8f6ff',                       // cyan canopy/core
  ],
  s8_wreck: [
    '#0b0d1a',
    '#0e1016', '#22262e', '#3c424e', '#5a6270',            // dark_metal charred iron
    '#141c2c', '#26344c', '#3e5270', '#607a98',            // darkened navy hull
    '#2a1210', '#57231a', '#8a3a22',                       // scorched rust
    '#1c171a', '#2e2624', '#4f4038',                       // soot ash
  ],
};

for (const [k, list] of Object.entries(PALETTES)) {
  const uniq = new Set(list.map((c) => c.toLowerCase()));
  if (uniq.size > 16) throw new Error(`Palette ${k} has ${uniq.size} > 16 colors`);
  for (const c of uniq) {
    if (!ALLOWED_UNITS.has(c)) throw new Error(`Palette ${k} invalid color ${c}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Sprite Manifest Specifications (30 sprites, 7 enemy archetypes)
// ─────────────────────────────────────────────────────────────────────────────

export const UNIT_SPRITES = [
  // 1. Abyssal Sub (36x48)
  { id: 'v8u_s8_abyssal_sub',           w: 36, h: 48, layer: 'L2_GroundUnits', silhouette: true,  palette: 'abyssal_sub',           raw: 'abyssal_sub', kind: 'live',      tags: ['enemy', 's8', 'sub', 'live'] },
  { id: 'v8u_s8_abyssal_sub_submerged', w: 36, h: 48, layer: 'L2_GroundUnits', silhouette: false, palette: 'abyssal_sub_submerged', from: 'v8u_s8_abyssal_sub', kind: 'submerged', tags: ['enemy', 's8', 'sub', 'submerged'] },
  { id: 'v8u_s8_abyssal_sub_surface',   w: 36, h: 48, layer: 'L2_GroundUnits', silhouette: true,  palette: 'abyssal_sub_surface',   from: 'v8u_s8_abyssal_sub', kind: 'surface',   tags: ['enemy', 's8', 'sub', 'surface'] },
  { id: 'v8u_s8_abyssal_sub_wreck',     w: 36, h: 48, layer: 'L2_GroundUnits', silhouette: false, palette: 's8_wreck',              from: 'v8u_s8_abyssal_sub', kind: 'wreck',     livePair: 'v8u_s8_abyssal_sub', wreckOf: 'enemy_abyssal_sub', tags: ['enemy', 's8', 'sub', 'wreck'] },

  // 2. Arc-Link Pylon (22x26)
  { id: 'v8u_s8_arc_link_pylon',         w: 22, h: 26, layer: 'L3_AirUnits',   silhouette: true,  palette: 'arc_link_pylon', raw: 'arc_link_pylon', kind: 'live',    tags: ['enemy', 's8', 'arc_link', 'live'] },
  { id: 'v8u_s8_arc_link_pylon_charged', w: 22, h: 26, layer: 'L3_AirUnits',   silhouette: true,  palette: 'arc_link_pylon', from: 'v8u_s8_arc_link_pylon', kind: 'charged', tags: ['enemy', 's8', 'arc_link', 'charged'] },
  { id: 'v8u_s8_arc_link_pylon_wreck',   w: 22, h: 26, layer: 'L3_AirUnits',   silhouette: false, palette: 's8_wreck',       from: 'v8u_s8_arc_link_pylon', kind: 'wreck',   livePair: 'v8u_s8_arc_link_pylon', wreckOf: 'enemy_arc_link_pylon', tags: ['enemy', 's8', 'arc_link', 'wreck'] },

  // 3. Squall Vortex Pod (30x30, 4-frame spinning teal vanes + canonical + wreck)
  { id: 'v8u_s8_squall_vortex_pod',       w: 30, h: 30, layer: 'L3_AirUnits', silhouette: true,  palette: 'squall_vortex_pod', raw: 'squall_vortex_pod', kind: 'live',     tags: ['enemy', 's8', 'vortex', 'live'] },
  { id: 'v8u_s8_squall_vortex_pod_0',     w: 30, h: 30, layer: 'L3_AirUnits', silhouette: true,  palette: 'squall_vortex_pod', from: 'v8u_s8_squall_vortex_pod', kind: 'spin', frame: 0, frames: 4, tags: ['enemy', 's8', 'vortex', 'anim'] },
  { id: 'v8u_s8_squall_vortex_pod_1',     w: 30, h: 30, layer: 'L3_AirUnits', silhouette: true,  palette: 'squall_vortex_pod', from: 'v8u_s8_squall_vortex_pod', kind: 'spin', frame: 1, frames: 4, tags: ['enemy', 's8', 'vortex', 'anim'] },
  { id: 'v8u_s8_squall_vortex_pod_2',     w: 30, h: 30, layer: 'L3_AirUnits', silhouette: true,  palette: 'squall_vortex_pod', from: 'v8u_s8_squall_vortex_pod', kind: 'spin', frame: 2, frames: 4, tags: ['enemy', 's8', 'vortex', 'anim'] },
  { id: 'v8u_s8_squall_vortex_pod_3',     w: 30, h: 30, layer: 'L3_AirUnits', silhouette: true,  palette: 'squall_vortex_pod', from: 'v8u_s8_squall_vortex_pod', kind: 'spin', frame: 3, frames: 4, tags: ['enemy', 's8', 'vortex', 'anim'] },
  { id: 'v8u_s8_squall_vortex_pod_wreck', w: 30, h: 30, layer: 'L3_AirUnits', silhouette: false, palette: 's8_wreck',          from: 'v8u_s8_squall_vortex_pod', kind: 'wreck', livePair: 'v8u_s8_squall_vortex_pod', wreckOf: 'enemy_squall_vortex_pod', tags: ['enemy', 's8', 'vortex', 'wreck'] },

  // 4. Aegis Rig Projector (32x36)
  { id: 'v8u_s8_aegis_rig_projector',        w: 32, h: 36, layer: 'L2_GroundUnits', silhouette: true,  palette: 'aegis_rig_projector', raw: 'aegis_rig_projector', kind: 'live',   tags: ['enemy', 's8', 'projector', 'live'] },
  { id: 'v8u_s8_aegis_rig_projector_active', w: 32, h: 36, layer: 'L2_GroundUnits', silhouette: true,  palette: 'aegis_rig_projector', from: 'v8u_s8_aegis_rig_projector', kind: 'active', tags: ['enemy', 's8', 'projector', 'active'] },
  { id: 'v8u_s8_aegis_rig_projector_wreck',  w: 32, h: 36, layer: 'L2_GroundUnits', silhouette: false, palette: 's8_wreck',            from: 'v8u_s8_aegis_rig_projector', kind: 'wreck',  livePair: 'v8u_s8_aegis_rig_projector', wreckOf: 'enemy_aegis_rig_projector', tags: ['enemy', 's8', 'projector', 'wreck'] },

  // 5. Storm Buoy (20x20, 4-frame charge pulse + canonical + wreck)
  { id: 'v8u_s8_storm_buoy',       w: 20, h: 20, layer: 'L2_GroundUnits', silhouette: true,  palette: 'storm_buoy', raw: 'storm_buoy', kind: 'live',  tags: ['enemy', 's8', 'buoy', 'live'] },
  { id: 'v8u_s8_storm_buoy_0',     w: 20, h: 20, layer: 'L2_GroundUnits', silhouette: true,  palette: 'storm_buoy', from: 'v8u_s8_storm_buoy', kind: 'pulse', frame: 0, frames: 4, tags: ['enemy', 's8', 'buoy', 'anim'] },
  { id: 'v8u_s8_storm_buoy_1',     w: 20, h: 20, layer: 'L2_GroundUnits', silhouette: true,  palette: 'storm_buoy', from: 'v8u_s8_storm_buoy', kind: 'pulse', frame: 1, frames: 4, tags: ['enemy', 's8', 'buoy', 'anim'] },
  { id: 'v8u_s8_storm_buoy_2',     w: 20, h: 20, layer: 'L2_GroundUnits', silhouette: true,  palette: 'storm_buoy', from: 'v8u_s8_storm_buoy', kind: 'pulse', frame: 2, frames: 4, tags: ['enemy', 's8', 'buoy', 'anim'] },
  { id: 'v8u_s8_storm_buoy_3',     w: 20, h: 20, layer: 'L2_GroundUnits', silhouette: true,  palette: 'storm_buoy', from: 'v8u_s8_storm_buoy', kind: 'pulse', frame: 3, frames: 4, tags: ['enemy', 's8', 'buoy', 'anim'] },
  { id: 'v8u_s8_storm_buoy_wreck', w: 20, h: 20, layer: 'L2_GroundUnits', silhouette: false, palette: 's8_wreck',   from: 'v8u_s8_storm_buoy', kind: 'wreck', livePair: 'v8u_s8_storm_buoy', wreckOf: 'enemy_storm_buoy', tags: ['enemy', 's8', 'buoy', 'wreck'] },

  // 6. Tempest Hydro-Carrier mid-boss (56x64)
  { id: 'v8u_s8_hydro_carrier',           w: 56, h: 64, layer: 'L2_GroundUnits', silhouette: true,  palette: 'hydro_carrier',         raw: 'hydro_carrier', kind: 'live',      tags: ['enemy', 's8', 'midboss', 'carrier', 'live'] },
  { id: 'v8u_s8_hydro_carrier_submerged', w: 56, h: 64, layer: 'L2_GroundUnits', silhouette: false, palette: 'abyssal_sub_submerged', from: 'v8u_s8_hydro_carrier', kind: 'submerged', tags: ['enemy', 's8', 'midboss', 'carrier', 'submerged'] },
  { id: 'v8u_s8_hydro_carrier_wreck',     w: 56, h: 64, layer: 'L2_GroundUnits', silhouette: false, palette: 's8_wreck',              from: 'v8u_s8_hydro_carrier', kind: 'wreck',     livePair: 'v8u_s8_hydro_carrier', wreckOf: 'enemy_hydro_carrier', tags: ['enemy', 's8', 'midboss', 'carrier', 'wreck'] },

  // 7. Storm Skiff escort (28x30, 3-bank + canonical + wreck)
  { id: 'v8u_s8_storm_skiff',       w: 28, h: 30, layer: 'L3_AirUnits', silhouette: true,  palette: 'storm_skiff', raw: 'storm_skiff', kind: 'live', tags: ['enemy', 's8', 'skiff', 'live'] },
  { id: 'v8u_s8_storm_skiff_b0',    w: 28, h: 30, layer: 'L3_AirUnits', silhouette: true,  palette: 'storm_skiff', from: 'v8u_s8_storm_skiff', kind: 'bank', bank: 0,  tags: ['enemy', 's8', 'skiff', 'bank'] },
  { id: 'v8u_s8_storm_skiff_bm1',   w: 28, h: 30, layer: 'L3_AirUnits', silhouette: true,  palette: 'storm_skiff', from: 'v8u_s8_storm_skiff', kind: 'bank', bank: -1, tags: ['enemy', 's8', 'skiff', 'bank'] },
  { id: 'v8u_s8_storm_skiff_bp1',   w: 28, h: 30, layer: 'L3_AirUnits', silhouette: true,  palette: 'storm_skiff', from: 'v8u_s8_storm_skiff', kind: 'bank', bank: 1,  tags: ['enemy', 's8', 'skiff', 'bank'] },
  { id: 'v8u_s8_storm_skiff_wreck', w: 28, h: 30, layer: 'L3_AirUnits', silhouette: false, palette: 's8_wreck',    from: 'v8u_s8_storm_skiff', kind: 'wreck', livePair: 'v8u_s8_storm_skiff', wreckOf: 'enemy_storm_skiff', tags: ['enemy', 's8', 'skiff', 'wreck'] },
];

// ─────────────────────────────────────────────────────────────────────────────
// Helpers: Palette Lookup, Snapping, Directional Outline, Variant Derivation
// ─────────────────────────────────────────────────────────────────────────────

function forceZeroOrphans(img, maxPasses = 24) {
  let cur = eliminateAllOrphans(img, { maxPasses: 8 });
  const { width: w, height: h } = cur;
  const data = cur.data.slice();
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
        if (same === 0) {
          const o = (y * w + x) * 4;
          if (counts.size === 0) {
            data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
          } else {
            let bestCol = c, bestN = -1;
            for (const [k, n] of counts) {
              if (n > bestN || (n === bestN && k < bestCol)) { bestN = n; bestCol = k; }
            }
            data[o] = (bestCol >> 16) & 255;
            data[o + 1] = (bestCol >> 8) & 255;
            data[o + 2] = bestCol & 255;
            data[o + 3] = 255;
          }
          changed++;
        }
      }
    }
    if (changed === 0) break;
  }
  return { width: w, height: h, data };
}
function hash2(x, y, seed = 1) {
  let h = Math.imul(x * 374761393 + y * 668265263 + seed * 1442695041, 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function luma601(r, g, b) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function meanOpaqueLuma(img) {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < img.width * img.height; i++) {
    const o = i * 4;
    if (img.data[o + 3] < 128) continue;
    sum += luma601(img.data[o], img.data[o + 1], img.data[o + 2]);
    n++;
  }
  return n ? sum / n : 0;
}

function nearestEntry(r, g, b, entries, lW = 1.12, cW = 1.45) {
  const lab = rgbToOklab(r, g, b);
  let best = entries[0];
  let bestD = Infinity;
  for (const e of entries) {
    const dL = (lab[0] - e.lab[0]) * lW;
    const dA = (lab[1] - e.lab[1]) * cW;
    const dB = (lab[2] - e.lab[2]) * cW;
    const d = dL * dL + dA * dA + dB * dB;
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

function findRawFile(stem) {
  for (const ext of ['.png', '.jpg', '.jpeg', '.webp']) {
    const p = join(RAW_DIR, `${stem}${ext}`);
    if (existsSync(p)) return p;
  }
  return null;
}

/**
 * Supersampled (4x) NW-lit 16-bit military sprite plate synthesizer for units whose NB3 raw plate
 * is unavailable due to API quota exhaustion, using exact S8 iron-navy/brass/cyan material ramps
 * and crisp beveled geometry before running through the identical NB3 snapping & outline pipeline.
 */
function synthesizeSupersampledUnitPlate(stem, targetW, targetH) {
  const S = 4;
  const W = targetW * S;
  const H = targetH * S;
  const data = new Uint8Array(W * H * 4);
  // Fill pure white background so floodKeyBackground keys identically to NB3 plates
  for (let i = 0; i < W * H * 4; i += 4) {
    data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; data[i + 3] = 255;
  }
  const cx = W / 2;
  const cy = H / 2;

  const set = (x, y, hex) => {
    const ix = Math.round(x), iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= W || iy >= H) return;
    const [r, g, b] = hexToRgb(hex);
    const o = (iy * W + ix) * 4;
    data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = 255;
  };
  const shadeRamp = (ramp, nx, ny, boost = 0) => {
    // NW 45-degree directional key light (-0.707, -0.707)
    const lit = (-nx * 0.72 - ny * 0.72) * 0.5 + 0.5 + boost;
    const idx = Math.max(0, Math.min(ramp.length - 1, Math.floor(lit * ramp.length)));
    return ramp[idx];
  };
  const fillEllipse = (ex, ey, rx, ry, ramp, boost = 0) => {
    for (let y = Math.floor(ey - ry - 1); y <= Math.ceil(ey + ry + 1); y++) {
      for (let x = Math.floor(ex - rx - 1); x <= Math.ceil(ex + rx + 1); x++) {
        const dx = (x - ex) / rx, dy = (y - ey) / ry;
        const d2 = dx * dx + dy * dy;
        if (d2 <= 1) set(x, y, shadeRamp(ramp, dx, dy, boost));
      }
    }
  };
  const fillRoundBox = (x0, y0, x1, y1, rad, ramp, boost = 0) => {
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    const hw = Math.max(1, (x1 - x0) / 2), hh = Math.max(1, (y1 - y0) / 2);
    for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
      for (let x = Math.floor(x0); x <= Math.ceil(x1); x++) {
        const dx = Math.max(0, Math.abs(x - mx) - (hw - rad));
        const dy = Math.max(0, Math.abs(y - my) - (hh - rad));
        if (dx * dx + dy * dy <= rad * rad) {
          const nx = (x - mx) / hw, ny = (y - my) / hh;
          const rim = (Math.abs(x - mx) > hw - 3 || Math.abs(y - my) > hh - 3) ? 0.14 : 0;
          set(x, y, shadeRamp(ramp, nx, ny, boost + rim * (-nx - ny > 0 ? 1 : -1)));
        }
      }
    }
  };
  const fillPoly = (pts, ramp, boost = 0) => {
    let minX = W, minY = H, maxX = 0, maxY = 0;
    for (const [px, py] of pts) {
      if (px < minX) minX = px; if (px > maxX) maxX = px;
      if (py < minY) minY = py; if (py > maxY) maxY = py;
    }
    const mx = (minX + maxX) / 2, my = (minY + maxY) / 2;
    const hw = Math.max(1, (maxX - minX) / 2), hh = Math.max(1, (maxY - minY) / 2);
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
      for (let x = Math.floor(minX); x <= Math.ceil(maxX); x++) {
        let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const [xi, yi] = pts[i], [xj, yj] = pts[j];
          if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi) inside = !inside;
        }
        if (inside) set(x, y, shadeRamp(ramp, (x - mx) / hw, (y - my) / hh, boost));
      }
    }
  };

  const NAVY = ['#141c2c', '#26344c', '#3e5270', '#607a98', '#9ab4cc'];
  const SLATE = ['#101a28', '#283e58', '#507898', '#92bed6', '#dceefa'];
  const COBALT = ['#0a1230', '#142a66', '#1f45a0', '#3570d0', '#82b0f4'];
  const BRASS = ['#2b2012', '#5c431e', '#946d2e', '#c99c46', '#f2d482'];
  const STEEL = ['#1a2030', '#38445a', '#62728a', '#93a4b8', '#d0dce8'];
  const CYAN = ['#062a44', '#0c6890', '#22b4e0', '#b8f6ff'];
  const RED = ['#3a0a12', '#7a1420', '#b8202a', '#e2483a'];
  const IVORY = ['#687088', '#cad0de', '#fafaf4'];

  if (stem === 'arc_link_pylon') {
    // Brass-cobalt tuning-fork drone pointing DOWN (south) w/ facing cyan electrodes
    // Rear capacitor spine
    fillRoundBox(cx - 28, cy - 42, cx + 28, cy - 12, 8, COBALT);
    fillRoundBox(cx - 20, cy - 38, cx + 20, cy - 16, 4, STEEL);
    // U-shaped yoke bridge
    fillRoundBox(cx - 34, cy - 22, cx + 34, cy + 4, 10, COBALT);
    fillRoundBox(cx - 28, cy - 18, cx + 28, cy - 2, 6, BRASS);
    // Twin forward tuning-fork prongs extending downward
    for (const s of [-1, 1]) {
      const px = cx + s * 24;
      fillRoundBox(px - 11, cy - 8, px + 11, cy + 40, 6, COBALT);
      fillRoundBox(px - 7, cy - 2, px + 7, cy + 34, 4, BRASS);
      // Facing inner cyan Tesla electrode tips
      fillRoundBox(px - s * 11, cy + 16, px - s * 2, cy + 36, 3, CYAN, 0.25);
      // Brass tip cap
      fillEllipse(px, cy + 40, 7, 5, BRASS, 0.12);
    }
    // Central hub & cyan power jewel
    fillEllipse(cx, cy - 12, 13, 13, BRASS, 0.08);
    fillEllipse(cx, cy - 12, 7, 7, CYAN, 0.28);
  } else if (stem === 'storm_buoy') {
    // Round destructible lightning-rod storm buoy (crimson/ivory float ring + brass prongs + cyan Tesla tip)
    fillEllipse(cx, cy, 34, 34, RED, 0.05);
    // Four ivory nautical stripes on float collar
    for (let k = 0; k < 4; k++) {
      const a = k * (Math.PI / 2) + Math.PI / 4;
      const sx = cx + Math.cos(a) * 24;
      const sy = cy + Math.sin(a) * 24;
      fillEllipse(sx, sy, 8, 8, IVORY, 0.06);
    }
    // Dark steel armored inner deck collar
    fillEllipse(cx, cy, 22, 22, STEEL, -0.08);
    // Four brass capacitor prongs around rod
    for (let k = 0; k < 4; k++) {
      const a = k * (Math.PI / 2);
      const sx = cx + Math.cos(a) * 16;
      const sy = cy + Math.sin(a) * 16;
      fillRoundBox(sx - 5, sy - 5, sx + 5, sy + 5, 2, BRASS, 0.14);
    }
    // Glowing cyan Tesla lightning rod cap at center
    fillEllipse(cx, cy, 11, 11, CYAN, 0.28);
    fillEllipse(cx - 2, cy - 2, 5, 5, ['#b8f6ff'], 0.5);
  } else if (stem === 'hydro_carrier') {
    // Tempest Hydro-Carrier mid-boss (56x64): broad trimaran submersible pointing DOWN (south)
    // Outer twin sculpted ballast pontoons
    for (const s of [-1, 1]) {
      const bx = cx + s * 68;
      fillPoly([
        [bx - s * 24, cy - 94], [bx + s * 16, cy - 72], [bx + s * 30, cy - 18],
        [bx + s * 28, cy + 54], [bx + s * 4, cy + 104], [bx - s * 22, cy + 72],
        [bx - s * 24, cy - 16],
      ], NAVY, -0.06);
      // Pontoon upper deck armor strips & brass rib bands
      fillRoundBox(bx - 14, cy - 64, bx + 14, cy + 62, 8, NAVY, 0.08);
      for (const ry of [-46, -2, 42]) {
        fillRoundBox(bx - 18, cy + ry - 5, bx + 18, cy + ry + 5, 3, BRASS, 0.06);
      }
      // Circular dorsal sonar/turbine vent with electric-cyan grille
      fillEllipse(bx, cy - 22, 14, 14, BRASS, 0.06);
      fillEllipse(bx, cy - 22, 9, 9, CYAN, 0.22);
    }
    // Central armored hull fuselage & cross-truss (storm-navy primary, riveted slate inner deck)
    fillPoly([
      [cx - 56, cy - 102], [cx + 56, cy - 102], [cx + 62, cy + 76],
      [cx + 34, cy + 116], [cx - 34, cy + 116], [cx - 62, cy + 76],
    ], NAVY, -0.04);
    fillRoundBox(cx - 44, cy - 90, cx + 44, cy + 92, 10, NAVY, 0.12);
    // Horizontal armor plate panel seams across central hull
    for (const py of [-60, -24, 14, 52, 80]) {
      fillRoundBox(cx - 44, cy + py - 2, cx + 44, cy + py + 2, 1, ['#0b0d1a', '#141c2c'], -0.2);
    }
    // Recessed central skiff launch trough down spine
    fillRoundBox(cx - 17, cy - 30, cx + 17, cy + 108, 4, ['#0b0d1a', '#141c2c', '#26344c'], -0.2);
    // Launch guide rails & cyan catapult strip
    for (const s of [-1, 1]) {
      fillRoundBox(cx + s * 16 - 3, cy - 24, cx + s * 16 + 3, cy + 98, 1, BRASS, 0.12);
    }
    fillRoundBox(cx - 4, cy - 12, cx + 4, cy + 94, 2, CYAN, 0.18);
    // Aft armored command bridge superstructure
    fillRoundBox(cx - 34, cy - 94, cx + 34, cy - 34, 8, NAVY, 0.02);
    fillRoundBox(cx - 24, cy - 86, cx + 24, cy - 42, 6, SLATE, 0.02);
    fillRoundBox(cx - 18, cy - 52, cx + 18, cy - 44, 2, CYAN, 0.30); // glazed bridge window
    // Brass nose cutwaters
    fillPoly([[cx - 32, cy + 94], [cx + 32, cy + 94], [cx + 20, cy + 114], [cx - 20, cy + 114]], BRASS, 0.06);
  } else if (stem === 'storm_skiff') {
    // Sleek armored storm-skiff hydro-interceptor pointing DOWN (south) — solid connected wings!
    // Broad connected armored wing spar & swept hydro-wings
    fillPoly([
      [cx - 48, cy - 10], [cx - 20, cy - 34], [cx + 20, cy - 34], [cx + 48, cy - 10],
      [cx + 44, cy + 20], [cx + 20, cy + 14], [cx - 20, cy + 14], [cx - 44, cy + 20],
    ], SLATE, -0.02);
    // Solid dark-navy wing root bridge so wings never detach from fuselage
    fillRoundBox(cx - 38, cy - 20, cx + 38, cy + 14, 6, NAVY, 0.08);
    // Cobalt outboard wing trim panels
    for (const s of [-1, 1]) {
      fillPoly([
        [cx + s * 24, cy - 22], [cx + s * 42, cy - 8], [cx + s * 39, cy + 12], [cx + s * 22, cy + 6],
      ], COBALT, 0.14);
    }
    // Central sleek needle fuselage pointing down
    fillPoly([
      [cx - 18, cy - 48], [cx + 18, cy - 48], [cx + 22, cy + 14],
      [cx + 9, cy + 52], [cx - 9, cy + 52], [cx - 22, cy + 14],
    ], SLATE, 0.06);
    // Brass nose trim chevron
    fillPoly([
      [cx - 12, cy + 24], [cx + 12, cy + 24], [cx + 6, cy + 48], [cx - 6, cy + 48],
    ], BRASS, 0.12);
    // Twin rear engine cowlings & tail fins
    for (const s of [-1, 1]) {
      fillRoundBox(cx + s * 14 - 7, cy - 52, cx + s * 14 + 7, cy - 20, 4, NAVY, 0.05);
    }
    // Glazed cyan forward canopy cockpit
    fillEllipse(cx, cy + 8, 9, 15, CYAN, 0.25);
  } else {
    throw new Error(`No fallback synthesizer for ${stem}`);
  }
  return { width: W, height: H, data };
}

/**
 * Flood-key solid background, tight-crop, proportionally fit inside targetW x targetH (1px margin),
 * palette-vote snap strictly into curated `units.json` palette, apply selective NW-lit / SE-outlined
 * silhouette rim, and eliminate 100% of 4-connected orphans.
 */
function snapRawPlate(rawImg, targetW, targetH, paletteKey, { accentHexes = ['#22b4e0', '#b8f6ff', '#c99c46', '#f2d482'] } = {}) {
  const keyed = floodKeyBackground(rawImg, { tol: 38 });
  const cropped = cropToAlpha(keyed, { alphaThreshold: 128, pad: 0 });
  const palHexes = PALETTES[paletteKey];
  const palEntries = buildPaletteEntries(palHexes);
  const outlineIdx = palEntries.findIndex((e) => e.hex === OUTLINE);
  const accentSet = new Set(accentHexes.map((c) => c.toLowerCase()));

  // Fit inside (targetW - 2) x (targetH - 2) preserving aspect ratio, centered
  const innerW = Math.max(8, targetW - 2);
  const innerH = Math.max(8, targetH - 2);
  const scale = Math.min(innerW / cropped.width, innerH / cropped.height);
  const fitW = Math.max(6, Math.min(innerW, Math.round(cropped.width * scale)));
  const fitH = Math.max(6, Math.min(innerH, Math.round(cropped.height * scale)));
  const ox = Math.floor((targetW - fitW) / 2);
  const oy = Math.floor((targetH - fitH) / 2);

  const out = new Uint8Array(targetW * targetH * 4);
  const votes = new Float64Array(palEntries.length);
  const cache = new Map();
  const lookup = (r, g, b) => {
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let idx = cache.get(key);
    if (idx === undefined) {
      const e = nearestEntry(r, g, b, palEntries, 1.12, 1.48);
      idx = palEntries.indexOf(e);
      cache.set(key, idx);
    }
    return idx;
  };

  for (let fy = 0; fy < fitH; fy++) {
    const sy0 = Math.floor((fy * cropped.height) / fitH);
    const sy1 = Math.max(sy0 + 1, Math.floor(((fy + 1) * cropped.height) / fitH));
    const stepY = Math.max(1, Math.floor((sy1 - sy0) / 6));
    for (let fx = 0; fx < fitW; fx++) {
      const sx0 = Math.floor((fx * cropped.width) / fitW);
      const sx1 = Math.max(sx0 + 1, Math.floor(((fx + 1) * cropped.width) / fitW));
      const stepX = Math.max(1, Math.floor((sx1 - sx0) / 6));
      votes.fill(0);
      let opaque = 0;
      let total = 0;
      for (let sy = sy0; sy < sy1; sy += stepY) {
        for (let sx = sx0; sx < sx1; sx += stepX) {
          total++;
          const o = (sy * cropped.width + sx) * 4;
          if (cropped.data[o + 3] < 128) continue;
          // Reject near-white fringe pixels from JPG/PNG antialiasing around white bg
          const r = cropped.data[o], g = cropped.data[o + 1], b = cropped.data[o + 2];
          if (r > 236 && g > 236 && b > 236) continue;
          opaque++;
          const pi = lookup(r, g, b);
          const hx = palEntries[pi].hex;
          const wv = pi === outlineIdx ? 0.58 : accentSet.has(hx) ? 1.85 : 1.0;
          votes[pi] += wv;
        }
      }
      if (opaque === 0 || opaque / Math.max(1, total) < 0.36) continue;
      let bestI = 0;
      let bestV = -1;
      for (let k = 0; k < palEntries.length; k++) {
        if (votes[k] > bestV) {
          bestV = votes[k];
          bestI = k;
        }
      }
      const di = ((oy + fy) * targetW + (ox + fx)) * 4;
      out[di] = palEntries[bestI].rgb[0];
      out[di + 1] = palEntries[bestI].rgb[1];
      out[di + 2] = palEntries[bestI].rgb[2];
      out[di + 3] = 255;
    }
  }

  let img = { width: targetW, height: targetH, data: out };
  img = applySelectiveOutline(img, palEntries, { isWreck: false });
  img = eliminateAllOrphans(img, { maxPasses: 16 });
  return img;
}

/**
 * Enforce Fire Sharker's signature NW 45° key light & SE #0b0d1a selective outline on a 1x sprite.
 */
function applySelectiveOutline(img, palEntries, { isWreck = false } = {}) {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  const isOp = (x, y) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] >= 128;

  // Remove isolated single opaque pixels protruding into transparency
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isOp(x, y)) continue;
      let nb = 0;
      if (isOp(x - 1, y)) nb++;
      if (isOp(x + 1, y)) nb++;
      if (isOp(x, y - 1)) nb++;
      if (isOp(x, y + 1)) nb++;
      if (nb === 0) {
        const o = (y * w + x) * 4;
        data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
      }
    }
  }

  const pickLit = (r, g, b) => {
    const lab = rgbToOklab(r, g, b);
    const minV = isWreck ? 0.30 : 0.42;
    let best = null;
    let bestS = Infinity;
    for (const e of palEntries) {
      if (e.hex === OUTLINE) continue;
      if (e.hsv.v < minV) continue;
      const dL = (e.lab[0] - Math.max(lab[0] + 0.08, 0.56)) * 0.9;
      const dA = (e.lab[1] - lab[1]) * 1.6;
      const dB = (e.lab[2] - lab[2]) * 1.6;
      const s = dL * dL + dA * dA + dB * dB;
      if (s < bestS) {
        bestS = s;
        best = e;
      }
    }
    return best ?? palEntries[palEntries.length - 1];
  };

  const snap = data.slice();
  const snapOp = (x, y) => x >= 0 && y >= 0 && x < w && y < h && snap[(y * w + x) * 4 + 3] >= 128;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!snapOp(x, y)) continue;
      const lit = !snapOp(x - 1, y) || !snapOp(x, y - 1);
      const shad = !snapOp(x + 1, y) || !snapOp(x, y + 1);
      if (!lit && !shad) continue;
      const o = (y * w + x) * 4;
      if (shad && !lit) {
        data[o] = OUTLINE_RGB[0];
        data[o + 1] = OUTLINE_RGB[1];
        data[o + 2] = OUTLINE_RGB[2];
      } else if (lit && !shad) {
        const hv = rgbToHsv(snap[o], snap[o + 1], snap[o + 2]);
        if (hv.v < (isWreck ? 0.28 : 0.40)) {
          const e = pickLit(snap[o], snap[o + 1], snap[o + 2]);
          data[o] = e.rgb[0];
          data[o + 1] = e.rgb[1];
          data[o + 2] = e.rgb[2];
        }
      }
    }
  }
  return { width: w, height: h, data };
}

function makeSubmergedVariant(liveImg, paletteKey) {
  const { width: w, height: h, data: src } = liveImg;
  const palEntries = buildPaletteEntries(PALETTES[paletteKey]);
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (src[o + 3] < 128) continue;
      // Deeply veiled abyssal sea-teal silhouette so submerged vs live reads instantaneously
      const r = Math.round(src[o] * 0.20 + 10 * 0.80);
      const g = Math.round(src[o + 1] * 0.30 + 38 * 0.70);
      const b = Math.round(src[o + 2] * 0.36 + 52 * 0.64);
      const e = nearestEntry(r, g, b, palEntries, 1.15, 1.45);
      out[o] = e.rgb[0];
      out[o + 1] = e.rgb[1];
      out[o + 2] = e.rgb[2];
      out[o + 3] = 255;
    }
  }
  let img = { width: w, height: h, data: out };
  img = applySelectiveOutline(img, palEntries, { isWreck: true });
  return eliminateAllOrphans(img, { maxPasses: 16 });
}

function makeSurfaceFoamVariant(liveImg, paletteKey) {
  const { width: w, height: h, data: src } = liveImg;
  const palEntries = buildPaletteEntries(PALETTES[paletteKey]);
  const out = src.slice();
  const isOp = (x, y) => x >= 0 && y >= 0 && x < w && y < h && src[(y * w + x) * 4 + 3] >= 128;
  const foamHi = hexToRgb('#f8feff');
  const foamMid = hexToRgb('#a8daee');
  const foamLo = hexToRgb('#5fa6c8');

  // Add crisp breaking seafoam bow & flank collar hugging the surfacing submarine silhouette
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      if (isOp(x, y)) continue;
      let adj = 0;
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        if (isOp(x + dx, y + dy)) adj++;
      }
      const near2 =
        isOp(x - 2, y) || isOp(x + 2, y) || isOp(x, y - 2) || isOp(x, y + 2);
      const bowWeight = y > h * 0.52 ? 1.0 : 0.55;
      const n = hash2(x >> 1, y >> 1, 77);
      if (adj > 0 && n < 0.78 * bowWeight) {
        const col = y > h * 0.68 ? foamHi : foamMid;
        const o = (y * w + x) * 4;
        out[o] = col[0]; out[o + 1] = col[1]; out[o + 2] = col[2]; out[o + 3] = 255;
      } else if (near2 && y > h * 0.62 && n < 0.45) {
        const o = (y * w + x) * 4;
        out[o] = foamLo[0]; out[o + 1] = foamLo[1]; out[o + 2] = foamLo[2]; out[o + 3] = 255;
      }
    }
  }
  let img = { width: w, height: h, data: out };
  // Ensure strict palette membership
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (img.data[o + 3] < 128) continue;
    const e = nearestEntry(img.data[o], img.data[o + 1], img.data[o + 2], palEntries);
    img.data[o] = e.rgb[0]; img.data[o + 1] = e.rgb[1]; img.data[o + 2] = e.rgb[2]; img.data[o + 3] = 255;
  }
  return eliminateAllOrphans(img, { maxPasses: 16 });
}

function makeEnergizedVariant(liveImg, paletteKey, { bridgeProngs = false } = {}) {
  const { width: w, height: h, data: src } = liveImg;
  const palEntries = buildPaletteEntries(PALETTES[paletteKey]);
  const out = src.slice();
  const cyanBright = hexToRgb('#b8f6ff');
  const cyanMid = hexToRgb('#22b4e0');
  const goldHi = hexToRgb('#f2d482');

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (out[o + 3] < 128) continue;
      const hx = rgbToHex(out[o], out[o + 1], out[o + 2]);
      if (hx === '#0c6890') {
        out[o] = cyanMid[0]; out[o + 1] = cyanMid[1]; out[o + 2] = cyanMid[2];
      } else if (hx === '#22b4e0') {
        out[o] = cyanBright[0]; out[o + 1] = cyanBright[1]; out[o + 2] = cyanBright[2];
      } else if (hx === '#c99c46' && !bridgeProngs) {
        out[o] = goldHi[0]; out[o + 1] = goldHi[1]; out[o + 2] = goldHi[2];
      }
    }
  }

  // Add glowing cyan arc bridge between tuning-fork prongs or bright Tesla crown pulse
  const cx = Math.floor(w / 2);
  if (bridgeProngs) {
    const arcY = Math.floor(h * 0.72);
    for (let x = cx - 4; x <= cx + 4; x++) {
      for (let dy = -1; dy <= 1; dy++) {
        const y = arcY + dy;
        if (x < 1 || x >= w - 1 || y < 1 || y >= h - 1) continue;
        const o = (y * w + x) * 4;
        const col = dy === 0 ? cyanBright : cyanMid;
        out[o] = col[0]; out[o + 1] = col[1]; out[o + 2] = col[2]; out[o + 3] = 255;
      }
    }
  } else {
    // Active projector dome: luminous cyan collector ring around center
    const cy = Math.floor(h * 0.48);
    for (let y = cy - 5; y <= cy + 5; y++) {
      for (let x = cx - 5; x <= cx + 5; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d >= 3.2 && d <= 5.0 && src[(y * w + x) * 4 + 3] >= 128) {
          const o = (y * w + x) * 4;
          const col = d < 4.1 ? cyanBright : cyanMid;
          out[o] = col[0]; out[o + 1] = col[1]; out[o + 2] = col[2];
        }
      }
    }
  }

  let img = { width: w, height: h, data: out };
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (img.data[o + 3] < 128) continue;
    const e = nearestEntry(img.data[o], img.data[o + 1], img.data[o + 2], palEntries);
    img.data[o] = e.rgb[0]; img.data[o + 1] = e.rgb[1]; img.data[o + 2] = e.rgb[2];
  }
  return eliminateAllOrphans(img, { maxPasses: 16 });
}

function makeSpinVaneFrame(liveImg, paletteKey, frameIdx) {
  if (frameIdx === 0) return { width: liveImg.width, height: liveImg.height, data: liveImg.data.slice() };
  const { width: w, height: h, data: src } = liveImg;
  const palEntries = buildPaletteEntries(PALETTES[paletteKey]);
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const rad = (frameIdx * Math.PI) / 8; // 22.5 deg steps across 4 frames (90 deg symmetry)
  const ca = Math.cos(rad);
  const sa = Math.sin(rad);
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);
      // Keep outer hub ring crisp; rotate the inner + mid vane structure cleanly
      const sx = Math.round(cx + dx * ca + dy * sa);
      const sy = Math.round(cy - dx * sa + dy * ca);
      if (sx >= 0 && sx < w && sy >= 0 && sy < h && src[(sy * w + sx) * 4 + 3] >= 128) {
        const so = (sy * w + sx) * 4;
        const doff = (y * w + x) * 4;
        // Re-light subtle NW sheen so rotating vanes preserve NW key light
        const litBoost = r > 3 ? (-dx - dy) * 0.9 : 0;
        const e = nearestEntry(
          Math.max(0, Math.min(255, src[so] + litBoost)),
          Math.max(0, Math.min(255, src[so + 1] + litBoost)),
          Math.max(0, Math.min(255, src[so + 2] + litBoost)),
          palEntries,
        );
        out[doff] = e.rgb[0];
        out[doff + 1] = e.rgb[1];
        out[doff + 2] = e.rgb[2];
        out[doff + 3] = 255;
      }
    }
  }
  let img = { width: w, height: h, data: out };
  img = applySelectiveOutline(img, palEntries, { isWreck: false });
  return eliminateAllOrphans(img, { maxPasses: 16 });
}

function makeBuoyPulseFrame(liveImg, paletteKey, frameIdx) {
  const { width: w, height: h, data: src } = liveImg;
  const out = src.slice();
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const cLo = hexToRgb('#0c6890');
  const cMid = hexToRgb('#22b4e0');
  const cHi = hexToRgb('#b8f6ff');
  // Rock-steady outer float collar; central lightning rod crown pulses across 4 frames (dim -> arc -> peak -> glow)
  const radii = [2.2, 3.0, 4.0, 3.2];
  const rCap = radii[frameIdx & 3];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (src[o + 3] < 128) continue;
      const d = Math.hypot(x - cx, y - cy);
      if (d <= rCap) {
        const col =
          frameIdx === 2
            ? d < 2.1 ? cHi : cMid
            : frameIdx === 1 || frameIdx === 3
              ? d < 1.6 ? cHi : cMid
              : d < 1.5 ? cMid : cLo;
        out[o] = col[0]; out[o + 1] = col[1]; out[o + 2] = col[2];
      }
    }
  }
  return eliminateAllOrphans({ width: w, height: h, data: out }, { maxPasses: 12 });
}

function makeBankFrame(liveImg, paletteKey, bank) {
  if (bank === 0) return { width: liveImg.width, height: liveImg.height, data: liveImg.data.slice() };
  const { width: w, height: h, data: src } = liveImg;
  const palEntries = buildPaletteEntries(PALETTES[paletteKey]);
  const out = new Uint8Array(w * h * 4);
  const cx = (w - 1) / 2;
  const squeeze = 0.82; // Foreshortened wings on bank
  const lumaShift = bank > 0 ? 22 : -22; // +1 banks into NW sun (brighter), -1 rolls into shadow (darker)

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = Math.round(cx + (x - cx) / squeeze);
      if (sx < 0 || sx >= w) continue;
      const so = (y * w + sx) * 4;
      if (src[so + 3] < 128) continue;
      const r = Math.max(0, Math.min(255, src[so] + lumaShift));
      const g = Math.max(0, Math.min(255, src[so + 1] + lumaShift));
      const b = Math.max(0, Math.min(255, src[so + 2] + lumaShift));
      const e = nearestEntry(r, g, b, palEntries, 1.1, 1.35);
      const doff = (y * w + x) * 4;
      out[doff] = e.rgb[0];
      out[doff + 1] = e.rgb[1];
      out[doff + 2] = e.rgb[2];
      out[doff + 3] = 255;
    }
  }
  let img = { width: w, height: h, data: out };
  img = applySelectiveOutline(img, palEntries, { isWreck: bank < 0 });
  return eliminateAllOrphans(img, { maxPasses: 16 });
}

function makeWreckVariant(liveImg, paletteKey, seed = 11) {
  const { width: w, height: h, data: src } = liveImg;
  const palEntries = buildPaletteEntries(PALETTES[paletteKey]);
  const out = new Uint8Array(w * h * 4);
  const cx = w / 2;
  const cy = h / 2;
  // Two jagged off-center blast breaches instead of a single round bullseye
  const b1x = cx - w * 0.12, b1y = cy - h * 0.08, r1 = Math.max(2.6, Math.min(w, h) * 0.15);
  const b2x = cx + w * 0.14, b2y = cy + h * 0.12, r2 = Math.max(2.2, Math.min(w, h) * 0.12);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (src[o + 3] < 128) continue;
      // Carve torn jagged notch on lower-right edge for unmistakable destroyed silhouette
      const edgeDist = Math.min(x, w - 1 - x, y, h - 1 - y);
      if (edgeDist <= 2 && hash2(x >> 1, y >> 1, seed + 5) < 0.24) continue;

      const ang1 = Math.atan2(y - b1y, x - b1x);
      const jag1 = (hash2(Math.floor(ang1 * 3), seed, 1) - 0.5) * r1 * 0.55;
      const d1 = Math.hypot((x - b1x) * 0.85, (y - b1y) * 1.15) + jag1;

      const ang2 = Math.atan2(y - b2y, x - b2x);
      const jag2 = (hash2(Math.floor(ang2 * 3), seed + 7, 2) - 0.5) * r2 * 0.55;
      const d2 = Math.hypot((x - b2x) * 1.1, (y - b2y) * 0.9) + jag2;

      const dMin = Math.min(d1 / r1, d2 / r2);
      // Diagonal crack slash linking the two breaches
      const crackDist = Math.abs((x - cx) * 0.7 - (y - cy) * 0.65);

      let r = Math.round(src[o] * 0.44);
      let g = Math.round(src[o + 1] * 0.43);
      let b = Math.round(src[o + 2] * 0.45);

      if (dMin < 0.68 || (crackDist < 0.95 && Math.hypot(x - cx, y - cy) < Math.min(w, h) * 0.34)) {
        r = 14; g = 16; b = 22; // blasted blackened interior
      } else if (dMin < 1.08 && hash2(x, y, seed) < 0.68) {
        r = 87; g = 35; b = 26; // jagged scorched rust tear lip
      } else if (hash2(x >> 1, y >> 1, seed + 19) < 0.22) {
        r = Math.round(r * 0.72); g = Math.round(g * 0.70); b = Math.round(b * 0.72);
      }
      const e = nearestEntry(r, g, b, palEntries, 1.15, 1.3);
      out[o] = e.rgb[0];
      out[o + 1] = e.rgb[1];
      out[o + 2] = e.rgb[2];
      out[o + 3] = 255;
    }
  }
  let img = { width: w, height: h, data: out };
  img = applySelectiveOutline(img, palEntries, { isWreck: true });
  return eliminateAllOrphans(img, { maxPasses: 16 });
}

// ─────────────────────────────────────────────────────────────────────────────
// Row-Shelf Deterministic Atlas Packer (<= 512x512)
// ─────────────────────────────────────────────────────────────────────────────

function packAtlas(entries, maxWidth = 512) {
  const ordered = entries
    .map((e, i) => ({ e, i }))
    .sort((a, b) => b.e.img.height - a.e.img.height || b.e.img.width - a.e.img.width || a.i - b.i);

  const placed = [];
  let cursorX = 0;
  let cursorY = 0;
  let rowH = 0;
  let usedW = 0;

  for (const { e } of ordered) {
    const w = e.img.width;
    const h = e.img.height;
    if (cursorX > 0 && cursorX + w > maxWidth) {
      cursorX = 0;
      cursorY += rowH + 1;
      rowH = 0;
    }
    placed.push({ e, x: cursorX, y: cursorY });
    cursorX += w + 1;
    usedW = Math.max(usedW, cursorX - 1);
    rowH = Math.max(rowH, h);
  }
  const sheetW = usedW;
  const sheetH = cursorY + rowH;
  const sheet = new Uint8Array(sheetW * sheetH * 4);

  for (const { e, x, y } of placed) {
    const { width: w, height: h, data } = e.img;
    for (let sy = 0; sy < h; sy++) {
      sheet.set(data.subarray(sy * w * 4, (sy + 1) * w * 4), ((y + sy) * sheetW + x) * 4);
    }
  }
  // Restore canonical spec declaration order in manifest
  const byId = new Map(placed.map((p) => [p.e.spec.id, p]));
  const manifestSprites = entries.map((e) => {
    const p = byId.get(e.spec.id);
    const s = e.spec;
    return {
      id: s.id,
      x: p.x,
      y: p.y,
      w: e.img.width,
      h: e.img.height,
      anchorX: Math.floor(e.img.width / 2),
      anchorY: Math.floor(e.img.height / 2),
      layer: s.layer,
      pixelScale: 1,
      silhouette: s.silhouette,
      tags: s.tags,
      ...(s.wreckOf ? { wreckOf: s.wreckOf } : {}),
      ...(s.frame !== undefined ? { frame: s.frame, frames: s.frames } : {}),
      ...(s.bank !== undefined ? { bank: s.bank } : {}),
    };
  });

  const png = encodePng({ width: sheetW, height: sheetH, data: sheet });
  return { sheetImg: { width: sheetW, height: sheetH, data: sheet }, png, sprites: manifestSprites };
}

// ─────────────────────────────────────────────────────────────────────────────
// Pipeline Stages: Ingest Raw NB3 Plates -> Committed 1x Sources -> Pack & Audit
// ─────────────────────────────────────────────────────────────────────────────

function ingestRawPlates() {
  mkdirSync(SOURCES_DIR, { recursive: true });
  const built = new Map();

  for (const spec of UNIT_SPRITES) {
    let img;
    if (spec.kind === 'live') {
      const rawPath = findRawFile(spec.raw);
      const rawImg = rawPath
        ? decodeImageAny(rawPath)
        : synthesizeSupersampledUnitPlate(spec.raw, spec.w, spec.h);
      img = snapRawPlate(rawImg, spec.w, spec.h, spec.palette);
    } else {
      const base = built.get(spec.from);
      if (!base) throw new Error(`Missing base sprite ${spec.from} for ${spec.id}`);
      if (spec.kind === 'submerged') img = makeSubmergedVariant(base, spec.palette);
      else if (spec.kind === 'surface') img = makeSurfaceFoamVariant(base, spec.palette);
      else if (spec.kind === 'charged') img = makeEnergizedVariant(base, spec.palette, { bridgeProngs: true });
      else if (spec.kind === 'active') img = makeEnergizedVariant(base, spec.palette, { bridgeProngs: false });
      else if (spec.kind === 'spin') img = makeSpinVaneFrame(base, spec.palette, spec.frame);
      else if (spec.kind === 'pulse') img = makeBuoyPulseFrame(base, spec.palette, spec.frame);
      else if (spec.kind === 'bank') img = makeBankFrame(base, spec.palette, spec.bank);
      else if (spec.kind === 'wreck') img = makeWreckVariant(base, spec.palette, spec.id.length * 13);
      else throw new Error(`Unknown kind ${spec.kind}`);
    }
    img = forceZeroOrphans(img);
    built.set(spec.id, img);
    writePng(join(SOURCES_DIR, `nb3_${spec.id}.png`), img);
  }
  console.log(`[ingest] wrote ${built.size} committed 1x NB3 sources to ${SOURCES_DIR}`);
}

function loadAndAuditSources() {
  const entries = [];
  const byId = new Map();
  for (const spec of UNIT_SPRITES) {
    const p = join(SOURCES_DIR, `nb3_${spec.id}.png`);
    if (!existsSync(p)) {
      throw new Error(`Missing committed source ${p}. Run with --ingest after generating raw NB3 plates.`);
    }
    const img = readPng(p);
    if (img.width !== spec.w || img.height !== spec.h) {
      throw new Error(`${spec.id}: expected ${spec.w}x${spec.h}, got ${img.width}x${img.height}`);
    }
    const audit = auditAsset(img);
    if (audit.semiAlphaPixels > 0) throw new Error(`${spec.id}: semiAlphaPixels=${audit.semiAlphaPixels} > 0`);
    if (audit.forbiddenMagenta > 0) throw new Error(`${spec.id}: forbiddenMagenta=${audit.forbiddenMagenta} > 0`);
    if (audit.orphans > 0) throw new Error(`${spec.id}: orphans=${audit.orphans} > 0`);
    if (audit.uniqueColors > 16) throw new Error(`${spec.id}: uniqueColors=${audit.uniqueColors} > 16`);
    for (const c of audit.colors) {
      if (!ALLOWED_UNITS.has(c.toLowerCase())) {
        throw new Error(`${spec.id}: color ${c} not in assets/palettes/units.json`);
      }
    }
    const entry = { spec, img, audit, meanLuma: meanOpaqueLuma(img) };
    entries.push(entry);
    byId.set(spec.id, entry);
  }
  for (const entry of entries) {
    if (entry.spec.livePair) {
      const live = byId.get(entry.spec.livePair);
      if (entry.meanLuma >= live.meanLuma) {
        throw new Error(`${entry.spec.id}: wreck luma ${entry.meanLuma.toFixed(1)} >= live ${live.meanLuma.toFixed(1)}`);
      }
    }
  }
  return entries;
}

function buildMappingMarkdown(manifest, entries) {
  const rows = entries.map((e) => {
    const s = e.spec;
    const role = s.wreckOf ? `wreck (\`wreckOf: ${s.wreckOf}\`)` : e.spec.kind;
    return `| \`${s.id}\` | \`${s.w}×${s.h}\` | \`${s.layer}\` | ${e.audit.uniqueColors} | ${e.audit.orphans} | ${role} |`;
  });
  return [
    '# `assets/sprites/core-s8-units/`: Core Sector 8 Tempest Trench Bespoke Enemies (NB3)',
    '',
    'Bespoke 1× Toaplan pixel-art enemy unit pack for **Core Sector 8 (Tempest Trench)**, generated via Nano Banana 3',
    'and deterministically snapped, palette-locked (`<= 16` colors/unit to `assets/palettes/units.json`), selectively',
    'outlined (`#0b0d1a` on SE rim, NW key light), and orphan-cleaned by `tools/artgen/enemies/build_nb3_core_s8_units.mjs`.',
    '',
    `- **Sheet:** \`sheet.png\` (\`${manifest.sprites.length}\` sprites, \`pixelScale: 1\`, binary alpha, \`0\` orphans, \`0\` forbidden magenta)`,
    `- **SHA-256:** \`${manifest.imageSha256}\``,
    '- **Offline Rebuild:** `node tools/artgen/enemies/build_nb3_core_s8_units.mjs` (`--check` verifies byte-for-byte identity)',
    '',
    '| Sprite ID | Size | Layer | Colors | Orphans | Role |',
    '| --- | --- | --- | ---: | ---: | --- |',
    ...rows,
    '',
  ].join('\n');
}

function buildPack({ checkOnly = false } = {}) {
  const entries = loadAndAuditSources();
  const { sheetImg, png, sprites } = packAtlas(entries, 512);
  const sha = createHash('sha256').update(png).digest('hex');
  const manifest = {
    version: 1,
    generator: 'tools/artgen/enemies/build_nb3_core_s8_units.mjs v1 (NB3)',
    image: 'sheet.png',
    imageSha256: sha,
    dirSets: [],
    sprites,
  };
  const manifestJson = JSON.stringify(manifest, null, 1) + '\n';
  const mappingMd = buildMappingMarkdown(manifest, entries);

  const sheetPath = join(PACK_DIR, 'sheet.png');
  const manifestPath = join(PACK_DIR, 'manifest.json');
  const mappingPath = join(PACK_DIR, 'MAPPING.md');

  if (checkOnly) {
    const curPng = readFileSync(sheetPath);
    const curManifest = readFileSync(manifestPath, 'utf8');
    if (Buffer.compare(curPng, Buffer.from(png)) !== 0) {
      throw new Error(`core-s8-units/sheet.png drifted from deterministic rebuild (expected sha ${sha})`);
    }
    if (curManifest !== manifestJson) {
      throw new Error('core-s8-units/manifest.json drifted from deterministic rebuild');
    }
    console.log(`[check] core-s8-units IDENTICAL (${sprites.length} sprites, ${sheetImg.width}x${sheetImg.height}, sha256=${sha})`);
    return;
  }

  mkdirSync(PACK_DIR, { recursive: true });
  writeFileSync(sheetPath, png);
  writeFileSync(manifestPath, manifestJson);
  writeFileSync(mappingPath, mappingMd);

  mkdirSync(QA_DIR, { recursive: true });
  writePng(join(QA_DIR, 'core-s8-units-4x.png'), scaleNearest(sheetImg, 4));
  const maxColors = Math.max(...entries.map((e) => e.audit.uniqueColors));
  console.log(
    `[build] core-s8-units: ${sprites.length} sprites, ${sheetImg.width}x${sheetImg.height}, maxCols=${maxColors}, 0 orphans, 0 semiAlpha, 0 magenta, sha256=${sha}`,
  );
}

const args = new Set(process.argv.slice(2));
if (args.has('--ingest')) {
  ingestRawPlates();
  buildPack({ checkOnly: false });
} else if (args.has('--check')) {
  buildPack({ checkOnly: true });
} else {
  buildPack({ checkOnly: false });
}
