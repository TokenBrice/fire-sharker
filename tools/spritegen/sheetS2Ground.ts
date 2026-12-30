#!/usr/bin/env node
// Contact sheet for assets/sprites/s2-ground over real Classic Stage 2 terrain captures (3x canvases from tools/gfx
// capture with ?v8art=1). Units are assembled the way the runtime draws them: silhouette contact shadow, hull frame,
// turret frames at their rings. Writes sheet-1x.png and sheet-4x.png.
//   node tools/spritegen/sheetS2Ground.ts --captures agents/graphics-review/captures/s2b-terrain [--out dir] [--only name,...]

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, resampleNearest, scaleNearest, writePng } from '../gfx/png.mjs';
import { dirRotation } from './units/s2/parts.ts';
import { PREVIEW } from './units/s2/roster.ts';
import { isMain } from '../gfx/cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

if (isMain(import.meta.url)) { // body not indented, to keep blame on this one-off script
const args = process.argv.slice(2).filter((a) => a !== '--');
const opt: Record<string, string> = {};
for (let i = 0; i < args.length; i++) if (args[i]!.startsWith('--')) opt[args[i]!.slice(2)] = args[++i] ?? '';
const OUT = resolve(ROOT, opt.out ?? 'agents/graphics-review/stage2/s2b');
const CAPS = resolve(ROOT, opt.captures ?? 'agents/graphics-review/captures/s2b-terrain');

interface Img { width: number; height: number; data: Uint8Array }
interface Entry { id: string; x: number; y: number; w: number; h: number; anchorX: number; anchorY: number }
const DIR = resolve(ROOT, 'assets/sprites/s2-ground');
const man = JSON.parse(readFileSync(resolve(DIR, 'manifest.json'), 'utf8')) as { image: string; sprites: Entry[] };
const sheetImg = readPng(resolve(DIR, man.image)) as Img;
const byId = new Map(man.sprites.map((s) => [s.id.slice(4), s]));

/** Logical 270x360 terrain from a 3x capture. */
const terrain = (name: string): Img => {
  const src = readPng(resolve(CAPS, `classic-s2-${name}-canvas.png`)) as Img;
  return resampleNearest(src, 270, 360, { x: 0, y: 0, w: src.width, h: src.height }) as Img;
};
const BG: Record<string, [string, number]> = { land: ['at800', 150], forest: ['at800', 20], grass: ['start', 40], sea: ['at1500', 30], base: ['at2900', 10] };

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
const only = opt.only ? new Set(opt.only.split(',')) : null;
const boards: Img[] = [];
for (const u of PREVIEW) {
  if (only && !only.has(u.name)) continue;
  const hullE = byId.get(u.hullDirs ? `${u.hull}_d08` : u.hull);
  if (!hullE) continue;
  const H = Math.max(hullE.h, ...(u.wreck ? [byId.get(u.wreck)?.h ?? 0] : [])) + 10;
  const [bgName, bgY] = BG[u.bg ?? 'land']!;
  const bg = terrain(bgName);
  const img: Img = { width: 270, height: H, data: new Uint8Array(270 * H * 4) };
  for (let y = 0; y < H; y++) img.data.set(bg.data.subarray(((bgY + y) % 360) * 270 * 4, (((bgY + y) % 360) + 1) * 270 * 4), y * 270 * 4);
  const [shx, shy] = u.shadow ?? [3, 4];
  // poses: hull direction (16-set index) and turret aim index per pose
  const poses: [number, number][] = u.hullDirs ? [[8, 8], [8, 10], [6, 3], [12, 12], [10, 14]] : u.turrets ? [[8, 8], [8, 11], [8, 5], [8, 1]] : [[8, 8]];
  const slots: string[] = [...poses.map(() => 'pose'), ...(u.states ?? []), ...(u.wreck ? ['wreck'] : [])];
  const step = 270 / slots.length;
  slots.forEach((slot, i) => {
    const cx = Math.round(step * (i + 0.5)), cy = Math.round(H / 2);
    if (slot === 'wreck') { blit(img, u.wreck!, cx, cy); return; }
    if (slot !== 'pose') { blit(img, slot, cx, cy, [shx, shy, 0.527]); blit(img, slot, cx, cy); return; }
    const [hd, ta] = poses[i]!;
    const hullId = u.hullDirs ? `${u.hull}_d${pad(hd)}` : u.hull;
    const rad = u.hullDirs ? dirRotation(16, hd) : 0;
    blit(img, hullId, cx, cy, [shx, shy, 0.527]);
    for (const t of u.turrets ?? []) {
      const tx = cx + t.ring[0] * Math.cos(rad) - t.ring[1] * Math.sin(rad), ty = cy + t.ring[0] * Math.sin(rad) + t.ring[1] * Math.cos(rad);
      blit(img, `${t.base}_d${pad(t.count === 16 ? ta : Math.max(0, Math.min(8, 12 - ta)))}`, tx, ty, [shx, shy, 0.45]);
    }
    blit(img, hullId, cx, cy);
    for (const t of u.turrets ?? []) {
      const tx = cx + t.ring[0] * Math.cos(rad) - t.ring[1] * Math.sin(rad), ty = cy + t.ring[0] * Math.sin(rad) + t.ring[1] * Math.cos(rad);
      blit(img, `${t.base}_d${pad(t.count === 16 ? ta : Math.max(0, Math.min(8, 12 - ta)))}`, tx, ty);
    }
  });
  boards.push(img);
}
const W = 270, Ht = boards.reduce((s, b) => s + b.height + 2, -2);
const sheet: Img = { width: W, height: Ht, data: new Uint8Array(W * Ht * 4) };
let yy = 0;
for (const b of boards) { sheet.data.set(b.data, yy * W * 4); yy += b.height + 2; }
const tag = opt.tag ? `-${opt.tag}` : '';
writePng(resolve(OUT, `sheet${tag}-1x.png`), sheet);
writePng(resolve(OUT, `sheet${tag}-4x.png`), scaleNearest(sheet, 4));
console.log(`${boards.length} units -> ${OUT}/sheet${tag}-{1x,4x}.png`);
}
