// Coded exact-geometry tiles (plan G1: code only where geometry must be exact), first made for Classic Stage 2:
// asphalt runway with kerb + edge line and markings, concrete apron slabs, kerbed concrete-on-grass, and harbour
// quay walls with a hard cast shadow on the water. 16 x 16 palette-code tiles; corner masks use NW=1 NE=2 SW=4 SE=8.
// Geometry is the quadrant rule (a pixel takes the material of its nearest corner) with rounded convex/concave
// corners at the tile centre, so edges meet at tile-edge midpoints and continue across tiles.
// Every generator takes `c`, the stage's paving codes (palette codes, light from the top-left):
//   slab, joint (concrete + joint/stain)   asphalt, patch, paint (runway surface, darker patch, white markings)
//   shoulder (dark asphalt verge)          kerbLit, kerbDark (lit north/west kerb, shaded south/east kerb)
//   lip, face, wall (quay: lit lip, wall face, black wall foot)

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

/**
 * Chebyshev distance (px, 1 = touching, 99 = none) from (x, y) to the nearest pixel within `max` where `up(x, y)` is
 * false, plus the offset it lies at (ties go to the south-east). `up` must accept coordinates `max` px outside the tile.
 */
export function edgeDist(up, x, y, max) {
  let best = 99;
  let sx = 0;
  let sy = 0;
  for (let dy = -max; dy <= max; dy++) {
    for (let dx = -max; dx <= max; dx++) {
      if (up(x + dx, y + dy)) continue;
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      if (d < best || (d === best && dx + dy > sx + sy)) { best = d; sx = dx; sy = dy; }
    }
  }
  return { d: best, sx, sy };
}

const edgeInfo = (mask, x, y, max) => edgeDist((px, py) => quadUpper(mask, px, py), x, y, max);

const tile = () => new Uint8Array(T * T);

/** Pale concrete slab; `jw`/`jn` draw a joint on the tile's west/north edge (32 px panels use every other one). */
export function concreteSlab(c, variant = 0, jw = false, jn = false) {
  const t = tile().fill(c.slab);
  for (let i = 0; i < T; i++) { if (jn) t[i] = c.joint; if (jw) t[i * T] = c.joint; }
  const stains = [[], [[5, 9], [6, 9], [6, 10], [11, 4]], [[10, 11], [11, 11], [10, 12], [3, 5]]][variant] ?? [];
  for (const [x, y] of stains) t[y * T + x] = c.joint;
  return t;
}

/** Plain asphalt with a few darker patches; `mark` adds runway markings ('dash' centre line, 'keys' threshold). */
export function asphalt(c, mark = 'none') {
  const t = tile().fill(c.asphalt);
  for (const [x, y] of [[3, 4], [4, 4], [12, 11], [12, 12]]) t[y * T + x] = c.patch;
  if (mark === 'dash') for (let y = 3; y < 13; y++) { t[y * T + 7] = c.paint; t[y * T + 8] = c.paint; }
  if (mark === 'keys') for (let y = 2; y < 14; y++) for (let x = 1; x < T; x += 4) { t[y * T + x] = c.paint; t[y * T + x + 1] = c.paint; }
  return t;
}

/** Grass(lower) / asphalt(upper): dark shoulder, asphalt, white edge line 3 px in. */
export function grassTarmac(c, mask, grass) {
  const t = grass.slice();
  const flat = asphalt(c);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    if (!quadUpper(mask, x, y)) continue;
    const { d } = edgeInfo(mask, x, y, 3);
    t[y * T + x] = d === 1 ? c.shoulder : d === 3 ? c.paint : flat[y * T + x];
  }
  return t;
}

/** Grass(lower) / paving(upper): raised slab with a lit kerb facing north/west, dark kerb facing south/east, and a
 *  1 px shadow on the grass below-right. `grassShadow` maps a grass code to its shadow code. */
export function grassConcrete(c, mask, grass, grassShadow) {
  const t = grass.slice();
  const slab = concreteSlab(c);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const p = y * T + x;
    if (quadUpper(mask, x, y)) {
      const { d, sx, sy } = edgeInfo(mask, x, y, 1);
      t[p] = d === 1 ? (sx + sy > 0 ? c.kerbDark : c.kerbLit) : slab[p];
    } else if (quadUpper(mask, x - 1, y - 1) || quadUpper(mask, x - 2, y - 2)) {
      t[p] = grassShadow(t[p]);
    }
  }
  return t;
}

/**
 * Deep water(lower) / quay concrete(upper). Paving edges facing north/west get a lit lip; edges facing south/east
 * show the wall face then the black wall foot. Water within 5 px down-right of the quay is in hard shadow (sea code
 * DEEP_SH); water touching the quay outside the shadow gets the animated lap line (LAP); other water is plain DEEP.
 */
export function seaQuay(c, mask, code) {
  const t = tile().fill(code.DEEP);
  const slab = concreteSlab(c);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const p = y * T + x;
    if (quadUpper(mask, x, y)) {
      const { d, sx, sy } = edgeInfo(mask, x, y, 2);
      if (d === 1 && sx + sy > 0) t[p] = c.wall;
      else if (d === 2 && sx + sy > 0 && (sx === 0 || sy === 0)) t[p] = c.face;
      else if (d === 1) t[p] = c.lip;
      else t[p] = slab[p];
      continue;
    }
    let shade = false;
    for (let k = 1; k <= 5 && !shade; k++) shade = quadUpper(mask, x - k, y - k) || (k <= 3 && (quadUpper(mask, x - k, y) || quadUpper(mask, x, y - k)));
    if (shade) { t[p] = code.DEEP_SH; continue; }
    const touch = quadUpper(mask, x + 1, y) || quadUpper(mask, x - 1, y) || quadUpper(mask, x, y + 1) || quadUpper(mask, x, y - 1);
    if (touch) t[p] = code.LAP;
  }
  return t;
}
