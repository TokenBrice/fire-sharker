#!/usr/bin/env node
// Core Sector 2 ("Azure Armada") Track L decorative landmark pack (task b1).
// Run: `node tools/spritegen/buildCoreS2Landmarks.ts [--preview <dir>]`
// Writes `assets/sprites/core_s2-landmarks/{landmarks.png,manifest.json}` (schema v1, top-left anchored,
// pixelScale: 1, silhouette: false, baked 45-deg lower-right hard cast shadow in #0b0d1a alpha 150).
// Every sprite uses <= 16 colours, zero forbidden bullet-band pixels, zero hazard yellow, and never mimics
// any destructible enemy structure (coastal_battery, fuel_depot, bomb_depot, destructible_hangar).

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, scaleNearest } from '../gfx/png.mjs';
import { box, lathe, ngon, prism, rect, type Mesh, type P2 } from './mesh.ts';
import { render, type Decal, type Frame, type RenderSpec } from './render.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, { values: ['--preview'] });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT_DIR = resolve(ROOT, 'assets/sprites/core_s2-landmarks');
const PREFIX = 'v8p_lm_cs2_';
const GENERATOR = 'tools/spritegen/buildCoreS2Landmarks.ts v1 (Track L)';

const SHADOW_RGBA: readonly [number, number, number, number] = [0x0b, 0x0d, 0x1a, 150];

interface LandmarkDef {
  readonly type: string;
  readonly spec: RenderSpec;
  readonly shadowDx: number;
  readonly shadowDy: number;
  readonly foamRing?: boolean;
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

/** 1. Coastal range beacon / naval lighthouse tower on an armored octagonal concrete plinth. */
function buildBeaconTower(): { mesh: Mesh; decals: Decal[] } {
  const mesh: Mesh = [
    // Heavy octagonal concrete foundation plinth
    ...prism(ngon(0, 2, 11, 10, 8, Math.PI / 8), 0, 5, { mat: 'navy_grey', topScale: 0.88 }),
    // Lower masonry base collar
    ...prism(ngon(0, 1, 7.6, 7.0, 10), 5, 11, { mat: 'concrete', topScale: 0.88, bias: 0 }),
    // Tapered white-ivory lighthouse shaft (sunlit white band)
    ...prism(ngon(0, 0, 6.4, 5.8, 12), 11, 21, { mat: 'livery_ivory', topScale: 0.86, bias: 1 }),
    // Muted maritime oxide stripe
    ...prism(ngon(0, -1, 5.4, 5.0, 12), 21, 27, { mat: 'rust', topScale: 0.9, bias: 1 }),
    // Upper gallery deck ring
    ...prism(ngon(0, -2, 6.5, 6.0, 12), 27, 30, { mat: 'steel', topScale: 1.0 }),
    // Lantern glass drum
    ...prism(ngon(0, -2, 4.2, 3.9, 10), 30, 35, { mat: 'glass', topScale: 0.96, bias: 1 }),
    // Domed slate-metal cupola cap + finial
    ...prism(ngon(0, -2, 4.6, 4.2, 10), 35, 39, { mat: 'navy_grey', topScale: 0.35, bias: 1 }),
    // Attached small concrete equipment annex on west flank
    ...box(-10, -2, -5, 6, 0, 7, { mat: 'concrete', topScale: 0.92 }),
  ];
  const decals: Decal[] = [
    { at: [0, -2, 35], px: [[0, 0, 'livery_ivory', 4], [-1, 0, 'glass', 3]] },
  ];
  return { mesh, decals };
}

/** 2. Dockyard gantry jib crane on steel rails with lattice boom and concrete counterweight. */
function buildGantryCrane(): { mesh: Mesh; decals: Decal[] } {
  const mesh: Mesh = [
    // Twin steel rail sleepers
    ...box(-12, -10, -9, 12, 0, 2, { mat: 'dark_metal' }),
    ...box(9, -10, 12, 12, 0, 2, { mat: 'dark_metal' }),
    // Portal gantry bridge frame
    ...box(-12, -5, 12, 7, 2, 7, { mat: 'navy_grey', topScale: 0.92 }),
    // Turntable drum
    ...prism(ngon(-1, 1, 6.2, 6.2, 10), 7, 11, { mat: 'dark_metal', topScale: 0.94 }),
    // Operator machinery house (slate-steel + weathered rust roof panel)
    ...box(-7, -4, 5, 6, 11, 18, { mat: 'steel', topScale: 0.94 }),
    ...box(-5, -3, 3, 2, 18, 20, { mat: 'rust', topScale: 0.9 }),
    // Rear concrete counterweight block
    ...box(-10, 4, -2, 9, 12, 17, { mat: 'concrete', topScale: 0.92 }),
    // Angled steel jib boom reaching upper-right (over dock slipway)
    ...prism(translate2(rotate2(rect(-2.2, -16, 2.2, 2), 0.58), 5, -3), 15, 22, {
      mat: 'rust', topScale: [0.6, 0.96], topShift: [3, -2],
    }),
    // Boom tip pulley sheave block
    ...box(11, -15, 15, -11, 20, 24, { mat: 'dark_metal', topScale: 0.85 }),
    // Twin diagonal stay cables (thin dark bars from cab roof to boom)
    ...prism(translate2(rotate2(rect(-0.8, -12, 0.8, 1), 0.55), 3, -3), 20, 22, { mat: 'dark_metal' }),
  ];
  return { mesh, decals: [] };
}

/** 3. Naval coastal air-search radar mast on a recessed concrete pad (replaces legacy prop_rock_0). */
function buildRadarMast(): { mesh: Mesh; decals: Decal[] } {
  const mesh: Mesh = [
    // Concrete foundation pad with corner bollards
    ...box(-10, -8, 10, 10, 0, 3, { mat: 'navy_grey', topScale: 0.95 }),
    // Operations generator hut on lower-left corner
    ...box(-9, 1, 0, 9, 3, 9, { mat: 'concrete', topScale: 0.9 }),
    ...box(-8, 2, -2, 6, 9, 10.5, { mat: 'dark_metal' }),
    // Tapered steel lattice pylon tower
    ...prism(rect(-5, -6, 5, 4), 3, 18, { mat: 'steel', topScale: 0.52 }),
    // Pedestal collar
    ...prism(ngon(0, -1, 3.2, 3.2, 8), 18, 23, { mat: 'dark_metal', topScale: 0.9 }),
    // Wide curved maritime search radar reflector bar (angled cleanly)
    ...prism(translate2(rotate2(rect(-11, -2.5, 11, 2.5), -0.35), 0, -2), 23, 28, {
      mat: 'livery_ivory', topScale: [0.95, 0.72],
    }),
    // Weathered rust feedhorn cross-brace & tip pods (muted so it never out-contrasts enemies)
    ...prism(translate2(rotate2(rect(-9, -1.0, 9, 1.0), -0.35), 0, -2), 28, 30, { mat: 'rust' }),
  ];
  return { mesh, decals: [] };
}

/** 4. Tropical sunlit atoll palm grove (cluster of 3 staggered palms, replaces legacy island_palm). */
function buildPalmGrove(): { mesh: Mesh; decals: Decal[] } {
  const mesh: Mesh = [];
  const palm = (cx: number, cy: number, zTop: number, rFrond: number, phase: number) => {
    // Slightly curved timber trunk
    mesh.push(...prism(ngon(cx, cy, 2.0, 2.0, 6), 0, zTop * 0.65, {
      mat: 'teak', topScale: 0.78, topShift: [1.2, -1.2],
    }));
    // 6 radiating arched palm fronds
    for (let k = 0; k < 6; k++) {
      const ang = phase + (k / 6) * Math.PI * 2;
      const frondPoly: P2[] = [
        [0, -1.5],
        [rFrond * 0.55, -2.3],
        [rFrond, 0],
        [rFrond * 0.55, 2.3],
        [0, 1.5],
      ];
      const worldPoly = translate2(rotate2(frondPoly, ang), cx + 1.2, cy - 1.2);
      mesh.push(...prism(worldPoly, zTop * 0.65, zTop + (k % 2 ? 1.5 : 0), {
        mat: k % 2 === 0 ? 'pickup_emerald' : 'olive',
        topScale: 0.72,
        bias: k % 2 === 0 ? -1 : 0,
      }));
    }
    // Crown center nut cluster
    mesh.push(...prism(ngon(cx + 1.2, cy - 1.2, 2.2, 2.2, 6), zTop, zTop + 2.5, { mat: 'teak' }));
  };
  palm(-5, -3, 15, 9.5, 0.2);
  palm(6, 3, 13, 8.5, 0.75);
  palm(-3, 7, 11, 7.2, 1.3);
  return { mesh, decals: [] };
}

/** 5. Moored passive flat-deck naval supply lighter barge (no turrets, replaces legacy prop_rock_1). */
function buildSupplyBarge(): { mesh: Mesh; decals: Decal[] } {
  const hull: P2[] = [
    [-7, -15], [7, -15], [9, -11], [9, 13], [6, 16], [-6, 16], [-9, 13], [-9, -11],
  ];
  const mesh: Mesh = [
    // Low blunt pontoon hull
    ...prism(hull, 0, 5, { mat: 'navy_grey', topScale: 0.92 }),
    // Inner timber cargo deck
    ...box(-6.5, -12, 6.5, 13, 5, 6.5, { mat: 'teak', topScale: 0.96 }),
    // Tarped supply crates (canvas cream & olive tarps — clearly passive cargo)
    ...box(-5.5, -9.5, 1.5, -2.5, 6.5, 11, { mat: 'canvas_cream', topScale: 0.9 }),
    ...box(-5.5, -1.0, 4.5, 5.5, 6.5, 10.5, { mat: 'olive', topScale: 0.9 }),
    ...box(2.0, -9.0, 5.5, -3.5, 6.5, 9.5, { mat: 'rust', topScale: 0.88 }),
    // Tiny stern wheelhouse cabin
    ...box(-4.5, 8.0, 4.5, 13.0, 6.5, 11.5, { mat: 'steel', topScale: 0.88 }),
    ...box(-3.2, 8.6, 3.2, 10.2, 11.5, 12.5, { mat: 'glass' }),
    // Port/starboard rubber mooring fenders
    ...box(-9.8, -8, -8.5, -4, 1, 4.5, { mat: 'dark_metal' }),
    ...box(-9.8, 3, -8.5, 7, 1, 4.5, { mat: 'dark_metal' }),
    ...box(8.5, -8, 9.8, -4, 1, 4.5, { mat: 'dark_metal' }),
    ...box(8.5, 3, 9.8, 7, 1, 4.5, { mat: 'dark_metal' }),
  ];
  return { mesh, decals: [] };
}

/** 6. Weathered volcanic basalt offshore sea-stack rock spire (asymmetric twin crag with surf apron). */
function buildSeaStack(): { mesh: Mesh; decals: Decal[] } {
  const basePoly: P2[] = [
    [-12, -1], [-9, -8], [-2, -10], [5, -6], [11, -3], [12, 4], [6, 9], [-3, 10], [-10, 6],
  ];
  const westCrag: P2[] = [
    [-9, 0], [-6, -7], [0, -7], [3, -1], [1, 5], [-6, 5],
  ];
  const peakA: P2[] = [
    [-6, -1], [-3, -5], [1, -3], [0, 2], [-5, 2],
  ];
  const eastCrag: P2[] = [
    [2, -2], [8, -2], [10, 3], [6, 7], [1, 5],
  ];
  const mesh: Mesh = [
    // Broad jagged basalt reef shelf
    ...prism(basePoly, 0, 5, { mat: 'navy_grey', topScale: 0.92 }),
    // West main crag terrace + sharp sunlit spire
    ...prism(westCrag, 5, 11, { mat: 'concrete', topScale: 0.8 }),
    ...prism(peakA, 11, 18, { mat: 'concrete', topScale: 0.45, topShift: [-1, -1], bias: 1 }),
    // East secondary shoulder rock + sunlit cap
    ...prism(eastCrag, 4, 10, { mat: 'steel', topScale: 0.72, topShift: [-0.5, -0.5] }),
    ...prism(ngon(5.5, 2.5, 2.8, 2.4, 5), 10, 14, { mat: 'concrete', topScale: 0.45 }),
  ];
  return { mesh, decals: [] };
}

const LANDMARKS: readonly LandmarkDef[] = [
  {
    type: 'beacon_tower',
    spec: { w: 32, h: 42, ax: 14, ay: 26, oblique: 0.36, contrast: 'punchy', castShadow: true, maxColours: 14 },
    shadowDx: 6, shadowDy: 6,
    build: buildBeaconTower,
  },
  {
    type: 'gantry_crane',
    spec: { w: 42, h: 44, ax: 18, ay: 26, oblique: 0.34, contrast: 'punchy', castShadow: true, maxColours: 14 },
    shadowDx: 6, shadowDy: 6,
    build: buildGantryCrane,
  },
  {
    type: 'radar_mast',
    spec: { w: 34, h: 42, ax: 15, ay: 26, oblique: 0.36, contrast: 'punchy', castShadow: true, maxColours: 14 },
    shadowDx: 6, shadowDy: 6,
    build: buildRadarMast,
  },
  {
    type: 'palm_grove',
    spec: { w: 34, h: 34, ax: 15, ay: 18, oblique: 0.32, contrast: 'punchy', castShadow: true, maxColours: 12 },
    shadowDx: 5, shadowDy: 5,
    build: buildPalmGrove,
  },
  {
    type: 'supply_barge',
    spec: { w: 28, h: 42, ax: 13, ay: 20, oblique: 0.28, contrast: 'punchy', castShadow: true, maxColours: 14 },
    shadowDx: 4, shadowDy: 4,
    build: buildSupplyBarge,
  },
  {
    type: 'sea_stack',
    spec: { w: 34, h: 34, ax: 15, ay: 18, oblique: 0.32, contrast: 'punchy', castShadow: true, maxColours: 12 },
    shadowDx: 5, shadowDy: 5,
    foamRing: true,
    build: buildSeaStack,
  },
];

/**
 * Trim opaque bounds, add a baked 45-deg lower-right hard cast shadow (#0b0d1a alpha 150) and optional sea foam
 * skirt (for open-water pieces), returning a tight top-left-anchored RGBA buffer.
 */
function finishLandmark(frame: Frame, shadowDx: number, shadowDy: number, foamRing = false): { w: number; h: number; rgba: Uint8Array; colors: number } {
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
  const pad = foamRing ? 2 : 0;
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  const w = bw + shadowDx + pad * 2;
  const h = bh + shadowDy + pad * 2;
  const rgba = new Uint8Array(w * h * 4);
  const opaque = new Uint8Array(w * h);

  // Copy opaque body first into mask
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const so = ((y0 + y) * frame.w + (x0 + x)) * 4;
      if (frame.rgba[so + 3]! === 0) continue;
      opaque[(y + pad) * w + (x + pad)] = 1;
    }
  }

  // 1. Optional baked surf foam skirt (organic scalloped white surf around open-water sea stacks)
  if (foamRing) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (opaque[y * w + x]) continue;
        let minD = 9;
        for (let dy = -3; dy <= 3; dy++) {
          for (let dx = -3; dx <= 3; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || nx >= w || ny < 0 || ny >= h || !opaque[ny * w + nx]) continue;
            const d = Math.hypot(dx, dy);
            if (d < minD) minD = d;
          }
        }
        const wave = Math.sin(x * 0.7 + y * 0.5) * 0.65;
        if (minD <= 1.25) rgba.set([0xe2, 0xf2, 0xfa, 235], (y * w + x) * 4);
        else if (minD + wave <= 2.15) rgba.set([0x8e, 0xcb, 0xe6, 185], (y * w + x) * 4);
      }
    }
  }

  // 2. Baked 45-deg lower-right hard cast shadow (same #0b0d1a alpha 150 across all stage landmark kits)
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

  // 3. Opaque body on top + count opaque colours
  const colours = new Set<number>();
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const so = ((y0 + y) * frame.w + (x0 + x)) * 4;
      if (frame.rgba[so + 3]! === 0) continue;
      const r = frame.rgba[so]!;
      const g = frame.rgba[so + 1]!;
      const b = frame.rgba[so + 2]!;
      colours.add((r << 16) | (g << 8) | b);
      rgba.set([r, g, b, 255], ((y + pad) * w + (x + pad)) * 4);
    }
  }
  return { w, h, rgba, colors: colours.size };
}

function buildAll() {
  const sprites = LANDMARKS.map((def) => {
    const { mesh, decals } = def.build();
    const frame = render(mesh, def.spec, decals ?? []);
    const fin = finishLandmark(frame, def.shadowDx, def.shadowDy, def.foamRing);
    return { def, ...fin };
  });

  // Pack onto one neat PNG sheet with 2 px gutter
  const GAP = 2;
  const MAX_W = 220;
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
    note: 'Decorative Core Sector 2 (Azure Armada) Track L set-pieces, top-left anchored, hard cast shadow baked (#0b0d1a, alpha 150). Map anchors v8_landmark_<type> resolve to v8p_lm_cs2_<type>.',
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
      tags: ['landmark', 'decorative', 'core_s2', p.def.type],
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
    writeFileSync(resolve(dir, 'core_s2-landmarks-1x.png'), png);
    writeFileSync(resolve(dir, 'core_s2-landmarks-4x.png'), encodePng(scaleNearest(sheet, 4)));
  }
  console.log(`${manifest.sprites.length} Core S2 landmarks -> ${OUT_DIR}/landmarks.png (${sheet.width}x${sheet.height})`);
  for (const s of manifest.sprites) console.log(`  ${s.id}: ${s.w}x${s.h}, ${s.colors} colours`);
}
