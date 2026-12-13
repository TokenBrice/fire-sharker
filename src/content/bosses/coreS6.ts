// Fire Sharker — Core Sector 6 boss table (per-sector split of the Core V2 barrel; one file per sector).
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
/* Sector 6 Boss: Airborne Otakebi (24,800 HP, 3-Stage Transform)     */
/* ------------------------------------------------------------------ */
export const BOSS_S6_OTAKEBI: BossDef = {
  id: 'boss_s6_otakebi',
  layer: 'air',
  maxHpSub: 1_240_000,
  coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
  coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
  timeoutTicks: 7_200,
  bombDamageCapSub: 86_800,
  extendOnDefeat: false,
  motion: { kind: 'patrol_sine', amplitudeFx: 11_264, periodTicks: 480, verticalAmpFx: 1_536 },
  phaseTrigger: 'parts_destroyed',
  hullContactBox: { halfW: 9_216, halfH: 5_632 }, // 36 x 22 logical px
  entrySpeedFx: 384,
  hoverYFx: 23_040,
  contactDamageSub: 300,
  parts: [
    // Phase 1 (activeFromPhase: 0): 4 outer wing batteries (4 x 1,600 = 6,400 HP)
    {
      id: 'boss_s6_otakebi_wing_fl', role: 'turret', armorGroup: 0, activeFromPhase: 0, maxHpSub: 160_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: -13_312, offsetYFx: 4_096, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 30_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 135, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true },
      ],
    },
    {
      id: 'boss_s6_otakebi_wing_fr', role: 'turret', armorGroup: 0, activeFromPhase: 0, maxHpSub: 160_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: 13_312, offsetYFx: 4_096, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 30_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 160, firstShotDelayTicks: 195, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true },
      ],
    },
    {
      id: 'boss_s6_otakebi_wing_rl', role: 'turret', armorGroup: 0, activeFromPhase: 0, maxHpSub: 160_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: -12_800, offsetYFx: -4_608, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 30_000,
      attacks: [
        { pattern: 'rail_line', cooldownTicks: 240, firstShotDelayTicks: 150, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
          isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 30 },
      ],
    },
    {
      id: 'boss_s6_otakebi_wing_rr', role: 'turret', armorGroup: 0, activeFromPhase: 0, maxHpSub: 160_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: 12_800, offsetYFx: -4_608, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 30_000,
      attacks: [
        { pattern: 'rail_line', cooldownTicks: 240, firstShotDelayTicks: 270, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
          isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 30 },
      ],
    },
    // Phase 2 (activeFromPhase: 1): 2 inner plasma pylons unfold (2 x 3,000 = 6,000 HP) with rotating prism beams
    {
      id: 'boss_s6_otakebi_pylon_l', role: 'hardpoint', armorGroup: 0, activeFromPhase: 1, maxHpSub: 300_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: -6_656, offsetYFx: 1_536, contactDamageSub: 250,
      scoreReward: 2, capacitorValue: 40_000,
      attacks: [
        { pattern: 'beam', cooldownTicks: 210, firstShotDelayTicks: 90, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
          isBeam: true, bindToSource: true, beamAngVelAng: 2,
          beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 42 },
      ],
    },
    {
      id: 'boss_s6_otakebi_pylon_r', role: 'hardpoint', armorGroup: 0, activeFromPhase: 1, maxHpSub: 300_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: 6_656, offsetYFx: 1_536, contactDamageSub: 250,
      scoreReward: 2, capacitorValue: 40_000,
      attacks: [
        { pattern: 'beam', cooldownTicks: 210, firstShotDelayTicks: 195, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
          isBeam: true, bindToSource: true, beamAngVelAng: -2,
          beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 42 },
      ],
    },
    // Phase 3 (activeFromPhase: 2): central Command Core exposed (12,400 HP)
    {
      id: 'boss_s6_otakebi_core', role: 'core', armorGroup: 0, activeFromPhase: 2, maxHpSub: 1_240_000, armorBps: 0,
      hitboxRadiusFx: 4_096, offsetXFx: 0, offsetYFx: 0, contactDamageSub: 300,
      scoreReward: 20, capacitorValue: 90_000,
      attacks: [],
    },
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      coreAttacks: [
        { pattern: 'curtain', cooldownTicks: 175, firstShotDelayTicks: 140, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 7, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true },
      ],
      activePartIds: [
        'boss_s6_otakebi_wing_fl',
        'boss_s6_otakebi_wing_fr',
        'boss_s6_otakebi_wing_rl',
        'boss_s6_otakebi_wing_rr',
      ],
      spawnEvents: [
        { atTick: 600, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_ambush', coopOnly: true },
      ],
    },
    {
      hpThresholdBps: 6_500,
      // Wing-Break Jet-Mode: sweeping figure-8 strictly within x ∈ [64..206] px (135 ± 71 px = 18_176 fx).
      motion: {
        kind: 'swoop_figure8',
        amplitudeXFx: 18_176,
        amplitudeYFx: 3_072,
        periodTicks: 384,
      },
      coreAttacks: [
        { pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 70, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 5, spreadAng: 96, bulletRadiusFx: 448, grazeEligible: true },
        { pattern: 'spiral', cooldownTicks: 58, firstShotDelayTicks: 120, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 4, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true },
      ],
      activePartIds: [
        'boss_s6_otakebi_pylon_l',
        'boss_s6_otakebi_pylon_r',
      ],
      spawnEvents: [
        { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'power' },
        // 2 armored Aegis Ace Commanders escort Jet-Mode.
        { atTick: 120, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 60,
          xFracBps: 2_400, xStepBps: 5_200, entryOffsetFx: 2_560, hpScaleBps: 25_000,
          path: 'ace_ambush' },
      ],
    },
    {
      hpThresholdBps: 3_000,
      // Core Overdrive: apex_weave with counter-rotating Fibonacci spirals + scissor beams + diamond flowers.
      motion: {
        kind: 'apex_weave',
        amplitudeXFx: 16_384,
        amplitudeYFx: 2_560,
        periodTicks: 360,
        harmonic: 3,
      },
      coreAttacks: [
        { pattern: 'beam', cooldownTicks: 185, firstShotDelayTicks: 75, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 2, spreadAng: 128, bulletRadiusFx: 1_024, grazeEligible: true,
          isBeam: true, bindToSource: true, beamAngVelAng: 1,
          beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 38 },
        { pattern: 'spiral', cooldownTicks: 48, firstShotDelayTicks: 60, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 5, spreadAng: 204, bulletRadiusFx: 512, grazeEligible: true,
          spiralAngPerTick: 13, spiralDir: 1 },
        { pattern: 'spiral', cooldownTicks: 64, firstShotDelayTicks: 90, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 4, spreadAng: 256, bulletRadiusFx: 448, grazeEligible: true,
          spiralAngPerTick: 13, spiralDir: -1 },
        { pattern: 'radial', cooldownTicks: 165, firstShotDelayTicks: 130, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 12, spreadAng: 1_024, bulletRadiusFx: 448, grazeEligible: true },
      ],
      activePartIds: ['boss_s6_otakebi_core'],
      spawnEvents: [
        { atTick: 160, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
          xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 15_000,
          path: 'ace_ambush' },
        { atTick: 420, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 15_000,
          path: 'ace_ambush', coopOnly: true },
      ],
    },
  ],
  pointBlankHazard: null,
  scoreReward: 20,
  timeoutScoreReward: 10,
  fullDismantleBonusScore: 10,
  phaseAddScoreCap: 6,
};
