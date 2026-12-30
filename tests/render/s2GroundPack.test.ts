// v0.8 Classic Stage 2 Track L ground + sea pack (assets/sprites/s2-ground): schema, legacy-id coverage of the
// stage roster, direction-set completeness, art-bible rules per sprite (plan §3.1) and pinned hashes.
// Reads the committed PNG + manifest only; never runs tools/spritegen.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
import { ENEMIES } from '../../src/content/enemies';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const DIR = resolve(ROOT, 'assets/sprites/s2-ground');

/** Update deliberately when the art changes (`node tools/spritegen/buildS2Ground.ts`). */
const PINNED = {
  manifest: 'f6d6365ddaa57cc6bc60fa18bb4e3a809e36d8231f4e9aee23f7f7097d948d93',
  image: '39ab66d69d18ca40a52a5238ca739b39f11ac42048919414bf814ff38e6be5c0',
};

interface Entry {
  id: string; x: number; y: number; w: number; h: number; anchorX: number; anchorY: number;
  layer: string; pixelScale: number; silhouette: boolean; tags: string[]; replaces?: string; wreckOf?: string;
}
interface Manifest { version: number; generator: string; image: string; imageSha256: string; dirSets: { base: string; count: number; replaces: string }[]; sprites: Entry[] }

const manifestRaw = readFileSync(resolve(DIR, 'manifest.json'));
const manifest = JSON.parse(manifestRaw.toString('utf8')) as Manifest;
const png = readFileSync(resolve(DIR, manifest.image));
const img = decodePng(png);
const byId = new Map(manifest.sprites.map((e) => [e.id, e]));

const UNITS = JSON.parse(readFileSync(resolve(ROOT, 'assets/palettes/units.json'), 'utf8')) as Record<string, unknown>;
const ALLOWED = new Set<string>([(UNITS.shared as { outline: string }).outline.toLowerCase()]);
for (const v of Object.values(UNITS)) if (Array.isArray(v)) for (const c of v as string[]) ALLOWED.add(c.toLowerCase());

/** Every legacy atlas id Classic Stage 2 draws for this pack's enemies, and the per-enemy wrecks. */
const LEGACY_IDS = [
  'enemy_tank_light', 'enemy_tank_light_turret', 'husk_tank_light',
  'enemy_tank_heavy', 'enemy_tank_heavy_turret', 'husk_tank_heavy',
  'enemy_aa_turret', 'enemy_aa_turret_gun',
  'enemy_rocket_battery', 'enemy_rocket_battery_pod',
  'enemy_gunboat', 'enemy_destroyer', 'enemy_destroyer_turret', 'enemy_heavy_cruiser',
  'enemy_heavy_landship', 'enemy_heavy_turret', 'husk_heavy_landship',
  'enemy_desert_convoy', 'enemy_fuel_depot',
  'enemy_desert_bunker_closed', 'enemy_desert_bunker_half', 'enemy_desert_bunker_open',
  'enemy_destructible_hangar', 'husk_destructible_hangar',
];
const WRECK_ENEMIES = [
  'enemy_aa_turret', 'enemy_rocket_battery', 'enemy_gunboat', 'enemy_destroyer', 'enemy_heavy_cruiser',
  'enemy_desert_convoy', 'enemy_fuel_depot', 'enemy_desert_shutter_bunker',
];

/** Opaque bbox [w, h] ranges (plan §3.2 targets) for the south-facing / static frame of each unit. */
const SIZE: Readonly<Record<string, [[number, number], [number, number]]>> = {
  v8l_light_tank_hull_d08: [[24, 30], [28, 34]],
  v8l_heavy_tank_hull_d08: [[34, 44], [40, 46]],
  v8l_patrol_gunboat_hull: [[20, 26], [40, 48]],
  v8l_destroyer_hull: [[36, 44], [92, 100]],
  v8l_heavy_cruiser_hull: [[52, 60], [134, 144]],
  v8l_heavy_landship_hull: [[44, 56], [56, 66]],
  v8l_aa_base: [[32, 40], [32, 40]],
  v8l_rocket_battery_base: [[34, 40], [34, 40]],
  v8l_fuel_depot: [[36, 44], [34, 42]],
  v8l_shutter_bunker_closed: [[34, 42], [32, 42]],
  v8l_hangar: [[48, 60], [40, 50]],
  v8l_convoy_truck_d08: [[20, 28], [38, 44]],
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

describe('v0.8 s2-ground pack', () => {
  it('manifest v1 schema, pixelScale 1, v8l_ ids, frames inside the sheet', () => {
    expect(manifest.version).toBe(1);
    expect(new Set(manifest.sprites.map((e) => e.id)).size).toBe(manifest.sprites.length);
    for (const e of manifest.sprites) {
      expect(e.id.startsWith('v8l_'), e.id).toBe(true);
      expect(e.pixelScale).toBe(1);
      expect(RENDER_LAYERS as readonly string[]).toContain(e.layer);
      expect(Number.isInteger(e.anchorX) && Number.isInteger(e.anchorY)).toBe(true);
      expect(e.x >= 0 && e.y >= 0 && e.x + e.w <= img.width && e.y + e.h <= img.height, e.id).toBe(true);
    }
  });

  it('every legacy id and per-enemy wreck of the Stage 2 ground/sea roster is mapped', () => {
    const m = resolveV8Mapping([manifest as unknown as V8MappingManifest], (id) => Object.hasOwn(ENEMIES, id));
    for (const id of LEGACY_IDS) expect(m.aliases.has(id), id).toBe(true);
    for (const id of WRECK_ENEMIES) expect(m.wrecks.has(id), id).toBe(true);
    for (const target of [...m.aliases.values(), ...m.wrecks.values()]) expect(byId.has(target), target).toBe(true);
    expect(m.dirSets.size).toBe(manifest.dirSets.length);
    // rig keys that are not legacy ids resolve to sets in this pack (u3: rigs of later roll-out packs are checked
    // by their own pack tests, so only keys this pack defines are held to it)
    const own = new Set(manifest.dirSets.map((d) => d.replaces));
    for (const rig of Object.values(V8_UNIT_RIGS)) {
      for (const key of [rig?.turret, rig?.linkedTurret]) if (key !== undefined && (own.has(key) || key.startsWith('v8_gunboat') || key.startsWith('v8_heavy_cruiser'))) expect(m.dirSets.has(key), key).toBe(true);
    }
  });

  it('direction sets are complete, same size and anchor within a set', () => {
    for (const d of manifest.dirSets) {
      const frames = Array.from({ length: d.count }, (_, k) => byId.get(`${d.base}_d${String(k).padStart(2, '0')}`));
      expect(frames.every(Boolean), d.base).toBe(true);
      expect(new Set(frames.map((f) => `${f!.w}x${f!.h}:${f!.anchorX},${f!.anchorY}`)).size, d.base).toBe(1);
      const weakest = Math.min(...frames.map((f) => stats(f!).lit));
      expect(weakest, `${d.base}* lit side`).toBeGreaterThan(0.08);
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
      if (e.layer === 'L2_GroundUnits') expect(st.lit, `${e.id} lit side`).toBeGreaterThan(0.08);
    });
  }

  it('asset hashes', () => {
    const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
    expect(sha(png)).toBe(manifest.imageSha256);
    expect(sha(manifestRaw)).toBe(PINNED.manifest);
    expect(sha(png)).toBe(PINNED.image);
  });
});
