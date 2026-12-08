#!/usr/bin/env node
// q2: dump pack sprites (by id prefix) onto a background colour, in a row. node extract.mjs <pack> --out o.png [--bg #0a2a40] [--scale 6] [--cols 8] prefix...
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const { decodePng, encodePng, resampleNearest } = await import(join(ROOT, 'tools/gfx/png.mjs'));
const a = process.argv.slice(2); const o = { bg: '#0a2a40', scale: 6, cols: 8 }; const pre = [];
const pack = a.shift();
for (let i = 0; i < a.length; i++) { if (a[i].startsWith('--')) o[a[i].slice(2)] = a[++i]; else pre.push(a[i]); }
const SPR = process.env.PACK_ROOT ?? join(ROOT, 'assets/sprites'); // f1: PACK_ROOT=<dir> reads an old copy of the pack
const man = JSON.parse(readFileSync(join(SPR, pack, 'manifest.json'), 'utf8'));
const sheet = decodePng(readFileSync(join(SPR, pack, man.image)));
const byId = new Map(man.sprites.map((s) => [s.id, s]));
// "a+b" composites sprite b over sprite a (same anchor); otherwise ids are prefixes
const list = pre.some((p) => p.includes('+'))
  ? pre.map((p) => p.split('+').map((t) => { const [id, off] = t.split('@'); const e = byId.get(id); if (!e) return null; const [ox, oy] = (off ?? '0,0').split(',').map(Number); return { ...e, ox, oy }; }).filter(Boolean)).map((l) => Object.assign({ ...l[0], layers: l }))
  : man.sprites.filter((s) => pre.some((p) => s.id.startsWith(p) || s.id === p));
const cw = Math.max(...list.map((s) => s.w)) + 2, ch = Math.max(...list.map((s) => s.h)) + 2, cols = Math.min(Number(o.cols), list.length);
const rows = Math.ceil(list.length / cols), W = cw * cols, H = ch * rows;
const bg = [1, 3, 5].map((k) => parseInt(o.bg.slice(k, k + 2), 16));
const data = new Uint8Array(W * H * 4); for (let i = 0; i < W * H; i++) data.set([...bg, 255], i * 4);
list.forEach((s, n) => { const ox = (n % cols) * cw + 1, oy = Math.floor(n / cols) * ch + 1;
  for (const L of s.layers ?? [s]) { const dx = s.anchorX - L.anchorX + (L.ox ?? 0), dy = s.anchorY - L.anchorY + (L.oy ?? 0);
  for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) { const i = ((L.y + y) * sheet.width + L.x + x) * 4; if (sheet.data[i + 3] > 0) data.set([sheet.data[i], sheet.data[i + 1], sheet.data[i + 2], 255], ((oy + y + dy) * W + ox + x + dx) * 4); } } });
const img = { width: W, height: H, data };
writeFileSync(o.out, encodePng(resampleNearest(img, W * Number(o.scale), H * Number(o.scale))));
console.log(list.map((s) => s.id).join(' '));
