// v0.8 art-bible + asset-hash QA gate for the Classic Stage 7 boss pack (`assets/sprites/c7-boss/`, task b7): the
// bomber trio `boss_c7_bomber_trio`. Never runs a generator; reads the committed PNG, manifest and ramps, and checks
// the render-only rig in src/render/bossVisualsClassic/c7BomberTrio.ts against them and against the sim definition.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLASSIC_BOSSES } from '@content/classic/classicBosses';
import type { BossOverlayPartInfo, BossOverlaySprite, BossOverlayState } from '@render/bossVisuals';
import {
  BOSS_C7_VISUAL_SPEC,
  V8_C7_AIR_SHADOW,
  V8_C7_BANK_ROLL_DEG,
  V8_C7_DEAD_ENGINES,
  V8_C7_DORSAL,
  V8_C7_ENGINES,
  V8_C7_FALL_ANGLES,
  V8_C7_FALL_SCALES,
  V8_C7_ROLL_Z,
  V8_C7_TAIL,
  V8_C7_TAIL_DIRS,
  V8_C7_TIP,
  V8_C7_WING_SCALE,
  v8C7Overlay,
} from '@render/bossVisualsClassic/c7BomberTrio';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  ENEMY_BULLET,
  RENDER_LAYERS,
  applyColorMatrix,
  isInForbiddenBulletBand,
  type ColorMatrix,
} from '@render/palette';
import { resolveV8Mapping } from '@render/sprites/v8Packs';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');
const PACK_DIR = resolve(ROOT, 'assets/sprites/c7-boss');

/** Pinned SHA-256 hashes of the committed c7-boss pack (update deliberately when the art changes). */
const PINNED = {
  manifest: '4b919cd29a24850092887de4241444e0b794a12f8238611fe0d229401ceeccda',
  image: 'a2f52cdca26eb5d22ae04af0902c1b69b916430ab530dfe2a2dcc441b9a260ca',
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
  ship?: string;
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

/** CIE Lab (D65) for the bullet-separation check. */
function lab(r: number, g: number, b: number): [number, number, number] {
  const f = (c: number) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const [R, G, B] = [f(r), f(g), f(b)];
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B, Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const k = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * k(Y) - 16, 500 * (k(X) - k(Y)), 200 * (k(Y) - k(Z))];
}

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
      if (hex(r, g, b) !== OUTLINE) { vMin = Math.min(vMin, v); vMax = Math.max(vMax, v); }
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

const SHIPS = ['lead', 'wl', 'wr'] as const;
const BANKS = ['bm1', 'b0', 'bp1'] as const;
const shipFrames = (s: string) => manifest.sprites.filter((e) => e.tags.includes('ship') && e.ship === s);
/** Track L machine sprites at full health (damage frames carry deliberate pits and holes). */
const STRUCTURE = manifest.sprites.filter((e) =>
  (e.tags.includes('ship') && !e.tags.includes('damage')) || ['turret', 'core', 'fall', 'piece'].some((t) => e.tags.includes(t)));

describe('v0.8 art bible: Stage 7 boss pack (assets/sprites/c7-boss)', () => {
  it('manifest schema v1, pixelScale 1, v8b_c7_ prefix, air layer, anchors & bounds, no wreckOf aliasing', () => {
    expect(manifest.version).toBe(1);
    const ids = new Set<string>();
    for (const e of manifest.sprites) {
      expect(e.id.startsWith('v8b_c7_'), e.id).toBe(true);
      expect(ids.has(e.id), `duplicate ${e.id}`).toBe(false);
      ids.add(e.id);
      expect(e.pixelScale).toBe(1);
      expect(RENDER_LAYERS as readonly string[]).toContain(e.layer);
      expect(e.layer).toBe('L3_AirUnits');
      expect(Number.isInteger(e.anchorX) && Number.isInteger(e.anchorY), e.id).toBe(true);
      expect(e.x >= 0 && e.y >= 0 && e.x + e.w <= sheet.width && e.y + e.h <= sheet.height, e.id).toBe(true);
      expect(e.wreckOf, e.id).toBeUndefined();
    }
  });

  it('replaces all 20 legacy Stage 7 boss sprites; the glove turrets resolve through one 9-direction set', () => {
    const replaced = new Set([...manifest.sprites.map((e) => e.replaces), ...manifest.dirSets.map((d) => d.replaces)].filter(Boolean));
    expect([...replaced].sort()).toEqual([
      'boss_c7_core_bay', 'boss_c7_core_exposed', 'boss_c7_core_locked', 'boss_c7_hulk_split',
      'boss_c7_hull', 'boss_c7_hull_scar_1', 'boss_c7_hull_scar_2', 'boss_c7_hull_scar_3',
      'boss_c7_shutter_left', 'boss_c7_shutter_right', 'boss_c7_thruster_0', 'boss_c7_thruster_1',
      'boss_c7_thruster_2', 'boss_c7_thruster_3', 'boss_c7_turret_l', 'boss_c7_turret_r',
      'boss_c7_turret_wreck', 'boss_c7_turret_wreck_1', 'boss_c7_wing_l', 'boss_c7_wing_r',
    ]);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_c7_turret', count: 9, replaces: 'boss_c7_turret_l' },
      { base: 'v8b_c7_turret', count: 9, replaces: 'boss_c7_turret_r' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_c7_hull')).toBe('v8b_c7_lead_t0_b0');
    expect(mapping.aliases.get('boss_c7_wing_l')).toBe('v8b_c7_wl_t0_b0');
    expect(mapping.aliases.get('boss_c7_wing_r')).toBe('v8b_c7_wr_t0_b0');
    expect(mapping.aliases.get('boss_c7_turret_l')).toBe('v8b_c7_turret_d04');
    expect(mapping.dirSets.get('boss_c7_turret_r')).toEqual({ base: 'v8b_c7_turret', count: 9 });
    for (const fam of ['v8b_c7_turret', 'v8b_c7_dorsal', 'v8b_c7_dorsal_s']) {
      const sizes = new Set<string>();
      for (let d = 0; d < 9; d++) {
        const f = byId.get(`${fam}_d${String(d).padStart(2, '0')}`)!;
        sizes.add(`${f.w}x${f.h}:${f.anchorX},${f.anchorY}`);
      }
      expect(sizes.size, fam).toBe(1);
    }
    for (let d = 0; d < V8_C7_TAIL_DIRS; d++) expect(byId.has(`v8b_c7_tail_d0${d}`) && byId.has(`v8b_c7_tail_s_d0${d}`)).toBe(true);
  });

  it('every ship has 3 bank frames x 4 damage tiers on one frame size and anchor, plus its break-up frames', () => {
    for (const s of SHIPS) {
      const sizes = new Set<string>();
      for (let t = 0; t < 4; t++) for (const b of BANKS) {
        const e = byId.get(`v8b_c7_${s}_t${t}_${b}`);
        expect(e, `${s} t${t} ${b}`).toBeDefined();
        expect(e!.silhouette, `${s} t${t} ${b} silhouette (hit flash, ground shadow)`).toBe(true);
        sizes.add(`${e!.w}x${e!.h}:${e!.anchorX},${e!.anchorY}`);
      }
      expect(sizes.size, s).toBe(1);
      expect(shipFrames(s)).toHaveLength(12);
      for (let k = 0; k < V8_C7_FALL_SCALES; k++) for (let a = 0; a < V8_C7_FALL_ANGLES; a++) expect(byId.has(`v8b_c7_${s}_fall_s${k}_a${a}`), `${s} fall s${k} a${a}`).toBe(true);
      for (let a = 0; a < V8_C7_FALL_ANGLES; a++) expect(byId.has(`v8b_c7_${s}_piece_l_a${a}`)).toBe(true);
    }
    for (let a = 0; a < V8_C7_FALL_ANGLES; a++) expect(byId.has(`v8b_c7_lead_piece_r_a${a}`)).toBe(true);
  });

  it('scale: the lead spans >= 92 px and >= 100 px nose to tail; wingmen are ~0.54 of it and clear the 76 px sim spacing; banking narrows the span', () => {
    const lead = inspect(byId.get('v8b_c7_lead_t0_b0')!);
    expect(lead.bbox[0]).toBeGreaterThanOrEqual(92);
    expect(lead.bbox[1]).toBeGreaterThanOrEqual(100);
    for (const s of ['wl', 'wr'] as const) {
      const w = inspect(byId.get(`v8b_c7_${s}_t0_b0`)!);
      expect(w.bbox[0] / lead.bbox[0]).toBeGreaterThan(0.5);
      expect(w.bbox[0] / lead.bbox[0]).toBeLessThan(0.6);
      // Zero wing-on-wing overlap at the sim's minimum 76 px center-to-center spacing
      expect((lead.bbox[0] + w.bbox[0]) / 2, `${s} clears lead wing`).toBeLessThanOrEqual(76);
      expect(inspect(byId.get(`v8b_c7_${s}_t0_bp1`)!).bbox[0]).toBeLessThan(w.bbox[0]);
    }
  });

  it('slim core hatch: all three core states fit within the 19 px lead fuselage and shutters stay inside the bay across all 24 opening ticks', () => {
    const colSpan = (e: Entry): [number, number] => {
      let minX = e.w;
      let maxX = -1;
      for (let y = 0; y < e.h; y++) {
        for (let x = 0; x < e.w; x++) {
          if (px(e, x, y)[3] >= 128) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
          }
        }
      }
      return [minX, maxX];
    };
    const bay = byId.get('v8b_c7_core_bay')!;
    const [bayMin, bayMax] = colSpan(bay);
    const bayRelMin = bayMin - bay.anchorX; // -9
    const bayRelMax = bayMax - bay.anchorX; // +9
    for (const st of ['locked', 'bay', 'exposed'] as const) {
      const e = byId.get(`v8b_c7_core_${st}`)!;
      const info = inspect(e);
      expect(info.bbox[0], `v8b_c7_core_${st} opaque width <= 19 px`).toBeLessThanOrEqual(19);
    }
    const leftEntry = byId.get('v8b_c7_shutter_l')!;
    const rightEntry = byId.get('v8b_c7_shutter_r')!;
    for (const [side, e] of [['l', leftEntry], ['r', rightEntry]] as const) {
      const info = inspect(e);
      expect(info.bbox[0], `v8b_c7_shutter_${side} opaque width <= 9 px`).toBeLessThanOrEqual(9);
      expect(e.w, `v8b_c7_shutter_${side} frame width <= 9 px`).toBeLessThanOrEqual(9);
      expect(info.orphans, `v8b_c7_shutter_${side} orphans`).toBe(0);
    }
    // Mirror renderer.ts:5258-5293 shutter crop & placement across all 24 opening ticks (openT = k/24)
    const shutterSpec = BOSS_C7_VISUAL_SPEC.cores[0]!.shutter!;
    for (let k = 0; k <= 24; k++) {
      const openT = k / 24;
      const leftVisW = Math.max(1, Math.round(leftEntry.w * (1 - openT * shutterSpec.retractFactor)));
      const leftSrcStart = leftEntry.w - leftVisW;
      const leftCenter2x = Math.round((-shutterSpec.pocketHalfWPx + leftVisW / 2) * 2);
      const leftEdge2x = leftCenter2x - leftVisW;
      for (let x = 0; x < leftVisW; x++) {
        let colOpaque = false;
        for (let y = 0; y < leftEntry.h; y++) if (px(leftEntry, leftSrcStart + x, y)[3] >= 128) colOpaque = true;
        if (!colOpaque) continue;
        const col = Math.floor((leftEdge2x + x * 2) / 2);
        expect(col, `left shutter tick ${k}`).toBeGreaterThanOrEqual(bayRelMin);
        expect(col, `left shutter tick ${k}`).toBeLessThanOrEqual(bayRelMax);
      }

      const rightVisW = Math.max(1, Math.round(rightEntry.w * (1 - openT * shutterSpec.retractFactor)));
      const rightCenter2x = Math.round((shutterSpec.pocketHalfWPx - rightVisW / 2) * 2);
      const rightEdge2x = rightCenter2x - rightVisW;
      for (let x = 0; x < rightVisW; x++) {
        let colOpaque = false;
        for (let y = 0; y < rightEntry.h; y++) if (px(rightEntry, x, y)[3] >= 128) colOpaque = true;
        if (!colOpaque) continue;
        const col = Math.floor((rightEdge2x + x * 2) / 2);
        expect(col, `right shutter tick ${k}`).toBeGreaterThanOrEqual(bayRelMin);
        expect(col, `right shutter tick ${k}`).toBeLessThanOrEqual(bayRelMax);
      }
    }
  });

  it('damage tiers really change the airframe: tier 2+ tears holes through the wings (transparent pixels)', () => {
    for (const s of SHIPS) {
      let prev = -1;
      for (let t = 0; t < 4; t++) {
        const e = byId.get(`v8b_c7_${s}_t${t}_b0`)!;
        let opaque = 0;
        for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) if (px(e, x, y)[3]) opaque++;
        if (t >= 2) expect(opaque, `${s} t${t} holes`).toBeLessThan(prev);
        prev = opaque;
      }
    }
  });

  it('palette: units.json ramps only, <= 32 colours per ship (all its frames), parts <= 16, opaque pixels only', () => {
    for (const e of manifest.sprites) {
      const st = inspect(e);
      const strays = [...st.colours].filter((c) => !ALLOWED.has(c));
      expect(strays, `${e.id} colours outside units.json`).toEqual([]);
      expect(st.semi, `${e.id} semi-alpha`).toBe(0);
      const big = ['ship', 'fall', 'piece'].some((t) => e.tags.includes(t));
      expect(st.colours.size, `${e.id} colour count`).toBeLessThanOrEqual(big ? 32 : 16);
    }
    for (const s of SHIPS) {
      const ship = new Set<string>();
      for (const e of shipFrames(s)) for (const c of inspect(e).colours) ship.add(c);
      expect(ship.size, `${s} colour count across bank and damage frames`).toBeLessThanOrEqual(32);
    }
  });

  it('value structure: >= 0.45 V between the darkest recess and the brightest lit plate on every airframe', () => {
    for (const e of manifest.sprites.filter((q) => q.tags.includes('ship') || q.id === 'v8b_c7_turret_d04')) {
      const st = inspect(e);
      expect(st.vMax - st.vMin, e.id).toBeGreaterThanOrEqual(0.45);
    }
  });

  it('structure sprites: no orphans, selective outline and top-left light', () => {
    for (const e of STRUCTURE) {
      const st = inspect(e);
      expect(st.orphans, `${e.id} orphans`).toBe(0);
      expect(st.darkEdgeFrac, `${e.id} dark-edge frac`).toBeGreaterThanOrEqual(0.3);
      expect(st.darkEdgeFrac, `${e.id} dark-edge frac`).toBeLessThanOrEqual(0.9);
      if (e.w >= 40 && e.h >= 40 && e.tags.includes('ship')) expect(st.litDelta, `${e.id} top-left lit contrast`).toBeGreaterThan(0.05);
    }
  });

  it('enemy bullets stay separated: every airframe colour is >= 40 ΔE from the magenta bullet body', () => {
    const body = lab((ENEMY_BULLET.body >> 16) & 255, (ENEMY_BULLET.body >> 8) & 255, ENEMY_BULLET.body & 255);
    const machine = new Set<string>();
    for (const e of manifest.sprites) if (['ship', 'fall', 'piece', 'turret', 'core', 'gunner'].some((t) => e.tags.includes(t))) for (const c of inspect(e).colours) machine.add(c);
    for (const c of machine) {
      const n = parseInt(c.slice(1), 16);
      const l = lab((n >> 16) & 255, (n >> 8) & 255, n & 255);
      expect(Math.hypot(l[0] - body[0], l[1] - body[1], l[2] - body[2]), c).toBeGreaterThanOrEqual(40);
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
    expect(sha(manifestRaw), 'c7-boss/manifest.json').toBe(PINNED.manifest);
    expect(sha(pngRaw), 'c7-boss/sheet.png').toBe(PINNED.image);
  });
});

const WL = 'boss_c7_bomber_trio_wing_l';
const WR = 'boss_c7_bomber_trio_wing_r';
const TL = 'boss_c7_bomber_trio_turret_l';
const TR = 'boss_c7_bomber_trio_turret_r';

describe('boss_c7_bomber_trio v0.8 rig (render-only, behind ?v8art=1)', () => {
  afterEach(() => vi.unstubAllGlobals());


  it('flag on: airframes through the overlay, an empty hull slot, a blank whole hulk, part-drawn wingmen', () => {
    expect(BOSS_C7_VISUAL_SPEC.overlay).toBe(v8C7Overlay);
    expect(BOSS_C7_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(byId.has(BOSS_C7_VISUAL_SPEC.hullSpriteId)).toBe(false);
    expect(byId.get(BOSS_C7_VISUAL_SPEC.splitHulkSpriteId)).toMatchObject({ w: 1, h: 1 });
    expect(BOSS_C7_VISUAL_SPEC.animatedLayers).toEqual([]);
    expect(BOSS_C7_VISUAL_SPEC.scarLayers).toEqual([]);
    expect(BOSS_C7_VISUAL_SPEC.shadowParts).toEqual([]);
    const [wl, wr, tl, tr] = BOSS_C7_VISUAL_SPEC.parts;
    expect(byId.has(wl!.liveSpriteId) && byId.has(wr!.liveSpriteId)).toBe(true);
    expect([tl!.liveSpriteId, tr!.liveSpriteId]).toEqual(['boss_c7_turret_l', 'boss_c7_turret_r']);
    expect(BOSS_C7_VISUAL_SPEC.parts.every((p) => p.hideWhenWrecked)).toBe(true);
  });

  it('sim sockets are untouched: visual parts and the generator sockets sit exactly on the sim part offsets', async () => {
    const def = CLASSIC_BOSSES.boss_c7_bomber_trio;
    const unit = def.parts.find((q) => q.id === TR)!.offsetXFx / 24;
    {
      for (const p of BOSS_C7_VISUAL_SPEC.parts) {
        const simPart = def.parts.find((q) => q.id === p.partId)!;
        expect([p.offsetX * unit, p.offsetY * unit], p.partId).toEqual([simPart.offsetXFx, simPart.offsetYFx]);
      }
      const core = BOSS_C7_VISUAL_SPEC.cores[0]!;
      const simCore = def.parts.find((q) => q.id === core.corePartId)!;
      expect([core.offsetX * unit, core.offsetY * unit]).toEqual([simCore.offsetXFx, simCore.offsetYFx]);
    }
    const { LEAD_SOCKETS } = await import('../../tools/spritegen/units/bossC7/airframe.ts');
    const sim = (id: string) => { const q = def.parts.find((p) => p.id === id)!; return [q.offsetXFx / unit, q.offsetYFx / unit]; };
    expect([...LEAD_SOCKETS.core]).toEqual(sim('boss_c7_bomber_trio_core'));
    expect(LEAD_SOCKETS.turrets.map((t) => [...t])).toEqual([sim(TL), sim(TR)]);
    const { SHIP_AT } = await import('../../tools/spritegen/buildC7Boss.ts');
    expect([...SHIP_AT.wl]).toEqual(sim(WL));
    expect([...SHIP_AT.wr]).toEqual(sim(WR));
  });

  it('rig constants match the generator', async () => {
    const af = await import('../../tools/spritegen/units/bossC7/airframe.ts');
    const dm = await import('../../tools/spritegen/units/bossC7/damage.ts');
    const bd = await import('../../tools/spritegen/buildC7Boss.ts');
    expect(V8_C7_WING_SCALE).toBe(af.WING_SCALE);
    expect(V8_C7_ROLL_Z).toBe(af.ROLL_Z);
    for (const s of SHIPS) expect((V8_C7_BANK_ROLL_DEG[s] * Math.PI) / 180).toBeCloseTo(af.BANK_ROLL[s], 9);
    expect(V8_C7_ENGINES).toEqual(af.ENGINES.map(([x, f]) => [x, f]));
    expect(V8_C7_DEAD_ENGINES).toEqual(dm.DEAD_ENGINES);
    expect(V8_C7_DORSAL).toEqual(af.DORSAL_TURRET);
    expect([...V8_C7_TAIL]).toEqual([...af.TAIL_TURRET]);
    expect([...V8_C7_TIP]).toEqual([...af.TIP]);
    expect([...V8_C7_AIR_SHADOW]).toEqual([...bd.AIR_SHADOW]);
    expect(V8_C7_FALL_ANGLES).toBe(bd.FALL_ANGLES);
    expect(V8_C7_FALL_SCALES).toBe(bd.FALL_SCALES.length);
    expect(V8_C7_TAIL_DIRS).toBe(bd.TAIL_DIRS);
  });

  it('flag on: every overlay sprite exists in the pack across the fight, a wingman break-up and the defeat', () => {
    const known = new Set([...byId.keys()]);
    const seen = new Set<string>();
    const frames = new Set<string>();
    const run = (from: number, to: number, o: { tier: number; entry?: number; wreck?: (t: number) => number; alive: (t: number) => readonly string[]; hp?: number; vx?: number }) => {
      for (let t = from; t < to; t += 1) {
        const alive = o.alive(t);
        const wreckAge = o.wreck ? o.wreck(t) : -1;
        const info = (id: string): BossOverlayPartInfo | null => {
          if (wreckAge >= 0 || !alive.includes(id)) return null;
          const side = id === WL ? -1 : 1;
          const f = 0.5 - 0.5 * Math.cos((t / 240) * Math.PI * 2 + (side > 0 ? Math.PI : 0));
          return { dx: side * (76 + 12 * f), dy: -22 + 16 * f, hpFrac: o.hp ?? 1 };
        };
        const out: BossOverlaySprite[] = [];
        const st: BossOverlayState = {
          time: t + 0.5, tick: t, phaseIndex: 0, scarTier: o.tier, entryTicksLeft: o.entry ?? 0, wreckAge, x: 135,
          partAlive: (id) => wreckAge < 0 && alive.includes(id),
          partInfo: info,
          bossVx: () => o.vx ?? 0.45 * Math.sin(t / 40),
          setPartFrame: (partId, frame) => {
            if (partId === WL || partId === WR) {
              expect(known.has(frame), frame).toBe(true);
              frames.add(frame);
            }
          },
        };
        v8C7Overlay(st, out);
        for (const q of out) {
          expect(known.has(q.id), q.id).toBe(true);
          expect(Number.isFinite(q.x) && Number.isFinite(q.y) && q.alpha >= 0 && q.alpha <= 1, q.id).toBe(true);
          seen.add(q.id.replace(/_(d0)?\d+$/, ''));
        }
      }
    };
    const all = [WL, WR, TL, TR];
    run(0, 120, { tier: 0, entry: 100, alive: () => all });
    run(120, 400, { tier: 1, alive: () => all, hp: 0.4 });
    // the port wingman is shot down at t 420 and falls; the starboard turret goes at t 470
    run(400, 600, { tier: 2, alive: (t) => (t < 420 ? all : t < 470 ? [WR, TL, TR] : [WR, TL]), hp: 0.2 });
    run(600, 800, { tier: 3, alive: () => [], vx: -0.4 });
    run(800, 1000, { tier: 3, alive: () => [], wreck: (t) => t - 800 });
    for (const fam of [
      'v8b_c7_lead_t0_b0', 'v8b_c7_lead_t3_bm1', 'v8b_c7_wl_t2', 'v8b_c7_wr_t3', 'v8b_c7_prop', 'v8b_c7_prop_s', 'v8b_c7_prop_stop',
      'v8b_c7_dorsal', 'v8b_c7_dorsal_s', 'v8b_c7_tail', 'v8b_c7_tail_s', 'v8b_c7_lamp_red_on', 'v8b_c7_lamp_green_on',
      'v8b_c7_bigsoot', 'v8b_c7_fire', 'v8b_c7_bigfire', 'v8b_c7_glove_wreck', 'v8b_c7_wl_fall_s0_a', 'v8b_c7_wl_fall_s2_a',
      'v8b_c7_wl_piece_l_a', 'v8b_c7_wr_fall_s1_a', 'v8b_c7_lead_fall_s0_a', 'v8b_c7_lead_piece_r_a', 'v8b_c7_shard_0', 'v8b_c7_glow_core',
    ]) {
      expect(seen.has(fam) || [...seen].some((s) => s.startsWith(fam)), fam).toBe(true);
    }
    // wingman frames handed to the renderer's part pass follow bank and damage
    expect([...frames].sort().join(" ")).toMatch(/_bp1.*_bm1|_bm1.*_bp1/);
    expect([...frames].some((f) => f.includes('_t3_'))).toBe(true);
  });
});
