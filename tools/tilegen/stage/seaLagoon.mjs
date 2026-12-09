// Lagoon sea layers for the stage pipeline (first made for Classic Stage 3, the tropical archipelago; motifs from the
// k3 water style, tools/artgen/stages/classic_s3_water.mjs, which now imports them from here). A stage opts in with
// `water.layers: lagoonLayers(params)` in its config; Stage 2 never does, so its sea is unchanged.
//
// Same machinery as the Stage 2 sea (sea.mjs): the deep basket weave (`weaveA`), world-space 48 px pattern zones with
// 4 hashed variants and 4 frames, the foam reach codes and the lap table. What changes is what the zones hold and the
// coast pass that chooses them:
//   zone DEEP      the weave (unchanged)            zone DARK      the weave one step darker (trench patches)
//   zone SHELF     calm jade lagoon ripple           zone DEEP_SH   the weave two steps darker (drop-off shadow)
//   zone SHELF_SH  sandbar under shallow water       zone REEF      coral heads under shallow water
//   zones FOAM_EDGE / FOAM_FRINGE  foam dither over the pale lagoon strand colour
// Coast pass (`paintLagoonSea`): a lagoon shelf around every beach (scaled by island size), semantic shallow cells as
// lagoon, authored open-water shoals (one under every sea set-piece plus free shoals so no screen of open sea is
// empty), lit and dark drop-off lips (static codes), a hard drop-off shadow on the deep water to the lower-right, reefs
// and sandbars inside the shelves, trench patches, scalloped lapping surf and wet sand.
// Roles: the stage ramp's 20 sea colours (LAGOON_ROLES); H0-H2 alias L1-L3 so the generic tables keep working.
import { FOAM_STEPS, SEA_ZONE } from '../../../src/render/terrain/stageTiles/geometry.ts';
import { hash, valueNoise } from './lattice.mjs';
import { CODE, DARKER, distanceField, smoothCoast, weaveA } from './sea.mjs';

/** Sea ramp layout of a lagoon stage (assets/palettes/classic_s3.json `sea`, dark to light per group). */
export const LAGOON_ROLES = ['SH', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'L0', 'L1', 'L2', 'L3', 'L4', 'R0', 'R1', 'R2', 'R3', 'B0', 'B1', 'F0', 'F1'];
/** Roles bound to a 20-colour lagoon ramp, plus the generic shelf aliases H0-H2 (= L1-L3). */
export function lagoonRolesFromRamp(ramp) {
  const r = Object.fromEntries(LAGOON_ROLES.map((n, i) => [n, ramp[i]]));
  return { ...r, H0: r.L1, H1: r.L2, H2: r.L3 };
}

/** Default parameters (the k3 water style). Every key may be overridden per stage (`lagoonLayers({ ... })`). */
export const LAGOON_DEFAULTS = {
  pat: 48,
  ripple: { cells: 4, line: 0.9, keep: 0.75, warp: 1.6, wobble: [[0, 0], [1, 0], [1, 1], [0, 1]], dashCell: 12, dashRow: 6, dashRate: 0.42 },
  reef: { cell: 8, rMin: 1.6, rMax: 4.4, lobeRate: 0.65 },
  bar: { step: 7, sway: 1.5, waveLen: 24, rimLit: 'L3' }, // f3: rimLit = role of a sandbar's lit (up-left) rim
  coast: { shelfMin: 18, shelfSpan: 14, shelfAreaRef: 700, foamR: 3.4, anchorCell: 9, wetNear: 1.5, wetBand: 3.5, dropShadow: 3, reefInShelf: 0.6, barInShelf: 0.69, shallowWarp: 9, poolMax: 1600,
    edgePoolMax: 0, // f3: water pockets touching the field edge with fewer px than this are tide pools too (not surf)
    quayShadow: 0, foamMax: FOAM_STEPS - 1 }, // a2: opt-in hard-edge quay shadow/lap and tighter rock foam cap
  open: {
    fadeFrom: 26, fadeSpan: 18, darkT: 0.64, darkMin: 2400, darkClear: 22, reefT: 0.47, barT: 0.66,
    // authored shoals: one under each sea set-piece (radius = landmarkR x its half-diagonal), then free shoals in any
    // open-water gap longer than `every` px, alternating sides of the field
    landmarkR: 1.3, every: 280, freeR: [40, 64], landClear: 46, sides: [0.24, 0.76], lobe2: 0.45, lobeDist: 0.95,
    // f3: lit drop-off lip role on lagoon pixels farther than `lipFar` px from any beach (open-sea shoals), so a
    // submerged shoal's rim does not read as a surf line round an island (default: the island shelves' L3)
    lipLit: 'L3', lipFar: 1e9,
    extraShoals: null, // a2: optional authored [{ x, R, r, salt }] reef shoals (grow organic satellite lobes too)
    // p3: optional boss-corridor clear bands & seeded varied shoal silhouettes (defaults off -> Stage 2/8 identical)
    clearBands: null,
    variedShapes: false,
    // end p3
  },
};

const mod = (a, n) => ((a % n) + n) % n;
const merge = (a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, typeof a[k] === 'object' && !Array.isArray(a[k]) ? { ...a[k], ...(b?.[k] ?? {}) } : b?.[k] ?? a[k]]));

// ── 1. Pattern motifs (role per pixel, block-local x, y in [0, pat), y down the screen) ────────────────────────────

/** Value noise whose lattice wraps every pattern block (so blocks tile seamlessly). */
function periodicNoise(P, x, y, cell, salt) {
  const n = P / cell;
  const fi = x / cell, fj = y / cell;
  const i0 = Math.floor(fi), j0 = Math.floor(fj);
  const s = (t) => t * t * (3 - 2 * t);
  const u = s(fi - i0), v = s(fj - j0);
  const h = (i, j) => hash(mod(i, n), mod(j, n), salt);
  const a = h(i0, j0), b = h(i0 + 1, j0), c = h(i0, j0 + 1), d = h(i0 + 1, j0 + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Periodic Worley distances (F1, F2, F3) on a warped grid; only interior nodes depend on the variant. */
function rippleDist(prm, x, y, f, variant) {
  const { cells, wobble, warp } = prm.ripple;
  const P = prm.pat;
  const cs = P / cells;
  const sway = (t, k, amp, ph) => amp * Math.sin((2 * Math.PI * (k * t)) / P + ph);
  const xw = x + sway(y, 2, warp, 0.7) + sway(y, 3, warp * 0.5, 2.1);
  const yw = y + sway(x, 2, warp, 1.9) + sway(x, 1, warp * 0.6, 0.3);
  const ci = Math.floor(xw / cs), cj = Math.floor(yw / cs);
  const ds = [Infinity, Infinity, Infinity];
  for (let oj = -1; oj <= 1; oj++) for (let oi = -1; oi <= 1; oi++) {
    const gi = ci + oi, gj = cj + oj;
    const wi = mod(gi, cells), wj = mod(gj, cells);
    const inner = wi > 0 && wj > 0 && wi < cells - 1 && wj < cells - 1;
    const salt = inner ? 211 + variant * 13 : 211;
    const moves = hash(wi, wj, 303) < 0.5; // only half the nodes wobble: calm, no shimmer
    const [wx, wy] = moves ? wobble[f] : [0, 0];
    const sx = hash(wi, wj, 301) < 0.5 ? -1 : 1, sy = hash(wi, wj, 302) < 0.5 ? -1 : 1;
    const span = cs - 4;
    const px = gi * cs + 2 + hash(wi, wj, salt) * span + sx * wx;
    const py = gj * cs + 2 + hash(wi, wj, salt + 50) * span + sy * wy;
    const dd = Math.hypot((xw - px) * 0.85, (yw - py) * 1.15);
    if (dd < ds[0]) { ds[2] = ds[1]; ds[1] = ds[0]; ds[0] = dd; } else if (dd < ds[1]) { ds[2] = ds[1]; ds[1] = dd; } else if (dd < ds[2]) ds[2] = dd;
  }
  return ds;
}

/**
 * Calm lagoon: a faint caustic net one step darker than the jade body (L1 on L2), plus sparse pale ripple dashes (L3,
 * 2-5 px, with an L1 underline on their lower-right) on a staggered lattice. Half the net nodes wobble 1 px and half
 * the dashes slide 1 px sideways over the 4 frames: calm, no shimmer.
 */
export function lagoonRipple(x, y, f, variant, prm = LAGOON_DEFAULTS) {
  const P = prm.pat;
  const { dashCell: cw, dashRow: rh, dashRate } = prm.ripple;
  const dashAt = (xx, yy) => {
    const r = Math.floor(yy / rh);
    if (mod(yy, rh) !== 0) return false;
    const shift = mod(r, 2) * (cw / 2);
    const c = Math.floor((xx - shift) / cw);
    const wc = mod(c, P / cw), wr = mod(r, P / rh);
    const border = wc === 0 || wr === 0 || wc === P / cw - 1 || wr === P / rh - 1;
    const salt = border ? 700 : 700 + variant * 5;
    if (hash(wc, wr, salt) >= dashRate) return false;
    const len = 2 + Math.floor(hash(wc, wr, salt + 1) * 4);
    const slide = hash(wc, wr, salt + 2) < 0.5 ? [0, 1, 1, 0][f] : 0;
    const x0 = c * cw + shift + 2 + Math.floor(hash(wc, wr, salt + 3) * (cw - len - 3)) + slide;
    return xx >= x0 && xx < x0 + len;
  };
  if (dashAt(x, y)) return 'L3';
  if (dashAt(x - 1, y - 1)) return 'L1';
  const [a, b2] = rippleDist(prm, x + 0.5, y + 0.5, f, variant);
  if (b2 - a < prm.ripple.line) {
    const edge = x < 4 || y < 4 || x >= P - 4 || y >= P - 4;
    if (periodicNoise(P, x, y, 8, edge ? 401 : 401 + variant) <= prm.ripple.keep) return 'L1';
  }
  return 'L2';
}

/** Coral heads under shallow water. Static (frames identical); heads in border cells do not depend on the variant. */
export function coralMotif(x, y, _f, variant, prm = LAGOON_DEFAULTS) {
  const { cell, rMin, rMax, lobeRate } = prm.reef;
  const P = prm.pat;
  const n = P / cell;
  const ci = Math.floor(x / cell), cj = Math.floor(y / cell);
  let best = null, second = Infinity;
  for (let oj = -1; oj <= 1; oj++) for (let oi = -1; oi <= 1; oi++) {
    const gi = ci + oi, gj = cj + oj;
    const wi = mod(gi, n), wj = mod(gj, n);
    const border = wi === 0 || wj === 0 || wi === n - 1 || wj === n - 1;
    const salt = border ? 500 : 500 + variant * 7;
    if (hash(wi, wj, salt + 9) < 0.12) continue; // some cells empty: sand gaps
    const h = hash(wi, wj, salt + 3);
    const r = rMin + h * h * (rMax - rMin);
    const cx0 = gi * cell + hash(wi, wj, salt) * cell, cy0 = gj * cell + hash(wi, wj, salt + 1) * cell;
    const lobes = [[cx0, cy0, r]];
    const nl = hash(wi, wj, salt + 4) < lobeRate ? 1 + Math.floor(hash(wi, wj, salt + 6) * 2) : 0;
    for (let k = 0; k < nl; k++) {
      const ang = hash(wi, wj, salt + 5 + k * 11) * Math.PI * 2;
      lobes.push([cx0 + Math.cos(ang) * r * 0.95, cy0 + Math.sin(ang) * r * 0.95, r * (0.55 + 0.25 * hash(wi, wj, salt + 7 + k))]);
    }
    for (const [cx, cy, rr] of lobes) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      const q = Math.hypot(dx, dy) - rr;
      if (!best || q < best.q) { if (best) second = Math.min(second, best.q); best = { q, dx, dy, rr, big: r }; } else second = Math.min(second, q);
    }
  }
  const { q, dx, dy, rr, big } = best;
  if (q < 0) {
    if (second < 0 && Math.abs(q - second) < 0.7) return 'R0'; // crease where two heads meet
    const lit = -(dx + dy) / (rr * 1.414);
    if (big > 2.6 && Math.abs(q + rr * 0.5) < 0.5 && lit < 0.2) return 'R1'; // brain-coral ridge on the shadow side
    if (lit > 0.5 && q < -0.4) return 'R3';
    if (lit > -0.1) return 'R2';
    if (q > -1.1) return 'R0';
    return 'R1';
  }
  // floor: dark gap, deepened by the head's shadow on its lower-right, pale sand where no head is near
  if (q < 1.8 && dx + dy > 0) return 'SH';
  if (q > 2.6) return periodicNoise(P, x, y, 12, 610) > 0.5 ? 'L1' : 'R0';
  return 'R0';
}

/** Sandbar under shallow water: pale B0 body with sparse broken B1 ripple lines (slow sway). Static. */
export function sandbarMotif(x, y, _f, _v, prm = LAGOON_DEFAULTS) {
  const { step, sway, waveLen } = prm.bar;
  const yy = y + Math.round(sway * Math.sin((2 * Math.PI * x) / waveLen) + sway * 0.6 * Math.sin((2 * Math.PI * 2 * x) / waveLen + 1));
  const m = mod(yy, step);
  const seg = periodicNoise(prm.pat, x, Math.floor(yy / step) * step, 12, 620) < 0.55;
  return m === 0 && seg ? 'B1' : 'B0';
}

/** Zone motif overrides for buildPatterns (sea.mjs), keyed by zone index. */
export function lagoonZones(prm = LAGOON_DEFAULTS) {
  const dk = (c) => DARKER[c] ?? (c === 'SH' ? 'SH' : 'D4');
  return {
    [SEA_ZONE.SHELF]: (x, y, f, v) => lagoonRipple(x, y, f, v, prm),
    [SEA_ZONE.DEEP_SH]: (x, y, f, v) => dk(dk(weaveA(x, y, f, v))),
    [SEA_ZONE.SHELF_SH]: (x, y, f, v) => sandbarMotif(x, y, f, v, prm),
    [SEA_ZONE.REEF]: (x, y, f, v) => coralMotif(x, y, f, v, prm),
    [SEA_ZONE.FOAM_EDGE]: (x, y) => (((x + y) & 1) === 0 ? 'F0' : 'L3'),
    [SEA_ZONE.FOAM_FRINGE]: (x, y) => ((x & 1) === 0 && ((x >> 1) + y) % 2 === 0 ? 'F0' : 'L3'),
  };
}

// ── 2. Coast pass ────────────────────────────────────────────────────────────────────────────────────────────────

/** Keep only 4-connected components of `m` of at least `min` px (small blobs read as puddles). */
function dropSmall(m, W, H, min) {
  const N = W * H, seen = new Uint8Array(N), stack = [];
  for (let p0 = 0; p0 < N; p0++) {
    if (!m[p0] || seen[p0]) continue;
    const comp = [];
    stack.push(p0); seen[p0] = 1;
    while (stack.length) {
      const q = stack.pop(); comp.push(q);
      const x = q % W;
      for (const n of [q - W, q + W, x > 0 ? q - 1 : -1, x < W - 1 ? q + 1 : -1]) if (n >= 0 && n < N && m[n] && !seen[n]) { seen[n] = 1; stack.push(n); }
    }
    if (comp.length < min) for (const q of comp) m[q] = 0;
  }
}

/** Box sum of `m` in a (2B + 1)² window. */
function boxSum(m, W, H, B) {
  const N = W * H, tmp = new Float32Array(N), out = new Float32Array(N);
  for (let y = 0; y < H; y++) { let a = 0; for (let x = -B; x < W + B; x++) { if (x + B < W && x + B >= 0) a += m[y * W + x + B]; if (x - B - 1 >= 0 && x - B - 1 < W) a -= m[y * W + x - B - 1]; if (x >= 0 && x < W) tmp[y * W + x] = a; } }
  for (let x = 0; x < W; x++) { let a = 0; for (let y = -B; y < H + B; y++) { if (y + B < H && y + B >= 0) a += tmp[(y + B) * W + x]; if (y - B - 1 >= 0 && y - B - 1 < H) a -= tmp[(y - B - 1) * W + x]; if (y >= 0 && y < H) out[y * W + x] = a; } }
  return out;
}

/**
 * Open-water shoal plan: one shoal under each sea set-piece whose centre lies on open water, then free shoals in every
 * open-water gap longer than `every` px (alternating sides). Raster rows R (south first). Returns [{ x, R, r, salt }].
 */
export function planShoals(water, dLand, W, H, landmarks, O) {
  // p3: helper for optional clearBands (wy = R - 8)
  const inClear = (x, R, pad = 0) => {
    if (!O.clearBands) return false;
    const wy = R - 8;
    for (const b of O.clearBands) {
      const bx0 = (b.x0 ?? 0) - pad, bx1 = (b.x1 ?? W) + pad;
      if (x >= bx0 && x <= bx1 && wy >= b.y0 - pad && wy <= b.y1 + pad) return true;
    }
    return false;
  };
  // end p3
  const shoals = [];
  for (const l of landmarks) {
    const x = l.x + 1 + Math.floor(l.w / 2), R = l.y + 8 - Math.floor(l.h / 2);
    if (R < 0 || R >= H || !water[R * W + x] || dLand[R * W + x] < 20) continue;
    shoals.push({ x, R, r: O.landmarkR * 0.5 * Math.hypot(l.w, l.h), salt: shoals.length, landmark: l.id });
  }
  // open rows: a row is open where its middle run of water is far from land
  const openAt = (R) => { let best = 0; for (let x = 8; x < W - 8; x += 4) best = Math.max(best, dLand[R * W + x]); return best >= O.landClear + 10; };
  let side = 0;
  for (let R = 0; R < H; R += 8) {
    if (!openAt(R)) continue;
    const near = shoals.some((s) => Math.abs(s.R - R) < O.every * 0.62);
    if (near) continue;
    // the free shoal sits `every / 2` ahead of the last structure; skip if that row is not open
    const r = O.freeR[0] + hash(R, 3, 991) * (O.freeR[1] - O.freeR[0]);
    const cx = Math.round(W * O.sides[side & 1] + (hash(R, 5, 991) - 0.5) * 40);
    const cR = R + Math.round(O.every * 0.3);
    if (cR >= H || dLand[cR * W + cx] < O.landClear) continue;
    if (inClear(cx, cR, r * 0.5)) continue; // p3: skip free shoals inside boss corridor clearBands
    shoals.push({ x: cx, R: cR, r, salt: 100 + shoals.length });
    side++;
  }
  if (O.extraShoals) for (const s of O.extraShoals) shoals.push(s); // a2
  // satellite lobes: each shoal grows one or two smaller shoals off its flank (multi-lobed reef flats, not discs)
  for (const s of shoals.slice()) {
    const n = 1 + (hash(s.salt, 7, 993) < O.lobe2 ? 1 : 0);
    for (let k = 0; k < n; k++) {
      const ang = (hash(s.salt, 8 + k, 993) + k * 0.5) * Math.PI * 2;
      const x = Math.round(s.x + Math.cos(ang) * s.r * O.lobeDist), R = Math.round(s.R + Math.sin(ang) * s.r * O.lobeDist);
      if (x < 0 || x >= W || R < 0 || R >= H || dLand[R * W + x] < O.landClear * 0.6) continue;
      if (inClear(x, R, s.r * 0.35)) continue; // p3: keep satellite lobes out of clearBands
      shoals.push({ x, R, r: s.r * (0.45 + 0.2 * hash(s.salt, 9 + k, 993)), salt: 300 + shoals.length });
    }
  }
  return shoals;
}

/**
 * The lagoon coast pass (a stage's `water.layers.paint`). `codes`: W x H raster, row R = worldY + 8 (south first),
 * water pixels hold sea codes. `opts`: { locked (smoothCoast), landmarks (placed set-pieces), semKindAt(px, R) }, plus
 * the stage's lagoon parameters. Rewrites water pixels to zone / foam / static lip codes and wets the sand.
 */
export function paintLagoonSea(sea, codes, quay, W, H, opts = {}) {
  const prm = opts.prm ?? LAGOON_DEFAULTS;
  const C = prm.coast, O = prm.open;
  const { roles, isSeaCode } = sea;
  const { isSand, wet: [wetNear, wetFar] } = sea.beach;
  const N = W * H;
  const flips = opts.locked ? smoothCoast(sea, codes, quay, opts.locked, W, H) : 0;
  const water = new Uint8Array(N), beach = new Uint8Array(N), land = new Uint8Array(N);
  for (let p = 0; p < N; p++) {
    water[p] = isSeaCode(codes[p]) ? 1 : 0;
    land[p] = water[p] ^ 1;
    beach[p] = land[p] && !quay[p] ? 1 : 0;
  }
  // inland pools (small enclosed water, e.g. semantic shallow cells inside an island): calm tide pools, no surf
  const pool = new Uint8Array(N);
  {
    const seen = new Uint8Array(N), stack = [];
    for (let p0 = 0; p0 < N; p0++) {
      if (!water[p0] || seen[p0]) continue;
      const comp = [];
      let edge = false;
      stack.push(p0); seen[p0] = 1;
      while (stack.length && comp.length <= C.poolMax) {
        const q = stack.pop(); comp.push(q);
        const x = q % W, R = (q - x) / W;
        if (x === 0 || x === W - 1 || R === 0 || R === H - 1) edge = true;
        for (const n of [q - W, q + W, x > 0 ? q - 1 : -1, x < W - 1 ? q + 1 : -1]) if (n >= 0 && n < N && water[n] && !seen[n]) { seen[n] = 1; stack.push(n); }
      }
      if (stack.length) { while (stack.length) { const q = stack.pop(); const x = q % W; for (const n of [q - W, q + W, x > 0 ? q - 1 : -1, x < W - 1 ? q + 1 : -1]) if (n >= 0 && n < N && water[n] && !seen[n]) { seen[n] = 1; stack.push(n); } } continue; }
      if (!edge || comp.length < C.edgePoolMax) for (const q of comp) pool[q] = 1; // f3: edgePoolMax
    }
  }
  const dBeach = distanceField(beach, W, H);
  const dLand = distanceField(land, W, H);
  const dWater = distanceField(water, W, H);
  const wyOf = (R) => R - 8;

  // scallop anchors: one coast pixel per anchorCell square (lowest hash)
  const anchor = new Uint8Array(N);
  for (let cy = 0; cy < H; cy += C.anchorCell) for (let cx = 0; cx < W; cx += C.anchorCell) {
    let best = -1, bh = 2;
    for (let y = cy; y < Math.min(H, cy + C.anchorCell); y++) for (let x = cx; x < Math.min(W, cx + C.anchorCell); x++) {
      const p = y * W + x;
      if (!water[p] || dBeach[p] > 1.01) continue;
      const h = hash(x, wyOf(y), 77);
      if (h < bh) { bh = h; best = p; }
    }
    if (best >= 0) anchor[best] = 1;
  }
  const dAnchor = distanceField(anchor, W, H);
  const area = boxSum(land, W, H, 40); // small islands get a proportionally narrower shelf

  // ── lagoon mask: beach shelves, semantic shallows, authored shoals ──
  const shoals = planShoals(water, dLand, W, H, opts.landmarks ?? [], O);
  const lag = new Uint8Array(N), dark = new Uint8Array(N), shoal = new Uint8Array(N);
  for (let R = 0; R < H; R++) for (let x = 0; x < W; x++) {
    const p = R * W + x, wy = wyOf(R);
    if (!water[p]) continue;
    const shelfW = (C.shelfMin + C.shelfSpan * valueNoise(x, wy, 36, 51)) * Math.max(0.45, Math.min(1, area[p] / C.shelfAreaRef));
    if (dBeach[p] < shelfW) { lag[p] = 1; continue; }
    if (opts.semKindAt) {
      // semantic shallow water (kind 1) reads as lagoon; sampled through a warp so the cell grid never shows
      const sx = x + C.shallowWarp * 2 * (valueNoise(x, wy, 22, 55) - 0.5), sR = R + C.shallowWarp * 2 * (valueNoise(x, wy, 22, 56) - 0.5);
      if (opts.semKindAt(Math.round(sx), Math.round(sR)) === 1) { lag[p] = 1; continue; }
    }
    for (const s of shoals) {
      const dx = x - s.x, dR = R - s.R;
      if (Math.abs(dx) > s.r * 1.8 || Math.abs(dR) > s.r * 1.8) continue;
      // warped, lobed blob: radius modulated by angle-free noise so the outline wanders
      const wx = dx + 16 * (valueNoise(x, wy, 26, 73 + s.salt) - 0.5), wR = dR + 16 * (valueNoise(x, wy, 26, 74 + s.salt) - 0.5);
      const ang = hash(s.salt, 1, 77) * Math.PI;
      const u = wx * Math.cos(ang) + wR * Math.sin(ang), v = -wx * Math.sin(ang) + wR * Math.cos(ang);
      if (O.variedShapes) {
        // p3: seeded multi-archetype shoal silhouette (crescent atoll, hooked spit, twin-lobed shelf, diagonal bank)
        const arch = Math.floor(hash(s.salt, 2, 79) * 4);
        const ax = arch === 1 ? 1.55 : arch === 2 ? 1.35 : arch === 0 ? 1.2 : 1.4;
        const ay = arch === 1 ? 0.65 : arch === 2 ? 0.95 : arch === 0 ? 1.05 : 0.78;
        const bend = arch === 0 ? 0.26 * (u * u) / Math.max(12, s.r) : arch === 1 ? 0.16 * (u * u) / Math.max(12, s.r) : 0;
        const d = Math.hypot(u / ax, (v - bend) / ay);
        const rr = s.r * (0.68 + 0.52 * valueNoise(x, wy, 19, 75 + s.salt));
        const cove = arch === 0 && !s.landmark && Math.hypot(u / 0.75, (v - s.r * 0.48) / 0.55) < s.r * 0.45;
        if (d < rr && !cove) { shoal[p] = 1; break; }
        // end p3
      } else {
        const d = Math.hypot(u / 1.25, v / 0.85);
        const rr = s.r * (0.72 + 0.5 * valueNoise(x, wy, 19, 75 + s.salt));
        if (d < rr) { shoal[p] = 1; break; }
      }
    }
    if (shoal[p]) {
      // p3: clip any shoal overhang out of boss-corridor clearBands (soft curved boundary via low-freq noise)
      if (O.clearBands) {
        for (const b of O.clearBands) {
          const bx0 = b.x0 ?? 0, bx1 = b.x1 ?? W;
          const jitter = 6 * (valueNoise(x, wy, 20, 88) - 0.5);
          if (x >= bx0 + jitter && x <= bx1 - jitter && wy >= b.y0 + jitter && wy <= b.y1 - jitter) { shoal[p] = 0; break; }
        }
      }
      if (shoal[p]) continue;
    }
    const fade = Math.min(1, Math.max(0, (dLand[p] - O.fadeFrom) / O.fadeSpan));
    if (fade <= 0) continue;
    const nd = valueNoise(x, wy, 64, 61) * 0.75 + valueNoise(x, wy, 23, 62) * 0.25;
    if (nd * fade > O.darkT) dark[p] = 1;
  }
  dropSmall(shoal, W, H, 600);
  for (let p = 0; p < N; p++) if (shoal[p]) lag[p] = 1;
  // trench patches keep clear of every lagoon (they read as deep water, never as a shelf's shadow)
  {
    const dLag = distanceField(lag, W, H);
    for (let p = 0; p < N; p++) if (dark[p] && dLag[p] < O.darkClear) dark[p] = 0;
  }
  dropSmall(dark, W, H, O.darkMin);
  // smooth the shelf outline (majority in a 5 x 5 window), never across land
  {
    const t = lag.slice();
    for (let R = 0; R < H; R++) for (let x = 0; x < W; x++) {
      const p = R * W + x;
      if (!water[p]) continue;
      let a = 0, n = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx, yy = R + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H || !water[yy * W + xx]) continue;
        a += lag[yy * W + xx]; n++;
      }
      t[p] = n && a * 2 > n ? 1 : 0;
    }
    lag.set(t);
  }
  const inLag = distanceField(lag.map((v) => v ^ 1), W, H); // lagoon pixel -> nearest non-lagoon
  // reefs and sandbars inside the lagoon (island shelves and open shoals), away from the surf and the drop-off
  const reef = new Uint8Array(N), bar = new Uint8Array(N);
  for (let R = 0; R < H; R++) for (let x = 0; x < W; x++) {
    const p = R * W + x, wy = wyOf(R);
    if (!lag[p] || inLag[p] < 3 || dBeach[p] < 6) continue;
    const nr = valueNoise(x + 300, wy, 26, 81) * 0.75 + valueNoise(x, wy, 9, 82) * 0.25;
    // elongated blobs: noise on a sheared, stretched lattice (bars lie along the up-right diagonal)
    const nb = valueNoise((x - wy) * 0.55 + 40, (wy + x) * 1.25, 30, 83) * 0.8 + valueNoise(x, wy, 11, 84) * 0.2;
    const open = dBeach[p] > 40 ? 1 : 0;
    if (nr > (open ? O.reefT : C.reefInShelf)) reef[p] = 1;
    else if (nb > (open ? O.barT : C.barInShelf) && inLag[p] > 4) bar[p] = 1;
  }
  dropSmall(reef, W, H, 90);
  dropSmall(bar, W, H, 70);

  const stats = { flips, pool: 0, shoals: shoals.length, lagoon: 0, reef: 0, bar: 0, dark: 0, lip: 0, shadow: 0, foam: 0, wet: 0, deep: 0 };
  const at = (m, x, R) => (x < 0 || R < 0 || x >= W || R >= H ? 1 : m[R * W + x]);
  for (let R = 0; R < H; R++) {
    const wy = wyOf(R);
    for (let x = 0; x < W; x++) {
      const p = R * W + x;
      if (!water[p]) {
        if (beach[p] && dWater[p] <= C.wetBand && isSand(codes[p])) { codes[p] = dWater[p] <= C.wetNear ? wetNear : wetFar; stats.wet++; }
        continue;
      }
      // a2: opt-in hard-edge quay/platform shadow & lap line (default quayShadow = 0 leaves Stage 3 untouched)
      if (C.quayShadow > 0) {
        const ql = (xx, RR) => xx >= 0 && xx < W && RR >= 0 && RR < H && quay[RR * W + xx] && land[RR * W + xx];
        let qsh = false;
        const ortho = Math.ceil(C.quayShadow * 0.6);
        for (let k = 1; k <= C.quayShadow && !qsh; k++) {
          if (ql(x - k, R + k)) qsh = true;
          else if (k <= ortho && (ql(x - k, R) || ql(x, R + k))) qsh = true;
        }
        if (qsh) { codes[p] = lag[p] ? roles.L0 : CODE.DEEP_SH; stats.shadow++; continue; }
        if (ql(x - 1, R) || ql(x + 1, R) || ql(x, R - 1) || ql(x, R + 1)) { codes[p] = CODE.LAP; continue; }
      }
      if (pool[p]) {
        // tide pool: the bank's shadow on the up-left water, a lit lip on the far (lower-right) bank, calm lagoon
        const ln = (xx, RR) => !at(water, xx, RR);
        if (ln(x - 1, R) || ln(x, R + 1) || ln(x - 1, R + 1) || ln(x - 2, R + 2) || ln(x - 2, R + 1) || ln(x - 1, R + 2)) codes[p] = roles.L0;
        else if (ln(x + 1, R) || ln(x, R - 1)) codes[p] = roles.L3;
        else codes[p] = CODE.SHELF;
        stats.pool++;
        continue;
      }
      // surf: scalloped band (union of discs on the anchors, clipped to the beach distance); the lut laps it
      const fd = Math.min(dBeach[p] - 1, dAnchor[p] - C.foamR);
      if (fd < C.foamMax) { codes[p] = CODE.FOAM + Math.max(0, Math.floor(fd)); stats.foam++; continue; }
      if (lag[p]) {
        stats.lagoon++;
        // drop-off lips: lit where deep water lies up-left (R + 1 is up the screen), dark where it lies down-right
        const lagOrLand = (xx, RR) => at(lag, xx, RR) || !at(water, xx, RR);
        if (!lagOrLand(x - 1, R + 1) || !lagOrLand(x - 1, R) || !lagOrLand(x, R + 1)) { codes[p] = dBeach[p] > O.lipFar ? roles[O.lipLit] : roles.L3; stats.lip++; continue; } // f3: lipLit
        if (!lagOrLand(x + 1, R - 1) || !lagOrLand(x + 1, R) || !lagOrLand(x, R - 1)) { codes[p] = roles.L0; stats.lip++; continue; }
        if (reef[p]) { codes[p] = CODE.REEF; stats.reef++; continue; }
        if (bar[p]) {
          // pale rim on the sandbar edge (lit up-left), then the bar body
          const off = (xx, RR) => !at(bar, xx, RR);
          if (off(x - 1, R) || off(x, R + 1) || off(x + 1, R) || off(x, R - 1)) codes[p] = off(x - 1, R) || off(x, R + 1) ? roles[prm.bar.rimLit] : roles.B0; // f3: rimLit
          else codes[p] = CODE.SHELF_SH;
          stats.bar++;
          continue;
        }
        codes[p] = CODE.SHELF;
        continue;
      }
      // deep: hard shadow under the drop-off to the lower-right, trench patches
      let sh = false;
      for (let k = 1; k <= C.dropShadow && !sh; k++) if (x - k >= 0 && R + k < H && lag[(R + k) * W + x - k]) sh = true;
      if (sh) { codes[p] = CODE.DEEP_SH; stats.shadow++; continue; }
      if (dark[p]) { codes[p] = CODE.DARK; stats.dark++; continue; }
      codes[p] = CODE.DEEP;
      stats.deep++;
    }
  }
  return stats;
}

/** A stage's `water.layers` for the lagoon sea (`params` override LAGOON_DEFAULTS key by key). */
export function lagoonLayers(params = {}) {
  const prm = merge(LAGOON_DEFAULTS, params);
  return {
    prm,
    zones: lagoonZones(prm),
    foamUnderline: 'L1',
    paint: (sea, codes, quay, W, H, opts) => paintLagoonSea(sea, codes, quay, W, H, { ...opts, prm }),
  };
}
