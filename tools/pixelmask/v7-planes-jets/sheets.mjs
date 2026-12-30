#!/usr/bin/env node
// p1 (v7-planes-jets): critique sheets for the jet pack. Every frame over five grounds (Stage 2 grass, the Stage 2
// woven deep sea, Stage 2 sand, wind-packed snow, tarmac/deck) at 1x/3x/6x, with the approved Track S red fighter
// (v8s_player_*) and the s2-small scout for scale, P1 next to P2, bank filmstrips and exhaust filmstrips.
//   node tools/pixelmask/v7-planes-jets/sheets.mjs [--out dir] [--prefix r1-] [--only lineup|banks|film|all]
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, writePng } from '../../gfx/png.mjs';
import { loadUnitsPalette, compileAllSprites } from '../lib.mjs';
import { withVariants } from './variants.mjs';
import { isMain } from '../../gfx/cli.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../..');
const palette = loadUnitsPalette(resolve(ROOT, 'assets/palettes/units.json'));

const args = { out: resolve(ROOT, 'agents/graphics-review/wave4/p1'), prefix: '', only: 'all' };

if (isMain(import.meta.url, { values: ['--out', '--prefix', '--only'] })) { // body not indented, to keep blame on this one-off script
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === '--out') args.out = resolve(process.argv[++i]);
  else if (a === '--prefix') args.prefix = process.argv[++i];
  else if (a === '--only') args.only = process.argv[++i];
}
mkdirSync(args.out, { recursive: true });

const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const hash = (x, y, s) => {
  let h = (x * 374761393 + y * 668265263 + s * 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

// ── Grounds (same recipe as tools/pixelmask/render-c-small-sheets.mjs) ──────────────────────────────────────────
const tileset = JSON.parse(readFileSync(resolve(ROOT, 'assets/tiles/classic_s2/tileset.json'), 'utf8'));
const tilePng = readPng(resolve(ROOT, 'assets/tiles/classic_s2/' + tileset.image));
const tileFn = (indices) => (x, y) => {
  const t = indices[(Math.floor(x / 16) * 7 + Math.floor(y / 16) * 13) % indices.length];
  const sx = (t % tileset.sheetCols) * 16 + (x % 16), sy = Math.floor(t / tileset.sheetCols) * 16 + (y % 16);
  const o = (sy * tilePng.width + sx) * 4;
  return [tilePng.data[o], tilePng.data[o + 1], tilePng.data[o + 2]];
};
const pickTiles = (pred) => tileset.names.map((n, i) => (pred(n) ? i : -1)).filter((i) => i >= 0);
const grassIdx = pickTiles((n) => /^grass_v\d/.test(n)).slice(0, 6);
const pilotPng = readPng(resolve(ROOT, 'assets/tiles/pilot-p/classic_s2.png'));
const sand = (x, y) => {
  const sx = 160 + (Math.floor(x / 16) % 2) * 16 + (x % 16), sy = y % 16;
  const o = (sy * pilotPng.width + sx) * 4;
  return [pilotPng.data[o], pilotPng.data[o + 1], pilotPng.data[o + 2]];
};
const seaPat = Buffer.from(tileset.sea.patterns, 'base64');
const seaRgb = tileset.colors.map(hexRgb);
const sea = (x, y) => seaRgb[seaPat[(y % 48) * 48 + (x % 48)]];
const SNOW = ['#9fb3c8', '#c3d2e0', '#dbe5ee', '#eef3f8', '#ffffff'].map(hexRgb);
const snow = (x, y) => {
  const drift = Math.sin(x * 0.11 + y * 0.23 + Math.sin(y * 0.07) * 2.2);
  const n = hash(x, y, 3);
  let k = drift > 0.75 ? 1 : drift > 0.35 ? 2 : 3;
  if (n < 0.05) k = Math.max(0, k - 1);
  if (n > 0.985) k = 4;
  return SNOW[k];
};
const TARMAC = ['#2a2d33', '#3a3e45', '#4a4f57', '#5d636c', '#c9c4b0'].map(hexRgb);
const tarmac = (x, y) => {
  const px = x % 32, py = y % 40;
  if (px === 0 || py === 0) return TARMAC[0];
  if (px >= 15 && px <= 16 && py % 10 < 6) return TARMAC[4];
  const n = hash(x, y, 9);
  return TARMAC[n < 0.08 ? 1 : n > 0.94 ? 3 : 2];
};
const GROUNDS = [
  { name: 'grass', fn: tileFn(grassIdx) },
  { name: 'sea', fn: sea },
  { name: 'sand', fn: sand },
  { name: 'snow', fn: snow },
  { name: 'tarmac', fn: tarmac },
];

// ── Sprites ──────────────────────────────────────────────────────────────────────────────────────────────────────
const own = withVariants(compileAllSprites(resolve(HERE, 'sprites'), palette), palette);
const pilot = compileAllSprites(resolve(HERE, '../sprites'), palette);
const s2 = compileAllSprites(resolve(HERE, '../s2-small'), palette);
const byId = new Map([...pilot, ...s2, ...own].map((s) => [s.id, s]));
const img = (id) => {
  const s = byId.get(id);
  if (!s) throw new Error(`missing sprite ${id}`);
  return { width: s.w, height: s.h, data: s.data, id, ax: s.anchorX, ay: s.anchorY };
};

const canvas = (w, h) => ({ width: w, height: h, data: new Uint8Array(w * h * 4) });
function fillGround(c, x0, y0, w, h, ground, scale, ox = 0, oy = 0) {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b] = ground.fn(Math.floor(x / scale) + ox, Math.floor(y / scale) + oy);
    const o = ((y0 + y) * c.width + x0 + x) * 4;
    c.data[o] = r; c.data[o + 1] = g; c.data[o + 2] = b; c.data[o + 3] = 255;
  }
}
function blit(c, s, dx, dy, scale, mode = 'paint', alpha = 0.62) {
  for (let y = 0; y < s.height; y++) for (let x = 0; x < s.width; x++) {
    const so = (y * s.width + x) * 4;
    if (!s.data[so + 3]) continue;
    for (let ky = 0; ky < scale; ky++) for (let kx = 0; kx < scale; kx++) {
      const tx = dx + x * scale + kx, ty = dy + y * scale + ky;
      if (tx < 0 || ty < 0 || tx >= c.width || ty >= c.height) continue;
      const o = (ty * c.width + tx) * 4;
      if (mode === 'shadow') for (let k = 0; k < 3; k++) c.data[o + k] = Math.round(c.data[o + k] * (1 - alpha));
      else { c.data.set(s.data.subarray(so, so + 3), o); c.data[o + 3] = 255; }
    }
  }
}
const band = (c, y0, h) => { for (let x = 0; x < c.width; x++) for (let y = y0; y < y0 + h; y++) c.data.set([11, 13, 26, 255], (y * c.width + x) * 4); };

/** Rows = grounds; items centred by anchor in equal cells; the game's air shadow (+8, +12 logical, alpha 0.62). */
function contactSheet(items, scale, cellW = 46, cellH = 46, shadow = true) {
  const cw = cellW * scale, chh = cellH * scale, gap = 2 * scale;
  const W = items.length * cw, H = GROUNDS.length * (chh + gap);
  const c = canvas(W, H);
  GROUNDS.forEach((g, gi) => {
    const y0 = gi * (chh + gap);
    fillGround(c, 0, y0, W, chh, g, scale, 0, gi * 40);
    band(c, y0 + chh, gap);
    items.forEach((it, i) => {
      if (!it) return;
      const dx = i * cw + Math.floor(cw / 2) - it.ax * scale, dy = y0 + Math.floor(chh / 2) - 4 * scale - it.ay * scale;
      if (shadow) blit(c, it, dx + 8 * scale, dy + 12 * scale, scale, 'shadow');
      blit(c, it, dx, dy, scale);
    });
  });
  return c;
}
const out = (name, c) => { writePng(resolve(args.out, `${args.prefix}${name}`), c); console.log(`wrote ${args.prefix}${name} ${c.width}x${c.height}`); };

const KEYS = ['wasp', 'lancer', 'shrike', 'chakram'].filter((k) => byId.has(`v8s_jet_${k}_p1_b0`));
const BANKS = ['bm2', 'bm1', 'b0', 'bp1', 'bp2'];
const jet = (k, p, b) => img(`v8s_jet_${k}_p${p}_${b}`);

if (args.only === 'all' || args.only === 'lineup') {
  const lineup = [img('v8s_player_b0'), img('v8s_scout_fighter_d08'), ...KEYS.flatMap((k) => [jet(k, 1, 'b0'), jet(k, 2, 'b0')])];
  out('lineup-1x.png', contactSheet(lineup, 1));
  out('lineup-3x.png', contactSheet(lineup, 3));
}
if (args.only === 'all' || args.only === 'banks') {
  for (const k of KEYS) {
    const frames = [...BANKS.map((b) => jet(k, 1, b)), ...BANKS.map((b) => jet(k, 2, b))];
    out(`${k}-banks-1x.png`, contactSheet(frames, 1));
    out(`${k}-banks-4x.png`, contactSheet(frames.slice(0, 5), 4, 46, 46, false));
  }
}
if (args.only === 'all' || args.only === 'film') {
  for (const k of KEYS) {
    const ex = [0, 1, 2, 3].map((n) => `v8s_jet_${k}_exhaust_${n}`).filter((id) => byId.has(id));
    if (!ex.length) continue;
    out(`${k}-exhaust-6x.png`, contactSheet(ex.map(img), 6, 12, 14, false));
  }
}
}
