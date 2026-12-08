// v0.8 art-bible + asset-hash QA gate for the Classic Stage 1 mini-boss pack (`assets/sprites/c1-boss/`, task b1):
// the heavy desert siege tank `enemy_classic_heavy_tank`. Never runs a generator; reads the committed PNG, manifest and
// ramps, and checks the render-only overlay in src/render/bossVisualsClassic/c1MiniBoss.ts against them.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { ENEMIES } from '@content/enemies';
import {
  V8_C1_DAMAGE_SPOTS,
  V8_C1_ENEMY_ID,
  V8_C1_HULL_SHADOW,
  v8C1Overlay,
  v8C1Reset,
  v8C1Tier,
  type V8C1Sprite,
} from '@render/bossVisualsClassic/c1MiniBoss';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  RENDER_LAYERS,
  applyColorMatrix,
  isInForbiddenBulletBand,
  type ColorMatrix,
} from '@render/palette';
import { CLASSIC_S1_MINIBOSS_SPRITE_IDS } from '@render/sprites/bakery/classic/c1MiniBoss';
import { V8_UNIT_RIGS, resolveV8Mapping } from '@render/sprites/v8Packs';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const PACK_DIR = resolve(ROOT, 'assets/sprites/c1-boss');

/** Pinned SHA-256 hashes of the committed c1-boss pack (update deliberately when the art changes). */
const PINNED = {
  manifest: '13b6a54c534d0e758c8eea0b235585efb537d1da291f08f1dbe94bd4fb923184',
  image: 'f38c511033133ffd6f2af54990f8d60a3d3bbbcd45e2721610f5e019ae517e9c',
} as const;

interface Entry {
  id: string; x: number; y: number; w: number; h: number; anchorX: number; anchorY: number; layer: string;
  pixelScale: number; silhouette: boolean; tags: string[]; replaces?: string; wreckOf?: string; dir?: number;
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
const pad = (n: number) => String(n).padStart(2, '0');

function px(e: Entry, x: number, y: number): [number, number, number, number] {
  if (x < 0 || y < 0 || x >= e.w || y >= e.h) return [0, 0, 0, 0];
  const i = ((e.y + y) * sheet.width + e.x + x) * 4;
  return [sheet.data[i]!, sheet.data[i + 1]!, sheet.data[i + 2]!, sheet.data[i + 3]!];
}

function inspect(e: Entry) {
  const colours = new Set<string>();
  let semi = 0, orphans = 0, edge = 0, darkEdge = 0, litN = 0, litV = 0, shN = 0, shV = 0, vMin = 1, vMax = 0;
  let x0 = e.w, y0 = e.h, x1 = -1, y1 = -1;
  for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) {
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
    if (hex(r, g, b) !== OUTLINE) { vMin = Math.min(vMin, v); vMax = Math.max(vMax, v); }
    if (lit || sh) { edge++; if (v < 0.3) darkEdge++; }
    if (lit && !sh) { litN++; litV += v; }
    if (sh && !lit) { shN++; shV += v; }
  }
  return {
    colours, semi, orphans, vMin, vMax,
    darkEdgeFrac: edge ? darkEdge / edge : 0,
    litDelta: (litN ? litV / litN : 0) - (shN ? shV / shN : 0),
    bbox: [x1 - x0 + 1, y1 - y0 + 1] as const,
  };
}

/** Track L machine sprites, as opposed to change-only overlays (treads, damage) and code-painted FX. */
const STRUCTURE = manifest.sprites.filter((e) => !['fx', 'scar', 'treads'].some((t) => e.tags.includes(t)));

describe('v0.8 art bible: Stage 1 mini-boss pack (assets/sprites/c1-boss)', () => {
  it('manifest schema v1, pixelScale 1, v8b_c1_ prefix, valid layers, integer anchors, bounds, no wreckOf aliasing', () => {
    expect(manifest.version).toBe(1);
    const ids = new Set<string>();
    for (const e of manifest.sprites) {
      expect(e.id.startsWith('v8b_c1_'), e.id).toBe(true);
      expect(ids.has(e.id), `duplicate ${e.id}`).toBe(false);
      ids.add(e.id);
      expect(e.pixelScale).toBe(1);
      expect(RENDER_LAYERS as readonly string[]).toContain(e.layer);
      expect(Number.isInteger(e.anchorX) && Number.isInteger(e.anchorY), e.id).toBe(true);
      expect(e.x >= 0 && e.y >= 0 && e.x + e.w <= sheet.width && e.y + e.h <= sheet.height, e.id).toBe(true);
      expect(e.wreckOf, e.id).toBeUndefined();
    }
  });

  it('replaces both legacy Stage 1 mini-boss sprites; turret, damaged turret and gun are full 16-direction sets', () => {
    const replaced = new Set(manifest.sprites.map((e) => e.replaces).filter(Boolean));
    for (const legacy of CLASSIC_S1_MINIBOSS_SPRITE_IDS) expect(replaced.has(legacy), `replaces ${legacy}`).toBe(true);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_c1_turret', count: 16, replaces: 'v8b_c1_turret' },
      { base: 'v8b_c1_turretx', count: 16, replaces: 'v8b_c1_turretx' },
      { base: 'v8b_c1_gun', count: 16, replaces: 'v8b_c1_gun' },
    ]);
    const mapping = resolveV8Mapping([manifest], (id) => id === V8_C1_ENEMY_ID);
    expect(mapping.aliases.get('enemy_classic_heavy_tank')).toBe('v8b_c1_hull');
    expect(mapping.aliases.get('enemy_classic_heavy_tank_husk')).toBe('v8b_c1_wreck');
    expect(mapping.dirSets.has('enemy_classic_heavy_tank')).toBe(false); // the hull never turns
    for (const base of ['v8b_c1_turret', 'v8b_c1_turretx', 'v8b_c1_gun']) {
      for (let d = 0; d < 16; d++) expect(byId.get(`${base}_d${pad(d)}`)?.dir, `${base}_d${pad(d)}`).toBe(d);
    }
  });

  it('turret pivot = unit centre = bullet origin: the south gun runs straight down from the anchor, the north gun up', () => {
    const south = byId.get('v8b_c1_gun_d08')!;
    expect(south.anchorX).toBeGreaterThanOrEqual(0);
    expect(south.anchorX).toBeLessThan(south.w);
    expect(south.anchorY).toBeLessThan(0); // the gun starts past the mantlet, below the pivot
    expect(south.h - south.anchorY).toBeGreaterThanOrEqual(56); // muzzle >= 56 px in front of the centre
    const north = byId.get('v8b_c1_gun_d00')!;
    expect(north.anchorY).toBeGreaterThanOrEqual(north.h); // pointing up, the whole gun is above the pivot
    const turret = byId.get('v8b_c1_turret_d08')!;
    expect(Math.abs(turret.anchorX - turret.w / 2)).toBeLessThanOrEqual(2);
  });

  it('size: imposing over a 18 px hitbox, yet clearly smaller than the Stage 2 gantry fortress', () => {
    const hull = inspect(byId.get('v8b_c1_hull')!);
    expect(hull.bbox[0]).toBeGreaterThanOrEqual(70);
    expect(hull.bbox[0]).toBeLessThanOrEqual(90);
    expect(hull.bbox[1]).toBeGreaterThanOrEqual(90);
    const s2 = JSON.parse(readFileSync(resolve(ROOT, 'assets/sprites/s2-boss/manifest.json'), 'utf8')) as Manifest;
    const s2Hull = s2.sprites.find((e) => e.id === 'v8b_c2_hull')!;
    expect(hull.bbox[0] * hull.bbox[1]).toBeLessThan(0.5 * s2Hull.w * s2Hull.h);
    // the sim is untouched: one 18 px hitbox; the curtain (main gun) and aimed pair (coaxial) both fire from the centre
    const def = ENEMIES.enemy_classic_heavy_tank;
    expect(def.hitboxRadiusFx).toBe(4_608);
    expect(def.attacks.map((a) => a.pattern)).toEqual(['curtain', 'aimed']);
  });

  it('palette: units.json ramps only, <= 32 colours across the machine, hull/wreck/overlays <= 24, parts <= 16, opaque only', () => {
    const all = new Set<string>();
    for (const e of manifest.sprites) {
      const st = inspect(e);
      if (!e.tags.includes('fx')) for (const c of st.colours) all.add(c);
      expect([...st.colours].filter((c) => !ALLOWED.has(c)), `${e.id} colours outside units.json`).toEqual([]);
      expect(st.semi, `${e.id} semi-alpha`).toBe(0);
      const big = ['hull', 'hulk', 'scar', 'treads'].some((t) => e.tags.includes(t));
      expect(st.colours.size, `${e.id} colour count`).toBeLessThanOrEqual(big ? 24 : 16);
    }
    expect(all.size, 'machine colour count (structure + damage)').toBeLessThanOrEqual(32);
  });

  it('structure: no orphans, selective outline, top-left light, and a strong value range (>= 0.45 V)', () => {
    for (const e of STRUCTURE) {
      const st = inspect(e);
      expect(st.orphans, `${e.id} orphans`).toBe(0);
      if (e.w < 20 || e.h < 20) continue; // the gun seen end-on is a few px wide
      expect(st.darkEdgeFrac, `${e.id} dark-edge frac`).toBeGreaterThanOrEqual(0.3);
      if (!e.tags.includes('hulk')) expect(st.darkEdgeFrac, `${e.id} dark-edge frac`).toBeLessThanOrEqual(0.9);
      expect(st.litDelta, `${e.id} top-left lit contrast`).toBeGreaterThan(0.05);
      if (!e.tags.includes('gun')) expect(st.vMax - st.vMin, `${e.id} value range`).toBeGreaterThanOrEqual(0.45);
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
    expect(sha(manifestRaw), 'c1-boss/manifest.json').toBe(PINNED.manifest);
    expect(sha(pngRaw), 'c1-boss/sheet.png').toBe(PINNED.image);
  });
});

describe('enemy_classic_heavy_tank v0.8 overlay (render-only, behind ?v8art=1)', () => {
  beforeEach(() => v8C1Reset());

  it('rig: long hard hull shadow; damage spots match the generator table; HP tiers', async () => {
    expect(V8_UNIT_RIGS.enemy_classic_heavy_tank?.shadow).toEqual(V8_C1_HULL_SHADOW);
    const { DAMAGE_SPOTS } = await import('../../tools/spritegen/units/bossC1/fx.ts');
    expect(V8_C1_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
    expect([1, 0.69, 0.39, 0.14].map(v8C1Tier)).toEqual([0, 1, 2, 3]);
  });

  it('every overlay sprite exists in the pack, across aim, fire events, tread phases and damage tiers', () => {
    const seen = new Set<string>();
    let uid = 1;
    for (const hp of [1, 0.6, 0.3, 0.1]) {
      uid++;
      let timers = [30, 64];
      for (let t = 0; t < 300; t++) {
        // count the sim timers down and reset them like the sim does when an attack fires
        timers = timers.map((v, i) => (v <= 1 ? (i === 0 ? 80 : 24) : v - 1));
        const out: V8C1Sprite[] = [];
        v8C1Overlay({ uid, time: t + 0.5, hpFrac: hp, attackTimers: timers, aimRotation: (t / 40) % (Math.PI * 2) - Math.PI, groundY: t * 0.7 }, out);
        for (const o of out) {
          expect(byId.has(o.id), o.id).toBe(true);
          expect(Number.isFinite(o.x) && Number.isFinite(o.y), o.id).toBe(true);
          seen.add(o.id.replace(/_d?\d+$/, ''));
        }
      }
    }
    for (const fam of ['v8b_c1_tread', 'v8b_c1_dmg', 'v8b_c1_gun', 'v8b_c1_turret', 'v8b_c1_turretx', 'v8b_c1_muzzle', 'v8b_c1_coax', 'v8b_c1_smoke', 'v8b_c1_soot', 'v8b_c1_fire', 'v8b_c1_dust', 'v8b_c1_spark', 'v8b_c1_lamp_red_on']) {
      expect(seen.has(fam), fam).toBe(true);
    }
  });

  it('the turret slews toward the pilot instead of snapping, and the gun recoils on a main-gun shot', () => {
    const frameOf = (out: V8C1Sprite[]) => out.find((o) => o.layer === 'top' && o.id.startsWith('v8b_c1_turret_d'))!.id;
    const gun = (out: V8C1Sprite[]) => out.find((o) => o.layer === 'top' && o.id.startsWith('v8b_c1_gun_d'))!;
    let out: V8C1Sprite[] = [];
    v8C1Overlay({ uid: 7, time: 0, hpFrac: 1, attackTimers: [40, 20], aimRotation: 0, groundY: 0 }, out);
    expect(frameOf(out)).toBe('v8b_c1_turret_d08');
    out = [];
    v8C1Overlay({ uid: 7, time: 1, hpFrac: 1, attackTimers: [39, 19], aimRotation: -Math.PI / 2, groundY: 0 }, out);
    expect(frameOf(out)).toBe('v8b_c1_turret_d08'); // one tick later it has barely moved
    for (let t = 2; t < 40; t++) { out = []; v8C1Overlay({ uid: 7, time: t, hpFrac: 1, attackTimers: [40 - t, 20], aimRotation: -Math.PI / 2, groundY: 0 }, out); }
    expect(frameOf(out)).toBe('v8b_c1_turret_d04'); // ...and settles east
    expect(gun(out).x).toBe(0);
    out = [];
    v8C1Overlay({ uid: 7, time: 40, hpFrac: 1, attackTimers: [80, 20], aimRotation: -Math.PI / 2, groundY: 0 }, out); // timer reset = shot
    expect(gun(out).x).toBeLessThan(0); // pointing east, it kicks back west
    expect(out.some((o) => o.id.startsWith('v8b_c1_muzzle_'))).toBe(true);
  });
});
