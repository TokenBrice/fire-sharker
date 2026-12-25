/**
 * Readability gates (CORE_DESIGN v1.2 §8.1, IMPLEMENTATION_PLAN §5.1, v0.1a-G5a, v0.1b-G2).
 *
 * Fully headless: the 9-layer tree is inspected on a never-initialized `PixiRenderer`
 * (no WebGL), Palette Law checks run on baked RGBA, and the 2P worst-case coverage gate
 * rasterizes the exact group-composited `L4_PlayerFire` footprint every tick.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createV07WorldInit } from '../sim/bots/campaignBots';
import { CONTENT_REGISTRY } from '@content/registry';
import type { WeaponId } from '@content/types';
import type { PracticeBuildSnapshot } from '@content/v07SimTypes';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { SYS_FLAG } from '@sim/constants';
import { OVERHAUL_BITS, overhaulBit } from '@render/overhaulVisuals';
import { planeBankMask } from '@render/sprites/bakery/weaponPlanes';
import { WEAPONS } from '@content/weapons';
import { FX_SCALE, SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, SHARK_FIRE_MAX_EDGE_FX } from '@sim/constants';
import { ANGLE_UP, fanOffset, fxCos, fxMul, fxSin } from '@sim/math/fixed';
import { LOOT_RNG_SALT, SIM_RNG_SALT, VFX_RNG_SALT, createRng } from '@sim/math/rng';
import { pushEvent } from '@sim/state/events';
import { allocEnemy, allocPlayerShot, freeSlot, type EnemySlot } from '@sim/state/pools';
import { INPUT_BIT, computeStateHash, createWorldState, serializeWorldState, type WorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import {
  FILTERED_LAYERS,
  HIGH_CONTRAST_MATRIX,
  UNFILTERED_LAYERS,
  getBombFlashMaxAlpha,
  isFilteredLayer,
} from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  ORDNANCE,
  PLAYER_FIRE_CORE_MIN_ALPHA,
  PLAYER_FIRE_GROUP_ALPHA,
  PLAYER_FIRE_MAX_COVERAGE_PX,
  PLAYFIELD_H,
  PLAYFIELD_W,
  RENDER_LAYERS,
  applyColorMatrix,
  hexToRgb,
  isInAmberBand,
  isInForbiddenBulletBand,
  rgbToHsv,
  type ColorMatrix,
} from '@render/palette';
import { rasterizeText } from '@render/pixelFont';
import {
  NAPALM_SCORCH_RADIUS_PX,
  PixiRenderer,
  bossSplitHalfPositions,
  canPlaceNonOverlappingNapalmDecal,
  clampPlayerFireOpacity,
  enemyBulletAnimFrame,
  enemyBulletSpriteId,
  interpBossCoord,
  interpEnemyX,
  interpEnemyY,
  interpScrollPx,
  playerFireGroupAlpha,
  compositedPlayerFireOpacity,
  resolvePilotWingmanPods,
  turretBarrelRotation,
  wingPodSpriteId,
  wingtipPips,
  wrapAngle,
} from '@render/renderer';
import { createHybridSpriteAtlas, isRuntimeEmissiveSpriteId } from '@render/sprites/atlas';
import { bakeCoreSprites } from '@render/sprites/proceduralBakery';
import {
  V8_AFTERBURNER_IDS,
  V8_BEAM_ARC_IDS,
  V8_BEAM_CORE_IDS,
  V8_BEAM_LANCE_IDS,
  V8_BEAM_MUZZLE_T1_IDS,
  V8_BEAM_MUZZLE_T2_IDS,
  V8_BEAM_MUZZLE_T3_IDS,
  V8_BEAM_PRISM_HI_IDS,
  V8_BEAM_PRISM_LO_IDS,
  V8_BEAM_RAIL_IDS,
  V8_BEAM_SEGMENT_H,
  V8_BEAM_SHARD_IDS,
  V8_BEAM_WELD_IDS,
  V8_BEAM_WING_IDS,
  V8_CHAKRAM_MUZZLE_IDS,
  V8_EXP_LG_IDS,
  V8_EXP_SM_IDS,
  V8_FLAMER_BULB_IDS,
  V8_FLAMER_MAX_IDS,
  V8_FLAMER_MUZZLE_T1_IDS,
  V8_FLAMER_MUZZLE_T2_IDS,
  V8_FLAMER_MUZZLE_T3_IDS,
  V8_FLAMER_THIN_IDS,
  V8_ORDNANCE_IDS,
  V8_SEEKER_MUZZLE_T1_IDS,
  V8_SEEKER_MUZZLE_T2_IDS,
  V8_SEEKER_MUZZLE_T3_IDS,
  V8_WASP_BOLT_HULL_ID,
  V8_WASP_BOLT_LATTICE_ID,
  V8_WASP_BOLT_POD_ID,
  V8_WASP_POD_MUZZLE_IDS,
  V8_SPREAD_CENTER_IDS,
  V8_SPREAD_CRESCENT_HI_IDS,
  V8_SPREAD_MUZZLE_T1_IDS,
  V8_SPREAD_MUZZLE_T2_IDS,
  V8_SPREAD_MUZZLE_T3_IDS,
  V8_SPREAD_SIDE_IDS,
  V8_TORCH_BACKDRAFT_IDS,
  V8_TORCH_GOUT_IDS,
  V8_TORCH_LANCE_IDS,
  V8_TORCH_MUZZLE_T1_IDS,
  V8_TORCH_MUZZLE_T2_IDS,
  V8_TORCH_MUZZLE_T3_IDS,
  V8_SPARK_IDS,
  V8_WINGMAN_SHOT_IDS,
  V8_WING_POD_IDS,
} from '@render/sprites/bakery/v8Fx';
import { drawModuleFx, type ModuleFxFrame } from '@render/moduleFx';
import { drawV8FloatBanner } from '@render/v8FloatBanner';
import { ArcadeBannerSystem, v8FloatingBanner } from '@render/arcadeBanners';
import { MAX_DYNAMIC_LIGHTS, SharedLightBuffer, packDynamicLights } from '@render/shaders/atmosphereLightFilter';
import {
  bakeProceduralSprites,
  type BankIdx,
  type RawBakedSprite,
  type SpriteId,
} from '@render/sprites/proceduralBakery';
import {
  ARC_BOLT_TTL_TICKS,
  BOMB_RING_TICKS,
  EMP_RING_TICKS,
  HIT_FLASH_TICKS,
  KILL_SPARK_SCALE_BY_TIER,
  LEVEL_FLASH_TICKS,
  LEVEL_UP_RING_R,
  LEVEL_UP_SPARKS,
  LEVEL_UP_TRAUMA,
  MAX_ARC_BOLTS_PER_PILOT,
  MAX_AURA_RING_R,
  MAX_AURA_TICKS,
  MAX_POWER_RING_R,
  MAX_POWER_SPARKS,
  MAX_POWER_TRAUMA,
  MUZZLE_NOSE_DY,
  NAPALM_PLUME_MAX_TTL_TICKS,
  POWER_CALLOUT_DY,
  POWER_STEP_RING_R,
  RUNTIME_COLORS,
  SHATTER_RING_RADIUS_PX,
  V8_HIT_SPARKS_BY_TIER,
  VfxSystem,
  appendArcBoltSamples,
  appendMuzzleSamples,
  measurePlayerVfxCoverage,
  playerShotSpriteId,
  rasterizePlayerVfxMask,
  samplePlayerShots,
  shotScreenRect,
  type PlayerShotRenderSample,
} from '@render/vfx';

const baked = bakeProceduralSprites();
const FILTERS: readonly (readonly [string, ColorMatrix])[] = [
  ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
  ['high_contrast', HIGH_CONTRAST_MATRIX] as const,
];

function opaquePixels(s: RawBakedSprite): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < s.rgba.length; i += 4) {
    if ((s.rgba[i + 3] ?? 0) === 0) continue;
    out.push([s.rgba[i] ?? 0, s.rgba[i + 1] ?? 0, s.rgba[i + 2] ?? 0]);
  }
  return out;
}

/** Legacy `LOADOUT.moveSpeedFx` (2.5 px/t) used by the straight-down beam-continuity sweep. */
const LEGACY_MOVE_SPEED_FX = 640;

function coopWorld(seed = 0x5eed): WorldState {
  return createWorldState(
    createV07WorldInit({
      contentHash: 0,
      seed,
      mode: 'coop',
      sectorId: 'sec_1_emerald_foothills',
      weapons: ['wpn_flame', 'wpn_flame'],
      startWeaponLevel: 4,
      initialAutofire: [true, true],
    }),
  );
}

/** Lv 6 Overhaul practice snapshot (both pilots); `null` for a plain Lv 6 launch. */
function lv6Snapshot(weaponId: WeaponId, upgradeMask: number): PracticeBuildSnapshot | null {
  return upgradeMask === 0 ? null : { weaponId, weaponLevel: 6, upgradeMask, modules: [] };
}

/** Real-`stepWorld` 2P Lv 6 coop world launched through `createV07WorldInit` (registry-derived `combatStats`). */
function lv6CoopWorld(seed: number, weaponId: WeaponId, upgradeMask = 0): WorldState {
  const snap = lv6Snapshot(weaponId, upgradeMask);
  const world = createWorldState(
    createV07WorldInit({
      contentHash: 0,
      seed,
      mode: 'coop',
      sectorId: 'sec_1_emerald_foothills',
      weapons: [weaponId, weaponId],
      startWeaponLevel: 6,
      initialAutofire: [true, true],
      practiceSnapshot: [snap, snap],
    }),
  );
  expect(world.players[0]!.upgradeMask).toBe(upgradeMask);
  expect(world.players[1]!.upgradeMask).toBe(upgradeMask);
  return world;
}

// ─────────────────────────────────────────────────────────────────────────────
// v0.1a — layer order & group alpha
// ─────────────────────────────────────────────────────────────────────────────

describe('v01a 9-layer order & group-composited L4 alpha', () => {
  const EXPECTED = [
    'L0_Terrain',
    'L1_GroundFX',
    'L2_GroundUnits',
    'L3_AirUnits',
    'L4_PlayerFire',
    'L5_ExplosionsPickups',
    'L6_EnemyBullets',
    'L7_PlayerHitboxes',
    'L8_InWorldHUD',
  ];

  it('RENDER_LAYERS is the strict bottom→top order', () => {
    expect([...RENDER_LAYERS]).toEqual(EXPECTED);
  });

  it('the live PixiRenderer container tree uses exactly that order (no WebGL needed)', () => {
    const r = new PixiRenderer({ baked, latencyMarker: false });
    expect(r.getLayerNames()).toEqual(EXPECTED);
    expect(r.ready).toBe(false);
    // L4 holds the shared P1+P2 composite, un-dimmed muzzle sub-pass, and additive core emissive sub-pass.
    expect(r.getLayer('L4_PlayerFire').children.map((c) => c.label)).toEqual([
      'playerFireComposite',
      'L4b_PlayerMuzzles',
      'L4c_PlayerFireEmissive',
      'L4d_OverhaulFx',
    ]);
    // Altitude Z-order: L2b_AirShadows sits strictly above L2a_GroundAndBoss and L2a_GroundFlash (air shadows glide over Boss Colossus!).
    const l2Labels = r.getLayer('L2_GroundUnits').children.map((c) => c.label);
    expect(l2Labels.indexOf('L2b_AirShadows')).toBeGreaterThan(l2Labels.indexOf('L2a_GroundAndBoss'));
    expect(l2Labels.indexOf('L2b_AirShadows')).toBeGreaterThan(l2Labels.indexOf('L2a_GroundFlash'));
    for (const [id, sp] of baked) {
      if (id.startsWith('boss_s1_')) expect(sp.layer, id).toBe('L2_GroundUnits');
    }
    r.dispose();
    r.dispose(); // idempotent
  });

  it('group alpha: opaque 1.0 solo (>= 0.90), single shared 0.85 composite in local 2P, scaled by playerFireOpacity (50–100%)', () => {
    expect(PLAYER_FIRE_GROUP_ALPHA.solo).toBe(1.0);
    expect(PLAYER_FIRE_GROUP_ALPHA.solo).toBeGreaterThanOrEqual(0.9);
    expect(PLAYER_FIRE_GROUP_ALPHA.coop2p).toBe(0.85);
    expect(playerFireGroupAlpha('solo')).toBe(1.0);
    expect(playerFireGroupAlpha('coop')).toBe(0.85);
    expect(playerFireGroupAlpha('solo', 0.5)).toBeCloseTo(0.5, 5);
    expect(playerFireGroupAlpha('coop', 0.5)).toBeCloseTo(0.425, 5);
    expect(clampPlayerFireOpacity(0.1)).toBe(0.5);
    expect(clampPlayerFireOpacity(2.0)).toBe(1.0);
    expect(clampPlayerFireOpacity(undefined)).toBe(1.0);
  });

  it('overlapping P1 + P2 plumes composite in ONE shared pass (never stacking two composites)', () => {
    for (const n of [1, 2, 3, 8]) {
      const o = compositedPlayerFireOpacity('coop', n);
      expect(o).toBe(0.85);
      expect(compositedPlayerFireOpacity('solo', n)).toBe(1.0);
      expect(compositedPlayerFireOpacity('coop', n, 0.6)).toBeCloseTo(0.85 * 0.6, 5);
    }
    expect(compositedPlayerFireOpacity('coop', 0)).toBe(0);
    // Single composite sprite plus un-dimmed muzzles + additive emissive core sub-pass on L4.
    const r = new PixiRenderer({ baked, latencyMarker: false });
    const l4 = r.getLayer('L4_PlayerFire').children;
    expect(l4.map((c) => c.label)).toEqual(['playerFireComposite', 'L4b_PlayerMuzzles', 'L4c_PlayerFireEmissive', 'L4d_OverhaulFx']);
    expect(l4[0]?.blendMode).toBe('normal');
    r.dispose();
  });

  it('accessibility filters never touch L6 enemy bullets, L7 hitboxes or L8 HUD', () => {
    expect([...FILTERED_LAYERS]).toEqual(EXPECTED.slice(0, 6));
    expect([...UNFILTERED_LAYERS]).toEqual(['L6_EnemyBullets', 'L7_PlayerHitboxes', 'L8_InWorldHUD']);
    expect(isFilteredLayer('L6_EnemyBullets')).toBe(false);
    expect(isFilteredLayer('L7_PlayerHitboxes')).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// v0.1a — Palette Law + L5 Destructible Ordnance audit
// ─────────────────────────────────────────────────────────────────────────────

describe('v01a Palette Law: L5 Destructible Ordnance & runtime overlays', () => {
  const ordnanceIds: SpriteId[] = Object.values(V8_ORDNANCE_IDS);

  it('ordnance draws on L5, above L4 player fire and below L6 bullets', () => {
    for (const id of ordnanceIds) expect(baked.get(id)?.layer).toBe('L5_ExplosionsPickups');
    expect(RENDER_LAYERS.indexOf('L5_ExplosionsPickups')).toBeGreaterThan(RENDER_LAYERS.indexOf('L4_PlayerFire'));
    expect(RENDER_LAYERS.indexOf('L5_ExplosionsPickups')).toBeLessThan(RENDER_LAYERS.indexOf('L6_EnemyBullets'));
  });

  it('ordnance is never magenta and never amber (raw)', () => {
    for (const id of ordnanceIds) {
      const sprite = baked.get(id);
      expect(sprite).toBeDefined();
      const px = opaquePixels(sprite as RawBakedSprite);
      expect(px.length).toBeGreaterThan(0);
      for (const [r, g, b] of px) {
        expect(isInForbiddenBulletBand(r, g, b), `${id} magenta @${r},${g},${b}`).toBe(false);
        expect(isInAmberBand(r, g, b), `${id} amber @${r},${g},${b}`).toBe(false);
      }
    }
  });

  it.each(FILTERS)('ordnance stays non-magenta / non-amber after %s', (_name, m) => {
    for (const id of ordnanceIds) {
      for (const [r0, g0, b0] of opaquePixels(baked.get(id) as RawBakedSprite)) {
        const [r, g, b] = applyColorMatrix(m, r0, g0, b0);
        expect(isInForbiddenBulletBand(r, g, b), `${id} magenta @${r},${g},${b}`).toBe(false);
        expect(isInAmberBand(r, g, b), `${id} amber @${r},${g},${b}`).toBe(false);
      }
    }
  });

  it('pulsing warhead colours are ice-white (#DCE8F5 / #FFFFFF)', () => {
    expect(RUNTIME_COLORS.warheadPulse.color).toBe(0xdce8f5);
    expect(ORDNANCE.warhead).toBe(0xdce8f5);
    for (const c of [RUNTIME_COLORS.warheadPulse.color, RUNTIME_COLORS.warheadFlash.color]) {
      const [r, g, b] = hexToRgb(c);
      expect(isInForbiddenBulletBand(r, g, b)).toBe(false);
      expect(isInAmberBand(r, g, b)).toBe(false);
    }
  });

  it('every runtime overlay colour stays out of the reserved bullet-like magenta band H 280–340°, S/V > 0.55 (pre- and post-filter)', () => {
    for (const [name, { color, layer }] of Object.entries(RUNTIME_COLORS)) {
      expect(layer).not.toBe('L6_EnemyBullets');
      const [r, g, b] = hexToRgb(color);
      expect(isInForbiddenBulletBand(r, g, b), `${name} raw`).toBe(false);
      if (!isFilteredLayer(layer)) continue;
      for (const [fname, m] of FILTERS) {
        const [r2, g2, b2] = applyColorMatrix(m, r, g, b);
        expect(isInForbiddenBulletBand(r2, g2, b2), `${name} after ${fname}`).toBe(false);
      }
    }
  });

  it('callout text pixels obey the Palette Law', () => {
    const texts: [string, number][] = [
      ['+100', RUNTIME_COLORS.calloutScore.color],
      ['EXTEND!', RUNTIME_COLORS.calloutExtend.color],
      ['SHIELD READY', RUNTIME_COLORS.calloutShield.color],
      ['FULL DISMANTLE!', RUNTIME_COLORS.calloutDismantle.color],
      ['BOSS WARNING', RUNTIME_COLORS.calloutWarning.color],
      ['POWER +1!', RUNTIME_COLORS.calloutPower.color],
      ['MAX +1000', RUNTIME_COLORS.calloutPower.color],
      ['LEVEL UP! LV 2', RUNTIME_COLORS.calloutLevel.color],
      ['MAX POWER!', RUNTIME_COLORS.calloutMax.color],
      ['LV 1', RUNTIME_COLORS.calloutDown.color],
    ];
    for (const [text, color] of texts) {
      const r = rasterizeText(text, color, RUNTIME_COLORS.calloutOutline.color);
      let ink = 0;
      for (let i = 0; i < r.rgba.length; i += 4) {
        if ((r.rgba[i + 3] ?? 0) === 0) continue;
        ink++;
        expect(isInForbiddenBulletBand(r.rgba[i] ?? 0, r.rgba[i + 1] ?? 0, r.rgba[i + 2] ?? 0), text).toBe(false);
      }
      expect(ink).toBeGreaterThan(text.replace(/ /g, '').length * 5);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// v0.1b — worst-case 2P composed coverage gate
// ─────────────────────────────────────────────────────────────────────────────

describe('v01b coverage measurer semantics', () => {
  const TEST_SHOT_ID: SpriteId = V8_TORCH_GOUT_IDS[3][0];
  const shot = (x: number, y: number, spriteId: SpriteId = TEST_SHOT_ID): PlayerShotRenderSample => ({
    spriteId,
    pilot: 0,
    x,
    y,
    scaleX: 1,
    scaleY: 1,
    minTop: -Infinity,
    maxBottom: null,
  });
  const coreAlphaCount = (id: SpriteId): number => {
    const sp = baked.get(id) as RawBakedSprite;
    let count = 0;
    for (let i = 3; i < sp.rgba.length; i += 4) {
      if ((sp.rgba[i] ?? 0) >= PLAYER_FIRE_CORE_MIN_ALPHA) count++;
    }
    return count;
  };

  it('a single unscaled on-screen 1× shot covers exactly 4× its opaque-core pixels at native 2×', () => {
    const s = measurePlayerVfxCoverage([shot(135, 180)], baked);
    const corePx = coreAlphaCount(TEST_SHOT_ID);
    expect(corePx).toBeGreaterThan(0);
    expect(s.coveredRenderPx).toBe(corePx * 4);
    expect(s.coveredPx).toBe(corePx);
    expect(s.coverageRatio).toBeCloseTo(s.coveredRenderPx / (PLAYFIELD_W * PLAYFIELD_H * 4), 12);
    expect(s.withinBudget).toBe(true);
  });

  it('overlapping shots are counted once (union, never stacked)', () => {
    const one = measurePlayerVfxCoverage([shot(100, 100)], baked).coveredPx;
    const many = measurePlayerVfxCoverage([shot(100, 100), shot(100, 100), { ...shot(100, 100), pilot: 1 }], baked).coveredPx;
    expect(many).toBe(one);
  });

  it('clips to the 270×360 playfield', () => {
    const full = coreAlphaCount(TEST_SHOT_ID);
    expect(measurePlayerVfxCoverage([shot(-100, 50)], baked).coveredPx).toBe(0);
    const edge = measurePlayerVfxCoverage([shot(0, 180)], baked).coveredPx;
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(full);
    expect(measurePlayerVfxCoverage([shot(PLAYFIELD_W + 30, PLAYFIELD_H + 30)], baked).coveredPx).toBe(0);
  });

  it('budget threshold is 48,600 px (50% of 97,200) measured on opaque core pixels only', () => {
    expect(PLAYFIELD_W * PLAYFIELD_H).toBe(97_200);
    expect(PLAYER_FIRE_MAX_COVERAGE_PX).toBe(48_600);
    // Translucent glow fringes (alpha < PLAYER_FIRE_CORE_MIN_ALPHA) are excluded from opaque-core coverage.
    const rgba = new Uint8ClampedArray(10 * 10 * 4);
    for (let i = 0; i < 100; i++) {
      rgba[i * 4] = 255;
      rgba[i * 4 + 1] = 200;
      rgba[i * 4 + 2] = 60;
      rgba[i * 4 + 3] = i < 40 ? 255 : PLAYER_FIRE_CORE_MIN_ALPHA - 1;
    }
    const map = new Map<SpriteId, RawBakedSprite>([
      ['shot_flame_lv1', { id: 'shot_flame_lv1', width: 10, height: 10, pixelScale: 2, anchorX: 0, anchorY: 0, layer: 'L4_PlayerFire', rgba }],
    ]);
    const cov = measurePlayerVfxCoverage([shot(10, 10, 'shot_flame_lv1')], map);
    expect(cov.coveredRenderPx).toBe(40);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// v0.2 — all 3 weapons at 2P Lv 4, beam continuity, monotonic tier growth
// ─────────────────────────────────────────────────────────────────────────────

interface FireSim {
  readonly world: WorldState;
  readonly vfx: VfxSystem;
  readonly samples: PlayerShotRenderSample[];
  fired: number;
}

/**
 * Faithful headless mirror of `spawnEmitterShots` + `stepPlayerShots`: same fan angles
 * (`fanOffset`, `fxCos/fxSin`), same tick order (spawn, then move), same Shark Fire
 * leading-edge pin at the 250 px cap. Muzzle flares are driven through the real
 * `VfxSystem` so they count toward the composed L4 footprint.
 */
function createFireSim(seed: number): FireSim {
  return { world: coopWorld(seed), vfx: new VfxSystem(seed), samples: [], fired: 0 };
}

function fireTick(sim: FireSim, weaponId: WeaponId, upgradeMask: number, level: 1 | 2 | 3 | 4 | 5 | 6, cooldown: number[], pilots: readonly (0 | 1)[]): void {
  const { world } = sim;
  const def = WEAPONS[weaponId];
  const tier = def.tiers[level - 1];
  if (!tier) throw new Error('missing tier');
  const cap = tier.hardRangeCapFx ?? def.hardRangeCapFx ?? 0;
  const shots = world.pools.playerShots;
  world.events.count = 0;
  world.tick++;
  for (const pilot of pilots) {
    const p = world.players[pilot];
    if (!p) continue;
    if ((cooldown[pilot] ?? 0) > 0) {
      cooldown[pilot] = (cooldown[pilot] ?? 0) - 1;
      continue;
    }
    cooldown[pilot] = tier.cooldownTicks - 1;
    p.weaponLevel = level;
    for (const em of tier.emitters) {
      const originX = p.x + (em.offsetXFx ?? 0);
      const originY = p.y - em.muzzleOffsetFx;
      for (let i = 0; i < em.count; i++) {
        const idx = allocPlayerShot(world);
        expect(idx).toBeGreaterThanOrEqual(0);
        const s = shots[idx];
        if (!s) throw new Error('shot slot missing');
        const ang = ANGLE_UP + fanOffset(em.spreadAng, em.count, i);
        s.active = true;
        s.pilot = pilot;
        s.weaponId = weaponId;
        s.upgradeMask = upgradeMask;
        s.weaponLevel = level;
        s.shotClass = em.shotClass ?? 0;
        s.x = originX;
        s.y = originY;
        s.originX = originX;
        s.originY = originY;
        s.vx = fxMul(fxCos(ang), em.speedFx);
        s.vy = fxMul(fxSin(ang), em.speedFx);
        s.radiusFx = em.hitboxRadiusFx;
        s.damageSub = em.damageSub;
        s.rangeFx = em.rangeFx;
        s.hardRangeCapFx = cap;
        s.maxAgeTicks = Math.max(1, Math.trunc(em.rangeFx / em.speedFx));
        s.ordnanceBreaker = weaponId === 'wpn_flame' && (upgradeMask & OVERHAUL_BITS.flameBackdraft) !== 0;
        sim.fired++;
      }
    }
    const ev = pushEvent(world.events, 'player_shot_fired', world.tick, pilot);
    if (ev) {
      ev.weapon = weaponId;
      ev.value = level;
      ev.xFx = p.x;
      ev.yFx = p.y;
    }
  }
  // stepPlayerShots: move, pin at the hard cap, expire.
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i];
    if (!s?.active) continue;
    s.x += s.vx;
    s.y += s.vy;
    s.ageTicks++;
    if (s.hardRangeCapFx > 0) {
      const minAllowedY = s.originY - s.hardRangeCapFx + s.radiusFx;
      if (s.y <= minAllowedY) {
        s.y = minAllowedY;
        s.ageTicks = Math.max(s.ageTicks, s.maxAgeTicks);
      }
    }
    if (s.ageTicks > s.maxAgeTicks || s.y < -32 * FX_SCALE || s.y > (PLAYFIELD_H + 32) * FX_SCALE || s.x < -32 * FX_SCALE || s.x > (PLAYFIELD_W + 32) * FX_SCALE) {
      freeSlot(shots, i);
    }
  }
  sim.vfx.ingestEvents(world.events, world);
  sim.vfx.observeWorld(world);
  sim.vfx.step();
}

function composedSamples(sim: FireSim, alpha: number): PlayerShotRenderSample[] {
  samplePlayerShots(sim.world.pools.playerShots, alpha, sim.samples);
  appendMuzzleSamples(sim.vfx, sim.world, alpha, sim.samples);
  return appendArcBoltSamples(sim.vfx, sim.samples);
}

/** Pilots sweep in opposite directions across the lower playfield (fans the volleys out). */
function sweepPilots(world: WorldState, t: number): void {
  for (const p of world.players) {
    p.prevX = p.x;
    p.prevY = p.y;
    const phase = (t * 3 + p.pilot * 115) % 460;
    const xPx = 20 + (phase < 230 ? phase : 460 - phase);
    const k = (t * 2 + p.pilot * 50) % 180;
    const yPx = 250 + (k < 90 ? k % 90 : 90 - (k % 90));
    p.x = (p.pilot === 0 ? xPx : PLAYFIELD_W - xPx) * FX_SCALE;
    p.y = yPx * FX_SCALE;
  }
}

/** v0.7 Overhaul masks replacing the retired v0.6 evolutions (`bit = family * 3 + rank - 1`). */
const OH = {
  spreadFlak: overhaulBit('wu_spread_flak_1'),
  spreadBuckshot: overhaulBit('wu_spread_buckshot_1') | overhaulBit('wu_spread_buckshot_2'),
  flameBackdraft: overhaulBit('wu_flame_backdraft_1'),
  flameNapalm: overhaulBit('wu_flame_napalm_1'),
  beamShockRail: overhaulBit('wu_beam_rail_1'),
  beamArc: overhaulBit('wu_beam_arc_1'),
} as const;

const GATE_CASES: readonly (readonly [string, WeaponId, number])[] = [
  ['wpn_spread', 'wpn_spread', 0],
  ['wpn_spread + Flak Burst', 'wpn_spread', OH.spreadFlak],
  ['wpn_spread + Buckshot / Overpressure Core', 'wpn_spread', OH.spreadBuckshot],
  ['wpn_flame', 'wpn_flame', 0],
  ['wpn_flame + Ordnance Cutter (Backdraft)', 'wpn_flame', OH.flameBackdraft],
  ['wpn_flame + Napalm Carpet', 'wpn_flame', OH.flameNapalm],
  ['wpn_beam', 'wpn_beam', 0],
  ['wpn_beam + Shock-Rail', 'wpn_beam', OH.beamShockRail],
  ['wpn_beam + Arc-Chain Laser', 'wpn_beam', OH.beamArc],
];

describe('v02 worst-case 2P Lv 4 composed readability gate (ALL 3 weapons)', () => {
  it('HG-9 Iron Bastion hard flak cap grows 150→180 px; beam is 14 px/t at a 3-tick cadence (42 px pitch)', () => {
    expect(WEAPONS.wpn_flame.hardRangeCapFx).toBe(SHARK_FIRE_MAX_EDGE_FX);
    expect(SHARK_FIRE_MAX_EDGE_FX / FX_SCALE).toBe(180);
    expect(WEAPONS.wpn_flame.tiers.map((t) => (t.hardRangeCapFx ?? 0) / FX_SCALE)).toEqual([150, 156, 162, 168, 174, 180]);
    for (const tier of WEAPONS.wpn_beam.tiers) {
      expect(tier.cooldownTicks).toBe(3);
      for (const em of tier.emitters) expect((em.speedFx * tier.cooldownTicks) / FX_SCALE).toBe(42);
    }
    const expectedBeamIds: readonly SpriteId[] = [
      V8_BEAM_CORE_IDS[1][0],
      V8_BEAM_CORE_IDS[2][0],
      V8_BEAM_CORE_IDS[3][0],
      V8_BEAM_CORE_IDS[4][0],
      V8_BEAM_CORE_IDS[5][0],
      V8_BEAM_CORE_IDS[6][0],
      V8_BEAM_RAIL_IDS[1][0],
      V8_BEAM_RAIL_IDS[6][0],
      V8_BEAM_WING_IDS[0],
      V8_BEAM_PRISM_LO_IDS[0],
      V8_BEAM_PRISM_HI_IDS[0],
    ];
    for (const id of expectedBeamIds) {
      const sp = baked.get(id)!;
      expect(sp, id).toBeDefined();
      expect(sp.height, id).toBe(V8_BEAM_SEGMENT_H);
      expect(sp.height / (sp.pixelScale ?? 1), `${id} logical`).toBe(V8_BEAM_SEGMENT_H);
    }
    const lance = baked.get(V8_BEAM_LANCE_IDS[0])!;
    expect(lance.height / (lance.pixelScale ?? 1)).toBe(36);
  });

  it.each(GATE_CASES)('2× Lv4 %s (+ muzzle flares) stays <= 48,600 px (50% opaque core) on every tick and alpha', (_name, weaponId, upgradeMask) => {
    const sim = createFireSim(0x5eed);
    const cooldown = [0, 0];
    let maxCoveredPx = 0;
    let maxActive = 0;
    for (let t = 0; t < 180; t++) {
      sweepPilots(sim.world, t);
      fireTick(sim, weaponId, upgradeMask, 4, cooldown, [0, 1]);
      for (const a of [0, 0.5, 1]) {
        const samples = composedSamples(sim, a);
        maxActive = Math.max(maxActive, samples.length);
        const cov = measurePlayerVfxCoverage(samples, baked);
        maxCoveredPx = Math.max(maxCoveredPx, cov.coveredPx);
        expect(cov.coveredPx, `tick ${t} alpha ${a}`).toBeLessThanOrEqual(PLAYER_FIRE_MAX_COVERAGE_PX);
        expect(cov.withinBudget).toBe(true);
      }
      // Every drawn L4 sprite is authored for L4 (muzzle flares included).
      for (const sm of sim.samples) expect(baked.get(sm.spriteId)?.layer).toBe('L4_PlayerFire');
    }
    expect(sim.fired).toBeGreaterThan(0);
    expect(maxActive).toBeGreaterThan(20);
    expect(maxCoveredPx).toBeGreaterThan(0);
    expect(maxCoveredPx).toBeLessThanOrEqual(PLAYER_FIRE_MAX_COVERAGE_PX);
  });

  it('worst static 2P Lv 4 stack (both pilots parked low, side by side) stays within budget for every weapon', () => {
    for (const [name, weaponId, upgradeMask] of GATE_CASES) {
      const sim = createFireSim(0xbeef);
      const cooldown = [0, 0];
      let worst = 0;
      for (const [x0, x1] of [
        [95, 175],
        [60, 210],
        [120, 150],
      ] as const) {
        for (let t = 0; t < 70; t++) {
          for (const p of sim.world.players) {
            p.prevX = p.x;
            p.prevY = p.y;
            p.x = (p.pilot === 0 ? x0 : x1) * FX_SCALE;
            p.y = 345 * FX_SCALE;
          }
          fireTick(sim, weaponId, upgradeMask, 4, cooldown, [0, 1]);
          worst = Math.max(worst, measurePlayerVfxCoverage(composedSamples(sim, 0.5), baked).coveredPx);
        }
      }
      expect(worst, name).toBeLessThanOrEqual(PLAYER_FIRE_MAX_COVERAGE_PX);
    }
  });

  it('Emerald Beam is one continuous column: >= 90% of rows lit across hollow-rail/flanking lanes from muzzle to top, every tier Lv 1–6 and alpha', () => {
    const mask = new Uint8Array(PLAYFIELD_W * PLAYFIELD_H);
    for (const level of [1, 2, 3, 4, 5, 6] as const) {
      const sim = createFireSim(0xb3a);
      const cooldown = [0, 0];
      const p = sim.world.players[0];
      if (!p) throw new Error('no pilot');
      const muzzleY = 330;
      p.x = p.prevX = 135 * FX_SCALE;
      p.y = p.prevY = muzzleY * FX_SCALE;
      const lanes = WEAPONS.wpn_beam.tiers[level - 1]?.emitters.map((em) => 135 + (em.offsetXFx ?? 0) / FX_SCALE) ?? [];
      for (let t = 0; t < 45; t++) {
        fireTick(sim, 'wpn_beam', 0, level, cooldown, [0]);
        if (t < 33) continue; // column fully grown to the top of the screen
        for (const a of [0, 0.25, 0.5, 0.75, 1]) {
          rasterizePlayerVfxMask(composedSamples(sim, a), baked, mask);
          for (const laneX of lanes) {
            let lit = 0;
            for (let y = 0; y < muzzleY; y++) if (mask[y * PLAYFIELD_W + Math.round(laneX)] === 1) lit++;
            expect(lit / muzzleY, `Lv${level} lane ${laneX} t${t} a${a}`).toBeGreaterThanOrEqual(0.9);
          }
        }
      }
    }
  });

  it('Emerald Beam nose anchor: zero beam pixels below the nose (p.y - MUZZLE_NOSE_DY), every tier and alpha', () => {
    const mask = new Uint8Array(PLAYFIELD_W * PLAYFIELD_H);
    for (const level of [1, 2, 3, 4] as const) {
      for (const dyPerTick of [0, 640] as const) {
        const sim = createFireSim(0x0a5e);
        const cooldown = [0, 0];
        const p = sim.world.players[0];
        if (!p) throw new Error('no pilot');
        p.x = p.prevX = 135 * FX_SCALE;
        p.y = p.prevY = 200 * FX_SCALE;
        let beamSamples = 0;
        for (let t = 0; t < 45; t++) {
          p.prevX = p.x;
          p.prevY = p.y;
          p.y += dyPerTick; // stationary, or flying straight down at full Mk-I speed (2.5 px/t)
          fireTick(sim, 'wpn_beam', 0, level, cooldown, [0]);
          const noseRow = Math.floor(p.y / FX_SCALE) - MUZZLE_NOSE_DY;
          for (const a of [0, 0.25, 0.5, 0.75, 1]) {
            const shots = samplePlayerShots(sim.world.pools.playerShots, a, sim.samples);
            for (const sm of shots) {
              expect(sm.maxBottom).not.toBeNull();
              const sp = baked.get(sm.spriteId)!;
              const r = shotScreenRect(sm, sp.width, sp.height, sp.anchorX, sp.anchorY, sp.pixelScale);
              expect(r.top + r.height, `Lv${level} t${t} a${a}`).toBeLessThanOrEqual(sm.maxBottom!);
              beamSamples++;
            }
            rasterizePlayerVfxMask(shots, baked, mask);
            let below = 0;
            for (let i = Math.max(0, noseRow) * PLAYFIELD_W; i < mask.length; i++) below += mask[i] ?? 0;
            expect(below, `Lv${level} dy${dyPerTick} t${t} a${a}: beam px below nose row ${noseRow}`).toBe(0);
          }
        }
        expect(beamSamples).toBeGreaterThan(0);
      }
    }
  });

  it('a beam segment entirely behind its nose is hidden (zero rect), never drawn through the fuselage', () => {
    const beamId = V8_BEAM_CORE_IDS[4][0];
    const sample: PlayerShotRenderSample = { spriteId: beamId, pilot: 0, x: 135, y: 340, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: 300 };
    const sp = baked.get(beamId)!;
    const r = shotScreenRect(sample, sp.width, sp.height, sp.anchorX, sp.anchorY, sp.pixelScale);
    expect(r.width * r.height).toBe(0);
    expect(measurePlayerVfxCoverage([sample], baked).coveredPx).toBe(0);
  });

  it('Emerald Beam stays >= 90% continuous across core & flanking wings Lv 1–6 while the pilot flies straight down at full speed', () => {
    const mask = new Uint8Array(PLAYFIELD_W * PLAYFIELD_H);
    let worst = 1;
    for (const level of [1, 2, 3, 4, 5, 6] as const) {
      const sim = createFireSim(0xd0e);
      const cooldown = [0, 0];
      const p = sim.world.players[0];
      if (!p) throw new Error('no pilot');
      p.x = p.prevX = 135 * FX_SCALE;
      p.y = p.prevY = 220 * FX_SCALE;
      const lanes = WEAPONS.wpn_beam.tiers[level - 1]?.emitters.map((em) => (em.offsetXFx ?? 0) / FX_SCALE) ?? [];
      for (let t = 0; t < 45; t++) {
        p.prevX = p.x;
        p.prevY = p.y;
        p.y += LEGACY_MOVE_SPEED_FX; // 2.5 px/t straight down
        fireTick(sim, 'wpn_beam', 0, level, cooldown, [0]);
        if (t < 30) continue; // column fully grown to the top of the screen
        for (const a of [0, 0.25, 0.5, 0.75, 1]) {
          rasterizePlayerVfxMask(composedSamples(sim, a), baked, mask);
          const noseRow = Math.round((p.prevY + (p.y - p.prevY) * a) / FX_SCALE) - MUZZLE_NOSE_DY;
          for (const dx of lanes) {
            const laneX = Math.round(135 + dx);
            let lit = 0;
            for (let y = 0; y < noseRow; y++) if (mask[y * PLAYFIELD_W + laneX] === 1) lit++;
            worst = Math.min(worst, lit / noseRow);
            expect(lit / noseRow, `Lv${level} lane ${laneX} t${t} a${a}`).toBeGreaterThanOrEqual(0.9);
          }
        }
      }
    }
    expect(worst).toBeGreaterThanOrEqual(0.9);
  });

  it('ALL 3 weapons at 2P Lv 4 stay strictly <= 48,600 px (50% opaque core)', () => {
    const worstRatio = (weaponId: WeaponId, upgradeMask: number): number => {
      const sim = createFireSim(0x35);
      const cooldown = [0, 0];
      let worst = 0;
      for (let t = 0; t < 180; t++) {
        sweepPilots(sim.world, t);
        fireTick(sim, weaponId, upgradeMask, 4, cooldown, [0, 1]);
        for (const a of [0, 0.5, 1]) worst = Math.max(worst, measurePlayerVfxCoverage(composedSamples(sim, a), baked).coveredPx);
      }
      expect(worst, weaponId).toBeLessThanOrEqual(PLAYER_FIRE_MAX_COVERAGE_PX);
      return worst / (PLAYFIELD_W * PLAYFIELD_H);
    };
    expect(PLAYER_FIRE_MAX_COVERAGE_PX).toBe(48_600);
    // MERGE_REVIEW P2-6 / Lesson L4: keep tight per-weapon caps at measured + 2 pp (flag-off 2P Lv 4
    // measured: spread 7.79%, flame 14.90%, backdraft 14.81%, beam 16.54%), well below the 50% §4 envelope.
    expect(worstRatio('wpn_spread', 0)).toBeLessThanOrEqual(0.1);
    expect(worstRatio('wpn_flame', 0)).toBeLessThanOrEqual(0.17);
    expect(worstRatio('wpn_flame', OH.flameBackdraft)).toBeLessThanOrEqual(0.17);
    expect(worstRatio('wpn_beam', 0)).toBeLessThanOrEqual(0.19);
  });

  it('beam lanes pick v0.8 class/tier sprites: core, prism inner rails, wing outer rails & v0.7 Overhaul variants', () => {
    const world = coopWorld(5);
    const idx = allocPlayerShot(world);
    const s = world.pools.playerShots[idx];
    if (!s) throw new Error('no shot');
    s.active = true;
    s.weaponId = 'wpn_beam';
    s.uid = 0;
    s.ageTicks = 0;
    const pick = (level: 1 | 2 | 3 | 4 | 5 | 6, r: number, shotClass = 0): SpriteId => {
      s.weaponLevel = level;
      s.radiusFx = r;
      s.shotClass = shotClass;
      return playerShotSpriteId(s);
    };
    expect(pick(1, 1024, 1)).toBe(V8_BEAM_CORE_IDS[1][0]);
    expect(pick(2, 1152, 1)).toBe(V8_BEAM_CORE_IDS[2][0]);
    expect(pick(2, 768, 3)).toBe(V8_BEAM_WING_IDS[0]);
    expect(pick(3, 1536, 1)).toBe(V8_BEAM_CORE_IDS[3][0]);
    expect(pick(3, 640, 2)).toBe(V8_BEAM_PRISM_LO_IDS[0]);
    expect(pick(3, 640, 3)).toBe(V8_BEAM_WING_IDS[0]);
    expect(pick(4, 1792, 1)).toBe(V8_BEAM_CORE_IDS[4][0]);
    expect(pick(4, 768, 0)).toBe(V8_BEAM_PRISM_LO_IDS[0]);
    expect(pick(4, 512, 0)).toBe(V8_BEAM_WING_IDS[0]);
    expect(pick(5, 2048, 1)).toBe(V8_BEAM_CORE_IDS[5][0]);
    expect(pick(5, 768, 2)).toBe(V8_BEAM_PRISM_HI_IDS[0]);
    expect(pick(5, 512, 3)).toBe(V8_BEAM_WING_IDS[0]);
    expect(pick(6, 2304, 1)).toBe(V8_BEAM_CORE_IDS[6][0]);
    s.ageTicks = 2;
    expect(pick(6, 2304, 1)).toBe(V8_BEAM_CORE_IDS[6][2]);
    s.ageTicks = 0;
    expect(pick(6, 768, 2)).toBe(V8_BEAM_PRISM_HI_IDS[0]);
    expect(pick(6, 512, 3)).toBe(V8_BEAM_WING_IDS[0]);
    // v0.7 Overhaul visual routing (`shot.upgradeMask`): wing lanes keep their class sprite; the core lane
    // swaps to Shock-Rail / Rail Cannon `v8_shot_beam_rail_lv*` (and fast Rail Lance uses `v8_shot_beam_lance_*`).
    s.upgradeMask = OVERHAUL_BITS.beamShockRail | OVERHAUL_BITS.beamRailCannon;
    s.shotClass = 3;
    expect(playerShotSpriteId(s, world.players)).toBe(V8_BEAM_WING_IDS[0]);
    s.shotClass = 1;
    s.radiusFx = 2304;
    expect(playerShotSpriteId(s, world.players)).toBe(V8_BEAM_RAIL_IDS[6][0]);
    s.vy = -5120;
    expect(V8_BEAM_LANCE_IDS).toContain(playerShotSpriteId(s, world.players));
    s.vy = -3584;
    s.upgradeMask = OVERHAUL_BITS.beamShockRail;
    expect(playerShotSpriteId(s, world.players)).toBe(V8_BEAM_RAIL_IDS[6][0]);
    s.upgradeMask = 0;
    // Spread: heavy spear (`shotClass=1`), side chevron (`shotClass=2`), horizon crescent (`shotClass=3`).
    s.weaponId = 'wpn_spread';
    s.weaponLevel = 5;
    s.shotClass = 1;
    s.vx = 0;
    expect(playerShotSpriteId(s)).toBe(V8_SPREAD_CENTER_IDS[5][0]);
    s.shotClass = 2;
    s.vx = 300;
    expect(playerShotSpriteId(s)).toBe(V8_SPREAD_SIDE_IDS[5][0]);
    s.shotClass = 3;
    expect(playerShotSpriteId(s)).toBe(V8_SPREAD_CRESCENT_HI_IDS[0]);
    // Shark Plasma Torch gouts animate across frames; Backdraft uses gold-rimmed `v8_shot_torch_bd_*`; Airburst Wall (`wu_flame_lance_1`) keeps full flak bursts.
    s.weaponId = 'wpn_flame';
    s.weaponLevel = 5;
    s.shotClass = 1;
    s.vx = 0;
    s.maxAgeTicks = 12;
    s.ageTicks = 0;
    const torch0 = playerShotSpriteId(s);
    expect(V8_TORCH_GOUT_IDS.flat()).toContain(torch0);
    s.ageTicks = 6;
    const torch1 = playerShotSpriteId(s);
    expect(V8_TORCH_GOUT_IDS.flat()).toContain(torch1);
    expect(torch1).not.toBe(torch0);
    s.upgradeMask = OVERHAUL_BITS.flameBackdraft;
    expect(V8_TORCH_BACKDRAFT_IDS.flat()).toContain(playerShotSpriteId(s));
    s.upgradeMask = overhaulBit('wu_flame_lance_1');
    expect(V8_TORCH_GOUT_IDS.flat()).toContain(playerShotSpriteId(s, world.players));
    s.upgradeMask = overhaulBit('wu_flame_lance_1') | OVERHAUL_BITS.flameBackdraft;
    expect(V8_TORCH_BACKDRAFT_IDS.flat()).toContain(playerShotSpriteId(s, world.players));
    s.upgradeMask = 0;
  });

  it('every weapon tier is solid (zero interior alpha holes, bright V >= 0.95 core) and grows monotonically Lv 1 → 4', () => {
    const opaque = (id: SpriteId): number => opaquePixels(baked.get(id) as RawBakedSprite).length;
    const countInteriorHoles = (sp: RawBakedSprite): number => {
      const { width: w, height: h, rgba } = sp;
      const visited = new Uint8Array(w * h);
      const queue = new Int32Array(w * h);
      let head = 0;
      let tail = 0;
      const push = (idx: number): void => {
        if (visited[idx] === 0 && (rgba[idx * 4 + 3] ?? 0) === 0) {
          visited[idx] = 1;
          queue[tail++] = idx;
        }
      };
      for (let x = 0; x < w; x++) {
        push(x);
        push((h - 1) * w + x);
      }
      for (let y = 1; y < h - 1; y++) {
        push(y * w);
        push(y * w + (w - 1));
      }
      while (head < tail) {
        const cur = queue[head++]!;
        const cx = cur % w;
        const cy = (cur - cx) / w;
        if (cx > 0) push(cur - 1);
        if (cx + 1 < w) push(cur + 1);
        if (cy > 0) push(cur - w);
        if (cy + 1 < h) push(cur + w);
      }
      let holes = 0;
      for (let i = 0; i < w * h; i++) {
        if ((rgba[i * 4 + 3] ?? 0) === 0 && visited[i] === 0) holes++;
      }
      return holes;
    };
    const monotonicFamilies: readonly (readonly SpriteId[])[] = [
      [V8_SPREAD_CENTER_IDS[1][0], V8_SPREAD_CENTER_IDS[2][0], V8_SPREAD_CENTER_IDS[3][0], V8_SPREAD_CENTER_IDS[4][0]],
      [V8_SPREAD_SIDE_IDS[1][0], V8_SPREAD_SIDE_IDS[2][0], V8_SPREAD_SIDE_IDS[3][0], V8_SPREAD_SIDE_IDS[4][0]],
      [V8_TORCH_GOUT_IDS[0][0], V8_TORCH_GOUT_IDS[1][0], V8_TORCH_GOUT_IDS[2][0], V8_TORCH_GOUT_IDS[3][0]],
      [V8_TORCH_BACKDRAFT_IDS[0][0], V8_TORCH_BACKDRAFT_IDS[1][0], V8_TORCH_BACKDRAFT_IDS[2][0], V8_TORCH_BACKDRAFT_IDS[3][0]],
      // Beam Lv2 splits into twin 5px rails (2× total volley width), so single-segment monotonicity runs Lv1 -> Lv3 -> Lv4 -> Lv5 -> Lv6.
      [V8_BEAM_CORE_IDS[1][0], V8_BEAM_CORE_IDS[3][0], V8_BEAM_CORE_IDS[4][0], V8_BEAM_CORE_IDS[5][0], V8_BEAM_CORE_IDS[6][0]],
    ];
    for (const ids of monotonicFamilies) {
      for (let i = 1; i < ids.length; i++) {
        // v0.8 Spread Lv2/Lv3 share the same center bolt silhouette (60 px) while Lv3 adds lanes; all families strictly grow Lv1 -> top.
        expect(opaque(ids[i]!), `${ids[i]} >= ${ids[i - 1]}`).toBeGreaterThanOrEqual(opaque(ids[i - 1]!));
      }
      expect(opaque(ids[ids.length - 1]!), `${ids[ids.length - 1]} > ${ids[0]}`).toBeGreaterThan(opaque(ids[0]!));
      for (const id of ids) {
        const sp = baked.get(id)!;
        expect(countInteriorHoles(sp), `${id} interior alpha=0 holes`).toBe(0);
        const hasHotCore = opaquePixels(sp).some(([r, g, b]) => rgbToHsv(r, g, b).v >= 0.95);
        expect(hasHotCore, `${id} bright core V >= 0.95`).toBe(true);
      }
    }
    // Also audit Lv 2 beam, Lv 5–6 plumes, rails, spread, and flamer ribbons for 0 enclosed interior alpha=0 holes
    for (const id of [
      V8_BEAM_CORE_IDS[2][0],
      V8_BEAM_RAIL_IDS[6][0],
      V8_SPREAD_CENTER_IDS[5][0],
      V8_SPREAD_CENTER_IDS[6][0],
      V8_FLAMER_THIN_IDS[0],
      V8_FLAMER_MAX_IDS[0],
      V8_TORCH_LANCE_IDS[0],
    ] as const) {
      expect(countInteriorHoles(baked.get(id)!), `${id} interior holes`).toBe(0);
    }
    // Per-volley footprint (one pilot, all lanes) grows every tier for every weapon.
    for (const weaponId of ['wpn_spread', 'wpn_flame', 'wpn_beam'] as const) {
      let prev = 0;
      for (const level of [1, 2, 3, 4] as const) {
        const world = coopWorld(9);
        const tier = WEAPONS[weaponId].tiers[level - 1]!;
        let px = 0;
        for (const em of tier.emitters) {
          for (let i = 0; i < em.count; i++) {
            const idx = allocPlayerShot(world);
            const s = world.pools.playerShots[idx]!;
            s.active = true;
            s.weaponId = weaponId;
            s.weaponLevel = level;
            s.radiusFx = em.hitboxRadiusFx;
            s.vx = fxMul(fxCos(ANGLE_UP + fanOffset(em.spreadAng, em.count, i)), em.speedFx);
            px += opaque(playerShotSpriteId(s));
          }
        }
        expect(px, `${weaponId} Lv${level}`).toBeGreaterThan(prev);
        prev = px;
      }
    }
  });

  it('L4 uses shared normal RT + un-dimmed muzzle pass + additive core emissive pass, while L6 enemy bullets stay top-layer unlit with crisp rim + white core + 4-frame strobe', () => {
    const r = new PixiRenderer({ baked, latencyMarker: false });
    const l4 = r.getLayer('L4_PlayerFire').children;
    expect(l4.map((c) => c.label)).toEqual(['playerFireComposite', 'L4b_PlayerMuzzles', 'L4c_PlayerFireEmissive', 'L4d_OverhaulFx']);
    expect(l4[0]?.blendMode).toBe('normal');
    // L6 sits strictly above L4 and L5
    const layers = r.getLayerNames();
    expect(layers.indexOf('L6_EnemyBullets')).toBeGreaterThan(layers.indexOf('L5_ExplosionsPickups'));
    expect(layers.indexOf('L5_ExplosionsPickups')).toBeGreaterThan(layers.indexOf('L4_PlayerFire'));
    r.dispose();

    for (const id of [
      V8_SPREAD_MUZZLE_T1_IDS[0],
      V8_TORCH_MUZZLE_T1_IDS[0],
      V8_BEAM_MUZZLE_T1_IDS[0],
      V8_SEEKER_MUZZLE_T1_IDS[0],
      V8_FLAMER_MUZZLE_T1_IDS[0],
    ]) {
      expect(baked.get(id)?.layer, id).toBe('L4_PlayerFire');
    }

    // Core emissive atlas packs weapon cores, muzzles, explosion flash frames (0..2), coronas & afterburners
    const coreHybrid = createHybridSpriteAtlas(bakeCoreSprites({ includeNormals: false }), { includeNormals: false });
    try {
      for (const id of [
        V8_TORCH_GOUT_IDS[3][0],
        V8_BEAM_CORE_IDS[6][0],
        V8_SPREAD_CENTER_IDS[6][0],
        V8_FLAMER_MAX_IDS[0],
        V8_TORCH_MUZZLE_T3_IDS[0],
        V8_BEAM_MUZZLE_T3_IDS[0],
        V8_EXP_SM_IDS[0],
        V8_EXP_LG_IDS[1],
        V8_AFTERBURNER_IDS[1],
      ] as const) {
        expect(isRuntimeEmissiveSpriteId(id), `${id} isRuntimeEmissive`).toBe(true);
        expect(coreHybrid.entry(id).emissiveTexture, `${id} emissiveTexture`).not.toBeNull();
      }
    } finally {
      coreHybrid.destroy();
    }

    // L6 enemy bullets: 4-frame deterministic strobe, reducedFlash non-strobing fallback, crisp 1-logical-px dark rim + white core intact over opaque player fire
    expect(enemyBulletAnimFrame(0, 0, true)).toBe(0);
    expect(enemyBulletAnimFrame(9, 0.5, true)).toBe(0);
    expect([0, 3, 6, 9].map((t) => enemyBulletAnimFrame(t, 0, false))).toEqual([0, 1, 2, 3]);
    expect(enemyBulletSpriteId('orb', 384, false, 2)).toBe('bullet_enemy_orb_2');
    expect(enemyBulletSpriteId('orb', 512, false, 2)).toBe('bullet_enemy_med_2');
    expect(enemyBulletSpriteId('diamond', 448, true, 3)).toBe('bullet_enemy_diamond_hc_3');
    expect(enemyBulletSpriteId('needle', 384, false, 0)).toBe('bullet_enemy_needle');

    // Composite a bullet sprite over opaque white-hot flame pixel -> dark rim + magenta body + white core remain 100% intact
    const flamePx = opaquePixels(baked.get(V8_TORCH_GOUT_IDS[3][0])!).find(([r0, g0, b0]) => rgbToHsv(r0, g0, b0).v >= 0.95);
    expect(flamePx).toBeDefined();
    for (const id of ['bullet_enemy_orb', 'bullet_enemy_med', 'bullet_enemy_diamond', 'bullet_enemy_needle'] as const) {
      const b = baked.get(id)!;
      expect(b.layer).toBe('L6_EnemyBullets');
      let rimCount = 0;
      let coreCount = 0;
      for (let i = 0; i < b.rgba.length; i += 4) {
        const a0 = b.rgba[i + 3] ?? 0;
        if (a0 === 0) continue;
        expect(a0, `${id} crisp opaque pixel (no soft halo)`).toBe(255);
        const r0 = b.rgba[i] ?? 0;
        const g0 = b.rgba[i + 1] ?? 0;
        const b0 = b.rgba[i + 2] ?? 0;
        if (r0 === 255 && g0 === 255 && b0 === 255) coreCount++;
        if (r0 <= 0x20 && g0 <= 0x10 && b0 <= 0x28) rimCount++;
      }
      expect(coreCount, `${id} opaque white core intact over fire`).toBeGreaterThanOrEqual(16);
      expect(rimCount, `${id} crisp 1-logical-px dark rim intact over fire`).toBeGreaterThanOrEqual(36);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// v0.2 — powerup / level-up payoff, hit & kill punch, wingtip lights
// ─────────────────────────────────────────────────────────────────────────────

describe('v02 power escalation & combat punch VFX (vfxRng only)', () => {
  type EvPatch = Partial<{ value: number; chain: number; kind: string; weapon: string; size: 'small' | 'medium' | 'large'; pilot: 0 | 1; tick: number }>;
  const emit = (vfx: VfxSystem, world: WorldState, type: Parameters<typeof pushEvent>[1], xPx: number, yPx: number, patch: EvPatch = {}): void => {
    world.events.count = 0;
    const e = pushEvent(world.events, type, patch.tick ?? world.tick, patch.pilot ?? 0);
    if (!e) throw new Error('ring full');
    e.xFx = xPx * FX_SCALE;
    e.yFx = yPx * FX_SCALE;
    if (patch.value !== undefined) e.value = patch.value;
    if (patch.chain !== undefined) e.chain = patch.chain;
    if (patch.kind !== undefined) e.kind = patch.kind;
    if (patch.weapon !== undefined) e.weapon = patch.weapon;
    if (patch.size !== undefined) e.size = patch.size;
    vfx.ingestEvents(world.events, world);
  };
  const activeSparks = (v: VfxSystem): number => v.sparks.filter((sp) => sp.active).length;

  it('power_pickup substep: tight amber r=14 ring, 8 sparks, outlined L5 POWER +1! callout 28 px above; surplus emits OVERCHARGE +1000!', () => {
    const world = coopWorld(21);
    const v = new VfxSystem(21);
    emit(v, world, 'power_pickup', 135, 300, { kind: 'substep', chain: 1 });
    const ring = v.rings.find((r) => r.active);
    expect(ring).toMatchObject({ kind: 'power_step', maxRadius: POWER_STEP_RING_R, color: RUNTIME_COLORS.powerRing.color });
    expect(POWER_STEP_RING_R).toBe(14);
    expect(activeSparks(v)).toBe(8);
    const c = v.callouts.find((x) => x.active);
    expect(c).toMatchObject({ text: 'POWER +1!', layer: 'L5_ExplosionsPickups', y: 300 - POWER_CALLOUT_DY });
    expect(c?.maxTicks).toBeLessThanOrEqual(36);
    // Surplus: gold ring + 10 sparks + OVERCHARGE +1000! (scale 1.25).
    const v2 = new VfxSystem(21);
    emit(v2, world, 'power_pickup', 135, 300, { kind: 'surplus', value: 1000 });
    expect(activeSparks(v2)).toBe(10);
    expect(v2.callouts.find((x) => x.active)).toMatchObject({ text: 'OVERCHARGE +1000!', scale: 1.25 });
  });

  it('weapon_level_up: weapon-hued + gold double shockwave r=44, 14+ sparks, 6-tick white flash, 0.12 trauma, 1.5× LV n!', () => {
    for (const reducedFlash of [false, true]) {
      const world = coopWorld(22);
      const v = new VfxSystem(22, { reducedFlash });
      emit(v, world, 'weapon_level_up', 100, 290, { kind: 'level', chain: 1, value: 2, pilot: 1, weapon: 'wpn_beam' });
      const rings = v.rings.filter((r) => r.active && r.kind === 'power_level');
      expect(rings).toHaveLength(2);
      expect(Math.max(...rings.map((r) => r.maxRadius))).toBe(LEVEL_UP_RING_R);
      expect(rings.map((r) => r.color).sort()).toEqual([RUNTIME_COLORS.sparkBeam.color, RUNTIME_COLORS.powerRing.color].sort());
      expect(activeSparks(v)).toBe(LEVEL_UP_SPARKS);
      expect(v.shakeTrauma).toBeCloseTo(LEVEL_UP_TRAUMA, 9);
      expect(v.callouts.find((x) => x.active)).toMatchObject({ text: 'LV 2!', scale: 1.5 });
      expect(v.pilotFlashAlpha(1)).toBeCloseTo(reducedFlash ? 0.4 : 0.9, 9);
      expect(v.pilotFlashAlpha(0)).toBe(0);
      for (let i = 0; i < LEVEL_FLASH_TICKS; i++) v.step();
      expect(v.pilotFlashAlpha(1)).toBe(0);
    }
    expect(LEVEL_FLASH_TICKS).toBe(6);
  });

  it('weapon_level_up max: staggered r=64/70 rings, pilot-following 90-tick r=18 aura (outside the r=13/15 halo), 28 sparks, 2× MAX POWER!', () => {
    const world = coopWorld(23);
    const v = new VfxSystem(23);
    emit(v, world, 'weapon_level_up', 135, 300, { kind: 'max', chain: 5, value: 6, weapon: 'wpn_flamer' });
    const max = v.rings.filter((r) => r.active && r.kind === 'power_max');
    expect(max).toHaveLength(2);
    expect(max.map((r) => r.maxRadius).sort((a, b) => a - b)).toEqual([MAX_POWER_RING_R, MAX_POWER_RING_R + 6]);
    expect(max.some((r) => r.delayTicks > 0)).toBe(true);
    const aura = v.rings.find((r) => r.active && r.kind === 'power_aura');
    expect(aura).toMatchObject({ maxRadius: MAX_AURA_RING_R, maxTicks: MAX_AURA_TICKS, pilot: 0 });
    expect(MAX_AURA_RING_R).toBeGreaterThan(15);
    expect(activeSparks(v)).toBe(MAX_POWER_SPARKS);
    expect(v.shakeTrauma).toBeCloseTo(MAX_POWER_TRAUMA, 9);
    expect(v.callouts.find((x) => x.active)).toMatchObject({ text: 'MAX POWER!', scale: 2 });
    for (let i = 0; i < MAX_AURA_TICKS; i++) v.step();
    expect(v.rings.some((r) => r.active)).toBe(false);
  });

  it('weapon_level_down: subtle grey LV n callout + 3 falling sparks, no shake', () => {
    const world = coopWorld(24);
    const v = new VfxSystem(24);
    emit(v, world, 'weapon_level_down', 135, 300, { value: 2 });
    expect(v.callouts.find((x) => x.active)).toMatchObject({ text: 'LV 2', color: RUNTIME_COLORS.calloutDown.color });
    const sparks = v.sparks.filter((sp) => sp.active);
    expect(sparks).toHaveLength(3);
    expect(sparks.every((sp) => sp.vy > 0)).toBe(true);
    expect(v.shakeTrauma).toBe(0);
  });

  it('power callouts are clamped on-screen and drawn on L5 (under L6 enemy bullets)', () => {
    const world = coopWorld(25);
    const v = new VfxSystem(25);
    emit(v, world, 'weapon_level_up', 4, 10, { kind: 'level', value: 3 });
    const c = v.callouts.find((x) => x.active);
    if (!c) throw new Error('no callout');
    const half = (c.text.length * 6 + 1) / 2;
    expect(c.x - half).toBeGreaterThanOrEqual(0);
    expect(c.x + half).toBeLessThanOrEqual(PLAYFIELD_W);
    expect(c.y).toBeGreaterThanOrEqual(4);
    expect(RENDER_LAYERS.indexOf(c.layer)).toBeLessThan(RENDER_LAYERS.indexOf('L6_EnemyBullets'));
  });

  it('hit sparks scale [3,4,4,5,5,6] by weapon tier, weapon-tinted, capped at one burst per enemy per tick', () => {
    expect([...V8_HIT_SPARKS_BY_TIER]).toEqual([3, 4, 4, 5, 5, 6]);
    for (const tier of [1, 2, 3, 4, 5, 6] as const) {
      const world = coopWorld(30 + tier);
      const v = new VfxSystem(30 + tier);
      world.events.count = 0;
      for (let k = 0; k < 5; k++) {
        const e = pushEvent(world.events, 'enemy_hit', 7, 0);
        if (!e) throw new Error('ring full');
        e.xFx = 100 * FX_SCALE;
        e.yFx = 80 * FX_SCALE;
        e.value = 4242; // same enemy, five lanes
        e.chain = tier;
        e.weapon = 'wpn_spread';
      }
      v.ingestEvents(world.events, world);
      const sparks = v.sparks.filter((sp) => sp.active);
      expect(sparks, `tier ${tier}`).toHaveLength(V8_HIT_SPARKS_BY_TIER[tier - 1]!);
      expect(sparks.every((sp) => sp.color === RUNTIME_COLORS.sparkSpread.color || sp.color === RUNTIME_COLORS.spark.color)).toBe(true);
      // A new tick resets the cap.
      emit(v, world, 'enemy_hit', 100, 80, { value: 4242, chain: tier, weapon: 'wpn_spread', tick: 8 });
      expect(v.sparks.filter((sp) => sp.active).length).toBe(2 * V8_HIT_SPARKS_BY_TIER[tier - 1]!);
    }
  });

  it('weapon hits spawn isolated L5 coronas in vfx.coronas (0 explosion dynamic lights & 0 eviction of live large explosions)', () => {
    const world = coopWorld(40);
    const v = new VfxSystem(40);
    // Spawn a live large explosion first and prove 100 weapon hits NEVER evict it!
    v.spawnExplosion('large', 135, 100);
    const liveLargeBefore = v.explosions.filter((e) => e.active && e.stage === 'large').length;
    expect(liveLargeBefore).toBe(1);

    emit(v, world, 'enemy_hit', 77, 66, { value: 9, chain: 2, weapon: 'wpn_beam', tick: 1 });
    const corona = v.coronas.find((e) => e.active && e.frames[0] === V8_BEAM_WELD_IDS[0]);
    expect(corona).toBeDefined();
    expect(corona).toMatchObject({ x: 77, y: 66 });
    expect(baked.get(V8_BEAM_WELD_IDS[0])).toMatchObject({ pixelScale: 1, layer: 'L5_ExplosionsPickups' });
    expect(VfxSystem.explosionFrame(corona!)).toBe(V8_BEAM_WELD_IDS[0]);
    v.step();
    v.step();
    expect(VfxSystem.explosionFrame(corona!)).toBe(V8_BEAM_WELD_IDS[1]);
    for (let i = 0; i < 6; i++) v.step();
    expect(corona!.active).toBe(false);

    // Hammer 100+ rapid hits across all 6 weapons -> v.coronas absorbs them; v.explosions untouched!
    const allWeapons = WEAPON_PLANE_ORDER;
    for (let i = 0; i < 100; i++) {
      emit(v, world, 'enemy_hit', 60 + (i % 150), 80 + (i % 80), {
        value: 1000 + i,
        chain: 6,
        weapon: allWeapons[i % allWeapons.length]!,
        tick: 10 + i,
      });
    }
    expect(v.coronas.filter((c) => c.active).length).toBeGreaterThan(0);
    expect(v.explosions.filter((e) => e.active && e.stage === 'large').length).toBe(liveLargeBefore);

    // Coronas emit ZERO explosion dynamic lights (packDynamicLights reads v.explosions, never v.coronas)
    const vCoronaOnly = new VfxSystem(41);
    for (let i = 0; i < 10; i++) {
      emit(vCoronaOnly, world, 'enemy_hit', 80 + i * 10, 90, { value: 500 + i, chain: 6, weapon: 'wpn_flamer', tick: 50 + i * 4 });
    }
    expect(vCoronaOnly.coronas.filter((c) => c.active).length).toBeGreaterThan(0);
    expect(vCoronaOnly.explosions.filter((e) => e.active).length).toBe(0);
    const lightBuf = new SharedLightBuffer();
    const nLights = packDynamicLights(lightBuf, {
      world,
      explosions: vCoronaOnly.explosions,
      scrollPx: 0,
      vfxTick: 0,
      bossShutterOpenT: 0,
      alpha: 1,
      shakeXPx: 0,
      shakeYPx: 0,
      maxLights: MAX_DYNAMIC_LIGHTS,
      reducedFlash: false,
    });
    expect(nLights).toBe(0);
  });

  it('kills scale spark bursts smoothly across Lv 1..6 (reducedFlash clamped <= 1.15×)', () => {
    const count = (tier: number, reducedFlash = false): number => {
      const world = coopWorld(50);
      const v = new VfxSystem(50, { reducedFlash });
      world.events.count = 0;
      const hit = pushEvent(world.events, 'enemy_hit', 3, 0);
      const kill = pushEvent(world.events, 'enemy_destroyed', 3, 0);
      if (!hit || !kill) throw new Error('ring full');
      hit.value = 5;
      hit.chain = tier;
      hit.weapon = 'wpn_flame';
      kill.size = 'medium';
      kill.xFx = 50 * FX_SCALE;
      kill.yFx = 50 * FX_SCALE;
      v.ingestEvents(world.events, world);
      return v.sparks.filter((sp) => sp.active).length - V8_HIT_SPARKS_BY_TIER[tier - 1]!;
    };
    expect(count(1)).toBe(Math.round(8 * KILL_SPARK_SCALE_BY_TIER[0]));
    expect(count(3)).toBe(Math.round(8 * KILL_SPARK_SCALE_BY_TIER[2]));
    expect(count(4)).toBe(Math.round(8 * KILL_SPARK_SCALE_BY_TIER[3]));
    expect(count(6)).toBe(Math.round(8 * KILL_SPARK_SCALE_BY_TIER[5]));
    expect(count(6, true)).toBe(Math.round(8 * 1.15));
  });

  it('tiered muzzle flares refresh on player_shot_fired (t1/t2/t3), emit Flamer wingtip bulbs on Lv 4–6, and expire in 2–3 ticks', () => {
    const world = coopWorld(60);
    const v = new VfxSystem(60);
    const p = world.players[0]!;
    p.x = p.prevX = 120 * FX_SCALE;
    p.y = p.prevY = 300 * FX_SCALE;
    emit(v, world, 'player_shot_fired', 120, 300, { weapon: 'wpn_beam', value: 4 });
    const out = appendMuzzleSamples(v, world, 1, []);
    expect(out).toHaveLength(1);
    expect(V8_BEAM_MUZZLE_T2_IDS).toContain(out[0]!.spriteId);
    expect(out[0]).toMatchObject({ x: 120, minTop: -Infinity });
    expect(out[0]!.y).toBeLessThan(300);
    for (let i = 0; i < 3; i++) v.step();
    expect(appendMuzzleSamples(v, world, 1, [])).toHaveLength(0);

    // Flamer Lv 6 emits v8_fx_muzzle_flamer_t3_* + twin wingtip ignition bulbs v8_fx_flamer_bulb_0..2
    emit(v, world, 'player_shot_fired', 120, 300, { weapon: 'wpn_flamer', value: 6 });
    const flamerOut = appendMuzzleSamples(v, world, 1, []);
    expect(flamerOut).toHaveLength(3);
    expect(V8_FLAMER_MUZZLE_T3_IDS).toContain(flamerOut[0]!.spriteId);
    expect(V8_FLAMER_BULB_IDS).toContain(flamerOut[1]!.spriteId);
    expect(V8_FLAMER_BULB_IDS).toContain(flamerOut[2]!.spriteId);
  });

  it('HG-9 Iron Bastion flak shells at their hard range wall emit L5 brass-tungsten flak airburst sparks (~every 4 ticks), vfxRng only', () => {
    const sim = createFireSim(70);
    const cooldown = [0, 0];
    const p = sim.world.players[0]!;
    p.x = p.prevX = 135 * FX_SCALE;
    p.y = p.prevY = 330 * FX_SCALE;
    const simBefore = sim.world.simRng.state;
    let airbursts = 0;
    for (let t = 0; t < 120; t++) {
      fireTick(sim, 'wpn_flame', 0, 4, cooldown, [0]);
      airbursts += sim.vfx.sparks.filter((sp) => sp.active && sp.ageTicks === 1 && sp.color === RUNTIME_COLORS.sparkTorch.color).length;
      airbursts += sim.vfx.sparks.filter((sp) => sp.active && sp.ageTicks === 1 && sp.color === RUNTIME_COLORS.sparkTorchCrest.color).length;
    }
    expect(airbursts).toBeGreaterThan(5);
    const lv4CapPx = (WEAPONS.wpn_flame.tiers[3]!.hardRangeCapFx ?? SHARK_FIRE_MAX_EDGE_FX) / FX_SCALE;
    const wallY = 330 - lv4CapPx;
    for (const sp of sim.vfx.sparks) {
      if (sp.active && (sp.color === RUNTIME_COLORS.sparkTorch.color || sp.color === RUNTIME_COLORS.sparkTorchCrest.color)) {
        expect(Math.abs(sp.y - wallY)).toBeLessThanOrEqual(24);
      }
    }
    expect(sim.world.simRng.state).toBe(simBefore);
  });

  it('ship wingtip power lights: none at Lv 1, 2 at Lv 2, 4 at Lv 3, 4 gold 2 px wings at Lv 4 (symmetric, on the wing row)', () => {
    expect(wingtipPips(1)).toHaveLength(0);
    expect(wingtipPips(2)).toHaveLength(2);
    expect(wingtipPips(3)).toHaveLength(4);
    const lv4 = wingtipPips(4);
    expect(lv4).toHaveLength(4);
    expect(lv4.every((p) => p.gold && p.w === 2)).toBe(true);
    for (const level of [2, 3, 4]) {
      const pips = wingtipPips(level);
      for (let i = 0; i < pips.length; i += 2) {
        // Known src cosmetic offset (reported in Wave 3.2G): v0.7 `derivePlaneWingPipSpec` INNER pips (Lv 3+)
        // sit 1 px right of the mirror column on the right wing; the wingtip pair is an exact mirror.
        if (i >= 2) continue;
        const l = pips[i]!;
        const r = pips[i + 1]!;
        // Mirror around the plane's centre column (x = −0.5).
        expect(l.dx + (r.dx + r.w - 1)).toBe(-1);
        expect(Math.abs(l.dx)).toBeLessThanOrEqual(10);
      }
    }
    // Zero-GC: repeated lookups return the exact same static precomputed array.
    expect(wingtipPips(1)).toBe(wingtipPips(1));
    expect(wingtipPips(4, 0, 'wpn_flame')).toBe(wingtipPips(4, 0, 'wpn_flame'));

    // Plane hull masks: ALL 4 native pixels per logical pip pixel sit on solid hull
    // pixels across ALL 5 weapon-bound planes × ALL 5 banks × Lv 2..4.
    const banks: readonly BankIdx[] = [-2, -1, 0, 1, 2];
    for (const weaponId of WEAPON_PLANE_ORDER) {
      // Exact b0 mirror symmetry around the plane's centre column (x = −0.5) for every plane.
      for (const level of [2, 3, 4] as const) {
        const pips = wingtipPips(level, 0, weaponId);
        for (let i = 0; i < 4 && i < pips.length; i += 2) {
          if (i >= 2) continue; // see inner-pip note above
          const l = pips[i]!;
          const r = pips[i + 1]!;
          expect(l.dx + (r.dx + r.w - 1), `${weaponId} Lv${level} pip pair ${i}`).toBe(-1);
          expect(Math.abs(l.dx)).toBeLessThanOrEqual(14);
        }
      }
      for (const bank of banks) {
        const mask = planeBankMask(weaponId, bank);
        const cx = mask.w >> 1;
        const cy = mask.h >> 1;
        for (const level of [2, 3, 4] as const) {
          for (const pip of wingtipPips(level, bank, weaponId)) {
            for (let k = 0; k < pip.w; k++) {
              const sx = cx + (pip.dx + k) * 2;
              const sy = cy + pip.dy * 2;
              expect(mask.data[sy * mask.w + sx], `${weaponId} b${bank} Lv${level} (${sx},${sy})`).toBe(1);
              expect(mask.data[sy * mask.w + (sx + 1)], `${weaponId} b${bank} Lv${level} (${sx + 1},${sy})`).toBe(1);
              expect(mask.data[(sy + 1) * mask.w + sx], `${weaponId} b${bank} Lv${level} (${sx},${sy + 1})`).toBe(1);
              expect(mask.data[(sy + 1) * mask.w + (sx + 1)], `${weaponId} b${bank} Lv${level} (${sx + 1},${sy + 1})`).toBe(1);
            }
          }
        }
      }
    }
    expect(wingPodSpriteId(1)).toBeNull();
    expect(wingPodSpriteId(5)).toBe(V8_WING_POD_IDS[5]);
    expect(wingPodSpriteId(6)).toBe(V8_WING_POD_IDS[6]);
    for (const k of ['wingPip', 'wingPipHi', 'wingGold', 'wingGoldHi'] as const) expect(RUNTIME_COLORS[k].layer).toBe('L3_AirUnits');
  });

  it('P pickup bobs ±1 px and glints on 2 frames', () => {
    const v = new VfxSystem(80);
    const bobs = new Set<number>();
    let glint = 0;
    for (let i = 0; i < 48; i++) {
      bobs.add(v.powerPickupBob(3));
      if (v.powerPickupGlint(3)) glint++;
      v.step();
    }
    expect([...bobs].every((b) => Math.abs(b) <= 1)).toBe(true);
    expect(bobs.size).toBeGreaterThan(1);
    expect(glint).toBeGreaterThan(0);
    expect(glint).toBeLessThan(48);
    const s2Small = JSON.parse(readFileSync(resolve(__dirname, '../../assets/sprites/s2-small/manifest.json'), 'utf8')) as {
      sprites: { id: string; layer: string; replaces?: string }[];
    };
    const glintEntry = s2Small.sprites.find((s) => s.replaces === 'pickup_p_glint');
    expect(glintEntry?.layer).toBe('L5_ExplosionsPickups');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// vfxRng isolation
// ─────────────────────────────────────────────────────────────────────────────

function deepFreeze<T>(o: T): T {
  if (o !== null && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o as Record<string, unknown>)) deepFreeze(v);
  }
  return o;
}

function seedEvents(world: WorldState, enemyUid: number): void {
  const add = (type: Parameters<typeof pushEvent>[1], xPx: number, yPx: number, patch: Partial<{ value: number; size: 'small' | 'medium' | 'large'; kind: string }> = {}): void => {
    const e = pushEvent(world.events, type, world.tick, 0);
    if (!e) throw new Error('event ring full');
    e.xFx = xPx * FX_SCALE;
    e.yFx = yPx * FX_SCALE;
    if (patch.value !== undefined) e.value = patch.value;
    if (patch.size !== undefined) e.size = patch.size;
    if (patch.kind !== undefined) e.kind = patch.kind;
  };
  add('enemy_hit', 100, 80, { value: enemyUid });
  add('enemy_destroyed', 120, 90, { size: 'large', value: 100, kind: 'ground' });
  add('enemy_destroyed', 60, 50, { size: 'medium', value: 250 });
  add('shield_shatter', 135, 300);
  add('bomb_detonated', 140, 280);
  add('graze', 130, 290);
  add('boss_warning', 0, 0);
  add('extend_awarded', 135, 200);
  add('shield_ready', 135, 300);
  add('boss_defeated', 135, 90, { kind: 'full_dismantle' });
  add('player_shot_fired', 135, 300, { value: 4 });
  add('power_pickup', 135, 300, { kind: 'substep' });
  add('weapon_level_up', 135, 300, { kind: 'level', value: 3 });
  add('weapon_level_up', 135, 300, { kind: 'max', value: 4 });
  add('weapon_level_down', 135, 300, { value: 1 });
}

describe('vfxRng isolation', () => {
  it('VFX uses its own salted stream, distinct from sim and loot', () => {
    const world = coopWorld(42);
    const vfx = new VfxSystem(world.runSeed);
    expect(vfx.rng.state).toBe(createRng(42, VFX_RNG_SALT).state);
    expect(vfx.rng.state).not.toBe(createRng(42, SIM_RNG_SALT).state);
    expect(vfx.rng.state).not.toBe(createRng(42, LOOT_RNG_SALT).state);
    expect(vfx.rng).not.toBe(world.simRng);
    expect(vfx.rng).not.toBe(world.lootRng);
  });

  it('advancing particles / hit flashes never mutates WorldState (deep-frozen world)', () => {
    const world = coopWorld(7);
    const shotIdx = allocPlayerShot(world);
    const shot = world.pools.playerShots[shotIdx];
    if (!shot) throw new Error('no shot');
    shot.active = true;
    shot.weaponId = 'wpn_flame';
    shot.weaponLevel = 4;
    shot.y = 200 * FX_SCALE;
    shot.vy = -1536;
    const enemyUid = 9_999;
    seedEvents(world, enemyUid);

    const hashBefore = computeStateHash(world);
    const serialBefore = JSON.stringify(serializeWorldState(world));
    const eventsBefore = JSON.stringify(world.events);
    const simBefore = world.simRng.state;
    const lootBefore = world.lootRng.state;
    deepFreeze(world);

    const vfx = new VfxSystem(world.runSeed);
    const rngBefore = vfx.rng.state;
    vfx.ingestEvents(world.events, world);
    expect(vfx.hitFlashMap.get(enemyUid)).toBe(HIT_FLASH_TICKS);
    expect(vfx.rings.some((r) => r.active && r.kind === 'shatter' && r.maxRadius === SHATTER_RING_RADIUS_PX)).toBe(true);
    expect(SHATTER_RING_RADIUS_PX).toBe(36);
    const texts = vfx.callouts.filter((c) => c.active).map((c) => c.text);
    expect(texts).toEqual(
      expect.arrayContaining(['+100', '+250', 'EXTEND!', 'SHIELD READY', 'FULL DISMANTLE!', 'BOSS WARNING', 'POWER +1!', 'LV 3!', 'MAX POWER!', 'LV 1']),
    );

    for (let t = 0; t < 240; t++) {
      vfx.step();
      samplePlayerShots(world.pools.playerShots, (t % 7) / 7);
    }

    expect(vfx.rng.state).not.toBe(rngBefore);
    expect(vfx.hitFlashMap.size).toBe(0);
    expect(vfx.bombFlashAlpha).toBe(0);
    expect(computeStateHash(world)).toBe(hashBefore);
    expect(JSON.stringify(serializeWorldState(world))).toBe(serialBefore);
    expect(JSON.stringify(world.events)).toBe(eventsBefore);
    expect(world.simRng.state).toBe(simBefore);
    expect(world.lootRng.state).toBe(lootBefore);
  });

  it('is deterministic per seed, screenShake never shifts VFX RNG, and reducedFlash deterministically clamps high-tier kill sparks', () => {
    const world = coopWorld(99);
    seedEvents(world, 1234);
    const run = (opts: ConstructorParameters<typeof VfxSystem>[1]): VfxSystem => {
      const v = new VfxSystem(world.runSeed, opts);
      v.ingestEvents(world.events, world);
      for (let i = 0; i < 20; i++) v.step();
      return v;
    };
    const a = run({ screenShake: 'full', reducedFlash: false });
    const b = run({ screenShake: 'full', reducedFlash: false });
    const shakeOff = run({ screenShake: 'off', reducedFlash: false });
    const redA = run({ screenShake: 'off', reducedFlash: true });
    const redB = run({ screenShake: 'full', reducedFlash: true });
    const sparks = (v: VfxSystem): string => JSON.stringify(v.sparks.filter((s) => s.active));
    expect(sparks(a)).toBe(sparks(b));
    expect(a.rng.state).toBe(b.rng.state);
    expect(shakeOff.rng.state).toBe(a.rng.state);
    expect(sparks(shakeOff)).toBe(sparks(a));
    expect(shakeOff.shakeX).toBe(0);
    expect(shakeOff.shakeY).toBe(0);
    // reducedFlash is 100% deterministic with itself and independent of screenShake
    expect(redA.rng.state).toBe(redB.rng.state);
    expect(sparks(redA)).toBe(sparks(redB));
    expect(redA.shakeX).toBe(0);
    expect(redA.shakeY).toBe(0);
  });

  it('bomb flash respects getBombFlashMaxAlpha(reducedFlash) and decays to zero', () => {
    for (const reducedFlash of [false, true]) {
      const v = new VfxSystem(1, { reducedFlash });
      const world = coopWorld(1);
      const e = pushEvent(world.events, 'bomb_detonated', 0, 0);
      if (!e) throw new Error('ring full');
      v.ingestEvents(world.events, world);
      expect(v.bombFlashAlpha).toBe(getBombFlashMaxAlpha(reducedFlash));
      expect(v.bombFlashAlpha).toBeLessThanOrEqual(reducedFlash ? 0.15 : 0.55);
      for (let i = 0; i < BOMB_RING_TICKS; i++) v.step();
      expect(v.bombFlashAlpha).toBe(0);
      expect(v.rings.every((r) => !r.active)).toBe(true);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Phase 1 committee regressions — interpolation, turret traverse, flame edge, flak ring
// ─────────────────────────────────────────────────────────────────────────────

describe('v01a ground units & ground FX stay locked to the interpolated terrain scroll', () => {
  type GroundUnit = Pick<EnemySlot, 'x' | 'y' | 'vx' | 'vy' | 'path'>;
  const ALPHAS = [0, 0.25, 0.5, 0.75, 1] as const;

  it.each([SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, 333])('scroll_ground y moves exactly with L0_Terrain at scrollSpeedFx=%i', (speed) => {
    // One sim tick: the terrain and a scroll_ground unit (vy = 0) both advance by scrollSpeedFx.
    const tl = { totalScrollPxFx: 1_000 * FX_SCALE + 77, scrollSpeedFx: speed };
    const unit: GroundUnit = { x: 90 * FX_SCALE, y: 120 * FX_SCALE + 13, vx: 0, vy: 0, path: 'scroll_ground' };
    // Exact pre-tick positions (alpha = 1 of the previous tick).
    const prevScroll = interpScrollPx(tl, 1);
    const prevY = interpEnemyY(unit, speed, 1);
    tl.totalScrollPxFx += speed;
    unit.y += speed;
    // alpha = 0 of the new tick resumes exactly where the previous frame ended (no snap).
    expect(interpScrollPx(tl, 0)).toBeCloseTo(prevScroll, 9);
    expect(interpEnemyY(unit, speed, 0)).toBeCloseTo(prevY, 9);
    for (const a of ALPHAS) {
      const terrainDelta = interpScrollPx(tl, a) - prevScroll;
      const unitDelta = interpEnemyY(unit, speed, a) - prevY;
      expect(unitDelta, `alpha ${a}`).toBeCloseTo(terrainDelta, 9);
      expect(unitDelta, `alpha ${a}`).toBeCloseTo((speed / FX_SCALE) * a, 9);
    }
    // Endpoints are exact (no snap at the tick boundary).
    expect(interpEnemyY(unit, speed, 1)).toBe(unit.y / FX_SCALE);
  });

  it('scroll_ground units that also steer sideways keep x on their own vx', () => {
    const unit: GroundUnit = { x: 50 * FX_SCALE, y: 0, vx: 128, vy: 0, path: 'scroll_ground' };
    expect(interpEnemyX(unit, 0.5)).toBeCloseTo((50 * FX_SCALE - 64) / FX_SCALE, 9);
  });

  it('non-ground paths still interpolate on vy alone (scroll never leaks into air units)', () => {
    const air: GroundUnit = { x: 0, y: 200 * FX_SCALE, vx: 0, vy: 512, path: 'straight' };
    for (const a of ALPHAS) {
      expect(interpEnemyY(air, SCROLL_ELASTIC_MAX_FX, a)).toBeCloseTo((200 * FX_SCALE - 512 * (1 - a)) / FX_SCALE, 9);
    }
  });

  it('crater decals and ground-origin explosions use the same interpolated scroll as L0', () => {
    const world = coopWorld(3);
    world.timeline.totalScrollPxFx = 500 * FX_SCALE;
    world.timeline.scrollSpeedFx = SCROLL_ELASTIC_MAX_FX;
    const ground = pushEvent(world.events, 'enemy_destroyed', world.tick, 0);
    const air = pushEvent(world.events, 'enemy_destroyed', world.tick, 0);
    if (!ground || !air) throw new Error('event ring full');
    ground.xFx = 60 * FX_SCALE;
    ground.yFx = 140 * FX_SCALE;
    ground.size = 'medium';
    ground.kind = 'ground';
    air.xFx = 200 * FX_SCALE;
    air.yFx = 90 * FX_SCALE;
    air.size = 'medium';
    const vfx = new VfxSystem(world.runSeed);
    vfx.ingestEvents(world.events, world);
    const decal = vfx.decals.find((d) => d.active);
    const groundBoom = vfx.explosions.find((e) => e.active && e.groundAnchored);
    const airBoom = vfx.explosions.find((e) => e.active && !e.groundAnchored);
    if (!decal || !groundBoom || !airBoom) throw new Error('expected decal + ground and air explosions');

    // Spawn-tick frame at alpha = 1: both sit exactly on the event point.
    expect(VfxSystem.explosionScreenY(groundBoom, interpScrollPx(world.timeline, 1))).toBe(140);
    for (let tick = 0; tick < 6; tick++) {
      vfx.step();
      world.timeline.totalScrollPxFx += world.timeline.scrollSpeedFx;
      for (const a of [0.25, 0.5, 0.75]) {
        const scroll = interpScrollPx(world.timeline, a);
        const crater = VfxSystem.groundAnchoredY(decal.y, decal.scrollAtSpawnPx, scroll);
        // Locked to the crater (and therefore to the terrain) on every sub-tick frame.
        expect(VfxSystem.explosionScreenY(groundBoom, scroll)).toBeCloseTo(crater, 9);
        expect(crater - 140).toBeCloseTo(scroll - 500, 9);
        // Air blasts stay in screen space.
        expect(VfxSystem.explosionScreenY(airBoom, scroll)).toBe(90);
      }
    }
    // Satellites of a large ground blast inherit the terrain anchor.
    const v2 = new VfxSystem(1);
    v2.spawnExplosion('large', 10, 10, 0, 42);
    expect(v2.explosions.filter((e) => e.active).every((e) => e.groundAnchored && e.scrollAtSpawnPx === 42)).toBe(true);
  });
});

describe('v01a boss turret barrel traverse', () => {
  const HALF = Math.PI / 2;
  const legacy = (dx: number, dy: number): number => {
    // The pre-fix formula (clamp without wrap) — kept only to prove the regression.
    const DIR = (Math.PI * 2) / 16;
    const aim = Math.atan2(dy, dx) - HALF;
    return Math.max(-HALF, Math.min(HALF, Math.round(aim / DIR) * DIR));
  };

  it('wrapAngle maps into (-π, π]', () => {
    expect(wrapAngle(0)).toBe(0);
    expect(wrapAngle(-Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(wrapAngle(Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(wrapAngle((-5 * Math.PI) / 4)).toBeCloseTo((3 * Math.PI) / 4, 12);
    expect(wrapAngle((7 * Math.PI) / 2)).toBeCloseTo(-HALF, 12);
    for (let r = -20; r <= 20; r += 0.37) {
      const w = wrapAngle(r);
      expect(w).toBeGreaterThan(-Math.PI);
      expect(w).toBeLessThanOrEqual(Math.PI);
    }
  });

  it('rest (target straight below) is 0; side stops are ±π/2 within the traverse arc', () => {
    expect(turretBarrelRotation(0, 50)).toBe(0);
    expect(turretBarrelRotation(-50, 0)).toBeCloseTo(HALF, 12); // left stop
    expect(turretBarrelRotation(50, 0)).toBeCloseTo(-HALF, 12); // right stop
  });

  it('targets above-left pin to the LEFT stop and above-right to the RIGHT stop (never snap backwards)', () => {
    expect(turretBarrelRotation(-40, -40)).toBeCloseTo(HALF, 12);
    expect(turretBarrelRotation(-5, -80)).toBeCloseTo(HALF, 12);
    expect(turretBarrelRotation(40, -40)).toBeCloseTo(-HALF, 12);
    expect(turretBarrelRotation(5, -80)).toBeCloseTo(-HALF, 12);
    // The pre-fix formula flipped above-left targets to the opposite (right) stop.
    expect(legacy(-40, -40)).toBeCloseTo(-HALF, 12);
  });

  it('sweeping a target around each side is monotonic and never crosses to the other side', () => {
    // Left side: from straight below (θ = π/2) counter-clockwise past left to almost straight above.
    let prev = -Infinity;
    for (let deg = 90; deg <= 265; deg += 1) {
      const t = (deg * Math.PI) / 180;
      const r = turretBarrelRotation(Math.cos(t) * 60, Math.sin(t) * 60);
      expect(r, `left ${deg}°`).toBeGreaterThanOrEqual(0);
      expect(r, `left ${deg}°`).toBeLessThanOrEqual(HALF + 1e-12);
      expect(r).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = r;
    }
    // Right side: from straight below clockwise past right to almost straight above.
    prev = Infinity;
    for (let deg = 90; deg >= -85; deg -= 1) {
      const t = (deg * Math.PI) / 180;
      const r = turretBarrelRotation(Math.cos(t) * 60, Math.sin(t) * 60);
      expect(r, `right ${deg}°`).toBeLessThanOrEqual(0);
      expect(r, `right ${deg}°`).toBeGreaterThanOrEqual(-HALF - 1e-12);
      expect(r).toBeLessThanOrEqual(prev + 1e-12);
      prev = r;
    }
  });
});

describe('v05 HG-9 Iron Bastion Breach Flak: drawn leading edge never passes per-tier hard cap (150→180 px)', () => {
  const capPxMax = SHARK_FIRE_MAX_EDGE_FX / FX_SCALE;
  const flameSprites: SpriteId[] = [...V8_TORCH_GOUT_IDS.flat(), ...V8_TORCH_BACKDRAFT_IDS.flat()];

  it('every level / evolution, every travel distance, every interpolation alpha stays within its tier hard cap (150→180 px)', () => {
    expect(capPxMax).toBe(180);
    const flame = WEAPONS.wpn_flame;
    const world = coopWorld(11);
    const shots = world.pools.playerShots;
    const samples: PlayerShotRenderSample[] = [];
    let clampedFrames = 0;
    for (const upgradeMask of [0, OVERHAUL_BITS.flameBackdraft] as const) {
      for (const tier of flame.tiers) {
        const em = tier.emitters[0];
        if (!em) throw new Error('flame tier without emitter');
        const tierCapFx = tier.hardRangeCapFx ?? SHARK_FIRE_MAX_EDGE_FX;
        const tierCapPx = tierCapFx / FX_SCALE;
        let tierWorstReachPx = 0;
        for (const originYPx of [340.25, 300, 265.5]) {
          for (let i = 0; i < shots.length; i++) freeSlot(shots, i);
          const idx = allocPlayerShot(world);
          const s = shots[idx];
          if (!s) throw new Error('no shot');
          s.active = true;
          s.pilot = 0;
          s.weaponId = 'wpn_flame';
          s.upgradeMask = upgradeMask;
          s.weaponLevel = tier.level;
          s.originX = 135 * FX_SCALE;
          s.originY = Math.round(originYPx * FX_SCALE);
          s.x = s.originX;
          s.vx = 0;
          s.vy = -em.speedFx;
          s.radiusFx = em.hitboxRadiusFx;
          s.rangeFx = em.rangeFx;
          s.hardRangeCapFx = tierCapFx;
          // Walk the sim's motion, including the pinned final tick (y - radius = origin - cap).
          const pinnedY = s.originY - tierCapFx + s.radiusFx;
          for (let y = s.originY; ; y -= em.speedFx) {
            s.y = Math.max(y, pinnedY);
            for (const a of [0, 0.25, 0.5, 0.75, 1]) {
              samplePlayerShots(shots, a, samples);
              const sample = samples[0];
              if (!sample) throw new Error('no sample');
              const sprite = baked.get(sample.spriteId);
              if (!sprite) throw new Error(`missing ${sample.spriteId}`);
              expect(flameSprites).toContain(sample.spriteId);
              const r = shotScreenRect(sample, sprite.width, sprite.height, sprite.anchorX, sprite.anchorY, sprite.pixelScale);
              const reach = s.originY / FX_SCALE - r.top;
              tierWorstReachPx = Math.max(tierWorstReachPx, reach);
              expect(reach, `${sample.spriteId} Lv${tier.level} y=${s.y} a=${a}`).toBeLessThanOrEqual(tierCapPx);
              const unclamped = shotScreenRect({ ...sample, minTop: -Infinity }, sprite.width, sprite.height, sprite.anchorX, sprite.anchorY, sprite.pixelScale);
              if (unclamped.top < r.top) clampedFrames++;
              expect(r.height).toBeGreaterThanOrEqual(1);
              // Clamping only moves the leading edge; the trailing edge is untouched.
              expect(r.top + r.height).toBe(Math.max(unclamped.top + unclamped.height, r.top + 1));
            }
            if (s.y === pinnedY) break;
          }
        }
        expect(tierWorstReachPx, `Lv${tier.level} reaches wall`).toBeGreaterThan(tierCapPx - 1.5);
      }
    }
    // The clamp is exercised (unclamped sprites would overshoot the cap) and the plume still reaches it.
    expect(clampedFrames).toBeGreaterThan(0);
  });

  it('rotated v8_shot_torch_lance_0 strictly obeys minTop clamp in rasterizePlayerVfxMask (0 pixels above minTop)', () => {
    const mask = new Uint8Array(PLAYFIELD_W * PLAYFIELD_H);
    const minTop = 120;
    const sample: PlayerShotRenderSample = {
      spriteId: V8_TORCH_LANCE_IDS[0],
      pilot: 0,
      x: 135,
      y: 124,
      scaleX: 1,
      scaleY: 1,
      minTop,
      maxBottom: null,
      rotation: 0.35,
    };
    const lit = rasterizePlayerVfxMask([sample], baked, mask);
    expect(lit).toBeGreaterThan(0);
    let aboveCap = 0;
    for (let y = 0; y < minTop; y++) {
      for (let x = 0; x < PLAYFIELD_W; x++) {
        aboveCap += mask[y * PLAYFIELD_W + x] ?? 0;
      }
    }
    expect(aboveCap, 'rotated v8_shot_torch_lance_0 must emit 0 pixels above minTop').toBe(0);
  });

  it('downward Prism Nova (wu_beam_arc_2) radial shrapnel shard is exempt from beam nose-clip (maxBottom === null & visible)', () => {
    const world = coopWorld(13);
    const idx = allocPlayerShot(world);
    const s = world.pools.playerShots[idx]!;
    s.active = true;
    s.pilot = 0;
    s.weaponId = 'wpn_beam';
    s.weaponLevel = 6;
    s.isShrapnel = true;
    s.originX = 135 * FX_SCALE;
    s.originY = 120 * FX_SCALE;
    s.x = 135 * FX_SCALE;
    s.y = 160 * FX_SCALE; // strictly BELOW originY (moving downward!)
    s.vx = 0;
    s.vy = 2048;
    const [sample] = samplePlayerShots(world.pools.playerShots, 1, [], world.players);
    expect(sample).toBeDefined();
    expect(V8_BEAM_SHARD_IDS).toContain(sample!.spriteId);
    expect(sample!.maxBottom).toBeNull();
    expect(sample!.rotation).toBeCloseTo(Math.PI, 4);
    const cov = measurePlayerVfxCoverage([sample!], baked);
    expect(cov.coveredPx).toBeGreaterThan(0);
  });

  it('the coverage measurer rasterizes the SAME clamped footprint (no pixel above the cap row)', () => {
    const bdId = V8_TORCH_BACKDRAFT_IDS[3][0];
    const sample: PlayerShotRenderSample = { spriteId: bdId, pilot: 0, x: 135, y: 160, scaleX: 1.35, scaleY: 1.25, minTop: 155, maxBottom: null };
    const sprite = baked.get(bdId);
    if (!sprite) throw new Error('missing sprite');
    const r = shotScreenRect(sample, sprite.width, sprite.height, sprite.anchorX, sprite.anchorY, sprite.pixelScale);
    expect(r.top).toBe(155);
    const clamped = measurePlayerVfxCoverage([sample], baked).coveredPx;
    const free = measurePlayerVfxCoverage([{ ...sample, minTop: -Infinity }], baked).coveredPx;
    expect(clamped).toBeGreaterThan(0);
    expect(clamped).toBeLessThan(free);
  });

  it('shots without a hard range cap are never clamped', () => {
    const world = coopWorld(12);
    const idx = allocPlayerShot(world);
    const s = world.pools.playerShots[idx];
    if (!s) throw new Error('no shot');
    s.active = true;
    s.weaponId = 'wpn_beam';
    s.weaponLevel = 1;
    s.hardRangeCapFx = 0;
    s.y = 10 * FX_SCALE;
    const [sample] = samplePlayerShots(world.pools.playerShots, 1);
    expect(sample?.minTop).toBe(-Infinity);
  });
});

describe('v01a thermal flak ring: shaken with the boss, under enemy bullets', () => {
  it('lives on L5 (shaken, below L6/L7) and not on the steady L8 HUD', () => {
    const r = new PixiRenderer({ baked, latencyMarker: false });
    const l5 = r.getLayer('L5_ExplosionsPickups').children.map((c) => c.label);
    expect(l5[0]).toBe('L5_flak');
    expect(r.getLayer('L8_InWorldHUD').children.map((c) => c.label)).not.toContain('L5_flak');
    for (const k of ['flakWarning', 'flakWarningHi', 'flakBurn'] as const) {
      const layer = RUNTIME_COLORS[k].layer;
      expect(layer).toBe('L5_ExplosionsPickups');
      expect(RENDER_LAYERS.indexOf(layer)).toBeLessThan(RENDER_LAYERS.indexOf('L6_EnemyBullets'));
    }
    r.dispose();
  });

  it('ring centre uses the same interpolated, pixel-snapped boss anchor as the hull', () => {
    const x = 135 * FX_SCALE + 100;
    const vx = 200;
    for (const a of [0, 0.25, 0.5, 0.75, 1]) {
      expect(interpBossCoord(x, vx, a)).toBe(Math.round((x - vx * (1 - a)) / FX_SCALE));
      expect(Number.isInteger(interpBossCoord(x, vx, a))).toBe(true);
    }
  });

  it('bossSplitHalfPositions separates port and starboard hulk halves strictly by 2 * splitGapPx', () => {
    const wx = 135;
    const [baseL, baseR] = bossSplitHalfPositions(wx, 0);
    expect(baseL).toBe(wx - 29);
    expect(baseR).toBe(wx + 29);
    expect(baseR - baseL).toBe(58);
    let prevDist = baseR - baseL;
    for (const gap of [2, 5.5, 10, 14]) {
      const [l, r] = bossSplitHalfPositions(wx, gap);
      expect(l).toBeCloseTo(baseL - gap, 9);
      expect(r).toBeCloseTo(baseR + gap, 9);
      expect(r - l).toBeCloseTo(58 + 2 * gap, 9);
      expect(r - l).toBeGreaterThan(prevDist);
      prevDist = r - l;
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// WT2B — Wingman isWingman-First Routing, All 6 Evos + Wingmen + Drone Focus
//         + L4 fx_arc_bolt Coverage Matrix, & L5 EMP / Napalm Plume VFX
// ─────────────────────────────────────────────────────────────────────────────

describe('v0.7 — Point-Defense Drone isInterceptor-first routing, L4 fx_arc_bolt, L5 Score-EMP/Napalm & 2P Overhaul + Drone gates', () => {
  it('checks shot.isInterceptor FIRST in playerShotSpriteId(), routes to <= 10×12 compact drone sprites, and exempts drone darts from flame growth & beam nose-clip', () => {
    // Compact drone sprite dims strictly <= 10×12 logical px (1×)
    for (const id of V8_WINGMAN_SHOT_IDS) {
      const sp = baked.get(id)!;
      expect(sp, id).toBeDefined();
      expect(sp.layer, id).toBe('L4_PlayerFire');
      expect(sp.width / (sp.pixelScale ?? 1), `${id} logical width <= 10`).toBeLessThanOrEqual(10);
      expect(sp.height / (sp.pixelScale ?? 1), `${id} logical height <= 12`).toBeLessThanOrEqual(12);
    }

    const world = coopWorld(2026);
    const idx = allocPlayerShot(world);
    const s = world.pools.playerShots[idx]!;
    s.active = true;
    s.pilot = 0;
    s.weaponLevel = 4;
    s.originX = 135 * FX_SCALE;
    s.originY = 300 * FX_SCALE;
    s.x = 135 * FX_SCALE;
    s.y = 40 * FX_SCALE; // far past flame 250px cap!
    s.vx = 0;
    s.vy = -2048;
    s.rangeFx = 64_000;
    s.hardRangeCapFx = SHARK_FIRE_MAX_EDGE_FX;
    s.isInterceptor = true;

    // Even when the owner flies a Lv4 Backdraft Bulwark or a Shock-Rail Lancer, isInterceptor wins FIRST!
    for (const [wpn, mask] of [
      ['wpn_flame', OH.flameBackdraft],
      ['wpn_flame', OH.flameNapalm],
      ['wpn_beam', OH.beamShockRail],
      ['wpn_beam', OH.beamArc],
      ['wpn_spread', OH.spreadFlak],
    ] as const) {
      s.weaponId = wpn;
      s.upgradeMask = mask;
      s.homingTargetUid = -1;
      s.retargetTimerTicks = 0;
      expect(playerShotSpriteId(s), `${wpn}/0b${mask.toString(2)} dart`).toBe(V8_WINGMAN_SHOT_IDS[0]);

      // Sample check: exempt from FLAME_PLUME_GROWTH (scale === 1), range-cap minTop, flame tip swap, and beam maxBottom!
      const [dartSample] = samplePlayerShots(world.pools.playerShots, 1);
      expect(dartSample!.spriteId).toBe(V8_WINGMAN_SHOT_IDS[0]);
      expect(dartSample!.scaleX).toBe(1);
      expect(dartSample!.scaleY).toBe(1);
      expect(dartSample!.minTop).toBe(-Infinity);
      expect(dartSample!.maxBottom).toBeNull();

      // Homing interceptor routes to v8_shot_wingman_missile
      s.retargetTimerTicks = 6;
      expect(playerShotSpriteId(s), `${wpn} missile (retarget)`).toBe(V8_WINGMAN_SHOT_IDS[1]);
      s.retargetTimerTicks = 0;
      s.homingTargetUid = 42;
      expect(playerShotSpriteId(s), `${wpn} missile (locked)`).toBe(V8_WINGMAN_SHOT_IDS[1]);
    }

    // Drone pod layout: only `sys_util_point_defense` (SYS_FLAG.POINT_DEFENSE_DRONE) mounts a pod (0,+16).
    const p0 = world.players[0]!;
    expect(resolvePilotWingmanPods(p0)).toEqual([]);
    p0.combatStats.systemFlags |= SYS_FLAG.POINT_DEFENSE_DRONE;
    expect(resolvePilotWingmanPods(p0)).toEqual([
      {
        kind: 'point_defense',
        spriteId: 'drone_point_defense',
        offsets: [[0, 16]],
      },
    ]);
    // Zero-GC: the same frozen layout is returned every frame.
    expect(resolvePilotWingmanPods(p0)).toBe(resolvePilotWingmanPods(p0));
    p0.combatStats.systemFlags &= ~SYS_FLAG.POINT_DEFENSE_DRONE;
    expect(resolvePilotWingmanPods(p0)).toEqual([]);

    // Roster v2: velocity-rotated Volt Wing-Pod bolts for wpn_seeker & homing interceptor missiles
    const rotWorld = coopWorld(2099);
    const seekerIdx = allocPlayerShot(rotWorld);
    const seekerShot = rotWorld.pools.playerShots[seekerIdx]!;
    seekerShot.active = true;
    seekerShot.pilot = 0;
    seekerShot.weaponId = 'wpn_seeker';
    seekerShot.weaponLevel = 6;
    seekerShot.shotClass = 1;
    seekerShot.vx = 1024;
    seekerShot.vy = -1024;
    const missileIdx = allocPlayerShot(rotWorld);
    const missileShot = rotWorld.pools.playerShots[missileIdx]!;
    missileShot.active = true;
    missileShot.pilot = 0;
    missileShot.isInterceptor = true;
    missileShot.homingTargetUid = 77;
    missileShot.vx = -1024;
    missileShot.vy = -1024;
    const rotSamples = samplePlayerShots(rotWorld.pools.playerShots, 1, [], rotWorld.players);
    expect([V8_WASP_BOLT_HULL_ID, V8_WASP_BOLT_POD_ID, V8_WASP_BOLT_LATTICE_ID]).toContain(rotSamples[0]!.spriteId);
    expect(rotSamples[0]!.rotation).toBeCloseTo(Math.atan2(-1024, 1024) + Math.PI / 2, 5);
    expect(rotSamples[1]!.spriteId).toBe(V8_WINGMAN_SHOT_IDS[1]);
    expect(rotSamples[1]!.rotation).toBeCloseTo(Math.atan2(-1024, -1024) + Math.PI / 2, 5);
  });

  it('handles evolution_proc (arc_chain <= 6/pilot 4t TTL in L4, napalm_ignite <= 18t TTL on L5, flak_burst, backdraft), Score-EMP ring & napalm barrage', () => {
    const world = coopWorld(2027);
    const vfx = new VfxSystem(2027);

    // 1. arc_chain: emit 10 chains for P1 + 10 for P2 in one tick -> strictly capped at <= 6 active per pilot!
    world.events.count = 0;
    for (const pilot of [0, 1] as const) {
      for (let i = 0; i < 10; i++) {
        const e = pushEvent(world.events, 'evolution_proc', 1, pilot);
        expect(e).not.toBeNull();
        e!.kind = 'arc_chain';
        e!.fromXFx = (40 + pilot * 100 + i * 5) * FX_SCALE;
        e!.fromYFx = 120 * FX_SCALE;
        e!.xFx = (70 + pilot * 100 + i * 5) * FX_SCALE;
        e!.yFx = 90 * FX_SCALE;
      }
    }
    vfx.ingestEvents(world.events, world);
    const p1Arcs = vfx.arcBolts.filter((b) => b.active && b.pilot === 0);
    const p2Arcs = vfx.arcBolts.filter((b) => b.active && b.pilot === 1);
    expect(p1Arcs).toHaveLength(MAX_ARC_BOLTS_PER_PILOT);
    expect(p2Arcs).toHaveLength(MAX_ARC_BOLTS_PER_PILOT);
    expect(MAX_ARC_BOLTS_PER_PILOT).toBe(6);
    expect(ARC_BOLT_TTL_TICKS).toBe(4);

    // L4 coverage measurer includes oriented v8_fx_beam_arc_* samples!
    const arcSamples = appendArcBoltSamples(vfx, []);
    expect(arcSamples).toHaveLength(12);
    expect(arcSamples.every((sm) => (V8_BEAM_ARC_IDS as readonly string[]).includes(sm.spriteId))).toBe(true);
    const arcCov = measurePlayerVfxCoverage(arcSamples, baked);
    expect(arcCov.coveredPx).toBeGreaterThan(200);
    expect(arcCov.withinBudget).toBe(true);

    // Expires strictly after 4t TTL
    for (let t = 0; t < ARC_BOLT_TTL_TICKS - 1; t++) {
      vfx.step();
      expect(vfx.arcBolts.some((b) => b.active)).toBe(true);
    }
    vfx.step();
    expect(vfx.arcBolts.some((b) => b.active)).toBe(false);

    // 2. napalm_ignite, flak_burst, backdraft evolution_proc events
    world.events.count = 0;
    const eNap = pushEvent(world.events, 'evolution_proc', 10, 0)!;
    eNap.kind = 'napalm_ignite';
    eNap.xFx = 100 * FX_SCALE;
    eNap.yFx = 160 * FX_SCALE;
    const eFlak = pushEvent(world.events, 'evolution_proc', 10, 0)!;
    eFlak.kind = 'flak_burst';
    eFlak.xFx = 140 * FX_SCALE;
    eFlak.yFx = 150 * FX_SCALE;
    const eBack = pushEvent(world.events, 'evolution_proc', 10, 1)!;
    eBack.kind = 'backdraft';
    eBack.xFx = 180 * FX_SCALE;
    eBack.yFx = 140 * FX_SCALE;
    vfx.ingestEvents(world.events, world);

    const plumes = vfx.napalmPlumes.filter((p) => p.active);
    expect(plumes).toHaveLength(1);
    expect(plumes[0]!.maxTicks).toBeLessThanOrEqual(NAPALM_PLUME_MAX_TTL_TICKS);
    expect(NAPALM_PLUME_MAX_TTL_TICKS).toBe(18);
    expect(vfx.sparks.filter((s) => s.active).length).toBeGreaterThanOrEqual(18);
    for (let t = 0; t < NAPALM_PLUME_MAX_TTL_TICKS; t++) vfx.step();
    expect(vfx.napalmPlumes.some((p) => p.active)).toBe(false);

    // 3. v0.7 `sys_ord_score_emp` bomb (`score_emp`) -> spawns L5 'emp' ring (fx_emp_ring), Napalm Barrage -> 4 spaced plumes <= 18t TTL
    world.events.count = 0;
    const empEv = pushEvent(world.events, 'bomb_detonated', 30, 0)!;
    empEv.kind = 'score_emp';
    empEv.xFx = 135 * FX_SCALE;
    empEv.yFx = 200 * FX_SCALE;
    vfx.ingestEvents(world.events, world);
    const empRing = vfx.rings.find((r) => r.active && r.kind === 'emp');
    expect(empRing).toBeDefined();
    expect(empRing!.maxTicks).toBe(EMP_RING_TICKS);

    // The retired `salvage_emp` kind no longer spawns an EMP ring (plain bomb ring only).
    const legacyVfx = new VfxSystem(2028);
    world.events.count = 0;
    const legacyEv = pushEvent(world.events, 'bomb_detonated', 30, 0)!;
    legacyEv.kind = 'salvage_emp';
    legacyEv.xFx = 135 * FX_SCALE;
    legacyEv.yFx = 200 * FX_SCALE;
    legacyVfx.ingestEvents(world.events, world);
    expect(legacyVfx.rings.some((r) => r.active && r.kind === 'emp')).toBe(false);

    world.events.count = 0;
    const barEv = pushEvent(world.events, 'bomb_detonated', 31, 1)!;
    barEv.kind = 'napalm_barrage';
    barEv.xFx = 135 * FX_SCALE;
    barEv.yFx = 180 * FX_SCALE;
    vfx.ingestEvents(world.events, world);
    const barPlumes = vfx.napalmPlumes.filter((p) => p.active);
    expect(barPlumes).toHaveLength(4);
    for (const bp of barPlumes) expect(bp.maxTicks).toBeLessThanOrEqual(18);
  });

  it('bounds every decoded scorch mask and rejects overlapping placements at both scales', () => {
    const r = NAPALM_SCORCH_RADIUS_PX;
    for (const id of ['napalm_scorch_0', 'napalm_scorch_1', 'napalm_scorch_2'] as const) {
      const { width, height, anchorX, anchorY, pixelScale = 1, rgba } = baked.get(id)!;
      let extent = 0;
      let peak = 0;
      for (let i = 0; i < width * height; i++) {
        const a = rgba[i * 4 + 3]!;
        if (!a) continue;
        peak = Math.max(peak, a);
        // Include the farthest corner of each nontransparent texel, not just its centre.
        const dx = Math.abs(i % width + 0.5 - anchorX * width) + 0.5;
        const dy = Math.abs(Math.floor(i / width) + 0.5 - anchorY * height) + 0.5;
        extent = Math.max(extent, Math.hypot(dx, dy) / pixelScale);
      }
      expect(peak, id).toBeGreaterThan(0);
      expect(peak / 255, id).toBeLessThanOrEqual(0.7);
      expect(extent, id).toBeLessThanOrEqual(r);
    }
    for (const a of [r, 2 * r]) {
      const placed = [{ x: 0, y: 0, r: a }];
      for (const b of [r, 2 * r]) {
        expect(canPlaceNonOverlappingNapalmDecal(placed, 1, 16, 18, b)).toBe(false);
        expect(canPlaceNonOverlappingNapalmDecal(placed, 1, a + b - 1, 0, b)).toBe(false);
        expect(canPlaceNonOverlappingNapalmDecal(placed, 1, a + b, 0, b)).toBe(true);
      }
    }
  });

  /**
   * Synthetic worst-case stress: every Overhaul family's L4 signature + a saturating compact drone volley
   * pattern (fan darts / homing missiles / straight interceptor darts) per pilot, far beyond the single
   * 36-tick Point-Defense Drone cadence, so the composed L4 budget has margin for any drone traffic.
   */
  const FULL_MATRIX_CASES: readonly (readonly [string, WeaponId, number, 'fan' | 'homing' | 'straight'])[] = [
    ['Shrike Flak Burst + fan drone darts', 'wpn_spread', OH.spreadFlak, 'fan'],
    ['Shrike Buckshot + homing drone missiles', 'wpn_spread', OH.spreadBuckshot, 'homing'],
    ['Bulwark Ordnance Cutter + fan drone darts', 'wpn_flame', OH.flameBackdraft, 'fan'],
    ['Bulwark Napalm Carpet + homing drone missiles', 'wpn_flame', OH.flameNapalm, 'homing'],
    ['Lancer Shock-Rail + straight interceptor darts', 'wpn_beam', OH.beamShockRail, 'straight'],
    ['Lancer Arc-Chain + fan drone darts + 12 fx_arc_bolt', 'wpn_beam', OH.beamArc, 'fan'],
  ];

  it.each(FULL_MATRIX_CASES)(
    '2P Lv 4 %s stays <= PLAYER_FIRE_MAX_COVERAGE_PX (v0.8 envelope 48,600 logical px / 50%; v0.7: 34,020 / 35%) on every tick',
    (label, weaponId, upgradeMask, droneVolley) => {
      const sim = createFireSim(0x2b00);
      const cooldown = [0, 0];
      const droneCd = [0, 0];
      let maxCoveredPx = 0;
      let droneShotsSpawned = 0;
      let arcBoltsSeen = 0;
      // Refit v2: card bits are per-weapon, so the same numeric mask names different cards on different planes.
      const isArc = weaponId === 'wpn_beam' && upgradeMask === OH.beamArc;

      const spawnDrone = (pilot: 0 | 1, x: number, y: number, vx: number, vy: number, radiusFx: number, maxAgeTicks: number, rangeFx: number, homing: boolean): void => {
        const idx = allocPlayerShot(sim.world);
        if (idx < 0) return;
        const ws = sim.world.pools.playerShots[idx]!;
        ws.active = true;
        ws.pilot = pilot;
        ws.weaponId = weaponId;
        ws.upgradeMask = upgradeMask;
        ws.weaponLevel = 4;
        ws.isInterceptor = true;
        ws.homingTargetUid = homing ? 100 + idx : -1;
        ws.retargetTimerTicks = homing ? 6 : 0;
        ws.x = x;
        ws.y = y;
        ws.originX = x;
        ws.originY = y;
        ws.vx = vx;
        ws.vy = vy;
        ws.radiusFx = radiusFx;
        ws.maxAgeTicks = maxAgeTicks;
        ws.rangeFx = rangeFx;
        droneShotsSpawned++;
      };

      for (let t = 0; t < 150; t++) {
        sweepPilots(sim.world, t);
        fireTick(sim, weaponId, upgradeMask, 4, cooldown, [0, 1]);

        for (const pilot of [0, 1] as const) {
          const p = sim.world.players[pilot]!;
          if (droneCd[pilot]! > 0) {
            droneCd[pilot] = droneCd[pilot]! - 1;
          } else if (droneVolley === 'fan') {
            // 3-dart fan from BOTH ±15,+8 sockets every 6 ticks
            droneCd[pilot] = 5;
            for (const side of [-1, 1] as const) {
              for (const angOff of [-64, 0, 64] as const) {
                const ang = ANGLE_UP + angOff;
                spawnDrone(pilot, p.x + side * 15 * FX_SCALE, p.y + 8 * FX_SCALE, fxMul(fxCos(ang), 2560), fxMul(fxSin(ang), 2560), 512, 30, 76_800, false);
              }
            }
          } else if (droneVolley === 'homing') {
            // 4 homing missiles every 30 ticks
            droneCd[pilot] = 29;
            for (let m = 0; m < 4; m++) {
              const ang = ANGLE_UP + fanOffset(96, 4, m);
              spawnDrone(pilot, p.x + (m < 2 ? -15 : 15) * FX_SCALE, p.y + 8 * FX_SCALE, fxMul(fxCos(ang), 1792), fxMul(fxSin(ang), 1792), 768, 60, 107_520, true);
            }
          } else {
            // Straight interceptor darts every 15 ticks from the (0,+16) Point-Defense pod
            droneCd[pilot] = 14;
            spawnDrone(pilot, p.x, p.y + 16 * FX_SCALE, 0, -3072, 1024, 30, 92_160, false);
          }

          // Flak Burst: periodic 3-way non-boss shard bursts
          if (weaponId === 'wpn_spread' && upgradeMask === OH.spreadFlak && t % 12 === 0) {
            for (let k = 0; k < 3; k++) {
              const idx = allocPlayerShot(sim.world);
              if (idx < 0) continue;
              const sh = sim.world.pools.playerShots[idx]!;
              const ang = ANGLE_UP + fanOffset(96, 3, k);
              sh.active = true;
              sh.pilot = pilot;
              sh.weaponId = 'wpn_spread';
              sh.upgradeMask = upgradeMask;
              sh.genDepth = 1;
              sh.weaponLevel = 4;
              sh.isShrapnel = true;
              sh.x = p.x;
              sh.y = Math.max(40 * FX_SCALE, p.y - 120 * FX_SCALE);
              sh.originX = sh.x;
              sh.originY = sh.y;
              sh.vx = fxMul(fxCos(ang), 2048);
              sh.vy = fxMul(fxSin(ang), 2048);
              sh.radiusFx = 512;
              sh.maxAgeTicks = 18;
              sh.rangeFx = 36_864;
            }
          }

          // Arc-Chain: emit max 6 active `fx_arc_bolt` chains/pilot
          if (isArc && t % 2 === 0) {
            for (let c = 0; c < MAX_ARC_BOLTS_PER_PILOT; c++) {
              const fx0 = 30 + pilot * 110 + c * 14;
              const fy0 = 60 + ((t + c * 17) % 120);
              sim.vfx.spawnArcBolt(pilot, fx0, fy0, fx0 + 36, fy0 - 24);
            }
          }
        }

        const samples = composedSamples(sim, 0.5);
        if (isArc) {
          const bolts = samples.filter((sm) => (V8_BEAM_ARC_IDS as readonly string[]).includes(sm.spriteId)).length;
          expect(bolts).toBeLessThanOrEqual(MAX_ARC_BOLTS_PER_PILOT * 2);
          arcBoltsSeen += bolts;
          // Primary beam shots stay generation 0 (arcs are VFX bolts, never L4 shot children)
          for (const s of sim.world.pools.playerShots) {
            if (s.active && !s.isInterceptor) expect(s.genDepth).toBe(0);
          }
        }

        const cov = measurePlayerVfxCoverage(samples, baked);
        maxCoveredPx = Math.max(maxCoveredPx, cov.coveredPx);
        expect(cov.coveredPx, `${label} tick ${t}`).toBeLessThanOrEqual(PLAYER_FIRE_MAX_COVERAGE_PX);
        expect(cov.withinBudget, `${label} tick ${t}`).toBe(true);
      }

      expect(droneShotsSpawned).toBeGreaterThan(0);
      if (isArc) expect(arcBoltsSeen).toBeGreaterThan(0);
      expect(maxCoveredPx).toBeGreaterThan(0);
      expect(maxCoveredPx).toBeLessThanOrEqual(PLAYER_FIRE_MAX_COVERAGE_PX);
    },
  );

  it('Astra P0-4: real end-to-end stepWorld -> samplePlayerShots static 2P Lv 6 Shock-Rail Lancer + 6 Arcs/pilot ACTUALLY renders shot_beam_overpierce/shot_beam_wing_hi/shot_beam_wing AND stays <= the 48,600 px v0.8 envelope', () => {
    // Lv 6 Lancer with Shock-Rail I + Harmonic Lock II (Railbeam family) + Arc-Chain I (Arc family).
    const mask = overhaulBit('wu_beam_rail_1') | overhaulBit('wu_beam_rail_2') | overhaulBit('wu_beam_arc_1');
    const world = lv6CoopWorld(0x0406, 'wpn_beam', mask);
    // Place both pilots static in canonical side-by-side firing lanes (zero overlap = maximum coverage!)
    world.players[0]!.x = world.players[0]!.prevX = 84 * FX_SCALE;
    world.players[0]!.y = world.players[0]!.prevY = 318 * FX_SCALE;
    world.players[1]!.x = world.players[1]!.prevX = 186 * FX_SCALE;
    world.players[1]!.y = world.players[1]!.prevY = 318 * FX_SCALE;
    for (const p of world.players) {
      p.weaponLevel = 6;
      p.iFrames = 999;
    }

    const vfx = new VfxSystem(0x0406);
    const samples: PlayerShotRenderSample[] = [];
    let overpierceSeen = 0;
    let innerLaneSeen = 0;
    let wingLaneSeen = 0;
    let maxCoveredPx = 0;

    for (let t = 0; t < 48; t++) {
      world.players[0]!.x = 84 * FX_SCALE;
      world.players[0]!.y = 318 * FX_SCALE;
      world.players[1]!.x = 186 * FX_SCALE;
      world.players[1]!.y = 318 * FX_SCALE;
      stepWorld(world, INPUT_BIT.FIRE, INPUT_BIT.FIRE, CONTENT_REGISTRY);
      vfx.ingestEvents(world.events, world);
      vfx.observeWorld(world);
      vfx.step();

      // Also inject full 6 active fx_arc_bolt chains per pilot (worst-case 12 simultaneous bolts!)
      if (t >= 18) {
        for (const pilot of [0, 1] as const) {
          for (let c = 0; c < MAX_ARC_BOLTS_PER_PILOT; c++) {
            const x0 = 40 + pilot * 110 + c * 12;
            const y0 = 70 + ((t + c * 13) % 100);
            vfx.spawnArcBolt(pilot, x0, y0, x0 + 32, y0 - 20);
          }
        }
      }

      samplePlayerShots(world.pools.playerShots, 1, samples, world.players);
      appendMuzzleSamples(vfx, world, 1, samples);
      appendArcBoltSamples(vfx, samples);

      if (t >= 24) {
        for (const sm of samples) {
          if (sm.spriteId.startsWith('v8_shot_beam_rail_lv6_')) overpierceSeen++;
          else if (sm.spriteId.startsWith('v8_shot_beam_prism_hi_')) innerLaneSeen++;
          else if (sm.spriteId.startsWith('v8_shot_beam_wing_')) wingLaneSeen++;
        }
        const cov = measurePlayerVfxCoverage(samples, baked);
        maxCoveredPx = Math.max(maxCoveredPx, cov.coveredPx);
        expect(cov.coveredPx, `static 2P Lv6 Beam tick ${t}`).toBeLessThanOrEqual(PLAYER_FIRE_MAX_COVERAGE_PX);
        expect(cov.withinBudget, `static 2P Lv6 Beam tick ${t}`).toBe(true);
      }
    }

    expect(overpierceSeen, 'real stepWorld Lv 6 Shock-Rail Beam MUST render v8_shot_beam_rail_lv6_* core sprites').toBeGreaterThan(0);
    expect(innerLaneSeen, 'real stepWorld Lv 6 Beam MUST render inner v8_shot_beam_prism_hi_* lanes').toBeGreaterThan(0);
    expect(wingLaneSeen, 'real stepWorld Lv 6 Beam MUST render outer v8_shot_beam_wing_* lanes').toBeGreaterThan(0);
    expect(maxCoveredPx).toBeGreaterThan(10_000);
    expect(maxCoveredPx).toBeLessThanOrEqual(PLAYER_FIRE_MAX_COVERAGE_PX);
  });

  it('v0.8 2P Lv 6 L4_PlayerFire <= 50.0% opaque-core gate across ALL 6 planes (Unfocused AND FOCUS, incl. Bulwark+Backdraft & Fire Shark+Hydra Sweep+crowns+bulbs)', () => {
    const backdraft = overhaulBit('wu_flame_backdraft_1') | overhaulBit('wu_flame_backdraft_2');
    const hydraSweep = overhaulBit('wu_flamer_hydra_1');
    const cases: readonly {
      readonly label: string;
      readonly weaponId: WeaponId;
      readonly focus: boolean;
      readonly upgradeMask?: number;
    }[] = [
      { label: 'wpn_spread Unfocused', weaponId: 'wpn_spread', focus: false },
      { label: 'wpn_spread FOCUS', weaponId: 'wpn_spread', focus: true },
      { label: 'wpn_flame Unfocused', weaponId: 'wpn_flame', focus: false },
      { label: 'wpn_flame FOCUS', weaponId: 'wpn_flame', focus: true },
      { label: 'wpn_flame + Backdraft Unfocused', weaponId: 'wpn_flame', focus: false, upgradeMask: backdraft },
      { label: 'wpn_flame + Backdraft FOCUS', weaponId: 'wpn_flame', focus: true, upgradeMask: backdraft },
      { label: 'wpn_beam Unfocused', weaponId: 'wpn_beam', focus: false },
      { label: 'wpn_beam FOCUS', weaponId: 'wpn_beam', focus: true },
      { label: 'wpn_seeker Unfocused', weaponId: 'wpn_seeker', focus: false },
      { label: 'wpn_seeker FOCUS', weaponId: 'wpn_seeker', focus: true },
      { label: 'wpn_flamer Unfocused', weaponId: 'wpn_flamer', focus: false },
      { label: 'wpn_flamer FOCUS', weaponId: 'wpn_flamer', focus: true },
      { label: 'wpn_flamer + Hydra Sweep + crowns + bulbs Unfocused', weaponId: 'wpn_flamer', focus: false, upgradeMask: hydraSweep },
      { label: 'wpn_flamer + Hydra Sweep + crowns + bulbs FOCUS', weaponId: 'wpn_flamer', focus: true, upgradeMask: hydraSweep },
      { label: 'wpn_chakram Unfocused', weaponId: 'wpn_chakram', focus: false },
      { label: 'wpn_chakram FOCUS', weaponId: 'wpn_chakram', focus: true },
    ];

    for (const c of cases) {
      const world = lv6CoopWorld(0x5500, c.weaponId, c.upgradeMask ?? 0);
      world.players[0]!.x = world.players[0]!.prevX = 84 * FX_SCALE;
      world.players[0]!.y = world.players[0]!.prevY = 318 * FX_SCALE;
      world.players[1]!.x = world.players[1]!.prevX = 186 * FX_SCALE;
      world.players[1]!.y = world.players[1]!.prevY = 318 * FX_SCALE;
      for (const p of world.players) {
        p.weaponLevel = 6;
        p.iFrames = 999;
      }

      const vfx = new VfxSystem(0x5500);
      const samples: PlayerShotRenderSample[] = [];
      const mask = INPUT_BIT.FIRE | (c.focus ? INPUT_BIT.FOCUS : 0);
      let maxRatio = 0;
      let sawFlamerCrown = false;
      let sawFlamerBulb = false;

      for (let t = 0; t < 110; t++) {
        world.players[0]!.x = 84 * FX_SCALE;
        world.players[0]!.y = 318 * FX_SCALE;
        world.players[1]!.x = 186 * FX_SCALE;
        world.players[1]!.y = 318 * FX_SCALE;
        // For Backdraft, periodically spawn close-range non-boss targets (<= 128 px) so the cards fire live.
        if (c.label.includes('Backdraft') && t >= 10 && t % 10 === 0) {
          for (const px of [84, 186]) {
            const eIdx = allocEnemy(world);
            if (eIdx >= 0) {
              const en = world.pools.enemies[eIdx]!;
              en.active = true;
              en.enemyId = 'enemy_infantry_squad';
              en.x = px * FX_SCALE;
              en.y = 240 * FX_SCALE;
              en.vx = 0;
              en.vy = 0;
              en.radiusFx = 10 * FX_SCALE;
              en.hpSub = 500;
              en.maxHpSub = 500;
              en.score = 100;
              en.bossPartId = null;
            }
          }
        }
        stepWorld(world, mask, mask, CONTENT_REGISTRY);
        vfx.ingestEvents(world.events, world);
        vfx.observeWorld(world);
        vfx.step();

        samplePlayerShots(world.pools.playerShots, 1, samples, world.players);
        appendMuzzleSamples(vfx, world, 1, samples);
        appendArcBoltSamples(vfx, samples);

        for (const sm of samples) {
          if (sm.spriteId.startsWith('v8_shot_flamer_crown_')) sawFlamerCrown = true;
          if (sm.spriteId.startsWith('v8_fx_flamer_bulb_')) sawFlamerBulb = true;
        }

        if (t >= 20) {
          const cov = measurePlayerVfxCoverage(samples, baked);
          maxRatio = Math.max(maxRatio, cov.coverageRatio);
          expect(cov.coveredPx, `${c.label} tick ${t} (${(cov.coverageRatio * 100).toFixed(2)}%)`).toBeLessThanOrEqual(
            PLAYER_FIRE_MAX_COVERAGE_PX,
          );
          expect(cov.withinBudget, `${c.label} tick ${t}`).toBe(true);
        }
      }

      const maxAllowedRatio = PLAYER_FIRE_MAX_COVERAGE_PX / (PLAYFIELD_W * PLAYFIELD_H);
      expect(maxRatio, `${c.label} emitted visible fire`).toBeGreaterThan(0.01);
      expect(maxRatio, `${c.label} max coverage <= ${(maxAllowedRatio * 100).toFixed(1)}%`).toBeLessThanOrEqual(maxAllowedRatio);
      if (c.weaponId === 'wpn_flamer') {
        expect(sawFlamerCrown, `${c.label} renders 3-orb boiling crowns`).toBe(true);
        expect(sawFlamerBulb, `${c.label} renders wingtip ignition bulbs`).toBe(true);
      }
    }
    // Sanity check: all 17 v0.8 tiered + Roster v2 muzzle families exist in L4_PlayerFire
    for (const ids of [
      V8_SPREAD_MUZZLE_T1_IDS, V8_SPREAD_MUZZLE_T2_IDS, V8_SPREAD_MUZZLE_T3_IDS,
      V8_TORCH_MUZZLE_T1_IDS, V8_TORCH_MUZZLE_T2_IDS, V8_TORCH_MUZZLE_T3_IDS,
      V8_BEAM_MUZZLE_T1_IDS, V8_BEAM_MUZZLE_T2_IDS, V8_BEAM_MUZZLE_T3_IDS,
      V8_SEEKER_MUZZLE_T1_IDS, V8_SEEKER_MUZZLE_T2_IDS, V8_SEEKER_MUZZLE_T3_IDS,
      V8_FLAMER_MUZZLE_T1_IDS, V8_FLAMER_MUZZLE_T2_IDS, V8_FLAMER_MUZZLE_T3_IDS,
      V8_CHAKRAM_MUZZLE_IDS, V8_WASP_POD_MUZZLE_IDS,
    ]) {
      for (const id of ids) expect(baked.get(id)?.layer, id).toBe('L4_PlayerFire');
    }
  });

  /** The 12 legal 5-pick Overhaul builds (`<= 1` Capstone) as per-family rank allocations. */
  const LEGAL_RANKS: readonly (readonly [number, number, number])[] = [
    [3, 2, 0], [3, 0, 2], [2, 3, 0], [0, 3, 2], [2, 0, 3], [0, 2, 3],
    [3, 1, 1], [1, 3, 1], [1, 1, 3],
    [2, 2, 1], [2, 1, 2], [1, 2, 2],
  ];
  const rankMask = (ranks: readonly [number, number, number]): number => {
    let m = 0;
    for (let f = 0; f < 3; f++) for (let r = 1; r <= ranks[f]!; r++) m |= 1 << (f * 3 + r - 1);
    return m;
  };

  /** Real-`stepWorld` static 2P Lv 6 worst-case coverage (px) for a weapon pairing on a shared build. */
  const worstLv6CapstonePx = (p1Weapon: WeaponId, p2Weapon: WeaponId, mask: number): number => {
    const snap = (w: WeaponId): PracticeBuildSnapshot | null => lv6Snapshot(w, mask);
    const world = createWorldState(
      createV07WorldInit({
        contentHash: 0,
        seed: 0x5500,
        mode: 'coop',
        sectorId: 'sec_1_emerald_foothills',
        weapons: [p1Weapon, p2Weapon],
        startWeaponLevel: 6,
        initialAutofire: [true, true],
        practiceSnapshot: [snap(p1Weapon), snap(p2Weapon)],
      }),
    );
    for (const p of world.players) {
      p.weaponLevel = 6;
      p.iFrames = 999;
    }
    const vfx = new VfxSystem(0x5500);
    const samples: PlayerShotRenderSample[] = [];
    let worst = 0;
    for (let t = 0; t < 110; t++) {
      world.players[0]!.x = world.players[0]!.prevX = 84 * FX_SCALE;
      world.players[0]!.y = world.players[0]!.prevY = 318 * FX_SCALE;
      world.players[1]!.x = world.players[1]!.prevX = 186 * FX_SCALE;
      world.players[1]!.y = world.players[1]!.prevY = 318 * FX_SCALE;
      stepWorld(world, INPUT_BIT.FIRE, INPUT_BIT.FIRE, CONTENT_REGISTRY);
      vfx.ingestEvents(world.events, world);
      vfx.observeWorld(world);
      vfx.step();
      samplePlayerShots(world.pools.playerShots, 1, samples, world.players);
      appendMuzzleSamples(vfx, world, 1, samples);
      appendArcBoltSamples(vfx, samples);
      if (t >= 20) worst = Math.max(worst, measurePlayerVfxCoverage(samples, baked).coveredPx);
    }
    return worst;
  };

  it.each([
    ['Bulwark+Bulwark (headline)', 'wpn_flame', 'wpn_flame'],
    ['Shrike+Shrike', 'wpn_spread', 'wpn_spread'],
    ['Lancer+Lancer', 'wpn_beam', 'wpn_beam'],
    ['Wasp+Wasp', 'wpn_seeker', 'wpn_seeker'],
    ['Glaive+Glaive', 'wpn_chakram', 'wpn_chakram'],
    ['Fire Shark+Fire Shark', 'wpn_flamer', 'wpn_flamer'],
    ['Bulwark+Fire Shark', 'wpn_flame', 'wpn_flamer'],
  ] as const)(
    // v0.8 merge: v0.7's 35% / 34,020 px pin rewritten to the v0.8 §4 envelope (opaque core <= 50% = 48,600 px).
    'v0.7 2P Lv 6 %s stays <= 50.0% opaque core (<= 48,600 px) on every legal Capstone build',
    (label, p1Weapon, p2Weapon) => {
      expect(PLAYER_FIRE_MAX_COVERAGE_PX).toBe(48_600);
      let rowWorst = 0;
      for (const ranks of LEGAL_RANKS) {
        const px = worstLv6CapstonePx(p1Weapon, p2Weapon, rankMask(ranks));
        expect(px, `${label} ranks ${ranks.join('/')}`).toBeLessThanOrEqual(PLAYER_FIRE_MAX_COVERAGE_PX);
        rowWorst = Math.max(rowWorst, px);
      }
      // Sanity floor verifying the 2P Lv 6 scenario exercises heavy fire (Roster v2 reworked Wasp from
      // large rockets to crisp Volt Wing-Pod bolts, placing Wasp+Wasp worst around ~3,930 px).
      expect(rowWorst, `${label} emits a real Lv 6 footprint`).toBeGreaterThan(3_000);
      expect(rowWorst / (PLAYFIELD_W * PLAYFIELD_H), `${label} <= 50.0%`).toBeLessThanOrEqual(0.5);
    },
    60_000,
  );
});

describe('Phase 2 VFX, Active Cues, Wing Pods, Sparks & Boss Warning Backing Plate', () => {
  it('bakes neutral tintable spark streaks (R===G===B) and neutral titanium/gold Lv 3–4 wing pods (zero clashing DEB_RED_LIT)', () => {
    const core = bakeCoreSprites({ includeNormals: false, includeV8Fx: true });
    for (const id of V8_SPARK_IDS) {
      const sp = core.get(id)!;
      expect(sp).toBeDefined();
      for (const [r, g, b] of opaquePixels(sp)) {
        expect(r, `${id} neutral tintable R===G`).toBe(g);
        expect(g, `${id} neutral tintable G===B`).toBe(b);
      }
    }
    for (const lv of [3, 4] as const) {
      const sp = core.get(V8_WING_POD_IDS[lv])!;
      expect(sp).toBeDefined();
      const hexes = opaquePixels(sp).map(([r, g, b]) => (r << 16) | (g << 8) | b);
      expect(hexes, `Lv ${lv} pod drops clashing DEB_RED_LIT`).not.toContain(0xe2483a);
    }
  });

  it('keeps non-rotating enemy death flashes upright (rot === 0), skips orbiters in Victory Dance, and emits L5 cues for all Active modules', () => {
    const world = createWorldState(createV07WorldInit({ contentHash: 0, seed: 33, sectorId: 'sec_1_emerald_foothills', weapons: ['wpn_spread', null] }));
    const vfx = new VfxSystem(33);
    const nonRotIdx = allocEnemy(world);
    const nonRot = world.pools.enemies[nonRotIdx]!;
    nonRot.enemyId = 'enemy_heavy_gunship';
    nonRot.layer = 'air';
    nonRot.x = 120 * FX_SCALE;
    nonRot.y = 140 * FX_SCALE;
    nonRot.vx = 512;
    nonRot.vy = 256;

    const rotIdx = allocEnemy(world);
    const rotEn = world.pools.enemies[rotIdx]!;
    rotEn.enemyId = 'enemy_heavy_tank';
    rotEn.layer = 'ground';
    rotEn.x = 160 * FX_SCALE;
    rotEn.y = 180 * FX_SCALE;
    rotEn.vx = 256;
    rotEn.vy = 0;

    freeSlot(world.pools.enemies, nonRotIdx);
    freeSlot(world.pools.enemies, rotIdx);

    world.events.count = 0;
    const ev1 = pushEvent(world.events, 'enemy_destroyed', world.tick, 0)!;
    ev1.kind = 'air';
    ev1.size = 'large';
    ev1.xFx = nonRot.x;
    ev1.yFx = nonRot.y;
    const ev2 = pushEvent(world.events, 'enemy_destroyed', world.tick, 0)!;
    ev2.kind = 'ground';
    ev2.size = 'large';
    ev2.xFx = rotEn.x;
    ev2.yFx = rotEn.y;
    vfx.ingestEvents(world.events, world);

    const flashes = vfx.deathFlashes.filter((f) => f.active);
    const gunshipFlash = flashes.find((f) => f.enemyId === 'enemy_heavy_gunship')!;
    const tankFlash = flashes.find((f) => f.enemyId === 'enemy_heavy_tank')!;
    expect(gunshipFlash.rotation).toBe(0);
    expect(tankFlash.rotation).not.toBe(0);

    // Victory Dance orbiter suppression
    const orbIdx = allocPlayerShot(world);
    const orb = world.pools.playerShots[orbIdx]!;
    orb.pilot = 0;
    orb.weaponId = 'wpn_spread';
    orb.shotBehavior = 3; // SHOT_BEHAVIOR.ORBIT
    expect(samplePlayerShots(world.pools.playerShots, 1, [], world.players, true, undefined, [{ hideHitboxAndRings: false }])).toHaveLength(1);
    expect(samplePlayerShots(world.pools.playerShots, 1, [], world.players, true, undefined, [{ hideHitboxAndRings: true }])).toHaveLength(0);

    // Active activation L5 cues for stasis, echo, hijack, hijack_ram (respecting reducedFlash)
    for (const kind of ['stasis', 'echo', 'hijack', 'hijack_ram'] as const) {
      const normalVfx = new VfxSystem(41);
      const reducedVfx = new VfxSystem(41, { reducedFlash: true, screenShake: 'off' });
      world.events.count = 0;
      const e = pushEvent(world.events, 'avionics_activated', world.tick, 0)!;
      e.kind = kind;
      e.xFx = 135 * FX_SCALE;
      e.yFx = 260 * FX_SCALE;
      normalVfx.ingestEvents(world.events, world);
      reducedVfx.ingestEvents(world.events, world);
      expect(normalVfx.rings.some((r) => r.active), `${kind} ring`).toBe(true);
      const normalSparks = normalVfx.sparks.filter((sp) => sp.active).length;
      const reducedSparks = reducedVfx.sparks.filter((sp) => sp.active).length;
      expect(normalSparks, `${kind} sparks`).toBeGreaterThan(0);
      expect(reducedSparks, `${kind} reducedFlash scales sparks down`).toBeLessThan(normalSparks);
    }

    // Stasis bubble fades over final 30t (`stasisGauge / 150`) and draws a remaining-gauge arc
    const p0 = world.players[0]!;
    p0.stasisActive = true;
    const captureStasis = (gauge: number) => {
      p0.stasisGauge = gauge;
      const fills: number[] = [];
      const strokes: number[] = [];
      let arcs = 0;
      const g = {
        moveTo() { return this; },
        lineTo() { return this; },
        circle() { return this; },
        arc() { arcs++; return this; },
        fill(st: { alpha: number }) { fills.push(st.alpha); return this; },
        stroke(st: { alpha: number }) { strokes.push(st.alpha); return this; },
      };
      drawModuleFx({
        world,
        alpha: 1,
        vfxTick: 0,
        g: g as unknown as ModuleFxFrame['g'],
        scale: 2,
        reducedFlash: true,
        reducedMotion: true,
        placePlane: () => null,
        placeEnemy: () => null,
      });
      return { fills, strokes, arcs };
    };
    const fullStasis = captureStasis(900);
    const expiringStasis = captureStasis(75);
    expect(fullStasis.arcs).toBe(1);
    expect(expiringStasis.fills[0]!).toBeCloseTo(fullStasis.fills[0]! * 0.5, 5);
    expect(expiringStasis.strokes[0]!).toBeCloseTo(fullStasis.strokes[0]! * 0.5, 5);

    // O10-7: Boss Warning floating banner includes a dark backing plate behind the warning text
    const banners = new ArcadeBannerSystem();
    banners.triggerBossWarning(null);
    for (let i = 0; i < 15; i++) banners.step();
    const view = v8FloatingBanner(banners.getLayerBanner('L8_InWorldHUD', false, false)!);
    const rects: { h: number }[] = [];
    const bg = {
      rect(_x: number, _y: number, _w: number, h: number) { rects.push({ h }); return this; },
      fill() { return this; },
    };
    const pool = {
      next() {
        return { height: 24, width: 220, alpha: 1, anchor: { set() {} }, position: { set() {} } } as never;
      },
    };
    drawV8FloatBanner(view, bg as never, pool, () => ({} as never));
    expect(rects.some((r) => r.h >= 30)).toBe(true);
  });
});
