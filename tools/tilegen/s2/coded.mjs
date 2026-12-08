// Coded exact-geometry tiles for the Classic Stage 2 tileset (plan G1: code only where geometry must be exact):
// asphalt runway with kerb + edge line and markings, concrete apron slabs, kerbed concrete-on-grass, and harbour
// quay walls with a hard cast shadow on the water. 16 x 16 palette-code tiles; corner masks use NW=1 NE=2 SW=4 SE=8.
// Geometry is the quadrant rule (a pixel takes the material of its nearest corner) with rounded convex/concave
// corners at the tile centre, so edges meet at tile-edge midpoints and continue across tiles.
import { G, K, S } from '../palette.mjs';

export const T = 16;
const BIT = [[1, 2], [4, 8]]; // [qy][qx]

/** Upper material at tile pixel (x, y); coordinates may be up to 7 px outside the tile (no rounding there). */
export function quadUpper(mask, x, y, r = 3) {
  const qx = x < 8 ? 0 : 1;
  const qy = y < 8 ? 0 : 1;
  const up = (mask & BIT[qy][qx]) !== 0;
  if (x < 0 || y < 0 || x >= T || y >= T) return up;
  const dx = qx ? x + 0.5 - 8 : 8 - (x + 0.5);
  const dy = qy ? y + 0.5 - 8 : 8 - (y + 0.5);
  if (dx >= r || dy >= r) return up;
  const hUp = (mask & BIT[qy][1 - qx]) !== 0;
  const vUp = (mask & BIT[1 - qy][qx]) !== 0;
  const dUp = (mask & BIT[1 - qy][1 - qx]) !== 0;
  const outside = Math.hypot(r - dx, r - dy) > r;
  if (up && !hUp && !vUp && outside) return false;
  if (!up && hUp && vUp && dUp && outside) return true;
  return up;
}

/** Distance (px, 1 = touching) from an upper pixel to the nearest lower pixel within `max`, plus the side it lies on. */
function edgeInfo(mask, x, y, max) {
  let best = 99;
  let sx = 0;
  let sy = 0;
  for (let dy = -max; dy <= max; dy++) {
    for (let dx = -max; dx <= max; dx++) {
      if (quadUpper(mask, x + dx, y + dy)) continue;
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      if (d < best || (d === best && dx + dy > sx + sy)) { best = d; sx = dx; sy = dy; }
    }
  }
  return { d: best, sx, sy };
}

const tile = () => new Uint8Array(T * T);

/** Pale concrete slab G10; `jw`/`jn` draw a G11 joint on the tile's west/north edge (32 px panels use every other one). */
export function concreteSlab(variant = 0, jw = false, jn = false) {
  const t = tile().fill(G[10]);
  for (let i = 0; i < T; i++) { if (jn) t[i] = G[11]; if (jw) t[i * T] = G[11]; }
  const stains = [[], [[5, 9], [6, 9], [6, 10], [11, 4]], [[10, 11], [11, 11], [10, 12], [3, 5]]][variant] ?? [];
  for (const [x, y] of stains) t[y * T + x] = G[11];
  return t;
}

/** Plain asphalt (G7) with a few darker patches; `mark` adds runway markings in G9. */
export function asphalt(mark = 'none') {
  const t = tile().fill(G[7]);
  for (const [x, y] of [[3, 4], [4, 4], [12, 11], [12, 12]]) t[y * T + x] = G[6];
  if (mark === 'dash') for (let y = 3; y < 13; y++) { t[y * T + 7] = G[9]; t[y * T + 8] = G[9]; }
  if (mark === 'keys') for (let y = 2; y < 14; y++) for (let x = 1; x < T; x += 4) { t[y * T + x] = G[9]; t[y * T + x + 1] = G[9]; }
  return t;
}

/** Grass(lower) / asphalt(upper): dark shoulder, asphalt, white edge line 3 px in. */
export function grassTarmac(mask, grass) {
  const t = grass.slice();
  const flat = asphalt();
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    if (!quadUpper(mask, x, y)) continue;
    const { d } = edgeInfo(mask, x, y, 3);
    t[y * T + x] = d === 1 ? G[6] : d === 3 ? G[9] : flat[y * T + x];
  }
  return t;
}

/** Grass(lower) / paving(upper): raised slab with a lit kerb facing north/west, dark kerb facing south/east, and a
 *  1 px shadow on the grass below-right. `grassShadow` maps a grass code to its shadow code. */
export function grassConcrete(mask, grass, grassShadow) {
  const t = grass.slice();
  const slab = concreteSlab();
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const p = y * T + x;
    if (quadUpper(mask, x, y)) {
      const { d, sx, sy } = edgeInfo(mask, x, y, 1);
      t[p] = d === 1 ? (sx + sy > 0 ? G[7] : G[9]) : slab[p];
    } else if (quadUpper(mask, x - 1, y - 1) || quadUpper(mask, x - 2, y - 2)) {
      t[p] = grassShadow(t[p]);
    }
  }
  return t;
}

/** Sea shadow ramp: two steps down. */
export const SEA_SHADOW = (c) => (c >= S[2] && c <= S[8] ? c - 2 : c === S[1] || c === S[0] ? S[0] : c);

/**
 * Deep water(lower) / quay concrete(upper). Paving edges facing north/west get a lit lip (G9); edges facing
 * south/east show the wall face (G6 then K). Water within 5 px down-right of the quay is in hard shadow; water touching
 * the quay outside the shadow gets a lap line (frame-dependent: S6 / S7 / S6 / S5 for frames 0..3).
 */
export function seaQuay(mask, water, frame = 0) {
  const t = water.slice();
  const slab = concreteSlab();
  const lap = [S[6], S[7], S[6], S[5]][frame & 3];
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const p = y * T + x;
    if (quadUpper(mask, x, y)) {
      const { d, sx, sy } = edgeInfo(mask, x, y, 2);
      if (d === 1 && sx + sy > 0) t[p] = K;
      else if (d === 2 && sx + sy > 0 && (sx === 0 || sy === 0)) t[p] = G[6];
      else if (d === 1) t[p] = G[9];
      else t[p] = slab[p];
      continue;
    }
    let shade = false;
    for (let k = 1; k <= 5 && !shade; k++) shade = quadUpper(mask, x - k, y - k) || (k <= 3 && (quadUpper(mask, x - k, y) || quadUpper(mask, x, y - k)));
    if (shade) { t[p] = SEA_SHADOW(t[p]); continue; }
    const touch = quadUpper(mask, x + 1, y) || quadUpper(mask, x - 1, y) || quadUpper(mask, x, y + 1) || quadUpper(mask, x, y - 1);
    if (touch) t[p] = lap;
  }
  return t;
}
