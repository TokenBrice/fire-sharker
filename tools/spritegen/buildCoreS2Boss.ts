#!/usr/bin/env node
// tools/spritegen/buildCoreS2Boss.ts — Core Sector 2 boss pack (`boss_s2_dreadnought`, v0.8 k2): a Track L armoured
// sea fortress / monitor plus its code-painted boss-only FX frames. Writes assets/sprites/core-s2-boss/{sheet.png,manifest.json}.
//   node tools/spritegen/buildCoreS2Boss.ts                     # build the pack
//   node tools/spritegen/buildCoreS2Boss.ts --studies <dir>     # silhouette + value studies A/B over both seas
//   node tools/spritegen/buildCoreS2Boss.ts --sheet <dir>       # state contact sheets (full / mid / near / wreck)
// Deterministic: no randomness beyond a fixed integer hash.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng, writePng } from '../gfx/png.mjs';
import { render, silhouette, type Frame } from './render.ts';
import { blit, cloneImg, col, row, scale, shadow, type Img } from './units/bossC3/compose.ts';

/** Perceptual value view (Rec. 601 luma): blue water reads as dark as it looks. */
function greyscale(a: Img): Img {
  const o = cloneImg(a);
  for (let i = 0; i < a.width * a.height; i++) {
    const v = Math.round(0.299 * a.data[i * 4]! + 0.587 * a.data[i * 4 + 1]! + 0.114 * a.data[i * 4 + 2]!);
    o.data.set([v, v, v], i * 4);
  }
  return o;
}
import { WRECK_SPEC, finishWreck, paintDamage, wreckMesh } from './units/bossS2/damage.ts';
import { HULL_SHADOW, WASH, fxFrames, washFrames } from './units/bossS2/fx.ts';
import { HULL_SPEC, HULL_SPEC_B, RADAR, SECONDARIES, SOCKETS, hullDecals, hullMesh } from './units/bossS2/hull.ts';
import { PFX, cleanOrphans } from './units/bossS2/lib.ts';
import {
  BATTERY_SPEC, BATTERY_WRECK_SPEC, CORE_SPEC, RADAR_SPEC, SECONDARY_SPEC, SHUTTER_SPEC, TURRET_SPEC, TURRET_WRECK_SPEC,
  batteryDoorsMesh, batteryMesh, batteryWreckMesh, coreMesh, radarMesh, secondaryMesh, shutterMesh, turretMesh, turretWreckMesh,
} from './units/bossS2/parts.ts';
import { seaImage, type SeaKind } from './units/bossS2/sea.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, { values: ['--studies', '--sheet'] });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_DIR = resolve(ROOT, 'assets/sprites/core-s2-boss');
const GENERATOR = 'tools/spritegen v1 (core-s2-boss, k2 sea fortress)';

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
 * Boss Rig v2 parts (render-only, `v8CoreS2Overlay`): the detached burning stern pontoon (body 1, phase 3) and its sunk
 * wreck (transom north, torn bulkhead south, unrotated art = the sim's north-facing stern), the sheared bulkhead cap
 * over the split seam, and the bow torpedo-door assembly on the south transom.
 */
export const PL_PARTS: readonly PlPart[] = [
  { id: 'v8b_cs2_stern', w: 104, h: 56, ax: 52, ay: 36, tags: ['pontoon'], silhouette: true },
  { id: 'v8b_cs2_stern_wreck', w: 104, h: 56, ax: 52, ay: 36, tags: ['wreck'], silhouette: true },
  { id: 'v8b_cs2_bulkhead', w: 88, h: 24, ax: 44, ay: 12, tags: ['bulkhead'], silhouette: false },
  { id: 'v8b_cs2_bow_doors', w: 36, h: 16, ax: 18, ay: 8, tags: ['doors'], silhouette: false },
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

export function renderHull(): Frame {
  const f = render(hullMesh('A', { casters: true }), HULL_SPEC, hullDecals('A'));
  cleanOrphans(f);
  return f;
}

export function buildItems(): { items: BuildItem[]; dirSets: { base: string; count: 9; replaces: string }[] } {
  const items: BuildItem[] = [];
  const push = (id: string, frame: Frame, ax: number, ay: number, tags: string[], o: Partial<BuildItem> = {}) =>
    items.push({ id: PFX + id, frame, anchorX: ax, anchorY: ay, layer: L2, silhouette: true, tags: ['boss', 'boss_s2', ...tags], ...o });

  // Hull + three cumulative damage overlays (only the pixels that change), same frame and anchor as the hull.
  const hull = renderHull();
  push('hull', hull, HULL_SPEC.ax, HULL_SPEC.ay, ['hull'], { replaces: 'boss_s2_hull' });
  for (const tier of [1, 2, 3] as const) {
    push(`dmg_${tier}`, paintDamage(hull, tier, HULL_SPEC.ax, HULL_SPEC.ay), HULL_SPEC.ax, HULL_SPEC.ay, ['scar'], { replaces: `boss_s2_hull_scar_${tier}`, silhouette: false });
  }

  // Wash around the hull (bow wave, side wash, twin-screw and outrigger wakes): looping frames under the hull.
  washFrames(hull, HULL_SPEC.ax, HULL_SPEC.ay).forEach((f, k) =>
    push(`wash_${k}`, f, WASH.ax, WASH.ay, ['fx', 'wash'], { silhouette: false, ...(k < 4 ? { replaces: `boss_s2_wake_${k}` } : {}) }));

  // Twin main turrets: one 9-direction set shared by the four sockets.
  for (let d = 0; d < 9; d++) {
    push(`turret_d${pad(d)}`, render(turretMesh(dirRot(d)), TURRET_SPEC), TURRET_SPEC.ax, TURRET_SPEC.ay, ['turret', 'direction'], { extra: { dir: d, dirs: 9, arcDeg: 180 } });
  }
  // Missile batteries (fixed launchers) and their render-only hatch-door frames.
  const battery = render(batteryMesh(), BATTERY_SPEC);
  push('battery_l', battery, BATTERY_SPEC.ax, BATTERY_SPEC.ay, ['hardpoint'], { replaces: 'boss_s2_aa_l' });
  push('battery_r', battery, BATTERY_SPEC.ax, BATTERY_SPEC.ay, ['hardpoint'], { replaces: 'boss_s2_aa_r' });
  for (const st of [1, 2] as const) push(`doors_${st}`, render(batteryDoorsMesh(st), BATTERY_SPEC), BATTERY_SPEC.ax, BATTERY_SPEC.ay, ['doors'], { silhouette: false });
  push('battery_wreck', render(batteryWreckMesh(), BATTERY_WRECK_SPEC), BATTERY_WRECK_SPEC.ax, BATTERY_WRECK_SPEC.ay, ['wreck'], { silhouette: false });
  push('turret_wreck_0', render(turretWreckMesh(0), TURRET_WRECK_SPEC), TURRET_WRECK_SPEC.ax, TURRET_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_s2_turret_wreck', silhouette: false });
  push('turret_wreck_1', render(turretWreckMesh(1), TURRET_WRECK_SPEC), TURRET_WRECK_SPEC.ax, TURRET_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_s2_turret_wreck_1', silhouette: false });

  // Core states and shutter leaves.
  for (const st of ['locked', 'bay', 'exposed'] as const) push(`core_${st}`, render(coreMesh(st), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: `boss_s2_core_${st}` });
  push('shutter_l', render(shutterMesh(-1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_s2_shutter_left', silhouette: false });
  push('shutter_r', render(shutterMesh(1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_s2_shutter_right', silhouette: false });

  // Render-only machinery: mast radar (8 frames of a half turn), secondary mounts (9 directions, slow traverse).
  for (let f = 0; f < 8; f++) push(`radar_${f}`, render(radarMesh(f, 8), RADAR_SPEC), RADAR_SPEC.ax, RADAR_SPEC.ay, ['radar'], { silhouette: false });
  for (let d = 0; d < 9; d++) push(`sec_d${pad(d)}`, render(secondaryMesh(dirRot(d)), SECONDARY_SPEC), SECONDARY_SPEC.ax, SECONDARY_SPEC.ay, ['secondary'], { silhouette: false, extra: { dir: d, dirs: 9 } });

  // The broken, sinking wreck (drawn whole as the split hulk).
  const wreck = render(wreckMesh(), WRECK_SPEC);
  finishWreck(wreck, WRECK_SPEC.ax, WRECK_SPEC.ay);
  cleanOrphans(wreck);
  push('wreck', wreck, WRECK_SPEC.ax, WRECK_SPEC.ay, ['hulk'], { replaces: 'boss_s2_hulk_split' });

  // W2A Boss Rig v2 parts (curated PixelLab sources, native 1×).
  for (const p of PL_PARTS) push(p.id.slice(PFX.length), plFrame(p), p.ax, p.ay, [...p.tags], { silhouette: p.silhouette });

  for (const [id, f, ax, ay] of fxFrames()) push(id, f, ax, ay, ['fx'], { silhouette: false });
  const turretSets = ['fl', 'fr', 'rl', 'rr'].map((s) => ({ base: `${PFX}turret`, count: 9 as const, replaces: `boss_s2_turret_${s}` }));
  return { items, dirSets: turretSets };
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

/** Playfield position of the boss origin (hoverYFx 23,040 = 90 px). */
const BX = 135, BY = 96;

function studyScene(v: 'A' | 'B', sea: SeaKind): { scene: Img; sil: Img } {
  const spec = v === 'A' ? HULL_SPEC : HULL_SPEC_B;
  const hull = render(hullMesh(v, { casters: true }), spec, hullDecals(v));
  const scene = seaImage(sea);
  shadow(scene, hull, BX + HULL_SHADOW[0], BY + HULL_SHADOW[1], spec.ax, spec.ay, 0.55);
  blit(scene, hull, BX, BY, spec.ax, spec.ay);
  for (const [sx, sy] of SOCKETS.turrets) {
    const t = render(turretMesh(0.22 * Math.sign(sx) * (sy > 0 ? 1 : 0.5)), TURRET_SPEC);
    blit(scene, t, BX + sx, BY + sy, TURRET_SPEC.ax, TURRET_SPEC.ay);
  }
  const b = render(batteryMesh(), BATTERY_SPEC);
  for (const [sx, sy] of SOCKETS.batteries) blit(scene, b, BX + sx, BY + sy, BATTERY_SPEC.ax, BATTERY_SPEC.ay);
  const c = render(coreMesh('locked'), CORE_SPEC);
  blit(scene, c, BX + SOCKETS.core[0], BY + SOCKETS.core[1], CORE_SPEC.ax, CORE_SPEC.ay);
  const r = render(radarMesh(1, 8), RADAR_SPEC);
  blit(scene, r, BX + RADAR[0], BY + RADAR[1], RADAR_SPEC.ax, RADAR_SPEC.ay);
  if (v === 'A') for (const [sx, sy, s] of SECONDARIES) blit(scene, render(secondaryMesh(s * 0.4), SECONDARY_SPEC), BX + sx, BY + sy, 13, 13);
  const silScene = seaImage(sea);
  shadow(silScene, silhouette(hull), BX, BY, spec.ax, spec.ay, 1);
  return { scene, sil: silScene };
}

const flag = (k: string) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1]! : null; };

if (MAIN && flag('--studies')) {
  const out = flag('--studies')!;
  mkdirSync(out, { recursive: true });
  const crop = (im: Img) => { const o = { width: 270, height: 200, data: im.data.slice(0, 270 * 200 * 4) }; return o; };
  const rows = (['legacy', 'woven'] as const).map((sea) => {
    const a = studyScene('A', sea), b = studyScene('B', sea);
    return row([crop(a.sil), crop(a.scene), crop(greyscale(a.scene)), crop(b.sil), crop(b.scene), crop(greyscale(b.scene))], 6);
  });
  writePng(`${out}/studies-A-B-1x.png`, col(rows, 6));
  const a = studyScene('A', 'legacy'), b = studyScene('B', 'legacy');
  writePng(`${out}/studies-A-B-3x.png`, scale(row([crop(a.scene), crop(b.scene)], 4), 3));
  console.log('studies ->', out);
} else if (MAIN && !flag('--sheet')) {
  const { png, manifestText, count } = buildPack();
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(resolve(OUT_DIR, 'sheet.png'), png);
  writeFileSync(resolve(OUT_DIR, 'manifest.json'), manifestText);
  console.log(`${count} sprites -> ${OUT_DIR}/sheet.png`);
}

// ── Evidence: contact sheet of states composited over both seas (own art only) ────────────────────────────────────
function sceneOf(state: 'full' | 'mid' | 'near' | 'wreck', k: number, byId: Map<string, BuildItem>, sea: SeaKind): Img {
  const img = seaImage(sea, 270, 260, k * 2);
  const put = (id: string, x: number, y: number, alpha = 1) => { const it = byId.get(PFX + id)!; blit(img, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, alpha); };
  const sh = (id: string, x: number, y: number, a: number) => { const it = byId.get(PFX + id)!; shadow(img, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, a); };
  if (state === 'wreck') {
    for (const [i, [x, y]] of ([[-60, -10], [50, 20], [-20, 40], [30, -40], [0, 70], [-80, 30]] as const).entries()) put(`oil_${i % 3}`, x, y, 0.62);
    sh('wreck', HULL_SHADOW[0] - 4, HULL_SHADOW[1] - 5, 0.5);
    put('wreck', 0, 0);
    for (const [i, [x, y]] of ([[-8, 2], [20, -6], [-40, -14]] as const).entries()) { put(`bigfire_${(k + i) & 3}`, x, y); put(`bigsoot_${(k + i * 2) % 6}`, x + 6, y - 18); }
    return img;
  }
  const tier = state === 'full' ? 0 : state === 'mid' ? 2 : 3;
  put(`wash_${k % WASH.frames}`, 0, 0);
  if (tier >= 2) { put('oil_0', 10, 80, 0.62); put('oil_1', -26, 120, 0.62); put('debris_0', 40, 90); put('debris_3', -30, 110); }
  sh('hull', HULL_SHADOW[0], HULL_SHADOW[1], 0.55);
  put('hull', 0, 0);
  if (tier) put(`dmg_${tier}`, 0, 0);
  const dead = state === 'mid' ? [0, 3] : state === 'near' ? [0, 1, 2, 3] : [];
  SOCKETS.turrets.forEach(([sx, sy], i) => {
    if (dead.includes(i)) { put(`turret_wreck_${i & 1}`, sx, sy); put(`fire_${(k + i) & 3}`, sx - 2, sy + 2); put(`soot_${(k + i) % 6}`, sx + 4, sy - 10); }
    else put(`turret_d${pad(sx < 0 ? 5 : 3)}`, sx, sy);
  });
  for (const [i, [sx, sy]] of SOCKETS.batteries.entries()) {
    if (state === 'near') put('battery_wreck', sx, sy);
    else { put(`battery_${i ? 'r' : 'l'}`, sx, sy); if (i === 0 && state === 'full') put('doors_2', sx, sy); }
  }
  put(state === 'near' ? 'core_exposed' : 'core_locked', SOCKETS.core[0], SOCKETS.core[1]);
  put(`radar_${k % 8}`, RADAR[0], RADAR[1]);
  for (const [sx, sy, s] of SECONDARIES) put(`sec_d${pad(s < 0 ? 3 : 5)}`, sx, sy);
  return img;
}

if (MAIN && flag('--sheet')) {
  const out = flag('--sheet')!;
  mkdirSync(out, { recursive: true });
  const { items } = buildItems();
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const sea of ['legacy', 'woven'] as const) {
    const scenes = (['full', 'mid', 'near', 'wreck'] as const).map((s) => sceneOf(s, 0, byId, sea));
    writePng(`${out}/states-${sea}-1x.png`, row(scenes, 4));
    writePng(`${out}/full-${sea}-3x.png`, scale(scenes[0]!, 3));
    if (sea === 'legacy') {
      writePng(`${out}/near-3x.png`, scale(scenes[2]!, 3));
      writePng(`${out}/wreck-3x.png`, scale(scenes[3]!, 3));
      writePng(`${out}/wash-frames-1x.png`, row([0, 2, 4, 6].map((k) => sceneOf('full', k, byId, sea)), 4));
    }
  }
  console.log('sheet ->', out);
}
