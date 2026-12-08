#!/usr/bin/env node
// Contact sheet of baked sprites (headless, through the real bakery entry points; no browser).
//   pnpm gfx:sheet -- <id|prefix>... [--sector classic_s2] [--bg #3a6b3a | --over capture.png] [--cols 8] [--out dir]
// ids ending in `*` or not matching exactly are treated as prefixes. Core sprites are always baked; --sector adds that sector pack
// (repeatable via comma list). Writes <out>/sheet-1x.png (as baked) and sheet-4x.png (nearest), plus sheet.json (cell order).
// NOTE: sprites are baked at their native density (pixelScale 2 today, so "1x" is the 2x-density art; 1 art px = 1 logical px later).
import { createServer } from 'vite';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import { readPng, writePng, scaleNearest, resampleNearest } from './png.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2).filter((a) => a !== '--'), ids = [], o = { cols: 8, out: 'agents/graphics-review/captures/sheets', bg: '#808080' };
for (let i = 0; i < args.length; i++) { if (args[i].startsWith('--')) o[args[i].slice(2)] = args[++i]; else ids.push(args[i].replace(/\*$/, '')); }
if (!ids.length) { console.error('usage: gfx:sheet -- <sprite id|prefix>... [--sector id] [--bg #rrggbb] [--over png] [--cols n] [--out dir]'); process.exit(2); }

const vite = await createServer({ root: ROOT, appType: 'custom', server: { middlewareMode: true }, logLevel: 'error' });
try {
  const bakery = await vite.ssrLoadModule('/src/render/sprites/proceduralBakery.ts');
  const baked = new Map(bakery.bakeCoreSprites({ includeNormals: false }));
  for (const sector of o.sector ? o.sector.split(',') : []) for (const [id, s] of bakery.bakeSectorPack(sector, { includeNormals: false })) baked.set(id, s);
  const picked = [...baked.values()].filter((s) => ids.some((p) => s.id === p || s.id.startsWith(p))).sort((a, b) => a.id.localeCompare(b.id));
  if (!picked.length) throw new Error(`no baked sprite matches ${ids.join(', ')} (try --sector <sectorId> for sector packs)`);

  const PAD = 4, cols = Math.min(Number(o.cols), picked.length), rows = Math.ceil(picked.length / cols);
  const cw = Math.max(...picked.map((s) => s.width)) + PAD * 2, ch = Math.max(...picked.map((s) => s.height)) + PAD * 2;
  const W = cols * cw, H = rows * ch, data = new Uint8Array(W * H * 4);
  // background: flat colour, or the provided terrain capture resampled to the sheet size
  if (o.over) data.set(resampleNearest(readPng(resolve(o.over)), W, H).data);
  else { const c = parseInt(o.bg.replace('#', ''), 16); for (let i = 0; i < W * H; i++) data.set([(c >> 16) & 255, (c >> 8) & 255, c & 255, 255], i * 4); }
  picked.forEach((s, n) => {
    const ox = (n % cols) * cw + PAD, oy = Math.floor(n / cols) * ch + PAD;
    for (let y = 0; y < s.height; y++) for (let x = 0; x < s.width; x++) {
      const si = (y * s.width + x) * 4, di = ((oy + y) * W + ox + x) * 4, a = s.rgba[si + 3] / 255;
      for (let k = 0; k < 3; k++) data[di + k] = Math.round(s.rgba[si + k] * a + data[di + k] * (1 - a));
    }
  });
  const out = resolve(ROOT, o.out);
  mkdirSync(out, { recursive: true });
  const sheet = { width: W, height: H, data };
  writePng(resolve(out, 'sheet-1x.png'), sheet);
  writePng(resolve(out, 'sheet-4x.png'), scaleNearest(sheet, 4));
  writeFileSync(resolve(out, 'sheet.json'), `${JSON.stringify({ cols, cell: [cw, ch], sprites: picked.map((s) => ({ id: s.id, w: s.width, h: s.height, pixelScale: s.pixelScale ?? 1 })) }, null, 1)}\n`);
  console.log(`${picked.length} sprites -> ${out}/sheet-{1x,4x}.png`);
} finally { await vite.close(); }
