#!/usr/bin/env node
// q2: list colours (with ramp names and pixel counts) of pack sprites. node colours.mjs <pack> id...
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const { decodePng } = await import(join(ROOT, 'tools/gfx/png.mjs'));
const [pack, ...ids] = process.argv.slice(2);
const man = JSON.parse(readFileSync(join(ROOT, 'assets/sprites', pack, 'manifest.json'), 'utf8'));
const sheet = decodePng(readFileSync(join(ROOT, 'assets/sprites', pack, man.image)));
const U = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/units.json'), 'utf8'));
const name = new Map(); for (const [k, v] of Object.entries(U)) if (Array.isArray(v)) v.forEach((h, i) => { if (!name.has(h.toLowerCase())) name.set(h.toLowerCase(), `${k}[${i}]`); });
name.set(U.shared.outline.toLowerCase(), 'outline');
for (const id of ids) { const s = man.sprites.find((e) => e.id === id); const m = new Map();
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) { const i = ((s.y + y) * sheet.width + s.x + x) * 4; if (!sheet.data[i + 3]) continue;
    const h = '#' + [0, 1, 2].map((k) => sheet.data[i + k].toString(16).padStart(2, '0')).join(''); m.set(h, (m.get(h) ?? 0) + 1); }
  console.log(id, m.size, [...m].sort((a, b) => b[1] - a[1]).map(([h, n]) => `${name.get(h) ?? h}:${n}`).join(' ')); }
