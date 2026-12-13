#!/usr/bin/env node
// Geothermal works. The four late Core packs share this Track L sheet writer.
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
}

export function writeLandmarks(n: number, landmarks: Landmark[]) {
  const dir = fileURLToPath(new URL(`../../assets/sprites/core_s${n}-landmarks/`, import.meta.url));
  const images = landmarks.map(({ type, shadow, mesh, decals }) => {
    const f = render(mesh, {
      w: 64, h: 72, ax: 32, ay: 44, castShadow: true, oblique: 0.42,
      contrast: 'punchy', maxColours: 15, shadowReach: 160,
    }, decals);
    const img = recastSilhouetteShadow({ width: f.w, height: f.h, data: f.rgba }, shadow);
    const colors = new Set<number>();
    for (let p = 0; p < img.data.length; p += 4) {
      if (img.data[p + 3] === 255) colors.add(img.data[p] << 16 | img.data[p + 1] << 8 | img.data[p + 2]);
    }
    if (colors.size > 16 || !colors.size) throw new Error(`${type} has ${colors.size} colours`);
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
    version: 1, generator: `tools/spritegen/buildCoreS${n}Landmarks.ts v1 (Track L)`,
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
}

export function drum(x: number, y: number, r: number, z: number, top: number, mat: string, scale = 1, bias = 0) {
  return prism(ngon(x, y, r, r, 12), z, top, { mat, topScale: scale, bias });
}

const dark = 'dark_metal', metal = 'steel', copper = 'crane_oxide';

function vents(): Mesh {
  const mesh = drum(0, 0, 14, 0, 5, 'foundry_iron', 0.9);
  for (const [x, y, h] of [[-6, 3, 11], [5, 3, 16], [-1, -5, 23]] as const) {
    mesh.push(...drum(x, y, 5, 5, h, copper, 0.75), ...drum(x, y, 5, h, h + 3, metal),
      ...drum(x, y, 3.6, h + 3, h + 4, dark), ...drum(x, y, 2.4, h + 4, h + 5, 'core_amber', 1, 1));
  }
  return mesh;
}

function monolith(): Mesh {
  const mesh: Mesh = [];
  for (const [x, y, h, r] of [[-8, 1, 17, 5], [5, -3, 26, 6], [9, 5, 10, 4], [-2, 6, 14, 6], [-3, -3, 39, 7]] as const) {
    mesh.push(...prism(ngon(x, y, r, r, 6, 0.27), 0, h, {
      mat: 'foundry_iron', bias: 1, topScale: 0.8, topShift: [-2, 0],
    }), ...prism(ngon(x - 2, y, r * 0.8, r * 0.8, 6, 0.27), h, h + 2, {
      mat: 'dark_metal', topScale: 0.8, bias: 1,
    }));
  }
  return mesh;
}

function seismicTower(): Mesh {
  const mesh = drum(0, 0, 10, 0, 5, dark);
  for (const x of [-8, 8]) {
    mesh.push(...prism(rect(x - 2, -3, x + 2, 5), 5, 33, { mat: metal, topShift: [-0.65 * x, 0] }));
  }
  for (const z of [9, 20, 32]) {
    const w = 12 - z / 5;
    mesh.push(...box(-w, -3, w, 4, z, z + 2, { mat: copper }));
  }
  return [...mesh, ...drum(0, 0, 2, 34, 52, metal), ...drum(0, 0, 2, 51, 54, 'core_amber')];
}

const landmarks: Landmark[] = [
  { type: 'geothermal_vent', shadow: 6, mesh: vents() },
  { type: 'basalt_monolith', shadow: 10, mesh: monolith() },
  { type: 'coolant_silo', shadow: 8, mesh: [
    ...box(-12, -11, 12, 11, 0, 4, { mat: dark }),
    ...drum(-1, 0, 10, 4, 23, 'gunship_teal', 1, 1), ...drum(-1, 0, 10.5, 13, 16, metal),
    ...drum(-1, 0, 10, 23, 28, metal, 0.5), ...drum(-1, 0, 4, 28, 30, dark),
    ...drum(10, 5, 2, 3, 26, copper), ...box(5, 3, 12, 6, 25, 27, { mat: copper }),
  ] },
  { type: 'seismic_tower', shadow: 11, mesh: seismicTower(), decals: [{ at: [0, 4, 23], px: [[-1, 0, 'steel', 3], [0, 0, 'steel', 3], [1, 0, 'steel', 3]] }] },
  { type: 'lava_crane', shadow: 7, mesh: [
    ...drum(-6, 3, 9, 0, 7, dark, 0.8), ...drum(-6, 3, 6, 7, 18, metal),
    ...box(-15, -1, -2, 9, 17, 24, { mat: copper, bias: 1, topScale: 0.88 }),
    ...box(-13, 6, -4, 10, 20, 23, { mat: 'glass', bias: 1 }),
    ...prism(rect(-5, -1, 0, 4), 19, 31, { mat: metal, topShift: [16, -10] }),
    ...box(12, -9, 14, -7, 7, 32, { mat: dark }), ...drum(13, -8, 5, 1, 7, copper),
    ...drum(13, -8, 3, 7, 8, 'core_amber'),
  ] },
  { type: 'pipe_manifold', shadow: 5, mesh: [
    ...box(-14, -10, 14, 10, 0, 4, { mat: dark }),
    ...[-6, 0, 6].flatMap(y => box(-16, y - 2, 16, y + 2, 4, 9, { mat: copper, topScale: [1, 0.6] })),
    ...[-11, 11].flatMap(x => box(x - 1, -10, x + 1, 10, 4, 10, { mat: metal })),
    ...drum(0, 0, 6, 7, 13, metal), ...drum(0, 0, 4, 13, 15, 'livery_red'),
    ...box(-1, -3, 1, 3, 15, 16, { mat: metal }),
  ] },
];

if (import.meta.url === `file://${process.argv[1]}`) writeLandmarks(7, landmarks);
