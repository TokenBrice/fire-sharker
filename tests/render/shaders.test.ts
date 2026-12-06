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
import { describe, expect, it, vi } from 'vitest';
import { RENDER_H, RENDER_SCALE, RENDER_W } from '@content/display';
import { FX_SCALE } from '@sim/constants';
import type { ResolvedPilotLoadout } from '@content/types';
import { createWorldState, type WorldState } from '@sim/state/world';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  WEAPON,
  applyColorMatrix,
  isInForbiddenBulletBand,
  rgbToHsv,
  type ColorMatrix,
} from '@render/palette';
import { PixiRenderer } from '@render/renderer';
import {
  ATMOSPHERE_LIGHT_FRAG,
  BALANCED_MAX_LIGHTS,
  MAX_DYNAMIC_LIGHTS,
  SharedLightBuffer,
  packDynamicLights,
} from '@render/shaders/atmosphereLightFilter';
import { CHROMA_GATE_GLSL, applyChromaGateRgb } from '@render/shaders/chromaGate';
import { isWebGL2Context, prepareGlsl300, probeGlProgram, type GlProbeContext } from '@render/shaders/glProbe';
import { SHARP_BILINEAR_FRAG, SHARP_BILINEAR_VERT } from '@render/shaders/sharpBilinearFilter';
import { DEFAULT_FILTER_VERT, WATER_FILTER_FRAG } from '@render/shaders/waterFilter';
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

describe('WT3A — chromaGate Palette Law 5-path proof', () => {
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

  it('blocks 100% of forbidden-band leaks on dense H ∈ [245°, 360°], V ∈ [0.15..1.0], S ∈ [0.05..1.0] boundary sweep', () => {
    const leaks: string[] = [];
    for (let h = 245; h <= 360; h += 0.5) {
      for (let v = 0.15; v <= 1.0001; v += 0.025) {
        const vc = Math.min(1, v);
        for (let s = 0.05; s <= 1.0001; s += 0.05) {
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

    // Pure magenta inside [258°, 352°] with V > 0.22 is cleanly desaturated to S <= 0.14 preserving V
    const [mr, mg, mb] = applyChromaGateRgb(1.0, 0.22, 0.83);
    const hsv = rgbToHsv(Math.round(mr * 255), Math.round(mg * 255), Math.round(mb * 255));
    expect(hsv.s).toBeLessThanOrEqual(0.145);
    expect(hsv.v).toBeCloseTo(1.0, 2);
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

    // Zero buffer reallocation across repeated calls
    expect(buf.posRad).toBe(posRef);
    expect(buf.colorInt).toBe(colRef);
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
    expect(WATER_FILTER_FRAG).toContain('c.rgb / c.a');

    expect(ATMOSPHERE_LIGHT_FRAG.startsWith('#version 300 es')).toBe(true);
    expect(ATMOSPHERE_LIGHT_FRAG).toContain('chromaGate(');
    expect(ATMOSPHERE_LIGHT_FRAG).toContain('uInputClamp');
    expect(ATMOSPHERE_LIGHT_FRAG).toContain('smoothstep(0.6, 0.9, c.a)');
    expect(ATMOSPHERE_LIGHT_FRAG).toContain('clampMaxValue(');

    // SharpBilinearFilter runs AFTER L6 bullets are composited into sceneRT — MUST NOT apply chromaGate!
    expect(SHARP_BILINEAR_FRAG.startsWith('#version 300 es')).toBe(true);
    expect(SHARP_BILINEAR_FRAG).toContain('uInputClamp');
    expect(SHARP_BILINEAR_FRAG).not.toContain('chromaGate');
  });

  it('keeps L2b_AirShadows and L6..L8 100% unfiltered on PixiRenderer and reports accurate diagnostics defaults', () => {
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      const airShadows = renderer.getSubContainer('L2b_AirShadows');
      expect(airShadows).not.toBeNull();
      expect(airShadows?.filters ?? []).toHaveLength(0);
      expect(renderer.getLayer('L6_EnemyBullets').filters ?? []).toHaveLength(0);
      expect(renderer.getLayer('L7_PlayerHitboxes').filters ?? []).toHaveLength(0);
      expect(renderer.getLayer('L8_InWorldHUD').filters ?? []).toHaveLength(0);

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
    }
  });
});
