// Fire Sharker — Core Sector 1 boss table (per-sector split of the Core V2 barrel; one file per sector).
// Split verbatim from `src/content/bosses/coreS1toS6.ts` (Core V2 Wave 0, D-079/D-080) so no two lanes ever share a file.
// Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import {
  BOSS_CORE_ARMOR_MULT_BPS,
  COOP_BOSS_HP_SCALE_BPS,
  ENEMY_BULLET_MED_FX,
  ENEMY_BULLET_SLOW_FX,
  SECTOR1_BOSS_TIMEOUT_TICKS,
} from '../../sim/constants';
import type { BossDef } from '../types';

/* ------------------------------------------------------------------ */
/* Sector 1 Boss: Iron Colossus (6,800 HP, Siege Mortars & Charge)    */
/* Tuned as a fair, readable Stage 1 gatekeeper clearly easier than   */
/* S2 Dreadnought while preserving its mortar & Phase-3 lunge kit.    */
/* ------------------------------------------------------------------ */
export const BOSS_S1_COLOSSUS: BossDef = {
  id: 'boss_s1_colossus',
  layer: 'ground',
  maxHpSub: 420_000,
  coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
  coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
  timeoutTicks: SECTOR1_BOSS_TIMEOUT_TICKS,
  bombDamageCapSub: 23_800,
  extendOnDefeat: false,
  motion: { kind: 'patrol_sine', amplitudeFx: 14_336, periodTicks: 512 },
  phaseTrigger: 'core_hp',
  entrySpeedFx: 384,
  hoverYFx: 23_040,
  contactDamageSub: 300,
  parts: [
    {
      id: 'boss_s1_colossus_turret_fl', role: 'turret', armorGroup: 0, maxHpSub: 65_000, armorBps: 0,
      hitboxRadiusFx: 3_072, offsetXFx: -6_144, offsetYFx: 3_584, contactDamageSub: 200,
      scoreReward: 4, capacitorValue: 30_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 185, firstShotDelayTicks: 130, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 2, spreadAng: 44, bulletRadiusFx: 448, grazeEligible: true },
        { pattern: 'aimed', cooldownTicks: 300, firstShotDelayTicks: 210, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 512, grazeEligible: true,
          ordnanceKind: 'heavy_rocket' },
      ],
    },
    {
      id: 'boss_s1_colossus_turret_fr', role: 'turret', armorGroup: 0, maxHpSub: 65_000, armorBps: 0,
      hitboxRadiusFx: 3_072, offsetXFx: 5_888, offsetYFx: 3_584, contactDamageSub: 200,
      scoreReward: 4, capacitorValue: 30_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 195, firstShotDelayTicks: 215, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 2, spreadAng: 44, bulletRadiusFx: 448, grazeEligible: true },
        { pattern: 'aimed', cooldownTicks: 300, firstShotDelayTicks: 360, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 512, grazeEligible: true,
          ordnanceKind: 'heavy_rocket' },
      ],
    },
    {
      id: 'boss_s1_colossus_turret_rl', role: 'turret', armorGroup: 1, maxHpSub: 65_000, armorBps: 0,
      hitboxRadiusFx: 3_072, offsetXFx: -6_144, offsetYFx: -4_096, contactDamageSub: 200,
      scoreReward: 4, capacitorValue: 30_000,
      attacks: [
        { pattern: 'curtain', cooldownTicks: 320, firstShotDelayTicks: 200, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 640, grazeEligible: false,
          zoneKind: 'mortar_zone', zoneShape: 'circle', zoneRadiusFx: 4_096,
          zoneTelegraphTicks: 64, zoneDurationTicks: 12 },
      ],
    },
    {
      id: 'boss_s1_colossus_turret_rr', role: 'turret', armorGroup: 1, maxHpSub: 65_000, armorBps: 0,
      hitboxRadiusFx: 3_072, offsetXFx: 5_888, offsetYFx: -4_096, contactDamageSub: 200,
      scoreReward: 4, capacitorValue: 30_000,
      attacks: [
        { pattern: 'curtain', cooldownTicks: 320, firstShotDelayTicks: 340, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 640, grazeEligible: false,
          zoneKind: 'mortar_zone', zoneShape: 'circle', zoneRadiusFx: 4_096,
          zoneTelegraphTicks: 64, zoneDurationTicks: 12 },
      ],
    },
    {
      id: 'boss_s1_colossus_core', role: 'core', armorGroup: 0, maxHpSub: 420_000, armorBps: 0,
      hitboxRadiusFx: 5_120, offsetXFx: 0, offsetYFx: 0, contactDamageSub: 300,
      scoreReward: 185, capacitorValue: 60_000,
      attacks: [],
    },
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      coreAttacks: [
        { pattern: 'curtain', cooldownTicks: 195, firstShotDelayTicks: 150, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 5, spreadAng: 224, bulletRadiusFx: 640, grazeEligible: true },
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
        { pattern: 'curtain', cooldownTicks: 230, firstShotDelayTicks: 95, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 640, grazeEligible: false,
          zoneKind: 'mortar_zone', zoneShape: 'circle', zoneRadiusFx: 5_120,
          zoneTelegraphTicks: 64, zoneDurationTicks: 12 },
        { pattern: 'aimed', cooldownTicks: 170, firstShotDelayTicks: 75, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 3, spreadAng: 64, bulletRadiusFx: 448, grazeEligible: true },
        { pattern: 'spiral', cooldownTicks: 84, firstShotDelayTicks: 135, rangeFx: 92_160,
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
        // Single escort corvette on right flank, well clear of the left-flank recovery blimp.
        { atTick: 0, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000,
          path: 'hover_then_leave' },
        // Phase-2 recovery Red Blimp spawns on phase entry on the left flank so fast clears never skip it.
        { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'power' },
        { atTick: 320, enemyId: 'enemy_boss_drone', count: 2, spacingTicks: 24,
          xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'straight' },
      ],
    },
    {
      hpThresholdBps: 3_000,
      motion: {
        kind: 'charge_lunge',
        lungeYFx: 33_280, // 130 px (readable forward surge leaving 230 px of dodge room)
        chargeSpeedFx: 256,
        retreatSpeedFx: 208,
        warningTicks: 66, // 1.1 s unmistakable exhaust-flare telegraph
        dwellTicks: 48,
        cycleTicks: 330,
        amplitudeFx: 12_288,
        periodTicks: 416,
      },
      coreAttacks: [
        { pattern: 'curtain', cooldownTicks: 145, firstShotDelayTicks: 60, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 5, spreadAng: 256, bulletRadiusFx: 448, grazeEligible: true },
        { pattern: 'spiral', cooldownTicks: 72, firstShotDelayTicks: 90, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 4, spreadAng: 256, bulletRadiusFx: 640, grazeEligible: true },
        { pattern: 'aimed', cooldownTicks: 165, firstShotDelayTicks: 120, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 3, spreadAng: 44, bulletRadiusFx: 448, grazeEligible: true },
      ],
      activePartIds: [
        'boss_s1_colossus_turret_fl',
        'boss_s1_colossus_turret_fr',
        'boss_s1_colossus_turret_rl',
        'boss_s1_colossus_turret_rr',
      ],
      spawnEvents: [
        { atTick: 260, enemyId: 'enemy_boss_drone', count: 2, spacingTicks: 24,
          xFracBps: 3_200, xStepBps: 3_600, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'straight' },
        { atTick: 480, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
          xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'straight', coopOnly: true },
      ],
    },
  ],
  pointBlankHazard: {
    triggerRadiusFx: 8_192,
    warningRadiusFx: 8_192,
    burnRadiusFx: 5_120,
    warningTicks: 54,
    burnTicks: 28,
    orbCount: 6,
    orbDamageSub: 100,
    orbSpeedFx: 460,
    cooldownTicks: 150,
    grazeEligible: false,
  },
  scoreReward: 185,
  timeoutScoreReward: 92,
  fullDismantleBonusScore: 15,
  phaseAddScoreCap: 6,
};
