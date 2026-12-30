#!/usr/bin/env node
// tools/spritegen — deterministic Track L sprite build (plan §5.2). Run: `node tools/spritegen/build.ts`
// Writes assets/sprites/pilot-l/{sheet.png,manifest.json}. `--preview <dir>` also writes 1× / 8× strips for review.
// Pure Node (type stripping), no dependencies beyond the repo's own PNG codec in tools/gfx/png.mjs.

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../gfx/cli.mjs';
import { encodePng, scaleNearest } from '../gfx/png.mjs';
import { render, type Frame } from './render.ts';
import { PLAYER_SPEC, playerFrame } from './units/player.ts';
import {
  TANK_HULL_DIR_SPEC, TANK_HULL_SPEC, TANK_TURRET_RING, TANK_TURRET_SPEC,
  tankHullFrame, tankHullMesh, tankTurretFrame, tankWreck,
} from './units/tank.ts';
import {
  GUNBOAT_HULL_SPEC, GUNBOAT_TURRET_RING, GUNBOAT_TURRET_SPEC,
  gunboatHullMesh, gunboatTurretFrame, gunboatWreck,
} from './units/gunboat.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT_DIR = resolve(ROOT, 'assets/sprites/pilot-l');
const PREFIX = 'v8l_';
const GENERATOR = 'tools/spritegen v1';

interface Item {
  readonly id: string;
  readonly frame: Frame;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly layer: string;
  readonly silhouette: boolean;
  readonly tags: string[];
  readonly extra?: Record<string, unknown>;
}

const pad = (n: number) => String(n).padStart(2, '0');
const items: Item[] = [];

const BANKS: [string, number][] = [['bm2', -2], ['bm1', -1], ['b0', 0], ['bp1', 1], ['bp2', 2]];
for (const [suffix, bank] of BANKS) {
  const { mesh, decals } = playerFrame(bank);
  items.push({
    id: `player_${suffix}`, frame: render(mesh, PLAYER_SPEC, decals), anchorX: PLAYER_SPEC.ax, anchorY: PLAYER_SPEC.ay,
    layer: 'L3_AirUnits', silhouette: true, tags: ['player', 'bank'], extra: { bank },
  });
}

items.push({
  id: 'tank_light_hull', frame: render(tankHullMesh(), TANK_HULL_SPEC), anchorX: TANK_HULL_SPEC.ax, anchorY: TANK_HULL_SPEC.ay,
  layer: 'L2_GroundUnits', silhouette: true, tags: ['tank', 'hull'], extra: { turretRing: TANK_TURRET_RING },
});
for (let d = 0; d < 16; d++) {
  items.push({
    id: `tank_light_turret_d${pad(d)}`, frame: render(tankTurretFrame(d), TANK_TURRET_SPEC),
    anchorX: TANK_TURRET_SPEC.ax, anchorY: TANK_TURRET_SPEC.ay, layer: 'L2_GroundUnits', silhouette: true,
    tags: ['tank', 'turret', 'direction'], extra: { dir: d, dirs: 16 },
  });
}
for (let d = 0; d < 16; d++) {
  items.push({
    id: `tank_light_hull_d${pad(d)}`, frame: render(tankHullFrame(d), TANK_HULL_DIR_SPEC),
    anchorX: TANK_HULL_DIR_SPEC.ax, anchorY: TANK_HULL_DIR_SPEC.ay, layer: 'L2_GroundUnits', silhouette: true,
    tags: ['tank', 'hull', 'direction'], extra: { dir: d, dirs: 16, turretRing: TANK_TURRET_RING },
  });
}
{
  const { mesh, decals } = tankWreck();
  items.push({
    id: 'tank_light_wreck', frame: render(mesh, TANK_HULL_SPEC, decals), anchorX: TANK_HULL_SPEC.ax, anchorY: TANK_HULL_SPEC.ay,
    layer: 'L1_GroundFX', silhouette: false, tags: ['tank', 'wreck'],
  });
}

items.push({
  id: 'gunboat_hull', frame: render(gunboatHullMesh(), GUNBOAT_HULL_SPEC), anchorX: GUNBOAT_HULL_SPEC.ax, anchorY: GUNBOAT_HULL_SPEC.ay,
  layer: 'L2_GroundUnits', silhouette: true, tags: ['gunboat', 'hull'], extra: { turretRing: GUNBOAT_TURRET_RING },
});
for (let k = 0; k < 9; k++) {
  items.push({
    id: `gunboat_turret_d${pad(k)}`, frame: render(gunboatTurretFrame(k), GUNBOAT_TURRET_SPEC),
    anchorX: GUNBOAT_TURRET_SPEC.ax, anchorY: GUNBOAT_TURRET_SPEC.ay, layer: 'L2_GroundUnits', silhouette: true,
    tags: ['gunboat', 'turret', 'direction'], extra: { dir: k, dirs: 9, arcDeg: 180 },
  });
}
{
  const { mesh, decals } = gunboatWreck();
  items.push({
    id: 'gunboat_wreck', frame: render(mesh, GUNBOAT_HULL_SPEC, decals), anchorX: GUNBOAT_HULL_SPEC.ax, anchorY: GUNBOAT_HULL_SPEC.ay,
    layer: 'L1_GroundFX', silhouette: false, tags: ['gunboat', 'wreck'],
  });
}

// Shelf-pack into one sheet (fixed order → deterministic bytes), 1 px gutter.
const SHEET_W = 256, GAP = 1;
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
    id: PREFIX + it.id, x: sx, y: sy, w: it.frame.w, h: it.frame.h, anchorX: it.anchorX, anchorY: it.anchorY,
    layer: it.layer, pixelScale: 1, silhouette: it.silhouette, tags: it.tags, ...(it.extra ?? {}),
  })),
};

if (isMain(import.meta.url, { values: ['--preview'] })) {
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(resolve(OUT_DIR, 'sheet.png'), png);
  writeFileSync(resolve(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(`${items.length} sprites -> ${OUT_DIR}/sheet.png (${SHEET_W}x${SHEET_H})`);

  const previewIdx = process.argv.indexOf('--preview');
  if (previewIdx > 0) {
    const dir = resolve(process.argv[previewIdx + 1] ?? '.');
    const sheet = { width: SHEET_W, height: SHEET_H, data };
    const bg = new Uint8Array(data.length);
    for (let i = 0; i < SHEET_W * SHEET_H; i++) {
      const a = data[i * 4 + 3]!;
      bg.set(a ? data.subarray(i * 4, i * 4 + 4) : [111, 143, 74, 255], i * 4);
    }
    mkdirSync(dir, { recursive: true });
    writeFileSync(resolve(dir, 'preview-1x.png'), encodePng({ ...sheet, data: bg }));
    writeFileSync(resolve(dir, 'preview-6x.png'), encodePng(scaleNearest({ ...sheet, data: bg }, 6)));
  }
}
