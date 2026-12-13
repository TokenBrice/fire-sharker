// Fire Sharker — Core Sector 3 boss table (per-sector split of the Core V2 barrel; one file per sector).
// Split verbatim from `src/content/bosses/coreS1toS6.ts` (Core V2 Wave 0, D-079/D-080) so no two lanes ever share a file.
// Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import {
  BOSS_CORE_ARMOR_MULT_BPS,
  COOP_BOSS_HP_SCALE_BPS,
  ENEMY_BULLET_MED_FX,
  ENEMY_BULLET_SLOW_FX,
} from '../../sim/constants';
import type { BossDef } from '../types';

/* ------------------------------------------------------------------ */
/* Sector 3 Boss: Rail-Fortress (14,400 HP, Shutters & Slag Troughs)  */
/* ------------------------------------------------------------------ */
export const BOSS_S3_RAIL_FORTRESS: BossDef = {
  id: 'boss_s3_rail_fortress',
  layer: 'ground',
  maxHpSub: 840_000,
  coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
  coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
  timeoutTicks: 7_200,
  bombDamageCapSub: 50_400,
  extendOnDefeat: false,
  // Locked to the 3 steel tracks: X = {68, 135, 202} px -> {17_408, 34_560, 51_712} Fx.
  motion: {
    kind: 'rail_traverse',
    trackXsFx: [34_560, 17_408, 34_560, 51_712],
    speedFx: 256,
    dwellTicks: 150,
  },
  phaseTrigger: 'core_hp',
  entrySpeedFx: 384,
  hoverYFx: 23_040,
  contactDamageSub: 300,
  parts: [
    {
      id: 'boss_s3_rail_fortress_turret_fl', role: 'turret', armorGroup: 0, maxHpSub: 150_000, armorBps: 0,
      hitboxRadiusFx: 3_072, offsetXFx: -7_168, offsetYFx: 5_120, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 32_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 135, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true },
      ],
    },
    {
      id: 'boss_s3_rail_fortress_turret_fr', role: 'turret', armorGroup: 0, maxHpSub: 150_000, armorBps: 0,
      hitboxRadiusFx: 3_072, offsetXFx: 7_168, offsetYFx: 5_120, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 32_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 160, firstShotDelayTicks: 195, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true },
      ],
    },
    {
      id: 'boss_s3_rail_fortress_turret_rl', role: 'turret', armorGroup: 0, maxHpSub: 150_000, armorBps: 0,
      hitboxRadiusFx: 3_072, offsetXFx: -7_168, offsetYFx: -5_120, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 32_000,
      attacks: [
        { pattern: 'rail_line', cooldownTicks: 260, firstShotDelayTicks: 180, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
          isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 54, durationTicks: 30 },
      ],
    },
    {
      id: 'boss_s3_rail_fortress_turret_rr', role: 'turret', armorGroup: 0, maxHpSub: 150_000, armorBps: 0,
      hitboxRadiusFx: 3_072, offsetXFx: 7_168, offsetYFx: -5_120, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 32_000,
      attacks: [
        { pattern: 'rail_line', cooldownTicks: 260, firstShotDelayTicks: 310, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
          isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 54, durationTicks: 30 },
      ],
    },
    {
      id: 'boss_s3_rail_fortress_core', role: 'core', armorGroup: 0, maxHpSub: 840_000, armorBps: 0,
      hitboxRadiusFx: 5_120, offsetXFx: 0, offsetYFx: 0, contactDamageSub: 300,
      scoreReward: 18, capacitorValue: 75_000,
      attacks: [],
    },
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      coreAttacks: [
        { pattern: 'rail_line', cooldownTicks: 210, firstShotDelayTicks: 120, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_280, grazeEligible: true,
          isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 38 },
        { pattern: 'curtain', cooldownTicks: 185, firstShotDelayTicks: 180, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 7, spreadAng: 256, bulletRadiusFx: 640, grazeEligible: true },
      ],
      activePartIds: [
        'boss_s3_rail_fortress_turret_fl',
        'boss_s3_rail_fortress_turret_fr',
        'boss_s3_rail_fortress_turret_rl',
        'boss_s3_rail_fortress_turret_rr',
      ],
      spawnEvents: [
        { atTick: 600, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h', coopOnly: true },
      ],
    },
    {
      hpThresholdBps: 6_500,
      partShutterCycle: {
        groupA: ['boss_s3_rail_fortress_turret_fl', 'boss_s3_rail_fortress_turret_rl'],
        groupB: ['boss_s3_rail_fortress_turret_fr', 'boss_s3_rail_fortress_turret_rr'],
        periodTicks: 180,
      },
      coreAttacks: [
        // Rectangular molten slag surge from left/right foundry troughs (x = 34 / 236 px, >= 48t telegraph).
        { pattern: 'curtain', cooldownTicks: 240, firstShotDelayTicks: 60, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 640, grazeEligible: false,
          zoneKind: 'slag_pool', zoneShape: 'rect', zoneHalfWFx: 6_144, zoneHalfHFx: 28_672,
          zoneTelegraphTicks: 54, zoneDurationTicks: 120 },
        { pattern: 'beam', cooldownTicks: 205, firstShotDelayTicks: 105, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_280, grazeEligible: true,
          isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 34 },
        { pattern: 'spiral', cooldownTicks: 58, firstShotDelayTicks: 130, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 4, spreadAng: 256, bulletRadiusFx: 640, grazeEligible: true },
      ],
      activePartIds: [
        'boss_s3_rail_fortress_turret_fl',
        'boss_s3_rail_fortress_turret_fr',
        'boss_s3_rail_fortress_turret_rl',
        'boss_s3_rail_fortress_turret_rr',
      ],
      spawnEvents: [
        { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'power' },
        { atTick: 120, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000,
          path: 'strafe_h' },
        { atTick: 320, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
          xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h', minThreatRank: 1 },
      ],
    },
    {
      hpThresholdBps: 3_000,
      partShutterCycle: {
        groupA: ['boss_s3_rail_fortress_turret_fl', 'boss_s3_rail_fortress_turret_rl'],
        groupB: ['boss_s3_rail_fortress_turret_fr', 'boss_s3_rail_fortress_turret_rr'],
        periodTicks: 180,
      },
      coreAttacks: [
        { pattern: 'curtain', cooldownTicks: 210, firstShotDelayTicks: 50, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 640, grazeEligible: false,
          zoneKind: 'slag_pool', zoneShape: 'rect', zoneHalfWFx: 6_144, zoneHalfHFx: 28_672,
          zoneTelegraphTicks: 48, zoneDurationTicks: 120 },
        { pattern: 'rail_line', cooldownTicks: 180, firstShotDelayTicks: 75, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 2, spreadAng: 96, bulletRadiusFx: 1_152, grazeEligible: true,
          isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 34 },
        { pattern: 'spiral', cooldownTicks: 48, firstShotDelayTicks: 95, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 5, spreadAng: 204, bulletRadiusFx: 640, grazeEligible: true },
      ],
      activePartIds: [
        'boss_s3_rail_fortress_turret_fl',
        'boss_s3_rail_fortress_turret_fr',
        'boss_s3_rail_fortress_turret_rl',
        'boss_s3_rail_fortress_turret_rr',
      ],
      spawnEvents: [
        { atTick: 120, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 30,
          xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h' },
        { atTick: 420, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h', coopOnly: true },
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
  scoreReward: 18,
  timeoutScoreReward: 9,
  fullDismantleBonusScore: 10,
  phaseAddScoreCap: 6,
};
