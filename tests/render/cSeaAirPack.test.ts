// v0.8 task u3: Classic roll-out Track L pack for the remaining sea + large air enemies (assets/sprites/c-seaair):
// schema, legacy-id coverage, rig turret keys, direction-set completeness, art-bible rules per sprite (plan §3.1)
// and pinned hashes. Modelled on s2GroundPack.test.ts. Reads the committed PNG + manifest only.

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
const DIR = resolve(ROOT, 'assets/sprites/c-seaair');

/** Update deliberately when the art changes (`node tools/spritegen/buildCSeaAir.ts`). */
const PINNED = {
  // q2: bomber props per heading + banks, bank sign, frigate rework
  // f1: review n1 fixes (frigate/corvette turret barrels, corvette widen + spine, minelayer wings, gunship delta,
  // bomber prop discs + wing shading, convoy container blocks + wreck)
  // r2-w3: live Nano Banana 3 capital naval & heavy air hull/bank/wreck upgrade (11 sprites)
  manifest: 'f5caa32c497b59b32e3273f884e2d5f898d5321638e8feb5b710d94ee22dcedd',
  image: 'f52889b18a8235071996a7f9e0901017d6b6d1b0a47f558036ebbbcdeb02a152',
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

/** Every legacy atlas id the renderer draws for this pack's enemies (bakery ids, ENEMY_SPRITES), and the wrecks. */
const LEGACY_IDS = [
  'enemy_sea_convoy', 'enemy_missile_corvette', 'enemy_slag_minelayer', 'enemy_sky_frigate', 'enemy_glacier_gunship',
  'enemy_torpedo_bomber',
];
const WRECK_ENEMIES = ['enemy_sea_convoy'];
const RIG_ENEMIES = ['enemy_sea_convoy', 'enemy_missile_corvette', 'enemy_sky_frigate'];

/** Opaque bbox [w, h] ranges (plan §3.2 and the u3 brief) for the static / south-facing frame of each unit. */
const SIZE: Readonly<Record<string, [[number, number], [number, number]]>> = {
  v8l_sea_convoy_hull: [[26, 34], [70, 82]],
  v8l_missile_corvette_hull: [[38, 48], [42, 54]], // f1: widened to the 40-56 medium-air class (review n1)
  v8l_slag_minelayer: [[44, 54], [34, 42]], // f1: swept stub wings out past the thruster pods
  v8l_sky_frigate_hull: [[70, 84], [96, 112]],
  v8l_glacier_gunship_b0: [[48, 56], [40, 50]],
  v8l_torpedo_bomber_d08: [[36, 44], [28, 40]],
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

describe('v0.8 c-seaair pack (u3)', () => {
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

  it('every legacy id, per-enemy wreck and u3 rig turret key is mapped', () => {
    const m = resolveV8Mapping([manifest as unknown as V8MappingManifest], (id) => Object.hasOwn(ENEMIES, id));
    for (const id of LEGACY_IDS) expect(m.aliases.has(id), id).toBe(true);
    for (const id of WRECK_ENEMIES) expect(m.wrecks.has(id), id).toBe(true);
    for (const target of [...m.aliases.values(), ...m.wrecks.values()]) expect(byId.has(target), target).toBe(true);
    expect(m.dirSets.size).toBe(manifest.dirSets.length);
    for (const enemy of RIG_ENEMIES) {
      const rig = V8_UNIT_RIGS[enemy];
      expect(rig, enemy).toBeDefined();
      if (rig?.turret !== undefined) expect(m.dirSets.has(rig.turret) && m.aliases.has(rig.turret), rig.turret).toBe(true);
    }
    // the torpedo bomber turns to its velocity: a full 16-frame set, never a runtime-rotated sprite
    expect(m.dirSets.get('enemy_torpedo_bomber')?.count).toBe(16);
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
      if (e.layer !== 'L1_GroundFX' && !e.tags.includes('prop')) expect(st.lit, `${e.id} lit side`).toBeGreaterThan(0.08);
    });
  }

  // q2: in-game wiring of the bank frames and the bomber's prop overlay (V8_UNIT_RIGS bank / props)
  it('rig bank frames and prop overlays exist for every frame they apply to', () => {
    for (const enemy of ['enemy_torpedo_bomber', 'enemy_glacier_gunship']) {
      const bank = V8_UNIT_RIGS[enemy]?.bank;
      expect(bank, enemy).toBeDefined();
      for (const id of [bank!.from, `${bank!.base}bm1`, `${bank!.base}bp1`]) expect(byId.has(id), id).toBe(true);
      const a = byId.get(bank!.from)!;
      for (const sfx of ['bm1', 'bp1']) {
        const b = byId.get(`${bank!.base}${sfx}`)!;
        expect(`${b.w}x${b.h}:${b.anchorX},${b.anchorY}`, b.id).toBe(`${a.w}x${a.h}:${a.anchorX},${a.anchorY}`);
      }
    }
    const props = V8_UNIT_RIGS.enemy_torpedo_bomber?.props;
    expect(props).toBeDefined();
    const hulls = manifest.sprites.filter((e) => e.id.startsWith(props!.base) && !e.id.startsWith(props!.overlay));
    expect(hulls.length).toBe(18); // 16 directions + 2 banks
    for (const h of hulls) {
      for (let n = 0; n < props!.count; n++) {
        const o = byId.get(`${props!.overlay}${h.id.slice(props!.base.length)}_${n}`);
        expect(o, `${h.id} prop ${n}`).toBeDefined();
        expect(o!.tags).toContain('prop');
        expect(o!.anchorX === h.anchorX && o!.anchorY === h.anchorY, o!.id).toBe(true);
      }
    }
  });

  it('asset hashes', () => {
    const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
    expect(sha(png)).toBe(manifest.imageSha256);
    expect(sha(manifestRaw)).toBe(PINNED.manifest);
    expect(sha(png)).toBe(PINNED.image);
  });
});
