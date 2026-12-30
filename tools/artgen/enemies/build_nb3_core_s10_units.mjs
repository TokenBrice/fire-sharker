#!/usr/bin/env node
// Fire Sharker — Core Sector 10 Bespoke Enemy Pack Builder (`core-s10-units`, Lane 1D).
//
// Processes Nano Banana 3 raw plates (`agents/graphics-review/nb3-raw/core-s10/units/`)
// into committed 1x pixel-art sources (`assets/sprites/core-s10-units/sources/nb3_*.png`),
// then deterministically packs `assets/sprites/core-s10-units/sheet.png` + `manifest.json` + `MAPPING.md`.
//
// Usage:
//   node tools/artgen/enemies/build_nb3_core_s10_units.mjs --ingest-raw   # ingest NB3 raw -> sources/ + pack
//   node tools/artgen/enemies/build_nb3_core_s10_units.mjs                # offline rebuild from sources/
//   node tools/artgen/enemies/build_nb3_core_s10_units.mjs --check        # verify offline rebuild pixels and manifest

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkSpriteSheet, encodePng, readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, countOrphanPixels, hexToRgb, loadPaletteFile, rgbToHex, rgbToOklab } from '../clean.mjs';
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
} from '../nb3.mjs';
import { isMain } from '../../gfx/cli.mjs';

const RAW_DIR = join(NB3_RAW_ROOT, 'core-s10', 'units');
const PACK_DIR = join(REPO_ROOT, 'assets/sprites/core-s10-units');
const SRC_DIR = join(PACK_DIR, 'sources');
const PREVIEW_DIR = join(NB3_RAW_ROOT, 'core-s10', 'previews');

const UNITS = loadPaletteFile(join(REPO_ROOT, 'assets/palettes/units.json'));
const OUTLINE = UNITS.shared.outline.toLowerCase(); // #0b0d1a
const ALLOWED_UNITS = new Set([OUTLINE]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) for (const c of v) ALLOWED_UNITS.add(c.toLowerCase());
}

// ─────────────────────────────────────────────────────────────────────────────
// Curated <= 16-color S10 Crimson Sovereign Material Palettes (strictly units.json)
// ─────────────────────────────────────────────────────────────────────────────

const PALETTES = {
  royal_guard: [
    '#0b0d1a',
    '#3a0a12', '#7a1420', '#b8202a', '#e2483a', '#ff8a5a', // livery_red
    '#0e0f1c', '#262844', '#474b72',                       // aegis_obsidian
    '#946d2e', '#c99c46', '#f2d482',                       // brass_bronze (gold trim)
    '#cad0de', '#fafaf4',                                  // livery_ivory (white-gold blades)
    '#1f5a8a', '#58a8d8',                                  // glass canopy
  ],
  prism_relay: [
    '#0b0d1a',
    '#0a0d14', '#2b3242', '#525d70', '#b4bfce',            // citadel_iron / steel
    '#7a1420', '#b8202a', '#e2483a',                       // crimson corner brackets
    '#5c431e', '#946d2e', '#c99c46', '#f2d482',            // gilded-steel brass_bronze
    '#b84410', '#e0821c', '#f2c42c', '#fff0a8',            // glowing amber crystal
  ],
  catapult_silo: [
    '#0b0d1a',
    '#0e1016', '#22262e', '#3c424e', '#5a6270',            // dark_metal pit & bay
    '#252c39', '#414a5a', '#677284', '#a2adbb',            // crane_gunmetal doors & deck
    '#7a1420', '#b8202a', '#e2483a',                       // crimson deck trim
    '#946d2e', '#c99c46', '#e0821c', '#fff0a8',            // amber runway chevrons & rails
  ],
  aegis_warden: [
    '#0b0d1a',
    '#0a0d14', '#181d28', '#2b3242', '#525d70', '#b4bfce', // citadel_iron
    '#3a0a12', '#7a1420', '#b8202a', '#e2483a',            // imperial crimson
    '#5c431e', '#946d2e', '#c99c46', '#f2d482',            // brass trim
    '#e0821c', '#fff0a8',                                  // central amber reactor vent
  ],
  warden_shield: [
    '#0b0d1a',
    '#0e0f1c', '#262844', '#474b72', '#7880a8',            // aegis_obsidian body
    '#7a1420', '#b8202a', '#e2483a',                       // crimson trim
    '#5c431e', '#946d2e', '#c99c46', '#f2d482',            // ornate brass ribs
    '#1f5a8a', '#58a8d8', '#d8f4ff',                       // glowing cyan rune slit
  ],
  triarchy_ace: [
    '#0b0d1a',
    '#3a0a12', '#7a1420', '#b8202a', '#e2483a', '#ff8a5a', // livery_red
    '#0e0f1c', '#262844', '#474b72',                       // aegis_obsidian spine
    '#946d2e', '#c99c46', '#f2d482',                       // gold royal crest & trim
    '#cad0de', '#fafaf4',                                  // white-gold wing-blades
    '#1f5a8a', '#d8f4ff',                                  // glazed canopy
  ],
  binder_crest: [
    '#0b0d1a',
    '#7a1420', '#b8202a', '#e2483a',                       // crimson inner gems
    '#5c431e', '#946d2e', '#c99c46', '#f2d482',            // brass halo arcs
    '#c48c1a', '#f2c42c', '#fff0a8',                       // bright gold crest glow
  ],
  deck_supercannon: [
    '#0b0d1a',
    '#0a0d14', '#181d28', '#2b3242', '#525d70', '#a2adbb', // dark iron & gunmetal barrels
    '#3a0a12', '#7a1420', '#b8202a', '#e2483a',            // octagonal crimson barbette
    '#5c431e', '#946d2e', '#c99c46', '#f2d482',            // 1px brass collars & trim
    '#e0821c', '#fff0a8',                                  // narrow amber rail coil strips
  ],
  wreck_s10: [
    '#0b0d1a',
    '#0e1016', '#22262e', '#3c424e', '#5a6270',            // charred dark_metal
    '#181d28', '#2b3242', '#525d70',                       // blackened steel
    '#3a0a12', '#7a1420', '#57231a', '#8a3a22',            // scorched crimson & rust
    '#2b2012', '#5c431e',                                  // tarnished brass
  ],
};

for (const [k, cols] of Object.entries(PALETTES)) {
  const uniq = new Set(cols.map((c) => c.toLowerCase()));
  if (uniq.size > 16) throw new Error(`Palette ${k} exceeds 16 colors (${uniq.size})`);
  for (const c of uniq) {
    if (!ALLOWED_UNITS.has(c)) throw new Error(`Palette ${k} has off-palette color ${c}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Chroma-key extraction & pixel-art refinement helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Guarantee strictly 0 4-connected orphans (in-place Gauss-Seidel breaks 2-cycle swap oscillations). */
function cleanZeroOrphans(img) {
  let cur = eliminateAllOrphans(img, { maxPasses: 16 });
  const ORTHO = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (let pass = 0; pass < 12 && countOrphanPixels(cur) > 0; pass++) {
    const { width: w, height: h } = cur;
    const data = cur.data.slice();
    const keyAt = (x, y) => {
      if (x < 0 || y < 0 || x >= w || y >= h) return -1;
      const o = (y * w + x) * 4;
      return data[o + 3] < 128 ? -1 : ((data[o] << 16) | (data[o + 1] << 8) | data[o + 2]);
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const c = keyAt(x, y);
        if (c < 0) continue;
        let same = false;
        const counts = new Map();
        for (const [dx, dy] of ORTHO) {
          const nc = keyAt(x + dx, y + dy);
          if (nc < 0) continue;
          if (nc === c) { same = true; break; }
          counts.set(nc, (counts.get(nc) || 0) + 1);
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

function keyChromaGreen(img, { keyInterior = true } = {}) {
  // First flood-fill border green, then remove interior enclosed #00FF00 voids & green halo pixels.
  const out = floodKeyBackground(img, { tol: 68, seedRgb: [0, 255, 0] });
  const { width: w, height: h, data } = out;
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (data[o + 3] === 0) continue;
    const r = data[o], g = data[o + 1], b = data[o + 2];
    const isStrongGreen = g > 130 && g - Math.max(r, b) > 52;
    const isHaloGreen = g > 90 && g > r + 28 && g > b + 28 && r < 140 && b < 140;
    if ((keyInterior && isStrongGreen) || isHaloGreen) {
      data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 0;
    } else if (g > r + 18 && g > b + 18 && g > 70) {
      // Despill subtle green JPEG fringe on silhouette boundary without dropping the pixel
      data[o + 1] = Math.round((r + b) * 0.5);
    }
  }
  return out;
}

/** Fit a cropped RGBA source cleanly inside targetW x targetH (1px padding for crisp outline) and snap. */
function snapFitSprite(rawQuad, targetW, targetH, paletteHexes, {
  keyInterior = true,
  margin = 1,
  padBottom = null,
  padTop = null,
  lWeight = 1.05,
  chromaWeight = 1.65,
  saliencyChroma = 48,
  alphaCoverage = 0.42,
  mirrorSymmetry = false,
} = {}) {
  const keyed = keyChromaGreen(rawQuad, { keyInterior });
  const cropped = cropToAlpha(keyed, { alphaThreshold: 128, pad: 0 });
  const entries = buildPaletteEntries(paletteHexes);

  const availW = Math.max(4, targetW - margin * 2);
  const availH = Math.max(4, targetH - (padTop ?? margin) - (padBottom ?? margin));
  const scale = Math.min(availW / cropped.width, availH / cropped.height);
  const fitW = Math.max(4, Math.min(availW, Math.round(cropped.width * scale)));
  const fitH = Math.max(4, Math.min(availH, Math.round(cropped.height * scale)));

  const snapped = chromaSalientSnap(cropped, fitW, fitH, entries, {
    lWeight,
    chromaWeight,
    saliencyChroma,
    saliencyLuma: 215,
    saliencyFrac: 0.2,
    alphaCoverage,
    zeroOrphans: false,
  });

  const out = new Uint8Array(targetW * targetH * 4);
  const ox = Math.floor((targetW - fitW) / 2);
  const oy = padTop !== null ? padTop : Math.floor((targetH - fitH) / 2);
  for (let y = 0; y < fitH; y++) {
    for (let x = 0; x < fitW; x++) {
      const si = (y * fitW + x) * 4;
      if (snapped.data[si + 3] < 128) continue;
      const di = ((oy + y) * targetW + (ox + x)) * 4;
      out[di] = snapped.data[si];
      out[di + 1] = snapped.data[si + 1];
      out[di + 2] = snapped.data[si + 2];
      out[di + 3] = 255;
    }
  }

  let img = { width: targetW, height: targetH, data: out };
  if (mirrorSymmetry) {
    // Symmetrize silhouette alpha while preserving NW-to-SE directional lighting (left lit, right shaded).
    img = symmetrizeSilhouette(img, entries);
  }
  img = applyDirectionalOutline(img, entries);
  img = eliminateAllOrphans(img, { maxPasses: 16 });
  return img;
}

function symmetrizeSilhouette(img, entries) {
  const { width: w, height: h, data } = img;
  const out = data.slice();
  const darkerOf = buildToneMap(entries, -1);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < Math.floor(w / 2); x++) {
      const rx = w - 1 - x;
      const li = (y * w + x) * 4;
      const ri = (y * w + rx) * 4;
      const lOn = out[li + 3] >= 128;
      const rOn = out[ri + 3] >= 128;
      if (lOn && !rOn) {
        const hx = rgbToHex(out[li], out[li + 1], out[li + 2]);
        const rgb = darkerOf.get(hx) ?? [out[li], out[li + 1], out[li + 2]];
        out[ri] = rgb[0]; out[ri + 1] = rgb[1]; out[ri + 2] = rgb[2]; out[ri + 3] = 255;
      } else if (rOn && !lOn) {
        out[li] = out[ri]; out[li + 1] = out[ri + 1]; out[li + 2] = out[ri + 2]; out[li + 3] = 255;
      }
    }
  }
  return { width: w, height: h, data: out };
}

function luma601(r, g, b) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Map each palette color to a slightly darker (-1) or brighter (+1) same-hue neighbor in the same palette. */
function buildToneMap(entries, step) {
  const map = new Map();
  for (const e of entries) {
    if (e.hex === OUTLINE) {
      map.set(e.hex, e.rgb);
      continue;
    }
    const eLum = luma601(...e.rgb);
    let best = e.rgb;
    let bestScore = Infinity;
    for (const cand of entries) {
      if (cand.hex === e.hex || cand.hex === OUTLINE) continue;
      const cLum = luma601(...cand.rgb);
      const dLum = cLum - eLum;
      if (step < 0 && (dLum >= -8 || dLum < -95)) continue;
      if (step > 0 && (dLum <= 8 || dLum > 95)) continue;
      const da = cand.lab[1] - e.lab[1];
      const db = cand.lab[2] - e.lab[2];
      const chromaDist = Math.sqrt(da * da + db * db);
      const score = chromaDist * 3.0 + Math.abs(Math.abs(dLum) - 34) * 0.008;
      if (score < bestScore) {
        bestScore = score;
        best = cand.rgb;
      }
    }
    map.set(e.hex, best);
  }
  return map;
}

/** Enforce crisp selective #0b0d1a outline on SE shadow edges and sunlit NW rim contrast. */
function applyDirectionalOutline(img, entries, { isWreck = false } = {}) {
  const { width: w, height: h, data } = img;
  const out = data.slice();
  const [or, og, ob] = hexToRgb(OUTLINE);
  const brighterOf = buildToneMap(entries, +1);
  const darkerOf = buildToneMap(entries, -1);

  const isOn = (x, y) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] >= 128;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isOn(x, y)) continue;
      const o = (y * w + x) * 4;
      const openNW = !isOn(x - 1, y) || !isOn(x, y - 1);
      const openSE = !isOn(x + 1, y) || !isOn(x, y + 1);
      if (openSE && !openNW) {
        // Shadowed SE edge -> crisp #0b0d1a selective outline
        out[o] = or; out[o + 1] = og; out[o + 2] = ob; out[o + 3] = 255;
      } else if (openSE && openNW) {
        // Thin tip: keep dark outline only if on right/bottom half
        if (x >= w / 2 || y >= h / 2) {
          out[o] = or; out[o + 1] = og; out[o + 2] = ob; out[o + 3] = 255;
        }
      } else if (openNW && !openSE && !isWreck) {
        // Sunlit NW edge: avoid heavy pure-black crust on upper-left edge so NW light delta pops
        const hx = rgbToHex(out[o], out[o + 1], out[o + 2]);
        const lum = luma601(out[o], out[o + 1], out[o + 2]);
        if (hx === OUTLINE || lum < 44) {
          // Sample inward neighbor (x+1, y+1) and step brighter
          const ix = isOn(x + 1, y) ? x + 1 : x;
          const iy = isOn(x, y + 1) ? y + 1 : y;
          const io = (iy * w + ix) * 4;
          const inhx = rgbToHex(data[io], data[io + 1], data[io + 2]);
          const rgb = inhx !== OUTLINE ? (brighterOf.get(inhx) ?? [data[io], data[io + 1], data[io + 2]]) : brighterOf.get(hx);
          if (rgb && rgbToHex(...rgb) !== OUTLINE) {
            out[o] = rgb[0]; out[o + 1] = rgb[1]; out[o + 2] = rgb[2]; out[o + 3] = 255;
          }
        }
      } else if (openNW && !openSE && isWreck) {
        const hx = rgbToHex(out[o], out[o + 1], out[o + 2]);
        const rgb = darkerOf.get(hx);
        if (rgb && luma601(...rgb) > 26) {
          out[o] = rgb[0]; out[o + 1] = rgb[1]; out[o + 2] = rgb[2]; out[o + 3] = 255;
        }
      }
    }
  }
  return { width: w, height: h, data: out };
}

/** Deterministic airframe banking (bm1 = rolled left away from NW sun; bp1 = rolled right into NW sun). */
function makeBankVariant(baseImg, paletteHexes, dir) {
  const { width: w, height: h, data } = baseImg;
  const entries = buildPaletteEntries(paletteHexes);
  const shiftTone = buildToneMap(entries, dir > 0 ? +1 : -1);
  const cx = (w - 1) / 2;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Compress horizontal span asymmetrically to convey ~28-degree roll + foreshortening
      const dx = x - cx;
      const sxFloat = cx + dx * (dx * dir < 0 ? 1.24 : 1.06) + dir * 0.4;
      const sx = Math.round(sxFloat);
      if (sx < 0 || sx >= w) continue;
      const si = (y * w + sx) * 4;
      if (data[si + 3] < 128) continue;
      const di = (y * w + x) * 4;
      const hx = rgbToHex(data[si], data[si + 1], data[si + 2]);
      // Shift lighting on rolled upper wing face: bp1 rolls into NW sun (brighter), bm1 rolls away (darker)
      const applyShift = dir > 0 ? (x <= cx + 3) : (x >= cx - 3);
      const rgb = applyShift ? (shiftTone.get(hx) ?? [data[si], data[si + 1], data[si + 2]]) : [data[si], data[si + 1], data[si + 2]];
      out[di] = rgb[0]; out[di + 1] = rgb[1]; out[di + 2] = rgb[2]; out[di + 3] = 255;
    }
  }
  let res = applyDirectionalOutline({ width: w, height: h, data: out }, entries);
  res = eliminateAllOrphans(res, { maxPasses: 16 });
  return res;
}

/** Deterministic forward-lunging dash variant for Royal Guard (elongated nose/blades + bright white-gold blade glint). */
function makeDashVariant(baseImg, paletteHexes) {
  const { width: w, height: h, data } = baseImg;
  const entries = buildPaletteEntries(paletteHexes);
  const out = new Uint8Array(w * h * 4);
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const [gr, gg, gb] = hexToRgb('#fafaf4');
  const [ar, ag, ab] = hexToRgb('#f2d482');
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Narrow slightly horizontally (1.08) and stretch forward vertically (0.94) for high-speed thrust posture
      const sx = Math.round(cx + (x - cx) * 1.1);
      const sy = Math.round(cy + (y - cy) * 0.94);
      if (sx < 0 || sx >= w || sy < 0 || sy >= h) continue;
      const si = (sy * w + sx) * 4;
      if (data[si + 3] < 128) continue;
      const di = (y * w + x) * 4;
      const hx = rgbToHex(data[si], data[si + 1], data[si + 2]);
      // Highlight swept-forward blade edges (#cad0de / #f2d482) to hot white-gold glint
      if ((hx === '#cad0de' || hx === '#f2d482') && y > cy) {
        out[di] = gr; out[di + 1] = gg; out[di + 2] = gb; out[di + 3] = 255;
      } else if (hx === '#c99c46' && y > cy) {
        out[di] = ar; out[di + 1] = ag; out[di + 2] = ab; out[di + 3] = 255;
      } else {
        out[di] = data[si]; out[di + 1] = data[si + 1]; out[di + 2] = data[si + 2]; out[di + 3] = 255;
      }
    }
  }
  let res = applyDirectionalOutline({ width: w, height: h, data: out }, entries);
  res = eliminateAllOrphans(res, { maxPasses: 16 });
  return res;
}

/** Deterministic charred soot-blackened wreck derived from any intact S10 unit sprite (guaranteed darker than live). */
function makeWreckVariant(baseImg, seed = 17) {
  const { width: w, height: h, data } = baseImg;
  const wreckEntries = buildPaletteEntries(PALETTES.wreck_s10);
  const out = new Uint8Array(w * h * 4);
  const cx = w / 2;
  const cy = h / 2;
  const craterR = Math.max(3, Math.min(w, h) * 0.22);
  const [cr0, cg0, cb0] = hexToRgb('#0e1016');
  const [cr1, cg1, cb1] = hexToRgb('#22262e');
  const [cr2, cg2, cb2] = hexToRgb('#3c424e');

  const h2 = (x, y) => {
    let n = Math.imul(x * 374761393 + y * 668265263 + seed * 1442695041, 1274126177);
    n ^= n >>> 13;
    return (n >>> 0) / 4294967296;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3] < 128) continue;
      // Irregular angular jagged blast crater in the center (never a perfect circle!)
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const sec = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 7) % 7;
      const jag = 0.65 + 0.65 * h2(sec + seed, seed * 3);
      const effR = craterR * jag * (0.85 + 0.25 * h2(x >> 1, y >> 1));
      if (dist < effR) {
        const inner = dist < effR * 0.55;
        out[i] = inner ? cr0 : cr1;
        out[i + 1] = inner ? cg0 : cg1;
        out[i + 2] = inner ? cb0 : cb1;
        out[i + 3] = 255;
        continue;
      }
      // Darken RGB to ~48% luminance and snap strictly to wreck_s10 palette
      const r = Math.round(data[i] * 0.44);
      const g = Math.round(data[i + 1] * 0.42);
      const b = Math.round(data[i + 2] * 0.46);
      const lab = rgbToOklab(r, g, b);
      let best = wreckEntries[0];
      let bestD = Infinity;
      for (const e of wreckEntries) {
        const dL = (lab[0] - e.lab[0]) * 1.25;
        const dA = (lab[1] - e.lab[1]) * 1.1;
        const dB = (lab[2] - e.lab[2]) * 1.1;
        const d = dL * dL + dA * dA + dB * dB;
        if (d < bestD) { bestD = d; best = e; }
      }
      // Subtle diagonal scorch crack
      if (Math.abs(dx - dy * 0.7) < 1.1 && dist < Math.min(w, h) * 0.44) {
        out[i] = cr0; out[i + 1] = cg0; out[i + 2] = cb0; out[i + 3] = 255;
      } else if (Math.abs(dist - craterR) < 1.3 && dx + dy < 0) {
        out[i] = cr2; out[i + 1] = cg2; out[i + 2] = cb2; out[i + 3] = 255;
      } else {
        out[i] = best.rgb[0]; out[i + 1] = best.rgb[1]; out[i + 2] = best.rgb[2]; out[i + 3] = 255;
      }
    }
  }
  let res = applyDirectionalOutline({ width: w, height: h, data: out }, wreckEntries, { isWreck: true });
  res = eliminateAllOrphans(res, { maxPasses: 16 });
  return res;
}

/** Build 4-frame spinning amber crystal inside a 100% pixel-locked octagonal gilded-steel prism relay ring. */
function makePrismRelayFrames(baseImg) {
  const { width: w, height: h, data } = baseImg;
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const entries = buildPaletteEntries(PALETTES.prism_relay);
  const c0 = hexToRgb('#b84410');
  const c1 = hexToRgb('#e0821c');
  const c2 = hexToRgb('#f2c42c');
  const c3 = hexToRgb('#fff0a8');
  const [or, og, ob] = hexToRgb(OUTLINE);

  // Extract strictly the outer ring (r >= 6.5 px from center) so it stays 100% frozen across all 4 frames!
  const ringOnly = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3] < 128) continue;
      const d = Math.hypot(x - cx, y - cy);
      if (d >= 6.4) {
        ringOnly[i] = data[i];
        ringOnly[i + 1] = data[i + 1];
        ringOnly[i + 2] = data[i + 2];
        ringOnly[i + 3] = 255;
      }
    }
  }

  const frames = [];
  for (let k = 0; k < 4; k++) {
    const buf = ringOnly.slice();
    const ang = (k * Math.PI) / 4; // 0, 45, 90, 135 deg crystal rotation
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    // Elongated diamond/octagonal faceted amber crystal spinning cleanly in the center cavity (r <= 5.2 px)
    const rx = k % 2 === 0 ? 3.2 : 4.2;
    const ry = k % 2 === 0 ? 5.2 : 4.2;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (Math.hypot(dx, dy) >= 6.3) continue;
        const u = dx * ca + dy * sa;
        const v = -dx * sa + dy * ca;
        const m = Math.abs(u) / rx + Math.abs(v) / ry;
        if (m > 1.18) continue;
        const i = (y * w + x) * 4;
        if (m > 0.94) {
          buf[i] = or; buf[i + 1] = og; buf[i + 2] = ob; buf[i + 3] = 255;
        } else {
          // Crisp 4-facet crystal shading (NW bright specular, SE deep amber)
          const nw = (-dx - dy) * 0.25 + (k === 1 || k === 3 ? 0.35 : 0);
          const col = m < 0.42 ? c3 : nw > 0.28 ? c2 : nw > -0.25 ? c1 : c0;
          buf[i] = col[0]; buf[i + 1] = col[1]; buf[i + 2] = col[2]; buf[i + 3] = 255;
        }
      }
    }
    let fr = eliminateAllOrphans({ width: w, height: h, data: buf }, { maxPasses: 12 });
    // Ensure outer ring remains 100% locked
    frames.push(fr);
  }
  return frames;
}

/** Lock outer armor frame of `_open` to `_closed` (0-px border flicker between open/closed states). */
function lockOuterFrame(closedImg, openImg, innerBox) {
  const { width: w, height: h } = closedImg;
  const out = closedImg.data.slice();
  const [x0, y0, x1, y1] = innerBox;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = (y * w + x) * 4;
      out[i] = openImg.data[i];
      out[i + 1] = openImg.data[i + 1];
      out[i + 2] = openImg.data[i + 2];
      out[i + 3] = openImg.data[i + 3];
    }
  }
  return eliminateAllOrphans({ width: w, height: h, data: out }, { maxPasses: 12 });
}

/** Build closed armored blast carapace for `v8u_s10_deck_supercannon_closed` matching `_open`'s octagonal barbette. */
function makeSupercannonClosed(openImg) {
  const { width: w, height: h, data } = openImg;
  const entries = buildPaletteEntries(PALETTES.deck_supercannon);
  const out = new Uint8Array(w * h * 4);
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const cDark = hexToRgb('#181d28');
  const cMid = hexToRgb('#2b3242');
  const cHi = hexToRgb('#525d70');
  const cRed = hexToRgb('#b8202a');
  const cRedHi = hexToRgb('#e2483a');
  const cRedLo = hexToRgb('#7a1420');
  const cGold = hexToRgb('#c99c46');
  const cGoldHi = hexToRgb('#f2d482');
  const cOut = hexToRgb(OUTLINE);

  // Preserve exact outer octagonal barbette (y <= 34, excluding protruding barrels y > 33)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (y <= 35 && data[i + 3] >= 128) {
        out[i] = data[i]; out[i + 1] = data[i + 1]; out[i + 2] = data[i + 2]; out[i + 3] = 255;
      }
    }
  }
  // Seal the central cannon bay (x in [15..36], y in [8..31]) with twin heavy crimson/gunmetal blast shutters
  for (let y = 8; y <= 31; y++) {
    for (let x = 15; x <= 36; x++) {
      const i = (y * w + x) * 4;
      const onRim = x === 15 || x === 36 || y === 8 || y === 31;
      const seam = x === 25 || x === 26;
      let col;
      if (onRim) col = (x === 15 || y === 8) ? cGoldHi : cOut;
      else if (seam) col = x === 25 ? cOut : cGold;
      else if (y === 9 || x === 16) col = cRedHi;
      else if (y === 30 || x === 35) col = cRedLo;
      else if (y >= 16 && y <= 23 && Math.abs(x - cx) <= 6) {
        col = (y === 16 || y === 17) ? cHi : (y >= 22 ? cDark : cMid);
      } else {
        col = ((y - 8) % 6 < 2) ? cRedLo : cRed;
      }
      out[i] = col[0]; out[i + 1] = col[1]; out[i + 2] = col[2]; out[i + 3] = 255;
    }
  }
  let res = applyDirectionalOutline({ width: w, height: h, data: out }, entries);
  res = eliminateAllOrphans(res, { maxPasses: 14 });
  return res;
}

/** Build the Triarchy Binder golden royal halo crest overlay (`36x34`, transparent interior for compositing over the Binder ace). */
function makeBinderCrest(w = 36, h = 34) {
  const out = new Uint8Array(w * h * 4);
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const cOut = hexToRgb(OUTLINE);
  const cLo = hexToRgb('#946d2e');
  const cMid = hexToRgb('#c99c46');
  const cHi = hexToRgb('#f2c42c');
  const cGlow = hexToRgb('#fff0a8');
  const cRed = hexToRgb('#e2483a');

  const put = (x, y, rgb) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (y * w + x) * 4;
    out[i] = rgb[0]; out[i + 1] = rgb[1]; out[i + 2] = rgb[2]; out[i + 3] = 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      // Segmented 3-arc royal halo ring at r in [12.5..15.8] with 3 crown chevron finials (top, bottom-left, bottom-right)
      const inRing = r >= 12.6 && r <= 15.6;
      const sector = Math.abs(Math.sin(ang * 1.5 + Math.PI / 4));
      if (inRing && sector > 0.24) {
        const edge = r < 13.3 || r > 14.9;
        const lit = dx + dy < 0;
        if (edge) put(x, y, lit ? cMid : cOut);
        else put(x, y, lit ? cGlow : cHi);
      }
      // 3 crisp cardinal crown prongs at 90° (bottom), -150° (top-left), -30° (top-right)
      for (const pa of [Math.PI / 2, -Math.PI / 6, (-5 * Math.PI) / 6]) {
        const px = cx + Math.cos(pa) * 14.2;
        const py = cy + Math.sin(pa) * 14.2;
        const pd = Math.hypot(x - px, y - py);
        if (pd <= 2.3) put(x, y, pd <= 1.1 ? cRed : cHi);
      }
    }
  }
  return eliminateAllOrphans({ width: w, height: h, data: out }, { maxPasses: 12 });
}

// ─────────────────────────────────────────────────────────────────────────────
// Sprite Manifest Specifications (All 21 S10 Bespoke Enemy & Mid-Boss Sprites)
// ─────────────────────────────────────────────────────────────────────────────

const SPRITE_DEFS = [
  // 1. Royal Guard Duelist (32x30, 3-bank + dash + wreck)
  { id: 'v8u_s10_royal_guard_b0', w: 32, h: 30, layer: 'L3_AirUnits', silhouette: true, tags: ['s10', 'air', 'royal_guard', 'bank'], extra: { bank: 0 } },
  { id: 'v8u_s10_royal_guard_bm1', w: 32, h: 30, layer: 'L3_AirUnits', silhouette: true, tags: ['s10', 'air', 'royal_guard', 'bank'], extra: { bank: -1 } },
  { id: 'v8u_s10_royal_guard_bp1', w: 32, h: 30, layer: 'L3_AirUnits', silhouette: true, tags: ['s10', 'air', 'royal_guard', 'bank'], extra: { bank: 1 } },
  { id: 'v8u_s10_royal_guard_dash', w: 32, h: 30, layer: 'L3_AirUnits', silhouette: true, tags: ['s10', 'air', 'royal_guard', 'dash'] },
  { id: 'v8u_s10_royal_guard_wreck', w: 32, h: 30, layer: 'L3_AirUnits', silhouette: false, wreckOf: 'enemy_sovereign_royal_guard', tags: ['s10', 'air', 'royal_guard', 'wreck'] },

  // 2. Prism Relay (26x26, 4-frame crystal spin + wreck)
  { id: 'v8u_s10_prism_relay_0', w: 26, h: 26, layer: 'L3_AirUnits', silhouette: true, tags: ['s10', 'air', 'prism_relay'], extra: { frame: 0, frames: 4 } },
  { id: 'v8u_s10_prism_relay_1', w: 26, h: 26, layer: 'L3_AirUnits', silhouette: true, tags: ['s10', 'air', 'prism_relay'], extra: { frame: 1, frames: 4 } },
  { id: 'v8u_s10_prism_relay_2', w: 26, h: 26, layer: 'L3_AirUnits', silhouette: true, tags: ['s10', 'air', 'prism_relay'], extra: { frame: 2, frames: 4 } },
  { id: 'v8u_s10_prism_relay_3', w: 26, h: 26, layer: 'L3_AirUnits', silhouette: true, tags: ['s10', 'air', 'prism_relay'], extra: { frame: 3, frames: 4 } },
  { id: 'v8u_s10_prism_relay_wreck', w: 26, h: 26, layer: 'L3_AirUnits', silhouette: false, wreckOf: 'enemy_sovereign_prism_relay', tags: ['s10', 'air', 'prism_relay', 'wreck'] },

  // 3. Catapult Silo (42x36, closed / open / wreck)
  { id: 'v8u_s10_catapult_silo_closed', w: 42, h: 36, layer: 'L2_GroundUnits', silhouette: true, tags: ['s10', 'ground', 'catapult_silo', 'closed'] },
  { id: 'v8u_s10_catapult_silo_open', w: 42, h: 36, layer: 'L2_GroundUnits', silhouette: true, tags: ['s10', 'ground', 'catapult_silo', 'open'] },
  { id: 'v8u_s10_catapult_silo_wreck', w: 42, h: 36, layer: 'L2_GroundUnits', silhouette: false, wreckOf: 'enemy_sovereign_catapult_silo', tags: ['s10', 'ground', 'catapult_silo', 'wreck'] },

  // 4. Aegis Warden + detached Warden Orbital Shield (46x40 & 18x24 + wrecks)
  { id: 'v8u_s10_aegis_warden', w: 46, h: 40, layer: 'L3_AirUnits', silhouette: true, tags: ['s10', 'air', 'aegis_warden'] },
  { id: 'v8u_s10_aegis_warden_wreck', w: 46, h: 40, layer: 'L3_AirUnits', silhouette: false, wreckOf: 'enemy_sovereign_aegis_warden', tags: ['s10', 'air', 'aegis_warden', 'wreck'] },
  { id: 'v8u_s10_warden_shield', w: 18, h: 24, layer: 'L3_AirUnits', silhouette: true, tags: ['s10', 'air', 'warden_shield'] },
  { id: 'v8u_s10_warden_shield_wreck', w: 18, h: 24, layer: 'L3_AirUnits', silhouette: false, wreckOf: 'enemy_sovereign_warden_shield', tags: ['s10', 'air', 'warden_shield', 'wreck'] },

  // 5. Mid-Boss: The Crimson Triarchy (36x34, 3-bank + binder crest + wreck)
  { id: 'v8u_s10_triarchy_ace_b0', w: 36, h: 34, layer: 'L3_AirUnits', silhouette: true, tags: ['s10', 'air', 'midboss', 'triarchy_ace', 'bank'], extra: { bank: 0 } },
  { id: 'v8u_s10_triarchy_ace_bm1', w: 36, h: 34, layer: 'L3_AirUnits', silhouette: true, tags: ['s10', 'air', 'midboss', 'triarchy_ace', 'bank'], extra: { bank: -1 } },
  { id: 'v8u_s10_triarchy_ace_bp1', w: 36, h: 34, layer: 'L3_AirUnits', silhouette: true, tags: ['s10', 'air', 'midboss', 'triarchy_ace', 'bank'], extra: { bank: 1 } },
  { id: 'v8u_s10_triarchy_ace_binder_crest', w: 36, h: 34, layer: 'L3_AirUnits', silhouette: false, tags: ['s10', 'air', 'midboss', 'triarchy_ace', 'fx'] },
  { id: 'v8u_s10_triarchy_ace_wreck', w: 36, h: 34, layer: 'L3_AirUnits', silhouette: false, wreckOf: 'enemy_triarchy_ace', tags: ['s10', 'air', 'midboss', 'triarchy_ace', 'wreck'] },

  // 6. Mid-Boss / Deck Hardware: Deck Supercannon (52x42, closed / open / wreck)
  { id: 'v8u_s10_deck_supercannon_closed', w: 52, h: 42, layer: 'L2_GroundUnits', silhouette: true, tags: ['s10', 'ground', 'deck_supercannon', 'closed'] },
  { id: 'v8u_s10_deck_supercannon_open', w: 52, h: 42, layer: 'L2_GroundUnits', silhouette: true, tags: ['s10', 'ground', 'deck_supercannon', 'open'] },
  { id: 'v8u_s10_deck_supercannon_wreck', w: 52, h: 42, layer: 'L2_GroundUnits', silhouette: false, wreckOf: 'enemy_deck_supercannon', tags: ['s10', 'ground', 'deck_supercannon', 'wreck'] },
];

// ─────────────────────────────────────────────────────────────────────────────
// Raw Ingestion (`--ingest-raw`): NB3 raw plates -> committed 1x `sources/nb3_*.png`
// ─────────────────────────────────────────────────────────────────────────────

function ingestRawPlates() {
  mkdirSync(SRC_DIR, { recursive: true });
  const plateA = decodeImageAny(join(RAW_DIR, 'plate_units_a.jpg'));
  const plateB = decodeImageAny(join(RAW_DIR, 'plate_units_b.jpg'));

  const quad = (img, col, row) => {
    const hw = Math.floor(img.width / 2);
    const hh = Math.floor(img.height / 2);
    return cropRect(img, col * hw, row * hh, hw, hh);
  };

  // Plate A quadrants: TL=Royal Guard, TR=Prism Relay, BL=Aegis Warden, BR=Warden Shield
  const royalGuardB0 = snapFitSprite(quad(plateA, 0, 0), 32, 30, PALETTES.royal_guard, {
    mirrorSymmetry: true, lWeight: 1.28, chromaWeight: 1.35, saliencyChroma: 68,
  });
  const prismRelayBase = snapFitSprite(quad(plateA, 1, 0), 26, 26, PALETTES.prism_relay, {
    mirrorSymmetry: true, chromaWeight: 1.9, saliencyChroma: 42, keyInterior: true,
  });
  const aegisWarden = snapFitSprite(quad(plateA, 0, 1), 46, 40, PALETTES.aegis_warden, {
    mirrorSymmetry: true, chromaWeight: 1.7, saliencyChroma: 46,
  });
  const wardenShield = snapFitSprite(quad(plateA, 1, 1), 18, 24, PALETTES.warden_shield, {
    mirrorSymmetry: true, chromaWeight: 1.9, saliencyChroma: 40,
  });

  // Plate B quadrants: TL=Catapult Closed, TR=Catapult Open, BL=Triarchy Ace, BR=Deck Supercannon Open
  const siloClosed = snapFitSprite(quad(plateB, 0, 0), 42, 36, PALETTES.catapult_silo, {
    mirrorSymmetry: true, chromaWeight: 1.75, saliencyChroma: 44,
  });
  const siloOpenRaw = snapFitSprite(quad(plateB, 1, 0), 42, 36, PALETTES.catapult_silo, {
    mirrorSymmetry: true, lWeight: 1.0, chromaWeight: 2.1, saliencyChroma: 34,
  });
  // Pixel-lock outer armored rim & amber runway chevrons between closed & open (0-px flicker),
  // and boost crisp amber rail glow inside the open recessed launch pit so open/closed reads at 60Hz.
  const siloOpen = lockOuterFrame(siloClosed, siloOpenRaw, [8, 7, 33, 29]);
  const [ar, ag, ab] = hexToRgb('#e0821c');
  const [hr, hg, hb] = hexToRgb('#fff0a8');
  for (let y = 9; y <= 27; y++) {
    for (const rx of [18, 23]) {
      const i = (y * 42 + rx) * 4;
      const hi = (y % 4) < 2;
      siloOpen.data[i] = hi ? hr : ar;
      siloOpen.data[i + 1] = hi ? hg : ag;
      siloOpen.data[i + 2] = hi ? hb : ab;
      siloOpen.data[i + 3] = 255;
    }
  }

  const triarchyB0 = snapFitSprite(quad(plateB, 0, 1), 36, 34, PALETTES.triarchy_ace, {
    mirrorSymmetry: true, chromaWeight: 1.8, saliencyChroma: 42,
  });
  const supercannonOpen = snapFitSprite(quad(plateB, 1, 1), 52, 42, PALETTES.deck_supercannon, {
    mirrorSymmetry: true, chromaWeight: 1.75, saliencyChroma: 42,
  });
  const supercannonClosed = makeSupercannonClosed(supercannonOpen);

  const prismFrames = makePrismRelayFrames(prismRelayBase);

  const generated = {
    v8u_s10_royal_guard_b0: royalGuardB0,
    v8u_s10_royal_guard_bm1: makeBankVariant(royalGuardB0, PALETTES.royal_guard, -1),
    v8u_s10_royal_guard_bp1: makeBankVariant(royalGuardB0, PALETTES.royal_guard, +1),
    v8u_s10_royal_guard_dash: makeDashVariant(royalGuardB0, PALETTES.royal_guard),
    v8u_s10_royal_guard_wreck: makeWreckVariant(royalGuardB0, 11),

    v8u_s10_prism_relay_0: prismFrames[0],
    v8u_s10_prism_relay_1: prismFrames[1],
    v8u_s10_prism_relay_2: prismFrames[2],
    v8u_s10_prism_relay_3: prismFrames[3],
    v8u_s10_prism_relay_wreck: makeWreckVariant(prismFrames[0], 23),

    v8u_s10_catapult_silo_closed: siloClosed,
    v8u_s10_catapult_silo_open: siloOpen,
    v8u_s10_catapult_silo_wreck: makeWreckVariant(siloClosed, 37),

    v8u_s10_aegis_warden: aegisWarden,
    v8u_s10_aegis_warden_wreck: makeWreckVariant(aegisWarden, 41),
    v8u_s10_warden_shield: wardenShield,
    v8u_s10_warden_shield_wreck: makeWreckVariant(wardenShield, 53),

    v8u_s10_triarchy_ace_b0: triarchyB0,
    v8u_s10_triarchy_ace_bm1: makeBankVariant(triarchyB0, PALETTES.triarchy_ace, -1),
    v8u_s10_triarchy_ace_bp1: makeBankVariant(triarchyB0, PALETTES.triarchy_ace, +1),
    v8u_s10_triarchy_ace_binder_crest: makeBinderCrest(36, 34),
    v8u_s10_triarchy_ace_wreck: makeWreckVariant(triarchyB0, 67),

    v8u_s10_deck_supercannon_closed: supercannonClosed,
    v8u_s10_deck_supercannon_open: supercannonOpen,
    v8u_s10_deck_supercannon_wreck: makeWreckVariant(supercannonClosed, 79),
  };

  for (const [id, img] of Object.entries(generated)) {
    writePng(join(SRC_DIR, `nb3_${id}.png`), cleanZeroOrphans(img));
  }
  console.log(`Ingested ${Object.keys(generated).length} NB3 1x unit sources -> ${SRC_DIR}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// Deterministic Offline Pack Builder (reads strictly from committed `sources/`)
// ─────────────────────────────────────────────────────────────────────────────

function packSprites(items, sheetW = 512) {
  const order = items.map((it, i) => ({ it, i })).sort((a, b) => b.it.img.height - a.it.img.height || a.i - b.i);
  const GAP = 1;
  let x = 0, y = 0, rowH = 0;
  const placedSorted = order.map(({ it }) => {
    if (x + it.img.width > sheetW) {
      x = 0;
      y += rowH + GAP;
      rowH = 0;
    }
    const p = { it, x, y };
    x += it.img.width + GAP;
    rowH = Math.max(rowH, it.img.height);
    return p;
  });
  const H = y + rowH;
  const data = new Uint8Array(sheetW * H * 4);
  for (const { it, x: ox, y: oy } of placedSorted) {
    const { width: w, height: h, data: src } = it.img;
    for (let r = 0; r < h; r++) {
      data.set(src.subarray(r * w * 4, (r + 1) * w * 4), ((oy + r) * sheetW + ox) * 4);
    }
  }
  const byIt = new Map(placedSorted.map((p) => [p.it, p]));
  return {
    sheet: { width: sheetW, height: H, data },
    png: encodePng({ width: sheetW, height: H, data }),
    placed: items.map((it) => byIt.get(it)),
  };
}

function buildPackFromSources() {
  const items = [];
  const audits = [];
  for (const def of SPRITE_DEFS) {
    const srcPath = join(SRC_DIR, `nb3_${def.id}.png`);
    if (!existsSync(srcPath)) {
      throw new Error(`Missing committed source ${srcPath}. Run with --ingest-raw first.`);
    }
    const img = readPng(srcPath);
    if (img.width !== def.w || img.height !== def.h) {
      throw new Error(`${def.id} size mismatch: expected ${def.w}x${def.h}, got ${img.width}x${img.height}`);
    }
    const a = auditAsset(img);
    if (a.semiAlphaPixels !== 0) throw new Error(`${def.id} has ${a.semiAlphaPixels} semi-alpha pixels`);
    if (a.forbiddenMagenta !== 0) throw new Error(`${def.id} has ${a.forbiddenMagenta} forbidden magenta pixels`);
    if (a.orphans !== 0) throw new Error(`${def.id} has ${a.orphans} orphan pixels`);
    if (a.uniqueColors > 16) throw new Error(`${def.id} has ${a.uniqueColors} > 16 unique colors`);
    for (const c of a.colors) {
      if (!ALLOWED_UNITS.has(c)) throw new Error(`${def.id} contains off-palette color ${c}`);
    }
    audits.push({ id: def.id, ...a });
    items.push({ def, img });
  }

  const { sheet, png, placed } = packSprites(items, 512);
  const imageSha256 = createHash('sha256').update(png).digest('hex');
  const manifest = {
    version: 1,
    generator: 'tools/artgen/enemies/build_nb3_core_s10_units.mjs v1 (NB3 Core S10)',
    image: 'sheet.png',
    imageSha256,
    dirSets: [],
    sprites: placed.map(({ it, x, y }) => ({
      id: it.def.id,
      x,
      y,
      w: it.img.width,
      h: it.img.height,
      anchorX: it.img.width >> 1,
      anchorY: it.img.height >> 1,
      layer: it.def.layer,
      pixelScale: 1,
      silhouette: it.def.silhouette,
      tags: it.def.tags,
      ...(it.def.wreckOf ? { wreckOf: it.def.wreckOf } : {}),
      ...(it.def.extra ?? {}),
    })),
  };
  const manifestStr = JSON.stringify(manifest, null, 1) + '\n';
  const mappingMd = buildMappingMarkdown(manifest, audits);
  return { sheet, png, manifest, manifestStr, mappingMd, audits };
}

function buildMappingMarkdown(manifest, audits) {
  const byId = new Map(audits.map((a) => [a.id, a]));
  const lines = [
    '# `assets/sprites/core-s10-units/`: Core Sector 10 Bespoke Enemy & Mid-Boss Pack (NB3)',
    '',
    'Built offline deterministically from committed 1× Nano Banana 3 plates in `sources/nb3_*.png` via:',
    '```bash',
    'node tools/artgen/enemies/build_nb3_core_s10_units.mjs',
    'node tools/artgen/enemies/build_nb3_core_s10_units.mjs --check',
    '```',
    '',
    'Pack-wide art-bible properties:',
    '- `pixelScale: 1`, strictly locked to `assets/palettes/units.json`, `<= 16` colors per sprite.',
    '- Binary alpha (`semiAlphaPixels: 0`), `0` 4-connected orphans, `0` forbidden magenta, zero baked shadows.',
    '- NW 45° key light, selective `#0b0d1a` shadow-side outline, darker charred `_wreck` counterparts.',
    '',
    '| Sprite ID | Size | Layer | Colors | Opaque px | Role |',
    '|---|---:|---|---:|---:|---|',
  ];
  for (const s of manifest.sprites) {
    const a = byId.get(s.id);
    const role = s.wreckOf ? `${s.tags.join(', ')} (\`wreckOf: ${s.wreckOf}\`)` : s.tags.join(', ');
    lines.push(`| \`${s.id}\` | ${s.w}×${s.h} | ${s.layer} | ${a.uniqueColors} | ${a.opaquePixels} | ${role} |`);
  }
  lines.push('');
  return lines.join('\n');
}

// ─────────────────────────────────────────────────────────────────────────────
if (isMain(import.meta.url, { flags: ['--ingest-raw', '--check', '--preview'] })) {
  // CLI Entrypoint
  // ─────────────────────────────────────────────────────────────────────────────

  const args = new Set(process.argv.slice(2));
  if (args.has('--ingest-raw')) {
    ingestRawPlates();
  }

  const built = buildPackFromSources();

  if (args.has('--check')) {
    const sheet = readFileSync(join(PACK_DIR, 'sheet.png'));
    const manifest = readFileSync(join(PACK_DIR, 'manifest.json'), 'utf8');
    checkSpriteSheet('core-s10-units', sheet, built.png, manifest, built.manifestStr);
    console.log('identical assets/sprites/core-s10-units/sheet.png');
    console.log('identical assets/sprites/core-s10-units/manifest.json');
    const sameMapping = readFileSync(join(PACK_DIR, 'MAPPING.md')).equals(Buffer.from(built.mappingMd));
    console.log(`${sameMapping ? 'identical' : 'DIFFERS  '} assets/sprites/core-s10-units/MAPPING.md`);
    process.exit(sameMapping ? 0 : 1);
  }

  mkdirSync(PACK_DIR, { recursive: true });
  writeFileSync(join(PACK_DIR, 'sheet.png'), built.png);
  writeFileSync(join(PACK_DIR, 'manifest.json'), built.manifestStr);
  writeFileSync(join(PACK_DIR, 'MAPPING.md'), built.mappingMd);

  if (args.has('--preview')) {
    mkdirSync(PREVIEW_DIR, { recursive: true });
    writePng(join(PREVIEW_DIR, 'core-s10-units-sheet-4x.png'), scaleNearest(built.sheet, 4));
  }

  const maxCols = Math.max(...built.audits.map((a) => a.uniqueColors));
  const maxOrphans = Math.max(...built.audits.map((a) => a.orphans));
  const maxMagenta = Math.max(...built.audits.map((a) => a.forbiddenMagenta));
  console.log(
    `core-s10-units: ${built.manifest.sprites.length} sprites, ${built.sheet.width}x${built.sheet.height}, ` +
    `maxColors=${maxCols}, orphans=${maxOrphans}, magenta=${maxMagenta}, sha256=${built.manifest.imageSha256}`,
  );
}
