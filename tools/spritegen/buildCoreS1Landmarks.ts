#!/usr/bin/env node
// Core Sector 1 ("Emerald Foothills") Track L decorative landmark pack (task t1).
// Run: `node tools/spritegen/buildCoreS1Landmarks.ts [--preview <dir>]`
// Writes `assets/sprites/core_s1-landmarks/{landmarks.png,manifest.json}` (schema v1, top-left anchored,
// pixelScale: 1, silhouette: false, unified 45-deg lower-right hard cast shadow in #0b0d1a alpha 150).
// 8 decorative alpine-foothill & rural-valley set-pieces: farmhouse, stone_barn, watermill, stone_wall,
// haystacks, ruined_tower, radio_hut, parked_trucks. Every sprite uses <= 16 colours, zero forbidden
// bullet-band pixels, zero hazard yellow, and never mimics any destructible enemy unit or structure.

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../gfx/cli.mjs';
import { encodePng, scaleNearest } from '../gfx/png.mjs';
import { box, ngon, prism, rect, type Mesh, type P2 } from './mesh.ts';
import { render, type Decal, type Frame, type RenderSpec } from './render.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT_DIR = resolve(ROOT, 'assets/sprites/core_s1-landmarks');
const PREFIX = 'v8p_lm_cs1_';
const GENERATOR = 'tools/spritegen/buildCoreS1Landmarks.ts v1 (Track L)';

// Unified landmark shadow law (tools/artgen/landmarkShadow.mjs): #0b0d1a @ alpha 150, 45-deg lower-right
const SHADOW_RGBA: readonly [number, number, number, number] = [0x0b, 0x0d, 0x1a, 150];

interface LandmarkDef {
  readonly type: string;
  readonly spec: RenderSpec;
  readonly shadowDx: number;
  readonly shadowDy: number;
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

/** Pitched gable roof along Y (ridge runs north-south) or X (ridge runs east-west). */
function gableRoof(
  x0: number, y0: number, x1: number, y1: number,
  zBase: number, zRidge: number,
  mat: string,
  axis: 'x' | 'y' = 'y',
): Mesh {
  const cx = (x0 + x1) * 0.5;
  const cy = (y0 + y1) * 0.5;
  const steps = 4;
  const mesh: Mesh = [];
  for (let i = 0; i < steps; i++) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    const zb = zBase + (zRidge - zBase) * t0;
    const zt = zBase + (zRidge - zBase) * t1;
    const shrink = 1 - t0 * 0.82;
    const topShrink = 1 - t1 * 0.82;
    const hx = (x1 - x0) * 0.5;
    const hy = (y1 - y0) * 0.5;
    if (axis === 'y') {
      const rx = hx * shrink;
      const topScaleX = rx > 0.1 ? (hx * topShrink) / rx : 0.2;
      mesh.push(...prism(rect(cx - rx, y0, cx + rx, y1), zb, zt, { mat, topScale: [topScaleX, 0.98] }));
    } else {
      const ry = hy * shrink;
      const topScaleY = ry > 0.1 ? (hy * topShrink) / ry : 0.2;
      mesh.push(...prism(rect(x0, cy - ry, x1, cy + ry), zb, zt, { mat, topScale: [0.98, topScaleY] }));
    }
  }
  return mesh;
}

/** 1. Sunlit alpine-valley stone-and-plaster farmhouse with terracotta gable roof, chimney & side shed. */
function buildFarmhouse(): { mesh: Mesh; decals: Decal[] } {
  const mesh: Mesh = [
    // Low stone foundation apron
    ...box(-12, -10, 12, 11, 0, 2, { mat: 'concrete', topScale: 0.97 }),
    // Main whitewashed plaster farmhouse walls
    ...box(-10, -8, 6, 8, 2, 11, { mat: 'canvas_cream', topScale: 0.96 }),
    // Terracotta-rust pitched roof (ridge along Y)
    ...gableRoof(-11.2, -9.0, 7.2, 9.0, 11, 18.5, 'rust', 'y'),
    // Stone chimney rising from north-west roof slope
    ...box(-6, -6, -2.5, -2.5, 14, 22, { mat: 'concrete', topScale: 0.9 }),
    ...box(-5.5, -5.5, -3.0, -3.0, 22, 23, { mat: 'dark_metal' }),
    // Lower timber farm lean-to / tool shed on east side
    ...box(6, -5, 11, 6, 2, 7.5, { mat: 'teak', topScale: 0.95 }),
    ...gableRoof(5.6, -5.5, 11.6, 6.5, 7.5, 11.5, 'rust', 'x'),
    // Small stone garden wall stub on south-east corner
    ...box(1, 8, 10, 10, 2, 4.5, { mat: 'concrete', topScale: 0.92 }),
  ];
  return { mesh, decals: [] };
}

/** 2. Broad highland stone-and-timber barn with weathered slate roof & loading porch. */
function buildStoneBarn(): { mesh: Mesh; decals: Decal[] } {
  const mesh: Mesh = [
    // Stone yard base
    ...box(-13, -9, 13, 10, 0, 2, { mat: 'concrete', topScale: 0.98 }),
    // Main stone lower story
    ...box(-11, -7, 10, 7, 2, 9, { mat: 'concrete', topScale: 0.97 }),
    // Timber upper hayloft
    ...box(-10.5, -6.5, 9.5, 6.5, 9, 12, { mat: 'teak', topScale: 0.96 }),
    // Weathered slate pitched roof (ridge along X)
    ...gableRoof(-12.0, -8.0, 11.0, 8.0, 12, 19.5, 'navy_grey', 'x'),
    // Hayloft dormer facing south
    ...box(-3, 2, 3, 8.5, 12, 16, { mat: 'teak', topScale: 0.9 }),
    ...gableRoof(-3.5, 2, 3.5, 9, 15.5, 18.2, 'rust', 'y'),
    // Stacked timber logs on east flank
    ...box(10, -4, 12.8, 3, 2, 5.5, { mat: 'teak', topScale: 0.85 }),
  ];
  return { mesh, decals: [] };
}

/** 3. Riverside stone watermill with timber waterwheel on the west river flank and sluice flume. */
function buildWatermill(): { mesh: Mesh; decals: Decal[] } {
  const mesh: Mesh = [
    // Heavy dressed stone mill pier foundation
    ...box(-10, -10, 11, 10, 0, 4, { mat: 'concrete', topScale: 0.96 }),
    // Stone millhouse body
    ...box(-6, -8, 10, 8, 4, 12, { mat: 'concrete', topScale: 0.96 }),
    // Terracotta gable roof (ridge along Y)
    ...gableRoof(-7.0, -9.2, 11.2, 9.2, 12, 19.5, 'rust', 'y'),
    // Grain hopper chimney / roof vent
    ...box(2, -4, 6, 0, 16, 21.5, { mat: 'teak', topScale: 0.88 }),
    // Timber waterwheel mounted clearly out on west (river) wall!
    ...box(-13.8, -5.5, -7.2, 5.5, 2.5, 11.5, { mat: 'foundry_iron', topScale: 0.94 }),
    // Wheel paddle blades & wooden hub rim
    ...box(-14.2, -5.2, -7.0, -3.4, 3.5, 11.0, { mat: 'teak' }),
    ...box(-14.2, -0.9, -7.0, 0.9, 3.5, 12.6, { mat: 'teak' }),
    ...box(-14.2, 3.4, -7.0, 5.2, 3.5, 11.0, { mat: 'teak' }),
    // Wooden millrace sluice trough feeding the wheel from the north
    ...box(-12.6, -11.5, -8.2, -5.0, 5, 8.5, { mat: 'teak', topScale: 0.94 }),
    // Small flour sacks on east porch
    ...box(10, 2, 12.5, 7, 4, 6.5, { mat: 'canvas_cream', topScale: 0.88 }),
  ];
  const decals: Decal[] = [
    // Subtle millrace foam splash at the bottom of the waterwheel
    { at: [-11, 6, 3], px: [[0, 0, 'livery_teal', 4], [-1, 1, 'livery_teal', 3], [1, 0, 'livery_ivory', 4]] },
  ];
  return { mesh, decals };
}

/** 4. L-shaped weathered dry-stone highland pasture wall with corner gate pillars and timber rails. */
function buildStoneWall(): { mesh: Mesh; decals: Decal[] } {
  const mesh: Mesh = [
    // Main north-west to north-east dry-stone wall segment
    ...box(-13, -10, 12, -5.5, 0, 5.5, { mat: 'concrete', topScale: 0.86 }),
    // Stepped stone cap blocks along top wall
    ...box(-12.5, -9.5, -4, -6.0, 5.5, 7.2, { mat: 'concrete', topScale: 0.92 }),
    ...box(-2, -9.5, 6, -6.0, 5.5, 7.2, { mat: 'concrete', topScale: 0.92 }),
    // West north-south wall wing
    ...box(-13, -6, -8.5, 11, 0, 5.5, { mat: 'concrete', topScale: 0.86 }),
    ...box(-12.5, -2, -9.0, 8, 5.5, 7.2, { mat: 'concrete', topScale: 0.92 }),
    // Corner gatehouse pillar & east gate pillar
    ...box(-13.5, -10.5, -8.0, -5.0, 0, 9.5, { mat: 'concrete', topScale: 0.88 }),
    ...box(9.0, -10.5, 13.5, -5.0, 0, 9.0, { mat: 'concrete', topScale: 0.88 }),
    // Timber paddock fence rails closing the south-east side
    ...box(-8.5, 7.5, 9.5, 9.5, 1.5, 3.8, { mat: 'teak' }),
    ...box(8.5, -5.0, 10.5, 9.5, 1.5, 3.8, { mat: 'teak' }),
    // Wooden corner post
    ...box(8.0, 7.0, 11.0, 10.0, 0, 6.0, { mat: 'teak', topScale: 0.85 }),
  ];
  return { mesh, decals: [] };
}

/** 5. Trio of golden harvest haystacks (warm muted desert_tan / teak, never hazard yellow) + farm cart. */
function buildHaystacks(): { mesh: Mesh; decals: Decal[] } {
  const stack = (cx: number, cy: number, r: number, h: number): Mesh => [
    ...prism(ngon(cx, cy, r, r * 0.92, 10), 0, h * 0.55, { mat: 'desert_tan', topScale: 0.94 }),
    ...prism(ngon(cx, cy, r * 0.94, r * 0.86, 10), h * 0.55, h * 0.88, { mat: 'desert_tan', topScale: 0.65 }),
    ...prism(ngon(cx, cy, r * 0.60, r * 0.55, 8), h * 0.88, h, { mat: 'bomber_tan', topScale: 0.32 }),
  ];
  const mesh: Mesh = [
    // Three staggered circular harvest haystacks
    ...stack(-5.5, -4.5, 6.4, 11.5),
    ...stack(6.0, -2.5, 5.4, 9.5),
    ...stack(-1.5, 5.5, 5.8, 10.2),
    // Small wooden two-wheel farm cart parked beside them
    ...box(5.0, 4.0, 11.5, 9.5, 1.5, 4.8, { mat: 'teak', topScale: 0.94 }),
    ...box(5.8, 4.8, 10.6, 8.6, 4.8, 6.8, { mat: 'desert_tan', topScale: 0.85 }),
    // Cart shafts pointing north-east
    ...box(6.2, 0.8, 7.4, 4.2, 2.0, 3.0, { mat: 'teak' }),
    ...box(9.2, 0.8, 10.4, 4.2, 2.0, 3.0, { mat: 'teak' }),
  ];
  return { mesh, decals: [] };
}

/** 6. Weathered highland ruined stone watchtower with broken battlements & crumbled rubble base. */
function buildRuinedTower(): { mesh: Mesh; decals: Decal[] } {
  const mesh: Mesh = [
    // Irregular stone rubble mound & fallen masonry blocks
    ...prism(ngon(0, 1, 12.0, 10.8, 9, 0.2), 0, 3.5, { mat: 'concrete', topScale: 0.88 }),
    ...box(7, 4, 12, 9, 0, 4.5, { mat: 'concrete', topScale: 0.72 }),
    ...box(-12, 3, -7, 8, 0, 3.8, { mat: 'concrete', topScale: 0.75 }),
    // Round thick-walled stone keep tower
    ...prism(ngon(-1, -1, 8.2, 7.8, 12), 3.5, 15.0, { mat: 'concrete', topScale: 0.92 }),
    // Dark recessed hollow interior (collapsed roof!)
    ...prism(ngon(-1, -1, 5.2, 5.0, 10), 14.5, 15.6, { mat: 'foundry_iron', topScale: 0.96 }),
    // Broken upper crenellations (only NW & NE intact; SE crumbled away!)
    ...prism(rect(-8.2, -7.8, -2.0, -3.5), 15.0, 21.0, { mat: 'concrete', topScale: 0.88 }),
    ...prism(rect(-8.5, -2.5, -4.5, 3.2), 15.0, 19.5, { mat: 'concrete', topScale: 0.85 }),
    ...prism(rect(0.5, -7.8, 5.8, -3.8), 15.0, 18.8, { mat: 'concrete', topScale: 0.85 }),
    // Clinging highland moss/ivy tuft on west wall
    ...prism(ngon(-7.0, 3.5, 3.2, 2.8, 7), 3.5, 7.5, { mat: 'gantry_olive', topScale: 0.72 }),
  ];
  return { mesh, decals: [] };
}

/** 7. Field radio relay hut (timber-and-tin shack + slender steel dipole mast + wooden supply crates). */
function buildRadioHut(): { mesh: Mesh; decals: Decal[] } {
  const mesh: Mesh = [
    // Compact gravel/concrete pad
    ...box(-12, -10, 12, 10, 0, 2, { mat: 'concrete', topScale: 0.97 }),
    // Corrugated-tin / painted field-grey radio shack (slanted shed roof, NO turret or gun!)
    ...box(-10, -4, 4, 8, 2, 10, { mat: 'field_grey', topScale: 0.96 }),
    ...gableRoof(-10.8, -4.8, 4.8, 8.8, 10, 14.2, 'navy_grey', 'x'),
    // Small generator shed & wooden crates on east side
    ...box(5.5, 1, 10.5, 7, 2, 6.5, { mat: 'teak', topScale: 0.92 }),
    ...box(6.0, -4.5, 10.0, -0.5, 2, 5.2, { mat: 'canvas_cream', topScale: 0.9 }),
    // Slender steel lattice radio mast on north-east corner of pad
    ...prism(rect(2.0, -9.0, 7.5, -4.5), 2, 19.0, { mat: 'steel', topScale: 0.42 }),
    // Cross-arm dipole antenna bars at mast top
    ...prism(translate2(rotate2(rect(-7.5, -0.9, 7.5, 0.9), -0.4), 4.8, -6.8), 19.0, 21.0, { mat: 'livery_ivory' }),
    ...prism(translate2(rotate2(rect(-0.9, -4.8, 0.9, 4.8), -0.4), 4.8, -6.8), 19.0, 20.8, { mat: 'steel' }),
  ];
  return { mesh, decals: [] };
}

/** 8. Pair of passive parked canvas-topped valley supply trucks (non-combat, no guns/turrets). */
function buildParkedTrucks(): { mesh: Mesh; decals: Decal[] } {
  const truck = (cx: number, cy: number, ang: number, tarpMat: string): Mesh => {
    const xf = (pts: P2[]) => translate2(rotate2(pts, ang), cx, cy);
    return [
      // Dark chassis undercarriage
      ...prism(xf(rect(-4.2, -9.0, 4.2, 9.0)), 0, 2.2, { mat: 'dark_metal', topScale: 0.96 }),
      // Rounded cab nose (north end)
      ...prism(xf(rect(-3.6, -9.2, 3.6, -3.5)), 2.2, 5.8, { mat: 'gantry_olive', topScale: 0.88 }),
      // Windshield glass strip
      ...prism(xf(rect(-3.0, -6.5, 3.0, -4.8)), 5.8, 6.8, { mat: 'glass' }),
      // Rounded arched canvas cargo bed (south two-thirds)
      ...prism(xf(rect(-4.0, -3.2, 4.0, 8.6)), 2.2, 6.8, { mat: tarpMat, topScale: 0.92 }),
      ...prism(xf(rect(-3.2, -2.8, 3.2, 8.2)), 6.8, 8.4, { mat: tarpMat, topScale: 0.65 }),
    ];
  };
  const mesh: Mesh = [
    // Two parked logistics trucks at slight natural angles with clean separated silhouettes
    ...truck(-6.8, -1.5, 0.14, 'canvas_cream'),
    ...truck(6.8, 2.0, -0.18, 'bomber_tan'),
  ];
  return { mesh, decals: [] };
}

/** 9. Corrugated-steel airfield Quonset shelter bay with concrete apron & windsock mast (no guns/turrets). */
function buildQuonsetBay(): { mesh: Mesh; decals: Decal[] } {
  const mesh: Mesh = [
    // Concrete apron pad with bevel edge
    ...box(-14, -11, 14, 11, 0, 2, { mat: 'concrete', topScale: 0.98 }),
    // Corrugated olive-steel arched Quonset shelter (layered barrel vault along X)
    ...box(-12, -8, 6, 8, 2, 7.5, { mat: 'gantry_olive', topScale: 0.96 }),
    ...box(-12, -6.5, 6, 6.5, 7.5, 11.5, { mat: 'gantry_olive', topScale: 0.94 }),
    ...box(-12, -4.0, 6, 4.0, 11.5, 14.0, { mat: 'steel', topScale: 0.88 }),
    // Ribbed corrugated steel arches across the Quonset vault
    ...[-9.5, -5.5, -1.5, 2.5].flatMap((x) => [
      ...box(x - 0.7, -7.8, x + 0.7, 7.8, 2.5, 8.2, { mat: 'steel' }),
      ...box(x - 0.7, -5.2, x + 0.7, 5.2, 8.2, 13.8, { mat: 'steel' }),
    ]),
    // Front arched recessed bay doors (dark shadow doorway on south face)
    ...box(-8.5, 6.8, 2.5, 9.0, 2, 8.5, { mat: 'dark_metal' }),
    ...box(-7.8, 7.2, 1.8, 8.6, 8.5, 9.6, { mat: 'steel' }),
    // Supply crates & fuel drums tucked along east wall
    ...box(7.0, 2.5, 11.8, 8.5, 2, 5.8, { mat: 'teak', topScale: 0.92 }),
    ...prism(ngon(9.4, -1.5, 2.2, 2.2, 8), 2, 6.2, { mat: 'rust' }),
    // Airfield windsock mast on north-east corner of apron
    ...prism(ngon(10.0, -7.5, 2.6, 2.6, 8), 2, 4.0, { mat: 'concrete' }),
    ...prism(ngon(10.0, -7.5, 0.9, 0.9, 6), 4.0, 18.5, { mat: 'livery_ivory' }),
    // Orange-and-ivory windsock cone streaming south-east
    ...prism(rect(10.0, -8.3, 13.8, -6.7), 16.5, 18.8, { mat: 'rust', topScale: 0.75 }),
    ...prism(rect(13.2, -8.0, 15.8, -7.0), 16.0, 17.8, { mat: 'livery_ivory', topScale: 0.65 }),
  ];
  return { mesh, decals: [] };
}

const LANDMARKS: readonly LandmarkDef[] = [
  {
    type: 'farmhouse',
    spec: { w: 34, h: 36, ax: 16, ay: 20, oblique: 0.34, contrast: 'punchy', castShadow: true, maxColours: 14 },
    shadowDx: 6, shadowDy: 6,
    build: buildFarmhouse,
  },
  {
    type: 'stone_barn',
    spec: { w: 36, h: 36, ax: 17, ay: 20, oblique: 0.34, contrast: 'punchy', castShadow: true, maxColours: 14 },
    shadowDx: 6, shadowDy: 6,
    build: buildStoneBarn,
  },
  {
    type: 'watermill',
    spec: { w: 36, h: 38, ax: 17, ay: 21, oblique: 0.34, contrast: 'punchy', castShadow: true, maxColours: 14 },
    shadowDx: 6, shadowDy: 6,
    build: buildWatermill,
  },
  {
    type: 'stone_wall',
    spec: { w: 34, h: 30, ax: 16, ay: 16, oblique: 0.30, contrast: 'punchy', castShadow: true, maxColours: 12 },
    shadowDx: 4, shadowDy: 4,
    build: buildStoneWall,
  },
  {
    type: 'haystacks',
    spec: { w: 32, h: 28, ax: 15, ay: 15, oblique: 0.30, contrast: 'punchy', castShadow: true, maxColours: 12 },
    shadowDx: 4, shadowDy: 4,
    build: buildHaystacks,
  },
  {
    type: 'ruined_tower',
    spec: { w: 34, h: 40, ax: 16, ay: 23, oblique: 0.36, contrast: 'punchy', castShadow: true, maxColours: 14 },
    shadowDx: 7, shadowDy: 7,
    build: buildRuinedTower,
  },
  {
    type: 'radio_hut',
    spec: { w: 34, h: 38, ax: 16, ay: 21, oblique: 0.35, contrast: 'punchy', castShadow: true, maxColours: 14 },
    shadowDx: 6, shadowDy: 6,
    build: buildRadioHut,
  },
  {
    type: 'parked_trucks',
    spec: { w: 34, h: 32, ax: 16, ay: 17, oblique: 0.28, contrast: 'punchy', castShadow: true, maxColours: 14 },
    shadowDx: 4, shadowDy: 4,
    build: buildParkedTrucks,
  },
  {
    type: 'quonset_bay',
    spec: { w: 38, h: 36, ax: 18, ay: 20, oblique: 0.34, contrast: 'punchy', castShadow: true, maxColours: 14 },
    shadowDx: 6, shadowDy: 6,
    build: buildQuonsetBay,
  },
];

/**
 * Trim opaque bounds and bake unified 45-deg lower-right hard cast shadow (#0b0d1a @ alpha 150),
 * returning a tight top-left-anchored RGBA buffer.
 */
function finishLandmark(frame: Frame, shadowDx: number, shadowDy: number): { w: number; h: number; rgba: Uint8Array; colors: number } {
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

  // Unified 45-deg lower-right hard cast shadow (#0b0d1a alpha 150)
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

  // Opaque body on top + count opaque colours
  const colours = new Set<number>();
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const so = ((y0 + y) * frame.w + (x0 + x)) * 4;
      if (frame.rgba[so + 3]! === 0) continue;
      const r = frame.rgba[so]!;
      const g = frame.rgba[so + 1]!;
      const b = frame.rgba[so + 2]!;
      colours.add((r << 16) | (g << 8) | b);
      rgba.set([r, g, b, 255], (y * w + x) * 4);
    }
  }
  return { w, h, rgba, colors: colours.size };
}

function buildAll() {
  const sprites = LANDMARKS.map((def) => {
    const { mesh, decals } = def.build();
    const frame = render(mesh, def.spec, decals ?? []);
    const fin = finishLandmark(frame, def.shadowDx, def.shadowDy);
    return { def, ...fin };
  });

  const GAP = 2;
  const MAX_W = 280;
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
  const sheetData = new Uint8Array(sheetW * sheetH * 4);
  for (const p of placed) {
    for (let y = 0; y < p.h; y++) {
      const srcOff = y * p.w * 4;
      const dstOff = ((p.y + y) * sheetW + p.x) * 4;
      sheetData.set(p.rgba.subarray(srcOff, srcOff + p.w * 4), dstOff);
    }
  }

  const pngBuf = encodePng({ width: sheetW, height: sheetH, data: sheetData });
  const imageSha256 = createHash('sha256').update(pngBuf).digest('hex');

  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(resolve(OUT_DIR, 'landmarks.png'), pngBuf);
  const manifest = {
    version: 1,
    generator: GENERATOR,
    image: 'landmarks.png',
    imageSha256,
    note: 'Decorative Core Sector 1 (Emerald Foothills) Track L set-pieces, top-left anchored, hard cast shadow baked (#0b0d1a, alpha 150). Map anchors v8_landmark_<type> resolve to v8p_lm_cs1_<type>.',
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
      tags: ['landmark', 'decorative', 'core_s1', p.def.type],
      colors: p.colors,
    })),
  };
  writeFileSync(resolve(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(`core_s1-landmarks: ${placed.length} sprites (${sheetW}x${sheetH}), sha256=${imageSha256.slice(0, 12)}`);
  for (const p of placed) console.log(`  ${PREFIX}${p.def.type}: ${p.w}x${p.h}, ${p.colors} colours`);

  const previewIdx = process.argv.indexOf('--preview');
  if (previewIdx >= 0 && process.argv[previewIdx + 1]) {
    const dir = resolve(process.argv[previewIdx + 1]!);
    mkdirSync(dir, { recursive: true });
    // Composite preview over sunlit emerald meadow (#589a42) at 4x
    const bg = { width: sheetW, height: sheetH, data: new Uint8Array(sheetW * sheetH * 4) };
    for (let i = 0; i < sheetW * sheetH; i++) {
      const o = i * 4;
      const a = sheetData[o + 3]! / 255;
      bg.data[o] = Math.round(sheetData[o]! * a + 0x58 * (1 - a));
      bg.data[o + 1] = Math.round(sheetData[o + 1]! * a + 0x9a * (1 - a));
      bg.data[o + 2] = Math.round(sheetData[o + 2]! * a + 0x42 * (1 - a));
      bg.data[o + 3] = 255;
    }
    writeFileSync(resolve(dir, 'core_s1-landmarks-4x.png'), encodePng(scaleNearest(bg, 4)));
  }
}

if (isMain(import.meta.url, { values: ['--preview'] })) buildAll();
