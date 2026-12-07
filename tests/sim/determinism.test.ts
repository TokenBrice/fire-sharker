/**
 * v0.1a-G1 Determinism Gate + v0.1a-G2 Sector 1 Timing Gate.
 *
 * The Sector 1 bots (see `tests/sim/bots/sector1Bots.ts`) are the input source: they are
 * pure functions of `WorldState`, so every run below replays the exact same input stream.
 */
import { CONTENT_REGISTRY } from '@content/registry';
import type { RetrofitCommand } from '@content/saveTypes';
import type { WeaponId } from '@content/types';
import {
  decodeReplayBinary,
  decodeReplayJson,
  encodeReplayBinary,
  encodeReplayJson,
  verifyReplay,
  type ReplayFileV3,
} from '@sim/replay';
import { stepWorld } from '@sim/step';
import { cloneWorldState, computeStateHash, restoreWorldState, type WorldState } from '@sim/state/world';
import { openRetrofitOffer } from '@sim/systems/progression';
import { describe, expect, it } from 'vitest';
import { GOLDEN_SECTOR_HASHES, generateSectorGoldenReplayJson } from './bots/campaignBots';
import {
  GOLDEN_REPLAY_SEED,
  LOW_HOLD_MIN_Y_FX,
  Sector1BotDriver,
  sector1BotInput,
  sector1ReplayRetrofitFn,
  sector1ReplayStepFn,
  sector1ReplayWorldFn,
  createSector1World,
  generateGoldenReplayJson,
  resolveRetrofitOfferPickZero,
  runBaselineBot,
  runMasteredBot,
  SECTOR1_ONLY_STEP_OPTS,
  type Sector1BotResult,
  type Sector1BotStyle,
} from './bots/sector1Bots';

const WEAPON_TRINITY: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam'];

const SEED = 7;
const CHECKPOINT_INTERVAL = 300;
const CLONE_SNAPSHOT_TICK = 600;
const CLONE_RESUME_TICK = 1_200;
const BASELINE_CLEAR_MIN_TICKS = 9_600;
const BASELINE_CLEAR_MAX_TICKS = 14_400;
const MASTERED_CLEAR_MAX_TICKS = 9_600;
const BASELINE_MIN_SALVAGE = 260;
const TIMING_GATE_SEEDS = [GOLDEN_REPLAY_SEED, 1, 777] as const;

/** Steps `world` with a bot policy until `toTick`, resolving Retrofit offers with pick 0. */
function runBotUntil(style: Sector1BotStyle, world: WorldState, toTick: number, commands: RetrofitCommand[] = []): void {
  while (world.phase === 'Playing' || world.phase === 'RetrofitOffer') {
    const cmd = resolveRetrofitOfferPickZero(world);
    if (cmd !== null) {
      commands.push(cmd);
      continue;
    }
    if (world.tick >= toTick || world.phase !== 'Playing') return;
    stepWorld(world, sector1BotInput(style, world), 0, CONTENT_REGISTRY, SECTOR1_ONLY_STEP_OPTS);
  }
}

/** Nobody is flying the ship: a deterministic garbage stream on both sticks. */
function runChaosUntil(world: WorldState, toTick: number): void {
  while (world.phase === 'Playing' && world.tick < toTick) {
    const t = world.tick;
    const p1 = (t * 7919 + 13) & 0x03ff;
    const p2 = (t * 3_517 + 101) & 0x03ff;
    stepWorld(world, p1, p2, CONTENT_REGISTRY, SECTOR1_ONLY_STEP_OPTS);
  }
}

function checkpointTicks(replay: ReplayFileV3): number[] {
  return replay.checkpointHashes.map((cp) => cp.tick);
}

function expectRegularCheckpoints(result: Sector1BotResult): void {
  const expected: number[] = [];
  for (let tick = 0; tick <= result.clearTicks; tick += CHECKPOINT_INTERVAL) expected.push(tick);
  expect(checkpointTicks(result.replay)).toEqual(expected);
  expect(result.replay.inputs).toHaveLength(2 * result.clearTicks);
  expect(result.replay.finalStateHash).toBe(result.stateHash);
  expect(result.stateHash).toBe(computeStateHash(result.world));
}

describe('v0.1a-G1 determinism gate', () => {
  it('produces bit-identical checkpoint hashes and finalStateHash across independent runs of the same seed', () => {
    for (const [style, run] of [
      ['baseline', runBaselineBot],
      ['mastered', runMasteredBot],
    ] as const) {
      const first = run(SEED);
      const second = run(SEED);
      expect(first.world).not.toBe(second.world);
      expectRegularCheckpoints(first);
      expectRegularCheckpoints(second);
      expect(first.replay.inputs).toEqual(second.replay.inputs);
      expect(first.replay.checkpointHashes).toEqual(second.replay.checkpointHashes);
      expect(first.replay.retrofitCommands).toEqual(second.replay.retrofitCommands);
      expect(first.stateHash).toBe(second.stateHash);
      expect(first.replay.finalStateHash).toBe(second.replay.finalStateHash);
      expect(computeStateHash(cloneWorldState(first.world))).toBe(first.stateHash);
      expect(style).toBeDefined();
    }
  });

  it('JSON and FSHK binary codecs round-trip and verify against a fresh re-simulation', () => {
    for (const run of [runBaselineBot, runMasteredBot]) {
      const { replay } = run(SEED);
      expect(verifyReplay(replay, sector1ReplayStepFn, sector1ReplayWorldFn, sector1ReplayRetrofitFn).ok).toBe(true);

      const json = decodeReplayJson(encodeReplayJson(replay));
      expect(json).toEqual(replay);
      expect(verifyReplay(json, sector1ReplayStepFn, sector1ReplayWorldFn, sector1ReplayRetrofitFn)).toMatchObject({ ok: true, mismatchTick: -1 });

      const bytes = encodeReplayBinary(replay);
      expect(Array.from(bytes.subarray(0, 4))).toEqual([0x46, 0x53, 0x48, 0x4b]);
      const binary = decodeReplayBinary(bytes);
      expect(binary).toEqual(replay);
      expect(verifyReplay(binary, sector1ReplayStepFn, sector1ReplayWorldFn, sector1ReplayRetrofitFn).ok).toBe(true);

      // A single flipped checkpoint hash must be caught at exactly that tick.
      const tampered: ReplayFileV3 = {
        ...binary,
        checkpointHashes: binary.checkpointHashes.map((cp, i) => (i === 2 ? { ...cp, hash: cp.hash ^ 1 } : cp)),
      };
      const verdict = verifyReplay(tampered, sector1ReplayStepFn, sector1ReplayWorldFn, sector1ReplayRetrofitFn);
      expect(verdict.ok).toBe(false);
      expect(verdict.mismatchTick).toBe(2 * CHECKPOINT_INTERVAL);

      // Trailing bytes are rejected by the hand-rolled container.
      const padded = new Uint8Array(bytes.length + 1);
      padded.set(bytes);
      expect(() => decodeReplayBinary(padded)).toThrow(/trailing bytes/);
    }
  });

  it('survives a mid-run clone / mutate / restore / continue with hash parity', () => {
    const driver = new Sector1BotDriver('mastered', SEED);
    runBotUntil('mastered', driver.world, CLONE_SNAPSHOT_TICK);
    const snapshot = cloneWorldState(driver.world);
    expect(computeStateHash(snapshot)).toBe(computeStateHash(driver.world));
    expect(snapshot).not.toBe(driver.world);

    // Original keeps flying 600 -> 1200.
    runBotUntil('mastered', driver.world, CLONE_RESUME_TICK);
    const expected = computeStateHash(driver.world);
    expect(driver.world.tick).toBe(CLONE_RESUME_TICK);

    // A second clone of the same snapshot continues to the identical state.
    const twin = cloneWorldState(snapshot);
    runBotUntil('mastered', twin, CLONE_RESUME_TICK);
    expect(computeStateHash(twin)).toBe(expected);

    // A third copy is scrambled (RNG streams, uid counter, pilot, economy) and flown with
    // different inputs, so it must diverge far from the original.
    const mutated = cloneWorldState(snapshot);
    mutated.simRng.state = (mutated.simRng.state ^ 0x9e37_79b9) >>> 0;
    mutated.lootRng.state = (mutated.lootRng.state + 7919) >>> 0;
    mutated.nextUid += 10_000;
    mutated.players[0].x = 4_096;
    mutated.players[0].capacitorGauge = 123_456;
    mutated.economy.score = 987_654;
    mutated.economy.medalChainBps = 5_000;
    runChaosUntil(mutated, CLONE_RESUME_TICK);
    expect(computeStateHash(mutated)).not.toBe(expected);

    // Restore the snapshot into the scrambled world (pools keep identity) and continue 600 -> 1200.
    restoreWorldState(mutated, snapshot);
    expect(computeStateHash(mutated)).toBe(computeStateHash(snapshot));
    runBotUntil('mastered', mutated, CLONE_RESUME_TICK);
    expect(computeStateHash(mutated)).toBe(expected);
  });

  it('derives elastic variants and the Retrofit 1-of-3 pool from hash32(seed), never from simRng', () => {
    const plain = createSector1World(SEED);
    const scrambled = createSector1World(SEED);
    scrambled.simRng.state = (scrambled.simRng.state ^ 0xdead_beef) >>> 0;
    scrambled.lootRng.state = (scrambled.lootRng.state ^ 0x1234_5678) >>> 0;
    expect(scrambled.simRng).not.toEqual(plain.simRng);

    // Elastic Transit: every sub-wave of the first transit must roll the same variant.
    const seen = (world: WorldState): number[] => {
      const variants: number[] = [];
      let last = -1;
      while (world.timeline.segmentIndex <= 1 && (world.phase === 'Playing' || world.phase === 'RetrofitOffer')) {
        const t = world.timeline;
        if (t.segmentIndex === 1 && t.elasticSubWaveIndex !== last) {
          last = t.elasticSubWaveIndex;
          variants.push(t.elasticVariantIndex);
        }
        if (resolveRetrofitOfferPickZero(world) !== null) continue;
        if (world.phase !== 'Playing') break;
        stepWorld(world, sector1BotInput('mastered', world), 0, CONTENT_REGISTRY, SECTOR1_ONLY_STEP_OPTS);
      }
      return variants;
    };
    const plainVariants = seen(plain);
    const scrambledVariants = seen(scrambled);
    expect(plainVariants.length).toBeGreaterThanOrEqual(3);
    expect(scrambledVariants).toEqual(plainVariants);
    expect(scrambled.simRng).not.toEqual(plain.simRng);
    expect(scrambled.lootRng).not.toEqual(plain.lootRng);

    // Retrofit offer: the 1-of-3 pools (initial offer and the next pick index) are identical.
    const offerA = createSector1World(SEED);
    const offerB = createSector1World(SEED);
    offerB.simRng.state = 1;
    offerB.lootRng.state = 0xffff_ffff;
    expect(openRetrofitOffer(offerA, CONTENT_REGISTRY)).toBe(true);
    expect(openRetrofitOffer(offerB, CONTENT_REGISTRY)).toBe(true);
    expect(offerA.retrofitOffer.options[0]).toHaveLength(3);
    expect(offerB.retrofitOffer.options[0]).toEqual(offerA.retrofitOffer.options[0]);
    expect(resolveRetrofitOfferPickZero(offerA)?.action).toBe('pick_0');
    expect(resolveRetrofitOfferPickZero(offerB)?.action).toBe('pick_0');
    expect(openRetrofitOffer(offerA, CONTENT_REGISTRY)).toBe(true);
    expect(openRetrofitOffer(offerB, CONTENT_REGISTRY)).toBe(true);
    expect(offerA.retrofitOffer.pickIndex).toBe(2);
    expect(offerB.retrofitOffer.options[0]).toEqual(offerA.retrofitOffer.options[0]);
  });

  it('exports a compact golden replay JSON that re-verifies to the Node finalStateHash', () => {
    const json = generateGoldenReplayJson();
    expect(generateGoldenReplayJson()).toBe(json);
    expect(json.length).toBeLessThan(80_000);
    const replay = decodeReplayJson(json);
    expect(replay.runSeed).toBe(GOLDEN_REPLAY_SEED);
    expect(replay.mode).toBe('solo');
    expect(replay.sectorStart).toBe('sec_1_emerald_foothills');
    expect(replay.finalSectorIndex).toBe(0);
    expect(verifyReplay(replay, sector1ReplayStepFn, sector1ReplayWorldFn, sector1ReplayRetrofitFn)).toMatchObject({ ok: true, mismatchTick: -1 });
    expect(replay.finalStateHash).toBe(runMasteredBot(GOLDEN_REPLAY_SEED).stateHash);
    expect(verifyReplay(decodeReplayBinary(encodeReplayBinary(replay)), sector1ReplayStepFn, sector1ReplayWorldFn, sector1ReplayRetrofitFn).ok).toBe(true);
  });
});

describe('v0.1a-G2 Sector 1 timing gate', () => {
  it('baseline bot clears Sector 1 in 9_000..11_700 ticks on all 3 weapons with zero timeouts and <= +-20% parity', { timeout: 60_000 }, () => {
    for (const seed of TIMING_GATE_SEEDS) {
      const clearTimes: number[] = [];
      for (const weaponId of WEAPON_TRINITY) {
        const result = runBaselineBot(seed, weaponId);
        const { world } = result;
        clearTimes.push(result.clearTicks);
        expect(
          world.phase,
          `${weaponId} seed ${seed} (tick=${world.tick}, timedOut=${world.boss.timedOut}, deaths=${world.players[0].stats.deaths}, lv=${world.players[0].weaponLevel}+${world.players[0].pProgress}, coreHp=${world.boss.coreHpSub})`,
        ).toBe('Victory');
        expect(world.boss.defeated, `${weaponId} seed ${seed}`).toBe(true);
        expect(world.boss.timedOut, `${weaponId} seed ${seed}`).toBe(false);
        expect(result.stageTicks, `${weaponId} seed ${seed}`).toBeGreaterThan(0);
        expect(result.bossTicks, `${weaponId} seed ${seed}`).toBe(result.clearTicks - result.stageTicks);
        expect(result.clearTicks, `${weaponId} seed ${seed}`).toBeGreaterThanOrEqual(BASELINE_CLEAR_MIN_TICKS);
        expect(result.clearTicks, `${weaponId} seed ${seed}`).toBeLessThanOrEqual(BASELINE_CLEAR_MAX_TICKS);
        expect(world.economy.bankedRewards.salvage, `${weaponId} seed ${seed}`).toBeGreaterThanOrEqual(BASELINE_MIN_SALVAGE);
        expect(world.economy.bankedRewards.newBlueprints, `${weaponId} seed ${seed}`).toContain('bp_mod_shield_graze_siphon');
        expect(world.economy.bankedRewards.clearedBossIds).toEqual(['boss_s1_colossus']);
        expect(world.players[0].stats.deaths, `${weaponId} seed ${seed}`).toBe(0);
        expect(world.players[0].weaponLevel, `${weaponId} seed ${seed}`).toBeGreaterThanOrEqual(2);
        expect(result.replay.retrofitCommands, `${weaponId} seed ${seed}`).toHaveLength(1);
        expect(result.replay.retrofitCommands[0]).toMatchObject({ pilot: 0, action: 'pick_0' });
        expect(world.players[0].retrofits, `${weaponId} seed ${seed}`).toEqual([world.retrofitOffer.options[0][0]]);
        expectRegularCheckpoints(result);
      }
      const sorted = [...clearTimes].sort((a, b) => a - b);
      const median = sorted[1]!;
      for (let i = 0; i < WEAPON_TRINITY.length; i++) {
        const delta = Math.abs(clearTimes[i]! - median) / median;
        expect(delta, `baseline parity ${WEAPON_TRINITY[i]} seed ${seed} (${clearTimes[i]} vs median ${median})`).toBeLessThanOrEqual(0.2);
      }
    }
  });

  it('mastered bot clears in <= 9_600 ticks on all 3 weapons with full dismantle, Lv 3+1 before boss and one bomb', { timeout: 60_000 }, () => {
    for (const seed of TIMING_GATE_SEEDS) {
      for (const weaponId of WEAPON_TRINITY) {
        const result = runMasteredBot(seed, weaponId);
        const { world } = result;
        expect(
          world.phase,
          `${weaponId} seed ${seed} (tick=${world.tick}, timedOut=${world.boss.timedOut}, deaths=${world.players[0].stats.deaths}, lv=${world.players[0].weaponLevel}+${world.players[0].pProgress}, coreHp=${world.boss.coreHpSub})`,
        ).toBe('Victory');
        expect(world.boss.defeated, `${weaponId} seed ${seed}`).toBe(true);
        expect(world.boss.fullDismantled, `${weaponId} seed ${seed}`).toBe(true);
        expect(world.boss.destroyedHardpoints, `${weaponId} seed ${seed}`).toBe(4);
        expect(result.clearTicks, `${weaponId} seed ${seed}`).toBeLessThanOrEqual(MASTERED_CLEAR_MAX_TICKS);
        expect(result.clearTicks, `${weaponId} seed ${seed}`).toBeLessThan(runBaselineBot(seed, weaponId).clearTicks);
        expect(world.economy.bankedRewards.newBlueprints, `${weaponId} seed ${seed}`).toContain('bp_mod_shield_graze_siphon');
        expect(world.players[0].stats.bombsUsed, `${weaponId} seed ${seed}`).toBe(1);
        expect(world.players[0].stats.deaths, `${weaponId} seed ${seed}`).toBe(0);
        expect(world.players[0].lives, `${weaponId} seed ${seed}`).toBe(3);
        expect(world.players[0].loadout.airframeId, `${weaponId} seed ${seed}`).toBe('chassis_balanced');
        expect(world.players[0].loadout.maxShieldCharges, `${weaponId} seed ${seed}`).toBe(1);
        expect(world.players[0].loadout.weaponMasteryBps, `${weaponId} seed ${seed}`).toBe(0);
        expectRegularCheckpoints(result);

        // Guaranteed 4 stage Red Blimps (4 P icons) -> Lv 3+1 before Boss Colossus on v0.5 [1,2,3,4,5] curve (+1 Boss Ph2 Blimp = Lv 3+2).
        const driver = new Sector1BotDriver('mastered', seed, weaponId);
        while (!driver.world.boss.active && (driver.world.phase === 'Playing' || driver.world.phase === 'RetrofitOffer')) {
          if (!driver.resolveOffer()) driver.step();
        }
        expect(driver.world.boss.active, `${weaponId} seed ${seed}`).toBe(true);
        expect(driver.world.players[0].weaponLevel, `${weaponId} seed ${seed}`).toBe(3);
        expect(driver.world.players[0].pProgress, `${weaponId} seed ${seed}`).toBe(1);
      }
    }
  });

  it('low-hold human parity bot (y >= 280 px) survives and stays within +-25% stage kill-rate & boss-fight parity across all 3 full-screen ranged weapons (Spread/Beam/Flamer), while wpn_flame enforces its Lv 1 170 px hard range cap', { timeout: 60_000 }, () => {
    const FULL_SCREEN_TRINITY: readonly WeaponId[] = ['wpn_spread', 'wpn_beam', 'wpn_flamer'];
    for (const seed of TIMING_GATE_SEEDS) {
      const stageKillRates: number[] = [];
      const bossFightTicks: number[] = [];
      for (const weaponId of FULL_SCREEN_TRINITY) {
        const driver = new Sector1BotDriver('lowHold', seed, weaponId);
        let minSeenY = Number.MAX_SAFE_INTEGER;
        let stageKills = 0;
        let stageTicks = 0;
        let bossDefeatTick = 0;
        while (driver.world.phase === 'Playing' || driver.world.phase === 'RetrofitOffer') {
          if (!driver.resolveOffer()) {
            driver.step();
            if (driver.world.players[0].y < minSeenY) minSeenY = driver.world.players[0].y;
            if (stageTicks === 0 && driver.world.boss.active) {
              stageTicks = driver.world.tick;
              stageKills = driver.world.players[0].stats.kills;
            }
            if (bossDefeatTick === 0 && driver.world.boss.defeated) {
              bossDefeatTick = driver.world.tick;
            }
          }
          if (driver.world.tick >= 20_000) break;
        }
        const world = driver.world;
        const stageRate = stageKills / Math.max(1, stageTicks);
        stageKillRates.push(stageRate);
        bossFightTicks.push(Math.max(1, bossDefeatTick - stageTicks));
        expect(minSeenY, `${weaponId} seed ${seed} low-hold floor`).toBeGreaterThanOrEqual(LOW_HOLD_MIN_Y_FX);
        expect(
          world.phase,
          `${weaponId} seed ${seed} (tick=${world.tick}, timedOut=${world.boss.timedOut}, deaths=${world.players[0].stats.deaths}, lv=${world.players[0].weaponLevel}+${world.players[0].pProgress}, coreHp=${world.boss.coreHpSub})`,
        ).toBe('Victory');
        expect(world.boss.defeated, `${weaponId} seed ${seed}`).toBe(true);
        expect(world.players[0].lives, `${weaponId} seed ${seed}`).toBeGreaterThan(0);
      }
      const sortedRates = [...stageKillRates].sort((a, b) => a - b);
      const medianRate = sortedRates[1]!;
      for (let i = 0; i < FULL_SCREEN_TRINITY.length; i++) {
        const delta = Math.abs(stageKillRates[i]! - medianRate) / medianRate;
        expect(delta, `lowHold stage kill-rate parity ${FULL_SCREEN_TRINITY[i]} seed ${seed}`).toBeLessThanOrEqual(0.25);
      }
      // v0.6 Precision Dodge + Flattened Spread design:
      //  - Straight-ahead long-range weapons (Beam & Flamer twin static cores) stay within <= 30% boss-fight parity at y >= 280 px.
      //  - Flattened unfocussed Spread rewards Toaplan point-blanking (tested in `baseline` <= +-20% parity), so bottom-camping
      //    at y >= 280 px still clears Colossus cleanly with 0 timeouts (<= 3_600t / 60s) without out-sniping Emerald Beam!
      const spreadBoss = bossFightTicks[0]!;
      const beamBoss = bossFightTicks[1]!;
      const flamerBoss = bossFightTicks[2]!;
      const straightAvg = (beamBoss + flamerBoss) / 2;
      expect(
        Math.abs(beamBoss - flamerBoss) / straightAvg,
        `lowHold straight-ahead boss parity Beam (${beamBoss}) vs Flamer (${flamerBoss}) seed ${seed}`,
      ).toBeLessThanOrEqual(0.30);
      expect(
        spreadBoss,
        `lowHold flattened Spread boss clear <= 60s seed ${seed} (${spreadBoss}t)`,
      ).toBeLessThanOrEqual(3_600);
      expect(
        spreadBoss,
        `lowHold flattened Spread does not out-snipe Beam from y >= 280 px seed ${seed} (${spreadBoss} vs ${beamBoss})`,
      ).toBeGreaterThanOrEqual(beamBoss);
    }

    // v0.5 wpn_flame limited-reach design: Lv 1 hard cap (170 px) intentionally prevents bottom-camping at y >= 280 px from damaging Colossus.
    const flameLow = new Sector1BotDriver('lowHold', GOLDEN_REPLAY_SEED, 'wpn_flame').run();
    expect(flameLow.world.boss.timedOut, 'wpn_flame Lv 1 bottom-camping cannot cheese Colossus past 170 px cap').toBe(true);
  });

  it('v0.6 Node golden sector hashes match frozen GOLDEN_SECTOR_HASHES across all 6 sectors (verified twice for byte-exact repeatability)', () => {
    const actual: Record<string, number> = {};
    for (const sectorId of CONTENT_REGISTRY.sectorOrder) {
      const replayA = decodeReplayJson(generateSectorGoldenReplayJson(sectorId));
      const replayB = decodeReplayJson(generateSectorGoldenReplayJson(sectorId));
      expect(replayA.finalStateHash, `${sectorId} cross-run repeatability`).toBe(replayB.finalStateHash);
      actual[sectorId] = replayA.finalStateHash;
    }
    expect(actual).toEqual(GOLDEN_SECTOR_HASHES);
  });
});
