/**
 * Fire Sharker v0.3 — Dynamic Lighting, Directional Rim & Atmospheric Depth Filter.
 *
 * Three instances (`L0_Terrain`, `L2a_GroundAndBoss`, `L3_AirUnits`) share ONE zero-GC
 * `SharedLightBuffer` (`Float32Array(64)` posRad + `Float32Array(64)` colorInt):
 *  - Mode 0 (`L0_Terrain`): directional golden sun warmth, optional soft diagonal scrolling cloud
 *    shadows (`<= 0.18`), top-of-screen altitude haze (off by default since v0.8), dynamic ground
 *    bounce, and an HSV value cap driven by `maxTerrainV` (v0.8: `1.0`, `0.85` under `high_contrast`).
 *  - Mode 1 (`L2a_GroundAndBoss`) & Mode 2 (`L3_AirUnits`): dynamic weapon/explosion specular
 *    bounce only (the v0.3 1-texel rim light was removed in v0.8: light is baked into the art).
 *  - All modes pass final RGB through `chromaGate(vec3)` and re-premultiply cleanly.
 *  - `L2b_AirShadows` and `L6..L8` NEVER receive this filter.
 */
import type { WeaponId } from '@content/types';
import { Filter, GlProgram, UniformGroup } from 'pixi.js';
import { RENDER_SCALE } from '@content/display';
import { BOSS_RESERVED_SLOTS, FX_SCALE } from '@sim/constants';
import type { WorldState } from '@sim/state/world';
import { WEAPON } from '@render/palette';
import { getBossVisualSpec, resolveBossCoreLightOverride } from '@render/bossVisuals';
import type { BossCoreLivingState } from '@render/livingWorld';
import type { ExplosionFx } from '@render/vfx';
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

/** Pure TypeScript mirror of GLSL `fastCos(float x)` (`fastCos(0) === +1`, `fastCos(π) === -1`). */
export function fastCos(x: number): number {
  const f = x * 0.15915494;
  const t = Math.abs((f - Math.floor(f)) * 2.0 - 1.0);
  return 2.0 * t * t * (3.0 - 2.0 * t) - 1.0;
}

export const MAX_DYNAMIC_LIGHTS = 16;
export const BALANCED_MAX_LIGHTS = 8;
export type LightLayerMode = 0 | 1 | 2;

const MAX_EXPLOSION_LIGHTS = 5;
const REDUCED_FLASH_LIGHT_SCALE = 0.35;

const FLAME_R = ((WEAPON.flame.bright >>> 16) & 255) / 255;
const FLAME_G = ((WEAPON.flame.bright >>> 8) & 255) / 255;
const FLAME_B = (WEAPON.flame.bright & 255) / 255;

const BEAM_R = ((WEAPON.beam.mid >>> 16) & 255) / 255;
const BEAM_G = ((WEAPON.beam.mid >>> 8) & 255) / 255;
const BEAM_B = (WEAPON.beam.mid & 255) / 255;

const SPREAD_R = ((WEAPON.spread.bright >>> 16) & 255) / 255;
const SPREAD_G = ((WEAPON.spread.bright >>> 8) & 255) / 255;
const SPREAD_B = (WEAPON.spread.bright & 255) / 255;

const SEEKER_R = ((WEAPON.seeker.bright >>> 16) & 255) / 255;
const SEEKER_G = ((WEAPON.seeker.bright >>> 8) & 255) / 255;
const SEEKER_B = (WEAPON.seeker.bright & 255) / 255;

const FLAMER_R = ((WEAPON.flamer.mid >>> 16) & 255) / 255;
const FLAMER_G = ((WEAPON.flamer.mid >>> 8) & 255) / 255;
const FLAMER_B = (WEAPON.flamer.mid & 255) / 255;

const CHAKRAM_R = ((WEAPON.chakram.bright >>> 16) & 255) / 255;
const CHAKRAM_G = ((WEAPON.chakram.bright >>> 8) & 255) / 255;
const CHAKRAM_B = (WEAPON.chakram.bright & 255) / 255;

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
  /** Optional per-core live states from `LivingWorldSystem.boss.cores` (for multi-core bosses). */
  readonly bossCores?: readonly Readonly<BossCoreLivingState>[];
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
 * When `reducedFlash` is true, all light intensities are scaled by `0.35×` and weapon light radius growth is capped at `1.0×`.
 */
export function packDynamicLights(buffer: SharedLightBuffer, input: PackDynamicLightsInput): number {
  buffer.clear();
  const cap = Math.max(0, Math.min(MAX_DYNAMIC_LIGHTS, input.maxLights | 0));
  if (cap === 0) return 0;

  const { world, explosions, scrollPx, vfxTick, alpha, shakeXPx, shakeYPx, reducedFlash } = input;
  const flashScale = reducedFlash ? REDUCED_FLASH_LIGHT_SCALE : 1.0;

  // 1. Active boss exposed reactor core(s) — data-driven via `BossVisualSpec` (single- or multi-core)
  const boss = world.boss;
  const bossSpec = boss.active && boss.bossId !== null ? getBossVisualSpec(boss.bossId) : null;
  if (boss.active && bossSpec !== null) {
    const bxLogical = Math.round((boss.x - boss.vx * (1 - alpha)) / FX_SCALE);
    const byLogical = Math.round((boss.y - boss.vy * (1 - alpha)) / FX_SCALE);
    const pulse = 0.85 + 0.15 * Math.sin((vfxTick * 2 * Math.PI) / 24);
    const allHardpointsBroken =
      boss.totalHardpoints > 0 && boss.destroyedHardpoints >= boss.totalHardpoints;
    const bossCores = input.bossCores;
    const enemies = world.pools.enemies;

    for (let c = 0; c < bossSpec.cores.length && buffer.count < cap; c++) {
      const coreSpec = bossSpec.cores[c]!;
      const liveCore = bossCores && c < bossCores.length ? bossCores[c] : undefined;
      if (liveCore && !liveCore.alive) continue;

      let openT: number;
      if (liveCore) {
        openT = liveCore.armorBroken
          ? liveCore.shutterOpenT > 0.01
            ? liveCore.shutterOpenT
            : 1.0
          : liveCore.shutterOpenT;
      } else {
        openT = allHardpointsBroken
          ? input.bossShutterOpenT > 0.01
            ? input.bossShutterOpenT
            : 1.0
          : input.bossShutterOpenT;
      }

      if (openT > 0.1) {
        const coreLight = resolveBossCoreLightOverride(bossSpec, c, boss.phaseIndex, boss.enrageVariant);
        let coreXLogical = bxLogical + coreSpec.offsetX;
        let coreYLogical = byLogical + coreSpec.offsetY;
        let depthScale = 1;
        let depthAlpha = 1;
        for (let i = 0; i < Math.min(BOSS_RESERVED_SLOTS, enemies.length); i++) {
          const en = enemies[i]!;
          if (en.active && en.bossPartId === coreSpec.corePartId) {
            coreXLogical = bxLogical + (en.x - boss.x) / FX_SCALE;
            coreYLogical = byLogical + (en.y - boss.y) / FX_SCALE;
            // A dimmed underpass hull (S6) sinks its core light with it: same transform as `SpritePool.dimSubmerged`.
            if (en.bossPresence === 3 && bossSpec.submergedHullAlpha) {
              depthScale = bossSpec.submergedHullScale ?? 1;
              depthAlpha = bossSpec.submergedHullAlpha;
              coreXLogical = bxLogical + (coreXLogical - bxLogical) * depthScale;
              coreYLogical = byLogical + (coreYLogical - byLogical) * depthScale;
            }
            break;
          }
        }
        buffer.push(
          coreXLogical * RENDER_SCALE + shakeXPx,
          coreYLogical * RENDER_SCALE + shakeYPx,
          coreSpec.coreLightRadius2x * depthScale,
          1.0,
          coreLight.rgb[0],
          coreLight.rgb[1],
          coreLight.rgb[2],
          coreLight.intensity * openT * pulse * flashScale * depthAlpha,
          cap,
        );
      }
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
    let weaponId: WeaponId | null = null;
    let maxWeaponLevel = world.players[pilot]?.weaponLevel ?? 1;

    for (let i = 0; i < shots.length; i++) {
      const shot = shots[i]!;
      if (!shot.active || shot.pilot !== pilot || shot.isInterceptor || shot.isShrapnel || shot.genDepth > 0 || shot.shotBehavior >= 2) continue;
      const sx = (shot.prevX + (shot.x - shot.prevX) * alpha) / FX_SCALE;
      const sy = (shot.prevY + (shot.y - shot.prevY) * alpha) / FX_SCALE;
      if (count === 0) {
        weaponId = shot.weaponId;
        muzzleX = shot.originX / FX_SCALE;
        muzzleY = shot.originY / FX_SCALE;
      }
      if (shot.weaponLevel > maxWeaponLevel) maxWeaponLevel = shot.weaponLevel;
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
    const weaponLevel = maxWeaponLevel < 1 ? 1 : maxWeaponLevel > 6 ? 6 : maxWeaponLevel;
    const rawRadScale = 0.8 + 0.08 * weaponLevel;
    const radScale = reducedFlash ? Math.min(1.0, rawRadScale) : rawRadScale;
    const rawIntScale = 0.78 + 0.06 * weaponLevel;
    const intScale = reducedFlash ? rawIntScale * REDUCED_FLASH_LIGHT_SCALE : rawIntScale;

    if (weaponId === 'wpn_flame') {
      const frontY = minY + spanY * 0.25;
      buffer.push(
        avgX * RENDER_SCALE + shakeXPx,
        frontY * RENDER_SCALE + shakeYPx,
        88 * radScale,
        0.0,
        FLAME_R,
        FLAME_G,
        FLAME_B,
        0.34 * intScale,
        cap,
      );
      if (spanY > 28 && buffer.count < cap) {
        buffer.push(
          muzzleX * RENDER_SCALE + shakeXPx,
          (muzzleY - 12) * RENDER_SCALE + shakeYPx,
          68 * radScale,
          0.0,
          FLAME_R,
          FLAME_G,
          FLAME_B,
          0.28 * intScale,
          cap,
        );
      }
    } else if (weaponId === 'wpn_beam') {
      const midY = (minY + maxY) * 0.5;
      buffer.push(
        avgX * RENDER_SCALE + shakeXPx,
        midY * RENDER_SCALE + shakeYPx,
        92 * radScale,
        0.0,
        BEAM_R,
        BEAM_G,
        BEAM_B,
        0.32 * intScale,
        cap,
      );
      if (spanY > 40 && buffer.count < cap) {
        buffer.push(
          muzzleX * RENDER_SCALE + shakeXPx,
          (muzzleY - 16) * RENDER_SCALE + shakeYPx,
          70 * radScale,
          0.0,
          BEAM_R,
          BEAM_G,
          BEAM_B,
          0.26 * intScale,
          cap,
        );
      }
    } else if (weaponId === 'wpn_seeker') {
      buffer.push(
        muzzleX * RENDER_SCALE + shakeXPx,
        (muzzleY - 12) * RENDER_SCALE + shakeYPx,
        66 * radScale,
        0.0,
        SEEKER_R,
        SEEKER_G,
        SEEKER_B,
        0.26 * intScale,
        cap,
      );
      if (count >= 2 && buffer.count < cap) {
        buffer.push(
          avgX * RENDER_SCALE + shakeXPx,
          avgY * RENDER_SCALE + shakeYPx,
          76 * radScale,
          0.0,
          SEEKER_R,
          SEEKER_G,
          SEEKER_B,
          0.24 * intScale,
          cap,
        );
      }
    } else if (weaponId === 'wpn_flamer') {
      buffer.push(
        muzzleX * RENDER_SCALE + shakeXPx,
        (muzzleY - 14) * RENDER_SCALE + shakeYPx,
        76 * radScale,
        0.0,
        FLAMER_R,
        FLAMER_G,
        FLAMER_B,
        0.32 * intScale,
        cap,
      );
      if (spanY > 24 && buffer.count < cap) {
        const frontY = minY + spanY * 0.35;
        buffer.push(
          avgX * RENDER_SCALE + shakeXPx,
          frontY * RENDER_SCALE + shakeYPx,
          92 * radScale,
          0.0,
          FLAMER_R,
          FLAMER_G,
          FLAMER_B,
          0.3 * intScale,
          cap,
        );
      }
    } else if (weaponId === 'wpn_chakram') {
      buffer.push(
        muzzleX * RENDER_SCALE + shakeXPx,
        (muzzleY - 12) * RENDER_SCALE + shakeYPx,
        66 * radScale,
        0.0,
        CHAKRAM_R,
        CHAKRAM_G,
        CHAKRAM_B,
        0.26 * intScale,
        cap,
      );
      if (count >= 2 && buffer.count < cap) {
        buffer.push(
          avgX * RENDER_SCALE + shakeXPx,
          avgY * RENDER_SCALE + shakeYPx,
          76 * radScale,
          0.0,
          CHAKRAM_R,
          CHAKRAM_G,
          CHAKRAM_B,
          0.24 * intScale,
          cap,
        );
      }
    } else {
      buffer.push(
        muzzleX * RENDER_SCALE + shakeXPx,
        (muzzleY - 14) * RENDER_SCALE + shakeYPx,
        68 * radScale,
        0.0,
        SPREAD_R,
        SPREAD_G,
        SPREAD_B,
        0.26 * intScale,
        cap,
      );
      if (count >= 3 && buffer.count < cap) {
        buffer.push(
          avgX * RENDER_SCALE + shakeXPx,
          avgY * RENDER_SCALE + shakeYPx,
          74 * radScale,
          0.0,
          SPREAD_R,
          SPREAD_G,
          SPREAD_B,
          0.22 * intScale,
          cap,
        );
      }
    }
  }

  // 4. Electric Cobalt Kinetic Catch bounce flash (`wpn_chakram`, reg 7 `LAST_CATCH_ANY_TICK` = `world.tick + 1` on catch, brief 12t pulse)
  for (let pilot = 0; pilot < 2 && buffer.count < cap; pilot++) {
    const p = world.players[pilot];
    if (!p || !p.active || p.status !== 'Alive' || p.weaponId !== 'wpn_chakram') continue;
    const lastCatchPlusOne = p.overhaulRegs[7] ?? 0;
    if (lastCatchPlusOne <= 0) continue;
    const age = world.tick - (lastCatchPlusOne - 1);
    if (age < 0 || age >= 12) continue;
    const catchFlash = Math.min(1, Math.max(0, (12 - age) / 12));
    const px = (p.prevX + (p.x - p.prevX) * alpha) / FX_SCALE;
    const py = (p.prevY + (p.y - p.prevY) * alpha) / FX_SCALE;
    buffer.push(
      px * RENDER_SCALE + shakeXPx,
      py * RENDER_SCALE + shakeYPx,
      48 + 14 * catchFlash,
      0.0,
      CHAKRAM_R,
      CHAKRAM_G,
      CHAKRAM_B,
      0.22 * catchFlash * flashScale,
      cap,
    );
  }

  return buffer.count;
}

/** GLSL ES 3.00 fragment shader for L0 atmosphere/clouds/lighting & L2a/L3 dynamic bounce. */
export const ATMOSPHERE_LIGHT_FRAG = /* glsl */ `#version 300 es
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform vec4 uInputSize;
uniform vec4 uInputClamp;
uniform vec4 uOutputFrame;
uniform vec4 uGlobalFrame;

uniform vec4 uLightsPosRad[16];
uniform vec4 uLightsColorInt[16];
uniform int uLightCount;
uniform int uLayerMode;
uniform vec4 uSunTint;
uniform vec4 uHazeTint;
uniform vec4 uCloudParams;
uniform vec4 uCaps;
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

    vec3 rgb = (c.a >= 0.999) ? c.rgb : (c.rgb / c.a);
    vec2 sp = vTextureCoord * uInputSize.xy + uOutputFrame.xy + uGlobalFrame.xy;
    // Lights and clouds use the same 540 × 720 coordinates on every camera.
    sp.y *= uCloudParams.w;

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
            cp.y -= uCloudParams.x;
            cp.x += uCloudParams.y * 14.0;
            // Y spatial frequencies aligned to exact integer multiples of 2*pi/2048 (2 and 3)
            // for C1-seamless wrap when pre-multiplied uCloudParams.x wraps at 2048.
            float band1 = fastCos(cp.x * 0.0085 + cp.y * 0.006135923 - 1.5708);
            float band2 = fastCos(cp.x * 0.0052 - cp.y * 0.009203885 + 0.1292);
            float cloudMask = smoothstep(0.18, 0.78, 0.5 * band1 + 0.5 * band2);
            rgb *= (1.0 - cloudMask * shadowAlpha);
        }

        float topHaze = (1.0 - smoothstep(0.0, 320.0, sp.y)) * (uHazeTint.a * 0.35);
        rgb = mix(rgb, uHazeTint.rgb, clamp(topHaze, 0.0, 0.16));

        rgb += dynLight * 0.65;
        rgb = clampMaxValue(rgb, uCaps.x);
    } else {
        // L2a_GroundAndBoss (1) & L3_AirUnits (2): dynamic bounce only.
        float bounceGain = (uLayerMode == 1) ? 0.55 : 0.42;
        rgb += dynLight * bounceGain;
    }

    rgb = chromaGate(rgb);
    finalColor = vec4(clamp(rgb, 0.0, 1.0) * c.a, c.a);
}
`;

function glslSmoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Pure TypeScript mirror of `ATMOSPHERE_LIGHT_FRAG`'s Mode-0 cloud shadow mask `[0, 1]`.
 * `cloudScrollPx` is pre-multiplied by `1.35` and wrapped modulo `2048` identically to `uCloudParams.x`.
 */
export function evalCloudShadowMask(
  x: number,
  y: number,
  cloudScrollPx: number,
  time: number,
  shakeXPx = 0,
  shakeYPx = 0,
): number {
  const cpX = x - shakeXPx + time * 14.0;
  const cpY = y - shakeYPx - cloudScrollPx;
  const band1 = fastCos(cpX * 0.0085 + cpY * 0.006135923 - 1.5708);
  const band2 = fastCos(cpX * 0.0052 - cpY * 0.009203885 + 0.1292);
  return glslSmoothstep(0.18, 0.78, 0.5 * band1 + 0.5 * band2);
}

export interface EvalL0TerrainInput {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly x: number;
  readonly y: number;
  readonly sunTintHex: number;
  readonly sunStrength: number;
  readonly hazeTintHex: number;
  readonly hazeAlpha: number;
  readonly cloudScrollPx: number;
  readonly time: number;
  readonly cloudShadowAlpha: number;
  readonly maxTerrainV: number;
  readonly lightGain?: number;
  readonly shakeXPx?: number;
  readonly shakeYPx?: number;
  readonly lights?: Readonly<SharedLightBuffer>;
  readonly lightCount?: number;
}

/** Pure TypeScript mirror of `ATMOSPHERE_LIGHT_FRAG` Mode 0 (`L0_Terrain`) on straight `[0, 1]` RGB. */
export function evalL0TerrainRgb(input: EvalL0TerrainInput): [number, number, number] {
  const shakeXPx = input.shakeXPx ?? 0;
  const shakeYPx = input.shakeYPx ?? 0;
  const lightGain = input.lightGain ?? 1.0;

  let dynR = 0;
  let dynG = 0;
  let dynB = 0;
  const lights = input.lights;
  const count = lights ? Math.max(0, Math.min(MAX_DYNAMIC_LIGHTS, (input.lightCount ?? lights.count) | 0)) : 0;
  if (lights && count > 0) {
    for (let i = 0; i < count; i++) {
      const o = i * 4;
      const dx = input.x - (lights.posRad[o] ?? 0);
      const dy = input.y - (lights.posRad[o + 1] ?? 0);
      const rad = Math.max(1.0, lights.posRad[o + 2] ?? 1);
      const r2 = rad * rad;
      const d2 = dx * dx + dy * dy;
      if (d2 < r2) {
        const t = 1.0 - d2 / r2;
        const att = t * t * t;
        const ci = (lights.colorInt[o + 3] ?? 0) * att;
        dynR += (lights.colorInt[o] ?? 0) * ci;
        dynG += (lights.colorInt[o + 1] ?? 0) * ci;
        dynB += (lights.colorInt[o + 2] ?? 0) * ci;
      }
    }
    dynR *= lightGain;
    dynG *= lightGain;
    dynB *= lightGain;
  }

  const sunTintR = ((input.sunTintHex >>> 16) & 255) / 255;
  const sunTintG = ((input.sunTintHex >>> 8) & 255) / 255;
  const sunTintB = (input.sunTintHex & 255) / 255;
  const sunGrad = Math.max(0, Math.min(1, 1.0 - (input.x * (0.45 / 540.0) + input.y * (0.55 / 720.0))));
  const sunFactor = input.sunStrength * (0.08 + 0.06 * sunGrad);
  let r = input.r + sunTintR * sunFactor;
  let g = input.g + sunTintG * sunFactor;
  let b = input.b + sunTintB * sunFactor;

  const shadowAlpha = Math.min(0.18, Math.max(0.0, input.cloudShadowAlpha));
  if (shadowAlpha > 0.001) {
    const cloudMask = evalCloudShadowMask(input.x, input.y, input.cloudScrollPx, input.time, shakeXPx, shakeYPx);
    const dim = 1.0 - cloudMask * shadowAlpha;
    r *= dim;
    g *= dim;
    b *= dim;
  }

  const hazeTintR = ((input.hazeTintHex >>> 16) & 255) / 255;
  const hazeTintG = ((input.hazeTintHex >>> 8) & 255) / 255;
  const hazeTintB = (input.hazeTintHex & 255) / 255;
  const topHaze = Math.max(0, Math.min(0.16, (1.0 - glslSmoothstep(0.0, 320.0, input.y)) * (input.hazeAlpha * 0.35)));
  r = r + (hazeTintR - r) * topHaze;
  g = g + (hazeTintG - g) * topHaze;
  b = b + (hazeTintB - b) * topHaze;

  r += dynR * 0.65;
  g += dynG * 0.65;
  b += dynB * 0.65;

  const v = Math.max(r, g, b);
  if (v > input.maxTerrainV && v > 1e-6) {
    const k = input.maxTerrainV / v;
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

export interface AtmosphereLightUpdate {
  readonly lightCount: number;
  readonly sunTintHex: number;
  readonly sunStrength: number;
  readonly hazeTintHex: number;
  readonly hazeAlpha: number;
  readonly scrollPx: number;
  readonly time: number;
  readonly cloudShadowAlpha: number;
  readonly maxTerrainV: number;
  readonly lightGain: number;
  readonly shakeXPx: number;
  readonly shakeYPx: number;
  readonly inverseCameraY?: number;
}

export class AtmosphereLightFilter extends Filter {
  readonly layerMode: LightLayerMode;
  private readonly sunTintArr: Float32Array;
  private readonly hazeTintArr: Float32Array;
  private readonly cloudParamsArr: Float32Array;
  private readonly capsArr: Float32Array;
  private readonly lightUniforms: UniformGroup<{
    uLightsPosRad: { value: Float32Array; type: 'vec4<f32>'; size: number };
    uLightsColorInt: { value: Float32Array; type: 'vec4<f32>'; size: number };
    uLightCount: { value: number; type: 'i32' };
    uLayerMode: { value: number; type: 'i32' };
    uSunTint: { value: Float32Array; type: 'vec4<f32>' };
    uHazeTint: { value: Float32Array; type: 'vec4<f32>' };
    uCloudParams: { value: Float32Array; type: 'vec4<f32>' };
    uCaps: { value: Float32Array; type: 'vec4<f32>' };
  }>;

  constructor(layerMode: LightLayerMode, sharedLights: SharedLightBuffer) {
    const sunTintArr = new Float32Array([0.47, 0.43, 0.34, 0.12]);
    const hazeTintArr = new Float32Array([0.14, 0.2, 0.23, 0.09]);
    const cloudParamsArr = new Float32Array([0, 0, 0.15, 1]);
    const capsArr = new Float32Array([0.52, 1.0, 0, 0]);

    const lightUniforms = new UniformGroup({
      uLightsPosRad: { value: sharedLights.posRad, type: 'vec4<f32>', size: MAX_DYNAMIC_LIGHTS },
      uLightsColorInt: { value: sharedLights.colorInt, type: 'vec4<f32>', size: MAX_DYNAMIC_LIGHTS },
      uLightCount: { value: 0, type: 'i32' },
      uLayerMode: { value: layerMode, type: 'i32' },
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
    this.cloudParamsArr[3] = params.inverseCameraY ?? 1;

    this.capsArr[0] = params.maxTerrainV;
    this.capsArr[1] = params.lightGain;
    this.capsArr[2] = params.shakeXPx;
    this.capsArr[3] = params.shakeYPx;

    this.lightUniforms.update();
  }
}
