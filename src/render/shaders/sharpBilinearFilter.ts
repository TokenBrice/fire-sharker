/**
 * Fire Sharker v0.3 — 2-Stage Sharp-Bilinear Present Pass Filter.
 *
 * Presents the native `540×720` `sceneRT` (`scaleMode: 'linear'`) cleanly onto a
 * device-sized non-integer backbuffer (`outDevW × outDevH`):
 *  - Downscaling (`min(scale.x, scale.y) < 1.0`, e.g. `486×648` at `1280×720`): uses
 *    straight hardware bilinear filtering for crisp anti-aliased downscaling with zero
 *    nearest-neighbor shimmer.
 *  - Fractional upscaling (`scale >= 1.0`, e.g. `810×1080` at `1920×1080` = `1.5×`):
 *    uses center-aligned sharp-bilinear sampling so texel interiors stay crisp while
 *    sub-pixel edges interpolate cleanly across a 1-dest-pixel band.
 *  - **NO `chromaGate` on present pass!** `L6_EnemyBullets` are already baked into
 *    `sceneRT` and MUST remain pure magenta/white.
 */
import { Filter, GlProgram, UniformGroup, type FilterSystem, type RenderSurface, type Texture } from 'pixi.js';

/**
 * Full-surface present vertex shader: spans `[0..uDestSize]` across `uOutputTexture`
 * while mapping UVs directly over `[0..uSourceSize]` of `uTexture` (`sceneRT`).
 */
export const SHARP_BILINEAR_VERT = /* glsl */ `#version 300 es
in vec2 aPosition;
out vec2 vTextureCoord;

uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
uniform vec2 uSourceSize;
uniform vec2 uDestSize;

void main(void) {
    vec2 position = aPosition * uDestSize;
    position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
    position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
    gl_Position = vec4(position, 0.0, 1.0);
    vTextureCoord = aPosition * (uSourceSize * uInputSize.zw);
}
`;

/**
 * GLSL ES 3.00 Sharp-Bilinear fragment shader (strictly unfiltered for Palette Law —
 * NEVER alters L6 enemy bullet magenta hues).
 */
export const SHARP_BILINEAR_FRAG = /* glsl */ `#version 300 es
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform vec4 uInputSize;
uniform vec4 uInputClamp;
uniform vec2 uSourceSize;
uniform vec2 uDestSize;

void main(void) {
    vec2 scale = uDestSize / max(uSourceSize, vec2(1.0));
    if (min(scale.x, scale.y) < 1.0) {
        vec2 linUv = clamp(vTextureCoord, uInputClamp.xy, uInputClamp.zw);
        finalColor = texture(uTexture, linUv);
        return;
    }

    // Center-aligned sharp-bilinear (TheMaister formula):
    // Identity at scale == 1.0; crisp flat texels with 1-dest-pixel anti-aliased edges for scale > 1.0.
    vec2 texel = vTextureCoord * uInputSize.xy - 0.5;
    vec2 texelFloor = floor(texel);
    vec2 f = texel - texelFloor;
    vec2 s = max(scale, vec2(1.0));
    vec2 smoothF = clamp((f - 0.5) * s + 0.5, 0.0, 1.0);
    vec2 sharpUv = (texelFloor + 0.5 + smoothF) * uInputSize.zw;
    sharpUv = clamp(sharpUv, uInputClamp.xy, uInputClamp.zw);
    finalColor = texture(uTexture, sharpUv);
}
`;

export class SharpBilinearFilter extends Filter {
  private readonly sourceSizeArr = new Float32Array([540, 720]);
  private readonly destSizeArr = new Float32Array([540, 720]);
  private readonly presentUniforms: UniformGroup<{
    uSourceSize: { value: Float32Array; type: 'vec2<f32>' };
    uDestSize: { value: Float32Array; type: 'vec2<f32>' };
  }>;
  private sourceTexture: Texture | null = null;

  constructor() {
    const sourceSizeArr = new Float32Array([540, 720]);
    const destSizeArr = new Float32Array([540, 720]);
    const presentUniforms = new UniformGroup({
      uSourceSize: { value: sourceSizeArr, type: 'vec2<f32>' },
      uDestSize: { value: destSizeArr, type: 'vec2<f32>' },
    });

    const glProgram = GlProgram.from({
      vertex: SHARP_BILINEAR_VERT,
      fragment: SHARP_BILINEAR_FRAG,
      name: 'fire-sharker-sharp-bilinear-filter',
      preferredFragmentPrecision: 'highp',
    });

    super({
      glProgram,
      padding: 0,
      resolution: 1,
      clipToViewport: false,
      antialias: false,
      resources: {
        presentUniforms,
      },
    });

    this.sourceSizeArr = sourceSizeArr;
    this.destSizeArr = destSizeArr;
    this.presentUniforms = presentUniforms;
  }

  /**
   * Bind the unblurred `540×720` linear `sceneRT` directly so the filter samples native
   * scene texels instead of an already-scaled intermediate `FilterSystem` texture.
   */
  setSourceTexture(texture: Texture | null): void {
    this.sourceTexture = texture;
  }

  /** Update source (`540×720`) and physical destination (`outDevW × outDevH`) sizes in-place. */
  setSizes(sourceW: number, sourceH: number, destW: number, destH: number): void {
    this.sourceSizeArr[0] = sourceW;
    this.sourceSizeArr[1] = sourceH;
    this.destSizeArr[0] = destW;
    this.destSizeArr[1] = destH;
    this.presentUniforms.update();
  }

  override apply(filterManager: FilterSystem, input: Texture, output: RenderSurface, clearMode: boolean): void {
    filterManager.applyFilter(this, this.sourceTexture ?? input, output, clearMode);
  }
}
