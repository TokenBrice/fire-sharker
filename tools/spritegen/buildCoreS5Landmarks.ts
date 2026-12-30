#!/usr/bin/env node
// Core Sector 5 ("Frostbound Perimeter") Track L decorative landmark pack (task t5).
// Run: `node tools/spritegen/buildCoreS5Landmarks.ts [--preview <dir>]`
// Writes `assets/sprites/core_s5-landmarks/{landmarks.png,manifest.json}` (schema v1, top-left anchored,
// pixelScale: 1, silhouette: false, unified 45-deg lower-right hard cast shadow in #0b0d1a alpha 150).
// Every sprite uses <= 16 opaque colours, zero forbidden bullet-band pixels, zero hazard yellow, and
// reads clearly as passive arctic terrain architecture (never mimicking destructible enemies).

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, scaleNearest } from '../gfx/png.mjs';
import { LANDMARK_SHADOW_ALPHA, LANDMARK_SHADOW_RGB } from '../artgen/landmarkShadow.mjs';
import { box, ngon, prism, rect, type Mesh, type P2 } from './mesh.ts';
import { render, type Decal, type Frame, type RenderSpec } from './render.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, { values: ['--preview'] });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT_DIR = resolve(ROOT, 'assets/sprites/core_s5-landmarks');
const PREFIX = 'v8p_lm_cs5_';
const GENERATOR = 'tools/spritegen/buildCoreS5Landmarks.ts v1 (Track L)';

const SHADOW_RGBA: readonly [number, number, number, number] = [
  LANDMARK_SHADOW_RGB[0],
  LANDMARK_SHADOW_RGB[1],
  LANDMARK_SHADOW_RGB[2],
  LANDMARK_SHADOW_ALPHA,
];

/** Warm amber beacon glow pixels stamped cleanly after quantisation (matches core_s5 palette AM2/AM3/AM4). */
const AMBER_RING: readonly [number, number, number] = [0xc8, 0x68, 0x1c];
const AMBER_MID: readonly [number, number, number] = [0xe0, 0x88, 0x26];
const AMBER_CORE: readonly [number, number, number] = [0xe6, 0xb2, 0x5e];

interface BeaconStamp {
  /** Frame-space pixel offset relative to (spec.ax, spec.ay). */
  readonly dx: number;
  readonly dy: number;
  readonly size: 'small' | 'large';
}

interface LandmarkDef {
  readonly type: string;
  readonly spec: RenderSpec;
  readonly shadowDx: number;
  readonly shadowDy: number;
  readonly beacons?: readonly BeaconStamp[];
  readonly build: () => { mesh: Mesh; decals?: Decal[] };
}

function rotate2(pts: readonly P2[], rad: number): P2[] {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return pts.map(([x, y]) => [x * c - y * s, x * s + y * c]);
}

function translate2(pts: readonly P2[], dx: number, dy: number): P2[] {
  return pts.map(([x, y]) => [x + dx, y + dy]);
}

function hsvOf(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? 60 * (((g - b) / d) % 6) : mx === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  return [(h + 360) % 360, mx ? d / mx : 0, mx / 255];
}

/** 1. Arctic navigation beacon mast — dark slate base plinth, steel lattice tower, glowing warm amber beacon head. */
function buildBeaconMast(): { mesh: Mesh; decals: Decal[] } {
  const mesh: Mesh = [
    // Heavy octagonal dark-slate foundation plinth anchored in snow
    ...prism(ngon(0, 5, 10.5, 9.0, 8, Math.PI / 8), 0, 5.0, { mat: 'citadel_iron', topScale: 0.9 }),
    // Generator battery box on east flank
    ...box(5.0, 1.5, 11.5, 8.5, 4.5, 9.5, { mat: 'navy_grey', topScale: 0.9 }),
    // Tapered steel lattice mast shaft rising tall above the plinth
    ...prism(rect(-5.0, 0.0, 5.0, 8.0), 5.0, 26.0, { mat: 'steel', topScale: 0.44 }),
    // Mid-mast cross-arm yard with twin side stays
    ...box(-9.0, 2.2, 9.0, 5.0, 18.0, 21.0, { mat: 'navy_grey', topScale: 0.9 }),
    // Dark-iron lantern collar gallery
    ...prism(ngon(0, 4.0, 5.2, 5.2, 8), 26.0, 29.0, { mat: 'citadel_iron', topScale: 0.95 }),
    // Prominent warm amber beacon lantern housing (open bright top)
    ...prism(ngon(0, 4.0, 4.0, 4.0, 8), 29.0, 35.5, { mat: 'livery_orange', topScale: 0.88, bias: 1 }),
  ];
  return { mesh, decals: [] };
}

/** 2. Polar weather station — dark slate platform, frosted geodesic radome, instrument cabin, anemometer & amber lamp. */
function buildWeatherStation(): { mesh: Mesh; decals: Decal[] } {
  const mesh: Mesh = [
    // Raised dark-slate steel skid deck (strong dark base on snow)
    ...box(-14, -10, 14, 11, 0, 4, { mat: 'citadel_iron', topScale: 0.96 }),
    // Main polar instrument cabin (west half)
    ...box(-12, -8, 1, 8, 4, 12.5, { mat: 'navy_hull', topScale: 0.94 }),
    // Frosted roof snow strip along NW windward ridge
    ...box(-11.5, -7.5, -2.5, 1.0, 12.5, 14.0, { mat: 'cryo_frost', topScale: 0.9 }),
    // Geodesic barometer dome on east deck (dark collar + glacier-blue/ivory dome)
    ...prism(ngon(7.5, 0.5, 6.4, 6.4, 10), 4, 9.5, { mat: 'navy_grey', topScale: 0.94 }),
    ...prism(ngon(7.5, 0.5, 5.6, 5.6, 10), 9.5, 16.5, { mat: 'cryo_frost', topScale: 0.68 }),
    // Slender wind-vane / anemometer mast on cabin NW corner
    ...prism(rect(-10, -7, -7, -4), 12.5, 24.0, { mat: 'steel', topScale: 0.55 }),
    ...box(-12.5, -6.2, -4.5, -4.8, 22.0, 23.8, { mat: 'steel' }),
    // Warm amber entry beacon hood on south doorway
    ...box(-8.5, 7.2, -2.0, 10.6, 4.0, 10.0, { mat: 'rust', topScale: 0.92 }),
  ];
  return { mesh, decals: [] };
}

/** 3. Half-buried dark-slate fortification ruin — cracked concrete walls, collapsed interior pit, deep snow drift, amber marker. */
function buildBuriedRuin(): { mesh: Mesh; decals: Decal[] } {
  const driftPoly: P2[] = [[-15, -9], [3, -11], [9, -3], [-2, 5], [-14, 3]];
  const mesh: Mesh = [
    // Sunken dark ruin floor slab (cracked interior shadow basin)
    ...box(-13, -9, 14, 11, 0, 2.5, { mat: 'dark_metal', topScale: 0.98 }),
    // Intact heavy dark-slate north-east parapet wall (angular broken L-shape)
    ...box(-2, -10, 14, -4, 2.5, 11.5, { mat: 'citadel_iron', topScale: 0.88 }),
    ...box(8, -10, 14, 10, 2.5, 10.5, { mat: 'citadel_iron', topScale: 0.88 }),
    // Broken south-west wall stub (shorter, stepped)
    ...box(-13, 4, 2, 10.5, 2.5, 8.5, { mat: 'navy_grey', topScale: 0.86 }),
    // Collapsed concrete rubble blocks inside the courtyard
    ...prism(rotate2(rect(-4, -3, 4, 3), 0.35), 2.5, 6.0, { mat: 'navy_grey', topScale: 0.82 }),
    ...prism(translate2(rotate2(rect(-3, -2, 3, 2), -0.5), 4, 4), 2.5, 5.2, { mat: 'citadel_iron', topScale: 0.8 }),
    // Heavy wind-packed snow drift burying the NW corner over the broken walls
    ...prism(driftPoly, 2.5, 8.8, { mat: 'cryo_frost', topScale: 0.65, topShift: [-2, -2] }),
    // Solitary intact amber perimeter marker post on SE corner
    ...box(9.5, 4.5, 13.8, 9.0, 10.5, 15.0, { mat: 'livery_orange', topScale: 0.88 }),
  ];
  return { mesh, decals: [] };
}

/** 4. Ice-locked arctic trawler wreck — heeled rust-and-navy hull trapped in jagged glacier-blue pressure ice, zero guns. */
function buildIceWreck(): { mesh: Mesh; decals: Decal[] } {
  const hullPts = rotate2([
    [0, -17], [6, -11], [7.5, -2], [7, 11], [4.5, 15], [-4.5, 15], [-7, 11], [-7.5, -2], [-6, -11],
  ], -0.28);
  const deckPts = rotate2([
    [0, -13], [4.5, -8], [5.5, 9], [3.5, 12], [-3.5, 12], [-5.5, 9], [-4.5, -8],
  ], -0.28);
  const cabinPts = rotate2(rect(-4.5, 2, 4.5, 10), -0.28);
  const iceA: P2[] = [[-13, -6], [-6, -11], [-3, -2], [-6, 8], [-12, 4]];
  const iceB: P2[] = [[5, -8], [13, -3], [11, 8], [4, 11], [3, 1]];
  const mesh: Mesh = [
    // Jagged glacier-blue pressure-ice floe ridges gripping both sides of the hull
    ...prism(iceA, 0, 5.5, { mat: 'cryo_frost', topScale: 0.72 }),
    ...prism(iceB, 0, 5.0, { mat: 'cryo_frost', topScale: 0.7 }),
    // Dark-navy & weathered rust hull listing in the ice
    ...prism(hullPts, 1, 6.5, { mat: 'navy_hull', topScale: 0.92 }),
    // Weathered rust gunwale & bow plates
    ...prism(deckPts, 6.5, 8.2, { mat: 'rust', topScale: 0.94 }),
    // Collapsed cargo hatch recess midship
    ...prism(rotate2(rect(-3.2, -6, 3.2, 0), -0.28), 8.2, 9.2, { mat: 'dark_metal', topScale: 0.9 }),
    // Frosted aft wheelhouse cabin + broken funnel
    ...prism(cabinPts, 8.2, 14.5, { mat: 'navy_grey', topScale: 0.88 }),
    ...prism(translate2(rotate2(rect(-3.5, 2.5, 1.5, 6.5), -0.28), 0, 0), 14.5, 16.0, { mat: 'cryo_frost', topScale: 0.82 }),
    ...prism(ngon(2, 6, 2.2, 2.2, 8), 14.5, 19.5, { mat: 'citadel_iron', topScale: 0.8 }),
  ];
  return { mesh, decals: [] };
}

/** 5. Parked arctic supply sledges — two dark-steel cargo sleds on runners loaded with tarped crates & amber fuel drums. */
function buildSupplySledge(): { mesh: Mesh; decals: Decal[] } {
  const sled = (ox: number, oy: number, ang: number): Mesh => {
    const r = (pts: P2[]) => translate2(rotate2(pts, ang), ox, oy);
    return [
      ...prism(r(rect(-6.5, -10, -4.5, 10)), 0, 2.2, { mat: 'citadel_iron' }),
      ...prism(r(rect(4.5, -10, 6.5, 10)), 0, 2.2, { mat: 'citadel_iron' }),
      ...prism(r(rect(-6.5, -8.5, 6.5, 8.5)), 2.2, 4.4, { mat: 'navy_grey', topScale: 0.95 }),
      ...prism(r(rect(-5.2, -7.2, 5.2, 0.5)), 4.4, 9.6, { mat: 'field_grey', topScale: 0.88 }),
      ...prism(r(rect(-5.0, 1.6, 0.6, 7.2)), 4.4, 8.8, { mat: 'rust', topScale: 0.9 }),
      ...prism(r(rect(1.4, 1.8, 5.0, 7.0)), 4.4, 8.5, { mat: 'livery_orange', topScale: 0.9 }),
    ];
  };
  const mesh: Mesh = [
    ...sled(-6.5, -2.5, -0.14),
    ...sled(7.5, 3.0, 0.12),
  ];
  return { mesh, decals: [] };
}

/** 6. Arctic comms/radar hut — dark-slate polar Quonset shelter with snow-blanketed arched roof, stove flue & warm amber porch light. */
function buildRadarHut(): { mesh: Mesh; decals: Decal[] } {
  const mesh: Mesh = [
    ...box(-13, -10, 13, 11, 0, 3.2, { mat: 'citadel_iron', topScale: 0.96 }),
    ...box(-11, -8, 11, 8, 3.2, 8.5, { mat: 'navy_hull', topScale: 0.95 }),
    ...box(-11, -7.2, 11, 7.2, 8.5, 11.5, { mat: 'navy_grey', topScale: [0.96, 0.78] }),
    ...box(-10, -5.0, 10, 5.0, 11.5, 14.0, { mat: 'cryo_frost', topScale: [0.94, 0.68] }),
    ...prism(ngon(-6, -1.5, 2.0, 2.0, 6), 14.0, 18.5, { mat: 'dark_metal', topScale: 0.85 }),
    ...prism(rect(6.5, -2.0, 8.5, 0.0), 13.0, 22.0, { mat: 'steel', topScale: 0.65 }),
    ...box(3.5, -1.6, 11.5, -0.4, 19.5, 21.0, { mat: 'steel' }),
    ...box(6.9, -4.5, 8.1, 2.5, 19.5, 21.0, { mat: 'steel' }),
    ...box(-4.5, 7.2, 4.5, 10.6, 3.2, 8.5, { mat: 'rust', topScale: 0.9 }),
  ];
  return { mesh, decals: [] };
}

const LANDMARKS: readonly LandmarkDef[] = [
  {
    type: 'beacon_mast',
    spec: { w: 34, h: 48, ax: 16, ay: 30, oblique: 0.42, contrast: 'punchy', castShadow: true, maxColours: 13 },
    shadowDx: 7, shadowDy: 7,
    beacons: [{ dx: 0, dy: -11, size: 'large' }, { dx: -7, dy: -4, size: 'small' }, { dx: 7, dy: -4, size: 'small' }],
    build: buildBeaconMast,
  },
  {
    type: 'weather_station',
    spec: { w: 38, h: 42, ax: 19, ay: 24, oblique: 0.34, contrast: 'punchy', castShadow: true, maxColours: 13 },
    shadowDx: 6, shadowDy: 6,
    beacons: [{ dx: -5, dy: 6, size: 'large' }, { dx: -9, dy: -13, size: 'small' }],
    build: buildWeatherStation,
  },
  {
    type: 'buried_ruin',
    spec: { w: 38, h: 36, ax: 19, ay: 20, oblique: 0.32, contrast: 'punchy', castShadow: true, maxColours: 13 },
    shadowDx: 5, shadowDy: 5,
    beacons: [{ dx: 11, dy: 3, size: 'large' }],
    build: buildBuriedRuin,
  },
  {
    type: 'ice_wreck',
    spec: { w: 36, h: 44, ax: 18, ay: 24, oblique: 0.32, contrast: 'punchy', castShadow: true, maxColours: 13 },
    shadowDx: 4, shadowDy: 4,
    beacons: [{ dx: 0, dy: -9, size: 'small' }],
    build: buildIceWreck,
  },
  {
    type: 'supply_sledge',
    spec: { w: 36, h: 34, ax: 18, ay: 18, oblique: 0.30, contrast: 'punchy', castShadow: true, maxColours: 14 },
    shadowDx: 4, shadowDy: 4,
    build: buildSupplySledge,
  },
  {
    type: 'radar_hut',
    spec: { w: 36, h: 38, ax: 18, ay: 22, oblique: 0.34, contrast: 'punchy', castShadow: true, maxColours: 13 },
    shadowDx: 6, shadowDy: 6,
    beacons: [{ dx: 0, dy: 6, size: 'large' }, { dx: 7, dy: -7, size: 'small' }],
    build: buildRadarHut,
  },
];

/** Tone down pure-white cryo_frost highlights (#eef6fc V=0.99) to match Core S5 cool-ivory snow (V<=0.89). */
function harmonizeArcticSnow(frame: Frame): void {
  for (let i = 0; i < frame.rgba.length; i += 4) {
    if (frame.rgba[i + 3]! === 0) continue;
    const r = frame.rgba[i]!, g = frame.rgba[i + 1]!, b = frame.rgba[i + 2]!;
    if (r === 0xee && g === 0xf6 && b === 0xfc) {
      frame.rgba[i] = 0xc8; frame.rgba[i + 1] = 0xd6; frame.rgba[i + 2] = 0xe2;
    } else if (r === 0xb4 && g === 0xd0 && b === 0xe8) {
      frame.rgba[i] = 0x9a; frame.rgba[i + 1] = 0xb4; frame.rgba[i + 2] = 0xcc;
    }
  }
}

/** Stamp crisp warm amber beacon lights directly onto the rendered frame (never eaten by maxColours). */
function stampBeacons(frame: Frame, spec: RenderSpec, beacons: readonly BeaconStamp[]): void {
  const put = (x: number, y: number, rgb: readonly [number, number, number]) => {
    if (x < 0 || x >= frame.w || y < 0 || y >= frame.h) return;
    const o = (y * frame.w + x) * 4;
    if (frame.rgba[o + 3]! === 0) return;
    frame.rgba[o] = rgb[0]; frame.rgba[o + 1] = rgb[1]; frame.rgba[o + 2] = rgb[2]; frame.rgba[o + 3] = 255;
  };
  for (const b of beacons) {
    const cx = Math.round(spec.ax + b.dx);
    const cy = Math.round(spec.ay + b.dy);
    if (b.size === 'large') {
      for (const [ox, oy] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [-2, 0], [2, 0], [0, -2], [0, 2]]) put(cx + ox, cy + oy, AMBER_RING);
      for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) put(cx + ox, cy + oy, AMBER_MID);
      put(cx, cy, AMBER_CORE);
    } else {
      for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) put(cx + ox, cy + oy, AMBER_MID);
      put(cx, cy, AMBER_CORE);
    }
  }
}

function finishLandmark(frame: Frame, shadowDx: number, shadowDy: number, type: string): { w: number; h: number; rgba: Uint8Array; colors: number } {
  let x0 = frame.w, y0 = frame.h, x1 = -1, y1 = -1;
  for (let y = 0; y < frame.h; y++) {
    for (let x = 0; x < frame.w; x++) {
      if (frame.rgba[(y * frame.w + x) * 4 + 3]! > 0) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  const w = bw + shadowDx;
  const h = bh + shadowDy;
  const rgba = new Uint8Array(w * h * 4);
  const opaque = new Uint8Array(w * h);

  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const so = ((y0 + y) * frame.w + (x0 + x)) * 4;
      if (frame.rgba[so + 3]! === 0) continue;
      opaque[y * w + x] = 1;
    }
  }

  // Unified 45-degree lower-right hard cast shadow (#0b0d1a alpha 150)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (opaque[y * w + x]) continue;
      let hit = false;
      const steps = Math.max(shadowDx, shadowDy);
      for (let k = 1; k <= steps; k++) {
        const sx = x - Math.round((k * shadowDx) / steps);
        const sy = y - Math.round((k * shadowDy) / steps);
        if (sx >= 0 && sx < w && sy >= 0 && sy < h && opaque[sy * w + sx]) {
          hit = true;
          break;
        }
      }
      if (hit) rgba.set(SHADOW_RGBA, (y * w + x) * 4);
    }
  }

  // Opaque body on top + audit colours
  const colours = new Set<number>();
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const so = ((y0 + y) * frame.w + (x0 + x)) * 4;
      if (frame.rgba[so + 3]! === 0) continue;
      const r = frame.rgba[so]!, g = frame.rgba[so + 1]!, b = frame.rgba[so + 2]!;
      const [H, S, V] = hsvOf(r, g, b);
      if (H >= 280 && H <= 340 && S > 0.55 && V > 0.55) {
        throw new Error(`${type}: forbidden bullet-band colour rgb(${r},${g},${b})`);
      }
      if (H >= 40 && H <= 62 && S > 0.6 && V > 0.7) {
        throw new Error(`${type}: forbidden hazard-yellow colour rgb(${r},${g},${b})`);
      }
      colours.add((r << 16) | (g << 8) | b);
      rgba.set([r, g, b, 255], (y * w + x) * 4);
    }
  }
  if (colours.size > 16) {
    throw new Error(`${type}: ${colours.size} opaque colours exceeds cap of 16`);
  }
  return { w, h, rgba, colors: colours.size };
}

function buildAll() {
  const sprites = LANDMARKS.map((def) => {
    const { mesh, decals } = def.build();
    const frame = render(mesh, def.spec, decals ?? []);
    harmonizeArcticSnow(frame);
    if (def.beacons) stampBeacons(frame, def.spec, def.beacons);
    const fin = finishLandmark(frame, def.shadowDx, def.shadowDy, def.type);
    return { def, ...fin };
  });

  const GAP = 2;
  const MAX_W = 240;
  let cx = GAP, cy = GAP, rowH = 0;
  const placed = sprites.map((s) => {
    if (cx + s.w + GAP > MAX_W) { cx = GAP; cy += rowH + GAP; rowH = 0; }
    const p = { ...s, x: cx, y: cy };
    cx += s.w + GAP;
    rowH = Math.max(rowH, s.h);
    return p;
  });
  const sheetW = Math.max(...placed.map((p) => p.x + p.w)) + GAP;
  const sheetH = cy + rowH + GAP;
  const data = new Uint8Array(sheetW * sheetH * 4);
  for (const p of placed) {
    for (let y = 0; y < p.h; y++) {
      data.set(p.rgba.subarray(y * p.w * 4, (y + 1) * p.w * 4), ((p.y + y) * sheetW + p.x) * 4);
    }
  }
  const png = encodePng({ width: sheetW, height: sheetH, data });
  const manifest = {
    version: 1,
    generator: GENERATOR,
    image: 'landmarks.png',
    imageSha256: createHash('sha256').update(png).digest('hex'),
    note: 'Decorative Core Sector 5 (Frostbound Perimeter) Track L set-pieces, top-left anchored, unified hard cast shadow baked (#0b0d1a, alpha 150). Map anchors v8_landmark_<type> resolve to v8p_lm_cs5_<type>.',
    sprites: placed.map((p) => ({
      id: `${PREFIX}${p.def.type}`,
      x: p.x,
      y: p.y,
      w: p.w,
      h: p.h,
      anchorX: 0,
      anchorY: 0,
      layer: 'L0_Terrain',
      pixelScale: 1,
      silhouette: false,
      tags: ['landmark', 'decorative', 'core_s5', p.def.type],
      colors: p.colors,
    })),
  };
  return { png, manifest, sheet: { width: sheetW, height: sheetH, data } };
}

if (MAIN) {
  const { png, manifest, sheet } = buildAll();
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(resolve(OUT_DIR, 'landmarks.png'), png);
  writeFileSync(resolve(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  const args = process.argv.slice(2);
  if (args.includes('--preview')) {
    const dir = resolve(args[args.indexOf('--preview') + 1]!);
    mkdirSync(dir, { recursive: true });
    writeFileSync(resolve(dir, 'core_s5-landmarks-1x.png'), png);
    writeFileSync(resolve(dir, 'core_s5-landmarks-4x.png'), encodePng(scaleNearest(sheet, 4)));
  }
  console.log(`${manifest.sprites.length} Core S5 landmarks -> ${OUT_DIR}/landmarks.png (${sheet.width}x${sheet.height})`);
  for (const s of manifest.sprites) console.log(`  ${s.id}: ${s.w}x${s.h}, ${s.colors} colours`);
}
