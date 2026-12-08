// Frozen, fixture-local copy of the retired V1–V3 persistence schema (`SquadronSaveV1..V3`,
// `RunCheckpointV1..V3`, `LaunchRunSpec`, `ResolvedPilotLoadout`, …) exactly as the pre-v0.7 builds
// declared them in `src/content/{types,saveTypes,mirror}.ts`. Wave 3.3 deleted those declarations from
// `src/`; the legacy fixtures keep their own copy so they stay byte-stable and type-checked while
// `src/platform/storageV4.ts` reads them through its own tolerant local extractor.
import type { UserSettingsSave } from '../../../../src/content/saveTypes';
import type { BossId, SectorId, WeaponId, WeaponLevel } from '../../../../src/content/types';

export type AirframeId = 'chassis_balanced' | 'chassis_interceptor' | 'chassis_gunship' | 'chassis_phantom';

export type EvolutionId =
  | 'evol_flame_napalm'
  | 'evol_flame_backdraft'
  | 'evol_spread_flak'
  | 'evol_spread_buckshot'
  | 'evol_beam_pierce'
  | 'evol_beam_arc';

export type ModuleSlot = 'shield_core' | 'wingman' | 'ordnance' | 'avionics';

export type ModuleTier = 'standard' | 'military' | 'prototype';

export type ModuleId =
  | 'mod_shield_graze_siphon'
  | 'mod_shield_reinforced_cell'
  | 'mod_shield_kill_surge'
  | 'mod_wing_point_defense'
  | 'mod_wing_flank_turrets'
  | 'mod_wing_micro_missile'
  | 'mod_ord_salvage_emp'
  | 'mod_ord_napalm_barrage'
  | 'mod_avio_afterburner'
  | 'mod_avio_power_retention'
  | 'mod_avio_medal_tractor'
  | 'mod_avio_drone_focus';

export type BlueprintId =
  | 'bp_mod_shield_graze_siphon'
  | 'bp_mod_shield_reinforced_cell'
  | 'bp_mod_shield_kill_surge'
  | 'bp_mod_wing_point_defense'
  | 'bp_mod_wing_flank_turrets'
  | 'bp_mod_wing_micro_missile'
  | 'bp_mod_ord_salvage_emp'
  | 'bp_mod_ord_napalm_barrage'
  | 'bp_mod_avio_afterburner'
  | 'bp_mod_avio_power_retention'
  | 'bp_mod_avio_medal_tractor'
  | 'bp_mod_avio_drone_focus'
  | 'bp_proto_shield_graze_siphon'
  | 'bp_proto_shield_reinforced_cell'
  | 'bp_proto_shield_kill_surge'
  | 'bp_proto_wing_point_defense'
  | 'bp_proto_wing_flank_turrets'
  | 'bp_proto_wing_micro_missile'
  | 'bp_proto_ord_salvage_emp'
  | 'bp_proto_ord_napalm_barrage'
  | 'bp_proto_avio_afterburner'
  | 'bp_proto_avio_power_retention'
  | 'bp_proto_avio_medal_tractor'
  | 'bp_proto_avio_drone_focus'
  | 'bp_evol_flame_napalm'
  | 'bp_evol_spread_buckshot'
  | 'bp_evol_beam_arc'
  | 'bp_chassis_interceptor'
  | 'bp_chassis_gunship'
  | 'bp_chassis_phantom';

export type MirrorNodeId =
  | 'mirror_graze_collector'
  | 'mirror_reserve_hull'
  | 'mirror_shield_cap'
  | 'mirror_rerolls'
  | 'mirror_requisition'
  | 'mirror_duo_resonance'
  | 'mirror_vanguard_drop'
  | 'mirror_thrusters'
  | 'mirror_tractor_array'
  | 'mirror_ordnance_bay';

export type DraftKind = 'boon' | 'hammer_1' | 'hammer_2';

export type ContractId = string;

export type LiveryId =
  | 'livery_crimson'
  | 'livery_amber'
  | 'livery_olive'
  | 'livery_cobalt'
  | 'livery_ochre'
  | 'livery_arctic'
  | 'livery_graphite'
  | 'livery_otakebi_gold';

export type SortieKind = 'campaign' | 'boss_practice' | 'drop_in';

export interface RunRules {
  readonly kind: SortieKind;
  readonly startSectorIndex: number;
  readonly startSegmentIndex: number;
  readonly practicePhase: 1 | 2 | 3;
  readonly maxSectorIndex: number;
  readonly maxWeaponLevel: WeaponLevel;
  readonly rewardRateBps: number;
  readonly rewardsEnabled: boolean;
  readonly fragmentsEnabled: boolean;
  readonly fullClearEligible: boolean;
  readonly threatRank: number;
  readonly sortieMultCapBps: number;
  readonly grazeMomentumMaxBps: number;
  readonly armedContractId: ContractId | null;
  readonly mirrorDisabled?: boolean;
  readonly initialDraftQueue?: readonly DraftKind[];
}

export const DEFAULT_RUN_RULES: RunRules = {
  kind: 'campaign',
  startSectorIndex: 0,
  startSegmentIndex: 0,
  practicePhase: 1,
  maxSectorIndex: 0,
  maxWeaponLevel: 4,
  rewardRateBps: 10_000,
  rewardsEnabled: true,
  fragmentsEnabled: true,
  fullClearEligible: true,
  threatRank: 0,
  sortieMultCapBps: 30_000,
  grazeMomentumMaxBps: 15_000,
  armedContractId: null,
  mirrorDisabled: false,
  initialDraftQueue: [],
};

export type TechTier = 1 | 2 | 3;

export interface ResolvedModuleSlot {
  readonly moduleId: ModuleId;
  readonly tier: ModuleTier;
}

export type ActiveAvionicsKind = 'none' | 'afterburner' | 'drone_focus';

export type WingmanKind = 'none' | 'point_defense' | 'flank_turrets' | 'micro_missile';

export type OrdnanceModuleKind = 'none' | 'salvage_emp' | 'score_emp' | 'napalm_barrage';

export interface ResolvedPilotLoadout {
  readonly airframeId: AirframeId;
  readonly primaryWeaponId: WeaponId;
  readonly primaryEvolutionId: EvolutionId | null;
  readonly secondaryWeaponId: WeaponId | null;
  readonly secondaryEvolutionId: EvolutionId | null;
  readonly shieldCore: ResolvedModuleSlot | null;
  readonly wingman: ResolvedModuleSlot | null;
  readonly ordnance: ResolvedModuleSlot | null;
  readonly avionics: ResolvedModuleSlot | null;
  /** Legacy alias mirroring `primaryMasteryBps` until W2A replaces reads. */
  readonly weaponMasteryBps: number;
  readonly primaryMasteryBps: number;
  readonly secondaryMasteryBps: number;
  readonly primaryMasteryFlags: number;
  readonly secondaryMasteryFlags: number;
  readonly verticalDpsBonusBps: number;
  readonly capacitorRateBonusBps: number;
  readonly grazeCapacitorDrawbackBps: number;
  readonly maxShieldCharges: number;
  readonly startingBombs: number;
  readonly maxBombs: number;
  readonly moveSpeedFx: number;
  readonly focusSpeedFx: number;
  readonly swapRampTicks: number;
  readonly avionicsCooldownTicks: number;
  readonly activeKind: ActiveAvionicsKind;
  readonly dashTicks: number;
  readonly dashSpeedFx: number;
  readonly droneFocusDurationTicks: number;
  readonly droneFocusResetsWingmanCooldown: boolean;
  readonly bombBossDamageCapSub: number;
  readonly empBulletCap: number;
  readonly empSalvagePerBullet: number;
  readonly empOrdnanceSalvage: number;
  readonly powerRetentionSubProgressBps: number;
  readonly powerRetentionDropsShard: boolean;
  readonly shatterLockoutTicks: number;
  readonly shatterClearsOrdnance: boolean;
  readonly shatterRamBoost: boolean;
  readonly wingmanKind: WingmanKind;
  readonly ordnanceKind: OrdnanceModuleKind;
  readonly medalTractorRadiusFx: number;
  readonly medalTractorPullMask: number;
  readonly flags: number;
}

export interface EquippedModuleSlot {
  readonly moduleId: ModuleId;
  readonly tier: ModuleTier;
}

export interface PilotLoadout {
  readonly airframeId: AirframeId;
  readonly primaryWeaponId: WeaponId;
  readonly primaryEvolutionId: EvolutionId | null;
  readonly secondaryWeaponId: WeaponId | null;
  readonly secondaryEvolutionId: EvolutionId | null;
  readonly modules: Readonly<Record<ModuleSlot, EquippedModuleSlot | null>>;
}

/** v0.4 lean loadout (evolutions & 4 module slots retired in favor of in-run Hammers & Boons). */
export interface PilotLoadoutV3 {
  readonly airframeId: AirframeId;
  readonly primaryWeaponId: WeaponId;
  readonly secondaryWeaponId: WeaponId | null;
}

export interface BankedRunRewards {
  readonly salvage: number;
  readonly squadronXp: number;
  readonly blueprintFragments: number;
  readonly blueprintFragmentProgress: Readonly<Partial<Record<BlueprintId, number>>>;
  readonly newBlueprints: readonly BlueprintId[];
  readonly clearedBossIds: readonly BossId[];
  readonly reachedBossIds: readonly BossId[];
  readonly weaponMasteryXp?: Readonly<Partial<Record<WeaponId, number>>>;
  readonly completedContractIds?: readonly ContractId[];
  readonly trueClear?: boolean;
}

export interface SquadronStatsSave {
  readonly totalSorties: number;
  readonly bestScoreSolo: number;
  readonly bestScoreCoop: number;
  readonly bestSector1Ticks: number | null;
  readonly totalFullDismantles: number;
}

export interface WeaponMasteryEntry {
  readonly xp: number;
  readonly unlockedNodeIds: readonly string[];
}

export interface NamedLoadoutPreset {
  readonly id: string;
  readonly name: string;
  readonly loadout: PilotLoadout;
}

export interface ContractsSave {
  readonly armedId: ContractId | null;
  readonly completedIds: readonly ContractId[];
}

export interface SquadronSaveV1 {
  readonly schemaVersion: 1;
  readonly updatedAtIso: string;
  readonly salvage: number;
  readonly squadronXp: number;
  readonly squadronRank: number;
  readonly techTier: TechTier;
  readonly blueprintFragments: number;
  readonly blueprintFragmentProgress: Readonly<Partial<Record<BlueprintId, number>>>;
  readonly unlockedBlueprints: readonly BlueprintId[];
  readonly unlockedAirframes: readonly AirframeId[];
  readonly secondaryHardpointUnlocked: boolean;
  readonly unlockedWeapons: readonly WeaponId[];
  readonly unlockedEvolutions: readonly EvolutionId[];
  readonly unlockedModules: Readonly<Partial<Record<ModuleId, readonly ModuleTier[]>>>;
  readonly unlockedActCiphers: number;
  readonly unlockedBossPractice: readonly BossId[];
  readonly clearedBossIds: readonly BossId[];
  readonly reachedBossIds: readonly BossId[];
  readonly settledRunIds: readonly string[];
  readonly p1Loadout: PilotLoadout;
  readonly p2Loadout: PilotLoadout;
  readonly coopModeEnabled: boolean;
  readonly loadoutPresets: readonly PilotLoadout[];
  readonly settings: UserSettingsSave;
  readonly stats: SquadronStatsSave;
}

export interface SquadronSaveV2 {
  readonly schemaVersion: 2;
  readonly updatedAtIso: string;
  readonly writerBuild: string;
  readonly salvage: number;
  readonly squadronXp: number;
  readonly squadronRank: number;
  readonly techTier: TechTier;
  readonly blueprintFragments: number;
  readonly blueprintFragmentProgress: Readonly<Partial<Record<BlueprintId, number>>>;
  readonly unlockedBlueprints: readonly BlueprintId[];
  readonly unlockedAirframes: readonly AirframeId[];
  readonly secondaryHardpointUnlocked: boolean;
  readonly unlockedWeapons: readonly WeaponId[];
  readonly unlockedEvolutions: readonly EvolutionId[];
  readonly unlockedModules: Readonly<Partial<Record<ModuleId, readonly ModuleTier[]>>>;
  readonly unlockedActCiphers: number;
  readonly unlockedBossPractice: readonly BossId[];
  readonly clearedBossIds: readonly BossId[];
  readonly reachedBossIds: readonly BossId[];
  /** Boss IDs whose one-time +40 Reach XP bonus has already been paid on a non-abort commit. */
  readonly reachXpPaidBossIds: readonly BossId[];
  readonly settledRunIds: readonly string[];
  readonly p1Loadout: PilotLoadout;
  readonly p2Loadout: PilotLoadout;
  readonly coopModeEnabled: boolean;
  readonly loadoutPresets: readonly NamedLoadoutPreset[];
  readonly weaponMastery: Readonly<Record<WeaponId, WeaponMasteryEntry>>;
  readonly unlockedLiveries: readonly LiveryId[];
  readonly equippedLiveries: readonly [LiveryId, LiveryId];
  readonly contracts: ContractsSave;
  readonly bestSectorTicks: Readonly<Partial<Record<SectorId, number>>>;
  readonly bestCampaignTicks: number | null;
  readonly threatRankUnlocked: boolean;
  readonly maxThreatCleared: number;
  readonly settings: UserSettingsSave;
  readonly stats: SquadronStatsSave;
}

/** v0.4 canonical single-currency Mirror of Night save (`schemaVersion: 3`). */
export interface SquadronSaveV3 {
  readonly schemaVersion: 3;
  readonly updatedAtIso: string;
  readonly writerBuild: string;
  readonly salvage: number;
  readonly mirrorRanks: Readonly<Record<MirrorNodeId, number>>;
  readonly unlockedAirframes: readonly AirframeId[];
  readonly unlockedWeapons: readonly WeaponId[];
  readonly unlockedLiveries: readonly LiveryId[];
  readonly equippedLiveries: readonly [LiveryId, LiveryId];
  readonly contracts: ContractsSave;
  readonly clearedBossIds: readonly BossId[];
  readonly reachedBossIds: readonly BossId[];
  readonly unlockedBossPractice: readonly BossId[];
  readonly unlockedActCiphers: number;
  readonly threatRankUnlocked: boolean;
  readonly maxThreatCleared: number;
  readonly bestSectorTicks: Readonly<Partial<Record<SectorId, number>>>;
  readonly bestCampaignTicks: number | null;
  readonly settledRunIds: readonly string[];
  readonly p1Loadout: PilotLoadoutV3;
  readonly p2Loadout: PilotLoadoutV3;
  readonly coopModeEnabled: boolean;
  readonly settings: UserSettingsSave;
  readonly stats: SquadronStatsSave;
}

export type RunMode = 'solo' | 'coop';

export type RetrofitCommandAction = 'pick_0' | 'pick_1' | 'pick_2' | 'reroll';

export interface RetrofitCommand {
  readonly atTick: number;
  readonly pilot: 0 | 1;
  readonly action: RetrofitCommandAction;
}

/**
 * Frozen sortie launch contract shared by live `startSortie`, `resumeCheckpoint`,
 * and `buildWorldFromHeader` (replay reconstruction). Resume restores these frozen
 * inputs instead of reloading live Hangar save state.
 */
export interface LaunchRunSpec {
  readonly rules: RunRules;
  readonly seed: number;
  readonly mode: RunMode;
  readonly sectorStart: SectorId;
  readonly startWeaponLevel: WeaponLevel;
  readonly initialAutofire: readonly [boolean, boolean];
  readonly p1Loadout: ResolvedPilotLoadout;
  readonly p2Loadout: ResolvedPilotLoadout | null;
  readonly ownedBlueprints: readonly BlueprintId[];
  /** Boss IDs already cleared in Campaign before sortie launch (frozen for repeat-clear blueprint gating). */
  readonly alreadyClearedBossIds?: readonly BossId[];
  /** Shared Squadron Retrofit/Draft reroll token count frozen at sortie start (D6). */
  readonly initialRerolls: number;
  /** Optional frozen v0.4 Mirror ranks snapshot injected into sim & replay. */
  readonly mirrorRanks?: Readonly<Record<MirrorNodeId, number>>;
}

export interface RunCheckpointV1 {
  readonly schemaVersion: 1;
  readonly runId: string;
  readonly savedAtIso: string;
  readonly simSchemaVersion: number;
  readonly contentHash: number;
  readonly paidThroughSector: number;
  readonly mode: RunMode;
  readonly nextSectorId: SectorId;
  readonly seed: number;
  readonly p1LoadoutSnapshot: ResolvedPilotLoadout;
  readonly p2LoadoutSnapshot: ResolvedPilotLoadout | null;
  readonly worldSnapshot: unknown;
  readonly inputLog: readonly number[];
  readonly retrofitCommands: readonly RetrofitCommand[];
  readonly bankedRewards: BankedRunRewards;
  /** Highest sector index the run may reach; absent on legacy checkpoints. */
  readonly maxSectorIndex?: number;
}

export interface RunCheckpointV2 {
  readonly schemaVersion: 2;
  /** Durable owner of the single `run_checkpoint` slot; foreign writers are rejected. */
  readonly ownerRunId: string;
  readonly runId: string;
  readonly savedAtIso: string;
  readonly simSchemaVersion: number;
  readonly contentHash: number;
  readonly paidThroughSector: number;
  readonly mode: RunMode;
  readonly nextSectorId: SectorId;
  readonly seed: number;
  readonly launchSpec: LaunchRunSpec;
  readonly p1LoadoutSnapshot: ResolvedPilotLoadout;
  readonly p2LoadoutSnapshot: ResolvedPilotLoadout | null;
  readonly worldSnapshot: unknown;
  readonly inputLog: readonly number[];
  readonly retrofitCommands: readonly RetrofitCommand[];
  readonly bankedRewards: BankedRunRewards;
  readonly maxSectorIndex?: number;
}

export interface RunCheckpointV3 {
  readonly schemaVersion: 3;
  /** Durable owner of the single `run_checkpoint` slot; foreign writers are rejected. */
  readonly ownerRunId: string;
  readonly runId: string;
  readonly savedAtIso: string;
  readonly simSchemaVersion: number;
  readonly contentHash: number;
  readonly paidThroughSector: number;
  readonly mode: RunMode;
  readonly nextSectorId: SectorId;
  readonly seed: number;
  readonly launchSpec: LaunchRunSpec;
  readonly p1LoadoutSnapshot: ResolvedPilotLoadout;
  readonly p2LoadoutSnapshot: ResolvedPilotLoadout | null;
  readonly worldSnapshot: unknown;
  readonly inputLog: readonly number[];
  readonly retrofitCommands: readonly RetrofitCommand[];
  readonly bankedRewards: BankedRunRewards;
  readonly maxSectorIndex?: number;
}

export function createDefaultMirrorRanks(): Record<MirrorNodeId, number> {
  return {
    mirror_graze_collector: 0,
    mirror_reserve_hull: 0,
    mirror_shield_cap: 0,
    mirror_rerolls: 0,
    mirror_requisition: 0,
    mirror_duo_resonance: 0,
    mirror_vanguard_drop: 0,
    mirror_thrusters: 0,
    mirror_tractor_array: 0,
    mirror_ordnance_bay: 0,
  };
}

