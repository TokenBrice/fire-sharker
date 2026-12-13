// Iron Bastion. All sleepers, conductor rails and plate edges are drawn at 1x.
import {
  Sector9BastionField, S9_RAIL_TRACK_CENTERS, S9_RAIL_HALF_WIDTH,
  S9_MOAT_LEFT_MAX_X, S9_MOAT_RIGHT_MIN_X,
} from '../../../../src/render/terrain/sector9Bastion.ts';
import { CODE, rolesFromRamp } from '../sea.mjs';
import { bays, chunksForSegments, hardCoast, mod, textureOf } from './core_s7.mjs';

export const mode = 'core';
export const stage = 'core_s9';
export const sectorId = 'sec_9_iron_bastion';
export const materials = ['MOAT', 'BASTION'];
export const palette = { file: 'assets/palettes/core_s9.json', order: ['sea', 'metal', 'copper'] };

export function define({ P, root }) {
  const { K, ramps: { sea, metal: M, copper: C } } = P;
  const ballast = textureOf(root, P, 'core_s3_ballast', [K, M[0], M[1], M[2], M[3]]);
  const plate = textureOf(root, P, 'core_s6_hull', [M[1], M[2], M[3], M[3], M[4], M[5]]);
  const stone = textureOf(root, P, 'classic_citadel_stone', [M[1], M[2], M[2], M[3], M[4]]);
  const field = new Sector9BastionField();
  const sample = (x, y) => field.sampleSurfaceAtWorld(x, y) === 'water' ? 0 : 2;

  function rail(x, y, offset, elevated) {
    const d = Math.abs(offset);
    const tie = y % 8;
    // Gauge, fishplates, paired dog spikes, and sleepers over crushed slag.
    if (d === 5) return y % 96 === 0 ? M[4] : M[8];
    if (d === 4 || d === 6) return (d === 4) === (offset < 0) ? M[2] : M[5];
    if ((d === 7 || d === 3) && tie === 3) return M[7];
    if (d === 7 && tie === 2) return K;
    if (elevated) return tie < 2 ? M[0] : M[4];
    if (d === S9_RAIL_HALF_WIDTH) return offset < 0 ? M[0] : K;
    if (tie < 4) return [M[10], M[11], M[12], M[14]][tie];
    return ballast.sampleAt(x, y);
  }

  function rampart(x, y, edge) {
    const block = y % 96;
    const step = Math.max(0, Math.min(6, block - 18, 76 - block));
    const inset = edge - step;
    if (inset < 0) return [K, M[1], M[2], M[3], M[4], M[1]][edge];
    if (inset < 5) return x < 135 ? [M[0], M[6], M[5], M[3], M[2]][inset] : [K, M[0], M[1], M[2], M[5]][inset];
    if (inset < 9 && block > 31 && block < 67) {
      if (block % 8 < 2) return M[0];
      return [K, C[12], C[13], M[2]][inset - 5];
    }
    if (edge > 17) {
      if (block % 32 < 5) return [K, M[2], M[3], M[5], M[7]][block % 32];
      return [K, C[1], C[3], C[5], C[2], K, M[4]][edge - 18];
    }
    if (block % 24 === 0 || inset === 9) return M[0];
    if (block % 24 === 23 || inset === 10) return M[5];
    return stone.sampleAt(x, y);
  }

  function crossBeam(x, y, edge) {
    const u = mod(x + 1, 32);
    const v = y % 32;
    const rim = Math.min(v, 31 - v);
    if (rim < 6) return [K, M[0], M[1], M[4], M[5], M[2]][rim];
    if (edge < 12) return edge < 4 ? M[1] : v % 6 < 2 ? C[8] : C[9];
    if (u < 7) return [M[1], M[3], M[5], rim === 9 ? M[8] : M[4], M[3], M[1], K][u];
    if (rim === 6 || rim === 7) return C[rim - 3];
    if (Math.abs(u - 19) <= 2 + Math.floor((v - 8) * 0.6) && Math.abs(u - 19) >= (v - 10) * 0.6) return M[5];
    return M[2];
  }

  function plaza(x, y, ch) {
    const dx = x - (x < 135 ? 101 : 169);
    const u = Math.abs(dx);
    const v = y % 96;
    const bay = Math.floor(y / 96) + (x > 135 ? 1 : 0);
    const d = Math.min(24 - u, v, 95 - v);
    if (d < 2) return d === 0 ? K : M[2];
    const bevel = Math.min(d, Math.floor((d + Math.min(v, 95 - v) + 24 - u - 5) / 2));
    if (bevel < 4) return bevel < 1 ? M[1] : dx < 0 || v > 91 ? M[5] : M[2];
    if (u === 19 && (v === 6 || v === 89)) return M[7];
    if (ch.id === 'transformers' && (bay & 1)) {
      if (u > 16) return M[3];
      if (v < 12 || v > 83) return (x + v) % 9 < 5 ? C[4] : M[1];
      if (v % 24 < 6) return [K, M[2], M[3], u % 9 === 0 ? M[7] : M[4], M[5], K][v % 24];
      return [K, C[1], C[2], C[4], C[5], C[3], C[2], C[1]][mod(dx, 8)];
    }
    if (ch.id === 'armour' && bay % 3 === 1) {
      // Octagonal inspection covers inset into the redoubt.
      const h = Math.abs(v - 48);
      const ring = Math.max(u, h, Math.floor(0.71 * (u + h)));
      if (ring < 19 && ring > 12) return [M[2], C[3], C[4], M[4], M[1], K][ring - 13];
      if (ring <= 12) return u < 2 ? M[1] : h < 3 ? M[5] : M[3];
    }
    if (ch.id === 'marshalling' && bay % 4 === 2) {
      // Two switch blades diverge from a single curved point, with a
      // shallow service trench below. The running rails remain unbroken.
      const blade = Math.abs(u - Math.floor(19 * (v / 96) ** 1.6));
      if (blade < 4) return [M[7], M[4], M[1], K][blade];
      if (v % 6 === 0) return M[2];
    }
    if (ch.id === 'marshalling' && v > 65 && v < 82 && u < 15) {
      if (v === 81) return M[6];
      return v % 4 === 0 ? M[4] : M[1];
    }
    if (u === 17 && v % 32 < 12) return ch.id === 'last_redoubt' ? M[4] : C[3];
    if (ch.id !== 'last_redoubt' && u <= 13 && v < 18 && Math.abs(v + u * 0.55 - 16) < 1.6) return C[5];
    if (ch.id === 'armour' && bay % 3 === 0 && u < 14 && Math.abs(v - 46) < 28) {
      if (u >= 10) return [M[0], C[4], C[2], K][u - 10];
      return [K, M[1], M[2], M[4], M[6], M[4], M[1]][v % 7];
    }
    return plate.sampleAt(x, y);
  }

  function pixel(x, localY, ch, solid) {
    const y = mod(localY, ch.rows * 16);
    const edge = Math.min(x - S9_MOAT_LEFT_MAX_X, S9_MOAT_RIGHT_MIN_X - x) - 1;
    if (!solid) {
      // Recessed pilings descend into the trench, all in the liquid ramp.
      const p = y % 96;
      if (edge > -11 && p > 21 - edge && p < 75 + edge) {
        if (p === 74 + edge || edge === -10) return sea[7];
        return p % 12 < 3 ? sea[3] : sea[1];
      }
      return edge > -9 ? CODE.DEEP_SH : edge < -30 ? CODE.DARK : CODE.DEEP;
    }
    const joint = ch.id === 'bridge_plate' || (ch.id !== 'last_redoubt' && y % 384 >= 320 && y % 384 < 352);
    for (const center of S9_RAIL_TRACK_CENTERS) {
      if (Math.abs(x - center) <= S9_RAIL_HALF_WIDTH) return rail(x, y, x - center, joint);
    }
    if (joint) return crossBeam(x, y, edge);
    if (edge < 25) return rampart(x, y, edge);
    return plaza(x, y, ch);
  }

  const yard = (id, names) => ({
    id, rows: 48, loop: true, sample, landmarks: bays(names, 184, 101, 169, 20),
  });
  const chunks = [
    yard('marshalling', ['signal_gantry', 'switch_house', 'armored_vent', 'crane_hoist']),
    yard('transformers', ['conduit_arch', 'blast_pylon', 'crane_hoist', 'signal_gantry']),
    yard('armour', ['blast_pylon', 'switch_house', 'armored_vent', 'conduit_arch']),
    { id: 'bridge_plate', rows: 2, sample, southSeam: sample, northSeam: sample, landmarks: null },
    { id: 'last_redoubt', rows: 24, loop: true, sample, landmarks: null },
  ];
  const segments = chunksForSegments(['marshalling', 'marshalling', 'transformers', 'transformers',
    'armour', 'armour', 'armour', 'last_redoubt'], 'bridge_plate');
  return hardCoast({
    texture: plate, water: { roles: rolesFromRamp(sea), weave: 'nb3_harbor' },
    landmarks: { pack: 'assets/sprites/core_s9-landmarks', spritePrefix: 'v8p_lm_cs9_' },
    chunks, segments, pixel,
  });
}
