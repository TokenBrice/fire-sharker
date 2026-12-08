#!/usr/bin/env node
// f1: print hex colours down columns of a pack sprite: col.mjs <pack> <id> <y0> <y1> <dx...> (dx relative to anchorX)
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const { decodePng } = await import(join(ROOT, 'tools/gfx/png.mjs'));
const [pack, id, y0, y1, ...dxs] = process.argv.slice(2);
const m = JSON.parse(readFileSync(join(ROOT, 'assets/sprites', pack, 'manifest.json'), 'utf8'));
const img = decodePng(readFileSync(join(ROOT, 'assets/sprites', pack, m.image)));
const e = m.sprites.find((s) => s.id === id);
for (const dx of dxs.map(Number)) { const o = [];
  for (let y = Number(y0); y < Number(y1); y++) { const i = ((e.y + y) * img.width + e.x + e.anchorX + dx) * 4;
    o.push(img.data[i + 3] ? [0, 1, 2].map((k) => img.data[i + k].toString(16).padStart(2, '0')).join('') : '------'); }
  console.log(String(dx).padStart(4), o.join(' ')); }
