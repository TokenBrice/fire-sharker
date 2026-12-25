// Core Sector 4 ("Scorched Dune Bastion", sec_4_scorched_dune) stage tile config (Wave 8 task q2).
// Completely rebuilt from fresh PixelLab canyon art (`assets/tiles/core_s4/{kit,q2_materials}.png`, ZERO Classic S1/S6
// kit reuse and ZERO pale salt-crackle patches!):
//   - Floor value lowered a full step: warm sunlit ochre desert sand (body S2 V=0.77, crests S3 V=0.84 <= 0.86).
//   - Large dark mass per screen: deep dark volcanic basalt flats & shadowed dry wadi gorges + long 18-24 px mesa shadows.
//   - Asymmetric canyon walls (NO mirrored halves!): tall multi-tiered west stratified red-rock mesa plateau vs lower
//     recessed east canyon rim with shadowed side-canyon alcoves and eroded terracotta talus scree.
//   - Dark green-teal oasis canal (ALL sea colours V <= 0.40) so bright cyan Spread & Beam shots pop cleanly!
//   - East-west cross features every ~1.5 screens across ALL acts (E-W basalt wadis with convoy causeways, E-W ruined
//     aqueduct ridge & shadow bands, E-W oasis irrigation weirs, E-W bastion blast-deflector trenches & cross-bars).
//   - Asymmetric limestone/basalt fortress walls & staggered towers on Segs 5-7 (NO mirrored halves!).
// Build: `node tools/tilegen/stage/build.mjs core_s4 [--preview <dir>] [--check]`.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  S4_CONVOY_ROAD_CENTERS,
  S4_CONVOY_ROAD_HALF_W,
  S4_OASIS_MAX_X,
  S4_OASIS_MIN_X,
  Sector4DuneField,
} from '../../../../src/render/terrain/sector4Dune.ts';
import { ORIGIN_X } from '../../../../src/render/terrain/stageTiles/geometry.ts';
import { readPng } from '../../../gfx/png.mjs';
import { concreteSlab, quadUpper, seaQuay } from '../coded.mjs';
import { hash, valueNoise } from '../lattice.mjs';
import { loadNb3BiomeTexture, pickNb3Index } from '../nb3_biome_tiles.mjs';
import { CODE, distanceField, rolesFromRamp } from '../sea.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

export const mode = 'core';
export const stage = 'core_s4';
export const sectorId = 'sec_4_scorched_dune';
export const palette = { file: 'assets/palettes/core_s4.json', order: ['sea', 'canyon', 'bastion'] };

/** Lattice materials (ids = index). BASALT replaces old pale salt-crackle HARDPAN! */
export const materials = ['WATER', 'SAND', 'BASALT', 'REG', 'GRASS', 'MESA', 'BASTION'];
const [WATER, SAND, BASALT, REG, GRASS, MESA, BASTION] = materials.map((_, i) => i);

const K_WATER = 0;
const K_SAND = 2;
const K_CONCRETE = 4;
const T = 16;

// ── Geometry helpers ───────────────────────────────────────────────────────────────────────────────────────────────

function edgeDist(fn, mask, x, y, max) {
  let best = 99, sx = 0, sy = 0;
  for (let dy = -max; dy <= max; dy++) for (let dx = -max; dx <= max; dx++) {
    if (fn(mask, x + dx, y + dy)) continue;
    const d = Math.max(Math.abs(dx), Math.abs(dy));
    if (d < best || (d === best && dx + dy > sx + sy)) { best = d; sx = dx; sy = dy; }
  }
  return { d: best, sx, sy };
}

function pNoise64(x, y, cell, salt) {
  const xm = ((x % 64) + 64) % 64, ym = ((y % 64) + 64) % 64, g = 64 / cell;
  const fx = xm / cell, fy = ym / cell, x0 = Math.floor(fx) % g, y0 = Math.floor(fy) % g;
  const x1 = (x0 + 1) % g, y1 = (y0 + 1) % g, u = fx - Math.floor(fx), v = fy - Math.floor(fy);
  const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
  return (hash(x0, y0, salt) + (hash(x1, y0, salt) - hash(x0, y0, salt)) * su) * (1 - sv)
    + (hash(x0, y1, salt) + (hash(x1, y1, salt) - hash(x0, y1, salt)) * su) * sv;
}

function smoothBinaryMask(m, W, H, R0) {
  const N = W * H;
  const dOut = distanceField(m, W, H);
  const inv = new Uint8Array(N);
  for (let p = 0; p < N; p++) inv[p] = m[p] ^ 1;
  const dIn = distanceField(inv, W, H);
  const sd = new Float32Array(N);
  for (let p = 0; p < N; p++) sd[p] = m[p] ? Math.min(dIn[p], 6) : -Math.min(dOut[p], 6);
  const tmp = new Float32Array(N), bl = new Float32Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let a = 0, c = 0;
    for (let k = -R0; k <= R0; k++) { const xx = x + k; if (xx >= 0 && xx < W) { a += sd[y * W + xx]; c++; } }
    tmp[y * W + x] = a / c;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let a = 0, c = 0;
    for (let k = -R0; k <= R0; k++) { const yy = y + k; if (yy >= 0 && yy < H) { a += tmp[yy * W + x]; c++; } }
    bl[y * W + x] = a / c;
  }
  const out = new Uint8Array(N);
  for (let p = 0; p < N; p++) out[p] = Math.abs(sd[p]) > 5 ? m[p] : (bl[p] > 0 ? 1 : 0);
  return out;
}

/** Periodic river center (strictly inside [131..139], matching Sector4DuneField's central oasis envelope). */
function loopOasisCenterX(wy, period = 768) {
  const th = (wy / period) * Math.PI * 2;
  return 135 + 3.0 * Math.sin(th) + 1.5 * Math.sin(th * 2 + 0.7);
}
function loopOasisHalfW(wy, period = 768) {
  const th = (wy / period) * Math.PI * 2;
  return 12.6 + 1.2 * Math.sin(th * 3 + 0.4);
}

/**
 * Wave 11 ANTI-PHASE OPEN-EDGE CANYON WALLS (ZERO twin banded cliff walls framing every screen!):
 *   - At chunk joins (`w = 0 / period` and `isSeam`), west holds a low cliff lip (`x = 24`) while east opens
 *     completely off-screen (`x = 278`, wide sunlit sand flat) so chunks stitch seamlessly with zero twin walls.
 *   - First half of each loop (`w ∈ [0..0.46]`): dramatic terraced west red-rock mesa headland (up to x ~ 46 with
 *     20-px cast shadows) while EAST opens completely to desert flat (`eEdge >= 274`).
 *   - Second half of each loop (`w ∈ [0.52..0.90]`): WEST drops completely off-screen (`wEdge <= -6`, open desert
 *     & basalt wadi mouth reaching x=0) while EAST rises into a steep dark-shadowed red-rock headland (down to x ~ 222)!
 */
function westMesaEdge(wy, period = 768, isSeam = false) {
  if (isSeam) return 24;
  const w = ((wy % period) + period) % period;
  const th = (w / period) * Math.PI * 2;
  const seamEnv = Math.sin(Math.min(1, Math.min(w, period - w) / 48) * Math.PI * 0.5);
  // Broad headland on first half of period; drops cleanly off-screen (-10) across w in [0.50..0.88]
  const headland = Math.exp(-((w - period * 0.24) ** 2) / (115 * 115)) * 24;
  const openGap = Math.exp(-((w - period * 0.70) ** 2) / (125 * 125)) * 46;
  const wave = 3.2 * Math.sin(th * 2 + 0.4) + 2.0 * Math.cos(th * 3 + 0.9);
  return 24 + seamEnv * (headland - openGap + wave);
}

function eastMesaEdge(wy, period = 768, isSeam = false) {
  if (isSeam) return 278;
  const w = ((wy % period) + period) % period;
  const th = (w / period) * Math.PI * 2;
  const seamEnv = Math.sin(Math.min(1, Math.min(w, period - w) / 48) * Math.PI * 0.5);
  // Open desert off-screen (> 274) across first half & joins; dramatic steep headland on second half (w ~ 0.68)!
  const headland = Math.exp(-((w - period * 0.68) ** 2) / (110 * 110)) * 54;
  const minorSpur = Math.exp(-((w - period * 0.46) ** 2) / (36 * 36)) * 22;
  const wave = -2.6 * Math.cos(th * 2 + 1.1) - 1.8 * Math.sin(th * 3 + 0.3);
  return 278 - seamEnv * (headland + minorSpur) + seamEnv * wave;
}

/** Asymmetric canyon floor terracotta rock buttes in Seg 0 (`canyon_dry`), clear of convoy roads & E-W wadis. */
const DRY_BUTTES = [
  { cx: 148, wy: 86, lobes: [[0, 0, 19, 25], [12, -10, 12, 15], [-11, 12, 12, 14]] },
  { cx: 118, wy: 392, lobes: [[0, 0, 21, 28], [-12, -13, 13, 15], [13, 11, 12, 15]] },
  { cx: 152, wy: 684, lobes: [[0, 0, 17, 22], [11, 10, 12, 14], [-10, -10, 11, 13]] },
];

function inDryButte(x, wy, period) {
  for (const b of DRY_BUTTES) {
    const dy0 = ((wy - b.wy + period / 2) % period + period) % period - period / 2;
    for (const [ox, oy, rx, ry] of b.lobes) {
      if (Math.hypot((x - (b.cx + ox)) / rx, (dy0 - oy) / ry) <= 1.0) return true;
    }
  }
  return false;
}

// ── Coded Wang tiles (water & bastion transitions — 100% self-contained in core_s4!) ───────────────────────────────

function wangWaterTile(upperTile, mask) {
  const t = new Uint8Array(256).fill(CODE.DEEP);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    if (quadUpper(mask, x, y, 5.5)) t[y * T + x] = upperTile[y * T + x];
  }
  return t;
}

function wangSandBastion(paving, sandTile, mask, shDeep, shMid) {
  const t = sandTile.slice();
  const slab = concreteSlab(paving, 0, false, false);
  const up = (x, y) => quadUpper(mask, x, y, 2.0);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const p = y * T + x;
    if (up(x, y)) {
      const { d, sx, sy } = edgeDist(up, mask, x, y, 2);
      if (d === 1 && sx + sy > 0) t[p] = paving.wall;
      else if (d === 2 && sx + sy > 0) t[p] = paving.face;
      else if (d === 1) t[p] = paving.kerbLit;
      else if (d === 2 && sx + sy < 0) t[p] = paving.lip;
      else t[p] = slab[p];
    } else if (up(x - 1, y - 1) || up(x - 2, y - 2) || up(x - 3, y - 3)) {
      t[p] = up(x - 1, y - 1) ? shDeep : shMid;
    }
  }
  return t;
}

function wangWaterBastion(paving, mask) {
  return seaQuay(paving, mask, CODE);
}

// ── Chunk samplers & checkpoints (honouring Sector4DuneField contracts 100%) ───────────────────────────────────────

function makeDrySampler() { return () => K_SAND; }

function makeOasisEnterSampler() {
  const field = new Sector4DuneField(sectorId);
  field.observeTimeline(sectorId, 0, -500);
  field.observeTimeline(sectorId, 1, -360); // oasisStartWorldY = 0
  return (x, worldY) => (field.sampleSurfaceAtWorld(x, worldY) === 'water' ? K_WATER : K_SAND);
}

function makeOasisLoopSampler(rows) {
  const period = rows * T;
  return (x, worldY) => {
    if (x >= S4_OASIS_MIN_X && x <= S4_OASIS_MAX_X) {
      const cx = loopOasisCenterX(worldY, period);
      const hw = loopOasisHalfW(worldY, period);
      if (x >= Math.max(S4_OASIS_MIN_X + 2, cx - hw) && x <= Math.min(S4_OASIS_MAX_X - 2, cx + hw)) return K_WATER;
    }
    return K_SAND;
  };
}

function makeBastionEnterSampler() {
  const field = new Sector4DuneField(sectorId);
  field.observeTimeline(sectorId, 0, -900);
  field.observeTimeline(sectorId, 1, -720);
  field.observeTimeline(sectorId, 5, -360); // bastionStartWorldY = 0
  return (x, worldY) => {
    const surf = field.sampleSurfaceAtWorld(x, worldY);
    return surf === 'water' ? K_WATER : surf === 'concrete' ? K_CONCRETE : K_SAND;
  };
}

function makeBastionSampler() { return (x) => (x >= 80 && x <= 190 ? K_CONCRETE : K_SAND); }

function convoyExclusions(rows, extra = []) {
  const pts = [...extra];
  for (let y = 16; y < rows * T; y += 36) {
    pts.push({ id: 'convoy_w', x: 68, y }, { id: 'convoy_e', x: 202, y });
  }
  return pts;
}

function oasisCheckPoints(rows) {
  const pts = [];
  for (let y = 8; y < rows * T; y += 16) {
    for (const x of [30, 56, 68, 86, 98, 172, 184, 202, 214, 240]) pts.push({ x, y, kind: K_SAND, water: false });
    for (const x of [131, 135, 139]) pts.push({ x, y, kind: K_WATER, water: true });
  }
  return pts;
}

function dryCheckPoints(rows, hasConcrete = false) {
  const pts = [];
  for (let y = 8; y < rows * T; y += 16) {
    for (let x = 16; x <= 254; x += 22) {
      pts.push({ x, y, kind: hasConcrete && x >= 80 && x <= 190 ? K_CONCRETE : K_SAND, water: false });
    }
  }
  return pts;
}

// ── Sculpted landPass painters ─────────────────────────────────────────────────────────────────────────────────────

function paintPalmCluster(r, W, H, cx, cR, trees, { V0, V1, V2, V3, C0, C1, SD0, isLand }) {
  const palmFrond = (dx, dR, rad, phase) => {
    const d = Math.hypot(dx, dR);
    if (d > rad) return null;
    if (d <= 1.7) return 'crown';
    const ang = Math.atan2(dR, dx);
    const sector = (((ang - phase) / (Math.PI * 2)) % 1 + 1) % 1;
    const fIdx = Math.floor(sector * 7);
    const fCenter = ((fIdx + 0.5) / 7) * Math.PI * 2 + phase;
    let dAng = ang - fCenter;
    while (dAng > Math.PI) dAng -= Math.PI * 2;
    while (dAng < -Math.PI) dAng += Math.PI * 2;
    const perp = Math.abs(Math.sin(dAng)) * d;
    const halfW = (1 - (d / rad) ** 1.35) * 2.55 + 0.35;
    if (perp > halfW) return null;
    return { d, fIdx, lit: (-dx + dR) / (rad * 1.414) };
  };
  for (const [ox, oy, rad, phase] of trees) {
    const cr = Math.ceil(rad) + 6;
    for (let dR = -cr; dR <= cr; dR++) for (let dx = -cr; dx <= cr; dx++) {
      if (!palmFrond(dx - 5, dR + 5, rad * 0.94, phase)) continue;
      const px = Math.round(cx + ox + dx), R = Math.round(cR + oy + dR);
      if (px < 0 || px >= W || R < 0 || R >= H) continue;
      const p = R * W + px;
      if (isLand(r[p])) r[p] = SD0;
    }
  }
  for (const [ox, oy, rad, phase] of trees) {
    const cr = Math.ceil(rad) + 1;
    for (let dR = -cr; dR <= cr; dR++) for (let dx = -cr; dx <= cr; dx++) {
      const hit = palmFrond(dx, dR, rad, phase);
      if (!hit) continue;
      const px = Math.round(cx + ox + dx), R = Math.round(cR + oy + dR);
      if (px < 0 || px >= W || R < 0 || R >= H) continue;
      const p = R * W + px;
      if (!isLand(r[p]) && r[p] !== V0 && r[p] !== V1 && r[p] !== V2 && r[p] !== V3 && r[p] !== C0 && r[p] !== C1) continue;
      if (hit === 'crown') r[p] = dx - dR < 0 ? C1 : C0;
      else if (hit.d > rad * 0.78 && hit.lit < -0.1) r[p] = V0;
      else if (hit.lit > 0.22 && hit.d < rad * 0.72) r[p] = V3;
      else if (hit.lit > -0.12) r[p] = V2;
      else if (hit.lit > -0.52) r[p] = V1;
      else r[p] = V0;
    }
  }
}

function paintBastionTower(r, W, H, cx, cR, rad, cols, { isSafeGround, isWater }) {
  const { K, L0, L1, L2, L3, L4, L5, L6, A1, SD0, SD1, T0 } = cols;
  const octDist = (dx, dR) => Math.max(Math.abs(dx), Math.abs(dR), (Math.abs(dx) + Math.abs(dR)) * 0.7071);

  for (let dR = -rad - 12; dR <= rad + 2; dR++) for (let dx = -rad - 2; dx <= rad + 12; dx++) {
    const px = cx + dx, R = cR + dR;
    if (px < 0 || px >= W || R < 0 || R >= H) continue;
    const p = R * W + px;
    if (isWater(r[p]) || octDist(dx, dR) <= rad) continue;
    let hit = 0;
    for (let k = 1; k <= 12; k++) if (octDist(dx - k, dR + k) <= rad) { hit = k; break; }
    if (hit) r[p] = isSafeGround(r[p]) ? (hit <= 8 ? SD0 : SD1) : T0;
  }

  for (let dR = -rad; dR <= rad; dR++) for (let dx = -rad; dx <= rad; dx++) {
    const px = cx + dx, R = cR + dR;
    if (px < 0 || px >= W || R < 0 || R >= H) continue;
    const p = R * W + px;
    if (isWater(r[p])) continue;
    const od = octDist(dx, dR);
    if (od > rad) continue;
    const edge = rad - od;
    const lit = -dx + dR;
    if (edge < 1.1) r[p] = lit >= -1 ? L6 : K;
    else if (edge < 2.6) r[p] = lit >= 0 ? L5 : (dR < -rad + 4 ? L0 : L1);
    else if (edge < 4.4) {
      const merlon = (((Math.floor(dx + rad) + Math.floor(dR + rad)) >> 1) & 1) === 0;
      r[p] = merlon ? (lit >= -2 ? L6 : L3) : L2;
    } else if (od <= 3.0) {
      // Flat recessed stone roof hatch (NO turret-ring hub!)
      r[p] = lit > 0 ? L4 : L2;
    } else {
      const inShadow = octDist(dx + 2, dR - 2) > rad - 4.4;
      r[p] = inShadow ? L1 : ((dx & 3) === 0 || (dR & 3) === 0) ? L3 : L4;
    }
  }
}

export function define({ P }) {
  const { K } = P;
  const S = P.ramps.sea;     // 12: deep dark green-teal oasis water (ALL V <= 0.40!)
  const C = P.ramps.canyon;  // 15: [0..5] SD0,SD1,S0,S1,S2,S3 | [6..10] R0..R4 | [11..14] V0..V3
  const B = P.ramps.bastion; // 15: [0..6] L0..L6 | [7..10] T0..T3 | [11..14] C0,C1,C2,A1

  const [SD0, SD1, S0, S1, S2, S3, R0, R1, R2, R3, R4, V0, V1, V2, V3] = C;
  const [L0, L1, L2, L3, L4, L5, L6, T0, T1, T2, T3, C0, C1, C2, A1] = B;

  // Load committed 4 x 64x64 cleaned PixelLab canyon patches (borderless interior sampling!)
  const hexToCode = new Map();
  for (let i = 1; i < P.hex.length; i++) hexToCode.set(P.hex[i].toLowerCase(), i);
  const matImg = readPng(join(ROOT, 'assets/tiles/core_s4/q2_materials.png'));
  const readPatch = (idx, fallback) => {
    const out = new Uint8Array(64 * 64);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const o = (y * matImg.width + idx * 64 + x) * 4;
      const hx = `#${((1 << 24) | (matImg.data[o] << 16) | (matImg.data[o + 1] << 8) | matImg.data[o + 2]).toString(16).slice(1)}`;
      out[y * 64 + x] = hexToCode.get(hx) ?? fallback;
    }
    return out;
  };
  const TEX_BASALT = readPatch(1, L1);
  const TEX_RUBBLE = readPatch(2, R1);

  // Committed 48x48 seamless NB3 Scorched Dune textures mapped strictly onto core_s4 palette ramps
  const nb3Dune = loadNb3BiomeTexture(ROOT, 'assets/tiles/sources/nb3_core_s4_dune.png', P, [S0, S1, S2, S3]);
  const nb3Mesa = loadNb3BiomeTexture(ROOT, 'assets/tiles/sources/nb3_core_s4_mesa.png', P, [R0, R1, R2, R3, R4]);

  const samplePatch = (tex, px, R) => {
    const sx = 6 + (((px % 52) + 52) % 52);
    const sy = 6 + (((R % 52) + 52) % 52);
    return tex[sy * 64 + sx];
  };

  const sandCodes = new Set([SD0, SD1, S0, S1, S2, S3]);
  const rockCodes = new Set([R0, R1, R2, R3, R4]);
  const basaltCodes = new Set([L0, L1, L2, T0, T1, T2]);
  const vegCodes = new Set([V0, V1, V2, V3]);
  const roadCodes = new Set([C0, C1, C2]);
  const groundCodes = new Set([S0, S1, S2, S3, C0, C1, C2, V0, V1, V2, V3, L0, L1, L2, T0, T1]);
  const isSand = (c) => c === K || sandCodes.has(c) || vegCodes.has(c);

  const paving = {
    slab: L4,
    joint: L3,
    asphalt: T1,
    patch: T2,
    paint: L6,
    shoulder: L2,
    kerbLit: L6,
    kerbDark: L2,
    lip: L5,
    face: L2,
    recess: L1,
    wall: K,
  };

  return {
    kit: {
      index: 'assets/tiles/core_s4/kit.json',
    },
    water: {
      material: WATER,
      roles: rolesFromRamp(S),
      weave: 'nb3_harbor',
      beach: { isSand, fill: S2, wet: [SD1, S0] },
      hardEdgeTiles: /^(water_bastion|bastion_)/,
      // Dark green-teal canyon oasis canal: tight shaded bank, subtle dark-teal foam (V <= 0.40!)
      coast: { shelfMin: 3, shelfSpan: 2, foamR: 1.0, darkT: 0.99, reefT: 0.99 },
      lapLevel: [0, 1, 1, 0],
      glint: ['D4', 'D5'],
    },
    semantic: {
      waterKind: K_WATER,
      classOf: (k) => (k === K_CONCRETE ? K_CONCRETE : K_SAND),
      defaultClass: K_SAND,
      smoothR: 0,
    },
    material(ctx) {
      const { i, j, k, wd, chunk, x, wy } = ctx;
      if (k === K_CONCRETE) return BASTION;

      const isSeam = chunk.id === 'oasis_enter' || chunk.id === 'bastion_enter' || chunk.id === 'boss_threshold';
      const period = chunk.rows * T;
      const wEdge = westMesaEdge(wy, period, isSeam);
      const eEdge = eastMesaEdge(wy, period, isSeam);

      // Outer ASYMMETRIC stepped red-rock canyon mesas (clear of convoy roads x=68 / x=202)
      if (x < wEdge || x > eEdge) return MESA;

      // Central canyon rock buttes in Seg 0 (`canyon_dry`)
      if (chunk.id === 'canyon_dry' && inDryButte(x, wy, period)) return MESA;

      // Lush dark emerald oasis bank pockets (organic gaps so the riverbanks never read as uniform ruler strips!)
      if ((chunk.id === 'oasis_loop' || chunk.id === 'oasis_enter' || chunk.id === 'bastion_enter') && wd === 1) {
        if (chunk.id === 'bastion_enter' && wy >= 16) return SAND;
        if (chunk.id === 'oasis_loop' && valueNoise(i + 7, j, 2, 433) < 0.34) return SAND;
        return GRASS;
      }

      if (isSeam && (wy < 16 || wy > chunk.rows * T - 16)) return SAND;
      if (Math.abs(x - 68) < 16 || Math.abs(x - 202) < 16) return SAND;
      if ((chunk.id === 'bastion_approach' || chunk.id === 'boss_arena') && x >= 72 && x <= 198) return SAND;

      // Eroded terracotta talus rubble aprons hugging the foot of mesas & side-canyons
      if (x < wEdge + 20 || x > eEdge - 22) {
        if (valueNoise(i, j, 3, 411) > 0.44) return REG;
      }
      // Organic large-scale dark volcanic basalt flats & shadowed wadis are sculpted directly in landPass (zero 16 px blocks!)
      return SAND;
    },
    repair(a, b) {
      if (a === WATER || b === WATER) {
        if (a !== WATER && a !== GRASS && a !== SAND && a !== BASTION) return SAND;
        return undefined;
      }
      if (a === BASTION && b !== SAND && b !== WATER) return undefined;
      if (b === BASTION && a !== SAND && a !== WATER) return SAND;
      if (a === MESA && b !== SAND) return undefined;
      if (b === MESA && a !== SAND) return SAND;
      if (a === GRASS && b !== WATER && b !== SAND) return SAND;
      if ((a === BASALT || a === REG) && b !== SAND) return SAND;
      return undefined;
    },
    bases: (kit) => ({
      [WATER]: [['water', new Uint8Array(256).fill(CODE.DEEP)]],
      // Seamless 3x3 (48x48) NB3 Scorched Dune sand & red-ochre sandstone mesa tiles
      [SAND]: nb3Dune.baseEntries('dune'),
      [BASALT]: kit.bases('basalt').map((id) => [`s4_${id}`, kit.tile(id)]),
      [REG]: kit.bases('rubble').map((id) => [`s4_${id}`, kit.tile(id)]),
      [GRASS]: kit.bases('oasis').map((id) => [`s4_${id}`, kit.tile(id)]),
      [MESA]: nb3Mesa.baseEntries('mesa'),
      [BASTION]: [0, 1, 2].flatMap((v) =>
        [0, 1, 2, 3].map((k) => [`bastion_v${v}_${k}`, concreteSlab(paving, v, (k & 2) !== 0, (k & 1) !== 0)]),
      ),
    }),
    transitions: [
      { lo: WATER, up: GRASS, name: 'water_grass', make: (m, kit) => wangWaterTile(kit.tile(kit.bases('oasis')[0]), m) },
      { lo: WATER, up: SAND, name: 'water_sand', make: (m) => wangWaterTile(nb3Dune.tiles[0], m) },
      { lo: WATER, up: BASTION, name: 'water_bastion', make: (m) => wangWaterBastion(paving, m) },
      { lo: SAND, up: GRASS, name: 'sand_grass', make: (m, kit) => kit.wang('sand_oasis', m) },
      { lo: SAND, up: BASALT, name: 'sand_basalt', make: (m, kit) => kit.wang('sand_basalt', m) },
      { lo: SAND, up: REG, name: 'sand_reg', make: (m, kit) => kit.wang('sand_rubble', m) },
      { lo: SAND, up: MESA, name: 'sand_mesa', make: (m, kit) => kit.wang('sand_cliff', m) },
      { lo: SAND, up: BASTION, name: 'sand_bastion', make: (m) => wangSandBastion(paving, nb3Dune.tiles[0], m, SD0, SD1) },
    ],
    composeTile({ nw, ne, sw, se }, kit) {
      const c = [nw, ne, sw, se];
      const bits = (pred) => c.reduce((b, m, k) => b | (pred(m) ? 1 << k : 0), 0);
      if (c.every((m) => m === WATER || m === SAND || m === GRASS)) {
        const t = kit.wang('sand_oasis', bits((m) => m === GRASS));
        const wm = bits((m) => m !== WATER);
        for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) if (!quadUpper(wm, x, y, 5.5)) t[y * T + x] = CODE.DEEP;
        return t;
      }
      if (c.every((m) => m === WATER || m === SAND || m === BASTION)) {
        const t = wangSandBastion(paving, nb3Dune.tiles[0], bits((m) => m === BASTION), SD0, SD1);
        const wm = bits((m) => m !== WATER);
        for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) if (!quadUpper(wm, x, y, 5.5)) t[y * T + x] = CODE.DEEP;
        return t;
      }
      return null;
    },
    pickBase(m, ids, i, j) {
      if (m === SAND || m === MESA) return ids[pickNb3Index(i, j)];
      if (m === BASTION) {
        const stain = hash(i, j, 44) < 0.72 ? 0 : 1 + Math.floor(hash(i, j, 45) * 2);
        return ids[stain * 4 + ((i & 1) === 0 ? 2 : 0) + ((j & 1) === 1 ? 1 : 0)];
      }
      return ids[Math.floor(hash(i, j, 40 + m) * ids.length)];
    },

    landPass(r, W, H, { chunk, sea, mats, padRows, wyOfR }) {
      const N = W * H;
      const period = chunk.rows * T;
      const isWaterPx = (c) => sea.isSeaCode(c);
      const isLandFloor = (c) => !isWaterPx(c) && (sandCodes.has(c) || roadCodes.has(c) || basaltCodes.has(c));
      const putLand = (px, R, code) => {
        if (px < 0 || px >= W || R < 0 || R >= H) return;
        const p = R * W + px;
        if (isWaterPx(r[p])) return;
        r[p] = code;
      };
      const tileAllMat = (px, R, matId) => {
        const ti = px >> 4, tj = (R >> 4) - padRows;
        return mats.get(ti, tj) === matId && mats.get(ti + 1, tj) === matId && mats.get(ti, tj + 1) === matId && mats.get(ti + 1, tj + 1) === matId;
      };

      // ── Pass 1: Wind-Sculpted 48x48 NB3 Golden Ochre Sand Dunes + Organic Dark Volcanic Basalt Outcrops ──
      {
        for (let R = 0; R < H; R++) {
          const wy = wyOfR(R);
          for (let px = 0; px < W; px++) {
            const p = R * W + px;
            const cur = r[p];
            if (isWaterPx(cur)) continue;
            if (tileAllMat(px, R, SAND)) {
              if (cur === S0 || cur === S1 || cur === S2 || cur === S3) {
                r[p] = nb3Dune.sampleAt(px, wy);
              }
            } else if (tileAllMat(px, R, REG)) {
              r[p] = samplePatch(TEX_RUBBLE, px, R);
            }
          }
        }

        // Bold organic dark volcanic basalt flats per chunk (sweeping curved bedrock pools giving every screen a dark mass!)
        const basaltPools = chunk.id === 'canyon_dry'
          ? [
              { cx: 110, wy: 108, rx: 32, ry: 44, rot: 0.35 },
              { cx: 162, wy: 344, rx: 34, ry: 48, rot: -0.28 },
              { cx: 112, wy: 472, rx: 30, ry: 38, rot: 0.25 },
              { cx: 158, wy: 658, rx: 34, ry: 42, rot: -0.32 },
            ]
          : chunk.id === 'oasis_loop'
            ? [
                { cx: 44, wy: 84, rx: 22, ry: 38, rot: 0.22 },
                { cx: 178, wy: 368, rx: 24, ry: 44, rot: -0.30 },
                { cx: 46, wy: 432, rx: 24, ry: 42, rot: 0.28 },
                { cx: 226, wy: 668, rx: 22, ry: 38, rot: -0.25 },
              ]
            : chunk.id === 'bastion_approach'
              ? [
                  { cx: 226, wy: 116, rx: 18, ry: 36, rot: -0.20 },
                  { cx: 42, wy: 376, rx: 16, ry: 38, rot: 0.24 },
                  { cx: 224, wy: 472, rx: 18, ry: 40, rot: -0.22 },
                ]
              : chunk.id === 'boss_arena'
                ? [
                    { cx: 226, wy: 124, rx: 18, ry: 36, rot: -0.22 },
                    { cx: 44, wy: 364, rx: 16, ry: 34, rot: 0.20 },
                  ]
                : [];

        if (basaltPools.length) {
          const bMask = new Uint8Array(N);
          for (let R = 0; R < H; R++) {
            const wy = ((wyOfR(R) % period) + period) % period;
            for (let px = 0; px < W; px++) {
              const lx = px + ORIGIN_X;
              const p = R * W + px;
              if (isWaterPx(r[p]) || rockCodes.has(r[p]) || vegCodes.has(r[p])) continue;
              for (const bp of basaltPools) {
                let dy = wy - bp.wy;
                if (dy > period * 0.5) dy -= period;
                if (dy < -period * 0.5) dy += period;
                const dx = lx - bp.cx;
                const ca = Math.cos(bp.rot), sa = Math.sin(bp.rot);
                const u = (dx * ca + dy * sa) / bp.rx;
                const v = (-dx * sa + dy * ca) / bp.ry;
                const ang = Math.atan2(v, u);
                const wob = 0.86 + 0.14 * Math.sin(ang * 3 + bp.cx * 0.1) + 0.08 * Math.cos(ang * 5 - bp.wy * 0.05);
                if (Math.hypot(u, v) <= wob) { bMask[p] = 1; break; }
              }
            }
          }
          const bAt = (x, Rv) => (x < 0 || x >= W || Rv < 0 || Rv >= H ? 0 : bMask[Rv * W + x]);
          for (let R = 0; R < H; R++) for (let px = 0; px < W; px++) {
            const p = R * W + px;
            if (isWaterPx(r[p]) || rockCodes.has(r[p]) || vegCodes.has(r[p])) continue;
            if (bMask[p]) {
              const nw = !bAt(px - 1, R) || !bAt(px, R + 1);
              const nw2 = !bAt(px - 2, R) || !bAt(px, R + 2);
              const se = !bAt(px + 1, R) || !bAt(px, R - 1);
              if (se) r[p] = K;
              else if (nw) r[p] = L2;
              else if (nw2) r[p] = L1;
              else r[p] = samplePatch(TEX_BASALT, px, R);
            } else if (sandCodes.has(r[p]) && (bAt(px - 1, R + 1) || bAt(px - 2, R + 2) || bAt(px - 3, R + 3))) {
              r[p] = bAt(px - 1, R + 1) ? SD0 : SD1;
            }
          }
        }
      }

      // ── Pass 1b: E-W CROSS FEATURES on Dry Canyon & Oasis (every ~1.5 screens = ~384 px!) ──
      //   - Feature A (wy ~ 212 dry / 196 oasis): Wide E-W Dark Volcanic Basalt Wadi Gorge with organic talus banks
      //   - Feature B (wy ~ 565): Monumental E-W Stepped Sandstone Retaining Terrace & Deep Canyon Shadow Band (NO thin wire!)
      if (chunk.id === 'canyon_dry' || chunk.id === 'oasis_loop') {
        const isDry = chunk.id === 'canyon_dry';
        const wadiY = isDry ? 212 : 196;
        const terraceY = 565;

        for (let R = 0; R < H; R++) {
          const wy = ((wyOfR(R) % period) + period) % period;
          for (let px = 0; px < W; px++) {
            const lx = px + ORIGIN_X;
            const p = R * W + px;
            if (isWaterPx(r[p]) || rockCodes.has(r[p])) continue;

            // Feature A: Wide E-W Dark Volcanic Basalt Wadi Gorge (organic shadowed cutbanks, no orange noodle!)
            const wadiCenter = wadiY + Math.sin((lx / 270) * Math.PI * 2) * 11 + Math.cos((lx / 90) * Math.PI) * 5;
            const dWadi = wy - wadiCenter;
            const wadiHw = 23 + 4 * Math.sin((lx / 60) * Math.PI);
            if (Math.abs(dWadi) <= wadiHw + 5) {
              const wob = (pNoise64(px, R, 8, 861) - 0.5) * 3.0;
              const dEff = dWadi + wob;
              if (dEff > wadiHw && dEff <= wadiHw + 2.2) {
                r[p] = S3; // sunlit north canyon rim
              } else if (dEff > wadiHw - 6.5 && dEff <= wadiHw) {
                r[p] = dEff > wadiHw - 3.2 ? K : SD0; // deep shadowed north drop-off wall!
              } else if (dEff < -wadiHw + 2.6 && dEff >= -wadiHw) {
                r[p] = L2; // weathered basalt-sandstone south lip
              } else if (dEff < -wadiHw && dEff >= -wadiHw - 3.0) {
                r[p] = S1; // soft ochre transition back onto floor sand
              } else if (Math.abs(dEff) < wadiHw) {
                r[p] = samplePatch(TEX_BASALT, px, R);
              }
            }

            // Feature B: Broad E-W Stepped Sandstone & Basalt Retaining Bench + 14 px Cast Shadow Band (wy ~ 565)
            const tCenter = terraceY - (lx - 135) * 0.05 + Math.sin((lx / 135) * Math.PI * 2) * 5;
            const dT = wy - tCenter;
            if (dT >= -14 && dT <= 24) {
              if (dT >= 22 && dT <= 24) {
                r[p] = L6; // crisp sunlit north stone coping rim
              } else if (dT >= 14 && dT < 22) {
                // Weathered travertine-limestone retaining terrace top (broad 8 px masonry shelf!)
                const joint = (lx % 12 === 0) || (Math.floor(dT) === 18);
                r[p] = joint ? L3 : L4;
              } else if (dT >= 4 && dT < 14) {
                // Lower dark shadowed basalt/sandstone retaining face with vertical weathered buttresses
                const buttress = (lx % 24) < 6;
                if (dT >= 12) r[p] = buttress ? L5 : L2;
                else if (dT < 6) r[p] = K;
                else r[p] = buttress ? L3 : L1;
              } else if (dT >= 0 && dT < 4) {
                r[p] = dT < 2 ? SD0 : K;
              } else if (dT >= -14 && dT < 0) {
                // Deep continuous 14 px hard cast shadow band across the canyon floor!
                if (sandCodes.has(r[p]) || basaltCodes.has(r[p])) r[p] = dT >= -9 ? SD0 : SD1;
              }
            }
          }

          // Where Feature B retaining wall meets the oasis canal banks, cap both banks with stepped limestone
          // canal abutment piers and a submerged foaming stone weir across the water (strictly water-preserving!).
          if (!isDry) {
            let wMin = 999, wMax = -1;
            for (let px = 0; px < W; px++) {
              if (isWaterPx(r[R * W + px])) {
                const lx = px + ORIGIN_X;
                if (lx < wMin) wMin = lx;
                if (lx > wMax) wMax = lx;
              }
            }
            if (wMin < wMax) {
              const tMid = terraceY - (135 - 135) * 0.05; // 565
              const dMid = wy - tMid;
              // 1. Stepped limestone abutment piers gripping both oasis banks (strictly on solid land!)
              if (dMid >= -10 && dMid <= 26) {
                for (const [a0, a1, isWestPier] of [[wMin - 9, wMin - 1, true], [wMax + 1, wMax + 9, false]]) {
                  for (let lx = a0; lx <= a1; lx++) {
                    const px = lx - ORIGIN_X;
                    if (px < 0 || px >= W) continue;
                    const p = R * W + px;
                    if (isWaterPx(r[p]) || rockCodes.has(r[p])) continue;
                    const dW = lx - a0, dE = a1 - lx;
                    if (dMid < -2) {
                      // South cast shadow below abutment pier onto bank sand/grass
                      if (dMid >= -8 && (sandCodes.has(r[p]) || vegCodes.has(r[p]) || basaltCodes.has(r[p]))) {
                        r[p] = dMid >= -5 ? SD0 : SD1;
                      }
                      continue;
                    }
                    const dS = dMid + 2, dN = 26 - dMid;
                    if (dS <= 1 || dE === 0) r[p] = K;
                    else if (dS <= 3 || dE === 1) r[p] = L1;
                    else if (dN <= 1 || dW === 0) r[p] = L6;
                    else if (dN === 2 || dW === 1) r[p] = L5;
                    else if (dS <= 7) r[p] = ((lx % 4 === 0) ? L1 : L2);
                    else r[p] = ((lx % 5 === 0 || (Math.floor(dMid) % 6 === 0)) ? L3 : (isWestPier ? L5 : L4));
                  }
                }
              }
              // 2. Submerged stepped canal weir / spillway across the water (strictly sea codes: 100% water agreement!)
              if (dMid >= -6 && dMid <= 16) {
                for (let lx = wMin; lx <= wMax; lx++) {
                  const px = lx - ORIGIN_X;
                  if (px < 0 || px >= W) continue;
                  const p = R * W + px;
                  if (!isWaterPx(r[p])) continue;
                  const dBank = Math.min(lx - wMin, wMax - lx);
                  const ripple = Math.sin(lx * 0.45) * 1.1;
                  const dW = dMid + ripple;
                  if (dW >= 12 && dW <= 15) {
                    // Upstream dark submerged weir sill & crest shadow
                    r[p] = dBank <= 2 ? CODE.DEEP_SH : CODE.SHELF_SH;
                  } else if (dW >= 7 && dW < 12) {
                    // Turbulent white-water spill crest across the submerged sill
                    r[p] = dW >= 9.5 ? CODE.FOAM : CODE.LAP;
                  } else if (dW >= 1 && dW < 7) {
                    // Aerated shallow turquoise boil pool below the weir drop
                    r[p] = ((lx + R) & 3) === 0 ? CODE.LAP : CODE.SHELF;
                  } else if (dW >= -5 && dW < 1) {
                    // Downstream plunge shadow tapering back into deep oasis canal
                    r[p] = dBank <= 3 || dW >= -2 ? CODE.DEEP_SH : CODE.SHELF_SH;
                  }
                }
              }
            }
          }
        }
      }

      // ── Pass 2: Twin compacted desert supply convoy roads (`x ≈ 68` and `x ≈ 202`) + stone wadi causeways ──────
      const isBastionChunk =
        chunk.id === 'bastion_approach' || chunk.id === 'boss_arena' || chunk.id === 'boss_threshold';
      for (let R = 0; R < H; R++) {
        const wy = wyOfR(R);
        const wyMod = ((wy % period) + period) % period;
        const mileMod = ((wy % 64) + 64) % 64;
        const inMile = mileMod >= 30 && mileMod <= 33;
        const onCauseway = (chunk.id === 'canyon_dry' && (Math.abs(wyMod - 212) <= 32 || Math.abs(wyMod - 575) <= 22)) ||
          (chunk.id === 'oasis_loop' && (Math.abs(wyMod - 196) <= 30 || Math.abs(wyMod - 575) <= 22));

        for (let ci = 0; ci < S4_CONVOY_ROAD_CENTERS.length; ci++) {
          const rcx = S4_CONVOY_ROAD_CENTERS[ci] + (isBastionChunk ? (ci === 0 ? -5 : 5) : 0);
          const xMin = Math.floor(rcx - S4_CONVOY_ROAD_HALF_W - 3);
          const xMax = Math.ceil(rcx + S4_CONVOY_ROAD_HALF_W + 3);
          for (let lx = xMin; lx <= xMax; lx++) {
            const px = lx - ORIGIN_X;
            if (px < 0 || px >= W) continue;
            const p = R * W + px;
            if (isWaterPx(r[p]) || rockCodes.has(r[p])) continue;
            if (isBastionChunk && lx >= 73 && lx <= 197) continue;
            const dx = lx - rcx;
            const adx = Math.abs(dx);
            if (onCauseway && adx <= S4_CONVOY_ROAD_HALF_W + 2.5) {
              // Weathered limestone stone causeway crossing the E-W dark basalt wadi!
              if (adx > S4_CONVOY_ROAD_HALF_W + 1.0) putLand(px, R, dx < 0 ? L6 : K);
              else if (adx > S4_CONVOY_ROAD_HALF_W - 0.5) putLand(px, R, dx < 0 ? L5 : L1);
              else if (Math.abs(adx - 3.8) < 1.2) putLand(px, R, L2);
              else putLand(px, R, ((wy & 7) === 0) ? L3 : L4);
              continue;
            }
            if (inMile && adx > S4_CONVOY_ROAD_HALF_W + 0.5 && adx <= S4_CONVOY_ROAD_HALF_W + 2.6 && ((ci === 0 && dx < 0) || (ci === 1 && dx > 0))) {
              putLand(px, R, mileMod === 33 ? L6 : mileMod === 30 ? SD1 : L4);
              continue;
            }
            if (adx > S4_CONVOY_ROAD_HALF_W) continue;
            const inRut = Math.abs(adx - 3.8) < 1.35;
            const isBerm = adx > S4_CONVOY_ROAD_HALF_W - 1.4;
            const drift = pNoise64(px, R, 16, 830);
            if (inRut) putLand(px, R, drift > 0.80 ? C1 : C0);
            else if (isBerm) putLand(px, R, dx < 0 ? S3 : S0);
            else if (drift > 0.88 && adx > 4.5) putLand(px, R, S2);
            else putLand(px, R, ((wy & 31) === 0 && adx < 3) ? C0 : drift < 0.38 ? C1 : C2);
          }
        }
      }

      // ── Pass 3: Asymmetric Stratified Red-Rock Stepped Mesas (PixelLab `cliff_strata`!) + Long 20 px SE Shadows ──
      {
        const mesaRaw = new Uint8Array(N);
        for (let R = 0; R < H; R++) {
          const tj = (R >> 4) - padRows;
          for (let px = 0; px < W; px++) {
            const p = R * W + px;
            if (!rockCodes.has(r[p])) continue;
            const ti = px >> 4;
            if (mats.get(ti, tj) === MESA || mats.get(ti + 1, tj) === MESA || mats.get(ti, tj + 1) === MESA || mats.get(ti + 1, tj + 1) === MESA) {
              mesaRaw[p] = 1;
            }
          }
        }
        for (let R = 1; R < H - 1; R++) for (let px = 1; px < W - 1; px++) {
          const p = R * W + px;
          if ((r[p] === SD0 || r[p] === SD1 || r[p] === K) && (mesaRaw[p - 1] || mesaRaw[p + 1] || mesaRaw[p - W] || mesaRaw[p + W])) {
            if (!isWaterPx(r[p])) r[p] = S2;
          }
        }
        const mesa = smoothBinaryMask(mesaRaw, W, H, 3);
        const invM = new Uint8Array(N);
        for (let p = 0; p < N; p++) invM[p] = mesa[p] ^ 1;
        const dIn = distanceField(invM, W, H);
        const dOut = distanceField(mesa, W, H);

        // Asymmetric terrace heights: West wall is a TALL 3-tier plateau; East wall is lower 2-tier with deep dark recesses!
        const upperRaw = new Uint8Array(N);
        for (let R = 0; R < H; R++) for (let px = 0; px < W; px++) {
          const p = R * W + px;
          const onWest = (px + ORIGIN_X) < 135;
          const inset = onWest ? 8.0 : 12.0; // West mesa rises steeper & higher!
          if (mesa[p] && dIn[p] >= inset + (pNoise64(px, R, 16, 840) - 0.5) * 3.0) upperRaw[p] = 1;
        }
        const upper = smoothBinaryMask(upperRaw, W, H, 2);

        const crownRaw = new Uint8Array(N);
        for (let R = 0; R < H; R++) for (let px = 0; px < W; px++) {
          const p = R * W + px;
          if (upper[p] && (px + ORIGIN_X) < 135 && dIn[p] >= 16.5) crownRaw[p] = 1; // Crown caprock on tall west mesa ONLY!
        }
        const crown = smoothBinaryMask(crownRaw, W, H, 2);

        const atM = (m, x, Rv) => (x < 0 || x >= W || Rv < 0 || Rv >= H ? 0 : m[Rv * W + x]);
        const distDown = (m, x, Rv, max) => { for (let k = 1; k <= max; k++) if (!atM(m, x, Rv - k)) return k; return 0; };
        const distRight = (m, x, Rv, max) => { for (let k = 1; k <= max; k++) if (!atM(m, x + k, Rv)) return k; return 0; };
        const distUp = (m, x, Rv, max) => { for (let k = 1; k <= max; k++) if (!atM(m, x, Rv + k)) return k; return 0; };
        const distLeft = (m, x, Rv, max) => { for (let k = 1; k <= max; k++) if (!atM(m, x - k, Rv)) return k; return 0; };

        const out = r.slice();
        for (let R = 0; R < H; R++) for (let px = 0; px < W; px++) {
          const p = R * W + px;
          if (isWaterPx(out[p])) continue;
          if (mesaRaw[p] && !mesa[p]) out[p] = S2;

          if (!mesa[p]) {
            // Eroded terracotta rubble skirt right at the mesa foot
            if (dOut[p] <= 5.0 && isLandFloor(out[p])) {
              const rc = samplePatch(TEX_RUBBLE, px, R);
              if (dOut[p] <= 2.5 && (rc === R1 || rc === R2 || rc === R3)) out[p] = rc;
              else if (rc === R0 || rc === R1) out[p] = R1;
            }
            // LONG HARD 45-DEG LOWER-RIGHT CAST SHADOWS from tall west mesas & buttes (up to 22 px -> strong dark mass!)
            let hitBase = 0, hitUpper = 0;
            for (let k = 1; k <= 22; k++) {
              if (!hitBase && k <= 14 && (atM(mesa, px - k, R + k) || (k <= 9 && atM(mesa, px, R + k)) || (k <= 12 && atM(mesa, px - k, R)))) hitBase = k;
              if (!hitUpper && atM(upper, px - k, R + k)) hitUpper = k;
            }
            if (hitBase || hitUpper) {
              const d = hitBase && hitUpper ? Math.min(hitBase, hitUpper) : (hitBase || hitUpper);
              const deepLim = hitUpper ? 16 : 10;
              if (groundCodes.has(out[p]) || rockCodes.has(out[p])) out[p] = d <= deepLim ? SD0 : SD1;
            }
            continue;
          }

          const ds = distDown(mesa, px, R, 8);
          const de = distRight(mesa, px, R, 6);
          const dn = distUp(mesa, px, R, 4);
          const dw = distLeft(mesa, px, R, 4);
          const faceH = 5 + Math.round(2 * pNoise64(px, 0, 16, 851));

          if (ds && ds <= faceH) {
            if (ds === 1) out[p] = K;
            else if (ds === 2) out[p] = R0;
            else if (ds === faceH) out[p] = R3;
            else {
              const crack = hash(((px & 63) >> 1) + ds, 0, 852) < 0.22;
              out[p] = crack ? R0 : ds === Math.floor(faceH * 0.55) ? R2 : R1;
            }
            continue;
          }
          if (de && de <= 5) {
            if (de === 1) out[p] = K;
            else if (de === 2) out[p] = R0;
            else if (de === 3) out[p] = R1;
            else if (de === 4) out[p] = ((R & 7) === 3) ? R0 : R1;
            else out[p] = R2;
            continue;
          }

          // Stratified 48x48 NB3 red-ochre sandstone cliff interior (`nb3_core_s4_mesa`)!
          const strataC = nb3Mesa.sampleAt(px, wyOfR(R));
          if (upper[p]) {
            const uds = distDown(upper, px, R, 6);
            const ude = distRight(upper, px, R, 5);
            const udn = distUp(upper, px, R, 3);
            const udw = distLeft(upper, px, R, 3);
            if (uds && uds <= 5) { out[p] = uds === 1 ? K : uds === 2 ? R0 : uds <= 4 ? R1 : R2; continue; }
            if (ude && ude <= 4) { out[p] = ude === 1 ? K : ude === 2 ? R0 : ude === 3 ? R1 : R2; continue; }
            if (crown[p]) {
              const cds = distDown(crown, px, R, 4), cde = distRight(crown, px, R, 3);
              const cdn = distUp(crown, px, R, 2), cdw = distLeft(crown, px, R, 2);
              if (cds && cds <= 3) { out[p] = cds === 1 ? R0 : R1; continue; }
              if (cde && cde <= 2) { out[p] = cde === 1 ? R0 : R1; continue; }
              if ((cdn && cdn <= 2) || (cdw && cdw <= 2)) { out[p] = R4; continue; }
            } else {
              let cSh = false;
              for (let k = 1; k <= 4 && !cSh; k++) if (atM(crown, px - k, R + k) || atM(crown, px - k, R)) cSh = true;
              if (cSh) { out[p] = R0; continue; }
            }
            if ((udn && udn <= 2) || (udw && udw <= 2)) { out[p] = R4; continue; }
            out[p] = strataC === K ? R1 : strataC === R0 ? R2 : strataC;
            continue;
          } else {
            let uSh = false;
            for (let k = 1; k <= 5 && !uSh; k++) if (atM(upper, px - k, R + k) || (k <= 4 && atM(upper, px - k, R))) uSh = true;
            if (uSh) { out[p] = R0; continue; }
          }

          if ((dn && dn <= 2) || (dw && dw <= 3)) {
            out[p] = (dw === 1 || dn === 1) ? R4 : R3;
          } else {
            out[p] = strataC === R4 ? R3 : strataC === K ? R0 : strataC;
          }
        }
        r.set(out);
      }

      // ── Pass 4: Dark Green-Teal Oasis Canal Bank Shadows & Sculpted Date-Palm Groves ──────────────────────────
      if (chunk.id === 'oasis_loop' || chunk.id === 'oasis_enter' || chunk.id === 'bastion_enter') {
        const vegMask = new Uint8Array(N);
        for (let p = 0; p < N; p++) if (vegCodes.has(r[p])) vegMask[p] = 1;
        const atV = (x, Rv) => (x < 0 || x >= W || Rv < 0 || Rv >= H ? 0 : vegMask[Rv * W + x]);
        const vOut = r.slice();
        for (let R = 0; R < H; R++) for (let px = 0; px < W; px++) {
          const p = R * W + px;
          if (isWaterPx(r[p]) || rockCodes.has(r[p]) || roadCodes.has(r[p])) continue;
          if (chunk.id === 'bastion_enter' && wyOfR(R) >= 22) {
            if (vegCodes.has(r[p])) vOut[p] = S2;
            continue;
          }
          if (!vegMask[p] && (sandCodes.has(vOut[p]) || basaltCodes.has(vOut[p]))) {
            if (atV(px - 1, R + 1) || atV(px - 2, R + 2) || atV(px - 3, R + 3) || atV(px - 1, R) || atV(px, R + 1)) {
              vOut[p] = (atV(px - 1, R + 1) || atV(px - 1, R)) ? SD0 : SD1;
            }
          }
        }
        r.set(vOut);

        // Crisp 4 px shadow into west/north edges of the dark green-teal canal
        for (let R = 0; R < H; R++) for (let px = 4; px < W; px++) {
          const p = R * W + px;
          if (!isWaterPx(r[p])) continue;
          const landW = !isWaterPx(r[p - 1]) || !isWaterPx(r[p - 2]) || !isWaterPx(r[p - 3]) || !isWaterPx(r[p - 4]);
          const landN = R + 2 < H && (!isWaterPx(r[(R + 1) * W + px]) || !isWaterPx(r[(R + 2) * W + px]));
          if ((landW || landN) && r[p] !== CODE.FOAM) {
            r[p] = r[p] === CODE.SHELF ? CODE.SHELF_SH : CODE.DEEP_SH;
          }
        }

        if (chunk.id === 'oasis_enter') {
          const grottoR = padRows * T + 31, gcx = 135 - ORIGIN_X;
          for (let dR = -14; dR <= 8; dR++) for (let dx = -24; dx <= 24; dx++) {
            const px = gcx + dx, R = grottoR + dR;
            if (px < 0 || px >= W || R < 0 || R >= H) continue;
            const p = R * W + px;
            if (isWaterPx(r[p])) continue;
            const ell = Math.hypot(dx / 21, (dR + 2) / 11);
            if (ell <= 1.0 && dR <= 3) {
              const lit = -dx + dR;
              if (ell > 0.88) r[p] = lit > 0 ? R4 : SD0;
              else if (ell > 0.65) r[p] = lit > 3 ? R3 : lit < -4 ? R1 : R2;
              else if (dR < -2) r[p] = lit > 2 ? L5 : L3;
            }
          }
          const palmCols = { V0, V1, V2, V3, C0, C1, SD0, isLand: (c) => !isWaterPx(c) && (sandCodes.has(c) || vegCodes.has(c) || basaltCodes.has(c)) };
          paintPalmCluster(r, W, H, 108 - ORIGIN_X, padRows * T + 48, [[0, 0, 8.2, 0.2], [5, 7, 6.4, 0.9]], palmCols);
          paintPalmCluster(r, W, H, 162 - ORIGIN_X, padRows * T + 54, [[0, 0, 8.0, 0.5], [-5, 7, 6.2, 1.3]], palmCols);
        }

        if (chunk.id === 'oasis_loop') {
          const palmCols = { V0, V1, V2, V3, C0, C1, SD0, isLand: (c) => !isWaterPx(c) && (sandCodes.has(c) || vegCodes.has(c) || basaltCodes.has(c)) };
          const slots = [
            { wy: 56, side: -1 }, { wy: 124, side: 1 }, { wy: 248, side: -1 }, { wy: 318, side: 1 },
            { wy: 404, side: -1 }, { wy: 478, side: 1 }, { wy: 616, side: -1 }, { wy: 702, side: 1 },
          ];
          for (let idx = 0; idx < slots.length; idx++) {
            const sl = slots[idx];
            const cx = loopOasisCenterX(sl.wy, period) + sl.side * 24;
            const cR = padRows * T + sl.wy;
            const flip = sl.side;
            paintPalmCluster(r, W, H, cx - ORIGIN_X, cR, [
              [0, 0, 8.2, idx * 0.5], [5 * flip, 7, 6.4, idx * 0.5 + 0.9], [-3 * flip, -7, 5.8, idx * 0.5 + 1.6],
            ], palmCols);
          }
        }
      }

      // ── Pass 5: ASYMMETRIC Travertine-Limestone Bastion Ramparts, Staggered Towers & E-W Cross Trenches (Segs 5..7) ──
      if (chunk.id === 'bastion_enter' || chunk.id === 'bastion_approach' || chunk.id === 'boss_threshold' || chunk.id === 'boss_arena') {
        const isEnter = chunk.id === 'bastion_enter';
        const isBoss = chunk.id === 'boss_arena' || chunk.id === 'boss_threshold';
        const bastionMinY = isEnter ? 24 : -padRows * T;
        // Asymmetric bastion outer widths (west wall slightly broader fortified rampart, east wall recessed supply terrace!)
        const wallOuterW = isBoss ? 72 : 76;
        const wallOuterE = isBoss ? 198 : 194;
        const wallInnerW = isBoss ? 94 : 98;
        const wallInnerE = isBoss ? 176 : 172;
        const rwyW = isBoss ? 98 : 104;
        const rwyE = isBoss ? 172 : 166;

        if (isEnter) {
          for (let R = 0; R < H; R++) {
            if (wyOfR(R) >= bastionMinY) continue;
            for (let lx = 70; lx <= 200; lx++) {
              const px = lx - ORIGIN_X;
              if (px < 0 || px >= W) continue;
              const p = R * W + px;
              if (!isWaterPx(r[p]) && ((r[p] >= L0 && r[p] <= L6) || r[p] === K || r[p] === SD0 || r[p] === SD1)) r[p] = S2;
            }
          }
        }

        // E-W Cross Features across Bastion & Boss Arena (transverse dark blast-deflector trenches & service causeways!)
        const crossBarsY = chunk.id === 'bastion_approach' ? [232, 608] : chunk.id === 'boss_arena' ? [164] : [];

        for (let R = 0; R < H; R++) {
          const wy = wyOfR(R);
          if (wy < bastionMinY) continue;
          const wyMod = ((wy % period) + period) % period;
          const relY = wy - bastionMinY;
          const dashOn = (((wy % 24) + 24) % 24) < 12;
          const chevMod = ((wy % 128) + 128) % 128;
          const bayMod = ((wy % 48) + 48) % 48;
          const crenelOn = (Math.floor(wy / 10) & 1) === 0;
          const buttressOn = (((wy % 32) + 32) % 32) < 8;

          let inCrossTrench = false;
          let crossDy = 999;
          for (const cy of crossBarsY) {
            const d = wyMod - cy;
            if (Math.abs(d) <= 18) { inCrossTrench = true; crossDy = d; break; }
          }

          // Extend E-W cross-trench / shadow causeway all the way into the outer west & east red-rock canyon walls!
          if (inCrossTrench) {
            for (let lx = 8; lx <= 262; lx++) {
              const px = lx - ORIGIN_X;
              if (px < 0 || px >= W) continue;
              const p = R * W + px;
              if (isWaterPx(r[p]) || rockCodes.has(r[p])) continue;
              if (lx < wallOuterW || lx > wallOuterE) {
                if (crossDy >= 15) putLand(px, R, L5);
                else if (crossDy >= 12) putLand(px, R, K);
                else if (crossDy <= -15) putLand(px, R, L4);
                else if (crossDy <= -12) putLand(px, R, L1);
                else putLand(px, R, samplePatch(TEX_BASALT, px, R));
              }
            }
          }

          for (let lx = wallOuterW - 4; lx <= wallOuterE + 14; lx++) {
            const px = lx - ORIGIN_X;
            if (px < 0 || px >= W) continue;
            const p = R * W + px;
            if (isWaterPx(r[p])) continue;

            // Long 12 px hard SE cast shadow off east limestone bastion wall onto canyon sand!
            if (lx > wallOuterE) {
              const dE = lx - wallOuterE;
              if (dE <= 12 && isLandFloor(r[p])) r[p] = dE <= 8 ? SD0 : SD1;
              continue;
            }
            if (lx < wallOuterW) {
              const dW = wallOuterW - lx;
              if (buttressOn && dW <= 3) putLand(px, R, dW === 3 ? L6 : L5);
              continue;
            }

            // South curtain gatehouse & dark aqueduct culvert in `bastion_enter`
            if (isEnter && relY < 18) {
              const absC = Math.abs(lx - 135);
              if (absC <= 13 && relY < 9) {
                const archTop = 8.5 - (absC * absC) / 28;
                putLand(px, R, relY < archTop ? (relY < 3 ? K : L0) : (absC < 11 ? L6 : L5));
              } else if (relY <= 1) putLand(px, R, K);
              else if (relY <= 4) putLand(px, R, L1);
              else if (relY <= 7) putLand(px, R, ((lx >> 2) & 1) ? L2 : L3);
              else if (relY >= 16) putLand(px, R, L6);
              else if (relY >= 13) putLand(px, R, ((Math.floor(lx / 8) & 1) === 0) ? L6 : L3);
              else putLand(px, R, L4);
              continue;
            }

            // E-W Transverse Armored Blast-Deflector Trench & Cross-Walkway cutting right across the runway & ramparts!
            if (inCrossTrench) {
              if (crossDy === 18) putLand(px, R, L6);
              else if (crossDy === 17) putLand(px, R, L5);
              else if (crossDy >= 14 && crossDy <= 16) putLand(px, R, (lx % 8 < 4) ? L4 : L2);
              else if (crossDy >= 11 && crossDy <= 13) putLand(px, R, K);
              else if (crossDy <= -16) putLand(px, R, L5);
              else if (crossDy <= -13) putLand(px, R, L1);
              else if (crossDy >= -12 && crossDy <= 10) {
                // Dark recessed blast-deflector exhaust pit with heavy iron cross-ribs!
                const rib = (lx % 10) < 2;
                const warmSlit = Math.abs(crossDy) <= 3 && (lx % 10) >= 4 && (lx % 10) <= 7;
                putLand(px, R, rib ? T3 : warmSlit ? R1 : T0);
              }
              continue;
            }

            // Asymmetric Outer Travertine-Limestone Ramparts (West: heavy ashlar casemates; East: stepped recessed ammo bays!)
            if (lx < wallInnerW || lx > wallInnerE) {
              const onWest = lx < wallInnerW;
              const dOutWall = onWest ? lx - wallOuterW : wallOuterE - lx;
              const dInWall = onWest ? wallInnerW - 1 - lx : lx - (wallInnerE + 1);
              if (dOutWall === 0) putLand(px, R, onWest ? L6 : K);
              else if (dOutWall === 1) putLand(px, R, onWest ? L5 : L0);
              else if (dOutWall <= 3) putLand(px, R, onWest ? (crenelOn ? L6 : L4) : (crenelOn ? L2 : L1));
              else if (dInWall === 0) putLand(px, R, onWest ? K : L6);
              else if (dInWall === 1) putLand(px, R, onWest ? L0 : L5);
              else if (dInWall <= 3) putLand(px, R, onWest ? L1 : L4);
              else if (!onWest && dOutWall >= 5 && dOutWall <= 14 && ((wyMod + 32) % 96) >= 16 && ((wyMod + 32) % 96) <= 56) {
                // East-only recessed dark ammo/supply trench bay (breaks left-right rampart mirroring!)
                const by = ((wyMod + 32) % 96) - 16;
                if (by <= 1 || dOutWall === 14) putLand(px, R, K);
                else if (by >= 39 || dOutWall === 5) putLand(px, R, L5);
                else putLand(px, R, (by % 8 < 2) ? T2 : T0);
              } else if (onWest && dOutWall >= 6 && dOutWall <= 11 && (Math.floor(wy / 48) % 2) === 0 && ((wy % 48) >= 18 && (wy % 48) <= 25)) {
                putLand(px, R, (wy % 48) <= 20 ? K : L0);
              } else {
                const course = (wy & 15) === 0 || ((lx + ((wy >> 4) & 1) * 8) & 15) === 0;
                putLand(px, R, course ? (onWest ? L4 : L3) : (onWest ? L5 : L4));
              }
              continue;
            }

            // Inner aprons & copper-terracotta fuel manifolds (asymmetric: fuel pipe west, recessed drainage east!)
            if (lx < rwyW || lx > rwyE) {
              const onWest = lx < rwyW;
              const dFromWall = onWest ? lx - wallInnerW : wallInnerE - lx;
              if (onWest && dFromWall <= 4) putLand(px, R, dFromWall <= 2 ? T0 : L2);
              else if (bayMod < 2) putLand(px, R, bayMod === 0 ? L6 : L2);
              else if (onWest && dFromWall === 5) putLand(px, R, (Math.floor(wy / 6) & 1) === 0 ? R2 : A1);
              else if (!onWest && dFromWall === 3) putLand(px, R, T0);
              else putLand(px, R, L4);
              continue;
            }

            // Central Fortified Dark Basalt-Tarmac Runway (`[rwyW..rwyE]`)
            const absC = Math.abs(lx - 135);
            const dFromRwyW = lx - rwyW;
            const dFromRwyE = rwyE - lx;

            if (dFromRwyW < 3) { putLand(px, R, dFromRwyW === 0 ? K : T0); continue; }
            if (dFromRwyE === 0) { putLand(px, R, L5); continue; }

            if (chunk.id === 'boss_threshold' && wy >= 16 && wy <= 46) {
              if (wy >= 16 && wy <= 20) { putLand(px, R, absC <= 26 ? A1 : L6); continue; }
              if (wy >= 24 && wy <= 42 && absC <= 26 && ((Math.floor(lx / 4) & 1) === 0)) { putLand(px, R, L6); continue; }
              if (wy >= 44 && wy <= 46) { putLand(px, R, R2); continue; }
            }

            if ((dFromRwyW >= 4 && dFromRwyW <= 5) || (dFromRwyE >= 3 && dFromRwyE <= 4)) { putLand(px, R, L6); continue; }
            if (dFromRwyW === 6 || dFromRwyE === 5) { putLand(px, R, R2); continue; }

            // Bold runway chevrons (only away from the E-W blast trench so they never collide!)
            const inChev = chevMod >= 20 && chevMod <= 54 && absC <= 23;
            if (inChev) {
              const d1 = Math.abs((chevMod - 22) - (23 - absC) * 0.92);
              const d2 = Math.abs((chevMod - 33) - (21 - absC) * 0.92);
              if (d1 < 2.2) { putLand(px, R, d1 < 1.1 ? L6 : A1); continue; }
              if (d2 < 1.4 && absC <= 21) { putLand(px, R, R2); continue; }
            }

            if (absC <= 1.0 && dashOn) { putLand(px, R, L6); continue; }

            const sx = ((lx - rwyW) % 32 + 32) % 32;
            const sy = ((wy % 32) + 32) % 32;
            if (sx === 0 || sy === 0) putLand(px, R, T0);
            else {
              const slabH = hash(Math.floor((lx - rwyW) / 32), Math.floor(wy / 32), 862);
              const tireLane = Math.abs(absC - 13) <= 2.5 && ((wy % 16) < 12) && hash(lx >> 1, wy >> 2, 863) < 0.35;
              putLand(px, R, tireLane ? T0 : slabH > 0.72 ? T2 : T1);
            }
          }
        }

        if (isEnter) {
          for (let wy = 10; wy < 24; wy++) {
            const R = padRows * T + wy;
            if (R < 0 || R >= H) continue;
            const distS = 24 - wy;
            for (let lx = wallOuterW + 2; lx <= wallOuterE + 8; lx++) {
              const px = lx - ORIGIN_X;
              if (px < 0 || px >= W) continue;
              const p = R * W + px;
              if (isWaterPx(r[p])) continue;
              if (isLandFloor(r[p]) || vegCodes.has(r[p]) || (r[p] >= L0 && r[p] <= L6)) r[p] = distS <= 9 ? SD0 : SD1;
            }
          }
        }

        // STAGGERED ASYMMETRIC Octagonal Limestone Watchtowers (ZERO mirrored left/right pairs!)
        const towerCols = { K, L0, L1, L2, L3, L4, L5, L6, A1, SD0, SD1, T0 };
        const towerPreds = { isSafeGround: isLandFloor, isWater: isWaterPx };
        const westTowers = chunk.id === 'bastion_enter' ? [36] : chunk.id === 'bastion_approach' ? [136, 488] : chunk.id === 'boss_arena' ? [112, 384] : [];
        const eastTowers = chunk.id === 'bastion_enter' ? [36] : chunk.id === 'bastion_approach' ? [352, 704] : chunk.id === 'boss_arena' ? [356] : [];
        for (const ty of westTowers) paintBastionTower(r, W, H, wallOuterW + 10 - ORIGIN_X, padRows * T + ty, 11, towerCols, towerPreds);
        for (const ty of eastTowers) paintBastionTower(r, W, H, wallOuterE - 10 - ORIGIN_X, padRows * T + ty, 11, towerCols, towerPreds);
      }

      return { chunk: chunk.id };
    },

    landmarks: {
      pack: 'assets/sprites/core_s4-landmarks',
      spritePrefix: 'v8p_lm_cs4_',
      window: 220,
      start: 36,
      clear: [16, 20],
      rules: {
        ruined_columns: { on: [SAND, BASALT, REG] },
        caravan_camp: { on: [SAND, BASALT, GRASS] },
        oasis_well: { on: [SAND, GRASS, BASALT] },
        watchtower: { on: [SAND, BASALT, REG] },
        dune_wreck: { on: [SAND, BASALT, REG] },
        supply_dump: { on: [SAND, BASALT] },
        oasis_palms: { on: [SAND, GRASS] },
        caravan_arch: { on: [SAND, BASALT, REG] },
        cliff_shrine: { on: [SAND, BASALT, REG] },
        drill_rig: { on: [SAND, BASALT, REG] },
        aqueduct_span: { on: [SAND, BASALT, REG] },
        sandstone_cistern: { on: [SAND, GRASS, BASALT] },
      },
      xScore: (cx, type, w0) => {
        if (Math.abs(cx - 68) < 22 || Math.abs(cx - 202) < 22) return 9999;
        if (type === 'oasis_palms' || type === 'oasis_well' || type === 'sandstone_cistern') {
          const target = Math.floor(w0 / 220) % 2 ? 162 : 108;
          return 0.2 * Math.abs(cx - target);
        }
        const target = Math.floor(w0 / 180) % 2 ? 156 : 114;
        return 0.15 * Math.abs(cx - target);
      },
    },

    core: {
      chunks: [
        {
          id: 'canyon_dry',
          rows: 48, // 768 px loopable dry canyon floor + asymmetric mesas + dark basalt wadi + E-W ridge
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: makeDrySampler(),
          checkPoints: dryCheckPoints(48, false),
          landmarks: {
            window: 180,
            start: 24,
            clear: [12, 16],
            spawns: convoyExclusions(48, [
              ...DRY_BUTTES.flatMap((b) => [
                { id: 'butte', x: b.cx, y: b.wy },
                { id: 'butte_e', x: b.cx + 22, y: b.wy - 14 },
                { id: 'butte_w', x: b.cx - 20, y: b.wy + 10 },
                { id: 'butte_s', x: b.cx, y: b.wy - 28 },
              ]),
              // Keep landmarks clear of the E-W basalt wadi & E-W escarpment ridge
              ...Array.from({ length: 7 }, (_, k) => ({ id: 'wadi', x: 38 + k * 32, y: 212 })),
              ...Array.from({ length: 7 }, (_, k) => ({ id: 'ridge', x: 38 + k * 32, y: 565 })),
            ]),
            rules: {
              caravan_arch: { on: [SAND, BASALT, REG] },
              drill_rig: { on: [SAND, BASALT, REG] },
              aqueduct_span: { on: [SAND, BASALT, REG] },
              caravan_camp: { on: [SAND, BASALT] },
            },
          },
        },
        {
          id: 'oasis_enter',
          rows: 8,
          loop: false,
          worldOriginY: 0,
          smoothR: 0,
          sample: makeOasisEnterSampler(),
          southSeam: () => K_SAND,
          northSeam: (x) => (x >= 122 && x <= 148 ? K_WATER : K_SAND),
          landmarks: null,
        },
        {
          id: 'oasis_loop',
          rows: 48,
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: makeOasisLoopSampler(48),
          checkPoints: oasisCheckPoints(48),
          lockPixel: (x) => x <= S4_OASIS_MIN_X || x >= S4_OASIS_MAX_X || (x >= 130 && x <= 140),
          landmarks: {
            window: 190,
            start: 32,
            clear: [6, 12],
            spawns: convoyExclusions(48, [
              ...Array.from({ length: 7 }, (_, k) => ({ id: 'owadi', x: 38 + k * 32, y: 196 })),
              ...Array.from({ length: 7 }, (_, k) => ({ id: 'oridge', x: 38 + k * 32, y: 565 })),
            ]),
            rules: {
              oasis_palms: { on: [SAND, GRASS, BASALT] },
              oasis_well: { on: [SAND, GRASS, BASALT] },
              sandstone_cistern: { on: [SAND, GRASS, BASALT] },
              cliff_shrine: { on: [SAND, BASALT, REG] },
            },
            xScore: (cx, type, w0) => {
              if (Math.abs(cx - 68) < 18 || Math.abs(cx - 202) < 18) return 9999;
              if (type === 'oasis_palms' || type === 'oasis_well' || type === 'sandstone_cistern') {
                const target = Math.floor(w0 / 190) % 2 ? 168 : 104;
                return 0.2 * Math.abs(cx - target);
              }
              const target = Math.floor(w0 / 190) % 2 ? 166 : 106;
              return 0.2 * Math.abs(cx - target);
            },
          },
        },
        {
          id: 'bastion_enter',
          rows: 8,
          loop: false,
          worldOriginY: 0,
          smoothR: 0,
          sample: makeBastionEnterSampler(),
          southSeam: (x) => (x >= 122 && x <= 148 ? K_WATER : K_SAND),
          northSeam: (x) => (x >= 80 && x <= 190 ? K_CONCRETE : K_SAND),
          landmarks: null,
        },
        {
          id: 'bastion_approach',
          rows: 48,
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: makeBastionSampler(),
          checkPoints: dryCheckPoints(48, true),
          landmarks: {
            window: 180,
            start: 28,
            clear: [4, 14],
            spawns: [
              ...Array.from({ length: 24 }, (_, k) => [
                { id: 'convoy_w', x: 63, y: 16 + k * 32 },
                { id: 'convoy_e', x: 204, y: 16 + k * 32 },
              ]).flat(),
              { id: 'tr1', x: 40, y: 232 }, { id: 'tr2', x: 228, y: 232 },
              { id: 'tr3', x: 40, y: 608 }, { id: 'tr4', x: 228, y: 608 },
            ],
            rules: {
              watchtower: { on: [SAND, BASALT, REG] },
              supply_dump: { on: [SAND, BASALT, REG] },
              dune_wreck: { on: [SAND, BASALT, REG] },
              ruined_columns: { on: [SAND, BASALT, REG] },
            },
            xScore: (cx, _type, w0) => {
              if (cx < 18 || cx > 252 || (cx > 56 && cx < 216)) return 9999;
              const target = w0 < 380 ? 234 : 32;
              return 0.1 * Math.abs(cx - target);
            },
          },
        },
        {
          id: 'boss_threshold',
          rows: 4,
          loop: false,
          worldOriginY: 0,
          smoothR: 0,
          sample: makeBastionSampler(),
          southSeam: (x) => (x >= 80 && x <= 190 ? K_CONCRETE : K_SAND),
          northSeam: (x) => (x >= 80 && x <= 190 ? K_CONCRETE : K_SAND),
          landmarks: null,
        },
        {
          id: 'boss_arena',
          rows: 32,
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: makeBastionSampler(),
          checkPoints: dryCheckPoints(32, true),
          landmarks: null,
        },
      ],
      segments: [
        { filler: 'canyon_dry', fillerMode: 'world' },
        { filler: 'oasis_loop', fillerMode: 'world', body: 'oasis_enter', bodyMode: 'replace' },
        { filler: 'oasis_loop', fillerMode: 'world' },
        { filler: 'oasis_loop', fillerMode: 'world' },
        { filler: 'oasis_loop', fillerMode: 'world' },
        { filler: 'bastion_approach', fillerMode: 'world', body: 'bastion_enter', bodyMode: 'replace' },
        { filler: 'bastion_approach', fillerMode: 'world' },
        { filler: 'boss_arena', fillerMode: 'world', body: 'boss_threshold', bodyMode: 'replace', suppressBridges: true },
      ],
    },
    meta: {
      generator: 'tools/tilegen/stage/core@1',
      sources: (weave) => [
        'src/render/terrain/sector4Dune.ts (sec_4_scorched_dune analytic field)',
        'assets/tiles/core_s4/kit.json + q2_materials.png (q2 PixelLab stratified red-rock cliffs, volcanic basalt, canyon rubble, calm dunes)',
        'tools/tilegen/stage/configs/core_s4.mjs (asymmetric canyon mesas, dark basalt wadis, E-W cross features, dark green-teal oasis)',
        `tools/tilegen/stage/sea.mjs (dark green-teal oasis weave ${weave}, coast pass)`,
      ],
    },
  };
}
