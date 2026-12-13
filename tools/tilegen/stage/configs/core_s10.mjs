// Crimson Sovereign. The cloudscape is continuous under four segment-anchored
// deck spans. Cast shadows travel with the ship without flattening the clouds.
import {
  Sector10ApexField, S10_DECK_MIN_X, S10_DECK_MAX_X, S10_PROW_LENGTH, prowInset,
} from '../../../../src/render/terrain/sector10Apex.ts';
import { hash } from '../lattice.mjs';
import { CODE, rolesFromRamp } from '../sea.mjs';
import { bays, hardCoast, mod, textureOf } from './core_s7.mjs';

export const mode = 'core';
export const stage = 'core_s10';
export const sectorId = 'sec_10_apex_overlord';
export const materials = ['STRATOSPHERE', 'HULL'];
export const palette = { file: 'assets/palettes/core_s10.json', order: ['sky', 'hull', 'brass'] };

function sampler(segment) {
  const field = new Sector10ApexField();
  field.observeTimeline(sectorId, segment, 0);
  return (x, y) => field.sampleSurfaceAtWorld(Math.floor(x), y) === 'deck' ? 2 : 0;
}

const SKY_ROWS = 54;
const SKY_H = SKY_ROWS * 16;
const flight = sampler(3);
const openSky = sampler(0);

// A long, broken diagonal wall of cumulus. Each bank carries a row of distant
// lobes, a middle body and forward curls. Higher layers reveal a lit gold rim.
function buildBanks() {
  const puffs = [];
  for (const [cx, cy, size, depth] of [
    [56, 105, 94, 0], [248, 185, 86, 0], [174, 215, 52, 0], [117, 490, 95, 0],
    [270, 604, 109, 0], [42, 730, 92, 0], [212, 798, 72, 0],
    [-12, 22, 110, 1], [140, 158, 64, 1], [270, 295, 128, 1],
    [21, 392, 104, 1], [158, 570, 92, 1], [224, 651, 94, 1], [45, 786, 83, 1],
    [258, 46, 86, 2], [15, 170, 102, 2], [42, 311, 49, 2], [235, 435, 106, 2],
    [121, 386, 64, 2], [11, 586, 113, 2], [267, 713, 115, 2], [113, 746, 63, 2],
  ]) {
    for (let i = 0; i < 18; i++) {
      const t = i < 9 ? (i - 4) / 5 : (i - 13) / 5;
      const x = Math.round(cx + size * t);
      const y = Math.round(cy + (hash(i, cx, 58) - 0.5) * size * 0.36 - t * size * 0.22 - (i >= 9 ? size * 0.21 : 0));
      const rx = Math.round(size * (0.23 + hash(i, cy, 39) * 0.25) * (i >= 9 ? 0.48 : 1));
      const ry = Math.round(rx * (0.56 + hash(i, cx, 62) * 0.33));
      puffs.push({ x, y, rx, ry, depth });
    }
  }
  return Array.from({ length: SKY_H }, (_, y) => puffs.filter(p => Math.abs(mod(y - p.y + SKY_H / 2, SKY_H) - SKY_H / 2) <= p.ry + 3));
}

export function define({ P, root }) {
  const { K, ramps: { sky: S, hull: H, brass: G } } = P;
  const clouds = textureOf(root, P, 'core_s6_clouds', S.slice(7, 12));
  const steel = textureOf(root, P, 'core_s6_hull', [H[1], H[2], H[2], H[3], H[3], H[4]]);
  const cloudRows = buildBanks();
  function sky(x, y) {
    const tuft = clouds.sampleRank(x, y) - 2;
    const wave = Math.sin(y * Math.PI / 216 + x / 66) + Math.sin(y * Math.PI / 144 - x / 42);
    let tone = wave > 0.8 ? 3 : wave > -0.6 ? 2 : wave > -1.6 ? 1 : 0;
    if (hash(x, y, 42) > 0.998) tone = 7;
    let layer = -1;
    for (const p of cloudRows[y]) {
      if (Math.abs(x - p.x) > p.rx + 2) continue;
      const dx = (x - p.x) / p.rx;
      const dy = (mod(y - p.y + SKY_H / 2, SKY_H) - SKY_H / 2) / p.ry;
      const r2 = dx * dx + dy * dy + tuft * 0.037 + 0.08 * Math.sin(9 * dx + 5 * dy);
      if (r2 > 1) continue;
      const light = 0.6 * Math.sqrt(1 - r2) + 0.48 * dy - 0.29 * dx + tuft * 0.036;
      const q = light > 0.77 ? 8 : light > 0.68 ? 7 : light > 0.50 ? 6 : light > 0.30 ? 4 : light > 0.03 ? 2 : 0;
      const shade = p.depth === 0 ? 3 + Math.floor(q / 3) : p.depth === 1 ? 5 + Math.floor(q / 1.35) : 6 + q;
      // Faces coalesce within a bank. Only the near bank eclipses a far one.
      tone = layer === p.depth ? Math.max(shade, tone) : shade;
      layer = p.depth;
      if (p.depth === 2 && r2 > 0.83 && dy - dx > 0.4) tone = 14;
    }
    return S[tone];
  }

  function turbines(x, y, dx) {
    // Three inset compressor fans in a split crimson nacelle with gold hoops.
    const slot = mod(y, 192);
    if (slot < 28 || slot > 160) return null;
    const radius = Math.min(17, 4 + Math.floor(Math.min(slot - 28, 160 - slot) / 2));
    const u = Math.abs(dx);
    if (u > radius) return null;
    if (u > radius - 3) return [H[12], H[10], K][u - radius + 2];
    const t = slot - 94;
    if (Math.abs(t) >= 58) return t < 0 ? G[14] : G[5];
    const v = mod(t + 20, 40) - 20;
    if (Math.abs(v) > 16) return [G[3], G[4], G[6], G[2]][Math.abs(v) - 17];
    const d = Math.hypot(dx, v);
    if (d < 4) return d < 2 ? G[5] : G[2];
    if (d < 11) return [H[0], G[8], G[9], G[10], H[4], H[1]][mod(Math.floor(Math.atan2(v, dx) * 24 / Math.PI - d / 2), 6)];
    if (d < 13) return d > 12 ? H[5] : K;
    return x < 135 ? H[11] : H[10];
  }

  function throne(x, y) {
    // Cantilevered command bridge, a glazed observation band and gilded wings.
    const u = Math.abs(x - 135);
    const v = mod(y, 384) - 192;
    const sweep = Math.floor(Math.max(0, u - 22) * 0.46);
    const h = Math.abs(v + sweep);
    if (u > 89 || h > 52 - sweep) return null;
    const rim = Math.min(89 - u, 52 - sweep - h);
    if (rim < 6) return [K, H[1], H[2], G[2], G[5], G[6]][rim];
    if (v + sweep < 0 && rim < 16) return x % 8 < 2 ? H[1] : rim > 13 ? G[11] : rim < 9 ? G[8] : G[9];
    if (u >= 31) {
      if (rim === 18 || rim === 19) return G[5];
      return x % 14 < 2 ? H[9] : v + sweep > 4 ? H[12] : H[11];
    }
    if (u > 25) return [H[9], G[4], G[6], G[3], K][u - 26];
    const diamond = u + Math.abs(v);
    if (diamond < 25) return diamond < 16 ? H[10] : diamond < 20 ? G[5] : H[12];
    return H[3];
  }

  function deck(x, y, id, edge) {
    const u = Math.abs(x - 135);
    if (edge < 9) {
      if (edge === 4 && y % 16 === 3) return G[6];
      return [K, H[2], G[3], G[5], G[6], H[12], H[11], H[10], K][edge];
    }
    if (id === 'golden_bridge') {
      const bridge = throne(x, y);
      if (bridge !== null) return bridge;
    }
    if (id === 'prow') {
      const chevron = y - Math.floor(u * 0.45);
      if (chevron < 9 || chevron === 19) return G[5];
      if (chevron < 18 || u < 8) return H[12];
      return steel.sampleAt(x, y);
    }
    const joint = mod(y, 192);
    if (joint < 12) {
      if (joint > 3 && joint < 9 && x % 16 < 3) return H[6];
      return [K, H[0], H[1], G[2], H[4], H[3], H[3], H[2], H[4], G[4], G[6], K][joint];
    }
    if (u >= 61) {
      if (id === 'engine_farm' || (id === 'flight_line' && (x > 135) === (Math.floor(y / 192) % 2 === 0))) {
        const cowling = turbines(x, y, u - 79);
        if (cowling !== null) return cowling;
      }
      if (u > 94 || u < 64) return H[10];
      if (joint === 27 || joint === 170) return G[3];
      if (id === 'aft_vanes' && joint > 126 && joint < 164) return [K, H[2], H[3], H[5], G[4], G[2]][y % 6];
    }
    // Twin catapult launch rails with recessed shoes and ivory hold lines.
    if (u >= 39 && u <= 60) {
      const a = u - 39;
      if (a === 0 || a === 21) return G[4];
      if (a === 2 || a === 19) return y % 48 < 20 ? H[8] : H[2];
      if (a >= 7 && a <= 14) return [H[5], H[1], K, y % 6 ? H[2] : H[0], H[1], K, H[4], H[1]][a - 7];
      if (joint < 28) return y % 4 === 0 ? H[5] : H[1];
      return H[2];
    }
    // Heraldic central spine. A double swept wing flanks the gold lozenge.
    if (u < 23) {
      if (u > 17) return [H[10], G[5], G[3], H[1], K][u - 18];
      const v = joint - 100;
      const d = Math.abs(v) * 0.55 + u;
      if (d < 13) return d > 8 ? G[6] : d > 5 ? G[3] : H[9];
      if (Math.abs(Math.abs(v) - 40 - u) < 3) return G[5];
      if (u === 15 && y % 12 < 6) return H[13];
      return u > 13 ? H[10] : H[11];
    }
    if (u === 34 && y % 32 < 10) return G[14];
    if (y % 48 === 0 || u === 30) return H[1];
    return steel.sampleAt(x, y);
  }

  function pixel(x, y, ch, solid) {
    if (ch.id === 'sunrise') return sky(x, mod(y, SKY_H));
    const inset = ch.id === 'prow' ? prowInset(y) : 0;
    const edge = Math.min(x - S10_DECK_MIN_X, S10_DECK_MAX_X - x) - inset;
    if (solid) return deck(x, mod(y, ch.rows * 16), ch.id, edge);
    // The hull is lit from port. Its shadow extends southeast, including
    // below the swept shoulders during the approach.
    const reach = ch.id === 'prow' ? Math.min(19, Math.max(0, y)) : 19;
    const shadowInset = ch.id === 'prow' ? prowInset(y + reach) : 0;
    if (x >= S10_DECK_MIN_X + reach + shadowInset && x <= S10_DECK_MAX_X + reach - shadowInset) return CODE.DEEP_SH;
    return CODE.DEEP;
  }

  const body = (id, props) => ({ id, rows: 48, loop: true, sample: flight, landmarks: bays(props, 192, 56, 214) });
  const chunks = [
    { id: 'sunrise', rows: SKY_ROWS, loop: true, sample: openSky, landmarks: null },
    { id: 'prow', rows: S10_PROW_LENGTH / 16 + 1, sample: sampler(2), southSeam: openSky, northSeam: flight, landmarks: null },
    body('flight_line', ['catapult_tower', 'crimson_banner_bay', 'thruster_cowling', 'solar_vane']),
    { id: 'engine_farm', rows: 24, loop: true, sample: flight, landmarks: null },
    {
      id: 'golden_bridge', rows: 48, loop: true, sample: flight,
      landmarks: {
        start: 64, window: 256,
        rules: {
          command_spire: { on: [1], y: [210, 225] },
          reactor_skylight: { on: [1], y: [376, 440] },
          crimson_banner_bay: { on: [1], y: [640, 720] },
        },
        xScore: (cx, type) => Math.abs(cx - (type === 'command_spire' ? 141 : type === 'reactor_skylight' ? 59 : 214)),
      },
    },
    body('aft_vanes', ['solar_vane', 'catapult_tower', 'reactor_skylight', 'thruster_cowling']),
  ];
  const segments = [null, null, 'flight_line', 'engine_farm', 'golden_bridge', 'aft_vanes', null, null].map(body => ({
    filler: 'sunrise', fillerMode: 'world',
    ...(body ? { body, bodyMode: 'overlay', overlayLoop: true } : {}),
    ...(body === 'flight_line' ? { overlaySeam: 'prow' } : {}),
  }));
  return hardCoast({
    texture: steel, water: { roles: rolesFromRamp(S), weave: 'nb3_ocean', waterCodes: [S[0], S[14]] },
    overlayShadow: { code: CODE.DEEP_SH, remap: Object.fromEntries(S.map((code, i) => [code, S[Math.floor(i * 0.43)]])) },
    landmarks: { pack: 'assets/sprites/core_s10-landmarks', spritePrefix: 'v8p_lm_cs10_' },
    chunks, segments, pixel,
  });
}
