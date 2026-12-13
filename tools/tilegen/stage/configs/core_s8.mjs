// Tempest Trench. Running swells, submerged warship/reef shoals, 76-row reinforced offshore rigs and clear shipping lane.
import {
  Sector8TempestField, S8_RIG_MIN_X, S8_RIG_MAX_X, S8_RIG_START, S8_RIG_END,
} from '../../../../src/render/terrain/sector8Tempest.ts';
import { SEA_ZONE } from '../../../../src/render/terrain/stageTiles/geometry.ts';
import { hash, valueNoise } from '../lattice.mjs';
import { CODE, rolesFromRamp } from '../sea.mjs';
import { bays, hardCoast, mod, textureOf } from './core_s7.mjs';

export const mode = 'core';
export const stage = 'core_s8';
export const sectorId = 'sec_8_tempest_trench';
export const materials = ['STORM', 'RIG'];
export const palette = { file: 'assets/palettes/core_s8.json', order: ['sea', 'steel', 'rig'] };

function sampler(segment) {
  const field = new Sector8TempestField();
  field.observeTimeline(sectorId, segment, 0);
  return (x, y) => field.sampleSurfaceAtWorld(x, y) === 'water' ? 0 : 2;
}

export function define({ P, root }) {
  const { K, ramps: { sea, steel: M, rig: R } } = P;
  const metal = textureOf(root, P, 'core_s5_deck', [M[1], M[2], M[3], M[3], M[4]]);
  const slab = textureOf(root, P, 'classic_urban_slate', [M[10], M[11], M[11], M[12], M[12]]);
  const water = {
    roles: rolesFromRamp(sea), weave: 'nb3_arctic',
    layers: { zones: {
      // Curled white spray breaks off the wave fronts in small animated streaks.
      [SEA_ZONE.REEF]: (x, y, frame, variant) => {
        const dx = [0, 1, 2, 1][frame];
        const n = hash((x - dx) >> 2, (y + dx) >> 1, variant + 123);
        return n > 0.85 ? 'F1' : n > 0.49 ? 'F0' : n > 0.27 ? 'H2' : 'D3';
      },
    } },
  };

  // Submerged warship wrecks & trench reef shoals (strictly water codes so open sea stays 100% water!).
  function submergedDepth(x, y, calm) {
    // 1. Sunken battleship / cruiser hull silhouettes resting on the trench shelf
    const wrecks = calm
      ? [[68, 220, 18, 66, 0.28], [202, 540, 20, 74, -0.32]]
      : [[135, 250, 22, 82, 0.34], [82, 640, 18, 68, -0.26], [194, 860, 19, 64, 0.22]];
    for (const [cx, cy, hw, hl, ang] of wrecks) {
      const dx = x - cx, dy = y - cy;
      if (Math.abs(dx) > hl + 12 || Math.abs(dy) > hl + 12) continue;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const u = dx * ca + dy * sa;
      const v = -dx * sa + dy * ca;
      const av = Math.abs(v);
      if (av > hl) continue;
      // Tapered naval hull beam profile (pointed bow & stern)
      const beam = hw * Math.max(0, 1 - (av / hl) ** 2.2);
      const au = Math.abs(u);
      if (au < beam + 6) {
        if (au > beam) return CODE.DARK; // deep shadow skirt around sunken hull
        // Submerged superstructure & turret barbette silhouettes catch shallow turquoise light
        if (au < beam * 0.42 && (Math.abs(v + 8) < 16 || Math.abs(v - 28) < 9 || Math.abs(v + 32) < 9)) {
          return CODE.SHELF;
        }
        return CODE.DEEP_SH;
      }
    }

    // 2. Submerged trench reef shoals & ridge escarpments along the outer shoulders
    const shoals = calm
      ? [[44, 460, 34, 52], [226, 200, 36, 48], [135, 620, 46, 38]]
      : [[48, 120, 32, 46], [224, 380, 36, 56], [56, 780, 34, 52], [218, 960, 30, 44]];
    for (const [cx, cy, rx, ry] of shoals) {
      const dx = (x - cx) / rx, dy = (y - cy) / ry;
      const wob = (valueNoise(x, y, 18, 91) - 0.5) * 0.42;
      const r2 = dx * dx + dy * dy + wob;
      if (r2 < 0.48) return CODE.SHELF;
      if (r2 < 0.84) return CODE.DEEP_SH;
      if (r2 < 1.06) return CODE.DARK;
    }
    return 0;
  }

  function swell(x, y, height, calm, withSubmerged) {
    // Leave a band of the unmodified world-anchored weave at the loop join.
    if (y < 16 || y > height - 16) return CODE.DEEP;
    const sub = withSubmerged ? submergedDepth(x, y, calm) : 0;
    const slope = y + 0.24 * x + 6 * Math.sin(x / 19 + y / 45);
    const arc = valueNoise(x, y * 2, 23, 52);
    const wave = mod(Math.floor(slope + 8 * arc + 3 * valueNoise(x, y, 5, 29)), 54);
    if (arc > (calm ? 0.88 : 0.62) && wave < 3) return CODE.REEF;
    if (sub) return sub;
    if (arc > (calm ? 0.76 : 0.51) && wave < 7) return CODE.SHELF;
    if (arc > (calm ? 0.76 : 0.51) && wave < 10) return CODE.DEEP_SH;
    if (!calm && valueNoise(x, slope * 2, 82, 77) > 0.66 && y > 45 && y < height - 45) return CODE.DARK;
    return CODE.DEEP;
  }

  function rig(x, y, side, variant) {
    const u = x - S8_RIG_MIN_X, v = S8_RIG_MAX_X - x;
    const edge = Math.min(u, v, y - S8_RIG_START, S8_RIG_END - y);
    const sun = (u === edge && !side) || (v === edge && side) || S8_RIG_END - y === edge;
    const bay = mod(y - 16, 160);
    const index = Math.floor((y - 16) / 160);
    const layout = (index + 2 * side + variant) % 4;
    if (edge < 5) {
      if (y % 32 < 9 && edge === Math.min(u, v)) return [K, M[3], M[5], M[1], M[2]][edge];
      return (sun ? [M[1], M[4], M[8], M[7], M[2]] : [K, M[1], M[2], M[4], M[1]])[edge];
    }
    // Red and ivory mooring posts, a crane rail and a slotted drain near the sea.
    if (v < 10) {
      if (y % 40 < 12) return y % 40 < 6 ? R[4] : M[8];
      return [M[3], M[6], M[2], K, M[5]][v - 5];
    }
    if (u < 12) {
      if (y % 32 < 4) return [K, M[4], M[6], M[8]][y % 32];
      return [M[0], R[7], R[10], R[8], R[6], K, M[4]][u - 5];
    }
    if (bay < 9) return [K, M[1], M[2], R[1], R[3], R[4], R[5], M[4], M[1]][bay];
    const a = u - 12, b = bay - 9;
    const dx = u - 28;
    if (bay > 124 && bay < 150 && Math.abs(dx) < 14) {
      const lip = Math.min(13 - Math.abs(dx), bay - 125, 149 - bay);
      if (lip < 3) return [M[7], M[1], K][lip];
      if (layout === 0) {
        const d = Math.hypot(dx, bay - 137);
        return d < 4 ? M[5] : d < 8 ? (dx * (bay - 137) > 0 ? R[11] : R[13]) : M[0];
      }
      if (layout === 1) return [K, R[1], R[3], R[4], M[0], M[2], M[4], M[6]][a % 8];
      return [M[0], M[1], M[3], M[5]][b % 4];
    }
    if (layout === 0 || layout === 3) {
      if (a % 16 === 0 || b % 24 === 0) return M[10];
      if (a % 16 === 1 || b % 24 === 23) return M[13];
      if (Math.abs(dx) === 13 && b % 16 < 9) return M[14];
      return slab.sampleAt(x, b);
    }
    if (b % 32 === 0 || Math.abs(dx) === 14) return M[0];
    if (b % 32 === 31) return M[5];
    if (layout === 1 && b % 32 < 5) return (a + b) % 8 < 4 ? R[9] : M[2];
    if (layout === 2 && Math.abs(dx) >= 12) return R[3];
    return metal.sampleAt(x, b);
  }

  function pixel(x, y, ch, solid) {
    const flank = Math.min(x, 270 - x);
    if (solid) return rig(flank, y, Number(x > 135), ch.variant);
    if (ch.variant !== undefined) {
      const d = Math.max(S8_RIG_MIN_X - flank, flank - S8_RIG_MAX_X, S8_RIG_START - y, y - S8_RIG_END);
      const surf = d + Math.floor(valueNoise(x, mod(y, 160), 5, 60) * 4);
      if (surf < 8) return CODE.FOAM + Math.max(0, surf - 3);
      if (d < 10 && ((x > 135) === (flank < S8_RIG_MIN_X) || y < S8_RIG_START)) return CODE.DEEP_SH;
      if (d < 12) return CODE.SHELF;
      // Reuse squalls' 66-row open-ocean swell in the central shipping lane to deduplicate tiles cleanly.
      return swell(x, mod(y, 66 * 16), 66 * 16, false, false);
    }
    return swell(x, y, ch.rows * 16, ch.id === 'eye', true);
  }

  const seaLoop = { id: 'squalls', rows: 66, loop: true, sample: sampler(1), landmarks: {
    window: 456, start: 72, rules: { mooring_buoy: { on: [0], sea: true, seaClear: 20 } },
    xScore: (cx, _type, start) => Math.abs(cx - (start > 400 ? 239 : 31)),
  } };
  const stations = ['derricks', 'radar_fence', 'crane_piers', 'breakwater'];
  const props = ['oil_derrick', 'radar_mast', 'breakwater_crane', 'storm_lighthouse', 'helipad_deck', 'sonar_dome', 'storm_silo'];
  const chunks = [
    seaLoop,
    ...stations.map((id, variant) => ({
      id, variant, rows: 76, sample: sampler(variant * 2),
      landmarks: bays(
        [...props.slice(variant), ...props.slice(0, variant)],
        160,
        variant % 2 ? 227 : 43,
        variant % 2 ? 43 : 227,
        36,
      ),
    })),
    { id: 'eye', rows: 48, loop: true, sample: sampler(7), landmarks: null },
  ];
  // Replace spans clip to the next observed transition even when the player
  // enters a transit before the full 1,216 px breakwater has scrolled past.
  const segments = stations.flatMap(body => [
    { filler: 'squalls', fillerMode: 'world', body, bodyMode: 'replace' },
    { filler: 'squalls', fillerMode: 'world' },
  ]);
  segments[7] = { filler: 'eye', fillerMode: 'world' };
  return hardCoast({
    texture: metal, water, chunks, segments, pixel,
    landmarks: { pack: 'assets/sprites/core_s8-landmarks', spritePrefix: 'v8p_lm_cs8_' },
  });
}
