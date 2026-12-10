// Core Sector 6 ("Sky Citadel Otakebi", sec_6_sky_citadel) stage tile config (plan §5.3, task g6 + wave8 q4).
// Three depth planes drawn into the tile layer:
//   (1) Deep royal-cerulean-to-indigo void with a faint, low-contrast distant land/sea patchwork seen through cloud gaps.
//   (2) Two-tier hard-edged 16-bit cool silver-mist cumulus cloud deck (PixelLab Wang kit + sculpted non-repeating
//       1152 px banks + E-W towering cumulus ridge + E-W sky-harbour mooring tether line on `cloud_loop`).
//   (3) Asymmetric Sky Citadel flying fortress architecture (coded exact geometry in tools/artgen/stages/core_s6_deck.mjs):
//       port flight deck + single catapult, off-centre runway, starboard conduit trench & elevated superstructure island,
//       monumental E-W transverse bridge decks every 512 px (~1.42 screens), varied non-circular deck modules,
//       and a deep 26 px SE cast shadow falling onto the clouds below.
//
// Build: `node tools/tilegen/stage/build.mjs core_s6 [--preview <dir>] [--check]`.
import {
  S6_DECK_MAX_X,
  S6_DECK_MIN_X,
} from '../../../../src/render/terrain/sector6Sky.ts';
import { ORIGIN_X, TILE } from '../../../../src/render/terrain/stageTiles/geometry.ts';
import { CLOUD_ROWS, cloudTierAt, paintSkyAndClouds } from '../../../artgen/stages/core_s6_clouds.mjs';
import { paintCitadelDeck } from '../../../artgen/stages/core_s6_deck.mjs';
import { loadNb3BiomeTexture, pickNb3Index } from '../nb3_biome_tiles.mjs';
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

// Keep deck landmarks cleanly off the E-W Transverse Bridge Deck (y 150..240), the off-centre flight runway /
// catapult / conduit trench (x 85..165), and each chunk's painted bay modules so every landmark sits cleanly
// on its own dedicated armoured plaza pad!
const BRIDGE_AND_SPINE_EXCLUSIONS = [
  // Central runway, catapult & conduit trench
  ...[40, 110, 190, 270, 350, 430, 490].flatMap((y) => [
    { id: 'catapult', x: 96, y },
    { id: 'runway', x: 125, y },
    { id: 'conduit', x: 152, y },
  ]),
  // Full-width E-W Transverse Bridge Deck (y 150..240)
  ...[48, 76, 106, 136, 166, 196, 222].flatMap((x) => [
    { id: 'ew_bridge_s', x, y: 168 },
    { id: 'ew_bridge_m', x, y: 196 },
    { id: 'ew_bridge_n', x, y: 224 },
  ]),
];

const OUTER_PLAZA_EXCLUSIONS = [
  ...BRIDGE_AND_SPINE_EXCLUSIONS,
  { id: 'hangar_0p', x: 61, y: 56 },      // Bay 0 port: recessed fighter hangar
  { id: 'rad_2s', x: 197, y: 318 },       // Bay 2 stbd: radiator array
  { id: 'hatch_3p', x: 62, y: 444 },      // Bay 3 port: munitions hatch
];

const SUPER_PLAZA_EXCLUSIONS = [
  ...BRIDGE_AND_SPINE_EXCLUSIONS,
  { id: 'boiler_0p', x: 62, y: 60 },      // Bay 0 port: boiler pipe manifold
  { id: 'nac_2s', x: 199, y: 318 },       // Bay 2 stbd: twin thruster nacelles
  { id: 'sky_3p', x: 61, y: 446 },        // Bay 3 port: skylight well
];

const COMMAND_PLAZA_EXCLUSIONS = [
  ...BRIDGE_AND_SPINE_EXCLUSIONS,
  { id: 'banner_0p', x: 62, y: 62 },      // Bay 0 port: crimson banner gallery
  { id: 'atrium_2s', x: 197, y: 320 },    // Bay 2 stbd: vaulted skylight atrium
  { id: 'hangar_3p', x: 61, y: 438 },     // Bay 3 port: fighter hangar
];

// ── Stage definition ─────────────────────────────────────────────────────────────────────────────────────────────

export function define({ P, root }) {
  const { K } = P;
  const SKY_R = P.ramps.sky;       // 14 codes: S0..S4 (0..4), S5..S7 (5..7), C0..C5 (8..13)
  const M = P.ramps.steel;         // 6 codes: M0..M5
  const CIT = P.ramps.citadel;     // 11 codes: B0..B4 (0..4), R0..R3 (5..8), A0..A1 (9..10)
  const B = CIT.slice(0, 5);
  const R = CIT.slice(5, 9);
  const A = CIT.slice(9, 11);

  const [S0, S1, S2, S3, S4, S5, S6, S7, C0, C1, C2, C3, C4, C5] = SKY_R;

  // Committed 48x48 seamless NB3 Sky Citadel textures mapped strictly onto core_s6 palette ramps
  const nb3CloudsLo = loadNb3BiomeTexture(root, 'assets/tiles/sources/nb3_core_s6_clouds.png', P, [C0, C1, C2, C3]);
  const nb3CloudsHi = loadNb3BiomeTexture(root, 'assets/tiles/sources/nb3_core_s6_clouds.png', P, [C1, C2, C3, C4, C5]);
  const nb3HullPort = loadNb3BiomeTexture(root, 'assets/tiles/sources/nb3_core_s6_hull.png', P, [M[1], M[1], M[2], M[2], M[2], M[3]], {
    mode: 'rank',
    preserveOrder: true,
  });
  const nb3HullStbd = loadNb3BiomeTexture(root, 'assets/tiles/sources/nb3_core_s6_hull.png', P, [M[2], M[2], M[3], M[3], M[3], M[4]], {
    mode: 'rank',
    preserveOrder: true,
  });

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

  // Wave 8 q4: Deep, unmistakable altitude shadow remap when deck overlay emits CODE.DEEP_SH over cloud_loop!
  // Every target code stays strictly inside waterCodes [S0..C5] (100% cloud_abyss agreement) while dropping
  // sunlit clouds from V=0.88 down to V=0.27..0.39 so the flying fortress's height reads at a glance!
  const overlayShadow = {
    code: CODE.DEEP_SH,
    remap: {
      [C5]: C0, // sunlit silver-mist crown -> deep slate-indigo cast shadow (preserves cloud relief inside shadow!)
      [C4]: S1, // calm silver-mist cloud body -> deep navy altitude shadow
      [C3]: S1, // cool mid cloud -> deep navy shadow
      [C2]: S0, // cool slate cloud -> pitch indigo shadow
      [C1]: S0,
      [C0]: S0,
      [S4]: S1,
      [S3]: S0,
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
      weave: 'nb3_ocean',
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
      // Seamless 3x3 (48x48) NB3 volumetric cumulus cloud deck & obsidian-titanium citadel armor plating
      [CLOUD_LO]: nb3CloudsLo.baseEntries('cloud_lo'),
      [CLOUD_HI]: nb3CloudsHi.baseEntries('cloud_hi'),
      [DECK]: nb3HullPort.baseEntries('hull'),
    }),
    pickBase(m, ids, i, j) {
      if (m === CLOUD_LO || m === CLOUD_HI || m === DECK) return ids[pickNb3Index(i, j)];
      return ids[0];
    },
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
      const mod = (a, n) => ((a % n) + n) % n;
      if (chunk.id === 'cloud_loop' || chunk.id === 'cloud_boss_loop') {
        const isBossLoop = chunk.id === 'cloud_boss_loop';
        const stats = paintSkyAndClouds(r, W, H, {
          skyRamp: SKY_R,
          wyOfR: ctx.wyOfR,
          isBossLoop,
        });
        // Infuse volumetric 48x48 NB3 cumulus cloud billows onto painted cloud interiors (100% waterCodes [C0..C5]!)
        const cloudH = CLOUD_ROWS * TILE;
        for (let rowR = 0; rowR < H; rowR++) {
          const wy = mod(ctx.wyOfR(rowR), cloudH);
          // Preserve crisp E-W sky-harbour mooring tether cable & tension buoys on cloud_loop
          if (!isBossLoop && wy >= 840 && wy <= 880) continue;
          for (let px = 0; px < W; px++) {
            const p = rowR * W + px;
            const c = r[p];
            if (c < C2 || c > C5) continue;
            const rk = nb3CloudsHi.sampleRank(px, wy); // 0..4
            if (c === C5) {
              r[p] = rk === 0 ? C4 : C5;
            } else if (c === C4) {
              r[p] = rk === 0 ? C3 : rk === 4 ? C5 : C4;
            } else if (c === C3) {
              r[p] = rk === 0 ? C2 : rk === 4 ? C4 : C3;
            } else if (c === C2) {
              r[p] = rk === 0 ? C1 : rk === 4 ? C3 : C2;
            }
          }
        }
        return stats;
      }
      const stats = paintCitadelDeck(r, W, H, {
        chunk,
        codes: { K, M, B, R, A },
        shadowCode: CODE.DEEP_SH,
        clearCode: CODE.DEEP,
        wyOfR: ctx.wyOfR,
      });
      // Infuse 48x48 NB3 obsidian-titanium riveted armor plating onto open port/starboard citadel deck bays
      // (64-px bay-aligned sampling shares deduplicated tiles across all 3 deck chunks -> minimal RAM!)
      if (chunk.id !== 'deck_stern') {
        const isProw = chunk.id === 'deck_prow';
        const deckMinLocalY = isProw ? 28 : -9999;
        const snap = r.slice();
        const isOpenSteel = (c) => c === M[2] || c === M[3] || c === M[4];
        for (let rowR = 1; rowR < H - 1; rowR++) {
          const localWy = ctx.wyOfR(rowR);
          const relY = isProw ? localWy - deckMinLocalY : localWy;
          if (isProw && relY <= 43) continue;
          const loopY = mod(relY, 512);
          // Preserve E-W transverse bridge deck & its south cast shadow untouched
          if (!isProw && loopY >= 144 && loopY <= 224) continue;
          const ribMod = mod(relY, 64);
          if (ribMod <= 5 || ribMod >= 61) continue;
          // Map bay interior cleanly onto 32-px tile-aligned NB3 hull plating (2x2 tiles per bay -> stays well under 2 MB RAM!)
          const texY = mod(ribMod - 6, 32);
          for (let px = 1; px < W - 1; px++) {
            const lx = px + ORIGIN_X;
            const isPort = lx >= 38 && lx <= 84;
            const isStbd = lx >= 167 && lx <= 228;
            if (!isPort && !isStbd) continue;
            const p = rowR * W + px;
            if (!isOpenSteel(snap[p])) continue;
            // Require 4-connected neighbors to also be open steel so module borders, ribs & trim stay razor sharp!
            if (
              !isOpenSteel(snap[p - 1]) ||
              !isOpenSteel(snap[p + 1]) ||
              !isOpenSteel(snap[p - W]) ||
              !isOpenSteel(snap[p + W])
            ) continue;
            // Keep the crisp vertical panel seam at pmx === 32/33 intact
            const pmx = isPort ? lx - 37 : lx - 166;
            if (pmx === 32 || pmx === 33) continue;
            r[p] = (isPort ? nb3HullPort : nb3HullStbd).sampleAt(mod(px, 32), texY);
          }
        }
      }
      return stats;
    },
    landmarks: {
      pack: 'assets/sprites/core_s6-landmarks',
      spritePrefix: 'v8p_lm_cs6_',
      window: 260,
      start: 36,
      clear: [12, 14],
      rules: {
        moored_barge_a: { on: [SKY, CLOUD_HI, CLOUD_LO] },
        moored_barge_b: { on: [SKY, CLOUD_HI, CLOUD_LO] },
        mooring_mast: { on: [SKY, CLOUD_HI, CLOUD_LO] },
        floating_ruin: { on: [SKY, CLOUD_HI, CLOUD_LO] },
        sky_bridge_house: { on: [DECK] },
        drydock_cradle: { on: [DECK] },
        condenser_vault: { on: [DECK] },
        command_spire: { on: [DECK] },
        citadel_keep: { on: [DECK] },
        cargo_crane: { on: [DECK] },
      },
      xScore: (cx, type, w0) => {
        if (type === 'mooring_mast') {
          // Anchor mooring mast right on the E-W tether corridor (wy ~ 864) at x = 135 or x = 44!
          return -160 + 0.2 * Math.abs(cx - 48);
        }
        if (type === 'moored_barge_a' || type === 'moored_barge_b' || type === 'floating_ruin') {
          const target = Math.floor(w0 / 260) % 2 ? 202 : 68;
          return 0.25 * Math.abs(cx - target);
        }
        // Asymmetric deck plazas: Port apron (cx ~ 61) & Starboard raised citadel island (cx ~ 197)!
        if (cx > 72 && cx < 184) return 9999;
        const distPort = Math.abs(cx - 61);
        const distStbd = Math.abs(cx - 197);
        const bonus = type === 'drydock_cradle' ? -45 : 0;
        return bonus + 1.2 * Math.min(distPort, distStbd);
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
            window: 260,
            start: 40,
            clear: [18, 22],
            rules: {
              moored_barge_a: { on: [SKY, CLOUD_HI, CLOUD_LO], y: [80, 320] },
              moored_barge_b: { on: [SKY, CLOUD_HI, CLOUD_LO], y: [320, 620] },
              floating_ruin: { on: [SKY, CLOUD_HI, CLOUD_LO], y: [560, 810] },
              mooring_mast: { on: [SKY, CLOUD_HI, CLOUD_LO], y: [850, 916] },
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
          rows: 11,
          loop: false,
          worldOriginY: 12,
          smoothR: 0,
          sample: deckSpanSampler(40, 188),
          checkPoints: deckCheckPoints(11, 12, 40, 188),
          landmarks: null,
        },
        {
          id: 'deck_outer',
          rows: 32,
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: deckSpanSampler(-9999, 99999),
          checkPoints: deckCheckPoints(32, 0, -9999, 99999),
          landmarks: {
            window: 128,
            start: 6,
            clear: [10, 12],
            spawns: OUTER_PLAZA_EXCLUSIONS,
            rules: {
              drydock_cradle: { on: [DECK], y: [20, 124] },
              condenser_vault: { on: [DECK], y: [256, 380] },
              sky_bridge_house: { on: [DECK], y: [384, 506] },
            },
          },
        },
        {
          id: 'deck_superstructure',
          rows: 32,
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: deckSpanSampler(-9999, 99999),
          checkPoints: deckCheckPoints(32, 0, -9999, 99999),
          landmarks: {
            window: 128,
            start: 6,
            clear: [10, 12],
            spawns: SUPER_PLAZA_EXCLUSIONS,
            rules: {
              command_spire: { on: [DECK], y: [20, 124] },
              drydock_cradle: { on: [DECK], y: [256, 380] },
              sky_bridge_house: { on: [DECK], y: [384, 506] },
              cargo_crane: { on: [DECK] },
            },
          },
        },
        {
          id: 'deck_command',
          rows: 32,
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: deckSpanSampler(-9999, 99999),
          checkPoints: deckCheckPoints(32, 0, -9999, 99999),
          landmarks: {
            window: 128,
            start: 6,
            clear: [10, 12],
            spawns: COMMAND_PLAZA_EXCLUSIONS,
            rules: {
              citadel_keep: { on: [DECK], y: [20, 124] },
              condenser_vault: { on: [DECK], y: [256, 380] },
              command_spire: { on: [DECK], y: [384, 506] },
              sky_bridge_house: { on: [DECK] },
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
        'tools/artgen/stages/core_s6_clouds.mjs (3-plane cool sky, E-W cloud ridge & mooring tether line)',
        'tools/artgen/stages/core_s6_deck.mjs (asymmetric Sky Citadel deck, E-W bridges & deep altitude shadow)',
      ],
    },
  };
}
