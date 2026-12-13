// Fire Sharker — Core Sector 9 boss table (per-sector split of the Core V2 barrel; the S9 lane owns this file in Waves 2–3).
// Split verbatim from `src/content/bosses.ts` in Core V2 Wave 0 (D-079/D-080) so Waves 2–3 own one file per sector.
// Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import {
  BOSS_CORE_ARMOR_MULT_BPS,
  COOP_BOSS_HP_SCALE_BPS,
  ENEMY_BULLET_MED_FX,
  ENEMY_BULLET_SLOW_FX,
} from '../../sim/constants';
import type { BossDef } from '../types';

/* ------------------------------------------------------------------ */
/* Sector 9 Boss: Aegis Monolith (29,600 HP, Dual Cores & Slide Pods) */
/* ------------------------------------------------------------------ */
export const BOSS_S9_AEGIS_MONOLITH: BossDef = {
  id: 'boss_s9_aegis_monolith',
  layer: 'ground',
  maxHpSub: 1_760_000, // 2 x 880,000 dual cores
  coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
  coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
  timeoutTicks: 7_200,
  bombDamageCapSub: 103_600, // 3.5% of 29,600 HP
  extendOnDefeat: false,
  motion: {
    kind: 'rail_traverse',
    trackXsFx: [34_560, 17_408, 34_560, 51_712],
    speedFx: 240,
    dwellTicks: 120,
  },
  phaseTrigger: 'core_hp',
  entrySpeedFx: 384,
  hoverYFx: 23_040,
  contactDamageSub: 300,
  parts: [
    // Left Bastion (armorGroup 0) — LOCKED S9 socket geometry (cores ±27px, pods ±44px sliding ±8px, rear turrets ±54px)
    {
      id: 'boss_s9_aegis_monolith_pod_l', role: 'turret', armorGroup: 0, maxHpSub: 300_000, armorBps: 0,
      hitboxRadiusFx: 2_560, offsetXFx: -11_264, offsetYFx: 3_584, contactDamageSub: 200,
      slideOffsetXFx: -2_048, slidePeriodTicks: 240, slidePhaseOffsetTicks: 0,
      scoreReward: 3, capacitorValue: 34_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 125, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true },
      ],
    },
    {
      id: 'boss_s9_aegis_monolith_turret_rl', role: 'turret', armorGroup: 0, maxHpSub: 300_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: -13_824, offsetYFx: -4_608, contactDamageSub: 200,
      scoreReward: 3, capacitorValue: 34_000,
      attacks: [
        { pattern: 'rail_line', cooldownTicks: 265, firstShotDelayTicks: 165, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
          isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 50, durationTicks: 30 },
      ],
    },
    // Right Bastion (armorGroup 1)
    {
      id: 'boss_s9_aegis_monolith_pod_r', role: 'turret', armorGroup: 1, maxHpSub: 300_000, armorBps: 0,
      hitboxRadiusFx: 2_560, offsetXFx: 11_264, offsetYFx: 3_584, contactDamageSub: 200,
      slideOffsetXFx: 2_048, slidePeriodTicks: 240, slidePhaseOffsetTicks: 120,
      scoreReward: 3, capacitorValue: 34_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 155, firstShotDelayTicks: 185, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true },
      ],
    },
    {
      id: 'boss_s9_aegis_monolith_turret_rr', role: 'turret', armorGroup: 1, maxHpSub: 300_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: 13_824, offsetYFx: -4_608, contactDamageSub: 200,
      scoreReward: 3, capacitorValue: 34_000,
      attacks: [
        { pattern: 'rail_line', cooldownTicks: 265, firstShotDelayTicks: 280, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
          isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 50, durationTicks: 30 },
      ],
    },
    // Dual Independent Bastion Cores
    {
      id: 'boss_s9_aegis_monolith_core_l', role: 'core', armorGroup: 0, maxHpSub: 880_000, armorBps: 0,
      hitboxRadiusFx: 3_072, offsetXFx: -6_912, offsetYFx: 0, contactDamageSub: 300,
      scoreReward: 11, capacitorValue: 50_000,
      attacks: [
        { pattern: 'beam', cooldownTicks: 270, firstShotDelayTicks: 155, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
          isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 50, durationTicks: 28 },
      ],
    },
    {
      id: 'boss_s9_aegis_monolith_core_r', role: 'core', armorGroup: 1, maxHpSub: 880_000, armorBps: 0,
      hitboxRadiusFx: 3_072, offsetXFx: 6_912, offsetYFx: 0, contactDamageSub: 300,
      scoreReward: 11, capacitorValue: 50_000,
      attacks: [
        { pattern: 'beam', cooldownTicks: 270, firstShotDelayTicks: 275, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
          isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 50, durationTicks: 28 },
      ],
    },
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      tetherAttack: {
        partAId: 'boss_s9_aegis_monolith_core_l',
        partBId: 'boss_s9_aegis_monolith_core_r',
        damageSub: 150,
        widthFx: 1_792,
        telegraphTicks: 52,
        durationTicks: 68,
        cooldownTicks: 260,
      },
      coreAttacks: [
        { pattern: 'curtain', cooldownTicks: 170, firstShotDelayTicks: 140, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 7, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true },
      ],
      activePartIds: [
        'boss_s9_aegis_monolith_pod_l',
        'boss_s9_aegis_monolith_pod_r',
        'boss_s9_aegis_monolith_turret_rl',
        'boss_s9_aegis_monolith_turret_rr',
      ],
      spawnEvents: [
        { atTick: 600, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h', coopOnly: true },
      ],
    },
    {
      hpThresholdBps: 6_500,
      tetherAttack: {
        partAId: 'boss_s9_aegis_monolith_core_l',
        partBId: 'boss_s9_aegis_monolith_core_r',
        damageSub: 150,
        widthFx: 1_792,
        telegraphTicks: 52,
        durationTicks: 72,
        cooldownTicks: 240,
      },
      coreAttacks: [
        { pattern: 'aimed', cooldownTicks: 145, firstShotDelayTicks: 65, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 5, spreadAng: 96, bulletRadiusFx: 448, grazeEligible: true },
        { pattern: 'spiral', cooldownTicks: 54, firstShotDelayTicks: 115, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 4, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true },
      ],
      activePartIds: [
        'boss_s9_aegis_monolith_pod_l',
        'boss_s9_aegis_monolith_pod_r',
        'boss_s9_aegis_monolith_turret_rl',
        'boss_s9_aegis_monolith_turret_rr',
      ],
      spawnEvents: [
        { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'power' },
        { atTick: 120, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h' },
        { atTick: 320, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
          xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_ambush', minThreatRank: 1 },
      ],
    },
    {
      hpThresholdBps: 3_000,
      tetherAttack: {
        partAId: 'boss_s9_aegis_monolith_core_l',
        partBId: 'boss_s9_aegis_monolith_core_r',
        damageSub: 150,
        widthFx: 1_792,
        telegraphTicks: 52,
        durationTicks: 72,
        cooldownTicks: 220,
      },
      coreAttacks: [
        { pattern: 'beam', cooldownTicks: 175, firstShotDelayTicks: 65, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 2, spreadAng: 112, bulletRadiusFx: 1_152, grazeEligible: true,
          isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 36 },
        { pattern: 'spiral', cooldownTicks: 46, firstShotDelayTicks: 95, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 5, spreadAng: 204, bulletRadiusFx: 512, grazeEligible: true },
      ],
      activePartIds: [
        'boss_s9_aegis_monolith_pod_l',
        'boss_s9_aegis_monolith_pod_r',
        'boss_s9_aegis_monolith_turret_rl',
        'boss_s9_aegis_monolith_turret_rr',
      ],
      spawnEvents: [
        { atTick: 140, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 30,
          xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h' },
        { atTick: 420, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_ambush', coopOnly: true },
      ],
    },
  ],
  enragePhases: [
    // Right Core survives -> Bastion Lance Sweep (snap waypoints + rotating scissor beams).
    {
      survivingPartId: 'boss_s9_aegis_monolith_core_r',
      variantIndex: 1,
      label: 'bastion_lance_sweep',
      hpThresholdBps: 10_000,
      motion: {
        kind: 'waypoints',
        points: [
          { xFx: 17_408, yFx: 21_504, dwellTicks: 60 },
          { xFx: 51_712, yFx: 21_504, dwellTicks: 60 },
          { xFx: 34_560, yFx: 25_600, dwellTicks: 60 },
        ],
        speedFx: 320,
      },
      coreAttacks: [
        { pattern: 'beam', cooldownTicks: 200, firstShotDelayTicks: 65, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 2, spreadAng: 144, bulletRadiusFx: 1_024, grazeEligible: true,
          isBeam: true, bindToSource: true, beamAngVelAng: 1,
          beamLengthFx: 69_120, telegraphTicks: 52, durationTicks: 34 },
        { pattern: 'aimed', cooldownTicks: 145, firstShotDelayTicks: 85, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 4, spreadAng: 84, bulletRadiusFx: 448, grazeEligible: true },
      ],
      activePartIds: [
        'boss_s9_aegis_monolith_pod_r',
        'boss_s9_aegis_monolith_turret_rr',
      ],
      spawnEvents: [
        { atTick: 120, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 35,
          xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h' },
      ],
    },
    // Left Core survives -> Monolith Overdrive (figure-8 counter-spirals + heavy rockets).
    {
      survivingPartId: 'boss_s9_aegis_monolith_core_l',
      variantIndex: 2,
      label: 'monolith_overdrive',
      hpThresholdBps: 10_000,
      motion: {
        kind: 'swoop_figure8',
        amplitudeXFx: 14_336,
        amplitudeYFx: 2_560,
        periodTicks: 384,
      },
      coreAttacks: [
        { pattern: 'spiral', cooldownTicks: 44, firstShotDelayTicks: 45, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 4, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true,
          spiralAngPerTick: 12, spiralDir: 1 },
        { pattern: 'spiral', cooldownTicks: 52, firstShotDelayTicks: 70, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 4, spreadAng: 256, bulletRadiusFx: 448, grazeEligible: true,
          spiralAngPerTick: 12, spiralDir: -1 },
        { pattern: 'aimed', cooldownTicks: 160, firstShotDelayTicks: 90, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 2, spreadAng: 64, bulletRadiusFx: 512, grazeEligible: true,
          ordnanceKind: 'heavy_rocket' },
      ],
      activePartIds: [
        'boss_s9_aegis_monolith_pod_l',
        'boss_s9_aegis_monolith_turret_rl',
      ],
      spawnEvents: [
        { atTick: 120, enemyId: 'enemy_aegis_ace', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_ambush' },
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
  scoreReward: 24,
  timeoutScoreReward: 12,
  fullDismantleBonusScore: 12,
  phaseAddScoreCap: 6,
};
