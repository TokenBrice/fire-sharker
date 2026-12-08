// Evidence backdrop: a playfield-sized patch of the Classic Stage 6 golden dunes (assets/palettes/classic_s6.json sand
// ramp plus the committed crescent dune stamps in assets/tiles/classic_s6/dunes.png). Studies and contact sheets only.

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng } from '../../../gfx/png.mjs';
import { blit, newImg, type Img } from '../bossC3/compose.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const PAL = JSON.parse(readFileSync(resolve(ROOT, 'assets/palettes/classic_s6.json'), 'utf8')) as { sand: string[] };
const rgb = (h: string): [number, number, number] => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

interface Stamp { id: string; x: number; y: number; w: number; h: number }

export function sandImage(w = 270, h = 360, scrollY = 0): Img {
  const img = newImg(w, h, rgb(PAL.sand[4]!));
  // broad low-frequency value patches (D3 hollows, D5 rises) and sparse ripple lines
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const wy = y - scrollY;
    const n = Math.sin(x * 0.031 + wy * 0.018) + Math.sin(x * 0.012 - wy * 0.027 + 1.3);
    const rip = Math.sin((x * 0.82 + wy * 0.57) * 0.5) > 0.93 && Math.sin(x * 0.05 + wy * 0.09) > 0.1;
    const k = rip ? 5 : n > 1.1 ? 5 : n < -1.2 ? 3 : 4;
    const c = rgb(PAL.sand[k]!);
    img.data.set([c[0], c[1], c[2], 255], (y * w + x) * 4);
  }
  const meta = JSON.parse(readFileSync(resolve(ROOT, 'assets/tiles/classic_s6/dunes.json'), 'utf8')) as { stamps: Stamp[] };
  const sheet = decodePng(readFileSync(resolve(ROOT, 'assets/tiles/classic_s6/dunes.png'))) as Img;
  const cut = (s: Stamp): Img => {
    const o: Img = { width: s.w, height: s.h, data: new Uint8Array(s.w * s.h * 4) };
    for (let y = 0; y < s.h; y++) o.data.set(sheet.data.subarray(((s.y + y) * sheet.width + s.x) * 4, ((s.y + y) * sheet.width + s.x + s.w) * 4), y * s.w * 4);
    return o;
  };
  const by = new Map(meta.stamps.map((s) => [s.id, s]));
  for (const [id, x, y] of [['dune_barchan_l', 10, 40], ['dune_ridge_l', 160, 150], ['dune_barchan_m', 30, 250], ['dune_barchan_s', 200, 10]] as const) {
    const s = by.get(id);
    if (s) blit(img, cut(s), x, y + scrollY);
  }
  return img;
}
