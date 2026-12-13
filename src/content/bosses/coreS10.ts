// Fire Sharker — Core Sector 10 boss table (per-sector split of the Core V2 barrel; the S10 lane owns this file in Waves 2–3).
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
/* Sector 10 Final Boss: Crimson Sovereign (31,200 HP, 3-Stage Air)   */
/* ------------------------------------------------------------------ */
export const BOSS_S10_CRIMSON_SOVEREIGN: BossDef = {
  id: 'boss_s10_crimson_sovereign',
  layer: 'air',
  maxHpSub: 1_440_000,
  coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
  coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
  timeoutTicks: 7_200,
  bombDamageCapSub: 109_200, // 3.5% of 31,200 HP
  extendOnDefeat: false,
  motion: { kind: 'patrol_sine', amplitudeFx: 11_264, periodTicks: 460, verticalAmpFx: 1_536 },
  phaseTrigger: 'parts_destroyed',
  hullContactBox: { halfW: 9_216, halfH: 4_096 }, // 36 x 16 logical px center fuselage (clears rear-wing crossover)
  entrySpeedFx: 384,
  hoverYFx: 23_040,
  contactDamageSub: 300,
  parts: [
    // Phase 1 (activeFromPhase: 0): 4 outer wing batteries (4 x 2,200 = 8,800 HP)
    {
      id: 'boss_s10_crimson_sovereign_wing_fl', role: 'turret', armorGroup: 0, activeFromPhase: 0, maxHpSub: 220_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: -14_848, offsetYFx: 4_608, contactDamageSub: 200,
      scoreReward: 3, capacitorValue: 34_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 145, firstShotDelayTicks: 125, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true },
      ],
    },
    {
      id: 'boss_s10_crimson_sovereign_wing_fr', role: 'turret', armorGroup: 0, activeFromPhase: 0, maxHpSub: 220_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: 14_848, offsetYFx: 4_608, contactDamageSub: 200,
      scoreReward: 3, capacitorValue: 34_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 155, firstShotDelayTicks: 185, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true },
      ],
    },
    {
      id: 'boss_s10_crimson_sovereign_wing_rl', role: 'turret', armorGroup: 0, activeFromPhase: 0, maxHpSub: 220_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: -13_824, offsetYFx: -5_120, contactDamageSub: 200,
      scoreReward: 3, capacitorValue: 34_000,
      attacks: [
        { pattern: 'rail_line', cooldownTicks: 225, firstShotDelayTicks: 145, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
          isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 32 },
      ],
    },
    {
      id: 'boss_s10_crimson_sovereign_wing_rr', role: 'turret', armorGroup: 0, activeFromPhase: 0, maxHpSub: 220_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: 13_824, offsetYFx: -5_120, contactDamageSub: 200,
      scoreReward: 3, capacitorValue: 34_000,
      attacks: [
        { pattern: 'rail_line', cooldownTicks: 225, firstShotDelayTicks: 260, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
          isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 32 },
      ],
    },
    // Phase 2 (activeFromPhase: 1): 2 inner Storm Reactor Pylons unfold (2 x 4,000 = 8,000 HP)
    {
      id: 'boss_s10_crimson_sovereign_pylon_l', role: 'hardpoint', armorGroup: 0, activeFromPhase: 1, maxHpSub: 400_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: -7_168, offsetYFx: 1_536, contactDamageSub: 250,
      scoreReward: 4, capacitorValue: 45_000,
      attacks: [
        { pattern: 'beam', cooldownTicks: 255, firstShotDelayTicks: 95, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
          isBeam: true, bindToSource: true, beamAngVelAng: 1,
          beamLengthFx: 69_120, telegraphTicks: 50, durationTicks: 30 },
      ],
    },
    {
      id: 'boss_s10_crimson_sovereign_pylon_r', role: 'hardpoint', armorGroup: 0, activeFromPhase: 1, maxHpSub: 400_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: 7_168, offsetYFx: 1_536, contactDamageSub: 250,
      scoreReward: 4, capacitorValue: 45_000,
      attacks: [
        { pattern: 'beam', cooldownTicks: 255, firstShotDelayTicks: 220, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
          isBeam: true, bindToSource: true, beamAngVelAng: -1,
          beamLengthFx: 69_120, telegraphTicks: 50, durationTicks: 30 },
      ],
    },
    // Phase 3 (activeFromPhase: 2): Sovereign Apex Core exposed (14,400 HP)
    {
      id: 'boss_s10_crimson_sovereign_core', role: 'core', armorGroup: 0, activeFromPhase: 2, maxHpSub: 1_440_000, armorBps: 0,
      hitboxRadiusFx: 4_352, offsetXFx: 0, offsetYFx: 0, contactDamageSub: 300,
      scoreReward: 30, capacitorValue: 100_000,
      attacks: [],
    },
  ],
  phases: [
    {
      // Phase 1 (Wing Guard): diagonal alternating shutters (fl+rr vs fr+rl) + 7-orb core curtain.
      hpThresholdBps: 10_000,
      partShutterCycle: {
        groupA: ['boss_s10_crimson_sovereign_wing_fl', 'boss_s10_crimson_sovereign_wing_rr'],
        groupB: ['boss_s10_crimson_sovereign_wing_fr', 'boss_s10_crimson_sovereign_wing_rl'],
        periodTicks: 150,
      },
      coreAttacks: [
        { pattern: 'curtain', cooldownTicks: 170, firstShotDelayTicks: 135, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 7, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true },
      ],
      activePartIds: [
        'boss_s10_crimson_sovereign_wing_fl',
        'boss_s10_crimson_sovereign_wing_fr',
        'boss_s10_crimson_sovereign_wing_rl',
        'boss_s10_crimson_sovereign_wing_rr',
      ],
      spawnEvents: [
        { atTick: 540, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_ambush', coopOnly: true },
      ],
    },
    {
      // Phase 2 (Crown Dive / Pylons): figure-8 patrol within ±54 px + pylon-to-pylon plasma tether (no wind/mortar stack).
      hpThresholdBps: 6_500,
      motion: {
        kind: 'swoop_figure8',
        amplitudeXFx: 13_824, // ±54 px max horizontal excursion so the 234x172 hull stays inside 270 px
        amplitudeYFx: 3_072,
        periodTicks: 300,
      },
      tetherAttack: {
        partAId: 'boss_s10_crimson_sovereign_pylon_l',
        partBId: 'boss_s10_crimson_sovereign_pylon_r',
        damageSub: 150,
        widthFx: 1_792,
        telegraphTicks: 52,
        durationTicks: 56,
        cooldownTicks: 290,
      },
      coreAttacks: [
        { pattern: 'aimed', cooldownTicks: 155, firstShotDelayTicks: 75, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 5, spreadAng: 96, bulletRadiusFx: 448, grazeEligible: true },
        { pattern: 'spiral', cooldownTicks: 62, firstShotDelayTicks: 115, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 4, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true },
      ],
      activePartIds: [
        'boss_s10_crimson_sovereign_pylon_l',
        'boss_s10_crimson_sovereign_pylon_r',
      ],
      spawnEvents: [
        { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'power' },
        { atTick: 240, enemyId: 'enemy_aegis_ace', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: 14_000,
          path: 'ace_ambush' },
      ],
    },
    {
      // Phase 3 (Sovereign Finale): 5-waypoint apex weave in x ∈ [81..189] px + dual counter-spirals + finale beam + radial.
      hpThresholdBps: 3_000,
      motion: {
        kind: 'waypoints',
        points: [
          { xFx: 34_560, yFx: 21_504, dwellTicks: 28 },
          { xFx: 20_736, yFx: 24_576, dwellTicks: 26 },
          { xFx: 48_384, yFx: 24_576, dwellTicks: 26 },
          { xFx: 26_112, yFx: 20_480, dwellTicks: 26 },
          { xFx: 43_008, yFx: 20_480, dwellTicks: 26 },
        ],
        speedFx: 310,
      },
      coreAttacks: [
        { pattern: 'beam', cooldownTicks: 210, firstShotDelayTicks: 85, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 2, spreadAng: 128, bulletRadiusFx: 1_024, grazeEligible: true,
          isBeam: true, bindToSource: true, beamAngVelAng: 1,
          beamLengthFx: 69_120, telegraphTicks: 50, durationTicks: 28 },
        { pattern: 'spiral', cooldownTicks: 56, firstShotDelayTicks: 60, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 4, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true,
          spiralAngPerTick: 13, spiralDir: 1 },
        { pattern: 'spiral', cooldownTicks: 70, firstShotDelayTicks: 95, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 4, spreadAng: 256, bulletRadiusFx: 448, grazeEligible: true,
          spiralAngPerTick: 13, spiralDir: -1 },
        { pattern: 'radial', cooldownTicks: 185, firstShotDelayTicks: 190, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 10, spreadAng: 1_024, bulletRadiusFx: 448, grazeEligible: true },
      ],
      activePartIds: ['boss_s10_crimson_sovereign_core'],
      spawnEvents: [
        { atTick: 300, enemyId: 'enemy_aegis_ace', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: 14_000,
          path: 'ace_ambush' },
        { atTick: 480, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 14_000,
          path: 'ace_ambush', coopOnly: true },
      ],
    },
  ],
  pointBlankHazard: null,
  scoreReward: 30,
  timeoutScoreReward: 15,
  fullDismantleBonusScore: 15,
  phaseAddScoreCap: 6,
};
