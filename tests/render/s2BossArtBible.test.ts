// v0.8 art-bible + asset-hash QA gate for the Classic Stage 2 boss pack (`assets/sprites/s2-boss/`, task r1b):
// the harbour crane-fortress `boss_c2_gantry`. Never runs a generator; reads the committed PNG, manifest and ramps,
// and checks the render-only rig in src/render/bossVisualsClassic/c2Gantry.ts against them.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLASSIC_BOSSES } from '@content/classic/classicBosses';
import type { BossOverlaySprite, BossOverlayState } from '@render/bossVisuals';
import {
  BOSS_C2_VISUAL_SPEC,
  V8_C2_DAMAGE_SPOTS,
  v8C2Overlay,
} from '@render/bossVisualsClassic/c2Gantry';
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
const PACK_DIR = resolve(ROOT, 'assets/sprites/s2-boss');

/** Pinned SHA-256 hashes of the committed s2-boss pack (update deliberately when the art changes). */
const PINNED = {
  manifest: 'f5d92ef211ea3c2bd5ee3cc5bbca1c543696d8e75434a3abd6fe349dc24e35b3',
  image: '50ba36639e7b1a825fdd65e1d8d6a55eea4d3a8a88a343b07a526b8ca7ad42ab',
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
  let semi = 0, orphans = 0, edge = 0, darkEdge = 0, litN = 0, litV = 0, shN = 0, shV = 0;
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
      if (lit || sh) { edge++; if (v < 0.3) darkEdge++; }
      if (lit && !sh) { litN++; litV += v; }
      if (sh && !lit) { shN++; shV += v; }
    }
  }
  return {
    colours, semi, orphans,
    darkEdgeFrac: edge ? darkEdge / edge : 0,
    litDelta: (litN ? litV / litN : 0) - (shN ? shV / shN : 0),
    bbox: [x1 - x0 + 1, y1 - y0 + 1] as const,
  };
}

/** Track L machine sprites (the boss structure itself), as opposed to damage overlays and code-painted FX. */
/** Core states sit sunk inside the hull's iris collar (their rim is the hull's), so they are left out of the edge checks. */
const STRUCTURE = manifest.sprites.filter((e) => !['fx', 'scar', 'core'].some((t) => e.tags.includes(t)));

describe('v0.8 art bible: Stage 2 boss pack (assets/sprites/s2-boss)', () => {
  it('manifest schema v1, pixelScale 1, v8b_ prefix, valid layers, anchors & bounds, no wreckOf aliasing', () => {
    expect(manifest.version).toBe(1);
    const ids = new Set<string>();
    for (const e of manifest.sprites) {
      expect(e.id.startsWith('v8b_c2_'), e.id).toBe(true);
      expect(ids.has(e.id), `duplicate ${e.id}`).toBe(false);
      ids.add(e.id);
      expect(e.pixelScale).toBe(1);
      expect(RENDER_LAYERS as readonly string[]).toContain(e.layer);
      // anchors are integer px; the boom and wreck anchor on the boss origin, which can lie outside their own frame
      expect(Number.isInteger(e.anchorX) && Number.isInteger(e.anchorY), e.id).toBe(true);
      expect(e.x >= 0 && e.y >= 0 && e.x + e.w <= sheet.width && e.y + e.h <= sheet.height, e.id).toBe(true);
      // `wreckOf` on a non-enemy id re-points that legacy id (it once turned the live hull into the hulk): never here.
      expect(e.wreckOf, e.id).toBeUndefined();
    }
  });

  it('replaces all 19 legacy Stage 2 boss sprites, and the turrets resolve through one 9-direction set', () => {
    const replaced = new Set([...manifest.sprites.map((e) => e.replaces), ...manifest.dirSets.map((d) => d.replaces)].filter(Boolean));
    expect([...replaced].sort()).toEqual([
      'boss_c2_core_bay', 'boss_c2_core_exposed', 'boss_c2_core_locked', 'boss_c2_crawler',
      'boss_c2_hulk_split', 'boss_c2_hull', 'boss_c2_hull_scar_1', 'boss_c2_hull_scar_2',
      'boss_c2_hull_scar_3', 'boss_c2_shutter_left', 'boss_c2_shutter_right', 'boss_c2_tread_armor_l',
      'boss_c2_tread_armor_r', 'boss_c2_treads_0', 'boss_c2_treads_1', 'boss_c2_turret_l',
      'boss_c2_turret_r', 'boss_c2_turret_wreck', 'boss_c2_turret_wreck_1',
    ]);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_c2_turret', count: 9, replaces: 'boss_c2_turret_l' },
      { base: 'v8b_c2_turret', count: 9, replaces: 'boss_c2_turret_r' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_c2_hull')).toBe('v8b_c2_hull');
    expect(mapping.aliases.get('boss_c2_hulk_split')).toBe('v8b_c2_wreck');
    expect(mapping.aliases.get('boss_c2_turret_l')).toBe('v8b_c2_turret_d04');
    expect(mapping.dirSets.get('boss_c2_turret_r')).toEqual({ base: 'v8b_c2_turret', count: 9 });
    const sizes = new Set<string>();
    for (let d = 0; d < 9; d++) {
      const f = byId.get(`v8b_c2_turret_d${String(d).padStart(2, '0')}`)!;
      sizes.add(`${f.w}x${f.h}:${f.anchorX},${f.anchorY}`);
    }
    expect(sizes.size).toBe(1);
  });

  it('is colossal: hull 200-230 px wide, boom reaching far past the deck', () => {
    const hull = inspect(byId.get('v8b_c2_hull')!);
    expect(hull.bbox[0]).toBeGreaterThanOrEqual(200);
    expect(hull.bbox[0]).toBeLessThanOrEqual(230);
    expect(hull.bbox[1]).toBeGreaterThanOrEqual(140);
    const boom = byId.get('v8b_c2_boom_intact')!;
    expect(boom.h - boom.anchorY).toBeGreaterThanOrEqual(120); // boom tip >= 120 px in front of the boss origin
  });

  it('palette: units.json ramps only, <= 32 colours across the machine, hull <= 24, parts <= 16, opaque pixels only', () => {
    const all = new Set<string>();
    for (const e of manifest.sprites) {
      const st = inspect(e);
      if (!e.tags.includes('fx')) for (const c of st.colours) all.add(c);
      const strays = [...st.colours].filter((c) => !ALLOWED.has(c));
      expect(strays, `${e.id} colours outside units.json`).toEqual([]);
      expect(st.semi, `${e.id} semi-alpha`).toBe(0);
      const cap = e.id === 'v8b_c2_hull' || e.id === 'v8b_c2_wreck' || e.tags.includes('scar') ? 24 : 16;
      expect(st.colours.size, `${e.id} colour count`).toBeLessThanOrEqual(cap);
    }
    expect(all.size, 'machine colour count (structure + damage)').toBeLessThanOrEqual(32);
  });

  it('structure sprites: no orphans, selective outline and top-left light', () => {
    for (const e of STRUCTURE) {
      const st = inspect(e);
      expect(st.orphans, `${e.id} orphans`).toBe(0);
      expect(st.darkEdgeFrac, `${e.id} dark-edge frac`).toBeGreaterThanOrEqual(0.3);
      // the wreck is scorched black on purpose: only the live machine must keep lit, non-outline edges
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
    expect(sha(manifestRaw), 's2-boss/manifest.json').toBe(PINNED.manifest);
    expect(sha(pngRaw), 's2-boss/sheet.png').toBe(PINNED.image);
  });
});

describe('boss_c2_gantry v0.8 rig (render-only, behind ?v8art=1)', () => {
  afterEach(() => vi.unstubAllGlobals());


  it('sim sockets are untouched: visual parts sit exactly on the sim part offsets', () => {
    const def = CLASSIC_BOSSES.boss_c2_gantry;
    const unit = def.parts.find((q) => q.id === 'boss_c2_gantry_turret_r')!.offsetXFx / 52;
    for (const p of BOSS_C2_VISUAL_SPEC.parts) {
      const simPart = def.parts.find((q) => q.id === p.partId)!;
      expect([p.offsetX * unit, p.offsetY * unit], p.partId).toEqual([simPart.offsetXFx, simPart.offsetYFx]);
    }
  });

  it('damage spots match the generator table', async () => {
    const { DAMAGE_SPOTS } = await import('../../tools/spritegen/units/bossC2CraneFx.ts');
    expect(V8_C2_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
  });

  it('flag on: every overlay sprite exists in the pack, across entry, damage tiers and the defeat sequence', () => {
    expect(BOSS_C2_VISUAL_SPEC.overlay).toBe(v8C2Overlay);
    expect(BOSS_C2_VISUAL_SPEC.hulkWhole).toBe(true);
    const known = new Set([...byId.keys(), 'boss_c2_hull']);
    const parts = ['boss_c2_gantry_turret_l', 'boss_c2_gantry_turret_r', 'boss_c2_gantry_tread_l', 'boss_c2_gantry_tread_r', 'boss_c2_gantry_crawler'];
    const seen = new Set<string>();
    for (const [phase, tier, entry, wreck, alive] of [
      [0, 0, 100, -1, parts], [0, 0, 0, -1, parts], [0, 1, 0, -1, parts.slice(1)], [1, 2, 0, -1, parts.slice(3)],
      [1, 3, 0, -1, []], [0, 3, 0, 10, []], [0, 3, 0, 60, []], [0, 3, 0, 100, []], [0, 3, 0, 140, []], [0, 3, 0, 155, []],
    ] as const) {
      for (let t = 0; t < 480; t += 7) {
        const out: BossOverlaySprite[] = [];
        const st: BossOverlayState = {
          time: t + 0.5, tick: t, phaseIndex: phase, scarTier: tier, entryTicksLeft: entry, wreckAge: wreck, x: 135,
          partAlive: (id) => (alive as readonly string[]).includes(id),
        };
        v8C2Overlay(st, out);
        for (const o of out) {
          expect(known.has(o.id), o.id).toBe(true);
          expect(Number.isFinite(o.x) && Number.isFinite(o.y), o.id).toBe(true);
          seen.add(o.id.replace(/_\d+$/, ''));
        }
      }
    }
    // Whole-hulk wreck fires and soot fade with computeSplitHulkAlpha(age): 1 at 120, 0.5 at 140, 0 at 155
    for (const [age, expected] of [[120, 1], [140, 0.5], [155, 0]] as const) {
      const out: BossOverlaySprite[] = [];
      v8C2Overlay({
        time: 500.5 + age, tick: 500 + age, phaseIndex: 0, scarTier: 3, entryTicksLeft: 0, wreckAge: age, x: 135,
        partAlive: () => false,
      }, out);
      const fires = out.filter((o) => o.id.startsWith('v8b_c2_fire_') && o.alpha > 0);
      if (expected === 0) expect(fires).toHaveLength(0);
      else {
        expect(fires.length).toBeGreaterThan(0);
        expect(fires.every((o) => o.alpha === expected)).toBe(true);
      }
    }
    for (const fam of ['v8b_c2_boom_intact', 'v8b_c2_boom_buckled', 'v8b_c2_trolley', 'v8b_c2_hook', 'v8b_c2_radar', 'v8b_c2_smoke', 'v8b_c2_fire', 'v8b_c2_dust', 'v8b_c2_spark', 'boss_c2_hull']) {
      expect(seen.has(fam), fam).toBe(true);
    }
    // the v8 spec references only pack sprites (or legacy ids the pack replaces)
    const replaced = new Set(manifest.sprites.map((e) => e.replaces).filter(Boolean));
    for (const a of BOSS_C2_VISUAL_SPEC.animatedLayers) for (const f of a.frames) expect(byId.has(f), f).toBe(true);
    for (const s of BOSS_C2_VISUAL_SPEC.scarLayers) for (const f of s.tierSprites) expect(byId.has(f), f).toBe(true);
    for (const s of BOSS_C2_VISUAL_SPEC.shadowParts) expect(byId.has(s.spriteId) || replaced.has(s.spriteId), s.spriteId).toBe(true);
  });
});
