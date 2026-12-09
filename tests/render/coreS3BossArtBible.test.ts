// v0.8 art-bible + asset-hash QA gate for the Core Sector 3 boss pack (`assets/sprites/core-s3-boss/`, task k3):
// the foundry war-engine `boss_s3_rail_fortress`. Never runs a generator; reads the committed PNG, manifest and ramps,
// and checks the render-only rig in src/render/bossVisualsCore/s3FoundryEngine.ts against them and the sim definition.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BOSSES } from '@content/bosses';
import { BOSS_S3_VISUAL_SPEC, type BossOverlaySprite, type BossOverlayState } from '@render/bossVisuals';
import {
  V8_CS3_CHUTES,
  V8_CS3_CRUCIBLES,
  V8_CS3_DAMAGE_SPOTS,
  V8_CS3_DRIVE_FRAMES,
  V8_CS3_HULL_SHADOW,
  V8_CS3_STACKS,
  V8_CS3_TALL_SHADOW,
  V8_CS3_TICKS_PER_DRIVE_FRAME,
  V8_CS3_TURRETS,
  V8_CS3_WHEEL_X,
  installCoreS3V8Art,
  v8CoreS3Overlay,
} from '@render/bossVisualsCore/s3FoundryEngine';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  RENDER_LAYERS,
  applyColorMatrix,
  isInForbiddenBulletBand,
  type ColorMatrix,
} from '@render/palette';
import { SECTOR_3_SPRITE_IDS } from '@render/sprites/proceduralBakery';
import { resolveV8Mapping } from '@render/sprites/v8Packs';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const PACK_DIR = resolve(ROOT, 'assets/sprites/core-s3-boss');

/** Pinned SHA-256 hashes of the committed core-s3-boss pack (update deliberately when the art changes). */
const PINNED = {
  manifest: '0b6686ef7484164d7d1e1e34aa5f7169e3fa06206cd9999bfcfd730665fee5c9',
  image: 'd80a20a007901497c9c54c2bbfdbee8f7dab43b3731ea97a1e8f9b2da6c6e6c0',
} as const;

interface Entry {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  anchorX: number;
  anchorY: number;
  layer: string;
  pixelScale: number;
  silhouette: boolean;
  tags: string[];
  replaces?: string;
  wreckOf?: string;
}
interface Manifest {
  version: number;
  generator: string;
  image: string;
  imageSha256: string;
  dirSets: { base: string; count: 9 | 16; replaces: string }[];
  sprites: Entry[];
}

const UNITS = JSON.parse(readFileSync(resolve(ROOT, 'assets/palettes/units.json'), 'utf8')) as Record<string, unknown>;
const OUTLINE = (UNITS.shared as { outline: string }).outline.toLowerCase();
const ALLOWED = new Set<string>([OUTLINE]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) for (const c of v as string[]) ALLOWED.add(c.toLowerCase());
}

const AUDIT_PATHS: readonly (readonly [string, ColorMatrix | null])[] = [
  ['raw', null],
  ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
  ['high_contrast', HIGH_CONTRAST_MATRIX],
];

const hex = (r: number, g: number, b: number) => `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
const value = (r: number, g: number, b: number) => Math.max(r, g, b) / 255;

const manifestRaw = readFileSync(resolve(PACK_DIR, 'manifest.json'));
const manifest = JSON.parse(manifestRaw.toString('utf8')) as Manifest;
const pngRaw = readFileSync(resolve(PACK_DIR, manifest.image));
const sheet = decodePng(pngRaw);
const byId = new Map(manifest.sprites.map((e) => [e.id, e]));
const LEGACY_IDS = SECTOR_3_SPRITE_IDS.filter((id) => id.startsWith('boss_s3_'));

function px(e: Entry, x: number, y: number): [number, number, number, number] {
  if (x < 0 || y < 0 || x >= e.w || y >= e.h) return [0, 0, 0, 0];
  const i = ((e.y + y) * sheet.width + e.x + x) * 4;
  return [sheet.data[i]!, sheet.data[i + 1]!, sheet.data[i + 2]!, sheet.data[i + 3]!];
}

function inspect(e: Entry) {
  const colours = new Set<string>();
  let semi = 0, orphans = 0, edge = 0, darkEdge = 0, litN = 0, litV = 0, shN = 0, shV = 0, vMin = 1, vMax = 0;
  let x0 = e.w, y0 = e.h, x1 = -1, y1 = -1;
  for (let y = 0; y < e.h; y++) {
    for (let x = 0; x < e.w; x++) {
      const [r, g, b, a] = px(e, x, y);
      if (!a) continue;
      if (a !== 255) semi++;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      colours.add(hex(r, g, b));
      let same = false;
      for (let oy = -1; oy <= 1 && !same; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        const q = px(e, x + ox, y + oy);
        if (q[3] && q[0] === r && q[1] === g && q[2] === b) { same = true; break; }
      }
      if (!same) orphans++;
      const open = (dx: number, dy: number) => px(e, x + dx, y + dy)[3] === 0;
      const lit = open(-1, 0) || open(0, -1);
      const sh = open(1, 0) || open(0, 1);
      const v = value(r, g, b);
      if (r !== 0x0b || g !== 0x0d || b !== 0x1a) { vMin = Math.min(vMin, v); vMax = Math.max(vMax, v); }
      if (lit || sh) { edge++; if (v < 0.3) darkEdge++; }
      if (lit && !sh) { litN++; litV += v; }
      if (sh && !lit) { shN++; shV += v; }
    }
  }
  return {
    colours, semi, orphans, vMin, vMax,
    darkEdgeFrac: edge ? darkEdge / edge : 0,
    litDelta: (litN ? litV / litN : 0) - (shN ? shV / shN : 0),
    bbox: [x1 - x0 + 1, y1 - y0 + 1] as const,
  };
}

/** Track L machine sprites with a closed outline (hull, turrets, hood, wreck). Damage overlays, core states (they sit
 *  in the hearth), hatch leaves, turret pits and the drive wheels (multi-plane machinery seen edge-on, under the hull)
 *  are left out of the strict edge checks; the hull and turrets carry them. */
const STRUCTURE = manifest.sprites.filter((e) => !['fx', 'scar', 'core', 'shutter', 'drive', 'wreck'].some((t) => e.tags.includes(t)));
const TURRET_PARTS = V8_CS3_TURRETS.map(([id]) => id);
const CORE_PART = 'boss_s3_rail_fortress_core';

function state(o: Partial<BossOverlayState> & { alive?: readonly string[]; shut?: readonly string[] }): BossOverlayState {
  const alive = o.alive ?? TURRET_PARTS;
  const shut = o.shut ?? [];
  return {
    time: o.time ?? 0.5, tick: o.tick ?? 0, phaseIndex: o.phaseIndex ?? 0, scarTier: o.scarTier ?? 0,
    entryTicksLeft: o.entryTicksLeft ?? 0, wreckAge: o.wreckAge ?? -1, x: o.x ?? 135,
    partAlive: (id) => id === CORE_PART || alive.includes(id),
    partShutterOpen: (id) => !shut.includes(id),
    bossVx: () => o.x === undefined ? 0 : 1,
  };
}

describe('v0.8 art bible: Core S3 boss pack (assets/sprites/core-s3-boss)', () => {
  it('manifest schema v1, pixelScale 1, v8b_cs3_ prefix, valid layers, anchors & bounds, no wreckOf aliasing', () => {
    expect(manifest.version).toBe(1);
    const ids = new Set<string>();
    for (const e of manifest.sprites) {
      expect(e.id.startsWith('v8b_cs3_'), e.id).toBe(true);
      expect(ids.has(e.id), `duplicate ${e.id}`).toBe(false);
      ids.add(e.id);
      expect(e.pixelScale).toBe(1);
      expect(RENDER_LAYERS as readonly string[]).toContain(e.layer);
      expect(Number.isInteger(e.anchorX) && Number.isInteger(e.anchorY), e.id).toBe(true);
      expect(e.x >= 0 && e.y >= 0 && e.x + e.w <= sheet.width && e.y + e.h <= sheet.height, e.id).toBe(true);
      expect(e.wreckOf, e.id).toBeUndefined();
    }
  });

  it('replaces all 20 legacy S3 boss sprites; cannons and racks resolve through 9-direction sets', () => {
    expect(LEGACY_IDS).toHaveLength(20);
    const replaced = new Set([...manifest.sprites.map((e) => e.replaces), ...manifest.dirSets.map((d) => d.replaces)].filter(Boolean));
    for (const legacy of LEGACY_IDS) expect(replaced.has(legacy), `replaces ${legacy}`).toBe(true);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_cs3_cannon', count: 9, replaces: 'boss_s3_turret_fl' },
      { base: 'v8b_cs3_cannon', count: 9, replaces: 'boss_s3_turret_fr' },
      { base: 'v8b_cs3_rack', count: 9, replaces: 'boss_s3_turret_rl' },
      { base: 'v8b_cs3_rack', count: 9, replaces: 'boss_s3_turret_rr' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_s3_hull')).toBe('v8b_cs3_hull');
    expect(mapping.aliases.get('boss_s3_hulk_split')).toBe('v8b_cs3_wreck');
    expect(mapping.aliases.get('boss_s3_shutter_left')).toBe('v8b_cs3_door_l');
    expect(mapping.aliases.get('boss_s3_turret_fl')).toBe('v8b_cs3_cannon_d04');
    expect(mapping.aliases.get('boss_s3_turret_rr')).toBe('v8b_cs3_rack_d04');
    expect(mapping.dirSets.get('boss_s3_turret_rl')).toEqual({ base: 'v8b_cs3_rack', count: 9 });
    for (const [fam, n, sep] of [
      ['v8b_cs3_cannon', 9, '_d'], ['v8b_cs3_rack', 9, '_d'],
      ['v8b_cs3_drive_l', V8_CS3_DRIVE_FRAMES, '_'], ['v8b_cs3_drive_r', V8_CS3_DRIVE_FRAMES, '_'],
    ] as const) {
      const sizes = new Set<string>();
      for (let d = 0; d < n; d++) {
        const f = byId.get(`${fam}${sep}${sep === '_d' ? String(d).padStart(2, '0') : d}`)!;
        expect(f, `${fam} ${d}`).toBeDefined();
        sizes.add(`${f.w}x${f.h}:${f.anchorX},${f.anchorY}`);
      }
      expect(sizes.size, fam).toBe(1);
    }
  });

  it('a massive engine that still fits the screen at hover y 90: hull >= 150 x 150 px, nothing above y 8', () => {
    const e = byId.get('v8b_cs3_hull')!;
    const hull = inspect(e);
    expect(hull.bbox[0]).toBeGreaterThanOrEqual(150);
    expect(hull.bbox[1]).toBeGreaterThanOrEqual(150);
    let top = e.h;
    for (let y = 0; y < e.h && top === e.h; y++) for (let x = 0; x < e.w; x++) if (px(e, x, y)[3]) { top = y; break; }
    expect(90 - (e.anchorY - top)).toBeGreaterThanOrEqual(8);
  });

  it('palette: units.json ramps only, <= 32 colours per boss sprite, parts <= 16, opaque pixels only', () => {
    const machine = new Set<string>();
    for (const e of manifest.sprites) {
      const st = inspect(e);
      if (!['fx', 'hulk'].some((t) => e.tags.includes(t))) for (const c of st.colours) machine.add(c);
      const strays = [...st.colours].filter((c) => !ALLOWED.has(c));
      expect(strays, `${e.id} colours outside units.json`).toEqual([]);
      expect(st.semi, `${e.id} semi-alpha`).toBe(0);
      const big = ['hull', 'hulk', 'scar'].some((t) => e.tags.includes(t));
      expect(st.colours.size, `${e.id} colour count`).toBeLessThanOrEqual(big ? 32 : 16);
    }
    expect(machine.size, 'machine colour count (structure + damage)').toBeLessThanOrEqual(32);
  });

  it('value structure: >= 0.45 V between the darkest recess and the brightest lit plate', () => {
    for (const id of ['v8b_cs3_hull', 'v8b_cs3_cannon_d04', 'v8b_cs3_rack_d04', 'v8b_cs3_core_locked', 'v8b_cs3_core_exposed', 'v8b_cs3_wreck', 'v8b_cs3_drive_l_0']) {
      const st = inspect(byId.get(id)!);
      expect(st.vMax - st.vMin, id).toBeGreaterThanOrEqual(0.45);
    }
  });

  it('hot accent: the hull carries molten amber (the furnace, crucibles, chutes and grille glow)', () => {
    const e = byId.get('v8b_cs3_hull')!;
    const amber = new Set((UNITS.core_amber as string[]).map((c) => c.toLowerCase()));
    let n = 0;
    for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) { const [r, g, b, a] = px(e, x, y); if (a && amber.has(hex(r, g, b))) n++; }
    expect(n).toBeGreaterThan(400);
  });

  it('structure sprites: no orphans, selective outline and top-left light', () => {
    for (const e of STRUCTURE) {
      const st = inspect(e);
      expect(st.orphans, `${e.id} orphans`).toBe(0);
      expect(st.darkEdgeFrac, `${e.id} dark-edge frac`).toBeGreaterThanOrEqual(0.3);
      if (!e.tags.includes('hulk')) expect(st.darkEdgeFrac, `${e.id} dark-edge frac`).toBeLessThanOrEqual(0.92);
      if (e.w >= 20 && e.h >= 20 && !e.tags.includes('hulk')) expect(st.litDelta, `${e.id} top-left lit contrast`).toBeGreaterThan(0.02);
    }
  });

  it('passes the 5-path CVD & high-contrast forbidden bullet-band audit with zero leaks', () => {
    for (const [name, mat] of AUDIT_PATHS) {
      const bad: string[] = [];
      for (const e of manifest.sprites) {
        let n = 0;
        for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) {
          const [r0, g0, b0, a] = px(e, x, y);
          if (!a) continue;
          const [r, g, b] = mat ? applyColorMatrix(mat, r0, g0, b0, a) : [r0, g0, b0];
          if (isInForbiddenBulletBand(r, g, b)) n++;
        }
        if (n) bad.push(`${e.id}[${name}]: ${n}px`);
      }
      expect(bad).toEqual([]);
    }
  });

  it('matches pinned manifest & sheet SHA-256 hashes', () => {
    const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
    expect(sha(pngRaw)).toBe(manifest.imageSha256);
    expect(sha(manifestRaw), 'core-s3-boss/manifest.json').toBe(PINNED.manifest);
    expect(sha(pngRaw), 'core-s3-boss/sheet.png').toBe(PINNED.image);
  });
});

describe('boss_s3_rail_fortress v0.8 rig (render-only, behind ?v8art=1)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('flag off: legacy spec data, no overlay, split hulk, renderer draws shuttered parts', () => {
    const s = BOSS_S3_VISUAL_SPEC;
    expect(s.overlay).toBeUndefined();
    expect(s.hulkWhole).toBeUndefined();
    expect(s.overlayDrawsShutteredParts).toBeUndefined();
    expect(s.animatedLayers.map((a) => [a.offsetX, a.offsetY])).toEqual([[-52, expect.any(Number)], [52, expect.any(Number)]]);
    expect(s.scarLayers.map((l) => l.offsetX)).toEqual([-21, 21]);
    expect(s.cores[0]!.shutter?.pocketHalfWPx).toBe(14);
    expect(s.cores[0]!.coreLightRgb).toEqual([1.0, 0.56, 0.14]);
    expect(s.shadowParts).toHaveLength(1);
    // the getters are enumerable (spreads / JSON see the same keys as the legacy object literal)
    expect(Object.keys(s)).toEqual(expect.arrayContaining(['animatedLayers', 'scarLayers', 'cores', 'shadowParts', 'chainBlastPoints']));
    expect(Object.keys(s)).not.toContain('overlay');
  });

  it('flag on: foundry-engine data (overlay, one full-size scar layer, hatch-leaf shutter, whole hulk)', () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    const s = BOSS_S3_VISUAL_SPEC;
    expect(s.overlay).toBe(v8CoreS3Overlay);
    expect(s.hulkWhole).toBe(true);
    expect(s.overlayDrawsShutteredParts).toBe(true);
    expect(s.animatedLayers).toEqual([]);
    expect(s.shadowParts).toEqual([]);
    expect(s.scarLayers).toEqual([{ tierSprites: ['v8b_cs3_dmg_1', 'v8b_cs3_dmg_2', 'v8b_cs3_dmg_3'], offsetX: 0, offsetY: 0 }]);
    expect(s.cores[0]!.shutter).toMatchObject({ pocketHalfWPx: 18, maxVisibleH2x: 72, retractFactor: 0.94 });
    expect(s.cores[0]!.coreLightRgb).toEqual([1.0, 0.5, 0.12]);
  });

  it('install is idempotent', () => {
    const before = BOSS_S3_VISUAL_SPEC.cores;
    installCoreS3V8Art(BOSS_S3_VISUAL_SPEC);
    expect(BOSS_S3_VISUAL_SPEC.cores).toBe(before);
  });

  it('sim sockets are untouched: visual parts, rig and generator sockets sit exactly on the sim part offsets', async () => {
    const def = BOSSES.boss_s3_rail_fortress;
    const sim = (id: string) => { const q = def.parts.find((p) => p.id === id)!; return [q.offsetXFx / 256, q.offsetYFx / 256]; };
    for (const flag of ['', '?v8art=1']) {
      vi.stubGlobal('location', { search: flag });
      for (const p of BOSS_S3_VISUAL_SPEC.parts) expect([p.offsetX, p.offsetY], p.partId).toEqual(sim(p.partId));
      expect([BOSS_S3_VISUAL_SPEC.cores[0]!.offsetX, BOSS_S3_VISUAL_SPEC.cores[0]!.offsetY]).toEqual(sim(CORE_PART));
    }
    for (const [id, x, y] of V8_CS3_TURRETS) expect([x, y], id).toEqual(sim(id));
    const { SOCKETS } = await import('../../tools/spritegen/units/bossS3/hull.ts');
    expect(SOCKETS.core).toEqual(sim(CORE_PART));
    for (const k of ['fl', 'fr', 'rl', 'rr'] as const) expect(SOCKETS.turrets[k]).toEqual(sim(`boss_s3_rail_fortress_turret_${k}`));
  });

  it('geometry constants match the generator (damage spots, shadows, stacks, crucibles, chutes, wheels)', async () => {
    const { DAMAGE_SPOTS } = await import('../../tools/spritegen/units/bossS3/damage.ts');
    const { HULL_SHADOW, TALL_SHADOW } = await import('../../tools/spritegen/units/bossS3/fx.ts');
    const { CHUTES, CRUCIBLES, STACKS, WHEEL_R, WHEEL_X } = await import('../../tools/spritegen/units/bossS3/hull.ts');
    const { DRIVE_FRAMES } = await import('../../tools/spritegen/units/bossS3/parts.ts');
    expect(V8_CS3_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
    expect([...V8_CS3_HULL_SHADOW]).toEqual([...HULL_SHADOW]);
    expect([...V8_CS3_TALL_SHADOW]).toEqual([...TALL_SHADOW]);
    expect(V8_CS3_STACKS).toEqual(STACKS);
    expect(V8_CS3_CRUCIBLES).toEqual(CRUCIBLES);
    expect(V8_CS3_CHUTES).toEqual(CHUTES);
    expect(V8_CS3_WHEEL_X).toBe(WHEEL_X);
    expect(V8_CS3_DRIVE_FRAMES).toBe(DRIVE_FRAMES);
    // the wheels roll without slipping at the 1 px/tick ground speed
    expect(V8_CS3_TICKS_PER_DRIVE_FRAME * V8_CS3_DRIVE_FRAMES).toBeCloseTo(2 * Math.PI * WHEEL_R, 9);
  });

  it('wheels roll with time; a shut turret is hooded; dead turrets burn; the overlay is deterministic', () => {
    const run = (o: Parameters<typeof state>[0]) => { const out: BossOverlaySprite[] = []; v8CoreS3Overlay(state(o), out); return out.map((s) => ({ ...s })); };
    const wheel = (t: number) => run({ time: t }).find((o) => o.id.startsWith('v8b_cs3_drive_l_') && o.layer === 'under')!.id;
    expect(wheel(0.5)).not.toBe(wheel(0.5 + V8_CS3_TICKS_PER_DRIVE_FRAME * 1.01));
    expect(wheel(0.5)).toBe(wheel(0.5 + V8_CS3_TICKS_PER_DRIVE_FRAME * V8_CS3_DRIVE_FRAMES));
    const hoods = run({ phaseIndex: 1, shut: ['boss_s3_rail_fortress_turret_fl'] }).filter((o) => (o.id as string) === 'v8b_cs3_hood');
    expect(hoods.map((o) => [o.x, o.y])).toEqual([[-28, 20]]);
    expect(run({}).some((o) => (o.id as string) === 'v8b_cs3_hood')).toBe(false);
    const dead = run({ alive: TURRET_PARTS.slice(1) });
    expect(dead.some((o) => o.id.startsWith('v8b_cs3_fire_') || o.id.startsWith('v8b_cs3_bigfire_'))).toBe(true);
    expect(run({ time: 77.5, scarTier: 2 })).toEqual(run({ time: 77.5, scarTier: 2 }));
  });

  it('flag on: every overlay sprite exists in the pack, across entry, damage tiers, shutters and the defeat sequence', () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    const known = new Set([...byId.keys()]);
    const seen = new Set<string>();
    for (const [phase, tier, entry, wreck, alive, moving] of [
      [0, 0, 100, -1, TURRET_PARTS, false], [0, 0, 0, -1, TURRET_PARTS, true], [1, 1, 0, -1, TURRET_PARTS.slice(1), false],
      [1, 2, 0, -1, TURRET_PARTS.slice(2), true], [2, 3, 0, -1, [], false], [2, 3, 0, 10, [], false],
      [2, 3, 0, 60, [], false], [2, 3, 0, 100, [], false], [2, 3, 0, 150, [], false],
    ] as const) {
      for (let t = 0; t < 480; t += 7) {
        const out: BossOverlaySprite[] = [];
        const shut = t % 14 === 0 ? TURRET_PARTS : [];
        v8CoreS3Overlay(state({ time: t + 0.5, tick: t, phaseIndex: phase, scarTier: tier, entryTicksLeft: entry, wreckAge: wreck, alive, shut, ...(moving ? { x: 100 } : {}) }), out);
        for (const o of out) {
          expect(known.has(o.id), o.id).toBe(true);
          expect(Number.isFinite(o.x) && Number.isFinite(o.y) && o.alpha >= 0 && o.alpha <= 1, o.id).toBe(true);
          seen.add(o.id.replace(/_\d+$/, ''));
        }
      }
    }
    for (const fam of [
      'v8b_cs3_tall_sil', 'v8b_cs3_hull', 'v8b_cs3_drive_l', 'v8b_cs3_drive_r', 'v8b_cs3_wreck', 'v8b_cs3_slagpool', 'v8b_cs3_pour',
      'v8b_cs3_drop', 'v8b_cs3_ember', 'v8b_cs3_hood', 'v8b_cs3_glow_vent', 'v8b_cs3_glow_eye', 'v8b_cs3_glow_amber',
      'v8b_cs3_bigsmoke', 'v8b_cs3_bigsoot', 'v8b_cs3_steam', 'v8b_cs3_fire', 'v8b_cs3_bigfire', 'v8b_cs3_spark',
    ]) expect(seen.has(fam), fam).toBe(true);
    for (const l of BOSS_S3_VISUAL_SPEC.scarLayers) for (const f of l.tierSprites) expect(byId.has(f), f).toBe(true);
    const replaced = new Set([...manifest.sprites.map((e) => e.replaces), ...manifest.dirSets.map((d) => d.replaces)].filter(Boolean));
    for (const p of BOSS_S3_VISUAL_SPEC.parts) for (const id of [p.liveSpriteId, p.wreckedSpriteId]) expect(replaced.has(id), id).toBe(true);
    for (const c of BOSS_S3_VISUAL_SPEC.cores) {
      for (const id of [c.lockedSpriteId, c.exposedSpriteId, c.baySpriteId, c.shutter?.leftSpriteId, c.shutter?.rightSpriteId]) if (id) expect(replaced.has(id), id).toBe(true);
    }
  });
});
