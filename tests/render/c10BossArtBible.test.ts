// v0.8 art-bible + asset-hash QA gate for the Classic Stage 10 final boss pack (`assets/sprites/c10-boss/`, task b10):
// the citadel `boss_c10_mega_fortress`. Never runs a generator; reads the committed PNG, manifest and ramps, and checks
// the render-only rig in src/render/bossVisualsClassic/c10MegaFortress.ts against them and against the sim definition.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLASSIC_BOSSES } from '@content/classic/classicBosses';
import type { BossOverlaySprite, BossOverlayState } from '@render/bossVisuals';
import {
  BOSS_C10_VISUAL_SPEC,
  V8_C10_ALARMS,
  V8_C10_BATTERY,
  V8_C10_BEAM,
  V8_C10_BREACHES,
  V8_C10_DAMAGE_SPOTS,
  V8_C10_FISSURE,
  V8_C10_GALLERIES,
  V8_C10_GRATES,
  V8_C10_HULL_SHADOW,
  V8_C10_LAMPS,
  V8_C10_STACKS,
  V8_C10_TALL_SHADOW,
  v8C10Overlay,
} from '@render/bossVisualsClassic/c10MegaFortress';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  RENDER_LAYERS,
  applyColorMatrix,
  isInForbiddenBulletBand,
  type ColorMatrix,
} from '@render/palette';
import { turretBarrelRotation } from '@render/renderer';
import { resolveV8Mapping, v8DirIndex } from '@render/sprites/v8Packs';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const PACK_DIR = resolve(ROOT, 'assets/sprites/c10-boss');

/** Pinned SHA-256 hashes of the committed c10-boss pack (update deliberately when the art changes). */
const PINNED = {
  manifest: 'c6800c8419af9ef0b405f408449108e2a580fc5290a54d76c8beadab64ffb78e',
  image: '1690dc070139b20a133aea32b2ef280e2e9fefcc019b14f701b13015190830ee',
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

/**
 * Track L machine sprites (the boss structure itself), as opposed to damage overlays, code-painted FX and the
 * shadow-only caster. Core states sit sunk inside the hull's collar, so they are left out of the edge checks.
 */
const STRUCTURE = manifest.sprites.filter((e) => !['fx', 'scar', 'core', 'shadow'].some((t) => e.tags.includes(t)));
const FAMILIES = ['v8b_c10_gun', 'v8b_c10_main'] as const;

describe('v0.8 art bible: Stage 10 boss pack (assets/sprites/c10-boss)', () => {
  it('manifest schema v1, pixelScale 1, v8b_c10_ prefix, valid layers, anchors & bounds, no wreckOf aliasing', () => {
    expect(manifest.version).toBe(1);
    const ids = new Set<string>();
    for (const e of manifest.sprites) {
      expect(e.id.startsWith('v8b_c10_'), e.id).toBe(true);
      expect(ids.has(e.id), `duplicate ${e.id}`).toBe(false);
      ids.add(e.id);
      expect(e.pixelScale).toBe(1);
      expect(RENDER_LAYERS as readonly string[]).toContain(e.layer);
      expect(Number.isInteger(e.anchorX) && Number.isInteger(e.anchorY), e.id).toBe(true);
      expect(e.x >= 0 && e.y >= 0 && e.x + e.w <= sheet.width && e.y + e.h <= sheet.height, e.id).toBe(true);
      expect(e.wreckOf, e.id).toBeUndefined();
    }
  });

  it('replaces all 17 legacy Stage 10 boss sprites; bastion guns and the main gun resolve through 16-direction sets', () => {
    const replaced = new Set([...manifest.sprites.map((e) => e.replaces), ...manifest.dirSets.map((d) => d.replaces)].filter(Boolean));
    expect([...replaced].sort()).toEqual([
      'boss_c10_bastion_f', 'boss_c10_bastion_r', 'boss_c10_core_bay', 'boss_c10_core_exposed',
      'boss_c10_core_locked', 'boss_c10_hulk_split', 'boss_c10_hull', 'boss_c10_hull_scar_1',
      'boss_c10_hull_scar_2', 'boss_c10_hull_scar_3', 'boss_c10_quad', 'boss_c10_shutter_left',
      'boss_c10_shutter_right', 'boss_c10_thruster_0', 'boss_c10_thruster_1', 'boss_c10_turret_wreck',
      'boss_c10_turret_wreck_1',
    ]);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_c10_gun', count: 16, replaces: 'boss_c10_bastion_f' },
      { base: 'v8b_c10_gun', count: 16, replaces: 'boss_c10_bastion_r' },
      { base: 'v8b_c10_main', count: 16, replaces: 'boss_c10_quad' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_c10_hull')).toBe('v8b_c10_hull');
    expect(mapping.aliases.get('boss_c10_hulk_split')).toBe('v8b_c10_wreck');
    expect(mapping.aliases.get('boss_c10_hull_scar_3')).toBe('v8b_c10_dmg_3');
    expect(mapping.aliases.get('boss_c10_quad')).toBe('v8b_c10_main_d08');
    expect(mapping.aliases.get('boss_c10_bastion_r')).toBe('v8b_c10_gun_d08');
    expect(mapping.dirSets.get('boss_c10_bastion_f')).toEqual({ base: 'v8b_c10_gun', count: 16 });
    expect(mapping.dirSets.get('boss_c10_quad')).toEqual({ base: 'v8b_c10_main', count: 16 });
    for (const fam of FAMILIES) {
      const sizes = new Set<string>();
      for (let d = 0; d < 16; d++) {
        const f = byId.get(`${fam}_d${String(d).padStart(2, '0')}`)!;
        sizes.add(`${f.w}x${f.h}:${f.anchorX},${f.anchorY}`);
      }
      expect(sizes.size, fam).toBe(1);
    }
    for (let k = 0; k < V8_C10_BEAM.frames; k++) expect(byId.has(`v8b_c10_beam_${String(k).padStart(2, '0')}`), `beam ${k}`).toBe(true);
    expect(byId.has(`v8b_c10_beam_${V8_C10_BEAM.frames}`)).toBe(false);
  });

  it('searchlight cones (v8b_c10_beam_00..12) have non-clipped rotated tails and smooth 2x2 Bayer dithered falloff', async () => {
    const { BEAM, beamDeg } = await import('../../tools/spritegen/units/bossC10/fx.ts');
    const half = Math.tan((BEAM.halfDeg * Math.PI) / 180);
    for (let k = 0; k < BEAM.frames; k++) {
      const id = `v8b_c10_beam_${String(k).padStart(2, '0')}`;
      const e = byId.get(id)!;
      const a = (beamDeg(k) * Math.PI) / 180;
      const dx = Math.sin(a), dy = Math.cos(a);

      // Zero bbox clipping: no opaque pixel sits on outer left/right/bottom frame borders
      for (let x = 0; x < e.w; x++) {
        expect(px(e, x, e.h - 1)[3], `${id} bottom border clipped at x=${x}`).toBe(0);
      }
      for (let y = 0; y < e.h; y++) {
        expect(px(e, 0, y)[3], `${id} left border clipped at y=${y}`).toBe(0);
        expect(px(e, e.w - 1, y)[3], `${id} right border clipped at y=${y}`).toBe(0);
      }

      // Measure opaque fill ratio across the tail fade bands along the beam axis
      let preHit = 0, preTot = 0, midHit = 0, midTot = 0, tipHit = 0, tipTot = 0;
      for (let y = 0; y < e.h; y++) {
        for (let x = 0; x < e.w; x++) {
          const lx = x - e.anchorX, ly = y - e.anchorY;
          const along = lx * dx + ly * dy;
          const across = Math.abs(-lx * dy + ly * dx);
          if (along < 0 || along > BEAM.len) continue;
          const w = BEAM.r0 + along * half;
          if (across > w * 0.5) continue; // inner core avoids rounded tip contour
          const u = along / BEAM.len;
          const opaque = px(e, x, y)[3] > 0;
          if (u >= 0.84 && u <= 0.90) { preTot++; if (opaque) preHit++; }
          else if (u >= 0.925 && u <= 0.965) { midTot++; if (opaque) midHit++; }
          else if (u >= 0.99 && u <= 1.0) { tipTot++; if (opaque) tipHit++; }
        }
      }
      expect(preHit / preTot, `${id} solid before tail fade`).toBeGreaterThan(0.95);
      expect(midHit / midTot, `${id} partial Bayer dither in mid tail`).toBeGreaterThan(0.2);
      expect(midHit / midTot, `${id} partial Bayer dither in mid tail`).toBeLessThan(0.85);
      if (tipTot > 0) expect(tipHit / tipTot, `${id} fades cleanly to 0 at tip`).toBe(0);
    }
  });

  it('QUAD siege cannon at (30, -36) clears the RR bastion well & turret at (58, -54) with 0 px overlap across all 16x16 (dQuad, dRR) aim pairs and wreck', () => {
    const pad = (d: number) => String(d).padStart(2, '0');
    const aimDir = (sx: number, sy: number, pxRel: number, pyRel: number) =>
      v8DirIndex(16, turretBarrelRotation(pxRel - sx, pyRel - sy, true));

    // Regressions: player below-left (-80, +100) aims both at d10; player above ground-layer C10 (+76, -48) aims QUAD d03 / RR d05
    expect([aimDir(30, -36, -80, 100), aimDir(58, -54, -80, 100)]).toEqual([10, 10]);
    expect([aimDir(30, -36, 76, -48), aimDir(58, -54, 76, -48)]).toEqual([3, 5]);

    // 1. Zero overlap with the RR bastion gun-well across all 16 QUAD aim directions + wreck
    const quadIds = [...Array.from({ length: 16 }, (_, d) => `v8b_c10_main_d${pad(d)}`), 'v8b_c10_main_wreck'];
    for (const id of quadIds) {
      const e = byId.get(id)!;
      let wellOverlap = 0;
      for (let y = 0; y < e.h; y++) {
        for (let x = 0; x < e.w; x++) {
          if (!px(e, x, y)[3]) continue;
          const sx = 30 + x - e.anchorX;
          const sy = -36 + y - e.anchorY;
          if (Math.hypot(sx - 58, sy - (-54)) <= 14) wellOverlap++;
        }
      }
      expect(wellOverlap, `${id} overlaps RR gun-well`).toBe(0);
    }

    // 2. Zero alpha overlap between QUAD and RR across ALL 16x16 = 256 aim direction pairs (covering full player bounds including above C10)
    const pairOverlap = (q: Entry, r: Entry) => {
      let ov = 0;
      for (let y = 0; y < q.h; y++) {
        for (let x = 0; x < q.w; x++) {
          if (!px(q, x, y)[3]) continue;
          const sx = 30 + x - q.anchorX;
          const sy = -36 + y - q.anchorY;
          if (px(r, sx - 58 + r.anchorX, sy - (-54) + r.anchorY)[3]) ov++;
        }
      }
      return ov;
    };
    for (let dQuad = 0; dQuad < 16; dQuad++) {
      const q = byId.get(`v8b_c10_main_d${pad(dQuad)}`)!;
      for (let dRR = 0; dRR < 16; dRR++) {
        const r = byId.get(`v8b_c10_gun_d${pad(dRR)}`)!;
        expect(pairOverlap(q, r), `QUAD d${pad(dQuad)} vs RR d${pad(dRR)}`).toBe(0);
      }
    }
    const mainWreck = byId.get('v8b_c10_main_wreck')!;
    for (let dRR = 0; dRR < 16; dRR++) {
      const r = byId.get(`v8b_c10_gun_d${pad(dRR)}`)!;
      expect(pairOverlap(mainWreck, r), `QUAD wreck vs RR d${pad(dRR)}`).toBe(0);
    }
  });

  it('fills the upper screen without Phase 1 sway clipping: hull 196..210 px wide and >= 200 px tall, damage overlays share its frame', () => {
    const hullE = byId.get('v8b_c10_hull')!;
    const hull = inspect(hullE);
    expect(hull.bbox[0]).toBeGreaterThanOrEqual(196);
    expect(hull.bbox[0]).toBeLessThanOrEqual(210);
    expect(hull.bbox[1]).toBeGreaterThanOrEqual(200);
    for (const id of ['v8b_c10_dmg_1', 'v8b_c10_dmg_2', 'v8b_c10_dmg_3', 'v8b_c10_wreck', 'v8b_c10_shadow_tall']) {
      const e = byId.get(id)!;
      expect([e.w, e.h, e.anchorX, e.anchorY], id).toEqual([hullE.w, hullE.h, hullE.anchorX, hullE.anchorY]);
    }
    // each damage tier changes more of the citadel than the one before (cumulative destruction)
    const changed = [1, 2, 3].map((k) => { const e = byId.get(`v8b_c10_dmg_${k}`)!; let n = 0; for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) if (px(e, x, y)[3]) n++; return n; });
    expect(changed[0]!).toBeGreaterThan(300);
    expect(changed[1]!).toBeGreaterThan(changed[0]!);
    expect(changed[2]!).toBeGreaterThan(changed[1]!);
  });

  it('palette: units.json ramps only, <= 32 colours per boss sprite, parts <= 16, opaque pixels only', () => {
    const machine = new Set<string>();
    for (const e of manifest.sprites) {
      const st = inspect(e);
      if (!['fx', 'hulk', 'shadow'].some((t) => e.tags.includes(t))) for (const c of st.colours) machine.add(c);
      const strays = [...st.colours].filter((c) => !ALLOWED.has(c));
      expect(strays, `${e.id} colours outside units.json`).toEqual([]);
      expect(st.semi, `${e.id} semi-alpha`).toBe(0);
      const big = ['v8b_c10_hull', 'v8b_c10_wreck', 'v8b_c10_shadow_tall'].includes(e.id) || e.tags.includes('scar');
      expect(st.colours.size, `${e.id} colour count`).toBeLessThanOrEqual(big ? 32 : 16);
    }
    expect(machine.size, 'machine colour count (structure + damage)').toBeLessThanOrEqual(32);
  });

  it('value structure: >= 0.45 V between the darkest recess and the brightest lit plate on the hull, guns and wreck', () => {
    for (const id of ['v8b_c10_hull', 'v8b_c10_gun_d08', 'v8b_c10_main_d08', 'v8b_c10_wreck']) {
      const st = inspect(byId.get(id)!);
      expect(st.vMax - st.vMin, id).toBeGreaterThanOrEqual(0.45);
    }
  });

  it('structure sprites: no orphans, selective outline and top-left light', () => {
    for (const e of STRUCTURE) {
      const st = inspect(e);
      expect(st.orphans, `${e.id} orphans`).toBe(0);
      expect(st.darkEdgeFrac, `${e.id} dark-edge frac`).toBeGreaterThanOrEqual(0.3);
      if (!e.tags.includes('hulk') && !e.tags.includes('wreck')) expect(st.darkEdgeFrac, `${e.id} dark-edge frac`).toBeLessThanOrEqual(0.9);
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
    expect(sha(manifestRaw), 'c10-boss/manifest.json').toBe(PINNED.manifest);
    expect(sha(pngRaw), 'c10-boss/sheet.png').toBe(PINNED.image);
  });
});

describe('boss_c10_mega_fortress v0.8 rig (render-only, behind ?v8art=1)', () => {
  afterEach(() => vi.unstubAllGlobals());


  it('flag on: citadel data (no animated layers, one full-size scar layer, long shadows, aimed main gun, whole hulk)', () => {
    expect(BOSS_C10_VISUAL_SPEC.overlay).toBe(v8C10Overlay);
    expect(BOSS_C10_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(BOSS_C10_VISUAL_SPEC.animatedLayers).toEqual([]);
    expect(BOSS_C10_VISUAL_SPEC.scarLayers).toEqual([{ tierSprites: ['v8b_c10_dmg_1', 'v8b_c10_dmg_2', 'v8b_c10_dmg_3'], offsetX: 0, offsetY: 0 }]);
    const [hullSh, tallSh] = BOSS_C10_VISUAL_SPEC.shadowParts;
    expect([hullSh!.shadowDx, hullSh!.shadowDy]).toEqual([...V8_C10_HULL_SHADOW]);
    expect([tallSh!.spriteId, tallSh!.shadowDx, tallSh!.shadowDy]).toEqual(['v8b_c10_shadow_tall', ...V8_C10_TALL_SHADOW]);
    const quad = BOSS_C10_VISUAL_SPEC.parts.find((p) => p.partId === 'boss_c10_mega_fortress_quad')!;
    expect([quad.aimsAtPlayer, quad.spinRadPerTick, quad.wreckedSpriteId, quad.armorGroup]).toEqual([true, undefined, 'v8b_c10_main_wreck', 1]);
    const core = BOSS_C10_VISUAL_SPEC.cores[0]!;
    expect(core.coreLightRgb).toEqual([1.0, 0.56, 0.16]);
    // the blast leaves (20 px frames) meet over the pit and stay inside their frame height
    const leaf = byId.get('v8b_c10_shutter_l')!;
    expect(core.shutter!.pocketHalfWPx).toBe(leaf.w);
    expect(core.shutter!.maxVisibleH2x / 2).toBeLessThanOrEqual(leaf.h);
  });

  it('sim sockets are untouched: visual parts and the generator sockets sit exactly on the sim part offsets', async () => {
    const def = CLASSIC_BOSSES.boss_c10_mega_fortress;
    const unit = def.parts.find((q) => q.id === 'boss_c10_mega_fortress_fr')!.offsetXFx / 58;
    {
      for (const p of BOSS_C10_VISUAL_SPEC.parts) {
        const simPart = def.parts.find((q) => q.id === p.partId)!;
        expect([p.offsetX * unit, p.offsetY * unit], p.partId).toEqual([simPart.offsetXFx, simPart.offsetYFx]);
        expect(p.armorGroup, p.partId).toBe(simPart.armorGroup ?? 0);
      }
      expect([BOSS_C10_VISUAL_SPEC.cores[0]!.offsetX, BOSS_C10_VISUAL_SPEC.cores[0]!.offsetY]).toEqual([0, 36]);
    }
    const { SOCKETS } = await import('../../tools/spritegen/units/bossC10/hull.ts');
    const sim = (id: string) => { const q = def.parts.find((p) => p.id === id)!; return [q.offsetXFx / unit, q.offsetYFx / unit]; };
    expect([...SOCKETS.core]).toEqual(sim('boss_c10_mega_fortress_core'));
    expect([...SOCKETS.quad]).toEqual(sim('boss_c10_mega_fortress_quad'));
    expect([...SOCKETS.bastions].map((t) => [...t]).sort()).toEqual(['fl', 'fr', 'rl', 'rr'].map((k) => sim(`boss_c10_mega_fortress_${k}`)).sort());
  });

  it('damage, machinery, shadow and searchlight constants match the generator', async () => {
    const { DAMAGE_SPOTS, BREACHES, FISSURE } = await import('../../tools/spritegen/units/bossC10/damage.ts');
    const { MACHINE, HULL_SHADOW, TALL_SHADOW } = await import('../../tools/spritegen/units/bossC10/hull.ts');
    const { BEAM } = await import('../../tools/spritegen/units/bossC10/fx.ts');
    expect(V8_C10_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
    expect(V8_C10_BREACHES).toEqual(BREACHES);
    expect(V8_C10_FISSURE).toEqual(FISSURE);
    expect(V8_C10_LAMPS).toEqual(MACHINE.lamps);
    expect(V8_C10_STACKS).toEqual(MACHINE.stacks);
    expect([...V8_C10_BATTERY]).toEqual([...MACHINE.battery]);
    expect(V8_C10_GALLERIES).toEqual(MACHINE.galleries);
    expect(V8_C10_GRATES).toEqual(MACHINE.grates);
    expect(V8_C10_ALARMS).toEqual(MACHINE.alarms);
    expect([...V8_C10_HULL_SHADOW]).toEqual([...HULL_SHADOW]);
    expect([...V8_C10_TALL_SHADOW]).toEqual([...TALL_SHADOW]);
    expect([V8_C10_BEAM.frames, V8_C10_BEAM.maxDeg]).toEqual([BEAM.frames, BEAM.maxDeg]);
  });

  const PARTS = ['boss_c10_mega_fortress_fl', 'boss_c10_mega_fortress_fr', 'boss_c10_mega_fortress_rl', 'boss_c10_mega_fortress_rr', 'boss_c10_mega_fortress_quad'];
  const state = (o: Partial<BossOverlayState> & { alive?: readonly string[] }): BossOverlayState => ({
    time: 0, tick: 0, phaseIndex: 0, scarTier: 0, entryTicksLeft: 0, wreckAge: -1, x: 135, targetDx: 0, targetDy: 190,
    partAlive: (id) => (o.alive ?? PARTS).includes(id),
    ...o,
  });

  it('flag on: every overlay sprite exists in the pack, across entry, damage tiers and the defeat sequence', () => {
    const known = new Set([...byId.keys()]);
    const seen = new Set<string>();
    for (const [phase, tier, entry, wreck, alive] of [
      [0, 0, 120, -1, PARTS], [0, 0, 40, -1, PARTS], [0, 0, 0, -1, PARTS], [0, 1, 0, -1, PARTS.slice(1)], [1, 2, 0, -1, PARTS.slice(4)],
      [2, 3, 0, -1, PARTS.slice(4)], [2, 3, 0, -1, []], [0, 3, 0, 10, []], [0, 3, 0, 60, []], [0, 3, 0, 100, []], [0, 3, 0, 150, []],
    ] as const) {
      for (let t = 0; t < 480; t += 7) {
        const out: BossOverlaySprite[] = [];
        v8C10Overlay(state({ time: t + 0.5, tick: t, phaseIndex: phase, scarTier: tier, entryTicksLeft: entry, wreckAge: wreck, alive, targetDx: (t % 160) - 80 }), out);
        for (const o of out) {
          expect(known.has(o.id), o.id).toBe(true);
          expect(Number.isFinite(o.x) && Number.isFinite(o.y) && o.alpha >= 0 && o.alpha <= 1, o.id).toBe(true);
          seen.add(o.id.replace(/_(d)?\d+$/, ''));
        }
      }
    }
    for (const fam of ['v8b_c10_beam', 'v8b_c10_pool', 'v8b_c10_gallery_shut', 'v8b_c10_glow_slot', 'v8b_c10_glow_trench', 'v8b_c10_smoke', 'v8b_c10_soot', 'v8b_c10_bigsoot', 'v8b_c10_fire', 'v8b_c10_bigfire', 'v8b_c10_masonry', 'v8b_c10_dust', 'v8b_c10_lamp_red_on', 'v8b_c10_lamp_amber_on', 'v8b_c10_glow_core', 'v8b_c10_spark', 'v8b_c10_vent']) {
      expect(seen.has(fam), fam).toBe(true);
    }
    const replaced = new Set(manifest.sprites.map((e) => e.replaces).filter(Boolean));
    for (const s of BOSS_C10_VISUAL_SPEC.scarLayers) for (const f of s.tierSprites) expect(byId.has(f), f).toBe(true);
    for (const s of BOSS_C10_VISUAL_SPEC.shadowParts) expect(byId.has(s.spriteId) || replaced.has(s.spriteId), s.spriteId).toBe(true);
    for (const p of BOSS_C10_VISUAL_SPEC.parts) expect(byId.has(p.wreckedSpriteId) || replaced.has(p.wreckedSpriteId), p.wreckedSpriteId).toBe(true);
  });

  it('entrance: the searchlights converge on the player and lock on; the collapsed towers go dark', () => {
    // overlay sprites are pooled (reused by the next call), so keep only the frame numbers
    const beams = (st: BossOverlayState) => { const out: BossOverlaySprite[] = []; v8C10Overlay(st, out); return out.filter((o) => o.id.startsWith('v8b_c10_beam_')).map((o) => Number(o.id.slice(-2))); };
    // player centred below the citadel: at the end of the entrance the left cone swings east, the right one west
    const mid = (V8_C10_BEAM.frames - 1) / 2;
    const late = beams(state({ time: 500, tick: 500, entryTicksLeft: 4, targetDx: 0, targetDy: 160 }));
    expect(late).toHaveLength(2);
    expect(late[0]!).toBeGreaterThan(mid);
    expect(late[1]!).toBeLessThan(mid);
    // the player moves right: both cones follow
    const right = beams(state({ time: 500, tick: 500, entryTicksLeft: 4, targetDx: 110, targetDy: 160 }));
    expect(right[0]!).toBeGreaterThan(late[0]!);
    expect(right[1]!).toBeGreaterThan(late[1]!);
    expect(beams(state({ time: 900, tick: 900, scarTier: 2 }))).toHaveLength(1);
    expect(beams(state({ time: 900, tick: 900, scarTier: 3 }))).toHaveLength(0);
  });
});
