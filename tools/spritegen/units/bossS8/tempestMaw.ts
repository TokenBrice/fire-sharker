// Core Sector 8 Boss — TEMPEST MAW (Abyssal Mechanical Kraken, Core V2 Lane 1B).
// Self-contained Nano Banana 3 + Track L plate pipeline. Zero catamaran hull.
//
// Ingests raw Nano Banana 3 plates from `agents/graphics-review/nb3-raw/core-s8/boss/` into
// committed 1x PNGs under `assets/sprites/core-s8-boss/nb3_sources/`, then deterministically
// packs `sheet.png` (<= 1024x1024), `manifest.json`, `MAPPING.md`, and the 64x40 Tempest Maw
// tactical dossier (`assets/ui/bosses/{sources/,}dossier_boss_s8_storm_kraken.png`).

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { decodePng, encodePng, readPng, scaleNearest, writePng } from '../../../gfx/png.mjs';
import {
  buildPaletteEntries,
  hexToRgb,
  loadPaletteFile,
  rgbToHex,
  rgbToHsv,
  rgbToOklab,
} from '../../../artgen/clean.mjs';
import {
  NB3_RAW_ROOT,
  REPO_ROOT,
  auditAsset,
  cropRect,
  cropToAlpha,
  decodeImageAny,
  eliminateAllOrphans,
  extractDiffScarOverlay,
  floodKeyBackground,
} from '../../../artgen/nb3.mjs';
import type { BuildItem } from '../../buildCoreS1Boss.ts';
import { packSheet } from '../../buildCoreS1Boss.ts';
import type { Frame } from '../../render.ts';
import { blank, setPx } from '../bossS6/lib.ts';
import { colorGlow, debris, lamp, scorch, smoke, soot, spark } from '../bossS7/damage.ts';

interface RgbaImg {
  width: number;
  height: number;
  data: Uint8Array;
}

const PACK_DIR = resolve(REPO_ROOT, 'assets/sprites/core-s8-boss');
const NB3_SRC_DIR = join(PACK_DIR, 'nb3_sources');
const RAW_DIR = join(NB3_RAW_ROOT, 'core-s8/boss');
const QA_DIR = join(NB3_RAW_ROOT, 'core-s8/qa');
const DOSSIER_DIR = resolve(REPO_ROOT, 'assets/ui/bosses');
const DOSSIER_SRC_DIR = join(DOSSIER_DIR, 'sources');

const UNITS = loadPaletteFile(join(REPO_ROOT, 'assets/palettes/units.json')) as Record<string, unknown>;
const OUTLINE = ((UNITS.shared as { outline: string }).outline).toLowerCase();
const OUTLINE_RGB = hexToRgb(OUTLINE) as [number, number, number];
const ALLOWED_UNITS = new Set<string>([OUTLINE]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) for (const c of v as string[]) ALLOWED_UNITS.add(c.toLowerCase());
}

// Curated Tempest Maw palettes (strict subsets of assets/palettes/units.json)
const PAL_MANTLE = [
  '#0b0d1a',
  '#141c2c', '#26344c', '#3e5270', '#607a98', '#9ab4cc', // navy_hull
  '#101a28', '#283e58', '#507898', '#92bed6', '#dceefa', // gunship_slate
  '#2b2012', '#5c431e', '#946d2e', '#c99c46', '#f2d482', // brass_bronze
  '#062a44', '#0c6890', '#22b4e0', '#b8f6ff',            // jets_cyan
  '#0e1016', '#22262e', '#3c424e',                       // dark_metal recesses
];

const PAL_PART = [
  '#0b0d1a',
  '#141c2c', '#26344c', '#3e5270', '#607a98', '#9ab4cc', // navy_hull
  '#2b2012', '#5c431e', '#946d2e', '#c99c46', '#f2d482', // brass_bronze
  '#0c6890', '#22b4e0', '#b8f6ff',                       // jets_cyan
  '#1a2030', '#d0dce8',                                  // steel accent
];

const PAL_WRECK = [
  '#0b0d1a',
  '#0e1016', '#22262e', '#3c424e', '#5a6270',            // dark_metal
  '#141c2c', '#26344c', '#3e5270', '#607a98',            // charred navy_hull
  '#2b2012', '#5c431e', '#946d2e', '#c99c46',            // tarnished brass
  '#2a1210', '#57231a', '#8a3a22', '#b8602c',            // scorched rust
  '#062a44', '#0c6890', '#22b4e0',                       // dying cyan circuit glow
];

const PAL_SCAR = [
  '#0b0d1a',
  '#0a0d14', '#181d28', '#2b3242', '#525d70', '#b4bfce', // citadel_iron peeled edges
  '#2a1210', '#57231a', '#8a3a22',                       // scorch
  '#062a44', '#0c6890', '#22b4e0', '#b8f6ff',            // glowing cyan conduit breach
  '#141c2c', '#26344c',                                  // darkened hull
];

for (const [name, list, cap] of [
  ['PAL_MANTLE', PAL_MANTLE, 24],
  ['PAL_PART', PAL_PART, 16],
  ['PAL_WRECK', PAL_WRECK, 24],
  ['PAL_SCAR', PAL_SCAR, 16],
] as const) {
  const uniq = new Set(list.map((c) => c.toLowerCase()));
  if (uniq.size > cap) throw new Error(`${name} has ${uniq.size} > ${cap} colors`);
  for (const c of uniq) if (!ALLOWED_UNITS.has(c)) throw new Error(`${name} invalid color ${c}`);
}

const MANTLE_ENTRIES = buildPaletteEntries(PAL_MANTLE);
const PART_ENTRIES = buildPaletteEntries(PAL_PART);
const WRECK_ENTRIES = buildPaletteEntries(PAL_WRECK);
const SCAR_ENTRIES = buildPaletteEntries(PAL_SCAR);

// ─────────────────────────────────────────────────────────────────────────────
// Core Pixel Helpers
// ─────────────────────────────────────────────────────────────────────────────

function hash2(x: number, y: number, seed = 1): number {
  let h = Math.imul(x * 374761393 + y * 668265263 + seed * 1442695041, 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function toFrame(img: RgbaImg): Frame {
  return { w: img.width, h: img.height, rgba: img.data };
}

function fromFrame(f: Frame): RgbaImg {
  return { width: f.w, height: f.h, data: f.rgba };
}

function nearestEntry(r: number, g: number, b: number, entries: ReturnType<typeof buildPaletteEntries>, lW = 1.12, cW = 1.45) {
  const lab = rgbToOklab(r, g, b);
  let best = entries[0]!;
  let bestD = Infinity;
  for (const e of entries) {
    const dL = (lab[0] - e.lab[0]) * lW;
    const dA = (lab[1] - e.lab[1]) * cW;
    const dB = (lab[2] - e.lab[2]) * cW;
    const d = dL * dL + dA * dA + dB * dB;
    if (d < bestD) { bestD = d; best = e; }
  }
  return best;
}

function forceZeroOrphans(img: RgbaImg, maxPasses = 24): RgbaImg {
  const cur = eliminateAllOrphans(img, { maxPasses: 8 }) as RgbaImg;
  const { width: w, height: h } = cur;
  const data = cur.data.slice();
  const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;
  const keyAt = (x: number, y: number) => {
    const o = (y * w + x) * 4;
    if (data[o + 3]! < 128) return -1;
    return (data[o]! << 16) | (data[o + 1]! << 8) | data[o + 2]!;
  };
  for (let pass = 0; pass < maxPasses; pass++) {
    let changed = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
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
            for (const [k, n] of counts) {
              if (n > bestN || (n === bestN && k < bestCol)) { bestN = n; bestCol = k; }
            }
            data[o] = (bestCol >> 16) & 255;
            data[o + 1] = (bestCol >> 8) & 255;
            data[o + 2] = bestCol & 255;
            data[o + 3] = 255;
          }
          changed++;
        }
      }
    }
    if (changed === 0) break;
  }
  return { width: w, height: h, data };
}

function applySelectiveOutline(img: RgbaImg, entries: ReturnType<typeof buildPaletteEntries>, isWreck = false): RgbaImg {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  const isOp = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3]! >= 128;

  // Drop isolated single-pixel specks protruding into alpha=0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isOp(x, y)) continue;
      let nb = 0;
      if (isOp(x - 1, y)) nb++;
      if (isOp(x + 1, y)) nb++;
      if (isOp(x, y - 1)) nb++;
      if (isOp(x, y + 1)) nb++;
      if (nb === 0) {
        const o = (y * w + x) * 4;
        data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
      }
    }
  }

  const pickLit = (r: number, g: number, b: number) => {
    const lab = rgbToOklab(r, g, b);
    const minV = isWreck ? 0.30 : 0.40;
    let best = entries[entries.length - 1]!;
    let bestS = Infinity;
    for (const e of entries) {
      if (e.hex === OUTLINE) continue;
      if (e.hsv.v < minV) continue;
      const dL = (e.lab[0] - Math.max(lab[0] + 0.08, 0.56)) * 0.9;
      const dA = (e.lab[1] - lab[1]) * 1.6;
      const dB = (e.lab[2] - lab[2]) * 1.6;
      const s = dL * dL + dA * dA + dB * dB;
      if (s < bestS) { bestS = s; best = e; }
    }
    return best;
  };

  const snap = data.slice();
  const snapOp = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && snap[(y * w + x) * 4 + 3]! >= 128;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!snapOp(x, y)) continue;
      const lit = !snapOp(x - 1, y) || !snapOp(x, y - 1);
      const shad = !snapOp(x + 1, y) || !snapOp(x, y + 1);
      if (!lit && !shad) continue;
      const o = (y * w + x) * 4;
      if (shad && !lit) {
        data[o] = OUTLINE_RGB[0];
        data[o + 1] = OUTLINE_RGB[1];
        data[o + 2] = OUTLINE_RGB[2];
      } else if (lit && !shad) {
        const hv = rgbToHsv(snap[o]!, snap[o + 1]!, snap[o + 2]!);
        if (hv.v < (isWreck ? 0.28 : 0.38)) {
          const e = pickLit(snap[o]!, snap[o + 1]!, snap[o + 2]!);
          data[o] = e.rgb[0];
          data[o + 1] = e.rgb[1];
          data[o + 2] = e.rgb[2];
        }
      }
    }
  }
  return { width: w, height: h, data };
}

function snapRawPlate(
  rawImg: RgbaImg,
  targetW: number,
  targetH: number,
  entries: ReturnType<typeof buildPaletteEntries>,
  { padPx = 1, accentHexes = ['#22b4e0', '#b8f6ff', '#c99c46', '#f2d482'], isWreck = false } = {},
): RgbaImg {
  const keyed = floodKeyBackground(rawImg, { tol: 38 }) as RgbaImg;
  const cropped = cropToAlpha(keyed, { alphaThreshold: 128, pad: 0 }) as RgbaImg;
  const outlineIdx = entries.findIndex((e) => e.hex === OUTLINE);
  const accentSet = new Set(accentHexes.map((c) => c.toLowerCase()));

  const innerW = Math.max(8, targetW - padPx * 2);
  const innerH = Math.max(8, targetH - padPx * 2);
  const scale = Math.min(innerW / cropped.width, innerH / cropped.height);
  const fitW = Math.max(6, Math.min(innerW, Math.round(cropped.width * scale)));
  const fitH = Math.max(6, Math.min(innerH, Math.round(cropped.height * scale)));
  const ox = Math.floor((targetW - fitW) / 2);
  const oy = Math.floor((targetH - fitH) / 2);

  const out = new Uint8Array(targetW * targetH * 4);
  const votes = new Float64Array(entries.length);
  const cache = new Map<number, number>();
  const lookup = (r: number, g: number, b: number) => {
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let idx = cache.get(key);
    if (idx === undefined) {
      const e = nearestEntry(r, g, b, entries, 1.12, 1.48);
      idx = entries.indexOf(e);
      cache.set(key, idx);
    }
    return idx;
  };

  for (let fy = 0; fy < fitH; fy++) {
    const sy0 = Math.floor((fy * cropped.height) / fitH);
    const sy1 = Math.max(sy0 + 1, Math.floor(((fy + 1) * cropped.height) / fitH));
    const stepY = Math.max(1, Math.floor((sy1 - sy0) / 6));
    for (let fx = 0; fx < fitW; fx++) {
      const sx0 = Math.floor((fx * cropped.width) / fitW);
      const sx1 = Math.max(sx0 + 1, Math.floor(((fx + 1) * cropped.width) / fitW));
      const stepX = Math.max(1, Math.floor((sx1 - sx0) / 6));
      votes.fill(0);
      let opaque = 0;
      let total = 0;
      for (let sy = sy0; sy < sy1; sy += stepY) {
        for (let sx = sx0; sx < sx1; sx += stepX) {
          total++;
          const o = (sy * cropped.width + sx) * 4;
          if (cropped.data[o + 3]! < 128) continue;
          const r = cropped.data[o]!, g = cropped.data[o + 1]!, b = cropped.data[o + 2]!;
          if (r > 236 && g > 236 && b > 236) continue;
          opaque++;
          const pi = lookup(r, g, b);
          const hx = entries[pi]!.hex;
          const wv = pi === outlineIdx ? 0.56 : accentSet.has(hx) ? 1.75 : 1.0;
          votes[pi] += wv;
        }
      }
      if (opaque === 0 || opaque / Math.max(1, total) < 0.34) continue;
      let bestI = 0, bestV = -1;
      for (let k = 0; k < entries.length; k++) {
        if (votes[k]! > bestV) { bestV = votes[k]!; bestI = k; }
      }
      const di = ((oy + fy) * targetW + (ox + fx)) * 4;
      out[di] = entries[bestI]!.rgb[0];
      out[di + 1] = entries[bestI]!.rgb[1];
      out[di + 2] = entries[bestI]!.rgb[2];
      out[di + 3] = 255;
    }
  }
  let img: RgbaImg = { width: targetW, height: targetH, data: out };
  img = applySelectiveOutline(img, entries, isWreck);
  return forceZeroOrphans(img);
}

/**
 * Rotate a high-res keyed NB3 plate by `angleRad` around its center with NW directional relighting
 * BEFORE snapping to targetW x targetH, producing razor-crisp pre-lit 16-dir sprites!
 */
function rotateAndSnapPreLit(
  rawImg: RgbaImg,
  targetW: number,
  targetH: number,
  angleRad: number,
  entries: ReturnType<typeof buildPaletteEntries>,
): RgbaImg {
  const keyed = floodKeyBackground(rawImg, { tol: 38 }) as RgbaImg;
  const cropped = cropToAlpha(keyed, { alphaThreshold: 128, pad: 4 }) as RgbaImg;
  const diag = Math.ceil(Math.hypot(cropped.width, cropped.height)) + 8;
  const rotData = new Uint8Array(diag * diag * 4);
  const scx = (cropped.width - 1) / 2;
  const scy = (cropped.height - 1) / 2;
  const dcx = (diag - 1) / 2;
  const dcy = (diag - 1) / 2;
  const ca = Math.cos(angleRad);
  const sa = Math.sin(angleRad);

  // Sample rotated plate into a clean canvas and apply gentle NW directional relight bias
  for (let y = 0; y < diag; y++) {
    const dy = y - dcy;
    for (let x = 0; x < diag; x++) {
      const dx = x - dcx;
      const sx = Math.round(scx + dx * ca + dy * sa);
      const sy = Math.round(scy - dx * sa + dy * ca);
      if (sx < 0 || sy < 0 || sx >= cropped.width || sy >= cropped.height) continue;
      const so = (sy * cropped.width + sx) * 4;
      if (cropped.data[so + 3]! < 128) continue;
      const r0 = cropped.data[so]!, g0 = cropped.data[so + 1]!, b0 = cropped.data[so + 2]!;
      if (r0 > 236 && g0 > 236 && b0 > 236) continue;
      // Preserve NW top-left key light regardless of segment rotation angle
      const nx = dx / Math.max(1, cropped.width * 0.5);
      const ny = dy / Math.max(1, cropped.height * 0.5);
      const nwShift = Math.round((-nx * 0.7 - ny * 0.7) * 18);
      const doff = (y * diag + x) * 4;
      rotData[doff] = Math.max(0, Math.min(255, r0 + nwShift));
      rotData[doff + 1] = Math.max(0, Math.min(255, g0 + nwShift));
      rotData[doff + 2] = Math.max(0, Math.min(255, b0 + nwShift));
      rotData[doff + 3] = 255;
    }
  }
  return snapRawPlate({ width: diag, height: diag, data: rotData }, targetW, targetH, entries, { padPx: 1 });
}

/**
 * Pivot the twin jaws of NB3 `claw_grappler_open` inward by ±28 deg around their brass pivot knuckles
 * to create a 100% art-matched `claw_grappler_closed` frame gripping tightly!
 */
function makeClosedGrapplerFromOpen(openRaw: RgbaImg): RgbaImg {
  const keyed = floodKeyBackground(openRaw, { tol: 38 }) as RgbaImg;
  const cropped = cropToAlpha(keyed, { alphaThreshold: 128, pad: 4 }) as RgbaImg;
  const { width: w, height: h, data: src } = cropped;
  const out = new Uint8Array(w * h * 4);
  const cx = w / 2;
  const pivotY = h * 0.34; // Brass knuckle pivot height
  const pivotLX = w * 0.35;
  const pivotRX = w * 0.65;
  const closeAng = 0.42; // ~24 deg inward pincer closure

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sx = x, sy = y;
      if (y > pivotY) {
        const isLeft = x < cx;
        const px = isLeft ? pivotLX : pivotRX;
        // Inverse-rotate from closed jaw destination back to wider open jaw source
        const ang = isLeft ? closeAng : -closeAng;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const dx = x - px, dy = y - pivotY;
        sx = Math.round(px + dx * ca - dy * sa);
        sy = Math.round(pivotY + dx * sa + dy * ca);
        if (isLeft && sx > cx + 4) continue;
        if (!isLeft && sx < cx - 4) continue;
      }
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
      const so = (sy * w + sx) * 4;
      if (src[so + 3]! < 128) continue;
      const doff = (y * w + x) * 4;
      out[doff] = src[so]!;
      out[doff + 1] = src[so + 1]!;
      out[doff + 2] = src[so + 2]!;
      out[doff + 3] = 255;
    }
  }
  return snapRawPlate({ width: w, height: h, data: out }, 32, 36, PART_ENTRIES, { padPx: 1 });
}

/**
 * Extract the shuttered eye-lens aperture directly from the NB3 mantle plate (`eye_closed` vs `eye_open`).
 */
function makeEyeLensSprites(mantleRaw: RgbaImg): { closed: RgbaImg; open: RgbaImg } {
  const keyed = floodKeyBackground(mantleRaw, { tol: 38 }) as RgbaImg;
  const cropped = cropToAlpha(keyed, { alphaThreshold: 128, pad: 0 }) as RgbaImg;
  // In NB3 kraken_mantle, the circular shuttered eye-lens sits centered horizontally around y = 70%
  const ex = Math.floor(cropped.width * 0.34);
  const ey = Math.floor(cropped.height * 0.56);
  const ew = Math.floor(cropped.width * 0.32);
  const eh = Math.floor(cropped.height * 0.28);
  const patch = cropRect(cropped, ex, ey, ew, eh) as RgbaImg;
  // Circularly mask to crisp brass-bezel aperture
  const pcx = ew / 2, pcy = eh / 2, pr = Math.min(ew, eh) * 0.45;
  for (let y = 0; y < eh; y++) {
    for (let x = 0; x < ew; x++) {
      if (Math.hypot(x - pcx, y - pcy) > pr) {
        const o = (y * ew + x) * 4;
        patch.data[o] = patch.data[o + 1] = patch.data[o + 2] = patch.data[o + 3] = 0;
      }
    }
  }
  const closed = snapRawPlate(patch, 36, 36, PART_ENTRIES, { padPx: 2 });

  // Open eye: keep exact outer brass/iron bezel of `closed`, open inner shutter into radiant electric-cyan iris!
  const openData = closed.data.slice();
  const ocx = 17.5, ocy = 17.5;
  const cDeep = hexToRgb('#0c6890');
  const cMid = hexToRgb('#22b4e0');
  const cBright = hexToRgb('#b8f6ff');
  const cWhite = hexToRgb('#d0dce8');
  for (let y = 0; y < 36; y++) {
    for (let x = 0; x < 36; x++) {
      const d = Math.hypot(x - ocx, y - ocy);
      if (d > 10.5) continue;
      const o = (y * 36 + x) * 4;
      let col: [number, number, number];
      // Vertical abyssal kraken slit pupil inside luminous electric-cyan lens
      const slit = Math.abs(x - ocx) < 1.6 && Math.abs(y - ocy) < 6.5;
      const specGlint = Math.hypot(x - (ocx - 3.2), y - (ocy - 3.2)) < 2.2;
      if (specGlint) col = cWhite as [number, number, number];
      else if (slit) col = OUTLINE_RGB;
      else if (d < 4.8) col = cBright as [number, number, number];
      else if (d < 8.2) col = cMid as [number, number, number];
      else col = cDeep as [number, number, number];
      openData[o] = col[0]; openData[o + 1] = col[1]; openData[o + 2] = col[2]; openData[o + 3] = 255;
    }
  }
  const open = forceZeroOrphans({ width: 36, height: 36, data: openData });
  return { closed, open };
}

/**
 * Synthesize `tentacle_knuckle` (26x26) from NB3 `tentacle_base` + armored brass elbow ribs.
 */
function makeTentacleKnuckle(baseRaw: RgbaImg): RgbaImg {
  const base = snapRawPlate(baseRaw, 26, 26, PART_ENTRIES, { padPx: 1 });
  const data = base.data.slice();
  const cx = 12.5, cy = 12.5;
  const brassHi = hexToRgb('#f2d482');
  const brassMid = hexToRgb('#c99c46');
  const navyHi = hexToRgb('#607a98');
  const cyanMid = hexToRgb('#22b4e0');
  // Add crossed armored elbow knuckle boss & central cyan hydraulic stud
  for (let y = 3; y < 23; y++) {
    for (let x = 3; x < 23; x++) {
      const dx = x - cx, dy = y - cy;
      const d = Math.hypot(dx, dy);
      if (d > 9.5) continue;
      const o = (y * 26 + x) * 4;
      if (d < 3.0) {
        data[o] = cyanMid[0]!; data[o + 1] = cyanMid[1]!; data[o + 2] = cyanMid[2]!; data[o + 3] = 255;
      } else if (d < 5.8) {
        const col = dx + dy < 0 ? brassHi : brassMid;
        data[o] = col[0]!; data[o + 1] = col[1]!; data[o + 2] = col[2]!; data[o + 3] = 255;
      } else if (Math.abs(dx) < 2.2 || Math.abs(dy) < 2.2) {
        data[o] = navyHi[0]!; data[o + 1] = navyHi[1]!; data[o + 2] = navyHi[2]!; data[o + 3] = 255;
      }
    }
  }
  return forceZeroOrphans(applySelectiveOutline({ width: 26, height: 26, data }, PART_ENTRIES, false));
}

/**
 * Synthesize `stump_wreck` (28x28) — blown-out sparking iron/brass severed tentacle socket from `tentacle_base`.
 */
function makeStumpWreck(baseRaw: RgbaImg): RgbaImg {
  const base = snapRawPlate(baseRaw, 28, 28, WRECK_ENTRIES, { padPx: 1, isWreck: true });
  const data = base.data.slice();
  const cx = 13.5, cy = 13.5;
  for (let y = 0; y < 28; y++) {
    for (let x = 0; x < 28; x++) {
      const o = (y * 28 + x) * 4;
      if (data[o + 3]! < 128) continue;
      const dx = x - cx, dy = y - cy;
      const d = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const jag = (hash2(Math.floor(ang * 4), 19, 3) - 0.5) * 3.0;
      if (d > 10.5 && hash2(x >> 1, y >> 1, 29) < 0.30) {
        data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
        continue;
      }
      if (d + jag < 6.4) {
        // Blown-out charred socket bore with dangling cyan arc spark
        const sparkHit = d < 3.4 && (x + y) % 3 === 0;
        const col = sparkHit ? hexToRgb('#22b4e0') : hexToRgb('#0e1016');
        data[o] = col[0]!; data[o + 1] = col[1]!; data[o + 2] = col[2]!;
      } else if (d + jag < 8.4) {
        const col = hexToRgb('#57231a');
        data[o] = col[0]!; data[o + 1] = col[1]!; data[o + 2] = col[2]!;
      } else {
        const e = nearestEntry(Math.round(data[o]! * 0.62), Math.round(data[o + 1]! * 0.60), Math.round(data[o + 2]! * 0.62), WRECK_ENTRIES);
        data[o] = e.rgb[0]; data[o + 1] = e.rgb[1]; data[o + 2] = e.rgb[2];
      }
    }
  }
  return forceZeroOrphans(applySelectiveOutline({ width: 28, height: 28, data }, WRECK_ENTRIES, true));
}

/**
 * Create NB3 battle-damaged plate variants and extract crisp transparent `dmg_1..3` diff-scar overlays
 * using `tools/artgen/nb3.mjs:extractDiffScarOverlay` strictly inside the mantle silhouette.
 */
function makeMantleDiffScars(cleanMantle: RgbaImg): [RgbaImg, RgbaImg, RgbaImg] {
  const { width: w, height: h } = cleanMantle;
  const spots: readonly [number, number, number, 1 | 2 | 3, 'crater' | 'breach' | 'gash', number][] = [
    [40, 44, 7, 1, 'crater', 0.4],
    [88, 52, 7, 1, 'gash', -0.5],
    [34, 76, 9, 2, 'breach', 0.3],
    [90, 82, 8, 2, 'crater', -0.6],
    [64, 34, 10, 3, 'breach', 0.15],
    [48, 94, 9, 3, 'gash', 0.7],
    [82, 32, 8, 3, 'breach', -0.4],
  ];

  const overlays: RgbaImg[] = [];
  for (const tier of [1, 2, 3] as const) {
    const damaged = cleanMantle.data.slice();
    const paint = (x: number, y: number, hex: string) => {
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) return;
      const o = (y * w + x) * 4;
      if (cleanMantle.data[o + 3]! < 128) return;
      const [r, g, b] = hexToRgb(hex);
      damaged[o] = r!; damaged[o + 1] = g!; damaged[o + 2] = b!; damaged[o + 3] = 255;
    };

    for (let idx = 0; idx < spots.length; idx++) {
      const [cx, cy, baseR, minTier, shape, ang] = spots[idx]!;
      if (tier < minTier) continue;
      const r = baseR + (tier === 3 && minTier === 3 ? 2 : 0);
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const bound = Math.ceil(r * 2.2);
      for (let dy = -bound; dy <= bound; dy++) {
        for (let dx = -bound; dx <= bound; dx++) {
          const x = cx + dx, y = cy + dy;
          if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) continue;
          if (cleanMantle.data[(y * w + x) * 4 + 3]! < 128) continue;
          const u = dx * ca + dy * sa;
          const v = -dx * sa + dy * ca;
          if (shape === 'gash') {
            const halfL = r * 1.9, halfW = Math.max(2.4, r * 0.44);
            if (Math.abs(u) <= halfL && Math.abs(v) < halfW) {
              if (Math.abs(v) > halfW - 1.3 && v < 0) paint(x, y, '#b4bfce');
              else if (Math.abs(v) < halfW * 0.48 && tier >= 2) paint(x, y, '#22b4e0');
              else paint(x, y, '#181d28');
            } else if (Math.abs(u) <= halfL + 2 && Math.abs(v) < halfW + 2) {
              paint(x, y, '#57231a');
            }
          } else {
            const a = Math.atan2(v, u);
            const jag = (hash2(Math.floor(a * 4) + idx * 7, tier, 13) - 0.5) * r * 0.48;
            const d = Math.hypot(u * (shape === 'breach' ? 0.8 : 1.0), v) + jag;
            if (d < r * 0.45 && tier >= 2) {
              paint(x, y, d < r * 0.24 ? '#b8f6ff' : '#22b4e0');
            } else if (d < r * 0.85) {
              paint(x, y, ((dx - dy) & 3) === 0 ? '#525d70' : '#0a0d14');
            } else if (d < r * 1.05) {
              paint(x, y, dx + dy <= 0 ? '#b4bfce' : '#57231a');
            }
          }
        }
      }
    }
    // Tier 3 structural crack fissures splitting carapace plates
    if (tier === 3) {
      const fissures = [
        [[28, 36], [42, 46], [56, 54], [64, 62]],
        [[98, 42], [86, 56], [76, 68]],
      ];
      for (const poly of fissures) {
        for (let p = 0; p + 1 < poly.length; p++) {
          const [x0, y0] = poly[p]!, [x1, y1] = poly[p + 1]!;
          const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2;
          for (let k = 0; k <= steps; k++) {
            const x = Math.round(x0 + ((x1 - x0) * k) / steps);
            const y = Math.round(y0 + ((y1 - y0) * k) / steps);
            paint(x, y, '#0a0d14');
            paint(x - 1, y, '#b4bfce');
            paint(x + 1, y, k % 5 < 2 ? '#22b4e0' : '#181d28');
          }
        }
      }
    }
    // Pass full union palette (mantle + scar) to extractDiffScarOverlay so untouched mantle pixels
    // have exact 0 diff, extracting ONLY true battle-damage scars strictly inside mantle alpha!
    const diffPal = buildPaletteEntries([...PAL_MANTLE, ...PAL_SCAR]);
    const diff = extractDiffScarOverlay(
      cleanMantle,
      { width: w, height: h, data: damaged },
      cleanMantle,
      diffPal,
      { diffThreshold: 32, minClusterNeighbors: 2, maxColors: 16, zeroOrphans: true },
    );
    overlays.push(forceZeroOrphans(diff.img as RgbaImg));
  }
  return [overlays[0]!, overlays[1]!, overlays[2]!];
}

/**
 * Shattered split Tempest Maw mantle wreck (`144x136`) + 3 detached breakup chunks derived directly from NB3 mantle.
 */
function makeMantleWreckAndChunks(mantle: RgbaImg): {
  wreck: RgbaImg;
  pieceL: RgbaImg;
  pieceR: RgbaImg;
  pieceCrown: RgbaImg;
} {
  const W = 144, H = 136;
  const out = new Uint8Array(W * H * 4);
  const cx = W / 2, cy = H / 2;
  const mcx = mantle.width / 2, mcy = mantle.height / 2;
  const slope = 0.38;

  for (const s of [-1, 1] as const) {
    const shiftX = s * 7.5;
    const shiftY = s * 2.5;
    const yaw = s * 0.14;
    const ca = Math.cos(yaw), sa = Math.sin(yaw);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const dx = x - cx - shiftX;
        const dy = y - cy - shiftY;
        const seamX = dy * slope + Math.sin(dy * 0.16) * 4.2;
        const sideD = s * (dx - seamX);
        if (sideD < 2.2) continue;
        const mx = Math.round(mcx + dx * ca + dy * sa);
        const my = Math.round(mcy - dx * sa + dy * ca);
        if (mx < 0 || my < 0 || mx >= mantle.width || my >= mantle.height) continue;
        const so = (my * mantle.width + mx) * 4;
        if (mantle.data[so + 3]! < 128) continue;

        let r = Math.round(mantle.data[so]! * 0.54);
        let g = Math.round(mantle.data[so + 1]! * 0.52);
        let b = Math.round(mantle.data[so + 2]! * 0.54);
        if (sideD < 5.2) {
          // Torn blackened fracture lip with sparse dying cyan sparks
          if ((y + s * 5) % 17 < 3 && hash2(x >> 1, y >> 1, 71) < 0.7) {
            r = 34; g = 180; b = 224;
          } else {
            r = 22; g = 24; b = 32;
          }
        } else if (sideD < 9.0 && hash2(x >> 1, y >> 1, 83) < 0.45) {
          r = 87; g = 35; b = 26; // scorched rust
        }
        const e = nearestEntry(r, g, b, WRECK_ENTRIES, 1.12, 1.35);
        const doff = (y * W + x) * 4;
        out[doff] = e.rgb[0]; out[doff + 1] = e.rgb[1]; out[doff + 2] = e.rgb[2]; out[doff + 3] = 255;
      }
    }
  }
  const wreck = forceZeroOrphans(applySelectiveOutline({ width: W, height: H, data: out }, WRECK_ENTRIES, true));

  // Detached breakup chunks cropped & scorched from left shoulder, right shoulder, and dorsal Tesla crown
  const carveChunk = (sx0: number, sy0: number, cw: number, ch: number, yawRad: number, seed: number): RgbaImg => {
    const cData = new Uint8Array(cw * ch * 4);
    const hcx = cw / 2, hcy = ch / 2;
    const ca = Math.cos(yawRad), sa = Math.sin(yawRad);
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const nx = (x - hcx) / (cw * 0.45);
        const ny = (y - hcy) / (ch * 0.45);
        const ang = Math.atan2(ny, nx);
        const jag = (hash2(Math.floor(ang * 4), seed, 5) - 0.5) * 0.34;
        if (Math.hypot(nx, ny) + jag > 0.96) continue;
        const rx = Math.round(sx0 + hcx + (x - hcx) * ca + (y - hcy) * sa);
        const ry = Math.round(sy0 + hcy - (x - hcx) * sa + (y - hcy) * ca);
        if (rx < 0 || ry < 0 || rx >= mantle.width || ry >= mantle.height) continue;
        const so = (ry * mantle.width + rx) * 4;
        if (mantle.data[so + 3]! < 128) continue;
        const e = nearestEntry(
          Math.round(mantle.data[so]! * 0.65),
          Math.round(mantle.data[so + 1]! * 0.63),
          Math.round(mantle.data[so + 2]! * 0.65),
          WRECK_ENTRIES,
        );
        const doff = (y * cw + x) * 4;
        cData[doff] = e.rgb[0]; cData[doff + 1] = e.rgb[1]; cData[doff + 2] = e.rgb[2]; cData[doff + 3] = 255;
      }
    }
    return forceZeroOrphans(applySelectiveOutline({ width: cw, height: ch, data: cData }, WRECK_ENTRIES, true));
  };

  return {
    wreck,
    pieceL: carveChunk(8, 22, 48, 56, -0.20, 41),
    pieceR: carveChunk(72, 22, 48, 56, 0.18, 42),
    pieceCrown: carveChunk(38, 4, 52, 36, 0.10, 43),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Bespoke Tempest Maw VFX Frames (strictly units.json, binary alpha, 0 orphans)
// ─────────────────────────────────────────────────────────────────────────────

function makeTeslaCrown(k: number): RgbaImg {
  const w = 84, h = 32;
  const f = blank(w, h);
  // Three dorsal prong anchor nodes: left (16, 22), center (42, 8), right (68, 22)
  const segs: readonly [number, number, number, number][] = [
    [16, 22, 42, 8],
    [42, 8, 68, 22],
    [16, 22, 68, 22],
  ];
  for (let si = 0; si < segs.length; si++) {
    const [x0, y0, x1, y1] = segs[si]!;
    const steps = 28;
    let prevX = x0, prevY = y0;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const env = Math.sin(t * Math.PI);
      const jitter = (hash2(s + si * 37, k + 11, 5) - 0.5) * (si === 2 ? 7.5 : 6.0) * env;
      const bx = Math.round(x0 + (x1 - x0) * t);
      const by = Math.round(y0 + (y1 - y0) * t + jitter);
      const distSteps = Math.max(Math.abs(bx - prevX), Math.abs(by - prevY), 1);
      for (let m = 0; m <= distSteps; m++) {
        const px = Math.round(prevX + ((bx - prevX) * m) / distSteps);
        const py = Math.round(prevY + ((by - prevY) * m) / distSteps);
        for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
          setPx(f, px + ox, py + oy, 'jets_cyan', si === 2 ? 1 : 2);
        }
        setPx(f, px, py, 'jets_cyan', 3);
      }
      prevX = bx; prevY = by;
    }
  }
  // Bright crown tip nodes
  for (const [nx, ny] of [[16, 22], [42, 8], [68, 22]] as const) {
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const d = Math.hypot(dx, dy);
      if (d <= 2.3) setPx(f, nx + dx, ny + dy, 'jets_cyan', d < 1.3 ? 3 : 2);
    }
  }
  return forceZeroOrphans(fromFrame(f));
}

function makeSurgeFoam(k: number): RgbaImg {
  const w = 96, h = 44;
  const f = blank(w, h);
  const cx = w / 2, cy = h * 0.36;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const nx = (x - cx) / 42;
      const ny = (y - cy) / 24;
      if (ny < -0.35) continue;
      const ang = Math.atan2(ny, nx);
      const swell = Math.sin(ang * 7 + k * 1.57) * 0.14 + (hash2(x >> 1, (y + k * 2) >> 1, 31) - 0.5) * 0.18;
      const d = Math.hypot(nx, ny) + swell;
      if (d < 0.56 || d > 1.04) continue;
      const band = Math.abs(d - 0.80);
      if (band < 0.09) setPx(f, x, y, 'ship_foam', 4);
      else if (band < 0.17) setPx(f, x, y, 'ship_foam', 3);
      else setPx(f, x, y, 'ship_foam', 1);
    }
  }
  return forceZeroOrphans(fromFrame(f));
}

function makeSonarRing(k: number): RgbaImg {
  const s = 48;
  const f = blank(s, s);
  const c = (s - 1) / 2;
  const rOuter = 9 + k * 6.5;
  const thick = k === 0 ? 3.2 : 2.6;
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const d = Math.hypot(x - c, y - c);
      const diff = Math.abs(d - rOuter);
      if (diff > thick) continue;
      const tone = diff < 1.0 ? 3 : diff < 2.0 ? 2 : 1;
      setPx(f, x, y, 'jets_cyan', tone);
    }
  }
  return forceZeroOrphans(fromFrame(f));
}

function makeStormArc(k: number): RgbaImg {
  const w = 96, h = 20;
  const f = blank(w, h);
  let prev = 10;
  for (let x = 2; x < w - 2; x++) {
    const seg = Math.floor(x / 6);
    const frac = (x % 6) / 6;
    const v = hash2(seg, k + 41, 7) * (1 - frac) + hash2(seg + 1, k + 41, 7) * frac;
    const env = Math.sin(((x - 2) / (w - 4)) * Math.PI);
    const y = Math.round(10 + (v - 0.5) * 14 * env);
    for (let j = Math.min(prev, y) - 2; j <= Math.max(prev, y) + 2; j++) {
      if (j < 1 || j >= h - 1) continue;
      const d = Math.abs(j - y);
      if (d === 0) setPx(f, x, j, 'livery_ivory', 4);
      else if (d === 1) setPx(f, x, j, 'jets_cyan', 3);
      else setPx(f, x, j, 'jets_cyan', 1);
    }
    prev = y;
  }
  return forceZeroOrphans(fromFrame(f));
}

function makeFire6(k: number): RgbaImg {
  // 6-frame battle fire tongues (`fire_0..5`, 15x19, connected pixel clusters)
  const w = 15, h = 19;
  const f = blank(w, h);
  const phase = (k / 6) * Math.PI * 2;
  for (let y = 0; y < h; y++) {
    const t = y / h;
    for (let x = 0; x < w; x++) {
      const dx = x - 7 - 1.8 * Math.sin(y * 0.36 + phase);
      const tongue = 0.16 * Math.sin(x * 1.15 + phase) * (1 - t);
      const d = Math.abs(dx) / w + Math.abs(t - 0.72) * 0.52 + tongue;
      if (d < 0.39) {
        setPx(f, x, y, 'core_amber', d < 0.14 ? 4 : d < 0.25 ? 3 : d < 0.33 ? 2 : 1);
      }
    }
  }
  return forceZeroOrphans(fromFrame(f));
}

function makeSparkCyan(k: number): RgbaImg {
  const src = fromFrame(spark(k, 'jets_cyan'));
  if (k === 0) return forceZeroOrphans(src);
  const { width: w, height: h, data } = src;
  const out = data.slice();
  const cx = w >> 1;
  // Thicken 1-px diagonal rays to 2-px orthogonal pairs before forceZeroOrphans so sparks survive crisp & non-empty.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (data[o + 3]! < 128) continue;
      if (x === cx && y === (h >> 1)) continue;
      const nx = x + (x < cx ? 1 : -1);
      if (nx < 0 || nx >= w) continue;
      const no = (y * w + nx) * 4;
      if (out[no + 3]! < 128) {
        out[no] = data[o]!;
        out[no + 1] = data[o + 1]!;
        out[no + 2] = data[o + 2]!;
        out[no + 3] = 255;
      }
    }
  }
  return forceZeroOrphans({ width: w, height: h, data: out });
}

function makeSilhouette(img: RgbaImg): RgbaImg {
  const out = new Uint8Array(img.width * img.height * 4);
  for (let i = 0; i < img.width * img.height; i++) {
    const o = i * 4;
    if (img.data[o + 3]! >= 128) {
      out[o] = OUTLINE_RGB[0];
      out[o + 1] = OUTLINE_RGB[1];
      out[o + 2] = OUTLINE_RGB[2];
      out[o + 3] = 255;
    }
  }
  return { width: img.width, height: img.height, data: out };
}

// ─────────────────────────────────────────────────────────────────────────────
// S8 Tactical Dossier (64x40, exact S1-S6 navy radar grid + red L-brackets)
// ─────────────────────────────────────────────────────────────────────────────

function blitSprite(dst: RgbaImg, src: RgbaImg, cx: number, cy: number, flipX = false): void {
  const ox = Math.round(cx - src.width / 2);
  const oy = Math.round(cy - src.height / 2);
  for (let y = 0; y < src.height; y++) {
    const dy = oy + y;
    if (dy < 0 || dy >= dst.height) continue;
    for (let x = 0; x < src.width; x++) {
      const sx = flipX ? src.width - 1 - x : x;
      const so = (y * src.width + sx) * 4;
      if (src.data[so + 3]! < 128) continue;
      const dx = ox + x;
      if (dx < 0 || dx >= dst.width) continue;
      const doff = (dy * dst.width + dx) * 4;
      dst.data[doff] = src.data[so]!;
      dst.data[doff + 1] = src.data[so + 1]!;
      dst.data[doff + 2] = src.data[so + 2]!;
      dst.data[doff + 3] = 255;
    }
  }
}

function consolidateDossierIslands(
  img: RgbaImg,
  { maxArea = 3, passes = 4, bgHexes, protectHexes }: { maxArea?: number; passes?: number; bgHexes: Set<string>; protectHexes: Set<string> },
): RgbaImg {
  const { width: w, height: h } = img;
  const out = img.data.slice();
  const qx = new Int32Array(w * h);
  const qy = new Int32Array(w * h);
  for (let pass = 0; pass < passes; pass++) {
    const vis = new Uint8Array(w * h);
    let changed = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        if (vis[idx]) continue;
        const o = idx * 4;
        if (out[o + 3]! < 128) continue;
        const r = out[o]!, g = out[o + 1]!, b = out[o + 2]!;
        const hx = rgbToHex(r, g, b);
        let head = 0, tail = 0;
        qx[tail] = x; qy[tail] = y; tail++;
        vis[idx] = 1;
        while (head < tail) {
          const cx = qx[head]!, cy = qy[head]!; head++;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            const nx = cx + dx, ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const ni = ny * w + nx;
            if (vis[ni]) continue;
            const no = ni * 4;
            if (out[no + 3]! < 128) continue;
            if (out[no] === r && out[no + 1] === g && out[no + 2] === b) {
              vis[ni] = 1; qx[tail] = nx; qy[tail] = ny; tail++;
            }
          }
        }
        if (tail > maxArea || protectHexes.has(hx)) continue;
        const nbrs = new Map<string, number>();
        const allNbrs = new Map<string, number>();
        for (let k = 0; k < tail; k++) {
          const cx = qx[k]!, cy = qy[k]!;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            const nx = cx + dx, ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const no = (ny * w + nx) * 4;
            if (out[no + 3]! < 128) continue;
            if (out[no] === r && out[no + 1] === g && out[no + 2] === b) continue;
            const nh = rgbToHex(out[no]!, out[no + 1]!, out[no + 2]!);
            allNbrs.set(nh, (allNbrs.get(nh) ?? 0) + 1);
            if (!bgHexes.has(nh)) nbrs.set(nh, (nbrs.get(nh) ?? 0) + 1);
          }
        }
        const pool = nbrs.size > 0 ? nbrs : allNbrs;
        if (pool.size === 0) continue;
        let bestHex: string | null = null, bestCnt = -1;
        for (const [nh, cnt] of pool.entries()) {
          if (cnt > bestCnt) { bestCnt = cnt; bestHex = nh; }
        }
        if (bestHex) {
          const [nr, ng, nb] = hexToRgb(bestHex);
          for (let k = 0; k < tail; k++) {
            const po = (qy[k]! * w + qx[k]!) * 4;
            out[po] = nr!; out[po + 1] = ng!; out[po + 2] = nb!;
          }
          changed++;
        }
      }
    }
    if (changed === 0) break;
  }
  return { width: w, height: h, data: out };
}

export function buildTempestMawDossier(spritesById: Map<string, RgbaImg>): { source: RgbaImg; final: RgbaImg } {
  // Assemble full Tempest Maw silhouette: mantle + open eye + 6 articulated tentacle arms splayed outward!
  const CW = 260, CH = 160;
  const comp: RgbaImg = { width: CW, height: CH, data: new Uint8Array(CW * CH * 4) };
  const cx = CW / 2, cy = CH / 2 - 4;

  const link = (d: number) => spritesById.get(`v8b_s8_tentacle_link_d${String(d).padStart(2, '0')}`)!;
  const base = spritesById.get('v8b_s8_tentacle_base')!;
  const knuckle = spritesById.get('v8b_s8_tentacle_knuckle')!;
  const lasher = spritesById.get('v8b_s8_claw_lasher')!;
  const grappler = spritesById.get('v8b_s8_claw_grappler_open')!;
  const siphon = spritesById.get('v8b_s8_claw_siphon')!;
  const mantle = spritesById.get('v8b_s8_kraken_mantle')!;
  const eyeOpen = spritesById.get('v8b_s8_eye_open')!;

  // 6 splayed articulated arms (left & right mirrors: upper lasher, mid grappler, lower siphon)
  for (const s of [-1, 1] as const) {
    // Upper lasher arm sweeping wide outward & down
    blitSprite(comp, base, cx + s * 46, cy - 2);
    blitSprite(comp, link(s < 0 ? 12 : 4), cx + s * 66, cy - 10);
    blitSprite(comp, knuckle, cx + s * 84, cy - 6);
    blitSprite(comp, link(s < 0 ? 10 : 6), cx + s * 98, cy + 8);
    blitSprite(comp, lasher, cx + s * 106, cy + 28, s < 0);

    // Mid mine-grappler arm curving outward
    blitSprite(comp, base, cx + s * 44, cy + 20);
    blitSprite(comp, link(s < 0 ? 11 : 5), cx + s * 64, cy + 26);
    blitSprite(comp, knuckle, cx + s * 78, cy + 40);
    blitSprite(comp, grappler, cx + s * 82, cy + 58, s < 0);

    // Lower maelstrom siphon arm curving down-outward
    blitSprite(comp, base, cx + s * 32, cy + 40);
    blitSprite(comp, link(s < 0 ? 9 : 7), cx + s * 44, cy + 54);
    blitSprite(comp, siphon, cx + s * 48, cy + 68, s < 0);
  }
  // Mantle on top + wide-open radiant cyan eye-lens!
  blitSprite(comp, mantle, cx, cy);
  blitSprite(comp, eyeOpen, cx, cy + 22);

  const tight = cropToAlpha(comp, { alphaThreshold: 128, pad: 0 }) as RgbaImg;
  const W = 64, H = 40;
  const maxW = 52, maxH = 30;
  const scale = Math.min(maxW / tight.width, maxH / tight.height);
  const tw = Math.max(16, Math.round(tight.width * scale));
  const th = Math.max(12, Math.round(tight.height * scale));

  // Strict 8-color dossier boss palette (+ 4 bg + 3 frame = 15 <= 16 total colors!)
  const bossPal = buildPaletteEntries([
    '#0b0d1a',
    '#141c2c', '#26344c', '#3e5270', '#607a98', '#9ab4cc', // storm navy armor
    '#c99c46', '#f2d482',                                  // brass crown & rings
    '#22b4e0', '#b8f6ff',                                  // glowing cyan kraken eye & claws
  ]);
  const sprData = new Uint8Array(tw * th * 4);
  for (let ty = 0; ty < th; ty++) {
    const sy0 = Math.floor((ty * tight.height) / th);
    const sy1 = Math.max(sy0 + 1, Math.ceil(((ty + 1) * tight.height) / th));
    for (let tx = 0; tx < tw; tx++) {
      const sx0 = Math.floor((tx * tight.width) / tw);
      const sx1 = Math.max(sx0 + 1, Math.ceil(((tx + 1) * tight.width) / tw));
      let opaque = 0, total = 0;
      const score = new Map<string, number>();
      for (let sy = sy0; sy < Math.min(tight.height, sy1); sy++) {
        for (let sx = sx0; sx < Math.min(tight.width, sx1); sx++) {
          total++;
          const so = (sy * tight.width + sx) * 4;
          if (tight.data[so + 3]! < 128) continue;
          opaque++;
          const e = nearestEntry(tight.data[so]!, tight.data[so + 1]!, tight.data[so + 2]!, bossPal, 1.15, 1.45);
          const wv = e.hex === OUTLINE ? 0.50 : (e.hex === '#22b4e0' || e.hex === '#b8f6ff') ? 2.4 : e.hex === '#c99c46' || e.hex === '#f2d482' ? 1.65 : 1.0;
          score.set(e.hex, (score.get(e.hex) ?? 0) + wv);
        }
      }
      if (opaque / Math.max(1, total) < 0.34) continue;
      let bestHx = OUTLINE, bestW = -1;
      for (const [hx, wv] of score) if (wv > bestW) { bestW = wv; bestHx = hx; }
      const [r, g, b] = hexToRgb(bestHx);
      const doff = (ty * tw + tx) * 4;
      sprData[doff] = r!; sprData[doff + 1] = g!; sprData[doff + 2] = b!; sprData[doff + 3] = 255;
    }
  }
  const bossSpr = forceZeroOrphans({ width: tw, height: th, data: sprData });

  // Exact S1-S6 dark-navy tactical radar-scope backdrop
  const bg: RgbaImg = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  const setBg = (img: RgbaImg, x: number, y: number, hex: string) => {
    if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
    const [r, g, b] = hexToRgb(hex);
    const o = (y * img.width + x) * 4;
    img.data[o] = r!; img.data[o + 1] = g!; img.data[o + 2] = b!; img.data[o + 3] = 255;
  };
  const deepNavy = '#0b0d1a';
  const scopeBase = '#11151e';
  const scopeMid = '#1a2030';
  const gridCol = '#252c39';
  const rcx = Math.floor(W / 2), rcy = Math.floor(H / 2);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const isVignette = y <= 5 || y >= H - 6 || x <= 4 || x >= W - 5;
      let col = isVignette ? deepNavy : scopeBase;
      if (!isVignette && ((x - rcx) % 12 === 0 || (y - rcy) % 10 === 0)) col = scopeMid;
      if (y === rcy && (x === 3 || x === 4 || x === W - 4 || x === W - 5)) col = gridCol;
      setBg(bg, x, y, col);
    }
  }
  const ox = Math.floor((W - tw) / 2);
  const oy = Math.floor((H - th) / 2);
  // 1px #0b0d1a silhouette outline + (+2,+2) drop shadow
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      if (bossSpr.data[(y * tw + x) * 4 + 3]! < 128) continue;
      setBg(bg, ox + x + 2, oy + y + 2, deepNavy);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        setBg(bg, ox + x + dx, oy + y + dy, OUTLINE);
      }
    }
  }
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const so = (y * tw + x) * 4;
      if (bossSpr.data[so + 3]! < 128) continue;
      const tx = ox + x, ty = oy + y;
      if (tx < 2 || ty < 2 || tx >= W - 2 || ty >= H - 2) continue;
      const doff = (ty * W + tx) * 4;
      bg.data[doff] = bossSpr.data[so]!;
      bg.data[doff + 1] = bossSpr.data[so + 1]!;
      bg.data[doff + 2] = bossSpr.data[so + 2]!;
      bg.data[doff + 3] = 255;
    }
  }
  const bgHexes = new Set([deepNavy, scopeBase, scopeMid, gridCol]);
  const source = consolidateDossierIslands(forceZeroOrphans(bg), {
    maxArea: 3,
    passes: 4,
    bgHexes,
    protectHexes: new Set([...bgHexes, '#22b4e0', '#b8f6ff']),
  });

  // Exact S1-S6 outer border + gunmetal bevel + red #e2483a L-brackets
  const fin: RgbaImg = { width: W, height: H, data: source.data.slice() };
  const retCol = '#e2483a';
  const rimHi = '#38445a';
  const rimLo = '#1a2030';
  for (let x = 0; x < W; x++) { setBg(fin, x, 0, OUTLINE); setBg(fin, x, H - 1, OUTLINE); }
  for (let y = 0; y < H; y++) { setBg(fin, 0, y, OUTLINE); setBg(fin, W - 1, y, OUTLINE); }
  for (let x = 1; x < W - 1; x++) { setBg(fin, x, 1, rimHi); setBg(fin, x, H - 2, rimLo); }
  for (let y = 1; y < H - 1; y++) { setBg(fin, 1, y, rimHi); setBg(fin, W - 2, y, rimLo); }
  const brackets = [
    [[3, 3], [4, 3], [5, 3], [6, 3], [3, 4], [3, 5]],
    [[W - 4, 3], [W - 5, 3], [W - 6, 3], [W - 7, 3], [W - 4, 4], [W - 4, 5]],
    [[3, H - 4], [4, H - 4], [5, H - 4], [6, H - 4], [3, H - 5], [3, H - 6]],
    [[W - 4, H - 4], [W - 5, H - 4], [W - 6, H - 4], [W - 7, H - 4], [W - 4, H - 5], [W - 4, H - 6]],
  ] as const;
  for (const pts of brackets) for (const [bx, by] of pts) setBg(fin, bx, by, retCol);

  const final = forceZeroOrphans(fin);
  // Enforce <= 16 colors on final dossier (collapse rarest non-protected color if > 16)
  const finalCapped = capColors(final, 16, new Set([OUTLINE, retCol, rimHi, rimLo, scopeBase, scopeMid, '#22b4e0', '#b8f6ff', '#c99c46']));
  return { source, final: forceZeroOrphans(finalCapped) };
}

function capColors(img: RgbaImg, maxColors: number, protect: Set<string>): RgbaImg {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  for (;;) {
    const counts = new Map<string, number>();
    for (let i = 0; i < w * h; i++) {
      const o = i * 4;
      if (data[o + 3]! < 128) continue;
      const hx = rgbToHex(data[o]!, data[o + 1]!, data[o + 2]!);
      counts.set(hx, (counts.get(hx) ?? 0) + 1);
    }
    if (counts.size <= maxColors) return { width: w, height: h, data };
    let rare = '', rareN = Infinity;
    for (const [hx, n] of counts) {
      if (protect.has(hx)) continue;
      if (n < rareN || (n === rareN && hx < rare)) { rare = hx; rareN = n; }
    }
    if (!rare) return { width: w, height: h, data };
    const kept = [...counts.keys()].filter((k) => k !== rare);
    const keptEntries = buildPaletteEntries(kept);
    const [rr, rg, rb] = hexToRgb(rare);
    const repl = nearestEntry(rr!, rg!, rb!, keptEntries, 1.15, 1.25);
    for (let i = 0; i < w * h; i++) {
      const o = i * 4;
      if (data[o + 3]! < 128) continue;
      if (data[o] === rr && data[o + 1] === rg && data[o + 2] === rb) {
        data[o] = repl.rgb[0]; data[o + 1] = repl.rgb[1]; data[o + 2] = repl.rgb[2];
      }
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Committed Source Registry (All NB3-derived 1x sprites)
// ─────────────────────────────────────────────────────────────────────────────

export interface BossSpriteSpec {
  id: string;
  tag: string;
  w: number;
  h: number;
  anchorX?: number;
  anchorY?: number;
  silhouette: boolean;
  maxColors: number;
  dir?: number;
  replaces?: string;
}

const NB3_SOURCE_SPECS: BossSpriteSpec[] = [
  { id: 'v8b_s8_kraken_mantle',        tag: 'hull',     w: 128, h: 120, silhouette: true,  maxColors: 24, replaces: 'v8b_s8_hull' },
  { id: 'v8b_s8_eye_closed',           tag: 'core',     w: 36,  h: 36,  silhouette: true,  maxColors: 16, replaces: 'v8b_s8_core_locked' },
  { id: 'v8b_s8_eye_open',             tag: 'core',     w: 36,  h: 36,  silhouette: true,  maxColors: 16, replaces: 'v8b_s8_core_exposed' },
  { id: 'v8b_s8_dmg_1',                tag: 'scar',     w: 128, h: 120, silhouette: false, maxColors: 16 },
  { id: 'v8b_s8_dmg_2',                tag: 'scar',     w: 128, h: 120, silhouette: false, maxColors: 16 },
  { id: 'v8b_s8_dmg_3',                tag: 'scar',     w: 128, h: 120, silhouette: false, maxColors: 16 },
  { id: 'v8b_s8_wreck',                tag: 'hulk',     w: 144, h: 136, silhouette: true,  maxColors: 24 },
  { id: 'v8b_s8_piece_mantle_l',       tag: 'piece',    w: 48,  h: 56,  silhouette: true,  maxColors: 24 },
  { id: 'v8b_s8_piece_mantle_r',       tag: 'piece',    w: 48,  h: 56,  silhouette: true,  maxColors: 24 },
  { id: 'v8b_s8_piece_crown',          tag: 'piece',    w: 52,  h: 36,  silhouette: true,  maxColors: 24 },
  { id: 'v8b_s8_tentacle_base',        tag: 'tentacle', w: 32,  h: 32,  silhouette: true,  maxColors: 16 },
  ...Array.from({ length: 16 }, (_, d) => ({
    id: `v8b_s8_tentacle_link_d${String(d).padStart(2, '0')}`,
    tag: 'tentacle',
    w: 24,
    h: 24,
    silhouette: true,
    maxColors: 16,
    dir: d,
  })),
  { id: 'v8b_s8_tentacle_knuckle',     tag: 'tentacle', w: 26,  h: 26,  silhouette: true,  maxColors: 16 },
  { id: 'v8b_s8_claw_lasher',          tag: 'claw',     w: 30,  h: 34,  anchorX: 15, anchorY: 8, silhouette: true, maxColors: 16 },
  { id: 'v8b_s8_claw_grappler_open',   tag: 'claw',     w: 32,  h: 36,  anchorX: 16, anchorY: 8, silhouette: true, maxColors: 16 },
  { id: 'v8b_s8_claw_grappler_closed', tag: 'claw',     w: 32,  h: 36,  anchorX: 16, anchorY: 8, silhouette: true, maxColors: 16 },
  { id: 'v8b_s8_claw_siphon',          tag: 'claw',     w: 28,  h: 32,  anchorX: 14, anchorY: 8, silhouette: true, maxColors: 16 },
  { id: 'v8b_s8_stump_wreck',          tag: 'wreck',    w: 28,  h: 28,  silhouette: false, maxColors: 20 },
];

function rawPath(name: string): string {
  for (const ext of ['.png', '.jpg', '.jpeg', '.webp']) {
    const p = join(RAW_DIR, `${name}${ext}`);
    if (existsSync(p)) return p;
  }
  throw new Error(`Missing NB3 raw boss plate ${name} in ${RAW_DIR}`);
}

export function ingestTempestMawRawPlates(): void {
  mkdirSync(NB3_SRC_DIR, { recursive: true });
  const mantleRaw = decodeImageAny(rawPath('kraken_mantle')) as RgbaImg;
  const baseRaw = decodeImageAny(rawPath('tentacle_base')) as RgbaImg;
  const linkRaw = decodeImageAny(rawPath('tentacle_link')) as RgbaImg;
  const lasherRaw = decodeImageAny(rawPath('claw_lasher')) as RgbaImg;
  const grapplerRaw = decodeImageAny(rawPath('claw_grappler_open')) as RgbaImg;
  const siphonRaw = decodeImageAny(rawPath('claw_siphon')) as RgbaImg;

  const mantle = snapRawPlate(mantleRaw, 128, 120, MANTLE_ENTRIES, { padPx: 2 });
  const { closed: eyeClosed, open: eyeOpen } = makeEyeLensSprites(mantleRaw);
  const [dmg1, dmg2, dmg3] = makeMantleDiffScars(mantle);
  const { wreck, pieceL, pieceR, pieceCrown } = makeMantleWreckAndChunks(mantle);
  const tentacleBase = snapRawPlate(baseRaw, 32, 32, PART_ENTRIES, { padPx: 1 });
  const knuckle = makeTentacleKnuckle(baseRaw);
  const lasher = snapRawPlate(lasherRaw, 30, 34, PART_ENTRIES, { padPx: 1 });
  const grapplerOpen = snapRawPlate(grapplerRaw, 32, 36, PART_ENTRIES, { padPx: 1 });
  const grapplerClosed = makeClosedGrapplerFromOpen(grapplerRaw);
  const siphon = snapRawPlate(siphonRaw, 28, 32, PART_ENTRIES, { padPx: 1 });
  const stumpWreck = makeStumpWreck(baseRaw);

  const outputs: [string, RgbaImg][] = [
    ['v8b_s8_kraken_mantle', mantle],
    ['v8b_s8_eye_closed', eyeClosed],
    ['v8b_s8_eye_open', eyeOpen],
    ['v8b_s8_dmg_1', dmg1],
    ['v8b_s8_dmg_2', dmg2],
    ['v8b_s8_dmg_3', dmg3],
    ['v8b_s8_wreck', wreck],
    ['v8b_s8_piece_mantle_l', pieceL],
    ['v8b_s8_piece_mantle_r', pieceR],
    ['v8b_s8_piece_crown', pieceCrown],
    ['v8b_s8_tentacle_base', tentacleBase],
    ['v8b_s8_tentacle_knuckle', knuckle],
    ['v8b_s8_claw_lasher', lasher],
    ['v8b_s8_claw_grappler_open', grapplerOpen],
    ['v8b_s8_claw_grappler_closed', grapplerClosed],
    ['v8b_s8_claw_siphon', siphon],
    ['v8b_s8_stump_wreck', stumpWreck],
  ];

  // 16-dir pre-lit tentacle link frames (d08 = pointing straight south/down matching raw plate!)
  for (let d = 0; d < 16; d++) {
    const angleRad = ((d - 8) * Math.PI) / 8;
    const frame = rotateAndSnapPreLit(linkRaw, 24, 24, angleRad, PART_ENTRIES);
    outputs.push([`v8b_s8_tentacle_link_d${String(d).padStart(2, '0')}`, frame]);
  }

  for (const [id, img] of outputs) {
    writePng(join(NB3_SRC_DIR, `${id}.png`), img);
  }
  console.log(`[ingest] wrote ${outputs.length} committed 1x NB3 sources to ${NB3_SRC_DIR}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// Offline Deterministic Boss Pack Builder & Audit
// ─────────────────────────────────────────────────────────────────────────────

function auditStrict(id: string, img: RgbaImg, maxColors: number) {
  const a = auditAsset(img);
  if (a.semiAlphaPixels > 0) throw new Error(`${id}: semiAlphaPixels=${a.semiAlphaPixels} > 0`);
  if (a.forbiddenMagenta > 0) throw new Error(`${id}: forbiddenMagenta=${a.forbiddenMagenta} > 0`);
  if (a.orphans > 0) throw new Error(`${id}: orphans=${a.orphans} > 0`);
  if (a.uniqueColors > maxColors) throw new Error(`${id}: uniqueColors=${a.uniqueColors} > ${maxColors}`);
  for (const c of a.colors) {
    if (!ALLOWED_UNITS.has(c.toLowerCase())) throw new Error(`${id}: invalid color ${c} not in units.json`);
  }
  return a;
}

export function buildTempestMawItems(): {
  items: BuildItem[];
  dirSets: { base: string; count: 16; replaces: string }[];
  spritesById: Map<string, RgbaImg>;
  audits: Map<string, ReturnType<typeof auditAsset>>;
} {
  const items: BuildItem[] = [];
  const spritesById = new Map<string, RgbaImg>();
  const audits = new Map<string, ReturnType<typeof auditAsset>>();

  const push = (
    id: string,
    img: RgbaImg,
    tag: string,
    silhouette: boolean,
    maxColors: number,
    ax = img.width >> 1,
    ay = img.height >> 1,
    dir?: number,
    replaces?: string,
  ) => {
    const a = auditStrict(id, img, maxColors);
    if (a.opaquePixels === 0) throw new Error(`${id}: empty sprite (0 opaque pixels)`);
    spritesById.set(id, img);
    audits.set(id, a);
    items.push({
      id,
      frame: toFrame(img),
      anchorX: ax,
      anchorY: ay,
      layer: 'L2_GroundUnits',
      silhouette,
      tags: ['boss', 'boss_s8', tag, ...(dir === undefined ? [] : ['direction'])],
      ...(replaces ? { replaces } : {}),
      ...(dir === undefined ? {} : { extra: { dir, dirs: 16 } }),
    });
  };

  // 1. Committed 1x NB3 sprites
  for (const spec of NB3_SOURCE_SPECS) {
    const p = join(NB3_SRC_DIR, `${spec.id}.png`);
    if (!existsSync(p)) throw new Error(`Missing committed NB3 source ${p}. Run with --ingest first.`);
    const img = readPng(p) as RgbaImg;
    if (img.width !== spec.w || img.height !== spec.h) {
      throw new Error(`${spec.id}: expected ${spec.w}x${spec.h}, got ${img.width}x${img.height}`);
    }
    push(spec.id, img, spec.tag, spec.silhouette, spec.maxColors, spec.anchorX ?? (img.width >> 1), spec.anchorY ?? (img.height >> 1), spec.dir, spec.replaces);
  }

  // Mantle footprint shadow
  const mantle = spritesById.get('v8b_s8_kraken_mantle')!;
  push('v8b_s8_shadow', makeSilhouette(mantle), 'shadow', true, 2);

  // 2. Bespoke Tempest Maw VFX sprites
  for (let k = 0; k < 4; k++) {
    push(`v8b_s8_tesla_crown_${k}`, makeTeslaCrown(k), 'fx', false, 16, 42, 18);
    push(`v8b_s8_surge_foam_${k}`, makeSurgeFoam(k), 'fx', false, 16, 48, 20);
    push(`v8b_s8_storm_arc_${k}`, makeStormArc(k), 'fx', false, 16, 48, 10);
  }
  for (let k = 0; k < 3; k++) {
    push(`v8b_s8_sonar_ring_${k}`, makeSonarRing(k), 'fx', false, 16, 24, 24);
  }
  for (let k = 0; k < 6; k++) {
    push(`v8b_s8_smoke_${k}`, forceZeroOrphans(fromFrame(smoke(k))), 'fx', false, 16);
    push(`v8b_s8_soot_${k}`, forceZeroOrphans(fromFrame(soot(k, false))), 'fx', false, 16);
    push(`v8b_s8_bigsoot_${k}`, forceZeroOrphans(fromFrame(soot(k, true))), 'fx', false, 16);
    push(`v8b_s8_fire_${k}`, makeFire6(k), 'fx', false, 16, 7, 16);
  }

  // Standard living-rig helpers
  for (let v = 0; v < 2; v++) push(`v8b_s8_scorch_${v}`, forceZeroOrphans(fromFrame(scorch(v))), 'fx', false, 16);
  for (let v = 0; v < 4; v++) push(`v8b_s8_debris_${v}`, forceZeroOrphans(fromFrame(debris(v, 'navy_hull', 'brass_bronze'))), 'fx', false, 16);
  for (let k = 0; k < 3; k++) push(`v8b_s8_spark_${k}`, makeSparkCyan(k), 'fx', false, 16);
  push('v8b_s8_glow_cyan', forceZeroOrphans(fromFrame(colorGlow('jets_cyan', 7))), 'fx', false, 16);
  push('v8b_s8_glow_amber', forceZeroOrphans(fromFrame(colorGlow('core_amber', 8))), 'fx', false, 16);
  push('v8b_s8_glow_red', forceZeroOrphans(fromFrame(colorGlow('livery_red', 6))), 'fx', false, 16);
  push('v8b_s8_lamp_off', forceZeroOrphans(fromFrame(lamp('crane_gunmetal', false))), 'fx', false, 8, 1, 1);
  push('v8b_s8_lamp_cyan_on', forceZeroOrphans(fromFrame(lamp('jets_cyan', true))), 'fx', false, 8, 1, 1);
  push('v8b_s8_lamp_amber_on', forceZeroOrphans(fromFrame(lamp('core_amber', true))), 'fx', false, 8, 1, 1);
  push('v8b_s8_lamp_red_on', forceZeroOrphans(fromFrame(lamp('livery_red', true))), 'fx', false, 8, 1, 1);

  return {
    items,
    dirSets: [{ base: 'v8b_s8_tentacle_link', count: 16 as const, replaces: 'v8b_s8_tentacle_link' }],
    spritesById,
    audits,
  };
}

function buildBossMappingMd(manifest: { imageSha256: string; sprites: { id: string; w: number; h: number; tags: string[] }[] }): string {
  return [
    '# `assets/sprites/core-s8-boss/`: Core Sector 8 Boss — **TEMPEST MAW** (NB3 + Track L)',
    '',
    '**S-8 TEMPEST MAW** (Tempest Trench): an abyssal biomechanical mechanical kraken — ZERO catamaran box — featuring',
    'an armored iron-navy and brass mantle (`128×120`) with a shuttered glowing cyan eye-lens (`eye_closed`/`eye_open`),',
    '4-frame dorsal Tesla crown arcs (`tesla_crown_0..3`), NB3 diff-scar battle damage (`dmg_1..3`), split breakup wreck',
    '& detached chunks, and articulated components for 6 `arc_limb` tentacle arms (16-dir pre-lit links, knuckles, lasher',
    'blades, open/closed mine-grapplers, maelstrom siphons, and sparking severed stumps).',
    '',
    `- **Builder:** \`node tools/spritegen/buildCoreS8Boss.ts\` (\`--check\` verifies offline determinism)`,
    `- **Sheet:** \`sheet.png\` (\`${manifest.sprites.length}\` sprites, \`<= 1024×1024\`, \`pixelScale: 1\`, \`0\` orphans, \`0\` semi-alpha, \`0\` forbidden magenta)`,
    `- **SHA-256:** \`${manifest.imageSha256}\``,
    `- **Dossier:** \`assets/ui/bosses/dossier_boss_s8_storm_kraken.png\` (\`64×40\`, S1–S6 radar scope + red L-brackets, \`<= 16\` colors)`,
    '',
    '## Pack Sprites',
    '',
    '| Sprite(s) | Size | Role |',
    '| --- | --- | --- |',
    '| `v8b_s8_kraken_mantle`, `v8b_s8_shadow` | `128×120` | Armored abyssal biomechanical kraken mantle & sea shadow |',
    '| `v8b_s8_eye_closed`, `v8b_s8_eye_open` | `36×36` | Shuttered armored iris & open glowing electric-cyan eye-lens |',
    '| `v8b_s8_tesla_crown_0..3` | `84×32` | 4-frame crackling Tesla arcs across dorsal brass prongs |',
    '| `v8b_s8_dmg_1..3` | `128×120` | Progressive NB3 diff-scar battle damage overlays |',
    '| `v8b_s8_wreck`, `v8b_s8_piece_mantle_l/r`, `v8b_s8_piece_crown` | `144×136` / chunks | Split kraken mantle wreck + 3 detached breakup chunks |',
    '| `v8b_s8_tentacle_base`, `v8b_s8_tentacle_knuckle`, `v8b_s8_stump_wreck` | `32×32`, `26×26`, `28×28` | Tentacle shoulder sockets, armored knuckles, severed sparking stumps |',
    '| `v8b_s8_tentacle_link_d00..d15` | `24×24` | 16-dir pre-lit NW-shaded articulated tentacle links (`dirSets`) |',
    '| `v8b_s8_claw_lasher`, `_grappler_open/_closed`, `_siphon` | `30×34`, `32×36`, `28×32` | Specialized claws for Lasher, Mine-Grappler, and Maelstrom Siphon arms |',
    '| `v8b_s8_surge_foam_0..3`, `sonar_ring_0..2`, `storm_arc_0..3` | `96×44`, `48×48`, `96×20` | Breach foam, Phase 2 sonar ping rings, storm lightning arcs |',
    '| `v8b_s8_smoke_0..5`, `soot_0..5`, `fire_0..5`, `scorch_*`, `debris_*`, `spark_*`, `glow_*`, `lamp_*` | various | 6-frame battle smoke/soot/fire & living-rig FX |',
    '',
  ].join('\n');
}

export function writeTempestMawPack({ checkOnly = false } = {}): void {
  const { items, dirSets, spritesById, audits } = buildTempestMawItems();
  const { png, placed } = packSheet(items, 1024);
  const sheetDecoded = decodePng(png) as RgbaImg;
  if (sheetDecoded.width > 1024 || sheetDecoded.height > 1024) {
    throw new Error(`core-s8-boss sheet exceeds 1024x1024: ${sheetDecoded.width}x${sheetDecoded.height}`);
  }
  const sha = createHash('sha256').update(png).digest('hex');
  const manifest = {
    version: 1,
    generator: 'tools/spritegen/buildCoreS8Boss.ts v2 (NB3 Tempest Maw)',
    image: 'sheet.png',
    imageSha256: sha,
    dirSets,
    sprites: placed.map(({ it, x, y }) => ({
      id: it.id,
      x,
      y,
      w: it.frame.w,
      h: it.frame.h,
      anchorX: it.anchorX,
      anchorY: it.anchorY,
      layer: it.layer,
      pixelScale: 1,
      silhouette: it.silhouette,
      tags: it.tags,
      ...(it.replaces ? { replaces: it.replaces } : {}),
      ...it.extra,
    })),
  };
  const manifestJson = JSON.stringify(manifest, null, 1) + '\n';
  const mappingMd = buildBossMappingMd(manifest);

  // Build & audit 64x40 Tempest Maw tactical dossier
  const { source: dossierSrc, final: dossierFin } = buildTempestMawDossier(spritesById);
  const dSrcAudit = auditStrict('dossier_source', dossierSrc, 16);
  const dFinAudit = auditStrict('dossier_final', dossierFin, 16);
  const dossierSrcPng = encodePng(dossierSrc);
  const dossierFinPng = encodePng(dossierFin);

  const sheetPath = join(PACK_DIR, 'sheet.png');
  const manifestPath = join(PACK_DIR, 'manifest.json');
  const mappingPath = join(PACK_DIR, 'MAPPING.md');
  const dSrcPath = join(DOSSIER_SRC_DIR, 'dossier_boss_s8_storm_kraken.png');
  const dFinPath = join(DOSSIER_DIR, 'dossier_boss_s8_storm_kraken.png');

  if (checkOnly) {
    if (Buffer.compare(readFileSync(sheetPath), Buffer.from(png)) !== 0) {
      throw new Error(`core-s8-boss/sheet.png drifted (expected sha ${sha})`);
    }
    if (readFileSync(manifestPath, 'utf8') !== manifestJson) {
      throw new Error('core-s8-boss/manifest.json drifted');
    }
    if (Buffer.compare(readFileSync(dSrcPath), Buffer.from(dossierSrcPng)) !== 0) {
      throw new Error('dossier source drifted');
    }
    if (Buffer.compare(readFileSync(dFinPath), Buffer.from(dossierFinPng)) !== 0) {
      throw new Error('dossier final drifted');
    }
    console.log(`[check] core-s8-boss & dossier IDENTICAL (${items.length} sprites, ${sheetDecoded.width}x${sheetDecoded.height}, sha256=${sha})`);
    return;
  }

  mkdirSync(PACK_DIR, { recursive: true });
  mkdirSync(DOSSIER_SRC_DIR, { recursive: true });
  writeFileSync(sheetPath, png);
  writeFileSync(manifestPath, manifestJson);
  writeFileSync(mappingPath, mappingMd);
  writeFileSync(dSrcPath, dossierSrcPng);
  writeFileSync(dFinPath, dossierFinPng);

  mkdirSync(QA_DIR, { recursive: true });
  writePng(join(QA_DIR, 'core-s8-boss-2x.png'), scaleNearest(sheetDecoded, 2));
  writePng(join(QA_DIR, 'dossier-s8-4x.png'), scaleNearest(dossierFin, 4));

  const maxHullCols = audits.get('v8b_s8_kraken_mantle')!.uniqueColors;
  const maxPartCols = Math.max(
    ...['v8b_s8_tentacle_base', 'v8b_s8_tentacle_knuckle', 'v8b_s8_claw_lasher', 'v8b_s8_claw_grappler_open', 'v8b_s8_claw_siphon']
      .map((id) => audits.get(id)!.uniqueColors),
  );
  console.log(
    `[build] core-s8-boss: ${items.length} sprites, ${sheetDecoded.width}x${sheetDecoded.height}, mantleCols=${maxHullCols}, maxPartCols=${maxPartCols}, dossierCols=${dFinAudit.uniqueColors} (src=${dSrcAudit.uniqueColors}), 0 orphans, 0 semiAlpha, 0 magenta, sha256=${sha}`,
  );
}
