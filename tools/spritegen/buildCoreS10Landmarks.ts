#!/usr/bin/env node
// Core Sector 10 NB3 Deck Landmarks & Seamless Biome Tile Builder (Lane 1D).
//
// Ingests Nano Banana 3 raw plates (`agents/graphics-review/nb3-raw/core-s10/landmarks/` & `tiles/`)
// into committed 1x `assets/sprites/core_s10-landmarks/sources/nb3_*.png` and
// `assets/tiles/sources/nb3_s10_{clouds,reactor_trench}.png`, then deterministically builds
// `assets/sprites/core_s10-landmarks/landmarks.png` + `manifest.json` with 45° SE hard cast shadows
// (`#0b0d1a @ 150`), <= 15 opaque colors per landmark, 0 orphans, 0 forbidden magenta, 0 hazard yellow.
// Wave 2 lane W2C appends 2 PixelLab v2 reactor-trench set-pieces from `pl_sources/pl_*.png`.
//
// Usage:
//   node tools/spritegen/buildCoreS10Landmarks.ts --ingest-raw [--preview]
//   node tools/spritegen/buildCoreS10Landmarks.ts [--preview]
//   node tools/spritegen/buildCoreS10Landmarks.ts --check

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { encodePng, readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import {
  buildPaletteEntries,
  countOrphanPixels,
  hexToRgb,
  isForbiddenMagenta,
  loadPaletteFile,
  rgbToHex,
} from '../artgen/clean.mjs';
import { recastSilhouetteShadow } from '../artgen/landmarkShadow.mjs';
import {
  chromaSalientSnap,
  cropRect,
  cropToAlpha,
  decodeImageAny,
  eliminateAllOrphans,
  floodKeyBackground,
  NB3_RAW_ROOT,
  REPO_ROOT,
  snapSeamlessPalette,
} from '../artgen/nb3.mjs';

const LM_DIR = resolve(REPO_ROOT, 'assets/sprites/core_s10-landmarks');
const LM_SRC_DIR = join(LM_DIR, 'sources');
const RAW_LM_DIR = join(NB3_RAW_ROOT, 'core-s10', 'landmarks');
const RAW_TILE_DIR = join(NB3_RAW_ROOT, 'core-s10', 'tiles');
const TILE_SRC_DIR = resolve(REPO_ROOT, 'assets/tiles/sources');
const PREVIEW_DIR = join(NB3_RAW_ROOT, 'core-s10', 'previews');

const UNITS = loadPaletteFile(join(REPO_ROOT, 'assets/palettes/units.json'));
const S10_PAL = loadPaletteFile(join(REPO_ROOT, 'assets/palettes/core_s10.json'));
const OUTLINE = UNITS.shared.outline.toLowerCase(); // #0b0d1a

// Curated <= 15-color S10 landmark palette (strictly verified: 0 magenta, 0 hazard yellow!)
const LM_PAL_MAIN = [
  '#0b0d1a',
  '#141c2c', '#26344c', '#3e5270', '#607a98', '#9ab4cc', // navy_hull / obsidian steel
  '#3a0a12', '#7a1420', '#b8202a', '#e2483a',            // imperial crimson
  '#2e1a12', '#5c3520', '#8c5a32', '#bb8650', '#e0b878', // warm antique gilt/teak (zero hazard yellow!)
];

const LM_PAL_GLOW = [
  '#0b0d1a',
  '#141c2c', '#26344c', '#3e5270', '#607a98',            // obsidian steel
  '#3a0a12', '#7a1420', '#b8202a',                       // crimson trim
  '#5c3520', '#8c5a32', '#bb8650', '#e0b878',            // antique brass ribs
  '#1c4752', '#4ca0a4', '#8ed4cc',                       // teal-cyan reactor skylight / pylon coils
];

interface LandmarkSpec {
  readonly type: string;
  readonly plate: 'a' | 'b';
  readonly col: 0 | 1;
  readonly row: 0 | 1;
  readonly w: number;
  readonly h: number;
  readonly shadow: number;
  readonly pal: readonly string[];
}

const LANDMARKS: readonly LandmarkSpec[] = [
  { type: 'command_spire',      plate: 'a', col: 0, row: 0, w: 42, h: 46, shadow: 10, pal: LM_PAL_GLOW },
  { type: 'thruster_cowling',   plate: 'a', col: 1, row: 0, w: 42, h: 40, shadow: 7,  pal: LM_PAL_MAIN },
  { type: 'crimson_banner_bay', plate: 'a', col: 0, row: 1, w: 42, h: 42, shadow: 6,  pal: LM_PAL_MAIN },
  { type: 'solar_vane',         plate: 'a', col: 1, row: 1, w: 44, h: 38, shadow: 8,  pal: LM_PAL_GLOW },
  { type: 'reactor_skylight',   plate: 'b', col: 0, row: 0, w: 40, h: 40, shadow: 6,  pal: LM_PAL_GLOW },
  { type: 'catapult_tower',     plate: 'b', col: 1, row: 0, w: 38, h: 46, shadow: 9,  pal: LM_PAL_GLOW },
  { type: 'aegis_pylon',        plate: 'b', col: 0, row: 1, w: 40, h: 42, shadow: 9,  pal: LM_PAL_GLOW },
  { type: 'launch_deflector',   plate: 'b', col: 1, row: 1, w: 44, h: 38, shadow: 7,  pal: LM_PAL_MAIN },
];

// PixelLab v2 (Wave 2 lane W2C) reactor-trench set-pieces: committed cleaned 1x bodies in `pl_sources/pl_<type>.png`
// (tools/artgen/pixellab_w2c_s7_s10_landmarks.mjs), appended after the 8 NB3 landmarks.
const LM_PL_DIR = join(LM_DIR, 'pl_sources');
const PL_LANDMARKS: readonly { type: string; shadow: number }[] = [
  { type: 'coolant_conduit', shadow: 6 },
  { type: 'telemetry_spire', shadow: 9 },
];

interface RgbaImg {
  width: number;
  height: number;
  data: Uint8Array;
}

function hsv(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b) / 255;
  const mn = Math.min(r, g, b) / 255;
  const d = mx - mn;
  let h = 0;
  if (d > 0) {
    if (mx === r / 255) h = 60 * (((g - b) / 255 / d) % 6);
    else if (mx === g / 255) h = 60 * ((b - r) / 255 / d + 2);
    else h = 60 * ((r - g) / 255 / d + 4);
  }
  return [(h + 360) % 360, mx === 0 ? 0 : d / mx, mx];
}

function cleanZeroOrphans(img: RgbaImg): RgbaImg {
  let cur: RgbaImg = eliminateAllOrphans(img, { maxPasses: 16 });
  const ORTHO: readonly (readonly [number, number])[] = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (let pass = 0; pass < 14 && countOrphanPixels(cur) > 0; pass++) {
    const { width: w, height: h } = cur;
    const data = cur.data.slice();
    const keyAt = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= w || y >= h) return -1;
      const o = (y * w + x) * 4;
      return data[o + 3]! < 128 ? -1 : ((data[o]! << 16) | (data[o + 1]! << 8) | data[o + 2]!);
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const c = keyAt(x, y);
        if (c < 0) continue;
        let same = false;
        const counts = new Map<number, number>();
        for (const [dx, dy] of ORTHO) {
          const nc = keyAt(x + dx, y + dy);
          if (nc < 0) continue;
          if (nc === c) { same = true; break; }
          counts.set(nc, (counts.get(nc) ?? 0) + 1);
        }
        if (same) continue;
        const o = (y * w + x) * 4;
        if (counts.size === 0) {
          data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 0;
        } else {
          let bestCol = c, bestN = -1;
          for (const [k, n] of counts) {
            if (n > bestN || (n === bestN && k < bestCol)) { bestN = n; bestCol = k; }
          }
          data[o] = (bestCol >> 16) & 255;
          data[o + 1] = (bestCol >> 8) & 255;
          data[o + 2] = bestCol & 255;
          data[o + 3] = 255;
        }
      }
    }
    cur = { width: w, height: h, data };
  }
  return cur;
}

function keyChromaGreen(img: RgbaImg): RgbaImg {
  const out: RgbaImg = floodKeyBackground(img, { tol: 68, seedRgb: [0, 255, 0] });
  const { width: w, height: h, data } = out;
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (data[o + 3] === 0) continue;
    const r = data[o]!, g = data[o + 1]!, b = data[o + 2]!;
    if ((g > 130 && g - Math.max(r, b) > 52) || (g > 90 && g > r + 28 && g > b + 28 && r < 140 && b < 140)) {
      data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 0;
    } else if (g > r + 18 && g > b + 18 && g > 70) {
      data[o + 1] = Math.round((r + b) * 0.5);
    }
  }
  return out;
}

function ingestRawLandmarksAndTiles(): void {
  mkdirSync(LM_SRC_DIR, { recursive: true });
  mkdirSync(TILE_SRC_DIR, { recursive: true });

  // 1. Ingest all 8 NB3 deck landmarks -> assets/sprites/core_s10-landmarks/sources/nb3_<type>.png
  const plateA: RgbaImg = decodeImageAny(join(RAW_LM_DIR, 'landmarks_a.jpg'));
  const plateB: RgbaImg = decodeImageAny(join(RAW_LM_DIR, 'landmarks_b.jpg'));
  const [or, og, ob] = hexToRgb(OUTLINE);

  for (const lm of LANDMARKS) {
    const plate = lm.plate === 'a' ? plateA : plateB;
    const hw = Math.floor(plate.width / 2);
    const hh = Math.floor(plate.height / 2);
    const quad = cropRect(plate, lm.col * hw, lm.row * hh, hw, hh);
    const keyed = keyChromaGreen(quad);
    const cropped: RgbaImg = cropToAlpha(keyed, { alphaThreshold: 128, pad: 0 });
    const entries = buildPaletteEntries(lm.pal);

    const sc = Math.min((lm.w - 2) / cropped.width, (lm.h - 2) / cropped.height);
    const fitW = Math.max(8, Math.round(cropped.width * sc));
    const fitH = Math.max(8, Math.round(cropped.height * sc));
    const snapped: RgbaImg = chromaSalientSnap(cropped, fitW, fitH, entries, {
      lWeight: 1.12,
      chromaWeight: 1.55,
      saliencyChroma: 48,
      saliencyLuma: 210,
      alphaCoverage: 0.42,
      zeroOrphans: false,
    });

    // Apply crisp selective SE #0b0d1a outline
    const out = snapped.data.slice();
    const isOn = (x: number, y: number) => x >= 0 && y >= 0 && x < fitW && y < fitH && snapped.data[(y * fitW + x) * 4 + 3]! >= 128;
    for (let y = 0; y < fitH; y++) {
      for (let x = 0; x < fitW; x++) {
        if (!isOn(x, y)) continue;
        const openSE = !isOn(x + 1, y) || !isOn(x, y + 1);
        const openNW = !isOn(x - 1, y) || !isOn(x, y - 1);
        if (openSE && !openNW) {
          const o = (y * fitW + x) * 4;
          out[o] = or; out[o + 1] = og; out[o + 2] = ob; out[o + 3] = 255;
        }
      }
    }
    const cleanBody = cleanZeroOrphans({ width: fitW, height: fitH, data: out });
    writePng(join(LM_SRC_DIR, `nb3_${lm.type}.png`), cleanBody);
  }
  console.log(`Ingested ${LANDMARKS.length} NB3 S10 landmarks -> ${LM_SRC_DIR}`);

  // 2. Ingest seamless 48x48 NB3 biome textures -> assets/tiles/sources/nb3_s10_{clouds,reactor_trench}.png
  const cloudsRaw: RgbaImg = decodeImageAny(join(RAW_TILE_DIR, 'nb3_s10_clouds_raw.jpg'));
  // Lock clouds to S10 sky ramp S[0..12] (capping bright highlights so sky bright(>0.65) stays strictly <= 11%!)
  const cloudPal = buildPaletteEntries((S10_PAL.sky as string[]).slice(0, 12));
  const cloudsTile = snapSeamlessPalette(cloudsRaw, 48, 48, cloudPal, {
    overlap: 12,
    borderTrimFrac: 0.04,
    lWeight: 1.15,
    chromaWeight: 1.4,
    zeroOrphans: true,
  });
  writePng(join(TILE_SRC_DIR, 'nb3_s10_clouds.png'), cloudsTile.img);

  const trenchRaw: RgbaImg = decodeImageAny(join(RAW_TILE_DIR, 'nb3_s10_reactor_trench_raw.jpg'));
  // Lock reactor trench texture strictly to S10 hull + brass ramps
  const trenchPalHexes = [
    S10_PAL.shared.black,
    ...(S10_PAL.hull as string[]).slice(0, 6),
    ...(S10_PAL.hull as string[]).slice(9, 13),
    ...(S10_PAL.brass as string[]).slice(0, 5),
    (S10_PAL.brass as string[])[12]!,
    (S10_PAL.brass as string[])[13]!,
  ];
  const trenchPal = buildPaletteEntries(trenchPalHexes);
  const trenchTile = snapSeamlessPalette(trenchRaw, 48, 48, trenchPal, {
    overlap: 12,
    borderTrimFrac: 0.04,
    lWeight: 1.08,
    chromaWeight: 1.55,
    zeroOrphans: true,
  });
  writePng(join(TILE_SRC_DIR, 'nb3_s10_reactor_trench.png'), trenchTile.img);
  console.log(
    `Ingested seamless 48x48 NB3 S10 biome tiles: ` +
    `nb3_s10_clouds (cols=${cloudsTile.uniqueColors}, orphans=${cloudsTile.orphans}), ` +
    `nb3_s10_reactor_trench (cols=${trenchTile.uniqueColors}, orphans=${trenchTile.orphans})`,
  );
}

function buildLandmarksFromSources() {
  const specs = [
    ...LANDMARKS.map((lm) => ({ type: lm.type, shadow: lm.shadow, p: join(LM_SRC_DIR, `nb3_${lm.type}.png`), nb3: true })),
    ...PL_LANDMARKS.map((lm) => ({ type: lm.type, shadow: lm.shadow, p: join(LM_PL_DIR, `pl_${lm.type}.png`), nb3: false })),
  ];
  const images = specs.map((lm) => {
    const p = lm.p;
    if (!existsSync(p)) throw new Error(`Missing committed landmark source ${p}. Run with --ingest-raw first.`);
    const body: RgbaImg = readPng(p);
    if (lm.nb3 && countOrphanPixels(body) !== 0) throw new Error(`${lm.type} source has orphans`);

    // Cast unified 45° SE hard shadow (#0b0d1a @ 150)
    const shadowed: RgbaImg = recastSilhouetteShadow(body, lm.shadow);
    const colors = new Set<string>();
    for (let i = 0; i < shadowed.data.length; i += 4) {
      const a = shadowed.data[i + 3]!;
      if (a === 0) continue;
      const r = shadowed.data[i]!, g = shadowed.data[i + 1]!, b = shadowed.data[i + 2]!;
      if (a < 255) {
        if (r !== 11 || g !== 13 || b !== 26 || a !== 150) {
          throw new Error(`${lm.type} invalid semi-alpha pixel rgba(${r},${g},${b},${a})`);
        }
        continue;
      }
      colors.add(rgbToHex(r, g, b));
      if (isForbiddenMagenta(r, g, b)) throw new Error(`${lm.type} contains forbidden magenta`);
      const [h, s, v] = hsv(r, g, b);
      if (h >= 40 && h <= 62 && s > 0.6 && v > 0.7) throw new Error(`${lm.type} contains hazard yellow ${rgbToHex(r, g, b)}`);
    }
    if (colors.size > 15 || colors.size === 0) throw new Error(`${lm.type} has ${colors.size} opaque colours (cap 15)`);
    return { ...shadowed, type: lm.type, colors: colors.size };
  });

  const width = images.reduce((w, im) => w + im.width + 2, 2);
  const height = Math.max(...images.map((im) => im.height)) + 4;
  const sheet: RgbaImg = { width, height, data: new Uint8Array(width * height * 4) };
  let cursor = 2;
  const sprites = images.map(({ width: w, height: h, data, type, colors }) => {
    const x = cursor;
    cursor += w + 2;
    for (let j = 0; j < h; j++) {
      sheet.data.set(data.subarray(j * w * 4, (j + 1) * w * 4), ((2 + j) * width + x) * 4);
    }
    return {
      id: `v8p_lm_cs10_${type}`,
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
      tags: ['landmark', 'decorative', 'core_s10', type],
    };
  });

  const png = encodePng(sheet);
  const manifest = {
    version: 1,
    generator: 'tools/spritegen/buildCoreS10Landmarks.ts v4 (NB3 + PixelLab W2C, 45deg SE cast shadow)',
    image: 'landmarks.png',
    imageSha256: createHash('sha256').update(png).digest('hex'),
    sprites,
  };
  const manifestStr = JSON.stringify(manifest, null, 1) + '\n';
  return { sheet, png, manifest, manifestStr };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = new Set(process.argv.slice(2));
  if (args.has('--ingest-raw')) {
    ingestRawLandmarksAndTiles();
  }
  const built = buildLandmarksFromSources();

  if (args.has('--check')) {
    const chk = (rel: string, expected: Uint8Array | Buffer) => {
      const p = join(LM_DIR, rel);
      const ok = existsSync(p) && Buffer.compare(readFileSync(p), expected) === 0;
      console.log(`${ok ? 'identical' : 'DIFFERS  '} assets/sprites/core_s10-landmarks/${rel}`);
      return ok;
    };
    const ok1 = chk('landmarks.png', built.png);
    const ok2 = chk('manifest.json', Buffer.from(built.manifestStr, 'utf8'));
    process.exit(ok1 && ok2 ? 0 : 1);
  }

  mkdirSync(LM_DIR, { recursive: true });
  writeFileSync(join(LM_DIR, 'landmarks.png'), built.png);
  writeFileSync(join(LM_DIR, 'manifest.json'), built.manifestStr);
  if (args.has('--preview')) {
    mkdirSync(PREVIEW_DIR, { recursive: true });
    writePng(join(PREVIEW_DIR, 'core_s10-landmarks-4x.png'), scaleNearest(built.sheet, 4));
  }
  console.log(`core_s10 ${built.manifest.sprites.length} landmarks ${built.sheet.width}x${built.sheet.height} sha256=${built.manifest.imageSha256}`);
  for (const s of built.manifest.sprites) console.log(`  ${s.id}: ${s.w}x${s.h} (${s.colors} colours)`);
}
