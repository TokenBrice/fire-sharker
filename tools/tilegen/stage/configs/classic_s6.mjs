// Classic Stage 6 (DUNES & TRENCH MAZE, wave 7 p2 polish). The semantic grid has two land kinds only: desert
// ('m', kind 12) and fortress wall ('q', kind 16), and no water. Everything else is derived here:
// - desert: calm warm sand (<= V 0.88) anchored on every screen by bold dark basalt/ironstone reg rock fields
//   (PixelLab p2_s6_ts_sand_darkreg), sunken dark ironstone shale basins (PixelLab p2_s6_ts_sand_shale — pale salt
//   patches deleted!), incised dry wadis, two organic oases, and wind-feathered dunes with deep slip-face shadows;
// - walls: WALL vertices are a sand placeholder in the tile pass; `landPass` paints the coded rampart system
//   (tools/artgen/stages/classic_s6_walls.mjs) with 2-tier deep/mid cast shadows, towers, buttresses, gatehouses,
//   and deep shadowed sunken courts.
// Regenerate: `node tools/tilegen/stage/build.mjs classic_s6` (`--check` asserts byte-identical output).
import { readSemanticGrid, smoothKinds, valueNoise, hash } from '../lattice.mjs';
import { loadNb3BiomeTexture } from '../nb3_biome_tiles.mjs';
import { readGroundSpawns } from '../landmarks.mjs';
import { loadStamps, placeStamps } from '../stamps.mjs';
import { CODE, distanceField, weaveA } from '../sea.mjs';
import { ORIGIN_X, ORIGIN_Y, TILE } from '../../../../src/render/terrain/stageTiles/geometry.ts';
import { paintWalls } from '../../../artgen/stages/classic_s6_walls.mjs';
import { W3B } from '../../../artgen/pixellab_w3b_terrain_polish.mjs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

export const stage = 'classic_s6';
export const palette = { file: 'assets/palettes/classic_s6.json', order: ['sand', 'ground', 'oasis', 'walls', 'well'] };

/** Lattice materials (ids = index). WELL is the (unused) water material; NEAR is sand next to a wall (no set-pieces). */
export const materials = ['WELL', 'SAND', 'NEAR', 'HARDPAN', 'REG', 'WADI', 'GRASS', 'POOL', 'WALL'];
const [WELL, SAND, NEAR, HARDPAN, REG, WADI, GRASS, POOL, WALL] = materials.map((_, i) => i);

const K_DESERT = 12;
const K_WALL = 16;
const SEMANTIC = { classOf: (k) => (k === K_WALL ? K_WALL : K_DESERT), defaultClass: K_DESERT };
const WALL_STYLE = process.env.S6_WALL_STYLE ?? 'B';
/** w3b: share of 64 px macro blocks drawn with the second PixelLab sand patch. */
const SAND_1_SHARE = 0.45;

// Vertex-space features (i: 0..17 columns, j: stage rows). Wadis: sinuous dark dry channels across open desert.
const WADIS = [
  { j0: 38, j1: 84, at: (j) => 3.5 + (j - 38) * 0.24 + 2.1 * Math.sin(j / 5.5) },
  { j0: 228, j1: 270, at: (j) => 13.5 - (j - 228) * 0.28 + 1.8 * Math.sin(j / 4.5) },
];
/** Oases: organic angled elliptical grass ring round a deep woven pool. */
const OASES = [
  { i: 13.2, j: 97, rx: 4.3, ry: 3.0, pr: 2.0 },
  { i: 4.5, j: 255, rx: 4.0, ry: 2.9, pr: 1.9 },
];

/**
 * Authored dark rocky masses (dark basalt/ironstone REG outcrops & sunken dark shale HARDPAN basins) guaranteeing
 * every open-desert screen (Screens 0..12, especially start, mid j=100..123, and boss approach) carries at least
 * one large dark anchor mass while keeping calm golden sand corridors and landmarks clear!
 */
const DARK_FIELDS = [
  // Screen 0-1 (start): dark basalt rock outcrop on west open sand (clear of watchtower at x=72,y=241)
  { i: 1.5, j: 8, rx: 3.1, ry: 4.8, mat: REG, seed: 611 },
  { i: 2.4, j: 33, rx: 3.5, ry: 4.8, mat: REG, seed: 612 },
  // Screen 2 (j 45..67): large dark basalt rock massif on east opposite wadi
  { i: 14.8, j: 58, rx: 4.0, ry: 6.4, mat: REG, seed: 613 },
  // Screen 3 (j 68..90): bold dark basalt field & sunken shale hollow replacing old pale salt flat
  { i: 3.2, j: 76, rx: 4.4, ry: 6.0, mat: REG, seed: 614 },
  { i: 13.8, j: 74, rx: 3.3, ry: 4.4, mat: HARDPAN, seed: 615 },
  // Screen 4 (MID capture = j 100..123): balanced dark basalt reg fields + sunken shale leaving central dune corridor!
  // (replaces the old pale cobblestone salt hexagon at i=13..16, j=102..107!)
  { i: 14.4, j: 105, rx: 3.4, ry: 4.6, mat: REG, seed: 616 },
  { i: 1.9, j: 112, rx: 3.2, ry: 4.2, mat: REG, seed: 617 },
  { i: 14.6, j: 115, rx: 3.0, ry: 3.6, mat: HARDPAN, seed: 618 },
  // Screen 7-8 (j 158..202): dark basalt outcrops & sunken shale on open flanks
  { i: 3.4, j: 171, rx: 4.2, ry: 4.4, mat: REG, seed: 619 },
  { i: 14.8, j: 186, rx: 3.8, ry: 5.4, mat: REG, seed: 620 },
  { i: 2.6, j: 190, rx: 3.4, ry: 4.8, mat: HARDPAN, seed: 621 },
  // Screen 10 (j 225..247): bold dark basalt field west + dark shale hollow east
  { i: 3.2, j: 238, rx: 4.0, ry: 5.6, mat: REG, seed: 622 },
  { i: 14.6, j: 230, rx: 3.4, ry: 4.4, mat: HARDPAN, seed: 623 },
  // Screen 11-12 (j 248..288): dark basalt outcrops flanking wadi & boss approach
  { i: 15.0, j: 258, rx: 3.8, ry: 5.8, mat: REG, seed: 624 },
  { i: 14.6, j: 277, rx: 3.8, ry: 5.2, mat: REG, seed: 625 },
  { i: 2.4, j: 282, rx: 3.2, ry: 4.2, mat: HARDPAN, seed: 626 },
];

export function define({ P }) {
  const { K } = P;
  const D = P.ramps.sand, G = P.ramps.ground, O = P.ramps.oasis, Wc = P.ramps.walls;
  const [D0, D1, D2, D3, D4, D5, D6, D7, H0, H1, H2, H3] = D;
  const [R0, R1, R2, R3, W0, W1, W2, W3, S0, S1] = G;
  const [G0, G1, G2, G3, G4, M0, P0, P1, P2, P3, PG] = O;
  const [WK, F1, F2, F3, J, T0, T1, L0, L1, B, I0, I1, OX] = Wc;
  const WELLC = P.ramps.well[0];

  const sem = readSemanticGrid(join(ROOT, 'src/content/classic/classicTilemaps.ts'), stage);
  const kinds = smoothKinds(sem, SEMANTIC);
  const wallDist = (i, j) => {
    let best = 9;
    for (let dj = -4; dj <= 4; dj++) for (let di = -4; di <= 4; di++) if (kinds.get(i + di, j + dj) === K_WALL) best = Math.min(best, Math.max(Math.abs(di), Math.abs(dj)));
    return best;
  };

  // Two-tier hard wall shadows on sand & court floors: inner 5 px deep core (D0 / R0), outer band D1 / W0!
  const sandShadeDeep = new Map([[D7, D0], [D6, D0], [D5, D0], [D4, D0], [D3, D0], [D2, D0], [D1, D0], [D0, D0],
    [H3, H0], [H2, H0], [H1, R0], [H0, R0], [R3, R0], [R2, R0], [R1, R0], [R0, R0], [W3, W0], [W2, W0], [W1, R0], [W0, R0],
    [S1, R0], [S0, R0], [G4, G0], [G3, G0], [G2, G0], [G1, G0], [G0, G0], [M0, R0], [P3, P0], [P2, P0], [P1, P0], [P0, P0], [PG, P0]]);
  const sandShade = new Map([[D7, D1], [D6, D1], [D5, D1], [D4, D1], [D3, D1], [D2, D0], [D1, D0], [D0, D0],
    [H3, H1], [H2, H0], [H1, H0], [H0, R0], [R3, R1], [R2, R0], [R1, R0], [R0, R0], [W3, W0], [W2, W0], [W1, W0], [W0, W0],
    [S1, S0], [S0, R0], [G4, G1], [G3, G0], [G2, G0], [G1, G0], [G0, G0], [M0, M0], [P3, P0], [P2, P0], [P1, P0], [P0, P0], [PG, P1]]);
  const floorShadeDeep = new Map([[W2, R0], [W1, R0], [W0, R0], [R3, R0], [R2, R0], [R1, R0], [R0, R0], [OX, R0], [D6, W0]]);
  const floorShade = new Map([[W1, W0], [W2, W0], [R2, R1], [R1, R0], [R0, R0], [OX, W0], [D6, W1]]);
  const wallShade = new Map([[L1, T1], [L0, T0], [T1, J], [T0, J], [J, F3], [B, F3], [F3, F2]]);
  const sandSet = new Set([D0, D1, D2, D3, D4, D5, D6, D7]);
  const stampable = new Set([D3, D4, D5]);

  // w3b: 2 calm seamless 64x64 PixelLab desert sand patches (pl_classic_s6_sand_{0,1}.png, locked to D3..D5 so dune
  // stamps still place cleanly; sand_1's 2 px border is harmonised to sand_0 so 64 px macro blocks alternate with no
  // seam). They replace the shared NB3 48x48 sand (nb3_classic_desert_sand.png stays untouched for other stages)
  // + 3 distinct seamless 64x64 PixelLab desert rock/scree patches (pl_classic_s6_rock_{0,1,2}.png;
  //   keeps shared nb3_classic_desert_rock.png untouched!).
  const plSand = W3B.s6.sand.map((rel) => loadNb3BiomeTexture(ROOT, rel, P, [D3, D4, D5], { mode: 'auto' }));
  const sandTiles = plSand.flatMap((tex, k) => tex.baseEntries(`pl_s6_sand_${k}`));
  const mod4 = (a) => ((a % 4) + 4) % 4;
  /** Sand patch per 4 x 4 tile macro block (64 px = one patch period). */
  const pickSandVariant = (i, j) => (hash(Math.floor(i / 4), Math.floor(j / 4), 641) < SAND_1_SHARE ? 1 : 0);
  const plReg = [0, 1, 2].map((k) =>
    loadNb3BiomeTexture(ROOT, `assets/tiles/sources/pl_classic_s6_rock_${k}.png`, P, [R0, R1, R2, R2], {
      mode: 'rank',
      preserveOrder: true,
    }),
  );
  const plHardpan = loadNb3BiomeTexture(ROOT, 'assets/tiles/sources/pl_classic_s6_rock_1.png', P, [H0, H1, H2, H2], {
    mode: 'rank',
    preserveOrder: true,
  });
  // Deterministic rock-patch selection per DARK_FIELD (or fallback 4x4 macro-block hash) so each outcrop
  // uses a single seamless 64x64 patch (zero internal cross-patch seams) while alternating across outcrops!
  const pickRockVariant = (ti, tj, mat) => {
    let bestIdx = -1;
    let bestD = Infinity;
    for (let idx = 0; idx < DARK_FIELDS.length; idx++) {
      const f = DARK_FIELDS[idx];
      if (f.mat !== mat) continue;
      const d = Math.hypot((ti - f.i) / f.rx, (tj - f.j) / f.ry);
      if (d < bestD) { bestD = d; bestIdx = idx; }
    }
    if (bestIdx >= 0 && bestD <= 2.2) return bestIdx % 3;
    return Math.floor(hash(Math.floor(ti / 4), Math.floor(tj / 4), 631 + mat) * 3);
  };

  function smoothMask(r, W, H, m, R0r, flipIn, flipOut) {
    const N = W * H;
    const dOut = distanceField(m, W, H), dInM = distanceField(m.map((v) => v ^ 1), W, H);
    const sd = new Float32Array(N);
    for (let p = 0; p < N; p++) sd[p] = m[p] ? Math.min(dInM[p], 6) : -Math.min(dOut[p], 6);
    const tmp = new Float32Array(N), bl = new Float32Array(N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let a = 0, n = 0; for (let k = -R0r; k <= R0r; k++) { const xx = x + k; if (xx >= 0 && xx < W) { a += sd[y * W + xx]; n++; } } tmp[y * W + x] = a / n; }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let a = 0, n = 0; for (let k = -R0r; k <= R0r; k++) { const yy = y + k; if (yy >= 0 && yy < H) { a += tmp[yy * W + x]; n++; } } bl[y * W + x] = a / n; }
    for (let p = 0; p < N; p++) {
      if (Math.abs(sd[p]) > 5) continue;
      const want = bl[p] > 0 ? 1 : 0;
      if (want === m[p]) continue;
      const c = want ? flipIn(r[p]) : flipOut(r[p]);
      if (c < 0) continue;
      r[p] = c; m[p] = want;
    }
  }

  /**
   * p2: Preserve PixelLab's craggy dark basalt/ironstone reg & sunken dark shale edges while calming deep
   * interiors (>= 4.2 px in) with 32 px periodic weathered rock strata, plus casting deep 5 px lower-right
   * shadows (D0 core + D1 edge) from dark reg rock shelves and crisp sunken NW undercuts on shale basins.
   */
  function darkFieldRelief(r, W, H, mats) {
    const N = W * H;
    const regCodes = new Set([R0, R1, R2, R3]);
    const shaleCodes = new Set([H0, H1, H2, H3]);
    const isRegMat = (x, Rv) => {
      const ti = Math.floor(x / TILE), tj = Math.floor(Rv / TILE);
      return mats.get(ti, tj - 1) === REG || mats.get(ti + 1, tj - 1) === REG || mats.get(ti, tj) === REG || mats.get(ti + 1, tj) === REG;
    };
    const isShaleMat = (x, Rv) => {
      const ti = Math.floor(x / TILE), tj = Math.floor(Rv / TILE);
      return mats.get(ti, tj - 1) === HARDPAN || mats.get(ti + 1, tj - 1) === HARDPAN || mats.get(ti, tj) === HARDPAN || mats.get(ti + 1, tj) === HARDPAN;
    };

    const invReg = new Uint8Array(N).fill(1);
    const invShale = new Uint8Array(N).fill(1);
    const regMask = new Uint8Array(N);
    const shaleMask = new Uint8Array(N);
    for (let Rv = 0; Rv < H; Rv++) {
      const tj = Math.floor(Rv / TILE);
      for (let x = 0; x < W; x++) {
        const ti = Math.floor(x / TILE);
        const p = Rv * W + x;
        const m00 = mats.get(ti, tj - 1), m10 = mats.get(ti + 1, tj - 1), m01 = mats.get(ti, tj), m11 = mats.get(ti + 1, tj);
        if (m00 === REG && m10 === REG && m01 === REG && m11 === REG) { invReg[p] = 0; regMask[p] = 1; continue; }
        if (m00 === HARDPAN && m10 === HARDPAN && m01 === HARDPAN && m11 === HARDPAN) { invShale[p] = 0; shaleMask[p] = 1; continue; }
        const c = r[p];
        if ((regCodes.has(c) || c === K) && isRegMat(x, Rv)) { invReg[p] = 0; regMask[p] = 1; }
        else if ((shaleCodes.has(c) || regCodes.has(c) || c === K) && isShaleMat(x, Rv)) { invShale[p] = 0; shaleMask[p] = 1; }
      }
    }
    const dReg = distanceField(invReg, W, H);
    const dShale = distanceField(invShale, W, H);
    const atR = (x, Rv) => (x < 0 || x >= W || Rv < 0 || Rv >= H ? 0 : regMask[Rv * W + x]);
    const atS = (x, Rv) => (x < 0 || x >= W || Rv < 0 || Rv >= H ? 0 : shaleMask[Rv * W + x]);

    const pNoise32 = (x, y, cell, salt) => {
      const xm = x & 31, ym = y & 31, g = 32 / cell;
      const fx = xm / cell, fy = ym / cell, x0 = Math.floor(fx) % g, y0 = Math.floor(fy) % g;
      const x1 = (x0 + 1) % g, y1 = (y0 + 1) % g, u = fx - Math.floor(fx), v = fy - Math.floor(fy);
      const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
      return (hash(x0, y0, salt) + (hash(x1, y0, salt) - hash(x0, y0, salt)) * su) * (1 - sv)
        + (hash(x0, y1, salt) + (hash(x1, y1, salt) - hash(x0, y1, salt)) * su) * sv;
    };

    const wadiCodes = new Set([W0, W1, W2, W3]);
    const wadiMask = new Uint8Array(N);
    for (let p = 0; p < N; p++) if (wadiCodes.has(r[p])) wadiMask[p] = 1;
    const atW = (x, Rv) => (x < 0 || x >= W || Rv < 0 || Rv >= H ? 0 : wadiMask[Rv * W + x]);

    const out = r.slice();
    let n = 0;
    for (let Rv = 0; Rv < H; Rv++) for (let x = 0; x < W; x++) {
      const p = Rv * W + x;
      if (dReg[p] >= 4.0) {
        const ti = Math.floor(x / TILE), tj = Math.floor(Rv / TILE) - 1;
        out[p] = plReg[pickRockVariant(ti, tj, REG)].sampleAt(x, Rv - 16);
        n++;
      } else if (dShale[p] >= 6.0) {
        out[p] = plHardpan.sampleAt(x, Rv - 16);
        n++;
      } else if (shaleMask[p]) {
        if (!atS(x - 1, Rv) || !atS(x, Rv + 1) || !atS(x - 2, Rv) || !atS(x, Rv + 2)) { out[p] = H0; n++; }
      } else if (wadiMask[p]) {
        // Crisp 2 px NW shadowed undercut bank on incised wadis
        if (!atW(x - 1, Rv) || !atW(x, Rv + 1) || !atW(x - 2, Rv) || !atW(x, Rv + 2)) { out[p] = W0; n++; }
      } else if (sandSet.has(r[p])) {
        // Deep 6 px lower-right cast shadow from raised dark reg rock shelves onto sand
        let hit = 0;
        for (let k = 1; k <= 6; k++) {
          if (atR(x - k, Rv + k) || (k <= 4 && atR(x, Rv + k)) || (k <= 3 && atR(x - k, Rv))) { hit = k; break; }
        }
        if (hit) { out[p] = hit <= 3 ? D0 : D1; n++; }
        else if ((atS(x - 1, Rv) || atS(x, Rv + 1)) && !atS(x + 1, Rv) && !atS(x, Rv - 1)) { out[p] = D6; n++; }
        else if ((atW(x - 1, Rv) || atW(x, Rv + 1)) && !atW(x + 1, Rv) && !atW(x, Rv - 1)) { out[p] = D6; n++; }
      }
    }
    r.set(out);
    return n;
  }

  function oasisPass(r, RW, RH) {
    const N = RW * RH;
    const poolSet = new Set([P0, P1, P2, P3, PG, M0]);
    const grassSet = new Set([G0, G1, G2, G3, G4]);
    const isO = (c) => grassSet.has(c) || poolSet.has(c);
    const oas = new Uint8Array(N);
    for (let p = 0; p < N; p++) oas[p] = isO(r[p]) ? 1 : 0;
    smoothMask(r, RW, RH, oas, 5, (c) => (sandSet.has(c) ? G2 : -1), (c) => (isO(c) ? D4 : -1));
    const pool = new Uint8Array(N);
    for (let p = 0; p < N; p++) if (poolSet.has(r[p]) && r[p] !== M0) pool[p] = 1;
    smoothMask(r, RW, RH, pool, 4, (c) => (grassSet.has(c) || c === M0 ? P1 : -1), (c) => (poolSet.has(c) ? G2 : -1));
    const dOut = distanceField(pool, RW, RH);
    const at = (x, R) => (x < 0 || x >= RW || R < 0 || R >= RH ? 0 : pool[R * RW + x]);
    const ROLE = { D0: P0, D1: P0, D2: P1, D3: P2, D4: P3, D5: P3 };
    const out = r.slice();
    let n = 0;
    for (let R = 0; R < RH; R++) for (let x = 0; x < RW; x++) {
      const p = R * RW + x;
      if (pool[p]) {
        let c = ROLE[weaveA(((x % 48) + 48) % 48, ((RH - 1 - R) % 48 + 48) % 48, 0, -1)];
        const nN = !at(x, R + 1) ? 1 : !at(x, R + 2) ? 2 : !at(x, R + 3) ? 3 : 0;
        const nW = !at(x - 1, R) ? 1 : !at(x - 2, R) ? 2 : !at(x - 3, R) ? 3 : 0;
        const nS = !at(x, R - 1), nE = !at(x + 1, R);
        if (nN || nW) c = P0; // deeper 3 px bank shadow
        else if (nS || nE) c = hash(x >> 1, R >> 1, 611) < 0.7 ? PG : P3;
        else if (!at(x, R - 2) || !at(x + 2, R)) c = c === P0 ? P1 : P3;
        out[p] = c; n++;
        continue;
      }
      const d = dOut[p];
      if (d <= 1.8 && (grassSet.has(r[p]) || sandSet.has(r[p]) || r[p] === M0)) { out[p] = M0; continue; }
      if (grassSet.has(r[p])) {
        const g = (xx, RR) => xx >= 0 && xx < RW && RR >= 0 && RR < RH && (grassSet.has(r[RR * RW + xx]) || poolSet.has(r[RR * RW + xx]));
        if (!g(x - 1, R) || !g(x, R + 1)) out[p] = G4;
        else if (!g(x + 1, R) || !g(x, R - 1)) out[p] = G0;
      } else if (sandSet.has(r[p])) {
        const g = (xx, RR) => xx >= 0 && xx < RW && RR >= 0 && RR < RH && grassSet.has(r[RR * RW + xx]);
        if (g(x - 1, R + 1) || g(x - 2, R + 2) || g(x - 3, R + 3) || g(x - 1, R) || g(x, R + 1)) out[p] = sandShade.get(r[p]) ?? r[p];
      }
    }
    r.set(out);
    return n;
  }

  return {
    water: {
      material: WELL,
      roles: Object.fromEntries(['SH', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'H0', 'H1', 'H2', 'F0', 'F1'].map((r) => [r, WELLC])),
      weave: 'nb3_harbor',
      beach: { isSand: (c) => sandSet.has(c), fill: D4, wet: [D2, D3] },
    },
    semantic: SEMANTIC,
    kit: { index: 'assets/tiles/classic_s6/kit.json', nearest: true },
    material(ctx) {
      const { i, j, k } = ctx;
      if (k === K_WALL) return WALL;
      const wd = wallDist(i, j);
      if (wd === 1) return NEAR;
      for (const o of OASES) {
        const dx = i - o.i, dy = j - o.j;
        // Slight 25-deg diagonal rotation so the oasis grass ring is organic, never a lattice '+'
        const u = dx * 0.9 + dy * 0.42, v = -dx * 0.42 + dy * 0.9;
        const e = (u / o.rx) ** 2 + (v / o.ry) ** 2 + 0.16 * (valueNoise(i, j, 3, 609) - 0.5);
        if (Math.hypot(u / o.pr, v / (o.pr * 0.85)) <= 1) return POOL;
        if (e <= 1) return GRASS;
      }
      if (wd >= 2 && WADIS.some((w) => j >= w.j0 && j <= w.j1 && Math.abs(i - w.at(j)) < 1.15)) return WADI;
      if (wd >= 2) {
        for (const f of DARK_FIELDS) {
          const dx = (i - f.i) / f.rx, dy = (j - f.j) / f.ry;
          const warp = (valueNoise(i, j, 3, f.seed) - 0.5) * 0.42;
          if (Math.hypot(dx, dy) + warp <= 0.96) return f.mat;
        }
      }
      if (wd >= 2 && valueNoise(i + 40, j, 5, 22) > 0.90) return REG;
      return SAND;
    },
    repair(a, b) {
      if (a === POOL && b !== GRASS) return GRASS;
      if (a === GRASS && b !== POOL && b !== SAND) return SAND;
      if ((a === HARDPAN || a === REG || a === WADI) && b !== SAND) return SAND;
      return undefined;
    },
    bases: (kit) => {
      const ids = (m) => kit.bases(m).map((id) => [id, kit.tile(id)]);
      return {
        [WELL]: [['well', new Uint8Array(256).fill(CODE.DEEP)]],
        [SAND]: sandTiles,
        [NEAR]: sandTiles,
        [WALL]: [sandTiles[0]],
        [HARDPAN]: plHardpan.baseEntries('pl_s6_hardpan'),
        [REG]: plReg.flatMap((tex, k) => tex.baseEntries(`pl_s6_reg_${k}`)),
        [WADI]: ids('wadi'),
        [GRASS]: ids('grass'),
        [POOL]: ids('pool').map(([n, t]) => [n, t.map((c) => (c === PG ? P3 : c))]),
      };
    },
    transitions: [
      { lo: SAND, up: NEAR, name: 'sand_near', make: (m, kit) => kit.tile('sand_v0') },
      { lo: NEAR, up: WALL, name: 'near_wall', make: (m, kit) => kit.tile('sand_v0') },
      { lo: SAND, up: WALL, name: 'sand_wall', make: (m, kit) => kit.tile('sand_v0') },
      { lo: SAND, up: HARDPAN, name: 'sand_hardpan', make: (m, kit) => kit.wang('sand_hardpan', m) },
      { lo: SAND, up: REG, name: 'sand_reg', make: (m, kit) => kit.wang('sand_reg', m) },
      { lo: WADI, up: SAND, name: 'wadi_sand', make: (m, kit) => kit.wang('wadi_sand', m) },
      { lo: SAND, up: GRASS, name: 'sand_grass', make: (m, kit) => kit.wang('sand_grass', m) },
      { lo: POOL, up: GRASS, name: 'pool_grass', make: (m, kit) => kit.wang('pool_grass', m).map((c) => (c === PG ? P3 : c)) },
    ],
    pickBase(m, ids, i, j) {
      if (m === SAND || m === NEAR) return ids[pickSandVariant(i, j) * 16 + mod4(j) * 4 + mod4(i)];
      if (m === WALL) return ids[0];
      if (m === HARDPAN) return ids[mod4(j) * 4 + mod4(i)];
      if (m === REG) {
        const v = pickRockVariant(i, j, m);
        return ids[v * 16 + mod4(j) * 4 + mod4(i)];
      }
      return ids[Math.floor(hash(i, j, 40 + m) * ids.length)];
    },
    landPass(r, RW, RH, { landmarks, mats }) {
      const N = RW * RH;
      const foot = new Uint8Array(N);
      for (let y = 0; y < RH; y++) {
        const R = RH - 1 - y, wy = R - 8;
        const j = Math.round((wy - ORIGIN_Y) / TILE);
        for (let x = 0; x < RW; x++) if (mats.get(Math.round((x - 1 - ORIGIN_X) / TILE), j) === WALL) foot[y * RW + x] = 1;
      }
      const near = new Uint8Array(N);
      {
        const d = new Uint16Array(N).fill(999);
        for (let p = 0; p < N; p++) if (foot[p]) d[p] = 0;
        for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) { const p = y * RW + x; if (x) d[p] = Math.min(d[p], d[p - 1] + 1); if (y) d[p] = Math.min(d[p], d[p - RW] + 1); }
        for (let y = RH - 1; y >= 0; y--) for (let x = RW - 1; x >= 0; x--) { const p = y * RW + x; if (x < RW - 1) d[p] = Math.min(d[p], d[p + 1] + 1); if (y < RH - 1) d[p] = Math.min(d[p], d[p + RW] + 1); }
        for (let p = 0; p < N; p++) near[p] = d[p] <= 18 ? 1 : 0;
      }
      const lmBoxes = landmarks.map((l) => ({ x0: l.x + 1 - 6, x1: l.x + 1 + l.w + 10, y0: l.y - l.h + 8 - 12, y1: l.y + 8 + 6 }));
      const stamps = loadStamps(ROOT, 'assets/tiles/classic_s6/dunes.json', P);
      const byId = Object.fromEntries(stamps.map((s) => [s.id, s]));
      const choice = ['dune_barchan_m', 'dune_ridge_l', 'dune_barchan_s', 'dune_ridge_m', 'dune_barchan_l', 'dune_ridge_s', 'dune_ridge_flat', 'dune_barchan_xl'];
      // w3b: empty-cell share 0.24 -> 0.25 keeps the 4 extra landmarks + 64 px sand inside the 2 MiB tile budget
      const placed = placeStamps(r, RW, RH, {
        cell: [88, 94], jitter: 34, tries: 12, margin: 4, salt: 604, avoid: lmBoxes,
        pick: (i, j) => (hash(i, j, 601) < 0.25 ? null : byId[choice[Math.floor(hash(i, j, 602) * choice.length)]]),
        canStamp: (code, x, R) => stampable.has(code) && !near[(RH - 1 - R) * RW + x],
      });
      const oasis = oasisPass(r, RW, RH);
      const darkFields = darkFieldRelief(r, RW, RH, mats);
      const spawns = readGroundSpawns(ROOT, { file: 'src/content/classic/classicStages6to10.ts', from: 'function buildStage6Events', to: 'function buildStage7Events' });
      const turretPads = spawns
        .filter((s) => /turret/.test(s.id))
        .map((s) => ({ x: Math.round(s.x) + 1, y: RH - 1 - (Math.round(s.y) + 8) }))
        .filter((p) => p.x >= 0 && p.x < RW && p.y >= 0 && p.y < RH && foot[p.y * RW + p.x]);
      const c = new Uint8Array(N);
      for (let y = 0; y < RH; y++) c.set(r.subarray((RH - 1 - y) * RW, (RH - y) * RW), y * RW);
      const ws = paintWalls(c, RW, RH, foot, {
        style: WALL_STYLE, K, turretPads,
        T: { WK, F1, F2, F3, J, T0, T1, T2: L0, L0, L1, B, I0, I1, OX },
        floor: {
          R0, R1, R2, R3, W0, W1, W2, W3, paint: OX, mark: D6,
          shade: (v) => floorShade.get(v) ?? v,
          deepShade: (v) => floorShadeDeep.get(v) ?? floorShade.get(v) ?? v,
        },
        sand: { D3, D4, D5, D6 },
        isFree: (x, y) => { const v = c[y * RW + x]; return sandSet.has(v) || (v >= H0 && v <= H3) || (v >= R0 && v <= S1); },
        shade: (v) => sandShade.get(v) ?? v,
        deepShade: (v) => sandShadeDeep.get(v) ?? sandShade.get(v) ?? v,
        wallShade: (v) => wallShade.get(v) ?? v,
      });
      for (let y = 0; y < RH; y++) r.set(c.subarray(y * RW, (y + 1) * RW), (RH - 1 - y) * RW);
      return { stamps: placed.length, oasis, darkFields, walls: ws };
    },
    landmarks: {
      pack: 'assets/sprites/classic_s6-landmarks',
      spritePrefix: 'v8p_lm_',
      rules: {
        s6_radar_bastion: { on: [SAND, HARDPAN, REG] },
        s6_watchtower: { on: [SAND, HARDPAN, REG] },
        s6_obelisk: { on: [SAND, HARDPAN] },
        s6_supply_dump: { on: [SAND, HARDPAN] },
        s6_wreck: { on: [SAND, HARDPAN] },
        s6_tents: { on: [SAND, GRASS, HARDPAN] },
        s6_well: { on: [SAND, GRASS] },
        // w3b: 4 PixelLab desert set-pieces (tools/artgen/pixellab_w3b_terrain_polish.mjs --build).
        s6_rock_arch: { on: [SAND, HARDPAN, REG] },
        s6_hoodoos: { on: [SAND, HARDPAN, REG] },
        s6_temple_ruin: { on: [SAND, HARDPAN] },
        s6_palm_grove: { on: [SAND, GRASS] },
      },
      spawns: { file: 'src/content/classic/classicStages6to10.ts', from: 'function buildStage6Events', to: 'function buildStage7Events' },
    },
  };
}
