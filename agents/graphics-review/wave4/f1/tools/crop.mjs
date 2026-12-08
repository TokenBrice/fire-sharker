#!/usr/bin/env node
// q2: crop a box from a 270x360 full frame. node crop.mjs in.png out.png cx cy box [scale]
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const { decodePng, encodePng, resampleNearest } = await import(join(ROOT, 'tools/gfx/png.mjs'));
const [inp, out, cx, cy, b, sc = '1'] = process.argv.slice(2);
const im = decodePng(readFileSync(inp)); const B = Number(b);
const x0 = Math.max(0, Math.min(im.width - B, Math.round(cx - B / 2))), y0 = Math.max(0, Math.min(im.height - B, Math.round(cy - B / 2)));
const c = resampleNearest(im, B, B, { x: x0, y: y0, w: B, h: B });
writeFileSync(out, encodePng(Number(sc) === 1 ? c : resampleNearest(c, B * sc, B * sc)));
