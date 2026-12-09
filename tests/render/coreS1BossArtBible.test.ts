// v0.8 art-bible + asset-hash QA gate for the Core Sector 1 boss pack (`assets/sprites/core-s1-boss/`, wave 4 task k1):
// the land battleship `boss_s1_colossus`. Never runs a generator; reads the committed PNG, manifest and ramps, and checks
// the render-only rig in src/render/bossVisualsCore/s1Colossus.ts (wrapped into BOSS_S1_VISUAL_SPEC) against them and
// the sim.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BOSSES } from '@content/bosses';
import { BOSS_S1_VISUAL_SPEC, type BossOverlaySprite, type BossOverlayState } from '@render/bossVisuals';
import {
  V8_S1_DAMAGE_SPOTS,
  V8_S1_GROUND_SHADOW,
  V8_S1_MACHINE,
  V8_S1_TRACKS,
  V8_S1_TRACK_L,
  V8_S1_TURRETS,
  v8S1Overlay,
} from '@render/bossVisualsCore/s1Colossus';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  RENDER_LAYERS,
  applyColorMatrix,
  isInForbiddenBulletBand,
  type ColorMatrix,
} from '@render/palette';
import { SECTOR_1_SPRITE_IDS } from '@render/sprites/proceduralBakery';
import { resolveV8Mapping } from '@render/sprites/v8Packs';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const PACK_DIR = resolve(ROOT, 'assets/sprites/core-s1-boss');

/** Pinned SHA-256 hashes of the committed core-s1-boss pack (update deliberately when the art changes). */
const PINNED = {
  manifest: '4851497b316067fbd0f445af7394489718f97edde5db3892d1e8ba2cf265354c',
  image: 'f577cdc626e7df55a7f31aa414fe2fd05fefbaa679967a49f51064a72037fc26',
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

/** Track L machine sprites (the boss structure itself), as opposed to damage overlays, code-painted FX and small bits. */
const STRUCTURE = manifest.sprites.filter((e) => !['fx', 'scar', 'core', 'secondary', 'shutter'].some((t) => e.tags.includes(t)));
const LEGACY_IDS = SECTOR_1_SPRITE_IDS.filter((id) => id.startsWith('boss_s1_'));
const TURRET_KEYS = ['fl', 'fr', 'rl', 'rr'] as const;

describe('v0.8 art bible: Core Sector 1 boss pack (assets/sprites/core-s1-boss)', () => {
  it('manifest schema v1, pixelScale 1, v8b_s1_ prefix, valid layers, anchors & bounds, no wreckOf aliasing', () => {
    expect(manifest.version).toBe(1);
    const ids = new Set<string>();
    for (const e of manifest.sprites) {
      expect(e.id.startsWith('v8b_s1_'), e.id).toBe(true);
      expect(ids.has(e.id), `duplicate ${e.id}`).toBe(false);
      ids.add(e.id);
      expect(e.pixelScale).toBe(1);
      expect(RENDER_LAYERS as readonly string[]).toContain(e.layer);
      expect(Number.isInteger(e.anchorX) && Number.isInteger(e.anchorY), e.id).toBe(true);
      expect(e.x >= 0 && e.y >= 0 && e.x + e.w <= sheet.width && e.y + e.h <= sheet.height, e.id).toBe(true);
      expect(e.wreckOf, e.id).toBeUndefined();
    }
  });

  it('replaces all 20 legacy Sector 1 boss sprites; each turret resolves through its own 16-direction set', () => {
    expect(LEGACY_IDS).toHaveLength(20);
    const replaced = new Set([...manifest.sprites.map((e) => e.replaces), ...manifest.dirSets.map((d) => d.replaces)].filter(Boolean));
    for (const legacy of LEGACY_IDS) expect(replaced.has(legacy), `replaces ${legacy}`).toBe(true);
    expect(manifest.dirSets).toEqual(TURRET_KEYS.map((k) => ({ base: `v8b_s1_t${k}`, count: 16, replaces: `boss_s1_turret_${k}` })));
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_s1_hull')).toBe('v8b_s1_hull');
    expect(mapping.aliases.get('boss_s1_hulk_split')).toBe('v8b_s1_wreck');
    expect(mapping.aliases.get('boss_s1_treads_2')).toBe('v8b_s1_track_2');
    expect(mapping.aliases.get('boss_s1_turret_rl')).toBe('v8b_s1_trl_d08');
    expect(mapping.dirSets.get('boss_s1_turret_fr')).toEqual({ base: 'v8b_s1_tfr', count: 16 });
    for (const fam of [...TURRET_KEYS.map((k) => `v8b_s1_t${k}`), 'v8b_s1_aa']) {
      const sizes = new Set<string>();
      for (let d = 0; d < 16; d++) {
        const f = byId.get(`${fam}_d${String(d).padStart(2, '0')}`)!;
        sizes.add(`${f.w}x${f.h}:${f.anchorX},${f.anchorY}`);
      }
      expect(sizes.size, fam).toBe(1);
    }
    const t = byId.get('v8b_s1_track_0')!;
    for (let k = 1; k < 4; k++) expect(byId.get(`v8b_s1_track_${k}`)).toMatchObject({ w: t.w, h: t.h, anchorX: t.anchorX, anchorY: t.anchorY });
  });

  it('dominates the screen: hull >= 180 px wide with tracks, >= 150 px tall; every turret socket and the core sit on the hull', () => {
    const hullE = byId.get('v8b_s1_hull')!;
    const hull = inspect(hullE);
    expect(hull.bbox[1]).toBeGreaterThanOrEqual(150);
    const shadow = inspect(byId.get('v8b_s1_shadow')!);
    expect(shadow.bbox[0]).toBeGreaterThanOrEqual(200);
    const def = BOSSES.boss_s1_colossus;
    for (const p of def.parts) {
      const x = Math.round(p.offsetXFx / 256), y = Math.round(p.offsetYFx / 256);
      expect(px(hullE, hullE.anchorX + x, hullE.anchorY + y)[3], p.id).toBe(255);
    }
    // the track units stand outside the hull's main body: four separate units at the corners
    for (const [x, y] of V8_S1_TRACKS) expect(Math.abs(x) + 14, `track at ${x},${y}`).toBeGreaterThan(hull.bbox[0] / 2 - 2);
  });

  it('palette: units.json ramps only, <= 32 colours per boss sprite, parts <= 16, opaque pixels only', () => {
    const machine = new Set<string>();
    for (const e of manifest.sprites) {
      const st = inspect(e);
      if (!['fx', 'hulk'].some((t) => e.tags.includes(t))) for (const c of st.colours) machine.add(c);
      const strays = [...st.colours].filter((c) => !ALLOWED.has(c));
      expect(strays, `${e.id} colours outside units.json`).toEqual([]);
      expect(st.semi, `${e.id} semi-alpha`).toBe(0);
      const big = e.id === 'v8b_s1_hull' || e.id === 'v8b_s1_wreck' || e.tags.includes('scar');
      expect(st.colours.size, `${e.id} colour count`).toBeLessThanOrEqual(big ? 32 : 16);
    }
    expect(machine.size, 'machine colour count (structure + damage)').toBeLessThanOrEqual(32);
  });

  it('never olive or green: the machine sprites stay out of the hue band the valley is painted in', () => {
    for (const e of STRUCTURE) {
      if (e.tags.includes('shadow')) continue;
      let olive = 0, n = 0;
      for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) {
        const [r, g, b, a] = px(e, x, y);
        if (!a) continue;
        n++;
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        if (mx - mn < 24) continue;
        let h = 0;
        if (mx === r) h = (60 * ((g - b) / (mx - mn)) + 360) % 360;
        else if (mx === g) h = 60 * ((b - r) / (mx - mn)) + 120;
        else h = 60 * ((r - g) / (mx - mn)) + 240;
        if (h >= 60 && h <= 170 && (mx - mn) / mx > 0.25) olive++;
      }
      expect(olive / Math.max(1, n), `${e.id} olive fraction`).toBe(0);
    }
  });

  it('value structure: >= 0.5 V between the darkest recess and the brightest lit plate on the hull, turrets and wreck', () => {
    for (const id of ['v8b_s1_hull', 'v8b_s1_tfl_d08', 'v8b_s1_tfr_d08', 'v8b_s1_trl_d08', 'v8b_s1_trr_d08', 'v8b_s1_wreck']) {
      const st = inspect(byId.get(id)!);
      expect(st.vMax - st.vMin, id).toBeGreaterThanOrEqual(0.5);
    }
    // the red-oxide deck dominates the hull (a warm field that separates from green grass and grey plate)
    const hullE = byId.get('v8b_s1_hull')!;
    let ox = 0, n = 0;
    const OXIDE = new Set((UNITS.crane_oxide as string[]).map((c) => c.toLowerCase()));
    for (let y = 0; y < hullE.h; y++) for (let x = 0; x < hullE.w; x++) {
      const [r, g, b, a] = px(hullE, x, y);
      if (!a) continue;
      n++;
      if (OXIDE.has(hex(r, g, b))) ox++;
    }
    expect(ox / n).toBeGreaterThan(0.2);
  });

  it('structure sprites: no orphans, selective outline and top-left light', () => {
    for (const e of STRUCTURE) {
      if (e.tags.includes('shadow')) continue;
      const st = inspect(e);
      expect(st.orphans, `${e.id} orphans`).toBe(0);
      expect(st.darkEdgeFrac, `${e.id} dark-edge frac`).toBeGreaterThanOrEqual(0.3);
      if (!e.tags.includes('hulk')) expect(st.darkEdgeFrac, `${e.id} dark-edge frac`).toBeLessThanOrEqual(0.95);
      if (e.w >= 20 && e.h >= 20 && !e.tags.includes('track')) expect(st.litDelta, `${e.id} top-left lit contrast`).toBeGreaterThan(0.05);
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
    expect(sha(manifestRaw), 'core-s1-boss/manifest.json').toBe(PINNED.manifest);
    expect(sha(pngRaw), 'core-s1-boss/sheet.png').toBe(PINNED.image);
  });
});

describe('boss_s1_colossus v0.8 rig (render-only, behind ?v8art=1)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('flag off: legacy spec data unchanged (split treads and scars, hull shadow, no overlay, split hulk)', () => {
    expect(BOSS_S1_VISUAL_SPEC.overlay).toBeUndefined();
    expect(BOSS_S1_VISUAL_SPEC.hulkWhole).toBeUndefined();
    expect(BOSS_S1_VISUAL_SPEC.animatedLayers.map((a) => [a.offsetX, a.offsetY, a.mirrorX, a.tickShift])).toEqual([[-49.5, 0, false, 2], [49.5, 0, true, 2]]);
    expect(BOSS_S1_VISUAL_SPEC.scarLayers.map((s) => [s.offsetX, s.offsetY, s.mirrorX])).toEqual([[-20.5, 1, false], [20.5, 1, true]]);
    expect(BOSS_S1_VISUAL_SPEC.shadowParts).toEqual([{ spriteId: 'boss_s1_hull', offsetX: 0, offsetY: 0, alphaScale: 0.9 }]);
    expect(BOSS_S1_VISUAL_SPEC.trackRuts).toEqual([
      { offsetX: -48, startOffsetY: 24, widthPx: 20, maxLengthPx: 180 },
      { offsetX: 48, startOffsetY: 24, widthPx: 20, maxLengthPx: 180 },
    ]);
    expect(BOSS_S1_VISUAL_SPEC.cores[0]!.shutter).toEqual({
      leftSpriteId: 'boss_s1_shutter_left', rightSpriteId: 'boss_s1_shutter_right', pocketHalfWPx: 14, maxVisibleH2x: 48, retractFactor: 0.78,
    });
    expect(BOSS_S1_VISUAL_SPEC.cores[0]!.coreLightRadius2x).toBe(110);
    expect(BOSS_S1_VISUAL_SPEC.lungeExhaust!.nozzleOffsets).toEqual([[-26, -34], [26, -34]]);
    expect(BOSS_S1_VISUAL_SPEC.arcSocketOffsets).toEqual([[-24, 14], [23, 14], [-24, -16], [23, -16]]);
    expect(BOSS_S1_VISUAL_SPEC.chainBlastPoints[0]).toEqual([-34, -8]);
  });

  it('flag on: battleship data (four rolling track units, one full-size scar layer, overlay shadow, aiming turrets, whole hulk)', () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    expect(BOSS_S1_VISUAL_SPEC.overlay).toBe(v8S1Overlay);
    expect(BOSS_S1_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(BOSS_S1_VISUAL_SPEC.animatedLayers.map((a) => [a.offsetX, a.offsetY, a.mirrorX])).toEqual(V8_S1_TRACKS.map(([x, y]) => [x, y, false]));
    expect(BOSS_S1_VISUAL_SPEC.shadowParts).toEqual([]);
    expect(BOSS_S1_VISUAL_SPEC.scarLayers).toHaveLength(1);
    expect(BOSS_S1_VISUAL_SPEC.scarLayers[0]).toMatchObject({ offsetX: 0, offsetY: 0 });
    expect(BOSS_S1_VISUAL_SPEC.parts.every((p) => p.aimsAtPlayer)).toBe(true);
    const shutter = BOSS_S1_VISUAL_SPEC.cores[0]!.shutter!;
    const leaf = byId.get('v8b_s1_shutter_l')!;
    // the two leaves cover the cupola: each leaf is pocketHalfWPx wide and maxVisibleH2x / 2 tall
    expect(leaf.w - 2).toBe(shutter.pocketHalfWPx);
    expect(shutter.maxVisibleH2x / 2).toBeLessThanOrEqual(leaf.h);
    expect(BOSS_S1_VISUAL_SPEC.lungeExhaust!.nozzleOffsets).toEqual(V8_S1_MACHINE.stacks.map(([x, y]) => [x, y - 6]));
    for (const r of BOSS_S1_VISUAL_SPEC.trackRuts) expect(V8_S1_TRACKS.some(([x]) => x === r.offsetX)).toBe(true);
  });

  it('sim sockets are untouched: visual parts and the generator sockets sit exactly on the sim part offsets', async () => {
    const def = BOSSES.boss_s1_colossus;
    const unit = 256;
    const specs = [BOSS_S1_VISUAL_SPEC.parts, (vi.stubGlobal('location', { search: '?v8art=1' }), BOSS_S1_VISUAL_SPEC.parts)];
    for (const parts of specs) {
      expect(parts.map((p) => p.partId)).toEqual([...V8_S1_TURRETS]);
      for (const p of parts) {
        const simPart = def.parts.find((q) => q.id === p.partId)!;
        expect([p.offsetX * unit, p.offsetY * unit], p.partId).toEqual([simPart.offsetXFx, simPart.offsetYFx]);
      }
    }
    const core = def.parts.find((q) => q.id === 'boss_s1_colossus_core')!;
    expect([BOSS_S1_VISUAL_SPEC.cores[0]!.offsetX * unit, BOSS_S1_VISUAL_SPEC.cores[0]!.offsetY * unit]).toEqual([core.offsetXFx, core.offsetYFx]);
    const { SOCKETS } = await import('../../tools/spritegen/units/bossS1/hull.ts');
    const sim = (id: string) => { const q = def.parts.find((p) => p.id === id)!; return [q.offsetXFx / unit, q.offsetYFx / unit]; };
    expect([...SOCKETS.core]).toEqual(sim('boss_s1_colossus_core'));
    for (const k of TURRET_KEYS) expect([...SOCKETS.turrets[k]], k).toEqual(sim(`boss_s1_colossus_turret_${k}`));
  });

  it('track units, damage spots, machinery and the ground shadow match the generator', async () => {
    const { DAMAGE_SPOTS } = await import('../../tools/spritegen/units/bossS1/damage.ts');
    const { MACHINE, TRACKS, TRACK_L } = await import('../../tools/spritegen/units/bossS1/hull.ts');
    const { GROUND_SHADOW } = await import('../../tools/spritegen/buildCoreS1Boss.ts');
    expect(V8_S1_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
    expect(V8_S1_TRACKS).toEqual(TRACKS);
    expect(V8_S1_TRACK_L).toBe(TRACK_L);
    expect([...V8_S1_GROUND_SHADOW]).toEqual([...GROUND_SHADOW]);
    for (const k of ['stacks', 'aa', 'mast', 'headlights', 'blinkers', 'alarms'] as const) expect(V8_S1_MACHINE[k], k).toEqual(MACHINE[k]);
  });

  it('flag on: every overlay sprite exists in the pack, across entry, damage tiers, armour broken and the defeat sequence', () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    const known = new Set([...byId.keys()]);
    const all = [...V8_S1_TURRETS];
    const seen = new Set<string>();
    for (const [phase, tier, entry, wreck, alive] of [
      [0, 0, 100, -1, all], [0, 0, 0, -1, all], [0, 1, 0, -1, all], [1, 2, 0, -1, all.slice(2)],
      [1, 2, 0, -1, []], [2, 3, 0, -1, []], [0, 3, 0, 10, []], [0, 3, 0, 60, []], [0, 3, 0, 100, []], [0, 3, 0, 150, []],
    ] as const) {
      for (let t = 0; t < 480; t += 7) {
        const out: BossOverlaySprite[] = [];
        const st: BossOverlayState = {
          time: t + 0.5, tick: t, phaseIndex: phase, scarTier: tier, entryTicksLeft: entry, wreckAge: wreck, x: 135,
          partAlive: (id) => (alive as readonly string[]).includes(id),
        };
        v8S1Overlay(st, out);
        for (const o of out) {
          expect(known.has(o.id), o.id).toBe(true);
          expect(Number.isFinite(o.x) && Number.isFinite(o.y) && o.alpha >= 0 && o.alpha <= 1, o.id).toBe(true);
          if (o.layer === 'shadow') expect(byId.get(o.id)!.silhouette, `${o.id} needs a silhouette`).toBe(true);
          seen.add(o.id.replace(/_(d0|d1)?\d+$/, ''));
        }
      }
    }
    for (const fam of ['v8b_s1_shadow', 'v8b_s1_dust', 'v8b_s1_aa', 'v8b_s1_exhaust', 'v8b_s1_soot', 'v8b_s1_bigsoot', 'v8b_s1_bigdust', 'v8b_s1_fire', 'v8b_s1_bigfire', 'v8b_s1_scorch', 'v8b_s1_lamp_red_on', 'v8b_s1_glow_core', 'v8b_s1_glow_head', 'v8b_s1_spark']) {
      expect(seen.has(fam), fam).toBe(true);
    }
  });
});
