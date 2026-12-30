#!/usr/bin/env node
// Core Sector 3 ("Foundry Rail Corridor") Track L decorative landmark pack (task t3).
// Run: `node tools/spritegen/buildCoreS3Landmarks.ts [--preview <dir>]`
// Writes `assets/sprites/core_s3-landmarks/{landmarks.png,manifest.json}` (schema v1, top-left anchored,
// pixelScale: 1, silhouette: false, unified baked 45-deg lower-right hard cast shadow in #0b0d1a alpha 150).
// Every sprite uses <= 16 colours, zero forbidden bullet-band pixels, zero hazard yellow, and never mimics
// any destructible enemy structure (hangars, fuel depots, rail locomotives, crawlers, turrets).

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
const OUT_DIR = resolve(ROOT, 'assets/sprites/core_s3-landmarks');
const PREFIX = 'v8p_lm_cs3_';
const GENERATOR = 'tools/spritegen/buildCoreS3Landmarks.ts v1 (Track L)';

const SHADOW_RGBA: readonly [number, number, number, number] = [
  LANDMARK_SHADOW_RGB[0],
  LANDMARK_SHADOW_RGB[1],
  LANDMARK_SHADOW_RGB[2],
  LANDMARK_SHADOW_ALPHA,
];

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

/** 1. Tall industrial foundry chimney stack on octagonal gunmetal plinth with copper bands & very long cast shadow. */
function buildChimneyStack(): { mesh: Mesh; decals: Decal[] } {
  const mesh: Mesh = [
    // Heavy octagonal riveted gunmetal foundation plinth
    ...prism(ngon(0, 2, 10.5, 10.0, 8, Math.PI / 8), 0, 5, { mat: 'steel', topScale: 0.92 }),
    // Lower furnace flue housing & side duct
    ...prism(ngon(0, 1, 7.6, 7.2, 10), 5, 11, { mat: 'crane_gunmetal', topScale: 0.9 }),
    ...box(-10, -2, -5, 5, 0, 7, { mat: 'crane_gunmetal', topScale: 0.92 }),
    // Copper steam riser pipe hugging the west side
    ...prism(ngon(-7.5, 1.5, 2.0, 2.0, 8), 7, 22, { mat: 'crane_oxide', topScale: 0.95 }),
    // Tapered brick-and-iron smokestack shaft
    ...prism(ngon(0, 0, 6.4, 6.0, 12), 11, 22, { mat: 'citadel_brick', topScale: 0.84, bias: 1 }),
    // Burnished copper tension hoop
    ...prism(ngon(0, -1, 5.7, 5.3, 12), 22, 25, { mat: 'crane_oxide', topScale: 0.98, bias: 1 }),
    // Upper tapered chimney shaft
    ...prism(ngon(0, -1, 5.2, 4.9, 12), 25, 36, { mat: 'citadel_brick', topScale: 0.86, bias: 1 }),
    // Flared iron crown collar
    ...prism(ngon(0, -2, 5.4, 5.0, 12), 36, 40, { mat: 'steel', topScale: 1.04 }),
    // Dark recessed soot flue bore at the top
    ...prism(ngon(0, -2, 3.4, 3.1, 10), 39.5, 41.2, { mat: 'dark_metal', topScale: 0.9, bias: -1 }),
  ];
  return { mesh, decals: [] };
}

/** 2. Cylindrical blast-furnace smelter crucible vat with copper cooling coils, walkway collar & glowing slag pool. */
function buildSmelterVat(): { mesh: Mesh; decals: Decal[] } {
  const mesh: Mesh = [
    // Heavy square iron mounting base pad
    ...box(-11, -10, 11, 10, 0, 3, { mat: 'crane_gunmetal', topScale: 0.96 }),
    // Four corner steel buttress legs
    ...box(-10.5, -9.5, -6.5, -5.5, 3, 9, { mat: 'steel', topScale: 0.9 }),
    ...box(6.5, -9.5, 10.5, -5.5, 3, 9, { mat: 'steel', topScale: 0.9 }),
    ...box(-10.5, 5.5, -6.5, 9.5, 3, 9, { mat: 'steel', topScale: 0.9 }),
    ...box(6.5, 5.5, 10.5, 9.5, 3, 9, { mat: 'steel', topScale: 0.9 }),
    // Main heavy cylindrical refractory vat shell
    ...prism(ngon(0, 0, 9.6, 9.2, 14), 3, 15, { mat: 'steel', topScale: 0.96 }),
    // Burnished copper cooling coil band wrapping mid-vat
    ...prism(ngon(0, 0, 10.2, 9.8, 14), 8, 11.5, { mat: 'crane_oxide', topScale: 1.0, bias: 1 }),
    // Upper inspection catwalk ring & thick armored vat rim
    ...prism(ngon(0, 0, 10.0, 9.6, 14), 15, 18.5, { mat: 'crane_gunmetal', topScale: 0.95 }),
    // Recessed hot molten slag charge inside the open crucible mouth
    ...prism(ngon(0, 0, 6.2, 5.9, 12), 17.6, 19.2, { mat: 'core_amber', topScale: 0.85, bias: 0 }),
    // Side overflow pour spout chute extending west/east
    ...box(-13, -3, -8, 3, 9, 15, { mat: 'crane_oxide', topScale: 0.92 }),
    ...box(-12.5, -1.5, -8.5, 1.5, 14.5, 16, { mat: 'core_amber', bias: 0 }),
  ];
  const decals: Decal[] = [
    { at: [0, 0, 19.2], px: [[-1, -1, 'core_amber', 4], [0, -1, 'core_amber', 4], [-1, 0, 'core_amber', 4], [2, 1, 'core_amber', 1], [1, 2, 'core_amber', 1]] },
  ];
  return { mesh, decals };
}

/** 3. Foundry yard gantry jib crane with slate-steel frame, copper-oxide winch cab & lattice boom. */
function buildGantryCrane(): { mesh: Mesh; decals: Decal[] } {
  const mesh: Mesh = [
    // Twin steel rail bogie shoes
    ...box(-12, -10, -8.5, 11, 0, 2.5, { mat: 'dark_metal' }),
    ...box(8.5, -10, 12, 11, 0, 2.5, { mat: 'dark_metal' }),
    // Heavy portal girder frame
    ...box(-12, -5.5, 12, 6.5, 2.5, 8, { mat: 'steel', topScale: 0.93 }),
    // Slewing ring pedestal
    ...prism(ngon(-1, 1, 6.0, 6.0, 10), 8, 12, { mat: 'dark_metal', topScale: 0.95 }),
    // Machinery house in weathered gunmetal & copper-oxide roof hood
    ...box(-7.5, -4.5, 5.5, 6.5, 12, 19, { mat: 'crane_gunmetal', topScale: 0.94 }),
    ...box(-5.5, -3.5, 3.5, 3.0, 19, 21.5, { mat: 'crane_oxide', topScale: 0.9, bias: 1 }),
    // Rear cast-iron counterweight slab
    ...box(-10.5, 4.5, -1.5, 9.5, 12.5, 18, { mat: 'steel', topScale: 0.92 }),
    // Angled copper-oxide & steel jib boom reaching upper-right
    ...prism(translate2(rotate2(rect(-2.2, -16.5, 2.2, 2), 0.56), 5, -3), 16, 23, {
      mat: 'crane_oxide', topScale: [0.65, 0.96], topShift: [3, -2],
    }),
    // Boom tip sheave housing
    ...box(11, -15.5, 15.5, -11, 21, 25, { mat: 'dark_metal', topScale: 0.85 }),
    // Stay rod brace
    ...prism(translate2(rotate2(rect(-0.85, -12.5, 0.85, 1), 0.54), 3, -3), 21, 23, { mat: 'steel' }),
  ];
  return { mesh, decals: [] };
}

/** 4. Elevated rail-yard switch & furnace control cabin on steel stilts with cyan observation bay. */
function buildControlCabin(): { mesh: Mesh; decals: Decal[] } {
  const mesh: Mesh = [
    // Concrete & steel foundation apron
    ...box(-10, -8, 10, 9, 0, 2.5, { mat: 'crane_gunmetal', topScale: 0.95 }),
    // Four sturdy steel support stanchions
    ...box(-8.5, -6.5, -5.5, -3.5, 2.5, 10, { mat: 'dark_metal' }),
    ...box(5.5, -6.5, 8.5, -3.5, 2.5, 10, { mat: 'dark_metal' }),
    ...box(-8.5, 4.5, -5.5, 7.5, 2.5, 10, { mat: 'dark_metal' }),
    ...box(5.5, 4.5, 8.5, 7.5, 2.5, 10, { mat: 'dark_metal' }),
    // Main elevated steel control deck & catwalk rim
    ...box(-10.5, -8, 10.5, 9, 10, 12.5, { mat: 'steel', topScale: 0.96 }),
    // Control house body
    ...box(-8.5, -6, 8.5, 6.5, 12.5, 20, { mat: 'steel', topScale: 0.95 }),
    // Forward angled glass observation window strip
    ...box(-7.0, 4.8, 7.0, 7.6, 15.0, 19.4, { mat: 'glass', topScale: 0.94, bias: 2 }),
    // Ribbed pitched roof + copper ventilation hood
    ...box(-9.2, -6.8, 9.2, 6.6, 20, 22.5, { mat: 'crane_gunmetal', topScale: 0.88 }),
    ...box(-5.0, -4.0, 2.5, 1.5, 22.5, 25.0, { mat: 'crane_oxide', topScale: 0.85, bias: 1 }),
    // Side copper steam exhaust stack
    ...prism(ngon(6.5, -3.5, 2.0, 2.0, 8), 22.5, 28, { mat: 'crane_oxide', topScale: 0.9 }),
  ];
  const decals: Decal[] = [
    { at: [-3, 6.2, 18.5], px: [[0, 0, 'glass', 3], [1, 0, 'glass', 2], [4, 0, 'glass', 2], [5, 0, 'glass', 3]] },
  ];
  return { mesh, decals };
}

/** 5. Passive stationary molten-slag ladle transfer car on a short dead-end spur (no turrets!). */
function buildLadleCar(): { mesh: Mesh; decals: Decal[] } {
  const mesh: Mesh = [
    // Short dead-end rail spur bed
    ...box(-9.5, -14, -7.0, 14, 0, 1.5, { mat: 'dark_metal' }),
    ...box(7.0, -14, 9.5, 14, 0, 1.5, { mat: 'dark_metal' }),
    // Heavy flat iron bogie chassis frame
    ...box(-8.5, -12, 8.5, 12, 1.5, 5.0, { mat: 'steel', topScale: 0.94 }),
    // End bumper beams
    ...box(-9.0, -13.5, 9.0, -11.5, 2.0, 5.5, { mat: 'crane_gunmetal' }),
    ...box(-9.0, 11.5, 9.0, 13.5, 2.0, 5.5, { mat: 'crane_gunmetal' }),
    // Twin copper trunnion cradle arms holding the slag pot
    ...box(-9.2, -3.5, -6.2, 3.5, 5.0, 12.5, { mat: 'crane_oxide', topScale: 0.9 }),
    ...box(6.2, -3.5, 9.2, 3.5, 5.0, 12.5, { mat: 'crane_oxide', topScale: 0.9 }),
    // Massive circular cast-iron slag ladle cauldron
    ...prism(ngon(0, 0, 7.6, 7.6, 12), 5.0, 14.5, { mat: 'crane_gunmetal', topScale: 1.04 }),
    // Heavy steel pouring lip collar
    ...prism(ngon(0, 0, 8.1, 8.1, 12), 13.5, 15.8, { mat: 'steel', topScale: 0.98 }),
    // Recessed glowing molten slag fill inside the cauldron
    ...prism(ngon(0, 0, 5.4, 5.4, 12), 15.0, 16.4, { mat: 'core_amber', topScale: 0.88, bias: 0 }),
  ];
  const decals: Decal[] = [
    { at: [0, 0, 16.4], px: [[-1, -1, 'core_amber', 4], [0, -1, 'core_amber', 4], [1, 1, 'core_amber', 1]] },
  ];
  return { mesh, decals };
}

/** 6. Overhead foundry pipe & catwalk gantry span anchored on a steel tower pier (extends over shoulder/slag). */
function buildOverheadGantry(): { mesh: Mesh; decals: Decal[] } {
  const mesh: Mesh = [
    // Heavy steel tower pier on the land end (left half)
    ...box(-14, -7, -6, 7, 0, 14, { mat: 'crane_gunmetal', topScale: 0.92 }),
    ...box(-15, -8, -5, 8, 12, 15.5, { mat: 'steel', topScale: 0.95 }),
    // Secondary steel support pylon at right end
    ...box(9, -6, 14, 6, 0, 13, { mat: 'crane_gunmetal', topScale: 0.9 }),
    // Elevated horizontal steel truss catwalk bridge deck
    ...box(-14, -5.5, 14, 5.5, 13.5, 16.5, { mat: 'steel', topScale: 0.96 }),
    // Twin side truss railing girders
    ...box(-14, -6.2, 14, -4.6, 16.5, 19.0, { mat: 'dark_metal' }),
    ...box(-14, 4.6, 14, 6.2, 16.5, 19.0, { mat: 'dark_metal' }),
    // Twin thick burnished copper overhead steam pipes with flange collars
    ...box(-15, -3.2, 15, -0.6, 16.5, 19.6, { mat: 'crane_oxide', topScale: 0.92, bias: 1 }),
    ...box(-15, 0.8, 15, 3.4, 16.5, 19.6, { mat: 'crane_oxide', topScale: 0.92, bias: 1 }),
    // Bolted steel pipe flange clamps along span
    ...box(-8.5, -3.8, -6.5, 4.0, 16.5, 20.5, { mat: 'steel' }),
    ...box(-1.0, -3.8, 1.0, 4.0, 16.5, 20.5, { mat: 'steel' }),
    ...box(6.5, -3.8, 8.5, 4.0, 16.5, 20.5, { mat: 'steel' }),
  ];
  return { mesh, decals: [] };
}

const LANDMARKS: readonly LandmarkDef[] = [
  {
    type: 'chimney_stack',
    spec: { w: 34, h: 46, ax: 16, ay: 30, oblique: 0.38, contrast: 'punchy', castShadow: true, maxColours: 14 },
    shadowDx: 14, shadowDy: 14,
    build: buildChimneyStack,
  },
  {
    type: 'smelter_vat',
    spec: { w: 36, h: 36, ax: 18, ay: 20, oblique: 0.34, contrast: 'punchy', castShadow: true, maxColours: 14 },
    shadowDx: 8, shadowDy: 8,
    build: buildSmelterVat,
  },
  {
    type: 'gantry_crane',
    spec: { w: 42, h: 44, ax: 18, ay: 26, oblique: 0.34, contrast: 'punchy', castShadow: true, maxColours: 14 },
    shadowDx: 9, shadowDy: 9,
    build: buildGantryCrane,
  },
  {
    type: 'control_cabin',
    spec: { w: 34, h: 40, ax: 16, ay: 24, oblique: 0.36, contrast: 'punchy', castShadow: true, maxColours: 14 },
    shadowDx: 8, shadowDy: 8,
    build: buildControlCabin,
  },
  {
    type: 'ladle_car',
    spec: { w: 28, h: 38, ax: 14, ay: 20, oblique: 0.30, contrast: 'punchy', castShadow: true, maxColours: 14 },
    shadowDx: 5, shadowDy: 5,
    build: buildLadleCar,
  },
  {
    type: 'overhead_gantry',
    spec: { w: 40, h: 32, ax: 20, ay: 18, oblique: 0.34, contrast: 'punchy', castShadow: true, maxColours: 14 },
    shadowDx: 10, shadowDy: 10,
    build: buildOverheadGantry,
  },
];

/**
 * Trim opaque bounds and apply the unified baked 45-deg lower-right hard cast shadow (#0b0d1a alpha 150),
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

  // Unified 45-deg lower-right hard cast shadow (#0b0d1a, alpha 150)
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

  // Opaque body on top + count unique opaque colours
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

export function buildTrackLLandmarks(onlyTypes?: readonly string[]) {
  const list = onlyTypes ? LANDMARKS.filter((d) => onlyTypes.includes(d.type)) : LANDMARKS;
  return list.map((def) => {
    const { mesh, decals } = def.build();
    const frame = render(mesh, def.spec, decals ?? []);
    const fin = finishLandmark(frame, def.shadowDx, def.shadowDy);
    return { type: def.type, def, ...fin };
  });
}

function buildAll() {
  const sprites = buildTrackLLandmarks();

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
    note: 'Decorative Core Sector 3 (Foundry Rail Corridor) Track L set-pieces, top-left anchored, unified hard cast shadow baked (#0b0d1a, alpha 150). Map anchors v8_landmark_<type> resolve to v8p_lm_cs3_<type>.',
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
      tags: ['landmark', 'decorative', 'core_s3', p.def.type],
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
    writeFileSync(resolve(dir, 'core_s3-landmarks-1x.png'), png);
    writeFileSync(resolve(dir, 'core_s3-landmarks-4x.png'), encodePng(scaleNearest(sheet, 4)));
  }
  console.log(`${manifest.sprites.length} Core S3 landmarks -> ${OUT_DIR}/landmarks.png (${sheet.width}x${sheet.height})`);
  for (const s of manifest.sprites) console.log(`  ${s.id}: ${s.w}x${s.h}, ${s.colors} colours`);
}
