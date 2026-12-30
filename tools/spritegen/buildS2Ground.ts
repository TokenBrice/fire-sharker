#!/usr/bin/env node
// Classic Stage 2 Track L ground + sea roster (v0.8 wave S2-B). Run: `node tools/spritegen/buildS2Ground.ts`
// Writes assets/sprites/s2-ground/{sheet.png,manifest.json}: ids `v8l_*`, `replaces` / `wreckOf` / `dirSets` per the
// shared mapping spec (src/render/sprites/v8Packs.ts, assets/sprites/s2-ground/MAPPING.md).
// Direction sets: 16 frames d00 = facing up, clockwise; 9 frames d00 = west, d04 = south, d08 = east.
// Contact sheets: tools/spritegen/sheetS2Ground.ts.

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from '../gfx/png.mjs';
import { render, type Decal, type Frame, type RenderSpec } from './render.ts';
import type { Mesh } from './mesh.ts';
import { dirRotation } from './units/s2/parts.ts';
import { ROSTER } from './units/s2/roster.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, {});

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT_DIR = resolve(ROOT, 'assets/sprites/s2-ground');
const PREFIX = 'v8l_';
const GENERATOR = 'tools/spritegen s2-ground v1';

/** One sprite of the roster: a mesh (+ decals) rendered with a spec. */
export interface StaticDef {
  readonly id: string;
  readonly spec: RenderSpec;
  readonly model: () => { mesh: Mesh; decals?: Decal[] };
  readonly layer: 'L1_GroundFX' | 'L2_GroundUnits';
  readonly tags: readonly string[];
  readonly replaces?: string;
  readonly wreckOf?: string;
}

/** A direction set: `model(rad)` is the unit turned clockwise by `rad` from facing down. */
export interface DirDef {
  readonly base: string;
  readonly count: 9 | 16;
  readonly spec: RenderSpec;
  readonly model: (rad: number) => { mesh: Mesh; decals?: Decal[] };
  readonly tags: readonly string[];
  readonly replaces: string;
}

export type RosterItem = StaticDef | DirDef;

interface Out {
  readonly id: string;
  readonly frame: Frame;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly layer: string;
  readonly tags: readonly string[];
  readonly extra: Record<string, unknown>;
}

export function buildItems(): { items: Out[]; dirSets: { base: string; count: number; replaces: string }[] } {
  const items: Out[] = [];
  const dirSets: { base: string; count: number; replaces: string }[] = [];
  for (const def of ROSTER) {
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
      items.push({
        id: PREFIX + def.id, frame: render(mesh, { maxColours: 16, ...def.spec }, decals ?? []), anchorX: def.spec.ax, anchorY: def.spec.ay,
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
