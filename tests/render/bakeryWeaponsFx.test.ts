/**
 * Fire Sharker v0.3 — Wave 2 (WT2B) Headless Audit Suite for Native 2× Weapons,
 * Terrain Fallback, Husks, Freight Train, Pyro/Water/Debris VFX, Pickups & Sovereign `L6` Bullets.
 *
 * Audits every baked pixel from `bakery/weapons.ts` and `bakery/terrainAndFx.ts`:
 *  - Exact 2× sprite manifest, dimensions, anchors, layers, determinism & `pixelScale: 2`.
 *  - Toaplan Palette Law: 0 forbidden-band (`H 275°–345°, S > 0.25, V > 0.30`) hits on every
 *    non-`L6` sprite BOTH raw AND after all 4 CVD/HC matrices (`deuteranopia`, `protanopia`,
 *    `tritanopia`, `high_contrast`).
 *  - Shark Fire plumes: opaque fill ratio strictly in `[0.50, 0.62]` (passing `[0.50, 0.65]`
 *    Palette Law check), strictly monotonic Lv 1 → 4 opaque pixel growth.
 *  - Spread: strictly monotonic Lv 1 → 4 opaque pixel growth (center & side).
 *  - Emerald Beam: exact height `92` (`arc` `32`), seamless `period = 24 px` tiling across `72 px` pitch,
 *    >= 90% continuous beam column, and `0 px` below nose.
 *  - Worst-case 2P Lv 4 composed coverage gate via `measurePlayerVfxCoverage()` proving:
 *      Spread <= 35% (`<= 136,080` render px), Flame < 25% (`< 97,200` render px), Beam < 28%.
 *  - `tile_s1_*` `S <= 0.45, V <= 0.48`; `napalm_scorch_{0,1}` `a <= 102, S <= 0.45, V <= 0.35`.
 *  - Water geysers & steam jets contain ZERO pure-white (`#ffffff`) pixels.
 *  - Anti-flatness craft bar (`>= 4` brightness steps & `>= 0.12` value delta) + tangent-space normals
 *    on armored freight train & charred husks.
 *  - Sovereign `L6` bullets: exact 6 IDs, UNLIT (`normalRgba === undefined`, `emissiveRgba === undefined`),
 *    `white >= 16`, `magenta >= 32`, `dark >= 36`, `_hc` dark `> base + 32`.
 *  - `hitbox_p1` & `hitbox_p2`: exact `8×8 = 64` pure-white `#ffffff` center pixels.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_RESOLVED_LOADOUT_EXTRAS } from '../sim/helpers/testRegistry';
import { CONTENT_REGISTRY } from '@content/registry';
import { LOADOUT_FLAG, type EvolutionId, type ResolvedPilotLoadout, type WeaponId } from '@content/types';
import { WEAPONS } from '@content/weapons';
import { FX_SCALE } from '@sim/constants';
import { ANGLE_UP, fanOffset, fxCos, fxMul, fxSin } from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import { allocPlayerShot, freeSlot } from '@sim/state/pools';
import { INPUT_BIT, createWorldState, type WorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  ENEMY_BULLET_HUE_BAND,
  NAPALM_MAX_ALPHA,
  PLAYFIELD_H,
  PLAYFIELD_W,
  RENDER_LAYERS,
  TERRAIN_LIMITS,
  WEAPON,
  applyColorMatrix,
  isInForbiddenBulletBand,
  rgbToHsv,
  type ColorMatrix,
} from '@render/palette';
import type { BakedSprite2x } from '@render/sprites/bakery/px2x';
import { bakeTerrainAndFxSprites2x } from '@render/sprites/bakery/terrainAndFx';
import { bakeWeaponSprites2x } from '@render/sprites/bakery/weapons';
import type { RawBakedSprite, SpriteId } from '@render/sprites/proceduralBakery';
import {
  MAX_ARC_BOLTS_PER_PILOT,
  MUZZLE_NOSE_DY,
  PLAYER_FIRE_MAX_COVERAGE_RENDER_PX,
  RENDER_AREA_PX,
  VfxSystem,
  appendArcBoltSamples,
  appendMuzzleSamples,
  measurePlayerVfxCoverage,
  playerShotSpriteId,
  rasterizePlayerVfxMask,
  samplePlayerShots,
  type PlayerShotRenderSample,
} from '@render/vfx';

const weaponSprites = bakeWeaponSprites2x();
const terrainFxSprites = bakeTerrainAndFxSprites2x();
const allSprites = new Map<string, BakedSprite2x>([...weaponSprites, ...terrainFxSprites]);
const allList = [...allSprites.values()];
const bulletSprites = allList.filter((s) => s.layer === 'L6_EnemyBullets');
const nonBulletSprites = allList.filter((s) => s.layer !== 'L6_EnemyBullets');

const ALL_MATRICES: readonly (readonly [string, ColorMatrix])[] = [
  ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
  ['high_contrast', HIGH_CONTRAST_MATRIX] as const,
];

function* opaquePixels(s: BakedSprite2x): Generator<readonly [number, number, number, number, number]> {
  for (let i = 0; i < s.rgba.length; i += 4) {
    const a = s.rgba[i + 3]!;
    if (a > 0) yield [s.rgba[i]!, s.rgba[i + 1]!, s.rgba[i + 2]!, a, i >> 2];
  }
}

function opaqueCount(s: BakedSprite2x): number {
  let n = 0;
  for (let i = 3; i < s.rgba.length; i += 4) {
    if ((s.rgba[i] ?? 0) > 0) n++;
  }
  return n;
}

function isWhite(r: number, g: number, b: number): boolean {
  return r === 255 && g === 255 && b === 255;
}

function isMagenta(r: number, g: number, b: number): boolean {
  const { h, s, v } = rgbToHsv(r, g, b);
  return h >= ENEMY_BULLET_HUE_BAND.min && h <= ENEMY_BULLET_HUE_BAND.max && s > 0.5 && v > 0.5;
}

function isDark(r: number, g: number, b: number): boolean {
  return rgbToHsv(r, g, b).v <= 0.2;
}

function findViolations(
  sprites: readonly BakedSprite2x[],
  predicate: (r: number, g: number, b: number) => boolean,
  matrix?: ColorMatrix,
): string[] {
  const hits: string[] = [];
  for (const s of sprites) {
    let count = 0;
    let first = '';
    for (const [r0, g0, b0, a0, idx] of opaquePixels(s)) {
      const [r, g, b] = matrix ? applyColorMatrix(matrix, r0, g0, b0, a0) : [r0, g0, b0];
      if (predicate(r, g, b)) {
        count++;
        if (!first) first = ` e.g. (${idx % s.width},${Math.floor(idx / s.width)}) rgb(${r},${g},${b})`;
      }
    }
    if (count > 0) hits.push(`${s.id}: ${count}px${first}`);
  }
  return hits;
}

// ─────────────────────────────────────────────────────────────────────────────
// Headless 2P Lv 4 Coverage Simulation Harness (mirrors readability.test.ts)
// ─────────────────────────────────────────────────────────────────────────────

const LOADOUT: ResolvedPilotLoadout = {
  ...DEFAULT_RESOLVED_LOADOUT_EXTRAS,
  airframeId: 'chassis_balanced',
  primaryWeaponId: 'wpn_flame',
  primaryEvolutionId: 'evol_flame_backdraft',
  secondaryWeaponId: null,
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

interface FireSim {
  readonly world: WorldState;
  readonly vfx: VfxSystem;
  readonly samples: PlayerShotRenderSample[];
  fired: number;
}

function createFireSim(seed: number): FireSim {
  return {
    world: createWorldState({
      contentHash: 0,
      runSeed: seed,
      mode: 'coop',
      sectorId: 'sec_1_emerald_foothills',
      sectorIndex: 0,
      loadouts: [LOADOUT, LOADOUT],
      startWeaponLevel: 4,
      initialAutofire: [true, true],
      initialRerolls: [0, 0],
    }),
    vfx: new VfxSystem(seed),
    samples: [],
    fired: 0,
  };
}

function fireTick(
  sim: FireSim,
  weaponId: WeaponId,
  evolutionId: EvolutionId | null,
  level: 1 | 2 | 3 | 4,
  cooldown: number[],
  pilots: readonly (0 | 1)[],
): void {
  const { world } = sim;
  const def = WEAPONS[weaponId];
  const tier = def.tiers[level - 1]!;
  const cap = def.hardRangeCapFx ?? 0;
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
        const s = shots[idx]!;
        const ang = ANGLE_UP + fanOffset(em.spreadAng, em.count, i);
        s.active = true;
        s.pilot = pilot;
        s.weaponId = weaponId;
        s.evolutionId = evolutionId;
        s.weaponLevel = level;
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
        s.ordnanceBreaker = evolutionId === 'evol_flame_backdraft';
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
    if (
      s.ageTicks > s.maxAgeTicks ||
      s.y < -32 * FX_SCALE ||
      s.y > (PLAYFIELD_H + 32) * FX_SCALE ||
      s.x < -32 * FX_SCALE ||
      s.x > (PLAYFIELD_W + 32) * FX_SCALE
    ) {
      freeSlot(shots, i);
    }
  }
  sim.vfx.ingestEvents(world.events, world);
  sim.vfx.observeWorld(world);
  sim.vfx.step();
}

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

function composedSamples(sim: FireSim, alpha: number): PlayerShotRenderSample[] {
  samplePlayerShots(sim.world.pools.playerShots, alpha, sim.samples);
  return appendMuzzleSamples(sim.vfx, sim.world, alpha, sim.samples);
}

// Cast weapon map for measurePlayerVfxCoverage (all L4 IDs match SpriteId)
const bakedWeaponsAsMap = weaponSprites as unknown as ReadonlyMap<SpriteId, RawBakedSprite>;

// ─────────────────────────────────────────────────────────────────────────────
// Test Suites
// ─────────────────────────────────────────────────────────────────────────────

describe('Wave 2 (WT2B) — Manifest, 2× dimensions & determinism', () => {
  it('bakes every expected 2× weapon, terrain, husk, train, pyro/water/debris, pickup, L6 bullet & HUD sprite', () => {
    // Disjoint sprite IDs between weapons.ts and terrainAndFx.ts
    for (const id of weaponSprites.keys()) {
      expect(terrainFxSprites.has(id), `duplicate id ${id}`).toBe(false);
    }

    const expectedDims: Readonly<Record<string, readonly [number, number]>> = {
      // Weapons: Shark Fire Lv 1..6 (monotonically re-graded strictly inside <= 32×52)
      shot_flame_lv1: [18, 34],
      shot_flame_lv2: [20, 38],
      shot_flame_lv3: [24, 42],
      shot_flame_lv3_alt: [24, 42],
      shot_flame_lv4: [26, 46],
      shot_flame_lv5: [30, 50],
      shot_flame_lv6: [32, 52],
      shot_flame_backdraft_lv1: [18, 34],
      shot_flame_backdraft_lv2: [20, 38],
      shot_flame_backdraft_lv3: [24, 42],
      shot_flame_backdraft_lv4: [26, 46],
      shot_flame_backdraft_lv5: [30, 50],
      shot_flame_backdraft_lv6: [32, 52],
      shot_flame_tip_0: [32, 32],
      shot_flame_tip_1: [32, 32],
      // Weapons: Emerald Prism Beam Lv 1..6 (7-lane total <= 38 px/pilot)
      shot_beam_lv1: [10, 92],
      shot_beam_lv2: [12, 92],
      shot_beam_lv3: [14, 92],
      shot_beam_lv4: [16, 92],
      shot_beam_lv5: [18, 92],
      shot_beam_lv6: [22, 92],
      shot_beam_wing: [8, 92],
      shot_beam_rail: [18, 92],
      shot_beam_arc: [12, 32],
      // Weapons: Spread Lv 1..6
      shot_spread_lv1: [14, 16],
      shot_spread_lv2: [16, 18],
      shot_spread_lv3: [18, 20],
      shot_spread_lv4: [20, 22],
      shot_spread_lv5: [22, 24],
      shot_spread_lv6: [24, 26],
      shot_spread_lv1_side: [10, 10],
      shot_spread_lv2_side: [10, 12],
      shot_spread_lv3_side: [12, 14],
      shot_spread_lv4_side: [12, 16],
      shot_spread_lv5_side: [14, 16],
      shot_spread_lv6_side: [14, 18],
      shot_spread_flak: [10, 10],
      // Weapons: Volt-Seeker Swarm Lv 1..6 (v0.4)
      shot_seeker_lv1: [10, 14],
      shot_seeker_lv2: [10, 16],
      shot_seeker_lv3: [12, 16],
      shot_seeker_lv4: [12, 18],
      shot_seeker_lv5: [14, 18],
      shot_seeker_lv6: [14, 20],
      shot_seeker_needle_lv1: [8, 14],
      shot_seeker_needle_lv2: [8, 16],
      shot_seeker_needle_lv3: [10, 18],
      shot_seeker_needle_lv4: [10, 20],
      shot_seeker_needle_lv5: [12, 22],
      shot_seeker_needle_lv6: [12, 24],
      // Weapons: Cobalt Hyper-Rail Lv 1..6 + Hyper-Sabot (v0.4)
      shot_rail_lv1: [10, 24],
      shot_rail_lv2: [10, 28],
      shot_rail_lv3: [12, 32],
      shot_rail_lv4: [12, 36],
      shot_rail_lv5: [14, 40],
      shot_rail_lv6: [14, 44],
      shot_rail_dart_lv1: [8, 14],
      shot_rail_dart_lv2: [8, 16],
      shot_rail_dart_lv3: [10, 18],
      shot_rail_dart_lv4: [10, 20],
      shot_rail_dart_lv5: [12, 20],
      shot_rail_dart_lv6: [12, 22],
      shot_rail_hyper: [18, 48],
      // Wingman compact shots (<= 10×12 at 2×) & L4 Arc-Chain bolt
      shot_wingman_dart: [8, 12],
      shot_wingman_missile: [10, 12],
      fx_arc_bolt: [10, 32],
      // Muzzles & Beam Splash
      fx_muzzle_spread: [18, 10],
      fx_muzzle_flame: [18, 16],
      fx_muzzle_beam: [18, 24],
      fx_muzzle_seeker: [18, 12],
      fx_muzzle_rail: [20, 16],
      fx_beam_splash_0: [14, 14],
      fx_beam_splash_1: [14, 14],
      fx_beam_splash_2: [14, 14],
      // Compact L2c Biome Ambient Particles (Core Albedo)
      fx_l2c_sea_spray: [32, 16],
      fx_l2c_ember: [12, 12],
      fx_l2c_dust_streak: [48, 12],
      fx_l2c_snow_mote: [16, 16],
      fx_l2c_mach_cirrus: [64, 20],
      // L0 Terrain & Clouds
      tile_s1_grass_0: [60, 60],
      tile_s1_grass_1: [60, 60],
      tile_s1_grass_2: [60, 60],
      tile_s1_road_v: [60, 60],
      tile_s1_road_bend: [60, 60],
      tile_s1_river_0: [60, 60],
      tile_s1_river_1: [60, 60],
      tile_s1_bridge: [60, 60],
      cloud_shadow_0: [128, 96],
      cloud_wisp_0: [128, 96],
      s2_wave_glint_0: [64, 32],
      s2_wave_glint_1: [64, 32],
      // L1 GroundFX & Husks
      crater_sm: [32, 32],
      crater_lg: [56, 56],
      napalm_scorch_0: [48, 48],
      napalm_scorch_1: [48, 48],
      husk_tank_light: [36, 40],
      husk_tank_heavy: [48, 56],
      husk_bunker: [44, 44],
      husk_depot: [36, 36],
      husk_convoy: [40, 68],
      // L2 Freight Train
      train_loco: [32, 64],
      train_flatcar_0: [30, 56],
      train_flatcar_1: [30, 56],
      // L5 Pyro, Bomb Ring, Water, Debris, Steam, Pickups, Beacons
      fx_explosion_sm_0: [32, 32],
      fx_explosion_sm_1: [32, 32],
      fx_explosion_sm_2: [32, 32],
      fx_explosion_sm_3: [32, 32],
      fx_explosion_sm_4: [32, 32],
      fx_explosion_lg_0: [64, 64],
      fx_explosion_lg_1: [64, 64],
      fx_explosion_lg_2: [64, 64],
      fx_explosion_lg_3: [64, 64],
      fx_explosion_lg_4: [64, 64],
      fx_explosion_lg_5: [64, 64],
      fx_bomb_ring: [128, 128],
      fx_emp_ring: [128, 128],
      fx_napalm_barrage_plume: [48, 48],
      fx_water_geyser_0: [36, 56],
      fx_water_geyser_1: [36, 56],
      fx_water_geyser_2: [36, 56],
      fx_water_geyser_3: [36, 56],
      fx_debris_plate_0: [16, 12],
      fx_debris_plate_1: [16, 12],
      fx_debris_plate_2: [16, 12],
      fx_steam_jet_0: [20, 16],
      fx_steam_jet_1: [20, 16],
      fx_steam_jet_2: [20, 16],
      pickup_p: [24, 24],
      pickup_p_glint: [24, 24],
      pickup_medal: [24, 24],
      pickup_bomb: [24, 24],
      pickup_salvage: [20, 20],
      pickup_fragment: [24, 24],
      pickup_blueprint: [24, 24],
      rescue_beacon_0: [32, 32],
      rescue_beacon_1: [32, 32],
      // L6 Sovereign Bullets
      bullet_enemy_orb: [16, 16],
      bullet_enemy_orb_hc: [20, 20],
      bullet_enemy_diamond: [20, 20],
      bullet_enemy_diamond_hc: [24, 24],
      bullet_enemy_needle: [12, 24],
      bullet_enemy_needle_hc: [16, 28],
      // L7 / L8 Hitboxes & HUD
      hitbox_p1: [12, 12],
      hitbox_p2: [12, 12],
      graze_ring: [68, 68],
      shatter_ring: [148, 148],
      boss_pip_alive: [12, 12],
      boss_pip_dead: [12, 12],
    };

    expect(allSprites.size).toBe(Object.keys(expectedDims).length);

    for (const [id, [w, h]] of Object.entries(expectedDims)) {
      const s = allSprites.get(id);
      expect(s, `missing ${id}`).toBeDefined();
      expect([s!.width, s!.height], id).toEqual([w, h]);
      expect(s!.pixelScale, id).toBe(2);
      expect(s!.rgba.length, id).toBe(w * h * 4);
      expect(opaqueCount(s!), `${id} empty`).toBeGreaterThan(0);
      expect(RENDER_LAYERS, id).toContain(s!.layer);
    }

    // Specific anchor checks
    for (const id of ['fx_muzzle_spread', 'fx_muzzle_flame', 'fx_muzzle_beam', 'fx_muzzle_seeker', 'fx_muzzle_rail'] as const) {
      const s = weaponSprites.get(id)!;
      expect([s.anchorX, s.anchorY], id).toEqual([0.5, 1]);
      expect(s.layer, id).toBe('L4_PlayerFire');
    }
    for (const s of allList.filter((sp) => sp.id.startsWith('tile_s1_'))) {
      expect([s.anchorX, s.anchorY], s.id).toEqual([0, 0]);
      expect(s.layer, s.id).toBe('L0_Terrain');
    }
  });

  it('is 100% deterministic across repeated bakes', () => {
    const again = new Map<string, BakedSprite2x>([...bakeWeaponSprites2x(), ...bakeTerrainAndFxSprites2x()]);
    for (const [id, s] of allSprites) {
      const b = again.get(id)!;
      expect(Buffer.from(b.rgba).equals(Buffer.from(s.rgba)), `${id} rgba`).toBe(true);
      if (s.normalRgba) {
        expect(Buffer.from(b.normalRgba!).equals(Buffer.from(s.normalRgba)), `${id} normalRgba`).toBe(true);
      }
      if (s.emissiveRgba) {
        expect(Buffer.from(b.emissiveRgba!).equals(Buffer.from(s.emissiveRgba)), `${id} emissiveRgba`).toBe(true);
      }
    }
  });
});

describe('Wave 2 (WT2B) — Toaplan Palette Law (Raw + All 4 CVD/HC Matrices)', () => {
  it('has ZERO forbidden-band pixels on every non-L6 sprite (raw)', () => {
    expect(findViolations(nonBulletSprites, isInForbiddenBulletBand)).toEqual([]);
  });

  it.each(ALL_MATRICES)('has ZERO forbidden-band pixels on every non-L6 sprite after %s', (_name, matrix) => {
    expect(findViolations(nonBulletSprites, isInForbiddenBulletBand, matrix)).toEqual([]);
  });

  it('keeps all 8 tile_s1_* tiles strictly within TERRAIN_LIMITS (S <= 0.45, V <= 0.48)', () => {
    const tiles = allList.filter((s) => s.id.startsWith('tile_s1_'));
    expect(tiles).toHaveLength(8);
    expect(
      findViolations(tiles, (r, g, b) => {
        const { s, v } = rgbToHsv(r, g, b);
        return s > TERRAIN_LIMITS.maxS + 1e-9 || v > TERRAIN_LIMITS.maxV + 1e-9;
      }),
    ).toEqual([]);
  });

  it('keeps napalm_scorch_{0,1} strictly within alpha <= 102, S <= 0.45, V <= 0.35', () => {
    const maxA = Math.floor(NAPALM_MAX_ALPHA * 255);
    expect(maxA).toBe(102);
    for (const id of ['napalm_scorch_0', 'napalm_scorch_1'] as const) {
      const s = terrainFxSprites.get(id)!;
      for (const [r, g, b, a] of opaquePixels(s)) {
        expect(a, `${id} alpha`).toBeLessThanOrEqual(maxA);
        const hsv = rgbToHsv(r, g, b);
        expect(hsv.s, `${id} saturation`).toBeLessThanOrEqual(0.45 + 1e-9);
        expect(hsv.v, `${id} value`).toBeLessThanOrEqual(0.35 + 1e-9);
      }
    }
  });

  it('keeps water geysers and steam jets muted (zero pure-white #ffffff pixels)', () => {
    const mutedFx = [
      'fx_water_geyser_0',
      'fx_water_geyser_1',
      'fx_water_geyser_2',
      'fx_water_geyser_3',
      'fx_steam_jet_0',
      'fx_steam_jet_1',
      'fx_steam_jet_2',
    ].map((id) => terrainFxSprites.get(id)!);
    expect(findViolations(mutedFx, isWhite)).toEqual([]);
  });
});

describe('Wave 2 (WT2B) — Weapon Trinity Geometry, Fill Ratios & 2P Lv 4 Coverage Gate', () => {
  it('Shark Fire plumes stay strictly within [0.50, 0.62] opaque fill ratio and grow monotonically Lv 1 → 6 inside <= 32×52', () => {
    const allFlames = [
      'shot_flame_lv1',
      'shot_flame_lv2',
      'shot_flame_lv3',
      'shot_flame_lv3_alt',
      'shot_flame_lv4',
      'shot_flame_lv5',
      'shot_flame_lv6',
      'shot_flame_backdraft_lv1',
      'shot_flame_backdraft_lv2',
      'shot_flame_backdraft_lv3',
      'shot_flame_backdraft_lv4',
      'shot_flame_backdraft_lv5',
      'shot_flame_backdraft_lv6',
      'shot_flame_tip_0',
      'shot_flame_tip_1',
    ];
    for (const id of allFlames) {
      const s = weaponSprites.get(id)!;
      expect(s.width, id).toBeLessThanOrEqual(32);
      expect(s.height, id).toBeLessThanOrEqual(52);
      const fill = opaqueCount(s) / (s.width * s.height);
      expect(fill, `${id} fill=${fill.toFixed(4)}`).toBeGreaterThanOrEqual(0.5);
      expect(fill, `${id} fill=${fill.toFixed(4)}`).toBeLessThanOrEqual(0.62);
    }

    // Strict Lv 1 → 6 monotonic opaque pixel growth (normal & backdraft)
    for (const family of [
      ['shot_flame_lv1', 'shot_flame_lv2', 'shot_flame_lv3', 'shot_flame_lv4', 'shot_flame_lv5', 'shot_flame_lv6'],
      [
        'shot_flame_backdraft_lv1',
        'shot_flame_backdraft_lv2',
        'shot_flame_backdraft_lv3',
        'shot_flame_backdraft_lv4',
        'shot_flame_backdraft_lv5',
        'shot_flame_backdraft_lv6',
      ],
    ] as const) {
      for (let i = 1; i < family.length; i++) {
        expect(
          opaqueCount(weaponSprites.get(family[i]!)!),
          `${family[i]} > ${family[i - 1]}`,
        ).toBeGreaterThan(opaqueCount(weaponSprites.get(family[i - 1]!)!));
      }
    }
  });

  it('All 5 weapon families grow strictly monotonically Lv 1 → 6 (sprites AND per-volley footprints)', () => {
    for (const family of [
      ['shot_spread_lv1', 'shot_spread_lv2', 'shot_spread_lv3', 'shot_spread_lv4', 'shot_spread_lv5', 'shot_spread_lv6'],
      [
        'shot_spread_lv1_side',
        'shot_spread_lv2_side',
        'shot_spread_lv3_side',
        'shot_spread_lv4_side',
        'shot_spread_lv5_side',
        'shot_spread_lv6_side',
      ],
      ['shot_beam_lv1', 'shot_beam_lv2', 'shot_beam_lv3', 'shot_beam_lv4', 'shot_beam_lv5', 'shot_beam_lv6'],
      ['shot_seeker_lv1', 'shot_seeker_lv2', 'shot_seeker_lv3', 'shot_seeker_lv4', 'shot_seeker_lv5', 'shot_seeker_lv6'],
      [
        'shot_seeker_needle_lv1',
        'shot_seeker_needle_lv2',
        'shot_seeker_needle_lv3',
        'shot_seeker_needle_lv4',
        'shot_seeker_needle_lv5',
        'shot_seeker_needle_lv6',
      ],
      ['shot_rail_lv1', 'shot_rail_lv2', 'shot_rail_lv3', 'shot_rail_lv4', 'shot_rail_lv5', 'shot_rail_lv6'],
      [
        'shot_rail_dart_lv1',
        'shot_rail_dart_lv2',
        'shot_rail_dart_lv3',
        'shot_rail_dart_lv4',
        'shot_rail_dart_lv5',
        'shot_rail_dart_lv6',
      ],
    ] as const) {
      for (let i = 1; i < family.length; i++) {
        expect(
          opaqueCount(weaponSprites.get(family[i]!)!),
          `${family[i]} > ${family[i - 1]}`,
        ).toBeGreaterThan(opaqueCount(weaponSprites.get(family[i - 1]!)!));
      }
    }
    // Hyper-Sabot is strictly beefier than Lv 6 base rail sabot
    expect(opaqueCount(weaponSprites.get('shot_rail_hyper')!)).toBeGreaterThan(
      opaqueCount(weaponSprites.get('shot_rail_lv6')!),
    );

    // Per-volley opaque footprint grows strictly monotonically Lv 1 → 4 for all 3 weapons
    for (const weaponId of ['wpn_spread', 'wpn_flame', 'wpn_beam'] as const) {
      let prevVolleyPx = 0;
      for (const level of [1, 2, 3, 4] as const) {
        const sim = createFireSim(9);
        const tier = WEAPONS[weaponId].tiers[level - 1]!;
        let volleyPx = 0;
        for (const em of tier.emitters) {
          for (let i = 0; i < em.count; i++) {
            const idx = allocPlayerShot(sim.world);
            const s = sim.world.pools.playerShots[idx]!;
            s.active = true;
            s.weaponId = weaponId;
            s.weaponLevel = level;
            s.radiusFx = em.hitboxRadiusFx;
            s.vx = fxMul(fxCos(ANGLE_UP + fanOffset(em.spreadAng, em.count, i)), em.speedFx);
            volleyPx += opaqueCount(weaponSprites.get(playerShotSpriteId(s))!);
          }
        }
        expect(volleyPx, `${weaponId} Lv${level} volley`).toBeGreaterThan(prevVolleyPx);
        prevVolleyPx = volleyPx;
      }
    }
  });

  it('Emerald Prism Beam keeps exact height 92 (arc 32), period-24 seamless tiling across 72 px pitch, and >= 90% continuity', () => {
    for (const id of [
      'shot_beam_lv1',
      'shot_beam_lv2',
      'shot_beam_lv3',
      'shot_beam_lv4',
      'shot_beam_lv5',
      'shot_beam_lv6',
      'shot_beam_wing',
      'shot_beam_rail',
    ] as const) {
      const s = weaponSprites.get(id)!;
      expect(s.height, id).toBe(92);
      // Seamless period-24 tiling: row y equals row y + 72 (shot pitch at 2×) for all overlap rows y ∈ [0..19]
      for (let y = 0; y < 20; y++) {
        for (let x = 0; x < s.width; x++) {
          const a = (y * s.width + x) * 4;
          const b = ((y + 72) * s.width + x) * 4;
          expect(
            [s.rgba[a], s.rgba[a + 1], s.rgba[a + 2], s.rgba[a + 3]],
            `${id} tile mismatch at (${x},${y}) vs (${x},${y + 72})`,
          ).toEqual([s.rgba[b], s.rgba[b + 1], s.rgba[b + 2], s.rgba[b + 3]]);
        }
      }
    }
    expect(weaponSprites.get('shot_beam_arc')!.height).toBe(32);

    // Continuity & nose anchor check on native 2× mask
    const mask = new Uint8Array(PLAYFIELD_W * PLAYFIELD_H);
    const sim = createFireSim(0xb3a);
    const cooldown = [0, 0];
    const p = sim.world.players[0]!;
    const muzzleY = 330;
    p.x = p.prevX = 135 * FX_SCALE;
    p.y = p.prevY = muzzleY * FX_SCALE;
    const lanes = WEAPONS.wpn_beam.tiers[3]!.emitters.map((em) => 135 + (em.offsetXFx ?? 0) / FX_SCALE);
    for (let t = 0; t < 45; t++) {
      fireTick(sim, 'wpn_beam', null, 4, cooldown, [0]);
      if (t < 33) continue;
      for (const a of [0, 0.5, 1]) {
        const shots = samplePlayerShots(sim.world.pools.playerShots, a, sim.samples);
        rasterizePlayerVfxMask(shots, bakedWeaponsAsMap, mask);
        const noseRow = Math.floor(p.y / FX_SCALE) - MUZZLE_NOSE_DY;
        let below = 0;
        for (let i = Math.max(0, noseRow) * PLAYFIELD_W; i < mask.length; i++) below += mask[i] ?? 0;
        expect(below, `beam below nose at t=${t} a=${a}`).toBe(0);

        rasterizePlayerVfxMask(composedSamples(sim, a), bakedWeaponsAsMap, mask);
        for (const laneX of lanes) {
          let lit = 0;
          for (let y = 0; y < muzzleY; y++) if (mask[y * PLAYFIELD_W + Math.round(laneX)] === 1) lit++;
          expect(lit / muzzleY, `Lv4 lane ${laneX} t${t} a${a}`).toBeGreaterThanOrEqual(0.9);
        }
      }
    }
  });

  it('ALL 3 weapons at 2P Lv 4 stay strictly <= 35% (136,080 render px): Flame < 25% (< 97,200), Beam < 28%', () => {
    const worstRenderPx = (weaponId: WeaponId, evolutionId: EvolutionId | null): number => {
      const sim = createFireSim(0x35);
      const cooldown = [0, 0];
      let worst = 0;
      for (let t = 0; t < 180; t++) {
        sweepPilots(sim.world, t);
        fireTick(sim, weaponId, evolutionId, 4, cooldown, [0, 1]);
        for (const a of [0, 0.5, 1]) {
          const cov = measurePlayerVfxCoverage(composedSamples(sim, a), bakedWeaponsAsMap);
          expect(cov.withinBudget, `${weaponId} t=${t} a=${a}`).toBe(true);
          worst = Math.max(worst, cov.coveredRenderPx);
        }
      }
      return worst;
    };

    const spreadPx = worstRenderPx('wpn_spread', null);
    const flamePx = worstRenderPx('wpn_flame', null);
    const backdraftPx = worstRenderPx('wpn_flame', 'evol_flame_backdraft');
    const beamPx = worstRenderPx('wpn_beam', null);

    expect(spreadPx).toBeLessThanOrEqual(PLAYER_FIRE_MAX_COVERAGE_RENDER_PX);
    expect(flamePx).toBeLessThan(97_200);
    expect(flamePx / RENDER_AREA_PX).toBeLessThan(0.25);
    expect(backdraftPx).toBeLessThan(97_200);
    expect(backdraftPx / RENDER_AREA_PX).toBeLessThan(0.25);
    expect(beamPx / RENDER_AREA_PX).toBeLessThan(0.28);

    // Beam Lv 1 → 4 monotonic opaque pixel growth & distinct animation frames
    for (let i = 1; i < 4; i++) {
      const prev = weaponSprites.get(`shot_beam_lv${i}`)!;
      const curr = weaponSprites.get(`shot_beam_lv${i + 1}`)!;
      expect(opaqueCount(curr)).toBeGreaterThan(opaqueCount(prev));
    }
    expect(
      Buffer.from(weaponSprites.get('shot_flame_lv3')!.rgba).equals(
        Buffer.from(weaponSprites.get('shot_flame_lv3_alt')!.rgba),
      ),
    ).toBe(false);
    expect(
      Buffer.from(weaponSprites.get('shot_flame_tip_0')!.rgba).equals(
        Buffer.from(weaponSprites.get('shot_flame_tip_1')!.rgba),
      ),
    ).toBe(false);
    expect(
      Buffer.from(weaponSprites.get('fx_beam_splash_0')!.rgba).equals(
        Buffer.from(weaponSprites.get('fx_beam_splash_1')!.rgba),
      ),
    ).toBe(false);
    expect(
      Buffer.from(weaponSprites.get('fx_beam_splash_1')!.rgba).equals(
        Buffer.from(weaponSprites.get('fx_beam_splash_2')!.rgba),
      ),
    ).toBe(false);
  });

  it('1× scaled L4 coverage enforces exact native 540×720 budget (136,080 passes, 136,082 fails, 5 native px -> coveredPx === 2)', () => {
    const make1x = (id: SpriteId, w: number, h: number, litCoords: readonly (readonly [number, number])[]): RawBakedSprite => {
      const rgba = new Uint8ClampedArray(w * h * 4);
      for (const [x, y] of litCoords) {
        const o = (y * w + x) * 4;
        rgba[o] = 255;
        rgba[o + 1] = 160;
        rgba[o + 2] = 40;
        rgba[o + 3] = 255;
      }
      return { id, width: w, height: h, pixelScale: 1, anchorX: 0, anchorY: 0, layer: 'L4_PlayerFire', rgba };
    };
    const make1xRect = (id: SpriteId, w: number, h: number, litCount: number): RawBakedSprite => {
      const rgba = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < litCount; i++) {
        rgba[i * 4] = 255;
        rgba[i * 4 + 1] = 160;
        rgba[i * 4 + 2] = 40;
        rgba[i * 4 + 3] = 255;
      }
      return { id, width: w, height: h, pixelScale: 1, anchorX: 0, anchorY: 0, layer: 'L4_PlayerFire', rgba };
    };
    const makeSample = (id: SpriteId, x: number, y: number, scaleX = 1, scaleY = 1): PlayerShotRenderSample => ({
      spriteId: id,
      pilot: 0,
      x,
      y,
      scaleX,
      scaleY,
      minTop: -Infinity,
      maxBottom: null,
    });

    // 1. Exact 136,080 native render px (270×126 = 34,020 logical px × 4) passes with withinBudget: true
    const passMap = new Map<SpriteId, RawBakedSprite>([
      ['shot_flame_lv4', make1xRect('shot_flame_lv4', PLAYFIELD_W, 126, 34_020)],
    ]);
    const cPass = measurePlayerVfxCoverage([makeSample('shot_flame_lv4', 0, 0)], passMap);
    expect(cPass.coveredRenderPx).toBe(136_080);
    expect(cPass.coveredPx).toBe(34_020);
    expect(cPass.withinBudget).toBe(true);

    // 2. 1× scaled shot reaching 136,082 native render px MUST fail (withinBudget: false)!
    //    Base: 34,019 logical px = 136,076 native px.
    //    Scaled 3×1 1× sprite with scaleX = 4/3 (logical w=4, native w=8) and texel (0,0) lit:
    //    on 270×360 logical mask it hits 1 px (old shortcut: 34,019 + 1 = 34,020 -> FALSE PASS!),
    //    while on native 540×720 it hits 3×2 = 6 native px (136,076 + 6 = 136,082 -> FAIL!).
    const failMap = new Map<SpriteId, RawBakedSprite>([
      ['shot_flame_lv4', make1xRect('shot_flame_lv4', PLAYFIELD_W, 126, 34_019)],
      ['shot_flame_lv1', make1x('shot_flame_lv1', 3, 1, [[0, 0]])],
    ]);
    const cFail = measurePlayerVfxCoverage(
      [makeSample('shot_flame_lv4', 0, 0), makeSample('shot_flame_lv1', 0, 200, 4 / 3, 1)],
      failMap,
    );
    expect(cFail.coveredRenderPx).toBe(136_082);
    expect(cFail.coveredPx).toBe(34_021);
    expect(cFail.withinBudget).toBe(false);

    // 3. 5 native render px from a scaled 1× sprite yields coveredPx === Math.ceil(5 / 4) === 2
    //    5×5 1× sprite scaled to 3×3 logical (6×6 native): texels at u/v ∈ {0, 1, 3, 4} map to 1×1 native px each!
    const fiveMap = new Map<SpriteId, RawBakedSprite>([
      [
        'shot_spread_lv1',
        make1x('shot_spread_lv1', 5, 5, [
          [0, 0],
          [1, 0],
          [3, 0],
          [4, 0],
          [0, 1],
        ]),
      ],
    ]);
    const cFive = measurePlayerVfxCoverage([makeSample('shot_spread_lv1', 10, 10, 3 / 5, 3 / 5)], fiveMap);
    expect(cFive.coveredRenderPx).toBe(5);
    expect(cFive.coveredPx).toBe(2);
    expect(cFive.withinBudget).toBe(true);
  });

  it('Shark Fire Lv 4–6 blaze vivid orange-gold with zero cobalt cap, Backdraft Lv 4–6 keep cobalt crest, and Beam Lv 6 keeps 2px hot spine + 7-lane <= 38 px/pilot cap', () => {
    const FL = WEAPON.flame;
    const BM = WEAPON.beam;
    for (const fid of ['shot_flame_lv4', 'shot_flame_lv5', 'shot_flame_lv6'] as const) {
      const flame = weaponSprites.get(fid)!;
      let body = 0;
      let orange = 0;
      let hotWhite = 0;
      let cobalt = 0;
      for (const [r, g, b] of opaquePixels(flame)) {
        const hex = (r << 16) | (g << 8) | b;
        if (hex === FL.cobalt || hex === FL.cobaltHi) cobalt++;
        if (hex === FL.deep) continue;
        body++;
        if (hex === FL.outer || hex === FL.mid) orange++;
        if (hex === FL.hot || hex === FL.white) hotWhite++;
      }
      expect(cobalt, fid).toBe(0);
      expect(orange / body, fid).toBeGreaterThanOrEqual(0.5);
      expect(hotWhite / body, fid).toBeLessThanOrEqual(0.25);
    }

    const backdraft6 = weaponSprites.get('shot_flame_backdraft_lv6')!;
    let bdCobalt = 0;
    for (const [r, g, b] of opaquePixels(backdraft6)) {
      const hex = (r << 16) | (g << 8) | b;
      if (hex === FL.cobalt || hex === FL.cobaltHi) bdCobalt++;
    }
    expect(bdCobalt).toBeGreaterThan(0);

    const beam6 = weaponSprites.get('shot_beam_lv6')!;
    let midPx = 0;
    let hotPx = 0;
    for (const [r, g, b] of opaquePixels(beam6)) {
      const hex = (r << 16) | (g << 8) | b;
      if (hex === BM.mid) midPx++;
      if (hex === BM.hot) hotPx++;
    }
    // Saturated BM.mid stays dominant over narrow 2px BM.hot core on max-tier Lv 6 beam
    expect(midPx).toBeGreaterThan(hotPx * 2);

    // 7-lane Lv 6 Beam hard-cap: core <= 12 px, inner <= 6 px, outer <= 4 px, total <= 38 px/pilot!
    const coreLogicalW = weaponSprites.get('shot_beam_lv6')!.width / 2;
    const innerLogicalW = weaponSprites.get('shot_beam_lv1')!.width / 2;
    const outerLogicalW = weaponSprites.get('shot_beam_wing')!.width / 2;
    expect(coreLogicalW).toBeLessThanOrEqual(12);
    expect(innerLogicalW).toBeLessThanOrEqual(6);
    expect(outerLogicalW).toBeLessThanOrEqual(4);
    expect(coreLogicalW + 2 * innerLogicalW + 4 * outerLogicalW).toBeLessThanOrEqual(38);
  });

  it('v0.4 worst-case static 2P Lv 6 coverage stays strictly <= 35% (136,080 render px) across ALL 5 weapons (7-lane Beam, 13-fan Spread, 6-plume Flame, Seeker, Rail)', () => {
    const test2pLv6 = (samples: PlayerShotRenderSample[], label: string): number => {
      const cov = measurePlayerVfxCoverage(samples, bakedWeaponsAsMap);
      expect(cov.withinBudget, `${label} cov=${(cov.coverageRatio * 100).toFixed(2)}%`).toBe(true);
      expect(cov.coveredRenderPx, label).toBeLessThanOrEqual(PLAYER_FIRE_MAX_COVERAGE_RENDER_PX);
      return cov.coverageRatio;
    };

    // 1. Worst static 2P 7-lane Lv 6 Beam (both pilots parked at y=330, full screen height + 6 arc bolts each)
    const beamSamples: PlayerShotRenderSample[] = [];
    const laneSpec: readonly (readonly [number, SpriteId])[] = [
      [0, 'shot_beam_lv6'],
      [-10, 'shot_beam_lv1'],
      [10, 'shot_beam_lv1'],
      [-19, 'shot_beam_wing'],
      [19, 'shot_beam_wing'],
      [-27, 'shot_beam_wing'],
      [27, 'shot_beam_wing'],
    ];
    for (const [pilot, px] of [
      [0, 90],
      [1, 180],
    ] as const) {
      for (const [dx, id] of laneSpec) {
        for (let y = 18; y <= 318; y += 36) {
          beamSamples.push({ spriteId: id, pilot, x: px + dx, y, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: 322 });
        }
      }
      beamSamples.push({ spriteId: 'fx_muzzle_beam', pilot, x: px, y: 322, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
      for (let a = 0; a < 6; a++) {
        beamSamples.push({ spriteId: 'fx_arc_bolt', pilot, x: px + (a - 2.5) * 14, y: 120 + a * 18, scaleX: 1, scaleY: 1.4, minTop: -Infinity, maxBottom: null, rotation: 0.4 * a });
      }
    }
    const beamRatio = test2pLv6(beamSamples, '2P Lv6 7-lane Beam + 12 Arcs');
    expect(beamRatio).toBeLessThanOrEqual(0.35);

    // 2. Worst static 2P 13-fan Lv 6 Spread
    const spreadSamples: PlayerShotRenderSample[] = [];
    for (const [pilot, px] of [
      [0, 90],
      [1, 180],
    ] as const) {
      for (let row = 0; row < 8; row++) {
        const y = 310 - row * 40;
        spreadSamples.push({ spriteId: 'shot_spread_lv6', pilot, x: px, y, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
        for (let k = 1; k <= 6; k++) {
          const dx = k * (6 + row * 3);
          spreadSamples.push({ spriteId: 'shot_spread_lv6_side', pilot, x: px - dx, y: y + k * 2, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
          spreadSamples.push({ spriteId: 'shot_spread_lv6_side', pilot, x: px + dx, y: y + k * 2, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
        }
      }
      spreadSamples.push({ spriteId: 'fx_muzzle_spread', pilot, x: px, y: 322, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
    }
    test2pLv6(spreadSamples, '2P Lv6 13-fan Spread');

    // 3. Worst static 2P Lv 6 Shark Fire (6 plumes, 250 px hard cap)
    const flameSamples: PlayerShotRenderSample[] = [];
    for (const [pilot, px] of [
      [0, 90],
      [1, 180],
    ] as const) {
      for (let row = 0; row < 6; row++) {
        const y = 312 - row * 40;
        const t = row / 5;
        for (const dx of [-24, -14, -5, 5, 14, 24]) {
          flameSamples.push({ spriteId: 'shot_flame_lv6', pilot, x: px + dx * (0.5 + 0.5 * t), y, scaleX: 1 + 0.35 * t, scaleY: 1 + 0.25 * t, minTop: 80, maxBottom: null });
        }
      }
      flameSamples.push({ spriteId: 'fx_muzzle_flame', pilot, x: px, y: 322, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
    }
    test2pLv6(flameSamples, '2P Lv6 Shark Fire');

    // 4. Worst static 2P Lv 6 Volt-Seeker Swarm (nose-rotated seekers + straight needles)
    const seekerSamples: PlayerShotRenderSample[] = [];
    for (const [pilot, px] of [
      [0, 90],
      [1, 180],
    ] as const) {
      for (let row = 0; row < 8; row++) {
        const y = 310 - row * 38;
        seekerSamples.push({ spriteId: 'shot_seeker_needle_lv6', pilot, x: px - 6, y, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
        seekerSamples.push({ spriteId: 'shot_seeker_needle_lv6', pilot, x: px + 6, y, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
        for (let k = 0; k < 6; k++) {
          seekerSamples.push({
            spriteId: 'shot_seeker_lv6',
            pilot,
            x: px + (k - 2.5) * 18,
            y: y + (k & 1) * 10,
            scaleX: 1,
            scaleY: 1,
            minTop: -Infinity,
            maxBottom: null,
            rotation: (k - 2.5) * 0.22,
          });
        }
      }
      seekerSamples.push({ spriteId: 'fx_muzzle_seeker', pilot, x: px, y: 322, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
    }
    test2pLv6(seekerSamples, '2P Lv6 Volt-Seeker');

    // 5. Worst static 2P Lv 6 Cobalt Hyper-Rail (Hyper-Sabot + escort darts)
    const railSamples: PlayerShotRenderSample[] = [];
    for (const [pilot, px] of [
      [0, 90],
      [1, 180],
    ] as const) {
      for (let row = 0; row < 5; row++) {
        const y = 300 - row * 64;
        railSamples.push({
          spriteId: row % 4 === 0 ? 'shot_rail_hyper' : 'shot_rail_lv6',
          pilot,
          x: px,
          y,
          scaleX: 1,
          scaleY: 1,
          minTop: -Infinity,
          maxBottom: null,
        });
        railSamples.push({ spriteId: 'shot_rail_dart_lv6', pilot, x: px - 12, y: y + 6, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
        railSamples.push({ spriteId: 'shot_rail_dart_lv6', pilot, x: px + 12, y: y + 6, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
      }
      railSamples.push({ spriteId: 'fx_muzzle_rail', pilot, x: px, y: 322, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
    }
    test2pLv6(railSamples, '2P Lv6 Cobalt Hyper-Rail');
  });

  it('Astra P0-4: real stepWorld -> samplePlayerShots Lv 1..6 wpn_beam renders every core sprite shot_beam_lv1..6 and static 2P Lv 6 stays <= 35%', () => {
    for (const lvl of [1, 2, 3, 4, 5, 6] as const) {
      const beamLoadout: ResolvedPilotLoadout = {
        ...LOADOUT,
        primaryWeaponId: 'wpn_beam',
        primaryEvolutionId: null,
        wingman: lvl === 6 ? { moduleId: 'mod_wing_flank_turrets', tier: 'prototype' } : null,
        wingmanKind: lvl === 6 ? 'flank_turrets' : 'none',
        flags: lvl === 6 ? LOADOUT.flags | LOADOUT_FLAG.FLANK_TURRETS : LOADOUT.flags,
      };
      const world = createWorldState({
        contentHash: 0,
        runSeed: 0x0600 + lvl,
        mode: 'coop',
        sectorId: 'sec_1_emerald_foothills',
        sectorIndex: 0,
        loadouts: [beamLoadout, beamLoadout],
        startWeaponLevel: lvl,
        initialAutofire: [true, true],
        initialRerolls: [0, 0],
      });
      world.players[0]!.x = world.players[0]!.prevX = 84 * FX_SCALE;
      world.players[0]!.y = world.players[0]!.prevY = 318 * FX_SCALE;
      world.players[1]!.x = world.players[1]!.prevX = 186 * FX_SCALE;
      world.players[1]!.y = world.players[1]!.prevY = 318 * FX_SCALE;
      for (const p of world.players) {
        p.weaponLevel = lvl;
        p.iFrames = 999;
        if (lvl === 6) {
          p.hammers.push({ weaponId: 'wpn_beam', hammerId: 'ham2_beam_overpierce' });
        }
      }

      const vfx = new VfxSystem(0x0600 + lvl);
      const samples: PlayerShotRenderSample[] = [];
      let sawCore = false;
      const expectedCoreId: SpriteId = `shot_beam_lv${lvl}`;
      const steps = lvl === 6 ? 36 : 8;
      for (let t = 0; t < steps; t++) {
        stepWorld(world, INPUT_BIT.FIRE, INPUT_BIT.FIRE, CONTENT_REGISTRY);
        vfx.ingestEvents(world.events, world);
        vfx.observeWorld(world);
        vfx.step();
        if (lvl === 6 && t >= 20) {
          for (const pilot of [0, 1] as const) {
            for (let c = 0; c < MAX_ARC_BOLTS_PER_PILOT; c++) {
              vfx.spawnArcBolt(pilot, 40 + pilot * 110 + c * 10, 90, 72 + pilot * 110 + c * 10, 68);
            }
          }
        }
        samplePlayerShots(world.pools.playerShots, 1, samples, world.players);
        appendMuzzleSamples(vfx, world, 1, samples);
        appendArcBoltSamples(vfx, samples);
        if (samples.some((sm) => sm.spriteId === expectedCoreId)) sawCore = true;
        if (lvl === 6 && t >= 24) {
          const cov = measurePlayerVfxCoverage(samples, bakedWeaponsAsMap);
          expect(cov.coveredRenderPx, `real stepWorld 2P Lv6 Beam tick ${t}`).toBeLessThanOrEqual(
            PLAYER_FIRE_MAX_COVERAGE_RENDER_PX,
          );
          expect(cov.withinBudget).toBe(true);
        }
      }
      expect(sawCore, `real stepWorld Lv ${lvl} wpn_beam must render ${expectedCoreId}`).toBe(true);
    }
  });
});

describe('Wave 2 (WT2B) — Craft Anti-Flatness, Sovereign L6 Bullets & Exact Hitbox Core', () => {
  it('multi-stage pyro fireballs & pickups achieve rich >= 4-level tonal depth and distinct animation frames', () => {
    for (const id of [
      'fx_explosion_sm_1',
      'fx_explosion_sm_2',
      'fx_explosion_lg_1',
      'fx_explosion_lg_2',
      'pickup_p',
      'pickup_medal',
      'pickup_bomb',
      'pickup_blueprint',
    ]) {
      const s = terrainFxSprites.get(id)!;
      const steps = new Set<number>();
      let minV = 1;
      let maxV = 0;
      for (const [r, g, b] of opaquePixels(s)) {
        const v = rgbToHsv(r, g, b).v;
        steps.add(Math.round(v * 100));
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
      expect(steps.size, `${id} brightness steps`).toBeGreaterThanOrEqual(4);
      expect(maxV - minV, `${id} tonal value delta`).toBeGreaterThanOrEqual(0.25);
    }

    // Distinct animated VFX frames
    for (const seq of [
      ['fx_explosion_sm_0', 'fx_explosion_sm_1', 'fx_explosion_sm_2', 'fx_explosion_sm_3', 'fx_explosion_sm_4'],
      ['fx_explosion_lg_0', 'fx_explosion_lg_1', 'fx_explosion_lg_2', 'fx_explosion_lg_3', 'fx_explosion_lg_4', 'fx_explosion_lg_5'],
      ['fx_water_geyser_0', 'fx_water_geyser_1', 'fx_water_geyser_2', 'fx_water_geyser_3'],
      ['fx_debris_plate_0', 'fx_debris_plate_1', 'fx_debris_plate_2'],
      ['fx_steam_jet_0', 'fx_steam_jet_1', 'fx_steam_jet_2'],
      ['rescue_beacon_0', 'rescue_beacon_1'],
      ['pickup_p', 'pickup_p_glint'],
      ['train_flatcar_0', 'train_flatcar_1'],
    ] as const) {
      for (let i = 1; i < seq.length; i++) {
        expect(
          Buffer.from(terrainFxSprites.get(seq[i]!)!.rgba).equals(Buffer.from(terrainFxSprites.get(seq[i - 1]!)!.rgba)),
          `${seq[i]} differs from ${seq[i - 1]}`,
        ).toBe(false);
      }
    }
  });
  it('armored freight train & charred husks achieve >= 4 brightness steps, >= 0.12 value delta & valid normal maps', () => {
    const craftUnits = [
      'train_loco',
      'train_flatcar_0',
      'train_flatcar_1',
      'husk_tank_light',
      'husk_tank_heavy',
      'husk_bunker',
      'husk_depot',
      'husk_convoy',
    ];
    for (const id of craftUnits) {
      const s = terrainFxSprites.get(id)!;
      expect(s.normalRgba?.length, `${id} normalRgba`).toBe(s.width * s.height * 4);
      const steps = new Set<number>();
      let minV = 1;
      let maxV = 0;
      for (const [r, g, b] of opaquePixels(s)) {
        const v = rgbToHsv(r, g, b).v;
        steps.add(Math.round(v * 100));
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
      expect(steps.size, `${id} brightness steps`).toBeGreaterThanOrEqual(4);
      expect(maxV - minV, `${id} tonal value delta`).toBeGreaterThanOrEqual(0.12);
    }
  });

  it('sovereign L6 bullets: exact 6 IDs, UNLIT, white >= 16, magenta >= 32, dark >= 36, _hc dark > base + 32', () => {
    expect(bulletSprites.map((b) => b.id).sort()).toEqual([
      'bullet_enemy_diamond',
      'bullet_enemy_diamond_hc',
      'bullet_enemy_needle',
      'bullet_enemy_needle_hc',
      'bullet_enemy_orb',
      'bullet_enemy_orb_hc',
    ]);

    const darkCounts = new Map<string, number>();
    for (const b of bulletSprites) {
      // Sovereign L6 bullets are UNLIT: no normal map, no emissive map
      expect(b.normalRgba, `${b.id} must not have normalRgba`).toBeUndefined();
      expect(b.emissiveRgba, `${b.id} must not have emissiveRgba`).toBeUndefined();

      let white = 0;
      let magenta = 0;
      let dark = 0;
      for (const [r, g, bl] of opaquePixels(b)) {
        if (isWhite(r, g, bl)) white++;
        else if (isMagenta(r, g, bl)) magenta++;
        else if (isDark(r, g, bl)) dark++;
      }
      expect(white, `${b.id} white core`).toBeGreaterThanOrEqual(16);
      expect(magenta, `${b.id} magenta body`).toBeGreaterThanOrEqual(32);
      expect(dark, `${b.id} dark outline`).toBeGreaterThanOrEqual(36);
      darkCounts.set(b.id, dark);
    }

    for (const shape of ['orb', 'diamond', 'needle'] as const) {
      const baseDark = darkCounts.get(`bullet_enemy_${shape}`)!;
      const hcDark = darkCounts.get(`bullet_enemy_${shape}_hc`)!;
      expect(hcDark, `${shape} _hc dark delta`).toBeGreaterThan(baseDark + 32);
    }
  });

  it('hitbox_p1 & hitbox_p2 carry an EXACT 8×8 = 64 pure-white #ffffff center core', () => {
    for (const id of ['hitbox_p1', 'hitbox_p2'] as const) {
      const s = terrainFxSprites.get(id)!;
      expect(s.layer).toBe('L7_PlayerHitboxes');
      expect([s.width, s.height]).toEqual([12, 12]);
      let white = 0;
      for (const [r, g, b] of opaquePixels(s)) {
        if (isWhite(r, g, b)) white++;
      }
      expect(white, `${id} pure-white pixels`).toBe(64);
    }
  });
});
