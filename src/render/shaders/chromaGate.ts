/**
 * Fire Sharker v0.8 — Narrow Pre-Image Bullet-Band Guard (`chromaGate`).
 *
 * Pure TypeScript + GLSL ES 3.00 snippet (ZERO PixiJS or DOM imports).
 *
 * v0.8 colour law (IMPLEMENTATION_PLAN_V0.8.md §4): the gate protects only the enemy-bullet
 * forbidden band `H ∈ [280°, 340°], S > 0.55, V > 0.55` (`FORBIDDEN_BULLET_BAND`), so violet,
 * rose and crimson are usable again everywhere else. Only bullet-like pixels are touched.
 *
 * The trigger is the forbidden band plus its pre-image margin under the display matrices that
 * run AFTER this pass on filtered layers (L6 bullets are unfiltered): the high-contrast matrix
 * (gain 1.3, clamped) lifts `V > 0.53 → V > 0.55` and `S > 0.43 → S > 0.55` and its clamping
 * drifts hue up to ~9°; the daltonisation matrices drift hue ~6°. So pixels with
 * `H ∈ [270°, 350°], S > 0.43, V > 0.53` are desaturated to `S = 0.30` (exact hue & value kept).
 *
 * Proven in `tests/render/shaders.test.ts` (32³ cube + dense boundary sweep) across all 5
 * display paths (`raw`, `deuteranopia`, `protanopia`, `tritanopia`, `high_contrast`):
 * ZERO gated pixels can land in the forbidden band.
 */

export const CHROMA_GATE_HUE_MIN = 270.0;
export const CHROMA_GATE_HUE_MAX = 350.0;
export const CHROMA_GATE_MIN_S = 0.43;
export const CHROMA_GATE_MIN_V = 0.53;
export const CHROMA_GATE_MAX_S = 0.3;

/**
 * GLSL ES 3.00 helper snippet providing:
 *  - `vec3 clampMaxValue(vec3 rgb, float maxV)` (preserves H & S while capping HSV V)
 *  - `vec3 chromaGate(vec3 rgb)` (narrow bullet-band saturation clamp)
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
    // H in [270, 350] strictly requires green to be the unique minimum channel.
    if (c.g >= c.r || c.g >= c.b) {
        return c;
    }
    float cmax = max(c.r, c.b);
    float d = cmax - c.g;
    if (cmax <= 0.53 || d <= 1e-6) {
        return c;
    }
    float h = (cmax == c.r)
        ? 60.0 * mod((c.g - c.b) / d, 6.0)
        : 60.0 * ((c.r - c.g) / d + 4.0);
    if (h < 0.0) {
        h += 360.0;
    }
    float s = d / cmax;
    if (h >= 270.0 && h <= 350.0 && s > 0.43) {
        float k = 0.3 / s;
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
  if (cg >= cr || cg >= cb) {
    return [cr, cg, cb];
  }
  const cmax = Math.max(cr, cb);
  const d = cmax - cg;
  if (cmax <= CHROMA_GATE_MIN_V || d <= 1e-6) {
    return [cr, cg, cb];
  }
  let h = cmax === cr ? 60.0 * glslMod((cg - cb) / d, 6.0) : 60.0 * ((cr - cg) / d + 4.0);
  if (h < 0.0) {
    h += 360.0;
  }
  const s = d / cmax;
  if (h >= CHROMA_GATE_HUE_MIN && h <= CHROMA_GATE_HUE_MAX && s > CHROMA_GATE_MIN_S) {
    const k = CHROMA_GATE_MAX_S / s;
    return [cmax + (cr - cmax) * k, cmax + (cg - cmax) * k, cmax + (cb - cmax) * k];
  }
  return [cr, cg, cb];
}
