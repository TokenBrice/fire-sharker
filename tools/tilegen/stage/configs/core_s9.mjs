// Iron Bastion. 64-row (1,024 px) asymmetric steel-and-concrete rail fortress over flooded blue-black moats.
// Features diagonal rail crossovers, recessed grated coolant canals, stepped artillery casemates,
// bunker blast doors, battle-scarred slabs, searchlight pads & diagonal overhead gantry shadows.
import {
  Sector9BastionField, S9_RAIL_TRACK_CENTERS, S9_RAIL_HALF_WIDTH,
  S9_MOAT_LEFT_MAX_X, S9_MOAT_RIGHT_MIN_X,
} from '../../../../src/render/terrain/sector9Bastion.ts';
import { hash, valueNoise } from '../lattice.mjs';
import { loadNb3BiomeTexture } from '../nb3_biome_tiles.mjs';
import { W3B, loadCodeImage, loadWangStrip, wangComposer } from '../../../artgen/pixellab_w3b_terrain_polish.mjs';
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
  // w3b: PixelLab seamless 64x64 plaza deck plates (alternating per plaza bay) and rampart stonework replace the NB3
  // s9_bastion_armor / s9_moat_slate textures (both NB3 sources stay untouched on disk).
  const plTex = (rel, codes) => loadNb3BiomeTexture(root, rel, P, codes, { mode: 'auto' });
  const plates = W3B.s9.plate.map((rel) => plTex(rel, [K, M[0], M[1], M[2], M[3], M[4], M[5], M[6]]));
  const stone = plTex(W3B.s9.stone, [K, M[0], M[1], M[2], M[3], M[4], M[5]]);
  const plate = plates[0];
  const plateAt = (x, y, bay, isEast, ch) => plates[(bay + (isEast ? 1 : 0) + (ch.salt ?? 0)) & 1].sampleAt(x, y);
  // w3b: PixelLab Pro plate<->ballast Wang set: shattered blast holes where the deck is torn down to slag rubble.
  const blastStrip = loadWangStrip(root, W3B.s9.wang, P);
  // w3b: last_redoubt boss-arena floor plates (armoured blast seal, heavy conduit grate).
  const arena = { seal: loadCodeImage(root, W3B.s9.seal, P), grate: loadCodeImage(root, W3B.s9.grate, P) };
  const field = new Sector9BastionField();
  const sample = (x, y) => field.sampleSurfaceAtWorld(x, y) === 'water' ? 0 : 2;

  // Shadow remap table for diagonal overhead gantry shadow bands across the rail yard.
  const darken = new Map([
    [M[9], M[6]], [M[8], M[5]], [M[7], M[4]], [M[6], M[3]], [M[5], M[2]], [M[4], M[1]], [M[3], M[0]], [M[2], M[0]], [M[1], K],
    [M[14], M[11]], [M[13], M[10]], [M[12], M[10]], [M[11], K],
    [C[6], C[3]], [C[5], C[2]], [C[4], C[1]], [C[3], C[0]], [C[2], C[0]],
    [C[10], C[8]], [C[9], C[7]], [C[14], C[12]], [C[13], C[11]], [C[12], M[0]],
  ]);

  function inGantryShadow(x, y, ch) {
    if (ch.id === 'bridge_plate' || ch.id === 'last_redoubt') return false;
    const h = ch.rows * 16;
    const bands = ch.id === 'marshalling' ? [210, 680] : ch.id === 'transformers' ? [340, 820] : [180, 560, 890];
    for (const cy of bands) {
      const d = mod(y - cy - Math.floor((x - 135) * 0.28) + h / 2, h) - h / 2;
      if (Math.abs(d) < 12) {
        // Truss shadow gaps let light through at intervals
        if (Math.abs(d) > 6 || (x + y) % 14 < 10) return true;
      }
    }
    return false;
  }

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

  function rampart(x, y, edge, ch) {
    const isWest = x < 135;
    const sec = Math.floor(y / 128);
    const block = y % 128;
    const asym = (sec + (isWest ? 0 : 1) + (ch.salt ?? 0)) % 3;
    const step = Math.max(0, Math.min(7, block - 16, 110 - block));
    const inset = edge - step;

    // Asymmetric moat floodgate sluices & armored parapet embrasures
    if (asym === 1 && block >= 38 && block <= 90 && edge >= 4 && edge <= 19) {
      const sRim = Math.min(edge - 4, 19 - edge, block - 38, 90 - block);
      if (sRim < 2) return sRim === 0 ? K : M[6];
      if (edge >= 7 && edge <= 16) {
        // Grated drainage channel draining into moat (strictly non-water metal/teal codes!)
        return block % 5 < 2 ? M[3] : C[11];
      }
      return M[2];
    }

    if (inset < 0) return [K, M[1], M[2], M[3], M[4], M[1], M[0]][edge % 7];
    if (inset < 5) return isWest ? [M[0], M[6], M[5], M[3], M[2]][inset] : [K, M[0], M[1], M[2], M[5]][inset];
    if (inset < 9 && block > 28 && block < 98) {
      if (block % 10 < 2) return M[0];
      return [K, C[12], C[13], M[2]][inset - 5];
    }
    if (edge > 17) {
      if (block % 32 < 5) return [K, M[2], M[3], M[5], M[7]][block % 32];
      return [K, C[1], C[3], C[5], C[2], K, M[4]][edge - 18];
    }
    // Weathered bastion parapet stonework with occasional blast scarring
    const scar = valueNoise(x, y, 14, 71 + (ch.salt ?? 0));
    if (scar > 0.84) return M[10];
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

  // Asymmetric architectural set-pieces inside the twin inter-track plazas (centered at x=101 and x=169).
  function plaza(x, y, ch) {
    const isEast = x > 135;
    const cx = isEast ? 169 : 101;
    const dx = x - cx;
    const u = Math.abs(dx);
    const cellH = 128;
    const v = y % cellH;
    const bay = Math.floor(y / cellH);
    // w3b: last_redoubt arena bays (alternating) carry a PixelLab arena plate instead of a coded set-piece
    const kind = isArenaBay(ch, bay, isEast) ? -1 : (bay * 3 + (isEast ? 2 : 0) + (ch.salt ?? 0)) % 7;

    // 1. Diagonal rail crossover connecting adjacent running tracks (68 <-> 135 or 135 <-> 202)
    if ((ch.id === 'marshalling' && (bay === 1 || bay === 5)) || (ch.id === 'transformers' && bay === 3 && isEast)) {
      const dir = (bay + (isEast ? 1 : 0)) % 2 === 0 ? 1 : -1;
      const targetDx = dir * (v - cellH / 2) * 0.56;
      const dist = Math.abs(dx - targetDx);
      if (Math.abs(dist - 5) <= 1.1) return M[8]; // steel switch rails
      if (Math.abs(dist - 7) <= 1.0) return K;
      if (dist < 8) {
        if ((v + Math.floor(dx * 0.5)) % 7 < 3) return M[12]; // angled hardwood sleepers
        return ballast.sampleAt(x, y);
      }
    }

    const d = Math.min(24 - u, v, cellH - 1 - v);
    if (d < 2) return d === 0 ? K : M[2];
    const bevel = Math.min(d, Math.floor((d + Math.min(v, cellH - 1 - v) + 24 - u - 5) / 2));
    if (bevel < 4) return bevel < 1 ? M[1] : dx < 0 || v > cellH - 5 ? M[5] : M[2];
    if (u === 19 && (v === 6 || v === cellH - 7)) return M[7];
    const arenaCode = arenaPlate(x, y, ch);
    if (arenaCode) return arenaCode;

    // 2. Recessed coolant canal with industrial steel grating (non-water codes!)
    if (kind === 0 && v > 18 && v < 110 && u < 16) {
      const rim = Math.min(15 - u, v - 19, 109 - v);
      if (rim < 3) return [M[6], M[1], K][rim];
      if (u % 5 === 0 || v % 8 === 0) return M[4]; // steel walkway grating bars
      if (u % 5 === 1 || v % 8 === 1) return K;
      return (v + u) % 6 < 2 ? C[12] : C[11]; // deep dark-teal recessed coolant below grate
    }

    // 3. Stepped octagonal artillery casemate pad
    if (kind === 1 && v > 22 && v < 106) {
      const h = Math.abs(v - 64);
      const ring = Math.max(u, h, Math.floor(0.71 * (u + h)));
      if (ring <= 21 && ring > 15) return [M[5], M[3], C[3], C[4], M[1], K][ring - 16];
      if (ring <= 15 && ring > 9) return (dx + v) % 7 === 0 ? M[6] : M[2];
      if (ring <= 9) return ring > 7 ? K : u < 2 || h < 2 ? M[4] : M[1];
    }

    // 4. Recessed bunker blast doors with twin bolted armored leaves & warning chevron sill
    if (kind === 2 && v > 16 && v < 112 && u < 18) {
      const rim = Math.min(17 - u, v - 17, 111 - v);
      if (rim < 3) return [M[5], M[2], K][rim];
      if (v < 24 || v > 104) return (x + v) % 8 < 4 ? C[5] : M[1]; // amber-copper threshold stripes
      if (u <= 1) return K; // center blast-door seam
      if (u === 2) return dx < 0 ? M[6] : M[1];
      if (v % 18 === 0) return M[1];
      if (v % 18 === 1) return M[5];
      if ((u === 6 || u === 12) && v % 18 === 9) return M[7]; // recessed blast-door bolts
      return M[3];
    }

    // 5. High-voltage copper transformer manifold trench
    if ((kind === 3 || ch.id === 'transformers' && kind === 5) && v > 14 && v < 114 && u < 17) {
      if (v < 22 || v > 106) return (x + v) % 9 < 5 ? C[4] : M[1];
      if (v % 24 < 6) return [K, M[2], M[3], u % 8 === 0 ? M[7] : M[4], M[5], K][v % 24];
      return [K, C[1], C[2], C[4], C[5], C[3], C[2], C[1]][mod(dx, 8)];
    }

    // 6. Circular searchlight plinth pad with pale-teal glass reflector ring & power conduits
    if (kind === 4 && v > 26 && v < 102) {
      const dPad = Math.hypot(dx, v - 64);
      if (dPad < 16) {
        if (dPad > 13.5) return K;
        if (dPad > 11) return dx < (v - 64) ? M[6] : M[2];
        if (dPad > 8) return M[1];
        if (dPad > 5) return C[12];
        return dPad < 3 ? C[14] : C[13];
      }
      if (u < 3 && v >= 80 && v < 102) return u === 0 ? C[4] : M[1]; // cable conduit
    }

    // 7. Battle-scarred concrete & welded armor deck plates (deterministic per full x,y so zero repeating checkerboards!)
    const scar = valueNoise(x + (ch.salt ?? 0) * 19, y, 22, 137);
    // w3b: PixelLab Wang blast holes (deck torn down to slag rubble) replace the coded crater discs
    if (ch.id !== 'last_redoubt') {
      const c = blastHoles(ch)(x, y);
      if (c !== null) return c;
    }
    if (scar > 0.72) {
      // Bolted field-repair steel patch plate
      const px = mod(x + bay * 5, 16), py = mod(y + bay * 7, 20);
      if (px === 0 || py === 0) return K;
      if (px === 1 || py === 1) return M[6];
      if ((px === 3 || px === 13) && (py === 3 || py === 17)) return M[7];
      return M[4];
    }
    if (u === 17 && v % 32 < 12) return ch.id === 'last_redoubt' ? M[4] : C[3];
    return plateAt(x, y, bay, isEast, ch);
  }

  /** w3b: one shattered blast hole per plaza bay (vertex lattice; sometimes two vertices long). */
  const blastCache = new Map();
  function blastHoles(ch) {
    if (!blastCache.has(ch.id)) {
      const salt = ch.salt ?? 0;
      const rows = ch.rows;
      const upper = (i, j) => {
        const jj = mod(j, rows);
        const bay = Math.floor(jj / 8);
        const e = i >= 9 ? 1 : 0;
        if (i !== (e ? 10 : 6) + (hash(bay, e + 3, 71 + salt) < 0.5 ? 0 : 1)) return false;
        const j0 = bay * 8 + 2 + Math.floor(hash(bay, e + 5, 73 + salt) * 4);
        return jj === j0 || (jj === j0 + 1 && hash(bay, e + 7, 79 + salt) < 0.45);
      };
      blastCache.set(ch.id, wangComposer({
        strip: blastStrip, upper,
        lowerCodes: [M[2], M[3], M[4], M[5]], // M1 stays: the strip's lit plate lip along the torn edge
        lowerAt: (x, y) => plateAt(x, y, Math.floor(mod(y, rows * 16) / 128), x > 135, ch),
      }));
    }
    return blastCache.get(ch.id);
  }

  /** w3b: last_redoubt arena plates — alternating plaza bays carry the blast seal / conduit grate (centred, v = 64). */
  const isArenaBay = (ch, bay, isEast) => ch.id === 'last_redoubt' && (bay + (isEast ? 1 : 0)) % 2 === 0;
  function arenaPlate(x, y, ch) {
    const isEast = x > 135;
    const bay = Math.floor(y / 128);
    if (!isArenaBay(ch, bay, isEast)) return null;
    const st = (bay >> 1) % 2 ? arena.grate : arena.seal;
    const sx = x - (isEast ? 169 : 101) + (st.w >> 1);
    const sy = 64 + (st.h >> 1) - 1 - (y % 128);
    if (sx < 0 || sx >= st.w || sy < 0 || sy >= st.h) return null;
    return st.at(sx, sy) || null;
  }

  function pixel(x, localY, ch, solid) {
    const y = mod(localY, ch.rows * 16);
    const edge = Math.min(x - S9_MOAT_LEFT_MAX_X, S9_MOAT_RIGHT_MIN_X - x) - 1;
    if (!solid) {
      // Recessed pilings & buttress arches descend into the flooded blue-black moat, strictly in the sea ramp.
      const p = y % 128;
      if (edge > -13 && p > 22 - edge && p < 102 + edge) {
        if (p === 101 + edge || edge === -12) return sea[7];
        if (p % 16 < 3) return sea[4];
        return edge > -6 ? sea[2] : sea[1];
      }
      return edge > -10 ? CODE.DEEP_SH : edge < -28 ? CODE.DARK : CODE.DEEP;
    }
    const joint = ch.id === 'bridge_plate' || (ch.id !== 'last_redoubt' && y % 512 >= 480);
    let c;
    let onRail = false;
    for (const center of S9_RAIL_TRACK_CENTERS) {
      if (Math.abs(x - center) <= S9_RAIL_HALF_WIDTH) {
        c = rail(x, y, x - center, joint);
        onRail = true;
        break;
      }
    }
    if (!onRail) {
      if (joint) c = crossBeam(x, y, edge);
      else if (edge < 25) c = rampart(x, y, edge, ch);
      else c = plaza(x, y, ch);
    }
    if (inGantryShadow(x, y, ch)) {
      const dark = darken.get(c);
      if (dark !== undefined) return dark;
    }
    return c;
  }

  const yard = (id, salt, names) => ({
    id, salt, rows: 64, loop: true, sample, landmarks: bays(names, 160, 101, 169, 28),
  });
  const chunks = [
    yard('marshalling', 0, ['signal_gantry', 'switch_house', 'armored_casemate', 'crane_hoist', 'searchlight_tower', 'laser_gate_pylon']),
    yard('transformers', 3, ['conduit_arch', 'laser_gate_pylon', 'radar_array', 'armored_casemate', 'signal_gantry', 'searchlight_tower']),
    yard('armour', 5, ['blast_pylon', 'searchlight_tower', 'armored_casemate', 'armored_vent', 'laser_gate_pylon', 'radar_array']),
    { id: 'bridge_plate', salt: 1, rows: 2, sample, southSeam: sample, northSeam: sample, landmarks: null },
    { id: 'last_redoubt', salt: 7, rows: 32, loop: true, sample, landmarks: null },
  ];
  const segments = chunksForSegments(['marshalling', 'marshalling', 'transformers', 'transformers',
    'armour', 'armour', 'armour', 'last_redoubt'], 'bridge_plate');
  return hardCoast({
    texture: plate, water: { roles: rolesFromRamp(sea), weave: 'nb3_harbor' },
    landmarks: { pack: 'assets/sprites/core_s9-landmarks', spritePrefix: 'v8p_lm_cs9_' },
    chunks, segments, pixel,
  });
}
