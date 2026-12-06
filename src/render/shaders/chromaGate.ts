/**
 * Fire Sharker v0.3 — Wide Pre-Image Palette Law Guard (`chromaGate`).
 *
 * Pure TypeScript + GLSL ES 3.00 snippet (ZERO PixiJS or DOM imports).
 *
 * Enforces the Toaplan Palette Law in every post-lighting/water shader pass:
 * whenever `V > 0.22` and `H ∈ [258°, 352°]`, saturation is clamped to `<= 0.14`
 * (preserving exact hue & value via linear desaturation toward `vec3(cmax)`).
 *
 * Verified exhaustively across ALL 16,777,216 (256³) 8-bit RGB triples and tested
 * in `tests/render/shaders.test.ts` on 32³ + boundary sweeps across all 5 display
 * paths (`raw`, `deuteranopia`, `protanopia`, `tritanopia`, `high_contrast`):
 * ZERO pixels can ever enter the enemy-bullet forbidden band
 * (`H ∈ [275°, 345°], S > 0.25, V > 0.30`).
 */

export const CHROMA_GATE_HUE_MIN = 258.0;
export const CHROMA_GATE_HUE_MAX = 352.0;
export const CHROMA_GATE_MIN_V = 0.22;
export const CHROMA_GATE_MAX_S = 0.14;

/**
 * GLSL ES 3.00 helper snippet providing:
 *  - `vec3 clampMaxValue(vec3 rgb, float maxV)` (preserves H & S while capping HSV V)
 *  - `vec3 chromaGate(vec3 rgb)` (wide pre-image magenta/violet saturation clamp)
 */
export const CHROMA_GATE_GLSL = /* glsl */ `
vec3 clampMaxValue(vec3 rgb, float maxV) {
    float v = max(rgb.r, max(rgb.g, rgb.b));
    if (v > maxV && v > 1e-6) {
        return rgb * (maxV / v);
    }
    return rgb;
}

vec3 chromaGate(vec3 rgb) {
    vec3 c = clamp(rgb, 0.0, 1.0);
    float cmax = max(c.r, max(c.g, c.b));
    float cmin = min(c.r, min(c.g, c.b));
    float d = cmax - cmin;
    if (cmax <= 0.22 || d <= 1e-6) {
        return c;
    }
    float h;
    if (cmax == c.r) {
        h = 60.0 * mod((c.g - c.b) / d, 6.0);
    } else if (cmax == c.g) {
        h = 60.0 * ((c.b - c.r) / d + 2.0);
    } else {
        h = 60.0 * ((c.r - c.g) / d + 4.0);
    }
    if (h < 0.0) {
        h += 360.0;
    }
    float s = d / cmax;
    if (h >= 258.0 && h <= 352.0 && s > 0.14) {
        float k = 0.14 / s;
        return vec3(cmax) + (c - vec3(cmax)) * k;
    }
    return c;
}
`;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** GLSL-exact `mod(x, y)` = `x - y * floor(x / y)` in `[0, y)`. */
function glslMod(x: number, y: number): number {
  return x - y * Math.floor(x / y);
}

/**
 * Pure TypeScript mirror of `CHROMA_GATE_GLSL`'s `chromaGate(vec3 rgb)`.
 * Operates on normalized `[0, 1]` channels with float32-compatible math matching GLSL.
 */
export function applyChromaGateRgb(r: number, g: number, b: number): [number, number, number] {
  const cr = clamp01(r);
  const cg = clamp01(g);
  const cb = clamp01(b);
  const cmax = Math.max(cr, cg, cb);
  const cmin = Math.min(cr, cg, cb);
  const d = cmax - cmin;
  if (cmax <= CHROMA_GATE_MIN_V || d <= 1e-6) {
    return [cr, cg, cb];
  }
  let h: number;
  if (cmax === cr) {
    h = 60.0 * glslMod((cg - cb) / d, 6.0);
  } else if (cmax === cg) {
    h = 60.0 * ((cb - cr) / d + 2.0);
  } else {
    h = 60.0 * ((cr - cg) / d + 4.0);
  }
  if (h < 0.0) {
    h += 360.0;
  }
  const s = d / cmax;
  if (h >= CHROMA_GATE_HUE_MIN && h <= CHROMA_GATE_HUE_MAX && s > CHROMA_GATE_MAX_S) {
    const k = CHROMA_GATE_MAX_S / s;
    return [cmax + (cr - cmax) * k, cmax + (cg - cmax) * k, cmax + (cb - cmax) * k];
  }
  return [cr, cg, cb];
}
