#!/usr/bin/env node
// Classic Stage 1 decorative landmark pack (task k1): `node tools/artgen/stages/classic_s1_landmarks.ts [--preview d]`
// (f3: the committed pack is now written by classic_s1_landmarks_f3.ts, which needs no raw cache; this k1 builder
// lists the same pieces.) Writes assets/sprites/classic_s1-landmarks/{manifest.json,landmarks.png} (schema v1, ids v8p_lm_s1_*, L0_Terrain,
// top-left anchored, as assets/sprites/pilot-landmarks). Deterministic given the PixelLab raw cache.
//  - Hard-surface set-pieces are Track L (tools/spritegen/units/s1lm/*.ts, rendered with `contrast: 'punchy'`); their
//    ground shadow is every triangle projected along the key light onto z = 0, so tall parts throw long shadows.
//  - Organic set-pieces (palms, wreck, gun pit) are cleaned PixelLab picks (classic_s1_pixellab.mjs) with a baked
//    hard silhouette shadow (tools/artgen/clean.mjs).
// Shadows are the shared black at alpha 175 (Stage 2 uses 150; the desert sun is harder), to the lower-right.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { addHardCastShadow, buildPaletteEntries, cleanImage } from '../clean.mjs';
import { LANDMARK_SHADOW_ALPHA, LANDMARK_SHADOW_HEX, LANDMARK_SHADOW_K, LANDMARK_SHADOW_TIERS } from '../landmarkShadow.mjs';
import { DEFAULT_RAW_DIR } from '../pixellab.mjs';
import { render, type RenderSpec } from '../../spritegen/render.ts';
import type { Mesh } from '../../spritegen/mesh.ts';
import { controlTower } from '../../spritegen/units/s1lm/controlTower.ts';
import { hangarRow } from '../../spritegen/units/s1lm/hangarRow.ts';
import { bowsers } from '../../spritegen/units/s1lm/bowsers.ts';
import { radar } from '../../spritegen/units/s1lm/radar.ts';
import { waterTower } from '../../spritegen/units/s1lm/waterTower.ts';
import { aircraftA } from '../../spritegen/units/s1lm/aircraftA.ts';
import { aircraftB } from '../../spritegen/units/s1lm/aircraftB.ts';
import { crateBerm } from '../../spritegen/units/s1lm/crateBerm.ts';
import { DESERT, ROCK, SHARED_BLACK } from './classic_s1_palette.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = join(ROOT, 'assets/sprites/classic_s1-landmarks');
const UNITS = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/units.json'), 'utf8')) as Record<string, string[]>;
const SHADOW_ALPHA = LANDMARK_SHADOW_ALPHA;
/** Ground shadow offset per unit of height: unified 45-degree lower-right convention (+0.8, +0.8 per px height). */
const SHADOW_K = LANDMARK_SHADOW_K;

interface Img { width: number; height: number; data: Uint8Array }

function boundsOf(mesh: Mesh): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const t of mesh) for (const [x, y, z] of t.p) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y);
    x1 = Math.max(x1, x + Math.max(0, z) * SHADOW_K); y1 = Math.max(y1, y + Math.max(0, z) * SHADOW_K);
  }
  return { x0, y0, x1, y1 };
}

/** Rasterise the mesh's ground shadow (triangles projected to z = 0) at 4x; >= 8/16 coverage = shadow. */
function groundShadow(mesh: Mesh, spec: RenderSpec): Uint8Array {
  const SS = 4, W = spec.w * SS, H = spec.h * SS;
  const cov = new Uint8Array(W * H);
  for (const t of mesh) {
    if (Math.max(t.p[0][2], t.p[1][2], t.p[2][2]) < 0.9) continue; // flat pads and paint do not cast
    const P = t.p.map(([x, y, z]) => [(spec.ax + x + z * SHADOW_K) * SS, (spec.ay + y + z * SHADOW_K) * SS]);
    const [A, B, C] = P as [number[], number[], number[]];
    const area = (B[0]! - A[0]!) * (C[1]! - A[1]!) - (B[1]! - A[1]!) * (C[0]! - A[0]!);
    if (Math.abs(area) < 1e-6) continue;
    const xa = Math.max(0, Math.floor(Math.min(A[0]!, B[0]!, C[0]!))), xb = Math.min(W - 1, Math.ceil(Math.max(A[0]!, B[0]!, C[0]!)));
    const ya = Math.max(0, Math.floor(Math.min(A[1]!, B[1]!, C[1]!))), yb = Math.min(H - 1, Math.ceil(Math.max(A[1]!, B[1]!, C[1]!)));
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = ((B[0]! - px) * (C[1]! - py) - (B[1]! - py) * (C[0]! - px)) / area;
      const w1 = ((C[0]! - px) * (A[1]! - py) - (C[1]! - py) * (A[0]! - px)) / area;
      if (w0 < -1e-7 || w1 < -1e-7 || 1 - w0 - w1 < -1e-7) continue;
      cov[y * W + x] = 1;
    }
  }
  const out = new Uint8Array(spec.w * spec.h);
  for (let y = 0; y < spec.h; y++) for (let x = 0; x < spec.w; x++) {
    let n = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) n += cov[(y * SS + sy) * W + x * SS + sx]!;
    out[y * spec.w + x] = n >= 8 ? 1 : 0;
  }
  return out;
}

export function trackL(mesh: Mesh, extra: Partial<RenderSpec> = {}): Img {
  const b = boundsOf(mesh);
  const ax = Math.ceil(-b.x0) + 2, ay = Math.ceil(-b.y0) + 2;
  const spec: RenderSpec = {
    w: Math.ceil(b.x1) + ax + 3, h: Math.ceil(b.y1) + ay + 3, ax, ay,
    coverage: 7, contrast: 'punchy', maxColours: 16, noCrease: ['glass'], shadowReach: 140, ...extra,
  };
  const f = render(mesh, spec);
  const sh = groundShadow(mesh, spec);
  const data = new Uint8Array(spec.w * spec.h * 4);
  const k = [parseInt(SHARED_BLACK.slice(1, 3), 16), parseInt(SHARED_BLACK.slice(3, 5), 16), parseInt(SHARED_BLACK.slice(5, 7), 16)];
  for (let i = 0; i < spec.w * spec.h; i++) {
    if (f.rgba[i * 4 + 3]! >= 128) { data.set(f.rgba.subarray(i * 4, i * 4 + 3), i * 4); data[i * 4 + 3] = 255; }
    else if (sh[i]) { data.set(k, i * 4); data[i * 4 + 3] = SHADOW_ALPHA; }
  }
  return trim({ width: spec.w, height: spec.h, data });
}

function trim(img: Img): Img {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    if (img.data[(y * img.width + x) * 4 + 3]! === 0) continue;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) data.set(img.data.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x1 + 1) * 4), y * w * 4);
  return { width: w, height: h, data };
}

function pixellab(raw: string, colors: string[], shadow: number): { img: Img; colors: number } {
  const src = trim(readPng(join(DEFAULT_RAW_DIR, raw)) as Img);
  const res = cleanImage(src, {
    paletteEntries: buildPaletteEntries(colors), maxColors: 16, orphanPasses: 2, removeStraySpecks: true,
    selectiveOutline: true, outlineHex: SHARED_BLACK, shadowThreshold: 0.1,
  });
  return { img: addHardCastShadow(res.image, { dx: shadow, dy: shadow, shadowHex: LANDMARK_SHADOW_HEX, shadowAlpha: SHADOW_ALPHA }) as Img, colors: res.report.uniqueColors };
}

interface Built { type: string; img: Img; source: string; track: 'L' | 'pixellab' }
export function buildLandmarks(): Built[] {
  const L = (type: string, mesh: Mesh, file: string): Built => ({ type, img: trackL(mesh), source: `tools/spritegen/units/s1lm/${file}`, track: 'L' });
  const P = (type: string, raw: string, colors: string[], shadow: number): Built => ({ type, img: pixellab(raw, colors, shadow).img, source: `pixellab:${raw}`, track: 'pixellab' });
  return [
    L('control_tower', controlTower(), 'controlTower.ts'),
    L('vault_sheds', hangarRow(), 'hangarRow.ts'), // f3: renamed from hangar_row
    L('bowsers', bowsers(), 'bowsers.ts'),
    L('radar', radar(), 'radar.ts'),
    L('water_tower', waterTower(), 'waterTower.ts'),
    L('aircraft_a', aircraftA(), 'aircraftA.ts'),
    L('aircraft_b', aircraftB(), 'aircraftB.ts'),
    P('palms', 'k1_lm_palms/raw_13.png', [SHARED_BLACK, ROCK.V0, ROCK.V1, ROCK.V2, ROCK.V3, ROCK.V4, DESERT.D0, DESERT.D1, DESERT.D2], LANDMARK_SHADOW_TIERS.medTall),
    P('wreck', 'k1_lm_wreck/raw_28.png', [SHARED_BLACK, ...UNITS.rust!, ...UNITS.dark_metal!.slice(1), DESERT.S0, DESERT.S1, DESERT.S2, UNITS.desert_tan![3]!, UNITS.desert_tan![4]!], LANDMARK_SHADOW_TIERS.minimal),
    L('crate_berm', crateBerm(), 'crateBerm.ts'), // f3: replaces the PixelLab gun pit (read as a turret pit)
  ];
}

function countColours(img: Img): number {
  const s = new Set<number>();
  for (let i = 0; i < img.width * img.height; i++) if (img.data[i * 4 + 3] === 255) s.add((img.data[i * 4]! << 16) | (img.data[i * 4 + 1]! << 8) | img.data[i * 4 + 2]!);
  return s.size;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const built = buildLandmarks();
  const PAD = 2;
  let x = PAD, y = PAD, rowH = 0, W = 0;
  const placed = built.map((s) => {
    if (x + s.img.width + PAD > 256) { x = PAD; y += rowH + PAD; rowH = 0; }
    const at = { x, y };
    x += s.img.width + PAD; rowH = Math.max(rowH, s.img.height); W = Math.max(W, x);
    return at;
  });
  const H = y + rowH + PAD;
  const sheet: Img = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  built.forEach((s, k) => {
    for (let r = 0; r < s.img.height; r++) sheet.data.set(s.img.data.subarray(r * s.img.width * 4, (r + 1) * s.img.width * 4), ((placed[k]!.y + r) * W + placed[k]!.x) * 4);
  });
  const manifest = {
    version: 1,
    generator: 'tools/artgen/stages/classic_s1_landmarks.ts (Track L s1lm + PixelLab v2 clean) k1@1',
    image: 'landmarks.png',
    note: 'Decorative Classic Stage 1 set-pieces (task k1), top-left anchored, hard cast shadow to the lower-right baked in (shared black, alpha 175). Not destructible: no enemy look-alikes (no rust-red single hangar, no round bunded tanks, no closed sandbag ring). Map anchors v8_landmark_s1_<type> resolve to v8p_lm_s1_<type>.',
    sprites: built.map((s, k) => ({
      id: `v8p_lm_s1_${s.type}`,
      x: placed[k]!.x, y: placed[k]!.y, w: s.img.width, h: s.img.height,
      anchorX: 0, anchorY: 0, layer: 'L0_Terrain', pixelScale: 1, silhouette: false,
      tags: ['landmark', 'decorative', 'classic_s1', s.type, s.track === 'L' ? 'track_l' : 'pixellab'],
      rawSource: s.source,
      colors: countColours(s.img),
    })),
  };
  mkdirSync(OUT, { recursive: true });
  writePng(join(OUT, 'landmarks.png'), sheet);
  writeFileSync(join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(manifest.sprites.map((s) => `${s.id} ${s.w}x${s.h} ${s.colors}c`).join('\n'));
  const pv = process.argv.indexOf('--preview');
  if (pv > 0) writePng(join(process.argv[pv + 1]!, 'landmarks-4x.png'), scaleNearest(sheet, 4));
}
