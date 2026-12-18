#!/usr/bin/env node
// Fire Sharker — Core V2 Lane 1C: Sector 9 Iron Bastion Bespoke Unit & Mid-Boss Pack Builder (`core-s9-units`).
//
// Builds 35 bespoke 1x Toaplan arcade sprites for Sector 9 ("Iron Bastion"):
//   - 4 Bespoke S9 Enemies:
//       v8u_s9_rail_mortar_wagon (30x54) + _wreck
//       v8u_s9_mirror_escort     (28x26) + _reflect + _vent + _wreck
//       v8u_s9_bastille_drone    (38x20) + _unlocked + _wreck
//       v8u_s9_rail_hound        (24x30) + _hop + _wreck
//   - Interactive Fortress Props:
//       v8u_s9_searchlight_tower (28x32) + _wreck
//       v8u_s9_conduit_relay     (24x28) + _wreck
//       v8u_s9_aegis_projector_0..3 (32x28, 4-frame spinning dish; _0 replaces v8u_s9_aegis_projector) + _wreck
//       v8u_s9_blast_door_l / _r (64x28) + _wreck
//   - Bespoke Mid-Boss 5-Car Armored Convoy "Ironwake":
//       v8u_s9_ironwake_loco     (40x56) + _wreck
//       v8u_s9_ironwake_armor    (34x44) + _wreck
//       v8u_s9_ironwake_flak     (34x44) + _wreck
//       v8u_s9_ironwake_cannon   (34x48) + _wreck
//       v8u_s9_coupler           (14x14) + _wreck
//
// Pipeline:
//   --from-raw : Reads Nano Banana 3 raw plates from gitignored `agents/graphics-review/nb3-raw/core-s9/`
//                (+ Track L 3D-to-1x NB3-textured meshes), snaps/cleans/palette-locks to committed 1x PNGs
//                under `assets/sprites/core-s9-units/sources/nb3_<id>.png`, packs `sheet.png` + `manifest.json`.
//   (default)  : 100% OFFLINE deterministic rebuild from committed `sources/nb3_<id>.png` -> `sheet.png` + `manifest.json`.
//   --check    : Verifies sheet pixels and manifest against committed sources and checks all art-bible gates.
//
// Usage:
//   node tools/artgen/enemies/build_nb3_core_s9_units.mjs --from-raw
//   node tools/artgen/enemies/build_nb3_core_s9_units.mjs
//   node tools/artgen/enemies/build_nb3_core_s9_units.mjs --check

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSpriteSheet, encodePng, readPng, scaleNearest } from '../../gfx/png.mjs';
import { buildPaletteEntries, hexToRgb, loadPaletteFile, rgbToHex, rgbToOklab } from '../clean.mjs';
import {
  auditAsset,
  cropRect,
  cropToAlpha,
  decodeImageAny,
  eliminateAllOrphans,
  floodKeyBackground,
  NB3_RAW_ROOT,
  REPO_ROOT,
} from '../nb3.mjs';
import { box, ngon, prism, rect } from '../../spritegen/mesh.ts';
import { render } from '../../spritegen/render.ts';
import { liftFighterArmor } from './build_nb3_core_s7_units.mjs';

const PACK_ID = 'core-s9-units';
const PACK_DIR = join(REPO_ROOT, 'assets/sprites', PACK_ID);
const SOURCES_DIR = join(PACK_DIR, 'sources');
const RAW_ROOT = join(NB3_RAW_ROOT, 'core-s9');
const RAW_UNITS = join(RAW_ROOT, 'units');
const RAW_BOSS = join(RAW_ROOT, 'boss');
const RAW_BIOMES = join(RAW_ROOT, 'biomes');
const QA_DIR = join(RAW_ROOT, 'qa');

const UNITS = loadPaletteFile(join(REPO_ROOT, 'assets/palettes/units.json'));
const OUTLINE = UNITS.shared.outline.toLowerCase(); // #0b0d1a
const ALLOWED_UNITS = new Set([OUTLINE]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) for (const c of v) ALLOWED_UNITS.add(c.toLowerCase());
}

// ─────────────────────────────────────────────────────────────────────────────
// Curated <= 16-Color Material Palettes (100% verified subsets of units.json)
// ─────────────────────────────────────────────────────────────────────────────

const PALETTES = {
  rail_gunmetal_brass: [
    '#0b0d1a',
    '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', '#dfe6ee', // crane_gunmetal + plate
    '#2b2012', '#5c431e', '#946d2e', '#c99c46', '#f2d482',            // brass_bronze
    '#b8860b', '#f0c020',                                             // marking_yellow hazard
    '#57231a', '#8a3a22',                                             // weathered rust
  ],
  mirror_escort: [
    '#0b0d1a',
    '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb',            // crane_gunmetal
    '#62758e', '#a4b8ce', '#eaf2fa',                                  // chrome/mirror steel
    '#0e2a4a', '#1f5a8a', '#58a8d8', '#d8f4ff',                       // ice-cyan glass/mirror
    '#73200c', '#e0821c', '#fff0a8',                                  // amber radiator vents
  ],
  bastille_drone: [
    '#0b0d1a',
    '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', '#dfe6ee', // heavy gunmetal slabs
    '#57231a', '#8a3a22',                                             // weathered iron streaks
    '#b8860b', '#f0c020', '#fff0a0',                                  // yellow wing-clamps
    '#73200c', '#b84410', '#e0821c', '#fff0a8',                       // amber center slit/core
  ],
  rail_hound: [
    '#0b0d1a',
    '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', '#dfe6ee', // slate gunmetal
    '#22262e', '#3c424e',                                             // dark_metal wheels
    '#73200c', '#b84410', '#e0821c', '#fff0a8',                       // amber visor & hop flare
    '#0c6890', '#22b4e0', '#b8f6ff',                                  // cyan thruster core
  ],
  searchlight: [
    '#0b0d1a',
    '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb',            // gunmetal drum/base
    '#5c431e', '#946d2e', '#c99c46', '#f2d482',                       // brass trunnions
    '#57231a', '#8a3a22',                                             // copper generator box
    '#0e2a4a', '#1f5a8a', '#58a8d8', '#d8f4ff',                       // Fresnel emitter lens
  ],
  conduit_relay: [
    '#0b0d1a',
    '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb',            // gunmetal body
    '#57231a', '#8a3a22', '#b8602c', '#e09048',                       // copper insulator fins
    '#b8860b', '#f0c020',                                             // hazard collars
    '#0c6890', '#22b4e0', '#b8f6ff', '#fff0a8',                       // cyan-amber plasma core
  ],
  aegis_projector: [
    '#0b0d1a',
    '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb',            // gunmetal housing
    '#5c431e', '#946d2e', '#c99c46', '#f2d482',                       // brass corner lugs
    '#8a3a22', '#b8602c', '#e09048',                                  // copper 3-vane rotor
    '#0c6890', '#22b4e0', '#b8f6ff',                                  // cyan emitter bulb
  ],
  blast_door: [
    '#0b0d1a',
    '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', '#dfe6ee', // gunmetal vault slab
    '#22262e', '#3c424e',                                             // recessed dark framing
    '#57231a', '#8a3a22',                                             // iron rust streaks
    '#b8860b', '#f0c020', '#fff0a0',                                  // hazard chevron lip
  ],
  ironwake_heavy: [
    '#0b0d1a',
    '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', '#dfe6ee', // gunmetal armor
    '#5c431e', '#946d2e', '#c99c46', '#f2d482',                       // brass exhaust/trim
    '#b8860b', '#f0c020',                                             // plow hazard stripes
    '#0c6890', '#22b4e0', '#b8f6ff',                                  // cyan bridge/coils
  ],
  wreck_s9: [
    '#0b0d1a',
    '#0e1016', '#11151e', '#22262e', '#252c39', '#3c424e', '#414a5a', '#5a6270', '#677284', '#a2adbb',
    '#2a1210', '#57231a', '#8a3a22', '#5c431e', '#73200c', '#b84410',
  ],
};

for (const [k, list] of Object.entries(PALETTES)) {
  const uniq = new Set(list.map((c) => c.toLowerCase()));
  if (uniq.size > 16) throw new Error(`Palette ${k} has ${uniq.size} > 16 colors`);
  for (const c of uniq) {
    if (!ALLOWED_UNITS.has(c)) throw new Error(`Palette ${k} contains invalid color ${c}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Full 35-Sprite Inventory Spec
// ─────────────────────────────────────────────────────────────────────────────

export const UNIT_SPECS = [
  // 4 Bespoke S9 Enemies
  { id: 'v8u_s9_rail_mortar_wagon', w: 30, h: 54, layer: 'L2_GroundUnits', tags: ['enemy', 's9', 'ground', 'rail'], palette: 'rail_gunmetal_brass' },
  { id: 'v8u_s9_rail_mortar_wagon_wreck', w: 30, h: 54, layer: 'L2_GroundUnits', tags: ['enemy', 's9', 'ground', 'wreck'], isWreck: true, liveId: 'v8u_s9_rail_mortar_wagon', wreckOf: 'enemy_rail_mortar_wagon', palette: 'wreck_s9' },

  { id: 'v8u_s9_mirror_escort', w: 28, h: 26, layer: 'L3_AirUnits', tags: ['enemy', 's9', 'air', 'mirror'], palette: 'mirror_escort' },
  { id: 'v8u_s9_mirror_escort_reflect', w: 28, h: 26, layer: 'L3_AirUnits', tags: ['enemy', 's9', 'air', 'mirror', 'stance'], palette: 'mirror_escort' },
  { id: 'v8u_s9_mirror_escort_vent', w: 28, h: 26, layer: 'L3_AirUnits', tags: ['enemy', 's9', 'air', 'mirror', 'stance'], palette: 'mirror_escort' },
  { id: 'v8u_s9_mirror_escort_wreck', w: 28, h: 26, layer: 'L3_AirUnits', tags: ['enemy', 's9', 'air', 'wreck'], isWreck: true, liveId: 'v8u_s9_mirror_escort', wreckOf: 'enemy_mirror_escort', palette: 'wreck_s9' },

  { id: 'v8u_s9_bastille_drone', w: 38, h: 20, layer: 'L3_AirUnits', tags: ['enemy', 's9', 'air', 'shield'], palette: 'bastille_drone' },
  { id: 'v8u_s9_bastille_drone_unlocked', w: 38, h: 20, layer: 'L3_AirUnits', tags: ['enemy', 's9', 'air', 'shield', 'stance'], palette: 'bastille_drone' },
  { id: 'v8u_s9_bastille_drone_wreck', w: 38, h: 20, layer: 'L3_AirUnits', tags: ['enemy', 's9', 'air', 'wreck'], isWreck: true, liveId: 'v8u_s9_bastille_drone', wreckOf: 'enemy_bastille_drone', palette: 'wreck_s9' },

  { id: 'v8u_s9_rail_hound', w: 24, h: 30, layer: 'L2_GroundUnits', tags: ['enemy', 's9', 'ground', 'rail'], palette: 'rail_hound' },
  { id: 'v8u_s9_rail_hound_hop', w: 24, h: 30, layer: 'L2_GroundUnits', tags: ['enemy', 's9', 'ground', 'rail', 'stance'], palette: 'rail_hound' },
  { id: 'v8u_s9_rail_hound_wreck', w: 24, h: 30, layer: 'L2_GroundUnits', tags: ['enemy', 's9', 'ground', 'wreck'], isWreck: true, liveId: 'v8u_s9_rail_hound', wreckOf: 'enemy_rail_hound', palette: 'wreck_s9' },

  // Interactive Fortress Props
  { id: 'v8u_s9_searchlight_tower', w: 28, h: 32, layer: 'L2_GroundUnits', tags: ['prop', 's9', 'ground', 'searchlight'], palette: 'searchlight' },
  { id: 'v8u_s9_searchlight_tower_wreck', w: 28, h: 32, layer: 'L2_GroundUnits', tags: ['prop', 's9', 'ground', 'wreck'], isWreck: true, liveId: 'v8u_s9_searchlight_tower', wreckOf: 'enemy_searchlight_tower', palette: 'wreck_s9' },

  { id: 'v8u_s9_conduit_relay', w: 24, h: 28, layer: 'L2_GroundUnits', tags: ['prop', 's9', 'ground', 'relay'], palette: 'conduit_relay' },
  { id: 'v8u_s9_conduit_relay_wreck', w: 24, h: 28, layer: 'L2_GroundUnits', tags: ['prop', 's9', 'ground', 'wreck'], isWreck: true, liveId: 'v8u_s9_conduit_relay', wreckOf: 'enemy_conduit_relay', palette: 'wreck_s9' },

  { id: 'v8u_s9_aegis_projector_0', w: 32, h: 28, layer: 'L2_GroundUnits', tags: ['prop', 's9', 'ground', 'projector'], replaces: 'v8u_s9_aegis_projector', palette: 'aegis_projector' },
  { id: 'v8u_s9_aegis_projector_1', w: 32, h: 28, layer: 'L2_GroundUnits', tags: ['prop', 's9', 'ground', 'projector'], palette: 'aegis_projector' },
  { id: 'v8u_s9_aegis_projector_2', w: 32, h: 28, layer: 'L2_GroundUnits', tags: ['prop', 's9', 'ground', 'projector'], palette: 'aegis_projector' },
  { id: 'v8u_s9_aegis_projector_3', w: 32, h: 28, layer: 'L2_GroundUnits', tags: ['prop', 's9', 'ground', 'projector'], palette: 'aegis_projector' },
  { id: 'v8u_s9_aegis_projector_wreck', w: 32, h: 28, layer: 'L2_GroundUnits', tags: ['prop', 's9', 'ground', 'wreck'], isWreck: true, liveId: 'v8u_s9_aegis_projector_0', wreckOf: 'enemy_bastion_aegis_projector', palette: 'wreck_s9' },

  { id: 'v8u_s9_blast_door_l', w: 64, h: 28, layer: 'L2_GroundUnits', tags: ['prop', 's9', 'ground', 'blast_door'], palette: 'blast_door' },
  { id: 'v8u_s9_blast_door_r', w: 64, h: 28, layer: 'L2_GroundUnits', tags: ['prop', 's9', 'ground', 'blast_door'], palette: 'blast_door' },
  { id: 'v8u_s9_blast_door_l_wreck', w: 64, h: 28, layer: 'L2_GroundUnits', tags: ['prop', 's9', 'ground', 'wreck'], isWreck: true, liveId: 'v8u_s9_blast_door_l', wreckOf: 'enemy_blast_door_l', palette: 'wreck_s9' },
  { id: 'v8u_s9_blast_door_r_wreck', w: 64, h: 28, layer: 'L2_GroundUnits', tags: ['prop', 's9', 'ground', 'wreck'], isWreck: true, liveId: 'v8u_s9_blast_door_r', wreckOf: 'enemy_blast_door_r', palette: 'wreck_s9' },

  // Bespoke Mid-Boss 5-Car Armored Convoy "Ironwake"
  { id: 'v8u_s9_ironwake_loco', w: 40, h: 56, layer: 'L2_GroundUnits', tags: ['miniboss', 's9', 'ground', 'ironwake'], palette: 'ironwake_heavy' },
  { id: 'v8u_s9_ironwake_loco_wreck', w: 40, h: 56, layer: 'L2_GroundUnits', tags: ['miniboss', 's9', 'ground', 'wreck'], isWreck: true, liveId: 'v8u_s9_ironwake_loco', wreckOf: 'enemy_ironwake_loco', palette: 'wreck_s9' },

  { id: 'v8u_s9_ironwake_armor', w: 34, h: 44, layer: 'L2_GroundUnits', tags: ['miniboss', 's9', 'ground', 'ironwake'], palette: 'rail_gunmetal_brass' },
  { id: 'v8u_s9_ironwake_armor_wreck', w: 34, h: 44, layer: 'L2_GroundUnits', tags: ['miniboss', 's9', 'ground', 'wreck'], isWreck: true, liveId: 'v8u_s9_ironwake_armor', wreckOf: 'enemy_ironwake_armor', palette: 'wreck_s9' },

  { id: 'v8u_s9_ironwake_flak', w: 34, h: 44, layer: 'L2_GroundUnits', tags: ['miniboss', 's9', 'ground', 'ironwake'], palette: 'rail_gunmetal_brass' },
  { id: 'v8u_s9_ironwake_flak_wreck', w: 34, h: 44, layer: 'L2_GroundUnits', tags: ['miniboss', 's9', 'ground', 'wreck'], isWreck: true, liveId: 'v8u_s9_ironwake_flak', wreckOf: 'enemy_ironwake_flak', palette: 'wreck_s9' },

  { id: 'v8u_s9_ironwake_cannon', w: 34, h: 48, layer: 'L2_GroundUnits', tags: ['miniboss', 's9', 'ground', 'ironwake'], palette: 'ironwake_heavy' },
  { id: 'v8u_s9_ironwake_cannon_wreck', w: 34, h: 48, layer: 'L2_GroundUnits', tags: ['miniboss', 's9', 'ground', 'wreck'], isWreck: true, liveId: 'v8u_s9_ironwake_cannon', wreckOf: 'enemy_ironwake_cannon', palette: 'wreck_s9' },

  { id: 'v8u_s9_coupler', w: 14, h: 14, layer: 'L2_GroundUnits', tags: ['miniboss', 's9', 'ground', 'ironwake'], palette: 'rail_gunmetal_brass' },
  { id: 'v8u_s9_coupler_wreck', w: 14, h: 14, layer: 'L2_GroundUnits', tags: ['miniboss', 's9', 'ground', 'wreck'], isWreck: true, liveId: 'v8u_s9_coupler', wreckOf: 'enemy_ironwake_coupler', palette: 'wreck_s9' },
];

// ─────────────────────────────────────────────────────────────────────────────
// Deterministic Pixel Utilities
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

function hash2d(x, y, seed = 17) {
  let h = Math.imul(x ^ 0x9e3779b1, 0x85ebca6b) ^ Math.imul(y ^ (seed * 0x27d4eb2d), 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

function spriteStats(img) {
  const { width: w, height: h, data } = img;
  const px = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return [0, 0, 0, 0];
    const o = (y * w + x) * 4;
    return [data[o], data[o + 1], data[o + 2], data[o + 3]];
  };
  let edge = 0, darkEdge = 0, litN = 0, litV = 0, shN = 0, shV = 0, lumSum = 0, opaqueN = 0, orphans8 = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = px(x, y);
      if (a === 0) continue;
      opaqueN++;
      lumSum += 0.299 * r + 0.587 * g + 0.114 * b;
      let same8 = false;
      for (let dy = -1; dy <= 1 && !same8; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const q = px(x + dx, y + dy);
        if (q[3] && q[0] === r && q[1] === g && q[2] === b) { same8 = true; break; }
      }
      if (!same8) orphans8++;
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
    opaque: opaqueN,
    orphans8,
    darkEdgeFrac: edge ? darkEdge / edge : 0,
    litDelta: (litN ? litV / litN : 0) - (shN ? shV / shN : 0),
    meanLum: opaqueN ? lumSum / opaqueN : 0,
  };
}

function nearestPalEntry(r, g, b, entries, lW = 1.12, cW = 1.42) {
  const lab = rgbToOklab(r, g, b);
  let best = entries[0], bestD = Infinity;
  for (const e of entries) {
    const dL = (lab[0] - e.lab[0]) * lW;
    const dA = (lab[1] - e.lab[1]) * cW;
    const dB = (lab[2] - e.lab[2]) * cW;
    const d = dL * dL + dA * dA + dB * dB;
    if (d < bestD) { bestD = d; best = e; }
  }
  return best;
}

function pickLitRim(r, g, b, entries, minV = 0.40) {
  const lab = rgbToOklab(r, g, b);
  let best = null, bestD = Infinity;
  for (const e of entries) {
    if (e.hex === OUTLINE) continue;
    const [, , v] = hsv(...e.rgb);
    if (v < minV) continue;
    const dL = (e.lab[0] - Math.max(lab[0], 0.56)) * 0.85;
    const dA = (e.lab[1] - lab[1]) * 1.6;
    const dB = (e.lab[2] - lab[2]) * 1.6;
    const d = dL * dL + dA * dA + dB * dB;
    if (d < bestD) { bestD = d; best = e; }
  }
  return best ?? entries.find((e) => e.hex !== OUTLINE) ?? entries[0];
}

/** Sequential in-place 4-connected orphan elimination (never oscillates on adjacent pairs!). */
function eliminateOrphansSequential(img, { maxPasses = 24, protectedMask = null } = {}) {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const keyAt = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return -1;
    const o = (y * w + x) * 4;
    if (data[o + 3] < 128) return -1;
    return (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
  };
  for (let pass = 0; pass < maxPasses; pass++) {
    let changed = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (protectedMask && protectedMask[idx]) continue;
      const c = keyAt(x, y);
      if (c < 0) continue;
      let same = 0;
      const counts = new Map();
      for (const [dx, dy] of DIRS4) {
        const nc = keyAt(x + dx, y + dy);
        if (nc < 0) continue;
        if (nc === c) same++;
        counts.set(nc, (counts.get(nc) ?? 0) + 1);
      }
      if (same === 0 && counts.size > 0) {
        let bestCol = c, bestN = -1;
        for (const [k, n] of counts) {
          if (n > bestN || (n === bestN && k < bestCol)) { bestN = n; bestCol = k; }
        }
        const o = idx * 4;
        data[o] = (bestCol >> 16) & 255;
        data[o + 1] = (bestCol >> 8) & 255;
        data[o + 2] = bestCol & 255;
        data[o + 3] = 255;
        changed++;
      }
    }
    if (changed === 0) break;
  }
  return { width: w, height: h, data };
}

/** Apply selective NW-lit / SE-outline discipline + 0-orphan elimination + binary alpha. */
function finalizeSprite(img, palHexes, { isWreck = false, minLitDelta = 0.09, protectedMask = null } = {}) {
  const { width: w, height: h } = img;
  const entries = buildPaletteEntries(palHexes);
  const outRgb = hexToRgb(OUTLINE);
  const data = img.data.slice();

  // Snap every opaque pixel strictly onto palHexes & force binary alpha
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (data[o + 3] < 128) {
      data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
      continue;
    }
    const e = nearestPalEntry(data[o], data[o + 1], data[o + 2], entries);
    data[o] = e.rgb[0]; data[o + 1] = e.rgb[1]; data[o + 2] = e.rgb[2]; data[o + 3] = 255;
  }

  const isOp = (x, y) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] === 255;

  // Remove any isolated 1px alpha islands before outlining
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!isOp(x, y)) continue;
    if (!isOp(x - 1, y) && !isOp(x + 1, y) && !isOp(x, y - 1) && !isOp(x, y + 1)) {
      const o = (y * w + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
    }
  }

  // Selective directional outline: SE shadow edges -> #0b0d1a, NW lit edges -> bright material highlight
  const applyOutline = (minRimV) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (!isOp(x, y)) continue;
      if (protectedMask && protectedMask[idx]) continue;
      const lit = !isOp(x - 1, y) || !isOp(x, y - 1);
      const shadow = !isOp(x + 1, y) || !isOp(x, y + 1);
      if (!lit && !shadow) continue;
      const o = idx * 4;
      if (shadow && !lit) {
        data[o] = outRgb[0]; data[o + 1] = outRgb[1]; data[o + 2] = outRgb[2];
      } else if (lit && !shadow) {
        const [, , v] = hsv(data[o], data[o + 1], data[o + 2]);
        if (rgbToHex(data[o], data[o + 1], data[o + 2]) === OUTLINE || v < minRimV) {
          const rim = pickLitRim(data[o], data[o + 1], data[o + 2], entries, minRimV);
          data[o] = rim.rgb[0]; data[o + 1] = rim.rgb[1]; data[o + 2] = rim.rgb[2];
        }
      }
    }
  };

  const scrub = (buf) => {
    let r = eliminateAllOrphans({ width: w, height: h, data: buf }, { maxPasses: 12, protectedMask });
    r = eliminateOrphansSequential(r, { maxPasses: 24, protectedMask });
    if (auditAsset(r).orphans > 0) {
      r = eliminateAllOrphans(r, { maxPasses: 12 });
      r = eliminateOrphansSequential(r, { maxPasses: 24 });
    }
    return r;
  };

  applyOutline(isWreck ? 0.30 : 0.42);
  let res = scrub(data);

  let st = spriteStats(res);
  if (!isWreck && (st.litDelta < minLitDelta || st.darkEdgeFrac < 0.36)) {
    data.set(res.data);
    applyOutline(0.50);
    res = scrub(data);
  }
  return res;
}

/** Key white background, tight crop, aspect-fit into targetW x targetH with palette-vote chroma-salient snap. */
function snapNb3Plate(rawImg, targetW, targetH, palHexes, {
  bgTol = 34,
  padPx = 0,
  accentHexes = [],
  mirrorX = false,
  alphaCoverage = 0.34,
  preserveAspect = true,
} = {}) {
  const keyed = floodKeyBackground(rawImg, { tol: bgTol, seedRgb: [255, 255, 255] });
  const cropped = cropToAlpha(keyed, { alphaThreshold: 128, pad: 0 });
  const sw = cropped.width, sh = cropped.height;
  const sdata = cropped.data;

  const entries = buildPaletteEntries(palHexes);
  const outIdx = entries.findIndex((e) => e.hex === OUTLINE);
  const accentSet = new Set(accentHexes.map((c) => c.toLowerCase()));

  const availW = targetW - padPx * 2;
  const availH = targetH - padPx * 2;
  let dstW = availW, dstH = availH;
  if (preserveAspect) {
    const scale = Math.min(availW / sw, availH / sh);
    dstW = Math.max(4, Math.min(availW, Math.round(sw * scale)));
    dstH = Math.max(4, Math.min(availH, Math.round(sh * scale)));
  }
  const ox = Math.floor((targetW - dstW) / 2);
  const oy = Math.floor((targetH - dstH) / 2);

  const cache = new Map();
  const lookupIdx = (r, g, b) => {
    const k = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let idx = cache.get(k);
    if (idx === undefined) {
      const lab = rgbToOklab(r, g, b);
      let best = 0, bestD = Infinity;
      for (let i = 0; i < entries.length; i++) {
        const p = entries[i].lab;
        const d = (lab[0] - p[0]) ** 2 * 1.15 + (lab[1] - p[1]) ** 2 * 1.55 + (lab[2] - p[2]) ** 2 * 1.55;
        if (d < bestD) { bestD = d; best = i; }
      }
      cache.set(k, best);
      idx = best;
    }
    return idx;
  };

  const out = new Uint8Array(targetW * targetH * 4);
  const votes = new Float64Array(entries.length);

  for (let ty = 0; ty < dstH; ty++) {
    const y0 = Math.floor((ty * sh) / dstH);
    const y1 = Math.max(y0 + 1, Math.floor(((ty + 1) * sh) / dstH));
    const stepY = Math.max(1, Math.floor((y1 - y0) / 6));
    for (let tx = 0; tx < dstW; tx++) {
      const srcTx = mirrorX ? (dstW - 1 - tx) : tx;
      const x0 = Math.floor((srcTx * sw) / dstW);
      const x1 = Math.max(x0 + 1, Math.floor(((srcTx + 1) * sw) / dstW));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 6));

      votes.fill(0);
      let op = 0, tot = 0;
      for (let sy = y0; sy < y1; sy += stepY) {
        for (let sx = x0; sx < x1; sx += stepX) {
          tot++;
          const o = (sy * sw + sx) * 4;
          if (sdata[o + 3] < 128) continue;
          const r = sdata[o], g = sdata[o + 1], b = sdata[o + 2];
          // Discard white background anti-alias fringe
          if (r > 236 && g > 236 && b > 236) continue;
          op++;
          const pi = lookupIdx(r, g, b);
          const hx = entries[pi].hex;
          const wv = pi === outIdx ? 0.58 : accentSet.has(hx) ? 1.45 : 1.0;
          votes[pi] += wv;
        }
      }
      if (op === 0 || op / Math.max(1, tot) < alphaCoverage) continue;
      let bestI = 0, bestV = -1;
      for (let k = 0; k < entries.length; k++) {
        if (votes[k] > bestV) { bestV = votes[k]; bestI = k; }
      }
      const di = ((oy + ty) * targetW + (ox + tx)) * 4;
      out[di] = entries[bestI].rgb[0];
      out[di + 1] = entries[bestI].rgb[1];
      out[di + 2] = entries[bestI].rgb[2];
      out[di + 3] = 255;
    }
  }
  return finalizeSprite({ width: targetW, height: targetH, data: out }, palHexes);
}

/** Deterministically transform a live unit into a charred, cratered, darker battle wreck. */
function makeWreckFromLive(liveImg, seed = 11, { craterScale = 0.28, nibbleEdges = true } = {}) {
  const { width: w, height: h, data } = liveImg;
  const out = data.slice();
  const wreckEntries = buildPaletteEntries(PALETTES.wreck_s9);

  // Measure opaque centroid & radius
  let sx = 0, sy = 0, n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (data[(y * w + x) * 4 + 3] === 255) { sx += x; sy += y; n++; }
  }
  const cx = n ? sx / n : w / 2;
  const cy = n ? sy / n : h / 2;
  const crR = Math.max(2.5, Math.min(w, h) * craterScale);

  const crater1 = [cx + (hash2d(seed, 1) - 0.5) * w * 0.22, cy + (hash2d(seed, 2) - 0.5) * h * 0.22, crR];
  const crater2 = [cx - (hash2d(seed, 3) - 0.5) * w * 0.28, cy + (hash2d(seed, 4) - 0.5) * h * 0.30, crR * 0.72];

  const darkCore = hexToRgb('#0e1016');
  const sootMid = hexToRgb('#22262e');
  const scorchRust = hexToRgb('#57231a');
  const emberDim = hexToRgb('#73200c');
  const tornLip = hexToRgb('#5a6270');

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (out[o + 3] < 128) continue;

      // Slight battle-damage edge nibble on 1-2 outer corners
      if (nibbleEdges) {
        const edgeN = hash2d(x >> 1, y >> 1, seed + 91);
        const onOuter = (x <= 1 || y <= 1 || x >= w - 2 || y >= h - 2);
        if (onOuter && edgeN > 0.86) {
          out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0;
          continue;
        }
      }

      const d1 = Math.hypot(x - crater1[0], y - crater1[1]) + (hash2d(x, y, seed + 5) - 0.5) * 1.4;
      const d2 = Math.hypot(x - crater2[0], y - crater2[1]) + (hash2d(x, y, seed + 9) - 0.5) * 1.4;
      if (d1 < crater1[2] * 0.55 || d2 < crater2[2] * 0.55) {
        const col = (d1 < crater1[2] * 0.28 && hash2d(x, y, seed + 19) > 0.55) ? emberDim : darkCore;
        out[o] = col[0]; out[o + 1] = col[1]; out[o + 2] = col[2];
        continue;
      }
      if (d1 < crater1[2] * 0.9 || d2 < crater2[2] * 0.9) {
        const facingNW = (x - crater1[0]) + (y - crater1[1]) < 0;
        const col = facingNW ? sootMid : (hash2d(x, y, seed + 23) > 0.45 ? tornLip : scorchRust);
        out[o] = col[0]; out[o + 1] = col[1]; out[o + 2] = col[2];
        continue;
      }

      // Darken & char all surviving intact armor surfaces (suppressing bright emissive cyan/yellow)
      const r = out[o], g = out[o + 1], b = out[o + 2];
      const [hue, sat, v] = hsv(r, g, b);
      let dr, dg, db;
      if ((hue > 165 && hue < 225 && sat > 0.35) || (hue > 35 && hue < 65 && sat > 0.5 && v > 0.65)) {
        // Extinguish glowing cyan glass / bright yellow strips into charred dark steel/rust
        dr = Math.round(r * 0.28 + 14);
        dg = Math.round(g * 0.24 + 12);
        db = Math.round(b * 0.22 + 16);
      } else {
        const charFactor = 0.52 + 0.14 * hash2d(x >> 1, y >> 1, seed + 33);
        dr = Math.round(r * charFactor + (hash2d(x, y, seed + 41) > 0.72 ? 12 : 0));
        dg = Math.round(g * charFactor * 0.94);
        db = Math.round(b * charFactor * 0.90);
      }
      const mapped = nearestPalEntry(dr, dg, db, wreckEntries, 1.25, 1.0);
      out[o] = mapped.rgb[0]; out[o + 1] = mapped.rgb[1]; out[o + 2] = mapped.rgb[2];
    }
  }
  return finalizeSprite({ width: w, height: h, data: out }, PALETTES.wreck_s9, { isWreck: true });
}

/** Rotate the circular interior of aegis_projector cleanly while locking outer octagonal base 100% identical! */
function makeAegisProjectorFrame(rawImg, angleRad, baseLockedImg) {
  const keyed = floodKeyBackground(rawImg, { tol: 34, seedRgb: [255, 255, 255] });
  const cropped = cropToAlpha(keyed, { alphaThreshold: 128, pad: 0 });
  const sw = cropped.width, sh = cropped.height;
  const rotData = new Uint8Array(sw * sh * 4);
  const cx = sw / 2, cy = sh / 2;
  const innerR = Math.min(sw, sh) * 0.36;
  const ca = Math.cos(-angleRad), sa = Math.sin(-angleRad);

  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const dx = x - cx, dy = y - cy;
      let sx = x, sy = y;
      if (Math.hypot(dx, dy) <= innerR) {
        sx = Math.round(cx + dx * ca - dy * sa);
        sy = Math.round(cy + dx * sa + dy * ca);
      }
      if (sx < 0 || sy < 0 || sx >= sw || sy >= sh) continue;
      const so = (sy * sw + sx) * 4;
      const doff = (y * sw + x) * 4;
      rotData[doff] = cropped.data[so];
      rotData[doff + 1] = cropped.data[so + 1];
      rotData[doff + 2] = cropped.data[so + 2];
      rotData[doff + 3] = cropped.data[so + 3];
    }
  }

  const snapped = snapNb3Plate({ width: sw, height: sh, data: rotData }, 32, 28, PALETTES.aegis_projector, {
    bgTol: 24,
    accentHexes: ['#e09048', '#b8602c', '#22b4e0', '#b8f6ff', '#f2d482'],
    preserveAspect: false,
  });

  if (!baseLockedImg) return snapped;
  // Lock outer octagonal housing 100% identically to frame 0 so zero base pixel flickers during spin!
  const out = snapped.data.slice();
  const locked = new Uint8Array(32 * 28);
  for (let y = 0; y < 28; y++) {
    for (let x = 0; x < 32; x++) {
      const d = Math.hypot((x - 15.5) / 10.5, (y - 13.5) / 9.2);
      if (d > 0.88) {
        const i = y * 32 + x;
        const o = i * 4;
        out[o] = baseLockedImg.data[o];
        out[o + 1] = baseLockedImg.data[o + 1];
        out[o + 2] = baseLockedImg.data[o + 2];
        out[o + 3] = baseLockedImg.data[o + 3];
        locked[i] = 1;
      }
    }
  }
  return finalizeSprite({ width: 32, height: 28, data: out }, PALETTES.aegis_projector, { protectedMask: locked });
}

/** Synthesize Mirror Escort `_reflect` (bright chrome mirror sheen) and `_vent` (glowing amber heat-vent open). */
function makeMirrorEscortVariants(liveImg) {
  const { width: w, height: h, data } = liveImg;

  // _reflect: super-bright chrome-ice mirror sheen across outer swept wings (x < 9 or x > 18)
  const refl = data.slice();
  const chromeHi = hexToRgb('#eaf2fa');
  const chromeIce = hexToRgb('#d8f4ff');
  const chromeMid = hexToRgb('#58a8d8');
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (refl[o + 3] < 128) continue;
      const inWing = (x <= 9 || x >= w - 10) && y >= 5 && y <= 20;
      if (!inWing) continue;
      const [r, g, b] = [refl[o], refl[o + 1], refl[o + 2]];
      const hx = rgbToHex(r, g, b);
      if (hx === OUTLINE) continue;
      const [, , v] = hsv(r, g, b);
      const col = ((x + y) % 5 <= 1 || v > 0.62) ? chromeHi : (v > 0.36 ? chromeIce : chromeMid);
      refl[o] = col[0]; refl[o + 1] = col[1]; refl[o + 2] = col[2];
    }
  }
  const reflectImg = finalizeSprite({ width: w, height: h, data: refl }, PALETTES.mirror_escort);

  // _vent: dim mirror wings into retracted dark slate while blasting hot amber vents across dorsal fuselage!
  const vent = data.slice();
  const darkWing = hexToRgb('#252c39');
  const midWing = hexToRgb('#414a5a');
  const hotCore = hexToRgb('#fff0a8');
  const hotMid = hexToRgb('#e0821c');
  const hotLo = hexToRgb('#73200c');
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (vent[o + 3] < 128) continue;
      const hx = rgbToHex(vent[o], vent[o + 1], vent[o + 2]);
      if (hx === OUTLINE) continue;
      if ((x <= 9 || x >= w - 10) && y >= 6) {
        const [, , v] = hsv(vent[o], vent[o + 1], vent[o + 2]);
        if (v > 0.55) {
          const c = v > 0.78 ? midWing : darkWing;
          vent[o] = c[0]; vent[o + 1] = c[1]; vent[o + 2] = c[2];
        }
      }
      // Blazing dorsal radiator vents & exposed reactor slit
      if (x >= 10 && x <= 17 && y >= 4 && y <= 14) {
        const d = Math.hypot((x - 13.5) / 3.2, (y - 9) / 4.2);
        if (d < 0.55) { vent[o] = hotCore[0]; vent[o + 1] = hotCore[1]; vent[o + 2] = hotCore[2]; }
        else if (d < 0.95) { vent[o] = hotMid[0]; vent[o + 1] = hotMid[1]; vent[o + 2] = hotMid[2]; }
        else if (d < 1.25) { vent[o] = hotLo[0]; vent[o + 1] = hotLo[1]; vent[o + 2] = hotLo[2]; }
      }
    }
  }
  const ventImg = finalizeSprite({ width: w, height: h, data: vent }, PALETTES.mirror_escort);
  return { reflectImg, ventImg };
}

/** Synthesize Bastille Drone `_unlocked`: part frontal armor slabs 2px laterally revealing glowing amber core! */
function makeBastilleUnlocked(liveImg) {
  const { width: w, height: h, data } = liveImg;
  const out = new Uint8Array(w * h * 4);
  const cx = w >> 1; // 19
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const shift = y >= 9 ? (x < cx ? -2 : 2) : (x < cx ? -1 : 1);
      const sx = x - shift;
      if (sx < 0 || sx >= w) continue;
      const so = (y * w + sx) * 4;
      if (data[so + 3] < 128) continue;
      const doff = (y * w + x) * 4;
      out[doff] = data[so]; out[doff + 1] = data[so + 1]; out[doff + 2] = data[so + 2]; out[doff + 3] = 255;
    }
  }
  // Fill central unlocked gap with dark mechanical recess & bright glowing amber reactor core
  const cDark = hexToRgb('#11151e');
  const cLo = hexToRgb('#b84410');
  const cMid = hexToRgb('#e0821c');
  const cHi = hexToRgb('#fff0a8');
  for (let y = 4; y <= h - 3; y++) {
    for (let x = cx - 3; x <= cx + 2; x++) {
      const doff = (y * w + x) * 4;
      const d = Math.hypot((x - (cx - 0.5)) / 2.6, (y - 11.5) / 4.2);
      const col = d < 0.55 ? cHi : d < 0.92 ? cMid : d < 1.25 ? cLo : cDark;
      out[doff] = col[0]; out[doff + 1] = col[1]; out[doff + 2] = col[2]; out[doff + 3] = 255;
    }
  }
  return finalizeSprite({ width: w, height: h, data: out }, PALETTES.bastille_drone);
}

/** Fuse NB3 surface armor variation subtly onto Track L 3D-rendered sprite to match NB3 weathering. */
function fuseNb3Texture(frame, texImg, palHexes, strength = 0.22) {
  const out = frame.rgba.slice();
  const entries = buildPaletteEntries(palHexes);
  for (let y = 0; y < frame.h; y++) {
    for (let x = 0; x < frame.w; x++) {
      const o = (y * frame.w + x) * 4;
      if (out[o + 3] < 128) continue;
      const hx = rgbToHex(out[o], out[o + 1], out[o + 2]);
      if (hx === OUTLINE) continue;
      const [, sat] = hsv(out[o], out[o + 1], out[o + 2]);
      if (sat > 0.45) continue; // Keep emissive amber/cyan/yellow accents pure
      const tx = (x * 11) % texImg.width;
      const ty = (y * 11) % texImg.height;
      const to = (ty * texImg.width + tx) * 4;
      const tLum = (0.299 * texImg.data[to] + 0.587 * texImg.data[to + 1] + 0.114 * texImg.data[to + 2]) / 255;
      const factor = 1 + (tLum - 0.36) * strength;
      const r = Math.max(0, Math.min(255, Math.round(out[o] * factor)));
      const g = Math.max(0, Math.min(255, Math.round(out[o + 1] * factor)));
      const b = Math.max(0, Math.min(255, Math.round(out[o + 2] * factor)));
      const e = nearestPalEntry(r, g, b, entries);
      out[o] = e.rgb[0]; out[o + 1] = e.rgb[1]; out[o + 2] = e.rgb[2];
    }
  }
  return finalizeSprite({ width: frame.w, height: frame.h, data: out }, palHexes);
}

// ─────────────────────────────────────────────────────────────────────────────
// Track L + NB3 Texture-Fused Builders for Rail Hound & Ironwake Convoy Cars
// ─────────────────────────────────────────────────────────────────────────────

function buildRailHound(armorTex) {
  const m = [
    // 6 exposed armored rail wheels (3 per flank)
    ...[-7.5, 0, 7.5].flatMap((wy) => [-8.8, 8.8].flatMap((wx) => [
      ...box(wx - 2.0, wy - 2.4, wx + 2.0, wy + 2.4, 0, 5, { mat: 'dark_metal', topScale: 0.9 }),
      ...box(wx - 1.3, wy - 1.5, wx + 1.3, wy + 1.5, 5, 7, { mat: 'crane_gunmetal', bias: 1 }),
    ])),
    // Low angular wedge chassis pointing south (+Y)
    ...prism([[-7, -12], [7, -12], [8.5, 3], [5.5, 13], [-5.5, 13], [-8.5, 3]], 2, 11, { mat: 'crane_gunmetal', topScale: 0.86 }),
    ...prism([[-5, -9], [5, -9], [6, 2], [4, 9], [-4, 9], [-6, 2]], 11, 16, { mat: 'crane_plate', topScale: 0.82 }),
    // Lateral side-hop thruster pods
    ...[-9.2, 9.2].flatMap((sx) => box(sx - 1.6, -3.5, sx + 1.6, 3.5, 4, 12, { mat: 'steel', bias: 1 })),
    // Wide glowing amber predator visor across forward south prow
    ...prism([[-5.2, 7.5], [5.2, 7.5], [3.8, 11.8], [-3.8, 11.8]], 12, 16, { mat: 'core_amber', bias: 2 }),
    // Compact dorsal autocannon housing + barrel pointing south
    ...prism(ngon(0, -2, 3.8, 4.2, 8), 16, 21, { mat: 'crane_gunmetal', topScale: 0.8 }),
    ...box(-1.2, 1, 1.2, 9.5, 17, 20, { mat: 'crane_plate', bias: 1 }),
    // Rear engine cooling louvers
    ...[-2.6, 0, 2.6].flatMap((vx) => box(vx - 0.8, -11, vx + 0.8, -6.5, 11, 14, { mat: 'dark_metal' })),
  ];
  const f = render(m, { w: 24, h: 30, ax: 12, ay: 15, castShadow: true, contrast: 'punchy', maxColours: 15 });
  const live = fuseNb3Texture(f, armorTex, PALETTES.rail_hound, 0.20);

  // _hop variant: flare glowing amber-cyan side-jet thrusters outward from both lateral hop pods!
  const hop = live.data.slice();
  const cCore = hexToRgb('#fff0a8');
  const cCyan = hexToRgb('#22b4e0');
  const cMid = hexToRgb('#e0821c');
  const putP = (x, y, col) => {
    if (x < 0 || y < 0 || x >= 24 || y >= 30) return;
    const o = (y * 24 + x) * 4;
    hop[o] = col[0]; hop[o + 1] = col[1]; hop[o + 2] = col[2]; hop[o + 3] = 255;
  };
  for (const side of [-1, 1]) {
    const bx = side < 0 ? 2 : 21;
    for (let dy = -2; dy <= 2; dy++) {
      putP(bx, 15 + dy, Math.abs(dy) <= 1 ? cCore : cMid);
      putP(bx + side, 15 + dy, Math.abs(dy) <= 1 ? cCyan : cMid);
      if (Math.abs(dy) <= 1) putP(bx + side * 2, 15 + dy, cCyan);
    }
  }
  const hopImg = finalizeSprite({ width: 24, height: 30, data: hop }, PALETTES.rail_hound);
  return { live, hopImg };
}

function buildIronwakeLoco(armorTex) {
  const m = [
    // Heavy multi-bogie underframe + 4 pairs of exposed steel rail wheels
    ...[-18, -7, 5, 16].flatMap((wy) => [-16.5, 16.5].flatMap((wx) => [
      ...box(wx - 2.4, wy - 3.0, wx + 2.4, wy + 3.0, 0, 5, { mat: 'dark_metal' }),
      ...box(wx - 1.6, wy - 2.0, wx + 1.6, wy + 2.0, 5, 7, { mat: 'crane_plate', bias: 1 }),
    ])),
    // Main armored locomotive chassis
    ...box(-15, -24, 15, 17, 2, 14, { mat: 'crane_gunmetal', topScale: 0.94 }),
    // Sloped cowcatcher siege plow pointing south (+Y)
    ...prism([[-15.5, 16], [15.5, 16], [11.5, 25], [0, 27], [-11.5, 25]], 2, 12, { mat: 'crane_plate', topScale: 0.72 }),
    // Hazard yellow plow ribs
    ...[-9, -3, 3, 9].flatMap((hx) => box(hx - 1.3, 17, hx + 1.3, 23.5, 10, 13.5, { mat: 'marking_yellow', bias: 1 })),
    // Armored cylindrical boiler carapace & forward glacis spine
    ...prism([[-10, -10], [10, -10], [11, 14], [7, 17], [-7, 17], [-11, 14]], 14, 24, { mat: 'crane_gunmetal', topScale: 0.78 }),
    ...box(-4.5, -8, 4.5, 15, 24, 27, { mat: 'crane_plate', topScale: 0.85, bias: 1 }),
    // Twin brass-bronze side exhaust manifolds & pressure drums
    ...[-12.5, 12.5].flatMap((sx) => [
      ...box(sx - 2.2, -9, sx + 2.2, 12, 14, 20, { mat: 'brass_bronze', topScale: 0.85, bias: 1 }),
      ...[-6, 0, 6].flatMap((sy) => prism(ngon(sx, sy, 2.2, 2.2, 8), 20, 23, { mat: 'dark_metal' })),
    ]),
    // Raised armored command cab cupola at rear (north, -Y) with cyan observation bridge
    ...box(-13.5, -23, 13.5, -10, 14, 26, { mat: 'crane_gunmetal', topScale: 0.88 }),
    ...box(-10, -21, 10, -14, 26, 30, { mat: 'crane_plate', topScale: 0.86 }),
    ...box(-7.5, -14.2, 7.5, -10.5, 25, 30.5, { mat: 'jets_cyan', bias: 2 }),
    // Front twin auxiliary rail-cannon stubs
    ...[-6.5, 6.5].flatMap((gx) => box(gx - 1.4, 15, gx + 1.4, 22, 14, 18, { mat: 'brass_bronze', bias: 1 })),
  ];
  const f = render(m, { w: 40, h: 56, ax: 20, ay: 28, castShadow: true, contrast: 'punchy', maxColours: 15 });
  return fuseNb3Texture(f, armorTex, PALETTES.ironwake_heavy, 0.24);
}

function buildIronwakeArmor(mortarRaw, armorTex) {
  // Crop the genuine NB3 armored upper tender half from u_rail_mortar_wagon.jpg & snap crisply to 34x44!
  const keyed = floodKeyBackground(mortarRaw, { tol: 34, seedRgb: [255, 255, 255] });
  const cropped = cropToAlpha(keyed, { alphaThreshold: 128, pad: 0 });
  const tenderHalf = cropRect(cropped, 0, 0, cropped.width, Math.floor(cropped.height * 0.45));
  return snapNb3Plate(tenderHalf, 34, 44, PALETTES.rail_gunmetal_brass, {
    bgTol: 28,
    accentHexes: ['#f0c020', '#c99c46', '#f2d482'],
    preserveAspect: false,
  });
}

function buildIronwakeFlak(armorTex) {
  const m = [
    // Bogie wheels & heavy gunmetal rail flatcar deck
    ...[-14, -5, 5, 14].flatMap((wy) => [-14.2, 14.2].flatMap((wx) => [
      ...box(wx - 2.0, wy - 2.5, wx + 2.0, wy + 2.5, 0, 5, { mat: 'dark_metal' }),
      ...box(wx - 1.3, wy - 1.6, wx + 1.3, wy + 1.6, 5, 7, { mat: 'crane_plate', bias: 1 }),
    ])),
    ...box(-13, -19.5, 13, 19.5, 2, 12, { mat: 'crane_gunmetal', topScale: 0.94 }),
    // Brass bumper sills & ammo drum racks along flanks
    ...[-19.5, 17.5].flatMap((by) => box(-11, by, 11, by + 2, 12, 15, { mat: 'brass_bronze', bias: 1 })),
    ...[-10, 10].flatMap((ax) => box(ax - 2.2, -14, ax + 2.2, 14, 12, 16, { mat: 'rust' })),
    // Fore & aft elevated rotary twin-barrel flak AA turret barbettes
    ...[-8.5, 8.5].flatMap((ty) => [
      ...prism(ngon(0, ty, 7.2, 7.2, 8), 12, 18, { mat: 'crane_plate', topScale: 0.85 }),
      ...prism(ngon(0, ty, 5.2, 5.2, 8), 18, 23, { mat: 'brass_bronze', topScale: 0.82, bias: 1 }),
      ...[-2.4, 2.4].flatMap((bx) => box(bx - 1.0, ty + 2, bx + 1.0, ty + 10.5, 19, 22, { mat: 'crane_plate', bias: 2 })),
      ...box(-4, ty - 4.5, 4, ty - 2, 20, 23, { mat: 'marking_yellow', bias: 1 }),
    ]),
  ];
  const f = render(m, { w: 34, h: 44, ax: 17, ay: 22, castShadow: true, contrast: 'punchy', maxColours: 15 });
  return fuseNb3Texture(f, armorTex, PALETTES.rail_gunmetal_brass, 0.22);
}

function buildIronwakeCannon(carriageRaw) {
  // Snap genuine NB3 boss_rail_carriage plate cleanly to 34x48 for Ironwake's heavy twin-cannon rail car!
  return snapNb3Plate(carriageRaw, 34, 48, PALETTES.ironwake_heavy, {
    bgTol: 34,
    accentHexes: ['#c99c46', '#f2d482', '#22b4e0', '#b8f6ff'],
    preserveAspect: false,
  });
}

function buildCoupler() {
  const m = [
    // Heavy forged iron railway knuckle coupler link with central brass locking pin
    ...box(-5.5, -5.5, 5.5, -2.5, 2, 8, { mat: 'crane_gunmetal', topScale: 0.9 }),
    ...box(-5.5, 2.5, 5.5, 5.5, 2, 8, { mat: 'crane_gunmetal', topScale: 0.9 }),
    ...box(-3.2, -3.5, 3.2, 3.5, 3, 10, { mat: 'crane_plate', topScale: 0.88, bias: 1 }),
    ...prism(ngon(0, 0, 2.2, 2.2, 8), 10, 13, { mat: 'brass_bronze', bias: 2 }),
  ];
  const f = render(m, { w: 14, h: 14, ax: 7, ay: 7, castShadow: true, contrast: 'punchy', maxColours: 12 });
  return finalizeSprite({ width: f.w, height: f.h, data: f.rgba }, PALETTES.rail_gunmetal_brass);
}

// ─────────────────────────────────────────────────────────────────────────────
// Generate Committed 1x Sources From Raw NB3 Plates (--from-raw)
// ─────────────────────────────────────────────────────────────────────────────

function generateSourcesFromRaw() {
  mkdirSync(SOURCES_DIR, { recursive: true });
  const load = (p) => {
    if (!existsSync(p)) throw new Error(`Missing raw NB3 plate: ${p}`);
    return decodeImageAny(p);
  };

  const armorTex = load(join(RAW_BIOMES, 'biome_s9_bastion_armor.jpg'));
  const rawMortar = load(join(RAW_UNITS, 'u_rail_mortar_wagon.jpg'));
  const rawMirror = load(join(RAW_UNITS, 'u_mirror_escort.jpg'));
  const rawBastille = load(join(RAW_UNITS, 'u_bastille_drone.jpg'));
  const rawSearchlight = load(join(RAW_UNITS, 'u_searchlight_tower.jpg'));
  const rawConduit = load(join(RAW_UNITS, 'u_conduit_relay.jpg'));
  const rawAegis = load(join(RAW_UNITS, 'u_aegis_projector.jpg'));
  const rawDoorL = load(join(RAW_UNITS, 'u_blast_door_l.jpg'));
  const rawCarriage = load(join(RAW_BOSS, 'boss_rail_carriage.jpg'));

  const sprites = new Map();

  // 1. Rail Mortar Wagon (NB3 plate + reinforced brass mortar bore & crisp tender hazard chevrons)
  const mortarBase = snapNb3Plate(rawMortar, 30, 54, PALETTES.rail_gunmetal_brass, {
    accentHexes: ['#f0c020', '#c99c46', '#f2d482', '#b8860b'],
    preserveAspect: false,
  });
  const mData = mortarBase.data.slice();
  const putM = (x, y, hx) => {
    if (x < 0 || y < 0 || x >= 30 || y >= 54) return;
    const o = (y * 30 + x) * 4;
    if (mData[o + 3] < 128) return;
    const c = hexToRgb(hx);
    mData[o] = c[0]; mData[o + 1] = c[1]; mData[o + 2] = c[2];
  };
  // Crisp brass-ringed wide siege mortar barrel pointing south (x=12..17, y=38..49)
  for (let y = 38; y <= 49; y++) {
    putM(12, y, '#0b0d1a'); putM(17, y, '#0b0d1a');
    const colL = (y === 39 || y === 40 || y === 44) ? '#f2d482' : '#a2adbb';
    const colM = (y === 39 || y === 40 || y === 44) ? '#c99c46' : '#677284';
    const colR = (y === 39 || y === 40 || y === 44) ? '#946d2e' : '#252c39';
    putM(13, y, colL); putM(14, y, colL); putM(15, y, colM); putM(16, y, colR);
  }
  putM(13, 49, '#0b0d1a'); putM(14, 49, '#11151e'); putM(15, 49, '#11151e'); putM(16, 49, '#0b0d1a');
  // Crisp diagonal yellow-black ammo stripes on upper tender corners
  for (let y = 4; y <= 9; y++) {
    for (const bx of [5, 6, 7, 22, 23, 24]) {
      putM(bx, y, ((bx + y) & 2) ? '#f0c020' : '#11151e');
    }
  }
  const mortarLive = finalizeSprite({ width: 30, height: 54, data: mData }, PALETTES.rail_gunmetal_brass);
  sprites.set('v8u_s9_rail_mortar_wagon', mortarLive);
  sprites.set('v8u_s9_rail_mortar_wagon_wreck', makeWreckFromLive(mortarLive, 101));

  // 2. Mirror Escort + _reflect + _vent + _wreck
  const mirrorLive = snapNb3Plate(rawMirror, 28, 26, PALETTES.mirror_escort, {
    accentHexes: ['#d8f4ff', '#58a8d8', '#eaf2fa', '#e0821c', '#fff0a8'],
    preserveAspect: false,
  });
  const { reflectImg, ventImg } = makeMirrorEscortVariants(mirrorLive);
  sprites.set('v8u_s9_mirror_escort', mirrorLive);
  sprites.set('v8u_s9_mirror_escort_reflect', reflectImg);
  sprites.set('v8u_s9_mirror_escort_vent', ventImg);
  sprites.set('v8u_s9_mirror_escort_wreck', makeWreckFromLive(mirrorLive, 102));

  // 3. Bastille Drone + _unlocked + _wreck
  const bastilleLive = snapNb3Plate(rawBastille, 38, 20, PALETTES.bastille_drone, {
    accentHexes: ['#f0c020', '#fff0a0', '#e0821c', '#fff0a8'],
    preserveAspect: false,
  });
  sprites.set('v8u_s9_bastille_drone', bastilleLive);
  sprites.set('v8u_s9_bastille_drone_unlocked', makeBastilleUnlocked(bastilleLive));
  sprites.set('v8u_s9_bastille_drone_wreck', makeWreckFromLive(bastilleLive, 103));

  // 4. Rail Hound + _hop + _wreck
  const { live: houndLive, hopImg: houndHop } = buildRailHound(armorTex);
  sprites.set('v8u_s9_rail_hound', houndLive);
  sprites.set('v8u_s9_rail_hound_hop', houndHop);
  sprites.set('v8u_s9_rail_hound_wreck', makeWreckFromLive(houndLive, 104));

  // 5. Searchlight Tower + _wreck
  const slLive = snapNb3Plate(rawSearchlight, 28, 32, PALETTES.searchlight, {
    accentHexes: ['#d8f4ff', '#58a8d8', '#c99c46', '#f2d482'],
    preserveAspect: false,
  });
  sprites.set('v8u_s9_searchlight_tower', slLive);
  sprites.set('v8u_s9_searchlight_tower_wreck', makeWreckFromLive(slLive, 105));

  // 6. Conduit Relay + _wreck
  const conduitLive = snapNb3Plate(rawConduit, 24, 28, PALETTES.conduit_relay, {
    accentHexes: ['#22b4e0', '#b8f6ff', '#fff0a8', '#f0c020', '#e09048'],
    preserveAspect: false,
  });
  sprites.set('v8u_s9_conduit_relay', conduitLive);
  sprites.set('v8u_s9_conduit_relay_wreck', makeWreckFromLive(conduitLive, 106));

  // 7. Aegis Projector (4-frame spinning dish locked to identical octagonal outer base) + _wreck
  const aegis0 = makeAegisProjectorFrame(rawAegis, 0, null);
  sprites.set('v8u_s9_aegis_projector_0', aegis0);
  sprites.set('v8u_s9_aegis_projector_1', makeAegisProjectorFrame(rawAegis, Math.PI / 6, aegis0));
  sprites.set('v8u_s9_aegis_projector_2', makeAegisProjectorFrame(rawAegis, Math.PI / 3, aegis0));
  sprites.set('v8u_s9_aegis_projector_3', makeAegisProjectorFrame(rawAegis, Math.PI / 2, aegis0));
  sprites.set('v8u_s9_aegis_projector_wreck', makeWreckFromLive(aegis0, 107));

  // 8. Blast Doors L / R + wrecks (with crisp bolted X-brace contrast & bold diagonal hazard chevrons along bottom lip)
  const sharpenBlastDoor = (img, isRight) => {
    const d = img.data.slice();
    const setD = (x, y, hx) => {
      if (x < 0 || y < 0 || x >= 64 || y >= 28) return;
      const o = (y * 64 + x) * 4;
      if (d[o + 3] < 128) return;
      const c = hexToRgb(hx);
      d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2];
    };
    // Crisp recessed dark frame & structural X-bracing diagonals on left & right bays
    const xStart = isRight ? 7 : 6;
    const xEnd = isRight ? 57 : 56;
    for (let x = xStart; x <= xEnd; x++) {
      setD(x, 4, '#11151e'); setD(x, 5, '#677284');
      setD(x, 22, '#11151e');
      // Crisp 3px alternating diagonal yellow-black hazard chevrons on south lip (y=23..26)
      for (let y = 23; y <= 26; y++) {
        const stripe = ((x + (isRight ? -y : y) + 64) % 6) < 3;
        setD(x, y, stripe ? (y === 23 ? '#fff0a0' : '#f0c020') : '#11151e');
      }
    }
    // Dual recessed X-bracing struts inside the 2 armored door bays
    for (const bx0 of [xStart + 2, xStart + 27]) {
      for (let t = 0; t < 16; t++) {
        const lx = bx0 + Math.round((t * 20) / 15);
        const rx = bx0 + 20 - Math.round((t * 20) / 15);
        const yy = 6 + t;
        setD(lx, yy, '#a2adbb'); setD(lx + 1, yy, '#252c39');
        setD(rx, yy, '#a2adbb'); setD(rx + 1, yy, '#252c39');
      }
    }
    return finalizeSprite({ width: 64, height: 28, data: d }, PALETTES.blast_door);
  };
  const doorL = sharpenBlastDoor(snapNb3Plate(rawDoorL, 64, 28, PALETTES.blast_door, {
    accentHexes: ['#f0c020', '#fff0a0', '#b8860b'],
    preserveAspect: false,
  }), false);
  const doorR = sharpenBlastDoor(snapNb3Plate(rawDoorL, 64, 28, PALETTES.blast_door, {
    accentHexes: ['#f0c020', '#fff0a0', '#b8860b'],
    mirrorX: true,
    preserveAspect: false,
  }), true);
  sprites.set('v8u_s9_blast_door_l', doorL);
  sprites.set('v8u_s9_blast_door_r', doorR);
  sprites.set('v8u_s9_blast_door_l_wreck', makeWreckFromLive(doorL, 108, { craterScale: 0.32 }));
  sprites.set('v8u_s9_blast_door_r_wreck', makeWreckFromLive(doorR, 109, { craterScale: 0.32 }));

  // 9. Bespoke Mid-Boss 5-Car Armored Convoy "Ironwake"
  const loco = buildIronwakeLoco(armorTex);
  const armor = buildIronwakeArmor(rawMortar, armorTex);
  const flak = buildIronwakeFlak(armorTex);
  const cannon = buildIronwakeCannon(rawCarriage);
  const coupler = buildCoupler();

  sprites.set('v8u_s9_ironwake_loco', loco);
  sprites.set('v8u_s9_ironwake_loco_wreck', makeWreckFromLive(loco, 110));
  sprites.set('v8u_s9_ironwake_armor', armor);
  sprites.set('v8u_s9_ironwake_armor_wreck', makeWreckFromLive(armor, 111));
  sprites.set('v8u_s9_ironwake_flak', flak);
  sprites.set('v8u_s9_ironwake_flak_wreck', makeWreckFromLive(flak, 112));
  sprites.set('v8u_s9_ironwake_cannon', cannon);
  sprites.set('v8u_s9_ironwake_cannon_wreck', makeWreckFromLive(cannon, 113));
  sprites.set('v8u_s9_coupler', coupler);
  sprites.set('v8u_s9_coupler_wreck', makeWreckFromLive(coupler, 114, { craterScale: 0.24, nibbleEdges: false }));

  for (const spec of UNIT_SPECS) {
    const img = sprites.get(spec.id);
    if (!img) throw new Error(`Missing generated image for ${spec.id}`);
    writeFileSync(join(SOURCES_DIR, `nb3_${spec.id}.png`), encodePng(img));
  }
  console.log(`[from-raw] wrote ${UNIT_SPECS.length} committed 1x NB3 sources to ${SOURCES_DIR}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// Offline Deterministic Pack Builder, Auditor & Contact Sheet
// ─────────────────────────────────────────────────────────────────────────────

function packSprites(items, maxWidth = 512) {
  const sorted = items.map((it, i) => ({ it, i })).sort((a, b) => b.it.img.height - a.it.img.height || a.i - b.i);
  const GAP = 2;
  let x = GAP, y = GAP, rowH = 0, usedW = 0;
  const placedSorted = sorted.map(({ it }) => {
    if (x + it.img.width + GAP > maxWidth) {
      x = GAP;
      y += rowH + GAP;
      rowH = 0;
    }
    const p = { it, x, y };
    x += it.img.width + GAP;
    usedW = Math.max(usedW, x);
    rowH = Math.max(rowH, it.img.height);
    return p;
  });
  const W = Math.min(maxWidth, Math.ceil(usedW / 16) * 16);
  const H = Math.ceil((y + rowH + GAP) / 16) * 16;
  const data = new Uint8Array(W * H * 4);
  for (const { it, x: ox, y: oy } of placedSorted) {
    for (let r = 0; r < it.img.height; r++) {
      data.set(it.img.data.subarray(r * it.img.width * 4, (r + 1) * it.img.width * 4), ((oy + r) * W + ox) * 4);
    }
  }
  const byIt = new Map(placedSorted.map((p) => [p.it, p]));
  return {
    sheet: { width: W, height: H, data },
    png: encodePng({ width: W, height: H, data }),
    placed: items.map((it) => byIt.get(it)),
  };
}

export function buildPackInMemory() {
  const items = [];
  const byId = new Map();
  let maxColorsSeen = 0, totalOrphans = 0, totalSemi = 0, totalMagenta = 0;

  for (const spec of UNIT_SPECS) {
    const srcPath = join(SOURCES_DIR, `nb3_${spec.id}.png`);
    if (!existsSync(srcPath)) throw new Error(`Missing committed source ${srcPath}`);
    const img = readPng(srcPath);
    if (img.width !== spec.w || img.height !== spec.h) {
      throw new Error(`${spec.id}: size ${img.width}x${img.height} !== expected ${spec.w}x${spec.h}`);
    }
    // A narrow bevel keeps the mirror sheen and vent glow distinct from the base.
    if (spec.layer === 'L3_AirUnits' && !spec.isWreck) {
      liftFighterArmor(img, { clean: eliminateOrphansSequential });
    }
    const audit = auditAsset(img);
    const st = spriteStats(img);
    const errs = [];
    if (audit.opaquePixels === 0) errs.push('empty');
    if (audit.semiAlphaPixels > 0) errs.push(`semiAlpha=${audit.semiAlphaPixels}`);
    if (audit.forbiddenMagenta > 0) errs.push(`magenta=${audit.forbiddenMagenta}`);
    if (audit.orphans > 0) errs.push(`orphans4=${audit.orphans}`);
    if (st.orphans8 > 0) errs.push(`orphans8=${st.orphans8}`);
    if (audit.uniqueColors > 16) errs.push(`colors=${audit.uniqueColors}>16`);
    const badCols = audit.colors.filter((c) => !ALLOWED_UNITS.has(c.toLowerCase()));
    if (badCols.length) errs.push(`offPalette=${badCols.join(',')}`);
    if (errs.length) throw new Error(`Art-bible gate failed for ${spec.id}: ${errs.join('; ')}`);

    maxColorsSeen = Math.max(maxColorsSeen, audit.uniqueColors);
    totalOrphans += audit.orphans + st.orphans8;
    totalSemi += audit.semiAlphaPixels;
    totalMagenta += audit.forbiddenMagenta;

    const item = { spec, img, audit, st };
    items.push(item);
    byId.set(spec.id, item);
  }

  // Verify every wreck is strictly darker than its live counterpart
  for (const item of items) {
    if (item.spec.isWreck && item.spec.liveId) {
      const live = byId.get(item.spec.liveId);
      if (item.st.meanLum >= live.st.meanLum) {
        throw new Error(`Wreck ${item.spec.id} meanLum ${item.st.meanLum.toFixed(1)} >= live ${live.st.meanLum.toFixed(1)}`);
      }
    }
  }

  const { sheet, png, placed } = packSprites(items, 512);
  const sha = createHash('sha256').update(png).digest('hex');
  const manifestObj = {
    version: 1,
    generator: 'tools/artgen/enemies/build_nb3_core_s9_units.mjs (NB3 + Track L)',
    image: 'sheet.png',
    imageSha256: sha,
    sprites: placed.map(({ it, x, y }) => ({
      id: it.spec.id,
      x,
      y,
      w: it.spec.w,
      h: it.spec.h,
      anchorX: it.spec.w >> 1,
      anchorY: it.spec.h >> 1,
      layer: it.spec.layer,
      pixelScale: 1,
      silhouette: !it.spec.isWreck,
      tags: it.spec.tags,
      ...(it.spec.replaces ? { replaces: it.spec.replaces } : {}),
      ...(it.spec.wreckOf ? { wreckOf: it.spec.wreckOf } : {}),
    })),
  };
  const manifestBytes = Buffer.from(`${JSON.stringify(manifestObj, null, 1)}\n`);
  return {
    sheet,
    png,
    manifestBytes,
    manifestObj,
    summary: {
      count: items.length,
      sheetSize: `${sheet.width}x${sheet.height}`,
      maxColors: maxColorsSeen,
      totalOrphans,
      totalSemi,
      totalMagenta,
      sha,
    },
  };
}

function writeQaZoom(sheet) {
  mkdirSync(QA_DIR, { recursive: true });
  const up = scaleNearest(sheet, 4);
  // Composite onto crisp dark slate checkerboard so outlines & sunlit edges inspect clearly
  const bg = new Uint8Array(up.width * up.height * 4);
  for (let y = 0; y < up.height; y++) for (let x = 0; x < up.width; x++) {
    const o = (y * up.width + x) * 4;
    if (up.data[o + 3] === 255) {
      bg[o] = up.data[o]; bg[o + 1] = up.data[o + 1]; bg[o + 2] = up.data[o + 2]; bg[o + 3] = 255;
    } else {
      const c = (((x >> 4) ^ (y >> 4)) & 1) ? [30, 36, 48] : [22, 27, 38];
      bg[o] = c[0]; bg[o + 1] = c[1]; bg[o + 2] = c[2]; bg[o + 3] = 255;
    }
  }
  writeFileSync(join(QA_DIR, 'core_s9_units_4x.png'), encodePng({ width: up.width, height: up.height, data: bg }));
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--from-raw')) {
    generateSourcesFromRaw();
  }
  const { sheet, png, manifestBytes, summary } = buildPackInMemory();
  const sheetPath = join(PACK_DIR, 'sheet.png');
  const manPath = join(PACK_DIR, 'manifest.json');

  if (args.includes('--check')) {
    checkSpriteSheet(PACK_ID, readFileSync(sheetPath), png, readFileSync(manPath, 'utf8'), manifestBytes);
    console.log(`identical assets/sprites/${PACK_ID}/sheet.png`);
    console.log(`identical assets/sprites/${PACK_ID}/manifest.json`);
    console.log('[audit]', JSON.stringify(summary));
    process.exit(0);
  }

  mkdirSync(PACK_DIR, { recursive: true });
  writeFileSync(sheetPath, png);
  writeFileSync(manPath, manifestBytes);
  writeQaZoom(sheet);
  console.log(`[ok] ${PACK_ID}:`, JSON.stringify(summary));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
