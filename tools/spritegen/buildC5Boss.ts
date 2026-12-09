#!/usr/bin/env node
// tools/spritegen/buildC5Boss.ts — Classic Stage 5 boss pack (`boss_c5_hover_tank`, v0.8 wave 3 b5): Track L armoured
// hovercraft fortress plus its code-painted boss-only FX frames. Writes assets/sprites/c5-boss/{sheet.png,manifest.json}.
//   node tools/spritegen/buildC5Boss.ts                     # build the pack
//   node tools/spritegen/buildC5Boss.ts --studies <dir>     # silhouette + value studies A/B over the olive ground
//   node tools/spritegen/buildC5Boss.ts --sheet <dir>       # contact sheets (full / mid / near / wreck)
// Deterministic: no randomness beyond a fixed integer hash.

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, writePng } from '../gfx/png.mjs';
import { render, silhouette, type Frame } from './render.ts';
import { blit, blitAdd, greyscale, row, scale, shadow, type Img } from './units/bossC3/compose.ts';
import { DAMAGE_SPOTS, WRECK_SPEC, finishWreck, paintDamage, wreckMesh } from './units/bossC5/damage.ts';
import { DUST, FAN_FRAMES, SHADOW_ANCHOR, dustFrames, fanFrame, fxFrames, shadowFrame } from './units/bossC5/fx.ts';
import { groundImage } from './units/bossC5/ground.ts';
import { FANS, HOVER_SHADOW, HULL_SPEC, HULL_SPEC_B, SECONDARIES, SOCKETS, finishHoverHull, hullDecals, hullMesh } from './units/bossC5/hull.ts';
import { cleanOrphans, dirRot } from './units/bossC5/lib.ts';
import {
  CORE_SPEC, POD_SPEC, POD_WRECK_SPEC, SECONDARY_SPEC, SHUTTER_SPEC,
  coreMesh, podMesh, podWreckMesh, secondaryMesh, shutterMesh,
} from './units/bossC5/parts.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_DIR = resolve(ROOT, 'assets/sprites/c5-boss');
const GENERATOR = 'tools/spritegen v1 (c5-boss, b5 hover fortress)';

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
/** Ground shadow: penumbra grows the footprint by this much around the dark core. */
export const SHADOW_GROW = 4;

export function renderHull(): Frame {
  const f = render(hullMesh('A'), HULL_SPEC, hullDecals('A'));
  finishHoverHull(f, HULL_SPEC.ax, HULL_SPEC.ay);
  cleanOrphans(f);
  return f;
}

export function buildItems(): { items: BuildItem[]; dirSets: { base: string; count: 9; replaces: string }[] } {
  const items: BuildItem[] = [];
  const push = (id: string, frame: Frame, ax: number, ay: number, tags: string[], o: Partial<BuildItem> = {}) =>
    items.push({ id, frame, anchorX: ax, anchorY: ay, layer: L2, silhouette: true, tags: ['boss', 'boss_c5', ...tags], ...o });

  // Hull + three cumulative damage overlays (only the pixels that change), same frame and anchor as the hull.
  const hull = renderHull();
  push('v8b_c5_hull', hull, HULL_SPEC.ax, HULL_SPEC.ay, ['hull'], { replaces: 'boss_c5_hull' });
  for (const tier of [1, 2, 3] as const) {
    push(`v8b_c5_dmg_${tier}`, paintDamage(hull, tier, HULL_SPEC.ax, HULL_SPEC.ay), HULL_SPEC.ax, HULL_SPEC.ay, ['scar'], { replaces: `boss_c5_hull_scar_${tier}`, silhouette: false });
  }

  // Ground shadow (dark core + soft penumbra), dust ring frames, fan blades.
  const [sax, say] = SHADOW_ANCHOR(0);
  push('v8b_c5_shadow', shadowFrame(0), sax, say, ['fx', 'shadow']);
  const [pax, pay] = SHADOW_ANCHOR(SHADOW_GROW);
  push('v8b_c5_shadow_soft', shadowFrame(SHADOW_GROW), pax, pay, ['fx', 'shadow']);
  dustFrames().forEach((f, k) => push(`v8b_c5_dust_${k}`, f, DUST.ax, DUST.ay, ['fx', 'dust'], { silhouette: false, ...(k < 2 ? { replaces: `boss_c5_thruster_${k}` } : {}) }));
  for (let k = 0; k < FAN_FRAMES; k++) {
    const f = fanFrame(k, FANS.A[0]![2] - 2.6);
    push(`v8b_c5_fan_${k}`, f, f.w >> 1, f.h >> 1, ['fx', 'fan'], { silhouette: false, ...(k < 3 ? { replaces: `boss_c5_turbine_thruster_${k}` } : {}) });
  }

  // Shield pods: one 9-direction set per side (launcher traverses toward the player; the renderer adds recoil).
  for (const [side, tag] of [[-1, 'l'], [1, 'r']] as const) {
    for (let d = 0; d < 9; d++) {
      push(`v8b_c5_pod${tag}_d${pad(d)}`, render(podMesh(side, dirRot(d)), POD_SPEC), POD_SPEC.ax, POD_SPEC.ay, ['pod', 'direction'], { extra: { dir: d, dirs: 9, arcDeg: 180 } });
    }
  }
  push('v8b_c5_pod_wreck_0', render(podWreckMesh(0), POD_WRECK_SPEC), POD_WRECK_SPEC.ax, POD_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_c5_turret_wreck', silhouette: false });
  push('v8b_c5_pod_wreck_1', render(podWreckMesh(1), POD_WRECK_SPEC), POD_WRECK_SPEC.ax, POD_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_c5_turret_wreck_1', silhouette: false });

  // Core: the heavy turret, its roof hatch locked / opening / open, and the two sliding hatch leaves.
  push('v8b_c5_core_locked', render(coreMesh('locked'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_c5_core_locked' });
  push('v8b_c5_core_bay', render(coreMesh('bay'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_c5_core_bay' });
  push('v8b_c5_core_exposed', render(coreMesh('exposed'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_c5_core_exposed' });
  push('v8b_c5_shutter_l', render(shutterMesh(-1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_c5_shutter_left', silhouette: false });
  push('v8b_c5_shutter_r', render(shutterMesh(1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_c5_shutter_right', silhouette: false });

  // Render-only secondary mounts (9 directions, slow traverse).
  for (let d = 0; d < 9; d++) push(`v8b_c5_sec_d${pad(d)}`, render(secondaryMesh(dirRot(d)), SECONDARY_SPEC), SECONDARY_SPEC.ax, SECONDARY_SPEC.ay, ['secondary'], { silhouette: false, extra: { dir: d, dirs: 9 } });

  // The wreck: dropped onto its deflated skirt and broken (drawn whole as the split hulk).
  const wreck = render(wreckMesh(), WRECK_SPEC);
  finishWreck(wreck, WRECK_SPEC.ax, WRECK_SPEC.ay);
  cleanOrphans(wreck);
  push('v8b_c5_wreck', wreck, WRECK_SPEC.ax, WRECK_SPEC.ay, ['hulk'], { replaces: 'boss_c5_hulk_split' });

  for (const [id, f, ax, ay] of fxFrames()) push(id, f, ax, ay, ['fx'], { silhouette: false });
  return {
    items,
    dirSets: [
      { base: 'v8b_c5_podl', count: 9, replaces: 'boss_c5_pod_l' },
      { base: 'v8b_c5_podr', count: 9, replaces: 'boss_c5_pod_r' },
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

/** Playfield position of the boss origin (hoverYPx 96). */
const BX = 135, BY = 96;

function studyScene(v: 'A' | 'B'): { scene: Img; sil: Img } {
  const spec = v === 'A' ? HULL_SPEC : HULL_SPEC_B;
  const hull = render(hullMesh(v), spec, hullDecals(v));
  const scene = groundImage();
  shadow(scene, hull, BX + HOVER_SHADOW[0], BY + HOVER_SHADOW[1], spec.ax, spec.ay, 0.6);
  blit(scene, hull, BX, BY, spec.ax, spec.ay);
  for (const [i, [sx, sy]] of SOCKETS.pods.entries()) {
    const p = render(podMesh(i ? 1 : -1, 0), POD_SPEC);
    blit(scene, p, BX + sx, BY + sy, POD_SPEC.ax, POD_SPEC.ay);
  }
  const c = render(coreMesh('locked'), CORE_SPEC);
  blit(scene, c, BX + SOCKETS.core[0], BY + SOCKETS.core[1], CORE_SPEC.ax, CORE_SPEC.ay);
  for (const [fx, fy] of FANS[v]) { const f = fanFrame(0, FANS[v][0]![2] - 2.6); blit(scene, f, BX + fx, BY + fy, f.w >> 1, f.h >> 1); }
  const silScene = groundImage();
  shadow(silScene, silhouette(hull), BX, BY, spec.ax, spec.ay, 1);
  return { scene, sil: silScene };
}

if (import.meta.url === `file://${process.argv[1]}` && !process.argv.includes('--studies') && !process.argv.includes('--sheet')) {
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

if (import.meta.url === `file://${process.argv[1]}` && process.argv.includes('--studies')) {
  const out = process.argv[process.argv.indexOf('--studies') + 1]!;
  const a = studyScene('A'), b = studyScene('B');
  writePng(`${out}/studies-A-B-1x.png`, row([a.sil, a.scene, greyscale(a.scene), b.sil, b.scene, greyscale(b.scene)], 6));
  writePng(`${out}/studies-A-B-2x.png`, scale(row([a.scene, greyscale(a.scene), b.scene, greyscale(b.scene)], 6), 2));
  console.log('studies ->', out);
}

// ── Evidence: contact sheet of states composited over the olive ground (own art only) ────────────────────────────
function sceneOf(state: 'full' | 'mid' | 'near' | 'wreck', k: number, byId: Map<string, BuildItem>, slide = 0): Img {
  const g = groundImage(270, 360, k * 2);
  const put = (id: string, x: number, y: number, alpha = 1) => { const it = byId.get(id)!; blit(g, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, alpha); };
  const add = (id: string, x: number, y: number, alpha: number) => { const it = byId.get(id)!; blitAdd(g, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, alpha); };
  const sh = (id: string, x: number, y: number, a: number) => { const it = byId.get(id)!; shadow(g, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, a); };
  if (state === 'wreck') {
    put('v8b_c5_scorch_1', -30, 20); put('v8b_c5_scorch_0', 40, -20);
    sh('v8b_c5_wreck', 3, 4, 0.5);
    put('v8b_c5_wreck', 0, 0);
    for (const [i, [x, y]] of ([[-6, 4], [24, -18], [-40, -30], [44, 30]] as const).entries()) { put(`v8b_c5_bigfire_${(k + i) & 3}`, x, y); put(`v8b_c5_bigsoot_${(k + i * 2) % 6}`, x + 6, y - 18); }
    return g;
  }
  const tier = state === 'full' ? 0 : state === 'mid' ? 2 : 3;
  const bob = tier >= 3 ? 0 : (k & 2) ? 1 : 0;
  const [dx, dy] = tier >= 3 ? [12, 15] : [HOVER_SHADOW[0] + bob, HOVER_SHADOW[1] + bob];
  sh('v8b_c5_shadow_soft', dx, dy, 0.31);
  sh('v8b_c5_shadow', dx, dy, 0.43);
  put(`v8b_c5_dust_${k % 8}`, 0, 0, 0.64);
  put('v8b_c5_hull', 0, 0);
  if (tier) put(`v8b_c5_dmg_${tier}`, 0, 0);
  for (const [i, [fx, fy]] of FANS.A.entries()) {
    const stalled = tier >= 2 && i === 0;
    put(`v8b_c5_fan_${stalled ? 2 : (k + i * 3) % FAN_FRAMES}`, fx, fy);
  }
  for (const [x, y, s] of SECONDARIES) put(`v8b_c5_sec_d${pad(s < 0 ? 3 : 5)}`, x, y);
  const dead = state === 'mid' ? [0] : state === 'near' ? [0, 1] : [];
  SOCKETS.pods.forEach(([sx, sy], i) => {
    if (dead.includes(i)) { put(`v8b_c5_pod_wreck_${i}`, sx, sy); put(`v8b_c5_fire_${(k + i) & 3}`, sx - 2, sy + 2); }
    else put(`v8b_c5_pod${i ? 'r' : 'l'}_d${pad(i ? 3 : 5)}`, sx + (i ? slide : -slide), sy);
  });
  put(state === 'near' ? 'v8b_c5_core_exposed' : 'v8b_c5_core_locked', SOCKETS.core[0], SOCKETS.core[1]);
  if (state === 'near') add('v8b_c5_glow_core', 0, 2, 0.35);
  for (const [i, [x, y, r, t]] of DAMAGE_SPOTS.entries()) {
    if (t > tier) continue;
    if (t === 3) put(`v8b_c5_${r >= 7 ? 'bigfire' : 'fire'}_${(k + i) & 3}`, x, y);
    if (t >= 2) put(`v8b_c5_soot_${(k + i) % 6}`, x + 3, y - 6);
  }
  return g;
}

if (import.meta.url === `file://${process.argv[1]}` && process.argv.includes('--sheet')) {
  const out = process.argv[process.argv.indexOf('--sheet') + 1]!;
  const { items } = buildItems();
  const byId = new Map(items.map((i) => [i.id, i]));
  const scenes = (['full', 'mid', 'near', 'wreck'] as const).map((s) => sceneOf(s, 0, byId));
  writePng(`${out}/states-1x.png`, row([sceneOf('full', 0, byId, 28), ...scenes], 4));
  writePng(`${out}/full-3x.png`, scale(scenes[0]!, 3));
  writePng(`${out}/near-3x.png`, scale(scenes[2]!, 3));
  writePng(`${out}/wreck-3x.png`, scale(scenes[3]!, 3));
  writePng(`${out}/dust-frames-1x.png`, row([0, 2, 4, 6].map((k) => sceneOf('full', k, byId)), 4));
  console.log('sheet ->', out);
}
