import { describe, expect, it, vi } from 'vitest';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { DEFAULT_RUN_RULES } from '@content/types';
import { SIM_SCHEMA_VERSION } from '@sim/constants';
import {
  ReplayRecorder,
  buildWorldFromLaunchSpec,
  decodeReplayBinary,
  decodeReplayJson,
  encodeReplayBinary,
  encodeReplayJson,
  launchSpecFromReplayHeader,
  replayHeaderFromLaunchSpec,
  verifyReplay,
  type ReplayFileV2,
} from '@sim/replay';
import { scaleBps } from '@sim/math/fixed';
import { computeStateHash, createWorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { applyRetrofitCommand, resolvePlayerLoadout } from '@sim/systems/progression';
import type { LaunchRunSpec } from '@content/saveTypes';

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

  it('P0-1: Phase-3 Boss Practice replay preserves startSegmentIndex=7 and practicePhase=3 across JSON + FSHK', () => {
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
    const spec: LaunchRunSpec = {
      rules: {
        ...DEFAULT_RUN_RULES,
        kind: 'boss_practice',
        startSectorIndex: 0,
        startSegmentIndex: 7,
        practicePhase: 3,
        maxSectorIndex: 0,
        maxWeaponLevel: 4,
        rewardRateBps: 0,
        rewardsEnabled: false,
        fragmentsEnabled: false,
        fullClearEligible: false,
        armedContractId: null,
      },
      seed: 4242,
      mode: 'solo',
      sectorStart: 'sec_1_emerald_foothills',
      startWeaponLevel: 4,
      initialAutofire: [false, false],
      p1Loadout: loadout,
      p2Loadout: null,
      ownedBlueprints: [],
      initialRerolls: 0,
    };

    const liveWorld = buildWorldFromLaunchSpec(spec, CONTENT_REGISTRY);
    expect(liveWorld.timeline.segmentIndex).toBe(7);
    expect(liveWorld.timeline.isBossSegment).toBe(true);
    expect(liveWorld.players[0].weaponLevel).toBe(4);

    const recorder = new ReplayRecorder(replayHeaderFromLaunchSpec(spec, CONTENT_HASH));
    // Step past boss spawn (tick 1) AND past the 120-tick boss entry so updatePhase runs post-entry.
    for (let t = 0; t < 135; t++) {
      recorder.recordTick(0, 0);
      stepWorld(liveWorld, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
    }
    expect(liveWorld.boss.active).toBe(true);
    expect(liveWorld.boss.bossId).toBe('boss_s1_colossus');
    expect(liveWorld.boss.phaseIndex).toBe(2);
    expect(liveWorld.boss.coreHpSub).toBe(
      scaleBps(CONTENT_REGISTRY.bosses.boss_s1_colossus.maxHpSub, CONTENT_REGISTRY.bosses.boss_s1_colossus.phases[2]!.hpThresholdBps),
    );
    // Must not spawn skipped Phase-2 recovery Red Blimp when starting directly in Phase 3.
    expect(liveWorld.pools.enemies.some((e) => e.active && e.enemyId === 'enemy_red_blimp')).toBe(false);

    const replay = recorder.finalize(computeStateHash(liveWorld));
    const decodedVariants = [
      { label: 'JSON', file: decodeReplayJson(encodeReplayJson(replay)) },
      { label: 'FSHK', file: decodeReplayBinary(encodeReplayBinary(replay)) },
    ] as const;

    for (const { label, file } of decodedVariants) {
      expect(file, label).toEqual(replay);
      const rebuilt = buildWorldFromLaunchSpec(launchSpecFromReplayHeader(file), CONTENT_REGISTRY, file.contentHash);
      expect(rebuilt.timeline.segmentIndex, `${label} startSegmentIndex`).toBe(7);
      expect(rebuilt.timeline.isBossSegment, `${label} isBossSegment`).toBe(true);

      // Step rebuilt world to boss spawn & past entry to confirm phaseIndex === 2 directly.
      for (let t = 0; t < 135; t++) {
        stepWorld(rebuilt, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: file.finalSectorIndex });
      }
      expect(rebuilt.boss.active, `${label} boss active`).toBe(true);
      expect(rebuilt.boss.phaseIndex, `${label} boss phaseIndex`).toBe(2);

      const verdict = verifyReplay(
        file,
        (w, p1, p2) => stepWorld(w, p1, p2, CONTENT_REGISTRY, { maxSectorIndex: file.finalSectorIndex }),
        (f) => buildWorldFromLaunchSpec(launchSpecFromReplayHeader(f), CONTENT_REGISTRY, f.contentHash),
        (w, cmd) => applyRetrofitCommand(w, cmd, CONTENT_REGISTRY),
      );
      expect(verdict, `${label} verifyReplay`).toEqual({
        ok: true,
        mismatchTick: -1,
        expectedHash: replay.finalStateHash,
        actualHash: replay.finalStateHash,
      });
    }
  });
});
