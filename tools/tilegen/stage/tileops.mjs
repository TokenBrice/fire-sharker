// Per-tile clean-up passes on 16 x 16 palette-code tiles (plan G1: PixelLab sea, sand and canopy carry too much
// 1-2 px micro-contrast). Factories take the stage's codes so any stage config can reuse them.
export const at = (x, y) => (y << 4) | x;
export const inT = (x, y) => x >= 0 && y >= 0 && x < 16 && y < 16;

/** Chebyshev distance (capped) from each pixel to the nearest pixel failing `keep`. */
export function distTo(t, keep, cap = 4) {
  const d = new Uint8Array(256);
  for (let p = 0; p < 256; p++) {
    let best = cap;
    const x = p & 15, y = p >> 4;
    for (let r = 0; r < best; r++) {
      let hit = false;
      for (let dy = -r; dy <= r && !hit; dy++) for (let dx = -r; dx <= r && !hit; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || !inT(x + dx, y + dy)) continue;
        if (!keep(t[at(x + dx, y + dy)])) hit = true;
      }
      if (hit) { best = r; break; }
    }
    d[p] = best;
  }
  return d;
}

/** 8-connected components of pixels matching `is`; returns arrays of pixel indices. */
export function components(t, is) {
  const seen = new Uint8Array(256);
  const out = [];
  for (let p = 0; p < 256; p++) {
    if (seen[p] || !is(t[p])) continue;
    const comp = [];
    const stack = [p];
    seen[p] = 1;
    while (stack.length) {
      const q = stack.pop();
      comp.push(q);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = (q & 15) + dx, y = (q >> 4) + dy;
        if (!inT(x, y)) continue;
        const n = at(x, y);
        if (!seen[n] && is(t[n])) { seen[n] = 1; stack.push(n); }
      }
    }
    out.push(comp);
  }
  return out;
}

/**
 * Calm sand: merge the light step into the body (`light` -> `body`) and drop specks of <= 2 px of other sand tones,
 * both only `keep`+ px inside the sand (`isSand`: every sand tone incl. the dark rim).
 */
export function makeFlattenSand({ isSand, light, body }) {
  return (t, keep = 2) => {
    const d = distTo(t, isSand);
    const out = t.slice();
    for (let p = 0; p < 256; p++) if (d[p] >= keep && t[p] === light) out[p] = body;
    for (const comp of components(out, (c) => c !== body && isSand(c))) {
      if (comp.length > 2 || comp.some((p) => d[p] < keep)) continue;
      for (const p of comp) out[p] = body;
    }
    return out;
  };
}

/**
 * Calm, deep canopy: remap canopy tones (`map`: code -> code, e.g. 7 tones -> 4) so the crowns read as one dark
 * mass, then a 3 x 3 majority pass over canopy pixels not touching other ground (wrapping for full tiles) so 1 px
 * specks join their clump.
 */
export function makeFlattenCanopy({ map, isCanopy }) {
  return (t0, wrap = false) => {
    const t = t0.map((c) => map.get(c) ?? c);
    const out = t.slice();
    const px = (x, y) => (wrap ? t[at((x + 16) & 15, (y + 16) & 15)] : t[at(Math.max(0, Math.min(15, x)), Math.max(0, Math.min(15, y)))]);
    for (let p = 0; p < 256; p++) {
      if (!isCanopy(t[p])) continue;
      const x = p & 15, y = p >> 4;
      const n = new Map();
      let other = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const c = px(x + dx, y + dy); other ||= !isCanopy(c); n.set(c, (n.get(c) ?? 0) + 1); }
      if (other || n.get(t[p]) > 2) continue;
      let best = t[p], bn = 0;
      for (const [c, k] of [...n].sort((a, b) => a[0] - b[0])) if (k > bn) { bn = k; best = c; }
      out[p] = best;
    }
    return out;
  };
}

/** Recolour connected regions of `from` with at least `min` px to `to` (e.g. a Wang set's meadow painted in a canopy tone). */
export const regionsTo = ({ from, to, min }) => (t) => {
  const out = t.slice();
  for (const comp of components(t, (c) => c === from)) if (comp.length >= min) for (const p of comp) out[p] = to;
  return out;
};
