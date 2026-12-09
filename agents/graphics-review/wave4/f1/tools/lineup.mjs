#!/usr/bin/env node
// q2: line up pack sprites ("pack/id") on rows of flat new-style terrain colours with a hard offset shadow (1/3 of the
// in-game 22,26 air offset so it fits the cell; colour = ground darkened like the in-game multiply), at --scale.
// node lineup.mjs --out o.png --scale 3 --bgs '#043556,#dde2dc' pack/id ...
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const { decodePng, encodePng, resampleNearest } = await import(join(ROOT, 'tools/gfx/png.mjs'));
const a = process.argv.slice(2); const o = { scale: 3, bgs: '#043556' }; const ids = [];
for (let i = 0; i < a.length; i++) { if (a[i].startsWith('--')) o[a[i].slice(2)] = a[++i]; else ids.push(a[i]); }
const packs = new Map();
const get = (p) => { if (!packs.has(p)) { const m = JSON.parse(readFileSync(join(ROOT, 'assets/sprites', p, 'manifest.json'), 'utf8')); packs.set(p, { m, img: decodePng(readFileSync(join(ROOT, 'assets/sprites', p, m.image))) }); } return packs.get(p); };
const sp = ids.map((t) => { const [p, id] = t.split('/'); const P = get(p); return { ...P.m.sprites.find((s) => s.id === id), img: P.img }; });
const CW = Math.max(...sp.map((s) => s.w)) + 12, CH = Math.max(...sp.map((s) => s.h)) + 14;
const bgs = o.bgs.split(','); const W = CW * sp.length, H = CH * bgs.length;
const data = new Uint8Array(W * H * 4);
const rgb = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
bgs.forEach((bg, r) => { const c = rgb(bg); for (let y = r * CH; y < (r + 1) * CH; y++) for (let x = 0; x < W; x++) data.set([...c, 255], (y * W + x) * 4);
  sp.forEach((s, n) => { const ox = n * CW + 3, oy = r * CH + 3;
    const sh = c.map((v) => Math.round(v * 0.45));
    for (const pass of [0, 1]) for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) { const i = ((s.y + y) * s.img.width + s.x + x) * 4; if (!s.img.data[i + 3]) continue;
      const X = ox + x + (pass ? 0 : 7), Y = oy + y + (pass ? 0 : 9); if (X >= W || Y >= H) continue;
      data.set(pass ? [s.img.data[i], s.img.data[i + 1], s.img.data[i + 2], 255] : [...sh, 255], (Y * W + X) * 4); } }); });
writeFileSync(o.out, encodePng(resampleNearest({ width: W, height: H, data }, W * Number(o.scale), H * Number(o.scale))));
