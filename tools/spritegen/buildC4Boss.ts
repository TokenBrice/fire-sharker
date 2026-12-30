#!/usr/bin/env node
// tools/spritegen/buildC4Boss.ts — Classic Stage 4 boss pack (`boss_c4_rail_dome`, v0.8 b4): Track L railway fortress
// plus its boss-only code-painted FX frames. Writes assets/sprites/c4-boss/{sheet.png,manifest.json}.
//   node tools/spritegen/buildC4Boss.ts                     # build the pack
//   node tools/spritegen/buildC4Boss.ts --studies <dir>     # silhouette + value studies A/B over a rust-brown gorge
//   node tools/spritegen/buildC4Boss.ts --sheet <dir>       # contact sheet of states over the gorge (evidence)
// Deterministic: no randomness beyond a fixed integer hash.

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, writePng } from '../gfx/png.mjs';
import { render, type Frame } from './render.ts';
import { blit, greyscale, row, scale, shadow, type Img } from './units/bossC3/compose.ts';
import { WRECK_SPEC, finishWreck, paintDamage, wreckMesh } from './units/bossC4/damage.ts';
import { HULL_SHADOW, TRESTLE_SHADOW, fxFrames, shadowOf } from './units/bossC4/fx.ts';
import { gorgeImage } from './units/bossC4/gorge.ts';
import { BOGIES, HULL_SPEC, SOCKETS, TRESTLE_YS, hullDecals, hullMesh } from './units/bossC4/hull.ts';
import { cleanOrphans } from './units/bossC4/lib.ts';
import {
  BANK_SPEC, BOGIE_FRAMES, BOGIE_SPEC, CANNON_SPEC, CORE_SPEC, CROWN_OPEN, CROWN_SPEC, GUN_CAR_SPEC, GUN_CAR_WRECK_SPEC, PIT_SPEC,
  SHUTTER_SPEC, TRESTLE_SPEC, TRUCK_SPEC,
  bankMesh, bogieMesh, cannonMesh, coreMesh, crownMesh, gunCarMesh, gunCarWreckMesh, pitMesh, shutterMesh, trestleMesh, truckMesh,
} from './units/bossC4/parts.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, { values: ['--studies', '--sheet', '--label'] });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_DIR = resolve(ROOT, 'assets/sprites/c4-boss');
const GENERATOR = 'tools/spritegen v1 (c4-boss, b4 railway fortress)';

export interface BuildItem {
  readonly id: string;
  readonly frame: Frame;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly layer: string;
  readonly silhouette: boolean;
  readonly tags: string[];
  readonly replaces?: string;
  readonly extra?: Record<string, unknown>;
}

const pad = (n: number) => String(n).padStart(2, '0');
const L2 = 'L2_GroundUnits';
/** Direction index -> rotation (d04 = south = 0, d00 west, d08 east). */
const dirRot = (d: number) => -((d - 4) * Math.PI) / 8;

export const renderHull = (): Frame => render(hullMesh('A'), HULL_SPEC, hullDecals('A'));

export function buildItems(): { items: BuildItem[]; dirSets: { base: string; count: 9; replaces: string }[] } {
  const items: BuildItem[] = [];
  const push = (id: string, frame: Frame, ax: number, ay: number, tags: string[], o: Partial<BuildItem> = {}) =>
    items.push({ id, frame, anchorX: ax, anchorY: ay, layer: L2, silhouette: true, tags: ['boss', 'boss_c4', ...tags], ...o });
  const r = (mesh: Parameters<typeof render>[0], spec: Parameters<typeof render>[1]) => { const f = render(mesh, spec); cleanOrphans(f); return f; };

  // Hull, its ground-shadow silhouette, and three cumulative damage overlays (only changed pixels, same frame/anchor).
  const hull = renderHull();
  push('v8b_c4_hull', hull, HULL_SPEC.ax, HULL_SPEC.ay, ['hull'], { replaces: 'boss_c4_hull' });
  push('v8b_c4_hull_sil', shadowOf(hull), HULL_SPEC.ax, HULL_SPEC.ay, ['fx', 'shadow'], { silhouette: false });
  for (const tier of [1, 2, 3] as const) {
    push(`v8b_c4_dmg_${tier}`, paintDamage(hull, tier, HULL_SPEC.ax, HULL_SPEC.ay), HULL_SPEC.ax, HULL_SPEC.ay, ['scar'], { replaces: `boss_c4_hull_scar_${tier}`, silhouette: false });
  }

  // The dome crown: 5 opening frames (drawn by the overlay over the core socket).
  for (let k = 0; k < CROWN_OPEN.length; k++) push(`v8b_c4_crown_${k}`, r(crownMesh(k), CROWN_SPEC), CROWN_SPEC.ax, CROWN_SPEC.ay, ['crown'], { silhouette: false });
  push('v8b_c4_core_locked', render(coreMesh('locked'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_c4_core_locked' });
  push('v8b_c4_core_bay', render(coreMesh('bay'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_c4_core_bay' });
  push('v8b_c4_core_exposed', render(coreMesh('exposed'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_c4_core_exposed' });
  push('v8b_c4_shutter_l', r(shutterMesh(-1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_c4_shutter_left', silhouette: false });
  push('v8b_c4_shutter_r', r(shutterMesh(1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_c4_shutter_right', silhouette: false });

  // Radiator banks (static) and their torn-open wrecks.
  push('v8b_c4_bank_l', r(bankMesh(-1), BANK_SPEC), BANK_SPEC.ax, BANK_SPEC.ay, ['hardpoint'], { replaces: 'boss_c4_armor_l' });
  push('v8b_c4_bank_r', r(bankMesh(1), BANK_SPEC), BANK_SPEC.ax, BANK_SPEC.ay, ['hardpoint'], { replaces: 'boss_c4_armor_r' });
  push('v8b_c4_bank_wreck_l', r(bankMesh(-1, true), BANK_SPEC), BANK_SPEC.ax, BANK_SPEC.ay, ['wreck'], { silhouette: false });
  push('v8b_c4_bank_wreck_r', r(bankMesh(1, true), BANK_SPEC), BANK_SPEC.ax, BANK_SPEC.ay, ['wreck'], { silhouette: false });

  // Rail cannons: one 9-direction set shared by both barbettes; burning pits once destroyed.
  for (let d = 0; d < 9; d++) {
    push(`v8b_c4_cannon_d${pad(d)}`, r(cannonMesh(dirRot(d)), CANNON_SPEC), CANNON_SPEC.ax, CANNON_SPEC.ay, ['turret', 'direction'], { extra: { dir: d, dirs: 9, arcDeg: 180 } });
  }
  push('v8b_c4_pit_0', r(pitMesh(0), PIT_SPEC), PIT_SPEC.ax, PIT_SPEC.ay, ['wreck'], { replaces: 'boss_c4_turret_wreck', silhouette: false });
  push('v8b_c4_pit_1', r(pitMesh(1), PIT_SPEC), PIT_SPEC.ax, PIT_SPEC.ay, ['wreck'], { replaces: 'boss_c4_turret_wreck_1', silhouette: false });

  // Gun-train car, its wheel trucks (2 frames) and the derailed wreck.
  push('v8b_c4_gun_car', r(gunCarMesh(), GUN_CAR_SPEC), GUN_CAR_SPEC.ax, GUN_CAR_SPEC.ay, ['hardpoint', 'car'], { replaces: 'boss_c4_gun_car' });
  for (let f = 0; f < 2; f++) push(`v8b_c4_truck_${f}`, r(truckMesh(f), TRUCK_SPEC), TRUCK_SPEC.ax, TRUCK_SPEC.ay, ['truck'], { replaces: `boss_c4_gun_car_bogie_${f}`, silhouette: false });
  push('v8b_c4_gun_car_wreck', r(gunCarWreckMesh(), GUN_CAR_WRECK_SPEC), GUN_CAR_WRECK_SPEC.ax, GUN_CAR_WRECK_SPEC.ay, ['wreck'], { silhouette: false });

  // Fortress bogies (8 rolling frames) and the east-west trestle (+ its ground-shadow silhouette).
  for (let f = 0; f < BOGIE_FRAMES; f++) {
    push(`v8b_c4_bogie_${f}`, r(bogieMesh(f), BOGIE_SPEC), BOGIE_SPEC.ax, BOGIE_SPEC.ay, ['bogie'], { silhouette: false, ...(f < 2 ? { replaces: `boss_c4_bogie_${f}` } : {}) });
  }
  const trestle = r(trestleMesh(), TRESTLE_SPEC);
  push('v8b_c4_trestle', trestle, TRESTLE_SPEC.ax, TRESTLE_SPEC.ay, ['track'], { silhouette: false });
  push('v8b_c4_trestle_sil', shadowOf(trestle), TRESTLE_SPEC.ax, TRESTLE_SPEC.ay, ['fx', 'shadow'], { silhouette: false });

  // The broken machine (drawn whole as the split hulk) and its shadow silhouette.
  const wreck = render(wreckMesh(), WRECK_SPEC);
  finishWreck(wreck, WRECK_SPEC.ax, WRECK_SPEC.ay);
  cleanOrphans(wreck);
  push('v8b_c4_wreck', wreck, WRECK_SPEC.ax, WRECK_SPEC.ay, ['hulk'], { replaces: 'boss_c4_hulk_split' });
  push('v8b_c4_wreck_sil', shadowOf(wreck), WRECK_SPEC.ax, WRECK_SPEC.ay, ['fx', 'shadow'], { silhouette: false });

  for (const [id, f, ax, ay] of fxFrames()) push(id, f, ax, ay, ['fx'], { silhouette: false });
  return {
    items,
    dirSets: [
      { base: 'v8b_c4_cannon', count: 9, replaces: 'boss_c4_cannon_l' },
      { base: 'v8b_c4_cannon', count: 9, replaces: 'boss_c4_cannon_r' },
    ],
  };
}

export function packSheet(items: readonly BuildItem[], sheetW = 1024): { png: Uint8Array; placed: { it: BuildItem; x: number; y: number }[] } {
  const order = items.map((it, i) => ({ it, i })).sort((a, b) => b.it.frame.h - a.it.frame.h || a.i - b.i);
  const GAP = 1;
  let x = 0, y = 0, rowH = 0;
  const placedSorted = order.map(({ it }) => {
    if (x + it.frame.w > sheetW) { x = 0; y += rowH + GAP; rowH = 0; }
    const p = { it, x, y };
    x += it.frame.w + GAP;
    rowH = Math.max(rowH, it.frame.h);
    return p;
  });
  const H = y + rowH;
  const data = new Uint8Array(sheetW * H * 4);
  for (const { it, x: ox, y: oy } of placedSorted) {
    for (let r = 0; r < it.frame.h; r++) data.set(it.frame.rgba.subarray(r * it.frame.w * 4, (r + 1) * it.frame.w * 4), ((oy + r) * sheetW + ox) * 4);
  }
  const byItem = new Map(placedSorted.map((p) => [p.it, p]));
  return { png: encodePng({ width: sheetW, height: H, data }), placed: items.map((it) => byItem.get(it)!) };
}

/** Playfield position of the boss origin (hoverYPx 96; x on the first track waypoint). */
const BX = 110, BY = 96;

// ── Evidence: states composited over the gorge (own art only) ───────────────────────────────────────────────────────
type State = 'full' | 'mid' | 'near' | 'wreck';
export function sceneOf(state: State, k: number, byId: Map<string, BuildItem>, bx = BX): Img {
  const g = gorgeImage();
  const put = (id: string, x: number, y: number, alpha = 1) => { const it = byId.get(id)!; blit(g, it.frame, bx + x, BY + y, it.anchorX, it.anchorY, alpha); };
  for (const ty of TRESTLE_YS) { put('v8b_c4_trestle_sil', 135 - bx + TRESTLE_SHADOW[0], ty + TRESTLE_SHADOW[1], 0.45); put('v8b_c4_trestle', 135 - bx, ty); }
  if (state === 'wreck') {
    put('v8b_c4_wreck_sil', HULL_SHADOW[0] - 4, HULL_SHADOW[1] - 6, 0.5);
    put('v8b_c4_wreck', 0, 0);
    for (const [i, [x, y]] of ([[-6, 26], [20, -2], [-30, 34], [70, 20]] as const).entries()) { put(`v8b_c4_bigfire_${(k + i) & 3}`, x, y); put(`v8b_c4_bigsoot_${(k + i * 2) % 6}`, x + 6, y - 18); }
    return g;
  }
  const tier = state === 'full' ? 0 : state === 'mid' ? 2 : 3;
  const f = Math.floor(bx / 3.3) & 7;
  for (const [x, y] of BOGIES) put(`v8b_c4_bogie_${f}`, x, y);
  put('v8b_c4_hull_sil', HULL_SHADOW[0], HULL_SHADOW[1], 0.5);
  put('v8b_c4_hull', 0, 0);
  if (tier) put(`v8b_c4_dmg_${tier}`, 0, 0);
  const deadBank = state === 'mid' ? [0] : state === 'near' ? [0, 1] : [];
  const deadCannon = state === 'mid' ? [1] : state === 'near' ? [0, 1] : [];
  SOCKETS.banks.forEach(([sx, sy], i) => put(deadBank.includes(i) ? `v8b_c4_bank_wreck_${i ? 'r' : 'l'}` : `v8b_c4_bank_${i ? 'r' : 'l'}`, sx, sy));
  SOCKETS.cannons.forEach(([sx, sy], i) => {
    if (deadCannon.includes(i)) { put(`v8b_c4_pit_${i}`, sx, sy); put(`v8b_c4_fire_${(k + i) & 3}`, sx - 1, sy + 1); }
    else put(`v8b_c4_cannon_d${pad(i ? 3 : 5)}`, sx, sy);
  });
  const carY = SOCKETS.gunCar[1] + (state === 'mid' ? 20 : 0);
  if (state === 'near') { put('v8b_c4_gun_car_wreck', SOCKETS.gunCar[0], SOCKETS.gunCar[1]); put(`v8b_c4_bigfire_${k & 3}`, 72, 8); }
  else { put(`v8b_c4_truck_${k & 1}`, SOCKETS.gunCar[0], carY); put('v8b_c4_gun_car', SOCKETS.gunCar[0], carY); }
  const crown = state === 'full' ? 0 : state === 'mid' ? 3 : 4;
  put(state === 'near' ? 'v8b_c4_core_exposed' : crown >= 2 ? 'v8b_c4_core_bay' : 'v8b_c4_core_locked', SOCKETS.core[0], SOCKETS.core[1]);
  put(`v8b_c4_crown_${crown}`, SOCKETS.core[0], SOCKETS.core[1]);
  for (let i = 0; i < 3; i++) put(`v8b_c4_${tier >= 2 ? 'soot' : 'smoke'}_${(k + i * 2) % 6}`, -24 + i * 4, -66 - i * 8);
  return g;
}

function studyScene(v: 'A' | 'B'): { scene: Img; sil: Img } {
  const hull = render(hullMesh(v), HULL_SPEC, hullDecals(v));
  const scene = gorgeImage();
  shadow(scene, hull, BX + HULL_SHADOW[0], BY + HULL_SHADOW[1], HULL_SPEC.ax, HULL_SPEC.ay, 0.55);
  blit(scene, hull, BX, BY, HULL_SPEC.ax, HULL_SPEC.ay);
  if (v === 'A') {
    for (const [i, [sx, sy]] of SOCKETS.banks.entries()) blit(scene, render(bankMesh(i ? 1 : -1), BANK_SPEC), BX + sx, BY + sy, BANK_SPEC.ax, BANK_SPEC.ay);
    for (const [sx, sy] of SOCKETS.cannons) blit(scene, render(cannonMesh(0), CANNON_SPEC), BX + sx, BY + sy, CANNON_SPEC.ax, CANNON_SPEC.ay);
    blit(scene, render(crownMesh(0), CROWN_SPEC), BX, BY - 8, CROWN_SPEC.ax, CROWN_SPEC.ay);
    blit(scene, render(gunCarMesh(), GUN_CAR_SPEC), BX + 72, BY + 8, GUN_CAR_SPEC.ax, GUN_CAR_SPEC.ay);
  } else {
    for (const [sx, sy] of [[-36, -10], [36, -10], [-26, 44], [26, 44]] as const) blit(scene, render(cannonMesh(0), CANNON_SPEC), BX + sx, BY + sy, CANNON_SPEC.ax, CANNON_SPEC.ay);
  }
  const sil = gorgeImage();
  shadow(sil, hull, BX, BY, HULL_SPEC.ax, HULL_SPEC.ay, 1);
  return { scene, sil };
}

if (MAIN && !process.argv.includes('--studies') && !process.argv.includes('--sheet')) {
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

if (MAIN && process.argv.includes('--studies')) {
  const out = process.argv[process.argv.indexOf('--studies') + 1]!;
  const a = studyScene('A'), b = studyScene('B');
  writePng(`${out}/studies-A-B-1x.png`, row([a.sil, a.scene, greyscale(a.scene), b.sil, b.scene, greyscale(b.scene)], 6));
  writePng(`${out}/studies-A-B-2x.png`, scale(row([a.scene, greyscale(a.scene), b.scene, greyscale(b.scene)], 6), 2));
  console.log('studies ->', out);
}

if (MAIN && process.argv.includes('--sheet')) {
  const out = process.argv[process.argv.indexOf('--sheet') + 1]!;
  const label = process.argv.includes('--label') ? process.argv[process.argv.indexOf('--label') + 1]! : 'sheet';
  const { items } = buildItems();
  const byId = new Map(items.map((i) => [i.id, i]));
  const scenes = (['full', 'mid', 'near', 'wreck'] as const).map((s) => sceneOf(s, 0, byId));
  writePng(`${out}/${label}-states-1x.png`, row(scenes, 4));
  writePng(`${out}/${label}-full-3x.png`, scale(scenes[0]!, 3));
  writePng(`${out}/${label}-near-3x.png`, scale(scenes[2]!, 3));
  writePng(`${out}/${label}-wreck-3x.png`, scale(scenes[3]!, 3));
  console.log('sheet ->', out);
}
