// Core Sector 3 ("Foundry Rail Corridor", sec_3_foundry_rail) stage tile config (plan §5.3, task t3).
// Coded exact-geometry hard-surface foundry terrain rasterised from `Sector3FoundryField`:
//   - Dual animated molten slag troughs strictly at x <= 34 and x >= 236 (100% pixel-exact agreement),
//     using the option-gated viscous `molten` flow weave (dark basalt crust islands drifting on deep
//     crimson-red slag with thin incandescent orange/amber veins, tuned so orange flame & gold medals pop).
//   - Three continuous vertical steel rail tracks at x = 68, 135, 202 with sleepers, specular rail heads,
//     and rail turnout switches / points.
//   - Three distinct foundry acts + bolted expansion bulkhead seams + unobstructed boss arena:
//       * `act1_yard`       (48 rows = 768 px, loop): Outer Rail Yard — turnouts, trestles over dark basalt pits,
//                                                     copper pipe runs with flanges, coolant sumps, overhead pipe bridges.
//       * `act2_smelter`    (48 rows = 768 px, loop): Smelter Furnace Core — recessed glowing furnace grate pits,
//                                                     circular crucible & coolant vats, transverse slag-pour chutes.
//       * `act3_fortress`   (48 rows = 768 px, loop): Rail-Fortress Staging Deck — giant sunken rail turntables,
//                                                     interlocking chamfered blast-armor plates, hazard chevron lanes.
//       * `boss_arena`      (36 rows = 576 px, loop): Clean cool-slate fortress staging deck tuned so the dark-iron
//                                                     & orange-glow Core S3 boss separates with razor clarity.
//       * `seam_*`          (2-4 rows): Full-width riveted bulkhead girders with hazard bars sealing segment joins.
// Build: `node tools/tilegen/stage/build.mjs core_s3 [--preview <dir>] [--check]`.
import {
  S3_RAIL_HALF_WIDTH,
  S3_RAIL_TRACK_CENTERS,
  S3_SLAG_LEFT_MAX_X,
  S3_SLAG_RIGHT_MIN_X,
  Sector3FoundryField,
} from '../../../../src/render/terrain/sector3Foundry.ts';
import { join } from 'node:path';
import { ORIGIN_X, SEA_ZONE } from '../../../../src/render/terrain/stageTiles/geometry.ts';
import { readPng } from '../../../gfx/png.mjs';
import { hash } from '../lattice.mjs';
import { CODE, PAT, rolesFromRamp } from '../sea.mjs';

export const mode = 'core';
export const stage = 'core_s3';
export const sectorId = 'sec_3_foundry_rail';
export const palette = { file: 'assets/palettes/core_s3.json', order: ['sea', 'metal', 'trim'] };

/** Lattice materials (ids = index). */
export const materials = ['SLAG', 'DECK'];
const [SLAG, DECK] = materials.map((_, i) => i);

const K_SLAG = 0;
const K_DECK = 2;
const T = 16;

// ── Exact-geometry coded base & wall tiles ───────────────────────────────────────────────────────────────────────

/** Clean riveted cool-slate gunmetal base deck tile (calm interior, crisp NW bevel, dark SE seam). */
function gunmetalTile(M, K, variant) {
  const t = new Uint8Array(256).fill(M[4]);
  const body = variant === 1 ? M[3] : variant === 2 ? M[5] : M[4];
  t.fill(body);
  for (let i = 0; i < T; i++) {
    t[i] = body === M[5] ? M[6] : M[5]; // subtle north bevel
    t[i * T] = body === M[5] ? M[6] : M[5]; // subtle west bevel
    t[15 * T + i] = M[2]; // south seam
    t[i * T + 15] = M[2]; // east seam
  }
  t[0] = M[6];
  t[15 * T + 15] = M[1];
  // Restrained corner rivets (single clean pixel, zero checkerboard noise)
  t[2 * T + 2] = M[6];
  t[2 * T + 13] = M[3];
  t[13 * T + 2] = M[3];
  t[13 * T + 13] = M[2];
  return t;
}

/**
 * Exact pixel-aligned Slag <-> Deck retaining wall transition tile:
 *  - West wall (mask 10 = NE|SE, tile col 2 spanning x 31..46): lx 0..3 (x 31..34) = SLAG, lx 4..15 (x 35..46) = DECK.
 *  - East wall (mask 5  = NW|SW, tile col 14 spanning x 223..238): lx 0..12 (x 223..235) = DECK, lx 13..15 (x 236..238) = SLAG.
 * Every pixel in x <= 34 or x >= 236 is strictly a sea/slag code; every pixel in x in [35..235] is strictly solid.
 */
function wangSlagDeck(M, TR, K, mask) {
  const t = new Uint8Array(256).fill(CODE.DEEP);
  const deck = gunmetalTile(M, K, 0);
  if (mask === 10) {
    // West retaining wall: slag on left (lx 0..3), lit deck parapet on right (lx 4..15)
    for (let y = 0; y < T; y++) {
      for (let x = 0; x < T; x++) {
        const p = y * T + x;
        if (x < 3) t[p] = CODE.SHELF;
        else if (x === 3) t[p] = CODE.LAP; // animated hot slag meniscus hugging wall
        else if (x === 4) t[p] = TR[10]; // baked 1st px hot slag-glow rim on wall base
        else if (x === 5) t[p] = (y & 7) < 2 ? M[7] : TR[9]; // baked 2nd px warm rim + lit steel bracket
        else if (x === 6) t[p] = M[7]; // crisp bright NW lit steel coping edge
        else if (x >= 7 && x <= 10) t[p] = ((x + y) & 7) < 4 ? TR[7] : K; // hazard-striped parapet
        else if (x === 11) t[p] = M[1]; // inner parapet curb shadow
        else if (x === 12) t[p] = M[0]; // parapet drop shadow onto deck shoulder
        else t[p] = deck[p];
      }
    }
    return t;
  }
  if (mask === 5) {
    // East retaining wall: shadowed deck parapet on left (lx 0..12), slag in hard cast shadow on right (lx 13..15)
    for (let y = 0; y < T; y++) {
      for (let x = 0; x < T; x++) {
        const p = y * T + x;
        if (x >= 13) t[p] = CODE.DEEP_SH; // hard cast wall shadow onto east slag trough
        else if (x === 12) t[p] = TR[10]; // baked 1st px hot slag-glow rim under shadowed east wall
        else if (x === 11) t[p] = (y & 7) < 2 ? TR[9] : TR[8]; // baked 2nd px warm glow bounce on dark wall face
        else if (x === 10) t[p] = K; // deep wall shadow lip
        else if (x >= 6 && x <= 9) t[p] = ((x - y + 16) & 7) < 4 ? TR[6] : K; // hazard-striped parapet
        else if (x === 5) t[p] = M[6]; // lit inner curb lip facing NW
        else t[p] = deck[p];
      }
    }
    return t;
  }
  // Fallback for any other corner mask (not triggered on Sector 3's straight troughs, kept valid)
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const bit = (y < 8 ? (x < 8 ? 1 : 2) : (x < 8 ? 4 : 8));
      t[y * T + x] = (mask & bit) ? deck[y * T + x] : CODE.DEEP;
    }
  }
  return t;
}

// ── Analytic Sector 3 sampler (100% faithful to Sector3FoundryField!) ──────────────────────────────────────────────

const ANALYTIC_FIELD = new Sector3FoundryField('sec_3_foundry_rail');

/** Exact Sector 3 solid vs slag sampler (bridges sit on L0d above slag, so base terrain under troughs is always SLAG). */
function foundrySurfaceKind(x) {
  if (x <= S3_SLAG_LEFT_MAX_X || x >= S3_SLAG_RIGHT_MIN_X) return K_SLAG;
  return K_DECK;
}

function foundryCheckPoints(rows) {
  const pts = [];
  for (let y = 8; y < rows * T; y += 16) {
    // Slag troughs (strictly water/non-solid)
    for (const x of [6, 19, 33, 237, 251, 264]) pts.push({ x, y, kind: K_SLAG, water: true });
    // Rail tracks & non-rail ground spawn corridors (strictly solid)
    for (const x of [36, 44, 59, 68, 100, 135, 170, 202, 226, 234]) pts.push({ x, y, kind: K_DECK, water: false });
  }
  return pts;
}

// Exclusions keep Track L landmarks strictly clear of all 3 active rail tracks (68, 135, 202) and center lanes
const RAIL_AND_LANE_EXCLUSIONS = (rows) => {
  const list = [];
  for (let y = 16; y < rows * T; y += 32) {
    for (const rx of S3_RAIL_TRACK_CENTERS) list.push({ id: 'rail_track', x: rx, y });
    list.push({ id: 'center_lane_l', x: 101, y });
    list.push({ id: 'center_lane_r', x: 169, y });
  }
  return list;
};

// ── Raster painting helpers (pixel-exact architectural features on the solid deck [35..235]) ─────────────────────

export function define({ P, root }) {
  const { K } = P;
  const S = P.ramps.sea;
  const M = P.ramps.metal; // 0..2 basalt/shadow, 3..7 gunmetal deck/steel, 8..11 ballast/sleeper, 12..13 coolant
  const TR = P.ramps.trim; // 0..4 copper pipes, 5..7 hazard ochre, 8..12 baked slag rim & grate embers, 13 soot

  // Load committed, cleaned, palette-locked 48x48 PixelLab organic textures (100% deterministic offline!)
  const loadIndexedTex = (relPath, allowedCodes) => {
    const img = readPng(join(root, relPath));
    const grid = new Uint8Array(img.width * img.height);
    for (let i = 0; i < grid.length; i++) {
      const r = img.data[i * 4], g = img.data[i * 4 + 1], b = img.data[i * 4 + 2];
      let best = allowedCodes[0], bestD = 1e9;
      for (const c of allowedCodes) {
        const [pr, pg, pb] = P.rgb[c];
        const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
        if (d < bestD) { bestD = d; best = c; }
      }
      grid[i] = best;
    }
    return { w: img.width, h: img.height, grid };
  };
  const slagTex = loadIndexedTex('assets/tiles/core_s3/slag_tex.png', S.slice(1, 7)); // D0..D5
  const basaltTex = loadIndexedTex('assets/tiles/core_s3/basalt_tex.png', [K, M[0], M[1], M[2]]);

  // Build organic animated molten slag zones from the committed PixelLab crusted slag texture:
  // Dark basalt crust plates (D0/D1) stay rock-steady (zero shimmer), while deep crimson & blazing orange/amber
  // magma fissures (D2..D5) pulse & slowly creep [0,1,1,0] px across the 4 frames; interior-only per-variant
  // heat shifts break up 48 px repetition while preserving 100% seamless block borders!
  const SLAG_ROLE_BY_CODE = new Map(S.slice(1, 7).map((c, idx) => [c, `D${idx}`]));
  const SHADE_ROLE = { SH: 'SH', D0: 'SH', D1: 'SH', D2: 'D0', D3: 'D1', D4: 'D2', D5: 'D3', H0: 'D2', H1: 'D3', H2: 'D3' };
  const DARKER_ROLE = { SH: 'SH', D0: 'SH', D1: 'D0', D2: 'D1', D3: 'D2', D4: 'D3', D5: 'D4' };
  const SHELF_ROLE = { D0: 'D1', D1: 'D2', D2: 'H0', D3: 'H1', D4: 'H2', D5: 'H2' };
  const modPat = (a) => ((a % PAT) + PAT) % PAT;
  const slagDeep = (x, y, f, v) => {
    const raw = SLAG_ROLE_BY_CODE.get(slagTex.grid[modPat(y) * PAT + modPat(x)]) ?? 'D0';
    // Slow convective fissure pulse across 4 frames (only hot fissure pixels move/breathe; crust stays locked!)
    const drift = [0, 1, 1, 0][f];
    const from = SLAG_ROLE_BY_CODE.get(slagTex.grid[modPat(y - drift) * PAT + modPat(x)]) ?? raw;
    const isHot = (r) => r === 'D4' || r === 'D5';
    let role = raw;
    if (isHot(from) && !isHot(raw) && (raw === 'D2' || raw === 'D3')) role = 'D4';
    else if (raw === 'D5' && ((f === 2 && ((x + y) & 1) === 0) || (f === 3 && ((x + y) & 3) === 0))) role = 'D4';
    else if (raw === 'D4' && f === 1 && ((x * 3 + y * 5 + v) & 7) === 0) role = 'D5';
    // Interior-only per-variant heat variation (never alters 4 px border so 48x48 blocks stitch seamlessly)
    if (v > 0 && x >= 4 && x < PAT - 4 && y >= 4 && y < PAT - 4) {
      const n = hash((x >> 3) + v * 7, (y >> 3) + v * 13, 83);
      if (v === 1 && role === 'D4' && n < 0.35) role = 'D5';
      else if (v === 2 && role === 'D5' && n < 0.55) role = 'D4';
      else if (v === 2 && role === 'D3' && n < 0.35) role = 'D2';
      else if (v === 3 && role === 'D2' && n < 0.35) role = 'D3';
    }
    return role;
  };
  const slagShelf = (x, y, f, v) => SHELF_ROLE[slagDeep(x, y, f, v)] ?? 'H0';
  const slagZones = {
    [SEA_ZONE.DEEP]: slagDeep,
    [SEA_ZONE.DARK]: (x, y, f, v) => DARKER_ROLE[slagDeep(x, y, f, v)] ?? 'D0',
    [SEA_ZONE.SHELF]: slagShelf,
    [SEA_ZONE.DEEP_SH]: (x, y, f, v) => SHADE_ROLE[slagDeep(x, y, f, v)] ?? 'SH',
    [SEA_ZONE.SHELF_SH]: (x, y, f, v) => SHADE_ROLE[slagShelf(x, y, f, v)] ?? 'D1',
  };

  const isSlagEdge = () => false; // Hard steel retaining walls — never sand/beach

  return {
    kit: null,
    water: {
      material: SLAG,
      roles: rolesFromRamp(S),
      weave: 'molten',
      layers: { zones: slagZones },
      beach: { isSand: isSlagEdge, fill: M[4], wet: [M[1], M[2]] },
      hardEdgeTiles: /^slag_deck/,
      coast: { shelfMin: 8, shelfSpan: 4, foamR: 2.0, darkT: 0.62, reefT: 0.99 },
      lapLevel: [1, 2, 2, 1],
      glint: ['D4', 'D5', 'F1'],
      glintCell: 52,
      glintChance: 26,
    },
    semantic: {
      waterKind: K_SLAG,
      classOf: () => K_DECK,
      defaultClass: K_DECK,
      smoothR: 0,
    },
    material: () => DECK,
    repair: () => undefined,
    bases: () => ({
      [SLAG]: [['slag', new Uint8Array(256).fill(CODE.DEEP)]],
      [DECK]: [0, 1, 2].map((v) => [`deck_v${v}`, gunmetalTile(M, K, v)]),
    }),
    transitions: [
      { lo: SLAG, up: DECK, name: 'slag_deck', make: (m) => wangSlagDeck(M, TR, K, m) },
    ],
    pickBase(m, ids, i, j) {
      if (m === SLAG) return ids[0];
      return ids[hash(i, j, 41) < 0.65 ? 0 : hash(i, j, 42) < 0.5 ? 1 : 2];
    },
    /**
     * Authoritative hard-surface architectural raster pass (rails, turnouts, basalt sub-pits, glowing grates,
     * copper pipes with flanges, circular turntables, crucible & cooling vats, retaining walls with baked warm
     * slag rim glow, cast shadows, and bolted expansion bulkheads).
     * Strictly preserves water/solid classification: solid deck pixels ONLY receive non-water codes (K, M, TR),
     * slag trough pixels ONLY receive slag/sea special codes (CODE.*).
     */
    landPass(r, W, H, { chunk, sea, wyOfR, padRows }) {
      let painted = 0;
      const chunkH = chunk.rows * T;
      const mod = (a, n) => ((a % n) + n) % n;

      // Safe writers that NEVER cross the water/solid boundary (guaranteeing 100% agreement!)
      const putSolid = (lx, R, code) => {
        if (lx <= S3_SLAG_LEFT_MAX_X || lx >= S3_SLAG_RIGHT_MIN_X) return;
        const px = lx - ORIGIN_X;
        if (px < 0 || px >= W || R < 0 || R >= H) return;
        if (sea.isSeaCode(r[R * W + px])) return;
        r[R * W + px] = code;
        painted++;
      };
      const putSlag = (lx, R, code) => {
        if (lx > S3_SLAG_LEFT_MAX_X && lx < S3_SLAG_RIGHT_MIN_X) return;
        const px = lx - ORIGIN_X;
        if (px < 0 || px >= W || R < 0 || R >= H) return;
        if (!sea.isSeaCode(r[R * W + px])) return;
        r[R * W + px] = code;
        painted++;
      };
      const getPx = (lx, R) => {
        const px = lx - ORIGIN_X;
        if (px < 0 || px >= W || R < 0 || R >= H) return 0;
        return r[R * W + px];
      };

      // Helper: fill a solid rectangle with 45° SE hard cast shadow on the deck
      const paintRaisedBlock = (x0, x1, r0, r1, fillCode, hiCode, shCode, castLen = 0) => {
        if (castLen > 0) {
          for (let R = r0 - castLen; R <= r1 - 1; R++) {
            for (let lx = x0 + 1; lx <= x1 + castLen; lx++) {
              if (lx >= x0 && lx <= x1 && R >= r0 && R <= r1) continue;
              const dx = lx > x1 ? lx - x1 : 0;
              const dy = R < r0 ? r0 - R : 0;
              if (dx <= castLen && dy <= castLen && lx - x0 >= 1 && r1 - R >= 1) {
                putSolid(lx, R, (dx <= 2 || dy <= 2) ? K : M[0]);
              }
            }
          }
        }
        for (let R = r0; R <= r1; R++) {
          for (let lx = x0; lx <= x1; lx++) {
            const isN = R === r1;
            const isS = R === r0;
            const isW = lx === x0;
            const isE = lx === x1;
            if (isS || isE) putSolid(lx, R, K);
            else if (R === r0 + 1 || lx === x1 - 1) putSolid(lx, R, shCode);
            else if (isN || isW) putSolid(lx, R, hiCode);
            else putSolid(lx, R, fillCode);
          }
        }
      };

      // Helper: recessed dark basalt pit with top-left INNER shadow (light from NW -> N & W inner walls are dark!)
      const paintBasaltPit = (x0, x1, r0, r1, withGrateGlow = false, glowStrength = 1) => {
        for (let R = r0; R <= r1; R++) {
          for (let lx = x0; lx <= x1; lx++) {
            const dN = r1 - R;
            const dS = R - r0;
            const dW = lx - x0;
            const dE = x1 - lx;
            // Raised curb frame around recessed pit
            if (dN === 0 || dW === 0) { putSolid(lx, R, M[1]); continue; }
            if (dS === 0 || dE === 0) { putSolid(lx, R, M[6]); continue; }
            if (dS === 1 || dE === 1) { putSolid(lx, R, M[5]); continue; }
            // Deep recessed inner cliff wall (shadowed on N and W sides — reversed bevel for concavity!)
            if (dN <= 4 || dW <= 4) {
              putSolid(lx, R, (dN <= 2 || dW <= 2) ? K : M[0]);
              continue;
            }
            if (!withGrateGlow) {
              // Fractured dark volcanic basalt chasm floor (cleaned PixelLab basalt_tex) under broad steel cross-ties
              const isBeam = ((R - r0) % 28) < 4;
              if (isBeam) putSolid(lx, R, ((R - r0) % 28) === 3 ? M[3] : M[1]);
              else {
                const bx = mod(lx, basaltTex.w);
                const by = mod(R, basaltTex.h);
                putSolid(lx, R, basaltTex.grid[by * basaltTex.w + bx]);
              }
              continue;
            }
            // Heavy industrial cast-iron grate beams (4 px bars every 12 px) over deep glowing furnace pit (low micro-noise!)
            const isBarY = ((R - r0) % 12) < 4;
            const isBarX = ((lx - x0) % 18) < 3;
            if (isBarY || isBarX) {
              const barLit = isBarY && ((R - r0) % 12) === 3;
              putSolid(lx, R, barLit ? M[3] : M[1]);
            } else {
              const cx = (x0 + x1) * 0.5;
              const cy = (r0 + r1) * 0.5;
              const rx = Math.max(4, (x1 - x0) * 0.45);
              const ry = Math.max(4, (r1 - r0) * 0.45);
              const dist = Math.hypot((lx - cx) / rx, (R - cy) / ry);
              const heat = (1 - dist * 0.78) * glowStrength;
              if (heat > 0.82) putSolid(lx, R, TR[12]);
              else if (heat > 0.62) putSolid(lx, R, TR[11]);
              else if (heat > 0.40) putSolid(lx, R, TR[10]);
              else if (heat > 0.20) putSolid(lx, R, TR[9]);
              else putSolid(lx, R, TR[8]);
            }
          }
        }
      };

      // Helper: vertical copper pipe run with cylindrical shading, bolted flanges & 3 px SE cast shadow
      const paintCopperPipeV = (cx, r0, r1, radius = 3) => {
        for (let R = r0; R <= r1; R++) {
          const isFlange = ((R - r0) % 18) < 3;
          const rad = isFlange ? radius + 1 : radius;
          // Cast shadow to east (+dx)
          for (let dx = rad + 1; dx <= rad + 3; dx++) putSolid(cx + dx, R - 2, dx === rad + 1 ? K : M[0]);
          for (let dx = -rad; dx <= rad; dx++) {
            let c = TR[2];
            if (dx === -rad) c = isFlange ? TR[4] : TR[3];
            else if (dx === -rad + 1) c = TR[4];
            else if (dx === rad) c = K;
            else if (dx === rad - 1) c = TR[0];
            else if (dx > 0) c = TR[1];
            if (isFlange && ((R - r0) % 18) === 0) c = TR[0];
            putSolid(cx + dx, R, c);
          }
        }
      };

      // Helper: horizontal copper pipe run with bolted flanges & 4 px south cast shadow
      const paintCopperPipeH = (x0, x1, cR, radius = 2) => {
        for (let lx = x0; lx <= x1; lx++) {
          const isFlange = ((lx - x0) % 16) < 3;
          const rad = isFlange ? radius + 1 : radius;
          // Cast shadow to south (-dR)
          for (let s = 1; s <= 4; s++) putSolid(lx + 2, cR - rad - s, s <= 2 ? K : M[0]);
          for (let dR = -rad; dR <= rad; dR++) {
            let c = TR[2];
            if (dR === rad) c = isFlange ? TR[4] : TR[3];
            else if (dR === rad - 1) c = TR[4];
            else if (dR === -rad) c = K;
            else if (dR === -rad + 1) c = TR[0];
            else if (dR < 0) c = TR[1];
            if (isFlange && ((lx - x0) % 16) === 0) c = TR[0];
            putSolid(lx, cR + dR, c);
          }
        }
      };

      // Helper: elevated horizontal steel catwalk gantry with clean bolted tread plates, hazard edge & long SE cast shadow
      const paintCatwalkH = (x0, x1, r0, r1, shadowLen = 7) => {
        for (let R = r0 - shadowLen; R < r0; R++) {
          for (let lx = x0 + 2; lx <= x1 + 4; lx++) putSolid(lx, R, R >= r0 - 3 ? K : M[0]);
        }
        const rMid = Math.round((r0 + r1) * 0.5);
        for (let R = r0; R <= r1; R++) {
          for (let lx = x0; lx <= x1; lx++) {
            if (R === r1) putSolid(lx, R, M[7]); // bright sunlit north guardrail
            else if (R === r0) putSolid(lx, R, K); // dark south shadow edge
            else if (R === r0 + 1) putSolid(lx, R, ((lx + R) & 7) < 4 ? TR[7] : M[0]); // hazard edge
            else if (R === r1 - 1) putSolid(lx, R, M[6]);
            else {
              const modX = ((lx - x0) % 12 + 12) % 12;
              if (modX === 0) putSolid(lx, R, M[6]);
              else if (modX === 11) putSolid(lx, R, M[2]);
              else if (R === rMid) putSolid(lx, R, M[3]);
              else putSolid(lx, R, M[4]);
            }
          }
        }
      };

      // Helper: circular recessed vat (either glowing crucible or cool industrial coolant vat)
      const paintCircularVat = (cx, cR, outerR, isMolten) => {
        // Hard 45° SE cast shadow on deck
        for (let dR = -outerR - 6; dR <= outerR; dR++) {
          for (let dx = -outerR; dx <= outerR + 6; dx++) {
            const dSh = Math.hypot(dx - 5, dR + 5);
            const dSelf = Math.hypot(dx, dR);
            if (dSh <= outerR && dSelf > outerR) putSolid(cx + dx, cR + dR, dSh <= outerR - 2 ? K : M[0]);
          }
        }
        for (let dR = -outerR; dR <= outerR; dR++) {
          for (let dx = -outerR; dx <= outerR; dx++) {
            const d = Math.hypot(dx, dR);
            if (d > outerR) continue;
            const lit = (-dx + dR) / (outerR * 1.414);
            if (d >= outerR - 1.3) {
              putSolid(cx + dx, cR + dR, lit > 0 ? M[7] : K);
            } else if (d >= outerR - 4.2) {
              // Heavy riveted steel vat rim collar
              const isBolt = Math.abs(Math.sin(Math.atan2(dR, dx) * 6)) > 0.94 && Math.abs(d - (outerR - 2.7)) < 0.9;
              if (isBolt) putSolid(cx + dx, cR + dR, lit > -0.1 ? M[7] : M[1]);
              else putSolid(cx + dx, cR + dR, lit > 0.2 ? M[6] : lit > -0.25 ? M[4] : M[2]);
            } else if (d >= outerR - 5.6) {
              // Inner recessed wall (reversed light!)
              putSolid(cx + dx, cR + dR, lit > 0 ? K : M[5]);
            } else {
              // Liquid vat core
              const rNorm = d / (outerR - 5.6);
              if (isMolten) {
                const wave = Math.sin(dx * 0.45 + dR * 0.35) * 0.16;
                const h = 1 - rNorm * 0.72 + wave;
                putSolid(cx + dx, cR + dR, h > 0.8 ? TR[12] : h > 0.58 ? TR[11] : h > 0.36 ? TR[10] : TR[9]);
              } else {
                const ring = Math.sin(d * 0.85) > 0.25;
                putSolid(cx + dx, cR + dR, (rNorm < 0.45 || ring) && lit > -0.2 ? M[13] : M[12]);
              }
            }
          }
        }
      };

      // Helper: giant sunken circular rail turntable pit centered on x = 135 (Act 3 & Boss Arena!)
      const paintTurntable = (cx, cR, outerR, subtle = false) => {
        for (let dR = -outerR - 2; dR <= outerR + 2; dR++) {
          for (let dx = -outerR - 2; dx <= outerR + 2; dx++) {
            const d = Math.hypot(dx, dR);
            if (d > outerR + 2) continue;
            const lx = cx + dx;
            const R = cR + dR;
            const lit = (-dx + dR) / (outerR * 1.414);
            if (d > outerR) {
              // Outer raised steel coping ring
              putSolid(lx, R, lit > 0 ? M[7] : M[1]);
            } else if (d > outerR - 4) {
              // Warning collar ring
              const ang = Math.atan2(dR, dx);
              const chev = (Math.floor((ang + Math.PI) * 10) & 1) === 0;
              if (subtle) putSolid(lx, R, lit > 0 ? M[5] : M[2]);
              else putSolid(lx, R, chev ? TR[6] : M[1]);
            } else if (d > outerR - 7) {
              // Deep recessed pit wall (dark on NW, lit on SE)
              putSolid(lx, R, lit > 0 ? K : M[4]);
            } else if (d > 14) {
              // Recessed circular gear ring & rotating cross-bridge girders
              const onSpoke = Math.abs(dR) <= 5 || Math.abs(dx - dR) <= 4 || Math.abs(dx + dR) <= 4;
              const onGearTrack = Math.abs(d - (outerR - 14)) < 2.2;
              if (onSpoke) {
                const edge = Math.abs(dR) === 5 || Math.abs(dx - dR) === 4 || Math.abs(dx + dR) === 4;
                putSolid(lx, R, edge ? (lit > 0 ? M[6] : K) : M[4]);
              } else if (onGearTrack) {
                putSolid(lx, R, M[5]);
              } else if (subtle) {
                putSolid(lx, R, M[2]);
              } else {
                // Deep dark basalt pit floor with subtle radial struts
                putSolid(lx, R, d > outerR - 13 && lit > 0.1 ? K : M[0]);
              }
            } else {
              // Central turntable pivot hub
              if (d > 12) putSolid(lx, R, lit > 0 ? M[7] : K);
              else if (d > 6) putSolid(lx, R, lit > 0 ? M[5] : M[3]);
              else putSolid(lx, R, subtle ? M[4] : TR[2]);
            }
          }
        }
      };

      // Helper: diagonal rail crossover / turnout points linking trackA to trackB across [r0..r1]
      const paintRailTurnout = (xFrom, xTo, r0, r1) => {
        const span = r1 - r0;
        for (let R = r0; R <= r1; R++) {
          const t = (R - r0) / span;
          const cx = Math.round(xFrom + (xTo - xFrom) * t);
          // Recessed dark ballast bed under diagonal turnout
          for (let dx = -7; dx <= 7; dx++) putSolid(cx + dx, R, Math.abs(dx) === 7 ? M[1] : M[9]);
          // Sleepers
          if ((R % 6) < 2) {
            for (let dx = -6; dx <= 6; dx++) putSolid(cx + dx, R, (R % 6) === 1 ? M[11] : M[8]);
          }
          // Twin steel turnout rails (±4 px)
          for (const side of [-4, 4]) {
            putSolid(cx + side - 1, R, M[7]);
            putSolid(cx + side, R, M[6]);
            putSolid(cx + side + 1, R, K);
          }
        }
        // Switch point lever box beside start of turnout
        const boxX = xFrom < xTo ? xFrom + 11 : xFrom - 17;
        paintRaisedBlock(boxX, boxX + 6, r0 + 2, r0 + 10, M[4], M[7], M[1], 3);
        putSolid(boxX + 3, r0 + 6, TR[7]); // yellow switch lever indicator
        putSolid(boxX + 3, r0 + 7, TR[3]); // copper linkage bar
      };

      // Helper: paint the 3 continuous vertical steel rails on top of any underlying trestle/turntable/bulkhead
      const paintThreeRails = () => {
        for (let R = 0; R < H; R++) {
          const wy = wyOfR(R);
          const sleeperPhase = mod(wy, 7);
          const isSleeper = sleeperPhase < 2;
          const isGlint = mod(wy, 32) < 2;
          for (const center of S3_RAIL_TRACK_CENTERS) {
            // West trestle drop-edge highlight & east trestle hard cast shadow (3 px)
            putSolid(center - S3_RAIL_HALF_WIDTH - 1, R, M[6]);
            putSolid(center + S3_RAIL_HALF_WIDTH + 1, R, M[0]);
            putSolid(center + S3_RAIL_HALF_WIDTH + 2, R, M[1]);
            for (let dx = -S3_RAIL_HALF_WIDTH; dx <= S3_RAIL_HALF_WIDTH; dx++) {
              const lx = center + dx;
              const ad = Math.abs(dx);
              if (ad === S3_RAIL_HALF_WIDTH) {
                putSolid(lx, R, dx < 0 ? M[4] : M[1]);
              } else if (ad === 4) {
                // Steel rail head (crisp lit top-left rail bar with calm glint)
                putSolid(lx, R, isGlint ? M[7] : M[6]);
              } else if (dx === -3 || dx === 5) {
                // Shaded east flank of each rail bar (M1 instead of K to keep micro-noise calm)
                putSolid(lx, R, M[1]);
              } else if (isSleeper && ad <= 6) {
                putSolid(lx, R, sleeperPhase === 1 ? M[10] : M[8]);
              } else {
                // Clean recessed rail bed
                putSolid(lx, R, dx === -S3_RAIL_HALF_WIDTH + 1 ? M[8] : M[9]);
              }
            }
          }
        }
      };

      // Helper: enhance both side slag troughs with east-wall 8 px hard cast shadow + west-wall canyon shadow + warm wall glow
      const paintSlagTroughLighting = () => {
        for (let R = 0; R < H; R++) {
          const wy = wyOfR(R);
          // West slag trough [0..34]: shadow on far-left edge (0..3), hot shelf near heated foundry wall (28..33), lap at 34
          for (let lx = 0; lx <= 3; lx++) putSlag(lx, R, CODE.DEEP_SH);
          for (let lx = 28; lx <= 33; lx++) {
            const cur = getPx(lx, R);
            if (cur === CODE.DEEP) putSlag(lx, R, CODE.SHELF);
          }
          putSlag(34, R, CODE.LAP);

          // East slag trough [236..270]: dramatic 8 px hard cast shadow from tall east retaining wall (236..243)!
          for (let lx = 236; lx <= 243; lx++) putSlag(lx, R, CODE.DEEP_SH);

          // Heavy retaining-wall buttress piers + segmented hazard zones (architectural steel parapet, not unbroken barber-poles!)
          const bayPhase = mod(wy, 96);
          const onPier = (bayPhase >= 14 && bayPhase <= 28) || (bayPhase >= 62 && bayPhase <= 76);
          const onHazard = bayPhase >= 30 && bayPhase <= 60;
          // West wall parapet [35..43]
          putSolid(35, R, onPier ? TR[11] : TR[10]); // baked 1st px hot slag rim!
          putSolid(36, R, onPier ? TR[10] : TR[9]);  // baked 2nd px warm rim!
          putSolid(37, R, onPier ? M[7] : M[6]);     // crisp bright NW lit steel coping
          for (let lx = 38; lx <= 41; lx++) {
            if (onPier) putSolid(lx, R, (bayPhase === 28 || bayPhase === 76) ? M[7] : (bayPhase === 14 || bayPhase === 62) ? K : M[5]);
            else if (onHazard) putSolid(lx, R, ((lx + wy) & 7) < 4 ? TR[7] : M[0]);
            else putSolid(lx, R, lx === 38 ? M[5] : M[4]);
          }
          putSolid(42, R, M[1]);
          putSolid(43, R, M[0]);
          // Cast shadow east of west-wall piers (5 px)
          if ((bayPhase >= 10 && bayPhase <= 26) || (bayPhase >= 58 && bayPhase <= 74)) {
            for (let lx = 44; lx <= 48; lx++) putSolid(lx, R, lx <= 45 ? K : M[0]);
          }

          // East wall parapet [227..235]
          putSolid(227, R, M[6]); // lit inner curb lip
          putSolid(228, R, M[5]);
          for (let lx = 229; lx <= 232; lx++) {
            if (onPier) putSolid(lx, R, (bayPhase === 28 || bayPhase === 76) ? M[6] : (bayPhase === 14 || bayPhase === 62) ? K : M[4]);
            else if (onHazard) putSolid(lx, R, ((lx - wy + 256) & 7) < 4 ? TR[6] : M[0]);
            else putSolid(lx, R, lx === 229 ? M[4] : M[3]);
          }
          putSolid(233, R, K);     // shadowed wall drop
          putSolid(234, R, TR[9]); // baked 2nd px warm slag rim bounce on shadowed wall
          putSolid(235, R, onPier ? TR[11] : TR[10]); // baked 1st px hot slag rim!
        }
      };

      // Helper: big clean architectural gunmetal deck plates (32x32 or 48x48); lower floor is cooler/darker so raised platforms pop!
      const paintDeckGrid = (plateW, plateH, brightBias = 0, chamfer = false) => {
        for (let R = 0; R < H; R++) {
          const wy = chunk.loop ? mod(wyOfR(R), chunkH) : wyOfR(R);
          const cy = Math.floor(wy / plateH);
          const ay = mod(wy, plateH);
          for (let lx = 44; lx <= 226; lx++) {
            const cx = Math.floor((lx - 44) / plateW);
            const ax = mod(lx - 44, plateW);
            const roll = hash(cx, cy, 17);
            const body = roll < 0.42 - brightBias ? M[3] : roll > 0.78 - brightBias ? M[5] : M[4];
            if (chamfer) {
              const cut = ax + ay < 5 || (plateW - 1 - ax) + ay < 5 || ax + (plateH - 1 - ay) < 5 || (plateW - 1 - ax) + (plateH - 1 - ay) < 5;
              if (cut) { putSolid(lx, R, M[0]); continue; }
            }
            if (ax === 0 || ay === plateH - 1) putSolid(lx, R, body === M[5] ? M[7] : M[6]); // bright NW bevel
            else if (ax === plateW - 1 || ay === 0) putSolid(lx, R, M[1]); // dark SE joint
            else if (ax === 1 || ay === plateH - 2) putSolid(lx, R, body === M[5] ? M[6] : M[5]);
            else if ((ax === 4 || ax === plateW - 5) && (ay === 4 || ay === plateH - 5)) putSolid(lx, R, ax === 4 ? M[6] : M[2]);
            else putSolid(lx, R, body);
          }
        }
      };

      // Helper: loop-safe localWy -> all padded R rows matching localWy in [0, chunkH)
      const forWrappedY = (localY0, localY1, fn) => {
        if (chunk.loop) {
          for (let shift = -chunkH; shift <= chunkH; shift += chunkH) {
            const r0 = padRows * T + localY0 + shift;
            const r1 = padRows * T + localY1 + shift;
            if (r1 < 0 || r0 >= H) continue;
            fn(r0, r1);
          }
        } else {
          fn(padRows * T + localY0, padRows * T + localY1);
        }
      };

      // ── 1. SEAM CHUNKS (bolted full-width foundry expansion bulkheads) ───────────────────────────────────────
      if (chunk.id.startsWith('seam_')) {
        paintDeckGrid(32, 32, 0.1, chunk.id.includes('fortress') || chunk.id.includes('boss'));
        const rBase = padRows * T;
        const rTop = (padRows + chunk.rows) * T - 1;
        // Heavy full-width expansion bulkhead girder sealing localWy = 0..24
        paintRaisedBlock(44, 226, rBase + 2, rBase + 14, M[5], M[7], M[1], 4);
        // Hazard warning bar across the bulkhead
        for (let R = rBase + 5; R <= rBase + 10; R++) {
          for (let lx = 46; lx <= 224; lx++) putSolid(lx, R, ((lx + R) & 7) < 4 ? TR[7] : K);
        }
        if (chunk.rows >= 4) {
          // Transverse copper steam main + bright staging deck threshold
          paintCopperPipeH(44, 226, rBase + 26, 3);
          paintRaisedBlock(44, 226, rBase + 38, rTop - 4, M[5], M[7], M[2], 5);
          // Recessed glowing vent slits on threshold
          paintBasaltPit(82, 118, rBase + 42, rTop - 8, true, 0.9);
          paintBasaltPit(152, 188, rBase + 42, rTop - 8, true, 0.9);
        }
        paintThreeRails();
        paintSlagTroughLighting();
        return { painted };
      }

      // ── 2. ACT 1 — OUTER RAIL YARD (Seg 0 & Seg 1, 48 rows = 768 px) ─────────────────────────────────────────
      if (chunk.id === 'act1_yard') {
        paintDeckGrid(32, 32, 0.0, false);

        // Set-piece A (y 18..128): Deep basalt sub-trestle pit (west bay) + bright switch deck (east bay) + rail turnout
        forWrappedY(18, 128, (r0, r1) => {
          paintBasaltPit(81, 121, r0, r1, false);
          paintBasaltPit(88, 114, r0 + 24, r1 - 24, true, 0.85);
          paintRaisedBlock(149, 189, r0 + 6, r1 - 6, M[5], M[7], M[2], 6);
          paintCopperPipeV(47, r0 - 12, r1 + 30, 2);
          paintCopperPipeV(223, r0 - 12, r1 + 30, 2);
        });
        forWrappedY(44, 108, (r0, r1) => paintRailTurnout(135, 202, r0, r1));

        // Set-piece B (y 160..300): Dual open basalt chasm pits under rail trestles + catwalk gantry + flanged copper pipes!
        forWrappedY(160, 298, (r0, r1) => {
          paintBasaltPit(80, 122, r0, r1, false);
          paintBasaltPit(148, 190, r0, r1, false);
          paintCatwalkH(44, 226, r0 + 58, r0 + 74, 9);
          paintCopperPipeH(44, 226, r0 + 82, 3);
        });

        // Set-piece C (y 324..472): Bright sunlit rail transfer platform with coolant sumps (north) & clean turnout (south)!
        forWrappedY(324, 472, (r0, r1) => {
          paintRaisedBlock(79, 123, r0, r1, M[5], M[7], M[2], 7);
          paintRaisedBlock(147, 191, r0, r1, M[5], M[7], M[2], 7);
          paintCircularVat(101, r1 - 36, 14, false);
          paintCircularVat(169, r1 - 36, 14, false);
          paintCopperPipeV(47, r0, r1 + 20, 2);
          paintCopperPipeV(223, r0, r1 + 20, 2);
        });
        forWrappedY(336, 396, (r0, r1) => paintRailTurnout(68, 135, r0, r1));

        // Set-piece D (y 496..620): Glowing recessed furnace grate ducts + overhead copper manifold bridge
        forWrappedY(496, 616, (r0, r1) => {
          paintBasaltPit(80, 122, r0, r1, true, 0.95);
          paintBasaltPit(148, 190, r0, r1, true, 0.95);
          paintCatwalkH(44, 226, r0 + 52, r0 + 66, 8);
          paintCopperPipeH(44, 226, r0 + 74, 3);
        });

        // Set-piece E (y 650..744): North yard switch apron + diagonal turnout + basalt drainage bay
        forWrappedY(650, 744, (r0, r1) => {
          paintRaisedBlock(80, 122, r0, r1, M[5], M[7], M[2], 6);
          paintBasaltPit(148, 190, r0, r1, false);
          paintCopperPipeV(47, r0 - 10, r1 + 20, 2);
        });
        forWrappedY(662, 728, (r0, r1) => paintRailTurnout(135, 68, r0, r1));

        paintThreeRails();
        paintSlagTroughLighting();
        return { painted };
      }

      // ── 3. ACT 2 — SMELTER FURNACE CORE (Seg 2, 3, 4, 48 rows = 768 px) ──────────────────────────────────────
      if (chunk.id === 'act2_smelter') {
        paintDeckGrid(32, 32, 0.04, false);

        // Transverse molten slag-pour overflow chutes feeding the side troughs (strictly solid ember codes TR[9..12]!)
        const paintSlagPourChute = (rMid) => {
          for (const [x0, x1] of [[35, 59], [211, 235]]) {
            for (let dR = -8; dR <= 8; dR++) {
              const R = rMid + dR;
              for (let lx = x0; lx <= x1; lx++) {
                const ad = Math.abs(dR);
                if (ad === 8) putSolid(lx, R, dR > 0 ? M[7] : K);
                else if (ad >= 6) putSolid(lx, R, dR > 0 ? M[5] : M[1]);
                else if (ad === 5) putSolid(lx, R, TR[9]); // warm baked chute curb rim!
                else if (ad >= 3) putSolid(lx, R, TR[10]);
                else if (ad >= 1) putSolid(lx, R, TR[11]);
                else putSolid(lx, R, TR[12]);
              }
            }
          }
        };

        // Set-piece A (y 20..180): Massive twin recessed glowing furnace grate pits + transverse slag-pour chutes
        forWrappedY(24, 176, (r0, r1) => {
          paintBasaltPit(79, 123, r0, r1, true, 1.05);
          paintBasaltPit(147, 191, r0, r1, true, 1.05);
          paintSlagPourChute(Math.round((r0 + r1) * 0.5));
          paintCatwalkH(78, 192, Math.round((r0 + r1) * 0.5) - 6, Math.round((r0 + r1) * 0.5) + 6, 7);
        });

        // Set-piece B (y 204..376): Bright crucible staging platform with glowing smelter vats & cool quench vats!
        forWrappedY(208, 372, (r0, r1) => {
          paintRaisedBlock(78, 124, r0, r1, M[5], M[7], M[2], 7);
          paintRaisedBlock(146, 192, r0, r1, M[5], M[7], M[2], 7);
          paintCircularVat(101, r0 + 42, 18, true);  // glowing crucible vat
          paintCircularVat(101, r1 - 42, 18, false); // teal quench cooling vat
          paintCircularVat(169, r0 + 42, 18, false); // teal quench cooling vat
          paintCircularVat(169, r1 - 42, 18, true);  // glowing crucible vat
          paintCopperPipeV(47, r0 - 16, r1 + 16, 2);
          paintCopperPipeV(223, r0 - 16, r1 + 16, 2);
        });

        // Set-piece C (y 400..564): Deep basalt sub-chasm + staggered copper pipe manifold + catwalk gantry
        forWrappedY(404, 560, (r0, r1) => {
          paintBasaltPit(79, 123, r0, r1, false);
          paintBasaltPit(147, 191, r0, r1, false);
          paintCatwalkH(44, 226, r0 + 46, r0 + 60, 10);
          paintCopperPipeH(44, 226, r0 + 68, 3);
          paintCopperPipeH(44, 226, r0 + 80, 3);
          paintSlagPourChute(r0 + 124);
        });

        // Set-piece D (y 588..748): Asymmetric smelter furnace grate bay + raised transfer apron
        forWrappedY(592, 744, (r0, r1) => {
          paintBasaltPit(79, 123, r0, r1, true, 1.0);
          paintRaisedBlock(147, 191, r0, r0 + 68, M[5], M[7], M[2], 6);
          paintBasaltPit(147, 191, r0 + 80, r1, true, 1.0);
          paintCircularVat(169, r0 + 34, 15, true);
          paintSlagPourChute(r0 + 114);
        });

        paintThreeRails();
        paintSlagTroughLighting();
        return { painted };
      }

      // ── 4. ACT 3 — RAIL-FORTRESS STAGING DECK (Seg 5 & Seg 6, 48 rows = 768 px) ──────────────────────────────
      if (chunk.id === 'act3_fortress') {
        paintDeckGrid(48, 48, 0.14, true);

        // Evenly spaced 384 px apart (> 1 full screen!) so never two turntables on the same screen:
        // Set-piece A (center y = 160): Giant sunken circular rail turntable #1 centered on x=135!
        forWrappedY(160, 160, (rMid) => {
          paintTurntable(135, rMid, 52, false);
          paintCopperPipeV(47, rMid - 72, rMid + 72, 2);
          paintCopperPipeV(223, rMid - 72, rMid + 72, 2);
        });

        // Set-piece B (y 252..444): Monumental raised sunlit chamfered blast-armor bastions + flanking hazard staging bars
        forWrappedY(252, 444, (r0, r1) => {
          paintRaisedBlock(89, 123, r0, r1, M[5], M[7], M[1], 7);
          paintRaisedBlock(147, 181, r0, r1, M[5], M[7], M[1], 7);
          for (let R = r0 + 8; R <= r1 - 8; R++) {
            const wy = wyOfR(R);
            for (let lx = 80; lx <= 86; lx++) putSolid(lx, R, ((lx + wy) & 15) < 7 ? TR[7] : M[0]);
            for (let lx = 184; lx <= 190; lx++) putSolid(lx, R, ((lx - wy + 256) & 15) < 7 ? TR[7] : M[0]);
          }
          paintBasaltPit(95, 117, r0 + 44, r1 - 44, true, 0.9);
          paintBasaltPit(153, 175, r0 + 44, r1 - 44, true, 0.9);
          paintCopperPipeH(44, 226, r0 + 20, 3);
          paintCopperPipeH(44, 226, r1 - 20, 3);
        });

        // Set-piece C (center y = 544): Giant sunken rail turntable #2 (384 px north of #1)!
        forWrappedY(544, 544, (rMid) => {
          paintTurntable(135, rMid, 52, false);
          paintCopperPipeV(47, rMid - 64, rMid + 64, 2);
          paintCopperPipeV(223, rMid - 64, rMid + 64, 2);
        });

        // Set-piece D (y 628..752 & 0..84 wrapped): Deep fortress basalt abyss bays + heavy overhead catwalk gantry
        forWrappedY(636, 756, (r0, r1) => {
          paintBasaltPit(82, 123, r0, r1, false);
          paintBasaltPit(147, 188, r0, r1, false);
          paintCatwalkH(44, 226, r0 + 52, r0 + 68, 10);
          paintCopperPipeH(44, 226, r0 + 76, 3);
        });

        paintThreeRails();
        paintSlagTroughLighting();
        return { painted };
      }

      // ── 5. BOSS ARENA (Seg 7 — Rail-Fortress War-Engine, 36 rows = 576 px) ───────────────────────────────────
      // Clean, high-value cool-slate gunmetal fortress deck with giant subtle turntable & dark recessed side pits
      // so the dark soot-iron + blazing-orange Core S3 Boss separates with maximum clarity!
      if (chunk.id === 'boss_arena') {
        paintDeckGrid(48, 48, 0.30, true);
        // Subtle recessed basalt gutters far from boss center (on outer shoulders) + clean bright staging deck
        forWrappedY(144, 144, (rMid) => paintTurntable(135, rMid, 54, true));
        forWrappedY(432, 432, (rMid) => paintTurntable(135, rMid, 54, true));
        forWrappedY(24, 96, (r0, r1) => {
          paintRaisedBlock(84, 122, r0, r1, M[5], M[7], M[2], 5);
          paintRaisedBlock(148, 186, r0, r1, M[5], M[7], M[2], 5);
        });
        forWrappedY(264, 344, (r0, r1) => {
          paintBasaltPit(86, 120, r0, r1, false);
          paintBasaltPit(150, 184, r0, r1, false);
          paintCopperPipeH(44, 226, r0 - 12, 2);
        });
        paintThreeRails();
        paintSlagTroughLighting();
        return { painted };
      }

      paintThreeRails();
      paintSlagTroughLighting();
      return { painted };
    },
    landmarks: {
      pack: 'assets/sprites/core_s3-landmarks',
      spritePrefix: 'v8p_lm_cs3_',
      window: 192,
      start: 24,
      clear: [4, 12],
      rules: {
        // Wall-hugging foundry landmarks straddling the west (x~35) and east (x~235) retaining walls:
        // completely clear of the 3 active rails (68, 135, 202) and non-rail ground spawn corridors!
        chimney_stack: { on: [SLAG, DECK], landRows: 'centre' },
        smelter_vat: { on: [SLAG, DECK], landRows: 'centre' },
        gantry_crane: { on: [SLAG, DECK], landRows: 'centre' },
        control_cabin: { on: [SLAG, DECK], landRows: 'centre' },
        ladle_car: { on: [SLAG, DECK], landRows: 'centre' },
        overhead_gantry: { on: [SLAG, DECK], landRows: 'centre' },
      },
      xScore: (cx, type, w0) => {
        // Alternate west retaining wall (cx ~ 42) and east retaining wall (cx ~ 228) every window
        const target = Math.floor(w0 / 192) % 2 ? 228 : 42;
        if (cx > 58 && cx < 212) return 9999; // keep strictly on the retaining-wall shoulders!
        return 0.4 * Math.abs(cx - target);
      },
    },
    core: {
      chunks: [
        {
          id: 'act1_yard',
          rows: 48, // 768 px loopable Outer Rail Yard
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: foundrySurfaceKind,
          checkPoints: foundryCheckPoints(48),
          lockPixel: () => true,
          landmarks: {
            window: 192,
            start: 24,
            spawns: RAIL_AND_LANE_EXCLUSIONS(48),
            rules: {
              chimney_stack: { on: [SLAG, DECK], landRows: 'centre' },
              control_cabin: { on: [SLAG, DECK], landRows: 'centre' },
              gantry_crane: { on: [SLAG, DECK], landRows: 'centre' },
              overhead_gantry: { on: [SLAG, DECK], landRows: 'centre' },
            },
          },
        },
        {
          id: 'seam_to_smelter',
          rows: 4,
          loop: false,
          worldOriginY: 0,
          smoothR: 0,
          sample: foundrySurfaceKind,
          southSeam: foundrySurfaceKind,
          northSeam: foundrySurfaceKind,
          checkPoints: foundryCheckPoints(4),
          lockPixel: () => true,
          landmarks: null,
        },
        {
          id: 'seam_smelter_joint',
          rows: 2,
          loop: false,
          worldOriginY: 0,
          smoothR: 0,
          sample: foundrySurfaceKind,
          southSeam: foundrySurfaceKind,
          northSeam: foundrySurfaceKind,
          checkPoints: foundryCheckPoints(2),
          lockPixel: () => true,
          landmarks: null,
        },
        {
          id: 'act2_smelter',
          rows: 48, // 768 px loopable Smelter Furnace Core
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: foundrySurfaceKind,
          checkPoints: foundryCheckPoints(48),
          lockPixel: () => true,
          landmarks: {
            window: 192,
            start: 24,
            spawns: RAIL_AND_LANE_EXCLUSIONS(48),
            rules: {
              smelter_vat: { on: [SLAG, DECK], landRows: 'centre' },
              ladle_car: { on: [SLAG, DECK], landRows: 'centre' },
              chimney_stack: { on: [SLAG, DECK], landRows: 'centre' },
              gantry_crane: { on: [SLAG, DECK], landRows: 'centre' },
            },
          },
        },
        {
          id: 'seam_to_fortress',
          rows: 4,
          loop: false,
          worldOriginY: 0,
          smoothR: 0,
          sample: foundrySurfaceKind,
          southSeam: foundrySurfaceKind,
          northSeam: foundrySurfaceKind,
          checkPoints: foundryCheckPoints(4),
          lockPixel: () => true,
          landmarks: null,
        },
        {
          id: 'seam_fortress_joint',
          rows: 2,
          loop: false,
          worldOriginY: 0,
          smoothR: 0,
          sample: foundrySurfaceKind,
          southSeam: foundrySurfaceKind,
          northSeam: foundrySurfaceKind,
          checkPoints: foundryCheckPoints(2),
          lockPixel: () => true,
          landmarks: null,
        },
        {
          id: 'act3_fortress',
          rows: 48, // 768 px loopable Rail-Fortress Staging Deck
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: foundrySurfaceKind,
          checkPoints: foundryCheckPoints(48),
          lockPixel: () => true,
          landmarks: {
            window: 192,
            start: 24,
            spawns: RAIL_AND_LANE_EXCLUSIONS(48),
            rules: {
              chimney_stack: { on: [SLAG, DECK], landRows: 'centre' },
              gantry_crane: { on: [SLAG, DECK], landRows: 'centre' },
              control_cabin: { on: [SLAG, DECK], landRows: 'centre' },
              overhead_gantry: { on: [SLAG, DECK], landRows: 'centre' },
            },
          },
        },
        {
          id: 'seam_to_boss',
          rows: 4,
          loop: false,
          worldOriginY: 0,
          smoothR: 0,
          sample: foundrySurfaceKind,
          southSeam: foundrySurfaceKind,
          northSeam: foundrySurfaceKind,
          checkPoints: foundryCheckPoints(4),
          lockPixel: () => true,
          landmarks: null,
        },
        {
          id: 'boss_arena',
          rows: 36, // 576 px loopable Boss Arena (cool slate staging deck, zero landmark clutter)
          loop: true,
          worldOriginY: 0,
          smoothR: 0,
          sample: foundrySurfaceKind,
          checkPoints: foundryCheckPoints(36),
          lockPixel: () => true,
          landmarks: null,
        },
      ],
      segments: [
        /* seg 0: Foundry Yard Entry (Act 1) */
        { filler: 'act1_yard', fillerMode: 'world' },
        /* seg 1: Elastic Transit I (Act 1 — continuous world-anchored with seg 0) */
        { filler: 'act1_yard', fillerMode: 'world' },
        /* seg 2: Triple-Track Rail Convoy (Act 2 — Smelter Furnace Core) */
        { seam: 'seam_to_smelter', filler: 'act2_smelter', fillerMode: 'segment' },
        /* seg 3: Elastic Transit II (Act 2 — bolted expansion joint into Smelter Core) */
        { seam: 'seam_smelter_joint', filler: 'act2_smelter', fillerMode: 'segment' },
        /* seg 4: Slag-Forge Depot & Siege Locomotive Mini-Boss (Act 2) */
        { seam: 'seam_smelter_joint', filler: 'act2_smelter', fillerMode: 'segment' },
        /* seg 5: Elastic Transit III (Act 3 — Rail-Fortress Staging Deck) */
        { seam: 'seam_to_fortress', filler: 'act3_fortress', fillerMode: 'segment' },
        /* seg 6: Rail-Fortress Approach (Act 3) */
        { seam: 'seam_fortress_joint', filler: 'act3_fortress', fillerMode: 'segment' },
        /* seg 7: Boss — Rail-Fortress War-Engine over unobstructed cool-slate staging arena */
        { seam: 'seam_to_boss', filler: 'boss_arena', fillerMode: 'segment', suppressBridges: true },
      ],
    },
  };
}
