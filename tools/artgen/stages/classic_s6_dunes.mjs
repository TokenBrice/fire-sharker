// Classic Stage 6 wind-feathered dune stamps, v3 (v0.8 wave 5, task a5, review item #9).
// Replaces v2 crescent "banana" stamps with varied-scale, varied-orientation (within +/-14 deg of NW->SE wind)
// wind-sculpted sand swells, asymmetric barchanoids, and long transverse/linear sand ridges:
// - Windward slope feathers organically over its outer 45% via broken diagonal wind-ripple dashes into base sand D4.
// - Sunlit crest is modulated D6 (capped <= V 0.88, #e0be7c) — never a flat pasted sticker band.
// - Leeward slip face transitions softly from sparse D1 steepest-core pockets -> D2 -> broad broken D3 lee shadow,
//   eliminating hard dark "banana" rims.
//   node tools/artgen/stages/classic_s6_dunes.mjs            write assets/tiles/classic_s6/dunes.{png,json}
//   node tools/artgen/stages/classic_s6_dunes.mjs --retone   also remap retoned sand hexes in assets/tiles/classic_s6/kit.png
//   node tools/artgen/stages/classic_s6_dunes.mjs --check    exit 1 unless the committed files are identical
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../../gfx/cli.mjs';
import { encodePng, readPng, writePng, pngPixelsEqual } from '../../gfx/png.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const PAL = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/classic_s6.json'), 'utf8'));
const [D0, D1, D2, D3, D4, D5, D6] = PAL.sand;
export const WIND = (() => { const l = Math.hypot(1, 0.7); return [1 / l, 0.7 / l]; })();
const BASE_ANG = Math.atan2(WIND[1], WIND[0]);

const hash = (a, b, salt = 0) => {
  let h = (a * 374761393 + b * 668265263 + salt * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const newImg = (w, h) => ({ width: w, height: h, data: new Uint8Array(w * h * 4) });
const put = (im, x, y, hex) => im.data.set([...rgb(hex), 255], (y * im.width + x) * 4);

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

/**
 * Rasterise a wind-feathered dune in local wind coords rotated by `angDeg` from the global NW->SE wind.
 * `classify(u, v)` -> { kind: 'lit' | 'slip', strength: 0..1 } | null.
 */
function rasterDune(size, classify, seed, angDeg = 0) {
  const ang = BASE_ANG + (angDeg * Math.PI) / 180;
  const wv = [Math.cos(ang), Math.sin(ang)];
  const pv = [-wv[1], wv[0]];
  const R = Math.ceil(size * 0.72), W = R * 2, H = R * 2;
  const cls = new Uint8Array(W * H); // 1 lit, 2 slip
  const str = new Float32Array(W * H);
  const vOf = new Float32Array(W * H), uOf = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = x + 0.5 - R, dy = y + 0.5 - R;
    const u = dx * pv[0] + dy * pv[1], v = dx * wv[0] + dy * wv[1];
    const k = classify(u, v);
    if (k) {
      cls[y * W + x] = k.kind === 'lit' ? 1 : 2;
      str[y * W + x] = k.strength ?? 1;
    }
    vOf[y * W + x] = v; uOf[y * W + x] = u;
  }
  const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : cls[y * W + x]);
  const crestSeed = new Uint8Array(W * H), toeSeed = new Uint8Array(W * H), lit = new Uint8Array(W * H), slip = new Uint8Array(W * H);
  const slipCrestSeed = new Uint8Array(W * H), slipOut = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x, k = cls[p];
    lit[p] = k === 1 ? 1 : 0; slip[p] = k === 2 ? 1 : 0;
    const n4 = [at(x + 1, y), at(x - 1, y), at(x, y + 1), at(x, y - 1)];
    if (k === 1 && n4.includes(2)) crestSeed[p] = 1;
    if (k === 1 && n4.includes(0)) toeSeed[p] = 1;
    if (k === 2 && n4.includes(1)) slipCrestSeed[p] = 1;
    if (k === 2 && n4.includes(0)) slipOut[p] = 1;
  }
  const dCrest = chamfer(W, H, crestSeed, lit), dToe = chamfer(W, H, toeSeed, lit);
  const sCrest = chamfer(W, H, slipCrestSeed, slip), sOut = chamfer(W, H, slipOut, slip);

  const img = newImg(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x;
    const s = str[p];
    if (lit[p]) {
      const t = dToe[p] / Math.max(1, dToe[p] + dCrest[p]); // 0 at outer toe, 1 at crest
      // wind ripples run across wind with organic phase drift
      const q = vOf[p] + 1.6 * Math.sin(uOf[p] / 8.5 + seed) + 0.7 * Math.sin(uOf[p] / 3.4 + seed * 2.7);
      const rip = ((Math.floor(q * 0.85) % 4) + 4) % 4;
      const line = rip === 0;
      const dash = hash(Math.floor(uOf[p] / 6), Math.floor(q * 0.85), seed + 3);
      let c = null;
      if (crestSeed[p] && s > 0.25) {
        c = s > 0.45 ? D6 : D5;
      } else if (dCrest[p] <= 1.8 && s > 0.35) {
        c = line || s > 0.65 ? D6 : D5;
      } else if (t > 0.66) {
        c = line && s > 0.4 ? D6 : D5;
      } else if (t > 0.38) {
        // mid windward slope: soft D5 ripples with D4 base peeking through
        c = rip <= 1 ? D5 : dash < 0.4 ? D4 : D5;
      } else if (t > 0.16) {
        // outer windward apron: broken ripple dashes feathering smoothly into base sand (trimmed outer 1-px stragglers)
        if (line && dash < 0.22 + t * 1.4) c = D5;
        else if (rip === 2 && t > 0.26 && dash < 0.35) c = D4;
      }
      if (c) put(img, x, y, c);
    } else if (slip[p]) {
      const d = sCrest[p], o = sOut[p];
      const frac = d / Math.max(1, d + o); // 0 at crest, 1 at outer lee toe
      const q = vOf[p] + 1.2 * Math.sin(uOf[p] / 6 + seed * 1.9);
      const streak = hash(Math.floor(uOf[p] / 4), Math.floor(q), seed + 19);
      let c = null;
      // p2: deeper sculpted leeward slip-face shadow (D0 deep core under steep crest -> D1 -> D2 -> feathered D3 toe)
      if (d < 2.2 && s > 0.50) c = D0;
      else if (d < 5.0 && frac < 0.52 && s > 0.24) c = D1;
      else if (frac < 0.74) c = d < 3.4 && s > 0.35 ? D1 : D2;
      else if (frac < 0.92 && streak < (1 - frac) * 3.4) c = D3; // feathered lee toe dissolves into base sand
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

/**
 * Asymmetric wind-carved sand swell / barchanoid mound: gentle bow (never a tight banana U),
 * wide feathered windward apron, asymmetric wings, soft tapering lee shadow.
 */
function swell(length, seed, { angDeg = 0, bow = 0.09, asym = 0.2, litW = 24, slipW = 9, wave = 4 } = {}) {
  const L = length / 2;
  const crest = (u) => {
    const t = u / L;
    return bow * length * t * t + asym * 6 * t + wave * Math.sin(t * 2.5 + seed) + 2.0 * Math.sin(t * 5.2 + seed * 1.6);
  };
  const env = (u) => {
    const t = (u + asym * L * 0.25) / L;
    const raw = Math.max(0, 1 - Math.abs(t) ** 2.1);
    return Math.sqrt(raw);
  };
  return rasterDune(length * 0.92, (u, v) => {
    if (Math.abs(u) > L) return null;
    const e = env(u);
    if (e <= 0.04) return null;
    const c = crest(u);
    const lw = litW * (0.35 + 0.65 * e) * (1 + 0.18 * Math.sin(u / 10 + seed));
    const sw = slipW * (0.25 + 0.75 * e) * (1 + 0.14 * Math.cos(u / 8 + seed * 2));
    if (v <= c && v > c - lw) return { kind: 'lit', strength: e };
    if (v > c && v <= c + sw) return { kind: 'slip', strength: e };
    return null;
  }, seed, angDeg);
}

/**
 * Sinuous diagonal wind ridge (transverse / linear sand wave): long sweeping crest with gentle S-bend,
 * wide windward ripple feathering, subtle leeward drop.
 */
function ridge(length, seed, { angDeg = 0, bow = 0.06, litW = 22, slipW = 8, wave = 5 } = {}) {
  const L = length / 2;
  const crest = (u) => {
    const t = u / L;
    return bow * length * t * t + wave * Math.sin(t * 2.8 + seed) + 2.2 * Math.sin(t * 6.1 + seed * 1.9);
  };
  const taper = (u) => Math.max(0, 1 - (Math.abs(u) / L) ** 2.6);
  return rasterDune(length * 0.95, (u, v) => {
    if (Math.abs(u) > L) return null;
    const e = taper(u);
    if (e <= 0.04) return null;
    const c = crest(u);
    const lw = litW * (0.4 + 0.6 * e) * (1 + 0.16 * Math.sin(u / 11 + seed));
    const sw = slipW * (0.2 + 0.8 * e);
    if (v <= c && v > c - lw) return { kind: 'lit', strength: e * 0.92 };
    if (v > c && v <= c + sw) return { kind: 'slip', strength: e * 0.88 };
    return null;
  }, seed, angDeg);
}

export function buildDunesV2() {
  // Varied sizes (72-136 px), morphologies (swells + sinuous ridges), bolder deep slip faces (10-14 px), wind -14..+13 deg
  const specs = [
    ['barchan_s', () => swell(74, 11, { angDeg: -12, bow: 0.11, asym: 0.25, litW: 20, slipW: 11, wave: 3 })],
    ['barchan_m', () => swell(94, 12, { angDeg: 8, bow: 0.09, asym: -0.22, litW: 24, slipW: 12, wave: 4 })],
    ['barchan_l', () => swell(116, 13, { angDeg: -6, bow: 0.10, asym: 0.18, litW: 27, slipW: 14, wave: 5 })],
    ['barchan_xl', () => swell(134, 14, { angDeg: 11, bow: 0.07, asym: -0.15, litW: 29, slipW: 15, wave: 6 })],
    ['ridge_l', () => ridge(136, 15, { angDeg: -14, bow: 0.04, litW: 25, slipW: 12, wave: 6 })],
    ['ridge_m', () => ridge(112, 16, { angDeg: 13, bow: 0.06, litW: 22, slipW: 11, wave: 5 })],
    ['ridge_s', () => ridge(86, 17, { angDeg: -8, bow: 0.08, litW: 19, slipW: 10, wave: 3.5 })],
    ['ridge_flat', () => ridge(128, 18, { angDeg: 4, bow: 0.02, litW: 23, slipW: 11, wave: 7 })],
  ];
  return specs.map(([id, f]) => ({ id: `dune_${id}`, img: f() }));
}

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
    generator: 'coded:tools/artgen/stages/classic_s6_dunes.mjs (wind-feathered dune stamps v3, task a5)',
    palette: 'assets/palettes/classic_s6.json',
    image: 'dunes.png',
    pixelScale: 1,
    note: 'Large-form wind-feathered dune stamps for the map generator: varied sizes and orientations (+/-14 deg within NW->SE wind), sand capped at D6 V<=0.88, soft windward ripple feathering and graded lee slopes without hard crescent rims.',
    wind: [Number(WIND[0].toFixed(4)), Number(WIND[1].toFixed(4))],
    stamps: dunes.map((d, i) => ({ id: d.id, kind: d.id.includes('barchan') ? 'barchan' : 'ridge', x: at[i].x, y: at[i].y, w: d.img.width, h: d.img.height })),
  };
  return {
    'assets/tiles/classic_s6/dunes.png': encodePng(sheet),
    'assets/tiles/classic_s6/dunes.json': Buffer.from(`${JSON.stringify(json, null, 1)}\n`),
  };
}

/** Deterministic idempotent remap of retoned sand/hardpan hexes in assets/tiles/classic_s6/kit.png (V <= 0.88). */
export function retoneKitS6() {
  const REMAP = {
    '#e4bc76': PAL.sand[5],
    '#f0d18e': PAL.sand[6],
    '#fae6b2': PAL.sand[7],
    '#d8c6a0': PAL.sand[10],
    '#ebdfbf': PAL.sand[11],
  };
  const p = join(ROOT, 'assets/tiles/classic_s6/kit.png');
  const img = readPng(p);
  let n = 0;
  for (let i = 0; i < img.width * img.height; i++) {
    const o = i * 4;
    if (img.data[o + 3] === 0) continue;
    const h = `#${[0, 1, 2].map((k) => img.data[o + k].toString(16).padStart(2, '0')).join('')}`;
    const to = REMAP[h];
    if (!to) continue;
    img.data.set(rgb(to), o);
    n++;
  }
  writePng(p, img);
  return n;
}

if (isMain(import.meta.url, { flags: ['--check', '--retone'] })) {
  const check = process.argv.includes('--check');
  if (process.argv.includes('--retone')) {
    if (check) throw new Error('--retone rewrites kit.png and cannot be combined with --check');
    console.log(`retone kit.png: ${retoneKitS6()} px`);
  }
  let bad = 0;
  for (const [rel, buf] of Object.entries(dunesFiles())) {
    if (!check) { writeFileSync(join(ROOT, rel), buf); continue; }
    const disk = readFileSync(join(ROOT, rel));
    const same = rel.endsWith('.png') ? pngPixelsEqual(disk, buf).equal : disk.equals(buf);
    console.log(`${same ? 'identical' : 'DIFFERS  '} ${rel}`);
    if (!same) bad++;
  }
  process.exit(bad ? 1 : 0);
}
