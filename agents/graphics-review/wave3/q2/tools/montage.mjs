#!/usr/bin/env node
// q2: montage PNGs left-to-right, wrapping at --cols, with a gap. node montage.mjs --out o.png --cols 4 [--scale 1] a.png b.png ...
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const { decodePng, encodePng, resampleNearest } = await import(join(ROOT, 'tools/gfx/png.mjs'));
const args = process.argv.slice(2); const o = { cols: 4, scale: 1, gap: 4 }; const files = [];
for (let i = 0; i < args.length; i++) { if (args[i].startsWith('--')) o[args[i].slice(2)] = args[++i]; else files.push(args[i]); }
const s = Number(o.scale), cols = Number(o.cols), gap = Number(o.gap);
const imgs = files.map((f) => { const im = decodePng(readFileSync(f)); return s === 1 ? im : resampleNearest(im, im.width * s, im.height * s); });
const rows = []; for (let i = 0; i < imgs.length; i += cols) rows.push(imgs.slice(i, i + cols));
const W = Math.max(...rows.map((r) => r.reduce((a, im) => a + im.width + gap, gap)));
const rh = rows.map((r) => Math.max(...r.map((im) => im.height)));
const H = rh.reduce((a, h) => a + h + gap, gap);
const data = new Uint8Array(W * H * 4); for (let i = 0; i < W * H; i++) data.set([16, 16, 24, 255], i * 4);
let y = gap; rows.forEach((r, ri) => { let x = gap; for (const im of r) { for (let yy = 0; yy < im.height; yy++) data.set(im.data.subarray(yy * im.width * 4, (yy + 1) * im.width * 4), ((y + yy) * W + x) * 4); x += im.width + gap; } y += rh[ri] + gap; });
writeFileSync(o.out, encodePng({ width: W, height: H, data }));
