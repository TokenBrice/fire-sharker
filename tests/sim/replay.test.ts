import { describe, expect, it, vi } from 'vitest';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { DEFAULT_RUN_RULES } from '@content/types';
import { SIM_SCHEMA_VERSION } from '@sim/constants';
import {
  ReplayRecorder,
  decodeReplayBinary,
  decodeReplayJson,
  encodeReplayBinary,
  encodeReplayJson,
  verifyReplay,
  type ReplayFileV2,
} from '@sim/replay';
import { computeStateHash, createWorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { resolvePlayerLoadout } from '@sim/systems/progression';

function recordShortReplay(ticks = 10): ReplayFileV2 {
  const loadout = resolvePlayerLoadout(
    {
      airframeId: 'chassis_balanced',
      primaryWeaponId: 'wpn_spread',
      primaryEvolutionId: null,
      secondaryWeaponId: null,
      secondaryEvolutionId: null,
      modules: { shield_core: null, wingman: null, ordnance: null, avionics: null },
    },
    CONTENT_REGISTRY,
  );
  const world = createWorldState({
    contentHash: CONTENT_HASH,
    runSeed: 1234,
    mode: 'solo',
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    loadouts: [loadout, null],
    startWeaponLevel: 1,
    initialAutofire: [false, false],
    initialRerolls: 1,
    rules: DEFAULT_RUN_RULES,
  });
  const recorder = new ReplayRecorder({
    simSchemaVersion: SIM_SCHEMA_VERSION,
    contentHash: CONTENT_HASH,
    runSeed: 1234,
    mode: 'solo',
    sectorStart: 'sec_1_emerald_foothills',
    finalSectorIndex: 0,
    startSegmentIndex: 0,
    practicePhase: 1,
    rules: DEFAULT_RUN_RULES,
    startWeaponLevel: 1,
    initialAutofire: [false, false],
    initialRerolls: 1,
    alreadyUnlockedBlueprints: [],
    loadouts: [loadout, null],
  });
  for (let t = 0; t < ticks; t++) {
    recorder.recordTick(0, 0);
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
  }
  return recorder.finalize(computeStateHash(world));
}

describe('sim/replay schema verification & codecs', () => {
  it('verifyReplay immediately rejects a mismatched simSchemaVersion without creating or stepping the world', () => {
    const valid = recordShortReplay(8);
    const staleSchema: ReplayFileV2 = { ...valid, simSchemaVersion: SIM_SCHEMA_VERSION - 1 };

    const createWorldFn = vi.fn(() => {
      throw new Error('createWorldFn must not be called on schema mismatch');
    });
    const stepFn = vi.fn();

    const result = verifyReplay(staleSchema, stepFn, createWorldFn);
    expect(result).toEqual({
      ok: false,
      mismatchTick: 0,
      expectedHash: staleSchema.finalStateHash,
      actualHash: 0,
    });
    expect(createWorldFn).not.toHaveBeenCalled();
    expect(stepFn).not.toHaveBeenCalled();
  });

  it('JSON and FSHK binary codecs round-trip a current-schema replay and verify cleanly', () => {
    const replay = recordShortReplay(12);
    const fromJson = decodeReplayJson(encodeReplayJson(replay));
    expect(fromJson).toEqual(replay);

    const fromBinary = decodeReplayBinary(encodeReplayBinary(replay));
    expect(fromBinary).toEqual(replay);

    const verdict = verifyReplay(
      fromJson,
      (world, p1, p2) => stepWorld(world, p1, p2, CONTENT_REGISTRY, { maxSectorIndex: 0 }),
      (file) =>
        createWorldState({
          contentHash: file.contentHash,
          runSeed: file.runSeed,
          mode: file.mode,
          sectorId: file.sectorStart,
          sectorIndex: 0,
          loadouts: file.loadouts,
          startWeaponLevel: file.startWeaponLevel,
          initialAutofire: file.initialAutofire,
          initialRerolls: file.initialRerolls,
          rules: file.rules,
        }),
    );
    expect(verdict).toEqual({
      ok: true,
      mismatchTick: -1,
      expectedHash: replay.finalStateHash,
      actualHash: replay.finalStateHash,
    });
  });

  it('explicitly rejects ReplayFileV1 in both JSON and FSHK binary codecs', () => {
    const replay = recordShortReplay(4);
    expect(() => decodeReplayJson(JSON.stringify({ ...replay, formatVersion: 1 }))).toThrow(/ReplayFileV1/);
    const v1Bin = encodeReplayBinary(replay).slice();
    v1Bin[4] = 1;
    v1Bin[5] = 0;
    expect(() => decodeReplayBinary(v1Bin)).toThrow(/ReplayFileV1/);
  });
});
