// v0.8 art-bible + asset-hash QA gate for the Core Stage 6 final boss pack (`assets/sprites/core-s6-boss/`, task k6):
// the sky dreadnought `boss_s6_otakebi`. Never runs a generator; reads the committed PNG, manifest and ramps, and checks
// the render-only rig in src/render/bossVisualsCore/s6Otakebi.ts against them, against the generator constants and
// against the sim definition. Flag off, the Core S6 spec must still return its legacy data.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BOSSES } from '@content/bosses';
import { BOSS_S6_VISUAL_SPEC, type BossOverlaySprite, type BossOverlayState } from '@render/bossVisuals';
import {
  V8_S6_BEACON,
  V8_S6_BOOMS,
  V8_S6_BOW,
  V8_S6_DAMAGE_SPOTS,
  V8_S6_FLY_SHADOW,
  V8_S6_PIECES,
  V8_S6_PIVOT,
  V8_S6_PODS,
  V8_S6_POD_AFT,
  V8_S6_POD_FORE,
  V8_S6_SWEEP_FRAMES,
  v8S6EngineStates,
  v8S6Overlay,
} from '@render/bossVisualsCore/s6Otakebi';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  RENDER_LAYERS,
  applyColorMatrix,
  isInForbiddenBulletBand,
  type ColorMatrix,
} from '@render/palette';
import { resolveV8Mapping } from '@render/sprites/v8Packs';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const PACK_DIR = resolve(ROOT, 'assets/sprites/core-s6-boss');

/** Pinned SHA-256 hashes of the committed core-s6-boss pack (update deliberately when the art changes). */
const PINNED = {
  manifest: '984c49bb902a8c2ba0f9e19a3b3a20a9b5a264b92c6c4337443aaa54e1b188b2',
  image: '4b62d48c670ba7d6847292094ed34625d15c0a3dbc043b2cda7145b938cec826',
} as const;

/** Every legacy Core S6 boss sprite id (src/render/sprites/bakery/bossS6.ts + the S6 spec in bossVisuals.ts). */
const LEGACY_S6_IDS = [
  'boss_s6_hull', 'boss_s6_hulk_split', 'boss_s6_hull_scar_1', 'boss_s6_hull_scar_2', 'boss_s6_hull_scar_3',
  'boss_s6_thruster_0', 'boss_s6_thruster_1', 'boss_s6_thruster_2', 'boss_s6_thruster_3',
  'boss_s6_wing_fl', 'boss_s6_wing_fr', 'boss_s6_wing_rl', 'boss_s6_wing_rr', 'boss_s6_pylon_l', 'boss_s6_pylon_r',
  'boss_s6_turret_wreck', 'boss_s6_turret_wreck_1', 'boss_s6_core_locked', 'boss_s6_core_bay', 'boss_s6_core_exposed',
  'boss_s6_shutter_left', 'boss_s6_shutter_right',
] as const;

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
    box: [x0, y0, x1, y1] as const,
  };
}

/** Track L machine sprites (the ship itself), as opposed to damage overlays, code-painted FX and 2D extras. */
const STRUCTURE = manifest.sprites.filter((e) => !['fx', 'scar', 'core', 'shadow', 'piece', 'hatch'].some((t) => e.tags.includes(t)));
const ID = 'boss_s6_otakebi';
const BATTERIES = [`${ID}_wing_fl`, `${ID}_wing_fr`, `${ID}_wing_rl`, `${ID}_wing_rr`];
const PYLONS = [`${ID}_pylon_l`, `${ID}_pylon_r`];

describe('v0.8 art bible: Core Stage 6 final boss pack (assets/sprites/core-s6-boss)', () => {
  it('manifest schema v1, pixelScale 1, v8b_s6_ prefix, valid layers, anchors & bounds, no wreckOf aliasing', () => {
    expect(manifest.version).toBe(1);
    const ids = new Set<string>();
    for (const e of manifest.sprites) {
      expect(e.id.startsWith('v8b_s6_'), e.id).toBe(true);
      expect(ids.has(e.id), `duplicate ${e.id}`).toBe(false);
      ids.add(e.id);
      expect(e.pixelScale).toBe(1);
      expect(RENDER_LAYERS as readonly string[]).toContain(e.layer);
      expect(Number.isInteger(e.anchorX) && Number.isInteger(e.anchorY), e.id).toBe(true);
      expect(e.x >= 0 && e.y >= 0 && e.x + e.w <= sheet.width && e.y + e.h <= sheet.height, e.id).toBe(true);
      expect(e.wreckOf, e.id).toBeUndefined();
    }
  });

  it('replaces all 22 legacy Core S6 boss sprites; the four batteries resolve through 16-direction sets', () => {
    const replaced = new Set([...manifest.sprites.map((e) => e.replaces), ...manifest.dirSets.map((d) => d.replaces)].filter(Boolean));
    for (const legacy of LEGACY_S6_IDS) expect(replaced.has(legacy), `replaces ${legacy}`).toBe(true);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_s6_gunf', count: 16, replaces: 'boss_s6_wing_fl' },
      { base: 'v8b_s6_gunf', count: 16, replaces: 'boss_s6_wing_fr' },
      { base: 'v8b_s6_gunr', count: 16, replaces: 'boss_s6_wing_rl' },
      { base: 'v8b_s6_gunr', count: 16, replaces: 'boss_s6_wing_rr' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_s6_hull')).toBe('v8b_s6_hull');
    expect(mapping.aliases.get('boss_s6_hulk_split')).toBe('v8b_s6_wreck');
    expect(mapping.aliases.get('boss_s6_thruster_0')).toBe('v8b_s6_flame_cruise_0');
    expect(mapping.aliases.get('boss_s6_wing_fl')).toBe('v8b_s6_gunf_d08');
    expect(mapping.dirSets.get('boss_s6_wing_rr')).toEqual({ base: 'v8b_s6_gunr', count: 16 });
    for (const fam of ['v8b_s6_gunf', 'v8b_s6_gunr']) {
      const sizes = new Set<string>();
      for (let d = 0; d < 16; d++) {
        const f = byId.get(`${fam}_d${String(d).padStart(2, '0')}`)!;
        sizes.add(`${f.w}x${f.h}:${f.anchorX},${f.anchorY}`);
        // thick barrels survive every direction frame (no dropped diagonals): the turret reaches well past its house
        const st = inspect(f);
        expect(Math.max(st.bbox[0], st.bbox[1]), `${f.id} barrel reach`).toBeGreaterThanOrEqual(30);
      }
      expect(sizes.size, fam).toBe(1);
    }
  });

  it('a colossus: hull >= 196 x 150 px, outer wings take the span to 240-256 px at rest, narrower swept', () => {
    const hull = inspect(byId.get('v8b_s6_hull')!);
    expect(hull.bbox[0]).toBeGreaterThanOrEqual(196);
    expect(hull.bbox[1]).toBeGreaterThanOrEqual(150);
    const span = (k: number) => {
      const e = byId.get(`v8b_s6_wing_r_${k}`)!;
      return 2 * (V8_S6_PIVOT[0] + inspect(e).box[2] - e.anchorX);
    };
    expect(span(0)).toBeGreaterThanOrEqual(240);
    expect(span(0)).toBeLessThanOrEqual(256);
    expect(span(V8_S6_SWEEP_FRAMES - 1)).toBeLessThan(span(0) - 16);
  });

  it('palette: units.json ramps only, <= 32 colours per big sprite, parts <= 16, machine <= 32, opaque pixels only', () => {
    const machine = new Set<string>();
    const big = (e: Entry) => ['v8b_s6_hull', 'v8b_s6_wreck', 'v8b_s6_wreck_sh'].includes(e.id) || e.tags.includes('scar') || e.tags.includes('piece');
    for (const e of manifest.sprites) {
      const st = inspect(e);
      if (!['fx', 'hulk'].some((t) => e.tags.includes(t))) for (const c of st.colours) machine.add(c);
      const strays = [...st.colours].filter((c) => !ALLOWED.has(c));
      expect(strays, `${e.id} colours outside units.json`).toEqual([]);
      expect(st.semi, `${e.id} semi-alpha`).toBe(0);
      expect(st.colours.size, `${e.id} colour count`).toBeLessThanOrEqual(big(e) ? 32 : 16);
    }
    expect(machine.size, 'machine colour count (structure + damage)').toBeLessThanOrEqual(32);
  });

  it('value structure: dark navy mass (median V <= 0.42) with >= 0.55 V to its brightest bevels and trims', () => {
    for (const id of ['v8b_s6_hull', 'v8b_s6_gunf_d08', 'v8b_s6_gunr_d08', 'v8b_s6_wreck']) {
      const st = inspect(byId.get(id)!);
      expect(st.vMax - st.vMin, id).toBeGreaterThanOrEqual(0.55);
    }
    const e = byId.get('v8b_s6_hull')!;
    const vs: number[] = [];
    for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) { const [r, g, b, a] = px(e, x, y); if (a) vs.push(value(r, g, b)); }
    vs.sort((a, b) => a - b);
    expect(vs[vs.length >> 1]!).toBeLessThanOrEqual(0.42);
  });

  it('weak points read as weak points: the batteries are brighter than the deck they stand on', () => {
    const median = (id: string) => {
      const e = byId.get(id)!;
      const vs: number[] = [];
      for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) { const [r, g, b, a] = px(e, x, y); if (a) vs.push(value(r, g, b)); }
      vs.sort((a, b) => a - b);
      return vs[vs.length >> 1]!;
    };
    for (const id of ['v8b_s6_gunf_d08', 'v8b_s6_gunr_d08']) expect(median(id) - median('v8b_s6_hull'), id).toBeGreaterThan(0.15);
  });

  it('structure sprites: no orphans, selective outline and top-left light', () => {
    for (const e of STRUCTURE) {
      const st = inspect(e);
      expect(st.orphans, `${e.id} orphans`).toBe(0);
      expect(st.darkEdgeFrac, `${e.id} dark-edge frac`).toBeGreaterThanOrEqual(0.3);
      if (!e.tags.includes('hulk')) expect(st.darkEdgeFrac, `${e.id} dark-edge frac`).toBeLessThanOrEqual(0.9);
      if (e.w >= 20 && e.h >= 20 && !e.tags.includes('wreck')) expect(st.litDelta, `${e.id} top-left lit contrast`).toBeGreaterThan(0.05);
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
    expect(sha(manifestRaw), 'core-s6-boss/manifest.json').toBe(PINNED.manifest);
    expect(sha(pngRaw), 'core-s6-boss/sheet.png').toBe(PINNED.image);
  });
});

describe('boss_s6_otakebi v0.8 rig (render-only, behind ?v8art=1)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('flag off: the legacy spec data, no overlay, split hulk', () => {
    expect(BOSS_S6_VISUAL_SPEC.overlay).toBeUndefined();
    expect(BOSS_S6_VISUAL_SPEC.hulkWhole).toBeUndefined();
    expect(BOSS_S6_VISUAL_SPEC.animatedLayers.map((a) => [a.offsetX, a.offsetY, a.frames[0]])).toEqual([[-24, -54, 'boss_s6_thruster_0'], [24, -54, 'boss_s6_thruster_0']]);
    expect(BOSS_S6_VISUAL_SPEC.scarLayers.map((s) => [s.offsetX, s.mirrorX])).toEqual([[-24, false], [24, true]]);
    expect(BOSS_S6_VISUAL_SPEC.shadowParts).toEqual([{ spriteId: 'boss_s6_hull', offsetX: 0, offsetY: 0, alphaScale: 0.85 }]);
    expect(BOSS_S6_VISUAL_SPEC.cores[0]!.shutter!.pocketHalfWPx).toBe(13);
    expect(BOSS_S6_VISUAL_SPEC.cores[0]!.coreLightRgb).toEqual([0.68, 0.96, 1.0]);
    expect(BOSS_S6_VISUAL_SPEC.jetOverdrive!.afterburnerOffsets).toEqual([[-24, -56], [24, -56]]);
    expect(BOSS_S6_VISUAL_SPEC.jetOverdrive!.overdriveLightRgb).toEqual([0.46, 0.94, 1.0]);
    expect(BOSS_S6_VISUAL_SPEC.parts.map((p) => p.wreckedSpriteId)).toEqual([
      'boss_s6_turret_wreck', 'boss_s6_turret_wreck_1', 'boss_s6_turret_wreck_1', 'boss_s6_turret_wreck', 'boss_s6_turret_wreck', 'boss_s6_turret_wreck_1',
    ]);
    expect(BOSS_S6_VISUAL_SPEC.chainBlastPoints.length).toBe(14);
  });

  it('flag on: dreadnought data (overlay shadow, wings and flames, one full-size scar layer, whole hulk)', () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    expect(BOSS_S6_VISUAL_SPEC.overlay).toBe(v8S6Overlay);
    expect(BOSS_S6_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(BOSS_S6_VISUAL_SPEC.animatedLayers).toEqual([]);
    expect(BOSS_S6_VISUAL_SPEC.shadowParts).toEqual([]);
    expect(BOSS_S6_VISUAL_SPEC.scarLayers).toEqual([{ tierSprites: ['v8b_s6_dmg_1', 'v8b_s6_dmg_2', 'v8b_s6_dmg_3'], offsetX: 0, offsetY: 0 }]);
    expect(BOSS_S6_VISUAL_SPEC.cores[0]!.offsetX).toBe(0);
    expect(BOSS_S6_VISUAL_SPEC.cores[0]!.offsetY).toBe(0);
    expect(BOSS_S6_VISUAL_SPEC.jetOverdrive!.jetPhaseIndex).toBe(1);
    expect(BOSS_S6_VISUAL_SPEC.jetOverdrive!.afterburnerOffsets).toEqual(V8_S6_BOOMS.map(([x, y]) => [x, y - 4]));
    expect(BOSS_S6_VISUAL_SPEC.parts.filter((p) => PYLONS.includes(p.partId)).map((p) => p.wreckedSpriteId)).toEqual(['v8b_s6_pylon_wreck_l', 'v8b_s6_pylon_wreck_r']);
    for (const p of BOSS_S6_VISUAL_SPEC.parts) expect(byId.has(p.wreckedSpriteId) || LEGACY_S6_IDS.includes(p.wreckedSpriteId as (typeof LEGACY_S6_IDS)[number]), p.partId).toBe(true);
  });

  it('sim sockets are untouched: visual parts, cores and the generator sockets sit exactly on the sim part offsets', async () => {
    const def = BOSSES.boss_s6_otakebi;
    const sim = (id: string) => { const q = def.parts.find((p) => p.id === id)!; return [q.offsetXFx / 256, q.offsetYFx / 256]; };
    for (const flag of ['', '?v8art=1']) {
      vi.stubGlobal('location', { search: flag });
      for (const p of BOSS_S6_VISUAL_SPEC.parts) expect([p.offsetX, p.offsetY], p.partId).toEqual(sim(p.partId));
      expect([BOSS_S6_VISUAL_SPEC.cores[0]!.offsetX, BOSS_S6_VISUAL_SPEC.cores[0]!.offsetY]).toEqual(sim(`${ID}_core`));
    }
    const { SOCKETS } = await import('../../tools/spritegen/units/bossS6/ship.ts');
    expect([...SOCKETS.core]).toEqual(sim(`${ID}_core`));
    expect(SOCKETS.front.map((s) => [...s])).toEqual([sim(`${ID}_wing_fl`), sim(`${ID}_wing_fr`)]);
    expect(SOCKETS.rear.map((s) => [...s])).toEqual([sim(`${ID}_wing_rl`), sim(`${ID}_wing_rr`)]);
    expect(SOCKETS.pylon.map((s) => [...s])).toEqual([sim(`${ID}_pylon_l`), sim(`${ID}_pylon_r`)]);
  });

  it('rig constants match the generator (shadow, booms, pivot, pods, lamps, damage spots, falling sections)', async () => {
    const ship = await import('../../tools/spritegen/units/bossS6/ship.ts');
    const { DAMAGE_SPOTS, PIECE_CENTRE } = await import('../../tools/spritegen/units/bossS6/damage.ts');
    const { FLY_SHADOW } = await import('../../tools/spritegen/units/bossS6/fx.ts');
    expect([...V8_S6_FLY_SHADOW]).toEqual([...FLY_SHADOW]);
    expect(V8_S6_BOOMS.map((b) => [...b])).toEqual(ship.MACHINE.booms.map((b) => [...b]));
    expect([...V8_S6_PIVOT]).toEqual([...ship.PIVOT]);
    expect(V8_S6_SWEEP_FRAMES).toBe(ship.SWEEP_FRAMES);
    for (let k = 0; k < ship.SWEEP_FRAMES; k++) expect([...V8_S6_PODS[k]!]).toEqual([...ship.podAt('B', 1, ship.sweepOf(k))]);
    expect([V8_S6_POD_FORE, V8_S6_POD_AFT]).toEqual([ship.POD.fore, ship.POD.aft]);
    expect([...V8_S6_BEACON]).toEqual([...ship.MACHINE.beacon]);
    expect([...V8_S6_BOW]).toEqual([...ship.MACHINE.bow]);
    expect(V8_S6_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
    expect(V8_S6_PIECES.map(([, x, y]) => [x, y])).toEqual([[...PIECE_CENTRE.boomL], [...PIECE_CENTRE.boomR], [...PIECE_CENTRE.crown]]);
  });

  it('engines fail one by one as batteries, pylons and the core damage tiers fall', () => {
    const all = (id: string) => [...BATTERIES, ...PYLONS].includes(id);
    expect(v8S6EngineStates(0, 0, all)).toEqual([0, 0, 0, 0]);
    expect(v8S6EngineStates(0, 0, (id) => id !== BATTERIES[0])).toEqual([1, 0, 0, 0]);
    expect(v8S6EngineStates(1, 0, (id) => PYLONS.includes(id))).toEqual([1, 1, 0, 0]);
    expect(v8S6EngineStates(1, 0, (id) => id === PYLONS[1])).toEqual([2, 1, 1, 0]);
    expect(v8S6EngineStates(2, 1, () => false)).toEqual([2, 2, 1, 1]);
    expect(v8S6EngineStates(2, 2, () => false)).toEqual([3, 2, 1, 1]);
    expect(v8S6EngineStates(2, 3, () => false)).toEqual([3, 3, 2, 1]);
  });

  it('flag on: every overlay sprite exists in the pack, across entry, both modes, damage tiers and the break-up', () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    const known = new Set([...byId.keys()]);
    const seen = new Set<string>();
    const run = (phase: number, tier: number, entry: number, wreck: number, alive: readonly string[], t0: number) => {
      for (let t = t0; t < t0 + 240; t += 3) {
        const out: BossOverlaySprite[] = [];
        const st: BossOverlayState = {
          time: t + 0.5, tick: t, phaseIndex: phase, scarTier: tier, entryTicksLeft: entry, wreckAge: wreck, x: 135,
          partAlive: (id) => alive.includes(id),
        };
        v8S6Overlay(st, out);
        for (const o of out) {
          expect(known.has(o.id), o.id).toBe(true);
          expect(Number.isFinite(o.x) && Number.isFinite(o.y) && o.alpha >= 0 && o.alpha <= 1, o.id).toBe(true);
          if (o.layer === 'shadow') expect(byId.get(o.id)!.silhouette, `${o.id} shadow needs a silhouette`).toBe(true);
          seen.add(o.id.replace(/_\d+$/, ''));
        }
      }
    };
    run(0, 0, 110, -1, [...BATTERIES], 0);
    run(0, 0, 60, -1, [...BATTERIES], 1000);
    run(0, 0, 0, -1, [...BATTERIES], 2000);
    run(0, 0, 0, -1, BATTERIES.slice(1), 3000);
    run(1, 0, 0, -1, [...PYLONS], 4000);
    run(1, 0, 0, -1, [PYLONS[1]!], 5000);
    run(2, 1, 0, -1, [], 6000);
    run(2, 3, 0, -1, [], 7000);
    for (const age of [10, 50, 75, 90, 110, 130, 150]) run(0, 3, 0, age, [], 8000 + age * 10);
    for (const fam of [
      'v8b_s6_hull', 'v8b_s6_wing_l', 'v8b_s6_wing_r', 'v8b_s6_trail', 'v8b_s6_flame_cruise', 'v8b_s6_flame_jet', 'v8b_s6_flame_pod',
      'v8b_s6_flame_sick', 'v8b_s6_glow_blue', 'v8b_s6_glow_amber', 'v8b_s6_glow_core', 'v8b_s6_hatch_l', 'v8b_s6_hatch_r', 'v8b_s6_smoke',
      'v8b_s6_soot', 'v8b_s6_bigsoot', 'v8b_s6_fire', 'v8b_s6_bigfire', 'v8b_s6_lamp_red_on', 'v8b_s6_lamp_green_on', 'v8b_s6_cloud',
      'v8b_s6_wreck_sh', 'v8b_s6_piece_booml', 'v8b_s6_piece_boomr', 'v8b_s6_piece_crown', 'v8b_s6_spark', 'v8b_s6_debris',
    ]) {
      expect(seen.has(fam), fam).toBe(true);
    }
    for (const s of BOSS_S6_VISUAL_SPEC.scarLayers) for (const f of s.tierSprites) expect(byId.has(f), f).toBe(true);
  });

  it('jet mode is a visible transformation: wings sweep through every frame and the thrusters change', () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    const frame = (phase: number, t: number) => {
      const out: BossOverlaySprite[] = [];
      v8S6Overlay({ time: t, tick: Math.floor(t), phaseIndex: phase, scarTier: 0, entryTicksLeft: 0, wreckAge: -1, x: 135, partAlive: () => true }, out);
      return out.filter((o) => o.layer === 'under').map((o) => o.id as string);
    };
    frame(0, 20000);
    const cruise = frame(0, 20010);
    expect(cruise).toContain('v8b_s6_wing_r_0');
    expect(cruise.some((id) => id.startsWith('v8b_s6_flame_cruise'))).toBe(true);
    const sweeps = new Set<string>();
    for (let t = 20020; t < 20080; t += 2) for (const id of frame(1, t)) if (id.startsWith('v8b_s6_wing_r_')) sweeps.add(id);
    expect([...sweeps].sort()).toEqual(['v8b_s6_wing_r_0', 'v8b_s6_wing_r_1', 'v8b_s6_wing_r_2', 'v8b_s6_wing_r_3']);
    const jet = frame(1, 20120);
    expect(jet).toContain('v8b_s6_wing_r_3');
    expect(jet.some((id) => id.startsWith('v8b_s6_flame_jet'))).toBe(true);
    expect(jet.some((id) => id.startsWith('v8b_s6_flame_pod'))).toBe(true);
    expect(jet.some((id) => id.startsWith('v8b_s6_flame_cruise'))).toBe(false);
  });
});
