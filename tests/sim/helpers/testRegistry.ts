// Test-only `ContentRegistry` builders.
//
// Production `CONTENT_REGISTRY` (`src/content/registry.ts`) excludes `sec_2_test_fixture`;
// multi-sector transition tests import `TEST_CONTENT_REGISTRY` and `TEST_CONTENT_HASH` from here, and
// any seat needing a different table derives its own registry with `createTestRegistry`. The hash is
// always recomputed from the full table so `WorldState.contentHash` stays honest (Wave 3.0 hashes every
// sim-imported table: `weaponPlanes`, `weaponUpgrades`, `systemModules`, `draftSchedule`, `doctrineKits`,
// `threatRanks`, `flightPaths`, `classicSectors`, `classicSectorOrder`, ...).
import { CONTENT_REGISTRY, computeContentHash } from '@content/registry';
import { SECTOR_2_FIXTURE, type TestFixtureSectorId } from '@content/sectors/sector2Fixture';
import type { ContentRegistry, SectorDef, SectorId } from '@content/types';

export const SEC_2_TEST_FIXTURE_ID: SectorId = SECTOR_2_FIXTURE.id as unknown as SectorId;
export type { TestFixtureSectorId };

/** Any `ContentRegistry` table override; every omitted table comes from `CONTENT_REGISTRY`. */
export type TestRegistryOverrides = Partial<Omit<ContentRegistry, 'contentHash'>>;

/** Derives a test `ContentRegistry` from `CONTENT_REGISTRY` with `overrides` spread on top and a freshly computed `contentHash`. */
export function createTestRegistry(overrides: TestRegistryOverrides = {}): ContentRegistry {
  const { contentHash: _prodHash, ...prodBase } = CONTENT_REGISTRY;
  const base: Omit<ContentRegistry, 'contentHash'> = { ...prodBase, ...overrides };
  return { ...base, contentHash: computeContentHash(base) };
}

/** Core S1 followed by the synthetic 300-tick Sector 2 fixture (multi-sector transition tests). */
export const TEST_SECTOR_ORDER: readonly SectorId[] = ['sec_1_emerald_foothills', SEC_2_TEST_FIXTURE_ID];

export const TEST_CONTENT_REGISTRY: ContentRegistry = createTestRegistry({
  sectors: {
    ...CONTENT_REGISTRY.sectors,
    [SEC_2_TEST_FIXTURE_ID]: SECTOR_2_FIXTURE as unknown as SectorDef,
  },
  sectorOrder: TEST_SECTOR_ORDER,
});

export const TEST_CONTENT_HASH: number = TEST_CONTENT_REGISTRY.contentHash;
