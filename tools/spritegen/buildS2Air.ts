#!/usr/bin/env node
// tools/spritegen/buildS2Air.ts — Deterministic Track L build for Classic Stage 2 large air units.
// Writes assets/sprites/s2-air/{sheet.png,manifest.json}.
// Run: `node tools/spritegen/buildS2Air.ts`

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../gfx/cli.mjs';
import { encodePng } from '../gfx/png.mjs';
import { render, type Frame } from './render.ts';
import { RED_BLIMP_SPEC, redBlimpFrame } from './units/redBlimp.ts';
import { ZEPPELIN_SPEC, zeppelinFrame } from './units/zeppelin.ts';
import {
  SUPER_BOMBER_PROP_SPEC,
  SUPER_BOMBER_SPEC,
  superBomberFrame,
  superBomberPropFrame,
} from './units/superBomber.ts';
import { HEAVY_GUNSHIP_SPEC, heavyGunshipFrame } from './units/heavyGunship.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT_DIR = resolve(ROOT, 'assets/sprites/s2-air');
const PREFIX = 'v8l_';
const GENERATOR = 'tools/spritegen v1 (s2-air)';

export interface BuildItem {
  readonly id: string;
  readonly frame: Frame;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly layer: string;
  readonly silhouette: boolean;
  readonly tags: string[];
  readonly replaces?: string;
  readonly wreckOf?: string;
  readonly extra?: Record<string, unknown>;
}

const items: BuildItem[] = [];
const dirSets: { base: string; count: 9 | 16; replaces: string }[] = [];

// ── PART 1: LARGE AIR ROSTER ─────────────────────────────────────────────────

// 1. enemy_red_blimp -> blimp_red_carrier
{
  const { mesh, decals } = redBlimpFrame();
  items.push({
    id: 'blimp_red_carrier',
    frame: render(mesh, RED_BLIMP_SPEC, decals),
    anchorX: RED_BLIMP_SPEC.ax,
    anchorY: RED_BLIMP_SPEC.ay,
    layer: 'L3_AirUnits',
    silhouette: true,
    tags: ['air', 'blimp', 'supply'],
    replaces: 'blimp_red_carrier',
  });
}

// 2. enemy_retrofit_zeppelin -> zeppelin_retrofit
{
  const { mesh, decals } = zeppelinFrame();
  items.push({
    id: 'zeppelin_retrofit',
    frame: render(mesh, ZEPPELIN_SPEC, decals),
    anchorX: ZEPPELIN_SPEC.ax,
    anchorY: ZEPPELIN_SPEC.ay,
    layer: 'L3_AirUnits',
    silhouette: true,
    tags: ['air', 'zeppelin', 'heavy'],
    replaces: 'zeppelin_retrofit',
  });
}

// 3. enemy_super_bomber -> 3 bank frames + 4-frame spinning prop disc set
for (const [suffix, bank] of [['bm1', -1], ['b0', 0], ['bp1', 1]] as const) {
  const { mesh, decals } = superBomberFrame(bank);
  items.push({
    id: `super_bomber_${suffix}`,
    frame: render(mesh, SUPER_BOMBER_SPEC, decals),
    anchorX: SUPER_BOMBER_SPEC.ax,
    anchorY: SUPER_BOMBER_SPEC.ay,
    layer: 'L3_AirUnits',
    silhouette: true,
    tags: ['air', 'bomber', 'heavy', 'bank'],
    ...(bank === 0 ? { replaces: 'enemy_super_bomber' } : {}),
    extra: { bank },
  });
}
for (let f = 0; f < 4; f++) {
  items.push({
    id: `super_bomber_prop_${f}`,
    frame: render(superBomberPropFrame(f), SUPER_BOMBER_PROP_SPEC),
    anchorX: SUPER_BOMBER_PROP_SPEC.ax,
    anchorY: SUPER_BOMBER_PROP_SPEC.ay,
    layer: 'L3_AirUnits',
    silhouette: false,
    tags: ['air', 'bomber', 'prop'],
    extra: { frame: f, frames: 4 },
  });
}

// 4. enemy_heavy_gunship -> 3 bank frames
for (const [suffix, bank] of [['bm1', -1], ['b0', 0], ['bp1', 1]] as const) {
  const { mesh, decals } = heavyGunshipFrame(bank);
  items.push({
    id: `heavy_gunship_${suffix}`,
    frame: render(mesh, HEAVY_GUNSHIP_SPEC, decals),
    anchorX: HEAVY_GUNSHIP_SPEC.ax,
    anchorY: HEAVY_GUNSHIP_SPEC.ay,
    layer: 'L3_AirUnits',
    silhouette: true,
    tags: ['air', 'gunship', 'medium', 'bank'],
    ...(bank === 0 ? { replaces: 'enemy_heavy_gunship' } : {}),
    extra: { bank },
  });
}

// The Stage 2 boss moved to its own pack (assets/sprites/s2-boss, tools/spritegen/buildS2Boss.ts, v0.8 r1b).

// Shelf-pack into one deterministic PNG sheet (512 wide, 1 px gutter)
const SHEET_W = 512;
const GAP = 1;
let x = 0, y = 0, rowH = 0;
const placed = items.map((it) => {
  if (x + it.frame.w > SHEET_W) {
    x = 0;
    y += rowH + GAP;
    rowH = 0;
  }
  const p = { it, x, y };
  x += it.frame.w + GAP;
  rowH = Math.max(rowH, it.frame.h);
  return p;
});
const SHEET_H = y + rowH;
const data = new Uint8Array(SHEET_W * SHEET_H * 4);
for (const { it, x: ox, y: oy } of placed) {
  for (let r = 0; r < it.frame.h; r++) {
    data.set(
      it.frame.rgba.subarray(r * it.frame.w * 4, (r + 1) * it.frame.w * 4),
      ((oy + r) * SHEET_W + ox) * 4,
    );
  }
}

const png = encodePng({ width: SHEET_W, height: SHEET_H, data });
const manifest = {
  version: 1,
  generator: GENERATOR,
  image: 'sheet.png',
  imageSha256: createHash('sha256').update(png).digest('hex'),
  dirSets,
  sprites: placed.map(({ it, x: sx, y: sy }) => ({
    id: PREFIX + it.id,
    x: sx,
    y: sy,
    w: it.frame.w,
    h: it.frame.h,
    anchorX: it.anchorX,
    anchorY: it.anchorY,
    layer: it.layer,
    pixelScale: 1,
    silhouette: it.silhouette,
    tags: it.tags,
    ...(it.replaces ? { replaces: it.replaces } : {}),
    ...(it.wreckOf ? { wreckOf: it.wreckOf } : {}),
    ...(it.extra ?? {}),
  })),
};

if (isMain(import.meta.url, {})) {
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(resolve(OUT_DIR, 'sheet.png'), png);
  writeFileSync(resolve(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(`${items.length} sprites (${dirSets.length} dirSets) -> ${OUT_DIR}/sheet.png (${SHEET_W}x${SHEET_H})`);
}
