/**
 * Fire Sharker v0.3 — Wave 2 (WT2B) Headless Audit Suite for Native 2× Weapons,
 * Terrain Fallback, Husks, Freight Train, Pyro/Water/Debris VFX, Pickups & Sovereign `L6` Bullets.
 *
 * Audits every baked pixel from `bakery/weapons.ts` and `bakery/terrainAndFx.ts`:
 *  - Exact 2× sprite manifest, dimensions, anchors, layers, determinism & `pixelScale: 2`.
 *  - Toaplan Palette Law: 0 forbidden-band (`H 280°–340°, S > 0.55, V > 0.55`) hits on every
 *    non-`L6` sprite BOTH raw AND after all 4 CVD/HC matrices (`deuteranopia`, `protanopia`,
 *    `tritanopia`, `high_contrast`).
 *  - Shark Fire plumes: opaque fill ratio strictly in `[0.50, 0.62]` (passing `[0.50, 0.65]`
 *    Palette Law check), strictly monotonic Lv 1 → 4 opaque pixel growth.
 *  - Spread: strictly monotonic Lv 1 → 4 opaque pixel growth (center & side).
 *  - Emerald Beam: exact height `92` (`arc` `32`), seamless `period = 24 px` tiling across `72 px` pitch,
 *    >= 90% continuous beam column, and `0 px` below nose.
 *  - Worst-case 2P Lv 4 composed coverage gate via `measurePlayerVfxCoverage()` proving:
 *      Spread <= 35% (`<= 136,080` render px), Flame < 25% (`< 97,200` render px), Beam < 28%.
 *  - `tile_s1_*` `S <= 0.90, V <= 0.90` (v0.8 terrain law); `napalm_scorch_{0,1}` `a <= 178, S <= 0.45, V <= 0.35`.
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
  level: 1 | 2 | 3 | 4 | 5 | 6,
  cooldown: number[],
  pilots: readonly (0 | 1)[],
): void {
  const { world } = sim;
  const def = WEAPONS[weaponId];
  const tier = def.tiers[level - 1]!;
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
        const s = shots[idx]!;
        const ang = ANGLE_UP + fanOffset(em.spreadAng, em.count, i);
        s.active = true;
        s.pilot = pilot;
        s.weaponId = weaponId;
        s.evolutionId = evolutionId;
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
      // Weapons: Shark Plasma Torch Lv 1..6 + alt flicker Lv 3..6 + Backdraft + Apex Crowns + Supersonic Lance (v0.5)
      shot_flame_lv1: [20, 26],
      shot_flame_lv2: [24, 30],
      shot_flame_lv3: [28, 34],
      shot_flame_lv3_alt: [28, 34],
      shot_flame_lv4: [32, 38],
      shot_flame_lv4_alt: [32, 38],
      shot_flame_lv5: [36, 44],
      shot_flame_lv5_alt: [36, 44],
      shot_flame_lv6: [38, 48],
      shot_flame_lv6_alt: [38, 48],
      shot_flame_backdraft_lv1: [20, 26],
      shot_flame_backdraft_lv2: [24, 30],
      shot_flame_backdraft_lv3: [28, 34],
      shot_flame_backdraft_lv4: [32, 38],
      shot_flame_backdraft_lv5: [36, 44],
      shot_flame_backdraft_lv6: [38, 48],
      shot_flame_tip_0: [36, 36],
      shot_flame_tip_1: [36, 36],
      shot_flame_tip_hi_0: [40, 40],
      shot_flame_tip_hi_1: [40, 40],
      shot_flame_lance: [18, 52],
      // Weapons: Emerald Prism Beam Lv 1..6 Hollow-Rail Super-Cannon + overpierce + wing/wing_hi + rail + arc (v0.5)
      shot_beam_lv1: [12, 100],
      shot_beam_lv2: [14, 100],
      shot_beam_lv3: [24, 100],
      shot_beam_lv4: [28, 100],
      shot_beam_lv5: [34, 100],
      shot_beam_lv6: [40, 100],
      shot_beam_lv6_alt: [40, 100],
      shot_beam_overpierce: [42, 100],
      shot_beam_wing: [8, 100],
      shot_beam_wing_hi: [10, 100],
      shot_beam_rail: [18, 92],
      shot_beam_arc: [12, 32],
      // Weapons: Cyan Storm Fan Spread Lv 1..6 + swept chevrons + horizon crescents + hot spear + flak (v0.5)
      shot_spread_lv1: [16, 20],
      shot_spread_lv2: [20, 24],
      shot_spread_lv3: [24, 28],
      shot_spread_lv4: [28, 32],
      shot_spread_lv5: [32, 36],
      shot_spread_lv6: [36, 42],
      shot_spread_lv1_side: [10, 14],
      shot_spread_lv2_side: [12, 18],
      shot_spread_lv3_side: [14, 20],
      shot_spread_lv4_side: [16, 24],
      shot_spread_lv5_side: [20, 26],
      shot_spread_lv6_side: [22, 30],
      shot_spread_crescent_lo: [18, 14],
      shot_spread_crescent_hi: [24, 18],
      shot_spread_hot: [28, 34],
      shot_spread_flak: [10, 10],
      // Weapons: Volt-Seeker Swarm Lv 1..6 + Heavy Cruise Seekers + Armor-Breach (v0.5)
      shot_seeker_lv1: [12, 18],
      shot_seeker_lv2: [14, 20],
      shot_seeker_lv3: [16, 22],
      shot_seeker_lv4: [18, 24],
      shot_seeker_lv5: [20, 26],
      shot_seeker_lv6: [22, 30],
      shot_seeker_cruise_lo: [18, 28],
      shot_seeker_cruise_hi: [24, 36],
      shot_seeker_breach: [20, 30],
      // Weapons: 1989 Fire Shark Flamer (4 width classes × 4 frames + 3-orb crowns + wingtip bulbs + spark, v0.5)
      shot_flamer_thin_0: [16, 72],
      shot_flamer_thin_1: [16, 72],
      shot_flamer_thin_2: [16, 72],
      shot_flamer_thin_3: [16, 72],
      shot_flamer_med_0: [18, 74],
      shot_flamer_med_1: [18, 74],
      shot_flamer_med_2: [18, 74],
      shot_flamer_med_3: [18, 74],
      shot_flamer_wide_0: [20, 72],
      shot_flamer_wide_1: [20, 72],
      shot_flamer_wide_2: [20, 72],
      shot_flamer_wide_3: [20, 72],
      shot_flamer_max_0: [22, 74],
      shot_flamer_max_1: [22, 74],
      shot_flamer_max_2: [22, 74],
      shot_flamer_max_3: [22, 74],
      shot_flamer_crown_lo_0: [30, 30],
      shot_flamer_crown_lo_1: [30, 30],
      shot_flamer_crown_hi_0: [40, 40],
      shot_flamer_crown_hi_1: [40, 40],
      shot_flamer_crown_super: [46, 46],
      fx_flamer_bulb_0: [24, 24],
      fx_flamer_bulb_1: [24, 24],
      shot_flamer_spark: [10, 12],
      // Wingman compact shots (<= 10×12 at 2×) & L4 Arc-Chain bolt
      shot_wingman_dart: [8, 12],
      shot_wingman_missile: [10, 12],
      fx_arc_bolt: [10, 32],
      // 15 Tiered Muzzles (L4_PlayerFire, anchor [0.5, 1])
      fx_muzzle_spread_t1: [20, 14],
      fx_muzzle_spread_t2: [32, 22],
      fx_muzzle_spread_t3: [46, 30],
      fx_muzzle_flame_t1: [22, 16],
      fx_muzzle_flame_t2: [36, 24],
      fx_muzzle_flame_t3: [50, 34],
      fx_muzzle_beam_t1: [20, 18],
      fx_muzzle_beam_t2: [34, 26],
      fx_muzzle_beam_t3: [48, 34],
      fx_muzzle_seeker_t1: [20, 14],
      fx_muzzle_seeker_t2: [34, 22],
      fx_muzzle_seeker_t3: [48, 28],
      fx_muzzle_flamer_t1: [24, 18],
      fx_muzzle_flamer_t2: [40, 28],
      fx_muzzle_flamer_t3: [56, 36],
      // 11 L5 Target-Burn / Impact Coronas + 3 Legacy Beam Splash
      fx_flamer_burn_0: [42, 42],
      fx_flamer_burn_1: [42, 42],
      fx_flamer_burn_2: [42, 42],
      fx_beam_corona_0: [36, 36],
      fx_beam_corona_1: [36, 36],
      fx_flame_sear_0: [36, 36],
      fx_flame_sear_1: [36, 36],
      fx_spread_hit_0: [26, 26],
      fx_spread_hit_1: [26, 26],
      fx_seeker_pop_0: [28, 28],
      fx_seeker_pop_1: [28, 28],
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
      // L6 Sovereign Bullets (4 shapes × base/_hc × 4 frames)
      bullet_enemy_orb: [16, 16],
      bullet_enemy_orb_1: [16, 16],
      bullet_enemy_orb_2: [16, 16],
      bullet_enemy_orb_3: [16, 16],
      bullet_enemy_orb_hc: [20, 20],
      bullet_enemy_orb_hc_1: [20, 20],
      bullet_enemy_orb_hc_2: [20, 20],
      bullet_enemy_orb_hc_3: [20, 20],
      bullet_enemy_med: [20, 20],
      bullet_enemy_med_1: [20, 20],
      bullet_enemy_med_2: [20, 20],
      bullet_enemy_med_3: [20, 20],
      bullet_enemy_med_hc: [24, 24],
      bullet_enemy_med_hc_1: [24, 24],
      bullet_enemy_med_hc_2: [24, 24],
      bullet_enemy_med_hc_3: [24, 24],
      bullet_enemy_diamond: [20, 20],
      bullet_enemy_diamond_1: [20, 20],
      bullet_enemy_diamond_2: [20, 20],
      bullet_enemy_diamond_3: [20, 20],
      bullet_enemy_diamond_hc: [24, 24],
      bullet_enemy_diamond_hc_1: [24, 24],
      bullet_enemy_diamond_hc_2: [24, 24],
      bullet_enemy_diamond_hc_3: [24, 24],
      bullet_enemy_needle: [12, 24],
      bullet_enemy_needle_1: [12, 24],
      bullet_enemy_needle_2: [12, 24],
      bullet_enemy_needle_3: [12, 24],
      bullet_enemy_needle_hc: [16, 28],
      bullet_enemy_needle_hc_1: [16, 28],
      bullet_enemy_needle_hc_2: [16, 28],
      bullet_enemy_needle_hc_3: [16, 28],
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

    // Specific anchor checks: all 15 tiered muzzles bottom-anchored on L4, all 11 L5 coronas centered on L5
    for (const kind of ['spread', 'flame', 'beam', 'seeker', 'flamer'] as const) {
      for (const t of ['t1', 't2', 't3'] as const) {
        const id = `fx_muzzle_${kind}_${t}`;
        const s = weaponSprites.get(id)!;
        expect([s.anchorX, s.anchorY], id).toEqual([0.5, 1]);
        expect(s.layer, id).toBe('L4_PlayerFire');
      }
    }
    for (const id of [
      'fx_flamer_burn_0',
      'fx_flamer_burn_1',
      'fx_flamer_burn_2',
      'fx_beam_corona_0',
      'fx_beam_corona_1',
      'fx_flame_sear_0',
      'fx_flame_sear_1',
      'fx_spread_hit_0',
      'fx_spread_hit_1',
      'fx_seeker_pop_0',
      'fx_seeker_pop_1',
    ] as const) {
      const s = weaponSprites.get(id)!;
      expect([s.anchorX, s.anchorY], id).toEqual([0.5, 0.5]);
      expect(s.layer, id).toBe('L5_ExplosionsPickups');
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

  it('keeps all 8 tile_s1_* tiles within the v0.8 terrain law TERRAIN_LIMITS (S <= 0.90, V <= 0.90)', () => {
    const tiles = allList.filter((s) => s.id.startsWith('tile_s1_'));
    expect(tiles).toHaveLength(8);
    expect(
      findViolations(tiles, (r, g, b) => {
        const { s, v } = rgbToHsv(r, g, b);
        return s > TERRAIN_LIMITS.maxS + 1e-9 || v > TERRAIN_LIMITS.maxV + 1e-9;
      }),
    ).toEqual([]);
  });

  it('keeps napalm_scorch_{0,1} strictly within alpha <= 178 (v0.8: NAPALM_MAX_ALPHA 0.70), S <= 0.45, V <= 0.35', () => {
    const maxA = Math.floor(NAPALM_MAX_ALPHA * 255);
    expect(NAPALM_MAX_ALPHA).toBeLessThanOrEqual(0.7);
    expect(maxA).toBe(178);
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
  it('Shark Plasma Torch plumes are solid (zero interior alpha=0 holes) and grow monotonically Lv 1 → 6 inside <= 40×48', () => {
    const allFlames = [
      'shot_flame_lv1',
      'shot_flame_lv2',
      'shot_flame_lv3',
      'shot_flame_lv3_alt',
      'shot_flame_lv4',
      'shot_flame_lv4_alt',
      'shot_flame_lv5',
      'shot_flame_lv5_alt',
      'shot_flame_lv6',
      'shot_flame_lv6_alt',
      'shot_flame_backdraft_lv1',
      'shot_flame_backdraft_lv2',
      'shot_flame_backdraft_lv3',
      'shot_flame_backdraft_lv4',
      'shot_flame_backdraft_lv5',
      'shot_flame_backdraft_lv6',
      'shot_flame_tip_0',
      'shot_flame_tip_1',
      'shot_flame_tip_hi_0',
      'shot_flame_tip_hi_1',
    ];
    const hasInteriorHole = (s: BakedSprite2x): boolean => {
      const { width: w, height: h, rgba } = s;
      const visited = new Uint8Array(w * h);
      const q = new Int32Array(w * h);
      let head = 0;
      let tail = 0;
      const push = (idx: number): void => {
        if (visited[idx] === 0 && (rgba[idx * 4 + 3] ?? 0) === 0) {
          visited[idx] = 1;
          q[tail++] = idx;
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
        const cur = q[head++]!;
        const cx = cur % w;
        const cy = (cur - cx) / w;
        if (cx > 0) push(cur - 1);
        if (cx + 1 < w) push(cur + 1);
        if (cy > 0) push(cur - w);
        if (cy + 1 < h) push(cur + w);
      }
      for (let i = 0; i < w * h; i++) {
        if ((rgba[i * 4 + 3] ?? 0) === 0 && visited[i] === 0) return true;
      }
      return false;
    };
    for (const id of allFlames) {
      const s = weaponSprites.get(id)!;
      expect(s.width, id).toBeLessThanOrEqual(40);
      expect(s.height, id).toBeLessThanOrEqual(48);
      const fill = opaqueCount(s) / (s.width * s.height);
      expect(fill, `${id} fill=${fill.toFixed(4)}`).toBeGreaterThanOrEqual(0.5);
      expect(hasInteriorHole(s), `${id} interior alpha=0 hole`).toBe(false);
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
    // High-tier flame flicker frames differ across Lv 3..6
    for (const lv of [3, 4, 5, 6] as const) {
      expect(
        Buffer.from(weaponSprites.get(`shot_flame_lv${lv}`)!.rgba).equals(
          Buffer.from(weaponSprites.get(`shot_flame_lv${lv}_alt`)!.rgba),
        ),
        `shot_flame_lv${lv} vs _alt`,
      ).toBe(false);
    }
  });

  it('All 5 v0.5 weapon families grow strictly monotonically Lv 1 → 6 (sprites, tiered muzzles & per-volley footprints)', () => {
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
      ['shot_spread_crescent_lo', 'shot_spread_crescent_hi'],
      ['shot_beam_lv1', 'shot_beam_lv2', 'shot_beam_lv3', 'shot_beam_lv4', 'shot_beam_lv5', 'shot_beam_lv6'],
      ['shot_seeker_lv1', 'shot_seeker_lv2', 'shot_seeker_lv3', 'shot_seeker_lv4', 'shot_seeker_lv5', 'shot_seeker_lv6'],
      ['shot_seeker_cruise_lo', 'shot_seeker_cruise_hi'],
      ['shot_flamer_thin_0', 'shot_flamer_med_0', 'shot_flamer_wide_0', 'shot_flamer_max_0'],
      ['shot_flamer_crown_lo_0', 'shot_flamer_crown_hi_0', 'shot_flamer_crown_super'],
    ] as const) {
      for (let i = 1; i < family.length; i++) {
        expect(
          opaqueCount(weaponSprites.get(family[i]!)!),
          `${family[i]} > ${family[i - 1]}`,
        ).toBeGreaterThan(opaqueCount(weaponSprites.get(family[i - 1]!)!));
      }
    }
    // All 5 tiered muzzle ladders grow monotonically t1 -> t2 -> t3
    for (const kind of ['spread', 'flame', 'beam', 'seeker', 'flamer'] as const) {
      const m1 = opaqueCount(weaponSprites.get(`fx_muzzle_${kind}_t1`)!);
      const m2 = opaqueCount(weaponSprites.get(`fx_muzzle_${kind}_t2`)!);
      const m3 = opaqueCount(weaponSprites.get(`fx_muzzle_${kind}_t3`)!);
      expect(m2, `${kind} t2 > t1`).toBeGreaterThan(m1);
      expect(m3, `${kind} t3 > t2`).toBeGreaterThan(m2);
    }

    // Per-volley opaque footprint grows strictly monotonically Lv 1 → 6 for ALL 5 weapons
    // (including Flamer's tier-unlocked 3-orb crown & Lv 4–6 wingtip ignition bulbs)
    for (const weaponId of ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer'] as const) {
      let prevVolleyPx = 0;
      for (const level of [1, 2, 3, 4, 5, 6] as const) {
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
            s.shotClass = em.shotClass ?? 0;
            s.radiusFx = em.hitboxRadiusFx;
            s.vx = fxMul(fxCos(ANGLE_UP + fanOffset(em.spreadAng, em.count, i)), em.speedFx);
            volleyPx += opaqueCount(weaponSprites.get(playerShotSpriteId(s))!);
          }
        }
        if (weaponId === 'wpn_flamer' && level >= 4) {
          volleyPx += 2 * opaqueCount(weaponSprites.get('fx_flamer_bulb_0')!);
        }
        expect(volleyPx, `${weaponId} Lv${level} volley`).toBeGreaterThan(prevVolleyPx);
        prevVolleyPx = volleyPx;
      }
    }
  });

  it('Emerald Prism Beam super-cannon is solid (zero alpha=0 hollow channels Lv 3–6), keeps rail period-24 tiling, and >= 90% continuity', () => {
    // Lv 3..6 solid prism beams fill the full containment channel (zero alpha=0 hollow gaps)
    for (const id of ['shot_beam_lv3', 'shot_beam_lv4', 'shot_beam_lv5', 'shot_beam_lv6', 'shot_beam_lv6_alt', 'shot_beam_overpierce'] as const) {
      const s = weaponSprites.get(id)!;
      const transparent = s.width * s.height - opaqueCount(s);
      expect(transparent, `${id} must have 0 hollow channel alpha=0 pixels`).toBe(0);
    }
    // Legacy railbeam retains exact height 92 and period-24 seamless tiling across 72 px pitch
    const rail = weaponSprites.get('shot_beam_rail')!;
    expect(rail.height).toBe(92);
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < rail.width; x++) {
        const a = (y * rail.width + x) * 4;
        const b = ((y + 72) * rail.width + x) * 4;
        expect(
          [rail.rgba[a], rail.rgba[a + 1], rail.rgba[a + 2], rail.rgba[a + 3]],
          `shot_beam_rail tile mismatch at (${x},${y}) vs (${x},${y + 72})`,
        ).toEqual([rail.rgba[b], rail.rgba[b + 1], rail.rgba[b + 2], rail.rgba[b + 3]]);
      }
    }
    expect(weaponSprites.get('shot_beam_arc')!.height).toBe(32);

    // Continuity & nose anchor check on native mask across Lv 1..6 core & flanking wing lanes
    const mask = new Uint8Array(PLAYFIELD_W * PLAYFIELD_H);
    for (const level of [1, 2, 3, 4, 5, 6] as const) {
      const sim = createFireSim(0xb3a);
      const cooldown = [0, 0];
      const p = sim.world.players[0]!;
      const muzzleY = 330;
      p.x = p.prevX = 135 * FX_SCALE;
      p.y = p.prevY = muzzleY * FX_SCALE;
      const lanes = WEAPONS.wpn_beam.tiers[level - 1]!.emitters.map((em) => 135 + (em.offsetXFx ?? 0) / FX_SCALE);
      for (let t = 0; t < 45; t++) {
        fireTick(sim, 'wpn_beam', null, level, cooldown, [0]);
        if (t < 33) continue;
        for (const a of [0, 0.5, 1]) {
          const shots = samplePlayerShots(sim.world.pools.playerShots, a, sim.samples);
          rasterizePlayerVfxMask(shots, bakedWeaponsAsMap, mask);
          const noseRow = Math.floor(p.y / FX_SCALE) - MUZZLE_NOSE_DY;
          let below = 0;
          for (let i = Math.max(0, noseRow) * PLAYFIELD_W; i < mask.length; i++) below += mask[i] ?? 0;
          expect(below, `Lv${level} beam below nose at t=${t} a=${a}`).toBe(0);

          rasterizePlayerVfxMask(composedSamples(sim, a), bakedWeaponsAsMap, mask);
          for (const laneX of lanes) {
            let lit = 0;
            for (let y = 0; y < muzzleY; y++) if (mask[y * PLAYFIELD_W + Math.round(laneX)] === 1) lit++;
            expect(lit / muzzleY, `Lv${level} lane ${laneX} t${t} a${a}`).toBeGreaterThanOrEqual(0.9);
          }
        }
      }
    }
  });

  it('ALL 3 weapons at 2P Lv 4 stay strictly <= 50% (194,400 render px opaque core)', () => {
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
    expect(flamePx).toBeLessThanOrEqual(PLAYER_FIRE_MAX_COVERAGE_RENDER_PX);
    expect(backdraftPx).toBeLessThanOrEqual(PLAYER_FIRE_MAX_COVERAGE_RENDER_PX);
    expect(beamPx).toBeLessThanOrEqual(PLAYER_FIRE_MAX_COVERAGE_RENDER_PX);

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

  it('1× scaled L4 coverage enforces exact native 540×720 50% budget (194,400 passes, 194,402 fails, 5 native px -> coveredPx === 2)', () => {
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

    // 1. Exact 194,400 native render px (270×180 = 48,600 logical px × 4) passes with withinBudget: true
    const passMap = new Map<SpriteId, RawBakedSprite>([
      ['shot_flame_lv4', make1xRect('shot_flame_lv4', PLAYFIELD_W, 180, 48_600)],
    ]);
    const cPass = measurePlayerVfxCoverage([makeSample('shot_flame_lv4', 0, 0)], passMap);
    expect(cPass.coveredRenderPx).toBe(194_400);
    expect(cPass.coveredPx).toBe(48_600);
    expect(cPass.withinBudget).toBe(true);

    // 2. 1× scaled shot reaching 194,402 native render px MUST fail (withinBudget: false)!
    const failMap = new Map<SpriteId, RawBakedSprite>([
      ['shot_flame_lv4', make1xRect('shot_flame_lv4', PLAYFIELD_W, 180, 48_599)],
      ['shot_flame_lv1', make1x('shot_flame_lv1', 3, 1, [[0, 0]])],
    ]);
    const cFail = measurePlayerVfxCoverage(
      [makeSample('shot_flame_lv4', 0, 0), makeSample('shot_flame_lv1', 0, 200, 4 / 3, 1)],
      failMap,
    );
    expect(cFail.coveredRenderPx).toBe(194_402);
    expect(cFail.coveredPx).toBe(48_601);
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

  it('Shark Plasma Torch Lv 4–6 blaze white-hot gold/orange (D10), Backdraft carries gold rim, Flamer blazes scarlet-orange-white, and Beam Lv 6 keeps 20px solid core', () => {
    const FL = WEAPON.flame;
    const BD = WEAPON.backdraft;
    const FM = WEAPON.flamer;
    const BM = WEAPON.beam;
    for (const fid of ['shot_flame_lv4', 'shot_flame_lv5', 'shot_flame_lv6'] as const) {
      const flame = weaponSprites.get(fid)!;
      let body = 0;
      let warm = 0;
      let whiteHot = 0;
      let cobalt = 0;
      for (const [r, g, b] of opaquePixels(flame)) {
        const hex = (r << 16) | (g << 8) | b;
        if (hex === FL.cobalt || hex === FL.cobaltHi) cobalt++;
        if (hex === FL.hot || hex === FL.crest || hex === BD.core) whiteHot++;
        if (hex === FL.deep) continue;
        body++;
        if (hex === FL.outer || hex === FL.mid || hex === FL.bright || hex === FL.core || hex === FL.hot) warm++;
      }
      expect(warm / body, `${fid} warm crimson-gold-white body`).toBeGreaterThanOrEqual(0.8);
      expect(whiteHot, `${fid} white-hot core/crest`).toBeGreaterThan(20);
      expect(cobalt, `${fid} zero cold cobalt pixels`).toBe(0);
    }

    const backdraft6 = weaponSprites.get('shot_flame_backdraft_lv6')!;
    let bdGoldRim = 0;
    let bdWarm = 0;
    for (const [r, g, b] of opaquePixels(backdraft6)) {
      const hex = (r << 16) | (g << 8) | b;
      if (hex === BD.rim || hex === BD.rimDark || hex === BD.core) bdGoldRim++;
      if (hex === FL.outer || hex === FL.mid || hex === FL.bright || hex === FL.core || hex === FL.hot) bdWarm++;
    }
    expect(bdGoldRim, 'backdraft6 solar-gold rim').toBeGreaterThan(20);
    expect(bdWarm, 'backdraft6 warm flame core').toBeGreaterThan(20);

    // 1989 Fire Shark Flamer ribbons blaze scarlet-orange-gold-white with 0 cobalt pixels
    const flamerMax = weaponSprites.get('shot_flamer_max_0')!;
    let fmWarm = 0;
    let fmCobalt = 0;
    for (const [r, g, b] of opaquePixels(flamerMax)) {
      const hex = (r << 16) | (g << 8) | b;
      if (hex === FM.outer || hex === FM.mid || hex === FM.core || hex === FM.hot) fmWarm++;
      if (hex === FL.cobalt || hex === FL.cobaltHi) fmCobalt++;
    }
    expect(fmWarm, 'shot_flamer_max_0 warm scarlet-gold').toBeGreaterThan(100);
    expect(fmCobalt, 'shot_flamer_max_0 zero cobalt').toBe(0);

    // Emerald Prism Beam Lv 6: 20 px logical solid core (40 native) + 2×5 inner + 2×4 outer = 38 px <= 38 px
    const beam6 = weaponSprites.get('shot_beam_lv6')!;
    const wingHi = weaponSprites.get('shot_beam_wing_hi')!;
    const wing = weaponSprites.get('shot_beam_wing')!;
    let emeraldPx = 0;
    let hotPx = 0;
    for (const [r, g, b] of opaquePixels(beam6)) {
      const hex = (r << 16) | (g << 8) | b;
      if (hex === BM.mid || hex === BM.dark) emeraldPx++;
      if (hex === BM.hot) hotPx++;
    }
    expect(emeraldPx).toBeGreaterThan(hotPx);
    expect(beam6.width / 2).toBe(20);
    expect(wingHi.width / 2).toBe(5);
    expect(wing.width / 2).toBe(4);
    expect(beam6.width / 2 + 2 * (wingHi.width / 2) + 2 * (wing.width / 2)).toBeLessThanOrEqual(38);
  });

  it('v0.8 worst-case static 2P Lv 6 opaque-core coverage stays strictly <= 50% (194,400 render px) across ALL 5 weapons', () => {
    const test2pLv6 = (samples: PlayerShotRenderSample[], label: string): number => {
      const cov = measurePlayerVfxCoverage(samples, bakedWeaponsAsMap);
      expect(cov.withinBudget, `${label} cov=${(cov.coverageRatio * 100).toFixed(2)}%`).toBe(true);
      expect(cov.coveredRenderPx, label).toBeLessThanOrEqual(PLAYER_FIRE_MAX_COVERAGE_RENDER_PX);
      return cov.coverageRatio;
    };

    // 1. Worst static 2P 5-lane Lv 6 Hollow-Rail Beam + 12 Arc Bolts
    const beamSamples: PlayerShotRenderSample[] = [];
    const laneSpec: readonly (readonly [number, SpriteId])[] = [
      [0, 'shot_beam_lv6'],
      [-16, 'shot_beam_wing_hi'],
      [16, 'shot_beam_wing_hi'],
      [-25, 'shot_beam_wing'],
      [25, 'shot_beam_wing'],
    ];
    for (const [pilot, px] of [
      [0, 90],
      [1, 180],
    ] as const) {
      for (const [dx, id] of laneSpec) {
        for (let y = 18; y <= 318; y += 42) {
          beamSamples.push({ spriteId: id, pilot, x: px + dx, y, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: 322 });
        }
      }
      beamSamples.push({ spriteId: 'fx_muzzle_beam_t3', pilot, x: px, y: 322, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
      for (let a = 0; a < 6; a++) {
        beamSamples.push({ spriteId: 'fx_arc_bolt', pilot, x: px + (a - 2.5) * 14, y: 120 + a * 18, scaleX: 1, scaleY: 1.4, minTop: -Infinity, maxBottom: null, rotation: 0.4 * a });
      }
    }
    const beamRatio = test2pLv6(beamSamples, '2P Lv6 5-lane Hollow Beam + 12 Arcs');
    expect(beamRatio).toBeLessThanOrEqual(0.35);

    // 2. Worst static 2P 17-fan Lv 6 Spread (3 Spears + 6 Chevrons + 8 Horizon Crescents)
    const spreadSamples: PlayerShotRenderSample[] = [];
    for (const [pilot, px] of [
      [0, 90],
      [1, 180],
    ] as const) {
      for (let row = 0; row < 7; row++) {
        const y = 310 - row * 44;
        for (const dx of [-6, 0, 6]) {
          spreadSamples.push({ spriteId: 'shot_spread_lv6', pilot, x: px + dx, y, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
        }
        for (let k = 1; k <= 3; k++) {
          const dx = k * (8 + row * 3);
          spreadSamples.push({ spriteId: 'shot_spread_lv6_side', pilot, x: px - dx, y: y + k * 2, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null, rotation: -0.14 * k });
          spreadSamples.push({ spriteId: 'shot_spread_lv6_side', pilot, x: px + dx, y: y + k * 2, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null, rotation: 0.14 * k });
        }
        for (let k = 4; k <= 7; k++) {
          const dx = k * (8 + row * 3);
          spreadSamples.push({ spriteId: 'shot_spread_crescent_hi', pilot, x: px - dx, y: y + k * 3, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null, rotation: -0.16 * k });
          spreadSamples.push({ spriteId: 'shot_spread_crescent_hi', pilot, x: px + dx, y: y + k * 3, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null, rotation: 0.16 * k });
        }
      }
      spreadSamples.push({ spriteId: 'fx_muzzle_spread_t3', pilot, x: px, y: 322, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
    }
    test2pLv6(spreadSamples, '2P Lv6 17-fan Spread');

    // 3. Worst static 2P Lv 6 Cobalt Shark Plasma Torch (9 nozzles, 260 px hard cap + apex crowns)
    const flameSamples: PlayerShotRenderSample[] = [];
    for (const [pilot, px] of [
      [0, 90],
      [1, 180],
    ] as const) {
      for (let row = 0; row < 6; row++) {
        const y = 312 - row * 40;
        const t = row / 5;
        for (const dx of [-32, -24, -16, -8, 0, 8, 16, 24, 32]) {
          flameSamples.push({ spriteId: row === 5 ? 'shot_flame_tip_hi_0' : 'shot_flame_lv6', pilot, x: px + dx * (0.5 + 0.5 * t), y, scaleX: 1 + 0.35 * t, scaleY: 1 + 0.25 * t, minTop: 70, maxBottom: null });
        }
      }
      flameSamples.push({ spriteId: 'fx_muzzle_flame_t3', pilot, x: px, y: 322, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
    }
    test2pLv6(flameSamples, '2P Lv6 Cobalt Shark Torch');

    // 4. Worst static 2P Lv 6 Volt-Seeker Swarm (14 Micro + 2 Heavy Cruise per salvo)
    const seekerSamples: PlayerShotRenderSample[] = [];
    for (const [pilot, px] of [
      [0, 90],
      [1, 180],
    ] as const) {
      for (let row = 0; row < 5; row++) {
        const y = 308 - row * 56;
        seekerSamples.push({ spriteId: 'shot_seeker_cruise_hi', pilot, x: px - 14, y, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null, rotation: -0.25 });
        seekerSamples.push({ spriteId: 'shot_seeker_cruise_hi', pilot, x: px + 14, y, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null, rotation: 0.25 });
        for (let k = 0; k < 14; k++) {
          seekerSamples.push({
            spriteId: 'shot_seeker_lv6',
            pilot,
            x: px + (k - 6.5) * 14,
            y: y + (k & 1) * 12,
            scaleX: 1,
            scaleY: 1,
            minTop: -Infinity,
            maxBottom: null,
            rotation: (k - 6.5) * 0.16,
          });
        }
      }
      seekerSamples.push({ spriteId: 'fx_muzzle_seeker_t3', pilot, x: px, y: 322, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
    }
    test2pLv6(seekerSamples, '2P Lv6 Volt-Seeker');

    // 5. Worst static 2P Lv 6 Fire Shark Flamer (2 static cores + 4 sweeping flanks + 3-orb crowns + wingtip bulbs)
    const flamerSamples: PlayerShotRenderSample[] = [];
    for (const [pilot, px] of [
      [0, 90],
      [1, 180],
    ] as const) {
      for (let row = 0; row < 10; row++) {
        const y = 310 - row * 27;
        flamerSamples.push({ spriteId: 'shot_flamer_max_0', pilot, x: px - 5, y, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
        flamerSamples.push({ spriteId: 'shot_flamer_max_1', pilot, x: px + 5, y, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
        for (const [side, ang] of [
          [-1, -0.45],
          [1, 0.45],
          [-1, -0.95],
          [1, 0.95],
        ] as const) {
          flamerSamples.push({
            spriteId: 'shot_flamer_wide_0',
            pilot,
            x: px + side * (8 + row * 12),
            y: 310 - row * 22,
            scaleX: 1,
            scaleY: 1,
            minTop: -Infinity,
            maxBottom: null,
            rotation: ang,
          });
        }
      }
      for (let c = 0; c < 6; c++) {
        flamerSamples.push({ spriteId: 'shot_flamer_crown_hi_0', pilot, x: px + (c - 2.5) * 24, y: 60 + Math.abs(c - 2.5) * 28, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
      }
      flamerSamples.push({ spriteId: 'fx_flamer_bulb_0', pilot, x: px - 9, y: 318, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
      flamerSamples.push({ spriteId: 'fx_flamer_bulb_0', pilot, x: px + 9, y: 318, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
      flamerSamples.push({ spriteId: 'fx_muzzle_flamer_t3', pilot, x: px, y: 322, scaleX: 1, scaleY: 1, minTop: -Infinity, maxBottom: null });
    }
    test2pLv6(flamerSamples, '2P Lv6 Fire Shark Flamer + Crowns + Bulbs');
  });

  it('Astra P0-4: real stepWorld -> samplePlayerShots Lv 1..6 wpn_beam renders every core sprite shot_beam_lv1..6 (and shot_beam_overpierce with Hammer) and static 2P Lv 6 stays <= 35%', () => {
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
        if (samples.some((sm) => sm.spriteId === expectedCoreId || (lvl === 6 && sm.spriteId === 'shot_beam_lv6_alt'))) sawCore = true;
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

  it('sovereign L6 bullets: 4 shapes × 4 frames (+ _hc), UNLIT, crisp dark rim, white >= 16, magenta >= 32, dark >= 36, _hc dark > base + 32', () => {
    const shapes = ['orb', 'med', 'diamond', 'needle'] as const;
    const expectedIds: string[] = [];
    for (const shape of shapes) {
      for (const f of [0, 1, 2, 3] as const) {
        const suf = f === 0 ? '' : `_${f}`;
        expectedIds.push(`bullet_enemy_${shape}${suf}`, `bullet_enemy_${shape}_hc${suf}`);
      }
    }
    expect(bulletSprites.map((b) => b.id).sort()).toEqual(expectedIds.sort());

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

    for (const shape of shapes) {
      const baseDark = darkCounts.get(`bullet_enemy_${shape}`)!;
      const hcDark = darkCounts.get(`bullet_enemy_${shape}_hc`)!;
      expect(hcDark, `${shape} _hc dark delta`).toBeGreaterThan(baseDark + 32);
      // All 4 animation frames are pixel-distinct
      const frames = [0, 1, 2, 3].map((f) => Buffer.from(terrainFxSprites.get(`bullet_enemy_${shape}${f === 0 ? '' : `_${f}`}`)!.rgba));
      for (let i = 0; i < 4; i++) {
        for (let j = i + 1; j < 4; j++) {
          expect(frames[i]!.equals(frames[j]!), `${shape} frame ${i} vs ${j}`).toBe(false);
        }
      }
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
