// Pure helpers of lane W3B: where its committed 1x tile sources live and how the stage configs read them as palette codes.
// Split from pixellab_w3b_terrain_polish.mjs so a tile build never loads the paid-API lane. No writes, no API, no agents/.
import { join } from 'node:path';
import { readPng } from '../gfx/png.mjs';

const T = 16;

/** Committed 1x sources (relative to the repo root) read by the stage configs. */
export const W3B = {
  s2: {
    wangSandGrass: 'assets/tiles/sources/pl_classic_s2_wang_sand_grass.png',
    wangGrassForest: 'assets/tiles/sources/pl_classic_s2_wang_grass_forest.png',
    apron: 'assets/tiles/sources/pl_classic_s2_apron_0.png',
    quay: 'assets/tiles/sources/pl_classic_s2_apron_1.png',
    pad: 'assets/tiles/sources/pl_classic_s2_pad.png',
  },
  s6: {
    sand: ['assets/tiles/sources/pl_classic_s6_sand_0.png', 'assets/tiles/sources/pl_classic_s6_sand_1.png'],
  },
  s8: {
    wang: 'assets/tiles/sources/pl_core_s8_wang_slab_wet.png',
    deck: 'assets/tiles/sources/pl_core_s8_deck.png',
    slab: 'assets/tiles/sources/pl_core_s8_slab.png',
  },
  s9: {
    wang: 'assets/tiles/sources/pl_core_s9_wang_plate_ballast.png',
    plate: ['assets/tiles/sources/pl_core_s9_plate_0.png', 'assets/tiles/sources/pl_core_s9_plate_1.png'],
    stone: 'assets/tiles/sources/pl_core_s9_rampart.png',
    seal: 'assets/tiles/sources/pl_core_s9_redoubt_seal.png',
    grate: 'assets/tiles/sources/pl_core_s9_redoubt_grate.png',
  },
  s10: {
    trench: 'assets/tiles/sources/pl_core_s10_trench.png',
    bulkhead: 'assets/tiles/sources/pl_core_s10_bulkhead.png',
    hull: 'assets/tiles/sources/pl_core_s10_hull.png',
  },
};

// ── Runtime helpers shared with the stage configs (pure, deterministic) ───────────────────────────────────────────

/** `#rrggbb` of the RGBA pixel at byte offset `o`. */
export const hexOf = (d, o) => `#${[0, 1, 2].map((k) => d[o + k].toString(16).padStart(2, '0')).join('')}`;
const codeLookup = (P) => new Map(P.hex.slice(1).map((h, i) => [h.slice(0, 7).toLowerCase(), i + 1]));

/** A committed 1x PNG as stage palette codes (exact colour match; alpha < 128 -> 0). Rows top-down (north first). */
export function loadCodeImage(root, rel, P) {
  const img = readPng(join(root, rel));
  const lookup = codeLookup(P);
  const codes = new Uint8Array(img.width * img.height);
  for (let p = 0; p < codes.length; p++) {
    const o = p * 4;
    if (img.data[o + 3] < 128) continue;
    const c = lookup.get(hexOf(img.data, o));
    if (!c) throw new Error(`${rel}: colour ${hexOf(img.data, o)} at ${p % img.width},${Math.floor(p / img.width)} is not in the stage palette`);
    codes[p] = c;
  }
  return { w: img.width, h: img.height, codes, at: (x, y) => codes[y * img.width + x] };
}

/** A committed 256x16 Wang strip (mask m = NW1|NE2|SW4|SE8 set = upper, at x = 16m) as 16 code tiles (row 0 north). */
export function loadWangStrip(root, rel, P) {
  const im = loadCodeImage(root, rel, P);
  if (im.w !== 256 || im.h !== 16) throw new Error(`${rel}: expected 256x16, got ${im.w}x${im.h}`);
  const tiles = Array.from({ length: 16 }, (_, m) => {
    const t = new Uint8Array(256);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) t[y * 16 + x] = im.at(m * 16 + x, y);
    return t;
  });
  return { tiles, tile: (m) => tiles[m].slice() };
}

/**
 * Per-pixel Wang painter for the Core analytic configs (x = field px, y = chunk-local worldY growing north).
 * Tile cells follow the stage tile grid (columns start at x = -1, rows at y = 0), so every Wang cell is exactly one
 * output tile. `upper(i, j)` decides each lattice vertex; a mixed cell draws the PixelLab Wang tile, except pixels in
 * `lowerCodes`, which take the caller's own lower-material texture so the transition melts into the base with no
 * tile seam. Returns `null` for an all-lower cell (the caller paints its base there).
 */
export function wangComposer({ strip, upper, lowerCodes, lowerAt, upperAt = null }) {
  const lower = new Set(lowerCodes);
  return (x, y) => {
    const px = x + 1;
    const i = Math.floor(px / T);
    const j = Math.floor(y / T);
    const mask = (upper(i, j + 1) ? 1 : 0) | (upper(i + 1, j + 1) ? 2 : 0) | (upper(i, j) ? 4 : 0) | (upper(i + 1, j) ? 8 : 0);
    if (mask === 0) return null;
    const lx = px - i * T;
    const ly = T - 1 - (y - j * T);
    const c = strip.tiles[mask][ly * T + lx];
    if (lower.has(c)) return lowerAt(x, y);
    if (mask === 15 && upperAt) return upperAt(x, y, c);
    return c;
  };
}
