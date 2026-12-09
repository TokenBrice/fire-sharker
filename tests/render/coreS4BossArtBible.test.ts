// v0.8 art-bible + asset-hash QA gate for the Core Sector 4 boss pack (`assets/sprites/core-s4-boss/`, wave 4 task k4):
// the twin-hull land-leviathan `boss_s4_twin_leviathan`. Never runs a generator; reads the committed PNG, manifest and
// ramps, and checks the render-only rig in src/render/bossVisualsCore/s4Leviathan.ts against them and the sim.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BOSSES } from '@content/bosses';
import { BOSS_S4_VISUAL_SPEC, getBossVisualSpec, type BossOverlaySprite, type BossOverlayState } from '@render/bossVisuals';
import {
  V8_S4_DAMAGE_SPOTS,
  V8_S4_DRAG,
  V8_S4_PLUME_FRAMES,
  V8_S4_STACKS,
  V8_S4_TRACK_FRAMES,
  V8_S4_TRACK_X,
  v8S4Overlay,
} from '@render/bossVisualsCore/s4Leviathan';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  RENDER_LAYERS,
  applyColorMatrix,
  isInForbiddenBulletBand,
  type ColorMatrix,
} from '@render/palette';
import { SECTOR_4_SPRITE_IDS } from '@render/sprites/proceduralBakery';
import { resolveV8Mapping } from '@render/sprites/v8Packs';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const PACK_DIR = resolve(ROOT, 'assets/sprites/core-s4-boss');

/** Pinned SHA-256 hashes of the committed core-s4-boss pack (update deliberately when the art changes). */
const PINNED = {
  manifest: '763ed2dd945cac610c74408528d5c41d327991af553a0c640c84ba0d243cb399',
  image: '8e14418e280a4d3efc878cb0c7d5ae8da3615decde5eca8f9c1726fbfe046a7d',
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
const LEGACY_IDS = SECTOR_4_SPRITE_IDS.filter((id) => id.startsWith('boss_s4_'));
const P = 'boss_s4_twin_leviathan_';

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
    bbox: [x0, y0, x1 - x0 + 1, y1 - y0 + 1] as const,
  };
}

/** Track L machine sprites (the boss structure itself), as opposed to damage overlays and code-painted FX. */
const STRUCTURE = manifest.sprites.filter((e) => !['fx', 'scar', 'core', 'shutter', 'track', 'wreck'].some((t) => e.tags.includes(t)));

function hue(r: number, g: number, b: number): [number, number] {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (mx - mn < 1) return [0, 0];
  let h = 0;
  if (mx === r) h = (60 * ((g - b) / (mx - mn)) + 360) % 360;
  else if (mx === g) h = 60 * ((b - r) / (mx - mn)) + 120;
  else h = 60 * ((r - g) / (mx - mn)) + 240;
  return [h, (mx - mn) / mx];
}

describe('v0.8 art bible: Core Sector 4 boss pack (assets/sprites/core-s4-boss)', () => {
  it('manifest schema v1, pixelScale 1, v8b_s4_ prefix, valid layers, anchors & bounds, no wreckOf aliasing', () => {
    expect(manifest.version).toBe(1);
    const ids = new Set<string>();
    for (const e of manifest.sprites) {
      expect(e.id.startsWith('v8b_s4_'), e.id).toBe(true);
      expect(ids.has(e.id), `duplicate ${e.id}`).toBe(false);
      ids.add(e.id);
      expect(e.pixelScale).toBe(1);
      expect(RENDER_LAYERS as readonly string[]).toContain(e.layer);
      expect(Number.isInteger(e.anchorX) && Number.isInteger(e.anchorY), e.id).toBe(true);
      expect(e.x >= 0 && e.y >= 0 && e.x + e.w <= sheet.width && e.y + e.h <= sheet.height, e.id).toBe(true);
      expect(e.wreckOf, e.id).toBeUndefined();
    }
  });

  it('replaces all 20 legacy Sector 4 boss sprites; each turret resolves through a 16-direction set', () => {
    expect(LEGACY_IDS).toHaveLength(20);
    const replaced = new Set([...manifest.sprites.map((e) => e.replaces), ...manifest.dirSets.map((d) => d.replaces)].filter(Boolean));
    for (const legacy of LEGACY_IDS) expect(replaced.has(legacy), `replaces ${legacy}`).toBe(true);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_s4_tf', count: 16, replaces: 'boss_s4_turret_fl' },
      { base: 'v8b_s4_tf', count: 16, replaces: 'boss_s4_turret_fr' },
      { base: 'v8b_s4_tr', count: 16, replaces: 'boss_s4_turret_rl' },
      { base: 'v8b_s4_tr', count: 16, replaces: 'boss_s4_turret_rr' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_s4_hulk_split')).toBe('v8b_s4_wreck');
    expect(mapping.aliases.get('boss_s4_turret_fl')).toBe('v8b_s4_tf_d08');
    expect(mapping.aliases.get('boss_s4_turret_rr')).toBe('v8b_s4_tr_d08');
    expect(mapping.dirSets.get('boss_s4_turret_fr')).toEqual({ base: 'v8b_s4_tf', count: 16 });
    for (const fam of ['v8b_s4_tf', 'v8b_s4_tr']) {
      const sizes = new Set<string>();
      for (let d = 0; d < 16; d++) {
        const f = byId.get(`${fam}_d${String(d).padStart(2, '0')}`)!;
        sizes.add(`${f.w}x${f.h}:${f.anchorX},${f.anchorY}`);
      }
      expect(sizes.size, fam).toBe(1);
    }
  });

  it('dominates the screen: the twin hulls plus outer tracks span >= 180 px, hulls >= 110 px long, a gap between them', () => {
    const l = byId.get('v8b_s4_hull_l')!, r = byId.get('v8b_s4_hull_r')!;
    const tr = byId.get('v8b_s4_track_ro_0')!;
    const L = inspect(l), R = inspect(r);
    expect(L.bbox[3]).toBeGreaterThanOrEqual(110);
    expect(R.bbox[3]).toBeGreaterThanOrEqual(110);
    const outer = V8_S4_TRACK_X[0] + inspect(tr).bbox[2] / 2;
    expect(outer * 2).toBeGreaterThanOrEqual(180);
    // open ground between the hulls (the bridge spans it): the hull sprites stop short of the centre line
    expect(l.anchorX - (L.bbox[0] + L.bbox[2])).toBeGreaterThanOrEqual(10);
    expect(R.bbox[0] - r.anchorX).toBeGreaterThanOrEqual(10);
  });

  it('every part socket sits on its hull: turrets on the barbettes and cores in the cupolas (opaque hull pixels)', () => {
    for (const p of BOSSES.boss_s4_twin_leviathan.parts) {
      const x = p.offsetXFx / 256, y = p.offsetYFx / 256;
      const e = byId.get(x < 0 ? 'v8b_s4_hull_l' : 'v8b_s4_hull_r')!;
      for (const [dx, dy] of [[0, 0], [-8, 0], [8, 0], [0, -8], [0, 8]] as const) {
        expect(px(e, e.anchorX + x + dx, e.anchorY + y + dy)[3], `${p.id} ${dx},${dy}`).toBe(255);
      }
    }
  });

  it('palette: units.json ramps only, <= 32 colours per boss sprite and across the machine, parts <= 16, opaque only', () => {
    const machine = new Set<string>();
    for (const e of manifest.sprites) {
      const st = inspect(e);
      if (!['fx', 'hulk'].some((t) => e.tags.includes(t))) for (const c of st.colours) machine.add(c);
      const strays = [...st.colours].filter((c) => !ALLOWED.has(c));
      expect(strays, `${e.id} colours outside units.json`).toEqual([]);
      expect(st.semi, `${e.id} semi-alpha`).toBe(0);
      const big = ['hull', 'hulk', 'scar', 'bridge'].some((t) => e.tags.includes(t));
      expect(st.colours.size, `${e.id} colour count`).toBeLessThanOrEqual(big ? 32 : 16);
    }
    expect(machine.size, 'machine colour count (structure + damage)').toBeLessThanOrEqual(32);
  });

  it('never sand-coloured: the machine sprites stay out of the tan/ochre band of the dune arena', () => {
    for (const e of STRUCTURE.filter((s) => !s.tags.includes('shadow'))) {
      let tan = 0, n = 0;
      for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) {
        const [r, g, b, a] = px(e, x, y);
        if (!a) continue;
        n++;
        const [h, s] = hue(r, g, b);
        // desert tan / ochre: hue 25-60, moderately saturated, mid value (signal orange is hue < 25 or very saturated)
        if (h >= 25 && h <= 60 && s > 0.2 && s < 0.6 && value(r, g, b) > 0.3) tan++;
      }
      expect(tan / Math.max(1, n), `${e.id} tan fraction`).toBeLessThan(0.02);
    }
  });

  it('value structure: >= 0.45 V between the darkest recess and the brightest lit plate on hulls, bridge, turrets, wreck', () => {
    for (const id of ['v8b_s4_hull_l', 'v8b_s4_hull_r', 'v8b_s4_bridge_intact', 'v8b_s4_tf_d08', 'v8b_s4_tr_d08', 'v8b_s4_core_locked', 'v8b_s4_wreck']) {
      const st = inspect(byId.get(id)!);
      expect(st.vMax - st.vMin, id).toBeGreaterThanOrEqual(0.45);
    }
  });

  it('structure sprites: no orphans, selective outline and top-left light', () => {
    for (const e of STRUCTURE.filter((s) => !s.tags.includes('shadow'))) {
      const st = inspect(e);
      expect(st.orphans, `${e.id} orphans`).toBe(0);
      expect(st.darkEdgeFrac, `${e.id} dark-edge frac`).toBeGreaterThanOrEqual(0.3);
      if (!e.tags.includes('hulk')) expect(st.darkEdgeFrac, `${e.id} dark-edge frac`).toBeLessThanOrEqual(0.9);
      if (e.w >= 20 && e.h >= 20 && !e.tags.includes('hulk')) expect(st.litDelta, `${e.id} top-left lit contrast`).toBeGreaterThan(0.05);
    }
  });

  it('long hard shadows: each hull and the bridge throw a ground shadow reaching >= 8 px past them to the lower-right', () => {
    for (const [obj, shd] of [['v8b_s4_hull_r', 'v8b_s4_shadow_r'], ['v8b_s4_hull_l', 'v8b_s4_shadow_l'], ['v8b_s4_bridge_intact', 'v8b_s4_shadow_bridge_intact']] as const) {
      const o = byId.get(obj)!, s = byId.get(shd)!;
      expect(s.silhouette, shd).toBe(true);
      const ob = inspect(o).bbox, sb = inspect(s).bbox;
      const oRight = ob[0] + ob[2] - o.anchorX, sRight = sb[0] + sb[2] - s.anchorX;
      const oBottom = ob[1] + ob[3] - o.anchorY, sBottom = sb[1] + sb[3] - s.anchorY;
      expect(sRight - oRight, `${shd} x reach`).toBeGreaterThanOrEqual(8);
      expect(sBottom - oBottom, `${shd} y reach`).toBeGreaterThanOrEqual(0);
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
    expect(sha(manifestRaw), 'core-s4-boss/manifest.json').toBe(PINNED.manifest);
    expect(sha(pngRaw), 'core-s4-boss/sheet.png').toBe(PINNED.image);
  });
});

describe('boss_s4_twin_leviathan v0.8 rig (render-only, behind ?v8art=1)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('flag off: the registered spec is the legacy data (hull, treads, scars, shadows, ruts, no overlay)', () => {
    expect(getBossVisualSpec('boss_s4_twin_leviathan')).toBe(BOSS_S4_VISUAL_SPEC);
    expect(BOSS_S4_VISUAL_SPEC.overlay).toBeUndefined();
    expect(BOSS_S4_VISUAL_SPEC.hulkWhole).toBeUndefined();
    expect(BOSS_S4_VISUAL_SPEC.hullSpriteId).toBe('boss_s4_hull');
    expect(BOSS_S4_VISUAL_SPEC.animatedLayers.map((a) => [a.offsetX, a.offsetY, a.frames[0]])).toEqual([[-55, 0, 'boss_s4_treads_0'], [55, 0, 'boss_s4_treads_0']]);
    expect(BOSS_S4_VISUAL_SPEC.scarLayers.map((s) => s.offsetX)).toEqual([-22, 22]);
    expect(BOSS_S4_VISUAL_SPEC.shadowParts).toEqual([{ spriteId: 'boss_s4_hull', offsetX: 0, offsetY: 0, alphaScale: 0.88 }]);
    expect(BOSS_S4_VISUAL_SPEC.trackRuts.map((r) => r.offsetX)).toEqual([-54, 54]);
    expect(BOSS_S4_VISUAL_SPEC.parts.map((p) => p.hideWhenWrecked)).toEqual([undefined, undefined, undefined, undefined]);
    expect(BOSS_S4_VISUAL_SPEC.cores.map((c) => c.coreLightRgb)).toEqual([[1.0, 0.72, 0.22], [1.0, 0.72, 0.22]]);
    expect(BOSS_S4_VISUAL_SPEC.cores[0]!.shutter!.pocketHalfWPx).toBe(11);
    expect(BOSS_S4_VISUAL_SPEC.chainBlastPoints[0]).toEqual([-50, -16]);
  });

  it('flag on: overlay rig (no renderer hull, treads, scars or shadow parts), aiming turrets, whole hulk', () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    expect(BOSS_S4_VISUAL_SPEC.overlay).toBe(v8S4Overlay);
    expect(BOSS_S4_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(byId.has(BOSS_S4_VISUAL_SPEC.hullSpriteId)).toBe(false);
    expect(BOSS_S4_VISUAL_SPEC.animatedLayers).toEqual([]);
    expect(BOSS_S4_VISUAL_SPEC.scarLayers).toEqual([]);
    expect(BOSS_S4_VISUAL_SPEC.shadowParts).toEqual([]);
    expect(BOSS_S4_VISUAL_SPEC.parts.every((p) => p.aimsAtPlayer && p.hideWhenWrecked)).toBe(true);
    expect(BOSS_S4_VISUAL_SPEC.trackRuts.map((r) => r.offsetX)).toEqual([-V8_S4_TRACK_X[0], V8_S4_TRACK_X[0]]);
    const shutter = BOSS_S4_VISUAL_SPEC.cores[0]!.shutter!;
    const leaf = byId.get('v8b_s4_shutter_l')!;
    // the two leaves exactly cover the reactor: each leaf is pocketHalfWPx + 2 wide and at least maxVisibleH2x / 2 tall
    expect(leaf.w - 2).toBe(shutter.pocketHalfWPx);
    expect(shutter.maxVisibleH2x / 2).toBeLessThanOrEqual(leaf.h);
    // the burnt pit that covers each exposed core in the wreck pass is wider than the core sprite's disc
    expect(byId.get('v8b_s4_core_dead')!.w).toBeGreaterThan(byId.get('v8b_s4_core_exposed')!.w);
  });

  it('sim sockets are untouched: visual parts, cores and the generator sockets sit exactly on the sim offsets', async () => {
    const def = BOSSES.boss_s4_twin_leviathan;
    for (const flag of [false, true]) {
      if (flag) vi.stubGlobal('location', { search: '?v8art=1' });
      for (const p of BOSS_S4_VISUAL_SPEC.parts) {
        const simPart = def.parts.find((q) => q.id === p.partId)!;
        expect([p.offsetX * 256, p.offsetY * 256], p.partId).toEqual([simPart.offsetXFx, simPart.offsetYFx]);
      }
      for (const c of BOSS_S4_VISUAL_SPEC.cores) {
        const simCore = def.parts.find((q) => q.id === c.corePartId)!;
        expect([c.offsetX * 256, c.offsetY * 256], c.corePartId).toEqual([simCore.offsetXFx, simCore.offsetYFx]);
      }
    }
    const { SOCKETS } = await import('../../tools/spritegen/units/bossS4/hull.ts');
    const sim = (id: string) => { const q = def.parts.find((p) => p.id === `${P}${id}`)!; return [q.offsetXFx / 256, q.offsetYFx / 256]; };
    for (const [k, v] of Object.entries(SOCKETS.turrets)) expect([...v], k).toEqual(sim(`turret_${k}`));
    for (const [k, v] of Object.entries(SOCKETS.cores)) expect([...v], k).toEqual(sim(`core_${k}`));
  });

  it('damage spots, drag, tracks, plumes and stacks match the generator', async () => {
    const { DAMAGE_SPOTS, DRAG } = await import('../../tools/spritegen/units/bossS4/damage.ts');
    const { PLUME } = await import('../../tools/spritegen/units/bossS4/fx.ts');
    const { STACKS, TRACK_FRAMES, trackX } = await import('../../tools/spritegen/units/bossS4/hull.ts');
    expect(V8_S4_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
    expect(V8_S4_DRAG).toBe(DRAG);
    expect(V8_S4_TRACK_FRAMES).toBe(TRACK_FRAMES);
    expect(V8_S4_PLUME_FRAMES).toBe(PLUME.frames);
    expect([...V8_S4_TRACK_X]).toEqual([trackX(1, 'o'), trackX(1, 'i')]);
    expect(V8_S4_STACKS).toEqual(STACKS(1));
  });

  it('flag on: every overlay sprite exists, per-hull states (one down either side), damage tiers and the defeat sequence', () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    const known = new Set([...byId.keys()]);
    const all = ['turret_fl', 'turret_rl', 'turret_fr', 'turret_rr', 'core_l', 'core_r'].map((k) => `${P}${k}`);
    const without = (...ks: string[]) => all.filter((id) => !ks.some((k) => id === `${P}${k}`));
    const seen = new Set<string>();
    const bridges = new Set<string>();
    const cases: [number, number, number, readonly string[], number][] = [
      [0, 100, -1, all, 1], [0, 0, -1, all, 1], [1, 0, -1, without('turret_fl'), 1], [1, 0, -1, without('turret_fl', 'turret_rl'), 0.3],
      [2, 0, -1, without('turret_fl', 'turret_rl', 'core_l'), 1], [2, 0, -1, without('turret_fr', 'turret_rr', 'core_r'), 1],
      [3, 0, -1, without('turret_fl', 'turret_rl', 'core_l', 'turret_fr', 'turret_rr'), 0.2],
      [3, 0, 10, [], 0], [3, 0, 60, [], 0], [3, 0, 100, [], 0], [3, 0, 150, [], 0],
    ];
    for (const [tier, entry, wreck, alive, coreFrac] of cases) {
      for (let t = 0; t < 480; t += 7) {
        const out: BossOverlaySprite[] = [];
        const st: BossOverlayState = {
          time: t + 0.5, tick: t, phaseIndex: 0, scarTier: tier, entryTicksLeft: entry, wreckAge: wreck, x: 135,
          partAlive: (id) => alive.includes(id),
          partInfo: (id) => (alive.includes(id) ? { dx: 0, dy: 0, hpFrac: id.includes('core') ? coreFrac : 1 } : null),
        };
        v8S4Overlay(st, out);
        for (const o of out) {
          expect(known.has(o.id), o.id).toBe(true);
          expect(Number.isFinite(o.x) && Number.isFinite(o.y) && o.alpha >= 0 && o.alpha <= 1, o.id).toBe(true);
          if (o.layer === 'shadow') expect(byId.get(o.id)!.silhouette, `${o.id} needs a silhouette`).toBe(true);
          seen.add(o.id.replace(/_\d+$/, ''));
          if (o.id.startsWith('v8b_s4_bridge_')) bridges.add(o.id);
        }
      }
    }
    expect([...bridges].sort()).toEqual(['v8b_s4_bridge_brk_l', 'v8b_s4_bridge_brk_r', 'v8b_s4_bridge_intact', 'v8b_s4_bridge_wreck']);
    for (const fam of [
      'v8b_s4_hull_l', 'v8b_s4_hull_r', 'v8b_s4_dmg_l', 'v8b_s4_dmg_r', 'v8b_s4_dead_l', 'v8b_s4_dead_r', 'v8b_s4_track_lo', 'v8b_s4_track_ri',
      'v8b_s4_shadow_l', 'v8b_s4_shadow_dead_r', 'v8b_s4_plume', 'v8b_s4_spray', 'v8b_s4_bigdust', 'v8b_s4_turret_wreck', 'v8b_s4_smoke',
      'v8b_s4_soot', 'v8b_s4_fire', 'v8b_s4_bigfire', 'v8b_s4_spark', 'v8b_s4_scorch', 'v8b_s4_lamp_red_on', 'v8b_s4_core_dead',
    ]) {
      expect(seen.has(fam), fam).toBe(true);
    }
  });

  it('a dead hull is drawn as the dragged wreck, never with its live hull, and only the live hull runs its tracks', () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    const alive = [`${P}turret_fr`, `${P}turret_rr`, `${P}core_r`];
    const out: BossOverlaySprite[] = [];
    v8S4Overlay({
      time: 40, tick: 40, phaseIndex: 2, scarTier: 2, entryTicksLeft: 0, wreckAge: -1, x: 135,
      partAlive: (id) => alive.includes(id), partInfo: () => ({ dx: 0, dy: 0, hpFrac: 1 }),
    }, out);
    const ids = out.map((o) => o.id as string);
    expect(ids).toContain('v8b_s4_dead_l');
    expect(ids).not.toContain('v8b_s4_hull_l');
    expect(ids).toContain('v8b_s4_hull_r');
    expect(ids.some((id) => id.startsWith('v8b_s4_track_l'))).toBe(false);
    expect(ids.some((id) => id.startsWith('v8b_s4_track_r'))).toBe(true);
    expect(out.find((o) => (o.id as string) === 'v8b_s4_dead_l')!.y).toBeGreaterThanOrEqual(V8_S4_DRAG);
  });
});
