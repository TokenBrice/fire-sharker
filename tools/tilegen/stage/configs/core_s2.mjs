// Core Sector 2 ("Azure Armada", sec_2_azure_armada) stage tile config (plan §5.3, report G P1-3, task b1).
// Rasterises the live `Sector2OceanField` analytic terrain (`sampleSurfaceAtWorld` and `sampleNavalLandmarkAtWorld`)
// into 4 stitched chunks sharing one coded tileset:
//   - `ocean_loop`    (105 rows = 1680 px, worldOriginY: 96, loop: true): 4 × 420 px bridge/atoll cycle (open cobalt sea,
//                      breakwater piers, bridgehead caissons, sunlit flanking sand atolls, moored jetties).
//   - `seg1_atoll`    (18 rows = 288 px, worldOriginY: 6): Seg 1 sunlit volcanic sand atolls + emerald palm scrub & pads.
//   - `seg3_drydock`  (18 rows = 288 px, worldOriginY: 6): Seg 3 armored naval drydock sea-forts + slipways & crane rails.
//   - `seg5_fortress` (18 rows = 288 px, worldOriginY: 6): Seg 5 heavy shadowed sea-fortress bastions + casemates.
// Build: `node tools/tilegen/stage/build.mjs core_s2 [--preview <dir>] [--check]`.
import {
  S2_ISLAND_OFFSET_END_Y,
  S2_ISLAND_OFFSET_START_Y,
  S2_LEFT_ISLAND_MAX_X,
  S2_LEFT_ISLAND_MIN_X,
  S2_RIGHT_ISLAND_MAX_X,
  S2_RIGHT_ISLAND_MIN_X,
  Sector2OceanField,
  collectNavalLandmarksAtWorldY,
  sampleNavalLandmarkAtWorld,
} from '../../../../src/render/terrain/sector2Ocean.ts';
import { ORIGIN_X } from '../../../../src/render/terrain/stageTiles/geometry.ts';
import { concreteSlab, quadUpper, seaQuay } from '../coded.mjs';
import { hash } from '../lattice.mjs';
import { loadNb3MacroTiles } from '../nb3_sea_build.mjs';
import { CODE, rolesFromRamp } from '../sea.mjs';

export const mode = 'core';
export const stage = 'core_s2';
export const sectorId = 'sec_2_azure_armada';
export const palette = { file: 'assets/palettes/core_s2.json', order: ['sea', 'atoll', 'fort'] };

/** Lattice materials (ids = index). */
export const materials = ['DEEP', 'SAND', 'SCRUB', 'ROCK', 'FORT'];
const [DEEP, SAND, SCRUB, ROCK, FORT] = materials.map((_, i) => i);

const K_WATER = 0;
const K_TURF = 2;
const K_CONCRETE = 4;
const T = 16;

// ── Coded 16×16 tile builders (zero value noise, <= 10% dither, crisp top-left light + hard SE shadows) ──────────

function organicUpper(mask, x, y, r = 6.5) {
  return quadUpper(mask, x, y, r);
}

function edgeDist(fn, mask, x, y, max) {
  let best = 99;
  let sx = 0;
  let sy = 0;
  for (let dy = -max; dy <= max; dy++) {
    for (let dx = -max; dx <= max; dx++) {
      if (fn(mask, x + dx, y + dy)) continue;
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      if (d < best || (d === best && dx + dy > sx + sy)) { best = d; sx = dx; sy = dy; }
    }
  }
  return { d: best, sx, sy };
}

/** Sunlit golden-coral beach sand with calm flat body and sparse wind-ripple strokes (3 variants). */
function sandBase(A, variant) {
  const t = new Uint8Array(256).fill(A[3]);
  const strokes = [
    [[2, 4, 6], [9, 11, 5]],
    [[4, 2, 5], [1, 9, 4], [10, 13, 4]],
    [[3, 7, 5], [8, 3, 4]],
  ][variant] ?? [];
  for (const [x0, y0, len] of strokes) {
    for (let k = 0; k < len; k++) {
      const x = (x0 + k) & 15;
      const y = (y0 + (k >= 3 ? 1 : 0)) & 15;
      t[y * T + x] = A[4];
      if (y + 1 < T) t[(y + 1) * T + x] = A[2];
    }
  }
  if (variant === 1) { t[13 * T + 4] = A[2]; t[6 * T + 13] = A[4]; }
  return t;
}

/** Rich dark-emerald coastal scrub / palm-crown canopy tile (layered circular boughs, top-left lit). */
function scrubBase(A, variant) {
  const t = new Uint8Array(256).fill(A[6]);
  const lobes = [
    [[4, 4, 4.4], [11, 5, 4.0], [7, 11, 4.4], [14, 12, 3.6], [1, 13, 3.4]],
    [[3, 6, 4.2], [10, 3, 4.3], [13, 10, 4.2], [6, 13, 4.0], [1, 1, 3.4]],
    [[5, 3, 4.5], [12, 7, 4.1], [4, 11, 4.2], [11, 14, 3.8], [15, 2, 3.2]],
  ][variant] ?? [];
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      let best = -1;
      let lit = 0;
      for (const [cx, cy, r] of lobes) {
        for (const ox of [-16, 0, 16]) {
          for (const oy of [-16, 0, 16]) {
            const dx = x - (cx + ox);
            const dy = y - (cy + oy);
            const d = Math.hypot(dx, dy);
            if (d <= r) {
              const depth = 1 - d / r;
              if (depth > best) { best = depth; lit = (-dx - dy) / (r * 1.414); }
            }
          }
        }
      }
      if (best < 0) t[y * T + x] = A[5];
      else if (best > 0.48 && lit > 0.12) t[y * T + x] = A[9];
      else if (lit > -0.05 && best > 0.22) t[y * T + x] = A[8];
      else if (lit > -0.45) t[y * T + x] = A[7];
      else t[y * T + x] = A[6];
    }
  }
  return t;
}

/** Faceted volcanic basalt rock terrace (chunky ledges, bright NW rim, dark SE cliff crevice). */
function rockBase(A, variant) {
  const t = new Uint8Array(256).fill(A[11]);
  const facets = variant === 0
    ? [[2, 2, 7, 7], [9, 3, 14, 8], [3, 9, 10, 14], [11, 10, 15, 15]]
    : [[1, 3, 8, 9], [9, 1, 14, 7], [4, 10, 12, 15], [12, 8, 15, 14]];
  for (const [x0, y0, x1, y1] of facets) {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (x === x0 || y === y0) t[y * T + x] = A[13];
        else if (x === x1 || y === y1) t[y * T + x] = A[10];
        else t[y * T + x] = A[12];
      }
    }
  }
  return t;
}

function wangSeaSand(sandTile, mask) {
  const t = new Uint8Array(256).fill(CODE.DEEP);
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      if (organicUpper(mask, x, y, 6.5)) t[y * T + x] = sandTile[y * T + x];
    }
  }
  return t;
}

function wangSandScrub(A, sandTile, scrubTile, mask) {
  const t = sandTile.slice();
  const up = (x, y) => organicUpper(mask, x, y, 4.5);
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const p = y * T + x;
      if (up(x, y)) {
        const { d, sx, sy } = edgeDist(up, mask, x, y, 2);
        if (d === 1 && sx + sy > 0) t[p] = A[5];
        else if (d === 1 && sx + sy < 0) t[p] = A[9];
        else t[p] = scrubTile[p];
      } else if (up(x - 1, y - 1) || up(x - 2, y - 2) || up(x - 3, y - 3)) {
        t[p] = up(x - 1, y - 1) ? A[1] : A[2];
      }
    }
  }
  return t;
}

function wangSandRock(A, sandTile, rockTile, mask) {
  const t = sandTile.slice();
  const up = (x, y) => organicUpper(mask, x, y, 4.0);
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const p = y * T + x;
      if (up(x, y)) {
        const { d, sx, sy } = edgeDist(up, mask, x, y, 2);
        if (d === 1 && sx + sy > 0) t[p] = A[10];
        else if (d === 2 && sx + sy > 0) t[p] = A[11];
        else if (d === 1) t[p] = A[13];
        else t[p] = rockTile[p];
      } else if (up(x - 1, y - 1) || up(x - 2, y - 2) || up(x - 3, y - 3)) {
        t[p] = A[1];
      }
    }
  }
  return t;
}

function wangGroundFort(paving, mask, lowerTile, shadowCode, deepShadowCode) {
  const t = lowerTile.slice();
  const slab = concreteSlab(paving, 0, false, false);
  const up = (x, y) => quadUpper(mask, x, y, 2.5);
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const p = y * T + x;
      if (up(x, y)) {
        const { d, sx, sy } = edgeDist(up, mask, x, y, 2);
        if (d === 1 && sx + sy > 0) t[p] = paving.wall;
        else if (d === 2 && sx + sy > 0) t[p] = paving.face;
        else if (d === 1) t[p] = paving.kerbLit;
        else if (d === 2 && sx + sy < 0) t[p] = paving.lip;
        else t[p] = slab[p];
      } else if (up(x - 1, y - 1) || up(x - 2, y - 2) || up(x - 3, y - 3)) {
        t[p] = up(x - 1, y - 1) ? deepShadowCode : shadowCode;
      }
    }
  }
  return t;
}

/** Deep Sea -> Shadowed Armored Sea-Fort Seawall (bright NW coping, tall shaded SE wall, 6 px hard cast water shadow). */
function wangSeaFort(paving, mask) {
  const t = seaQuay(paving, mask, CODE);
  const up = (x, y) => quadUpper(mask, x, y, 2.5);
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const p = y * T + x;
      if (up(x, y)) {
        const { d, sx, sy } = edgeDist(up, mask, x, y, 3);
        if (d === 1 && sx + sy > 0) t[p] = paving.wall;
        else if (d === 2 && sx + sy > 0) t[p] = paving.recess;
        else if (d === 3 && sx + sy > 0) t[p] = paving.face;
        else if (d === 1) t[p] = paving.kerbLit;
        else if (d === 2 && sx + sy < 0) t[p] = paving.lip;
      } else if (t[p] === CODE.DEEP) {
        if (up(x - 6, y - 6) || up(x - 5, y - 5)) t[p] = CODE.DEEP_SH;
      }
    }
  }
  return t;
}

// ── Analytic Sector 2 chunk samplers (calling the REAL Sector2OceanField!) ───────────────────────────────────────

/** Island-only sampler for segments 1, 3, 5 (anchored at transitionWorldY = 0; worldOriginY = 6 aligns +30 to tile midpoint!). */
function makeIslandChunkSampler(segIndex) {
  const field = new Sector2OceanField('sec_2_azure_armada');
  field.observeTimeline('sec_2_azure_armada', segIndex, 0);
  return (x, worldY) => {
    if (worldY < S2_ISLAND_OFFSET_START_Y || worldY > S2_ISLAND_OFFSET_END_Y) return K_WATER;
    const inLeft = x >= S2_LEFT_ISLAND_MIN_X && x <= S2_LEFT_ISLAND_MAX_X;
    const inRight = x >= S2_RIGHT_ISLAND_MIN_X && x <= S2_RIGHT_ISLAND_MAX_X;
    if (!inLeft && !inRight) return K_WATER;
    const surf = field.sampleSurfaceAtWorld(x, worldY);
    if (surf === 'concrete') return K_CONCRETE;
    if (surf === 'turf') return K_TURF;
    return K_WATER;
  };
}

/** World-periodic open ocean + flanking naval piers, caissons, atolls & jetties (period 1680 px = 105 tile rows). */
function oceanLoopSampler(x, worldY) {
  const hit = sampleNavalLandmarkAtWorld(x, worldY);
  if (!hit) return K_WATER;
  // Caissons are 8 px wide ([75..83] / [187..195]), painted pixel-exact in landPass so they never fight the 16 px grid!
  if (hit.kind === 'caisson') return K_WATER;
  return hit.surface === 'concrete' ? K_CONCRETE : K_TURF;
}

// Exact Sector 2 island ground spawn coordinates (chunk worldOriginY = 6 -> localY = worldY - 6)
const ISLAND_ORIGIN_Y = 6;
const SEG1_SPAWNS = [
  { id: 'coastal_battery', x: 270 * 0.16, y: 45 - ISLAND_ORIGIN_Y },
  { id: 'coastal_battery', x: 270 * 0.84, y: 85 - ISLAND_ORIGIN_Y },
  { id: 'destructible_hangar', x: 270 * 0.81, y: 120 - ISLAND_ORIGIN_Y },
  { id: 'fuel_depot', x: 270 * 0.17, y: 140 - ISLAND_ORIGIN_Y },
  { id: 'fuel_depot', x: 270 * 0.83, y: 185 - ISLAND_ORIGIN_Y },
];
const SEG3_SPAWNS = [
  { id: 'coastal_battery', x: 270 * 0.17, y: 40 - ISLAND_ORIGIN_Y },
  { id: 'coastal_battery', x: 270 * 0.83, y: 95 - ISLAND_ORIGIN_Y },
  { id: 'bomb_depot', x: 270 * 0.15, y: 165 - ISLAND_ORIGIN_Y },
  { id: 'fuel_depot', x: 270 * 0.84, y: 195 - ISLAND_ORIGIN_Y },
];
const SEG5_SPAWNS = [
  { id: 'coastal_battery', x: 270 * 0.16, y: 40 - ISLAND_ORIGIN_Y },
  { id: 'coastal_battery', x: 270 * 0.84, y: 90 - ISLAND_ORIGIN_Y },
  { id: 'fuel_depot', x: 270 * 0.18, y: 155 - ISLAND_ORIGIN_Y },
  { id: 'destructible_hangar', x: 270 * 0.82, y: 200 - ISLAND_ORIGIN_Y },
];

function islandCheckPoints(spawns) {
  const pts = spawns.map((s) => ({ x: s.x, y: s.y, kind: K_CONCRETE, water: false }));
  for (let y = 8; y < 288; y += 16) {
    for (let x = 90; x <= 180; x += 15) pts.push({ x, y, kind: K_WATER, water: true });
  }
  for (let wy = 34; wy <= 234; wy += 20) {
    for (const x of [30, 44, 58, 212, 226, 240]) pts.push({ x, y: wy - ISLAND_ORIGIN_Y, kind: K_TURF, water: false });
  }
  return pts;
}

function oceanLoopCheckPoints() {
  const pts = [];
  for (let localY = 8; localY < 105 * 16; localY += 16) {
    for (let x = 90; x <= 180; x += 15) pts.push({ x, y: localY, kind: K_WATER, water: true });
  }
  for (let slot = 0; slot < 4; slot++) {
    const localY = 390 + slot * 420 - 96;
    if ((slot & 1) === 0) {
      pts.push({ x: 24, y: localY, kind: K_CONCRETE, water: false });
    } else {
      pts.push({ x: 245, y: localY, kind: K_CONCRETE, water: false });
    }
  }
  return pts;
}

const OCEAN_BRIDGE_EXCLUSIONS = [0, 1, 2, 3].flatMap((slot) => {
  const localY = 390 + slot * 420 - 96;
  const bx = (slot & 1) === 0 ? 64 : 206;
  return [{ id: 'sea_causeway', x: bx, y: localY }, { id: 'sea_causeway_pier', x: (slot & 1) === 0 ? 34 : 236, y: localY }];
});

/** Paint an organic multi-lobe coastal scrub canopy cluster with hard 45-deg SE cast shadow (strictly on sand). */
function paintScrubCluster(r, W, H, cx, cR, lobes, A, isSandPx) {
  // 1. Cast shadow (+3, -3 in R because R grows north = screen up!)
  for (const [ox, oy, rad] of lobes) {
    const x0 = Math.floor(cx + ox + 3 - rad);
    const x1 = Math.ceil(cx + ox + 3 + rad);
    const r0 = Math.floor(cR + oy - 3 - rad);
    const r1 = Math.ceil(cR + oy - 3 + rad);
    for (let R = r0; R <= r1; R++) {
      for (let px = x0; px <= x1; px++) {
        if (px < 0 || px >= W || R < 0 || R >= H) continue;
        const d = Math.hypot(px - (cx + ox + 3), R - (cR + oy - 3));
        if (d <= rad && isSandPx(r[R * W + px])) r[R * W + px] = d <= rad * 0.72 ? A[1] : A[2];
      }
    }
  }
  // 2. Layered canopy domes (light top-left = -dx, +dR since R grows north!)
  for (const [ox, oy, rad] of lobes) {
    const x0 = Math.floor(cx + ox - rad);
    const x1 = Math.ceil(cx + ox + rad);
    const r0 = Math.floor(cR + oy - rad);
    const r1 = Math.ceil(cR + oy + rad);
    for (let R = r0; R <= r1; R++) {
      for (let px = x0; px <= x1; px++) {
        if (px < 0 || px >= W || R < 0 || R >= H) continue;
        if (!isSandPx(r[R * W + px]) && !(r[R * W + px] >= A[5] && r[R * W + px] <= A[9])) continue;
        const dx = px - (cx + ox);
        const dR = R - (cR + oy);
        const d = Math.hypot(dx, dR);
        if (d > rad) continue;
        const depth = 1 - d / rad;
        const lit = (-dx + dR) / (rad * 1.414);
        let c = A[7];
        if (d > rad - 1.15 && lit < -0.1) c = A[5]; // shadow-side dark rim
        else if (depth > 0.42 && lit > 0.12) c = A[9]; // sunlit top-left crown highlight
        else if (lit > -0.05 && depth > 0.16) c = A[8]; // sunlit mid green
        else if (lit < -0.38) c = A[6]; // deep crown shadow
        r[R * W + px] = c;
      }
    }
  }
}

/** Paint a small weathered volcanic basalt boulder outcrop with crisp NW highlight & SE cast shadow (strictly on sand). */
function paintRockBoulder(r, W, H, cx, cR, rx, ry, A, isSandPx) {
  for (let dR = -ry - 3; dR <= ry + 1; dR++) {
    for (let dx = -rx - 1; dx <= rx + 3; dx++) {
      const px = cx + dx;
      const R = cR + dR;
      if (px < 0 || px >= W || R < 0 || R >= H) continue;
      if (!isSandPx(r[R * W + px])) continue;
      const dSh = Math.hypot((dx - 2) / rx, (dR + 2) / ry);
      if (dSh <= 1.0) r[R * W + px] = A[1];
    }
  }
  for (let dR = -ry; dR <= ry; dR++) {
    for (let dx = -rx; dx <= rx; dx++) {
      const px = cx + dx;
      const R = cR + dR;
      if (px < 0 || px >= W || R < 0 || R >= H) continue;
      if (!isSandPx(r[R * W + px]) && !(r[R * W + px] >= A[10] && r[R * W + px] <= A[13])) continue;
      const d = Math.hypot(dx / rx, dR / ry);
      if (d > 1.0) continue;
      const lit = (-dx / rx + dR / ry) * 0.7;
      if (d > 0.78 && lit < -0.1) r[R * W + px] = A[10];
      else if (d > 0.65 && lit > 0.25) r[R * W + px] = A[13];
      else if (lit > -0.1) r[R * W + px] = A[12];
      else r[R * W + px] = A[11];
    }
  }
}

export function define({ P }) {
  const { K } = P;
  const S = P.ramps.sea;
  const A = P.ramps.atoll; // [0..4] sand (S0..S4), [5..9] scrub (V0..V4), [10..13] rock (R0..R3)
  const F = P.ramps.fort; // [0..5] concrete/slate (C0..C5), [6..9] oxide/iron (M0..M3)

  const isSand = (c) => c === K || (c >= A[0] && c <= A[4]);
  const isPureSand = (c) => c >= A[1] && c <= A[4];
  const isFortDeck = (c) => c >= F[0] && c <= F[5];
  const paving = {
    slab: F[3],
    joint: F[2],
    asphalt: F[2],
    patch: F[1],
    paint: F[5],
    shoulder: F[1],
    kerbLit: F[5],
    kerbDark: F[1],
    lip: F[4],
    face: F[1],
    recess: F[0],
    wall: K,
  };

  const lockShippingLane = (x) => x >= 87 && x <= 183;
  const mod = (a, n) => ((a % n) + n) % n;
  const sandMac = loadNb3MacroTiles('nb3_atoll_sand', [A[2], A[3], A[4]]);
  const scrubMac = loadNb3MacroTiles('nb3_atoll_scrub', [A[5], A[6], A[7], A[8], A[9]]);
  const rockMac = loadNb3MacroTiles('nb3_atoll_rock', [A[10], A[11], A[12], A[13]]);

  return {
    kit: null,
    water: {
      material: DEEP,
      roles: rolesFromRamp(S),
      weave: 'nb3_ocean',
      beach: { isSand, fill: A[3], wet: [A[0], A[1]] },
      hardEdgeTiles: /^(sea_fort|fort_)/,
      // Keep deep Prussian trench patches (darkT: 0.62) and disable bright open-ocean reef puddles (reefT: 0.99)
      coast: { shelfMin: 14, shelfSpan: 7, foamR: 3.4, darkT: 0.62, reefT: 0.99 },
      glint: ['D4', 'D5', 'F1'],
    },
    semantic: {
      waterKind: K_WATER,
      classOf: (k) => (k === K_CONCRETE ? K_CONCRETE : K_TURF),
      defaultClass: K_TURF,
      smoothR: 0,
    },
    material(ctx) {
      const { i, j, k, wd, chunk, x, worldY } = ctx;
      if (chunk.id === 'seg3_drydock' || chunk.id === 'seg5_fortress') {
        return FORT;
      }
      if (chunk.id === 'seg1_atoll') {
        // Seg 1 volcanic atolls: sunlit sand body + landPass paints crisp aligned pads & lush palm-scrub clusters!
        return SAND;
      }
      // ocean_loop: piers/caissons/jetties stay pure FORT; atolls stay sunlit SAND (+ scrub/rock painted in landPass)
      const nearBoxes = collectNavalLandmarksAtWorldY(worldY, 16);
      const nearStructure = nearBoxes.some((b) => b.kind !== 'atoll' && x >= b.minX - 16 && x <= b.maxX + 16);
      if (nearStructure) return FORT;
      if (wd === 1) return SAND;
      return hash(i, j, 29) < 0.35 ? SCRUB : SAND;
    },
    repair(a, b) {
      if (a === SCRUB && (b === DEEP || b === ROCK || b === FORT)) return SAND;
      if (a === ROCK && (b === DEEP || b === SCRUB || b === FORT)) return SAND;
      return undefined;
    },
    bases: () => ({
      [DEEP]: [['sea', new Uint8Array(256).fill(CODE.DEEP)]],
      [SAND]: sandMac.tiles9.map((t, k) => [`sand_m${k}`, t]),
      [SCRUB]: scrubMac.tiles9.map((t, k) => [`scrub_m${k}`, t]),
      [ROCK]: rockMac.tiles9.map((t, k) => [`rock_m${k}`, t]),
      [FORT]: [0, 1, 2].flatMap((v) =>
        [0, 1, 2, 3].map((k) => [`fort_v${v}_${k}`, concreteSlab(paving, v, (k & 2) !== 0, (k & 1) !== 0)]),
      ),
    }),
    transitions: [
      { lo: DEEP, up: SAND, name: 'sea_sand', make: (m) => wangSeaSand(sandMac.tiles9[m % 9], m) },
      { lo: SAND, up: SCRUB, name: 'sand_scrub', make: (m) => wangSandScrub(A, sandMac.tiles9[m % 9], scrubMac.tiles9[m % 9], m) },
      { lo: SAND, up: ROCK, name: 'sand_rock', make: (m) => wangSandRock(A, sandMac.tiles9[m % 9], rockMac.tiles9[m % 9], m) },
      { lo: SAND, up: FORT, name: 'sand_fort', make: (m) => wangGroundFort(paving, m, sandMac.tiles9[m % 9], A[2], A[1]) },
      { lo: DEEP, up: FORT, name: 'sea_fort', make: (m) => wangSeaFort(paving, m) },
    ],
    pickBase(m, ids, i, j) {
      if (m === SAND || m === SCRUB || m === ROCK) {
        return ids[mod(-j, 3) * 3 + mod(i, 3)];
      }
      if (m === FORT) {
        const stain = hash(i, j, 44) < 0.72 ? 0 : 1 + Math.floor(hash(i, j, 45) * 2);
        return ids[stain * 4 + ((i & 1) === 0 ? 2 : 0) + ((j & 1) === 1 ? 1 : 0)];
      }
      return ids[Math.floor(hash(i, j, 40 + m) * ids.length)];
    },
    /** Per-act architectural raster detailing (strictly inside solid land; never flips water/solid). */
    landPass(r, W, H, { chunk, sea, worldYOfR, landmarks }) {
      chunk._landmarks = landmarks;
      let painted = 0;
      const putLand = (px, R, code) => {
        if (px < 0 || px >= W || R < 0 || R >= H) return;
        const p = R * W + px;
        if (sea.isSeaCode(r[p])) return;
        r[p] = code;
        painted++;
      };

      // ── 1. Seg 1 / Seg 3 / Seg 5 coastal islands ─────────────────────────────────────────────────────────────
      if (chunk.id === 'seg1_atoll' || chunk.id === 'seg3_drydock' || chunk.id === 'seg5_fortress') {
        const isAtoll = chunk.id === 'seg1_atoll';
        const isDrydock = chunk.id === 'seg3_drydock';
        const isFortress = chunk.id === 'seg5_fortress';
        const islands = [
          { minX: S2_LEFT_ISLAND_MIN_X, maxX: S2_LEFT_ISLAND_MAX_X, side: 0 },
          { minX: S2_RIGHT_ISLAND_MIN_X, maxX: S2_RIGHT_ISLAND_MAX_X, side: 1 },
        ];
        const height = S2_ISLAND_OFFSET_END_Y - S2_ISLAND_OFFSET_START_Y; // 210

        // Seg 5 fortress uses darker weathered battleship-slate deck (F[2] instead of F[3]) so it feels heavy & shadowed!
        if (isFortress) {
          for (let R = 0; R < H; R++) {
            for (let px = 0; px < W; px++) {
              const p = R * W + px;
              if (r[p] === F[3]) r[p] = F[2];
              else if (r[p] === F[2]) r[p] = F[1];
            }
          }
        }

        // Measure actual solid tile bounds of each island so parapets/buttresses hug the real seawall edge!
        const islBounds = islands.map((isl) => {
          let xMin = 999, xMax = -1, rMin = 9999, rMax = -1;
          for (let R = 0; R < H; R++) {
            for (let lx = isl.minX - 12; lx <= isl.maxX + 12; lx++) {
              const px = lx - ORIGIN_X;
              if (px < 0 || px >= W || sea.isSeaCode(r[R * W + px])) continue;
              if (lx < xMin) xMin = lx;
              if (lx > xMax) xMax = lx;
              if (R < rMin) rMin = R;
              if (R > rMax) rMax = R;
            }
          }
          return { ...isl, xMin, xMax, rMin, rMax };
        });

        for (let R = 0; R < H; R++) {
          const wy = worldYOfR(R);
          const localY = wy - S2_ISLAND_OFFSET_START_Y;
          for (const isl of islBounds) {
            if (R < isl.rMin || R > isl.rMax) continue;
            for (let lx = isl.xMin; lx <= isl.xMax; lx++) {
              const px = lx - ORIGIN_X;
              const localX = lx - isl.minX;
              if (px < 0 || px >= W) continue;
              const p0 = R * W + px;
              if (sea.isSeaCode(r[p0])) continue;
              const dW = lx - isl.xMin;
              const dE = isl.xMax - lx;
              const dS = R - isl.rMin;
              const dN = isl.rMax - R;
              const edge = Math.min(dW, dE, dS, dN);

              // Connecting armored supply road spine between north & south pads (asymmetric per island on Seg 1!)
              const spineX0 = isAtoll && isl.side === 1 ? 26 : 23;
              const spineX1 = spineX0 + 8;
              if (localX >= spineX0 && localX <= spineX1 && localY >= 86 && localY <= 124) {
                const sandDriftW = isAtoll && isl.side === 0 && localY >= 99 && localY <= 108 && localX <= 26;
                if (sandDriftW) putLand(px, R, localX === 23 ? A[4] : A[3]);
                else if (localX === spineX0) putLand(px, R, F[5]);
                else if (localX === spineX1) putLand(px, R, F[0]);
                else if (localX === spineX0 + 4 && (localY & 7) < 4) putLand(px, R, isAtoll && isl.side === 0 ? F[4] : F[5]);
                else putLand(px, R, isFortress ? F[1] : F[2]);
                continue;
              }
              // Cast shadow on sand immediately right of supply spine (Seg 1)
              if (isAtoll && localX >= spineX1 + 1 && localX <= spineX1 + 3 && localY >= 84 && localY <= 122 && isPureSand(r[p0])) {
                putLand(px, R, localX === spineX1 + 1 ? A[1] : A[2]);
                continue;
              }

              // Seg 3 armored seawall buttress ribs & mooring bollards hugging the real seawall perimeter
              if (isDrydock && edge >= 2 && edge <= 6) {
                const isLitSide = dW <= 6 || dN <= 6;
                const isRib = ((dW <= 6 || dE <= 6) ? (Math.floor(R / 12) & 1) === 0 : (Math.floor(lx / 12) & 1) === 0);
                if (isRib && edge <= 4) putLand(px, R, isLitSide ? F[5] : F[0]);
                else if (edge === 5 && !isRib) putLand(px, R, F[1]);
              }
              // Seg 5 heavy sloped armored glacis parapet + gun embrasures hugging the real seawall perimeter
              if (isFortress && edge >= 2 && edge <= 8) {
                const isLitRim = dW <= 8 || dN <= 8;
                const along = (dW <= 8 || dE <= 8) ? R : lx;
                const isEmbrasure = (Math.floor(along / 14) % 3) === 0 && edge >= 3 && edge <= 6;
                if (isEmbrasure) putLand(px, R, K);
                else if (edge <= 3 && isLitRim) putLand(px, R, F[4]);
                else if (edge === 4 && isLitRim) putLand(px, R, F[3]);
                else if (edge <= 4 && !isLitRim) putLand(px, R, F[0]);
                else if (edge === 7) putLand(px, R, isLitRim ? F[5] : F[0]);
              }

              // Seg 1 concrete pad cast shadow onto surrounding sunlit golden sand (+4 px east, -4 px south)
              if (isAtoll) {
                const inNorthSh = localX >= 14 && localX <= 48 && localY >= 120 && localY <= 172;
                const inSouthSh = localX >= 14 && localX <= 48 && localY >= 30 && localY <= 82;
                const inNorth = localX >= 10 && localX <= 44 && localY >= 124 && localY <= 176;
                const inSouth = localX >= 10 && localX <= 44 && localY >= 34 && localY <= 86;
                if (!inNorth && !inSouth && (inNorthSh || inSouthSh) && isPureSand(r[p0])) {
                  putLand(px, R, A[1]);
                  continue;
                }
              }

              // Interior north & south pads (localX 10..44, localY 34..86 & 124..176)
              const inNorth = localX >= 10 && localX <= 44 && localY >= 124 && localY <= 176;
              const inSouth = localX >= 10 && localX <= 44 && localY >= 34 && localY <= 86;
              if (!inNorth && !inSouth) continue;
              const padX = localX - 10; // 0..34
              const padY = inNorth ? localY - 124 : localY - 34; // 0..52

              // Crisp raised pad curb (bright sunlit NW, deep shadowed SE)
              if (padX === 0 || padY === 52) { putLand(px, R, F[5]); continue; }
              if (padX === 34 || padY === 0) { putLand(px, R, K); continue; }
              if (padX === 1 || padY === 51) { putLand(px, R, F[4]); continue; }
              if (padX === 33 || padY === 1) { putLand(px, R, F[0]); continue; }

              if (isDrydock) {
                // Twin steel crane rails flanking recessed drydock slipway
                if (padX === 4 || padX === 30) {
                  putLand(px, R, (padY & 3) === 0 ? F[5] : F[0]);
                  continue;
                }
                // Recessed drydock slipway basin (reversed light: dark shadow on NW inner wall, lit SE inner wall)
                if (padX >= 7 && padX <= 27 && padY >= 7 && padY <= 45) {
                  const inWallN = padY >= 43;
                  const inWallW = padX <= 9;
                  const inWallS = padY <= 8;
                  const inWallE = padX >= 26;
                  if (padY >= 24 && padY <= 27) {
                    putLand(px, R, padY === 27 ? F[8] : padY === 24 ? F[6] : (padX & 3) < 2 ? F[7] : F[9]);
                  } else if (inWallN || inWallW) {
                    putLand(px, R, padY === 45 || padX === 7 ? K : F[0]);
                  } else if (inWallS || inWallE) {
                    putLand(px, R, F[4]);
                  } else {
                    const isKeelBlock = (padY % 6) === 0 && padX >= 12 && padX <= 22;
                    putLand(px, R, isKeelBlock ? F[2] : (padX <= 12 || padY >= 40) ? F[0] : F[1]);
                  }
                }
              } else if (isFortress) {
                // Heavy beveled armored sea-fortress casemate block + 5 px hard SE cast shadow on slate deck
                const inRoof = padX >= 6 && padX <= 26 && padY >= 12 && padY <= 42;
                const inShadow = !inRoof && padX >= 10 && padX <= 31 && padY >= 7 && padY <= 38;
                if (inRoof) {
                  const isNW = padX <= 8 || padY >= 40;
                  const isSE = padX >= 25 || padY <= 13;
                  const isSlot = padX >= 13 && padX <= 19 && ((padY >= 18 && padY <= 20) || (padY >= 32 && padY <= 34));
                  if (isSlot) putLand(px, R, K);
                  else if (padX === 6 || padY === 42) putLand(px, R, F[5]);
                  else if (padX === 26 || padY === 12) putLand(px, R, K);
                  else if (isNW) putLand(px, R, F[4]);
                  else if (isSE) putLand(px, R, F[0]);
                  else if (padX === 16) putLand(px, R, F[7]);
                  else putLand(px, R, F[3]);
                } else if (inShadow) {
                  putLand(px, R, F[0]);
                } else {
                  putLand(px, R, (padX % 16 === 0 || padY % 16 === 0) ? F[1] : F[2]);
                }
              } else if (isAtoll) {
                // Seg 1 concrete outpost aprons — distinct asymmetric weathering & markings on west vs east islands!
                const isJoint = padX === 17 || padY === 26;
                putLand(px, R, isJoint ? F[2] : (isl.side === 0 && padX < 8 && padY > 40 ? A[3] : F[3]));
                if (isl.side === 0) {
                  // West island: wind-drifted cargo apron (north) + single offset twin-crate pad (south)
                  if (inNorth) {
                    if (padX >= 4 && padX <= 12 && padY >= 12 && padY <= 22) {
                      putLand(px, R, (padX === 4 || padY === 22) ? F[8] : (padX === 12 || padY === 12) ? F[0] : F[7]);
                    } else if (padX >= 22 && padX <= 30 && padY >= 32 && padY <= 44) {
                      putLand(px, R, (padX === 22 || padY === 44) ? F[4] : (padX === 30 || padY === 32) ? F[1] : F[2]);
                    } else if (padX >= 14 && padX <= 20 && padY >= 6 && padY <= 46 && (padY & 7) < 4) {
                      putLand(px, R, F[4]);
                    }
                  } else {
                    const d = Math.hypot(padX - 20, padY - 34);
                    if (d >= 7.0 && d <= 8.8) putLand(px, R, padX < 20 || padY > 34 ? F[5] : F[1]);
                    else if (d < 2.6) putLand(px, R, F[7]);
                    else if (padX >= 5 && padX <= 13 && padY >= 8 && padY <= 18) {
                      putLand(px, R, (padX === 5 || padY === 18) ? F[8] : (padX === 13 || padY === 8) ? K : F[7]);
                    }
                  }
                } else {
                  // East island: circular radar-ring apron (north) + staggered dual fuel-ring pad (south)
                  if (inNorth) {
                    const d = Math.hypot(padX - 15, padY - 29);
                    if (d >= 7.5 && d <= 9.5) putLand(px, R, padX < 15 || padY > 29 ? F[5] : F[1]);
                    else if (d < 3.0) putLand(px, R, F[7]);
                    else if (padX >= 24 && padX <= 31 && padY >= 5 && padY <= 13) putLand(px, R, A[3]); // blown sand tongue
                  } else {
                    const dA = Math.hypot(padX - 14, padY - 14);
                    const dB = Math.hypot(padX - 21, padY - 38);
                    const d = Math.min(dA, dB);
                    if (d >= 5.6 && d <= 7.0) putLand(px, R, padX < 17 ? F[5] : F[1]);
                    else if (d < 5.6) putLand(px, R, padX < 17 ? F[4] : F[2]);
                  }
                }
              }
            }
          }
        }

        // Seg 1 lush emerald palm-scrub clusters & volcanic basalt outcrops — fully asymmetric per island!
        // (100% solid-preserving via isPureSand so checkPoints & water/solid parity never change.)
        if (isAtoll) {
          for (const isl of islands) {
            const cxBase = isl.minX - ORIGIN_X;
            const clusters = isl.side === 0
              ? [
                  // West island: dense sweeping SW palm grove, tall west-flank waist thicket, small SE tuft
                  { x: cxBase + 15, wy: S2_ISLAND_OFFSET_START_Y + 18, lobes: [[0, 0, 8.2], [9, 2, 6.0], [-5, 5, 5.2], [4, -5, 5.0], [14, -1, 4.4]] },
                  { x: cxBase + 10, wy: S2_ISLAND_OFFSET_START_Y + 101, lobes: [[0, 0, 7.2], [4, 7, 5.6], [-2, -6, 5.2], [5, 13, 4.2]] },
                  { x: cxBase + 44, wy: S2_ISLAND_OFFSET_START_Y + 113, lobes: [[0, 0, 5.2], [-3, -4, 4.0]] },
                  { x: cxBase + 14, wy: S2_ISLAND_OFFSET_START_Y + 189, lobes: [[0, 0, 5.8], [6, -3, 4.6]] },
                ]
              : [
                  // East island: rocky volcanic north headland, compact east-edge waist grove, sweeping SE palm hook
                  { x: cxBase + 40, wy: S2_ISLAND_OFFSET_START_Y + 16, lobes: [[0, 0, 6.4], [-7, 2, 4.8], [4, 5, 4.4]] },
                  { x: cxBase + 42, wy: S2_ISLAND_OFFSET_START_Y + 95, lobes: [[0, 0, 6.8], [-3, -6, 5.0], [3, 6, 4.6]] },
                  { x: cxBase + 12, wy: S2_ISLAND_OFFSET_START_Y + 115, lobes: [[0, 0, 4.8], [3, -4, 3.8]] },
                  { x: cxBase + 38, wy: S2_ISLAND_OFFSET_START_Y + 195, lobes: [[0, 0, 7.6], [-8, -2, 5.8], [5, -4, 4.8], [-3, 5, 4.6]] },
                  { x: cxBase + 11, wy: S2_ISLAND_OFFSET_START_Y + 186, lobes: [[0, 0, 4.6]] },
                ];
            for (const cl of clusters) {
              const rCenter = Math.round(cl.wy - chunk.worldOriginY) + 4 * T;
              paintScrubCluster(r, W, H, cl.x, rCenter, cl.lobes, A, isPureSand);
            }
            const boulders = isl.side === 0
              ? [
                  [41, 13, 6, 4], [46, 19, 4, 3], // SE boulder pair on west island
                  [39, 196, 6, 5], [32, 201, 4, 4], [45, 202, 4, 3], // rocky NE crag cluster
                  [44, 94, 4, 3], // waist channel rock
                ]
              : [
                  [13, 12, 7, 5], [21, 10, 4, 3], // rugged SW basalt shelf on east island
                  [12, 96, 5, 5], [10, 104, 4, 3], // channel-facing basalt ridge
                  [18, 200, 6, 4], [25, 196, 4, 3], // NW basalt cap
                ];
            for (const [bx, by, rx, ry] of boulders) {
              const rB = Math.round(S2_ISLAND_OFFSET_START_Y + by - chunk.worldOriginY) + 4 * T;
              paintRockBoulder(r, W, H, cxBase + bx, rB, rx, ry, A, isPureSand);
            }
          }
        }
        return { painted };
      }

      if (chunk.id === 'boss_sea') return { painted: 0 };

      // ── 2. ocean_loop: piers, pixel-exact bridgehead caissons, jetties & lush sandy atolls ──────────────────
      for (let R = 0; R < H; R++) {
        const wy = worldYOfR(R);
        const boxes = collectNavalLandmarksAtWorldY(wy, 6);
        if (boxes.length === 0) continue;
        for (const b of boxes) {
          if (b.kind === 'atoll') continue;
          const midY = Math.round((b.minY + b.maxY) * 0.5);
          const midX = Math.round((b.minX + b.maxX) * 0.5);
          if (b.kind === 'caisson') {
            // Paint crisp armored concrete caisson pylon pixel-exact at [minX..maxX] x [minY..maxY] + 4 px SE water shadow
            for (let lx = Math.floor(b.minX) - 1; lx <= Math.ceil(b.maxX) + 4; lx++) {
              const px = lx - ORIGIN_X;
              if (px < 0 || px >= W) continue;
              const inBox = lx >= b.minX && lx < b.maxX && wy >= b.minY && wy <= b.maxY;
              if (inBox) {
                const dW = lx - b.minX;
                const dE = b.maxX - 1 - lx;
                const dS = wy - b.minY;
                const dN = b.maxY - wy;
                const d = Math.hypot(lx - midX, wy - midY);
                let c = F[3];
                if (dE < 1 || dS < 1) c = K;
                else if (dE < 2 || dS < 2) c = F[0];
                else if (dW < 1 || dN < 1) c = F[5];
                else if (dW < 2 || dN < 2) c = F[4];
                else if (d <= 1.8) c = F[7];
                else if (Math.abs(d - 3.2) < 0.8) c = F[1];
                r[R * W + px] = c;
                painted++;
              } else {
                // Hard 4 px cast shadow onto water to SE (lx > maxX or wy < minY) + 1 px animated lap on lit NW edge
                const inSh = lx >= b.minX + 1 && lx <= b.maxX + 4 && wy >= b.minY - 4 && wy <= b.maxY - 1;
                const inLap = (lx === b.minX - 1 && wy >= b.minY && wy <= b.maxY) || (wy === b.maxY + 1 && lx >= b.minX && lx <= b.maxX);
                if (inSh && sea.isSeaCode(r[R * W + px])) r[R * W + px] = CODE.DEEP_SH;
                else if (inLap && r[R * W + px] === CODE.DEEP) r[R * W + px] = CODE.LAP;
              }
            }
            continue;
          }
          // Upgraded naval pier / breakwater jetty architectural detailing:
          // stepped concrete coping, mooring bollards, recessed cargo bay, crane tracks & oxide trim!
          const isPier = b.kind === 'pier';
          const isJetty = b.kind === 'jetty';
          for (let lx = Math.floor(b.minX) + 1; lx <= Math.ceil(b.maxX) - 1; lx++) {
            const px = lx - ORIGIN_X;
            const dW = lx - b.minX, dE = b.maxX - lx;
            const dS = wy - b.minY, dN = b.maxY - wy;
            if (isPier) {
              // Twin steel unloading crane rails + central supply road + corner bollards
              if (Math.abs(wy - midY) === 11) putLand(px, R, (lx & 3) === 0 ? F[5] : F[0]);
              else if (Math.abs(wy - midY) === 10) putLand(px, R, F[1]);
              else if (wy === midY && (lx & 7) < 4) putLand(px, R, F[5]);
              else if (Math.abs(wy - midY) <= 5 && dW > 6 && dE > 6) putLand(px, R, F[2]);
              // Recessed dark iron mooring bollards along outer pier edge
              if ((dN === 4 || dS === 5) && (lx % 12 === 0 || lx % 12 === 1)) putLand(px, R, (lx % 12 === 0) ? F[8] : K);
            } else if (isJetty) {
              // Breakwater jetty: stepped concrete wave-breaker parapet + weathered oxide cargo pad
              if (dN >= 4 && dN <= 6 && dW > 4 && dE > 4) putLand(px, R, dN === 6 ? F[5] : dN === 4 ? F[0] : F[4]);
              else if (dS >= 6 && dS <= 14 && dW >= 8 && dE >= 8) {
                if (dW === 8 || dS === 14) putLand(px, R, F[9]);
                else if (dE === 8 || dS === 6) putLand(px, R, K);
                else putLand(px, R, ((lx + wy) & 3) === 0 ? F[7] : F[8]);
              }
            }
          }
        }
      }
      // Lush emerald coastal scrub crowns + basalt boulders on the 4 ocean_loop flanking sand atolls (at 180 + aSlot*420)
      for (let aSlot = 0; aSlot < 4; aSlot++) {
        const ay = 180 + aSlot * 420;
        const isWest = (aSlot & 1) === 0;
        const ax = isWest ? 29 : 241;
        const rCenter = Math.round(ay - chunk.worldOriginY) + 4 * T;
        paintScrubCluster(r, W, H, ax - ORIGIN_X, rCenter, [
          [0, 2, 7.6],
          [-6, -4, 5.8],
          [6, -3, 5.4],
          [2, 9, 5.0],
        ], A, isPureSand);
        paintRockBoulder(r, W, H, ax - ORIGIN_X + (isWest ? -11 : 11), rCenter - 10, 5, 4, A, isPureSand);
      }

      // Ground PixelLab sunlit sand atoll & lighthouse landmarks with a bright azure coastal shelf halo
      // strictly on open deep sea (CODE.DEEP / CODE.DARK -> CODE.SHELF; 100% water-preserving!)
      for (const l of chunk._landmarks ?? []) {
        if (!/(lighthouse|atoll|reef|lagoon|sea_stack)/.test(l.id)) continue;
        const cx = l.x - ORIGIN_X + l.w * 0.5;
        const cR = (l.y - l.h * 0.5) + 4 * T;
        const rx = l.w * 0.58 + 7;
        const ry = l.h * 0.58 + 7;
        for (let R = Math.max(0, Math.floor(cR - ry - 6)); R <= Math.min(H - 1, Math.ceil(cR + ry + 6)); R++) {
          for (let px = Math.max(0, Math.floor(cx - rx - 6)); px <= Math.min(W - 1, Math.ceil(cx + rx + 6)); px++) {
            const p = R * W + px;
            if (r[p] !== CODE.DEEP && r[p] !== CODE.DARK) continue;
            const d = Math.hypot((px - cx) / rx, (R - cR) / ry) + (hash(px >> 2, R >> 2, 731) - 0.5) * 0.14;
            if (d < 0.96) {
              r[p] = CODE.SHELF;
              painted++;
            }
          }
        }
      }
      return { painted };
    },
    landmarks: {
      pack: 'assets/sprites/core_s2-landmarks',
      spritePrefix: 'v8p_lm_cs2_',
      window: 176,
      start: 20,
      clear: [18, 22],
      rules: {
        lighthouse_atoll: { on: [DEEP], sea: true, seaClear: 16 },
        lighthouse_pier: { on: [DEEP], sea: true, seaClear: 16 },
        sea_fort_mole: { on: [DEEP], sea: true, seaClear: 16 },
        sea_bastion: { on: [DEEP], sea: true, seaClear: 16 },
        fort_tower: { on: [FORT, DEEP], landRows: 'centre' },
        sunken_cruiser: { on: [DEEP], sea: true, seaClear: 14 },
        floating_drydock: { on: [DEEP], sea: true, seaClear: 14 },
        drydock_crates: { on: [DEEP], sea: true, seaClear: 14 },
        buoy_line: { on: [DEEP], sea: true, seaClear: 12 },
        atoll_wharf: { on: [DEEP], sea: true, seaClear: 18 },
        atoll_cay: { on: [DEEP], sea: true, seaClear: 22 },
        atoll_reef_a: { on: [DEEP], sea: true, seaClear: 14 },
        atoll_reef_b: { on: [DEEP], sea: true, seaClear: 14 },
        sea_stack_arch: { on: [DEEP], sea: true, seaClear: 14 },
        coral_lagoon: { on: [DEEP], sea: true, seaClear: 14 },
        wreck_freighter: { on: [DEEP], sea: true, seaClear: 14 },
        wreck_corvette: { on: [DEEP], sea: true, seaClear: 12 },
      },
      // Alternate outer flanks (clear of central shipping lane x=92..178) so every 1-1.2 screens has a bold naval set-piece!
      xScore: (cx, type, w0) => {
        if (cx > 84 && cx < 186) return 9999;
        const side = Math.floor(w0 / 160) % 2;
        const target = side ? 226 : 44;
        // Prioritize varied signature sea set-pieces (organic atolls, reefs, sea-stacks, wrecks, drydock, bastion, lighthouse)
        const priority = /coral_lagoon|atoll_reef_a|atoll_reef_b|sea_stack_arch|wreck_freighter|wreck_corvette|floating_drydock|sea_bastion|lighthouse_atoll|sunken_cruiser/.test(type) ? -25 : 0;
        const nudge = /buoy|cruiser|wreck/.test(type) ? (side ? -10 : 10) : 0;
        return 0.30 * Math.abs(cx - (target + nudge)) + priority;
      },
    },
    core: {
      chunks: [
        {
          id: 'ocean_loop',
          rows: 105, // 105 * 16 = 1680 px = 4 * 420 px bridge/atoll cycle
          loop: true,
          worldOriginY: 96,
          smoothR: 0, // exact analytic vertices so 8-px bridgehead caissons stay crisp solid piers!
          sample: oceanLoopSampler,
          checkPoints: oceanLoopCheckPoints(),
          lockPixel: lockShippingLane,
          landmarks: {
            window: 160,
            start: 16,
            // Also keep ocean_loop landmarks clear of Seg 3/5 capture-window depot positions around localY ~ 420..465
            spawns: [
              ...OCEAN_BRIDGE_EXCLUSIONS,
              { id: 'mid_depot_clear', x: 44, y: 452 },
            ],
          },
        },
        {
          id: 'seg1_atoll',
          rows: 18,
          loop: false,
          worldOriginY: ISLAND_ORIGIN_Y, // +6 aligns island south edge (+30) cleanly onto tile row 1 midpoint!
          smoothR: 0,
          sample: makeIslandChunkSampler(1),
          checkPoints: islandCheckPoints(SEG1_SPAWNS),
          lockPixel: lockShippingLane,
          landmarks: null, // Seg 1 twin-island mirror symmetry is broken asymmetrically in landPass (pads, spine, sand drift, scrub & basalt)
        },
        {
          id: 'seg3_drydock',
          rows: 18,
          loop: false,
          worldOriginY: ISLAND_ORIGIN_Y,
          smoothR: 0,
          sample: makeIslandChunkSampler(3),
          checkPoints: islandCheckPoints(SEG3_SPAWNS),
          lockPixel: lockShippingLane,
          landmarks: {
            window: 130,
            start: 24,
            spawns: SEG3_SPAWNS,
            rules: {
              fort_tower: { on: [FORT, DEEP], landRows: 'centre', y: [195, 250] },
            },
          },
        },
        {
          id: 'seg5_fortress',
          rows: 18,
          loop: false,
          worldOriginY: ISLAND_ORIGIN_Y,
          smoothR: 0,
          sample: makeIslandChunkSampler(5),
          checkPoints: islandCheckPoints(SEG5_SPAWNS),
          lockPixel: lockShippingLane,
          landmarks: {
            window: 130,
            start: 24,
            spawns: SEG5_SPAWNS,
            xScore: (cx) => 2.5 * Math.abs(cx - 225),
            rules: {
              fort_tower: { on: [FORT, DEEP], landRows: 'centre', y: [195, 250] },
            },
          },
        },
        {
          id: 'boss_sea',
          rows: 24, // 384 px loopable pure deep Prussian/cobalt open ocean for Seg 7 Dreadnought boss (zero pontoon clipping!)
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: () => K_WATER,
          lockPixel: () => true,
          landmarks: null,
        },
      ],
      segments: [
        { filler: 'ocean_loop', fillerMode: 'world' },
        { filler: 'ocean_loop', fillerMode: 'world', body: 'seg1_atoll', bodyMode: 'overlay' },
        { filler: 'ocean_loop', fillerMode: 'world' },
        { filler: 'ocean_loop', fillerMode: 'world', body: 'seg3_drydock', bodyMode: 'overlay' },
        { filler: 'ocean_loop', fillerMode: 'world' },
        { filler: 'ocean_loop', fillerMode: 'world', body: 'seg5_fortress', bodyMode: 'overlay' },
        { filler: 'ocean_loop', fillerMode: 'world' },
        /* seg 7: Boss — Azure Dreadnought over unobstructed deep Prussian/cobalt sea */
        { filler: 'boss_sea', fillerMode: 'segment', suppressBridges: true },
      ],
    },
  };
}
