#!/usr/bin/env node
// Contact sheet for assets/sprites/c-fort (task u1): every fortification assembled the way the runtime draws it
// (silhouette contact shadow at the rig offset, base, turret frames at the pivot), intact poses, shutter states and
// wreck, over sand / grass / concrete / snow / metal-deck grounds (patterned from the Stage 2 ground ramps).
//   node tools/spritegen/sheetCFort.ts [--out agents/graphics-review/rollout/u1] [--tag r1]

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import { FORT_PREVIEW } from './units/c/fortRoster.ts';
import { isMain } from '../gfx/cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

if (isMain(import.meta.url, { values: ['--out', '--tag', '--grounds'] })) { // body not indented, to keep blame on this one-off script
const args = process.argv.slice(2).filter((a) => a !== '--');
const opt: Record<string, string> = {};
for (let i = 0; i < args.length; i++) if (args[i]!.startsWith('--')) opt[args[i]!.slice(2)] = args[++i] ?? '';
const OUT = resolve(ROOT, opt.out ?? 'agents/graphics-review/rollout/u1');

interface Img { width: number; height: number; data: Uint8Array }
interface Entry { id: string; x: number; y: number; w: number; h: number; anchorX: number; anchorY: number }
const DIR = resolve(ROOT, 'assets/sprites/c-fort');
const man = JSON.parse(readFileSync(resolve(DIR, 'manifest.json'), 'utf8')) as { image: string; sprites: Entry[] };
const sheetImg = readPng(resolve(DIR, man.image)) as Img;
const byId = new Map(man.sprites.map((s) => [s.id.slice(4), s]));

const GROUNDS: Record<string, string[]> = {
  sand: ['#c9a56a', '#dfc083', '#d4b276', '#9a7446'],
  grass: ['#22672e', '#3c9a3e', '#2b6b38', '#164a24'],
  concrete: ['#afb4ba', '#979da5', '#c8ccd2', '#6e7682'],
  snow: ['#dfe9f1', '#f4f8fb', '#c6d6e4', '#9fb4c6'],
  deck: ['#525964', '#3a3f48', '#6e7682', '#2a2e36'],
};
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hash = (x: number, y: number) => { let n = (x * 374761393 + y * 668265263) >>> 0; n = ((n ^ (n >>> 13)) * 1274126177) >>> 0; return (n >>> 8) / 16777216; };

function ground(name: string, w: number, h: number): Img {
  const pal = GROUNDS[name]!.map(rgb);
  const img: Img = { width: w, height: h, data: new Uint8Array(w * h * 4) };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // macro blotches (8 px cells) + sparse 2x2 micro clumps, deck = plate seams
    const macro = hash(x >> 3, y >> 3) > 0.6 ? 1 : 0;
    const micro = hash(x >> 1, (y >> 1) + 999);
    let k = macro ? 1 : 0;
    if (micro > 0.9) k = 2;
    if (micro < 0.05) k = 3;
    if (name === 'deck') k = x % 24 === 0 || y % 16 === 0 ? 3 : (x % 24 === 1 || y % 16 === 1) ? 2 : macro;
    if (name === 'concrete') k = x % 32 === 0 || y % 32 === 0 ? 3 : micro > 0.93 ? 2 : macro;
    const c = pal[k]!;
    img.data.set([c[0]!, c[1]!, c[2]!, 255], (y * w + x) * 4);
  }
  return img;
}

function blit(dst: Img, id: string, cx: number, cy: number, shadow?: readonly [number, number, number]): void {
  const e = byId.get(id);
  if (!e) return;
  const [dx, dy, a] = shadow ?? [0, 0, 1];
  const ox = Math.round(cx) - e.anchorX + dx, oy = Math.round(cy) - e.anchorY + dy;
  for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) {
    const si = ((e.y + y) * sheetImg.width + e.x + x) * 4;
    if (!sheetImg.data[si + 3]) continue;
    const tx = ox + x, ty = oy + y;
    if (tx < 0 || ty < 0 || tx >= dst.width || ty >= dst.height) continue;
    const di = (ty * dst.width + tx) * 4;
    for (let k = 0; k < 3; k++) dst.data[di + k] = shadow ? Math.round(dst.data[di + k]! * (1 - a)) : sheetImg.data[si + k]!;
  }
}

const pad = (n: number) => String(n).padStart(2, '0');
const SHADOW_A = 0.85 * 0.62; // runtime contact-shadow alpha x shadow tint

/** One board: all units in rows over one ground, 270 px wide (the playfield width). */
function board(name: string): Img {
  const rows = FORT_PREVIEW.map((u) => {
    const slots: { id: string; aim?: number }[] = u.turret
      ? [{ id: u.hull, aim: 8 }, { id: u.hull, aim: 10 }, { id: u.hull, aim: 5 }, { id: u.wreck }]
      : [{ id: u.hull }, ...(u.states ?? []).map((id) => ({ id })), { id: u.wreck }];
    const h = Math.max(...slots.map((s) => byId.get(s.id)?.h ?? 0)) + 6;
    return { u, slots, h };
  });
  const H = rows.reduce((s, r) => s + r.h, 0);
  const img = ground(name, 270, H);
  let y0 = 0;
  for (const { u, slots, h } of rows) {
    const step = 270 / slots.length, cy = y0 + Math.round(h / 2) - 2;
    slots.forEach((s, i) => {
      const cx = Math.round(step * (i + 0.5));
      const wreck = s.id === u.wreck;
      if (!wreck) blit(img, s.id, cx, cy, [u.shadow[0], u.shadow[1], SHADOW_A]);
      if (u.turret && s.aim !== undefined) blit(img, `${u.turret}_d${pad(s.aim)}`, cx, cy, [u.shadow[0], u.shadow[1], SHADOW_A * 0.85]);
      blit(img, s.id, cx, cy);
      if (u.turret && s.aim !== undefined) blit(img, `${u.turret}_d${pad(s.aim)}`, cx, cy);
    });
    y0 += h;
  }
  return img;
}

const names = (opt.grounds ?? 'sand,grass,concrete,snow,deck').split(',');
const boards = names.map(board);
const GAP = 3, W = boards.length * 270 + (boards.length - 1) * GAP, H = Math.max(...boards.map((b) => b.height));
const sheet: Img = { width: W, height: H, data: new Uint8Array(W * H * 4) };
for (let i = 0; i < W * H; i++) sheet.data.set([11, 13, 26, 255], i * 4);
boards.forEach((b, i) => {
  for (let y = 0; y < b.height; y++) sheet.data.set(b.data.subarray(y * 270 * 4, (y + 1) * 270 * 4), (y * W + i * (270 + GAP)) * 4);
});
const tag = opt.tag ? `-${opt.tag}` : '';
writePng(resolve(OUT, `sheet${tag}-1x.png`), sheet);
writePng(resolve(OUT, `sheet${tag}-3x.png`), scaleNearest(sheet, 3));
console.log(`${boards.length} grounds -> ${OUT}/sheet${tag}-{1x,3x}.png (${W}x${H})`);
}
