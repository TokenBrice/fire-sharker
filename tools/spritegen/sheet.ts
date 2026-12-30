#!/usr/bin/env node
// Contact sheet for the Phase 1 pilot packs (assets/sprites/pilot-{l,s,p}): every pack present, units assembled
// the way the runtime draws them (hull + turret frame at its ring, silhouette shadows), over Classic Stage 2
// palette swatches and an optional terrain capture. Writes sheet-1x.png and sheet-4x.png.
//   node tools/spritegen/sheet.ts [--over capture.png --crop x,y,w,h] [--out dir] [--packs l,s,p]

import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, resampleNearest, scaleNearest, writePng } from '../gfx/png.mjs';
import { isMain } from '../gfx/cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

if (isMain(import.meta.url)) { // body not indented, to keep blame on this one-off script
const args = process.argv.slice(2).filter((a) => a !== '--');
const opt: Record<string, string> = {};
for (let i = 0; i < args.length; i++) if (args[i]!.startsWith('--')) opt[args[i]!.slice(2)] = args[++i] ?? '';
const OUT = resolve(ROOT, opt.out ?? 'agents/graphics-review/phase1/p1a');

interface Img { width: number; height: number; data: Uint8Array }
interface Entry { id: string; x: number; y: number; w: number; h: number; anchorX: number; anchorY: number; turretRing?: [number, number] }
interface Pack { prefix: string; img: Img; byId: Map<string, Entry> }

function loadPack(letter: string): Pack | null {
  const dir = resolve(ROOT, `assets/sprites/pilot-${letter}`);
  if (!existsSync(resolve(dir, 'manifest.json'))) return null;
  const man = JSON.parse(readFileSync(resolve(dir, 'manifest.json'), 'utf8')) as { image: string; sprites: Entry[] };
  return { prefix: `v8${letter}_`, img: readPng(resolve(dir, man.image)), byId: new Map(man.sprites.map((s) => [s.id, s])) };
}

const SHADOW = { air: [22, 26, 0.62], ground: [3, 4, 0.62 * 0.85], turret: [3, 4, 0.62 * 0.72] } as const;

function blit(dst: Img, pack: Pack, id: string, cx: number, cy: number, mode: 'color' | keyof typeof SHADOW = 'color'): void {
  const e = pack.byId.get(pack.prefix + id);
  if (!e) return;
  const [dx, dy, a] = mode === 'color' ? [0, 0, 1] : SHADOW[mode];
  const ox = Math.round(cx) - e.anchorX + dx, oy = Math.round(cy) - e.anchorY + dy;
  for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) {
    const si = ((e.y + y) * pack.img.width + e.x + x) * 4;
    if (!pack.img.data[si + 3]) continue;
    const tx = ox + x, ty = oy + y;
    if (tx < 0 || ty < 0 || tx >= dst.width || ty >= dst.height) continue;
    const di = (ty * dst.width + tx) * 4;
    for (let k = 0; k < 3; k++) dst.data[di + k] = mode === 'color' ? pack.img.data[si + k]! : Math.round(dst.data[di + k]! * (1 - a));
  }
}

const S2 = JSON.parse(readFileSync(resolve(ROOT, 'assets/palettes/classic_s2.json'), 'utf8')) as Record<string, string[]>;
const SWATCHES = [S2.vegetation![4]!, S2.vegetation![2]!, S2.ground![4]!, S2.ground![7]!, S2.sea![3]!, S2.sea![5]!];
const COL_W = 45;
const hex = (h: string) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

function board(pack: Pack, over: Img | null): Img {
  const W = COL_W * SWATCHES.length, H = 300;
  const img: Img = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const oy = y - 120;
    if (over && oy >= 0 && oy < over.height && x < over.width) img.data.set(over.data.subarray((oy * over.width + x) * 4, (oy * over.width + x) * 4 + 4), i);
    else img.data.set([...hex(SWATCHES[Math.floor(x / COL_W)]!), 255], i);
  }
  const P = (s: string) => pack.byId.has(pack.prefix + s);
  // row 1: player banks with air shadow (on swatches)
  const banks = ['bm2', 'bm1', 'b0', 'bp1', 'bp2'];
  banks.forEach((b, i) => blit(img, pack, `player_${b}`, 22 + i * COL_W + 8, 24, 'air'));
  banks.forEach((b, i) => blit(img, pack, `player_${b}`, 22 + i * COL_W + 8, 24));
  // row 2: assembled tanks (hull frame or rotated hull) + turret aiming down / at sample directions; gunboat
  const tank = (cx: number, cy: number, hullDir: number, tdir: number) => {
    const hd = String(hullDir).padStart(2, '0'), td = String(tdir).padStart(2, '0');
    const hullId = P(`tank_light_hull_d${hd}`) ? `tank_light_hull_d${hd}` : 'tank_light_hull';
    const hull = pack.byId.get(pack.prefix + hullId);
    const ring = hull?.turretRing ?? [0, -2];
    const r = (hullDir * Math.PI) / 8;
    const tx = cx + ring[0] * Math.cos(r) - ring[1] * Math.sin(r), ty = cy + ring[0] * Math.sin(r) + ring[1] * Math.cos(r);
    blit(img, pack, hullId, cx, cy, 'ground');
    blit(img, pack, hullId, cx, cy);
    blit(img, pack, `tank_light_turret_d${td}`, Math.round(tx), Math.round(ty), 'turret');
    blit(img, pack, `tank_light_turret_d${td}`, Math.round(tx), Math.round(ty));
  };
  for (let i = 0; i < 6; i++) tank(21 + i * COL_W, 84, [0, 0, 2, 4, 6, 8][i]!, [0, 2, 14, 4, 12, 8][i]!);
  // row 3 (over terrain capture): gunboats with turret sweep, wrecks, more tanks
  const gb = (cx: number, cy: number, k: number) => {
    const hull = pack.byId.get(pack.prefix + 'gunboat_hull');
    const ring = hull?.turretRing ?? [0, 9];
    blit(img, pack, 'gunboat_hull', cx, cy, 'ground');
    blit(img, pack, 'gunboat_hull', cx, cy);
    blit(img, pack, `gunboat_turret_d${String(k).padStart(2, '0')}`, cx + ring[0], cy + ring[1]);
  };
  [0, 2, 4, 6, 8].forEach((k, i) => gb(16 + i * 30, 172, k));
  blit(img, pack, 'gunboat_wreck', 16 + 5 * 30, 172);
  blit(img, pack, 'tank_light_wreck', 16 + 6 * 30 + 12, 160);
  blit(img, pack, 'player_bm1', 245, 160, 'air');
  blit(img, pack, 'player_bm1', 245, 160);
  for (let i = 0; i < 6; i++) tank(21 + i * COL_W, 252, [1, 3, 5, 7, 9, 12][i]!, [(i * 3) % 16, 6, 9, 11, 1, 15][i]!);
  // player over the capture too
  return img;
}

const over = opt.over ? (() => {
  const src = readPng(resolve(ROOT, opt.over!)) as Img;
  const [x, y, w, h] = (opt.crop ?? `0,0,${src.width},${src.height}`).split(',').map(Number) as [number, number, number, number];
  // captures are 3x; bring the crop back to 1 logical px per pixel first
  return resampleNearest(src, Math.round(w / 3), Math.round(h / 3), { x, y, w, h }) as Img;
})() : null;

const letters = (opt.packs ?? 'l,s,p').split(',');
const packs = letters.map((l) => [l, loadPack(l)] as const).filter((p): p is readonly [string, Pack] => p[1] !== null);
if (!packs.length) throw new Error('no pilot packs found under assets/sprites/');
const boards = packs.map(([, p]) => board(p, over));
const W = boards[0]!.width, H = boards.reduce((s, b) => s + b.height + 2, -2);
const sheet: Img = { width: W, height: H, data: new Uint8Array(W * H * 4) };
let yy = 0;
for (const b of boards) { sheet.data.set(b.data, yy * W * 4); yy += b.height + 2; }
writePng(resolve(OUT, 'sheet-1x.png'), sheet);
writePng(resolve(OUT, 'sheet-4x.png'), scaleNearest(sheet, 4));
console.log(`packs ${packs.map(([l]) => l).join(',')} -> ${OUT}/sheet-{1x,4x}.png`);
}
