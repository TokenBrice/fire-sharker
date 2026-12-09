// v0.8 art-bible + asset-hash QA gate for the Core Sector 5 boss pack (`assets/sprites/core-s5-boss/`, task k5): the
// Cryo-Carrier crawler-carrier `boss_s5_cryo_carrier`. Never runs a generator for the pack; reads the committed PNG,
// manifest and ramps, and checks the render-only rig in src/render/bossVisualsCore/s5CryoCarrier.ts against them, the
// generator's geometry tables and the sim.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BOSSES } from '@content/bosses';
import { BOSS_S5_VISUAL_SPEC, getBossVisualSpec, type BossOverlaySprite, type BossOverlayState } from '@render/bossVisuals';
import {
  V8_S5_BAYS,
  V8_S5_DAMAGE,
  V8_S5_FRAMES,
  V8_S5_FUNNEL,
  V8_S5_LANE_ENDS,
  V8_S5_MAST,
  V8_S5_STACKS,
  V8_S5_TANK_R,
  V8_S5_TANK_RUPTURES,
  V8_S5_TANK_X,
  V8_S5_TRACK_X,
  V8_S5_TRACK_Y1,
  v8S5BayFrame,
  v8S5Overlay,
} from '@render/bossVisualsCore/s5CryoCarrier';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  RENDER_LAYERS,
  applyColorMatrix,
  isInForbiddenBulletBand,
  type ColorMatrix,
} from '@render/palette';
import { bakeBossS5Sprites2x } from '@render/sprites/bakery/bossS5';
import { resolveV8Mapping } from '@render/sprites/v8Packs';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const PACK_DIR = resolve(ROOT, 'assets/sprites/core-s5-boss');

/** Pinned SHA-256 hashes of the committed core-s5-boss pack (update deliberately when the art changes). */
const PINNED = {
  manifest: '248dae94feb2c8e026063997429da41e422af522b2b23e29b31c22047bd5eb15',
  image: '5b0dfea2361afa9be7f245a925adfd2cc9ec01e8aa7ff449f73a6d82d54ab0d5',
} as const;

interface Entry {
  id: string; x: number; y: number; w: number; h: number; anchorX: number; anchorY: number;
  layer: string; pixelScale: number; silhouette: boolean; tags: string[]; replaces?: string; wreckOf?: string;
}
interface Manifest {
  version: number; generator: string; image: string; imageSha256: string;
  dirSets: { base: string; count: 9 | 16; replaces: string }[];
  sprites: Entry[];
}

const UNITS = JSON.parse(readFileSync(resolve(ROOT, 'assets/palettes/units.json'), 'utf8')) as Record<string, unknown>;
const OUTLINE = (UNITS.shared as { outline: string }).outline.toLowerCase();
const ALLOWED = new Set<string>([OUTLINE]);
for (const v of Object.values(UNITS)) if (Array.isArray(v)) for (const c of v as string[]) ALLOWED.add(c.toLowerCase());
const rampHas = (st: { colours: Set<string> }, ramp: string) => (UNITS[ramp] as string[]).some((h) => st.colours.has(h.toLowerCase()));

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
  let semi = 0, orphans = 0, edge = 0, darkEdge = 0, litN = 0, litV = 0, shN = 0, shV = 0, vMin = 1, vMax = 0, opaque = 0, lumSum = 0;
  let x0 = e.w, y0 = e.h, x1 = -1, y1 = -1;
  for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) {
    const [r, g, b, a] = px(e, x, y);
    if (!a) continue;
    if (a !== 255) semi++;
    opaque++;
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
    lumSum += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    if (r !== 0x0b || g !== 0x0d || b !== 0x1a) { vMin = Math.min(vMin, v); vMax = Math.max(vMax, v); }
    if (lit || sh) { edge++; if (v < 0.3) darkEdge++; }
    if (lit && !sh) { litN++; litV += v; }
    if (sh && !lit) { shN++; shV += v; }
  }
  return {
    colours, semi, orphans, vMin, vMax, meanLum: opaque ? lumSum / opaque : 0,
    darkEdgeFrac: edge ? darkEdge / edge : 0,
    litDelta: (litN ? litV / litN : 0) - (shN ? shV / shN : 0),
    bbox: [x1 - x0 + 1, y1 - y0 + 1] as const,
  };
}

/** Track L machine sprites (the boss structure itself), as opposed to overlays, FX, damage, wrecks and the core. */
const STRUCTURE = manifest.sprites.filter((e) => ['hull', 'turret', 'pylon'].some((t) => e.tags.includes(t)));
const LEGACY_IDS = [...bakeBossS5Sprites2x({ includeNormals: false }).keys()];

describe('v0.8 art bible: Core Sector 5 boss pack (assets/sprites/core-s5-boss)', () => {
  it('manifest schema v1, pixelScale 1, v8b_s5_ prefix, valid layers, anchors & bounds, no wreckOf aliasing', () => {
    expect(manifest.version).toBe(1);
    const ids = new Set<string>();
    for (const e of manifest.sprites) {
      expect(e.id.startsWith('v8b_s5_'), e.id).toBe(true);
      expect(ids.has(e.id), `duplicate ${e.id}`).toBe(false);
      ids.add(e.id);
      expect(e.pixelScale).toBe(1);
      expect(RENDER_LAYERS as readonly string[]).toContain(e.layer);
      expect(Number.isInteger(e.anchorX) && Number.isInteger(e.anchorY), e.id).toBe(true);
      expect(e.x >= 0 && e.y >= 0 && e.x + e.w <= sheet.width && e.y + e.h <= sheet.height, e.id).toBe(true);
      expect(e.wreckOf, e.id).toBeUndefined();
    }
  });

  it('replaces all 22 legacy Sector 5 boss sprites; the four turrets resolve through two 16-direction sets', () => {
    expect(LEGACY_IDS).toHaveLength(22);
    const replaced = new Set([...manifest.sprites.map((e) => e.replaces), ...manifest.dirSets.map((d) => d.replaces)].filter(Boolean));
    for (const legacy of LEGACY_IDS) expect(replaced.has(legacy), `replaces ${legacy}`).toBe(true);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_s5_gun', count: 16, replaces: 'boss_s5_turret_fl' },
      { base: 'v8b_s5_gun', count: 16, replaces: 'boss_s5_turret_fr' },
      { base: 'v8b_s5_mortar', count: 16, replaces: 'boss_s5_turret_rl' },
      { base: 'v8b_s5_mortar', count: 16, replaces: 'boss_s5_turret_rr' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_s5_hull')).toBe('v8b_s5_hull');
    expect(mapping.aliases.get('boss_s5_hulk_split')).toBe('v8b_s5_wreck');
    expect(mapping.aliases.get('boss_s5_turret_fl')).toBe('v8b_s5_gun_d08');
    expect(mapping.aliases.get('boss_s5_turret_rr')).toBe('v8b_s5_mortar_d08');
    expect(mapping.dirSets.get('boss_s5_turret_rl')).toEqual({ base: 'v8b_s5_mortar', count: 16 });
    for (const fam of ['v8b_s5_gun', 'v8b_s5_mortar']) {
      const sizes = new Set<string>();
      for (let d = 0; d < 16; d++) {
        const f = byId.get(`${fam}_d${String(d).padStart(2, '0')}`)!;
        sizes.add(`${f.w}x${f.h}:${f.anchorX},${f.anchorY}`);
      }
      expect(sizes.size, fam).toBe(1);
    }
  });

  it('boss scale and look: 180-250 px wide, shared gunmetal armour with ice-white plates and signal orange, cold cyan only in the reactor', () => {
    const hull = inspect(byId.get('v8b_s5_hull')!);
    expect(hull.bbox[0]).toBeGreaterThanOrEqual(180);
    expect(hull.bbox[0]).toBeLessThanOrEqual(250);
    expect(hull.bbox[1]).toBeGreaterThanOrEqual(140);
    // dark gunmetal base with crisp ice-white plates against bright arctic snow
    expect(hull.meanLum).toBeLessThan(0.36);
    expect(rampHas(hull, 'crane_gunmetal') && rampHas(hull, 'cryo_frost') && rampHas(hull, 'livery_orange') && rampHas(hull, 'citadel_iron')).toBe(true);
    expect(rampHas(hull, 'ace_navy')).toBe(false);
    // the cold cyan-white reactor ramp (`glass`) appears on the reactor sprites, and on the hull only as bridge glazing
    for (const id of ['v8b_s5_core_bay', 'v8b_s5_core_exposed', 'v8b_s5_core_locked']) expect(rampHas(inspect(byId.get(id)!), 'glass'), id).toBe(true);
    for (const e of manifest.sprites) {
      if (e.tags.includes('core') || e.id === 'v8b_s5_glow_core' || e.tags.includes('hull') || e.tags.includes('scar') || e.tags.includes('track') || e.tags.includes('hulk') || e.tags.includes('sink')) continue;
      expect(rampHas(inspect(e), 'glass'), `${e.id} uses the reactor cyan`).toBe(false);
    }
  });

  it('palette: units.json ramps only, <= 32 colours for the hull with its damage overlays, parts <= 16, opaque pixels only', () => {
    for (const e of manifest.sprites) {
      const st = inspect(e);
      const strays = [...st.colours].filter((c) => !ALLOWED.has(c));
      expect(strays, `${e.id} colours outside units.json`).toEqual([]);
      expect(st.semi, `${e.id} semi-alpha`).toBe(0);
      const big = ['hull', 'scar', 'hulk', 'track', 'sink', 'ground'].some((t) => e.tags.includes(t));
      expect(st.colours.size, `${e.id} colour count`).toBeLessThanOrEqual(big ? 32 : 16);
    }
    const set = new Set<string>();
    for (const e of manifest.sprites) if (e.id === 'v8b_s5_hull' || e.id.startsWith('v8b_s5_dmg_') || e.id.startsWith('v8b_s5_track_')) for (const c of inspect(e).colours) set.add(c);
    expect(set.size, 'hull + damage + track colours').toBeLessThanOrEqual(32);
  });

  it('value structure: >= 0.5 V between the darkest recess and the brightest lit rim on the hull, turrets and wreck', () => {
    for (const id of ['v8b_s5_hull', 'v8b_s5_gun_d08', 'v8b_s5_mortar_d08', 'v8b_s5_pylon_l', 'v8b_s5_wreck']) {
      const st = inspect(byId.get(id)!);
      expect(st.vMax - st.vMin, id).toBeGreaterThanOrEqual(0.5);
    }
  });

  it('structure sprites: no orphans, selective outline and top-left light', () => {
    for (const e of STRUCTURE) {
      const st = inspect(e);
      expect(st.orphans, `${e.id} orphans`).toBe(0);
      expect(st.darkEdgeFrac, `${e.id} dark-edge frac`).toBeGreaterThanOrEqual(0.3);
      expect(st.darkEdgeFrac, `${e.id} dark-edge frac`).toBeLessThanOrEqual(0.92);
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
    expect(sha(manifestRaw), 'core-s5-boss/manifest.json').toBe(PINNED.manifest);
    expect(sha(pngRaw), 'core-s5-boss/sheet.png').toBe(PINNED.image);
  });
});

describe('boss_s5_cryo_carrier v0.8 rig (render-only, behind ?v8art=1)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('flag off: the registry serves the legacy data unchanged (treads, mirrored scars, hull shadow, no overlay)', () => {
    expect(getBossVisualSpec('boss_s5_cryo_carrier')).toBe(BOSS_S5_VISUAL_SPEC);
    expect(BOSS_S5_VISUAL_SPEC.overlay).toBeUndefined();
    expect(BOSS_S5_VISUAL_SPEC.hulkWhole).toBeUndefined();
    expect(BOSS_S5_VISUAL_SPEC.animatedLayers.map((a) => [a.offsetX, a.mirrorX, a.frames[0]])).toEqual([[-48, false, 'boss_s5_treads_0'], [48, true, 'boss_s5_treads_0']]);
    expect(BOSS_S5_VISUAL_SPEC.scarLayers.map((s) => [s.offsetX, s.mirrorX])).toEqual([[-21, false], [21, true]]);
    expect(BOSS_S5_VISUAL_SPEC.shadowParts).toEqual([{ spriteId: 'boss_s5_hull', offsetX: 0, offsetY: 0, alphaScale: 0.88 }]);
    expect(BOSS_S5_VISUAL_SPEC.trackRuts.map((r) => r.offsetX)).toEqual([-48, 48]);
    expect(BOSS_S5_VISUAL_SPEC.cores[0]!.shutter!.pocketHalfWPx).toBe(13);
    expect(BOSS_S5_VISUAL_SPEC.parts.find((p) => p.partId.endsWith('pylon_l'))!.wreckedSpriteId).toBe('boss_s5_turret_wreck');
    expect(BOSS_S5_VISUAL_SPEC.chainBlastPoints[0]).toEqual([-44, -14]);
  });

  it('flag on: crawler-carrier data (overlay, one full-size scar layer, wide ruts, whole hulk, new shutter pockets)', () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    expect(BOSS_S5_VISUAL_SPEC.overlay).toBe(v8S5Overlay);
    expect(BOSS_S5_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(BOSS_S5_VISUAL_SPEC.animatedLayers).toEqual([]);
    expect(BOSS_S5_VISUAL_SPEC.shadowParts).toEqual([]);
    expect(BOSS_S5_VISUAL_SPEC.scarLayers).toEqual([{ tierSprites: ['v8b_s5_dmg_1', 'v8b_s5_dmg_2', 'v8b_s5_dmg_3'], offsetX: 0, offsetY: 0 }]);
    expect(BOSS_S5_VISUAL_SPEC.trackRuts.map((r) => r.offsetX)).toEqual([-V8_S5_TRACK_X, V8_S5_TRACK_X]);
    expect(BOSS_S5_VISUAL_SPEC.cores[0]!.shutter).toMatchObject({ pocketHalfWPx: 17, maxVisibleH2x: 64 });
    expect(BOSS_S5_VISUAL_SPEC.parts.find((p) => p.partId.endsWith('pylon_r'))!.wreckedSpriteId).toBe('v8b_s5_pylon_wreck');
    expect(BOSS_S5_VISUAL_SPEC.parts.filter((p) => p.partId.includes('_turret_')).every((p) => p.aimsAtPlayer)).toBe(true);
    // the shutter leaf fills its pocket: leaf frame width == pocket + 1
    expect(byId.get('v8b_s5_shutter_l')!.w).toBe(18);
  });

  it('sim sockets are untouched: visual parts and the generator sockets sit exactly on the sim part offsets', async () => {
    const def = BOSSES.boss_s5_cryo_carrier;
    for (const p of BOSS_S5_VISUAL_SPEC.parts) {
      const simPart = def.parts.find((q) => q.id === p.partId)!;
      expect([p.offsetX * 256, p.offsetY * 256], p.partId).toEqual([simPart.offsetXFx, simPart.offsetYFx]);
    }
    const sim = (id: string) => { const q = def.parts.find((p) => p.id === `boss_s5_cryo_carrier_${id}`)!; return [q.offsetXFx / 256, q.offsetYFx / 256]; };
    const { SOCKETS, GEO } = await import('../../tools/spritegen/units/bossS5/hull.ts');
    expect([...SOCKETS.core]).toEqual(sim('core'));
    for (const k of ['fl', 'fr', 'rl', 'rr'] as const) expect([...SOCKETS.turrets[k]]).toEqual(sim(`turret_${k}`));
    for (const k of ['l', 'r'] as const) expect([...SOCKETS.pylons[k]]).toEqual(sim(`pylon_${k}`));
    // runtime geometry mirrors the generator
    expect([GEO.trackX, GEO.trackY1, GEO.tankX, GEO.tankR]).toEqual([V8_S5_TRACK_X, V8_S5_TRACK_Y1, V8_S5_TANK_X, V8_S5_TANK_R]);
    expect(GEO.bays.map((b) => [...b])).toEqual(V8_S5_BAYS.map((b) => [...b]));
    expect(GEO.laneEnds.map((b) => [...b])).toEqual(V8_S5_LANE_ENDS.map((b) => [...b]));
    expect(GEO.stacks.map((b) => [...b])).toEqual(V8_S5_STACKS.map((b) => [...b]));
    expect([...GEO.funnel]).toEqual([...V8_S5_FUNNEL]);
    expect([...GEO.mast]).toEqual([...V8_S5_MAST]);
    // the twin tracks straddle the stage's central crevasse (x 112..158 px) at every waypoint x (129..141)
    for (const bx of [129, 135, 141]) {
      expect(bx - GEO.trackX + GEO.trackHW).toBeLessThan(112);
      expect(bx + GEO.trackX - GEO.trackHW).toBeGreaterThan(158);
    }
  });

  it('damage tables and frame counts match the generator', async () => {
    const { DAMAGE, TANK_RUPTURES } = await import('../../tools/spritegen/units/bossS5/damage.ts');
    expect(V8_S5_DAMAGE).toEqual(DAMAGE);
    expect(V8_S5_TANK_RUPTURES).toEqual(TANK_RUPTURES);
    for (const [k, n] of [['track_l', V8_S5_FRAMES.track], ['track_r', V8_S5_FRAMES.track], ['bay', V8_S5_FRAMES.bay], ['spray', V8_S5_FRAMES.spray],
      ['vapour', V8_S5_FRAMES.vapour], ['jet_e', V8_S5_FRAMES.jet], ['jet_w', V8_S5_FRAMES.jet], ['fire', V8_S5_FRAMES.fire], ['bigsoot', V8_S5_FRAMES.smoke],
      ['burst', V8_S5_FRAMES.burst], ['spark', V8_S5_FRAMES.spark], ['crack', V8_S5_FRAMES.crack], ['sink', V8_S5_FRAMES.sink]] as const) {
      expect(byId.has(`v8b_s5_${k}_${n - 1}`), `${k} ${n - 1}`).toBe(true);
      expect(byId.has(`v8b_s5_${k}_${n}`), `${k} ${n}`).toBe(false);
    }
    // bay doors cycle shut -> open -> shut, the two bays half a cycle apart
    const seq = Array.from({ length: 300 }, (_, t) => v8S5BayFrame(t, 0));
    expect(seq[0]).toBe(0);
    expect(Math.max(...seq)).toBe(3);
    expect(seq[299]).toBe(0);
    expect(v8S5BayFrame(150, 1)).toBe(0);
  });

  it('flag on: every overlay sprite exists, across entry, damage tiers, parts lost and the defeat', () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    const known = new Set([...byId.keys()]);
    const seen = new Set<string>();
    const all = BOSS_S5_VISUAL_SPEC.parts.map((p) => p.partId);
    const run = (t: number, tier: number, entry: number, wreck: number, alive: readonly string[]) => {
      const out: BossOverlaySprite[] = [];
      const st: BossOverlayState = {
        time: t + 0.5, tick: t, phaseIndex: 0, scarTier: tier, entryTicksLeft: entry, wreckAge: wreck, x: 135,
        partAlive: (id) => alive.includes(id),
      };
      v8S5Overlay(st, out);
      for (const o of out) {
        expect(known.has(o.id), o.id).toBe(true);
        expect(Number.isFinite(o.x) && Number.isFinite(o.y) && o.alpha >= 0 && o.alpha <= 1, o.id).toBe(true);
        seen.add(o.id.replace(/_(d)?\d+$/, ''));
      }
      return out;
    };
    let t = 0;
    for (; t < 120; t += 3) run(t, 0, 120 - t, -1, all);
    for (const tier of [1, 2, 3]) for (let k = 0; k < 320; k += 5, t += 5) run(t, tier, 0, -1, all.slice(tier));
    for (let k = 0; k < 60; k += 3, t += 3) run(t, 3, 0, -1, []);
    for (const age of [0, 10, 40, 70, 82, 90, 110, 130, 150]) run(t + age, 3, 0, age, []);
    for (const fam of ['v8b_s5_shadow', 'v8b_s5_track_l', 'v8b_s5_track_r', 'v8b_s5_spray', 'v8b_s5_bay', 'v8b_s5_vapour', 'v8b_s5_glow_pylon', 'v8b_s5_glow_core',
      'v8b_s5_jet_w', 'v8b_s5_jet_e', 'v8b_s5_fire', 'v8b_s5_bigfire', 'v8b_s5_smoke', 'v8b_s5_soot', 'v8b_s5_bigsoot', 'v8b_s5_burst', 'v8b_s5_spark',
      'v8b_s5_crack', 'v8b_s5_icehole', 'v8b_s5_sink', 'v8b_s5_lamp_red', 'v8b_s5_lamp_amber', 'v8b_s5_lamp_off']) {
      expect(seen.has(fam), fam).toBe(true);
    }
    for (const s of BOSS_S5_VISUAL_SPEC.scarLayers) for (const f of s.tierSprites) expect(byId.has(f), f).toBe(true);
  });
});
