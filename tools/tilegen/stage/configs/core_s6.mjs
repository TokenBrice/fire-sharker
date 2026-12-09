// Core Sector 6 ("Sky Citadel Otakebi", sec_6_sky_citadel) stage tile config (plan §5.3, task g6).
// Three depth planes drawn into the tile layer:
//   (1) Deep royal-cerulean-to-indigo void with a faint, low-contrast distant land/sea patchwork seen through cloud gaps.
//   (2) Two-tier hard-edged 16-bit cumulus cloud deck (PixelLab Wang kit + sculpted non-repeating 1152 px banks):
//       cool slate-blue lower shelves + big sunlit warm-cream upper banks casting crisp shadows down-right.
//   (3) Sky Citadel flying fortress architecture (coded exact geometry in tools/artgen/stages/core_s6_deck.mjs):
//       armoured gunmetal decks, gilded brass gunwales/arches/buttresses, crimson heraldry, twin launch catapults,
//       recessed fighter hangars, glowing amber engine nacelles, and a 22 px SE cast shadow falling onto the clouds.
//
// Build: `node tools/tilegen/stage/build.mjs core_s6 [--preview <dir>] [--check]`.
import {
  S6_DECK_MAX_X,
  S6_DECK_MIN_X,
} from '../../../../src/render/terrain/sector6Sky.ts';
import { TILE } from '../../../../src/render/terrain/stageTiles/geometry.ts';
import { CLOUD_ROWS, cloudTierAt, paintSkyAndClouds } from '../../../artgen/stages/core_s6_clouds.mjs';
import { paintCitadelDeck } from '../../../artgen/stages/core_s6_deck.mjs';
import { CODE } from '../sea.mjs';

export const mode = 'core';
export const stage = 'core_s6';
export const sectorId = 'sec_6_sky_citadel';
export const palette = { file: 'assets/palettes/core_s6.json', order: ['sky', 'steel', 'citadel'] };

/** Lattice materials (ids = index). SKY, CLOUD_LO, CLOUD_HI are all cloud_abyss (waterCodes); DECK is solid. */
export const materials = ['SKY', 'CLOUD_LO', 'CLOUD_HI', 'DECK'];
const [SKY, CLOUD_LO, CLOUD_HI, DECK] = materials.map((_, i) => i);

const K_SKY = 0;
const K_DECK = 4;

// ── Chunk samplers ───────────────────────────────────────────────────────────────────────────────────────────────

function skyOnlySampler() {
  return K_SKY;
}

function deckSpanSampler(minLocalY, maxLocalY) {
  return (x, worldY) => {
    if (x >= S6_DECK_MIN_X && x <= S6_DECK_MAX_X && worldY >= minLocalY && worldY <= maxLocalY) return K_DECK;
    return K_SKY;
  };
}

function deckCheckPoints(rows, worldOriginY, minDeckWy, maxDeckWy) {
  const pts = [];
  for (let localY = 4; localY < rows * TILE; localY += 8) {
    const wy = worldOriginY + localY;
    const isDeckY = wy >= minDeckWy && wy <= maxDeckWy;
    for (const x of [6, 18, 26, 244, 254, 264]) {
      pts.push({ x, y: localY, kind: K_SKY, water: true });
    }
    for (const x of [30, 48, 65, 81, 108, 135, 162, 194, 205, 222, 240]) {
      pts.push({ x, y: localY, kind: isDeckY ? K_DECK : K_SKY, water: !isDeckY });
    }
  }
  return pts;
}

// Keep deck landmarks off the active hangar/nacelle/cupola bays and central flight runway spine so every
// landmark sits cleanly on an open armoured deck plaza!
const OUTER_PLAZA_EXCLUSIONS = [
  // Central spine & catapult corridors
  ...[40, 120, 200, 280, 350].map((y) => ({ id: 'runway', x: 135, y })),
  // Active hangar bays: bay 0 (y 22..78) left, bay 1 (y 150..206) right, bay 2 (y 278..334) left
  { id: 'hangar_0l', x: 62, y: 50 },
  { id: 'hangar_1r', x: 208, y: 178 },
  { id: 'hangar_2l', x: 62, y: 306 },
];

const SUPER_PLAZA_EXCLUSIONS = [
  ...[40, 120, 200, 280, 350].map((y) => ({ id: 'runway', x: 135, y })),
  // Active engine nacelles: bay 0 right, bay 1 left, bay 2 right
  { id: 'nac_0r', x: 206, y: 64 },
  { id: 'nac_1l', x: 64, y: 192 },
  { id: 'nac_2r', x: 206, y: 320 },
];

const COMMAND_PLAZA_EXCLUSIONS = [
  ...[40, 120, 200, 280, 350].map((y) => ({ id: 'runway', x: 135, y })),
  // Active cupolas: bay 0 left, bay 1 right, bay 2 left
  { id: 'cup_0l', x: 64, y: 64 },
  { id: 'cup_1r', x: 206, y: 192 },
  { id: 'cup_2l', x: 64, y: 320 },
];

// ── Stage definition ─────────────────────────────────────────────────────────────────────────────────────────────

export function define({ P }) {
  const { K } = P;
  const SKY_R = P.ramps.sky;       // 14 codes: S0..S4 (0..4), S5..S7 (5..7), C0..C5 (8..13)
  const M = P.ramps.steel;         // 6 codes: M0..M5
  const CIT = P.ramps.citadel;     // 11 codes: B0..B4 (0..4), R0..R3 (5..8), A0..A1 (9..10)
  const B = CIT.slice(0, 5);
  const R = CIT.slice(5, 9);
  const A = CIT.slice(9, 11);

  const [S0, S1, S2, S3, S4, S5, S6, S7, C0, C1, C2, C3, C4, C5] = SKY_R;

  const roles = {
    SH: S0,
    D0: S1,
    D1: S2,
    D2: S3,
    D3: S4,
    D4: C1,
    D5: C3,
    H0: S5,
    H1: S6,
    H2: S7,
    F0: C4,
    F1: C5,
  };

  // Overlay shadow remap: when deck overlay emits CODE.DEEP_SH over cloud_loop, darken underlying cloud/sky!
  const overlayShadow = {
    code: CODE.DEEP_SH,
    remap: {
      [C5]: C1, // sunlit warm-cream cloud -> cool royal-cerulean shadow
      [C4]: C1, // warm-cream cloud body -> cool royal-cerulean shadow
      [C3]: C0, // cool mid cloud -> deep cerulean shadow
      [C2]: C0, // cool slate cloud -> deep cerulean shadow
      [C1]: S2, // shadowed cloud underside -> royal indigo shadow
      [C0]: S1, // deep cloud trough -> deep indigo shadow
      [S4]: S2,
      [S3]: S1,
      [S2]: S0,
      [S1]: S0,
      [S0]: S0,
      [S5]: S0,
      [S6]: S0,
      [S7]: S0,
    },
  };

  const deckSolidTile = new Uint8Array(256).fill(M[2]);
  const skyPassTile = new Uint8Array(256).fill(CODE.DEEP);

  const wangOverlayDeck = (mask) => {
    const t = new Uint8Array(256).fill(CODE.DEEP);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const up =
          (y < 8 && x < 8 && (mask & 1)) ||
          (y < 8 && x >= 8 && (mask & 2)) ||
          (y >= 8 && x < 8 && (mask & 4)) ||
          (y >= 8 && x >= 8 && (mask & 8));
        if (up) t[y * 16 + x] = M[2];
      }
    }
    return t;
  };

  return {
    kit: {
      index: 'assets/tiles/core_s6/kit.json',
      keepWaterCodes: true,
    },
    water: {
      material: SKY,
      roles,
      waterCodes: [S0, C5],
      weave: 'A',
      beach: { isSand: () => false, fill: M[2], wet: [M[1], M[0]] },
      layers: {
        paint: () => ({}),
      },
    },
    semantic: {
      waterKind: K_SKY,
      classOf: (k) => (k === K_DECK ? K_DECK : K_SKY),
      defaultClass: K_SKY,
      smoothR: 0,
    },
    waterMaterial(ctx) {
      if (ctx.chunk.id === 'cloud_loop' || ctx.chunk.id === 'cloud_boss_loop') {
        const tier = cloudTierAt(ctx.x, ctx.worldY);
        return tier === 2 ? CLOUD_HI : tier === 1 ? CLOUD_LO : SKY;
      }
      return SKY;
    },
    material() {
      return DECK;
    },
    repair() {
      return undefined;
    },
    composeTile({ nw, ne, sw, se }, kit) {
      const hasDeck = nw === DECK || ne === DECK || sw === DECK || se === DECK;
      if (hasDeck) {
        const m = (nw === DECK ? 1 : 0) | (ne === DECK ? 2 : 0) | (sw === DECK ? 4 : 0) | (se === DECK ? 8 : 0);
        return wangOverlayDeck(m);
      }
      const loMask = (nw !== SKY ? 1 : 0) | (ne !== SKY ? 2 : 0) | (sw !== SKY ? 4 : 0) | (se !== SKY ? 8 : 0);
      const hiMask = (nw === CLOUD_HI ? 1 : 0) | (ne === CLOUD_HI ? 2 : 0) | (sw === CLOUD_HI ? 4 : 0) | (se === CLOUD_HI ? 8 : 0);
      const baseT = loMask === 0 ? kit.tile('sky_v0') : loMask === 15 ? kit.tile('cloud_lo_v0') : kit.wang('sky_cloud_lo', loMask);
      if (hiMask === 0) return baseT;
      if (hiMask === 15) return kit.tile('cloud_hi_v0');
      const hiT = kit.wang('cloud_lo_cloud_hi', hiMask);
      const out = baseT.slice();
      for (let p = 0; p < 256; p++) {
        const c = hiT[p];
        if (c === C4 || c === C5 || c === C0) out[p] = c;
      }
      return out;
    },
    bases: (kit) => ({
      [SKY]: [['sky_v0', kit.tile('sky_v0')]],
      [CLOUD_LO]: [['cloud_lo_v0', kit.tile('cloud_lo_v0')]],
      [CLOUD_HI]: [
        ['cloud_hi_v0', kit.tile('cloud_hi_v0')],
        ['cloud_hi_v1', kit.tile('cloud_hi_v1')],
      ],
      [DECK]: [['deck_base', deckSolidTile]],
    }),
    extras: () => [['sky_pass', skyPassTile]],
    transitions: [
      { lo: SKY, up: CLOUD_LO, name: 'sky_cloud_lo', make: (m, kit) => kit.wang('sky_cloud_lo', m) },
      { lo: SKY, up: CLOUD_HI, name: 'sky_cloud_hi', make: (m, kit) => kit.wang('sky_cloud_hi', m) },
      { lo: CLOUD_LO, up: CLOUD_HI, name: 'cloud_lo_cloud_hi', make: (m, kit) => kit.wang('cloud_lo_cloud_hi', m) },
      { lo: SKY, up: DECK, name: 'sky_deck', make: (m) => wangOverlayDeck(m) },
      { lo: CLOUD_LO, up: DECK, name: 'cloud_lo_deck', make: (m) => wangOverlayDeck(m) },
      { lo: CLOUD_HI, up: DECK, name: 'cloud_hi_deck', make: (m) => wangOverlayDeck(m) },
    ],
    tileAt(_i, _j, mat, tid, byName, chunk) {
      if (chunk.id !== 'cloud_loop' && chunk.id !== 'cloud_boss_loop') {
        return mat === SKY ? byName('sky_pass') : tid;
      }
      return tid;
    },
    landPass(r, W, H, ctx) {
      const { chunk } = ctx;
      if (chunk.id === 'cloud_loop' || chunk.id === 'cloud_boss_loop') {
        return paintSkyAndClouds(r, W, H, { skyRamp: SKY_R, wyOfR: ctx.wyOfR });
      }
      return paintCitadelDeck(r, W, H, {
        chunk,
        codes: { K, M, B, R, A },
        shadowCode: CODE.DEEP_SH,
        clearCode: CODE.DEEP,
        wyOfR: ctx.wyOfR,
      });
    },
    landmarks: {
      pack: 'assets/sprites/core_s6-landmarks',
      spritePrefix: 'v8p_lm_cs6_',
      window: 260,
      start: 36,
      clear: [14, 16],
      rules: {
        moored_airship_a: { on: [CLOUD_HI, CLOUD_LO] },
        moored_airship_b: { on: [CLOUD_HI, CLOUD_LO] },
        floating_ruin: { on: [CLOUD_HI, CLOUD_LO] },
        signal_beacon: { on: [DECK] },
        wind_turbine: { on: [DECK] },
        command_spire: { on: [DECK] },
        citadel_keep: { on: [DECK] },
        cargo_crane: { on: [DECK] },
      },
      xScore: (cx, type, w0) => {
        if (type === 'moored_airship_a' || type === 'moored_airship_b' || type === 'floating_ruin') {
          const target = Math.floor(w0 / 260) % 2 ? 205 : 65;
          return 0.25 * Math.abs(cx - target);
        }
        // Center deck landmarks squarely on the 50 px raised flank terraces (x=66 port, x=206 starboard)
        // and strongly penalise anything crossing into the inner catapult/runway trench (x in [90..180])
        if (cx > 76 && cx < 194) return 9999;
        const distPort = Math.abs(cx - 66);
        const distStbd = Math.abs(cx - 206);
        return 1.2 * Math.min(distPort, distStbd);
      },
    },
    core: {
      overlayShadow,
      chunks: [
        {
          id: 'cloud_loop',
          rows: CLOUD_ROWS,
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: skyOnlySampler,
          landmarks: {
            window: 280,
            start: 48,
            clear: [22, 26],
            rules: {
              moored_airship_a: { on: [CLOUD_HI, CLOUD_LO] },
              moored_airship_b: { on: [CLOUD_HI, CLOUD_LO] },
              floating_ruin: { on: [CLOUD_HI, CLOUD_LO] },
            },
          },
        },
        {
          id: 'cloud_boss_loop',
          rows: CLOUD_ROWS,
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: skyOnlySampler,
          landmarks: null,
        },
        {
          id: 'deck_prow',
          rows: 10,
          loop: false,
          worldOriginY: 20,
          smoothR: 0,
          sample: deckSpanSampler(40, 180),
          checkPoints: deckCheckPoints(10, 20, 40, 180),
          landmarks: null,
        },
        {
          id: 'deck_outer',
          rows: 24,
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: deckSpanSampler(-9999, 99999),
          checkPoints: deckCheckPoints(24, 0, -9999, 99999),
          landmarks: {
            window: 120,
            start: 12,
            clear: [12, 14],
            spawns: OUTER_PLAZA_EXCLUSIONS,
            rules: {
              cargo_crane: { on: [DECK] },
              signal_beacon: { on: [DECK] },
              wind_turbine: { on: [DECK] },
            },
          },
        },
        {
          id: 'deck_superstructure',
          rows: 24,
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: deckSpanSampler(-9999, 99999),
          checkPoints: deckCheckPoints(24, 0, -9999, 99999),
          landmarks: {
            window: 120,
            start: 12,
            clear: [12, 14],
            spawns: SUPER_PLAZA_EXCLUSIONS,
            rules: {
              command_spire: { on: [DECK] },
              cargo_crane: { on: [DECK] },
              wind_turbine: { on: [DECK] },
            },
          },
        },
        {
          id: 'deck_command',
          rows: 24,
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: deckSpanSampler(-9999, 99999),
          checkPoints: deckCheckPoints(24, 0, -9999, 99999),
          landmarks: {
            window: 120,
            start: 12,
            clear: [12, 14],
            spawns: COMMAND_PLAZA_EXCLUSIONS,
            rules: {
              citadel_keep: { on: [DECK] },
              command_spire: { on: [DECK] },
              signal_beacon: { on: [DECK] },
            },
          },
        },
        {
          id: 'deck_stern',
          rows: 4,
          loop: false,
          worldOriginY: 0,
          smoothR: 0,
          sample: deckSpanSampler(0, 12),
          checkPoints: deckCheckPoints(4, 0, 0, 12),
          landmarks: null,
        },
      ],
      segments: [
        { filler: 'cloud_loop', fillerMode: 'world' },
        { filler: 'cloud_loop', fillerMode: 'world' },
        { filler: 'cloud_loop', fillerMode: 'world', overlaySeam: 'deck_prow', body: 'deck_outer', bodyMode: 'overlay', overlayLoop: true },
        { filler: 'cloud_loop', fillerMode: 'world', body: 'deck_superstructure', bodyMode: 'overlay', overlayLoop: true },
        { filler: 'cloud_loop', fillerMode: 'world', body: 'deck_command', bodyMode: 'overlay', overlayLoop: true },
        { filler: 'cloud_loop', fillerMode: 'world', body: 'deck_stern', bodyMode: 'overlay' },
        { filler: 'cloud_loop', fillerMode: 'world' },
        { filler: 'cloud_boss_loop', fillerMode: 'world' },
      ],
    },
    meta: {
      generator: 'tools/tilegen/stage/core@1',
      sources: () => [
        'src/render/terrain/sector6Sky.ts (sec_6_sky_citadel analytic field)',
        'assets/tiles/core_s6/kit.json (PixelLab sky/cloud Wang sets & quilted macro blocks)',
        'tools/artgen/stages/core_s6_clouds.mjs (3-plane sky & sculpted cumulus banks)',
        'tools/artgen/stages/core_s6_deck.mjs (coded Sky Citadel flying fortress architecture)',
      ],
    },
  };
}
