#!/usr/bin/env node
// Fire Sharker — Core Sector 7 (Volcanic Caldera) Nano Banana 3 Bespoke Enemy Pack Builder.
//
// Processes raw high-res Nano Banana 3 concept/sprite plates from gitignored
// `agents/graphics-review/nb3-raw/core-s7/units/` into committed 1x palette-locked PNGs under
// `assets/sprites/core-s7-units/sources/nb3_*.png`, then deterministically packs
// `assets/sprites/core-s7-units/{sheet.png,manifest.json}` offline with zero external dependencies.
//
// Usage:
//   node tools/artgen/enemies/build_nb3_core_s7_units.mjs --ingest   # raw NB3 -> committed sources/ -> sheet + manifest
//   node tools/artgen/enemies/build_nb3_core_s7_units.mjs            # offline rebuild from committed sources/
//   node tools/artgen/enemies/build_nb3_core_s7_units.mjs --check    # verify sheet pixels, manifest and art-bible gates

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSpriteSheet, encodePng, readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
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
  cropToAlpha,
  decodeImageAny,
  eliminateAllOrphans,
  NB3_RAW_ROOT,
  REPO_ROOT,
} from '../nb3.mjs';

const PACK_DIR = join(REPO_ROOT, 'assets/sprites/core-s7-units');
const SOURCES_DIR = join(PACK_DIR, 'sources');
const RAW_DIR = join(NB3_RAW_ROOT, 'core-s7/units');

const UNITS = loadPaletteFile(join(REPO_ROOT, 'assets/palettes/units.json'));
const OUTLINE = UNITS.shared.outline.toLowerCase(); // #0b0d1a
const ALLOWED_UNITS = new Set([OUTLINE]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) for (const c of v) ALLOWED_UNITS.add(c.toLowerCase());
}

// ─────────────────────────────────────────────────────────────────────────────
// Curated <= 16-Color Volcanic Caldera Palettes (verified subsets of units.json)
// ─────────────────────────────────────────────────────────────────────────────

const PALETTES = {
  // Basalt/obsidian armor + hammered brass/copper prow + molten amber furnace slits
  s7_caldera_mech: [
    '#0b0d1a',
    '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', // crane_gunmetal basalt steel
    '#2b2012', '#5c431e', '#946d2e', '#c99c46', '#f2d482', // brass_bronze prow shield
    '#581d15', '#8c301e', '#bb5330',                       // crane_oxide accent
    '#e0821c', '#fff0a8',                                  // core_amber molten vents
  ],
  // Segmented bronze drill-worm + foundry iron + glowing crucible
  s7_drill_worm: [
    '#0b0d1a',
    '#1c171a', '#2e2624', '#4f4038', '#9c7a5c',            // foundry_iron segments
    '#252c39', '#414a5a', '#677284', '#a2adbb',            // crane_gunmetal collars
    '#5c431e', '#946d2e', '#c99c46', '#f2d482',            // brass_bronze auger drill
    '#b84410', '#e0821c', '#fff0a8',                       // core_amber crucible/magma
  ],
  // Needle-nose obsidian ceramic dart + crimson-oxide leading edges + amber burners
  s7_cinder_dart: [
    '#0b0d1a',
    '#0e0f1c', '#262844', '#474b72', '#7880a8', '#b8bede', // aegis_obsidian airframe
    '#414a5a', '#677284', '#d0dce8',                       // crane_gunmetal spine/canopy + steel rim
    '#581d15', '#8c301e', '#bb5330', '#e5925e',            // crane_oxide ceramic heat-edges
    '#b84410', '#e0821c', '#fff0a8',                       // core_amber ceramic burners
  ],
  // Four-lobed hammered copper + dark slate pressure sphere + molten amber eye
  s7_cluster_pod: [
    '#0b0d1a',
    '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', // crane_gunmetal core ring
    '#2b0f0d', '#581d15', '#8c301e', '#bb5330', '#e5925e', // crane_oxide copper lobes
    '#946d2e', '#c99c46',                                  // brass_bronze bolts
    '#b84410', '#e0821c', '#fff0a8',                       // core_amber pressure eye
  ],
  // Destructible octagonal basalt cooling valve + bronze collar + iron handwheel
  s7_slag_valve: [
    '#0b0d1a',
    '#1c171a', '#2e2624', '#4f4038', '#9c7a5c',            // foundry_iron basalt plinth
    '#252c39', '#414a5a', '#677284', '#a2adbb',            // crane_gunmetal corner plates
    '#581d15', '#8c301e', '#bb5330', '#e5925e',            // crane_oxide wheel & collar
    '#b84410', '#e0821c', '#fff0a8',                       // core_amber magma surge
  ],
  // Ignis Drill mid-boss (obsidian-slate + hammered copper + twin bronze drills + molten vents)
  s7_ignis_drill: [
    '#0b0d1a',
    '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', // crane_gunmetal obsidian brow
    '#2e2624', '#4f4038',                                  // foundry_iron treads/sockets
    '#581d15', '#8c301e', '#bb5330', '#e5925e',            // crane_oxide copper plates
    '#c99c46',                                             // brass_bronze drill ridges
    '#b84410', '#e0821c', '#fff0a8',                       // core_amber furnace slits
  ],
  // Charred soot-blackened volcanic wreck palette (subdued contrast, zero bright flames)
  s7_wreck: [
    '#0b0d1a',
    '#0b090d', '#1c171a', '#2e2624', '#4f4038', '#9c7a5c', // foundry_iron charred soot
    '#0e1016', '#22262e', '#3c424e', '#5a6270',            // dark_metal twisted iron
    '#252c39', '#414a5a', '#677284',                       // crane_gunmetal broken edges
    '#2b0f0d', '#581d15', '#8c301e',                       // scorched dark oxide
  ],
};

for (const [k, list] of Object.entries(PALETTES)) {
  const uniq = new Set(list.map((c) => c.toLowerCase()));
  if (uniq.size > 16) throw new Error(`Palette ${k} has ${uniq.size} > 16 colors`);
  for (const c of uniq) {
    if (!ALLOWED_UNITS.has(c)) throw new Error(`Palette ${k} invalid color ${c} not in units.json`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Unit Sprite Specifications
// ─────────────────────────────────────────────────────────────────────────────

const BASE_SPECS = [
  // 1. Caldera Phalanx (40x34)
  {
    id: 'v8u_s7_caldera_phalanx',
    raw: 'caldera_phalanx_live.jpg',
    w: 40, h: 34, layer: 'L2_GroundUnits', silhouette: true,
    palette: 's7_caldera_mech',
    accents: ['#f2d482', '#c99c46', '#e0821c', '#fff0a8'],
    replaces: 'enemy_caldera_phalanx',
    tags: ['unit', 'core_s7', 'ground', 'caldera_phalanx'],
  },
  {
    id: 'v8u_s7_caldera_phalanx_open',
    raw: 'caldera_phalanx_open.jpg',
    w: 40, h: 34, layer: 'L2_GroundUnits', silhouette: true,
    palette: 's7_caldera_mech',
    accents: ['#f2d482', '#c99c46', '#e0821c', '#fff0a8'],
    tags: ['unit', 'core_s7', 'ground', 'caldera_phalanx', 'open'],
  },
  {
    id: 'v8u_s7_caldera_phalanx_wreck',
    raw: 'caldera_phalanx_wreck.jpg',
    w: 40, h: 34, layer: 'L2_GroundUnits', silhouette: false, isWreck: true,
    palette: 's7_wreck',
    wreckOf: 'enemy_caldera_phalanx',
    tags: ['unit', 'core_s7', 'ground', 'caldera_phalanx', 'wreck'],
  },

  // 2. Slag Burrower (32x38)
  {
    id: 'v8u_s7_slag_burrower',
    raw: 'slag_burrower_live.jpg',
    w: 32, h: 38, layer: 'L2_GroundUnits', silhouette: true,
    palette: 's7_drill_worm',
    accents: ['#f2d482', '#c99c46', '#e0821c', '#fff0a8'],
    replaces: 'enemy_slag_burrower',
    tags: ['unit', 'core_s7', 'ground', 'slag_burrower'],
  },
  {
    id: 'v8u_s7_slag_burrower_emerge',
    raw: 'slag_burrower_emerge.jpg',
    w: 32, h: 38, layer: 'L2_GroundUnits', silhouette: true,
    palette: 's7_drill_worm',
    accents: ['#f2d482', '#c99c46', '#b84410', '#e0821c', '#fff0a8'],
    tags: ['unit', 'core_s7', 'ground', 'slag_burrower', 'emerge'],
  },
  {
    id: 'v8u_s7_slag_burrower_wreck',
    raw: 'slag_burrower_live.jpg',
    deriveWreck: true,
    w: 32, h: 38, layer: 'L2_GroundUnits', silhouette: false, isWreck: true,
    palette: 's7_wreck',
    wreckOf: 'enemy_slag_burrower',
    tags: ['unit', 'core_s7', 'ground', 'slag_burrower', 'wreck'],
  },

  // 3. Cinder Kamikaze (22x26 3-bank + 16-dir 26x26 + wreck)
  {
    id: 'v8u_s7_cinder_kamikaze_b0',
    raw: 'cinder_kamikaze_b0.jpg',
    w: 22, h: 26, layer: 'L3_AirUnits', silhouette: true,
    palette: 's7_cinder_dart',
    accents: ['#e5925e', '#bb5330', '#e0821c', '#fff0a8', '#b8bede'],
    tags: ['unit', 'core_s7', 'air', 'cinder_kamikaze', 'bank'],
    extra: { bank: 0 },
  },
  {
    id: 'v8u_s7_cinder_kamikaze_bm1',
    raw: 'cinder_kamikaze_bm1.jpg',
    w: 22, h: 26, layer: 'L3_AirUnits', silhouette: true,
    palette: 's7_cinder_dart',
    accents: ['#bb5330', '#e0821c', '#fff0a8'],
    tags: ['unit', 'core_s7', 'air', 'cinder_kamikaze', 'bank'],
    extra: { bank: -1 },
  },
  {
    id: 'v8u_s7_cinder_kamikaze_bp1',
    raw: 'cinder_kamikaze_bm1.jpg',
    mirrorAndLitBank: true,
    w: 22, h: 26, layer: 'L3_AirUnits', silhouette: true,
    palette: 's7_cinder_dart',
    accents: ['#e5925e', '#b8bede', '#e0821c', '#fff0a8'],
    tags: ['unit', 'core_s7', 'air', 'cinder_kamikaze', 'bank'],
    extra: { bank: 1 },
  },
  {
    id: 'v8u_s7_cinder_kamikaze_wreck',
    raw: 'cinder_kamikaze_wreck.jpg',
    w: 22, h: 26, layer: 'L3_AirUnits', silhouette: false, isWreck: true,
    palette: 's7_wreck',
    wreckOf: 'enemy_cinder_kamikaze',
    tags: ['unit', 'core_s7', 'air', 'cinder_kamikaze', 'wreck'],
  },

  // 4. Pyro Cluster Pod (28x28 2-frame pulse + 12x12 bomblet + wreck)
  {
    id: 'v8u_s7_pyro_cluster_pod_0',
    raw: 'pyro_cluster_pod_0.jpg',
    w: 28, h: 28, layer: 'L3_AirUnits', silhouette: true,
    palette: 's7_cluster_pod',
    accents: ['#e5925e', '#e0821c', '#fff0a8'],
    replaces: 'enemy_pyro_cluster_pod',
    tags: ['unit', 'core_s7', 'air', 'pyro_cluster_pod', 'pulse'],
  },
  {
    id: 'v8u_s7_pyro_cluster_pod_1',
    raw: 'pyro_cluster_pod_1.jpg',
    w: 28, h: 28, layer: 'L3_AirUnits', silhouette: true,
    palette: 's7_cluster_pod',
    accents: ['#e5925e', '#b84410', '#e0821c', '#fff0a8'],
    tags: ['unit', 'core_s7', 'air', 'pyro_cluster_pod', 'pulse'],
  },
  {
    id: 'v8u_s7_pyro_bomblet',
    raw: 'pyro_bomblet.jpg',
    w: 12, h: 12, layer: 'L3_AirUnits', silhouette: true,
    palette: 's7_cluster_pod',
    accents: ['#e5925e', '#e0821c', '#fff0a8'],
    replaces: 'enemy_pyro_bomblet',
    tags: ['unit', 'core_s7', 'air', 'pyro_bomblet'],
  },
  {
    id: 'v8u_s7_pyro_cluster_pod_wreck',
    raw: 'pyro_cluster_pod_wreck.jpg',
    w: 28, h: 28, layer: 'L3_AirUnits', silhouette: false, isWreck: true,
    palette: 's7_wreck',
    wreckOf: 'enemy_pyro_cluster_pod',
    tags: ['unit', 'core_s7', 'air', 'pyro_cluster_pod', 'wreck'],
  },

  // 5. Slag Valve (32x32 destructible cooling valve / slag dam prop)
  {
    id: 'v8u_s7_slag_valve',
    raw: 'slag_valve_closed.jpg',
    w: 32, h: 32, layer: 'L2_GroundUnits', silhouette: true,
    palette: 's7_slag_valve',
    accents: ['#e5925e', '#bb5330', '#a2adbb'],
    replaces: 'enemy_slag_valve',
    tags: ['unit', 'core_s7', 'ground', 'slag_valve', 'prop'],
  },
  {
    id: 'v8u_s7_slag_valve_open',
    raw: 'slag_valve_open.jpg',
    w: 32, h: 32, layer: 'L2_GroundUnits', silhouette: true,
    palette: 's7_slag_valve',
    accents: ['#e5925e', '#b84410', '#e0821c', '#fff0a8'],
    tags: ['unit', 'core_s7', 'ground', 'slag_valve', 'open'],
  },
  {
    id: 'v8u_s7_slag_valve_wreck',
    raw: 'slag_valve_wreck.jpg',
    w: 32, h: 32, layer: 'L2_GroundUnits', silhouette: false, isWreck: true,
    palette: 's7_wreck',
    wreckOf: 'enemy_slag_valve',
    tags: ['unit', 'core_s7', 'ground', 'slag_valve', 'wreck'],
  },

  // 6. Ignis Drill Mid-Boss (44x48 head + 36x34 seg + wrecks)
  {
    id: 'v8u_s7_ignis_drill_head',
    raw: 'ignis_drill_head.jpg',
    w: 44, h: 48, layer: 'L2_GroundUnits', silhouette: true,
    palette: 's7_ignis_drill',
    accents: ['#e5925e', '#c99c46', '#e0821c', '#fff0a8'],
    replaces: 'enemy_ignis_drill_head',
    tags: ['unit', 'core_s7', 'ground', 'midboss', 'ignis_drill'],
  },
  {
    id: 'v8u_s7_ignis_drill_head_wreck',
    raw: 'ignis_drill_head_wreck.jpg',
    w: 44, h: 48, layer: 'L2_GroundUnits', silhouette: false, isWreck: true,
    palette: 's7_wreck',
    wreckOf: 'enemy_ignis_drill_head',
    tags: ['unit', 'core_s7', 'ground', 'midboss', 'ignis_drill', 'wreck'],
  },
  {
    id: 'v8u_s7_ignis_drill_seg',
    raw: 'ignis_drill_seg.jpg',
    w: 36, h: 34, layer: 'L2_GroundUnits', silhouette: true,
    palette: 's7_ignis_drill',
    accents: ['#e5925e', '#c99c46', '#e0821c', '#fff0a8'],
    replaces: 'enemy_ignis_drill_seg',
    tags: ['unit', 'core_s7', 'ground', 'midboss', 'ignis_drill'],
  },
  {
    id: 'v8u_s7_ignis_drill_seg_wreck',
    raw: 'ignis_drill_seg_wreck.jpg',
    w: 36, h: 34, layer: 'L2_GroundUnits', silhouette: false, isWreck: true,
    palette: 's7_wreck',
    wreckOf: 'enemy_ignis_drill_seg',
    tags: ['unit', 'core_s7', 'ground', 'midboss', 'ignis_drill', 'wreck'],
  },
];

// Add 16-direction pre-lit Cinder Kamikaze frames (d00=up, d04=east, d08=south, d12=west)
const DIR16_SPECS = Array.from({ length: 16 }, (_, d) => ({
  id: `v8u_s7_cinder_kamikaze_d${String(d).padStart(2, '0')}`,
  raw: 'cinder_kamikaze_b0.jpg',
  rotateDir16: d,
  w: 26, h: 26, layer: 'L3_AirUnits', silhouette: true,
  palette: 's7_cinder_dart',
  accents: ['#e5925e', '#bb5330', '#e0821c', '#fff0a8', '#b8bede'],
  tags: ['unit', 'core_s7', 'air', 'cinder_kamikaze', 'direction'],
  extra: { dir: d, dirs: 16 },
}));

export const ALL_SPECS = [...BASE_SPECS, ...DIR16_SPECS];

export const DIR_SETS = [
  { base: 'v8u_s7_cinder_kamikaze', count: 16, replaces: 'enemy_cinder_kamikaze' },
];

// ─────────────────────────────────────────────────────────────────────────────
// Image Keying, High-Res Transform, Palette-Vote Snap & Selective Outline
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

/**
 * Cleanly key a #00ff00 chroma-green JPEG/PNG plate:
 * 1. Border flood-fill removes green backdrop & JPEG halo
 * 2. Removes trapped interior pure-green voids (volcanic sprites have zero neon green)
 * 3. Erodes 1px green fringe & despills residual green tint on edge pixels
 */
export function keyChromaGreen(img) {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  const isGreenBg = (r, g, b) => g > 110 && (g - Math.max(r, b)) > 36;
  const isHardGreen = (r, g, b) => g > 140 && (g - Math.max(r, b)) > 65;

  const vis = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0, tail = 0;

  const tryPush = (x, y) => {
    const i = y * w + x;
    if (vis[i]) return;
    const o = i * 4;
    if (data[o + 3] === 0 || isGreenBg(data[o], data[o + 1], data[o + 2])) {
      vis[i] = 1;
      data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
      queue[tail++] = i;
    }
  };
  for (let x = 0; x < w; x++) { tryPush(x, 0); tryPush(x, h - 1); }
  for (let y = 0; y < h; y++) { tryPush(0, y); tryPush(w - 1, y); }
  while (head < tail) {
    const i = queue[head++];
    const x = i % w;
    const y = (i - x) / w;
    if (x > 0) tryPush(x - 1, y);
    if (x + 1 < w) tryPush(x + 1, y);
    if (y > 0) tryPush(x, y - 1);
    if (y + 1 < h) tryPush(x, y + 1);
  }

  // Clear any trapped pure-green interior holes
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (data[o + 3] > 0 && isHardGreen(data[o], data[o + 1], data[o + 2])) {
      data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
    }
  }

  // Erode 1px green-fringe pixels touching transparent backdrop & despill boundary green
  const snapA = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) snapA[i] = data[i * 4 + 3];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (snapA[i] === 0) continue;
      const nearBg = snapA[i - 1] === 0 || snapA[i + 1] === 0 || snapA[i - w] === 0 || snapA[i + w] === 0;
      if (!nearBg) continue;
      const o = i * 4;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      if (g > Math.max(r, b) + 14 && g > 64) {
        data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
      } else if (g > Math.max(r, b)) {
        data[o + 1] = Math.max(r, b);
      }
    }
  }
  return { width: w, height: h, data };
}

/** Mirror horizontally and apply NW top-left sunlight boost for right-bank (bp1) frame. */
function makeSunlitMirror(img) {
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = (y * w + (w - 1 - x)) * 4;
      const di = (y * w + x) * 4;
      if (data[si + 3] < 128) continue;
      const nwBoost = 1.18 + 0.14 * (1 - (x / w + y / h) * 0.5);
      out[di] = Math.min(255, Math.round(data[si] * nwBoost + 10));
      out[di + 1] = Math.min(255, Math.round(data[si + 1] * nwBoost + 8));
      out[di + 2] = Math.min(255, Math.round(data[si + 2] * nwBoost + 6));
      out[di + 3] = 255;
    }
  }
  return { width: w, height: h, data: out };
}

/** Deterministically synthesize a charred, cratered wreck plate from a live NB3 plate. */
function synthesizeCharredWreck(img) {
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(w * h * 4);
  const cx = w * 0.52;
  const cy = h * 0.48;
  const rCrater = Math.min(w, h) * 0.24;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = (y * w + x) * 4;
      if (data[si + 3] < 128) continue;
      // Snap off the lower 16% jagged drill tip asymmetrically
      const cutY = h * (0.82 + 0.06 * Math.sin(x * 0.06));
      if (y > cutY) continue;
      const dx = x - cx, dy = y - cy;
      const ang = Math.atan2(dy, dx);
      const jag = 1 + 0.22 * Math.sin(ang * 5 + 1.1) + 0.12 * Math.cos(ang * 9);
      const d = Math.hypot(dx, dy) / (rCrater * jag);
      // Darken & desaturate into charred soot-iron tones (zero bright flames)
      const r = data[si], g = data[si + 1], b = data[si + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      let nr = Math.round(r * 0.30 + lum * 0.22);
      let ng = Math.round(g * 0.26 + lum * 0.20);
      let nb = Math.round(b * 0.24 + lum * 0.22);
      if (d < 0.72) {
        // Blown-out dark blast cavity
        nr = Math.round(nr * 0.35);
        ng = Math.round(ng * 0.35);
        nb = Math.round(nb * 0.42);
      } else if (d < 0.92) {
        // Jagged peeled charred rim catching dim NW light
        const lit = (dx + dy) < 0 ? 1.45 : 0.7;
        nr = Math.min(180, Math.round(nr * lit + (dx + dy < 0 ? 22 : 0)));
        ng = Math.min(180, Math.round(ng * lit + (dx + dy < 0 ? 18 : 0)));
        nb = Math.min(185, Math.round(nb * lit + (dx + dy < 0 ? 18 : 0)));
      }
      out[si] = nr;
      out[si + 1] = ng;
      out[si + 2] = nb;
      out[si + 3] = 255;
    }
  }
  return { width: w, height: h, data: out };
}

/**
 * Rotate a south-facing (`d08`) high-res RGBA plate clockwise by `angleRad`,
 * then apply directional NW 45-degree re-lighting so top-left surfaces stay brightly lit
 * and lower-right surfaces stay shaded at EVERY heading.
 */
export function rotateAndRelightHighRes(img, angleRad) {
  const { width: sw, height: sh, data: sdata } = img;
  const diag = Math.ceil(Math.hypot(sw, sh));
  const out = new Uint8Array(diag * diag * 4);
  const scx = sw * 0.5, scy = sh * 0.5;
  const dcx = diag * 0.5, dcy = diag * 0.5;
  const ca = Math.cos(-angleRad);
  const sa = Math.sin(-angleRad);
  const rad = Math.max(1, Math.min(sw, sh) * 0.46);

  for (let dy = 0; dy < diag; dy++) {
    for (let dx = 0; dx < diag; dx++) {
      const rx = dx - dcx;
      const ry = dy - dcy;
      const sx = Math.round(rx * ca - ry * sa + scx);
      const sy = Math.round(rx * sa + ry * ca + scy);
      if (sx < 0 || sy < 0 || sx >= sw || sy >= sh) continue;
      const si = (sy * sw + sx) * 4;
      if (sdata[si + 3] < 128) continue;
      // Subtle NW (-1, -1) world-space relight bias (preserves molten highlights while keeping NW light crisp)
      const nwDot = (-(rx + ry) * Math.SQRT1_2) / rad;
      const r = sdata[si], g = sdata[si + 1], b = sdata[si + 2];
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      const isEmissive = r > 180 && g > 90 && chroma > 85;
      const mult = isEmissive ? 1.0 : Math.max(0.74, Math.min(1.26, 1.0 + nwDot * 0.22));
      const di = (dy * diag + dx) * 4;
      out[di] = Math.min(255, Math.round(r * mult));
      out[di + 1] = Math.min(255, Math.round(g * mult));
      out[di + 2] = Math.min(255, Math.round(b * mult));
      out[di + 3] = 255;
    }
  }
  return cropToAlpha({ width: diag, height: diag, data: out }, { alphaThreshold: 128 });
}

function spriteStats(img) {
  const { width: w, height: h, data } = img;
  const px = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return [0, 0, 0, 0];
    const o = (y * w + x) * 4;
    return [data[o], data[o + 1], data[o + 2], data[o + 3]];
  };
  let edge = 0, darkEdge = 0, litN = 0, litV = 0, shN = 0, shV = 0, lumSum = 0, opaqueN = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = px(x, y);
      if (a === 0) continue;
      opaqueN++;
      lumSum += 0.299 * r + 0.587 * g + 0.114 * b;
      const [, , v] = hsv(r, g, b);
      const open = (dx, dy) => px(x + dx, y + dy)[3] === 0;
      const lit = open(-1, 0) || open(0, -1);
      const shadow = open(1, 0) || open(0, 1);
      if (lit || shadow) { edge++; if (v < 0.3) darkEdge++; }
      if (lit && !shadow) { litN++; litV += v; }
      if (shadow && !lit) { shN++; shV += v; }
    }
  }
  return {
    darkEdgeFrac: edge ? darkEdge / edge : 0,
    litDelta: (litN ? litV / litN : 0) - (shN ? shV / shN : 0),
    meanLum: opaqueN ? lumSum / opaqueN : 0,
  };
}

function pickLitRim(r, g, b, palEntries, minV = 0.38) {
  const lab = rgbToOklab(r, g, b);
  let best = null, bestScore = Infinity;
  for (const e of palEntries) {
    if (e.hex === OUTLINE) continue;
    const [, , v] = hsv(e.rgb[0], e.rgb[1], e.rgb[2]);
    if (v < minV) continue;
    const dL = (e.lab[0] - Math.max(lab[0], 0.54)) * 0.9;
    const dA = (lab[1] - e.lab[1]) * 1.7;
    const dB = (lab[2] - e.lab[2]) * 1.7;
    const score = dL * dL + dA * dA + dB * dB;
    if (score < bestScore) { bestScore = score; best = e; }
  }
  return best ?? palEntries.find((e) => e.hex !== OUTLINE) ?? palEntries[0];
}

/**
 * Deterministically snap a keyed high-res RGBA plate into exact `targetW x targetH`,
 * preserving aspect ratio centered with crisp 1px margin, palette-vote locked strictly to `palHexes`,
 * with directional NW selective outline and zero 4-connected orphans.
 */
export function snapHighResToUnit(keyedImg, targetW, targetH, palHexes, {
  accentHexes = [],
  isWreck = false,
  padPx = 1,
} = {}) {
  const cropped = cropToAlpha(keyedImg, { alphaThreshold: 128 });
  const palEntries = buildPaletteEntries(palHexes);
  const outlineIdx = palEntries.findIndex((e) => e.hex === OUTLINE);
  const outlineRgb = hexToRgb(OUTLINE);
  const accentSet = new Set(accentHexes.map((c) => c.toLowerCase()));

  const maxW = Math.max(2, targetW - padPx * 2);
  const maxH = Math.max(2, targetH - padPx * 2);
  const fitScale = Math.min(maxW / cropped.width, maxH / cropped.height);
  const fitW = Math.max(2, Math.round(cropped.width * fitScale));
  const fitH = Math.max(2, Math.round(cropped.height * fitScale));
  const offX = Math.floor((targetW - fitW) / 2);
  const offY = Math.floor((targetH - fitH) / 2);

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
        const dA = (lab[1] - e.lab[1]) * 1.55;
        const dB = (lab[2] - e.lab[2]) * 1.55;
        const d = dL * dL + dA * dA + dB * dB;
        if (d < bestD) { bestD = d; bestI = k; }
      }
      cache.set(key, bestI);
      idx = bestI;
    }
    return idx;
  };

  const out = new Uint8Array(targetW * targetH * 4);
  const secondChoice = new Int16Array(targetW * targetH).fill(-1);
  const votes = new Float64Array(palEntries.length);

  for (let ty = 0; ty < fitH; ty++) {
    const sy0 = Math.floor((ty * cropped.height) / fitH);
    const sy1 = Math.max(sy0 + 1, Math.floor(((ty + 1) * cropped.height) / fitH));
    const stepY = Math.max(1, Math.floor((sy1 - sy0) / 7));
    for (let tx = 0; tx < fitW; tx++) {
      const sx0 = Math.floor((tx * cropped.width) / fitW);
      const sx1 = Math.max(sx0 + 1, Math.floor(((tx + 1) * cropped.width) / fitW));
      const stepX = Math.max(1, Math.floor((sx1 - sx0) / 7));

      votes.fill(0);
      let opaqueN = 0, totalN = 0;
      for (let sy = sy0; sy < sy1; sy += stepY) {
        for (let sx = sx0; sx < sx1; sx += stepX) {
          totalN++;
          const o = (sy * cropped.width + sx) * 4;
          if (cropped.data[o + 3] < 128) continue;
          opaqueN++;
          const pi = lookupPalIdx(cropped.data[o], cropped.data[o + 1], cropped.data[o + 2]);
          const hx = palEntries[pi].hex;
          const wVote = pi === outlineIdx ? (isWreck ? 0.78 : 0.52) : accentSet.has(hx) ? 1.45 : 1.0;
          votes[pi] += wVote;
        }
      }
      if (opaqueN === 0 || opaqueN / Math.max(1, totalN) < 0.38) continue;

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
      const dx = offX + tx;
      const dy = offY + ty;
      const di = (dy * targetW + dx) * 4;
      out[di] = palEntries[bestI].rgb[0];
      out[di + 1] = palEntries[bestI].rgb[1];
      out[di + 2] = palEntries[bestI].rgb[2];
      out[di + 3] = 255;
      secondChoice[dy * targetW + dx] = bestBrightI >= 0 ? bestBrightI : bestI;
    }
  }

  // Remove isolated 1px silhouette speckles & fill 1px interior pinholes
  const isOp = (buf, x, y) => x >= 0 && y >= 0 && x < targetW && y < targetH && buf[(y * targetW + x) * 4 + 3] >= 128;
  for (let pass = 0; pass < 2; pass++) {
    const snap = out.slice();
    for (let y = 0; y < targetH; y++) {
      for (let x = 0; x < targetW; x++) {
        const on = (isOp(snap, x - 1, y) ? 1 : 0) + (isOp(snap, x + 1, y) ? 1 : 0)
          + (isOp(snap, x, y - 1) ? 1 : 0) + (isOp(snap, x, y + 1) ? 1 : 0);
        const o = (y * targetW + x) * 4;
        if (snap[o + 3] >= 128 && on === 0) {
          out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0;
        } else if (snap[o + 3] < 128 && on >= 3) {
          const nb = [[-1, 0], [1, 0], [0, -1], [0, 1]].find(([dx, dy]) => isOp(snap, x + dx, y + dy));
          if (nb) {
            const no = ((y + nb[1]) * targetW + (x + nb[0])) * 4;
            out[o] = snap[no]; out[o + 1] = snap[no + 1]; out[o + 2] = snap[no + 2]; out[o + 3] = 255;
          }
        }
      }
    }
  }

  // Add selective 1px SE outer outline (#0b0d1a) — include diagonal SE corner when adjacent to E/S so diagonal edges stay 4-connected!
  const snapOutline = out.slice();
  for (let y = 0; y < targetH; y++) {
    for (let x = 0; x < targetW; x++) {
      const o = (y * targetW + x) * 4;
      if (snapOutline[o + 3] < 128) {
        const hasL = isOp(snapOutline, x - 1, y);
        const hasU = isOp(snapOutline, x, y - 1);
        const hasUL = isOp(snapOutline, x - 1, y - 1);
        if (hasL || hasU || (hasUL && (isOp(snapOutline, x - 2, y) || isOp(snapOutline, x, y - 2)))) {
          out[o] = outlineRgb[0]; out[o + 1] = outlineRgb[1]; out[o + 2] = outlineRgb[2]; out[o + 3] = 255;
        }
        continue;
      }
    }
  }

  // Enforce crisp NW sunlit rim vs SE dark outline on outer boundary
  const applyBoundaryPass = (img, minRimV) => {
    for (let y = 0; y < targetH; y++) {
      for (let x = 0; x < targetW; x++) {
        if (!isOp(img.data, x, y)) continue;
        const lit = !isOp(img.data, x - 1, y) || !isOp(img.data, x, y - 1);
        const shadow = !isOp(img.data, x + 1, y) || !isOp(img.data, x, y + 1);
        if (!lit && !shadow) continue;
        const o = (y * targetW + x) * 4;
        if (shadow && !lit) {
          img.data[o] = outlineRgb[0]; img.data[o + 1] = outlineRgb[1]; img.data[o + 2] = outlineRgb[2];
        } else if (lit && !shadow) {
          const curHex = rgbToHex(img.data[o], img.data[o + 1], img.data[o + 2]);
          const [, , v] = hsv(img.data[o], img.data[o + 1], img.data[o + 2]);
          if (curHex === OUTLINE || v < minRimV) {
            const sc = secondChoice[y * targetW + x];
            if (sc >= 0 && palEntries[sc].hex !== OUTLINE && hsv(...palEntries[sc].rgb)[2] >= minRimV) {
              img.data[o] = palEntries[sc].rgb[0];
              img.data[o + 1] = palEntries[sc].rgb[1];
              img.data[o + 2] = palEntries[sc].rgb[2];
            } else {
              const rim = pickLitRim(img.data[o], img.data[o + 1], img.data[o + 2], palEntries, minRimV);
              img.data[o] = rim.rgb[0]; img.data[o + 1] = rim.rgb[1]; img.data[o + 2] = rim.rgb[2];
            }
          }
        }
      }
    }
    return img;
  };

function eliminateOrphansInPlace(img, { maxPasses = 32 } = {}) {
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
            if (n > bestN || (n === bestN && k < bestCol)) { bestN = n; bestCol = k; }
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

  let img = applyBoundaryPass({ width: targetW, height: targetH, data: out }, isWreck ? 0.30 : 0.40);
  img = eliminateOrphansInPlace(eliminateAllOrphans(img, { maxPasses: 12 }), { maxPasses: 32 });

  let st = spriteStats(img);
  if (st.darkEdgeFrac < 0.40) {
    // Darken all shadow-facing (open E or S) boundary pixels so selective outline stays >= 0.40
    for (let y = 0; y < targetH; y++) {
      for (let x = 0; x < targetW; x++) {
        if (!isOp(img.data, x, y)) continue;
        const lit = !isOp(img.data, x - 1, y) || !isOp(img.data, x, y - 1);
        const shadow = !isOp(img.data, x + 1, y) || !isOp(img.data, x, y + 1);
        if (shadow) {
          const o = (y * targetW + x) * 4;
          img.data[o] = outlineRgb[0]; img.data[o + 1] = outlineRgb[1]; img.data[o + 2] = outlineRgb[2];
        } else if (lit && st.litDelta < 0.16) {
          const o = (y * targetW + x) * 4;
          const rim = pickLitRim(img.data[o], img.data[o + 1], img.data[o + 2], palEntries, 0.48);
          img.data[o] = rim.rgb[0]; img.data[o + 1] = rim.rgb[1]; img.data[o + 2] = rim.rgb[2];
        }
      }
    }
    img = eliminateOrphansInPlace(eliminateAllOrphans(img, { maxPasses: 12 }), { maxPasses: 32 });
    st = spriteStats(img);
  }
  if (!isWreck && st.litDelta < 0.10) {
    img = applyBoundaryPass(img, 0.50);
    img = eliminateOrphansInPlace(eliminateAllOrphans(img, { maxPasses: 12 }), { maxPasses: 32 });
  }
  return img;
}

// ─────────────────────────────────────────────────────────────────────────────
// Sheet Packing, Audit & Offline Deterministic Builder
// ─────────────────────────────────────────────────────────────────────────────

function packSprites(entries, maxSheetW = 512) {
  const order = entries.map((e, i) => ({ e, i })).sort((a, b) => b.e.img.height - a.e.img.height || a.i - b.i);
  const GAP = 1;
  let x = 0, y = 0, rowH = 0, maxX = 0;
  const placedSorted = order.map(({ e }) => {
    if (x + e.img.width > maxSheetW) { x = 0; y += rowH + GAP; rowH = 0; }
    const p = { e, x, y };
    x += e.img.width + GAP;
    maxX = Math.max(maxX, x - GAP);
    rowH = Math.max(rowH, e.img.height);
    return p;
  });
  const W = maxX;
  const H = y + rowH;
  const data = new Uint8Array(W * H * 4);
  for (const { e, x: ox, y: oy } of placedSorted) {
    for (let r = 0; r < e.img.height; r++) {
      data.set(
        e.img.data.subarray(r * e.img.width * 4, (r + 1) * e.img.width * 4),
        ((oy + r) * W + ox) * 4,
      );
    }
  }
  const byId = new Map(placedSorted.map((p) => [p.e.spec.id, p]));
  const png = encodePng({ width: W, height: H, data });
  return { width: W, height: H, png, byId };
}

function ingestFromRaw() {
  mkdirSync(SOURCES_DIR, { recursive: true });
  const rawCache = new Map();
  const loadKeyed = (rawName) => {
    let img = rawCache.get(rawName);
    if (!img) {
      const p = join(RAW_DIR, rawName);
      if (!existsSync(p)) throw new Error(`Missing raw NB3 plate: ${p}`);
      img = keyChromaGreen(decodeImageAny(p));
      rawCache.set(rawName, img);
    }
    return img;
  };

  for (const spec of ALL_SPECS) {
    let plate = loadKeyed(spec.raw);
    if (spec.deriveWreck) {
      plate = synthesizeCharredWreck(plate);
    } else if (spec.mirrorAndLitBank) {
      plate = makeSunlitMirror(plate);
    } else if (spec.rotateDir16 !== undefined) {
      const angle = ((spec.rotateDir16 - 8) * Math.PI) / 8;
      plate = rotateAndRelightHighRes(plate, angle);
    }
    const padPx = spec.w <= 14 ? 0 : 1;
    const img = snapHighResToUnit(plate, spec.w, spec.h, PALETTES[spec.palette], {
      accentHexes: spec.accents ?? [],
      isWreck: Boolean(spec.isWreck),
      padPx,
    });
    writePng(join(SOURCES_DIR, `nb3_${spec.id}.png`), img);
  }
  console.log(`[INGEST] Wrote ${ALL_SPECS.length} committed 1x NB3 sources to ${SOURCES_DIR}`);
}

// L3 is unfiltered, so every lift colour must stay OKLab ΔE >= 12 from the L6 bullet
// bodies (#ff38d4 / #d41ae8) through raw, high_contrast and all three Machado paths
// (tests/render/bulletContrast.test.ts math). #a2adbb collapses to ΔE 6.8 under
// deuteranopia; #d0dce8 (steel) bottoms out at 19.6 and #677284 at 12.9 (protanopia).
const FIGHTER_RIM = '#d0dce8';
const FIGHTER_MID = '#677284';

// Light the committed plates in screen space after banking/rotation. Only
// clean up the gunmetal layer so isolated highlights cannot pull in outline,
// exhaust, glass or other accent colors. Copy RGB back without touching alpha.
export function liftFighterArmor(img, { fullPlate = false, liftObsidian = false, clean = eliminateAllOrphans } = {}) {
  const { width: w, height: h, data } = img;
  const steel = new Uint8Array(data.length);
  const color = (i) => data[i + 3] ? rgbToHex(data[i], data[i + 1], data[i + 2]) : OUTLINE;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const c = color(i);
    if (liftObsidian && c === '#0e0f1c') data.set(hexToRgb('#262844'), i);
    if (liftObsidian && c === '#262844') data.set(hexToRgb('#474b72'), i);
    if (c !== '#414a5a' && c !== FIGHTER_MID) continue;
    const exposed = (d) => x < d || y < d || color(i - 4 * d) === OUTLINE || color(i - 4 * w * d) === OUTLINE;
    let shade = c;
    if (exposed(1)) shade = FIGHTER_RIM;
    else if (fullPlate) shade = c === '#414a5a' ? FIGHTER_MID : FIGHTER_RIM;
    else if (exposed(2) || exposed(3)) shade = FIGHTER_MID;
    steel.set(hexToRgb(shade), i);
    steel[i + 3] = 255;
  }
  const cleaned = clean({ width: w, height: h, data: steel });
  for (let i = 0; i < data.length; i += 4) {
    if (steel[i + 3]) data.set(cleaned.data.subarray(i, i + 3), i);
  }
}

function buildPack({ checkOnly = false, previewPath = null } = {}) {
  const loaded = [];
  for (const spec of ALL_SPECS) {
    const srcPath = join(SOURCES_DIR, `nb3_${spec.id}.png`);
    if (!existsSync(srcPath)) {
      throw new Error(`Missing committed source ${srcPath}. Run with --ingest first.`);
    }
    const img = readPng(srcPath);
    if (img.width !== spec.w || img.height !== spec.h) {
      throw new Error(`${spec.id}: expected ${spec.w}x${spec.h}, got ${img.width}x${img.height}`);
    }
    if (spec.palette === 's7_cinder_dart') {
      // The shaded left bank also needs one step on its obsidian wing.
      liftFighterArmor(img, { fullPlate: true, liftObsidian: spec.extra?.bank === -1 });
    }
    const audit = auditAsset(img);
    const st = spriteStats(img);
    if (audit.opaquePixels === 0) throw new Error(`${spec.id}: empty sprite`);
    if (audit.semiAlphaPixels > 0) throw new Error(`${spec.id}: semiAlpha=${audit.semiAlphaPixels}`);
    if (audit.forbiddenMagenta > 0) throw new Error(`${spec.id}: forbiddenMagenta=${audit.forbiddenMagenta}`);
    if (audit.uniqueColors > 16) throw new Error(`${spec.id}: colors=${audit.uniqueColors} > 16`);
    if (audit.orphans > 0) throw new Error(`${spec.id}: orphans=${audit.orphans}`);
    for (const c of audit.colors) {
      if (!ALLOWED_UNITS.has(c.toLowerCase())) {
        throw new Error(`${spec.id}: off-palette color ${c}`);
      }
    }
    loaded.push({ spec, img, audit, st });
  }

  const packed = packSprites(loaded, 512);
  const imgSha = createHash('sha256').update(packed.png).digest('hex');
  const manifest = {
    version: 1,
    generator: 'tools/artgen/enemies/build_nb3_core_s7_units.mjs v1 (Nano Banana 3)',
    image: 'sheet.png',
    imageSha256: imgSha,
    dirSets: DIR_SETS,
    sprites: loaded.map(({ spec }) => {
      const p = packed.byId.get(spec.id);
      return {
        id: spec.id,
        x: p.x,
        y: p.y,
        w: spec.w,
        h: spec.h,
        anchorX: spec.w >> 1,
        anchorY: spec.h >> 1,
        layer: spec.layer,
        pixelScale: 1,
        silhouette: spec.silhouette,
        tags: spec.tags,
        ...(spec.replaces ? { replaces: spec.replaces } : {}),
        ...(spec.wreckOf ? { wreckOf: spec.wreckOf } : {}),
        ...(spec.extra ?? {}),
      };
    }),
  };
  const manBuf = Buffer.from(`${JSON.stringify(manifest, null, 1)}\n`, 'utf8');
  const manSha = createHash('sha256').update(manBuf).digest('hex');

  const sheetPath = join(PACK_DIR, 'sheet.png');
  const manPath = join(PACK_DIR, 'manifest.json');

  if (checkOnly) {
    checkSpriteSheet('core-s7-units', readFileSync(sheetPath), packed.png, readFileSync(manPath, 'utf8'), manBuf);
    console.log(`[CHECK OK] core-s7-units: ${loaded.length} sprites, ${packed.width}x${packed.height}, rebuilt sheet=${imgSha}, rebuilt manifest=${manSha}`);
    return { loaded, packed, imgSha, manSha };
  }

  mkdirSync(PACK_DIR, { recursive: true });
  writeFileSync(sheetPath, packed.png);
  writeFileSync(manPath, manBuf);

  if (previewPath) {
    const sheetImg = readPng(sheetPath);
    writePng(previewPath, scaleNearest(sheetImg, 4));
  }

  console.log(`[BUILD] core-s7-units: ${loaded.length} sprites, ${packed.width}x${packed.height}`);
  console.log(`  sheetSha256=${imgSha}`);
  console.log(`  manifestSha256=${manSha}`);
  let maxColors = 0, maxOrphans = 0, maxMagenta = 0, maxSemi = 0;
  for (const { spec, audit, st } of loaded) {
    maxColors = Math.max(maxColors, audit.uniqueColors);
    maxOrphans = Math.max(maxOrphans, audit.orphans);
    maxMagenta = Math.max(maxMagenta, audit.forbiddenMagenta);
    maxSemi = Math.max(maxSemi, audit.semiAlphaPixels);
    if (!spec.id.includes('_d') || spec.id.endsWith('_d08')) {
      console.log(
        `  ${spec.id.padEnd(32)} ${String(spec.w).padStart(2)}x${String(spec.h).padEnd(2)} ` +
        `cols=${String(audit.uniqueColors).padStart(2)} orph=${audit.orphans} ` +
        `darkEdge=${st.darkEdgeFrac.toFixed(2)} litDelta=${st.litDelta.toFixed(2)} lum=${st.meanLum.toFixed(1)}`,
      );
    }
  }
  console.log(`  MAX: colors=${maxColors}/16, orphans=${maxOrphans}, magenta=${maxMagenta}, semiAlpha=${maxSemi}`);
  return { loaded, packed, imgSha, manSha };
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--ingest')) ingestFromRaw();
  const checkOnly = args.includes('--check');
  const pvIdx = args.indexOf('--preview');
  const previewPath = pvIdx >= 0 ? resolve(args[pvIdx + 1]) : null;
  buildPack({ checkOnly, previewPath });
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main();
}
