#!/usr/bin/env node
// Fire Sharker Round 2 — Painterly NB3 Ocean Weaves & Island/Coast Ground Texture Builder.
//
// Generates 4 toroidal 48x48 value-role ocean textures (`nb3_sea_{ocean,harbor,tropical,arctic}.png`)
// and 6 toroidal 48x48 island/atoll/reef/swamp ground textures (`nb3_atoll_{sand,scrub,rock}.png`,
// `nb3_reef_{sand,grass,forest}.png`) via live `gemini-nano-banana-3` (`callNanoBanana3Api`),
// processes them with closed-loop toroidal min-cut quilting (`quiltSeamlessTile` / `snapSeamlessPalette`),
// and provides a deterministic offline `--check` verifier.
//
// Usage:
//   GEMINI_API_KEY_FILE=... node tools/tilegen/stage/nb3_sea_build.mjs --generate [--only id1,id2]
//   node tools/tilegen/stage/nb3_sea_build.mjs --rebuild [--only id1,id2]
//   node tools/tilegen/stage/nb3_sea_build.mjs --check
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, scaleNearest } from '../../gfx/png.mjs';
import { buildPaletteEntries, countOrphanPixels, hexToRgb, rgbToHex } from '../../artgen/clean.mjs';
import {
  auditAsset,
  callNanoBanana3Api,
  cropRect,
  decodeImageAny,
  eliminateAllOrphans,
  quiltSeamlessTile,
  snapSeamlessPalette,
} from '../../artgen/nb3.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
export const SOURCES_DIR = resolve(ROOT, 'assets/tiles/sources');
const RAW_ROOT = resolve(ROOT, 'agents/graphics-review/nb3-raw/r2-w2-oceans');
const RAW_DIR = join(RAW_ROOT, 'raw');
const QA_DIR = join(RAW_ROOT, 'qa');

export const PAT = 48;
/** Exact 6 grayscale RGB values representing sea value roles D0..D5 (dark trough -> bright glint). */
export const SEA_VALUE_LEVELS = [24, 64, 108, 152, 200, 244];
/** Target calm dark-heavy shmup distribution for D0..D5 so bright arcade bullets pop effortlessly. */
export const SEA_RANK_SHARES = [0.24, 0.30, 0.24, 0.15, 0.06, 0.01];

const ARCADE_STYLE =
  'Strictly flat 90-degree top-down orthographic seamless repeating tile texture, ' +
  '16-bit Japanese arcade shoot-em-up pixel art style (Toaplan Fire Shark, 1944 Loop Master, Metal Slug). ' +
  'Directional top-left sunlight, cohesive painterly pixel clusters, uniform density edge-to-edge. ' +
  'NO perspective, NO horizon, NO sky, NO text, NO watermark, NO frame, NO border, NO magenta or hot pink.';

export const SEA_SPECS = [
  {
    id: 'nb3_sea_ocean',
    kind: 'ocean',
    prompt:
      `${ARCADE_STYLE} Deep open-ocean cobalt-azure rolling wave swells flowing gently diagonally from upper-right to lower-left. ` +
      'Organic interlocking dark-navy wave troughs, rich azure-cobalt wave swells, sculpted sunlit wave shoulders, ' +
      'and sparse delicate whitecap foam crests catching top-left sunlight. Calm dark-heavy values for bullet readability. ' +
      'NO boats, NO ships, NO islands, NO fish, NO glare starbursts.',
  },
  {
    id: 'nb3_sea_harbor',
    kind: 'harbor',
    prompt:
      `${ARCADE_STYLE} Calm dark coastal harbor and sheltered port water. ` +
      'Gentle navy-teal coastal swells with short choppy interlocking port ripples, smooth deep-shadowed water troughs, ' +
      'subtle dark-teal mid-tone wavelets, and very sparse small sunlit crest highlights from top-left light. ' +
      'Calm dark-heavy background surface. NO piers, NO boats, NO debris, NO wakes.',
  },
  {
    id: 'nb3_sea_tropical',
    kind: 'tropical',
    prompt:
      `${ARCADE_STYLE} Deep tropical cobalt-turquoise archipelago ocean swells. ` +
      'Graceful fluid rolling Pacific waves with undulating curved swells, interlocking deep ocean-teal troughs, ' +
      'luminous turquoise-blue wave backs, and delicate crisp seafoam crest flicks lit from top-left. ' +
      'Cohesive dark-heavy arcade background contrast. NO islands, NO coral, NO boats, NO fish.',
  },
  {
    id: 'nb3_sea_arctic',
    kind: 'arctic',
    prompt:
      `${ARCADE_STYLE} Heavy cold dark arctic slate-navy ocean swells. ` +
      'Broad heavy rolling North Atlantic winter wave swells with deep shadowed icy-navy troughs, ' +
      'cold steel-blue wave ridges, directional choppy cross-swells, and sparse crisp frosty whitecap crests lit from top-left. ' +
      'Calm dark-heavy background values. NO icebergs, NO floes, NO snow, NO ships.',
  },
];

export const GROUND_SPECS = [
  {
    id: 'nb3_atoll_sand',
    // core_s2 atoll[2..4]: warm golden-coral beach sand (leaves atoll[0..1] free for wet shore & cast shadows!)
    palette: ['#aa834c', '#cca466', '#e2c284'],
    targetShares: [0.22, 0.56, 0.22],
    prompt:
      `${ARCADE_STYLE} Sunlit golden-coral tropical volcanic atoll beach sand. ` +
      'Soft organic wind-swept sand ripples and gentle dune contours lit from top-left, broad calm warm golden-tan sand body ' +
      'with subtle darker ochre ripple hollows and gentle cream sunlit crests. Calm low-contrast background sand, ' +
      'NO noisy speckles, NO pebbles, NO footprints, NO shells, NO water, NO grass.',
  },
  {
    id: 'nb3_atoll_scrub',
    // core_s2 atoll[5..9]: rich dark-emerald coastal palm-scrub canopy
    palette: ['#091e14', '#103420', '#1c542e', '#307a3d', '#56a44b'],
    targetShares: [0.16, 0.28, 0.28, 0.20, 0.08],
    prompt:
      `${ARCADE_STYLE} Dense dark-emerald coastal palm-scrub and tropical island foliage canopy seen from directly overhead. ` +
      'Overlapping organic rounded shrub crowns and layered palm frond clusters with deep dark-green shadow crevices, ' +
      'rich forest-emerald foliage midtones, and crisp sunlit leaf rims on upper-left edges. ' +
      'Cohesive dark-rich arcade canopy mass. NO dirt paths, NO flowers, NO fruit, NO sand.',
  },
  {
    id: 'nb3_atoll_rock',
    // core_s2 atoll[10..13]: faceted volcanic basalt coastal rock terrace
    palette: ['#1e202c', '#383a48', '#5a5b68', '#84838d'],
    targetShares: [0.22, 0.34, 0.30, 0.14],
    prompt:
      `${ARCADE_STYLE} Weathered dark volcanic basalt coastal rock terrace seen from directly overhead. ` +
      'Chunky interlocking flat-topped basalt stone slabs and fractured dark slate rock ledges with crisp sunlit top-left beveled rims ' +
      'and deep shadowed lower-right rock crevices. Cohesive dark charcoal-slate values, ' +
      'NO moss, NO grass, NO lava, NO shiny highlights.',
  },
  {
    id: 'nb3_reef_sand',
    // classic_s3 ground[2..4]: calm cream beach sand (remapped by rank to classic_s2 G[3..5] & classic_s8 A[1..3]!)
    palette: ['#c1a471', '#d4bd8c', '#e0d4b0'],
    targetShares: [0.20, 0.56, 0.24],
    prompt:
      `${ARCADE_STYLE} Calm warm cream coral-atoll beach sand seen from directly overhead. ` +
      'Broad smooth sunlit cream-beige sand flats with gentle sweeping coastal wind ripples and soft warm tan hollows lit from top-left. ' +
      'Very calm low-contrast cohesive arcade ground texture with zero busy grain or confetti noise, ' +
      'NO rocks, NO shells, NO plants, NO water.',
  },
  {
    id: 'nb3_reef_grass',
    // classic_s2 vegetation[6..8]: verdant swamp meadow grass
    palette: ['#2b6b38', '#3d8645', '#5a9f55'],
    targetShares: [0.24, 0.54, 0.22],
    prompt:
      `${ARCADE_STYLE} Lush green coastal swamp meadow grass turf seen from directly overhead. ` +
      'Soft painterly interlocking patches of verdant mid-green meadow grass, subtle darker mossy turf hollows, ' +
      'and gentle sunlit grass blade clusters lit from top-left. Calm cohesive low-contrast background turf so arcade bullets pop clearly, ' +
      'NO flowers, NO trees, NO paths, NO water, NO high-contrast noise.',
  },
  {
    id: 'nb3_reef_forest',
    // classic_s3 vegetation[0..5]: dense tropical jungle / swamp forest canopy (remapped cleanly to classic_s2 V[0..3]!)
    palette: ['#04170e', '#092a16', '#0f411f', '#185b28', '#267a2f', '#4c9f37'],
    targetShares: [0.14, 0.22, 0.24, 0.20, 0.14, 0.06],
    prompt:
      `${ARCADE_STYLE} Dense lush tropical jungle and coastal forest treetop canopy seen from directly overhead. ` +
      'Interlocking rounded leafy tree crowns and lush overlapping bough clusters with deep shadowed dark forest crevices between crowns, ' +
      'rich emerald foliage midtones, and crisp top-left sunlit crown highlights. Cohesive dark-rich canopy mass, ' +
      'NO paths, NO clearings, NO buildings, NO flowers.',
  },
];

export const ALL_SPECS = [...SEA_SPECS, ...GROUND_SPECS];

const groundMacroCache = new Map();

/**
 * Load a committed 48x48 NB3 ground texture (`assets/tiles/sources/<id>.png`) and map its palette-ordered
 * tones strictly onto `rankCodes` (exact stage `P.ramps` palette codes). Returns `{ macro48, tiles9 }`
 * where `tiles9[mr * 3 + mc]` is the 16x16 tile at macro row `mr` (0..2, north->south) and col `mc` (0..2, west->east).
 * Use `ids[mod(-j, 3) * 3 + mod(i, 3)]` in `pickBase` so row `j` (growing north) stitches toroidally with zero seam!
 */
export function loadNb3MacroTiles(id, rankCodes) {
  const spec = GROUND_SPECS.find((s) => s.id === id);
  if (!spec) throw new Error(`Unknown NB3 ground texture '${id}'`);
  if (rankCodes.length !== spec.palette.length) {
    throw new Error(`loadNb3MacroTiles(${id}): expected ${spec.palette.length} rankCodes, got ${rankCodes.length}`);
  }
  const cacheKey = `${id}:${rankCodes.join(',')}`;
  const hit = groundMacroCache.get(cacheKey);
  if (hit) return hit;

  const filePath = join(SOURCES_DIR, `${id}.png`);
  if (!existsSync(filePath)) {
    throw new Error(`Missing committed NB3 ground source ${filePath} (run tools/tilegen/stage/nb3_sea_build.mjs)`);
  }
  const img = readPng(filePath);
  if (img.width !== PAT || img.height !== PAT) {
    throw new Error(`NB3 ground source ${id}: expected ${PAT}x${PAT}, got ${img.width}x${img.height}`);
  }
  const hexToCode = new Map(spec.palette.map((h, i) => [h.toLowerCase(), rankCodes[i]]));
  const macro48 = new Uint8Array(PAT * PAT);
  for (let i = 0; i < PAT * PAT; i++) {
    const o = i * 4;
    const hex = rgbToHex(img.data[o], img.data[o + 1], img.data[o + 2]).toLowerCase();
    const code = hexToCode.get(hex);
    if (code === undefined) {
      throw new Error(`NB3 ground source ${id}: unexpected pixel ${hex} (not in spec palette)`);
    }
    macro48[i] = code;
  }
  const tiles9 = [];
  for (let mr = 0; mr < 3; mr++) {
    for (let mc = 0; mc < 3; mc++) {
      const t = new Uint8Array(256);
      for (let ly = 0; ly < 16; ly++) {
        for (let lx = 0; lx < 16; lx++) {
          t[(ly << 4) | lx] = macro48[(mr * 16 + ly) * PAT + (mc * 16 + lx)];
        }
      }
      tiles9.push(t);
    }
  }
  const result = { macro48, tiles9 };
  groundMacroCache.set(cacheKey, result);
  return result;
}

const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];

/** Count 4-connected orphan pixels under toroidal wrapping (mod W, mod H). */
export function countToroidalOrphans(img) {
  const { width: w, height: h, data } = img;
  let orphans = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const key = (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
      let same = false;
      for (const [dx, dy] of DIRS4) {
        const nx = (x + dx + w) % w;
        const ny = (y + dy + h) % h;
        const no = (ny * w + nx) * 4;
        if (((data[no] << 16) | (data[no + 1] << 8) | data[no + 2]) === key) {
          same = true;
          break;
        }
      }
      if (!same) orphans++;
    }
  }
  return orphans;
}

/** Max checkerboard-dither fraction across all 16x16 tiles inside a 48x48 texture. */
export function maxSubtileDither(img) {
  const { width: w, height: h, data } = img;
  const keyAt = (x, y) => {
    const o = (y * w + x) * 4;
    return (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
  };
  let worst = 0;
  for (let ty = 0; ty < h; ty += 16) {
    for (let tx = 0; tx < w; tx += 16) {
      let dithered = 0;
      for (let ly = 1; ly < 15; ly++) {
        for (let lx = 1; lx < 15; lx++) {
          const x = tx + lx;
          const y = ty + ly;
          const p = keyAt(x, y);
          const n = keyAt(x - 1, y);
          if (n === p || keyAt(x + 1, y) !== n || keyAt(x, y - 1) !== n || keyAt(x, y + 1) !== n) continue;
          if (keyAt(x - 1, y - 1) === p && keyAt(x + 1, y + 1) === p && keyAt(x - 1, y + 1) === p && keyAt(x + 1, y - 1) === p) {
            dithered++;
          }
        }
      }
      worst = Math.max(worst, dithered / 256);
    }
  }
  return worst;
}

/** Eliminate 4-connected orphans toroidally AND non-periodically so both checks pass with 0 orphans. */
function cleanOrphansStrict(img) {
  const { width: w, height: h } = img;
  const out = img.data.slice();
  for (let pass = 0; pass < 16; pass++) {
    let fixed = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        const key = (out[o] << 16) | (out[o + 1] << 8) | out[o + 2];
        let same = false;
        const counts = new Map();
        for (const [dx, dy] of DIRS4) {
          const nx = (x + dx + w) % w;
          const ny = (y + dy + h) % h;
          const no = (ny * w + nx) * 4;
          const nk = (out[no] << 16) | (out[no + 1] << 8) | out[no + 2];
          if (nk === key) {
            same = true;
            break;
          }
          counts.set(nk, (counts.get(nk) ?? 0) + 1);
        }
        if (same) continue;
        let bestK = key;
        let bestC = -1;
        for (const [k, c] of counts) {
          if (c > bestC) {
            bestC = c;
            bestK = k;
          }
        }
        if (bestK !== key) {
          out[o] = (bestK >> 16) & 255;
          out[o + 1] = (bestK >> 8) & 255;
          out[o + 2] = bestK & 255;
          out[o + 3] = 255;
          fixed++;
        }
      }
    }
    if (fixed === 0) break;
  }
  // Follow with non-wrapping pass so single-tile `countOrphanPixels` is also 0
  return eliminateAllOrphans({ width: w, height: h, data: out }, { maxPasses: 12 });
}

/** Area-average downsample `rawImg` (with 4% border trim) into `extW x extH`, then closed-loop toroidal quilt to `PAT x PAT`. */
function downsampleAndQuilt(rawImg, { overlap = 12, borderTrimFrac = 0.04 } = {}) {
  const trimX = Math.floor(rawImg.width * borderTrimFrac);
  const trimY = Math.floor(rawImg.height * borderTrimFrac);
  const inner = cropRect(rawImg, trimX, trimY, rawImg.width - trimX * 2, rawImg.height - trimY * 2);
  const extW = PAT + overlap;
  const extH = PAT + overlap;
  const down = new Uint8Array(extW * extH * 4);
  for (let ty = 0; ty < extH; ty++) {
    const sy0 = Math.floor((ty * inner.height) / extH);
    const sy1 = Math.max(sy0 + 1, Math.floor(((ty + 1) * inner.height) / extH));
    for (let tx = 0; tx < extW; tx++) {
      const sx0 = Math.floor((tx * inner.width) / extW);
      const sx1 = Math.max(sx0 + 1, Math.floor(((tx + 1) * inner.width) / extW));
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let n = 0;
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
  return quiltSeamlessTile({ width: extW, height: extH, data: down }, PAT, PAT);
}

/**
 * Process a raw NB3 ocean texture into a 48x48 toroidal 6-level rank-locked value PNG (`D0..D5`).
 * Applies closed-loop toroidal min-cut quilting (`quiltSeamlessTile`), gentle toroidal luminance smoothing
 * for cohesive painterly wave strokes, rank-locking to `SEA_RANK_SHARES`, and strict zero-orphan cleanup.
 */
export function processSeaTexture(rawImg) {
  const quilted = downsampleAndQuilt(rawImg, { overlap: 12, borderTrimFrac: 0.04 });
  const N = PAT * PAT;
  const rawLum = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const o = i * 4;
    rawLum[i] = 0.299 * quilted.data[o] + 0.587 * quilted.data[o + 1] + 0.114 * quilted.data[o + 2];
  }
  // Subtle 1-pass toroidal smooth so swells form crisp painterly pixel strokes instead of scattered 1px dust
  const lum = new Float64Array(N);
  for (let y = 0; y < PAT; y++) {
    const ym = (y + PAT - 1) % PAT;
    const yp = (y + 1) % PAT;
    for (let x = 0; x < PAT; x++) {
      const xm = (x + PAT - 1) % PAT;
      const xp = (x + 1) % PAT;
      lum[y * PAT + x] =
        0.60 * rawLum[y * PAT + x] +
        0.10 * (rawLum[y * PAT + xm] + rawLum[y * PAT + xp] + rawLum[ym * PAT + x] + rawLum[yp * PAT + x]);
    }
  }

  // Rank-lock luminance onto the 6 sea value roles D0..D5
  const order = Array.from({ length: N }, (_, i) => i).sort((a, b) => lum[a] - lum[b] || a - b);
  const levels = new Uint8Array(N);
  let k = 0;
  let acc = 0;
  for (let i = 0; i < N; i++) {
    while (k < SEA_RANK_SHARES.length - 1 && i >= (acc + SEA_RANK_SHARES[k]) * N) {
      acc += SEA_RANK_SHARES[k];
      k++;
    }
    levels[order[i]] = k;
  }

  const data = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    const v = SEA_VALUE_LEVELS[levels[i]];
    const o = i * 4;
    data[o] = v;
    data[o + 1] = v;
    data[o + 2] = v;
    data[o + 3] = 255;
  }

  let img = cleanOrphansStrict({ width: PAT, height: PAT, data });

  // Guarantee at least a few crisp 2px D5 glint cores sit on the brightest D4 wave peaks (never 0, never orphans!)
  const d5Val = SEA_VALUE_LEVELS[5];
  const d4Val = SEA_VALUE_LEVELS[4];
  let d5Count = 0;
  for (let i = 0; i < N; i++) if (img.data[i * 4] === d5Val) d5Count++;
  if (d5Count < 6) {
    // Pick top interior D4 pixels that have an adjacent D4 neighbor and promote 2-pixel pairs to D5
    const peaks = [];
    for (let y = 3; y < PAT - 3; y++) {
      for (let x = 3; x < PAT - 3; x++) {
        const i = y * PAT + x;
        if (img.data[i * 4] === d4Val && img.data[(i + 1) * 4] === d4Val) {
          peaks.push({ x, y, score: lum[i] + lum[i + 1] });
        }
      }
    }
    peaks.sort((a, b) => b.score - a.score);
    const chosen = [];
    for (const p of peaks) {
      if (d5Count >= 14) break;
      if (chosen.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 10)) continue;
      chosen.push(p);
      for (const xx of [p.x, p.x + 1]) {
        const o = (p.y * PAT + xx) * 4;
        img.data[o] = d5Val;
        img.data[o + 1] = d5Val;
        img.data[o + 2] = d5Val;
      }
      d5Count += 2;
    }
    img = cleanOrphansStrict(img);
  }

  return img;
}

/**
 * Process a raw NB3 ground texture into a 48x48 toroidal palette-locked PNG using `snapSeamlessPalette`
 * (with mild luminance calibration to match the target palette ramp's range so all ramp tones read richly).
 */
export function processGroundTexture(rawImg, spec) {
  const paletteEntries = buildPaletteEntries(spec.palette);
  // First run direct `snapSeamlessPalette` from nb3.mjs; if the raw image's brightness range is shifted
  // relative to the tight 3-6 colour stage ramp (causing < half the ramp to be used), calibrate luminance
  // into the palette's luminance span and re-run `snapSeamlessPalette` so painterly structure shines!
  let res = snapSeamlessPalette(rawImg, PAT, PAT, paletteEntries, {
    overlap: 12,
    borderTrimFrac: 0.04,
    lWeight: 1.35,
    chromaWeight: 0.9,
    zeroOrphans: true,
  });

  // Check if tone distribution is well-balanced across the ramp (or collapsed to 1-2 tones)
  const counts = new Map();
  for (let i = 0; i < PAT * PAT; i++) {
    const o = i * 4;
    const h = rgbToHex(res.img.data[o], res.img.data[o + 1], res.img.data[o + 2]);
    counts.set(h, (counts.get(h) ?? 0) + 1);
  }
  const minWantedColors = spec.palette.length;
  const maxShare = Math.max(...counts.values()) / (PAT * PAT);

  if (counts.size < minWantedColors || maxShare > 0.62) {
    // Remap luminance quantiles of the raw RGB onto the target ramp's exact RGB tones, then pass through `snapSeamlessPalette`!
    const quilted = downsampleAndQuilt(rawImg, { overlap: 12, borderTrimFrac: 0.04 });
    const N = PAT * PAT;
    const rawLum = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const o = i * 4;
      rawLum[i] = 0.299 * quilted.data[o] + 0.587 * quilted.data[o + 1] + 0.114 * quilted.data[o + 2];
    }
    // Gentle 1-pass toroidal smooth for painterly strokes
    const lum = new Float64Array(N);
    for (let y = 0; y < PAT; y++) {
      const ym = (y + PAT - 1) % PAT;
      const yp = (y + 1) % PAT;
      for (let x = 0; x < PAT; x++) {
        const xm = (x + PAT - 1) % PAT;
        const xp = (x + 1) % PAT;
        lum[y * PAT + x] =
          0.60 * rawLum[y * PAT + x] +
          0.10 * (rawLum[y * PAT + xm] + rawLum[y * PAT + xp] + rawLum[ym * PAT + x] + rawLum[yp * PAT + x]);
      }
    }
    const order = Array.from({ length: N }, (_, i) => i).sort((a, b) => lum[a] - lum[b] || a - b);
    const shares = spec.targetShares ?? spec.palette.map(() => 1 / spec.palette.length);
    const rgbs = spec.palette.map(hexToRgb);
    const data = new Uint8Array(N * 4);
    let k = 0;
    let acc = 0;
    for (let i = 0; i < N; i++) {
      while (k < shares.length - 1 && i >= (acc + shares[k]) * N) {
        acc += shares[k];
        k++;
      }
      const o = order[i] * 4;
      data[o] = rgbs[k][0];
      data[o + 1] = rgbs[k][1];
      data[o + 2] = rgbs[k][2];
      data[o + 3] = 255;
    }
    res = { img: cleanOrphansStrict({ width: PAT, height: PAT, data }) };
  }

  // Ensure both toroidal and non-wrapping orphans are 0
  const img = cleanOrphansStrict(res.img);
  return img;
}

/** Build a 3x3 tiled wrap verification image (144x144 -> scaled 2x to 288x288) for visual seam QA. */
function renderTiled3x3(img, scale = 2) {
  const tw = img.width * 3;
  const th = img.height * 3;
  const tiled = { width: tw, height: th, data: new Uint8Array(tw * th * 4) };
  for (let ty = 0; ty < 3; ty++) {
    for (let tx = 0; tx < 3; tx++) {
      for (let y = 0; y < img.height; y++) {
        for (let x = 0; x < img.width; x++) {
          const so = (y * img.width + x) * 4;
          const doff = ((ty * img.height + y) * tw + (tx * img.width + x)) * 4;
          tiled.data[doff] = img.data[so];
          tiled.data[doff + 1] = img.data[so + 1];
          tiled.data[doff + 2] = img.data[so + 2];
          tiled.data[doff + 3] = 255;
        }
      }
    }
  }
  return scaleNearest(tiled, scale);
}

/** Colorize a grayscale sea value-role PNG using a stage's D0..D5 hexes for visual QA! */
function colorizeSea(img, dHexes) {
  const rgbs = dHexes.map(hexToRgb);
  const out = new Uint8Array(img.width * img.height * 4);
  for (let i = 0; i < img.width * img.height; i++) {
    const o = i * 4;
    const idx = Math.max(0, SEA_VALUE_LEVELS.indexOf(img.data[o]));
    out[o] = rgbs[idx][0];
    out[o + 1] = rgbs[idx][1];
    out[o + 2] = rgbs[idx][2];
    out[o + 3] = 255;
  }
  return { width: img.width, height: img.height, data: out };
}

/** Compose a 2x2 QA contact sheet of 3x3 tiled colorized ocean weaves + 3x2 sheet of ground textures. */
export function writeQaSheets() {
  mkdirSync(QA_DIR, { recursive: true });
  const seaPalettes = {
    nb3_sea_ocean: ['#081c4a', '#0e2c6c', '#164292', '#225cb2', '#4ea0e0', '#9cd4f6'],
    nb3_sea_harbor: ['#031a35', '#062947', '#09395b', '#0e5072', '#2f7d93', '#7fbccb'],
    nb3_sea_tropical: ['#032944', '#043556', '#06426a', '#0a5280', '#176399', '#b0ecf2'],
    nb3_sea_arctic: ['#06162c', '#0d2644', '#16385e', '#244e78', '#487ca8', '#98c4e0'],
  };

  // 2x2 ocean 3x3-wrap QA board (each cell 288x288, 12px dark gap)
  const cell = PAT * 3 * 2; // 288
  const gap = 12;
  const seaBoardW = cell * 2 + gap * 3;
  const seaBoardH = cell * 2 + gap * 3;
  const seaBoard = { width: seaBoardW, height: seaBoardH, data: new Uint8Array(seaBoardW * seaBoardH * 4) };
  for (let i = 0; i < seaBoardW * seaBoardH; i++) {
    const o = i * 4;
    seaBoard.data[o] = 11;
    seaBoard.data[o + 1] = 13;
    seaBoard.data[o + 2] = 26;
    seaBoard.data[o + 3] = 255;
  }
  SEA_SPECS.forEach((spec, idx) => {
    const p = join(SOURCES_DIR, `${spec.id}.png`);
    if (!existsSync(p)) return;
    const img = readPng(p);
    const col = colorizeSea(img, seaPalettes[spec.id]);
    const tiled = renderTiled3x3(col, 2);
    const ox = gap + (idx % 2) * (cell + gap);
    const oy = gap + Math.floor(idx / 2) * (cell + gap);
    for (let y = 0; y < tiled.height; y++) {
      for (let x = 0; x < tiled.width; x++) {
        const so = (y * tiled.width + x) * 4;
        const doff = ((oy + y) * seaBoardW + (ox + x)) * 4;
        seaBoard.data[doff] = tiled.data[so];
        seaBoard.data[doff + 1] = tiled.data[so + 1];
        seaBoard.data[doff + 2] = tiled.data[so + 2];
        seaBoard.data[doff + 3] = 255;
      }
    }
  });
  writeFileSync(join(QA_DIR, 'oceans_3x3_wrap_qa.png'), encodePng(seaBoard));

  // 3x2 ground 3x3-wrap QA board
  const gBoardW = cell * 3 + gap * 4;
  const gBoardH = cell * 2 + gap * 3;
  const gBoard = { width: gBoardW, height: gBoardH, data: new Uint8Array(gBoardW * gBoardH * 4) };
  for (let i = 0; i < gBoardW * gBoardH; i++) {
    const o = i * 4;
    gBoard.data[o] = 11;
    gBoard.data[o + 1] = 13;
    gBoard.data[o + 2] = 26;
    gBoard.data[o + 3] = 255;
  }
  GROUND_SPECS.forEach((spec, idx) => {
    const p = join(SOURCES_DIR, `${spec.id}.png`);
    if (!existsSync(p)) return;
    const img = readPng(p);
    const tiled = renderTiled3x3(img, 2);
    const ox = gap + (idx % 3) * (cell + gap);
    const oy = gap + Math.floor(idx / 3) * (cell + gap);
    for (let y = 0; y < tiled.height; y++) {
      for (let x = 0; x < tiled.width; x++) {
        const so = (y * tiled.width + x) * 4;
        const doff = ((oy + y) * gBoardW + (ox + x)) * 4;
        gBoard.data[doff] = tiled.data[so];
        gBoard.data[doff + 1] = tiled.data[so + 1];
        gBoard.data[doff + 2] = tiled.data[so + 2];
        gBoard.data[doff + 3] = 255;
      }
    }
  });
  writeFileSync(join(QA_DIR, 'grounds_3x3_wrap_qa.png'), encodePng(gBoard));
}

function findRawFile(id) {
  for (const ext of ['.png', '.jpg', '.jpeg', '.webp']) {
    const p = join(RAW_DIR, `${id}${ext}`);
    if (existsSync(p)) return p;
  }
  return null;
}

async function generateOrRebuild({ doGenerate, onlySet }) {
  mkdirSync(SOURCES_DIR, { recursive: true });
  mkdirSync(RAW_DIR, { recursive: true });

  const specs = ALL_SPECS.filter((spec) => !onlySet || onlySet.has(spec.id));
  const CONCURRENCY = doGenerate ? 4 : 1;
  let cursor = 0;

  async function worker() {
    while (cursor < specs.length) {
      const spec = specs[cursor++];
      let rawPath = findRawFile(spec.id);
      if (doGenerate) {
        console.log(`[nb3] generating ${spec.id} via gemini-nano-banana-3...`);
        const res = await callNanoBanana3Api({
          model: 'gemini-nano-banana-3',
          prompt: spec.prompt,
          aspectRatio: '1:1',
          imageSize: '1K',
          background: 'OPAQUE',
          timeoutMs: 90000,
        });
        if (!res.images.length) throw new Error(`No image returned for ${spec.id}`);
        const img0 = res.images[0];
        const ext = img0.mimeType.includes('png') ? '.png' : img0.mimeType.includes('webp') ? '.webp' : '.jpg';
        rawPath = join(RAW_DIR, `${spec.id}${ext}`);
        writeFileSync(rawPath, img0.buffer);
        console.log(`[nb3] saved raw ${rawPath} (${img0.buffer.length} bytes)`);
      }
      if (!rawPath) throw new Error(`Missing raw file for ${spec.id} in ${RAW_DIR}; run with --generate first`);
      const rawImg = decodeImageAny(rawPath);
      const outImg = spec.kind ? processSeaTexture(rawImg) : processGroundTexture(rawImg, spec);
      const outPath = join(SOURCES_DIR, `${spec.id}.png`);
      writeFileSync(outPath, encodePng(outImg));

      const audit = auditAsset(outImg);
      const torOrphans = countToroidalOrphans(outImg);
      const dither = maxSubtileDither(outImg);
      const hist = new Map();
      for (let i = 0; i < PAT * PAT; i++) {
        const o = i * 4;
        const h = rgbToHex(outImg.data[o], outImg.data[o + 1], outImg.data[o + 2]);
        hist.set(h, (hist.get(h) ?? 0) + 1);
      }
      const shares = [...hist.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([h, c]) => `${h}:${((c / (PAT * PAT)) * 100).toFixed(1)}%`)
        .join(' ');
      console.log(
        `[nb3] built ${spec.id}.png (${audit.width}x${audit.height}, colors=${audit.uniqueColors}, ` +
          `orphans=${audit.orphans}/${torOrphans}, semi=${audit.semiAlphaPixels}, magenta=${audit.forbiddenMagenta}, ` +
          `maxDither=${(dither * 100).toFixed(1)}%) | ${shares}`,
      );
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, specs.length) }, () => worker()));
  writeQaSheets();
  console.log(`[nb3] wrote QA wrap boards into ${QA_DIR}`);
}

/** Deterministic offline verification of all 10 committed 48x48 NB3 source PNGs. */
export function verifyCommittedSources() {
  const failures = [];
  const summary = [];

  for (const spec of ALL_SPECS) {
    const filePath = join(SOURCES_DIR, `${spec.id}.png`);
    if (!existsSync(filePath)) {
      failures.push(`${spec.id}: missing committed file ${filePath}`);
      continue;
    }
    const img = readPng(filePath);
    const audit = auditAsset(img);
    const torOrphans = countToroidalOrphans(img);
    const dither = maxSubtileDither(img);

    if (img.width !== PAT || img.height !== PAT) {
      failures.push(`${spec.id}: expected ${PAT}x${PAT}, got ${img.width}x${img.height}`);
    }
    if (audit.semiAlphaPixels !== 0) {
      failures.push(`${spec.id}: semiAlphaPixels=${audit.semiAlphaPixels} (must be 0)`);
    }
    if (audit.opaquePixels !== PAT * PAT) {
      failures.push(`${spec.id}: opaquePixels=${audit.opaquePixels} (must be ${PAT * PAT})`);
    }
    if (audit.forbiddenMagenta !== 0) {
      failures.push(`${spec.id}: forbiddenMagenta=${audit.forbiddenMagenta} (must be 0)`);
    }
    if (audit.orphans !== 0 || torOrphans !== 0) {
      failures.push(`${spec.id}: orphans=${audit.orphans} toroidalOrphans=${torOrphans} (must be 0)`);
    }
    if (dither > 0.1) {
      failures.push(`${spec.id}: maxSubtileDither=${(dither * 100).toFixed(1)}% > 10%`);
    }

    if (spec.kind) {
      // Ocean texture: exact 6 grayscale value levels + calm dark-heavy distribution
      const levelSet = new Set(SEA_VALUE_LEVELS);
      const levelCounts = new Array(6).fill(0);
      let badPx = 0;
      for (let i = 0; i < PAT * PAT; i++) {
        const o = i * 4;
        const r = img.data[o];
        const g = img.data[o + 1];
        const b = img.data[o + 2];
        if (r !== g || g !== b || !levelSet.has(r)) {
          badPx++;
        } else {
          levelCounts[SEA_VALUE_LEVELS.indexOf(r)]++;
        }
      }
      if (badPx > 0) failures.push(`${spec.id}: ${badPx} pixels outside SEA_VALUE_LEVELS`);
      const N = PAT * PAT;
      const darkShare = (levelCounts[0] + levelCounts[1] + levelCounts[2]) / N;
      const crestShare = (levelCounts[4] + levelCounts[5]) / N;
      if (darkShare < 0.7) failures.push(`${spec.id}: dark share ${(darkShare * 100).toFixed(1)}% < 70%`);
      if (crestShare > 0.12) failures.push(`${spec.id}: crest share ${(crestShare * 100).toFixed(1)}% > 12%`);
      if (levelCounts[4] === 0 || levelCounts[5] === 0) failures.push(`${spec.id}: missing D4/D5 crest levels`);
      summary.push(
        `OK ${spec.id}.png (${PAT}x${PAT}, dark=${(darkShare * 100).toFixed(1)}%, crest=${(crestShare * 100).toFixed(1)}%, orphans=0, dither=${(dither * 100).toFixed(1)}%)`,
      );
    } else {
      // Ground texture: 100% locked to spec.palette
      const allowed = new Set(spec.palette.map((h) => h.toLowerCase()));
      const extra = audit.colors.filter((c) => !allowed.has(c.toLowerCase()));
      if (extra.length > 0) failures.push(`${spec.id}: unexpected palette colors ${extra.join(', ')}`);
      if (audit.uniqueColors < Math.min(3, allowed.size)) {
        failures.push(`${spec.id}: collapsed to ${audit.uniqueColors} unique colors`);
      }
      summary.push(
        `OK ${spec.id}.png (${PAT}x${PAT}, colors=${audit.uniqueColors}/${allowed.size}, orphans=0, dither=${(dither * 100).toFixed(1)}%)`,
      );
    }
  }

  return { ok: failures.length === 0, failures, summary };
}

async function main() {
  const args = process.argv.slice(2);
  const onlyIdx = args.indexOf('--only');
  const onlySet = onlyIdx >= 0 && args[onlyIdx + 1] ? new Set(args[onlyIdx + 1].split(',').map((s) => s.trim()).filter(Boolean)) : null;

  if (args.includes('--check')) {
    const res = verifyCommittedSources();
    for (const line of res.summary) console.log(line);
    if (!res.ok) {
      for (const f of res.failures) console.error(`FAIL ${f}`);
      process.exit(1);
    }
    console.log(`ALL ${ALL_SPECS.length} NB3 sea & terrain source textures verified cleanly.`);
    return;
  }

  if (args.includes('--generate')) {
    await generateOrRebuild({ doGenerate: true, onlySet });
    const res = verifyCommittedSources();
    for (const line of res.summary) console.log(line);
    if (!res.ok) {
      for (const f of res.failures) console.error(`FAIL ${f}`);
      process.exit(1);
    }
    return;
  }

  if (args.includes('--rebuild')) {
    await generateOrRebuild({ doGenerate: false, onlySet });
    const res = verifyCommittedSources();
    for (const line of res.summary) console.log(line);
    if (!res.ok) {
      for (const f of res.failures) console.error(`FAIL ${f}`);
      process.exit(1);
    }
    return;
  }

  console.error('usage: node tools/tilegen/stage/nb3_sea_build.mjs [--generate|--rebuild|--check] [--only id1,id2]');
  process.exit(2);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
