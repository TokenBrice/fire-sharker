// Classic Stage 2 visual lattice: the 20 x 256 semantic grid (13.5 x 16 px cells) resampled to a 16 px vertex lattice
// (geometry.ts), smoothed, given visual-only materials (beach belt, quays, runway, verges, glades, clearings) under rules that
// keep every tile to one allowed material pair, then pinned until each semantic cell centre shows its water/solid class.
// The semantic grid is read from src/content/classic/classicTilemaps.ts and never modified.
import { readFileSync } from 'node:fs';
import { LATTICE_COLS, MAT, ORIGIN_X, ORIGIN_Y, TILE } from '../../../src/render/terrain/pilotS2/geometry.ts';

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

// Semantic kinds: 0 deep, 1 shallow, 3 grass, 4 forest, 9/10 tarmac. Anything else reads as grass.
const K_DEEP = 0;
const K_GRASS = 3;
const K_FOREST = 4;
const isTarmacKind = (k) => k === 9 || k === 10;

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

/** Disc-weighted mode of the semantic kinds around each vertex (water gets a small bonus so narrow canals survive). */
export function smoothKinds(sem, R = 12) {
  const lat = new KindLattice(sem.length);
  const samples = [];
  for (let dy = -R; dy <= R; dy += 2) for (let dx = -R; dx <= R; dx += 2) {
    const d = Math.hypot(dx, dy);
    if (d <= R) samples.push([dx, dy, 1 - (0.5 * d) / R]);
  }
  for (let j = -1; j < lat.rows - 1; j++) for (let i = 0; i < LATTICE_COLS; i++) {
    const x = TILE * i + ORIGIN_X, y = TILE * j + ORIGIN_Y;
    const w = new Map();
    for (const [dx, dy, s] of samples) {
      const k = semAt(sem, Math.max(0, Math.min(FIELD_W - 1, x + dx)), y + dy);
      const key = semIsWater(k) ? K_DEEP : isTarmacKind(k) ? 9 : k === K_FOREST ? K_FOREST : K_GRASS;
      w.set(key, (w.get(key) ?? 0) + s * (key === K_DEEP ? 1.12 : 1));
    }
    let best = K_GRASS;
    let bw = -1;
    for (const [key, v] of [...w].sort((a, b) => a[0] - b[0])) if (v > bw) { bw = v; best = key; }
    lat.set(i, j, best);
  }
  return lat;
}

/** Vertex rows (j) of the harbour: land touching water becomes quay concrete instead of beach. */
export const HARBOUR_FROM_J = 196;
/** Runway (asphalt) vertex columns and rows; columns either side are grass verges. */
export const RUNWAY = { i0: 7, i1: 10, j0: 200, j1: 216 };
/** Rows of the concrete pier between the two harbour canals. */
const PIER_J = [219, 233];

/**
 * Semantic tarmac away from the runway is drawn as a base, not one grey slab: concrete for quays (within 2 vertices
 * of water), the pier, the aprons flanking the runway and lots on a 3-vertex block grid; grass with tree clumps elsewhere.
 */
function harbourGround(i, j, wd) {
  if (j < HARBOUR_FROM_J) return MAT.CONCRETE; // the small outpost pads early in the stage
  if (wd <= 2 || (j >= PIER_J[0] && j <= PIER_J[1])) return MAT.CONCRETE;
  if (j >= RUNWAY.j0 - 2 && j <= RUNWAY.j1 + 2 && i >= RUNWAY.i0 - 2 && i <= RUNWAY.i1 + 2) return MAT.CONCRETE;
  if (hash(Math.floor(i / 3), Math.floor((j + 1) / 3), 9) < 0.3) return MAT.CONCRETE;
  return valueNoise(i, j, 3, 15) < 0.35 ? MAT.FOREST : MAT.GRASS; // tree clumps in the grass lots
}

const ALLOWED = (() => {
  const A = new Set();
  const add = (a, b) => { A.add(a * 8 + b); A.add(b * 8 + a); };
  for (let m = 0; m < 7; m++) add(m, m);
  add(MAT.DEEP, MAT.SAND); add(MAT.SAND, MAT.GRASS); add(MAT.GRASS, MAT.FOREST); add(MAT.GRASS, MAT.DIRT);
  add(MAT.GRASS, MAT.TARMAC); add(MAT.GRASS, MAT.CONCRETE); add(MAT.DEEP, MAT.CONCRETE);
  return A;
})();
export const pairAllowed = (a, b) => ALLOWED.has(a * 8 + b);

/** Visual materials from the kind lattice. Water stays water and land stays land; every tile ends up on one pair. */
export function deriveMaterials(kinds) {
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
    let v;
    if (semIsWater(k)) v = MAT.DEEP;
    else {
      const wd = wdist(i, j);
      const inRunway = j >= RUNWAY.j0 - 1 && j <= RUNWAY.j1 + 1 && i >= RUNWAY.i0 - 1 && i <= RUNWAY.i1 + 1;
      if (wd === 1) v = j >= HARBOUR_FROM_J ? MAT.CONCRETE : MAT.SAND;
      else if (isTarmacKind(k)) v = inRunway ? (i >= RUNWAY.i0 && i <= RUNWAY.i1 && j >= RUNWAY.j0 && j <= RUNWAY.j1 ? MAT.TARMAC : MAT.GRASS) : harbourGround(i, j, wd);
      // big forests get meadow glades (2 x 2 vertex blocks) so the canopy has macro shape, not one textured slab
      else if (k === K_FOREST) v = wd > 2 && valueNoise(i, j, 5, 13) < 0.3 ? MAT.GRASS : MAT.FOREST;
      else {
        v = MAT.GRASS;
        if (wd === 2 && j < HARBOUR_FROM_J && hash(i, j, 7) < 0.35) v = MAT.SAND;
        // open meadow gets sparse copses (single forest vertices) and bright clearings (2 x 2 vertex blocks), mostly
        // pale sand with some dirt: the light masses give the meadow macro contrast without adding fine texture
        else if (wd > 2 && hash(i, j, 11) < 0.025) v = MAT.FOREST;
        else if (wd > 2 && j < HARBOUR_FROM_J && hash(i >> 1, j >> 1, 12) < 0.15) v = hash(i >> 1, j >> 1, 14) < 0.3 ? MAT.DIRT : MAT.SAND;
      }
    }
    m[at(i, j)] = v;
  }
  // Repair disallowed neighbours (Chebyshev 1 = sharing a tile) until stable. Changes never cross water/land.
  const demote = { [MAT.FOREST]: MAT.GRASS, [MAT.DIRT]: MAT.GRASS, [MAT.TARMAC]: MAT.GRASS };
  for (let pass = 0; pass < 20; pass++) {
    let changed = 0;
    for (let j = -1; j < rows - 1; j++) for (let i = 0; i < LATTICE_COLS; i++) {
      const a = m[at(i, j)];
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || ii >= LATTICE_COLS || jj < -1 || jj >= rows - 1) continue;
        const b = m[at(ii, jj)];
        if (pairAllowed(a, b)) continue;
        let to = demote[a];
        if (to === undefined && a === MAT.SAND && b === MAT.CONCRETE) to = MAT.CONCRETE;
        if (to === undefined && a === MAT.GRASS && b === MAT.DEEP) to = MAT.SAND;
        if (to !== undefined && to !== a) { m[at(i, j)] = to; changed++; }
      }
    }
    if (!changed) break;
  }
  return { rows, m, get: (i, j) => m[at(Math.max(0, Math.min(LATTICE_COLS - 1, i)), Math.max(-1, Math.min(rows - 2, j)))] };
}
