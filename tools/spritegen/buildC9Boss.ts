#!/usr/bin/env node
// tools/spritegen/buildC9Boss.ts — Classic Stage 9 boss pack (`boss_c9_hovercraft_trio`, v0.8 b9): three Track L arctic
// assault hovercraft plus their code-painted boss-only FX. Writes assets/sprites/c9-boss/{sheet.png,manifest.json}.
//   node tools/spritegen/buildC9Boss.ts                    # build the pack
//   node tools/spritegen/buildC9Boss.ts --studies <dir>    # two full-size design studies A/B over the snowfield
//   node tools/spritegen/buildC9Boss.ts --sheet <dir>      # contact sheet of states over the snowfield
// Deterministic: no randomness beyond a fixed integer hash.

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, writePng } from '../gfx/png.mjs';
import { rotZ } from './mesh.ts';
import { render, silhouette, type Frame } from './render.ts';
import { blit, blitAdd, greyscale, row, scale, shadow, type Img } from './units/bossC3/compose.ts';
import { CMD, CMD_SPEC, ESC, ESC_ROT_SPEC, ESC_SPEC, SOCKETS, commandMesh, escortMesh, type Variant } from './units/bossC9/craft.ts';
import {
  CMD_DAMAGE, CMD_TEARS, CMD_WRECK_SPEC, ESC_DAMAGE, ESC_TEARS, ESC_WRECK_SPEC,
  commandWreckMesh, escortWreckMesh, paintDamage, renderWreck,
} from './units/bossC9/damage.ts';
import {
  crashBurst, crashScar, cushionFrame, flame, glow, lamp, rippleFrame, shadowFrom, smokePuff, snowPuff, sparks,
} from './units/bossC9/fx.ts';
import type { Signal } from './units/bossC9/lib.ts';
import {
  CORE_SPEC, ESC_TURRET_SPEC, GUN_SPEC, GUN_WRECK_SPEC, SHUTTER_SPEC,
  coreMesh, dir16, escTurretMesh, fanMesh, fanSpec, gunMesh, gunWreckMesh, shutterMesh,
} from './units/bossC9/parts.ts';
import { snowImage } from './units/bossC9/snow.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, { values: ['--studies', '--sheet'] });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_DIR = resolve(ROOT, 'assets/sprites/c9-boss');
const GENERATOR = 'tools/spritegen v1 (c9-boss, b9 hovercraft trio)';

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
/** Escort colour keys: `a` = port escort (amber), `g` = starboard escort (green). */
export const ESCORTS: readonly (readonly ['a' | 'g', Signal, string])[] = [['a', 'amber', 'boss_c9_escort_l'], ['g', 'green', 'boss_c9_escort_r']];
/** Frame counts (the runtime rig mirrors these; the test pins them). */
export const FRAMES = { fan: 6, cushion: 4, ripple: 4, snow: 6, fire: 4, smoke: 6, crash: 6, spin: 16, spark: 3 } as const;

/** Copy the opaque pixels of `over` onto `f` (same size). */
function overlayInto(f: Frame, over: Frame): void {
  for (let i = 0; i < f.w * f.h; i++) if (over.rgba[i * 4 + 3]) f.rgba.set(over.rgba.subarray(i * 4, i * 4 + 4), i * 4);
}

export function renderCommand(): Frame { return render(commandMesh('red'), CMD_SPEC); }
export function renderEscort(s: Signal): Frame { return render(escortMesh(s), ESC_SPEC); }

export function buildItems(): { items: BuildItem[]; dirSets: { base: string; count: 16; replaces: string }[] } {
  const items: BuildItem[] = [];
  const push = (id: string, frame: Frame, ax: number, ay: number, tags: string[], o: Partial<BuildItem> = {}) =>
    items.push({ id, frame, anchorX: ax, anchorY: ay, layer: L2, silhouette: true, tags: ['boss', 'boss_c9', ...tags], ...o });
  const fx = (id: string, f: Frame, ax = f.w >> 1, ay = f.h >> 1, extra: string[] = []) => push(id, f, ax, ay, ['fx', ...extra], { silhouette: false });

  // ── Command craft: hull, three cumulative damage overlays, shadow, cushion ring and skirt ripple
  const hull = renderCommand();
  const cmdGeo = { rx: CMD.rx, ry: CMD.ry, cy: CMD.cy };
  push('v8b_c9_hull', hull, CMD_SPEC.ax, CMD_SPEC.ay, ['hull'], { replaces: 'boss_c9_hull' });
  for (const t of [1, 2, 3] as const) {
    push(`v8b_c9_dmg_${t}`, paintDamage(hull, t, CMD_SPEC.ax, CMD_SPEC.ay, CMD_DAMAGE, CMD_TEARS, cmdGeo), CMD_SPEC.ax, CMD_SPEC.ay, ['scar'], { replaces: `boss_c9_hull_scar_${t}`, silhouette: false });
  }
  const cmdShadow = shadowFrom(hull);
  fx('v8b_c9_shadow_cmd', cmdShadow, CMD_SPEC.ax + 3, CMD_SPEC.ay + 3, ['shadow']);
  for (let k = 0; k < FRAMES.cushion; k++) {
    const f = cushionFrame(hull, k, FRAMES.cushion);
    push(`v8b_c9_cushion_cmd_${k}`, f, CMD_SPEC.ax + 6, CMD_SPEC.ay + 6, ['fx', 'cushion'], { silhouette: false, ...(k < 2 ? { replaces: `boss_c9_wake_${k}` } : {}) });
  }
  for (let k = 0; k < FRAMES.ripple; k++) fx(`v8b_c9_ripple_cmd_${k}`, rippleFrame(hull, CMD_SPEC.ax, CMD_SPEC.ay + CMD.cy, k, FRAMES.ripple, 22), CMD_SPEC.ax, CMD_SPEC.ay, ['ripple']);

  // ── Escorts (amber port, green starboard): hull, damage overlays, spin-out frames, wreck
  const escGeo = { rx: ESC.rx, ry: ESC.ry, cy: ESC.cy };
  let escShadowDone = false;
  for (const [k, s, legacy] of ESCORTS) {
    const e = renderEscort(s);
    push(`v8b_c9_escort_${k}`, e, ESC_SPEC.ax, ESC_SPEC.ay, ['hull', 'escort'], { replaces: legacy });
    for (const t of [1, 2, 3] as const) push(`v8b_c9_edmg_${k}_${t}`, paintDamage(e, t, ESC_SPEC.ax, ESC_SPEC.ay, ESC_DAMAGE, ESC_TEARS, escGeo), ESC_SPEC.ax, ESC_SPEC.ay, ['scar'], { silhouette: false });
    if (!escShadowDone) {
      escShadowDone = true;
      fx('v8b_c9_shadow_esc', shadowFrom(e), ESC_SPEC.ax + 3, ESC_SPEC.ay + 3, ['shadow']);
      for (let j = 0; j < FRAMES.cushion; j++) fx(`v8b_c9_cushion_esc_${j}`, cushionFrame(e, j, FRAMES.cushion), ESC_SPEC.ax + 6, ESC_SPEC.ay + 6, ['cushion']);
      for (let j = 0; j < FRAMES.ripple; j++) fx(`v8b_c9_ripple_esc_${j}`, rippleFrame(e, ESC_SPEC.ax, ESC_SPEC.ay + ESC.cy, j, FRAMES.ripple, 16), ESC_SPEC.ax, ESC_SPEC.ay, ['ripple']);
    }
    // 16 hull headings for the spin-out (r00 = bow north, clockwise), burnt and torn
    for (let r = 0; r < FRAMES.spin; r++) {
      const rot = (r * Math.PI) / 8;
      const f = render(rotZ(escortMesh(s), rot), ESC_ROT_SPEC);
      overlayInto(f, paintDamage(f, 3, ESC_ROT_SPEC.ax, ESC_ROT_SPEC.ay, ESC_DAMAGE, ESC_TEARS, escGeo, rot));
      push(`v8b_c9_spin_${k}_r${pad(r)}`, f, ESC_ROT_SPEC.ax, ESC_ROT_SPEC.ay, ['spin', 'direction'], { silhouette: false, extra: { dir: r, dirs: 16 } });
    }
    const slew = k === 'a' ? -2.3 : 2.0;
    const ew = renderWreck(escortWreckMesh(s, slew), ESC_WRECK_SPEC, k === 'a' ? 5 : 6);
    overlayInto(ew, paintDamage(ew, 3, ESC_WRECK_SPEC.ax, ESC_WRECK_SPEC.ay, ESC_DAMAGE, ESC_TEARS, escGeo, slew));
    push(`v8b_c9_ewreck_${k}`, ew, ESC_WRECK_SPEC.ax, ESC_WRECK_SPEC.ay, ['hulk', 'escort'], { silhouette: false });
    // escort forward turret: render-only traverse, 16 directions (d08 = south)
    for (let d = 0; d < 16; d++) push(`v8b_c9_eturret_${k}_d${pad(d)}`, render(escTurretMesh(dir16(d), s), ESC_TURRET_SPEC), ESC_TURRET_SPEC.ax, ESC_TURRET_SPEC.ay, ['turret', 'direction'], { silhouette: false, extra: { dir: d, dirs: 16 } });
  }

  // ── Command deck guns (sim parts gun_l / gun_r): one 16-direction set
  for (let d = 0; d < 16; d++) push(`v8b_c9_gun_d${pad(d)}`, render(gunMesh(dir16(d)), GUN_SPEC), GUN_SPEC.ax, GUN_SPEC.ay, ['turret', 'direction'], { extra: { dir: d, dirs: 16 } });
  push('v8b_c9_gun_wreck_0', render(gunWreckMesh(0), GUN_WRECK_SPEC), GUN_WRECK_SPEC.ax, GUN_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_c9_turret_wreck', silhouette: false });
  push('v8b_c9_gun_wreck_1', render(gunWreckMesh(1), GUN_WRECK_SPEC), GUN_WRECK_SPEC.ax, GUN_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_c9_turret_wreck_1', silhouette: false });

  // ── Core and shutters
  push('v8b_c9_core_locked', render(coreMesh('locked'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_c9_core_locked' });
  push('v8b_c9_core_bay', render(coreMesh('bay'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_c9_core_bay' });
  push('v8b_c9_core_exposed', render(coreMesh('exposed'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_c9_core_exposed' });
  push('v8b_c9_shutter_l', render(shutterMesh(-1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_c9_shutter_left', silhouette: false });
  push('v8b_c9_shutter_r', render(shutterMesh(1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_c9_shutter_right', silhouette: false });

  // ── Fan rotors (the shroud re-rendered with blades: pixel-exact over the hull's own shroud)
  for (const [pre, r, h] of [['fan', CMD.fanR, 10], ['efan', ESC.fanR, 8]] as const) {
    const spec = fanSpec(r);
    for (let k = 0; k < FRAMES.fan; k++) push(`v8b_c9_${pre}_${k}`, render(fanMesh(r, h, (k / FRAMES.fan) * (Math.PI / 2)), spec), spec.ax, spec.ay, ['fan'], { silhouette: false });
    push(`v8b_c9_${pre}_dead`, render(fanMesh(r, h, 0.3, 'dead'), spec), spec.ax, spec.ay, ['fan'], { silhouette: false });
  }

  // ── The command craft's crash wreck (drawn whole as the split hulk)
  const cw = renderWreck(commandWreckMesh('red'), CMD_WRECK_SPEC, 3);
  overlayInto(cw, paintDamage(cw, 3, CMD_WRECK_SPEC.ax, CMD_WRECK_SPEC.ay, CMD_DAMAGE, CMD_TEARS, cmdGeo, 0.12));
  push('v8b_c9_wreck', cw, CMD_WRECK_SPEC.ax, CMD_WRECK_SPEC.ay, ['hulk'], { replaces: 'boss_c9_hulk_split' });

  // ── FX
  for (let k = 0; k < FRAMES.snow; k++) fx(`v8b_c9_snow_${k}`, snowPuff(k, 1));
  for (let k = 0; k < FRAMES.fire; k++) { const f = flame(k, false); fx(`v8b_c9_fire_${k}`, f, f.w >> 1, f.h - 2); }
  for (let k = 0; k < FRAMES.fire; k++) { const f = flame(k, true); fx(`v8b_c9_bigfire_${k}`, f, f.w >> 1, f.h - 2); }
  for (let k = 0; k < FRAMES.smoke; k++) fx(`v8b_c9_smoke_${k}`, smokePuff(k, false, false));
  for (let k = 0; k < FRAMES.smoke; k++) fx(`v8b_c9_soot_${k}`, smokePuff(k, true, false));
  for (let k = 0; k < FRAMES.smoke; k++) fx(`v8b_c9_bigsoot_${k}`, smokePuff(k, true, true));
  for (let k = 0; k < FRAMES.crash; k++) fx(`v8b_c9_crash_${k}`, crashBurst(k));
  fx('v8b_c9_scar_cmd', crashScar(64, 76, 1), undefined, undefined, ['ground']);
  fx('v8b_c9_scar_esc', crashScar(46, 48, 2), undefined, undefined, ['ground']);
  for (let k = 0; k < FRAMES.spark; k++) fx(`v8b_c9_spark_${k}`, sparks(k));
  fx('v8b_c9_glow_amber', glow(9, 'core_amber', 3), undefined, undefined, ['glow']);
  fx('v8b_c9_glow_core', glow(20, 'core_amber', 3), undefined, undefined, ['glow']);
  fx('v8b_c9_glow_red', glow(5, 'livery_red', 4), undefined, undefined, ['glow']);
  fx('v8b_c9_glow_lamp', glow(4, 'livery_ivory', 4), undefined, undefined, ['glow']);
  for (const [id, ramp] of [['red', 'livery_red'], ['white', 'livery_ivory'], ['amber', 'scout_amber'], ['green', 'pickup_emerald']] as const) fx(`v8b_c9_lamp_${id}`, lamp(ramp), 1, 1, ['lamp']);
  fx('v8b_c9_lamp_off', lamp(null), 1, 1, ['lamp']);

  return {
    items,
    dirSets: [
      { base: 'v8b_c9_gun', count: 16, replaces: 'boss_c9_gun_l' },
      { base: 'v8b_c9_gun', count: 16, replaces: 'boss_c9_gun_r' },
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
  console.log(`${items.length} sprites -> ${OUT_DIR}/sheet.png`);
}

// ── Evidence (own art only): studies and contact sheets over the Stage 9 snowfield ──────────────────────────────────

/** Playfield position of the boss origin (hoverYPx 100). */
const BX = 135, BY = 100;

function studyScene(v: Variant): { scene: Img; sil: Img } {
  const scene = snowImage();
  const c = render(commandMesh('red', v), CMD_SPEC);
  const esc = ESCORTS.map(([, s]) => render(escortMesh(s, v), ESC_SPEC));
  const pos = [[-80, 26], [74, 16]] as const;
  shadow(scene, c, BX + 10, BY + 13, CMD_SPEC.ax, CMD_SPEC.ay, 0.42);
  esc.forEach((e, i) => shadow(scene, e, BX + pos[i]![0] + 8, BY + pos[i]![1] + 11, ESC_SPEC.ax, ESC_SPEC.ay, 0.42));
  blit(scene, c, BX, BY, CMD_SPEC.ax, CMD_SPEC.ay);
  esc.forEach((e, i) => blit(scene, e, BX + pos[i]![0], BY + pos[i]![1], ESC_SPEC.ax, ESC_SPEC.ay));
  for (const [gx, gy] of SOCKETS.guns) { const g = render(gunMesh(dir16(gx < 0 ? 9 : 7)), GUN_SPEC); blit(scene, g, BX + gx, BY + gy, GUN_SPEC.ax, GUN_SPEC.ay); }
  const core = render(coreMesh('locked'), CORE_SPEC);
  blit(scene, core, BX + SOCKETS.core[0], BY + SOCKETS.core[1], CORE_SPEC.ax, CORE_SPEC.ay);
  const sil = snowImage();
  shadow(sil, silhouette(c), BX, BY, CMD_SPEC.ax, CMD_SPEC.ay, 1);
  esc.forEach((e, i) => shadow(sil, silhouette(e), BX + pos[i]![0], BY + pos[i]![1], ESC_SPEC.ax, ESC_SPEC.ay, 1));
  return { scene, sil };
}

if (MAIN && process.argv.includes('--studies')) {
  const out = process.argv[process.argv.indexOf('--studies') + 1]!;
  const a = studyScene('A'), b = studyScene('B');
  writePng(`${out}/studies-A-B-1x.png`, row([a.sil, a.scene, greyscale(a.scene), b.sil, b.scene, greyscale(b.scene)], 6));
  writePng(`${out}/studies-A-B-2x.png`, scale(row([a.scene, greyscale(a.scene), b.scene, greyscale(b.scene)], 6), 2));
  console.log('studies ->', out);
}

/** Contact-sheet scene: 'full' | 'one' (port escort crashed) | 'near' (escorts and guns gone, core open) | 'wreck'. */
export function sceneOf(state: 'full' | 'one' | 'near' | 'wreck', k: number, byId: Map<string, BuildItem>): Img {
  const img = snowImage(270, 360, k * 2);
  const put = (id: string, x: number, y: number, alpha = 1) => { const it = byId.get(id)!; blit(img, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, alpha); };
  const add = (id: string, x: number, y: number, alpha: number) => { const it = byId.get(id)!; blitAdd(img, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, alpha); };
  if (state === 'wreck') {
    put('v8b_c9_scar_cmd', 0, 4, 0.9);
    put('v8b_c9_shadow_cmd', 3, 4, 0.34);
    put('v8b_c9_wreck', 0, 0);
    for (const [i, [x, y]] of ([[-10, -6], [18, 14], [-22, 30]] as const).entries()) { put(`v8b_c9_bigfire_${(k + i) & 3}`, x, y); put(`v8b_c9_bigsoot_${(k + i * 2) % 6}`, x + 6, y - 18, 0.9); }
    return img;
  }
  const tier = state === 'full' ? 0 : state === 'one' ? 1 : 3;
  const escAlive = state === 'full' ? [true, true] : state === 'one' ? [false, true] : [false, false];
  const escPos = [[-80, 26], [74, 16]] as const;
  // escort wrecks (crashed and left behind on the ice)
  escAlive.forEach((alive, i) => {
    if (alive) return;
    const [ek] = ESCORTS[i]!;
    const [x, y] = [escPos[i]![0] - (i ? -14 : 14), escPos[i]![1] + 120];
    put('v8b_c9_scar_esc', x, y, 0.9);
    put(`v8b_c9_ewreck_${ek}`, x, y);
    put(`v8b_c9_fire_${(k + i) & 3}`, x - 4, y + 2);
    put(`v8b_c9_soot_${(k + i) % 6}`, x + 2, y - 12, 0.9);
  });
  // plume puffs trailing behind each live craft
  const crafts: [number, number, number][] = [[0, 0, 1]];
  escAlive.forEach((a, i) => { if (a) crafts.push([escPos[i]![0], escPos[i]![1], 0.66]); });
  for (const [cx, cy, sz] of crafts) {
    for (let j = 0; j < 7; j++) {
      const u = (j * 5 + k * 2) % 30;
      const side = j % 2 ? 1 : -1;
      put(`v8b_c9_snow_${Math.min(5, Math.floor(u / 5))}`, Math.round(cx + side * (10 + u * 0.9) * sz), Math.round(cy + (54 + u * 1.6) * sz), 0.9);
    }
  }
  put('v8b_c9_shadow_cmd', 10, 13, 0.38);
  escAlive.forEach((a, i) => { if (a) put('v8b_c9_shadow_esc', escPos[i]![0] + 8, escPos[i]![1] + 11, 0.38); });
  put(`v8b_c9_cushion_cmd_${k % 4}`, 0, 0);
  escAlive.forEach((a, i) => { if (a) put(`v8b_c9_cushion_esc_${k % 4}`, escPos[i]![0], escPos[i]![1]); });
  put('v8b_c9_hull', 0, 0);
  put(`v8b_c9_ripple_cmd_${k % 4}`, 0, 0);
  if (tier) put(`v8b_c9_dmg_${tier}`, 0, 0);
  CMD.fans.forEach(([fx2, fy], i) => put(tier >= 3 && i === 0 ? 'v8b_c9_fan_dead' : `v8b_c9_fan_${(k + i * 2) % 6}`, fx2, fy));
  SOCKETS.guns.forEach(([gx, gy], i) => {
    if (state === 'near') put(`v8b_c9_gun_wreck_${i}`, gx, gy);
    else put(`v8b_c9_gun_d${pad(gx < 0 ? 9 : 7)}`, gx, gy);
  });
  put(state === 'near' ? 'v8b_c9_core_exposed' : 'v8b_c9_core_locked', SOCKETS.core[0], SOCKETS.core[1]);
  if (state === 'near') add('v8b_c9_glow_core', SOCKETS.core[0], SOCKETS.core[1], 0.35);
  escAlive.forEach((a, i) => {
    if (!a) return;
    const [ek] = ESCORTS[i]!;
    const [x, y] = escPos[i]!;
    put(`v8b_c9_escort_${ek}`, x, y);
    put(`v8b_c9_ripple_esc_${k % 4}`, x, y);
    if (state === 'one') put(`v8b_c9_edmg_${ek}_2`, x, y);
    ESC.fans.forEach(([fx2, fy], j) => put(`v8b_c9_efan_${(k + j * 3) % 6}`, x + fx2, y + fy));
    put(`v8b_c9_eturret_${ek}_d${pad(i ? 7 : 9)}`, x + ESC.turret[0], y + ESC.turret[1]);
  });
  if (tier >= 3) {
    put(`v8b_c9_bigfire_${k & 3}`, CMD.fans[0][0], CMD.fans[0][1]);
    put(`v8b_c9_bigsoot_${k % 6}`, CMD.fans[0][0] + 4, CMD.fans[0][1] - 14, 0.9);
    put(`v8b_c9_fire_${(k + 1) & 3}`, 10, -14);
  }
  return img;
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
  const spins = ['a', 'g'].map((k) => { const img = snowImage(16 * 52, 104); for (let r = 0; r < 16; r++) { const it = byId.get(`v8b_c9_spin_${k}_r${pad(r)}`)!; blit(img, it.frame, 26 + r * 52, 52, it.anchorX, it.anchorY); } return img; });
  writePng(`${out}/spin-frames-1x.png`, row(spins, 4));
  console.log('sheet ->', out);
}
