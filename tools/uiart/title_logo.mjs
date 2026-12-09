// Fire Sharker — Title Screen Arcade Marquee Logo builder ('FIRE SHARKER', exact 234x66).
// Deterministic, 100% palette-locked to assets/ui/title/palette.json, binary alpha (0/255), zero magenta.
// Authored from Nano Banana 3 via tools/artgen/nb3.mjs into committed 1x source `assets/ui/title/sources/nb3_logo_clean.png`.
// Scales cleanly by integer `--px` (2x @ 720p/800p/900p, 3x @ 1080p, 4x @ 1440p).
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, writePng } from '../gfx/png.mjs';
import {
  buildPaletteEntries,
  hexToRgb,
  isForbiddenMagenta,
  rgbToHex,
} from '../artgen/clean.mjs';
import {
  auditAsset,
  chromaSalientSnap,
  cropToAlpha,
  decodeImageAny,
  eliminateAllOrphans,
  floodKeyBackground,
} from '../artgen/nb3.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PALETTE_PATH = join(ROOT, 'assets/ui/title/palette.json');
const CLEAN_SOURCE_PATH = join(ROOT, 'assets/ui/title/sources/nb3_logo_clean.png');
const OUTPUT_LOGO_PATH = join(ROOT, 'assets/ui/title/logo.png');

export const LOGO_WIDTH = 234;
export const LOGO_HEIGHT = 66;

const PAL = JSON.parse(readFileSync(PALETTE_PATH, 'utf8'));
const ALLOWED_HEX = new Set(Object.values(PAL.groups).flat().map((h) => h.toLowerCase()));
const OUTLINE_RGB = hexToRgb(PAL.groups.outline[0]); // #0b0d1a

// Curated metallic-chrome + molten-fire + crimson ramp strictly drawn from assets/ui/title/palette.json
// (excludes sea/olive/muted taupe tones so chrome stays pure silver-steel and flames stay vivid solar gold).
const LOGO_SNAP_HEX = [
  ...PAL.groups.outline,
  ...PAL.groups.steel,
  PAL.groups.cream_ivory[2], // #f2e8cc
  PAL.groups.cream_ivory[3], // #fafaf4
  ...PAL.groups.livery_red,
  ...PAL.groups.flame,
];

/** Remove tiny disconnected opaque specks (< minArea px) before outlining. */
function removeTinyIslands(img, minArea = 6) {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  const vis = new Uint8Array(w * h);
  const q = new Int32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (vis[i] || data[i * 4 + 3] < 128) continue;
    let head = 0;
    let tail = 0;
    vis[i] = 1;
    q[tail++] = i;
    while (head < tail) {
      const cur = q[head++];
      const x = cur % w;
      const y = (cur - x) / w;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const ni = ny * w + nx;
          if (!vis[ni] && data[ni * 4 + 3] >= 128) {
            vis[ni] = 1;
            q[tail++] = ni;
          }
        }
      }
    }
    if (tail < minArea) {
      for (let k = 0; k < tail; k++) {
        const o = q[k] * 4;
        data[o] = 0;
        data[o + 1] = 0;
        data[o + 2] = 0;
        data[o + 3] = 0;
      }
    }
  }
  return { width: w, height: h, data };
}

/** Center `inner` inside `W x H` and apply a crisp 1px `#0b0d1a` 8-connected exterior outline. */
function frameWithExteriorOutline(inner, W = LOGO_WIDTH, H = LOGO_HEIGHT) {
  const out = new Uint8Array(W * H * 4);
  const ox = Math.floor((W - inner.width) / 2);
  const oy = Math.floor((H - inner.height) / 2);

  for (let y = 0; y < inner.height; y++) {
    for (let x = 0; x < inner.width; x++) {
      const si = (y * inner.width + x) * 4;
      if (inner.data[si + 3] < 128) continue;
      const dx = ox + x;
      const dy = oy + y;
      if (dx < 0 || dy < 0 || dx >= W || dy >= H) continue;
      const di = (dy * W + dx) * 4;
      out[di] = inner.data[si];
      out[di + 1] = inner.data[si + 1];
      out[di + 2] = inner.data[si + 2];
      out[di + 3] = 255;
    }
  }

  const snap = out.slice();
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (snap[i + 3] >= 128) continue;
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= H) continue;
        for (let dx = -1; dx <= 1 && !near; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= W) continue;
          if (snap[(ny * W + nx) * 4 + 3] >= 128) near = true;
        }
      }
      if (near) {
        out[i] = OUTLINE_RGB[0];
        out[i + 1] = OUTLINE_RGB[1];
        out[i + 2] = OUTLINE_RGB[2];
        out[i + 3] = 255;
      }
    }
  }

  return { width: W, height: H, data: out };
}

/** Validate exact 234x66 dimensions, binary alpha (0/255), palette.json membership, and 0 forbidden magenta. */
export function validateTitleLogoImage(img, label = 'nb3_logo_clean.png') {
  if (img.width !== LOGO_WIDTH || img.height !== LOGO_HEIGHT) {
    throw new Error(`${label}: expected ${LOGO_WIDTH}x${LOGO_HEIGHT}, got ${img.width}x${img.height}`);
  }
  const { width, height, data } = img;
  const out = new Uint8Array(width * height * 4);
  let opaqueCount = 0;
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    const a = data[o + 3];
    if (a === 0) {
      // Normalize fully transparent pixels to zeroed RGBA for deterministic SHA-256
      continue;
    }
    if (a !== 255) {
      throw new Error(`${label}: semi-transparent pixel (alpha=${a}) at index ${i}`);
    }
    const r = data[o];
    const g = data[o + 1];
    const b = data[o + 2];
    const hx = rgbToHex(r, g, b).toLowerCase();
    if (!ALLOWED_HEX.has(hx)) {
      throw new Error(`${label}: off-palette colour ${hx} not in assets/ui/title/palette.json`);
    }
    if (isForbiddenMagenta(r, g, b)) {
      throw new Error(`${label}: forbidden magenta colour ${hx} detected`);
    }
    out[o] = r;
    out[o + 1] = g;
    out[o + 2] = b;
    out[o + 3] = 255;
    opaqueCount++;
  }
  if (opaqueCount === 0) {
    throw new Error(`${label}: image contains zero opaque pixels`);
  }
  return { width, height, data: out };
}

/**
 * Deterministically convert a raw Nano Banana 3 marquee generation into the cleaned 1x 234x66 logo PNG.
 * Pipeline: decodeImageAny -> floodKeyBackground -> cropToAlpha -> chromaSalientSnap (preserving aspect inside 232x64)
 * -> removeTinyIslands -> frameWithExteriorOutline (1px #0b0d1a) -> eliminateAllOrphans -> validateTitleLogoImage.
 */
export function cleanRawTitleLogo(rawPath) {
  const raw = decodeImageAny(rawPath);
  const keyed = floodKeyBackground(raw, { tol: 28 });
  const cropped = cropToAlpha(keyed, { alphaThreshold: 128 });
  const innerMaxW = LOGO_WIDTH - 2;
  const innerMaxH = LOGO_HEIGHT - 2;
  const scale = Math.min(innerMaxW / cropped.width, innerMaxH / cropped.height);
  const targetW = Math.max(1, Math.round(cropped.width * scale));
  const targetH = Math.max(1, Math.round(cropped.height * scale));
  const palEntries = buildPaletteEntries(LOGO_SNAP_HEX);

  let snapped = chromaSalientSnap(cropped, targetW, targetH, palEntries, {
    lWeight: 1.22,
    chromaWeight: 1.40,
    saliencyChroma: 64,
    saliencyLuma: 220,
    saliencyFrac: 0.28,
    alphaCoverage: 0.44,
    zeroOrphans: false,
  });
  snapped = removeTinyIslands(snapped, 6);
  let framed = frameWithExteriorOutline(snapped, LOGO_WIDTH, LOGO_HEIGHT);
  framed = eliminateAllOrphans(framed);
  return validateTitleLogoImage(framed, rawPath);
}

/**
 * Build the master 'FIRE SHARKER' arcade pixel-art logotype deterministically from
 * committed 1x cleaned source `assets/ui/title/sources/nb3_logo_clean.png`.
 * Master dimensions: 234 x 66 logical px (scales cleanly by integer `--px`).
 */
export function buildTitleLogo() {
  if (!existsSync(CLEAN_SOURCE_PATH)) {
    throw new Error(`Missing cleaned title logo source: ${CLEAN_SOURCE_PATH}`);
  }
  const raw = readPng(CLEAN_SOURCE_PATH);
  return validateTitleLogoImage(raw, 'assets/ui/title/sources/nb3_logo_clean.png');
}

// Optional CLI: `--from-raw <path>` regenerates nb3_logo_clean.png + logo.png; `--write` writes logo.png; `--check` verifies.
const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const args = process.argv.slice(2);
  const fromRawIdx = args.indexOf('--from-raw');
  if (fromRawIdx >= 0) {
    const rawPath = args[fromRawIdx + 1];
    if (!rawPath) throw new Error('Usage: node tools/uiart/title_logo.mjs --from-raw <raw-image-path>');
    const cleaned = cleanRawTitleLogo(rawPath);
    mkdirSync(dirname(CLEAN_SOURCE_PATH), { recursive: true });
    writePng(CLEAN_SOURCE_PATH, cleaned);
    writePng(OUTPUT_LOGO_PATH, cleaned);
    const st = auditAsset(cleaned);
    console.log(
      `Cleaned title logo -> sources/nb3_logo_clean.png & logo.png (${st.width}x${st.height}, ${st.uniqueColors} cols, ${st.forbiddenMagenta} magenta, ${st.semiAlphaPixels} semi-alpha)`,
    );
  } else if (args.includes('--write')) {
    const logo = buildTitleLogo();
    writePng(OUTPUT_LOGO_PATH, logo);
    const st = auditAsset(logo);
    console.log(
      `Wrote assets/ui/title/logo.png (${st.width}x${st.height}, ${st.uniqueColors} cols, ${st.forbiddenMagenta} magenta, ${st.semiAlphaPixels} semi-alpha)`,
    );
  } else if (args.includes('--check')) {
    const expected = buildTitleLogo();
    const actual = validateTitleLogoImage(readPng(OUTPUT_LOGO_PATH), 'assets/ui/title/logo.png');
    if (expected.data.length !== actual.data.length) {
      throw new Error('logo.png byte length mismatch against nb3_logo_clean.png');
    }
    for (let i = 0; i < expected.data.length; i++) {
      if (expected.data[i] !== actual.data[i]) {
        throw new Error(`logo.png pixel mismatch at byte ${i}`);
      }
    }
    const st = auditAsset(actual);
    console.log(
      `Title logo --check passed (${st.width}x${st.height}, ${st.uniqueColors} cols, ${st.forbiddenMagenta} magenta, ${st.semiAlphaPixels} semi-alpha).`,
    );
  }
}
