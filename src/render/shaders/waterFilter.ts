/**
 * Fire Sharker v0.3 — WebGL2 Water Caustic & Shimmer Filter (`L0b_Water`).
 *
 * - Runs exclusively on `L0b_Water` (0.78× sunken gorge river / ocean / slag / oasis / ice / cloud_sea).
 * - Uses deterministic sim time `(world.tick + alpha) / 60` wrapped modulo 3600s and wrapped scroll px.
 * - Strictly caps caustic strength (`<= 0.06`), HSV Value (`<= 0.46`, `<= 0.40` in `high_contrast`),
 *   and passes every lit pixel through `chromaGate(vec3)` so water NEVER competes with `L6` bullets.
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

/** GLSL ES 3.00 fragment shader for animated water caustics, current ripples & Palette Law cap. */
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

    // Dual-octave non-axis-aligned wave interference with Y frequencies aligned to exact integer
    // multiples of 2*pi/2048 (10, 22, 31, 37) for C1-seamless wrap at uScrollPx == 2048.
    float w1 = fastCos(wp.x * 0.085 + wp.y * 0.030679616 - flow * 1.65 - 1.5708)
             * fastCos(wp.x * 0.048 - wp.y * 0.067495155 - flow * 1.15);
    float w2 = fastCos(wp.x * 0.145 - wp.y * 0.095106809 + flow * 2.10 - 1.5708)
             * fastCos(wp.x * 0.072 + wp.y * 0.113514578 - flow * 1.40 - 1.5708);
    float caustic = smoothstep(0.18, 0.85, 0.5 + 0.34 * w1 + 0.24 * w2);

    // Current-aligned foam/shallow shimmer (Y freq = 72 * 2*pi/2048) on brighter water pixels.
    float lum = max(rgb.r, max(rgb.g, rgb.b));
    float shallowMask = smoothstep(0.18, 0.42, lum);
    float ripple = smoothstep(0.55, 0.96, fastCos(wp.y * 0.220893233 - flow * 2.6 + fastCos(wp.x * 0.11) * 1.8 - 1.5708));

    // Mode-specific caustic highlight tint (strictly outside reserved magenta band).
    vec3 tint = vec3(0.72, 0.96, 1.0); // river / ocean / oasis cool aquamarine
    if (uWaterMode > 1.5 && uWaterMode < 2.5) {
        tint = vec3(1.0, 0.62, 0.26); // slag molten amber-copper
    } else if (uWaterMode > 3.5 && uWaterMode < 4.5) {
        tint = vec3(0.76, 0.94, 1.0); // glacial ice cyan
    } else if (uWaterMode > 4.5) {
        tint = vec3(0.96, 0.94, 0.84); // high-altitude cloud sea sheen
    }

    float strength = clamp(uCausticStrength, 0.0, 0.06);
    rgb += tint * (caustic * strength + ripple * shallowMask * strength * 0.45);

    rgb = clampMaxValue(rgb, uMaxValue);
    rgb = chromaGate(rgb);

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

  const w1 =
    fastCos(wpX * 0.085 + wpY * 0.030679616 - flow * 1.65 - 1.5708) *
    fastCos(wpX * 0.048 - wpY * 0.067495155 - flow * 1.15);
  const w2 =
    fastCos(wpX * 0.145 - wpY * 0.095106809 + flow * 2.1 - 1.5708) *
    fastCos(wpX * 0.072 + wpY * 0.113514578 - flow * 1.4 - 1.5708);
  const caustic = glslSmoothstep(0.18, 0.85, 0.5 + 0.34 * w1 + 0.24 * w2);

  const lum = Math.max(input.r, input.g, input.b);
  const shallowMask = glslSmoothstep(0.18, 0.42, lum);
  const ripple = glslSmoothstep(
    0.55,
    0.96,
    fastCos(wpY * 0.220893233 - flow * 2.6 + fastCos(wpX * 0.11) * 1.8 - 1.5708),
  );

  const modeIdx = WATER_MODE_INDEX[input.waterMode];
  let tintR = 0.72;
  let tintG = 0.96;
  let tintB = 1.0;
  if (modeIdx > 1.5 && modeIdx < 2.5) {
    tintR = 1.0;
    tintG = 0.62;
    tintB = 0.26;
  } else if (modeIdx > 3.5 && modeIdx < 4.5) {
    tintR = 0.76;
    tintG = 0.94;
    tintB = 1.0;
  } else if (modeIdx > 4.5) {
    tintR = 0.96;
    tintG = 0.94;
    tintB = 0.84;
  }

  const strength = Math.min(0.06, Math.max(0.0, input.causticStrength));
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
  return [
    Math.max(0, Math.min(1, gr)),
    Math.max(0, Math.min(1, gg)),
    Math.max(0, Math.min(1, gb)),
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
      uMaxValue: { value: 0.46, type: 'f32' },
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
    u.uCausticStrength = Math.min(0.06, Math.max(0, params.causticStrength));
    u.uCurrentSpeed = params.currentSpeed;
    u.uWaterMode = WATER_MODE_INDEX[params.waterMode];
    u.uMaxValue = params.maxValue;
    this.waterUniforms.update();
  }
}
