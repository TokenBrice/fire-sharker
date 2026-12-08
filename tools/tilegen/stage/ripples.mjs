// f3: world-space ripple re-texturing for stage tile terrain (Classic Stages 1 and 3). The kits' base tiles carry the
// same few flecks in every 16 px tile, which reads as a rigid dot grid across open sand and rock. `reripple` flattens
// plain base tiles (the config says which, from the vertex materials) and redraws marks from a 64 px pattern whose
// marks never cross a tile edge, with a per-tile density from broad drift noise. Distinct interior tiles stay bounded
// (16 pattern slots x density levels), so the tileset budget holds.
import { hash, valueNoise } from './lattice.mjs';

const RIPPLE_P = 64; // pattern period (px): at most (64 / 16)^2 x levels distinct interior tiles per material
/**
 * Ripple marks of one 64 px pattern cell, each wholly inside its 16 px tile slot (so a tile's look depends only on its
 * slot and its own density level): [{ x, y, n, rank }] in raster coords (y = R, north up). A mark is a short lit dash
 * with its shadow one row down the screen and one px right (light from the top-left).
 */
export function rippleMarks(salt) {
  const marks = [];
  for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 4; tx++) {
    const n = 3 + Math.floor(hash(tx, ty, salt) * 3);
    for (let k = 0; k < n; k++) {
      const len = 2 + Math.floor(hash(tx * 7 + k, ty, salt + 1) * 4);
      const x = tx * 16 + 1 + Math.floor(hash(tx, ty * 5 + k, salt + 2) * (14 - len));
      const y = ty * 16 + 4 + Math.floor(hash(tx + k * 3, ty, salt + 3) * 11);
      if (marks.some((m) => Math.abs(m.y - y) < 3 && x < m.x + m.n + 2 && m.x < x + len + 2)) continue;
      marks.push({ x, y, n: len, rank: k, tx, ty });
    }
  }
  return marks;
}

/**
 * Re-ripple a material: every 16 px raster tile drawn from the kit's plain base tiles (only `codes`, a few flecks) is
 * flattened to `body`, then the 64 px pattern's marks of rank < the tile's quota are drawn (quota = levels[band] of a
 * broad diagonal drift noise: rippled drifts, calm flats between). Transition tiles keep their art.
 */
export function reripple(r, W, Hr, { isBase, body, lit, dark, codes, salt, levels, drift, diag = false }) {
  const marks = rippleMarks(salt);
  const quota = (ti, tj) => {
    const v = valueNoise(ti + tj * 0.6, tj - ti * 0.3, 5, salt + 9) * 0.8 + hash(ti, tj, salt + 8) * 0.2;
    return levels[Math.min(levels.length - 1, Math.floor(Math.max(0, v - drift + 0.5) * levels.length))];
  };
  let n = 0;
  for (let tj = 0; (tj + 1) * 16 <= Hr; tj++) for (let ti = 0; (ti + 1) * 16 <= W; ti++) {
    if (!isBase(ti, tj)) continue;
    let flecks = 0, base = true;
    for (let y = 0; y < 16 && base; y++) for (let x = 0; x < 16; x++) {
      const c = r[(tj * 16 + y) * W + ti * 16 + x];
      if (!codes.has(c)) { base = false; break; }
      if (c !== body) flecks++;
    }
    if (!base || flecks > 40) continue;
    for (let y = 0; y < 16; y++) r.fill(body, (tj * 16 + y) * W + ti * 16, (tj * 16 + y) * W + ti * 16 + 16);
    const q = quota(ti, tj), sx = (ti * 16) % RIPPLE_P / 16, sy = (tj * 16) % RIPPLE_P / 16;
    for (const m of marks) {
      if (m.rank >= q || m.tx !== sx || m.ty !== sy) continue;
      const X = ti * 16 + m.x - sx * 16, Y = tj * 16 + m.y - sy * 16;
      // sand: a lit dash over its shadow; rock (diag): a short fissure running down-right, its lit lip on the left
      if (diag) for (let k = 0; k < Math.min(4, m.n); k++) { r[(Y - k) * W + X + k] = dark; r[(Y - k) * W + X + k - 1] = lit; n += 2; }
      else for (let k = 0; k < m.n; k++) { r[Y * W + X + k] = lit; r[(Y - 1) * W + X + k + 1] = dark; n += 2; }
    }
  }
  return n;
}
