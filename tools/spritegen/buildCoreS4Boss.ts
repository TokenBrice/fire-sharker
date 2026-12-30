#!/usr/bin/env node
// tools/spritegen/buildCoreS4Boss.ts — Core Sector 4 boss pack (`boss_s4_twin_leviathan`, v0.8 wave 4 task k4): Track L
// twin-hulled desert land-leviathan plus its code-painted boss-only FX frames.
// Writes assets/sprites/core-s4-boss/{sheet.png,manifest.json}.
//   node tools/spritegen/buildCoreS4Boss.ts                                  # build the pack
//   node tools/spritegen/buildCoreS4Boss.ts --studies <dir> [--ground <png>] # silhouette + value studies A/B over sand
//   node tools/spritegen/buildCoreS4Boss.ts --sheet <dir> [--ground <png>]   # contact sheets (full / one down / near / wreck)
// `--ground` is a 540x720 in-game playfield capture of the arena (own art), used as the evidence backdrop only.
// Deterministic: no randomness beyond a fixed integer hash.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng, writePng } from '../gfx/png.mjs';
import { render, silhouette, type Frame } from './render.ts';
import { blit, blitAdd, greyscale, row, scale, shadow, type Img } from './units/bossC3/compose.ts';
import { DAMAGE_SPOTS, DRAG, WRECK_SPEC, coreDeadMesh, deadHullMesh, finishDeadHull, paintDamage, wreckFrame } from './units/bossS4/damage.ts';
import { PLUME, fxFrames, plumeFrames, shadowFrame, sprayFrames } from './units/bossS4/fx.ts';
import { groundImage } from './units/bossS4/ground.ts';
import {
  BRIDGE_SPEC, SOCKETS, TRACK_FRAMES, asCaster, bridgeDecals, bridgeMesh, hullDecals, hullMesh, hullSpec, trackMesh,
  trackSpec, trackX, translate, type BridgeState, type Side, type TrackKind, type Variant,
} from './units/bossS4/hull.ts';
import { cleanOrphans, dirRot16 } from './units/bossS4/lib.ts';
import {
  CORE_SPEC, SHUTTER_SPEC, TURRET_SPEC, TURRET_WRECK_SPEC, coreMesh, shutterMesh, turretMesh, turretWreckMesh,
} from './units/bossS4/parts.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, { values: ['--studies', '--sheet', '--ground'] });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_DIR = resolve(ROOT, 'assets/sprites/core-s4-boss');
const GENERATOR = 'tools/spritegen v1 (core-s4-boss, k4 twin-hull leviathan)';

/** Native-1x anchor rule for a PixelLab part: top-centre (bolt-on prows), base-centre (fin) or centre. */
type PlAnchor = 'top' | 'base' | 'center';
/**
 * W2B (PixelLab) bespoke Boss Rig v2 parts: cleaned native-1x sources committed under `pl_sources/<id>.png` (curated by
 * `tools/artgen/pixellab_w2b_boss_s4_s5.mjs`; this build never calls PixelLab). The Hammer's blunt pile-driver ram and the
 * Harpoon's twin barbed lances bolt onto each hull's south bow, so the two sand-sharks never read as mirrored twins;
 * the dorsal fin cuts the sand while the Hammer is submerged. Drawn by `src/render/bossVisualsCore/s4Leviathan.ts`.
 */
export const PL_PARTS: readonly { id: string; anchor: PlAnchor; tags: string[]; silhouette: boolean }[] = [
  { id: 'v8b_s4_prow_hammer', anchor: 'top', tags: ['prow'], silhouette: true },
  { id: 'v8b_s4_prow_hammer_wreck', anchor: 'top', tags: ['prow', 'wreck'], silhouette: false },
  { id: 'v8b_s4_prow_harpoon', anchor: 'top', tags: ['prow'], silhouette: true },
  { id: 'v8b_s4_prow_harpoon_wreck', anchor: 'top', tags: ['prow', 'wreck'], silhouette: false },
  { id: 'v8b_s4_fin', anchor: 'base', tags: ['fin'], silhouette: true },
];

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
  /** W2B PixelLab part loaded from `pl_sources/` (packed on its own shelves below the Track L sprites). */
  readonly pl?: boolean;
}

const PL_DIR = resolve(OUT_DIR, 'pl_sources');
/** Load a committed native-1x PixelLab source as a frame (binary alpha, pack palette; checked by the art bible). */
export function plFrame(id: string): Frame {
  const img = decodePng(readFileSync(resolve(PL_DIR, `${id}.png`)));
  const n = img.width * img.height;
  const rgba = Uint8Array.from(img.data);
  const mat = new Int16Array(n);
  for (let i = 0; i < n; i++) mat[i] = rgba[i * 4 + 3] ? 0 : -1;
  return { w: img.width, h: img.height, rgba, mat, tone: new Int8Array(n) };
}
const plAnchor = (f: Frame, a: PlAnchor): [number, number] => [f.w >> 1, a === 'top' ? 0 : a === 'base' ? f.h - 1 : f.h >> 1];

const pad = (n: number) => String(n).padStart(2, '0');
const L2 = 'L2_GroundUnits';
const SIDES: readonly [Side, 'l' | 'r'][] = [[-1, 'l'], [1, 'r']];
const KINDS: readonly TrackKind[] = ['o', 'i'];

/** Bridge as caster in the hull/track renders: intact, or with this hull's root fallen. */
const bridgeCaster = (state: BridgeState = 'intact') => asCaster(bridgeMesh(state));

export function renderHull(s: Side, v: Variant = 'A'): Frame {
  return render(hullMesh(s, v, { caster: bridgeCaster() }), hullSpec(s), hullDecals(s, v));
}
export function renderTrack(s: Side, k: TrackKind, frame: number): Frame {
  // hull + bridge cast their shadows onto the track (in the track's local frame)
  const dx = -trackX(s, k);
  const caster = translate(asCaster([...hullMesh(s), ...bridgeMesh('intact')]), [dx, 0, 0]);
  return render([...trackMesh(s, k, frame), ...caster], trackSpec(k));
}
export function renderBridge(state: BridgeState): Frame {
  return render(bridgeMesh(state), BRIDGE_SPEC, state === 'wreck' ? [] : bridgeDecals());
}

export function buildItems(): { items: BuildItem[]; dirSets: { base: string; count: 16; replaces: string }[] } {
  const items: BuildItem[] = [];
  const push = (id: string, frame: Frame, ax: number, ay: number, tags: string[], o: Partial<BuildItem> = {}) =>
    items.push({ id, frame, anchorX: ax, anchorY: ay, layer: L2, silhouette: true, tags: ['boss', 'boss_s4', ...tags], ...o });

  // Hulls (anchored on the boss origin) + three cumulative damage overlays each (only the pixels that change).
  for (const [s, t] of SIDES) {
    const spec = hullSpec(s);
    const hull = renderHull(s);
    push(`v8b_s4_hull_${t}`, hull, spec.ax, spec.ay, ['hull'], s < 0 ? { replaces: 'boss_s4_hull' } : {});
    for (const tier of [1, 2, 3] as const) {
      push(`v8b_s4_dmg_${t}_${tier}`, paintDamage(hull, s, tier, spec.ax, spec.ay), spec.ax, spec.ay, ['scar'], { silhouette: false, ...(s < 0 ? { replaces: `boss_s4_hull_scar_${tier}` } : {}) });
    }
    // the dead hull: dragged, yawed, tracks stopped and one thrown, scorched, with its fallen bridge root
    const dead = render(deadHullMesh(s), WRECK_SPEC(s));
    finishDeadHull(dead, s, WRECK_SPEC(s).ax, WRECK_SPEC(s).ay);
    cleanOrphans(dead);
    push(`v8b_s4_dead_${t}`, dead, WRECK_SPEC(s).ax, WRECK_SPEC(s).ay, ['hulk', 'dead']);
    const hs = shadowFrame([...hullMesh(s), ...trackMesh(s, 'o', 0).map((tr) => ({ ...tr, p: tr.p.map(([x, y, z]) => [x + trackX(s, 'o'), y, z]) as typeof tr.p })), ...trackMesh(s, 'i', 0).map((tr) => ({ ...tr, p: tr.p.map(([x, y, z]) => [x + trackX(s, 'i'), y, z]) as typeof tr.p }))], spec);
    push(`v8b_s4_shadow_${t}`, hs, spec.ax, spec.ay, ['fx', 'shadow']);
    push(`v8b_s4_shadow_dead_${t}`, shadowFrame(deadHullMesh(s), WRECK_SPEC(s)), WRECK_SPEC(s).ax, WRECK_SPEC(s).ay, ['fx', 'shadow']);
  }
  // Tracks: 4 runs x TRACK_FRAMES tread frames.
  for (const [s, t] of SIDES) for (const k of KINDS) {
    const sp = trackSpec(k);
    for (let f = 0; f < TRACK_FRAMES; f++) {
      const legacy = s < 0 && k === 'o' ? { replaces: `boss_s4_treads_${f}` } : {};
      push(`v8b_s4_track_${t}${k}_${f}`, renderTrack(s, k, f), sp.ax, sp.ay, ['track'], { silhouette: false, ...legacy });
    }
  }
  // Bridge states and their shadows.
  for (const st of ['intact', 'brk_l', 'brk_r', 'wreck'] as const) {
    push(`v8b_s4_bridge_${st}`, renderBridge(st), BRIDGE_SPEC.ax, BRIDGE_SPEC.ay, ['bridge']);
    push(`v8b_s4_shadow_bridge_${st}`, shadowFrame(bridgeMesh(st), BRIDGE_SPEC), BRIDGE_SPEC.ax, BRIDGE_SPEC.ay, ['fx', 'shadow']);
  }

  // Turrets: one 16-direction set per type (the renderer aims them and adds recoil).
  for (const k of ['f', 'r'] as const) {
    for (let d = 0; d < 16; d++) {
      push(`v8b_s4_t${k}_d${pad(d)}`, render(turretMesh(k, dirRot16(d)), TURRET_SPEC), TURRET_SPEC.ax, TURRET_SPEC.ay, ['turret', 'direction'], { extra: { dir: d, dirs: 16 } });
    }
  }
  push('v8b_s4_turret_wreck_0', render(turretWreckMesh(0), TURRET_WRECK_SPEC), TURRET_WRECK_SPEC.ax, TURRET_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_s4_turret_wreck', silhouette: false });
  push('v8b_s4_turret_wreck_1', render(turretWreckMesh(1), TURRET_WRECK_SPEC), TURRET_WRECK_SPEC.ax, TURRET_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_s4_turret_wreck_1', silhouette: false });

  // Reactor core states and the sliding leaves.
  push('v8b_s4_core_locked', render(coreMesh('locked'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_s4_core_locked' });
  push('v8b_s4_core_bay', render(coreMesh('bay'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_s4_core_bay' });
  push('v8b_s4_core_exposed', render(coreMesh('exposed'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_s4_core_exposed' });
  push('v8b_s4_core_dead', render(coreDeadMesh(), { ...CORE_SPEC, w: 28, h: 30, ax: 14, ay: 15 }), 14, 15, ['core', 'dead'], { silhouette: false });
  push('v8b_s4_shutter_l', render(shutterMesh(-1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_s4_shutter_left', silhouette: false });
  push('v8b_s4_shutter_r', render(shutterMesh(1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_s4_shutter_right', silhouette: false });

  // The final wreck (both hulls broken, the bridge down between them), drawn whole as the hulk.
  const wr = wreckFrame();
  push('v8b_s4_wreck', wr.frame, wr.ax, wr.ay, ['hulk'], { replaces: 'boss_s4_hulk_split' });

  plumeFrames().forEach((f, k) => push(`v8b_s4_plume_${k}`, f, PLUME.ax, PLUME.ay, ['fx', 'dust'], { silhouette: false }));
  sprayFrames().forEach((f, k) => push(`v8b_s4_spray_${k}`, f, f.w >> 1, 2, ['fx', 'dust'], { silhouette: false }));
  for (const [id, f, ax, ay] of fxFrames()) push(id, f, ax, ay, ['fx'], { silhouette: false });
  // W2B PixelLab bespoke parts (native 1x, committed pl_sources/)
  for (const p of PL_PARTS) {
    const f = plFrame(p.id);
    const [ax, ay] = plAnchor(f, p.anchor);
    push(p.id, f, ax, ay, p.tags, { silhouette: p.silhouette, pl: true });
  }
  return {
    items,
    dirSets: [
      { base: 'v8b_s4_tf', count: 16, replaces: 'boss_s4_turret_fl' },
      { base: 'v8b_s4_tf', count: 16, replaces: 'boss_s4_turret_fr' },
      { base: 'v8b_s4_tr', count: 16, replaces: 'boss_s4_turret_rl' },
      { base: 'v8b_s4_tr', count: 16, replaces: 'boss_s4_turret_rr' },
    ],
  };
}

export function packSheet(items: readonly BuildItem[], sheetW = 1024): { png: Uint8Array; placed: { it: BuildItem; x: number; y: number }[] } {
  const GAP = 1;
  let x = 0, y = 0, rowH = 0;
  const placedSorted: { it: BuildItem; x: number; y: number }[] = [];
  // Track L sprites keep their shelf layout; the W2B PixelLab parts start on fresh shelves below them.
  for (const group of [items.filter((it) => !it.pl), items.filter((it) => it.pl)]) {
    if (!group.length) continue;
    if (placedSorted.length) { x = 0; y += rowH + GAP; rowH = 0; }
    const order = group.map((it, i) => ({ it, i })).sort((a, b) => b.it.frame.h - a.it.frame.h || a.i - b.i);
    for (const { it } of order) {
      if (x + it.frame.w > sheetW) { x = 0; y += rowH + GAP; rowH = 0; }
      placedSorted.push({ it, x, y });
      x += it.frame.w + GAP;
      rowH = Math.max(rowH, it.frame.h);
    }
  }
  const H = y + rowH;
  const data = new Uint8Array(sheetW * H * 4);
  for (const { it, x: ox, y: oy } of placedSorted) {
    for (let r = 0; r < it.frame.h; r++) data.set(it.frame.rgba.subarray(r * it.frame.w * 4, (r + 1) * it.frame.w * 4), ((oy + r) * sheetW + ox) * 4);
  }
  const byItem = new Map(placedSorted.map((p) => [p.it, p]));
  return { png: encodePng({ width: sheetW, height: H, data }), placed: items.map((it) => byItem.get(it)!) };
}

/** Playfield position of the boss origin (hoverYPx 90). */
const BX = 135, BY = 90;
const SHADOW_A = 0.62;
const groundArg = () => (process.argv.includes('--ground') ? process.argv[process.argv.indexOf('--ground') + 1] : undefined);

function studyScene(v: Variant): { scene: Img; sil: Img } {
  const scene = groundImage(groundArg());
  const sil = groundImage(groundArg());
  const hulls = SIDES.map(([s]) => ({ s, spec: hullSpec(s), f: render(hullMesh(s, v, { caster: v === 'A' ? bridgeCaster() : undefined }), hullSpec(s), hullDecals(s, v)) }));
  const tracks = SIDES.flatMap(([s]) => KINDS.map((k) => ({ x: trackX(s, k), sp: trackSpec(k), f: render(trackMesh(s, k, 0), trackSpec(k)) })));
  const br = v === 'A' ? renderBridge('intact') : null;
  for (const { s, spec } of hulls) shadow(scene, shadowFrame(hullMesh(s, v), spec), BX, BY, spec.ax, spec.ay, SHADOW_A);
  if (v === 'A') shadow(scene, shadowFrame(bridgeMesh('intact'), BRIDGE_SPEC), BX, BY, BRIDGE_SPEC.ax, BRIDGE_SPEC.ay, SHADOW_A);
  for (const t of tracks) { blit(scene, t.f, BX + t.x, BY, t.sp.ax, t.sp.ay); shadow(sil, silhouette(t.f), BX + t.x, BY, t.sp.ax, t.sp.ay, 1); }
  for (const { spec, f } of hulls) { blit(scene, f, BX, BY, spec.ax, spec.ay); shadow(sil, silhouette(f), BX, BY, spec.ax, spec.ay, 1); }
  if (br) { blit(scene, br, BX, BY, BRIDGE_SPEC.ax, BRIDGE_SPEC.ay); shadow(sil, silhouette(br), BX, BY, BRIDGE_SPEC.ax, BRIDGE_SPEC.ay, 1); }
  for (const [k, [x, y]] of [['f', SOCKETS.turrets.fl], ['r', SOCKETS.turrets.rl], ['f', SOCKETS.turrets.fr], ['r', SOCKETS.turrets.rr]] as const) {
    blit(scene, render(turretMesh(k, 0), TURRET_SPEC), BX + x, BY + y, TURRET_SPEC.ax, TURRET_SPEC.ay);
  }
  for (const [x, y] of [SOCKETS.cores.l, SOCKETS.cores.r]) blit(scene, render(coreMesh('locked'), CORE_SPEC), BX + x, BY + y, CORE_SPEC.ax, CORE_SPEC.ay);
  return { scene, sil };
}

/** The whole pack in memory (Track L + pl_sources, before the NB3 overlays): sheet PNG bytes and manifest text. */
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
  const a = studyScene('A'), b = studyScene('B');
  writePng(`${out}/studies-A-B-1x.png`, row([a.sil, a.scene, greyscale(a.scene), b.sil, b.scene, greyscale(b.scene)], 6));
  writePng(`${out}/studies-A-B-2x.png`, scale(row([a.scene, greyscale(a.scene), b.scene, greyscale(b.scene)], 6), 2));
  console.log('studies ->', out);
}

// ── Evidence: contact sheet of states composited over the arena (own art only) ──────────────────────────────────────
type State = 'full' | 'one' | 'near' | 'wreck';
function sceneOf(state: State, k: number, byId: Map<string, BuildItem>): Img {
  const g = groundImage(groundArg());
  const put = (id: string, x: number, y: number, alpha = 1) => { const it = byId.get(id)!; blit(g, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, alpha); };
  const add = (id: string, x: number, y: number, alpha: number) => { const it = byId.get(id)!; blitAdd(g, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, alpha); };
  const sh = (id: string, x: number, y: number) => { const it = byId.get(id)!; shadow(g, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, SHADOW_A); };
  if (state === 'wreck') {
    put('v8b_s4_scorch_1', -40, 10); put('v8b_s4_scorch_0', 44, -14);
    sh('v8b_s4_wreck', 2, 2);
    put('v8b_s4_wreck', 0, 0);
    for (const [i, [x, y]] of ([[-44, -10], [40, 20], [-4, -20], [56, -40], [-30, 36]] as const).entries()) { put(`v8b_s4_bigfire_${(k + i) & 3}`, x, y); put(`v8b_s4_bigsoot_${(k + i * 2) % 6}`, x + 6, y - 18); }
    return g;
  }
  const deadL = state !== 'full';
  const tierL = deadL ? 3 : 0, tierR = state === 'near' ? 3 : 0;
  // shadows
  if (deadL) sh('v8b_s4_shadow_dead_l', 0, DRAG); else sh('v8b_s4_shadow_l', 0, 0);
  sh('v8b_s4_shadow_r', 0, 0);
  sh(deadL ? 'v8b_s4_shadow_bridge_brk_l' : 'v8b_s4_shadow_bridge_intact', 0, 0);
  for (const [s, t] of SIDES) {
    if (s < 0 && deadL) continue;
    for (const kind of KINDS) put(`v8b_s4_track_${t}${kind}_${k % TRACK_FRAMES}`, trackX(s, kind), 0);
  }
  if (deadL) put('v8b_s4_dead_l', 0, DRAG);
  else put('v8b_s4_hull_l', 0, 0);
  put('v8b_s4_hull_r', 0, 0);
  if (tierR) put(`v8b_s4_dmg_r_${tierR}`, 0, 0);
  if (tierL && !deadL) put(`v8b_s4_dmg_l_${tierL}`, 0, 0);
  put(deadL ? 'v8b_s4_bridge_brk_l' : 'v8b_s4_bridge_intact', 0, 0);
  for (const [s] of SIDES) put(`v8b_s4_plume_${(k + (s > 0 ? 3 : 0)) % PLUME.frames}`, trackX(s, 'o'), 58);
  const turrets: [string, readonly [number, number], 'f' | 'r', boolean][] = [
    ['fl', SOCKETS.turrets.fl, 'f', !deadL], ['rl', SOCKETS.turrets.rl, 'r', !deadL],
    ['fr', SOCKETS.turrets.fr, 'f', state !== 'near'], ['rr', SOCKETS.turrets.rr, 'r', state !== 'near'],
  ];
  for (const [name, [x, y], kind, alive] of turrets) {
    if (alive) put(`v8b_s4_t${kind}_d${pad(name.endsWith('l') ? 7 : 9)}`, x, y);
    else if (!(deadL && name.endsWith('l'))) put('v8b_s4_turret_wreck_0', x, y);
  }
  if (!deadL) put('v8b_s4_core_locked', SOCKETS.cores.l[0], SOCKETS.cores.l[1]);
  put(state === 'near' ? 'v8b_s4_core_exposed' : 'v8b_s4_core_locked', SOCKETS.cores.r[0], SOCKETS.cores.r[1]);
  if (state === 'near') add('v8b_s4_glow_core', SOCKETS.cores.r[0], 0, 0.35);
  for (const [i, [x, y, r, t]] of DAMAGE_SPOTS.entries()) {
    const tier = x < 0 ? tierL : tierR;
    if (t > tier || (x < 0 && deadL)) continue;
    if (t === 3) put(`v8b_s4_${r >= 7 ? 'bigfire' : 'fire'}_${(k + i) & 3}`, x, y);
    if (t >= 2) put(`v8b_s4_soot_${(k + i) % 6}`, x + 3, y - 6);
  }
  if (deadL) {
    for (const [i, [x, y]] of ([[-46, -10], [-30, 26], [-58, -44]] as const).entries()) { put(`v8b_s4_bigfire_${(k + i) & 3}`, x, y + DRAG); put(`v8b_s4_bigsoot_${(k + i * 2) % 6}`, x + 6, y - 16 + DRAG); }
    put(`v8b_s4_spray_${k & 3}`, -46, 61 + DRAG);
    put(`v8b_s4_spark_${k % 3}`, -18, -30);
  }
  return g;
}

if (MAIN && process.argv.includes('--sheet')) {
  const out = process.argv[process.argv.indexOf('--sheet') + 1]!;
  const { items } = buildItems();
  const byId = new Map(items.map((i) => [i.id, i]));
  const scenes = (['full', 'one', 'near', 'wreck'] as const).map((s) => sceneOf(s, 0, byId));
  writePng(`${out}/states-1x.png`, row(scenes, 4));
  writePng(`${out}/full-3x.png`, scale(scenes[0]!, 3));
  writePng(`${out}/one-3x.png`, scale(scenes[1]!, 3));
  writePng(`${out}/near-3x.png`, scale(scenes[2]!, 3));
  writePng(`${out}/wreck-3x.png`, scale(scenes[3]!, 3));
  console.log('sheet ->', out);
}
