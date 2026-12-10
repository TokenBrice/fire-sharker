// Fire Sharker v0.7 — pure, DOM-free build readouts shared by the HUD pilot panel, Pause and Debrief.
//
// Overhaul family / rank pills derive from the `u16` `upgradeMask`; System Modules read their names
// from `SYSTEM_MODULES`. No React, no sim mutation.
import type { WeaponId } from '@content/types';
import { MAX_SYSTEM_MODULES, SYSTEM_MODULES, type SystemModuleId } from '@content/systemModules';
import { WEAPON_FAMILIES_BY_WEAPON, familyRank } from '@content/weaponUpgrades';
import type { PracticeBuildSnapshot } from '@content/v07SimTypes';

export interface OverhaulFamilyPill {
  readonly familyIndex: 0 | 1 | 2;
  /** Upper-case family badge, e.g. `FLAK`. */
  readonly name: string;
  /** 0 = untouched, 3 = Capstone. */
  readonly rank: 0 | 1 | 2 | 3;
  readonly isCapstone: boolean;
}

const ROMAN = ['', 'I', 'II', 'III'] as const;

/** One pill per Overhaul family of the plane (always 3, rank 0 when untouched). */
export function overhaulFamilyPills(weaponId: WeaponId, upgradeMask: number): readonly OverhaulFamilyPill[] {
  const families = WEAPON_FAMILIES_BY_WEAPON[weaponId];
  return families.map((f, i) => {
    const rank = familyRank(i, upgradeMask);
    return { familyIndex: i as 0 | 1 | 2, name: f.name, rank, isCapstone: rank === 3 };
  });
}

/** `"FLAK II"` / `"FLAK —"` pill text. */
export function overhaulPillLabel(pill: OverhaulFamilyPill): string {
  return pill.rank === 0 ? `${pill.name} —` : `${pill.name} ${ROMAN[pill.rank]}`;
}

/** Total Overhaul picks (ranks across all families). */
export function overhaulCount(weaponId: WeaponId, upgradeMask: number): number {
  return overhaulFamilyPills(weaponId, upgradeMask).reduce((n, p) => n + p.rank, 0);
}

/** `"3/6"` Module Bay readout. */
export function moduleBayLabel(modules: readonly SystemModuleId[]): string {
  return `${modules.length}/${MAX_SYSTEM_MODULES}`;
}

export function moduleName(id: SystemModuleId): string {
  return SYSTEM_MODULES[id]?.name ?? id;
}

/** Boss Practice "My Last Build" one-liner: `LV 6 · 3 OVH · 5 MOD`. */
export function practiceBuildLabel(snap: PracticeBuildSnapshot): string {
  return `LV ${snap.weaponLevel} · ${overhaulCount(snap.weaponId, snap.upgradeMask)} OVH · ${snap.modules.length} MOD`;
}
