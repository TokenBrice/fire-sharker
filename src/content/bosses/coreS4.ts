// Fire Sharker — Core Sector 4 boss table (per-sector split of the Core V2 barrel; one file per sector).
// Split verbatim from `src/content/bosses/coreS1toS6.ts` (Core V2 Wave 0, D-079/D-080) so no two lanes ever share a file.
// Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import {
  BOSS_CORE_ARMOR_MULT_BPS,
  COOP_BOSS_HP_SCALE_BPS,
  ENEMY_BULLET_FAST_FX,
  ENEMY_BULLET_MED_FX,
  ENEMY_BULLET_SLOW_FX,
} from '../../sim/constants';
import type { BossDef } from '../types';

/* ------------------------------------------------------------------ */
/* Sector 4 Boss: Twin-Hull Leviathan (16,200 HP, Tether & Enrage)    */
/* ------------------------------------------------------------------ */
export const BOSS_S4_TWIN_LEVIATHAN: BossDef = {
  id: 'boss_s4_twin_leviathan',
  layer: 'ground',
  maxHpSub: 1_020_000,
  coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
  coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
  timeoutTicks: 7_200,
  bombDamageCapSub: 56_700,
  extendOnDefeat: true,
  motion: { kind: 'twin_orbit', amplitudeFx: 8_192, periodTicks: 512, separationFx: 0 },
  phaseTrigger: 'core_hp',
  entrySpeedFx: 384,
  hoverYFx: 23_040,
  contactDamageSub: 300,
  parts: [
    // Left Hull (armorGroup 0)
    {
      id: 'boss_s4_twin_leviathan_turret_fl', role: 'turret', armorGroup: 0, maxHpSub: 150_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: -11_776, offsetYFx: 4_608, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 32_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 155, firstShotDelayTicks: 140, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true },
      ],
    },
    {
      id: 'boss_s4_twin_leviathan_turret_rl', role: 'turret', armorGroup: 0, maxHpSub: 150_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: -11_776, offsetYFx: -4_608, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 32_000,
      attacks: [
        { pattern: 'curtain', cooldownTicks: 185, firstShotDelayTicks: 230, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 4, spreadAng: 160, bulletRadiusFx: 512, grazeEligible: true },
      ],
    },
    // Right Hull (armorGroup 1)
    {
      id: 'boss_s4_twin_leviathan_turret_fr', role: 'turret', armorGroup: 1, maxHpSub: 150_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: 11_776, offsetYFx: 4_608, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 32_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 165, firstShotDelayTicks: 195, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true },
      ],
    },
    {
      id: 'boss_s4_twin_leviathan_turret_rr', role: 'turret', armorGroup: 1, maxHpSub: 150_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: 11_776, offsetYFx: -4_608, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 32_000,
      attacks: [
        { pattern: 'curtain', cooldownTicks: 185, firstShotDelayTicks: 290, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 4, spreadAng: 160, bulletRadiusFx: 512, grazeEligible: true },
      ],
    },
    // Dual Independent Cores (armorGroup 0 & armorGroup 1) with alternating converging X-beams.
    {
      id: 'boss_s4_twin_leviathan_core_l', role: 'core', armorGroup: 0, maxHpSub: 510_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: -8_704, offsetYFx: 0, contactDamageSub: 300,
      scoreReward: 9, capacitorValue: 45_000,
      attacks: [
        { pattern: 'beam', cooldownTicks: 250, firstShotDelayTicks: 150, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
          isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 50, durationTicks: 28 },
      ],
    },
    {
      id: 'boss_s4_twin_leviathan_core_r', role: 'core', armorGroup: 1, maxHpSub: 510_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: 8_704, offsetYFx: 0, contactDamageSub: 300,
      scoreReward: 9, capacitorValue: 45_000,
      attacks: [
        { pattern: 'beam', cooldownTicks: 250, firstShotDelayTicks: 275, rangeFx: 92_160,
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
        partAId: 'boss_s4_twin_leviathan_core_l',
        partBId: 'boss_s4_twin_leviathan_core_r',
        damageSub: 150,
        widthFx: 1_792,
        telegraphTicks: 48,
        durationTicks: 72,
        cooldownTicks: 240,
      },
      coreAttacks: [
        { pattern: 'curtain', cooldownTicks: 180, firstShotDelayTicks: 150, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 7, spreadAng: 256, bulletRadiusFx: 640, grazeEligible: true },
      ],
      activePartIds: [
        'boss_s4_twin_leviathan_turret_fl',
        'boss_s4_twin_leviathan_turret_rl',
        'boss_s4_twin_leviathan_turret_fr',
        'boss_s4_twin_leviathan_turret_rr',
      ],
      spawnEvents: [
        { atTick: 600, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h', coopOnly: true },
      ],
    },
    {
      hpThresholdBps: 6_500,
      tetherAttack: {
        partAId: 'boss_s4_twin_leviathan_core_l',
        partBId: 'boss_s4_twin_leviathan_core_r',
        damageSub: 150,
        widthFx: 1_792,
        telegraphTicks: 48,
        durationTicks: 84,
        cooldownTicks: 210,
      },
      coreAttacks: [
        { pattern: 'aimed', cooldownTicks: 155, firstShotDelayTicks: 65, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 5, spreadAng: 96, bulletRadiusFx: 448, grazeEligible: true },
        { pattern: 'spiral', cooldownTicks: 58, firstShotDelayTicks: 120, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 4, spreadAng: 256, bulletRadiusFx: 640, grazeEligible: true },
      ],
      activePartIds: [
        'boss_s4_twin_leviathan_turret_fl',
        'boss_s4_twin_leviathan_turret_rl',
        'boss_s4_twin_leviathan_turret_fr',
        'boss_s4_twin_leviathan_turret_rr',
      ],
      spawnEvents: [
        { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'power' },
        { atTick: 120, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
          xFracBps: 7_800, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_ambush' },
        { atTick: 320, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
          xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h', minThreatRank: 1 },
      ],
    },
    {
      hpThresholdBps: 3_000,
      tetherAttack: {
        partAId: 'boss_s4_twin_leviathan_core_l',
        partBId: 'boss_s4_twin_leviathan_core_r',
        damageSub: 150,
        widthFx: 1_792,
        telegraphTicks: 48,
        durationTicks: 84,
        cooldownTicks: 195,
      },
      coreAttacks: [
        { pattern: 'beam', cooldownTicks: 185, firstShotDelayTicks: 70, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 2, spreadAng: 112, bulletRadiusFx: 1_152, grazeEligible: true,
          isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 36 },
        { pattern: 'spiral', cooldownTicks: 48, firstShotDelayTicks: 105, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 5, spreadAng: 204, bulletRadiusFx: 640, grazeEligible: true },
      ],
      activePartIds: [
        'boss_s4_twin_leviathan_turret_fl',
        'boss_s4_twin_leviathan_turret_rl',
        'boss_s4_twin_leviathan_turret_fr',
        'boss_s4_twin_leviathan_turret_rr',
      ],
      spawnEvents: [
        { atTick: 120, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 30,
          xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h' },
        { atTick: 420, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_ambush', coopOnly: true },
      ],
    },
  ],
  enragePhases: [
    // Right Core survives -> Solar Lance Overclock (snap-dash waypoints + rotating sweep beams).
    {
      survivingPartId: 'boss_s4_twin_leviathan_core_r',
      variantIndex: 1,
      label: 'solar_lance_overclock',
      hpThresholdBps: 10_000,
      motion: {
        kind: 'waypoints',
        points: [
          { xFx: 18_432, yFx: 21_504, dwellTicks: 85 },
          { xFx: 50_688, yFx: 21_504, dwellTicks: 85 },
          { xFx: 34_560, yFx: 25_600, dwellTicks: 95 },
        ],
        speedFx: 320,
      },
      coreAttacks: [
        { pattern: 'beam', cooldownTicks: 165, firstShotDelayTicks: 55, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 2, spreadAng: 144, bulletRadiusFx: 1_024, grazeEligible: true,
          isBeam: true, bindToSource: true, beamAngVelAng: 2,
          beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 48 },
        { pattern: 'aimed', cooldownTicks: 120, firstShotDelayTicks: 80, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
          bulletCount: 5, spreadAng: 84, bulletRadiusFx: 448, grazeEligible: true },
      ],
      activePartIds: [
        'boss_s4_twin_leviathan_turret_fr',
        'boss_s4_twin_leviathan_turret_rr',
      ],
      spawnEvents: [
        { atTick: 120, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
          xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h' },
      ],
    },
    // Left Core survives -> Sandstorm Barrage (figure-8 + counter-rotating spirals + heavy rockets).
    {
      survivingPartId: 'boss_s4_twin_leviathan_core_l',
      variantIndex: 2,
      label: 'sandstorm_barrage',
      hpThresholdBps: 10_000,
      motion: {
        kind: 'swoop_figure8',
        amplitudeXFx: 15_360,
        amplitudeYFx: 2_560,
        periodTicks: 384,
      },
      coreAttacks: [
        { pattern: 'spiral', cooldownTicks: 46, firstShotDelayTicks: 45, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 4, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true,
          spiralAngPerTick: 11, spiralDir: 1 },
        { pattern: 'spiral', cooldownTicks: 54, firstShotDelayTicks: 70, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 4, spreadAng: 256, bulletRadiusFx: 448, grazeEligible: true,
          spiralAngPerTick: 11, spiralDir: -1 },
        { pattern: 'aimed', cooldownTicks: 165, firstShotDelayTicks: 90, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 2, spreadAng: 64, bulletRadiusFx: 512, grazeEligible: true,
          ordnanceKind: 'heavy_rocket' },
      ],
      activePartIds: [
        'boss_s4_twin_leviathan_turret_fl',
        'boss_s4_twin_leviathan_turret_rl',
      ],
      spawnEvents: [
        { atTick: 120, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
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
  scoreReward: 18,
  timeoutScoreReward: 9,
  fullDismantleBonusScore: 10,
  phaseAddScoreCap: 6,
};
