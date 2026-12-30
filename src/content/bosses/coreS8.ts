// Fire Sharker — Core Sector 8 boss table (per-sector split of the Core V2 barrel; the S8 lane owns this file in Waves 2–3).
// Rebuilt from the legacy Tempest Supercarrier in Core V2 Wave 2 (D-079/D-080/D-084) as TEMPEST MAW:
//   P1 (100–65%) Tentacle Sweep & Mine-Feed — lashers hurl curved brine needles, grappler claws grip destructible
//     storm mines (shoot a gripped mine: x3 detonation on the holder), siphons arc a telegraphed storm tether. The
//     Sonar Dive already runs in this phase (`phaseIndex` 0): the 48t sonar warning (presence 2) starts at elapsed tick
//     331 and the hull is under (presence 3) for 90 ticks from tick 379.
//   P2 (65–30%)  Sonar Dive, continued — presenceCycle keeps diving with 48t sonar warnings, storm-skiff escorts gated
//     on the siphons, T4 twin cross-mantle lightning (minThreatRank 4).
//   P3 (30–0%)   Maelstrom Eye — alternating hurricane windEvent every 200t (<= 80 fx/t, >= 48t telegraph), spiral
//     torrents from the exposed mantle eye and T5-tightened tether / wind telegraphs (24t floor).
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
/* Sector 8 Boss: TEMPEST MAW (28,000 HP, Abyssal Mechanical Kraken)  */
/* ------------------------------------------------------------------ */

/**
 * Shared Sonar Dive presence cycle (`boss.elapsedTicks`, every part dives together): 5.5 s surfaced, a 48 t dive
 * ripple, 1.5 s intangible beneath the swell, then a 48 t surfacing sonar (516 t per lap). Only the 90 t submerged
 * span is invulnerable (17.4 % of the lap), so a Spread pilot never stares at an empty trench for 4 s.
 */
const SONAR_DIVE_CYCLE = { surfaceTicks: 330, warningTicks: 48, submergedTicks: 90 } as const;

export const BOSS_S8_STORM_KRAKEN: BossDef = {
  id: 'boss_s8_storm_kraken',
  layer: 'ground',
  maxHpSub: 1_000_000,
  coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
  coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
  timeoutTicks: 6_600,
  bombDamageCapSub: 98_000, // 3.5% of 28,000 HP
  extendOnDefeat: false,
  motion: { kind: 'patrol_sine', amplitudeFx: 12_288, periodTicks: 480 },
  phaseTrigger: 'core_hp',
  entrySpeedFx: 384,
  hoverYFx: 23_040,
  contactDamageSub: 300,
  parts: [
    // Armored mantle eye: dives with the whole kraken (Sonar Dive) and stays ×4 armored while any tentacle stands.
    {
      id: 'boss_s8_storm_kraken_core', role: 'core', armorGroup: 0, maxHpSub: 1_000_000, armorBps: 0,
      hitboxRadiusFx: 4_608, offsetXFx: 0, offsetYFx: 0, contactDamageSub: 300,
      scoreReward: 20, capacitorValue: 95_000,
      attacks: [],
      presence: SONAR_DIVE_CYCLE,
    },
    // Outer lashers: breach into the air layer while surfaced, sweeping whip-tips hurling curved brine needles.
    {
      id: 'boss_s8_arm_lasher_l', role: 'hardpoint', armorGroup: 0, maxHpSub: 280_000, armorBps: 0,
      hitboxRadiusFx: 4_096, offsetXFx: -17_408, offsetYFx: 6_144, contactDamageSub: 150,
      scoreReward: 2, capacitorValue: 26_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 180, firstShotDelayTicks: 120, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
          bulletCount: 2, spreadAng: 36, bulletRadiusFx: 384, grazeEligible: true },
        { pattern: 'spiral', cooldownTicks: 300, firstShotDelayTicks: 210, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 3, spreadAng: 85, bulletRadiusFx: 384, grazeEligible: true,
          spiralAngPerTick: 6, spiralDir: 1 },
      ],
      pose: {
        kind: 'arc_limb', parentId: 'boss_s8_storm_kraken_core',
        offsetXFx: -17_408, offsetYFx: 6_144, angle1024: 384,
        bulgeAng: 80, bulgePeriodTicks: 180, bulgePhaseStepAng: 64,
      },
      presence: SONAR_DIVE_CYCLE,
      layerOverride: 'air',
      onBreakRevenge: { minThreatRank: 3, attack: { pattern: 'radial', cooldownTicks: 1, firstShotDelayTicks: 0, rangeFx: 92_160,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 8, spreadAng: 1_024, bulletRadiusFx: 384, grazeEligible: true } },
    },
    {
      id: 'boss_s8_arm_lasher_r', role: 'hardpoint', armorGroup: 0, maxHpSub: 280_000, armorBps: 0,
      hitboxRadiusFx: 4_096, offsetXFx: 17_408, offsetYFx: 6_144, contactDamageSub: 150,
      scoreReward: 2, capacitorValue: 26_000,
      attacks: [
        { pattern: 'aimed', cooldownTicks: 195, firstShotDelayTicks: 180, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
          bulletCount: 2, spreadAng: 36, bulletRadiusFx: 384, grazeEligible: true },
        { pattern: 'spiral', cooldownTicks: 320, firstShotDelayTicks: 255, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 3, spreadAng: 85, bulletRadiusFx: 384, grazeEligible: true,
          spiralAngPerTick: 6, spiralDir: -1 },
      ],
      pose: {
        kind: 'arc_limb', parentId: 'boss_s8_storm_kraken_core',
        offsetXFx: 17_408, offsetYFx: 6_144, angle1024: 128,
        bulgeAng: 80, bulgePeriodTicks: 180, bulgePhaseStepAng: 64,
      },
      presence: SONAR_DIVE_CYCLE,
      layerOverride: 'air',
      onBreakRevenge: { minThreatRank: 3, attack: { pattern: 'radial', cooldownTicks: 1, firstShotDelayTicks: 0, rangeFx: 92_160,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 8, spreadAng: 1_024, bulletRadiusFx: 384, grazeEligible: true } },
    },
    // Mine-grappler claws: each holds a destructible storm mine; shooting it detonates ×3 on the holder.
    {
      id: 'boss_s8_arm_grappler_l', role: 'hardpoint', armorGroup: 0, maxHpSub: 320_000, armorBps: 0,
      hitboxRadiusFx: 4_096, offsetXFx: -11_264, offsetYFx: 9_216, contactDamageSub: 150,
      scoreReward: 2, capacitorValue: 30_000,
      attacks: [],
      pose: {
        kind: 'arc_limb', parentId: 'boss_s8_storm_kraken_core',
        offsetXFx: -11_264, offsetYFx: 9_216, angle1024: 352,
        bulgeAng: 56, bulgePeriodTicks: 210, bulgePhaseStepAng: 48,
      },
      presence: SONAR_DIVE_CYCLE,
      grabOrdnance: {
        attack: { pattern: 'curtain', cooldownTicks: 150, firstShotDelayTicks: 0, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 768, grazeEligible: true, ordnanceKind: 'mine' },
        damageSub: 30_000, holdTicks: 240, cooldownTicks: 150,
      },
      onBreakRevenge: { minThreatRank: 3, attack: { pattern: 'radial', cooldownTicks: 1, firstShotDelayTicks: 0, rangeFx: 92_160,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 8, spreadAng: 1_024, bulletRadiusFx: 384, grazeEligible: true } },
    },
    {
      id: 'boss_s8_arm_grappler_r', role: 'hardpoint', armorGroup: 0, maxHpSub: 320_000, armorBps: 0,
      hitboxRadiusFx: 4_096, offsetXFx: 11_264, offsetYFx: 9_216, contactDamageSub: 150,
      scoreReward: 2, capacitorValue: 30_000,
      attacks: [],
      pose: {
        kind: 'arc_limb', parentId: 'boss_s8_storm_kraken_core',
        offsetXFx: 11_264, offsetYFx: 9_216, angle1024: 160,
        bulgeAng: 56, bulgePeriodTicks: 210, bulgePhaseStepAng: 48,
      },
      presence: SONAR_DIVE_CYCLE,
      grabOrdnance: {
        attack: { pattern: 'curtain', cooldownTicks: 150, firstShotDelayTicks: 0, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: 0,
          bulletCount: 1, spreadAng: 0, bulletRadiusFx: 768, grazeEligible: true, ordnanceKind: 'mine' },
        damageSub: 30_000, holdTicks: 240, cooldownTicks: 150,
      },
      onBreakRevenge: { minThreatRank: 3, attack: { pattern: 'radial', cooldownTicks: 1, firstShotDelayTicks: 0, rangeFx: 92_160,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 8, spreadAng: 1_024, bulletRadiusFx: 384, grazeEligible: true } },
    },
    // Maelstrom siphons: power the twin storm-arc tethers across the mantle and summon storm-skiff escorts.
    {
      id: 'boss_s8_arm_siphon_l', role: 'hardpoint', armorGroup: 0, maxHpSub: 300_000, armorBps: 0,
      hitboxRadiusFx: 4_096, offsetXFx: -16_384, offsetYFx: 15_360, contactDamageSub: 150,
      scoreReward: 2, capacitorValue: 28_000,
      attacks: [],
      pose: {
        kind: 'arc_limb', parentId: 'boss_s8_storm_kraken_core',
        offsetXFx: -16_384, offsetYFx: 15_360, angle1024: 320,
        bulgeAng: 48, bulgePeriodTicks: 240, bulgePhaseStepAng: 40,
      },
      presence: SONAR_DIVE_CYCLE,
      onBreakRevenge: { minThreatRank: 3, attack: { pattern: 'radial', cooldownTicks: 1, firstShotDelayTicks: 0, rangeFx: 92_160,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 8, spreadAng: 1_024, bulletRadiusFx: 384, grazeEligible: true } },
    },
    {
      id: 'boss_s8_arm_siphon_r', role: 'hardpoint', armorGroup: 0, maxHpSub: 300_000, armorBps: 0,
      hitboxRadiusFx: 4_096, offsetXFx: 16_384, offsetYFx: 15_360, contactDamageSub: 150,
      scoreReward: 2, capacitorValue: 28_000,
      attacks: [],
      pose: {
        kind: 'arc_limb', parentId: 'boss_s8_storm_kraken_core',
        offsetXFx: 16_384, offsetYFx: 15_360, angle1024: 192,
        bulgeAng: 48, bulgePeriodTicks: 240, bulgePhaseStepAng: 40,
      },
      presence: SONAR_DIVE_CYCLE,
      onBreakRevenge: { minThreatRank: 3, attack: { pattern: 'radial', cooldownTicks: 1, firstShotDelayTicks: 0, rangeFx: 92_160,
        bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
        bulletCount: 8, spreadAng: 1_024, bulletRadiusFx: 384, grazeEligible: true } },
    },
  ],
  phases: [
    {
      // Phase 1 — Tentacle Sweep & Mine-Feed (100%–65%).
      hpThresholdBps: 10_000,
      coreAttacks: [
        { pattern: 'aimed', cooldownTicks: 200, firstShotDelayTicks: 150, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 3, spreadAng: 64, bulletRadiusFx: 448, grazeEligible: true },
      ],
      activePartIds: [
        'boss_s8_arm_lasher_l',
        'boss_s8_arm_lasher_r',
        'boss_s8_arm_grappler_l',
        'boss_s8_arm_grappler_r',
        'boss_s8_arm_siphon_l',
        'boss_s8_arm_siphon_r',
      ],
      spawnEvents: [],
      tethers: [
        // Telecast storm-arc across the lower mantle; the siphon tips carry it while both stand.
        { partAId: 'boss_s8_arm_siphon_l', partBId: 'boss_s8_arm_siphon_r',
          damageSub: 150, widthFx: 1_024, telegraphTicks: 54, durationTicks: 90, cooldownTicks: 320,
          threatTelegraph: { deltaTicks: 24 } },
      ],
    },
    {
      // Phase 2 — Sonar Dive (65%–30%): dive cycles, storm-skiff escorts, T4 cross-mantle lightning.
      hpThresholdBps: 6_500,
      motion: { kind: 'patrol_sine', amplitudeFx: 16_384, periodTicks: 420 },
      coreAttacks: [
        // D-084 T4: twin cross-mantle lightning burst, exclusive to Threat 4+.
        { pattern: 'rail_line', cooldownTicks: 260, firstShotDelayTicks: 120, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 2, spreadAng: 128, bulletRadiusFx: 1_152, grazeEligible: true,
          isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 36,
          minThreatRank: 4 },
        { pattern: 'aimed', cooldownTicks: 170, firstShotDelayTicks: 60, rangeFx: 92_160,
          bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
          bulletCount: 5, spreadAng: 96, bulletRadiusFx: 448, grazeEligible: true },
      ],
      activePartIds: [
        'boss_s8_arm_lasher_l',
        'boss_s8_arm_lasher_r',
        'boss_s8_arm_grappler_l',
        'boss_s8_arm_grappler_r',
        'boss_s8_arm_siphon_l',
        'boss_s8_arm_siphon_r',
      ],
      tethers: [
        { partAId: 'boss_s8_arm_siphon_l', partBId: 'boss_s8_arm_siphon_r',
          damageSub: 150, widthFx: 1_024, telegraphTicks: 48, durationTicks: 90, cooldownTicks: 280,
          threatTelegraph: { deltaTicks: 24 } },
        { partAId: 'boss_s8_arm_grappler_l', partBId: 'boss_s8_arm_grappler_r',
          damageSub: 150, widthFx: 896, telegraphTicks: 48, durationTicks: 70, cooldownTicks: 340,
          threatTelegraph: { deltaTicks: 20 } },
      ],
      summons: [
        {
          enemyId: 'enemy_storm_skiff', count: 2, path: 'strafe_h', hpScaleBps: 10_000,
          intervalTicks: 420, initialDelayTicks: 60, maxAlive: 2, phaseAddScoreCap: 6,
          requiresPartId: 'boss_s8_arm_siphon_l', spawnFromPart: true,
        },
        {
          enemyId: 'enemy_storm_skiff', count: 2, path: 'strafe_h', hpScaleBps: 10_000,
          intervalTicks: 420, initialDelayTicks: 210, maxAlive: 2, phaseAddScoreCap: 6,
          requiresPartId: 'boss_s8_arm_siphon_r', spawnFromPart: true,
        },
      ],
      spawnEvents: [
        { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'power' },
      ],
    },
    {
      // Phase 3 — Maelstrom Eye (30%–0%): alternating hurricane every 200 t (first cue 6 t in), spiral torrents, mine-feed frenzy.
      hpThresholdBps: 3_000,
      motion: { kind: 'patrol_sine', amplitudeFx: 15_360, periodTicks: 360 },
      windEvent: {
        intervalTicks: 200,
        telegraphTicks: 54,
        durationTicks: 140,
        forceFx: 78,
        alternating: true,
        threatTelegraph: { deltaTicks: 24 },
      },
      coreAttacks: [
        // Rhythmic spiral torrents from the exposed crimson-cyan mantle eye.
        { pattern: 'spiral', cooldownTicks: 62, firstShotDelayTicks: 55, rangeFx: 92_160,
          bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
          bulletCount: 4, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true,
          spiralAngPerTick: 11, spiralDir: -1 },
        { pattern: 'rail_line', cooldownTicks: 220, firstShotDelayTicks: 90, rangeFx: 92_160,
          bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
          bulletCount: 2, spreadAng: 128, bulletRadiusFx: 1_152, grazeEligible: true,
          isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 36,
          minThreatRank: 4 },
      ],
      activePartIds: [
        'boss_s8_arm_lasher_l',
        'boss_s8_arm_lasher_r',
        'boss_s8_arm_grappler_l',
        'boss_s8_arm_grappler_r',
        'boss_s8_arm_siphon_l',
        'boss_s8_arm_siphon_r',
      ],
      tethers: [
        { partAId: 'boss_s8_arm_siphon_l', partBId: 'boss_s8_arm_siphon_r',
          damageSub: 150, widthFx: 1_024, telegraphTicks: 44, durationTicks: 90, cooldownTicks: 260,
          threatTelegraph: { deltaTicks: 24 } },
        { partAId: 'boss_s8_arm_grappler_l', partBId: 'boss_s8_arm_grappler_r',
          damageSub: 150, widthFx: 896, telegraphTicks: 44, durationTicks: 70, cooldownTicks: 300,
          threatTelegraph: { deltaTicks: 20 } },
      ],
      summons: [
        {
          enemyId: 'enemy_storm_skiff', count: 2, path: 'strafe_h', hpScaleBps: 10_000,
          intervalTicks: 420, initialDelayTicks: 60, maxAlive: 2, phaseAddScoreCap: 6,
          requiresPartId: 'boss_s8_arm_siphon_l', spawnFromPart: true,
        },
        {
          enemyId: 'enemy_storm_skiff', count: 2, path: 'strafe_h', hpScaleBps: 10_000,
          intervalTicks: 420, initialDelayTicks: 210, maxAlive: 2, phaseAddScoreCap: 6,
          requiresPartId: 'boss_s8_arm_siphon_r', spawnFromPart: true,
        },
      ],
      spawnEvents: [],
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
  antiSlop: {
    signature: 'articulated_kraken_mine_feed',
    silhouetteShifts: ['burrow', 'breach'],
    consequences: {
      boss_s8_arm_lasher_l: ['limb_sweep'],
      boss_s8_arm_lasher_r: ['limb_sweep'],
      boss_s8_arm_grappler_l: ['limb_sweep', 'mine_grab'],
      boss_s8_arm_grappler_r: ['limb_sweep', 'mine_grab'],
      boss_s8_arm_siphon_l: ['limb_sweep', 'tether', 'summon'],
      boss_s8_arm_siphon_r: ['limb_sweep', 'tether', 'summon'],
    },
    origins: ['hull_center', 'limb', 'below_player', 'tether', 'summon', 'arena_hazard'],
  },
};
