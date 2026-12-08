#!/usr/bin/env node
// tools/spritegen/buildC6Boss.ts — Classic Stage 6 boss pack (`boss_c6_super_bomber`, v0.8 b6): Track L super bomber
// plus its code-painted boss-only FX frames. Writes assets/sprites/c6-boss/{sheet.png,manifest.json}.
//   node tools/spritegen/buildC6Boss.ts                     # build the pack
//   node tools/spritegen/buildC6Boss.ts --studies <dir>     # silhouette + value studies A/B over the golden dunes
//   node tools/spritegen/buildC6Boss.ts --sheet <dir>       # contact sheet of states over the dunes (evidence)
// Deterministic: no randomness beyond a fixed integer hash.

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, writePng } from '../gfx/png.mjs';
import { render, silhouette, type Frame } from './render.ts';
import { blit, greyscale, row, scale, shadow, type Img } from './units/bossC3/compose.ts';
import {
  AIRFRAME_SPEC, AIRFRAME_SPEC_B, BAY, DORSAL, NACELLE_X, SOCKETS, airframeDecals, airframeMesh, leAt, paintBevels, type Variant,
} from './units/bossC6/airframe.ts';
import { PIECE_CENTRE, PIECE_FRAMES, PIECE_SPEC, WRECK_SPEC, paintDamage, renderCentre, renderPiece } from './units/bossC6/damage.ts';
import { FLY_SHADOW, TRAIL, fxFrames } from './units/bossC6/fx.ts';
import { cleanOrphans } from './units/bossC6/lib.ts';
import {
  CORE_SPEC, DORSAL_SPEC, GUN_SPEC, GUN_WRECK_SPEC, SHUTTER_SPEC,
  bayFrame, coreMesh, dorsalMesh, gunFMesh, gunRMesh, gunWreckMesh, propFrame, propShadowFrame, shutterMesh,
} from './units/bossC6/parts.ts';
import { sandImage } from './units/bossC6/sand.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_DIR = resolve(ROOT, 'assets/sprites/c6-boss');
const GENERATOR = 'tools/spritegen v1 (c6-boss, b6 super bomber)';
const P = 'v8b_c6';

/** Playfield position of the boss origin (hoverYPx 102). */
export const BX = 135, BY = 102;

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
const L3 = 'L3_AirUnits';
/** 9-direction index -> rotation (d04 = south = 0, d00 west, d08 east). */
const dir9 = (d: number) => -((d - 4) * Math.PI) / 8;
/** 16-direction index -> rotation (d08 = south = 0, d00 north, d04 east, d12 west). */
const dir16 = (d: number) => ((d - 8) * Math.PI) / 8;

/** Prop disc radius by nacelle (inner, middle, outer) and the disc centre on screen. */
export const PROP_R = [14, 13, 12] as const;
export const PROP_KEYS = ['l', 'm', 's'] as const;
export function propCentre(i: number): readonly [number, number] {
  const x = NACELLE_X[i]!;
  const nose = leAt('A', x) + (x < 40 ? 11 : x < 80 ? 10 : 9);
  return [x, Math.round(nose + 3)];
}

export function renderAirframe(v: Variant = 'A'): Frame {
  const spec = v === 'A' ? AIRFRAME_SPEC : AIRFRAME_SPEC_B;
  const f = render(airframeMesh(v), spec, airframeDecals(v));
  paintBevels(f, spec.ax, spec.ay, v);
  cleanOrphans(f);
  return f;
}

/** Rare shading steps folded into a neighbouring tone (same value band): keeps the whole machine within 32 colours. */
const FOLD: readonly (readonly [string, string])[] = [
  ['#380e08', '#0e1016'], // core_amber 0 -> dark_metal 0
  ['#3a0a12', '#141c2c'], // livery_red 0 -> navy_hull 0
  ['#1f5a8a', '#0e2a4a'], // glass 1 -> glass 0
  ['#f0c020', '#fff0a0'], // marking_yellow 1 -> 2
  ['#687088', '#607a98'], // livery_ivory 1 -> navy_hull 3
];
/** Clear isolated opaque pixels (no opaque 8-neighbour): erosion leftovers on torn edges. */
function dropSpecks(f: Frame): void {
  const op = (x: number, y: number) => x >= 0 && y >= 0 && x < f.w && y < f.h && f.rgba[(y * f.w + x) * 4 + 3]! > 0;
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    if (!op(x, y)) continue;
    let nb = 0;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) if ((ox || oy) && op(x + ox, y + oy)) nb++;
    if (!nb) f.rgba.fill(0, (y * f.w + x) * 4, (y * f.w + x) * 4 + 4);
  }
}
function foldColours(f: Frame): void {
  const map = new Map(FOLD.map(([a, b]) => [parseInt(a.slice(1), 16), parseInt(b.slice(1), 16)]));
  for (let i = 0; i < f.w * f.h; i++) {
    const o = i * 4;
    if (!f.rgba[o + 3]) continue;
    const to = map.get((f.rgba[o]! << 16) | (f.rgba[o + 1]! << 8) | f.rgba[o + 2]!);
    if (to !== undefined) f.rgba.set([(to >> 16) & 255, (to >> 8) & 255, to & 255], o);
  }
}

export function buildItems(): { items: BuildItem[]; dirSets: { base: string; count: 9 | 16; replaces: string }[] } {
  const items: BuildItem[] = [];
  const push = (id: string, frame: Frame, ax: number, ay: number, tags: string[], o: Partial<BuildItem> = {}) =>
    items.push({ id, frame, anchorX: ax, anchorY: ay, layer: L3, silhouette: true, tags: ['boss', 'boss_c6', ...tags], ...o });
  const A = AIRFRAME_SPEC;

  // Airframe + three cumulative damage overlays (only the pixels that change), same frame and anchor as the hull.
  const hull = renderAirframe('A');
  push(`${P}_hull`, hull, A.ax, A.ay, ['hull'], { replaces: 'boss_c6_hull' });
  for (const tier of [1, 2, 3] as const) {
    push(`${P}_dmg_${tier}`, paintDamage(hull, tier, A.ax, A.ay), A.ax, A.ay, ['scar'], { replaces: `boss_c6_hull_scar_${tier}`, silhouette: false });
  }

  // Wing guns: outer rotary cannons and inner twin cannons, one 9-direction set each.
  for (let d = 0; d < 9; d++) push(`${P}_gunf_d${pad(d)}`, render(gunFMesh(dir9(d)), GUN_SPEC), GUN_SPEC.ax, GUN_SPEC.ay, ['turret', 'direction'], { extra: { dir: d, dirs: 9, arcDeg: 180 } });
  for (let d = 0; d < 9; d++) push(`${P}_gunr_d${pad(d)}`, render(gunRMesh(dir9(d)), GUN_SPEC), GUN_SPEC.ax, GUN_SPEC.ay, ['turret', 'direction'], { extra: { dir: d, dirs: 9, arcDeg: 180 } });
  push(`${P}_gun_wreck_0`, render(gunWreckMesh(0), GUN_WRECK_SPEC), GUN_WRECK_SPEC.ax, GUN_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_c6_turret_wreck', silhouette: false });
  push(`${P}_gun_wreck_1`, render(gunWreckMesh(1), GUN_WRECK_SPEC), GUN_WRECK_SPEC.ax, GUN_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_c6_turret_wreck_1', silhouette: false });

  // Core hatch states and shutter leaves.
  push(`${P}_core_locked`, render(coreMesh('locked'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_c6_core_locked' });
  push(`${P}_core_bay`, render(coreMesh('bay'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_c6_core_bay' });
  push(`${P}_core_exposed`, render(coreMesh('exposed'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_c6_core_exposed' });
  push(`${P}_shutter_l`, render(shutterMesh(-1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_c6_shutter_left', silhouette: false });
  push(`${P}_shutter_r`, render(shutterMesh(1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_c6_shutter_right', silhouette: false });

  // Render-only machinery: dorsal turrets (16 directions), bomb-bay door frames, propellers (+ feathered) and their shadows.
  for (let d = 0; d < 16; d++) push(`${P}_dorsal_d${pad(d)}`, render(dorsalMesh(dir16(d)), DORSAL_SPEC), DORSAL_SPEC.ax, DORSAL_SPEC.ay, ['dorsal'], { silhouette: false, extra: { dir: d, dirs: 16 } });
  for (const k of [1, 2] as const) { const f = bayFrame(k, BAY.halfW, BAY.halfH); push(`${P}_bay_${k}`, f, f.w >> 1, f.h >> 1, ['bay'], { silhouette: false }); }
  PROP_R.forEach((r, i) => {
    const key = PROP_KEYS[i]!;
    for (let k = 0; k < 4; k++) { const f = propFrame(r, (k * Math.PI) / 8 + i * 0.3, true); push(`${P}_prop_${key}_${k}`, f, f.w >> 1, f.h >> 1, ['prop'], { silhouette: false }); }
    const fx = propFrame(r, Math.PI / 4 + 0.1, false);
    push(`${P}_prop_${key}_x`, fx, fx.w >> 1, fx.h >> 1, ['prop'], { silhouette: false });
    const sh = propShadowFrame(r);
    push(`${P}_propsh_${key}`, sh, sh.w >> 1, sh.h >> 1, ['prop', 'shadow'], { silhouette: true });
  });

  // Break-up: the burning centre section (drawn whole as the hulk; its shadow is a twin sprite the overlay draws) and the
  // three falling sections in tumble frames.
  const centre = renderCentre();
  cleanOrphans(centre);
  push(`${P}_wreck`, centre, WRECK_SPEC.ax, WRECK_SPEC.ay, ['hulk'], { replaces: 'boss_c6_hulk_split', silhouette: false });
  push(`${P}_wreck_sh`, centre, WRECK_SPEC.ax, WRECK_SPEC.ay, ['hulk', 'shadow'], { silhouette: true });
  for (const p of ['wingL', 'wingR', 'tail'] as const) for (let k = 0; k < PIECE_FRAMES; k++) {
    const f = renderPiece(p, k);
    cleanOrphans(f);
    push(`${P}_piece_${p.toLowerCase()}_${k}`, f, PIECE_SPEC.ax, PIECE_SPEC.ay, ['hulk', 'piece']);
  }

  // Machine palette budget (<= 32 colours across structure + damage): fold five rare shading steps into neighbours.
  for (const it of items) if (!it.tags.includes('fx')) { foldColours(it.frame); if (!it.tags.includes('scar')) { dropSpecks(it.frame); cleanOrphans(it.frame); } }

  for (const [id, f, ax, ay] of fxFrames(P)) {
    const legacy = id === `${P}_trail_0` ? 'boss_c6_thruster_0' : id === `${P}_trail_1` ? 'boss_c6_thruster_1' : undefined;
    push(id, f, ax, ay, ['fx'], { silhouette: false, ...(legacy ? { replaces: legacy } : {}) });
  }
  return {
    items,
    dirSets: [
      { base: `${P}_gunf`, count: 9, replaces: 'boss_c6_wing_gun_f' },
      { base: `${P}_gunr`, count: 9, replaces: 'boss_c6_wing_gun_r' },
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

const isMain = import.meta.url === `file://${process.argv[1]}`;

if (isMain && !process.argv.includes('--studies') && !process.argv.includes('--sheet')) {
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

// ── Evidence: studies and contact sheets over the golden dunes (own art only) ────────────────────────────────────────

function studyScene(v: Variant, sdx: number, sdy: number): { scene: Img; sil: Img } {
  const spec = v === 'A' ? AIRFRAME_SPEC : AIRFRAME_SPEC_B;
  const hull = renderAirframe(v);
  const scene = sandImage();
  shadow(scene, hull, BX + sdx, BY + sdy, spec.ax, spec.ay, 0.6);
  blit(scene, hull, BX, BY, spec.ax, spec.ay);
  const sil = sandImage();
  shadow(sil, silhouette(hull), BX, BY, spec.ax, spec.ay, 1);
  return { scene, sil };
}

if (isMain && process.argv.includes('--studies')) {
  const out = process.argv[process.argv.indexOf('--studies') + 1]!;
  const a = studyScene('A', FLY_SHADOW[0], FLY_SHADOW[1]), b = studyScene('B', FLY_SHADOW[0], FLY_SHADOW[1]);
  writePng(`${out}/studies-A-B-1x.png`, row([a.sil, a.scene, greyscale(a.scene), b.sil, b.scene, greyscale(b.scene)], 6));
  writePng(`${out}/studies-A-B-2x.png`, scale(row([a.scene, greyscale(a.scene), b.scene, greyscale(b.scene)], 6), 2));
  writePng(`${out}/A-3x.png`, scale(a.scene, 3));
  console.log('studies ->', out);
}

type State = 'full' | 'mid' | 'near' | 'wreck';
function sceneOf(state: State, k: number, byId: Map<string, BuildItem>): Img {
  const img = sandImage(270, 360, k * 2);
  const put = (id: string, x: number, y: number, alpha = 1) => { const it = byId.get(id)!; blit(img, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, alpha); };
  const sh = (id: string, x: number, y: number, a: number) => { const it = byId.get(id)!; shadow(img, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, a); };
  if (state === 'wreck') {
    const t = 30;
    sh(`${P}_wreck_sh`, 14, 26, 0.6);
    put(`${P}_wreck`, 0, 20);
    for (const [p, dx] of [['wingl', -1], ['wingr', 1]] as const) {
      const [cx, cy] = PIECE_CENTRE[p === 'wingl' ? 'wingL' : 'wingR'];
      sh(`${P}_piece_${p}_2`, cx + dx * t * 0.6 + 14, cy + t + 26, 0.6);
      put(`${P}_piece_${p}_2`, cx + dx * t * 0.6, cy + t);
    }
    put(`${P}_piece_tail_2`, PIECE_CENTRE.tail[0] + 6, PIECE_CENTRE.tail[1] + t * 0.4);
    put(`${P}_impact_3`, -120, 150);
    for (const [i, [x, y]] of ([[-20, 30], [18, 10], [0, 50]] as const).entries()) put(`${P}_bigfire_${(k + i) & 3}`, x, y);
    return img;
  }
  const tier = state === 'full' ? 0 : state === 'mid' ? 2 : 3;
  sh(`${P}_hull`, FLY_SHADOW[0], FLY_SHADOW[1], 0.6);
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const [x, y] = propCentre(i); sh(`${P}_propsh_${PROP_KEYS[i]}`, s * x + FLY_SHADOW[0], y + FLY_SHADOW[1], 0.25); }
  for (const s of [-1, 1]) put(`${P}_trail_${k % TRAIL.frames}`, s * 128, -8, 0.55);
  put(`${P}_hull`, 0, 0);
  if (tier) put(`${P}_dmg_${tier}`, 0, 0);
  if (state !== 'full') put(`${P}_bay_2`, BAY.x, BAY.y);
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
    const [x, y] = propCentre(i);
    const feathered = tier >= 2 && i === 2 && s < 0;
    put(feathered ? `${P}_prop_${PROP_KEYS[i]}_x` : `${P}_prop_${PROP_KEYS[i]}_${(k + i) & 3}`, s * x, y, feathered ? 1 : 0.7);
  }
  for (const [i, [x, y]] of DORSAL.entries()) put(`${P}_dorsal_d${pad(i ? 1 : 8)}`, x, y);
  const dead = state === 'mid' ? ['fl', 'rr'] : state === 'near' ? ['fl', 'fr', 'rl', 'rr'] : [];
  const guns: [string, readonly [number, number], string][] = [
    ['fl', SOCKETS.outer[0], 'gunf'], ['fr', SOCKETS.outer[1], 'gunf'], ['rl', SOCKETS.inner[0], 'gunr'], ['rr', SOCKETS.inner[1], 'gunr'],
  ];
  guns.forEach(([n, [x, y], set], i) => {
    if (dead.includes(n)) { put(`${P}_gun_wreck_${i & 1}`, x, y); put(`${P}_fire_${(k + i) & 3}`, x, y - 2); }
    else put(`${P}_${set}_d${pad(x < 0 ? 5 : 3)}`, x, y);
  });
  put(state === 'near' ? `${P}_core_exposed` : `${P}_core_locked`, SOCKETS.core[0], SOCKETS.core[1]);
  if (tier >= 2) { put(`${P}_bigfire_${k & 3}`, -101, -18); put(`${P}_bigsoot_3`, -101, -40); put(`${P}_bigsoot_5`, -99, -62); }
  return img;
}

if (isMain && process.argv.includes('--sheet')) {
  const out = process.argv[process.argv.indexOf('--sheet') + 1]!;
  const { items } = buildItems();
  const byId = new Map(items.map((i) => [i.id, i]));
  const scenes = (['full', 'mid', 'near', 'wreck'] as const).map((s) => sceneOf(s, 0, byId));
  writePng(`${out}/states-1x.png`, row(scenes, 4));
  writePng(`${out}/full-3x.png`, scale(scenes[0]!, 3));
  writePng(`${out}/near-3x.png`, scale(scenes[2]!, 3));
  writePng(`${out}/wreck-3x.png`, scale(scenes[3]!, 3));
  console.log('sheet ->', out);
}
