// Core Sector 3 ("Foundry Rail Corridor", sec_3_foundry_rail) stage tile config (plan §5.3, wave8 q3 overhaul).
// Hard-surface foundry terrain rasterised from `Sector3FoundryField`:
//   - Dual animated molten slag troughs strictly at x <= 34 and x >= 236 (100% pixel-exact agreement),
//     driven by 4 seamlessly interchangeable 48x48 PixelLab molten lava flow variants (`slag_variants.png`)
//     with chunky dark basalt crust islands, curved magma currents, and bright amber-gold flow cores.
//   - Three continuous vertical steel rail tracks at x = 68, 135, 202 with clean rail heads & turnouts.
//   - Asymmetric, non-mirrored foundry acts with calm macro value masses, dark-iron ember-slit grates
//     (glow as <= 15% accent, zero bright orange fields in the player lane), and an E-W cross feature
//     every ~1.2-1.5 screens (overhead steel gantry with long cast shadow, transverse copper pipe bridge,
//     transverse slag channel crossing under a dark-iron grated bridge).
//   - Asymmetric Boss Arena tuned with calmer cool-slate gunmetal + dark basalt anchor so the pale-cream-deck
//     Core S3 Rail-Fortress War-Engine pops sharply.
// Build: `node tools/tilegen/stage/build.mjs core_s3 [--preview <dir>] [--check]`.
import {
  S3_RAIL_HALF_WIDTH,
  S3_RAIL_TRACK_CENTERS,
  S3_SLAG_LEFT_MAX_X,
  S3_SLAG_RIGHT_MIN_X,
} from '../../../../src/render/terrain/sector3Foundry.ts';
import { join } from 'node:path';
import { ORIGIN_X, SEA_ZONE } from '../../../../src/render/terrain/stageTiles/geometry.ts';
import { readPng } from '../../../gfx/png.mjs';
import { hash } from '../lattice.mjs';
import { loadNb3BiomeTexture, pickNb3Index } from '../nb3_biome_tiles.mjs';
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

/** Clean calm riveted cool-slate gunmetal base deck tile (low micro-noise, crisp NW bevel, dark SE seam). */
function gunmetalTile(M, K, variant) {
  const body = variant === 1 ? M[3] : variant === 2 ? M[4] : M[3];
  const t = new Uint8Array(256).fill(body);
  for (let i = 0; i < T; i++) {
    t[i] = body === M[4] ? M[5] : M[4];
    t[i * T] = body === M[4] ? M[5] : M[4];
    t[15 * T + i] = M[2];
    t[i * T + 15] = M[2];
  }
  t[0] = M[5];
  t[15 * T + 15] = M[1];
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
    for (let y = 0; y < T; y++) {
      for (let x = 0; x < T; x++) {
        const p = y * T + x;
        if (x < 3) t[p] = CODE.SHELF;
        else if (x === 3) t[p] = CODE.LAP;
        else if (x === 4) t[p] = TR[10];
        else if (x === 5) t[p] = TR[9];
        else if (x === 6) t[p] = M[7];
        else if (x >= 7 && x <= 10) t[p] = M[4];
        else if (x === 11) t[p] = M[1];
        else if (x === 12) t[p] = M[0];
        else t[p] = deck[p];
      }
    }
    return t;
  }
  if (mask === 5) {
    for (let y = 0; y < T; y++) {
      for (let x = 0; x < T; x++) {
        const p = y * T + x;
        if (x >= 13) t[p] = CODE.DEEP_SH;
        else if (x === 12) t[p] = TR[10];
        else if (x === 11) t[p] = TR[8];
        else if (x === 10) t[p] = K;
        else if (x >= 6 && x <= 9) t[p] = M[3];
        else if (x === 5) t[p] = M[6];
        else t[p] = deck[p];
      }
    }
    return t;
  }
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const bit = (y < 8 ? (x < 8 ? 1 : 2) : (x < 8 ? 4 : 8));
      t[y * T + x] = (mask & bit) ? deck[y * T + x] : CODE.DEEP;
    }
  }
  return t;
}

// ── Analytic Sector 3 sampler (100% faithful to Sector3FoundryField!) ──────────────────────────────────────────────

function foundrySurfaceKind(x) {
  if (x <= S3_SLAG_LEFT_MAX_X || x >= S3_SLAG_RIGHT_MIN_X) return K_SLAG;
  return K_DECK;
}

function foundryCheckPoints(rows) {
  const pts = [];
  for (let y = 8; y < rows * T; y += 16) {
    for (const x of [6, 19, 33, 237, 251, 264]) pts.push({ x, y, kind: K_SLAG, water: true });
    for (const x of [36, 44, 59, 68, 100, 135, 170, 202, 226, 234]) pts.push({ x, y, kind: K_DECK, water: false });
  }
  return pts;
}

const RAIL_AND_LANE_EXCLUSIONS = (rows) => {
  const list = [];
  for (let y = 16; y < rows * T; y += 32) {
    for (const rx of S3_RAIL_TRACK_CENTERS) list.push({ id: 'rail_track', x: rx, y });
    list.push({ id: 'center_lane_l', x: 101, y });
    list.push({ id: 'center_lane_r', x: 169, y });
  }
  return list;
};

// ── Main Config Export ───────────────────────────────────────────────────────────────────────────────────────────

export function define({ P, root }) {
  const { K } = P;
  const S = P.ramps.sea;
  const M = P.ramps.metal; // 0..2 basalt/shadow, 3..7 gunmetal deck/steel, 8..11 ballast/sleeper, 12..13 coolant
  const TR = P.ramps.trim; // 0..4 copper pipes, 5..7 hazard ochre, 8..12 baked slag rim & ember slits, 13 soot

  // Load committed, cleaned, palette-locked PixelLab organic textures (100% deterministic offline!)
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

  // 4 distinct 48x48 seamless molten lava flow variants packed side-by-side in 192x48 `slag_variants.png`
  const slagSheet = loadIndexedTex('assets/tiles/core_s3/slag_variants.png', S.slice(1, 7)); // D0..D5
  const basaltTex = loadIndexedTex('assets/tiles/core_s3/basalt_tex.png', [K, M[0], M[1], M[2]]);

  // Committed 48x48 seamless NB3 Foundry Rail textures mapped strictly onto core_s3 palette ramps
  const nb3Deck = loadNb3BiomeTexture(root, 'assets/tiles/sources/nb3_core_s3_deck.png', P, M.slice(1, 6));
  const nb3DeckRaised = loadNb3BiomeTexture(root, 'assets/tiles/sources/nb3_core_s3_deck.png', P, [M[3], M[4], M[5], M[6], M[6]], {
    mode: 'rank',
    preserveOrder: true,
  });
  const nb3DeckBossRaised = loadNb3BiomeTexture(root, 'assets/tiles/sources/nb3_core_s3_deck.png', P, [M[2], M[3], M[4], M[4], M[5]], {
    mode: 'rank',
    preserveOrder: true,
  });
  const nb3Ballast = loadNb3BiomeTexture(root, 'assets/tiles/sources/nb3_core_s3_ballast.png', P, [M[0], M[8], M[9], M[10], M[11]]);

  const SLAG_ROLE_BY_CODE = new Map(S.slice(1, 7).map((c, idx) => [c, `D${idx}`]));
  const SHADE_ROLE = { SH: 'SH', D0: 'SH', D1: 'SH', D2: 'D0', D3: 'D1', D4: 'D2', D5: 'D3', H0: 'D2', H1: 'D3', H2: 'D3' };
  const DARKER_ROLE = { SH: 'SH', D0: 'SH', D1: 'D0', D2: 'D1', D3: 'D2', D4: 'D3', D5: 'D4' };
  const SHELF_ROLE = { D0: 'D1', D1: 'D2', D2: 'H0', D3: 'H1', D4: 'H2', D5: 'H2' };
  const modPat = (a) => ((a % PAT) + PAT) % PAT;

  const slagSample = (v, x, y) => {
    const vx = (v & 3) * PAT + modPat(x);
    return SLAG_ROLE_BY_CODE.get(slagSheet.grid[modPat(y) * slagSheet.w + vx]) ?? 'D0';
  };

  // Multi-variant animated molten slag: dark basalt crust islands (D0/D1) stay rock-steady (zero shimmer!),
  // while blazing orange/amber magma flow cores (D4/D5) slowly pulse & drift [0, 1, 1, 0] along the river current!
  const slagDeep = (x, y, f, v) => {
    const raw = slagSample(v, x, y);
    const drift = [0, 1, 1, 0][f];
    const from = slagSample(v, x, y - drift);
    const isHot = (r) => r === 'D4' || r === 'D5';
    let role = raw;
    if (isHot(from) && (raw === 'D3' || raw === 'D4')) role = from;
    else if (raw === 'D5' && f === 2 && ((x + y) & 1) === 0) role = 'D4';
    else if (raw === 'D4' && f === 1 && ((x * 3 + y * 5 + v) & 7) === 0) role = 'D5';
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

  const isSlagEdge = () => false;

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
      glintCell: 56,
      glintChance: 22,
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
      [DECK]: nb3Deck.baseEntries('deck'),
    }),
    transitions: [
      { lo: SLAG, up: DECK, name: 'slag_deck', make: (m) => wangSlagDeck(M, TR, K, m) },
    ],
    pickBase(m, ids, i, j) {
      if (m === SLAG) return ids[0];
      return ids[pickNb3Index(i, j)];
    },

    landPass(r, W, H, { chunk, sea, wyOfR, padRows }) {
      let painted = 0;
      const chunkH = chunk.rows * T;
      const mod = (a, n) => ((a % n) + n) % n;

      // Safe writers that NEVER cross the water/solid boundary (100% agreement!)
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

      // Helper: raised sunlit steel platform with chamfered corners, subtle architectural bay seams & hard 45° SE shadow
      const paintRaisedBlock = (x0, x1, r0, r1, fillCode, hiCode, shCode, castLen = 7, chamfer = 5) => {
        const inside = (lx, R) => {
          if (lx < x0 || lx > x1 || R < r0 || R > r1) return false;
          if (chamfer <= 0) return true;
          const dW = lx - x0, dE = x1 - lx, dS = R - r0, dN = r1 - R;
          return dW + dS >= chamfer && dE + dS >= chamfer && dW + dN >= chamfer && dE + dN >= chamfer;
        };
        if (castLen > 0) {
          for (let R = r0 - castLen; R <= r1 - 1; R++) {
            for (let lx = x0 + 1; lx <= x1 + castLen; lx++) {
              if (inside(lx, R)) continue;
              for (let k = 1; k <= castLen; k++) {
                if (inside(lx - k, R + k)) {
                  putSolid(lx, R, k <= 3 ? K : M[0]);
                  break;
                }
              }
            }
          }
        }
        const midR = Math.round((r0 + r1) * 0.5);
        for (let R = r0; R <= r1; R++) {
          const wy = chunk.loop ? mod(wyOfR(R), chunkH) : wyOfR(R);
          for (let lx = x0; lx <= x1; lx++) {
            if (!inside(lx, R)) continue;
            const outN = !inside(lx, R + 1);
            const outS = !inside(lx, R - 1);
            const outW = !inside(lx - 1, R);
            const outE = !inside(lx + 1, R);
            const outS2 = !inside(lx, R - 2);
            const outE2 = !inside(lx + 2, R);
            if (outS || outE) putSolid(lx, R, K);
            else if (outS2 || outE2) putSolid(lx, R, shCode);
            else if (outN || outW) putSolid(lx, R, hiCode);
            else if (!inside(lx, R + 2) || !inside(lx - 2, R)) putSolid(lx, R, M[6]);
            else if (r1 - r0 >= 90 && R === midR) putSolid(lx, R, M[4]); // subtle horizontal deck expansion seam
            else if (r1 - r0 >= 90 && R === midR - 1) putSolid(lx, R, M[6]);
            else if (fillCode === M[6]) putSolid(lx, R, nb3DeckRaised.sampleAt(lx - ORIGIN_X, wy));
            else if (fillCode === M[4] && x1 - x0 >= 40) putSolid(lx, R, nb3DeckBossRaised.sampleAt(lx - ORIGIN_X, wy));
            else putSolid(lx, R, fillCode);
          }
        }
      };

      // Helper: recessed dark basalt chasm OR dark-iron grate with THIN ember slits (<= 15% deep crimson/ember area!)
      // Never puts bright orange fields under the player lane!
      const paintBasaltPit = (x0, x1, r0, r1, withEmberSlits = false, chamfer = 3) => {
        const inside = (lx, R) => {
          if (lx < x0 || lx > x1 || R < r0 || R > r1) return false;
          if (chamfer <= 0) return true;
          const dW = lx - x0, dE = x1 - lx, dS = R - r0, dN = r1 - R;
          return dW + dS >= chamfer && dE + dS >= chamfer && dW + dN >= chamfer && dE + dN >= chamfer;
        };
        for (let R = r0; R <= r1; R++) {
          for (let lx = x0; lx <= x1; lx++) {
            if (!inside(lx, R)) continue;
            const dN = r1 - R, dS = R - r0, dW = lx - x0, dE = x1 - lx;
            const edgeNW = !inside(lx, R + 1) || !inside(lx - 1, R);
            const edgeSE = !inside(lx, R - 1) || !inside(lx + 1, R);
            if (edgeNW) { putSolid(lx, R, M[1]); continue; }
            if (edgeSE) { putSolid(lx, R, M[6]); continue; }
            if (!inside(lx, R - 2) || !inside(lx + 2, R)) { putSolid(lx, R, M[5]); continue; }
            // Deep recessed NW inner cliff shadow (reversed bevel for concavity!)
            if (dN <= 4 || dW <= 4) {
              putSolid(lx, R, (dN <= 2 || dW <= 2) ? K : M[0]);
              continue;
            }
            if (!withEmberSlits) {
              // Dark volcanic basalt abyss floor with bold dark steel cross-girders every 36 px
              const isBeam = ((R - r0) % 36) < 4;
              if (isBeam) putSolid(lx, R, ((R - r0) % 36) === 3 ? M[2] : K);
              else {
                const bx = mod(lx, basaltTex.w);
                const by = mod(R, basaltTex.h);
                putSolid(lx, R, basaltTex.grid[by * basaltTex.w + bx]);
              }
              continue;
            }
            // Heavy dark-iron grate: wide 10-px iron slats + 6-px cross ribs covering ~84% of pit area,
            // with crisp 2-px narrow ember slits glowing deep muted crimson (TR[8]/TR[9]) + sparse tiny warm glint (TR[10]).
            const py = (R - r0) % 12;
            const px = (lx - x0) % 20;
            const isSlitY = py === 0 || py === 1;
            const isRibX = px < 5;
            if (!isSlitY || isRibX) {
              // Dark cast-iron grate plate (calm M[1]/M[0], subtle bevel M[2] on upper lip of each slat)
              if (py === 11 && !isRibX) putSolid(lx, R, M[2]);
              else if (py === 2 && !isRibX) putSolid(lx, R, K);
              else if (px === 0) putSolid(lx, R, M[2]);
              else if (px === 4) putSolid(lx, R, K);
              else putSolid(lx, R, isRibX ? M[1] : M[0]);
            } else {
              // Thin 2-px ember slit (muted dark-crimson core, subtle warm accent near center — NEVER bright orange field!)
              const cx = (x0 + x1) * 0.5;
              const cy = (r0 + r1) * 0.5;
              const dist = Math.hypot((lx - cx) / Math.max(8, (x1 - x0) * 0.55), (R - cy) / Math.max(8, (r1 - r0) * 0.55));
              if (py === 1 && dist < 0.38) putSolid(lx, R, TR[10]);
              else if (dist < 0.72) putSolid(lx, R, TR[9]);
              else putSolid(lx, R, TR[8]);
            }
          }
        }
      };

      // Helper: vertical copper pipe run with bolted flanges & 3 px SE cast shadow
      const paintCopperPipeV = (cx, r0, r1, radius = 2) => {
        for (let R = r0; R <= r1; R++) {
          const isFlange = ((R - r0) % 24) < 3;
          const rad = isFlange ? radius + 1 : radius;
          for (let dx = rad + 1; dx <= rad + 3; dx++) putSolid(cx + dx, R - 2, dx === rad + 1 ? K : M[0]);
          for (let dx = -rad; dx <= rad; dx++) {
            let c = TR[2];
            if (dx === -rad) c = isFlange ? TR[4] : TR[3];
            else if (dx === -rad + 1) c = TR[4];
            else if (dx === rad) c = K;
            else if (dx === rad - 1) c = TR[0];
            else if (dx > 0) c = TR[1];
            if (isFlange && ((R - r0) % 24) === 0) c = TR[0];
            putSolid(cx + dx, R, c);
          }
        }
      };

      // Helper: horizontal copper pipe run with bolted flanges & long south cast shadow
      const paintCopperPipeH = (x0, x1, cR, radius = 3, shadowLen = 6) => {
        for (let lx = x0; lx <= x1; lx++) {
          const isFlange = ((lx - x0) % 22) < 3;
          const rad = isFlange ? radius + 1 : radius;
          for (let s = 1; s <= shadowLen; s++) putSolid(lx + 2, cR - rad - s, s <= 2 ? K : M[0]);
          for (let dR = -rad; dR <= rad; dR++) {
            let c = TR[2];
            if (dR === rad) c = isFlange ? TR[4] : TR[3];
            else if (dR === rad - 1) c = TR[4];
            else if (dR === -rad) c = K;
            else if (dR === -rad + 1) c = TR[0];
            else if (dR < 0) c = TR[1];
            if (isFlange && ((lx - x0) % 22) === 0) c = TR[0];
            putSolid(lx, cR + dR, c);
          }
        }
      };

      // E-W Cross Feature 1: Heavy Overhead Steel Gantry Bridge (drawn OVER the 3 rails!) with trolley winch & 13-px shadow
      const paintOverheadGantry = (r0, r1, trolleyX = 96, shadowLen = 13) => {
        // Long dramatic hard cast shadow falling across deck, rails AND slag troughs!
        for (let R = r0 - shadowLen; R < r0; R++) {
          for (let lx = 35; lx <= 235; lx++) putSolid(lx, R, R >= r0 - 5 ? K : M[0]);
          for (let lx = 24; lx <= 34; lx++) putSlag(lx, R, CODE.DEEP_SH);
          for (let lx = 236; lx <= 248; lx++) putSlag(lx, R, CODE.DEEP_SH);
        }
        const rMid = Math.round((r0 + r1) * 0.5);
        for (let R = r0; R <= r1; R++) {
          for (let lx = 35; lx <= 235; lx++) {
            if (R === r1) putSolid(lx, R, M[7]); // bright NW sunlit upper girder flange
            else if (R === r1 - 1 || R === r1 - 2) putSolid(lx, R, M[6]);
            else if (R === r0) putSolid(lx, R, K); // deep south shadow flange
            else if (R === r0 + 1) putSolid(lx, R, M[1]);
            else if (R === r0 + 2 || R === r0 + 3) {
              // Restrained weathered hazard curb along gantry lip (only on outer thirds, calm steel center)
              if (lx < 92 || lx > 178) putSolid(lx, R, ((lx + R) & 15) < 7 ? TR[6] : M[1]);
              else putSolid(lx, R, M[2]);
            } else if (R === rMid || R === rMid + 1) {
              putSolid(lx, R, R === rMid + 1 ? M[5] : M[2]); // continuous crane rail
            } else {
              // Broad calm 32-px steel deck plates (low micro-noise!)
              const bay = (lx - 35) % 32;
              if (bay === 0) putSolid(lx, R, M[5]);
              else if (bay === 31) putSolid(lx, R, M[2]);
              else putSolid(lx, R, M[4]);
            }
          }
        }
        // Bolted structural anchor shoes where the overhead gantry locks into the west & east foundry walls
        paintRaisedBlock(37, 45, r0 - 2, r1 + 2, M[5], M[7], M[1], 3, 1);
        paintRaisedBlock(225, 233, r0 - 2, r1 + 2, M[5], M[7], M[1], 3, 1);
        // Asymmetric crane hoist trolley house mounted off-center on the gantry
        if (trolleyX > 0) {
          paintRaisedBlock(trolleyX, trolleyX + 30, r0 + 2, r1 - 2, M[5], M[7], M[1], 4, 2);
          for (let R = r0 + 5; R <= r1 - 5; R++) {
            for (let lx = trolleyX + 6; lx <= trolleyX + 20; lx++) {
              putSolid(lx, R, R === r1 - 5 ? TR[4] : R === r0 + 5 ? TR[0] : TR[2]);
            }
          }
          // Steel trolley wheel bumper brackets on east side of cab
          putSolid(trolleyX + 24, r1 - 5, M[7]);
          putSolid(trolleyX + 24, r0 + 5, M[7]);
          putSolid(trolleyX + 25, r1 - 5, M[1]);
          putSolid(trolleyX + 25, r0 + 5, M[1]);
        }
      };

      // E-W Cross Feature 2: Transverse Heavy Pipe Bridge (drawn OVER the 3 rails!) + valve manifold + long shadow
      const paintPipeBridge = (cR, valveX = 160) => {
        for (let R = cR - 20; R <= cR + 10; R++) {
          for (let lx = 35; lx <= 235; lx++) {
            if (R < cR - 9) putSolid(lx, R, R >= cR - 14 ? K : M[0]);
            else if (R === cR + 10) putSolid(lx, R, M[6]);
            else if (R === cR - 9) putSolid(lx, R, K);
            else if (R === cR - 8) putSolid(lx, R, M[1]);
            else if (((lx - 35) % 40) < 6) putSolid(lx, R, ((lx - 35) % 40) === 0 ? M[5] : M[2]);
            else putSolid(lx, R, M[3]);
          }
          if (R < cR - 9) {
            for (let lx = 26; lx <= 34; lx++) putSlag(lx, R, CODE.DEEP_SH);
            for (let lx = 236; lx <= 246; lx++) putSlag(lx, R, CODE.DEEP_SH);
          }
        }
        paintCopperPipeH(35, 235, cR + 5, 3, 4);
        paintCopperPipeH(35, 235, cR - 4, 3, 7);
        if (valveX > 0) {
          paintRaisedBlock(valveX, valveX + 28, cR - 9, cR + 10, M[4], M[7], M[1], 4, 2);
          for (let R = cR - 4; R <= cR + 4; R++) {
            for (let lx = valveX + 7; lx <= valveX + 21; lx++) {
              const d = Math.hypot(lx - (valveX + 14), R - cR);
              if (d <= 5.5 && d >= 3.2) putSolid(lx, R, (lx - (valveX + 14)) < (R - cR) ? TR[4] : TR[0]);
              else if (d < 2.0) putSolid(lx, R, M[7]);
            }
          }
        }
      };

      // E-W Cross Feature 3: Transverse Slag Channel Crossing UNDER a Dark-Iron Grated Bridge!
      // Glowing slag is strongest near the outer trough entrances (x 35..58, 212..235), while under the center
      // player lane (x 76..194) heavy dark-iron grated bridge decking covers >= 85% so orange flame reads effortlessly!
      const paintTransverseSlagChannel = (r0, r1) => {
        const cR = Math.round((r0 + r1) * 0.5);
        const halfH = Math.max(8, Math.round((r1 - r0) * 0.5));
        for (let R = r0 - 3; R <= r1 + 3; R++) {
          const dN = r1 - R;
          const dS = R - r0;
          for (let lx = 35; lx <= 235; lx++) {
            // Raised parapet curbs north & south of the transverse channel
            if (R > r1) {
              putSolid(lx, R, R === r1 + 3 ? M[6] : R === r1 + 2 ? M[5] : M[1]);
              continue;
            }
            if (R < r0) {
              putSolid(lx, R, R === r0 - 1 ? M[7] : R === r0 - 2 ? M[5] : M[0]);
              continue;
            }
            // Deep recessed north inner wall shadow
            if (dN <= 3) {
              putSolid(lx, R, dN <= 1 ? K : M[0]);
              continue;
            }
            if (dS <= 1) {
              putSolid(lx, R, M[2]);
              continue;
            }
            // Near outer retaining walls (x 35..58 and 212..235): open glowing slag spillway entering from side troughs!
            const nearEdge = lx <= 57 || lx >= 213;
            if (nearEdge) {
              const distC = Math.abs(R - cR) / (halfH - 3);
              const wave = Math.sin(lx * 0.25 + R * 0.35) * 0.14;
              const h = 1 - distC + wave;
              // Narrow iron grate bar across spillway mouth
              if ((lx % 10) < 3) putSolid(lx, R, (lx % 10) === 0 ? M[3] : M[1]);
              else if (h > 0.78) putSolid(lx, R, TR[12]);
              else if (h > 0.54) putSolid(lx, R, TR[11]);
              else if (h > 0.30) putSolid(lx, R, TR[10]);
              else putSolid(lx, R, TR[9]);
              continue;
            }
            // Center & rail spans: heavy dark-iron grated bridge spanning over the recessed slag channel!
            const isGirder = dN <= 5 || dS <= 3 || Math.abs(R - cR) <= 1;
            const isSlatX = ((lx - 58) % 9) < 6;
            const isSlitY = (R % 6) === 0;
            if (isGirder) {
              putSolid(lx, R, R === cR + 1 || dN === 4 ? M[4] : dS === 2 ? K : M[2]);
            } else if (isSlatX || !isSlitY) {
              putSolid(lx, R, ((lx - 58) % 9) === 0 ? M[2] : M[0]);
            } else {
              // Thin 1-px deep crimson ember glint peeking through the dark iron grate!
              putSolid(lx, R, Math.abs(R - cR) < 4 ? TR[9] : TR[8]);
            }
          }
        }
        // Brighten slag trough junction mouths right outside the channel (strictly in slag codes!)
        for (let R = r0 + 3; R <= r1 - 3; R++) {
          for (let lx = 26; lx <= 34; lx++) putSlag(lx, R, lx >= 32 ? CODE.LAP : CODE.SHELF);
          for (let lx = 236; lx <= 244; lx++) putSlag(lx, R, lx <= 238 ? CODE.LAP : CODE.SHELF);
        }
      };

      // Helper: cool industrial quench coolant sump (deep teal-slate M[12]/M[13], NEVER bright orange in center!)
      const paintCoolantVat = (cx, cR, outerR) => {
        for (let dR = -outerR - 6; dR <= outerR; dR++) {
          for (let dx = -outerR; dx <= outerR + 6; dx++) {
            const dSh = Math.hypot(dx - 5, dR + 5);
            if (dSh <= outerR && Math.hypot(dx, dR) > outerR) putSolid(cx + dx, cR + dR, dSh <= outerR - 2 ? K : M[0]);
          }
        }
        for (let dR = -outerR; dR <= outerR; dR++) {
          for (let dx = -outerR; dx <= outerR; dx++) {
            const d = Math.hypot(dx, dR);
            if (d > outerR) continue;
            const lit = (-dx + dR) / (outerR * 1.414);
            if (d >= outerR - 1.3) putSolid(cx + dx, cR + dR, lit > 0 ? M[7] : K);
            else if (d >= outerR - 4.2) putSolid(cx + dx, cR + dR, lit > 0.2 ? M[6] : lit > -0.25 ? M[4] : M[2]);
            else if (d >= outerR - 5.6) putSolid(cx + dx, cR + dR, lit > 0 ? K : M[5]);
            else {
              const rNorm = d / (outerR - 5.6);
              const ring = Math.sin(d * 0.85) > 0.35;
              putSolid(cx + dx, cR + dR, (rNorm < 0.42 || ring) && lit > -0.2 ? M[13] : M[12]);
            }
          }
        }
      };

      // Helper: sunken circular rail turntable pit
      const paintTurntable = (cx, cR, outerR, subtle = false) => {
        for (let dR = -outerR - 2; dR <= outerR + 2; dR++) {
          for (let dx = -outerR - 2; dx <= outerR + 2; dx++) {
            const d = Math.hypot(dx, dR);
            if (d > outerR + 2) continue;
            const lx = cx + dx, R = cR + dR;
            const lit = (-dx + dR) / (outerR * 1.414);
            if (d > outerR) putSolid(lx, R, lit > 0 ? M[7] : M[1]);
            else if (d > outerR - 4) {
              const chev = (Math.floor((Math.atan2(dR, dx) + Math.PI) * 10) & 1) === 0;
              putSolid(lx, R, subtle ? (lit > 0 ? M[4] : M[2]) : (chev ? TR[6] : M[1]));
            } else if (d > outerR - 7) putSolid(lx, R, lit > 0 ? K : M[4]);
            else if (d > 14) {
              const onSpoke = Math.abs(dR) <= 5 || Math.abs(dx - dR) <= 4 || Math.abs(dx + dR) <= 4;
              const onGearTrack = Math.abs(d - (outerR - 14)) < 2.0;
              if (onSpoke) {
                const edge = Math.abs(dR) === 5 || Math.abs(dx - dR) === 4 || Math.abs(dx + dR) === 4;
                putSolid(lx, R, edge ? (lit > 0 ? M[5] : K) : M[3]);
              } else if (onGearTrack) putSolid(lx, R, M[4]);
              else putSolid(lx, R, d > outerR - 13 && lit > 0.1 ? K : M[0]);
            } else {
              if (d > 12) putSolid(lx, R, lit > 0 ? M[6] : K);
              else if (d > 6) putSolid(lx, R, lit > 0 ? M[4] : M[2]);
              else putSolid(lx, R, subtle ? M[3] : TR[1]);
            }
          }
        }
      };

      // Helper: diagonal rail crossover / turnout points linking trackA to trackB across [r0..r1]
      const paintRailTurnout = (xFrom, xTo, r0, r1) => {
        const span = r1 - r0;
        for (let R = r0; R <= r1; R++) {
          const wy = chunk.loop ? mod(wyOfR(R), chunkH) : wyOfR(R);
          const t = (R - r0) / span;
          const cx = Math.round(xFrom + (xTo - xFrom) * t);
          for (let dx = -7; dx <= 7; dx++) {
            putSolid(cx + dx, R, Math.abs(dx) === 7 ? M[1] : nb3Ballast.sampleAt(cx + dx - ORIGIN_X, wy));
          }
          if ((R % 7) < 2) {
            for (let dx = -6; dx <= 6; dx++) putSolid(cx + dx, R, (R % 7) === 1 ? M[10] : M[8]);
          }
          for (const side of [-4, 4]) {
            putSolid(cx + side - 1, R, M[6]);
            putSolid(cx + side, R, M[5]);
            putSolid(cx + side + 1, R, M[1]);
          }
        }
        const boxX = xFrom < xTo ? xFrom + 11 : xFrom - 17;
        paintRaisedBlock(boxX, boxX + 6, r0 + 2, r0 + 10, M[4], M[7], M[1], 3, 0);
        putSolid(boxX + 3, r0 + 6, TR[6]);
        putSolid(boxX + 3, r0 + 7, TR[3]);
      };

      // Helper: paint the 3 continuous vertical steel rails over 48x48 NB3 volcanic crushed-slag ballast!
      const paintThreeRails = () => {
        for (let R = 0; R < H; R++) {
          const wy = chunk.loop ? mod(wyOfR(R), chunkH) : wyOfR(R);
          const sleeperPhase = mod(wy, 10);
          const isSleeper = sleeperPhase < 2;
          const isGlint = mod(wy, 64) < 2;
          for (const center of S3_RAIL_TRACK_CENTERS) {
            putSolid(center - S3_RAIL_HALF_WIDTH - 1, R, M[4]);
            putSolid(center + S3_RAIL_HALF_WIDTH + 1, R, M[1]);
            for (let dx = -S3_RAIL_HALF_WIDTH; dx <= S3_RAIL_HALF_WIDTH; dx++) {
              const lx = center + dx;
              const ad = Math.abs(dx);
              if (ad === S3_RAIL_HALF_WIDTH) putSolid(lx, R, dx < 0 ? M[3] : M[1]);
              else if (ad === 4) putSolid(lx, R, isGlint ? M[7] : M[6]);
              else if (dx === -3 || dx === 5) putSolid(lx, R, M[2]);
              else if (isSleeper && ad <= 6) putSolid(lx, R, M[8]);
              else putSolid(lx, R, nb3Ballast.sampleAt(lx - ORIGIN_X, wy));
            }
          }
        }
      };

      // Helper: ASYMMETRIC retaining walls & side slag trough lighting!
      // Wave 11: Break left/right lava-trench mirror symmetry across the whole stage while keeping 100% water/solid
      // agreement (`x <= 34` and `x >= 236` stay sea/slag codes!). On alternating ~260-px windows, ONE side's
      // trench is heavily crusted & deeply shadowed beneath an overhanging dark smelting-deck hood (`DEEP_SH`/`DARK`
      // + cantilevered blast apron on the deck shoulder), while the OPPOSITE trench runs wide-open molten lava
      // with glowing slag pour bays inset into the wall!
      const paintSlagTroughLighting = () => {
        const cycleH = Math.max(384, chunkH);
        const isSeam = chunk.id.startsWith('seam_');
        const wStart = Math.round(0.06 * cycleH);
        const wEnd = Math.round(0.44 * cycleH);
        const eStart = Math.round(0.52 * cycleH);
        const eEnd = Math.round(0.92 * cycleH);
        const SOUTH_TAPER = 12; // 12 px south overhang shadow taper (top-left key light)
        const NORTH_TAPER = 8;  // 8 px north cooled-crust taper
        const CAP_H = 5;        // 5 px beveled steel cross-bulkhead cap at both ends of each hood span

        for (let R = 0; R < H; R++) {
          const wy = wyOfR(R);
          const wyCycle = mod(wy, cycleH);
          const frac = wyCycle / cycleH;
          // Anti-phase hood/crust windows: west is crusted/hooded for [wStart..wEnd], east for [eStart..eEnd]
          const westHood = !isSeam && wyCycle >= wStart && wyCycle <= wEnd;
          const eastHood = !isSeam && wyCycle >= eStart && wyCycle <= eEnd;
          const westBay = !isSeam && frac >= 0.56 && frac <= 0.84;
          const eastBay = !isSeam && frac >= 0.12 && frac <= 0.40;

          // Distances outside hood ends for smooth 8-12 px shadow/crust tapers (no 1-row cliff cut!)
          const wBelow = !isSeam && wyCycle < wStart ? wStart - wyCycle : 0;
          const wAbove = !isSeam && wyCycle > wEnd ? wyCycle - wEnd : 0;
          const eBelow = !isSeam && wyCycle < eStart ? eStart - wyCycle : 0;
          const eAbove = !isSeam && wyCycle > eEnd ? wyCycle - eEnd : 0;

          // WEST slag trough [0..34] (strictly sea/slag codes!)
          if (westHood) {
            // Heavily cooled dark-basalt slag crust + deep overhang shadow across almost the entire west trench!
            const dCap = Math.min(wyCycle - wStart, wEnd - wyCycle);
            const capPull = dCap < 4 ? (4 - dCap) * 1.2 : 0;
            const crustX = Math.max(14, Math.round(28 - capPull + 3 * Math.sin(wy * 0.032)));
            for (let lx = 0; lx <= 34; lx++) {
              if (lx <= 12) putSlag(lx, R, CODE.DEEP_SH);
              else if (lx <= crustX) putSlag(lx, R, ((lx + (wy >> 2)) % 9 === 0) ? CODE.DARK : CODE.DEEP_SH);
              else putSlag(lx, R, CODE.DARK);
            }
          } else {
            const westCool = 4 + Math.round(2.5 * Math.sin(wy * 0.025));
            for (let lx = 0; lx <= westCool; lx++) putSlag(lx, R, lx <= 3 ? CODE.DEEP_SH : CODE.DARK);
            for (let lx = 28; lx <= 33; lx++) {
              const cur = getPx(lx, R);
              if (cur === CODE.DEEP) putSlag(lx, R, CODE.SHELF);
            }
            putSlag(34, R, CODE.LAP);
            // Smooth 8-12 px tapered overhang shadow & cooling crust outside both west hood ends
            const tFrac = wBelow > 0 && wBelow <= SOUTH_TAPER
              ? 1 - wBelow / (SOUTH_TAPER + 1)
              : wAbove > 0 && wAbove <= NORTH_TAPER
                ? 1 - wAbove / (NORTH_TAPER + 1)
                : 0;
            if (tFrac > 0) {
              const reach = Math.round(westCool + (34 - westCool) * tFrac * tFrac + 2 * Math.sin(wy * 0.25));
              const deepReach = Math.round(reach * (wBelow > 0 ? 0.68 : 0.45));
              for (let lx = 0; lx <= Math.min(34, reach); lx++) {
                putSlag(lx, R, lx <= deepReach ? CODE.DEEP_SH : CODE.DARK);
              }
            }
          }

          // EAST slag trough [236..270] (strictly sea/slag codes!)
          const eastPhase = mod(wy + 37, 96);
          const onEastPier = eastPhase >= 16 && eastPhase <= 38;
          if (eastHood) {
            // Heavily shadowed cooled-slag trough under overhanging east smelting gallery!
            const dCap = Math.min(wyCycle - eStart, eEnd - wyCycle);
            const capPull = dCap < 4 ? (4 - dCap) * 1.2 : 0;
            const crustX = Math.min(256, Math.round(242 + capPull + 3 * Math.cos(wy * 0.029 + 0.8)));
            for (let lx = 236; lx <= 270; lx++) {
              if (lx <= crustX + 16) putSlag(lx, R, ((lx - (wy >> 2) + 256) % 11 === 0) ? CODE.DARK : CODE.DEEP_SH);
              else putSlag(lx, R, CODE.DARK);
            }
          } else {
            const eastShW = onEastPier ? 10 : 6;
            for (let lx = 236; lx <= 235 + eastShW; lx++) putSlag(lx, R, CODE.DEEP_SH);
            if (eastBay) {
              for (let lx = 246; lx <= 254; lx++) {
                const cur = getPx(lx, R);
                if (cur === CODE.DEEP) putSlag(lx, R, CODE.SHELF);
              }
            }
            const eastCool = 266 + Math.round(2 * Math.cos(wy * 0.019 + 1.1));
            for (let lx = eastCool; lx <= 270; lx++) putSlag(lx, R, CODE.DARK);
            // Smooth 8-12 px tapered overhang shadow & cooling crust outside both east hood ends
            const tFrac = eBelow > 0 && eBelow <= SOUTH_TAPER
              ? 1 - eBelow / (SOUTH_TAPER + 1)
              : eAbove > 0 && eAbove <= NORTH_TAPER
                ? 1 - eAbove / (NORTH_TAPER + 1)
                : 0;
            if (tFrac > 0) {
              const span = Math.round(eastShW + (35 - eastShW) * tFrac * tFrac + 2 * Math.cos(wy * 0.23));
              const deepSpan = Math.round(span * (eBelow > 0 ? 0.68 : 0.45));
              for (let lx = 236; lx <= Math.min(270, 235 + span); lx++) {
                putSlag(lx, R, lx <= 235 + deepSpan ? CODE.DEEP_SH : CODE.DARK);
              }
            }
          }

          // WEST retaining wall [35..49] — asymmetric heavy hooded deck with beveled steel cross-bulkhead end-caps
          const westPhase = mod(wy, 128);
          const onWestPier = westPhase >= 20 && westPhase <= 48;
          const onWestHaz = westPhase >= 72 && westPhase <= 104;
          if (westHood) {
            const dS = wyCycle - wStart;
            const dN = wEnd - wyCycle;
            if (dS < CAP_H || dN < CAP_H) {
              // Beveled steel cross-bulkhead capping south (dS) and north (dN) ends of west smelting hood
              const isNorth = dN < CAP_H;
              const d = isNorth ? dN : dS;
              for (let lx = 35; lx <= 50; lx++) {
                if (lx >= 47) {
                  putSolid(lx, R, d === 0 ? M[1] : lx <= 48 ? K : M[0]);
                } else if (isNorth) {
                  if (d === 0) putSolid(lx, R, lx === 46 ? M[2] : M[7]);
                  else if (d === 1) putSolid(lx, R, lx === 35 ? M[4] : lx === 46 ? K : M[6]);
                  else if (d === 4) putSolid(lx, R, M[1]);
                  else putSolid(lx, R, (lx % 4 === 0) ? M[5] : M[3]);
                } else {
                  if (d === 0) putSolid(lx, R, K);
                  else if (d === 1) putSolid(lx, R, lx === 35 ? M[1] : M[2]);
                  else if (d === 2) putSolid(lx, R, (lx % 4 === 0) ? M[1] : M[3]);
                  else if (d === 3) putSolid(lx, R, lx === 46 ? K : M[6]);
                  else putSolid(lx, R, M[4]);
                }
              }
            } else {
              // Wide cantilevered dark-steel smelting hood & copper conduit deck along west edge [35..49]
              putSolid(35, R, M[1]);
              putSolid(36, R, M[2]);
              putSolid(37, R, M[5]);
              for (let lx = 38; lx <= 45; lx++) {
                const rib = (wy % 24) < 3;
                putSolid(lx, R, rib ? M[6] : lx === 45 ? K : lx >= 43 ? M[2] : M[3]);
              }
              for (let lx = 46; lx <= 50; lx++) putSolid(lx, R, lx <= 48 ? K : M[0]);
            }
          } else if (westBay && (wy % 32) >= 6 && (wy % 32) <= 24) {
            // Open molten slag pour chute inset into west deck wall [35..44] (non-water ember codes!)
            putSolid(35, R, TR[12]);
            putSolid(36, R, TR[11]);
            putSolid(37, R, TR[10]);
            putSolid(38, R, TR[9]);
            putSolid(39, R, TR[8]);
            putSolid(40, R, K);
            putSolid(41, R, M[5]);
            putSolid(42, R, M[3]);
            putSolid(43, R, M[1]);
          } else {
            putSolid(35, R, onWestPier ? TR[11] : TR[10]);
            putSolid(36, R, onWestPier ? TR[10] : TR[9]);
            putSolid(37, R, onWestPier ? M[7] : M[6]);
            for (let lx = 38; lx <= 41; lx++) {
              if (onWestPier) putSolid(lx, R, westPhase === 48 ? M[7] : westPhase === 20 ? K : M[5]);
              else if (onWestHaz) putSolid(lx, R, ((lx + wy) & 7) < 4 ? TR[6] : M[0]);
              else putSolid(lx, R, lx === 38 ? M[5] : M[3]);
            }
            putSolid(42, R, M[1]);
            putSolid(43, R, M[0]);
            if (westPhase >= 14 && westPhase <= 44) {
              for (let lx = 44; lx <= 49; lx++) putSolid(lx, R, lx <= 46 ? K : M[0]);
            }
            // Gradual 10 px south cast-shadow taper off the west bulkhead cap onto retaining wall/shoulder
            if (wBelow > 0 && wBelow <= 10) {
              const shEnd = Math.round(50 - (wBelow - 1) * 1.1);
              for (let lx = 37; lx <= shEnd; lx++) {
                putSolid(lx, R, wBelow <= 3 ? K : wBelow <= 6 ? M[0] : M[1]);
              }
            }
          }

          // EAST retaining wall [221..235] — anti-phase hooded furnace apron with beveled cross-bulkhead end-caps
          const onEastHaz = eastPhase >= 56 && eastPhase <= 78;
          if (eastHood) {
            const dS = wyCycle - eStart;
            const dN = eEnd - wyCycle;
            if (dS < CAP_H || dN < CAP_H) {
              // Beveled steel cross-bulkhead capping south (dS) and north (dN) ends of east furnace hood
              const isNorth = dN < CAP_H;
              const d = isNorth ? dN : dS;
              for (let lx = 221; lx <= 235; lx++) {
                if (isNorth) {
                  if (d === 0) putSolid(lx, R, lx === 235 ? M[2] : M[7]);
                  else if (d === 1) putSolid(lx, R, lx === 235 ? K : M[6]);
                  else if (d === 4) putSolid(lx, R, M[1]);
                  else putSolid(lx, R, (lx % 4 === 0) ? M[5] : M[3]);
                } else {
                  if (d === 0) putSolid(lx, R, K);
                  else if (d === 1) putSolid(lx, R, lx === 235 ? K : M[1]);
                  else if (d === 2) putSolid(lx, R, (lx % 4 === 0) ? M[1] : M[2]);
                  else if (d === 3) putSolid(lx, R, lx === 235 ? K : M[5]);
                  else putSolid(lx, R, M[4]);
                }
              }
            } else {
              // Wide dark-steel furnace hood & ribbed retaining gallery along east edge [221..235]
              putSolid(221, R, M[6]);
              putSolid(222, R, M[5]);
              for (let lx = 223; lx <= 233; lx++) {
                const rib = ((wy + 11) % 24) < 3;
                putSolid(lx, R, rib ? M[5] : lx >= 232 ? K : lx <= 225 ? M[4] : M[2]);
              }
              putSolid(234, R, M[1]);
              putSolid(235, R, K);
            }
          } else if (eastBay && ((wy + 14) % 32) >= 6 && ((wy + 14) % 32) <= 24) {
            // Open glowing slag pour chute inset into east deck wall [226..235]
            putSolid(226, R, M[6]);
            putSolid(227, R, M[4]);
            putSolid(228, R, M[2]);
            putSolid(229, R, K);
            putSolid(230, R, TR[8]);
            putSolid(231, R, TR[9]);
            putSolid(232, R, TR[10]);
            putSolid(233, R, TR[11]);
            putSolid(234, R, TR[11]);
            putSolid(235, R, TR[12]);
          } else {
            putSolid(227, R, onEastPier ? M[7] : M[5]);
            putSolid(228, R, onEastPier ? M[6] : M[4]);
            for (let lx = 229; lx <= 232; lx++) {
              if (onEastPier) putSolid(lx, R, eastPhase === 38 ? M[6] : eastPhase === 16 ? K : M[4]);
              else if (onEastHaz) putSolid(lx, R, ((lx - wy + 256) & 7) < 4 ? TR[6] : M[0]);
              else putSolid(lx, R, lx === 229 ? M[4] : M[3]);
            }
            putSolid(233, R, K);
            putSolid(234, R, TR[9]);
            putSolid(235, R, onEastPier ? TR[11] : TR[10]);
            // Gradual 10 px south cast-shadow taper off the east bulkhead cap onto retaining wall/shoulder
            if (eBelow > 0 && eBelow <= 10) {
              const shStart = Math.round(221 + (eBelow - 1) * 1.1);
              for (let lx = shStart; lx <= 234; lx++) {
                putSolid(lx, R, eBelow <= 3 ? K : eBelow <= 6 ? M[0] : M[1]);
              }
            }
          }
        }
      };

      // Helper: broad riveted 48x48 NB3 foundry steel floor plates with recessed seams & optional chamfered corners
      const paintDeckGrid = (plateW, plateH, _baseCode = M[3], _altCode = M[4], chamfer = false) => {
        for (let R = 0; R < H; R++) {
          const wy = chunk.loop ? mod(wyOfR(R), chunkH) : wyOfR(R);
          const ay = mod(wy, plateH);
          for (let lx = 44; lx <= 226; lx++) {
            const ax = mod(lx - 44, plateW);
            if (chamfer) {
              const cut = ax + ay < 5 || (plateW - 1 - ax) + ay < 5 || ax + (plateH - 1 - ay) < 5 || (plateW - 1 - ax) + (plateH - 1 - ay) < 5;
              if (cut) { putSolid(lx, R, M[1]); continue; }
            }
            if (ax === 0 || ay === plateH - 1) putSolid(lx, R, M[5]);
            else if (ax === plateW - 1 || ay === 0) putSolid(lx, R, M[1]);
            else putSolid(lx, R, nb3Deck.sampleAt(lx - ORIGIN_X, wy));
          }
        }
      };

      // Helper: loop-safe localWy -> all padded R rows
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

      // ── 1. SEAM CHUNKS (asymmetric bolted full-width foundry expansion bulkheads) ────────────────────────────
      if (chunk.id.startsWith('seam_')) {
        paintDeckGrid(48, 48, M[3], M[4], chunk.id.includes('fortress') || chunk.id.includes('boss'));
        const rBase = padRows * T;
        const rTop = (padRows + chunk.rows) * T - 1;
        paintRaisedBlock(44, 226, rBase + 2, rBase + 14, M[4], M[7], M[1], 4, 0);
        for (let R = rBase + 5; R <= rBase + 9; R++) {
          for (let lx = 48; lx <= 122; lx++) putSolid(lx, R, ((lx + R) & 7) < 4 ? TR[6] : K);
        }
        if (chunk.rows >= 4) {
          paintCopperPipeH(44, 226, rBase + 26, 3, 5);
          // Asymmetric bulkhead deck: dark-iron grate on west, raised steel control pad on east
          paintBasaltPit(78, 122, rBase + 38, rTop - 4, true, 2);
          paintRaisedBlock(148, 224, rBase + 38, rTop - 4, M[5], M[7], M[2], 5, 3);
        }
        paintThreeRails();
        paintSlagTroughLighting();
        return { painted };
      }

      // ── 2. ACT 1 — OUTER RAIL YARD (Seg 0 & Seg 1, 48 rows = 768 px, ASYMMETRIC!) ───────────────────────────
      if (chunk.id === 'act1_yard') {
        paintDeckGrid(48, 48, M[3], M[4], false);

        // Zone A (y 16..186): WIDE WEST dark basalt chasm (under Track 0!) vs EAST bright sunlit switch platform
        forWrappedY(16, 186, (r0, r1) => {
          paintBasaltPit(52, 124, r0, r1, false, 5);
          paintRaisedBlock(148, 222, r0 + 10, r1 - 8, M[6], M[7], M[2], 8, 6);
          paintCoolantVat(170, r1 - 44, 15);
          paintCopperPipeV(46, r0 - 16, r1 + 32, 2);
        });
        forWrappedY(34, 106, (r0, r1) => paintRailTurnout(135, 202, r0, r1));

        // Zone B (y 286..468): WIDE EAST deep dark basalt chasm (under Track 2!) vs WIDE WEST bright freight bay + ember-slit grate
        forWrappedY(286, 468, (r0, r1) => {
          paintRaisedBlock(48, 124, r0 + 8, r1 - 10, M[6], M[7], M[2], 8, 6);
          paintBasaltPit(82, 118, r0 + 40, r1 - 38, true, 3);
          paintBasaltPit(146, 216, r0, r1, false, 5);
          paintCopperPipeV(222, r0 - 10, r1 + 24, 2);
        });

        // Zone C (y 568..740): WEST dark basalt drainage chasm + turnout (135->68) vs EAST sunlit armored deck
        forWrappedY(568, 740, (r0, r1) => {
          paintBasaltPit(52, 124, r0 + 6, r1 - 6, false, 5);
          paintRaisedBlock(148, 222, r0 + 16, r1 - 20, M[6], M[7], M[2], 7, 5);
          paintCopperPipeV(46, r0 - 20, r1 + 14, 2);
        });
        forWrappedY(610, 686, (r0, r1) => paintRailTurnout(135, 68, r0, r1));

        paintThreeRails();
        // E-W Overhead Bridges drawn OVER the 3 rails so they break the vertical lane with true 3D depth!
        forWrappedY(224, 258, (r0, r1) => paintOverheadGantry(r0, r1, 84, 14));
        forWrappedY(518, 518, (cR) => paintPipeBridge(cR, 156));
        paintSlagTroughLighting();
        return { painted };
      }

      // ── 3. ACT 2 — SMELTER FURNACE CORE (Seg 2, 3, 4, 48 rows = 768 px, ASYMMETRIC!) ────────────────────────
      if (chunk.id === 'act2_smelter') {
        paintDeckGrid(48, 48, M[3], M[4], false);

        const paintEdgeSpillway = (side, rMid) => {
          const [x0, x1] = side === 'west' ? [35, 58] : [212, 235];
          for (let dR = -8; dR <= 8; dR++) {
            const R = rMid + dR;
            const ad = Math.abs(dR);
            for (let lx = x0; lx <= x1; lx++) {
              if (ad === 8) putSolid(lx, R, dR > 0 ? M[7] : K);
              else if (ad >= 6) putSolid(lx, R, dR > 0 ? M[5] : M[1]);
              else if (ad === 5) putSolid(lx, R, TR[9]);
              else if (ad >= 3) putSolid(lx, R, TR[10]);
              else if (ad >= 1) putSolid(lx, R, TR[11]);
              else putSolid(lx, R, TR[12]);
            }
          }
        };

        // Zone A (y 18..194): WIDE WEST dark-iron ember-slit grate bay vs WIDE EAST sunlit raised deck + cool quench vat + east spillway
        forWrappedY(18, 194, (r0, r1) => {
          paintBasaltPit(52, 124, r0, r1, false, 5);
          paintBasaltPit(80, 122, r0 + 10, r1 - 10, true, 3);
          paintRaisedBlock(148, 222, r0 + 10, r1 - 10, M[6], M[7], M[2], 8, 6);
          paintCoolantVat(170, Math.round((r0 + r1) * 0.5), 16);
          paintEdgeSpillway('east', r0 + 56);
          paintCopperPipeV(46, r0 - 16, r1 + 12, 2);
        });

        // Zone B (y 286..478): WIDE EAST deep dark basalt chasm + ember grate vs WIDE WEST bright raised smelter apron
        forWrappedY(286, 478, (r0, r1) => {
          paintRaisedBlock(48, 124, r0 + 10, r1 - 12, M[6], M[7], M[2], 8, 6);
          paintCoolantVat(101, r0 + 58, 15);
          paintBasaltPit(146, 216, r0, r1, false, 5);
          paintBasaltPit(150, 188, r0 + 42, r1 - 36, true, 2);
          paintEdgeSpillway('west', r0 + 118);
          paintCopperPipeV(222, r0 - 14, r1 + 16, 2);
        });

        // Zone C (y 506..652): Clean switch yard bay — WEST dark basalt trench + turnout (68->135) cleanly inside pit vs EAST broad raised deck
        forWrappedY(506, 652, (r0, r1) => {
          paintBasaltPit(52, 124, r0 + 10, r1 - 6, false, 5);
          paintRaisedBlock(148, 222, r0 + 14, r1 - 10, M[6], M[7], M[2], 8, 5);
          paintCopperPipeV(46, r0 - 12, r1 + 18, 2);
        });
        forWrappedY(538, 608, (r0, r1) => paintRailTurnout(68, 135, r0, r1));

        // E-W Cross Feature 1 (y 682..728): Transverse Molten Slag Channel Crossing UNDER Dark-Iron Grated Bridge
        forWrappedY(682, 728, (r0, r1) => {
          paintTransverseSlagChannel(r0, r1);
        });

        paintThreeRails();
        // E-W Cross Feature 2 (y 224..258): Heavy Overhead Smelter Gantry drawn OVER all 3 rails + 14 px cast shadow!
        forWrappedY(224, 258, (r0, r1) => paintOverheadGantry(r0, r1, 154, 14));
        paintSlagTroughLighting();
        return { painted };
      }

      // ── 4. ACT 3 — RAIL-FORTRESS STAGING DECK (Seg 5 & Seg 6, 48 rows = 768 px, ASYMMETRIC!) ────────────────
      if (chunk.id === 'act3_fortress') {
        paintDeckGrid(48, 48, M[3], M[4], true);

        // Zone A (y 28..204): Sunken rail turntable framed asymmetrically (west copper gallery vs east bastion pad)
        forWrappedY(116, 116, (rMid) => {
          paintTurntable(135, rMid, 52, false);
          paintCopperPipeV(46, rMid - 76, rMid + 76, 3);
          paintRaisedBlock(208, 224, rMid - 54, rMid + 42, M[6], M[7], M[1], 5, 3);
        });

        // Zone B (y 294..520): WIDE WEST monumental sunlit chamfered blast bastion vs WIDE EAST deep dark basalt abyss!
        forWrappedY(294, 520, (r0, r1) => {
          paintRaisedBlock(48, 124, r0 + 10, r1 - 12, M[6], M[7], M[1], 9, 6);
          for (let R = r0 + 28; R <= r1 - 28; R++) {
            const wy = wyOfR(R);
            for (let lx = 82; lx <= 86; lx++) putSolid(lx, R, ((lx + wy) & 15) < 7 ? TR[6] : M[0]);
          }
          paintBasaltPit(146, 216, r0, r1, false, 5);
          paintBasaltPit(152, 186, r0 + 52, r1 - 52, true, 2);
          paintCopperPipeV(222, r0 - 16, r1 + 20, 2);
        });

        // E-W Cross Feature 2 (y 568..614): Transverse Slag Channel under Dark-Iron Grated Bridge
        forWrappedY(568, 614, (r0, r1) => {
          paintTransverseSlagChannel(r0, r1);
        });

        // Zone C (y 642..752): WIDE WEST dark basalt chasm vs WIDE EAST sunlit raised armored deck + turnout (135->202)
        forWrappedY(642, 752, (r0, r1) => {
          paintBasaltPit(52, 124, r0 + 6, r1 - 4, false, 5);
          paintRaisedBlock(148, 222, r0 + 10, r1 - 10, M[6], M[7], M[1], 8, 5);
          paintCopperPipeV(46, r0 - 12, r1 + 16, 2);
        });
        forWrappedY(666, 732, (r0, r1) => paintRailTurnout(135, 202, r0, r1));

        paintThreeRails();
        // E-W Cross Feature 1 (y 224..258): Armored Overhead Steel Gantry Bridge drawn OVER all 3 rails!
        forWrappedY(224, 258, (r0, r1) => paintOverheadGantry(r0, r1, 86, 14));
        paintSlagTroughLighting();
        return { painted };
      }

      // ── 5. BOSS ARENA (Seg 7 — Rail-Fortress War-Engine, 36 rows = 576 px, ASYMMETRIC!) ──────────────────────
      // Calmer medium-dark cool-slate deck (M[3]/M[4]) + large asymmetric dark basalt chasm on west vs stepped
      // cool steel bay on east right in the main boss viewport, so the PALE CREAM upper deck of the S-3 Boss pops!
      if (chunk.id === 'boss_arena') {
        paintDeckGrid(48, 48, M[3], M[4], true);
        // Asymmetric lower-screen staging bay visible right beneath the boss: WEST dark basalt abyss vs EAST stepped steel deck!
        forWrappedY(112, 272, (r0, r1) => {
          paintBasaltPit(52, 124, r0, r1, false, 5);
          paintRaisedBlock(148, 216, r0 + 14, r1 - 16, M[4], M[6], M[1], 7, 5);
          paintCoolantVat(170, Math.round((r0 + r1) * 0.5), 14);
          paintCopperPipeV(222, r0 - 20, r1 + 36, 2);
        });
        // Single sunken turntable at y = 416 (north half of loop, framed asymmetrically by west copper main!)
        forWrappedY(416, 416, (rMid) => {
          paintTurntable(135, rMid, 54, true);
          paintCopperPipeV(46, rMid - 84, rMid + 72, 3);
        });
        // Subtle south-half asymmetry near y = 16..80
        forWrappedY(16, 80, (r0, r1) => {
          paintRaisedBlock(48, 122, r0, r1, M[4], M[6], M[1], 5, 4);
          paintBasaltPit(148, 222, r0 + 6, r1 - 4, true, 3);
        });
        paintThreeRails();
        // Overhead transverse copper pipe bridge crossing OVER rails near y=310 (just south of turntable!)
        forWrappedY(310, 310, (cR) => paintPipeBridge(cR, 84));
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
        chimney_stack: { on: [SLAG, DECK], landRows: 'centre' },
        smelter_vat: { on: [SLAG, DECK], landRows: 'centre' },
        gantry_crane: { on: [SLAG, DECK], landRows: 'centre' },
        control_cabin: { on: [SLAG, DECK], landRows: 'centre' },
        ladle_car: { on: [SLAG, DECK], landRows: 'centre' },
        overhead_gantry: { on: [SLAG, DECK], landRows: 'centre' },
        blast_furnace: { on: [SLAG, DECK], landRows: 'centre' },
        slag_ladle_pit: { on: [SLAG, DECK], landRows: 'centre' },
        turbine_hall: { on: [SLAG, DECK], landRows: 'centre' },
        ore_hopper: { on: [SLAG, DECK], landRows: 'centre' },
        cooling_tower: { on: [SLAG, DECK], landRows: 'centre' },
        ruined_crane: { on: [SLAG, DECK], landRows: 'centre' },
      },
      xScore: (cx, type, w0) => {
        const target = Math.floor(w0 / 192) % 2 ? 228 : 42;
        if (cx > 58 && cx < 212) return 9999;
        // Enforce east-wall blast_furnace clearance off active east rail [194..210] (x >= 214 -> cx >= 238 for w=48)
        if (type === 'blast_furnace' && cx > 58 && cx < 238) return 9999;
        return 0.4 * Math.abs(cx - target);
      },
    },
    core: {
      chunks: [
        {
          id: 'act1_yard',
          rows: 48,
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
            avoidBands: [
              { y0: 210, y1: 262 }, // overhead gantry bridge + shadow
              { y0: 498, y1: 532 }, // transverse copper pipe bridge
            ],
            rules: {
              gantry_crane: { on: [SLAG, DECK], landRows: 'centre' },
              control_cabin: { on: [SLAG, DECK], landRows: 'centre' },
              overhead_gantry: { on: [SLAG, DECK], landRows: 'centre' },
              ore_hopper: { on: [SLAG, DECK], landRows: 'centre' },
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
          rows: 48,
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
            avoidBands: [
              { y0: 210, y1: 262 }, // overhead smelter gantry + shadow
              { y0: 678, y1: 732 }, // transverse slag channel bridge
            ],
            rules: {
              blast_furnace: { on: [SLAG, DECK], landRows: 'centre' },
              smelter_vat: { on: [SLAG, DECK], landRows: 'centre' },
              slag_ladle_pit: { on: [SLAG, DECK], landRows: 'centre' },
              ladle_car: { on: [SLAG, DECK], landRows: 'centre' },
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
          rows: 48,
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
            avoidBands: [
              { y0: 210, y1: 262 }, // armored overhead gantry + shadow
              { y0: 564, y1: 618 }, // transverse slag channel bridge
            ],
            rules: {
              cooling_tower: { on: [SLAG, DECK], landRows: 'centre', y: [400, 564] },
              turbine_hall: { on: [SLAG, DECK], landRows: 'centre' },
              chimney_stack: { on: [SLAG, DECK], landRows: 'centre', y: [600, 768] },
              ruined_crane: { on: [SLAG, DECK], landRows: 'centre' },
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
          rows: 36,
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
        { filler: 'act1_yard', fillerMode: 'world' },
        { filler: 'act1_yard', fillerMode: 'world' },
        { seam: 'seam_to_smelter', filler: 'act2_smelter', fillerMode: 'segment' },
        { seam: 'seam_smelter_joint', filler: 'act2_smelter', fillerMode: 'segment' },
        { seam: 'seam_smelter_joint', filler: 'act2_smelter', fillerMode: 'segment' },
        { seam: 'seam_to_fortress', filler: 'act3_fortress', fillerMode: 'segment' },
        { seam: 'seam_fortress_joint', filler: 'act3_fortress', fillerMode: 'segment' },
        { seam: 'seam_to_boss', filler: 'boss_arena', fillerMode: 'segment', suppressBridges: true },
      ],
    },
  };
}
