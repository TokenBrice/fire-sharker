#!/usr/bin/env node
// Geothermal works & Volcanic Caldera set-pieces (Core Sector 7).
// Exports shared `writeLandmarks`, `drum`, and `Landmark` used by Core S8–S10 landmark builders.
// Core S7 upgrades 6 hero volcanic landmarks to Nano Banana 3 (`nb3_sources/`) alongside 4 Track L
// industrial structures (10 landmarks total), all with unified `#0b0d1a @ 150` 45-degree SE shadows.
//
// Usage:
//   node tools/spritegen/buildCoreS7Landmarks.ts --ingest   # raw NB3 -> nb3_sources/ -> landmarks.png + manifest.json
//   node tools/spritegen/buildCoreS7Landmarks.ts            # deterministic offline rebuild
//   node tools/spritegen/buildCoreS7Landmarks.ts --check    # verify byte-identical offline rebuild
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { encodePng, readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import { isForbiddenMagenta, rgbToHsv } from '../artgen/clean.mjs';
import { recastSilhouetteShadow } from '../artgen/landmarkShadow.mjs';
import { auditAsset, decodeImageAny, floodKeyBackground, NB3_RAW_ROOT } from '../artgen/nb3.mjs';
import { keyChromaGreen, snapHighResToUnit } from '../artgen/enemies/build_nb3_core_s7_units.mjs';
import { box, ngon, prism, rect, type Mesh } from './mesh.ts';
import { render, type Decal } from './render.ts';

export interface Landmark {
  type: string;
  shadow: number;
  mesh: Mesh;
  decals?: Decal[];
  canvas?: { w: number; h: number; ax: number; ay: number };
}

interface Nb3LandmarkSpec {
  readonly type: string;
  readonly raw: string;
  readonly bg: 'green' | 'white';
  readonly w: number;
  readonly h: number;
  readonly shadow: number;
  readonly palette: readonly string[];
  readonly accents: readonly string[];
}

const S7_LM_DIR = fileURLToPath(new URL('../../assets/sprites/core_s7-landmarks/', import.meta.url));
const S7_NB3_DIR = join(S7_LM_DIR, 'nb3_sources');
const S7_RAW_DIR = join(NB3_RAW_ROOT, 'core-s7/landmarks');

// Curated <= 15-color volcanic landmark palettes (zero hazard yellow, zero bullet-band magenta)
const LM_PALETTES = {
  volcanic_vent: [
    '#0b0d1a',
    '#1c171a', '#2e2624', '#4f4038', '#9c7a5c', // basalt stonework
    '#252c39', '#414a5a', '#677284', '#a2adbb', // steel collars
    '#581d15', '#8c301e', '#bb5330', '#e5925e', // copper stacks
    '#b84410', '#e0821c',                       // molten fumarole glow (h <= 32, zero hazard yellow!)
  ],
  basalt_spire: [
    '#0b0d1a',
    '#191724', '#2a2734', '#3b3640', '#4a4248', '#60545a', '#736563', '#927d6e', '#b8a287', // core_s7 basalt ramp
    '#1c171a', '#2e2624', '#4f4038', '#677284', // dark basalt shadow & highlight
  ],
  caldera_fissure: [
    '#0b0d1a',
    '#191724', '#2a2734', '#3b3640', '#4a4248', '#60545a', '#736563', '#927d6e', // stepped basalt ledges
    '#2e1e24', '#581d15', '#8c301e', '#b84410', '#e0821c',                       // deep fissure magma glow
  ],
  slag_foundry: [
    '#0b0d1a',
    '#1c171a', '#2e2624', '#4f4038', '#9c7a5c', // foundry iron & basalt basin
    '#252c39', '#414a5a', '#677284', '#a2adbb', // riveted steel piers / boom
    '#581d15', '#8c301e', '#bb5330', '#e5925e', // hammered copper vat / cab
    '#b84410', '#e0821c',                       // molten slag pour
  ],
  coolant_teal: [
    '#0b0d1a',
    '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', // riveted steel pad & bands
    '#0f242c', '#1c4752', '#2c707a', '#4ca0a4', '#8ed4cc', // muted gunship_teal tanks
    '#581d15', '#8c301e', '#bb5330', '#e5925e',            // copper overhead pipe
  ],
} as const;

const S7_NB3_SPECS: readonly Nb3LandmarkSpec[] = [
  {
    type: 'geothermal_vent', raw: 'lm_geothermal_vent.jpg', bg: 'green', w: 46, h: 48, shadow: 7,
    palette: LM_PALETTES.volcanic_vent, accents: ['#e0821c', '#b84410', '#e5925e'],
  },
  {
    type: 'basalt_monolith', raw: 'lm_basalt_monolith.jpg', bg: 'green', w: 46, h: 52, shadow: 10,
    palette: LM_PALETTES.basalt_spire, accents: ['#b8a287', '#927d6e'],
  },
  {
    type: 'coolant_silo', raw: 'lm_coolant_silo.jpg', bg: 'white', w: 44, h: 42, shadow: 8,
    palette: LM_PALETTES.coolant_teal, accents: ['#4ca0a4', '#8ed4cc', '#e5925e', '#bb5330'],
  },
  {
    type: 'lava_crane', raw: 'lm_lava_crane.jpg', bg: 'green', w: 48, h: 50, shadow: 8,
    palette: LM_PALETTES.slag_foundry, accents: ['#e0821c', '#e5925e', '#a2adbb'],
  },
  {
    type: 'caldera_fissure', raw: 'lm_caldera_fissure.jpg', bg: 'green', w: 46, h: 42, shadow: 5,
    palette: LM_PALETTES.caldera_fissure, accents: ['#e0821c', '#b84410', '#8c301e', '#927d6e'],
  },
  {
    type: 'slag_crucible', raw: 'lm_slag_crucible.jpg', bg: 'green', w: 46, h: 44, shadow: 8,
    palette: LM_PALETTES.slag_foundry, accents: ['#e0821c', '#b84410', '#e5925e', '#bb5330'],
  },
];

function keyLandmarkPlate(rawPath: string, bg: 'green' | 'white') {
  const raw = decodeImageAny(rawPath);
  if (bg === 'white') {
    const keyed = floodKeyBackground(raw, { tol: 26, seedRgb: [255, 255, 255] });
    // Also clear any trapped pure-white interior gaps (e.g. under pipe catwalks)
    const { width: w, height: h, data } = keyed;
    for (let i = 0; i < w * h; i++) {
      const o = i * 4;
      if (data[o + 3]! > 0 && data[o]! > 242 && data[o + 1]! > 242 && data[o + 2]! > 242) {
        data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
      }
    }
    return keyed;
  }
  const keyed = keyChromaGreen(raw);
  // Strip semi-translucent pale greenish steam puffs floating above green chroma backdrop
  const { width: w, height: h, data } = keyed;
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (data[o + 3]! === 0) continue;
    const r = data[o]!, g = data[o + 1]!, b = data[o + 2]!;
    if (g > Math.max(r, b) + 12 && g > 125) {
      data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
    }
  }
  return keyed;
}

function validateLandmarkBody(type: string, img: { width: number; height: number; data: Uint8Array }) {
  const colors = new Set<number>();
  for (let p = 0; p < img.data.length; p += 4) {
    if (img.data[p + 3]! < 255) continue;
    const r = img.data[p]!, g = img.data[p + 1]!, b = img.data[p + 2]!;
    colors.add((r << 16) | (g << 8) | b);
    if (isForbiddenMagenta(r, g, b)) throw new Error(`${type}: forbidden magenta`);
    const { h, s, v } = rgbToHsv(r, g, b);
    if (h >= 40 && h <= 62 && s > 0.6 && v > 0.7) {
      throw new Error(`${type}: forbidden hazard yellow rgb(${r},${g},${b})`);
    }
  }
  if (colors.size > 15 || !colors.size) throw new Error(`${type} has ${colors.size} colours (must be 1..15)`);
  return colors.size;
}

function ingestS7Nb3Landmarks() {
  mkdirSync(S7_NB3_DIR, { recursive: true });
  for (const spec of S7_NB3_SPECS) {
    const rawPath = join(S7_RAW_DIR, spec.raw);
    if (!existsSync(rawPath)) throw new Error(`Missing raw landmark plate: ${rawPath}`);
    const keyed = keyLandmarkPlate(rawPath, spec.bg);
    const snapped = snapHighResToUnit(keyed, spec.w, spec.h, spec.palette, {
      accentHexes: [...spec.accents],
      padPx: 1,
    });
    const audit = auditAsset(snapped);
    if (audit.orphans > 0) throw new Error(`NB3 landmark ${spec.type} orphans=${audit.orphans}`);
    validateLandmarkBody(spec.type, snapped);
    writePng(join(S7_NB3_DIR, `nb3_${spec.type}.png`), snapped);
  }
  console.log(`[INGEST] Wrote ${S7_NB3_SPECS.length} committed 1x NB3 S7 landmark sources to ${S7_NB3_DIR}`);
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
    const colors = validateLandmarkBody(type, img);
    return { ...img, type, colors };
  });
  return packAndWriteLandmarks(n, dir, images, `tools/spritegen/buildCoreS${n}Landmarks.ts v2 (Track L)`);
}

function packAndWriteLandmarks(
  n: number,
  dir: string,
  images: Array<{ width: number; height: number; data: Uint8Array; type: string; colors: number }>,
  generator: string,
  { checkOnly = false } = {},
) {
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
  const png = Buffer.from(encodePng(sheet));
  const manifest = {
    version: 1, generator,
    image: 'landmarks.png', imageSha256: createHash('sha256').update(png).digest('hex'), sprites,
  };
  const manBuf = Buffer.from(JSON.stringify(manifest, null, 1) + '\n', 'utf8');

  if (checkOnly) {
    const diskPng = existsSync(join(dir, manifest.image)) ? readFileSync(join(dir, manifest.image)) : null;
    const diskMan = existsSync(join(dir, 'manifest.json')) ? readFileSync(join(dir, 'manifest.json')) : null;
    if (!diskPng || Buffer.compare(diskPng, png) !== 0) {
      throw new Error(`core_s${n}-landmarks/landmarks.png differs from deterministic offline rebuild`);
    }
    if (!diskMan || Buffer.compare(diskMan, manBuf) !== 0) {
      throw new Error(`core_s${n}-landmarks/manifest.json differs from deterministic offline rebuild`);
    }
    console.log(`[CHECK OK] core_s${n}-landmarks: ${sprites.length} landmarks ${width}x${height} sha256=${manifest.imageSha256}`);
    return;
  }

  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, manifest.image), png);
  writeFileSync(join(dir, 'manifest.json'), manBuf);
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

function seismicTower(): Mesh {
  const mesh: Mesh = [
    ...box(-16, -14, 16, 14, 0, 5, { mat: iron, topScale: 0.94 }),
    ...drum(0, 0, 14, 5, 10, dark, 0.9),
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

function pipeManifold(): Mesh {
  return [
    ...box(-20, -14, 20, 14, 0, 5, { mat: dark, topScale: 0.97 }),
    ...[-8, 0, 8].flatMap(y => [
      ...box(-21, y - 2.4, 21, y + 2.4, 5, 11, { mat: copper, topScale: [1, 0.65] }),
      ...[-15, 0, 15].flatMap(x => box(x - 1.5, y - 3.2, x + 1.5, y + 3.2, 4.5, 12.2, { mat: metal })),
    ]),
    ...box(-9, -11, 9, 11, 11, 17, { mat: metal, topScale: 0.92 }),
    ...drum(0, -1, 7.5, 17, 23, iron),
    ...drum(0, -1, 5.2, 23, 26, 'livery_red', 1, 1),
    ...box(-1.5, -5, 1.5, 3, 26, 28, { mat: metal }),
    ...[-12, 12].flatMap(x => drum(x, -10, 3.5, 5, 16, 'gunship_teal', 0.9)),
  ];
}

function magmaSluice(): Mesh {
  return [
    ...box(-20, -15, 20, 15, 0, 6, { mat: iron, topScale: 0.95 }),
    ...[-14, 14].flatMap(x => [
      ...box(x - 5, -13, x + 5, 13, 6, 22, { mat: metal, topScale: 0.86 }),
      ...box(x - 4, -10, x + 4, 10, 22, 27, { mat: dark, topScale: 0.82 }),
    ]),
    ...box(-9, -11, 9, 11, 6, 10, { mat: dark }),
    ...[-7, -2, 3, 8].flatMap(y => box(-8.5, y - 1.2, 8.5, y + 1.2, 10, 14, { mat: copper, bias: 1 })),
    ...box(-18, -5, 18, 5, 21, 26, { mat: copper, topScale: 0.94 }),
    ...box(-16, -3, 16, 3, 26, 29, { mat: metal }),
    ...drum(0, 0, 4.5, 29, 34, dark),
    ...drum(0, 0, 2.5, 34, 36, 'livery_red', 1, 1),
  ];
}

function slagKiln(): Mesh {
  return [
    ...box(-20, -15, 20, 15, 0, 5, { mat: dark, topScale: 0.96 }),
    ...box(-16, -11, 10, 11, 5, 14, { mat: iron, topScale: 0.94 }),
    ...box(-15, -8, 9, 8, 14, 21, { mat: copper, topScale: 0.88 }),
    ...[-11, -3, 5].flatMap(x => box(x - 1.4, -11.5, x + 1.4, 11.5, 5, 22, { mat: metal })),
    ...box(-7, 9, 3, 16, 5, 11, { mat: metal }),
    ...box(-5, 10, 1, 15, 11, 12.5, { mat: 'livery_red', bias: 1 }),
    ...drum(13, -7, 5.2, 5, 35, iron, 0.78),
    ...drum(13, -7, 4.6, 35, 38, copper),
    ...drum(13, 6, 4.8, 5, 29, iron, 0.8),
    ...drum(13, 6, 4.2, 29, 32, metal),
  ];
}

const trackLFallbacks: Landmark[] = [
  {
    type: 'seismic_tower',
    shadow: 11,
    mesh: seismicTower(),
    decals: [{ at: [0, 4, 25], px: [[-1, 0, 'steel', 3], [0, 0, 'steel', 3], [1, 0, 'steel', 3]] }],
  },
  { type: 'pipe_manifold', shadow: 6, mesh: pipeManifold() },
  { type: 'magma_sluice', shadow: 8, mesh: magmaSluice() },
  { type: 'slag_kiln', shadow: 9, mesh: slagKiln() },
];

function buildS7Landmarks({ checkOnly = false } = {}) {
  const nb3ByType = new Map(S7_NB3_SPECS.map((s) => [s.type, s]));
  const tlByType = new Map(trackLFallbacks.map((l) => [l.type, l]));
  // Canonical ordered list of all 10 Core S7 landmarks (6 NB3 volcanic hero set-pieces + 4 Track L structures)
  const order = [
    'geothermal_vent',
    'basalt_monolith',
    'coolant_silo',
    'seismic_tower',
    'lava_crane',
    'pipe_manifold',
    'magma_sluice',
    'slag_kiln',
    'caldera_fissure',
    'slag_crucible',
  ];

  const images = order.map((type) => {
    const nb3 = nb3ByType.get(type);
    if (nb3) {
      const srcPath = join(S7_NB3_DIR, `nb3_${type}.png`);
      if (!existsSync(srcPath)) throw new Error(`Missing committed NB3 S7 landmark: ${srcPath}`);
      const body = readPng(srcPath);
      const bodyAudit = auditAsset(body);
      if (bodyAudit.orphans > 0) throw new Error(`${type}: body orphans=${bodyAudit.orphans}`);
      const img = recastSilhouetteShadow(body, nb3.shadow);
      const colors = validateLandmarkBody(type, img);
      return { ...img, type, colors };
    }
    const lm = tlByType.get(type)!;
    const f = render(lm.mesh, {
      w: lm.canvas?.w ?? 76,
      h: lm.canvas?.h ?? 84,
      ax: lm.canvas?.ax ?? 38,
      ay: lm.canvas?.ay ?? 50,
      castShadow: true,
      oblique: 0.42,
      contrast: 'punchy',
      maxColours: 15,
      shadowReach: 180,
    }, lm.decals);
    const img = recastSilhouetteShadow({ width: f.w, height: f.h, data: f.rgba }, lm.shadow);
    const colors = validateLandmarkBody(type, img);
    return { ...img, type, colors };
  });

  packAndWriteLandmarks(7, S7_LM_DIR, images, 'tools/spritegen/buildCoreS7Landmarks.ts v3 (NB3 + Track L)', { checkOnly });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  if (args.includes('--ingest')) ingestS7Nb3Landmarks();
  buildS7Landmarks({ checkOnly: args.includes('--check') });
}
