#!/usr/bin/env node
// tools/spritegen/buildC7Boss.ts — Classic Stage 7 boss pack (`boss_c7_bomber_trio`, v0.8 b7): three Track L heavy
// bombers (lead + two wingmen) with bank frames, baked per-ship damage tiers, break-up frames, part sprites and
// code-painted FX. Writes assets/sprites/c7-boss/{sheet.png,manifest.json}.
//   node tools/spritegen/buildC7Boss.ts                     # build the pack
//   node tools/spritegen/buildC7Boss.ts --studies <dir>     # formation / airframe studies A/B over a blue-grey city
//   node tools/spritegen/buildC7Boss.ts --sheet <dir>       # contact sheets of the pack over the study city
// Deterministic: no randomness beyond a fixed integer hash.

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from '../gfx/png.mjs';
import { mapMesh, rotZ, type Mesh } from './mesh.ts';
import { render, type Frame, type RenderSpec } from './render.ts';
import { SHIPS, WING_SCALE, airframeA, airframeB, banked, paintSilverPanels, scaled, shipScale, specOf, type Ship } from './units/bossC7/airframe.ts';
import { cityImage } from './units/bossC7/city.ts';
import { charWreck, paintShipDamage, type Tier } from './units/bossC7/damage.ts';
import { fxFrames } from './units/bossC7/fx.ts';
import {
  CORE_SPEC, DORSAL_SPEC, GLOVE_TURRET_SPEC, GLOVE_WRECK_SPEC, SHUTTER_SPEC, TAIL_SPEC,
  coreMesh, dorsalMesh, gloveTurretMesh, gloveWreckMesh, shutterMesh, tailMesh,
} from './units/bossC7/parts.ts';
import { blit, greyscale, row, scale, shadow, type Img } from './units/bossC3/compose.ts';
import { blank, cleanOrphans } from './units/bossC3/lib.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, { values: ['--studies', '--sheet'] });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_DIR = resolve(ROOT, 'assets/sprites/c7-boss');
const GENERATOR = 'tools/spritegen v1 (c7-boss, b7 bomber trio)';
const writePng = (path: string, img: Img): void => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, encodePng(img)); };

/** Boss origin on the playfield (hoverYPx 100). */
export const BX = 135, BY = 100;
/** Ship offsets from the boss origin at rest (sim: wingmen at (±76, −22)). */
export const SHIP_AT: Readonly<Record<Ship, readonly [number, number]>> = { lead: [0, 0], wl: [-76, -22], wr: [76, -22] };
/** Ground shadow offset of the formation (45° lower-right). */
export const AIR_SHADOW = [24, 26] as const;

function shipFrame(ship: Ship, v: 'A' | 'B', bank: -1 | 0 | 1 = 0): Frame {
  const mesh = v === 'A' ? airframeA(ship) : airframeB(ship);
  const f = render(banked(scaled(mesh, shipScale(ship)), ship, bank), specOf(ship));
  if (v === 'A') { paintSilverPanels(f, ship, bank); cleanOrphans(f); }
  return f;
}

function studyScene(v: 'A' | 'B', banks: Readonly<Record<Ship, -1 | 0 | 1>> = { lead: 0, wl: 0, wr: 0 }): Img {
  const city = cityImage(270, 360, 3);
  const frames = (['wl', 'wr', 'lead'] as const).map((s) => [s, shipFrame(s, v, banks[s])] as const);
  for (const [s, f] of frames) { const sp = specOf(s); shadow(city, f, BX + SHIP_AT[s][0] + AIR_SHADOW[0], BY + SHIP_AT[s][1] + AIR_SHADOW[1], sp.ax, sp.ay, 0.62); }
  for (const [s, f] of frames) { const sp = specOf(s); blit(city, f, BX + SHIP_AT[s][0], BY + SHIP_AT[s][1], sp.ax, sp.ay); }
  return city;
}

if (MAIN && process.argv.includes('--studies')) {
  const out = process.argv[process.argv.indexOf('--studies') + 1]!;
  const a = studyScene('A'), b = studyScene('B');
  const a2 = studyScene('A', { lead: 1, wl: -1, wr: 1 });
  writePng(`${out}/studies-A-B-1x.png`, row([a, greyscale(a), a2, b, greyscale(b)], 6));
  writePng(`${out}/studies-A-B-2x.png`, scale(row([a, b], 6), 2));
  console.log('studies ->', out);
}

// ── Pack ────────────────────────────────────────────────────────────────────────────────────────────────────────────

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
export const BANK_SUFFIX = { [-1]: 'bm1', 0: 'b0', 1: 'bp1' } as const;
const BANKS = [-1, 0, 1] as const;
/** 9-direction set: d00 west .. d04 south .. d08 east (rotation of a south-facing mesh). */
const dirRot = (d: number) => -((d - 4) * Math.PI) / 8;
/** Tail gunner: 5 directions over the aft arc, d00 = aft-left (−60°) .. d04 = aft-right (+60°). */
export const TAIL_DIRS = 5;
const tailRot = (d: number) => ((d - 2) * Math.PI) / 6;
/** Break-up: 8 spin angles at 3 shrinking scales (the piece falling away from the camera). */
export const FALL_ANGLES = 8;
export const FALL_SCALES = [1, 0.78, 0.56] as const;
/** Where the falling wrecks break: the left wing outboard of this span (lead units). */
const BREAK_X = 24;

export function shipFrameT(ship: Ship, bank: -1 | 0 | 1, tier: Tier): Frame {
  const f = render(banked(scaled(airframeA(ship), shipScale(ship)), ship, bank), specOf(ship));
  paintSilverPanels(f, ship, bank);
  paintShipDamage(f, ship, bank, tier);
  cleanOrphans(f);
  return f;
}

/** Square frame that holds a mesh at any spin angle about the origin. */
function spinSize(mesh: Mesh): number {
  let r = 0;
  for (const t of mesh) for (const p of t.p) r = Math.max(r, Math.hypot(p[0], p[1]));
  return 2 * r + 6;
}

function wreckSpec(size: number): RenderSpec {
  const s = Math.ceil(size) | 1;
  return { w: s + 1, h: s + 1, ax: (s + 1) >> 1, ay: (s + 1) >> 1, coverage: 7, edgeStep: 1.2, noCrease: ['glass'], contrast: 'punchy', maxColours: 32, shadowReach: 40 };
}

export function buildItems(): { items: BuildItem[]; dirSets: { base: string; count: 9; replaces: string }[] } {
  const items: BuildItem[] = [];
  const push = (id: string, frame: Frame, ax: number, ay: number, tags: string[], o: Partial<BuildItem> = {}) =>
    items.push({ id, frame, anchorX: ax, anchorY: ay, layer: L3, silhouette: true, tags: ['boss', 'boss_c7', ...tags], ...o });

  // The three airframes: 3 bank frames x 4 cumulative damage tiers each.
  for (const ship of SHIPS) {
    const sp = specOf(ship);
    for (const tier of [0, 1, 2, 3] as const) for (const bank of BANKS) {
      const id = `v8b_c7_${ship}_t${tier}_${BANK_SUFFIX[bank]}`;
      let replaces: string | undefined;
      if (bank === 0 && ship === 'lead') replaces = tier === 0 ? 'boss_c7_hull' : `boss_c7_hull_scar_${tier}`;
      if (bank === 0 && tier === 0 && ship !== 'lead') replaces = ship === 'wl' ? 'boss_c7_wing_l' : 'boss_c7_wing_r';
      push(id, shipFrameT(ship, bank, tier), sp.ax, sp.ay, ['ship', ship, ...(tier ? ['damage'] : [])], { ...(replaces ? { replaces } : {}), extra: { ship, tier, bank } });
    }
  }

  // Break-ups: the fuselage section spinning down at 3 scales, and the snapped-off outer wing(s).
  for (const ship of SHIPS) {
    const k = shipScale(ship);
    const body = ship === 'lead' ? airframeA(ship, { brokenBoth: BREAK_X }) : airframeA(ship, { brokenLeft: BREAK_X });
    FALL_SCALES.forEach((fs, si) => {
      const kk = k * fs;
      const spec = wreckSpec(spinSize(scaled(body, kk)));
      for (let a = 0; a < FALL_ANGLES; a++) {
        const f = render(rotZ(scaled(body, kk), (a / FALL_ANGLES) * Math.PI * 2), spec);
        charWreck(f, 40 + si * 8 + a);
        cleanOrphans(f);
        push(`v8b_c7_${ship}_fall_s${si}_a${a}`, f, spec.ax, spec.ay, ['wreck', 'fall', ship], ship === 'lead' && si === 0 && a === 0 ? { replaces: 'boss_c7_hulk_split' } : {});
      }
    });
    const pieceL = airframeA(ship, { onlyLeftPiece: BREAK_X });
    // centre the piece on its own middle so it tumbles about itself
    const cx = -35, cy = 23;
    const piece = mapMesh(pieceL, (p) => [p[0] - cx, p[1] - cy, p[2]], (n) => n);
    const pspec = wreckSpec(spinSize(scaled(piece, k)));
    for (const side of ship === 'lead' ? ['l', 'r'] as const : ['l'] as const) {
      const pm = side === 'l' ? piece : mapMesh(piece, (p) => [-p[0], p[1], p[2]], (n) => [-n[0], n[1], n[2]]);
      for (let a = 0; a < FALL_ANGLES; a++) {
        const f = render(rotZ(scaled(pm, k), (a / FALL_ANGLES) * Math.PI * 2 * (side === 'l' ? -1 : 1)), pspec);
        charWreck(f, 90 + a);
        cleanOrphans(f);
        push(`v8b_c7_${ship}_piece_${side}_a${a}`, f, pspec.ax, pspec.ay, ['wreck', 'piece', ship]);
      }
    }
  }

  // Sim parts on the lead: glove ball-turrets (one 9-direction set for both), their wrecks, the bomb-bay core.
  for (let d = 0; d < 9; d++) push(`v8b_c7_turret_d${pad(d)}`, render(gloveTurretMesh(dirRot(d)), GLOVE_TURRET_SPEC), GLOVE_TURRET_SPEC.ax, GLOVE_TURRET_SPEC.ay, ['turret', 'direction'], { extra: { dir: d, dirs: 9, arcDeg: 180 } });
  push('v8b_c7_glove_wreck_0', render(gloveWreckMesh(0), GLOVE_WRECK_SPEC), GLOVE_WRECK_SPEC.ax, GLOVE_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_c7_turret_wreck', silhouette: false });
  push('v8b_c7_glove_wreck_1', render(gloveWreckMesh(1), GLOVE_WRECK_SPEC), GLOVE_WRECK_SPEC.ax, GLOVE_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_c7_turret_wreck_1', silhouette: false });
  for (const st of ['locked', 'bay', 'exposed'] as const) push(`v8b_c7_core_${st}`, render(coreMesh(st), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: `boss_c7_core_${st}` });
  push('v8b_c7_shutter_l', render(shutterMesh(-1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_c7_shutter_left', silhouette: false });
  push('v8b_c7_shutter_r', render(shutterMesh(1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_c7_shutter_right', silhouette: false });

  // Render-only gunners: dorsal power turrets (lead / wingman size) and tail guns, traversed by the overlay.
  for (let d = 0; d < 9; d++) {
    push(`v8b_c7_dorsal_d${pad(d)}`, render(dorsalMesh(dirRot(d)), DORSAL_SPEC), DORSAL_SPEC.ax, DORSAL_SPEC.ay, ['gunner', 'direction'], { silhouette: false, extra: { dir: d, dirs: 9 } });
    push(`v8b_c7_dorsal_s_d${pad(d)}`, render(dorsalMesh(dirRot(d), Math.max(0.62, WING_SCALE)), DORSAL_SPEC), DORSAL_SPEC.ax, DORSAL_SPEC.ay, ['gunner', 'direction'], { silhouette: false, extra: { dir: d, dirs: 9 } });
  }
  for (let d = 0; d < TAIL_DIRS; d++) {
    push(`v8b_c7_tail_d${pad(d)}`, render(tailMesh(tailRot(d)), TAIL_SPEC), TAIL_SPEC.ax, TAIL_SPEC.ay, ['gunner'], { silhouette: false, extra: { dir: d, dirs: TAIL_DIRS } });
    push(`v8b_c7_tail_s_d${pad(d)}`, render(tailMesh(tailRot(d), Math.max(0.64, WING_SCALE)), TAIL_SPEC), TAIL_SPEC.ax, TAIL_SPEC.ay, ['gunner'], { silhouette: false, extra: { dir: d, dirs: TAIL_DIRS } });
  }

  // FX: prop discs (the legacy thruster frames map onto the lead's prop disc), smoke, fire, lamps, shards.
  for (const [id, f, ax, ay] of fxFrames()) {
    const m = /^v8b_c7_prop_(\d)$/.exec(id);
    push(id, f, ax, ay, ['fx'], { silhouette: false, ...(m ? { replaces: `boss_c7_thruster_${m[1]}` } : {}) });
  }
  // A 1x1 transparent placeholder: the v0.8 rig draws the airframes through its overlay, and points the hull and
  // split-hulk slots at this so the renderer keeps calling the overlay without drawing a second copy.
  push('v8b_c7_blank', blank(1, 1), 0, 0, ['fx'], { silhouette: false });
  return {
    items,
    dirSets: [
      { base: 'v8b_c7_turret', count: 9, replaces: 'boss_c7_turret_l' },
      { base: 'v8b_c7_turret', count: 9, replaces: 'boss_c7_turret_r' },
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
  console.log(`${items.length} sprites -> ${OUT_DIR}/sheet.png (${png.length} bytes)`);
}
