// Shared v0.7 `HudSnapshot` fixtures for UI unit tests (and local visual harnesses).
//
// Mirrors `src/app/hudStore.ts` (Wave 3.1C): two screens (`title` Flight Deck / `combat`), one
// weapon-bound aircraft per pilot (`weaponId`, `upgradeMask`, `modules`, `combatStats`), the Refit
// Bay (`refitOffer`), a pure Score debrief and the canonical `ProfileSaveV4` (`settings` aliases
// `profileV4.settings`). Zero `saveV3` / `airframeId` / `salvage` / Hangar fields.
import {
  createEmptyPilotHud,
  createEmptyRefitOfferHud,
  DEFAULT_SORTIE_SELECTION,
  type HudSnapshot,
  type PilotHudSnapshot,
} from '@app/hudStore';
import { createDefaultProfileV4 } from '@platform/storageV4';

/** One pilot's combat HUD on top of the v0.7 `createEmptyPilotHud` defaults (P1 alive, P2 sitting out). */
export function createPilotHudFixture(pilot: 0 | 1, patch: Partial<PilotHudSnapshot> = {}): PilotHudSnapshot {
  return { ...createEmptyPilotHud(pilot), ...patch };
}

/**
 * Default snapshot: Flight Deck (`screen: 'title'`) over a fresh Sector 1 solo campaign with a closed
 * Refit Bay, no debrief / banner / checkpoint and a default `ProfileSaveV4`. `patch.profileV4` (when
 * given) also drives `settings` unless patched explicitly.
 */
export function createHudFixture(patch: Partial<HudSnapshot> = {}): HudSnapshot {
  const profileV4 = patch.profileV4 ?? createDefaultProfileV4();
  return {
    screen: 'title',
    phase: 'Playing',
    worldPhase: 'Playing',
    paused: false,
    mode: 'solo',
    campaignMode: 'core',
    runKind: 'campaign',
    arcadePure: false,
    threatRank: 0,
    sortieSelection: DEFAULT_SORTIE_SELECTION,
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    sectorName: 'Emerald Foothills',
    sectorActIndex: 1,
    tick: 0,
    score: 0,
    medalChainBps: 0,
    medalChainMaxBps: 25_000,
    sortieMultiplierBps: 10_000,
    rawMedals: 0,
    extendsAwarded: 0,
    pilots: [createPilotHudFixture(0), createPilotHudFixture(1)],
    boss: {
      active: false,
      bossId: null,
      coreHpSub: 0,
      coreMaxHpSub: 0,
      aliveHardpoints: 0,
      totalHardpoints: 4,
      parts: [],
      cores: [],
      armorActive: true,
      phaseIndex: 0,
      formIndex: 0,
      formCount: 1,
      elapsedTicks: 0,
      timeoutTicks: 5_400,
      warningBannerTicks: 0,
    },
    refitOffer: createEmptyRefitOfferHud(),
    banner: null,
    debrief: null,
    profileV4,
    settings: profileV4.settings,
    hasCheckpoint: false,
    runCheckpoint: null,
    upgradeNotice: null,
    tabLockConflict: false,
    storageWarning: null,
    audioUnlocked: true,
    coopInputStatus: { valid: true, reason: 'ok', p1Source: 'keyboard', p2Source: null },
    coopInputsSwapped: false,
    showF3Overlay: false,
    vfxCoveragePx: 0,
    vfxCoveragePct: 0,
    fps: 60,
    latency: { enabled: false, markerEnabled: false, lastInputToStepMs: 0, p95Frames: 0, sampleCount: 0, markerFlash: false },
    alertBanner: null,
    sectorLoadError: null,
    ...patch,
  };
}

/** v0.6 name kept for the UI suites migrating in Wave 3.2E; identical to `createHudFixture`. */
export function makeHudSnapshot(patch: Partial<HudSnapshot> = {}): HudSnapshot {
  return createHudFixture(patch);
}
