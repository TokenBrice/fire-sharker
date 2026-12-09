// v0.8 art-bible + asset-hash QA gate for the Classic Stage 8 boss pack (`assets/sprites/c8-boss/`, task b8):
// the fleet carrier `boss_c8_carrier`. Never runs a generator; reads the committed PNG, manifest and ramps, and checks
// the render-only rig in src/render/bossVisualsClassic/c8Carrier.ts against them and against the sim definition.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLASSIC_BOSSES } from '@content/classic/classicBosses';
import type { BossOverlaySprite, BossOverlayState } from '@render/bossVisuals';
import {
  BOSS_C8_VISUAL_SPEC,
  V8_C8_DAMAGE_SPOTS,
  V8_C8_FUNNEL,
  V8_C8_HULL_SHADOW,
  V8_C8_LIFTS,
  V8_C8_PIT_FRAMES,
  V8_C8_RADAR,
  V8_C8_WASH_FRAMES,
  v8C8LiftDepth,
  v8C8Overlay,
} from '@render/bossVisualsClassic/c8Carrier';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  RENDER_LAYERS,
  applyColorMatrix,
  isInForbiddenBulletBand,
  type ColorMatrix,
} from '@render/palette';
import { CLASSIC_C8_BOSS_SPRITE_IDS } from '@render/sprites/bakery/classic/c8Carrier';
import { resolveV8Mapping } from '@render/sprites/v8Packs';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const PACK_DIR = resolve(ROOT, 'assets/sprites/c8-boss');

/** Pinned SHA-256 hashes of the committed c8-boss pack (update deliberately when the art changes). */
const PINNED = {
  manifest: 'a49633c14db1f9cb3e56e4aca82af1f21efc9d0e4f42c5e988e684eae05f4be0',
  image: '6ede5bd1c1ba812f5294cbfdc4d2765c2392ab7833333243de48f7017f1f91f9',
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
/** Core states and lowered-lift pits sit inside the hull's hazard-ringed wells (their rim is the deck's), so they are
 *  left out of the edge checks, as are the radar frames and the elevator wrecks (open burning pits). */
const STRUCTURE = manifest.sprites.filter((e) => !['fx', 'scar', 'core', 'radar', 'pit', 'wreck'].some((t) => e.tags.includes(t)));

describe('v0.8 art bible: Stage 8 boss pack (assets/sprites/c8-boss)', () => {
  it('manifest schema v1, pixelScale 1, v8b_c8_ prefix, valid layers, anchors & bounds, no wreckOf aliasing', () => {
    expect(manifest.version).toBe(1);
    const ids = new Set<string>();
    for (const e of manifest.sprites) {
      expect(e.id.startsWith('v8b_c8_'), e.id).toBe(true);
      expect(ids.has(e.id), `duplicate ${e.id}`).toBe(false);
      ids.add(e.id);
      expect(e.pixelScale).toBe(1);
      expect(RENDER_LAYERS as readonly string[]).toContain(e.layer);
      expect(Number.isInteger(e.anchorX) && Number.isInteger(e.anchorY), e.id).toBe(true);
      expect(e.x >= 0 && e.y >= 0 && e.x + e.w <= sheet.width && e.y + e.h <= sheet.height, e.id).toBe(true);
      expect(e.wreckOf, e.id).toBeUndefined();
    }
  });

  it('replaces all 16 legacy Stage 8 boss sprites, and the four elevators resolve through one 9-direction set', () => {
    const replaced = new Set([...manifest.sprites.map((e) => e.replaces), ...manifest.dirSets.map((d) => d.replaces)].filter(Boolean));
    expect(CLASSIC_C8_BOSS_SPRITE_IDS).toHaveLength(16);
    for (const legacy of CLASSIC_C8_BOSS_SPRITE_IDS) expect(replaced.has(legacy), `replaces ${legacy}`).toBe(true);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_c8_lift', count: 9, replaces: 'boss_c8_hatch_l' },
      { base: 'v8b_c8_lift', count: 9, replaces: 'boss_c8_hatch_r' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_c8_hull')).toBe('v8b_c8_hull');
    expect(mapping.aliases.get('boss_c8_hulk_split')).toBe('v8b_c8_wreck');
    expect(mapping.aliases.get('boss_c8_hatch_l')).toBe('v8b_c8_lift_d04');
    expect(mapping.dirSets.get('boss_c8_hatch_r')).toEqual({ base: 'v8b_c8_lift', count: 9 });
    const sizes = new Set<string>();
    for (let d = 0; d < 9; d++) {
      const f = byId.get(`v8b_c8_lift_d${String(d).padStart(2, '0')}`)!;
      sizes.add(`${f.w}x${f.h}:${f.anchorX},${f.anchorY}`);
    }
    expect(sizes.size).toBe(1);
    for (let k = 0; k < V8_C8_WASH_FRAMES; k++) expect(byId.has(`v8b_c8_wash_${k}`), `wash ${k}`).toBe(true);
    expect(byId.has(`v8b_c8_wash_${V8_C8_WASH_FRAMES}`)).toBe(false);
    for (let k = 0; k < V8_C8_PIT_FRAMES; k++) expect(byId.has(`v8b_c8_pit_${k}`), `pit ${k}`).toBe(true);
    expect(byId.has(`v8b_c8_pit_${V8_C8_PIT_FRAMES}`)).toBe(false);
  });

  it('dominates the screen: hull >= 160 px wide and >= 300 px long, wake trailing >= 150 px past the stern', () => {
    const hull = inspect(byId.get('v8b_c8_hull')!);
    expect(hull.bbox[0]).toBeGreaterThanOrEqual(160);
    expect(hull.bbox[1]).toBeGreaterThanOrEqual(300);
    const wash = byId.get('v8b_c8_wash_0')!;
    const hullE = byId.get('v8b_c8_hull')!;
    expect(wash.h - wash.anchorY - (hullE.h - hullE.anchorY)).toBeGreaterThanOrEqual(150);
  });

  it('the island stands off-centre to port: the hull silhouette is asymmetric about the keel', () => {
    const e = byId.get('v8b_c8_hull')!;
    let left = 0, right = 0;
    for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) {
      if (!px(e, x, y)[3]) continue;
      if (x < e.anchorX - 66) left++;
      if (x > e.anchorX + 66) right++;
    }
    expect(left).toBeGreaterThan(right * 2);
  });

  it('palette: units.json ramps only, <= 32 colours per boss sprite, parts <= 16, opaque pixels only', () => {
    const machine = new Set<string>();
    for (const e of manifest.sprites) {
      const st = inspect(e);
      if (!['fx', 'hulk'].some((t) => e.tags.includes(t))) for (const c of st.colours) machine.add(c);
      const strays = [...st.colours].filter((c) => !ALLOWED.has(c));
      expect(strays, `${e.id} colours outside units.json`).toEqual([]);
      expect(st.semi, `${e.id} semi-alpha`).toBe(0);
      const big = e.id === 'v8b_c8_hull' || e.id === 'v8b_c8_wreck' || e.tags.includes('scar');
      expect(st.colours.size, `${e.id} colour count`).toBeLessThanOrEqual(big ? 32 : 16);
    }
    expect(machine.size, 'machine colour count (structure + damage)').toBeLessThanOrEqual(32);
  });

  it('value structure: >= 0.45 V between the darkest recess and the brightest lit plate on the hull and turrets', () => {
    for (const id of ['v8b_c8_hull', 'v8b_c8_lift_d04', 'v8b_c8_wreck', 'v8b_c8_pit_3']) {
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
    expect(sha(manifestRaw), 'c8-boss/manifest.json').toBe(PINNED.manifest);
    expect(sha(pngRaw), 'c8-boss/sheet.png').toBe(PINNED.image);
  });
});

describe('boss_c8_carrier v0.8 rig (render-only, behind ?v8art=1)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('flag off: legacy spec data, no overlay, split hulk, shut hatches drawn by the renderer', () => {
    expect(BOSS_C8_VISUAL_SPEC.overlay).toBeUndefined();
    expect(BOSS_C8_VISUAL_SPEC.hulkWhole).toBe(false);
    expect(BOSS_C8_VISUAL_SPEC.overlayDrawsShutteredParts).toBe(false);
    expect(BOSS_C8_VISUAL_SPEC.animatedLayers.map((a) => [a.offsetX, a.offsetY])).toEqual([[-75, 46], [75, 46], [-74, -50], [74, -50]]);
    expect(BOSS_C8_VISUAL_SPEC.scarLayers).toHaveLength(2);
    expect(BOSS_C8_VISUAL_SPEC.shadowParts).toEqual([{ spriteId: 'boss_c8_hull', offsetX: 0, offsetY: 0, alphaScale: 0.86 }]);
    expect(BOSS_C8_VISUAL_SPEC.cores[0]!.coreLightRgb).toEqual([1.0, 0.58, 0.16]);
    expect(BOSS_C8_VISUAL_SPEC.cores[0]!.shutter!.pocketHalfWPx).toBe(13);
    expect(BOSS_C8_VISUAL_SPEC.turretShutterCue).toBeDefined();
  });

  it('flag on: carrier data (wash via overlay, one full-size scar layer, long water shadow, whole hulk, overlay lifts)', () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    expect(BOSS_C8_VISUAL_SPEC.overlay).toBe(v8C8Overlay);
    expect(BOSS_C8_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(BOSS_C8_VISUAL_SPEC.overlayDrawsShutteredParts).toBe(true);
    expect(BOSS_C8_VISUAL_SPEC.animatedLayers).toEqual([]);
    expect(BOSS_C8_VISUAL_SPEC.scarLayers).toEqual([{ tierSprites: ['v8b_c8_dmg_1', 'v8b_c8_dmg_2', 'v8b_c8_dmg_3'], offsetX: 0, offsetY: 0 }]);
    const sh = BOSS_C8_VISUAL_SPEC.shadowParts[0]!;
    expect([sh.shadowDx, sh.shadowDy]).toEqual([...V8_C8_HULL_SHADOW]);
  });

  it('sim sockets are untouched: visual parts, overlay lifts and the generator sockets sit exactly on the sim part offsets', async () => {
    const def = CLASSIC_BOSSES.boss_c8_carrier;
    const unit = def.parts.find((q) => q.id === 'boss_c8_carrier_hatch_fr')!.offsetXFx / 46;
    const sim = (id: string) => { const q = def.parts.find((p) => p.id === id)!; return [q.offsetXFx / unit, q.offsetYFx / unit]; };
    for (const p of BOSS_C8_VISUAL_SPEC.parts) expect([p.offsetX, p.offsetY], p.partId).toEqual(sim(p.partId));
    for (const [id, x, y] of V8_C8_LIFTS) expect([x, y], id).toEqual(sim(id));
    expect([BOSS_C8_VISUAL_SPEC.cores[0]!.offsetX, BOSS_C8_VISUAL_SPEC.cores[0]!.offsetY]).toEqual(sim('boss_c8_carrier_core'));
    const { SOCKETS } = await import('../../tools/spritegen/units/bossC8/hull.ts');
    expect([...SOCKETS.core]).toEqual(sim('boss_c8_carrier_core'));
    expect([...SOCKETS.lifts].map((t) => [...t]).sort()).toEqual(
      ['hatch_fl', 'hatch_fr', 'hatch_rl', 'hatch_rr'].map((k) => sim(`boss_c8_carrier_${k}`)).sort(),
    );
  });

  it('damage spots, wash, shadow and island constants match the generator', async () => {
    const { DAMAGE_SPOTS } = await import('../../tools/spritegen/units/bossC8/damage.ts');
    const { WASH, HULL_SHADOW } = await import('../../tools/spritegen/units/bossC8/fx.ts');
    const { PIT_DEPTHS } = await import('../../tools/spritegen/units/bossC8/parts.ts');
    expect(V8_C8_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
    expect(V8_C8_WASH_FRAMES).toBe(WASH.frames);
    expect([...V8_C8_HULL_SHADOW]).toEqual([...HULL_SHADOW]);
    expect(V8_C8_PIT_FRAMES).toBe(PIT_DEPTHS.length);
    expect(V8_C8_RADAR[0]).toBeLessThan(-66);
    expect(V8_C8_FUNNEL[0]).toBeLessThan(-66);
  });

  it('a shut elevator sinks frame by frame into the hangar and rises again before the sim reopens it', () => {
    const id = 'test_lift_probe';
    const period = CLASSIC_BOSSES.boss_c8_carrier.phases[0]!.partShutterCycle!.periodTicks;
    expect(v8C8LiftDepth(id, true, 1000, 0)).toBe(-1);
    const seq: number[] = [];
    for (let t = 1001; t < 1001 + period; t += 1) seq.push(v8C8LiftDepth(id, false, t, 0));
    expect(seq[0]).toBe(0);
    expect(Math.max(...seq)).toBe(V8_C8_PIT_FRAMES - 1);
    expect(seq[seq.length - 1]).toBe(0);
    for (let i = 1; i < seq.length / 2; i++) expect(seq[i]!).toBeGreaterThanOrEqual(seq[i - 1]!);
    expect(v8C8LiftDepth(id, true, 1001 + period, 0)).toBe(-1);
  });

  it('flag on: every overlay sprite exists in the pack, across entry, shutters, damage tiers and the defeat sequence', () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    const known = new Set([...byId.keys()]);
    const lifts = V8_C8_LIFTS.map(([id]) => id);
    const seen = new Set<string>();
    for (const [phase, tier, entry, wreck, alive] of [
      [0, 0, 100, -1, lifts], [0, 0, 0, -1, lifts], [0, 1, 0, -1, lifts.slice(1)], [1, 2, 0, -1, lifts.slice(2)],
      [1, 3, 0, -1, []], [0, 3, 0, 10, []], [0, 3, 0, 60, []], [0, 3, 0, 100, []], [0, 3, 0, 150, []],
    ] as const) {
      for (let t = 0; t < 480; t += 3) {
        const out: BossOverlaySprite[] = [];
        const st: BossOverlayState = {
          time: t + 0.5, tick: t, phaseIndex: phase, scarTier: tier, entryTicksLeft: entry, wreckAge: wreck, x: 135,
          partAlive: (id) => (alive as readonly string[]).includes(id),
          partShutterOpen: (id) => (alive as readonly string[]).includes(id) && (lifts.indexOf(id) % 3 === 0) === (Math.floor(t / 150) % 2 === 0),
        };
        v8C8Overlay(st, out);
        for (const o of out) {
          expect(known.has(o.id), o.id).toBe(true);
          expect(Number.isFinite(o.x) && Number.isFinite(o.y) && o.alpha >= 0 && o.alpha <= 1, o.id).toBe(true);
          seen.add(o.id.replace(/_(d0)?\d+$/, ''));
        }
      }
    }
    for (const fam of ['v8b_c8_wash', 'v8b_c8_radar', 'v8b_c8_pit', 'v8b_c8_bigsmoke', 'v8b_c8_bigsoot', 'v8b_c8_fire', 'v8b_c8_bigfire', 'v8b_c8_oil', 'v8b_c8_debris', 'v8b_c8_splash', 'v8b_c8_lamp_red_on', 'v8b_c8_lamp_amber_on', 'v8b_c8_glow_core']) {
      expect(seen.has(fam), fam).toBe(true);
    }
    const replaced = new Set(manifest.sprites.map((e) => e.replaces).filter(Boolean));
    for (const s of BOSS_C8_VISUAL_SPEC.scarLayers) for (const f of s.tierSprites) expect(byId.has(f), f).toBe(true);
    for (const s of BOSS_C8_VISUAL_SPEC.shadowParts) expect(byId.has(s.spriteId) || replaced.has(s.spriteId), s.spriteId).toBe(true);
  });
});
