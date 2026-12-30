#!/usr/bin/env node
// tools/spritegen/buildC8Boss.ts — Classic Stage 8 boss pack (`boss_c8_carrier`, v0.8 b8): Track L fleet carrier plus
// its code-painted boss-only FX frames. Writes assets/sprites/c8-boss/{sheet.png,manifest.json}.
//   node tools/spritegen/buildC8Boss.ts                     # build the pack
//   node tools/spritegen/buildC8Boss.ts --studies <dir>     # silhouette + value studies A/B over the dark sea
//   node tools/spritegen/buildC8Boss.ts --sheet <dir>       # contact sheets of every state over the dark sea
// Deterministic: no randomness beyond a fixed integer hash.

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, writePng } from '../gfx/png.mjs';
import { RAMPS, render, silhouette, type Frame } from './render.ts';
import { blit, greyscale, row, scale, shadow, type Img } from './units/bossC3/compose.ts';
import { cleanOrphans } from './units/bossC3/lib.ts';
import { seaImage } from './units/bossC8/sea.ts';
import { WRECK_SPEC, finishWreck, paintDamage, wreckMesh } from './units/bossC8/damage.ts';
import { HULL_SHADOW, WASH, fxFrames, washFrames } from './units/bossC8/fx.ts';
import { HULL_SPEC, SOCKETS, finishCarrierDeck, hullDecals, hullMesh, type Variant } from './units/bossC8/hull.ts';
import {
  CORE_SPEC, LIFT_SPEC, LIFT_WRECK_SPEC, PIT_DEPTHS, PIT_SPEC, RADAR_SPEC, SHUTTER_SPEC,
  coreDecals, coreMesh, liftDecals, liftMesh, liftPitMesh, liftRing, liftWreckMesh, radarMesh, shutterDecals, shutterMesh,
} from './units/bossC8/parts.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, { values: ['--studies', '--sheet'] });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_DIR = resolve(ROOT, 'assets/sprites/c8-boss');
const GENERATOR = 'tools/spritegen v1 (c8-boss, b8 fleet carrier)';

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

export function renderHull(v: Variant = 'A'): Frame {
  const f = render(hullMesh(v, { casters: true }), HULL_SPEC, hullDecals(v));
  finishCarrierDeck(f, HULL_SPEC.ax, HULL_SPEC.ay, v);
  return f;
}
const renderLift = (rot: number): Frame => render(liftMesh(rot), LIFT_SPEC, liftDecals());

export function buildItems(): { items: BuildItem[]; dirSets: { base: string; count: 9; replaces: string }[] } {
  const items: BuildItem[] = [];
  const push = (id: string, frame: Frame, ax: number, ay: number, tags: string[], o: Partial<BuildItem> = {}) =>
    items.push({ id, frame, anchorX: ax, anchorY: ay, layer: L2, silhouette: true, tags: ['boss', 'boss_c8', ...tags], ...o });

  // Hull + three cumulative damage overlays (only the pixels that change), same frame and anchor as the hull.
  const hull = renderHull();
  cleanOrphans(hull);
  push('v8b_c8_hull', hull, HULL_SPEC.ax, HULL_SPEC.ay, ['hull'], { replaces: 'boss_c8_hull' });
  for (const tier of [1, 2, 3] as const) {
    push(`v8b_c8_dmg_${tier}`, paintDamage(hull, tier, HULL_SPEC.ax, HULL_SPEC.ay), HULL_SPEC.ax, HULL_SPEC.ay, ['scar'], { replaces: `boss_c8_hull_scar_${tier}`, silhouette: false });
  }

  // Wash around the hull (bow wave, side wash, long stern wake): looping frames drawn under the hull by the overlay.
  washFrames(hull, HULL_SPEC.ax, HULL_SPEC.ay).forEach((f, k) =>
    push(`v8b_c8_wash_${k}`, f, WASH.ax, WASH.ay, ['fx', 'wash'], { silhouette: false, ...(k < 2 ? { replaces: `boss_c8_wake_${k}` } : {}) }));

  // Elevators: raised (one 9-direction set, only the AA battery turns), lowered pits, collapsed wrecks.
  for (let d = 0; d < 9; d++) {
    push(`v8b_c8_lift_d${pad(d)}`, renderLift(dirRot(d)), LIFT_SPEC.ax, LIFT_SPEC.ay, ['turret', 'direction'], { extra: { dir: d, dirs: 9, arcDeg: 180 } });
  }
  PIT_DEPTHS.forEach((depth, k) => push(`v8b_c8_pit_${k}`, render(liftPitMesh(depth), PIT_SPEC, [liftRing()]), PIT_SPEC.ax, PIT_SPEC.ay, ['pit'], { silhouette: false }));
  push('v8b_c8_lift_wreck_0', render(liftWreckMesh(0), LIFT_WRECK_SPEC, [liftRing()]), LIFT_WRECK_SPEC.ax, LIFT_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_c8_turret_wreck', silhouette: false });
  push('v8b_c8_lift_wreck_1', render(liftWreckMesh(1), LIFT_WRECK_SPEC, [liftRing()]), LIFT_WRECK_SPEC.ax, LIFT_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_c8_turret_wreck_1', silhouette: false });

  // Core states and shutter leaves (centre lift over the hangar magazine).
  for (const st of ['locked', 'bay', 'exposed'] as const) push(`v8b_c8_core_${st}`, render(coreMesh(st), CORE_SPEC, coreDecals(st)), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: `boss_c8_core_${st}` });
  push('v8b_c8_shutter_l', render(shutterMesh(-1), SHUTTER_SPEC, shutterDecals(-1)), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_c8_shutter_left', silhouette: false });
  push('v8b_c8_shutter_r', render(shutterMesh(1), SHUTTER_SPEC, shutterDecals(1)), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_c8_shutter_right', silhouette: false });

  // Render-only machinery: island search radar (8 frames of a half turn).
  for (let f = 0; f < 8; f++) push(`v8b_c8_radar_${f}`, render(radarMesh(f, 8), RADAR_SPEC), RADAR_SPEC.ax, RADAR_SPEC.ay, ['radar'], { silhouette: f === 0 });

  // The broken-backed, sinking carrier (drawn whole as the split hulk).
  const wreck = render(wreckMesh(), WRECK_SPEC);
  finishWreck(wreck, WRECK_SPEC.ax, WRECK_SPEC.ay);
  cleanOrphans(wreck);
  push('v8b_c8_wreck', wreck, WRECK_SPEC.ax, WRECK_SPEC.ay, ['hulk'], { replaces: 'boss_c8_hulk_split' });

  for (const [id, f, ax, ay] of fxFrames()) push(id, f, ax, ay, ['fx'], { silhouette: false });

  // One machine palette for the whole boss (<= 32 colours): every part and damage sprite is snapped onto the hull's
  // colours plus the hangar-fire amber, the drowned-deck teal and the charred deck tone.
  const allowed = new Set<string>(coloursOf(hull));
  for (const [r, t] of [['core_amber', 1], ['core_amber', 2], ['core_amber', 3], ['core_amber', 4], ['livery_teal', 1], ['carrier_deck', 0]] as const) allowed.add(RAMPS[r]![t]!.toLowerCase());
  for (const it of items) if (it.id !== 'v8b_c8_hull' && !it.tags.includes('fx') && !it.tags.includes('hulk')) lockPalette(it.frame, allowed);
  return {
    items,
    dirSets: [
      { base: 'v8b_c8_lift', count: 9, replaces: 'boss_c8_hatch_l' },
      { base: 'v8b_c8_lift', count: 9, replaces: 'boss_c8_hatch_r' },
    ],
  };
}

const hexOf = (r: number, g: number, b: number) => `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
function coloursOf(f: Frame): string[] {
  const out = new Set<string>();
  for (let i = 0; i < f.w * f.h; i++) if (f.rgba[i * 4 + 3]) out.add(hexOf(f.rgba[i * 4]!, f.rgba[i * 4 + 1]!, f.rgba[i * 4 + 2]!));
  return [...out];
}
const RAMP_OF = new Map<string, [string, number]>();
for (const [name, ramp] of Object.entries(RAMPS)) ramp.forEach((h, t) => { if (!RAMP_OF.has(h.toLowerCase())) RAMP_OF.set(h.toLowerCase(), [name, t]); });
const lumaOf = (h: string) => { const n = parseInt(h.slice(1), 16); return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255); };
/** Snap colours outside `allowed` to the nearest allowed tone of the same ramp (else the nearest allowed luma). */
function lockPalette(f: Frame, allowed: ReadonlySet<string>): void {
  const memo = new Map<string, string>();
  const snap = (h: string): string => {
    if (allowed.has(h)) return h;
    const hit = memo.get(h);
    if (hit) return hit;
    let best = '', bd = Infinity;
    const src = RAMP_OF.get(h);
    if (src) RAMPS[src[0]]!.forEach((c, t) => { const lc = c.toLowerCase(); if (allowed.has(lc) && Math.abs(t - src[1]) < bd) { bd = Math.abs(t - src[1]); best = lc; } });
    if (!best) for (const c of allowed) { const d = Math.abs(lumaOf(c) - lumaOf(h)); if (d < bd) { bd = d; best = c; } }
    memo.set(h, best);
    return best;
  };
  for (let i = 0; i < f.w * f.h; i++) {
    if (!f.rgba[i * 4 + 3]) continue;
    const to = snap(hexOf(f.rgba[i * 4]!, f.rgba[i * 4 + 1]!, f.rgba[i * 4 + 2]!));
    const n = parseInt(to.slice(1), 16);
    f.rgba[i * 4] = (n >> 16) & 255; f.rgba[i * 4 + 1] = (n >> 8) & 255; f.rgba[i * 4 + 2] = n & 255;
  }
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

function studyScene(v: Variant): { scene: Img; sil: Img } {
  const hull = renderHull(v);
  const BY = 186; // studies show the whole ship (in game the bow runs up under the HUD)
  const scene = seaImage(270, 380);
  shadow(scene, hull, BX + HULL_SHADOW[0], BY + HULL_SHADOW[1], HULL_SPEC.ax, HULL_SPEC.ay, 0.55);
  blit(scene, hull, BX, BY, HULL_SPEC.ax, HULL_SPEC.ay);
  SOCKETS.lifts.forEach(([sx, sy], i) => {
    const f = i === 1 ? render(liftPitMesh(PIT_DEPTHS[3]), PIT_SPEC, [liftRing()]) : renderLift(sx < 0 ? 0.3 : -0.3);
    blit(scene, f, BX + sx, BY + sy, i === 1 ? PIT_SPEC.ax : LIFT_SPEC.ax, i === 1 ? PIT_SPEC.ay : LIFT_SPEC.ay);
  });
  const c = render(coreMesh('locked'), CORE_SPEC, coreDecals('locked'));
  blit(scene, c, BX + SOCKETS.core[0], BY + SOCKETS.core[1], CORE_SPEC.ax, CORE_SPEC.ay);
  if (v === 'A') { const r = render(radarMesh(1, 8), RADAR_SPEC); blit(scene, r, BX - 75, BY - 48, RADAR_SPEC.ax, RADAR_SPEC.ay); }
  const silScene = seaImage(270, 380);
  shadow(silScene, silhouette(hull), BX, BY, HULL_SPEC.ax, HULL_SPEC.ay, 1);
  return { scene, sil: silScene };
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
  mkdirSync(out, { recursive: true });
  const a = studyScene('A'), b = studyScene('B');
  writePng(`${out}/studies-A-B-1x.png`, row([a.sil, a.scene, greyscale(a.scene), b.sil, b.scene, greyscale(b.scene)], 6));
  writePng(`${out}/studies-A-B-2x.png`, scale(row([a.scene, greyscale(a.scene), b.scene, greyscale(b.scene)], 6), 2));
  console.log('studies ->', out);
}

// ── Evidence: contact sheet of states composited over the dark sea (own art only) ─────────────────────────────────
export function sceneOf(state: 'full' | 'closed' | 'mid' | 'near' | 'wreck', k: number, byId: Map<string, BuildItem>): Img {
  const sea = seaImage(270, 360, k & 3, k * 2);
  const put = (id: string, x: number, y: number, alpha = 1) => { const it = byId.get(id)!; blit(sea, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, alpha); };
  const sh = (id: string, x: number, y: number, a: number) => { const it = byId.get(id)!; shadow(sea, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, a); };
  if (state === 'wreck') {
    for (const [i, [x, y]] of ([[-50, -30], [40, 40], [-30, 90], [36, -80], [0, 130], [-64, 50]] as const).entries()) put(`v8b_c8_oil_${i % 3}`, x, y, 0.62);
    sh('v8b_c8_wreck', 4, 5, 0.5);
    put('v8b_c8_wreck', 0, 0);
    for (const [i, [x, y]] of ([[-10, 18], [16, 30], [-40, -40]] as const).entries()) { put(`v8b_c8_bigfire_${(k + i) & 3}`, x, y); put(`v8b_c8_bigsoot_${(k + i * 2) % 6}`, x + 6, y - 18); }
    return sea;
  }
  const tier = state === 'mid' ? 2 : state === 'near' ? 3 : 0;
  put(`v8b_c8_wash_${k % WASH.frames}`, 0, 0);
  sh('v8b_c8_hull', HULL_SHADOW[0], HULL_SHADOW[1], 0.55);
  put('v8b_c8_hull', 0, 0);
  if (tier) put(`v8b_c8_dmg_${tier}`, 0, 0);
  const dead = state === 'mid' ? [0, 1] : state === 'near' ? [0, 1, 2, 3] : [];
  const shut = state === 'closed' ? [0, 3] : state === 'mid' ? [3] : [];
  SOCKETS.lifts.forEach(([sx, sy], i) => {
    if (dead.includes(i)) { put(`v8b_c8_lift_wreck_${i & 1}`, sx, sy); put(`v8b_c8_fire_${(k + i) & 3}`, sx - 2, sy + 2); put(`v8b_c8_soot_${(k + i) % 6}`, sx + 4, sy - 10); }
    else if (shut.includes(i)) put(`v8b_c8_pit_3`, sx, sy);
    else put(`v8b_c8_lift_d${pad(sx < 0 ? 5 : 3)}`, sx, sy);
  });
  put(state === 'near' ? 'v8b_c8_core_exposed' : 'v8b_c8_core_locked', SOCKETS.core[0], SOCKETS.core[1]);
  put(`v8b_c8_radar_${k % 8}`, -75, -48);
  for (let i = 0; i < 3; i++) put(`v8b_c8_bigsmoke_${(k + i * 2) % 6}`, -74 + 4 + i * 5, -10 + i * 9);
  return sea;
}

if (MAIN && process.argv.includes('--sheet')) {
  const out = process.argv[process.argv.indexOf('--sheet') + 1]!;
  mkdirSync(out, { recursive: true });
  const { items } = buildItems();
  const byId = new Map(items.map((i) => [i.id, i]));
  const scenes = (['full', 'closed', 'mid', 'near', 'wreck'] as const).map((s) => sceneOf(s, 0, byId));
  writePng(`${out}/states-1x.png`, row(scenes, 4));
  writePng(`${out}/full-3x.png`, scale(scenes[0]!, 3));
  writePng(`${out}/near-3x.png`, scale(scenes[3]!, 3));
  writePng(`${out}/wreck-3x.png`, scale(scenes[4]!, 3));
  console.log('sheet ->', out);
}
