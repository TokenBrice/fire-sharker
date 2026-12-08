// Classic Stage 2 visual map: the 20 x 256 semantic grid (13.5 x 16 px cells) resampled onto an 8 px material lattice,
// smoothed so coasts and forest edges curve, then pinned so every semantic cell centre keeps its water/solid class.
// The semantic grid itself is read from src/content/classic/classicTilemaps.ts and never modified.
import { readFileSync } from 'node:fs';
import {
  CELL, LATTICE_COLS, MAP_COLS, MAT, ORIGIN_X, ORIGIN_Y, cellCorners, isWaterMaterial, locatePixel, topMaterialAt,
} from '../../src/render/terrain/pilotS2/geometry.ts';
import { hash } from './motifs.mjs';

export const SEM_COLS = 20;
export const SEM_ROW_H = 16;
export const FIELD_W = 270;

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

const KIND_TO_MAT = { 0: MAT.DEEP, 1: MAT.SHALLOW, 2: MAT.SAND, 3: MAT.GRASS, 4: MAT.FOREST, 9: MAT.TARMAC, 10: MAT.TARMAC, 22: MAT.DIRT };
export const kindToMat = (k) => KIND_TO_MAT[k] ?? MAT.GRASS;

export function semAt(sem, x, worldY) {
  const r = Math.max(0, Math.min(sem.length - 1, Math.floor(worldY / SEM_ROW_H)));
  const c = Math.max(0, Math.min(SEM_COLS - 1, Math.floor((x * SEM_COLS) / FIELD_W)));
  return sem[r][c];
}

export class Lattice {
  constructor(rows) {
    this.cellRows = rows * 2 + 1; // cell rows j = -1 .. 2*rows - 1
    this.latRows = this.cellRows + 1; // lattice rows j = -1 .. 2*rows
    this.v = new Uint8Array(LATTICE_COLS * this.latRows);
  }
  get(i, j) {
    const ii = Math.max(0, Math.min(LATTICE_COLS - 1, i));
    const jj = Math.max(0, Math.min(this.latRows - 1, j + 1));
    return this.v[jj * LATTICE_COLS + ii];
  }
  set(i, j, m) { this.v[(j + 1) * LATTICE_COLS + i] = m; }
  corners(i, j) { return cellCorners((a, b) => this.get(a, b), i, j); }
  /** Visible material at logical (x, stage-local worldY). */
  topAt(x, worldY) {
    const { i, j, lx, ly } = locatePixel(x, worldY);
    return topMaterialAt(this.corners(i, j), i, j, lx, ly, this.cellRows);
  }
  forEach(fn) { for (let j = -1; j < this.latRows - 1; j++) for (let i = 0; i < LATTICE_COLS; i++) fn(i, j); }
}

/**
 * Disc-kernel mode filter on the semantic grid: each lattice point takes the material covering most of a disc of
 * radius R around it (water gets a small bonus so one-column canals survive). Turns the 13.5 x 16 px staircase into
 * diagonal and curved boundaries before the marching-squares tiles round them further.
 */
function discMode(lat, sem, R) {
  const samples = [];
  for (let dy = -R; dy <= R; dy += 2) for (let dx = -R; dx <= R; dx += 2) {
    const d = Math.hypot(dx, dy);
    if (d <= R) samples.push([dx, dy, 1 - (0.5 * d) / R]);
  }
  lat.forEach((i, j) => {
    const x = CELL * i + ORIGIN_X, y = CELL * j + ORIGIN_Y;
    const w = new Float64Array(8);
    for (const [dx, dy, k] of samples) w[kindToMat(semAt(sem, Math.max(0, Math.min(FIELD_W - 1, x + dx)), y + dy))] += k;
    w[MAT.DEEP] *= 1.12;
    w[MAT.SHALLOW] *= 1.12;
    let best = 0;
    for (let m = 1; m < 8; m++) if (w[m] > w[best]) best = m;
    lat.set(i, j, best);
  });
}

function minWaterDist(lat, i, j, r) {
  let best = 99;
  for (let dj = -r; dj <= r; dj++) {
    for (let di = -r; di <= r; di++) {
      if (isWaterMaterial(lat.get(i + di, j + dj))) best = Math.min(best, Math.max(Math.abs(di), Math.abs(dj)));
    }
  }
  return best;
}

/** Semantic cell centres in logical px (x, worldY) with their kind. */
export function semanticCentres(sem) {
  const out = [];
  for (let r = 0; r < sem.length; r++) {
    for (let c = 0; c < SEM_COLS; c++) out.push({ r, c, x: (c + 0.5) * (FIELD_W / SEM_COLS), y: r * SEM_ROW_H + SEM_ROW_H / 2, kind: sem[r][c] });
  }
  return out;
}

/**
 * Find semantic centres whose visible water/solid class is wrong in `shown` and force, in `base`, the two lattice
 * corners on the centre's side of its cell to the semantic material. Returns the number of fixes.
 */
function pinCentres(shown, base, sem) {
  let fixes = 0;
  for (const ce of semanticCentres(sem)) {
    const m = kindToMat(ce.kind);
    if (isWaterMaterial(shown.topAt(ce.x, ce.y)) === isWaterMaterial(m)) continue;
    const { i, j, lx } = locatePixel(ce.x, ce.y);
    const side = lx + 0.5 < 4 ? i : i + 1;
    base.set(side, j, m);
    base.set(side, j + 1, m);
    fixes++;
  }
  return fixes;
}

/** Centre x and half-width of the asphalt runway band through the tarmac areas (dash decor sits on cell 17). */
export const RUNWAY_X = 139;
const RUNWAY_HALF_W = 28;

/** A gently meandering dirt track (logical x as a function of worldY). */
const trackX = (y) => 140 + 62 * Math.sin(y / 170) + 24 * Math.sin(y / 61 + 1.3);

/** Visual-only materials on top of the smoothed lattice (water/solid class unchanged). */
function derive(base) {
  const lat = new Lattice((base.cellRows - 1) / 2);
  lat.v = base.v.slice();
  base.forEach((i, j) => {
    const m = base.get(i, j);
    if (isWaterMaterial(m)) return;
    const wd = minWaterDist(base, i, j, 3);
    if (m === MAT.TARMAC) {
      // light concrete aprons, except one dark asphalt runway band down the middle with grass verges
      const dx = Math.abs(CELL * i + ORIGIN_X - RUNWAY_X);
      if (dx > RUNWAY_HALF_W + 24) lat.set(i, j, MAT.CONCRETE);
      else if (dx > RUNWAY_HALF_W && wd > 1) lat.set(i, j, MAT.GRASS); // grass verge between runway and apron
      return;
    }
    if (wd <= 1 || (wd === 2 && m === MAT.GRASS && hash(i, j, 7) < 0.6)) { lat.set(i, j, MAT.SAND); return; }
    if (m === MAT.GRASS) {
      const y = CELL * j + ORIGIN_Y;
      if (Math.abs(CELL * i + ORIGIN_X - trackX(y)) < 9) lat.set(i, j, MAT.DIRT);
    }
  });
  return lat;
}

export function buildLattice(sem) {
  const base = new Lattice(sem.length);
  discMode(base, sem, 13);
  for (let pass = 0; pass < 12; pass++) {
    const lat = derive(base);
    if (pinCentres(lat, base, sem) === 0) return { lat, pinPasses: pass };
  }
  throw new Error('semantic centre pinning did not converge');
}

/** Agreement stats between the visual top material and the semantic grid. */
export function agreement(lat, sem) {
  let centreWS = 0;
  let centreSurface = 0;
  const centres = semanticCentres(sem);
  for (const ce of centres) {
    const top = lat.topAt(ce.x, ce.y);
    const semMat = kindToMat(ce.kind);
    if (isWaterMaterial(top) === isWaterMaterial(semMat)) centreWS++;
    if (top === semMat || (top === MAT.CONCRETE && semMat === MAT.TARMAC)) centreSurface++;
  }
  let area = 0;
  let total = 0;
  for (let y = 0; y < sem.length * SEM_ROW_H; y++) {
    for (let x = 0; x < FIELD_W; x++) {
      total++;
      if (isWaterMaterial(lat.topAt(x, y)) === isWaterMaterial(kindToMat(semAt(sem, x, y)))) area++;
    }
  }
  return { centres: centres.length, centreWaterSolid: centreWS / centres.length, centreSurface: centreSurface / centres.length, area: area / total };
}

export { MAP_COLS };
