// Fire Sharker v0.2 — declarative boss content tables.
//
// Sector 1 Colossus HP reconciliation: Core 560_000 SubHp (5,600 HP) + 4 turrets
// x 130_000 SubHp (1,300 HP) = 1_080_000 SubHp = 10,800 HP solo; 1.8x in co-op = 19,440 HP.
import {
  BOMB_BOSS_DAMAGE_CAP_SUB,
  BOSS_CORE_ARMOR_MULT_BPS,
  COOP_BOSS_HP_SCALE_BPS,
  ENEMY_BULLET_FAST_FX,
  ENEMY_BULLET_MED_FX,
  ENEMY_BULLET_SLOW_FX,
  SECTOR1_BOSS_TIMEOUT_TICKS,
} from '../sim/constants';
import type { BossDef, BossId } from './types';

export const BOSSES: Readonly<Record<BossId, BossDef>> = {
  boss_s1_colossus: {
    id: 'boss_s1_colossus',
    layer: 'ground',
    maxHpSub: 560_000,
    coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
    coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
    timeoutTicks: SECTOR1_BOSS_TIMEOUT_TICKS,
    bombDamageCapSub: BOMB_BOSS_DAMAGE_CAP_SUB,
    extendOnDefeat: false,
    motion: { kind: 'patrol_sine', amplitudeFx: 14_336, periodTicks: 512 },
    phaseTrigger: 'core_hp',
    entrySpeedFx: 384,
    hoverYFx: 23_040,
    contactDamageSub: 300,
    parts: [
      {
        id: 'boss_s1_colossus_turret_fl', role: 'turret', armorGroup: 0, maxHpSub: 130_000, armorBps: 0,
        hitboxRadiusFx: 3_072, offsetXFx: -6_144, offsetYFx: 3_584, contactDamageSub: 200,
        salvageReward: 35, fragmentProgress: 25, capacitorValue: 30_000,
        attacks: [
          { pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 150, rangeFx: 92_160,
            bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
            bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true },
        ],
      },
      {
        id: 'boss_s1_colossus_turret_fr', role: 'turret', armorGroup: 0, maxHpSub: 130_000, armorBps: 0,
        hitboxRadiusFx: 3_072, offsetXFx: 5_888, offsetYFx: 3_584, contactDamageSub: 200,
        salvageReward: 35, fragmentProgress: 25, capacitorValue: 30_000,
        attacks: [
          { pattern: 'aimed', cooldownTicks: 165, firstShotDelayTicks: 210, rangeFx: 92_160,
            bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
            bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true },
        ],
      },
      {
        id: 'boss_s1_colossus_turret_rl', role: 'turret', armorGroup: 0, maxHpSub: 130_000, armorBps: 0,
        hitboxRadiusFx: 3_072, offsetXFx: -6_144, offsetYFx: -4_096, contactDamageSub: 200,
        salvageReward: 35, fragmentProgress: 25, capacitorValue: 30_000,
        attacks: [
          { pattern: 'aimed', cooldownTicks: 165, firstShotDelayTicks: 270, rangeFx: 92_160,
            bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
            bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true },
        ],
      },
      {
        id: 'boss_s1_colossus_turret_rr', role: 'turret', armorGroup: 0, maxHpSub: 130_000, armorBps: 0,
        hitboxRadiusFx: 3_072, offsetXFx: 5_888, offsetYFx: -4_096, contactDamageSub: 200,
        salvageReward: 35, fragmentProgress: 25, capacitorValue: 30_000,
        attacks: [
          { pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 330, rangeFx: 92_160,
            bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
            bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true },
        ],
      },
      {
        id: 'boss_s1_colossus_core', role: 'core', armorGroup: 0, maxHpSub: 560_000, armorBps: 0,
        hitboxRadiusFx: 5_120, offsetXFx: 0, offsetYFx: 0, contactDamageSub: 300,
        salvageReward: 180, fragmentProgress: 0, capacitorValue: 60_000,
        attacks: [],
      },
    ],
    phases: [
      {
        hpThresholdBps: 10_000,
        coreAttacks: [
          { pattern: 'curtain', cooldownTicks: 180, firstShotDelayTicks: 150, rangeFx: 92_160,
            bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
            bulletCount: 7, spreadAng: 256, bulletRadiusFx: 640, grazeEligible: true },
        ],
        activePartIds: [
          'boss_s1_colossus_turret_fl',
          'boss_s1_colossus_turret_fr',
          'boss_s1_colossus_turret_rl',
          'boss_s1_colossus_turret_rr',
        ],
        spawnEvents: [
          { atTick: 600, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
            xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
            path: 'straight', coopOnly: true },
        ],
      },
      {
        hpThresholdBps: 6_500,
        coreAttacks: [
          { pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 60, rangeFx: 92_160,
            bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
            bulletCount: 5, spreadAng: 96, bulletRadiusFx: 448, grazeEligible: true },
          { pattern: 'spiral', cooldownTicks: 60, firstShotDelayTicks: 120, rangeFx: 92_160,
            bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
            bulletCount: 4, spreadAng: 256, bulletRadiusFx: 640, grazeEligible: true },
        ],
        activePartIds: [
          'boss_s1_colossus_turret_fl',
          'boss_s1_colossus_turret_fr',
          'boss_s1_colossus_turret_rl',
          'boss_s1_colossus_turret_rr',
        ],
        spawnEvents: [
          { atTick: 0, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 90,
            xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 4_096, hpScaleBps: 10_000,
            path: 'hover_then_leave' },
          // Phase-2 recovery Red Blimp spawns on phase entry on the left flank so fast clears never skip it.
          { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
            xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000,
            path: 'hover_then_leave', guaranteedDrop: 'power' },
          { atTick: 300, enemyId: 'enemy_boss_drone', count: 2, spacingTicks: 20,
            xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
            path: 'straight' },
        ],
      },
      {
        hpThresholdBps: 3_000,
        coreAttacks: [
          { pattern: 'spiral', cooldownTicks: 45, firstShotDelayTicks: 60, rangeFx: 92_160,
            bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
            bulletCount: 6, spreadAng: 170, bulletRadiusFx: 640, grazeEligible: true },
          { pattern: 'aimed', cooldownTicks: 120, firstShotDelayTicks: 90, rangeFx: 92_160,
            bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
            bulletCount: 3, spreadAng: 32, bulletRadiusFx: 448, grazeEligible: true },
        ],
        activePartIds: [
          'boss_s1_colossus_turret_fl',
          'boss_s1_colossus_turret_fr',
          'boss_s1_colossus_turret_rl',
          'boss_s1_colossus_turret_rr',
        ],
        spawnEvents: [
          { atTick: 0, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
            xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000,
            path: 'hover_then_leave' },
          { atTick: 240, enemyId: 'enemy_boss_drone', count: 3, spacingTicks: 20,
            xFracBps: 3_000, xStepBps: 2_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
            path: 'straight' },
          { atTick: 480, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
            xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
            path: 'straight', coopOnly: true },
        ],
      },
    ],
    pointBlankHazard: {
      triggerRadiusFx: 9_728,
      warningRadiusFx: 9_728,
      burnRadiusFx: 6_144,
      warningTicks: 45,
      burnTicks: 30,
      orbCount: 8,
      orbDamageSub: 100,
      orbSpeedFx: 512,
      cooldownTicks: 120,
      grazeEligible: false,
    },
    salvageReward: 180,
    timeoutSalvageReward: 90,
    firstClearBlueprintId: 'bp_mod_shield_graze_siphon',
    duplicateBlueprintSalvage: 150,
    fullDismantleBonusSalvage: 140,
    fullDismantleFragmentProgress: 100,
    phaseAddSalvageCap: 6,
  },
};
