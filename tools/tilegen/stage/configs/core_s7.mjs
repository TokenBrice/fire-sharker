// Volcanic Caldera. Stepped basalt strata, cooled-crust magma troughs, anchored gantry abutments and extraction works.
import {
  Sector7VolcanoField, S7_SLAG_LEFT_MAX_X, S7_SLAG_RIGHT_MIN_X,
  S7_GANTRY_OFFSET_Y, S7_GANTRY_SPACING_Y,
} from '../../../../src/render/terrain/sector7Volcano.ts';
import { ORIGIN_X, SEA_ZONE, TILE } from '../../../../src/render/terrain/stageTiles/geometry.ts';
import { quadUpper } from '../coded.mjs';
import { hash, valueNoise } from '../lattice.mjs';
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

// Cooled dark obsidian-slag crust threaded by thin glowing magma fissures, driven by NB3 `nb3_s7_magma_crust.png`.
// Tuned to S3/S7 luminance discipline (outer-14% lava avgLum <= 0.16, bright(>0.65) <= 1.5%, hotOrange <= 14%).
function makeMolten(magma) {
  return function molten(x, y, f, v) {
    const a = 2 * Math.PI * x / PAT, b = 2 * Math.PI * y / PAT;
    const phase = v * Math.PI / 2;
    const pulse = f * Math.PI / 2;
    const mix = Math.sin(a / 2) * Math.sin(b / 2);
    const u = a + 0.52 * Math.cos(b + a) + mix * (1.4 * Math.sin(b + phase) + Math.cos(phase + a));
    const t = b + 0.35 * Math.sin(2 * a) + mix * 0.7 * Math.cos(phase - b);
    // Sample seamless 48x48 NB3 cooled magma crust texture (ranks 0..4, higher = glowing ember vein)
    const nbRank = magma.sampleRank(x + v * 16, y + v * 16);
    const cracks = Math.abs(Math.sin(1.9 * Math.sin(u + t) + 2 * u - t) +
      0.47 * Math.cos(3 * t + u) + 0.23 * Math.sin(5 * t - u));
    const heat = Math.sin(u - t) + 0.58 * Math.cos(3 * u + t) + 0.4 * Math.cos(t * 2 - u);
    const line = cracks + 0.03 * Math.sin(pulse - 2 * t + u) - (nbRank >= 3 ? 0.08 : 0);
    if (line < 0.035 && heat > 1.05 && nbRank >= 3) return 'F0';
    if (line < 0.075 && heat > 0.45) return 'D5';
    if ((line < 0.13 && heat > -0.15) || (nbRank >= 4 && heat > 0.25)) return 'D4';
    if (line < 0.22 && heat > -0.65) return 'D3';
    if (line < 0.34 || nbRank >= 3 || heat > 1.05) return 'D2';
    return nbRank === 0 || heat < -0.15 ? 'D0' : 'D1';
  };
}

// Directional crater lighting across 5 shaded bands aligned to sunDir [-0.66, -0.75].
function sunBand(dx, dy, d, invert = false) {
  const dot = ((-0.66 * dx - 0.75 * dy) / Math.max(1, d)) * (invert ? -1 : 1);
  return Math.max(0, Math.min(4, Math.floor((dot + 1) * 2.5)));
}

export function define({ P, root }) {
  const { K, ramps: { sea, basalt: B, steel: M } } = P;
  const rock = textureOf(root, P, 's7_basalt', B.slice(1, 6));
  const magma = textureOf(root, P, 's7_magma_crust', sea.slice(0, 5));
  const molten = makeMolten(magma);
  const shelf = textureOf(root, P, 'classic_desert_rock', B.slice(8, 13));
  const metal = textureOf(root, P, 'core_s3_deck', [M[1], M[2], M[2], M[3], M[3], M[4]]);
  const field = new Sector7VolcanoField();
  const sample = (x, y) => field.sampleSurfaceAtWorld(x, y) === 'slag' ? 0 : 2;
  const bossSample = () => 2;

  // Dressed-basalt + steel cantilever bridge abutment aligned to world-Y slag_gantry spans:
  // even slot (y = 192 mod 768) -> west rim x in [39..54]; odd slot (y = 576 mod 768) -> east rim x in [216..231].
  function gantryAbutment(x, y, isWest) {
    const cy = isWest ? S7_GANTRY_OFFSET_Y : S7_GANTRY_OFFSET_Y + S7_GANTRY_SPACING_Y;
    const dy = y - cy;
    const ady = Math.abs(dy);
    if (ady > 16) return null;
    const depth = isWest ? x - (S7_SLAG_LEFT_MAX_X + 1) : (S7_SLAG_RIGHT_MIN_X - 1) - x;
    if (depth < 0 || depth > 15) return null;
    // Stepped outer dressed-basalt wing buttresses
    const halfH = depth < 6 ? 16 : depth < 12 ? 14 : 11;
    if (ady > halfH) return null;
    if (ady === halfH || depth === 15) return dy > 0 || !isWest ? K : B[5];
    if (depth === 0) return ady < 12 ? M[4] : B[2];
    if (ady >= halfH - 2) return dy < 0 ? B[6] : B[1];
    // Bolted steel cantilever anchor seat locked into the basalt pier
    if (ady <= 10 && depth <= 11) {
      if (ady === 10 || depth === 11) return dy > 0 ? K : M[5];
      if (ady === 9 || depth === 10) return M[3];
      if ((ady === 6 || ady === 2) && (depth === 3 || depth === 7)) return M[7]; // anchor bolts
      if (ady <= 4) return depth % 4 === 0 ? M[1] : M[10]; // copper thermal expansion shoe
      return M[2];
    }
    return depth % 3 === 0 ? B[2] : B[4];
  }

  function basalt(x, y, edge, height, caldera) {
    const isWest = x < 135;
    const abut = gantryAbutment(x, y, isWest);
    if (abut !== null) return abut;

    const noise = rock.sampleRank(x, y) - 2;
    const bench = 16 + 10 * Math.sin(y * Math.PI / 96 + x / 28) + 5 * Math.cos(y * Math.PI / 32);
    const fault = edge - Math.floor(bench + noise);

    // Muted volcanic tuff shoreline shelf with stepped ledges & jagged cooling cracks (no Voronoi pavers).
    if (fault <= 0) {
      if (edge <= 1) return edge === 0 ? B[10] : B[9];
      const stepWarp = y * 0.14 + 2.8 * Math.sin(x * 0.11 + y * 0.03) + 1.6 * Math.cos(y * 0.065 - x * 0.05);
      const frac = stepWarp - Math.floor(stepWarp);
      const fissure = Math.abs(Math.sin(x * 0.13 - y * 0.07 + 1.4 * valueNoise(x, y, 16, 41)));
      if (fissure < 0.09) return B[8];
      if (frac < 0.12) return K;
      if (frac < 0.24) return B[12];
      return shelf.sampleAt(x, y);
    }
    if (fault < 5) return [K, B[0], B[1], B[2], B[5]][fault];

    // Stepped volcanic basalt strata + jagged cooling fissures across the plateau.
    const wyRad = 2 * Math.PI * y / height;
    const warpX = 14 * Math.sin(wyRad * 2 + x * 0.025) + 6 * Math.cos(wyRad * 5 - x * 0.06);
    const warpY = 10 * Math.cos(wyRad * 3 - x * 0.03) + 5 * Math.sin(x * 0.07 + wyRad * 4);
    const terraceCoord = (y * 0.055 + x * 0.022 + warpY * 0.055 + noise * 0.12);
    const terraceFrac = terraceCoord - Math.floor(terraceCoord);
    const strataLevel = Math.floor(terraceCoord) & 3;

    // Jagged multi-scale cooling fractures
    const crackA = Math.abs(Math.sin((x + warpX) * 0.085 - (y + warpY) * 0.045));
    const crackB = Math.abs(Math.sin((x - warpX * 0.6) * 0.055 + (y + warpY * 0.8) * 0.095));
    const crack = Math.min(crackA, crackB);

    let tone = 2 + (strataLevel === 0 ? 0 : strataLevel === 2 ? 1 : 0) + (noise > 0 ? 1 : noise < -1 ? -1 : 0);
    if (terraceFrac < 0.09) tone = 0; // crisp cliff undercut shadow
    else if (terraceFrac < 0.18) tone = 5; // sunlit basalt ledge lip
    else if (terraceFrac < 0.27) tone = 4;
    else if (crack < 0.065) return crack < 0.03 ? B[8] : B[0]; // deep jagged cooling fissure
    else if (crack < 0.12) tone = Math.min(5, tone + 1); // cleaved bevel highlight

    // Eroded volcanic ring vents with smooth 5-band directional dot-product lighting.
    const outerLit = [B[0], B[1], B[2], B[4], B[6]];
    const rimLit = [B[2], B[3], B[5], B[6], B[7]];
    const innerLit = [B[0], B[1], B[8], B[10], B[12]];
    for (const [cx, cy, radius] of caldera) {
      const dx = x - cx, dy = y - cy;
      if (Math.abs(dx) > radius + 8 || Math.abs(dy) > radius + 4) continue;
      const ang = Math.atan2(dy, dx);
      const d = Math.hypot(dx, dy * 1.24) + noise * 0.7 + 1.8 * Math.sin(ang * 5) + 0.9 * Math.cos(ang * 3);
      if (d > radius) continue;
      const t = d / radius;
      const bandOut = sunBand(dx, dy, d, false);
      const bandIn = sunBand(dx, dy, d, true); // concave pit catches light on SE wall
      if (t < 0.28) return t > 0.22 && bandIn >= 3 ? B[10] : B[8];
      if (t < 0.54) return innerLit[bandIn];
      if (t < 0.68) return rimLit[bandOut];
      if (t < 0.92) return outerLit[bandOut];
      return bandOut <= 1 ? K : B[1];
    }
    return B[Math.max(0, Math.min(6, tone))];
  }

  function extraction(x, y, edge, boss) {
    if (!boss) {
      const abut = gantryAbutment(x, y, x < 135);
      if (abut !== null) return abut;
    }
    const u = Math.abs(x - 135);
    const rib = y % 96;
    if (boss) {
      // Full-width Caldera Behemoth armored extraction vault deck (x in [0..270], 100% solid!).
      // Outer basalt-and-steel bastion flanks carry the boss's ±86 px outer treads cleanly.
      const flankEdge = Math.max(0, Math.min(x, 270 - x));
      if (flankEdge < 6) return [K, B[0], B[1], M[1], M[3], M[5]][flankEdge];
      if (u >= 92) {
        // Heavy tread-bearing steel gantry piers & basalt anchor blocks on outer flanks
        if (rib < 10) return [K, M[0], M[2], M[4], M[5], M[4], M[2], M[1], K, B[1]][rib];
        if (u >= 116) {
          const b = mod(y, 48);
          if (b < 4) return [K, B[1], B[4], B[5]][b];
          return rock.sampleAt(x, y);
        }
        if (u === 95 || u === 112) return M[5];
        if (u === 96 || u === 111) return K;
        return rib % 12 < 3 ? M[3] : M[1];
      }
      if (u >= 74 && u < 92) {
        // Twin armored treadways beneath S7 boss tracks
        if (u === 74 || u === 91) return K;
        if (u === 75 || u === 90) return M[6];
        if (rib % 16 < 3) return [K, M[4], M[5]][rib % 16];
        if (u >= 80 && u <= 85) return rib % 8 < 4 ? M[9] : M[1];
        return M[2];
      }
      if (rib < 8) return [K, M[0], M[1], M[3], x % 9 ? M[4] : K, M[4], M[5], K][rib];
      if (u < 14) return u < 9 ? (rib % 6 < 2 ? M[1] : M[0]) : [M[3], M[5], M[2], K, M[10]][u - 9];
      if (u === 16 && rib % 24 < 9) return M[12];
      const a = mod(u + 5, 32);
      if (a < 3) return [M[1], K, M[4]][a];
      if (rib === 52 || rib === 53) return rib === 52 ? M[1] : M[4];
      return metal.sampleAt(x, y);
    }

    if (edge < 4) return [M[9], M[11], M[4], K][edge];
    if (edge < 18) {
      if (rib % 24 < 4) return [K, M[3], M[5], M[6]][rib % 24];
      return [K, M[8], M[10], M[12], M[11], M[9], M[8]][(edge - 4) % 7];
    }
    if (edge < 22) return [K, M[2], M[4], M[1]][edge - 18];
    const dy = y % 192 - 96;
    const dx = u - 49;
    const d = Math.hypot(dx, dy);
    if (d < 26 && (x < 135) !== (Math.floor(y / 192) % 2 === 0)) {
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
      // Cast dark recessed shadow directly beneath each world-aligned slag_gantry span.
      const isWest = x <= S7_SLAG_LEFT_MAX_X;
      const cy = isWest ? S7_GANTRY_OFFSET_Y : S7_GANTRY_OFFSET_Y + S7_GANTRY_SPACING_Y;
      if (Math.abs(y - cy) <= 14) return CODE.DEEP_SH;
      if (edge >= -2) return CODE.SHELF_SH;
      if (edge >= -4) return CODE.DEEP_SH;
      return CODE.DEEP;
    }
    const { craters, joint, works, boss } = ch;
    // Transverse ceramic expansion joint, bolted treads and heat pipes.
    if (joint || (works && !boss && y % 384 >= 352)) {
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
  const vaultSeam = { id: 'vault_seam', rows: 2, joint: true, sample: bossSample, southSeam: sample, northSeam: bossSample, landmarks: null };
  const chunks = [
    {
      id: 'obsidian_shelf', rows: 48, loop: true, worldOriginY: 0, sample,
      craters: [[168, 130, 38], [108, 326, 32], [164, 488, 48], [116, 650, 28]],
      landmarks: bays(['geothermal_vent', 'caldera_fissure', 'basalt_monolith', 'seismic_tower', 'coolant_silo'], 144, 78, 192, 24),
    },
    {
      id: 'rift', rows: 48, loop: true, worldOriginY: 0, sample,
      craters: [[158, 96, 48], [182, 210, 22], [112, 324, 38], [154, 494, 50], [102, 662, 34]],
      landmarks: bays(['slag_crucible', 'caldera_fissure', 'basalt_monolith', 'lava_crane', 'geothermal_vent'], 144, 78, 192, 24),
    },
    joint,
    vaultSeam,
    {
      id: 'heat_exchangers', rows: 48, loop: true, worldOriginY: 0, works: true, sample,
      landmarks: bays(['coolant_silo', 'pipe_manifold', 'slag_crucible', 'magma_sluice', 'slag_kiln'], 140, 88, 182, 36),
    },
    { id: 'pressure_vault', rows: 24, loop: true, works: true, boss: true, sample: bossSample, landmarks: null },
  ];
  // World-anchored 48-row (768 px = 2x384 px) chunks lock every basalt/steel abutment 1:1 to slag_gantry spans.
  const segments = [
    { filler: 'obsidian_shelf', fillerMode: 'world' },
    { filler: 'obsidian_shelf', fillerMode: 'world' },
    { filler: 'rift', fillerMode: 'world', body: 'heat_shield', bodyMode: 'replace' },
    { filler: 'rift', fillerMode: 'world' },
    { filler: 'rift', fillerMode: 'world' },
    { filler: 'heat_exchangers', fillerMode: 'world', body: 'heat_shield', bodyMode: 'replace' },
    { filler: 'heat_exchangers', fillerMode: 'world' },
    { filler: 'pressure_vault', fillerMode: 'segment', seam: 'vault_seam', suppressBridges: true },
  ];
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
