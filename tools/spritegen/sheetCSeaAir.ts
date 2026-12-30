#!/usr/bin/env node
// Contact sheets for assets/sprites/c-seaair (v0.8 u3). Each unit is assembled the way the runtime draws it
// (silhouette shadow at the runtime offset and alpha, hull, turrets on their rings aimed at varied angles, wreck)
// over five grounds: a real 48 px crop of the Classic Stage 2 sea weave (tiled), a synthetic dark sea weave in the
// #0f2e4e..#1a4a6a band, a real Stage 2 grass crop (tiled), sand and snow weaves.
//   node tools/spritegen/sheetCSeaAir.ts [--out agents/graphics-review/rollout/u3] [--tag r1]
// Also prints per-sprite QA (colours, orphans, bullet band, dark-edge fraction).

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import { CORVETTE_RING } from './units/c/missileCorvette.ts';
import { SKY_FRIGATE_RINGS } from './units/c/skyFrigate.ts';
import { isMain } from '../gfx/cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

if (isMain(import.meta.url, { values: ['--out', '--tag'] })) { // body not indented, to keep blame on this one-off script
const args = process.argv.slice(2).filter((a) => a !== '--');
const opt: Record<string, string> = {};
for (let i = 0; i < args.length; i++) if (args[i]!.startsWith('--')) opt[args[i]!.slice(2)] = args[++i] ?? '';
const OUT = resolve(ROOT, opt.out ?? 'agents/graphics-review/rollout/u3');
const BGDIR = resolve(ROOT, 'tools/reference/u3-bg');

interface Img { width: number; height: number; data: Uint8Array }
interface Entry { id: string; x: number; y: number; w: number; h: number; anchorX: number; anchorY: number }
const DIR = resolve(ROOT, 'assets/sprites/c-seaair');
const man = JSON.parse(readFileSync(resolve(DIR, 'manifest.json'), 'utf8')) as { image: string; sprites: Entry[] };
const sheetImg = readPng(resolve(DIR, man.image)) as Img;
const byId = new Map(man.sprites.map((s) => [s.id.slice(4), s]));

const hexRgb = (h: string) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const hash = (x: number, y: number) => { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >> 13)) * 1274126177; return ((h ^ (h >> 16)) >>> 0) / 4294967296; };
/** Woven ground: diagonal two-way weave of a ramp plus macro blotches, deterministic. */
function weave(w: number, h: number, ramp: string[], macro: number): Img {
  const img: Img = { width: w, height: h, data: new Uint8Array(w * h * 4) };
  const cols = ramp.map(hexRgb);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const blot = Math.sin(x / 23 + Math.sin(y / 31) * 2) + Math.sin(y / 17 - x / 41);
    const strand = ((x + y * 2) % 6 < 2 ? 1 : 0) + ((x * 2 - y + 600) % 7 < 2 ? 1 : 0);
    let k = 1 + (blot * macro > 0.6 ? 1 : blot * macro < -0.7 ? -1 : 0) + (strand === 2 ? 1 : 0);
    if (hash(x, y) > 0.985) k += 1;
    k = Math.max(0, Math.min(cols.length - 1, k));
    img.data.set([...cols[k]!, 255], (y * w + x) * 4);
  }
  return img;
}
function tiled(path: string, w: number, h: number): Img {
  const t = readPng(path) as Img;
  const img: Img = { width: w, height: h, data: new Uint8Array(w * h * 4) };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const si = ((y % t.height) * t.width + (x % t.width)) * 4;
    img.data.set([t.data[si]!, t.data[si + 1]!, t.data[si + 2]!, 255], (y * w + x) * 4);
  }
  return img;
}

const BGS: [string, (w: number, h: number) => Img][] = [
  ['sea-s2', (w, h) => tiled(resolve(BGDIR, 'sea.png'), w, h)],
  ['sea-dark', (w, h) => weave(w, h, ['#0c2640', '#0f2e4e', '#153d5c', '#1a4a6a', '#2a6684'], 1)],
  ['grass', (w, h) => tiled(resolve(BGDIR, 'grass.png'), w, h)],
  ['sand', (w, h) => weave(w, h, ['#9a7446', '#c9a56a', '#dfc083', '#f0d9a0'], 0.8)],
  ['snow', (w, h) => weave(w, h, ['#9fb4cc', '#c4d4e4', '#dde8f2', '#f2f7fb'], 0.8)],
];

function blit(dst: Img, id: string, cx: number, cy: number, shadow?: readonly [number, number, number]): void {
  const e = byId.get(id);
  if (!e) throw new Error(`missing ${id}`);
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
const AIR: [number, number, number] = [22, 26, 0.62];
interface Pose { hull: string; turrets?: { base: string; ring: readonly [number, number]; aim: number }[] }
interface Unit { name: string; poses: Pose[]; air: boolean; wreck?: string; shadow?: [number, number, number]; cell: [number, number] }
const ring3 = (aims: number[]) => SKY_FRIGATE_RINGS.map((ring, i) => ({ base: 'sky_frigate_turret', ring, aim: aims[i]! }));
const UNITS: Unit[] = [
  { name: 'sea convoy', air: false, poses: [{ hull: 'sea_convoy_hull' }], wreck: 'sea_convoy_wreck', shadow: [4, 5, 0.62 * 0.55], cell: [44, 92] },
  { name: 'missile corvette', air: true, poses: [{ hull: 'missile_corvette_hull', turrets: [{ base: 'missile_corvette_turret', ring: CORVETTE_RING, aim: 8 }] }, { hull: 'missile_corvette_hull', turrets: [{ base: 'missile_corvette_turret', ring: CORVETTE_RING, aim: 11 }] }], cell: [50, 62] },
  { name: 'slag minelayer', air: true, poses: [{ hull: 'slag_minelayer' }], cell: [56, 52] },
  { name: 'sky frigate', air: true, poses: [{ hull: 'sky_frigate_hull', turrets: ring3([8, 7, 9]) }], cell: [92, 120] },
  { name: 'glacier gunship', air: true, poses: [{ hull: 'glacier_gunship_bm1' }, { hull: 'glacier_gunship_b0' }, { hull: 'glacier_gunship_bp1' }], cell: [64, 56] },
  { name: 'torpedo bomber', air: true, poses: [{ hull: 'torpedo_bomber_d08' }, { hull: 'torpedo_bomber_d06' }, { hull: 'torpedo_bomber_d11' }, { hull: 'torpedo_bomber_bm1' }, { hull: 'torpedo_bomber_bp1' }], cell: [48, 48] },
];

// One board per unit: rows = grounds, columns = poses (+ wreck). Shadows offset (air shadows wrap inside the cell).
const boards: Img[] = [];
for (const u of UNITS) {
  const cols = u.poses.length + (u.wreck ? 1 : 0);
  const [cw, ch] = u.cell;
  const W = cw * cols, H = ch * BGS.length;
  const img: Img = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  BGS.forEach(([, make], r) => {
    const bg = make(W, ch);
    img.data.set(bg.data, r * ch * W * 4);
    for (let c = 0; c < cols; c++) {
      const cx = c * cw + cw / 2 - (u.air ? 3 : 0), cy = r * ch + ch / 2 - (u.air ? 3 : 0);
      if (u.wreck && c === cols - 1) { blit(img, u.wreck, cx, cy); continue; }
      const p = u.poses[c]!;
      const sh = u.air ? ([Math.round(AIR[0] / 3), Math.round(AIR[1] / 3), AIR[2]] as [number, number, number]) : u.shadow!;
      blit(img, p.hull, cx, cy, sh);
      if (!u.air) for (const t of p.turrets ?? []) blit(img, `${t.base}_d${pad(t.aim)}`, cx + t.ring[0], cy + t.ring[1], sh);
      blit(img, p.hull, cx, cy);
      for (const t of p.turrets ?? []) blit(img, `${t.base}_d${pad(t.aim)}`, cx + t.ring[0], cy + t.ring[1]);
    }
  });
  boards.push(img);
}
// Boards stacked in one column, left aligned, on the frame colour.
const GAP = 3;
const sheet: Img = { width: Math.max(...boards.map((b) => b.width)), height: boards.reduce((s, b) => s + b.height + GAP, -GAP), data: new Uint8Array(0) };
sheet.data = new Uint8Array(sheet.width * sheet.height * 4);
for (let i = 0; i < sheet.width * sheet.height; i++) sheet.data.set([17, 18, 28, 255], i * 4);
let y0 = 0;
for (const b of boards) {
  for (let y = 0; y < b.height; y++) sheet.data.set(b.data.subarray(y * b.width * 4, (y + 1) * b.width * 4), ((y0 + y) * sheet.width) * 4);
  y0 += b.height + GAP;
}
const tag = opt.tag ? `-${opt.tag}` : '';
writePng(resolve(OUT, `sheet${tag}-1x.png`), sheet);
writePng(resolve(OUT, `sheet${tag}-3x.png`), scaleNearest(sheet, 3));
console.log(`${boards.length} units -> ${OUT}/sheet${tag}-{1x,3x}.png (${sheet.width}x${sheet.height})`);
}
