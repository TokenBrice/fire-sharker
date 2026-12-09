// v0.8 art-bible + asset-hash QA gate for the Core Sector 2 boss pack (`assets/sprites/core-s2-boss/`, task k2): the
// sea fortress `boss_s2_dreadnought`. Never runs a generator; reads the committed PNG, manifest and ramps, and checks
// the render-only rig in src/render/bossVisualsCore/coreS2Fortress.ts against them and against the sim definition.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BOSSES } from '@content/bosses';
import { BOSS_S2_VISUAL_SPEC, getBossVisualSpec, type BossOverlaySprite, type BossOverlayState } from '@render/bossVisuals';
import {
  V8_CS2_BATTERIES,
  V8_CS2_DAMAGE_SPOTS,
  V8_CS2_HULL_SHADOW,
  V8_CS2_RADAR,
  V8_CS2_SECONDARIES,
  V8_CS2_STACKS,
  V8_CS2_WASH_FRAMES,
  v8CoreS2Overlay,
  v8Cs2DoorState,
} from '@render/bossVisualsCore/coreS2Fortress';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  RENDER_LAYERS,
  applyColorMatrix,
  isInForbiddenBulletBand,
  type ColorMatrix,
} from '@render/palette';
import { bakeBossS2Sprites2x } from '@render/sprites/bakery/bossS2';
import { resolveV8Mapping } from '@render/sprites/v8Packs';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const PACK_DIR = resolve(ROOT, 'assets/sprites/core-s2-boss');
const P = 'v8b_cs2_';

/** Pinned SHA-256 hashes of the committed core-s2-boss pack (update deliberately when the art changes). */
const PINNED = {
  manifest: 'a59b8360b213d2d8adfd4e3c0ad7833e224f2e3fc7ab9051856b1435817c6ffa',
  image: 'c2d0d632c31caae36df4aa3b66fd7c501bb33c57fbcc4865256c896dd8fc16f3',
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
const luma = (r: number, g: number, b: number) => (0.299 * r + 0.587 * g + 0.114 * b) / 255;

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
  let semi = 0, orphans = 0, edge = 0, darkEdge = 0, litN = 0, litV = 0, shN = 0, shV = 0, vMin = 1, vMax = 0, lumaSum = 0, n = 0;
  let x0 = e.w, y0 = e.h, x1 = -1, y1 = -1;
  for (let y = 0; y < e.h; y++) {
    for (let x = 0; x < e.w; x++) {
      const [r, g, b, a] = px(e, x, y);
      if (!a) continue;
      if (a !== 255) semi++;
      n++;
      lumaSum += luma(r, g, b);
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
    meanLuma: n ? lumaSum / n : 0,
    darkEdgeFrac: edge ? darkEdge / edge : 0,
    litDelta: (litN ? litV / litN : 0) - (shN ? shV / shN : 0),
    bbox: [x1 - x0 + 1, y1 - y0 + 1] as const,
  };
}

/** Track L machine sprites (the boss structure itself), as opposed to damage overlays and code-painted FX. */
/** Core states sit sunk inside the citadel's well (their rim is the hull's), so they are left out of the edge checks. */
const STRUCTURE = manifest.sprites.filter((e) => !['fx', 'scar', 'core', 'secondary', 'radar', 'doors', 'shutter'].some((t) => e.tags.includes(t)));
const LEGACY_IDS = [...bakeBossS2Sprites2x().keys()];

describe('v0.8 art bible: Core Sector 2 boss pack (assets/sprites/core-s2-boss)', () => {
  it('manifest schema v1, pixelScale 1, v8b_cs2_ prefix, valid layers, anchors & bounds, no wreckOf aliasing', () => {
    expect(manifest.version).toBe(1);
    const ids = new Set<string>();
    for (const e of manifest.sprites) {
      expect(e.id.startsWith(P), e.id).toBe(true);
      expect(ids.has(e.id), `duplicate ${e.id}`).toBe(false);
      ids.add(e.id);
      expect(e.pixelScale).toBe(1);
      expect(RENDER_LAYERS as readonly string[]).toContain(e.layer);
      expect(Number.isInteger(e.anchorX) && Number.isInteger(e.anchorY), e.id).toBe(true);
      expect(e.x >= 0 && e.y >= 0 && e.x + e.w <= sheet.width && e.y + e.h <= sheet.height, e.id).toBe(true);
      expect(e.wreckOf, e.id).toBeUndefined();
    }
  });

  it('replaces every legacy Core S2 boss sprite; the four twin turrets resolve through one 9-direction set', () => {
    expect(LEGACY_IDS.length).toBe(22);
    const replaced = new Set([...manifest.sprites.map((e) => e.replaces), ...manifest.dirSets.map((d) => d.replaces)].filter(Boolean));
    for (const legacy of LEGACY_IDS) expect(replaced.has(legacy), `replaces ${legacy}`).toBe(true);
    expect(manifest.dirSets).toEqual(['fl', 'fr', 'rl', 'rr'].map((s) => ({ base: `${P}turret`, count: 9, replaces: `boss_s2_turret_${s}` })));
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_s2_hull')).toBe(`${P}hull`);
    expect(mapping.aliases.get('boss_s2_hulk_split')).toBe(`${P}wreck`);
    expect(mapping.aliases.get('boss_s2_turret_fl')).toBe(`${P}turret_d04`);
    expect(mapping.aliases.get('boss_s2_aa_l')).toBe(`${P}battery_l`);
    expect(mapping.dirSets.get('boss_s2_turret_rr')).toEqual({ base: `${P}turret`, count: 9 });
    expect(mapping.dirSets.has('boss_s2_aa_r')).toBe(false); // fixed launchers: no runtime rotation
    for (const fam of [`${P}turret`, `${P}sec`]) {
      const sizes = new Set<string>();
      for (let d = 0; d < 9; d++) {
        const f = byId.get(`${fam}_d${String(d).padStart(2, '0')}`)!;
        sizes.add(`${f.w}x${f.h}:${f.anchorX},${f.anchorY}`);
      }
      expect(sizes.size, fam).toBe(1);
    }
    for (let k = 0; k < V8_CS2_WASH_FRAMES; k++) expect(byId.has(`${P}wash_${k}`), `wash ${k}`).toBe(true);
    expect(byId.has(`${P}wash_${V8_CS2_WASH_FRAMES}`)).toBe(false);
  });

  it('Core boss scale: pointed-bow sea fortress (165..250 px wide, wider than long, no Phase 1 sway clipping), wake trailing >= 150 px past the stern', () => {
    const hull = inspect(byId.get(`${P}hull`)!);
    expect(hull.bbox[0]).toBeGreaterThanOrEqual(165);
    expect(hull.bbox[0]).toBeLessThanOrEqual(250);
    expect(hull.bbox[0]).toBeGreaterThan(hull.bbox[1] * 1.25);
    const wash = byId.get(`${P}wash_0`)!;
    const hullE = byId.get(`${P}hull`)!;
    expect(wash.h - wash.anchorY - (hullE.h - hullE.anchorY)).toBeGreaterThanOrEqual(150);
  });

  it('palette: units.json ramps only, <= 32 colours per boss sprite and for the whole machine, parts <= 16, opaque only', () => {
    const machine = new Set<string>();
    for (const e of manifest.sprites) {
      const st = inspect(e);
      if (!['fx', 'hulk'].some((t) => e.tags.includes(t))) for (const c of st.colours) machine.add(c);
      const strays = [...st.colours].filter((c) => !ALLOWED.has(c));
      expect(strays, `${e.id} colours outside units.json`).toEqual([]);
      expect(st.semi, `${e.id} semi-alpha`).toBe(0);
      const big = e.id === `${P}hull` || e.id === `${P}wreck` || e.tags.includes('scar');
      expect(st.colours.size, `${e.id} colour count`).toBeLessThanOrEqual(big ? 32 : 16);
    }
    expect(machine.size, 'machine colour count (structure + damage)').toBeLessThanOrEqual(32);
  });

  it('value structure: >= 0.45 V from darkest recess to brightest lit plate; the hull reads light on the dark woven sea', () => {
    for (const id of [`${P}hull`, `${P}turret_d04`, `${P}wreck`]) {
      const st = inspect(byId.get(id)!);
      expect(st.vMax - st.vMin, id).toBeGreaterThanOrEqual(0.45);
    }
    // the new woven sea runs #0f2e4e .. #1a4a6a (luma <= 0.26): the hull's mean luma stays well above it
    expect(inspect(byId.get(`${P}hull`)!).meanLuma).toBeGreaterThan(0.4);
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
    expect(sha(manifestRaw), 'core-s2-boss/manifest.json').toBe(PINNED.manifest);
    expect(sha(pngRaw), 'core-s2-boss/sheet.png').toBe(PINNED.image);
  });
});

describe('boss_s2_dreadnought v0.8 rig (render-only, behind ?v8art=1)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('flag off: the registered spec is the legacy data, unchanged (no overlay, split hulk, aiming batteries)', () => {
    expect(getBossVisualSpec('boss_s2_dreadnought')).toBe(BOSS_S2_VISUAL_SPEC);
    expect(BOSS_S2_VISUAL_SPEC.overlay).toBeUndefined();
    expect(BOSS_S2_VISUAL_SPEC.hulkWhole).toBeUndefined();
    expect(BOSS_S2_VISUAL_SPEC.animatedLayers.map((a) => [a.offsetX, a.offsetY, a.frames[0]])).toEqual([[-54, 4, 'boss_s2_wake_0'], [54, 4, 'boss_s2_wake_0']]);
    expect(BOSS_S2_VISUAL_SPEC.scarLayers.map((s) => s.offsetX)).toEqual([-22, 22]);
    expect(BOSS_S2_VISUAL_SPEC.shadowParts).toEqual([{ spriteId: 'boss_s2_hull', offsetX: 0, offsetY: 0, alphaScale: 0.85 }]);
    expect(BOSS_S2_VISUAL_SPEC.cores[0]!.coreLightRgb).toEqual([0.35, 0.88, 1.0]);
    expect(BOSS_S2_VISUAL_SPEC.cores[0]!.shutter!.retractFactor).toBe(0.78);
    expect(BOSS_S2_VISUAL_SPEC.parts.every((p) => p.aimsAtPlayer === true)).toBe(true);
    expect(BOSS_S2_VISUAL_SPEC.parts.find((p) => p.partId === 'boss_s2_dreadnought_aa_l')!.wreckedSpriteId).toBe('boss_s2_turret_wreck');
    expect(BOSS_S2_VISUAL_SPEC.chainBlastPoints[0]).toEqual([-48, -10]);
  });

  it('flag on: sea-fortress data (wash via overlay, one full-size scar layer, long water shadow, whole hulk)', () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    expect(BOSS_S2_VISUAL_SPEC.overlay).toBe(v8CoreS2Overlay);
    expect(BOSS_S2_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(BOSS_S2_VISUAL_SPEC.animatedLayers).toEqual([]);
    expect(BOSS_S2_VISUAL_SPEC.scarLayers).toEqual([{ tierSprites: [`${P}dmg_1`, `${P}dmg_2`, `${P}dmg_3`], offsetX: 0, offsetY: 0 }]);
    const sh = BOSS_S2_VISUAL_SPEC.shadowParts[0]!;
    expect([sh.shadowDx, sh.shadowDy]).toEqual([...V8_CS2_HULL_SHADOW]);
    const batteries = BOSS_S2_VISUAL_SPEC.parts.filter((p) => p.partId.includes('_aa_'));
    expect(batteries.map((p) => [p.aimsAtPlayer, p.wreckedSpriteId])).toEqual([[false, `${P}battery_wreck`], [false, `${P}battery_wreck`]]);
    expect(BOSS_S2_VISUAL_SPEC.parts.filter((p) => p.partId.includes('_turret_')).every((p) => p.aimsAtPlayer)).toBe(true);
    expect(BOSS_S2_VISUAL_SPEC.cores[0]!.coreLightRgb).toEqual([1.0, 0.56, 0.2]);
  });

  it('sim sockets are untouched: visual parts and the generator sockets sit exactly on the sim part offsets', async () => {
    const def = BOSSES.boss_s2_dreadnought;
    const unit = 256;
    for (const flag of ['', '?v8art=1']) {
      vi.stubGlobal('location', { search: flag });
      for (const p of BOSS_S2_VISUAL_SPEC.parts) {
        const simPart = def.parts.find((q) => q.id === p.partId)!;
        expect([p.offsetX * unit, p.offsetY * unit], p.partId).toEqual([simPart.offsetXFx, simPart.offsetYFx]);
      }
      const core = BOSS_S2_VISUAL_SPEC.cores[0]!;
      const simCore = def.parts.find((q) => q.id === core.corePartId)!;
      expect([core.offsetX * unit, core.offsetY * unit]).toEqual([simCore.offsetXFx, simCore.offsetYFx]);
    }
    const { SOCKETS, RADAR, STACKS, SECONDARIES } = await import('../../tools/spritegen/units/bossS2/hull.ts');
    const sim = (id: string) => { const q = def.parts.find((p) => p.id === `boss_s2_dreadnought_${id}`)!; return [q.offsetXFx / unit, q.offsetYFx / unit]; };
    expect([...SOCKETS.core]).toEqual(sim('core'));
    expect([...SOCKETS.turrets].map((t) => [...t]).sort()).toEqual(['turret_fl', 'turret_fr', 'turret_rl', 'turret_rr'].map(sim).sort());
    expect([...SOCKETS.batteries].map((t) => [...t])).toEqual(['aa_l', 'aa_r'].map(sim));
    expect(V8_CS2_BATTERIES.map(([id, x, y]) => [id, x, y])).toEqual(['aa_l', 'aa_r'].map((s) => [`boss_s2_dreadnought_${s}`, ...sim(s)]));
    expect([...V8_CS2_RADAR]).toEqual([...RADAR]);
    expect(V8_CS2_STACKS.map((s) => [...s])).toEqual(STACKS.map((s) => [...s]));
    expect(V8_CS2_SECONDARIES.map((s) => [...s])).toEqual(SECONDARIES.map((s) => [...s]));
  });

  it('damage spots and wash constants match the generator', async () => {
    const { DAMAGE_SPOTS } = await import('../../tools/spritegen/units/bossS2/damage.ts');
    const { WASH, HULL_SHADOW } = await import('../../tools/spritegen/units/bossS2/fx.ts');
    expect(V8_CS2_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
    expect(V8_CS2_WASH_FRAMES).toBe(WASH.frames);
    expect([...V8_CS2_HULL_SHADOW]).toEqual([...HULL_SHADOW]);
  });

  it('missile hatch doors cycle shut -> cracked -> open -> cracked, the two batteries out of step', () => {
    const states = new Set<string>();
    for (let t = 0; t < 480; t++) states.add(`${v8Cs2DoorState(t, 0)}${v8Cs2DoorState(t, 1)}`);
    expect(states.has('00') || states.has('01') || states.has('10')).toBe(true);
    expect(states.has('22')).toBe(false);
    expect([...new Set([...Array(480).keys()].map((t) => v8Cs2DoorState(t, 0)))].sort()).toEqual([0, 1, 2]);
  });

  it('flag on: every overlay sprite exists in the pack, across entry, damage tiers and the defeat sequence', () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    const known = new Set([...byId.keys()]);
    const parts = ['turret_fl', 'turret_fr', 'turret_rl', 'turret_rr', 'aa_l', 'aa_r'].map((s) => `boss_s2_dreadnought_${s}`);
    const seen = new Set<string>();
    for (const [phase, tier, entry, wreck, alive] of [
      [0, 0, 100, -1, parts], [0, 0, 0, -1, parts], [0, 1, 0, -1, parts.slice(1)], [1, 2, 0, -1, parts.slice(3)],
      [2, 3, 0, -1, []], [0, 3, 0, 10, []], [0, 3, 0, 60, []], [0, 3, 0, 100, []], [0, 3, 0, 150, []],
    ] as const) {
      for (let t = 0; t < 480; t += 7) {
        const out: BossOverlaySprite[] = [];
        const st: BossOverlayState = {
          time: t + 0.5, tick: t, phaseIndex: phase, scarTier: tier, entryTicksLeft: entry, wreckAge: wreck, x: 135,
          partAlive: (id) => (alive as readonly string[]).includes(id),
        };
        v8CoreS2Overlay(st, out);
        for (const o of out) {
          expect(known.has(o.id), o.id).toBe(true);
          expect(Number.isFinite(o.x) && Number.isFinite(o.y) && o.alpha >= 0 && o.alpha <= 1, o.id).toBe(true);
          seen.add(o.id.replace(/_(d0)?\d+$/, ''));
        }
      }
    }
    for (const fam of ['wash', 'radar', 'sec', 'smoke', 'bigsoot', 'fire', 'bigfire', 'oil', 'debris', 'splash', 'doors', 'lamp_red_on', 'lamp_green_on', 'glow_core']) {
      expect(seen.has(P + fam), fam).toBe(true);
    }
    const replaced = new Set(manifest.sprites.map((e) => e.replaces).filter(Boolean));
    for (const s of BOSS_S2_VISUAL_SPEC.scarLayers) for (const f of s.tierSprites) expect(byId.has(f), f).toBe(true);
    for (const s of BOSS_S2_VISUAL_SPEC.shadowParts) expect(byId.has(s.spriteId) || replaced.has(s.spriteId), s.spriteId).toBe(true);
    for (const p of BOSS_S2_VISUAL_SPEC.parts) expect(byId.has(p.wreckedSpriteId) || replaced.has(p.wreckedSpriteId), p.wreckedSpriteId).toBe(true);
  });
});
