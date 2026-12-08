// Citadel floor stand-ins for the C10 boss evidence (studies, contact sheets): a terracotta-brick and gunmetal-rampart
// floor in the `classic_citadel` biome colours (src/render/biomes.ts), with a few glowing furnace grates, and the real
// in-game floor cropped from a capture. Never shipped; only used to judge the boss against the ground it sits on.

import { readFileSync } from 'node:fs';
import { decodePng } from '../../../gfx/png.mjs';
import { newImg, type Img } from './compose.ts';
import { hash } from './lib.ts';

const rgb = (n: number): [number, number, number] => [(n >> 16) & 255, (n >> 8) & 255, n & 255];
// classic_citadel biome: base ramp (brick) and road ramp (gunmetal ramparts)
const BRICK = [0x2c1e1b, 0x3d2a25, 0x503730, 0x63453c, 0x75544a].map(rgb);
const ROAD = [0x232526, 0x343739, 0x484c4f, 0x5c6165].map(rgb);
const GLOW = [0x5a1c10, 0xa8401a, 0xe0821c].map(rgb);

/** Brick field with two riveted gunmetal rampart lanes and a few furnace grates. `scroll` moves it down. */
export function citadelFloor(w = 270, h = 360, scroll = 0): Img {
  const img = newImg(w, h);
  const put = (x: number, y: number, c: readonly [number, number, number]) => img.data.set([c[0], c[1], c[2], 255], (y * w + x) * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const Y = y - scroll;
    // running-bond bricks 10x5 with 1 px mortar; large 40x40 paving panels vary the brick tone in big patches
    const row = Math.floor(Y / 5), by = ((Y % 5) + 5) % 5;
    const bx = (((x + (row & 1) * 5) % 10) + 10) % 10;
    const panel = hash(Math.floor(x / 40), Math.floor(Y / 40), 3);
    const base = panel < 0.3 ? 1 : panel < 0.85 ? 2 : 3;
    let c = BRICK[base]!;
    if (by === 4 || bx === 9) c = BRICK[0]!;
    else if (by === 0 && bx < 8) c = BRICK[Math.min(4, base + 1)]!;
    else if (hash(Math.floor((x + (row & 1) * 5) / 10), row, 9) < 0.12) c = BRICK[Math.max(1, base - 1)]!;
    put(x, y, c);
  }
  // gunmetal rampart lanes (raised plates with a lit west/north bevel, a dark east edge and rivet rows)
  for (const [x0, x1] of [[28, 52], [214, 240]] as const) {
    for (let y = 0; y < h; y++) for (let x = x0; x <= x1; x++) {
      const Y = y - scroll;
      const seam = ((Y % 32) + 32) % 32 === 0;
      let c = ROAD[1]!;
      if (x === x0 || x === x0 + 1) c = ROAD[3]!;
      else if (x === x1) c = ROAD[0]!;
      else if (seam) c = ROAD[0]!;
      else if (((Y % 32) + 32) % 32 === 1) c = ROAD[2]!;
      else if ((x === x0 + 4 || x === x1 - 3) && ((Y % 6) + 6) % 6 === 0) c = ROAD[3]!;
      put(x, y, c);
    }
  }
  // furnace grates: dark slots with orange bars
  for (const [gx, gy] of [[96, 40], [170, 150], [118, 262], [70, 330], [190, 300]] as const) {
    const Y0 = ((gy + scroll) % (h + 20)) - 10;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 14; x++) {
      const yy = Y0 + y, xx = gx + x;
      if (yy < 0 || yy >= h) continue;
      const edge = x === 0 || y === 0 || x === 13 || y === 7;
      put(xx, yy, edge ? rgb(0x1a1210) : x % 3 === 1 ? GLOW[y < 3 ? 2 : 1]! : GLOW[0]!);
    }
  }
  return img;
}

/** The real in-game floor: a 2x playfield capture box-sampled to 1x (top-left pixel of each 2x2). */
export function capturedFloor(path: string): Img {
  const src = decodePng(readFileSync(path));
  const w = Math.floor(src.width / 2), h = Math.floor(src.height / 2);
  const img = newImg(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * 2 * src.width + x * 2) * 4;
    img.data.set([src.data[i]!, src.data[i + 1]!, src.data[i + 2]!, 255], (y * w + x) * 4);
  }
  return img;
}
