// Volcanic Caldera. Columnar basalt, terraced lava lakes and the extraction works.
import { Sector7VolcanoField, S7_SLAG_LEFT_MAX_X, S7_SLAG_RIGHT_MIN_X } from '../../../../src/render/terrain/sector7Volcano.ts';
import { ORIGIN_X, SEA_ZONE, TILE } from '../../../../src/render/terrain/stageTiles/geometry.ts';
import { quadUpper } from '../coded.mjs';
import { hash } from '../lattice.mjs';
import { loadNb3BiomeTexture, pickNb3Index } from '../nb3_biome_tiles.mjs';
import { CODE, PAT, rolesFromRamp } from '../sea.mjs';

export const mode = 'core';
export const stage = 'core_s7';
export const sectorId = 'sec_7_volcanic_caldera';
export const palette = { file: 'assets/palettes/core_s7.json', order: ['sea', 'basalt', 'steel'] };
export const materials = ['MAGMA', 'BASALT'];

// Shared two-material recipe for the late Core fields. The vertex lattice
// places landmarks, then the coastline is cut again at full pixel resolution.
// This keeps both the straight 1 px lips and angled prow true to the sampler.
export function hardCoast({ texture, water, chunks, segments, landmarks, pixel, overlayShadow }) {
  const dry = texture.codes[2];
  return {
    kit: null,
    water: {
      material: 0, beach: { isSand: () => false, fill: dry, wet: texture.codes.slice(0, 2) },
      ...water,
      // No coast smoothing. Each stage paints its own breakers / shadow below.
      layers: { ...water.layers, paint: () => ({}) },
    },
    semantic: { waterKind: 0, classOf: () => 2, defaultClass: 2, smoothR: 0 },
    material: () => 1,
    repair: () => undefined,
    bases: () => ({ 0: [['open', new Uint8Array(256).fill(CODE.DEEP)]], 1: texture.baseEntries('plate') }),
    pickBase: (m, ids, i, j) => m ? ids[pickNb3Index(i, j)] : ids[0],
    transitions: [{
      lo: 0, up: 1, name: 'lip',
      make: mask => texture.tiles[0].map((c, p) => quadUpper(mask, p % TILE, p >> 4, 0) ? c : CODE.DEEP),
    }],
    landPass(r, W, H, { chunk, sea, wyOfR, worldYOfR }) {
      for (let row = 0; row < H; row++) {
        const y = wyOfR(row);
        const wy = worldYOfR(row);
        for (let col = 0; col < W; col++) {
          const x = col + ORIGIN_X;
          const solid = chunk.sample(x, wy) === 2;
          const code = pixel(x, y, chunk, solid);
          if (!code || sea.isSeaCode(code) === solid) {
            throw new Error(`${chunk.id} at (${x}, ${y}): invalid ${solid ? 'solid' : 'water'} code ${code}`);
          }
          r[row * W + col] = code;
        }
      }
      return { coast: 'analytic' };
    },
    landmarks,
    core: { chunks, segments, overlayShadow },
  };
}

export const mod = (a, n) => ((a % n) + n) % n;
export function textureOf(root, P, name, codes) {
  return loadNb3BiomeTexture(root, `assets/tiles/sources/nb3_${name}.png`, P, codes, {
    mode: 'rank', preserveOrder: true,
  });
}

// Restrict each sprite to a single bay in the stitchable chunk. Alternate
// shoulders so the viewer's eye can follow the clear central line of flight.
export function bays(names, step, left, right, start = 8) {
  return {
    start, window: step,
    rules: Object.fromEntries(names.map((name, i) => [name, { on: [1], y: [start + i * step, start + (i + 1) * step - 1] }])),
    xScore: (cx, _type, y) => Math.abs(cx - (Math.floor((y - start) / step) % 2 ? right : left)),
  };
}

function rockCell(x, y, pitch, height, salt) {
  // Wrapped jittered Voronoi cells. The second-nearest difference makes
  // connected fractures. A light-facing edge gets a thin hot bevel.
  const i = Math.floor(x / pitch), j = Math.floor(y / pitch);
  let best = Infinity, next = Infinity, lit = false, tone = 0;
  for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) {
    const row = mod(b, height / pitch);
    const dx = x - (a + 0.16 + 0.68 * hash(a, row, salt)) * pitch;
    const dy = y - (b + 0.12 + 0.76 * hash(a, row, salt + 1)) * pitch;
    const d = dx * dx + dy * dy;
    if (d < best) {
      next = best;
      best = d;
      lit = dy > dx;
      tone = Math.floor(hash(a, row, salt + 2) * 3);
    } else if (d < next) next = d;
  }
  return { edge: (next - best) / (2 * pitch), lit, tone };
}

// A periodic field with a different central fracture network in each of
// the four variants. Displacements taper to zero at every block boundary.
function molten(x, y, f, v) {
  const a = 2 * Math.PI * x / PAT, b = 2 * Math.PI * y / PAT;
  const phase = v * Math.PI / 2;
  const pulse = f * Math.PI / 2;
  const mix = Math.sin(a / 2) * Math.sin(b / 2);
  const u = a + 0.52 * Math.cos(b + a) + mix * (1.5 * Math.sin(b + phase) + Math.cos(phase + a));
  const t = b + 0.35 * Math.sin(2 * a) + mix * 0.7 * Math.cos(phase - b);
  const cracks = Math.abs(Math.sin(1.9 * Math.sin(u + t) + 2 * u - t) +
    0.47 * Math.cos(3 * t + u) + 0.23 * Math.sin(5 * t - u));
  const heat = Math.sin(u - t) + 0.58 * Math.cos(3 * u + t) + 0.4 * Math.cos(t * 2 - u);
  const line = cracks + 0.035 * Math.sin(pulse - 2 * t + u);
  if (line < 0.10 && heat > 0.85) return 'F1';
  if (line < 0.17 && heat > -0.4) return 'D5';
  if (line < 0.30 || heat > 1.1) return 'D4';
  if (line < 0.47 || heat > 0.6) return 'H2';
  if (line < 0.60 || heat > 0.15) return 'D2';
  return heat < -0.7 ? 'D0' : 'D1';
}

export function define({ P, root }) {
  const { K, ramps: { sea, basalt: B, steel: M } } = P;
  const rock = textureOf(root, P, 'classic_gorge_rock', B.slice(1, 6));
  const shelf = textureOf(root, P, 'classic_desert_rock', B.slice(9, 14));
  const metal = textureOf(root, P, 'core_s3_deck', [M[1], M[2], M[2], M[3], M[3], M[4]]);
  const field = new Sector7VolcanoField();
  const sample = (x, y) => field.sampleSurfaceAtWorld(x, y) === 'slag' ? 0 : 2;

  function basalt(x, y, edge, height, caldera) {
    const noise = rock.sampleRank(x, y) - 2;
    const bench = 18 + 12 * Math.sin(y * Math.PI / 96 + x / 28) + 6 * Math.cos(y * Math.PI / 32);
    const fault = edge - Math.floor(bench + noise);
    if (fault <= 0) {
      const col = rockCell(x, y, 12, height, 45);
      if (edge <= 2 || col.edge < 0.55) return edge < 3 ? B[12 - edge] : B[8];
      if (col.edge < 1.45) return col.lit ? B[13] : B[9];
      return B[9 + col.tone + (shelf.sampleRank(x, y) >= 3 ? 1 : 0)];
    }
    if (fault < 5) return [K, B[0], B[1], B[2], B[6]][fault];
    const cell = rockCell(x, y, 32, height, 103);
    let tone = 2 + cell.tone + Math.sign(noise);
    if (cell.edge < 0.75) tone = 1;
    else if (cell.edge < 2) tone = cell.lit ? 5 : 2;

    // Hand-placed eroded ring vents with a dark throat, scree and ember lip.
    for (const [cx, cy, radius] of caldera) {
      const dx = x - cx, dy = y - cy;
      if (Math.abs(dx) > radius + 6 || Math.abs(dy) > radius) continue;
      const d = Math.hypot(dx, dy * 1.32) + noise * 0.8 + 2 * Math.sin(Math.atan2(dy, dx) * 5);
      if (d > radius) continue;
      const t = d / radius;
      if (t < 0.35) return t > 0.29 && dx > dy ? M[11] : B[8 + (noise > 0 ? 1 : 0)];
      if (t < 0.56) return dx > dy ? B[11 + Math.sign(noise)] : B[0];
      if (t < 0.67) return dx > dy ? B[5] : B[7];
      if (t < 0.92) return dx > dy ? B[1] : B[5 + Math.sign(noise)];
      return dx > dy ? B[0] : B[3];
    }
    return B[tone];
  }

  function extraction(x, y, edge, boss) {
    const u = Math.abs(x - 135);
    const rib = y % 96;
    if (edge < 4) return [M[9], M[11], M[4], K][edge];
    if (edge < 18) {
      if (rib % 24 < 4) return [K, M[3], M[5], M[6]][rib % 24];
      return [K, M[8], M[10], M[12], M[11], M[9], M[8]][(edge - 4) % 7];
    }
    if (edge < 22) return [K, M[2], M[4], M[1]][edge - 18];
    const dy = y % 192 - 96;
    const dx = u - 49;
    const d = Math.hypot(dx, dy);
    if (!boss && d < 26 && (x < 135) !== (Math.floor(y / 192) % 2 === 0)) {
      if (d > 18) return [K, M[3], M[2], M[1], M[10], M[12], M[5], K][Math.floor(d - 18)];
      if (d < 6) return d < 4 ? M[3] : M[5];
      return [M[0], M[1], M[13], M[14], M[3], M[1]][mod(Math.floor(Math.atan2(dy, dx) * 36 / Math.PI + d / 2), 6)];
    }
    if (rib < 8) return [K, M[0], M[1], M[3], x % 9 ? M[4] : K, M[4], M[5], K][rib];
    if (u < 12) return u < 8 ? (rib % 5 < 2 ? M[1] : M[0]) : [M[3], M[5], M[2], K][u - 8];
    if (u === 14 && rib % 24 < 9) return M[12];
    const a = mod(u + 5, 32);
    if (a < 3) return [M[1], K, M[4]][a];
    if (rib === 52 || rib === 53) return rib === 52 ? M[1] : M[4];
    return metal.sampleAt(x, y);
  }

  function pixel(x, localY, ch, solid) {
    const height = ch.rows * TILE;
    const y = mod(localY, height);
    const edge = Math.min(x - S7_SLAG_LEFT_MAX_X, S7_SLAG_RIGHT_MIN_X - x) - 1;
    if (!solid) {
      if (edge >= -3) return CODE.SHELF_SH;
      if (edge >= -6) return CODE.SHELF;
      return CODE.DEEP;
    }
    const { craters, joint, works, boss } = ch;
    // Transverse ceramic expansion joint, bolted treads and heat pipes.
    if (joint || (works && y % 384 >= 352)) {
      const v = y % 32;
      if (v < 6 || v > 27) return [K, M[0], M[1], M[2], M[3], M[5]][Math.min(v, 31 - v)];
      if (x % 32 < 6) return x % 32 === 0 ? K : v % 8 === 0 ? M[6] : M[3];
      if (v < 18) return [M[8], M[9], M[10], M[12], M[11], K][v % 6];
      return v === 26 ? M[5] : v === 22 && x % 8 < 2 ? M[1] : M[3];
    }
    if (works) return extraction(x, y, edge, boss);
    return basalt(x, y, edge, height, craters);
  }

  const joint = { id: 'heat_shield', rows: 2, joint: true, sample, southSeam: sample, northSeam: sample, landmarks: null };
  const shoulders = ['geothermal_vent', 'coolant_silo', 'seismic_tower', 'basalt_monolith'];
  const chunks = [
    { id: 'obsidian_shelf', rows: 48, loop: true, sample, craters: [[170, 165, 39], [162, 454, 50], [166, 628, 25]],
      landmarks: bays(shoulders, 184, 75, 197) },
    { id: 'rift', rows: 48, loop: true, sample, craters: [[160, 99, 52], [181, 173, 19], [117, 302, 36], [147, 485, 54], [98, 670, 32]],
      landmarks: bays(['seismic_tower', 'geothermal_vent', 'basalt_monolith', 'lava_crane'], 184, 76, 196) },
    joint,
    { id: 'heat_exchangers', rows: 48, loop: true, works: true, sample,
      landmarks: bays(['coolant_silo', 'pipe_manifold', 'lava_crane', 'seismic_tower'], 176, 90, 181, 48) },
    { id: 'pressure_vault', rows: 24, loop: true, works: true, boss: true, sample, landmarks: null },
  ];
  const segments = chunksForSegments(['obsidian_shelf', 'obsidian_shelf', 'rift', 'rift', 'rift', 'heat_exchangers', 'heat_exchangers', 'pressure_vault'], joint.id);
  return hardCoast({
    texture: rock, water: { roles: rolesFromRamp(sea), weave: 'molten', layers: { zones: { [SEA_ZONE.DEEP]: molten } } },
    landmarks: { pack: 'assets/sprites/core_s7-landmarks', spritePrefix: 'v8p_lm_cs7_' },
    chunks, segments, pixel,
  });
}

// A physical cross-beam masks arbitrary cuts through the previous elastic act.
export function chunksForSegments(fillers, seam) {
  return fillers.map((filler, i) => i < 2
    ? { filler, fillerMode: 'world' }
    : { filler, fillerMode: 'segment', seam });
}
