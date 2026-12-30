#!/usr/bin/env node
// Critique sheets for the Classic small-air pack (u4, Track S): tools/pixelmask/c-small/*.pm rendered at 1x and 6x
// over five grounds (Stage 2 grass, the Stage 2 woven deep sea, Stage 2 sand, snow, metal deck), with the approved
// s2-small fighters and the red player alongside for consistency, plus 6x filmstrips of every direction / pulse set.
//   node tools/pixelmask/render-c-small-sheets.mjs [--out dir] [--prefix p3-] [--only contact|film|all]
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, writePng } from '../gfx/png.mjs';
import { loadUnitsPalette, compileAllSprites } from './lib.mjs';
import { isMain } from '../gfx/cli.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const palette = loadUnitsPalette(resolve(ROOT, 'assets/palettes/units.json'));

const args = { out: resolve(ROOT, 'agents/graphics-review/rollout/u4'), prefix: '', only: 'all' };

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

// ── Grounds: functions (x, y) -> [r, g, b] in logical px ─────────────────────────────────────────────────────────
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
const sandIdx = (() => {
  // sand_grass corner tiles that are all sand (code-wise the most uniform ones); fall back to the pilot sheet
  const pilot = readPng(resolve(ROOT, 'assets/tiles/pilot-p/classic_s2.png'));
  return (x, y) => {
    const sx = 160 + (Math.floor(x / 16) % 2) * 16 + (x % 16), sy = y % 16;
    const o = (sy * pilot.width + sx) * 4;
    return [pilot.data[o], pilot.data[o + 1], pilot.data[o + 2]];
  };
})();
const seaPat = Buffer.from(tileset.sea.patterns, 'base64');
const seaRgb = tileset.colors.map(hexRgb);
const sea = (x, y) => seaRgb[seaPat[(y % 48) * 48 + (x % 48)]];
const SNOW = ['#9fb3c8', '#c3d2e0', '#dbe5ee', '#eef3f8', '#ffffff'].map(hexRgb);
const snow = (x, y) => {
  // wind-packed snow: soft diagonal drifts with blue-grey troughs and sparse glints
  const drift = Math.sin((x * 0.11 + y * 0.23) + Math.sin(y * 0.07) * 2.2);
  const n = hash(x, y, 3);
  let k = drift > 0.75 ? 1 : drift > 0.35 ? 2 : 3;
  if (n < 0.05) k = Math.max(0, k - 1);
  if (n > 0.985) k = 4;
  return SNOW[k];
};
const DECK = ['#1d2128', '#2c323b', '#3a414b', '#4a525d', '#626b77'].map(hexRgb);
const deck = (x, y) => {
  const px = x % 24, py = y % 16;
  if (py === 0 || px === 0) return DECK[0];
  if (py === 1 || px === 1) return DECK[3];
  if ((px === 4 || px === 20) && (py === 4 || py === 12)) return DECK[4];
  if ((px === 5 || px === 21) && (py === 5 || py === 13)) return DECK[1];
  const tread = ((x + y * 2) % 6 === 0 && (x - y * 2) % 6 === 0) ? 1 : 2;
  return DECK[hash(x, y, 9) < 0.06 ? 1 : tread];
};
const GROUNDS = [
  { name: 'grass', fn: tileFn(grassIdx) },
  { name: 'sea', fn: sea },
  { name: 'sand', fn: sandIdx },
  { name: 'snow', fn: snow },
  { name: 'deck', fn: deck },
];
const groundBy = Object.fromEntries(GROUNDS.map((g) => [g.name, g]));

// ── Sprites ─────────────────────────────────────────────────────────────────────────────────────────────────────
const own = compileAllSprites(resolve(HERE, 'c-small'), palette).filter((s) => !s.tags.includes('mask'));
const refs = compileAllSprites(resolve(HERE, 's2-small'), palette);
const pilot = compileAllSprites(resolve(HERE, 'sprites'), palette);
const byId = new Map([...pilot, ...refs, ...own].map((s) => [s.id, s]));
const img = (id) => {
  const s = byId.get(id);
  if (!s) throw new Error(`missing sprite ${id}`);
  return { width: s.w, height: s.h, data: s.data, id };
};

function canvas(w, h) {
  return { width: w, height: h, data: new Uint8Array(w * h * 4) };
}
function fillGround(c, x0, y0, w, h, ground, scale, ox = 0, oy = 0) {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const lx = Math.floor(x / scale) + ox, ly = Math.floor(y / scale) + oy;
    const [r, g, b] = ground.fn(lx, ly);
    const o = ((y0 + y) * c.width + x0 + x) * 4;
    c.data[o] = r; c.data[o + 1] = g; c.data[o + 2] = b; c.data[o + 3] = 255;
  }
}
function blit(c, s, dx, dy, scale, shadow = false) {
  for (let y = 0; y < s.height; y++) for (let x = 0; x < s.width; x++) {
    const so = (y * s.width + x) * 4;
    if (!s.data[so + 3]) continue;
    for (let ky = 0; ky < scale; ky++) for (let kx = 0; kx < scale; kx++) {
      const tx = dx + x * scale + kx, ty = dy + y * scale + ky;
      if (tx < 0 || ty < 0 || tx >= c.width || ty >= c.height) continue;
      const o = (ty * c.width + tx) * 4;
      if (shadow) { for (let k = 0; k < 3; k++) c.data[o + k] = Math.round(c.data[o + k] * 0.45); }
      else { c.data.set(s.data.subarray(so, so + 3), o); c.data[o + 3] = 255; }
    }
  }
}
// 1 px dark separator so bands read apart
function band(c, y0, h) { for (let x = 0; x < c.width; x++) for (let y = y0; y < y0 + h; y++) c.data.set([11, 13, 26, 255], (y * c.width + x) * 4); }

/** rows = grounds; each row: items laid out left to right; air shadow offset (+6, +8) logical like the game's air units. */
function contactSheet(items, scale, cell = 34) {
  const cw = cell * scale, gap = 2 * scale;
  const W = items.length * cw, H = GROUNDS.length * (cw + gap);
  const c = canvas(W, H);
  GROUNDS.forEach((g, gi) => {
    const y0 = gi * (cw + gap);
    fillGround(c, 0, y0, W, cw, g, scale, 0, gi * 40);
    band(c, y0 + cw, gap);
    items.forEach((it, i) => {
      if (!it) return;
      const dx = i * cw + Math.floor((cw - it.width * scale) / 2), dy = y0 + Math.floor((cw - it.height * scale) / 2);
      if (it.id && !it.id.includes('player')) blit(c, it, dx + 5 * scale, dy + 7 * scale, scale, true);
      blit(c, it, dx, dy, scale);
    });
  });
  return c;
}
function filmstrip(frames, ground, scale, cols, cell) {
  const cw = cell * scale, rows = Math.ceil(frames.length / cols);
  const c = canvas(cols * cw, rows * cw);
  fillGround(c, 0, 0, c.width, c.height, ground, scale);
  frames.forEach((f, i) => {
    const dx = (i % cols) * cw + Math.floor((cw - f.width * scale) / 2);
    const dy = Math.floor(i / cols) * cw + Math.floor((cw - f.height * scale) / 2);
    blit(c, f, dx, dy, scale);
  });
  return c;
}

const UNITS = [
  { key: 'carrier', base: 'v8s_carrier_ace', bg: 'sea' },
  { key: 'aegis', base: 'v8s_aegis_ace', bg: 'deck' },
  { key: 'cryo', base: 'v8s_cryo_interceptor', bg: 'snow' },
  { key: 'foundry', base: 'v8s_foundry_interceptor', bg: 'deck' },
];
const d = (base, i) => `${base}_d${String(i).padStart(2, '0')}`;
const present = UNITS.filter((u) => byId.has(d(u.base, 8)));
const mineFrames = [0, 1, 2, 3].map((i) => `v8s_cryo_mine_drone_${i}`).filter((id) => byId.has(id));

const out = (name, c) => { writePng(resolve(args.out, `${args.prefix}${name}`), c); console.log(`wrote ${args.prefix}${name} ${c.width}x${c.height}`); };

if (args.only === 'all' || args.only === 'contact') {
  // Line-up: player, three approved s2-small fighters, then the new units heading down (d08) and the mine.
  const lineup = [
    img('v8s_player_b0'),
    img('v8s_scout_fighter_d08'), img('v8s_flank_interceptor_d08'), img('v8s_mirage_ace_d08'),
    ...present.map((u) => img(d(u.base, 8))),
    ...(mineFrames.length ? [img(mineFrames[0])] : []),
  ];
  out('lineup-1x.png', contactSheet(lineup, 1));
  out('lineup-3x.png', contactSheet(lineup, 3));
  out('lineup-6x.png', contactSheet(lineup, 6));
  // Every new unit at the 8 principal headings over all grounds, 1x and 3x.
  for (const u of present) {
    const set = [0, 2, 4, 6, 8, 10, 12, 14].map((i) => img(d(u.base, i)));
    out(`${u.key}-headings-1x.png`, contactSheet(set, 1));
    out(`${u.key}-headings-3x.png`, contactSheet(set, 3));
  }
}
if (args.only === 'all' || args.only === 'film') {
  for (const u of present) {
    const frames = Array.from({ length: 16 }, (_, i) => img(d(u.base, i)));
    out(`${u.key}-dir16-filmstrip-6x.png`, filmstrip(frames, groundBy[u.bg], 6, 8, 32));
    out(`${u.key}-dir16-ring-1x.png`, contactSheet(frames, 1, 30));
  }
  if (mineFrames.length) {
    const frames = mineFrames.map(img);
    out('mine-pulse-filmstrip-6x.png', filmstrip(frames, groundBy.snow, 6, 4, 24));
  }
}
}
