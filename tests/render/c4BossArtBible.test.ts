// v0.8 art-bible + asset-hash QA gate for the Classic Stage 4 boss pack (`assets/sprites/c4-boss/`, task b4):
// the railway fortress `boss_c4_rail_dome`. Never runs a generator; reads the committed PNG, manifest and ramps, and
// checks the render-only rig in src/render/bossVisualsClassic/c4RailDome.ts against them and the sim definition.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLASSIC_BOSSES } from '@content/classic/classicBosses';
import type { BossOverlaySprite, BossOverlayState } from '@render/bossVisuals';
import {
  BOSS_C4_VISUAL_SPEC,
  V8_C4_BOGIES,
  V8_C4_BOGIE_FRAMES,
  V8_C4_BOGIE_PX,
  V8_C4_CROWN_FRAMES,
  V8_C4_DAMAGE_SPOTS,
  V8_C4_HULL_SHADOW,
  V8_C4_TRESTLE_SHADOW,
  V8_C4_TRESTLE_YS,
  v8C4CrownFrame,
  v8C4Overlay,
} from '@render/bossVisualsClassic/c4RailDome';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  RENDER_LAYERS,
  applyColorMatrix,
  isInForbiddenBulletBand,
  type ColorMatrix,
} from '@render/palette';
import { CLASSIC_C4_BOSS_SPRITE_IDS } from '@render/sprites/bakery/classic/c4RailDome';
import { resolveV8Mapping } from '@render/sprites/v8Packs';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const PACK_DIR = resolve(ROOT, 'assets/sprites/c4-boss');

/** Pinned SHA-256 hashes of the committed c4-boss pack (update deliberately when the art changes). */
const PINNED = {
  manifest: 'cf3f34bfef0038d51dfbe6b9b3e6bd8a3a9f626e8863a1d2088615e19b63f790',
  image: '469aeb3b03f887fd0ace9f7544ef9b079e580c8992cc75610aa7cdf89c4248f0',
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

/** Track L machine sprites (the boss structure itself), as opposed to damage overlays and code-painted FX. */
/** Core states sit inside the dome's well, the crown is cut from the dome, and bogies / trucks / the trestle are small
 *  multi-plane machinery seen edge-on: they are left out of the strict edge checks (the hull and parts carry them). */
const STRUCTURE = manifest.sprites.filter((e) => !['fx', 'scar', 'core', 'crown', 'shutter', 'bogie', 'truck', 'track'].some((t) => e.tags.includes(t)));

const FORTRESS_PARTS = ['boss_c4_rail_dome_armor_l', 'boss_c4_rail_dome_armor_r', 'boss_c4_rail_dome_cannon_l', 'boss_c4_rail_dome_cannon_r'];
const ALL_PARTS = [...FORTRESS_PARTS, 'boss_c4_rail_dome_gun_car'];

function state(o: Partial<BossOverlayState> & { alive?: readonly string[] }): BossOverlayState {
  const alive = o.alive ?? ALL_PARTS;
  return {
    time: o.time ?? 0.5, tick: o.tick ?? 0, phaseIndex: o.phaseIndex ?? 0, scarTier: o.scarTier ?? 0,
    entryTicksLeft: o.entryTicksLeft ?? 0, wreckAge: o.wreckAge ?? -1, x: o.x ?? 110,
    partAlive: (id) => alive.includes(id),
  };
}

describe('v0.8 art bible: Stage 4 boss pack (assets/sprites/c4-boss)', () => {
  it('manifest schema v1, pixelScale 1, v8b_c4_ prefix, valid layers, anchors & bounds, no wreckOf aliasing', () => {
    expect(manifest.version).toBe(1);
    const ids = new Set<string>();
    for (const e of manifest.sprites) {
      expect(e.id.startsWith('v8b_c4_'), e.id).toBe(true);
      expect(ids.has(e.id), `duplicate ${e.id}`).toBe(false);
      ids.add(e.id);
      expect(e.pixelScale).toBe(1);
      expect(RENDER_LAYERS as readonly string[]).toContain(e.layer);
      expect(Number.isInteger(e.anchorX) && Number.isInteger(e.anchorY), e.id).toBe(true);
      expect(e.x >= 0 && e.y >= 0 && e.x + e.w <= sheet.width && e.y + e.h <= sheet.height, e.id).toBe(true);
      expect(e.wreckOf, e.id).toBeUndefined();
    }
  });

  it('replaces every legacy Stage 4 boss sprite, and both rail cannons resolve through one 9-direction set', () => {
    const replaced = new Set([...manifest.sprites.map((e) => e.replaces), ...manifest.dirSets.map((d) => d.replaces)].filter(Boolean));
    for (const legacy of CLASSIC_C4_BOSS_SPRITE_IDS) expect(replaced.has(legacy), `replaces ${legacy}`).toBe(true);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_c4_cannon', count: 9, replaces: 'boss_c4_cannon_l' },
      { base: 'v8b_c4_cannon', count: 9, replaces: 'boss_c4_cannon_r' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_c4_hull')).toBe('v8b_c4_hull');
    expect(mapping.aliases.get('boss_c4_hulk_split')).toBe('v8b_c4_wreck');
    expect(mapping.aliases.get('boss_c4_cannon_l')).toBe('v8b_c4_cannon_d04');
    expect(mapping.dirSets.get('boss_c4_cannon_r')).toEqual({ base: 'v8b_c4_cannon', count: 9 });
    for (const [fam, n, sep] of [['v8b_c4_cannon', 9, '_d'], ['v8b_c4_bogie', V8_C4_BOGIE_FRAMES, '_'], ['v8b_c4_crown', V8_C4_CROWN_FRAMES, '_']] as const) {
      const sizes = new Set<string>();
      for (let d = 0; d < n; d++) {
        const f = byId.get(`${fam}${sep}${sep === '_d' ? String(d).padStart(2, '0') : d}`)!;
        expect(f, `${fam} ${d}`).toBeDefined();
        sizes.add(`${f.w}x${f.h}:${f.anchorX},${f.anchorY}`);
      }
      expect(sizes.size, fam).toBe(1);
    }
  });

  it('dominates the screen: hull >= 135 px wide (bogies and the gun car add ~30 more) and >= 140 px tall; trestles span the 270 px playfield', () => {
    const hull = inspect(byId.get('v8b_c4_hull')!);
    expect(hull.bbox[0]).toBeGreaterThanOrEqual(135);
    expect(hull.bbox[1]).toBeGreaterThanOrEqual(140);
    const tr = byId.get('v8b_c4_trestle')!;
    // drawn screen-centred (x 135) whatever the boss x: both edges must clear the playfield
    expect(tr.anchorX).toBeGreaterThanOrEqual(135);
    expect(tr.w - tr.anchorX).toBeGreaterThanOrEqual(135);
  });

  it('palette: units.json ramps only, <= 32 colours per boss sprite, parts <= 16, opaque pixels only', () => {
    const machine = new Set<string>();
    for (const e of manifest.sprites) {
      const st = inspect(e);
      if (!['fx', 'hulk', 'track'].some((t) => e.tags.includes(t))) for (const c of st.colours) machine.add(c);
      const strays = [...st.colours].filter((c) => !ALLOWED.has(c));
      expect(strays, `${e.id} colours outside units.json`).toEqual([]);
      expect(st.semi, `${e.id} semi-alpha`).toBe(0);
      const big = e.id === 'v8b_c4_hull' || e.id === 'v8b_c4_wreck' || e.tags.includes('scar');
      expect(st.colours.size, `${e.id} colour count`).toBeLessThanOrEqual(big ? 32 : 16);
    }
    expect(machine.size, 'machine colour count (structure + damage)').toBeLessThanOrEqual(32);
  });

  it('value structure: >= 0.45 V between the darkest recess and the brightest lit plate (hull, dome crown, cannon, wreck)', () => {
    for (const id of ['v8b_c4_hull', 'v8b_c4_crown_0', 'v8b_c4_cannon_d04', 'v8b_c4_gun_car', 'v8b_c4_wreck']) {
      const st = inspect(byId.get(id)!);
      expect(st.vMax - st.vMin, id).toBeGreaterThanOrEqual(0.45);
    }
  });

  it('structure sprites: no orphans, selective outline and top-left light', () => {
    for (const e of STRUCTURE) {
      const st = inspect(e);
      expect(st.orphans, `${e.id} orphans`).toBe(0);
      expect(st.darkEdgeFrac, `${e.id} dark-edge frac`).toBeGreaterThanOrEqual(0.3);
      if (!e.tags.includes('hulk')) expect(st.darkEdgeFrac, `${e.id} dark-edge frac`).toBeLessThanOrEqual(0.9);
      if (e.w >= 20 && e.h >= 20) expect(st.litDelta, `${e.id} top-left lit contrast`).toBeGreaterThan(0.05);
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
    expect(sha(manifestRaw), 'c4-boss/manifest.json').toBe(PINNED.manifest);
    expect(sha(pngRaw), 'c4-boss/sheet.png').toBe(PINNED.image);
  });
});

describe('boss_c4_rail_dome v0.8 rig (render-only, behind ?v8art=1)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('flag off: legacy spec data, no overlay, split hulk', () => {
    expect(BOSS_C4_VISUAL_SPEC.overlay).toBeUndefined();
    expect(BOSS_C4_VISUAL_SPEC.hulkWhole).toBe(false);
    expect(BOSS_C4_VISUAL_SPEC.animatedLayers.map((a) => [a.offsetX, a.offsetY])).toEqual([[-44, 4], [44, 4], [0, 0]]);
    expect(BOSS_C4_VISUAL_SPEC.scarLayers).toHaveLength(2);
    expect(BOSS_C4_VISUAL_SPEC.shadowParts).toHaveLength(2);
    expect(BOSS_C4_VISUAL_SPEC.cores[0]!.shutter?.pocketHalfWPx).toBe(15);
    expect(BOSS_C4_VISUAL_SPEC.cores[0]!.coreLightRgb).toEqual([1.0, 0.54, 0.16]);
    expect(BOSS_C4_VISUAL_SPEC.parts.find((p) => p.partId === 'boss_c4_rail_dome_gun_car')!.hideWhenWrecked).toBe(true);
    expect(BOSS_C4_VISUAL_SPEC.chainBlastPoints[0]).toEqual([-39, -25]);
  });

  it('flag on: railway-fortress data (overlay, one full-size scar layer, no shutters, the car stays as a wreck, whole hulk)', () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    expect(BOSS_C4_VISUAL_SPEC.overlay).toBe(v8C4Overlay);
    expect(BOSS_C4_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(BOSS_C4_VISUAL_SPEC.scarLayers).toEqual([{ tierSprites: ['v8b_c4_dmg_1', 'v8b_c4_dmg_2', 'v8b_c4_dmg_3'], offsetX: 0, offsetY: 0 }]);
    expect(BOSS_C4_VISUAL_SPEC.cores[0]!.shutter).toBeUndefined();
    const car = BOSS_C4_VISUAL_SPEC.parts.find((p) => p.partId === 'boss_c4_rail_dome_gun_car')!;
    expect([car.hideWhenWrecked, car.wreckedSpriteId]).toEqual([false, 'v8b_c4_gun_car_wreck']);
    expect(BOSS_C4_VISUAL_SPEC.shadowParts.map((s) => s.partId)).toEqual(['boss_c4_rail_dome_gun_car']);
    expect(BOSS_C4_VISUAL_SPEC.animatedLayers.map((a) => a.partId)).toEqual(['boss_c4_rail_dome_gun_car']);
  });

  it('sim sockets are untouched: visual parts and the generator sockets sit exactly on the sim part offsets', async () => {
    const def = CLASSIC_BOSSES.boss_c4_rail_dome;
    const unit = def.parts.find((q) => q.id === 'boss_c4_rail_dome_gun_car')!.offsetXFx / 72;
    for (const flag of ['', '?v8art=1']) {
      vi.stubGlobal('location', { search: flag });
      for (const p of BOSS_C4_VISUAL_SPEC.parts) {
        const simPart = def.parts.find((q) => q.id === p.partId)!;
        expect([p.offsetX * unit, p.offsetY * unit], p.partId).toEqual([simPart.offsetXFx, simPart.offsetYFx]);
      }
      const core = def.parts.find((q) => q.id === 'boss_c4_rail_dome_core')!;
      expect([BOSS_C4_VISUAL_SPEC.cores[0]!.offsetX * unit, BOSS_C4_VISUAL_SPEC.cores[0]!.offsetY * unit]).toEqual([core.offsetXFx, core.offsetYFx]);
    }
    const { SOCKETS, GUN_CAR_SLIDE } = await import('../../tools/spritegen/units/bossC4/hull.ts');
    const sim = (id: string) => { const q = def.parts.find((p) => p.id === `boss_c4_rail_dome_${id}`)!; return [q.offsetXFx / unit, q.offsetYFx / unit]; };
    expect(SOCKETS.core).toEqual(sim('core'));
    expect(SOCKETS.gunCar).toEqual(sim('gun_car'));
    expect(SOCKETS.banks).toEqual([sim('armor_l'), sim('armor_r')]);
    expect(SOCKETS.cannons).toEqual([sim('cannon_l'), sim('cannon_r')]);
    expect(GUN_CAR_SLIDE * unit).toBe(def.parts.find((q) => q.id === 'boss_c4_rail_dome_gun_car')!.slideOffsetYFx);
  });

  it('geometry constants match the generator (damage spots, shadows, trestles, bogies, crown frames)', async () => {
    const { DAMAGE_SPOTS } = await import('../../tools/spritegen/units/bossC4/damage.ts');
    const { HULL_SHADOW, TRESTLE_SHADOW } = await import('../../tools/spritegen/units/bossC4/fx.ts');
    const { BOGIES, TRESTLE_YS } = await import('../../tools/spritegen/units/bossC4/hull.ts');
    const { BOGIE_FRAMES, BOGIE_PX_PER_FRAME, CROWN_OPEN } = await import('../../tools/spritegen/units/bossC4/parts.ts');
    expect(V8_C4_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
    expect([...V8_C4_HULL_SHADOW]).toEqual([...HULL_SHADOW]);
    expect([...V8_C4_TRESTLE_SHADOW]).toEqual([...TRESTLE_SHADOW]);
    expect([...V8_C4_TRESTLE_YS]).toEqual([...TRESTLE_YS]);
    expect(V8_C4_BOGIES).toEqual(BOGIES);
    expect(V8_C4_BOGIE_FRAMES).toBe(BOGIE_FRAMES);
    expect(V8_C4_BOGIE_PX).toBeCloseTo(BOGIE_PX_PER_FRAME, 9);
    expect(V8_C4_CROWN_FRAMES).toBe(CROWN_OPEN.length);
  });

  it('crown petals open with losses and phase, and only fully once the four fortress parts are gone', () => {
    expect(v8C4CrownFrame(state({}))).toBe(0);
    expect(v8C4CrownFrame(state({ phaseIndex: 1 }))).toBe(1);
    expect(v8C4CrownFrame(state({ phaseIndex: 1, alive: ALL_PARTS.slice(2) }))).toBe(3);
    expect(v8C4CrownFrame(state({ phaseIndex: 1, alive: ALL_PARTS.slice(3) }))).toBe(3);
    expect(v8C4CrownFrame(state({ alive: ['boss_c4_rail_dome_gun_car'] }))).toBe(4);
    expect(v8C4CrownFrame(state({ wreckAge: 10, alive: [] }))).toBe(4);
  });

  it('bogies roll with the traverse; trestles stay screen-fixed through the entry glide and the traverse', () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    const frameAt = (x: number) => { const out: BossOverlaySprite[] = []; v8C4Overlay(state({ x }), out); return out; };
    const bog = (x: number) => frameAt(x).find((o) => o.id.startsWith('v8b_c4_bogie_'))!.id;
    expect(bog(94)).not.toBe(bog(94 + V8_C4_BOGIE_PX * 1.01));
    expect(bog(94)).toBe(bog(94 + V8_C4_BOGIE_PX * V8_C4_BOGIE_FRAMES));
    for (const x of [80, 110, 134]) {
      const tr = frameAt(x).filter((o) => (o.id as string) === 'v8b_c4_trestle');
      expect(tr.map((o) => [x + o.x, 96 + o.y])).toEqual(V8_C4_TRESTLE_YS.map((y) => [135, 96 + y]));
    }
    // entry: the boss glides from y -48 at 1.5 px/tick; the trestles must not move on screen
    for (const left of [119, 90, 40, 23]) {
      const out: BossOverlaySprite[] = [];
      const tick = 1000 + (120 - left);
      v8C4Overlay(state({ entryTicksLeft: left, tick, time: tick }), out);
      const by = Math.min(96, -48 + 1.5 * (120 - left));
      const tr = out.find((o) => (o.id as string) === 'v8b_c4_trestle')!;
      expect(by + tr.y).toBeCloseTo(96 + V8_C4_TRESTLE_YS[0]!, 6);
    }
  });

  it('flag on: every overlay sprite exists in the pack, across entry, damage tiers and the defeat sequence', () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    const known = new Set([...byId.keys()]);
    const seen = new Set<string>();
    for (const [phase, tier, entry, wreck, alive] of [
      [0, 0, 100, -1, ALL_PARTS], [0, 0, 0, -1, ALL_PARTS], [0, 1, 0, -1, ALL_PARTS.slice(1)], [1, 2, 0, -1, ALL_PARTS.slice(2)],
      [1, 3, 0, -1, []], [0, 3, 0, 10, []], [0, 3, 0, 60, []], [0, 3, 0, 100, []], [0, 3, 0, 150, []],
    ] as const) {
      for (let t = 0; t < 480; t += 7) {
        const out: BossOverlaySprite[] = [];
        v8C4Overlay(state({ time: t + 0.5, tick: t, phaseIndex: phase, scarTier: tier, entryTicksLeft: entry, wreckAge: wreck, x: 80 + (t % 55), alive }), out);
        for (const o of out) {
          expect(known.has(o.id), o.id).toBe(true);
          expect(Number.isFinite(o.x) && Number.isFinite(o.y) && o.alpha >= 0 && o.alpha <= 1, o.id).toBe(true);
          seen.add(o.id.replace(/_(d0)?\d+$/, ''));
        }
      }
    }
    for (const fam of ['v8b_c4_trestle', 'v8b_c4_trestle_sil', 'v8b_c4_bogie', 'v8b_c4_hull_sil', 'v8b_c4_wreck_sil', 'v8b_c4_crown', 'v8b_c4_bigsmoke', 'v8b_c4_bigsoot', 'v8b_c4_steam', 'v8b_c4_fire', 'v8b_c4_bigfire', 'v8b_c4_spark', 'v8b_c4_lamp_red_on', 'v8b_c4_glow_core']) {
      expect(seen.has(fam), fam).toBe(true);
    }
    const replaced = new Set(manifest.sprites.map((e) => e.replaces).filter(Boolean));
    for (const s of BOSS_C4_VISUAL_SPEC.scarLayers) for (const f of s.tierSprites) expect(byId.has(f), f).toBe(true);
    for (const s of BOSS_C4_VISUAL_SPEC.shadowParts) expect(byId.has(s.spriteId) || replaced.has(s.spriteId), s.spriteId).toBe(true);
    for (const p of BOSS_C4_VISUAL_SPEC.parts) {
      for (const id of [p.liveSpriteId, p.wreckedSpriteId]) expect(byId.has(id) || replaced.has(id) || manifest.dirSets.some((d) => d.replaces === id), id).toBe(true);
    }
    for (const a of BOSS_C4_VISUAL_SPEC.animatedLayers) for (const f of a.frames) expect(byId.has(f), f).toBe(true);
  });
});
