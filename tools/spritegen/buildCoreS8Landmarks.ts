#!/usr/bin/env node
// Core Sector 8 (Tempest Trench) landmarks: storm-battered offshore signal rigs, hydrophone arrays,
// loading platforms (<= 48 px wide to fit inside the 54 px breakwater deck), AND 3 Nano Banana 3
// listing/sinking destroyer hulks (`sinking_hulk_0..2`) with unified `#0b0d1a @ 150` SE cast shadows.
//
// Usage:
//   node tools/spritegen/buildCoreS8Landmarks.ts --ingest  # process NB3 raw hulks -> committed 1x sources + sheet
//   node tools/spritegen/buildCoreS8Landmarks.ts           # deterministic offline rebuild from committed sources
//   node tools/spritegen/buildCoreS8Landmarks.ts --check   # verify committed landmarks.png + manifest.json

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import {
  buildPaletteEntries,
  hexToRgb,
  isForbiddenMagenta,
  rgbToHex,
  rgbToHsv,
  rgbToOklab,
} from '../artgen/clean.mjs';
import {
  LANDMARK_SHADOW_ALPHA,
  LANDMARK_SHADOW_RGB,
  recastSilhouetteShadow,
} from '../artgen/landmarkShadow.mjs';
import {
  NB3_RAW_ROOT,
  cropToAlpha,
  decodeImageAny,
  eliminateAllOrphans,
  floodKeyBackground,
} from '../artgen/nb3.mjs';
import { box, ngon, prism, rect, rotZ, type Mesh } from './mesh.ts';
import { render, type Decal } from './render.ts';
import { drum, type Landmark } from './buildCoreS7Landmarks.ts';

interface RgbaImg {
  width: number;
  height: number;
  data: Uint8Array;
}

const OUT_DIR = fileURLToPath(new URL('../../assets/sprites/core_s8-landmarks/', import.meta.url));
const SRC_DIR = join(OUT_DIR, 'sources');
const RAW_DIR = join(NB3_RAW_ROOT, 'core-s8/landmarks');
const QA_DIR = join(NB3_RAW_ROOT, 'core-s8/qa');

const OUTLINE = '#0b0d1a';
const OUTLINE_RGB = hexToRgb(OUTLINE) as [number, number, number];

// Strict <= 15-color weathered naval wreck palette (units.json ramps, zero forbidden bullet band, zero hazard yellow!)
const HULK_PALETTE = [
  '#0b0d1a',
  '#141c2c', '#26344c', '#3e5270', '#607a98', '#9ab4cc', // navy_hull steel
  '#22262e', '#3c424e', '#5a6270',                       // dark_metal superstructure & breaches
  '#2e0c0e', '#6e1a1a', '#ac2e26',                       // ship_boot_red waterline keel
  '#57231a', '#8a3a22',                                  // weathered storm rust
  '#909ca8',                                             // weathered upper deck trim
];
const HULK_ENTRIES = buildPaletteEntries(HULK_PALETTE);

const NB3_HULK_SPECS = [
  { type: 'sinking_hulk_0', raw: 'sinking_hulk_0', w: 42, h: 56, shadow: 6 },
  { type: 'sinking_hulk_1', raw: 'sinking_hulk_1', w: 40, h: 52, shadow: 6 },
  { type: 'sinking_hulk_2', raw: 'sinking_hulk_2', w: 38, h: 54, shadow: 6 },
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Storm-Battered Offshore Rig Landmarks (<= 48 px wide on 54 px breakwater)
// ─────────────────────────────────────────────────────────────────────────────

const iron = 'navy_hull', steel = 'naval_steel', oxide = 'crane_oxide', white = 'ship_upper_pale', rust = 'rust';

function derrick(): Mesh {
  const mesh: Mesh = [
    ...box(-17, -14, 17, 14, 0, 5, { mat: iron, topScale: 0.96 }),
    ...box(-15, -12, 15, 12, 5, 8, { mat: steel, topScale: 0.95 }),
    // Storm-battered rusted pump shed & salt-scarred ballast box on west apron
    ...box(-15, 4, -5, 12, 8, 15, { mat: oxide, topScale: 0.92 }),
    ...box(-13, 10, -7, 13, 10, 13, { mat: 'glass', bias: 1 }),
    ...box(6, 5, 14, 11, 8, 12, { mat: rust }),
  ];
  for (const x of [-12, 12]) for (const y of [-9, 9]) {
    mesh.push(...prism(rect(x - 2, y - 2, x + 2, y + 2), 8, 50,
      { mat: steel, bias: 1, topShift: [-0.72 * x, -0.72 * y] }));
  }
  for (const z of [16, 30, 44]) {
    const w = 15 - z / 5.2;
    mesh.push(
      ...box(-w, -w + 2, w, w - 2, z, z + 3, { mat: oxide, bias: 1 }),
      ...box(1 - w, 3 - w, w - 1, w - 3, z + 3, z + 4.5, { mat: iron }),
    );
  }
  return [...mesh, ...drum(0, 0, 2.8, 48, 54, oxide), ...box(-1.2, -1.2, 1.2, 1.2, 54, 62, { mat: white })];
}

function radar(): Mesh {
  const mesh: Mesh = [
    ...box(-16, -15, 16, 15, 0, 5, { mat: iron, topScale: 0.95 }),
    ...drum(0, 1, 13, 5, 12, steel, 0.88),
    ...box(-11, 5, 11, 13, 5, 14, { mat: iron }),
    ...box(-8, 11, 8, 14, 8, 12, { mat: 'glass', bias: 1 }),
    ...drum(0, 1, 8, 12, 30, steel, 0.68),
    ...drum(0, 1, 9.5, 29, 32, oxide, 1, 1),
  ];
  const dish: Mesh = [
    ...prism(ngon(0, 0, 17, 7.5, 14), 32, 37, { mat: white, topScale: 1.14 }),
    ...prism(ngon(0, 0, 15.5, 6.2, 14), 37, 38.5, { mat: steel }),
  ];
  for (const x of [-10, -5, 0, 5, 10]) dish.push(...box(x - 0.5, -5, x + 1, 5, 38.5, 40, { mat: white, bias: 1 }));
  return [...mesh, ...rotZ(dish, -0.35), ...drum(0, 0, 2, 39, 48, 'livery_red', 1, 1)];
}

function breakwaterCrane(): Mesh {
  return [
    ...box(-18, -14, 18, 14, 0, 4, { mat: iron, topScale: 0.96 }),
    ...[-11, 11].flatMap((x) => box(x - 2.6, -12, x + 2.6, 12, 4, 13, { mat: steel, topScale: 0.9 })),
    ...box(-14, -9, 14, 9, 13, 18, { mat: iron }),
    ...box(1, -9, 14, 8, 18, 30, { mat: oxide, topScale: 0.92, bias: 1 }),
    ...box(4, 6, 12, 9.5, 22, 27, { mat: 'glass', bias: 1 }),
    ...[-4, 4].flatMap((y) => box(-20, y - 1.4, 16, y + 1.4, 28, 33, { mat: oxide, bias: 1 })),
    ...[-17, -11, -5, 1, 7].flatMap((x) => box(x, -5, x + 2.4, 5, 29, 31.5, { mat: steel })),
    ...box(-19, -1.5, -16.5, 1.5, 7, 31, { mat: iron }),
    ...box(-21, -4.5, -14.5, 4.5, 3, 9, { mat: white, topScale: 0.92 }),
  ];
}

function stormLighthouse(): Mesh {
  return [
    ...prism(ngon(0, 0, 17, 17, 8, Math.PI / 8), 0, 6, { mat: iron, topScale: 0.9 }),
    ...prism(ngon(0, 0, 13.5, 13.5, 8, Math.PI / 8), 6, 12, { mat: steel, topScale: 0.88 }),
    ...box(6, -6, 16, 7, 6, 15, { mat: white, topScale: 0.94 }),
    ...box(6, -7, 16.5, 7.5, 15, 18, { mat: oxide }),
    ...drum(0, 0, 10.5, 12, 23, white, 0.88, 1),
    ...drum(0, 0, 9.3, 23, 34, 'livery_red', 0.86),
    ...drum(0, 0, 8.2, 34, 44, white, 0.84, 1),
    ...drum(0, 0, 9.8, 44, 47, iron),
    ...drum(0, 0, 6.2, 47, 54, 'glass', 1, 1),
    ...drum(0, 0, 7.5, 54, 60, 'livery_red', 0.25, 1),
  ];
}

function helipadDeck(): Mesh {
  return [
    ...[-13, 13].flatMap((x) => [-12, 12].flatMap((y) => box(x - 2.2, y - 2.2, x + 2.2, y + 2.2, 0, 6, { mat: iron }))),
    ...prism(ngon(0, 0, 20, 20, 8, Math.PI / 8), 5, 10, { mat: steel, topScale: 0.96 }),
    ...drum(0, 0, 17, 10, 11.5, oxide, 1, 1),
    ...drum(0, 0, 14.5, 11.5, 12.8, white),
    ...drum(0, 0, 12, 12.8, 14, 'gunship_teal'),
    ...[-5, 5].flatMap((x) => box(x - 1.4, -7.5, x + 1.4, 7.5, 14, 15.2, { mat: white, bias: 1 })),
    ...box(-5, -1.4, 5, 1.4, 14, 15.2, { mat: white, bias: 1 }),
    ...[-16, 16].flatMap((x) => drum(x, -9, 1.8, 10, 14, 'livery_red', 1, 1)),
    ...box(-17, 10, -8, 16, 10, 16, { mat: iron }),
    ...box(-16, 14, -9, 16.5, 12, 15, { mat: 'glass', bias: 1 }),
  ];
}

function mooringBuoy(): Mesh {
  return [
    ...drum(0, 0, 12, 0, 4, iron, 0.95),
    ...drum(0, 0, 11.5, 4, 9, 'livery_red', 0.8, 1),
    ...drum(0, 0, 8.5, 9, 15, white, 0.72),
    ...[-4, 4].flatMap((x) => box(x - 1, -4, x + 1, 4, 15, 25, { mat: steel })),
    ...box(-5, -5, 5, 5, 23, 25, { mat: 'livery_red' }),
    ...drum(0, 0, 3.2, 25, 31, white, 0.7),
    ...drum(0, 0, 2.5, 31, 34, 'livery_red', 1, 1),
  ];
}

function sonarDome(): Mesh {
  return [
    ...box(-18, -15, 18, 15, 0, 5, { mat: iron, topScale: 0.96 }),
    ...box(-15, -12, 15, 12, 5, 10, { mat: steel, topScale: 0.92 }),
    ...drum(-2, -1, 11.5, 10, 16, 'gunship_teal', 0.92, 1),
    ...drum(-2, -1, 10.2, 16, 22, white, 0.78, 1),
    ...drum(-2, -1, 7.2, 22, 27, white, 0.52, 1),
    ...box(-14, -2, 10, 0.5, 10, 27.5, { mat: iron }),
    ...box(-3.2, -13, -0.8, 11, 10, 27.5, { mat: iron }),
    ...box(10, -10, 16, 10, 10, 17, { mat: oxide, topScale: 0.9 }),
    ...drum(13, -5, 1.8, 17, 37, steel),
    ...box(10, -6, 16, -4, 30, 32, { mat: white }),
  ];
}

function stormSilo(): Mesh {
  return [
    ...box(-18, -15, 18, 15, 0, 5, { mat: iron, topScale: 0.96 }),
    ...drum(-6, 0, 10.5, 5, 25, steel, 0.95),
    ...drum(-6, 0, 11.2, 13, 16, oxide, 1, 1),
    ...drum(-6, 0, 9.8, 25, 29, white, 0.65),
    ...box(5, -11, 16, 11, 5, 16, { mat: iron, topScale: 0.94 }),
    ...box(6, -9, 15, 9, 16, 19, { mat: oxide, topScale: 0.92 }),
    ...drum(10, -5, 3.6, 19, 32, steel),
    ...drum(10, 5, 3.6, 19, 28, steel),
    ...box(-7, -2.5, 11, 2.5, 22, 25.5, { mat: oxide, bias: 1 }),
  ];
}

const RIG_LANDMARKS: Landmark[] = [
  { type: 'oil_derrick', shadow: 9, mesh: derrick() },
  { type: 'radar_mast', shadow: 8, mesh: radar() },
  { type: 'breakwater_crane', shadow: 7, mesh: breakwaterCrane() },
  { type: 'storm_lighthouse', shadow: 10, mesh: stormLighthouse() },
  { type: 'helipad_deck', shadow: 5, mesh: helipadDeck() },
  { type: 'mooring_buoy', shadow: 4, mesh: mooringBuoy() },
  { type: 'sonar_dome', shadow: 7, mesh: sonarDome() },
  { type: 'storm_silo', shadow: 8, mesh: stormSilo() },
];

// ─────────────────────────────────────────────────────────────────────────────
// NB3 Sinking Hulk Processing (1x palette-locked body + #0b0d1a @ 150 shadow)
// ─────────────────────────────────────────────────────────────────────────────

function nearestHulkEntry(r: number, g: number, b: number) {
  const lab = rgbToOklab(r, g, b);
  let best = HULK_ENTRIES[0]!;
  let bestD = Infinity;
  for (const e of HULK_ENTRIES) {
    const dL = (lab[0] - e.lab[0]) * 1.12;
    const dA = (lab[1] - e.lab[1]) * 1.45;
    const dB = (lab[2] - e.lab[2]) * 1.45;
    const d = dL * dL + dA * dA + dB * dB;
    if (d < bestD) { bestD = d; best = e; }
  }
  return best;
}

function forceZeroOrphans(img: RgbaImg): RgbaImg {
  const cur = eliminateAllOrphans(img, { maxPasses: 8 }) as RgbaImg;
  const { width: w, height: h } = cur;
  const data = cur.data.slice();
  const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;
  const keyAt = (x: number, y: number) => {
    const o = (y * w + x) * 4;
    if (data[o + 3]! < 128) return -1;
    return (data[o]! << 16) | (data[o + 1]! << 8) | data[o + 2]!;
  };
  for (let pass = 0; pass < 24; pass++) {
    let changed = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = keyAt(x, y);
      if (c < 0) continue;
      let same = 0;
      const counts = new Map<number, number>();
      for (const [dx, dy] of DIRS4) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nc = keyAt(nx, ny);
        if (nc < 0) continue;
        if (nc === c) same++;
        counts.set(nc, (counts.get(nc) ?? 0) + 1);
      }
      if (same === 0) {
        const o = (y * w + x) * 4;
        if (counts.size === 0) {
          data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
        } else {
          let bestCol = c, bestN = -1;
          for (const [k, n] of counts) if (n > bestN || (n === bestN && k < bestCol)) { bestN = n; bestCol = k; }
          data[o] = (bestCol >> 16) & 255; data[o + 1] = (bestCol >> 8) & 255; data[o + 2] = bestCol & 255; data[o + 3] = 255;
        }
        changed++;
      }
    }
    if (changed === 0) break;
  }
  return { width: w, height: h, data };
}

function snapHulkRaw(rawImg: RgbaImg, targetW: number, targetH: number): RgbaImg {
  const keyed = floodKeyBackground(rawImg, { tol: 38 }) as RgbaImg;
  const cropped = cropToAlpha(keyed, { alphaThreshold: 128, pad: 0 }) as RgbaImg;
  const innerW = targetW - 2, innerH = targetH - 2;
  const scale = Math.min(innerW / cropped.width, innerH / cropped.height);
  const fitW = Math.max(8, Math.min(innerW, Math.round(cropped.width * scale)));
  const fitH = Math.max(8, Math.min(innerH, Math.round(cropped.height * scale)));
  const ox = Math.floor((targetW - fitW) / 2);
  const oy = Math.floor((targetH - fitH) / 2);

  const out = new Uint8Array(targetW * targetH * 4);
  const votes = new Float64Array(HULK_ENTRIES.length);
  const outlineIdx = HULK_ENTRIES.findIndex((e) => e.hex === OUTLINE);
  const redAccents = new Set(['#6e1a1a', '#ac2e26', '#8a3a22']);

  for (let fy = 0; fy < fitH; fy++) {
    const sy0 = Math.floor((fy * cropped.height) / fitH);
    const sy1 = Math.max(sy0 + 1, Math.floor(((fy + 1) * cropped.height) / fitH));
    const stepY = Math.max(1, Math.floor((sy1 - sy0) / 6));
    for (let fx = 0; fx < fitW; fx++) {
      const sx0 = Math.floor((fx * cropped.width) / fitW);
      const sx1 = Math.max(sx0 + 1, Math.floor(((fx + 1) * cropped.width) / fitW));
      const stepX = Math.max(1, Math.floor((sx1 - sx0) / 6));
      votes.fill(0);
      let opaque = 0, total = 0;
      for (let sy = sy0; sy < sy1; sy += stepY) {
        for (let sx = sx0; sx < sx1; sx += stepX) {
          total++;
          const o = (sy * cropped.width + sx) * 4;
          if (cropped.data[o + 3]! < 128) continue;
          const r = cropped.data[o]!, g = cropped.data[o + 1]!, b = cropped.data[o + 2]!;
          if (r > 236 && g > 236 && b > 236) continue;
          opaque++;
          const e = nearestHulkEntry(r, g, b);
          const idx = HULK_ENTRIES.indexOf(e);
          votes[idx] += idx === outlineIdx ? 0.56 : redAccents.has(e.hex) ? 1.45 : 1.0;
        }
      }
      if (opaque === 0 || opaque / Math.max(1, total) < 0.34) continue;
      let bestI = 0, bestV = -1;
      for (let k = 0; k < HULK_ENTRIES.length; k++) if (votes[k]! > bestV) { bestV = votes[k]!; bestI = k; }
      const di = ((oy + fy) * targetW + (ox + fx)) * 4;
      out[di] = HULK_ENTRIES[bestI]!.rgb[0];
      out[di + 1] = HULK_ENTRIES[bestI]!.rgb[1];
      out[di + 2] = HULK_ENTRIES[bestI]!.rgb[2];
      out[di + 3] = 255;
    }
  }

  // Selective SE #0b0d1a outline
  const snap = out.slice();
  const isOp = (x: number, y: number) => x >= 0 && y >= 0 && x < targetW && y < targetH && snap[(y * targetW + x) * 4 + 3]! >= 128;
  for (let y = 0; y < targetH; y++) for (let x = 0; x < targetW; x++) {
    if (!isOp(x, y)) continue;
    const lit = !isOp(x - 1, y) || !isOp(x, y - 1);
    const shad = !isOp(x + 1, y) || !isOp(x, y + 1);
    if (shad && !lit) {
      const o = (y * targetW + x) * 4;
      out[o] = OUTLINE_RGB[0]; out[o + 1] = OUTLINE_RGB[1]; out[o + 2] = OUTLINE_RGB[2];
    }
  }
  return forceZeroOrphans({ width: targetW, height: targetH, data: out });
}

function ingestNb3Hulks(): void {
  mkdirSync(SRC_DIR, { recursive: true });
  for (const spec of NB3_HULK_SPECS) {
    let rawPath = '';
    for (const ext of ['.png', '.jpg', '.jpeg', '.webp']) {
      const p = join(RAW_DIR, `${spec.raw}${ext}`);
      if (existsSync(p)) { rawPath = p; break; }
    }
    if (!rawPath) throw new Error(`Missing raw NB3 sinking hulk ${spec.raw} in ${RAW_DIR}`);
    const raw = decodeImageAny(rawPath) as RgbaImg;
    const snapped = snapHulkRaw(raw, spec.w, spec.h);
    writePng(join(SRC_DIR, `nb3_${spec.type}.png`), snapped);
  }
  console.log(`[ingest] wrote ${NB3_HULK_SPECS.length} committed 1x NB3 sinking hulks to ${SRC_DIR}`);
}

function auditLandmark(type: string, img: RgbaImg): number {
  const colors = new Set<string>();
  for (let i = 0; i < img.width * img.height; i++) {
    const o = i * 4;
    const a = img.data[o + 3]!;
    if (a === 0) continue;
    const r = img.data[o]!, g = img.data[o + 1]!, b = img.data[o + 2]!;
    if (a < 255) {
      if (a !== LANDMARK_SHADOW_ALPHA || r !== LANDMARK_SHADOW_RGB[0] || g !== LANDMARK_SHADOW_RGB[1] || b !== LANDMARK_SHADOW_RGB[2]) {
        throw new Error(`${type}: illegal semi-alpha pixel rgba(${r},${g},${b},${a})`);
      }
      continue;
    }
    if (isForbiddenMagenta(r, g, b)) throw new Error(`${type}: forbidden magenta`);
    const { h, s, v } = rgbToHsv(r, g, b);
    if (h >= 40 && h <= 62 && s > 0.6 && v > 0.7) throw new Error(`${type}: hazard yellow ${rgbToHex(r, g, b)}`);
    colors.add(rgbToHex(r, g, b));
  }
  if (colors.size === 0 || colors.size > 15) {
    throw new Error(`${type}: opaque colors=${colors.size} (must be 1..15)`);
  }
  return colors.size;
}

function buildS8Landmarks({ checkOnly = false } = {}): void {
  const images: (RgbaImg & { type: string; colors: number; extraTags?: string[] })[] = [];

  // 1. 8 storm-battered offshore rig landmarks (<= 48 px wide for 54 px breakwater deck)
  for (const { type, shadow, mesh, decals, canvas } of RIG_LANDMARKS) {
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
    }, decals as Decal[] | undefined);
    const img = recastSilhouetteShadow({ width: f.w, height: f.h, data: f.rgba }, shadow) as RgbaImg;
    const colors = auditLandmark(type, img);
    images.push({ ...img, type, colors });
  }

  // 2. 3 NB3 listing/sinking destroyer hulks with unified #0b0d1a @ 150 SE shadow
  for (const spec of NB3_HULK_SPECS) {
    const srcPath = join(SRC_DIR, `nb3_${spec.type}.png`);
    if (!existsSync(srcPath)) throw new Error(`Missing committed NB3 landmark source ${srcPath}. Run --ingest first.`);
    const body = readPng(srcPath) as RgbaImg;
    const img = recastSilhouetteShadow(body, spec.shadow) as RgbaImg;
    const colors = auditLandmark(spec.type, img);
    images.push({ ...img, type: spec.type, colors, extraTags: ['nb3', 'wreck_hulk'] });
  }

  const width = images.reduce((w, i) => w + i.width + 2, 2);
  const height = Math.max(...images.map((i) => i.height)) + 4;
  const sheet: RgbaImg = { width, height, data: new Uint8Array(width * height * 4) };
  let cursor = 2;
  const sprites = images.map(({ width: w, height: h, data, type, colors, extraTags }) => {
    const x = cursor;
    cursor += w + 2;
    for (let j = 0; j < h; j++) {
      sheet.data.set(data.subarray(j * w * 4, (j + 1) * w * 4), ((2 + j) * width + x) * 4);
    }
    return {
      id: `v8p_lm_cs8_${type}`,
      x,
      y: 2,
      w,
      h,
      anchorX: 0,
      anchorY: 0,
      layer: 'L0_Terrain',
      pixelScale: 1,
      silhouette: false,
      colors,
      tags: ['landmark', 'decorative', 'core_s8', type, ...(extraTags ?? [])],
    };
  });

  const png = encodePng(sheet);
  const sha = createHash('sha256').update(png).digest('hex');
  const manifest = {
    version: 1,
    generator: 'tools/spritegen/buildCoreS8Landmarks.ts v3 (NB3 + Track L)',
    image: 'landmarks.png',
    imageSha256: sha,
    sprites,
  };
  const manifestJson = JSON.stringify(manifest, null, 1) + '\n';

  if (checkOnly) {
    if (Buffer.compare(readFileSync(join(OUT_DIR, 'landmarks.png')), Buffer.from(png)) !== 0) {
      throw new Error(`core_s8-landmarks/landmarks.png drifted (expected sha ${sha})`);
    }
    if (readFileSync(join(OUT_DIR, 'manifest.json'), 'utf8') !== manifestJson) {
      throw new Error('core_s8-landmarks/manifest.json drifted');
    }
    console.log(`[check] core_s8-landmarks IDENTICAL (${sprites.length} landmarks, ${width}x${height}, sha256=${sha})`);
    return;
  }

  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, 'landmarks.png'), png);
  writeFileSync(join(OUT_DIR, 'manifest.json'), manifestJson);
  mkdirSync(QA_DIR, { recursive: true });
  writePng(join(QA_DIR, 'core_s8-landmarks-3x.png'), scaleNearest(sheet, 3));

  console.log(`core_s8 ${sprites.length} landmarks ${width}x${height} sha256=${sha}`);
  for (const s of sprites) console.log(`  ${s.id}: ${s.w}x${s.h} (${s.colors} colours)`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = new Set(process.argv.slice(2));
  if (args.has('--ingest')) {
    ingestNb3Hulks();
    buildS8Landmarks({ checkOnly: false });
  } else if (args.has('--check')) {
    buildS8Landmarks({ checkOnly: true });
  } else {
    buildS8Landmarks({ checkOnly: false });
  }
}
