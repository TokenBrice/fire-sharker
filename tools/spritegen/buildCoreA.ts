#!/usr/bin/env node
// Core campaign sectors 1-3 roster gaps (v0.8 wave 4, task r1). Run: `node tools/spritegen/buildCoreA.ts`
// Writes assets/sprites/core-a/{sheet.png,manifest.json}: one sheet for both tracks.
//   Track L (units/core/*.ts, this renderer): the Sector 1 armoured freight train (`train_loco`, `train_flatcar_0/1`).
//   Track S (tools/pixelmask/core-a/*.pm, compiled with tools/pixelmask/lib.mjs): the S-1 Colossus boss drone loop
//   `v8s_boss_drone_0..3` (`_0` replaces `enemy_boss_drone`; V8_UNIT_RIGS.enemy_boss_drone.pulse steps the loop).
// Mapping and coverage: assets/sprites/core-a/MAPPING.md. Tests: tests/render/coreAPack.test.ts (hash pins).

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from '../gfx/png.mjs';
import { compileAllSprites, loadUnitsPalette } from '../pixelmask/lib.mjs';
import { render, type Frame } from './render.ts';
import { deorphan } from './units/c/common.ts';
import { FREIGHT_LOCO_SPEC, freightLoco, freightLocoDecals } from './units/core/freightLoco.ts';
import { FREIGHT_CAR_SPEC, tankCar, tarpCar } from './units/core/freightCars.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, {});

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT_DIR = resolve(ROOT, 'assets/sprites/core-a');
const GENERATOR = 'tools/spritegen core-a v1 (Track L) + tools/pixelmask core-a (Track S)';

export interface Item {
  readonly id: string;
  readonly frame: Frame;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly layer: string;
  readonly tags: readonly string[];
  readonly extra: Record<string, unknown>;
}

export function buildItems(): Item[] {
  const items: Item[] = [];
  const L = (id: string, frame: Frame, ax: number, ay: number, tags: string[], replaces: string) =>
    items.push({ id, frame: deorphan(frame), anchorX: ax, anchorY: ay, layer: 'L2_GroundUnits', tags, extra: { replaces } });
  L('v8l_freight_loco', render(freightLoco(), FREIGHT_LOCO_SPEC, freightLocoDecals()), FREIGHT_LOCO_SPEC.ax, FREIGHT_LOCO_SPEC.ay,
    ['prop', 'freight_train', 'locomotive'], 'train_loco');
  L('v8l_freight_tarp_car', render(tarpCar(), FREIGHT_CAR_SPEC), FREIGHT_CAR_SPEC.ax, FREIGHT_CAR_SPEC.ay, ['prop', 'freight_train', 'car'], 'train_flatcar_0');
  L('v8l_freight_tank_car', render(tankCar(), FREIGHT_CAR_SPEC), FREIGHT_CAR_SPEC.ax, FREIGHT_CAR_SPEC.ay, ['prop', 'freight_train', 'car'], 'train_flatcar_1');

  const palette = loadUnitsPalette(resolve(ROOT, 'assets/palettes/units.json'));
  const small = compileAllSprites(resolve(ROOT, 'tools/pixelmask/core-a'), palette)
    .filter((s: { tags: string[] }) => !s.tags.includes('mask'))
    .sort((a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id));
  for (const s of small) {
    items.push({
      id: s.id, frame: { w: s.w, h: s.h, rgba: s.data } as unknown as Frame, anchorX: s.anchorX, anchorY: s.anchorY, layer: s.layer,
      tags: s.tags, extra: { ...(s.replaces ? { replaces: s.replaces } : {}), ...(s.wreckOf ? { wreckOf: s.wreckOf } : {}) },
    });
  }
  return items;
}

if (MAIN) {
  const items = buildItems();
  const SHEET_W = 128, GAP = 1;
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
    sprites: placed.map(({ it, x: sx, y: sy }) => ({
      id: it.id, x: sx, y: sy, w: it.frame.w, h: it.frame.h, anchorX: it.anchorX, anchorY: it.anchorY,
      layer: it.layer, pixelScale: 1, silhouette: true, tags: it.tags, ...it.extra,
    })),
  };
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(resolve(OUT_DIR, 'sheet.png'), png);
  writeFileSync(resolve(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(`${items.length} sprites -> ${OUT_DIR}/sheet.png (${SHEET_W}x${SHEET_H})`);
}
