/**
 * WorldState barrel. Import DAG: poolQueries → pools → worldTypes → worldConstruct → worldSchema → world.
 */

export {
  BOSS_DUEL_STATE,
  DEFAULT_WORLD_RULES,
  isPilotInSortie,
  isInBossVictoryGrace,
  OVERHAUL_REG_COUNT,
  type PilotStatus,
  type RunPhase,
  type SegmentKind,
  type BossHazardState,
  type PlayerStats,
  type RescueBeaconState,
  type PlayerState,
  type BossMotionState,
  type BossRuntimeState,
  type StageMechanicsState,
  type FormationSlot,
  type TimelineState,
  type RunRewardsState,
  type EconomyState,
  type WorldRules,
  type WorldState,
  type WorldInitTables,
  type WorldInitOptions,
} from './worldTypes';
export {
  campaignSectorIndexOf,
  worldRulesFromLaunchSpec,
  worldInitFromLaunchSpec,
  initPilotPodTrail,
  clearDash,
  resetPilotOverhaulSectorState,
  createBossState,
  createWorldState,
} from './worldConstruct';
export {
  STATE_SCHEMA,
  computeStateHash,
  serializeWorldState,
  deserializeWorldState,
  restoreWorldState,
  cloneWorldState,
  validateResumedWorld,
  type SchemaNode,
  type SerializedWorldState,
} from './worldSchema';

export { INPUT_BIT } from '../constants';
