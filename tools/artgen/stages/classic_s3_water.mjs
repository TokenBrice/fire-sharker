// Classic Stage 3 (tropical archipelago) water style, task k3. Pure, deterministic, no I/O beyond reading the palette.
//
// The sea is the star of this stage (about 80% of the scroll), so it is built the Stage 2 way (r1a): world-space
// pattern blocks (48 px repeat, 4 interchangeable hashed variants, 4 frames) chosen per pixel by zone, plus a whole-
// raster coast pass. Everything stage-specific is data in S3_WATER_STYLE (tone ramps by role, pattern and coast
// parameters), so a generalised stage pipeline can take this module as "a water style" instead of hard-coding Stage 2.
//
// One implementation (w3): the deep basket weave is the stage pipeline's (`weaveA`, tools/tilegen/stage/sea.mjs) and
// the lagoon / coral / sandbar motifs live in tools/tilegen/stage/seaLagoon.mjs, which the game's Stage 3 tileset is
// built with (`water.layers: lagoonLayers()` in tools/tilegen/stage/configs/classic_s3.mjs). This module keeps the k3
// parameters, the water sheet (assets/tiles/classic_s3/water.png, a review sheet the runtime does not read) and
// `paintWater`, the mock compositor's coast pass (the in-game pass is `paintLagoonSea` in seaLagoon.mjs).
//
// Zones (pattern blocks):
//   deep    dark saturated cobalt-teal basket weave (SH, D0-D3 body, D4 crest ticks drifting 0/1/2/1 px, D5 rare glint)
//   dark    the deep weave one step darker (large trench patches in open water)
//   shadow  the deep weave two steps darker (hard shadow cast by a shoal's drop-off onto deep water, lower-right)
//   lagoon  calm lighter jade-teal: a faint darker caustic net (L1) and sparse pale ripple dashes (L3 over an L1
//           underline) on an L2 body; half the net nodes wobble and half the dashes slide 1 px over the 4 frames
//   reef    coral heads under shallow water: lumpy clusters (R1 body, R2 lit upper-left, R3 tip, R0 floor and shadows)
//   bar     sandbar under shallow water: B0 body with slow B1 ripple marks and an L2 trough line
// Coast pass (paintWater): lagoon shelf around every beach, lit/dark drop-off lips, open-water shoals carrying reefs
// and sandbars, trench patches, scalloped lapping surf (F1 core, F0 edge, dithered fringe), dark wet-sand line, glints.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hash, valueNoise } from '../../tilegen/stage/lattice.mjs';
import { distanceField, weaveA } from '../../tilegen/stage/sea.mjs';
import { coralMotif, lagoonRipple as lagoonRippleP, sandbarMotif as sandbarMotifP } from '../../tilegen/stage/seaLagoon.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
export const S3_PALETTE_PATH = 'assets/palettes/classic_s3.json';
const PAL = JSON.parse(readFileSync(join(ROOT, S3_PALETTE_PATH), 'utf8'));

/** Sea roles in palette order (assets/palettes/classic_s3.json `sea`), plus the wet-sand roles from `ground`. */
export const SEA_ROLES = ['SH', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'L0', 'L1', 'L2', 'L3', 'L4', 'R0', 'R1', 'R2', 'R3', 'B0', 'B1', 'F0', 'F1'];
export const ROLE_HEX = Object.fromEntries([
  ...SEA_ROLES.map((r, i) => [r, PAL.sea[i]]),
  ['S0', PAL.ground[0]], ['S1', PAL.ground[1]],
]);

export const S3_WATER_STYLE = {
  stage: 'classic_s3',
  palette: S3_PALETTE_PATH,
  pat: 48,
  variants: 4,
  frames: 4,
  frameTicks: 10,
  zones: ['deep', 'dark', 'shadow', 'lagoon', 'reef', 'bar'],
  // The deep weave is the pipeline's weave A (6 px sheared columns, 12-row dash period, crest drift 0/1/2/1).
  // Lagoon: faint periodic Worley net (cells x cells per block, `keep` of the strands survive, nodes wobble by
  // `wobble[f]` px) plus pale ripple dashes on a staggered dashCell x dashRow lattice (dashRate of the slots).
  ripple: { cells: 4, line: 0.9, keep: 0.75, warp: 1.6, wobble: [[0, 0], [1, 0], [1, 1], [0, 1]], dashCell: 12, dashRow: 6, dashRate: 0.42 },
  // Coral heads on a jittered `cell` px grid, radius rMin..rMax, a second lobe on `lobeRate` of them.
  reef: { cell: 8, rMin: 1.6, rMax: 4.4, lobeRate: 0.65 },
  // Sandbar ripple marks every `step` px, swaying `sway` px over a `waveLen` px wavelength.
  bar: { step: 7, sway: 1.5, waveLen: 24 },
  // Darkening maps used to derive zones from the deep weave.
  darker: { SH: 'SH', D0: 'SH', D1: 'D0', D2: 'D1', D3: 'D2', D4: 'D3', D5: 'D4' },
  coast: {
    shelfMin: 15, shelfSpan: 12, shelfAreaRef: 700, foamR: 3.4, anchorCell: 9, lap: [1, 2, 3, 2],
    wetDark: 1.5, wetBand: 3.5, dropShadow: 3, reefInShelf: 0.6, barInShelf: 0.66,
  },
  open: {
    fadeFrom: 26, fadeSpan: 18, darkT: 0.66, darkMin: 2400, shoalT: 0.71, shoalMin: 2600, shoalCell: 80,
    reefT: 0.52, barT: 0.66, glintCell: 40, glintRate: 1 / 6,
  },
};

const mod = (a, n) => ((a % n) + n) % n;
const ST = S3_WATER_STYLE;

// ── 1. Pattern motifs (role per pixel, block-local x, y in [0, pat)) ────────────────────────────────────────────────

/** Deep basket weave: the stage pipeline's weave A (Stage 2 geometry; tick 0.4, glint 0.2 of ticks). */
export const deepWeave = (x, y, f, variant) => weaveA(x, y, f, variant);

/** Calm lagoon ripple (tools/tilegen/stage/seaLagoon.mjs) with the k3 parameters. */
export const lagoonRipple = (x, y, f, variant) => lagoonRippleP(x, y, f, variant, ST);
/** Coral heads under shallow water (static). */
export const reefMotif = (x, y, f, variant) => coralMotif(x, y, f, variant, ST);
/** Sandbar under shallow water (static). */
export const sandbarMotif = (x, y) => sandbarMotifP(x, y, 0, 0, ST);

const ZONE_FN = {
  deep: (x, y, f, v) => deepWeave(x, y, f, v),
  dark: (x, y, f, v) => ST.darker[deepWeave(x, y, f, v)],
  shadow: (x, y, f, v) => ST.darker[ST.darker[deepWeave(x, y, f, v)]],
  lagoon: (x, y, f, v) => lagoonRipple(x, y, f, v),
  reef: (x, y, f, v) => reefMotif(x, y, f, v),
  bar: (x, y) => sandbarMotif(x, y),
};

/** Role at world pixel (x, wy) for a zone: the block variant is hashed per 48 px block (interchangeable blocks). */
export function zoneRole(zone, x, wy, f) {
  const P = ST.pat;
  const v = Math.floor(hash(Math.floor(x / P), Math.floor(wy / P), 17) * ST.variants);
  return ZONE_FN[zone](mod(x, P), mod(wy, P), f, v);
}

/** Pattern blocks as role grids: blocks[zone][variant][frame] = string[pat * pat]. */
export function buildRoleBlocks() {
  const P = ST.pat;
  const out = {};
  for (const z of ST.zones) {
    out[z] = [];
    for (let v = 0; v < ST.variants; v++) {
      out[z].push([]);
      for (let f = 0; f < ST.frames; f++) {
        const g = new Array(P * P);
        for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) g[y * P + x] = ZONE_FN[z](x, y, f, v);
        out[z][v].push(g);
      }
    }
  }
  return out;
}

export const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/** Water pattern sheet: rows = zone x variant, columns = frames; each cell pat x pat. Returns { image, index }. */
export function buildWaterSheet() {
  const P = ST.pat;
  const blocks = buildRoleBlocks();
  const rows = ST.zones.length * ST.variants;
  const W = P * ST.frames, H = P * rows;
  const data = new Uint8Array(W * H * 4);
  const index = [];
  ST.zones.forEach((z, zi) => {
    for (let v = 0; v < ST.variants; v++) for (let f = 0; f < ST.frames; f++) {
      const ox = f * P, oy = (zi * ST.variants + v) * P;
      const g = blocks[z][v][f];
      for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) {
        const [r, gg, b] = hexRgb(ROLE_HEX[g[y * P + x]]);
        data.set([r, gg, b, 255], ((oy + y) * W + ox + x) * 4);
      }
      index.push({ id: `water_${z}_v${v}_f${f}`, zone: z, variant: v, frame: f, x: ox, y: oy, w: P, h: P });
    }
  });
  return { image: { width: W, height: H, data }, index };
}

// ── 2. Coast pass ────────────────────────────────────────────────────────────────────────────────────────────────

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bayer = (x, y) => (BAYER4[(mod(y, 4) << 2) | mod(x, 4)] + 0.5) / 16;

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

/** Kind codes for paintWater's `kind` raster. */
export const KIND = { WATER: 0, BEACH: 1, LAND: 2, LAGOON: 3, DEEP: 4 };

/**
 * Whole-raster water pass. `kind`: W x H (row 0 = top of the raster), KIND codes; BEACH gets surf and wet sand, LAND
 * (jungle, rock, quays, structures) gets neither, LAGOON / DEEP force the zone. `wy0`: world y of raster row 0 (world y
 * grows downward here, so patterns stay locked to the world while scrolling). Returns per frame role grids:
 * roles[f][p] = role string for water pixels and wet sand, null for untouched land.
 */
export function paintWater(kind, W, H, { wy0 = 0, frames = ST.frames, salt = 0, shoals = true } = {}) {
  const C = ST.coast, O = ST.open;
  const N = W * H;
  const water = new Uint8Array(N), beach = new Uint8Array(N), land = new Uint8Array(N);
  for (let p = 0; p < N; p++) {
    const k = kind[p];
    water[p] = k === KIND.WATER || k === KIND.LAGOON || k === KIND.DEEP ? 1 : 0;
    land[p] = water[p] ^ 1;
    beach[p] = k === KIND.BEACH ? 1 : 0;
  }
  const dBeach = distanceField(beach, W, H);
  const dLand = distanceField(land, W, H);
  const dWater = distanceField(water, W, H);
  const wyOf = (y) => y + wy0;

  // scallop anchors: one coast pixel per anchorCell square (lowest hash)
  const anchor = new Uint8Array(N);
  for (let cy = 0; cy < H; cy += C.anchorCell) for (let cx = 0; cx < W; cx += C.anchorCell) {
    let best = -1, bh = 2;
    for (let y = cy; y < Math.min(H, cy + C.anchorCell); y++) for (let x = cx; x < Math.min(W, cx + C.anchorCell); x++) {
      const p = y * W + x;
      if (!water[p] || dBeach[p] > 1.01) continue;
      const h = hash(x, wyOf(y), 77 + salt);
      if (h < bh) { bh = h; best = p; }
    }
    if (best >= 0) anchor[best] = 1;
  }
  const dAnchor = distanceField(anchor, W, H);

  // beach area in an 81 x 81 window: small islands get a proportionally narrower shelf
  const area = new Float32Array(N);
  {
    const B = 40, tmp = new Float32Array(N);
    for (let y = 0; y < H; y++) { let a = 0; for (let x = -B; x < W + B; x++) { if (x + B < W && x + B >= 0) a += land[y * W + x + B]; if (x - B - 1 >= 0 && x - B - 1 < W) a -= land[y * W + x - B - 1]; if (x >= 0 && x < W) tmp[y * W + x] = a; } }
    for (let x = 0; x < W; x++) { let a = 0; for (let y = -B; y < H + B; y++) { if (y + B < H && y + B >= 0) a += tmp[(y + B) * W + x]; if (y - B - 1 >= 0 && y - B - 1 < H) a -= tmp[(y - B - 1) * W + x]; if (y >= 0 && y < H) area[y * W + x] = a; } }
  }

  // zone masks
  const lag = new Uint8Array(N), dark = new Uint8Array(N), shoal = new Uint8Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x, wy = wyOf(y);
    if (!water[p]) continue;
    if (kind[p] === KIND.LAGOON) { lag[p] = 1; continue; }
    if (kind[p] === KIND.DEEP) continue;
    const shelfW = (C.shelfMin + C.shelfSpan * valueNoise(x, wy, 36, 51 + salt)) * Math.max(0.45, Math.min(1, area[p] / C.shelfAreaRef));
    if (dBeach[p] < shelfW) { lag[p] = 1; continue; }
    const fade = Math.min(1, Math.max(0, (dLand[p] - O.fadeFrom) / O.fadeSpan));
    if (fade <= 0) continue;
    const wx = x + 14 * (valueNoise(x, wy, 30, 73 + salt) - 0.5), wwy = wy + 14 * (valueNoise(x, wy, 30, 74 + salt) - 0.5);
    const ns = valueNoise(wx + 900, wwy, O.shoalCell, 71 + salt) * 0.78 + valueNoise(wx, wwy, 17, 72 + salt) * 0.22;
    const nd = valueNoise(x, wy, 64, 61 + salt) * 0.75 + valueNoise(x, wy, 23, 62 + salt) * 0.25;
    if (shoals && ns * fade > O.shoalT) shoal[p] = 1;
    else if (nd * fade > O.darkT) dark[p] = 1;
  }
  dropSmall(shoal, W, H, O.shoalMin);
  dropSmall(dark, W, H, O.darkMin);
  for (let p = 0; p < N; p++) if (shoal[p]) lag[p] = 1;
  // smooth the shelf outline a little (majority in a 5 x 5 window), never across land
  {
    const t = lag.slice();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (!water[p] || kind[p] === KIND.LAGOON || kind[p] === KIND.DEEP) continue;
      let a = 0, n = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H || !water[yy * W + xx]) continue;
        a += lag[yy * W + xx]; n++;
      }
      t[p] = n && a * 2 > n ? 1 : 0;
    }
    lag.set(t);
  }
  const inLag = distanceField(lag.map((v) => v ^ 1), W, H); // distance from a lagoon pixel to the nearest non-lagoon
  // reefs and sandbars inside the lagoon (island shelves and open shoals), away from the surf and the drop-off
  const reef = new Uint8Array(N), bar = new Uint8Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x, wy = wyOf(y);
    if (!lag[p] || inLag[p] < 3 || dBeach[p] < 6) continue;
    const nr = valueNoise(x + 300, wy, 26, 81 + salt) * 0.75 + valueNoise(x, wy, 9, 82 + salt) * 0.25;
    // elongated blobs: noise sampled on a sheared, stretched lattice (bars lie along the up-right diagonal)
    const nb = valueNoise((x + wy) * 0.55 + 40, (wy - x) * 1.25, 30, 83 + salt) * 0.8 + valueNoise(x, wy, 11, 84 + salt) * 0.2;
    const open = dBeach[p] > 40 ? 1 : 0;
    if (nr > (open ? O.reefT : C.reefInShelf)) reef[p] = 1;
    else if (nb > (open ? O.barT : O.barT + 0.03) && inLag[p] > 4) bar[p] = 1;
  }
  dropSmall(reef, W, H, 90);
  dropSmall(bar, W, H, 70);

  const roles = [];
  for (let f = 0; f < frames; f++) {
    const out = new Array(N).fill(null);
    const L = C.lap[f % C.lap.length];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const p = y * W + x, wy = wyOf(y);
      if (!water[p]) {
        if (beach[p] && dWater[p] <= C.wetBand) out[p] = dWater[p] <= C.wetDark ? 'S0' : 'S1';
        continue;
      }
      // surf: scalloped band (union of discs on the anchors, clipped to the beach distance), lapping L px
      const fd = Math.min(dBeach[p] - 1, dAnchor[p] - C.foamR);
      if (fd < L + 3) {
        const e = Math.max(0, Math.floor(fd));
        if (e < L - 1) { out[p] = 'F1'; continue; }
        if (e === L - 1) { out[p] = 'F0'; continue; }
        if (e === L) { out[p] = ((x + wy) & 1) === 0 ? 'F0' : 'L3'; continue; }
        if (e === L + 1) { out[p] = (x & 1) === 0 && (((x >> 1) + wy) & 1) === 0 ? 'F0' : 'L3'; continue; }
        out[p] = 'L1';
        continue;
      }
      if (lag[p]) {
        // drop-off lips: lit where deep water lies up-left, dark where it lies down-right
        const at = (dx, dy) => { const xx = x + dx, yy = y + dy; return xx < 0 || yy < 0 || xx >= W || yy >= H ? 1 : lag[yy * W + xx] || !water[yy * W + xx]; };
        if (!at(-1, -1) || !at(-1, 0) || !at(0, -1)) { out[p] = 'L3'; continue; }
        if (!at(1, 1) || !at(1, 0) || !at(0, 1)) { out[p] = 'L0'; continue; }
        if (reef[p]) { out[p] = zoneRole('reef', x, wy, f); continue; }
        if (bar[p]) {
          // soft pale rim on the sandbar edge (lit up-left half), then the bar texture
          const edge = !bar[p - 1] || !bar[p - W] || !bar[p + 1] || !bar[p + W];
          out[p] = edge ? (!bar[p - 1] || !bar[p - W] ? 'L3' : 'B0') : zoneRole('bar', x, wy, f);
          continue;
        }
        out[p] = zoneRole('lagoon', x, wy, f);
        continue;
      }
      // deep: hard shadow under the drop-off to the lower-right, trench patches, glints
      let sh = false;
      for (let k = 1; k <= C.dropShadow && !sh; k++) {
        const xx = x - k, yy = y - k;
        if (xx >= 0 && yy >= 0 && lag[yy * W + xx]) sh = true;
      }
      if (sh) { out[p] = zoneRole('shadow', x, wy, f); continue; }
      if (dark[p]) { out[p] = zoneRole('dark', x, wy, f); continue; }
      out[p] = zoneRole('deep', x, wy, f);
      // sparse sun glints on open deep water: one cell in six, a 3-px diagonal twinkle on 2 of 4 frames
      const gc = O.glintCell, gx = Math.floor(x / gc), gy = Math.floor(wy / gc);
      if (dLand[p] > 12 && hash(gx, gy, 91 + salt) < O.glintRate) {
        const cx = gx * gc + 6 + Math.floor(hash(gx, gy, 92) * (gc - 12)), cy = gy * gc + 6 + Math.floor(hash(gx, gy, 93) * (gc - 12));
        const ph = Math.floor(hash(gx, gy, 94) * 4);
        const on = (f + ph) % 4;
        if (on < 2 && ((x === cx && wy === cy) || (on === 0 && Math.abs(x - cx) === 1 && x - cx === wy - cy))) out[p] = on === 0 && x === cx ? 'D5' : 'D4';
      }
    }
    roles.push(out);
  }
  const stats = { lagoon: 0, reef: 0, bar: 0, dark: 0, shoal: 0 };
  for (let p = 0; p < N; p++) { stats.lagoon += lag[p]; stats.reef += reef[p]; stats.bar += bar[p]; stats.dark += dark[p]; stats.shoal += shoal[p]; }
  return { roles, stats };
}

/** Paint role grids onto an RGBA image (null roles leave the image untouched). */
export function applyRoles(img, roles) {
  for (let p = 0; p < roles.length; p++) {
    const r = roles[p];
    if (!r) continue;
    const [R, G, B] = hexRgb(ROLE_HEX[r]);
    img.data[p * 4] = R; img.data[p * 4 + 1] = G; img.data[p * 4 + 2] = B; img.data[p * 4 + 3] = 255;
  }
  return img;
}
