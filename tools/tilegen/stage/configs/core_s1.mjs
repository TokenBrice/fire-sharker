// Core Sector 1 ("Emerald Foothills", sec_1_emerald_foothills) stage tile config (plan §5.3, task t1).
// Rasterises the live `Sector1TerrainField` geometry into 6 stitched chunks sharing one v3 tileset:
//   - Organic terrain materials from cleaned PixelLab kit `assets/tiles/core_s1/kit.{png,json}`
//     (sunlit emerald meadow, dark blue-green alpine pine 3x3 macro + Wang set, rugged highland granite rock
//      3x3 macro + Wang set, golden riverbank gravel & dirt Wang sets — all exact palette-locked to core_s1.json).
//   - Coded flowing jewel-teal valley river (`riverLayers`: southward directional weave, narrow bank shallows,
//     west-bank cliff shadow, foaming river boulders & bridge cutwater piers).
//   - Coded exact geometry: golden dirt supply highway with wheel ruts, dressed stone kerbs & elevated stone
//     viaducts; stone bridgehead abutments & spur roads; Seg 4-5 east-shoulder dual-track railway + stone
//     hillside tunnel portal; Seg 6 Fortress Approach perimeter wall & gatehouse; Seg 7 sunlit valley-embedded
//     armoured boss arena deck engineered for crisp Iron Colossus readability.
// Build: `node tools/tilegen/stage/build.mjs core_s1 [--preview <dir>] [--check]`.
import {
  BRIDGE_OFFSET_Y,
  BRIDGE_SPACING_Y,
  BRIDGE_SPAN_H,
  RAIL_LEFT_X,
  RAIL_RIGHT_X,
  RAIL_TRACK_1_X,
  RAIL_TRACK_2_X,
  ROAD_HALF_WIDTH,
  ROAD_SHOULDER_HALF_WIDTH,
  apronBlend,
  riverEnvelope,
} from '../../../../src/render/terrain/sectorTerrainField.ts';
import { ORIGIN_X, SEA_ZONE } from '../../../../src/render/terrain/stageTiles/geometry.ts';
import { concreteSlab, quadUpper } from '../coded.mjs';
import { hash, valueNoise } from '../lattice.mjs';
import { canopyAndMeadow } from '../land.mjs';
import { loadNb3BiomeTexture, pickNb3Index } from '../nb3_biome_tiles.mjs';
import { CODE, DARKER, PAT, bayerAt, distanceField, rolesFromRamp, smoothCoast } from '../sea.mjs';

export const mode = 'core';
export const stage = 'core_s1';
export const sectorId = 'sec_1_emerald_foothills';
export const palette = { file: 'assets/palettes/core_s1.json', order: ['sea', 'foliage', 'earth'] };

/** Lattice materials (ids = index). */
export const materials = ['RIVER', 'BANK', 'MEADOW', 'PINE', 'DIRT', 'ROCK', 'DECK'];
const [RIVER, BANK, MEADOW, PINE, DIRT, ROCK, DECK] = materials.map((_, i) => i);

const K_WATER = 0;
const K_TURF = 2;
const K_PINE = 3;
const K_ROCK = 5;
const K_DECK = 6;
const T = 16;

// 105 rows = 1680 px = exact 4 x 420 px bridge cycle (zero wrap discontinuity!)
const VALLEY_ROWS = 105;
const VALLEY_H = VALLEY_ROWS * T; // 1680
const APPROACH_ROWS = 54; // 864 px (fits cleanly inside Seg 6's 900 px before boss_deck handoff)
const APPROACH_H = APPROACH_ROWS * T;
const BOSS_ROWS = 24; // 384 px loopable armoured valley boss arena deck
const RAIL_ENTRY_ROWS = 6; // 96 px stone railway tunnel portal overlay at Seg 4 start

const TAU = Math.PI * 2;
const mod = (a, n) => ((a % n) + n) % n;

/** 1680-px periodic west river centerline (left <= 17.5, right >= 22.5, right <= 37.0 -> 100% dry at x >= 40.5!). */
function valleyRiverCenterX(wy) {
  const a = (TAU * mod(wy, VALLEY_H)) / VALLEY_H;
  return 20.0 + 4.4 * Math.sin(a) + 1.8 * Math.sin(3 * a + 0.35);
}

/** 1680-px periodic river half-width (10.2..11.4 px -> wide enough to NEVER pinch while staying <= 37.2 px!). */
function valleyRiverHalfWidth(wy) {
  const a = (TAU * mod(wy, VALLEY_H)) / VALLEY_H;
  return 10.6 + 0.7 * Math.sin(2 * a + 0.6);
}

/** 1680-px periodic golden supply road centerline (centered on x = 150 +- 18, matching sector1 convoy corridor). */
function valleyRoadCenterX(wy) {
  const a = (TAU * mod(wy, VALLEY_H)) / VALLEY_H;
  return 150.0 + 18.0 * Math.sin(a);
}

/** Deterministic bridge world-Y slots inside the 1680-px loop: 390, 810, 1230, 1650. */
const BRIDGE_SLOTS = [0, 1, 2, 3].map((slot) => BRIDGE_OFFSET_Y + slot * BRIDGE_SPACING_Y);

// ── 1. Flowing jewel-teal river weave + river-scale bank/shallow coast pass ──────────────────────────────────────

function riverWeave(x, y, f, variant) {
  // Streamlined longitudinal current strands flowing south (+y in pattern space; 12-px period / 4 frames = 3 px/frame)
  const fy = mod(y - f * 3, PAT);
  const col = Math.floor(x / 4);
  const u = mod(x, 4);
  const shearY = mod(fy + (col & 1) * 6 + ((col >> 1) & 1) * 3, 12);
  const seg = Math.floor((fy + (col & 1) * 6) / 12);
  const cls = mod(col, 6) * 4 + mod(seg, 4);
  const len = 5 + (hash(cls, 1, 71) < 0.55 ? 2 : 0);
  if (u === 0) {
    if (shearY < len) {
      const hasCrest = variant >= 0 && hash(cls, variant, 73) < 0.38 && x >= 1 && x < PAT - 1 && y >= 1 && y < PAT - 1;
      if (hasCrest && shearY === 1) return hash(cls, variant, 79) < 0.32 ? 'D5' : 'D4';
      if (hasCrest && shearY === 2) return 'D4';
      return shearY < 3 ? 'D3' : 'D2';
    }
    return 'D1';
  }
  if (u === 1) {
    if (shearY < len - 1) return shearY === 0 ? 'D3' : 'D2';
    return 'D1';
  }
  if (u === 2) return shearY < len ? 'D0' : 'D1';
  return shearY < len - 1 ? 'D1' : 'D2';
}

function riverShelf(x, y, f, variant) {
  const c = riverWeave(x, y, f, variant);
  if (c === 'D4' || c === 'D5') return hash(x >> 2, y >> 2, 83 + variant) < 0.45 ? 'H2' : 'H1';
  return { D0: 'D3', D1: 'H0', D2: 'H0', D3: 'H1' }[c] ?? 'H0';
}

const RIVER_SHADE = { SH: 'SH', D0: 'SH', D1: 'SH', D2: 'D0', D3: 'D1', D4: 'D2', D5: 'D3', H0: 'D2', H1: 'D3', H2: 'D3' };

function paintRiverCoast(sea, codes, quay, W, H, opts = {}) {
  const { isSeaCode } = sea;
  const { isSand, wet: [wetNear, wetFar] } = sea.beach;
  const N = W * H;
  const flips = opts.locked ? smoothCoast(sea, codes, quay, opts.locked, W, H) : 0;
  const water = new Uint8Array(N);
  const land = new Uint8Array(N);
  for (let p = 0; p < N; p++) {
    water[p] = isSeaCode(codes[p]) ? 1 : 0;
    land[p] = water[p] ^ 1;
  }
  const dLand = distanceField(land, W, H);
  const dWater = distanceField(water, W, H);
  const stats = { flips, shelf: 0, deep: 0, lap: 0, wet: 0 };

  for (let R = 0; R < H; R++) {
    const wy = R - 8;
    for (let x = 0; x < W; x++) {
      const p = R * W + x;
      if (!water[p]) {
        if (!quay[p] && dWater[p] <= 3.0) {
          const c = codes[p];
          if (isSand(c)) {
            codes[p] = dWater[p] <= 1.4 ? wetNear : wetFar;
            stats.wet++;
          }
        }
        continue;
      }
      const c0 = codes[p];
      if (c0 === CODE.DEEP_SH || c0 === CODE.LAP) continue;
      const d = dLand[p];
      const shelfW = 2.6 + 1.8 * valueNoise(x, wy, 20, 53);
      if (d <= 1.15 && ((x + R) % 3 !== 0)) {
        codes[p] = CODE.LAP;
        stats.lap++;
      } else if (d < shelfW - 0.5 || (d < shelfW + 0.5 && bayerAt(x, wy) < shelfW + 0.5 - d)) {
        codes[p] = CODE.SHELF;
        stats.shelf++;
      } else {
        codes[p] = CODE.DEEP;
        stats.deep++;
      }
    }
  }
  return stats;
}

function riverLayers() {
  return {
    zones: {
      [SEA_ZONE.DEEP]: riverWeave,
      [SEA_ZONE.DARK]: (x, y, f, v) => DARKER[riverWeave(x, y, f, v)] ?? riverWeave(x, y, f, v),
      [SEA_ZONE.SHELF]: riverShelf,
      [SEA_ZONE.DEEP_SH]: (x, y, f, v) => RIVER_SHADE[riverWeave(x, y, f, v)] ?? 'SH',
      [SEA_ZONE.SHELF_SH]: (x, y, f, v) => RIVER_SHADE[riverShelf(x, y, f, v)] ?? 'D1',
    },
    paint: paintRiverCoast,
  };
}

// ── 2. Coded exact-geometry transition helpers (river waterline & fortress parapets) ─────────────────────────────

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

/** River -> Golden Bank Wang tile using the PixelLab bank texture (smoothed further by paintRiverCoast). */
function wangRiverBank(mask, bankTile) {
  const t = new Uint8Array(256).fill(CODE.DEEP);
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      if (quadUpper(mask, x, y, 6.0)) t[y * T + x] = bankTile[y * T + x];
    }
  }
  return t;
}

/** River -> Rock Wang tile (used for rail_entry_overlay transparency envelope). */
function wangRiverRock(E, K, mask, rockTile) {
  const t = new Uint8Array(256).fill(CODE.DEEP);
  const up = (x, y) => quadUpper(mask, x, y, 4.0);
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const p = y * T + x;
      if (up(x, y)) {
        const { d, sx, sy } = edgeDist(up, mask, x, y, 2);
        if (d === 1 && sx + sy > 0) t[p] = K;
        else if (d === 2 && sx + sy > 0) t[p] = E[6];
        else if (d === 1) t[p] = E[12];
        else t[p] = rockTile[p];
      }
    }
  }
  return t;
}

/** Meadow/Rock -> Armoured Fortress Deck Wang tile (raised concrete parapet wall + 4 px SE shadow). */
function wangGroundDeck(paving, shadowNear, shadowFar, mask, lowerTile) {
  const t = lowerTile.slice();
  const slab = concreteSlab(paving, 0, false, false);
  const up = (x, y) => quadUpper(mask, x, y, 2.2);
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
      } else if (up(x - 1, y - 1) || up(x - 2, y - 2) || up(x - 3, y - 3) || up(x - 4, y - 4)) {
        t[p] = (up(x - 1, y - 1) || up(x - 2, y - 2)) ? shadowNear : shadowFar;
      }
    }
  }
  return t;
}

// ── 3. Foothill rock outcrops & pine grove choreography (1680-px periodic valley) ────────────────────────────────

const VALLEY_OUTCROPS = [
  { cx: 236, wy: 170, rx: 24, ry: 30, seed: 11 },
  { cx: 88,  wy: 286, rx: 19, ry: 24, seed: 19 },
  { cx: 232, wy: 598, rx: 28, ry: 34, seed: 29 }, // nestled cleanly north of the wy=544 mountain stream!
  { cx: 76,  wy: 698, rx: 20, ry: 26, seed: 37 },
  { cx: 240, wy: 948, rx: 25, ry: 34, seed: 43 },
  { cx: 90,  wy: 1108, rx: 21, ry: 28, seed: 53 },
  { cx: 228, wy: 1368, rx: 27, ry: 36, seed: 61 },
  { cx: 78,  wy: 1516, rx: 19, ry: 25, seed: 71 },
];

// Organic 3-lobe diagonal alpine pine grove silhouettes (breaks straight 16-px lattice edges into natural wooded ridges!)
const VALLEY_PINE_GROVES = [
  { cx: 82,  wy: 92,  rx: 24, ry: 34, cx2: 62,  wy2: 112, rx2: 18, ry2: 20, cx3: 98,  wy3: 70,  rx3: 16, ry3: 18 },
  { cx: 220, wy: 86,  rx: 34, ry: 44, cx2: 246, wy2: 122, rx2: 24, ry2: 30, cx3: 202, wy3: 56,  rx3: 18, ry3: 20 },
  { cx: 238, wy: 308, rx: 30, ry: 44, cx2: 210, wy2: 340, rx2: 24, ry2: 26, cx3: 248, wy3: 272, rx3: 18, ry3: 22 },
  { cx: 86,  wy: 346, rx: 24, ry: 30, cx2: 64,  wy2: 326, rx2: 18, ry2: 20, cx3: 100, wy3: 360, rx3: 14, ry3: 14 },
  { cx: 82,  wy: 484, rx: 32, ry: 40, cx2: 104, wy2: 452, rx2: 20, ry2: 24, cx3: 66,  wy3: 506, rx3: 16, ry3: 16 },
  { cx: 216, wy: 458, rx: 28, ry: 38, cx2: 246, wy2: 484, rx2: 22, ry2: 26, cx3: 204, wy3: 428, rx3: 16, ry3: 18 },
  { cx: 236, wy: 722, rx: 32, ry: 46, cx2: 206, wy2: 696, rx2: 24, ry2: 26, cx3: 248, wy3: 758, rx3: 18, ry3: 20 },
  { cx: 74,  wy: 758, rx: 24, ry: 32, cx2: 96,  wy2: 780, rx2: 18, ry2: 18, cx3: 62,  wy3: 732, rx3: 16, ry3: 18 },
  { cx: 92,  wy: 930, rx: 30, ry: 42, cx2: 66,  wy2: 956, rx2: 22, ry2: 24, cx3: 104, wy3: 896, rx3: 16, ry3: 18 },
  { cx: 226, wy: 882, rx: 32, ry: 38, cx2: 250, wy2: 914, rx2: 22, ry2: 28, cx3: 206, wy3: 860, rx3: 16, ry3: 18 },
  { cx: 248, wy: 1160, rx: 24, ry: 40, cx2: 236, wy2: 1136, rx2: 18, ry2: 22, cx3: 254, wy3: 1192, rx3: 16, ry3: 18 },
  { cx: 78,  wy: 1180, rx: 26, ry: 34, cx2: 98,  wy2: 1154, rx2: 18, ry2: 20, cx3: 64,  wy3: 1204, rx3: 16, ry3: 18 },
  { cx: 86,  wy: 1340, rx: 30, ry: 40, cx2: 64,  wy2: 1372, rx2: 20, ry2: 24, cx3: 102, wy3: 1312, rx3: 16, ry3: 18 },
  { cx: 220, wy: 1290, rx: 32, ry: 40, cx2: 248, wy2: 1320, rx2: 22, ry2: 26, cx3: 202, wy3: 1262, rx3: 16, ry3: 18 },
  { cx: 240, wy: 1580, rx: 30, ry: 46, cx2: 210, wy2: 1554, rx2: 24, ry2: 24, cx3: 248, wy3: 1614, rx3: 18, ry3: 18 },
  { cx: 92,  wy: 1610, rx: 24, ry: 32, cx2: 68,  wy2: 1588, rx2: 18, ry2: 20, cx3: 106, wy3: 1624, rx3: 14, ry3: 14 },
];

function periodicDy(wy, cy) {
  return mod(wy - cy + VALLEY_H * 0.5, VALLEY_H) - VALLEY_H * 0.5;
}

function inValleyOutcrop(x, wy, hasRail) {
  if (hasRail && x >= RAIL_LEFT_X - 18 && x <= RAIL_RIGHT_X + 18) return false;
  if (Math.abs(x - valleyRoadCenterX(wy)) <= ROAD_SHOULDER_HALF_WIDTH + 10) return false;
  for (const o of VALLEY_OUTCROPS) {
    const dy = periodicDy(wy, o.wy);
    const nx = (x - o.cx) / o.rx;
    const ny = dy / o.ry;
    const wob = (valueNoise(x, mod(wy, VALLEY_H), 22, o.seed) - 0.5) * 0.42;
    if (nx * nx + ny * ny + wob < 1.0) return true;
  }
  return false;
}

function inValleyPineGrove(x, wy, hasRail) {
  if (x <= 48) return false;
  if (hasRail && x >= RAIL_LEFT_X - 14 && x <= RAIL_RIGHT_X + 14) return false;
  if (Math.abs(x - valleyRoadCenterX(wy)) <= ROAD_SHOULDER_HALF_WIDTH + 9) return false;
  for (const by of BRIDGE_SLOTS) {
    if (Math.abs(periodicDy(wy, by)) < 24 && x < valleyRoadCenterX(wy) + 14) return false;
  }
  for (const g of VALLEY_PINE_GROVES) {
    const wob = (valueNoise(x, mod(wy, VALLEY_H), 22, 23) - 0.5) * 0.55;
    const dy1 = periodicDy(wy, g.wy);
    const nx1 = (x - g.cx) / g.rx;
    const ny1 = dy1 / g.ry;
    if (nx1 * nx1 + ny1 * ny1 + wob < 1.0) return true;
    const dy2 = periodicDy(wy, g.wy2);
    const nx2 = (x - g.cx2) / g.rx2;
    const ny2 = dy2 / g.ry2;
    if (nx2 * nx2 + ny2 * ny2 + wob < 1.0) return true;
    const dy3 = periodicDy(wy, g.wy3);
    const nx3 = (x - g.cx3) / g.rx3;
    const ny3 = dy3 / g.ry3;
    if (nx3 * nx3 + ny3 * ny3 + wob < 1.0) return true;
  }
  return false;
}

// ── 4. Chunk Samplers & CheckPoints ──────────────────────────────────────────────────────────────────────────────

function makeValleySampler(hasRail) {
  return (x, worldY) => {
    const wy = mod(worldY, VALLEY_H);
    const rCx = valleyRiverCenterX(wy);
    const rHw = valleyRiverHalfWidth(wy);
    if (x >= rCx - rHw && x <= rCx + rHw) return K_WATER;
    if (inValleyOutcrop(x, wy, hasRail)) return K_ROCK;
    if (inValleyPineGrove(x, wy, hasRail)) return K_PINE;
    return K_TURF;
  };
}

// The opening is non-periodic. Sample the exact river under the live bridge
// instead of approximating it with the long valley loop's periodic spline.
const RUNWAY_ROWS = 30;
const valleyGround = makeValleySampler(false);
function runwaySampler(x, wy) {
  x = Math.floor(x);
  const { leftEdge, rightEdge } = riverEnvelope(wy);
  if (x >= leftEdge && x <= rightEdge) return K_WATER;
  // Clear rock outcrops and encroaching pines under the widened airfield apron & grass-tarmac verge.
  if (wy < 356 && ((x >= 60 && x <= 79) || x >= 195)) {
    return K_TURF;
  }
  const ground = valleyGround(x, wy);
  return ground === K_WATER ? K_TURF : ground;
}

function approachSampler(x, localWy) {
  const apron = apronBlend(localWy, 0);
  if (apron < 0.5) {
    const env = riverEnvelope(localWy, apron);
    if (env.active && x >= env.leftEdge && x <= env.rightEdge) return K_WATER;
  }
  if (localWy < 48) return K_TURF;
  if (localWy >= 96 && (x <= 16 || x >= 254)) return K_ROCK;
  return K_DECK;
}

function bossDeckSampler(x) {
  if (x <= 16 || x >= 254) return K_ROCK;
  return K_DECK;
}

function railEntrySampler(x, localWy) {
  if (x >= 204 && x <= 246 && localWy >= 8 && localWy <= 92) return K_ROCK;
  return K_WATER;
}

function valleyCheckPoints() {
  const pts = [];
  for (let wy = 8; wy < VALLEY_H; wy += 16) {
    const rCx = valleyRiverCenterX(wy);
    pts.push({ x: rCx, y: wy, kind: K_WATER, water: true });
    pts.push({ x: 20, y: wy, kind: K_WATER, water: true });
    for (const x of [40.5, 54, 64, 135, 189, 205, 229.5]) {
      pts.push({ x, y: wy, kind: K_TURF, water: false });
    }
  }
  return pts;
}

function approachCheckPoints() {
  const pts = [];
  for (let wy = 8; wy < APPROACH_H; wy += 16) {
    if (wy >= 48) {
      for (const x of [12, 27, 40.5, 65, 135, 189, 229.5, 256]) pts.push({ x, y: wy, kind: K_DECK, water: false });
    } else {
      for (const x of [40.5, 65, 135, 189, 229.5]) pts.push({ x, y: wy, kind: K_TURF, water: false });
    }
  }
  return pts;
}

function bossCheckPoints() {
  const pts = [];
  for (let wy = 8; wy < BOSS_ROWS * T; wy += 16) {
    for (const x of [12, 40, 135, 230, 258]) pts.push({ x, y: wy, kind: K_DECK, water: false });
  }
  return pts;
}

// Keep valley_loop decorative landmarks off every live Sector 1 seg0 ground-unit spawn position and
// eastward scroll_ground travel path (matching CONTENT_REGISTRY.sectors.sec_1_emerald_foothills.segments[0]),
// plus the wy=810 west bridge spur road.
const SEG0_GROUND_AVOID_BANDS = [
  // wy=810 west bridge spur road
  { x0: 40, x1: 140, y0: 796, y1: 824 },
  // atTick 48 infantry x3 (wy 408, 426, 444) + atTick 84 light tank (wy 444)
  { x0: 60, x1: 120, y0: 396, y1: 420 },
  { x0: 108, x1: 169, y0: 414, y1: 438 },
  { x0: 157, x1: 218, y0: 432, y1: 456 },
  { x0: 194, x1: 270, y0: 428, y1: 460 },
  // atTick 190 infantry x3 (wy 550, 566, 582)
  { x0: 60, x1: 120, y0: 538, y1: 562 },
  { x0: 100, x1: 161, y0: 554, y1: 578 },
  { x0: 140, x1: 202, y0: 570, y1: 594 },
  // atTick 255 light tanks x2 (wy 615 west, wy 635 east)
  { x0: 60, x1: 166, y0: 599, y1: 631 },
  { x0: 194, x1: 270, y0: 619, y1: 651 },
  // atTick 345 infantry (wy 705) & atTick 480 AA turret (wy 840)
  { x0: 194, x1: 256, y0: 693, y1: 717 },
  { x0: 190, x1: 216, y0: 826, y1: 854 },
  // atTick 520 infantry x2 (wy 880, 896)
  { x0: 60, x1: 120, y0: 874, y1: 892 },
  { x0: 108, x1: 169, y0: 884, y1: 908 },
  // atTick 575 light tanks x2 (wy 935 west, wy 965 east)
  { x0: 60, x1: 166, y0: 919, y1: 951 },
  { x0: 194, x1: 270, y0: 949, y1: 981 },
  // atTick 710 fuel depots x2 (wy 1070 west, wy 1094 east)
  { x0: 56, x1: 80, y0: 1058, y1: 1082 },
  { x0: 190, x1: 216, y0: 1082, y1: 1106 },
];

// ── 5. Coded Exact-Geometry & Accent Raster Passes (landPass) ────────────────────────────────────────────────────

/** Paint a realistic accent alpine spruce tree crown (for cliff rims & tunnel bluff). */
function paintSpruceTree(r, W, H, cx, cR, rad, phase, F, canShadow, canCrown) {
  const shape = (dx, dR) => {
    const ang = Math.atan2(-dR, dx);
    return rad * (0.82 + 0.14 * Math.cos(ang * 7 + phase) + 0.09 * Math.sin(ang * 3 - phase * 1.7) + 0.05 * Math.cos(ang * 11 + phase * 2.3));
  };
  const shOff = Math.max(3, Math.round(rad * 0.62));
  for (let dR = -rad - 2; dR <= rad + 2; dR++) {
    for (let dx = -rad - 2; dx <= rad + 2; dx++) {
      const px = Math.round(cx + shOff + dx);
      const R = Math.round(cR - shOff + dR);
      if (px < 0 || px >= W || R < 0 || R >= H) continue;
      const d = Math.hypot(dx, dR);
      const effR = shape(dx, dR);
      if (d <= effR && canShadow(r[R * W + px])) {
        r[R * W + px] = d <= effR * 0.76 ? F[1] : F[6];
      }
    }
  }
  for (let dR = -rad - 2; dR <= rad + 2; dR++) {
    for (let dx = -rad - 2; dx <= rad + 2; dx++) {
      const px = Math.round(cx + dx);
      const R = Math.round(cR + dR);
      if (px < 0 || px >= W || R < 0 || R >= H) continue;
      if (!canCrown(r[R * W + px])) continue;
      const d = Math.hypot(dx, dR);
      const effR = shape(dx, dR);
      if (d > effR) continue;
      const depth = 1 - d / effR;
      const lit = (-dx + dR) / (effR * 1.35);
      const apexD = Math.hypot(dx + rad * 0.18, dR - rad * 0.18) / rad;
      let c = F[3];
      if (d > effR - 1.15 && lit < -0.05) c = F[0];
      else if (apexD < 0.30) c = F[5];
      else if (depth > 0.42 && lit > -0.05) c = F[4];
      else if (lit < -0.36) c = F[1];
      else if (lit < -0.10) c = F[2];
      r[R * W + px] = c;
    }
  }
}

/** Paint rocky highland cliff flanks along the outer valley rims of `fortress_approach` and `boss_deck` (ASYMMETRIC!). */
function paintValleyCliffFlanks(r, W, H, localWyOfR, minLocalWy, maxLocalWy, E, F, K) {
  for (let R = 0; R < H; R++) {
    const lwy = localWyOfR(R);
    if (lwy < minLocalWy || lwy > maxLocalWy) continue;
    const bayY = mod(lwy, 192);
    // Asymmetric cliff lip widths (192-px periodic for clean tile dedup while west != east!)
    const westEdge = Math.max(16, 17 + Math.round(2.8 * Math.sin(bayY * TAU / 192)));
    const eastEdge = Math.min(254, 253 - Math.round(2.4 * Math.cos(bayY * TAU / 192 + 0.9)));
    for (let lx = 0; lx < 270; lx++) {
      if (lx >= westEdge && lx <= eastEdge) continue;
      const px = lx - ORIGIN_X;
      if (px < 0 || px >= W) continue;
      const isWest = lx < westEdge;
      const distWall = isWest ? westEdge - 1 - lx : lx - (eastEdge + 1);
      const strata = valueNoise(lx, bayY, 16, isWest ? 131 : 173);
      if (distWall <= 1) {
        r[R * W + px] = isWest ? E[12] : K;
      } else if (distWall <= 6 + (strata > 0.58 ? 2 : 0)) {
        r[R * W + px] = isWest ? (strata > 0.52 ? E[11] : E[10]) : (strata > 0.52 ? E[7] : E[6]);
      } else {
        r[R * W + px] = strata > 0.62 ? F[7] : strata > 0.28 ? F[6] : F[1];
      }
    }
  }
  // Asymmetric spruce clusters along west vs east valley cliffs (192-px periodic, zero left-right mirror!)
  const westTrees = [28, 84, 146];
  const eastTrees = [52, 114, 168];
  const bay0 = Math.floor(minLocalWy / 192) * 192;
  const bay1 = Math.floor(maxLocalWy / 192) * 192;
  const r0 = -localWyOfR(0);
  for (let bay = bay0; bay <= bay1; bay += 192) {
    for (const off of westTrees) {
      const lwyW = bay + off;
      if (lwyW >= minLocalWy + 10 && lwyW <= maxLocalWy - 10) {
        paintSpruceTree(r, W, H, 5 - ORIGIN_X, r0 + lwyW, 8, off * 0.13, F, (c) => c >= F[6] && c <= F[10], () => true);
      }
    }
    for (const off of eastTrees) {
      const lwyE = bay + off;
      if (lwyE >= minLocalWy + 10 && lwyE <= maxLocalWy - 10) {
        paintSpruceTree(r, W, H, 265 - ORIGIN_X, r0 + lwyE, 8, off * 0.19 + 1.3, F, (c) => c >= F[6] && c <= F[10], () => true);
      }
    }
  }
}

/** Paint a jagged craggy granite river boulder with realistic upstream break & narrow downstream V-riffle! */
function paintRiverRockWithFoam(r, W, H, cx, cR, rx, ry, E, K, isSeaCode) {
  const crag = (dx, dR) => {
    const ang = Math.atan2(dR, dx);
    return 0.85 + 0.22 * Math.cos(ang * 3 + cx * 0.5) + 0.12 * Math.sin(ang * 5 - cR * 0.2);
  };
  // 1. Subtle upstream riffle break & slender tapering downstream V-wake (never an eyeball halo!)
  for (let dR = -ry - 9; dR <= ry + 2; dR++) {
    for (let dx = -rx - 2; dx <= rx + 2; dx++) {
      const px = cx + dx;
      const R = cR + dR;
      if (px < 0 || px >= W || R < 0 || R >= H) continue;
      if (!isSeaCode(r[R * W + px])) continue;
      const d = Math.hypot(dx / (rx + 0.8), dR / (ry + 0.8));
      if (d <= crag(dx, dR) * 1.18 && dR >= 1) {
        r[R * W + px] = dR >= ry ? CODE.LAP : CODE.FOAM + 1;
      } else if (dR < -ry + 1 && dR >= -ry - 8) {
        const t = (-dR - ry + 1) / 8;
        const halfW = Math.max(0.6, (rx - 0.5) * (1 - t * 0.72));
        if (Math.abs(dx) <= halfW) {
          r[R * W + px] = t < 0.28 && ((px + R) & 1) === 0 ? CODE.LAP : CODE.SHELF;
        }
      }
    }
  }
  // 2. Hard 2 px SE cast shadow on jewel-teal water
  for (let dR = -ry - 2; dR <= ry; dR++) {
    for (let dx = -rx; dx <= rx + 2; dx++) {
      const px = cx + dx;
      const R = cR + dR;
      if (px < 0 || px >= W || R < 0 || R >= H) continue;
      if (!isSeaCode(r[R * W + px])) continue;
      if (Math.hypot((dx - 2) / rx, (dR + 2) / ry) <= crag(dx - 2, dR + 2)) r[R * W + px] = CODE.DEEP_SH;
    }
  }
  // 3. Craggy angular granite river rock
  for (let dR = -ry - 1; dR <= ry + 1; dR++) {
    for (let dx = -rx - 1; dx <= rx + 1; dx++) {
      const px = cx + dx;
      const R = cR + dR;
      if (px < 0 || px >= W || R < 0 || R >= H) continue;
      const d = Math.hypot(dx / rx, dR / ry);
      if (d > crag(dx, dR)) continue;
      const lit = (-dx / rx + dR / ry) * 0.7;
      if (d > crag(dx, dR) * 0.72 && lit < -0.1) r[R * W + px] = K;
      else if (lit > 0.25) r[R * W + px] = E[11];
      else if (lit > -0.1) r[R * W + px] = E[9];
      else r[R * W + px] = E[7];
    }
  }
}

/** Paint coded dressed-stone bridgehead abutments, foaming cutwater piers & golden spur/crossroad. */
function paintStoneBridgehead(r, W, H, by, rCenter, E, F, K, isSeaCode, isGrass, extendEast = false, hasRail = false) {
  const rCx = valleyRiverCenterX(by);
  const rHw = valleyRiverHalfWidth(by);
  const bcx = Math.max(19, Math.min(251, Math.round(rCx)));
  const halfH = Math.round(BRIDGE_SPAN_H * 0.5); // 12
  const rdCx = valleyRoadCenterX(by);
  const hwWestEdge = Math.round(rdCx - ROAD_HALF_WIDTH);
  const hwEastEdge = Math.round(rdCx + ROAD_HALF_WIDTH);
  const maxLx = extendEast ? 269 : Math.round(rdCx + 3);

  // 1. Golden dirt spur road (and on crossroad slots 810 & 1650, full-width E-W country crossroad to x=269!)
  for (let dR = -10; dR <= 10; dR++) {
    const R = rCenter + dR;
    if (R < 0 || R >= H) continue;
    const absD = Math.abs(dR);
    for (let lx = Math.round(bcx + 14); lx <= maxLx; lx++) {
      const px = lx - ORIGIN_X;
      if (px < 0 || px >= W) continue;
      const p = R * W + px;
      if (isSeaCode(r[p])) continue;
      const inHighwayBody = lx >= hwWestEdge && lx <= hwEastEdge;
      if (inHighwayBody) {
        if (absD <= 6 && (extendEast || lx <= Math.round(rdCx - 2))) {
          r[p] = absD <= 1 ? E[4] : E[3];
        }
        continue;
      }
      // Clean wooden/iron level-crossing deck where E-W crossroad crosses east railway
      if (extendEast && hasRail && lx >= RAIL_LEFT_X - 2 && lx <= RAIL_RIGHT_X + 2) {
        if (absD <= 7) r[p] = absD === 7 ? (dR > 0 ? E[11] : K) : ((lx % 4 === 0) ? E[7] : E[8]);
        continue;
      }
      const distHw = lx < hwWestEdge ? hwWestEdge - lx : lx - hwEastEdge;
      const nearJunction = distHw <= 5;
      const curbD = nearJunction ? 7 + Math.round((5 - distHw) * 0.45) : 7;
      if (absD > curbD + 3) continue;
      if (absD >= curbD + 2) {
        if (dR < 0 && isGrass(r[p])) r[p] = absD === curbD + 2 ? F[1] : F[6]; // crisp south verge shadow
      } else if (absD === curbD + 1) {
        r[p] = dR > 0 ? E[12] : E[7]; // warm sunlit stone kerb!
      } else if (absD === curbD) {
        r[p] = ((lx % 10 === 0) ? E[7] : (dR > 0 ? E[10] : E[9]));
      } else if (Math.abs(absD - 3.2) <= 0.8) {
        r[p] = E[2];
      } else if (absD <= 1) {
        r[p] = E[4];
      } else {
        r[p] = E[3];
      }
    }
  }
  // Flanking dark hedgerow clusters along the eastern crossroad arm (adds rich rural E-W framing!)
  if (extendEast) {
    for (const [hx, hdR, rad] of [[186, 13, 6], [202, -14, 6], [248, 13, 7], [254, -14, 6]]) {
      if (hasRail && Math.abs(hx - 225) < 22) continue;
      paintSpruceTree(r, W, H, hx - ORIGIN_X, rCenter + hdR, rad, hx * 0.17, F, isGrass, (c) => isGrass(c) || (c >= F[0] && c <= F[5]));
    }
  }

  for (let dR = -halfH - 16; dR <= halfH + 9; dR++) {
    const R = rCenter + dR;
    if (R < 0 || R >= H) continue;
    for (let lx = Math.max(1, Math.floor(rCx - rHw) - 2); lx <= Math.ceil(rCx + rHw) + 2; lx++) {
      const px = lx - ORIGIN_X;
      if (px < 0 || px >= W) continue;
      const p = R * W + px;
      if (!isSeaCode(r[p])) continue;
      if (dR >= -halfH - 7 && dR <= -halfH + 1 && lx >= bcx - 17 && lx <= bcx + 19) {
        r[p] = CODE.DEEP_SH;
        continue;
      }
      const dPierW = Math.abs(lx - (rCx - rHw + 3.0));
      const dPierE = Math.abs(lx - (rCx + rHw - 3.0));
      const dPier = Math.min(dPierW, dPierE);
      if (dR >= halfH + 1 && dR <= halfH + 5) {
        // Tapered organic V-bow wave breaking around upstream bridge piers (no square white block!)
        const upW = Math.max(0.5, 3.2 - (dR - halfH - 1) * 0.65);
        if (dPier <= upW) r[p] = dR === halfH + 1 ? CODE.FOAM : dR <= halfH + 3 ? CODE.FOAM + 1 : CODE.LAP;
      } else if (dR <= -halfH - 5 && dR >= -halfH - 14) {
        const t = (-halfH - 5 - dR) / 9;
        const dnW = Math.max(0.6, 3.0 * (1 - t * 0.68));
        if (dPier <= dnW) r[p] = t < 0.30 ? CODE.FOAM + 1 : ((px + R) & 1) === 0 ? CODE.LAP : CODE.SHELF;
      }
    }
  }

  const westX1 = Math.min(12, Math.floor(rCx - rHw) + 1);
  const eastX0 = Math.max(Math.ceil(rCx + rHw), bcx + 11);
  const eastX1 = eastX0 + 11;
  for (let dR = -halfH - 3; dR <= halfH + 3; dR++) {
    const R = rCenter + dR;
    if (R < 0 || R >= H) continue;
    const isTop = dR === halfH + 3 || dR === halfH + 2;
    const isBot = dR === -halfH - 3 || dR === -halfH - 2;
    const isParapet = Math.abs(dR) >= halfH - 1;
    for (const [x0, x1] of [[1, westX1], [eastX0, eastX1]]) {
      for (let lx = x0; lx <= x1; lx++) {
        const px = lx - ORIGIN_X;
        if (px < 0 || px >= W) continue;
        if (lx >= 15 && lx <= 25) continue;
        let c = E[10];
        if (isBot || lx === x1) c = K;
        else if (dR === -halfH - 1 || lx === x1 - 1) c = E[7];
        else if (isTop || lx === x0) c = E[12];
        else if (isParapet) c = ((lx + R) & 3) === 0 ? E[8] : E[11];
        else c = ((lx % 6 === 0) || (dR % 6 === 0)) ? E[8] : E[9];
        r[R * W + px] = c;
      }
    }
    if (dR >= -halfH - 6 && dR <= halfH) {
      for (let lx = eastX1 + 1; lx <= eastX1 + 4; lx++) {
        const px = lx - ORIGIN_X;
        if (px >= 0 && px < W && isGrass(r[R * W + px])) r[R * W + px] = F[6];
      }
    }
  }
}

/** Paint the golden sunlit dirt highway with wheel ruts, dressed stone kerbs, verge & elevated stone viaducts. */
function paintGoldenHighway(r, W, H, worldYOfR, E, F, K, isSeaCode, isGrass, minWy = -Infinity, maxWy = Infinity, nb3Earth = null) {
  for (let R = 0; R < H; R++) {
    const wy = worldYOfR(R);
    if (wy < minWy || wy > maxWy) continue;
    const rdCx = valleyRoadCenterX(wy);
    const wyMod = mod(wy, VALLEY_H);
    const onViaduct = (wyMod >= 1120 && wyMod <= 1200);
    const xStart = Math.floor(rdCx - ROAD_SHOULDER_HALF_WIDTH - 4);
    const xEnd = Math.ceil(rdCx + ROAD_SHOULDER_HALF_WIDTH + 9);
    for (let lx = xStart; lx <= xEnd; lx++) {
      const px = lx - ORIGIN_X;
      if (px < 0 || px >= W) continue;
      const p = R * W + px;
      if (isSeaCode(r[p])) continue;
      const dx = lx - rdCx;
      const adx = Math.abs(dx);

      if (onViaduct) {
        if (adx <= ROAD_HALF_WIDTH - 1) {
          const isRut = Math.abs(adx - 4.5) <= 1.2;
          const joint = (Math.floor(wy) % 12 === 0);
          if (adx <= 0.6 && (Math.floor(wy) % 16) < 8) r[p] = E[5];
          else if (joint && hash(lx, Math.floor(wy), 51) > 0.35) r[p] = E[2];
          else if (isRut) r[p] = E[2];
          else r[p] = dx < 0 ? E[4] : E[3];
        } else if (adx <= ROAD_SHOULDER_HALF_WIDTH) {
          const pier = (Math.floor(wy) % 18) < 5;
          if (dx < 0) {
            r[p] = adx > ROAD_SHOULDER_HALF_WIDTH - 1.2 ? E[12] : pier ? E[11] : E[10];
          } else {
            r[p] = adx > ROAD_SHOULDER_HALF_WIDTH - 1.2 ? K : pier ? E[8] : E[7];
          }
        } else if (dx > ROAD_SHOULDER_HALF_WIDTH && dx <= ROAD_SHOULDER_HALF_WIDTH + 8) {
          const buttress = (Math.floor(wy) % 18) < 5 ? 2 : 0;
          if (dx <= ROAD_SHOULDER_HALF_WIDTH + 5 + buttress) {
            if (isGrass(r[p])) r[p] = dx <= ROAD_SHOULDER_HALF_WIDTH + 3 ? F[1] : F[6];
            else if (r[p] >= E[8] && r[p] <= E[12]) r[p] = E[6];
          }
        }
        continue;
      }

      if (adx <= ROAD_HALF_WIDTH) {
        // Calm sunlit Toaplan golden dirt highway textured with seamless 48x48 NB3 sandy earth & wheel ruts
        const rutDist = Math.abs(adx - 4.8);
        const er = nb3Earth ? nb3Earth.sampleRank(px, wyMod) : 2;
        if (adx <= 2.0) r[p] = er >= 4 ? E[5] : er <= 1 ? E[3] : E[4];
        else if (rutDist <= 1.3) r[p] = er <= 1 ? E[1] : E[2];
        else if (adx >= ROAD_HALF_WIDTH - 1.2) r[p] = dx < 0 ? E[2] : (er >= 3 ? E[3] : E[2]);
        else r[p] = er >= 3 ? E[4] : er <= 0 ? E[2] : E[3];
      } else if (adx <= ROAD_HALF_WIDTH + 2.0) {
        const isJoint = (Math.floor(wy) % 12) === 0;
        if (isJoint) r[p] = E[7];
        else if (dx < 0) r[p] = adx <= ROAD_HALF_WIDTH + 1.0 ? E[9] : E[11];
        else r[p] = adx <= ROAD_HALF_WIDTH + 1.0 ? E[11] : E[7];
      } else if (adx <= ROAD_SHOULDER_HALF_WIDTH) {
        r[p] = dx > 0 ? F[6] : E[2];
      } else if (dx > ROAD_SHOULDER_HALF_WIDTH && dx <= ROAD_SHOULDER_HALF_WIDTH + 2.5 && isGrass(r[p])) {
        r[p] = F[6];
      }
    }
  }
}

// Keep foam, shallows and bank gravel inside the requested cross-section.
// Repeating the small foam pattern on tile boundaries saves decoded tiles.
function shapeRiver(r, row, y, left, right, E, isSea, earth, coastMix = 0) {
  for (let x = 0; x <= 40; x++) {
    const p = row + x;
    const bank = Math.floor(Math.min(x - left, right - x));
    const keepCoast = coastMix > 0 && hash(x, y, 86) < coastMix;
    if (bank < 0) {
      // Replace the old wet fringe too, or it outlines the former Wang bank.
      if (keepCoast && bank >= -3) r[p] = bank === -1 ? E[0] : E[1];
      else if (isSea(r[p]) || (earth && (r[p] === E[0] || r[p] === E[1]))) {
        r[p] = earth ? earth.sampleAt(x, y) : E[2 + Math.floor(hash(x, y % 16, 72) * 3)];
      }
    } else if (keepCoast && isSea(r[p])) {
      // Fade back to the valley's lap, shallows and cliff shadow on shared water.
      continue;
    } else if (bank < 2) {
      r[p] = CODE.FOAM + bank + Math.floor(hash(x, (y % 16) >> 1, 85) * 3);
    } else if (bank < 4) {
      r[p] = x < (left + right) / 2 ? CODE.SHELF_SH : CODE.SHELF;
    } else r[p] = CODE.DEEP;
  }
}

/** Stamp a 16x16 kit tile (ly=0 north..15 south) into raster `r` at tile-aligned `(px0, wy0)` (wy grows north). */
function stampKitTile(r, W, H, pad, tile, px0, wy0, isSea) {
  for (let ly = 0; ly < T; ly++) {
    const R = pad + wy0 + (T - 1 - ly);
    if (R < 0 || R >= H) continue;
    for (let lx = 0; lx < T; lx++) {
      const px = px0 + lx;
      if (px < 0 || px >= W) continue;
      const p = R * W + px;
      if (isSea && isSea(r[p])) continue;
      r[p] = tile[(ly << 4) | lx];
    }
  }
}

/** Allied airfield. World Y increases up the runway, from the deflector at the bottom of the view. */
function paintAirbase(r, W, pad, E, K, isSea, plates = null, kit = null) {
  // Stamp cleaned PixelLab grass<->tarmac Wang transitions along the straight west/east apron verges (col 4 & col 16).
  if (kit) {
    const wangWest = kit.wang('grass_tarmac_apron', 10); // NE|SE upper=tarmac on east
    const wangEast = kit.wang('grass_tarmac_apron', 5);  // NW|SW upper=tarmac on west
    for (let wy0 = 0; wy0 < 336; wy0 += T) {
      stampKitTile(r, W, (RUNWAY_ROWS + 8) * T, pad, wangWest, 4 * T, wy0, isSea);
      stampKitTile(r, W, (RUNWAY_ROWS + 8) * T, pad, wangEast, 16 * T, wy0, isSea);
    }
  }

  const apron = plates?.apron ?? null;
  const deck = plates?.deck ?? null;
  const blast = plates?.blast ?? null;

  for (let y = 0; y < RUNWAY_ROWS * T; y++) {
    const row = (pad + y) * W - ORIGIN_X;
    const env = riverEnvelope(y);
    shapeRiver(r, row, y, env.leftEdge, env.rightEdge, E, isSea, null);

    // The apron necks east into the dirt highway. Leave its wheel ruts and
    // shoulders visible through the last few broken rows of concrete.
    const exit = Math.max(0, Math.min(1, (y - 372) / 78));
    const center = 135 + (valleyRoadCenterX(y) - 135) * exit;
    // Below y=336 keep apron flush to tile edges col 5 (79) and col 15 (254) so Wang curbs fill col 4 and col 16;
    // from y=336..371 align cleanly with the Wang curb edges (72 and 262) so there is zero flat step!
    const westSpan = y < 336 ? 56 : 63;
    const west = Math.round(center - (1 - exit) * westSpan - exit * ROAD_SHOULDER_HALF_WIDTH);
    const eastSpan = y < 336 ? 119 : Math.max(103, 127 - (y - 336) * 0.66);
    const east = Math.round(center + (1 - exit) * eastSpan + exit * ROAD_SHOULDER_HALF_WIDTH);
    if (y >= 450) continue;
    for (let x = west; x <= east; x++) {
      const px = x - ORIGIN_X;
      const d = x - 135;
      const u = Math.abs(d);
      const edge = Math.min(x - west, east - x);
      const b = y % 32;
      const wear = hash(x >> 1, b, 37);
      if (y >= 434 && y - 434 > 16 * hash(x >> 2, y >> 2, 41)) continue;

      // Tile-aligned 64x64 seamless PixelLab weathered concrete apron surface (deduplicates to 4x4 tiles!).
      let c = apron ? apron.sampleAt(px, y) : E[10];
      // Crisp 3-px dressed curb only along the tapered northern exit neck (straight y < 336 verges use the Wang tiles!).
      if (y >= 336 && edge < 3) c = edge === 0 ? E[7] : edge === 1 ? E[11] : E[8];

      // Parallel taxi strip with two curved lead-ins, parking bays & subtle oil stains (64-px periodic for clean dedup).
      if (y < 372 && x >= 179) {
        if (x >= 200 && x <= 232) {
          const bayY = (y % 64) - 34;
          const bayD = Math.hypot((x - 216) * 0.72, bayY);
          if (bayD < 7.5 && hash(x >> 1, (y % 64) >> 1, 79) < 0.42) c = bayD < 4 ? E[7] : E[8];
        }
        // Circular windsock / tie-down pad painted on the east apron at (244, 134), clear of parked_trucks & quonset_bay.
        const windD = Math.hypot(x - 244, y - 134);
        if (windD >= 5.5 && windD <= 7.2) c = E[12];
        else if (windD < 5.5) c = windD < 2 ? E[4] : E[8];
        if (x === 196 || x === 197 || (x > 197 && x < 230 && y % 64 === 36)) c = E[4];
        if (x >= 208 && x <= 232 && (y % 64 === 10 || y % 64 === 62)) c = E[12];
        if (x === 230 && Math.abs(y % 64 - 36) < 9) c = E[12];
        if ([82, 242].some(cy => Math.abs(Math.hypot(x - 179, y - cy) - 18) < 1)) c = E[4];
      }
      if (y < 372 && u <= 43) {
        const joint = y % 32 === 0 || u === 21;
        const dc = deck ? deck.sampleAt(px, y) : E[9];
        const texDark = dc === K || dc === E[6] || dc === E[7] || dc === E[8];
        c = joint || (texDark && wear < 0.25) ? E[7] : E[8];
        if (u === 43) c = E[6];
        if (u === 42) c = E[9];
        if (u === 40 || u === 39) c = E[12];
        // Subtle tire-rubber touchdown streaks along u in [5..14], y in [48..220] (32-px periodic inside zone).
        if (u >= 5 && u <= 14 && y >= 48 && y <= 220) {
          const streakLane = (u >= 6 && u <= 9) || (u >= 11 && u <= 13);
          const intensity = y >= 68 && y <= 168 ? 0.52 : 0.26;
          if (streakLane && hash(x, b >> 2, 67) < intensity) c = hash(x, b, 71) < 0.30 ? E[6] : E[7];
        }
        // Northbound runway designation, worn through at the slab joints.
        if (y >= 82 && y < 96 && u >= 2 && u <= 11) {
          const line = Math.floor((95 - y) / 2);
          const stencil = d < 0 ? [31, 1, 1, 15, 1, 1, 31] : [31, 16, 16, 31, 17, 17, 31];
          if (stencil[line] & (16 >> Math.floor((d < 0 ? d + 11 : d - 2) / 2))) c = E[12];
        }
        if (y >= 98 && y < 328 && u <= 1 && (y - 98) % 32 < 18) c = E[12];
        if ((y >= 50 && y < 76 || y >= 336 && y < 363) && u >= 6 && u < 36 && (u - 6) % 8 < 5) c = wear < 0.08 ? E[11] : E[12];
        if (y === 46 || y === 47 || y === 366 || y === 367) c = E[12];
        if (u >= 25 && u <= 31 && (y >= 122 && y < 148 || y >= 260 && y < 286)) c = E[11];
        if (y >= 12 && y <= 36 && u <= 30) {
          const rim = Math.min(30 - u, y - 12, 36 - y);
          c = rim === 0 ? K : rim === 1 ? E[10] : rim < 5 ? ((x + y) % 8 < 4 ? E[4] : E[7])
            : blast ? blast.sampleAt(px - 110, y + 6) : (u % 13 === 0 ? E[6] : [E[7], E[8], E[10], E[6]][y % 4]);
        }
      }
      if (y < 372 && (u === 46 || u === 47) && y % 32 < 4) c = y % 32 === 0 ? K : E[5];
      if (y >= 372 && Math.abs(x - center) < 1.3 && y % 20 < 12) c = E[4];
      r[row + x] = c;
    }
  }
}

/** Paint the Seg 4-5 east-shoulder dual-track railway corridor (x in [214..236], matching Sector1TerrainField!). */
function paintEastRailway(r, W, H, E, F, K, isSeaCode, isGrass, minR = 0, maxR = H - 1) {
  for (let R = minR; R <= maxR; R++) {
    const isSleeper = mod(R, 6) < 2;
    const isGlint = mod(R, 12) < 2;
    for (let lx = RAIL_LEFT_X - 3; lx <= RAIL_RIGHT_X + 6; lx++) {
      const px = lx - ORIGIN_X;
      if (px < 0 || px >= W) continue;
      const p = R * W + px;
      if (isSeaCode(r[p])) continue;

      if (lx > RAIL_RIGHT_X + 2) {
        if (isGrass(r[p])) r[p] = lx <= RAIL_RIGHT_X + 4 ? F[1] : F[6];
        continue;
      }
      const d1 = Math.abs(lx - RAIL_TRACK_1_X);
      const d2 = Math.abs(lx - RAIL_TRACK_2_X);
      const onRail = Math.abs(d1 - 2.0) <= 0.6 || Math.abs(d2 - 2.0) <= 0.6;
      if (onRail) r[p] = isGlint ? E[12] : E[11];
      else if (Math.abs(d1 - 2.8) <= 0.4 || Math.abs(d2 - 2.8) <= 0.4) r[p] = K;
      else if (isSleeper && (d1 <= 3.6 || d2 <= 3.6)) r[p] = mod(R, 6) === 0 ? E[14] : E[13];
      else if (lx <= RAIL_LEFT_X - 2) r[p] = E[10];
      else if (lx >= RAIL_RIGHT_X + 1) r[p] = E[6];
      else {
        // Calm crushed granite ballast (32-px tile-periodic macro bed — exact 2x16 tiles!)
        const g = hash(lx >> 1, mod(R, 32) >> 1, 89);
        r[p] = g > 0.75 ? E[9] : g > 0.25 ? E[8] : E[7];
      }
    }
  }
}

/** Paint a clean sculpted stone hillside railway tunnel portal for Seg 4 start. */
function paintRailTunnelPortal(r, W, H, pad, E, F, K) {
  const rBase = pad * T;
  for (let localWy = 6; localWy <= 93; localWy++) {
    const R = rBase + localWy;
    if (R < 0 || R >= H) continue;
    for (let lx = 202; lx <= 248; lx++) {
      const px = lx - ORIGIN_X;
      if (px < 0 || px >= W) continue;
      if (localWy < 44) {
        const dx = lx - 225;
        const dy = localWy - 26;
        if (lx < 204 || lx > 246 || localWy < 8) continue;
        const edgeW = lx <= 206 || localWy >= 42;
        const edgeE = lx >= 244 || localWy <= 9;
        if (localWy >= 38 && lx >= 208 && lx <= 242) {
          r[R * W + px] = localWy === 43 ? E[12] : localWy === 42 ? E[11] : ((lx % 7 === 0) ? E[7] : E[10]);
        } else if (edgeE) {
          r[R * W + px] = lx === 246 || localWy === 8 ? K : E[6];
        } else if (edgeW) {
          r[R * W + px] = lx === 204 ? E[12] : E[11];
        } else {
          const lit = (-dx + dy) * 0.03 + (valueNoise(lx, R, 10, 141) - 0.5) * 0.4;
          r[R * W + px] = lit > 0.12 ? E[10] : lit > -0.25 ? E[9] : E[8];
        }
      } else if (localWy <= 58) {
        if (lx < 204 || lx > 246) continue;
        const d1 = Math.abs(lx - RAIL_TRACK_1_X);
        const d2 = Math.abs(lx - RAIL_TRACK_2_X);
        if ((d1 <= 3.8 || d2 <= 3.8) && localWy <= 53) r[R * W + px] = localWy <= 49 ? K : E[6];
        else if (lx <= 212 || lx >= 238 || (lx >= 224 && lx <= 226)) r[R * W + px] = lx === 204 || lx === 224 ? E[12] : lx === 246 || lx === 226 ? K : E[10];
        else r[R * W + px] = E[11];
      } else if (localWy <= 92) {
        if (lx < 204 || lx > 246) continue;
        if (lx <= 210) r[R * W + px] = lx === 204 ? E[11] : E[9];
        else if (lx >= 240) r[R * W + px] = lx === 246 ? K : E[7];
        else r[R * W + px] = E[8];
      }
    }
  }
  paintEastRailway(r, W, H, E, F, K, () => false, () => false, rBase + 52, rBase + 92);
  const inBluff = (c) => c !== CODE.DEEP;
  paintSpruceTree(r, W, H, 215 - ORIGIN_X, rBase + 25, 6, 0.4, F, inBluff, inBluff);
  paintSpruceTree(r, W, H, 234 - ORIGIN_X, rBase + 21, 7, 1.8, F, inBluff, inBluff);
  paintSpruceTree(r, W, H, 224 - ORIGIN_X, rBase + 31, 6, 3.1, F, inBluff, inBluff);
}

// ── 5b. Wave 8 (q3) East-West Valley Cross Features (Stone Walls, Hedgerows, Mountain Stream, Stone Viaduct) ────

/** E-W Cross Feature A: Weathered Limestone Dry-Stone Field Wall & Sculpted Hedgerow with 5-px SE cast shadow. */
function paintEastWestStoneWall(r, W, H, wyCenter, rCenter, E, F, K, isSeaCode, isGrass, hasRail) {
  const rdCx = valleyRoadCenterX(wyCenter);
  const rRight = Math.ceil(valleyRiverCenterX(wyCenter) + valleyRiverHalfWidth(wyCenter)) + 5;
  // Subtle sunlit terraced pasture north of the dry-stone wall
  for (let dR = 5; dR <= 46; dR++) {
    const R = rCenter + dR;
    if (R < 0 || R >= H) continue;
    for (let lx = rRight; lx < 269; lx++) {
      const px = lx - ORIGIN_X;
      if (px < 0 || px >= W) continue;
      const p = R * W + px;
      if (r[p] === F[8] && dR < 40 - Math.round(4 * Math.sin(lx * 0.05))) r[p] = F[9];
    }
  }
  for (let lx = rRight; lx < 269; lx++) {
    const distRd = Math.abs(lx - rdCx);
    if (distRd < ROAD_SHOULDER_HALF_WIDTH + 1) continue;
    if (hasRail && lx >= RAIL_LEFT_X - 5 && lx <= RAIL_RIGHT_X + 5) continue;
    const isGatePier = distRd <= ROAD_SHOULDER_HALF_WIDTH + 4;
    // Gentle organic hillside contour curve so the stone wall feels hand-built, not a rigid ruler line!
    const wobble = Math.round(2.4 * Math.sin(lx * 0.036 + wyCenter * 0.02));
    const halfT = isGatePier ? 4 : 3;
    // Hard 5-px SE cast shadow south of wall
    for (let sh = 1; sh <= 5; sh++) {
      const R = rCenter + wobble - halfT - sh;
      const px = lx + Math.min(2, sh) - ORIGIN_X;
      if (px < 0 || px >= W || R < 0 || R >= H) continue;
      const p = R * W + px;
      if (isGrass(r[p])) r[p] = sh <= 2 ? F[1] : F[6];
      else if (r[p] >= E[2] && r[p] <= E[5]) r[p] = E[0];
    }
    // Weathered dry-stone blocks with varied lengths, warm limestone coping & dark south base
    const stonePhase = (lx + Math.floor(hash(lx >> 3, wyCenter, 209) * 3)) % 7;
    const joint = stonePhase === 0;
    const warmStone = hash(lx >> 3, wyCenter, 217) > 0.45;
    for (let dR = -halfT; dR <= halfT; dR++) {
      const R = rCenter + wobble + dR;
      const px = lx - ORIGIN_X;
      if (px < 0 || px >= W || R < 0 || R >= H) continue;
      const p = R * W + px;
      if (isSeaCode(r[p])) continue;
      if (dR === -halfT) r[p] = K;
      else if (dR === -halfT + 1) r[p] = E[7];
      else if (dR === halfT) r[p] = isGatePier ? E[12] : (joint ? E[8] : warmStone ? E[11] : E[10]);
      else if (dR === halfT - 1) r[p] = joint ? E[8] : warmStone ? E[10] : E[9];
      else r[p] = joint ? E[7] : E[9];
    }
  }
  // Lush dark-green sculpted hedgerow bushes overhanging sections of the stone wall (organic rural silhouette!)
  for (let lx = rRight + 8; lx < 262; lx += 13) {
    if (Math.abs(lx - rdCx) < ROAD_SHOULDER_HALF_WIDTH + 10) continue;
    if (hasRail && lx >= RAIL_LEFT_X - 12 && lx <= RAIL_RIGHT_X + 12) continue;
    if (hash(lx, wyCenter, 211) < 0.28) continue;
    const wobble = Math.round(2.4 * Math.sin(lx * 0.036 + wyCenter * 0.02));
    const rad = 5 + Math.floor(hash(lx, wyCenter, 213) * 4);
    const dyOff = hash(lx, wyCenter, 215) > 0.5 ? 4 : 2;
    paintSpruceTree(r, W, H, lx - ORIGIN_X, rCenter + wobble + dyOff, rad, lx * 0.23, F, isGrass, (c) => isGrass(c) || (c >= F[0] && c <= F[5]) || (c >= E[8] && c <= E[11]));
  }
}

/**
 * E-W Cross Feature B: Winding Highland Mountain Stream flowing E-W across the valley into the west river!
 * Uses non-water brook palette codes `F[11..14]` so `isDrawnWaterAt` stays 100.0% solid everywhere on `x >= 40.5`,
 * with a dressed-stone arch culvert carrying the golden highway & railway OVER the stream!
 */
function paintEastWestMountainStream(r, W, H, wyCenter, rCenter, E, F, K, isSeaCode, isGrass, hasRail) {
  const rdCx = valleyRoadCenterX(wyCenter);
  const rRight = Math.floor(valleyRiverCenterX(wyCenter) + valleyRiverHalfWidth(wyCenter)) - 1;
  const brook = [F[11], F[12], F[13], F[14]]; // deep shade, body, sunlit ripple, foam splash (non-water codes!)

  for (let lx = rRight; lx < 270; lx++) {
    const px = lx - ORIGIN_X;
    if (px < 0 || px >= W) continue;
    // Gentle organic S-meander across the valley
    const meander = Math.round(7.0 * Math.sin((lx - 40) * 0.028 + 0.5) + 2.5 * Math.cos(lx * 0.07));
    const hw = 5.5 + 1.2 * Math.sin(lx * 0.045);
    const onHighway = Math.abs(lx - rdCx) <= ROAD_SHOULDER_HALF_WIDTH + 2;
    const onRail = hasRail && lx >= RAIL_LEFT_X - 3 && lx <= RAIL_RIGHT_X + 3;

    for (let dR = -13; dR <= 13; dR++) {
      const R = rCenter + meander + dR;
      if (R < 0 || R >= H) continue;
      const p = R * W + px;
      if (isSeaCode(r[p])) {
        // White-water cascade splash where stream empties into the west river!
        if (Math.abs(dR) <= 4 && lx <= rRight + 2) r[p] = Math.abs(dR) <= 2 ? CODE.FOAM : CODE.LAP;
        continue;
      }
      if (onHighway || onRail) continue; // road & railway arch culverts painted right after!
      const ad = Math.abs(dR);
      if (ad > hw + 4.5) continue;
      if (ad > hw + 1.5) {
        // Organic rocky/gravel stream banks (dark shadowed north bank overhanging water, sunlit south bank!)
        if (dR > 0) r[p] = ad <= hw + 2.6 ? E[7] : (isGrass(r[p]) ? F[6] : E[1]);
        else r[p] = ad <= hw + 2.8 ? E[10] : (ad <= hw + 3.6 ? E[3] : E[2]);
      } else if (ad > hw) {
        // Wet bank rim
        r[p] = dR > 0 ? K : E[9];
      } else {
        // Sparkling blue-teal mountain brook current (north edge shadowed by bank, center bright ripple + sparse foam!)
        if (dR >= hw - 2.2) r[p] = brook[0];
        else {
          const wave = ((lx + R * 2) % 11 === 0) && Math.abs(dR) < hw - 2.4;
          const riffle = ((lx * 3 + dR * 5) & 15) < 4;
          if (wave && (lx % 7 < 3)) r[p] = brook[3];
          else if (riffle || dR < -hw + 2.5) r[p] = brook[2];
          else r[p] = brook[1];
        }
      }
    }
  }

  // Paint dressed-stone arch culvert bridges carrying the main highway (and east railway) cleanly OVER the brook!
  const paintCulvert = (cx, halfW) => {
    const m = Math.round(7.0 * Math.sin((cx - 40) * 0.028 + 0.5) + 2.5 * Math.cos(cx * 0.07));
    const cR = rCenter + m;
    for (let dR = -11; dR <= 11; dR++) {
      const R = cR + dR;
      if (R < 0 || R >= H) continue;
      for (let lx = Math.round(cx - halfW - 3); lx <= Math.round(cx + halfW + 5); lx++) {
        const px = lx - ORIGIN_X;
        if (px < 0 || px >= W) continue;
        const p = R * W + px;
        if (isSeaCode(r[p])) continue;
        const dx = lx - cx;
        // Cast shadow east of stone culvert parapet onto the stream!
        if (dx > halfW + 1) {
          if (Math.abs(dR) <= 8 && r[p] >= brook[0] && r[p] <= brook[3]) r[p] = brook[0];
          continue;
        }
        // Dressed stone parapet walls flanking the culvert deck
        if (Math.abs(dx) >= halfW - 1) {
          const isPost = Math.abs(dR) >= 9;
          if (dx < 0) r[p] = dx <= -halfW - 1 ? E[12] : isPost ? E[12] : E[10];
          else r[p] = dx >= halfW + 1 ? K : isPost ? E[7] : E[8];
        }
      }
    }
  };
  paintCulvert(rdCx, ROAD_SHOULDER_HALF_WIDTH);
  if (hasRail) paintCulvert(225, 13);
}

/** E-W Cross Feature C: Monumental Dressed-Stone Multi-Arch Aqueduct / Viaduct spanning E-W with 9-px SE shadow! */
function paintEastWestStoneViaduct(r, W, H, wyCenter, rCenter, E, F, K, isSeaCode, isGrass) {
  const rdCx = valleyRoadCenterX(wyCenter);
  const rRight = Math.ceil(valleyRiverCenterX(wyCenter) + valleyRiverHalfWidth(wyCenter)) + 1;
  const halfH = 8; // 17 px tall monumental stone viaduct spanning east-to-west!

  // 1. Long dramatic 9-px SE cast shadow across meadow, road, railway & river bank!
  for (let sh = 1; sh <= 9; sh++) {
    const R = rCenter - halfH - sh;
    if (R < 0 || R >= H) continue;
    for (let lx = rRight; lx < 270; lx++) {
      const px = lx - ORIGIN_X;
      if (px < 0 || px >= W) continue;
      const p = R * W + px;
      if (isSeaCode(r[p])) { r[p] = CODE.DEEP_SH; continue; }
      // Arch pier shadow buttresses extend 3 px deeper every 36 px!
      const isPier = Math.abs(lx - rdCx) > ROAD_SHOULDER_HALF_WIDTH + 4 && ((lx % 36) < 8);
      if (sh > 7 && !isPier) continue;
      if (isGrass(r[p])) r[p] = sh <= 4 ? F[1] : F[6];
      else if (r[p] >= E[2] && r[p] <= E[5]) r[p] = sh <= 4 ? E[0] : E[1];
      else if (r[p] >= E[8] && r[p] <= E[12]) r[p] = E[6];
    }
  }

  // 2. Dressed-stone viaduct deck, warm sunlit north parapet, central stone channel & massive buttress piers!
  for (let dR = -halfH; dR <= halfH; dR++) {
    const R = rCenter + dR;
    if (R < 0 || R >= H) continue;
    for (let lx = rRight; lx < 270; lx++) {
      const px = lx - ORIGIN_X;
      if (px < 0 || px >= W) continue;
      const p = R * W + px;
      if (isSeaCode(r[p])) continue;
      const distRd = Math.abs(lx - rdCx);
      const isKeystone = distRd <= 3;
      const isPierCap = distRd > ROAD_SHOULDER_HALF_WIDTH + 3 && ((lx % 36) < 8);
      const isJoint = (lx % 12 === 0);
      if (dR === halfH) r[p] = E[12]; // crisp sunlit NW coping
      else if (dR === halfH - 1 || dR === halfH - 2) r[p] = isPierCap || isKeystone ? E[12] : (isJoint ? E[8] : E[11]);
      else if (dR === -halfH) r[p] = K; // dark shadow face
      else if (dR === -halfH + 1) r[p] = E[6];
      else if (dR === -halfH + 2) r[p] = isPierCap ? E[8] : E[7];
      else if (Math.abs(dR) <= 2) {
        // Recessed stone aqueduct water channel running along the viaduct crest (sparkling non-water brook tone!)
        r[p] = dR === 2 ? F[11] : ((lx + R) % 9 < 2) ? F[13] : F[12];
      } else {
        // Dressed masonry walkway beside channel
        r[p] = isJoint ? E[8] : (dR > 0 ? E[10] : E[9]);
      }
    }
  }
}

/**
 * Wave 8 (q3) + Wave 11 Faceted Highland Granite Crag & 7-px Hard SE Cast Shadow Pass:
 * Sculpts every grey rock outcrop into crisp, angular polygonal granite facets with bright
 * sunlit NW tops, stepped mid-slate flanks, dark SE cliff faces, crisp ridge creases, and a
 * bold 7-px 45° SE cast shadow onto grass & dirt so rocks NEVER read as smoke blobs!
 */
function applyRockReliefAndShadows(r, W, H, E, F, K, isGrass) {
  const isRock = (c) => c >= E[6] && c <= E[12];
  const isDirt = (c) => c >= E[2] && c <= E[5];
  const at = (x, R) => (x < 0 || x >= W || R < 0 || R >= H ? 0 : r[R * W + x]);
  const N = W * H;
  const rockMask = new Uint8Array(N);
  const notRock = new Uint8Array(N);
  for (let p = 0; p < N; p++) {
    const rk = isRock(r[p]) ? 1 : 0;
    rockMask[p] = rk;
    notRock[p] = rk ^ 1;
  }
  const dIn = distanceField(notRock, W, H);
  const out = r.slice();

  for (let R = 0; R < H; R++) {
    for (let x = 0; x < W; x++) {
      const p = R * W + x;
      const c = r[p];
      if (rockMask[p]) {
        const d = dIn[p];
        const outW = !rockMask[R * W + Math.max(0, x - 1)];
        const outN = !rockMask[Math.min(H - 1, R + 1) * W + x];
        const outE = !rockMask[R * W + Math.min(W - 1, x + 1)];
        const outS = !rockMask[Math.max(0, R - 1) * W + x];
        const outSE2 = !rockMask[Math.max(0, R - 2) * W + Math.min(W - 1, x + 2)];
        const outSE3 = !rockMask[Math.max(0, R - 3) * W + Math.min(W - 1, x + 3)];
        const outSE5 = !rockMask[Math.max(0, R - 5) * W + Math.min(W - 1, x + 5)];
        const outNW2 = !rockMask[Math.min(H - 1, R + 2) * W + Math.max(0, x - 2)];
        const outNW4 = !rockMask[Math.min(H - 1, R + 4) * W + Math.max(0, x - 4)];

        // Crisp angular facet planes (piecewise flat planes + sharp ridge creases, zero blurry cloud gradients!)
        const fA = Math.floor((x * 0.65 + R * 0.35) / 9);
        const fB = Math.floor((x * 0.30 - R * 0.70) / 10);
        const facetId = hash(fA, fB, 913);
        const ridgeMod = ((x * 2 + R) % 13 + 13) % 13;
        const crackMod = ((x - R * 2) % 17 + 17) % 17;

        if (outS || outE) {
          // Hard selective dark cliff-foot outline on SE edge
          out[p] = K;
        } else if (outSE2 || (d <= 2.4 && (outSE3 || outS || outE))) {
          // Steep shadowed SE rock cliff face
          out[p] = E[6];
        } else if (outSE5 && d <= 5.2) {
          // Lower shaded granite escarpment with faceted ledge breaks
          out[p] = facetId < 0.45 ? E[7] : E[8];
        } else if (outN || outW) {
          // Crisp sunlit NW rock rim highlight
          out[p] = E[12];
        } else if (outNW2 || (outNW4 && d <= 4.5)) {
          // Sunlit NW bevel table
          out[p] = facetId > 0.35 ? E[11] : E[10];
        } else if (d >= 6.0) {
          // Raised flat-shaded top plateau with crisp sunlit NW lip & angular fracture crease
          if (ridgeMod === 0) out[p] = E[7];
          else if (ridgeMod === 1) out[p] = E[12];
          else if (crackMod === 0 && facetId < 0.55) out[p] = E[7];
          else out[p] = facetId > 0.45 ? E[11] : E[10];
        } else {
          // Mid faceted granite flanks (angular flat planes, bright NW vs cool shaded SE)
          if (ridgeMod === 0) out[p] = E[7];
          else if (ridgeMod === 1) out[p] = E[11];
          else out[p] = facetId > 0.60 ? E[10] : facetId > 0.28 ? E[9] : E[8];
        }
        continue;
      }
      if (isGrass(c) || isDirt(c)) {
        // Bold 7-px 45° SE hard cast shadow onto meadow & dirt!
        let near = false, far = false;
        for (let k = 1; k <= 7; k++) {
          if (isRock(at(x - k, R + k)) || (k <= 4 && (isRock(at(x - k, R)) || isRock(at(x, R + k))))) {
            if (k <= 4) near = true;
            else far = true;
            break;
          }
        }
        if (near) out[p] = isGrass(c) ? F[1] : E[0];
        else if (far) out[p] = isGrass(c) ? F[6] : E[1];
      }
    }
  }
  r.set(out);
}

/**
 * Wave 8 (q3) + Wave D1 ASYMMETRIC Armoured Fortress & Boss Arena Deck (`fortress_approach` & `boss_deck`):
 *   - ZERO mirror symmetry! ZERO repeating octagon hatch wallpaper! ZERO uniform stamped concrete!
 *   - Running-bond staggered concrete slab courses with weathered slab variation and hairline joint cracks.
 *   - ONE large recessed dark blast-bay / subterranean turbine pit offset asymmetrically to the west-center
 *     (`x 46..128, by 112..272`), giving the boss arena a bold dark anchor (`V <= 0.10`) with reversed concavity bevels.
 *   - Realistic asymmetric artillery impact crater with recessed concave rim, radial concrete fractures &
 *     kicked-up highland rubble apron (`(165, 174)`), plus a dark power conduit linking pit to east rail.
 *   - Northern recessed industrial drainage grate & sump channel (`x 148..190, by 338..366`) draining east,
 *     paired with a breached west-north highland earthworks / turf encroachment berm (`x 36..84, by 294..360`).
 *   - Southern riveted armor maintenance hatch (`x 62..106, by 68..98`), weathered tread scuff tracks, and
 *     an asymmetric east-south gravel earthwork verge (`x 221..238, by 72..126`).
 *   - ONE asymmetric E-W heavy steel service gantry bridge with crane cab & 8-px hard SE cast shadow!
 *   - Engineered so the gunmetal & red-oxide S-1 Iron Colossus pops with maximum figure-ground separation!
 */
function paintArmouredDeckBody(r, W, H, localWyOfR, minLocalWy, maxLocalWy, E, F, K, isBossLoop, plates = null) {
  const period = 384; // Full 384-px > 360-px screen period (6 x 64); shared 1:1 between boss_deck & fortress_approach!
  const yOff = isBossLoop ? 0 : 80;
  // Exact 16-px tile-aligned asymmetric landmarks (px = lx - ORIGIN_X = lx + 1):
  //   - West blast-deflector pit: px 48..111 (4 tiles = 64 px), by 112..271 (10 tiles = 160 px)
  //   - East-center command turntable pad: px 128..191 (4 tiles = 64 px), by 192..255 (4 tiles = 64 px)
  const pitX0 = 47, pitX1 = 110, pitY0 = 112, pitY1 = 271;
  const padX0 = 127, padX1 = 190, padY0 = 192, padY1 = 255;
  const deckTex = plates?.deck ?? null;
  const padTex = plates?.pad ?? null;
  const blastTex = plates?.blast ?? null;

  for (let R = 0; R < H; R++) {
    const lwy = localWyOfR(R);
    if (lwy < minLocalWy || lwy > maxLocalWy) continue;
    const by = mod(lwy - yOff, period);
    const panelY = mod(by, 32);

    for (let lx = 14; lx <= 256; lx++) {
      const px = lx - ORIGIN_X;
      if (px < 0 || px >= W) continue;

      // 1. Asymmetric outer fortress retaining walls (WEST: stepped armored bastion parapet; EAST: narrow drainage wall)
      if (lx <= 33) {
        const dIn = 33 - lx;
        const isButtress = mod(by, 64) < 22;
        if (dIn === 0) r[R * W + px] = K;
        else if (dIn === 1) r[R * W + px] = E[7];
        else if (dIn >= 15) r[R * W + px] = E[12];
        else if (isButtress) r[R * W + px] = E[11];
        else r[R * W + px] = ((lx % 12 === 0) || (panelY === 0)) ? E[8] : E[9];
        continue;
      }
      if (lx >= 239) {
        const dIn = lx - 239;
        const isButtress = mod(by + 32, 64) < 18;
        if (dIn === 0) r[R * W + px] = E[12];
        else if (dIn === 1) r[R * W + px] = E[11];
        else if (dIn >= 13) r[R * W + px] = K;
        else if (isButtress) r[R * W + px] = E[8];
        else r[R * W + px] = ((lx % 10 === 0) || (panelY === 0)) ? E[7] : E[9];
        continue;
      }

      // Hard cast shadow cast eastward from west retaining parapet (4-6 px)
      const westSh = mod(by, 64) < 22 ? 6 : 4;
      if (lx > 33 && lx <= 33 + westSh) {
        r[R * W + px] = lx <= 35 ? E[6] : E[7];
        continue;
      }

      // 2. ONE large recessed dark armored blast-deflector bay offset asymmetrically to WEST-CENTER!
      if (lx >= pitX0 && lx <= pitX1 && by >= pitY0 && by <= pitY1) {
        const dW = lx - pitX0, dE = pitX1 - lx, dS = by - pitY0, dN = pitY1 - by;
        if (dN <= 1 || dW <= 1) { r[R * W + px] = E[6]; continue; }
        if (dS === 0 || dE === 0) { r[R * W + px] = E[12]; continue; }
        if (dS === 1 || dE === 1) { r[R * W + px] = E[11]; continue; }
        if (dN <= 5 || dW <= 4) {
          r[R * W + px] = (dN <= 3 || dW <= 2) ? K : E[6];
          continue;
        }
        r[R * W + px] = blastTex ? blastTex.sampleAt(px - 48, by - pitY0) : E[6];
        continue;
      }

      // 2b. Monumental 64x64 asymmetric octagonal armored command landing pad (east-center staging zone)
      if (lx >= padX0 && lx <= padX1 && by >= padY0 && by <= padY1) {
        r[R * W + px] = padTex ? padTex.sampleAt(px - 128, by - padY0) : E[10];
        continue;
      }

      // 3. Single ASYMMETRIC recessed armored supply rail track on the EAST side (`x 198..220`)
      if (lx >= 198 && lx <= 220) {
        const tx = lx - 198;
        if (tx === 0) r[R * W + px] = K;
        else if (tx === 1) r[R * W + px] = E[6];
        else if (tx === 22) r[R * W + px] = E[12];
        else if (tx === 21) r[R * W + px] = E[11];
        else if (tx === 5 || tx === 17) r[R * W + px] = mod(by, 8) < 2 ? E[12] : E[10];
        else if (tx === 6 || tx === 18) r[R * W + px] = K;
        else if (mod(by, 8) < 2 && tx >= 3 && tx <= 19) r[R * W + px] = E[6];
        else r[R * W + px] = E[7];
        continue;
      }

      // 4. Recessed dark power conduits linking west blast-deflector pit -> command pad -> east supply rail
      if (((lx >= 111 && lx <= 126) || (lx >= 191 && lx <= 197)) && by >= 218 && by <= 229) {
        if (by === 229) r[R * W + px] = E[6];
        else if (by === 218) r[R * W + px] = E[12];
        else if (by >= 226) r[R * W + px] = K;
        else r[R * W + px] = ((lx % 8) < 2) ? E[6] : E[7];
        continue;
      }
      if (lx >= 111 && lx <= 197 && by >= 118 && by <= 126) {
        if (by === 126) r[R * W + px] = E[6];
        else if (by === 118) r[R * W + px] = E[12];
        else if (by >= 124) r[R * W + px] = K;
        else r[R * W + px] = ((lx % 8) < 2) ? E[6] : E[7];
        continue;
      }

      // 4b. Northern ASYMMETRIC recessed blast-vent grate & drainage culvert (tile-aligned `px 144..191, by 336..367`)
      if (lx >= 143 && lx <= 190 && by >= 336 && by <= 367) {
        const dW = lx - 143, dE = 190 - lx, dS = by - 336, dN = 367 - by;
        if (dN === 0 || dW === 0) r[R * W + px] = E[6];
        else if (dS === 0 || dE === 0) r[R * W + px] = E[12];
        else if (dN <= 2 || dW <= 2) r[R * W + px] = K;
        else if (dS === 1 || dE === 1) r[R * W + px] = E[11];
        else r[R * W + px] = blastTex ? blastTex.sampleAt(px - 144, by - 336) : K;
        continue;
      }
      if (lx >= 191 && lx <= 197 && by >= 348 && by <= 356) {
        if (by === 356) r[R * W + px] = E[6];
        else if (by === 348) r[R * W + px] = E[12];
        else if (by >= 353) r[R * W + px] = K;
        else r[R * W + px] = ((lx % 4) < 2) ? E[7] : E[6];
        continue;
      }

      // 4c. Southern ASYMMETRIC riveted armor maintenance hatch (tile-aligned `px 64..111, by 64..95`)
      if (lx >= 63 && lx <= 110 && by >= 64 && by <= 95) {
        const dW = lx - 63, dE = 110 - lx, dS = by - 64, dN = 95 - by;
        const isLug = (dW >= 4 && dW <= 7 || dE >= 4 && dE <= 7) && (dS >= 4 && dS <= 7 || dN >= 4 && dN <= 7);
        if (dS === 0 || dE === 0) r[R * W + px] = K;
        else if (dS === 1 || dE === 1) r[R * W + px] = E[6];
        else if (dN === 0 || dW === 0) r[R * W + px] = E[12];
        else if (dN === 1 || dW === 1) r[R * W + px] = E[11];
        else if (Math.abs(lx - 86) <= 1) r[R * W + px] = lx === 86 ? K : E[7];
        else if (isLug) r[R * W + px] = (dN >= 4 && dN <= 5 || dW >= 4 && dW <= 5) ? E[14] : E[13];
        else if (dN <= 4 || dW <= 4) r[R * W + px] = E[9];
        else r[R * W + px] = (mod(by, 10) === 0) ? E[7] : E[8];
        continue;
      }

      // 4d. Breached west-north highland earthworks & broken-slab turf encroachment (`lx 36..80, by 294..358`)
      if (lx >= 36 && lx <= 80 && by >= 294 && by <= 358) {
        const nx = (lx - 40) / 36;
        const ny = (by - 326) / 28;
        const wob = (valueNoise(lx, by, 14, 179) - 0.5) * 0.42;
        const ed = nx * nx + ny * ny + wob;
        if (ed < 0.88) {
          if (ed < 0.34 && lx <= 56) {
            r[R * W + px] = valueNoise(lx, by, 10, 181) > 0.52 ? F[7] : F[6];
          } else if (ed < 0.62) {
            const n = valueNoise(lx, by, 12, 187);
            r[R * W + px] = n > 0.64 ? E[3] : n > 0.30 ? E[2] : E[1];
          } else {
            r[R * W + px] = valueNoise(lx, by, 10, 191) > 0.48 ? E[2] : E[8];
          }
          continue;
        }
      }

      // 4e. Asymmetric east-south gravel/earthwork drift tucked against east drainage wall (`lx 221..238, by 72..126`)
      if (lx >= 221 && lx <= 238 && by >= 72 && by <= 126) {
        const nx = (238 - lx) / 16;
        const ny = (by - 98) / 25;
        const wob = (valueNoise(lx, by, 12, 193) - 0.5) * 0.38;
        const ed = nx * nx + ny * ny + wob;
        if (ed < 0.84) {
          if (ed < 0.30 && lx >= 232) r[R * W + px] = F[6];
          else if (ed < 0.58) r[R * W + px] = valueNoise(lx, by, 10, 197) > 0.55 ? E[2] : E[1];
          else r[R * W + px] = E[8];
          continue;
        }
      }

      // 4f. Realistic asymmetric artillery impact crater & rubble apron (`(158, 160)`, clear of conduit & command pad!)
      const cdx = lx - 158;
      const cdy = by - 160;
      const crNoise = (valueNoise(lx, by, 12, 157) - 0.5) * 0.32 + (valueNoise(lx, by, 24, 163) - 0.5) * 0.22;
      const crDist = Math.hypot(cdx / 15.0, cdy / 13.5) + crNoise;
      if (crDist < 0.96) {
        if (crDist < 0.56) {
          const lit = (cdx * 0.65 - cdy * 0.75) / 13;
          if (crDist < 0.26) r[R * W + px] = K;
          else if (lit < -0.22) r[R * W + px] = K;
          else if (lit < 0.08) r[R * W + px] = E[6];
          else if (lit < 0.32) r[R * W + px] = E[7];
          else r[R * W + px] = E[9];
        } else if (crDist < 0.76) {
          const lit = (cdx * 0.65 - cdy * 0.75) / 15;
          if (lit > 0.28) r[R * W + px] = E[11];
          else if (crNoise > 0.06) r[R * W + px] = E[1];
          else r[R * W + px] = E[7];
        } else {
          r[R * W + px] = (crNoise > 0.08 && cdx > -4) ? E[2] : E[8];
        }
        continue;
      }

      // 5. Base tile-aligned 64x64 seamless PixelLab interlocking armored deck plating (4x4 = 16 unique tiles!)
      let c = deckTex ? deckTex.sampleAt(px, by) : E[10];
      // Subtle twin armored tread scuff lanes leading north from service gantry toward command pad
      if (by >= 60 && by <= 116 && (Math.abs(lx - 138) <= 2 || Math.abs(lx - 152) <= 2)) {
        if (mod(by, 6) < 4) c = c === E[10] ? E[9] : E[8];
      }
      r[R * W + px] = c;
    }
  }

  // 5. Asymmetric E-W Heavy Armored Service Gantry Bridge (`by in [32..56]`) with east crane cab & 8-px SE shadow!
  const g0 = 32, g1 = 56;
  for (let R = 0; R < H; R++) {
    const lwy = localWyOfR(R);
    if (lwy < minLocalWy || lwy > maxLocalWy) continue;
    const by = mod(lwy - yOff, period);
    if (by >= g0 - 8 && by < g0) {
      for (let lx = 34; lx <= 238; lx++) {
        const px = lx - ORIGIN_X;
        if (px < 0 || px >= W) continue;
        r[R * W + px] = by >= g0 - 3 ? K : E[6];
      }
      continue;
    }
    if (by >= g0 && by <= g1) {
      for (let lx = 34; lx <= 238; lx++) {
        const px = lx - ORIGIN_X;
        if (px < 0 || px >= W) continue;
        const inCab = lx >= 152 && lx <= 190 && by >= g0 + 2 && by <= g1 - 2;
        if (inCab) {
          if (by === g1 - 2 || lx === 152) r[R * W + px] = E[12];
          else if (by === g0 + 2 || lx === 190) r[R * W + px] = K;
          else if (by >= g0 + 7 && by <= g1 - 7 && lx >= 160 && lx <= 180) r[R * W + px] = E[14];
          else r[R * W + px] = E[9];
        } else if (by === g1) r[R * W + px] = E[12];
        else if (by === g1 - 1) r[R * W + px] = E[11];
        else if (by === g0) r[R * W + px] = K;
        else if (by === g0 + 1) r[R * W + px] = E[6];
        else if (by === g0 + 3 && lx < 130) r[R * W + px] = ((lx + by) & 7) < 4 ? E[14] : E[6];
        else r[R * W + px] = ((lx % 24 === 0) ? E[8] : E[10]);
      }
    }
  }
}

/** Paint the Seg 6 Fortress Outer Perimeter Wall & Gatehouse spanning the valley at localWy = 36..80. */
function paintFortressGateWall(r, W, H, pad, E, F, K, isSeaCode, isGrass) {
  const rBase = pad * T;
  for (let lwy = 26; lwy < 36; lwy++) {
    const R = rBase + lwy;
    for (let lx = 0; lx < 270; lx++) {
      const px = lx - ORIGIN_X;
      if (px < 0 || px >= W) continue;
      const p = R * W + px;
      if (isSeaCode(r[p])) r[p] = CODE.DEEP_SH;
      else if (isGrass(r[p])) r[p] = lwy >= 31 ? F[1] : F[6];
      else if (r[p] >= E[2] && r[p] <= E[5]) r[p] = E[0];
    }
  }
  for (let lwy = 36; lwy <= 80; lwy++) {
    const R = rBase + lwy;
    for (let lx = 0; lx < 270; lx++) {
      const px = lx - ORIGIN_X;
      if (px < 0 || px >= W) continue;
      if (lx >= 122 && lx <= 178) {
        if (lx === 122 || lx === 178) r[R * W + px] = lx === 122 ? E[12] : K;
        else if (lwy === 36 || lwy === 37) r[R * W + px] = E[8];
        else if (lwy >= 44 && lwy <= 52) r[R * W + px] = ((lx + lwy) & 7) < 4 ? E[7] : E[14];
        else r[R * W + px] = (mod(lx, 14) === 0) ? E[8] : E[10];
        continue;
      }
      if (lx >= 212 && lx <= 238) {
        if (lx === 212 || lx === 238) r[R * W + px] = lx === 212 ? E[12] : K;
        else if (lwy <= 64) {
          const d1 = Math.abs(lx - RAIL_TRACK_1_X);
          const d2 = Math.abs(lx - RAIL_TRACK_2_X);
          const onRail = Math.abs(d1 - 2) <= 0.6 || Math.abs(d2 - 2) <= 0.6;
          r[R * W + px] = onRail ? E[12] : mod(lwy, 6) < 2 ? E[13] : E[8];
        } else r[R * W + px] = E[10];
        continue;
      }
      if (lx >= 2 && lx <= 38 && lwy <= 54) {
        if (lwy <= 44 && lx >= 6 && lx <= 30) r[R * W + px] = ((lx % 4 === 0) ? E[7] : K);
        else if (lwy === 54 || lx === 2) r[R * W + px] = E[12];
        else if (lwy === 36 || lx === 38) r[R * W + px] = K;
        else r[R * W + px] = E[9];
        continue;
      }
      const isBastion = (lx >= 42 && lx <= 66) || (lx >= 100 && lx <= 121) || (lx >= 179 && lx <= 200);
      const wallTop = isBastion ? 74 : 66;
      if (lwy > wallTop) continue;
      if (lwy === 36) r[R * W + px] = K;
      else if (lwy <= 42) r[R * W + px] = ((lx % 12) < 2) ? K : E[7];
      else if (lwy === wallTop) r[R * W + px] = E[12];
      else if (lwy === wallTop - 1) r[R * W + px] = E[11];
      else if (lwy >= 48 && lwy <= 56 && mod(lx, 16) < 5) r[R * W + px] = E[6];
      else r[R * W + px] = ((lx % 16 === 0) ? E[8] : E[10]);
    }
  }
}

function makeValleyAvoidBands(hasRail) {
  const bands = [
    // Keep landmark boxes east of the west river channel (watermill can kiss bank at x=36..38)
    { x0: 0, x1: 35, y0: 0, y1: VALLEY_H },
    // E-W dry-stone walls, mountain stream & elevated stone viaduct
    { x0: 0, x1: 270, y0: 204, y1: 228 },
    { x0: 0, x1: 270, y0: 1420, y1: 1444 },
    { x0: 0, x1: 270, y0: 526, y1: 562 },
    { x0: 0, x1: 270, y0: 1020, y1: 1054 },
    // Bridge spur roads (west) & full E-W crossroads (810, 1650)
    { x0: 0, x1: 175, y0: 374, y1: 406 },
    { x0: 0, x1: 270, y0: 794, y1: 826 },
    { x0: 0, x1: 175, y0: 1214, y1: 1246 },
    { x0: 0, x1: 270, y0: 1634, y1: 1666 },
  ];
  // Curving golden dirt supply highway keep-clear envelope
  for (let wy = 0; wy < VALLEY_H; wy += 32) {
    const c0 = valleyRoadCenterX(wy);
    const c1 = valleyRoadCenterX(wy + 32);
    bands.push({
      x0: Math.floor(Math.min(c0, c1) - ROAD_SHOULDER_HALF_WIDTH - 2),
      x1: Math.ceil(Math.max(c0, c1) + ROAD_SHOULDER_HALF_WIDTH + 2),
      y0: wy,
      y1: wy + 32,
    });
  }
  if (hasRail) {
    bands.push({ x0: RAIL_LEFT_X - 8, x1: RAIL_RIGHT_X + 10, y0: 0, y1: VALLEY_H });
  }
  return bands;
}

const VALLEY_CORE_SPAWNS = [
  ...BRIDGE_SLOTS.flatMap((by) => [
    { id: 'bridge_west', x: 24, y: by },
    { id: 'bridge_east', x: 56, y: by },
  ]),
  { id: 'hangar_e', x: 205, y: 460 },
  { id: 'convoy', x: 135, y: 575 },
  { id: 'landship', x: 59, y: 570 },
  { id: 'bunker_w', x: 40, y: 365 },
];

// ── 6. Main Config Export ────────────────────────────────────────────────────────────────────────────────────────

export function define({ P, root }) {
  const { K } = P;
  const S = P.ramps.sea;     // 12 colours: jewel-teal river
  const F = P.ramps.foliage; // 11 colours: [0..5] blue-green pine, [6..10] sunlit emerald meadow
  const E = P.ramps.earth;   // 15 colours: [0..5] golden dirt/bank, [6..12] rock/stone/concrete, [13..14] iron/sleeper

  // Committed 48x48 seamless NB3 Emerald Foothills textures mapped strictly onto core_s1 palette ramps
  const nb3Meadow = loadNb3BiomeTexture(root, 'assets/tiles/sources/nb3_core_s1_meadow.png', P, F.slice(6, 11));
  const nb3Canopy = loadNb3BiomeTexture(root, 'assets/tiles/sources/nb3_core_s1_canopy.png', P, F.slice(0, 6));
  const nb3Earth = loadNb3BiomeTexture(root, 'assets/tiles/sources/nb3_core_s1_earth.png', P, E.slice(0, 6));

  // Committed 64x64 PixelLab armored deck & airfield apron plates (exact palette-locked to core_s1.json)
  const plPlates = {
    deck: loadNb3BiomeTexture(root, 'assets/tiles/sources/pl_core_s1_deck_plate.png', P, [K, ...E.slice(6, 15)], { mode: 'exact' }),
    pad: loadNb3BiomeTexture(root, 'assets/tiles/sources/pl_core_s1_command_pad.png', P, [K, ...E.slice(6, 15)], { mode: 'exact' }),
    blast: loadNb3BiomeTexture(root, 'assets/tiles/sources/pl_core_s1_blast_deflector.png', P, [K, ...E.slice(6, 15)], { mode: 'exact' }),
    apron: loadNb3BiomeTexture(root, 'assets/tiles/sources/pl_core_s1_apron_worn.png', P, [K, ...E.slice(0, 15)], { mode: 'exact' }),
  };
  let stageKit = null;

  const isBank = (c) => c === K || (c >= E[0] && c <= E[5]);
  const isGrass = (c) => c >= F[6] && c <= F[10];
  const isCanopy = (c) => c >= F[0] && c <= F[5];
  const canPineShadow = (c) => isGrass(c) || (c >= E[2] && c <= E[5]);
  const canPineCrown = (c) => isGrass(c) || isCanopy(c) || (c >= E[6] && c <= E[12]);

  const paving = {
    slab: E[10],
    joint: E[8],
    asphalt: E[7],
    patch: E[6],
    paint: E[12],
    shoulder: E[6],
    kerbLit: E[12],
    kerbDark: E[7],
    lip: E[11],
    face: E[7],
    wall: K,
  };

  return {
    kit: { index: 'assets/tiles/core_s1/kit.json' },
    water: {
      material: RIVER,
      roles: rolesFromRamp(S),
      weave: 'nb3_harbor',
      layers: riverLayers(),
      beach: { isSand: isBank, fill: E[3], wet: [E[0], E[1]] },
      hardEdgeTiles: /^(river_rock|deck_)/,
      glint: ['D4', 'D5', 'F1'],
    },
    semantic: {
      waterKind: K_WATER,
      classOf: (k) => k,
      defaultClass: K_TURF,
      smoothR: 0,
    },
    material(ctx) {
      const { i, j, k, wd, chunk, x, worldY } = ctx;
      if (chunk.id === 'rail_entry_overlay') return ROCK;
      if (k === K_DECK) return DECK;
      if (wd === 1) return BANK;
      if (k === K_ROCK) return ROCK;
      if (k === K_PINE) return PINE;
      if (chunk.id !== 'boss_deck' && chunk.id !== 'fortress_approach') {
        const wy = mod(worldY, VALLEY_H);
        if (x >= 58 && x <= 250 && Math.abs(x - valleyRoadCenterX(wy)) > ROAD_SHOULDER_HALF_WIDTH + 14) {
          if (hash(i >> 1, j >> 1, 31) < 0.12 && hash(i, j, 33) < 0.72) return DIRT;
        }
      }
      return MEADOW;
    },
    repair(a, b, { chunk }) {
      if (chunk.id === 'rail_entry_overlay') return undefined;
      if ((a === PINE || a === DIRT) && b !== MEADOW) return MEADOW;
      if (a === ROCK && (b === RIVER || b === BANK || b === PINE || b === DIRT)) return MEADOW;
      if (a === BANK && b === DECK) return MEADOW;
      if (a === MEADOW && b === RIVER) return BANK;
      if (a === DECK && (b === RIVER || b === BANK)) return MEADOW;
      return undefined;
    },
    bases: (kit) => {
      stageKit = kit;
      return {
      [RIVER]: [['river', new Uint8Array(256).fill(CODE.DEEP)]],
      // Seamless 3x3 (48x48) NB3 Emerald Foothills textures (9 tiles each, indexed via pickNb3Index)
      [BANK]: nb3Earth.baseEntries('bank'),
      [MEADOW]: nb3Meadow.baseEntries('meadow'),
      [PINE]: nb3Canopy.baseEntries('canopy'),
      [DIRT]: nb3Earth.baseEntries('dirt'),
      // 3x3 seamless quilted PixelLab highland granite rock macro block (9 tiles, indexed by (col%3, row%3))
      [ROCK]: [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => [`rock_m_r${r}c${c}`, kit.tile(`rock_macro_r${r}c${c}`)])),
      [DECK]: [0, 1, 2].flatMap((v) =>
        [0, 1, 2, 3].map((k) => [`deck_v${v}_${k}`, concreteSlab(paving, v, (k & 2) !== 0, (k & 1) !== 0)]),
      ),
      };
    },
    transitions: [
      { lo: RIVER, up: BANK, name: 'river_bank', make: (m) => wangRiverBank(m, nb3Earth.tiles[0]) },
      { lo: RIVER, up: ROCK, name: 'river_rock', make: (m, kit) => wangRiverRock(E, K, m, kit.tile('rock_v0')) },
      { lo: BANK, up: MEADOW, name: 'bank_meadow', make: (m, kit) => kit.wang('bank_meadow', m) },
      { lo: MEADOW, up: PINE, name: 'meadow_pine', make: (m, kit) => kit.wang('meadow_pine', m) },
      { lo: MEADOW, up: DIRT, name: 'meadow_dirt', make: (m, kit) => kit.wang('meadow_dirt', m) },
      { lo: MEADOW, up: ROCK, name: 'meadow_rock', make: (m, kit) => kit.wang('meadow_rock', m) },
      { lo: MEADOW, up: DECK, name: 'meadow_deck', make: (m) => wangGroundDeck(paving, F[1], F[6], m, nb3Meadow.tiles[0]) },
      { lo: ROCK, up: DECK, name: 'rock_deck', make: (m, kit) => wangGroundDeck(paving, K, E[6], m, kit.tile('rock_v0')) },
    ],
    pickBase(m, ids, i, j) {
      if (m === MEADOW || m === PINE || m === BANK || m === DIRT) {
        return ids[pickNb3Index(i, j)];
      }
      if (m === ROCK) {
        // Seamless 3x3 PixelLab macro tiling (note row j grows north, macro row 0 is north -> mod(2 - j, 3))
        return ids[mod(2 - j, 3) * 3 + mod(i, 3)];
      }
      if (m === DECK) {
        const stain = hash(i, j, 44) < 0.72 ? 0 : 1 + Math.floor(hash(i, j, 45) * 2);
        return ids[stain * 4 + ((i & 1) === 0 ? 2 : 0) + ((j & 1) === 1 ? 1 : 0)];
      }
      return ids[Math.floor(hash(i, j, 40 + m) * ids.length)];
    },

    landPass(r, W, H, { chunk, sea, padRows, wyOfR, worldYOfR }) {
      const isSea = sea.isSeaCode;

      if (chunk.id === 'rail_entry_overlay') {
        r.fill(CODE.DEEP);
        paintRailTunnelPortal(r, W, H, padRows, E, F, K);
        return { kind: 'rail_portal' };
      }

      // 1. Forest canopy hard 5-px SE cast shadows & rim highlights (tufts: null preserves our painterly 48x48 NB3 meadow!)
      const cm = canopyAndMeadow(r, W, H, {
        isGrass,
        isCanopy,
        rimLit: F[4],
        rimDark: F[0],
        shadowLen: 5,
        shadowOf: (c) => (c === F[10] ? F[7] : c === F[9] ? F[6] : c === F[8] ? F[1] : F[0]),
        tufts: null,
      });

      // 2. Boss Arena Deck (`boss_deck`)
      if (chunk.id === 'boss_deck') {
        paintArmouredDeckBody(r, W, H, wyOfR, -padRows * T, (BOSS_ROWS + padRows) * T, E, F, K, true, plPlates);
        paintValleyCliffFlanks(r, W, H, wyOfR, -padRows * T, (BOSS_ROWS + padRows) * T, E, F, K);
        return { ...cm, kind: 'boss_deck' };
      }

      // 3. Seg 6 Fortress Approach (`fortress_approach`) — aligned 1:1 with boss_deck's 384-px cycle for clean tile dedup!
      if (chunk.id === 'fortress_approach') {
        paintGoldenHighway(r, W, H, worldYOfR, E, F, K, isSea, isGrass, -64, 38, nb3Earth);
        paintEastRailway(r, W, H, E, F, K, isSea, isGrass, 0, padRows * T + 38);
        paintFortressGateWall(r, W, H, padRows, E, F, K, isSea, isGrass);
        paintArmouredDeckBody(r, W, H, wyOfR, 80, APPROACH_H + padRows * T, E, F, K, false, plPlates);
        paintValleyCliffFlanks(r, W, H, (R) => wyOfR(R) - 80, 0, APPROACH_H + padRows * T - 80, E, F, K);
        return { ...cm, kind: 'fortress_approach' };
      }

      // 4. Valley chunks (`valley_loop` & `valley_rail_loop`)
      const hasRail = chunk.id === 'valley_rail_loop';

      // Dedicated rock outcrop relief & hard 5-px SE cast shadows onto meadow/dirt!
      applyRockReliefAndShadows(r, W, H, E, F, K, isGrass);

      // Riverbank west-cliff cast shadow onto the west edge of the jewel-teal river
      for (let R = 0; R < H; R++) {
        const wy = mod(worldYOfR(R), VALLEY_H);
        const rLeft = valleyRiverCenterX(wy) - valleyRiverHalfWidth(wy);
        for (let lx = Math.max(0, Math.floor(rLeft)); lx <= Math.ceil(rLeft) + 4; lx++) {
          const px = lx - ORIGIN_X;
          if (px < 0 || px >= W) continue;
          const p = R * W + px;
          if (isSea(r[p]) && lx < rLeft + 3.2) r[p] = CODE.DEEP_SH;
        }
      }

      // E-W Cross Feature 1: Dry-stone field walls & sculpted hedgerows (gated off airbase_runway so zero stubs poke from tarmac!)
      if (chunk.id !== 'airbase_runway') {
        for (const wallY of [216, 1432]) {
          const rCenter = padRows * T + wallY;
          paintEastWestStoneWall(r, W, H, wallY, rCenter, E, F, K, isSea, isGrass, hasRail);
          if (wallY > VALLEY_H - padRows * T - 64) paintEastWestStoneWall(r, W, H, wallY, rCenter - VALLEY_H, E, F, K, isSea, isGrass, hasRail);
          if (wallY < padRows * T + 64) paintEastWestStoneWall(r, W, H, wallY, rCenter + VALLEY_H, E, F, K, isSea, isGrass, hasRail);
        }
      }

      // Golden dirt highway + stone kerbs + elevated stone viaduct stretch
      paintGoldenHighway(r, W, H, worldYOfR, E, F, K, isSea, isGrass, -Infinity, Infinity, nb3Earth);

      // E-W Cross Feature 2: Winding Highland Mountain Stream flowing E-W into west river + stone arch culverts (wy 544 — right in mid & late view!)
      {
        const sY = 544;
        const rCenter = padRows * T + sY;
        paintEastWestMountainStream(r, W, H, sY, rCenter, E, F, K, isSea, isGrass, hasRail);
      }

      // Coded stone bridgeheads, foaming cutwater piers & golden spur / full E-W crossroads at bridge slots!
      for (let idx = 0; idx < BRIDGE_SLOTS.length; idx++) {
        const by = BRIDGE_SLOTS[idx];
        const extendEast = idx === 1 || idx === 3;
        const rCenter = padRows * T + by;
        paintStoneBridgehead(r, W, H, by, rCenter, E, F, K, isSea, isGrass, extendEast, hasRail);
        if (by > VALLEY_H - padRows * T - 36) paintStoneBridgehead(r, W, H, by, rCenter - VALLEY_H, E, F, K, isSea, isGrass, extendEast, hasRail);
        if (by < padRows * T + 36) paintStoneBridgehead(r, W, H, by, rCenter + VALLEY_H, E, F, K, isSea, isGrass, extendEast, hasRail);
      }

      // River boulders with downstream white-teal V-foam wakes
      const riverRocks = [
        { wy: 148, side: -1 }, { wy: 268, side: 1 }, { wy: 530, side: 1 }, { wy: 684, side: -1 },
        { wy: 956, side: -1 }, { wy: 1108, side: 1 }, { wy: 1378, side: 1 }, { wy: 1516, side: -1 },
      ];
      for (const rk of riverRocks) {
        const rCx = valleyRiverCenterX(rk.wy);
        const rHw = valleyRiverHalfWidth(rk.wy);
        const rxX = Math.round(rCx + rk.side * (rHw - 4.2));
        if (Math.abs(rxX - 20) <= 3 || Math.abs(rxX - rCx) <= 3) continue;
        paintRiverRockWithFoam(r, W, H, rxX - ORIGIN_X, padRows * T + rk.wy, 3, 2, E, K, isSea);
      }

      // Sparse accent spruce trees & organic grove-edge crowns breaking up straight forest rims!
      const lonePines = [
        [62, 165, 7, 0.4], [108, 260, 8, 1.3], [202, 178, 7, 2.1],
        [58, 464, 8, 0.9], [114, 494, 7, 1.8], [198, 636, 8, 2.6],
        [64, 872, 7, 0.2], [114, 960, 8, 1.5], [204, 976, 7, 2.4],
        [62, 1290, 8, 0.7], [112, 1368, 7, 1.9], [196, 1484, 8, 2.8],
        // Scalloped grove-edge spruce crowns softening any remaining axis-aligned forest rims
        [224, 496, 7, 0.6], [248, 494, 8, 1.9], [216, 352, 7, 1.1], [242, 354, 7, 2.5],
        [88, 514, 7, 0.8], [214, 126, 7, 1.4], [240, 128, 7, 2.2],
      ];
      for (const [lx, wy, rad, ph] of lonePines) {
        if (hasRail && lx >= RAIL_LEFT_X - 15 && lx <= RAIL_RIGHT_X + 15) continue;
        if (Math.abs(lx - valleyRoadCenterX(wy)) <= ROAD_SHOULDER_HALF_WIDTH + rad + 5) continue;
        paintSpruceTree(r, W, H, lx - ORIGIN_X, padRows * T + wy, rad, ph, F, canPineShadow, canPineCrown);
      }

      if (hasRail) {
        paintEastRailway(r, W, H, E, F, K, isSea, isGrass);
      }

      // E-W Cross Feature 3: Elevated Dressed-Stone Aqueduct / Viaduct spanning OVER highway & railway (wy 1040)!
      {
        const vY = 1040;
        const rCenter = padRows * T + vY;
        paintEastWestStoneViaduct(r, W, H, vY, rCenter, E, F, K, isSea, isGrass);
      }

      if (chunk.id === 'airbase_runway') {
        paintAirbase(r, W, padRows * T, E, K, isSea, plPlates, stageKit);
      } else {
        // The Wang banks have different widths south and north of the runway.
        // Match the painted edges at both ends of the taper in both world loops.
        const join = RUNWAY_ROWS * T;
        const reach = 40;
        const banksAt = (y) => {
          const row = (padRows * T + y) * W - ORIGIN_X;
          let left = 20;
          let right = 20;
          while (left > 0 && isSea(r[row + left - 1])) left--;
          while (right < 37 && isSea(r[row + right + 1])) right++;
          return { left, right };
        };
        const south = banksAt(join - reach);
        const north = banksAt(join + reach);
        for (let y = 0; y < VALLEY_H; y++) {
          const row = (padRows * T + y) * W - ORIGIN_X;
          if (isSea(r[row + 38])) r[row + 38] = E[2];
          const distance = Math.abs(y - join);
          if (distance >= reach) continue;
          const env = riverEnvelope(y);
          const bank = y < join ? south : north;
          const t = (distance / reach) ** 1.8;
          const left = Math.ceil(env.leftEdge * (1 - t) + bank.left * t);
          const right = Math.floor(env.rightEdge * (1 - t) + bank.right * t);
          shapeRiver(r, row, y, left, right, E, isSea, nb3Earth, distance / reach);
        }
      }
      return { ...cm, hasRail };
    },

    landmarks: {
      pack: 'assets/sprites/core_s1-landmarks',
      spritePrefix: 'v8p_lm_cs1_',
      window: 152,
      start: 40,
      clear: [12, 12],
      rules: {
        watermill:        { on: [MEADOW, BANK, ROCK] },
        farmhouse:        { on: [MEADOW, DIRT] },
        stone_barn:       { on: [MEADOW, DIRT] },
        stone_wall:       { on: [MEADOW, DIRT] },
        haystacks:        { on: [MEADOW, DIRT] },
        ruined_tower:     { on: [MEADOW, ROCK, DIRT] },
        radio_hut:        { on: [MEADOW, DIRT, DECK] },
        parked_trucks:    { on: [MEADOW, DIRT, DECK] },
        chapel_courtyard: { on: [MEADOW, DIRT] },
        wind_silo:        { on: [MEADOW, DIRT] },
      },
      xScore: (cx, type, w0) => {
        if (type === 'watermill') {
          if (cx > 76) return 9999; // watermill strictly hugs the west river bank!
          return Math.abs(cx - 66) * 2.0;
        }
        if (cx < 58) return 9999;
        if (type === 'ruined_tower') return Math.abs(cx - 216) * 0.5;
        const target = Math.floor(w0 / 152) % 2 === 0 ? 86 : 216;
        // Favor the larger hero rural set-pieces when a clearing fits them so every landmark type shines (used*160 prevents repeats).
        const heroBonus = type === 'chapel_courtyard' ? -45 : type === 'wind_silo' ? -35 : type === 'stone_barn' ? -25 : 0;
        return 0.35 * Math.abs(cx - target) + heroBonus;
      },
    },

    core: {
      chunks: [
        {
          id: 'airbase_runway',
          rows: RUNWAY_ROWS,
          sample: runwaySampler,
          southSeam: (x) => runwaySampler(x, 0),
          northSeam: (x) => valleyGround(x, RUNWAY_ROWS * T),
          lockPixel: () => true,
          landmarks: {
            window: 96,
            start: 28,
            clear: [4, 4],
            rules: {
              parked_trucks: { on: [MEADOW, DIRT, PINE], y: [74, 120] },
              quonset_bay:   { on: [MEADOW, DIRT, PINE], y: [176, 224] },
              control_tower: { on: [MEADOW, DIRT, PINE], y: [272, 336] },
            },
            xScore: (cx, type) => {
              if (cx < 226) return 9999; // keep strictly east of taxiway stripe (x=196..197)
              return Math.abs(cx - (type === 'quonset_bay' ? 234 : type === 'control_tower' ? 234 : 232));
            },
            avoidBands: SEG0_GROUND_AVOID_BANDS,
          },
        },
        {
          id: 'valley_loop',
          rows: VALLEY_ROWS,
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: makeValleySampler(false),
          checkPoints: valleyCheckPoints(),
          lockPixel: (x) => x >= 39 || (x >= 18 && x <= 22),
          landmarks: {
            window: 132,
            start: 16,
            clear: [8, 8],
            rules: {
              watermill:        { on: [MEADOW, BANK, ROCK] },
              farmhouse:        { on: [MEADOW, DIRT, BANK] },
              stone_barn:       { on: [MEADOW, DIRT, BANK] },
              stone_wall:       { on: [MEADOW, DIRT, BANK] },
              haystacks:        { on: [MEADOW, DIRT, BANK] },
              ruined_tower:     { on: [MEADOW, ROCK, DIRT] },
              radio_hut:        { on: [MEADOW, DIRT, BANK] },
              parked_trucks:    { on: [MEADOW, DIRT, BANK] },
              chapel_courtyard: { on: [MEADOW, DIRT, BANK] },
              wind_silo:        { on: [MEADOW, DIRT, BANK] },
            },
            spawns: VALLEY_CORE_SPAWNS,
            avoidBands: [...makeValleyAvoidBands(false), ...SEG0_GROUND_AVOID_BANDS],
          },
        },
        {
          id: 'valley_rail_loop',
          rows: VALLEY_ROWS,
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: makeValleySampler(true),
          checkPoints: valleyCheckPoints(),
          lockPixel: (x) => x >= 39 || (x >= 18 && x <= 22),
          landmarks: {
            window: 152,
            start: 20,
            clear: [8, 8],
            rules: {
              watermill:        { on: [MEADOW, BANK, ROCK] },
              farmhouse:        { on: [MEADOW, DIRT, BANK] },
              stone_barn:       { on: [MEADOW, DIRT, BANK] },
              stone_wall:       { on: [MEADOW, DIRT, BANK] },
              haystacks:        { on: [MEADOW, DIRT, BANK] },
              ruined_tower:     { on: [MEADOW, ROCK, DIRT] },
              radio_hut:        { on: [MEADOW, DIRT, BANK] },
              parked_trucks:    { on: [MEADOW, DIRT, BANK] },
              chapel_courtyard: { on: [MEADOW, DIRT, BANK] },
              wind_silo:        { on: [MEADOW, DIRT, BANK] },
            },
            spawns: VALLEY_CORE_SPAWNS,
            avoidBands: makeValleyAvoidBands(true),
            xScore: (cx, type) => {
              if (type === 'watermill') {
                if (cx > 76) return 9999;
                return Math.abs(cx - 66) * 2.0;
              }
              if (cx < 58 || cx > 180) return 9999;
              const heroBonus = type === 'stone_barn' ? -45 : type === 'chapel_courtyard' ? -30 : 0;
              return 0.35 * Math.abs(cx - 86) + heroBonus;
            },
          },
        },
        {
          id: 'rail_entry_overlay',
          rows: RAIL_ENTRY_ROWS,
          loop: false,
          worldOriginY: 0,
          smoothR: 0,
          sample: railEntrySampler,
          southSeam: () => K_WATER,
          northSeam: () => K_WATER,
          landmarks: null,
        },
        {
          id: 'fortress_approach',
          rows: APPROACH_ROWS,
          loop: false,
          worldOriginY: 0,
          smoothR: 0,
          sample: approachSampler,
          checkPoints: approachCheckPoints(),
          southSeam: (x) => (x >= 11 && x <= 29 ? K_WATER : K_TURF),
          northSeam: (x) => (x <= 16 || x >= 254 ? K_ROCK : K_DECK),
          lockPixel: (x, lwy) => lwy >= 44 || x >= 39,
          landmarks: {
            window: 176,
            start: 144,
            clear: [6, 6],
            spawns: [
              { id: 'seg6_hangar', x: 65, y: 96 },
              { id: 'seg6_depot_w', x: 27, y: 150 },
              { id: 'seg6_depot_e', x: 229, y: 171 },
              { id: 'seg6_bunker', x: 40, y: 580 },
            ],
            // Keep approach landmarks strictly on solid armored deck, off west blast pit, command pad, gantry, grate & east rail!
            avoidBands: [
              { x0: 0, x1: 42, y0: 0, y1: APPROACH_H },     // west retaining parapet
              { x0: 194, x1: 270, y0: 0, y1: APPROACH_H },  // east supply rail & retaining wall
              { x0: 44, x1: 114, y0: 188, y1: 356 },        // blast pit (cycle 0: 80 + 112..271)
              { x0: 44, x1: 114, y0: 572, y1: 740 },        // blast pit (cycle 1: 464 + 112..271)
              { x0: 124, x1: 194, y0: 268, y1: 340 },       // command pad (cycle 0: 80 + 192..255)
              { x0: 124, x1: 194, y0: 652, y1: 724 },       // command pad (cycle 1: 464 + 192..255)
              { x0: 140, x1: 194, y0: 412, y1: 452 },       // north grate (cycle 0: 80 + 336..367)
              { x0: 140, x1: 194, y0: 796, y1: 836 },       // north grate (cycle 1: 464 + 336..367)
              { x0: 0, x1: 270, y0: 0, y1: 144 },           // gate wall + gantry 0
              { x0: 0, x1: 270, y0: 484, y1: 528 },         // gantry 1
              { x0: 60, x1: 114, y0: 140, y1: 180 },        // south hatch 0
              { x0: 60, x1: 114, y0: 524, y1: 564 },        // south hatch 1
              { x0: 142, x1: 176, y0: 224, y1: 258 },       // crater (cycle 0: 80 + 160)
              { x0: 142, x1: 176, y0: 608, y1: 642 },       // crater (cycle 1: 464 + 160)
            ],
            rules: {
              parked_trucks: { on: [DECK], y: [185, 840] },
              radio_hut:     { on: [DECK], y: [185, 840] },
              control_tower: { on: [DECK], y: [185, 840] },
              quonset_bay:   { on: [DECK], y: [185, 840] },
            },
            xScore: (cx) => Math.abs(cx - 122) * 0.4,
          },
        },
        {
          id: 'boss_deck',
          rows: BOSS_ROWS,
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: bossDeckSampler,
          checkPoints: bossCheckPoints(),
          lockPixel: () => true,
          landmarks: null,
        },
      ],
      segments: [
        { filler: 'valley_loop', fillerMode: 'world', body: 'airbase_runway', bodyMode: 'replace' },
        { filler: 'valley_loop', fillerMode: 'world' },
        { filler: 'valley_loop', fillerMode: 'world' },
        { filler: 'valley_loop', fillerMode: 'world' },
        { filler: 'valley_rail_loop', fillerMode: 'world', body: 'rail_entry_overlay', bodyMode: 'overlay' },
        { filler: 'valley_rail_loop', fillerMode: 'world' },
        { filler: 'boss_deck', fillerMode: 'world', body: 'fortress_approach', bodyMode: 'replace' },
        { filler: 'boss_deck', fillerMode: 'world', suppressBridges: true },
      ],
    },
  };
}
