// Local typings for the legacy records real players have persisted. They mirror
// the frozen `./legacySchema` copy field-for-field, widened only where a build older than HEAD wrote a
// weapon id that no longer exists in the `WeaponId` union (`'wpn_rail'` → `'wpn_flamer'`).
import type {
  EquippedModuleSlot,
  SquadronSaveV1,
  SquadronSaveV2,
  SquadronSaveV3,
  WeaponMasteryEntry,
} from './legacySchema';
import type { WeaponId } from '../../../../src/content/types';
import type { AirframeId, EvolutionId, MirrorNodeId, ModuleSlot } from './legacySchema';

/** `WeaponId` as persisted by v0.1–v0.4 builds, before `'wpn_rail'` was renamed `'wpn_flamer'` and before `'wpn_chakram'` existed. */
export type LegacyWeaponId = Exclude<WeaponId, 'wpn_chakram'> | 'wpn_rail';

/** `PilotLoadout` (V1/V2) allowing the legacy `'wpn_rail'` reference. */
export interface LegacyPilotLoadout {
  readonly airframeId: AirframeId;
  readonly primaryWeaponId: LegacyWeaponId;
  readonly primaryEvolutionId: EvolutionId | null;
  readonly secondaryWeaponId: LegacyWeaponId | null;
  readonly secondaryEvolutionId: EvolutionId | null;
  readonly modules: Readonly<Record<ModuleSlot, EquippedModuleSlot | null>>;
}

export interface LegacyNamedLoadoutPreset {
  readonly id: string;
  readonly name: string;
  readonly loadout: LegacyPilotLoadout;
}

/** `SquadronSaveV1` as written by v0.1–v0.3 (bare `PilotLoadout[]` presets, legacy weapon ids). */
export interface LegacySquadronSaveV1
  extends Omit<SquadronSaveV1, 'unlockedWeapons' | 'p1Loadout' | 'p2Loadout' | 'loadoutPresets'> {
  readonly unlockedWeapons: readonly LegacyWeaponId[];
  readonly p1Loadout: LegacyPilotLoadout;
  readonly p2Loadout: LegacyPilotLoadout;
  readonly loadoutPresets: readonly LegacyPilotLoadout[];
}

/** `SquadronSaveV2` as written by v0.4 (`writerBuild: '0.4.0'`, legacy mastery keys & nodes). */
export interface LegacySquadronSaveV2
  extends Omit<
    SquadronSaveV2,
    'unlockedWeapons' | 'p1Loadout' | 'p2Loadout' | 'loadoutPresets' | 'weaponMastery'
  > {
  readonly unlockedWeapons: readonly LegacyWeaponId[];
  readonly p1Loadout: LegacyPilotLoadout;
  readonly p2Loadout: LegacyPilotLoadout;
  readonly loadoutPresets: readonly LegacyNamedLoadoutPreset[];
  readonly weaponMastery: Readonly<Record<LegacyWeaponId, WeaponMasteryEntry>>;
}

/** `PilotLoadoutV3` as written by v0.4 (could still carry `'wpn_rail'`). */
export interface LegacyPilotLoadoutV3 {
  readonly airframeId: AirframeId;
  readonly primaryWeaponId: LegacyWeaponId;
  readonly secondaryWeaponId: LegacyWeaponId | null;
}

/** `SquadronSaveV3` as written by v0.4, before `mirror_dual_hardpoint` was folded into `mirror_graze_collector`. */
export interface LegacySquadronSaveV3
  extends Omit<SquadronSaveV3, 'unlockedWeapons' | 'p1Loadout' | 'p2Loadout' | 'mirrorRanks'> {
  readonly unlockedWeapons: readonly LegacyWeaponId[];
  readonly p1Loadout: LegacyPilotLoadoutV3;
  readonly p2Loadout: LegacyPilotLoadoutV3;
  readonly mirrorRanks: Readonly<Partial<Record<MirrorNodeId | 'mirror_dual_hardpoint', number>>>;
}
