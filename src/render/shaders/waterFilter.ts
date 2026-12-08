/**
 * Fire Sharker v1.0 — WebGL2 6-Mode Water Caustic & Shimmer Filter (`L0b_Water`).
 *
 * - Runs exclusively on `L0b_Water` across all 6 `WaterShaderMode`s:
 *   `river` (0), `ocean` (1), `slag` (2), `oasis` (3), `ice` (4), `cloud_sea` (5).
 * - Uses deterministic sim time `(world.tick + alpha) / 60` wrapped modulo 3600s and wrapped scroll px.
 * - ALL Y spatial frequencies are exact integer multiples of `2π / 2048` so `uScrollPx` wraps
 *   `2047.99 → 0.0` with `C1` continuity (`delta < 0.01`).
 * - v0.8 colour law: caustic strength `<= 0.25`, HSV Value capped only by `maxValue` (the renderer passes
 *   `1.0`, `0.85` in `high_contrast`), post-shader Saturation `<= 0.90` (the terrain law ceiling), and
 *   every pixel passes through `chromaGate(vec3)` so water NEVER enters the `L6` bullet band.
 */
import { Filter, GlProgram, UniformGroup } from 'pixi.js';
import type { WaterShaderMode } from '@render/biomes';
import { CHROMA_GATE_GLSL, applyChromaGateRgb } from './chromaGate';

/** PixiJS v8 `defaultFilter.vert` in GLSL ES 3.00. */
export const DEFAULT_FILTER_VERT = /* glsl */ `#version 300 es
in vec2 aPosition;
out vec2 vTextureCoord;

uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;

vec4 filterVertexPosition(void) {
    vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
    position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
    position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
    return vec4(position, 0.0, 1.0);
}

vec2 filterTextureCoord(void) {
    return aPosition * (uOutputFrame.zw * uInputSize.zw);
}

void main(void) {
    gl_Position = filterVertexPosition();
    vTextureCoord = filterTextureCoord();
}
`;

/** Numeric mode index passed to `uWaterMode` in `WATER_FILTER_FRAG`. */
export const WATER_MODE_INDEX: Readonly<Record<WaterShaderMode, number>> = {
  river: 0,
  ocean: 1,
  slag: 2,
  oasis: 3,
  ice: 4,
  cloud_sea: 5,
};

/** Post-shader HSV saturation ceilings (v0.8: the terrain-law ceiling `S <= 0.90` in every mode). */
export const WATER_MODE_MAX_SAT: Readonly<Record<WaterShaderMode, number>> = {
  river: 0.9,
  ocean: 0.9,
  slag: 0.9,
  oasis: 0.9,
  ice: 0.9,
  cloud_sea: 0.9,
};

/** Upper sanity clamp on `causticStrength` (v0.8; was a tiny `0.06`). */
export const WATER_MAX_CAUSTIC_STRENGTH = 0.25;

/** GLSL ES 3.00 fragment shader for 6-mode water/slag/cloud caustics, ripples & Palette Law cap. */
export const WATER_FILTER_FRAG = /* glsl */ `#version 300 es
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform vec4 uInputSize;
uniform vec4 uInputClamp;
uniform vec4 uOutputFrame;
uniform vec4 uGlobalFrame;

uniform float uTime;
uniform float uScrollPx;
uniform vec2 uShakePx;
uniform float uCausticStrength;
uniform float uCurrentSpeed;
uniform float uWaterMode;
uniform float uMaxValue;
${CHROMA_GATE_GLSL}
// Fast periodic C1 cosine approximation matching +cos(x) (fastCos(0) == +1.0, fastCos(pi) == -1.0).
float fastCos(float x) {
    float t = abs(fract(x * 0.15915494) * 2.0 - 1.0);
    return 2.0 * t * t * (3.0 - 2.0 * t) - 1.0;
}

// Clamp HSV saturation <= maxSat while strictly preserving Hue & Value.
vec3 clampMaxSaturation(vec3 rgb, float maxSat) {
    float hi = max(rgb.r, max(rgb.g, rgb.b));
    if (hi <= 0.0001) return rgb;
    float lo = min(rgb.r, min(rgb.g, rgb.b));
    float s = (hi - lo) / hi;
    if (s <= maxSat) return rgb;
    float k = maxSat / s;
    return vec3(hi) - (vec3(hi) - rgb) * k;
}

void main(void) {
    vec2 uv = clamp(vTextureCoord, uInputClamp.xy, uInputClamp.zw);
    vec4 c = texture(uTexture, uv);
    if (c.a <= 0.001) {
        finalColor = vec4(0.0);
        return;
    }

    vec3 rgb = c.rgb / c.a;

    // World-locked water coordinates in native 540x720 render pixels (nested-filter & shake safe).
    vec2 wp = vTextureCoord * uInputSize.xy + uOutputFrame.xy + uGlobalFrame.xy - uShakePx;
    wp.y -= uScrollPx;

    float flow = uTime * max(0.25, uCurrentSpeed);
    float lum = max(rgb.r, max(rgb.g, rgb.b));
    float shallowMask = smoothstep(0.18, 0.42, lum);

    float caustic = 0.0;
    float ripple = 0.0;
    vec3 tint = vec3(0.72, 0.96, 1.0);
    float maxSat = 0.9;

    // ALL Y spatial frequencies below are exact integer multiples of 2*pi/2048 for C1 wrap at 2048.
    if (uWaterMode < 0.5) {
        // Mode 0: river (Sector 1 — exact v0.3 interference, Y freqs = 10, 22, 31, 37, 72)
        float w1 = fastCos(wp.x * 0.085 + wp.y * 0.030679616 - flow * 1.65 - 1.5708)
                 * fastCos(wp.x * 0.048 - wp.y * 0.067495155 - flow * 1.15);
        float w2 = fastCos(wp.x * 0.145 - wp.y * 0.095106809 + flow * 2.10 - 1.5708)
                 * fastCos(wp.x * 0.072 + wp.y * 0.113514578 - flow * 1.40 - 1.5708);
        caustic = smoothstep(0.18, 0.85, 0.5 + 0.34 * w1 + 0.24 * w2);
        ripple = smoothstep(0.55, 0.96, fastCos(wp.y * 0.220893233 - flow * 2.6 + fastCos(wp.x * 0.11) * 1.8 - 1.5708));
        tint = vec3(0.72, 0.96, 1.0);
    } else if (uWaterMode < 1.5) {
        // Mode 1: ocean (Sector 2 — Toaplan horizontal wave-crest rows & glancing shimmer, Y freqs = 16, 28, 40, 56, 32)
        float w1 = fastCos(wp.x * 0.016 + wp.y * 0.049087385 - flow * 1.25 - 1.5708)
                 * fastCos(wp.x * 0.012 - wp.y * 0.085902924 - flow * 0.90);
        float w2 = fastCos(wp.x * 0.034 - wp.y * 0.122718463 + flow * 1.45 - 1.5708)
                 * fastCos(wp.x * 0.022 + wp.y * 0.171805848 - flow * 1.05 - 1.5708);
        float crestRow = fastCos(wp.y * 0.098174770 - flow * 1.65 + fastCos(wp.x * 0.024) * 1.25 - 1.5708);
        caustic = smoothstep(0.18, 0.84, 0.52 + 0.36 * w1 + 0.22 * w2);
        ripple = smoothstep(0.52, 0.94, crestRow);
        tint = vec3(0.72, 0.94, 0.98);
    } else if (uWaterMode < 2.5) {
        // Mode 2: slag (Sector 3 — viscous pulsing molten veins, Y freqs = 8, 14, 18, 28, 16)
        float sFlow = flow * 0.55;
        float w1 = fastCos(wp.x * 0.052 + wp.y * 0.024543693 - sFlow * 0.9 - 1.5708)
                 * fastCos(wp.x * 0.038 - wp.y * 0.042951462 - sFlow * 0.65);
        float w2 = fastCos(wp.x * 0.082 - wp.y * 0.055223308 + sFlow * 1.1 - 1.5708)
                 * fastCos(wp.x * 0.044 + wp.y * 0.085902924 - sFlow * 0.8 - 1.5708);
        caustic = smoothstep(0.24, 0.88, 0.5 + 0.36 * w1 + 0.22 * w2);
        ripple = smoothstep(0.60, 0.96, fastCos(wp.y * 0.049087385 - sFlow * 1.2 + fastCos(wp.x * 0.06) * 1.2 - 1.5708));
        tint = vec3(1.0, 0.62, 0.26);
    } else if (uWaterMode < 3.5) {
        // Mode 3: oasis (Sector 4 — tranquil mineral ripples, Y freqs = 8, 16, 22, 28, 32)
        float oFlow = flow * 0.72;
        float w1 = fastCos(wp.x * 0.062 + wp.y * 0.024543693 - oFlow * 1.1 - 1.5708)
                 * fastCos(wp.x * 0.054 - wp.y * 0.049087385 - oFlow * 0.85);
        float w2 = fastCos(wp.x * 0.095 - wp.y * 0.067495155 + oFlow * 1.3 - 1.5708)
                 * fastCos(wp.x * 0.060 + wp.y * 0.085902924 - oFlow * 1.0 - 1.5708);
        caustic = smoothstep(0.22, 0.86, 0.5 + 0.30 * w1 + 0.22 * w2);
        ripple = smoothstep(0.62, 0.96, fastCos(wp.y * 0.098174770 - oFlow * 1.6 + fastCos(wp.x * 0.08) * 1.1 - 1.5708));
        tint = vec3(0.66, 0.96, 0.92);
    } else if (uWaterMode < 4.5) {
        // Mode 4: ice (Sector 5 — crystalline faceted glacial glints, Y freqs = 14, 24, 37, 48, 40)
        float iFlow = flow * 0.45;
        float w1 = abs(fastCos(wp.x * 0.068 + wp.y * 0.042951462 - iFlow * 0.7))
                 * abs(fastCos(wp.x * 0.042 - wp.y * 0.073631078 + iFlow * 0.5));
        float w2 = fastCos(wp.x * 0.115 - wp.y * 0.113514578 + iFlow * 0.9 - 1.5708)
                 * fastCos(wp.x * 0.076 + wp.y * 0.147262156 - iFlow * 0.65);
        caustic = smoothstep(0.30, 0.90, 0.32 + 0.52 * w1 + 0.22 * w2);
        ripple = smoothstep(0.66, 0.97, fastCos(wp.y * 0.122718463 - iFlow * 1.1 + fastCos(wp.x * 0.09) * 1.5));
        tint = vec3(0.76, 0.94, 1.0);
    } else {
        // Mode 5: cloud_sea (Sector 6 — soft low-frequency volumetric billows, Y freqs = 4, 6, 8, 12, 10)
        float cFlow = flow * 0.60;
        float w1 = fastCos(wp.x * 0.014 + wp.y * 0.012271846 - cFlow * 0.75 - 1.5708)
                 * fastCos(wp.x * 0.011 - wp.y * 0.018407769 - cFlow * 0.55);
        float w2 = fastCos(wp.x * 0.026 - wp.y * 0.024543693 + cFlow * 0.85 - 1.5708)
                 * fastCos(wp.x * 0.021 + wp.y * 0.036815539 - cFlow * 0.65 - 1.5708);
        caustic = smoothstep(0.15, 0.88, 0.5 + 0.40 * w1 + 0.22 * w2);
        ripple = smoothstep(0.45, 0.94, fastCos(wp.y * 0.030679616 - cFlow * 0.9 + fastCos(wp.x * 0.025) * 1.2 - 1.5708));
        tint = vec3(0.96, 0.94, 0.84);
    }

    float strength = clamp(uCausticStrength, 0.0, 0.25);
    rgb += tint * (caustic * strength + ripple * shallowMask * strength * 0.45);

    rgb = clampMaxValue(rgb, uMaxValue);
    rgb = chromaGate(rgb);
    rgb = clampMaxSaturation(rgb, maxSat);

    finalColor = vec4(clamp(rgb, 0.0, 1.0) * c.a, c.a);
}
`;

export interface EvalWaterCausticInput {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly x: number;
  readonly y: number;
  readonly time: number;
  readonly scrollPx: number;
  readonly shakeXPx?: number;
  readonly shakeYPx?: number;
  readonly causticStrength: number;
  readonly currentSpeed: number;
  readonly waterMode: WaterShaderMode;
  readonly maxValue: number;
}

function glslFract(x: number): number {
  return x - Math.floor(x);
}

function glslSmoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function clampMaxSaturationRgb(r: number, g: number, b: number, maxSat: number): [number, number, number] {
  const hi = Math.max(r, g, b);
  if (hi <= 0.0001) return [r, g, b];
  const lo = Math.min(r, g, b);
  const s = (hi - lo) / hi;
  if (s <= maxSat) return [r, g, b];
  const k = maxSat / s;
  return [hi - (hi - r) * k, hi - (hi - g) * k, hi - (hi - b) * k];
}

/** Pure TypeScript mirror of GLSL `fastCos(float x)` (`fastCos(0) === +1`, `fastCos(π) === -1`). */
export function fastCos(x: number): number {
  const t = Math.abs(glslFract(x * 0.15915494) * 2.0 - 1.0);
  return 2.0 * t * t * (3.0 - 2.0 * t) - 1.0;
}

/** Pure TypeScript mirror of `WATER_FILTER_FRAG` (operates on normalized `[0, 1]` straight RGB). */
export function evalWaterCausticRgb(input: EvalWaterCausticInput): [number, number, number] {
  const wpX = input.x - (input.shakeXPx ?? 0);
  const wpY = input.y - (input.shakeYPx ?? 0) - input.scrollPx;
  const flow = input.time * Math.max(0.25, input.currentSpeed);
  const lum = Math.max(input.r, input.g, input.b);
  const shallowMask = glslSmoothstep(0.18, 0.42, lum);
  const modeIdx = WATER_MODE_INDEX[input.waterMode];

  let caustic = 0;
  let ripple = 0;
  let tintR = 0.72;
  let tintG = 0.96;
  let tintB = 1.0;
  const maxSat = WATER_MODE_MAX_SAT[input.waterMode];

  if (modeIdx < 0.5) {
    // river
    const w1 =
      fastCos(wpX * 0.085 + wpY * 0.030679616 - flow * 1.65 - 1.5708) *
      fastCos(wpX * 0.048 - wpY * 0.067495155 - flow * 1.15);
    const w2 =
      fastCos(wpX * 0.145 - wpY * 0.095106809 + flow * 2.1 - 1.5708) *
      fastCos(wpX * 0.072 + wpY * 0.113514578 - flow * 1.4 - 1.5708);
    caustic = glslSmoothstep(0.18, 0.85, 0.5 + 0.34 * w1 + 0.24 * w2);
    ripple = glslSmoothstep(
      0.55,
      0.96,
      fastCos(wpY * 0.220893233 - flow * 2.6 + fastCos(wpX * 0.11) * 1.8 - 1.5708),
    );
    tintR = 0.72;
    tintG = 0.96;
    tintB = 1.0;
  } else if (modeIdx < 1.5) {
    // ocean (Toaplan horizontal wave-crest rows, exact 2*pi/2048 Y multiples: 16, 28, 40, 56, 32)
    const w1 =
      fastCos(wpX * 0.016 + wpY * 0.049087385 - flow * 1.25 - 1.5708) *
      fastCos(wpX * 0.012 - wpY * 0.085902924 - flow * 0.9);
    const w2 =
      fastCos(wpX * 0.034 - wpY * 0.122718463 + flow * 1.45 - 1.5708) *
      fastCos(wpX * 0.022 + wpY * 0.171805848 - flow * 1.05 - 1.5708);
    const crestRow = fastCos(wpY * 0.09817477 - flow * 1.65 + fastCos(wpX * 0.024) * 1.25 - 1.5708);
    caustic = glslSmoothstep(0.18, 0.84, 0.52 + 0.36 * w1 + 0.22 * w2);
    ripple = glslSmoothstep(0.52, 0.94, crestRow);
    tintR = 0.72;
    tintG = 0.94;
    tintB = 0.98;
  } else if (modeIdx < 2.5) {
    // slag
    const sFlow = flow * 0.55;
    const w1 =
      fastCos(wpX * 0.052 + wpY * 0.024543693 - sFlow * 0.9 - 1.5708) *
      fastCos(wpX * 0.038 - wpY * 0.042951462 - sFlow * 0.65);
    const w2 =
      fastCos(wpX * 0.082 - wpY * 0.055223308 + sFlow * 1.1 - 1.5708) *
      fastCos(wpX * 0.044 + wpY * 0.085902924 - sFlow * 0.8 - 1.5708);
    caustic = glslSmoothstep(0.24, 0.88, 0.5 + 0.36 * w1 + 0.22 * w2);
    ripple = glslSmoothstep(
      0.6,
      0.96,
      fastCos(wpY * 0.049087385 - sFlow * 1.2 + fastCos(wpX * 0.06) * 1.2 - 1.5708),
    );
    tintR = 1.0;
    tintG = 0.62;
    tintB = 0.26;
  } else if (modeIdx < 3.5) {
    // oasis
    const oFlow = flow * 0.72;
    const w1 =
      fastCos(wpX * 0.062 + wpY * 0.024543693 - oFlow * 1.1 - 1.5708) *
      fastCos(wpX * 0.054 - wpY * 0.049087385 - oFlow * 0.85);
    const w2 =
      fastCos(wpX * 0.095 - wpY * 0.067495155 + oFlow * 1.3 - 1.5708) *
      fastCos(wpX * 0.06 + wpY * 0.085902924 - oFlow * 1.0 - 1.5708);
    caustic = glslSmoothstep(0.22, 0.86, 0.5 + 0.3 * w1 + 0.22 * w2);
    ripple = glslSmoothstep(
      0.62,
      0.96,
      fastCos(wpY * 0.09817477 - oFlow * 1.6 + fastCos(wpX * 0.08) * 1.1 - 1.5708),
    );
    tintR = 0.66;
    tintG = 0.96;
    tintB = 0.92;
  } else if (modeIdx < 4.5) {
    // ice
    const iFlow = flow * 0.45;
    const w1 =
      Math.abs(fastCos(wpX * 0.068 + wpY * 0.042951462 - iFlow * 0.7)) *
      Math.abs(fastCos(wpX * 0.042 - wpY * 0.073631078 + iFlow * 0.5));
    const w2 =
      fastCos(wpX * 0.115 - wpY * 0.113514578 + iFlow * 0.9 - 1.5708) *
      fastCos(wpX * 0.076 + wpY * 0.147262156 - iFlow * 0.65);
    caustic = glslSmoothstep(0.3, 0.9, 0.32 + 0.52 * w1 + 0.22 * w2);
    ripple = glslSmoothstep(
      0.66,
      0.97,
      fastCos(wpY * 0.122718463 - iFlow * 1.1 + fastCos(wpX * 0.09) * 1.5),
    );
    tintR = 0.76;
    tintG = 0.94;
    tintB = 1.0;
  } else {
    // cloud_sea
    const cFlow = flow * 0.6;
    const w1 =
      fastCos(wpX * 0.014 + wpY * 0.012271846 - cFlow * 0.75 - 1.5708) *
      fastCos(wpX * 0.011 - wpY * 0.018407769 - cFlow * 0.55);
    const w2 =
      fastCos(wpX * 0.026 - wpY * 0.024543693 + cFlow * 0.85 - 1.5708) *
      fastCos(wpX * 0.021 + wpY * 0.036815539 - cFlow * 0.65 - 1.5708);
    caustic = glslSmoothstep(0.15, 0.88, 0.5 + 0.4 * w1 + 0.22 * w2);
    ripple = glslSmoothstep(
      0.45,
      0.94,
      fastCos(wpY * 0.030679616 - cFlow * 0.9 + fastCos(wpX * 0.025) * 1.2 - 1.5708),
    );
    tintR = 0.96;
    tintG = 0.94;
    tintB = 0.84;
  }

  const strength = Math.min(WATER_MAX_CAUSTIC_STRENGTH, Math.max(0.0, input.causticStrength));
  const boost = caustic * strength + ripple * shallowMask * strength * 0.45;
  let r = input.r + tintR * boost;
  let g = input.g + tintG * boost;
  let b = input.b + tintB * boost;

  const v = Math.max(r, g, b);
  if (v > input.maxValue && v > 1e-6) {
    const k = input.maxValue / v;
    r *= k;
    g *= k;
    b *= k;
  }

  const [gr, gg, gb] = applyChromaGateRgb(r, g, b);
  const [sr, sg, sb] = clampMaxSaturationRgb(gr, gg, gb, maxSat);
  return [
    Math.max(0, Math.min(1, sr)),
    Math.max(0, Math.min(1, sg)),
    Math.max(0, Math.min(1, sb)),
  ];
}

export interface WaterFilterUpdate {
  readonly time: number;
  readonly scrollPx: number;
  readonly shakeXPx: number;
  readonly shakeYPx: number;
  readonly causticStrength: number;
  readonly currentSpeed: number;
  readonly waterMode: WaterShaderMode;
  readonly maxValue: number;
}

export class WaterFilter extends Filter {
  private readonly shakeArr = new Float32Array(2);
  private readonly waterUniforms: UniformGroup<{
    uTime: { value: number; type: 'f32' };
    uScrollPx: { value: number; type: 'f32' };
    uShakePx: { value: Float32Array; type: 'vec2<f32>' };
    uCausticStrength: { value: number; type: 'f32' };
    uCurrentSpeed: { value: number; type: 'f32' };
    uWaterMode: { value: number; type: 'f32' };
    uMaxValue: { value: number; type: 'f32' };
  }>;

  constructor() {
    const shakeArr = new Float32Array(2);
    const waterUniforms = new UniformGroup({
      uTime: { value: 0, type: 'f32' },
      uScrollPx: { value: 0, type: 'f32' },
      uShakePx: { value: shakeArr, type: 'vec2<f32>' },
      uCausticStrength: { value: 0.055, type: 'f32' },
      uCurrentSpeed: { value: 1.4, type: 'f32' },
      uWaterMode: { value: 0, type: 'f32' },
      uMaxValue: { value: 1.0, type: 'f32' },
    });

    const glProgram = GlProgram.from({
      vertex: DEFAULT_FILTER_VERT,
      fragment: WATER_FILTER_FRAG,
      name: 'fire-sharker-water-filter',
      preferredFragmentPrecision: 'highp',
    });

    super({
      glProgram,
      padding: 0,
      resolution: 1,
      clipToViewport: false,
      antialias: false,
      resources: {
        waterUniforms,
      },
    });

    this.shakeArr = shakeArr;
    this.waterUniforms = waterUniforms;
  }

  /** Zero-GC per-frame uniform update. */
  update(params: WaterFilterUpdate): void {
    const u = this.waterUniforms.uniforms;
    u.uTime = params.time;
    u.uScrollPx = params.scrollPx;
    this.shakeArr[0] = params.shakeXPx;
    this.shakeArr[1] = params.shakeYPx;
    u.uCausticStrength = Math.min(WATER_MAX_CAUSTIC_STRENGTH, Math.max(0, params.causticStrength));
    u.uCurrentSpeed = params.currentSpeed;
    u.uWaterMode = WATER_MODE_INDEX[params.waterMode];
    u.uMaxValue = params.maxValue;
    this.waterUniforms.update();
  }
}
