// Volcanic Caldera. Stepped basalt strata, cooled-crust magma troughs, anchored gantry abutments and extraction works.
import { join } from 'node:path';
import {
  Sector7VolcanoField, S7_SLAG_LEFT_MAX_X, S7_SLAG_RIGHT_MIN_X,
  S7_GANTRY_OFFSET_Y, S7_GANTRY_SPACING_Y,
} from '../../../../src/render/terrain/sector7Volcano.ts';
import { ORIGIN_X, ORIGIN_Y, SEA_ZONE, TILE } from '../../../../src/render/terrain/stageTiles/geometry.ts';
import { readPng } from '../../../gfx/png.mjs';
import { quadUpper } from '../coded.mjs';
import { loadKit } from '../kit.mjs';
import { hash } from '../lattice.mjs';
import { loadNb3BiomeTexture, pickNb3Index } from '../nb3_biome_tiles.mjs';
import { CODE, PAT, rolesFromRamp } from '../sea.mjs';
import { loadStamps } from '../stamps.mjs';

export const mode = 'core';
export const stage = 'core_s7';
export const sectorId = 'sec_7_volcanic_caldera';
export const palette = { file: 'assets/palettes/core_s7.json', order: ['sea', 'basalt', 'steel'] };
export const materials = ['MAGMA', 'BASALT'];

// Shared two-material recipe for the late Core fields. The vertex lattice
// places landmarks, then the coastline is cut again at full pixel resolution.
// This keeps both the straight 1 px lips and angled prow true to the sampler.
export function hardCoast({ texture, water, chunks, segments, landmarks, pixel, overlayShadow }) {
  const dry = texture.codes[2];
  return {
    kit: null,
    water: {
      material: 0, beach: { isSand: () => false, fill: dry, wet: texture.codes.slice(0, 2) },
      ...water,
      // No coast smoothing. Each stage paints its own breakers / shadow below.
      layers: { ...water.layers, paint: () => ({}) },
    },
    semantic: { waterKind: 0, classOf: () => 2, defaultClass: 2, smoothR: 0 },
    material: () => 1,
    repair: () => undefined,
    bases: () => ({ 0: [['open', new Uint8Array(256).fill(CODE.DEEP)]], 1: texture.baseEntries('plate') }),
    pickBase: (m, ids, i, j) => m ? ids[pickNb3Index(i, j)] : ids[0],
    transitions: [{
      lo: 0, up: 1, name: 'lip',
      make: mask => texture.tiles[0].map((c, p) => quadUpper(mask, p % TILE, p >> 4, 0) ? c : CODE.DEEP),
    }],
    landPass(r, W, H, { chunk, sea, wyOfR, worldYOfR }) {
      for (let row = 0; row < H; row++) {
        const y = wyOfR(row);
        const wy = worldYOfR(row);
        for (let col = 0; col < W; col++) {
          const x = col + ORIGIN_X;
          const solid = chunk.sample(x, wy) === 2;
          const code = pixel(x, y, chunk, solid);
          if (!code || sea.isSeaCode(code) === solid) {
            throw new Error(`${chunk.id} at (${x}, ${y}): invalid ${solid ? 'solid' : 'water'} code ${code}`);
          }
          r[row * W + col] = code;
        }
      }
      return { coast: 'analytic' };
    },
    landmarks,
    core: { chunks, segments, overlayShadow },
  };
}

export const mod = (a, n) => ((a % n) + n) % n;
export function textureOf(root, P, name, codes) {
  return loadNb3BiomeTexture(root, `assets/tiles/sources/nb3_${name}.png`, P, codes, {
    mode: 'rank', preserveOrder: true,
  });
}

// Restrict each sprite to a single bay in the stitchable chunk. Alternate
// shoulders so the viewer's eye can follow the clear central line of flight.
export function bays(names, step, left, right, start = 8) {
  return {
    start, window: step,
    rules: Object.fromEntries(names.map((name, i) => [name, { on: [1], y: [start + i * step, start + (i + 1) * step - 1] }])),
    xScore: (cx, _type, y) => Math.abs(cx - (Math.floor((y - start) / step) % 2 ? right : left)),
  };
}

// ── Core S7 local PixelLab terrain, Wang transition & arena helpers (do NOT alter exported helpers above/below!) ──

// Solid terrain biome lattice materials for obsidian_shelf & rift (mapped onto the 4 PixelLab Wang sets).
const MAT_BASALT = 0;
const MAT_SHORE = 1;
const MAT_ASH = 2;
const MAT_SCORIA = 3;
const MAT_OBSIDIAN = 4;

// Load a committed 1x PNG indexed strictly to `allowedCodes` via nearest RGB (for magma_variants & remaps).
function loadExactIndexed(root, relPath, P, allowedCodes) {
  const img = readPng(join(root, relPath));
  const grid = new Uint8Array(img.width * img.height);
  for (let i = 0; i < grid.length; i++) {
    const r = img.data[i * 4];
    const g = img.data[i * 4 + 1];
    const b = img.data[i * 4 + 2];
    let best = allowedCodes[0];
    let bestD = Infinity;
    for (const c of allowedCodes) {
      const [pr, pg, pb] = P.rgb[c];
      const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
      if (d < bestD) { bestD = d; best = c; }
    }
    grid[i] = best;
  }
  return { w: img.width, h: img.height, grid };
}

// Build animated molten slag zones from the 4 seamlessly interchangeable 48x48 variants in magma_variants.png
// (derived deterministically from pl_core_s7_magma_{0,1}.png). Dark cooled crust islands (D0/D1) stay rock-steady
// with zero shimmer; restrained hot fissures (D4/D5) gently drift/pulse inside the 2 px invariant seam margin.
// Preserves S7 luminance discipline: outer-14% lava avgLum <= 0.16, bright(>0.65) <= 1.5%, hotOrange <= 14%.
function makeMoltenZones(slagSheet, seaCodes) {
  const roleByCode = new Map(seaCodes.slice(1, 7).map((c, idx) => [c, `D${idx}`]));
  const shadeRole = { SH: 'SH', D0: 'SH', D1: 'SH', D2: 'D0', D3: 'D1', D4: 'D2', D5: 'D3', H0: 'D2', H1: 'D3', H2: 'D3' };
  const darkerRole = { SH: 'SH', D0: 'SH', D1: 'D0', D2: 'D1', D3: 'D2', D4: 'D3', D5: 'D4' };
  const shelfRole = { D0: 'D1', D1: 'D2', D2: 'H0', D3: 'H1', D4: 'H2', D5: 'H2' };
  const sample = (v, x, y) => {
    const vx = (v & 3) * PAT + mod(x, PAT);
    const vy = mod(y, PAT);
    return roleByCode.get(slagSheet.grid[vy * slagSheet.w + vx]) ?? 'D0';
  };
  const deep = (x, y, f, v) => {
    const wx = mod(x, PAT);
    const wy = mod(y, PAT);
    const raw = sample(v, wx, wy);
    // Keep 2 px outer perimeter frame-steady so adjacent 48x48 blocks stitch with zero shimmer
    if (wx < 2 || wx >= PAT - 2 || wy < 2 || wy >= PAT - 2) return raw;
    const drift = [0, 1, 1, 0][f & 3];
    const from = sample(v, wx, wy - drift);
    const isHot = (r) => r === 'D4' || r === 'D5';
    if (isHot(from) && (raw === 'D3' || raw === 'D4')) return from;
    if (raw === 'D5' && f === 2 && ((wx + wy) & 1) === 0) return 'D4';
    if (raw === 'D4' && f === 1 && ((wx * 3 + wy * 5 + v) & 7) === 0) return 'D5';
    return raw;
  };
  const shelf = (x, y, f, v) => shelfRole[deep(x, y, f, v)] ?? 'H0';
  return {
    [SEA_ZONE.DEEP]: deep,
    [SEA_ZONE.DARK]: (x, y, f, v) => darkerRole[deep(x, y, f, v)] ?? 'D0',
    [SEA_ZONE.SHELF]: shelf,
    [SEA_ZONE.DEEP_SH]: (x, y, f, v) => shadeRole[deep(x, y, f, v)] ?? 'SH',
    [SEA_ZONE.SHELF_SH]: (x, y, f, v) => shadeRole[shelf(x, y, f, v)] ?? 'D1',
  };
}

// Build a 48-row periodic dual-vertex biome grid (18 cols x 48 rows) for obsidian_shelf or rift,
// repaired so every 16x16 tile mixes AT MOST one non-BASALT material with BASALT (matching the 4 Wang sets).
function buildBiomeLattice(kind, rows = 48) {
  const VCOLS = 18;
  const g = new Uint8Array(VCOLS * rows);
  const idx = (i, j) => mod(j, rows) * VCOLS + Math.max(0, Math.min(VCOLS - 1, i));
  const fillLobe = (ci, cj, ri, rj, rot, mat, seed) => {
    const ca = Math.cos(rot);
    const sa = Math.sin(rot);
    for (let j = 0; j < rows; j++) {
      let dj = j - cj;
      if (dj > rows / 2) dj -= rows;
      if (dj < -rows / 2) dj += rows;
      for (let i = 0; i < VCOLS; i++) {
        const di = i - ci;
        const u = (di * ca + dj * sa) / ri;
        const v = (-di * sa + dj * ca) / rj;
        const ang = Math.atan2(v, u);
        const wob = 0.88 + 0.16 * Math.sin(ang * 3 + seed) + 0.09 * Math.cos(ang * 5 - seed * 1.7);
        if (Math.hypot(u, v) <= wob) g[idx(i, j)] = mat;
      }
    }
  };

  if (kind === 'obsidian_shelf') {
    // Cool, sleek obsidian & dusty-ash caldera plateau (sweeping diagonal lobes, distinct from warm active rift!)
    fillLobe(7.2, 10.5, 3.1, 4.8, 0.35, MAT_OBSIDIAN, 1.1);
    fillLobe(10.8, 30.0, 3.2, 5.2, -0.32, MAT_OBSIDIAN, 2.4);
    fillLobe(7.4, 42.5, 2.7, 3.6, 0.25, MAT_OBSIDIAN, 3.7);
    fillLobe(10.6, 17.0, 2.8, 4.2, -0.28, MAT_ASH, 4.3);
    fillLobe(6.8, 25.5, 2.6, 3.9, 0.30, MAT_ASH, 5.1);
    fillLobe(11.4, 41.5, 2.5, 3.2, -0.22, MAT_SCORIA, 6.2);
  } else {
    // Active rugged volcanic rift: bold rust-scoria diagonal ridges + interior cooled-crust magma fissure pockets
    fillLobe(10.8, 8.5, 3.2, 5.0, -0.34, MAT_SCORIA, 7.1);
    fillLobe(6.8, 27.5, 3.0, 5.2, 0.36, MAT_SCORIA, 8.3);
    fillLobe(11.0, 38.5, 3.0, 4.6, -0.30, MAT_SCORIA, 9.5);
    fillLobe(6.8, 12.5, 2.5, 3.4, 0.26, MAT_ASH, 10.2);
    fillLobe(10.8, 21.5, 2.2, 2.8, -0.24, MAT_ASH, 11.4);
    // Sweeping interior cooled-crust fissure pockets (solid SHORE codes framed by basalt_lava_shore Wang cliff!)
    fillLobe(8.6, 20.5, 2.5, 3.8, 0.42, MAT_SHORE, 12.6);
    fillLobe(7.8, 41.5, 2.3, 3.2, -0.38, MAT_SHORE, 13.8);
  }

  // Organic wavy scorched shoreline bench along west (i <= 2..4) & east (i >= 13..15) lava trough edges
  for (let j = 0; j < rows; j++) {
    const th = (2 * Math.PI * j) / rows;
    const wWave = Math.sin(th * 2 + (kind === 'rift' ? 1.1 : 0.2)) + 0.55 * Math.cos(th * 5) + 0.3 * (hash(1, j, kind === 'rift' ? 91 : 81) - 0.5);
    const eWave = Math.cos(th * 2 - (kind === 'rift' ? 0.6 : 0.4)) + 0.55 * Math.sin(th * 4) + 0.3 * (hash(2, j, kind === 'rift' ? 92 : 82) - 0.5);
    const wReach = wWave > 0.6 ? 4 : wWave < -0.55 ? 2 : 3;
    const eReach = eWave > 0.6 ? 13 : eWave < -0.55 ? 15 : 14;
    for (let i = 0; i <= wReach; i++) g[idx(i, j)] = MAT_SHORE;
    for (let i = eReach; i < VCOLS; i++) g[idx(i, j)] = MAT_SHORE;
  }

  // Keep gantry abutment anchor zones on solid basalt/shore cleanly (y=192 -> j~11..12 west; y=576 -> j~35..36 east)
  for (const j of [10, 11, 12]) { g[idx(3, j)] = MAT_BASALT; g[idx(4, j)] = MAT_BASALT; }
  for (const j of [34, 35, 36]) { g[idx(14, j)] = MAT_BASALT; g[idx(13, j)] = MAT_BASALT; }

  // Repair: ensure no 16x16 tile touches >1 distinct non-BASALT material (priority: SHORE > SCORIA > OBSIDIAN > ASH)
  const prio = [0, 4, 1, 3, 2];
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < VCOLS - 1; i++) {
        const cs = [idx(i, j), idx(i + 1, j), idx(i, j + 1), idx(i + 1, j + 1)];
        let keep = 0;
        let hasConflict = false;
        for (const p of cs) {
          const m = g[p];
          if (!m) continue;
          if (!keep) keep = m;
          else if (m !== keep) {
            hasConflict = true;
            if (prio[m] > prio[keep]) keep = m;
          }
        }
        if (hasConflict) {
          for (const p of cs) {
            if (g[p] && g[p] !== keep) { g[p] = MAT_BASALT; changed = true; }
          }
        }
      }
    }
    if (!changed) break;
  }
  return { VCOLS, rows, g, get: (i, j) => g[idx(i, j)] };
}

// Replace flat reference-template basalt pixels inside a Wang tile with plain `B[2]` so the tiny
// synthetic ref dots never repeat on the plateau while preserving the crisp PixelLab transition seam.
function cleanWangBasaltFill(tile, refBase, refBodyCode, targetCode) {
  const out = tile.slice();
  for (let p = 0; p < 256; p++) {
    const c = out[p];
    if (c === refBase[p] && c !== refBodyCode) {
      // Only flatten pixels surrounded inside the flat basalt half (keeps seam-adjacent bevels/shadows intact!)
      const x = p & 15;
      const y = p >> 4;
      let nearForeign = false;
      for (let dy = -1; dy <= 1 && !nearForeign; dy++) {
        for (let dx = -1; dx <= 1 && !nearForeign; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || nx > 15 || ny < 0 || ny > 15) continue;
          const np = (ny << 4) | nx;
          if (out[np] !== refBase[np] && out[np] !== refBodyCode) nearForeign = true;
        }
      }
      if (!nearForeign) out[p] = targetCode;
    }
  }
  return out;
}

// Sample a stamp centered at (cx, cy) in worldY-north coordinates (wraps seamlessly mod height).
function sampleStampCentered(stamp, x, y, cx, cy, height) {
  const sx = x - Math.round(cx - stamp.w / 2);
  if (sx < 0 || sx >= stamp.w) return 0;
  let dy = y - cy;
  if (height > 0) {
    if (dy > height / 2) dy -= height;
    if (dy < -height / 2) dy += height;
  }
  const sy = Math.round(stamp.h / 2) - 1 - dy;
  if (sy < 0 || sy >= stamp.h) return 0;
  return stamp.codes[sy * stamp.w + sx];
}

// Sample a stamp whose bottom-left corner lies at (x0, y0) in worldY-north coordinates (covers [x0..x0+w-1], [y0..y0+h-1]).
function sampleStampBox(stamp, x, y, x0, y0) {
  const sx = x - x0;
  if (sx < 0 || sx >= stamp.w) return 0;
  const sy = y0 + stamp.h - 1 - y;
  if (sy < 0 || sy >= stamp.h) return 0;
  return stamp.codes[sy * stamp.w + sx];
}

export function define({ P, root }) {
  const { K, ramps: { sea, basalt: B, steel: M } } = P;

  // 1. Committed PixelLab 64x64 seamless patches (ZERO dependency on agents/ or PixelLab API; nb3_s7_* untouched!)
  const basaltPal = [K, B[0], B[1], B[2], B[3], B[4], B[5]];
  const basalt0 = loadExactIndexed(root, 'assets/tiles/sources/pl_core_s7_basalt_0.png', P, basaltPal);
  const basalt1 = loadExactIndexed(root, 'assets/tiles/sources/pl_core_s7_basalt_1.png', P, basaltPal);
  const ash0 = loadExactIndexed(root, 'assets/tiles/sources/pl_core_s7_ash_0.png', P, [K, B[1], B[2], B[3], B[4], B[5], B[6], B[8], B[9]]);
  const scoria0 = loadExactIndexed(root, 'assets/tiles/sources/pl_core_s7_ash_1.png', P, [K, B[0], B[2], B[3], B[8], B[9], B[10], B[11], B[12], M[8]]);
  const magma1 = loadExactIndexed(root, 'assets/tiles/sources/pl_core_s7_magma_1.png', P, sea.slice(1, 7));

  // Keep hardCoast's baseEntries texture satisfied with pl_core_s7_basalt_0 (landPass writes every pixel analytically)
  const rock = loadNb3BiomeTexture(root, 'assets/tiles/sources/pl_core_s7_basalt_0.png', P, basaltPal, { mode: 'nearest' });

  // 2. Derived 192x48 seamless 4-variant animated magma sheet -> water.layers.zones
  const magmaSheet = loadExactIndexed(root, 'assets/tiles/core_s7/magma_variants.png', P, sea.slice(1, 7));
  const moltenZones = makeMoltenZones(magmaSheet, sea);

  // 3. Committed 4 Pro 16x16 Wang transition sets (assets/tiles/core_s7/kit.{png,json})
  const kit = loadKit(root, { index: 'assets/tiles/core_s7/kit.json' }, P);
  const basaltRef = kit.tile('basalt_v0');
  const shoreRef = kit.tile('shore_v0');
  const wangTables = {
    basalt_lava_shore: Array.from({ length: 16 }, (_, m) => (m >= 1 && m <= 14 ? cleanWangBasaltFill(cleanWangBasaltFill(kit.wang('basalt_lava_shore', m), basaltRef, B[2], B[2]), shoreRef, B[8], B[8]) : null)),
    basalt_ash_field: Array.from({ length: 16 }, (_, m) => (m >= 1 && m <= 14 ? cleanWangBasaltFill(kit.wang('basalt_ash_field', m), basaltRef, B[2], B[2]) : null)),
    basalt_scoria_ridge: Array.from({ length: 16 }, (_, m) => (m >= 1 && m <= 14 ? cleanWangBasaltFill(kit.wang('basalt_scoria_ridge', m), basaltRef, B[2], B[2]) : null)),
    basalt_obsidian: Array.from({ length: 16 }, (_, m) => (m >= 1 && m <= 14 ? cleanWangBasaltFill(kit.wang('basalt_obsidian', m), basaltRef, B[2], B[2]) : null)),
  };

  // 4. Committed 1x stamps: 4 distinct volcanic craters + 4 pressure_vault boss-arena floor plates (100% solid!)
  const stampList = loadStamps(root, 'assets/tiles/core_s7/stamps.json', P);
  const STAMPS = Object.fromEntries(stampList.map((s) => [s.id, s]));

  // Solid-code remaps (NEVER returns a sea code!) — tuned to match each Wang tile's exact upper/lower tint!
  const obsidianRemap = new Map([
    [K, K], [B[0], K], [B[1], K], [B[2], M[0]], [B[3], M[1]], [B[4], M[2]], [B[5], M[2]],
  ]);
  const scoriaRemap = new Map([
    [K, B[8]], [B[0], B[8]], [B[2], B[9]], [B[3], B[10]],
    [B[8], B[8]], [B[9], B[10]], [B[10], B[10]], [B[11], B[11]], [B[12], B[12]], [M[8], B[9]],
  ]);
  const solidShoreMagmaRemap = new Map([
    [sea[1], B[8]], [sea[2], B[0]], [sea[3], M[8]], [sea[4], B[9]], [sea[5], M[9]], [sea[6], M[10]],
  ]);

  const sample64 = (tex, x, y) => tex.grid[mod(63 - y, 64) * 64 + mod(x, 64)];
  const sampleBasaltMacro = (x, y, salt, fracWeight = 0.45) => {
    const mx = Math.floor(x / 64);
    const my = Math.floor(y / 64);
    const tex = hash(mx, my, salt) < fracWeight ? basalt1 : basalt0;
    return sample64(tex, x, y);
  };
  const sampleObsidianMacro = (x, y, salt) => obsidianRemap.get(sampleBasaltMacro(x, y, salt, 0.5)) ?? M[0];
  const sampleScoria = (x, y) => scoriaRemap.get(sample64(scoria0, x, y)) ?? B[10];
  const sampleShoreCrustMacro = (x, y) => solidShoreMagmaRemap.get(sample64(magma1, x, y)) ?? B[8];

  // Precompute periodic biome lattices for obsidian_shelf and rift
  const lattices = {
    obsidian_shelf: buildBiomeLattice('obsidian_shelf', 48),
    rift: buildBiomeLattice('rift', 48),
  };

  const field = new Sector7VolcanoField();
  const sample = (x, y) => field.sampleSurfaceAtWorld(x, y) === 'slag' ? 0 : 2;
  const bossSample = () => 2;

  // Dressed-basalt + steel cantilever bridge abutment aligned to world-Y slag_gantry spans:
  // even slot (y = 192 mod 768) -> west rim x in [39..54]; odd slot (y = 576 mod 768) -> east rim x in [216..231].
  function gantryAbutment(x, y, isWest) {
    const cy = isWest ? S7_GANTRY_OFFSET_Y : S7_GANTRY_OFFSET_Y + S7_GANTRY_SPACING_Y;
    const dy = y - cy;
    const ady = Math.abs(dy);
    if (ady > 16) return null;
    const depth = isWest ? x - (S7_SLAG_LEFT_MAX_X + 1) : (S7_SLAG_RIGHT_MIN_X - 1) - x;
    if (depth < 0 || depth > 15) return null;
    const halfH = depth < 6 ? 16 : depth < 12 ? 14 : 11;
    if (ady > halfH) return null;
    if (ady === halfH || depth === 15) return dy > 0 || !isWest ? K : B[5];
    if (depth === 0) return ady < 12 ? M[4] : B[2];
    if (ady >= halfH - 2) return dy < 0 ? B[6] : B[1];
    if (ady <= 10 && depth <= 11) {
      if (ady === 10 || depth === 11) return dy > 0 ? K : M[5];
      if (ady === 9 || depth === 10) return M[3];
      if ((ady === 6 || ady === 2) && (depth === 3 || depth === 7)) return M[7];
      if (ady <= 4) return depth % 4 === 0 ? M[1] : M[10];
      return M[2];
    }
    return depth % 3 === 0 ? B[2] : B[4];
  }

  function basalt(x, y, edge, height, ch) {
    const isWest = x < 135;
    const abut = gantryAbutment(x, y, isWest);
    if (abut !== null) return abut;

    // Crisp scorched rim right along the active animated magma trough (x=39 west, x=231 east)
    if (edge === 0) return isWest ? B[10] : M[9];
    if (edge === 1) return isWest ? B[9] : K;
    if (edge === 2) return K;

    // Stamp curated PixelLab asymmetric jagged volcanic craters cleanly over the plateau
    for (const [id, cx, cy] of ch.craterStamps) {
      const code = sampleStampCentered(STAMPS[id], x, y, cx, cy, height);
      if (code) return code;
    }

    // Tile-aligned Wang lookup against the periodic dual-vertex biome lattice
    const lat = lattices[ch.id];
    const xi = x - ORIGIN_X;
    const wy = y - ORIGIN_Y;
    const ti = Math.floor(xi / TILE);
    const tj = Math.floor(wy / TILE);
    const lx = xi - ti * TILE;
    const ly = TILE - 1 - (wy - tj * TILE);
    const p = (ly << 4) | lx;

    const cNW = lat.get(ti, tj + 1);
    const cNE = lat.get(ti + 1, tj + 1);
    const cSW = lat.get(ti, tj);
    const cSE = lat.get(ti + 1, tj);
    const isRift = ch.id === 'rift';
    const salt = isRift ? 709 : 701;

    let other = 0;
    if (cNW) other = cNW;
    else if (cNE) other = cNE;
    else if (cSW) other = cSW;
    else if (cSE) other = cSE;

    if (other === 0) {
      return sampleBasaltMacro(x, y, salt, isRift ? 0.62 : 0.36);
    }
    const mask =
      (cNW === other ? 1 : 0) |
      (cNE === other ? 2 : 0) |
      (cSW === other ? 4 : 0) |
      (cSE === other ? 8 : 0);

    if (mask === 15) {
      if (other === MAT_SHORE) return sampleShoreCrustMacro(x, y);
      if (other === MAT_ASH) return sample64(ash0, x, y);
      if (other === MAT_SCORIA) return sampleScoria(x, y);
      return sampleObsidianMacro(x, y, salt + 17);
    }

    // Transition tile (mask 1..14)
    if (other === MAT_SHORE) {
      // basalt_lava_shore Wang set has lower=SHORE (0), upper=BASALT (1) -> invert mask!
      return wangTables.basalt_lava_shore[mask ^ 15][p];
    }
    if (other === MAT_ASH) {
      // B[6] is the Wang set's flat ash fill. Continue the interior texture through
      // that mask in world space, keeping the hand-painted rocky rim intact.
      const code = wangTables.basalt_ash_field[mask][p];
      return code === B[6] ? sample64(ash0, x, y) : code;
    }
    if (other === MAT_SCORIA) {
      // Only the flat rust fill in scoria_v0 continues into the world-space texture.
      // Preserve the B[12..13] lit facets and M[8] undercut along the ridge.
      const code = wangTables.basalt_scoria_ridge[mask][p];
      return code === M[9] ? sampleScoria(x, y) : code;
    }
    return wangTables.basalt_obsidian[mask][p];
  }

  // Transverse bolted steel + copper thermal conduit bridge band (used in pressure_vault for seamless loop & E-W break).
  function transverseBridge(x, v, halfH, isSeamBridge) {
    const d = Math.min(v, halfH * 2 - 1 - v);
    if (d === 0) return v < halfH ? K : M[5]; // SE shadow lip vs NW lit coping
    if (d === 1) return v < halfH ? M[0] : M[4];
    if (d === 2) return M[2];
    const u = Math.abs(x - 135);
    // Central riveted junction collar on the mid-vault catwalk
    if (!isSeamBridge && u <= 11) {
      if (u === 11) return x > 135 ? K : M[5];
      if (d === 3) return v < halfH ? M[1] : M[4];
      if (u <= 4 && d >= 6) return u === 4 ? M[13] : M[14]; // tiny geothermal coolant core sight-glass
      if ((u === 7 || u === 8) && d === 5) return M[7];
      return M[2];
    }
    // Vertical bolted clamp collars across the copper pipes every 32 px
    const colMod = mod(x - 7, 32);
    if (colMod < 5) {
      if (colMod === 0) return M[5];
      if (colMod === 4) return K;
      if (d === 4 || d === halfH - 2) return M[7];
      return M[3];
    }
    // Twin horizontal copper thermal conduits
    const pipeRow = v - 3;
    const band = mod(pipeRow, 6);
    if (d < halfH - 1 || isSeamBridge) {
      return [K, M[8], M[10], M[11], M[10], M[8]][band];
    }
    return M[1];
  }

  // Monumental iconic boss arena: pressure_vault (rows=24, height=384 px, 100% SOLID, seamless vertical loop!).
  // Dark calm gunmetal combat floor (D-048 bullet & Flamer contrast) anchored by asymmetric foundry architecture:
  //   - North bay (y 205..361): monumental 96x96 recessed geothermal turbine ring centerpiece + coolant feed pipes
  //   - South bay (y 12..185):  WEST 64x128 recessed magma-grate pit vs EAST stepped scorched-armor & thermal-vent apron
  //   - Twin transverse copper-conduit gantry bridges (y 0..11/372..383 & y 186..204) with crisp SE hard cast shadows
  //   - Outer rugged basalt-and-steel bastion flanks (u >= 92) + twin armored boss treadways (u 74..91)
  function pressureVault(x, y) {
    const H = 384;
    const u = Math.abs(x - 135);
    const rib = mod(y, 96);

    // 1. Outer volcanic basalt-and-steel bastion flanks (x <= 43 and x >= 227)
    const flankEdge = Math.max(0, Math.min(x, 270 - x));
    if (flankEdge < 3) return [K, B[0], B[8]][flankEdge];
    if (u >= 114) {
      // Rugged scorched volcanic basalt cavern rim with transverse steel anchor buttresses
      if (rib < 12) {
        if (rib === 0 || rib === 11) return rib === 0 ? K : M[5];
        if (rib === 1 || rib === 10) return rib === 1 ? M[0] : M[3];
        if (u === 120 || u === 128) return rib === 6 ? M[7] : M[1];
        return M[2];
      }
      if (rib >= 90) return rib >= 93 ? K : M[0]; // shadow cast south beneath buttress
      if (u >= 125) return sampleShoreCrustMacro(x, y);
      if (u === 114) return x < 135 ? M[4] : K;
      return sampleBasaltMacro(x, y, 743, 0.55);
    }
    if (u >= 92) {
      // Heavy riveted tread-bearing steel bastion pier & recessed vertical copper conduit channel
      if (rib < 10) return [K, M[0], M[1], M[3], M[4], M[3], M[2], M[1], K, B[1]][rib];
      if (u === 92 || u === 113) return K;
      if (u === 93 || u === 112) return (x < 135) === (u === 112) ? M[5] : M[1];
      // Vertical copper conduit nested at u in [100..105]
      if (u >= 100 && u <= 105) {
        if (mod(y, 24) < 3) return mod(y, 24) === 0 ? K : M[4];
        return [K, M[8], M[10], M[11], M[9], K][u - 100];
      }
      if (u === 96 || u === 109) return mod(y, 16) === 4 ? M[5] : M[0];
      return M[1];
    }

    // 2. Twin armored boss treadways (u in [74..91], carries Caldera Behemoth's ±86 px tracks)
    if (u >= 74) {
      if (u === 74 || u === 91) return K;
      if (u === 75 || u === 90) return (x < 135) === (u === 90) ? M[5] : M[3];
      const tread = mod(y, 16);
      if (tread < 3) return [K, M[3], M[4]][tread];
      if (u >= 80 && u <= 85) return tread % 8 < 3 ? M[9] : M[0];
      return M[1];
    }

    // 3. Transverse seamless seam bulkhead (wraps y=372..383 -> y=0..11) & mid-vault conduit bridge (y=186..203)
    if (y < 12 || y >= H - 12) {
      const v = y >= H - 12 ? y - (H - 12) : y + 12;
      return transverseBridge(x, v, 12, true);
    }
    if (y >= 186 && y < 204) {
      return transverseBridge(x, y - 186, 9, false);
    }

    // 4. Hard 45-deg cast shadows falling SOUTH beneath both transverse bridges
    if ((y >= 362 && y < 372) || (y >= 176 && y < 186)) {
      const dist = y >= 362 ? 372 - y : 186 - y;
      return dist <= 5 ? K : M[0];
    }

    // 5. North Sanctuary Bay (y in [204..361]): Monumental 96x96 recessed geothermal turbine ring centerpiece!
    if (y >= 204 && y < 362) {
      const tx = x - 135;
      const ty = y - 284;
      const turbCode = sampleStampCentered(STAMPS.arena_turbine, x, y, 135, 284, 0);
      if (turbCode) return turbCode;
      // Crisp 4 px recessed dark mounting collar & SE drop shadow around the circular turbine housing
      const td = Math.hypot(tx, ty);
      if (td <= 51) {
        if (td > 49) return (-tx + ty > 0) ? M[4] : K;
        return K;
      }
      if (Math.hypot(tx - 4, ty + 4) <= 49) return K;
      // Twin horizontal coolant/copper feed conduits connecting turbine cardinal west/east ports to bastion walls
      if (Math.abs(ty) <= 5) {
        const ab = Math.abs(ty);
        if (mod(u, 20) < 3) return M[4];
        if (ab === 5) return ty > 0 ? M[4] : K;
        if (ab <= 1) return ab === 0 ? M[14] : M[13]; // cool teal geothermal feed pipe
        return ab === 3 ? M[10] : M[8];
      }
      if (ty >= -9 && ty < -5) return M[0]; // subtle cast shadow south of feed pipe
      // Vertical recessed dark spine channel north & south of turbine
      if (u <= 6) {
        if (u === 6) return x < 135 ? M[0] : M[3];
        if (u <= 2) return mod(y, 8) < 2 ? M[1] : K;
        return M[0];
      }
      // Subtle recessed dark basalt-slag inspection trenches along the inner west & east edges of north bay
      if (u >= 54 && u <= 69 && y >= 220 && y <= 348) {
        const inW = u === 69, inE = u === 54, inN = y === 348, inS = y === 220;
        if (inW || inE || inN || inS) return ((x < 135 ? inW : inE) || inN) ? K : M[3];
        return mod(y, 12) < 2 ? M[2] : sampleShoreCrustMacro(x, y);
      }
      // Calm dark beveled steel deck panel grid (32x32)
      const gx = mod(u - 7, 32);
      const gy = mod(y - 204, 32);
      if (gx === 0 || gy === 0) return M[0];
      if (gx === 1 || gy === 31) return M[2];
      return M[1];
    }

    // 6. South Foundry Bay (y in [12..175]): ASYMMETRIC!
    //    - WEST (x 66..129, y 28..155): recessed 64x128 dual magma-grate foundry pit (100% solid!)
    //    - EAST (x 141..204, y 28..155): stepped armored vault apron — scorched plate (north) + thermal intake vent (south)
    if (x >= 66 && x < 130 && y >= 28 && y < 156) {
      const ly = y >= 92 ? y - 92 : y - 28;
      const gCode = sampleStampBox(STAMPS.arena_grate, x, ly, 66, 0);
      if (gCode) return gCode;
    }
    // Recessed chamfered steel pit curb framing the west magma-grate bay
    if (x >= 64 && x <= 131 && y >= 26 && y <= 157) {
      const isN = y >= 156, isS = y <= 27, isW = x <= 65, isE = x >= 130;
      if (isN || isW) return (y === 157 || x === 64) ? K : M[0];
      if (isS || isE) return (y === 26 || x === 131) ? M[4] : M[3];
    }
    if (x >= 141 && x < 205 && y >= 28 && y < 156) {
      if (y >= 92) {
        const sCode = sampleStampBox(STAMPS.arena_scorch, x, y - 92, 141, 0);
        if (sCode) return sCode;
      } else {
        const vCode = sampleStampBox(STAMPS.arena_vent, x, y - 28, 141, 0);
        if (vCode) return vCode;
      }
    }
    // Raised armored curb + 3 px SE cast shadow framing the east scorched/vent apron
    if (x >= 139 && x <= 207 && y >= 24 && y <= 157) {
      const isN = y >= 156, isS = y <= 27, isW = x <= 140, isE = x >= 205;
      if (isN || isW) return (y === 157 || x === 139) ? M[4] : M[3];
      if (isS || isE) return (y <= 25 || x >= 206) ? K : M[0];
    }
    // Narrow dark spine channel separating west grate pit & east armored apron
    if (u <= 3) return u === 0 ? (mod(y, 12) < 3 ? M[9] : K) : M[0];
    // Cast shadow from west treadway wall falling 3 px east into the inner vault
    if (x >= 62 && x <= 64) return x === 62 ? K : M[0];
    // Calm dark beveled steel floor surrounding the bays
    const gx = mod(u - 4, 32);
    const gy = mod(y - 12, 32);
    if (gx === 0 || gy === 0) return M[0];
    if (gx === 1 || gy === 31) return M[2];
    return M[1];
  }

  function extraction(x, y, edge, boss, ch) {
    if (boss) return pressureVault(x, y);

    const abut = gantryAbutment(x, y, x < 135);
    if (abut !== null) return abut;

    const u = Math.abs(x - 135);
    const rib = y % 64;
    if (edge < 4) return [M[9], M[11], M[4], K][edge];
    if (edge < 18) {
      if (y % 24 < 4) return [K, M[3], M[5], M[6]][y % 24];
      return [K, M[8], M[10], M[12], M[11], M[9], M[8]][(edge - 4) % 7];
    }
    if (edge < 22) return [K, M[2], M[4], M[1]][edge - 18];

    // Staggered PixelLab armored vent & magma-grate plates snapped cleanly to the 64x64 bolted deck grid
    for (const [id, x0, y0] of ch.deckStamps) {
      if (x >= x0 - 1 && x <= x0 + 64 && y >= y0 - 1 && y <= y0 + 64) {
        const sc = sampleStampBox(STAMPS[id], x, y, x0, y0);
        if (sc) return sc;
        return (x === x0 - 1 || y === y0 + 64) ? K : M[4];
      }
    }

    if (rib < 4) return [K, M[0], M[3], M[4]][rib];
    if (u < 12) return u < 8 ? (y % 5 < 2 ? M[1] : M[0]) : [M[3], M[5], M[2], K][u - 8];
    if (u === 14 && y % 24 < 9) return M[12];

    // Tile our 64x64 slag-stained armored vault plate across the heat_exchangers work deck
    const px = mod(x < 135 ? 123 - x : x - 147, 64);
    const py = mod(y, 64);
    return sampleStampBox(STAMPS.arena_scorch, px, py, 0, 0) || M[2];
  }

  function pixel(x, localY, ch, solid) {
    const height = ch.rows * TILE;
    const y = mod(localY, height);
    const edge = Math.min(x - S7_SLAG_LEFT_MAX_X, S7_SLAG_RIGHT_MIN_X - x) - 1;
    if (!solid) {
      // Cast dark recessed shadow directly beneath each world-aligned slag_gantry span.
      const isWest = x <= S7_SLAG_LEFT_MAX_X;
      const cy = isWest ? S7_GANTRY_OFFSET_Y : S7_GANTRY_OFFSET_Y + S7_GANTRY_SPACING_Y;
      if (Math.abs(y - cy) <= 14) return CODE.DEEP_SH;
      if (edge >= -2) return CODE.SHELF_SH;
      if (edge >= -4) return CODE.DEEP_SH;
      return CODE.DEEP;
    }
    const { joint, works, boss } = ch;
    // Transverse ceramic expansion joint, bolted treads and heat pipes.
    if (joint || (works && !boss && y % 384 >= 352)) {
      const v = y % 32;
      if (v < 6 || v > 27) return [K, M[0], M[1], M[2], M[3], M[5]][Math.min(v, 31 - v)];
      if (x % 32 < 6) return x % 32 === 0 ? K : v % 8 === 0 ? M[6] : M[3];
      if (v < 18) return [M[8], M[9], M[10], M[12], M[11], K][v % 6];
      return v === 26 ? M[5] : v === 22 && x % 8 < 2 ? M[1] : M[3];
    }
    if (works) return extraction(x, y, edge, boss, ch);
    return basalt(x, y, edge, height, ch);
  }

  const joint = { id: 'heat_shield', rows: 2, joint: true, sample, southSeam: sample, northSeam: sample, landmarks: null };
  const vaultSeam = { id: 'vault_seam', rows: 2, joint: true, sample: bossSample, southSeam: sample, northSeam: bossSample, landmarks: null };
  const chunks = [
    {
      id: 'obsidian_shelf', rows: 48, loop: true, worldOriginY: 0, sample,
      // Positioned cleanly clear of bays landmarks (geothermal_vent@52,122, caldera_fissure@166,260, basalt_monolith@50,409, seismic_tower@168,553, coolant_silo@52,694)
      craterStamps: [
        ['crater_2', 152, 108],
        ['crater_0', 112, 298],
        ['crater_2', 154, 466],
        ['crater_3', 166, 668],
      ],
      landmarks: bays(['geothermal_vent', 'caldera_fissure', 'basalt_monolith', 'seismic_tower', 'coolant_silo'], 144, 78, 192, 24),
    },
    {
      id: 'rift', rows: 48, loop: true, worldOriginY: 0, sample,
      // Distinct active ember-vent & scoria crater rhythm, clear of bays landmarks
      craterStamps: [
        ['crater_1', 158, 96],
        ['crater_3', 102, 212],
        ['crater_0', 142, 396],
        ['crater_1', 120, 566],
        ['crater_3', 178, 690],
      ],
      // W2C: the rift's 3 repeat bays now carry the PixelLab volcanic set-pieces (obsidian_pylon, ash_collector, magma_turbine)
      landmarks: bays(['slag_crucible', 'obsidian_pylon', 'ash_collector', 'lava_crane', 'magma_turbine'], 144, 78, 192, 24),
    },
    joint,
    vaultSeam,
    {
      id: 'heat_exchangers', rows: 48, loop: true, worldOriginY: 0, works: true, sample,
      // 64x64 deck plates snapped to the 64x64 deck grid on bays opposite landmarks (x0, y0 = bottom-left in worldY-north)
      deckStamps: [
        ['arena_vent', 147, 64],
        ['arena_grate', 60, 192],
        ['arena_vent', 147, 384],
        ['arena_grate', 60, 512],
        ['arena_vent', 147, 640],
      ],
      landmarks: bays(['coolant_silo', 'pipe_manifold', 'slag_crucible', 'magma_sluice', 'slag_kiln'], 140, 88, 182, 36),
    },
    { id: 'pressure_vault', rows: 24, loop: true, works: true, boss: true, sample: bossSample, landmarks: null },
  ];
  // World-anchored 48-row (768 px = 2x384 px) chunks lock every basalt/steel abutment 1:1 to slag_gantry spans.
  const segments = [
    { filler: 'obsidian_shelf', fillerMode: 'world' },
    { filler: 'obsidian_shelf', fillerMode: 'world' },
    { filler: 'rift', fillerMode: 'world', body: 'heat_shield', bodyMode: 'replace' },
    { filler: 'rift', fillerMode: 'world' },
    { filler: 'rift', fillerMode: 'world' },
    { filler: 'heat_exchangers', fillerMode: 'world', body: 'heat_shield', bodyMode: 'replace' },
    { filler: 'heat_exchangers', fillerMode: 'world' },
    { filler: 'pressure_vault', fillerMode: 'segment', seam: 'vault_seam', suppressBridges: true },
  ];
  return hardCoast({
    texture: rock, water: { roles: rolesFromRamp(sea), weave: 'molten', layers: { zones: moltenZones } },
    landmarks: { pack: 'assets/sprites/core_s7-landmarks', spritePrefix: 'v8p_lm_cs7_' },
    chunks, segments, pixel,
  });
}

// A physical cross-beam masks arbitrary cuts through the previous elastic act.
export function chunksForSegments(fillers, seam) {
  return fillers.map((filler, i) => i < 2
    ? { filler, fillerMode: 'world' }
    : { filler, fillerMode: 'segment', seam });
}
