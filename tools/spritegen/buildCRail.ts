#!/usr/bin/env node
// Classic rail + vehicle Track L roster (v0.8 roll-out, task u2). Run: `node tools/spritegen/buildCRail.ts`
// Writes assets/sprites/c-rail/{sheet.png,manifest.json}: ids `v8l_*`, `replaces` / `wreckOf` / `dirSets` per the
// shared mapping spec (src/render/sprites/v8Packs.ts, assets/sprites/c-rail/MAPPING.md). Models: units/c/*.ts.
// Direction sets: 16 frames, d00 = facing up, clockwise. Contact sheets: tools/spritegen/sheetCRail.ts.

import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { manifestText, packSheet } from './pack.ts';
import { writeOrCheckPack } from './nb3Pack.ts';
import { render, type Frame } from './render.ts';
import { dirRotation } from './units/s2/parts.ts';
import { ROSTER } from './units/c/roster.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, { check: true });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT_DIR = resolve(ROOT, 'assets/sprites/c-rail');
const PREFIX = 'v8l_';
const GENERATOR = 'tools/spritegen c-rail v1';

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
        const { mesh, decals } = def.model(dirRotation(def.count, k));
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
  const { png, placed, width, height } = packSheet(items, { width: 512, sort: 'none' });
  const manifest = {
    version: 1,
    generator: GENERATOR,
    image: 'sheet.png',
    imageSha256: createHash('sha256').update(png).digest('hex'),
    dirSets,
    sprites: placed.map(({ it, x: sx, y: sy }) => ({
      id: it.id, x: sx, y: sy, w: it.frame.w, h: it.frame.h, anchorX: it.anchorX, anchorY: it.anchorY,
      layer: it.layer, pixelScale: 1, silhouette: it.layer !== 'L1_GroundFX', tags: it.tags, ...it.extra,
    })),
  };
  writeOrCheckPack(OUT_DIR, png, manifestText(manifest), `${items.length} sprites, ${dirSets.length} dirSets (${width}x${height})`);
}
