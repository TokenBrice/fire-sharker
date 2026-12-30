#!/usr/bin/env node
// tools/spritegen/buildCoreS6Boss.ts — Core Stage 6 final boss pack (`boss_s6_otakebi`, v0.8 k6): Track L sky dreadnought
// plus its code-painted boss-only FX frames. Writes assets/sprites/core-s6-boss/{sheet.png,manifest.json}.
//   node tools/spritegen/buildCoreS6Boss.ts                     # build the pack
//   node tools/spritegen/buildCoreS6Boss.ts --studies <dir>     # silhouette + value studies A/B/C over sky and clouds
//   node tools/spritegen/buildCoreS6Boss.ts --sheet <dir>       # contact sheet of states over sky and clouds (evidence)
// Deterministic: no randomness beyond a fixed integer hash.

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, writePng } from '../gfx/png.mjs';
import { OUTLINE_HEX, render, silhouette, type Frame } from './render.ts';
import { blit, blitAdd, greyscale, row, scale, shadow, type Img } from './units/bossC3/compose.ts';
import {
  BOOM_PIECE_SPEC, CROWN_PIECE_SPEC, PIECE_CENTRE, PIECE_FRAMES, WRECK_SPEC, paintDamage, renderCentre, renderPiece,
} from './units/bossS6/damage.ts';
import { FLY_SHADOW, fxFrames } from './units/bossS6/fx.ts';
import { cleanOrphans } from './units/bossS6/lib.ts';
import {
  CORE_SPEC, GUN_SPEC, GUN_WRECK_SPEC, HATCH_SPEC, PYLON_SPEC, SHUTTER_SPEC,
  coreMesh, gunFMesh, gunRMesh, gunWreckMesh, hatchLeafMesh, pylonMesh, pylonWreckMesh, shutterMesh,
} from './units/bossS6/parts.ts';
import {
  FULL_SPEC, HULL_SPEC, MACHINE, PIVOT, SOCKETS, SWEEP_FRAMES, WING_BOX, WING_SPEC,
  fullMesh, hullDecals, hullMesh, outerMesh, podAt, sweepOf, type Variant,
} from './units/bossS6/ship.ts';
import { skyImage } from './units/bossS6/sky.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, { flags: ['--parts', '--pylons'], values: ['--studies', '--sheet'] });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_DIR = resolve(ROOT, 'assets/sprites/core-s6-boss');
const GENERATOR = 'tools/spritegen v1 (core-s6-boss, k6 sky dreadnought)';
const P = 'v8b_s6';

/** Playfield position of the boss origin (hoverYPx 90). */
export const BX = 135, BY = 90;
export { FLY_SHADOW };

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
/** 16-direction index -> rotation (d08 = south = 0, d00 north, d04 east, d12 west). */
const dir16 = (d: number) => ((d - 8) * Math.PI) / 8;

export function renderHull(): Frame {
  const f = render(hullMesh('B'), HULL_SPEC, hullDecals('B'));
  cleanOrphans(f);
  return f;
}
export function renderFull(v: Variant, a = 0): Frame {
  const f = render(fullMesh(v, a), FULL_SPEC, hullDecals(v));
  cleanOrphans(f);
  return f;
}
export function renderWing(s: 1 | -1, k: number): Frame {
  const f = render(outerMesh('B', s, sweepOf(k)), WING_SPEC(s));
  cleanOrphans(f);
  return f;
}

/** Rare shading steps folded into a neighbouring tone (same value band): keeps the whole machine within 32 colours. */
const FOLD: readonly (readonly [string, string])[] = [
  ['#1f5a8a', '#0e2a4a'], // glass 1 -> glass 0
  ['#3a0a12', '#2b2012'], // livery_red 0 -> brass 0
  ['#380e08', '#2b2012'], // core_amber 0 -> brass 0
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

/** Exact pixel union of hull + docked outer wings at ±PIVOT, anchored at the hull origin (zero shadow overlap). */
function buildDockedShadow(hullItem: BuildItem, wingLItem: BuildItem, wingRItem: BuildItem): Frame {
  const w = FULL_SPEC.w, h = FULL_SPEC.h, ax = FULL_SPEC.ax, ay = FULL_SPEC.ay;
  const rgba = new Uint8Array(w * h * 4);
  const mat = new Int16Array(w * h).fill(-1);
  const tone = new Int8Array(w * h);
  const n = parseInt(OUTLINE_HEX.slice(1), 16);
  const rgb: readonly [number, number, number] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const parts: readonly (readonly [BuildItem, number, number])[] = [
    [hullItem, 0, 0],
    [wingLItem, -PIVOT[0], PIVOT[1]],
    [wingRItem, PIVOT[0], PIVOT[1]],
  ];
  for (const [it, ox, oy] of parts) {
    const f = it.frame;
    for (let y = 0; y < f.h; y++) {
      for (let x = 0; x < f.w; x++) {
        if (!f.rgba[(y * f.w + x) * 4 + 3]) continue;
        const sx = ax + ox + x - it.anchorX;
        const sy = ay + oy + y - it.anchorY;
        if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
        const i = sy * w + sx;
        mat[i] = 0;
        tone[i] = 0;
        rgba.set([rgb[0], rgb[1], rgb[2], 255], i * 4);
      }
    }
  }
  return { w, h, rgba, mat, tone };
}

export function buildItems(): { items: BuildItem[]; dirSets: { base: string; count: 9 | 16; replaces: string }[] } {
  const items: BuildItem[] = [];
  const push = (id: string, frame: Frame, ax: number, ay: number, tags: string[], o: Partial<BuildItem> = {}) =>
    items.push({ id, frame, anchorX: ax, anchorY: ay, layer: L3, silhouette: true, tags: ['boss', 'boss_s6', ...tags], ...o });
  const H = HULL_SPEC;

  // Hull (keel, glove, booms, citadel) + three cumulative damage overlays (only the pixels that change), same frame.
  const hull = renderHull();
  push(`${P}_hull`, hull, H.ax, H.ay, ['hull'], { replaces: 'boss_s6_hull' });
  for (const tier of [1, 2, 3] as const) {
    push(`${P}_dmg_${tier}`, paintDamage(hull, tier, H.ax, H.ay), H.ax, H.ay, ['scar'], { replaces: `boss_s6_hull_scar_${tier}`, silhouette: false });
  }
  // Outer wings at every sweep frame of the jet-mode transformation (drawn by the overlay under the hull), per side.
  for (const s of [-1, 1] as const) for (let k = 0; k < SWEEP_FRAMES; k++) {
    push(`${P}_wing_${s < 0 ? 'l' : 'r'}_${k}`, renderWing(s, k), s > 0 ? WING_BOX.px : WING_BOX.w - 1 - WING_BOX.px, WING_BOX.py, ['wing']);
  }

  // Wing batteries: front heavy triple cannons and rear rail lances, one 16-direction set each.
  for (let d = 0; d < 16; d++) push(`${P}_gunf_d${pad(d)}`, render(gunFMesh(dir16(d)), GUN_SPEC), GUN_SPEC.ax, GUN_SPEC.ay, ['turret', 'direction'], { extra: { dir: d, dirs: 16 } });
  for (let d = 0; d < 16; d++) push(`${P}_gunr_d${pad(d)}`, render(gunRMesh(dir16(d)), GUN_SPEC), GUN_SPEC.ax, GUN_SPEC.ay, ['turret', 'direction'], { extra: { dir: d, dirs: 16 } });
  push(`${P}_gun_wreck_0`, render(gunWreckMesh(0), GUN_WRECK_SPEC), GUN_WRECK_SPEC.ax, GUN_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_s6_turret_wreck', silhouette: false });
  push(`${P}_gun_wreck_1`, render(gunWreckMesh(1), GUN_WRECK_SPEC), GUN_WRECK_SPEC.ax, GUN_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_s6_turret_wreck_1', silhouette: false });
  // Phase-2 plasma pylons, their wrecks and the deck hatch leaves they unfold through.
  push(`${P}_pylon_l`, render(pylonMesh(-1), PYLON_SPEC), PYLON_SPEC.ax, PYLON_SPEC.ay, ['pylon'], { replaces: 'boss_s6_pylon_l' });
  push(`${P}_pylon_r`, render(pylonMesh(1), PYLON_SPEC), PYLON_SPEC.ax, PYLON_SPEC.ay, ['pylon'], { replaces: 'boss_s6_pylon_r' });
  push(`${P}_pylon_wreck_l`, render(pylonWreckMesh(-1), PYLON_SPEC), PYLON_SPEC.ax, PYLON_SPEC.ay, ['wreck'], { silhouette: false });
  push(`${P}_pylon_wreck_r`, render(pylonWreckMesh(1), PYLON_SPEC), PYLON_SPEC.ax, PYLON_SPEC.ay, ['wreck'], { silhouette: false });
  push(`${P}_hatch_l`, render(hatchLeafMesh(-1), HATCH_SPEC), HATCH_SPEC.ax, HATCH_SPEC.ay, ['hatch'], { silhouette: false });
  push(`${P}_hatch_r`, render(hatchLeafMesh(1), HATCH_SPEC), HATCH_SPEC.ax, HATCH_SPEC.ay, ['hatch'], { silhouette: false });

  // Core gate states and the layered shutter leaves.
  push(`${P}_core_locked`, render(coreMesh('locked'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_s6_core_locked' });
  push(`${P}_core_bay`, render(coreMesh('bay'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_s6_core_bay' });
  push(`${P}_core_exposed`, render(coreMesh('exposed'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_s6_core_exposed' });
  push(`${P}_shutter_l`, render(shutterMesh(-1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_s6_shutter_left', silhouette: false });
  push(`${P}_shutter_r`, render(shutterMesh(1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_s6_shutter_right', silhouette: false });

  // Break-up: the burning centre hull (drawn whole as the hulk; its shadow is a twin sprite the overlay draws), both
  // engine booms and the citadel crown in tumble frames.
  const centre = renderCentre();
  cleanOrphans(centre);
  push(`${P}_wreck`, centre, WRECK_SPEC.ax, WRECK_SPEC.ay, ['hulk'], { replaces: 'boss_s6_hulk_split', silhouette: false });
  push(`${P}_wreck_sh`, centre, WRECK_SPEC.ax, WRECK_SPEC.ay, ['hulk', 'shadow'], { silhouette: true });
  for (const p of ['boomL', 'boomR', 'crown'] as const) for (let k = 0; k < PIECE_FRAMES; k++) {
    const f = renderPiece(p, k);
    cleanOrphans(f);
    const spec = p === 'crown' ? CROWN_PIECE_SPEC : BOOM_PIECE_SPEC;
    push(`${P}_piece_${p.toLowerCase()}_${k}`, f, spec.ax, spec.ay, ['hulk', 'piece']);
  }

  // Machine palette budget (<= 32 colours across structure + damage): fold rare shading steps into neighbours.
  for (const it of items) { foldColours(it.frame); if (!it.tags.includes('scar')) { dropSpecks(it.frame); cleanOrphans(it.frame); } }

  // Unified docked shadow silhouettes (exact pixel union of hull + both docked outer wings per sweep frame):
  // covers full ±127 px wingspan in a single shadow sprite with zero translucent double-darkening over the nacelles.
  const byName = new Map(items.map((it) => [it.id, it]));
  const hullItem = byName.get(`${P}_hull`)!;
  for (let k = 0; k < SWEEP_FRAMES; k++) {
    const shFrame = buildDockedShadow(hullItem, byName.get(`${P}_wing_l_${k}`)!, byName.get(`${P}_wing_r_${k}`)!);
    push(`${P}_shadow_${k}`, shFrame, FULL_SPEC.ax, FULL_SPEC.ay, ['shadow'], { silhouette: true });
  }

  for (const [id, f, ax, ay] of fxFrames(P)) {
    const m = /_flame_cruise_(\d)$/.exec(id);
    push(id, f, ax, ay, ['fx'], { silhouette: false, ...(m ? { replaces: `boss_s6_thruster_${m[1]}` } : {}) });
  }
  return {
    items,
    dirSets: [
      { base: `${P}_gunf`, count: 16, replaces: 'boss_s6_wing_fl' },
      { base: `${P}_gunf`, count: 16, replaces: 'boss_s6_wing_fr' },
      { base: `${P}_gunr`, count: 16, replaces: 'boss_s6_wing_rl' },
      { base: `${P}_gunr`, count: 16, replaces: 'boss_s6_wing_rr' },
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
  const Hh = y + rowH;
  const data = new Uint8Array(sheetW * Hh * 4);
  for (const { it, x: ox, y: oy } of placedSorted) {
    for (let r = 0; r < it.frame.h; r++) data.set(it.frame.rgba.subarray(r * it.frame.w * 4, (r + 1) * it.frame.w * 4), ((oy + r) * sheetW + ox) * 4);
  }
  const byItem = new Map(placedSorted.map((p) => [p.it, p]));
  return { png: encodePng({ width: sheetW, height: Hh, data }), placed: items.map((it) => byItem.get(it)!) };
}


/** A study magenta enemy bullet (white core, dark rim), the same signature the game uses. */
function bullet(img: Img, x: number, y: number, r = 4): void {
  for (let dy = -r - 1; dy <= r + 1; dy++) for (let dx = -r - 1; dx <= r + 1; dx++) {
    const d = Math.hypot(dx, dy);
    const X = x + dx, Y = y + dy;
    if (X < 0 || Y < 0 || X >= img.width || Y >= img.height || d > r + 0.9) continue;
    const c = d > r ? [0x16, 0x05, 0x20] : d > r - 1.2 ? [0xd4, 0x1a, 0xe8] : d > r * 0.45 ? [0xff, 0x38, 0xd4] : [255, 255, 255];
    img.data.set([c[0]!, c[1]!, c[2]!, 255], (Y * img.width + X) * 4);
  }
}

function studyScene(v: Variant): { scene: Img; sil: Img; grey: Img } {
  const f = renderFull(v);
  const scene = skyImage();
  shadow(scene, f, BX + FLY_SHADOW[0], BY + FLY_SHADOW[1], FULL_SPEC.ax, FULL_SPEC.ay, 0.6);
  blit(scene, f, BX, BY, FULL_SPEC.ax, FULL_SPEC.ay);
  if (process.argv.includes('--parts')) {
    const gf = render(gunFMesh(0.35), GUN_SPEC), gr = render(gunRMesh(0.2), GUN_SPEC);
    const gf2 = render(gunFMesh(-0.35), GUN_SPEC), gr2 = render(gunRMesh(-0.2), GUN_SPEC);
    blit(scene, gf2, BX + SOCKETS.front[0][0], BY + SOCKETS.front[0][1], GUN_SPEC.ax, GUN_SPEC.ay);
    blit(scene, gf, BX + SOCKETS.front[1][0], BY + SOCKETS.front[1][1], GUN_SPEC.ax, GUN_SPEC.ay);
    blit(scene, gr2, BX + SOCKETS.rear[0][0], BY + SOCKETS.rear[0][1], GUN_SPEC.ax, GUN_SPEC.ay);
    blit(scene, gr, BX + SOCKETS.rear[1][0], BY + SOCKETS.rear[1][1], GUN_SPEC.ax, GUN_SPEC.ay);
    if (process.argv.includes('--pylons')) for (const s of [-1, 1] as const) blit(scene, render(pylonMesh(s), PYLON_SPEC), BX + SOCKETS.pylon[s > 0 ? 1 : 0][0], BY + SOCKETS.pylon[0][1], PYLON_SPEC.ax, PYLON_SPEC.ay);
    blit(scene, render(coreMesh(process.argv.includes('--pylons') ? 'exposed' : 'locked'), CORE_SPEC), BX, BY, CORE_SPEC.ax, CORE_SPEC.ay);
  }
  for (const [x, y] of [[83, 120], [187, 120], [100, 150], [170, 160], [135, 110], [60, 200], [210, 210], [135, 240], [120, 180]] as const) bullet(scene, x, y);
  const sil = skyImage();
  shadow(sil, silhouette(f), BX, BY, FULL_SPEC.ax, FULL_SPEC.ay, 1);
  return { scene, sil, grey: greyscale(scene) };
}

if (MAIN && process.argv.includes('--studies')) {
  const out = process.argv[process.argv.indexOf('--studies') + 1]!;
  mkdirSync(out, { recursive: true });
  const st = (['A', 'B', 'C'] as const).map((v) => studyScene(v));
  writePng(`${out}/studies-A-B-C-1x.png`, row(st.flatMap((s) => [s.sil, s.scene, s.grey]), 4));
  writePng(`${out}/studies-A-B-C-2x.png`, scale(row(st.map((s) => s.scene), 4), 2));
  for (const [i, v] of (['A', 'B', 'C'] as const).entries()) writePng(`${out}/study-${v}-3x.png`, scale(st[i]!.scene, 3));
  console.log('studies ->', out);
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

// ── Evidence: contact sheet of states over the sky (own art only; the overlay logic is approximated) ───────────────

type State = 'cruise' | 'jet' | 'overdrive' | 'near' | 'wreck';
function sceneOf(state: State, k: number, byId: Map<string, BuildItem>): Img {
  const img = skyImage(270, 360, k * 2);
  const put = (id: string, x: number, y: number, alpha = 1) => { const it = byId.get(id)!; blit(img, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, alpha); };
  const add = (id: string, x: number, y: number, alpha: number) => { const it = byId.get(id)!; blitAdd(img, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, alpha); };
  const sh = (id: string, x: number, y: number, a: number) => { const it = byId.get(id)!; shadow(img, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, a); };
  const [sdx, sdy] = FLY_SHADOW;
  if (state === 'wreck') {
    const t = 26;
    sh(`${P}_wreck_sh`, sdx * 0.5, sdy * 0.5 + 20, 0.55);
    put(`${P}_wreck`, 0, 20);
    for (const [p, dx] of [['booml', -1], ['boomr', 1]] as const) {
      const [cx, cy] = PIECE_CENTRE[p === 'booml' ? 'boomL' : 'boomR'];
      sh(`${P}_piece_${p}_2`, cx + dx * t * 0.6 + sdx * 0.4, cy - t + sdy * 0.4, 0.55);
      put(`${P}_piece_${p}_2`, cx + dx * t * 0.6, cy - t);
      put(`${P}_cloud_3`, cx + dx * t * 0.6 + 10, cy - t + 30, 0.9);
    }
    put(`${P}_piece_crown_2`, PIECE_CENTRE.crown[0] + 14, PIECE_CENTRE.crown[1] - 8);
    for (const [i, [x, y]] of ([[-20, 34], [18, 14], [0, 52], [-8, -16]] as const).entries()) put(`${P}_bigfire_${(k + i) & 3}`, x, y);
    put(`${P}_cloud_2`, -50, 80); put(`${P}_cloud_3`, 40, 92); put(`${P}_cloud_1`, -10, 104);
    return img;
  }
  const jet = state !== 'cruise';
  const sweep = jet ? SWEEP_FRAMES - 1 : 0;
  const tier = state === 'overdrive' ? 2 : state === 'near' ? 3 : 0;
  sh(`${P}_shadow_${sweep}`, sdx, sdy, 0.55);
  // flames under everything (booms; pods in jet mode)
  for (const [x, y] of MACHINE.booms) {
    if (jet) { put(`${P}_flame_jet_${k & 3}`, x, y, 0.95); add(`${P}_glow_amber`, x, y - 4, 0.5); }
    else { put(`${P}_flame_cruise_${k & 3}`, x, y, 0.9); add(`${P}_glow_blue`, x, y - 2, 0.4); }
  }
  for (const s of [-1, 1] as const) {
    const [px, py] = podAt('B', s, sweepOf(sweep));
    if (jet) put(`${P}_flame_pod_${(k + 1) & 3}`, px, py - 11, 0.95);
    put(`${P}_trail_${k & 3}`, px, py - 12, 0.5);
    put(`${P}_wing_${s < 0 ? 'l' : 'r'}_${sweep}`, s * PIVOT[0], PIVOT[1]);
  }
  put(`${P}_hull`, 0, 0);
  if (tier) put(`${P}_dmg_${tier}`, 0, 0);
  const guns: [readonly [number, number], string, number][] = [
    [SOCKETS.front[0], 'gunf', 9], [SOCKETS.front[1], 'gunf', 7], [SOCKETS.rear[0], 'gunr', 9], [SOCKETS.rear[1], 'gunr', 7],
  ];
  guns.forEach(([[x, y], set, d], i) => {
    if (jet) put(`${P}_gun_wreck_${i & 1}`, x, y);
    else put(`${P}_${set}_d${pad(d)}`, x, y);
  });
  if (state === 'jet') { put(`${P}_pylon_l`, SOCKETS.pylon[0][0], SOCKETS.pylon[0][1]); put(`${P}_pylon_r`, SOCKETS.pylon[1][0], SOCKETS.pylon[1][1]); }
  else if (jet) { put(`${P}_pylon_wreck_l`, SOCKETS.pylon[0][0], SOCKETS.pylon[0][1]); put(`${P}_pylon_wreck_r`, SOCKETS.pylon[1][0], SOCKETS.pylon[1][1]); }
  put(tier ? `${P}_core_exposed` : `${P}_core_locked`, 0, 0);
  if (tier) add(`${P}_glow_core`, 0, 0, 0.45);
  if (jet) for (const [x] of MACHINE.booms) { put(`${P}_smoke_${(k + 3) % 6}`, x + 2, -10, 0.7); put(`${P}_smoke_${(k + 5) % 6}`, x + 3, -32, 0.6); }
  if (tier >= 2) { put(`${P}_bigfire_${k & 3}`, -84, -14); put(`${P}_bigsoot_3`, -84, -40); put(`${P}_bigsoot_5`, -82, -64); }
  if (tier >= 3) { put(`${P}_bigfire_${(k + 2) & 3}`, 84, -12); put(`${P}_bigsoot_4`, 84, -38); put(`${P}_fire_${k & 3}`, 12, -46); }
  put(`${P}_lamp_red_on`, ...podAt('B', -1, sweepOf(sweep)).map((v, i) => v + (i ? 11 : 0)) as [number, number]);
  put(`${P}_lamp_green_on`, ...podAt('B', 1, sweepOf(sweep)).map((v, i) => v + (i ? 11 : 0)) as [number, number]);
  put(`${P}_lamp_red_on`, MACHINE.beacon[0], MACHINE.beacon[1]); add(`${P}_glow_red`, MACHINE.beacon[0], MACHINE.beacon[1], 0.5);
  return img;
}

if (MAIN && process.argv.includes('--sheet')) {
  const out = process.argv[process.argv.indexOf('--sheet') + 1]!;
  mkdirSync(out, { recursive: true });
  const { items } = buildItems();
  const byId = new Map(items.map((i) => [i.id, i]));
  const scenes = (['cruise', 'jet', 'overdrive', 'near', 'wreck'] as const).map((s) => sceneOf(s, 0, byId));
  writePng(`${out}/states-1x.png`, row(scenes, 4));
  writePng(`${out}/cruise-3x.png`, scale(scenes[0]!, 3));
  writePng(`${out}/jet-3x.png`, scale(scenes[1]!, 3));
  writePng(`${out}/near-3x.png`, scale(scenes[3]!, 3));
  writePng(`${out}/wreck-3x.png`, scale(scenes[4]!, 3));
  const parts = ['gunf', 'gunr'].flatMap((f) => Array.from({ length: 16 }, (_, d) => byId.get(`${P}_${f}_d${pad(d)}`)!.frame));
  const asImg = (f: Frame): Img => ({ width: f.w, height: f.h, data: f.rgba });
  writePng(`${out}/parts-4x.png`, scale(row([...parts, ...['gun_wreck_0', 'gun_wreck_1', 'pylon_l', 'pylon_r', 'pylon_wreck_l', 'core_locked', 'core_bay', 'core_exposed', 'shutter_l', 'hatch_l'].map((id) => byId.get(`${P}_${id}`)!.frame)].map(asImg), 2, [74, 146, 210]), 4));
  console.log('sheet ->', out);
}
