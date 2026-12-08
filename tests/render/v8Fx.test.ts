/**
 * Fire Sharker v0.8 — Phase 1 Steps 1.4–1.5 unit tests:
 *  - 1× code-painted Flamethrower (`wpn_flamer`) ribbons (8f, 14–20 px wide Lv4–6), 4f crowns, 3f nozzles, zero alpha holes
 *  - Native 1× multi-stage Explosions (`24×24` 8f, `44×44` 10f, `72×72` 12f, `scale = 1`, additive bloom on flash frames)
 *  - Dynamic player shield wingtip arcs & focus brackets sized from actual sprite bounds
 *  - Strict Palette Law compliance across raw + all 4 CVD/HC colour matrices & <= 64 MB atlas VRAM budget
 *  - Flag-off invariance (`isV8ArtEnabled() === false` leaves legacy sprites & behaviour untouched)
 */
import { describe, expect, it } from 'vitest';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import { COLOR_BLIND_MATRICES, applyColorMatrix, isInForbiddenBulletBand } from '@render/palette';
import {
  ATLAS_VRAM_BUDGET_BYTES,
  createHybridSpriteAtlas,
  isRuntimeEmissiveSpriteId,
} from '@render/sprites/atlas';
import {
  V8_EXP_LG_IDS,
  V8_EXP_MD_IDS,
  V8_EXP_SM_IDS,
  V8_FLAMER_BULB_IDS,
  V8_FLAMER_CROWN_HI_IDS,
  V8_FLAMER_CROWN_LO_IDS,
  V8_FLAMER_CROWN_SUPER_IDS,
  V8_FLAMER_MAX_IDS,
  V8_FLAMER_MED_IDS,
  V8_FLAMER_MUZZLE_T1_IDS,
  V8_FLAMER_MUZZLE_T2_IDS,
  V8_FLAMER_MUZZLE_T3_IDS,
  V8_FLAMER_THIN_IDS,
  V8_FLAMER_WIDE_IDS,
  V8_FX_SPRITE_IDS,
  bakeV8FxSprites1x,
} from '@render/sprites/bakery/v8Fx';
import { bakeCoreSprites, coreSpritePixelScale, coreSpriteSize } from '@render/sprites/proceduralBakery';
import {
  appendMuzzleSamples,
  appendV8FlamerRibbonStitches,
  computePlayerRingGeometry,
  playerShotSpriteId,
  resolveExplosionSpec,
  samplePlayerShots,
} from '@render/vfx';
import type { PlayerShotSlot } from '@sim/state/pools';

function makeFlamerShot(overrides: Partial<PlayerShotSlot> = {}): PlayerShotSlot {
  return {
    active: true,
    uid: 1,
    pilot: 0,
    weaponId: 'wpn_flamer',
    weaponLevel: 6,
    shotClass: 1,
    tendrilIdx: 0,
    x: 135 * 256,
    y: 260 * 256,
    originX: 135 * 256,
    originY: 300 * 256,
    vx: 0,
    vy: -2304,
    radiusFx: 1792,
    damageSub: 1000,
    pierceRemaining: 3,
    lingerTicks: 0,
    ageTicks: 4,
    maxAgeTicks: 40,
    hardRangeCapFx: 0,
    rangeFx: 92_160,
    isWingman: false,
    isShrapnel: false,
    isSuperCrown: false,
    isArc: false,
    evolutionId: null,
    hammerFlags: 0,
    armorPenBps: 0,
    ricochetRemaining: 0,
    homingTargetUid: -1,
    retargetTimerTicks: 0,
    ...overrides,
  } as PlayerShotSlot;
}

describe('v0.8 Phase 1 Steps 1.4–1.5 — 1× Flamethrower, Native Explosions & Player Rings', () => {
  const v8Sprites = bakeV8FxSprites1x();

  it('bakes complete 1× v8 FX manifest with exact native sizes, pixelScale 1, <= 16 colours & determinism', () => {
    expect(v8Sprites.size).toBe(V8_FX_SPRITE_IDS.length);
    const again = bakeV8FxSprites1x();

    const checkGroup = (ids: readonly string[], w: number, h: number, layer: string) => {
      for (const id of ids) {
        const s = v8Sprites.get(id);
        expect(s, `missing ${id}`).toBeDefined();
        expect([s!.width, s!.height, s!.pixelScale, s!.layer], id).toEqual([w, h, 1, layer]);
        expect(coreSpriteSize(id as never), `${id} coreSpriteSize`).toEqual({ width: w, height: h });
        expect(coreSpritePixelScale(id as never), `${id} coreSpritePixelScale`).toBe(1);
        expect(Buffer.compare(Buffer.from(s!.rgba), Buffer.from(again.get(id)!.rgba)), `${id} determinism`).toBe(0);

        const uniqueColours = new Set<number>();
        for (let i = 0; i < s!.rgba.length; i += 4) {
          if (s!.rgba[i + 3]! === 0) continue;
          uniqueColours.add((s!.rgba[i]! << 16) | (s!.rgba[i + 1]! << 8) | s!.rgba[i + 2]!);
        }
        expect(uniqueColours.size, `${id} unique colours`).toBeGreaterThanOrEqual(3);
        expect(uniqueColours.size, `${id} <= 16 colours`).toBeLessThanOrEqual(16);
      }
    };

    checkGroup(V8_FLAMER_THIN_IDS, 12, 44, 'L4_PlayerFire');
    checkGroup(V8_FLAMER_MED_IDS, 14, 44, 'L4_PlayerFire');
    checkGroup(V8_FLAMER_WIDE_IDS, 17, 44, 'L4_PlayerFire');
    checkGroup(V8_FLAMER_MAX_IDS, 20, 44, 'L4_PlayerFire');
    checkGroup(V8_FLAMER_CROWN_LO_IDS, 22, 22, 'L4_PlayerFire');
    checkGroup(V8_FLAMER_CROWN_HI_IDS, 28, 28, 'L4_PlayerFire');
    checkGroup(V8_FLAMER_CROWN_SUPER_IDS, 32, 32, 'L4_PlayerFire');
    checkGroup(V8_FLAMER_MUZZLE_T1_IDS, 16, 14, 'L4_PlayerFire');
    checkGroup(V8_FLAMER_MUZZLE_T2_IDS, 22, 18, 'L4_PlayerFire');
    checkGroup(V8_FLAMER_MUZZLE_T3_IDS, 28, 22, 'L4_PlayerFire');
    checkGroup(V8_FLAMER_BULB_IDS, 14, 14, 'L4_PlayerFire');
    checkGroup(V8_EXP_SM_IDS, 24, 24, 'L5_ExplosionsPickups');
    checkGroup(V8_EXP_MD_IDS, 44, 44, 'L5_ExplosionsPickups');
    checkGroup(V8_EXP_LG_IDS, 72, 72, 'L5_ExplosionsPickups');
  });

  it('has ZERO internal alpha holes in all flamethrower body frames and boiling crowns', () => {
    const solidIds = [
      ...V8_FLAMER_THIN_IDS,
      ...V8_FLAMER_MED_IDS,
      ...V8_FLAMER_WIDE_IDS,
      ...V8_FLAMER_MAX_IDS,
      ...V8_FLAMER_CROWN_LO_IDS,
      ...V8_FLAMER_CROWN_HI_IDS,
      ...V8_FLAMER_CROWN_SUPER_IDS,
    ];
    for (const id of solidIds) {
      const s = v8Sprites.get(id)!;
      // Flood-fill transparent pixels from the outside border; any unvisited transparent pixel is an internal alpha hole!
      const visited = new Uint8Array(s.width * s.height);
      const qx: number[] = [];
      const qy: number[] = [];
      const pushIfEmpty = (x: number, y: number) => {
        if (x < 0 || x >= s.width || y < 0 || y >= s.height) return;
        const idx = y * s.width + x;
        if (visited[idx] || s.rgba[idx * 4 + 3]! > 0) return;
        visited[idx] = 1;
        qx.push(x);
        qy.push(y);
      };
      for (let x = 0; x < s.width; x++) {
        pushIfEmpty(x, 0);
        pushIfEmpty(x, s.height - 1);
      }
      for (let y = 0; y < s.height; y++) {
        pushIfEmpty(0, y);
        pushIfEmpty(s.width - 1, y);
      }
      for (let head = 0; head < qx.length; head++) {
        const x = qx[head]!;
        const y = qy[head]!;
        pushIfEmpty(x - 1, y);
        pushIfEmpty(x + 1, y);
        pushIfEmpty(x, y - 1);
        pushIfEmpty(x, y + 1);
      }
      let internalHoles = 0;
      for (let i = 0; i < s.width * s.height; i++) {
        if (s.rgba[i * 4 + 3]! === 0 && !visited[i]) internalHoles++;
      }
      expect(internalHoles, `${id} internal alpha holes`).toBe(0);
    }
  });

  it('obeys the Palette Law (zero forbidden bullet-band magenta raw & across all 4 CVD/HC matrices)', () => {
    const matrices = [
      ['deuteranopia', COLOR_BLIND_MATRICES.deuteranopia],
      ['protanopia', COLOR_BLIND_MATRICES.protanopia],
      ['tritanopia', COLOR_BLIND_MATRICES.tritanopia],
      ['high_contrast', HIGH_CONTRAST_MATRIX],
    ] as const;

    for (const [id, s] of v8Sprites) {
      for (let i = 0; i < s.rgba.length; i += 4) {
        if (s.rgba[i + 3]! < 16) continue;
        const r = s.rgba[i]!;
        const g = s.rgba[i + 1]!;
        const b = s.rgba[i + 2]!;
        expect(isInForbiddenBulletBand(r, g, b), `${id} raw forbidden magenta`).toBe(false);
        for (const [label, mat] of matrices) {
          const [mr, mg, mb] = applyColorMatrix(mat, r, g, b);
          expect(isInForbiddenBulletBand(mr, mg, mb), `${id} ${label} forbidden magenta`).toBe(false);
        }
      }
    }
  });

  it('packs into the Hybrid Core Atlas with emissive glow textures inside the <= 64 MB VRAM budget', () => {
    const coreWithV8 = bakeCoreSprites({ includeNormals: false, includeV8Fx: true });
    const hybrid = createHybridSpriteAtlas(coreWithV8, { includeNormals: false });
    try {
      expect(hybrid.coreVramBytes).toBeLessThanOrEqual(ATLAS_VRAM_BUDGET_BYTES);
      expect(hybrid.atlasVramBytes).toBeLessThanOrEqual(ATLAS_VRAM_BUDGET_BYTES);

      // Flame ribbons, crowns, nozzles & explosion flash frames carry runtime additive emissives
      for (const id of [
        'v8_shot_flamer_max_0',
        'v8_shot_flamer_crown_hi_0',
        'v8_fx_muzzle_flamer_t3_0',
        'v8_fx_flamer_bulb_0',
        'v8_fx_exp_sm_0',
        'v8_fx_exp_sm_1',
        'v8_fx_exp_md_0',
        'v8_fx_exp_md_1',
        'v8_fx_exp_lg_0',
        'v8_fx_exp_lg_1',
        'v8_fx_exp_lg_2',
      ] as const) {
        expect(isRuntimeEmissiveSpriteId(id), `${id} runtime emissive`).toBe(true);
        expect(hybrid.entry(id).emissiveTexture, `${id} emissiveTexture`).not.toBeNull();
        expect(hybrid.entry(id).pixelScale, `${id} pixelScale`).toBe(1);
      }
      // Late rolling smoke frames do NOT carry emissive bloom
      expect(hybrid.entry('v8_fx_exp_lg_10').emissiveTexture).toBeNull();
      expect(hybrid.entry('v8_fx_exp_sm_7').emissiveTexture).toBeNull();
    } finally {
      hybrid.destroy();
    }
  });

  it('routes flamethrower to 8f ribbons (14–20 px wide Lv4–6), 4f crowns, 3f nozzles & tangent stitches under flag', () => {
    // Flag OFF: legacy 4-frame 2× IDs preserved
    const lv6Core = makeFlamerShot({ weaponLevel: 6, shotClass: 1, ageTicks: 0 });
    expect(playerShotSpriteId(lv6Core, undefined, false)).toBe('shot_flamer_max_1');

    // Flag ON: 8 scrolling body frames, widths strictly 14–20 logical px across Lv 4–6
    const seenFrames = new Set<string>();
    for (let t = 0; t < 16; t += 2) {
      seenFrames.add(playerShotSpriteId(makeFlamerShot({ weaponLevel: 6, shotClass: 1, ageTicks: t }), undefined, true));
    }
    expect(seenFrames.size).toBe(8);

    for (const lvl of [4, 5, 6] as const) {
      for (const shotClass of [1, 2] as const) {
        const id = playerShotSpriteId(makeFlamerShot({ weaponLevel: lvl, shotClass }), undefined, true);
        const sz = coreSpriteSize(id);
        expect(sz.width, `Lv${lvl} class ${shotClass} (${id}) width in [14, 20]`).toBeGreaterThanOrEqual(14);
        expect(sz.width, `Lv${lvl} class ${shotClass} (${id}) width in [14, 20]`).toBeLessThanOrEqual(20);
      }
    }

    // 4-frame boiling tip crowns + continuous ribbon stitching on curved sweeping flank
    const flankSlots: PlayerShotSlot[] = [
      makeFlamerShot({ uid: 10, shotClass: 2, tendrilIdx: 2, ageTicks: 2, x: 120 * 256, y: 270 * 256, vx: -500, vy: -2200 }),
      makeFlamerShot({ uid: 11, shotClass: 2, tendrilIdx: 2, ageTicks: 5, x: 102 * 256, y: 244 * 256, vx: -900, vy: -2100 }),
      makeFlamerShot({ uid: 12, shotClass: 2, tendrilIdx: 2, ageTicks: 8, x: 78 * 256, y: 218 * 256, vx: -1300, vy: -1900 }),
    ];
    const samples = samplePlayerShots(flankSlots, 1, [], undefined, true);
    expect(samples.some((s) => s.spriteId.startsWith('v8_shot_flamer_crown_hi_'))).toBe(true);
    const beforeCount = samples.length;
    appendV8FlamerRibbonStitches(
      flankSlots,
      [{ active: true, status: 'Alive', x: 135 * 256, y: 295 * 256, prevX: 135 * 256, prevY: 295 * 256, hammers: [], prevInputMask: 0 }],
      1,
      samples,
    );
    expect(samples.length).toBeGreaterThan(beforeCount);

    // 3-frame nozzle flares & wingtip ignition bulbs under flag
    const muzzlesSeen = new Set<string>();
    const bulbsSeen = new Set<string>();
    for (const tick of [0, 2, 4]) {
      const mOut = appendMuzzleSamples(
        {
          vfxTick: tick,
          muzzles: [
            { active: true, pilot: 0, kind: 'flamer', ticks: 3, weaponLevel: 6, pProgress: 0 },
            { active: false, pilot: 1, kind: 'spread', ticks: 0, weaponLevel: 1, pProgress: 0 },
          ],
        },
        {
          players: [
            { active: true, status: 'Alive', x: 135 * 256, y: 295 * 256, prevX: 135 * 256, prevY: 295 * 256 } as never,
            { active: false, status: 'Dead', x: 0, y: 0, prevX: 0, prevY: 0 } as never,
          ],
        },
        1,
        [],
        true,
      );
      muzzlesSeen.add(mOut[0]!.spriteId);
      bulbsSeen.add(mOut[1]!.spriteId);
    }
    expect(muzzlesSeen.size).toBe(3);
    expect(bulbsSeen.size).toBe(3);
  });

  it('wires native 24/44/72 explosions (scale 1, never 2×-upscaled) under flag while keeping flag-off unchanged', () => {
    // Flag OFF
    expect(resolveExplosionSpec('small', false)).toMatchObject({ scale: 1, ticksPerFrame: 3 });
    expect(resolveExplosionSpec('medium', false)).toMatchObject({ scale: 1, ticksPerFrame: 3 });
    expect(resolveExplosionSpec('large', false)).toMatchObject({ scale: 2, ticksPerFrame: 4 });

    // Flag ON
    const sm = resolveExplosionSpec('small', true);
    const md = resolveExplosionSpec('medium', true);
    const lg = resolveExplosionSpec('large', true);
    expect(sm.frames).toEqual(V8_EXP_SM_IDS);
    expect(sm.scale).toBe(1);
    expect(sm.ticksPerFrame).toBe(2);

    expect(md.frames).toEqual(V8_EXP_MD_IDS);
    expect(md.scale).toBe(1);

    expect(lg.frames).toEqual(V8_EXP_LG_IDS);
    expect(lg.scale).toBe(1);
    expect(lg.ticksPerFrame).toBe(3);
  });

  it('sizes player shield wingtip arcs & focus brackets from actual sprite bounds (never hard-coded to 16 px)', () => {
    const legacyHull = computePlayerRingGeometry(20, 22);
    const pilot34 = computePlayerRingGeometry(34, 34);
    const pilot36 = computePlayerRingGeometry(36, 36);

    // Every hull size clears the wingtips cleanly (radius > half-width)
    expect(legacyHull.shieldRadius).toBeGreaterThan(10);
    expect(pilot34.shieldRadius).toBeGreaterThan(17);
    expect(pilot36.shieldRadius).toBeGreaterThan(18);
    expect(pilot36.shieldRadius).toBeGreaterThan(legacyHull.shieldRadius);
    expect(pilot36.focusHalfW).toBeGreaterThan(18);
    expect(pilot36.focusHalfH).toBeGreaterThan(18);
    expect(pilot36.grazeRingScale).toBeGreaterThan(legacyHull.grazeRingScale);
  });
});
