#!/usr/bin/env node
// tools/spritegen/buildC3Boss.ts — Classic Stage 3 boss pack (`boss_c3_battleship`, v0.8 b3): Track L dreadnought plus
// its code-painted boss-only FX frames. Writes assets/sprites/c3-boss/{sheet.png,manifest.json}.
//   node tools/spritegen/buildC3Boss.ts                     # build the pack
//   node tools/spritegen/buildC3Boss.ts --studies <dir>     # silhouette + value studies A/B over the dark sea
// Deterministic: no randomness beyond a fixed integer hash.

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, writePng } from '../gfx/png.mjs';
import { render, silhouette, type Frame } from './render.ts';
import { blit, greyscale, row, scale, shadow, type Img } from './units/bossC3/compose.ts';
import { WRECK_SPEC, finishWreck, paintDamage, wreckMesh } from './units/bossC3/damage.ts';
import { WASH, fxFrames, washFrames } from './units/bossC3/fx.ts';
import { HULL_SPEC, HULL_SPEC_B, SOCKETS, bootStripe, hullDecals, hullMesh } from './units/bossC3/hull.ts';
import { cleanOrphans } from './units/bossC3/lib.ts';
import {
  CORE_SPEC, HATCH_SPEC, RADAR_SPEC, SECONDARY_SPEC, SHUTTER_SPEC, TURRET_SPEC, TURRET_WRECK_SPEC,
  coreMesh, hatchMesh, radarMesh, secondaryMesh, shutterMesh, turretMesh, turretWreckMesh,
} from './units/bossC3/parts.ts';
import { seaImage } from './units/bossC3/sea.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, { values: ['--studies', '--study-a', '--sheet'] });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_DIR = resolve(ROOT, 'assets/sprites/c3-boss');
const GENERATOR = 'tools/spritegen v1 (c3-boss, b3 dreadnought)';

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
  bootStripe(f); // f5: red boot topping all round, readable on the dark Stage 3 sea
  return f;
}

export function buildItems(): { items: BuildItem[]; dirSets: { base: string; count: 9; replaces: string }[] } {
  const items: BuildItem[] = [];
  const push = (id: string, frame: Frame, ax: number, ay: number, tags: string[], o: Partial<BuildItem> = {}) =>
    items.push({ id, frame, anchorX: ax, anchorY: ay, layer: L2, silhouette: true, tags: ['boss', 'boss_c3', ...tags], ...o });

  // Hull + three cumulative damage overlays (only the pixels that change), same frame and anchor as the hull.
  const hull = renderHull();
  push('v8b_c3_hull', hull, HULL_SPEC.ax, HULL_SPEC.ay, ['hull'], { replaces: 'boss_c3_hull' });
  for (const tier of [1, 2, 3] as const) {
    push(`v8b_c3_dmg_${tier}`, paintDamage(hull, tier, HULL_SPEC.ax, HULL_SPEC.ay), HULL_SPEC.ax, HULL_SPEC.ay, ['scar'], { replaces: `boss_c3_hull_scar_${tier}`, silhouette: false });
  }

  // Wash around the hull (bow wave, side wash, stern wake): 8 looping frames drawn under the hull by the overlay.
  washFrames(hull, HULL_SPEC.ax, HULL_SPEC.ay).forEach((f, k) =>
    push(`v8b_c3_wash_${k}`, f, WASH.ax, WASH.ay, ['fx', 'wash'], { silhouette: false, ...(k < 2 ? { replaces: `boss_c3_wake_${k}` } : {}) }));

  // Main turrets: one 9-direction set shared by the four sockets.
  for (let d = 0; d < 9; d++) {
    push(`v8b_c3_turret_d${pad(d)}`, render(turretMesh(dirRot(d)), TURRET_SPEC), TURRET_SPEC.ax, TURRET_SPEC.ay, ['turret', 'direction'], { extra: { dir: d, dirs: 9, arcDeg: 180 } });
  }
  push('v8b_c3_hatch', render(hatchMesh(), HATCH_SPEC), HATCH_SPEC.ax, HATCH_SPEC.ay, ['hardpoint'], { replaces: 'boss_c3_hatch' });
  push('v8b_c3_turret_wreck_0', render(turretWreckMesh(0), TURRET_WRECK_SPEC), TURRET_WRECK_SPEC.ax, TURRET_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_c3_turret_wreck', silhouette: false });
  push('v8b_c3_turret_wreck_1', render(turretWreckMesh(1), TURRET_WRECK_SPEC), TURRET_WRECK_SPEC.ax, TURRET_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_c3_turret_wreck_1', silhouette: false });

  // Core states and shutter leaves.
  push('v8b_c3_core_locked', render(coreMesh('locked'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_c3_core_locked' });
  push('v8b_c3_core_bay', render(coreMesh('bay'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_c3_core_bay' });
  push('v8b_c3_core_exposed', render(coreMesh('exposed'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_c3_core_exposed' });
  push('v8b_c3_shutter_l', render(shutterMesh(-1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_c3_shutter_left', silhouette: false });
  push('v8b_c3_shutter_r', render(shutterMesh(1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_c3_shutter_right', silhouette: false });

  // Render-only machinery: masthead radar (8 frames of a half turn), secondary mounts (9 directions, slow traverse).
  for (let f = 0; f < 8; f++) push(`v8b_c3_radar_${f}`, render(radarMesh(f, 8), RADAR_SPEC), RADAR_SPEC.ax, RADAR_SPEC.ay, ['radar'], { silhouette: f === 0 });
  for (let d = 0; d < 9; d++) push(`v8b_c3_sec_d${pad(d)}`, render(secondaryMesh(dirRot(d)), SECONDARY_SPEC), SECONDARY_SPEC.ax, SECONDARY_SPEC.ay, ['secondary'], { silhouette: false, extra: { dir: d, dirs: 9 } });

  // The broken, sinking wreck (drawn whole as the split hulk).
  const wreck = render(wreckMesh(), WRECK_SPEC);
  finishWreck(wreck, WRECK_SPEC.ax, WRECK_SPEC.ay);
  cleanOrphans(wreck);
  push('v8b_c3_wreck', wreck, WRECK_SPEC.ax, WRECK_SPEC.ay, ['hulk'], { replaces: 'boss_c3_hulk_split' });

  for (const [id, f, ax, ay] of fxFrames()) push(id, f, ax, ay, ['fx'], { silhouette: false });
  return {
    items,
    dirSets: [
      { base: 'v8b_c3_turret', count: 9, replaces: 'boss_c3_flak_l' },
      { base: 'v8b_c3_turret', count: 9, replaces: 'boss_c3_flak_r' },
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

/** Playfield position of the boss origin (hoverYPx 112). */
const BX = 135, BY = 112;

function studyScene(v: 'A' | 'B'): { scene: Img; sil: Img } {
  const spec = v === 'A' ? HULL_SPEC : HULL_SPEC_B;
  const hull = render(hullMesh(v, { casters: true }), spec, hullDecals(v));
  const sea = seaImage();
  const scene = sea;
  shadow(scene, hull, BX + 9, BY + 11, spec.ax, spec.ay, 0.55);
  blit(scene, hull, BX, BY, spec.ax, spec.ay);
  const fl = v === 'A' ? 1 : -1;
  for (const [sx, sy] of SOCKETS.turrets) {
    const rot = 0.25 * Math.sign(sx);
    const t = render(turretMesh(rot), TURRET_SPEC);
    blit(scene, t, BX + sx, BY + sy * fl, TURRET_SPEC.ax, TURRET_SPEC.ay);
  }
  const h = render(hatchMesh(), HATCH_SPEC);
  blit(scene, h, BX + SOCKETS.hatch[0], BY + SOCKETS.hatch[1] * fl, HATCH_SPEC.ax, HATCH_SPEC.ay);
  const c = render(coreMesh('locked'), CORE_SPEC);
  blit(scene, c, BX + SOCKETS.core[0], BY + SOCKETS.core[1] * fl, CORE_SPEC.ax, CORE_SPEC.ay);
  const silScene = seaImage();
  shadow(silScene, silhouette(hull), BX, BY, spec.ax, spec.ay, 1);
  return { scene, sil: silScene };
}

if (MAIN && !process.argv.includes('--studies') && !process.argv.includes('--study-a')) {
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

if (MAIN) {
  const si = process.argv.indexOf('--studies');
  if (si >= 0) {
    const out = process.argv[si + 1]!;
    const a = studyScene('A'), b = studyScene('B');
    const board = row([a.sil, a.scene, greyscale(a.scene), b.sil, b.scene, greyscale(b.scene)], 6);
    writePng(`${out}/studies-A-B-1x.png`, board);
    writePng(`${out}/studies-A-B-2x.png`, scale(row([a.scene, greyscale(a.scene), b.scene, greyscale(b.scene)], 6), 2));
    console.log('studies ->', out);
  }
}
if (MAIN && process.argv.includes('--study-a')) {
  const out = process.argv[process.argv.indexOf('--study-a') + 1]!;
  const a = studyScene('A');
  writePng(`${out}/A-3x.png`, scale(a.scene, 3));
  writePng(`${out}/A-1x.png`, row([a.scene, greyscale(a.scene)], 4));
}

// ── Evidence: contact sheet of states composited over the dark sea (own art only) ─────────────────────────────────
function sceneOf(state: 'full' | 'mid' | 'near' | 'wreck', k: number, byId: Map<string, BuildItem>): Img {
  const sea = seaImage(270, 360, k & 3, k * 2);
  const put = (id: string, x: number, y: number, alpha = 1) => { const it = byId.get(id)!; blit(sea, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, alpha); };
  const sh = (id: string, x: number, y: number, a: number) => { const it = byId.get(id)!; shadow(sea, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, a); };
  if (state === 'wreck') {
    for (const [i, [x, y]] of ([[-40, -20], [36, 30], [-24, 70], [30, -70], [0, 110], [-56, 40]] as const).entries()) put(`v8b_c3_oil_${i % 3}`, x, y, 0.62);
    sh('v8b_c3_wreck', 3, 4, 0.5);
    put('v8b_c3_wreck', 0, 0);
    for (const [i, [x, y]] of ([[-8, 2], [14, 10], [-30, -40]] as const).entries()) { put(`v8b_c3_bigfire_${(k + i) & 3}`, x, y); put(`v8b_c3_bigsoot_${(k + i * 2) % 6}`, x + 6, y - 18); }
    return sea;
  }
  const tier = state === 'full' ? 0 : state === 'mid' ? 2 : 3;
  put(`v8b_c3_wash_${k % 8}`, 0, 0);
  if (tier >= 2) { put('v8b_c3_oil_0', 10, 150, 0.62); put('v8b_c3_oil_1', -16, 210, 0.62); put('v8b_c3_debris_0', 40, 170); put('v8b_c3_debris_3', -30, 186); }
  sh('v8b_c3_hull', 10, 12, 0.55);
  put('v8b_c3_hull', 0, 0);
  if (tier) put(`v8b_c3_dmg_${tier}`, 0, 0);
  const dead = state === 'mid' ? [0, 3] : state === 'near' ? [0, 1, 2, 3] : [];
  SOCKETS.turrets.forEach(([sx, sy], i) => {
    if (dead.includes(i)) { put(`v8b_c3_turret_wreck_${i & 1}`, sx, sy); put(`v8b_c3_fire_${(k + i) & 3}`, sx - 2, sy + 2); put(`v8b_c3_soot_${(k + i) % 6}`, sx + 4, sy - 10); }
    else put(`v8b_c3_turret_d${pad(sx < 0 ? 5 : 3)}`, sx, sy);
  });
  if (state === 'near') put('v8b_c3_turret_wreck_0', SOCKETS.hatch[0], SOCKETS.hatch[1]); else put('v8b_c3_hatch', SOCKETS.hatch[0], SOCKETS.hatch[1]);
  put(state === 'near' ? 'v8b_c3_core_exposed' : 'v8b_c3_core_locked', SOCKETS.core[0], SOCKETS.core[1]);
  put(`v8b_c3_radar_${k % 8}`, 0, -34);
  for (let i = 0; i < 3; i++) put(`v8b_c3_smoke_${(k + i * 2) % 6}`, 3 + i * 3, 30 + i * 9);
  return sea;
}

if (MAIN && process.argv.includes('--sheet')) {
  const out = process.argv[process.argv.indexOf('--sheet') + 1]!;
  const { items } = buildItems();
  const byId = new Map(items.map((i) => [i.id, i]));
  const scenes = (['full', 'mid', 'near', 'wreck'] as const).map((s) => sceneOf(s, 0, byId));
  writePng(`${out}/states-1x.png`, row(scenes, 4));
  writePng(`${out}/full-3x.png`, scale(scenes[0]!, 3));
  writePng(`${out}/near-3x.png`, scale(scenes[2]!, 3));
  writePng(`${out}/wreck-3x.png`, scale(scenes[3]!, 3));
  writePng(`${out}/wash-frames-1x.png`, row([0, 2, 4, 6].map((k) => sceneOf('full', k, byId)), 4));
  console.log('sheet ->', out);
}
