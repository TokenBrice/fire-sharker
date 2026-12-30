#!/usr/bin/env node
// tools/spritegen/buildC10Boss.ts — Classic Stage 10 final boss pack (`boss_c10_mega_fortress`, v0.8 b10): Track L
// citadel plus its code-painted boss-only FX frames. Writes assets/sprites/c10-boss/{sheet.png,manifest.json}.
//   node tools/spritegen/buildC10Boss.ts                         # build the pack
//   node tools/spritegen/buildC10Boss.ts --studies <dir> [--floor <capture.png>]   # silhouette + value studies A/B/C
//   node tools/spritegen/buildC10Boss.ts --sheet <dir> [--floor <capture.png>]     # contact sheet of states
// Deterministic: no randomness beyond a fixed integer hash.

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, writePng } from '../gfx/png.mjs';
import { render, silhouette, type Frame } from './render.ts';
import { blit, blitAdd, col, greyscale, row, scale, shadow, type Img } from './units/bossC10/compose.ts';
import { diffOverlay, stageFrame } from './units/bossC10/damage.ts';
import { capturedFloor, citadelFloor } from './units/bossC10/floor.ts';
import { BEAM, fxFrames } from './units/bossC10/fx.ts';
import { HULL_SHADOW, HULL_SPEC, MACHINE, SOCKETS, TALL_SHADOW, hullDecals, hullMesh, tallMesh } from './units/bossC10/hull.ts';
import { cleanOrphans } from './units/bossC10/lib.ts';
import {
  CORE_SPEC, QUAD_SPEC, QUAD_WRECK_SPEC, SHUTTER_SPEC, TURRET_SPEC, TURRET_WRECK_SPEC,
  coreDecals, coreMesh, quadDecals, quadMesh, quadWreckMesh, shutterMesh, turretDecals, turretMesh, turretWreckMesh,
} from './units/bossC10/parts.ts';
import { hullB, hullC } from './units/bossC10/studies.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, { values: ['--studies', '--sheet', '--floor', '--tag'] });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_DIR = resolve(ROOT, 'assets/sprites/c10-boss');
const GENERATOR = 'tools/spritegen v1 (c10-boss, b10 citadel)';

/** Playfield position of the boss origin (hoverYPx 114). */
export const BX = 135, BY = 114;
const argOf = (k: string): string | undefined => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : undefined; };
const pad = (n: number) => String(n).padStart(2, '0');
const L2 = 'L2_GroundUnits';

/** 16-direction frame -> rotation of a south-facing part (d00 north, clockwise, d08 south = 0). */
const dirRot16 = (d: number) => ((d - 8) * Math.PI) / 8;
/** Rotation that points a south-facing part at (px, py) from (x, y) (screen px from the origin). */
const aimRot = (x: number, y: number, px = 0, py = 190): number => Math.atan2(-(px - x), py - y);
/** Nearest 16-direction frame for a rotation. */
const dir16 = (rot: number) => ((Math.round(rot / (Math.PI / 8)) + 8) % 16 + 16) % 16;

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

export function buildItems(): { items: BuildItem[]; dirSets: { base: string; count: 16; replaces: string }[] } {
  const items: BuildItem[] = [];
  const push = (id: string, frame: Frame, ax: number, ay: number, tags: string[], o: Partial<BuildItem> = {}) =>
    items.push({ id, frame, anchorX: ax, anchorY: ay, layer: L2, silhouette: true, tags: ['boss', 'boss_c10', ...tags], ...o });
  const { ax, ay } = HULL_SPEC;

  // Hull + three cumulative damage overlays (only the pixels that change), same frame and anchor as the hull.
  const hull = stageFrame(0);
  push('v8b_c10_hull', hull, ax, ay, ['hull'], { replaces: 'boss_c10_hull' });
  for (const tier of [1, 2, 3] as const) {
    push(`v8b_c10_dmg_${tier}`, diffOverlay(hull, stageFrame(tier)), ax, ay, ['scar'], { replaces: `boss_c10_hull_scar_${tier}`, silhouette: false });
  }
  // The burnt-out shell (drawn whole as the split hulk) and the shadow-only tall front works.
  push('v8b_c10_wreck', stageFrame('wreck'), ax, ay, ['hulk'], { replaces: 'boss_c10_hulk_split' });
  push('v8b_c10_shadow_tall', render(tallMesh(), HULL_SPEC), ax, ay, ['shadow']);

  // Bastion guns and the main gun: 16-direction sets (d00 north, clockwise; d08 south).
  for (let d = 0; d < 16; d++) {
    const r = dirRot16(d);
    push(`v8b_c10_gun_d${pad(d)}`, render(turretMesh(r), TURRET_SPEC, turretDecals(r)), TURRET_SPEC.ax, TURRET_SPEC.ay, ['turret', 'direction'], { extra: { dir: d, dirs: 16 } });
  }
  for (let d = 0; d < 16; d++) {
    const r = dirRot16(d);
    push(`v8b_c10_main_d${pad(d)}`, render(quadMesh(r), QUAD_SPEC, quadDecals(r)), QUAD_SPEC.ax, QUAD_SPEC.ay, ['turret', 'main', 'direction'], { extra: { dir: d, dirs: 16 } });
  }
  const gw0 = render(turretWreckMesh(0), TURRET_WRECK_SPEC), gw1 = render(turretWreckMesh(1), TURRET_WRECK_SPEC);
  cleanOrphans(gw0); cleanOrphans(gw1);
  push('v8b_c10_gun_wreck_0', gw0, TURRET_WRECK_SPEC.ax, TURRET_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_c10_turret_wreck', silhouette: false });
  push('v8b_c10_gun_wreck_1', gw1, TURRET_WRECK_SPEC.ax, TURRET_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_c10_turret_wreck_1', silhouette: false });
  const mw = render(quadWreckMesh(), QUAD_WRECK_SPEC);
  cleanOrphans(mw);
  push('v8b_c10_main_wreck', mw, QUAD_WRECK_SPEC.ax, QUAD_WRECK_SPEC.ay, ['wreck'], { silhouette: false });

  // Core states and shutter leaves.
  for (const st of ['locked', 'bay', 'exposed'] as const) {
    push(`v8b_c10_core_${st}`, render(coreMesh(st), CORE_SPEC, coreDecals(st)), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: `boss_c10_core_${st}` });
  }
  push('v8b_c10_shutter_l', render(shutterMesh(-1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_c10_shutter_left', silhouette: false });
  push('v8b_c10_shutter_r', render(shutterMesh(1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_c10_shutter_right', silhouette: false });

  for (const [id, f, fx, fy] of fxFrames()) {
    const rep = id === 'v8b_c10_vent_0' ? 'boss_c10_thruster_0' : id === 'v8b_c10_vent_1' ? 'boss_c10_thruster_1' : undefined;
    push(id, f, fx, fy, ['fx'], { silhouette: false, ...(rep ? { replaces: rep } : {}) });
  }
  return {
    items,
    dirSets: [
      { base: 'v8b_c10_gun', count: 16, replaces: 'boss_c10_bastion_f' },
      { base: 'v8b_c10_gun', count: 16, replaces: 'boss_c10_bastion_r' },
      { base: 'v8b_c10_main', count: 16, replaces: 'boss_c10_quad' },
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

// ── Evidence: studies and contact sheets composited over the citadel floor (own art only) ───────────────────────────

type Variant = 'A' | 'B' | 'C';
const variantMesh = (v: Variant) => (v === 'A' ? hullMesh(0) : v === 'B' ? hullB() : hullC());

function studyScene(v: Variant, floor: Img): Img {
  const hull = render(variantMesh(v), HULL_SPEC, v === 'A' ? hullDecals(0) : []);
  const scene: Img = { width: floor.width, height: floor.height, data: Uint8Array.from(floor.data) };
  shadow(scene, hull, BX + 10, BY + 12, HULL_SPEC.ax, HULL_SPEC.ay, 0.55);
  blit(scene, hull, BX, BY, HULL_SPEC.ax, HULL_SPEC.ay);
  for (const [sx, sy] of SOCKETS.bastions) blit(scene, render(turretMesh(aimRot(sx, sy)), TURRET_SPEC, turretDecals(aimRot(sx, sy))), BX + sx, BY + sy, TURRET_SPEC.ax, TURRET_SPEC.ay);
  const [qx, qy] = SOCKETS.quad;
  blit(scene, render(quadMesh(aimRot(qx, qy)), QUAD_SPEC, quadDecals(aimRot(qx, qy))), BX + qx, BY + qy, QUAD_SPEC.ax, QUAD_SPEC.ay);
  blit(scene, render(coreMesh('locked'), CORE_SPEC, coreDecals('locked')), BX, BY + 36, CORE_SPEC.ax, CORE_SPEC.ay);
  return scene;
}

/** A few magenta enemy bullets (white core, dark rim), to judge readability over the art. */
export function bulletsOver(img: Img): Img {
  const o: Img = { width: img.width, height: img.height, data: Uint8Array.from(img.data) };
  const put = (x: number, y: number, c: readonly number[]) => { if (x >= 0 && y >= 0 && x < o.width && y < o.height) o.data.set([c[0]!, c[1]!, c[2]!, 255], (y * o.width + x) * 4); };
  const pts: [number, number][] = [];
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2 + 0.3; pts.push([BX + Math.round(Math.cos(a) * 34), BY + Math.round(Math.sin(a) * 34)]); }
  for (const [sx, sy] of SOCKETS.bastions) for (const d of [-14, 0, 14]) pts.push([BX + sx + d, BY + sy + 22]);
  for (const [x, y] of pts) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const r = Math.hypot(dx, dy);
      if (r > 4.2) continue;
      put(x + dx, y + dy, r > 3.3 ? [0x1a, 0x06, 0x1c] : r > 1.6 ? [0xf0, 0x2c, 0xd0] : [0xff, 0xf4, 0xff]);
    }
  }
  return o;
}

if (MAIN && process.argv.includes('--studies')) {
  const out = argOf('--studies')!;
  const cap = argOf('--floor');
  const floors = [citadelFloor(), ...(cap ? [capturedFloor(cap)] : [])];
  const variants: Variant[] = ['A', 'B', 'C'];
  const rows = floors.map((f) => row(variants.flatMap((v) => { const s = studyScene(v, f); return [bulletsOver(s), greyscale(s)]; }), 4));
  writePng(`${out}/studies-A-B-C-1x.png`, col(rows, 6));
  writePng(`${out}/studies-silhouettes-1x.png`, row(variants.map((v) => {
    const f = citadelFloor();
    blit(f, silhouette(render(variantMesh(v), HULL_SPEC)), BX, BY, HULL_SPEC.ax, HULL_SPEC.ay);
    return f;
  }), 4));
  writePng(`${out}/studies-A-B-C-2x.png`, scale(row(variants.map((v) => studyScene(v, floors[floors.length - 1]!)), 4), 2));
  console.log('studies ->', out);
}

type State = 'full' | 'two' | 'tier1' | 'tier2' | 'tier3' | 'wreck';
/** One state of the boss composited from the built pack over a floor (mirrors the runtime draw order). */
export function sceneOf(state: State, floor: Img, byId: Map<string, BuildItem>, k = 0): Img {
  const scene: Img = { width: floor.width, height: floor.height, data: Uint8Array.from(floor.data) };
  const put = (id: string, x: number, y: number, alpha = 1) => { const it = byId.get(id)!; blit(scene, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, alpha); };
  const add = (id: string, x: number, y: number, alpha: number) => { const it = byId.get(id)!; blitAdd(scene, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, alpha); };
  const sh = (id: string, x: number, y: number, a: number) => { const it = byId.get(id)!; shadow(scene, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, a); };
  if (state === 'wreck') {
    sh('v8b_c10_wreck', HULL_SHADOW[0], HULL_SHADOW[1], 0.5);
    put('v8b_c10_wreck', 0, 0);
    for (const [i, [x, y]] of ([[-6, -30], [12, -24], [-58, 60], [60, -52], [-100, -20], [0, 34]] as const).entries()) {
      add('v8b_c10_glow_amber', x, y - 4, 0.45); put(`v8b_c10_bigfire_${(k + i) & 3}`, x, y); put(`v8b_c10_bigsoot_${(k + i * 2) % 6}`, x + 5, y - 18);
    }
    return scene;
  }
  const tier = state === 'tier1' ? 1 : state === 'tier2' ? 2 : state === 'tier3' ? 3 : 0;
  sh('v8b_c10_hull', HULL_SHADOW[0], HULL_SHADOW[1], 0.55);
  sh('v8b_c10_shadow_tall', TALL_SHADOW[0], TALL_SHADOW[1], 0.55);
  put('v8b_c10_hull', 0, 0);
  if (tier) put(`v8b_c10_dmg_${tier}`, 0, 0);
  // searchlight beams (full health only)
  if (tier < 2) {
    const kb = (BEAM.frames - 1) / 2;
    add(`v8b_c10_beam_${pad(Math.round(kb + 3))}`, MACHINE.lamps[0]![0], MACHINE.lamps[0]![1], 0.16);
    add(`v8b_c10_beam_${pad(Math.round(kb - 2))}`, MACHINE.lamps[1]![0], MACHINE.lamps[1]![1], 0.16);
  }
  const dead = state === 'two' ? [0, 3] : tier >= 1 ? [0, 1, 2, 3] : [];
  SOCKETS.bastions.forEach(([sx, sy], i) => {
    if (dead.includes(i)) { put(`v8b_c10_gun_wreck_${i & 1}`, sx, sy); put(`v8b_c10_fire_${(k + i) & 3}`, sx - 2, sy + 2); put(`v8b_c10_soot_${(k + i) % 6}`, sx + 4, sy - 12); }
    else put(`v8b_c10_gun_d${pad(dir16(aimRot(sx, sy)))}`, sx, sy);
  });
  const [qx, qy] = SOCKETS.quad;
  if (tier >= 3) put('v8b_c10_main_wreck', qx, qy); else put(`v8b_c10_main_d${pad(dir16(aimRot(qx, qy)))}`, qx, qy);
  put(tier >= 1 ? 'v8b_c10_core_exposed' : 'v8b_c10_core_locked', 0, 36);
  if (tier >= 1) add('v8b_c10_glow_core', 0, 36, 0.4);
  for (const [x] of MACHINE.grates) add('v8b_c10_glow_slot', x, 73, 0.5);
  add('v8b_c10_glow_trench', 0, 81, 0.3);
  for (const [i, [x, y]] of MACHINE.stacks.entries()) if (tier < 2 || (i === 1 && tier < 3)) for (let j = 0; j < 3; j++) put(`v8b_c10_smoke_${(k + j * 2) % 6}`, x + j * 3, y - 6 - j * 8);
  return scene;
}

if (MAIN && process.argv.includes('--sheet')) {
  const out = argOf('--sheet')!;
  const cap = argOf('--floor');
  const { items } = buildItems();
  const byId = new Map(items.map((i) => [i.id, i]));
  const floor = cap ? capturedFloor(cap) : citadelFloor();
  const states: State[] = ['full', 'two', 'tier1', 'tier2', 'tier3', 'wreck'];
  const scenes = states.map((s) => sceneOf(s, floor, byId));
  const tag = argOf('--tag') ?? 'r';
  writePng(`${out}/sheet-${tag}-states-1x.png`, row(scenes.map(bulletsOver), 4));
  writePng(`${out}/sheet-${tag}-full-3x.png`, scale(scenes[0]!, 3));
  writePng(`${out}/sheet-${tag}-tier3-3x.png`, scale(scenes[4]!, 3));
  writePng(`${out}/sheet-${tag}-wreck-3x.png`, scale(scenes[5]!, 3));
  console.log('sheet ->', out);
}
