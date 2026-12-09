// Unified deterministic landmark cast-shadow pass (v0.8 wave 5, task a5, review item #18).
// Shared across ALL five decorative landmark packs (pilot-landmarks, classic_s1/s3/s6/s9-landmarks):
//   - Colour: #0b0d1a (cool neutral near-black, shared art-bible outline/shadow colour)
//   - Alpha:  150 (~59%, matching owner-approved Classic Stage 2 reference)
//   - Angle:  45 degrees lower-right (+dx, +dy with dx === dy)
//   - Length: height-based — `Math.round(h * LANDMARK_SHADOW_K)` for 3D / height-field meshes,
//             or `LANDMARK_SHADOW_TIERS` for flat / PixelLab silhouettes.
import { addHardCastShadow, hexToRgb } from './clean.mjs';

export const LANDMARK_SHADOW_HEX = '#0b0d1a';
export const LANDMARK_SHADOW_RGB = hexToRgb(LANDMARK_SHADOW_HEX);
export const LANDMARK_SHADOW_ALPHA = 150;
export const LANDMARK_SHADOW_K = 0.8;

/** Canonical 45-degree lower-right cast shadow length (px) by landmark height tier. */
export const LANDMARK_SHADOW_TIERS = Object.freeze({
  minimal: 3, // low ground clutter, wrecks, boats, jetties
  low: 4,     // low docks, piers, boathouses, supply dumps
  lowMed: 5,  // tents, wells, palm clusters
  medium: 6,  // standard buildings, warehouses, containers, radar, fallen obelisk, huts
  medTall: 7, // bastions, tall palm clusters
  tall: 8,    // watchtowers, nunatak peaks
});

/** Length (px along both +x and +y) for a height-field or 3D mesh pixel of height `h`. */
export function heightShadowLen(h, maxLen = 20) {
  if (h <= 0) return 0;
  return Math.min(maxLen, Math.max(1, Math.round(h * LANDMARK_SHADOW_K)));
}

/** Trim transparent border from an RGBA image. */
export function trimAlpha(img) {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (img.data[(y * img.width + x) * 4 + 3] === 0) continue;
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < x0) return { width: 1, height: 1, data: new Uint8Array(4) };
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const srcOff = ((y0 + y) * img.width + x0) * 4;
    data.set(img.data.subarray(srcOff, srcOff + w * 4), y * w * 4);
  }
  return { width: w, height: h, data };
}

/**
 * Strip existing translucent shadow pixels (0 < alpha < 255), trim to opaque body, and cast
 * a unified 45-degree lower-right hard cast shadow of length `len` in #0b0d1a @ 150.
 */
export function recastSilhouetteShadow(img, len) {
  const body = { width: img.width, height: img.height, data: img.data.slice() };
  for (let i = 0; i < body.data.length; i += 4) {
    if (body.data[i + 3] < 255) {
      body.data[i] = 0;
      body.data[i + 1] = 0;
      body.data[i + 2] = 0;
      body.data[i + 3] = 0;
    }
  }
  const trimmed = trimAlpha(body);
  return addHardCastShadow(trimmed, {
    dx: len,
    dy: len,
    shadowHex: LANDMARK_SHADOW_HEX,
    shadowAlpha: LANDMARK_SHADOW_ALPHA,
  });
}

/**
 * In-place deterministic normalisation of all translucent shadow pixels (0 < alpha < 255)
 * to #0b0d1a @ 150, preserving opaque body pixels and sprite bounds.
 */
export function normalizeShadowTint(img) {
  const out = { width: img.width, height: img.height, data: img.data.slice() };
  const [r, g, b] = LANDMARK_SHADOW_RGB;
  for (let i = 0; i < out.data.length; i += 4) {
    const a = out.data[i + 3];
    if (a > 0 && a < 255) {
      out.data[i] = r;
      out.data[i + 1] = g;
      out.data[i + 2] = b;
      out.data[i + 3] = LANDMARK_SHADOW_ALPHA;
    }
  }
  return out;
}
