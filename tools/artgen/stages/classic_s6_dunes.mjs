// Classic Stage 6 crescent dune stamps, v2 (v0.8 wave 4, task f4; replaces the k6 stamps that read as pasted
// "banana stickers"). Same ids, sizes and sheet format (assets/tiles/classic_s6/dunes.{png,json}); deterministic, no
// PixelLab. Wind and key light both come from the north-west:
// - windward slope: feathered from the base sand into the light. Its outer third is not painted at all except for
//   wind-ripple lines (D5) running across the wind, so the dune grows out of the ground instead of sitting on it;
//   the middle third is lit sand (D5) with D4 ripple troughs; the upper slope is D5 with sunlit D6 ripple crests;
//   a 1-2 px sunlit band (D6) runs under the crest line;
// - crest: a crisp 1 px D6 line (the old D7 crest, V 0.98, is retired: sand stays <= V 0.94 and only on that line);
// - slip face (lee, down-right): crisp and dark right under the crest (D1, 2 px), deep shade D2, then a longer
//   leeward shadow band (D3) fading back to the base sand through a broken toe.
//   node tools/artgen/stages/classic_s6_dunes.mjs            write assets/tiles/classic_s6/dunes.{png,json}
//   node tools/artgen/stages/classic_s6_dunes.mjs --check    exit 1 unless the committed files are identical
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from '../../gfx/png.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const PAL = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/classic_s6.json'), 'utf8'));
const [D0, D1, D2, D3, D4, D5, D6] = PAL.sand;
void D0; void D4;
export const WIND = (() => { const l = Math.hypot(1, 0.7); return [1 / l, 0.7 / l]; })();
const PERP = [-WIND[1], WIND[0]];

const hash = (a, b, salt = 0) => {
  let h = (a * 374761393 + b * 668265263 + salt * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const newImg = (w, h) => ({ width: w, height: h, data: new Uint8Array(w * h * 4) });
const put = (im, x, y, hex) => im.data.set([...rgb(hex), 255], (y * im.width + x) * 4);

/** Two-pass chamfer distance (3-4 metric / 3) from every cell of `inside` to the nearest cell where `seed` is set. */
function chamfer(W, H, seed, inside) {
  const d = new Float32Array(W * H).fill(1e9);
  for (let p = 0; p < W * H; p++) if (seed[p]) d[p] = 0;
  const pass = (ys, xs, nb) => {
    for (const y of ys) for (const x of xs) {
      const p = y * W + x;
      if (!inside[p] && !seed[p]) continue;
      for (const [dx, dy, c] of nb) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const v = d[yy * W + xx] + c;
        if (v < d[p]) d[p] = v;
      }
    }
  };
  const rng = (n, rev) => { const a = [...Array(n).keys()]; return rev ? a.reverse() : a; };
  for (let k = 0; k < 2; k++) {
    pass(rng(H), rng(W), [[-1, 0, 1], [0, -1, 1], [-1, -1, 1.4], [1, -1, 1.4]]);
    pass(rng(H, true), rng(W, true), [[1, 0, 1], [0, 1, 1], [1, 1, 1.4], [-1, 1, 1.4]]);
  }
  return d;
}

/** Rasterise a dune from classify(u, v) -> 'lit' | 'slip' | null in wind coordinates (u across, v downwind). */
function rasterDune(size, classify, seed) {
  const R = Math.ceil(size * 0.75), W = R * 2, H = R * 2;
  const cls = new Uint8Array(W * H); // 1 lit, 2 slip
  const vOf = new Float32Array(W * H), uOf = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = x + 0.5 - R, dy = y + 0.5 - R;
    const u = dx * PERP[0] + dy * PERP[1], v = dx * WIND[0] + dy * WIND[1];
    const k = classify(u, v);
    cls[y * W + x] = k === 'lit' ? 1 : k === 'slip' ? 2 : 0;
    vOf[y * W + x] = v; uOf[y * W + x] = u;
  }
  const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : cls[y * W + x]);
  const crestSeed = new Uint8Array(W * H), toeSeed = new Uint8Array(W * H), lit = new Uint8Array(W * H), slip = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x, k = cls[p];
    lit[p] = k === 1 ? 1 : 0; slip[p] = k === 2 ? 1 : 0;
    const n4 = [at(x + 1, y), at(x - 1, y), at(x, y + 1), at(x, y - 1)];
    if (k === 1 && n4.includes(2)) crestSeed[p] = 1;
    if (k === 1 && n4.includes(0)) toeSeed[p] = 1;
  }
  const dCrest = chamfer(W, H, crestSeed, lit), dToe = chamfer(W, H, toeSeed, lit);
  const slipCrestSeed = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (slip[y * W + x] && [at(x + 1, y), at(x - 1, y), at(x, y + 1), at(x, y - 1)].includes(1)) slipCrestSeed[y * W + x] = 1;
  const slipOut = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (slip[y * W + x] && [at(x + 1, y), at(x - 1, y), at(x, y + 1), at(x, y - 1)].includes(0)) slipOut[y * W + x] = 1;
  const sCrest = chamfer(W, H, slipCrestSeed, slip), sOut = chamfer(W, H, slipOut, slip);

  const img = newImg(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x;
    if (lit[p]) {
      const t = dToe[p] / Math.max(1, dToe[p] + dCrest[p]); // 0 at the toe, 1 at the crest
      // ripples run across the wind (lines of constant v), gently wavy, 4 px apart; they bunch toward the crest
      const q = vOf[p] + 1.3 * Math.sin(uOf[p] / 7 + seed) + 0.6 * Math.sin(uOf[p] / 2.9 + seed * 3.1);
      const line = ((Math.floor(q) % 4) + 4) % 4 === 0;
      let c = null;
      if (crestSeed[p]) c = D6;
      else if (dCrest[p] <= 1.5) c = D6;
      else if (t > 0.62) c = line ? D6 : D5;
      else if (t > 0.24) c = line ? D4 : D5;
      else if (t > 0.04 && line && hash(Math.floor(uOf[p] / 5), Math.floor(q), seed) < 0.75) c = D5; // feather: ripples only
      if (c) put(img, x, y, c);
    } else if (slip[p]) {
      const d = sCrest[p], o = sOut[p];
      let c = d < 2 ? D1 : d < 5.5 && o >= 2 ? D2 : D3;
      if (o < 1 && hash(x, y, seed + 11) < 0.35) c = null; // broken toe: the shadow fades into the sand
      if (c) put(img, x, y, c);
    }
  }
  return trimBox(img);
}

function trimBox(img) {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (img.data[(y * img.width + x) * 4 + 3]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, o = newImg(w, h);
  for (let y = 0; y < h; y++) o.data.set(img.data.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x0 + w) * 4), y * w * 4);
  return o;
}

/** Barchan: outer ellipse minus a downwind-shifted bay; the slip face is the bay's upwind rim, widened into a longer
 *  leeward shadow. */
function barchan(size, seed) {
  const a = size / 2, b = size * 0.3;
  const wob = (u) => 1 + 0.06 * Math.sin(u / a * 3.1 + seed) + 0.04 * Math.sin(u / a * 7.3 + seed * 2.1);
  const inner = { c: b * 0.95, a: a * 0.7, b: b * 0.95 };
  const slipW = Math.max(8, size * 0.16);
  return rasterDune(size, (u, v) => {
    const w = wob(u);
    const eo = (u / (a * w)) ** 2 + (v / (b * w)) ** 2;
    const ei = (u / inner.a) ** 2 + ((v - inner.c) / inner.b) ** 2;
    const eToe = (u / inner.a) ** 2 + ((v - inner.c - slipW) / inner.b) ** 2;
    if (eo <= 1 && ei > 1) return 'lit';
    if (ei <= 1 && eToe > 1 && v < inner.c + inner.b * 0.2) return 'slip';
    return null;
  }, seed);
}

/** Long sinuous crescent ridge: crest curve v = o(u) bowing downwind at both ends; lit band upwind, slip band downwind. */
function ridge(length, seed, { bow = 0.18, litW = 22, slipW = 10, wave = 4 } = {}) {
  const L = length / 2;
  const o = (u) => bow * length * (u / L) ** 2 + wave * Math.sin(u / L * 2.2 + seed) + 1.5 * Math.sin(u / L * 5.1 + seed * 1.7);
  const taper = (u) => Math.max(0, 1 - (Math.abs(u) / L) ** 2.4);
  return rasterDune(length * 0.9, (u, v) => {
    if (Math.abs(u) > L) return null;
    const t = taper(u), c = o(u);
    const lw = litW * 1.25 * (0.35 + 0.65 * t) * (1 + 0.15 * Math.sin(u / 9 + seed)), sw = slipW * 1.3 * t;
    if (v <= c && v > c - lw) return 'lit';
    if (v > c && v <= c + sw) return 'slip';
    return null;
  }, seed);
}

export function buildDunesV2() {
  const specs = [
    ['barchan_s', () => barchan(70, 1)], ['barchan_m', () => barchan(84, 2)], ['barchan_l', () => barchan(108, 3)], ['barchan_xl', () => barchan(132, 4)],
    ['ridge_l', () => ridge(140, 5)], ['ridge_m', () => ridge(116, 6, { bow: 0.12, litW: 20, slipW: 9 })], ['ridge_s', () => ridge(92, 7, { bow: 0.22, litW: 16, slipW: 8, wave: 3 })],
    ['ridge_flat', () => ridge(136, 8, { bow: 0.05, litW: 18, slipW: 9, wave: 6 })],
  ];
  return specs.map(([id, f]) => ({ id: `dune_${id}`, img: f() }));
}

/** Shelf-pack into a sheet <= 256 px wide (same packer as the k6 build). */
function pack(items, maxW = 256, pad = 2) {
  let x = pad, y = pad, rowH = 0, W = 0;
  const at = items.map((it) => {
    if (x + it.img.width + pad > maxW) { x = pad; y += rowH + pad; rowH = 0; }
    const p = { x, y };
    x += it.img.width + pad; rowH = Math.max(rowH, it.img.height); W = Math.max(W, x);
    return p;
  });
  const sheet = newImg(W, y + rowH + pad);
  items.forEach((it, k) => { for (let yy = 0; yy < it.img.height; yy++) sheet.data.set(it.img.data.subarray(yy * it.img.width * 4, (yy + 1) * it.img.width * 4), ((at[k].y + yy) * sheet.width + at[k].x) * 4); });
  return { sheet, at };
}

export function dunesFiles() {
  const dunes = buildDunesV2();
  const { sheet, at } = pack(dunes);
  const json = {
    version: 1,
    stage: 'classic_s6',
    generator: 'coded:tools/artgen/stages/classic_s6_dunes.mjs (crescent dune stamps v2, task f4)',
    palette: 'assets/palettes/classic_s6.json',
    image: 'dunes.png',
    pixelScale: 1,
    note: 'Large-form dune stamps for the map generator: RGBA, opaque pixels paint over the dune sand base (sand_v*, mostly D4), transparent pixels keep the ground. Wind and light from the north-west: the windward slope is feathered into the base sand (outer third = ripple lines only), lit D5 with D4/D6 ripples, a sunlit D6 band and 1 px D6 crest; slip face crisp D1 under the crest, deep D2, a longer D3 leeward shadow with a broken toe. Stamp only on sand; keep stamps >= 8 px from walls and other materials.',
    wind: [Number(WIND[0].toFixed(4)), Number(WIND[1].toFixed(4))],
    stamps: dunes.map((d, i) => ({ id: d.id, kind: d.id.includes('barchan') ? 'barchan' : 'ridge', x: at[i].x, y: at[i].y, w: d.img.width, h: d.img.height })),
  };
  return {
    'assets/tiles/classic_s6/dunes.png': encodePng(sheet),
    'assets/tiles/classic_s6/dunes.json': Buffer.from(`${JSON.stringify(json, null, 1)}\n`),
  };
}

if (process.argv[1] && process.argv[1].endsWith('classic_s6_dunes.mjs')) {
  const files = dunesFiles();
  let bad = 0;
  for (const [rel, buf] of Object.entries(files)) {
    if (process.argv.includes('--check')) {
      const same = Buffer.compare(readFileSync(join(ROOT, rel)), buf) === 0;
      console.log(`${same ? 'identical' : 'DIFFERS  '} ${rel}`);
      if (!same) bad++;
    } else writeFileSync(join(ROOT, rel), buf);
  }
  process.exit(bad ? 1 : 0);
}
