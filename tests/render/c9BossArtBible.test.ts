// v0.8 art-bible + asset-hash QA gate for the Classic Stage 9 boss pack (`assets/sprites/c9-boss/`, task b9):
// the hovercraft trio `boss_c9_hovercraft_trio`. Never runs a generator; reads the committed PNG, manifest and ramps,
// and checks the render-only rig in src/render/bossVisualsClassic/c9HovercraftTrio.ts against them and the sim.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLASSIC_BOSSES } from '@content/classic/classicBosses';
import type { BossOverlaySprite, BossOverlayState, BossPartPose } from '@render/bossVisuals';
import {
  BOSS_C9_VISUAL_SPEC,
  V8_C9_CMD_DAMAGE,
  V8_C9_CMD_FANS,
  V8_C9_ESC_DAMAGE,
  V8_C9_ESC_FANS,
  V8_C9_ESC_TURRET,
  V8_C9_FRAMES,
  V8_C9_SPIN_TICKS,
  resetV8C9OverlayMemo,
  v8C9EscortTier,
  v8C9Overlay,
} from '@render/bossVisualsClassic/c9HovercraftTrio';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  RENDER_LAYERS,
  applyColorMatrix,
  isInForbiddenBulletBand,
  type ColorMatrix,
} from '@render/palette';
import { CLASSIC_C9_BOSS_SPRITE_IDS } from '@render/sprites/bakery/classic/c9HovercraftTrio';
import { resolveV8Mapping } from '@render/sprites/v8Packs';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const PACK_DIR = resolve(ROOT, 'assets/sprites/c9-boss');

/** Pinned SHA-256 hashes of the committed c9-boss pack (update deliberately when the art changes). */
const PINNED = {
  manifest: '0731c9a5b045d1709dedf14040ab1891ee115e844819a607c536dd336c164426',
  image: '1b1fc4b67c8a18e2c4b6ed96c8fb69f762838513916f003bee2f5dcfde86103b',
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

/** Track L machine sprites (the boss structure itself), as opposed to overlays, FX and the core. */
const STRUCTURE = manifest.sprites.filter((e) => !['fx', 'scar', 'core', 'fan', 'spin', 'hulk', 'wreck', 'shutter'].some((t) => e.tags.includes(t)) && !e.id.includes('eturret'));
const CRAFT = ['v8b_c9_hull', 'v8b_c9_escort_a', 'v8b_c9_escort_g'];

describe('v0.8 art bible: Stage 9 boss pack (assets/sprites/c9-boss)', () => {
  it('manifest schema v1, pixelScale 1, v8b_c9_ prefix, valid layers, anchors & bounds, no wreckOf aliasing', () => {
    expect(manifest.version).toBe(1);
    const ids = new Set<string>();
    for (const e of manifest.sprites) {
      expect(e.id.startsWith('v8b_c9_'), e.id).toBe(true);
      expect(ids.has(e.id), `duplicate ${e.id}`).toBe(false);
      ids.add(e.id);
      expect(e.pixelScale).toBe(1);
      expect(RENDER_LAYERS as readonly string[]).toContain(e.layer);
      expect(Number.isInteger(e.anchorX) && Number.isInteger(e.anchorY), e.id).toBe(true);
      expect(e.x >= 0 && e.y >= 0 && e.x + e.w <= sheet.width && e.y + e.h <= sheet.height, e.id).toBe(true);
      expect(e.wreckOf, e.id).toBeUndefined();
    }
  });

  it('replaces all 18 legacy Stage 9 boss sprites; the deck guns resolve through one 16-direction set', () => {
    const replaced = new Set([...manifest.sprites.map((e) => e.replaces), ...manifest.dirSets.map((d) => d.replaces)].filter(Boolean));
    for (const legacy of CLASSIC_C9_BOSS_SPRITE_IDS) expect(replaced.has(legacy), `replaces ${legacy}`).toBe(true);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_c9_gun', count: 16, replaces: 'boss_c9_gun_l' },
      { base: 'v8b_c9_gun', count: 16, replaces: 'boss_c9_gun_r' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_c9_hull')).toBe('v8b_c9_hull');
    expect(mapping.aliases.get('boss_c9_escort_l')).toBe('v8b_c9_escort_a');
    expect(mapping.aliases.get('boss_c9_escort_r')).toBe('v8b_c9_escort_g');
    expect(mapping.aliases.get('boss_c9_hulk_split')).toBe('v8b_c9_wreck');
    expect(mapping.aliases.get('boss_c9_gun_l')).toBe('v8b_c9_gun_d08');
    expect(mapping.dirSets.get('boss_c9_gun_r')).toEqual({ base: 'v8b_c9_gun', count: 16 });
    for (const fam of ['v8b_c9_gun', 'v8b_c9_eturret_a', 'v8b_c9_eturret_g']) {
      const sizes = new Set<string>();
      for (let d = 0; d < 16; d++) {
        const f = byId.get(`${fam}_d${String(d).padStart(2, '0')}`)!;
        sizes.add(`${f.w}x${f.h}:${f.anchorX},${f.anchorY}`);
      }
      expect(sizes.size, fam).toBe(1);
    }
    for (const k of ['a', 'g']) for (let r = 0; r < V8_C9_FRAMES.spin; r++) expect(byId.has(`v8b_c9_spin_${k}_r${String(r).padStart(2, '0')}`)).toBe(true);
  });

  it('three craft of one family, each identifiable: command dominates, escorts share a silhouette, dark hulls', () => {
    const c = inspect(byId.get('v8b_c9_hull')!), a = inspect(byId.get('v8b_c9_escort_a')!), g = inspect(byId.get('v8b_c9_escort_g')!);
    expect(c.bbox[0]).toBeGreaterThanOrEqual(90);
    expect(c.bbox[1]).toBeGreaterThanOrEqual(115);
    expect(a.bbox).toEqual(g.bbox);
    expect(a.bbox[0]).toBeGreaterThanOrEqual(60);
    // no white or pale-grey hulls on white snow: mean luminance stays dark
    for (const s of [c, a, g]) expect(s.meanLum).toBeLessThan(0.42);
    // each craft carries its own signal colour (red / amber / green), and not the others'
    const has = (st: typeof c, ramp: string) => (UNITS[ramp] as string[]).some((h) => st.colours.has(h.toLowerCase()));
    expect(has(c, 'livery_red') && !has(c, 'scout_amber') && !has(c, 'pickup_emerald')).toBe(true);
    expect(has(a, 'scout_amber') && !has(a, 'livery_red') && !has(a, 'pickup_emerald')).toBe(true);
    expect(has(g, 'pickup_emerald') && !has(g, 'livery_red') && !has(g, 'scout_amber')).toBe(true);
  });

  it('palette: units.json ramps only, <= 32 colours per craft, parts <= 16, opaque pixels only', () => {
    for (const e of manifest.sprites) {
      const st = inspect(e);
      const strays = [...st.colours].filter((c) => !ALLOWED.has(c));
      expect(strays, `${e.id} colours outside units.json`).toEqual([]);
      expect(st.semi, `${e.id} semi-alpha`).toBe(0);
      const big = CRAFT.includes(e.id) || ['scar', 'hulk', 'spin'].some((t) => e.tags.includes(t)) || e.id === 'v8b_c9_wreck';
      expect(st.colours.size, `${e.id} colour count`).toBeLessThanOrEqual(big ? 32 : 16);
    }
    // per craft: hull + its damage overlays + its spin frames + its wreck stay within one 32-colour budget
    for (const [hull, prefix] of [['v8b_c9_escort_a', 'v8b_c9_edmg_a'], ['v8b_c9_escort_g', 'v8b_c9_edmg_g'], ['v8b_c9_hull', 'v8b_c9_dmg']] as const) {
      const set = new Set<string>();
      for (const e of manifest.sprites) if (e.id === hull || e.id.startsWith(prefix)) for (const c of inspect(e).colours) set.add(c);
      expect(set.size, `${hull} craft colours`).toBeLessThanOrEqual(32);
    }
  });

  it('value structure: >= 0.5 V between the darkest recess and the brightest lit rim on every craft and the guns', () => {
    for (const id of [...CRAFT, 'v8b_c9_gun_d08', 'v8b_c9_wreck']) {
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
    expect(sha(manifestRaw), 'c9-boss/manifest.json').toBe(PINNED.manifest);
    expect(sha(pngRaw), 'c9-boss/sheet.png').toBe(PINNED.image);
  });
});

describe('boss_c9_hovercraft_trio v0.8 rig (render-only, behind ?v8art=1)', () => {
  beforeEach(() => resetV8C9OverlayMemo());
  afterEach(() => vi.unstubAllGlobals());

  it('flag off: legacy spec data, no overlay, split hulk', () => {
    expect(BOSS_C9_VISUAL_SPEC.overlay).toBeUndefined();
    expect(BOSS_C9_VISUAL_SPEC.hulkWhole).toBe(false);
    expect(BOSS_C9_VISUAL_SPEC.animatedLayers).toHaveLength(6);
    expect(BOSS_C9_VISUAL_SPEC.animatedLayers[0]!.frames).toEqual(['boss_c9_wake_0', 'boss_c9_wake_1']);
    expect(BOSS_C9_VISUAL_SPEC.scarLayers).toHaveLength(2);
    expect(BOSS_C9_VISUAL_SPEC.shadowParts.map((s) => s.spriteId)).toEqual(['boss_c9_hull', 'boss_c9_escort_l', 'boss_c9_escort_r']);
    expect(BOSS_C9_VISUAL_SPEC.cores[0]!.coreLightRgb).toEqual([1.0, 0.68, 0.2]);
  });

  it('flag on: hovercraft data (shadows, cushions and plume via the overlay, one full-size scar layer, whole hulk)', () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    expect(BOSS_C9_VISUAL_SPEC.overlay).toBe(v8C9Overlay);
    expect(BOSS_C9_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(BOSS_C9_VISUAL_SPEC.animatedLayers).toEqual([]);
    expect(BOSS_C9_VISUAL_SPEC.shadowParts).toEqual([]);
    expect(BOSS_C9_VISUAL_SPEC.scarLayers).toEqual([{ tierSprites: ['v8b_c9_dmg_1', 'v8b_c9_dmg_2', 'v8b_c9_dmg_3'], offsetX: 0, offsetY: 0 }]);
  });

  it('sim sockets are untouched: visual parts and the generator sockets sit exactly on the sim part offsets', async () => {
    const def = CLASSIC_BOSSES.boss_c9_hovercraft_trio;
    const unit = def.parts.find((q) => q.id === 'boss_c9_hovercraft_trio_gun_r')!.offsetXFx / 22;
    for (const p of BOSS_C9_VISUAL_SPEC.parts) {
      const simPart = def.parts.find((q) => q.id === p.partId)!;
      expect([p.offsetX * unit, p.offsetY * unit], p.partId).toEqual([simPart.offsetXFx, simPart.offsetYFx]);
    }
    const sim = (id: string) => { const q = def.parts.find((p) => p.id === `boss_c9_hovercraft_trio_${id}`)!; return [q.offsetXFx / unit, q.offsetYFx / unit]; };
    const { SOCKETS, CMD, ESC } = await import('../../tools/spritegen/units/bossC9/craft.ts');
    expect([...SOCKETS.core]).toEqual(sim('core'));
    expect(SOCKETS.guns.map((g) => [...g])).toEqual([sim('gun_l'), sim('gun_r')]);
    expect(SOCKETS.escorts.map((g) => [...g])).toEqual([sim('escort_l'), sim('escort_r')]);
    expect(CMD.fans.map((f) => [...f])).toEqual(V8_C9_CMD_FANS.map((f) => [...f]));
    expect(ESC.fans.map((f) => [...f])).toEqual(V8_C9_ESC_FANS.map((f) => [...f]));
    expect([...ESC.turret]).toEqual([...V8_C9_ESC_TURRET]);
  });

  it('damage spots and frame counts match the generator', async () => {
    const { CMD_DAMAGE, ESC_DAMAGE } = await import('../../tools/spritegen/units/bossC9/damage.ts');
    expect(V8_C9_CMD_DAMAGE).toEqual(CMD_DAMAGE);
    expect(V8_C9_ESC_DAMAGE).toEqual(ESC_DAMAGE);
    for (const [k, n] of [['fan', V8_C9_FRAMES.fan], ['efan', V8_C9_FRAMES.fan], ['cushion_cmd', V8_C9_FRAMES.cushion], ['ripple_esc', V8_C9_FRAMES.ripple], ['snow', V8_C9_FRAMES.snow], ['crash', V8_C9_FRAMES.crash]] as const) {
      expect(byId.has(`v8b_c9_${k}_${n - 1}`), `${k} ${n - 1}`).toBe(true);
      expect(byId.has(`v8b_c9_${k}_${n}`), `${k} ${n}`).toBe(false);
    }
    expect([v8C9EscortTier(168_000, 168_000), v8C9EscortTier(100_000, 168_000), v8C9EscortTier(50_000, 168_000), v8C9EscortTier(10_000, 168_000)]).toEqual([0, 1, 2, 3]);
  });

  it('flag on: every overlay sprite exists, across entry, per-craft damage, an escort spin-out/crash and the defeat', () => {
    vi.stubGlobal('location', { search: '?v8art=1' });
    const known = new Set([...byId.keys()]);
    const L = 'boss_c9_hovercraft_trio_escort_l', R = 'boss_c9_hovercraft_trio_escort_r';
    const G = ['boss_c9_hovercraft_trio_gun_l', 'boss_c9_hovercraft_trio_gun_r'];
    const seen = new Set<string>();
    let escortHp = 168_000;
    const run = (t: number, tier: number, entry: number, wreck: number, alive: readonly string[]) => {
      const out: BossOverlaySprite[] = [];
      const st: BossOverlayState = {
        time: t + 0.5, tick: t, phaseIndex: 0, scarTier: tier, entryTicksLeft: entry, wreckAge: wreck, x: 135, y: 100,
        partAlive: (id) => alive.includes(id),
        partPose: (id: string, o: BossPartPose) => { if (!alive.includes(id)) return false; o.dx = id === L ? -80 : 76; o.dy = 20; o.hpSub = escortHp; return true; },
      };
      v8C9Overlay(st, out);
      for (const o of out) {
        expect(known.has(o.id), o.id).toBe(true);
        expect(Number.isFinite(o.x) && Number.isFinite(o.y) && o.alpha >= 0 && o.alpha <= 1, o.id).toBe(true);
        seen.add(o.id.replace(/_(d|r)?\d+$/, ''));
      }
      return out;
    };
    let t = 0;
    for (; t < 100; t += 3) run(t, 0, 100 - t, -1, [L, R, ...G]);
    for (const hp of [168_000, 100_000, 50_000, 10_000]) { escortHp = hp; for (let k = 0; k < 60; k += 3, t += 3) run(t, 1, 0, -1, [L, R, ...G]); }
    // the port escort goes down: it spins out, then crashes and burns as a wreck
    let spun = false, crashed = false;
    for (let k = 0; k < 200; k += 2, t += 2) {
      const out = run(t, 2, 0, -1, [R, ...G]);
      if (out.some((o) => o.id.startsWith('v8b_c9_spin_a_') && o.layer === 'top')) spun = true;
      if (k > V8_C9_SPIN_TICKS && out.some((o) => (o.id as string) === 'v8b_c9_ewreck_a')) crashed = true;
    }
    expect(spun && crashed).toBe(true);
    for (let k = 0; k < 60; k += 3, t += 3) run(t, 3, 0, -1, []);
    for (const age of [0, 10, 40, 82, 90, 120, 150]) run(t + age, 3, 0, age, []);
    for (const fam of ['v8b_c9_shadow_cmd', 'v8b_c9_shadow_esc', 'v8b_c9_cushion_cmd', 'v8b_c9_cushion_esc', 'v8b_c9_ripple_cmd', 'v8b_c9_ripple_esc', 'v8b_c9_snow', 'v8b_c9_fan', 'v8b_c9_fan_dead', 'v8b_c9_efan', 'v8b_c9_efan_dead', 'v8b_c9_eturret_a', 'v8b_c9_eturret_g', 'v8b_c9_edmg_a', 'v8b_c9_fire', 'v8b_c9_bigfire', 'v8b_c9_soot', 'v8b_c9_bigsoot', 'v8b_c9_smoke', 'v8b_c9_crash', 'v8b_c9_scar_esc', 'v8b_c9_scar_cmd', 'v8b_c9_lamp_red', 'v8b_c9_glow_core']) {
      expect(seen.has(fam), fam).toBe(true);
    }
    for (const s of BOSS_C9_VISUAL_SPEC.scarLayers) for (const f of s.tierSprites) expect(byId.has(f), f).toBe(true);
  });
});
