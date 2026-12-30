// Reusable deterministic helper for loading committed 48x48 (3x3 tiles) 1x seamless NB3 biome textures,
// mapping their luminance/chroma ranks strictly into any stage's target palette ramp codes, and slicing
// cleanly into 9 seamless 16x16 tiles indexed `((j % 3 + 3) % 3) * 3 + ((i % 3 + 3) % 3)`.
import { join } from 'node:path';
import { readPng } from '../../gfx/png.mjs';

const TILE = 16;
const mod = (a, n) => ((a % n) + n) % n;

function perceptualLuma(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function chromaOf(r, g, b) {
  return Math.max(r, g, b) - Math.min(r, g, b);
}

/**
 * Standard 3x3 seamless macro tile index matching `(i, j)` lattice coordinates:
 * `((j % 3 + 3) % 3) * 3 + ((i % 3 + 3) % 3)`.
 */
export function pickNb3Index(i, j) {
  return mod(j, 3) * 3 + mod(i, 3);
}

/**
 * Load a committed 48x48 (or multiple-of-16) 1x seamless NB3 biome texture PNG and map every pixel
 * strictly into `targetCodes` (each an integer palette code in `P.rgb`).
 *
 * Mapping modes (`opts.mode`, default `'auto'`):
 *  - `'auto'`: if every opaque RGB in the PNG already matches an exact RGB in `targetCodes`, map 1:1
 *    losslessly; otherwise sort unique tone ranks by luminance (+ subtle chroma tie-breaker) and map
 *    strictly onto `targetCodes` ordered by luminance (or given order if `opts.preserveOrder: true`).
 *  - `'rank'`: always map luminance/chroma tone ranks onto `targetCodes`.
 *  - `'nearest'`: map every pixel to the nearest RGB in `targetCodes`.
 *
 * Orientation convention (matches `tools/tilegen/stage/core.mjs`):
 *  - Tile row `j` grows NORTH (`+wy`), while inside a 16x16 tile `ly = 0` is NORTH and `ly = 15` is SOUTH.
 *  - Therefore slice row `s = mod(j, 3)` corresponds to PNG vertical band `sliceRow = (rows - 1 - s)`
 *    (so `j = 0` bottom band, `j = 1` middle band, `j = 2` top band) — guaranteeing zero seam across
 *    both `pickNb3Index(i, j)` tile lookups and `sampleAt(px, wy)` raster lookups!
 */
export function loadNb3BiomeTexture(root, relPath, P, targetCodes, opts = {}) {
  const { mode = 'auto', preserveOrder = false, chromaTieBreak = 0.06 } = opts;
  if (!Array.isArray(targetCodes) || targetCodes.length === 0) {
    throw new Error(`loadNb3BiomeTexture(${relPath}): targetCodes must be a non-empty array`);
  }

  const img = readPng(join(root, relPath));
  const { width: W, height: H, data } = img;
  if (W % TILE !== 0 || H % TILE !== 0 || W < TILE || H < TILE) {
    throw new Error(`loadNb3BiomeTexture(${relPath}): expected multiple-of-16 dimensions, got ${W}x${H}`);
  }

  const cols = W / TILE;
  const rows = H / TILE;
  const n = W * H;

  // Validate and order target codes by perceptual luminance unless preserveOrder is true
  const targetMeta = targetCodes.map((code, origIdx) => {
    const rgb = P.rgb[code];
    if (!rgb) throw new Error(`loadNb3BiomeTexture(${relPath}): invalid palette code ${code}`);
    return {
      code,
      rgb,
      key: (rgb[0] << 16) | (rgb[1] << 8) | rgb[2],
      luma: perceptualLuma(rgb[0], rgb[1], rgb[2]),
      chroma: chromaOf(rgb[0], rgb[1], rgb[2]),
      origIdx,
    };
  });

  const orderedTargets = preserveOrder
    ? targetMeta.slice()
    : targetMeta.slice().sort((a, b) => a.luma - b.luma || a.chroma - b.chroma || a.origIdx - b.origIdx);

  const exactByRgbKey = new Map();
  for (let rIdx = 0; rIdx < orderedTargets.length; rIdx++) {
    exactByRgbKey.set(orderedTargets[rIdx].key, rIdx);
  }

  // Scan unique RGB keys in source PNG
  const uniqueRgb = new Map();
  let allExact = true;
  for (let p = 0; p < n; p++) {
    const o = p * 4;
    const r = data[o];
    const g = data[o + 1];
    const b = data[o + 2];
    const key = (r << 16) | (g << 8) | b;
    if (!uniqueRgb.has(key)) {
      uniqueRgb.set(key, {
        key,
        r,
        g,
        b,
        score: perceptualLuma(r, g, b) + chromaTieBreak * chromaOf(r, g, b),
      });
    }
    if (!exactByRgbKey.has(key)) allExact = false;
  }

  // Build RGB key -> ordered target rank index [0 .. orderedTargets.length - 1]
  const keyToRank = new Map();
  const effectiveMode = mode === 'auto' ? (allExact ? 'exact' : 'rank') : mode;

  if (effectiveMode === 'exact') {
    for (const key of uniqueRgb.keys()) {
      if (!exactByRgbKey.has(key)) throw new Error(`${relPath}: #${key.toString(16).padStart(6, '0')} is not one of the target colours (mode 'exact')`);
      keyToRank.set(key, exactByRgbKey.get(key));
    }
  } else if (effectiveMode === 'nearest') {
    for (const [key, u] of uniqueRgb) {
      let bestRank = 0;
      let bestD = Infinity;
      for (let k = 0; k < orderedTargets.length; k++) {
        const [tr, tg, tb] = orderedTargets[k].rgb;
        const dr = u.r - tr;
        const dg = u.g - tg;
        const db = u.b - tb;
        const d = dr * dr * 0.299 + dg * dg * 0.587 + db * db * 0.114;
        if (d < bestD) {
          bestD = d;
          bestRank = k;
        }
      }
      keyToRank.set(key, bestRank);
    }
  } else {
    // Luminance/chroma rank mapping strictly onto orderedTargets
    const sortedUnique = [...uniqueRgb.values()].sort((a, b) => a.score - b.score || a.key - b.key);
    const U = sortedUnique.length;
    const Tlen = orderedTargets.length;
    if (U === 1) {
      keyToRank.set(sortedUnique[0].key, Math.floor((Tlen - 1) / 2));
    } else if (U <= Tlen) {
      // Spread unique tones cleanly across target ramp
      for (let k = 0; k < U; k++) {
        const rank = Math.round((k * (Tlen - 1)) / (U - 1));
        keyToRank.set(sortedUnique[k].key, rank);
      }
    } else {
      // Continuous normalized luminance/chroma projection into target ramp
      const minS = sortedUnique[0].score;
      const maxS = sortedUnique[U - 1].score;
      const span = Math.max(1e-6, maxS - minS);
      for (const u of sortedUnique) {
        const norm = (u.score - minS) / span;
        const rank = Math.max(0, Math.min(Tlen - 1, Math.round(norm * (Tlen - 1))));
        keyToRank.set(u.key, rank);
      }
    }
  }

  const grid = new Uint8Array(n);
  const ranks = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    const o = p * 4;
    const key = (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
    const rank = keyToRank.get(key) ?? 0;
    ranks[p] = rank;
    grid[p] = orderedTargets[rank].code;
  }

  // Slice into `rows * cols` 16x16 tiles indexed `s * cols + c` where `s = mod(j, rows)` grows NORTH!
  // Because PNG y=0 is NORTH and tile row j grows NORTH, `s = 0` takes the bottom PNG row `(rows - 1)`,
  // `s = rows - 1` takes the top PNG row `0`, so tile boundaries match `sampleAt(px, wy)` 100%!
  const tiles = new Array(rows * cols);
  for (let s = 0; s < rows; s++) {
    const pngRow = rows - 1 - s;
    for (let c = 0; c < cols; c++) {
      const tile = new Uint8Array(TILE * TILE);
      for (let ly = 0; ly < TILE; ly++) {
        const py = pngRow * TILE + ly;
        for (let lx = 0; lx < TILE; lx++) {
          const px = c * TILE + lx;
          tile[(ly << 4) | lx] = grid[py * W + px];
        }
      }
      tiles[s * cols + c] = tile;
    }
  }

  const sampleAt = (px, wy) => {
    const x = mod(px, W);
    const y = mod(H - 1 - wy, H);
    return grid[y * W + x];
  };

  const sampleRank = (px, wy) => {
    const x = mod(px, W);
    const y = mod(H - 1 - wy, H);
    return ranks[y * W + x];
  };

  const baseEntries = (prefix) => tiles.map((tile, idx) => [`${prefix}_nb3_${idx}`, tile]);

  return {
    width: W,
    height: H,
    cols,
    rows,
    codes: orderedTargets.map((t) => t.code),
    grid,
    ranks,
    tiles,
    sampleAt,
    sampleRank,
    baseEntries,
  };
}
