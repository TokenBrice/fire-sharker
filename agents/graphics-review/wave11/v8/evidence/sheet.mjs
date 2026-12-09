// sheet.mjs <dir> <stage> <out.png>: 1/3-scale strip of every a11y/tier case for one stage
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng, resampleNearest } from '../../../../../tools/gfx/png.mjs';
const [dir, stage, out] = process.argv.slice(2);
const order = ['off', 'deuteranopia', 'protanopia', 'tritanopia', 'high_contrast', 'reduced', 'q-balanced', 'q-retro'];
const imgs = order.map((c) => resampleNearest(readPng(join(dir, `${stage}-${c}-canvas.png`)), 270, 360));
const W = 274 * imgs.length, H = 360, o = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4).fill(255) };
imgs.forEach((im, k) => { for (let y = 0; y < H; y++) for (let x = 0; x < 270; x++) { const s = (y * 270 + x) * 4, d = (y * W + x + k * 274) * 4; for (let c = 0; c < 4; c++) o.data[d + c] = im.data[s + c]; } });
writePng(out, o);
