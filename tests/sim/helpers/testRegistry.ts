// Test-only extended ContentRegistry including the synthetic 300-tick Sector 2 fixture.
//
// Production `CONTENT_REGISTRY` (`src/content/registry.ts`) excludes `sec_2_test_fixture`;
// multi-sector transition tests import `TEST_CONTENT_REGISTRY` and `TEST_CONTENT_HASH` from here.
import { CONTENT_REGISTRY, computeContentHash } from '@content/registry';
import { SECTOR_2_FIXTURE, type TestFixtureSectorId } from '@content/sectors/sector2Fixture';
import type { ContentRegistry, ResolvedPilotLoadout, SectorDef, SectorId } from '@content/types';

export const SEC_2_TEST_FIXTURE_ID: SectorId = SECTOR_2_FIXTURE.id as unknown as SectorId;
export type { TestFixtureSectorId };

const { contentHash: _prodHash, ...prodBase } = CONTENT_REGISTRY;

const TEST_BASE: Omit<ContentRegistry, 'contentHash'> = {
  ...prodBase,
  sectors: {
    ...prodBase.sectors,
    [SEC_2_TEST_FIXTURE_ID]: SECTOR_2_FIXTURE as unknown as SectorDef,
  },
  sectorOrder: ['sec_1_emerald_foothills', SEC_2_TEST_FIXTURE_ID],
};

export const TEST_CONTENT_HASH: number = computeContentHash(TEST_BASE);

export const TEST_CONTENT_REGISTRY: ContentRegistry = {
  ...TEST_BASE,
  contentHash: TEST_CONTENT_HASH,
};

/** Default v1.0 additive fields on `ResolvedPilotLoadout` for inline test fixtures. */
export const DEFAULT_RESOLVED_LOADOUT_EXTRAS = {
  primaryMasteryBps: 0,
  secondaryMasteryBps: 0,
  primaryMasteryFlags: 0,
  secondaryMasteryFlags: 0,
  grazeCapacitorDrawbackBps: 0,
  activeKind: 'none' as const,
  dashTicks: 0,
  dashSpeedFx: 0,
  droneFocusDurationTicks: 0,
  droneFocusResetsWingmanCooldown: false,
  empSalvagePerBullet: 0,
  empOrdnanceSalvage: 0,
  powerRetentionSubProgressBps: 0,
  powerRetentionDropsShard: false,
  shatterLockoutTicks: 180,
  shatterClearsOrdnance: false,
  shatterRamBoost: false,
  wingmanKind: 'none' as const,
  ordnanceKind: 'none' as const,
  medalTractorRadiusFx: 0,
  medalTractorPullMask: 0,
} satisfies Partial<ResolvedPilotLoadout>;
