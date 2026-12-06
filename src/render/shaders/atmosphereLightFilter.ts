/**
 * Fire Sharker v0.3 — Dynamic Lighting, Directional Rim & Atmospheric Depth Filter.
 *
 * Three instances (`L0_Terrain`, `L2a_GroundAndBoss`, `L3_AirUnits`) share ONE zero-GC
 * `SharedLightBuffer` (`Float32Array(64)` posRad + `Float32Array(64)` colorInt):
 *  - Mode 0 (`L0_Terrain`): directional golden sun warmth, soft diagonal scrolling cloud
 *    shadows (`<= 0.18`), cool top-of-screen altitude haze, dynamic ground bounce, and
 *    strict HSV value cap (`<= 0.52`, `<= 0.44` under `high_contrast`).
 *  - Mode 1 (`L2a_GroundAndBoss`): 1-texel directional key rim light + dynamic specular bounce.
 *  - Mode 2 (`L3_AirUnits`): alpha-gated (`smoothstep(0.6, 0.9, c.a)`) 1-texel rim light
 *    (so translucent contrails & 0.35α iFrame blinking ships never get white outlines) +
 *    dynamic weapon/explosion specular bounce.
 *  - All modes pass final RGB through `chromaGate(vec3)` and re-premultiply cleanly.
 *  - `L2b_AirShadows` and `L6..L8` NEVER receive this filter.
 */
import { Filter, GlProgram, UniformGroup } from 'pixi.js';
import { RENDER_SCALE } from '@content/display';
import { FX_SCALE } from '@sim/constants';
import type { WorldState } from '@sim/state/world';
import { WEAPON } from '@render/palette';
import type { ExplosionFx } from '@render/vfx';
import { CHROMA_GATE_GLSL } from './chromaGate';
import { DEFAULT_FILTER_VERT } from './waterFilter';

export const MAX_DYNAMIC_LIGHTS = 16;
export const BALANCED_MAX_LIGHTS = 8;
export type LightLayerMode = 0 | 1 | 2;

const MAX_EXPLOSION_LIGHTS = 5;
const REDUCED_FLASH_LIGHT_SCALE = 0.35;

const FLAME_R = ((WEAPON.flame.mid >>> 16) & 255) / 255;
const FLAME_G = ((WEAPON.flame.mid >>> 8) & 255) / 255;
const FLAME_B = (WEAPON.flame.mid & 255) / 255;

const BEAM_R = ((WEAPON.beam.mid >>> 16) & 255) / 255;
const BEAM_G = ((WEAPON.beam.mid >>> 8) & 255) / 255;
const BEAM_B = (WEAPON.beam.mid & 255) / 255;

const SPREAD_R = ((WEAPON.spread.bright >>> 16) & 255) / 255;
const SPREAD_G = ((WEAPON.spread.bright >>> 8) & 255) / 255;
const SPREAD_B = (WEAPON.spread.bright & 255) / 255;

/** Zero-GC shared dynamic light buffer referenced by all 3 `AtmosphereLightFilter` instances. */
export class SharedLightBuffer {
  /** Packed `[xRenderPx, yRenderPx, radiusRenderPx, kind]` × 16. */
  readonly posRad = new Float32Array(MAX_DYNAMIC_LIGHTS * 4);
  /** Packed `[r, g, b, intensity]` × 16. */
  readonly colorInt = new Float32Array(MAX_DYNAMIC_LIGHTS * 4);
  count = 0;

  clear(): void {
    this.count = 0;
  }

  push(
    xRenderPx: number,
    yRenderPx: number,
    radiusRenderPx: number,
    kind: number,
    r: number,
    g: number,
    b: number,
    intensity: number,
    maxLights = MAX_DYNAMIC_LIGHTS,
  ): boolean {
    const cap = maxLights < MAX_DYNAMIC_LIGHTS ? maxLights : MAX_DYNAMIC_LIGHTS;
    if (this.count >= cap) return false;
    const o = this.count * 4;
    this.posRad[o] = xRenderPx;
    this.posRad[o + 1] = yRenderPx;
    this.posRad[o + 2] = radiusRenderPx;
    this.posRad[o + 3] = kind;
    this.colorInt[o] = r;
    this.colorInt[o + 1] = g;
    this.colorInt[o + 2] = b;
    this.colorInt[o + 3] = intensity;
    this.count++;
    return true;
  }
}

export interface PackDynamicLightsInput {
  readonly world: Readonly<WorldState>;
  readonly explosions: readonly Readonly<ExplosionFx>[];
  readonly scrollPx: number;
  readonly vfxTick: number;
  readonly bossShutterOpenT: number;
  readonly alpha: number;
  readonly shakeXPx: number;
  readonly shakeYPx: number;
  readonly maxLights: number;
  readonly reducedFlash: boolean;
}

const EXPLOSION_STAGE_PRIORITY: readonly ExplosionFx['stage'][] = ['large', 'medium', 'small'];

/**
 * Pure, zero-allocation dynamic light gatherer (headless-testable in Vitest).
 *
 * Priority order:
 *  1. Boss Colossus exposed molten reactor core (pulsing warm amber-gold).
 *  2. Active explosions (`large` > `medium` > `small`, up to 5 lights).
 *  3. Grouped per-pilot player fire (up to 2 lights per pilot: Shark Fire, Emerald Beam, Spread).
 *
 * All coordinates are written in screen render pixels (`logical * RENDER_SCALE + shakePx`).
 * When `reducedFlash` is true, all light intensities are scaled by `0.35×`.
 */
export function packDynamicLights(buffer: SharedLightBuffer, input: PackDynamicLightsInput): number {
  buffer.clear();
  const cap = Math.max(0, Math.min(MAX_DYNAMIC_LIGHTS, input.maxLights | 0));
  if (cap === 0) return 0;

  const { world, explosions, scrollPx, vfxTick, alpha, shakeXPx, shakeYPx, reducedFlash } = input;
  const flashScale = reducedFlash ? REDUCED_FLASH_LIGHT_SCALE : 1.0;

  // 1. Boss Colossus exposed molten reactor
  const boss = world.boss;
  if (boss.active && boss.bossId === 'boss_s1_colossus') {
    const exposed = boss.totalHardpoints > 0 && boss.destroyedHardpoints >= boss.totalHardpoints;
    const openT = exposed
      ? input.bossShutterOpenT > 0.01
        ? input.bossShutterOpenT
        : 1.0
      : input.bossShutterOpenT;
    if (openT > 0.1) {
      const bxLogical = Math.round((boss.x - boss.vx * (1 - alpha)) / FX_SCALE);
      const byLogical = Math.round((boss.y - boss.vy * (1 - alpha)) / FX_SCALE);
      const pulse = 0.85 + 0.15 * Math.sin((vfxTick * 2 * Math.PI) / 24);
      buffer.push(
        bxLogical * RENDER_SCALE + shakeXPx,
        byLogical * RENDER_SCALE + shakeYPx,
        110,
        1.0,
        1.0,
        0.62,
        0.14,
        0.42 * openT * pulse * flashScale,
        cap,
      );
    }
  }

  // 2. Active explosions (large -> medium -> small, up to 5, zero allocations)
  let expAdded = 0;
  for (let p = 0; p < EXPLOSION_STAGE_PRIORITY.length && expAdded < MAX_EXPLOSION_LIGHTS && buffer.count < cap; p++) {
    const targetStage = EXPLOSION_STAGE_PRIORITY[p]!;
    for (let i = 0; i < explosions.length && expAdded < MAX_EXPLOSION_LIGHTS && buffer.count < cap; i++) {
      const e = explosions[i]!;
      if (!e.active || e.delayTicks > 0 || e.stage !== targetStage) continue;
      const totalTicks = Math.max(1, e.frames.length * e.ticksPerFrame);
      if (e.ageTicks >= totalTicks) continue;
      const life = 1 - e.ageTicks / totalTicks;
      const eyLogical = e.groundAnchored ? e.y + (scrollPx - e.scrollAtSpawnPx) : e.y;
      const baseRad = targetStage === 'large' ? 88 : targetStage === 'medium' ? 68 : 48;
      const baseInt = targetStage === 'large' ? 0.44 : targetStage === 'medium' ? 0.34 : 0.26;
      const pushed = buffer.push(
        e.x * RENDER_SCALE + shakeXPx,
        eyLogical * RENDER_SCALE + shakeYPx,
        baseRad * (0.75 + 0.25 * life),
        0.0,
        1.0,
        0.58,
        0.16,
        baseInt * life * flashScale,
        cap,
      );
      if (pushed) expAdded++;
    }
  }

  // 3. Active player fire (grouped per pilot — at most 2 lights per pilot, zero allocations)
  const shots = world.pools.playerShots;
  for (let pilot = 0; pilot < 2 && buffer.count < cap; pilot++) {
    let count = 0;
    let sumX = 0;
    let sumY = 0;
    let minY = Infinity;
    let maxY = -Infinity;
    let muzzleX = 0;
    let muzzleY = 0;
    let weaponId: 'wpn_spread' | 'wpn_flame' | 'wpn_beam' | null = null;

    for (let i = 0; i < shots.length; i++) {
      const shot = shots[i]!;
      if (!shot.active || shot.pilot !== pilot || shot.isWingman || shot.isShrapnel) continue;
      const sx = (shot.prevX + (shot.x - shot.prevX) * alpha) / FX_SCALE;
      const sy = (shot.prevY + (shot.y - shot.prevY) * alpha) / FX_SCALE;
      if (count === 0) {
        weaponId = shot.weaponId;
        muzzleX = shot.originX / FX_SCALE;
        muzzleY = shot.originY / FX_SCALE;
      }
      sumX += sx;
      sumY += sy;
      if (sy < minY) minY = sy;
      if (sy > maxY) maxY = sy;
      count++;
    }

    if (count === 0 || weaponId === null) continue;
    const avgX = sumX / count;
    const avgY = sumY / count;
    const spanY = maxY - minY;

    if (weaponId === 'wpn_flame') {
      const frontY = minY + spanY * 0.25;
      buffer.push(
        avgX * RENDER_SCALE + shakeXPx,
        frontY * RENDER_SCALE + shakeYPx,
        88,
        0.0,
        FLAME_R,
        FLAME_G,
        FLAME_B,
        0.34 * flashScale,
        cap,
      );
      if (spanY > 28 && buffer.count < cap) {
        buffer.push(
          muzzleX * RENDER_SCALE + shakeXPx,
          (muzzleY - 12) * RENDER_SCALE + shakeYPx,
          68,
          0.0,
          FLAME_R,
          FLAME_G,
          FLAME_B,
          0.28 * flashScale,
          cap,
        );
      }
    } else if (weaponId === 'wpn_beam') {
      const midY = (minY + maxY) * 0.5;
      buffer.push(
        avgX * RENDER_SCALE + shakeXPx,
        midY * RENDER_SCALE + shakeYPx,
        92,
        0.0,
        BEAM_R,
        BEAM_G,
        BEAM_B,
        0.32 * flashScale,
        cap,
      );
      if (spanY > 40 && buffer.count < cap) {
        buffer.push(
          muzzleX * RENDER_SCALE + shakeXPx,
          (muzzleY - 16) * RENDER_SCALE + shakeYPx,
          70,
          0.0,
          BEAM_R,
          BEAM_G,
          BEAM_B,
          0.26 * flashScale,
          cap,
        );
      }
    } else {
      buffer.push(
        muzzleX * RENDER_SCALE + shakeXPx,
        (muzzleY - 14) * RENDER_SCALE + shakeYPx,
        68,
        0.0,
        SPREAD_R,
        SPREAD_G,
        SPREAD_B,
        0.26 * flashScale,
        cap,
      );
      if (count >= 3 && buffer.count < cap) {
        buffer.push(
          avgX * RENDER_SCALE + shakeXPx,
          avgY * RENDER_SCALE + shakeYPx,
          74,
          0.0,
          SPREAD_R,
          SPREAD_G,
          SPREAD_B,
          0.22 * flashScale,
          cap,
        );
      }
    }
  }

  return buffer.count;
}

/** GLSL ES 3.00 fragment shader for L0 atmosphere/clouds/lighting & L2a/L3 directional rim + bounce. */
export const ATMOSPHERE_LIGHT_FRAG = /* glsl */ `#version 300 es
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform vec4 uInputSize;
uniform vec4 uInputClamp;
uniform vec4 uOutputFrame;

uniform vec4 uLightsPosRad[16];
uniform vec4 uLightsColorInt[16];
uniform int uLightCount;
uniform int uLayerMode;
uniform vec2 uSunDir;
uniform vec4 uSunTint;
uniform vec4 uHazeTint;
uniform vec4 uCloudParams;
uniform vec4 uCaps;
${CHROMA_GATE_GLSL}
float fastCos(float x) {
    float t = abs(fract(x * 0.15915494) * 2.0 - 1.0);
    return 1.0 - 2.0 * t * t * (3.0 - 2.0 * t);
}

void main(void) {
    vec2 uv = clamp(vTextureCoord, uInputClamp.xy, uInputClamp.zw);
    vec4 c = texture(uTexture, uv);
    if (c.a <= 0.001) {
        finalColor = vec4(0.0);
        return;
    }

    vec3 rgb = (uLayerMode == 0 || c.a >= 0.999) ? c.rgb : (c.rgb / c.a);
    vec2 sp = vTextureCoord * uInputSize.xy + uOutputFrame.xy;

    // Accumulate dynamic point/reactor/weapon lights (zero-sqrt smooth cubic squared-distance falloff).
    vec3 dynLight = vec3(0.0);
    if (uLightCount > 0) {
        for (int i = 0; i < 16; i++) {
            if (i >= uLightCount) break;
            vec4 pr = uLightsPosRad[i];
            vec2 dv = sp - pr.xy;
            float rad = max(1.0, pr.z);
            float r2 = rad * rad;
            float d2 = dot(dv, dv);
            if (d2 < r2) {
                vec4 ci = uLightsColorInt[i];
                float t = 1.0 - d2 / r2;
                float att = t * t * t;
                dynLight += ci.rgb * (ci.a * att);
            }
        }
        dynLight *= uCaps.y;
    }

    if (uLayerMode == 0) {
        // L0_Terrain: top-left golden sunlight warmth + diagonal scrolling cloud shadows + cool top haze.
        float sunGrad = clamp(1.0 - (sp.x * (0.45 / 540.0) + sp.y * (0.55 / 720.0)), 0.0, 1.0);
        rgb += uSunTint.rgb * (uSunTint.a * (0.08 + 0.06 * sunGrad));

        float shadowAlpha = min(0.18, max(0.0, uCloudParams.z));
        if (shadowAlpha > 0.001) {
            vec2 cp = sp - uCaps.zw;
            cp.y -= uCloudParams.x * 1.35;
            cp.x += uCloudParams.y * 14.0;
            float band1 = fastCos(cp.x * 0.0085 + cp.y * 0.0062 - 1.5708);
            float band2 = fastCos(cp.x * 0.0052 - cp.y * 0.0091 + 0.1292);
            float cloudMask = smoothstep(0.18, 0.78, 0.5 * band1 + 0.5 * band2);
            rgb *= (1.0 - cloudMask * shadowAlpha);
        }

        float topHaze = smoothstep(320.0, 0.0, sp.y) * (uHazeTint.a * 0.35);
        rgb = mix(rgb, uHazeTint.rgb, clamp(topHaze, 0.0, 0.16));

        rgb += dynLight * 0.65;
        rgb = clampMaxValue(rgb, uCaps.x);
    } else {
        // L2a_GroundAndBoss (1) & L3_AirUnits (2): 1-texel directional rim + dynamic specular bounce.
        float rimStrength = uCloudParams.w;
        if (rimStrength > 0.001) {
            vec2 rimUv = clamp(vTextureCoord - uSunDir * uInputSize.zw, uInputClamp.xy, uInputClamp.zw);
            float neighborA = texture(uTexture, rimUv).a;
            float edge = clamp(1.0 - neighborA, 0.0, 1.0);
            float alphaGate = (uLayerMode == 2) ? smoothstep(0.6, 0.9, c.a) : 1.0;
            rgb += uSunTint.rgb * (edge * alphaGate * rimStrength * 0.28);
        }

        float bounceGain = (uLayerMode == 1) ? 0.55 : 0.42;
        rgb += dynLight * bounceGain;
    }

    rgb = chromaGate(rgb);
    finalColor = vec4(clamp(rgb, 0.0, 1.0) * c.a, c.a);
}
`;

export interface AtmosphereLightUpdate {
  readonly lightCount: number;
  readonly sunDirX: number;
  readonly sunDirY: number;
  readonly sunTintHex: number;
  readonly sunStrength: number;
  readonly hazeTintHex: number;
  readonly hazeAlpha: number;
  readonly scrollPx: number;
  readonly time: number;
  readonly cloudShadowAlpha: number;
  readonly rimStrength: number;
  readonly maxTerrainV: number;
  readonly lightGain: number;
  readonly shakeXPx: number;
  readonly shakeYPx: number;
}

export class AtmosphereLightFilter extends Filter {
  readonly layerMode: LightLayerMode;
  private readonly sunDirArr = new Float32Array(2);
  private readonly sunTintArr = new Float32Array(4);
  private readonly hazeTintArr = new Float32Array(4);
  private readonly cloudParamsArr = new Float32Array(4);
  private readonly capsArr = new Float32Array(4);
  private readonly lightUniforms: UniformGroup<{
    uLightsPosRad: { value: Float32Array; type: 'vec4<f32>'; size: number };
    uLightsColorInt: { value: Float32Array; type: 'vec4<f32>'; size: number };
    uLightCount: { value: number; type: 'i32' };
    uLayerMode: { value: number; type: 'i32' };
    uSunDir: { value: Float32Array; type: 'vec2<f32>' };
    uSunTint: { value: Float32Array; type: 'vec4<f32>' };
    uHazeTint: { value: Float32Array; type: 'vec4<f32>' };
    uCloudParams: { value: Float32Array; type: 'vec4<f32>' };
    uCaps: { value: Float32Array; type: 'vec4<f32>' };
  }>;

  constructor(layerMode: LightLayerMode, sharedLights: SharedLightBuffer) {
    const sunDirArr = new Float32Array([-0.64, -0.77]);
    const sunTintArr = new Float32Array([0.47, 0.43, 0.34, 0.12]);
    const hazeTintArr = new Float32Array([0.14, 0.2, 0.23, 0.09]);
    const cloudParamsArr = new Float32Array([0, 0, 0.15, 0]);
    const capsArr = new Float32Array([0.52, 1.0, 0, 0]);

    const lightUniforms = new UniformGroup({
      uLightsPosRad: { value: sharedLights.posRad, type: 'vec4<f32>', size: MAX_DYNAMIC_LIGHTS },
      uLightsColorInt: { value: sharedLights.colorInt, type: 'vec4<f32>', size: MAX_DYNAMIC_LIGHTS },
      uLightCount: { value: 0, type: 'i32' },
      uLayerMode: { value: layerMode, type: 'i32' },
      uSunDir: { value: sunDirArr, type: 'vec2<f32>' },
      uSunTint: { value: sunTintArr, type: 'vec4<f32>' },
      uHazeTint: { value: hazeTintArr, type: 'vec4<f32>' },
      uCloudParams: { value: cloudParamsArr, type: 'vec4<f32>' },
      uCaps: { value: capsArr, type: 'vec4<f32>' },
    });

    const glProgram = GlProgram.from({
      vertex: DEFAULT_FILTER_VERT,
      fragment: ATMOSPHERE_LIGHT_FRAG,
      name: 'fire-sharker-atmosphere-light-filter',
      preferredFragmentPrecision: 'highp',
    });

    super({
      glProgram,
      padding: 0,
      resolution: 1,
      clipToViewport: false,
      antialias: false,
      resources: {
        lightUniforms,
      },
    });

    this.layerMode = layerMode;
    this.sunDirArr = sunDirArr;
    this.sunTintArr = sunTintArr;
    this.hazeTintArr = hazeTintArr;
    this.cloudParamsArr = cloudParamsArr;
    this.capsArr = capsArr;
    this.lightUniforms = lightUniforms;
  }

  /** Zero-GC per-frame uniform sync. */
  update(params: AtmosphereLightUpdate): void {
    const u = this.lightUniforms.uniforms;
    u.uLightCount = Math.max(0, Math.min(MAX_DYNAMIC_LIGHTS, params.lightCount | 0));
    u.uLayerMode = this.layerMode;

    this.sunDirArr[0] = params.sunDirX;
    this.sunDirArr[1] = params.sunDirY;

    this.sunTintArr[0] = ((params.sunTintHex >>> 16) & 255) / 255;
    this.sunTintArr[1] = ((params.sunTintHex >>> 8) & 255) / 255;
    this.sunTintArr[2] = (params.sunTintHex & 255) / 255;
    this.sunTintArr[3] = params.sunStrength;

    this.hazeTintArr[0] = ((params.hazeTintHex >>> 16) & 255) / 255;
    this.hazeTintArr[1] = ((params.hazeTintHex >>> 8) & 255) / 255;
    this.hazeTintArr[2] = (params.hazeTintHex & 255) / 255;
    this.hazeTintArr[3] = params.hazeAlpha;

    this.cloudParamsArr[0] = params.scrollPx;
    this.cloudParamsArr[1] = params.time;
    this.cloudParamsArr[2] = Math.min(0.18, Math.max(0, params.cloudShadowAlpha));
    this.cloudParamsArr[3] = params.rimStrength;

    this.capsArr[0] = params.maxTerrainV;
    this.capsArr[1] = params.lightGain;
    this.capsArr[2] = params.shakeXPx;
    this.capsArr[3] = params.shakeYPx;

    this.lightUniforms.update();
  }
}
