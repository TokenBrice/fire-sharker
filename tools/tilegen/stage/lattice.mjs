// Stage visual lattice: a stage's 20-column semantic grid (13.5 x 16 px cells) resampled to the 16 px vertex lattice
// of geometry.ts, smoothed into semantic classes, given visual-only materials by the stage config (beach belts, quays,
// glades, clearings, ...) under rules that keep every tile to one allowed material pair, then pinned until each
// semantic cell centre shows its water/solid class. The semantic grid is read from classicTilemaps.ts, never modified.
import { readFileSync } from 'node:fs';
import { LATTICE_COLS, ORIGIN_X, ORIGIN_Y, TILE } from '../../../src/render/terrain/stageTiles/geometry.ts';

export const SEM_COLS = 20;
export const SEM_ROW_H = 16;
export const FIELD_W = 270;
const COL_W = FIELD_W / SEM_COLS;

/** Parse one stage's row strings out of CLASSIC_STAGE_ROW_DATA (tools never import the TS content graph). */
export function readSemanticGrid(tsPath, stage) {
  const src = readFileSync(tsPath, 'utf8');
  const start = src.indexOf('const CLASSIC_STAGE_ROW_DATA');
  const at = src.indexOf(`${stage}: [`, start);
  const end = src.indexOf(']', at);
  const rows = [];
  for (const m of src.slice(at, end).matchAll(/'([^']*)'/g)) {
    const s = m[1];
    const star = s.indexOf('*');
    const n = star > 0 ? Number(s.slice(0, star)) : 1;
    const body = star > 0 ? s.slice(star + 1) : s;
    if (body.length !== SEM_COLS) throw new Error(`bad row ${s}`);
    for (let k = 0; k < n; k++) rows.push([...body].map((ch) => ch.charCodeAt(0) - 97));
  }
  return rows; // rows[r][c], r = 0 at stage start (south)
}

/** Semantic water kinds (0 deep, 1 shallow) are the same in every Classic stage. */
export const semIsWater = (k) => k === 0 || k === 1;
export function semAt(sem, x, worldY) {
  const r = Math.max(0, Math.min(sem.length - 1, Math.floor(worldY / SEM_ROW_H)));
  const c = Math.max(0, Math.min(SEM_COLS - 1, Math.floor(x / COL_W)));
  return sem[r][c];
}
export function semanticCentres(sem) {
  const out = [];
  for (let r = 0; r < sem.length; r++) for (let c = 0; c < SEM_COLS; c++) out.push({ r, c, x: (c + 0.5) * COL_W, y: r * SEM_ROW_H + SEM_ROW_H / 2, kind: sem[r][c] });
  return out;
}

export function hash(i, j, salt = 0) {
  let h = (i * 374761393 + j * 668265263 + salt * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1): bilinear between hashed lattice points `cell` vertices apart (smoothstep weights). */
export function valueNoise(i, j, cell, salt) {
  const fi = i / cell, fj = j / cell;
  const i0 = Math.floor(fi), j0 = Math.floor(fj);
  const s = (t) => t * t * (3 - 2 * t);
  const u = s(fi - i0), v = s(fj - j0);
  const a = hash(i0, j0, salt), b = hash(i0 + 1, j0, salt), c = hash(i0, j0 + 1, salt), d = hash(i0 + 1, j0 + 1, salt);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Lattice of semantic kinds per vertex (i, j), j = -1 .. rows; vertex at x = 16i - 1, worldY = 16j + 8. */
export class KindLattice {
  constructor(rows) {
    this.rows = rows + 2; // j = -1 .. rows
    this.k = new Uint8Array(LATTICE_COLS * this.rows);
  }
  idx(i, j) { return (Math.max(-1, Math.min(this.rows - 2, j)) + 1) * LATTICE_COLS + Math.max(0, Math.min(LATTICE_COLS - 1, i)); }
  get(i, j) { return this.k[this.idx(i, j)]; }
  set(i, j, v) { this.k[this.idx(i, j)] = v; }
}

/**
 * Disc-weighted mode of the semantic classes around each vertex. `semantic.classOf(kind)` maps a semantic kind to its
 * class (a representative kind; water must map to `semantic.waterKind`, default 0); water gets a small bonus
 * (`waterBonus`, default 1.12) so narrow canals survive; ties go to the lowest class.
 */
export function smoothKinds(sem, semantic, R = 12) {
  const waterKind = semantic.waterKind ?? 0;
  const bonus = semantic.waterBonus ?? 1.12;
  // p3: opt-in per-stage smoothing radius and domain warp (defaults keep all existing stages byte-identical)
  const rad = semantic.smoothRadius ?? R;
  const warp = semantic.warp ?? null;
  const noWarpKind = semantic.noWarpKind ?? -1;
  // end p3
  const lat = new KindLattice(sem.length);
  const samples = [];
  for (let dy = -rad; dy <= rad; dy += 2) for (let dx = -rad; dx <= rad; dx += 2) {
    const d = Math.hypot(dx, dy);
    if (d <= rad) samples.push([dx, dy, 1 - (0.5 * d) / rad]);
  }
  for (let j = -1; j < lat.rows - 1; j++) for (let i = 0; i < LATTICE_COLS; i++) {
    const x = TILE * i + ORIGIN_X, y = TILE * j + ORIGIN_Y;
    // p3: optional smooth domain warp on non-pinned semantic kinds to break 90-degree cell staircases
    let wx = 0, wy = 0;
    if (warp) {
      const baseK = semAt(sem, Math.max(0, Math.min(FIELD_W - 1, x)), y);
      if (baseK !== noWarpKind) {
        wx = (valueNoise(x, y, warp.cell, warp.salt) - 0.5) * 2 * warp.amp;
        wy = (valueNoise(x, y, warp.cell, warp.salt + 17) - 0.5) * 2 * warp.amp;
      }
    }
    // end p3
    const w = new Map();
    for (const [dx, dy, s] of samples) {
      const sx = Math.max(0, Math.min(FIELD_W - 1, x + dx + wx));
      const sy = y + dy + wy;
      const k = semAt(sem, sx, sy);
      const key = semIsWater(k) ? waterKind : semantic.classOf(k);
      w.set(key, (w.get(key) ?? 0) + s * (key === waterKind ? bonus : 1));
    }
    let best = semantic.defaultClass;
    let bw = -1;
    for (const [key, v] of [...w].sort((a, b) => a[0] - b[0])) if (v > bw) { bw = v; best = key; }
    lat.set(i, j, best);
  }
  return lat;
}

export const pairKey = (a, b) => a * 64 + b;
/** Allowed same-tile material pairs: every material with itself plus each Wang transition pair (both ways). */
export function allowedPairs(materialCount, transitions) {
  const A = new Set();
  const add = (a, b) => { A.add(pairKey(a, b)); A.add(pairKey(b, a)); };
  for (let m = 0; m < materialCount; m++) add(m, m);
  for (const t of transitions) add(t.lo, t.up);
  return A;
}

/**
 * Visual materials from the kind lattice. Water stays `waterMaterial` and land gets `material(ctx)` with
 * ctx = { i, j, k (semantic kind or class), wd (Chebyshev vertex distance to water, 1..2, 9 = none within 2) }.
 * Then disallowed neighbours (Chebyshev 1 = sharing a tile) are repaired with `repair(a, b)` (new material for `a`,
 * or undefined) until stable. Repairs must never cross water/land.
 */
export function deriveMaterials(kinds, { waterMaterial, material, repair, allowed, materialCount }) {
  const { rows } = kinds;
  const m = new Uint8Array(kinds.k.length);
  const at = (i, j) => (j + 1) * LATTICE_COLS + i;
  const water = (i, j) => semIsWater(kinds.get(i, j));
  const wdist = (i, j) => {
    let best = 9;
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) if (water(i + di, j + dj)) best = Math.min(best, Math.max(Math.abs(di), Math.abs(dj)));
    return best;
  };
  for (let j = -1; j < rows - 1; j++) for (let i = 0; i < LATTICE_COLS; i++) {
    const k = kinds.get(i, j);
    m[at(i, j)] = semIsWater(k) ? waterMaterial : material({ i, j, k, wd: wdist(i, j) });
  }
  for (let pass = 0; pass < 20; pass++) {
    let changed = 0;
    for (let j = -1; j < rows - 1; j++) for (let i = 0; i < LATTICE_COLS; i++) {
      const a = m[at(i, j)];
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || ii >= LATTICE_COLS || jj < -1 || jj >= rows - 1) continue;
        const b = m[at(ii, jj)];
        if (allowed.has(pairKey(a, b))) continue;
        const to = repair(a, b);
        if (to !== undefined && to !== a) { m[at(i, j)] = to; changed++; }
      }
    }
    if (!changed) break;
  }
  const count = new Array(materialCount).fill(0);
  for (const v of m) count[v]++;
  return { rows, m, count, get: (i, j) => m[at(Math.max(0, Math.min(LATTICE_COLS - 1, i)), Math.max(-1, Math.min(rows - 2, j)))] };
}

// ── Reusable derived-material rules (call them from a config's `material(ctx)`) ───────────────────────────────────
/** Meadow glade inside a big forest: true where the vertex is `minWd`+ from water and the value noise is low. */
export const glade = ({ i, j, wd }, { minWd = 3, cell = 5, salt = 13, below = 0.3 } = {}) => wd >= minWd && valueNoise(i, j, cell, salt) < below;
/** Sparse single-vertex copse in open land. */
export const copse = ({ i, j, wd }, { minWd = 3, salt = 11, chance = 0.025 } = {}) => wd >= minWd && hash(i, j, salt) < chance;
/** 2 x 2-vertex clearing block: -1 outside one, else the block's pick hash in [0, 1) (choose its material by it). */
export const clearing = ({ i, j, wd }, { minWd = 3, salt = 12, chance = 0.15, pickSalt = 14 } = {}) =>
  wd >= minWd && hash(i >> 1, j >> 1, salt) < chance ? hash(i >> 1, j >> 1, pickSalt) : -1;
/** Ragged inner beach belt: true on vertices `wd` from water with probability `chance`. */
export const beachRag = ({ i, j, wd }, { at = 2, salt = 7, chance = 0.35 } = {}) => wd === at && hash(i, j, salt) < chance;
