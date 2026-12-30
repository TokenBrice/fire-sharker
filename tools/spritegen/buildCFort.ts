#!/usr/bin/env node
// Classic fortification Track L pack (v0.8 roll-out, task u1). Run: `node tools/spritegen/buildCFort.ts`
// Writes assets/sprites/c-fort/{sheet.png,manifest.json}: ids `v8l_*`, `replaces` / `wreckOf` / `dirSets` per the
// shared mapping spec (src/render/sprites/v8Packs.ts, assets/sprites/c-fort/MAPPING.md). Models: tools/spritegen/units/c/
// (one file per unit, roster in fortRoster.ts). 16-frame direction sets: d00 = facing up, clockwise.
// Contact sheets: tools/spritegen/sheetCFort.ts.

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from '../gfx/png.mjs';
import { render, type Frame } from './render.ts';
import { dirRotation } from './units/s2/parts.ts';
import { FORT_ROSTER } from './units/c/fortRoster.ts';
import { deorphan } from './units/c/common.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, {});

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT_DIR = resolve(ROOT, 'assets/sprites/c-fort');
const PREFIX = 'v8l_';
const GENERATOR = 'tools/spritegen c-fort v1';

interface Out {
  readonly id: string;
  readonly frame: Frame;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly layer: string;
  readonly tags: readonly string[];
  readonly extra: Record<string, unknown>;
}

/**
 * q1: opaque pixels of `top` replace those of `base` (same frame size and anchor). While the union exceeds the
 * 16-colour cap, the rarest overlay-only colour folds into the nearest base colour; then the orphan pass runs.
 */
function overlayFrame(base: Frame, top: Frame, maxColours = 16): Frame {
  const rgba = base.rgba.slice(), mat = base.mat.slice(), tone = base.tone.slice();
  const key = (d: Uint8Array, i: number) => (d[i * 4]! << 16) | (d[i * 4 + 1]! << 8) | d[i * 4 + 2]!;
  const baseCols = new Set<number>(), topCount = new Map<number, number>();
  for (let i = 0; i < base.w * base.h; i++) if (base.rgba[i * 4 + 3]) baseCols.add(key(base.rgba, i));
  for (let i = 0; i < top.w * top.h; i++) if (top.rgba[i * 4 + 3]) topCount.set(key(top.rgba, i), (topCount.get(key(top.rgba, i)) ?? 0) + 1);
  const extra = [...topCount].filter(([k]) => !baseCols.has(k)).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const remap = new Map<number, number>();
  const rgb = (k: number) => [(k >> 16) & 255, (k >> 8) & 255, k & 255];
  while (baseCols.size + extra.length - remap.size > maxColours) {
    const [k] = extra[remap.size]!;
    const [r, g, b] = rgb(k);
    let best = -1, bd = Infinity;
    for (const c of baseCols) { const [r2, g2, b2] = rgb(c); const d = (r - r2) ** 2 + (g - g2) ** 2 + (b - b2) ** 2; if (d < bd || (d === bd && c < best)) { bd = d; best = c; } }
    remap.set(k, best);
  }
  for (let i = 0; i < base.w * base.h; i++) {
    if (!top.rgba[i * 4 + 3]) continue;
    const k = key(top.rgba, i);
    rgba.set([...rgb(remap.get(k) ?? k), 255], i * 4);
    mat[i] = top.mat[i]!; tone[i] = top.tone[i]!;
  }
  return deorphan({ w: base.w, h: base.h, rgba, mat, tone });
}

export function buildItems(): { items: Out[]; dirSets: { base: string; count: number; replaces: string }[] } {
  const items: Out[] = [];
  const dirSets: { base: string; count: number; replaces: string }[] = [];
  for (const def of FORT_ROSTER) {
    if ('base' in def) {
      for (let k = 0; k < def.count; k++) {
        const rad = dirRotation(def.count, k);
        const { mesh, decals } = def.model(rad);
        items.push({
          id: `${PREFIX}${def.base}_d${String(k).padStart(2, '0')}`, frame: render(mesh, { maxColours: 16, ...def.spec }, decals ?? []),
          anchorX: def.spec.ax, anchorY: def.spec.ay, layer: 'L2_GroundUnits', tags: [...def.tags, 'direction'], extra: { dir: k, dirs: def.count },
        });
      }
      dirSets.push({ base: PREFIX + def.base, count: def.count, replaces: def.replaces });
    } else {
      const { mesh, decals } = def.model();
      let frame = render(mesh, { maxColours: 16, ...def.spec }, decals ?? []);
      // q1: a top part rendered on its own pass (no baked shadow onto the body), pasted over the body frame
      if ('overlay' in def && def.overlay) frame = overlayFrame(frame, render(def.overlay(), { maxColours: 16, ...def.spec }));
      items.push({
        id: PREFIX + def.id, frame, anchorX: def.spec.ax, anchorY: def.spec.ay,
        layer: def.layer, tags: def.tags,
        extra: { ...(def.replaces ? { replaces: def.replaces } : {}), ...(def.wreckOf ? { wreckOf: def.wreckOf } : {}) },
      });
    }
  }
  return { items, dirSets };
}

if (MAIN) {
  const { items, dirSets } = buildItems();
  // Shelf-pack into one sheet (fixed order → deterministic bytes), 1 px gutter.
  const SHEET_W = 512, GAP = 1;
  let x = 0, y = 0, rowH = 0;
  const placed = items.map((it) => {
    if (x + it.frame.w > SHEET_W) { x = 0; y += rowH + GAP; rowH = 0; }
    const p = { it, x, y };
    x += it.frame.w + GAP;
    rowH = Math.max(rowH, it.frame.h);
    return p;
  });
  const SHEET_H = y + rowH;
  const data = new Uint8Array(SHEET_W * SHEET_H * 4);
  for (const { it, x: ox, y: oy } of placed) {
    for (let r = 0; r < it.frame.h; r++) data.set(it.frame.rgba.subarray(r * it.frame.w * 4, (r + 1) * it.frame.w * 4), ((oy + r) * SHEET_W + ox) * 4);
  }
  const png = encodePng({ width: SHEET_W, height: SHEET_H, data });
  const manifest = {
    version: 1,
    generator: GENERATOR,
    image: 'sheet.png',
    imageSha256: createHash('sha256').update(png).digest('hex'),
    dirSets,
    sprites: placed.map(({ it, x: sx, y: sy }) => ({
      id: it.id, x: sx, y: sy, w: it.frame.w, h: it.frame.h, anchorX: it.anchorX, anchorY: it.anchorY,
      layer: it.layer, pixelScale: 1, silhouette: it.layer === 'L2_GroundUnits', tags: it.tags, ...it.extra,
    })),
  };
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(resolve(OUT_DIR, 'sheet.png'), png);
  writeFileSync(resolve(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(`${items.length} sprites, ${dirSets.length} dirSets -> ${OUT_DIR}/sheet.png (${SHEET_W}x${SHEET_H})`);
}
