// Core Sector 5 ("Frostbound Perimeter", sec_5_frostbound_perimeter) stage tile config (plan §5.3, task t5).
// Frozen arctic sea & fortress terrain — distinct from Classic Stage 9's warm-rock/orange-pipe shelf:
//   - Central meandering dark arctic-slate woven sea lead strictly inside x in [112, 158] px (honouring
//     Sector5ArcticField's locked corridor), lined with smooth organic pack-ice rims, dark under-lines,
//     brash ice, and angular drifting ice floes (drawn in sea-ramp codes -> 100% water agreement).
//   - Flanking wind-scoured glacier-blue ice fields slashed by bold long diagonal sapphire crevasses, calm
//     cool-ivory snowfields (V 0.80-0.85) with sculpted snow dunes and cobalt lee shadows, faceted dark
//     arctic slate rock outcrops, and half-buried dark-slate concrete bunkers lit by warm amber beacons.
//   - Reuses organic tiles & Wang corner sets from assets/tiles/classic_s9/kit.{png,json} re-locked by role
//     to assets/palettes/core_s5.json (bluer, colder, deeper arctic sea ramp) + coded bunkers/citadel/arena.
//   - Chunks (all sharing the exact 560-px-periodic central sea lead so every segment seam stitches cleanly):
//       * `pack_sea_loop`  (105 rows = 1680 px = 4 x 420 px bridge cycle): Seg 0-2 Frostbound Perimeter Outpost
//       * `gauntlet_loop`  (105 rows = 1680 px): Seg 3-4 Crevasse Gauntlet & Arctic Citadel Approach
//       * `citadel_gate`   (6 rows = 96 px, overlay): Seg 5 armored perimeter gate wall across flanking shelves
//       * `citadel_loop`   (35 rows = 560 px = 5 x 112 px varied bays): Seg 5-6 Fortified Cryo-Citadel Decks
//       * `arena_gate`     (6 rows = 96 px, overlay): Seg 7 Cryo-Carrier Arena entry bulkhead
//       * `boss_arena_loop`(35 rows = 560 px): Seg 7 Fortified Ice-Base Boss Arena (bright apron for navy boss)
// Build: `node tools/tilegen/stage/build.mjs core_s5 [--preview <dir>] [--check]`.
import {
  S5_CREVASSE_MAX_X,
  S5_CREVASSE_MIN_X,
  crevasseCenterX,
} from '../../../../src/render/terrain/sector5Arctic.ts';
import { ORIGIN_X } from '../../../../src/render/terrain/stageTiles/geometry.ts';
import { concreteSlab, quadUpper, seaQuay } from '../coded.mjs';
import { hash, valueNoise } from '../lattice.mjs';
import { CODE, distanceField, rolesFromRamp } from '../sea.mjs';

export const mode = 'core';
export const stage = 'core_s5';
export const sectorId = 'sec_5_frostbound_perimeter';
export const palette = { file: 'assets/palettes/core_s5.json', order: ['sea', 'ice', 'fort'] };

/** Lattice materials (ids = index). */
export const materials = ['SEA', 'SNOW', 'ICE', 'ROCK', 'BUNKER'];
const [SEA, SNOW, ICE, ROCK, BUNKER] = materials.map((_, i) => i);

const K_WATER = 0;
const K_SNOW = 13;
const K_CONCRETE = 4;
const T = 16;

// ── World-periodic central frozen sea lead strictly inside [112, 158] (560 px divides 1680 = 4 x 420 exact!) ──
const LOOP_H = 105 * T; // 1680 px
const BRIDGE_SLOTS_Y = [390, 810, 1230, 1650];

/** Smooth 560-px-periodic central sea lead centerline (divides 1680 exactly so every chunk stitches seamlessly!). */
export function leadCenterX(wy) {
  const a = (wy / 560) * Math.PI * 2;
  return 135 + 4.2 * Math.sin(a) + 1.8 * Math.sin(a * 2 + 0.7);
}

/** Smooth 560-px-periodic central sea lead half-width ([11.6..13.6] px, strictly inside [112..158], keeping [132..138] 100% water). */
export function leadHalfWidth(wy) {
  const a = (wy / 560) * Math.PI * 2;
  return 12.6 + 1.0 * Math.sin(a + 0.5);
}

export function leadBoundsX(wy) {
  const wy560 = ((wy % 560) + 560) % 560;
  const cx = leadCenterX(wy560);
  const hw = leadHalfWidth(wy560);
  const jagL = Math.sin((wy560 / 560) * Math.PI * 2 * 14) * 1.1 + Math.cos((wy560 / 560) * Math.PI * 2 * 23) * 0.7;
  const jagR = Math.sin((wy560 / 560) * Math.PI * 2 * 13 + 1.2) * 1.1 + Math.cos((wy560 / 560) * Math.PI * 2 * 21) * 0.7;
  return [
    Math.max(S5_CREVASSE_MIN_X + 1, cx - hw + jagL),
    Math.min(S5_CREVASSE_MAX_X - 1, cx + hw + jagR),
  ];
}

function isCentralSea(x, wy) {
  const xi = Math.floor(x);
  if (xi < S5_CREVASSE_MIN_X || xi > S5_CREVASSE_MAX_X) return false;
  const [wL, wR] = leadBoundsX(Math.floor(wy));
  return xi >= wL && xi <= wR;
}

function packSeaSampler(x, wy) {
  return isCentralSea(x, wy) ? K_WATER : K_SNOW;
}

function citadelSampler(x, wy) {
  if (isCentralSea(x, wy)) return K_WATER;
  if ((x >= 30 && x <= 98) || (x >= 172 && x <= 240)) return K_CONCRETE;
  return K_SNOW;
}

function gateOverlaySampler(x, wy) {
  if (wy < 8 || wy > 88) return K_WATER;
  if (x <= 102 || x >= 168) return K_CONCRETE;
  return K_WATER;
}

/** Check points guaranteeing 100% water/solid agreement on central sea spine + all S5 ground spawn & boss tread lanes. */
function shelfCheckPoints(rows, hasConcrete) {
  const pts = [];
  const H = rows * T;
  for (let y = 8; y < H; y += 16) {
    const cx = leadCenterX(y);
    for (const dx of [-5, 0, 5]) pts.push({ x: cx + dx, y, kind: K_WATER, water: true });
    const solidKind = hasConcrete ? K_CONCRETE : K_SNOW;
    for (const x of [24, 36, 54, 72, 92, 104, 166, 178, 198, 216, 234, 246]) {
      pts.push({ x, y, kind: (x >= 30 && x <= 98) || (x >= 172 && x <= 240) ? solidKind : K_SNOW, water: false });
    }
  }
  return pts;
}

/** Keep landmarks strictly clear of central sea lead, bridge spans, and ALL S5 ground spawn columns ([56..86] & [184..214])! */
function landmarkExclusions(rows) {
  const out = [];
  const H = rows * T;
  for (const by of BRIDGE_SLOTS_Y) {
    if (by < H) {
      out.push({ id: 'bridge_w', x: 102, y: by });
      out.push({ id: 'bridge_e', x: 168, y: by });
    }
  }
  // Dense exclusion strips down both S5 enemy ground spawn corridors so ZERO decorative landmarks ever sit under an enemy!
  for (let y = 16; y < H; y += 36) {
    out.push({ id: 'spawn_lane_w', x: 67, y });
    out.push({ id: 'spawn_lane_e', x: 203, y });
  }
  return out;
}

// ── Coded Wang helpers for transitions not present in classic_s9 kit ───────────────────────────────────────────

function edgeDist(fn, mask, x, y, max) {
  let best = 99, sx = 0, sy = 0;
  for (let dy = -max; dy <= max; dy++) for (let dx = -max; dx <= max; dx++) {
    if (fn(mask, x + dx, y + dy)) continue;
    const d = Math.max(Math.abs(dx), Math.abs(dy));
    if (d < best || (d === best && dx + dy > sx + sy)) { best = d; sx = dx; sy = dy; }
  }
  return { d: best, sx, sy };
}

function wangSeaIce(BI, SN, mask) {
  const t = new Uint8Array(256).fill(CODE.DEEP);
  const up = (x, y) => quadUpper(mask, x, y, 5.0);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const p = y * T + x;
    if (up(x, y)) {
      const { d, sx, sy } = edgeDist(up, mask, x, y, 2);
      if (d === 1 && sx + sy < 0) t[p] = SN[6];
      else if (d === 1) t[p] = BI[2];
      else if (d === 2 && sx + sy < 0) t[p] = BI[5];
      else t[p] = BI[4];
    } else if (up(x - 1, y - 1) || up(x - 2, y - 2) || up(x - 3, y - 3)) {
      t[p] = CODE.DEEP_SH;
    }
  }
  return t;
}

function wangSeaBunker(paving, mask) {
  const t = seaQuay(paving, mask, CODE);
  const up = (x, y) => quadUpper(mask, x, y, 2.5);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const p = y * T + x;
    if (up(x, y)) {
      const { d, sx, sy } = edgeDist(up, mask, x, y, 3);
      if (d === 1 && sx + sy > 0) t[p] = paving.wall;
      else if (d === 2 && sx + sy > 0) t[p] = paving.recess;
      else if (d === 3 && sx + sy > 0) t[p] = paving.face;
      else if (d === 1) t[p] = paving.kerbLit;
      else if (d === 2 && sx + sy < 0) t[p] = paving.lip;
    } else if (t[p] === CODE.DEEP && (up(x - 4, y - 4) || up(x - 3, y - 3))) {
      t[p] = CODE.DEEP_SH;
    }
  }
  return t;
}

export function define({ P }) {
  const { K } = P;
  const S = P.ramps.sea;          // 12: SH, D0-D3, D4, D5, H0-H2, F0, F1
  const I = P.ramps.ice;          // 14: SN0-SN6 (0..6), BI0-BI6 (7..13)
  const F = P.ramps.fort;         // 15: RK0-RK4 (0..4), BN0-BN4 (5..9), AM0-AM4 (10..14)

  const SN = I.slice(0, 7);       // SN0 deep cobalt shadow .. SN5 calm snow body (V=0.85), SN6 1px crest/rim (V=0.89)
  const BI = I.slice(7, 14);      // BI0 deepest sapphire crevasse .. BI4 wind-scoured blue ice .. BI6 ice bevel
  const RK = F.slice(0, 5);       // RK0..RK4 dark arctic slate rock
  const BN = F.slice(5, 10);      // BN0..BN4 dark slate bunker concrete (BN4 frosted arena slab)
  const AM = F.slice(10, 15);     // AM0..AM4 warm amber beacons & heat grates

  const isSnow = (c) => c >= SN[0] && c <= SN[6];
  const isSnowBody = (c) => c >= SN[3] && c <= SN[5];
  const isIce = (c) => c >= BI[0] && c <= BI[6];
  const isRock = (c) => c >= RK[0] && c <= RK[4];

  const paving = {
    slab: BN[2],
    joint: BN[1],
    asphalt: BN[1],
    patch: BN[0],
    paint: BN[4],
    shoulder: BN[1],
    kerbLit: BN[4],
    kerbDark: BN[0],
    lip: BN[3],
    face: BN[1],
    recess: BN[0],
    wall: K,
  };

  let KIT = null;

  const lockWaterChannel = (x, localWy) => {
    const cx = leadCenterX(localWy);
    // Lock core sea spine (6 px) & ground spawn corridors; keep bank edges unlocked so coast curves smoothly!
    return Math.abs(x - cx) <= 6 || x <= 108 || x >= 162;
  };

  return {
    kit: {
      index: 'assets/tiles/core_s5/kit.json',
    },
    water: {
      material: SEA,
      roles: rolesFromRamp(S),
      weave: 'A',
      beach: { isSand: isSnow, fill: SN[5], wet: [SN[4], SN[5]] },
      hardEdgeTiles: /^(sea_bunker|bunker_)/,
      // No tropical beach foam or wide shelf on the frozen pack-ice lead; frozenSeaPass draws crisp ice rims & floes!
      coast: { shelfMin: 0, shelfSpan: 0, foamR: 0, darkT: 0.65, reefT: 0.99 },
      lapLevel: [0, 0, 0, 0],
      glint: ['D4', 'D5', 'F1'],
    },
    semantic: {
      waterKind: K_WATER,
      classOf: (k) => (k === K_CONCRETE ? K_CONCRETE : K_SNOW),
      defaultClass: K_SNOW,
      smoothR: 0,
    },
    material(ctx) {
      const { i, j, k, wd, chunk, x, worldY } = ctx;
      if (chunk.id === 'citadel_gate' || chunk.id === 'arena_gate') {
        return BUNKER;
      }
      if (chunk.id === 'citadel_loop') {
        // Keep clean snow flanks beside the armored staging pads (outer bastion wall painted cleanly in citadelPadsPass)
        return SNOW;
      }
      if (chunk.id === 'boss_arena_loop') {
        return SNOW;
      }
      if (wd === 1) return SNOW;
      const isGauntlet = chunk.id === 'gauntlet_loop';
      const salt = isGauntlet ? 80 : 20;
      if ((x < 20 || x > 250) && valueNoise(i, j, 3, 501 + salt) > (isGauntlet ? 0.28 : 0.38)) return ROCK;
      const nearBridge = BRIDGE_SLOTS_Y.some((by) => Math.abs((worldY % LOOP_H) - by) < 34);
      if (nearBridge && x > 86 && x < 184) return SNOW;
      const iceN = valueNoise(i, j, 5, 510 + salt) * 0.72 + valueNoise(i, j, 2, 511 + salt) * 0.28;
      if (iceN > (isGauntlet ? 0.50 : 0.58)) return ICE;
      if ((x < 56 || x > 214) && valueNoise(i, j, 3, 520 + salt) > (isGauntlet ? 0.66 : 0.72)) return ROCK;
      return SNOW;
    },
    repair(a, b) {
      if (a === ROCK && b !== SNOW) return SNOW;
      if (a === ICE && (b === ROCK || b === BUNKER || b === SEA)) return SNOW;
      if (a === BUNKER && (b === ROCK || b === ICE)) return SNOW;
      return undefined;
    },
    bases: (kit) => {
      KIT = kit;
      return {
        [SEA]: [['sea', new Uint8Array(256).fill(CODE.DEEP)]],
        [SNOW]: kit.bases('snow').map((id) => [id, kit.tile(id)]),
        [ICE]: kit.bases('bare_ice').map((id) => [id, kit.tile(id)]),
        [ROCK]: kit.bases('rock').map((id) => [id, kit.tile(id)]),
        [BUNKER]: [0, 1, 2].flatMap((v) =>
          [0, 1, 2, 3].map((k) => [`bunker_v${v}_${k}`, concreteSlab(paving, v, (k & 2) !== 0, (k & 1) !== 0)]),
        ),
      };
    },
    transitions: [
      { lo: SEA, up: SNOW, name: 'sea_snow', make: (m, kit) => kit.wang('sea_snow', m) },
      { lo: ICE, up: SNOW, name: 'ice_snow', make: (m, kit) => kit.wang('ice_snow', m) },
      { lo: SNOW, up: ROCK, name: 'snow_rock', make: (m, kit) => kit.wang('snow_rock', m) },
      { lo: BUNKER, up: SNOW, name: 'bunker_snow', make: (m, kit) => kit.wang('bunker_snow', m) },
      { lo: SEA, up: ICE, name: 'sea_ice', make: (m) => wangSeaIce(BI, SN, m) },
      { lo: SEA, up: BUNKER, name: 'sea_bunker', make: (m) => wangSeaBunker(paving, m) },
    ],
    pickBase(m, ids, i, j) {
      if (m === SNOW) return ids[4 + Math.floor(hash(i, j, 6) * 2)];
      if (m === BUNKER) {
        const q = hash(i, j, 44);
        const stain = q < 0.72 ? 0 : q < 0.86 ? 1 : 2;
        return ids[stain * 4 + ((i & 1) === 0 ? 2 : 0) + ((j & 1) === 1 ? 1 : 0)];
      }
      return ids[Math.floor(hash(i, j, 40 + m) * ids.length)];
    },
    landPass(r, W, H, ctx) {
      const { chunk, mats, sea, padRows, worldYOfR, landmarks } = ctx;
      const stats = {};

      if (chunk.id === 'citadel_gate' || chunk.id === 'arena_gate') {
        stats.gate = paintGateOverlay(r, W, H, sea, padRows, chunk.id === 'arena_gate');
        return stats;
      }

      // 1. Stamp bespoke PixelLab sapphire crevasse blocks onto interior ICE regions
      const crevMask = new Uint8Array(W * H);
      if (chunk.id === 'pack_sea_loop' || chunk.id === 'gauntlet_loop') {
        stats.crevBlocks = stampCrevasseBlocks(r, W, H, mats, KIT, padRows, chunk.rows, crevMask);
      }

      // 2. Smooth ICE mask, clean wind-scoured blue ice + bold long diagonal sapphire crevasses
      stats.ice = glacierIcePass(r, W, H, mats, sea, crevMask, chunk.id === 'gauntlet_loop');

      // 3. Consolidated faceted dark arctic slate rock outcrops + 6 px hard SE cobalt cast shadow
      stats.rock = slateRockPass(r, W, H, sea);

      // 4. Calm cool-ivory snow undulations + bespoke PixelLab pressure ridges & snow dunes!
      stats.dunes = snowDunePass(r, W, H, sea, landmarks, padRows, chunk.id, mats);
      if (chunk.id === 'pack_sea_loop' || chunk.id === 'gauntlet_loop') {
        stats.snowBlocks = stampSnowFeatureBlocks(r, W, H, mats, KIT, sea, landmarks, padRows, chunk.rows, chunk.id === 'gauntlet_loop');
      }

      // 5. Frozen arctic sea lead: smooth pack-ice shoreline, bright ice rim, dark SH under-line + cast shadow,
      //    and angular drifting pack-ice floes & brash ice (strictly sea codes -> 100% water agreement!)
      stats.seaIce = frozenSeaPass(r, W, H, sea, worldYOfR, chunk.id);

      // 6. Architectural set-pieces per act
      if (chunk.id === 'pack_sea_loop' || chunk.id === 'gauntlet_loop') {
        stats.bunkers = buriedBunkersAndPiersPass(r, W, H, sea, worldYOfR, landmarks, padRows, chunk.id === 'gauntlet_loop');
      } else if (chunk.id === 'citadel_loop') {
        stats.citadel = citadelPadsPass(r, W, H, sea, worldYOfR, false);
      } else if (chunk.id === 'boss_arena_loop') {
        stats.arena = citadelPadsPass(r, W, H, sea, worldYOfR, true);
      }

      return stats;
    },
    landmarks: {
      pack: 'assets/sprites/core_s5-landmarks',
      spritePrefix: 'v8p_lm_cs5_',
      window: 260,
      start: 36,
      clear: [22, 24],
      rules: {
        beacon_mast: { on: [SNOW, ICE, BUNKER] },
        weather_station: { on: [SNOW, BUNKER] },
        buried_ruin: { on: [SNOW, ICE, ROCK] },
        ice_wreck: { on: [SNOW, ICE, ROCK] },
        supply_sledge: { on: [SNOW, BUNKER] },
        radar_hut: { on: [SNOW, BUNKER] },
      },
      xScore: (cx, type, w0) => {
        // Keep clear of central sea lead [100..170] and primary ground enemy lanes [54..84] & [186..216]
        if (cx > 96 && cx < 174) return 9999;
        if ((cx >= 52 && cx <= 86) || (cx >= 184 && cx <= 218)) return 9999;
        const west = (Math.floor(w0 / 260) & 1) === 0;
        const target = west ? 32 : 238;
        return 0.25 * Math.abs(cx - target);
      },
    },
    core: {
      chunks: [
        {
          id: 'pack_sea_loop',
          rows: 105, // 1680 px = 4 x 420 px bridge cycle
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: packSeaSampler,
          checkPoints: shelfCheckPoints(105, false),
          lockPixel: lockWaterChannel,
          landmarks: {
            window: 240,
            start: 40,
            spawns: landmarkExclusions(105),
          },
        },
        {
          id: 'gauntlet_loop',
          rows: 70, // 1120 px = 2 x 560 px (3.1 screens, stitches 100% seamlessly with 560-px sea lead!)
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: packSeaSampler,
          checkPoints: shelfCheckPoints(70, false),
          lockPixel: lockWaterChannel,
          landmarks: {
            window: 220,
            start: 56,
            spawns: landmarkExclusions(70),
          },
        },
        {
          id: 'citadel_gate',
          rows: 6, // 96 px armored arctic perimeter threshold wall
          loop: false,
          worldOriginY: 0,
          smoothR: 0,
          sample: gateOverlaySampler,
          southSeam: () => K_WATER,
          northSeam: () => K_WATER,
          landmarks: null,
        },
        {
          id: 'citadel_loop',
          rows: 35, // 560 px = 5 varied citadel bays (divides 1680 exact 3x -> tight tile count!)
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: citadelSampler,
          checkPoints: shelfCheckPoints(35, true),
          lockPixel: lockWaterChannel,
          landmarks: {
            window: 260,
            start: 40,
            spawns: [
              ...landmarkExclusions(35),
              // Keep citadel landmarks strictly on the outer snow margin (never overlapping the armored staging pads [30..98] / [172..240])
              ...Array.from({ length: 16 }, (_, k) => [64, k * 36]),
              ...Array.from({ length: 16 }, (_, k) => [206, k * 36]),
              ...Array.from({ length: 16 }, (_, k) => [226, k * 36]),
              ...Array.from({ length: 16 }, (_, k) => [44, k * 36]),
            ],
            rules: {
              beacon_mast: { on: [SNOW] },
            },
          },
        },
        {
          id: 'arena_gate',
          rows: 6, // 96 px Cryo-Carrier Arena entry bulkhead
          loop: false,
          worldOriginY: 0,
          smoothR: 0,
          sample: gateOverlaySampler,
          southSeam: () => K_WATER,
          northSeam: () => K_WATER,
          landmarks: null,
        },
        {
          id: 'boss_arena_loop',
          rows: 35, // 560 px (divides 1680 exact 3x -> sea lead stitches 100% seamlessly!)
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: citadelSampler,
          checkPoints: shelfCheckPoints(35, true),
          lockPixel: lockWaterChannel,
          landmarks: null,
        },
      ],
      segments: [
        { filler: 'pack_sea_loop', fillerMode: 'world' },
        { filler: 'pack_sea_loop', fillerMode: 'world' },
        { filler: 'pack_sea_loop', fillerMode: 'world' },
        { filler: 'gauntlet_loop', fillerMode: 'world' },
        { filler: 'gauntlet_loop', fillerMode: 'world' },
        { filler: 'citadel_loop', fillerMode: 'world', body: 'citadel_gate', bodyMode: 'overlay' },
        { filler: 'citadel_loop', fillerMode: 'world' },
        { filler: 'boss_arena_loop', fillerMode: 'world', body: 'arena_gate', bodyMode: 'overlay', suppressBridges: true },
      ],
    },
  };

  // ── Raster passes (R grows north = screen up; key light top-left = -x, +R) ───────────────────────────────────

  function tileMat(mats, x, Rr, padRows) {
    const i = Math.floor(x / 16), j = Math.floor(Rr / 16) - padRows;
    const a = mats.get(i, j), b = mats.get(i + 1, j), c = mats.get(i, j + 1), d = mats.get(i + 1, j + 1);
    return a === b && b === c && c === d ? a : -1;
  }

  function smoothMask(r, W, H, m, R0, flipIn, flipOut) {
    const N = W * H;
    const dOut = distanceField(m, W, H), dInM = distanceField(m.map((v) => v ^ 1), W, H);
    const sd = new Float32Array(N);
    for (let p = 0; p < N; p++) sd[p] = m[p] ? Math.min(dInM[p], 6) : -Math.min(dOut[p], 6);
    const tmp = new Float32Array(N), bl = new Float32Array(N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let a = 0, n = 0;
      for (let k = -R0; k <= R0; k++) { const xx = x + k; if (xx >= 0 && xx < W) { a += sd[y * W + xx]; n++; } }
      tmp[y * W + x] = a / n;
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let a = 0, n = 0;
      for (let k = -R0; k <= R0; k++) { const yy = y + k; if (yy >= 0 && yy < H) { a += tmp[yy * W + x]; n++; } }
      bl[y * W + x] = a / n;
    }
    let flips = 0;
    for (let p = 0; p < N; p++) {
      if (Math.abs(sd[p]) > 5) continue;
      const want = bl[p] > 0 ? 1 : 0;
      if (want === m[p]) continue;
      const c = want ? flipIn(r[p]) : flipOut(r[p]);
      if (c < 0) continue;
      r[p] = c; m[p] = want; flips++;
    }
    return flips;
  }

  /** 1b. Stamp bespoke PixelLab pack-ice pressure ridges & snow dunes asymmetrically onto open SNOW clearings. */
  function stampSnowFeatureBlocks(r, W, H, mats, kit, sea, landmarks, padRows, chunkRows, isGauntlet) {
    const parts = new Map();
    for (const t of kit.index.tiles) if (t.block && (t.material === 'pressure_ridge' || t.material === 'snow_dune')) {
      if (!parts.has(t.block.id)) parts.set(t.block.id, { ...t.block, material: t.material, tiles: [] });
      parts.get(t.block.id).tiles.push(t);
    }
    const ridges = [...parts.values()].filter((b) => b.material === 'pressure_ridge');
    const dunes = [...parts.values()].filter((b) => b.material === 'snow_dune');
    const lmBoxes = landmarks.map((l) => ({ x0: l.x - 8, x1: l.x + l.w + 8, R0: padRows * 16 + l.y - l.h - 8, R1: padRows * 16 + l.y + 8 }));
    const rowsT = H / 16, colsT = W / 16;
    const used = new Uint8Array(rowsT * colsT);
    const lastIdRow = new Map();
    let n = 0;
    let lastRowAny = -99;
    for (let pr = padRows + 4; pr < padRows + chunkRows - 3; pr += 3) {
      if (pr - lastRowAny < 6) continue; // at most one stamped snow feature per 96 px band -> zero symmetrical side-by-side twins!
      const preferWest = ((n + (isGauntlet ? 1 : 0)) & 1) === 0;
      const iRange = preferWest ? [1, 2, 3, 4, 5, 11, 12, 13, 14] : [11, 12, 13, 14, 1, 2, 3, 4, 5];
      let placedRow = false;
      for (const i0 of iRange) {
        if (placedRow) break;
        const j0 = pr - padRows;
        const h = hash(i0, j0, isGauntlet ? 413 : 403);
        if (h >= 0.55) continue;
        const pool = hash(i0, j0, 405) < 0.52 ? ridges : dunes;
        if (!pool.length) continue;
        const b = pool[Math.floor(hash(i0, j0, 407) * pool.length)];
        if ((pr - (lastIdRow.get(b.id) ?? -99)) < 12) continue; // no duplicate shape within 192 px!
        if (i0 + b.cols > colsT - 1 || pr - b.rows + 1 < padRows + 1) continue;
        let ok = true;
        const bx0 = i0 * 16, bx1 = (i0 + b.cols) * 16;
        const bR0 = (pr - b.rows + 1) * 16, bR1 = (pr + 1) * 16;
        if (lmBoxes.some((l) => bx1 >= l.x0 && bx0 <= l.x1 && bR1 >= l.R0 && bR0 <= l.R1)) ok = false;
        for (let dy = 0; dy < b.rows && ok; dy++) for (let dx = 0; dx < b.cols && ok; dx++) {
          const rr = pr - dy, ii = i0 + dx;
          if (used[rr * colsT + ii] || tileMat(mats, ii * 16, rr * 16, padRows) !== SNOW) ok = false;
        }
        for (let Rr = bR0; Rr < bR1 && ok; Rr++) for (let x = bx0; x < bx1 && ok; x++) {
          const c = r[Rr * W + x];
          if (!isSnow(c) || c === SN[0] || c === SN[1] || sea.isSeaCode(c)) ok = false;
        }
        if (!ok) continue;
        for (const t of b.tiles) {
          const rr = pr - t.block.by, ii = i0 + t.block.bx;
          used[rr * colsT + ii] = 1;
          const codes = kit.tile(t.id);
          for (let ly = 0; ly < 16; ly++) for (let lx = 0; lx < 16; lx++) {
            const c = codes[(ly << 4) | lx];
            if (c !== SN[5]) r[(rr * 16 + 15 - ly) * W + ii * 16 + lx] = c;
          }
        }
        lastIdRow.set(b.id, pr);
        lastRowAny = pr;
        placedRow = true;
        n++;
      }
    }
    return n;
  }

  /** 1. Stamp bespoke PixelLab bare_ice crevasse blocks onto interior ICE regions and record deep crevasse cores. */
  function stampCrevasseBlocks(r, W, H, mats, kit, padRows, chunkRows, crevMask) {
    const parts = new Map();
    for (const t of kit.index.tiles) if (t.block && t.material === 'bare_ice') {
      if (!parts.has(t.block.id)) parts.set(t.block.id, { ...t.block, tiles: [] });
      parts.get(t.block.id).tiles.push(t);
    }
    const iceBlocks = [...parts.values()];
    const rowsT = H / 16, colsT = W / 16;
    const used = new Uint8Array(rowsT * colsT);
    let n = 0;
    for (let pr = padRows; pr < padRows + chunkRows; pr++) for (let i0 = 0; i0 < colsT; i0++) {
      const j0 = pr - padRows;
      if (hash(i0, j0, 301) >= 0.58) continue;
      if (tileMat(mats, i0 * 16, pr * 16, padRows) !== ICE) continue;
      const b = iceBlocks[Math.floor(hash(i0, j0, 303) * iceBlocks.length)];
      if (i0 + b.cols > colsT || pr - b.rows + 1 < padRows) continue;
      let ok = true;
      for (let dy = 0; dy < b.rows && ok; dy++) for (let dx = 0; dx < b.cols && ok; dx++) {
        const rr = pr - dy, ii = i0 + dx;
        if (used[rr * colsT + ii] || tileMat(mats, ii * 16, rr * 16, padRows) !== ICE) ok = false;
      }
      if (!ok) continue;
      for (const t of b.tiles) {
        const rr = pr - t.block.by, ii = i0 + t.block.bx;
        used[rr * colsT + ii] = 1;
        const codes = kit.tile(t.id);
        for (let ly = 0; ly < 16; ly++) for (let lx = 0; lx < 16; lx++) {
          const p = (rr * 16 + 15 - ly) * W + ii * 16 + lx;
          const c = codes[(ly << 4) | lx];
          r[p] = c;
          // Mark entire stamped crevasse block footprint (1 = block interior, 2 = deep sapphire, 3 = black abyss)
          crevMask[p] = c === K ? 3 : (c === BI[0] || c === BI[1]) ? 2 : 1;
        }
      }
      n++;
    }
    return n;
  }

  /** 2. Wind-scoured glacier-blue ice fields + bold long diagonal sapphire crevasse slashes (zero base-tile dot artifacts). */
  function glacierIcePass(r, W, H, mats, sea, crevMask, isGauntlet) {
    const N = W * H;
    const ice = new Uint8Array(N);
    for (let p = 0; p < N; p++) if (isIce(r[p]) || crevMask[p]) ice[p] = 1;
    const dGrow = distanceField(ice, W, H).map((d) => (d <= 2 ? 1 : 0));
    const dBack = distanceField(dGrow.map((v) => v ^ 1), W, H);
    for (let p = 0; p < N; p++) if (!ice[p] && dBack[p] > 2 && isSnow(r[p])) { ice[p] = 1; r[p] = BI[4]; }
    const flips = smoothMask(r, W, H, ice, 4, (c) => (isSnow(c) ? BI[4] : -1), (c) => (isIce(c) ? SN[5] : -1));

    const dIn = distanceField(ice.map((v) => v ^ 1), W, H);
    const at = (x, Rr) => (x < 0 || x >= W || Rr < 0 || Rr >= H ? 0 : ice[Rr * W + x]);

    const pNoise = (x, y, cell, salt) => {
      const xm = ((x % 64) + 64) % 64, ym = ((y % 64) + 64) % 64, g = 64 / cell;
      const fx = xm / cell, fy = ym / cell, x0 = Math.floor(fx) % g, y0 = Math.floor(fy) % g;
      const x1 = (x0 + 1) % g, y1 = (y0 + 1) % g, u = fx - Math.floor(fx), v = fy - Math.floor(fy);
      const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
      return (hash(x0, y0, salt) + (hash(x1, y0, salt) - hash(x0, y0, salt)) * su) * (1 - sv)
        + (hash(x0, y1, salt) + (hash(x1, y1, salt) - hash(x0, y1, salt)) * su) * sv;
    };

    const out = r.slice();
    let crevPx = 0;
    for (let Rr = 0; Rr < H; Rr++) for (let x = 0; x < W; x++) {
      const p = Rr * W + x;
      if (ice[p]) {
        const d = dIn[p];
        const shNW = !at(x, Rr + 1) || !at(x - 1, Rr) || !at(x - 1, Rr + 1) || !at(x, Rr + 2);
        const litSE = !at(x, Rr - 1) || !at(x + 1, Rr);
        const nIce = pNoise(x & 63, Rr & 63, 16, 531);

        // Long bold diagonal sapphire crevasses running across wind-scoured blue ice (64 px periodic!)
        const diagA = ((x * 0.62 + Rr * 0.78 + 2.8 * Math.sin(((Rr & 63) / 64) * Math.PI * 2)) % 64 + 64) % 64;
        const riftDist = diagA - 28;
        const inDeepIce = d > (isGauntlet ? 3.2 : 4.2);
        const riftOpen = inDeepIce && pNoise(x & 63, Rr & 63, 32, 541) > (isGauntlet ? 0.20 : 0.28);

        let c;
        if (crevMask[p] >= 2 && d > 2.2) {
          c = crevMask[p] === 3 ? K : BI[0];
          crevPx++;
        } else if (!crevMask[p] && riftOpen && riftDist > -2.6 && riftDist < 2.2) {
          // Bold dark diagonal sapphire crevasse (only outside stamped PixelLab crevasse blocks so they never cross!)
          if (riftDist < -1.4) c = BI[2];
          else if (riftDist < 0.1) c = K;
          else if (riftDist < 1.2) c = BI[0];
          else c = BI[1];
          crevPx++;
        } else if (!crevMask[p] && riftOpen && riftDist >= 2.2 && riftDist < 3.4) {
          c = BI[6];
        } else if (shNW) {
          c = d <= 1.2 ? BI[1] : BI[2];
        } else if (litSE) {
          c = BI[6];
        } else {
          // Smooth wind-scoured blue ice bands (no noisy blotches!)
          const scour = Math.sin(((x & 63) * 0.65 - (Rr & 63) * 0.45) * (Math.PI * 2 / 64) * 3);
          if (d <= 3.5) c = scour > 0.25 ? BI[5] : BI[4];
          else if (d <= 9.0) c = scour > 0.45 ? BI[4] : BI[3];
          else c = nIce > 0.52 ? BI[3] : BI[2];
        }
        out[p] = c;
      } else if (isSnow(r[p]) && !sea.isSeaCode(r[p])) {
        if (at(x, Rr - 1) || at(x + 1, Rr)) out[p] = SN[6];
        else if (at(x, Rr + 1) || at(x - 1, Rr)) out[p] = SN[3];
      }
    }
    r.set(out);
    return { flips, crevPx };
  }

  /** 3. Faceted dark arctic slate rock outcrops with crisp NW frosted bevels, stepped strata & 6 px hard SE shadows. */
  function slateRockPass(r, W, H, sea) {
    const N = W * H;
    const rock = new Uint8Array(N);
    for (let p = 0; p < N; p++) if (isRock(r[p])) rock[p] = 1;
    const dRock = distanceField(rock, W, H);
    const grown = dRock.map((d) => (d <= 3 ? 1 : 0));
    const dOut = distanceField(grown.map((v) => v ^ 1), W, H);
    for (let p = 0; p < N; p++) if (!rock[p] && dOut[p] > 3 && isSnow(r[p])) { r[p] = RK[2]; rock[p] = 1; }
    smoothMask(r, W, H, rock, 3, (c) => (isSnow(c) ? RK[2] : -1), (c) => (isRock(c) ? SN[5] : -1));

    const hgt = distanceField(rock.map((v) => v ^ 1), W, H);
    const hAt = (x, Rr) => (x < 0 || x >= W || Rr < 0 || Rr >= H ? 0 : Math.min(10, hgt[Rr * W + x]));
    const rAt = (x, Rr) => (x < 0 || x >= W || Rr < 0 || Rr >= H ? 0 : rock[Rr * W + x]);
    const out = r.slice();
    let shadow = 0;

    for (let Rr = 0; Rr < H; Rr++) for (let x = 0; x < W; x++) {
      const p = Rr * W + x;
      // Calm broad faceted slate crag ledges inside big rock walls (no noisy 32-px zipper stripes!)
      if (rock[p]) {
        const h = hAt(x, Rr);
        const g = (hAt(x + 1, Rr) - hAt(x - 1, Rr)) + (hAt(x, Rr - 1) - hAt(x, Rr + 1)); // >0 faces NW light
        const nwEdge = !rAt(x - 1, Rr) || !rAt(x, Rr + 1);
        const seEdge = !rAt(x + 1, Rr) || !rAt(x, Rr - 1);
        const y80 = (((Rr % 80) + 80) % 80);
        const crag = Math.sin((y80 / 80) * Math.PI * 2 + Math.cos((x / 48) * Math.PI * 2) * 1.4) * Math.cos((x / 36) * Math.PI * 2 + 0.5);
        if (seEdge) out[p] = K;
        else if (nwEdge) out[p] = RK[4];
        else if (g > 0.65) out[p] = RK[3];
        else if (g < -0.55) out[p] = RK[0];
        else if (h > 4.5 && crag > 0.55) out[p] = RK[3];
        else if (h > 4.5 && crag < -0.55) out[p] = RK[0];
        else out[p] = g > -0.15 ? RK[2] : RK[1];
      } else if (isSnow(r[p]) && !sea.isSeaCode(r[p])) {
        let hit = 0;
        for (let k = 1; k <= 6 && !hit; k++) if (rAt(x - k, Rr + k)) hit = k;
        if (hit) { out[p] = hit <= 4 ? SN[0] : SN[1]; shadow++; }
      }
    }
    r.set(out);
    return { shadow };
  }

  /** 4. Calm cool-ivory snowfields (V 0.80-0.85) with smooth 80-px-periodic wind-packed snow undulations. */
  function snowDunePass(r, W, H, sea, _landmarks, padRows, chunkId, _mats) {
    // 80 px divides 560, 1120, and 1680 exactly -> ZERO loop seam or segment-seam wave jump!
    if (chunkId === 'boss_arena_loop') return { dunes: 0 };
    for (let Rr = 0; Rr < H; Rr++) {
      const y80 = (((Rr - padRows * 16) % 80) + 80) % 80;
      const v = (y80 / 80) * Math.PI * 2;
      for (let x = 0; x < W; x++) {
        const c = r[Rr * W + x];
        if (c !== SN[5] && c !== SN[4] && c !== SN[3] && c !== SN[2]) continue;
        const u = ((x & 63) / 64) * Math.PI * 2;
        // Broad organic arctic snowdrifts (strictly 64x80 periodic -> zero seam jump & tight tile dedup!)
        const swell = Math.sin(v + 0.65 * Math.cos(u)) * (0.74 + 0.26 * Math.sin(u - v));
        r[Rr * W + x] = swell > -0.18 ? SN[5] : swell > -0.72 ? SN[4] : SN[3];
      }
    }
    return { dunes: 0 };
  }

  /**
   * 5. Frozen arctic sea lead:
   *    - Exact analytic smooth meandering sea banks (eliminating 16 px Wang staircase bumps while staying strictly inside [112, 158]!).
   *    - Bright pack-ice cliff rim (SN6 / BI5), 1 px crisp dark SH under-line, 3 px hard SH east shadow.
   *    - Drifting angular pack-ice floes & brash ice in sea-ramp codes (F1/F0/H2/SH -> 100% water agreement!).
   */
  function frozenSeaPass(r, W, H, sea, worldYOfR, chunkId) {
    const N = W * H;
    const water = new Uint8Array(N);
    // Clean organic shoreline matching the exact smooth 560-px-periodic central sea lead + subtle jagged pack-ice teeth!
    for (let Rr = 0; Rr < H; Rr++) {
      const wy = worldYOfR(Rr);
      const [wL, wR] = leadBoundsX(wy);
      for (let x = 0; x < W; x++) {
        const lx = x + ORIGIN_X;
        const p = Rr * W + x;
        if (lx >= S5_CREVASSE_MIN_X - 6 && lx <= S5_CREVASSE_MAX_X + 6) {
          const isW = lx >= wL && lx <= wR;
          water[p] = isW ? 1 : 0;
          if (isW) r[p] = CODE.DEEP;
          else if (sea.isSeaCode(r[p])) r[p] = SN[5];
        } else {
          water[p] = sea.isSeaCode(r[p]) ? 1 : 0;
        }
      }
    }

    const wAt = (x, Rr) => (x < 0 || x >= W || Rr < 0 || Rr >= H ? 0 : water[Rr * W + x]);
    const out = r.slice();
    let rims = 0, floes = 0;

    for (let Rr = 0; Rr < H; Rr++) for (let x = 0; x < W; x++) {
      const p = Rr * W + x;
      if (water[p]) {
        const adj = !wAt(x - 1, Rr) || !wAt(x + 1, Rr) || !wAt(x, Rr - 1) || !wAt(x, Rr + 1);
        const castSh = !wAt(x - 1, Rr + 1) || !wAt(x - 2, Rr + 1) || !wAt(x - 2, Rr + 2) || !wAt(x - 3, Rr + 2) || !wAt(x - 3, Rr + 1);
        if (adj) out[p] = S[0]; // crisp dark SH under-line hugging the pack-ice edge
        else if (castSh) out[p] = CODE.DEEP_SH;
        else out[p] = CODE.DEEP;
      } else if (isSnow(r[p]) || isIce(r[p])) {
        const adjW = wAt(x - 1, Rr) || wAt(x + 1, Rr) || wAt(x, Rr - 1) || wAt(x, Rr + 1);
        const adjW2 = wAt(x - 2, Rr) || wAt(x + 2, Rr) || wAt(x, Rr - 2) || wAt(x, Rr + 2);
        const adjW3 = wAt(x - 3, Rr) || wAt(x + 3, Rr);
        if (adjW) {
          const eastBank = wAt(x - 1, Rr) || wAt(x, Rr + 1);
          out[p] = eastBank ? SN[6] : BI[5]; // crisp bright pack-ice rim + glacier-blue vertical ice edge
          rims++;
        } else if (adjW2) {
          const eastBank = wAt(x - 2, Rr) || wAt(x, Rr + 2);
          out[p] = eastBank ? SN[5] : SN[6];
        } else if (adjW3 && wAt(x + 3, Rr)) {
          // Subtle pressure-ridge shadow line behind west pack-ice cornice
          out[p] = SN[4];
        }
      }
    }

    // Drifting angular pack-ice floes & brash ice inside the dark woven sea lead (strictly sea palette codes!)
    // Exact 560-px-periodic cadence shared across all chunks so central sea-lead tiles deduplicate 100%!
    const STEP = 56;
    for (let Rr = 12; Rr < H - 12; Rr += STEP) {
      const wy = worldYOfR(Rr);
      const wy560 = ((wy % 560) + 560) % 560;
      const slot = Math.floor(wy560 / STEP);
      if (hash(slot, 1, 881) < 0.18) continue;

      const cx = Math.round(leadCenterX(wy560) + (hash(slot, 2, 882) - 0.5) * 8) - ORIGIN_X;
      const radX = 3.6 + hash(slot, 3, 883) * 2.8;
      const radY = 3.0 + hash(slot, 4, 884) * 2.4;
      const rot = (hash(slot, 5, 885) - 0.5) * 1.2;
      const ca = Math.cos(rot), sa = Math.sin(rot);

      const insideFloe = (dx, dR) => {
        const u = (dx * ca + dR * sa) / radX;
        const v = (-dx * sa + dR * ca) / radY;
        const ang = Math.atan2(v, u);
        const wobble = 0.86 + 0.16 * Math.cos(ang * 3 + slot) + 0.1 * Math.sin(ang * 5 - slot);
        return Math.hypot(u, v) <= wobble;
      };

      let clear = true;
      for (let dR = -Math.ceil(radY) - 2; dR <= Math.ceil(radY) + 2 && clear; dR++) {
        for (let dx = -Math.ceil(radX) - 2; dx <= Math.ceil(radX) + 2 && clear; dx++) {
          if (!wAt(cx + dx, Rr + dR)) clear = false;
        }
      }
      if (!clear) continue;

      for (let dR = -Math.ceil(radY) - 2; dR <= Math.ceil(radY); dR++) {
        for (let dx = -Math.ceil(radX); dx <= Math.ceil(radX) + 2; dx++) {
          if (insideFloe(dx - 2, dR + 2) && !insideFloe(dx, dR) && wAt(cx + dx, Rr + dR)) {
            out[(Rr + dR) * W + (cx + dx)] = S[0];
          }
        }
      }
      for (let dR = -Math.ceil(radY) - 1; dR <= Math.ceil(radY) + 1; dR++) {
        for (let dx = -Math.ceil(radX) - 1; dx <= Math.ceil(radX) + 1; dx++) {
          if (!insideFloe(dx, dR)) continue;
          const x = cx + dx, yy = Rr + dR;
          if (!wAt(x, yy)) continue;
          const nw = !insideFloe(dx - 1, dR) || !insideFloe(dx, dR + 1);
          const se = !insideFloe(dx + 1, dR) || !insideFloe(dx, dR - 1);
          out[yy * W + x] = nw ? S[11] : se ? S[9] : S[10];
        }
      }
      for (let k = 0; k < 2; k++) {
        const bx = cx + Math.round((hash(slot, 10 + k, 890) - 0.5) * 12);
        const bR = Rr + Math.round((hash(slot, 20 + k, 891) - 0.5) * 14);
        if (wAt(bx, bR) && wAt(bx + 1, bR) && wAt(bx, bR - 1)) {
          out[bR * W + bx] = S[10];
          out[bR * W + bx + 1] = S[9];
          out[(bR - 1) * W + bx + 1] = S[0];
        }
      }
      floes++;
    }
    r.set(out);
    return { rims, floes };
  }

  /** Helper: stamp a socketed warm amber beacon lamp (AM1/AM2/AM3/AM4 inside dark iron frame) safely on solid land. */
  function paintBeacon(r, W, H, sea, px, R, big = false) {
    const put = (x, yy, c) => {
      if (x < 0 || x >= W || yy < 0 || yy >= H) return;
      if (sea.isSeaCode(r[yy * W + x])) return;
      r[yy * W + x] = c;
    };
    if (big) {
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        if (Math.abs(dx) === 2 && Math.abs(dy) === 2) continue;
        put(px + dx, R + dy, (dx === 2 || dy === -2) ? K : BN[0]);
      }
      for (const [ox, oy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(px + ox, R + oy, AM[1]);
      for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) put(px + ox, R + oy, AM[3]);
      put(px, R, AM[4]);
    } else {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) put(px + dx, R + dy, AM[2]);
      put(px, R, AM[4]);
      put(px + 2, R, K); put(px, R - 2, K);
    }
  }

  /** 6a. Natural shelves (Seg 0-4): bridgehead piers + half-buried dark-slate concrete bunkers with amber beacons. */
  function buriedBunkersAndPiersPass(r, W, H, sea, worldYOfR, landmarks, padRows, isGauntlet) {
    let painted = 0;
    const putLand = (px, R, code) => {
      if (px < 0 || px >= W || R < 0 || R >= H) return;
      if (sea.isSeaCode(r[R * W + px])) return;
      r[R * W + px] = code;
      painted++;
    };

    // Bridgehead abutments aligned to Sector5ArcticField's exact bridge center (`crevasseCenterX(by) ± 27`)!
    if (!isGauntlet) for (let R = 0; R < H; R++) {
      const wy = worldYOfR(R);
      const wyMod = ((wy % LOOP_H) + LOOP_H) % LOOP_H;
      for (const by of BRIDGE_SLOTS_Y) {
        const dy = wyMod - by;
        if (Math.abs(dy) > 15) continue;
        const bcx = Math.round(crevasseCenterX(by));
        const [wL, wR] = leadBoundsX(wy);
        const banks = [
          { x0: bcx - 34, x1: Math.floor(wL) - 1 },
          { x0: Math.ceil(wR) + 1, x1: bcx + 34 },
        ];
        for (const b of banks) {
          for (let lx = b.x0; lx <= b.x1; lx++) {
            const px = lx - ORIGIN_X;
            if (px < 0 || px >= W || sea.isSeaCode(r[R * W + px])) continue;
            const dN = 14 - dy, dS = dy + 14;
            const dW = lx - b.x0, dE = b.x1 - lx;
            if (Math.abs(dy) <= 13) {
              if (dS <= 0 || dE <= 0) putLand(px, R, K);
              else if (dS === 1 || dE === 1) putLand(px, R, BN[0]);
              else if (dN <= 1 || dW <= 1) putLand(px, R, BN[4]);
              else if (Math.abs(dy) <= 4 && (lx & 3) === 0) putLand(px, R, BN[1]);
              else putLand(px, R, BN[2]);
            }
          }
          if (Math.abs(dy) === 10) {
            const bx = (b.x0 < bcx ? b.x0 + 4 : b.x1 - 4) - ORIGIN_X;
            paintBeacon(r, W, H, sea, bx, R, false);
          }
        }
      }
    }

    // Half-buried dark-slate concrete bunkers with snow drifts & amber beacons
    const lmBoxes = landmarks.map((l) => ({ x0: l.x - 10, x1: l.x + l.w + 10, R0: padRows * 16 + l.y - l.h - 10, R1: padRows * 16 + l.y + 10 }));
    const bunkerRows = isGauntlet
      ? [160, 320, 480, 720, 880]
      : [160, 480, 640, 960, 1120, 1360, 1520];
    let bunkers = 0;

    for (let bi = 0; bi < bunkerRows.length; bi++) {
      const targetWy = bunkerRows[bi];
      const R0 = Math.round(targetWy + padRows * 16);
      if (R0 < 24 || R0 >= H - 24) continue;
      const onWest = ((bi + (isGauntlet ? 1 : 0)) & 1) === 0;
      const bw = 30;
      const bh = 24;
      const bx0 = (onWest ? (bi % 2 === 0 ? 31 : 47) : (bi % 2 === 0 ? 191 : 207)) - ORIGIN_X;
      const bx1 = bx0 + bw;
      const bR0 = R0 - Math.floor(bh / 2);
      const bR1 = bR0 + bh;

      if (lmBoxes.some((b) => bx1 >= b.x0 && bx0 <= b.x1 && bR1 >= b.R0 && bR0 <= b.R1)) continue;

      // 6 px hard lower-right cast shadow
      for (let R = bR0 - 6; R <= bR1; R++) for (let px = bx0; px <= bx1 + 6; px++) {
        if (px >= bx0 && px <= bx1 && R >= bR0 && R <= bR1) continue;
        if (px < 0 || px >= W || R < 0 || R >= H) continue;
        const c = r[R * W + px];
        if (sea.isSeaCode(c)) continue;
        let hit = 0;
        for (let k = 1; k <= 6 && !hit; k++) {
          if (px - k >= bx0 && px - k <= bx1 && R + k >= bR0 && R + k <= bR1) hit = k;
        }
        if (hit) {
          if (isSnow(c)) r[R * W + px] = hit <= 4 ? SN[0] : SN[1];
          else if (isIce(c)) r[R * W + px] = BI[1];
        }
      }

      // Dark-slate bunker roof half-buried by NW snowdrift + amber heat vent + amber beacons
      for (let R = bR0; R <= bR1; R++) for (let px = bx0; px <= bx1; px++) {
        const lx = px - bx0, ly = R - bR0;
        const isVent = lx >= 8 && lx <= bw - 8 && ly >= 6 && ly <= 12;
        const snowBuried = (lx + (bh - ly) * 1.15) < (isGauntlet ? 13 : 15) + Math.sin(lx * 0.4) * 1.8;
        if (snowBuried) {
          const edge = (lx + (bh - ly) * 1.15) > (isGauntlet ? 11.2 : 13.2);
          putLand(px, R, edge ? SN[6] : (lx + (bh - ly) < 7 ? SN[4] : SN[5]));
          continue;
        }
        if (lx === bw || ly === 0) putLand(px, R, K);
        else if (lx === bw - 1 || ly === 1) putLand(px, R, BN[0]);
        else if (lx === 0 || ly === bh) putLand(px, R, BN[4]);
        else if (lx === 1 || ly === bh - 1) putLand(px, R, BN[3]);
        else if (isVent) {
          if (lx === 8 || lx === bw - 8 || ly === 6 || ly === 12) putLand(px, R, BN[0]);
          else putLand(px, R, (ly & 1) === 0 ? AM[0] : AM[1]);
        } else {
          const joint = lx === Math.floor(bw / 2) || ly === Math.floor(bh / 2);
          putLand(px, R, joint ? BN[1] : BN[2]);
        }
      }
      paintBeacon(r, W, H, sea, bx1 - 5, bR0 + 5, true);
      paintBeacon(r, W, H, sea, bx1 - 5, bR1 - 4, false);
      bunkers++;
    }
    return { painted, bunkers };
  }

  /**
   * 6b. Fortified Cryo-Citadel Staging Decks (Seg 5-6) & Boss Ice-Base Arena (Seg 7).
   *    - Seg 5-6: 5 varied asymmetric armored staging bays over 560 px ([30..98] & [172..240]) — alternating
   *      de-icing amber heat grates, blast doors, snow-drifted bunker casemates, and cryo conduits!
   *    - Seg 7: Heavy dark-slate outer fortress bastions (< 32 / > 238) framing a BRIGHT frosted-concrete
   *      Cryo-Carrier Launch Apron ([38..102] & [168..238]) so the dark-navy Cryo-Carrier pops dramatically!
   */
  function citadelPadsPass(r, W, H, sea, worldYOfR, isBoss) {
    let painted = 0;
    const putLand = (px, R, code) => {
      if (px < 0 || px >= W || R < 0 || R >= H) return;
      if (sea.isSeaCode(r[R * W + px])) return;
      r[R * W + px] = code;
      painted++;
    };

    for (let R = 0; R < H; R++) {
      const wy = worldYOfR(R);
      const wyi = Math.floor(wy);
      const wy560 = ((wyi % 560) + 560) % 560;
      const bayIdx = Math.floor(wy560 / 112); // 0..4
      const padModY = wy560 - bayIdx * 112;

      for (let lx = 0; lx < 270; lx++) {
        const px = lx - ORIGIN_X;
        if (px < 0 || px >= W || sea.isSeaCode(r[R * W + px])) continue;

        if (isBoss) {
          // ── BOSS ARENA: Outer dark-slate fortified ramparts (< 24 or > 246, exact 80-px cadence, crisp framing around 224-px boss!) ──
          const mod80 = wy560 % 80;
          if (lx < 24 || lx > 246) {
            const dInner = lx < 24 ? 24 - lx : lx - 246;
            const inCasemate = mod80 >= 14 && mod80 <= 64 && dInner >= 5 && dInner <= 18;
            if (dInner <= 1) putLand(px, R, lx < 24 ? K : BN[4]);
            else if (dInner <= 3) putLand(px, R, lx < 24 ? BN[0] : BN[3]);
            else if (inCasemate) {
              if (mod80 === 14 || dInner === 5) putLand(px, R, K);
              else if (mod80 === 64 || dInner === 18) putLand(px, R, BN[3]);
              else if (mod80 >= 30 && mod80 <= 48 && dInner >= 9 && dInner <= 15) putLand(px, R, (mod80 & 1) ? AM[0] : BN[0]);
              else putLand(px, R, BN[2]);
            } else {
              putLand(px, R, (mod80 === 0) ? BN[0] : BN[1]);
            }
            continue;
          }
          // Hard 5 px cast shadow from west fortress bastion onto bright launch apron
          if (lx >= 24 && lx <= 29) {
            putLand(px, R, lx <= 27 ? SN[0] : SN[1]);
            continue;
          }
          // ── BOSS ARENA: Bright frost-swept Cryo-Carrier Launch Apron ([30..104] & [166..246]) ──
          const inW = lx >= 30 && lx <= 104;
          const inE = lx >= 166 && lx <= 246;
          if (inW || inE) {
            const ax = inW ? lx - 30 : lx - 166;
            const modX = ax % 32;
            // Tread guide rail channels aligned DIRECTLY under the 224-px v0.8 Cryo-Carrier's real treads (x ~ 42..58 & 212..228)!
            const inRail = (lx >= 42 && lx <= 58) || (lx >= 212 && lx <= 228);
            if (inRail) {
              const rx = lx < 135 ? lx - 42 : lx - 212;
              if (rx === 0 || rx === 16) putLand(px, R, BN[1]);
              else if (rx === 1 || rx === 15) putLand(px, R, SN[6]);
              else if ((mod80 & 7) < 2) putLand(px, R, BN[2]);
              else putLand(px, R, BN[4]);
              continue;
            }
            if ((inW && lx >= 102) || (inE && lx <= 168)) {
              putLand(px, R, inW ? (lx === 104 ? K : BN[1]) : (lx === 166 ? BN[4] : BN[3]));
              continue;
            }
            // Inner frost-rimmed deck panels ([68..92] & [178..202]): alternate louvered cryo-vent & armored hatch across the 7 bays
            const arenaBay = Math.floor(wy560 / 80);
            const inPanel = ((inW && lx >= 68 && lx <= 92) || (inE && lx >= 178 && lx <= 202)) && mod80 >= 28 && mod80 <= 50;
            if (inPanel) {
              const pxL = inW ? lx - 68 : lx - 178; // 0..24
              const pyL = mod80 - 28; // 0..22
              const isHatch = ((arenaBay + (inW ? 0 : 1)) & 1) === 1;
              if (pyL === 0 || pyL === 22 || pxL === 0 || pxL === 24) putLand(px, R, BN[2]);
              else if (isHatch) {
                if (pyL === 21 || pxL === 1) putLand(px, R, SN[6]);
                else if (pxL === 12) putLand(px, R, BN[2]);
                else if (pyL >= 9 && pyL <= 13 && pxL >= 10 && pxL <= 14) putLand(px, R, pyL === 11 ? AM[2] : BN[1]);
                else putLand(px, R, (pxL + pyL) < 12 ? SN[5] : SN[4]);
              } else {
                putLand(px, R, (mod80 % 4) < 2 ? BN[3] : BN[4]);
              }
              continue;
            }
            if (modX === 0 || mod80 === 0) putLand(px, R, BN[2]);
            else if (modX === 1 || mod80 === 79) putLand(px, R, SN[6]);
            else {
              const streak = Math.sin((lx * 2 * Math.PI) / 64 - (mod80 * 2 * Math.PI) / 80);
              putLand(px, R, streak > 0.35 ? SN[5] : streak > -0.25 ? SN[4] : BN[4]);
            }
            continue;
          }
          continue;
        }

        // ── SEG 5-6 CRYO-CITADEL ARMORED STAGING PADS ([30..98] & [172..240]) ──
        const inL = lx >= 30 && lx <= 98;
        const inR = lx >= 172 && lx <= 240;
        // Hard 5 px lower-right cast shadow east of each raised pad onto the snow
        if ((lx >= 99 && lx <= 103) || (lx >= 241 && lx <= 245)) {
          if (isSnow(r[R * W + px])) putLand(px, R, lx <= (lx < 135 ? 101 : 243) ? SN[0] : SN[1]);
          continue;
        }
        if (!inL && !inR) continue;
        const padX = inL ? lx - 30 : lx - 172; // 0..68

        if (padX === 0) { putLand(px, R, BN[4]); continue; }
        if (padX === 1) { putLand(px, R, BN[3]); continue; }
        if (padX === 68) { putLand(px, R, K); continue; }
        if (padX === 67) { putLand(px, R, BN[0]); continue; }

        // Vertical recessed sapphire cryo conduit along inner edge facing the frozen sea lead
        const conduitX = inL ? padX >= 56 && padX <= 62 : padX >= 6 && padX <= 12;
        if (conduitX) {
          const cx = inL ? padX - 56 : padX - 6;
          if (cx === 0 || cx === 6) putLand(px, R, BN[0]);
          else if ((Math.floor(wy560 / 14) & 1) === 0 && cx >= 2 && cx <= 4) putLand(px, R, BI[3]);
          else putLand(px, R, BI[1]);
          continue;
        }

        // Vary bay architecture across the 5 bays (0..4) & left/right sides so the fortress never looks stamp-repeated!
        const bayStyle = (bayIdx + (inL ? 0 : 2)) % 3;
        const bayX0 = inL ? 10 : 20, bayX1 = inL ? 48 : 58;

        if (bayStyle === 0 || bayStyle === 2) {
          // Warm recessed de-icing heat grate (padModY in [14..36])
          if (padModY >= 14 && padModY <= 36 && padX >= bayX0 && padX <= bayX1) {
            if (padX === bayX0 || padX === bayX1 || padModY === 14 || padModY === 36) putLand(px, R, BN[0]);
            else if (padX === bayX0 + 1 || padModY === 35) putLand(px, R, BN[3]);
            else {
              const louver = (wy560 % 4) < 2;
              putLand(px, R, louver ? BN[0] : (padX > bayX0 + 4 && padX < bayX1 - 4 ? AM[1] : AM[0]));
            }
            continue;
          }
        }
        if (bayStyle === 0 || bayStyle === 1) {
          // Heavy armored blast doors (padModY in [54..94])
          if (padModY >= 54 && padModY <= 94 && padX >= bayX0 && padX <= bayX1) {
            const midX = Math.floor((bayX0 + bayX1) / 2);
            if (padX <= bayX0 + 1 || padX >= bayX1 - 1 || padModY <= 55 || padModY >= 93) putLand(px, R, BN[0]);
            else if (Math.abs(padX - midX) <= 1) putLand(px, R, K);
            else if (Math.abs(padX - midX) <= 5 && Math.abs(padModY - 74) <= 3) putLand(px, R, Math.abs(padModY - 74) <= 1 ? AM[2] : BN[3]);
            else {
              const rib = ((padX + (padX < midX ? wy560 : -wy560)) & 15) < 3;
              putLand(px, R, rib ? BN[3] : BN[2]);
            }
            continue;
          }
        }
        if (bayStyle === 1) {
          // Snow-drifted raised armored casemate roof in lower bay (padModY in [12..42])
          if (padModY >= 12 && padModY <= 42 && padX >= bayX0 && padX <= bayX1) {
            const lxB = padX - bayX0, lyB = padModY - 12;
            const driftCurve = lxB + (30 - lyB) * 1.1 + Math.sin(lxB * 0.35) * 2.0;
            if (driftCurve < 16) putLand(px, R, driftCurve > 14 ? SN[6] : SN[5]);
            else if (padX === bayX1 || padModY === 12) putLand(px, R, K);
            else if (padX === bayX1 - 1 || padModY === 13) putLand(px, R, BN[0]);
            else if (padX === bayX0 || padModY === 42) putLand(px, R, BN[4]);
            else if (lxB >= 14 && lxB <= 28 && lyB >= 8 && lyB <= 16) putLand(px, R, (lyB & 1) ? AM[0] : BN[0]);
            else putLand(px, R, (lxB === 19 || lyB === 15) ? BN[1] : BN[2]);
            continue;
          }
        }
        if (bayStyle === 2) {
          // Frosted helipad / supply staging ring in upper bay (padModY in [52..96])
          const cxB = Math.floor((bayX0 + bayX1) / 2), cyB = 74;
          const d = Math.hypot(padX - cxB, padModY - cyB);
          if (d >= 11.5 && d <= 14.0) { putLand(px, R, padX < cxB || padModY > cyB ? BN[4] : BN[0]); continue; }
          if (d < 11.5) { putLand(px, R, (Math.abs(padX - cxB) <= 1 && Math.abs(padModY - cyB) <= 5) ? AM[2] : BN[1]); continue; }
        }

        // Deck slabs (exact 16 px tile alignment!) + smooth curved snowdrifts banking up over outer NW curb
        const slabX = padX % 32, slabY = padModY % 16;
        const snowDepth = 4 + 3.5 * Math.sin((padModY * Math.PI * 2) / 112);
        if (padX < snowDepth) {
          putLand(px, R, padX > snowDepth - 1.4 ? SN[6] : SN[5]);
        } else if (slabX === 0 || slabY === 0) putLand(px, R, BN[1]);
        else if (slabX === 1 || slabY === 15) putLand(px, R, BN[3]);
        else putLand(px, R, BN[2]);
      }

      // Prominent socketed warm amber guidance beacons on fortress walls & staging pad corners!
      if (isBoss && (wy560 % 80) === 40) {
        paintBeacon(r, W, H, sea, 16 - ORIGIN_X, R, true);
        paintBeacon(r, W, H, sea, 254 - ORIGIN_X, R, true);
        paintBeacon(r, W, H, sea, 98 - ORIGIN_X, R, true);
        paintBeacon(r, W, H, sea, 172 - ORIGIN_X, R, true);
      } else if (!isBoss && padModY === 45) {
        paintBeacon(r, W, H, sea, 86 - ORIGIN_X, R, true);
        paintBeacon(r, W, H, sea, 184 - ORIGIN_X, R, true);
        paintBeacon(r, W, H, sea, 38 - ORIGIN_X, R, true);
        paintBeacon(r, W, H, sea, 232 - ORIGIN_X, R, true);
      }
    }
    return { painted };
  }

  /** 6c. Armored Perimeter Gate Overlay (`citadel_gate` / `arena_gate`, 6 rows = 96 px, full edge-to-edge flanks). */
  function paintGateOverlay(r, W, H, sea, padRows, isArenaGate) {
    let painted = 0;
    const r0 = padRows * 16 + 8;
    const r1 = padRows * 16 + 84;
    for (let R = r0; R <= r1; R++) {
      const ly = R - r0;
      for (const [x0, x1] of [[0, 102], [168, 269]]) {
        for (let lx = x0; lx <= x1; lx++) {
          const px = lx - ORIGIN_X;
          if (px < 0 || px >= W) continue;
          const isOuter = lx < 26 || lx > 244;
          const dW = lx - x0, dE = x1 - lx, dS = ly, dN = (r1 - r0) - ly;
          let c;
          if (dS === 0 || (x1 === 102 && dE === 0)) c = K;
          else if (dS <= 2 || (x1 === 102 && dE <= 2)) c = BN[0];
          else if (dN <= 1 || (x0 === 168 && dW <= 1)) c = BN[4];
          else if (isOuter) {
            // Heavy outer dark-slate retaining buttress anchoring the fortress wall into the outer cliffs
            if (lx === 25 || lx === 245) c = BN[0];
            else if (lx === 24 || lx === 246) c = BN[4];
            else if (ly >= 26 && ly <= 50) c = (ly === 26 || ly === 50) ? K : ((ly & 3) === 0 ? BN[0] : BN[1]);
            else if (ly > 67 - 4 * Math.sin(lx * 0.16) - 2 * Math.cos(lx * 0.37)) c = ly < 69 - 4 * Math.sin(lx * 0.16) - 2 * Math.cos(lx * 0.37) ? SN[6] : SN[5];
            else c = (lx % 16 === 0) ? BN[0] : BN[1];
          } else if (ly >= 26 && ly <= 50) {
            if (ly === 26 || ly === 50) c = BN[0];
            else if (ly === 49) c = BN[4];
            else if (ly >= 35 && ly <= 41 && ((lx % 16) >= 4 && (lx % 16) <= 11)) c = (ly === 38 ? AM[3] : AM[1]);
            else c = isArenaGate ? BN[3] : BN[1];
          } else if (ly > 69 - 4.5 * Math.sin(lx * 0.14) - 2 * Math.cos(lx * 0.31)) {
            c = ly < 70.5 - 4.5 * Math.sin(lx * 0.14) - 2 * Math.cos(lx * 0.31) ? SN[6] : SN[5];
          } else {
            c = (lx % 16 === 0) ? BN[1] : (isArenaGate ? BN[4] : BN[2]);
          }
          r[R * W + px] = c;
          painted++;
        }
      }
    }
    for (const bx of [14, 32, 96, 174, 238, 256]) {
      paintBeacon(r, W, H, sea, bx - ORIGIN_X, r0 + 18, true);
      paintBeacon(r, W, H, sea, bx - ORIGIN_X, r1 - 16, true);
    }
    return { painted };
  }
}
