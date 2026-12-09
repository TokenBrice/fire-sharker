// Fire Sharker v0.6 — Unique Classic 10-Stage Campaign Bosses (Stages 2–10; Stage 1 has 2 mini-bosses & no end boss).
//
// Each boss follows its own decoded 68K handler from the 1990 Mega Drive ROM (`BOSS_TBL` records,
// RE report `spawns/REPORT.md` §3), mapped onto Fire Sharker's `BossDef` attack vocabulary:
//   - ROM "aimed big-bullet fan"      -> `aimed` with `bulletCount` + `spreadAng` (total fan width, 1024 = 360°)
//   - ROM "straight-down volley"      -> `curtain` (fan centred on `ANGLE_DOWN`)
//   - ROM "rotating arms / stream"    -> `spiral` (`spreadAng` = angle between arms, rotates per encounter tick)
//   - ROM "N-shot ring"               -> `radial` (`spreadAng` = total arc, evenly split across `bulletCount`)
//   - ROM "rail cannon"               -> bound `rail_line` beam with a readable telegraph
// Part ids & logical offsets are locked with the 2× boss sprites (`offsetFx = offsetPx * 256`).
//
// Tuning targets: 25–50 s TTK at Starter Lv 2–6, generous 120 s (`7_200` tick) timeouts, every pattern
// telegraphed by a `firstShotDelayTicks` lead-in and gapped wide enough to dodge at cruise speed.
//
// Pure deterministic integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import {
  BOSS_CORE_ARMOR_MULT_BPS,
  COOP_BOSS_HP_SCALE_BPS,
  ENEMY_BULLET_MED_FX,
} from '../../../sim/constants';
import { divTrunc } from '../../../sim/math/fixed';
import type {
  BossDef,
  BossMotionDef,
  BossPartDef,
  BossPartRole,
  BossPhaseDef,
  BossPartId,
  EnemyAttackDef,
  EnemyAttackPattern,
  EnemyBulletShape,
  SpawnEventDef,
} from '../../types';

export type ClassicBossId =
  | 'boss_c2_gantry'
  | 'boss_c3_battleship'
  | 'boss_c4_rail_dome'
  | 'boss_c5_hover_tank'
  | 'boss_c6_super_bomber'
  | 'boss_c7_bomber_trio'
  | 'boss_c8_carrier'
  | 'boss_c9_hovercraft_trio'
  | 'boss_c10_mega_fortress';

/**
 * Canonical 90 s Classic boss timeout. v0.9 b1: bosses whose `average` human-bot fights run long override it via
 * `ClassicBossOpts.timeoutTicks` (v0.9 b1/c1: C3 8_100, C5–C9 6_000, C10 7_200 since v0.9 g1) for >= 40% headroom over the slowest plane.
 */
export const CLASSIC_BOSS_TIMEOUT_TICKS = 5_400;
/** Classic boss HP pacing scale (80% of raw table so every boss clears briskly in 25–52 s with zero timeouts). */
const CLASSIC_BOSS_HP_PACING_NUM = 8;
const CLASSIC_BOSS_HP_PACING_DEN = 10;

/** One logical px in Q24.8 fixed point. */
export const PX = 256;
export const RANGE_FX = 92_160;

/* ------------------------------------------------------------------ */
/* Compact integer builders                                            */
/* ------------------------------------------------------------------ */

export interface AttackOpts {
  readonly cd: number;
  readonly delay: number;
  readonly count: number;
  readonly spread: number;
  readonly speed?: number;
  readonly shape?: EnemyBulletShape;
  readonly radius?: number;
  readonly damage?: number;
  readonly spiralAng?: number;
  readonly spiralDir?: 1 | -1;
}

export function atk(pattern: EnemyAttackPattern, o: AttackOpts): EnemyAttackDef {
  const base: EnemyAttackDef = {
    pattern,
    cooldownTicks: o.cd,
    firstShotDelayTicks: o.delay,
    rangeFx: RANGE_FX,
    bulletShape: o.shape ?? 'orb',
    bulletDamageSub: o.damage ?? 100,
    bulletSpeedFx: o.speed ?? ENEMY_BULLET_MED_FX,
    bulletCount: o.count,
    spreadAng: o.spread,
    bulletRadiusFx: o.radius ?? 512,
    grazeEligible: true,
  };
  if (o.spiralAng === undefined && o.spiralDir === undefined) return base;
  return {
    ...base,
    ...(o.spiralAng !== undefined ? { spiralAngPerTick: o.spiralAng } : {}),
    ...(o.spiralDir !== undefined ? { spiralDir: o.spiralDir } : {}),
  };
}

/** Telegraphed, source-bound downward rail-cannon beam (`rail_line`). */
export function railBeam(cd: number, delay: number, lengthPx: number): EnemyAttackDef {
  return {
    pattern: 'rail_line',
    cooldownTicks: cd,
    firstShotDelayTicks: delay,
    rangeFx: RANGE_FX,
    bulletShape: 'needle',
    bulletDamageSub: 150,
    bulletSpeedFx: 0,
    bulletCount: 1,
    spreadAng: 0,
    bulletRadiusFx: 1_024,
    grazeEligible: true,
    isBeam: true,
    bindToSource: true,
    beamLengthFx: lengthPx * PX,
    telegraphTicks: 54,
    durationTicks: 30,
  };
}

export interface PartOpts {
  readonly armorGroup?: number;
  readonly armorBps?: number;
  readonly radiusPx?: number;
  readonly score?: number;
  readonly slidePx?: number;
  readonly slidePeriodTicks?: number;
  readonly activeFromPhase?: number;
  readonly slideYPx?: number;
  readonly slidePhaseTicks?: number;
}

export function part(
  id: BossPartId,
  role: BossPartRole,
  offsetXPx: number,
  offsetYPx: number,
  maxHpSub: number,
  attacks: readonly EnemyAttackDef[],
  o: PartOpts = {},
): BossPartDef {
  const isCore = role === 'core';
  const def: BossPartDef = {
    id,
    role,
    armorGroup: o.armorGroup ?? 0,
    maxHpSub,
    armorBps: o.armorBps ?? 0,
    hitboxRadiusFx: (o.radiusPx ?? (isCore ? 16 : 11)) * PX,
    offsetXFx: offsetXPx * PX,
    offsetYFx: offsetYPx * PX,
    contactDamageSub: isCore ? 300 : 200,
    scoreReward: o.score ?? (isCore ? 18 : 2),
    capacitorValue: isCore ? 70_000 : 24_000,
    attacks,
  };
  if (
    o.slidePx === undefined &&
    o.slideYPx === undefined &&
    o.slidePhaseTicks === undefined &&
    o.activeFromPhase === undefined
  ) {
    return def;
  }
  return {
    ...def,
    ...(o.slidePx !== undefined ? { slideOffsetXFx: o.slidePx * PX } : {}),
    ...(o.slideYPx !== undefined ? { slideOffsetYFx: o.slideYPx * PX } : {}),
    ...(o.slidePx !== undefined || o.slideYPx !== undefined
      ? { slidePeriodTicks: o.slidePeriodTicks ?? 240 }
      : {}),
    ...(o.slidePhaseTicks !== undefined ? { slidePhaseOffsetTicks: o.slidePhaseTicks } : {}),
    ...(o.activeFromPhase !== undefined ? { activeFromPhase: o.activeFromPhase } : {}),
  };
}

/** Phase-2 recovery power carrier (one guaranteed P per boss, matching the Core boss convention). */
export function powerBlimp(atTick: number, xFracBps: number): SpawnEventDef {
  return {
    atTick,
    enemyId: 'enemy_red_blimp',
    count: 1,
    spacingTicks: 0,
    xFracBps,
    xStepBps: 0,
    entryOffsetFx: 4_096,
    hpScaleBps: 10_000,
    path: 'hover_then_leave',
    guaranteedDrop: 'power',
  };
}

export interface ClassicBossOpts {
  readonly id: ClassicBossId;
  readonly layer: 'ground' | 'air';
  readonly maxHpSub: number;
  readonly extendOnDefeat: boolean;
  readonly motion: BossMotionDef;
  readonly hoverYPx: number;
  readonly parts: readonly BossPartDef[];
  readonly phases: readonly BossPhaseDef[];
  readonly scoreReward: number;
  readonly hullHalfWPx?: number;
  readonly hullHalfHPx?: number;
  /** Per-boss timeout override (default `CLASSIC_BOSS_TIMEOUT_TICKS`). */
  readonly timeoutTicks?: number;
}

export function classicBoss(o: ClassicBossOpts): BossDef {
  const pacedMaxHp = divTrunc(o.maxHpSub * CLASSIC_BOSS_HP_PACING_NUM, CLASSIC_BOSS_HP_PACING_DEN);
  const pacedParts: readonly BossPartDef[] = o.parts.map((p) => ({
    ...p,
    maxHpSub: divTrunc(p.maxHpSub * CLASSIC_BOSS_HP_PACING_NUM, CLASSIC_BOSS_HP_PACING_DEN),
  }));
  const def: BossDef = {
    id: o.id,
    layer: o.layer,
    maxHpSub: pacedMaxHp,
    coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
    coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
    timeoutTicks: o.timeoutTicks ?? CLASSIC_BOSS_TIMEOUT_TICKS,
    bombDamageCapSub: divTrunc(pacedMaxHp * 35, 1_000),
    extendOnDefeat: o.extendOnDefeat,
    motion: o.motion,
    phaseTrigger: 'core_hp',
    entrySpeedFx: 384,
    hoverYFx: o.hoverYPx * PX,
    contactDamageSub: 300,
    parts: pacedParts,
    phases: o.phases,
    pointBlankHazard: null,
    scoreReward: o.scoreReward,
    timeoutScoreReward: divTrunc(o.scoreReward, 2),
    fullDismantleBonusScore: 10,
    phaseAddScoreCap: 4,
  };
  if (o.hullHalfWPx === undefined || o.hullHalfHPx === undefined) return def;
  return { ...def, hullContactBox: { halfW: o.hullHalfWPx * PX, halfH: o.hullHalfHPx * PX } };
}
