#!/usr/bin/env node
// tools/spritegen/buildC1Boss.ts — Classic Stage 1 mini-boss pack (`enemy_classic_heavy_tank`, v0.8 roll-out task b1):
// Track L heavy desert siege tank plus its code-painted FX. Writes assets/sprites/c1-boss/{sheet.png,manifest.json}.
//   node tools/spritegen/buildC1Boss.ts
// Deterministic: no randomness beyond a fixed integer hash.

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, type Frame } from './render.ts';
import { packSheet, type BuildItem } from './buildS2Boss.ts';
import {
  GUN_SPEC, HULL_SPEC, PIVOT_LIFT, TURRET_SPEC, WRECK_SPEC, TURRET_Z1,
  dirRad, gunBody, hullDecals, hullMesh, turretBody, turretFrame, wreckMesh,
} from './units/bossC1/tank.ts';
import { O } from './units/bossC1/parts.ts';
import { capFrame, cleanOrphans, damageTurret, fxFrames, overlayOf, paintDamage, paintWreck } from './units/bossC1/fx.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, {});

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_DIR = resolve(ROOT, 'assets/sprites/c1-boss');
const GENERATOR = 'tools/spritegen v1 (c1-boss, b1 desert siege tank)';
const L2 = 'L2_GroundUnits';
const pad = (n: number) => String(n).padStart(2, '0');

/** Crop a frame to its opaque bounding box; the anchor moves with it (it may then lie outside the frame). */
function trim(f: Frame, ax: number, ay: number): [Frame, number, number] {
  let x0 = f.w, y0 = f.h, x1 = -1, y1 = -1;
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) if (f.rgba[(y * f.w + x) * 4 + 3]) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  if (x1 < 0) return [f, ax, ay];
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) rgba.set(f.rgba.subarray(((y0 + y) * f.w + x0) * 4, ((y0 + y) * f.w + x1 + 1) * 4), y * w * 4);
  return [{ w, h, rgba, mat: new Int16Array(w * h), tone: new Int8Array(w * h) }, ax - x0, ay - y0];
}

export function buildItems(): { items: BuildItem[]; dirSets: { base: string; count: 16; replaces: string }[] } {
  const items: BuildItem[] = [];
  const push = (id: string, frame: Frame, ax: number, ay: number, tags: string[], o: Partial<BuildItem> = {}) =>
    items.push({ id, frame, anchorX: ax, anchorY: ay, layer: L2, silhouette: true, tags: ['boss', 'boss_c1', ...tags], ...o });

  // Hull (tracks at tread phase 0, no turret) + rolling tread overlays (phases 1..3, changed pixels only)
  const hull = render(hullMesh(0), HULL_SPEC, hullDecals());
  push('v8b_c1_hull', hull, HULL_SPEC.ax, HULL_SPEC.ay, ['hull'], { replaces: 'enemy_classic_heavy_tank' });
  for (let k = 1; k < 4; k++) {
    const f = overlayOf(hull, render(hullMesh(k), HULL_SPEC, hullDecals()));
    push(`v8b_c1_tread_${k}`, f, HULL_SPEC.ax, HULL_SPEC.ay, ['treads'], { silhouette: false });
  }
  // Cumulative hull damage overlays
  for (const tier of [1, 2, 3] as const) {
    push(`v8b_c1_dmg_${tier}`, paintDamage(hull, tier, HULL_SPEC.ax, HULL_SPEC.ay), HULL_SPEC.ax, HULL_SPEC.ay, ['scar'], { silhouette: false });
  }
  // Turret (intact and battle-damaged) and the main gun: 16-direction sets (d00 up, clockwise, d08 south)
  const roofLift = PIVOT_LIFT - TURRET_Z1 * O;
  for (let d = 0; d < 16; d++) {
    const t = render(turretFrame(turretBody(), dirRad(d)), TURRET_SPEC);
    const extra = { extra: { dir: d, dirs: 16 } };
    const [tf, tax, tay] = trim(t, TURRET_SPEC.ax, TURRET_SPEC.ay);
    push(`v8b_c1_turret_d${pad(d)}`, tf, tax, tay, ['turret', 'direction'], extra);
    const tx = damageTurret(t, dirRad(d), TURRET_SPEC.ax, TURRET_SPEC.ay, roofLift);
    capFrame(tx, 16);
    cleanOrphans(tx);
    const [xf, xax, xay] = trim(tx, TURRET_SPEC.ax, TURRET_SPEC.ay);
    push(`v8b_c1_turretx_d${pad(d)}`, xf, xax, xay, ['turret', 'direction', 'damaged'], extra);
    const [gf, gax, gay] = trim(render(turretFrame(gunBody(), dirRad(d)), GUN_SPEC), GUN_SPEC.ax, GUN_SPEC.ay);
    push(`v8b_c1_gun_d${pad(d)}`, gf, gax, gay, ['gun', 'direction'], extra);
  }
  // Wreck: the broken machine (turret blown off, gun snapped, track thrown, glowing breach)
  const wreck = render(wreckMesh(), WRECK_SPEC);
  paintWreck(wreck, WRECK_SPEC.ax, WRECK_SPEC.ay);
  cleanOrphans(wreck);
  const [wf, wax, way] = trim(wreck, WRECK_SPEC.ax, WRECK_SPEC.ay);
  push('v8b_c1_wreck', wf, wax, way, ['hulk'], { replaces: 'enemy_classic_heavy_tank_husk', layer: 'L1_GroundFX', silhouette: false });
  // Code-painted FX
  for (const [id, f, ax, ay] of fxFrames()) push(id, f, ax, ay, ['fx'], { silhouette: false });

  return {
    items,
    dirSets: [
      { base: 'v8b_c1_turret', count: 16, replaces: 'v8b_c1_turret' },
      { base: 'v8b_c1_turretx', count: 16, replaces: 'v8b_c1_turretx' },
      { base: 'v8b_c1_gun', count: 16, replaces: 'v8b_c1_gun' },
    ],
  };
}

if (MAIN) {
  const { items, dirSets } = buildItems();
  const { png, placed } = packSheet(items);
  const manifest = {
    version: 1,
    generator: GENERATOR,
    image: 'sheet.png',
    imageSha256: createHash('sha256').update(png).digest('hex'),
    dirSets,
    sprites: placed.map(({ it, x, y }) => ({
      id: it.id, x, y, w: it.frame.w, h: it.frame.h, anchorX: it.anchorX, anchorY: it.anchorY, layer: it.layer, pixelScale: 1,
      silhouette: it.silhouette, tags: it.tags, ...(it.replaces ? { replaces: it.replaces } : {}), ...(it.extra ?? {}),
    })),
  };
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(resolve(OUT_DIR, 'sheet.png'), png);
  writeFileSync(resolve(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(`${items.length} sprites -> ${OUT_DIR}/sheet.png`);
}
