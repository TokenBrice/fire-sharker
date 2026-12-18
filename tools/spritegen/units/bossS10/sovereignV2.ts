// Core Sector 10 Final Boss — CRIMSON SOVEREIGN V2 (3-Form Transforming Finale, Lane 1D).
// Self-contained NB3 + Track L plate builder (DOES NOT edit bossS7/*):
//   - Form 1 (600 px Scrolling Stratosphere Dreadnought): 3 modular NB3 deck sections
//     (`dread_bow`, `dread_mid`, `dread_stern`, 220x200 each), angular crimson/gunmetal
//     broadside turrets (`btur_d00..d15`, `broadside_lance_live`), `bridge_tower_live`,
//     `nacelle_pod_live`, wrecks, and NB3 diff-scar `dmg_1..3`
//   - Form 2 (Aegis Core + 6 Orbiting Royal Prism Satellites): `aegis_core_shell_0..2` (92x88)
//     + `aegis_core_dmg_1..3` + `aegis_core_wreck`, `prism_sat_0..3` (28x28) + `_wreck`,
//     and falling carapace debris `piece_shell_0..3`
//   - Form 3 (Crimson Sovereign Ace — Rival Mech): `ace_d00..d07` (8-dir 44x48),
//     `ace_b0`/`bm1`/`bp1`, `ace_dash`, `ace_slash_0..2` (96x56 120° plasma wing-blade arc),
//     `ace_wreck`, and tumbling imperial crown `piece_crown_0..3`
//   - Living-rig VFX: 6-frame `smoke_0..5`, `soot_0..5`, `bigsoot_0..5`, `fire_0..5`,
//     `overdrive_veins_0..2`, `blaze_0..3`, `thruster_0..3`, `afterburner_0..3`, `trail_0..3`,
//     `cloud_0..3`, `scorch_0..1`, `debris_0..3`, `spark_0..2`, `lamp_*`, `glow_*`, `heat`, `corona`.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkSpriteSheet, encodePng, pngPixelsEqual, readPng, scaleNearest, writePng } from '../../../gfx/png.mjs';
import { BOSS_PL_SRC_DIR, composePlDossierSource } from '../../../uiart/build_r2_presentation.mjs';
import {
  buildPaletteEntries,
  countOrphanPixels,
  hexToRgb,
  loadPaletteFile,
  oklabDistSq,
  rgbToHex,
  rgbToOklab,
} from '../../../artgen/clean.mjs';
import {
  auditAsset,
  chromaSalientSnap,
  cropRect,
  cropToAlpha,
  decodeImageAny,
  eliminateAllOrphans,
  floodKeyBackground,
  NB3_RAW_ROOT,
  REPO_ROOT,
} from '../../../artgen/nb3.mjs';
import { packSheet, type BuildItem } from '../../buildCoreS1Boss.ts';
import { rotY, rotZ } from '../../mesh.ts';
import { render, silhouette, type Frame, type RenderSpec } from '../../render.ts';
import { blank, setPx } from '../bossS6/lib.ts';
import {
  colorGlow,
  debris,
  finish,
  fire,
  glow,
  lamp,
  renderChunk,
  scorch,
  smoke,
  soot,
  spark,
} from '../bossS7/damage.ts';
import {
  armor,
  battery,
  brokenSocket,
  direction,
  gold,
  heat,
  ice,
  leaf,
  mat,
  mirrorOutline,
  reactor,
  sbox,
  sides,
  spec,
  type Livery,
  type Mesh,
} from '../bossS7/metalwork.ts';

export const PACK_DIR = resolve(REPO_ROOT, 'assets/sprites/core-s10-boss');
export const NB3_SRC_DIR = join(PACK_DIR, 'nb3_sources');
export const RAW_BOSS_DIR = join(NB3_RAW_ROOT, 'core-s10', 'boss');
export const PREVIEW_DIR = join(NB3_RAW_ROOT, 'core-s10', 'previews');
export const DOSSIER_PATH = resolve(REPO_ROOT, 'assets/ui/bosses/dossier_boss_s10_crimson_sovereign.png');
export const DOSSIER_SRC_PATH = resolve(REPO_ROOT, 'assets/ui/bosses/sources/dossier_boss_s10_crimson_sovereign.png');

const UNITS = loadPaletteFile(join(REPO_ROOT, 'assets/palettes/units.json'));
const OUTLINE = UNITS.shared.outline.toLowerCase(); // #0b0d1a
const ALLOWED_UNITS = new Set<string>([OUTLINE]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) for (const c of v as string[]) ALLOWED_UNITS.add(c.toLowerCase());
}

// Curated <= 24-color palettes strictly within a unified 30-color Crimson Sovereign machine palette
// (every hex verified inside assets/palettes/units.json, 0 magenta, 5-path CVD safe).
const PAL_HULL_22 = [
  '#0b0d1a',
  '#0a0d14', '#181d28', '#2b3242', '#525d70', '#b4bfce', // citadel_iron
  '#0e0f1c', '#262844', '#474b72',                       // aegis_obsidian
  '#414a5a', '#677284',                                  // crane_gunmetal
  '#3a0a12', '#7a1420', '#b8202a', '#e2483a', '#ff8a5a', // livery_red
  '#2b2012', '#5c431e', '#946d2e', '#c99c46', '#f2d482', // brass_bronze
  '#e0821c',                                             // core_amber mid
];

const PAL_DMG_18 = [
  '#0b0d1a',
  '#0a0d14', '#181d28', '#2b3242', '#525d70', '#b4bfce', // charred iron & peeled lip
  '#3a0a12', '#7a1420', '#b8202a', '#e2483a',            // cracked crimson
  '#2b2012', '#5c431e', '#946d2e',                       // scorched brass
  '#380e08', '#73200c', '#b84410', '#e0821c', '#fff0a8', // glowing internal reactor fissures
];

const PAL_AEGIS_16 = [
  '#0b0d1a',
  '#0e0f1c', '#262844', '#474b72',                       // aegis_obsidian
  '#181d28', '#525d70',                                  // citadel_iron
  '#3a0a12', '#7a1420', '#b8202a', '#e2483a',            // crimson carapace
  '#5c431e', '#946d2e', '#c99c46', '#f2d482',            // gilded petal ribs
  '#e0821c', '#fff0a8',                                  // blazing solar core
];

const PAL_PART_16 = [
  '#0b0d1a',
  '#0a0d14', '#181d28', '#2b3242', '#525d70', '#b4bfce', // iron/steel
  '#3a0a12', '#7a1420', '#b8202a', '#e2483a',            // imperial crimson
  '#5c431e', '#946d2e', '#c99c46', '#f2d482',            // brass trim
  '#1f5a8a', '#58a8d8',                                  // cyan bridge glass
];

const PAL_PRISM_15 = [
  '#0b0d1a',
  '#0e0f1c', '#262844', '#474b72',                       // obsidian prongs
  '#3a0a12', '#7a1420', '#b8202a', '#e2483a',            // crimson crystal cage
  '#5c431e', '#946d2e', '#c99c46', '#f2d482',            // brass facets
  '#b84410', '#e0821c', '#fff0a8',                       // glowing amber core
];

const PAL_ACE_16 = [
  '#0b0d1a',
  '#0e0f1c', '#262844', '#474b72', '#677284',            // obsidian & gunmetal thrusters
  '#3a0a12', '#7a1420', '#b8202a', '#e2483a', '#ff8a5a', // imperial crimson armor
  '#946d2e', '#c99c46', '#f2d482',                       // crowned gold crest
  '#fafaf4',                                             // white-gold wing-blade edge
  '#1f5a8a', '#58a8d8',                                  // cyan optics
];

const PAL_WRECK_16 = [
  '#0b0d1a',
  '#0a0d14', '#181d28', '#2b3242', '#525d70', '#b4bfce', // charred iron
  '#0e0f1c', '#262844', '#474b72',                       // scorched obsidian
  '#3a0a12', '#7a1420', '#b8202a',                       // retained crimson livery (>=35%)
  '#2b2012', '#5c431e', '#946d2e',                       // tarnished brass
  '#b84410',                                             // ember crack
];

for (const [name, list] of Object.entries({
  PAL_HULL_22, PAL_DMG_18, PAL_AEGIS_16, PAL_PART_16, PAL_PRISM_15, PAL_ACE_16, PAL_WRECK_16,
})) {
  for (const c of list) {
    if (!ALLOWED_UNITS.has(c.toLowerCase())) throw new Error(`${name} has off-palette color ${c}`);
  }
}

interface RgbaImg {
  width: number;
  height: number;
  data: Uint8Array;
}

const toFrame = (img: RgbaImg): Frame => ({ w: img.width, h: img.height, rgba: img.data });
const luma601 = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

/** Strictly eliminate 100% of 4-connected AND 8-connected orphans (breaks 2-cycle swap oscillations via in-place Gauss-Seidel). */
function cleanZeroOrphans(img: RgbaImg): RgbaImg {
  let cur: RgbaImg = eliminateAllOrphans(img, { maxPasses: 16 });
  const ORTHO: readonly (readonly [number, number])[] = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const DIRS8: readonly (readonly [number, number])[] = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
  for (let pass = 0; pass < 16; pass++) {
    const { width: w, height: h } = cur;
    const data = cur.data.slice();
    let changed = 0;
    const keyAt = (x: number, y: number): number => {
      if (x < 0 || y < 0 || x >= w || y >= h) return -1;
      const o = (y * w + x) * 4;
      return data[o + 3]! < 128 ? -1 : ((data[o]! << 16) | (data[o + 1]! << 8) | data[o + 2]!);
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const c = keyAt(x, y);
        if (c < 0) continue;
        let same4 = false, op4 = 0, same8 = false;
        const counts4 = new Map<number, number>();
        const counts8 = new Map<number, number>();
        for (const [dx, dy] of ORTHO) {
          const nc = keyAt(x + dx, y + dy);
          if (nc < 0) continue;
          op4++;
          if (nc === c) same4 = true;
          counts4.set(nc, (counts4.get(nc) ?? 0) + 1);
        }
        for (const [dx, dy] of DIRS8) {
          const nc = keyAt(x + dx, y + dy);
          if (nc < 0) continue;
          if (nc === c) same8 = true;
          counts8.set(nc, (counts8.get(nc) ?? 0) + 1);
        }
        if ((same4 || op4 === 0) && same8) continue;
        const o = (y * w + x) * 4;
        const pool = counts4.size > 0 ? counts4 : counts8;
        if (pool.size === 0) {
          data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 0;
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
    cur = { width: w, height: h, data };
    if (changed === 0 && countOrphanPixels(cur) === 0) break;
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

function buildToneMap(entries: ReturnType<typeof buildPaletteEntries>, step: -1 | 1) {
  const map = new Map<string, readonly [number, number, number]>();
  for (const e of entries) {
    if (e.hex === OUTLINE) { map.set(e.hex, e.rgb); continue; }
    const eLum = luma601(e.rgb[0], e.rgb[1], e.rgb[2]);
    let best: readonly [number, number, number] = e.rgb;
    let bestScore = Infinity;
    for (const cand of entries) {
      if (cand.hex === e.hex || cand.hex === OUTLINE) continue;
      const cLum = luma601(cand.rgb[0], cand.rgb[1], cand.rgb[2]);
      const dLum = cLum - eLum;
      if (step < 0 && (dLum >= -8 || dLum < -95)) continue;
      if (step > 0 && (dLum <= 8 || dLum > 95)) continue;
      const da = cand.lab[1] - e.lab[1];
      const db = cand.lab[2] - e.lab[2];
      const score = Math.hypot(da, db) * 3.0 + Math.abs(Math.abs(dLum) - 34) * 0.008;
      if (score < bestScore) { bestScore = score; best = cand.rgb; }
    }
    map.set(e.hex, best);
  }
  return map;
}

function applySelectiveOutline(img: RgbaImg, entries: ReturnType<typeof buildPaletteEntries>, isWreck = false): RgbaImg {
  const { width: w, height: h, data } = img;
  const out = data.slice();
  const [or, og, ob] = hexToRgb(OUTLINE);
  const brighter = buildToneMap(entries, 1);
  const isOn = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3]! >= 128;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isOn(x, y)) continue;
      const o = (y * w + x) * 4;
      const openNW = !isOn(x - 1, y) || !isOn(x, y - 1);
      const openSE = !isOn(x + 1, y) || !isOn(x, y + 1);
      if (openSE && !openNW) {
        out[o] = or; out[o + 1] = og; out[o + 2] = ob; out[o + 3] = 255;
      } else if (openSE && openNW && (x >= w / 2 || y >= h / 2)) {
        out[o] = or; out[o + 1] = og; out[o + 2] = ob; out[o + 3] = 255;
      } else if (openNW && !openSE && !isWreck) {
        const hx = rgbToHex(out[o]!, out[o + 1]!, out[o + 2]!);
        if (hx === OUTLINE || luma601(out[o]!, out[o + 1]!, out[o + 2]!) < 42) {
          const ix = isOn(x + 1, y) ? x + 1 : x;
          const iy = isOn(x, y + 1) ? y + 1 : y;
          const io = (iy * w + ix) * 4;
          const inhx = rgbToHex(data[io]!, data[io + 1]!, data[io + 2]!);
          const rgb = inhx !== OUTLINE ? (brighter.get(inhx) ?? [data[io]!, data[io + 1]!, data[io + 2]!]) : brighter.get(hx);
          if (rgb && rgbToHex(rgb[0], rgb[1], rgb[2]) !== OUTLINE) {
            out[o] = rgb[0]; out[o + 1] = rgb[1]; out[o + 2] = rgb[2]; out[o + 3] = 255;
          }
        }
      }
    }
  }
  return { width: w, height: h, data: out };
}

function symmetrizePlate(img: RgbaImg, entries: ReturnType<typeof buildPaletteEntries>): RgbaImg {
  const { width: w, height: h, data } = img;
  const out = data.slice();
  const darker = buildToneMap(entries, -1);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < Math.floor(w / 2); x++) {
      const rx = w - 1 - x;
      const li = (y * w + x) * 4;
      const ri = (y * w + rx) * 4;
      const lOn = out[li + 3]! >= 128;
      const rOn = out[ri + 3]! >= 128;
      if (lOn && !rOn) {
        const hx = rgbToHex(out[li]!, out[li + 1]!, out[li + 2]!);
        const rgb = darker.get(hx) ?? [out[li]!, out[li + 1]!, out[li + 2]!];
        out[ri] = rgb[0]; out[ri + 1] = rgb[1]; out[ri + 2] = rgb[2]; out[ri + 3] = 255;
      } else if (rOn && !lOn) {
        out[li] = out[ri]!; out[li + 1] = out[ri + 1]!; out[li + 2] = out[ri + 2]!; out[li + 3] = 255;
      }
    }
  }
  return { width: w, height: h, data: out };
}

function snapFitPlate(
  raw: RgbaImg,
  targetW: number,
  targetH: number,
  paletteHexes: readonly string[],
  opts: {
    marginX?: number;
    marginY?: number;
    stretchFill?: boolean;
    lWeight?: number;
    chromaWeight?: number;
    saliencyChroma?: number;
    symmetrize?: boolean;
    flushTop?: boolean;
    flushBottom?: boolean;
  } = {},
): RgbaImg {
  const {
    marginX = 1,
    marginY = 1,
    stretchFill = false,
    lWeight = 1.12,
    chromaWeight = 1.55,
    saliencyChroma = 54,
    symmetrize = true,
    flushTop = false,
    flushBottom = false,
  } = opts;
  const keyed = keyChromaGreen(raw);
  const cropped: RgbaImg = cropToAlpha(keyed, { alphaThreshold: 128, pad: 0 });
  const entries = buildPaletteEntries(paletteHexes);
  const availW = targetW - marginX * 2;
  const availH = targetH - (flushTop ? 0 : marginY) - (flushBottom ? 0 : marginY);
  let fitW: number, fitH: number;
  if (stretchFill) {
    fitW = availW;
    fitH = availH;
  } else {
    const sc = Math.min(availW / cropped.width, availH / cropped.height);
    fitW = Math.max(4, Math.min(availW, Math.round(cropped.width * sc)));
    fitH = Math.max(4, Math.min(availH, Math.round(cropped.height * sc)));
  }
  const snapped: RgbaImg = chromaSalientSnap(cropped, fitW, fitH, entries, {
    lWeight,
    chromaWeight,
    saliencyChroma,
    saliencyLuma: 215,
    saliencyFrac: 0.2,
    alphaCoverage: 0.42,
    zeroOrphans: false,
  });
  const out = new Uint8Array(targetW * targetH * 4);
  const ox = Math.floor((targetW - fitW) / 2);
  const oy = flushTop ? 0 : flushBottom ? targetH - fitH : Math.floor((targetH - fitH) / 2);
  for (let y = 0; y < fitH; y++) {
    for (let x = 0; x < fitW; x++) {
      const si = (y * fitW + x) * 4;
      if (snapped.data[si + 3]! < 128) continue;
      const di = ((oy + y) * targetW + (ox + x)) * 4;
      out[di] = snapped.data[si]!;
      out[di + 1] = snapped.data[si + 1]!;
      out[di + 2] = snapped.data[si + 2]!;
      out[di + 3] = 255;
    }
  }
  let res: RgbaImg = { width: targetW, height: targetH, data: out };
  if (symmetrize) res = symmetrizePlate(res, entries);
  res = applySelectiveOutline(res, entries);
  return cleanZeroOrphans(res);
}

/** Extract surgical NB3 diff-scar tiers (`dmg_1..3`) strictly inside a hull silhouette from a damaged NB3 plate. */
function buildDiffScarsFromNb3(
  cleanHull: RgbaImg,
  damagedRaw: RgbaImg,
  seedOffset = 0,
): [RgbaImg, RgbaImg, RgbaImg] {
  const { width: w, height: h } = cleanHull;
  const keyedDmg = keyChromaGreen(damagedRaw);
  const croppedDmg: RgbaImg = cropToAlpha(keyedDmg, { alphaThreshold: 128, pad: 0 });
  const dmgEntries = buildPaletteEntries(PAL_DMG_18);
  const dmgSnapped: RgbaImg = chromaSalientSnap(croppedDmg, w, h, dmgEntries, {
    lWeight: 1.05,
    chromaWeight: 1.65,
    saliencyChroma: 42,
    alphaCoverage: 0.05,
    zeroOrphans: false,
  });

  // Identify battle-damage pixels in `dmgSnapped` (dark blown-out craters, hot amber fissures, peeled steel lips)
  // that differ strongly from `cleanHull` and sit >= 2px inside the hull silhouette.
  const isInside = (x: number, y: number) => {
    if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) return false;
    return (
      cleanHull.data[(y * w + x) * 4 + 3]! >= 128 &&
      cleanHull.data[((y - 2) * w + x) * 4 + 3]! >= 128 &&
      cleanHull.data[((y + 2) * w + x) * 4 + 3]! >= 128 &&
      cleanHull.data[(y * w + x - 2) * 4 + 3]! >= 128 &&
      cleanHull.data[(y * w + x + 2) * 4 + 3]! >= 128
    );
  };

  // Spatial damage zones so tier 1 < tier 2 < tier 3 accumulate cleanly across distinct hull bays
  const scarZones: readonly [number, number, number, 1 | 2 | 3][] = [
    [w * 0.28, h * 0.28, Math.min(w, h) * 0.14, 1],
    [w * 0.72, h * 0.66, Math.min(w, h) * 0.14, 1],
    [w * 0.68, h * 0.26, Math.min(w, h) * 0.16, 2],
    [w * 0.32, h * 0.68, Math.min(w, h) * 0.16, 2],
    [w * 0.50, h * 0.50, Math.min(w, h) * 0.20, 3],
    [w * 0.50, h * 0.18, Math.min(w, h) * 0.16, 3],
    [w * 0.50, h * 0.80, Math.min(w, h) * 0.16, 3],
  ];

  const cIron0 = hexToRgb('#0a0d14');
  const cIron1 = hexToRgb('#181d28');
  const cIronHi = hexToRgb('#b4bfce');
  const cHot0 = hexToRgb('#b84410');
  const cHot1 = hexToRgb('#e0821c');
  const cHot2 = hexToRgb('#fff0a8');

  const h01 = (x: number, y: number, s: number) => {
    let n = Math.imul(x * 374761393 + y * 668265263 + s * 1442695041, 1274126177);
    n ^= n >>> 13;
    return (n >>> 0) / 4294967296;
  };

  const tiers: RgbaImg[] = [];
  for (const tier of [1, 2, 3] as const) {
    const out = new Uint8Array(w * h * 4);
    for (let y = 2; y < h - 2; y++) {
      for (let x = 2; x < w - 2; x++) {
        if (!isInside(x, y)) continue;
        let inZone = false;
        let zoneDistNorm = 2;
        for (let zi = 0; zi < scarZones.length; zi++) {
          const [zx, zy, zr, zt] = scarZones[zi]!;
          if (zt > tier) continue;
          const dx = x - zx, dy = y - zy;
          const ang = Math.atan2(dy, dx);
          const sec = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 7) % 7;
          const jag = 0.72 + 0.56 * h01(sec + zi * 13, tier + seedOffset, 91);
          const dn = Math.hypot(dx, dy) / (zr * jag);
          if (dn < zoneDistNorm) zoneDistNorm = dn;
          if (dn < 1.0) inZone = true;
        }
        if (!inZone) continue;

        const o = (y * w + x) * 4;
        const dr = dmgSnapped.data[o]!, dg = dmgSnapped.data[o + 1]!, db = dmgSnapped.data[o + 2]!;
        const dmgLum = luma601(dr, dg, db);
        const isDmgHot = dr > 170 && dg > 85 && db < 100;
        const isDmgDark = dmgLum < 46;
        const isPeeledSteel = dmgLum > 145 && Math.abs(dr - db) < 35;

        if (zoneDistNorm < 0.85 && (isDmgDark || isDmgHot || isPeeledSteel)) {
          out[o] = dr; out[o + 1] = dg; out[o + 2] = db; out[o + 3] = 255;
        } else if (zoneDistNorm < 0.52) {
          // Expose torn internal iron & glowing reactor core at center of deeper craters
          const col = zoneDistNorm < 0.24 && tier >= 2 ? (zoneDistNorm < 0.12 ? cHot2 : cHot1)
            : zoneDistNorm < 0.36 ? cHot0
            : (x + y) % 3 === 0 ? cIron1 : cIron0;
          out[o] = col[0]; out[o + 1] = col[1]; out[o + 2] = col[2]; out[o + 3] = 255;
        } else if (zoneDistNorm > 0.72 && zoneDistNorm < 0.88 && (x + y) % 2 === 0) {
          // Jagged peeled bright steel lip on NW rim, dark soot on SE rim
          const col = ((x - w / 2) + (y - h / 2)) < 0 ? cIronHi : cIron0;
          out[o] = col[0]; out[o + 1] = col[1]; out[o + 2] = col[2]; out[o + 3] = 255;
        }
      }
    }
    tiers.push(cleanZeroOrphans({ width: w, height: h, data: out }));
  }
  return [tiers[0]!, tiers[1]!, tiers[2]!];
}

/** Build livery-preserving fractured wreck (>= 35% crimson/obsidian/brass retained) from intact sprite. */
function makeBossWreck(liveImg: RgbaImg, seed = 42, splitGap = false): RgbaImg {
  const { width: w, height: h, data } = liveImg;
  const entries = buildPaletteEntries(PAL_WRECK_16);
  const out = new Uint8Array(w * h * 4);
  const cx = w / 2, cy = h / 2;
  const c0 = hexToRgb('#0a0d14');
  const c1 = hexToRgb('#181d28');
  const cHot = hexToRgb('#b84410');

  const h2 = (x: number, y: number) => {
    let n = Math.imul(x * 374761393 + y * 668265263 + seed * 1442695041, 1274126177);
    n ^= n >>> 13;
    return (n >>> 0) / 4294967296;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Jagged organic diagonal fracture split (slope = +0.52) for boss breakup hulk
      const wobble = (Math.sin((x + y) * 0.19 + seed) * 2.4) + (h2(x >> 2, y >> 2) - 0.5) * 4.5;
      const diag = (x - cx) * 0.52 - (y - cy) + wobble;
      let sx = x, sy = y;
      if (splitGap) {
        if (Math.abs(diag) < 2.2) continue;
        const side = diag > 0 ? 1 : -1;
        sx = Math.round(x - side * 2);
        sy = Math.round(y + side * 1);
      }
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
      const si = (sy * w + sx) * 4;
      if (data[si + 3]! < 128) continue;

      const di = (y * w + x) * 4;
      const distC = Math.hypot(x - cx, y - cy);
      const ang = Math.atan2(y - cy, x - cx);
      const sec = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 7) % 7;
      const blastR = Math.min(w, h) * 0.17 * (0.65 + 0.6 * h2(sec, seed));
      if (distC < blastR) {
        const col = distC < blastR * 0.35 ? cHot : distC < blastR * 0.7 ? c0 : c1;
        out[di] = col[0]; out[di + 1] = col[1]; out[di + 2] = col[2]; out[di + 3] = 255;
        continue;
      }
      if (splitGap && Math.abs(diag) < 5.0) {
        const col = Math.abs(diag) < 3.4 ? cHot : c0;
        out[di] = col[0]; out[di + 1] = col[1]; out[di + 2] = col[2]; out[di + 3] = 255;
        continue;
      }
      // Darken moderately (62%) so crimson/obsidian/brass livery stays clearly identifiable (>= 35% livery!)
      const r = Math.round(data[si]! * 0.62);
      const g = Math.round(data[si + 1]! * 0.58);
      const b = Math.round(data[si + 2]! * 0.64);
      const lab = rgbToOklab(r, g, b);
      let best = entries[0]!;
      let bestD = Infinity;
      for (const e of entries) {
        const d = oklabDistSq(lab, e.lab, 1.15);
        if (d < bestD) { bestD = d; best = e; }
      }
      out[di] = best.rgb[0]; out[di + 1] = best.rgb[1]; out[di + 2] = best.rgb[2]; out[di + 3] = 255;
    }
  }
  return cleanZeroOrphans(applySelectiveOutline({ width: w, height: h, data: out }, entries, true));
}

/** Build Form 2 Aegis Core peeling shell tiers (`shell_0` intact, `shell_1` cracked open, `shell_2` exposed solar core). */
function buildAegisCorePeelTiers(shell0: RgbaImg): [RgbaImg, RgbaImg, RgbaImg] {
  const { width: w, height: h, data } = shell0;
  const cx = (w - 1) / 2, cy = (h - 1) / 2;
  const entries = buildPaletteEntries(PAL_AEGIS_16);
  const cCoreHi = hexToRgb('#fff0a8');
  const cCoreMid = hexToRgb('#e0821c');
  const cGold = hexToRgb('#f2d482');
  const cDark = hexToRgb('#181d28');
  const cOut = hexToRgb(OUTLINE);

  // shell_1: 6 radial fissure cracks splitting outer armor petals + enlarged blazing solar eye (r=16)
  const s1 = data.slice();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (s1[i + 3]! < 128) continue;
      const dx = x - cx, dy = y - cy;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      if (r < 17) {
        const col = r < 8 ? cCoreHi : r < 14 ? cCoreMid : cGold;
        s1[i] = col[0]; s1[i + 1] = col[1]; s1[i + 2] = col[2]; s1[i + 3] = 255;
      } else if (r < 38) {
        const spoke = Math.abs(Math.sin(ang * 3));
        if (spoke < 0.085) {
          const col = r < 27 ? cCoreMid : cDark;
          s1[i] = col[0]; s1[i + 1] = col[1]; s1[i + 2] = col[2]; s1[i + 3] = 255;
        }
      }
    }
  }

  // shell_2: outer armor petals shed away! Compact hexagonal iron ring (r<=34) around massive exposed blazing core (r<=22)
  const s2 = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - cx, dy = y - cy;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const hexR = 31 + 3.5 * Math.cos(ang * 6);
      if (r > hexR) continue;
      const i = (y * w + x) * 4;
      if (r < 21) {
        const col = r < 11 ? cCoreHi : r < 17 ? cCoreMid : cGold;
        s2[i] = col[0]; s2[i + 1] = col[1]; s2[i + 2] = col[2]; s2[i + 3] = 255;
      } else if (r < 24) {
        s2[i] = cOut[0]; s2[i + 1] = cOut[1]; s2[i + 2] = cOut[2]; s2[i + 3] = 255;
      } else if (data[i + 3]! >= 128) {
        s2[i] = data[i]!; s2[i + 1] = data[i + 1]!; s2[i + 2] = data[i + 2]!; s2[i + 3] = 255;
      } else {
        s2[i] = cDark[0]; s2[i + 1] = cDark[1]; s2[i + 2] = cDark[2]; s2[i + 3] = 255;
      }
    }
  }
  return [
    shell0,
    cleanZeroOrphans(applySelectiveOutline({ width: w, height: h, data: s1 }, entries)),
    cleanZeroOrphans(applySelectiveOutline({ width: w, height: h, data: s2 }, entries)),
  ];
}

/** Build 4 tumbling/falling armor shell carapace debris pieces (`piece_shell_0..3`, 36x36) cropped from Aegis Core. */
function buildPieceShellDebris(shell0: RgbaImg): RgbaImg[] {
  const entries = buildPaletteEntries(PAL_AEGIS_16);
  // Crop the top crimson-and-brass carapace petal from shell0 (approx x in [28..63], y in [2..33])
  const petal = cropRect(shell0, 28, 2, 36, 32);
  const outFrames: RgbaImg[] = [];
  const angles = [0, 0.55, 1.35, 2.25];
  for (let k = 0; k < 4; k++) {
    const ang = angles[k]!;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const W = 36, H = 36;
    const buf = new Uint8Array(W * H * 4);
    const pcx = (petal.width - 1) / 2, pcy = (petal.height - 1) / 2;
    const cx = (W - 1) / 2, cy = (H - 1) / 2;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const dx = x - cx, dy = y - cy;
        const sx = Math.round(pcx + dx * ca + dy * sa);
        const sy = Math.round(pcy - dx * sa + dy * ca);
        if (sx < 0 || sy < 0 || sx >= petal.width || sy >= petal.height) continue;
        const si = (sy * petal.width + sx) * 4;
        if (petal.data[si + 3]! < 128) continue;
        // Trim into an unmistakable curved carapace armor shard
        if (Math.hypot(dx, dy) > 15.5) continue;
        const di = (y * W + x) * 4;
        buf[di] = petal.data[si]!;
        buf[di + 1] = petal.data[si + 1]!;
        buf[di + 2] = petal.data[si + 2]!;
        buf[di + 3] = 255;
      }
    }
    outFrames.push(cleanZeroOrphans(applySelectiveOutline({ width: W, height: H, data: buf }, entries)));
  }
  return outFrames;
}

/** Build 4-frame faceted gold/crimson Royal Prism Satellite (`prism_sat_0..3`, 28x28). */
function buildPrismSatFrames(baseImg: RgbaImg): RgbaImg[] {
  const { width: w, height: h, data } = baseImg;
  const cx = (w - 1) / 2, cy = (h - 1) / 2;
  const c0 = hexToRgb('#b84410');
  const c1 = hexToRgb('#e0821c');
  const c2 = hexToRgb('#f2d482');
  const c3 = hexToRgb('#fff0a8');
  const frames: RgbaImg[] = [];
  for (let k = 0; k < 4; k++) {
    const buf = data.slice();
    const ang = (k * Math.PI) / 4;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = x - cx, dy = y - cy;
        const u = dx * ca + dy * sa;
        const v = -dx * sa + dy * ca;
        const m = Math.abs(u) / 5.2 + Math.abs(v) / 6.2;
        if (m > 0.96) continue;
        const i = (y * w + x) * 4;
        const nw = (-dx - dy) * 0.25 + (k % 2 ? 0.3 : 0);
        const col = m < 0.36 ? c3 : nw > 0.25 ? c2 : nw > -0.25 ? c1 : c0;
        buf[i] = col[0]; buf[i + 1] = col[1]; buf[i + 2] = col[2]; buf[i + 3] = 255;
      }
    }
    frames.push(cleanZeroOrphans({ width: w, height: h, data: buf }));
  }
  return frames;
}

/** Rotate the south-facing Form 3 Ace (`d04`) into 8 clean directions (`d00`=N .. `d04`=S .. `d07`=NW). */
function rotateAceDir(southImg: RgbaImg, dir8: number): RgbaImg {
  const entries = buildPaletteEntries(PAL_ACE_16);
  if (dir8 === 4) return southImg;
  // Angle clockwise from south (d04=0, d05=45° SW, d06=90° W, d07=135° NW, d00=180° N, d01=-135° NE, d02=-90° E, d03=-45° SE)
  const rad = ((dir8 - 4) * Math.PI) / 4;
  const ca = Math.cos(rad), sa = Math.sin(rad);
  const { width: w, height: h, data } = southImg;
  const cx = (w - 1) / 2, cy = (h - 1) / 2;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - cx, dy = y - cy;
      const sx = Math.round(cx + dx * ca + dy * sa);
      const sy = Math.round(cy - dx * sa + dy * ca);
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
      const si = (sy * w + sx) * 4;
      if (data[si + 3]! < 128) continue;
      const di = (y * w + x) * 4;
      out[di] = data[si]!; out[di + 1] = data[si + 1]!; out[di + 2] = data[si + 2]!; out[di + 3] = 255;
    }
  }
  return cleanZeroOrphans(applySelectiveOutline({ width: w, height: h, data: out }, entries));
}

function makeAceBank(southImg: RgbaImg, dir: -1 | 1): RgbaImg {
  const { width: w, height: h, data } = southImg;
  const entries = buildPaletteEntries(PAL_ACE_16);
  const shiftTone = buildToneMap(entries, dir);
  const cx = (w - 1) / 2;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - cx;
      const sx = Math.round(cx + dx * (dx * dir < 0 ? 1.26 : 1.05) + dir * 0.5);
      if (sx < 0 || sx >= w) continue;
      const si = (y * w + sx) * 4;
      if (data[si + 3]! < 128) continue;
      const di = (y * w + x) * 4;
      const hx = rgbToHex(data[si]!, data[si + 1]!, data[si + 2]!);
      const apply = dir > 0 ? (x <= cx + 4) : (x >= cx - 4);
      const rgb = apply ? (shiftTone.get(hx) ?? [data[si]!, data[si + 1]!, data[si + 2]!]) : [data[si]!, data[si + 1]!, data[si + 2]!];
      out[di] = rgb[0]; out[di + 1] = rgb[1]; out[di + 2] = rgb[2]; out[di + 3] = 255;
    }
  }
  return cleanZeroOrphans(applySelectiveOutline({ width: w, height: h, data: out }, entries));
}

function makeAceDash(southImg: RgbaImg): RgbaImg {
  const { width: w, height: h, data } = southImg;
  const entries = buildPaletteEntries(PAL_ACE_16);
  const cx = (w - 1) / 2, cy = (h - 1) / 2;
  const out = new Uint8Array(w * h * 4);
  const cWhite = hexToRgb('#fafaf4');
  const cGold = hexToRgb('#f2d482');
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = Math.round(cx + (x - cx) * 1.12);
      const sy = Math.round(cy + (y - cy) * 0.94);
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
      const si = (sy * w + sx) * 4;
      if (data[si + 3]! < 128) continue;
      const di = (y * w + x) * 4;
      const hx = rgbToHex(data[si]!, data[si + 1]!, data[si + 2]!);
      if (hx === '#f2d482' && y > cy - 4) {
        out[di] = cWhite[0]; out[di + 1] = cWhite[1]; out[di + 2] = cWhite[2]; out[di + 3] = 255;
      } else if (hx === '#c99c46' && y > cy - 4) {
        out[di] = cGold[0]; out[di + 1] = cGold[1]; out[di + 2] = cGold[2]; out[di + 3] = 255;
      } else {
        out[di] = data[si]!; out[di + 1] = data[si + 1]!; out[di + 2] = data[si + 2]!; out[di + 3] = 255;
      }
    }
  }
  return cleanZeroOrphans(applySelectiveOutline({ width: w, height: h, data: out }, entries));
}

/** 3-frame 120-degree crescent plasma wing-blade slash arc (`ace_slash_0..2`, 96x56). */
function makeAceSlashFrame(k: number): Frame {
  const w = 96, h = 56;
  const f = blank(w, h);
  const cx = w / 2, cy = 8;
  // 120-degree sweep centered south (+PI/2): from 30° to 150°
  const rOuter = 32 + k * 7;
  const thickness = 11 - k * 2.2;
  const spanHalf = (Math.PI / 3) * (0.72 + k * 0.14); // expands cleanly to full 120 deg
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - cx, dy = y - cy;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx); // +PI/2 is straight south
      const diff = Math.abs(ang - Math.PI / 2);
      if (diff > spanHalf) continue;
      const taper = Math.cos((diff / spanHalf) * (Math.PI / 2));
      const localThick = Math.max(2.0, thickness * taper);
      const dr = rOuter - r;
      if (dr < 0 || dr > localThick) continue;
      const u = dr / localThick; // 0 = sharp leading edge, 1 = trailing wake
      if (u < 0.24) setPx(f, x, y, 'livery_ivory', 4); // blazing white-hot plasma blade edge
      else if (u < 0.56) setPx(f, x, y, heat, 4);      // bright solar amber
      else if (u < 0.82) setPx(f, x, y, heat, 3);      // deep amber
      else setPx(f, x, y, 'livery_red', 3);            // crimson plasma trailing edge
    }
  }
  return finish(f);
}

/** 4-frame tumbling imperial command crown (`piece_crown_0..3`, 44x44). */
function crownPiece(k: number): Frame {
  const m: Mesh = [
    ...armor(mirrorOutline([[0, -18], [9, -9], [14, 5], [11, 14], [0, 17]]), 0, 10, 'aegis_obsidian', -1, 2.0, gold),
    ...armor(mirrorOutline([[0, -13], [6, -4], [8, 8], [0, 12]]), 10, 15, 'livery_red', -1, 1.4, gold),
    ...sbox(-2, -8, 2, 6, 15, 18, mat(heat, 1)),
  ];
  const spin = [0, 0.44, 0.96, 1.52][k]!;
  const roll = [0, 0.28, 0.58, 0.88][k]!;
  let rotated = m;
  if (roll) rotated = rotY(rotated, roll, 0);
  if (spin) rotated = rotZ(rotated, spin, 0, 0);
  return renderChunk(rotated, { ...spec(44, 44), maxColours: 16 }, 0, 100 + k);
}

/** 3-frame crimson overdrive heat-vein overlay (`overdrive_veins_0..2`, 184x160). */
function overdriveVeins(k: number): Frame {
  const w = 184, h = 160, ax = w >> 1, ay = h >> 1;
  const f = blank(w, h);
  const paths: readonly (readonly (readonly [number, number])[])[] = [
    [[-14, -64], [-26, -34], [-46, -12], [-72, -16], [-84, -4]],
    [[14, -64], [26, -34], [46, -12], [72, -16], [84, -4]],
    [[-16, 14], [-36, 32], [-60, 44], [-78, 26]],
    [[16, 14], [36, 32], [60, 44], [78, 26]],
    [[0, -70], [0, -28], [0, 28], [0, 70]],
  ];
  for (let p = 0; p < paths.length; p++) {
    const pts = paths[p]!;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [x0, y0] = pts[i]!, [x1, y1] = pts[i + 1]!;
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2;
      for (let s = 0; s <= steps; s++) {
        const x = Math.round(ax + x0 + ((x1 - x0) * s) / steps);
        const y = Math.round(ay + y0 + ((y1 - y0) * s) / steps);
        const pulse = ((s + k * 5 + p * 3) % 12) < 6;
        setPx(f, x, y, pulse ? heat : 'livery_red', pulse ? 4 : 3);
        setPx(f, x + 1, y, pulse ? 'livery_red' : heat, 3);
      }
    }
  }
  return finish(f);
}

function plume(k: number, jet: boolean): Frame {
  const h = jet ? 44 : 24;
  const f = blank(21, h);
  for (let y = 0; y < h; y++) {
    const u = (h - 1 - y) / h;
    const shock = Math.cos(0.46 * y + (k * Math.PI) / 2);
    const radius = (1 - u) * (7.6 + shock * 1.4);
    for (let x = 0; x < f.w; x++) {
      const d = Math.abs(x - 10 + u * Math.sin(y + k));
      if (d > radius) continue;
      const v = (1 - u) * (1 - d / 10) + shock * 0.13;
      setPx(f, x, y, jet ? heat : ice, v > 0.58 ? 4 : v > 0.24 ? 3 : 2);
    }
  }
  return finish(f);
}

function trail(k: number): Frame {
  const f = blank(7, 56);
  for (let i = 0; i < 56; i++) {
    const x = Math.round(3 + Math.sin(i / 9 + (k * Math.PI) / 2));
    const phase = (i + k * 3) % 12;
    if (i < 24 && phase < 3) continue;
    for (let j = -1; j <= (i < 28 ? 0 : 1); j++) setPx(f, x + j, i, 'ship_foam', phase < 5 ? 1 : 3);
  }
  return finish(f);
}

function cloudPuff(i: number): Frame {
  const r = [6, 9, 11, 14][i]!;
  const s = r * 2 + 6;
  const f = blank(s, s);
  const c = s / 2;
  const blobs: [number, number, number][] = [[0, 0, 1], [-0.48, 0.22, 0.62], [0.5, 0.18, 0.65], [0.1, -0.44, 0.54]];
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    let inside = false, lit = 0;
    for (const [bx, by, br] of blobs) {
      const d = Math.hypot(x - (c + bx * r), y - (c + by * r)) / (br * r);
      if (d <= 1) { inside = true; lit = Math.max(lit, -((x - (c + bx * r)) + (y - (c + by * r))) / (br * r)); }
    }
    if (!inside) continue;
    if (lit > 0.45) setPx(f, x, y, 'livery_ivory', 4);
    else if (lit > -0.35) setPx(f, x, y, 'canvas_cream', 3);
    else setPx(f, x, y, 'livery_ivory', lit > -0.85 ? 3 : 2);
  }
  return finish(f);
}

/** Extended 6-frame fire animation (`fire_0..5`, extending Track L's 4-frame fire with 2 crest/lick frames). */
function bossFire6(k: number): Frame {
  if (k < 4) return fire(k, false);
  const base = fire(k - 4, false);
  const f = blank(base.w, base.h);
  // Subtle 1px upward crest flicker & horizontal mirror for crisp 6-frame loop
  for (let y = 0; y < base.h; y++) {
    for (let x = 0; x < base.w; x++) {
      const sx = k === 4 ? (base.w - 1 - x) : x;
      const sy = Math.min(base.h - 1, y + (k === 5 ? 1 : 0));
      const si = (sy * base.w + sx) * 4;
      if (base.rgba[si + 3]) f.rgba.set(base.rgba.subarray(si, si + 4), (y * base.w + x) * 4);
    }
  }
  return finish(f);
}

/** Thicken diagonal spark rays to 2-px orthogonal pairs so zero 4-connected or 8-connected orphans occur. */
function makeSparkYellow(k: number): Frame {
  const src = spark(k, 'marking_yellow');
  if (k === 0) return src;
  const out = src.rgba.slice();
  const cx = src.w >> 1;
  const cy = src.h >> 1;
  for (let y = 0; y < src.h; y++) {
    for (let x = 0; x < src.w; x++) {
      const o = (y * src.w + x) * 4;
      if (src.rgba[o + 3]! < 128) continue;
      if (x === cx && y === cy) continue;
      const nx = x + (x < cx ? 1 : -1);
      if (nx < 0 || nx >= src.w) continue;
      const no = (y * src.w + nx) * 4;
      if (out[no + 3]! < 128) {
        out[no] = src.rgba[o]!;
        out[no + 1] = src.rgba[o + 1]!;
        out[no + 2] = src.rgba[o + 2]!;
        out[no + 3] = 255;
      }
    }
  }
  return { w: src.w, h: src.h, rgba: out };
}

// ─────────────────────────────────────────────────────────────────────────────
// NB3 Raw Ingestion -> Committed 1x `nb3_sources/` + Tactical 64x40 Dossier
// ─────────────────────────────────────────────────────────────────────────────

const NB3_PLATE_IDS = [
  'dread_bow', 'dread_mid', 'dread_stern', 'dread_wreck',
  'dmg_1', 'dmg_2', 'dmg_3',
  'bridge_tower_live', 'bridge_tower_wreck',
  'nacelle_pod_live', 'nacelle_pod_wreck',
  'aegis_core_shell_0', 'aegis_core_shell_1', 'aegis_core_shell_2',
  'aegis_core_dmg_1', 'aegis_core_dmg_2', 'aegis_core_dmg_3',
  'aegis_core_wreck',
  'prism_sat_0', 'prism_sat_1', 'prism_sat_2', 'prism_sat_3', 'prism_sat_wreck',
  'piece_shell_0', 'piece_shell_1', 'piece_shell_2', 'piece_shell_3',
  'ace_d00', 'ace_d01', 'ace_d02', 'ace_d03', 'ace_d04', 'ace_d05', 'ace_d06', 'ace_d07',
  'ace_b0', 'ace_bm1', 'ace_bp1', 'ace_dash', 'ace_wreck',
] as const;

export function ingestBossRawPlates(): void {
  mkdirSync(NB3_SRC_DIR, { recursive: true });

  const bowRaw: RgbaImg = decodeImageAny(join(RAW_BOSS_DIR, 'dread_bow.jpg'));
  const midRaw: RgbaImg = decodeImageAny(join(RAW_BOSS_DIR, 'dread_mid.jpg'));
  const sternRaw: RgbaImg = decodeImageAny(join(RAW_BOSS_DIR, 'dread_stern.jpg'));
  const midDmgRaw: RgbaImg = decodeImageAny(join(RAW_BOSS_DIR, 'dread_mid_dmg.jpg'));
  const partsQuad: RgbaImg = decodeImageAny(join(RAW_BOSS_DIR, 'boss_parts_quad.jpg'));
  const aceRaw: RgbaImg = decodeImageAny(join(RAW_BOSS_DIR, 'sovereign_ace.jpg'));

  // Crop top oblique wall lip from bow & bottom underside lip from stern so all 3 Form-1 plates join flush!
  const bowTrim = cropRect(bowRaw, 0, Math.floor(bowRaw.height * 0.05), bowRaw.width, Math.floor(bowRaw.height * 0.95));
  const sternTrim = cropRect(sternRaw, 0, 0, sternRaw.width, Math.floor(sternRaw.height * 0.87));

  const dreadBow = snapFitPlate(bowTrim, 220, 200, PAL_HULL_22, {
    marginX: 2, marginY: 1, flushTop: true, stretchFill: true, lWeight: 1.15, chromaWeight: 1.5,
  });
  const dreadMid = snapFitPlate(midRaw, 220, 200, PAL_HULL_22, {
    marginX: 2, marginY: 0, flushTop: true, flushBottom: true, stretchFill: true, lWeight: 1.15, chromaWeight: 1.5,
  });
  const dreadStern = snapFitPlate(sternTrim, 220, 200, PAL_HULL_22, {
    marginX: 2, marginY: 1, flushBottom: true, stretchFill: true, lWeight: 1.15, chromaWeight: 1.5,
  });
  const dreadWreck = makeBossWreck(dreadMid, 101, true);
  const [dmg1, dmg2, dmg3] = buildDiffScarsFromNb3(dreadMid, midDmgRaw, 10);

  // Quad parts: TL=Aegis Core Shell, TR=Royal Prism Sat, BL=Bridge Tower, BR=Engine Nacelle Pod
  const q = (col: number, row: number): RgbaImg => {
    const hw = Math.floor(partsQuad.width / 2);
    const hh = Math.floor(partsQuad.height / 2);
    return cropRect(partsQuad, col * hw, row * hh, hw, hh);
  };

  const aegisShell0 = snapFitPlate(q(0, 0), 92, 88, PAL_AEGIS_16, {
    marginX: 1, marginY: 1, lWeight: 1.1, chromaWeight: 1.65,
  });
  const [shell0, shell1, shell2] = buildAegisCorePeelTiers(aegisShell0);
  const [aegisDmg1, aegisDmg2, aegisDmg3] = buildDiffScarsFromNb3(shell0, midDmgRaw, 27);
  const aegisWreck = makeBossWreck(shell0, 202, true);
  const pieceShells = buildPieceShellDebris(shell0);

  const prismBase = snapFitPlate(q(1, 0), 28, 28, PAL_PRISM_15, {
    marginX: 1, marginY: 1, lWeight: 1.08, chromaWeight: 1.8, saliencyChroma: 42,
  });
  const prismFrames = buildPrismSatFrames(prismBase);
  const prismWreck = makeBossWreck(prismBase, 303, false);

  const bridgeLive = snapFitPlate(q(0, 1), 68, 76, PAL_PART_16, {
    marginX: 1, marginY: 1, lWeight: 1.12, chromaWeight: 1.6,
  });
  const bridgeWreck = makeBossWreck(bridgeLive, 404, false);

  const nacelleLive = snapFitPlate(q(1, 1), 44, 72, PAL_PART_16, {
    marginX: 1, marginY: 1, lWeight: 1.12, chromaWeight: 1.6,
  });
  const nacelleWreck = makeBossWreck(nacelleLive, 505, false);

  // Form 3: Crimson Sovereign Ace (44x48, 8-dir + 3-bank + dash + wreck)
  const aceSouth = snapFitPlate(aceRaw, 44, 48, PAL_ACE_16, {
    marginX: 1, marginY: 1, lWeight: 1.12, chromaWeight: 1.65, saliencyChroma: 48,
  });
  const aceDirs = Array.from({ length: 8 }, (_, d) => rotateAceDir(aceSouth, d));
  const aceBm1 = makeAceBank(aceSouth, -1);
  const aceBp1 = makeAceBank(aceSouth, 1);
  const aceDash = makeAceDash(aceSouth);
  const aceWreck = makeBossWreck(aceSouth, 606, false);

  const plates: Record<string, RgbaImg> = {
    dread_bow: dreadBow,
    dread_mid: dreadMid,
    dread_stern: dreadStern,
    dread_wreck: dreadWreck,
    dmg_1: dmg1,
    dmg_2: dmg2,
    dmg_3: dmg3,
    bridge_tower_live: bridgeLive,
    bridge_tower_wreck: bridgeWreck,
    nacelle_pod_live: nacelleLive,
    nacelle_pod_wreck: nacelleWreck,
    aegis_core_shell_0: shell0,
    aegis_core_shell_1: shell1,
    aegis_core_shell_2: shell2,
    aegis_core_dmg_1: aegisDmg1,
    aegis_core_dmg_2: aegisDmg2,
    aegis_core_dmg_3: aegisDmg3,
    aegis_core_wreck: aegisWreck,
    prism_sat_0: prismFrames[0]!,
    prism_sat_1: prismFrames[1]!,
    prism_sat_2: prismFrames[2]!,
    prism_sat_3: prismFrames[3]!,
    prism_sat_wreck: prismWreck,
    piece_shell_0: pieceShells[0]!,
    piece_shell_1: pieceShells[1]!,
    piece_shell_2: pieceShells[2]!,
    piece_shell_3: pieceShells[3]!,
    ace_d00: aceDirs[0]!,
    ace_d01: aceDirs[1]!,
    ace_d02: aceDirs[2]!,
    ace_d03: aceDirs[3]!,
    ace_d04: aceDirs[4]!,
    ace_d05: aceDirs[5]!,
    ace_d06: aceDirs[6]!,
    ace_d07: aceDirs[7]!,
    ace_b0: aceSouth,
    ace_bm1: aceBm1,
    ace_bp1: aceBp1,
    ace_dash: aceDash,
    ace_wreck: aceWreck,
  };

  for (const id of NB3_PLATE_IDS) {
    writePng(join(NB3_SRC_DIR, `${id}.png`), cleanZeroOrphans(plates[id]!));
  }
  console.log(`Ingested ${NB3_PLATE_IDS.length} NB3 boss plates -> ${NB3_SRC_DIR}`);

  // Also build S10 64x40 tactical dossier from raw NB3 dossier plate!
  buildS10DossierFromRaw();
}

// ─────────────────────────────────────────────────────────────────────────────
// S10 64x40 Tactical Dossier (Exact S1-S6 navy grid + red L-brackets, <=16 colors, gold <=20%)
// ─────────────────────────────────────────────────────────────────────────────

const DOSSIER_W = 64;
const DOSSIER_H = 40;
const SCOPE_BASE = '#11151e';
const GRID_COL = '#1a2030';
const RIM_HI = '#38445a';
const RIM_LO = '#1a2030';
const TICK_COL = '#252c39';
const RETICLE_RED = '#e2483a';

function keepLargestComponent(img: RgbaImg): RgbaImg {
  const { width: w, height: h, data } = img;
  const vis = new Uint8Array(w * h);
  const q = new Int32Array(w * h);
  let bestPixels: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (vis[start] || data[start * 4 + 3]! < 128) continue;
    let head = 0, tail = 0;
    vis[start] = 1;
    q[tail++] = start;
    while (head < tail) {
      const i = q[head++]!;
      const x = i % w, y = (i - x) / w;
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const ni = ny * w + nx;
        if (!vis[ni] && data[ni * 4 + 3]! >= 128) {
          vis[ni] = 1;
          q[tail++] = ni;
        }
      }
    }
    if (tail > bestPixels.length) {
      bestPixels = Array.from(q.subarray(0, tail));
    }
  }
  const out = new Uint8Array(w * h * 4);
  for (const i of bestPixels) {
    const o = i * 4;
    out[o] = data[o]!; out[o + 1] = data[o + 1]!; out[o + 2] = data[o + 2]!; out[o + 3] = 255;
  }
  return { width: w, height: h, data: out };
}

function buildS10DossierFromRaw(): void {
  const raw: RgbaImg = decodeImageAny(join(RAW_BOSS_DIR, 'dossier_sovereign_raw.jpg'));
  // Flood-key dark navy background (#0b0d1a) and isolate the central flagship silhouette
  // (keeping only the largest connected component so we stamp our exact symmetric 6-prism halo cleanly!)
  const keyed: RgbaImg = floodKeyBackground(raw, { tol: 10, seedRgb: [11, 13, 26] });
  const mainShip = keepLargestComponent(keyed);
  const cropped: RgbaImg = cropToAlpha(mainShip, { alphaThreshold: 128, pad: 0 });

  // Curated 10-color flagship palette (leaves 6 frame colors => strictly <= 16 total colors!).
  // Uses #7a1420 / #b8202a / #ff8a5a (distinct from #e2483a L-brackets) and restrained gold <= 20%.
  const DOSSIER_BOSS_PAL = [
    '#262844', '#474b72', '#677284', '#a2adbb', // obsidian-steel flagship armor (no interior #0b0d1a holes!)
    '#7a1420', '#b8202a', '#ff8a5a',            // imperial crimson wings & prow
    '#e0821c', '#fff0a8',                       // core_amber solar core & prism glow
    '#c99c46',                                  // restrained brass_bronze trim (<= 20% gold!)
  ];
  const entries = buildPaletteEntries(DOSSIER_BOSS_PAL);

  // Safe inset box x in [7..56] (50 px), y in [5..34] (30 px), leaving 1px outline margin => 48x28 max interior.
  const SAFE_X0 = 7, SAFE_X1 = 56, SAFE_Y0 = 5, SAFE_Y1 = 34;
  const fitW = 32;
  const fitH = 26;

  const snapped: RgbaImg = chromaSalientSnap(cropped, fitW, fitH, entries, {
    lWeight: 1.08,
    chromaWeight: 1.65,
    saliencyChroma: 44,
    saliencyLuma: 205,
    alphaCoverage: 0.34,
    zeroOrphans: false,
  });
  const symShip = symmetrizePlate(snapped, entries);

  // 1. Build exact S1-S6 tactical radar scope backdrop
  const cx = DOSSIER_W >> 1, cy = DOSSIER_H >> 1;
  const colors = new Array<string>(DOSSIER_W * DOSSIER_H);
  for (let y = 0; y < DOSSIER_H; y++) {
    for (let x = 0; x < DOSSIER_W; x++) {
      const isVignette = y <= 5 || y >= DOSSIER_H - 6 || x <= 4 || x >= DOSSIER_W - 5;
      let col = isVignette ? OUTLINE : SCOPE_BASE;
      if (!isVignette && ((x - cx) % 12 === 0 || (y - cy) % 10 === 0)) col = GRID_COL;
      if (y === cy && (x === 3 || x === 4 || x === DOSSIER_W - 4 || x === DOSSIER_W - 5)) col = TICK_COL;
      colors[y * DOSSIER_W + x] = col;
    }
  }

  // 2. Composite flagship strictly centered inside SAFE box
  const ox = Math.floor((DOSSIER_W - fitW) / 2);
  const oy = Math.floor((DOSSIER_H - fitH) / 2);
  const bossMask = new Uint8Array(DOSSIER_W * DOSSIER_H);
  for (let y = 0; y < fitH; y++) {
    for (let x = 0; x < fitW; x++) {
      const si = (y * fitW + x) * 4;
      if (symShip.data[si + 3]! < 128) continue;
      const dx = ox + x, dy = oy + y;
      if (dx < SAFE_X0 + 1 || dx > SAFE_X1 - 1 || dy < SAFE_Y0 + 1 || dy > SAFE_Y1 - 1) continue;
      const hx = rgbToHex(symShip.data[si]!, symShip.data[si + 1]!, symShip.data[si + 2]!);
      if (hx === OUTLINE) continue;
      colors[dy * DOSSIER_W + dx] = hx;
      bossMask[dy * DOSSIER_W + dx] = 1;
    }
  }

  // Crisp glowing central solar core on the flagship (4x4 #e0821c + 2x2 #fff0a8 center -> zero orphans!)
  for (let dy = -2; dy <= 1; dy++) {
    for (let dx = -2; dx <= 1; dx++) {
      const tx = cx + dx, ty = cy - 1 + dy;
      const inner = dx >= -1 && dx <= 0 && dy >= -1 && dy <= 0;
      colors[ty * DOSSIER_W + tx] = inner ? '#fff0a8' : '#e0821c';
      bossMask[ty * DOSSIER_W + tx] = 1;
    }
  }

  // Stamp 6 razor-sharp symmetric orbiting Royal Prism Satellites forming a hexagonal halo (2x2 clean blocks!)
  const prismOffsets: readonly [number, number][] = [
    [-19, -12], [17, -12], [-23, -1], [21, -1], [-17, 10], [15, 10],
  ];
  for (const [px, py] of prismOffsets) {
    const x0 = cx + px, y0 = cy + py;
    for (let j = 0; j < 2; j++) {
      for (let i = 0; i < 2; i++) {
        const tx = x0 + i, ty = y0 + j;
        if (tx >= SAFE_X0 + 1 && tx <= SAFE_X1 - 1 && ty >= SAFE_Y0 + 1 && ty <= SAFE_Y1 - 1) {
          colors[ty * DOSSIER_W + tx] = j === 0 ? '#fff0a8' : '#e0821c';
          bossMask[ty * DOSSIER_W + tx] = 1;
        }
      }
    }
  }

  // 1px #0b0d1a silhouette outline around boss & satellites (strictly inside SAFE box)
  for (let y = SAFE_Y0 + 1; y <= SAFE_Y1 - 1; y++) {
    for (let x = SAFE_X0 + 1; x <= SAFE_X1 - 1; x++) {
      if (!bossMask[y * DOSSIER_W + x]) continue;
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
        const nx = x + dx, ny = y + dy;
        if (nx >= SAFE_X0 && nx <= SAFE_X1 && ny >= SAFE_Y0 && ny <= SAFE_Y1 && !bossMask[ny * DOSSIER_W + nx]) {
          colors[ny * DOSSIER_W + nx] = OUTLINE;
        }
      }
    }
  }

  // Clean orphans + consolidate interior 4-connected islands (area <= 3) so tinyCompFrac <= 0.25
  const bgProt = new Uint8Array(DOSSIER_W * DOSSIER_H);
  for (let y = 0; y < DOSSIER_H; y++) {
    for (let x = 0; x < DOSSIER_W; x++) {
      if (x < SAFE_X0 || x > SAFE_X1 || y < SAFE_Y0 || y > SAFE_Y1) bgProt[y * DOSSIER_W + x] = 1;
    }
  }
  consolidateS10DossierColors(colors);
  cleanDossierOrphans(colors, bgProt);
  const srcImg = dossierColorsToImg(colors);
  mkdirSync(resolve(REPO_ROOT, 'assets/ui/bosses/sources'), { recursive: true });
  writePng(DOSSIER_SRC_PATH, srcImg);
}

/** Connect 8-connected 1px #0b0d1a outline around boss & prisms and consolidate interior <=3px islands. */
export function consolidateS10DossierColors(colors: string[]): void {
  const SAFE_X0 = 7, SAFE_X1 = 56, SAFE_Y0 = 5, SAFE_Y1 = 34;
  const bgSet = new Set([OUTLINE, SCOPE_BASE, GRID_COL, TICK_COL]);
  const bossMask = new Uint8Array(DOSSIER_W * DOSSIER_H);
  for (let y = SAFE_Y0; y <= SAFE_Y1; y++) {
    for (let x = SAFE_X0; x <= SAFE_X1; x++) {
      if (!bgSet.has(colors[y * DOSSIER_W + x]!)) bossMask[y * DOSSIER_W + x] = 1;
    }
  }
  for (let y = SAFE_Y0 + 1; y <= SAFE_Y1 - 1; y++) {
    for (let x = SAFE_X0 + 1; x <= SAFE_X1 - 1; x++) {
      if (!bossMask[y * DOSSIER_W + x]) continue;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx, ny = y + dy;
          if (nx >= SAFE_X0 && nx <= SAFE_X1 && ny >= SAFE_Y0 && ny <= SAFE_Y1 && !bossMask[ny * DOSSIER_W + nx]) {
            colors[ny * DOSSIER_W + nx] = OUTLINE;
          }
        }
      }
    }
  }
  for (let pass = 0; pass < 4; pass++) {
    const vis = new Uint8Array(DOSSIER_W * DOSSIER_H);
    let changed = 0;
    for (let start = 0; start < DOSSIER_W * DOSSIER_H; start++) {
      if (vis[start]) continue;
      const c = colors[start]!;
      const comp: number[] = [start];
      vis[start] = 1;
      for (let h = 0; h < comp.length; h++) {
        const i = comp[h]!;
        const x = i % DOSSIER_W, y = (i - x) / DOSSIER_W;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= DOSSIER_W || ny >= DOSSIER_H) continue;
          const ni = ny * DOSSIER_W + nx;
          if (!vis[ni] && colors[ni] === c) { vis[ni] = 1; comp.push(ni); }
        }
      }
      if (comp.length > 3 || bgSet.has(c)) continue;
      const nbrs = new Map<string, number>();
      for (const i of comp) {
        const x = i % DOSSIER_W, y = (i - x) / DOSSIER_W;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= DOSSIER_W || ny >= DOSSIER_H) continue;
          const nh = colors[ny * DOSSIER_W + nx]!;
          if (nh === c || bgSet.has(nh)) continue;
          nbrs.set(nh, (nbrs.get(nh) ?? 0) + 1);
        }
      }
      if (nbrs.size === 0) continue;
      let best = c, bestN = -1;
      for (const [nh, cnt] of nbrs) {
        if (cnt > bestN || (cnt === bestN && nh < best)) { best = nh; bestN = cnt; }
      }
      if (best !== c) {
        for (const i of comp) colors[i] = best;
        changed++;
      }
    }
    if (changed === 0) break;
  }
}

function cleanDossierOrphans(colors: string[], protectedMask: Uint8Array): void {
  const nbs4 = (i: number) => [
    ...(i % DOSSIER_W ? [i - 1] : []),
    ...(i % DOSSIER_W !== DOSSIER_W - 1 ? [i + 1] : []),
    ...(i >= DOSSIER_W ? [i - DOSSIER_W] : []),
    ...(i < DOSSIER_W * (DOSSIER_H - 1) ? [i + DOSSIER_W] : []),
  ];
  for (let pass = 0; pass < 10; pass++) {
    let changed = false;
    for (let i = 0; i < colors.length; i++) {
      if (protectedMask[i]) continue;
      const c = colors[i]!;
      const ns = nbs4(i);
      if (ns.some((j) => colors[j] === c)) continue;
      const votes = new Map<string, number>();
      for (const j of ns) votes.set(colors[j]!, (votes.get(colors[j]!) ?? 0) + 1);
      let best = c, bestN = -1;
      for (const [k, v] of votes) {
        if (v > bestN || (v === bestN && k < best)) { best = k; bestN = v; }
      }
      if (best !== c) { colors[i] = best; changed = true; }
    }
    if (!changed) break;
  }
}

function dossierColorsToImg(colors: readonly string[]): RgbaImg {
  const data = new Uint8Array(DOSSIER_W * DOSSIER_H * 4);
  for (let i = 0; i < colors.length; i++) {
    const [r, g, b] = hexToRgb(colors[i]!);
    data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b; data[i * 4 + 3] = 255;
  }
  return { width: DOSSIER_W, height: DOSSIER_H, data };
}

export function frameS10Dossier(srcImg: RgbaImg): RgbaImg {
  const colors = new Array<string>(DOSSIER_W * DOSSIER_H);
  for (let i = 0; i < colors.length; i++) {
    const o = i * 4;
    colors[i] = rgbToHex(srcImg.data[o]!, srcImg.data[o + 1]!, srcImg.data[o + 2]!);
  }
  const prot = new Uint8Array(DOSSIER_W * DOSSIER_H);
  const put = (x: number, y: number, col: string) => {
    const i = y * DOSSIER_W + x;
    colors[i] = col;
    prot[i] = 1;
  };
  for (let x = 0; x < DOSSIER_W; x++) { put(x, 0, OUTLINE); put(x, DOSSIER_H - 1, OUTLINE); }
  for (let y = 0; y < DOSSIER_H; y++) { put(0, y, OUTLINE); put(DOSSIER_W - 1, y, OUTLINE); }
  for (let x = 1; x < DOSSIER_W - 1; x++) { put(x, 1, RIM_HI); put(x, DOSSIER_H - 2, RIM_LO); }
  for (let y = 1; y < DOSSIER_H - 1; y++) { put(1, y, RIM_HI); put(DOSSIER_W - 2, y, RIM_LO); }
  const brackets = [
    [[3, 3], [4, 3], [5, 3], [6, 3], [3, 4], [3, 5]],
    [[DOSSIER_W - 4, 3], [DOSSIER_W - 5, 3], [DOSSIER_W - 6, 3], [DOSSIER_W - 7, 3], [DOSSIER_W - 4, 4], [DOSSIER_W - 4, 5]],
    [[3, DOSSIER_H - 4], [4, DOSSIER_H - 4], [5, DOSSIER_H - 4], [6, DOSSIER_H - 4], [3, DOSSIER_H - 5], [3, DOSSIER_H - 6]],
    [[DOSSIER_W - 4, DOSSIER_H - 4], [DOSSIER_W - 5, DOSSIER_H - 4], [DOSSIER_W - 6, DOSSIER_H - 4], [DOSSIER_W - 7, DOSSIER_H - 4], [DOSSIER_W - 4, DOSSIER_H - 5], [DOSSIER_W - 4, DOSSIER_H - 6]],
  ] as const;
  for (const pts of brackets) for (const [bx, by] of pts) put(bx, by, RETICLE_RED);
  cleanDossierOrphans(colors, prot);
  return dossierColorsToImg(colors);
}

// ─────────────────────────────────────────────────────────────────────────────
// Deterministic Offline Pack Builder (reads strictly from committed `nb3_sources/`)
// ─────────────────────────────────────────────────────────────────────────────

/** Replace the four fixed barbettes on the mid deck. The moving sled carries its own collar. */
export function paintBroadsideRails(mid: RgbaImg): RgbaImg {
  const ink = hexToRgb(OUTLINE), recess = hexToRgb('#0a0d14'), iron = hexToRgb('#181d28');
  const shade = hexToRgb('#2b3242'), steel = hexToRgb('#525d70'), glint = hexToRgb('#b4bfce');
  const crimson = hexToRgb('#7a1420'), brass = hexToRgb('#c99c46');
  // RGB only: the original plate still defines the shadow and silhouette.
  function rect(x: number, y: number, w: number, h: number, rgb: number[]) {
    for (let j = y; j < y + h; j++) {
      for (let i = x; i < x + w; i++) mid.data.set(rgb, (j * mid.width + i) * 4);
    }
  }

  // coreS10.ts track_path endpoints, plus the rig's drawY = py + 2. The
  // shutter runners straddle each pivot at x ±14, even on a wrecked sled.
  const originY = (mid.height >> 1) + 2;
  for (const side of [-1, 1]) {
    const x = (mid.width >> 1) + side * 54;
    for (const [start, end] of [[-66, -12], [18, 66]] as const) {
      const top = originY + start, bottom = originY + end;
      const height = bottom - top + 1;
      // Restore the strip of crimson decking exposed by the narrower inboard lip.
      rect(x + (side < 0 ? 19 : -26), top - 2, 8, height + 4, crimson);
      if (start > 0) rect(x + (side < 0 ? -3 : -16), top - 6, 20, 3, crimson);
      rect(x - 19, top, 39, height, ink);
      rect(x - 18, top, 37, height, shade);
      rect(x - 17, top, 35, height, recess);
      rect(x - 9, top, 19, height, iron);
      rect(x - 2, top, 5, height, recess);

      // Recessed sleepers, with paired fasteners catching the NW key light.
      for (let y = top + 7; y < bottom - 4; y += 8) {
        rect(x - 12, y, 25, 4, recess);
        rect(x - 12, y, 25, 2, shade);
        for (const bolt of [x - 9, x + 7]) rect(bolt, y, 2, 2, steel);
      }
      for (const rail of [x - 14, x + 14]) {
        rect(rail - 2, top, 5, height, shade);
        rect(rail - 2, top, 3, height, steel);
        for (let y = top + 4; y < bottom - 5; y += 12) rect(rail - 2, y, 1, 6, glint);
      }

      // Chamfered stop blocks centred on the two limits of travel.
      for (const stop of [top, bottom]) {
        for (let dy = -4; dy <= 4; dy++) {
          const w = 19 - Math.abs(dy);
          rect(x - w, stop + dy, 2 * w + 1, 1, ink);
          if (Math.abs(dy) < 4) rect(x - w + 1, stop + dy, 2 * w - 1, 1, dy < -2 ? steel : shade);
        }
        rect(x - 10, stop - 2, 21, 5, iron);
        rect(x - 8, stop - 1, 17, 2, crimson);
        for (const rail of [x - 14, x + 14]) {
          rect(rail - 2, stop - 2, 5, 5, recess);
          rect(rail - 2, stop - 2, 4, 3, steel);
          rect(rail - 2, stop - 2, 3, 1, glint);
          rect(rail - 1, stop, 2, 2, brass);
        }
      }
    }
  }
  return cleanZeroOrphans(mid);
}

export function buildSovereignV2Pack() {
  const prefix = 'v8b_s10_';
  const items: BuildItem[] = [];
  const dirSets: { base: string; count: 8 | 16; replaces: string }[] = [];

  const loadNb3 = (name: string): RgbaImg => {
    const p = join(NB3_SRC_DIR, `${name}.png`);
    if (!existsSync(p)) throw new Error(`Missing committed NB3 boss source ${p}. Run with --ingest-raw first.`);
    return readPng(p);
  };

  const add = (
    name: string,
    frame: Frame,
    tag: string,
    opts: {
      ax?: number;
      ay?: number;
      layer?: string;
      silhouette?: boolean;
      replaces?: string;
      extra?: Record<string, unknown>;
    } = {},
  ) => {
    const cleanF = toFrame(cleanZeroOrphans({ width: frame.w, height: frame.h, data: frame.rgba }));
    items.push({
      id: prefix + name,
      frame: cleanF,
      anchorX: opts.ax ?? (cleanF.w >> 1),
      anchorY: opts.ay ?? (cleanF.h >> 1),
      layer: opts.layer ?? 'L3_AirUnits',
      silhouette: opts.silhouette ?? ['hull', 'shadow', 'turret', 'core', 'part', 'piece', 'ace', 'hulk'].includes(tag),
      tags: ['boss', 'boss_s10', tag, ...(opts.extra?.dir !== undefined ? ['direction'] : [])],
      ...(opts.replaces ? { replaces: opts.replaces } : {}),
      ...(opts.extra ? { extra: opts.extra } : {}),
    });
  };

  // ── FORM 1: 600 px Scrolling Stratosphere Dreadnought (Ground Layer) ──────
  const bow = loadNb3('dread_bow');
  const mid = paintBroadsideRails(loadNb3('dread_mid'));
  const stern = loadNb3('dread_stern');
  const dreadWreck = loadNb3('dread_wreck');
  add('dread_bow', toFrame(bow), 'hull', { layer: 'L2_GroundUnits', silhouette: true });
  add('dread_mid', toFrame(mid), 'hull', { layer: 'L2_GroundUnits', silhouette: true, replaces: 'v8b_s10_hull' });
  add('dread_stern', toFrame(stern), 'hull', { layer: 'L2_GroundUnits', silhouette: true });
  add('dread_wreck', toFrame(dreadWreck), 'hulk', { layer: 'L2_GroundUnits', silhouette: true, replaces: 'v8b_s10_wreck' });
  for (const n of [1, 2, 3]) {
    add(`dmg_${n}`, toFrame(loadNb3(`dmg_${n}`)), 'scar', { layer: 'L2_GroundUnits', silhouette: false });
  }
  add('shadow', silhouette(toFrame(mid)), 'shadow', { layer: 'L2_GroundUnits', silhouette: true });

  // Angular crimson/gunmetal broadside turrets (Track L metalwork — zero cartoon-glove turrets!)
  const livery: Livery = { paint: 'livery_red', trim: gold, signal: heat, facets: 10 };
  const twinMesh = battery('sovereign_twin', -1, livery);
  const lanceMesh = battery('sovereign_lance', 1, livery);
  const compactTurret = (f: Frame): Frame => {
    // Center-crop 68x68 Track L gunSpec tightly to 52x52 (zero clipped pixels, packs 16 dirs in 1 row!)
    const W = 52, H = 52;
    const ox = Math.floor((f.w - W) / 2);
    const oy = Math.floor((f.h - H) / 2);
    const cropped = cropRect({ width: f.w, height: f.h, data: f.rgba }, ox, oy, W, H);
    return toFrame(cropped);
  };
  dirSets.push({ base: `${prefix}broadside_turret`, count: 16, replaces: `${prefix}broadside_turret_live` });
  for (let d = 0; d < 16; d++) {
    const tf = compactTurret(direction(twinMesh, d));
    add(`broadside_turret_d${String(d).padStart(2, '0')}`, tf, 'turret', {
      ax: 26, ay: 28, layer: 'L2_GroundUnits', silhouette: true, extra: { dir: d, dirs: 16 },
    });
  }
  add('broadside_lance_live', compactTurret(direction(lanceMesh, 8)), 'turret', {
    ax: 26, ay: 28, layer: 'L2_GroundUnits', silhouette: true,
  });
  add('broadside_turret_wreck', render(brokenSocket(-1, 101, 13, 'livery_red'), spec(36, 36)), 'wreck', {
    layer: 'L2_GroundUnits', silhouette: false,
  });
  add('broadside_lance_wreck', render(brokenSocket(1, 102, 13, 'livery_red'), spec(36, 36)), 'wreck', {
    layer: 'L2_GroundUnits', silhouette: false,
  });

  // Form 1 Bridge Tower & Engine Nacelle Pods (NB3 _live + _wreck)
  add('bridge_tower_live', toFrame(loadNb3('bridge_tower_live')), 'part', { layer: 'L2_GroundUnits', silhouette: true });
  add('bridge_tower_wreck', toFrame(loadNb3('bridge_tower_wreck')), 'wreck', { layer: 'L2_GroundUnits', silhouette: false });
  add('nacelle_pod_live', toFrame(loadNb3('nacelle_pod_live')), 'part', { layer: 'L2_GroundUnits', silhouette: true });
  add('nacelle_pod_wreck', toFrame(loadNb3('nacelle_pod_wreck')), 'wreck', { layer: 'L2_GroundUnits', silhouette: false });

  // ── FORM 2: Aegis Core + 6 Orbiting Royal Prism Satellites ────────────────
  for (let k = 0; k < 3; k++) {
    add(`aegis_core_shell_${k}`, toFrame(loadNb3(`aegis_core_shell_${k}`)), 'core', {
      silhouette: true,
      ...(k === 0 ? { replaces: `${prefix}aegis_core_shell` } : {}),
    });
  }
  for (const n of [1, 2, 3]) {
    add(`aegis_core_dmg_${n}`, toFrame(loadNb3(`aegis_core_dmg_${n}`)), 'scar', { silhouette: false });
  }
  add('aegis_core_wreck', toFrame(loadNb3('aegis_core_wreck')), 'hulk', { silhouette: true });

  for (let k = 0; k < 4; k++) {
    add(`prism_sat_${k}`, toFrame(loadNb3(`prism_sat_${k}`)), 'part', {
      silhouette: true, extra: { frame: k, frames: 4 },
    });
  }
  add('prism_sat_wreck', toFrame(loadNb3('prism_sat_wreck')), 'wreck', { silhouette: false });

  for (let k = 0; k < 4; k++) {
    add(`piece_shell_${k}`, toFrame(loadNb3(`piece_shell_${k}`)), 'piece', { silhouette: true });
  }

  // Track L core reactor states + shutters for Form 1/2 transition bays
  for (const state of ['locked', 'bay', 'exposed'] as const) {
    const rSpec: RenderSpec = { ...spec(42, 42), oblique: 0 };
    add(`core_${state}`, render(reactor(state, 12, livery), rSpec), 'core', { silhouette: true });
  }
  for (const s of sides) {
    add(s < 0 ? 'shutter_l' : 'shutter_r', render(leaf(s, 12, livery), { ...spec(14, 24), oblique: 0 }), 'shutter', {
      silhouette: false,
    });
  }

  // ── FORM 3: Crimson Sovereign Ace — Rival Mech ────────────────────────────
  dirSets.push({ base: `${prefix}ace`, count: 8, replaces: `${prefix}ace_live` });
  for (let d = 0; d < 8; d++) {
    add(`ace_d${String(d).padStart(2, '0')}`, toFrame(loadNb3(`ace_d${String(d).padStart(2, '0')}`)), 'ace', {
      silhouette: true, extra: { dir: d, dirs: 8 },
    });
  }
  add('ace_b0', toFrame(loadNb3('ace_b0')), 'ace', { silhouette: true, extra: { bank: 0 } });
  add('ace_bm1', toFrame(loadNb3('ace_bm1')), 'ace', { silhouette: true, extra: { bank: -1 } });
  add('ace_bp1', toFrame(loadNb3('ace_bp1')), 'ace', { silhouette: true, extra: { bank: 1 } });
  add('ace_dash', toFrame(loadNb3('ace_dash')), 'ace', { silhouette: true });
  add('ace_wreck', toFrame(loadNb3('ace_wreck')), 'hulk', { silhouette: true });
  for (let k = 0; k < 3; k++) {
    add(`ace_slash_${k}`, makeAceSlashFrame(k), 'fx', { ax: 48, ay: 8, silhouette: false, extra: { frame: k, frames: 3 } });
  }
  for (let k = 0; k < 4; k++) {
    add(`piece_crown_${k}`, crownPiece(k), 'piece', { silhouette: true });
  }

  // ── Living-Rig VFX (6-frame smoke, soot, bigsoot, fire + overdrive_veins + plumes) ──
  for (let k = 0; k < 3; k++) {
    add(`overdrive_veins_${k}`, overdriveVeins(k), 'fx', {
      silhouette: false,
      ...(k === 0 ? { replaces: `${prefix}overdrive_veins` } : {}),
    });
  }
  for (let k = 0; k < 6; k++) {
    add(`smoke_${k}`, smoke(k), 'fx', { silhouette: false });
    add(`soot_${k}`, soot(k, false), 'fx', { silhouette: false });
    add(`bigsoot_${k}`, soot(k, true), 'fx', { silhouette: false });
    add(`fire_${k}`, bossFire6(k), 'fx', { ax: 6, ay: 15, silhouette: false });
  }
  for (let k = 0; k < 4; k++) {
    add(`blaze_${k}`, fire(k, true), 'fx', { ax: 9, ay: 25, silhouette: false });
    add(`thruster_${k}`, plume(k, false), 'fx', { ax: 10, ay: 23, silhouette: false });
    add(`afterburner_${k}`, plume(k, true), 'fx', { ax: 10, ay: 43, silhouette: false });
    add(`trail_${k}`, trail(k), 'fx', { ax: 3, ay: 55, silhouette: false });
    add(`cloud_${k}`, cloudPuff(k), 'fx', { silhouette: false });
  }
  for (let v = 0; v < 2; v++) add(`scorch_${v}`, scorch(v), 'fx', { silhouette: false });
  for (let v = 0; v < 4; v++) add(`debris_${v}`, debris(v, livery.paint, livery.trim), 'fx', { silhouette: false });
  for (let k = 0; k < 3; k++) add(`spark_${k}`, makeSparkYellow(k), 'fx', { silhouette: false });

  add('heat', glow(false, 15), 'fx', { silhouette: false });
  add('corona', glow(true, 15), 'fx', { silhouette: false });
  add('glow_red', colorGlow('livery_red', 6), 'fx', { silhouette: false });
  add('glow_amber', colorGlow('core_amber', 8), 'fx', { silhouette: false });
  add('glow_cyan', colorGlow('jets_cyan', 7), 'fx', { silhouette: false });
  add('lamp_off', lamp('crane_gunmetal', false), 'fx', { ax: 1, ay: 1, silhouette: false });
  add('lamp_red_on', lamp('livery_red', true), 'fx', { ax: 1, ay: 1, silhouette: false });
  add('lamp_amber_on', lamp('core_amber', true), 'fx', { ax: 1, ay: 1, silhouette: false });
  add('lamp_cyan_on', lamp('jets_cyan', true), 'fx', { ax: 1, ay: 1, silhouette: false });
  add('lamp_white_on', lamp('livery_ivory', true), 'fx', { ax: 1, ay: 1, silhouette: false });

  // Audit EVERY sprite strictly before packing
  const machineColors = new Set<string>();
  let maxColorsBig = 0, maxColorsSmall = 0;
  for (const it of items) {
    const a = auditAsset({ width: it.frame.w, height: it.frame.h, data: it.frame.rgba });
    if (a.opaquePixels === 0) throw new Error(`${it.id} is empty`);
    if (a.semiAlphaPixels !== 0) throw new Error(`${it.id} has ${a.semiAlphaPixels} semi-alpha px`);
    if (a.orphans !== 0) throw new Error(`${it.id} has ${a.orphans} orphans`);
    if (a.forbiddenMagenta !== 0) throw new Error(`${it.id} has ${a.forbiddenMagenta} forbidden magenta px`);
    const big = it.tags.some((t) => ['hull', 'hulk', 'scar', 'piece'].includes(t));
    const cap = big ? 24 : 16;
    if (a.uniqueColors > cap) throw new Error(`${it.id} has ${a.uniqueColors} > ${cap} colors`);
    if (big) maxColorsBig = Math.max(maxColorsBig, a.uniqueColors);
    else maxColorsSmall = Math.max(maxColorsSmall, a.uniqueColors);
    for (const c of a.colors) {
      if (!ALLOWED_UNITS.has(c)) throw new Error(`${it.id} has off-palette color ${c}`);
      if (!it.tags.some((t) => ['fx', 'hulk', 'piece'].includes(t))) machineColors.add(c);
    }
  }
  if (machineColors.size > 32) {
    throw new Error(`core-s10-boss machine colors ${machineColors.size} > 32`);
  }

  const { png, placed } = packSheet(items, 1024);
  const sheetImg = readPngFromBuffer(png);
  if (sheetImg.width > 1024 || sheetImg.height > 1024) {
    throw new Error(`core-s10-boss sheet ${sheetImg.width}x${sheetImg.height} exceeds 1024x1024!`);
  }
  const imageSha256 = createHash('sha256').update(png).digest('hex');
  const manifest = {
    version: 1,
    generator: 'tools/spritegen v2 (boss_s10_crimson_sovereign NB3 3-Form Finale)',
    image: 'sheet.png',
    imageSha256,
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
      ...(it.extra ?? {}),
    })),
  };
  const manifestStr = JSON.stringify(manifest, null, 1) + '\n';
  const mappingMd = buildBossMappingMd(manifest, sheetImg.width, sheetImg.height, machineColors.size);
  return {
    items,
    dirSets,
    png,
    sheetImg,
    manifest,
    manifestStr,
    mappingMd,
    stats: {
      spriteCount: items.length,
      width: sheetImg.width,
      height: sheetImg.height,
      machineColors: machineColors.size,
      maxColorsBig,
      maxColorsSmall,
      imageSha256,
    },
  };
}

function readPngFromBuffer(buf: Uint8Array): RgbaImg {
  // Fast deterministic header check via png.mjs decodePng
  const w = (buf[16]! << 24) | (buf[17]! << 16) | (buf[18]! << 8) | buf[19]!;
  const h = (buf[20]! << 24) | (buf[21]! << 16) | (buf[22]! << 8) | buf[23]!;
  return { width: w >>> 0, height: h >>> 0, data: new Uint8Array(0) };
}

function buildBossMappingMd(
  manifest: { imageSha256: string; sprites: readonly { id: string; w: number; h: number; layer: string; tags: string[] }[] },
  sheetW: number,
  sheetH: number,
  machineColors: number,
): string {
  return [
    '# `assets/sprites/core-s10-boss/`: Core Sector 10 Final Boss `boss_s10_crimson_sovereign` (NB3 3-Form Transforming Finale)',
    '',
    '**S-10 CRIMSON SOVEREIGN** (Apex Overlord, Core V2): 3-Form Transforming Stratosphere Finale — zero Otakebi clone!',
    `Built offline deterministically from committed 1× NB3 plates in \`nb3_sources/*.png\` + Track L metalwork/VFX via:`,
    '```bash',
    'node tools/spritegen/buildCoreS10Boss.ts',
    'node tools/spritegen/buildCoreS10Boss.ts --check',
    '```',
    '',
    `Sheet: \`${sheetW}×${sheetH}\` (\`<= 1024×1024\`), \`${manifest.sprites.length}\` sprites, \`${machineColors}\` machine colors (\`<= 32\`), \`pixelScale: 1\`, \`0\` orphans, \`0\` forbidden magenta, binary alpha.`,
    '',
    '## 3-Form Inventory',
    '',
    '| Form / Group | Sprite IDs | Dimensions | Notes |',
    '|---|---|---|---|',
    '| **Form 1 (600 px Stratosphere Dreadnought)** | `v8b_s10_dread_bow`, `v8b_s10_dread_mid` (`replaces: v8b_s10_hull`), `v8b_s10_dread_stern`, `v8b_s10_dread_wreck` (`replaces: v8b_s10_wreck`), `v8b_s10_shadow` | `220×200` each (600 px stacked) | Modular NB3 bow/mid/stern flagship plates + livery-preserving diagonal breakup hulk |',
    '| **Form 1 Damage & Hardpoints** | `v8b_s10_dmg_1..3` (`220×200`), `v8b_s10_broadside_turret_d00..d15` (16-dir replacing `v8b_s10_broadside_turret_live`), `v8b_s10_broadside_lance_live`, `v8b_s10_broadside_turret_wreck`, `v8b_s10_broadside_lance_wreck`, `v8b_s10_bridge_tower_live/_wreck` (`68×76`), `v8b_s10_nacelle_pod_live/_wreck` (`44×72`) | `52×52` turrets, `68×76` bridge, `44×72` nacelles | NB3 diff-scar damage tiers + angular octagonal crimson/gunmetal broadside batteries (zero cartoon-glove turrets) |',
    '| **Form 2 (Aegis Core + 6 Prism Satellites)** | `v8b_s10_aegis_core_shell_0..2` (`replaces: v8b_s10_aegis_core_shell`), `v8b_s10_aegis_core_dmg_1..3`, `v8b_s10_aegis_core_wreck`, `v8b_s10_prism_sat_0..3`, `v8b_s10_prism_sat_wreck`, `v8b_s10_piece_shell_0..3`, `v8b_s10_core_locked/bay/exposed`, `v8b_s10_shutter_l/r` | `92×88` core, `28×28` prism sats, `36×36` shell pieces | Multi-tier peeling armored shell + 4-frame faceted crystal funnels + falling carapace debris |',
    '| **Form 3 (Crimson Sovereign Ace Mech)** | `v8b_s10_ace_d00..d07` (8-dir replacing `v8b_s10_ace_live`), `v8b_s10_ace_b0/bm1/bp1`, `v8b_s10_ace_dash`, `v8b_s10_ace_slash_0..2`, `v8b_s10_ace_wreck`, `v8b_s10_piece_crown_0..3` | `44×48` ace, `96×56` slash arc, `44×44` crown | Rival ace mech w/ 8-dir + 3-bank + dash + 120° crescent plasma wing-blade arc + tumbling imperial crown |',
    '| **Living-Rig VFX** | `v8b_s10_smoke_0..5`, `v8b_s10_soot_0..5`, `v8b_s10_bigsoot_0..5`, `v8b_s10_fire_0..5`, `v8b_s10_overdrive_veins_0..2` (`replaces: v8b_s10_overdrive_veins`), `v8b_s10_blaze_0..3`, `v8b_s10_thruster_0..3`, `v8b_s10_afterburner_0..3`, `v8b_s10_trail_0..3`, `v8b_s10_cloud_0..3`, `v8b_s10_scorch_0..1`, `v8b_s10_debris_0..3`, `v8b_s10_spark_0..2`, `v8b_s10_lamp_*`, `v8b_s10_glow_*`, `v8b_s10_heat`, `v8b_s10_corona` | various | Complete stateless 6-frame smoke/soot/fire & overdrive FX kit |',
    '',
  ].join('\n');
}

export function verifyS10Dossier(): { uniqueColors: number; orphans: number; bossPx: number; goldRatioBoss: number; goldRatioTotal: number } {
  const img: RgbaImg = readPng(DOSSIER_PATH);
  if (img.width !== 64 || img.height !== 40) throw new Error(`Dossier size ${img.width}x${img.height} !== 64x40`);
  const a = auditAsset(img);
  if (a.semiAlphaPixels !== 0) throw new Error(`Dossier has ${a.semiAlphaPixels} semi-alpha px`);
  if (a.forbiddenMagenta !== 0) throw new Error(`Dossier has ${a.forbiddenMagenta} magenta px`);
  if (a.orphans !== 0) throw new Error(`Dossier has ${a.orphans} orphans`);
  if (a.uniqueColors > 16) throw new Error(`Dossier has ${a.uniqueColors} > 16 colors`);

  const bgCols = new Set(['#0b0d1a', '#11151e', '#1a2030', '#252c39', '#38445a', '#e2483a']);
  const goldCols = new Set<string>();
  for (const k of ['brass_bronze', 'livery_ochre', 'pickup_gold', 'marking_yellow']) {
    for (const c of UNITS[k] as string[]) goldCols.add(c.toLowerCase());
  }
  const rgbAt = (x: number, y: number) => {
    const o = (y * 64 + x) * 4;
    return [img.data[o]!, img.data[o + 1]!, img.data[o + 2]!] as const;
  };
  const eq = (x: number, y: number, exp: readonly [number, number, number], label: string) => {
    const got = rgbAt(x, y);
    if (got[0] !== exp[0] || got[1] !== exp[1] || got[2] !== exp[2]) {
      throw new Error(`Dossier ${label} at (${x},${y}): got [${got}], expected [${exp}]`);
    }
  };
  eq(0, 0, [11, 13, 26], 'outer border');
  eq(2, 2, [11, 13, 26], 'vignette bg');
  eq(8, 10, [26, 32, 48], 'radar grid');
  eq(3, 3, [0xe2, 0x48, 0x3a], 'TL L-bracket');
  eq(60, 36, [0xe2, 0x48, 0x3a], 'BR L-bracket');

  let bossPx = 0, goldPx = 0;
  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 64; x++) {
      const [r, g, b] = rgbAt(x, y);
      const hx = rgbToHex(r, g, b);
      if (x >= 2 && x <= 61 && y >= 2 && y <= 37 && !bgCols.has(hx)) {
        if (x < 7 || x > 56 || y < 5 || y > 34) {
          throw new Error(`Dossier boss pixel (${x},${y}) ${hx} outside safe inset [7..56]x[5..34]`);
        }
        bossPx++;
        if (goldCols.has(hx)) goldPx++;
      }
    }
  }
  if (bossPx <= 400) throw new Error(`Dossier bossPx ${bossPx} <= 400`);
  const goldRatioBoss = goldPx / bossPx;
  const goldRatioTotal = goldPx / (64 * 40);
  if (goldRatioBoss > 0.2 || goldRatioTotal > 0.2) {
    throw new Error(`Dossier gold ratio too high: boss=${goldRatioBoss.toFixed(3)}, total=${goldRatioTotal.toFixed(3)}`);
  }
  return { uniqueColors: a.uniqueColors, orphans: a.orphans, bossPx, goldRatioBoss, goldRatioTotal };
}

export function writeSovereignV2Pack(opts: { ingestRaw?: boolean; check?: boolean; preview?: boolean } = {}): void {
  if (opts.ingestRaw) {
    ingestBossRawPlates();
  }
  const built = buildSovereignV2Pack();
  // Check the legacy NB3 source independently of the W3A PixelLab portrait.
  const dossierSrcRaw = readPng(DOSSIER_SRC_PATH);
  const dossierSrcColors = new Array<string>(DOSSIER_W * DOSSIER_H);
  for (let i = 0; i < dossierSrcColors.length; i++) {
    const o = i * 4;
    dossierSrcColors[i] = rgbToHex(dossierSrcRaw.data[o]!, dossierSrcRaw.data[o + 1]!, dossierSrcRaw.data[o + 2]!);
  }
  const bgProt = new Uint8Array(DOSSIER_W * DOSSIER_H);
  for (let y = 0; y < DOSSIER_H; y++) {
    for (let x = 0; x < DOSSIER_W; x++) {
      if (x < 7 || x > 56 || y < 5 || y > 34) bgProt[y * DOSSIER_W + x] = 1;
    }
  }
  consolidateS10DossierColors(dossierSrcColors);
  cleanDossierOrphans(dossierSrcColors, bgProt);
  const dossierSrc = dossierColorsToImg(dossierSrcColors);
  const dossierSrcPng = encodePng(dossierSrc);
  const portrait = readPng(join(BOSS_PL_SRC_DIR, 'boss_s10_crimson_sovereign.png'));
  const dossierFinalPng = encodePng(frameS10Dossier(composePlDossierSource(portrait)));

  const dossiers = [[DOSSIER_SRC_PATH, dossierSrcPng], [DOSSIER_PATH, dossierFinalPng]] as const;
  if (opts.check) {
    checkSpriteSheet('core-s10-boss', readFileSync(join(PACK_DIR, 'sheet.png')), built.png,
      readFileSync(join(PACK_DIR, 'manifest.json'), 'utf8'), built.manifestStr);
    if (readFileSync(join(PACK_DIR, 'MAPPING.md'), 'utf8') !== built.mappingMd) throw new Error('core-s10-boss/MAPPING.md differs');
    for (const [path, png] of dossiers) {
      const result = pngPixelsEqual(readFileSync(path), png);
      if (!result.equal) throw new Error(`${path}: ${result.reason}`);
    }
    const dAudit = verifyS10Dossier();
    console.log(
      `dossier audit: colors=${dAudit.uniqueColors}/16, orphans=${dAudit.orphans}, bossPx=${dAudit.bossPx}, ` +
      `goldBoss=${(dAudit.goldRatioBoss * 100).toFixed(1)}%`,
    );
    return;
  }

  mkdirSync(PACK_DIR, { recursive: true });
  writeFileSync(join(PACK_DIR, 'sheet.png'), built.png);
  writeFileSync(join(PACK_DIR, 'manifest.json'), built.manifestStr);
  writeFileSync(join(PACK_DIR, 'MAPPING.md'), built.mappingMd);
  for (const [path, png] of dossiers) {
    if (!existsSync(path) || !pngPixelsEqual(readFileSync(path), png).equal) writeFileSync(path, png);
  }
  const dAudit = verifyS10Dossier();

  if (opts.preview) {
    mkdirSync(PREVIEW_DIR, { recursive: true });
    writePng(join(PREVIEW_DIR, 'core-s10-boss-dossier-6x.png'), scaleNearest(readPng(DOSSIER_PATH), 6));
  }

  console.log(
    `boss_s10_crimson_sovereign: ${built.stats.spriteCount} sprites, ${built.stats.width}x${built.stats.height}, ` +
    `machineColors=${built.stats.machineColors}/32, maxBig=${built.stats.maxColorsBig}/24, maxSmall=${built.stats.maxColorsSmall}/16, ` +
    `sha256=${built.stats.imageSha256}`,
  );
  console.log(
    `dossier_boss_s10_crimson_sovereign: colors=${dAudit.uniqueColors}/16, orphans=${dAudit.orphans}, ` +
    `bossPx=${dAudit.bossPx}, goldBoss=${(dAudit.goldRatioBoss * 100).toFixed(1)}%`,
  );
}
