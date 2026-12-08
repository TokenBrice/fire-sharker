#!/usr/bin/env node
// Classic Stage 1 (task k1) evidence: three 270 x 360 mock screens composed only from the committed kit
// (assets/tiles/classic_s1) and landmark pack (assets/sprites/classic_s1-landmarks), on a dual grid: a vertex lattice
// of materials, each 16 x 16 tile picked from the Wang set of its two corner materials. Review images only; the
// runtime map is built by another task.
//   node tools/artgen/stages/classic_s1_mocks.mjs <outDir> [--stage2 <stage-2 in-game strip png>]
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readPng, writePng, scaleNearest } from '../../gfx/png.mjs';
import { DESERT } from './classic_s1_palette.mjs';
import { ROOT, hash01 } from './classic_s1_tiles.mjs';

const SAND_RGB = new Set([DESERT.S0, DESERT.S1, DESERT.S2].map((h) => parseInt(h.slice(1), 16)));

const W = 270, H = 360, T = 16, COLS = 17, ROWS = 23;
const MAT = { '.': 'sand', R: 'rock', H: 'highrock', C: 'cracked_earth', B: 'scrub', D: 'dirt', T: 'tarmac', K: 'concrete' };
const PAIRS = {
  'sand|rock': 'sand_rock', 'sand|cracked_earth': 'sand_cracked_earth', 'sand|scrub': 'sand_scrub', 'sand|dirt': 'sand_dirt',
  'sand|tarmac': 'sand_tarmac', 'sand|concrete': 'sand_concrete', 'tarmac|concrete': 'tarmac_concrete', 'rock|highrock': 'rock_highrock',
};

export function loadKit() {
  const dir = join(ROOT, 'assets/tiles/classic_s1');
  const json = JSON.parse(readFileSync(join(dir, 'kit.json'), 'utf8'));
  const img = readPng(join(dir, json.image));
  const byId = new Map(json.tiles.map((t) => [t.id, t]));
  return { json, img, byId };
}
export function loadLandmarks() {
  const dir = join(ROOT, 'assets/sprites/classic_s1-landmarks');
  if (!existsSync(join(dir, 'manifest.json'))) return null;
  const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  return { m, img: readPng(join(dir, m.image)), byId: new Map(m.sprites.map((s) => [s.id, s])) };
}

function blitRect(dst, src, sx, sy, w, h, dx, dy, { flipX = false, flipY = false } = {}) {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = dx + x, Y = dy + y;
    if (X < 0 || Y < 0 || X >= dst.width || Y >= dst.height) continue;
    const so = ((sy + (flipY ? h - 1 - y : y)) * src.width + sx + (flipX ? w - 1 - x : x)) * 4;
    const a = src.data[so + 3] / 255;
    if (a === 0) continue;
    const d = (Y * dst.width + X) * 4;
    for (let c = 0; c < 3; c++) dst.data[d + c] = Math.round(src.data[so + c] * a + dst.data[d + c] * (1 - a));
    dst.data[d + 3] = 255;
  }
}

/**
 * Render a mock: `lattice` = (ROWS + 1) strings of (COLS + 1) material chars; `over` = [[col, row, tileId, opts]]
 * tile overrides (markings); `lms` = [[spriteId, x, y]] landmark placements (top-left).
 */
export function renderMock(kit, lm, { lattice, over = [], lms = [] }) {
  const out = { width: COLS * T, height: ROWS * T, data: new Uint8Array(COLS * T * ROWS * T * 4) };
  const mat = (i, j) => MAT[lattice[j][i]];
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
    const c = [mat(i, j), mat(i + 1, j), mat(i, j + 1), mat(i + 1, j + 1)];
    const uniq = [...new Set(c)];
    let id;
    if (uniq.length === 3 && uniq.includes('sand') && uniq.includes('tarmac') && uniq.includes('concrete')) {
      // kit composition rule: sand_tarmac cut-out (hard = tarmac or concrete) over tarmac_concrete (sand -> tarmac)
      const bits = (pred) => (pred(c[0]) ? 1 : 0) | (pred(c[1]) ? 2 : 0) | (pred(c[2]) ? 4 : 0) | (pred(c[3]) ? 8 : 0);
      const under = kit.byId.get(`wang_tarmac_concrete_m${String(bits((m) => m === 'concrete')).padStart(2, '0')}`);
      const cut = kit.byId.get(`wang_sand_tarmac_m${String(bits((m) => m !== 'sand')).padStart(2, '0')}`);
      blitRect(out, kit.img, under.x, under.y, T, T, i * T, j * T);
      for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
        const so = ((cut.y + y) * kit.img.width + cut.x + x) * 4;
        const hex = (kit.img.data[so] << 16) | (kit.img.data[so + 1] << 8) | kit.img.data[so + 2];
        if (!SAND_RGB.has(hex)) continue;
        out.data.set(kit.img.data.subarray(so, so + 4), ((j * T + y) * out.width + i * T + x) * 4);
      }
      continue;
    }
    if (uniq.length === 1) {
      const vars = kit.json.tiles.filter((t) => t.kind === 'base' && t.material === (uniq[0] === 'highrock' ? 'rock' : uniq[0]));
      const pick = uniq[0] === 'concrete' ? vars.find((t) => t.variant === ((i & 1) ? 1 : 0) + ((j & 1) ? 2 : 0)) ?? vars[0] : vars[Math.floor(hash01(i, j, 77) * vars.length)];
      id = pick.id;
    } else {
      if (uniq.length > 2) throw new Error(`tile ${i},${j}: three materials ${uniq}`);
      const key = PAIRS[`${uniq[0]}|${uniq[1]}`] ? `${uniq[0]}|${uniq[1]}` : `${uniq[1]}|${uniq[0]}`;
      const pair = PAIRS[key];
      if (!pair) throw new Error(`tile ${i},${j}: no Wang set for ${uniq}`);
      const upper = key.split('|')[1];
      const m = (c[0] === upper ? 1 : 0) | (c[1] === upper ? 2 : 0) | (c[2] === upper ? 4 : 0) | (c[3] === upper ? 8 : 0);
      id = `wang_${pair}_m${String(m).padStart(2, '0')}`;
    }
    const t = kit.byId.get(id);
    blitRect(out, kit.img, t.x, t.y, T, T, i * T, j * T);
  }
  for (const [i, j, id, opts] of over) {
    const t = kit.byId.get(id);
    if (!t) throw new Error(`no tile ${id}`);
    blitRect(out, kit.img, t.x, t.y, T, T, i * T, j * T, opts);
  }
  for (const [id, x, y, opts] of lms) {
    const s = lm?.byId.get(id);
    if (!s) { console.warn(`missing landmark ${id}`); continue; }
    blitRect(out, lm.img, s.x, s.y, s.w, s.h, x + 1, y + 4, opts);
  }
  // crop the 272 x 368 tile canvas to the 270 x 360 playfield
  const crop = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  for (let y = 0; y < H; y++) crop.data.set(out.data.subarray(((y + 4) * out.width + 1) * 4, ((y + 4) * out.width + 1 + W) * 4), y * W * 4);
  return crop;
}

// ── The three mock layouts (lattice 18 x 24 vertices) ────────────────────────────────────────────────────────────────
const fill = (ch) => Array.from({ length: ROWS + 1 }, () => ch.repeat(COLS + 1));
function paintRect(lat, i0, j0, i1, j1, ch) {
  for (let j = j0; j <= j1; j++) lat[j] = lat[j].slice(0, i0) + ch.repeat(i1 - i0 + 1) + lat[j].slice(i1 + 1);
}
function paintCells(lat, cells, ch) { for (const [i, j] of cells) paintRect(lat, i, j, i, j, ch); }

export function airfield() {
  const lat = fill('.');
  paintRect(lat, 2, 0, 9, 23, 'T'); // runway: tiles 2..8 full tarmac
  paintRect(lat, 10, 7, 12, 8, 'T'); // taxiway to the apron
  paintRect(lat, 12, 3, 17, 17, 'K'); // apron
  paintCells(lat, [[0, 18], [0, 19], [0, 20]], 'B');
  paintCells(lat, [[11, 20], [12, 20], [11, 21], [12, 21], [13, 21]], 'C');
  paintCells(lat, [[16, 21], [17, 21], [17, 22], [16, 23], [17, 23]], 'B');
  paintCells(lat, [[0, 6], [0, 7]], 'B');
  const over = [];
  for (let j = 0; j < 23; j++) {
    if (j < 2) { for (let i = 2; i < 9; i++) over.push([i, j, j === 0 ? 'rwy_chevron' : 'rwy_bar']); continue; }
    if (j === 2 || j === 3) { for (let i = 2; i < 9; i++) over.push([i, j, 'rwy_threshold']); continue; }
    over.push([2, j, 'rwy_edge_w'], [8, j, 'rwy_edge_e']);
    if (j >= 14 && j <= 15) { over.push([4, j, 'rwy_crater_' + (j === 14 ? 'nw' : 'sw')], [5, j, 'rwy_crater_' + (j === 14 ? 'ne' : 'se')]); continue; }
    if (j >= 17 && j <= 18) { over.push([6, j, 'rwy_crater_' + (j === 17 ? 'nw' : 'sw')], [7, j, 'rwy_crater_' + (j === 17 ? 'ne' : 'se')]); continue; }
    if (j === 7 || j === 8) { over.push([3, j, 'rwy_aim'], [7, j, 'rwy_aim']); }
    if (j % 2 === 0) over.push([5, j, 'rwy_centre_dash']);
  }
  over.push([9, 7, 'twy_centre_h'], [10, 7, 'twy_centre_h'], [11, 7, 'twy_centre_h']);
  over.push([14, 9, 'apron_stand'], [14, 13, 'apron_stand']);
  over.push([6, 21, 'tarmac_patch']);
  const lms = [
    ['v8p_lm_s1_hangar_row', 184, 2],
    ['v8p_lm_s1_aircraft_a', 196, 104],
    ['v8p_lm_s1_aircraft_b', 214, 164],
    ['v8p_lm_s1_bowsers', 196, 216],
    ['v8p_lm_s1_control_tower', 200, 296],
    ['v8p_lm_s1_palms', -14, 236],
  ];
  return { lattice: lat, over, lms };
}

export function desert() {
  const lat = fill('.');
  // rock plateaus (angular, stepped: an inner high terrace on the big ones)
  paintRect(lat, 0, 1, 5, 7, 'R'); paintRect(lat, 6, 2, 7, 5, 'R'); paintCells(lat, [[2, 8], [3, 8]], 'R');
  paintRect(lat, 1, 2, 3, 5, 'H'); paintCells(lat, [[4, 3], [4, 4]], 'H');
  paintRect(lat, 12, 8, 17, 14, 'R'); paintCells(lat, [[13, 15], [14, 15]], 'R');
  paintRect(lat, 14, 9, 17, 12, 'H'); paintCells(lat, [[13, 10], [13, 11]], 'H');
  paintRect(lat, 0, 19, 2, 21, 'R'); paintCells(lat, [[3, 20]], 'R');
  // cracked clay pan
  paintRect(lat, 8, 16, 11, 18, 'C'); paintCells(lat, [[12, 17], [9, 19], [10, 19], [9, 15]], 'C');
  // dirt track: straight runs with jogs two vertices wide
  paintRect(lat, 9, 0, 9, 5, 'D'); paintRect(lat, 9, 5, 10, 6, 'D'); paintRect(lat, 10, 6, 10, 9, 'D');
  paintRect(lat, 8, 9, 10, 10, 'D'); paintRect(lat, 7, 10, 8, 11, 'D'); paintRect(lat, 6, 11, 7, 12, 'D');
  paintRect(lat, 6, 12, 6, 23, 'D');
  // scrub
  paintCells(lat, [[13, 19], [14, 19], [13, 20], [14, 20], [15, 20], [14, 21], [16, 21]], 'B');
  paintCells(lat, [[1, 12], [2, 12], [1, 13], [3, 15]], 'B');
  const lms = [
    ['v8p_lm_s1_wreck', 122, 112],
    ['v8p_lm_s1_palms', 196, 280],
    ['v8p_lm_s1_palms', 26, 206, { flipX: true }],
  ];
  return { lattice: lat, over: [], lms };
}

export function perimeter() {
  const lat = fill('.');
  // perimeter road (dirt) east-west and north-south
  paintRect(lat, 0, 12, 17, 12, 'D');
  paintRect(lat, 6, 0, 6, 11, 'D');
  // concrete pads sized to what stands on them
  paintRect(lat, 10, 2, 13, 5, 'K');
  paintRect(lat, 1, 15, 3, 17, 'K');
  paintRect(lat, 11, 16, 14, 19, 'K');
  // rock outcrop with a terrace, scrub belts, clay
  paintRect(lat, 0, 1, 3, 6, 'R'); paintCells(lat, [[4, 3], [4, 4]], 'R'); paintRect(lat, 1, 2, 2, 4, 'H');
  paintCells(lat, [[15, 8], [16, 8], [17, 8], [15, 9], [16, 9], [17, 9], [16, 10], [17, 10], [17, 7]], 'B');
  paintCells(lat, [[8, 19], [9, 19], [8, 20], [9, 20], [10, 21], [9, 21]], 'C');
  paintCells(lat, [[2, 21], [3, 21], [2, 22], [1, 22], [4, 22], [1, 23], [2, 23]], 'B');
  paintCells(lat, [[9, 8], [10, 8], [9, 9]], 'B');
  const over = [[11, 15, 'kerb_n'], [12, 15, 'kerb_n'], [13, 15, 'kerb_n']];
  const lms = [
    ['v8p_lm_s1_radar', 166, 34],
    ['v8p_lm_s1_gun_pit', 108, 140],
    ['v8p_lm_s1_gun_pit', 32, 108],
    ['v8p_lm_s1_water_tower', 14, 226],
    ['v8p_lm_s1_bowsers', 186, 262],
    ['v8p_lm_s1_palms', 220, 112],
    ['v8p_lm_s1_palms', 70, 0],
    ['v8p_lm_s1_wreck', 120, 296],
  ];
  return { lattice: lat, over, lms };
}

export const MOCKS = { airfield, desert, perimeter };

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const outDir = resolve(process.argv[2] ?? '.');
  const kit = loadKit();
  const lm = loadLandmarks();
  const s2i = process.argv.indexOf('--stage2');
  let s2 = null;
  if (s2i > 0) {
    // one 540 x 720 panel of a 2x in-game strip, nearest-downsampled to 1x
    const strip = readPng(process.argv[s2i + 1]);
    const panel = Number(process.argv[s2i + 2] ?? 2);
    s2 = { width: W, height: H, data: new Uint8Array(W * H * 4) };
    const sx = strip.width / 4 * panel, k = strip.height / H;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) s2.data.set(strip.data.subarray((Math.floor(y * k) * strip.width + Math.floor(sx + x * k)) * 4, (Math.floor(y * k) * strip.width + Math.floor(sx + x * k)) * 4 + 4), (y * W + x) * 4);
  }
  const shots = Object.entries(MOCKS).map(([name, f]) => [name, renderMock(kit, lm, f())]);
  const row = [...shots.map((s) => s[1]), ...(s2 ? [s2] : [])];
  const G = 6, RW = row.length * W + (row.length - 1) * G;
  const board = { width: RW, height: H, data: new Uint8Array(RW * H * 4) };
  for (let i = 0; i < RW * H; i++) board.data.set([16, 16, 26, 255], i * 4);
  row.forEach((im, k) => blitRect(board, im, 0, 0, W, H, k * (W + G), 0));
  writePng(join(outDir, 'mocks-1x.png'), board);
  writePng(join(outDir, 'mocks-3x.png'), scaleNearest(board, 3));
  for (const [name, im] of shots) writePng(join(outDir, `mock-${name}-1x.png`), im);
  console.log(`wrote mocks to ${outDir}`);
}
