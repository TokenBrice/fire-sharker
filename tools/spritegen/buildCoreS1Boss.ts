#!/usr/bin/env node
// tools/spritegen/buildCoreS1Boss.ts — Core Sector 1 boss pack (`boss_s1_colossus`, v0.8 wave 4 k1): Track L land
// battleship on four track units plus its code-painted boss-only FX frames. Writes assets/sprites/core-s1-boss/.
//   node tools/spritegen/buildCoreS1Boss.ts                     # build the pack
//   node tools/spritegen/buildCoreS1Boss.ts --studies <dir>     # silhouette + value studies A/B over the green valley
//   node tools/spritegen/buildCoreS1Boss.ts --sheet <dir>       # contact sheets (full / armour broken / near / wreck)
// Deterministic: no randomness beyond a fixed integer hash. The W2A Boss Rig v2 parts (`PL_PARTS`) are curated native-1×
// PixelLab sources read from `pl_sources/` (tools/artgen/pixellab_w2a_boss_s1_s3.mjs); after building, re-composite the
// committed NB3 overlays with `node tools/artgen/bosses/apply_nb3_boss.mjs core-s1-boss`.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng } from '../gfx/png.mjs';
import { render, type Frame } from './render.ts';
import { blit, blitAdd, greyscale, row, scale, shadow, type Img } from './units/bossC3/compose.ts';
import { DAMAGE_SPOTS, WRECK_SPEC, finishWreck, paintDamage, wreckMesh } from './units/bossS1/damage.ts';
import { plating } from './units/bossS1/detail.ts';
import { fxFrames } from './units/bossS1/fx.ts';
import { groundImage } from './units/bossS1/ground.ts';
import { HULL_SPEC, MACHINE, SOCKETS, TRACKS, TRACK_SPEC, hullDecals, hullMesh, trackMesh } from './units/bossS1/hull.ts';
import { blank, cleanOrphans, dir16 } from './units/bossS1/lib.ts';
import {
  AA_SPEC, CORE_SPEC, SHUTTER_SPEC, TURRET_SPEC, TURRET_WRECK_SPEC,
  aaMesh, coreMesh, shutterMesh, turretMesh, turretWreckMesh, type TurretKey,
} from './units/bossS1/parts.ts';
import { BX, BY, studyScene } from './units/bossS1/studies.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, { values: ['--studies', '--sheet'] });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_DIR = resolve(ROOT, 'assets/sprites/core-s1-boss');
const writePng = (path: string, img: Img): void => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, encodePng(img)); };
const GENERATOR = 'tools/spritegen v1 (core-s1-boss, k1 land battleship)';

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
/** Ground shadow offset of the hull (screen px, lower-right): the machine stands ~35 px tall. Same as the runtime rig. */
export const GROUND_SHADOW = [9, 11] as const;
export const TURRETS: readonly TurretKey[] = ['fl', 'fr', 'rl', 'rr'];

/** A curated native-1× PixelLab part (W2A): frame size, anchor and pack tags (prefixed with `boss`, `boss_s1`). */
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
 * Boss Rig v2 parts (render-only, `v8S1Overlay`): the FL brass dozer and FR spiked steel ram plows (blades face south,
 * drawn unscaled at the live plow offset) and the body-1 ammo tender hull (faces east = Angle1024 0, the sim's heading).
 */
export const PL_PARTS: readonly PlPart[] = [
  { id: 'v8b_s1_plow_brass', w: 48, h: 26, ax: 24, ay: 11, tags: ['plow'], silhouette: true },
  { id: 'v8b_s1_plow_brass_wreck', w: 48, h: 26, ax: 24, ay: 11, tags: ['wreck'], silhouette: false },
  { id: 'v8b_s1_plow_ram', w: 40, h: 32, ax: 20, ay: 13, tags: ['plow'], silhouette: true },
  { id: 'v8b_s1_plow_ram_wreck', w: 40, h: 32, ax: 20, ay: 13, tags: ['wreck'], silhouette: false },
  { id: 'v8b_s1_tender', w: 64, h: 44, ax: 32, ay: 22, tags: ['tender'], silhouette: true },
  { id: 'v8b_s1_tender_wreck', w: 64, h: 44, ax: 32, ay: 22, tags: ['wreck'], silhouette: true },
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

/** Footprint of hull + track units (opaque where either is), on the hull's frame and anchor: the ground shadow. */
function footprint(hull: Frame, track: Frame): Frame {
  const f = blank(hull.w, hull.h);
  const put = (src: Frame, ox: number, oy: number) => {
    for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) {
      if (!src.rgba[(y * src.w + x) * 4 + 3]) continue;
      const X = x + ox, Y = y + oy;
      if (X < 0 || Y < 0 || X >= f.w || Y >= f.h) continue;
      f.rgba.set([11, 13, 26, 255], (Y * f.w + X) * 4);
    }
  };
  put(hull, 0, 0);
  for (const [x, y] of TRACKS) put(track, HULL_SPEC.ax + x - TRACK_SPEC.ax, HULL_SPEC.ay + y - TRACK_SPEC.ay);
  return f;
}

export function buildItems(): { items: BuildItem[]; dirSets: { base: string; count: 16; replaces: string }[] } {
  const items: BuildItem[] = [];
  const push = (id: string, frame: Frame, ax: number, ay: number, tags: string[], o: Partial<BuildItem> = {}) =>
    items.push({ id, frame, anchorX: ax, anchorY: ay, layer: L2, silhouette: true, tags: ['boss', 'boss_s1', ...tags], ...o });

  // Hull + three cumulative damage overlays (only the pixels that change), same frame and anchor as the hull.
  const hull = render(hullMesh('A'), HULL_SPEC, hullDecals('A'));
  plating(hull, HULL_SPEC.ax, HULL_SPEC.ay);
  cleanOrphans(hull);
  push('v8b_s1_hull', hull, HULL_SPEC.ax, HULL_SPEC.ay, ['hull'], { replaces: 'boss_s1_hull' });
  for (const tier of [1, 2, 3] as const) {
    push(`v8b_s1_dmg_${tier}`, paintDamage(hull, tier, HULL_SPEC.ax, HULL_SPEC.ay), HULL_SPEC.ax, HULL_SPEC.ay, ['scar'], { replaces: `boss_s1_hull_scar_${tier}`, silhouette: false });
  }
  // Rolling track belts (4 frames, one px of grouser travel each), drawn at the four track units.
  const tracks = [0, 1, 2, 3].map((k) => render(trackMesh(k), TRACK_SPEC));
  tracks.forEach((f, k) => push(`v8b_s1_track_${k}`, f, TRACK_SPEC.ax, TRACK_SPEC.ay, ['track'], { replaces: `boss_s1_treads_${k}` }));
  // Ground shadow (hull + tracks footprint).
  push('v8b_s1_shadow', footprint(hull, tracks[0]!), HULL_SPEC.ax, HULL_SPEC.ay, ['fx', 'shadow'], { silhouette: true });

  // Turrets: one 16-direction set each (traverse toward the player; the renderer adds recoil).
  for (const k of TURRETS) {
    for (let d = 0; d < 16; d++) {
      push(`v8b_s1_t${k}_d${pad(d)}`, render(turretMesh(k, dir16(d)), TURRET_SPEC), TURRET_SPEC.ax, TURRET_SPEC.ay, ['turret', 'direction'], { extra: { dir: d, dirs: 16 } });
    }
  }
  push('v8b_s1_turret_wreck_0', render(turretWreckMesh(0), TURRET_WRECK_SPEC), TURRET_WRECK_SPEC.ax, TURRET_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_s1_turret_wreck', silhouette: false });
  push('v8b_s1_turret_wreck_1', render(turretWreckMesh(1), TURRET_WRECK_SPEC), TURRET_WRECK_SPEC.ax, TURRET_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_s1_turret_wreck_1', silhouette: false });

  // Core: sealed cupola / open bay / exposed reactor, and the two sliding shutter leaves.
  for (const st of ['locked', 'bay', 'exposed'] as const) {
    push(`v8b_s1_core_${st}`, render(coreMesh(st), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: `boss_s1_core_${st}` });
  }
  push('v8b_s1_shutter_l', render(shutterMesh(-1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_s1_shutter_left', silhouette: false });
  push('v8b_s1_shutter_r', render(shutterMesh(1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_s1_shutter_right', silhouette: false });

  // Render-only AA twin mount (16 directions, slow sweep).
  for (let d = 0; d < 16; d++) push(`v8b_s1_aa_d${pad(d)}`, render(aaMesh(dir16(d)), AA_SPEC), AA_SPEC.ax, AA_SPEC.ay, ['secondary'], { silhouette: false, extra: { dir: d, dirs: 16 } });

  // The wreck: a broken machine (drawn whole as the split hulk).
  const wreck = render(wreckMesh(), WRECK_SPEC);
  plating(wreck, WRECK_SPEC.ax, WRECK_SPEC.ay);
  finishWreck(wreck, WRECK_SPEC.ax, WRECK_SPEC.ay);
  cleanOrphans(wreck);
  push('v8b_s1_wreck', wreck, WRECK_SPEC.ax, WRECK_SPEC.ay, ['hulk'], { replaces: 'boss_s1_hulk_split' });

  for (const [id, f, ax, ay] of fxFrames()) push(id, f, ax, ay, ['fx'], { silhouette: false });

  // W2A Boss Rig v2 parts (curated PixelLab sources, native 1×).
  for (const p of PL_PARTS) push(p.id, plFrame(p), p.ax, p.ay, [...p.tags], { silhouette: p.silhouette });
  return {
    items,
    dirSets: TURRETS.map((k) => ({ base: `v8b_s1_t${k}`, count: 16 as const, replaces: `boss_s1_turret_${k}` })),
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


if (MAIN && !process.argv.includes('--studies') && !process.argv.includes('--sheet')) {
  const { png, manifestText, count } = buildPack();
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(resolve(OUT_DIR, 'sheet.png'), png);
  writeFileSync(resolve(OUT_DIR, 'manifest.json'), manifestText);
  console.log(`${count} sprites -> ${OUT_DIR}/sheet.png`);
}

if (MAIN && process.argv.includes('--studies')) {
  const out = process.argv[process.argv.indexOf('--studies') + 1]!;
  const a = studyScene('A'), b = studyScene('B'), p = studyScene('A', 'plate');
  writePng(`${out}/studies-A-B-1x.png`, row([a.sil, a.scene, greyscale(a.scene), b.sil, b.scene, greyscale(b.scene), p.scene], 6));
  writePng(`${out}/studies-A-B-2x.png`, scale(row([a.scene, greyscale(a.scene), b.scene, greyscale(b.scene)], 6), 2));
  console.log('studies ->', out);
}

// ── Evidence: contact sheet of states composited over the green valley (own art only) ─────────────────────────────
type State = 'full' | 'broken' | 'near' | 'wreck';
function sceneOf(state: State, k: number, byId: Map<string, BuildItem>, kind: 'valley' | 'plate' = 'valley'): Img {
  const g = groundImage(270, 360, k * 2, kind);
  const put = (id: string, x: number, y: number, alpha = 1) => { const it = byId.get(id)!; blit(g, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, alpha); };
  const add = (id: string, x: number, y: number, alpha: number) => { const it = byId.get(id)!; blitAdd(g, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, alpha); };
  const sh = (id: string, x: number, y: number, a: number) => { const it = byId.get(id)!; shadow(g, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, a); };
  if (state === 'wreck') {
    put('v8b_s1_scorch_1', -30, 20); put('v8b_s1_scorch_0', 40, -20);
    sh('v8b_s1_wreck', 4, 5, 0.55);
    put('v8b_s1_wreck', 0, 0);
    for (const [i, [x, y]] of ([[-6, 10], [26, -6], [-40, -24], [44, 28]] as const).entries()) { put(`v8b_s1_bigfire_${(k + i) & 3}`, x, y); put(`v8b_s1_bigsoot_${(k + i * 2) % 6}`, x + 6, y - 18); }
    return g;
  }
  const tier = state === 'full' ? 0 : state === 'broken' ? 2 : 3;
  sh('v8b_s1_shadow', GROUND_SHADOW[0], GROUND_SHADOW[1], 0.62 * 0.85);
  for (const [x, y] of TRACKS) put(`v8b_s1_track_${k & 3}`, x, y);
  put('v8b_s1_hull', 0, 0);
  if (tier) put(`v8b_s1_dmg_${tier}`, 0, 0);
  put(`v8b_s1_aa_d${pad(6 + (k & 3))}`, MACHINE.aa[0], MACHINE.aa[1]);
  const dead = state === 'full' ? [] : ['fl', 'fr', 'rl', 'rr'];
  for (const [i, t] of TURRETS.entries()) {
    const [sx, sy] = SOCKETS.turrets[t];
    if (dead.includes(t)) { put(`v8b_s1_turret_wreck_${[0, 1, 1, 0][i]}`, sx, sy); put(`v8b_s1_fire_${(k + i) & 3}`, sx - 1, sy + 2); }
    else put(`v8b_s1_t${t}_d${pad(i & 1 ? 7 : 9)}`, sx, sy);
  }
  put(state === 'full' ? 'v8b_s1_core_locked' : 'v8b_s1_core_exposed', 0, 0);
  if (state !== 'full') add('v8b_s1_glow_core', 0, 0, 0.35);
  for (const [i, [x, y, r, t]] of DAMAGE_SPOTS.entries()) {
    if (t > tier) continue;
    if (t === 3) put(`v8b_s1_${r >= 7 ? 'bigfire' : 'fire'}_${(k + i) & 3}`, x, y);
    if (t >= 2) put(`v8b_s1_soot_${(k + i) % 6}`, x + 3, y - 6);
  }
  for (const [x, y] of MACHINE.stacks) put(`v8b_s1_soot_${(k + 2) % 6}`, x + 2, y - 8, 0.8);
  return g;
}

if (MAIN && process.argv.includes('--sheet')) {
  const out = process.argv[process.argv.indexOf('--sheet') + 1]!;
  const { items } = buildItems();
  const byId = new Map(items.map((i) => [i.id, i]));
  const scenes = (['full', 'broken', 'near', 'wreck'] as const).map((s) => sceneOf(s, 0, byId));
  writePng(`${out}/states-1x.png`, row([...scenes, sceneOf('full', 0, byId, 'plate')], 4));
  writePng(`${out}/full-3x.png`, scale(scenes[0]!, 3));
  writePng(`${out}/broken-3x.png`, scale(scenes[1]!, 3));
  writePng(`${out}/near-3x.png`, scale(scenes[2]!, 3));
  writePng(`${out}/wreck-3x.png`, scale(scenes[3]!, 3));
  console.log('sheet ->', out);
}
