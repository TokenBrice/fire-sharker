/** Par Refit builds: each plane's canonical Doctrine Kit resolved at a stage's par level and Overhaul / Module counts. */
import { CLASSIC_PAR_BUILD_BY_STAGE, CLASSIC_SECTOR_ORDER } from '@content/classic';
import { DOCTRINE_KITS, DOCTRINE_KIT_ORDER, resolveKitAtPar, type DoctrineKitId } from '@content/doctrineKits';
import { PAR_BUILD_BY_SECTOR, type ParBuild } from '@content/draftSchedule';
import { CONTENT_REGISTRY } from '@content/registry';
import { isClassicSectorId, type CampaignSectorId, type WeaponId } from '@content/types';
import type { PracticeBuildSnapshot } from '@content/v07SimTypes';

/** The family-0 preset of a plane (resolved by data, not by id). */
function familyZeroKit(weaponId: WeaponId): DoctrineKitId {
  const id = DOCTRINE_KIT_ORDER.find((k) => DOCTRINE_KITS[k].weaponId === weaponId && DOCTRINE_KITS[k].familyIndex === 0);
  if (id === undefined) throw new Error(`no family-0 Doctrine Kit for ${weaponId}`);
  return id;
}

/** One canonical Doctrine Kit per plane. */
export const KIT_BY_WEAPON: Readonly<Record<WeaponId, DoctrineKitId>> = {
  wpn_spread: familyZeroKit('wpn_spread'),
  wpn_flame: familyZeroKit('wpn_flame'),
  wpn_beam: familyZeroKit('wpn_beam'),
  wpn_seeker: familyZeroKit('wpn_seeker'),
  wpn_flamer: familyZeroKit('wpn_flamer'),
  wpn_chakram: familyZeroKit('wpn_chakram'),
};

export function parBuildForSector(sectorId: CampaignSectorId): ParBuild {
  if (isClassicSectorId(sectorId)) {
    const idx = CLASSIC_SECTOR_ORDER.indexOf(sectorId);
    return CLASSIC_PAR_BUILD_BY_STAGE[idx]!;
  }
  const idx = CONTENT_REGISTRY.sectorOrder.indexOf(sectorId);
  return PAR_BUILD_BY_SECTOR[idx]!;
}

/** The plane's par Refit build for a stage: par P-level + its Doctrine Kit at the campaign's par Overhaul / Module counts. */
export function parSnapshot(sectorId: CampaignSectorId, weaponId: WeaponId): PracticeBuildSnapshot {
  const par = parBuildForSector(sectorId);
  const build = resolveKitAtPar(KIT_BY_WEAPON[weaponId], par.parOverhaulCount, par.parModuleCount);
  return { weaponId, weaponLevel: par.parWeaponLevel, upgradeMask: build.upgradeMask, modules: build.modules };
}
