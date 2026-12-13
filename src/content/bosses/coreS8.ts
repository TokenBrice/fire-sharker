// Fire Sharker — Core Sector 8 boss table (per-sector split of the Core V2 barrel; the S8 lane owns this file in Waves 2–3).
// Split verbatim from `src/content/bosses.ts` in Core V2 Wave 0 (D-079/D-080) so Waves 2–3 own one file per sector.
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
/* Sector 8 Boss: Tempest Supercarrier (28,000 HP, Gale & Catapults)  */
/* ------------------------------------------------------------------ */
export const BOSS_S8_STORM_KRAKEN: BossDef = {
  id: 'boss_s8_storm_kraken',
  layer: 'ground',
  maxHpSub: 1_480_000,
  coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
  coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
  timeoutTicks: 7_200,
  bombDamageCapSub: 98_000, // 3.5% of 28,000 HP
  extendOnDefeat: false,
  motion: { kind: 'patrol_sine', amplitudeFx: 12_288, periodTicks: 480 },
  phaseTrigger: 'core_hp',
  entrySpeedFx: 384,
  hoverYFx: 23_040,
  contactDamageSub: 300,
  parts: [
    {
      id: 'boss_s8_storm_kraken_turret_fl', role: 'turret', armorGroup: 0, maxHpSub: 220_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: -11_264, offsetYFx: 6_144, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 32_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 135, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true },
      ],
    },
    {
      id: 'boss_s8_storm_kraken_turret_fr', role: 'turret', armorGroup: 0, maxHpSub: 220_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: 11_264, offsetYFx: 6_144, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 32_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 160, firstShotDelayTicks: 195, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true },
      ],
    },
    {
      id: 'boss_s8_storm_kraken_turret_rl', role: 'turret', armorGroup: 0, maxHpSub: 220_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: -12_288, offsetYFx: -4_608, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 32_000,
      attacks: [
        { pattern: 'curtain', cooldownTicks: 180, firstShotDelayTicks: 245, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 4, spreadAng: 176, bulletRadiusFx: 512, grazeEligible: true },
      ],
    },
    {
      id: 'boss_s8_storm_kraken_turret_rr', role: 'turret', armorGroup: 0, maxHpSub: 220_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: 12_288, offsetYFx: -4_608, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 32_000,
      attacks: [
        { pattern: 'curtain', cooldownTicks: 180, firstShotDelayTicks: 305, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 4, spreadAng: 176, bulletRadiusFx: 512, grazeEligible: true },
      ],
    },
    {
      id: 'boss_s8_storm_kraken_catapult_l', role: 'hardpoint', armorGroup: 0, maxHpSub: 220_000, armorBps: 0,
      hitboxRadiusFx: 2_560, offsetXFx: -5_632, offsetYFx: -6_144, contactDamageSub: 150,
      scoreReward: 2, capacitorValue: 26_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 140, firstShotDelayTicks: 165, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
          bulletCount: 2, spreadAng: 28, bulletRadiusFx: 384, grazeEligible: true },
      ],
    },
    {
      id: 'boss_s8_storm_kraken_catapult_r', role: 'hardpoint', armorGroup: 0, maxHpSub: 220_000, armorBps: 0,
      hitboxRadiusFx: 2_560, offsetXFx: 5_632, offsetYFx: -6_144, contactDamageSub: 150,
      scoreReward: 2, capacitorValue: 26_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 140, firstShotDelayTicks: 225, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
          bulletCount: 2, spreadAng: 28, bulletRadiusFx: 384, grazeEligible: true },
      ],
    },
    {
      id: 'boss_s8_storm_kraken_core', role: 'core', armorGroup: 0, maxHpSub: 1_480_000, armorBps: 0,
      hitboxRadiusFx: 4_096, offsetXFx: 0, offsetYFx: 1_024, contactDamageSub: 300,
      scoreReward: 20, capacitorValue: 95_000,
      attacks: [],
    },
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      coreAttacks: [
        { pattern: 'curtain', cooldownTicks: 170, firstShotDelayTicks: 135, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 7, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true },
      ],
      activePartIds: [
        'boss_s8_storm_kraken_turret_fl',
        'boss_s8_storm_kraken_turret_fr',
        'boss_s8_storm_kraken_turret_rl',
        'boss_s8_storm_kraken_turret_rr',
        'boss_s8_storm_kraken_catapult_l',
        'boss_s8_storm_kraken_catapult_r',
      ],
      summons: [
        // Early Phase-1 catapult launches so both deck catapults fire before being stripped.
        {
          enemyId: 'enemy_torpedo_bomber', count: 2, path: 'dive', hpScaleBps: 12_000,
          intervalTicks: 280, initialDelayTicks: 60, maxAlive: 2, phaseAddScoreCap: 6,
          requiresPartId: 'boss_s8_storm_kraken_catapult_l', spawnFromPart: true,
        },
        {
          enemyId: 'enemy_carrier_ace', count: 2, path: 'ace_loop', hpScaleBps: 12_000,
          intervalTicks: 310, initialDelayTicks: 105, maxAlive: 2, phaseAddScoreCap: 6,
          requiresPartId: 'boss_s8_storm_kraken_catapult_r', spawnFromPart: true,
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
      motion: { kind: 'patrol_sine', amplitudeFx: 15_360, periodTicks: 416 },
      windEvent: {
        intervalTicks: 300,
        telegraphTicks: 48,
        durationTicks: 140,
        forceFx: 85,
        alternating: true,
      },
      coreAttacks: [
        // Signature "Gale Gate": braking sea-mine wall synchronized with the 300t wind squall cycle.
        { pattern: 'curtain', cooldownTicks: 300, firstShotDelayTicks: 48, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 4, spreadAng: 176, bulletRadiusFx: 768, grazeEligible: true,
          ordnanceKind: 'mine', brakeAfterTicks: 55 },
        { pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 65, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 5, spreadAng: 96, bulletRadiusFx: 448, grazeEligible: true },
        { pattern: 'spiral', cooldownTicks: 56, firstShotDelayTicks: 115, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 4, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true },
      ],
      activePartIds: [
        'boss_s8_storm_kraken_turret_fl',
        'boss_s8_storm_kraken_turret_fr',
        'boss_s8_storm_kraken_turret_rl',
        'boss_s8_storm_kraken_turret_rr',
        'boss_s8_storm_kraken_catapult_l',
        'boss_s8_storm_kraken_catapult_r',
      ],
      summons: [
        {
          enemyId: 'enemy_carrier_ace', count: 2, path: 'ace_loop', hpScaleBps: 12_500,
          intervalTicks: 290, initialDelayTicks: 90, maxAlive: 2, phaseAddScoreCap: 6,
          requiresPartId: 'boss_s8_storm_kraken_catapult_l', spawnFromPart: true,
        },
        {
          enemyId: 'enemy_torpedo_bomber', count: 2, path: 'dive', hpScaleBps: 12_500,
          intervalTicks: 310, initialDelayTicks: 170, maxAlive: 2, phaseAddScoreCap: 6,
          requiresPartId: 'boss_s8_storm_kraken_catapult_r', spawnFromPart: true,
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
      motion: { kind: 'patrol_sine', amplitudeFx: 16_384, periodTicks: 360 },
      windEvent: {
        intervalTicks: 260,
        telegraphTicks: 48,
        durationTicks: 150,
        forceFx: 90,
        alternating: true,
      },
      coreAttacks: [
        // Phase 3 Gale Gate: 5-mine braking barrier synced to the 260t alternating wind interval.
        { pattern: 'curtain', cooldownTicks: 260, firstShotDelayTicks: 48, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 5, spreadAng: 200, bulletRadiusFx: 768, grazeEligible: true,
          ordnanceKind: 'mine', brakeAfterTicks: 55 },
        { pattern: 'rail_line', cooldownTicks: 200, firstShotDelayTicks: 95, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 2, spreadAng: 112, bulletRadiusFx: 1_152, grazeEligible: true,
          isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 34 },
        { pattern: 'spiral', cooldownTicks: 50, firstShotDelayTicks: 55, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 5, spreadAng: 204, bulletRadiusFx: 448, grazeEligible: true,
          spiralAngPerTick: 11, spiralDir: -1 },
      ],
      activePartIds: [
        'boss_s8_storm_kraken_turret_fl',
        'boss_s8_storm_kraken_turret_fr',
        'boss_s8_storm_kraken_turret_rl',
        'boss_s8_storm_kraken_turret_rr',
        'boss_s8_storm_kraken_catapult_l',
        'boss_s8_storm_kraken_catapult_r',
      ],
      summons: [
        {
          enemyId: 'enemy_carrier_ace', count: 2, path: 'ace_loop', hpScaleBps: 13_000,
          intervalTicks: 290, initialDelayTicks: 95, maxAlive: 2, phaseAddScoreCap: 6,
          requiresPartId: 'boss_s8_storm_kraken_catapult_l', spawnFromPart: true,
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
  scoreReward: 22,
  timeoutScoreReward: 11,
  fullDismantleBonusScore: 10,
  phaseAddScoreCap: 6,
};
