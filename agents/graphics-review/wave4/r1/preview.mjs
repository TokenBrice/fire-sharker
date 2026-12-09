#!/usr/bin/env node
// r1 look-and-fix board: composite v8 pack sprites (any pack) at 1x over a capture resampled to the 270x360 field,
// with the renderer's shadows (air: silhouette alpha 0.62 at +22,+26; ground: contact alpha 0.85 at +3,+4), then
// write 1x and 3x. Usage:
//   node preview.mjs <bg-canvas.png> <out.png> id@x,y[:air|:ground] ...   [--crop x,y,w,h] (crop in field px)
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, writePng, resampleNearest } from '../../../../tools/gfx/png.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const args = process.argv.slice(2);
let crop = null;
const ci = args.indexOf('--crop');
if (ci >= 0) { crop = args[ci + 1].split(',').map(Number); args.splice(ci, 2); }
const [bgPath, outPath, ...specs] = args;
const sprites = new Map();
for (const d of readdirSync(join(ROOT, 'assets/sprites'))) {
  const mp = join(ROOT, 'assets/sprites', d, 'manifest.json');
  if (!existsSync(mp)) continue;
  const m = JSON.parse(readFileSync(mp, 'utf8'));
  const img = readPng(join(ROOT, 'assets/sprites', d, m.image));
  for (const s of m.sprites) sprites.set(s.id, { ...s, img });
}
const bg0 = readPng(resolve(bgPath));
const bg = resampleNearest(bg0, 270, 360);
const put = (x, y, r, g, b, a) => {
  if (x < 0 || y < 0 || x >= 270 || y >= 360) return;
  const i = (y * 270 + x) * 4;
  bg.data[i] = Math.round(bg.data[i] * (1 - a) + r * a);
  bg.data[i + 1] = Math.round(bg.data[i + 1] * (1 - a) + g * a);
  bg.data[i + 2] = Math.round(bg.data[i + 2] * (1 - a) + b * a);
};
const list = specs.map((sp) => {
  const [idPart, kind = 'air'] = sp.split(':');
  const [id, pos] = idPart.split('@');
  const [x, y] = pos.split(',').map(Number);
  const s = sprites.get(id);
  if (!s) throw new Error(`unknown sprite ${id}`);
  return { s, x, y, kind };
});
for (const pass of ['shadow', 'sprite']) for (const { s, x, y, kind } of list) {
  const [sx, sy, al] = pass === 'shadow' ? (kind === 'ground' ? [3, 4, 0.85] : kind === 'none' ? [0, 0, 0] : [22, 26, 0.62]) : [0, 0, 1];
  if (!al) continue;
  for (let yy = 0; yy < s.h; yy++) for (let xx = 0; xx < s.w; xx++) {
    const i = ((s.y + yy) * s.img.width + s.x + xx) * 4;
    if (!s.img.data[i + 3]) continue;
    const px = x - s.anchorX + xx + sx, py = y - s.anchorY + yy + sy;
    if (pass === 'shadow') put(px, py, 0, 0, 0, al);
    else put(px, py, s.img.data[i], s.img.data[i + 1], s.img.data[i + 2], 1);
  }
}
const c = crop ?? [0, 0, 270, 360];
const cut = resampleNearest(bg, c[2], c[3], { x: c[0], y: c[1], w: c[2], h: c[3] });
const big = resampleNearest(cut, c[2] * 3, c[3] * 3);
const W = c[2] + 8 + big.width, H = big.height;
const out = { width: W, height: H, data: new Uint8Array(W * H * 4) };
for (let i = 0; i < W * H; i++) out.data.set([24, 24, 30, 255], i * 4);
const blit = (im, ox) => { for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) out.data.set(im.data.subarray((y * im.width + x) * 4, (y * im.width + x) * 4 + 4), ((y) * W + ox + x) * 4); };
blit(cut, 0); blit(big, c[2] + 8);
writePng(resolve(outPath), out);
console.log('wrote', outPath, W, H);
