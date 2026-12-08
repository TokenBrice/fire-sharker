#!/usr/bin/env node
// tools/spritegen/buildS2Air.ts — Deterministic Track L build for Classic Stage 2 large air units & boss.
// Writes assets/sprites/s2-air/{sheet.png,manifest.json}.
// Run: `node tools/spritegen/buildS2Air.ts`

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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
import {
  BOSS_C2_CORE_SPEC,
  BOSS_C2_CRAWLER_SPEC,
  BOSS_C2_HULK_SPEC,
  BOSS_C2_HULL_SPEC,
  BOSS_C2_RAIL_POD_SPEC,
  BOSS_C2_SCAR_SPEC,
  BOSS_C2_SHUTTER_SPEC,
  BOSS_C2_TREAD_SPEC,
  BOSS_C2_TURRET_SPEC,
  BOSS_C2_WRECK_SPEC,
  bossC2CoreBayFrame,
  bossC2CoreExposedFrame,
  bossC2CoreLockedFrame,
  bossC2CrawlerFrame,
  bossC2HulkSplitMesh,
  bossC2HullFrame,
  bossC2RailPodMesh,
  bossC2ScarMesh,
  bossC2ShutterFrame,
  bossC2TreadMesh,
  bossC2TurretFrame,
  bossC2TurretWreckMesh,
} from './units/bossC2Gantry.ts';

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

const pad = (n: number) => String(n).padStart(2, '0');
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

// ── PART 2: STAGE 2 BOSS `boss_c2_gantry` (19 legacy swaps + 2x9 turret dirSets) ──

// Hull (160x144)
{
  const { mesh, decals } = bossC2HullFrame();
  items.push({
    id: 'boss_c2_hull',
    frame: render(mesh, BOSS_C2_HULL_SPEC, decals),
    anchorX: BOSS_C2_HULL_SPEC.ax,
    anchorY: BOSS_C2_HULL_SPEC.ay,
    layer: 'L2_GroundUnits',
    silhouette: true,
    tags: ['boss', 'boss_c2', 'hull'],
    replaces: 'boss_c2_hull',
  });
}

// Split blackened defeat hulk (92x86)
{
  const { mesh, decals } = bossC2HulkSplitMesh();
  items.push({
    id: 'boss_c2_hulk_split',
    frame: render(mesh, BOSS_C2_HULK_SPEC, decals),
    anchorX: BOSS_C2_HULK_SPEC.ax,
    anchorY: BOSS_C2_HULK_SPEC.ay,
    layer: 'L2_GroundUnits',
    silhouette: true,
    tags: ['boss', 'boss_c2', 'hulk'],
    replaces: 'boss_c2_hulk_split',
    wreckOf: 'boss_c2_hull',
  });
}

// Animated outer caterpillar treads (2 frames, 14x66)
for (const f of [0, 1] as const) {
  items.push({
    id: `boss_c2_treads_${f}`,
    frame: render(bossC2TreadMesh(f), BOSS_C2_TREAD_SPEC),
    anchorX: BOSS_C2_TREAD_SPEC.ax,
    anchorY: BOSS_C2_TREAD_SPEC.ay,
    layer: 'L2_GroundUnits',
    silhouette: false,
    tags: ['boss', 'boss_c2', 'treads'],
    replaces: `boss_c2_treads_${f}`,
  });
}

// Progressive battle scars (tiers 1..3, 46x82)
for (const tier of [1, 2, 3] as const) {
  const { mesh, decals } = bossC2ScarMesh(tier);
  items.push({
    id: `boss_c2_hull_scar_${tier}`,
    frame: render(mesh, BOSS_C2_SCAR_SPEC, decals),
    anchorX: BOSS_C2_SCAR_SPEC.ax,
    anchorY: BOSS_C2_SCAR_SPEC.ay,
    layer: 'L2_GroundUnits',
    silhouette: false,
    tags: ['boss', 'boss_c2', 'scar'],
    replaces: `boss_c2_hull_scar_${tier}`,
  });
}

// Twin shoulder rotary turrets: 9-frame +-90 deg direction sets (d00=west, d04=south, d08=east)
for (const [side, mirror] of [['l', false], ['r', true]] as const) {
  const legacyId = `boss_c2_turret_${side}`;
  dirSets.push({ base: `${PREFIX}${legacyId}`, count: 9, replaces: legacyId });
  for (let d = 0; d < 9; d++) {
    items.push({
      id: `${legacyId}_d${pad(d)}`,
      frame: render(bossC2TurretFrame(mirror, d), BOSS_C2_TURRET_SPEC),
      anchorX: BOSS_C2_TURRET_SPEC.ax,
      anchorY: BOSS_C2_TURRET_SPEC.ay,
      layer: 'L2_GroundUnits',
      silhouette: true,
      tags: ['boss', 'boss_c2', 'turret', 'direction'],
      ...(d === 4 ? { replaces: legacyId } : {}),
      extra: { dir: d, dirs: 9, arcDeg: 180 },
    });
  }
}

// Lower-leg armored rail-bunker pods (22x28)
for (const [side, mirror] of [['l', false], ['r', true]] as const) {
  items.push({
    id: `boss_c2_tread_armor_${side}`,
    frame: render(bossC2RailPodMesh(mirror), BOSS_C2_RAIL_POD_SPEC),
    anchorX: BOSS_C2_RAIL_POD_SPEC.ax,
    anchorY: BOSS_C2_RAIL_POD_SPEC.ay,
    layer: 'L2_GroundUnits',
    silhouette: true,
    tags: ['boss', 'boss_c2', 'hardpoint'],
    replaces: `boss_c2_tread_armor_${side}`,
  });
}

// Forward crimson missile-crawler (38x36)
{
  const { mesh, decals } = bossC2CrawlerFrame();
  items.push({
    id: 'boss_c2_crawler',
    frame: render(mesh, BOSS_C2_CRAWLER_SPEC, decals),
    anchorX: BOSS_C2_CRAWLER_SPEC.ax,
    anchorY: BOSS_C2_CRAWLER_SPEC.ay,
    layer: 'L2_GroundUnits',
    silhouette: true,
    tags: ['boss', 'boss_c2', 'crawler'],
    replaces: 'boss_c2_crawler',
  });
}

// Wrecked turret sockets (2 variants, 20x20)
for (const [id, v] of [['boss_c2_turret_wreck', 0], ['boss_c2_turret_wreck_1', 1]] as const) {
  const { mesh, decals } = bossC2TurretWreckMesh(v);
  items.push({
    id,
    frame: render(mesh, BOSS_C2_WRECK_SPEC, decals),
    anchorX: BOSS_C2_WRECK_SPEC.ax,
    anchorY: BOSS_C2_WRECK_SPEC.ay,
    layer: 'L2_GroundUnits',
    silhouette: false,
    tags: ['boss', 'boss_c2', 'wreck'],
    replaces: id,
    wreckOf: v === 0 ? 'boss_c2_turret_l' : 'boss_c2_turret_r',
  });
}

// Core set: bay (30x28), locked (30x28), exposed (30x28), left/right shutters (13x24)
{
  const bay = bossC2CoreBayFrame();
  items.push({
    id: 'boss_c2_core_bay',
    frame: render(bay.mesh, BOSS_C2_CORE_SPEC, bay.decals),
    anchorX: BOSS_C2_CORE_SPEC.ax,
    anchorY: BOSS_C2_CORE_SPEC.ay,
    layer: 'L2_GroundUnits',
    silhouette: true,
    tags: ['boss', 'boss_c2', 'core'],
    replaces: 'boss_c2_core_bay',
  });

  const locked = bossC2CoreLockedFrame();
  items.push({
    id: 'boss_c2_core_locked',
    frame: render(locked.mesh, BOSS_C2_CORE_SPEC, locked.decals),
    anchorX: BOSS_C2_CORE_SPEC.ax,
    anchorY: BOSS_C2_CORE_SPEC.ay,
    layer: 'L2_GroundUnits',
    silhouette: true,
    tags: ['boss', 'boss_c2', 'core'],
    replaces: 'boss_c2_core_locked',
  });

  const exposed = bossC2CoreExposedFrame();
  items.push({
    id: 'boss_c2_core_exposed',
    frame: render(exposed.mesh, BOSS_C2_CORE_SPEC, exposed.decals),
    anchorX: BOSS_C2_CORE_SPEC.ax,
    anchorY: BOSS_C2_CORE_SPEC.ay,
    layer: 'L2_GroundUnits',
    silhouette: true,
    tags: ['boss', 'boss_c2', 'core'],
    replaces: 'boss_c2_core_exposed',
  });

  for (const side of ['left', 'right'] as const) {
    items.push({
      id: `boss_c2_shutter_${side}`,
      frame: render(bossC2ShutterFrame(side), BOSS_C2_SHUTTER_SPEC),
      anchorX: BOSS_C2_SHUTTER_SPEC.ax,
      anchorY: BOSS_C2_SHUTTER_SPEC.ay,
      layer: 'L2_GroundUnits',
      silhouette: false,
      tags: ['boss', 'boss_c2', 'shutter'],
      replaces: `boss_c2_shutter_${side}`,
    });
  }
}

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

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(resolve(OUT_DIR, 'sheet.png'), png);
writeFileSync(resolve(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
console.log(`${items.length} sprites (${dirSets.length} dirSets) -> ${OUT_DIR}/sheet.png (${SHEET_W}x${SHEET_H})`);
