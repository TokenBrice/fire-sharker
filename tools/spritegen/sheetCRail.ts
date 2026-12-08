#!/usr/bin/env node
// Contact sheet for assets/sprites/c-rail (task u2) over synthetic Classic grounds: sand, industrial metal deck and
// snow (no browser needed). Units are assembled as the runtime draws them: silhouette contact shadow, hull frame,
// turret frame at its ring. The coupled train (locomotive + flak car + cannon car) sits on a rail track.
//   node tools/spritegen/sheetCRail.ts [--out dir] [--tag name] [--crop]   -> sheet[-tag]-{1x,3x}.png
// `--crop` also writes a 3x close-up of the train on each ground.

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import { dirRotation } from './units/s2/parts.ts';
import { PREVIEW, RAIL_SHADOW } from './units/c/roster.ts';
import { CANNON_FRONT, CANNON_REAR } from './units/c/cannonCar.ts';
import { FLAK_FRONT, FLAK_REAR } from './units/c/flakCar.ts';
import { LOCO_REAR } from './units/c/locomotive.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2).filter((a) => a !== '--');
const opt: Record<string, string> = {};
for (let i = 0; i < args.length; i++) if (args[i]!.startsWith('--')) opt[args[i]!.slice(2)] = args[i + 1]?.startsWith('--') === false ? args[++i]! : '1';
const OUT = resolve(ROOT, opt.out ?? 'agents/graphics-review/rollout/u2');

interface Img { width: number; height: number; data: Uint8Array }
interface Entry { id: string; x: number; y: number; w: number; h: number; anchorX: number; anchorY: number }
const DIR = resolve(ROOT, 'assets/sprites/c-rail');
const man = JSON.parse(readFileSync(resolve(DIR, 'manifest.json'), 'utf8')) as { image: string; sprites: Entry[] };
const sheetImg = readPng(resolve(DIR, man.image)) as Img;
const byId = new Map(man.sprites.map((s) => [s.id.slice(4), s]));

const hash = (x: number, y: number) => {
  let h = Math.imul(x ^ 0x27d4eb2d, 0x165667b1) ^ Math.imul(y ^ 0x9e3779b9, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 12)) >>> 0) / 0x1_0000_0000;
};
const rgb = (hex: string): [number, number, number] => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

type Ground = 'sand' | 'metal' | 'snow';
function groundPx(g: Ground, x: number, y: number): [number, number, number] {
  if (g === 'sand') {
    const band = Math.sin((y + Math.sin(x * 0.09) * 6) * 0.35);
    const n = hash(x >> 1, y >> 1);
    return rgb(band > 0.7 ? '#e8c890' : band < -0.75 ? '#b08850' : n > 0.93 ? '#a07a48' : n < 0.05 ? '#f2d8a0' : '#d4ae74');
  }
  if (g === 'metal') {
    const px = x % 32, py = y % 24;
    if (px === 0 || py === 0) return rgb('#2e3036');
    if (px === 1 || py === 1) return rgb('#8a8e96');
    if ((px === 4 || px === 28) && (py === 4 || py === 20)) return rgb('#9ea2aa');
    const n = hash(x, y);
    return rgb(((x >> 5) + (y / 24 | 0)) % 2 ? (n > 0.9 ? '#5a5e66' : '#62666e') : n > 0.9 ? '#6a6e76' : '#70747c');
  }
  const drift = Math.sin(x * 0.05 + y * 0.11) + Math.sin(y * 0.07 - x * 0.03);
  const n = hash(x, y);
  return rgb(drift > 1.3 ? '#b4c6dc' : drift > 0.9 ? '#d0dcea' : n > 0.96 ? '#c4d2e2' : '#eef3f8');
}

function fill(g: Ground, w: number, h: number): Img {
  const img: Img = { width: w, height: h, data: new Uint8Array(w * h * 4) };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) img.data.set([...groundPx(g, x, y), 255], (y * w + x) * 4);
  return img;
}

/** Ballast bed, sleepers and two rails centred on x = cx (gauge 16). */
function railTrack(img: Img, cx: number, g: Ground): void {
  const set = (x: number, y: number, hex: string) => { if (x >= 0 && x < img.width) img.data.set([...rgb(hex), 255], (y * img.width + x) * 4); };
  for (let y = 0; y < img.height; y++) {
    for (let x = cx - 13; x <= cx + 13; x++) {
      const n = hash(x * 3, y * 7);
      set(x, y, g === 'snow' ? (n > 0.6 ? '#9aa4b0' : '#c8d0da') : n > 0.6 ? '#4e4a48' : n > 0.25 ? '#625c58' : '#78716a');
    }
    if (y % 5 < 2) for (let x = cx - 11; x <= cx + 11; x++) set(x, y, y % 5 === 0 ? '#5c3a22' : '#3a2416');
    for (const r of [cx - 8, cx + 8]) { set(r, y, '#c8ccd4'); set(r + 1, y, '#3c424e'); }
  }
}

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
const SH = 0.527;

/** Draw a unit (shadow pass then sprite pass) with hull direction hd (16-set) and turret aim ta. */
function unit(img: Img, name: string, cx: number, cy: number, hd = 8, ta = 8): void {
  const u = PREVIEW.find((p) => p.name === name)!;
  const hullId = u.hullDirs ? `${u.hull}_d${pad(hd)}` : u.hull;
  const rad = u.hullDirs ? dirRotation(16, hd) : 0;
  const [sx, sy] = u.air ? [10, 12] : u.shadow ?? [3, 4];
  const tur = (u.turrets ?? []).map((t) => ({
    id: `${t.base}_d${pad(ta)}`,
    x: cx + t.ring[0] * Math.cos(rad) - t.ring[1] * Math.sin(rad), y: cy + t.ring[0] * Math.sin(rad) + t.ring[1] * Math.cos(rad),
  }));
  blit(img, hullId, cx, cy, [sx, sy, u.air ? 0.62 : SH]);
  for (const t of tur) blit(img, t.id, t.x, t.y, [sx, sy, 0.45]);
  blit(img, hullId, cx, cy);
  for (const t of tur) blit(img, t.id, t.x, t.y);
}

function wreck(img: Img, name: string, cx: number, cy: number): void {
  blit(img, PREVIEW.find((p) => p.name === name)!.wreck!, cx, cy);
}

/** One 270x360 board per ground. */
function board(g: Ground): Img {
  const img = fill(g, 270, 360);
  // coupled train on the left track: loco leading (bottom), flak car, cannon car
  const tx = 30;
  railTrack(img, tx, g);
  const locoY = 300, flakY = locoY + LOCO_REAR - 3 - FLAK_FRONT - 3, cannonY = flakY + FLAK_REAR - 3 - CANNON_FRONT - 3;
  for (const [n, y, ta] of [['locomotive', locoY, 8], ['flak car', flakY, 10], ['cannon car', cannonY, 7]] as const) unit(img, n, tx, y, 8, ta);
  // second track: wrecks of the train
  railTrack(img, 76, g);
  wreck(img, 'cannon car', 76, 60); wreck(img, 'flak car', 76, 150); wreck(img, 'locomotive', 76, 240);
  blit(img, 'rail_car_husk', 76, 326);
  // vehicles
  unit(img, 'classic heavy tank', 140, 52); wreck(img, 'classic heavy tank', 210, 52);
  unit(img, 'heavy crawler', 128, 140, 8, 9); unit(img, 'heavy crawler', 186, 140, 6, 3); wreck(img, 'heavy crawler', 242, 140);
  unit(img, 'supply truck', 118, 222, 8); unit(img, 'supply truck', 152, 222, 10); unit(img, 'supply truck', 196, 222, 4); wreck(img, 'supply truck', 242, 222);
  unit(img, 'cannon car', 132, 310, 8, 11); unit(img, 'flak car', 180, 310, 8, 3);
  unit(img, 'rail drone', 230, 296);
  return img;
}

const grounds: Ground[] = ['sand', 'metal', 'snow'];
const boards = grounds.map(board);
const W = boards.length * 272 - 2, H = 360;
const sheet: Img = { width: W, height: H, data: new Uint8Array(W * H * 4) };
boards.forEach((b, i) => { for (let y = 0; y < H; y++) sheet.data.set(b.data.subarray(y * 270 * 4, (y + 1) * 270 * 4), (y * W + i * 272) * 4); });
const tag = opt.tag ? `-${opt.tag}` : '';
writePng(resolve(OUT, `sheet${tag}-1x.png`), sheet);
writePng(resolve(OUT, `sheet${tag}-3x.png`), scaleNearest(sheet, 3));
if (opt.crop) {
  // 3x crop: the train + first vehicle column on each ground
  const cw = 130, ch = 360;
  const crop: Img = { width: grounds.length * (cw + 2) - 2, height: ch, data: new Uint8Array((grounds.length * (cw + 2) - 2) * ch * 4) };
  boards.forEach((b, i) => { for (let y = 0; y < ch; y++) crop.data.set(b.data.subarray(y * 270 * 4, (y * 270 + cw) * 4), (y * crop.width + i * (cw + 2)) * 4); });
  writePng(resolve(OUT, `train${tag}-3x.png`), scaleNearest(crop, 3));
}
console.log(`-> ${OUT}/sheet${tag}-{1x,3x}.png`);
