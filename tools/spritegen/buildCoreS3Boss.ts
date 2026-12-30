#!/usr/bin/env node
// tools/spritegen/buildCoreS3Boss.ts — Core Sector 3 boss pack (`boss_s3_rail_fortress`, v0.8 wave 4 task k3): the
// infernal foundry war-engine (Track L) plus its boss-only code-painted FX frames.
// Writes assets/sprites/core-s3-boss/{sheet.png,manifest.json}.
//   node tools/spritegen/buildCoreS3Boss.ts                     # build the pack
//   node tools/spritegen/buildCoreS3Boss.ts --studies <dir>     # silhouette + value studies A/B over the foundry floor
//   node tools/spritegen/buildCoreS3Boss.ts --sheet <dir>       # contact sheet of states over the floor (evidence)
// Deterministic: no randomness beyond a fixed integer hash.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng, writePng } from '../gfx/png.mjs';
import { render, silhouette, OUTLINE_HEX, type Frame } from './render.ts';
import { blit, blitAdd, greyscale, row, scale, shadow, type Img } from './units/bossC3/compose.ts';
import { DAMAGE_SPOTS, WRECK_SPEC, finishWreck, paintDamage, paintRims, wreckMesh } from './units/bossS3/damage.ts';
import { HULL_SHADOW, TALL_SHADOW, fxFrames } from './units/bossS3/fx.ts';
import { floorImage } from './units/bossS3/floor.ts';
import { CHUTES, CRUCIBLES, HULL_SPEC, LAMPS, SOCKETS, STACKS, TURRET_IDS, VENTS, WHEEL_X, hullDecals, hullMesh, tallMesh } from './units/bossS3/hull.ts';
import { cleanOrphans } from './units/bossS3/lib.ts';
import {
  CORE_SPEC, DOOR_SPEC_L, DOOR_SPEC_R, DRIVE_FRAMES, DRIVE_SPEC, HOOD_SPEC, PIT_SPEC, TURRET_SPEC,
  cannonMesh, coreMesh, doorMesh, driveAt, driveMesh, hoodMesh, pitMesh, rackMesh,
} from './units/bossS3/parts.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, { values: ['--studies', '--sheet', '--label'] });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_DIR = resolve(ROOT, 'assets/sprites/core-s3-boss');
const GENERATOR = 'tools/spritegen v1 (core-s3-boss, k3 foundry war-engine)';
export const P = 'v8b_cs3_';

/** A curated native-1× PixelLab part (W2A): frame size, anchor and pack tags (prefixed with `boss`, `boss_s{N}`). */
export interface PlPart {
  readonly id: string;
  readonly w: number;
  readonly h: number;
  readonly ax: number;
  readonly ay: number;
  readonly tags: readonly string[];
  readonly silhouette: boolean;
}
/**
 * Boss Rig v2 parts (render-only, `v8CoreS3Overlay`): the siege-train railcar hulls (unrotated art runs east = Angle1024
 * 0, rotated to the car heading) with their wrecks, and the live / snapped armoured train coupler.
 */
export const PL_PARTS: readonly PlPart[] = [
  { id: 'v8b_cs3_car_slag', w: 46, h: 26, ax: 23, ay: 13, tags: ['railcar'], silhouette: true },
  { id: 'v8b_cs3_car_slag_wreck', w: 46, h: 26, ax: 23, ay: 13, tags: ['wreck'], silhouette: true },
  { id: 'v8b_cs3_car_rail', w: 46, h: 26, ax: 23, ay: 13, tags: ['railcar'], silhouette: true },
  { id: 'v8b_cs3_car_rail_wreck', w: 46, h: 26, ax: 23, ay: 13, tags: ['wreck'], silhouette: true },
  { id: 'v8b_cs3_car_crane', w: 46, h: 26, ax: 23, ay: 13, tags: ['railcar'], silhouette: true },
  { id: 'v8b_cs3_car_crane_wreck', w: 46, h: 26, ax: 23, ay: 13, tags: ['wreck'], silhouette: true },
  { id: 'v8b_cs3_coupler', w: 24, h: 16, ax: 12, ay: 8, tags: ['coupler'], silhouette: true },
  { id: 'v8b_cs3_coupler_snapped', w: 24, h: 16, ax: 12, ay: 8, tags: ['coupler', 'wreck'], silhouette: false },
];

/** Loads a committed `pl_sources/<id>.png` (binary alpha, pack palette) as a frame of the declared size. */
function plFrame(p: PlPart): Frame {
  const img = decodePng(readFileSync(resolve(OUT_DIR, 'pl_sources', `${p.id}.png`)));
  if (img.width !== p.w || img.height !== p.h) throw new Error(`${p.id}: pl_sources ${img.width}x${img.height} != ${p.w}x${p.h}`);
  const n = p.w * p.h;
  const rgba = new Uint8Array(img.data);
  const mat = new Int16Array(n);
  for (let i = 0; i < n; i++) mat[i] = rgba[i * 4 + 3] ? 0 : -1;
  return { w: p.w, h: p.h, rgba, mat, tone: new Int8Array(n) };
}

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

export function renderHull(v: 'A' | 'B' = 'A'): Frame {
  const f = render(hullMesh(v), HULL_SPEC, hullDecals(v));
  if (v === 'A') paintRims(f, HULL_SPEC.ax, HULL_SPEC.ay);
  cleanOrphans(f);
  return f;
}
const shadowOf = (f: Frame): Frame => silhouette(f, OUTLINE_HEX);

export function buildItems(): { items: BuildItem[]; dirSets: { base: string; count: 9; replaces: string }[] } {
  const items: BuildItem[] = [];
  const push = (id: string, frame: Frame, ax: number, ay: number, tags: string[], o: Partial<BuildItem> = {}) =>
    items.push({ id: P + id, frame, anchorX: ax, anchorY: ay, layer: L2, silhouette: true, tags: ['boss', 'boss_s3', ...tags], ...o });
  const r = (mesh: Parameters<typeof render>[0], spec: Parameters<typeof render>[1]) => { const f = render(mesh, spec); cleanOrphans(f); return f; };

  // Hull, the tall works' long-shadow silhouette, and three cumulative damage overlays (changed pixels only).
  const hull = renderHull();
  push('hull', hull, HULL_SPEC.ax, HULL_SPEC.ay, ['hull'], { replaces: 'boss_s3_hull' });
  push('tall_sil', shadowOf(render(tallMesh(hullMesh('A'), 31), { ...HULL_SPEC, castShadow: false })), HULL_SPEC.ax, HULL_SPEC.ay, ['fx', 'shadow'], { silhouette: true });
  for (const tier of [1, 2, 3] as const) {
    push(`dmg_${tier}`, paintDamage(hull, tier, HULL_SPEC.ax, HULL_SPEC.ay), HULL_SPEC.ax, HULL_SPEC.ay, ['scar'], { replaces: `boss_s3_hull_scar_${tier}`, silhouette: false });
  }

  // Furnace (core) states and the two sliding doors.
  push('core_locked', r(coreMesh('locked'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_s3_core_locked' });
  push('core_bay', r(coreMesh('bay'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_s3_core_bay' });
  push('core_exposed', r(coreMesh('exposed'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_s3_core_exposed' });
  push('door_l', r(doorMesh(-1), DOOR_SPEC_L), DOOR_SPEC_L.ax, DOOR_SPEC_L.ay, ['shutter'], { replaces: 'boss_s3_shutter_left', silhouette: false });
  push('door_r', r(doorMesh(1), DOOR_SPEC_R), DOOR_SPEC_R.ax, DOOR_SPEC_R.ay, ['shutter'], { replaces: 'boss_s3_shutter_right', silhouette: false });

  // Turrets: one 9-direction set for the forward twin cannons, one for the aft rocket racks; hood; burning pits.
  for (let d = 0; d < 9; d++) {
    push(`cannon_d${pad(d)}`, r(cannonMesh(dirRot(d)), TURRET_SPEC), TURRET_SPEC.ax, TURRET_SPEC.ay, ['turret', 'direction'], { extra: { dir: d, dirs: 9, arcDeg: 180 } });
    push(`rack_d${pad(d)}`, r(rackMesh(dirRot(d)), TURRET_SPEC), TURRET_SPEC.ax, TURRET_SPEC.ay, ['turret', 'direction'], { extra: { dir: d, dirs: 9, arcDeg: 180 } });
  }
  push('hood', r(hoodMesh(), HOOD_SPEC), HOOD_SPEC.ax, HOOD_SPEC.ay, ['hood']);
  push('pit_0', r(pitMesh(0), PIT_SPEC), PIT_SPEC.ax, PIT_SPEC.ay, ['wreck'], { replaces: 'boss_s3_turret_wreck', silhouette: false });
  push('pit_1', r(pitMesh(1), PIT_SPEC), PIT_SPEC.ax, PIT_SPEC.ay, ['wreck'], { replaces: 'boss_s3_turret_wreck_1', silhouette: false });

  // Drive wheels: 8 rolling frames per side (the legacy bogie ids resolve to left-side frames 0/2/4/6).
  for (const side of [-1, 1] as const) {
    for (let f = 0; f < DRIVE_FRAMES; f++) {
      const id = `drive_${side < 0 ? 'l' : 'r'}_${f}`;
      const leg = side < 0 && f % 2 === 0 ? { replaces: `boss_s3_bogie_${f / 2}` } : {};
      push(id, r(driveAt(side, driveMesh(side, f)), DRIVE_SPEC), DRIVE_SPEC.ax, DRIVE_SPEC.ay, ['drive'], { silhouette: true, ...leg });
    }
  }

  // The derailed, burst wreck (drawn whole as the split hulk) and its shadow silhouette.
  const wreck = render(wreckMesh(), WRECK_SPEC);
  finishWreck(wreck, WRECK_SPEC.ax, WRECK_SPEC.ay);
  cleanOrphans(wreck);
  push('wreck', wreck, WRECK_SPEC.ax, WRECK_SPEC.ay, ['hulk'], { replaces: 'boss_s3_hulk_split' });

  // W2A Boss Rig v2 parts (curated PixelLab sources, native 1×).
  for (const p of PL_PARTS) push(p.id.slice(P.length), plFrame(p), p.ax, p.ay, [...p.tags], { silhouette: p.silhouette });

  for (const [id, f, ax, ay] of fxFrames()) push(id, f, ax, ay, ['fx'], { silhouette: false });
  return {
    items,
    dirSets: [
      { base: `${P}cannon`, count: 9, replaces: 'boss_s3_turret_fl' },
      { base: `${P}cannon`, count: 9, replaces: 'boss_s3_turret_fr' },
      { base: `${P}rack`, count: 9, replaces: 'boss_s3_turret_rl' },
      { base: `${P}rack`, count: 9, replaces: 'boss_s3_turret_rr' },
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

/** The pack before its NB3 overlays, exactly as the build writes it. */
export function buildPack(): { png: Uint8Array; manifestText: string; count: number } {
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
  return { png, manifestText: `${JSON.stringify(manifest, null, 1)}\n`, count: items.length };
}

/** Playfield position of the boss origin (hover y 90; x on the centre track). */
const BX = 135, BY = 90;
/** Studies sit the boss lower so the whole machine shows (the game draws it at y 90, its stacks touching the top edge). */
const SY = 124;

// ── Evidence: states composited over the foundry floor (own art only) ────────────────────────────────────────────────
type State = 'full' | 'mid' | 'near' | 'wreck';
export function sceneOf(state: State, k: number, byId: Map<string, BuildItem>, bx = BX): Img {
  const g = floorImage(270, 360, k * 3);
  const it = (id: string) => byId.get(P + id)!;
  const put = (id: string, x: number, y: number, alpha = 1) => { const i = it(id); blit(g, i.frame, bx + x, BY + y, i.anchorX, i.anchorY, alpha); };
  const sh = (id: string, x: number, y: number, alpha: number) => { const i = it(id); shadow(g, i.frame, bx + x, BY + y, i.anchorX, i.anchorY, alpha); };
  const add = (id: string, x: number, y: number, alpha: number) => { const i = it(id); blitAdd(g, i.frame, bx + x, BY + y, i.anchorX, i.anchorY, alpha); };
  if (state === 'wreck') {
    sh('wreck', HULL_SHADOW[0] - 2, HULL_SHADOW[1] - 4, 0.55);
    put('slagpool', 6, 30);
    put('wreck', 0, 0);
    for (const [i, [x, y]] of ([[-6, 26], [20, -30], [-36, -50], [40, 40]] as const).entries()) { put(`bigfire_${(k + i) & 3}`, x, y); put(`bigsoot_${(k + i * 2) % 6}`, x + 6, y - 18); }
    return g;
  }
  const tier = state === 'full' ? 0 : state === 'mid' ? 2 : 3;
  sh('tall_sil', TALL_SHADOW[0], TALL_SHADOW[1], 0.5);
  sh('hull', HULL_SHADOW[0], HULL_SHADOW[1], 0.55);
  for (const s of [-1, 1] as const) { sh(`drive_${s < 0 ? 'l' : 'r'}_${k & 7}`, s * WHEEL_X + HULL_SHADOW[0], HULL_SHADOW[1], 0.55); put(`drive_${s < 0 ? 'l' : 'r'}_${k & 7}`, s * WHEEL_X, 0); }
  put('hull', 0, 0);
  if (tier) put(`dmg_${tier}`, 0, 0);
  const dead: readonly string[] = state === 'mid' ? ['fl', 'rr'] : state === 'near' ? TURRET_IDS : [];
  for (const id of TURRET_IDS) {
    const [sx, sy] = SOCKETS.turrets[id];
    if (dead.includes(id)) { put(`pit_${id === 'fl' || id === 'rr' ? 0 : 1}`, sx, sy); put(`fire_${(k + sx) & 3}`, sx - 1, sy + 1); }
    else put(`${id.startsWith('f') ? 'cannon' : 'rack'}_d${pad(id.endsWith('l') ? 5 : 3)}`, sx, sy);
  }
  put(state === 'near' ? 'core_exposed' : 'core_locked', 0, 0);
  for (const [vx, vy] of VENTS) add('glow_vent', vx, vy, 0.5);
  for (const [cx, cy] of CRUCIBLES) add('glow_amber', cx, cy, 0.45);
  for (const [lx, ly] of LAMPS) add('glow_lamp', lx, ly - 2, 0.6);
  for (const [x, y, s] of CHUTES) put(`pour_${k & 3}`, x + s * 2, y + 6);
  for (const [i, [sx, sy]] of STACKS.entries()) for (let j = 0; j < 3; j++) put(`${tier >= 2 ? 'bigsoot' : 'bigsmoke'}_${(k + j * 2 + i) % 6}`, sx + j * 3, sy - 4 - j * 9);
  return g;
}

function studyScene(v: 'A' | 'B'): { scene: Img; sil: Img } {
  const hull = renderHull(v);
  const scene = floorImage();
  shadow(scene, hull, BX + HULL_SHADOW[0], SY + HULL_SHADOW[1], HULL_SPEC.ax, HULL_SPEC.ay, 0.55);
  if (v === 'A') {
    for (const s of [-1, 1] as const) {
      const d = render(driveAt(s, driveMesh(s, 1)), DRIVE_SPEC);
      shadow(scene, d, BX + s * WHEEL_X + HULL_SHADOW[0], SY + HULL_SHADOW[1], DRIVE_SPEC.ax, DRIVE_SPEC.ay, 0.55);
      blit(scene, d, BX + s * WHEEL_X, SY, DRIVE_SPEC.ax, DRIVE_SPEC.ay);
    }
  }
  blit(scene, hull, BX, SY, HULL_SPEC.ax, HULL_SPEC.ay);
  for (const id of TURRET_IDS) {
    const [sx, sy] = SOCKETS.turrets[id];
    const t = render((id.startsWith('f') ? cannonMesh : rackMesh)(dirRot(id.endsWith('l') ? 5 : 3)), TURRET_SPEC);
    blit(scene, t, BX + sx, SY + sy - (v === 'B' ? 3 : 0), TURRET_SPEC.ax, TURRET_SPEC.ay);
  }
  blit(scene, render(coreMesh('locked'), CORE_SPEC), BX, SY - (v === 'B' ? 3 : 0), CORE_SPEC.ax, CORE_SPEC.ay);
  const sil = floorImage();
  shadow(sil, hull, BX, SY, HULL_SPEC.ax, HULL_SPEC.ay, 1);
  return { scene, sil };
}

if (MAIN && !process.argv.includes('--studies') && !process.argv.includes('--sheet')) {
  const { png, manifestText, count } = buildPack();
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(resolve(OUT_DIR, 'sheet.png'), png);
  writeFileSync(resolve(OUT_DIR, 'manifest.json'), manifestText);
  console.log(`${count} sprites -> ${OUT_DIR}/sheet.png`);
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

export { DAMAGE_SPOTS };
