/**
 * Fire Sharker v0.7 — modular weapon behavior registry (IMPLEMENTATION_PLAN_V0.7 §3.1, Wave 1.2 Seat 1B).
 *
 * `WEAPON_BEHAVIORS` is the single lookup Wave 3.1A wires into `fireWeapon` (`fire`), `stepShotsVsEnemies`
 * (`onShotHit` / `onShotKill`), `stepPlayerShots` (`stepPilotOverhaulShots` + `stepOrbiters`) and the
 * `applyFalloff` falloff exemption. Import DAG stays acyclic: behavior → shared → weapons → index.
 */
import type { WeaponId } from '@content/types';
import type { WeaponBehaviorHandler } from './behavior';
import { BEAM_BEHAVIOR } from './beam';
import { CHAKRAM_BEHAVIOR } from './chakram';
import { FLAME_BEHAVIOR } from './flame';
import { FLAMER_BEHAVIOR } from './flamer';
import { SEEKER_BEHAVIOR } from './seeker';
import { SPREAD_BEHAVIOR } from './spread';

export const WEAPON_BEHAVIORS: Readonly<Record<WeaponId, WeaponBehaviorHandler>> = {
  wpn_spread: SPREAD_BEHAVIOR,
  wpn_flame: FLAME_BEHAVIOR,
  wpn_beam: BEAM_BEHAVIOR,
  wpn_seeker: SEEKER_BEHAVIOR,
  wpn_flamer: FLAMER_BEHAVIOR,
  wpn_chakram: CHAKRAM_BEHAVIOR,
};

export {
  ANCHOR_MERGE_RADIUS_FX,
  ANCHOR_SCREEN_MARGIN_FX,
  ANCHOR_STATE,
  FUSE_MODE,
  FUSE_PAYLOAD,
  MAX_ANCHORS_PER_PILOT,
  MAX_FUSE_GEN_DEPTH,
  MAX_ORBITERS_PER_PILOT,
  MAX_SHOT_HIT_UIDS,
  ORBITER_HARD_CEILING,
  PROC_KEY,
  SEEKER_LAUNCH_COAST_TICKS,
  SHOT_BEHAVIOR,
  VOLLEY_FLAG,
  cardBossFloorDeltaBps,
  cardBossPeakDeltaBps,
  FAMILY_FLIGHT,
  FAMILY_FOCUS,
  FAMILY_ROLE,
  SEGMENT_FLAG,
  cardParams,
  weaponBossTargetCeilingBps,
  hasUpgradeBit,
  ownedRank,
  resetOverhaulVolley,
  resolveVolleyRanks,
  upgradeBit,
  upgradeId,
} from './behavior';
export type {
  AnchorStateKind,
  BossHitGeometry,
  FuseModeKind,
  FusePayloadKind,
  OverhaulVolleyState,
  ShotBehaviorKind,
  V07FireParams,
  V07OrbiterHitFn,
  V07PilotWeaponView,
  V07PrimaryTagFn,
  V07ShotEmitterContext,
  V07ShotSlotView,
  V07ShotSpawnSpec,
  V07WeaponTables,
  WeaponBehaviorHandler,
} from './behavior';
export type { BareVolleyExpectationFn } from './shared';
export {
  ANCHOR_PULSE_DAMAGE_BPS,
  ARC_NONBOSS_HOP_BPS,
  BOSS_DPS_WINDOW_TICKS,
  ORBIT_CENTER,
  REFLECT_SPEED_FX,
  ORBIT_HIT_DAMAGE_BPS,
  OVERHAUL_BOSS_BUDGET_BPS,
  OVERHAUL_BOSS_TARGET_MAX_BPS,
  OVERHAUL_BOSS_TARGET_MIN_BPS,
  SEEKER_BASE_TURN_ANG,
  SHARD_DAMAGE_BPS,
  SHARD_MAX_AGE_TICKS,
  SPLIT_CHILD_DAMAGE_BPS,
  SPLASH_DAMAGE_BPS,
  TESLA_BOLT_BPS,
  WALL_BANK_MARGIN_FX,
  applyOverhaulBossBudget,
  applyOverhaulCadence,
  baseWeaponDpsSub,
  bossBudgetSubPerWindow,
  clampAnchorY,
  countPilotAnchors,
  countPilotOrbiters,
  createBaseWeaponBehavior,
  damageSegmentWith,
  emitTierVolley,
  findEnemyNearIn,
  nearestOrdnanceToAnyPilotIn,
  noPrimaryTag,
  reflectOrdnanceShot,
  resolveOrbitCentre,
  ensureOrbiters,
  fanVolleyExpectation,
  flamerSweepOffsetAng,
  getOverhaulContext,
  initV07ShotFields,
  isShotActivated,
  laneHitsTarget,
  normalizedBonusDamageSub,
  overhaulBossConditionBps,
  overhaulBossConditionDamageSub,
  overhaulBossFloorTargetBps,
  overhaulBossHitScaleBps,
  overhaulBossPeakTargetBps,
  overhaulBossTargetBps,
  plantOrRefreshAnchor,
  pushHitUidRing,
  spawnOrbiter,
  spawnRadialShards,
  spawnShardFan,
  spawnShotAt,
  seekerCoastTicks,
  seekerTurnRateAng,
  spawnSplitChildren,
  stepFuseShot,
  stepPilotOverhaulShots,
  stepPlantedAnchor,
  sweepLaneHitBps,
  syncOrStepPilotOrbiters,
  tagAnchorOnRangeEnd,
  tagFuse,
  triggerFusePayload,
} from './shared';
export { BEAM_BEHAVIOR } from './beam';
export { CHAKRAM_BEHAVIOR } from './chakram';
export { FLAME_BEHAVIOR } from './flame';
export { FLAMER_BEHAVIOR } from './flamer';
export { SEEKER_BEHAVIOR } from './seeker';
export { BREACH_SLUG_CLASS, SPREAD_BEHAVIOR, SPREAD_REG } from './spread';
