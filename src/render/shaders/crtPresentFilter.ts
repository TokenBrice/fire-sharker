/**
 * Fire Sharker v0.8 (c1, owner decision D12) — optional CRT / scanline present pass.
 *
 * Replaces the sharp-bilinear present filter on the `presentSprite` ONLY while a CRT mode is active, so
 * `'off'` costs nothing (the plain `SharpBilinearFilter` stays bound). It samples `sceneRT` with the
 * identical sharp-bilinear formula and then shades each DESTINATION pixel:
 *
 *  - `'scanlines'`: horizontal scanlines keyed to the 360 logical rows. Each logical row of `k` screen rows
 *    ends in `dimRows = max(1, round(k / 3))` dim rows (3×: 2 lit + 1 dim; 4×: 3 + 1; 6×: 4 + 2). Lit rows
 *    are boosted so the row's total light equals the source; whatever a lit row cannot show above 1.0 spills
 *    into its dim rows, so mean light is preserved per channel for EVERY input value and pure whites read as
 *    flat bloomed lines (as on a real tube).
 *  - `'crt'`: the same scanlines plus a gain-compensated aperture grille (R/G/B screen-column triads, faded
 *    out on bright pixels), a slight phosphor bloom from bright logical neighbours and a very gentle
 *    `x⁴ + y⁴` vignette. No curvature.
 *
 * The pass covers only the playfield canvas: the HUD frame is DOM outside it and is never touched.
 * Like the sharp-bilinear pass there is NO `chromaGate` here: enemy bullets are already baked into
 * `sceneRT`; scanlines scale all channels equally and the grille averages out per triad, so hue holds.
 */
import { Filter, GlProgram, UniformGroup, type FilterSystem, type RenderSurface, type Texture } from 'pixi.js';
import { CRT_MIN_LOGICAL_SCALE, RENDER_H, RENDER_SCALE, RENDER_W, type CrtMode } from '@content/display';
import { SHARP_BILINEAR_VERT } from './sharpBilinearFilter';

const LOGICAL_W = RENDER_W / RENDER_SCALE;
const LOGICAL_H = RENDER_H / RENDER_SCALE;

/** Scanline dim-row level (fraction of source light) per mode. */
export const CRT_SCANLINE_DIM = 0.5;
export const CRT_CRT_DIM = 0.42;
/** Aperture-grille off-channel level and its compensating gain `3 / (1 + 2m)`. */
export const CRT_MASK_LEVEL = 0.8;
/** Bloom: channel threshold above which a neighbour contributes, and contribution weight. */
export const CRT_BLOOM_THRESHOLD = 0.62;
export const CRT_BLOOM_WEIGHT = 0.3;
/** Vignette: `1 - CRT_VIGNETTE * (x⁴ + y⁴)` over `[-1, 1]²` (corners −12%, frame mean ≈ −2.4%). */
export const CRT_VIGNETTE = 0.06;

/** Uniform values for one presentation size. `mode` is `0` (identity), `1` (scanlines) or `2` (crt). */
export interface CrtPresentParams {
  readonly mode: 0 | 1 | 2;
  /** Screen pixels per logical row (`destH / 360`). */
  readonly k: number;
  /** Screen rows per logical row drawn dim. */
  readonly dimRows: number;
  /** Dim-row light level. */
  readonly dimLevel: number;
}

/** Screen px per logical px of a `destW × destH` playfield (the limiting axis). */
export function crtLogicalScale(destW: number, destH: number, logicalW = LOGICAL_W, logicalH = LOGICAL_H): number {
  if (!(destW > 0) || !(destH > 0)) return 0;
  return Math.min(destW / logicalW, destH / logicalH);
}

/** True when a CRT mode can run at this scale (tolerates sub-pixel rounding of the well). */
export function crtScaleEligible(logicalScale: number): boolean {
  return logicalScale >= CRT_MIN_LOGICAL_SCALE - 0.005;
}

/** Shader parameters for `mode` at `destH` screen rows; `mode: 0` means the pass is not used. */
export function crtPresentParams(mode: CrtMode, destH: number, logicalH = LOGICAL_H): CrtPresentParams {
  const k = destH / logicalH;
  const dimRows = Math.max(1, Math.round(k / 3));
  if (mode === 'off') return { mode: 0, k, dimRows, dimLevel: 1 };
  return { mode: mode === 'crt' ? 2 : 1, k, dimRows, dimLevel: mode === 'crt' ? CRT_CRT_DIM : CRT_SCANLINE_DIM };
}

/** GLSL ES 3.00 fragment: sharp-bilinear sample + CRT shading. Mirrored 1:1 by `evalCrtPixel`. */
export const CRT_PRESENT_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform vec4 uInputSize;
uniform vec4 uInputClamp;
uniform vec2 uSourceSize;
uniform vec2 uDestSize;
uniform vec4 uCrtParams;   // x: mode (1 scanlines, 2 crt), y: k, z: dim rows, w: dim level
uniform vec2 uLogicalSize; // 270, 360

vec3 sharpSample(vec2 coord, vec2 s) {
    vec2 texel = coord * uInputSize.xy - 0.5;
    vec2 texelFloor = floor(texel);
    vec2 f = texel - texelFloor;
    vec2 smoothF = clamp((f - 0.5) * s + 0.5, 0.0, 1.0);
    vec2 uv = clamp((texelFloor + 0.5 + smoothF) * uInputSize.zw, uInputClamp.xy, uInputClamp.zw);
    return texture(uTexture, uv).rgb;
}

vec3 brightPart(vec2 coord) {
    vec3 c = texture(uTexture, clamp(coord, uInputClamp.xy, uInputClamp.zw)).rgb;
    return max(c - vec3(${CRT_BLOOM_THRESHOLD.toFixed(4)}), vec3(0.0));
}

void main(void) {
    vec2 scale = uDestSize / max(uSourceSize, vec2(1.0));
    vec2 s = max(scale, vec2(1.0));
    vec3 c = sharpSample(vTextureCoord, s);

    vec2 srcPx = vTextureCoord * uInputSize.xy;
    vec2 destPx = srcPx * scale;
    float mode = uCrtParams.x;

    if (mode > 1.5) {
        // Phosphor bloom: bright light from the 4 logical neighbours (1 logical px = srcSize/logical texels).
        vec2 lStep = (uSourceSize / uLogicalSize) * uInputSize.zw;
        vec3 b = brightPart(vTextureCoord + vec2(lStep.x, 0.0)) + brightPart(vTextureCoord - vec2(lStep.x, 0.0))
               + brightPart(vTextureCoord + vec2(0.0, lStep.y)) + brightPart(vTextureCoord - vec2(0.0, lStep.y));
        c = min(c + b * ${(CRT_BLOOM_WEIGHT / 4).toFixed(4)}, vec3(1.0));

        // Aperture grille: R/G/B screen-column triads, gain-compensated, fading out on bright pixels.
        float triad = mod(floor(destPx.x), 3.0);
        vec3 mask = vec3(${CRT_MASK_LEVEL.toFixed(4)});
        if (triad < 0.5) mask.r = 1.0; else if (triad < 1.5) mask.g = 1.0; else mask.b = 1.0;
        mask *= ${(3 / (1 + 2 * CRT_MASK_LEVEL)).toFixed(6)};
        float peak = max(c.r, max(c.g, c.b));
        float strength = 1.0 - smoothstep(0.7, 1.0, peak);
        c = min(c * mix(vec3(1.0), mask, strength), vec3(1.0));
    }

    // Energy-conserving scanlines keyed to the logical rows.
    float k = uCrtParams.y;
    float dimRows = uCrtParams.z;
    float dimLevel = uCrtParams.w;
    float litRows = max(k - dimRows, 1.0);
    // Integrate the dim interval across the destination pixel. A pixel straddling
    // a logical boundary receives the tail of the preceding row, even at fractional k.
    float phase = mod(floor(destPx.y), k);
    float coverage = clamp(phase + 1.0 - (k - dimRows), 0.0, 1.0) - max(phase + 1.0 - k, 0.0);
    vec3 lit = c * ((k - dimRows * dimLevel) / litRows);
    vec3 overflow = max(lit - vec3(1.0), vec3(0.0));
    vec3 dim = min(c * dimLevel + overflow * (litRows / dimRows), vec3(1.0));
    vec3 outc = mix(min(lit, vec3(1.0)), dim, coverage);

    if (mode > 1.5) {
        vec2 p = destPx / uDestSize * 2.0 - 1.0;
        vec2 p2 = p * p;
        outc *= 1.0 - ${CRT_VIGNETTE.toFixed(4)} * dot(p2, p2);
    }
    finalColor = vec4(outc, 1.0);
}
`;

type Rgb = readonly [number, number, number];

const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * CPU mirror of `CRT_PRESENT_FRAG` after sampling: shades the sharp-sampled colour `c` of DESTINATION
 * pixel `(destX, destY)` (integer pixel index; the shader sees its centre) of a `destW × destH` present.
 * `bloomBright` is the summed `max(neighbour - threshold, 0)` of the 4 logical neighbours (crt only).
 */
export function evalCrtPixel(
  params: CrtPresentParams,
  c: Rgb,
  destX: number,
  destY: number,
  destW: number,
  destH: number,
  bloomBright: Rgb = [0, 0, 0],
): [number, number, number] {
  if (params.mode === 0) return [c[0], c[1], c[2]];
  let col: [number, number, number] = [c[0], c[1], c[2]];
  const cx = destX + 0.5;
  const cy = destY + 0.5;
  if (params.mode === 2) {
    col = col.map((v, i) => Math.min(1, v + (bloomBright[i] ?? 0) * (CRT_BLOOM_WEIGHT / 4))) as [number, number, number];
    const triad = Math.floor(cx) % 3;
    const gain = 3 / (1 + 2 * CRT_MASK_LEVEL);
    const peak = Math.max(col[0], col[1], col[2]);
    const strength = 1 - smoothstep(0.7, 1, peak);
    col = col.map((v, i) => {
      const m = (i === triad ? 1 : CRT_MASK_LEVEL) * gain;
      return Math.min(1, v * (1 + (m - 1) * strength));
    }) as [number, number, number];
  }
  const { k, dimRows, dimLevel } = params;
  const litRows = Math.max(k - dimRows, 1);
  const phase = destY % k;
  const coverage = Math.min(1, Math.max(0, phase + 1 - (k - dimRows))) - Math.max(phase + 1 - k, 0);
  const g = (k - dimRows * dimLevel) / litRows;
  let out = col.map((v) => {
    const lit = v * g;
    const overflow = Math.max(lit - 1, 0);
    const dim = Math.min(1, v * dimLevel + overflow * (litRows / dimRows));
    return (1 - coverage) * Math.min(1, lit) + coverage * dim;
  }) as [number, number, number];
  if (params.mode === 2) {
    const px = (cx / destW) * 2 - 1;
    const py = (cy / destH) * 2 - 1;
    const v = 1 - CRT_VIGNETTE * (px ** 4 + py ** 4);
    out = out.map((x) => x * v) as [number, number, number];
  }
  return out;
}

export class CrtPresentFilter extends Filter {
  private readonly sourceSizeArr: Float32Array;
  private readonly destSizeArr: Float32Array;
  private readonly crtParamsArr: Float32Array;
  private readonly logicalSizeArr: Float32Array;
  private readonly crtUniforms: UniformGroup;
  private sourceTexture: Texture | null = null;

  constructor() {
    const sourceSizeArr = new Float32Array([RENDER_W, RENDER_H]);
    const destSizeArr = new Float32Array([LOGICAL_W * CRT_MIN_LOGICAL_SCALE, LOGICAL_H * CRT_MIN_LOGICAL_SCALE]);
    const crtParamsArr = new Float32Array([1, CRT_MIN_LOGICAL_SCALE, 1, CRT_SCANLINE_DIM]);
    const logicalSizeArr = new Float32Array([LOGICAL_W, LOGICAL_H]);
    const crtUniforms = new UniformGroup({
      uSourceSize: { value: sourceSizeArr, type: 'vec2<f32>' },
      uDestSize: { value: destSizeArr, type: 'vec2<f32>' },
      uCrtParams: { value: crtParamsArr, type: 'vec4<f32>' },
      uLogicalSize: { value: logicalSizeArr, type: 'vec2<f32>' },
    });
    const glProgram = GlProgram.from({
      vertex: SHARP_BILINEAR_VERT,
      fragment: CRT_PRESENT_FRAG,
      name: 'fire-sharker-crt-present-filter',
      preferredFragmentPrecision: 'highp',
    });
    super({
      glProgram,
      padding: 0,
      resolution: 1,
      clipToViewport: false,
      antialias: false,
      resources: { crtUniforms },
    });
    this.sourceSizeArr = sourceSizeArr;
    this.destSizeArr = destSizeArr;
    this.crtParamsArr = crtParamsArr;
    this.logicalSizeArr = logicalSizeArr;
    this.crtUniforms = crtUniforms;
  }

  setSourceTexture(texture: Texture | null): void {
    this.sourceTexture = texture;
  }

  /** Update sizes and CRT parameters in place (zero allocation). */
  configure(
    sourceW: number,
    sourceH: number,
    destW: number,
    destH: number,
    params: CrtPresentParams,
    logicalH = LOGICAL_H,
  ): void {
    this.sourceSizeArr[0] = sourceW;
    this.sourceSizeArr[1] = sourceH;
    this.destSizeArr[0] = destW;
    this.destSizeArr[1] = destH;
    this.crtParamsArr[0] = params.mode;
    this.crtParamsArr[1] = params.k;
    this.crtParamsArr[2] = params.dimRows;
    this.crtParamsArr[3] = params.dimLevel;
    this.logicalSizeArr[1] = logicalH;
    this.crtUniforms.update();
  }

  override apply(filterManager: FilterSystem, input: Texture, output: RenderSurface, clearMode: boolean): void {
    filterManager.applyFilter(this, this.sourceTexture ?? input, output, clearMode);
  }
}
