// Evidence backdrop: the Stage 9 glacier kit (assets/tiles/classic_s9, task k9) tiled into a playfield-sized snowfield
// with sastrugi fields. Only used for studies and contact sheets (never shipped).

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng } from '../../../gfx/png.mjs';
import { newImg, type Img } from '../bossC3/compose.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

interface Tile { id: string; x: number; y: number; w: number; h: number }

export function snowImage(w = 270, h = 360, scrollY = 0): Img {
  const kit = JSON.parse(readFileSync(resolve(ROOT, 'assets/tiles/classic_s9/kit.json'), 'utf8')) as { tiles: Tile[] };
  const png = decodePng(readFileSync(resolve(ROOT, 'assets/tiles/classic_s9/kit.png'))) as { width: number; data: Uint8Array };
  const byId = new Map(kit.tiles.map((t) => [t.id, t]));
  const snow = kit.tiles.filter((t) => t.id.startsWith('snow_v'));
  const img = newImg(w, h);
  const put = (t: Tile, ox: number, oy: number) => {
    for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) {
      const dx = ox + x, dy = oy + y;
      if (dx < 0 || dy < 0 || dx >= w || dy >= h) continue;
      const i = ((t.y + y) * png.width + t.x + x) * 4;
      if (png.data[i + 3]! < 128) continue;
      img.data.set([png.data[i]!, png.data[i + 1]!, png.data[i + 2]!, 255], (dy * w + dx) * 4);
    }
  };
  const T = 16;
  for (let by = -1; by <= Math.ceil(h / T); by++) for (let bx = 0; bx < Math.ceil(w / T); bx++) {
    const wy = by - Math.floor(scrollY / T);
    const v = (((bx * 7 + wy * 13 + ((bx * wy) & 3)) % snow.length) + snow.length) % snow.length;
    put(snow[v]!, bx * T, by * T + (scrollY % T));
  }
  // a sastrugi field (3x3 tiles each), placed away from the boss
  const block = (prefix: string, ox: number, oy: number) => {
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { const t = byId.get(`${prefix}_${i}${j}`); if (t) put(t, ox + i * T, oy + j * T); }
  };
  block('sastrugi_a', 16, 224 + (scrollY % 400));
  block('sastrugi_a', 200, 40 + (scrollY % 400));
  return img;
}
