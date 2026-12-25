// Core Sector 5 ("Frozen Sea", sec_5_frostbound_perimeter) stage tile config (Wave 8 task q2).
// Distinct Frozen Sea identity — NOT Classic 9's snow sheet + crevasse blobs + dark rock:
//   - Dominant dark mass: deep dark arctic woven sea spanning the entire 270 px playfield.
//     Central lead x in [112..158] uses animated `sea` ramp (waterCodes -> 100% water agreement with Sector5ArcticField);
//     flanking open-water leads between pack-ice floes use matched dark woven arctic black-ice/sea codes (DK0..DK4,
//     non-waterCodes -> 100% solid agreement at every enemy spawn, path point, and Cryo-Carrier tread!).
//   - Pack-ice floes of many sizes drifting apart & jammed together: chamfered angular polygonal plates (ZERO 45-deg
//     staircases) with calm snow tops (PixelLab `snow_calm`), solid 2 px crisp frost rims (NO dotted 1 px rims),
//     thin sapphire blue-ice vertical edge bevels, and a 3-4 px hard shadow line cast onto the dark water.
//   - Pressure ridges where plates collide (PixelLab `pressure_ew`/`pressure_diag` upturned ice blocks + hard shadows).
//   - Sculpted tabular/faceted icebergs with bright lit NW faces & deep sapphire SE cliffs (PixelLab `iceberg_strata` +
//     `iceberg_tabular`/`iceberg_spire` landmarks) — ZERO Classic 9 grey rock walls!
//   - East-west cross features every ~1.5 screens (wide open black-water leads, colliding pressure-ridge belts,
//     iceberg straits, and E-W steel gantries on the fortified base).
//   - Fortified ice-base structures ONLY where Sector5ArcticField has structures (bridgeheads at BRIDGE_SLOTS_Y,
//     Seg 5-6 armored sea-base docks on [30..98]/[172..240], and Seg 7 dark-slate Cryo-Carrier berth).
// Build: `node tools/tilegen/stage/build.mjs core_s5 [--preview <dir>] [--check]`.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  S5_CREVASSE_MAX_X,
  S5_CREVASSE_MIN_X,
  crevasseCenterX,
} from '../../../../src/render/terrain/sector5Arctic.ts';
import { ORIGIN_X } from '../../../../src/render/terrain/stageTiles/geometry.ts';
import { readPng } from '../../../gfx/png.mjs';
import { concreteSlab, quadUpper, seaQuay } from '../coded.mjs';
import { hash } from '../lattice.mjs';
import { placeLandmarks } from '../landmarks.mjs';
import { loadNb3BiomeTexture, pickNb3Index } from '../nb3_biome_tiles.mjs';
import { CODE, PAT, distanceField, rolesFromRamp } from '../sea.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

export const mode = 'core';
export const stage = 'core_s5';
export const sectorId = 'sec_5_frostbound_perimeter';
export const palette = { file: 'assets/palettes/core_s5.json', order: ['sea', 'ice', 'fort'] };

/** Lattice materials (ids = index). */
export const materials = ['SEA', 'FLOE', 'RIDGE', 'BERG', 'BUNKER'];
const [SEA, FLOE, RIDGE, BERG, BUNKER] = materials.map((_, i) => i);

const K_WATER = 0;
const K_SNOW = 13;
const K_CONCRETE = 4;
const T = 16;

// ── World-periodic central frozen sea lead strictly inside [112, 158] (560 px divides 1680 = 4 x 420 exact!) ──
const LOOP_H = 105 * T; // 1680 px
const BRIDGE_SLOTS_Y = [390, 810, 1230, 1650];

/** Smooth 560-px-periodic central sea lead centerline (divides 1680 & 1120 exact -> seamless seams!). */
export function leadCenterX(wy) {
  const a = (wy / 560) * Math.PI * 2;
  return 135 + 4.2 * Math.sin(a) + 1.8 * Math.sin(a * 2 + 0.7);
}

/** Smooth 560-px-periodic central sea lead half-width ([11.8..13.8] px, strictly inside [112..158], keeping [132..138] 100% water). */
export function leadHalfWidth(wy) {
  const a = (wy / 560) * Math.PI * 2;
  return 12.8 + 1.0 * Math.sin(a + 0.5);
}

export function leadBoundsX(wy) {
  const wy560 = ((wy % 560) + 560) % 560;
  const cx = leadCenterX(wy560);
  const hw = leadHalfWidth(wy560);
  // Smooth organic angular shore facets (low-frequency chamfered bends, zero 1 px sawtooth jitter!)
  const bendL = Math.sin((wy560 / 560) * Math.PI * 2 * 7) * 1.4 + Math.cos((wy560 / 560) * Math.PI * 2 * 11) * 0.8;
  const bendR = Math.sin((wy560 / 560) * Math.PI * 2 * 6 + 1.3) * 1.4 + Math.cos((wy560 / 560) * Math.PI * 2 * 10) * 0.8;
  return [
    Math.max(S5_CREVASSE_MIN_X + 1, cx - hw + bendL),
    Math.min(S5_CREVASSE_MAX_X - 1, cx + hw + bendR),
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

/** Exact fixed-segment scroll_ground spawns from src/content/sectors/sector5.ts (bodyHalfW = ceil(opaqueW/2)). */
const S5_SEG0_GROUND_SPAWNS = [
  { id: 'seg0_radar_w1', x: 62.1, wy: 397, halfW: 26, bodyHalfW: 19, halfH: 36 },
  { id: 'seg0_hangar_e1', x: 207.9, wy: 406, halfW: 36, bodyHalfW: 28, halfH: 33 },
  { id: 'seg0_depot_w1', x: 59.4, wy: 495, halfW: 29, bodyHalfW: 21, halfH: 27 },
  { id: 'seg0_turret_e1', x: 199.8, wy: 615, halfW: 28, bodyHalfW: 18, halfH: 27 },
  { id: 'seg0_radar_e2', x: 205.2, wy: 769, halfW: 26, bodyHalfW: 19, halfH: 36 },
  { id: 'seg0_turret_w2', x: 67.5, wy: 875, halfW: 28, bodyHalfW: 18, halfH: 27 },
  { id: 'seg0_turret_e3', x: 199.8, wy: 987, halfW: 28, bodyHalfW: 18, halfH: 27 },
];

const S5_SEG2_GROUND_SPAWNS = [
  { id: 'seg2_radar_e1', x: 205.2, wy: 397, halfW: 26, bodyHalfW: 19, halfH: 36 },
  { id: 'seg2_landship_w1', x: 64.8, wy: 406, halfW: 36, bodyHalfW: 28, halfH: 41 },
  { id: 'seg2_depot_e1', x: 210.6, wy: 490, halfW: 29, bodyHalfW: 21, halfH: 27 },
  { id: 'seg2_turret_e1', x: 194.4, wy: 620, halfW: 28, bodyHalfW: 18, halfH: 27 },
  { id: 'seg2_depot_w1', x: 59.4, wy: 657, halfW: 29, bodyHalfW: 21, halfH: 27 },
  { id: 'seg2_depot_w2', x: 75.6, wy: 690, halfW: 29, bodyHalfW: 21, halfH: 27 },
  { id: 'seg2_radar_w2', x: 67.5, wy: 810, halfW: 26, bodyHalfW: 19, halfH: 36 },
  { id: 'seg2_turret_e2', x: 202.5, wy: 917, halfW: 28, bodyHalfW: 18, halfH: 27 },
  { id: 'seg2_turret_w3', x: 64.8, wy: 1089, halfW: 28, bodyHalfW: 18, halfH: 27 },
];

const S5_SEG4_GROUND_SPAWNS = [
  { id: 'seg4_radar_w1', x: 64.8, wy: 397, halfW: 26, bodyHalfW: 19, halfH: 36 },
  { id: 'seg4_hangar_e1', x: 205.2, wy: 407, halfW: 36, bodyHalfW: 28, halfH: 33 },
  { id: 'seg4_depot_e1', x: 199.8, wy: 453, halfW: 29, bodyHalfW: 21, halfH: 27 },
  { id: 'seg4_depot_w1', x: 62.1, wy: 565, halfW: 29, bodyHalfW: 21, halfH: 27 },
  { id: 'seg4_turret_e1', x: 202.5, wy: 603, halfW: 28, bodyHalfW: 18, halfH: 27 },
  { id: 'seg4_radar_w2', x: 70.2, wy: 719, halfW: 26, bodyHalfW: 19, halfH: 36 },
  { id: 'seg4_turret_e2', x: 199.8, wy: 953, halfW: 28, bodyHalfW: 18, halfH: 27 },
  { id: 'seg4_radar_w3', x: 67.5, wy: 999, halfW: 26, bodyHalfW: 19, halfH: 36 },
];

const S5_SEG6_GROUND_SPAWNS = [
  { id: 'seg6_radar_w1', x: 64.8, wy: 397, halfW: 26, bodyHalfW: 19, halfH: 36 },
  { id: 'seg6_landship_e1', x: 205.2, wy: 402, halfW: 36, bodyHalfW: 28, halfH: 41 },
  { id: 'seg6_turret_w1', x: 75.6, wy: 448, halfW: 28, bodyHalfW: 18, halfH: 27 },
  { id: 'seg6_depot_e1', x: 210.6, wy: 480, halfW: 29, bodyHalfW: 21, halfH: 27 },
  { id: 'seg6_turret_e1', x: 194.4, wy: 572, halfW: 28, bodyHalfW: 18, halfH: 27 },
  { id: 'seg6_radar_w2', x: 64.8, wy: 738, halfW: 26, bodyHalfW: 19, halfH: 36 },
  { id: 'seg6_turret_e2', x: 199.8, wy: 905, halfW: 28, bodyHalfW: 18, halfH: 27 },
];

/** Keep landmarks strictly clear of central sea lead, bridge spans, and EVERY S5 ground enemy spawn footprint. */
function landmarkExclusions(rows, extra = [], opts = {}) {
  const { extraSpawns = [], laneX = [58, 76, 194, 212] } = opts;
  const out = [...extra];
  const H = rows * T;
  for (const by of BRIDGE_SLOTS_Y) {
    if (by < H) {
      out.push({ id: 'bridge_w', x: 102, y: by });
      out.push({ id: 'bridge_e', x: 168, y: by });
    }
  }
  for (let y = 12; y < H; y += 24) {
    for (let idx = 0; idx < laneX.length; idx++) {
      out.push({ id: `spawn_lane_${idx}`, x: laneX[idx], y });
    }
  }
  for (const sp of extraSpawns) {
    out.push({ id: sp.id, x: sp.x, y: ((sp.wy % H) + H) % H });
  }
  return out;
}

/** Rectangular avoid-bands around ground-structure visual boxes modulo the loop height (wrap-safe). */
function buildGroundAvoidBands(spawns, loopH, pad = 4) {
  const bands = [];
  for (const sp of spawns) {
    const x0 = Math.max(0, Math.floor(sp.x - sp.halfW - pad));
    const x1 = Math.min(270, Math.ceil(sp.x + sp.halfW + pad));
    const wyMod = ((sp.wy % loopH) + loopH) % loopH;
    const rawY0 = Math.floor(wyMod - sp.halfH - pad);
    const rawY1 = Math.ceil(wyMod + sp.halfH + pad);
    if (rawY0 < 0) {
      bands.push({ x0, x1, y0: 0, y1: rawY1 });
      bands.push({ x0, x1, y0: loopH + rawY0, y1: loopH });
    } else if (rawY1 > loopH) {
      bands.push({ x0, x1, y0: rawY0, y1: loopH });
      bands.push({ x0, x1, y0: 0, y1: rawY1 - loopH });
    } else {
      bands.push({ x0, x1, y0: rawY0, y1: rawY1 });
    }
  }
  return bands;
}

/** Full-height X-corridor avoid-bands for segments entered at arbitrary world scroll (seg2, seg4, seg6).
 * Uses exact opaque body half-width (`bodyHalfW`) so landmarks stay 100% clear of enemy hulls at every scroll offset
 * while outer-flank landmarks (x <= 36..41 / x >= 234..268) still populate cleanly. */
function buildGroundColumnAvoidBands(spawns, loopH, pad = 1) {
  return spawns.map((sp) => ({
    x0: Math.max(0, Math.floor(sp.x - sp.bodyHalfW - pad)),
    x1: Math.min(270, Math.ceil(sp.x + sp.bodyHalfW + pad)),
    y0: 0,
    y1: loopH,
  }));
}

const S5_PACK_AVOID_BANDS = [
  ...buildGroundAvoidBands(S5_SEG0_GROUND_SPAWNS, 105 * T, 10),
  ...buildGroundColumnAvoidBands(S5_SEG2_GROUND_SPAWNS, 105 * T, 1),
];
const S5_GAUNTLET_AVOID_BANDS = buildGroundColumnAvoidBands(S5_SEG4_GROUND_SPAWNS, 35 * T, 1);
const S5_CITADEL_AVOID_BANDS = buildGroundColumnAvoidBands(S5_SEG6_GROUND_SPAWNS, 35 * T, 1);

function edgeDist(fn, mask, x, y, max) {
  let best = 99, sx = 0, sy = 0;
  for (let dy = -max; dy <= max; dy++) for (let dx = -max; dx <= max; dx++) {
    if (fn(mask, x + dx, y + dy)) continue;
    const d = Math.max(Math.abs(dx), Math.abs(dy));
    if (d < best || (d === best && dx + dy > sx + sy)) { best = d; sx = dx; sy = dy; }
  }
  return { d: best, sx, sy };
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
  const I = P.ramps.ice;          // 15: SN0-SN6 (0..6), BI0-BI7 (7..14)
  const F = P.ramps.fort;         // 15: DK0-DK4 (0..4), BN0-BN5 (5..10), AM0-AM3 (11..14)

  const SN = I.slice(0, 7);       // SN0 shadow .. SN5 calm snow body (V=0.85), SN6 crisp 2px frost rim (V=0.90)
  const BI = I.slice(7, 15);      // BI0 deep iceberg cleft .. BI7 pale blue-ice highlight
  const DK = F.slice(0, 5);       // DK0..DK4 solid dark arctic ocean weave (matches S[0..4], NOT waterCodes!)
  const BN = F.slice(5, 11);      // BN0..BN5 weathered dark arctic naval steel / slate deck
  const AM = F.slice(11, 15);     // AM0..AM3 warm amber beacons & heat grates

  const isSnow = (c) => c >= SN[0] && c <= SN[6];

  // Committed 48x48 seamless NB3 Frostbound Perimeter textures mapped strictly onto core_s5 palette ramps
  const nb3Snow = loadNb3BiomeTexture(ROOT, 'assets/tiles/sources/nb3_core_s5_snow.png', P, [SN[2], SN[3], SN[4], SN[5], SN[6]]);
  const nb3Ice = loadNb3BiomeTexture(ROOT, 'assets/tiles/sources/nb3_core_s5_ice.png', P, [BI[0], BI[1], BI[2], BI[3], BI[4], BI[5]]);
  const nb3IceRidge = loadNb3BiomeTexture(ROOT, 'assets/tiles/sources/nb3_core_s5_ice.png', P, [BI[1], BI[2], BI[3], BI[4], BI[5], BI[6]], {
    mode: 'rank',
    preserveOrder: true,
  });
  const nb3Deck = loadNb3BiomeTexture(ROOT, 'assets/tiles/sources/nb3_core_s5_deck.png', P, [BN[0], BN[1], BN[2], BN[3], BN[4], BN[5]]);
  const nb3DeckCalm = loadNb3BiomeTexture(ROOT, 'assets/tiles/sources/nb3_core_s5_deck.png', P, [BN[1], BN[1], BN[2], BN[2], BN[3], BN[4]], {
    mode: 'rank',
    preserveOrder: true,
  });

  const paving = {
    slab: BN[2],
    joint: BN[1],
    asphalt: BN[1],
    patch: BN[0],
    paint: BN[5],
    shoulder: BN[1],
    kerbLit: BN[5],
    kerbDark: BN[0],
    lip: BN[4],
    face: BN[1],
    recess: BN[0],
    wall: K,
  };

  const lockWaterChannel = (x, localWy) => {
    const cx = leadCenterX(localWy);
    return Math.abs(x - cx) <= 6 || x <= 108 || x >= 162;
  };

  // ── 48x16 Toroidal Arctic Swell derived deterministically from committed nb3_sea_arctic.png ──
  // Because core_s5's chunk loop period is 560 px (= 35 x 16) and 1680 px (= 105 x 16), a 16-row vertically
  // periodic swell guarantees exact 0-pixel phase & role parity between the central animated sea lead and
  // flanking static dark-sea water across EVERY band (wy 0..559, 560..1119, 1120..1679) and EVERY loop repeat!
  const arcticSrc = readPng(join(ROOT, 'assets/tiles/sources/nb3_sea_arctic.png'));
  const ARCTIC_ROLES = ['D0', 'D1', 'D2', 'D3', 'D4', 'D5'];
  const arcticLevels = [];
  for (let i = 0; i < PAT * PAT; i++) {
    const v = arcticSrc.data[i * 4];
    if (!arcticLevels.includes(v)) arcticLevels.push(v);
  }
  arcticLevels.sort((a, b) => a - b);
  const arcticGrid48 = new Uint8Array(PAT * PAT);
  for (let i = 0; i < PAT * PAT; i++) {
    const idx = arcticLevels.indexOf(arcticSrc.data[i * 4]);
    arcticGrid48[i] = idx >= 0 ? Math.min(5, idx) : 0;
  }
  // Closed-loop vertical min-cut fold (48x48 -> 48x16 seamless in X mod 48 & Y mod 16)
  const H16 = 16;
  const OV16 = 16; // seam band rows [0..15] vs [16..31] from top half of nb3_sea_arctic.png
  const fold16 = new Uint8Array(PAT * H16);
  {
    const cost = (y, x) => {
      const a = arcticGrid48[y * PAT + x];
      const b = arcticGrid48[(y + H16) * PAT + x];
      return (a - b) * (a - b);
    };
    let bestPath = null;
    let bestTotal = Infinity;
    const E = Array.from({ length: PAT }, () => new Float64Array(OV16));
    const B = Array.from({ length: PAT }, () => new Int8Array(OV16));
    for (let s0 = 0; s0 < OV16; s0++) {
      E[0].fill(Infinity);
      E[0][s0] = cost(s0, 0);
      for (let x = 1; x < PAT; x++) {
        for (let y = 0; y < OV16; y++) {
          let best = Infinity, bd = 0;
          for (const d of [-1, 0, 1]) {
            const py = y + d;
            if (py >= 0 && py < OV16 && E[x - 1][py] < best) { best = E[x - 1][py]; bd = d; }
          }
          E[x][y] = best + cost(y, x);
          B[x][y] = bd;
        }
      }
      for (const d of [-1, 0, 1]) {
        const endY = s0 + d;
        if (endY < 0 || endY >= OV16) continue;
        if (E[PAT - 1][endY] < bestTotal) {
          bestTotal = E[PAT - 1][endY];
          const p = new Int16Array(PAT);
          let cy = endY;
          for (let x = PAT - 1; x >= 0; x--) { p[x] = cy; cy += B[x][cy]; }
          bestPath = p;
        }
      }
    }
    for (let x = 0; x < PAT; x++) {
      for (let y = 0; y < H16; y++) {
        const sy = y < bestPath[x] ? y + H16 : y;
        fold16[y * PAT + x] = arcticGrid48[sy * PAT + x];
      }
    }
  }
  const mod = (a, n) => ((a % n) + n) % n;
  const arcticS5Role = (x, y, f) => {
    const ux = mod(x, PAT);
    const uy = mod(y, H16);
    const s = [0, 1, 1, 0][f];
    const here = fold16[uy * PAT + ux];
    const from = fold16[mod(uy + s, H16) * PAT + mod(ux - s, PAT)];
    if (from >= 4) return ARCTIC_ROLES[from];
    if (here >= 4) return 'D3';
    return ARCTIC_ROLES[here];
  };
  const DARKER_S5 = { D0: 'SH', D1: 'D0', D2: 'D1', D3: 'D2', D4: 'D3', D5: 'D4' };
  const SHADE_S5 = { SH: 'SH', D0: 'SH', D1: 'SH', D2: 'D0', D3: 'D1', D4: 'D2', D5: 'D3' };
  const arcticS5Zones = {
    0: (x, y, f) => arcticS5Role(x, y, f),
    1: (x, y, f) => DARKER_S5[arcticS5Role(x, y, f)] ?? 'D0',
    3: (x, y, f) => SHADE_S5[arcticS5Role(x, y, f)] ?? 'SH',
  };

  // Exact world-coordinate match to resolveSea (sx = px, yd = -wy mod 16, frame 0):
  // DK[1..4] match S[1..4] (D0..D3) and BI[4] (#3272be, solid) closely matches S[5] (D4 #346496) & BI[5] matches D5!
  const ROLE_TO_DK = { SH: DK[0], D0: DK[1], D1: DK[2], D2: DK[3], D3: DK[4], D4: BI[4], D5: BI[5] };
  const sampleDarkSea = (px, wy) => {
    const role = arcticS5Role(px, -Math.floor(wy), 0);
    return ROLE_TO_DK[role] ?? DK[2];
  };

  // Seamless 48x48 NB3 wind-swept snowpack & fractured glacier ice samplers (period-locked to 560 px for compact RAM!)
  const sampleCalmSnow = (px, wy) => {
    const wy560 = ((Math.floor(wy) % 560) + 560) % 560;
    const c = nb3Snow.sampleAt(px, wy560);
    return c === SN[6] ? SN[5] : c;
  };
  const samplePressTex = (_isDiag, px, wy) => {
    const wy560 = ((Math.floor(wy) % 560) + 560) % 560;
    return nb3IceRidge.sampleAt(px, wy560);
  };
  const sampleBergIce = (px, wy) => {
    const wy560 = ((Math.floor(wy) % 560) + 560) % 560;
    return nb3IceRidge.sampleAt(px, wy560);
  };

  const baseLandmarksCfg = {
    pack: 'assets/sprites/core_s5-landmarks',
    spritePrefix: 'v8p_lm_cs5_',
    window: 260,
    start: 40,
    clear: [14, 16],
    rules: {
      iceberg_tabular: { on: [FLOE] },
      iceberg_spire: { on: [FLOE] },
      ice_wreck: { on: [FLOE] },
      ice_trawler: { on: [FLOE] },
      glacial_arch: { on: [FLOE] },
      ridge_spire: { on: [FLOE] },
      beacon_mast: { on: [FLOE, BUNKER] },
      weather_station: { on: [FLOE, BUNKER] },
      radar_hut: { on: [FLOE, BUNKER] },
      dome_station: { on: [FLOE, BUNKER] },
      snowcat_shed: { on: [FLOE, BUNKER] },
      buried_ruin: { on: [FLOE] },
      supply_sledge: { on: [FLOE, BUNKER] },
    },
    xScore: (cx, type, w0) => {
      if (cx > 94 && cx < 176) return 9999;
      if ((cx >= 54 && cx <= 84) || (cx >= 186 && cx <= 216)) return 9999;
      const west = (Math.floor(w0 / 260) & 1) === 0;
      const target = type === 'iceberg_tabular' ? (west ? 36 : 234) : (west ? 32 : 238);
      return 0.25 * Math.abs(cx - target);
    },
  };

  const packLandmarksCfg = {
    window: 220,
    start: 40,
    clear: [14, 16],
    avoidBands: S5_PACK_AVOID_BANDS,
    spawns: landmarkExclusions(105, [
      // Keep landmarks clear of sculpted outer flank icebergs
      { id: 'berg0', x: 18, y: 125 }, { id: 'berg1', x: 250, y: 485 },
      { id: 'berg2', x: 18, y: 645 }, { id: 'berg3', x: 250, y: 1030 },
      { id: 'berg4', x: 18, y: 1170 }, { id: 'berg5', x: 250, y: 1490 },
    ], { extraSpawns: [...S5_SEG0_GROUND_SPAWNS, ...S5_SEG2_GROUND_SPAWNS] }),
    // Pure Frozen Sea landmarks on Seg 0-2: icebergs, arctic geology, wrecks & buried ruin (no base huts!)
    rules: {
      iceberg_tabular: { on: [FLOE] },
      iceberg_spire: { on: [FLOE] },
      ice_wreck: { on: [FLOE] },
      ice_trawler: { on: [FLOE] },
      glacial_arch: { on: [FLOE] },
      ridge_spire: { on: [FLOE] },
      buried_ruin: { on: [FLOE] },
      supply_sledge: { on: [FLOE] },
    },
  };

  const gauntletLandmarksCfg = {
    window: 170,
    start: 30,
    clear: [12, 16],
    avoidBands: S5_GAUNTLET_AVOID_BANDS,
    spawns: landmarkExclusions(35, [
      { id: 'gberg0', x: 18, y: 110 }, { id: 'gberg1', x: 250, y: 330 },
    ], { extraSpawns: S5_SEG4_GROUND_SPAWNS }),
    rules: {
      glacial_arch: { on: [FLOE] },
      ridge_spire: { on: [FLOE] },
      ice_trawler: { on: [FLOE] },
      buried_ruin: { on: [FLOE] },
      supply_sledge: { on: [FLOE] },
      iceberg_tabular: { on: [FLOE] },
      iceberg_spire: { on: [FLOE] },
      ice_wreck: { on: [FLOE] },
    },
  };

  // Precompute combined pack_sea_loop + gauntlet_loop landmarks so BOTH chunks share the exact same
  // 560-px-periodic grounding floe masks -> zero abrupt ice-to-DK-ocean step cuts at ANY transitionWorldY!
  const makePackMats = (rows) => ({
    get: (i, j) => (isCentralSea(i * T + ORIGIN_X, mod(j, rows) * T) ? SEA : FLOE),
  });
  const sharedPackGauntletLandmarks = [
    ...placeLandmarks(ROOT, { ...baseLandmarksCfg, ...packLandmarksCfg }, makePackMats(105), 105 * T, SEA).landmarks,
    ...placeLandmarks(ROOT, { ...baseLandmarksCfg, ...gauntletLandmarksCfg }, makePackMats(35), 35 * T, SEA).landmarks,
  ];

  return {
    kit: {
      index: 'assets/tiles/core_s5/kit.json',
    },
    water: {
      material: SEA,
      roles: rolesFromRamp(S),
      weave: 'nb3_arctic',
      layers: { zones: arcticS5Zones },
      beach: { isSand: isSnow, fill: SN[5], wet: [SN[4], SN[5]] },
      hardEdgeTiles: /^(sea_bunker|bunker_)/,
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
      const { chunk, k, x } = ctx;
      if (chunk.id === 'citadel_gate' || chunk.id === 'arena_gate') return BUNKER;
      if (chunk.id === 'citadel_loop' && k === K_CONCRETE && ((x >= 34 && x <= 94) || (x >= 176 && x <= 236))) {
        return BUNKER;
      }
      return FLOE;
    },
    repair(a, b) {
      if (a === RIDGE && b !== FLOE) return FLOE;
      if (a === BERG && b !== SEA && b !== FLOE) return FLOE;
      if (a === BUNKER && (b === RIDGE || b === BERG)) return FLOE;
      return undefined;
    },
    bases: () => ({
      [SEA]: [['sea', new Uint8Array(256).fill(CODE.DEEP)]],
      // Seamless 3x3 (48x48) NB3 Frostbound Perimeter textures (snowpack, glacier ice, frost-rimmed arctic deck)
      [FLOE]: nb3Snow.baseEntries('snow'),
      [RIDGE]: nb3IceRidge.baseEntries('ridge'),
      [BERG]: nb3Ice.baseEntries('berg'),
      [BUNKER]: nb3Deck.baseEntries('deck'),
    }),
    transitions: [
      { lo: SEA, up: FLOE, name: 'sea_floe', make: (m, kit) => kit.wang('sea_floe', m) },
      { lo: FLOE, up: RIDGE, name: 'floe_ridge', make: (m, kit) => kit.wang('floe_ridge', m) },
      { lo: SEA, up: BERG, name: 'sea_berg', make: (m, kit) => kit.wang('sea_berg', m) },
      { lo: BUNKER, up: FLOE, name: 'bunker_snow', make: (m, kit) => kit.wang('bunker_snow', m) },
      { lo: SEA, up: BUNKER, name: 'sea_bunker', make: (m) => wangSeaBunker(paving, m) },
    ],
    pickBase(m, ids, i, j) {
      if (m === FLOE || m === RIDGE || m === BERG || m === BUNKER) return ids[pickNb3Index(i, j)];
      return ids[Math.floor(hash(i, j, 40 + m) * ids.length)];
    },

    landPass(r, W, H, ctx) {
      const { chunk, sea, padRows, worldYOfR } = ctx;
      const stats = {};

      if (chunk.id === 'citadel_gate' || chunk.id === 'arena_gate') {
        stats.gate = paintGateOverlay(r, W, H, sea, padRows, chunk.id === 'arena_gate');
        return stats;
      }

      // 1. Frozen Sea pack-ice field across ALL flanking regions (560-px periodic base floe/lead/ridge field = 1.56 screens,
      //    matching central sea lead period so 1680-px bridge-cycle pack_sea_loop deduplicates cleanly under the 2 MB RAM cap!)
      stats.packIce = frozenSeaPackIcePass(r, W, H, sea, worldYOfR, chunk.id, 560, ctx.landmarks ?? []);

      // 2. Central animated arctic woven sea lead (x in [112..158], strictly sea codes for 100% water agreement!)
      //    with smooth chamfered pack-ice shore rims, dark SH under-lines, and angular drifting floes!
      stats.centralLead = centralSeaLeadPass(r, W, H, sea, worldYOfR, chunk.id);

      // 3. Fortified structures ONLY on the fortified sea-base acts (Seg 5-7):
      //    - Seg 0-4 (`pack_sea_loop`, `gauntlet_loop`): pure Frozen Sea pack-ice floes (no orphan floating bridge slabs!)
      //    - Seg 5-6 (`citadel_loop`): asymmetric armored arctic sea-base piers + E-W steel gantries + welded landmark bays
      //    - Seg 7 (`boss_arena_loop`): dark weathered steel Cryo-Carrier berth + tread rails + E-W cross beams
      if (chunk.id === 'citadel_loop') {
        stats.citadel = fortifiedIceBasePass(r, W, H, sea, worldYOfR, false, ctx.landmarks ?? []);
      } else if (chunk.id === 'boss_arena_loop') {
        stats.arena = fortifiedIceBasePass(r, W, H, sea, worldYOfR, true, []);
      }

      return stats;
    },

    landmarks: baseLandmarksCfg,

    core: {
      chunks: [
        {
          id: 'pack_sea_loop',
          rows: 105, // 1680 px = 4 x 420 px bridge cycle = 3 x 560 px sea-lead cycle
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: packSeaSampler,
          checkPoints: shelfCheckPoints(105, false),
          lockPixel: lockWaterChannel,
          landmarks: packLandmarksCfg,
        },
        {
          id: 'gauntlet_loop',
          rows: 35, // 560 px = 1.55 screens, stitches 100% seamlessly with 560-px sea lead & keeps tile RAM compact!
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: packSeaSampler,
          checkPoints: shelfCheckPoints(35, false),
          lockPixel: lockWaterChannel,
          landmarks: gauntletLandmarksCfg,
        },
        {
          id: 'citadel_gate',
          rows: 6, // 96 px armored arctic ice-base threshold wall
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
          rows: 35, // 560 px fortified ice-base piers over the frozen sea
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: citadelSampler,
          checkPoints: shelfCheckPoints(35, true),
          lockPixel: lockWaterChannel,
          landmarks: {
            window: 165,
            start: 30,
            clear: [10, 12],
            avoidBands: S5_CITADEL_AVOID_BANDS,
            spawns: [
              ...landmarkExclusions(35, [
                // Keep citadel landmarks off the E-W cross-gantries (wy ~ 152 & 432)
                { id: 'gan_w1', x: 24, y: 152 }, { id: 'gan_e1', x: 246, y: 152 },
                { id: 'gan_w2', x: 24, y: 436 }, { id: 'gan_e2', x: 246, y: 436 },
              ], { laneX: [64, 206], extraSpawns: S5_SEG6_GROUND_SPAWNS }),
            ],
            xScore: (cx, type, w0) => {
              if (type === 'iceberg_spire') {
                // Keep outer iceberg_spire strictly on outer west floe clear of [30..240] (x0=2 -> opaque 2..25 < 30)
                if (cx > 20) return 9999;
                return 0.25 * Math.abs(cx - 17);
              }
              if (type === 'supply_sledge') {
                // East pier welded supply apron bay (x0=234..238 -> opaque 234..263, scroll-invariant clear of east spawns <= 233.2)
                if (cx < 248 || cx > 255) return 9999;
                return 0.25 * Math.abs(cx - 251) - 14;
              }
              if (type === 'buried_ruin') {
                // West pier welded bastion apron bay (x0=2..4 -> opaque 2..39, scroll-invariant clear of west spawns >= 45.8)
                if (cx < 20 || cx > 25) return 9999;
                return 0.25 * Math.abs(cx - 22.5) - 10;
              }
              // Larger citadel structures require BUNKER deck [34..54]/[216..236]
              const onPierDeck = (cx >= 34 && cx <= 54) || (cx >= 216 && cx <= 236);
              if (!onPierDeck) return 9999;
              const west = (Math.floor(w0 / 165) & 1) === 0;
              const target = west ? 44 : 226;
              const prio = /dome_station|weather_station|snowcat_shed/.test(type) ? -12 : 0;
              return 0.25 * Math.abs(cx - target) + prio;
            },
            rules: {
              dome_station: { on: [BUNKER] },
              weather_station: { on: [BUNKER] },
              snowcat_shed: { on: [BUNKER] },
              beacon_mast: { on: [BUNKER] },
              radar_hut: { on: [BUNKER] },
              supply_sledge: { on: [FLOE, BUNKER] },
              iceberg_spire: { on: [FLOE] },
              buried_ruin: { on: [FLOE, BUNKER] },
            },
          },
        },
        {
          id: 'arena_gate',
          rows: 6, // 96 px Cryo-Carrier Berth entry bulkhead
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
          rows: 35, // 560 px dark-slate fortified ice-base boss berth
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
        { filler: 'pack_sea_loop', fillerMode: 'world', suppressBridges: true },
        { filler: 'pack_sea_loop', fillerMode: 'world', suppressBridges: true },
        { filler: 'pack_sea_loop', fillerMode: 'world', suppressBridges: true },
        { filler: 'gauntlet_loop', fillerMode: 'world', suppressBridges: true },
        { filler: 'gauntlet_loop', fillerMode: 'world', suppressBridges: true },
        { filler: 'citadel_loop', fillerMode: 'world', body: 'citadel_gate', bodyMode: 'overlay', suppressBridges: true },
        { filler: 'citadel_loop', fillerMode: 'world', suppressBridges: true },
        { filler: 'boss_arena_loop', fillerMode: 'world', body: 'arena_gate', bodyMode: 'overlay', suppressBridges: true },
      ],
    },
    meta: {
      generator: 'tools/tilegen/stage/core@1',
      sources: (weave) => [
        'src/render/terrain/sector5Arctic.ts (sec_5_frostbound_perimeter analytic field)',
        'assets/tiles/core_s5/kit.json + q2_materials.png (q2 PixelLab Frozen Sea pack-ice floes, pressure ridges, icebergs)',
        'tools/tilegen/stage/configs/core_s5.mjs (Voronoi chamfered pack-ice floes, E-W black-water leads, pressure ridges, icebergs)',
        `tools/tilegen/stage/sea.mjs (arctic dark weave ${weave})`,
      ],
    },
  };

  // ── Frozen Sea Pack-Ice, Leads, Pressure Ridges & Icebergs Painter ────────────────────────────────────────────

  /**
   * Build deterministic periodic Voronoi floe plate seeds tiled over `periodY` (560 px for citadel/boss,
   * 1120 px for gauntlet, 1680 px for pack_sea). Returns seeds with varied sizes (large jammed plates,
   * medium drifting plates, small lead brash floes) and guaranteed asymmetry left vs right!
   */
  function buildFloeSeeds(periodY, salt) {
    const seeds = [];
    const bands = Math.round(periodY / 560);
    for (let b = 0; b < bands; b++) {
      const yBase = b * 560;
      // 1. Large jammed angular pack-ice floe plates (macro rhythm: jammed pack fields vs open dark-sea leads!)
      const largeCols = [20, 64, 100, 174, 214, 252];
      for (let row = 0; row < 8; row++) {
        for (let ci = 0; ci < largeCols.length; ci++) {
          const h0 = hash(ci + b * 17, row + salt, 901);
          const h1 = hash(ci + b * 17, row + salt, 902);
          const h2 = hash(ci + b * 17, row + salt, 903);
          const h3 = hash(ci + b * 17, row + salt, 904);
          const x = largeCols[ci] + (h0 - 0.5) * 26;
          const y = yBase + (row + 0.5) * 70 + (h1 - 0.5) * 30;
          // Macro jam wave: alternate dense jammed pack-ice belts (big colliding floes) & open dark-sea stretches!
          // Keep the two ground-enemy spawn lanes (ci === 1 west ~64, ci === 4 east ~214) 100% solid jammed pack-ice floes
          // so ground enemies never sit on water-like dark black-ice leads!
          const jamWave = Math.sin(((y / 560) * Math.PI * 2) + (x < 135 ? 0.3 : 1.5));
          const isSpawnCol = ci === 1 || ci === 4;
          const openChance = isSpawnCol ? 0 : (jamWave > 0.25 ? 0.24 : 0.56);
          const kind = isSpawnCol ? 2 : (h2 < openChance ? 0 : (jamWave > 0.2 ? 2 : 1)); // 0=open dark sea, 1=drifting floe, 2=jammed big floe
          const shrink = isSpawnCol ? (1.0 + h3 * 0.8) : kind === 2 ? (1.4 + h3 * 1.4) : (4.2 + h3 * 5.0);
          seeds.push({ x, y: ((y % periodY) + periodY) % periodY, kind, shrink, weight: 0.85 + h3 * 0.35, id: seeds.length });
        }
      }
      // 2. Medium & small drifting angular floes in open-water leads (never punch pinholes into jammed pack-ice or spawn shelves!)
      for (let k = 0; k < 22; k++) {
        const hx = hash(k, b + salt, 911);
        const hy = hash(k, b + salt, 912);
        const hk = hash(k, b + salt, 913);
        const x = 10 + hx * 250;
        const y = yBase + hy * 560;
        if (x > 104 && x < 166) continue;
        if ((x >= 34 && x <= 96) || (x >= 174 && x <= 238)) continue;
        const jamWave = Math.sin(((y / 560) * Math.PI * 2) + (x < 135 ? 0.3 : 1.5));
        if (jamWave > 0.15) continue; // keep jammed belts crisp without pinhole cutouts
        seeds.push({
          x,
          y: ((y % periodY) + periodY) % periodY,
          kind: 1,
          shrink: 3.4 + hk * 4.2,
          weight: 0.62 + hk * 0.24,
          id: seeds.length,
        });
      }
    }
    return seeds;
  }

  function frozenSeaPackIcePass(r, W, H, sea, worldYOfR, chunkId, periodY, landmarks = []) {
    const N = W * H;
    const isCitadel = chunkId === 'citadel_loop' || chunkId === 'boss_arena_loop';
    const isGauntlet = chunkId === 'gauntlet_loop';
    // Align Voronoi salt, E-W leads, seam-safe E-W ridges & bergs across pack_sea_loop -> gauntlet_loop
    // (both use fillerMode: 'world' with periodY = 560 -> zero 1-row guillotine cut at any transitionWorldY!)
    const salt = isCitadel ? 61 : 11;
    const seeds = buildFloeSeeds(periodY, salt);

    // E-W Cross Features every ~1.5 screens (560 px = 1.56 screens), strictly interior to [0..560) for seamless wraps:
    const ewLeads = !isCitadel
      ? [{ cy: 255, hw: 28, tilt: 0.13, amp: 8 }]
      : [];

    const ewRidges = !isCitadel
      ? [{ cy: 465, beltHw: 38, ridgeHw: 8, tilt: -0.09, amp: 5 }]
      : [];

    // Asymmetric sculpted glacier icebergs with bright NW snow plateaus & deep sapphire SE vertical cliff faces
    const bergs = !isCitadel
      ? [
          { cx: 14, cy: 118, rx: 22, ry: 34, seed: 1 },
          { cx: 264, cy: 368, rx: 18, ry: 30, seed: 2 },
        ]
      : [];

    const wrapDy = (a, b) => {
      let d = a - b;
      if (d > periodY * 0.5) d -= periodY;
      if (d < -periodY * 0.5) d += periodY;
      return d;
    };

    const floeMask = new Uint8Array(N);
    const weldSeamMask = new Uint8Array(N);
    const ridgeMask = new Uint8Array(N);
    const bergMask = new Uint8Array(N);

    const bucketH = 80;
    const nBuckets = Math.ceil(periodY / bucketH);
    const buckets = Array.from({ length: nBuckets }, () => []);
    for (const s of seeds) {
      const bi = Math.floor(s.y / bucketH) % nBuckets;
      buckets[bi].push(s);
    }

    for (let R = 0; R < H; R++) {
      const wy = ((worldYOfR(R) % periodY) + periodY) % periodY;
      const b0 = Math.floor(wy / bucketH) % nBuckets;
      const cand = [
        ...buckets[(b0 + nBuckets - 1) % nBuckets],
        ...buckets[b0],
        ...buckets[(b0 + 1) % nBuckets],
      ];

      for (let px = 0; px < W; px++) {
        const lx = px + ORIGIN_X;
        const p = R * W + px;
        if (sea.isSeaCode(r[p])) continue;

        let inEwLead = false;
        let ewLeadDepth = 0;
        for (const ld of ewLeads) {
          const cy = ld.cy + (lx - 135) * ld.tilt + Math.sin((lx / 270) * Math.PI * 2 * 2) * ld.amp;
          const dy = Math.abs(wrapDy(wy, cy));
          if (dy < ld.hw) { inEwLead = true; ewLeadDepth = ld.hw - dy; break; }
        }

        // Jammed pack-ice collision belt: big floes jam tight across the belt, with an organic jagged pressure ridge right along the seam!
        let inCollisionBelt = false;
        let inEwRidge = false;
        for (const rg of ewRidges) {
          const cy = rg.cy + (lx - 135) * rg.tilt + Math.sin((lx / 270) * Math.PI * 2 * 3) * rg.amp;
          const dy = Math.abs(wrapDy(wy, cy));
          if (dy < rg.beltHw) inCollisionBelt = true;
          const localW = rg.ridgeHw * (0.55 + 0.55 * Math.sin((lx / 45) * Math.PI + 0.7));
          if (dy < localW && (lx < 107 || lx > 163)) inEwRidge = true;
        }

        for (const bg of bergs) {
          const dx = lx - bg.cx;
          const dy = wrapDy(wy, bg.cy);
          // Crisp faceted 6-plane crystal polygon (straight angular glacier faces — zero kidney-bean curves!)
          const u = dx / bg.rx, v = dy / bg.ry;
          const rot = bg.seed * 0.65;
          const ca = Math.cos(rot), sa = Math.sin(rot);
          const ru = u * ca + v * sa;
          const rv = -u * sa + v * ca;
          const hexD = Math.max(
            Math.abs(ru),
            Math.abs(rv),
            Math.abs(ru * 0.82 + rv * 0.57),
            Math.abs(ru * 0.55 - rv * 0.83),
          );
          if (hexD <= 0.96) { bergMask[p] = 1; break; }
        }

        let d1 = 1e9, d2 = 1e9;
        let best = null, second = null;
        for (let k = 0; k < cand.length; k++) {
          const s = cand[k];
          const dx = lx - s.x;
          const dy = wrapDy(wy, s.y);
          const d = Math.hypot(dx, dy) / s.weight;
          if (d < d1) { d2 = d1; second = best; d1 = d; best = s; }
          else if (d < d2) { d2 = d; second = s; }
        }
        if (!best) continue;
        const seam = (d2 - d1) * 0.5;

        // Legacy `ice_truss` bridge sprites are suppressed across Core 5's Frozen Sea (gameplay queries stay intact),
        // so do not force disconnected mini-floe stubs at BRIDGE_SLOTS_Y.
        const bridgePad = false;
        const nearBridge = false;

        // Taper pack-ice floe gap near the central open-water lead so floe edges chamfer organically (no vertical ruler cut!)
        const [wL, wR] = leadBoundsX(wy);
        const distLead = lx < wL ? wL - lx : lx > wR ? lx - wR : 0;
        const leadChamfer = (!isCitadel && !nearBridge && distLead > 0 && distLead < 15)
          ? (15 - distLead) * 0.58
          : 0;

        // Continuous organic faceted pack-ice shelf across both S5 ground-enemy spawn corridors
        // (west x in [59..76], east x in [194..211] with generous snowpack under hangars & landships,
        // so NO ground spawn at any seg0 or elastic-transit wy ever sits on water-like dark black ice!).
        const wyA = (wy / 560) * Math.PI * 2;
        const wShelfL = 33 + 6.5 * Math.sin(wyA * 3 + 0.4) + 3.5 * Math.cos(wyA * 7 + 1.1);
        const wShelfR = 96 + 7.5 * Math.sin(wyA * 3 + 2.1) + 4.0 * Math.cos(wyA * 7 + 0.3);
        const eShelfL = 172 + 7.5 * Math.sin(wyA * 3 + 1.2) + 4.0 * Math.cos(wyA * 7 + 2.4);
        const eShelfR = 236 + 6.5 * Math.sin(wyA * 3 + 3.0) + 3.5 * Math.cos(wyA * 7 + 0.7);
        let inSpawnShelf = !isCitadel && ((lx >= wShelfL && lx <= wShelfR) || (lx >= eShelfL && lx <= eShelfR));
        // Broad chamfered polygonal pack-ice foundation specifically framing the opening tick-46 hangar (x=208, wy=406)
        // and every seg0/seg4 heavy east/west structure footprint (560-px periodic, so tile count stays compact!).
        if (!isCitadel) {
          const hdx = Math.abs(lx - 208);
          const hdy = Math.abs(wrapDy(wy, 406));
          if (hdx <= 40 && hdy <= 36 && hdx * 0.72 + hdy * 0.78 <= 48) inSpawnShelf = true;
        }
        // Keep E-W open-water coves off the ground-enemy spawn shelves so elastic-transit spawns never land in dark water
        if (inSpawnShelf) inEwLead = false;

        if (inSpawnShelf) {
          floeMask[p] = 1;
          // Preserve subtle frozen-over pressure-weld fracture seams between jammed Voronoi plates
          // (rendered in pale frost/blue-ice, never open dark water!) so the shelf reads as jammed pack ice.
          if (seam < 1.35 && Math.abs(lx - 208) + Math.abs(wrapDy(wy, 406)) > 32) weldSeamMask[p] = 1;
          if (inEwRidge && distLead > 3) ridgeMask[p] = 1;
        } else if (inCollisionBelt) {
          if (seam > 1.5 + leadChamfer * 0.5 || (inEwRidge && distLead > 3)) floeMask[p] = 1;
          if (inEwRidge && distLead > 3) ridgeMask[p] = 1;
        } else if (bridgePad) {
          floeMask[p] = 1;
        } else if (inEwLead && !nearBridge) {
          if (best.kind > 0 && seam > best.shrink + 8.0 + leadChamfer && ewLeadDepth < 15) floeMask[p] = 1;
        } else if (isCitadel) {
          if (best.kind > 0 && seam > best.shrink + 1.5 + leadChamfer * 0.4) floeMask[p] = 1;
        } else {
          const gap = best.shrink + leadChamfer;
          if (best.kind > 0 && seam > gap) {
            floeMask[p] = 1;
            // Chunky colliding pressure ridge ONLY on E-W / diagonal plate collision seams (no thin noisy vertical pinstripes!)
            const isEwSeam = second && Math.abs(best.y - second.y) > Math.abs(best.x - second.x) * 0.65;
            if (best.kind === 2 && second && second.kind === 2 && isEwSeam && seam < gap + 5.2 && distLead > 6) {
              ridgeMask[p] = 1;
            }
          }
        }
      }
    }

    // Ground decorative pack-ice landmarks on a solid chamfered pack-ice floe (never floating in dark water!):
    // - In pack_sea_loop / gauntlet_loop: share the EXACT SAME 560-px-periodic grounding floe masks across BOTH
    //   loops (union of pack_sea_loop + gauntlet_loop landmarks projected mod periodY) so pack_sea_loop -> gauntlet_loop
    //   has ZERO abrupt ice-to-DK-ocean step cuts at ANY elastic transitionWorldY (incl. 1859 -> 1860)!
    // - In citadel_loop: outer iceberg_spire landmarks strictly clear of fortified pier span [30..240].
    const groundLms = isCitadel ? landmarks : sharedPackGauntletLandmarks;
    if (groundLms.length > 0) {
      const groundPeriod = periodY;
      for (const lm of groundLms) {
        if (isCitadel && !lm.id.includes('iceberg_spire')) continue;
        const cx = lm.x + lm.w * 0.5;
        const cy = mod(lm.y - lm.h * 0.5, groundPeriod);
        const rx = lm.w * 0.5 + 8;
        const ry = lm.h * 0.5 + 8;
        for (let R = 0; R < H; R++) {
          const wyC = mod(worldYOfR(R), groundPeriod);
          let dy = wyC - cy;
          if (dy > groundPeriod * 0.5) dy -= groundPeriod;
          if (dy < -groundPeriod * 0.5) dy += groundPeriod;
          if (Math.abs(dy) > ry) continue;
          const [wL, wR] = leadBoundsX(wyC);
          for (let px = 0; px < W; px++) {
            const lx = px + ORIGIN_X;
            if (lx >= wL - 4 && lx <= wR + 4) continue;
            if (isCitadel && lx >= 30 && lx <= 240) continue;
            const dx = Math.abs(lx - cx);
            if (dx > rx) continue;
            const u = dx / rx, v = Math.abs(dy) / ry;
            if (Math.max(u, v, (u + v) * 0.72) <= 0.98) {
              const p = R * W + px;
              if (!sea.isSeaCode(r[p])) floeMask[p] = 1;
            }
          }
        }
      }
    }

    const invFloe = new Uint8Array(N);
    for (let p = 0; p < N; p++) invFloe[p] = floeMask[p] ^ 1;
    const dInFloe = distanceField(invFloe, W, H);
    const invBerg = new Uint8Array(N);
    for (let p = 0; p < N; p++) invBerg[p] = bergMask[p] ^ 1;
    const dInBerg = distanceField(invBerg, W, H);

    const fAt = (x, Rv) => (x < 0 || x >= W || Rv < 0 || Rv >= H ? 0 : floeMask[Rv * W + x]);
    const bAt = (x, Rv) => (x < 0 || x >= W || Rv < 0 || Rv >= H ? 0 : bergMask[Rv * W + x]);
    const rgAt = (x, Rv) => (x < 0 || x >= W || Rv < 0 || Rv >= H ? 0 : ridgeMask[Rv * W + x]);

    let floePx = 0, seaPx = 0, ridgePx = 0, bergPx = 0;

    for (let R = 0; R < H; R++) {
      const wy = worldYOfR(R);
      for (let px = 0; px < W; px++) {
        const p = R * W + px;
        if (sea.isSeaCode(r[p])) continue;

        // 1. Sculpted Multi-Tiered Crystalline Tabular Icebergs (angular flat NW snow plateau + stepped sapphire SE cliffs!)
        if (bergMask[p]) {
          bergPx++;
          const d = dInBerg[p];
          const seOuter = !bAt(px + 1, R) || !bAt(px, R - 1);
          const seWall = !bAt(px + 2, R) || !bAt(px, R - 2) || !bAt(px + 3, R - 1) || !bAt(px + 1, R - 3) || !bAt(px + 4, R - 2) || !bAt(px + 2, R - 4) || !bAt(px + 5, R - 3) || !bAt(px + 3, R - 5);
          const nwRim = !bAt(px - 1, R) || !bAt(px, R + 1) || !bAt(px - 2, R) || !bAt(px, R + 2);
          const upperTerrace = d >= 6.5 && bAt(px + 5, R - 4);
          if (seOuter) {
            r[p] = K;
          } else if (seWall) {
            const stria = ((px * 2 + R) & 7) < 2;
            r[p] = d <= 2.0 ? BI[0] : d <= 4.2 ? (stria ? BI[1] : BI[2]) : (stria ? BI[2] : BI[3]);
          } else if (nwRim) {
            r[p] = d <= 1.5 ? SN[6] : SN[5];
          } else if (upperTerrace) {
            const uRim = !bAt(px + 6, R - 5);
            r[p] = uRim ? BI[5] : sampleCalmSnow(px, wy);
          } else {
            r[p] = sampleBergIce(px, wy);
          }
          continue;
        }

        // 2. Colliding Pack-Ice Pressure Ridges (48x48 NB3 fractured glacier ice + lit NW crest + dark SE base!)
        if (ridgeMask[p]) {
          ridgePx++;
          const isSouthEdge = !rgAt(px, R - 1) || !rgAt(px + 1, R - 1);
          const isNorthEdge = !rgAt(px, R + 1) || !rgAt(px - 1, R + 1);
          if (isSouthEdge) r[p] = BI[1];
          else if (isNorthEdge) r[p] = SN[6];
          else {
            const pc = samplePressTex(isGauntlet, px, wy);
            r[p] = pc === K ? BI[0] : pc;
          }
          continue;
        }

        // 3. Chamfered Angular Pack-Ice Floes (48x48 NB3 wind-swept glacial snowpack + 2 px NW frost rim + blue-ice SE bevel!)
        if (floeMask[p]) {
          floePx++;
          const d = dInFloe[p];
          const outE = !fAt(px + 1, R), outS = !fAt(px, R - 1);
          const outE2 = !fAt(px + 2, R), outS2 = !fAt(px, R - 2);
          const outE3 = !fAt(px + 3, R), outS3 = !fAt(px, R - 3);
          const outW = !fAt(px - 1, R), outN = !fAt(px, R + 1);
          const outW2 = !fAt(px - 2, R), outN2 = !fAt(px, R + 2);

          let inCastShadow = 0;
          for (let k = 1; k <= 9; k++) {
            if (bAt(px - k, R + k)) { inCastShadow = k; break; }
            if (k <= 6 && rgAt(px - k, R + k)) { inCastShadow = k; break; }
          }

          if (outE || outS) r[p] = BI[2];
          else if (outE2 || outS2) r[p] = BI[4];
          else if ((outE3 || outS3) && (outS2 || outE2 || d <= 3.2)) r[p] = BI[5];
          else if (outW || outN) r[p] = SN[6]; // solid continuous 2 px frost rim!
          else if (outW2 || outN2) r[p] = SN[5];
          else if (inCastShadow) r[p] = inCastShadow <= 4 ? SN[0] : SN[1];
          else if (weldSeamMask[p]) r[p] = SN[2];
          else r[p] = sampleCalmSnow(px, wy);
          continue;
        }

        // 4. Dominant Dark Mass: Exact-Match Dark Woven Arctic Sea (DK1..DK4) + Hard 4 px Cast Shadow Line!
        seaPx++;
        let shFloe = 0;
        for (let k = 1; k <= 4; k++) {
          if (fAt(px - k, R + k) || (k <= 3 && (fAt(px - k, R) || fAt(px, R + k)))) { shFloe = k; break; }
        }
        let shBerg = 0;
        for (let k = 1; k <= 10; k++) {
          if (bAt(px - k, R + k)) { shBerg = k; break; }
        }
        if (shFloe || shBerg) {
          r[p] = (shFloe <= 2 || shBerg <= 6) ? DK[0] : K;
        } else {
          r[p] = sampleDarkSea(px, wy);
        }
      }
    }

    return { floePx, seaPx, ridgePx, bergPx };
  }

  /**
   * 2. Central Animated Arctic Woven Sea Lead (x in [112..158], strictly sea codes for 100% water agreement!):
   *    - Exact analytic smooth meandering banks with chamfered floe edges
   *    - Solid 2 px frost rim (SN6/SN5) on sunlit east bank, thin blue-ice bevel (BI4/BI2) on west bank
   *    - Crisp hard dark SH shadow line cast from west pack-ice edge into the dark water
   *    - Angular drifting small pack-ice floes floating in the open black-water lead (strictly sea codes!)
   */
  function centralSeaLeadPass(r, W, H, sea, worldYOfR, _chunkId) {
    const N = W * H;
    const water = new Uint8Array(N);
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
          else if (sea.isSeaCode(r[p])) r[p] = sampleDarkSea(x, wy);
        } else {
          water[p] = sea.isSeaCode(r[p]) ? 1 : 0;
        }
      }
    }

    const wAt = (x, Rr) => (x < 0 || x >= W || Rr < 0 || Rr >= H ? 0 : water[Rr * W + x]);
    const out = r.slice();
    let floes = 0;

    for (let Rr = 0; Rr < H; Rr++) for (let x = 0; x < W; x++) {
      const p = Rr * W + x;
      if (water[p]) {
        // Hard shadow line cast from west/north floes onto the central animated arctic sea
        const floeW = (!wAt(x - 1, Rr) && isSnow(r[p - 1])) || (!wAt(x - 2, Rr) && x >= 2 && isSnow(r[p - 2]));
        const adj = !wAt(x - 1, Rr) || !wAt(x + 1, Rr) || !wAt(x, Rr - 1) || !wAt(x, Rr + 1);
        const castSh = !wAt(x - 1, Rr + 1) || !wAt(x - 2, Rr + 1) || !wAt(x - 2, Rr + 2) || !wAt(x - 3, Rr + 2);
        // Only draw dark shadow line where solid ice actually borders the lead (where dark lead meets dark lead, seamless open water!)
        if (adj && (floeW || (x + 1 < W && isSnow(r[p + 1])))) out[p] = S[0];
        else if (castSh && floeW) out[p] = CODE.DEEP_SH;
        else out[p] = CODE.DEEP;
      } else if (isSnow(r[p])) {
        const adjW = wAt(x - 1, Rr) || wAt(x + 1, Rr) || wAt(x, Rr - 1) || wAt(x, Rr + 1);
        const adjW2 = wAt(x - 2, Rr) || wAt(x + 2, Rr) || wAt(x, Rr - 2) || wAt(x, Rr + 2);
        if (adjW) {
          const eastBank = wAt(x - 1, Rr) || wAt(x, Rr + 1);
          out[p] = eastBank ? SN[6] : BI[2];
        } else if (adjW2) {
          const eastBank = wAt(x - 2, Rr) || wAt(x, Rr + 2);
          out[p] = eastBank ? SN[5] : BI[4];
        }
      }
    }

    // Angular chamfered small drifting floes floating organically inside the central dark lead (strictly sea codes!)
    // Irregular spacing & varied sizes (zero beaded-necklace repetition!)
    const LEAD_FLOE_SLOTS = [38, 124, 188, 302, 376, 488];
    for (let Rr = 12; Rr < H - 12; Rr++) {
      const wy = Math.floor(worldYOfR(Rr));
      const wy560 = ((wy % 560) + 560) % 560;
      const slotIdx = LEAD_FLOE_SLOTS.indexOf(wy560);
      if (slotIdx < 0) continue;

      const cx = Math.round(leadCenterX(wy560) + (hash(slotIdx, 2, 882) - 0.5) * 9) - ORIGIN_X;
      const radX = 3.2 + hash(slotIdx, 3, 883) * 3.8;
      const radY = 2.8 + hash(slotIdx, 4, 884) * 3.2;
      const rot = (hash(slotIdx, 5, 885) - 0.5) * 1.3;
      const ca = Math.cos(rot), sa = Math.sin(rot);

      const insideFloe = (dx, dR) => {
        const u = (dx * ca + dR * sa) / radX;
        const v = (-dx * sa + dR * ca) / radY;
        return Math.max(Math.abs(u), Math.abs(v), (Math.abs(u) + Math.abs(v)) * 0.72) <= 0.96;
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
          out[yy * W + x] = nw ? S[11] : se ? S[8] : S[10];
        }
      }
      floes++;
    }

    r.set(out);
    return { floes };
  }

  /** Helper: stamp a socketed warm amber guidance beacon safely on solid land. */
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
      for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) put(px + ox, R + oy, AM[2]);
      put(px, R, AM[3]);
    } else {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) put(px + dx, R + dy, AM[2]);
      put(px, R, AM[3]);
      put(px + 2, R, K); put(px, R - 2, K);
    }
  }

  /** 3a. Seg 0-4: Bridgehead abutments ONLY where Sector5ArcticField spawns `ice_truss` bridges! */
  function bridgePiersPass(r, W, H, sea, worldYOfR) {
    let painted = 0;
    const putLand = (px, R, code) => {
      if (px < 0 || px >= W || R < 0 || R >= H) return;
      if (sea.isSeaCode(r[R * W + px])) return;
      r[R * W + px] = code;
      painted++;
    };
    for (let R = 0; R < H; R++) {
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
              else if (dN <= 1 || dW <= 1) putLand(px, R, BN[5]);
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
    return { painted };
  }

  /**
   * 3b. Seg 5-6 Fortified Ice-Base Piers (`citadel_loop`) & Seg 7 Cryo-Carrier Berth (`boss_arena_loop`):
   *     - Built ONLY where Sector5ArcticField defines concrete pads (`[30..98]` & `[172..240]`), framed by dark arctic sea!
   *     - Asymmetric left vs right bays (NO mirrored halves!), E-W steel cross-gantries every ~280 px,
   *     - Boss arena uses weathered medium-dark arctic steel (`BN1..BN3`, V = 0.16..0.44) — fixes the pale white deck clash!
   */
  function fortifiedIceBasePass(r, W, H, sea, worldYOfR, isBoss, landmarks = []) {
    let painted = 0;
    const putLand = (px, R, code) => {
      if (px < 0 || px >= W || R < 0 || R >= H) return;
      if (sea.isSeaCode(r[R * W + px])) return;
      r[R * W + px] = code;
      painted++;
    };

    // Welded armored pier outrigger apron bays for non-spire citadel landmarks so every pier structure
    // sits 100% grounded on riveted naval steel deck clear of enemy spawns (zero ungrounded overhangs!).
    const outriggerBays = !isBoss
      ? landmarks
          .filter((lm) => !lm.id.includes('iceberg_spire'))
          .map((lm) => {
            const isWest = lm.x + lm.w * 0.5 < 135;
            return {
              isWest,
              x0: isWest ? Math.max(1, lm.x - 2) : 240,
              x1: isWest ? 30 : Math.min(268, lm.x + lm.w + 1),
              y0: Math.max(0, lm.y - lm.h - 2),
              y1: Math.min(559, lm.y + 3),
            };
          })
      : [];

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
          // ── BOSS ARENA: Dark armored seawalls (< 24 / > 246) + medium-dark weathered naval steel Cryo-Carrier berth! ──
          const mod140 = wy560 % 140;
          if (lx < 24 || lx > 246) {
            const onW = lx < 24;
            const dInner = onW ? 24 - lx : lx - 246;
            const casemateShift = onW ? 0 : 48; // asymmetric left vs right seawall casemates!
            const cm = (wy560 + casemateShift) % 140;
            const inCasemate = cm >= 20 && cm <= 76 && dInner >= 5 && dInner <= 17;
            if (dInner <= 1) putLand(px, R, onW ? K : BN[5]);
            else if (dInner <= 3) putLand(px, R, onW ? BN[0] : BN[4]);
            else if (inCasemate) {
              if (cm === 20 || dInner === 5) putLand(px, R, K);
              else if (cm === 76 || dInner === 17) putLand(px, R, BN[4]);
              else if (cm >= 38 && cm <= 56 && dInner >= 9 && dInner <= 14) putLand(px, R, (cm & 1) ? AM[0] : BN[0]);
              else putLand(px, R, BN[2]);
            } else {
              putLand(px, R, (mod140 === 0) ? BN[0] : BN[1]);
            }
            continue;
          }
          // Hard 6 px SE cast shadow from west seawall onto berth + 4 px shadow east of inner west berth wall onto jammed floes!
          if (lx >= 24 && lx <= 30) {
            putLand(px, R, lx <= 28 ? K : BN[0]);
            continue;
          }
          if (lx >= 105 && lx <= 108) {
            putLand(px, R, lx <= 106 ? K : DK[0]);
            continue;
          }
          const inW = lx >= 30 && lx <= 104;
          const inE = lx >= 166 && lx <= 246;
          if (inW || inE) {
            // E-W transverse reinforced service gantry / expansion cross-bar every 280 px (breaks vertical lane!)
            const inCrossBar = (wy560 >= 122 && wy560 <= 146) || (wy560 >= 402 && wy560 <= 426);
            const inCrossShadow = (wy560 >= 115 && wy560 < 122) || (wy560 >= 395 && wy560 < 402);

            // Tread guide rails aligned pixel-exact under the 224 px Cryo-Carrier treads (`[42..58]` & `[212..228]`)
            const inRail = (lx >= 42 && lx <= 58) || (lx >= 212 && lx <= 228);
            if (inRail) {
              const rx = lx < 135 ? lx - 42 : lx - 212;
              if (rx === 0 || rx === 16) putLand(px, R, K);
              else if (rx === 1 || rx === 15) putLand(px, R, BN[5]);
              else if ((wy560 & 7) < 2) putLand(px, R, BN[0]);
              else putLand(px, R, BN[3]);
              continue;
            }
            if ((inW && lx >= 102) || (inE && lx <= 168)) {
              putLand(px, R, inW ? (lx === 104 ? K : BN[0]) : (lx === 166 ? BN[5] : BN[4]));
              continue;
            }
            if (inCrossBar) {
              const cy = wy560 >= 300 ? wy560 - 402 : wy560 - 122; // 0..24
              if (cy === 0 || cy === 24) putLand(px, R, cy === 0 ? K : BN[5]);
              else if (cy === 1 || cy === 23) putLand(px, R, cy === 1 ? BN[0] : BN[4]);
              else if (cy >= 8 && cy <= 16) {
                const truss = ((lx + cy) & 7) === 0 || ((lx - cy) & 7) === 0;
                putLand(px, R, truss ? BN[5] : BN[1]);
              } else {
                putLand(px, R, (lx % 12 === 0) ? BN[1] : BN[3]);
              }
              continue;
            }
            if (inCrossShadow) {
              putLand(px, R, (wy560 % 280) >= 118 ? K : BN[0]);
              continue;
            }

            // Asymmetric deck features: West has recessed cryo-conduit vents; East has armored cargo hatches!
            if (inW && lx >= 66 && lx <= 94 && mod140 >= 36 && mod140 <= 78) {
              const lxB = lx - 66, lyB = mod140 - 36;
              if (lxB === 0 || lxB === 28 || lyB === 0 || lyB === 42) putLand(px, R, BN[0]);
              else if (lxB === 1 || lyB === 41) putLand(px, R, BN[5]);
              else if (lxB >= 5 && lxB <= 23 && lyB >= 8 && lyB <= 34) {
                putLand(px, R, (lyB % 4) < 2 ? BN[0] : (lyB % 8 === 2 ? BI[3] : BN[1]));
              } else {
                putLand(px, R, BN[2]);
              }
              continue;
            }
            if (inE && lx >= 176 && lx <= 204 && ((wy560 + 64) % 140) >= 24 && ((wy560 + 64) % 140) <= 68) {
              const lyB = ((wy560 + 64) % 140) - 24;
              const lxB = lx - 176;
              if (lxB === 0 || lxB === 28 || lyB === 0 || lyB === 44) putLand(px, R, BN[0]);
              else if (lxB === 14) putLand(px, R, K);
              else if (lxB === 1 || lyB === 43) putLand(px, R, BN[5]);
              else if (Math.abs(lxB - 14) <= 4 && Math.abs(lyB - 22) <= 3) putLand(px, R, lyB === 22 ? AM[2] : BN[4]);
              else putLand(px, R, BN[2]);
              continue;
            }

            // Medium frosted 48x48 NB3 riveted arctic steel launch deck with crisp BN1 expansion seams
            const sx = (lx - (inW ? 30 : 166)) % 32;
            const sy = wy560 % 28;
            if (sx === 0 || sy === 0) putLand(px, R, BN[1]);
            else if (sx === 1 || sy === 27) putLand(px, R, BN[5]);
            else {
              const innerDeck = (inW && lx >= 60) || (inE && lx <= 210);
              const sc = sampleCalmSnow(px, wy560);
              const edgeFrost = ((inW && lx < 39) || (inE && lx > 233)) && sc === SN[5];
              const dk = nb3DeckCalm.sampleAt(px, wy560);
              putLand(px, R, edgeFrost ? BN[5] : innerDeck ? (dk === BN[1] ? BN[2] : dk) : dk);
            }
            continue;
          }
          continue;
        }

        // ── SEG 5-6 FORTIFIED ICE-BASE PIERS (`[30..98]` & `[172..240]`, ASYMMETRIC left vs right!) ──
        // Check welded armored pier outrigger bays first (attached cleanly to west x=30 or east x=240!)
        let hitBay = null;
        let hitBaySh = 0;
        let joinsWestPier = false;
        let joinsEastPier = false;
        for (const bay of outriggerBays) {
          if (wy560 >= bay.y0 && wy560 <= bay.y1) {
            if (bay.isWest && wy560 >= bay.y0 + 2 && wy560 <= bay.y1 - 2) joinsWestPier = true;
            if (!bay.isWest && wy560 >= bay.y0 + 2 && wy560 <= bay.y1 - 2) joinsEastPier = true;
            if (lx >= bay.x0 && lx <= bay.x1) { hitBay = bay; break; }
          }
          // Hard 4 px SE cast shadow off outrigger bay south/east outer edges onto dark sea/floes
          const inSouthSh = lx >= bay.x0 + 2 && lx <= bay.x1 + 4 && wy560 >= bay.y0 - 4 && wy560 < bay.y0;
          const inEastSh = !bay.isWest && lx > bay.x1 && lx <= bay.x1 + 4 && wy560 >= bay.y0 - 4 && wy560 <= bay.y1 - 2;
          if (inSouthSh || inEastSh) {
            const distS = inSouthSh ? bay.y0 - wy560 : 99;
            const distE = inEastSh ? lx - bay.x1 : 99;
            const dMin = Math.min(distS, distE);
            if (hitBaySh === 0 || dMin < hitBaySh) hitBaySh = dMin;
          }
        }
        if (hitBay && ((hitBay.isWest && lx < 30) || (!hitBay.isWest && lx > 240))) {
          const isSouth = wy560 === hitBay.y0;
          const isSouth2 = wy560 === hitBay.y0 + 1;
          const isNorth = wy560 === hitBay.y1;
          const isNorth2 = wy560 === hitBay.y1 - 1;
          const isWestOuter = hitBay.isWest && lx === hitBay.x0;
          const isWestOuter2 = hitBay.isWest && lx === hitBay.x0 + 1;
          const isEastOuter = !hitBay.isWest && lx === hitBay.x1;
          const isEastOuter2 = !hitBay.isWest && lx === hitBay.x1 - 1;
          if (isSouth || isEastOuter) putLand(px, R, K);
          else if (isSouth2 || isEastOuter2) putLand(px, R, BN[0]);
          else if (isNorth || isWestOuter) putLand(px, R, BN[5]);
          else if (isNorth2 || isWestOuter2) putLand(px, R, BN[4]);
          else if ((lx % 16 === 0) || (wy560 % 16 === 0)) putLand(px, R, BN[1]);
          else putLand(px, R, nb3DeckCalm.sampleAt(px, wy560));
          continue;
        }

        const inL = lx >= 30 && lx <= 98;
        const inR = lx >= 172 && lx <= 240;
        if (!inL && !inR && hitBaySh > 0) {
          putLand(px, R, hitBaySh <= 2 ? K : DK[0]);
          continue;
        }
        // Hard 6 px SE cast shadow off east seawall of each pier onto the dark frozen sea/pack ice!
        if ((lx >= 99 && lx <= 104) || (lx >= 241 && lx <= 246 && !joinsEastPier)) {
          putLand(px, R, lx <= (lx < 135 ? 102 : 244) ? K : DK[0]);
          continue;
        }
        if (!inL && !inR) continue;
        const padX = inL ? lx - 30 : lx - 172; // 0..68

        // E-W Transverse Armored Cross-Gantry / Service Bulkhead every 280 px (breaks vertical corridor!)
        const inEwBeam = (wy560 >= 140 && wy560 <= 164) || (wy560 >= 420 && wy560 <= 444);
        const inEwBeamSh = (wy560 >= 134 && wy560 < 140) || (wy560 >= 414 && wy560 < 420);
        if (inEwBeam) {
          const cy = wy560 >= 300 ? wy560 - 420 : wy560 - 140;
          if (cy === 0 || cy === 24) putLand(px, R, cy === 0 ? K : BN[5]);
          else if (cy === 1 || cy === 23) putLand(px, R, cy === 1 ? BN[0] : BN[4]);
          else if (cy >= 8 && cy <= 16) {
            const truss = ((lx + cy) & 7) === 0 || ((lx - cy) & 7) === 0;
            putLand(px, R, truss ? BN[4] : BN[1]);
          } else putLand(px, R, (lx % 16 === 0) ? BN[1] : BN[3]);
          continue;
        }
        if (inEwBeamSh) { putLand(px, R, BN[0]); continue; }

        if (padX === 0 && !(inL && joinsWestPier)) { putLand(px, R, BN[5]); continue; }
        if (padX === 1 && !(inL && joinsWestPier)) { putLand(px, R, BN[4]); continue; }
        if (padX === 68 && !(inR && joinsEastPier)) { putLand(px, R, K); continue; }
        if (padX === 67 && !(inR && joinsEastPier)) { putLand(px, R, BN[0]); continue; }

        // Asymmetric inner cryo conduit ONLY on west pier (east pier has wider supply cranes & casemates!)
        if (inL && padX >= 56 && padX <= 62) {
          const cx = padX - 56;
          if (cx === 0 || cx === 6) putLand(px, R, BN[0]);
          else if ((Math.floor(wy560 / 16) & 1) === 0 && cx >= 2 && cx <= 4) putLand(px, R, BI[3]);
          else putLand(px, R, BI[1]);
          continue;
        }

        // Completely asymmetric bay layouts left vs right
        const bayStyle = inL ? (bayIdx % 3) : ((bayIdx + 1) % 3);
        const bayX0 = inL ? 10 : 14, bayX1 = inL ? 48 : 56;

        if (bayStyle === 0) {
          // Recessed warm de-icing heat grate (padModY in [16..38]) + blast doors (padModY in [58..96])
          if (padModY >= 16 && padModY <= 38 && padX >= bayX0 && padX <= bayX1) {
            if (padX === bayX0 || padX === bayX1 || padModY === 16 || padModY === 38) putLand(px, R, BN[0]);
            else if (padX === bayX0 + 1 || padModY === 37) putLand(px, R, BN[4]);
            else putLand(px, R, (wy560 % 4) < 2 ? BN[0] : (padX > bayX0 + 4 && padX < bayX1 - 4 ? AM[1] : AM[0]));
            continue;
          }
          if (padModY >= 58 && padModY <= 96 && padX >= bayX0 && padX <= bayX1) {
            const midX = Math.floor((bayX0 + bayX1) / 2);
            if (padX <= bayX0 + 1 || padX >= bayX1 - 1 || padModY <= 59 || padModY >= 95) putLand(px, R, BN[0]);
            else if (Math.abs(padX - midX) <= 1) putLand(px, R, K);
            else if (Math.abs(padX - midX) <= 5 && Math.abs(padModY - 77) <= 3) putLand(px, R, Math.abs(padModY - 77) <= 1 ? AM[2] : BN[4]);
            else putLand(px, R, ((padX + (padX < midX ? wy560 : -wy560)) & 15) < 3 ? BN[3] : BN[2]);
            continue;
          }
        } else if (bayStyle === 1) {
          // Snow-drifted armored casemate roof (padModY in [16..50])
          if (padModY >= 16 && padModY <= 50 && padX >= bayX0 && padX <= bayX1) {
            const lxB = padX - bayX0, lyB = padModY - 16;
            const drift = lxB + (34 - lyB) * 1.1 + Math.sin(lxB * 0.35) * 2.0;
            if (drift < 17) putLand(px, R, drift > 15 ? SN[6] : SN[5]);
            else if (padX === bayX1 || padModY === 16) putLand(px, R, K);
            else if (padX === bayX1 - 1 || padModY === 17) putLand(px, R, BN[0]);
            else if (padX === bayX0 || padModY === 50) putLand(px, R, BN[5]);
            else if (lxB >= 14 && lxB <= 28 && lyB >= 10 && lyB <= 18) putLand(px, R, (lyB & 1) ? AM[0] : BN[0]);
            else putLand(px, R, (lxB === 20 || lyB === 17) ? BN[1] : BN[2]);
            continue;
          }
        } else {
          // Heavy supply crane pad + recessed dark docking well (padModY in [46..96])
          if (padModY >= 46 && padModY <= 96 && padX >= bayX0 + 4 && padX <= bayX1 - 4) {
            const lxB = padX - (bayX0 + 4), lyB = padModY - 46;
            if (lxB === 0 || lxB === bayX1 - bayX0 - 8 || lyB === 0 || lyB === 50) putLand(px, R, BN[0]);
            else if (lxB <= 2 || lyB >= 48) putLand(px, R, BN[4]);
            else if (lxB >= 8 && lxB <= 22 && lyB >= 12 && lyB <= 38) putLand(px, R, (lyB % 6 === 0) ? BN[3] : BN[1]);
            else putLand(px, R, BN[2]);
            continue;
          }
        }

        // Weathered 48x48 NB3 frost-rimmed riveted arctic steel deck plates + wind-packed NW snowdrift lip
        const slabX = padX % 32, slabY = padModY % 16;
        const snowDepth = (inL ? 5 : 3) + 3.0 * Math.sin((padModY * Math.PI * 2) / 112);
        if (padX < snowDepth && !(inL && joinsWestPier)) putLand(px, R, padX > snowDepth - 1.5 ? SN[6] : sampleCalmSnow(px, wy560));
        else if (slabX === 0 || slabY === 0) putLand(px, R, BN[1]);
        else if (slabX === 1 || slabY === 15) putLand(px, R, BN[3]);
        else putLand(px, R, nb3DeckCalm.sampleAt(px, wy560));
      }

      if (isBoss && (wy560 % 140) === 70) {
        paintBeacon(r, W, H, sea, 16 - ORIGIN_X, R, true);
        paintBeacon(r, W, H, sea, 254 - ORIGIN_X, R, true);
        paintBeacon(r, W, H, sea, 98 - ORIGIN_X, R, true);
        paintBeacon(r, W, H, sea, 172 - ORIGIN_X, R, true);
      } else if (!isBoss && padModY === 45) {
        paintBeacon(r, W, H, sea, 86 - ORIGIN_X, R, true);
        paintBeacon(r, W, H, sea, 184 - ORIGIN_X, R, true);
      }
    }
    return { painted };
  }

  /** 3c. Armored Perimeter Gate Overlay (`citadel_gate` / `arena_gate`, 6 rows = 96 px). */
  function paintGateOverlay(r, W, H, _sea, padRows, isArenaGate) {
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
          else if (dN <= 1 || (x0 === 168 && dW <= 1)) c = BN[5];
          else if (isOuter) {
            if (lx === 25 || lx === 245) c = BN[0];
            else if (lx === 24 || lx === 246) c = BN[5];
            else if (ly >= 26 && ly <= 50) c = (ly === 26 || ly === 50) ? K : ((ly & 3) === 0 ? BN[0] : BN[1]);
            else if (ly > 67 - 4 * Math.sin(lx * 0.16) - 2 * Math.cos(lx * 0.37)) c = ly < 69 - 4 * Math.sin(lx * 0.16) - 2 * Math.cos(lx * 0.37) ? SN[6] : SN[5];
            else c = (lx % 16 === 0) ? BN[0] : BN[1];
          } else if (ly >= 26 && ly <= 50) {
            if (ly === 26 || ly === 50) c = BN[0];
            else if (ly === 49) c = BN[5];
            else if (ly >= 35 && ly <= 41 && ((lx % 16) >= 4 && (lx % 16) <= 11)) c = (ly === 38 ? AM[3] : AM[1]);
            else c = isArenaGate ? BN[3] : BN[1];
          } else if (ly > 69 - 4.5 * Math.sin(lx * 0.14) - 2 * Math.cos(lx * 0.31)) {
            c = ly < 70.5 - 4.5 * Math.sin(lx * 0.14) - 2 * Math.cos(lx * 0.31) ? SN[6] : sampleCalmSnow(px, ly);
          } else {
            c = (lx % 16 === 0) ? BN[1] : nb3DeckCalm.sampleAt(px, ly);
          }
          r[R * W + px] = c;
          painted++;
        }
      }
    }
    for (const bx of [14, 32, 96, 174, 238, 256]) {
      paintBeacon(r, W, H, _sea, bx - ORIGIN_X, r0 + 18, true);
      paintBeacon(r, W, H, _sea, bx - ORIGIN_X, r1 - 16, true);
    }
    return { painted };
  }
}
