// Core Sector 4 ("Scorched Dune Bastion", sec_4_scorched_dune) stage tile config (plan §5.3, task t4).
// Art direction (report D): "sunlit ochre/terracotta stepped mesas with cast shadows, a turquoise oasis,
// bleached limestone bastions" — a canyon stage visually distinct from Classic S1 (flat golden airbase)
// and Classic S6 (golden crescent dunes + brown sandstone maze):
//   - Bright mass: pale scorched salt-sand canyon floor + heat-cracked alkali pans (re-locked S1/S6 organic kits)
//   - Dark mass:   tall multi-tiered terracotta red-rock mesas with horizontal strata, rubble skirts & long 14 px SE shadows
//   - Cool accent: vivid turquoise woven oasis river (Segs 1..4) flanked by emerald date palms & wet canyon banks
//   - Fortress:    bleached travertine-limestone bastion walls, octagonal gun towers & dark basalt-tarmac runway with bold chevrons (Segs 5..7)
//
// Chunks (all sharing one v3 tileset, <= 48 colours):
//   - `canyon_dry`       (48 rows = 768 px, loop: true):  Seg 0 dry canyon corridor, mesas, salt pans, canyon buttes, convoy roads.
//   - `oasis_enter`      (8 rows  = 128 px, loop: false): Seg 1 entry transition: dry canyon -> sculpted turquoise springhead grotto.
//   - `oasis_loop`       (48 rows = 768 px, loop: true):  Segs 1..4 central turquoise oasis river, palm groves, reed banks, convoy roads.
//   - `bastion_enter`    (8 rows  = 128 px, loop: false): Seg 5 entry transition: oasis river enters limestone aqueduct culvert under bastion gatehouse.
//   - `bastion_approach` (48 rows = 768 px, loop: true):  Segs 5..6 bleached limestone bastion walls, octagonal gun towers, basalt runway w/ chevrons.
//   - `boss_threshold`   (4 rows  = 64 px,  loop: false): Seg 7 boss runway threshold bar & fortress gate sill.
//   - `boss_arena`       (32 rows = 512 px, loop: true):  Seg 7 fortified boss runway deck designed for high separation under Twin-Hull Leviathan.
//
// Build: `node tools/tilegen/stage/build.mjs core_s4 [--preview <dir>] [--check]`.

import {
  S4_CONVOY_ROAD_CENTERS,
  S4_CONVOY_ROAD_HALF_W,
  S4_OASIS_MAX_X,
  S4_OASIS_MIN_X,
  S4_OASIS_TRANSITION_PX,
  Sector4DuneField,
  oasisCenterX,
  oasisHalfWidth,
} from '../../../../src/render/terrain/sector4Dune.ts';
import { ORIGIN_X } from '../../../../src/render/terrain/stageTiles/geometry.ts';
import { concreteSlab, quadUpper, seaQuay } from '../coded.mjs';
import { loadKit } from '../kit.mjs';
import { hash, valueNoise } from '../lattice.mjs';
import { CODE, distanceField, rolesFromRamp } from '../sea.mjs';

export const mode = 'core';
export const stage = 'core_s4';
export const sectorId = 'sec_4_scorched_dune';
export const palette = { file: 'assets/palettes/core_s4.json', order: ['sea', 'canyon', 'bastion'] };

/** Lattice materials (ids = index). */
export const materials = ['WATER', 'SAND', 'HARDPAN', 'REG', 'GRASS', 'MESA', 'BASTION'];
const [WATER, SAND, HARDPAN, REG, GRASS, MESA, BASTION] = materials.map((_, i) => i);

const K_WATER = 0;
const K_SAND = 2;
const K_CONCRETE = 4;
const T = 16;

// ── Geometry helpers ───────────────────────────────────────────────────────────────────────────────────────────────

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

/** Smooth 64 px periodic value noise (keeps tile dedupe compact under 2 MB RAM). */
function pNoise64(x, y, cell, salt) {
  const xm = ((x % 64) + 64) % 64;
  const ym = ((y % 64) + 64) % 64;
  const g = 64 / cell;
  const fx = xm / cell;
  const fy = ym / cell;
  const x0 = Math.floor(fx) % g;
  const y0 = Math.floor(fy) % g;
  const x1 = (x0 + 1) % g;
  const y1 = (y0 + 1) % g;
  const u = fx - Math.floor(fx);
  const v = fy - Math.floor(fy);
  const su = u * u * (3 - 2 * u);
  const sv = v * v * (3 - 2 * v);
  const a = hash(x0, y0, salt);
  const b = hash(x1, y0, salt);
  const c = hash(x0, y1, salt);
  const d = hash(x1, y1, salt);
  return (a + (b - a) * su) * (1 - sv) + (c + (d - c) * su) * sv;
}

/** Box-blur signed distance smoothing on a binary mask (removes 16 px Wang staircase edges). */
function smoothBinaryMask(m, W, H, R0) {
  const N = W * H;
  const dOut = distanceField(m, W, H);
  const inv = new Uint8Array(N);
  for (let p = 0; p < N; p++) inv[p] = m[p] ^ 1;
  const dIn = distanceField(inv, W, H);
  const sd = new Float32Array(N);
  for (let p = 0; p < N; p++) sd[p] = m[p] ? Math.min(dIn[p], 6) : -Math.min(dOut[p], 6);
  const tmp = new Float32Array(N);
  const bl = new Float32Array(N);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let a = 0, c = 0;
      for (let k = -R0; k <= R0; k++) {
        const xx = x + k;
        if (xx >= 0 && xx < W) { a += sd[y * W + xx]; c++; }
      }
      tmp[y * W + x] = a / c;
    }
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let a = 0, c = 0;
      for (let k = -R0; k <= R0; k++) {
        const yy = y + k;
        if (yy >= 0 && yy < H) { a += tmp[yy * W + x]; c++; }
      }
      bl[y * W + x] = a / c;
    }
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
  return 13.0 + 1.4 * Math.sin(th * 3 + 0.4);
}

/** Consistent outer canyon mesa base edges (small wobble at chunk joins so seams never show steps). */
function westMesaEdge(wy, period = 768, isSeam = false) {
  if (isSeam) return 26;
  const th = (wy / period) * Math.PI * 2;
  // Base wall ~26 px with gentle canyon curves + periodic sculpted promontories up to ~38 px
  const wave = 26 + 2.5 * Math.sin(th * 2) + 2.0 * Math.cos(th * 3 + 0.5);
  const promA = Math.exp(-(((((wy % 384) + 384) % 384) - 128) ** 2) / (44 * 44)) * 12;
  const promB = Math.exp(-(((((wy % 384) + 384) % 384) - 296) ** 2) / (36 * 36)) * 8;
  return wave + promA + promB;
}

function eastMesaEdge(wy, period = 768, isSeam = false) {
  if (isSeam) return 244;
  const th = (wy / period) * Math.PI * 2;
  const wave = 244 - 2.5 * Math.cos(th * 2 + 0.6) - 2.0 * Math.sin(th * 3);
  const promA = Math.exp(-(((((wy % 384) + 384) % 384) - 210) ** 2) / (46 * 46)) * 12;
  const promB = Math.exp(-(((((wy % 384) + 384) % 384) - 68) ** 2) / (34 * 34)) * 8;
  return wave - promA - promB;
}

/** Canyon floor mid-corridor asymmetric terracotta rock buttes in Seg 0 (`canyon_dry`), clear of convoy roads & spawns. */
const DRY_BUTTES = [
  { cx: 126, wy: 152, lobes: [[0, 0, 18, 26], [-11, -12, 12, 16], [12, 14, 13, 14]] },
  { cx: 150, wy: 412, lobes: [[0, 0, 17, 24], [11, -14, 12, 14], [-10, 10, 11, 15]] },
  { cx: 122, wy: 640, lobes: [[0, 0, 16, 22], [-10, 12, 12, 14], [10, -10, 11, 13]] },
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

// ── Coded Wang tiles (exact geometry & water transitions) ──────────────────────────────────────────────────────────

function wangWaterSand(sandTile, mask) {
  const t = new Uint8Array(256).fill(CODE.DEEP);
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      if (quadUpper(mask, x, y, 5.5)) t[y * T + x] = sandTile[y * T + x];
    }
  }
  return t;
}

function wangSandBastion(paving, sandTile, mask, shDeep, shMid) {
  const t = sandTile.slice();
  const slab = concreteSlab(paving, 0, false, false);
  const up = (x, y) => quadUpper(mask, x, y, 2.0);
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
        t[p] = up(x - 1, y - 1) ? shDeep : shMid;
      }
    }
  }
  return t;
}

function wangWaterBastion(paving, mask) {
  return seaQuay(paving, mask, CODE);
}

// ── Explicit palette re-lock tables for classic_s1 & classic_s6 organic kits ───────────────────────────────────────

function loadRelockedKits(root, P) {
  const { K } = P;
  const C = P.ramps.canyon; // [0..5] SD0,SD1,S0,S1,S2,S3 | [6..10] R0..R4 | [11..14] V0..V3
  const B = P.ramps.bastion; // [0..5] L0..L5 | [6..9] T0..T3 | [10..12] C0..C2 | [13..14] A0..A1
  const [SD0, SD1, S0, S1, S2, S3, R0, R1, R2, R3, R4, V0, V1, V2, V3] = C;
  const [L0, L1, L2, L3, L4, L5, T0, T1, T2, T3, C0, C1, C2, A0, A1] = B;

  // Classic S1 palette colours -> Core S4 terracotta + bleached salt-sand roles
  const s1Map = [
    ['#0b0d1a', K],
    // desert (sand -> pale bleached salt-sand; dirt -> compacted clay; cracked -> alkali salt-pan)
    ['#22161b', SD0], ['#5a3b2c', SD1],
    ['#bf8e52', S1], ['#d6a764', S2], ['#e8c282', S3],
    ['#6e4a2e', C0], ['#93653c', C1], ['#ad7e4c', C2],
    ['#4a3428', S0], ['#9c8466', S2], ['#b49c7a', S3],
    // rock -> terracotta red-rock; scrub -> oasis palm greens
    ['#1e1216', R0], ['#562a20', R1], ['#8c4a2e', R2], ['#a3603a', R3], ['#c4804e', R4],
    ['#1c2614', V0], ['#34461c', V1], ['#53682a', V2], ['#7a8c3a', V3], ['#b49a4a', S1],
    // hardstand -> bleached limestone & dark basalt tarmac
    ['#24232a', T0], ['#45434a', T1], ['#5a5760', T2], ['#7d7870', T3],
    ['#847c6e', L2], ['#a39a88', L3], ['#c4bca6', L4], ['#ebe6d6', L5],
    ['#e0a82a', A1], ['#a83a2a', A0],
  ];

  // Classic S6 palette colours -> Core S4 bleached salt-sand, alkali hardpan, terracotta reg, emerald oasis & turquoise water
  const s6Map = [
    ['#0b0d1a', K],
    // sand -> pale scorched salt-sand; hardpan -> bright bleached alkali salt-pan
    ['#6e3f26', SD1], ['#8c5232', S0], ['#b67b48', S1], ['#c99459', S1],
    ['#d8a866', S2], ['#dbb26c', S2], ['#e0be7c', S3], ['#e2c68a', S3],
    ['#9e8466', S0], ['#c2aa86', S2], ['#d2be9a', S3], ['#d9cbb0', L5],
    // ground: reg -> terracotta rubble; wadi -> warm red-clay; scrub -> palm green
    ['#3d2b25', R0], ['#5d4334', R1], ['#82634a', R2], ['#a6825c', R3],
    ['#5a3822', C0], ['#7b5233', C1], ['#9b6c42', C2], ['#b98b57', S1],
    ['#4e5227', V1], ['#7c7d3a', V2],
    // oasis: grass -> emerald date-palm reed bank; pool -> CODE.DEEP (repainted by animated woven sea!)
    ['#123522', V0], ['#1b5a2e', V1], ['#2b7c35', V2], ['#4d9d3d', V2], ['#86c255', V3],
    ['#4a3a24', SD1],
    ['#07324a', CODE.DEEP], ['#0b5468', CODE.DEEP], ['#11767f', CODE.DEEP], ['#2a9c97', CODE.DEEP], ['#a6dccb', CODE.DEEP],
    // walls & well (unused organic kit tiles, mapped safely so loadKit accepts every tile)
    ['#24181c', L0], ['#3e2a28', L1], ['#5a3d33', L1], ['#7b5843', L2], ['#9f7d5f', L2],
    ['#bfa07c', L3], ['#d6c09a', L4], ['#e2d2b0', L4], ['#e5d6b8', L5], ['#c48e5a', S1],
    ['#3b3f4f', T1], ['#6b7384', T3], ['#a04a32', A0],
    ['#08263a', CODE.DEEP],
    // classic_s6 kit.json also carries legacy k6 structure greys
    ['#101219', T0], ['#1b1e29', T0], ['#282c3a', T1], ['#393f51', T2], ['#50586c', T3],
    ['#737a88', L2], ['#9298a5', L3], ['#b6bac2', L4], ['#dcdcd8', L5],
    ['#8c6844', C1], ['#b08a5a', C2], ['#d2b07a', S2], ['#5a3424', R1], ['#8a5434', R2],
  ];

  const kitS4 = loadKit(root, {
    index: 'assets/tiles/core_s4/kit.json',
  }, P);

  const kitS1 = loadKit(root, {
    index: 'assets/tiles/classic_s1/kit.json',
    lock: s1Map.map(([h]) => h),
    lockCode: (i) => s1Map[i][1],
    nearest: true,
  }, P);

  const kitS6 = loadKit(root, {
    index: 'assets/tiles/classic_s6/kit.json',
    lock: s6Map.map(([h]) => h),
    lockCode: (i) => s6Map[i][1],
    nearest: true,
  }, P);

  return { kitS4, kitS1, kitS6 };
}

// ── Chunk samplers & checkpoints (honouring Sector4DuneField contracts 100%) ───────────────────────────────────────

/** Live analytic field seeded for each phase so build-time verification matches runtime 100%. */
function makeDrySampler() {
  return () => K_SAND;
}

function makeOasisEnterSampler() {
  const field = new Sector4DuneField(sectorId);
  field.observeTimeline(sectorId, 0, -500);
  field.observeTimeline(sectorId, 1, -360); // sets oasisStartWorldY = 0!
  return (x, worldY) => {
    const surf = field.sampleSurfaceAtWorld(x, worldY);
    return surf === 'water' ? K_WATER : K_SAND;
  };
}

function makeOasisLoopSampler(rows) {
  const period = rows * T;
  return (x, worldY) => {
    if (x >= S4_OASIS_MIN_X && x <= S4_OASIS_MAX_X) {
      const cx = loopOasisCenterX(worldY, period);
      const hw = loopOasisHalfW(worldY, period);
      if (x >= Math.max(S4_OASIS_MIN_X + 2, cx - hw) && x <= Math.min(S4_OASIS_MAX_X - 2, cx + hw)) {
        return K_WATER;
      }
    }
    return K_SAND;
  };
}

function makeBastionEnterSampler() {
  const field = new Sector4DuneField(sectorId);
  field.observeTimeline(sectorId, 0, -900);
  field.observeTimeline(sectorId, 1, -720); // oasis active well before worldY = 0
  field.observeTimeline(sectorId, 5, -360); // sets bastionStartWorldY = 0!
  return (x, worldY) => {
    const surf = field.sampleSurfaceAtWorld(x, worldY);
    if (surf === 'water') return K_WATER;
    if (surf === 'concrete') return K_CONCRETE;
    return K_SAND;
  };
}

function makeBastionSampler() {
  return (x) => (x >= 80 && x <= 190 ? K_CONCRETE : K_SAND);
}

/** Exclusions along convoy roads (x=68, 202) and central oasis/bastion so landmarks sit cleanly in open pockets. */
function convoyExclusions(rows) {
  const pts = [];
  for (let y = 16; y < rows * T; y += 36) {
    pts.push({ id: 'convoy_w', x: 68, y }, { id: 'convoy_e', x: 202, y });
  }
  return pts;
}

function oasisCheckPoints(rows) {
  const pts = [];
  for (let y = 8; y < rows * T; y += 16) {
    // Guaranteed dry enemy spawn flanks [28..98] and [172..242]
    for (const x of [30, 56, 68, 86, 98, 172, 184, 202, 214, 240]) {
      pts.push({ x, y, kind: K_SAND, water: false });
    }
    // Guaranteed wet river spine [131..139]
    for (const x of [131, 135, 139]) {
      pts.push({ x, y, kind: K_WATER, water: true });
    }
  }
  return pts;
}

function dryCheckPoints(rows, hasConcrete = false) {
  const pts = [];
  for (let y = 8; y < rows * T; y += 16) {
    for (let x = 16; x <= 254; x += 22) {
      const k = hasConcrete && x >= 80 && x <= 190 ? K_CONCRETE : K_SAND;
      pts.push({ x, y, kind: k, water: false });
    }
  }
  return pts;
}

// ── Sculpted landPass painters ─────────────────────────────────────────────────────────────────────────────────────

/** Paint crisp multi-frond date-palm crown rosettes along the oasis banks with 45-deg lower-right hard cast shadow. */
function paintPalmCluster(r, W, H, cx, cR, trees, { V0, V1, V2, V3, C0, C1, SD0, SD1, isLand }) {
  // Helper: evaluate if (dx, dR) lies on a 7-frond date-palm star rosette of radius `rad`
  const palmFrond = (dx, dR, rad, phase) => {
    const d = Math.hypot(dx, dR);
    if (d > rad) return null;
    if (d <= 1.7) return 'crown';
    const ang = Math.atan2(dR, dx);
    // 7 distinct arched fronds with sharp gaps between blades!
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

  // 1. Hard 45-deg lower-right cast shadow (+5 px east, -5 px south since R grows north)
  for (const [ox, oy, rad, phase] of trees) {
    const cr = Math.ceil(rad) + 6;
    for (let dR = -cr; dR <= cr; dR++) {
      for (let dx = -cr; dx <= cr; dx++) {
        if (!palmFrond(dx - 5, dR + 5, rad * 0.94, phase)) continue;
        const px = Math.round(cx + ox + dx);
        const R = Math.round(cR + oy + dR);
        if (px < 0 || px >= W || R < 0 || R >= H) continue;
        const p = R * W + px;
        if (!isLand(r[p])) continue;
        r[p] = SD0;
      }
    }
  }
  // 2. Crisp star-rosette date-palm fronds (top-left lit, warm trunk crown center)
  for (const [ox, oy, rad, phase] of trees) {
    const cr = Math.ceil(rad) + 1;
    for (let dR = -cr; dR <= cr; dR++) {
      for (let dx = -cr; dx <= cr; dx++) {
        const hit = palmFrond(dx, dR, rad, phase);
        if (!hit) continue;
        const px = Math.round(cx + ox + dx);
        const R = Math.round(cR + oy + dR);
        if (px < 0 || px >= W || R < 0 || R >= H) continue;
        const p = R * W + px;
        if (!isLand(r[p]) && r[p] !== V0 && r[p] !== V1 && r[p] !== V2 && r[p] !== V3 && r[p] !== C0 && r[p] !== C1) continue;
        if (hit === 'crown') {
          r[p] = dx - dR < 0 ? C1 : C0;
        } else if (hit.d > rad * 0.78 && hit.lit < -0.1) {
          r[p] = V0;
        } else if (hit.lit > 0.22 && hit.d < rad * 0.72) {
          r[p] = V3;
        } else if (hit.lit > -0.12) {
          r[p] = V2;
        } else if (hit.lit > -0.52) {
          r[p] = V1;
        } else {
          r[p] = V0;
        }
      }
    }
  }
}

/** Paint bleached travertine-limestone octagonal bastion watch-tower with crenellations & 12 px SE cast shadow. */
function paintBastionTower(r, W, H, cx, cR, rad, cols, { isSafeGround, isWater }) {
  const { K, L0, L1, L2, L3, L4, L5, A0, SD0, SD1, T0 } = cols;
  const octDist = (dx, dR) => Math.max(Math.abs(dx), Math.abs(dR), (Math.abs(dx) + Math.abs(dR)) * 0.7071);

  // 1. Long 12 px hard 45-deg lower-right cast shadow
  for (let dR = -rad - 12; dR <= rad + 2; dR++) {
    for (let dx = -rad - 2; dx <= rad + 12; dx++) {
      const px = cx + dx;
      const R = cR + dR;
      if (px < 0 || px >= W || R < 0 || R >= H) continue;
      const p = R * W + px;
      if (isWater(r[p]) || octDist(dx, dR) <= rad) continue;
      let hit = 0;
      for (let k = 1; k <= 12; k++) {
        if (octDist(dx - k, dR + k) <= rad) { hit = k; break; }
      }
      if (hit) {
        r[p] = isSafeGround(r[p]) ? (hit <= 8 ? SD0 : SD1) : T0;
      }
    }
  }

  // 2. Octagonal limestone bastion body (lit NW, shaded SE wall face, recessed crenellated rooftop)
  for (let dR = -rad; dR <= rad; dR++) {
    for (let dx = -rad; dx <= rad; dx++) {
      const px = cx + dx;
      const R = cR + dR;
      if (px < 0 || px >= W || R < 0 || R >= H) continue;
      const p = R * W + px;
      if (isWater(r[p])) continue;
      const od = octDist(dx, dR);
      if (od > rad) continue;
      const edge = rad - od;
      const lit = -dx + dR; // > 0 is NW (lit), < 0 is SE (shadowed)
      if (edge < 1.1) {
        r[p] = lit >= -1 ? L5 : K;
      } else if (edge < 2.6) {
        if (lit >= 0) r[p] = L4;
        else r[p] = dR < -rad + 4 ? L0 : L1;
      } else if (edge < 4.4) {
        // Crenellated merlon parapet ring
        const merlon = (((Math.floor(dx + rad) + Math.floor(dR + rad)) >> 1) & 1) === 0;
        r[p] = merlon ? (lit >= -2 ? L5 : L2) : L1;
      } else if (od <= 3.2) {
        // Recessed signal cupola / stone boss (decorative, zero gun barrels)
        r[p] = od <= 1.6 ? A0 : lit > 0 ? L4 : L1;
      } else {
        // Inner travertine flagstone deck with subtle inner parapet shadow on NW inner edge
        const inShadow = octDist(dx + 2, dR - 2) > rad - 4.4;
        r[p] = inShadow ? L1 : ((dx & 3) === 0 || (dR & 3) === 0) ? L2 : L3;
      }
    }
  }
}

export function define({ P, root }) {
  const { K } = P;
  const S = P.ramps.sea;
  const C = P.ramps.canyon;
  const B = P.ramps.bastion;

  const [SD0, SD1, S0, S1, S2, S3, R0, R1, R2, R3, R4, V0, V1, V2, V3] = C;
  const [L0, L1, L2, L3, L4, L5, T0, T1, T2, T3, C0, C1, C2, A0, A1] = B;

  const { kitS4, kitS1, kitS6 } = loadRelockedKits(root, P);

  const sandCodes = new Set([SD0, SD1, S0, S1, S2, S3]);
  const pureSand = new Set([S1, S2, S3]);
  const rockCodes = new Set([R0, R1, R2, R3, R4]);
  const vegCodes = new Set([V0, V1, V2, V3]);
  const roadCodes = new Set([C0, C1, C2]);
  const groundCodes = new Set([S0, S1, S2, S3, C0, C1, C2, V0, V1, V2, V3]);
  const isSand = (c) => c === K || sandCodes.has(c) || vegCodes.has(c);

  const paving = {
    slab: L3,
    joint: L2,
    asphalt: T1,
    patch: T2,
    paint: L5,
    shoulder: L1,
    kerbLit: L5,
    kerbDark: L1,
    lip: L4,
    face: L1,
    recess: L0,
    wall: K,
  };

  // Bespoke cleaned Core S4 PixelLab organic kit (salt_alkali, salt_rubble, salt_oasis, rock_caprock)
  // paired with re-locked S1/S6 organic transition helpers where needed
  const sandBases = kitS4.bases('sand').map((id) => [`s4_${id}`, kitS4.tile(id)]);
  const hardpanBases = kitS4.bases('alkali').map((id) => [`s4_${id}`, kitS4.tile(id)]);
  const regBases = kitS4.bases('rubble').map((id) => [`s4_${id}`, kitS4.tile(id)]);
  const grassBases = kitS4.bases('oasis').map((id) => [`s4_${id}`, kitS4.tile(id)]);
  const mesaBases = [...kitS4.bases('rock'), ...kitS4.bases('caprock')].map((id) => [`s4_${id}`, kitS4.tile(id)]);

  return {
    kit: null, // we load BOTH classic_s1 and classic_s6 via explicit semantic lock maps above
    water: {
      material: WATER,
      roles: rolesFromRamp(S),
      weave: 'A',
      beach: { isSand, fill: S2, wet: [SD1, S0] },
      hardEdgeTiles: /^(water_bastion|bastion_)/,
      // Narrow lush turquoise oasis river: tight shelf + delicate foam so vivid turquoise weave dominates!
      coast: { shelfMin: 4, shelfSpan: 2, foamR: 1.4, darkT: 0.99, reefT: 0.99 },
      lapLevel: [0, 1, 2, 1],
      glint: ['D4', 'D5', 'F1'],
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

      // Outer stepped terracotta canyon mesas (strictly clear of convoy road x=68 / x=202)
      if (x < wEdge || x > eEdge) return MESA;

      // Central canyon rock buttes in Seg 0 (`canyon_dry`)
      if (chunk.id === 'canyon_dry' && inDryButte(x, wy, period)) return MESA;

      // Lush emerald oasis banks hugging the turquoise river in oasis chunks
      if ((chunk.id === 'oasis_loop' || chunk.id === 'oasis_enter' || chunk.id === 'bastion_enter') && wd === 1) {
        if (chunk.id === 'bastion_enter' && wy >= 16) return SAND;
        return GRASS;
      }

      // Keep narrow join margins & convoy corridors calm SAND so chunk stitches stay invisible
      if (isSeam && (wy < 16 || wy > chunk.rows * T - 16)) return SAND;
      if (Math.abs(x - 68) < 16 || Math.abs(x - 202) < 16) return SAND;
      if ((chunk.id === 'bastion_approach' || chunk.id === 'boss_arena') && x >= 72 && x <= 198) return SAND;

      // Eroded terracotta talus rubble aprons hugging the foot of mesas & dry canyon edges
      if (x < wEdge + 18 || x > eEdge - 18) {
        if (valueNoise(i, j, 3, 411) > 0.44) return REG;
      }

      // Heat-cracked pale alkali salt-pan flats across open canyon floor (PixelLab `sand_alkali` Wang set!)
      if (wd >= 2 && valueNoise(i + 20, j, 4, 412) > 0.50) return HARDPAN;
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
      if ((a === HARDPAN || a === REG) && b !== SAND) return SAND;
      return undefined;
    },
    bases: () => ({
      [WATER]: [['water', new Uint8Array(256).fill(CODE.DEEP)]],
      [SAND]: sandBases,
      [HARDPAN]: hardpanBases,
      [REG]: regBases,
      [GRASS]: grassBases,
      [MESA]: mesaBases,
      [BASTION]: [0, 1, 2].flatMap((v) =>
        [0, 1, 2, 3].map((k) => [`bastion_v${v}_${k}`, concreteSlab(paving, v, (k & 2) !== 0, (k & 1) !== 0)]),
      ),
    }),
    transitions: [
      { lo: WATER, up: GRASS, name: 'water_grass', make: (m) => kitS6.wang('pool_grass', m) },
      { lo: WATER, up: SAND, name: 'water_sand', make: (m) => wangWaterSand(sandBases[0][1], m) },
      { lo: WATER, up: BASTION, name: 'water_bastion', make: (m) => wangWaterBastion(paving, m) },
      { lo: SAND, up: GRASS, name: 'sand_grass', make: (m) => kitS4.wang('sand_oasis', m) },
      { lo: SAND, up: HARDPAN, name: 'sand_hardpan', make: (m) => kitS4.wang('sand_alkali', m) },
      { lo: SAND, up: REG, name: 'sand_reg', make: (m) => kitS4.wang('sand_rubble', m) },
      { lo: SAND, up: MESA, name: 'sand_mesa', make: (m) => kitS1.wang('sand_rock', m) },
      { lo: SAND, up: BASTION, name: 'sand_bastion', make: (m) => wangSandBastion(paving, sandBases[0][1], m, SD0, SD1) },
    ],
    /** Handle rare 3-way corner tiles where WATER + SAND meet GRASS or BASTION (e.g. oasis_enter / bastion_enter). */
    composeTile({ nw, ne, sw, se }) {
      const c = [nw, ne, sw, se];
      const bits = (pred) => c.reduce((b, m, k) => b | (pred(m) ? 1 << k : 0), 0);
      if (c.every((m) => m === WATER || m === SAND || m === GRASS)) {
        const t = kitS4.wang('sand_oasis', bits((m) => m === GRASS));
        const wm = bits((m) => m !== WATER);
        for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) if (!quadUpper(wm, x, y, 5.5)) t[y * T + x] = CODE.DEEP;
        return t;
      }
      if (c.every((m) => m === WATER || m === SAND || m === BASTION)) {
        const t = wangSandBastion(paving, sandBases[0][1], bits((m) => m === BASTION), SD0, SD1);
        const wm = bits((m) => m !== WATER);
        for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) if (!quadUpper(wm, x, y, 5.5)) t[y * T + x] = CODE.DEEP;
        return t;
      }
      return null;
    },
    pickBase(m, ids, i, j) {
      if (m === BASTION) {
        const stain = hash(i, j, 44) < 0.72 ? 0 : 1 + Math.floor(hash(i, j, 45) * 2);
        return ids[stain * 4 + ((i & 1) === 0 ? 2 : 0) + ((j & 1) === 1 ? 1 : 0)];
      }
      if (m === SAND) return ids[hash(i >> 1, j >> 1, 46) < 0.65 ? 0 : Math.floor(hash(i, j, 47) * ids.length)];
      return ids[Math.floor(hash(i, j, 40 + m) * ids.length)];
    },

    /**
     * Whole-chunk sculpted terrain & architectural passes (strictly preserves every water/solid lock):
     *   1. Heat-cracked pale alkali salt-pan Voronoi crust (eliminates 16 px repeat on bright floor)
     *   2. Twin compacted desert supply convoy roads (x ≈ 68, x ≈ 202) with tire ruts & mileposts
     *   3. Tall multi-tiered terracotta red-rock mesas with horizontal strata, rubble skirts & long 14 px SE shadows
     *   4. Oasis springhead grotto (`oasis_enter`), west-bank river shadow & sculpted date-palm groves (`oasis_loop`)
     *   5. Bleached travertine-limestone bastion walls, octagonal gun towers, aqueduct culvert (`bastion_enter`)
     *      & dark basalt-tarmac fortified runway with bold ivory+amber V-chevrons (`bastion_approach`, `boss_arena`)
     */
    landPass(r, W, H, { chunk, sea, mats, padRows, wyOfR }) {
      const N = W * H;
      const isWaterPx = (c) => sea.isSeaCode(c);
      const isLandFloor = (c) => !isWaterPx(c) && (sandCodes.has(c) || roadCodes.has(c) || c === L5);
      const putLand = (px, R, code) => {
        if (px < 0 || px >= W || R < 0 || R >= H) return;
        const p = R * W + px;
        if (isWaterPx(r[p])) return;
        r[p] = code;
      };
      const tileAllMat = (px, R, matId) => {
        const ti = px >> 4;
        const tj = (R >> 4) - padRows;
        return mats.get(ti, tj) === matId && mats.get(ti + 1, tj) === matId && mats.get(ti, tj + 1) === matId && mats.get(ti + 1, tj + 1) === matId;
      };

      // ── Pass 1: Non-repeating 64 px wind-ripples on plain SAND + broad heat-cracked Voronoi interior on HARDPAN ──
      // Leaves every PixelLab `sand_alkali` transition edge tile 100% untouched while removing 16 px interior repeats!
      {
        const rippleMark = new Uint8Array(64 * 64);
        for (let k = 0; k < 14; k++) {
          const sx = Math.floor(hash(k, 1, 821) * 58);
          const sy = Math.floor(hash(k, 2, 822) * 58);
          const len = 5 + Math.floor(hash(k, 3, 823) * 5);
          for (let t = 0; t < len; t++) {
            const x = (sx + t) & 63;
            const y = (sy + (t >= 3 ? 1 : 0)) & 63;
            rippleMark[y * 64 + x] = 1; // sunlit salt-crest S3
            rippleMark[((y + 63) & 63) * 64 + x] = 2; // subtle lee trough S1
          }
        }
        // Broad 64 px periodic heat-crack salt-pan plates (11 Voronoi cells over 64x64 -> calm flat bleached crust)
        const saltPts = [];
        for (let gy = 0; gy < 3; gy++) {
          for (let gx = 0; gx < 3; gx++) {
            saltPts.push([
              gx * 21.3 + 4 + hash(gx, gy, 841) * 13,
              gy * 21.3 + 4 + hash(gx, gy, 842) * 13,
            ]);
          }
        }
        const saltMark = new Uint8Array(64 * 64);
        for (let y = 0; y < 64; y++) {
          for (let x = 0; x < 64; x++) {
            let d1 = 1e9, d2 = 1e9;
            for (const [sx, sy] of saltPts) {
              let dx = Math.abs(x - sx); if (dx > 32) dx = 64 - dx;
              let dy = Math.abs(y - sy); if (dy > 32) dy = 64 - dy;
              const d = Math.hypot(dx, dy);
              if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
            }
            const seam = d2 - d1;
            saltMark[y * 64 + x] = seam < 1.15 ? 2 : seam < 2.2 ? 1 : 0;
          }
        }
        for (let R = 0; R < H; R++) {
          for (let px = 0; px < W; px++) {
            const p = R * W + px;
            const cur = r[p];
            if (tileAllMat(px, R, SAND)) {
              if (cur === S1 || cur === S2 || cur === S3) {
                const rm = rippleMark[(R & 63) * 64 + (px & 63)];
                if (rm === 1) r[p] = S3;
                else if (rm === 2) r[p] = S1;
                else r[p] = S2;
              }
            } else if (tileAllMat(px, R, HARDPAN)) {
              if (sandCodes.has(cur) || cur === L5) {
                const sm = saltMark[(R & 63) * 64 + (px & 63)];
                r[p] = sm === 2 ? S2 : sm === 1 ? S3 : L5;
              }
            }
          }
        }
      }

      // ── Pass 2: Twin compacted desert supply convoy roads (`x ≈ 68` and `x ≈ 202`) + mileposts ────────────────
      const isBastionChunk =
        chunk.id === 'bastion_approach' || chunk.id === 'boss_arena' || chunk.id === 'boss_threshold';
      for (let R = 0; R < H; R++) {
        const wy = wyOfR(R);
        const mileMod = ((wy % 64) + 64) % 64;
        const inMile = mileMod >= 30 && mileMod <= 33;
        for (let ci = 0; ci < S4_CONVOY_ROAD_CENTERS.length; ci++) {
          // On bastion chunks, hug the outer bastion glacis cleanly while keeping outer canyon alcoves open for landmarks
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
            // Periodic bleached-limestone milepost on outer shoulder
            if (inMile && adx > S4_CONVOY_ROAD_HALF_W + 0.5 && adx <= S4_CONVOY_ROAD_HALF_W + 2.6 && ((ci === 0 && dx < 0) || (ci === 1 && dx > 0))) {
              putLand(px, R, mileMod === 33 ? L5 : mileMod === 30 ? SD1 : L3);
              continue;
            }
            if (adx > S4_CONVOY_ROAD_HALF_W) continue;
            const inRut = Math.abs(adx - 3.8) < 1.35;
            const isBerm = adx > S4_CONVOY_ROAD_HALF_W - 1.4;
            const drift = pNoise64(px, R, 16, 830);
            if (inRut) {
              putLand(px, R, drift > 0.80 ? C1 : C0);
            } else if (isBerm) {
              putLand(px, R, dx < 0 ? S3 : S0);
            } else if (drift > 0.86 && adx > 4.5) {
              putLand(px, R, S2); // light windblown salt-sand wisps along outer road verges only
            } else {
              putLand(px, R, ((wy & 31) === 0 && adx < 3) ? C0 : drift < 0.38 ? C1 : C2);
            }
          }
        }
      }

      // ── Pass 3: Tall Stratified Terracotta Red-Rock Stepped Mesas + Long 16 px SE Shadows ────────────────────
      // Only sculpt MESA lattice tiles so PixelLab `sand_rubble` scree skirts around the mesas stay 100% intact!
      {
        const mesaRaw = new Uint8Array(N);
        for (let R = 0; R < H; R++) {
          const tj = (R >> 4) - padRows;
          for (let px = 0; px < W; px++) {
            const p = R * W + px;
            if (!rockCodes.has(r[p])) continue;
            const ti = px >> 4;
            const nearMesa =
              mats.get(ti, tj) === MESA ||
              mats.get(ti + 1, tj) === MESA ||
              mats.get(ti, tj + 1) === MESA ||
              mats.get(ti + 1, tj + 1) === MESA;
            if (nearMesa) mesaRaw[p] = 1;
          }
        }
        // Clear any leftover kit dark-rim outline specks immediately adjacent to mesas before sculpting
        for (let R = 1; R < H - 1; R++) {
          for (let px = 1; px < W - 1; px++) {
            const p = R * W + px;
            if ((r[p] === SD0 || r[p] === SD1 || r[p] === K) && (mesaRaw[p - 1] || mesaRaw[p + 1] || mesaRaw[p - W] || mesaRaw[p + W])) {
              if (!isWaterPx(r[p])) r[p] = S2;
            }
          }
        }
        const mesa = smoothBinaryMask(mesaRaw, W, H, 3);
        const invM = new Uint8Array(N);
        for (let p = 0; p < N; p++) invM[p] = mesa[p] ^ 1;
        const dIn = distanceField(invM, W, H);
        const dOut = distanceField(mesa, W, H);

        // Second stepped upper terrace plateau (inset >= 9 px inside the lower terrace!)
        const upperRaw = new Uint8Array(N);
        for (let R = 0; R < H; R++) {
          for (let px = 0; px < W; px++) {
            const p = R * W + px;
            if (mesa[p] && dIn[p] >= 9.0 + (pNoise64(px, R, 16, 840) - 0.5) * 3.0) upperRaw[p] = 1;
          }
        }
        const upper = smoothBinaryMask(upperRaw, W, H, 2);

        // Third caprock crown on the thickest outer canyon walls (inset >= 17 px)
        const crownRaw = new Uint8Array(N);
        for (let p = 0; p < N; p++) if (upper[p] && dIn[p] >= 17.5) crownRaw[p] = 1;
        const crown = smoothBinaryMask(crownRaw, W, H, 2);

        const atM = (m, x, Rv) => (x < 0 || x >= W || Rv < 0 || Rv >= H ? 0 : m[Rv * W + x]);
        const distDown = (m, x, Rv, max) => { for (let k = 1; k <= max; k++) if (!atM(m, x, Rv - k)) return k; return 0; };
        const distRight = (m, x, Rv, max) => { for (let k = 1; k <= max; k++) if (!atM(m, x + k, Rv)) return k; return 0; };
        const distUp = (m, x, Rv, max) => { for (let k = 1; k <= max; k++) if (!atM(m, x, Rv + k)) return k; return 0; };
        const distLeft = (m, x, Rv, max) => { for (let k = 1; k <= max; k++) if (!atM(m, x - k, Rv)) return k; return 0; };

        const out = r.slice();
        for (let R = 0; R < H; R++) {
          for (let px = 0; px < W; px++) {
            const p = R * W + px;
            if (isWaterPx(out[p])) continue;
            if (mesaRaw[p] && !mesa[p]) out[p] = S2;

            if (!mesa[p]) {
              // Rubble talus boulders & wind-scoured ochre skirt right at the mesa foot (1..5 px out)
              if (dOut[p] <= 4.5 && isLandFloor(out[p])) {
                const nTalus = pNoise64(px, R, 8, 845);
                if (dOut[p] <= 2.2 && nTalus > 0.45) out[p] = nTalus > 0.72 ? R2 : S0;
                else if (nTalus > 0.74) out[p] = R1;
              }
              // LONG HARD 45-DEG LOWER-RIGHT CAST SHADOWS from stepped terracotta mesas (up to 18 px for strong dark mass!)
              let hitBase = 0;
              let hitUpper = 0;
              for (let k = 1; k <= 18; k++) {
                if (!hitBase && k <= 13 && (atM(mesa, px - k, R + k) || (k <= 8 && atM(mesa, px, R + k)) || (k <= 11 && atM(mesa, px - k, R)))) hitBase = k;
                if (!hitUpper && atM(upper, px - k, R + k)) hitUpper = k;
              }
              if (hitBase || hitUpper) {
                const d = hitBase && hitUpper ? Math.min(hitBase, hitUpper) : (hitBase || hitUpper);
                const deepLim = hitUpper ? 14 : 9;
                if (groundCodes.has(out[p]) || out[p] === S0 || out[p] === L5 || rockCodes.has(out[p])) {
                  out[p] = d <= deepLim ? SD0 : SD1;
                }
              }
              continue;
            }

            // Inside terracotta mesa: lower cliff face, stepped middle terrace, upper cliff face, sunlit caprock!
            const ds = distDown(mesa, px, R, 8);
            const de = distRight(mesa, px, R, 6);
            const dn = distUp(mesa, px, R, 4);
            const dw = distLeft(mesa, px, R, 4);
            const faceH = 5 + Math.round(2 * pNoise64(px, 0, 16, 851));

            // Steep south-facing stratified cliff face
            if (ds && ds <= faceH) {
              if (ds === 1) out[p] = K;
              else if (ds === 2) out[p] = R0;
              else if (ds === faceH) out[p] = R3;
              else {
                const crack = hash(((px & 63) >> 1) + ds, 0, 852) < 0.22;
                const strata = ds === Math.floor(faceH * 0.55);
                out[p] = crack ? R0 : strata ? R2 : R1;
              }
              continue;
            }
            // Steep east-facing shadowed canyon wall (especially prominent on the west canyon rim!)
            if (de && de <= 5) {
              if (de === 1) out[p] = K;
              else if (de === 2) out[p] = R0;
              else if (de === 3) out[p] = R1;
              else if (de === 4) out[p] = ((R & 7) === 3) ? R0 : R1;
              else out[p] = R2;
              continue;
            }

            // Upper stepped terrace ledge + caprock
            if (upper[p]) {
              const uds = distDown(upper, px, R, 6);
              const ude = distRight(upper, px, R, 5);
              const udn = distUp(upper, px, R, 3);
              const udw = distLeft(upper, px, R, 3);
              if (uds && uds <= 5) {
                out[p] = uds === 1 ? K : uds === 2 ? R0 : uds <= 4 ? R1 : R2;
                continue;
              }
              if (ude && ude <= 4) {
                out[p] = ude === 1 ? K : ude === 2 ? R0 : ude === 3 ? R1 : R2;
                continue;
              }
              if (crown[p]) {
                const cds = distDown(crown, px, R, 4);
                const cde = distRight(crown, px, R, 3);
                const cdn = distUp(crown, px, R, 2);
                const cdw = distLeft(crown, px, R, 2);
                if (cds && cds <= 3) { out[p] = cds === 1 ? R0 : R1; continue; }
                if (cde && cde <= 2) { out[p] = cde === 1 ? R0 : R1; continue; }
                if ((cdn && cdn <= 2) || (cdw && cdw <= 2)) { out[p] = R4; continue; }
              } else {
                // Cast shadow from crown onto upper terrace
                let cSh = false;
                for (let k = 1; k <= 3 && !cSh; k++) if (atM(crown, px - k, R + k) || atM(crown, px - k, R)) cSh = true;
                if (cSh) { out[p] = R0; continue; }
              }
              if ((udn && udn <= 2) || (udw && udw <= 2)) {
                out[p] = R4;
                continue;
              }
              // Sunlit upper terracotta plateau with broad clean strata bands (calm macro mass, low micro noise)
              const band = (R + Math.round(1.5 * Math.sin((px / 64) * Math.PI * 2))) & 31;
              const run = pNoise64(px, R, 16, 855);
              if (band === 6 && run > 0.46) out[p] = R2;
              else if (band === 7 && run > 0.54) out[p] = R4;
              else out[p] = R3;
              continue;
            } else {
              // Cast shadow from upper terrace onto lower talus shelf
              let uSh = false;
              for (let k = 1; k <= 5 && !uSh; k++) if (atM(upper, px - k, R + k) || (k <= 4 && atM(upper, px - k, R))) uSh = true;
              if (uSh) { out[p] = R0; continue; }
            }

            // Sunlit NW canyon cliff rim highlight (vivid on the east mesa wall!)
            if ((dn && dn <= 2) || (dw && dw <= 3)) {
              out[p] = (dw === 1 || dn === 1) ? R4 : R3;
            } else {
              const band = (R + Math.round(1.2 * Math.sin((px / 64) * Math.PI * 2))) & 31;
              const run = pNoise64(px, R, 16, 857);
              out[p] = band === 10 && run > 0.48 ? R1 : band === 11 && run > 0.55 ? R3 : R2;
            }
          }
        }
        r.set(out);
      }

      // ── Pass 4: Preserve PixelLab `sand_oasis` foliage + cast shadow, river bank shadow & palm rosettes ───────
      if (chunk.id === 'oasis_loop' || chunk.id === 'oasis_enter' || chunk.id === 'bastion_enter') {
        // 4a. Keep PixelLab's lush lumpy emerald oasis foliage intact; add a crisp 3 px lower-right cast shadow onto sand!
        const vegMask = new Uint8Array(N);
        for (let p = 0; p < N; p++) if (vegCodes.has(r[p])) vegMask[p] = 1;
        const atV = (x, Rv) => (x < 0 || x >= W || Rv < 0 || Rv >= H ? 0 : vegMask[Rv * W + x]);
        const vOut = r.slice();
        for (let R = 0; R < H; R++) {
          for (let px = 0; px < W; px++) {
            const p = R * W + px;
            if (isWaterPx(r[p]) || rockCodes.has(r[p]) || roadCodes.has(r[p])) continue;
            if (chunk.id === 'bastion_enter' && wyOfR(R) >= 22) {
              if (vegCodes.has(r[p])) vOut[p] = S2;
              continue;
            }
            if (!vegMask[p] && (sandCodes.has(vOut[p]) || vOut[p] === L5)) {
              if (atV(px - 1, R + 1) || atV(px - 2, R + 2) || atV(px - 3, R + 3) || atV(px - 1, R) || atV(px, R + 1)) {
                vOut[p] = (atV(px - 1, R + 1) || atV(px - 1, R)) ? SD0 : SD1;
              }
            }
          }
        }
        r.set(vOut);

        // 4b. Cast a crisp 3 px dark shadow into the west/north edges of the turquoise oasis river
        for (let R = 0; R < H; R++) {
          for (let px = 3; px < W; px++) {
            const p = R * W + px;
            if (!isWaterPx(r[p])) continue;
            const landW = !isWaterPx(r[p - 1]) || !isWaterPx(r[p - 2]) || !isWaterPx(r[p - 3]);
            const landN = R + 2 < H && (!isWaterPx(r[(R + 1) * W + px]) || !isWaterPx(r[(R + 2) * W + px]));
            if ((landW || landN) && r[p] !== CODE.FOAM) {
              r[p] = r[p] === CODE.SHELF ? CODE.SHELF_SH : CODE.DEEP_SH;
            }
          }
        }

        // 4c. Natural stepped red-rock & bleached-limestone springhead grotto framing the oasis emergence at `oasis_enter`
        if (chunk.id === 'oasis_enter') {
          const grottoR = padRows * T + 31;
          const gcx = 135 - ORIGIN_X;
          for (let dR = -14; dR <= 8; dR++) {
            for (let dx = -24; dx <= 24; dx++) {
              const px = gcx + dx;
              const R = grottoR + dR;
              if (px < 0 || px >= W || R < 0 || R >= H) continue;
              const p = R * W + px;
              if (isWaterPx(r[p])) continue;
              // Horseshoe terracotta rock collar hugging the south end of the turquoise spring pool
              const ell = Math.hypot(dx / 21, (dR + 2) / 11);
              if (ell <= 1.0 && dR <= 3) {
                const lit = -dx + dR;
                if (ell > 0.88) r[p] = lit > 0 ? R4 : SD0;
                else if (ell > 0.65) r[p] = lit > 3 ? R3 : lit < -4 ? R1 : R2;
                else if (dR < -2) r[p] = lit > 2 ? L4 : L2; // inner travertine spring-lip masonry
              }
            }
          }
          // Cast shadow south-east of springhead grotto rocks
          for (let dR = -18; dR <= 2; dR++) {
            for (let dx = -20; dx <= 26; dx++) {
              const px = gcx + dx;
              const R = grottoR + dR;
              if (px < 0 || px >= W || R < 0 || R >= H) continue;
              const p = R * W + px;
              if (isWaterPx(r[p]) || rockCodes.has(r[p])) continue;
              const ellHere = Math.hypot(dx / 21, (dR + 2) / 11);
              const ellSh = Math.hypot((dx - 4) / 21, (dR + 6) / 11);
              if (ellHere > 1.0 && ellSh <= 1.0 && (sandCodes.has(r[p]) || vegCodes.has(r[p]))) r[p] = SD0;
            }
          }
          const palmCols = { V0, V1, V2, V3, C0, C1, SD0, SD1, isLand: (c) => !isWaterPx(c) && (sandCodes.has(c) || vegCodes.has(c)) };
          paintPalmCluster(r, W, H, 108 - ORIGIN_X, padRows * T + 48, [[0, 0, 8.2, 0.2], [5, 7, 6.4, 0.9]], palmCols);
          paintPalmCluster(r, W, H, 162 - ORIGIN_X, padRows * T + 54, [[0, 0, 8.0, 0.5], [-5, 7, 6.2, 1.3]], palmCols);
          paintPalmCluster(r, W, H, 110 - ORIGIN_X, padRows * T + 102, [[0, 0, 7.6, 0.8]], palmCols);
        }

        // 4d. Crisp date-palm rosettes alternating along both oasis banks in `oasis_loop`
        if (chunk.id === 'oasis_loop') {
          const palmCols = { V0, V1, V2, V3, C0, C1, SD0, SD1, isLand: (c) => !isWaterPx(c) && (sandCodes.has(c) || vegCodes.has(c)) };
          const slots = [
            { wy: 56, side: -1 }, { wy: 124, side: 1 }, { wy: 212, side: -1 }, { wy: 288, side: 1 },
            { wy: 364, side: -1 }, { wy: 452, side: 1 }, { wy: 536, side: -1 }, { wy: 618, side: 1 },
            { wy: 702, side: -1 },
          ];
          for (let idx = 0; idx < slots.length; idx++) {
            const sl = slots[idx];
            const cx = loopOasisCenterX(sl.wy, chunk.rows * T) + sl.side * 24;
            const cR = padRows * T + sl.wy;
            const flip = sl.side;
            paintPalmCluster(r, W, H, cx - ORIGIN_X, cR, [
              [0, 0, 8.2, idx * 0.5],
              [5 * flip, 7, 6.4, idx * 0.5 + 0.9],
              [-3 * flip, -7, 5.8, idx * 0.5 + 1.6],
            ], palmCols);
          }
        }
      }

      // ── Pass 5: Bleached Limestone Fortress Ramparts, Gun Towers & Dark Basalt-Tarmac Runway (Segs 5..7) ─────
      if (chunk.id === 'bastion_enter' || chunk.id === 'bastion_approach' || chunk.id === 'boss_threshold' || chunk.id === 'boss_arena') {
        const isEnter = chunk.id === 'bastion_enter';
        const isBoss = chunk.id === 'boss_arena' || chunk.id === 'boss_threshold';
        const bastionMinY = isEnter ? 24 : -padRows * T;
        const wallOuterW = isBoss ? 72 : 76;
        const wallOuterE = isBoss ? 198 : 194;
        const wallInnerW = isBoss ? 94 : 98;
        const wallInnerE = isBoss ? 176 : 172;
        const rwyW = isBoss ? 98 : 104;
        const rwyE = isBoss ? 172 : 166;

        // Clear any stray BASTION lattice slab/shadow pixels south of the curtain wall in `bastion_enter` back to pale canyon sand
        if (isEnter) {
          for (let R = 0; R < H; R++) {
            if (wyOfR(R) >= bastionMinY) continue;
            for (let lx = 70; lx <= 200; lx++) {
              const px = lx - ORIGIN_X;
              if (px < 0 || px >= W) continue;
              const p = R * W + px;
              if (!isWaterPx(r[p]) && ((r[p] >= L0 && r[p] <= L5) || r[p] === K || r[p] === SD0 || r[p] === SD1)) r[p] = S2;
            }
          }
        }

        for (let R = 0; R < H; R++) {
          const wy = wyOfR(R);
          if (wy < bastionMinY) continue;
          const relY = wy - bastionMinY;
          const dashOn = (((wy % 24) + 24) % 24) < 12;
          const chevMod = ((wy % 128) + 128) % 128;
          const bayMod = ((wy % 48) + 48) % 48;
          const crenelOn = (Math.floor(wy / 10) & 1) === 0;
          const buttressOn = (((wy % 32) + 32) % 32) < 8;

          for (let lx = wallOuterW - 4; lx <= wallOuterE + 14; lx++) {
            const px = lx - ORIGIN_X;
            if (px < 0 || px >= W) continue;
            const p = R * W + px;
            if (isWaterPx(r[p])) continue;

            // Long 10 px hard SE cast shadow off the east bleached-limestone bastion wall onto the canyon floor!
            if (lx > wallOuterE) {
              const dE = lx - wallOuterE;
              if (dE <= 10 && isLandFloor(r[p])) {
                r[p] = dE <= 6 ? SD0 : SD1;
              }
              continue;
            }
            // Buttress projections on the sunlit west outer limestone wall
            if (lx < wallOuterW) {
              const dW = wallOuterW - lx;
              if (buttressOn && dW <= 3) {
                putLand(px, R, dW === 3 ? L5 : L4);
              }
              continue;
            }

            // South curtain gatehouse & aqueduct culvert wall in `bastion_enter` (wy 30..48)
            if (isEnter && relY < 18) {
              const absC = Math.abs(lx - 135);
              if (absC <= 13 && relY < 9) {
                // Dark arched stone aqueduct culvert swallowing the turquoise oasis river
                const archTop = 8.5 - (absC * absC) / 28;
                if (relY < archTop) putLand(px, R, relY < 3 ? K : L0);
                else putLand(px, R, absC < 11 ? L5 : L4);
              } else if (relY <= 1) {
                putLand(px, R, K);
              } else if (relY <= 4) {
                putLand(px, R, L0);
              } else if (relY <= 7) {
                putLand(px, R, ((lx >> 2) & 1) ? L1 : L2);
              } else if (relY >= 16) {
                putLand(px, R, L5);
              } else if (relY >= 13) {
                putLand(px, R, ((Math.floor(lx / 8) & 1) === 0) ? L5 : L2);
              } else {
                putLand(px, R, L3);
              }
              continue;
            }

            // Outer bleached travertine-limestone rampart walls (`[wallOuterW..wallInnerW)` and `(wallInnerE..wallOuterE]`)
            if (lx < wallInnerW || lx > wallInnerE) {
              const onWest = lx < wallInnerW;
              const dOutWall = onWest ? lx - wallOuterW : wallOuterE - lx;
              const dInWall = onWest ? wallInnerW - 1 - lx : lx - (wallInnerE + 1);
              if (dOutWall === 0) {
                putLand(px, R, onWest ? L5 : K);
              } else if (dOutWall === 1) {
                putLand(px, R, onWest ? L4 : L0);
              } else if (dOutWall <= 3) {
                putLand(px, R, onWest ? (crenelOn ? L5 : L3) : (crenelOn ? L1 : L0));
              } else if (dInWall === 0) {
                putLand(px, R, onWest ? K : L5);
              } else if (dInWall === 1) {
                putLand(px, R, onWest ? L0 : L4);
              } else if (dInWall <= 3) {
                putLand(px, R, onWest ? L1 : L3);
              } else if (dOutWall >= 6 && dOutWall <= 11 && (Math.floor(wy / 48) % 2) === 0 && ((wy % 48) >= 18 && (wy % 48) <= 25)) {
                // Monumental spaced casemate embrasure slit (every 96 px, calm massive limestone wall!)
                putLand(px, R, (wy % 48) <= 20 ? K : L0);
              } else {
                // Broad sunlit bleached-limestone ashlar courses on BOTH west (lit) and east (shaded) ramparts!
                const course = (wy & 15) === 0 || ((lx + ((wy >> 4) & 1) * 8) & 15) === 0;
                putLand(px, R, course ? (onWest ? L3 : L2) : (onWest ? L4 : L3));
              }
              continue;
            }

            // Inner aircraft revetment aprons & terracotta-copper fuel manifold pipes (`[wallInnerW..rwyW)` & `(rwyE..wallInnerE]`)
            if (lx < rwyW || lx > rwyE) {
              const onWest = lx < rwyW;
              const dFromWall = onWest ? lx - wallInnerW : wallInnerE - lx;
              if (onWest && dFromWall <= 4) {
                // Cast shadow from the tall west limestone rampart onto the revetment apron
                putLand(px, R, dFromWall <= 2 ? T0 : L1);
              } else if (bayMod < 2) {
                putLand(px, R, bayMod === 0 ? L5 : L1);
              } else if (dFromWall === 3 || (onWest && dFromWall === 5)) {
                // Saturated terracotta-copper fuel pipeline (ties bastion to red-rock canyon!)
                putLand(px, R, (Math.floor(wy / 6) & 1) === 0 ? A0 : A1);
              } else {
                putLand(px, R, L3);
              }
              continue;
            }

            // Central fortified dark basalt-tarmac runway (`[rwyW..rwyE]`) — high contrast under blue-grey/bone-white Twin-Hull Boss!
            const absC = Math.abs(lx - 135);
            const dFromRwyW = lx - rwyW;
            const dFromRwyE = rwyE - lx;

            // Cast shadow spill from west bastion rampart onto west edge of tarmac
            if (dFromRwyW < 3) {
              putLand(px, R, dFromRwyW === 0 ? K : T0);
              continue;
            }
            if (dFromRwyE === 0) {
              putLand(px, R, L4);
              continue;
            }

            // Boss arena entry threshold piano keys (`boss_threshold`)
            if (chunk.id === 'boss_threshold' && wy >= 16 && wy <= 46) {
              if (wy >= 16 && wy <= 20) {
                putLand(px, R, absC <= 26 ? A1 : L5);
                continue;
              }
              if (wy >= 24 && wy <= 42 && absC <= 26 && ((Math.floor(lx / 4) & 1) === 0)) {
                putLand(px, R, L5);
                continue;
              }
              if (wy >= 44 && wy <= 46) {
                putLand(px, R, A0);
                continue;
              }
            }

            // Crisp continuous bleached-ivory runway edge stripes
            if (dFromRwyW >= 4 && dFromRwyW <= 5 || dFromRwyE >= 3 && dFromRwyE <= 4) {
              putLand(px, R, L5);
              continue;
            }
            // Warm terracotta/amber inner warning edge pinstripe (adds saturation + bold arcade runway read!)
            if (dFromRwyW === 6 || dFromRwyE === 5) {
              putLand(px, R, A0);
              continue;
            }

            // Bold painted V-shaped runway chevrons (pointing north, every 128 px: bleached ivory + amber trim!)
            const inChev = chevMod >= 20 && chevMod <= 54 && absC <= 23;
            if (inChev) {
              // Main V-chevron
              const d1 = Math.abs((chevMod - 22) - (23 - absC) * 0.92);
              // Secondary trailing thinner amber V-chevron
              const d2 = Math.abs((chevMod - 33) - (21 - absC) * 0.92);
              if (d1 < 2.2) {
                putLand(px, R, d1 < 1.1 ? L5 : A1);
                continue;
              }
              if (d2 < 1.4 && absC <= 21) {
                putLand(px, R, A0);
                continue;
              }
            }

            // Centerline dashed bleached-ivory stripe
            if (absC <= 1.0 && dashOn) {
              putLand(px, R, L5);
              continue;
            }

            // Expansion slab grid (32 px) + clean architectural variation (zero repeating 64 px noise blobs!)
            const sx = ((lx - rwyW) % 32 + 32) % 32;
            const sy = ((wy % 32) + 32) % 32;
            if (sx === 0 || sy === 0) {
              putLand(px, R, T0);
            } else {
              const slabH = hash(Math.floor((lx - rwyW) / 32), Math.floor(wy / 32), 862);
              const tireLane = Math.abs(absC - 13) <= 2.5 && ((wy % 16) < 12) && hash(lx >> 1, wy >> 2, 863) < 0.35;
              putLand(px, R, tireLane ? T0 : slabH > 0.72 ? T2 : T1);
            }
          }
        }

        // Cast shadow south of `bastion_enter` curtain wall (wy 10..24) — seamless over sand & oasis edges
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
              if (isLandFloor(r[p]) || vegCodes.has(r[p]) || (r[p] >= L0 && r[p] <= L5)) r[p] = distS <= 9 ? SD0 : SD1;
            }
          }
        }

        // Octagonal bleached-limestone bastion gun-towers along the fortress ramparts (dramatic silhouettes + 12 px shadows!)
        const towerCols = { K, L0, L1, L2, L3, L4, L5, A0, SD0, SD1, T0 };
        const towerPreds = { isSafeGround: isLandFloor, isWater: isWaterPx };
        const towerYs =
          chunk.id === 'bastion_enter'
            ? [36]
            : chunk.id === 'bastion_approach'
              ? [112, 304, 496, 688]
              : chunk.id === 'boss_arena'
                ? [96, 256, 416]
                : [];
        for (const ty of towerYs) {
          const cR = padRows * T + ty;
          paintBastionTower(r, W, H, wallOuterW + 10 - ORIGIN_X, cR, 11, towerCols, towerPreds);
          paintBastionTower(r, W, H, wallOuterE - 10 - ORIGIN_X, cR, 11, towerCols, towerPreds);
        }
      }

      return { chunk: chunk.id };
    },

    landmarks: {
      pack: 'assets/sprites/core_s4-landmarks',
      spritePrefix: 'v8p_lm_cs4_',
      window: 220,
      start: 36,
      clear: [18, 22],
      rules: {
        ruined_columns: { on: [SAND, HARDPAN, REG] },
        caravan_camp: { on: [SAND, HARDPAN, GRASS] },
        oasis_well: { on: [SAND, GRASS, HARDPAN] },
        watchtower: { on: [SAND, HARDPAN, REG] },
        dune_wreck: { on: [SAND, HARDPAN, REG] },
        supply_dump: { on: [SAND, HARDPAN] },
        oasis_palms: { on: [SAND, GRASS] },
      },
      xScore: (cx, type, w0) => {
        // Keep landmarks cleanly off the twin convoy roads (68 and 202)
        if (Math.abs(cx - 68) < 22 || Math.abs(cx - 202) < 22) return 9999;
        if (type === 'oasis_palms' || type === 'oasis_well') {
          const target = Math.floor(w0 / 220) % 2 ? 162 : 108;
          return 0.2 * Math.abs(cx - target);
        }
        const target = Math.floor(w0 / 220) % 2 ? 156 : 114;
        return 0.15 * Math.abs(cx - target);
      },
    },

    core: {
      chunks: [
        {
          id: 'canyon_dry',
          rows: 48, // 768 px loopable dry canyon floor + mesas + buttes + convoy roads
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: makeDrySampler(),
          checkPoints: dryCheckPoints(48, false),
          landmarks: {
            window: 210,
            start: 32,
            spawns: [
              ...convoyExclusions(48),
              ...DRY_BUTTES.flatMap((b) => [
                { id: 'butte', x: b.cx, y: b.wy },
                { id: 'butte_e', x: b.cx + 22, y: b.wy - 14 },
                { id: 'butte_w', x: b.cx - 20, y: b.wy + 10 },
                { id: 'butte_s', x: b.cx, y: b.wy - 28 },
              ]),
            ],
            rules: {
              ruined_columns: { on: [SAND, HARDPAN, REG] },
              caravan_camp: { on: [SAND, HARDPAN] },
              watchtower: { on: [SAND, HARDPAN, REG] },
              dune_wreck: { on: [SAND, HARDPAN, REG] },
              supply_dump: { on: [SAND, HARDPAN] },
            },
          },
        },
        {
          id: 'oasis_enter',
          rows: 8, // 128 px transition: dry canyon -> turquoise oasis springhead grotto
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
          rows: 48, // 768 px loopable turquoise oasis canyon (segs 1..4)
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
            spawns: convoyExclusions(48),
            rules: {
              oasis_palms: { on: [SAND, GRASS, HARDPAN] },
              oasis_well: { on: [SAND, GRASS, HARDPAN] },
              caravan_camp: { on: [SAND, GRASS, HARDPAN] },
              ruined_columns: { on: [SAND, HARDPAN, REG] },
            },
            xScore: (cx, type, w0) => {
              if (Math.abs(cx - 68) < 18 || Math.abs(cx - 202) < 18) return 9999;
              if (type === 'oasis_palms' || type === 'oasis_well') {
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
          rows: 8, // 128 px transition: oasis river enters limestone aqueduct culvert under bastion gatehouse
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
          rows: 48, // 768 px loopable bleached limestone bastion walls + dark basalt runway w/ chevrons (segs 5..6)
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: makeBastionSampler(),
          checkPoints: dryCheckPoints(48, true),
          landmarks: {
            window: 240,
            start: 36,
            clear: [4, 14],
            spawns: [
              ...Array.from({ length: 24 }, (_, k) => [
                { id: 'convoy_w', x: 63, y: 16 + k * 32 },
                { id: 'convoy_e', x: 204, y: 16 + k * 32 },
              ]).flat(),
            ],
            rules: {
              watchtower: { on: [SAND, HARDPAN, REG, MESA] },
              supply_dump: { on: [SAND, HARDPAN, REG] },
              dune_wreck: { on: [SAND, HARDPAN, REG] },
              ruined_columns: { on: [SAND, HARDPAN, REG] },
            },
            // Keep landmarks cleanly inside outer canyon sand alcoves, alternating west & east flanks
            xScore: (cx, _type, w0) => {
              if (cx < 32 || cx > 233 || (cx > 50 && cx < 220)) return 9999;
              const target = Math.floor(w0 / 240) % 2 ? 228 : 40;
              return 0.1 * Math.abs(cx - target);
            },
          },
        },
        {
          id: 'boss_threshold',
          rows: 4, // 64 px boss runway entry threshold bar + piano keys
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
          rows: 32, // 512 px fortified bastion boss runway (Twin-Hull Leviathan arena)
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: makeBastionSampler(),
          checkPoints: dryCheckPoints(32, true),
          landmarks: null,
        },
      ],
      segments: [
        // seg 0: Dry Canyon Perimeter
        { filler: 'canyon_dry', fillerMode: 'world' },
        // seg 1: Elastic Transit I — Oasis Canyon (springhead entry -> continuous world-anchored oasis)
        { filler: 'oasis_loop', fillerMode: 'world', body: 'oasis_enter', bodyMode: 'replace' },
        // seg 2: Oasis Convoy Banks (seamless continuation of oasis_loop)
        { filler: 'oasis_loop', fillerMode: 'world' },
        // seg 3: Elastic Transit II — Oasis Canyon
        { filler: 'oasis_loop', fillerMode: 'world' },
        // seg 4: Mesa Bastion & Dune Fortress Mini-Boss (still oasis in Sector4DuneField)
        { filler: 'oasis_loop', fillerMode: 'world' },
        // seg 5: Elastic Transit III — Bastion Entry (aqueduct culvert + curtain wall -> fortified runway)
        { filler: 'bastion_approach', fillerMode: 'world', body: 'bastion_enter', bodyMode: 'replace' },
        // seg 6: Dry Bastion Approach (seamless continuation of bastion_approach)
        { filler: 'bastion_approach', fillerMode: 'world' },
        // seg 7: Boss — Twin-Hull Desert Leviathan (threshold -> boss arena)
        { filler: 'boss_arena', fillerMode: 'world', body: 'boss_threshold', bodyMode: 'replace', suppressBridges: true },
      ],
    },
    meta: {
      generator: 'tools/tilegen/stage/core@1',
      sources: (weave) => [
        'src/render/terrain/sector4Dune.ts (sec_4_scorched_dune analytic field)',
        'assets/tiles/core_s4/kit.json (PixelLab create-tileset pro: salt_alkali, salt_rubble, salt_oasis, redrock_strata, cleaned via clean.mjs)',
        'assets/tiles/classic_s1/kit.json + assets/tiles/classic_s6/kit.json (re-locked rock/pool transition helpers)',
        'tools/tilegen/stage/configs/core_s4.mjs (terracotta mesas, bleached limestone bastion, basalt runway)',
        `tools/tilegen/stage/sea.mjs (turquoise oasis weave ${weave}, coast pass)`,
      ],
    },
  };
}
