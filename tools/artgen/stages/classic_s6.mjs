// Classic Stage 6 "Dunes Maze" terrain kit + landmarks (v0.8 roll-out task k6). One file, four sub-commands:
//   node tools/artgen/stages/classic_s6.mjs gen [cacheKey ...]   PixelLab runs (cached, budgeted; no args = all jobs)
//   node tools/artgen/stages/classic_s6.mjs build                 kit.png/json, dunes.png/json, landmark pack
//   node tools/artgen/stages/classic_s6.mjs evidence              mock screens + contact sheets (agents/graphics-review/rollout/k6)
// Raw PixelLab responses live in the gitignored raw cache (tools/artgen/pixellab.mjs) under `k6_*` keys; `build` is
// deterministic given that cache. Organic tiles come from PixelLab (create-tileset pro Wang sets + one dune patch
// sheet) and are cleaned and locked to assets/palettes/classic_s6.json. Everything that needs exact geometry is
// coded here: the maze wall system (rampart + trench styles, caps, faces, corners, end caps, gates, cast-shadow
// strips, sand drifts) and the large crescent dune stamps.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_RAW_DIR, REPO_ROOT, generateCached, getBalance, pngFileToApiImage } from '../pixellab.mjs';
import { readPng, writePng } from '../../gfx/png.mjs';

export const PAL = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s6.json'), 'utf8'));
const K = PAL.shared.black;
const [D0, D1, D2, D3, D4, D5, D6, D7, H0, H1, H2, H3] = PAL.sand;
const [R0, R1, R2, R3, W0, W1, W2, W3, S0, S1] = PAL.ground;
const [G0, G1, G2, G3, G4, M0, P0, P1, P2, P3, PG] = PAL.oasis;
const { charcoal: C, concrete: KC, sandstone: T, iron: I } = PAL.structures;
void [S1, I];

/* ------------------------------------------------------------------ */
/* gen: PixelLab jobs                                                  */
/* ------------------------------------------------------------------ */

const K6_BUDGET = 105; // this task's generations
const MIN_SUBSCRIPTION_LEFT = 4; // stop when the subscription would fall to 3 or fewer
const REF_SAND = join(DEFAULT_RAW_DIR, 'k6_ref_sand16.png');
const REF_GRASS = join(DEFAULT_RAW_DIR, 'k6_ref_grass16.png');

const TOPDOWN = 'top-down 16-bit arcade pixel art';
const SAND_TXT = `${TOPDOWN} bright golden desert sand, almost one flat warm colour, a few soft long wind ripple lines, calm and clean, no objects`;

const UNITS = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/units.json'), 'utf8'));
const LM_TOP = 'pure orthographic top-down 90-degree overhead view, 16-bit arcade pixel art,';
const LM_TAIL = 'single key light from the top-left, bold flat colour masses with a bright lit top-left bevel and dark lower-right sides, clean crisp pixel clusters, no dither, no text, no people, transparent background';
function landmarkJob(key, seed, subject, colors) {
  return {
    cacheKey: `k6_lm_${key}_v1`,
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    cost: 10,
    needs: [],
    body: () => ({
      description: `${LM_TOP} ${subject}, ${LM_TAIL}`,
      image_size: { width: 48, height: 48 },
      no_background: true,
      target_palette: { colors: [...new Set(colors)], max_colors: 16 },
      seed,
    }),
  };
}

function tileset(key, seed, o) {
  return {
    cacheKey: `k6_ts_${key}`,
    endpoint: '/create-tileset',
    mode: 'tileset',
    cost: 15,
    needs: o.needs ?? [],
    body: () => ({
      lower_description: o.lower,
      upper_description: o.upper,
      transition_description: o.transition,
      tile_size: { width: 16, height: 16 },
      mode: 'pro',
      view: 'high top-down',
      transition_size: o.size ?? 0,
      roundness: o.roundness ?? 1.0,
      boundary_amplitude: o.amp ?? 0.2,
      boundary_seed: seed % 97,
      ...(o.lowerRef ? { lower_reference_image: pngFileToApiImage(o.lowerRef) } : {}),
      ...(o.upperRef ? { upper_reference_image: pngFileToApiImage(o.upperRef) } : {}),
      target_palette: { colors: [...new Set([K, ...o.colors])] },
      seed,
    }),
  };
}

export const JOBS = [
  {
    // One sheet of 16 64x64 dune patches: source of the dune sand variants, ridge-crest pieces and slip-face shade.
    cacheKey: 'k6_dune_patch_v1',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    cost: 10,
    needs: [],
    body: () => ({
      description: `seamless ${TOPDOWN} texture of golden desert sand dunes seen straight from above: two or three long smooth curved dune ridges, each with a crisp thin bright ridge line, a wide sunlit windward slope in light gold on the upper-left side and a narrow darker orange-brown shadowed slip face on the lower-right side, fine parallel wind ripple lines on the slopes, big flat colour masses, no objects, no plants, no borders`,
      image_size: { width: 64, height: 64 },
      no_background: false,
      target_palette: { colors: [D0, D1, D2, D3, D4, D5, D6, D7] },
      seed: 6101,
    }),
  },
  tileset('sand_hardpan', 6201, {
    needs: [REF_SAND],
    lowerRef: REF_SAND,
    lower: SAND_TXT,
    upper: `${TOPDOWN} pale dry cracked clay hard-pan desert flat, light beige ground broken into large irregular polygon plates by thin dark cracks, flat and smooth`,
    transition: 'loose golden sand drifting thinly over the edge of the pale cracked clay',
    colors: [D2, D3, D4, D5, D6, H0, H1, H2, H3],
  }),
  tileset('sand_reg', 6202, {
    needs: [REF_SAND],
    lowerRef: REF_SAND,
    lower: SAND_TXT,
    upper: `${TOPDOWN} rocky desert gravel plain, dark brown ground densely covered with flat angular stones, each stone with a light top-left edge and a dark lower-right shadow`,
    transition: 'scattered small stones and pebbles thinning out into the golden sand',
    size: 0,
    colors: [D2, D3, D4, D5, R0, R1, R2, R3, S0],
  }),
  tileset('wadi_sand', 6203, {
    needs: [REF_SAND],
    upperRef: REF_SAND,
    lower: `${TOPDOWN} dry riverbed of a desert wadi, darker ochre-brown packed silt with curved dried mud cracks and a few rounded pebbles, flat`,
    upper: SAND_TXT,
    transition: 'a low crumbling sand bank stepping down into the dry riverbed, bright top edge and a dark shadow below on the lower-right',
    size: 0.25,
    colors: [D2, D3, D4, D5, D6, W0, W1, W2, W3, S0],
  }),
  tileset('sand_grass', 6204, {
    needs: [REF_SAND],
    lowerRef: REF_SAND,
    lower: SAND_TXT,
    upper: `${TOPDOWN} lush oasis grass, rich green short grass with a few darker tufts, flat clean colour masses`,
    transition: 'grass tufts thinning into the golden sand with small dark green clumps',
    colors: [D2, D3, D4, D5, G0, G1, G2, G3, G4],
  }),
  tileset('pool_grass', 6205, {
    needs: [REF_GRASS],
    upperRef: REF_GRASS,
    lower: `${TOPDOWN} deep still oasis pool water, dark teal-blue with a few soft lighter turquoise ripple strokes, calm`,
    upper: `${TOPDOWN} lush oasis grass, rich green short grass with a few darker tufts, flat clean colour masses`,
    transition: 'a dark wet mud bank with a thin bright turquoise shallow shore line along the water edge',
    size: 0.25,
    colors: [G0, G1, G2, G3, G4, M0, P0, P1, P2, P3, PG],
  }),
  landmarkJob('ruins', 6301,
    'one ruined desert landmark standing alone on sand: either a broken square sandstone watchtower stump with crumbled upper walls, toppled ancient carved stone obelisk fragments lying in the sand, or a squat concrete bunker ruin half buried under drifted sand with a dark doorway',
    [K, T[0], T[1], T[2], D1, D2, D4, D5, D6, KC[0], KC[1], KC[2], KC[3], C[1], C[2], C[3]]),
  landmarkJob('camp', 6302,
    'one desert camp landmark on sand: either two or three pitched military canvas tents with ridge poles and guy ropes, a round stone well ringed by three palm trees with big star-shaped fronds, or a stack of wooden supply crates and drums under a draped olive camouflage net',
    [K, ...UNITS.canvas_cream, UNITS.olive[1], UNITS.olive[2], UNITS.olive[3], G0, G1, G2, G3, G4, UNITS.teak[1], UNITS.teak[2], UNITS.teak[3], D2, D4, D5, P1, P2]),
];

function spentSoFar() {
  const p = join(DEFAULT_RAW_DIR, 'usage-ledger.jsonl');
  if (!existsSync(p)) return 0;
  let n = 0;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (!String(e.cacheKey).startsWith('k6_')) continue;
    if (e.usage?.type !== 'generations') throw new Error(`non-generation usage recorded for ${e.cacheKey}: stopping`);
    n += e.usage.generations ?? 0;
  }
  return n;
}

async function runGen(only) {
  for (const job of JOBS) {
    if (only.length && !only.includes(job.cacheKey)) continue;
    if (existsSync(join(DEFAULT_RAW_DIR, job.cacheKey, 'meta.json'))) { console.log(`cached ${job.cacheKey}`); continue; }
    const missing = job.needs.filter((p) => !existsSync(p));
    if (missing.length) { console.log(`skip ${job.cacheKey}: needs ${missing.join(', ')}`); continue; }
    const spent = spentSoFar();
    if (spent + job.cost > K6_BUDGET) throw new Error(`budget: ${spent} spent, ${job.cacheKey} would exceed ${K6_BUDGET}`);
    const bal = await getBalance();
    const left = bal.subscription?.generations ?? 0;
    console.log(`balance before ${job.cacheKey}: ${left.toFixed(1)} subscription generations`);
    if (!(left >= job.cost + MIN_SUBSCRIPTION_LEFT)) throw new Error('subscription balance too low: stopping before USD credit is touched');
    const meta = await generateCached({ cacheKey: job.cacheKey, endpoint: job.endpoint, body: job.body(), mode: job.mode });
    for (const u of meta.usage ?? []) if (u.type !== 'generations') throw new Error(`unexpected billing type ${u.type}: stopping`);
    console.log(`generated ${job.cacheKey}: ${meta.files.length} files; k6 spent ${spentSoFar()}`);
  }
  console.log(`k6 generations spent: ${spentSoFar()} / ${K6_BUDGET}`);
}


/* ------------------------------------------------------------------ */
/* Image helpers (RGBA, exact palette hex)                             */
/* ------------------------------------------------------------------ */

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export function newImg(w, h) { return { width: w, height: h, data: new Uint8Array(w * h * 4) }; }
export function put(im, x, y, hex, a = 255) {
  if (x < 0 || y < 0 || x >= im.width || y >= im.height) return;
  const o = (y * im.width + x) * 4;
  if (hex === null) { im.data[o + 3] = 0; return; }
  const [r, g, b] = rgb(hex);
  im.data[o] = r; im.data[o + 1] = g; im.data[o + 2] = b; im.data[o + 3] = a;
}
export function hexAt(im, x, y) {
  if (x < 0 || y < 0 || x >= im.width || y >= im.height) return null;
  const o = (y * im.width + x) * 4;
  if (im.data[o + 3] < 128) return null;
  return `#${[0, 1, 2].map((k) => im.data[o + k].toString(16).padStart(2, '0')).join('')}`;
}
export function alphaAt(im, x, y) { return im.data[(y * im.width + x) * 4 + 3]; }
export function crop(im, x0, y0, w, h) {
  const out = newImg(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = x0 + x, sy = y0 + y;
    if (sx < 0 || sy < 0 || sx >= im.width || sy >= im.height) continue;
    out.data.set(im.data.subarray((sy * im.width + sx) * 4, (sy * im.width + sx) * 4 + 4), (y * w + x) * 4);
  }
  return out;
}
/** Copy `src` onto `dst` at (dx, dy); pixels with alpha < 128 are skipped unless `raw`. */
export function blit(dst, src, dx, dy, raw = false) {
  for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
    const X = dx + x, Y = dy + y;
    if (X < 0 || Y < 0 || X >= dst.width || Y >= dst.height) continue;
    const o = (y * src.width + x) * 4;
    if (!raw && src.data[o + 3] < 128) continue;
    dst.data.set(src.data.subarray(o, o + 4), (Y * dst.width + X) * 4);
  }
}
const hash = (a, b, salt = 0) => {
  let h = (Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(salt | 0, 144269504)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Remap a terrain colour to the colour it becomes under a hard cast shadow (palette castShadow table). */
export const shade = (hex) => PAL.castShadow[hex] ?? hex;


/* ------------------------------------------------------------------ */
/* Organic tiles: PixelLab Wang sets + dune patch crops, cleaned       */
/* ------------------------------------------------------------------ */

const SAND_SET = [D0, D1, D2, D3, D4, D5, D6, D7];
const SUBS = {
  sand_hardpan: [...SAND_SET, H0, H1, H2, H3],
  sand_reg: [K, D2, D3, D4, D5, D6, R0, R1, R2, R3],
  wadi_sand: [D2, D3, D4, D5, D6, W0, W1, W2, W3],
  sand_grass: [D2, D3, D4, D5, D6, G0, G1, G2, G3, G4],
  pool_grass: [G0, G1, G2, G3, G4, M0, P0, P1, P2, P3, PG],
};
/** Wang pairs as committed: name -> [raw tileset key, lower material, upper material]. */
export const WANG = {
  sand_hardpan: ['k6_ts_sand_hardpan', 'sand', 'hardpan'],
  sand_reg: ['k6_ts_sand_reg', 'sand', 'reg'],
  wadi_sand: ['k6_ts_wadi_sand', 'wadi', 'sand'],
  sand_grass: ['k6_ts_sand_grass', 'sand', 'grass'],
  pool_grass: ['k6_ts_pool_grass', 'pool', 'grass'],
};

/** PixelLab sand sits on D5; the kit's base sand is one step down (D4) so dune lit faces (D5/D6) read as forms. */
const SAND_SHIFT = { [D7]: D6, [D6]: D5, [D5]: D4, [D4]: D3 };

let cleanMod = null;
async function clean() { return (cleanMod ??= await import('../clean.mjs')); }

function maskOfCorners(c) { return (c.NW === 'upper' ? 1 : 0) | (c.NE === 'upper' ? 2 : 0) | (c.SW === 'upper' ? 4 : 0) | (c.SE === 'upper' ? 8 : 0); }

/** Nearest-palette lock with an OKLab metric (lightness weighted), no dithering. */
async function lock(img, colors) {
  const { buildPaletteEntries, quantiseToPalette } = await clean();
  return quantiseToPalette(img, buildPaletteEntries(colors), { lWeight: 1.25 });
}

/** Replace every pixel of colour `from` by `to` where `when(x,y)` holds. */
function recolour(img, map, when = () => true) {
  const out = crop(img, 0, 0, img.width, img.height);
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    const h = hexAt(img, x, y);
    if (h && map[h] && when(x, y)) put(out, x, y, map[h]);
  }
  return out;
}

/** Calm the sand: single-pixel-wide dark ripple strokes step one ramp tone lighter (D3 on D5 -> D4 on D5). */
function calmRipples(img) {
  return recolour(img, { [D3]: D4, [D2]: D3 }, (x, y) => {
    const h = hexAt(img, x, y);
    let lighter = 0;
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const n = hexAt(img, (x + dx + 16) % 16, (y + dy + 16) % 16);
      if (n && SAND_SET.indexOf(n) > SAND_SET.indexOf(h)) lighter++;
    }
    return lighter >= 2;
  });
}

/** Remove isolated single pixels (4-neighbour majority), wrap-aware for seamless tiles. */
function despeckle(img, wrap = true) {
  const out = crop(img, 0, 0, img.width, img.height);
  const W = img.width, H = img.height;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const h = hexAt(img, x, y);
    const ns = [[0, -1], [0, 1], [-1, 0], [1, 0]].map(([dx, dy]) => {
      let X = x + dx, Y = y + dy;
      if (wrap) { X = (X + W) % W; Y = (Y + H) % H; }
      return hexAt(img, X, Y);
    }).filter(Boolean);
    if (ns.length < 3 || ns.includes(h)) continue;
    const cnt = new Map();
    for (const n of ns) cnt.set(n, (cnt.get(n) ?? 0) + 1);
    const [best, n] = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0];
    if (n >= 3) put(out, x, y, best);
  }
  return out;
}

/** The hard-pan prompt came back too close to sand: push every non-sand-ramp area onto the pale clay ramp. */
function fixHardpan(img, mask) {
  // upper-terrain region from the corner mask (bilinear >= 0.5, the Wang boundary), widened by the PixelLab meander
  const up = (x, y) => {
    const u = (x + 0.5) / 16, v = (y + 0.5) / 16;
    const c = [mask & 1, (mask >> 1) & 1, (mask >> 2) & 1, (mask >> 3) & 1];
    return c[0] * (1 - u) * (1 - v) + c[1] * u * (1 - v) + c[2] * (1 - u) * v + c[3] * u * v;
  };
  const r = recolour(img, { [D2]: H0, [D3]: H1, [D4]: H2, [D5]: H2, [D6]: H2, [D7]: H3 }, (x, y) => up(x, y) >= 0.5);
  return recolour(r, { [H3]: H2 });
}

export async function buildOrganic() {
  const tiles = [];
  for (const [pair, [key, lower, upper]] of Object.entries(WANG)) {
    const meta = JSON.parse(readFileSync(join(DEFAULT_RAW_DIR, key, 'meta.json'), 'utf8'));
    for (const t of meta.tiles) {
      const m = maskOfCorners(t.corners);
      let img = await lock(readPng(t.file), SUBS[pair]);
      if (pair === 'sand_hardpan') img = fixHardpan(img, m);
      img = calmRipples(img);
      img = recolour(img, SAND_SHIFT);
      if (pair === 'sand_reg') img = recolour(img, { [K]: R0 });
      img = despeckle(img);
      tiles.push({ pair, lower, upper, mask: m, corners: CORNERS(m), img, rawSource: `${key}/${t.file.split('/').pop()}` });
    }
  }
  return tiles;
}


/* ------------------------------------------------------------------ */
/* Large-form crescent dunes (coded stamps, 60-140 px)                 */
/* ------------------------------------------------------------------ */
// Wind and light both come from the north-west: the long windward slope faces the light (lit gold bands), a crisp
// 1 px crest line (D7) separates it from the steep slip face on the lee (deep shade D1 under the crest, D2 below),
// and horns trail downwind to the south-east. Drawn as a few big flat shapes on transparent ground so a map
// generator can stamp them over the dune sand base (D4/D5); faint D4 ripple strokes follow the slope contours.

const WIND = (() => { const l = Math.hypot(1, 0.7); return [1 / l, 0.7 / l]; })();
const PERP = [-WIND[1], WIND[0]];

/** Rasterise a dune given a field fn(u, v) -> 'lit'|'slip'|null in wind coords (u across, v downwind, px). */
function rasterDune(size, classify, rippleOf, litBand = 6) {
  const R = Math.ceil(size * 0.75);
  const W = R * 2, H = R * 2;
  const cls = new Array(W * H).fill(null);
  const aux = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = x + 0.5 - R, dy = y + 0.5 - R;
    const u = dx * PERP[0] + dy * PERP[1], v = dx * WIND[0] + dy * WIND[1];
    const r = classify(u, v);
    if (r) { cls[y * W + x] = r.k; aux[y * W + x] = r.d; }
  }
  const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? null : cls[y * W + x]);
  const img = newImg(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = at(x, y);
    if (!k) continue;
    const d = aux[y * W + x];
    let c;
    if (k === 'lit') {
      const crest = at(x + 1, y) === 'slip' || at(x, y + 1) === 'slip' || at(x + 1, y + 1) === 'slip' || at(x - 1, y) === 'slip' || at(x, y - 1) === 'slip';
      if (crest) c = D7;
      else if (d < litBand) c = D6;
      else { c = D5; if (rippleOf && rippleOf(x - R, y - R, d)) c = D4; }
      // keep the windward toe crisp: a 1 px lighter lip where the slope meets the base sand on the lit side
    } else {
      const toe = !at(x + 1, y) || !at(x, y + 1);
      c = d < 3.5 ? D1 : toe ? D3 : D2;
    }
    put(img, x, y, c);
  }
  return trimAlphaBox(img);
}

function trimAlphaBox(img) {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (alphaAt(img, x, y) >= 128) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return crop(img, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
}

/** Barchan: outer ellipse minus a downwind-shifted inner ellipse (the bay); slip face = upwind rim of the bay. */
function barchan(size, seed) {
  const a = size / 2, b = size * 0.3;
  const wob = (u) => 1 + 0.06 * Math.sin(u / a * 3.1 + seed) + 0.04 * Math.sin(u / a * 7.3 + seed * 2.1);
  const inner = { c: b * 0.95, a: a * 0.7, b: b * 0.95 };
  const slipW = Math.max(7, size * 0.16);
  const ripple = (x, y, d) => d > 7 && Math.round((d + hash(Math.round(x / 9), Math.round(y / 9), seed) * 1.2) * 10) % 60 < 9 && (x * 3 + y * 5 + seed) % 11 > 1;
  return rasterDune(size, (u, v) => {
    const w = wob(u);
    const eo = (u / (a * w)) ** 2 + (v / (b * w)) ** 2;
    const ei = (u / inner.a) ** 2 + ((v - inner.c) / inner.b) ** 2;
    const eToe = (u / inner.a) ** 2 + ((v - inner.c - slipW) / inner.b) ** 2;
    if (eo <= 1 && ei > 1) {
      // distance to the crest, approx. by how far outside the inner ellipse we are
      const d = (Math.sqrt(ei) - 1) * inner.b;
      return { k: 'lit', d };
    }
    if (ei <= 1 && eToe > 1 && v < inner.c + inner.b * 0.2) {
      const d = (1 - Math.sqrt(ei)) * inner.b;
      return { k: 'slip', d };
    }
    return null;
  }, ripple, Math.max(5, b * 0.35));
}

/** Long sinuous crescent ridge: crest curve v = o(u) bowing downwind at both ends; lit band upwind, slip band downwind. */
function ridge(length, seed, { bow = 0.18, litW = 22, slipW = 10, wave = 4 } = {}) {
  const L = length / 2;
  const o = (u) => bow * length * (u / L) ** 2 + wave * Math.sin(u / L * 2.2 + seed) + 1.5 * Math.sin(u / L * 5.1 + seed * 1.7);
  const taper = (u) => Math.max(0, 1 - (Math.abs(u) / L) ** 2.4);
  const ripple = (x, y, d) => d > 6 && Math.round(d) % 6 === 0 && hash(Math.floor((x + y) / 7), seed, 3) > 0.35;
  return rasterDune(length * 0.9, (u, v) => {
    if (Math.abs(u) > L) return null;
    const t = taper(u), c = o(u);
    const lw = litW * (0.35 + 0.65 * t) * (1 + 0.15 * Math.sin(u / 9 + seed)), sw = slipW * t;
    if (v <= c && v > c - lw) return { k: 'lit', d: c - v };
    if (v > c && v <= c + sw) return { k: 'slip', d: v - c };
    return null;
  }, ripple, litW * 0.4);
}

export function buildDunes() {
  const specs = [
    ['barchan_s', () => barchan(70, 1)], ['barchan_m', () => barchan(84, 2)], ['barchan_l', () => barchan(108, 3)], ['barchan_xl', () => barchan(132, 4)],
    ['ridge_l', () => ridge(140, 5)], ['ridge_m', () => ridge(116, 6, { bow: 0.12, litW: 20, slipW: 9 })], ['ridge_s', () => ridge(92, 7, { bow: 0.22, litW: 16, slipW: 8, wave: 3 })],
    ['ridge_flat', () => ridge(136, 8, { bow: 0.05, litW: 18, slipW: 9, wave: 6 })],
  ];
  return specs.map(([id, f]) => ({ id: `dune_${id}`, img: f() }));
}


/* ------------------------------------------------------------------ */
/* Landmarks: 6 PixelLab set-pieces + 2 coded, baked hard shadows     */
/* ------------------------------------------------------------------ */

const LM_SHADOW_ALPHA = 150;
const OLIVE = UNITS.olive, TEAK = UNITS.teak, STEEL = UNITS.navy_grey, OXIDE = UNITS.crane_oxide, DM = UNITS.dark_metal;
const LM_PAL = {
  ruin: [K, T[0], T[1], T[2], D1, D2, D4, D5, D6, KC[0], KC[1], KC[2], KC[3], C[1], C[2], C[3]],
  tents: [K, OLIVE[0], OLIVE[1], OLIVE[2], OLIVE[3], OLIVE[4], TEAK[1], TEAK[2], TEAK[3], D1, D2, D4, D5, UNITS.canvas_cream[1], UNITS.canvas_cream[2]],
  well: [K, G0, G1, G2, G3, G4, TEAK[1], TEAK[2], TEAK[3], KC[0], KC[1], KC[2], C[1], P0, D2, D4],
  dump: [K, OLIVE[0], OLIVE[1], OLIVE[2], OLIVE[3], OLIVE[4], TEAK[1], TEAK[2], TEAK[3], DM[1], DM[2], DM[3], D2, D4],
};
export const LANDMARKS = [
  { type: 'watchtower', raw: 'k6_lm_ruins_v1/raw_0.png', pal: 'ruin', remap: { [D4]: T[0], [D5]: T[1], [D6]: T[2], [T[2]]: KC[3] } },
  { type: 'obelisk', raw: 'k6_lm_ruins_v1/raw_13.png', pal: 'ruin' },
  // w6: retired from the manifest (a grey dome with a dark door reads as the stage's destructible shutter bunker);
  // still packed so the sheet layout and landmarks.png stay byte-identical
  { type: 'bunker_ruin', raw: 'k6_lm_ruins_v1/raw_18.png', pal: 'ruin', retired: true },
  { type: 'tents', raw: 'k6_lm_camp_v1/raw_15.png', pal: 'tents' },
  { type: 'well', raw: 'k6_lm_camp_v1/raw_5.png', pal: 'well' },
  { type: 'supply_dump', raw: 'k6_lm_camp_v1/raw_6.png', pal: 'dump' },
  { type: 'wreck', coded: () => codedWreck() },
  { type: 'radar_bastion', coded: () => codedRadarBastion() },
];

/** Paint parts (polygons with a 4-step ramp and a height) with top-left lit / bottom-right shaded rims. */
function paintParts(w, h, parts) {
  const id = new Int16Array(w * h).fill(-1);
  const inPoly = (pts, x, y) => {
    let c = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  parts.forEach((p, k) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const X = x + 0.5, Y = y + 0.5;
      const hit = p.poly ? inPoly(p.poly, X, Y) : p.fn(X, Y);
      if (hit) id[y * w + x] = k;
    }
  });
  const img = newImg(w, h);
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? -1 : id[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = at(x, y);
    if (k < 0) continue;
    const p = parts[k];
    const z = (q) => (q < 0 ? -1 : parts[q].z);
    const lit = [at(x - 1, y), at(x, y - 1)].some((q) => q !== k && z(q) < p.z);
    const dark = [at(x + 1, y), at(x, y + 1)].some((q) => q !== k && z(q) < p.z);
    const out = [at(x + 1, y), at(x, y + 1), at(x + 1, y + 1)].some((q) => q < 0);
    let c = p.ramp[1];
    if (p.tex) c = p.tex(x, y) ?? c;
    if (lit) c = p.ramp[2];
    if (lit && p.ramp[3] && (at(x - 1, y - 1) < 0 || z(at(x - 1, y - 1)) < p.z)) c = p.ramp[3];
    if (dark) c = p.ramp[0];
    if (out && !p.noOutline) c = K;
    put(img, x, y, c);
  }
  return img;
}

/** Half-buried crashed aircraft: long fuselage and one wing out of a dune, nose buried, tail fin up, scorched. */
function codedWreck() {
  const W = 48, H = 42;
  const metal = [STEEL[1], STEEL[2], STEEL[3], STEEL[4]];
  const ang = -0.68, ca = Math.cos(ang), sa = Math.sin(ang);
  const R = (pts) => pts.map(([x, y]) => [22 + x * ca - y * sa, 22 + x * sa + y * ca]);
  // local frame: +x toward the buried nose (north-east after rotation), +y to the starboard side
  const fus = R([[-19, -3], [-6, -4], [12, -4], [16, -2], [16, 2], [12, 4], [-6, 4], [-19, 2]]);
  const wing = R([[-3, 3], [5, 3], [7, 19], [2, 20], [-4, 17]]);
  const stub = R([[-2, -3], [4, -3], [3, -8], [-1, -8]]);
  const tailH = R([[-19, -7], [-15, -7], [-14, 7], [-18, 7]]);
  const fin = R([[-20, -1], [-13, -1], [-13, 1], [-20, 1]]);
  const moundC = [33, 12];
  const mound = (x, y) => {
    const dx = x - moundC[0], dy = y - moundC[1];
    return (dx / 13) ** 2 + (dy / 10) ** 2 + 0.08 * Math.sin(x * 0.9 + y * 0.6) <= 1;
  };
  const parts = [
    { z: 2, ramp: metal, poly: fus, tex: (x, y) => ((x + y) % 6 === 0 ? STEEL[1] : null) },
    { z: 3, ramp: metal, poly: wing, tex: (x, y) => ((x - y) % 5 === 0 ? STEEL[1] : null) },
    { z: 3, ramp: metal, poly: stub },
    { z: 3, ramp: metal, poly: tailH },
    { z: 4, ramp: [STEEL[1], STEEL[3], STEEL[4], STEEL[4]], poly: fin },
    { z: 5, ramp: [D2, D5, D6, D6], fn: mound, noOutline: true, tex: (x, y) => {
      const dx = x - moundC[0], dy = y - moundC[1];
      return dx + dy > 6 ? D2 : dx + dy > 2 ? D3 : null; // lee side of the mound in shade
    } },
  ];
  const img = paintParts(W, H, parts);
  // scorch, torn panels and a cockpit hole
  for (const [x, y, c] of [[24, 20, K], [25, 20, K], [24, 21, OXIDE[1]], [21, 23, OXIDE[2]], [16, 28, K], [17, 27, OXIDE[1]], [28, 15, K], [27, 16, OXIDE[2]], [22, 30, OXIDE[1]], [26, 32, OXIDE[2]]]) put(img, x, y, c);
  return img;
}

/** Wall bastion with a lattice radar mast and dish, built from the rampart painter. */
function codedRadarBastion() {
  const W = 44, H = 44;
  const base = newImg(W, H);
  const inF = (x, y) => x >= 4 && x < 36 && y >= 4 && y < 34;
  const { ovl } = paintRampart(base, inF);
  const img = ovl;
  // mast: 6x6 lattice footing in the middle of the bastion, dish tilted toward the north-east
  const mx = 18, my = 16;
  for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
    const edge = x === 0 || y === 0 || x === 6 || y === 6, diag = x === y || x + y === 6;
    if (edge || diag) put(img, mx + x, my + y, x === 6 || y === 6 ? K : (x === 0 || y === 0) ? STEEL[4] : STEEL[2]);
  }
  for (let y = -10; y <= 10; y++) for (let x = -12; x <= 12; x++) {
    const e = (x / 11.5) ** 2 + (y / 8.5) ** 2;
    if (e > 1) continue;
    const cx = mx + 5 + x, cy = my - 2 + y;
    const inner = (x / 9) ** 2 + (y / 6.5) ** 2;
    let c = inner <= 1 ? ((x + y) % 4 === 0 ? STEEL[1] : STEEL[2]) : STEEL[3];
    if (inner > 1 && (x < 0 || y < 0) && x + y < -4) c = STEEL[4];
    if (e > 0.82 && x + y > 3) c = K;
    put(img, cx, cy, c);
  }
  for (const [x, y] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1]]) put(img, mx + 5 + x, my - 2 + y, x === 0 && y === 0 ? UNITS.glass[3] : STEEL[4]);
  return img;
}

async function buildLandmark(spec) {
  const { addHardCastShadow, buildPaletteEntries, cleanImage } = await clean();
  let img;
  if (spec.coded) {
    img = spec.coded();
    // convert the rampart painter's shadow marker into ordinary sprite shadow before the cast pass
    for (let i = 0; i < img.width * img.height; i++) if (img.data[i * 4 + 3] === 128) img.data[i * 4 + 3] = 0;
    img = trimAlphaBox(img);
  } else {
    const raw = trimAlphaBox(readPng(join(DEFAULT_RAW_DIR, spec.raw)));
    img = cleanImage(raw, { paletteEntries: buildPaletteEntries(LM_PAL[spec.pal]), maxColors: 16, orphanPasses: 2, removeStraySpecks: true, selectiveOutline: true, outlineHex: K, shadowThreshold: 0.1 }).image;
    // sandstone that matches the sand it stands on steps one tone darker so the set-piece separates from the ground
    if (spec.remap) img = recolour(img, spec.remap);
  }
  return addHardCastShadow(img, { dx: 7, dy: 7, shadowHex: K, shadowAlpha: LM_SHADOW_ALPHA });
}

export async function buildLandmarks() {
  const out = [];
  for (const spec of LANDMARKS) out.push({ spec, img: await buildLandmark(spec) });
  return out;
}

/* ------------------------------------------------------------------ */
/* Coded wall system (exact geometry)                                  */
/* ------------------------------------------------------------------ */
// Walls live on the corner (vertex) grid like the Wang sets: a tile's 4 corners NW=1, NE=2, SW=4, SE=8 say whether
// that vertex is wall; each 8x8 quadrant of the tile belongs to its corner, so a single line of wall vertices is a
// 16 px thick wall and every tile is fully determined by its own 4 corners (anything within 8 px outside the tile
// belongs to the same vertices). Light comes from the top-left; raised ramparts show a south face and throw a hard
// 7 px shadow to the lower-right that always ends inside the same tile.

export const TS = 16;
export const WALL_SHADOW = 7;
const FACE_H = 5;

/** Footprint over a canvas: fn(x, y) -> bool (canvas coordinates). */
function quadFootprint(mask, ox, oy) {
  return (x, y) => {
    const qx = x - ox < 8 ? 0 : 1, qy = y - oy < 8 ? 0 : 1;
    return ((mask >> (qy * 2 + qx)) & 1) === 1;
  };
}

/**
 * Paint a rampart over `base` (an opaque terrain canvas). `inF(x,y)` is the wall footprint; `deco(x,y)` may return
 * a feature id ('tower', 'gate', 'pillar') that replaces the plain top. Returns {img, overlay} where overlay is the
 * same wall art on transparent ground with shadow pixels as #0b0d1a alpha 128 (remap marker).
 */
export function paintRampart(base, inF, { deco = () => null, region = null } = {}) {
  const W = base.width, H = base.height;
  const img = crop(base, 0, 0, W, H);
  const ovl = newImg(W, H);
  const inside = (x, y) => inF(x, y);
  const faceRow = (x, y) => { for (let k = 1; k <= FACE_H; k++) if (!inside(x, y + k)) return FACE_H - k; return -1; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (region && !region(x, y)) continue;
    if (!inside(x, y)) {
      let sh = false;
      for (let d = 1; d <= WALL_SHADOW && !sh; d++) if (inside(x - d, y - d)) sh = true;
      if (!sh && inside(x - 1, y) ) sh = true; // contact under the east face
      if (sh) { put(img, x, y, shade(hexAt(base, x, y))); put(ovl, x, y, K, 128); }
      continue;
    }
    const f = deco(x, y);
    let c;
    const r = faceRow(x, y);
    const nN = !inside(x, y - 1), nW = !inside(x - 1, y), nE = !inside(x + 1, y);
    if (r >= 0) {
      // south face: sandstone courses in shade
      if (nE) c = K;
      else if (r === 0) c = C[1];
      else if (r === FACE_H - 1) c = C[2];
      else {
        const course = r <= 2 ? 0 : 3;
        const joint = (x + course) % 6 === 0;
        c = joint ? C[3] : r === 2 ? T[0] : (r === 1 ? C[3] : T[0]);
        if (r === 2) c = C[3];
        if (r === 1 || r === 3) c = joint ? C[2] : T[0];
      }
      if (f === 'gate') c = r === 0 ? K : (x % 3 === 0 ? I[0] : I[1]);
      if (f === 'gate' && r === FACE_H - 1) c = K;
      if (f === 'tower' && !nE && r >= 1 && r <= 3 && (x % 4 === 1)) c = C[2];
    } else if (f === 'gate') {
      // iron gate leaves set between the pillars: planks running across the passage, dark seam in the middle
      const cx = deco.gateCentre?.(x, y) ?? 0;
      c = cx === 0 ? K : ((deco.gateAxis === 'v' ? y : x) % 3 === 0 ? I[0] : I[1]);
      if (nN) c = I[1];
    } else if (f === 'pillar' || f === 'tower') {
      // raised sandstone block: bright top-left bevel, dark lower-right rim, inner hatch on towers
      const nS = faceRow(x, y + 1) >= 0 || !inside(x, y + 1);
      const ins = (dx, dy) => deco(x + dx, y + dy) === f && inside(x + dx, y + dy) && faceRow(x + dx, y + dy) < 0;
      if (!ins(0, -1) || !ins(-1, 0)) c = T[2];
      else if (!ins(1, 0) || !ins(0, 1)) c = nS ? T[0] : C[3];
      else c = T[1];
      if (f === 'tower' && deco.hatch?.(x, y)) c = deco.hatch(x, y);
      if (nE) c = K;
    } else {
      // walkway top: lit bevel N + W, merlons along the windward (N, W) parapet, slab joints, dark east lip
      const fr = faceRow(x, y + 1);
      const mN = (() => { for (let k = 1; k <= 3; k++) if (!inside(x, y - k)) return k; return 0; })();
      const mW = (() => { for (let k = 1; k <= 3; k++) if (!inside(x - k, y)) return k; return 0; })();
      const merlonN = mN > 0 && Math.floor((x + 1) / 3) % 2 === 0;
      const merlonW = mW > 0 && Math.floor((y + 1) / 3) % 2 === 0;
      if (nE) c = K;
      else if (fr >= 0 || !inside(x, y + 1)) c = KC[0];
      else if (mN === 1 || mW === 1) c = (merlonN || merlonW) ? KC[3] : KC[2];
      else if (merlonN && mN <= 2) c = mN === 2 ? T[2] : T[1];
      else if (merlonW && mW <= 2) c = mW === 2 ? T[2] : T[1];
      else if ((mN === 3 && Math.floor(x / 3) % 2 === 0 && x % 3 === 0) || (mW === 3 && Math.floor(y / 3) % 2 === 0 && y % 3 === 0)) c = C[3];
      else if (mN === 3 || mW === 3) c = (mN === 3 && Math.floor((x) / 3) % 2 === 0) || (mW === 3 && Math.floor((y) / 3) % 2 === 0) ? KC[0] : KC[1];
      else {
        const dist = (dx, dy) => { for (let k = 1; k <= 16; k++) if (!inside(x + dx * k, y + dy * k)) return k; return 17; };
        const horiz = Math.min(dist(0, -1), dist(0, 1)) <= Math.min(dist(-1, 0), dist(1, 0));
        c = (horiz ? ((x % 10) + 10) % 10 === 5 : ((y % 10) + 10) % 10 === 5) ? KC[0] : KC[1];
      }
    }
    put(img, x, y, c); put(ovl, x, y, c);
  }
  return { img, ovl };
}

/** Paint a sunken trench: dark floor, shaded N/W inner walls, lit E inner wall, sandbag parapet on the N/W rim. */
export function paintTrench(base, inF, { deco = () => null, region = null, lip = D6 } = {}) {
  const W = base.width, H = base.height;
  const img = crop(base, 0, 0, W, H);
  const ovl = newImg(W, H);
  const inside = (x, y) => inF(x, y);
  const BAG = 3;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (region && !region(x, y)) continue;
    let c = null, shadowed = false;
    if (inside(x, y)) {
      let dN = 99, dW = 99, dE = 99, dS = 99;
      for (let k = 1; k <= 6; k++) { if (dN === 99 && !inside(x, y - k)) dN = k; if (dW === 99 && !inside(x - k, y)) dW = k; if (dE === 99 && !inside(x + k, y)) dE = k; if (dS === 99 && !inside(x, y + k)) dS = k; }
      if (dN <= 4) c = dN === 1 ? K : dN === 2 ? C[2] : (x % 4 === 0 ? C[1] : C[2]); // north inner wall (faces south): plank revetment in shade
      else if (dW <= 2) c = dW === 1 ? K : C[0];
      else if (dE === 1) c = C[4];
      else if (dE === 2) c = C[3];
      else if (dS === 1) c = C[3];
      else {
        let sh = false;
        for (let d = 1; d <= 3 && !sh; d++) if (!inside(x - d, y - d)) sh = true;
        // floor: large plates with a lighter seam and a lit top-left lip on every plate, deep shade under the rim
        const px = ((x % 8) + 8) % 8, py = ((y % 8) + 8) % 8;
        c = sh ? C[0] : px === 7 || py === 7 ? C[1] : px === 0 || py === 0 ? C[3] : C[2];
        if (!sh && px >= 3 && px <= 4 && py >= 3 && py <= 4 && ((Math.floor(x / 8) + Math.floor(y / 8)) % 3 === 0)) c = px === 3 && py === 3 ? C[1] : C[0]; // drain grate
      }
      const f = deco(x, y);
      if (f === 'gate') c = (deco.gateAxis === 'v' ? y : x) % 3 === 0 ? T[0] : T[1]; // plank bridge over the trench
      if (f === 'tower') c = deco.hatch?.(x, y) ?? c;
    } else {
      // outside the trench: sandbag parapet hugging the N and W rims, rim lip on S/E, shadow from bags into sand
      let dS = 99, dE = 99;
      for (let k = 1; k <= BAG; k++) { if (dS === 99 && inside(x, y + k)) dS = k; if (dE === 99 && inside(x + k, y)) dE = k; }
      const bagN = dS <= BAG, bagW = dE <= BAG;
      if (bagN || bagW) {
        const along = bagN ? x : y, d = bagN ? dS : dE;
        const ph = Math.floor((along + (bagN ? 0 : 2)) / 4) % 2, u = (along + (bagN ? 0 : 2)) % 4;
        if (d === BAG) c = u === 0 ? D3 : T[2];
        else if (d === 1) c = u === 3 ? K : C[3];
        else c = u === 3 ? T[0] : (u === 0 ? T[2] : T[1]);
        void ph;
      } else if (inside(x, y - 1) || inside(x - 1, y)) {
        c = lip; // sunlit S/E rim lip
      } else {
        // bags cast a short shadow down-right onto the sand
        for (let d = 1; d <= 2 && !shadowed; d++) {
          const ox = x - d, oy = y - d;
          let b = false;
          for (let k = 1; k <= BAG; k++) if (inside(ox, oy + k) || inside(ox + k, oy)) b = true;
          if (b && !inside(ox, oy)) shadowed = true;
        }
        if (shadowed) { put(img, x, y, shade(hexAt(base, x, y))); put(ovl, x, y, K, 128); }
        continue;
      }
    }
    put(img, x, y, c); put(ovl, x, y, c);
  }
  return { img, ovl };
}

/** A tiled terrain canvas from one 16x16 tile. */
export function tiledCanvas(tile, w, h) {
  const im = newImg(w, h);
  for (let y = 0; y < h; y += TS) for (let x = 0; x < w; x += TS) blit(im, tile, x, y, true);
  return im;
}

const CORNERS = (m) => ({ NW: m & 1 ? 'upper' : 'lower', NE: m & 2 ? 'upper' : 'lower', SW: m & 4 ? 'upper' : 'lower', SE: m & 8 ? 'upper' : 'lower' });

/**
 * The wall kit for one style over the sand base tile: 16 Wang corner tiles, end caps (2-tile pairs per direction),
 * gates (2-tile pairs, horizontal and vertical walls) and a bastion. Each entry has an opaque baked tile and an
 * overlay tile.
 */
export function buildWallKit(style, sand) {
  const paint = style === 'rampart' ? paintRampart : paintTrench;
  const out = [];
  const canvasFor = (vw, vh) => tiledCanvas(sand, (vw + 1) * TS, (vh + 1) * TS);
  // vertex-set renderer: canvas origin at vertex (0,0) - 8 px; tiles sit at (8 + i*16, 8 + j*16)
  const render = (verts, vw, vh, deco) => {
    const base = canvasFor(vw, vh);
    const isV = (i, j) => verts.has(`${i},${j}`);
    const inF = (x, y) => { const i = Math.floor(x / TS), j = Math.floor(y / TS); return isV(i, j); };
    return paint(base, inF, { deco });
  };
  // 16 corner tiles: each rendered from its own 2x2 vertex set, then cut from the centre
  for (let m = 0; m < 16; m++) {
    const verts = new Set();
    if (m & 1) verts.add('0,0'); if (m & 2) verts.add('1,0'); if (m & 4) verts.add('0,1'); if (m & 8) verts.add('1,1');
    const { img, ovl } = render(verts, 1, 1, () => null);
    out.push({ id: `${style}_m${String(m).padStart(2, '0')}`, role: 'wang', maskBits: m, corners: CORNERS(m), img: crop(img, 8, 8, TS, TS), ovl: crop(ovl, 8, 8, TS, TS) });
  }
  // Courts (rampart only): thick wall masses become a raised rampart ring around a sunken charcoal court. A court
  // vertex is a wall vertex whose 8 neighbours are all wall, so court tiles always have 4 wall corners; maskBits here
  // are the court corners.
  if (style === 'rampart') {
    for (let m = 1; m < 16; m++) {
      const all = new Set(['0,0', '1,0', '0,1', '1,1']);
      const { img } = render(all, 1, 1, () => null);
      const inC = quadFootprint(m, 8, 8);
      const res = paintTrench(img, inC, { lip: KC[3] });
      // overlay = the full tile (walls cover everything) with no remap markers
      const tile = crop(res.img, 8, 8, TS, TS);
      out.push({ id: `rampart_court_m${String(m).padStart(2, '0')}`, role: 'court', maskBits: m, corners: CORNERS(m), img: tile, ovl: crop(tile, 0, 0, TS, TS) });
    }
  }
  // End caps: a 1-vertex wall ending at vertex (1,1) of a 3x3 vertex window; emit the two tiles the cap spans.
  const towerDeco = (cx, cy) => {
    const f = (x, y) => (Math.abs(x - cx) <= 7 && Math.abs(y - cy) <= 7 ? 'tower' : null);
    f.hatch = (x, y) => {
      const dx = x - cx, dy = y - cy;
      if (dx >= -2 && dx <= 1 && dy >= -3 && dy <= 0) return dx === -2 || dy === -3 ? K : C[1];
      return null;
    };
    return f;
  };
  const ends = { e: [[0, 1], [1, 1]], w: [[1, 1], [2, 1]], s: [[1, 0], [1, 1]], n: [[1, 1], [1, 2]] };
  for (const [dir, vs] of Object.entries(ends)) {
    const verts = new Set(vs.map((v) => v.join(',')));
    const cap = dir === 'e' ? [1, 1] : dir === 'w' ? [1, 1] : dir === 's' ? [1, 1] : [1, 1];
    const deco = towerDeco(cap[0] * TS + 8, cap[1] * TS + 8);
    const { img, ovl } = render(verts, 2, 2, deco);
    // the cap vertex (1,1) touches tiles (0,0),(1,0),(0,1),(1,1); keep the two on the open side
    const tiles = { e: [[1, 0], [1, 1]], w: [[0, 0], [0, 1]], s: [[0, 1], [1, 1]], n: [[0, 0], [1, 0]] }[dir];
    for (const [ti, tj] of tiles) {
      const m = [[0, 0], [1, 0], [0, 1], [1, 1]].reduce((acc, [di, dj], k) => acc | (verts.has(`${ti + di},${tj + dj}`) ? 1 << k : 0), 0);
      out.push({ id: `${style}_end_${dir}_${ti}${tj}`, role: `end_${dir}`, maskBits: m, corners: CORNERS(m), img: crop(img, 8 + ti * TS, 8 + tj * TS, TS, TS), ovl: crop(ovl, 8 + ti * TS, 8 + tj * TS, TS, TS) });
    }
  }
  // Gates: wall through vertices (0..2, 1) (horizontal) or (1, 0..2) (vertical); gate at vertex (1,1).
  for (const axis of ['h', 'v']) {
    const verts = new Set([0, 1, 2].map((k) => (axis === 'h' ? `${k},1` : `1,${k}`)));
    const cx = TS + 8, cy = TS + 8;
    const deco = (x, y) => {
      const a = axis === 'h' ? x - cx : y - cy, b = axis === 'h' ? y - cy : x - cx;
      if (Math.abs(b) > 8) return null;
      if (a >= -8 && a < -4) return 'pillar';
      if (a > 3 && a <= 7) return 'pillar';
      if (a >= -4 && a <= 3) return 'gate';
      return null;
    };
    deco.gateAxis = axis;
    deco.gateCentre = (x, y) => ((axis === 'h' ? x - cx : y - cy) === 0 ? 0 : 1);
    const { img, ovl } = render(verts, 2, 2, deco);
    for (const [ti, tj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const m = [[0, 0], [1, 0], [0, 1], [1, 1]].reduce((acc, [di, dj], k) => acc | (verts.has(`${ti + di},${tj + dj}`) ? 1 << k : 0), 0);
      out.push({ id: `${style}_gate_${axis}_${ti}${tj}`, role: `gate_${axis}`, maskBits: m, corners: CORNERS(m), img: crop(img, 8 + ti * TS, 8 + tj * TS, TS, TS), ovl: crop(ovl, 8 + ti * TS, 8 + tj * TS, TS, TS) });
    }
  }
  return out;
}

/** Cast-shadow strip masks (lengths 6, 8, 10) for walls/bastions taller than the in-tile 7 px shadow. */
export function buildShadowStrips(sand) {
  const out = [];
  const shapes = {
    e: (x) => x,                         // wall along the tile's west edge
    s: (x, y) => y,                      // wall along the north edge
    corner: (x, y) => Math.max(x, y),    // convex wall corner beyond the NW corner
    e_start: (x, y) => (x <= y ? x : 99),  // vertical wall that begins at the tile's top edge
    s_start: (x, y) => (y <= x ? y : 99),  // horizontal wall that begins at the tile's left edge
  };
  for (const L of [6, 8, 10]) for (const [name, f] of Object.entries(shapes)) {
    const img = crop(sand, 0, 0, TS, TS), ovl = newImg(TS, TS);
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) if (f(x, y) < L) { put(img, x, y, shade(hexAt(sand, x, y))); put(ovl, x, y, K, 128); }
    out.push({ id: `shadow_${name}_${L}`, role: `shadow_${name}`, length: L, img, ovl });
  }
  return out;
}

/** Windward sand drifts piled against walls (wind from the north-west): RGBA overlays for the Wang wall tiles. */
export function buildDrifts() {
  const out = [];
  const lobes = (along, salt) => 2 + Math.round(2.5 * (0.5 + 0.5 * Math.sin(along * 0.9 + salt)) + hash(along >> 2, salt, 7) * 1.5);
  const paintDrift = (inDrift, depth, away = () => false) => {
    const im = newImg(TS, TS);
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
      if (!inDrift(x, y)) continue;
      const nwEdge = !inDrift(x - 1, y) || !inDrift(x, y - 1);
      const seEdge = (!inDrift(x + 1, y) || !inDrift(x, y + 1)) && away(x, y);
      const d = depth(x, y);
      put(im, x, y, nwEdge ? D6 : seEdge ? D3 : d < 2 ? D6 : D5);
    }
    return im;
  };
  // north edge of a wall at y = 8 (tiles whose SW+SE corners are wall): mound on the sand, spilling over the parapet
  const n = (salt) => paintDrift((x, y) => x >= 0 && x < TS && y >= 8 - lobes(x, salt) && y <= 8 + Math.max(0, lobes(x, salt) - 3) && y < TS, (x, y) => Math.abs(y - 8));
  const w = (salt) => paintDrift((x, y) => y >= 0 && y < TS && x >= 8 - lobes(y, salt) && x <= 8 + Math.max(0, lobes(y, salt) - 3) && x < TS, (x, y) => Math.abs(x - 8));
  // outer NW corner of a wall whose top-left is at (8, 8)
  const nw = (salt) => paintDrift((x, y) => {
    if (x < 0 || y < 0 || x >= TS || y >= TS) return false;
    const r = Math.hypot(x - 9, y - 9);
    return (r <= 4 + lobes(x + y, salt) * 0.6 && (x <= 10 || y <= 10)) || (y >= 8 - lobes(x, salt) && y <= 9 && x >= 8) || (x >= 8 - lobes(y, salt) && x <= 9 && y >= 8);
  }, (x, y) => Math.hypot(x - 9, y - 9) / 3, () => false);
  // free-standing drift lump on open sand (rippled mound with its own tiny shadow side)
  const lump = (salt) => paintDrift((x, y) => {
    const dx = (x - 8) / (6 + hash(salt, 1) * 1.5), dy = (y - 9) / (3.5 + hash(salt, 2));
    return dx * dx + dy * dy + 0.12 * Math.sin(x * 1.3 + salt) <= 1;
  }, (x, y) => Math.hypot(x - 8, y - 9) / 2, () => true);
  for (let v = 0; v < 2; v++) {
    out.push({ id: `drift_n_${v}`, role: 'drift_n', img: n(v * 3.1 + 1) });
    out.push({ id: `drift_w_${v}`, role: 'drift_w', img: w(v * 2.3 + 2) });
    out.push({ id: `drift_nw_${v}`, role: 'drift_nw', img: nw(v * 1.7 + 3) });
    out.push({ id: `drift_lump_${v}`, role: 'drift_lump', img: lump(v + 4) });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* CLI                                                                 */
/* ------------------------------------------------------------------ */


/* ------------------------------------------------------------------ */
/* Scene composer (mock screens) + evidence                            */
/* ------------------------------------------------------------------ */

const BULLET = ['..kkkkkk..', '.kkMMmMkk.', '.kMmWWmMk.', '.kMmWWWmk.', '.kMmWWWmk.', '.kkMmmMMk.', '..kkMMMkk.', '...kkkkk..'];
const SHOT = ['..AAd..', '.AWhdd.', 'AAWhddk', 'AAWhddk', 'AAhhddk', '.Ahhddk', '.AAAddk', '.AAAddk', '.AAAddk', 'kAAAddk', '..AAdk.', '.kdA.k.', '...dk..', '..kkk..'];
const FX = { k: '#160520', M: '#d41ae8', m: '#ff38d4', W: '#ffffff', A: '#08e8dc', d: '#0096a8', h: '#8efcff' };
const SHOTK = { ...FX, k: '#0b0d1a' };
function stampChars(img, rows, x0, y0, map) {
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (map[ch]) put(img, x0 + x, y0 + y, map[ch]); }));
}

function blendOver(dst, src, dx, dy) {
  for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
    const X = dx + x, Y = dy + y;
    if (X < 0 || Y < 0 || X >= dst.width || Y >= dst.height) continue;
    const o = (y * src.width + x) * 4, a = src.data[o + 3] / 255;
    if (!a) continue;
    const d = (Y * dst.width + X) * 4;
    for (let k = 0; k < 3; k++) dst.data[d + k] = Math.round(dst.data[d + k] * (1 - a) + src.data[o + k] * a);
    dst.data[d + 3] = 255;
  }
}

/** Overlay a kit overlay tile: opaque pixels replace, alpha-128 markers remap the ground through castShadow. */
function overlayTile(dst, ovl, dx, dy) {
  for (let y = 0; y < ovl.height; y++) for (let x = 0; x < ovl.width; x++) {
    const a = alphaAt(ovl, x, y);
    if (!a) continue;
    if (a === 128) put(dst, dx + x, dy + y, shade(hexAt(dst, dx + x, dy + y)));
    else put(dst, dx + x, dy + y, hexAt(ovl, x, y));
  }
}

/**
 * Compose a 270x360 screen from vertex grids. ground(i, j) -> material at vertex (i, j) (vertex spacing 16 px);
 * wall(i, j) -> bool. Every ground tile comes from the kit (base or Wang), walls from the overlay wall tiles.
 */
export function composeScene(k, { ground, wall = () => false, wallStyle = 'rampart', stamps = [], landmarks = [], drifts = true, seed = 1, gates = [] }) {
  const COLS = 17, ROWS = 23;
  const im = newImg(COLS * TS, ROWS * TS);
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
    const c = [ground(i, j), ground(i + 1, j), ground(i, j + 1), ground(i + 1, j + 1)];
    blit(im, k.groundTile(c, hash(i, j, seed)), i * TS, j * TS, true);
  }
  for (const st of stamps) blit(im, k.dunes[st.id], st.x, st.y);
  const gateAt = new Map();
  for (const g of gates) for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) gateAt.set(`${g.i - 1 + di},${g.j - 1 + dj}`, `${wallStyle}_gate_${g.axis}_${di}${dj}`);
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
    const m = (wall(i, j) ? 1 : 0) | (wall(i + 1, j) ? 2 : 0) | (wall(i, j + 1) ? 4 : 0) | (wall(i + 1, j + 1) ? 8 : 0);
    if (!m) continue;
    const gid = gateAt.get(`${i},${j}`);
    const court = (a, b) => { for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (!wall(a + di, b + dj)) return false; return true; };
    const cm = m === 15 && wallStyle === 'rampart' ? (court(i, j) ? 1 : 0) | (court(i + 1, j) ? 2 : 0) | (court(i, j + 1) ? 4 : 0) | (court(i + 1, j + 1) ? 8 : 0) : 0;
    const id = gid ?? (cm ? `rampart_court_m${String(cm).padStart(2, '0')}` : `${wallStyle}_m${String(m).padStart(2, '0')}`);
    overlayTile(im, k.wall[id].ovl, i * TS, j * TS);
    if (!drifts) continue;
    const r = hash(i, j, seed + 5);
    const pick = (role) => k.drift[`${role}_${r < 0.5 ? 0 : 1}`];
    if (m === 12 && r < 0.6) blit(im, pick('drift_n'), i * TS, j * TS);
    else if (m === 10 && r < 0.6) blit(im, pick('drift_w'), i * TS, j * TS);
    else if (m === 8) blit(im, pick('drift_nw'), i * TS, j * TS);
  }
  for (const lm of landmarks) blendOver(im, k.landmarks[lm.id], lm.x, lm.y);
  return crop(im, 0, 0, 270, 360);
}

/** Composite sample enemy bullets (magenta) and player shots (aqua) onto a screen copy. */
function withFire(screen, seed) {
  const out = crop(screen, 0, 0, screen.width, screen.height);
  for (let n = 0; n < 14; n++) stampChars(out, BULLET, 12 + Math.floor(hash(n, 1, seed) * 245), 10 + Math.floor(hash(n, 2, seed) * 330), FX);
  for (let n = 0; n < 5; n++) {
    const x = 40 + Math.floor(hash(n, 3, seed) * 180), y = 40 + Math.floor(hash(n, 4, seed) * 260);
    for (let r = 0; r < 3; r++) { stampChars(out, SHOT, x, y + r * 22, SHOTK); stampChars(out, SHOT, x + 10, y + r * 22, SHOTK); }
  }
  return out;
}

/** Everything the composer needs, built from the kit pieces. */
export async function kitContext() {
  const org = await buildOrganic();
  const find = (pair, m) => org.find((t) => t.pair === pair && t.mask === m).img;
  const base = {
    sand: [find('sand_hardpan', 0), find('sand_reg', 0), find('sand_grass', 0), find('wadi_sand', 15)],
    hardpan: [find('sand_hardpan', 15)], reg: [find('sand_reg', 15)], wadi: [find('wadi_sand', 0)],
    grass: [find('sand_grass', 15), find('pool_grass', 15)], pool: [find('pool_grass', 0)],
  };
  const groundTile = (c, r) => {
    const mats = [...new Set(c)];
    if (mats.length === 1) { const v = base[mats[0]]; return v[Math.floor(r * v.length) % v.length]; }
    for (const [pair, [, lower, upper]] of Object.entries(WANG)) {
      if (mats.length === 2 && mats.includes(lower) && mats.includes(upper)) {
        const m = c.reduce((acc, mat, q) => acc | (mat === upper ? 1 << q : 0), 0);
        return find(pair, m);
      }
    }
    return base[c[0]][0];
  };
  const sand0 = base.sand[0];
  const wall = {};
  for (const style of ['rampart', 'trench']) for (const e of buildWallKit(style, sand0)) wall[e.id] = e;
  const drift = Object.fromEntries(buildDrifts().map((d) => [d.id, d.img]));
  const dunes = Object.fromEntries(buildDunes().map((d) => [d.id, d.img]));
  const lms = await buildLandmarks();
  const landmarks = Object.fromEntries(lms.map((l) => [l.spec.type, l.img]));
  return { org, base, groundTile, wall, drift, dunes, landmarks, lms };
}

/** Classic Stage 6 semantic rows (row 0 = stage start), decoded from the content file for the maze mock. */
function stage6Rows() {
  const src = readFileSync(join(REPO_ROOT, 'src/content/classic/classicTilemaps.ts'), 'utf8');
  const block = src.slice(src.indexOf('  classic_s6: [', src.indexOf('CLASSIC_STAGE_ROW_DATA')));
  const body = block.slice(block.indexOf('[') + 1, block.indexOf('],'));
  const rows = [];
  for (const m of body.matchAll(/'(?:(\d+)\*)?([a-y]{20})'/g)) for (let n = 0; n < Number(m[1] ?? 1); n++) rows.push(m[2]);
  return rows;
}

export function mockScenes() {
  const ellipse = (cx, cy, rx, ry, wob = 0, salt = 0) => (i, j) => ((i - cx) / rx) ** 2 + ((j - cy) / ry) ** 2 + wob * Math.sin(i * 1.7 + j * 1.1 + salt) <= 1;
  // 1. open dunes: ridges and barchans on sand, a hard-pan pan, a rocky reg shelf and a dry wadi
  const pan = ellipse(4, 5, 3.4, 2.4, 0.15, 1), reg = ellipse(16, 14, 3.6, 4.2, 0.2, 2);
  const wadi = (i, j) => Math.abs(j - (17 + 2.2 * Math.sin(i * 0.45))) <= 1.1 && i <= 12;
  const dunes = {
    ground: (i, j) => (pan(i, j) ? 'hardpan' : reg(i, j) ? 'reg' : wadi(i, j) ? 'wadi' : 'sand'),
    stamps: [{ id: 'dune_ridge_l', x: 92, y: 2 }, { id: 'dune_barchan_m', x: 20, y: 120 }, { id: 'dune_ridge_m', x: 120, y: 120 }, { id: 'dune_barchan_s', x: 150, y: 214 }, { id: 'dune_ridge_s', x: 8, y: 300 }],
    landmarks: [{ id: 'obelisk', x: 200, y: 318 }, { id: 'wreck', x: 60, y: 226 }],
    seed: 11,
  };
  // 2. maze: the real Stage 6 wall cells (FORTRESS_WALL = 'q') resampled onto the 16 px vertex grid
  const rows = stage6Rows();
  const r0 = 144;
  const isWall = (i, j) => {
    const worldY = (22 - j) * 16;
    const row = r0 + Math.floor(worldY / 16), col = Math.min(19, Math.floor((i * 16) / 13.5));
    return rows[row]?.[col] === 'q';
  };
  const maze = {
    ground: () => 'sand', wall: isWall, wallStyle: 'rampart', seed: 22,
    stamps: [], landmarks: [{ id: 'radar_bastion', x: 204, y: 150 }, { id: 'supply_dump', x: 8, y: 6 }],
  };
  const trench = { ...maze, wallStyle: 'trench', seed: 23 };
  // 3. oasis: grass ring around a pool, palms well, tents, dunes around
  const grass = ellipse(8, 11, 5.2, 4.6, 0.18, 3), pool = ellipse(8.3, 11.4, 2.6, 2.2, 0.12, 4);
  const oasis = {
    ground: (i, j) => (pool(i, j) ? 'pool' : grass(i, j) ? 'grass' : (j > 19 && i > 9) ? 'reg' : 'sand'),
    stamps: [{ id: 'dune_ridge_flat', x: 120, y: 0 }, { id: 'dune_barchan_s', x: 4, y: 12 }, { id: 'dune_ridge_s', x: 10, y: 286 }],
    landmarks: [{ id: 'well', x: 206, y: 178 }, { id: 'tents', x: 30, y: 246 }, { id: 'watchtower', x: 200, y: 66 }, { id: 'obelisk', x: 170, y: 268 }],
    seed: 33,
  };
  return { dunes, maze, trench, oasis };
}

/** Stage 2 reference frame: one 540x720 panel of the approved Stage 2 strip, nearest-downscaled to 270x360. */
function stage2Frame(panel = 0) {
  const strip = readPng(join(REPO_ROOT, 'agents/graphics-review/stage2/final/stage2-refined-start-mid-late-boss.png'));
  const pw = strip.width / 4;
  const out = newImg(270, 360);
  for (let y = 0; y < 360; y++) for (let x = 0; x < 270; x++) {
    const sx = Math.floor(panel * pw + (x + 0.5) * (pw / 270)), sy = Math.floor((y + 0.5) * (strip.height / 360));
    out.data.set(strip.data.subarray((sy * strip.width + sx) * 4, (sy * strip.width + sx) * 4 + 4), (y * 270 + x) * 4);
    out.data[(y * 270 + x) * 4 + 3] = 255;
  }
  return out;
}

function board(panels, gap = 6, bg = '#0b0d1a') {
  const W = panels.reduce((a, p) => a + p.width + gap, gap), H = Math.max(...panels.map((p) => p.height)) + gap * 2;
  const out = newImg(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) put(out, x, y, bg);
  let x = gap;
  for (const p of panels) { blit(out, p, x, gap, true); x += p.width + gap; }
  return out;
}


/* ------------------------------------------------------------------ */
/* build: committed assets                                             */
/* ------------------------------------------------------------------ */

const KIT_DIR = join(REPO_ROOT, 'assets/tiles/classic_s6');
const LM_DIR = join(REPO_ROOT, 'assets/sprites/classic_s6-landmarks');

/** Ridge-crest pieces and slip-face shade tiles cut from the PixelLab dune patch sheet (inside its 1 px frame). */
async function dunePieces() {
  const cands = [];
  for (let i = 0; i < 16; i++) {
    const src = await lock(readPng(join(DEFAULT_RAW_DIR, 'k6_dune_patch_v1', `raw_${i}.png`)), SAND_SET);
    const img = recolour(src, SAND_SHIFT);
    for (let y = 3; y <= 45; y += 3) for (let x = 3; x <= 45; x += 3) {
      const cnt = new Map();
      for (let v = 0; v < TS; v++) for (let u = 0; u < TS; u++) { const h = hexAt(img, x + u, y + v); cnt.set(h, (cnt.get(h) ?? 0) + 1); }
      const n = (...hs) => hs.reduce((a, h) => a + (cnt.get(h) ?? 0), 0);
      cands.push({ i, x, y, crest: n(D6), slip: n(D0, D1), lit: n(D3, D4, D5), img: despeckle(crop(img, x, y, TS, TS), false) });
    }
  }
  const pick = (score, k, used) => {
    const out = [];
    for (const c of [...cands].sort((a, b) => score(b) - score(a))) {
      if (out.length >= k) break;
      if (used.has(c.i)) continue;
      used.add(c.i); out.push(c);
    }
    return out;
  };
  const used = new Set();
  const crest = pick((c) => (c.crest >= 10 && c.crest <= 34 && c.slip >= 40 && c.lit >= 60 ? 1000 - Math.abs(c.slip - c.lit) : -1), 6, used);
  const slip = pick((c) => (c.slip >= 200 ? c.slip : -1), 2, used);
  return [
    ...crest.map((c, v) => ({ id: `ridge_crest_v${v}`, material: 'ridge_crest', variant: v, img: c.img, rawSource: `k6_dune_patch_v1/raw_${c.i}.png@(${c.x},${c.y})` })),
    ...slip.map((c, v) => ({ id: `slip_face_v${v}`, material: 'slip_face', variant: v, img: c.img, rawSource: `k6_dune_patch_v1/raw_${c.i}.png@(${c.x},${c.y})` })),
  ];
}

function packRows(items, maxW = 256, pad = 2) {
  let x = pad, y = pad, rowH = 0, W = 0;
  const at = items.map((it) => {
    if (x + it.img.width + pad > maxW) { x = pad; y += rowH + pad; rowH = 0; }
    const p = { x, y }; x += it.img.width + pad; rowH = Math.max(rowH, it.img.height); W = Math.max(W, x);
    return p;
  });
  const sheet = newImg(W, y + rowH + pad);
  items.forEach((it, k) => blit(sheet, it.img, at[k].x, at[k].y, true));
  return { sheet, at };
}

async function runBuild() {
  const k = await kitContext();
  const pieces = await dunePieces();
  const entries = [];
  const add = (img, e) => entries.push({ img, ...e });
  const nil = { transitionPair: null, maskBits: null, corners: null };
  // 1. organic bases
  const baseList = [
    ['sand', 0, 'sand_hardpan', 0], ['sand', 1, 'sand_reg', 0], ['sand', 2, 'sand_grass', 0], ['sand', 3, 'wadi_sand', 15],
    ['hardpan', 0, 'sand_hardpan', 15], ['reg', 0, 'sand_reg', 15], ['wadi', 0, 'wadi_sand', 0],
    ['grass', 0, 'sand_grass', 15], ['grass', 1, 'pool_grass', 15], ['pool', 0, 'pool_grass', 0],
  ];
  for (const [mat, v, pair, m] of baseList) {
    const t = k.org.find((o) => o.pair === pair && o.mask === m);
    add(t.img, { id: `${mat}_v${v}`, material: mat, variant: v, kind: 'base', ...nil, rawSource: t.rawSource });
  }
  for (const pc of pieces) add(pc.img, { id: pc.id, material: pc.material, variant: pc.variant, kind: 'piece', ...nil, rawSource: pc.rawSource });
  // 2. Wang corner sets
  for (const pair of Object.keys(WANG)) for (let m = 0; m < 16; m++) {
    const t = k.org.find((o) => o.pair === pair && o.mask === m);
    add(t.img, { id: `wang_${pair}_m${String(m).padStart(2, '0')}`, material: pair, variant: m, kind: 'transition', transitionPair: pair, maskBits: m, corners: t.corners, lower: WANG[pair][1], upper: WANG[pair][2], rawSource: t.rawSource });
  }
  // 3. coded walls (baked over sand_v0, then overlays)
  const walls = Object.values(k.wall);
  for (const form of ['baked', 'overlay']) for (const w of walls) {
    add(form === 'baked' ? w.img : w.ovl, { id: `${form === 'baked' ? 'wall' : 'wallovl'}_${w.id}`, material: w.id.split('_')[0], variant: 0, kind: form === 'baked' ? 'wall' : 'overlay', role: w.role, transitionPair: null, maskBits: w.maskBits, corners: w.corners, rawSource: 'coded:tools/artgen/stages/classic_s6.mjs' });
  }
  const strips = buildShadowStrips(k.base.sand[0]);
  for (const form of ['baked', 'overlay']) for (const st of strips) add(form === 'baked' ? st.img : st.ovl, { id: `${form === 'baked' ? '' : 'ovl_'}${st.id}`, material: 'cast_shadow', variant: st.length, kind: form === 'baked' ? 'shadow' : 'overlay', role: st.role, ...nil, rawSource: 'coded:tools/artgen/stages/classic_s6.mjs' });
  for (const d of buildDrifts()) add(d.img, { id: d.id, material: 'sand_drift', variant: Number(d.id.slice(-1)), kind: 'overlay', role: d.role, ...nil, rawSource: 'coded:tools/artgen/stages/classic_s6.mjs' });

  const COLS = 16;
  const sheet = newImg(COLS * TS, Math.ceil(entries.length / COLS) * TS);
  const tiles = entries.map((e, index) => {
    const x = (index % COLS) * TS, y = Math.floor(index / COLS) * TS;
    blit(sheet, e.img, x, y, true);
    const colors = new Set();
    for (let v = 0; v < TS; v++) for (let u = 0; u < TS; u++) { const h = hexAt(e.img, u, v); if (h) colors.add(h); }
    const { img, ...rest } = e;
    void img;
    return { index, id: rest.id, x, y, w: TS, h: TS, ...rest, uniqueColors: colors.size };
  });
  const kit = {
    version: 1,
    stage: 'classic_s6',
    generator: 'pixellab-v2+clean-v1 + coded walls (tools/artgen/stages/classic_s6.mjs)',
    palette: 'assets/palettes/classic_s6.json',
    image: 'kit.png',
    tileSize: TS,
    pixelScale: 1,
    tileCount: tiles.length,
    conventions: {
      maskBits: 'corner bits NW=1, NE=2, SW=4, SE=8 set where the corner is the upper terrain (walls: wall vertex; court tiles: court vertex)',
      walls: 'vertex grid; each 8x8 quadrant belongs to its corner, so one line of wall vertices is a 16 px wall; rampart casts a 7 px shadow to the lower-right that ends inside the same tile. Court tiles (role court) replace rampart_m15 where corners are court vertices (wall vertices whose 8 neighbours are all wall). End caps (role end_<dir>) and gates (role gate_h / gate_v) are 2-tile pairs; ids end in the tile offset <ti><tj> inside the 2x2 tile window around the cap/gate vertex.',
      kinds: 'base/piece/transition: opaque organic tiles. wall/shadow: coded, baked over sand_v0. overlay: RGBA; alpha 255 = paint, alpha 128 (#0b0d1a) = cast-shadow marker: replace the ground pixel under it by palette.castShadow[ground]; alpha 0 = keep ground.',
      light: 'top-left key light; cast shadows to the lower-right; wind (sand drifts) from the north-west',
      dunes: 'dunes.json',
    },
    tiles,
  };
  mkdirSync(KIT_DIR, { recursive: true });
  writePng(join(KIT_DIR, 'kit.png'), sheet);
  writeFileSync(join(KIT_DIR, 'kit.json'), `${JSON.stringify(kit, null, 1)}\n`);

  // dune stamps
  const dunes = buildDunes();
  const dp = packRows(dunes.map((d) => ({ img: d.img })), 256);
  writePng(join(KIT_DIR, 'dunes.png'), dp.sheet);
  const dj = {
    version: 1,
    stage: 'classic_s6',
    generator: 'coded:tools/artgen/stages/classic_s6.mjs (crescent dune stamps)',
    palette: 'assets/palettes/classic_s6.json',
    image: 'dunes.png',
    pixelScale: 1,
    note: 'Large-form dune stamps for the map generator: RGBA, opaque pixels paint over the dune sand base (sand_v*, mostly D4), transparent pixels keep the ground. Wind and light from the north-west: lit windward face (D5/D6) up-left, 1 px crest (D7), slip face in shade (D1/D2/D3) down-right. Stamp only on sand; keep stamps >= 8 px from walls and other materials.',
    wind: [Number(WIND[0].toFixed(4)), Number(WIND[1].toFixed(4))],
    stamps: dunes.map((d, i) => ({ id: d.id, kind: d.id.includes('barchan') ? 'barchan' : 'ridge', x: dp.at[i].x, y: dp.at[i].y, w: d.img.width, h: d.img.height })),
  };
  writeFileSync(join(KIT_DIR, 'dunes.json'), `${JSON.stringify(dj, null, 1)}\n`);

  // landmark pack
  const lp = packRows(k.lms.map((l) => ({ img: l.img })), 256);
  mkdirSync(LM_DIR, { recursive: true });
  writePng(join(LM_DIR, 'landmarks.png'), lp.sheet);
  const manifest = {
    version: 1,
    generator: 'tools/artgen/stages/classic_s6.mjs (PixelLab v2 + clean; wreck and radar bastion coded)',
    image: 'landmarks.png',
    note: `Decorative Classic Stage 6 set-pieces (not destructible enemies), top-left anchored, hard cast shadow baked (#0b0d1a, alpha ${LM_SHADOW_ALPHA}, 7 px down-right). Map anchors v8_landmark_s6_<type> resolve to v8p_lm_s6_<type>.`,
    sprites: k.lms.map((l, i) => [l, i]).filter(([l]) => !l.spec.retired).map(([l, i]) => {
      const colors = new Set();
      for (let y = 0; y < l.img.height; y++) for (let x = 0; x < l.img.width; x++) if (alphaAt(l.img, x, y) === 255) colors.add(hexAt(l.img, x, y));
      return {
        id: `v8p_lm_s6_${l.spec.type}`, x: lp.at[i].x, y: lp.at[i].y, w: l.img.width, h: l.img.height, anchorX: 0, anchorY: 0,
        layer: 'L0_Terrain', pixelScale: 1, silhouette: false, tags: ['landmark', 'decorative', 'classic_s6', l.spec.type],
        rawSource: l.spec.raw ?? 'coded:tools/artgen/stages/classic_s6.mjs', colors: colors.size,
      };
    }),
  };
  writeFileSync(join(LM_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(`kit ${tiles.length} tiles (${sheet.width}x${sheet.height}); dunes ${dunes.length}; landmarks ${manifest.sprites.map((s) => `${s.id} ${s.w}x${s.h} ${s.colors}c`).join(', ')}`);
}


async function runEvidence() {
  const { scaleNearest: sc } = await import('../../gfx/png.mjs');
  const { computeMetrics } = await import('../../gfx/metrics.mjs');
  const dir = process.env.K6_EVIDENCE_DIR ?? join(REPO_ROOT, 'agents/graphics-review/rollout/k6');
  mkdirSync(dir, { recursive: true });
  const k = await kitContext();
  const scenes = mockScenes();
  const s2 = stage2Frame(0);
  const clean_ = {}, fire = {};
  for (const [name, scn] of Object.entries(scenes)) { clean_[name] = composeScene(k, scn); fire[name] = withFire(clean_[name], scn.seed); }
  writePng(join(dir, 'mocks-1x.png'), board([s2, fire.dunes, fire.maze, fire.oasis, fire.trench]));
  writePng(join(dir, 'mocks-terrain-only-1x.png'), board([clean_.dunes, clean_.maze, clean_.oasis, clean_.trench]));
  for (const name of ['dunes', 'maze', 'oasis']) writePng(join(dir, `mock-${name}-3x-vs-s2.png`), board([sc(s2, 3), sc(fire[name], 3)], 9));
  // kit / dunes / landmarks contact sheets (own art only, over the stage sand)
  writePng(join(dir, 'kit-3x.png'), sc(readPng(join(KIT_DIR, 'kit.png')), 3));
  const onSand = (img) => { const bg = tiledCanvas(k.base.sand[0], img.width, img.height); blit(bg, img, 0, 0); return bg; };
  const blendSand = (img) => { const bg = tiledCanvas(k.base.sand[0], img.width, img.height); blendOver(bg, img, 0, 0); return bg; };
  writePng(join(dir, 'dunes-on-sand-2x.png'), sc(onSand(readPng(join(KIT_DIR, 'dunes.png'))), 2));
  const lm = readPng(join(LM_DIR, 'landmarks.png'));
  writePng(join(dir, 'landmarks-on-sand-1x.png'), blendSand(lm));
  writePng(join(dir, 'landmarks-on-sand-4x.png'), sc(blendSand(lm), 4));
  // palette sheet with bullet + shot test chips on every terrain colour
  const groups = [['sand', PAL.sand], ['ground', PAL.ground], ['oasis', PAL.oasis], ...Object.entries(PAL.structures)];
  const sw = newImg(16 * 24, groups.length * 24);
  groups.forEach(([, cols], r) => cols.forEach((c, i) => {
    for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) put(sw, i * 24 + x, r * 24 + y, c);
    stampChars(sw, BULLET, i * 24 + 1, r * 24 + 2, FX);
    stampChars(sw, SHOT, i * 24 + 14, r * 24 + 5, SHOTK);
  }));
  writePng(join(dir, 'palette-bullets-3x.png'), sc(sw, 3));
  const rows = Object.entries(clean_).map(([name, img]) => ({ name, ...computeMetrics(img) }));
  writeFileSync(join(dir, 'metrics.json'), `${JSON.stringify(rows, null, 1)}\n`);
  console.log(rows.map((r) => `${r.name}: ${JSON.stringify(r)}`).join('\n'));
}

async function runPreview() {
  const SP = process.env.K6_PREVIEW_DIR;
  const { scaleNearest: sc } = await import('../../gfx/png.mjs');
  const k = await kitContext();
  const sc_ = mockScenes();
  const shots = Object.entries(sc_).map(([name, sc]) => withFire(composeScene(k, sc), sc.seed));
  writePng(join(SP, 'mocks-1x.png'), board([stage2Frame(0), ...shots]));
  writePng(join(SP, 'mocks-2x.png'), sc(board([stage2Frame(0), ...shots]), 2));
  if (process.env.K6_QUICK) return;
  const org = await buildOrganic();
  const sheet = newImg(5 * 70, 70);
  Object.keys(WANG).forEach((pair, s) => org.filter((t) => t.pair === pair).forEach((t) => blit(sheet, t.img, s * 70 + (t.mask % 4) * 16, Math.floor(t.mask / 4) * 16, true)));
  const { scaleNearest } = await import('../../gfx/png.mjs');
  writePng(join(SP, 'organic-4x.png'), scaleNearest(sheet, 4));
  const sand = org.find((t) => t.pair === 'sand_grass' && t.mask === 0).img;
  for (const style of ['rampart', 'trench']) {
    const kit = buildWallKit(style, sand);
    const sh = newImg(16 * 17, 16 * 4);
    kit.forEach((e, i) => { blit(sh, e.img, (i % 16) * 17, Math.floor(i / 16) * 17, true); });
    writePng(join(SP, `walls-${style}-4x.png`), scaleNearest(sh, 4));
  }
}

const IS_MAIN = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (IS_MAIN) {
  const [cmd = 'build', ...rest] = process.argv.slice(2);
  if (cmd === 'gen') await runGen(rest);
  else if (cmd === 'spent') console.log(spentSoFar());
  else if (cmd === 'build') await runBuild();
  else if (cmd === 'evidence') await runEvidence();
  else if (cmd === 'preview') await runPreview();
  else { console.error('usage: classic_s6.mjs gen|build|evidence'); process.exit(1); }
}
