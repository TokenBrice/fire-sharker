// @vitest-environment jsdom
/**
 * Fire Sharker v0.3 — Wave 3 WT3A Headless WebGL2 Shader, Lighting & Palette Law Unit Tests.
 *
 * Runs 100% headlessly in Vitest (ZERO WebGL context required):
 *  - Exhaustive 5-path `chromaGate` proof (`32³` RGB cube + dense boundary sweep across
 *    `raw`, `deuteranopia`, `protanopia`, `tritanopia`, `high_contrast`).
 *  - Silent `probeGlProgram` + `isWebGL2Context` compile/link/cleanup verification.
 *  - Zero-GC `packDynamicLights` priority, grouping, caps (`8` vs `16`), and `reducedFlash` `0.35×` proof.
 *  - GLSL ES 3.00 contract & `PixiRenderer` unfiltered layer isolation assertions.
 */
import { ColorMatrixFilter } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_RESOLVED_LOADOUT_EXTRAS } from '../sim/helpers/testRegistry';
import { RENDER_H, RENDER_SCALE, RENDER_W } from '@content/display';
import { FX_SCALE } from '@sim/constants';
import type { ResolvedPilotLoadout } from '@content/types';
import { createWorldState, type WorldState } from '@sim/state/world';
import { BIOME_IDS, BIOME_THEMES } from '@render/biomes';
import {
  BOSS_S1_VISUAL_SPEC,
  registerBossVisualSpec,
  unregisterBossVisualSpec,
  type BossVisualSpec,
} from '@render/bossVisuals';
import { DEFAULT_RENDER_ACCESSIBILITY, HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  ENEMY_BULLET_HUE_BAND,
  FORBIDDEN_BULLET_BAND,
  TERRAIN_LIMITS,
  WEAPON,
  applyColorMatrix,
  isInForbiddenBulletBand,
  rgbToHsv,
  type ColorMatrix,
} from '@render/palette';
import { PixiRenderer } from '@render/renderer';
import {
  ATMOSPHERE_LIGHT_FRAG,
  AtmosphereLightFilter,
  BALANCED_MAX_LIGHTS,
  MAX_DYNAMIC_LIGHTS,
  SharedLightBuffer,
  evalCloudShadowMask,
  evalL0TerrainRgb,
  packDynamicLights,
} from '@render/shaders/atmosphereLightFilter';
import {
  CHROMA_GATE_GLSL,
  CHROMA_GATE_HUE_MAX,
  CHROMA_GATE_HUE_MIN,
  CHROMA_GATE_MAX_S,
  CHROMA_GATE_MIN_S,
  CHROMA_GATE_MIN_V,
  applyChromaGateRgb,
} from '@render/shaders/chromaGate';
import { isWebGL2Context, prepareGlsl300, probeGlProgram, type GlProbeContext } from '@render/shaders/glProbe';
import { SHARP_BILINEAR_FRAG, SHARP_BILINEAR_VERT } from '@render/shaders/sharpBilinearFilter';
import {
  DEFAULT_FILTER_VERT,
  WATER_FILTER_FRAG,
  WATER_MAX_CAUSTIC_STRENGTH,
  WATER_MODE_MAX_SAT,
  WaterFilter,
  evalWaterCausticRgb,
  fastCos,
} from '@render/shaders/waterFilter';
import type { ExplosionFx } from '@render/vfx';

function hsvToRgb01(hDeg: number, s: number, v: number): [number, number, number] {
  const h = ((hDeg % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [r + m, g + m, b + m];
}

const ALL_FIVE_PATHS: ReadonlyArray<readonly [string, ColorMatrix | null]> = [
  ['raw', null],
  ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
  ['high_contrast', HIGH_CONTRAST_MATRIX],
];

describe('v0.8 — narrowed chromaGate bullet-band 5-path proof', () => {
  it('blocks 100% of forbidden-band leaks on the exhaustive 32³ RGB cube across all 5 display paths', () => {
    const leaks: string[] = [];
    for (let ri = 0; ri < 32; ri++) {
      const r01 = ri / 31;
      for (let gi = 0; gi < 32; gi++) {
        const g01 = gi / 31;
        for (let bi = 0; bi < 32; bi++) {
          const b01 = bi / 31;
          const [gr, gg, gb] = applyChromaGateRgb(r01, g01, b01);
          const r8 = Math.round(gr * 255);
          const g8 = Math.round(gg * 255);
          const b8 = Math.round(gb * 255);
          for (const [pathName, matrix] of ALL_FIVE_PATHS) {
            const [tr, tg, tb] = matrix ? applyColorMatrix(matrix, r8, g8, b8, 255) : [r8, g8, b8];
            if (isInForbiddenBulletBand(tr, tg, tb)) {
              leaks.push(`${pathName}: in=(${ri},${gi},${bi}) out=(${tr},${tg},${tb})`);
              if (leaks.length >= 10) break;
            }
          }
          if (leaks.length >= 10) break;
        }
        if (leaks.length >= 10) break;
      }
      if (leaks.length >= 10) break;
    }
    expect(leaks).toEqual([]);
  });

  it('blocks 100% of forbidden-band leaks on dense H ∈ [245°, 360°], V ∈ [0.15..1.0] step 0.0125, S ∈ [0.05..1.0] step 0.025 boundary sweep', () => {
    const leaks: string[] = [];
    for (let h = 245; h <= 360; h += 0.5) {
      for (let v = 0.15; v <= 1.0001; v += 0.0125) {
        const vc = Math.min(1, v);
        for (let s = 0.05; s <= 1.0001; s += 0.025) {
          const sc = Math.min(1, s);
          const [r01, g01, b01] = hsvToRgb01(h, sc, vc);
          const [gr, gg, gb] = applyChromaGateRgb(r01, g01, b01);
          const r8 = Math.round(gr * 255);
          const g8 = Math.round(gg * 255);
          const b8 = Math.round(gb * 255);
          for (const [pathName, matrix] of ALL_FIVE_PATHS) {
            const [tr, tg, tb] = matrix ? applyColorMatrix(matrix, r8, g8, b8, 255) : [r8, g8, b8];
            if (isInForbiddenBulletBand(tr, tg, tb)) {
              leaks.push(`${pathName}: H=${h} S=${sc.toFixed(2)} V=${vc.toFixed(2)} -> (${tr},${tg},${tb})`);
              if (leaks.length >= 10) break;
            }
          }
          if (leaks.length >= 10) break;
        }
        if (leaks.length >= 10) break;
      }
      if (leaks.length >= 10) break;
    }
    expect(leaks).toEqual([]);
  });

  it('passes non-forbidden combat hues (green, olive, orange, cyan, gold, crimson) through unmodified', () => {
    const safeSamples: ReadonlyArray<readonly [string, number, number, number]> = [
      ['olive grass', 0x3d / 255, 0x4f / 255, 0x2e / 255],
      ['emerald beam', 0x24 / 255, 0xeb / 255, 0x74 / 255],
      ['shark flame orange', 0xff / 255, 0x85 / 255, 0x1b / 255],
      ['spread cyan', 0x6e / 255, 0xf2 / 255, 0xff / 255],
      ['p2 gold', 0xff / 255, 0xc9 / 255, 0x33 / 255],
      ['p1 crimson (H~0°)', 0xd9 / 255, 0x2b / 255, 0x2b / 255],
      ['cobalt tip (H~222°)', 0x3d / 255, 0x7d / 255, 0xff / 255],
      ['dark violet (V<=0.22)', 0x30 / 255, 0x05 / 255, 0x35 / 255],
    ];
    for (const [, r, g, b] of safeSamples) {
      const [gr, gg, gb] = applyChromaGateRgb(r, g, b);
      expect(gr).toBeCloseTo(r, 6);
      expect(gg).toBeCloseTo(g, 6);
      expect(gb).toBeCloseTo(b, 6);
    }

    // v0.8: violet, rose and crimson outside the bullet-like S/V window are usable again (untouched)
    const nowLegal: ReadonlyArray<readonly [string, number, number, number]> = [
      ['muted violet (H~285, S 0.40, V 0.80)', 0xb6 / 255, 0x7a / 255, 0xcc / 255],
      ['deep violet (H~280, V 0.50)', 0x5e / 255, 0x13 / 255, 0x80 / 255],
      ['rose crimson (H~352)', 0xe0 / 255, 0x1f / 255, 0x3a / 255],
      ['indigo (H~262)', 0x5a / 255, 0x30 / 255, 0xe0 / 255],
    ];
    for (const [name, r, g, b] of nowLegal) {
      const [gr, gg, gb] = applyChromaGateRgb(r, g, b);
      expect(gr, name).toBeCloseTo(r, 6);
      expect(gg, name).toBeCloseTo(g, 6);
      expect(gb, name).toBeCloseTo(b, 6);
    }

    // Bullet-like magenta is cleanly desaturated to S = CHROMA_GATE_MAX_S (0.30) preserving V
    const [mr, mg, mb] = applyChromaGateRgb(1.0, 0.22, 0.83);
    const hsv = rgbToHsv(Math.round(mr * 255), Math.round(mg * 255), Math.round(mb * 255));
    expect(hsv.s).toBeLessThanOrEqual(CHROMA_GATE_MAX_S + 0.005);
    expect(hsv.v).toBeCloseTo(1.0, 2);
  });

  it('forbidden band = 280–340° bullet-like pixels (S > 0.55, V > 0.55), strictly wider than the enemy bullet band', () => {
    expect(FORBIDDEN_BULLET_BAND).toEqual({ hueMin: 280, hueMax: 340, minS: 0.55, minV: 0.55 });
    expect(FORBIDDEN_BULLET_BAND.hueMin).toBeLessThanOrEqual(ENEMY_BULLET_HUE_BAND.min - 5);
    expect(FORBIDDEN_BULLET_BAND.hueMax).toBeGreaterThanOrEqual(ENEMY_BULLET_HUE_BAND.max + 5);
    // The gate trigger covers the band (plus its display-matrix pre-image margin) and its output sits below the S floor
    expect(CHROMA_GATE_HUE_MIN).toBeLessThanOrEqual(FORBIDDEN_BULLET_BAND.hueMin);
    expect(CHROMA_GATE_HUE_MAX).toBeGreaterThanOrEqual(FORBIDDEN_BULLET_BAND.hueMax);
    expect(CHROMA_GATE_MIN_S).toBeLessThanOrEqual(FORBIDDEN_BULLET_BAND.minS);
    expect(CHROMA_GATE_MIN_V).toBeLessThanOrEqual(FORBIDDEN_BULLET_BAND.minV);
    expect(CHROMA_GATE_MAX_S).toBeLessThan(FORBIDDEN_BULLET_BAND.minS);
    // Only bullet-like pixels are forbidden: dim or pastel magenta is legal outside L6
    expect(isInForbiddenBulletBand(0xff, 0x38, 0xd4)).toBe(true); // ENEMY_BULLET.body
    expect(isInForbiddenBulletBand(0x80, 0x1c, 0x6a)).toBe(false); // V 0.50
    expect(isInForbiddenBulletBand(0xe6, 0xa0, 0xd8)).toBe(false); // S 0.30
    expect(isInForbiddenBulletBand(0xff, 0x30, 0x48)).toBe(false); // H 353 crimson
  });
});

describe('WT3A — glProbe silent WebGL2 capability & shader compilation probe', () => {
  interface MockGlTracker {
    gl: GlProbeContext & { createVertexArray(): object };
    createdShaders: object[];
    deletedShaders: object[];
    createdPrograms: object[];
    deletedPrograms: object[];
    compiledSources: string[];
  }

  function makeMockGl(opts: { vertOk?: boolean; fragOk?: boolean; linkOk?: boolean } = {}): MockGlTracker {
    const vertOk = opts.vertOk ?? true;
    const fragOk = opts.fragOk ?? true;
    const linkOk = opts.linkOk ?? true;
    const createdShaders: object[] = [];
    const deletedShaders: object[] = [];
    const createdPrograms: object[] = [];
    const deletedPrograms: object[] = [];
    const compiledSources: string[] = [];
    const shaderTypes = new WeakMap<object, number>();

    const gl: GlProbeContext & { createVertexArray(): object } = {
      VERTEX_SHADER: 0x8b31,
      FRAGMENT_SHADER: 0x8b30,
      COMPILE_STATUS: 0x8b81,
      LINK_STATUS: 0x8b82,
      createVertexArray: () => ({}),
      createShader(type: number) {
        const s = { type };
        shaderTypes.set(s, type);
        createdShaders.push(s);
        return s as unknown as WebGLShader;
      },
      shaderSource(_shader: WebGLShader, source: string) {
        compiledSources.push(source);
      },
      compileShader() {},
      getShaderParameter(shader: WebGLShader, pname: number) {
        if (pname !== gl.COMPILE_STATUS) return false;
        const t = shaderTypes.get(shader as unknown as object);
        return t === gl.VERTEX_SHADER ? vertOk : fragOk;
      },
      deleteShader(shader: WebGLShader | null) {
        if (shader) deletedShaders.push(shader as unknown as object);
      },
      createProgram() {
        const p = {};
        createdPrograms.push(p);
        return p as unknown as WebGLProgram;
      },
      attachShader() {},
      linkProgram() {},
      getProgramParameter(_program: WebGLProgram, pname: number) {
        return pname === gl.LINK_STATUS ? linkOk : false;
      },
      deleteProgram(program: WebGLProgram | null) {
        if (program) deletedPrograms.push(program as unknown as object);
      },
    };

    return { gl, createdShaders, deletedShaders, createdPrograms, deletedPrograms, compiledSources };
  }

  it('returns true on clean compile & link, normalizes GLSL ES 3.00 headers, and deletes all temporary handles', () => {
    const spyErr = vi.spyOn(console, 'error').mockImplementation(() => {});
    const spyWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const mock = makeMockGl({ vertOk: true, fragOk: true, linkOk: true });
      expect(isWebGL2Context(mock.gl)).toBe(true);
      expect(probeGlProgram(mock.gl, DEFAULT_FILTER_VERT, WATER_FILTER_FRAG)).toBe(true);
      expect(mock.createdShaders).toHaveLength(2);
      expect(mock.deletedShaders).toHaveLength(2);
      expect(mock.createdPrograms).toHaveLength(1);
      expect(mock.deletedPrograms).toHaveLength(1);
      expect(mock.compiledSources[0]?.startsWith('#version 300 es\nprecision highp float;')).toBe(true);
      expect(mock.compiledSources[1]?.startsWith('#version 300 es\nprecision highp float;')).toBe(true);
      expect(spyErr).not.toHaveBeenCalled();
      expect(spyWarn).not.toHaveBeenCalled();
    } finally {
      spyErr.mockRestore();
      spyWarn.mockRestore();
    }
  });

  it('returns false silently and still deletes all handles on vertex compile, fragment compile, or link failure', () => {
    const spyErr = vi.spyOn(console, 'error').mockImplementation(() => {});
    const spyWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      for (const cfg of [
        { vertOk: false, fragOk: true, linkOk: true, expectProg: 0 },
        { vertOk: true, fragOk: false, linkOk: true, expectProg: 0 },
        { vertOk: true, fragOk: true, linkOk: false, expectProg: 1 },
      ]) {
        const mock = makeMockGl(cfg);
        expect(probeGlProgram(mock.gl, DEFAULT_FILTER_VERT, ATMOSPHERE_LIGHT_FRAG)).toBe(false);
        expect(mock.deletedShaders).toHaveLength(mock.createdShaders.length);
        expect(mock.deletedPrograms).toHaveLength(cfg.expectProg);
      }

      expect(probeGlProgram(null, DEFAULT_FILTER_VERT, WATER_FILTER_FRAG)).toBe(false);
      expect(probeGlProgram(undefined, DEFAULT_FILTER_VERT, WATER_FILTER_FRAG)).toBe(false);
      expect(isWebGL2Context(null)).toBe(false);
      expect(isWebGL2Context({ createShader() {} })).toBe(false);
      expect(prepareGlsl300('void main() {}')).toBe('#version 300 es\nprecision highp float;\nvoid main() {}');
      expect(spyErr).not.toHaveBeenCalled();
      expect(spyWarn).not.toHaveBeenCalled();
    } finally {
      spyErr.mockRestore();
      spyWarn.mockRestore();
    }
  });
});

describe('WT3A — packDynamicLights & SharedLightBuffer', () => {
  const TEST_LOADOUT: ResolvedPilotLoadout = {
    ...DEFAULT_RESOLVED_LOADOUT_EXTRAS,
    airframeId: 'chassis_balanced',
    primaryWeaponId: 'wpn_spread',
    primaryEvolutionId: null,
    secondaryWeaponId: 'wpn_flame',
    secondaryEvolutionId: null,
    shieldCore: null,
    wingman: null,
    ordnance: null,
    avionics: null,
    weaponMasteryBps: 0,
    verticalDpsBonusBps: 0,
    capacitorRateBonusBps: 0,
    maxShieldCharges: 1,
    startingBombs: 2,
    maxBombs: 5,
    moveSpeedFx: 640,
    focusSpeedFx: 320,
    swapRampTicks: 15,
    avionicsCooldownTicks: 0,
    bombBossDamageCapSub: 60_000,
    empBulletCap: 50,
    shatterLockoutTicks: 180,
    flags: 0,
  };

  function makeTestWorld(mode: 'solo' | 'coop', runSeed: number): WorldState {
    return createWorldState({
      contentHash: 0,
      runSeed,
      mode,
      sectorId: 'sec_1_emerald_foothills',
      sectorIndex: 0,
      loadouts: [TEST_LOADOUT, TEST_LOADOUT],
      startWeaponLevel: 2,
      initialAutofire: [false, false],
      initialRerolls: [0, 0],
    });
  }

  function makeExplosion(overrides: Partial<ExplosionFx> = {}): ExplosionFx {
    return {
      active: true,
      x: 100,
      y: 150,
      stage: 'medium',
      scale: 1,
      delayTicks: 0,
      ageTicks: 2,
      ticksPerFrame: 4,
      frames: ['fx_explosion_sm_0', 'fx_explosion_sm_1', 'fx_explosion_sm_2', 'fx_explosion_sm_3'],
      groundAnchored: false,
      scrollAtSpawnPx: 0,
      ...overrides,
    };
  }

  it('packs Boss exposed reactor light with screen render coords, shake offset, and pulse', () => {
    const world = makeTestWorld('solo', 1);
    world.boss.active = true;
    world.boss.bossId = 'boss_s1_colossus';
    world.boss.x = 135 * FX_SCALE;
    world.boss.y = 90 * FX_SCALE;
    world.boss.vx = 0;
    world.boss.vy = 0;
    world.boss.totalHardpoints = 4;
    world.boss.destroyedHardpoints = 4;

    const buf = new SharedLightBuffer();
    const count = packDynamicLights(buf, {
      world,
      explosions: [],
      scrollPx: 0,
      vfxTick: 6,
      bossShutterOpenT: 1,
      alpha: 1,
      shakeXPx: 4,
      shakeYPx: -2,
      maxLights: MAX_DYNAMIC_LIGHTS,
      reducedFlash: false,
    });

    expect(count).toBe(1);
    expect(buf.posRad[0]).toBe(135 * RENDER_SCALE + 4);
    expect(buf.posRad[1]).toBe(90 * RENDER_SCALE - 2);
    expect(buf.posRad[2]).toBe(110);
    expect(buf.colorInt[0]).toBeCloseTo(1.0, 4);
    expect(buf.colorInt[1]).toBeCloseTo(0.62, 4);
    expect(buf.colorInt[2]).toBeCloseTo(0.14, 4);
    expect(buf.colorInt[3]).toBeGreaterThan(0.35);

    // Locked boss with closed shutters emits zero lights
    world.boss.destroyedHardpoints = 2;
    const lockedCount = packDynamicLights(buf, {
      world,
      explosions: [],
      scrollPx: 0,
      vfxTick: 6,
      bossShutterOpenT: 0,
      alpha: 1,
      shakeXPx: 0,
      shakeYPx: 0,
      maxLights: MAX_DYNAMIC_LIGHTS,
      reducedFlash: false,
    });
    expect(lockedCount).toBe(0);
  });

  it('packs multi-core BossVisualSpec dynamic lights independently per core (distinct offsets, colors, openT, alive flag)', () => {
    const twinBossId = 'boss_test_twin_lights';
    const twinSpec: BossVisualSpec = {
      ...BOSS_S1_VISUAL_SPEC,
      bossId: twinBossId,
      sectorId: 'sec_4_scorched_dune',
      cores: [
        {
          ...BOSS_S1_VISUAL_SPEC.cores[0]!,
          corePartId: 'core_left',
          armorGroup: 0,
          offsetX: -28,
          offsetY: 6,
          coreLightRgb: [1.0, 0.5, 0.1],
          coreLightRadius2x: 96,
          coreLightIntensity: 0.4,
        },
        {
          ...BOSS_S1_VISUAL_SPEC.cores[0]!,
          corePartId: 'core_right',
          armorGroup: 1,
          offsetX: 28,
          offsetY: -4,
          coreLightRgb: [0.2, 0.85, 1.0],
          coreLightRadius2x: 120,
          coreLightIntensity: 0.5,
        },
      ],
    };

    registerBossVisualSpec(twinSpec);
    try {
      const world = makeTestWorld('solo', 9);
      world.boss.active = true;
      world.boss.bossId = twinBossId as unknown as WorldState['boss']['bossId'];
      world.boss.x = 135 * FX_SCALE;
      world.boss.y = 90 * FX_SCALE;

      const buf = new SharedLightBuffer();
      const countBoth = packDynamicLights(buf, {
        world,
        explosions: [],
        scrollPx: 0,
        vfxTick: 4,
        bossShutterOpenT: 0,
        bossCores: [
          { corePartId: 'core_left', armorGroup: 0, armorBroken: true, shutterOpenT: 1, shutterAnimRemainingTicks: 0, uid: 101, alive: true },
          { corePartId: 'core_right', armorGroup: 1, armorBroken: true, shutterOpenT: 1, shutterAnimRemainingTicks: 0, uid: 102, alive: true },
        ],
        alpha: 1,
        shakeXPx: 0,
        shakeYPx: 0,
        maxLights: MAX_DYNAMIC_LIGHTS,
        reducedFlash: false,
      });
      expect(countBoth).toBe(2);
      expect(buf.posRad[0]).toBe((135 - 28) * RENDER_SCALE);
      expect(buf.posRad[1]).toBe((90 + 6) * RENDER_SCALE);
      expect(buf.posRad[2]).toBe(96);
      expect(buf.colorInt[0]).toBeCloseTo(1.0, 4);
      expect(buf.posRad[4]).toBe((135 + 28) * RENDER_SCALE);
      expect(buf.posRad[5]).toBe((90 - 4) * RENDER_SCALE);
      expect(buf.posRad[6]).toBe(120);
      expect(buf.colorInt[6]).toBeCloseTo(1.0, 4);

      // Killing core_left drops count to 1 (only core_right emits)
      const countOne = packDynamicLights(buf, {
        world,
        explosions: [],
        scrollPx: 0,
        vfxTick: 4,
        bossShutterOpenT: 0,
        bossCores: [
          { corePartId: 'core_left', armorGroup: 0, armorBroken: true, shutterOpenT: 1, shutterAnimRemainingTicks: 0, uid: 101, alive: false },
          { corePartId: 'core_right', armorGroup: 1, armorBroken: true, shutterOpenT: 1, shutterAnimRemainingTicks: 0, uid: 102, alive: true },
        ],
        alpha: 1,
        shakeXPx: 0,
        shakeYPx: 0,
        maxLights: MAX_DYNAMIC_LIGHTS,
        reducedFlash: false,
      });
      expect(countOne).toBe(1);
      expect(buf.posRad[0]).toBe((135 + 28) * RENDER_SCALE);
    } finally {
      unregisterBossVisualSpec(twinBossId);
    }
  });

  it('prioritizes large > medium > small explosions (capped at 5) and groups player fire per pilot', () => {
    const world = makeTestWorld('coop', 7);
    // Populate 12 flame shots for P1 and 8 beam shots for P2 (must group to <= 2 per pilot!)
    for (let i = 0; i < 12; i++) {
      const s = world.pools.playerShots[i]!;
      s.active = true;
      s.pilot = 0;
      s.weaponId = 'wpn_flame';
      s.x = 80 * FX_SCALE;
      s.prevX = 80 * FX_SCALE;
      s.y = (200 - i * 10) * FX_SCALE;
      s.prevY = s.y;
      s.originX = 80 * FX_SCALE;
      s.originY = 220 * FX_SCALE;
      s.isWingman = false;
      s.isShrapnel = false;
    }
    for (let i = 12; i < 20; i++) {
      const s = world.pools.playerShots[i]!;
      s.active = true;
      s.pilot = 1;
      s.weaponId = 'wpn_beam';
      s.x = 190 * FX_SCALE;
      s.prevX = 190 * FX_SCALE;
      s.y = (210 - (i - 12) * 14) * FX_SCALE;
      s.prevY = s.y;
      s.originX = 190 * FX_SCALE;
      s.originY = 230 * FX_SCALE;
      s.isWingman = false;
      s.isShrapnel = false;
    }

    const explosions: ExplosionFx[] = [
      makeExplosion({ stage: 'small', x: 10, y: 10 }),
      makeExplosion({ stage: 'small', x: 20, y: 20 }),
      makeExplosion({ stage: 'medium', x: 30, y: 30 }),
      makeExplosion({ stage: 'large', x: 40, y: 40 }),
      makeExplosion({ stage: 'large', x: 50, y: 50 }),
      makeExplosion({ stage: 'medium', x: 60, y: 60 }),
      makeExplosion({ stage: 'small', x: 70, y: 70 }),
    ];

    const buf = new SharedLightBuffer();
    const posRef = buf.posRad;
    const colRef = buf.colorInt;

    const highCount = packDynamicLights(buf, {
      world,
      explosions,
      scrollPx: 0,
      vfxTick: 10,
      bossShutterOpenT: 0,
      alpha: 1,
      shakeXPx: 0,
      shakeYPx: 0,
      maxLights: MAX_DYNAMIC_LIGHTS,
      reducedFlash: false,
    });

    // 5 explosions + 2 P1 flame lights + 2 P2 beam lights = 9 lights total (well under 16)
    expect(highCount).toBe(9);
    // First two explosion lights must be the two 'large' explosions at x=40 and x=50
    expect(buf.posRad[0]).toBe(40 * RENDER_SCALE);
    expect(buf.posRad[4]).toBe(50 * RENDER_SCALE);
    // P1 flame light color matches WEAPON.flame.mid
    const flameIdx = 5 * 4;
    expect(buf.colorInt[flameIdx]).toBeCloseTo(((WEAPON.flame.mid >>> 16) & 255) / 255, 3);
    expect(buf.colorInt[flameIdx + 1]).toBeCloseTo(((WEAPON.flame.mid >>> 8) & 255) / 255, 3);
    // P2 beam light color matches WEAPON.beam.mid
    const beamIdx = 7 * 4;
    expect(buf.colorInt[beamIdx + 1]).toBeCloseTo(((WEAPON.beam.mid >>> 8) & 255) / 255, 3);

    // Balanced tier caps strictly at BALANCED_MAX_LIGHTS (8)
    const balancedCount = packDynamicLights(buf, {
      world,
      explosions,
      scrollPx: 0,
      vfxTick: 10,
      bossShutterOpenT: 0,
      alpha: 1,
      shakeXPx: 0,
      shakeYPx: 0,
      maxLights: BALANCED_MAX_LIGHTS,
      reducedFlash: false,
    });
    expect(balancedCount).toBe(BALANCED_MAX_LIGHTS);

    // Spread weapon emits WEAPON.spread.bright cyan light
    for (const s of world.pools.playerShots) s.active = false;
    for (let i = 0; i < 4; i++) {
      const s = world.pools.playerShots[i]!;
      s.active = true;
      s.pilot = 0;
      s.weaponId = 'wpn_spread';
      s.x = (120 + i * 6) * FX_SCALE;
      s.prevX = s.x;
      s.y = 180 * FX_SCALE;
      s.prevY = s.y;
      s.originX = 130 * FX_SCALE;
      s.originY = 240 * FX_SCALE;
    }
    const spreadCount = packDynamicLights(buf, {
      world,
      explosions: [],
      scrollPx: 0,
      vfxTick: 0,
      bossShutterOpenT: 0,
      alpha: 1,
      shakeXPx: 0,
      shakeYPx: 0,
      maxLights: MAX_DYNAMIC_LIGHTS,
      reducedFlash: false,
    });
    expect(spreadCount).toBe(2);
    expect(buf.colorInt[2]).toBeCloseTo((WEAPON.spread.bright & 255) / 255, 3);

    // v0.4 Volt-Seeker emits WEAPON.seeker.bright volt-lime light
    for (const s of world.pools.playerShots) s.active = false;
    for (let i = 0; i < 3; i++) {
      const s = world.pools.playerShots[i]!;
      s.active = true;
      s.pilot = 0;
      s.weaponId = 'wpn_seeker';
      s.x = (110 + i * 10) * FX_SCALE;
      s.prevX = s.x;
      s.y = (170 - i * 12) * FX_SCALE;
      s.prevY = s.y;
      s.originX = 120 * FX_SCALE;
      s.originY = 240 * FX_SCALE;
    }
    const seekerCount = packDynamicLights(buf, {
      world,
      explosions: [],
      scrollPx: 0,
      vfxTick: 0,
      bossShutterOpenT: 0,
      alpha: 1,
      shakeXPx: 0,
      shakeYPx: 0,
      maxLights: MAX_DYNAMIC_LIGHTS,
      reducedFlash: false,
    });
    expect(seekerCount).toBe(2);
    expect(buf.colorInt[0]).toBeCloseTo(((WEAPON.seeker.bright >>> 16) & 255) / 255, 3);
    expect(buf.colorInt[1]).toBeCloseTo(((WEAPON.seeker.bright >>> 8) & 255) / 255, 3);

    // v0.5 1989 Fire Shark Flamer emits WEAPON.flamer.mid scarlet-orange light
    for (const s of world.pools.playerShots) s.active = false;
    for (let i = 0; i < 2; i++) {
      const s = world.pools.playerShots[i]!;
      s.active = true;
      s.pilot = 0;
      s.weaponId = 'wpn_flamer';
      s.weaponLevel = 4;
      s.x = 135 * FX_SCALE;
      s.prevX = s.x;
      s.y = (200 - i * 60) * FX_SCALE;
      s.prevY = s.y;
      s.originX = 135 * FX_SCALE;
      s.originY = 240 * FX_SCALE;
    }
    const flamerCount = packDynamicLights(buf, {
      world,
      explosions: [],
      scrollPx: 0,
      vfxTick: 0,
      bossShutterOpenT: 0,
      alpha: 1,
      shakeXPx: 0,
      shakeYPx: 0,
      maxLights: MAX_DYNAMIC_LIGHTS,
      reducedFlash: false,
    });
    expect(flamerCount).toBe(2);
    expect(buf.colorInt[0]).toBeCloseTo(((WEAPON.flamer.mid >>> 16) & 255) / 255, 3);
    expect(buf.colorInt[1]).toBeCloseTo(((WEAPON.flamer.mid >>> 8) & 255) / 255, 3);
    expect(buf.colorInt[2]).toBeCloseTo((WEAPON.flamer.mid & 255) / 255, 3);

    // Zero buffer reallocation across repeated calls
    expect(buf.posRad).toBe(posRef);
    expect(buf.colorInt).toBe(colRef);
  });

  it('v0.5 tier-scales weapon dynamic light radius & intensity Lv 1 -> 6 and clamps radius <= 1.0× under reducedFlash', () => {
    const weapons = [
      ['wpn_spread', WEAPON.spread.bright],
      ['wpn_flame', WEAPON.flame.mid],
      ['wpn_beam', WEAPON.beam.mid],
      ['wpn_seeker', WEAPON.seeker.bright],
      ['wpn_flamer', WEAPON.flamer.mid],
    ] as const;

    for (const [weaponId, expectedHex] of weapons) {
      let prevRad = 0;
      let prevInt = 0;
      let lv1RadFull = 0;
      for (const lv of [1, 2, 3, 4, 5, 6] as const) {
        const world = makeTestWorld('solo', lv);
        world.players[0]!.weaponLevel = lv;
        for (let i = 0; i < 3; i++) {
          const s = world.pools.playerShots[i]!;
          s.active = true;
          s.pilot = 0;
          s.weaponId = weaponId;
          s.weaponLevel = lv;
          s.x = (125 + i * 10) * FX_SCALE;
          s.prevX = s.x;
          s.y = (210 - i * 40) * FX_SCALE;
          s.prevY = s.y;
          s.originX = 135 * FX_SCALE;
          s.originY = 250 * FX_SCALE;
        }
        const fullBuf = new SharedLightBuffer();
        const redBuf = new SharedLightBuffer();
        const baseInput = {
          world,
          explosions: [],
          scrollPx: 0,
          vfxTick: 2,
          bossShutterOpenT: 0,
          alpha: 1,
          shakeXPx: 0,
          shakeYPx: 0,
          maxLights: MAX_DYNAMIC_LIGHTS,
        };
        const nFull = packDynamicLights(fullBuf, { ...baseInput, reducedFlash: false });
        const nRed = packDynamicLights(redBuf, { ...baseInput, reducedFlash: true });
        expect(nFull, `${weaponId} Lv${lv}`).toBe(2);
        expect(nRed, `${weaponId} Lv${lv}`).toBe(2);

        // Colour channel matches v0.5 palette token (including Cobalt wpn_flame & Scarlet wpn_flamer)
        expect(fullBuf.colorInt[0], `${weaponId} R`).toBeCloseTo(((expectedHex >>> 16) & 255) / 255, 3);
        expect(fullBuf.colorInt[1], `${weaponId} G`).toBeCloseTo(((expectedHex >>> 8) & 255) / 255, 3);
        expect(fullBuf.colorInt[2], `${weaponId} B`).toBeCloseTo((expectedHex & 255) / 255, 3);

        const radFull = fullBuf.posRad[2]!;
        const intFull = fullBuf.colorInt[3]!;
        const radRed = redBuf.posRad[2]!;
        const intRed = redBuf.colorInt[3]!;
        if (lv === 1) lv1RadFull = radFull;

        // Strictly monotonic radius & intensity growth Lv 1 -> 6 when reducedFlash is off
        expect(radFull, `${weaponId} Lv${lv} radius > prev`).toBeGreaterThan(prevRad);
        expect(intFull, `${weaponId} Lv${lv} intensity > prev`).toBeGreaterThan(prevInt);
        prevRad = radFull;
        prevInt = intFull;

        // reducedFlash scales intensity by exact 0.35× and caps radius scale at <= 1.0× (so Lv 3..6 never grow past 1.0×)
        expect(intRed, `${weaponId} Lv${lv} reduced intensity`).toBeCloseTo(intFull * 0.35, 5);
        const expectedRadScaleRatio = Math.min(1.0, 0.8 + 0.08 * lv) / (0.8 + 0.08 * lv);
        expect(radRed, `${weaponId} Lv${lv} reduced radius clamp`).toBeCloseTo(radFull * expectedRadScaleRatio, 4);
        if (lv >= 3) {
          expect(radRed, `${weaponId} Lv${lv} reduced radius strictly < full`).toBeLessThan(radFull);
        }
      }
      // Lv 6 full radius is 1.28 / 0.88× Lv 1 radius
      expect(prevRad / lv1RadFull, `${weaponId} Lv6/Lv1 radius ratio`).toBeCloseTo(1.28 / 0.88, 4);
    }
  });

  it('scales all dynamic light intensities by exact 0.35× when reducedFlash is enabled', () => {
    const world = makeTestWorld('solo', 3);
    world.boss.active = true;
    world.boss.bossId = 'boss_s1_colossus';
    world.boss.x = 135 * FX_SCALE;
    world.boss.y = 100 * FX_SCALE;
    world.boss.totalHardpoints = 4;
    world.boss.destroyedHardpoints = 4;
    const s = world.pools.playerShots[0]!;
    s.active = true;
    s.pilot = 0;
    s.weaponId = 'wpn_flame';
    s.x = 135 * FX_SCALE;
    s.prevX = s.x;
    s.y = 180 * FX_SCALE;
    s.prevY = s.y;
    s.originX = 135 * FX_SCALE;
    s.originY = 230 * FX_SCALE;
    const explosions = [makeExplosion({ stage: 'large', x: 110, y: 120 })];

    const fullBuf = new SharedLightBuffer();
    const reducedBuf = new SharedLightBuffer();
    const baseInput = {
      world,
      explosions,
      scrollPx: 0,
      vfxTick: 4,
      bossShutterOpenT: 1,
      alpha: 1,
      shakeXPx: 0,
      shakeYPx: 0,
      maxLights: MAX_DYNAMIC_LIGHTS,
    };
    const nFull = packDynamicLights(fullBuf, { ...baseInput, reducedFlash: false });
    const nRed = packDynamicLights(reducedBuf, { ...baseInput, reducedFlash: true });
    expect(nFull).toBe(nRed);
    expect(nFull).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < nFull; i++) {
      expect(reducedBuf.colorInt[i * 4 + 3]).toBeCloseTo((fullBuf.colorInt[i * 4 + 3] ?? 0) * 0.35, 5);
    }
  });
});

describe('WT3A — GLSL ES 3.00 shader contracts & PixiRenderer unfiltered layer isolation', () => {
  it('enforces GLSL ES 3.00 headers, chromaGate & uInputClamp on lighting/water shaders, and NO chromaGate on present pass', () => {
    expect(CHROMA_GATE_GLSL).toContain('vec3 chromaGate(vec3 rgb)');
    expect(DEFAULT_FILTER_VERT.startsWith('#version 300 es')).toBe(true);
    expect(SHARP_BILINEAR_VERT.startsWith('#version 300 es')).toBe(true);

    expect(WATER_FILTER_FRAG.startsWith('#version 300 es')).toBe(true);
    expect(WATER_FILTER_FRAG).toContain('chromaGate(');
    expect(WATER_FILTER_FRAG).toContain('uInputClamp');
    expect(WATER_FILTER_FRAG).toContain('uniform vec4 uGlobalFrame;');
    expect(WATER_FILTER_FRAG).toContain('uOutputFrame.xy + uGlobalFrame.xy - uShakePx');
    expect(WATER_FILTER_FRAG).toContain('c.rgb / c.a');

    expect(ATMOSPHERE_LIGHT_FRAG.startsWith('#version 300 es')).toBe(true);
    expect(ATMOSPHERE_LIGHT_FRAG).toContain('chromaGate(');
    expect(ATMOSPHERE_LIGHT_FRAG).toContain('uInputClamp');
    expect(ATMOSPHERE_LIGHT_FRAG).toContain('uniform vec4 uGlobalFrame;');
    expect(ATMOSPHERE_LIGHT_FRAG).toContain('uOutputFrame.xy + uGlobalFrame.xy');
    // v0.8: the 1-texel rim-light pass on L2a/L3 is removed (light is baked into the art)
    expect(ATMOSPHERE_LIGHT_FRAG).not.toContain('uSunDir * uInputSize.zw');
    expect(ATMOSPHERE_LIGHT_FRAG).not.toContain('uLayerMode == 0 ||');
    expect(ATMOSPHERE_LIGHT_FRAG).not.toContain('smoothstep(320.0, 0.0');
    expect(ATMOSPHERE_LIGHT_FRAG).toContain('(1.0 - smoothstep(0.0, 320.0, sp.y))');
    expect(ATMOSPHERE_LIGHT_FRAG).not.toContain('smoothstep(0.6, 0.9, c.a)');
    expect(ATMOSPHERE_LIGHT_FRAG).toContain('clampMaxValue(');

    // Verify ZERO reversed smoothstep(edge0, edge1, ...) calls exist in either custom shader
    for (const [name, src] of [
      ['WATER_FILTER_FRAG', WATER_FILTER_FRAG],
      ['ATMOSPHERE_LIGHT_FRAG', ATMOSPHERE_LIGHT_FRAG],
    ] as const) {
      const matches = [...src.matchAll(/smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,/g)];
      expect(matches.length, `${name} should contain numeric smoothstep calls`).toBeGreaterThan(0);
      for (const m of matches) {
        const edge0 = Number(m[1]);
        const edge1 = Number(m[2]);
        expect(edge0, `${name} reversed smoothstep(${edge0}, ${edge1}, ...)`).toBeLessThan(edge1);
      }
    }

    // SharpBilinearFilter runs AFTER L6 bullets are composited into sceneRT — MUST NOT apply chromaGate!
    expect(SHARP_BILINEAR_FRAG.startsWith('#version 300 es')).toBe(true);
    expect(SHARP_BILINEAR_FRAG).toContain('uInputClamp');
    expect(SHARP_BILINEAR_FRAG).not.toContain('chromaGate');
  });

  it('proves fastCos polarity, C1 scroll-wrap continuity across 2047.99 -> 0.0, and the v0.8 value/caustic caps (high_contrast only)', () => {
    // 1. fastCos polarity matches +cos(x): fastCos(0) == +1, fastCos(pi) == -1, fastCos(pi/2) == 0
    expect(fastCos(0)).toBeCloseTo(1.0, 5);
    expect(fastCos(Math.PI)).toBeCloseTo(-1.0, 5);
    expect(fastCos(Math.PI / 2)).toBeCloseTo(0.0, 5);
    expect(fastCos(2 * Math.PI)).toBeCloseTo(1.0, 5);

    // 2. Exact C1 continuity across scrollPx wrapping 2047.99 -> 0.0 over ALL 6 WaterShaderModes + cloud shadow
    let maxCloudDelta = 0;
    for (let y = 0; y < RENDER_H; y += 2) {
      for (let x = 0; x < RENDER_W; x += 2) {
        const cBefore = evalCloudShadowMask(x, y, 2047.99, 12.5, 2, -2);
        const cAfter = evalCloudShadowMask(x, y, 0.0, 12.5, 2, -2);
        const dc = Math.abs(cAfter - cBefore);
        if (dc > maxCloudDelta) maxCloudDelta = dc;
      }
    }
    expect(maxCloudDelta).toBeLessThan(0.01);

    const modeOutputs = new Map<string, readonly [number, number, number]>();
    for (const biomeId of BIOME_IDS) {
      const biome = BIOME_THEMES[biomeId];
      const baseHex = biome.palette.shallowWater;
      const br = ((baseHex >>> 16) & 255) / 255;
      const bg = ((baseHex >>> 8) & 255) / 255;
      const bb = (baseHex & 255) / 255;
      const maxSat = WATER_MODE_MAX_SAT[biome.waterMode];
      let maxWaterDelta = 0;
      const leaks: string[] = [];

      for (let y = 0; y < RENDER_H; y += 4) {
        for (let x = 0; x < RENDER_W; x += 4) {
          const wBefore = evalWaterCausticRgb({
            r: br,
            g: bg,
            b: bb,
            x,
            y,
            time: 12.5,
            scrollPx: 2047.99,
            shakeXPx: 2,
            shakeYPx: -2,
            causticStrength: biome.causticStrength,
            currentSpeed: biome.waterCurrentSpeed,
            waterMode: biome.waterMode,
            maxValue: 1.0,
          });
          const wAfter = evalWaterCausticRgb({
            r: br,
            g: bg,
            b: bb,
            x,
            y,
            time: 12.5,
            scrollPx: 0.0,
            shakeXPx: 2,
            shakeYPx: -2,
            causticStrength: biome.causticStrength,
            currentSpeed: biome.waterCurrentSpeed,
            waterMode: biome.waterMode,
            maxValue: 1.0,
          });
          const dw = Math.max(
            Math.abs(wAfter[0] - wBefore[0]),
            Math.abs(wAfter[1] - wBefore[1]),
            Math.abs(wAfter[2] - wBefore[2]),
          );
          if (dw > maxWaterDelta) maxWaterDelta = dw;

          const r8 = Math.round(wAfter[0] * 255);
          const g8 = Math.round(wAfter[1] * 255);
          const b8 = Math.round(wAfter[2] * 255);
          const hsv = rgbToHsv(r8, g8, b8);
          if (hsv.s > maxSat + 1e-6) {
            if (leaks.length < 5) leaks.push(`${biome.waterMode} (${x},${y}) S=${hsv.s.toFixed(3)} V=${hsv.v.toFixed(3)}`);
          }
          for (const [pathName, mat] of ALL_FIVE_PATHS) {
            const [tr, tg, tb] = mat ? applyColorMatrix(mat, r8, g8, b8, 255) : [r8, g8, b8];
            if (isInForbiddenBulletBand(tr, tg, tb) && leaks.length < 5) {
              leaks.push(`${biome.waterMode} ${pathName} forbidden rgb(${tr},${tg},${tb})`);
            }
          }
        }
      }
      expect(maxWaterDelta, `${biome.waterMode} wrap delta`).toBeLessThan(0.01);
      expect(leaks, `${biome.waterMode} palette leaks`).toEqual([]);

      // Capture mode output on identical neutral input to prove all 6 shader modes are genuinely distinct
      modeOutputs.set(
        biome.waterMode,
        evalWaterCausticRgb({
          r: 0.24,
          g: 0.26,
          b: 0.28,
          x: 180,
          y: 260,
          time: 4.2,
          scrollPx: 140,
          causticStrength: 0.05,
          currentSpeed: 1.0,
          waterMode: biome.waterMode,
          maxValue: 1.0,
        }),
      );
    }
    // v0.8: water saturation ceiling is the terrain law (S <= 0.90) in every mode
    for (const sat of Object.values(WATER_MODE_MAX_SAT)) expect(sat).toBe(TERRAIN_LIMITS.maxS);
    // Distinct caustic behavior between river, ocean, slag, oasis, ice, cloud_sea
    expect(modeOutputs.get('river')).not.toEqual(modeOutputs.get('ocean'));
    expect(modeOutputs.get('river')).not.toEqual(modeOutputs.get('slag'));
    expect(modeOutputs.get('ocean')).not.toEqual(modeOutputs.get('cloud_sea'));
    expect(modeOutputs.get('ice')).not.toEqual(modeOutputs.get('oasis'));

    // 3. v0.8 caps across extreme light + albedo inputs: no value cap in standard mode, 0.85 in high_contrast
    const extremeLights = new SharedLightBuffer();
    for (let i = 0; i < MAX_DYNAMIC_LIGHTS; i++) {
      extremeLights.push(270, 180, 400, 1, 1.0, 0.2, 0.95, 2.5);
    }

    const extremeAlbedos: readonly (readonly [number, number, number])[] = [
      [1.0, 1.0, 1.0],
      [1.0, 0.0, 1.0],
      [0.95, 0.85, 0.15],
      [0.45, 0.48, 0.44],
    ];
    for (const [r, g, b] of extremeAlbedos) {
      // L0 standard: maxTerrainV 1.0 (no cap), still never in the bullet band
      const [lr, lg, lb] = evalL0TerrainRgb({
        r,
        g,
        b,
        x: 270,
        y: 180,
        sunTintHex: 0xffffff,
        sunStrength: 1.0,
        hazeTintHex: 0x99ccff,
        hazeAlpha: 1.0,
        cloudScrollPx: 128,
        time: 5.0,
        cloudShadowAlpha: 0.0,
        maxTerrainV: 1.0,
        lightGain: 2.0,
        lights: extremeLights,
      });
      expect(Math.max(lr, lg, lb)).toBeLessThanOrEqual(1.0 + 1e-6);
      expect(isInForbiddenBulletBand(Math.round(lr * 255), Math.round(lg * 255), Math.round(lb * 255))).toBe(false);

      // L0 high_contrast cap V <= 0.85
      const [hcr, hcg, hcb] = evalL0TerrainRgb({
        r,
        g,
        b,
        x: 270,
        y: 40,
        sunTintHex: 0xffffff,
        sunStrength: 1.0,
        hazeTintHex: 0xffffff,
        hazeAlpha: 1.0,
        cloudScrollPx: 128,
        time: 5.0,
        cloudShadowAlpha: 0.0,
        maxTerrainV: 0.85,
        lightGain: 2.0,
        lights: extremeLights,
      });
      expect(Math.max(hcr, hcg, hcb)).toBeLessThanOrEqual(0.85 + 1e-6);
      expect(isInForbiddenBulletBand(Math.round(hcr * 255), Math.round(hcg * 255), Math.round(hcb * 255))).toBe(false);

      // Water: no value cap (0.85 in HC) + causticStrength sanity-clamped <= WATER_MAX_CAUSTIC_STRENGTH
      const clampedAtMax = evalWaterCausticRgb({
        r,
        g,
        b,
        x: 80,
        y: 220,
        time: 3.2,
        scrollPx: 64,
        causticStrength: WATER_MAX_CAUSTIC_STRENGTH,
        currentSpeed: 2.0,
        waterMode: 'river',
        maxValue: 1.0,
      });
      const clampedFromOver = evalWaterCausticRgb({
        r,
        g,
        b,
        x: 80,
        y: 220,
        time: 3.2,
        scrollPx: 64,
        causticStrength: 50.0,
        currentSpeed: 2.0,
        waterMode: 'river',
        maxValue: 1.0,
      });
      expect(clampedFromOver).toEqual(clampedAtMax);
      expect(Math.max(...clampedFromOver)).toBeLessThanOrEqual(1.0 + 1e-6);
      expect(
        isInForbiddenBulletBand(
          Math.round(clampedFromOver[0] * 255),
          Math.round(clampedFromOver[1] * 255),
          Math.round(clampedFromOver[2] * 255),
        ),
      ).toBe(false);

      const waterHc = evalWaterCausticRgb({
        r,
        g,
        b,
        x: 80,
        y: 220,
        time: 3.2,
        scrollPx: 64,
        causticStrength: WATER_MAX_CAUSTIC_STRENGTH,
        currentSpeed: 2.0,
        waterMode: 'slag',
        maxValue: 0.85,
      });
      expect(Math.max(...waterHc)).toBeLessThanOrEqual(0.85 + 1e-6);
    }
  });

  it('wires live [lighting, colorMatrix] chains on PixiRenderer with 100% L2b_AirShadows & L6..L8 isolation', () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      // Instantiate live WaterFilter + AtmosphereLightFilter chain headlessly and enable deuteranopia + high tier
      renderer.initLightingFilters();
      renderer.setAccessibility({
        ...DEFAULT_RENDER_ACCESSIBILITY,
        colorBlindMode: 'deuteranopia',
        graphicsQuality: 'high',
      });

      const highWire = renderer.inspectFilterWiring();

      // Strict [lighting, colorMatrix] order on L0_Terrain, L2a_GroundAndBoss, L3_AirUnits
      expect(highWire.L0_Terrain.count).toBe(2);
      expect(highWire.L0_Terrain.filters[0]).toBeInstanceOf(AtmosphereLightFilter);
      expect(highWire.L0_Terrain.filters[1]).toBeInstanceOf(ColorMatrixFilter);
      expect(highWire.L0_Terrain.hasFilterArea).toBe(true);

      expect(highWire.L0b_Water.count).toBe(1);
      expect(highWire.L0b_Water.filters[0]).toBeInstanceOf(WaterFilter);
      expect(highWire.L0b_Water.hasFilterArea).toBe(true);

      expect(highWire.L2a_GroundAndBoss.count).toBe(2);
      expect(highWire.L2a_GroundAndBoss.filters[0]).toBeInstanceOf(AtmosphereLightFilter);
      expect(highWire.L2a_GroundAndBoss.filters[1]).toBeInstanceOf(ColorMatrixFilter);
      expect(highWire.L2a_GroundAndBoss.hasFilterArea).toBe(true);

      expect(highWire.L3_AirUnits.count).toBe(2);
      expect(highWire.L3_AirUnits.filters[0]).toBeInstanceOf(AtmosphereLightFilter);
      expect(highWire.L3_AirUnits.filters[1]).toBeInstanceOf(ColorMatrixFilter);
      expect(highWire.L3_AirUnits.hasFilterArea).toBe(true);

      // Single a11y filter + shake-compensated filterArea on L1, L2a_GroundFlash, L2c_MidAirClouds, L4, L5
      for (const id of [
        'L1_GroundFX',
        'L2a_GroundFlash',
        'L2c_MidAirClouds',
        'L4_PlayerFire',
        'L5_ExplosionsPickups',
      ] as const) {
        expect(highWire[id].count, id).toBe(1);
        expect(highWire[id].filters[0], id).toBeInstanceOf(ColorMatrixFilter);
        expect(highWire[id].hasFilterArea, `${id} filterArea`).toBe(true);
      }

      // Parent L2_GroundUnits MUST NEVER have filters so L2b_AirShadows has ZERO filtered ancestors!
      expect(highWire.L2_GroundUnits.count).toBe(0);
      expect(highWire.L2_GroundUnits.hasFilterArea).toBe(false);
      expect(highWire.L2b_AirShadows.count).toBe(0);
      expect(highWire.L2b_AirShadows.hasFilteredAncestor).toBe(false);
      expect(highWire.L2b_AirShadows.hasFilterArea).toBe(false);

      // L6..L8 are 100% unfiltered & unlit with zero filtered ancestors
      for (const id of ['L6_EnemyBullets', 'L7_PlayerHitboxes', 'L8_InWorldHUD'] as const) {
        expect(highWire[id].count, id).toBe(0);
        expect(highWire[id].hasFilteredAncestor, `${id} ancestor`).toBe(false);
        expect(highWire[id].hasFilterArea, `${id} filterArea`).toBe(false);
      }

      // Verify balanced + high_contrast: L0 has [lighting, colorMatrix], L2a/L3 drop lighting and keep [colorMatrix]
      renderer.setAccessibility({
        ...DEFAULT_RENDER_ACCESSIBILITY,
        colorBlindMode: 'high_contrast',
        graphicsQuality: 'balanced',
      });
      const balWire = renderer.inspectFilterWiring();
      expect(balWire.L0_Terrain.count).toBe(2);
      expect(balWire.L0_Terrain.filters[0]).toBeInstanceOf(AtmosphereLightFilter);
      expect(balWire.L0_Terrain.filters[1]).toBeInstanceOf(ColorMatrixFilter);
      expect(balWire.L2a_GroundAndBoss.count).toBe(1);
      expect(balWire.L2a_GroundAndBoss.filters[0]).toBeInstanceOf(ColorMatrixFilter);
      expect(balWire.L3_AirUnits.count).toBe(1);
      expect(balWire.L3_AirUnits.filters[0]).toBeInstanceOf(ColorMatrixFilter);
      expect(balWire.L2_GroundUnits.count).toBe(0);
      expect(balWire.L2b_AirShadows.count).toBe(0);
      expect(balWire.L2b_AirShadows.hasFilteredAncestor).toBe(false);

      // Verify retro + colorBlindMode off: ALL filters & filterAreas cleanly detached
      renderer.setAccessibility({
        ...DEFAULT_RENDER_ACCESSIBILITY,
        colorBlindMode: 'off',
        graphicsQuality: 'retro',
      });
      const retroWire = renderer.inspectFilterWiring();
      for (const [id, entry] of Object.entries(retroWire)) {
        expect(entry.count, `${id} retro count`).toBe(0);
        expect(entry.hasFilterArea, `${id} retro filterArea`).toBe(false);
      }

      // Restore defaults & verify diagnostics
      renderer.setAccessibility(DEFAULT_RENDER_ACCESSIBILITY);
      const diag = renderer.getRenderDiagnostics(60);
      expect(diag.canvasW).toBe(RENDER_W);
      expect(diag.canvasH).toBe(RENDER_H);
      expect(diag.requestedQuality).toBe('auto');
      expect(diag.effectiveQuality).toBe('high');
      expect(diag.displayScaleMode).toBe('sharp_fit');
      expect(diag.shaderFallback).toBe(false);
      expect(diag.activeLights).toBe(0);
      expect(diag.presentPassActive).toBe(false);
      expect(diag.fps).toBe(60);
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
    }
  });
});
