// Structured motif generators for the Classic Stage 2 pilot (plan §5.3). No value noise and no blanket dither:
// every texture is a periodic arrangement of hand-shaped pixel clusters (wave strokes, leaf lumps, tufts, ripples,
// slabs) lit from the top-left, built from the fixed ramps in palette.mjs.
import { MAT, maskDist, edgeBump } from '../../src/render/terrain/pilotS2/geometry.ts';
import { G, K, MOTIF, S, SHADOW, V } from './palette.mjs';

/** Deterministic integer hash -> [0, 1). */
export function hash(x, y, s) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 144269504)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function torus(P, fill) {
  const t = new Uint8Array(P * P).fill(fill);
  const put = (x, y, c) => { t[(((y % P) + P) % P) * P + (((x % P) + P) % P)] = c; };
  const get = (x, y) => t[(((y % P) + P) % P) * P + (((x % P) + P) % P)];
  return { P, t, put, get };
}

/**
 * Open water: diagonal swell rows. Each row is a chain of steep "\\" strokes: a 2-tone light crest stroke with a dark
 * trough stroke right behind it, 8 px apart along the row, rows 4 px apart and shifted so strokes line up into long
 * diagonal swells (regular rhythm, no noise).
 */
function waterTex({ base, light, dark, crest, density }) {
  const T = torus(32, base);
  for (let k = 0; k < 8; k++) {
    for (let m = 0; m < 4; m++) {
      if (density < 1 && hash(k, m, 11) > density) continue;
      const x0 = 8 * m + 6 * k;
      const y0 = 4 * k;
      const len = 5 + ((k + m) % 3 === 0 ? 1 : 0);
      for (let t = 0; t < len; t++) T.put(x0 + (t >> 1), y0 + t, t === 0 && crest && (k + m) % 3 === 1 ? crest : light);
      for (let t = 0; t < 4; t++) T.put(x0 + 2 + ((t + 1) >> 1), y0 + 1 + t, dark);
    }
  }
  return T;
}

/** Sand: short wind ripples, a lit G5 crest over a G3 trough, on a staggered lattice. */
function sandTex() {
  const T = torus(32, G[4]);
  for (let k = 0; k < 4; k++) {
    for (let m = 0; m < 3; m++) {
      const x0 = 11 * m + 6 * k + Math.floor(hash(k, m, 21) * 4);
      const y0 = 8 * k + Math.floor(hash(k, m, 22) * 3);
      const len = 4 + Math.floor(hash(k, m, 23) * 3);
      for (let t = 0; t < len; t++) {
        const dy = t < 1 || t >= len - 1 ? 0 : 1;
        T.put(x0 + t, y0 + dy + 1, G[3]);
        if (t > 0 && t < len - 1) T.put(x0 + t, y0 + dy, G[5]);
      }
    }
  }
  return T;
}

const TUFTS = [
  // [dx, dy, ramp] with 'l' lit, 'm' mid, 'd' dark
  [[1, 0, 'l'], [0, 1, 'm'], [1, 1, 'l'], [2, 1, 'm'], [1, 2, 'd'], [2, 2, 'd']],
  [[0, 0, 'l'], [2, 0, 'l'], [0, 1, 'm'], [1, 1, 'm'], [2, 1, 'm'], [1, 2, 'd'], [2, 2, 'd'], [3, 1, 'd']],
  [[1, 0, 'l'], [2, 0, 'm'], [0, 1, 'l'], [1, 1, 'm'], [2, 1, 'd'], [0, 2, 'd'], [1, 2, 'd']],
];
const TUFT_RAMP = { l: V[7], m: V[7], d: V[6] };

/** Grass: bright meadow with small lit tuft clusters (V8 tops, V6 shadow) on a jittered 8 px lattice. */
function grassTex() {
  const T = torus(32, V[8]);
  for (let gy = 0; gy < 4; gy++) {
    for (let gx = 0; gx < 4; gx++) {
      if (hash(gx, gy, 31) < 0.3) continue;
      const tuft = TUFTS[Math.floor(hash(gx, gy, 32) * TUFTS.length)];
      const x0 = gx * 8 + Math.floor(hash(gx, gy, 33) * 5) + (gy & 1) * 3;
      const y0 = gy * 8 + Math.floor(hash(gx, gy, 34) * 5);
      for (const [dx, dy, r] of tuft) T.put(x0 + dx, y0 + dy, TUFT_RAMP[r]);
    }
  }
  return T;
}

/**
 * Forest canopy: overlapping lumpy crowns on a jittered lattice, drawn north to south so each crown overlaps the
 * one behind it. Each crown is three nested lumpy discs offset toward the top-left sun (dark body, mid, lit cap)
 * plus a small highlight, so tone boundaries are curved crescents (foliage) rather than straight bands, and the
 * V0 ground shows through as dark gaps between crowns.
 */
function forestTex() {
  const P = 64;
  const T = torus(P, K);
  const crowns = [];
  const n = 5;
  for (let gy = 0; gy < n; gy++) {
    for (let gx = 0; gx < n; gx++) {
      crowns.push({
        cx: (gx * P) / n + (gy % 2) * 6.4 + (hash(gx, gy, 41) - 0.5) * 7,
        cy: (gy * P) / n + (hash(gx, gy, 42) - 0.5) * 6,
        r: 6 + hash(gx, gy, 43) * 3.6,
        ph: hash(gx, gy, 44) * 6.283,
      });
    }
  }
  crowns.sort((a, b) => a.cy - b.cy || a.cx - b.cx);
  const lumpy = (fx, fy, r, ph) => {
    const ang = Math.atan2(fy, fx);
    return Math.hypot(fx, fy) <= r * (1 + 0.12 * Math.sin(5 * ang + ph) + 0.07 * Math.sin(7 * ang + 2.1 * ph));
  };
  const tiers = [
    // [offset (x r), radius (x r), colour]
    [0, 1, V[1]],
    [-0.16, 0.7, V[2]],
    [-0.3, 0.45, V[3]],
  ];
  for (const c of crowns) {
    const R = Math.ceil(c.r * 1.25) + 1;
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        const px = Math.round(c.cx) + dx;
        const py = Math.round(c.cy) + dy;
        const fx = px + 0.5 - c.cx;
        const fy = py + 0.5 - c.cy;
        if (!lumpy(fx, fy, c.r, c.ph)) continue;
        let col = lumpy(fx - 1, fy - 1, c.r, c.ph) ? V[1] : K; // rim: selective outline on the shadow side
        if (fx + fy < 0 && !lumpy(fx + 1.2, fy + 1.2, c.r, c.ph)) col = V[2];
        for (let t = 1; t < tiers.length; t++) {
          const [o, k, tc] = tiers[t];
          if (lumpy(fx - o * c.r, fy - o * c.r, k * c.r, c.ph + t)) col = tc;
        }
        T.put(px, py, col);
      }
    }
    const sx = Math.round(c.cx - c.r * 0.45);
    const sy = Math.round(c.cy - c.r * 0.5);
    T.put(sx, sy, V[5]);
    T.put(sx + 1, sy, V[4]);
    if (c.r > 7) { T.put(sx - 1, sy + 1, V[4]); T.put(sx, sy + 1, V[4]); }
  }
  return T;
}

/** Dirt track: G1 earth with small pebble clusters (G0 body, G3 lit top-left pixel). */
function dirtTex() {
  const T = torus(32, G[1]);
  for (let gy = 0; gy < 4; gy++) {
    for (let gx = 0; gx < 4; gx++) {
      if (hash(gx, gy, 51) < 0.35) continue;
      const x0 = gx * 8 + Math.floor(hash(gx, gy, 52) * 6);
      const y0 = gy * 8 + Math.floor(hash(gx, gy, 53) * 6);
      T.put(x0, y0, G[3]);
      T.put(x0 + 1, y0, G[0]);
      T.put(x0, y0 + 1, G[0]);
      if (hash(gx, gy, 54) > 0.5) T.put(x0 + 1, y0 + 1, G[0]);
    }
  }
  return T;
}

/** Runway asphalt: G6 panels (32 px) with lighter sealed joints. */
function tarmacTex() {
  const T = torus(32, G[6]);
  for (let t = 0; t < 32; t++) {
    T.put(0, t, G[7]);
    T.put(t, 0, G[7]);
  }
  return T;
}


/** Harbour apron: warm light concrete in staggered 32 x 16 slabs with darker sealed joints. */
function concreteTex() {
  const T = torus(32, G[3]);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const sx = (x + (y < 16 ? 0 : 16)) % 32;
      const sy = y % 16;
      if (sx === 0 || sy === 0) T.put(x, y, G[1]);
    }
  }
  return T;
}

export const MOTIFS = {
  [MAT.DEEP]: waterTex({ base: S[2], light: S[4], dark: S[1], crest: S[5], density: 1 }),
  [MAT.SHALLOW]: waterTex({ base: S[4], light: S[5], dark: S[3], crest: S[6], density: 0.7 }),
  [MAT.SAND]: sandTex(),
  [MAT.DIRT]: dirtTex(),
  [MAT.GRASS]: grassTex(),
  [MAT.FOREST]: forestTex(),
  [MAT.TARMAC]: tarmacTex(),
  [MAT.CONCRETE]: concreteTex(),
};

export function motifTileFromTex(T, tx, ty) {
  const out = new Uint8Array(64);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) out[y * 8 + x] = T.get(tx * 8 + x, ty * 8 + y);
  return out;
}

/** Cell-local decorations (never cross the cell edge), stamped onto a copy of a base motif tile. */
export const DECOR = {
  [MAT.DEEP]: {
    prob: 0.09,
    variants: [
      (t) => { t[2 * 8 + 2] = S[6]; t[2 * 8 + 3] = S[7]; t[3 * 8 + 4] = S[5]; t[3 * 8 + 1] = S[5]; },
      (t) => { t[4 * 8 + 3] = S[6]; t[4 * 8 + 4] = S[6]; t[5 * 8 + 5] = S[5]; },
    ],
  },
  [MAT.GRASS]: {
    prob: 0.1,
    variants: [
      // small bush: lit crown, dark lower-right rim
      (t) => {
        const px = [[2, 2, V[8]], [3, 2, V[7]], [4, 2, V[7]], [1, 3, V[7]], [2, 3, V[7]], [3, 3, V[7]], [4, 3, V[4]], [5, 3, V[3]],
          [1, 4, V[4]], [2, 4, V[4]], [3, 4, V[4]], [4, 4, V[3]], [5, 4, V[2]], [2, 5, V[2]], [3, 5, V[2]], [4, 5, V[2]]];
        for (const [x, y, c] of px) t[y * 8 + x] = c;
      },
      (t) => { t[3 * 8 + 3] = G[5]; t[3 * 8 + 4] = G[3]; t[4 * 8 + 4] = G[2]; },
    ],
  },
  [MAT.SAND]: {
    prob: 0.06,
    variants: [(t) => { t[3 * 8 + 3] = G[5]; t[3 * 8 + 4] = G[2]; t[4 * 8 + 3] = G[2]; t[4 * 8 + 4] = G[0]; }],
  },
  [MAT.TARMAC]: {
    prob: 0,
    variants: [
      // painted centre-line dash, 2 px wide, 4 on / 4 off (period 8 vertical, so dashes line up cell to cell)
      (t) => { for (let y = 0; y < 4; y++) { t[y * 8 + 3] = G[9]; t[y * 8 + 4] = G[9]; } },
    ],
  },
};

/** Transition style of a layer: which band colours sit inside/outside its curved mask edge. */
export function transitionStyle(m, lowerIsWater, lowerMat) {
  if (m === MAT.SAND) return 'coast';
  if (m === MAT.SHALLOW) return 'shallow';
  if (m === MAT.FOREST) return 'forest';
  if (m === MAT.GRASS) return 'grass';
  if (m === MAT.DIRT) return 'dirt';
  if (m === MAT.CONCRETE && lowerMat === MAT.TARMAC) return 'seam';
  return lowerIsWater ? 'quay' : 'kerb';
}

const R2 = Math.SQRT1_2;

/** Outward unit normal of a layer's shape at local pixel centre (numerical gradient). */
function outwardNormal(f, x, y) {
  const e = 0.35;
  const gx = f(x + e, y) - f(x - e, y);
  const gy = f(x, y + e) - f(x, y - e);
  const n = Math.hypot(gx, gy) || 1;
  return [-gx / n, -gy / n];
}

/**
 * Paint one transition tile: codes per pixel (0 keep lower, MOTIF = this layer's motif, SHADOW = darken lower,
 * else a palette index). `phx/phy` (0/1) is the cell's metatile phase so ragged edges join across cells.
 */
export function paintTransition(style, m, mask, phx, phy) {
  const out = new Uint8Array(64);
  const f = (x, y) => {
    const d = maskDist(mask, x, y);
    return d + edgeBump(m, phx * 8 + Math.floor(x), phy * 8 + Math.floor(y));
  };
  const fs = (x, y) => maskDist(mask, x, y) + edgeBump(m, phx * 8 + x - 0.5, phy * 8 + y - 0.5);
  for (let ly = 0; ly < 8; ly++) {
    for (let lx = 0; lx < 8; lx++) {
      const d = f(lx + 0.5, ly + 0.5);
      const [ox, oy] = outwardNormal(fs, lx + 0.5, ly + 0.5);
      const toShade = (ox + oy) * R2; // > 0: edge faces lower-right (away from the sun)
      let c = 0;
      switch (style) {
        case 'coast':
          if (d >= 0) c = d < 1 ? K : d < 2.6 ? G[2] : d < 3.6 ? G[3] : MOTIF;
          break;
        case 'shallow':
          if (d >= 0) c = d < 1 ? S[3] : MOTIF;
          break;
        case 'grass':
          if (d >= 0) c = d < 1 && toShade > 0.35 ? V[3] : d < 1 && toShade < -0.35 ? V[7] : MOTIF;
          else if (d > -1 && toShade > 0.35) c = SHADOW;
          break;
        case 'dirt':
          if (d >= 0) c = d < 1 && toShade < -0.3 ? G[0] : d < 1 && toShade > 0.3 ? G[3] : MOTIF;
          break;
        case 'forest':
          if (d >= 0) c = d < 1.2 && toShade > 0.2 ? V[0] : d < 1.2 && toShade < -0.4 ? V[4] : MOTIF;
          else if (toShade > 0 && d > -3.6 * toShade) c = SHADOW;
          break;
        case 'kerb':
          if (d >= 0) c = d < 1 ? G[9] : d < 2 && toShade > 0.2 ? G[6] : MOTIF;
          else if (d > -1.5 && toShade > 0.3) c = SHADOW;
          break;
        case 'quay':
          if (d >= 0) c = d < 1 ? G[9] : d < 2 ? G[8] : MOTIF;
          else if (toShade > 0.2 && d > -1.2) c = G[6];
          else if (toShade > 0.2 && d > -(1.2 + 2.6 * toShade)) c = SHADOW;
          else if (toShade < -0.3 && d > -1) c = S[6];
          break;
        case 'seam':
          if (d >= 0) c = d < 1 ? G[2] : MOTIF;
          else if (d > -1) c = G[6];
          else if (d > -2.2) c = G[9];
          break;
        default:
          throw new Error(`unknown style ${style}`);
      }
      out[ly * 8 + lx] = c;
    }
  }
  return out;
}

/** Animated surf: foam teeth outside a coast mask, travelling along the shore over 4 frames. */
export function paintFoam(mask, phx, phy, frame) {
  const out = new Uint8Array(64);
  for (let ly = 0; ly < 8; ly++) {
    for (let lx = 0; lx < 8; lx++) {
      const gx = phx * 8 + lx;
      const gy = phy * 8 + ly;
      const d = maskDist(mask, lx + 0.5, ly + 0.5) + edgeBump(MAT.SAND, gx, gy);
      if (d >= 0 || d < -4) continue;
      const wave = (gx + 2 * gy + 4 * frame) & 15; // 16-periodic, shifts 4 px per frame
      const tooth = wave < 5 ? 1.2 : wave < 9 ? 0.6 : 0;
      const w = 2.2 + tooth;
      if (-d < 1) out[ly * 8 + lx] = S[8];
      else if (-d < w) out[ly * 8 + lx] = S[7];
      else if (-d > 2.8 && -d < 3.8 && ((gx * 3 + gy + 5 * frame) & 7) === 0) out[ly * 8 + lx] = S[7];
    }
  }
  return out;
}

/** Open-water glint: a crest that swells and fades over 4 frames (frame 0 empty). */
export function paintGlint(frame, variant) {
  const out = new Uint8Array(64);
  const ox = 2 + variant;
  const oy = 3;
  if (frame === 1) { out[oy * 8 + ox + 1] = S[6]; }
  if (frame === 2) { out[oy * 8 + ox] = S[6]; out[oy * 8 + ox + 1] = S[7]; out[oy * 8 + ox + 2] = S[6]; out[(oy + 1) * 8 + ox + 3] = S[5]; }
  if (frame === 3) { out[oy * 8 + ox + 1] = S[5]; out[oy * 8 + ox + 2] = S[6]; }
  return out;
}
