// Fire Sharker — Core Sector 2 boss table (per-sector split of the Core V2 barrel; one file per sector).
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
/* Sector 2 Boss: Azure Dreadnought (10,400 HP, Catapults & Mines)    */
/* ------------------------------------------------------------------ */
export const BOSS_S2_DREADNOUGHT: BossDef = {
  id: 'boss_s2_dreadnought',
  layer: 'ground',
  maxHpSub: 580_000,
  coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
  coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
  timeoutTicks: 7_200,
  bombDamageCapSub: 36_400,
  extendOnDefeat: true,
  motion: { kind: 'patrol_sine', amplitudeFx: 12_288, periodTicks: 512 },
  phaseTrigger: 'core_hp',
  entrySpeedFx: 384,
  hoverYFx: 23_040,
  contactDamageSub: 300,
  parts: [
    {
      id: 'boss_s2_dreadnought_turret_fl', role: 'turret', armorGroup: 0, maxHpSub: 80_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: -9_216, offsetYFx: 4_608, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 26_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 155, firstShotDelayTicks: 140, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 3, spreadAng: 52, bulletRadiusFx: 448, grazeEligible: true },
      ],
    },
    {
      id: 'boss_s2_dreadnought_turret_fr', role: 'turret', armorGroup: 0, maxHpSub: 80_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: 9_216, offsetYFx: 4_608, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 26_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 165, firstShotDelayTicks: 200, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 3, spreadAng: 52, bulletRadiusFx: 448, grazeEligible: true },
      ],
    },
    {
      id: 'boss_s2_dreadnought_turret_rl', role: 'turret', armorGroup: 0, maxHpSub: 80_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: -9_728, offsetYFx: -4_096, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 26_000,
      attacks: [
        { pattern: 'curtain', cooldownTicks: 185, firstShotDelayTicks: 260, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 4, spreadAng: 160, bulletRadiusFx: 512, grazeEligible: true },
      ],
    },
    {
      id: 'boss_s2_dreadnought_turret_rr', role: 'turret', armorGroup: 0, maxHpSub: 80_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: 9_728, offsetYFx: -4_096, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 26_000,
      attacks: [
        { pattern: 'curtain', cooldownTicks: 185, firstShotDelayTicks: 320, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 4, spreadAng: 160, bulletRadiusFx: 512, grazeEligible: true },
      ],
    },
    // Aft Flight-Deck Catapults (`requiresPartId` summons launch torpedo bombers & escort corvettes while intact).
    {
      id: 'boss_s2_dreadnought_aa_l', role: 'hardpoint', armorGroup: 0, maxHpSub: 70_000, armorBps: 0,
      hitboxRadiusFx: 2_304, offsetXFx: -4_608, offsetYFx: -5_632, contactDamageSub: 150,
      scoreReward: 2, capacitorValue: 20_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 140, firstShotDelayTicks: 170, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
          bulletCount: 2, spreadAng: 28, bulletRadiusFx: 384, grazeEligible: true },
      ],
    },
    {
      id: 'boss_s2_dreadnought_aa_r', role: 'hardpoint', armorGroup: 0, maxHpSub: 70_000, armorBps: 0,
      hitboxRadiusFx: 2_304, offsetXFx: 4_608, offsetYFx: -5_632, contactDamageSub: 150,
      scoreReward: 2, capacitorValue: 20_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 140, firstShotDelayTicks: 230, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
          bulletCount: 2, spreadAng: 28, bulletRadiusFx: 384, grazeEligible: true },
      ],
    },
    {
      id: 'boss_s2_dreadnought_core', role: 'core', armorGroup: 0, maxHpSub: 580_000, armorBps: 0,
      hitboxRadiusFx: 3_584, offsetXFx: 0, offsetYFx: 0, contactDamageSub: 300,
      scoreReward: 18, capacitorValue: 70_000,
      attacks: [],
    },
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      coreAttacks: [
        { pattern: 'curtain', cooldownTicks: 175, firstShotDelayTicks: 145, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 7, spreadAng: 256, bulletRadiusFx: 640, grazeEligible: true },
      ],
      activePartIds: [
        'boss_s2_dreadnought_turret_fl',
        'boss_s2_dreadnought_turret_fr',
        'boss_s2_dreadnought_turret_rl',
        'boss_s2_dreadnought_turret_rr',
        'boss_s2_dreadnought_aa_l',
        'boss_s2_dreadnought_aa_r',
      ],
      summons: [
        {
          enemyId: 'enemy_torpedo_bomber', count: 2, path: 'dive', hpScaleBps: 10_000,
          intervalTicks: 300, initialDelayTicks: 120, maxAlive: 2, phaseAddScoreCap: 6,
          requiresPartId: 'boss_s2_dreadnought_aa_l', spawnFromPart: true,
        },
        {
          enemyId: 'enemy_missile_corvette', count: 1, path: 'hover_then_leave', hpScaleBps: 12_000,
          intervalTicks: 340, initialDelayTicks: 200, maxAlive: 2, phaseAddScoreCap: 6,
          requiresPartId: 'boss_s2_dreadnought_aa_r', spawnFromPart: true,
        },
      ],
      spawnEvents: [
        { atTick: 600, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_loop', coopOnly: true },
      ],
    },
    {
      hpThresholdBps: 6_500,
      motion: { kind: 'patrol_sine', amplitudeFx: 15_360, periodTicks: 448 },
      coreAttacks: [
        // Braking Sea-Mine Torpedoes: launch at 410 fx/t and brake after 55t (y ≈ 185 px).
        { pattern: 'curtain', cooldownTicks: 210, firstShotDelayTicks: 80, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 3, spreadAng: 128, bulletRadiusFx: 768, grazeEligible: true,
          ordnanceKind: 'mine', brakeAfterTicks: 55 },
        { pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 60, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 5, spreadAng: 96, bulletRadiusFx: 448, grazeEligible: true },
        { pattern: 'spiral', cooldownTicks: 60, firstShotDelayTicks: 115, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 4, spreadAng: 256, bulletRadiusFx: 640, grazeEligible: true },
      ],
      activePartIds: [
        'boss_s2_dreadnought_turret_fl',
        'boss_s2_dreadnought_turret_fr',
        'boss_s2_dreadnought_turret_rl',
        'boss_s2_dreadnought_turret_rr',
        'boss_s2_dreadnought_aa_l',
        'boss_s2_dreadnought_aa_r',
      ],
      summons: [
        {
          enemyId: 'enemy_torpedo_bomber', count: 2, path: 'dive', hpScaleBps: 11_000,
          intervalTicks: 280, initialDelayTicks: 90, maxAlive: 2, phaseAddScoreCap: 6,
          requiresPartId: 'boss_s2_dreadnought_aa_l', spawnFromPart: true,
        },
        {
          enemyId: 'enemy_missile_corvette', count: 1, path: 'hover_then_leave', hpScaleBps: 12_500,
          intervalTicks: 320, initialDelayTicks: 160, maxAlive: 2, phaseAddScoreCap: 6,
          requiresPartId: 'boss_s2_dreadnought_aa_r', spawnFromPart: true,
        },
      ],
      spawnEvents: [
        { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'power' },
        { atTick: 320, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_loop', minThreatRank: 1 },
      ],
    },
    {
      hpThresholdBps: 3_000,
      motion: { kind: 'patrol_sine', amplitudeFx: 16_384, periodTicks: 384 },
      coreAttacks: [
        { pattern: 'curtain', cooldownTicks: 195, firstShotDelayTicks: 70, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 4, spreadAng: 160, bulletRadiusFx: 768, grazeEligible: true,
          ordnanceKind: 'mine', brakeAfterTicks: 55 },
        { pattern: 'spiral', cooldownTicks: 48, firstShotDelayTicks: 55, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 6, spreadAng: 170, bulletRadiusFx: 640, grazeEligible: true },
        { pattern: 'rail_line', cooldownTicks: 210, firstShotDelayTicks: 110, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_280, grazeEligible: true,
          isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 36 },
      ],
      activePartIds: [
        'boss_s2_dreadnought_turret_fl',
        'boss_s2_dreadnought_turret_fr',
        'boss_s2_dreadnought_turret_rl',
        'boss_s2_dreadnought_turret_rr',
        'boss_s2_dreadnought_aa_l',
        'boss_s2_dreadnought_aa_r',
      ],
      summons: [
        {
          enemyId: 'enemy_carrier_ace', count: 2, path: 'ace_loop', hpScaleBps: 11_000,
          intervalTicks: 300, initialDelayTicks: 100, maxAlive: 2, phaseAddScoreCap: 6,
          requiresPartId: 'boss_s2_dreadnought_aa_l', spawnFromPart: true,
        },
      ],
      spawnEvents: [
        { atTick: 420, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'dive', coopOnly: true },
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
