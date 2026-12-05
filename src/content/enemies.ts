// Fire Sharker v0.1 — declarative enemy & destructible-ordnance content tables.
//
// `armorBps` is the fraction of incoming damage absorbed (2_000 = 20%).
// Every enemy bullet travels at one of the three canonical enemy bullet speeds.
import {
  ENEMY_BULLET_FAST_FX,
  ENEMY_BULLET_MED_FX,
  ENEMY_BULLET_SLOW_FX,
} from '../sim/constants';
import type { DestructibleOrdnanceDef, EnemyDef, EnemyId, OrdnanceKind } from './types';

export const ENEMIES: Readonly<Record<EnemyId, EnemyDef>> = {
  /* ----------------------------- Ground ----------------------------- */

  enemy_infantry_squad: {
    id: 'enemy_infantry_squad', layer: 'ground', maxHpSub: 3_500, armorBps: 0,
    hitboxRadiusFx: 2_560, moveSpeedFx: 32, contactDamageSub: 100, salvageValue: 4,
    capacitorValue: 3_000, score: 100, explosionSize: 'small', tags: ['infantry'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 90, rangeFx: 65_536,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 384, grazeEligible: true },
    ],
  },

  enemy_light_tank: {
    id: 'enemy_light_tank', layer: 'ground', maxHpSub: 8_000, armorBps: 1_000,
    hitboxRadiusFx: 3_072, moveSpeedFx: 64, contactDamageSub: 100, salvageValue: 8,
    capacitorValue: 6_000, score: 250, explosionSize: 'medium', tags: ['armor'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 120, firstShotDelayTicks: 60, rangeFx: 71_680,
        bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 448, grazeEligible: true },
    ],
  },

  enemy_heavy_tank: {
    id: 'enemy_heavy_tank', layer: 'ground', maxHpSub: 24_000, armorBps: 2_500,
    hitboxRadiusFx: 4_096, moveSpeedFx: 48, contactDamageSub: 200, salvageValue: 18,
    capacitorValue: 18_000, score: 800, explosionSize: 'large', tags: ['armor'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 75, rangeFx: 71_680,
        bulletShape: 'orb', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 3, spreadAng: 64, bulletRadiusFx: 512, grazeEligible: true },
    ],
  },

  enemy_shutter_bunker: {
    id: 'enemy_shutter_bunker', layer: 'ground', maxHpSub: 20_000, armorBps: 2_000,
    hitboxRadiusFx: 3_584, moveSpeedFx: 0, contactDamageSub: 200, salvageValue: 16,
    capacitorValue: 15_000, score: 600, explosionSize: 'large', tags: ['structure'],
    attacks: [
      { pattern: 'curtain', cooldownTicks: 180, firstShotDelayTicks: 90, rangeFx: 71_680,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 5, spreadAng: 192, bulletRadiusFx: 512, grazeEligible: true },
    ],
  },

  enemy_aa_turret: {
    id: 'enemy_aa_turret', layer: 'ground', maxHpSub: 11_000, armorBps: 1_500,
    hitboxRadiusFx: 3_072, moveSpeedFx: 0, contactDamageSub: 200, salvageValue: 10,
    capacitorValue: 8_000, score: 350, explosionSize: 'medium', tags: ['structure'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 90, firstShotDelayTicks: 45, rangeFx: 76_800,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 2, spreadAng: 32, bulletRadiusFx: 384, grazeEligible: true },
    ],
  },

  enemy_fuel_depot: {
    id: 'enemy_fuel_depot', layer: 'ground', maxHpSub: 6_000, armorBps: 0,
    hitboxRadiusFx: 3_584, moveSpeedFx: 0, contactDamageSub: 200, salvageValue: 6,
    capacitorValue: 4_500, score: 200, explosionSize: 'large', medalCount: 2,
    tags: ['structure', 'supply'],
    attacks: [],
  },

  enemy_bomb_depot: {
    id: 'enemy_bomb_depot', layer: 'ground', maxHpSub: 14_000, armorBps: 0,
    hitboxRadiusFx: 3_584, moveSpeedFx: 0, contactDamageSub: 200, salvageValue: 10,
    capacitorValue: 10_000, score: 400, explosionSize: 'large', guaranteedDrop: 'bomb',
    tags: ['structure', 'supply'],
    attacks: [],
  },

  enemy_supply_convoy_truck: {
    id: 'enemy_supply_convoy_truck', layer: 'ground', maxHpSub: 26_000, armorBps: 1_000,
    hitboxRadiusFx: 4_096, moveSpeedFx: 48, contactDamageSub: 200, salvageValue: 24,
    capacitorValue: 20_000, score: 1_000, explosionSize: 'large',
    guaranteedDrop: 'blueprint_fragment', medalCount: 3, tags: ['supply', 'armor'],
    attacks: [],
  },

  /* ------------------------------ Air ------------------------------ */

  enemy_scout_fighter: {
    id: 'enemy_scout_fighter', layer: 'air', maxHpSub: 4_500, armorBps: 0,
    hitboxRadiusFx: 2_304, moveSpeedFx: 384, contactDamageSub: 100, salvageValue: 5,
    capacitorValue: 3_500, score: 150, explosionSize: 'small', tags: ['aerial'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 120, firstShotDelayTicks: 60, rangeFx: 65_536,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 384, grazeEligible: true },
    ],
  },

  enemy_flank_interceptor: {
    id: 'enemy_flank_interceptor', layer: 'air', maxHpSub: 6_500, armorBps: 0,
    hitboxRadiusFx: 2_304, moveSpeedFx: 512, contactDamageSub: 100, salvageValue: 7,
    capacitorValue: 5_000, score: 200, explosionSize: 'small', tags: ['aerial'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 100, firstShotDelayTicks: 45, rangeFx: 65_536,
        bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 448, grazeEligible: true },
    ],
  },

  enemy_missile_corvette: {
    id: 'enemy_missile_corvette', layer: 'air', maxHpSub: 18_000, armorBps: 500,
    hitboxRadiusFx: 3_584, moveSpeedFx: 256, contactDamageSub: 150, salvageValue: 14,
    capacitorValue: 14_000, score: 600, explosionSize: 'large', tags: ['aerial'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 180, firstShotDelayTicks: 90, rangeFx: 92_160,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 512, grazeEligible: true,
        ordnanceKind: 'missile' },
    ],
  },

  enemy_heavy_gunship: {
    id: 'enemy_heavy_gunship', layer: 'air', maxHpSub: 32_000, armorBps: 1_500,
    hitboxRadiusFx: 4_608, moveSpeedFx: 192, contactDamageSub: 200, salvageValue: 22,
    capacitorValue: 24_000, score: 1_200, explosionSize: 'large', tags: ['aerial'],
    attacks: [
      { pattern: 'radial', cooldownTicks: 180, firstShotDelayTicks: 120, rangeFx: 76_800,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 8, spreadAng: 1_024, bulletRadiusFx: 512, grazeEligible: true },
      { pattern: 'aimed', cooldownTicks: 240, firstShotDelayTicks: 240, rangeFx: 92_160,
        bulletShape: 'diamond', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 448, grazeEligible: true,
        ordnanceKind: 'heavy_rocket' },
    ],
  },

  enemy_red_blimp: {
    id: 'enemy_red_blimp', layer: 'air', maxHpSub: 15_000, armorBps: 0,
    hitboxRadiusFx: 5_120, moveSpeedFx: 128, contactDamageSub: 300, salvageValue: 10,
    capacitorValue: 12_000, score: 500, explosionSize: 'large', guaranteedDrop: 'power',
    tags: ['aerial', 'supply'],
    attacks: [
      { pattern: 'curtain', cooldownTicks: 200, firstShotDelayTicks: 120, rangeFx: 71_680,
        bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 5, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true },
    ],
  },

  enemy_retrofit_zeppelin: {
    id: 'enemy_retrofit_zeppelin', layer: 'air', maxHpSub: 38_000, armorBps: 1_000,
    hitboxRadiusFx: 6_144, moveSpeedFx: 96, contactDamageSub: 300, salvageValue: 25,
    capacitorValue: 28_000, score: 1_500, explosionSize: 'large', guaranteedDrop: 'retrofit_crate',
    tags: ['aerial', 'supply'],
    attacks: [
      { pattern: 'spiral', cooldownTicks: 90, firstShotDelayTicks: 120, rangeFx: 71_680,
        bulletShape: 'orb', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
        bulletCount: 3, spreadAng: 341, bulletRadiusFx: 512, grazeEligible: true },
    ],
  },

  enemy_boss_drone: {
    id: 'enemy_boss_drone', layer: 'air', maxHpSub: 9_000, armorBps: 0,
    hitboxRadiusFx: 2_048, moveSpeedFx: 448, contactDamageSub: 100, salvageValue: 8,
    capacitorValue: 7_000, score: 300, explosionSize: 'small', tags: ['boss_drone', 'aerial'],
    attacks: [
      { pattern: 'aimed', cooldownTicks: 75, firstShotDelayTicks: 30, rangeFx: 51_200,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 1, spreadAng: 0, bulletRadiusFx: 384, grazeEligible: true },
    ],
  },
};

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
    salvageValue: 0,
  },
  mine: {
    kind: 'mine',
    hpSub: 2_500,
    minHitDamageSub: 100,
    hitboxRadiusFx: 2_048,
    speedFx: 256,
    contactDamageSub: 100,
    blastRadiusFx: 4_096,
    salvageValue: 0,
  },
  heavy_rocket: {
    kind: 'heavy_rocket',
    hpSub: 3_000,
    minHitDamageSub: 100,
    hitboxRadiusFx: 2_048,
    speedFx: 410,
    contactDamageSub: 100,
    blastRadiusFx: 3_072,
    salvageValue: 0,
  },
};
