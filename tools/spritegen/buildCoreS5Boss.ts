#!/usr/bin/env node
// tools/spritegen/buildCoreS5Boss.ts — Core Sector 5 boss pack (`boss_s5_cryo_carrier`, v0.8 wave 4 task k5): the
// Track L arctic crawler-carrier plus its code-painted boss-only FX. Writes assets/sprites/core-s5-boss/{sheet.png,manifest.json}.
//   node tools/spritegen/buildCoreS5Boss.ts                    # build the pack
//   node tools/spritegen/buildCoreS5Boss.ts --check            # compare the final pack including NB3 overlays
//   node tools/spritegen/buildCoreS5Boss.ts --studies <dir>    # two full-size design studies A/B over the snowfield
//   node tools/spritegen/buildCoreS5Boss.ts --sheet <dir>      # contact sheet of states over the snowfield
// Deterministic: no randomness beyond a fixed integer hash.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSpriteSheet, decodePng, encodePng, pngPixelsEqual, readPng, writePng } from '../gfx/png.mjs';
import { render, silhouette, type Frame } from './render.ts';
import { blit, blitAdd, greyscale, row, scale, shadow, type Img } from './units/bossC3/compose.ts';
import { DAMAGE, TANK_RUPTURES, WRECK_HULL_SPEC, paintDamage, renderWreck } from './units/bossS5/damage.ts';
import {
  bayFrame, crashBurst, cropFrame, flame, glow, iceCracks, iceHole, lamp, shadowFrom, sinkFrame, smokePuff, sparks, sprayFrame, vapourPuff, ventJet,
} from './units/bossS5/fx.ts';
import { GEO, HULL_SPEC, SOCKETS, hullMesh, trackRect, type Variant } from './units/bossS5/hull.ts';
import {
  CORE_SPEC, GUN_SPEC, MORTAR_SPEC, PYLON_SPEC, SHUTTER_SPEC, WRECK_SPEC,
  coreMesh, dir16, gunMesh, mortarMesh, paintCrystal, pylonMesh, pylonWreckMesh, shutterMesh, turretWreckMesh,
} from './units/bossS5/parts.ts';
import { arcticImage } from './units/bossS5/snow.ts';
import { cleanOrphans } from './units/bossS5/lib.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, { flags: ['--check'], values: ['--studies', '--sheet'] });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_DIR = resolve(ROOT, 'assets/sprites/core-s5-boss');
const GENERATOR = 'tools/spritegen v1 (core-s5-boss, k5 cryo crawler-carrier)';

/** Native-1x anchor rule for a PixelLab part: top-centre, base-centre or centre. */
type PlAnchor = 'top' | 'base' | 'center';
/**
 * W2B (PixelLab) bespoke Boss Rig v2 parts: cleaned native-1x sources committed under `pl_sources/<id>.png` (curated by
 * `tools/artgen/pixellab_w2b_boss_s4_s5.mjs`; this build never calls PixelLab). The three orbiting frost mirrors are
 * faceted cryo-reflector drones (intact, cracked under half HP, wreck) and the Cryo-Pump (`pylon_l`) is an armoured
 * cryogenic manifold (intact, venting while it regrows a mirror, wreck). Drawn by
 * `src/render/bossVisualsCore/s5CryoCarrier.ts`.
 */
export const PL_PARTS: readonly { id: string; anchor: PlAnchor; tags: string[]; silhouette: boolean }[] = [
  { id: 'v8b_s5_mirror', anchor: 'center', tags: ['turret', 'mirror'], silhouette: true },
  { id: 'v8b_s5_mirror_cracked', anchor: 'center', tags: ['turret', 'mirror', 'cracked'], silhouette: true },
  { id: 'v8b_s5_mirror_wreck', anchor: 'center', tags: ['wreck', 'mirror'], silhouette: false },
  { id: 'v8b_s5_pump', anchor: 'center', tags: ['pylon', 'pump'], silhouette: true },
  { id: 'v8b_s5_pump_active', anchor: 'center', tags: ['pylon', 'pump', 'active'], silhouette: true },
  { id: 'v8b_s5_pump_wreck', anchor: 'center', tags: ['wreck', 'pump'], silhouette: false },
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
/** Frame counts (the runtime rig mirrors these; the test pins them). */
export const FRAMES = { track: 4, bay: 4, spray: 6, vapour: 6, jet: 4, fire: 4, smoke: 6, burst: 6, spark: 3, crack: 4, sink: 4 } as const;

export function renderHull(v: Variant = 'A', k = 0): Frame { return render(hullMesh(v, k), HULL_SPEC); }

export function buildItems(): { items: BuildItem[]; dirSets: { base: string; count: 16; replaces: string }[] } {
  const items: BuildItem[] = [];
  const push = (id: string, frame: Frame, ax: number, ay: number, tags: string[], o: Partial<BuildItem> = {}) =>
    items.push({ id, frame, anchorX: ax, anchorY: ay, layer: L2, silhouette: true, tags: ['boss', 'boss_s5', ...tags], ...o });
  const fx = (id: string, f: Frame, ax = f.w >> 1, ay = f.h >> 1, extra: string[] = []) => push(id, f, ax, ay, ['fx', ...extra], { silhouette: false });

  // ── Hull, cumulative damage overlays, ground shadow
  const hull = renderHull('A', 0);
  push('v8b_s5_hull', hull, HULL_SPEC.ax, HULL_SPEC.ay, ['hull'], { replaces: 'boss_s5_hull' });
  for (const t of [1, 2, 3] as const) push(`v8b_s5_dmg_${t}`, paintDamage(hull, t, HULL_SPEC.ax, HULL_SPEC.ay), HULL_SPEC.ax, HULL_SPEC.ay, ['scar'], { replaces: `boss_s5_hull_scar_${t}`, silhouette: false });
  push('v8b_s5_shadow', shadowFrom(hull), HULL_SPEC.ax + 3, HULL_SPEC.ay + 3, ['fx', 'shadow']);

  // ── Track top runs: the hull re-rendered at each grouser phase and cut to each track (pixel-exact over the hull)
  for (let k = 0; k < FRAMES.track; k++) {
    const f = k === 0 ? hull : renderHull('A', k);
    for (const [s, sx] of [['l', -1], ['r', 1]] as const) {
      const c = cropFrame(f, HULL_SPEC.ax, HULL_SPEC.ay, trackRect(sx));
      push(`v8b_s5_track_${s}_${k}`, c.frame, c.ax, c.ay, ['track'], { silhouette: false, ...(s === 'l' ? { replaces: `boss_s5_treads_${k}` } : {}) });
    }
  }

  // ── Turrets: aft heavy cannons (fl/fr) and bow cryo-mortars (rl/rr), 16 directions each
  for (let d = 0; d < 16; d++) push(`v8b_s5_gun_d${pad(d)}`, render(gunMesh(dir16(d)), GUN_SPEC), GUN_SPEC.ax, GUN_SPEC.ay, ['turret', 'direction'], { extra: { dir: d, dirs: 16 } });
  for (let d = 0; d < 16; d++) push(`v8b_s5_mortar_d${pad(d)}`, render(mortarMesh(dir16(d)), MORTAR_SPEC), MORTAR_SPEC.ax, MORTAR_SPEC.ay, ['turret', 'direction'], { extra: { dir: d, dirs: 16 } });
  push('v8b_s5_turret_wreck_0', render(turretWreckMesh(0), WRECK_SPEC), WRECK_SPEC.ax, WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_s5_turret_wreck', silhouette: false });
  push('v8b_s5_turret_wreck_1', render(turretWreckMesh(1), WRECK_SPEC), WRECK_SPEC.ax, WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_s5_turret_wreck_1', silhouette: false });

  // ── Cryo pylons (static emitters) and their wreck
  const pylon = render(pylonMesh(), PYLON_SPEC);
  paintCrystal(pylon, PYLON_SPEC.ax, PYLON_SPEC.ay);
  cleanOrphans(pylon);
  push('v8b_s5_pylon_l', pylon, PYLON_SPEC.ax, PYLON_SPEC.ay, ['pylon'], { replaces: 'boss_s5_pylon_l' });
  push('v8b_s5_pylon_r', pylon, PYLON_SPEC.ax, PYLON_SPEC.ay, ['pylon'], { replaces: 'boss_s5_pylon_r' });
  push('v8b_s5_pylon_wreck', render(pylonWreckMesh(), WRECK_SPEC), WRECK_SPEC.ax, WRECK_SPEC.ay, ['wreck'], { silhouette: false });

  // ── Core and shutters
  push('v8b_s5_core_locked', render(coreMesh('locked'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_s5_core_locked' });
  push('v8b_s5_core_bay', render(coreMesh('bay'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_s5_core_bay' });
  push('v8b_s5_core_exposed', render(coreMesh('exposed'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_s5_core_exposed' });
  push('v8b_s5_shutter_l', render(shutterMesh(-1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_s5_shutter_left', silhouette: false });
  push('v8b_s5_shutter_r', render(shutterMesh(1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_s5_shutter_right', silhouette: false });

  // ── The wreck (drawn whole as the split hulk), its ice hole, crack frames and the sinking water line
  const wreck = renderWreck();
  push('v8b_s5_wreck', wreck, WRECK_HULL_SPEC.ax, WRECK_HULL_SPEC.ay, ['hulk'], { replaces: 'boss_s5_hulk_split' });
  fx('v8b_s5_icehole', iceHole(104, 90, 3), undefined, undefined, ['ground']);
  for (let k = 0; k < FRAMES.crack; k++) fx(`v8b_s5_crack_${k}`, iceCracks(96, 80, k, FRAMES.crack, 8), undefined, undefined, ['ground']);
  for (let k = 0; k < FRAMES.sink; k++) fx(`v8b_s5_sink_${k}`, sinkFrame(wreck, k, FRAMES.sink, 4), WRECK_HULL_SPEC.ax, WRECK_HULL_SPEC.ay, ['sink']);

  // ── Machinery and FX
  for (let k = 0; k < FRAMES.bay; k++) fx(`v8b_s5_bay_${k}`, bayFrame(k, FRAMES.bay), 8, 6, ['bay']);
  for (let k = 0; k < FRAMES.spray; k++) { const f = sprayFrame(k, FRAMES.spray); fx(`v8b_s5_spray_${k}`, f, f.w >> 1, 0); }
  for (let k = 0; k < FRAMES.vapour; k++) fx(`v8b_s5_vapour_${k}`, vapourPuff(k));
  for (let k = 0; k < FRAMES.jet; k++) { fx(`v8b_s5_jet_e_${k}`, ventJet(k, 1), 0, 9); fx(`v8b_s5_jet_w_${k}`, ventJet(k, -1), 29, 9); }
  for (let k = 0; k < FRAMES.fire; k++) { const f = flame(k, false); fx(`v8b_s5_fire_${k}`, f, f.w >> 1, f.h - 2); }
  for (let k = 0; k < FRAMES.fire; k++) { const f = flame(k, true); fx(`v8b_s5_bigfire_${k}`, f, f.w >> 1, f.h - 2); }
  for (let k = 0; k < FRAMES.smoke; k++) fx(`v8b_s5_smoke_${k}`, smokePuff(k, false, false));
  for (let k = 0; k < FRAMES.smoke; k++) fx(`v8b_s5_soot_${k}`, smokePuff(k, true, false));
  for (let k = 0; k < FRAMES.smoke; k++) fx(`v8b_s5_bigsoot_${k}`, smokePuff(k, true, true));
  for (let k = 0; k < FRAMES.burst; k++) fx(`v8b_s5_burst_${k}`, crashBurst(k));
  for (let k = 0; k < FRAMES.spark; k++) fx(`v8b_s5_spark_${k}`, sparks(k));
  fx('v8b_s5_glow_core', glow(22, 'glass', 3), undefined, undefined, ['glow']);
  fx('v8b_s5_glow_pylon', glow(7, 'cryo_frost', 4), undefined, undefined, ['glow']);
  fx('v8b_s5_glow_amber', glow(9, 'core_amber', 3), undefined, undefined, ['glow']);
  fx('v8b_s5_glow_red', glow(5, 'livery_red', 4), undefined, undefined, ['glow']);
  fx('v8b_s5_glow_lamp', glow(4, 'livery_ivory', 4), undefined, undefined, ['glow']);
  for (const [id, ramp] of [['red', 'livery_red'], ['white', 'livery_ivory'], ['amber', 'scout_amber']] as const) fx(`v8b_s5_lamp_${id}`, lamp(ramp), 1, 1, ['lamp']);
  fx('v8b_s5_lamp_off', lamp(null), 1, 1, ['lamp']);

  // W2B PixelLab bespoke parts (native 1x, committed pl_sources/)
  for (const p of PL_PARTS) {
    const f = plFrame(p.id);
    const [ax, ay] = plAnchor(f, p.anchor);
    push(p.id, f, ax, ay, p.tags, { silhouette: p.silhouette, pl: true });
  }
  return {
    items,
    dirSets: [
      { base: 'v8b_s5_gun', count: 16, replaces: 'boss_s5_turret_fl' },
      { base: 'v8b_s5_gun', count: 16, replaces: 'boss_s5_turret_fr' },
      { base: 'v8b_s5_mortar', count: 16, replaces: 'boss_s5_turret_rl' },
      { base: 'v8b_s5_mortar', count: 16, replaces: 'boss_s5_turret_rr' },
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

/** The PixelLab builder needs the pre-overlay frames. The CLI builds the final pack. */
export function buildPack(withNb3 = false): { png: Uint8Array; manifestText: string; count: number } {
  const { items, dirSets } = buildItems();
  if (withNb3) {
    const dir = resolve(OUT_DIR, 'nb3_sources');
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.png'))) {
      const index = items.findIndex((it) => it.id + '.png' === file);
      const item = items[index];
      const img = readPng(resolve(dir, file));
      if (!item || item.frame.w !== img.width || item.frame.h !== img.height) throw new Error(`Invalid NB3 overlay: ${file}`);
      // Preserve the Track L silhouette lock enforced by apply_nb3_boss.mjs.
      if (!item.tags.includes('scar')) {
        for (let i = 3; i < img.data.length; i += 4) {
          if (img.data[i] !== item.frame.rgba[i]) throw new Error(`NB3 alpha drift: ${file}`);
        }
      }
      // The two pylons share a Track L frame but have distinct NB3 paint.
      items[index] = { ...item, frame: { ...item.frame, rgba: img.data } };
    }
  }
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
  const { png, manifestText, count } = buildPack(true);
  const sheet = resolve(OUT_DIR, 'sheet.png');
  const manifest = resolve(OUT_DIR, 'manifest.json');
  if (process.argv.includes('--check')) {
    checkSpriteSheet('core-s5-boss', readFileSync(sheet), png, readFileSync(manifest, 'utf8'), manifestText);
    console.log(`${count} sprites verified`);
  } else {
    // Keep the committed encoding and its digest on metadata-only rebuilds.
    const current = existsSync(sheet) && readFileSync(sheet);
    const metadata = JSON.parse(manifestText);
    if (current && pngPixelsEqual(current, png).equal) metadata.imageSha256 = createHash('sha256').update(current).digest('hex');
    else writeFileSync(sheet, png);
    writeFileSync(manifest, JSON.stringify(metadata, null, 1) + '\n');
    console.log(`${count} sprites -> ${sheet}`);
  }
}

// ── Evidence (own art only): studies and contact sheets over the arctic snowfield ─────────────────────────────────────

/** Playfield position of the boss origin (hover y 90 px). */
const BX = 135, BY = 92;

function studyScene(v: Variant): { scene: Img; sil: Img } {
  const scene = arcticImage();
  const h = renderHull(v);
  shadow(scene, h, BX + 6, BY + 7, HULL_SPEC.ax, HULL_SPEC.ay, 0.42);
  blit(scene, h, BX, BY, HULL_SPEC.ax, HULL_SPEC.ay);
  for (const [k, [x, y]] of Object.entries(SOCKETS.turrets)) {
    const front = k.startsWith('f');
    const f = render(front ? gunMesh(dir16(8)) : mortarMesh(dir16(8)), front ? GUN_SPEC : MORTAR_SPEC);
    blit(scene, f, BX + x, BY + y, front ? GUN_SPEC.ax : MORTAR_SPEC.ax, front ? GUN_SPEC.ay : MORTAR_SPEC.ay);
  }
  for (const [x, y] of Object.values(SOCKETS.pylons)) { const p = render(pylonMesh(), PYLON_SPEC); paintCrystal(p, PYLON_SPEC.ax, PYLON_SPEC.ay); cleanOrphans(p); blit(scene, p, BX + x, BY + y, PYLON_SPEC.ax, PYLON_SPEC.ay); }
  blit(scene, render(coreMesh('locked'), CORE_SPEC), BX, BY, CORE_SPEC.ax, CORE_SPEC.ay);
  const sil = arcticImage();
  shadow(sil, silhouette(h), BX, BY, HULL_SPEC.ax, HULL_SPEC.ay, 1);
  return { scene, sil };
}

if (MAIN && process.argv.includes('--studies')) {
  const out = process.argv[process.argv.indexOf('--studies') + 1]!;
  const a = studyScene('A'), b = studyScene('B');
  writePng(`${out}/studies-A-B-1x.png`, row([a.sil, a.scene, greyscale(a.scene), b.sil, b.scene, greyscale(b.scene)], 6));
  writePng(`${out}/studies-A-B-2x.png`, scale(row([a.scene, greyscale(a.scene), b.scene, greyscale(b.scene)], 6), 2));
  console.log('studies ->', out);
}

/** Contact-sheet scene: 'full' | 'mid' (tier 2, fl turret and port pylon down) | 'near' (all parts gone, core open) | 'wreck'. */
export function sceneOf(state: 'full' | 'mid' | 'near' | 'wreck', k: number, byId: Map<string, BuildItem>, bg?: Img): Img {
  const img = bg ? { width: bg.width, height: bg.height, data: Uint8Array.from(bg.data) } : arcticImage(270, 360, k * 2);
  const put = (id: string, x: number, y: number, alpha = 1) => { const it = byId.get(id)!; blit(img, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, alpha); };
  const add = (id: string, x: number, y: number, alpha: number) => { const it = byId.get(id)!; blitAdd(img, it.frame, BX + x, BY + y, it.anchorX, it.anchorY, alpha); };
  if (state === 'wreck') {
    put('v8b_s5_icehole', 0, 2);
    put('v8b_s5_wreck', 0, 0);
    put('v8b_s5_sink_2', 0, 0);
    for (const [i, [x, y]] of ([[-12, -10], [22, 14], [-40, 24]] as const).entries()) { put(`v8b_s5_bigfire_${(k + i) & 3}`, x, y); put(`v8b_s5_bigsoot_${(k + i * 2) % 6}`, x + 6, y - 18, 0.9); }
    return img;
  }
  const tier = state === 'full' ? 0 : state === 'mid' ? 2 : 3;
  for (const sx of [-1, 1]) put(`v8b_s5_spray_${k % 6}`, sx * GEO.trackX, GEO.trackY1 + 1, 0.9);
  put('v8b_s5_shadow', 6, 7, 0.5);
  put('v8b_s5_hull', 0, 0);
  for (const s of ['l', 'r']) put(`v8b_s5_track_${s}_${k % 4}`, 0, 0);
  if (tier) put(`v8b_s5_dmg_${tier}`, 0, 0);
  GEO.bays.forEach(([x, y], i) => put(`v8b_s5_bay_${i === 0 && state === 'full' ? 3 : 0}`, x, y));
  const dead = state === 'near' ? ['fl', 'fr', 'rl', 'rr', 'l', 'r'] : state === 'mid' ? ['fl', 'l'] : [];
  for (const [key, [x, y]] of Object.entries(SOCKETS.turrets)) {
    if (dead.includes(key)) put(`v8b_s5_turret_wreck_${key.endsWith('l') ? 0 : 1}`, x, y);
    else put(`v8b_s5_${key.startsWith('f') ? 'gun' : 'mortar'}_d${pad(key.endsWith('l') ? 9 : 7)}`, x, y);
  }
  for (const [key, [x, y]] of Object.entries(SOCKETS.pylons)) {
    if (dead.includes(key)) put('v8b_s5_pylon_wreck', x, y);
    else { put(`v8b_s5_pylon_${key}`, x, y); add('v8b_s5_glow_pylon', x, y - 7, 0.35); }
  }
  put(state === 'near' ? 'v8b_s5_core_exposed' : 'v8b_s5_core_locked', 0, 0);
  add('v8b_s5_glow_core', 0, 0, state === 'near' ? 0.4 : 0.12);
  for (const [i, [x, y]] of GEO.stacks.entries()) for (let j = 0; j < 3; j++) put(`v8b_s5_vapour_${(k + j * 2 + i) % 6}`, x + 2 + j * 3, y - 4 + j * 6, 0.85);
  for (const [side, gy, t] of TANK_RUPTURES) if (t <= tier) put(`v8b_s5_jet_${side < 0 ? 'w' : 'e'}_${k % 4}`, side * (GEO.tankX + GEO.tankR), gy);
  for (const [i, [x, y, , t]] of DAMAGE.entries()) {
    if (t > tier) continue;
    if (t === 3) put(`v8b_s5_fire_${(k + i) & 3}`, x, y);
    put(`v8b_s5_${t >= 2 ? 'soot' : 'smoke'}_${(k + i) % 6}`, x + 2, y - 6, 0.85);
  }
  return img;
}

if (MAIN && process.argv.includes('--sheet')) {
  const out = process.argv[process.argv.indexOf('--sheet') + 1]!;
  const { items } = buildItems();
  const byId = new Map(items.map((i) => [i.id, i]));
  const scenes = (['full', 'mid', 'near', 'wreck'] as const).map((s) => sceneOf(s, 0, byId));
  writePng(`${out}/states-1x.png`, row(scenes, 4));
  writePng(`${out}/full-3x.png`, scale(scenes[0]!, 3));
  writePng(`${out}/mid-3x.png`, scale(scenes[1]!, 3));
  writePng(`${out}/near-3x.png`, scale(scenes[2]!, 3));
  writePng(`${out}/wreck-3x.png`, scale(scenes[3]!, 3));
  console.log('sheet ->', out);
}
