// Core Sector 1 ("Emerald Foothills", sec_1_emerald_foothills) stage tile config (plan §5.3, task t1).
// Rasterises the live `Sector1TerrainField` geometry into 5 stitched chunks sharing one v3 tileset:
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
  { cx: 236, wy: 178, rx: 25, ry: 34, seed: 11 },
  { cx: 88,  wy: 282, rx: 19, ry: 25, seed: 19 },
  { cx: 230, wy: 562, rx: 28, ry: 42, seed: 29 },
  { cx: 76,  wy: 692, rx: 20, ry: 26, seed: 37 },
  { cx: 242, wy: 952, rx: 25, ry: 36, seed: 43 },
  { cx: 90,  wy: 1092, rx: 21, ry: 28, seed: 53 },
  { cx: 228, wy: 1372, rx: 28, ry: 40, seed: 61 },
  { cx: 78,  wy: 1512, rx: 19, ry: 25, seed: 71 },
];

// Asymmetric two-lobe alpine pine grove silhouettes (organic ridge-hugging shapes — zero rectangular boxes!)
const VALLEY_PINE_GROVES = [
  { cx: 80,  wy: 96,  rx: 28, ry: 42, cx2: 64,  wy2: 122, rx2: 18, ry2: 24 },
  { cx: 222, wy: 84,  rx: 38, ry: 48, cx2: 244, wy2: 118, rx2: 24, ry2: 32 },
  { cx: 240, wy: 310, rx: 32, ry: 50, cx2: 214, wy2: 336, rx2: 24, ry2: 26 },
  { cx: 86,  wy: 348, rx: 24, ry: 32, cx2: 66,  wy2: 330, rx2: 18, ry2: 20 },
  { cx: 82,  wy: 510, rx: 34, ry: 48, cx2: 102, wy2: 478, rx2: 20, ry2: 26 },
  { cx: 218, wy: 470, rx: 30, ry: 42, cx2: 244, wy2: 492, rx2: 24, ry2: 28 },
  { cx: 236, wy: 720, rx: 34, ry: 52, cx2: 208, wy2: 696, rx2: 24, ry2: 28 },
  { cx: 74,  wy: 760, rx: 24, ry: 34, cx2: 96,  wy2: 782, rx2: 18, ry2: 20 },
  { cx: 94,  wy: 930, rx: 32, ry: 46, cx2: 68,  wy2: 954, rx2: 22, ry2: 26 },
  { cx: 226, wy: 880, rx: 34, ry: 42, cx2: 250, wy2: 912, rx2: 22, ry2: 30 },
  { cx: 242, wy: 1150, rx: 30, ry: 48, cx2: 216, wy2: 1126, rx2: 24, ry2: 28 },
  { cx: 78,  wy: 1180, rx: 28, ry: 38, cx2: 98,  wy2: 1156, rx2: 20, ry2: 22 },
  { cx: 86,  wy: 1340, rx: 32, ry: 44, cx2: 66,  wy2: 1370, rx2: 20, ry2: 26 },
  { cx: 220, wy: 1290, rx: 34, ry: 44, cx2: 248, wy2: 1318, rx2: 22, ry2: 28 },
  { cx: 240, wy: 1580, rx: 32, ry: 50, cx2: 212, wy2: 1554, rx2: 24, ry2: 26 },
  { cx: 92,  wy: 1610, rx: 26, ry: 34, cx2: 70,  wy2: 1590, rx2: 18, ry2: 22 },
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
    const wob = (valueNoise(x, mod(wy, VALLEY_H), 22, 23) - 0.5) * 0.50;
    const dy1 = periodicDy(wy, g.wy);
    const nx1 = (x - g.cx) / g.rx;
    const ny1 = dy1 / g.ry;
    if (nx1 * nx1 + ny1 * ny1 + wob < 1.0) return true;
    const dy2 = periodicDy(wy, g.wy2);
    const nx2 = (x - g.cx2) / g.rx2;
    const ny2 = dy2 / g.ry2;
    if (nx2 * nx2 + ny2 * ny2 + wob < 1.0) return true;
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

const VALLEY_SPAWN_EXCLUSIONS = [
  ...BRIDGE_SLOTS.flatMap((by) => [
    { id: 'bridge_west', x: 24, y: by },
    { id: 'bridge_east', x: 56, y: by },
  ]),
  { id: 'hangar_e', x: 205, y: 460 },
  { id: 'convoy', x: 135, y: 575 },
  { id: 'landship', x: 59, y: 570 },
  { id: 'bunker_w', x: 40, y: 365 },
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

/** Paint rocky highland cliff flanks along the outer valley cliff rims of `fortress_approach` and `boss_deck`. */
function paintValleyCliffFlanks(r, W, H, localWyOfR, minLocalWy, maxLocalWy, E, F, K) {
  for (let R = 0; R < H; R++) {
    const lwy = localWyOfR(R);
    if (lwy < minLocalWy || lwy > maxLocalWy) continue;
    const bayY = mod(lwy, 192);
    for (let lx = 0; lx < 270; lx++) {
      if (lx >= 16 && lx <= 254) continue;
      const px = lx - ORIGIN_X;
      if (px < 0 || px >= W) continue;
      const isWest = lx < 16;
      const distWall = isWest ? 15 - lx : lx - 255;
      const strata = valueNoise(lx, bayY, 16, 131);
      if (distWall <= 2) {
        r[R * W + px] = isWest ? E[11] : K;
      } else if (distWall <= 6 + (strata > 0.62 ? 2 : 0)) {
        r[R * W + px] = isWest ? (strata > 0.55 ? E[10] : E[9]) : (strata > 0.55 ? E[7] : E[6]);
      } else {
        r[R * W + px] = strata > 0.65 ? F[7] : strata > 0.30 ? F[6] : F[1];
      }
    }
  }
  const treeOffsets = [24, 60, 96, 132, 168];
  const bay0 = Math.floor(minLocalWy / 192) * 192;
  const bay1 = Math.floor(maxLocalWy / 192) * 192;
  const r0 = -localWyOfR(0);
  for (let bay = bay0; bay <= bay1; bay += 192) {
    for (let idx = 0; idx < treeOffsets.length; idx++) {
      const off = treeOffsets[idx];
      const j = Math.round((hash(off, 7, 137) - 0.5) * 6);
      const lwyW = bay + off + j;
      const lwyE = bay + off + 12 - j;
      if (lwyW >= minLocalWy + 10 && lwyW <= maxLocalWy - 10) {
        paintSpruceTree(r, W, H, 4 - ORIGIN_X, r0 + lwyW, 8, off * 0.13, F, (c) => c >= F[6] && c <= F[10], () => true);
      }
      if (lwyE >= minLocalWy + 10 && lwyE <= maxLocalWy - 10) {
        paintSpruceTree(r, W, H, 266 - ORIGIN_X, r0 + lwyE, 8, off * 0.17 + 1.1, F, (c) => c >= F[6] && c <= F[10], () => true);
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

/** Paint coded dressed-stone bridgehead abutments, foaming cutwater piers & clean T-junction golden spur road. */
function paintStoneBridgehead(r, W, H, by, rCenter, E, F, K, isSeaCode, isGrass) {
  const rCx = valleyRiverCenterX(by);
  const rHw = valleyRiverHalfWidth(by);
  const bcx = Math.max(19, Math.min(251, Math.round(rCx)));
  const halfH = Math.round(BRIDGE_SPAN_H * 0.5); // 12
  const rdCx = valleyRoadCenterX(by);
  const hwWestEdge = Math.round(rdCx - ROAD_HALF_WIDTH);

  // 1. Golden dirt spur road merging seamlessly into the main highway's west edge (open T-junction mouth!)
  for (let dR = -10; dR <= 10; dR++) {
    const R = rCenter + dR;
    if (R < 0 || R >= H) continue;
    const absD = Math.abs(dR);
    // Flare out kerbs gently right where spur meets highway!
    const flare = Math.max(0, 6 - Math.max(0, hwWestEdge - Math.round(bcx + 14)));
    for (let lx = Math.round(bcx + 14); lx <= Math.round(rdCx + 3); lx++) {
      const px = lx - ORIGIN_X;
      if (px < 0 || px >= W) continue;
      const p = R * W + px;
      if (isSeaCode(r[p])) continue;
      const inHighwayBody = lx >= hwWestEdge;
      if (inHighwayBody) {
        // Blend T-junction mouth smoothly into the golden highway surface with zero vertical seam
        if (absD <= 6 && lx <= Math.round(rdCx - 2)) {
          r[p] = absD <= 1 ? E[4] : E[3];
        }
        continue;
      }
      const nearJunction = hwWestEdge - lx <= 5;
      const curbD = nearJunction ? 7 + Math.round((5 - (hwWestEdge - lx)) * 0.45) : 7;
      if (absD > curbD + 2) continue;
      if (absD === curbD + 2) {
        if (dR < 0 && isGrass(r[p])) r[p] = F[6]; // subtle south verge shadow
      } else if (absD === curbD + 1) {
        r[p] = dR > 0 ? E[11] : E[7]; // dressed stone kerb matching highway kerb!
      } else if (absD === curbD) {
        r[p] = ((lx % 10 === 0) ? E[7] : (dR > 0 ? E[9] : E[10]));
      } else if (Math.abs(absD - 3.2) <= 0.8) {
        r[p] = E[2]; // smooth wagon/tank wheel tracks (zero diagonal stripe clutter!)
      } else if (absD <= 1) {
        r[p] = E[4]; // sunlit golden road crown
      } else {
        r[p] = E[3]; // calm golden dirt body
      }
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
function paintGoldenHighway(r, W, H, worldYOfR, E, F, K, isSeaCode, isGrass, minWy = -Infinity, maxWy = Infinity) {
  for (let R = 0; R < H; R++) {
    const wy = worldYOfR(R);
    if (wy < minWy || wy > maxWy) continue;
    const rdCx = valleyRoadCenterX(wy);
    const wyMod = mod(wy, VALLEY_H);
    const onViaduct = (wyMod >= 540 && wyMod <= 636) || (wyMod >= 1350 && wyMod <= 1446);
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
        // Calm sunlit Toaplan golden dirt highway (clean smooth bands, restrained 2x2 wear patches, zero pixel speckle!)
        const rutDist = Math.abs(adx - 4.8);
        const patch = valueNoise(lx, mod(wyMod, 336), 12, 61);
        if (adx <= 2.0) r[p] = patch > 0.74 ? E[5] : E[4];
        else if (rutDist <= 1.3) r[p] = patch < 0.30 ? E[1] : E[2];
        else if (adx >= ROAD_HALF_WIDTH - 1.2) r[p] = dx < 0 ? E[2] : E[3];
        else r[p] = patch > 0.78 ? E[4] : E[3];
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
        // Calm crushed granite ballast (48-px tile-periodic macro bed — divides 16, 12, 6 & 1680!)
        const g = hash(lx >> 1, mod(R, 48) >> 1, 89);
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

/** Sunlit valley-embedded armoured military deck (bright concrete bays + recessed trackways + octagon blast pits). */
function paintArmouredDeckBody(r, W, H, localWyOfR, minLocalWy, maxLocalWy, E, F, K, isBossLoop) {
  for (let R = 0; R < H; R++) {
    const lwy = localWyOfR(R);
    if (lwy < minLocalWy || lwy > maxLocalWy) continue;
    const bayY = mod(lwy, 192);
    const panelY = mod(lwy, 32);

    for (let lx = 16; lx <= 254; lx++) {
      const px = lx - ORIGIN_X;
      if (px < 0 || px >= W) continue;

      if (lx <= 31 || lx >= 239) {
        const isWest = lx <= 31;
        const dIn = isWest ? 31 - lx : lx - 239;
        const isButtress = mod(lwy, 48) < 16;
        const isEmbrasure = mod(lwy, 48) >= 20 && mod(lwy, 48) <= 28 && dIn >= 4 && dIn <= 10;
        if (isEmbrasure) r[R * W + px] = dIn <= 6 ? K : E[6];
        else if (dIn === 0) r[R * W + px] = isWest ? K : E[12];
        else if (dIn === 1) r[R * W + px] = isWest ? E[7] : E[11];
        else if (dIn >= 14) r[R * W + px] = isWest ? E[12] : K;
        else if (isButtress) r[R * W + px] = isWest ? E[11] : E[8];
        else r[R * W + px] = ((lx % 8 === 0) || (panelY === 0)) ? E[7] : E[9];
        continue;
      }

      if (lx >= 32 && lx <= 36) {
        r[R * W + px] = lx <= 34 ? E[7] : E[8];
        continue;
      }

      const inTrackW = lx >= 52 && lx <= 74;
      const inTrackE = lx >= 196 && lx <= 218;
      if (inTrackW || inTrackE) {
        const tx = inTrackW ? lx - 52 : lx - 196;
        if (tx === 0) r[R * W + px] = K;
        else if (tx === 1) r[R * W + px] = E[6];
        else if (tx === 22) r[R * W + px] = E[12];
        else if (tx === 21) r[R * W + px] = E[11];
        else if (tx === 5 || tx === 17) r[R * W + px] = mod(lwy, 8) < 2 ? E[12] : E[10];
        else if (tx === 6 || tx === 18) r[R * W + px] = K;
        else if (mod(lwy, 8) < 3 && tx >= 3 && tx <= 19) r[R * W + px] = E[6];
        else if (tx <= 3) r[R * W + px] = E[6];
        else r[R * W + px] = E[7];
        continue;
      }

      if (lx === 49 || lx === 77 || lx === 193 || lx === 221) {
        r[R * W + px] = mod(lwy, 16) < 10 ? E[13] : E[9];
        continue;
      }

      const dxC = lx - 135;
      const dyC = bayY - 96;
      const octD = Math.max(Math.abs(dxC), Math.abs(dyC), (Math.abs(dxC) + Math.abs(dyC)) * 0.707);
      if (octD <= 32) {
        if (octD >= 29.5) r[R * W + px] = dxC - dyC > 0 ? E[12] : K;
        else if (octD >= 27.5) r[R * W + px] = dxC - dyC > 0 ? E[11] : E[6];
        else if (octD >= 18 && octD <= 21) r[R * W + px] = ((lx + R) & 3) === 0 ? E[11] : E[8];
        else if (Math.abs(dxC) <= 2 || Math.abs(dyC) <= 2) r[R * W + px] = E[9];
        else {
          const deepSh = dxC < -6 || dyC > 6;
          const grate = mod(lwy, 6) < 2;
          r[R * W + px] = grate ? (deepSh ? K : E[6]) : (deepSh ? E[7] : E[8]);
        }
        continue;
      }

      const inVent = (Math.abs(dxC) >= 24 && Math.abs(dxC) <= 44) && ((bayY >= 24 && bayY <= 40) || (bayY >= 152 && bayY <= 168));
      if (inVent) {
        const vy = bayY < 96 ? bayY - 24 : bayY - 152;
        const vx = Math.abs(dxC) - 24;
        if (vy === 16 || vx === 0) r[R * W + px] = E[6];
        else if (vy === 0 || vx === 20) r[R * W + px] = E[12];
        else r[R * W + px] = (vy % 4 === 0) ? E[6] : E[8];
        continue;
      }

      const panelX = mod(lx - 7, 32);
      const cellX = Math.floor((lx - 7) / 32);
      const cellY = Math.floor(bayY / 32);
      const isSeam = panelX === 0 || panelY === 0;
      const isBevelNW = panelX === 1 || panelY === 31;
      const isBevelSE = panelX === 31 || panelY === 1;
      const isCenterGuide = Math.abs(dxC) <= 1 && mod(lwy, 24) < 12 && !isBossLoop;
      if (isSeam) r[R * W + px] = E[8];
      else if (isBevelNW) r[R * W + px] = E[12];
      else if (isBevelSE) r[R * W + px] = E[9];
      else if (isCenterGuide) r[R * W + px] = E[12];
      else {
        const brightSlab = hash(cellX, cellY, 103) > 0.55;
        const cornerBolt = (panelX === 4 || panelX === 28) && (panelY === 4 || panelY === 28);
        r[R * W + px] = cornerBolt ? E[8] : brightSlab ? E[11] : E[10];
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

// ── 6. Main Config Export ────────────────────────────────────────────────────────────────────────────────────────

export function define({ P }) {
  const { K } = P;
  const S = P.ramps.sea;     // 12 colours: jewel-teal river
  const F = P.ramps.foliage; // 11 colours: [0..5] blue-green pine, [6..10] sunlit emerald meadow
  const E = P.ramps.earth;   // 15 colours: [0..5] golden dirt/bank, [6..12] rock/stone/concrete, [13..14] iron/sleeper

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
      weave: 'A',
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
    bases: (kit) => ({
      [RIVER]: [['river', new Uint8Array(256).fill(CODE.DEEP)]],
      [BANK]: [['bank_v0', kit.tile('bank_v0')]],
      [MEADOW]: [0, 1, 2].map((v) => [`meadow_v${v}`, kit.tile(`meadow_v${v}`)]),
      // 3x3 seamless quilted PixelLab alpine spruce pine macro block (9 tiles, indexed by (col%3, row%3))
      [PINE]: [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => [`pine_m_r${r}c${c}`, kit.tile(`pine_macro_r${r}c${c}`)])),
      [DIRT]: [['dirt_v0', kit.tile('dirt_v0')]],
      // 3x3 seamless quilted PixelLab highland granite rock macro block (9 tiles, indexed by (col%3, row%3))
      [ROCK]: [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => [`rock_m_r${r}c${c}`, kit.tile(`rock_macro_r${r}c${c}`)])),
      [DECK]: [0, 1, 2].flatMap((v) =>
        [0, 1, 2, 3].map((k) => [`deck_v${v}_${k}`, concreteSlab(paving, v, (k & 2) !== 0, (k & 1) !== 0)]),
      ),
    }),
    transitions: [
      { lo: RIVER, up: BANK, name: 'river_bank', make: (m, kit) => wangRiverBank(m, kit.tile('bank_v0')) },
      { lo: RIVER, up: ROCK, name: 'river_rock', make: (m, kit) => wangRiverRock(E, K, m, kit.tile('rock_v0')) },
      { lo: BANK, up: MEADOW, name: 'bank_meadow', make: (m, kit) => kit.wang('bank_meadow', m) },
      { lo: MEADOW, up: PINE, name: 'meadow_pine', make: (m, kit) => kit.wang('meadow_pine', m) },
      { lo: MEADOW, up: DIRT, name: 'meadow_dirt', make: (m, kit) => kit.wang('meadow_dirt', m) },
      { lo: MEADOW, up: ROCK, name: 'meadow_rock', make: (m, kit) => kit.wang('meadow_rock', m) },
      { lo: MEADOW, up: DECK, name: 'meadow_deck', make: (m, kit) => wangGroundDeck(paving, F[1], F[6], m, kit.tile('meadow_v0')) },
      { lo: ROCK, up: DECK, name: 'rock_deck', make: (m, kit) => wangGroundDeck(paving, K, E[6], m, kit.tile('rock_v0')) },
    ],
    pickBase(m, ids, i, j) {
      if (m === PINE || m === ROCK) {
        // Seamless 3x3 PixelLab macro tiling (note row j grows north, macro row 0 is north -> mod(2 - j, 3))
        return ids[mod(2 - j, 3) * 3 + mod(i, 3)];
      }
      if (m === MEADOW) {
        const clump = hash(i >> 1, j >> 1, 41) < 0.25;
        return ids[clump && hash(i, j, 42) < 0.5 ? 0 : 1 + Math.floor(hash(i, j, 43) * 2)];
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

      // 1. Pine canopy hard 5-px SE cast shadows (deep dark core contact shadow -> bold V p05 <= 0.14!) & calm sunlit meadow
      const cm = canopyAndMeadow(r, W, H, {
        isGrass,
        isCanopy,
        rimLit: F[4],
        rimDark: F[0],
        shadowLen: 5,
        shadowOf: (c) => (c === F[10] ? F[7] : c === F[9] ? F[6] : c === F[8] ? F[1] : F[0]),
        tufts: { codes: [F[7], F[9]], to: F[8], calmBelow: 0.72 },
      });

      // 2. Boss Arena Deck (`boss_deck`)
      if (chunk.id === 'boss_deck') {
        paintArmouredDeckBody(r, W, H, wyOfR, -padRows * T, (BOSS_ROWS + padRows) * T, E, F, K, true);
        paintValleyCliffFlanks(r, W, H, wyOfR, -padRows * T, (BOSS_ROWS + padRows) * T, E, F, K);
        return { ...cm, kind: 'boss_deck' };
      }

      // 3. Seg 6 Fortress Approach (`fortress_approach`)
      if (chunk.id === 'fortress_approach') {
        paintGoldenHighway(r, W, H, worldYOfR, E, F, K, isSea, isGrass, -64, 38);
        paintEastRailway(r, W, H, E, F, K, isSea, isGrass, 0, padRows * T + 38);
        paintFortressGateWall(r, W, H, padRows, E, F, K, isSea, isGrass);
        paintArmouredDeckBody(r, W, H, wyOfR, 80, APPROACH_H + padRows * T, E, F, K, false);
        paintValleyCliffFlanks(r, W, H, wyOfR, 80, APPROACH_H + padRows * T, E, F, K);
        return { ...cm, kind: 'fortress_approach' };
      }

      // 4. Valley chunks (`valley_loop` & `valley_rail_loop`)
      const hasRail = chunk.id === 'valley_rail_loop';

      // Broad sunlit highland pasture contour swells (336-px periodic: divides 16, 24, 48 & 1680 for crisp tile dedup!)
      for (let R = 0; R < H; R++) {
        const wy = mod(worldYOfR(R), 336);
        for (let px = 0; px < W; px++) {
          const p = R * W + px;
          if (r[p] !== F[8]) continue;
          const lx = px + ORIGIN_X;
          if (lx < 46) continue;
          const n = valueNoise(lx, wy, 48, 47) * 0.80 + valueNoise(lx, wy, 24, 49) * 0.20;
          if (n > 0.68) r[p] = F[9];
          if (n > 0.82) r[p] = F[10];
        }
      }

      // Riverbank west-cliff cast shadow onto the west edge of the jewel-teal river (clean, zero stray grey bank bars!)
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

      // Golden dirt highway + stone kerbs + two elevated stone viaduct stretches
      paintGoldenHighway(r, W, H, worldYOfR, E, F, K, isSea, isGrass);

      // Coded stone bridgeheads, foaming cutwater piers & golden spur roads at all 4 bridge slots!
      for (const by of BRIDGE_SLOTS) {
        const rCenter = padRows * T + by;
        paintStoneBridgehead(r, W, H, by, rCenter, E, F, K, isSea, isGrass);
        if (by > VALLEY_H - padRows * T - 36) paintStoneBridgehead(r, W, H, by, rCenter - VALLEY_H, E, F, K, isSea, isGrass);
        if (by < padRows * T + 36) paintStoneBridgehead(r, W, H, by, rCenter + VALLEY_H, E, F, K, isSea, isGrass);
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

      // Sparse accent spruce trees framing pastures & foothill edges
      const lonePines = [
        [62, 165, 7, 0.4], [108, 224, 8, 1.3], [202, 198, 7, 2.1],
        [58, 464, 8, 0.9], [116, 560, 7, 1.8], [198, 634, 8, 2.6],
        [64, 872, 7, 0.2], [114, 996, 8, 1.5], [204, 1020, 7, 2.4],
        [62, 1290, 8, 0.7], [112, 1412, 7, 1.9], [196, 1468, 8, 2.8],
      ];
      for (const [lx, wy, rad, ph] of lonePines) {
        if (hasRail && lx >= RAIL_LEFT_X - 15 && lx <= RAIL_RIGHT_X + 15) continue;
        if (Math.abs(lx - valleyRoadCenterX(wy)) <= ROAD_SHOULDER_HALF_WIDTH + rad + 5) continue;
        paintSpruceTree(r, W, H, lx - ORIGIN_X, padRows * T + wy, rad, ph, F, canPineShadow, canPineCrown);
      }

      if (hasRail) {
        paintEastRailway(r, W, H, E, F, K, isSea, isGrass);
      }

      return { ...cm, hasRail };
    },

    landmarks: {
      pack: 'assets/sprites/core_s1-landmarks',
      spritePrefix: 'v8p_lm_cs1_',
      window: 170,
      start: 44,
      clear: [22, 24],
      rules: {
        watermill:     { on: [MEADOW, BANK, ROCK] },
        farmhouse:     { on: [MEADOW, DIRT] },
        stone_barn:    { on: [MEADOW, DIRT] },
        stone_wall:    { on: [MEADOW, DIRT] },
        haystacks:     { on: [MEADOW, DIRT] },
        ruined_tower:  { on: [MEADOW, ROCK, DIRT] },
        radio_hut:     { on: [MEADOW, DIRT, DECK] },
        parked_trucks: { on: [MEADOW, DIRT, DECK] },
      },
      xScore: (cx, type, w0) => {
        if (cx < 44) return 9999;
        if (type === 'watermill') return Math.abs(cx - 56) * 2.5;
        if (type === 'ruined_tower') return Math.abs(cx - 216) * 0.6;
        const target = Math.floor(w0 / 170) % 2 === 0 ? 92 : 210;
        const highwayPenalty = Math.abs(cx - 150) < 34 ? 400 : 0;
        return 0.35 * Math.abs(cx - target) + highwayPenalty;
      },
    },

    core: {
      chunks: [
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
            window: 168,
            start: 48,
            spawns: VALLEY_SPAWN_EXCLUSIONS,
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
            window: 190,
            start: 64,
            spawns: [
              ...VALLEY_SPAWN_EXCLUSIONS,
              ...[120, 280, 440, 600, 760, 920, 1080, 1240, 1400, 1560].map((y) => ({ id: 'rail', x: 225, y })),
            ],
            // Strictly forbid landmarks east of x = 182 so NOTHING ever overlaps the east railway or freight train!
            xScore: (cx, type, w0) => {
              if (cx < 44 || cx > 180) return 9999;
              if (type === 'watermill') return Math.abs(cx - 56) * 2.5;
              const highwayPenalty = Math.abs(cx - 150) < 34 ? 400 : 0;
              return 0.35 * Math.abs(cx - 92) + highwayPenalty;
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
            window: 192,
            start: 112,
            clear: [12, 12],
            spawns: [
              { id: 'seg6_hangar', x: 65, y: 96 },
              { id: 'seg6_depot_w', x: 27, y: 150 },
              { id: 'seg6_depot_e', x: 229, y: 171 },
              { id: 'seg6_bunker', x: 40, y: 580 },
              // Exclude trackways & bastion flanks (`x <= 78` and `x >= 192`) + blast pits (`wy = 96 + 192k`)
              ...[96, 288, 480, 672, 864].flatMap((py, idx) => [
                { id: `pit${idx}_c`, x: 135, y: py },
                { id: `pit${idx}_n`, x: 135, y: py + 24 },
                { id: `pit${idx}_s`, x: 135, y: py - 24 },
              ]),
              ...[160, 224, 352, 416, 544, 608, 736, 800].flatMap((py, idx) => [
                { id: `tw${idx}`, x: 52, y: py },
                { id: `te${idx}`, x: 218, y: py },
              ]),
            ],
            rules: {
              radio_hut:     { on: [DECK], y: [185, 795] },
              parked_trucks: { on: [DECK], y: [185, 795] },
            },
            xScore: (cx) => (cx < 98 || cx > 172 ? 9999 : Math.abs(cx - 135) * 0.4),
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
        { filler: 'valley_loop', fillerMode: 'world' },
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
