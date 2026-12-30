// Shared `HudSnapshot`, Debrief, action, rAF and gamepad fixtures for UI unit tests.
//
// Mirrors `src/app/hudStore.ts` (Wave 3.1C): two screens (`title` Flight Deck / `combat`), one
// weapon-bound aircraft per pilot (`weaponId`, `upgradeMask`, `modules`, `combatStats`), the Refit
// Bay (`refitOffer`), a pure Score debrief and the canonical `ProfileSaveV4` (`settings` aliases
// `profileV4.settings`). Zero `saveV3` / `airframeId` / `salvage` / Hangar fields.
import { act } from 'react';
import { vi } from 'vitest';
import {
  createEmptyPilotHud,
  createEmptyRefitOfferHud,
  DEFAULT_SORTIE_SELECTION,
  type HudSnapshot,
  type PilotHudSnapshot,
  type DebriefSummarySnapshot,
  type GameActions,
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

/** Canonical solo Core victory Debrief (Score, records and build summary). */
export function createDebriefFixture(patch: Partial<DebriefSummarySnapshot> = {}): DebriefSummarySnapshot {
  return {
    outcome: 'victory',
    mode: 'solo',
    campaignMode: 'core',
    runKind: 'campaign',
    arcadePure: false,
    threatRank: 0,
    sortieSelection: { kind: 'campaign', threatRank: 0 },
    tick: 3_600,
    score: 42_000,
    finalStateHash: 0xdeadbeef,
    bossDefeated: true,
    bossTimedOut: false,
    bossFullDismantled: true,
    sectorNoHit: true,
    trueClear: false,
    hasReplay: true,
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    sectorName: 'Emerald Foothills',
    kills: 87,
    grazes: 140,
    maxMedalChainBps: 12_500,
    peakWeaponLevel: 6,
    fullDismantles: 1,
    bossesCleared: ['boss_s1_colossus'],
    weapons: ['wpn_spread', null],
    builds: [
      {
        pilot: 0,
        weaponId: 'wpn_spread',
        weaponLevel: 6,
        upgradeMask: 0b001,
        overhauls: ['wu_spread_flak_1'],
        modules: ['sys_focus_knife_edge'],
      },
    ],
    highScoreRank: 1,
    highScores: [{ score: 42_000, sector: 1, weaponId: 'wpn_spread', atIso: '2026-12-08T00:00:00.000Z' }],
    sectorClearTicks: [{ sectorId: 'sec_1_emerald_foothills', ticks: 3_600 }],
    bestSectorTicks: 3_600,
    campaignTicks: null,
    bestCampaignTicks: null,
    threatBadgesLit: 0,
    newThreatBadge: false,
    rewardsBanked: true,
    ...patch,
  };
}

/** Every required `GameActions` method as a spy. */
export function createMockActions(): GameActions {
  return {
    startSortie: vi.fn(),
    selectWeapon: vi.fn(),
    resumeCheckpoint: vi.fn(),
    discardCheckpoint: vi.fn(),
    restartSortie: vi.fn(),
    abortToFlightDeck: vi.fn(),
    retrySectorLoad: vi.fn(),
    continueWithDegradedAssets: vi.fn(),
    openTitle: vi.fn(),
    setTouchMask: vi.fn(),
    setPaused: vi.fn(),
    submitDraftCommand: vi.fn(),
    setCoopMode: vi.fn(),
    swapCoopInputSources: vi.fn(),
    setCampaignMode: vi.fn(),
    setArcadePureDefault: vi.fn(),
    dismissUpgradeNotice: vi.fn(),
    exportReplayJson: vi.fn(() => null),
    downloadReplay: vi.fn(),
    toggleFullscreen: vi.fn(),
    unlockAudio: vi.fn(),
    updateSettings: vi.fn(),
    playUiCue: vi.fn(),
  };
}

/** A connected standard-mapping pad with the given buttons held. */
export function createFakePad(index: number, pressedButtons: readonly number[]): Gamepad {
  const buttons = Array.from({ length: 16 }, (_, b) => ({
    pressed: pressedButtons.includes(b),
    touched: false,
    value: pressedButtons.includes(b) ? 1 : 0,
  }));
  return { index, id: `pad${index}`, connected: true, buttons, axes: [0, 0, 0, 0], mapping: 'standard', timestamp: 0 } as unknown as Gamepad;
}

/**
 * Manual rAF queue plus four empty gamepad slots. `cancelAnimationFrame` really cancels, including a callback
 * later in the frame being flushed. Undo the rAF stubs with `vi.unstubAllGlobals()`.
 */
export function installFakeRafAndPads(): { pads: (Gamepad | null)[]; frames: (n?: number) => Promise<void> } {
  let nextId = 1;
  let queued = new Map<number, FrameRequestCallback>();
  let flushing = new Map<number, FrameRequestCallback>();
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    queued.set(nextId, cb);
    return nextId++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    queued.delete(id);
    flushing.delete(id);
  });
  const pads: (Gamepad | null)[] = [null, null, null, null];
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => pads });
  const frames = async (n = 1): Promise<void> => {
    for (let i = 0; i < n; i++) {
      await act(async () => {
        flushing = queued;
        queued = new Map();
        for (const cb of flushing.values()) cb(performance.now());
        await Promise.resolve();
      });
    }
  };
  return { pads, frames };
}
