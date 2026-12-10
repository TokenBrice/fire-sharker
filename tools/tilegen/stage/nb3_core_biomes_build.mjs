#!/usr/bin/env node
// Fire Sharker — Round 2 Wave 2 Shard R2-2B: Living NB3 Core Campaign Biomes Builder & Verifier.
//
// Generates 12 bespoke seamless 48x48 (3x3 tile) 1x painterly pixel-art biome textures via live
// `gemini-nano-banana-3` (`callNanoBanana3Api`), quilts them toroidally (`quiltSeamlessTile`),
// snaps them strictly onto each stage's exact palette ramp with 0 orphans / 0 semi-alpha / 0 magenta,
// and writes committed 1x PNGs under `assets/tiles/sources/nb3_core_*.png`.
//
// Usage:
//   GEMINI_API_KEY_FILE=... node tools/tilegen/stage/nb3_core_biomes_build.mjs --generate [--only id1,id2]
//   node tools/tilegen/stage/nb3_core_biomes_build.mjs --resnap [--only id1,id2]
//   node tools/tilegen/stage/nb3_core_biomes_build.mjs --qa
//   node tools/tilegen/stage/nb3_core_biomes_build.mjs --check
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  auditAsset,
  callNanoBanana3Api,
  cropRect,
  decodeImageAny,
  eliminateAllOrphans,
  quiltSeamlessTile,
} from '../../artgen/nb3.mjs';
import { buildPaletteEntries, rgbToHex, rgbToOklab } from '../../artgen/clean.mjs';
import { encodePng, readPng } from '../../gfx/png.mjs';
import { loadStagePalette } from '../palette.mjs';
import { loadNb3BiomeTexture, pickNb3Index } from './nb3_biome_tiles.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const SOURCES_DIR = join(ROOT, 'assets/tiles/sources');
const RAW_ROOT = join(ROOT, 'agents/graphics-review/nb3-raw/r2-w2-core-biomes');
const RAW_DIR = join(RAW_ROOT, 'raw');
const QA_DIR = join(RAW_ROOT, 'qa');

const TARGET_SIZE = 48;

const STYLE_HEADER = [
  'Strictly 90-degree flat top-down orthographic 2D 16-bit arcade shoot-em-up background terrain texture (Toaplan Fire Shark / Batsugun / Raiden II pixel art aesthetic).',
  'Full-bleed continuous tileable surface edge-to-edge with zero borders, zero frames, zero text, zero UI, zero perspective vanishing point, zero vignette, zero isolated centered objects.',
  'Crisp painterly hand-shaded pixel clusters with consistent top-left (northwest) sunlight and gentle lower-right shadows.',
  'Calm cohesive background contrast suitable for bright arcade bullets to remain readable on top — avoid noisy high-contrast confetti or pure white speckles.',
].join(' ');

export const BIOME_SPECS = [
  // ── core_s1: Emerald Foothills ──────────────────────────────────────────────────
  {
    id: 'nb3_core_s1_meadow',
    stage: 'core_s1',
    paletteFile: 'assets/palettes/core_s1.json',
    paletteOrder: ['sea', 'foliage', 'earth'],
    ramp: (P) => P.ramps.foliage.slice(6, 11), // F[6..10]: #244a2d .. #9bba82
    lumaRange: [0.12, 0.88],
    prompt: `${STYLE_HEADER} Lush sunlit emerald highland grass meadow: soft layered grass blades, subtle wild clover patches, gentle northwest-lit turf undulations and calm moss-green shadow hollows. Cohesive medium-rich emerald and sage greens.`,
  },
  {
    id: 'nb3_core_s1_canopy',
    stage: 'core_s1',
    paletteFile: 'assets/palettes/core_s1.json',
    paletteOrder: ['sea', 'foliage', 'earth'],
    ramp: (P) => P.ramps.foliage.slice(0, 6), // F[0..5]: #061c1a .. #469c6c
    lumaRange: [0.06, 0.94],
    prompt: `${STYLE_HEADER} Dense layered 16-bit deciduous and alpine forest tree crowns viewed strictly from directly overhead: rounded overlapping leafy bough clusters with deep blue-green interior crevices and warm northwest sunlit emerald foliage tops.`,
  },
  {
    id: 'nb3_core_s1_earth',
    stage: 'core_s1',
    paletteFile: 'assets/palettes/core_s1.json',
    paletteOrder: ['sea', 'foliage', 'earth'],
    ramp: (P) => P.ramps.earth.slice(0, 6), // E[0..5]: #4a321e .. #e4ca8d
    lumaRange: [0.18, 0.84],
    prompt: `${STYLE_HEADER} Uniform weathered sandy dirt and fine riverbank gravel ground texture viewed straight down: even packed golden-ochre soil, tiny scattered smooth rounded pebbles, subtle dry-earth grain and soft dusty patches. Completely uniform surface with NO winding paths, NO roads, NO ribbons, NO S-curves, NO wheel tracks.`,
  },

  // ── core_s3: Foundry Rail ───────────────────────────────────────────────────────
  {
    id: 'nb3_core_s3_deck',
    stage: 'core_s3',
    paletteFile: 'assets/palettes/core_s3.json',
    paletteOrder: ['sea', 'metal', 'trim'],
    ramp: (P) => P.ramps.metal.slice(1, 6), // M[1..5]: #202636 .. #8698b2
    lumaRange: [0.08, 0.82],
    prompt: `${STYLE_HEADER} Broad flat heavy riveted dark cool-slate industrial foundry steel floor plating viewed straight down: large smooth rectangular interlocking metal deck sheets separated by thin dark recessed seams, tiny corner bolt rivets, subtle brushed metal wear and light dark soot smudges. Calm flat steel surface, NOT cobblestones or bumpy squares.`,
  },
  {
    id: 'nb3_core_s3_ballast',
    stage: 'core_s3',
    paletteFile: 'assets/palettes/core_s3.json',
    paletteOrder: ['sea', 'metal', 'trim'],
    ramp: (P) => [P.ramps.metal[0], ...P.ramps.metal.slice(8, 12)], // M[0], M[8..11]: #131622 .. #6c6668
    lumaRange: [0.08, 0.90],
    prompt: `${STYLE_HEADER} Dark volcanic industrial rail-bed crushed slag gravel and basalt cinder ground viewed straight down: chunky angular dark charcoal stones, compacted ash pockets, subtle cool-grey stone facets lit from top-left.`,
  },

  // ── core_s4: Scorched Dune ──────────────────────────────────────────────────────
  {
    id: 'nb3_core_s4_dune',
    stage: 'core_s4',
    paletteFile: 'assets/palettes/core_s4.json',
    paletteOrder: ['sea', 'canyon', 'bastion'],
    ramp: (P) => P.ramps.canyon.slice(2, 6), // S0..S3: #8f5b33 .. #d6a46e
    lumaRange: [0.10, 0.92],
    prompt: `${STYLE_HEADER} Classic 16-bit wind-sculpted golden ochre desert sand dunes viewed straight down: graceful sweeping diagonal wind ripples, smooth sunlit sandy crests facing northwest and soft warm amber shadow troughs facing southeast. Silky calm desert floor.`,
  },
  {
    id: 'nb3_core_s4_mesa',
    stage: 'core_s4',
    paletteFile: 'assets/palettes/core_s4.json',
    paletteOrder: ['sea', 'canyon', 'bastion'],
    ramp: (P) => P.ramps.canyon.slice(6, 11), // R0..R4: #2e0f0c .. #d97c46
    lumaRange: [0.06, 0.94],
    prompt: `${STYLE_HEADER} Weathered terraced red-ochre sandstone cliff rock and fractured desert canyon slabs viewed straight down: stratified burnt-sienna and terracotta rock ledges, crisp angular cleavage cracks, sunlit northwest stone shelves and deep rust-brown shadow crevices.`,
  },

  // ── core_s5: Frostbound Perimeter ───────────────────────────────────────────────
  {
    id: 'nb3_core_s5_snow',
    stage: 'core_s5',
    paletteFile: 'assets/palettes/core_s5.json',
    paletteOrder: ['sea', 'ice', 'fort'],
    ramp: (P) => P.ramps.ice.slice(2, 7), // SN[2..6]: #6686b0 .. #cfdce6
    lumaRange: [0.15, 0.88],
    prompt: `${STYLE_HEADER} Wind-swept glacial arctic snowpack drifts viewed straight down: smooth flowing snow waves with crisp cool slate-blue shadow troughs and soft pale ice-blue sunlit ridges facing northwest. Calm gentle arctic snow surface without harsh glare.`,
  },
  {
    id: 'nb3_core_s5_ice',
    stage: 'core_s5',
    paletteFile: 'assets/palettes/core_s5.json',
    paletteOrder: ['sea', 'ice', 'fort'],
    ramp: (P) => P.ramps.ice.slice(7, 13), // BI[0..5]: #060e26 .. #5696d4
    lumaRange: [0.06, 0.94],
    prompt: `${STYLE_HEADER} Fractured dark blue-slate frozen glacier ice sheet viewed straight down: deep sapphire and navy glacial ice slabs with crisp crystalline pressure veins, angular frozen fault lines and subtle pale cerulean highlights along facet edges.`,
  },
  {
    id: 'nb3_core_s5_deck',
    stage: 'core_s5',
    paletteFile: 'assets/palettes/core_s5.json',
    paletteOrder: ['sea', 'ice', 'fort'],
    ramp: (P) => P.ramps.fort.slice(5, 11), // BN[0..5]: #141a26 .. #8ea0b5
    lumaRange: [0.08, 0.92],
    prompt: `${STYLE_HEADER} Frost-rimmed riveted arctic naval steel base decking viewed straight down: heavy weathered dark blue-grey armored steel floor plates, bolted recessed expansion joints, subtle corner rivets and light rime-frost bevel highlights along northwest plate edges.`,
  },

  // ── core_s6: Sky Citadel ────────────────────────────────────────────────────────
  {
    id: 'nb3_core_s6_clouds',
    stage: 'core_s6',
    paletteFile: 'assets/palettes/core_s6.json',
    paletteOrder: ['sky', 'steel', 'citadel'],
    ramp: (P) => P.ramps.sky.slice(8, 14), // C0..C5: #1d3564 .. #cfd7e0
    lumaRange: [0.12, 0.90],
    prompt: `${STYLE_HEADER} Continuous dense sea of billowing volumetric 16-bit cumulus clouds viewed straight down from high altitude: soft rounded organic cauliflower cloud billows filling 100% of the canvas edge-to-edge, smooth cool silver-blue shadowed valleys between puffs and gentle sunlit pale mist-blue cloud crests lit from top-left. Strictly organic soft rounded cloud forms ONLY — NO straight lines, NO rectangles, NO grid lines, NO buildings.`,
  },
  {
    id: 'nb3_core_s6_hull',
    stage: 'core_s6',
    paletteFile: 'assets/palettes/core_s6.json',
    paletteOrder: ['sky', 'steel', 'citadel'],
    ramp: (P) => P.ramps.steel.slice(0, 6), // M[0..5]: #181e2c .. #c8d0d6
    lumaRange: [0.04, 0.72],
    prompt: `${STYLE_HEADER} Dark obsidian-titanium riveted sky-citadel battleship armor plating viewed straight down: smooth dark charcoal-slate interlocking armored hull plates with crisp thin dark recessed tech seams, subtle bevel highlights along top-left plate edges and neat corner rivets. Predominantly dark-to-mid moody steel values so bright bullets pop cleanly.`,
  },
];

function lumaOf(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function nearestEntryIndex(r, g, b, entries, lWeight, chromaWeight) {
  const lab = rgbToOklab(r, g, b);
  let best = 0;
  let bestD = Infinity;
  for (let k = 0; k < entries.length; k++) {
    const p = entries[k].lab;
    const dL = (lab[0] - p[0]) * lWeight;
    const dA = (lab[1] - p[1]) * chromaWeight;
    const dB = (lab[2] - p[2]) * chromaWeight;
    const d = dL * dL + dA * dA + dB * dB;
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  }
  return best;
}

/** Eliminate single-pixel 4-connected orphans toroidally (mod W/H), then ensure non-periodic 0 orphans too. */
function cleanSeamlessOrphansAndDither(img) {
  const { width: W, height: H } = img;
  const data = img.data.slice();
  const keyAt = (x, y) => {
    const o = (((y + H) % H) * W + ((x + W) % W)) * 4;
    return (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
  };
  const setKey = (x, y, key) => {
    const o = (y * W + x) * 4;
    data[o] = (key >> 16) & 255;
    data[o + 1] = (key >> 8) & 255;
    data[o + 2] = key & 255;
    data[o + 3] = 255;
  };
  const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  // 1. Toroidal 4-connected orphan elimination (preserves seamless wrapping!)
  for (let pass = 0; pass < 20; pass++) {
    let fixed = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const k = keyAt(x, y);
        let same = false;
        const counts = new Map();
        for (const [dx, dy] of DIRS4) {
          const nk = keyAt(x + dx, y + dy);
          if (nk === k) {
            same = true;
            break;
          }
          counts.set(nk, (counts.get(nk) ?? 0) + 1);
        }
        if (same) continue;
        let bestK = k;
        let bestC = -1;
        for (const [ck, c] of counts) {
          if (c > bestC) {
            bestC = c;
            bestK = ck;
          }
        }
        if (bestK !== k) {
          setKey(x, y, bestK);
          fixed++;
        }
      }
    }
    if (fixed === 0) break;
  }

  // 2. Break any stray 1px checkerboard clusters so every 16x16 sub-tile stays far below 10% dither
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = keyAt(x, y);
      const n = keyAt(x - 1, y);
      if (n === p) continue;
      if (
        keyAt(x + 1, y) === n &&
        keyAt(x, y - 1) === n &&
        keyAt(x, y + 1) === n &&
        keyAt(x - 1, y - 1) === p &&
        keyAt(x + 1, y + 1) === p &&
        keyAt(x - 1, y + 1) === p &&
        keyAt(x + 1, y - 1) === p
      ) {
        setKey(x, y, n);
      }
    }
  }

  // 3. Final non-periodic orphan sweep (guarantees auditAsset().orphans === 0 even at image borders)
  return eliminateAllOrphans({ width: W, height: H, data }, { maxPasses: 12 });
}

/** Count toroidal 4-connected orphans (wrapping mod W/H). */
function countToroidalOrphans(img) {
  const { width: W, height: H, data } = img;
  const keyAt = (x, y) => {
    const o = (((y + H) % H) * W + ((x + W) % W)) * 4;
    return (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
  };
  let orphans = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const k = keyAt(x, y);
      if (
        keyAt(x - 1, y) !== k &&
        keyAt(x + 1, y) !== k &&
        keyAt(x, y - 1) !== k &&
        keyAt(x, y + 1) !== k
      ) {
        orphans++;
      }
    }
  }
  return orphans;
}

/** Worst checkerboard dither fraction across all 16x16 sub-tiles of a 48x48 texture. */
function worstSubtileDither(img) {
  const { width: W, height: H, data } = img;
  const keyAt = (x, y) => {
    const o = (y * W + x) * 4;
    return (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
  };
  let worst = 0;
  for (let ty = 0; ty < H; ty += 16) {
    for (let tx = 0; tx < W; tx += 16) {
      let dithered = 0;
      for (let y = 1; y < 15; y++) {
        for (let x = 1; x < 15; x++) {
          const p = keyAt(tx + x, ty + y);
          const n = keyAt(tx + x - 1, ty + y);
          if (
            n === p ||
            keyAt(tx + x + 1, ty + y) !== n ||
            keyAt(tx + x, ty + y - 1) !== n ||
            keyAt(tx + x, ty + y + 1) !== n
          ) continue;
          if (
            keyAt(tx + x - 1, ty + y - 1) === p &&
            keyAt(tx + x + 1, ty + y + 1) === p &&
            keyAt(tx + x - 1, ty + y + 1) === p &&
            keyAt(tx + x + 1, ty + y - 1) === p
          ) {
            dithered++;
          }
        }
      }
      worst = Math.max(worst, dithered / 256);
    }
  }
  return worst;
}

/**
 * Deterministically downsample a 1K raw NB3 generation to an overlapped 60x60 grid,
 * close-loop quilt it to seamless toroidal 48x48 (`quiltSeamlessTile`), gently align its
 * luminance distribution to the target stage ramp (preserving painterly shading without collapsing
 * to 1-2 colors), snap strictly onto the stage ramp, and eliminate all 4-connected orphans.
 */
function processRawToSeamless48(rawImg, rampHexes, {
  overlap = 12,
  borderTrimFrac = 0.05,
  lumaRange = [0.08, 0.92],
  lWeight = 1.15,
  chromaWeight = 1.15,
} = {}) {
  const trimX = Math.floor(rawImg.width * borderTrimFrac);
  const trimY = Math.floor(rawImg.height * borderTrimFrac);
  const inner = cropRect(rawImg, trimX, trimY, rawImg.width - trimX * 2, rawImg.height - trimY * 2);
  const extW = TARGET_SIZE + overlap;
  const extH = TARGET_SIZE + overlap;

  // Area-average into (48+overlap) x (48+overlap)
  const down = new Uint8Array(extW * extH * 4);
  for (let ty = 0; ty < extH; ty++) {
    const sy0 = Math.floor((ty * inner.height) / extH);
    const sy1 = Math.max(sy0 + 1, Math.floor(((ty + 1) * inner.height) / extH));
    for (let tx = 0; tx < extW; tx++) {
      const sx0 = Math.floor((tx * inner.width) / extW);
      const sx1 = Math.max(sx0 + 1, Math.floor(((tx + 1) * inner.width) / extW));
      let sr = 0, sg = 0, sb = 0, n = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          const o = (sy * inner.width + sx) * 4;
          sr += inner.data[o];
          sg += inner.data[o + 1];
          sb += inner.data[o + 2];
          n++;
        }
      }
      const doff = (ty * extW + tx) * 4;
      down[doff] = Math.round(sr / Math.max(1, n));
      down[doff + 1] = Math.round(sg / Math.max(1, n));
      down[doff + 2] = Math.round(sb / Math.max(1, n));
      down[doff + 3] = 255;
    }
  }

  // Closed-loop min-cut toroidal quilting -> exact 48x48 seamless RGBA
  const quilted = quiltSeamlessTile({ width: extW, height: extH, data: down }, TARGET_SIZE, TARGET_SIZE);

  // Build ordered target palette entries (sorted dark -> light by perceptual luminance)
  const entries = buildPaletteEntries(rampHexes).sort(
    (a, b) => lumaOf(...a.rgb) - lumaOf(...b.rgb),
  );
  const rampLumas = entries.map((e) => lumaOf(...e.rgb));
  const rampMinL = rampLumas[0];
  const rampMaxL = rampLumas[rampLumas.length - 1];
  const targetLoL = rampMinL + (rampMaxL - rampMinL) * lumaRange[0];
  const targetHiL = rampMinL + (rampMaxL - rampMinL) * lumaRange[1];

  // Percentile-align quilted luminance onto [targetLoL .. targetHiL] while preserving hue/shading
  const N = TARGET_SIZE * TARGET_SIZE;
  const pixLumas = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const o = i * 4;
    pixLumas[i] = lumaOf(quilted.data[o], quilted.data[o + 1], quilted.data[o + 2]);
  }
  const sortedL = Float64Array.from(pixLumas).sort();
  const srcLoL = sortedL[Math.floor(N * 0.03)];
  const srcHiL = sortedL[Math.floor(N * 0.97)];
  const srcSpan = Math.max(8, srcHiL - srcLoL);

  const out = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    const o = i * 4;
    const t = Math.max(0, Math.min(1, (pixLumas[i] - srcLoL) / srcSpan));
    const mappedL = targetLoL + t * (targetHiL - targetLoL);
    // Blend luminance-guided projection with OKLab hue fidelity inside target ramp
    const scale = pixLumas[i] > 1 ? mappedL / pixLumas[i] : 1;
    const nr = Math.max(0, Math.min(255, Math.round(quilted.data[o] * scale)));
    const ng = Math.max(0, Math.min(255, Math.round(quilted.data[o + 1] * scale)));
    const nb = Math.max(0, Math.min(255, Math.round(quilted.data[o + 2] * scale)));
    const k = nearestEntryIndex(nr, ng, nb, entries, lWeight, chromaWeight);
    const [pr, pg, pb] = entries[k].rgb;
    out[o] = pr;
    out[o + 1] = pg;
    out[o + 2] = pb;
    out[o + 3] = 255;
  }

  const cleaned = cleanSeamlessOrphansAndDither({ width: TARGET_SIZE, height: TARGET_SIZE, data: out });
  return { img: cleaned, audit: auditAsset(cleaned), toroidalOrphans: countToroidalOrphans(cleaned), dither: worstSubtileDither(cleaned) };
}

function rampHexesForSpec(spec) {
  const P = loadStagePalette(join(ROOT, spec.paletteFile), spec.paletteOrder);
  const codes = spec.ramp(P);
  return { P, codes, hexes: codes.map((c) => P.hex[c].toLowerCase()) };
}

/** Build a zoomed QA contact sheet showing every 48x48 texture at 4x (192x192) and 2x2 tiled at 2x (192x192). */
function buildQaContactSheet() {
  mkdirSync(QA_DIR, { recursive: true });
  const cols = 3;
  const rows = Math.ceil(BIOME_SPECS.length / cols);
  const tileView = 48 * 3; // 144px single 3x view
  const tiledView = 96 * 2; // 192px 2x2 tiled seamless check (at 2x zoom)
  const cellW = tileView + 8 + tiledView + 16;
  const cellH = tiledView + 24;
  const W = cols * cellW + 16;
  const H = rows * cellH + 16;
  const data = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    data[i * 4] = 18;
    data[i * 4 + 1] = 20;
    data[i * 4 + 2] = 28;
    data[i * 4 + 3] = 255;
  }

  const blitScaled = (src, dstX, dstY, scale, repeatX = 1, repeatY = 1) => {
    const outW = src.width * repeatX * scale;
    const outH = src.height * repeatY * scale;
    for (let y = 0; y < outH; y++) {
      const sy = Math.floor(y / scale) % src.height;
      for (let x = 0; x < outW; x++) {
        const sx = Math.floor(x / scale) % src.width;
        const so = (sy * src.width + sx) * 4;
        const dx = dstX + x;
        const dy = dstY + y;
        if (dx < 0 || dy < 0 || dx >= W || dy >= H) continue;
        const doff = (dy * W + dx) * 4;
        data[doff] = src.data[so];
        data[doff + 1] = src.data[so + 1];
        data[doff + 2] = src.data[so + 2];
        data[doff + 3] = 255;
      }
    }
  };

  for (let idx = 0; idx < BIOME_SPECS.length; idx++) {
    const spec = BIOME_SPECS[idx];
    const srcPath = join(SOURCES_DIR, `${spec.id}.png`);
    if (!existsSync(srcPath)) continue;
    const img = readPng(srcPath);
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x0 = 12 + col * cellW;
    const y0 = 12 + row * cellH;
    // Left: 3x single 48x48 view; Right: 2x2 tiled seamless view at 2x zoom
    blitScaled(img, x0, y0 + 24, 3, 1, 1);
    blitScaled(img, x0 + tileView + 8, y0, 2, 2, 2);
  }

  const outPath = join(QA_DIR, 'nb3_core_biomes_qa.png');
  writeFileSync(outPath, encodePng({ width: W, height: H, data }));
  console.log(`wrote QA board: ${outPath} (${W}x${H})`);
}

async function generateTextures(onlyIds, force = false) {
  mkdirSync(SOURCES_DIR, { recursive: true });
  mkdirSync(RAW_DIR, { recursive: true });

  const specs = onlyIds ? BIOME_SPECS.filter((s) => onlyIds.has(s.id)) : BIOME_SPECS;
  if (specs.length === 0) throw new Error('No matching biome specs for --only');

  // Run in small parallel batches of 3 to keep paid-tier generation fast and respectful
  const BATCH = 3;
  for (let start = 0; start < specs.length; start += BATCH) {
    const batch = specs.slice(start, start + BATCH);
    await Promise.all(
      batch.map(async (spec) => {
        const { hexes } = rampHexesForSpec(spec);
        let rawPath = !force
          ? ['.png', '.jpg', '.webp'].map((e) => join(RAW_DIR, `${spec.id}${e}`)).find((p) => existsSync(p))
          : null;
        if (!rawPath) {
          console.log(`[generate] ${spec.id} (${spec.stage}, ${hexes.length} ramp colors)...`);
          const res = await callNanoBanana3Api({
            model: 'gemini-nano-banana-3',
            aspectRatio: '1:1',
            imageSize: '1K',
            prompt: spec.prompt,
            timeoutMs: 90000,
          });
          if (!res.images.length) {
            throw new Error(`No image returned from gemini-nano-banana-3 for ${spec.id}`);
          }
          const first = res.images[0];
          const ext = first.mimeType.includes('jpeg') || first.mimeType.includes('jpg')
            ? '.jpg'
            : first.mimeType.includes('webp')
              ? '.webp'
              : '.png';
          rawPath = join(RAW_DIR, `${spec.id}${ext}`);
          writeFileSync(rawPath, first.buffer);
        } else {
          console.log(`[cached-raw] ${spec.id} -> ${rawPath}`);
        }
        const rawImg = decodeImageAny(rawPath);
        const { img, audit, toroidalOrphans, dither } = processRawToSeamless48(rawImg, hexes, {
          lumaRange: spec.lumaRange,
        });
        const outPath = join(SOURCES_DIR, `${spec.id}.png`);
        writeFileSync(outPath, encodePng(img));
        console.log(
          `[ok] ${spec.id}: ${img.width}x${img.height}, colors=${audit.uniqueColors}/${hexes.length}, ` +
          `orphans=${audit.orphans}/${toroidalOrphans}, dither=${(dither * 100).toFixed(1)}%, magenta=${audit.forbiddenMagenta}`,
        );
      }),
    );
  }
  buildQaContactSheet();
}

function resnapTextures(onlyIds) {
  mkdirSync(SOURCES_DIR, { recursive: true });
  const specs = onlyIds ? BIOME_SPECS.filter((s) => onlyIds.has(s.id)) : BIOME_SPECS;
  for (const spec of specs) {
    const { hexes } = rampHexesForSpec(spec);
    const rawPath = ['.png', '.jpg', '.webp'].map((e) => join(RAW_DIR, `${spec.id}${e}`)).find((p) => existsSync(p));
    if (!rawPath) throw new Error(`Missing raw file for ${spec.id} in ${RAW_DIR}`);
    const rawImg = decodeImageAny(rawPath);
    const { img, audit, toroidalOrphans, dither } = processRawToSeamless48(rawImg, hexes, {
      lumaRange: spec.lumaRange,
    });
    const outPath = join(SOURCES_DIR, `${spec.id}.png`);
    writeFileSync(outPath, encodePng(img));
    console.log(
      `[resnap] ${spec.id}: colors=${audit.uniqueColors}/${hexes.length}, ` +
      `orphans=${audit.orphans}/${toroidalOrphans}, dither=${(dither * 100).toFixed(1)}%, magenta=${audit.forbiddenMagenta}`,
    );
  }
  buildQaContactSheet();
}

export function checkAllBiomeTextures() {
  let failures = 0;
  for (const spec of BIOME_SPECS) {
    const relPath = `assets/tiles/sources/${spec.id}.png`;
    const absPath = join(ROOT, relPath);
    if (!existsSync(absPath)) {
      console.error(`FAIL ${spec.id}: missing ${relPath}`);
      failures++;
      continue;
    }
    const img = readPng(absPath);
    const { P, codes, hexes } = rampHexesForSpec(spec);
    const allowedSet = new Set(hexes);
    const audit = auditAsset(img);
    const torOrphans = countToroidalOrphans(img);
    const dither = worstSubtileDither(img);
    const badColors = audit.colors.filter((c) => !allowedSet.has(c.toLowerCase()));

    // Verify loadNb3BiomeTexture slices cleanly into 9 tiles and matches sampleAt parity
    const loaded = loadNb3BiomeTexture(ROOT, relPath, P, codes);
    let sliceMismatch = 0;
    for (let j = 0; j < 3; j++) {
      for (let i = 0; i < 3; i++) {
        const tile = loaded.tiles[pickNb3Index(i, j)];
        for (let ly = 0; ly < 16; ly++) {
          for (let lx = 0; lx < 16; lx++) {
            const px = i * 16 + lx;
            const wy = j * 16 + 15 - ly;
            if (tile[(ly << 4) | lx] !== loaded.sampleAt(px, wy)) sliceMismatch++;
          }
        }
      }
    }

    const errs = [];
    if (img.width !== TARGET_SIZE || img.height !== TARGET_SIZE) errs.push(`size=${img.width}x${img.height}`);
    if (audit.opaquePixels !== TARGET_SIZE * TARGET_SIZE) errs.push(`opaque=${audit.opaquePixels}`);
    if (audit.semiAlphaPixels !== 0) errs.push(`semiAlpha=${audit.semiAlphaPixels}`);
    if (audit.forbiddenMagenta !== 0) errs.push(`magenta=${audit.forbiddenMagenta}`);
    if (audit.orphans !== 0) errs.push(`orphans=${audit.orphans}`);
    if (torOrphans !== 0) errs.push(`toroidalOrphans=${torOrphans}`);
    if (badColors.length > 0) errs.push(`offPalette=${badColors.join(',')}`);
    if (audit.uniqueColors < 3) errs.push(`tooFlat(colors=${audit.uniqueColors})`);
    if (dither > 0.08) errs.push(`dither=${(dither * 100).toFixed(1)}%`);
    if (loaded.tiles.length !== 9 || sliceMismatch !== 0) errs.push(`sliceMismatch=${sliceMismatch}`);

    if (errs.length > 0) {
      console.error(`FAIL ${spec.id}: ${errs.join('; ')}`);
      failures++;
    } else {
      console.log(
        `PASS ${spec.id}: 48x48, colors=${audit.uniqueColors}/${hexes.length}, ` +
        `orphans=0/0, dither=${(dither * 100).toFixed(1)}%, sliceParity=100%`,
      );
    }
  }
  return failures;
}

async function main() {
  const args = process.argv.slice(2);
  const onlyArg = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
  const onlyIds = onlyArg ? new Set(onlyArg.split(',').map((s) => s.trim()).filter(Boolean)) : null;

  if (args.includes('--check')) {
    const failures = checkAllBiomeTextures();
    process.exit(failures ? 1 : 0);
  }
  if (args.includes('--generate')) {
    await generateTextures(onlyIds, args.includes('--force'));
    const failures = checkAllBiomeTextures();
    process.exit(failures ? 1 : 0);
  }
  if (args.includes('--resnap')) {
    resnapTextures(onlyIds);
    const failures = checkAllBiomeTextures();
    process.exit(failures ? 1 : 0);
  }
  if (args.includes('--qa')) {
    buildQaContactSheet();
    process.exit(0);
  }
  console.error('Usage: nb3_core_biomes_build.mjs [--generate [--only a,b] | --resnap [--only a,b] | --qa | --check]');
  process.exit(2);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
