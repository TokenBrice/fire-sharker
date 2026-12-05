// Shared HudSnapshot fixture for UI unit tests (and local visual harnesses).
import { createEmptyPilotHud, type HudSnapshot } from '@app/hudStore';
import { createDefaultSquadronSave } from '@platform/storage';

export function makeHudSnapshot(patch: Partial<HudSnapshot> = {}): HudSnapshot {
  const save = createDefaultSquadronSave();
  const budget = {
    dpsBonusBps: 0,
    maxDpsBonusBps: 2_500,
    capacitorBonusBps: 0,
    maxCapacitorBonusBps: 5_000,
    maxShieldCharges: 1,
    hasDrawbackPrototype: false,
  };
  return {
    screen: 'title',
    phase: 'Playing',
    paused: false,
    mode: 'solo',
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    tick: 0,
    score: 0,
    medalChainBps: 0,
    sortieMultiplierBps: 10_000,
    rawMedals: 0,
    extendsAwarded: 0,
    currentSectorSalvage: 0,
    pilots: [createEmptyPilotHud(0), createEmptyPilotHud(1)],
    boss: {
      active: false,
      bossId: null,
      coreHpSub: 0,
      coreMaxHpSub: 0,
      aliveHardpoints: 0,
      totalHardpoints: 4,
      armorActive: true,
      phaseIndex: 0,
      elapsedTicks: 0,
      timeoutTicks: 5_400,
      warningBannerTicks: 0,
    },
    retrofitOffer: {
      active: false,
      pickIndex: 0,
      options: [[], []],
      confirmed: [false, false],
      rerollsRemaining: [0, 0],
      chosen: [null, null],
    },
    debrief: null,
    save,
    hasResumableCheckpoint: false,
    checkpointSectorId: null,
    tabLockConflict: false,
    storageWarning: null,
    audioUnlocked: true,
    coopInputStatus: { valid: true, reason: 'ok', p1Source: 'keyboard', p2Source: null },
    showF3Overlay: false,
    vfxCoveragePx: 0,
    vfxCoveragePct: 0,
    fps: 60,
    latency: { enabled: false, markerEnabled: false, lastInputToStepMs: 0, p95Frames: 0, sampleCount: 0, markerFlash: false },
    alertBanner: null,
    p1Budget: budget,
    p2Budget: budget,
    ...patch,
  };
}
