#!/usr/bin/env node
// Geothermal works (Core Sector 7). The four late Core packs share this Track L sheet writer.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { encodePng, scaleNearest } from '../gfx/png.mjs';
import { recastSilhouetteShadow } from '../artgen/landmarkShadow.mjs';
import { box, ngon, prism, rect, type Mesh } from './mesh.ts';
import { render, type Decal } from './render.ts';

export interface Landmark {
  type: string;
  shadow: number;
  mesh: Mesh;
  decals?: Decal[];
  canvas?: { w: number; h: number; ax: number; ay: number };
}

export function writeLandmarks(n: number, landmarks: Landmark[]) {
  const dir = fileURLToPath(new URL(`../../assets/sprites/core_s${n}-landmarks/`, import.meta.url));
  const images = landmarks.map(({ type, shadow, mesh, decals, canvas }) => {
    const f = render(mesh, {
      w: canvas?.w ?? 76,
      h: canvas?.h ?? 84,
      ax: canvas?.ax ?? 38,
      ay: canvas?.ay ?? 50,
      castShadow: true,
      oblique: 0.42,
      contrast: 'punchy',
      maxColours: 15,
      shadowReach: 180,
    }, decals);
    const img = recastSilhouetteShadow({ width: f.w, height: f.h, data: f.rgba }, shadow);
    const colors = new Set<number>();
    for (let p = 0; p < img.data.length; p += 4) {
      if (img.data[p + 3] === 255) colors.add((img.data[p]! << 16) | (img.data[p + 1]! << 8) | img.data[p + 2]!);
    }
    if (colors.size > 15 || !colors.size) throw new Error(`${type} has ${colors.size} colours`);
    return { ...img, type, colors: colors.size };
  });
  const width = images.reduce((w, i) => w + i.width + 2, 2);
  const height = Math.max(...images.map(i => i.height)) + 4;
  const sheet = { width, height, data: new Uint8Array(width * height * 4) };
  let cursor = 2;
  const sprites = images.map(({ width: w, height: h, data, type, colors }) => {
    const x = cursor;
    cursor += w + 2;
    for (let j = 0; j < h; j++) {
      sheet.data.set(data.subarray(j * w * 4, (j + 1) * w * 4), ((2 + j) * width + x) * 4);
    }
    return {
      id: `v8p_lm_cs${n}_${type}`, x, y: 2, w, h, anchorX: 0, anchorY: 0,
      layer: 'L0_Terrain', pixelScale: 1, silhouette: false, colors,
      tags: ['landmark', 'decorative', `core_s${n}`, type],
    };
  });
  const png = encodePng(sheet);
  const manifest = {
    version: 1, generator: `tools/spritegen/buildCoreS${n}Landmarks.ts v2 (Track L)`,
    image: 'landmarks.png', imageSha256: createHash('sha256').update(png).digest('hex'), sprites,
  };
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, manifest.image), png);
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
  const preview = process.argv.indexOf('--preview');
  if (preview > 0) {
    const path = resolve(process.argv[preview + 1]!);
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, `core_s${n}-landmarks-4x.png`), encodePng(scaleNearest(sheet, 4)));
  }
  console.log(`core_s${n} ${sprites.length} landmarks ${width}x${height} sha256=${manifest.imageSha256}`);
  for (const s of sprites) console.log(`  ${s.id}: ${s.w}x${s.h} (${s.colors} colours)`);
}

export function drum(x: number, y: number, r: number, z: number, top: number, mat: string, scale = 1, bias = 0) {
  return prism(ngon(x, y, r, r, 12), z, top, { mat, topScale: scale, bias });
}

const dark = 'dark_metal', metal = 'steel', copper = 'crane_oxide', iron = 'foundry_iron';

function vents(): Mesh {
  const mesh: Mesh = [
    ...prism(ngon(0, 1, 21, 18, 8, Math.PI / 8), 0, 5, { mat: iron, topScale: 0.92 }),
    ...box(-18, -12, 18, 13, 5, 9, { mat: dark, topScale: 0.94 }),
    ...[-15, 15].flatMap(x => box(x - 2, -10, x + 2, 10, 5, 13, { mat: metal })),
  ];
  for (const [x, y, h, r] of [[-9, 4, 21, 6.2], [8, 3, 27, 6.5], [-1, -7, 36, 7.2]] as const) {
    mesh.push(
      ...drum(x, y, r + 1.2, 9, 13, dark),
      ...drum(x, y, r, 13, h, copper, 0.78),
      ...drum(x, y, r * 0.92, h, h + 3, metal),
      ...drum(x, y, r * 0.62, h + 3, h + 4.5, dark),
      ...drum(x, y, r * 0.38, h + 4.5, h + 5.5, 'livery_red', 1, 1),
    );
  }
  // Connecting thermal manifold bridge
  mesh.push(...box(-9, 1, 8, 5, 16, 19, { mat: metal }), ...box(-3, -6, 2, 4, 21, 24, { mat: copper }));
  return mesh;
}

function monolith(): Mesh {
  const mesh: Mesh = [
    // Stepped basalt scree plinth
    ...prism(ngon(0, 2, 22, 17, 7, 0.2), 0, 5, { mat: iron, topScale: 0.88 }),
    ...prism(ngon(4, 5, 16, 12, 6, 0.4), 5, 10, { mat: dark, topScale: 0.84 }),
  ];
  for (const [x, y, h, r] of [
    [-12, 3, 24, 6.5], [9, -4, 34, 7.2], [13, 7, 17, 5.5], [-3, 9, 21, 7.0],
    [-4, -4, 48, 8.5], [-13, -7, 19, 5.2], [4, 2, 29, 6.0],
  ] as const) {
    mesh.push(
      ...prism(ngon(x, y, r, r, 6, 0.27), 4, h, { mat: iron, bias: 1, topScale: 0.82, topShift: [-2, 0] }),
      ...prism(ngon(x - 2, y, r * 0.8, r * 0.8, 6, 0.27), h, h + 3, { mat: dark, topScale: 0.84, bias: 1 }),
    );
  }
  return mesh;
}

function seismicTower(): Mesh {
  const mesh: Mesh = [
    ...box(-16, -14, 16, 14, 0, 5, { mat: iron, topScale: 0.94 }),
    ...drum(0, 0, 14, 5, 10, dark, 0.9),
    // Armored telemetry cab at base
    ...box(-12, 3, 12, 12, 5, 14, { mat: metal, topScale: 0.92 }),
    ...box(-8, 10, 8, 13, 8, 12, { mat: 'glass', bias: 1 }),
  ];
  for (const x of [-11, 11]) {
    mesh.push(...prism(rect(x - 2.5, -5, x + 2.5, 5), 10, 44, { mat: metal, topShift: [-0.65 * x, 0] }));
  }
  for (const z of [14, 25, 36, 44]) {
    const w = 15 - z / 4.5;
    mesh.push(...box(-w, -4.5, w, 4.5, z, z + 2.5, { mat: copper, bias: 1 }));
  }
  return [
    ...mesh,
    ...drum(0, 0, 3.2, 46, 56, metal, 0.7),
    ...drum(0, 0, 5.5, 51, 53, copper),
    ...drum(0, 0, 2.2, 56, 62, 'livery_red', 1, 1),
  ];
}

function coolantSilo(): Mesh {
  return [
    ...box(-19, -15, 19, 15, 0, 5, { mat: dark, topScale: 0.96 }),
    ...[-17, 17].flatMap(x => box(x - 2, -14, x + 2, 14, 5, 9, { mat: metal })),
    // Primary large teal coolant tank
    ...drum(-5, -1, 12, 5, 29, 'gunship_teal', 0.98, 1),
    ...drum(-5, -1, 12.6, 12, 15, metal),
    ...drum(-5, -1, 12.6, 21, 24, metal),
    ...drum(-5, -1, 11.5, 29, 34, metal, 0.55),
    ...drum(-5, -1, 5, 34, 37, dark),
    // Secondary high-pressure reserve cylinder
    ...drum(11, 3, 7.5, 5, 24, 'gunship_teal', 0.95),
    ...drum(11, 3, 8, 14, 17, copper),
    ...drum(11, 3, 7, 24, 27, metal, 0.6),
    // Overhead catwalk & copper transfer pipe
    ...box(-6, -2, 12, 4, 27, 30, { mat: copper, bias: 1 }),
    ...box(-16, 9, 16, 13, 5, 11, { mat: iron }),
    ...[-10, 0, 10].flatMap(x => drum(x, 11, 2, 11, 15, copper)),
  ];
}

function lavaCrane(): Mesh {
  return [
    ...box(-18, -14, 18, 15, 0, 5, { mat: iron, topScale: 0.96 }),
    ...drum(-7, 4, 11, 5, 11, dark, 0.85),
    ...drum(-7, 4, 8, 11, 22, metal),
    // Turret cab + counterweight
    ...box(-19, -2, -1, 12, 21, 30, { mat: copper, bias: 1, topScale: 0.9 }),
    ...box(-17, 8, -5, 13, 24, 28, { mat: 'glass', bias: 1 }),
    ...box(-21, -4, -14, 9, 22, 29, { mat: dark }),
    // Twin lattice jib boom extending north-east
    ...prism(rect(-6, -2, -1, 4), 24, 41, { mat: metal, topShift: [20, -13] }),
    ...prism(rect(-1, 1, 3, 6), 24, 41, { mat: metal, topShift: [20, -13] }),
    ...box(13, -12, 18, -7, 38, 43, { mat: copper, bias: 1 }),
    // Suspended molten crucible
    ...box(14, -11, 16, -9, 11, 39, { mat: dark }),
    ...drum(15, -10, 6.5, 4, 12, copper),
    ...drum(15, -10, 4.2, 12, 14, 'livery_red', 1, 1),
  ];
}

function pipeManifold(): Mesh {
  return [
    ...box(-20, -14, 20, 14, 0, 5, { mat: dark, topScale: 0.97 }),
    ...[-8, 0, 8].flatMap(y => [
      ...box(-21, y - 2.4, 21, y + 2.4, 5, 11, { mat: copper, topScale: [1, 0.65] }),
      ...[-15, 0, 15].flatMap(x => box(x - 1.5, y - 3.2, x + 1.5, y + 3.2, 4.5, 12.2, { mat: metal })),
    ]),
    // Raised central pressure header & valve house
    ...box(-9, -11, 9, 11, 11, 17, { mat: metal, topScale: 0.92 }),
    ...drum(0, -1, 7.5, 17, 23, iron),
    ...drum(0, -1, 5.2, 23, 26, 'livery_red', 1, 1),
    ...box(-1.5, -5, 1.5, 3, 26, 28, { mat: metal }),
    // Coolant return manifold on north flank
    ...[-12, 12].flatMap(x => drum(x, -10, 3.5, 5, 16, 'gunship_teal', 0.9)),
  ];
}

function magmaSluice(): Mesh {
  return [
    // Heavy dressed-basalt + bolted steel thermal gatehouse
    ...box(-20, -15, 20, 15, 0, 6, { mat: iron, topScale: 0.95 }),
    ...[-14, 14].flatMap(x => [
      ...box(x - 5, -13, x + 5, 13, 6, 22, { mat: metal, topScale: 0.86 }),
      ...box(x - 4, -10, x + 4, 10, 22, 27, { mat: dark, topScale: 0.82 }),
    ]),
    // Recessed sluice channel with glowing blast louvers
    ...box(-9, -11, 9, 11, 6, 10, { mat: dark }),
    ...[-7, -2, 3, 8].flatMap(y => box(-8.5, y - 1.2, 8.5, y + 1.2, 10, 14, { mat: copper, bias: 1 })),
    // Overhead winch bridge spanning the gate
    ...box(-18, -5, 18, 5, 21, 26, { mat: copper, topScale: 0.94 }),
    ...box(-16, -3, 16, 3, 26, 29, { mat: metal }),
    ...drum(0, 0, 4.5, 29, 34, dark),
    ...drum(0, 0, 2.5, 34, 36, 'livery_red', 1, 1),
  ];
}

function slagKiln(): Mesh {
  return [
    // Rotary volcanic smelter furnace with arched hood & twin stacks
    ...box(-20, -15, 20, 15, 0, 5, { mat: dark, topScale: 0.96 }),
    // Arched smelter body
    ...box(-16, -11, 10, 11, 5, 14, { mat: iron, topScale: 0.94 }),
    ...box(-15, -8, 9, 8, 14, 21, { mat: copper, topScale: 0.88 }),
    ...[-11, -3, 5].flatMap(x => box(x - 1.4, -11.5, x + 1.4, 11.5, 5, 22, { mat: metal })),
    // Slag pouring chute on south face
    ...box(-7, 9, 3, 16, 5, 11, { mat: metal }),
    ...box(-5, 10, 1, 15, 11, 12.5, { mat: 'livery_red', bias: 1 }),
    // Twin tall exhaust chimneys on east side
    ...drum(13, -7, 5.2, 5, 35, iron, 0.78),
    ...drum(13, -7, 4.6, 35, 38, copper),
    ...drum(13, 6, 4.8, 5, 29, iron, 0.8),
    ...drum(13, 6, 4.2, 29, 32, metal),
  ];
}

const landmarks: Landmark[] = [
  { type: 'geothermal_vent', shadow: 7, mesh: vents() },
  { type: 'basalt_monolith', shadow: 10, mesh: monolith() },
  { type: 'coolant_silo', shadow: 8, mesh: coolantSilo() },
  {
    type: 'seismic_tower',
    shadow: 11,
    mesh: seismicTower(),
    decals: [{ at: [0, 4, 25], px: [[-1, 0, 'steel', 3], [0, 0, 'steel', 3], [1, 0, 'steel', 3]] }],
  },
  { type: 'lava_crane', shadow: 8, mesh: lavaCrane() },
  { type: 'pipe_manifold', shadow: 6, mesh: pipeManifold() },
  { type: 'magma_sluice', shadow: 8, mesh: magmaSluice() },
  { type: 'slag_kiln', shadow: 9, mesh: slagKiln() },
];

if (import.meta.url === `file://${process.argv[1]}`) writeLandmarks(7, landmarks);
