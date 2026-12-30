// v0.8 Core sectors 1-3 roster pack (assets/sprites/core-a, wave 4 task r1): schema, mapping, the S-1 boss drone loop,
// the Sector 1 freight-train car lengths the renderer spaces for, art-bible rules per sprite (plan §3.1), pinned hashes,
// and a coverage audit: every legacy sprite id a Core S1-3 enemy draws (hull, split turret, linked turret, husk) is
// replaced by some listed v8 pack. Reads committed PNGs + manifests only; never runs the generators.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HIGH_CONTRAST_MATRIX } from '../../src/render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  RENDER_LAYERS,
  applyColorMatrix,
  isInForbiddenBulletBand,
  type ColorMatrix,
} from '../../src/render/palette';
import { resolveV8Mapping, V8_UNIT_RIGS, type V8MappingManifest } from '../../src/render/sprites/v8Packs';
import { ENEMY_SPLIT_TURRETS, ENEMY_SPRITES } from '../../src/render/renderer';
import { huskKindForEnemyId } from '../../src/render/livingWorld';
import { ENEMIES } from '../../src/content/enemies';
import { BOSSES } from '../../src/content/bosses';
import { SECTOR_1 } from '../../src/content/sectors/sector1';
import { SECTOR_2 } from '../../src/content/sectors/sector2';
import { SECTOR_3 } from '../../src/content/sectors/sector3';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const DIR = resolve(ROOT, 'assets/sprites/core-a');

/** Update deliberately when the art changes (`node tools/spritegen/buildCoreA.ts`). */
const PINNED = {
  // r2-w3: live Nano Banana 3 freight train + S-1 Colossus boss drone 4-frame upgrade (7 sprites)
  manifest: 'd52ffa265c3e9318b38beb16789c8fb3d3481484beadcbd25550232aa0a93784',
  image: '378c476329a5576a97a86b6c47b41f2cc19df721db243c2fc9c9f1b6cb3a6d64',
};

interface Entry {
  id: string; x: number; y: number; w: number; h: number; anchorX: number; anchorY: number;
  layer: string; pixelScale: number; silhouette: boolean; tags: string[]; replaces?: string; wreckOf?: string;
}
interface Manifest { version: number; generator: string; image: string; imageSha256: string; sprites: Entry[] }

const manifestRaw = readFileSync(resolve(DIR, 'manifest.json'));
const manifest = JSON.parse(manifestRaw.toString('utf8')) as Manifest;
const png = readFileSync(resolve(DIR, manifest.image));
const img = decodePng(png);
const byId = new Map(manifest.sprites.map((e) => [e.id, e]));

const UNITS = JSON.parse(readFileSync(resolve(ROOT, 'assets/palettes/units.json'), 'utf8')) as Record<string, unknown>;
const ALLOWED = new Set<string>([(UNITS.shared as { outline: string }).outline.toLowerCase()]);
for (const v of Object.values(UNITS)) if (Array.isArray(v)) for (const c of v as string[]) ALLOWED.add(c.toLowerCase());

/** Legacy ids this pack takes over. */
const OWN: Readonly<Record<string, string>> = {
  enemy_boss_drone: 'v8s_boss_drone_0',
  train_loco: 'v8l_freight_loco',
  train_flatcar_0: 'v8l_freight_tarp_car',
  train_flatcar_1: 'v8l_freight_tank_car',
};

/** Opaque bbox [w, h] ranges (plan §3.2; train lengths fixed by renderer.ts FREIGHT_LOCO_HALF_H / FREIGHT_CAR_HALF_H). */
const SIZE: Readonly<Record<string, [[number, number], [number, number]]>> = {
  v8s_boss_drone_0: [[20, 26], [20, 26]],
  v8l_freight_loco: [[18, 24], [32, 33]],
  v8l_freight_tarp_car: [[18, 24], [28, 29]],
  v8l_freight_tank_car: [[18, 24], [28, 29]],
};

function px(e: Entry, x: number, y: number): [number, number, number, number] {
  if (x < 0 || y < 0 || x >= e.w || y >= e.h) return [0, 0, 0, 0];
  const i = ((e.y + y) * img.width + e.x + x) * 4;
  return [img.data[i]!, img.data[i + 1]!, img.data[i + 2]!, img.data[i + 3]!];
}
const hex = (r: number, g: number, b: number) => `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
function hsv(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b) / 255, mn = Math.min(r, g, b) / 255, d = mx - mn;
  let h = 0;
  if (d > 0) {
    if (mx === r / 255) h = 60 * (((g - b) / 255 / d) % 6);
    else if (mx === g / 255) h = 60 * ((b - r) / 255 / d + 2);
    else h = 60 * ((r - g) / 255 / d + 4);
  }
  return [(h + 360) % 360, mx === 0 ? 0 : d / mx, mx];
}
const AUDIT_PATHS: readonly (readonly [string, ColorMatrix | null])[] = [
  ['raw', null],
  ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
  ['high_contrast', HIGH_CONTRAST_MATRIX],
];
/** Every colour + audit path (raw, CVD modes, high contrast) that lands in the enemy-bullet band. */
const bandLeaks = (colours: Iterable<string>): string[] => [...colours].flatMap((c) => {
  const n = parseInt(c.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return AUDIT_PATHS.filter(([, m]) => {
    const [mr, mg, mb] = m ? applyColorMatrix(m, r, g, b) : [r, g, b];
    return isInForbiddenBulletBand(mr, mg, mb);
  }).map(([path]) => `${c} ${path}`);
});

function stats(e: Entry) {
  const colours = new Set<string>();
  let orphans = 0, semi = 0, edge = 0, darkEdge = 0, litN = 0, litV = 0, shN = 0, shV = 0;
  let x0 = e.w, y0 = e.h, x1 = -1, y1 = -1;
  for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) {
    const [r, g, b, a] = px(e, x, y);
    if (a === 0) continue;
    if (a !== 255) semi++;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    colours.add(hex(r, g, b));
    const v = hsv(r, g, b)[2];
    let same = false;
    for (let oy = -1; oy <= 1 && !same; oy++) for (let ox = -1; ox <= 1; ox++) {
      if (!ox && !oy) continue;
      const q = px(e, x + ox, y + oy);
      if (q[3] && q[0] === r && q[1] === g && q[2] === b) { same = true; break; }
    }
    if (!same) orphans++;
    const open = (dx: number, dy: number) => px(e, x + dx, y + dy)[3] === 0;
    const lit = open(-1, 0) || open(0, -1), shadow = open(1, 0) || open(0, 1);
    if (lit || shadow) { edge++; if (v < 0.3) darkEdge++; }
    if (lit && !shadow) { litN++; litV += v; }
    if (shadow && !lit) { shN++; shV += v; }
  }
  return { colours, orphans, semi, darkEdgeFrac: edge ? darkEdge / edge : 0, lit: litN ? litV / litN - shV / Math.max(1, shN) : 0, bbox: [x1 - x0 + 1, y1 - y0 + 1] };
}

/** Every `enemyId` string in a content object (sector scripts, boss summons). */
function enemyIdsIn(o: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(o)) for (const v of o) enemyIdsIn(v, out);
  else if (o && typeof o === 'object') {
    for (const [k, v] of Object.entries(o)) {
      if (k === 'enemyId' && typeof v === 'string') out.add(v);
      else enemyIdsIn(v, out);
    }
  }
  return out;
}

describe('v0.8 core-a pack (Core sectors 1-3)', () => {
  it('manifest v1 schema, pixelScale 1, v8l_/v8s_ ids, frames inside the sheet', () => {
    expect(manifest.version).toBe(1);
    expect(new Set(manifest.sprites.map((e) => e.id)).size).toBe(manifest.sprites.length);
    for (const e of manifest.sprites) {
      expect(e.id.startsWith('v8l_') || e.id.startsWith('v8s_'), e.id).toBe(true);
      expect(e.pixelScale).toBe(1);
      expect(e.silhouette).toBe(true);
      expect(RENDER_LAYERS as readonly string[]).toContain(e.layer);
      expect(Number.isInteger(e.anchorX) && Number.isInteger(e.anchorY)).toBe(true);
      expect(e.x >= 0 && e.y >= 0 && e.x + e.w <= img.width && e.y + e.h <= img.height, e.id).toBe(true);
    }
  });

  it('maps exactly its own legacy ids', () => {
    const m = resolveV8Mapping([manifest as unknown as V8MappingManifest], (id) => Object.hasOwn(ENEMIES, id));
    expect(Object.fromEntries(m.aliases)).toEqual(OWN);
    expect(m.wrecks.size).toBe(0);
    expect(m.dirSets.size).toBe(0);
  });

  it('boss drone rotor loop: rig pulse frames exist with one frame size, anchor and layer', () => {
    const pulse = V8_UNIT_RIGS.enemy_boss_drone?.pulse;
    expect(pulse).toBeDefined();
    const first = byId.get(`${pulse!.base}0`)!;
    expect(first.layer).toBe('L3_AirUnits');
    for (let k = 0; k < pulse!.count; k++) {
      const f = byId.get(`${pulse!.base}${k}`);
      expect(f, `${pulse!.base}${k}`).toBeDefined();
      expect(`${f!.w}x${f!.h}:${f!.anchorX},${f!.anchorY}:${f!.layer}`).toBe(`${first.w}x${first.h}:${first.anchorX},${first.anchorY}:${first.layer}`);
    }
  });

  it('freight cars are centred on their anchors and share one body width', () => {
    const cars = ['v8l_freight_loco', 'v8l_freight_tarp_car', 'v8l_freight_tank_car'].map((id) => byId.get(id)!);
    const rowWidth = (e: Entry) => { let n = 0; for (let x = 0; x < e.w; x++) if (px(e, x, e.anchorY)[3]) n++; return n; };
    expect(new Set(cars.map(rowWidth)).size).toBe(1);
    for (const e of cars) {
      let y0 = e.h, y1 = -1;
      for (let y = 0; y < e.h; y++) if (px(e, e.anchorX, y)[3]) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      expect(Math.abs((e.anchorY - y0) - (y1 - e.anchorY)), `${e.id} centred`).toBeLessThanOrEqual(1);
    }
  });

  for (const e of manifest.sprites) {
    it(`${e.id}: ≤16 ramp colours, no orphans / semi-alpha / bullet band, selective dark edge, top-left light`, () => {
      const st = stats(e);
      const size = SIZE[e.id];
      if (size) {
        expect(st.bbox[0], `${e.id} width`).toBeGreaterThanOrEqual(size[0][0]);
        expect(st.bbox[0], `${e.id} width`).toBeLessThanOrEqual(size[0][1]);
        expect(st.bbox[1], `${e.id} height`).toBeGreaterThanOrEqual(size[1][0]);
        expect(st.bbox[1], `${e.id} height`).toBeLessThanOrEqual(size[1][1]);
      }
      expect(st.colours.size, `${e.id} colours`).toBeLessThanOrEqual(16);
      expect([...st.colours].filter((c) => !ALLOWED.has(c)), `${e.id} off-ramp colours`).toEqual([]);
      expect(st.orphans, `${e.id} orphans`).toBe(0);
      expect(st.semi, `${e.id} semi-alpha`).toBe(0);
      expect(bandLeaks(st.colours), `${e.id} bullet band`).toEqual([]);
      expect(st.darkEdgeFrac, `${e.id} dark-edge fraction`).toBeGreaterThanOrEqual(0.35);
      expect(st.darkEdgeFrac, `${e.id} dark-edge fraction`).toBeLessThanOrEqual(0.85);
      expect(st.lit, `${e.id} lit side`).toBeGreaterThan(0.08);
    });
  }

  it('coverage: every legacy sprite a Core S1-3 enemy draws is replaced by a listed pack', () => {
    const list = (JSON.parse(readFileSync(resolve(ROOT, 'assets/sprites/packs.json'), 'utf8')) as { packs: string[] }).packs;
    const manifests = list
      .map((d) => resolve(ROOT, 'assets/sprites', d, 'manifest.json'))
      .filter((p) => existsSync(p))
      .map((p) => JSON.parse(readFileSync(p, 'utf8')) as V8MappingManifest);
    const m = resolveV8Mapping(manifests, (id) => Object.hasOwn(ENEMIES, id));
    const ids = enemyIdsIn([SECTOR_1, SECTOR_2, SECTOR_3, BOSSES.boss_s1_colossus, BOSSES.boss_s2_dreadnought, BOSSES.boss_s3_rail_fortress]);
    ids.add('enemy_heavy_turret'); // sim-linked pods on the landship / cruiser
    const missing: string[] = [];
    for (const id of ids) {
      const legacy = [ENEMY_SPRITES[id], ENEMY_SPLIT_TURRETS[id]?.id].filter((x): x is NonNullable<typeof x> => x !== undefined) as string[];
      if (id === 'enemy_shutter_bunker') legacy.push('enemy_bunker_half', 'enemy_bunker_open');
      if (id === 'enemy_infantry_squad') legacy.push('enemy_infantry_1');
      for (const l of legacy) if (!m.aliases.has(l)) missing.push(`${id} -> ${l}`);
      const husk = huskKindForEnemyId(id);
      if (husk !== 'none' && !m.wrecks.has(id) && !m.aliases.has(husk)) missing.push(`${id} -> ${husk}`);
    }
    expect(missing).toEqual([]);
    for (const l of Object.keys(OWN)) expect(m.aliases.get(l), l).toBe(OWN[l]);
  });

  it('asset hashes', () => {
    const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
    expect(sha(png)).toBe(manifest.imageSha256);
    expect(sha(manifestRaw)).toBe(PINNED.manifest);
    expect(sha(png)).toBe(PINNED.image);
  });
});
