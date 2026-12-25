// Classic Stage 8 (REEF ARMADA), task p4: own shape language on midnight-cobalt woven ocean —
// ring-shaped bleached coral-sand atolls enclosing bright electric-turquoise lagoons with white surf on the ocean side,
// long barrier reefs carved by deep navigable channels, dark PixelLab kelp/sea-grass beds under shallow water,
// sculpted PixelLab coral heads, varied inset sea-fort gun platforms on concrete/steel piles, and maritime set-pieces
// (half-submerged shipwrecks, fishing-net & buoy fields, floating docks, sea-fort cranes, reef beacons) every 1-1.5 screens.
// Zero dependency on classic_s3: reads only classic_s8's own PixelLab kit (assets/tiles/classic_s8/kit.{png,json}).
// Build: `node tools/tilegen/stage/build.mjs classic_s8 [--preview <dir>] [--check]`.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng } from '../../../gfx/png.mjs';
import { ORIGIN_X, SEA_ZONE } from '../../../../src/render/terrain/stageTiles/geometry.ts';
import { quadUpper } from '../coded.mjs';
import { readGroundSpawns } from '../landmarks.mjs';
import { hash, readSemanticGrid, semAt, valueNoise } from '../lattice.mjs';
import { loadNb3MacroTiles } from '../nb3_sea_build.mjs';
import { CANDIDATES, CODE, DARKER, distanceField, smoothCoast } from '../sea.mjs';
import { lagoonRipple } from '../seaLagoon.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

export const stage = 'classic_s8';
export const palette = { file: 'assets/palettes/classic_s8.json', order: ['sea', 'ground'] };

/** Lattice materials (ids = index; written to the map's `lattice`). */
export const materials = ['SEA', 'ROCK', 'PLATFORM'];
const [SEA, ROCK, PLATFORM] = materials.map((_, i) => i);

// Semantic kinds of classic_s8: 0 deep water, 1 shallow reef water, 14 steel deck, 23 bunker.
const K_DECK = 14;
const K_BUNKER = 23;

const SPAWNS = { file: 'src/content/classic/classicStages6to10.ts', from: 'function buildStage8Events', to: '/* Stage 9' };
const GROUND_SPAWNS = readGroundSpawns(ROOT, SPAWNS);

/** Read both ground AND sea warship spawns so sea landmarks never sit directly under gunboats, destroyers or cruisers. */
function readAllStage8Spawns() {
  const src = readFileSync(join(ROOT, SPAWNS.file), 'utf8');
  const s = src.slice(src.indexOf(SPAWNS.from), src.indexOf(SPAWNS.to));
  const out = [...GROUND_SPAWNS];
  const COL_W = 270 / 20;
  for (const m of s.matchAll(/\.sea\(R\((\d+)\), '([a-z_]+)', C\((\d+)\)/g)) {
    out.push({ id: m[2], x: (Number(m[3]) + 0.5) * COL_W, y: Number(m[1]) * 16 + 8 });
  }
  for (const m of s.matchAll(/\.(cruiser|seaConvoy)\(R\((\d+)\), C\((\d+)\)/g)) {
    out.push({ id: m[1], x: (Number(m[3]) + 0.5) * COL_W, y: Number(m[2]) * 16 + 8 });
  }
  return out;
}
const ALL_SPAWNS = readAllStage8Spawns();

// Extended 28-colour sea ramp roles (all in waterCodes [2..29], keeping 100% semantic water agreement on reef/atoll water!)
const S8_SEA_ROLES = [
  'SH', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5',
  'L0', 'L1', 'L2', 'L3', 'L4',
  'R0', 'R1', 'R2', 'R3',
  'B0', 'B1',
  'F0', 'F1',
  'KLP0', 'KLP1', 'KLP2',
  'A0', 'A1', 'A2', 'A3',
  'CR0',
];

const mod = (a, n) => ((a % n) + n) % n;

/**
 * Load a quilted 48x48 PixelLab organic macro block from committed assets/tiles/classic_s8/kit.{png,json}
 * and return a 48x48 array of sea role names (or palette codes).
 */
function loadMacro48(kitJson, kitPng, prefix, hexToRole, fallbackRole) {
  const out = new Array(48 * 48).fill(fallbackRole);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const t = kitJson.tiles.find((e) => e.id === `${prefix}_m${r * 3 + c}`);
      if (!t) throw new Error(`classic_s8 kit missing macro tile ${prefix}_m${r * 3 + c}`);
      for (let ly = 0; ly < 16; ly++) {
        for (let lx = 0; lx < 16; lx++) {
          const o = ((t.y + ly) * kitPng.width + t.x + lx) * 4;
          const hex = `#${[kitPng.data[o], kitPng.data[o + 1], kitPng.data[o + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
          out[(r * 16 + ly) * 48 + (c * 16 + lx)] = hexToRole.get(hex) ?? fallbackRole;
        }
      }
    }
  }
  return out;
}

/** Coded 16x16 Wang transition: deep ocean (lower) / armored sea-fort platform (upper). */
function seaPlatformTile(p, mask, code) {
  const t = new Uint8Array(256).fill(code.DEEP);
  const wOnly = (mask & 5) !== 0 && (mask & 10) === 0;
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const upper = wOnly ? quadUpper(mask, x > 0 ? x - 1 : 0, y, 1) : quadUpper(mask, x, y, 1);
      if (upper) t[y * 16 + x] = p.deck;
    }
  }
  return t;
}

function platformBaseTile(p) {
  return new Uint8Array(256).fill(p.deck);
}

/**
 * Authored ring-shaped coral atolls placed across open-sea stretches (every ~1-1.5 screens, alternating outer flanks
 * so the central shipping & carrier-boss lane stays unobstructed while EVERY checkpoint has unmistakable S8 identity):
 * - Pale bleached ivory coral-sand ring (horseshoe with lagoon channel opening toward the main shipping lane)
 * - Bright glowing electric-turquoise inner lagoon
 * - Crisp white surf line strictly on the outer ocean-facing side
 * - PixelLab coral-head reef flat collar + dark underwater kelp tail on the sheltered lee
 * Coordinates are raster space: px = logical x + 1, R = worldY + 8 (R grows north).
 */
const RING_ATOLLS = [
  // Screen 1 (`classic-s8-start` covers R ~ 165..525; boss frame also views R ~ 380..740):
  // Keep outer flanks clear of the central Reef Supercarrier hull (`x ~ 68..224`)!
  { x: 42, R: 345, rx: 31, ry: 35, ringW: 9.2, openAng: 0.15, openHalf: 0.72, salt: 801, kelpDir: [14, -22] },
  { x: 252, R: 505, rx: 24, ry: 30, ringW: 8.2, openAng: Math.PI - 0.2, openHalf: 0.78, salt: 802, kelpDir: [-10, -18] },
  // Screen 2-3 (approach to Barrier Reef #1, R ~ 525..1060)
  { x: 238, R: 765, rx: 30, ry: 36, ringW: 9.0, openAng: Math.PI + 0.25, openHalf: 0.68, salt: 803, kelpDir: [-14, -22] },
  { x: 44, R: 955, rx: 28, ry: 30, ringW: 8.5, openAng: -0.25, openHalf: 0.75, salt: 804, kelpDir: [12, 18] },
  // Screen 4-5 (`classic-s8-mid` covers R ~ 1615..1975): dramatic twin flanking ring coral atolls!
  { x: 224, R: 1475, rx: 32, ry: 34, ringW: 9.0, openAng: Math.PI - 0.15, openHalf: 0.72, salt: 805, kelpDir: [-14, -22] },
  { x: 48, R: 1685, rx: 33, ry: 36, ringW: 9.2, openAng: 0.22, openHalf: 0.68, salt: 806, kelpDir: [16, -24] },
  { x: 226, R: 1920, rx: 32, ry: 36, ringW: 9.0, openAng: Math.PI + 0.18, openHalf: 0.72, salt: 807, kelpDir: [-14, 20] },
  // Screen 6 (between mid and twin gun platforms at R ~ 2456..2584)
  { x: 228, R: 2250, rx: 31, ry: 34, ringW: 8.8, openAng: Math.PI - 0.25, openHalf: 0.75, salt: 808, kelpDir: [-15, -20] },
  // Screen 9-10 (`classic-s8-late` covers R ~ 3215..3575): East flank ring atoll framing the 5 varied West platforms!
  { x: 222, R: 3340, rx: 35, ry: 40, ringW: 9.5, openAng: Math.PI + 0.12, openHalf: 0.66, salt: 809, kelpDir: [-16, -24] },
  // Screen 11-13 (Boss approach & Supercarrier wings — central x=80..192 completely wide open!)
  { x: 44, R: 3770, rx: 33, ry: 37, ringW: 9.2, openAng: -0.15, openHalf: 0.70, salt: 810, kelpDir: [14, -22] },
  { x: 228, R: 4140, rx: 34, ry: 38, ringW: 9.5, openAng: Math.PI + 0.20, openHalf: 0.70, salt: 811, kelpDir: [-14, -22] },
  { x: 42, R: 4465, rx: 28, ry: 32, ringW: 8.5, openAng: 0.20, openHalf: 0.75, salt: 812, kelpDir: [12, -18] },
];

/** Independent dark underwater kelp / sea-grass beds in open-sea flank shallows for dark macro texture variety. */
const KELP_BEDS = [
  { x: 222, R: 250, rx: 24, ry: 32, salt: 901 },
  { x: 42, R: 625, rx: 26, ry: 38, salt: 902 },
  { x: 48, R: 1410, rx: 24, ry: 34, salt: 903 },
  { x: 46, R: 2110, rx: 28, ry: 38, salt: 904 },
  { x: 220, R: 2560, rx: 26, ry: 36, salt: 905 },
  { x: 228, R: 3120, rx: 24, ry: 30, salt: 906 },
  { x: 224, R: 3630, rx: 26, ry: 34, salt: 907 },
  { x: 46, R: 4010, rx: 26, ry: 36, salt: 908 },
  { x: 230, R: 4430, rx: 24, ry: 32, salt: 909 },
];

function wrapAngleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

export function define({ P }) {
  const { K } = P;
  const S = P.ramps.sea;
  const G = P.ramps.ground;
  // ground: [0..1] shingle S0-S1, [2..5] basalt rock K0-K3, [6..11] steel & concrete C0-C5, [12..14] rust/wood W0-W2
  const [S0, S1, K0, K1, K2, K3, C0, C1, C2, C3, C4, C5, W0, W1, W2] = G;
  const paving = { deck: C1, deckLit: C2, wallDark: C0, conc: C3, lip: C4, hi: C5, rust0: W0, rust1: W1, rust2: W2, k: K };

  // Bind all 28 sea roles + generic H0-H2 aliases
  const seaRoles = Object.fromEntries(S8_SEA_ROLES.map((n, i) => [n, S[i]]));
  seaRoles.H0 = seaRoles.L1;
  seaRoles.H1 = seaRoles.L2;
  seaRoles.H2 = seaRoles.L3;

  // Map hex -> sea role name and hex -> palette code for loading committed PixelLab 48x48 macros
  const hexToRole = new Map();
  const hexToCode = new Map();
  S8_SEA_ROLES.forEach((role, i) => {
    const code = S[i];
    const hex = P.hex[code].toLowerCase();
    if (!hexToRole.has(hex)) hexToRole.set(hex, role);
    if (!hexToCode.has(hex)) hexToCode.set(hex, code);
  });

  const kitJson = JSON.parse(readFileSync(join(ROOT, 'assets/tiles/classic_s8/kit.json'), 'utf8'));
  const kitPng = readPng(join(ROOT, 'assets/tiles/classic_s8', kitJson.image));
  const coralA = loadMacro48(kitJson, kitPng, 'coral_a', hexToRole, 'R1');
  const kelpA = loadMacro48(kitJson, kitPng, 'kelp_a', hexToRole, 'KLP1');
  const atollSandMac = loadNb3MacroTiles('nb3_reef_sand', [seaRoles.A1, seaRoles.A2, seaRoles.A3]);
  const rockMac = loadNb3MacroTiles('nb3_atoll_rock', [K0, K1, K2, K3]);
  const atollA = atollSandMac.macro48;
  const atollB = atollSandMac.macro48;

  const isRockShore = (c) => c === K || (c >= S0 && c <= K3);
  const sem = readSemanticGrid(join(ROOT, 'src/content/classic/classicTilemaps.ts'), stage);

  // Custom 48x48 sea zone motifs:
  // - DEEP / DARK / DEEP_SH: midnight-cobalt basket weave (approved)
  // - SHELF: calm electric-turquoise lagoon ripple
  // - REEF: PixelLab sculpted brain/table coral heads & reef flat (border-consistent across variants = zero block seams!)
  // - SHELF_SH: PixelLab dark underwater kelp & sea-grass beds (border-consistent across variants = zero block seams!)
  const dk = (c) => DARKER[c] ?? (c === 'SH' ? 'SH' : 'D4');
  const blendMacro = (a, b, x, y, v) => {
    const mx = mod(x, 48), my = mod(y, 48);
    // Keep 6 px border locked to `a` across all 4 variants so adjacent 48x48 world blocks stitch seamlessly!
    const inInner = mx >= 6 && mx < 42 && my >= 6 && my < 42;
    const useB = inInner && (v === 1 || v === 3);
    return (useB ? b : a)[my * 48 + mx];
  };
  const s8Zones = {
    [SEA_ZONE.SHELF]: (x, y, f, v) => lagoonRipple(x, y, f, v),
    [SEA_ZONE.DEEP_SH]: (x, y, f, v) => dk(dk(CANDIDATES.nb3_tropical.deep(x, y, f, v))),
    [SEA_ZONE.REEF]: (x, y, _f, v) => blendMacro(coralA, coralA, x, y, v),
    [SEA_ZONE.SHELF_SH]: (x, y, _f, v) => blendMacro(kelpA, kelpA, x, y, v),
    [SEA_ZONE.FOAM_EDGE]: (x, y) => (((x + y) & 1) === 0 ? 'F0' : 'L3'),
    [SEA_ZONE.FOAM_FRINGE]: (x, y) => ((x & 1) === 0 && ((x >> 1) + y) % 2 === 0 ? 'F0' : 'L3'),
  };

  /**
   * Custom Reef Armada sea pass:
   * 1. Sculpted long barrier reefs with organic winding deep shipping channels at semantic shallow bands (r66..82, r165..190)
   * 2. Ring-shaped bleached coral-sand atolls with tapered natural sand spits, bright turquoise lagoons & white ocean surf
   * 3. Dark textured PixelLab kelp / sea-grass beds under shallow water (no surf rim!)
   * 4. Hard 6 px lower-right shadows cast by armored sea-fort gun platforms + crisp rock shore foam
   */
  function paintReefAtollSea(sea, codes, quay, W, H, opts = {}) {
    const N = W * H;
    const { isSeaCode } = sea;
    const wyOf = (R) => R - 8;

    // Trim western edge of the 5 stacked late platforms (wy 3120..3550) to px >= 5 BEFORE computing quay/lap/shadow
    // so zero stray lap lines appear and col 0 semantic centre (x = 6.75 -> px = 7.75) stays 100% solid!
    for (let R = 0; R < H; R++) {
      const wy = wyOf(R);
      if (wy < 3120 || wy > 3550) continue;
      for (let x = 0; x < 5; x++) {
        const p = R * W + x;
        if (codes[p] >= C0 && codes[p] <= C5) {
          codes[p] = CODE.DEEP;
          quay[p] = 0;
        }
      }
    }

    const flips = opts.locked ? smoothCoast(sea, codes, quay, opts.locked, W, H) : 0;

    const water = new Uint8Array(N);
    const land = new Uint8Array(N);
    const beach = new Uint8Array(N);
    const solidQuay = new Uint8Array(N);
    for (let p = 0; p < N; p++) {
      water[p] = isSeaCode(codes[p]) ? 1 : 0;
      land[p] = water[p] ^ 1;
      solidQuay[p] = land[p] && quay[p] ? 1 : 0;
      beach[p] = land[p] && !quay[p] ? 1 : 0;
    }

    const dLand = distanceField(land, W, H);
    const dBeach = distanceField(beach, W, H);
    const dQuay = distanceField(solidQuay, W, H);

    // 1. Classify base sea zones: barrier reefs with winding channels + ring coral atolls + submerged kelp beds
    const shallowMask = new Uint8Array(N); // 1 = turquoise lagoon flat, 2 = coral reef crest, 3 = underwater kelp bed
    const atollSand = new Uint8Array(N);   // 1 = bleached coral-sand ring / barrier cay
    const innerLagoon = new Uint8Array(N); // 1 = enclosed bright turquoise lagoon inside a ring atoll

    const stats = { flips, atolls: RING_ATOLLS.length, lagoon: 0, reef: 0, kelp: 0, sandRing: 0, dark: 0, surf: 0, shadow: 0, deep: 0 };

    // A. Long organic barrier reefs (semantic shallow bands r66..82 and r165..190) carved by winding irregular channels!
    for (let R = 0; R < H; R++) {
      const wy = wyOf(R);
      const isBand1 = wy >= 1030 && wy <= 1345;
      const isBand2 = wy >= 2610 && wy <= 3075;
      if (!isBand1 && !isBand2) continue;
      for (let x = 0; x < W; x++) {
        const p = R * W + x;
        if (!water[p]) continue;

        // Multi-frequency organic warp on both north/south reef edges and winding deep channels (zero straight lines!)
        const edgeWarpN = (valueNoise(x, wy, 26, 811) - 0.5) * 44 + (valueNoise(x, wy, 11, 812) - 0.5) * 18;
        const edgeWarpS = (valueNoise(x, wy, 24, 813) - 0.5) * 42 + (valueNoise(x, wy, 10, 814) - 0.5) * 16;
        const yMin = (isBand1 ? 1074 : 2656) + 14 * Math.sin(x * 0.025 + (isBand1 ? 0.3 : 1.7)) + edgeWarpS;
        const yMax = (isBand1 ? 1296 : 3028) + 16 * Math.cos(x * 0.022 + (isBand1 ? 0.8 : 2.4)) + edgeWarpN;
        if (wy < yMin || wy > yMax) continue;

        // Two winding, organically scalloped deep-water ship channels cutting through the barrier reef
        const chWarpA = (valueNoise(x, wy, 20, 815) - 0.5) * 18 + (valueNoise(x, wy, 9, 816) - 0.5) * 8;
        const chWarpB = (valueNoise(x, wy, 20, 817) - 0.5) * 18 + (valueNoise(x, wy, 9, 818) - 0.5) * 8;
        const chA = (isBand1 ? 100 : 94) + 16 * Math.sin(wy * 0.018 + 0.5) + chWarpA;
        const chB = (isBand1 ? 194 : 180) + 15 * Math.cos(wy * 0.016 + 1.4) + chWarpB;
        const chHalfA = 17 + 4 * Math.sin(wy * 0.035);
        const chHalfB = 16 + 4 * Math.cos(wy * 0.031);
        if (Math.abs(x - chA) < chHalfA || Math.abs(x - chB) < chHalfB) continue;

        const nCoral = valueNoise(x, wy, 22, 821) * 0.65 + valueNoise(x, wy, 10, 822) * 0.35;
        const nKelp = valueNoise(x, wy, 26, 823) * 0.7 + valueNoise(x, wy, 12, 824) * 0.3;

        // Elongated barrier reef spine + emergent bleached coral-sand cays
        const bandMid = (yMin + yMax) * 0.5 + 14 * Math.sin(x * 0.035 + 0.6);
        const dRidge = Math.abs(wy - bandMid) + (valueNoise(x, wy, 16, 825) - 0.5) * 24;

        if (dRidge < 9.5 && nCoral > 0.50 && dLand[p] > 10 && Math.abs(x - chA) > chHalfA + 8 && Math.abs(x - chB) > chHalfB + 8) {
          atollSand[p] = 1;
          shallowMask[p] = 2;
        } else if (dRidge < 32 && nCoral > 0.37) {
          shallowMask[p] = 2; // PixelLab sculpted coral heads reef flat
        } else if (nKelp > 0.50) {
          shallowMask[p] = 3; // PixelLab dark kelp / sea-grass bed on sheltered reef lee
        } else {
          shallowMask[p] = 1; // Bright electric-turquoise shallow lagoon
        }
      }
    }

    // B. Ring-shaped Coral Atolls: tapered natural horseshoe coral-sand rings + glowing turquoise lagoons + white ocean surf!
    for (const a of RING_ATOLLS) {
      const pad = Math.ceil(Math.max(a.rx, a.ry) + 30);
      const r0 = Math.max(0, a.R - pad), r1 = Math.min(H - 1, a.R + pad);
      const x0 = Math.max(0, a.x - pad), x1 = Math.min(W - 1, a.x + pad);
      for (let R = r0; R <= r1; R++) {
        for (let x = x0; x <= x1; x++) {
          const p = R * W + x;
          if (!water[p] || dLand[p] < 10) continue;
          const dx = (x - a.x) / a.rx;
          const dy = (R - a.R) / a.ry;
          const ang = Math.atan2(dy, dx);
          // Organic multi-harmonic silhouette warp
          const w1 = 0.13 * Math.sin(ang * 2 + hash(a.salt, 1, 7) * 6.28);
          const w2 = 0.09 * Math.cos(ang * 3 + hash(a.salt, 2, 7) * 6.28);
          const w3 = 0.06 * Math.sin(ang * 5 + hash(a.salt, 3, 7) * 6.28);
          const rad = Math.hypot(dx, dy) / (1 + w1 + w2 + w3);

          const angGap = wrapAngleDiff(ang, a.openAng);
          const inGap = angGap < a.openHalf;
          const inCut2 = (a.salt % 3 === 0) && wrapAngleDiff(ang, a.openAng + Math.PI * 0.72) < 0.24;

          // Tapered sand ring: fuller windward sandbar opposite the lagoon mouth, tapering smoothly to slender spits!
          const gapProximity = Math.max(0, Math.min(1, (angGap - a.openHalf) / 0.85));
          const windwardBulge = 0.72 + 0.42 * Math.pow(Math.sin(gapProximity * Math.PI * 0.5), 0.8)
            + 0.14 * Math.sin(ang * 4 + a.salt);
          const localRingW = a.ringW * windwardBulge;

          const rInner = 1 - (localRingW / Math.min(a.rx, a.ry));
          const rOuter = 1.0;
          const rReef = 1.44;

          if (rad < rInner) {
            innerLagoon[p] = 1;
            shallowMask[p] = 1;
          } else if (rad <= rOuter && !inGap && !inCut2) {
            atollSand[p] = 1;
            shallowMask[p] = 1;
          } else if (rad <= rOuter && (inGap || inCut2)) {
            shallowMask[p] = 1;
          } else if (rad <= rReef) {
            const reefN = valueNoise(x, wyOf(R), 15, a.salt + 40);
            const rLim = 1.24 + (reefN - 0.4) * 0.35;
            if (rad <= rLim) {
              shallowMask[p] = Math.max(shallowMask[p], reefN > 0.44 ? 2 : 1);
            }
          }
        }
      }
      // Sheltered leeward dark kelp bed streaming off each atoll
      const kx = a.x + a.kelpDir[0], kR = a.R + a.kelpDir[1];
      for (let R = Math.max(0, kR - 28); R <= Math.min(H - 1, kR + 28); R++) {
        for (let x = Math.max(0, kx - 26); x <= Math.min(W - 1, kx + 26); x++) {
          const p = R * W + x;
          if (!water[p] || atollSand[p] || innerLagoon[p] || dLand[p] < 10) continue;
          const d = Math.hypot((x - kx) / 18, (R - kR) / 22) + (valueNoise(x, wyOf(R), 14, a.salt + 71) - 0.5) * 0.48;
          if (d < 0.90 && shallowMask[p] === 0) shallowMask[p] = 3;
        }
      }
    }

    // C. Independent dark underwater kelp / sea-grass beds (no white surf rim!)
    for (const kb of KELP_BEDS) {
      for (let R = Math.max(0, kb.R - kb.ry - 14); R <= Math.min(H - 1, kb.R + kb.ry + 14); R++) {
        for (let x = Math.max(0, kb.x - kb.rx - 14); x <= Math.min(W - 1, kb.x + kb.rx + 14); x++) {
          const p = R * W + x;
          if (!water[p] || atollSand[p] || innerLagoon[p] || shallowMask[p] > 0 || dLand[p] < 12) continue;
          const n = (valueNoise(x, wyOf(R), 18, kb.salt) - 0.5) * 0.50 + (valueNoise(x, wyOf(R), 8, kb.salt + 3) - 0.5) * 0.24;
          const d = Math.hypot((x - kb.x) / kb.rx, (R - kb.R) / kb.ry) + n;
          if (d < 0.92) shallowMask[p] = 3;
        }
      }
    }

    // D. Shallow coral halo around basalt rock outcrops (not concrete quays) and under sea landmarks
    for (let R = 0; R < H; R++) {
      for (let x = 0; x < W; x++) {
        const p = R * W + x;
        if (!water[p] || shallowMask[p] > 0) continue;
        if (dBeach[p] < 16 + (valueNoise(x, wyOf(R), 12, 841) - 0.5) * 8) {
          shallowMask[p] = dBeach[p] < 9 ? 1 : 2;
        }
      }
    }
    for (const l of opts.landmarks ?? []) {
      const cx = l.x + 1 + Math.floor(l.w / 2);
      const cR = l.y + 8 - Math.floor(l.h / 2);
      if (cR < 0 || cR >= H || cx < 0 || cx >= W || !water[cR * W + cx] || dLand[cR * W + cx] < 18) continue;
      const isReefLm = /wreck|beacon|atoll|reef|sea_stack/.test(l.id);
      const rad = isReefLm ? Math.hypot(l.w, l.h) * 0.52 : Math.hypot(l.w, l.h) * 0.36;
      for (let R = Math.max(0, Math.floor(cR - rad - 8)); R <= Math.min(H - 1, Math.ceil(cR + rad + 8)); R++) {
        for (let x = Math.max(0, Math.floor(cx - rad - 8)); x <= Math.min(W - 1, Math.ceil(cx + rad + 8)); x++) {
          const p = R * W + x;
          if (!water[p] || atollSand[p] || innerLagoon[p] || shallowMask[p] > 0 || dLand[p] < 10) continue;
          const d = Math.hypot(x - cx, R - cR) / rad + (valueNoise(x, wyOf(R), 14, 855) - 0.5) * 0.35;
          if (d < 0.92) shallowMask[p] = isReefLm ? (d < 0.60 ? 2 : 1) : 3;
        }
      }
    }

    // Separate distance fields: `anyShallow` (includes kelp) vs `reefShallow` (lagoon/coral/sand).
    // White surf breaks ONLY where `reefShallow` meets OPEN DEEP OCEAN (`!anyShallow`), NEVER between lagoon and kelp!
    const anyShallow = new Uint8Array(N);
    const reefShallow = new Uint8Array(N);
    for (let p = 0; p < N; p++) {
      if (shallowMask[p] > 0 || atollSand[p] > 0) anyShallow[p] = 1;
      if (shallowMask[p] === 1 || shallowMask[p] === 2 || atollSand[p] > 0) reefShallow[p] = 1;
    }
    const dFromOpenDeep = distanceField(anyShallow.map((v) => v ^ 1), W, H);
    const dFromSand = distanceField(atollSand, W, H);
    const dFromInner = distanceField(innerLagoon, W, H);
    const dSandEdge = distanceField(atollSand.map((v) => v ^ 1), W, H);

    // 2. Paint every water pixel with crisp layered value hierarchy
    for (let R = 0; R < H; R++) {
      const wy = wyOf(R);
      for (let x = 0; x < W; x++) {
        const p = R * W + x;
        if (!water[p]) continue;

        // A. Hard 6 px lower-right shadow cast by actual solid sea-fort platforms onto water
        let inQuaySh = false;
        for (let k = 1; k <= 6; k++) {
          const sx = x - k, sR = R + k;
          if (sx >= 0 && sR < H && solidQuay[sR * W + sx]) { inQuaySh = true; break; }
        }
        if (inQuaySh) {
          codes[p] = CODE.DEEP_SH;
          stats.shadow++;
          continue;
        }
        // 1 px animated lap strictly hugging lit NW solid quay walls
        if (dQuay[p] <= 1.5 && ((x + 1 < W && solidQuay[R * W + x + 1]) || (R > 0 && solidQuay[(R - 1) * W + x]))) {
          codes[p] = CODE.LAP;
          continue;
        }

        // B. Bleached coral-sand atoll ring & barrier cays
        if (atollSand[p]) {
          const nEdge = R + 1 < H && !atollSand[(R + 1) * W + x];
          const wEdge = x > 0 && !atollSand[R * W + x - 1];
          const sEdge = R > 0 && !atollSand[(R - 1) * W + x];
          const eEdge = x + 1 < W && !atollSand[R * W + x + 1];
          const s2 = R > 1 && !atollSand[(R - 2) * W + x];
          const e2 = x + 2 < W && !atollSand[R * W + x + 2];
          if (sEdge || eEdge) codes[p] = seaRoles.A0;
          else if (s2 || e2) codes[p] = seaRoles.A1;
          else if ((nEdge || wEdge) && dSandEdge[p] <= 1.8) codes[p] = seaRoles.A3;
          else {
            const mac = ((x >> 6) + (wy >> 6)) & 1 ? atollB : atollA;
            codes[p] = mac[mod(wy, 48) * 48 + mod(x, 48)];
          }
          stats.sandRing++;
          continue;
        }

        // C. Crisp white breaking surf line strictly on the OCEAN side of coral-sand rings & outer reef crests!
        const nearSandOcean = dFromSand[p] <= 3.2 && dFromInner[p] > 3.5;
        const onOceanReefEdge = reefShallow[p] && dFromOpenDeep[p] <= 2.6 && dFromInner[p] > 6;
        const surfWave = valueNoise(x, wy, 7, 861);
        if (nearSandOcean) {
          const sandNW = (x > 0 && R + 1 < H && atollSand[(R + 1) * W + x - 1]) || (x > 1 && R + 2 < H && atollSand[(R + 2) * W + x - 2]);
          if (sandNW && dFromSand[p] <= 2.0) {
            codes[p] = seaRoles.L0;
            stats.shadow++;
            continue;
          }
          if (dFromSand[p] <= 1.65) { codes[p] = seaRoles.F1; stats.surf++; continue; }
          if (dFromSand[p] <= 2.45 + surfWave * 0.8) { codes[p] = CODE.FOAM + Math.min(3, Math.floor(dFromSand[p])); stats.surf++; continue; }
        }
        // Sheltered inner lagoon: bright turquoise strand, NO ocean surf
        if (innerLagoon[p] && dFromSand[p] <= 3.0) {
          const sandNW = (x > 0 && R + 1 < H && atollSand[(R + 1) * W + x - 1]) || (x > 1 && R + 2 < H && atollSand[(R + 2) * W + x - 2]);
          if (sandNW && dFromSand[p] <= 2.2) { codes[p] = seaRoles.L0; stats.shadow++; continue; }
          if (dFromSand[p] <= 1.6) { codes[p] = seaRoles.L4; stats.lagoon++; continue; }
          codes[p] = seaRoles.L3;
          stats.lagoon++;
          continue;
        }
        // Scalloped white breaking surf on seaward outer crest of atoll aprons & barrier reefs (never between lagoon & kelp!)
        if (onOceanReefEdge) {
          const deepNW = (R + 2 < H && !anyShallow[(R + 2) * W + x]) || (x > 1 && !anyShallow[R * W + x - 2]);
          if (deepNW && dFromOpenDeep[p] <= 1.9 + surfWave * 0.6 && surfWave > 0.28) {
            codes[p] = dFromOpenDeep[p] <= 1.25 || surfWave > 0.54 ? seaRoles.F1 : seaRoles.F0;
            stats.surf++;
            continue;
          }
          if (dFromOpenDeep[p] <= 1.35) {
            codes[p] = deepNW ? seaRoles.L3 : seaRoles.L0;
            stats.lagoon++;
            continue;
          }
        }

        // D. Basalt rock shoreline foam
        if (dBeach[p] <= 2.2) {
          codes[p] = dBeach[p] <= 1.25 ? seaRoles.F1 : CODE.FOAM + 1;
          stats.surf++;
          continue;
        }

        // E. Shallow reef flat zones (turquoise lagoon / PixelLab coral heads / PixelLab dark kelp beds)
        if (shallowMask[p] === 2) {
          codes[p] = CODE.REEF;
          stats.reef++;
          continue;
        }
        if (shallowMask[p] === 3) {
          codes[p] = CODE.SHELF_SH;
          stats.kelp++;
          continue;
        }
        if (shallowMask[p] === 1) {
          codes[p] = CODE.SHELF;
          stats.lagoon++;
          continue;
        }

        // F. Steep 4 px lower-right drop-off shadow from reef flats into midnight-cobalt deep ocean (only from reef/sand, subtle for kelp)
        let dropSh = false;
        for (let k = 1; k <= 4; k++) {
          const sx = x - k, sR = R + k;
          if (sx >= 0 && sR < H && reefShallow[sR * W + sx]) { dropSh = true; break; }
        }
        if (dropSh) {
          codes[p] = CODE.DEEP_SH;
          stats.shadow++;
          continue;
        }

        // G. Open midnight-cobalt ocean + restrained abyssal trench patches (snapped to 8 px so open-sea tiles dedupe cleanly <= 2 MB RAM!)
        const tx = x & ~7, ty = wy & ~7;
        const trench = valueNoise(tx, ty, 64, 877) * 0.7 + valueNoise(tx, ty, 32, 878) * 0.3;
        if (trench > 0.73 && dLand[p] > 24) {
          codes[p] = CODE.DARK;
          stats.dark++;
        } else {
          codes[p] = CODE.DEEP;
          stats.deep++;
        }
      }
    }
    return stats;
  }

  /**
   * Whole-stage land pass:
   * 1. Crisp sculpted basalt reef-rock outcrops (using PixelLab sea_rock Wang silhouette)
   * 2. Individually varied, inset armored sea-fort gun platforms (r196..220: Bastion / Helipad / Hangar-Crane /
   *    Tank-Farm / Comms-Fort — zero raw left-edge clipping, zero cookie-cutter repetition!)
   */
  function paintSeaFortAndRocks(r, RW, RH, { sea }) {
    const N = RW * RH;
    const isPlat = new Uint8Array(N);
    const isRock = new Uint8Array(N);

    const wyOf = (R) => R - 8;

    // Inset western edge of the 5 stacked late platforms (wy ~ 3120..3540) cleanly to px >= 5 (logical x >= 4)
    // so they never raw-clip against x=0 while keeping col 0 semantic centre (x=6.75 -> px=7.75) 100% solid!
    for (let R = 0; R < RH; R++) {
      const wy = wyOf(R);
      for (let x = 0; x < RW; x++) {
        const p = R * RW + x;
        const c = r[p];
        if (sea.isSeaCode(c)) continue;
        if (c >= C0 && c <= C5) {
          if (wy >= 3120 && wy <= 3550 && x < 5) {
            r[p] = CODE.DEEP;
            continue;
          }
          isPlat[p] = 1;
        } else if (c === K || (c >= S0 && c <= K3)) {
          isRock[p] = 1;
        }
      }
    }

    // Re-cast crisp 5 px lower-right shadow onto any water exposed by the west-edge inset
    for (let R = 0; R < RH; R++) {
      const wy = wyOf(R);
      if (wy < 3110 || wy > 3560) continue;
      for (let x = 0; x < 16; x++) {
        const p = R * RW + x;
        if (isPlat[p] || isRock[p]) continue;
        for (let k = 1; k <= 5; k++) {
          if (x - k >= 0 && R + k < RH && isPlat[(R + k) * RW + (x - k)]) {
            r[p] = CODE.DEEP_SH;
            break;
          }
        }
      }
    }

    // 1. Enhance basalt sea-rock outcrops (keep PixelLab sea_rock silhouettes, crisp dark SE rim + sunlit NW edge)
    const rockAt = (x, R) => (x < 0 || x >= RW || R < 0 || R >= RH ? 0 : isRock[R * RW + x]);
    let rockPx = 0;
    for (let R = 0; R < RH; R++) {
      for (let x = 0; x < RW; x++) {
        const p = R * RW + x;
        if (!isRock[p]) continue;
        rockPx++;
        const n = !rockAt(x, R + 1), w = !rockAt(x - 1, R), s = !rockAt(x, R - 1), e = !rockAt(x + 1, R);
        if (s || e) r[p] = K;
        else if (n || w) r[p] = K3;
      }
    }

    // 2. Varied armored sea-fort gun platforms on concrete/steel piles
    const platAt = (x, R) => (x < 0 || x >= RW || R < 0 || R >= RH ? 0 : isPlat[R * RW + x]);
    const gunPads = GROUND_SPAWNS.filter((s) => /turret|coastal_battery/.test(s.id)).map((s) => ({
      px: Math.round(s.x - ORIGIN_X),
      pR: Math.round(s.y + 8),
    }));
    const structPads = GROUND_SPAWNS.filter((s) => /hangar|fuelDepot/.test(s.id)).map((s) => ({
      px: Math.round(s.x - ORIGIN_X),
      pR: Math.round(s.y + 8),
    }));

    // Classify which of the 5 late platforms a pixel belongs to (0..4) for distinct architecture!
    // r196..200 (wy 3136..3216), r201..205 (3216..3296), r206..210 (3296..3376), r211..215 (3376..3456), r216..220 (3456..3536)
    const latePlatIdx = (wy) => {
      if (wy < 3128 || wy > 3544) return -1;
      return Math.min(4, Math.max(0, Math.floor((wy - 3128) / 80)));
    };

    let platPx = 0;
    for (let R = 0; R < RH; R++) {
      const wy = wyOf(R);
      const lpi = latePlatIdx(wy);
      const platLocalY = lpi >= 0 ? wy - (3128 + lpi * 80) : 0; // ~0..79 within each late platform
      for (let x = 0; x < RW; x++) {
        const p = R * RW + x;
        if (!isPlat[p]) continue;
        platPx++;

        // West stub (x < 26) on the 5 late platforms: render as a wooden/steel floating causeway bridge / mooring pier!
        const isWestBridge = lpi >= 0 && x < 26;

        const s1 = !platAt(x, R - 1), s2 = !platAt(x, R - 2), s3 = !platAt(x, R - 3), s4 = !platAt(x, R - 4), s5 = !platAt(x, R - 5), s6 = !platAt(x, R - 6);
        const e1 = !platAt(x + 1, R), e2 = !platAt(x + 2, R);
        const n1 = !platAt(x, R + 1), n2 = !platAt(x, R + 2), n3 = !platAt(x, R + 3);
        const w1 = !platAt(x - 1, R), w2 = !platAt(x - 2, R), w3 = !platAt(x - 3, R);

        if (s1 || e1) { r[p] = K; continue; }
        if (s2 || s3 || s4 || s5) {
          const pm = ((x % 10) + 10) % 10;
          if (isWestBridge) {
            // Timber/iron bridge pilings under the western floating causeway stub
            if (pm === 2) r[p] = W2;
            else if (pm === 3) r[p] = W1;
            else if (pm === 4) r[p] = K;
            else r[p] = s5 ? W1 : s4 ? W0 : K;
          } else {
            if (pm === 1) r[p] = s5 ? C5 : C4;
            else if (pm === 2) r[p] = C2;
            else if (pm === 3) r[p] = K;
            else r[p] = s5 ? C3 : s4 ? C1 : s3 ? C0 : K;
          }
          continue;
        }
        if (s6) { r[p] = e2 ? K : C0; continue; }
        if (e2) { r[p] = C0; continue; }

        // West floating timber/steel causeway stub connecting to the main inset platform
        if (isWestBridge) {
          if (n1 || w1) { r[p] = W2; continue; }
          if (n2 || w2) { r[p] = W1; continue; }
          const plank = ((wy % 4) === 0) ? W0 : ((x === 14 || x === 15) ? C2 : W1);
          r[p] = ((x === 9 || x === 21) && (wy % 8 === 0)) ? C4 : plank;
          continue;
        }

        // Sunlit NW parapet curb
        if (n1 || w1) { r[p] = C5; continue; }
        if (n2 || w2) { r[p] = C4; continue; }
        if (n3 || w3) { r[p] = C3; continue; }

        // Modular armored steel deck base
        const gx = ((x % 16) + 16) % 16;
        const gy = ((wy % 12) + 12) % 12;
        const plateH = hash(Math.floor(x / 16), Math.floor(wy / 12), 821);
        let c = (lpi === 2 || lpi === 4) ? C0 : C1; // darker tarmac/slate deck on Hangar & Comms platforms
        if (gx === 0 || gy === 0) c = C0;
        else if (gx === 1 || gy === 11) c = C2;
        else if (plateH < 0.14 && gx >= 4 && gx <= 12 && gy >= 3 && gy <= 8) {
          c = (gx === 4 || gy === 8) ? W2 : (gx === 12 || gy === 3) ? W0 : W1;
        }

        // Distinct per-platform architecture for the 5 late platforms (lpi 0..4)!
        if (lpi === 0) {
          // Platform 0 (Bastion): heavy raised concrete corner casemate + blast deflector wall on north edge
          if (platLocalY >= 52 && platLocalY <= 66 && x >= 34 && x <= 78) {
            if (platLocalY === 66 || x === 34) c = C5;
            else if (platLocalY === 52 || x === 78) c = K;
            else c = ((x % 10 === 0) ? C2 : C3);
          } else if (platLocalY >= 49 && platLocalY < 52 && x >= 37 && x <= 81) {
            c = C0; // cast shadow of blast wall
          }
        } else if (lpi === 1) {
          // Platform 1 (Helipad): clean circular H-pad shifted cleanly south-east of the AA turret ring (zero overlap!) + timber crates
          const hx = x - 73, hy = platLocalY - 26;
          const hd = Math.hypot(hx, hy);
          if (hd >= 9.3 && hd <= 10.8) c = C5;
          else if (hd < 9.3) {
            const inH = (Math.abs(hy) <= 5 && (Math.abs(hx + 3) <= 1.0 || Math.abs(hx - 3) <= 1.0))
              || (Math.abs(hx) <= 3 && Math.abs(hy) <= 1.0);
            c = inH ? C5 : C2;
          }
          if (x >= 32 && x <= 44 && platLocalY >= 16 && platLocalY <= 30) {
            c = (x === 32 || platLocalY === 30) ? W2 : (x === 44 || platLocalY === 16) ? K : W1;
          }
        } else if (lpi === 2) {
          // Platform 2 (Hangar Apron & Crane Rail): twin steel gantry crane rails along N/S + dashed tarmac deck
          if (platLocalY === 15 || platLocalY === 16 || platLocalY === 61 || platLocalY === 62) {
            c = (x % 4 < 2) ? W2 : C4; // riveted gantry crane rails
          } else if (x >= 30 && x <= 86 && platLocalY >= 20 && platLocalY <= 56) {
            c = (platLocalY === 38 && (x % 8 < 4)) ? C4 : (gx === 0 ? C0 : C1);
          }
        } else if (lpi === 3) {
          // Platform 3 (Tank Farm & Fuel Quay): sunken pipe trench + twin circular fuel tank plinths flanking the gun ring
          if (x >= 34 && x <= 84 && platLocalY >= 15 && platLocalY <= 20) {
            c = (platLocalY === 20) ? K : (platLocalY === 15) ? C4 : (platLocalY === 17 ? W2 : C0);
          }
          for (const [tx, ty] of [[37, 57], [81, 57]]) {
            const td = Math.hypot(x - tx, platLocalY - ty);
            if (td < 7.5) c = td > 6.2 ? ((x - tx - (platLocalY - ty) < 0) ? C5 : K) : (td < 3 ? W2 : C3);
          }
        } else if (lpi === 4) {
          // Platform 4 (Command & Timber Fender Sea-Fort): stepped upper deck + timber floating-dock fender strip east
          if (x >= 80 && x <= 88) {
            c = (x === 80) ? W2 : ((wy % 4 === 0) ? W0 : W1); // timber fender wharf along east edge
          } else if (x >= 32 && x <= 74 && platLocalY >= 22 && platLocalY <= 60) {
            if (x === 32 || platLocalY === 60) c = C5;
            else if (x === 74 || platLocalY === 22) c = K;
            else c = (gx === 0 || gy === 0) ? C2 : C3;
          }
        }

        // Circular gun-emplacement rings under turret/battery spawns
        for (const g of gunPads) {
          const dx = x - g.px, dy = R - g.pR;
          const dist = Math.hypot(dx, dy);
          if (dist < 11.5) {
            if (dist >= 10.2) c = (dx - dy < 0) ? C4 : C0;
            else if (dist >= 8.5) c = C3;
            else if (dist >= 7.2) c = C0;
            else c = (gx === 0 || gy === 0) ? C0 : C2;
            break;
          }
        }
        // Concrete foundation pads under hangars & fuel depots
        for (const st of structPads) {
          const dx = Math.abs(x - st.px), dy = Math.abs(R - st.pR);
          if (dx <= 13 && dy <= 11) {
            if (dx === 13 || dy === 11) c = (x - st.px < 0 || R - st.pR > 0) ? C4 : C0;
            else if (dx === 12 || dy === 10) c = (x - st.px < 0 || R - st.pR > 0) ? C3 : C1;
            else c = (gx === 0 || gy === 0) ? C1 : C2;
            break;
          }
        }
        r[p] = c;
      }
    }
    return { rockPx, platPx };
  }

  return {
    meta: {
      generator: 'tools/tilegen/stage@2 (classic_s8 p4)',
      sources: (weave) => [
        'assets/tiles/classic_s8/kit.json (PixelLab organic sea_rock, coral_macro, kelp_macro, atoll_macro)',
        'tools/tilegen/stage/configs/classic_s8.mjs (ring coral atolls, barrier reefs, varied sea-fort platforms)',
        `tools/tilegen/stage/sea.mjs (midnight-cobalt weave ${weave})`,
      ],
    },
    kit: {
      index: 'assets/tiles/classic_s8/kit.json',
    },
    water: {
      material: SEA,
      roles: seaRoles,
      waterCodes: [S[0], S[S.length - 1]],
      weave: 'nb3_tropical',
      layers: {
        zones: s8Zones,
        foamUnderline: 'L0',
        paint: paintReefAtollSea,
      },
      beach: { isSand: isRockShore, fill: K2, wet: [S0, S1] },
      hardEdgeTiles: /^(sea_platform|platform)/,
      glint: ['D3', 'D4', 'D5'],
    },
    semantic: {
      classOf: (k) => (k === K_DECK ? K_DECK : k === K_BUNKER ? K_BUNKER : 0),
      defaultClass: K_BUNKER,
      waterBonus: 1.05,
    },
    material(ctx) {
      const { i, j, k } = ctx;
      if (k === K_DECK) return PLATFORM;
      if (j <= 14) return PLATFORM;
      if (j >= 64 && j <= 68 && i <= 5) return PLATFORM;
      if (j >= 151 && j <= 163) return PLATFORM;
      if (j >= 194 && j <= 222) return PLATFORM;
      return ROCK;
    },
    repair(a, b) {
      if (a === ROCK && b === PLATFORM) return PLATFORM;
      return undefined;
    },
    bases: () => ({
      [SEA]: [['sea', new Uint8Array(256).fill(CODE.DEEP)]],
      [ROCK]: rockMac.tiles9.map((t, k) => [`rock_m${k}`, t]),
      [PLATFORM]: [['platform_deck', platformBaseTile(paving)]],
    }),
    pickBase(m, ids, i, j) {
      if (m === ROCK) return ids[mod(-j, 3) * 3 + mod(i, 3)];
      return ids[Math.floor(hash(i, j, 40 + m) * ids.length)];
    },
    transitions: [
      { lo: SEA, up: ROCK, name: 'sea_rock', make: (m, kit) => kit.wang('sea_rock', m) },
      { lo: SEA, up: PLATFORM, name: 'sea_platform', make: (m) => seaPlatformTile(paving, m, CODE) },
    ],
    landPass: paintSeaFortAndRocks,
    landmarks: {
      pack: 'assets/sprites/classic_s8-landmarks',
      spritePrefix: 'v8p_lm_s8_',
      window: 340,
      start: 200,
      clear: [20, 24],
      rules: {
        wreck_hulk: { on: [SEA], sea: true, seaClear: 16 },
        wreck_funnel: { on: [SEA], sea: true, seaClear: 16 },
        wreck_bow: { on: [SEA], sea: true, seaClear: 16 },
        fishing_nets: { on: [SEA], sea: true, seaClear: 16 },
        net_pens: { on: [SEA], sea: true, seaClear: 16 },
        floating_dock: { on: [SEA], sea: true, seaClear: 18 },
        pontoon_slip: { on: [SEA], sea: true, seaClear: 18 },
        sea_fort_crane: { on: [SEA], sea: true, seaClear: 20 },
        sea_fort_oct: { on: [SEA], sea: true, seaClear: 20 },
        buoy_beacon: { on: [SEA], sea: true, seaClear: 22 },
        atoll_crescent: { on: [SEA], sea: true, seaClear: 16 },
        atoll_volcanic: { on: [SEA], sea: true, seaClear: 16 },
        reef_shoal_a: { on: [SEA], sea: true, seaClear: 16 },
        sea_stacks: { on: [SEA], sea: true, seaClear: 16 },
        wreck_tanker: { on: [SEA], sea: true, seaClear: 16 },
        work_barge: { on: [SEA], sea: true, seaClear: 16 },
      },
      // Alternate outer flanks; keep floating docks/nets/forts & new atoll sprites clear of baked atoll centres & east cruiser lane!
      xScore: (cx, type, w0) => {
        const cy = w0 + 170;
        const isIslandType = /atoll|reef|sea_stack/.test(type);
        const nearAtoll = RING_ATOLLS.some((a) => Math.hypot(cx - a.x, cy - (a.R - 8)) < (isIslandType ? 54 : 38));
        const atollPen = !/wreck|dock|slip|barge/.test(type) && nearAtoll ? 120 : 0;
        if (w0 >= 2950 && w0 <= 3550) return 0.45 * Math.abs(cx - 242) + atollPen;
        const side = Math.floor(w0 / 340) % 2;
        const target = side ? 232 : 42;
        const reefBonus = /wreck/.test(type) && ((w0 >= 950 && w0 <= 1350) || (w0 >= 2550 && w0 <= 3050)) ? -60 : 0;
        const newBonus = /atoll_crescent|atoll_volcanic|reef_shoal_a|sea_stacks|wreck_tanker|work_barge/.test(type) ? -18 : 0;
        return 0.32 * Math.abs(cx - target) + reefBonus + atollPen + newBonus;
      },
      spawns: ALL_SPAWNS,
    },
  };
}
