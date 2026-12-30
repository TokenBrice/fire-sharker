#!/usr/bin/env node
// p2 (Track S) roll drafting aid: derives the four bank frames of a plane from its HAND-AUTHORED b0 grid, so every
// frame keeps the hero details (grin, eyes, canopy, bands). Per bank: the dipping wing is foreshortened more than
// the rising one (mild perspective), features on top of the fuselage (canopy, cowl art, spine) slide toward the
// dipping wing while the hull outline stays put, the uncovered flank is filled lit (roll right) or shaded
// (roll left), the dipping wing loses one light step, and the shadow-side outline is re-run. Only the `grid:`
// block of the bank .pm is rewritten; hand fixes in `patch:` / `overrides:` survive.
//   node tools/pixelmask/v7-planes-props/draft/roll-from-b0.mjs <flamer|flame>
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../../../gfx/cli.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

if (isMain(import.meta.url)) { // body not indented, to keep blame on this one-off script
const key = process.argv[2];
const CFG = {
  // fuseHalf: half-width of the hull zone (px) whose outline is kept; slide: feature shift per bank step;
  // scale: [dipping, rising] wing foreshortening per bank step.
  flamer: { noseRows: 3, fuseHalf: 5.5, slide: [1, 2], scale: [[0.9, 0.97], [0.7, 0.9]], liveryDark: { 4: '3', 3: '2', 2: '1', 1: '0', I: 'i' } },
  flame: { noseRows: 4, lowRows: [4, 10], fuseHalf: 7.5, slide: [1, 2], scale: [[0.9, 0.97], [0.72, 0.9]], liveryDark: { 4: '3', 3: '2', 2: '1', 1: '0', I: 'i' } },
}[key];
const pmPath = (b) => resolve(HERE, '..', `v8s_plane_${key}_p1_${b}.pm`);

function readGrid(path) {
  const lines = readFileSync(path, 'utf8').split('\n');
  const gi = lines.indexOf('grid:');
  const rows = [];
  for (let i = gi + 1; i < lines.length && lines[i].startsWith('  ') && lines[i].trim(); i++) rows.push(lines[i].trim());
  return { lines, gi, rows };
}
const b0 = readGrid(pmPath('b0')).rows;
const anchor = readFileSync(pmPath('b0'), 'utf8').match(/^anchor:\s*(\d+),\s*(\d+)/m);
const AX = Number(anchor[1]);
const H = b0.length, W = b0[0].length;
const at = (x, y) => (x >= 0 && y >= 0 && x < W && y < H ? b0[y][x] : '.');
const LIT = { 2: '3', 1: '2', 0: '1', k: 'k' };

for (const [name, bank] of [['bm2', -2], ['bm1', -1], ['bp1', 1], ['bp2', 2]]) {
  const step = Math.abs(bank) - 1;
  const dir = Math.sign(bank); // +1: roll right, the right wing dips
  const slide = CFG.slide[step] * dir;
  const [sDip, sRise] = CFG.scale[step];
  const half = CFG.fuseHalf;
  const out = [];
  for (let y = 0; y < H; y++) {
    let row = '';
    for (let X = 0; X < W; X++) {
      const x = X - AX + 0.5;
      let ch;
      if (y < CFG.noseRows && Math.abs(x) <= half + 2) {
        // Spinner / projector rows: the whole nose slides with the features (keeps the prop hub round).
        ch = at(X - slide, y);
      } else if (CFG.lowRows && y >= CFG.lowRows[0] && y <= CFG.lowRows[1] && Math.abs(x) <= half + 1) {
        // Low-slung nose parts (cheek projectors): slide half as far, outline included.
        ch = at(X - Math.trunc(slide / 2), y);
      } else if (Math.abs(x) <= half) {
        // Hull zone: keep the outline, slide the features.
        const base = at(X, y);
        if (base === '.') { row += '.'; continue; }
        const src = at(X - slide, y);
        const srcX = X - slide - AX + 0.5;
        if (src !== '.' && Math.abs(srcX) <= half) ch = src;
        else ch = dir > 0 ? (LIT[base] ?? '3') : base === 'k' ? 'k' : '1';
        if (dir > 0 && ch === 'k' && x < 0) ch = '1';
      } else {
        const dip = Math.sign(x) === dir;
        const s = dip ? sDip : sRise;
        const sx = Math.sign(x) * (half + (Math.abs(x) - half) / s);
        const SX = Math.floor(sx + AX - 0.5 + 0.5);
        ch = at(SX, y);
        if (ch !== '.' && dip) ch = CFG.liveryDark[ch] ?? ch;
      }
      row += ch;
    }
    out.push(row.split(''));
  }
  // Shadow-side outline re-run: an opaque pixel with an empty right or lower neighbour is outlined.
  const op = (x, y) => x >= 0 && y >= 0 && x < W && y < H && out[y][x] !== '.';
  const fin = out.map((r) => r.slice());
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!op(x, y)) continue;
    if (!op(x + 1, y) || !op(x, y + 1)) fin[y][x] = 'k';
  }
  const g = readGrid(pmPath(name));
  const lines = g.lines;
  lines.splice(g.gi + 1, g.rows.length, ...fin.map((r) => `  ${r.join('')}`));
  writeFileSync(pmPath(name), lines.join('\n'));
}
console.log(`rolled ${key} b0 -> bm2, bm1, bp1, bp2`);
}
