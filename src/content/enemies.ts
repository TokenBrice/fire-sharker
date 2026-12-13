// Fire Sharker v0.4 — declarative enemy & destructible-ordnance content tables.
//
// `armorBps` is the fraction of incoming damage absorbed (2_000 = 20%).
// Every enemy bullet travels at one of the three canonical enemy bullet speeds.
//
// Core V2 Wave 0: per-sector Core enemy tables live in `enemies/coreS7.ts` … `enemies/coreS10.ts` and are spread into
// `BASE_ENEMIES` below in sector order, so the Wave 2–3 sector lanes never share a file. The pre-v0.8 entries stay in
// THIS file on purpose: `tools/simsize/enemyHitGeometry.mjs` regex-scrapes every entry's `hitboxRadiusFx` from the
// `enemies.ts` text (2-space key indent, `id:` first) and 17 `ENEMY_ART_GEOMETRY` rows depend on those authored radii.
import {
  ENEMY_BULLET_FAST_FX,
  ENEMY_BULLET_MED_FX,
  ENEMY_BULLET_SLOW_FX,
} from '../sim/constants';
import { ENEMY_ART_GEOMETRY } from './enemyHitGeometry';
import { CORE_S7_ENEMIES } from './enemies/coreS7';
import { CORE_S8_ENEMIES } from './enemies/coreS8';
import { CORE_S9_ENEMIES } from './enemies/coreS9';
import { CORE_S10_ENEMIES } from './enemies/coreS10';
import type { DestructibleOrdnanceDef, EnemyDef, EnemyId, OrdnanceKind } from './types';

/** Pre-v0.8 authored stats; `hitboxRadiusFx` is the body-contact radius (v0.8 D5). See `ENEMIES` below. */
const BASE_ENEMIES: Readonly<Record<EnemyId, EnemyDef>> = {
  /* ----------------------------- Ground ----------------------------- */

  enemy_infantry_squad: {
    id: 'enemy_infantry_squad', layer: 'ground', maxHpSub: 3_500, armorBps: 0,
    hitboxRadiusFx: 2_560, moveSpeedFx: 32, contactDamageSub: 100, bonusScore: 0,
    capacitorValue: 3_000, score: 100, explosionSize: 'small', tags: ['infantry'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 90, rangeFx: 65_536,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 384, grazeEligible: true },
    ],
  },

  enemy_light_tank: {
    id: 'enemy_light_tank', layer: 'ground', maxHpSub: 8_000, armorBps: 1_000,
    hitboxRadiusFx: 3_072, moveSpeedFx: 64, contactDamageSub: 100, bonusScore: 1,
    capacitorValue: 6_000, score: 250, explosionSize: 'medium', tags: ['armor'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 120, firstShotDelayTicks: 60, rangeFx: 71_680,
        bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 448, grazeEligible: true },
    ],
  },

  enemy_heavy_tank: {
    id: 'enemy_heavy_tank', layer: 'ground', maxHpSub: 24_000, armorBps: 2_500,
    hitboxRadiusFx: 4_096, moveSpeedFx: 48, contactDamageSub: 200, bonusScore: 1,
    capacitorValue: 18_000, score: 800, explosionSize: 'large', tags: ['armor'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 75, rangeFx: 71_680,
        bulletShape: 'orb', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 3, spreadAng: 64, bulletRadiusFx: 512, grazeEligible: true },
    ],
  },

  enemy_shutter_bunker: {
    id: 'enemy_shutter_bunker', layer: 'ground', maxHpSub: 20_000, armorBps: 2_000,
    hitboxRadiusFx: 3_584, moveSpeedFx: 0, contactDamageSub: 200, bonusScore: 1,
    capacitorValue: 15_000, score: 600, explosionSize: 'large', tags: ['structure'],
    attacks: [
      { pattern: 'curtain', cooldownTicks: 180, firstShotDelayTicks: 90, rangeFx: 71_680,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 5, spreadAng: 192, bulletRadiusFx: 512, grazeEligible: true },
    ],
  },

  enemy_aa_turret: {
    id: 'enemy_aa_turret', layer: 'ground', maxHpSub: 11_000, armorBps: 1_500,
    hitboxRadiusFx: 3_072, moveSpeedFx: 0, contactDamageSub: 200, bonusScore: 1,
    capacitorValue: 8_000, score: 350, explosionSize: 'medium', tags: ['structure'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 90, firstShotDelayTicks: 45, rangeFx: 76_800,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 2, spreadAng: 32, bulletRadiusFx: 384, grazeEligible: true },
    ],
  },

  enemy_fuel_depot: {
    id: 'enemy_fuel_depot', layer: 'ground', maxHpSub: 6_000, armorBps: 0,
    hitboxRadiusFx: 3_584, moveSpeedFx: 0, contactDamageSub: 200, bonusScore: 1,
    capacitorValue: 4_500, score: 200, explosionSize: 'large', medalCount: 2,
    tags: ['structure', 'supply'],
    attacks: [],
  },

  enemy_bomb_depot: {
    id: 'enemy_bomb_depot', layer: 'ground', maxHpSub: 14_000, armorBps: 0,
    hitboxRadiusFx: 3_584, moveSpeedFx: 0, contactDamageSub: 200, bonusScore: 1,
    capacitorValue: 10_000, score: 400, explosionSize: 'large', guaranteedDrop: 'bomb',
    tags: ['structure', 'supply'],
    attacks: [],
  },

  enemy_supply_convoy_truck: {
    id: 'enemy_supply_convoy_truck', layer: 'ground', maxHpSub: 26_000, armorBps: 1_000,
    hitboxRadiusFx: 4_096, moveSpeedFx: 48, contactDamageSub: 200, bonusScore: 2,
    capacitorValue: 20_000, score: 1_000, explosionSize: 'large',
    guaranteedDrop: 'medal_cache', medalCount: 3, tags: ['supply', 'armor'],
    attacks: [],
  },

  /* ------------------------------ Air ------------------------------ */

  enemy_scout_fighter: {
    id: 'enemy_scout_fighter', layer: 'air', maxHpSub: 4_500, armorBps: 0,
    hitboxRadiusFx: 2_304, moveSpeedFx: 384, contactDamageSub: 100, bonusScore: 1,
    capacitorValue: 3_500, score: 150, explosionSize: 'small', tags: ['aerial'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 120, firstShotDelayTicks: 60, rangeFx: 65_536,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 384, grazeEligible: true },
    ],
  },

  enemy_flank_interceptor: {
    id: 'enemy_flank_interceptor', layer: 'air', maxHpSub: 6_500, armorBps: 0,
    hitboxRadiusFx: 2_304, moveSpeedFx: 512, contactDamageSub: 100, bonusScore: 0,
    capacitorValue: 5_000, score: 200, explosionSize: 'small', tags: ['aerial'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 100, firstShotDelayTicks: 45, rangeFx: 65_536,
        bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 448, grazeEligible: true },
    ],
  },

  enemy_missile_corvette: {
    id: 'enemy_missile_corvette', layer: 'air', maxHpSub: 18_000, armorBps: 500,
    hitboxRadiusFx: 3_584, moveSpeedFx: 256, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 14_000, score: 600, explosionSize: 'large', tags: ['aerial'],
    attacks: [
      // v0.8 R1: the missile leaves the bow launcher (`V8_UNIT_RIGS` turret ring (0, 11) px).
      { pattern: 'aimed', cooldownTicks: 180, firstShotDelayTicks: 90, rangeFx: 92_160,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 512, grazeEligible: true,
        ordnanceKind: 'missile', emitters: [{ xFx: 0, yFx: 2_816 }] },
    ],
  },

  enemy_heavy_gunship: {
    id: 'enemy_heavy_gunship', layer: 'air', maxHpSub: 32_000, armorBps: 1_500,
    hitboxRadiusFx: 4_608, moveSpeedFx: 192, contactDamageSub: 200, bonusScore: 1,
    capacitorValue: 24_000, score: 1_200, explosionSize: 'large', tags: ['aerial'],
    attacks: [
      // v0.8 R2: dorsal rotating turret (0, -5) px; rockets alternate underwing pods (±19, 11) px (`V8_UNIT_RIGS`).
      { pattern: 'radial', cooldownTicks: 180, firstShotDelayTicks: 120, rangeFx: 76_800,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 8, spreadAng: 1_024, bulletRadiusFx: 512, grazeEligible: true,
        emitters: [{ xFx: 0, yFx: -1_280 }] },
      { pattern: 'aimed', cooldownTicks: 240, firstShotDelayTicks: 240, rangeFx: 92_160,
        bulletShape: 'diamond', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 448, grazeEligible: true,
        ordnanceKind: 'heavy_rocket', emitters: [{ xFx: -4_864, yFx: 2_816 }, { xFx: 4_864, yFx: 2_816 }] },
    ],
  },

  enemy_red_blimp: {
    id: 'enemy_red_blimp', layer: 'air', maxHpSub: 6_000, armorBps: 0,
    hitboxRadiusFx: 5_120, moveSpeedFx: 192, contactDamageSub: 300, bonusScore: 1,
    capacitorValue: 12_000, score: 500, explosionSize: 'large', guaranteedDrop: 'power',
    tags: ['aerial', 'supply'],
    attacks: [
      { pattern: 'curtain', cooldownTicks: 200, firstShotDelayTicks: 120, rangeFx: 71_680,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 5, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true },
    ],
  },

  enemy_retrofit_zeppelin: {
    id: 'enemy_retrofit_zeppelin', layer: 'air', maxHpSub: 18_000, armorBps: 0,
    hitboxRadiusFx: 6_144, moveSpeedFx: 160, contactDamageSub: 300, bonusScore: 1,
    capacitorValue: 28_000, score: 1_500, explosionSize: 'large', guaranteedDrop: 'retrofit_crate',
    tags: ['aerial', 'supply'],
    attacks: [
      // v0.8 R2: alternates flanking forward gun gondolas (±20, 32) px (`V8_UNIT_RIGS`).
      { pattern: 'spiral', cooldownTicks: 90, firstShotDelayTicks: 120, rangeFx: 71_680,
        bulletShape: 'orb', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 3, spreadAng: 341, bulletRadiusFx: 512, grazeEligible: true,
        emitters: [{ xFx: -5_120, yFx: 8_192 }, { xFx: 5_120, yFx: 8_192 }] },
    ],
  },

  enemy_boss_drone: {
    id: 'enemy_boss_drone', layer: 'air', maxHpSub: 9_000, armorBps: 0,
    hitboxRadiusFx: 2_048, moveSpeedFx: 448, contactDamageSub: 100, bonusScore: 1,
    capacitorValue: 7_000, score: 300, explosionSize: 'small', tags: ['boss_drone', 'aerial'],
    attacks: [
      // v0.8 R2: forward amber sensor-eye emitter (0, 3) px (`V8_UNIT_RIGS`).
      { pattern: 'aimed', cooldownTicks: 75, firstShotDelayTicks: 30, rangeFx: 51_200,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 384, grazeEligible: true,
        emitters: [{ xFx: 0, yFx: 768 }] },
    ],
  },

  /* ------------------- Sector 2: Azure Armada ------------------- */

  enemy_gunboat: {
    id: 'enemy_gunboat', layer: 'ground', surface: 'sea', maxHpSub: 9_000, armorBps: 500,
    hitboxRadiusFx: 3_072, moveSpeedFx: 48, contactDamageSub: 100, bonusScore: 1,
    capacitorValue: 6_500, score: 300, explosionSize: 'medium', tags: ['armor'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 115, firstShotDelayTicks: 55, rangeFx: 74_240,
        bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 448, grazeEligible: true },
    ],
  },

  enemy_destroyer: {
    id: 'enemy_destroyer', layer: 'ground', surface: 'sea', maxHpSub: 26_000, armorBps: 2_000,
    hitboxRadiusFx: 4_608, moveSpeedFx: 32, contactDamageSub: 200, bonusScore: 1,
    capacitorValue: 20_000, score: 950, explosionSize: 'large', tags: ['armor'],
    attacks: [
      // v0.8 R1: bow gun / stern gun (`V8_UNIT_RIGS` turret rings (0, 29) / (0, -33) px).
      { pattern: 'aimed', cooldownTicks: 145, firstShotDelayTicks: 60, rangeFx: 76_800,
        bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 2, spreadAng: 36, bulletRadiusFx: 448, grazeEligible: true,
        emitters: [{ xFx: 0, yFx: 7_424 }] },
      { pattern: 'aimed', cooldownTicks: 170, firstShotDelayTicks: 120, rangeFx: 76_800,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 3, spreadAng: 64, bulletRadiusFx: 512, grazeEligible: true,
        emitters: [{ xFx: 0, yFx: -8_448 }] },
    ],
  },

  enemy_sea_convoy: {
    id: 'enemy_sea_convoy', layer: 'ground', surface: 'sea', maxHpSub: 28_000, armorBps: 1_000,
    hitboxRadiusFx: 4_608, moveSpeedFx: 24, contactDamageSub: 200, bonusScore: 2,
    capacitorValue: 22_000, score: 1_100, explosionSize: 'large',
    guaranteedDrop: 'medal_cache', medalCount: 5, tags: ['supply', 'armor'],
    attacks: [],
  },

  enemy_torpedo_bomber: {
    id: 'enemy_torpedo_bomber', layer: 'air', maxHpSub: 14_000, armorBps: 0,
    hitboxRadiusFx: 3_328, moveSpeedFx: 320, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 11_000, score: 480, explosionSize: 'medium', tags: ['aerial'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 160, firstShotDelayTicks: 50, rangeFx: 92_160,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 512, grazeEligible: true,
        ordnanceKind: 'missile' },
    ],
  },

  enemy_coastal_battery: {
    id: 'enemy_coastal_battery', layer: 'ground', surface: 'land', maxHpSub: 22_000, armorBps: 2_000,
    hitboxRadiusFx: 3_840, moveSpeedFx: 0, contactDamageSub: 200, bonusScore: 1,
    capacitorValue: 16_000, score: 700, explosionSize: 'large', tags: ['structure'],
    attacks: [
      { pattern: 'curtain', cooldownTicks: 170, firstShotDelayTicks: 75, rangeFx: 76_800,
        bulletShape: 'orb', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 5, spreadAng: 200, bulletRadiusFx: 512, grazeEligible: true },
    ],
  },

  enemy_carrier_ace: {
    id: 'enemy_carrier_ace', layer: 'air', maxHpSub: 9_500, armorBps: 0,
    hitboxRadiusFx: 2_560, moveSpeedFx: 448, contactDamageSub: 100, bonusScore: 1,
    capacitorValue: 8_500, score: 380, explosionSize: 'small', tags: ['aerial'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 105, firstShotDelayTicks: 40, rangeFx: 76_800,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 2, spreadAng: 28, bulletRadiusFx: 384, grazeEligible: true },
    ],
  },

  /* --------------- Sector 3: Foundry Rail Corridor --------------- */

  enemy_rail_locomotive: {
    id: 'enemy_rail_locomotive', layer: 'ground', surface: 'land', maxHpSub: 30_000, armorBps: 2_000,
    hitboxRadiusFx: 4_096, moveSpeedFx: 48, contactDamageSub: 200, bonusScore: 1,
    capacitorValue: 22_000, score: 1_000, explosionSize: 'large', medalCount: 2,
    tags: ['armor'],
    attacks: [
      // v0.8 R2: bow buffer-beam / prow battery (0, 34) px (`V8_UNIT_RIGS`).
      { pattern: 'curtain', cooldownTicks: 160, firstShotDelayTicks: 65, rangeFx: 76_800,
        bulletShape: 'orb', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 5, spreadAng: 180, bulletRadiusFx: 512, grazeEligible: true,
        emitters: [{ xFx: 0, yFx: 8_704 }] },
    ],
  },

  enemy_rail_flak_car: {
    id: 'enemy_rail_flak_car', layer: 'ground', surface: 'land', maxHpSub: 16_000, armorBps: 1_500,
    hitboxRadiusFx: 3_584, moveSpeedFx: 48, contactDamageSub: 200, bonusScore: 1,
    capacitorValue: 12_000, score: 520, explosionSize: 'medium', tags: ['armor'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 95, firstShotDelayTicks: 45, rangeFx: 76_800,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 2, spreadAng: 36, bulletRadiusFx: 384, grazeEligible: true },
    ],
  },

  enemy_rail_cannon_car: {
    id: 'enemy_rail_cannon_car', layer: 'ground', surface: 'land', maxHpSub: 20_000, armorBps: 1_500,
    hitboxRadiusFx: 3_584, moveSpeedFx: 48, contactDamageSub: 200, bonusScore: 1,
    capacitorValue: 15_000, score: 700, explosionSize: 'large', tags: ['armor'],
    attacks: [
      { pattern: 'rail_line', cooldownTicks: 195, firstShotDelayTicks: 75, rangeFx: 92_160,
        bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
        isBeam: true, bindToSource: true, beamLengthFx: 61_440, telegraphTicks: 45, durationTicks: 35 },
    ],
  },

  enemy_heavy_crawler: {
    id: 'enemy_heavy_crawler', layer: 'ground', surface: 'land', maxHpSub: 28_000, armorBps: 2_500,
    hitboxRadiusFx: 4_352, moveSpeedFx: 0, contactDamageSub: 200, bonusScore: 1,
    capacitorValue: 20_000, score: 900, explosionSize: 'large', tags: ['armor'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 145, firstShotDelayTicks: 70, rangeFx: 76_800,
        bulletShape: 'diamond', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 3, spreadAng: 64, bulletRadiusFx: 448, grazeEligible: true },
    ],
  },

  enemy_slag_minelayer: {
    id: 'enemy_slag_minelayer', layer: 'air', maxHpSub: 18_000, armorBps: 500,
    hitboxRadiusFx: 3_584, moveSpeedFx: 256, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 14_000, score: 620, explosionSize: 'medium', tags: ['aerial'],
    attacks: [
      { pattern: 'curtain', cooldownTicks: 150, firstShotDelayTicks: 60, rangeFx: 92_160,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: 0,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 768, grazeEligible: true,
        ordnanceKind: 'mine' },
    ],
  },

  enemy_foundry_interceptor: {
    id: 'enemy_foundry_interceptor', layer: 'air', maxHpSub: 8_000, armorBps: 0,
    hitboxRadiusFx: 2_304, moveSpeedFx: 448, contactDamageSub: 100, bonusScore: 1,
    capacitorValue: 6_500, score: 280, explosionSize: 'small', tags: ['aerial'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 100, firstShotDelayTicks: 40, rangeFx: 74_240,
        bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 448, grazeEligible: true },
    ],
  },

  /* ---------------- Sector 4: Scorched Dune Bastion ---------------- */

  enemy_desert_shutter_bunker: {
    id: 'enemy_desert_shutter_bunker', layer: 'ground', surface: 'land', maxHpSub: 22_000, armorBps: 2_000,
    hitboxRadiusFx: 3_584, moveSpeedFx: 0, contactDamageSub: 200, bonusScore: 1,
    capacitorValue: 16_000, score: 680, explosionSize: 'large',
    shutter: { openTicks: 150, closedTicks: 90 }, tags: ['structure'],
    attacks: [
      { pattern: 'curtain', cooldownTicks: 120, firstShotDelayTicks: 30, rangeFx: 76_800,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 5, spreadAng: 192, bulletRadiusFx: 512, grazeEligible: true },
    ],
  },

  enemy_desert_convoy: {
    id: 'enemy_desert_convoy', layer: 'ground', surface: 'land', maxHpSub: 30_000, armorBps: 1_500,
    hitboxRadiusFx: 4_096, moveSpeedFx: 0, contactDamageSub: 200, bonusScore: 2,
    capacitorValue: 24_000, score: 1_200, explosionSize: 'large',
    guaranteedDrop: 'medal_cache', medalCount: 5, tags: ['supply', 'armor'],
    attacks: [],
  },

  enemy_dune_skimmer: {
    id: 'enemy_dune_skimmer', layer: 'air', maxHpSub: 9_000, armorBps: 0,
    hitboxRadiusFx: 2_560, moveSpeedFx: 480, contactDamageSub: 100, bonusScore: 0,
    capacitorValue: 7_500, score: 320, explosionSize: 'small', tags: ['aerial'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 105, firstShotDelayTicks: 40, rangeFx: 74_240,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 2, spreadAng: 32, bulletRadiusFx: 384, grazeEligible: true },
    ],
  },

  enemy_mirage_ace: {
    id: 'enemy_mirage_ace', layer: 'air', maxHpSub: 14_000, armorBps: 0,
    hitboxRadiusFx: 2_816, moveSpeedFx: 448, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 12_000, score: 550, explosionSize: 'medium',
    tags: ['aerial'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 110, firstShotDelayTicks: 35, rangeFx: 76_800,
        bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true },
    ],
  },

  enemy_rocket_battery: {
    id: 'enemy_rocket_battery', layer: 'ground', surface: 'land', maxHpSub: 24_000, armorBps: 2_000,
    hitboxRadiusFx: 3_840, moveSpeedFx: 0, contactDamageSub: 200, bonusScore: 1,
    capacitorValue: 18_000, score: 780, explosionSize: 'large', tags: ['structure'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 170, firstShotDelayTicks: 75, rangeFx: 92_160,
        bulletShape: 'diamond', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 2, spreadAng: 48, bulletRadiusFx: 512, grazeEligible: true,
        ordnanceKind: 'heavy_rocket' },
    ],
  },

  /* ---------------- Sector 5: Frostbound Perimeter ---------------- */

  enemy_radar_spire: {
    id: 'enemy_radar_spire', layer: 'ground', surface: 'land', maxHpSub: 18_000, armorBps: 1_500,
    hitboxRadiusFx: 3_584, moveSpeedFx: 0, contactDamageSub: 200, bonusScore: 1,
    capacitorValue: 15_000, score: 700, explosionSize: 'large', tags: ['structure'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 160, firstShotDelayTicks: 80, rangeFx: 76_800,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 384, grazeEligible: true },
    ],
  },

  enemy_turret_grid_node: {
    id: 'enemy_turret_grid_node', layer: 'ground', surface: 'land', maxHpSub: 22_000, armorBps: 2_000,
    hitboxRadiusFx: 3_584, moveSpeedFx: 0, contactDamageSub: 200, bonusScore: 1,
    capacitorValue: 16_000, score: 720, explosionSize: 'large', tags: ['structure'],
    attacks: [
      { pattern: 'curtain', cooldownTicks: 155, firstShotDelayTicks: 65, rangeFx: 76_800,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 5, spreadAng: 192, bulletRadiusFx: 512, grazeEligible: true },
    ],
  },

  enemy_cryo_interceptor: {
    id: 'enemy_cryo_interceptor', layer: 'air', maxHpSub: 10_000, armorBps: 0,
    hitboxRadiusFx: 2_560, moveSpeedFx: 480, contactDamageSub: 100, bonusScore: 0,
    capacitorValue: 9_000, score: 400, explosionSize: 'small', tags: ['aerial'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 105, firstShotDelayTicks: 40, rangeFx: 76_800,
        bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 2, spreadAng: 32, bulletRadiusFx: 448, grazeEligible: true },
    ],
  },

  enemy_glacier_gunship: {
    id: 'enemy_glacier_gunship', layer: 'air', maxHpSub: 32_000, armorBps: 1_500,
    hitboxRadiusFx: 4_608, moveSpeedFx: 192, contactDamageSub: 200, bonusScore: 1,
    capacitorValue: 24_000, score: 1_300, explosionSize: 'large', tags: ['aerial'],
    attacks: [
      // v0.8 R2.1: paired underwing beam projectors (±13, 5) px (`V8_UNIT_RIGS`) — bullet 0 (`baseAng - 32`,
      // starboard/right when aiming down) leaves (+13, 5) and bullet 1 (`baseAng + 32`, port/left) leaves (-13, 5)
      // so both beams fire on the same volley in a symmetric, non-crossing V.
      { pattern: 'beam', cooldownTicks: 200, firstShotDelayTicks: 80, rangeFx: 92_160,
        bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
        bulletCount: 2, spreadAng: 64, bulletRadiusFx: 1_024, grazeEligible: true,
        isBeam: true, bindToSource: true, beamLengthFx: 61_440, telegraphTicks: 48, durationTicks: 32,
        emitters: [{ xFx: 3_328, yFx: 1_280 }, { xFx: -3_328, yFx: 1_280 }] },
    ],
  },

  enemy_cryo_mine_drone: {
    id: 'enemy_cryo_mine_drone', layer: 'air', maxHpSub: 16_000, armorBps: 500,
    hitboxRadiusFx: 3_328, moveSpeedFx: 256, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 13_000, score: 640, explosionSize: 'medium', tags: ['aerial'],
    attacks: [
      { pattern: 'curtain', cooldownTicks: 155, firstShotDelayTicks: 60, rangeFx: 92_160,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: 0,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 768, grazeEligible: true,
        ordnanceKind: 'mine' },
    ],
  },

  /* ---------------- Sector 6: Sky Citadel "Otakebi" ---------------- */

  enemy_sky_frigate: {
    id: 'enemy_sky_frigate', layer: 'air', maxHpSub: 28_000, armorBps: 1_500,
    hitboxRadiusFx: 5_120, moveSpeedFx: 160, contactDamageSub: 200, bonusScore: 1,
    capacitorValue: 26_000, score: 1_400, explosionSize: 'large', medalCount: 3,
    tags: ['aerial', 'armor'],
    attacks: [
      // v0.8 R1: ring from the bow turret, rockets alternate the stern pair
      // (`V8_UNIT_RIGS` turret rings (0, 31) and (±10, -27) px).
      { pattern: 'radial', cooldownTicks: 175, firstShotDelayTicks: 80, rangeFx: 76_800,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 8, spreadAng: 1_024, bulletRadiusFx: 512, grazeEligible: true,
        emitters: [{ xFx: 0, yFx: 7_936 }] },
      { pattern: 'aimed', cooldownTicks: 220, firstShotDelayTicks: 150, rangeFx: 92_160,
        bulletShape: 'diamond', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 448, grazeEligible: true,
        ordnanceKind: 'heavy_rocket', emitters: [{ xFx: -2_560, yFx: -6_912 }, { xFx: 2_560, yFx: -6_912 }] },
    ],
  },

  enemy_citadel_flak_turret: {
    id: 'enemy_citadel_flak_turret', layer: 'ground', surface: 'land', maxHpSub: 24_000, armorBps: 2_000,
    hitboxRadiusFx: 3_584, moveSpeedFx: 0, contactDamageSub: 200, bonusScore: 1,
    capacitorValue: 18_000, score: 800, explosionSize: 'large', tags: ['structure'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 125, firstShotDelayTicks: 50, rangeFx: 76_800,
        bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 3, spreadAng: 56, bulletRadiusFx: 448, grazeEligible: true },
    ],
  },

  enemy_aegis_ace: {
    id: 'enemy_aegis_ace', layer: 'air', maxHpSub: 11_000, armorBps: 500,
    hitboxRadiusFx: 2_816, moveSpeedFx: 480, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 12_000, score: 600, explosionSize: 'medium', tags: ['aerial'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 105, firstShotDelayTicks: 35, rangeFx: 76_800,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 3, spreadAng: 44, bulletRadiusFx: 384, grazeEligible: true },
    ],
  },

  enemy_citadel_rail_drone: {
    id: 'enemy_citadel_rail_drone', layer: 'air', maxHpSub: 16_000, armorBps: 500,
    hitboxRadiusFx: 3_072, moveSpeedFx: 256, contactDamageSub: 150, bonusScore: 1,
    capacitorValue: 14_000, score: 720, explosionSize: 'medium', tags: ['aerial'],
    attacks: [
      { pattern: 'beam', cooldownTicks: 195, firstShotDelayTicks: 70, rangeFx: 92_160,
        bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
        isBeam: true, bindToSource: true, beamLengthFx: 61_440, telegraphTicks: 46, durationTicks: 32 },
    ],
  },

  /* --------- v0.6 Toaplan Heavy Set-Piece Vehicles & Landmarks --------- */

  enemy_heavy_landship: {
    id: 'enemy_heavy_landship', layer: 'ground', surface: 'land', maxHpSub: 48_000, armorBps: 2_000,
    hitboxRadiusFx: 5_632, moveSpeedFx: 0, contactDamageSub: 200, bonusScore: 7,
    capacitorValue: 36_000, score: 1_800, explosionSize: 'large', medalCount: 3,
    tags: ['armor'],
    attacks: [
      // v0.8 R2: alternates flank hull sponson guns (±22, 0) px (`V8_UNIT_RIGS`).
      { pattern: 'aimed', cooldownTicks: 115, firstShotDelayTicks: 50, rangeFx: 81_920,
        bulletShape: 'diamond', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 3, spreadAng: 56, bulletRadiusFx: 448, grazeEligible: true,
        emitters: [{ xFx: -5_632, yFx: 0 }, { xFx: 5_632, yFx: 0 }] },
    ],
  },

  enemy_heavy_cruiser: {
    id: 'enemy_heavy_cruiser', layer: 'ground', surface: 'sea', maxHpSub: 54_000, armorBps: 2_000,
    hitboxRadiusFx: 5_632, moveSpeedFx: 32, contactDamageSub: 200, bonusScore: 7,
    capacitorValue: 40_000, score: 2_000, explosionSize: 'large', medalCount: 3,
    tags: ['armor'],
    attacks: [
      // v0.8 R2: baked superfiring bow triple turret B (0, 27) px (`V8_UNIT_RIGS`).
      { pattern: 'curtain', cooldownTicks: 145, firstShotDelayTicks: 55, rangeFx: 81_920,
        bulletShape: 'orb', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 5, spreadAng: 160, bulletRadiusFx: 512, grazeEligible: true,
        emitters: [{ xFx: 0, yFx: 6_912 }] },
    ],
  },

  enemy_super_bomber: {
    id: 'enemy_super_bomber', layer: 'air', maxHpSub: 60_000, armorBps: 1_500,
    hitboxRadiusFx: 6_144, moveSpeedFx: 144, contactDamageSub: 200, bonusScore: 10,
    capacitorValue: 48_000, score: 2_400, explosionSize: 'large', medalCount: 4,
    tags: ['aerial'],
    attacks: [
      // v0.8 R2: twin nose chin battery (0, 34) px for forward curtain; dorsal twin turret (0, -1) px for aimed needles (`V8_UNIT_RIGS`).
      { pattern: 'curtain', cooldownTicks: 120, firstShotDelayTicks: 48, rangeFx: 81_920,
        bulletShape: 'orb', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 5, spreadAng: 170, bulletRadiusFx: 512, grazeEligible: true,
        emitters: [{ xFx: 0, yFx: 8_704 }] },
      { pattern: 'aimed', cooldownTicks: 95, firstShotDelayTicks: 32, rangeFx: 81_920,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 2, spreadAng: 28, bulletRadiusFx: 384, grazeEligible: true,
        emitters: [{ xFx: 0, yFx: -256 }] },
    ],
  },

  enemy_heavy_turret: {
    id: 'enemy_heavy_turret', layer: 'ground', surface: 'land', maxHpSub: 14_000, armorBps: 1_000,
    hitboxRadiusFx: 2_560, moveSpeedFx: 0, contactDamageSub: 150, bonusScore: 2,
    capacitorValue: 12_000, score: 650, explosionSize: 'medium', medalCount: 1,
    tags: ['armor'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 85, firstShotDelayTicks: 38, rangeFx: 81_920,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 448, grazeEligible: true },
    ],
  },

  enemy_destructible_hangar: {
    id: 'enemy_destructible_hangar', layer: 'ground', surface: 'land', maxHpSub: 24_000, armorBps: 1_000,
    hitboxRadiusFx: 4_608, moveSpeedFx: 0, contactDamageSub: 150, bonusScore: 4,
    capacitorValue: 20_000, score: 1_100, explosionSize: 'large', medalCount: 3,
    tags: ['structure'],
    attacks: [
      { pattern: 'radial', cooldownTicks: 170, firstShotDelayTicks: 75, rangeFx: 76_800,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 6, spreadAng: 1_024, bulletRadiusFx: 448, grazeEligible: true },
    ],
  },

  enemy_destructible_bridge: {
    id: 'enemy_destructible_bridge', layer: 'ground', surface: 'land', maxHpSub: 22_000, armorBps: 1_500,
    hitboxRadiusFx: 4_608, moveSpeedFx: 0, contactDamageSub: 150, bonusScore: 2,
    capacitorValue: 18_000, score: 1_000, explosionSize: 'large', medalCount: 2,
    tags: ['structure'],
    attacks: [],
  },

  // Classic Stage 1 Heavy Olive Super-Tank mini-boss (ROM `$40` `BOSS_0000` @ `$B102`, 2 per Stage 1, no end boss):
  // (a) 3-shot big-orb volley straight down at 135°/180°/225° (ROM 0° = up) + (b) rotary-turret aimed small-bullet burst.
  enemy_classic_heavy_tank: {
    id: 'enemy_classic_heavy_tank', layer: 'ground', surface: 'land', maxHpSub: 32_000, armorBps: 1_000,
    hitboxRadiusFx: 4_608, moveSpeedFx: 128, contactDamageSub: 250, bonusScore: 8,
    capacitorValue: 30_000, score: 3_000, explosionSize: 'large', medalCount: 4,
    tags: ['armor'],
    attacks: [
      { pattern: 'curtain', cooldownTicks: 80, firstShotDelayTicks: 30, rangeFx: 88_000,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 3, spreadAng: 256, bulletRadiusFx: 640, grazeEligible: true },
      { pattern: 'aimed', cooldownTicks: 24, firstShotDelayTicks: 64, rangeFx: 88_000,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 2, spreadAng: 48, bulletRadiusFx: 384, grazeEligible: true },
    ],
  },

  /* --------------- Core V2 per-sector tables (S7–S10; the Wave 2 lanes fill these) --------------- */
  ...CORE_S7_ENEMIES,
  ...CORE_S8_ENEMIES,
  ...CORE_S9_ENEMIES,
  ...CORE_S10_ENEMIES,
};

/**
 * v0.8 R1 (D5): every enemy with v0.8 art gains its sprite-sized shot-hit radius and visible half-extents from the
 * generated `ENEMY_ART_GEOMETRY` table (`tools/simsize/enemyHitGeometry.mjs`); `hitboxRadiusFx` keeps the
 * pre-v0.8 body-contact radius. Units without art keep the old single radius and 40 px margins.
 */
function withEnemyArtGeometry(base: Readonly<Record<EnemyId, EnemyDef>>): Readonly<Record<EnemyId, EnemyDef>> {
  const out = {} as Record<EnemyId, EnemyDef>;
  for (const id of Object.keys(base) as EnemyId[]) {
    const def = base[id];
    const art = ENEMY_ART_GEOMETRY[id];
    out[id] =
      art === null
        ? def
        : { ...def, shotHitRadiusFx: art.shotHitRadiusFx, visHalfWFx: art.visHalfWFx, visHalfHFx: art.visHalfHFx };
  }
  return out;
}

export const ENEMIES: Readonly<Record<EnemyId, EnemyDef>> = withEnemyArtGeometry(BASE_ENEMIES);

/* ------------------------------------------------------------------ */
/* Destructible ordnance (shootable enemy projectiles)                 */
/* ------------------------------------------------------------------ */

export const ORDNANCE: Readonly<Record<Exclude<OrdnanceKind, 'none'>, DestructibleOrdnanceDef>> = {
  missile: {
    kind: 'missile',
    hpSub: 1_500,
    minHitDamageSub: 100,
    hitboxRadiusFx: 1_536,
    speedFx: 480,
    contactDamageSub: 100,
    blastRadiusFx: 0,
    bonusScore: 0,
  },
  mine: {
    kind: 'mine',
    hpSub: 2_500,
    minHitDamageSub: 100,
    hitboxRadiusFx: 2_048,
    speedFx: 256,
    contactDamageSub: 100,
    blastRadiusFx: 4_096,
    bonusScore: 0,
  },
  heavy_rocket: {
    kind: 'heavy_rocket',
    hpSub: 3_000,
    minHitDamageSub: 100,
    hitboxRadiusFx: 2_048,
    speedFx: 410,
    contactDamageSub: 100,
    blastRadiusFx: 3_072,
    bonusScore: 0,
  },
};
