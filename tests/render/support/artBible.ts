// Shared art-bible harness for the pack suites (tests/render/artBible*.test.ts): pack loading, hash pins, the pixel
// audits every pack answers to, and the boss-rig helpers. Reads committed files only; never runs a generator.
//
// Every pack suite keeps its hashes in one array literal that `pnpm freeze:art -- --pack <id>` reads and rewrites:
//   const PACKS = [{ dir: '<pack>', manifest: '<sha256>', image: '<sha256>', ...contract fields }];

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { BossOverlaySprite, BossOverlayState } from '@render/bossVisuals';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  RENDER_LAYERS,
  applyColorMatrix,
  isInForbiddenBulletBand,
  type ColorMatrix,
} from '@render/palette';
import { decodePng } from '../../../tools/gfx/png.mjs';

export const ROOT = resolve(__dirname, '../../..');

// ── Colour ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export const UNITS = JSON.parse(readFileSync(resolve(ROOT, 'assets/palettes/units.json'), 'utf8')) as Record<string, unknown>;
export const OUTLINE = (UNITS.shared as { outline: string }).outline.toLowerCase();
/** Lower-case colours of the named units.json ramps. */
export const rampSet = (...names: string[]): Set<string> => new Set(names.flatMap((n) => (UNITS[n] as string[]).map((c) => c.toLowerCase())));
/** Every colour a sprite may use: the outline and all units.json ramps. */
export const ALLOWED = new Set([OUTLINE, ...rampSet(...Object.keys(UNITS).filter((k) => Array.isArray(UNITS[k])))]);

export const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
export const pad = (n: number): string => String(n).padStart(2, '0');
export const hex = (r: number, g: number, b: number): string => `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
export const rgbOf = (c: string): [number, number, number] => {
  const n = parseInt(c.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
/** Hue in degrees, saturation and value in 0..1. */
export function hsv(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
  let h = 0;
  if (d > 0) {
    if (mx === r) h = (60 * ((g - b) / d) + 360) % 360;
    else if (mx === g) h = 60 * ((b - r) / d) + 120;
    else h = 60 * ((r - g) / d) + 240;
  }
  return [h, mx === 0 ? 0 : d / mx, mx / 255];
}

/** sRGB channel (0..255) to linear light. */
export const linear = (c: number): number => (c <= 0.04045 * 255 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
export type Lab = readonly [number, number, number];
/** OKLab of a linear-light colour, scaled x100. */
export function oklab([r, g, b]: Lab): Lab {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    100 * (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s),
    100 * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s),
    100 * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s),
  ];
}
export const labDist = (a: Lab, b: Lab): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export const AUDIT_PATHS: readonly (readonly [string, ColorMatrix | null])[] = [
  ['raw', null],
  ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
  ['high_contrast', HIGH_CONTRAST_MATRIX],
];
/** Every colour + audit path (raw, CVD modes, high contrast) that lands in the enemy-bullet band. The audit is pointwise. */
export const bandLeaks = (colours: Iterable<string>): string[] => [...colours].flatMap((c) => {
  const [r, g, b] = rgbOf(c);
  return AUDIT_PATHS.filter(([, m]) => {
    const [mr, mg, mb] = m ? applyColorMatrix(m, r, g, b) : [r, g, b];
    return isInForbiddenBulletBand(mr, mg, mb);
  }).map(([path]) => `${c} ${path}`);
});

// ── Packs ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface Entry {
  id: string; x: number; y: number; w: number; h: number; anchorX: number; anchorY: number;
  layer: string; pixelScale: number; silhouette: boolean; tags: string[];
  replaces?: string; wreckOf?: string; dir?: number; ship?: string;
}
export interface Manifest {
  version: number; generator: string; image: string; imageSha256: string;
  dirSets: { base: string; count: number; replaces: string }[]; sprites: Entry[];
}
/** The pin fields of a `PACKS` row. */
export interface PackPins { readonly dir: string; readonly manifest: string; readonly image: string }
type Rgba = [number, number, number, number];

/** One pass over a sprite's opaque pixels. V is HSV value, luma is Rec. 601 (0..255), lum is Rec. 709 (0..1). */
function audit(e: Entry, at: (x: number, y: number) => Rgba) {
  const colours = new Set<string>();
  const vs: number[] = [], lumas: number[] = [];
  let semi = 0, orphans = 0, orphans4 = 0, edge = 0, darkEdge = 0, litN = 0, litV = 0, shN = 0, shV = 0, vMin = 1, vMax = 0, lum = 0;
  let x0 = e.w, y0 = e.h, x1 = -1, y1 = -1;
  for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) {
    const [r, g, b, a] = at(x, y);
    if (!a) continue;
    if (a !== 255) semi++;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    const c = hex(r, g, b), v = Math.max(r, g, b) / 255;
    colours.add(c);
    vs.push(v);
    lumas.push(0.299 * r + 0.587 * g + 0.114 * b);
    lum += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    if (c !== OUTLINE) { vMin = Math.min(vMin, v); vMax = Math.max(vMax, v); }
    let same4 = false, same8 = false;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      if (!ox && !oy) continue;
      const q = at(x + ox, y + oy);
      if (q[3] && q[0] === r && q[1] === g && q[2] === b) { same8 = true; if (!ox || !oy) same4 = true; }
    }
    if (!same8) orphans++;
    if (!same4) orphans4++;
    const open = (dx: number, dy: number) => at(x + dx, y + dy)[3] === 0;
    const lit = open(-1, 0) || open(0, -1), shadow = open(1, 0) || open(0, 1);
    if (lit || shadow) { edge++; if (v < 0.3) darkEdge++; }
    if (lit && !shadow) { litN++; litV += v; }
    if (shadow && !lit) { shN++; shV += v; }
  }
  vs.sort((a, b) => a - b);
  lumas.sort((a, b) => a - b);
  const mean = (l: number[]) => l.reduce((s, v) => s + v, 0) / Math.max(1, l.length);
  return {
    colours, semi,
    /** Pixels with no same-coloured 8-neighbour, and with no same-coloured 4-neighbour. */
    orphans, orphans4,
    opaque: vs.length,
    vMin, vMax, medianV: vs[vs.length >> 1] ?? 0,
    meanLuma: mean(lumas), meanLum: vs.length ? lum / vs.length : 0,
    /** Share of silhouette-edge pixels darker than V 0.3 (the selective outline). */
    darkEdgeFrac: edge ? darkEdge / edge : 0,
    /** Mean V of the top/left edge minus the bottom/right edge: positive = lit from the top left. */
    litDelta: (litN ? litV / litN : 0) - (shN ? shV / shN : 0),
    bbox: [x1 - x0 + 1, y1 - y0 + 1] as const,
    box: [x0, y0, x1, y1] as const,
  };
}
export type Audit = ReturnType<typeof audit>;

function readPack(dir: string) {
  // Joined at runtime: a literal sprites path here would make every pack suite an owner of every pack (test-changed).
  const packDir = resolve(ROOT, 'assets', 'sprites', dir);
  const manifestRaw = readFileSync(resolve(packDir, 'manifest.json'));
  const manifest = { dirSets: [], ...JSON.parse(manifestRaw.toString('utf8')) } as Manifest; // no key = no sets
  const pngRaw = readFileSync(resolve(packDir, manifest.image));
  const sheet = decodePng(pngRaw);
  const byId = new Map(manifest.sprites.map((e) => [e.id, e]));
  const px = (e: Entry, x: number, y: number): Rgba => {
    if (x < 0 || y < 0 || x >= e.w || y >= e.h) return [0, 0, 0, 0];
    const i = ((e.y + y) * sheet.width + e.x + x) * 4;
    return [sheet.data[i]!, sheet.data[i + 1]!, sheet.data[i + 2]!, sheet.data[i + 3]!];
  };
  const audits = new Map<Entry, Audit>();
  const inspect = (e: Entry): Audit => {
    let st = audits.get(e);
    if (!st) audits.set(e, st = audit(e, (x, y) => px(e, x, y)));
    return st;
  };
  /** Share of the sprite's opaque pixels that satisfy `test`. */
  const share = (e: Entry, test: (r: number, g: number, b: number) => boolean): number => {
    let hit = 0, n = 0;
    for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) {
      const [r, g, b, a] = px(e, x, y);
      if (!a) continue;
      n++;
      if (test(r, g, b)) hit++;
    }
    return hit / Math.max(1, n);
  };
  return { dir, packDir, manifestRaw, manifest, pngRaw, sheet, byId, px, inspect, share };
}
export type Pack = ReturnType<typeof readPack>;
const packs = new Map<string, Pack>();
export function loadPack(dir: string): Pack {
  let p = packs.get(dir);
  if (!p) packs.set(dir, p = readPack(dir));
  return p;
}

// ── Contracts ───────────────────────────────────────────────────────────────────────────────────────────────────────

export const tagged = (...tags: string[]) => (e: Entry): boolean => tags.some((t) => e.tags.includes(t));
export const untagged = (...tags: string[]) => (e: Entry): boolean => !tagged(...tags)(e);

export function expectPins({ dir, manifest, image }: PackPins): void {
  const p = loadPack(dir);
  expect(sha(p.pngRaw), `${dir} manifest.imageSha256`).toBe(p.manifest.imageSha256);
  expect(sha(p.manifestRaw), `${dir}/manifest.json`).toBe(manifest);
  expect(sha(p.pngRaw), `${dir}/${p.manifest.image}`).toBe(image);
}

/** Manifest v1: prefixed unique ids, pixelScale 1, a render layer, integer anchors, frames inside the sheet. */
export function expectSchema({ manifest, sheet }: Pack, ...prefixes: string[]): void {
  expect(manifest.version).toBe(1);
  expect(new Set(manifest.sprites.map((e) => e.id)).size, 'duplicate ids').toBe(manifest.sprites.length);
  for (const e of manifest.sprites) {
    expect(prefixes.some((p) => e.id.startsWith(p)), e.id).toBe(true);
    expect(e.pixelScale, e.id).toBe(1);
    expect(RENDER_LAYERS as readonly string[], `${e.id} layer ${e.layer}`).toContain(e.layer);
    expect(Number.isInteger(e.anchorX) && Number.isInteger(e.anchorY), e.id).toBe(true);
    expect(e.x >= 0 && e.y >= 0 && e.x + e.w <= sheet.width && e.y + e.h <= sheet.height, e.id).toBe(true);
  }
}

/** Palette law of one sprite: units.json ramps, a colour cap, opaque pixels only, nothing in the enemy-bullet band. */
export function expectPaletteLaw(e: Entry, st: Audit, cap = 16): void {
  expect(st.colours.size, `${e.id} colour count`).toBeLessThanOrEqual(cap);
  expect([...st.colours].filter((c) => !ALLOWED.has(c)), `${e.id} colours outside units.json`).toEqual([]);
  expect(st.semi, `${e.id} semi-alpha`).toBe(0);
  expect(bandLeaks(st.colours), `${e.id} bullet band`).toEqual([]);
}

/** All frames exist and share one size and anchor (and so can be swapped without a jump). */
export function expectOneFrame({ byId }: Pack, ids: readonly string[]): void {
  const shape = (id: string) => {
    const e = byId.get(id);
    expect(e, id).toBeDefined();
    return `${e!.w}x${e!.h}:${e!.anchorX},${e!.anchorY}`;
  };
  expect(new Set(ids.map(shape)).size, `${ids[0]}.. size and anchor`).toBe(1);
}
/** `<base>_d00`.. of a direction set, and `<base>0`.. of an animation loop. */
export const dirIds = (base: string, count: number): string[] => Array.from({ length: count }, (_, d) => `${base}_d${pad(d)}`);
export const loopIds = (base: string, count: number): string[] => Array.from({ length: count }, (_, k) => `${base}${k}`);

/** Every legacy id the pack takes over, sorted. */
export const replacedIds = ({ manifest }: Pack): string[] =>
  [...new Set([...manifest.sprites, ...manifest.dirSets].flatMap((e) => e.replaces ?? []))].sort();

// ── Boss packs ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** Contract of one boss pack. Defaults cover the common machine; a field states where a boss differs. */
export interface BossRow extends PackPins {
  readonly prefix: string;
  /** Machine sprites with their own closed outline, held to the edge rules. */
  readonly structure: (e: Entry) => boolean;
  /** Sprites allowed `bigCap` colours (default 32) instead of 16. Default: `hull`, `wreck` and scar overlays. */
  readonly big?: (e: Entry) => boolean;
  readonly bigCap?: number;
  /** Groups that share one 32-colour budget (null = none). Default: everything but fx and hulks. */
  readonly budget?: (e: Entry) => string | null;
  /** Least V range between the darkest recess and the brightest plate, and the sprites (without prefix) held to it. */
  readonly span?: readonly [number, readonly string[] | ((e: Entry) => boolean)];
  /** Greatest dark-edge fraction (default 0.9), and the sprites excused from it (default: hulks, scorched on purpose). */
  readonly rimMax?: number;
  readonly rimExempt?: (e: Entry) => boolean;
  /** Least top-left light on sprites of 20x20 px and more (default 0.05), and the sprites excused from it. */
  readonly litMin?: number;
  readonly litExempt?: (e: Entry) => boolean;
  /** Structure sprites thinner than this skip the edge fractions (default 0). */
  readonly rimMinPx?: number;
  readonly layer?: string;
}

/** Registers the shared contract of each boss pack: schema, palette law, value range, edges and light, hash pins. */
export function describeBossPacks(rows: readonly BossRow[]): void {
  describe.each(rows)('$dir art bible', (row) => {
    const pack = loadPack(row.dir);
    const { manifest, byId, inspect } = pack;
    const isBig = row.big ?? ((e: Entry) => e.id === `${row.prefix}hull` || e.id === `${row.prefix}wreck` || e.tags.includes('scar'));
    const budget = row.budget ?? ((e: Entry) => (tagged('fx', 'hulk')(e) ? null : 'machine'));
    const structure = manifest.sprites.filter(row.structure);

    it('manifest schema v1, pixelScale 1, id prefix, valid layers, anchors and bounds, no wreckOf aliasing', () => {
      expectSchema(pack, row.prefix);
      for (const e of manifest.sprites) {
        expect(e.wreckOf, e.id).toBeUndefined();
        if (row.layer) expect(e.layer, e.id).toBe(row.layer);
      }
    });

    it('palette: units.json ramps only, colour caps per sprite and per machine, opaque only, 5-path bullet-band audit', () => {
      const groups = new Map<string, Set<string>>();
      for (const e of manifest.sprites) {
        const st = inspect(e);
        expectPaletteLaw(e, st, isBig(e) ? row.bigCap ?? 32 : 16);
        const key = budget(e);
        if (key === null) continue;
        if (!groups.has(key)) groups.set(key, new Set());
        for (const c of st.colours) groups.get(key)!.add(c);
      }
      expect(groups.size).toBeGreaterThan(0);
      for (const [key, set] of groups) expect(set.size, `${key} colour count (structure + damage)`).toBeLessThanOrEqual(32);
    });

    it('structure sprites: no orphans, selective outline, top-left light', () => {
      expect(structure.length).toBeGreaterThan(0);
      for (const e of structure) {
        const st = inspect(e);
        expect(st.orphans, `${e.id} orphans`).toBe(0);
        if (Math.min(e.w, e.h) < (row.rimMinPx ?? 0)) continue;
        expect(st.darkEdgeFrac, `${e.id} dark-edge frac`).toBeGreaterThanOrEqual(0.3);
        if (!(row.rimExempt ?? tagged('hulk'))(e)) expect(st.darkEdgeFrac, `${e.id} dark-edge frac`).toBeLessThanOrEqual(row.rimMax ?? 0.9);
        if (e.w >= 20 && e.h >= 20 && !row.litExempt?.(e)) expect(st.litDelta, `${e.id} top-left lit contrast`).toBeGreaterThan(row.litMin ?? 0.05);
      }
    });

    if (row.span) {
      const [min, of] = row.span;
      it(`value structure: >= ${min} V between the darkest recess and the brightest lit plate`, () => {
        const held = typeof of === 'function' ? manifest.sprites.filter(of) : of.map((id) => byId.get(row.prefix + id)!);
        expect(held.length).toBeGreaterThan(0);
        for (const e of held) {
          const st = inspect(e);
          expect(st.vMax - st.vMin, e.id).toBeGreaterThanOrEqual(min);
        }
      });
    }

    it('matches pinned manifest and sheet SHA-256 hashes', () => expectPins(row));
  });
}

interface SimPart { readonly id: string; readonly offsetXFx: number; readonly offsetYFx: number }
/** Visual parts sit exactly on the sim part offsets, at `unit` sim units per pixel. */
export function expectPartsOnSim(def: { readonly parts: readonly SimPart[] }, parts: readonly { partId: string; offsetX: number; offsetY: number }[], unit = 256): void {
  expect(parts.length).toBeGreaterThan(0);
  for (const p of parts) {
    const sim = def.parts.find((q) => q.id === p.partId)!;
    expect([p.offsetX * unit, p.offsetY * unit], p.partId).toEqual([sim.offsetXFx, sim.offsetYFx]);
  }
}
/** A sim part's offset in pixels, by id. */
export const simOffset = (def: { readonly parts: readonly SimPart[] }, unit = 256) => (id: string): [number, number] => {
  const q = def.parts.find((p) => p.id === id)!;
  return [q.offsetXFx / unit, q.offsetYFx / unit];
};

interface OverlayExceptions {
  /** Legacy ids the overlay may draw although the pack maps them from another sprite. */
  readonly known?: ReadonlySet<string>;
  /** Shadow sprites packed without a silhouette. */
  readonly flat?: RegExp;
}
/** Overlay output is drawable: sprites from this pack, finite positions, alpha 0..1, a silhouette behind every shadow. */
export function expectOverlay({ byId, manifest }: Pack, out: readonly BossOverlaySprite[], { known, flat }: OverlayExceptions = {}): void {
  for (const o of out) {
    const e = byId.get(o.id) ?? (known?.has(o.id) ? manifest.sprites.find((s) => s.replaces === o.id) : undefined);
    expect(e, o.id).toBeDefined();
    expect(Number.isFinite(o.x) && Number.isFinite(o.y) && o.alpha >= 0 && o.alpha <= 1, o.id).toBe(true);
    if (o.layer === 'shadow' && !flat?.test(o.id)) expect(e?.silhouette, `${o.id} shadow needs a silhouette`).toBe(true);
  }
}

/** `[phaseIndex, scarTier, entryTicksLeft, wreckAge, parts alive]` */
export type OverlayCase = readonly [number, number, number, number, readonly string[]];
/** Runs a boss overlay for 480 ticks per case, checks everything it draws, and returns the sprite ids it used. */
export function sweepOverlay(
  pack: Pack,
  overlay: (st: BossOverlayState, out: BossOverlaySprite[]) => void,
  cases: readonly OverlayCase[],
  { step = 7, state, ...except }: OverlayExceptions & { step?: number; state?: (t: number, alive: readonly string[]) => Partial<BossOverlayState> } = {},
): Set<string> {
  const seen = new Set<string>();
  for (const [phaseIndex, scarTier, entryTicksLeft, wreckAge, alive] of cases) {
    for (let t = 0; t < 480; t += step) {
      const out: BossOverlaySprite[] = [];
      overlay({
        time: t + 0.5, tick: t, phaseIndex, scarTier, entryTicksLeft, wreckAge, x: 135,
        partAlive: (id) => alive.includes(id), ...state?.(t, alive),
      }, out);
      expectOverlay(pack, out, except);
      for (const o of out) seen.add(o.id);
    }
  }
  return seen;
}
/** Each family was drawn: the exact sprite, or a numbered / directional frame of it. */
export function expectFamilies(seen: ReadonlySet<string>, families: readonly string[]): void {
  const ids = [...seen];
  for (const fam of families) {
    const frame = new RegExp(`^${fam}(?:_[dr]?\\d+)?$`);
    expect(ids.some((id) => frame.test(id)), fam).toBe(true);
  }
}
