#!/usr/bin/env node
// Classic roll-out Track L pack: remaining SEA and LARGE AIR enemies (v0.8 task u3).
// Run: `node tools/spritegen/buildCSeaAir.ts` -> assets/sprites/c-seaair/{sheet.png,manifest.json}.
// Ids `v8l_*` with `replaces` / `wreckOf` / `dirSets` for src/render/sprites/v8Packs.ts (see MAPPING.md there).
// 16-direction sets: d00 = facing up, clockwise, d08 = facing down (toward the player).
// Contact sheets: tools/spritegen/sheetCSeaAir.ts.

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from '../gfx/png.mjs';
import { render, type Decal, type Frame, type RenderSpec } from './render.ts';
import { rotZ, type Mesh } from './mesh.ts';
import { dirRotation } from './units/s2/parts.ts';
import { deorphan, litRim } from './units/c/common.ts';
import { SEA_CONVOY_SPEC, seaConvoyHull, seaConvoyWreck } from './units/c/seaConvoy.ts';
import { MISSILE_CORVETTE_SPEC, MISSILE_CORVETTE_TURRET_SPEC, missileCorvetteHull, missileCorvetteTurret } from './units/c/missileCorvette.ts';
import { SLAG_MINELAYER_SPEC, slagMinelayerDecals, slagMinelayerMesh } from './units/c/slagMinelayer.ts';
import { SKY_FRIGATE_SPEC, SKY_FRIGATE_TURRET_SPEC, skyFrigateDetail, skyFrigateHull, skyFrigateTurret, stampOver } from './units/c/skyFrigate.ts';
import { GLACIER_GUNSHIP_SPEC, glacierGunshipFrame } from './units/c/glacierGunship.ts';
import {
  TORPEDO_BOMBER_PROP_SPEC, TORPEDO_BOMBER_SPEC, torpedoBomberBank, torpedoBomberDir, torpedoBomberPropFrame,
} from './units/c/torpedoBomber.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, {});

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT_DIR = resolve(ROOT, 'assets/sprites/c-seaair');
const PREFIX = 'v8l_';
const GENERATOR = 'tools/spritegen c-seaair v1 (u3)';

export interface Out {
  readonly id: string;
  readonly frame: Frame;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly layer: string;
  readonly silhouette: boolean;
  readonly tags: readonly string[];
  readonly extra: Record<string, unknown>;
}

type Model = { mesh: Mesh; decals?: Decal[] };
/** Render + bright lit-side rim (glass and emissive-ish ramps untouched). */
const draw = (spec: RenderSpec, { mesh, decals }: Model, rim = true): Frame => {
  const f = render(mesh, { maxColours: 16, ...spec }, decals ?? []);
  return deorphan(rim ? litRim(f, ['glass', 'marking_yellow', 'livery_red']) : f);
};

export function buildItems(): { items: Out[]; dirSets: { base: string; count: 16; replaces: string }[] } {
  const items: Out[] = [];
  const dirSets: { base: string; count: 16; replaces: string }[] = [];
  const add = (id: string, spec: RenderSpec, frame: Frame, layer: string, tags: string[], extra: Record<string, unknown> = {}, silhouette = true) =>
    items.push({ id: PREFIX + id, frame, anchorX: spec.ax, anchorY: spec.ay, layer, silhouette, tags, extra });
  const dirSet = (base: string, spec: RenderSpec, model: (rad: number) => Model, tags: string[], replaces: string, rim = true) => {
    for (let k = 0; k < 16; k++) {
      add(`${base}_d${String(k).padStart(2, '0')}`, spec, draw(spec, model(dirRotation(16, k)), rim), 'L3_AirUnits', [...tags, 'direction'], { dir: k, dirs: 16 });
    }
    dirSets.push({ base: PREFIX + base, count: 16, replaces });
  };
  const AIR = 'L3_AirUnits';

  // 1. enemy_sea_convoy (sea, ground layer): hull + sinking wreck
  add('sea_convoy_hull', SEA_CONVOY_SPEC, draw(SEA_CONVOY_SPEC, { mesh: seaConvoyHull() }), 'L2_GroundUnits', ['sea_convoy', 'hull', 'sea'], { replaces: 'enemy_sea_convoy' });
  add('sea_convoy_wreck', SEA_CONVOY_SPEC, draw(SEA_CONVOY_SPEC, seaConvoyWreck(), false), 'L1_GroundFX', ['sea_convoy', 'wreck', 'sinking'], { wreckOf: 'enemy_sea_convoy' }, false);

  // 2. enemy_missile_corvette (air): hull + 16-direction bow turret
  add('missile_corvette_hull', MISSILE_CORVETTE_SPEC, draw(MISSILE_CORVETTE_SPEC, { mesh: missileCorvetteHull() }), AIR, ['missile_corvette', 'hull', 'air'], { replaces: 'enemy_missile_corvette' });
  dirSet('missile_corvette_turret', MISSILE_CORVETTE_TURRET_SPEC, (r) => ({ mesh: rotZ(missileCorvetteTurret(), r) }), ['missile_corvette', 'turret'], 'v8_missile_corvette_turret');

  // 3. enemy_slag_minelayer (air)
  add('slag_minelayer', SLAG_MINELAYER_SPEC, draw(SLAG_MINELAYER_SPEC, { mesh: slagMinelayerMesh(), decals: slagMinelayerDecals() }), AIR, ['slag_minelayer', 'air'], { replaces: 'enemy_slag_minelayer' });

  // 4. enemy_sky_frigate (air showpiece): hull + 16-direction turret set on three rings
  // q2: hull capped at 11 colours (+ outline), then the bridge glass, nozzle glows, red pod noses and plank seams stamped on (<= 16 in all)
  const frigate = stampOver(draw({ ...SKY_FRIGATE_SPEC, maxColours: 11 }, { mesh: skyFrigateHull() }), render(skyFrigateDetail(), { ...SKY_FRIGATE_SPEC, maxColours: 5, castShadow: false }));
  add('sky_frigate_hull', SKY_FRIGATE_SPEC, deorphan(frigate), AIR, ['sky_frigate', 'hull', 'air', 'heavy'], { replaces: 'enemy_sky_frigate' });
  dirSet('sky_frigate_turret', SKY_FRIGATE_TURRET_SPEC, (r) => ({ mesh: rotZ(skyFrigateTurret(), r) }), ['sky_frigate', 'turret'], 'v8_sky_frigate_turret');

  // 5. enemy_glacier_gunship (air): 3 bank frames, b0 replaces the legacy id
  for (const [sfx, bank] of [['bm1', -1], ['b0', 0], ['bp1', 1]] as const) {
    add(`glacier_gunship_${sfx}`, GLACIER_GUNSHIP_SPEC, draw(GLACIER_GUNSHIP_SPEC, glacierGunshipFrame(bank)), AIR, ['glacier_gunship', 'air', 'bank'], {
      ...(bank === 0 ? { replaces: 'enemy_glacier_gunship' } : {}), bank,
    });
  }

  // 6. enemy_torpedo_bomber (air, turns to its velocity): 16 directions replace the legacy id; bank frames and
  //    the prop overlay are for the facing-down pose.
  dirSet('torpedo_bomber', TORPEDO_BOMBER_SPEC, (r) => ({ mesh: torpedoBomberDir(r) }), ['torpedo_bomber', 'air'], 'enemy_torpedo_bomber');
  // q2: the facing-down pose is d08, so only the two banked frames are kept; the renderer swaps them in by lateral speed.
  for (const [sfx, bank] of [['bm1', -1], ['bp1', 1]] as const) {
    add(`torpedo_bomber_${sfx}`, TORPEDO_BOMBER_SPEC, draw(TORPEDO_BOMBER_SPEC, { mesh: torpedoBomberBank(bank) }), AIR, ['torpedo_bomber', 'air', 'bank'], { bank });
  }
  // q2: 4-frame prop overlay per drawn frame (16 directions + 2 banks): `torpedo_bomber_prop_<d08|bp1..>_<n>`.
  const propPoses: [string, { rad: number } | { bank: number }][] = [
    ...Array.from({ length: 16 }, (_, k): [string, { rad: number }] => [`d${String(k).padStart(2, '0')}`, { rad: dirRotation(16, k) }]),
    ['bm1', { bank: -1 }], ['bp1', { bank: 1 }],
  ];
  for (const [pose, at] of propPoses) for (let f = 0; f < 4; f++) {
    add(`torpedo_bomber_prop_${pose}_${f}`, TORPEDO_BOMBER_PROP_SPEC, deorphan(torpedoBomberPropFrame(f, at)), AIR, ['torpedo_bomber', 'prop'], { frame: f, frames: 4, pose }, false);
  }
  return { items, dirSets };
}

if (MAIN) {
  const { items, dirSets } = buildItems();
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
      layer: it.layer, pixelScale: 1, silhouette: it.silhouette, tags: it.tags, ...it.extra,
    })),
  };
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(resolve(OUT_DIR, 'sheet.png'), png);
  writeFileSync(resolve(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(`${items.length} sprites, ${dirSets.length} dirSets -> ${OUT_DIR}/sheet.png (${SHEET_W}x${SHEET_H})`);
}
