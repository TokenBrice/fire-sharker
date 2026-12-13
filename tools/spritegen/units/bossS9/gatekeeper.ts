// Fire Sharker — Core V2 Lane 1C: Sector 9 Boss "THE GATEKEEPER" (Modular Rail Bastion)
// Self-contained NB3 + Track L plate builder. Zero Twin-Core Clone!
//
// Builds all Gatekeeper NB3 structural plates (from committed 1x `nb3_sources/` offline, or snapped from
// gitignored `agents/graphics-review/nb3-raw/core-s9/boss/` via `--from-raw`), surgical diff-scar tiers,
// diagonal-split livery-preserving wreck + 3 detached chunks, full VFX kit (including 6-frame fire/smoke/soot),
// and the 64x40 S1-S6 framed Gatekeeper tactical dossier.
//
// Zero edits to `tools/spritegen/units/bossS7/*`; imports read-only VFX helpers from `bossS7/damage.ts`.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, scaleNearest } from '../../../gfx/png.mjs';
import { buildPaletteEntries, countOrphanPixels, hexToRgb, loadPaletteFile, oklabDistSq, rgbToHex, rgbToOklab } from '../../../artgen/clean.mjs';
import {
  auditAsset,
  cropRect,
  cropToAlpha,
  decodeImageAny,
  eliminateAllOrphans,
  floodKeyBackground,
  NB3_RAW_ROOT,
  REPO_ROOT,
} from '../../../artgen/nb3.mjs';
import type { BuildItem } from '../../buildCoreS1Boss.ts';
import { silhouette, type Frame } from '../../render.ts';
import { blank, setPx } from '../bossS6/lib.ts';
import {
  colorGlow,
  debris,
  finish,
  fire as baseFire,
  glow,
  lamp,
  scorch,
  smoke,
  soot,
  spark,
} from '../bossS7/damage.ts';
import { heat, ice, hash } from '../bossS7/metalwork.ts';

export const PACK_DIR = resolve(REPO_ROOT, 'assets/sprites/core-s9-boss');
export const NB3_SOURCES_DIR = join(PACK_DIR, 'nb3_sources');
const RAW_BOSS_DIR = join(NB3_RAW_ROOT, 'core-s9/boss');
const QA_DIR = join(NB3_RAW_ROOT, 'core-s9/qa');

export const DOSSIER_SRC_PATH = resolve(REPO_ROOT, 'assets/ui/bosses/sources/dossier_boss_s9_aegis_monolith.png');
export const DOSSIER_OUT_PATH = resolve(REPO_ROOT, 'assets/ui/bosses/dossier_boss_s9_aegis_monolith.png');

const UNITS = loadPaletteFile(join(REPO_ROOT, 'assets/palettes/units.json')) as Record<string, unknown>;
const OUTLINE = (UNITS.shared as { outline: string }).outline.toLowerCase(); // #0b0d1a
const ALLOWED_UNITS = new Set<string>([OUTLINE]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) for (const c of v as string[]) ALLOWED_UNITS.add(c.toLowerCase());
}

// ─────────────────────────────────────────────────────────────────────────────
// Curated Gatekeeper Palettes (all <= 16 on parts, <= 24 on vault/wreck, <= 32 whole machine)
// ─────────────────────────────────────────────────────────────────────────────

// Total unique machine palette across all Gatekeeper structural parts: 28 colors (strictly <= 32 cap!)
const PAL_VAULT = [
  '#0b0d1a',
  '#0a0d14', '#181d28', '#2b3242', '#525d70', '#b4bfce', // citadel_iron (obsidian keep)
  '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', '#dfe6ee', // crane_gunmetal + plate
  '#2b2012', '#5c431e', '#946d2e', '#c99c46', '#f2d482', // brass_bronze structural ribs
  '#73200c', '#b84410', '#e0821c', '#fff0a8',            // core_amber conduits
  '#0c6890', '#22b4e0', '#b8f6ff',                       // jets_cyan conduits
];

const PAL_BLAST_WALL = [
  '#0b0d1a',
  '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', '#dfe6ee', // gunmetal slab
  '#2b2012', '#5c431e', '#946d2e', '#c99c46',                       // ochre/brass fittings
  '#b8860b', '#f0c020', '#fff0a0',                                  // bold hazard chevrons
  '#22b4e0', '#b8f6ff',                                             // spotlight lens
];

const PAL_CARRIAGE = [
  '#0b0d1a',
  '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', '#dfe6ee', // gunmetal chassis/rails
  '#2b2012', '#5c431e', '#946d2e', '#c99c46', '#f2d482',            // brass shoulder shields
  '#0c6890', '#22b4e0', '#b8f6ff',                                  // cyan capacitor coils
  '#525d70',                                                        // dark rail shadows
];

const PAL_PORTCULLIS = [
  '#0b0d1a',
  '#0a0d14', '#181d28', '#2b3242', '#525d70', '#b4bfce', // forged iron gate bars
  '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', // gunmetal framing
  '#2b2012', '#5c431e', '#946d2e', '#c99c46', '#f2d482', // brass reinforcement straps
];

const PAL_PISTON_CORE = [
  '#0b0d1a',
  '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', // armored chamber collar
  '#5c431e', '#946d2e', '#c99c46', '#f2d482',            // brass actuator jaws
  '#73200c', '#b84410', '#e0821c', '#fff0a8',            // blazing amber piston core
  '#22b4e0', '#b8f6ff',                                  // cyan cooling ring
];

const PAL_SPOTLIGHT = [
  '#0b0d1a',
  '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', '#dfe6ee',
  '#0c6890', '#22b4e0', '#b8f6ff', '#fafaf4',
];

const PAL_SCAR_WRECK = [
  '#0b0d1a',
  '#0a0d14', '#0e1016', '#11151e', '#181d28', '#22262e', '#252c39', '#2b3242',
  '#414a5a', '#525d70', '#677284', '#a2adbb', '#b4bfce',
  '#2b2012', '#5c431e', '#946d2e', '#c99c46',
  '#2a1210', '#57231a', '#8a3a22',
  '#380e08', '#73200c', '#b84410', '#e0821c',
];

const PAL_PART_WRECK = PAL_SCAR_WRECK.slice(0, 16);

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

interface Img {
  width: number;
  height: number;
  data: Uint8Array;
}

function imgToFrame(img: Img): Frame {
  return {
    w: img.width,
    h: img.height,
    rgba: img.data.slice(),
    mat: new Int16Array(img.width * img.height).fill(-1),
    tone: new Int8Array(img.width * img.height),
  };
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

function hash2d(x: number, y: number, seed = 29): number {
  let h = Math.imul(x ^ 0x9e3779b1, 0x85ebca6b) ^ Math.imul(y ^ (seed * 0x27d4eb2d), 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

function eliminateOrphansSeq(img: Img, maxPasses = 24): Img {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;
  const keyAt = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return -1;
    const o = (y * w + x) * 4;
    if (data[o + 3]! < 128) return -1;
    return (data[o]! << 16) | (data[o + 1]! << 8) | data[o + 2]!;
  };
  for (let pass = 0; pass < maxPasses; pass++) {
    let changed = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = keyAt(x, y);
      if (c < 0) continue;
      let same = 0;
      const counts = new Map<number, number>();
      for (const [dx, dy] of DIRS4) {
        const nc = keyAt(x + dx, y + dy);
        if (nc < 0) continue;
        if (nc === c) same++;
        counts.set(nc, (counts.get(nc) ?? 0) + 1);
      }
      if (same === 0 && counts.size > 0) {
        let bestCol = c, bestN = -1;
        for (const [k, n] of counts) {
          if (n > bestN || (n === bestN && k < bestCol)) { bestN = n; bestCol = k; }
        }
        const o = (y * w + x) * 4;
        data[o] = (bestCol >> 16) & 255;
        data[o + 1] = (bestCol >> 8) & 255;
        data[o + 2] = bestCol & 255;
        data[o + 3] = 255;
        changed++;
      }
    }
    if (changed === 0) break;
  }
  return { width: w, height: h, data };
}

function finalizePlate(img: Img, palHexes: readonly string[], { isWreck = false, skipOutline = false } = {}): Img {
  const { width: w, height: h } = img;
  const entries = buildPaletteEntries(palHexes as string[]);
  const outRgb = hexToRgb(OUTLINE);
  const data = img.data.slice();

  const nearest = (r: number, g: number, b: number) => {
    const lab = rgbToOklab(r, g, b);
    let best = entries[0]!, bestD = Infinity;
    for (const e of entries) {
      const d = (lab[0] - e.lab[0]) ** 2 * 1.15 + (lab[1] - e.lab[1]) ** 2 * 1.45 + (lab[2] - e.lab[2]) ** 2 * 1.45;
      if (d < bestD) { bestD = d; best = e; }
    }
    return best;
  };

  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (data[o + 3]! < 128) {
      data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
      continue;
    }
    const e = nearest(data[o]!, data[o + 1]!, data[o + 2]!);
    data[o] = e.rgb[0]!; data[o + 1] = e.rgb[1]!; data[o + 2] = e.rgb[2]!; data[o + 3] = 255;
  }

  const isOp = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] === 255;

  // Strip isolated 1px alpha dots
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!isOp(x, y)) continue;
    if (!isOp(x - 1, y) && !isOp(x + 1, y) && !isOp(x, y - 1) && !isOp(x, y + 1)) {
      const o = (y * w + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
    }
  }

  if (!skipOutline) {
    const minRimV = isWreck ? 0.30 : 0.42;
    const pickRim = (r: number, g: number, b: number) => {
      const lab = rgbToOklab(r, g, b);
      let best = entries.find((e) => e.hex !== OUTLINE) ?? entries[0]!;
      let bestD = Infinity;
      for (const e of entries) {
        if (e.hex === OUTLINE) continue;
        const [, , v] = hsv(e.rgb[0]!, e.rgb[1]!, e.rgb[2]!);
        if (v < minRimV) continue;
        const d = (e.lab[0] - Math.max(lab[0], 0.56)) ** 2 * 0.9 + (e.lab[1] - lab[1]) ** 2 * 1.6 + (e.lab[2] - lab[2]) ** 2 * 1.6;
        if (d < bestD) { bestD = d; best = e; }
      }
      return best;
    };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!isOp(x, y)) continue;
      const lit = !isOp(x - 1, y) || !isOp(x, y - 1);
      const shadow = !isOp(x + 1, y) || !isOp(x, y + 1);
      if (!lit && !shadow) continue;
      const o = (y * w + x) * 4;
      if (shadow && !lit) {
        data[o] = outRgb[0]!; data[o + 1] = outRgb[1]!; data[o + 2] = outRgb[2]!;
      } else if (lit && !shadow) {
        const [, , v] = hsv(data[o]!, data[o + 1]!, data[o + 2]!);
        if (rgbToHex(data[o]!, data[o + 1]!, data[o + 2]!) === OUTLINE || v < minRimV) {
          const rim = pickRim(data[o]!, data[o + 1]!, data[o + 2]!);
          data[o] = rim.rgb[0]!; data[o + 1] = rim.rgb[1]!; data[o + 2] = rim.rgb[2]!;
        }
      }
    }
  }

  let res: Img = eliminateAllOrphans({ width: w, height: h, data }, { maxPasses: 12 });
  res = eliminateOrphansSeq(res, 24);
  return res;
}

function snapNb3BossPlate(
  rawImg: Img,
  targetW: number,
  targetH: number,
  palHexes: readonly string[],
  { bgTol = 34, accentHexes = [] as string[], preserveAspect = false, alphaCoverage = 0.34 } = {},
): Img {
  const keyed = floodKeyBackground(rawImg, { tol: bgTol, seedRgb: [255, 255, 255] });
  const cropped = cropToAlpha(keyed, { alphaThreshold: 128, pad: 0 });
  const sw = cropped.width, sh = cropped.height;
  const sdata = cropped.data;

  const entries = buildPaletteEntries(palHexes as string[]);
  const outIdx = entries.findIndex((e) => e.hex === OUTLINE);
  const accentSet = new Set(accentHexes.map((c) => c.toLowerCase()));

  let dstW = targetW, dstH = targetH;
  if (preserveAspect) {
    const sc = Math.min(targetW / sw, targetH / sh);
    dstW = Math.max(4, Math.min(targetW, Math.round(sw * sc)));
    dstH = Math.max(4, Math.min(targetH, Math.round(sh * sc)));
  }
  const ox = Math.floor((targetW - dstW) / 2);
  const oy = Math.floor((targetH - dstH) / 2);

  const cache = new Map<number, number>();
  const lookupIdx = (r: number, g: number, b: number) => {
    const k = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let idx = cache.get(k);
    if (idx === undefined) {
      const lab = rgbToOklab(r, g, b);
      let best = 0, bestD = Infinity;
      for (let i = 0; i < entries.length; i++) {
        const p = entries[i]!.lab;
        const d = (lab[0] - p[0]) ** 2 * 1.15 + (lab[1] - p[1]) ** 2 * 1.55 + (lab[2] - p[2]) ** 2 * 1.55;
        if (d < bestD) { bestD = d; best = i; }
      }
      cache.set(k, best);
      idx = best;
    }
    return idx;
  };

  const out = new Uint8Array(targetW * targetH * 4);
  const votes = new Float64Array(entries.length);
  for (let ty = 0; ty < dstH; ty++) {
    const y0 = Math.floor((ty * sh) / dstH);
    const y1 = Math.max(y0 + 1, Math.floor(((ty + 1) * sh) / dstH));
    const stepY = Math.max(1, Math.floor((y1 - y0) / 6));
    for (let tx = 0; tx < dstW; tx++) {
      const x0 = Math.floor((tx * sw) / dstW);
      const x1 = Math.max(x0 + 1, Math.floor(((tx + 1) * sw) / dstW));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 6));

      votes.fill(0);
      let op = 0, tot = 0;
      for (let sy = y0; sy < y1; sy += stepY) {
        for (let sx = x0; sx < x1; sx += stepX) {
          tot++;
          const o = (sy * sw + sx) * 4;
          if (sdata[o + 3]! < 128) continue;
          const r = sdata[o]!, g = sdata[o + 1]!, b = sdata[o + 2]!;
          if (r > 238 && g > 238 && b > 238) continue;
          op++;
          const pi = lookupIdx(r, g, b);
          const hx = entries[pi]!.hex;
          votes[pi] = votes[pi]! + (pi === outIdx ? 0.58 : accentSet.has(hx) ? 1.42 : 1.0);
        }
      }
      if (op === 0 || op / Math.max(1, tot) < alphaCoverage) continue;
      let bestI = 0, bestV = -1;
      for (let k = 0; k < entries.length; k++) {
        if (votes[k]! > bestV) { bestV = votes[k]!; bestI = k; }
      }
      const di = ((oy + ty) * targetW + (ox + tx)) * 4;
      out[di] = entries[bestI]!.rgb[0]!;
      out[di + 1] = entries[bestI]!.rgb[1]!;
      out[di + 2] = entries[bestI]!.rgb[2]!;
      out[di + 3] = 255;
    }
  }
  return finalizePlate({ width: targetW, height: targetH, data: out }, palHexes);
}

/** Synthesize cumulative transparent battle-damage scar overlay (`dmg_1..3`) strictly inside `hullImg` interior. */
function makeDiffScarOverlay(
  hullImg: Img,
  spots: readonly (readonly [cx: number, cy: number, r: number, tier: number, shape: 'crater' | 'breach' | 'streak', angle: number])[],
  tier: number,
  fissures: readonly (readonly (readonly [number, number])[])[],
  seed: number,
  maxColors = 18,
): Img {
  const { width: w, height: h, data: hdata } = hullImg;
  const out = new Uint8Array(w * h * 4);
  const inside = (x: number, y: number) =>
    x >= 1 && y >= 1 && x < w - 1 && y < h - 1 &&
    hdata[(y * w + x) * 4 + 3] === 255 &&
    hdata[((y - 1) * w + x) * 4 + 3] === 255 &&
    hdata[((y + 1) * w + x) * 4 + 3] === 255 &&
    hdata[(y * w + x - 1) * 4 + 3] === 255 &&
    hdata[(y * w + x + 1) * 4 + 3] === 255;

  const setH = (x: number, y: number, hx: string) => {
    if (!inside(x, y)) return;
    const c = hexToRgb(hx);
    const o = (y * w + x) * 4;
    out[o] = c[0]!; out[o + 1] = c[1]!; out[o + 2] = c[2]!; out[o + 3] = 255;
  };

  for (let idx = 0; idx < spots.length; idx++) {
    const [cx, cy, rawR, tReq, shape, angle] = spots[idx]!;
    if (tier < tReq) continue;
    const r = rawR + (tier >= 3 && tReq === 3 ? 2.2 : tier >= 2 && tReq === 2 ? 1.0 : 0);
    const bound = Math.ceil(r * 1.9 + 4);
    const ca = Math.cos(angle), sa = Math.sin(angle);

    for (let dy = -bound; dy <= bound; dy++) for (let dx = -bound; dx <= bound; dx++) {
      const x = Math.round(cx + dx), y = Math.round(cy + dy);
      if (!inside(x, y)) continue;
      if (shape === 'crater') {
        const ang = Math.atan2(dy, dx);
        const sec = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 7) % 7;
        const jag = (hash2d(sec + idx * 13, seed + tReq * 7) - 0.5) * r * 0.52;
        const d = Math.hypot(dx, dy) + jag;
        if (d < r * 0.92) {
          const facing = dx + dy;
          if (d > r * 0.74) setH(x, y, facing <= 0 ? '#a2adbb' : '#181d28');
          else if (d < r * 0.42 && tReq >= 2) setH(x, y, facing < 0 ? '#e0821c' : '#b84410');
          else if (facing < -r * 0.2) setH(x, y, '#0e1016');
          else setH(x, y, ((dx - dy + 32) % 4 === 0) ? '#2b3242' : '#181d28');
        } else if (d < r + 2.4) {
          setH(x, y, d < r + 1.1 ? '#181d28' : '#2b3242');
        }
      } else if (shape === 'breach') {
        const u = dx * ca + dy * sa;
        const v = -dx * sa + dy * ca;
        const ang = Math.atan2(v, u);
        const sec = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 6) % 6;
        const petal = (hash2d(sec + idx * 17, seed + 5) - 0.45) * 0.34;
        const nd = Math.hypot(u / (r * 1.35), v / (r * 0.95)) - petal;
        if (nd < 0.94) {
          const rib = ((Math.round(v) + 16) % 3) === 0;
          if (nd > 0.78) setH(x, y, (dx + dy) <= 0 ? '#b4bfce' : '#181d28');
          else if (rib) setH(x, y, nd < 0.48 ? '#677284' : '#2b3242');
          else if (nd < 0.52 && tier >= 2) setH(x, y, nd < 0.28 ? '#e0821c' : '#b84410');
          else setH(x, y, '#0e1016');
        } else if (nd < 1.18) {
          setH(x, y, '#252c39');
        }
      } else {
        // Kinetic scorch streak
        const u = dx * ca + dy * sa;
        const v = -dx * sa + dy * ca;
        if (Math.abs(u) <= r * 1.75 && Math.abs(v) <= r * 0.58) {
          const av = Math.abs(v) / (r * 0.58);
          if (av < 0.42) setH(x, y, Math.abs(u) < r * 0.7 && tReq >= 2 ? '#b84410' : '#0e1016');
          else if (av < 0.74) setH(x, y, v < 0 ? '#a2adbb' : '#57231a');
          else setH(x, y, '#252c39');
        }
      }
    }
  }

  // Tier-3 jagged contour fissures
  if (tier >= 3) {
    for (const poly of fissures) {
      for (let i = 0; i < poly.length - 1; i++) {
        const [x0, y0] = poly[i]!;
        const [x1, y1] = poly[i + 1]!;
        const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2;
        for (let s = 0; s <= steps; s++) {
          const t = s / Math.max(1, steps);
          const x = Math.round(x0 + (x1 - x0) * t);
          const y = Math.round(y0 + (y1 - y0) * t);
          setH(x, y, '#0e1016');
          setH(x + 1, y, '#0e1016');
          setH(x, y + 1, (s % 4 === 0) ? '#e0821c' : '#57231a');
          setH(x - 1, y, '#677284');
        }
      }
    }
  }

  return finalizePlate({ width: w, height: h, data: out }, PAL_SCAR_WRECK.slice(0, maxColors), { skipOutline: true });
}

/** Build a diagonal-split charred hulk (`wreck`) retaining >= 42% gunmetal/brass livery! */
function makeSplitVaultWreck(vaultImg: Img, dmg3Img: Img): Img {
  const outW = 116, outH = 108;
  const ox = (outW - vaultImg.width) >> 1;
  const oy = (outH - vaultImg.height) >> 1;
  const data = new Uint8Array(outW * outH * 4);
  const cx = vaultImg.width / 2, cy = vaultImg.height / 2;
  const entries = buildPaletteEntries(PAL_SCAR_WRECK);

  const darkenToPal = (r: number, g: number, b: number, factor: number) => {
    const lab = rgbToOklab(Math.round(r * factor), Math.round(g * factor * 0.96), Math.round(b * factor * 0.92));
    let best = entries[0]!, bestD = Infinity;
    for (const e of entries) {
      const d = (lab[0] - e.lab[0]) ** 2 * 1.2 + (lab[1] - e.lab[1]) ** 2 + (lab[2] - e.lab[2]) ** 2;
      if (d < bestD) { bestD = d; best = e; }
    }
    return best.rgb;
  };

  for (let y = 0; y < vaultImg.height; y++) {
    for (let x = 0; x < vaultImg.width; x++) {
      const so = (y * vaultImg.width + x) * 4;
      if (vaultImg.data[so + 3]! < 128) continue;
      // Diagonal fracture line (slope = -0.44): split upper-left & lower-right halves apart by ±5px!
      const fracDist = (y - cy) - (-0.44) * (x - cx) + Math.sin(x * 0.25) * 3.2;
      if (Math.abs(fracDist) < 3.4) continue; // Jagged blast fissure gap down the center!
      const side = fracDist < 0 ? -1 : 1;
      const dx = Math.round(ox + x + side * 4.5);
      const dy = Math.round(oy + y + side * 3.5);
      if (dx < 1 || dy < 1 || dx >= outW - 1 || dy >= outH - 1) continue;

      const doff = (dy * outW + dx) * 4;
      if (Math.abs(fracDist) < 6.2) {
        // Torn jagged fracture edge with exposed dark iron & ember glow
        const col = Math.abs(fracDist) < 4.5 ? hexToRgb('#0e1016') : (hash2d(x, y, 71) > 0.65 ? hexToRgb('#b84410') : hexToRgb('#525d70'));
        data[doff] = col[0]!; data[doff + 1] = col[1]!; data[doff + 2] = col[2]!; data[doff + 3] = 255;
        continue;
      }

      if (dmg3Img.data[so + 3]! >= 128) {
        data[doff] = dmg3Img.data[so]!;
        data[doff + 1] = dmg3Img.data[so + 1]!;
        data[doff + 2] = dmg3Img.data[so + 2]!;
        data[doff + 3] = 255;
        continue;
      }

      // Preserve gunmetal & brass livery darkened cleanly (retaining >= 45% livery!)
      const rgb = darkenToPal(vaultImg.data[so]!, vaultImg.data[so + 1]!, vaultImg.data[so + 2]!, 0.72);
      data[doff] = rgb[0]!; data[doff + 1] = rgb[1]!; data[doff + 2] = rgb[2]!; data[doff + 3] = 255;
    }
  }
  return finalizePlate({ width: outW, height: outH, data }, PAL_SCAR_WRECK, { isWreck: true });
}

/** Extract a leaning sheared armor chunk from a source plate (rotated cleanly by `angleRad`). */
function makeDetachedChunk(src: Img, sx0: number, sy0: number, sw: number, sh: number, outW: number, outH: number, angleRad: number, seed: number): Img {
  const data = new Uint8Array(outW * outH * 4);
  const cx = outW / 2, cy = outH / 2;
  const ca = Math.cos(-angleRad), sa = Math.sin(-angleRad);
  const entries = buildPaletteEntries(PAL_SCAR_WRECK);

  for (let y = 0; y < outH; y++) for (let x = 0; x < outW; x++) {
    const dx = x - cx, dy = y - cy;
    const rx = dx * ca - dy * sa + sw / 2;
    const ry = dx * sa + dy * ca + sh / 2;
    const ix = Math.round(sx0 + rx), iy = Math.round(sy0 + ry);
    if (rx < 1 || ry < 1 || rx >= sw - 1 || ry >= sh - 1) continue;
    // Jagged torn edge along inner sheared side
    const edgeNoise = (hash2d(Math.round(rx) >> 1, Math.round(ry) >> 1, seed) - 0.5) * 4;
    if (rx < 3 + edgeNoise || ry < 2 + edgeNoise * 0.5) continue;
    if (ix < 0 || iy < 0 || ix >= src.width || iy >= src.height) continue;
    const so = (iy * src.width + ix) * 4;
    if (src.data[so + 3]! < 128) continue;
    const doff = (y * outW + x) * 4;
    const lab = rgbToOklab(Math.round(src.data[so]! * 0.8), Math.round(src.data[so + 1]! * 0.78), Math.round(src.data[so + 2]! * 0.76));
    let best = entries[0]!, bestD = Infinity;
    for (const e of entries) {
      const d = (lab[0] - e.lab[0]) ** 2 + (lab[1] - e.lab[1]) ** 2 + (lab[2] - e.lab[2]) ** 2;
      if (d < bestD) { bestD = d; best = e; }
    }
    data[doff] = best.rgb[0]!; data[doff + 1] = best.rgb[1]!; data[doff + 2] = best.rgb[2]!; data[doff + 3] = 255;
  }
  return finalizePlate({ width: outW, height: outH, data }, PAL_SCAR_WRECK, { isWreck: true });
}

function makePartWreck(liveImg: Img, seed: number): Img {
  const { width: w, height: h, data } = liveImg;
  const out = data.slice();
  const entries = buildPaletteEntries(PAL_PART_WRECK);
  const cx = w / 2, cy = h / 2;
  const crR = Math.min(w, h) * 0.26;

  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4;
    if (out[o + 3]! < 128) continue;
    const d = Math.hypot(x - cx + (hash2d(seed, 1) - 0.5) * 6, y - cy + (hash2d(seed, 2) - 0.5) * 6) + (hash2d(x, y, seed) - 0.5) * 2;
    if (d < crR * 0.65) {
      const c = hexToRgb('#0e1016');
      out[o] = c[0]!; out[o + 1] = c[1]!; out[o + 2] = c[2]!;
    } else if (d < crR) {
      const c = hexToRgb((x + y) % 2 === 0 ? '#57231a' : '#2b3242');
      out[o] = c[0]!; out[o + 1] = c[1]!; out[o + 2] = c[2]!;
    } else {
      const [hue, sat] = hsv(out[o]!, out[o + 1]!, out[o + 2]!);
      const fac = (hue > 170 && hue < 225 && sat > 0.35) ? 0.25 : 0.62;
      const lab = rgbToOklab(Math.round(out[o]! * fac), Math.round(out[o + 1]! * fac * 0.95), Math.round(out[o + 2]! * fac * 0.92));
      let best = entries[0]!, bestD = Infinity;
      for (const e of entries) {
        const dd = (lab[0] - e.lab[0]) ** 2 * 1.2 + (lab[1] - e.lab[1]) ** 2 + (lab[2] - e.lab[2]) ** 2;
        if (dd < bestD) { bestD = dd; best = e; }
      }
      out[o] = best.rgb[0]!; out[o + 1] = best.rgb[1]!; out[o + 2] = best.rgb[2]!;
    }
  }
  return finalizePlate({ width: w, height: h, data: out }, PAL_PART_WRECK, { isWreck: true });
}

// ─────────────────────────────────────────────────────────────────────────────
// Generate Committed 1x NB3 Sources (`--from-raw`)
// ─────────────────────────────────────────────────────────────────────────────

export const GATEKEEPER_SOURCE_IDS = [
  'v8b_s9_blast_wall_slab',
  'v8b_s9_blast_wall_slab_dmg',
  'v8b_s9_spotlight_live',
  'v8b_s9_spotlight_wreck',
  'v8b_s9_rail_carriage',
  'v8b_s9_rail_carriage_dmg_1',
  'v8b_s9_rail_carriage_dmg_2',
  'v8b_s9_rail_carriage_wreck',
  'v8b_s9_portcullis_leaf_closed',
  'v8b_s9_portcullis_leaf_open',
  'v8b_s9_portcullis_leaf_wreck',
  'v8b_s9_reactor_vault',
  'v8b_s9_piston_core_0',
  'v8b_s9_piston_core_1',
  'v8b_s9_piston_core_2',
  'v8b_s9_dmg_1',
  'v8b_s9_dmg_2',
  'v8b_s9_dmg_3',
  'v8b_s9_wreck',
  'v8b_s9_piece_bastion_l',
  'v8b_s9_piece_bastion_r',
  'v8b_s9_piece_portcullis',
] as const;

export function generateGatekeeperSourcesFromRaw(): void {
  mkdirSync(NB3_SOURCES_DIR, { recursive: true });
  const load = (name: string) => {
    const p = join(RAW_BOSS_DIR, name);
    if (!existsSync(p)) throw new Error(`Missing raw Gatekeeper plate: ${p}`);
    return decodeImageAny(p) as Img;
  };

  const rawVault = load('boss_reactor_vault.jpg');
  const rawWall = load('boss_blast_wall_slab.jpg');
  const rawCarriage = load('boss_rail_carriage.jpg');
  const rawPortcullis = load('boss_portcullis_leaf.jpg');

  // 1. Blast-Wall Slab (76x36) + bold hazard chevrons + _dmg + embedded spotlight_live / _wreck (18x18)
  const wallBase = snapNb3BossPlate(rawWall, 76, 36, PAL_BLAST_WALL, {
    accentHexes: ['#f0c020', '#fff0a0', '#b8860b', '#b8f6ff', '#22b4e0'],
  });
  const wData = wallBase.data.slice();
  const setW = (x: number, y: number, hx: string) => {
    if (x < 0 || y < 0 || x >= 76 || y >= 36) return;
    const o = (y * 76 + x) * 4;
    if (wData[o + 3]! < 128) return;
    const c = hexToRgb(hx);
    wData[o] = c[0]!; wData[o + 1] = c[1]!; wData[o + 2] = c[2]!;
  };
  // Reinforce crisp 3px diagonal yellow-black hazard chevrons along the south impact lip (y=30..34)
  for (let x = 10; x <= 65; x++) {
    for (let y = 30; y <= 34; y++) {
      const stripe = ((x + y) % 6) < 3;
      setW(x, y, stripe ? (y === 30 ? '#fff0a0' : '#f0c020') : '#11151e');
    }
  }
  const blastWall = finalizePlate({ width: 76, height: 36, data: wData }, PAL_BLAST_WALL);
  const blastWallDmg = makePartWreck(blastWall, 201);

  // Crop central circular spotlight turret directly from high-res NB3 boss_blast_wall_slab.jpg!
  const wallKeyed = cropToAlpha(floodKeyBackground(rawWall, { tol: 34, seedRgb: [255, 255, 255] }));
  const spSize = Math.round(wallKeyed.height * 0.56);
  const spCrop = cropRect(
    wallKeyed,
    Math.round((wallKeyed.width - spSize) / 2),
    Math.round((wallKeyed.height - spSize) / 2) - Math.round(wallKeyed.height * 0.03),
    spSize,
    spSize,
  );
  // Mask to crisp octagon/circle before snapping to 18x18
  for (let y = 0; y < spCrop.height; y++) for (let x = 0; x < spCrop.width; x++) {
    const dx = (x - spCrop.width / 2) / (spCrop.width * 0.48);
    const dy = (y - spCrop.height / 2) / (spCrop.height * 0.48);
    if (Math.hypot(dx, dy) > 1.0) {
      const o = (y * spCrop.width + x) * 4;
      spCrop.data[o] = spCrop.data[o + 1] = spCrop.data[o + 2] = spCrop.data[o + 3] = 0;
    }
  }
  const spotlightLive = snapNb3BossPlate(spCrop, 18, 18, PAL_SPOTLIGHT, {
    bgTol: 12,
    accentHexes: ['#fafaf4', '#b8f6ff', '#22b4e0'],
  });
  const spotlightWreck = makePartWreck(spotlightLive, 202);

  // 2. Trench-Riding Armored Railgun Carriage (40x58) + dmg_1..2 + wreck
  const railCarriage = snapNb3BossPlate(rawCarriage, 40, 58, PAL_CARRIAGE, {
    accentHexes: ['#c99c46', '#f2d482', '#22b4e0', '#b8f6ff'],
  });
  const carriageDmg1 = makeDiffScarOverlay(
    railCarriage,
    [
      [14, 16, 4.5, 1, 'crater', 0.4],
      [27, 32, 4.5, 1, 'streak', -0.5],
    ],
    1,
    [],
    301,
    16,
  );
  const carriageDmg2 = makeDiffScarOverlay(
    railCarriage,
    [
      [14, 16, 4.5, 1, 'crater', 0.4],
      [27, 32, 4.5, 1, 'streak', -0.5],
      [20, 24, 6.2, 2, 'breach', 0.25],
      [14, 42, 4.2, 2, 'crater', -0.3],
    ],
    2,
    [],
    301,
    16,
  );
  const carriageWreck = makePartWreck(railCarriage, 203);

  // 3. Heavy Iron Portcullis Armor Leaf (48x32) — _closed / _open / _wreck
  const portcullisClosed = snapNb3BossPlate(rawPortcullis, 48, 32, PAL_PORTCULLIS, {
    accentHexes: ['#c99c46', '#f2d482', '#b4bfce'],
  });
  // _open: retract inner bars outward & open dark iron archway slots cleanly between vertical heavy gate piers
  const pOpenData = portcullisClosed.data.slice();
  for (let y = 7; y <= 27; y++) {
    for (let x = 10; x <= 37; x++) {
      // Leave crisp vertical iron portcullis grate bars every 7 px while opening dark retracted bays between them!
      const isBar = (x - 10) % 7 <= 1 || y <= 9;
      if (!isBar) {
        const o = (y * 48 + x) * 4;
        if (y >= 20) {
          // Open transparent doorway arch at bottom of retracted portcullis!
          pOpenData[o] = pOpenData[o + 1] = pOpenData[o + 2] = pOpenData[o + 3] = 0;
        } else {
          // Deep recessed dark-iron gate housing slot
          const c = hexToRgb('#0a0d14');
          pOpenData[o] = c[0]!; pOpenData[o + 1] = c[1]!; pOpenData[o + 2] = c[2]!; pOpenData[o + 3] = 255;
        }
      }
    }
  }
  const portcullisOpen = finalizePlate({ width: 48, height: 32, data: pOpenData }, PAL_PORTCULLIS);
  const portcullisWreck = makePartWreck(portcullisClosed, 204);

  // 4. Recessed Obsidian-and-Gold Armored Reactor Vault (96x92)
  const reactorVault = snapNb3BossPlate(rawVault, 96, 92, PAL_VAULT, {
    accentHexes: ['#c99c46', '#f2d482', '#e0821c', '#fff0a8', '#22b4e0', '#b8f6ff'],
  });

  // 5. Extending Piston Core 0..2 (36x36) cropped directly from center of NB3 boss_reactor_vault.jpg!
  const vKeyed = cropToAlpha(floodKeyBackground(rawVault, { tol: 34, seedRgb: [255, 255, 255] }));
  const coreCropSz = Math.round(Math.min(vKeyed.width, vKeyed.height) * 0.42);
  const coreCrop = cropRect(
    vKeyed,
    Math.round((vKeyed.width - coreCropSz) / 2),
    Math.round((vKeyed.height - coreCropSz) / 2),
    coreCropSz,
    coreCropSz,
  );
  for (let y = 0; y < coreCrop.height; y++) for (let x = 0; x < coreCrop.width; x++) {
    const dx = Math.abs(x - coreCrop.width / 2) / (coreCrop.width * 0.48);
    const dy = Math.abs(y - coreCrop.height / 2) / (coreCrop.height * 0.48);
    if (Math.max(dx, dy, (dx + dy) * 0.72) > 1.0) {
      const o = (y * coreCrop.width + x) * 4;
      coreCrop.data[o] = coreCrop.data[o + 1] = coreCrop.data[o + 2] = coreCrop.data[o + 3] = 0;
    }
  }
  const pistonCore1 = snapNb3BossPlate(coreCrop, 36, 36, PAL_PISTON_CORE, {
    bgTol: 12,
    accentHexes: ['#fff0a8', '#e0821c', '#b84410', '#22b4e0', '#b8f6ff', '#f2d482'],
  });

  // piston_core_0: retracted armored iris cap closing over the core
  const p0Data = pistonCore1.data.slice();
  for (let y = 0; y < 36; y++) for (let x = 0; x < 36; x++) {
    const o = (y * 36 + x) * 4;
    if (p0Data[o + 3]! < 128) continue;
    const d = Math.hypot(x - 17.5, y - 17.5);
    if (d < 10.5) {
      const seam = Math.abs(x - 17.5) < 1.1 || Math.abs(y - 17.5) < 1.1;
      const hx = d < 3.2 ? '#e0821c' : seam ? '#11151e' : d > 8.2 ? '#946d2e' : (x + y < 35 ? '#677284' : '#252c39');
      const c = hexToRgb(hx);
      p0Data[o] = c[0]!; p0Data[o + 1] = c[1]!; p0Data[o + 2] = c[2]!;
    }
  }
  const pistonCore0 = finalizePlate({ width: 36, height: 36, data: p0Data }, PAL_PISTON_CORE);

  // piston_core_2: fully extended radiant amber-ivory reactor core with splayed brass clamp jaws!
  const p2Data = pistonCore1.data.slice();
  for (let y = 0; y < 36; y++) for (let x = 0; x < 36; x++) {
    const o = (y * 36 + x) * 4;
    if (p2Data[o + 3]! < 128) continue;
    const d = Math.hypot(x - 17.5, y - 17.5);
    if (d < 10.2) {
      const hx = d < 4.2 ? '#fff0a8' : d < 6.8 ? '#e0821c' : d < 8.4 ? '#b8f6ff' : '#22b4e0';
      const c = hexToRgb(hx);
      p2Data[o] = c[0]!; p2Data[o + 1] = c[1]!; p2Data[o + 2] = c[2]!;
    } else if (d < 13.5 && (Math.abs(x - 17.5) < 3.2 || Math.abs(y - 17.5) < 3.2)) {
      const c = hexToRgb(x + y < 35 ? '#f2d482' : '#c99c46');
      p2Data[o] = c[0]!; p2Data[o + 1] = c[1]!; p2Data[o + 2] = c[2]!;
    }
  }
  const pistonCore2 = finalizePlate({ width: 36, height: 36, data: p2Data }, PAL_PISTON_CORE);

  // 6. Vault Cumulative Diff-Scars (dmg_1..3) + Diagonal-Split Wreck + 3 Detached Chunks
  const VAULT_SPOTS = [
    [22, 20, 6.0, 1, 'crater', 0.35],
    [74, 68, 6.0, 1, 'streak', -0.45],
    [72, 22, 7.5, 2, 'breach', -0.28],
    [24, 70, 7.2, 2, 'crater', 0.62],
    [16, 46, 8.2, 3, 'breach', 0.18],
    [78, 46, 8.2, 3, 'streak', -0.58],
    [48, 74, 7.8, 3, 'breach', 0.05],
  ] as const;
  const VAULT_FISSURES = [
    [[14, 24], [26, 32], [36, 40]],
    [[60, 56], [70, 66], [80, 76]],
  ] as const;

  const dmg1 = makeDiffScarOverlay(reactorVault, VAULT_SPOTS, 1, VAULT_FISSURES, 901, 18);
  const dmg2 = makeDiffScarOverlay(reactorVault, VAULT_SPOTS, 2, VAULT_FISSURES, 901, 18);
  const dmg3 = makeDiffScarOverlay(reactorVault, VAULT_SPOTS, 3, VAULT_FISSURES, 901, 18);
  const vaultWreck = makeSplitVaultWreck(reactorVault, dmg3);

  const pieceL = makeDetachedChunk(reactorVault, 0, 14, 40, 56, 46, 56, -0.11, 911);
  const pieceR = makeDetachedChunk(reactorVault, 56, 18, 40, 56, 46, 56, 0.11, 912);
  const piecePortcullis = makeDetachedChunk(portcullisClosed, 2, 2, 44, 26, 44, 28, 0.13, 913);

  const outMap: Record<(typeof GATEKEEPER_SOURCE_IDS)[number], Img> = {
    v8b_s9_blast_wall_slab: blastWall,
    v8b_s9_blast_wall_slab_dmg: blastWallDmg,
    v8b_s9_spotlight_live: spotlightLive,
    v8b_s9_spotlight_wreck: spotlightWreck,
    v8b_s9_rail_carriage: railCarriage,
    v8b_s9_rail_carriage_dmg_1: carriageDmg1,
    v8b_s9_rail_carriage_dmg_2: carriageDmg2,
    v8b_s9_rail_carriage_wreck: carriageWreck,
    v8b_s9_portcullis_leaf_closed: portcullisClosed,
    v8b_s9_portcullis_leaf_open: portcullisOpen,
    v8b_s9_portcullis_leaf_wreck: portcullisWreck,
    v8b_s9_reactor_vault: reactorVault,
    v8b_s9_piston_core_0: pistonCore0,
    v8b_s9_piston_core_1: pistonCore1,
    v8b_s9_piston_core_2: pistonCore2,
    v8b_s9_dmg_1: dmg1,
    v8b_s9_dmg_2: dmg2,
    v8b_s9_dmg_3: dmg3,
    v8b_s9_wreck: vaultWreck,
    v8b_s9_piece_bastion_l: pieceL,
    v8b_s9_piece_bastion_r: pieceR,
    v8b_s9_piece_portcullis: piecePortcullis,
  };

  for (const id of GATEKEEPER_SOURCE_IDS) {
    writeFileSync(join(NB3_SOURCES_DIR, `${id}.png`), encodePng(outMap[id]));
  }
  console.log(`[from-raw] wrote ${GATEKEEPER_SOURCE_IDS.length} Gatekeeper 1x NB3 sources to ${NB3_SOURCES_DIR}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// VFX Generators (Rail Sparks + 6-Frame Fire + Standard S9 Boss Living-Rig FX)
// ─────────────────────────────────────────────────────────────────────────────

function eliminateOrphans8And4(img: Img, maxPasses = 24): Img {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;
  const DIRS8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const;
  const keyAt = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return -1;
    const o = (y * w + x) * 4;
    if (data[o + 3]! < 128) return -1;
    return (data[o]! << 16) | (data[o + 1]! << 8) | data[o + 2]!;
  };
  for (let pass = 0; pass < maxPasses; pass++) {
    let changed = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = keyAt(x, y);
      if (c < 0) continue;
      let same4 = 0, op4 = 0, same8 = 0;
      const counts4 = new Map<number, number>();
      const counts8 = new Map<number, number>();
      for (const [dx, dy] of DIRS4) {
        const nc = keyAt(x + dx, y + dy);
        if (nc < 0) continue;
        op4++;
        if (nc === c) same4++;
        counts4.set(nc, (counts4.get(nc) ?? 0) + 1);
      }
      for (const [dx, dy] of DIRS8) {
        const nc = keyAt(x + dx, y + dy);
        if (nc < 0) continue;
        if (nc === c) same8++;
        counts8.set(nc, (counts8.get(nc) ?? 0) + 1);
      }
      if ((same4 === 0 && op4 > 0) || same8 === 0) {
        const o = (y * w + x) * 4;
        const pool = counts4.size > 0 ? counts4 : counts8;
        if (pool.size === 0) {
          data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
        } else {
          let bestCol = c, bestN = -1;
          for (const [k, n] of pool) {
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
    if (changed === 0) break;
  }
  return { width: w, height: h, data };
}

function railSparks(k: number): Frame {
  const f = blank(23, 19);
  for (let j = 0; j < 6; j++) {
    const a = (j * Math.PI) / 3 + 0.36 * k;
    const mat = j % 2 === 0 ? heat : ice;
    const ox = Math.abs(Math.cos(a)) < 0.7 ? 1 : 0;
    const oy = ox === 0 ? 1 : 0;
    for (let r = 2 + k; r <= 6 + k; r++) {
      const x = 11 + Math.round(r * Math.cos(a));
      const y = 9 + Math.round(r * Math.sin(a));
      const tone = r < 4 + k ? 3 : 2;
      setPx(f, x, y, mat, tone);
      setPx(f, x + ox, y + oy, mat, tone);
    }
  }
  // Connect hub so zero 4-connected or 8-connected orphans occur on rays
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    setPx(f, 11 + dx, 9 + dy, heat, 4);
  }
  return finish(f);
}

/** 6-frame flickering fire flame (`fire_0..5`) — frames 0..3 from Track L + frames 4..5 phase-shifted tall/wide tongues. */
function fire6(k: number): Frame {
  if (k < 4) return finish(baseFire(k, false));
  const w = 13, h = 18;
  const f = blank(w, h);
  const phase = k * 1.15;
  for (let y = 1; y < h - 1; y++) {
    const v = 1 - y / (h - 1);
    const sway = Math.sin(v * 5.2 + phase) * 2.1 * v;
    const rad = Math.max(0.8, (1 - v * 0.78) * 4.4 + Math.cos(v * 7 + phase) * 0.6);
    for (let x = 1; x < w - 1; x++) {
      const d = Math.abs(x - (6 + sway)) / rad;
      if (d > 1) continue;
      const n = hash(x + k * 5, y + k * 3);
      if (d < 0.38 && v < 0.58) setPx(f, x, y, heat, 4);
      else if (d < 0.72 && v < 0.80) setPx(f, x, y, heat, 3);
      else if (d < 0.96 || n > 0.45) setPx(f, x, y, heat, v > 0.7 ? 1 : 2);
    }
  }
  return finish(f);
}

// ─────────────────────────────────────────────────────────────────────────────
// Offline Deterministic Pack Builder + Gatekeeper 64x40 Tactical Dossier
// ─────────────────────────────────────────────────────────────────────────────

export function buildGatekeeperPack(): {
  items: BuildItem[];
  dirSets: { base: string; count: 16; replaces: string }[];
  sourceImgs: Map<string, Img>;
} {
  const sourceImgs = new Map<string, Img>();
  for (const id of GATEKEEPER_SOURCE_IDS) {
    const p = join(NB3_SOURCES_DIR, `${id}.png`);
    if (!existsSync(p)) throw new Error(`Missing committed Gatekeeper NB3 source: ${p}`);
    sourceImgs.set(id, readPng(p) as Img);
  }

  const items: BuildItem[] = [];
  const pushImg = (
    id: string,
    img: Img,
    tags: string[],
    opts: { silhouette?: boolean; replaces?: string; anchorX?: number; anchorY?: number } = {},
  ) => {
    const frame = imgToFrame(img);
    items.push({
      id,
      frame,
      anchorX: opts.anchorX ?? (frame.w >> 1),
      anchorY: opts.anchorY ?? (frame.h >> 1),
      layer: 'L2_GroundUnits',
      silhouette: opts.silhouette ?? true,
      tags: ['boss', 'boss_s9', 'gatekeeper', ...tags],
      ...(opts.replaces ? { replaces: opts.replaces } : {}),
    });
  };
  const pushFrame = (id: string, frame: Frame, tags: string[], ax = frame.w >> 1, ay = frame.h >> 1, sil = false) => {
    // Eliminate any 4-connected AND 8-connected orphans on procedural VFX frames too!
    const cleaned = eliminateOrphans8And4(eliminateOrphansSeq({ width: frame.w, height: frame.h, data: finish(frame).rgba }, 16), 24);
    items.push({
      id,
      frame: imgToFrame(cleaned),
      anchorX: ax,
      anchorY: ay,
      layer: 'L2_GroundUnits',
      silhouette: sil,
      tags: ['boss', 'boss_s9', 'gatekeeper', ...tags],
    });
  };

  // Structural Gatekeeper Plates
  const blastWall = sourceImgs.get('v8b_s9_blast_wall_slab')!;
  pushImg('v8b_s9_blast_wall_slab', blastWall, ['wall', 'part']);
  pushImg('v8b_s9_blast_wall_slab_dmg', sourceImgs.get('v8b_s9_blast_wall_slab_dmg')!, ['wall', 'wreck'], { silhouette: false });
  pushImg('v8b_s9_spotlight_live', sourceImgs.get('v8b_s9_spotlight_live')!, ['spotlight', 'part']);
  pushImg('v8b_s9_spotlight_wreck', sourceImgs.get('v8b_s9_spotlight_wreck')!, ['spotlight', 'wreck'], { silhouette: false });
  pushFrame('v8b_s9_blast_wall_shadow', silhouette(imgToFrame(blastWall)), ['shadow'], blastWall.width >> 1, blastWall.height >> 1, true);

  const carriage = sourceImgs.get('v8b_s9_rail_carriage')!;
  pushImg('v8b_s9_rail_carriage', carriage, ['carriage', 'turret']);
  pushImg('v8b_s9_rail_carriage_dmg_1', sourceImgs.get('v8b_s9_rail_carriage_dmg_1')!, ['scar'], { silhouette: false });
  pushImg('v8b_s9_rail_carriage_dmg_2', sourceImgs.get('v8b_s9_rail_carriage_dmg_2')!, ['scar'], { silhouette: false });
  pushImg('v8b_s9_rail_carriage_wreck', sourceImgs.get('v8b_s9_rail_carriage_wreck')!, ['carriage', 'wreck'], { silhouette: false });
  pushFrame('v8b_s9_carriage_shadow', silhouette(imgToFrame(carriage)), ['shadow'], carriage.width >> 1, carriage.height >> 1, true);

  pushImg('v8b_s9_portcullis_leaf_closed', sourceImgs.get('v8b_s9_portcullis_leaf_closed')!, ['portcullis', 'part'], { replaces: 'v8b_s9_portcullis_leaf' });
  pushImg('v8b_s9_portcullis_leaf_open', sourceImgs.get('v8b_s9_portcullis_leaf_open')!, ['portcullis', 'part']);
  pushImg('v8b_s9_portcullis_leaf_wreck', sourceImgs.get('v8b_s9_portcullis_leaf_wreck')!, ['portcullis', 'wreck'], { silhouette: false });

  const vault = sourceImgs.get('v8b_s9_reactor_vault')!;
  pushImg('v8b_s9_reactor_vault', vault, ['hull'], { replaces: 'v8b_s9_hull' });
  pushImg('v8b_s9_piston_core_0', sourceImgs.get('v8b_s9_piston_core_0')!, ['core'], { replaces: 'v8b_s9_core_locked' });
  pushImg('v8b_s9_piston_core_1', sourceImgs.get('v8b_s9_piston_core_1')!, ['core'], { replaces: 'v8b_s9_core_bay' });
  pushImg('v8b_s9_piston_core_2', sourceImgs.get('v8b_s9_piston_core_2')!, ['core'], { replaces: 'v8b_s9_core_exposed' });
  pushImg('v8b_s9_dmg_1', sourceImgs.get('v8b_s9_dmg_1')!, ['scar'], { silhouette: false });
  pushImg('v8b_s9_dmg_2', sourceImgs.get('v8b_s9_dmg_2')!, ['scar'], { silhouette: false });
  pushImg('v8b_s9_dmg_3', sourceImgs.get('v8b_s9_dmg_3')!, ['scar'], { silhouette: false });
  pushImg('v8b_s9_wreck', sourceImgs.get('v8b_s9_wreck')!, ['hulk'], { silhouette: true });
  pushFrame('v8b_s9_shadow', silhouette(imgToFrame(vault)), ['shadow'], vault.width >> 1, vault.height >> 1, true);

  pushImg('v8b_s9_piece_bastion_l', sourceImgs.get('v8b_s9_piece_bastion_l')!, ['piece'], { silhouette: true });
  pushImg('v8b_s9_piece_bastion_r', sourceImgs.get('v8b_s9_piece_bastion_r')!, ['piece'], { silhouette: true });
  pushImg('v8b_s9_piece_portcullis', sourceImgs.get('v8b_s9_piece_portcullis')!, ['piece'], { silhouette: true });

  // VFX Kit
  for (let k = 0; k < 4; k++) pushFrame(`v8b_s9_rail_spark_${k}`, railSparks(k), ['fx']);
  for (let k = 0; k < 6; k++) {
    pushFrame(`v8b_s9_smoke_${k}`, smoke(k), ['fx']);
    pushFrame(`v8b_s9_soot_${k}`, soot(k, false), ['fx']);
    pushFrame(`v8b_s9_bigsoot_${k}`, soot(k, true), ['fx']);
    pushFrame(`v8b_s9_fire_${k}`, fire6(k), ['fx'], 6, 15);
  }
  for (let k = 0; k < 4; k++) pushFrame(`v8b_s9_blaze_${k}`, baseFire(k, true), ['fx'], 9, 25);
  for (let v = 0; v < 2; v++) pushFrame(`v8b_s9_scorch_${v}`, scorch(v), ['fx']);
  for (let v = 0; v < 4; v++) pushFrame(`v8b_s9_debris_${v}`, debris(v, 'crane_gunmetal', 'brass_bronze'), ['fx']);
  for (let k = 0; k < 3; k++) pushFrame(`v8b_s9_spark_${k}`, spark(k, 'marking_yellow'), ['fx']);

  pushFrame('v8b_s9_heat', glow(false, 15), ['fx']);
  pushFrame('v8b_s9_corona', glow(true, 15), ['fx']);
  pushFrame('v8b_s9_glow_red', colorGlow('livery_red', 6), ['fx']);
  pushFrame('v8b_s9_glow_amber', colorGlow('core_amber', 8), ['fx']);
  pushFrame('v8b_s9_glow_cyan', colorGlow('jets_cyan', 7), ['fx']);

  pushFrame('v8b_s9_lamp_off', lamp('crane_gunmetal', false), ['fx'], 1, 1);
  pushFrame('v8b_s9_lamp_red_on', lamp('livery_red', true), ['fx'], 1, 1);
  pushFrame('v8b_s9_lamp_amber_on', lamp('core_amber', true), ['fx'], 1, 1);
  pushFrame('v8b_s9_lamp_cyan_on', lamp('jets_cyan', true), ['fx'], 1, 1);
  pushFrame('v8b_s9_lamp_white_on', lamp('livery_ivory', true), ['fx'], 1, 1);

  return { items, dirSets: [], sourceImgs };
}

/**
 * Build the 64x40 S1-S6 exact tactical dossier for **The Gatekeeper** (full-width modular bastion with
 * sliding blast-wall slabs, side-trench rail carriages, iron portcullis & central piston reactor keep).
 */
export function buildGatekeeperDossier(sourceImgs: Map<string, Img>): {
  srcPng: Uint8Array;
  outPng: Uint8Array;
  audit: { uniqueColors: number; orphans: number; bossPx: number; forbiddenMagenta: number; semiAlphaPixels: number };
} {
  const W = 64, H = 40;
  const SCOPE_BASE = '#11151e';
  const GRID_COL = '#1a2030';
  const RIM_HI = '#38445a';
  const RIM_LO = '#1a2030';
  const TICK_COL = '#252c39';
  const RETICLE_RED = '#e2483a';
  const SAFE_X0 = 7, SAFE_X1 = 56, SAFE_Y0 = 5, SAFE_Y1 = 34;

  // Compose Gatekeeper arena formation on high-res 250x140 canvas directly from our NB3 plates!
  const CW = 250, CH = 140;
  const comp = new Uint8Array(CW * CH * 4);
  const blitComp = (img: Img, cx: number, cy: number) => {
    const ox = Math.round(cx - img.width / 2);
    const oy = Math.round(cy - img.height / 2);
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
      const so = (y * img.width + x) * 4;
      if (img.data[so + 3]! < 128) continue;
      const dx = ox + x, dy = oy + y;
      if (dx < 0 || dy < 0 || dx >= CW || dy >= CH) continue;
      const doff = (dy * CW + dx) * 4;
      comp[doff] = img.data[so]!; comp[doff + 1] = img.data[so + 1]!; comp[doff + 2] = img.data[so + 2]!; comp[doff + 3] = 255;
    }
  };

  // Full-width modular bastion composition:
  //  - Upper steel walkway bars connecting left/right side rail carriages to central vault
  for (let y = 42; y <= 62; y++) for (let x = 28; x <= 222; x++) {
    const doff = (y * CW + x) * 4;
    const c = hexToRgb(y < 46 || y > 58 ? '#252c39' : '#414a5a');
    comp[doff] = c[0]!; comp[doff + 1] = c[1]!; comp[doff + 2] = c[2]!; comp[doff + 3] = 255;
  }
  blitComp(sourceImgs.get('v8b_s9_portcullis_leaf_closed')!, 74, 52);
  blitComp(sourceImgs.get('v8b_s9_portcullis_leaf_closed')!, 176, 52);
  blitComp(sourceImgs.get('v8b_s9_reactor_vault')!, 125, 58);
  blitComp(sourceImgs.get('v8b_s9_piston_core_2')!, 125, 58);
  blitComp(sourceImgs.get('v8b_s9_rail_carriage')!, 28, 66);
  blitComp(sourceImgs.get('v8b_s9_rail_carriage')!, 222, 66);
  blitComp(sourceImgs.get('v8b_s9_blast_wall_slab')!, 84, 114);
  blitComp(sourceImgs.get('v8b_s9_blast_wall_slab')!, 166, 114);

  // Measure tight bounding box of composed Gatekeeper formation
  let minX = CW, maxX = 0, minY = CH, maxY = 0;
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
    if (comp[(y * CW + x) * 4 + 3]! >= 128) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  // Exact S1-S6 tactical scope background
  const colors = new Array<string>(W * H);
  const cxW = W >> 1, cyH = H >> 1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const isVignette = y <= 5 || y >= H - 6 || x <= 4 || x >= W - 5;
    let col = isVignette ? OUTLINE : SCOPE_BASE;
    if (!isVignette && ((x - cxW) % 12 === 0 || (y - cyH) % 10 === 0)) col = GRID_COL;
    if (y === cyH && (x === 3 || x === 4 || x === W - 4 || x === W - 5)) col = TICK_COL;
    colors[y * W + x] = col;
  }

  // Fit inside safe inset leaving 1px outline margin inside [7..56] x [5..34]
  const DOSSIER_BOSS_PAL = [
    '#252c39', '#414a5a', '#677284', '#a2adbb', // gunmetal bastion
    '#946d2e', '#c99c46', '#f0c020',            // brass & hazard chevron gold
    '#e0821c', '#fff0a8', '#22b4e0', '#b8f6ff', // piston core amber & spotlight/coil cyan
  ].map((h) => ({ hex: h, lab: rgbToOklab(...hexToRgb(h)) }));

  const bw = maxX - minX + 1, bh = maxY - minY + 1;
  const maxFitW = (SAFE_X1 - SAFE_X0 + 1) - 2; // 48
  const maxFitH = (SAFE_Y1 - SAFE_Y0 + 1) - 2; // 28
  const scale = Math.max(bw / maxFitW, bh / maxFitH);
  const midSrcX = (minX + maxX + 1) / 2, midSrcY = (minY + maxY + 1) / 2;
  const dstCx = (SAFE_X0 + SAFE_X1) / 2, dstCy = (SAFE_Y0 + SAFE_Y1) / 2;

  const bossMask = new Uint8Array(W * H);
  for (let y = SAFE_Y0 + 1; y <= SAFE_Y1 - 1; y++) {
    for (let x = SAFE_X0 + 1; x <= SAFE_X1 - 1; x++) {
      const sx0 = midSrcX + (x - dstCx - 0.5) * scale;
      const sy0 = midSrcY + (y - dstCy - 0.5) * scale;
      const xStart = Math.max(0, Math.floor(sx0));
      const xEnd = Math.min(CW, Math.ceil(sx0 + scale));
      const yStart = Math.max(0, Math.floor(sy0));
      const yEnd = Math.min(CH, Math.ceil(sy0 + scale));
      let r = 0, g = 0, b = 0, n = 0;
      for (let j = yStart; j < yEnd; j++) for (let k = xStart; k < xEnd; k++) {
        const p = (j * CW + k) * 4;
        if (comp[p + 3]! < 128) continue;
        r += comp[p]! ** 2; g += comp[p + 1]! ** 2; b += comp[p + 2]! ** 2; n++;
      }
      const area = Math.max(1, (xEnd - xStart) * (yEnd - yStart));
      if (n < area * 0.30) continue;
      const idx = y * W + x;
      bossMask[idx] = 1;
      const boost = (v: number) => Math.min(255, Math.sqrt(v / n) * 1.1);
      const lab = rgbToOklab(boost(r), boost(g), boost(b));
      let best = DOSSIER_BOSS_PAL[0]!.hex, bestD = Infinity;
      for (const c of DOSSIER_BOSS_PAL) {
        const d = oklabDistSq(lab, c.lab, 0.95);
        if (d < bestD) { best = c.hex; bestD = d; }
      }
      colors[idx] = best;
    }
  }

  // Crisp 1px #0b0d1a outline strictly inside SAFE box
  for (let y = SAFE_Y0 + 1; y <= SAFE_Y1 - 1; y++) for (let x = SAFE_X0 + 1; x <= SAFE_X1 - 1; x++) {
    if (!bossMask[y * W + x]) continue;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
      const nx = x + dx, ny = y + dy;
      if (nx < SAFE_X0 || nx > SAFE_X1 || ny < SAFE_Y0 || ny > SAFE_Y1) continue;
      if (!bossMask[ny * W + nx]) colors[ny * W + nx] = OUTLINE;
    }
  }

  // Crisp Gatekeeper iconographic accents inside silhouette:
  //  - Central blazing piston core emblem at (31..32, 16..18)
  //  - Twin spotlight cyan dots on foreground sliding blast-wall slabs
  //  - Crisp yellow hazard chevron ticks on foreground blast walls
  const stamp = (x: number, y: number, w: number, h: number, hx: string) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
      if (i < SAFE_X0 + 1 || i > SAFE_X1 - 1 || j < SAFE_Y0 + 1 || j > SAFE_Y1 - 1) continue;
      colors[j * W + i] = hx;
      bossMask[j * W + i] = 1;
    }
  };
  stamp(29, 15, 6, 6, OUTLINE);
  stamp(30, 16, 4, 4, '#e0821c');
  stamp(31, 17, 2, 2, '#fff0a8');
  // Twin blast-wall spotlight emitters & chevron bumper bars
  stamp(22, 27, 3, 2, '#22b4e0');
  stamp(23, 27, 2, 1, '#b8f6ff');
  stamp(39, 27, 3, 2, '#22b4e0');
  stamp(40, 27, 2, 1, '#b8f6ff');
  for (const bx of [19, 25, 35, 41]) {
    stamp(bx, 31, 4, 1, '#f0c020');
  }

  const locked = new Set([OUTLINE, SCOPE_BASE, GRID_COL, TICK_COL, RIM_HI, RETICLE_RED, '#e0821c', '#fff0a8', '#22b4e0', '#f0c020']);
  const capColors = (arr: string[], maxC: number) => {
    for (;;) {
      const counts = new Map<string, number>();
      for (const c of arr) counts.set(c, (counts.get(c) ?? 0) + 1);
      if (counts.size <= maxC) return;
      let rare = '', rareN = Infinity;
      for (const [h, n] of counts) {
        if (locked.has(h)) continue;
        if (n < rareN || (n === rareN && h < rare)) { rare = h; rareN = n; }
      }
      if (!rare) return;
      const rLab = rgbToOklab(...hexToRgb(rare));
      let best = OUTLINE, bestD = Infinity;
      for (const h of counts.keys()) {
        if (h === rare) continue;
        const d = oklabDistSq(rLab, rgbToOklab(...hexToRgb(h)), 1.0);
        if (d < bestD || (d === bestD && h < best)) { best = h; bestD = d; }
      }
      for (let i = 0; i < arr.length; i++) if (arr[i] === rare) arr[i] = best;
    }
  };
  const scrubDossierOrphans = (arr: string[], prot: Uint8Array) => {
    for (let pass = 0; pass < 12; pass++) {
      let changed = 0;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (prot[i]) continue;
        const c = arr[i]!;
        const nbs: number[] = [];
        if (x > 0) nbs.push(i - 1);
        if (x < W - 1) nbs.push(i + 1);
        if (y > 0) nbs.push(i - W);
        if (y < H - 1) nbs.push(i + W);
        if (nbs.some((j) => arr[j] === c)) continue;
        const votes = new Map<string, number>();
        for (const j of nbs) votes.set(arr[j]!, (votes.get(arr[j]!) ?? 0) + 1);
        let best = c, bestN = -1;
        for (const [k, v] of votes) {
          if (v > bestN || (v === bestN && k < best)) { best = k; bestN = v; }
        }
        if (best !== c) { arr[i] = best; changed++; }
      }
      if (!changed) break;
    }
  };

  const consolidateIslands = (arr: string[], bgSet: Set<string>, protSet: Set<string>, maxArea = 3, passes = 4) => {
    for (let pass = 0; pass < passes; pass++) {
      const vis = new Uint8Array(W * H);
      let changed = 0;
      for (let start = 0; start < W * H; start++) {
        if (vis[start]) continue;
        const c = arr[start]!;
        const comp: number[] = [start];
        vis[start] = 1;
        for (let h = 0; h < comp.length; h++) {
          const i = comp[h]!;
          const x = i % W, y = (i - x) / W;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            const ni = ny * W + nx;
            if (!vis[ni] && arr[ni] === c) { vis[ni] = 1; comp.push(ni); }
          }
        }
        if (comp.length > maxArea || protSet.has(c)) continue;
        const nbrs = new Map<string, number>();
        const allNbrs = new Map<string, number>();
        for (const i of comp) {
          const x = i % W, y = (i - x) / W;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            const nh = arr[ny * W + nx]!;
            if (nh === c) continue;
            allNbrs.set(nh, (allNbrs.get(nh) ?? 0) + 1);
            if (!bgSet.has(nh)) nbrs.set(nh, (nbrs.get(nh) ?? 0) + 1);
          }
        }
        const pool = nbrs.size > 0 ? nbrs : allNbrs;
        if (pool.size === 0) continue;
        let best = c, bestN = -1;
        for (const [nh, cnt] of pool) {
          if (cnt > bestN || (cnt === bestN && nh < best)) { best = nh; bestN = cnt; }
        }
        if (best !== c) {
          for (const i of comp) arr[i] = best;
          changed++;
        }
      }
      if (changed === 0) break;
    }
  };

  capColors(colors, 14);
  const dossierBgSet = new Set([OUTLINE, SCOPE_BASE, GRID_COL, TICK_COL]);
  const dossierProtSet = new Set([...dossierBgSet, '#e0821c', '#fff0a8', '#22b4e0', '#b8f6ff', '#f0c020']);
  consolidateIslands(colors, dossierBgSet, dossierProtSet, 3, 4);
  const bgProt = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (x < SAFE_X0 || x > SAFE_X1 || y < SAFE_Y0 || y > SAFE_Y1) bgProt[y * W + x] = 1;
  }
  scrubDossierOrphans(colors, bgProt);
  const srcColors = colors.slice();

  // Apply exact S1-S6 frame + crimson targeting L-brackets
  const outColors = srcColors.slice();
  const frameProt = new Uint8Array(W * H);
  const putF = (x: number, y: number, col: string) => {
    const i = y * W + x;
    outColors[i] = col;
    frameProt[i] = 1;
  };
  for (let x = 0; x < W; x++) { putF(x, 0, OUTLINE); putF(x, H - 1, OUTLINE); }
  for (let y = 0; y < H; y++) { putF(0, y, OUTLINE); putF(W - 1, y, OUTLINE); }
  for (let x = 1; x < W - 1; x++) { putF(x, 1, RIM_HI); putF(x, H - 2, RIM_LO); }
  for (let y = 1; y < H - 1; y++) { putF(1, y, RIM_HI); putF(W - 2, y, RIM_LO); }
  const brackets = [
    [[3, 3], [4, 3], [5, 3], [6, 3], [3, 4], [3, 5]],
    [[W - 4, 3], [W - 5, 3], [W - 6, 3], [W - 7, 3], [W - 4, 4], [W - 4, 5]],
    [[3, H - 4], [4, H - 4], [5, H - 4], [6, H - 4], [3, H - 5], [3, H - 6]],
    [[W - 4, H - 4], [W - 5, H - 4], [W - 6, H - 4], [W - 7, H - 4], [W - 4, H - 5], [W - 4, H - 6]],
  ] as const;
  for (const pts of brackets) for (const [bx, by] of pts) putF(bx, by, RETICLE_RED);

  capColors(outColors, 16);
  scrubDossierOrphans(outColors, frameProt);

  const toImg = (arr: readonly string[]): Img => {
    const d = new Uint8Array(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      const rgb = hexToRgb(arr[i]!);
      d[i * 4] = rgb[0]!; d[i * 4 + 1] = rgb[1]!; d[i * 4 + 2] = rgb[2]!; d[i * 4 + 3] = 255;
    }
    return { width: W, height: H, data: d };
  };
  const srcImg = toImg(srcColors);
  const outImg = toImg(outColors);
  const bgCols = new Set([OUTLINE, SCOPE_BASE, GRID_COL, TICK_COL, RIM_HI, RETICLE_RED]);
  let bossPx = 0;
  for (let y = 2; y <= H - 3; y++) for (let x = 2; x <= W - 3; x++) {
    const c = outColors[y * W + x]!;
    if (!bgCols.has(c)) {
      if (x < SAFE_X0 || x > SAFE_X1 || y < SAFE_Y0 || y > SAFE_Y1) {
        throw new Error(`Gatekeeper dossier pixel (${x},${y}) violates safe inset [7..56]x[5..34]`);
      }
      bossPx++;
    }
  }
  const aOut = auditAsset(outImg);
  if (aOut.uniqueColors > 16 || aOut.orphans > 0 || aOut.forbiddenMagenta > 0 || aOut.semiAlphaPixels > 0 || bossPx <= 400) {
    throw new Error(`Gatekeeper dossier failed audit: ${JSON.stringify({ ...aOut, bossPx })}`);
  }
  return {
    srcPng: encodePng(srcImg),
    outPng: encodePng(outImg),
    audit: {
      uniqueColors: aOut.uniqueColors,
      orphans: aOut.orphans,
      bossPx,
      forbiddenMagenta: aOut.forbiddenMagenta,
      semiAlphaPixels: aOut.semiAlphaPixels,
    },
  };
}

export function writeGatekeeperQa(sheet: Img, dossierImg: Img): void {
  mkdirSync(QA_DIR, { recursive: true });
  const up = scaleNearest(sheet, 2);
  const bg = new Uint8Array(up.width * up.height * 4);
  for (let y = 0; y < up.height; y++) for (let x = 0; x < up.width; x++) {
    const o = (y * up.width + x) * 4;
    if (up.data[o + 3] === 255) {
      bg[o] = up.data[o]!; bg[o + 1] = up.data[o + 1]!; bg[o + 2] = up.data[o + 2]!; bg[o + 3] = 255;
    } else {
      const c = (((x >> 4) ^ (y >> 4)) & 1) ? [30, 36, 48] : [22, 27, 38];
      bg[o] = c[0]!; bg[o + 1] = c[1]!; bg[o + 2] = c[2]!; bg[o + 3] = 255;
    }
  }
  writeFileSync(join(QA_DIR, 'core_s9_boss_2x.png'), encodePng({ width: up.width, height: up.height, data: bg }));
  writeFileSync(join(QA_DIR, 'dossier_s9_4x.png'), encodePng(scaleNearest(dossierImg, 4)));
}

export function auditGatekeeperItems(items: readonly BuildItem[]): {
  count: number;
  machineColors: number;
  maxBigColors: number;
  maxPartColors: number;
  dmgPx: [number, number, number];
  wreckLiveryFrac: number;
  totalOrphans: number;
  totalSemi: number;
  totalMagenta: number;
} {
  const machine = new Set<string>();
  let maxBig = 0, maxPart = 0, totalOrphans = 0, totalSemi = 0, totalMagenta = 0;
  const dmgPx: [number, number, number] = [0, 0, 0];
  const liveryCols = new Set<string>([
    ...(UNITS.crane_gunmetal as string[]),
    ...(UNITS.crane_plate as string[]),
    ...(UNITS.citadel_iron as string[]),
    ...(UNITS.brass_bronze as string[]),
    ...(UNITS.livery_ochre as string[]),
  ].map((c) => c.toLowerCase()));
  let wreckLiveryFrac = 0;

  for (const it of items) {
    const img: Img = { width: it.frame.w, height: it.frame.h, data: it.frame.rgba };
    const a = auditAsset(img);
    const big = it.tags.some((t) => ['hull', 'hulk', 'scar', 'piece'].includes(t));
    if (a.opaquePixels === 0) throw new Error(`${it.id}: empty`);
    if (a.semiAlphaPixels > 0) throw new Error(`${it.id}: semiAlpha=${a.semiAlphaPixels}`);
    if (a.forbiddenMagenta > 0) throw new Error(`${it.id}: magenta=${a.forbiddenMagenta}`);
    if (a.orphans > 0) throw new Error(`${it.id}: orphans=${a.orphans}`);
    if (a.uniqueColors > (big ? 24 : 16)) throw new Error(`${it.id}: colors=${a.uniqueColors} > ${big ? 24 : 16}`);
    for (const c of a.colors) {
      if (!ALLOWED_UNITS.has(c.toLowerCase())) throw new Error(`${it.id}: off-palette ${c}`);
    }
    if (!it.tags.some((t) => ['fx', 'hulk', 'piece', 'scar', 'shadow'].includes(t))) {
      for (const c of a.colors) machine.add(c.toLowerCase());
    }
    if (big) maxBig = Math.max(maxBig, a.uniqueColors);
    else maxPart = Math.max(maxPart, a.uniqueColors);
    totalOrphans += a.orphans;
    totalSemi += a.semiAlphaPixels;
    totalMagenta += a.forbiddenMagenta;

    if (it.id === 'v8b_s9_dmg_1') dmgPx[0] = a.opaquePixels;
    if (it.id === 'v8b_s9_dmg_2') dmgPx[1] = a.opaquePixels;
    if (it.id === 'v8b_s9_dmg_3') dmgPx[2] = a.opaquePixels;
    if (it.id === 'v8b_s9_wreck') {
      let liv = 0, op = 0;
      for (let i = 0; i < img.width * img.height; i++) {
        const o = i * 4;
        if (img.data[o + 3]! < 128) continue;
        op++;
        if (liveryCols.has(rgbToHex(img.data[o]!, img.data[o + 1]!, img.data[o + 2]!))) liv++;
      }
      wreckLiveryFrac = op ? liv / op : 0;
    }
  }
  if (machine.size > 32) throw new Error(`Gatekeeper machine palette ${machine.size} > 32`);
  if (!(dmgPx[0] > 200 && dmgPx[1] > dmgPx[0] && dmgPx[2] > dmgPx[1] && dmgPx[2] >= 450)) {
    throw new Error(`Gatekeeper dmg tiers invalid: ${JSON.stringify(dmgPx)}`);
  }
  if (wreckLiveryFrac < 0.35) throw new Error(`Gatekeeper wreck livery ${wreckLiveryFrac.toFixed(3)} < 0.35`);

  return {
    count: items.length,
    machineColors: machine.size,
    maxBigColors: maxBig,
    maxPartColors: maxPart,
    dmgPx,
    wreckLiveryFrac: Number(wreckLiveryFrac.toFixed(4)),
    totalOrphans,
    totalSemi,
    totalMagenta,
  };
}
