/**
 * v0.7 Determinism Gate + Sector 1 Timing Gate.
 *
 * The Sector 1 bots (see `tests/sim/bots/sector1Bots.ts`) are the input source: they are
 * pure functions of `WorldState`, so every run below replays the exact same input stream through
 * the canonical `stepWorld` pipeline into a `ReplayFileV4` that re-verifies bit-identically in
 * both the JSON and the hand-rolled `FSHK` binary codec.
 */
import { CONTENT_REGISTRY } from '@content/registry';
import type { DraftCommand } from '@content/v07SimTypes';
import type { WeaponId } from '@content/types';
import {
  decodeReplayBinary,
  decodeReplayJson,
  encodeReplayBinary,
  encodeReplayJson,
  verifyReplay,
  type ReplayFileV4,
} from '@sim/replay';
import { stepWorld } from '@sim/step';
import { cloneWorldState, computeStateHash, restoreWorldState, type WorldState } from '@sim/state/world';
import { openSectorRefitOffer } from '@sim/systems/progression';
import { describe, expect, it } from 'vitest';
import { OVERHAUL_MASK } from '@sim/state/pilotStats';
import { GOLDEN_CLASSIC_STAGE_HASHES, GOLDEN_SECTOR_HASHES, generateSectorGoldenReplayJson } from './bots/campaignBots';
import {
  GOLDEN_REPLAY_SEED,
  LOW_HOLD_MIN_Y_FX,
  Sector1BotDriver,
  sector1BotInput,
  sector1ReplayDraftFn,
  sector1ReplayStepFn,
  sector1ReplayWorldFn,
  createSector1World,
  generateGoldenReplayJson,
  resolveRefitOfferForBot,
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
const BASELINE_CLEAR_MIN_TICKS = 6_000;
const BASELINE_CLEAR_MAX_TICKS = 10_800;
const MASTERED_CLEAR_MAX_TICKS = 9_600;
/** Sector 1 pays a few tens of thousands of Score on a clean clear (every former Salvage yield is Score). */
const MIN_S1_SCORE = 10_000;
const TIMING_GATE_SEEDS = [GOLDEN_REPLAY_SEED, 1, 777] as const;

/** Steps `world` with a bot policy until `toTick`, resolving Refit Bays with the deterministic bot pick. */
function runBotUntil(style: Sector1BotStyle, world: WorldState, toTick: number, commands: DraftCommand[] = []): void {
  while (world.phase === 'Playing' || world.phase === 'RefitOffer') {
    const cmd = resolveRefitOfferForBot(world);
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

function checkpointTicks(replay: ReplayFileV4): number[] {
  return replay.checkpointHashes.map((cp) => cp.tick);
}

function expectRegularCheckpoints(result: Sector1BotResult): void {
  const expected: number[] = [];
  for (let tick = 0; tick <= result.clearTicks; tick += CHECKPOINT_INTERVAL) expected.push(tick);
  expect(checkpointTicks(result.replay)).toEqual(expected);
  expect(result.replay.inputs).toHaveLength(2 * result.clearTicks);
  expect(result.replay.finalStateHash).toBe(result.stateHash);
  expect(result.stateHash).toBe(computeStateHash(result.world));
  expect(result.replay.formatVersion).toBe(4);
  expect(result.replay.simSchemaVersion).toBe(10);
  expect(result.replay.launchSpec.startSectorId).toBe('sec_1_emerald_foothills');
  expect(result.replay.launchSpec.campaignMode).toBe('core');
}

function advanceDriver(driver: Sector1BotDriver, seed: number): void {
  const { world } = driver;
  if (world.phase === 'Playing') {
    driver.step();
    return;
  }
  // A full bay can enter the inline SWAP step without advancing the slot.
  const pilot = world.refitOffer.pilots[0];
  const { slotIndex, pendingSwapModuleId } = pilot;
  const applied = driver.resolveOffer();
  const stalled = world.phase === 'RefitOffer' && pilot.slotIndex === slotIndex && pilot.pendingSwapModuleId === pendingSwapModuleId;
  if (!applied || stalled) {
    throw new Error(`Stalled RefitOffer: ${world.players[0].weaponId} seed=${seed} tick=${world.tick} slot=${slotIndex}`);
  }
}

function runLowHold(seed: number, weaponId: WeaponId) {
  const driver = new Sector1BotDriver('lowHold', seed, weaponId);
  const { world } = driver;
  let minSeenY = Number.MAX_SAFE_INTEGER;
  let stageKills = 0;
  let stageTicks = 0;
  let bossDefeatTick = 0;
  while (world.tick < 20_000 && (world.phase === 'Playing' || world.phase === 'RefitOffer')) {
    advanceDriver(driver, seed);
    minSeenY = Math.min(minSeenY, world.players[0].y);
    if (stageTicks === 0 && world.boss.active) {
      stageTicks = world.tick;
      stageKills = world.players[0].stats.kills;
    }
    if (bossDefeatTick === 0 && world.boss.defeated) bossDefeatTick = world.tick;
  }
  return { world, minSeenY, stageKills, stageTicks, bossDefeatTick };
}

describe('v0.7 determinism gate', () => {
  it('rejects a frozen RefitOffer with no applicable command', () => {
    const driver = new Sector1BotDriver('lowHold', SEED);
    driver.world.phase = 'RefitOffer';
    expect(() => advanceDriver(driver, SEED)).toThrow('Stalled RefitOffer');
  });

  it('produces bit-identical checkpoint hashes and finalStateHash across independent runs of the same seed', { timeout: 120_000 }, () => {
    for (const run of [runBaselineBot, runMasteredBot]) {
      const first = run(SEED);
      const second = run(SEED);
      expect(first.world).not.toBe(second.world);
      expectRegularCheckpoints(first);
      expectRegularCheckpoints(second);
      expect(first.replay.inputs).toEqual(second.replay.inputs);
      expect(first.replay.checkpointHashes).toEqual(second.replay.checkpointHashes);
      expect(first.replay.draftCommands).toEqual(second.replay.draftCommands);
      expect(first.stateHash).toBe(second.stateHash);
      expect(first.replay.finalStateHash).toBe(second.replay.finalStateHash);
      expect(computeStateHash(cloneWorldState(first.world))).toBe(first.stateHash);
    }
  });

  it('JSON and FSHK binary codecs round-trip and verify against a fresh re-simulation', { timeout: 120_000 }, () => {
    for (const run of [runBaselineBot, runMasteredBot]) {
      const { replay } = run(SEED);
      expect(verifyReplay(replay, sector1ReplayStepFn, sector1ReplayWorldFn, sector1ReplayDraftFn, CONTENT_REGISTRY.contentHash).ok).toBe(true);

      const json = decodeReplayJson(encodeReplayJson(replay));
      expect(json).toEqual(replay);
      expect(verifyReplay(json, sector1ReplayStepFn, sector1ReplayWorldFn, sector1ReplayDraftFn, CONTENT_REGISTRY.contentHash)).toMatchObject({ ok: true, mismatchTick: -1 });

      const bytes = encodeReplayBinary(replay);
      expect(Array.from(bytes.subarray(0, 4))).toEqual([0x46, 0x53, 0x48, 0x4b]);
      expect(bytes[4]).toBe(4);
      const binary = decodeReplayBinary(bytes);
      expect(binary).toEqual(replay);
      expect(verifyReplay(binary, sector1ReplayStepFn, sector1ReplayWorldFn, sector1ReplayDraftFn, CONTENT_REGISTRY.contentHash).ok).toBe(true);

      // A single flipped checkpoint hash must be caught at exactly that tick.
      const tampered: ReplayFileV4 = {
        ...binary,
        checkpointHashes: binary.checkpointHashes.map((cp, i) => (i === 2 ? { ...cp, hash: (cp.hash ^ 1) >>> 0 } : cp)),
      };
      const verdict = verifyReplay(tampered, sector1ReplayStepFn, sector1ReplayWorldFn, sector1ReplayDraftFn, CONTENT_REGISTRY.contentHash);
      expect(verdict.ok).toBe(false);
      expect(verdict.mismatchTick).toBe(2 * CHECKPOINT_INTERVAL);
      expect(verdict.actualHash).toBe(binary.checkpointHashes[2]!.hash);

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

  it('derives elastic variants from the launch seed and Refit Bay Overhaul / Module offers from the per-pilot sub-stream, never from simRng / lootRng', () => {
    const plain = createSector1World(SEED);
    const scrambled = createSector1World(SEED);
    scrambled.simRng.state = (scrambled.simRng.state ^ 0xdead_beef) >>> 0;
    scrambled.lootRng.state = (scrambled.lootRng.state ^ 0x1234_5678) >>> 0;
    expect(scrambled.simRng).not.toEqual(plain.simRng);

    // Elastic Transit: every sub-wave of the first transit must roll the same variant.
    const seen = (world: WorldState): number[] => {
      const variants: number[] = [];
      let last = -1;
      while (world.timeline.segmentIndex <= 1 && (world.phase === 'Playing' || world.phase === 'RefitOffer')) {
        const t = world.timeline;
        if (t.segmentIndex === 1 && t.elasticSubWaveIndex !== last) {
          last = t.elasticSubWaveIndex;
          variants.push(t.elasticVariantIndex);
        }
        if (resolveRefitOfferForBot(world) !== null) continue;
        if (world.phase !== 'Playing') break;
        stepWorld(world, sector1BotInput('mastered', world), 0, CONTENT_REGISTRY, SECTOR1_ONLY_STEP_OPTS);
      }
      return variants;
    };
    const plainVariants = seen(plain);
    const scrambledVariants = seen(scrambled);
    // D-082 Core V2 compresses elastic transits to 1 filler + 1 final sub-wave (2 deterministic variant rolls).
    expect(plainVariants.length).toBeGreaterThanOrEqual(2);
    expect(scrambledVariants).toEqual(plainVariants);
    expect(scrambled.simRng).not.toEqual(plain.simRng);
    expect(scrambled.lootRng).not.toEqual(plain.lootRng);

    // Refit Bay: the deterministic 3-card Overhaul offer (0 RNG) and the Module offer (per-pilot RNG
    // sub-stream keyed on the run seed) are identical regardless of the live sim / loot RNG states.
    const offerA = createSector1World(SEED);
    const offerB = createSector1World(SEED);
    offerA.refitOffer.deferredCrateCount = 1;
    offerB.refitOffer.deferredCrateCount = 1;
    offerB.simRng.state = 1;
    offerB.lootRng.state = 0xffff_ffff;
    expect(openSectorRefitOffer(offerA, CONTENT_REGISTRY, 0)).toBe(true);
    expect(openSectorRefitOffer(offerB, CONTENT_REGISTRY, 0)).toBe(true);
    expect(offerA.phase).toBe('RefitOffer');
    expect(offerA.refitOffer.sectorIndex).toBe(0);
    expect(offerA.refitOffer.pilots[0].slotQueue).toEqual(['overhaul', 'crate_module']);
    expect(offerA.refitOffer.pilots[0].overhaulOptions).toHaveLength(3);
    expect(offerB.refitOffer.pilots[0].overhaulOptions).toEqual(offerA.refitOffer.pilots[0].overhaulOptions);
    expect(resolveRefitOfferForBot(offerA)?.action).toBe('pick_0');
    expect(resolveRefitOfferForBot(offerB)?.action).toBe('pick_0');
    expect(offerB.refitOffer.pickIndex).toBe(offerA.refitOffer.pickIndex);
    // The Module slot now shows the same 3-card offer on both worlds and resolves to the same module.
    expect(offerA.refitOffer.pilots[0].slotIndex).toBe(1);
    expect(offerA.refitOffer.pilots[0].moduleOptions).toHaveLength(3);
    expect(offerB.refitOffer.pilots[0].moduleOptions).toEqual(offerA.refitOffer.pilots[0].moduleOptions);
    expect(resolveRefitOfferForBot(offerA)?.action).toBe('pick_0');
    expect(resolveRefitOfferForBot(offerB)?.action).toBe('pick_0');
    expect(offerA.phase).toBe('Playing');
    expect(offerA.players[0].modules).toEqual(offerB.players[0].modules);
    expect(offerA.players[0].upgradeMask).toBe(offerB.players[0].upgradeMask);
    expect(offerA.refitOffer.pickIndex).toBe(offerB.refitOffer.pickIndex);

    // A different seed rolls a different (still deterministic) Module offer: the sub-stream is seed-keyed.
    const offerC = createSector1World(SEED + 1);
    offerC.refitOffer.deferredCrateCount = 1;
    expect(openSectorRefitOffer(offerC, CONTENT_REGISTRY, 0)).toBe(true);
    expect(resolveRefitOfferForBot(offerC)).not.toBeNull();
    const replayC = createSector1World(SEED + 1);
    replayC.refitOffer.deferredCrateCount = 1;
    expect(openSectorRefitOffer(replayC, CONTENT_REGISTRY, 0)).toBe(true);
    expect(resolveRefitOfferForBot(replayC)).not.toBeNull();
    expect(replayC.refitOffer.pilots[0].moduleOptions).toEqual(offerC.refitOffer.pilots[0].moduleOptions);
  });

  it('exports a compact golden replay JSON that re-verifies to the Node finalStateHash', { timeout: 120_000 }, () => {
    const json = generateGoldenReplayJson();
    expect(generateGoldenReplayJson()).toBe(json);
    expect(json.length).toBeLessThan(120_000);
    const replay = decodeReplayJson(json);
    expect(replay.formatVersion).toBe(4);
    expect(replay.simSchemaVersion).toBe(10);
    expect(replay.runSeed).toBe(GOLDEN_REPLAY_SEED);
    expect(replay.launchSpec.mode).toBe('solo');
    expect(replay.launchSpec.startSectorId).toBe('sec_1_emerald_foothills');
    expect(replay.launchSpec.weapons).toEqual(['wpn_spread', null]);
    expect(replay.finalSectorIndex).toBe(0);
    expect(verifyReplay(replay, sector1ReplayStepFn, sector1ReplayWorldFn, sector1ReplayDraftFn, CONTENT_REGISTRY.contentHash)).toMatchObject({ ok: true, mismatchTick: -1 });
    expect(replay.finalStateHash).toBe(runMasteredBot(GOLDEN_REPLAY_SEED).stateHash);
    expect(verifyReplay(decodeReplayBinary(encodeReplayBinary(replay)), sector1ReplayStepFn, sector1ReplayWorldFn, sector1ReplayDraftFn, CONTENT_REGISTRY.contentHash).ok).toBe(true);
  });
});

describe('v0.7 Sector 1 timing gate', () => {
  const baselineCache = new Map<string, Sector1BotResult>();
  const getBaseline = (seed: number, weaponId: WeaponId): Sector1BotResult => {
    const key = `${seed}:${weaponId}`;
    let cached = baselineCache.get(key);
    if (cached === undefined) {
      cached = runBaselineBot(seed, weaponId);
      baselineCache.set(key, cached);
    }
    return cached;
  };

  it(`baseline bot clears Sector 1 in ${BASELINE_CLEAR_MIN_TICKS}..${BASELINE_CLEAR_MAX_TICKS} ticks on all 3 weapons with zero timeouts, pure Score and <= +-20% parity`, { timeout: 120_000 }, () => {
    for (const seed of TIMING_GATE_SEEDS) {
      const clearTimes: number[] = [];
      for (const weaponId of WEAPON_TRINITY) {
        const result = getBaseline(seed, weaponId);
        const { world } = result;
        clearTimes.push(result.clearTicks);
        expect(
          world.phase,
          `${weaponId} seed ${seed} (tick=${world.tick}, timedOut=${world.boss.timedOut}, deaths=${world.players[0].stats.deaths}, lv=${world.players[0].weaponLevel}+${world.players[0].pIconsInTier}, coreHp=${world.boss.coreHpSub})`,
        ).toBe('Victory');
        expect(world.boss.defeated, `${weaponId} seed ${seed}`).toBe(true);
        expect(world.boss.timedOut, `${weaponId} seed ${seed}`).toBe(false);
        expect(result.stageTicks, `${weaponId} seed ${seed}`).toBeGreaterThan(0);
        expect(result.bossTicks, `${weaponId} seed ${seed}`).toBe(result.clearTicks - result.stageTicks);
        expect(result.clearTicks, `${weaponId} seed ${seed}`).toBeGreaterThanOrEqual(BASELINE_CLEAR_MIN_TICKS);
        expect(result.clearTicks, `${weaponId} seed ${seed}`).toBeLessThanOrEqual(BASELINE_CLEAR_MAX_TICKS);
        // Pure Score economy + boss-clear banking; Sector 1 alone is final, so no Refit Bay opens (zero picks).
        expect(world.economy.score, `${weaponId} seed ${seed} score`).toBeGreaterThanOrEqual(MIN_S1_SCORE);
        expect(world.economy.bankedRewards.clearedBossIds).toEqual(['boss_s1_colossus']);
        expect(world.economy.bankedRewards.reachedBossIds).toEqual(['boss_s1_colossus']);
        expect(world.economy.trueClear, `${weaponId} seed ${seed} single-sector run is not a Full-Clear`).toBe(false);
        expect(result.replay.draftCommands, `${weaponId} seed ${seed}`).toHaveLength(0);
        expect(world.players[0].upgradeMask & OVERHAUL_MASK, `${weaponId} seed ${seed}`).toBe(0);
        expect(world.players[0].modules, `${weaponId} seed ${seed}`).toEqual([]);
        expect(world.players[0].stats.deaths, `${weaponId} seed ${seed}`).toBe(0);
        expect(world.players[0].weaponLevel, `${weaponId} seed ${seed}`).toBeGreaterThanOrEqual(2);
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

  it(`mastered bot clears in <= ${MASTERED_CLEAR_MAX_TICKS} ticks on all 3 weapons with full dismantle, zero deaths and one boss bomb`, { timeout: 180_000 }, () => {
    for (const seed of TIMING_GATE_SEEDS) {
      for (const weaponId of WEAPON_TRINITY) {
        // Capture pre-boss weapon level in the same single run (avoids a second full pre-boss S1 simulation).
        const driver = new Sector1BotDriver('mastered', seed, weaponId);
        while (!driver.world.boss.active && (driver.world.phase === 'Playing' || driver.world.phase === 'RefitOffer')) {
          driver.recordCheckpointDue();
          advanceDriver(driver, seed);
        }
        expect(driver.world.boss.active, `${weaponId} seed ${seed}`).toBe(true);
        // Guaranteed 5 stage Red Blimps (5 P icons, v0.9 e3) -> Lv 3+2 before Boss Colossus on the [1,2,3,4,5] curve (+1 Boss Ph2 Blimp = Lv 4).
        expect(driver.world.players[0].weaponLevel, `${weaponId} seed ${seed}`).toBe(3);
        expect(driver.world.players[0].pIconsInTier, `${weaponId} seed ${seed}`).toBe(2);

        const result = driver.run();
        const { world } = result;
        expect(
          world.phase,
          `${weaponId} seed ${seed} (tick=${world.tick}, timedOut=${world.boss.timedOut}, deaths=${world.players[0].stats.deaths}, lv=${world.players[0].weaponLevel}+${world.players[0].pIconsInTier}, coreHp=${world.boss.coreHpSub})`,
        ).toBe('Victory');
        expect(world.boss.defeated, `${weaponId} seed ${seed}`).toBe(true);
        expect(world.boss.timedOut, `${weaponId} seed ${seed}`).toBe(false);
        expect(world.boss.fullDismantled, `${weaponId} seed ${seed}`).toBe(true);
        expect(world.boss.destroyedHardpoints, `${weaponId} seed ${seed}`).toBe(4);
        expect(result.clearTicks, `${weaponId} seed ${seed}`).toBeLessThanOrEqual(MASTERED_CLEAR_MAX_TICKS);
        expect(result.clearTicks, `${weaponId} seed ${seed}`).toBeLessThan(getBaseline(seed, weaponId).clearTicks);
        expect(world.economy.score, `${weaponId} seed ${seed} score`).toBeGreaterThanOrEqual(MIN_S1_SCORE);
        expect(world.economy.bankedRewards.clearedBossIds).toEqual(['boss_s1_colossus']);
        // Full Dismantle team credit: the per-pilot Module reroll pool grows 1 -> 2.
        expect(world.economy.fullDismantles, `${weaponId} seed ${seed}`).toBe(1);
        expect(world.players[0].moduleRerollsRemaining, `${weaponId} seed ${seed}`).toBe(2);
        expect(world.players[0].stats.bombsUsed, `${weaponId} seed ${seed}`).toBe(1);
        expect(world.players[0].stats.deaths, `${weaponId} seed ${seed}`).toBe(0);
        expect(world.players[0].lives, `${weaponId} seed ${seed}`).toBe(3);
        // Weapon-bound aircraft: the plane IS the weapon, with its chassis hitbox and no Refit picks.
        expect(world.players[0].weaponId, `${weaponId} seed ${seed}`).toBe(weaponId);
        expect(world.players[0].combatStats.hitboxRadiusFx, `${weaponId} seed ${seed} chassis hitbox`).toBe(
          CONTENT_REGISTRY.weaponPlanes[weaponId].hitboxRadiusFx,
        );
        expect(world.players[0].upgradeMask & OVERHAUL_MASK, `${weaponId} seed ${seed}`).toBe(0);
        expect(world.players[0].modules, `${weaponId} seed ${seed}`).toEqual([]);
        expectRegularCheckpoints(result);
      }
    }
  });

  it('low-hold human parity bot (y >= 280 px) survives and stays within +-30% stage kill-rate parity across Spread/Beam/Flamer, Beam stays the fastest low-hold boss killer, while wpn_flame enforces its Lv 1 150 px hard range cap', { timeout: 180_000 }, () => {
    const FULL_SCREEN_TRINITY: readonly WeaponId[] = ['wpn_spread', 'wpn_beam', 'wpn_flamer'];
    for (const seed of TIMING_GATE_SEEDS) {
      const stageKillRates: number[] = [];
      const bossFightTicks: number[] = [];
      for (const weaponId of FULL_SCREEN_TRINITY) {
        const { world, minSeenY, stageKills, stageTicks, bossDefeatTick } = runLowHold(seed, weaponId);
        const stageRate = stageKills / Math.max(1, stageTicks);
        stageKillRates.push(stageRate);
        bossFightTicks.push(Math.max(1, bossDefeatTick - stageTicks));
        expect(minSeenY, `${weaponId} seed ${seed} low-hold floor`).toBeGreaterThanOrEqual(LOW_HOLD_MIN_Y_FX);
        expect(
          world.phase,
          `${weaponId} seed ${seed} (tick=${world.tick}, timedOut=${world.boss.timedOut}, deaths=${world.players[0].stats.deaths}, lv=${world.players[0].weaponLevel}+${world.players[0].pIconsInTier}, coreHp=${world.boss.coreHpSub})`,
        ).toBe('Victory');
        expect(world.boss.defeated, `${weaponId} seed ${seed}`).toBe(true);
        expect(world.boss.timedOut, `${weaponId} seed ${seed}`).toBe(false);
        expect(world.players[0].lives, `${weaponId} seed ${seed}`).toBeGreaterThan(0);
      }
      const sortedRates = [...stageKillRates].sort((a, b) => a - b);
      const medianRate = sortedRates[1]!;
      // v0.7 re-baseline: the faster Cyan Shrike airframe camps the bottom line less efficiently with the flattened
      // unfocussed Spread, so the stage kill-rate band widens 25% -> 30% (worst measured seed 777 = 25.2%).
      for (let i = 0; i < FULL_SCREEN_TRINITY.length; i++) {
        const delta = Math.abs(stageKillRates[i]! - medianRate) / medianRate;
        expect(delta, `lowHold stage kill-rate parity ${FULL_SCREEN_TRINITY[i]} seed ${seed}`).toBeLessThanOrEqual(0.30);
      }
      // v0.6 Precision Dodge + Flattened Spread design:
      //  - Flattened unfocussed Spread rewards Toaplan point-blanking (tested in `baseline` <= +-20% parity), so bottom-camping
      //    at y >= 280 px still clears Colossus cleanly with 0 timeouts (<= 3_600t / 60s) without out-sniping Emerald Beam!
      //  - v0.9 b1 re-scope (was: Beam vs Flamer boss parity <= 35%, "twin static cores"): the e2 wide-flame Fire Shark
      //    (170–190 px flanks) fell to 2_771–2_891 t vs Beam 1_425–1_936 t. v0.9 c1 fix (flank reach 210–230 px, Lv 3–6
      //    +10% budget): Flamer 2_298 / 2_327 / 2_293 t vs Beam 1_936 / 1_427 / 1_425 t = 17 / 48 / 47% apart. The <= 35%
      //    form cannot return: v0.9 e3 sped Beam up in S1 (1_936 -> 1_425 t), and even the pre-v0.9 Flamer (~2_047 t)
      //    would sit ~36% from it. Tightest form that holds: parity <= 50%, Flamer clears inside 2_600 t (was 3_300 t)
      //    and never out-snipes Beam from the bottom line.
      const spreadBoss = bossFightTicks[0]!;
      const beamBoss = bossFightTicks[1]!;
      const flamerBoss = bossFightTicks[2]!;
      if (process.env.TEST_TELEMETRY === '1') {
        console.log(
          `[determinism] lowHold seed=${seed} stageKillRates=${stageKillRates.map((r) => r.toFixed(4)).join('/')} bossFightTicks spread=${spreadBoss} beam=${beamBoss} flamer=${flamerBoss}`,
        );
      }
      expect(flamerBoss, `lowHold wide-flame Fire Shark clears Colossus inside 2_600 t seed ${seed}`).toBeLessThanOrEqual(2_600);
      expect(
        Math.abs(beamBoss - flamerBoss) / ((beamBoss + flamerBoss) / 2),
        `lowHold straight-ahead boss parity Beam (${beamBoss}) vs Flamer (${flamerBoss}) seed ${seed}`,
      ).toBeLessThanOrEqual(0.5);
      expect(
        flamerBoss,
        `lowHold wide-flame Fire Shark does not out-snipe Beam from y >= 280 px seed ${seed} (${flamerBoss} vs ${beamBoss})`,
      ).toBeGreaterThanOrEqual(beamBoss);
      expect(
        spreadBoss,
        `lowHold flattened Spread does not out-snipe Beam from y >= 280 px seed ${seed} (${spreadBoss} vs ${beamBoss})`,
      ).toBeGreaterThanOrEqual(beamBoss);
    }

    // v0.8 R2 (SIM_R1_REVIEW P1-1): replace the brittle single-seed 3,600 t ceiling on seed 777 with a fixed 16-seed
    // distribution gate preserving the 60 s design intent (median <= 3,300 t, max <= 3,900 t, <= 1 seed > 3,600 t).
    const LOW_HOLD_SPREAD_SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 777] as const;
    const spreadFights: number[] = [];
    for (const seed of LOW_HOLD_SPREAD_SEEDS) {
      const { world, minSeenY, stageTicks, bossDefeatTick } = runLowHold(seed, 'wpn_spread');
      expect(minSeenY, `lowHold spread seed ${seed} floor`).toBeGreaterThanOrEqual(LOW_HOLD_MIN_Y_FX);
      expect(world.phase, `lowHold spread seed ${seed}`).toBe('Victory');
      expect(world.boss.defeated, `lowHold spread seed ${seed}`).toBe(true);
      expect(world.boss.timedOut, `lowHold spread seed ${seed}`).toBe(false);
      spreadFights.push(Math.max(1, bossDefeatTick - stageTicks));
    }
    const sortedSpread = [...spreadFights].sort((a, b) => a - b);
    const medianSpread = Math.trunc((sortedSpread[7]! + sortedSpread[8]!) / 2);
    const maxSpread = sortedSpread[sortedSpread.length - 1]!;
    const over3600 = sortedSpread.filter((t) => t > 3_600).length;
    if (process.env.TEST_TELEMETRY === '1') {
      console.log(
        `[determinism] lowHold spread 16-seed gate: median=${medianSpread}t max=${maxSpread}t >3600=${over3600} ticks=[${spreadFights.join(',')}]`,
      );
    }
    expect(medianSpread, `lowHold spread 16-seed median ${medianSpread}t <= 3300t`).toBeLessThanOrEqual(3_300);
    expect(maxSpread, `lowHold spread 16-seed max ${maxSpread}t <= 3900t`).toBeLessThanOrEqual(3_900);
    expect(over3600, `lowHold spread 16-seed count > 3600t (${over3600}) <= 1`).toBeLessThanOrEqual(1);

    // D-098 wpn_flame close-quarters flak design: Lv 1 hard cap (150 px) intentionally prevents bottom-camping at y >= 280 px from damaging Colossus.
    const flameLow = new Sector1BotDriver('lowHold', GOLDEN_REPLAY_SEED, 'wpn_flame').run();
    expect(flameLow.world.phase, 'wpn_flame Lv 1 bottom-camping cannot cheese Colossus past 150 px cap').toBe('GameOver');
    expect(flameLow.world.boss.timedOut, 'wpn_flame Lv 1 bottom-camping cannot cheese Colossus past 150 px cap').toBe(true);
    expect(flameLow.world.boss.defeated).toBe(false);
    expect(flameLow.world.economy.bankedRewards.clearedBossIds).toEqual([]);
  });

  // Golden Re-Freeze #2 (Phase 4D balance lock): the v0.7 `CONTENT_HASH` / `SIM_SCHEMA_VERSION = 6` / `ReplayFileV4`
  // trajectories, generated twice per sector for byte-exact repeatability before the frozen comparison.
  it('v0.7 Node golden sector hashes match frozen GOLDEN_SECTOR_HASHES (Golden Re-Freeze #2)', { timeout: 120_000 }, () => {
    const actual: Record<string, number> = {};
    for (const sectorId of CONTENT_REGISTRY.sectorOrder) {
      const jsonA = generateSectorGoldenReplayJson(sectorId);
      const jsonB = generateSectorGoldenReplayJson(sectorId);
      expect(jsonA, `${sectorId} byte-exact cross-run repeatability`).toBe(jsonB);
      const replay = decodeReplayJson(jsonA);
      expect(replay.launchSpec.startSectorId, sectorId).toBe(sectorId);
      expect(replay.launchSpec.campaignMode, sectorId).toBe('core');
      expect(replay.inputs, `${sectorId} two inputs per tick for 1,000 ticks`).toHaveLength(2 * 1_000);
      actual[sectorId] = replay.finalStateHash;
    }
    expect(Object.keys(actual)).toHaveLength(10);
    expect(actual).toEqual(GOLDEN_SECTOR_HASHES);
  });

  it('v0.7 Node golden Classic stage hashes match frozen GOLDEN_CLASSIC_STAGE_HASHES (Golden Re-Freeze #2)', { timeout: 120_000 }, () => {
    const order = CONTENT_REGISTRY.classicSectorOrder ?? [];
    expect(order).toHaveLength(10);
    const actual: Record<string, number> = {};
    for (const stageId of order) {
      const jsonA = generateSectorGoldenReplayJson(stageId);
      const jsonB = generateSectorGoldenReplayJson(stageId);
      expect(jsonA, `${stageId} byte-exact cross-run repeatability`).toBe(jsonB);
      const replay = decodeReplayJson(jsonA);
      expect(replay.launchSpec.startSectorId, stageId).toBe(stageId);
      expect(replay.launchSpec.campaignMode, stageId).toBe('classic');
      expect(replay.inputs, `${stageId} two inputs per tick for 1,000 ticks`).toHaveLength(2 * 1_000);
      actual[stageId] = replay.finalStateHash;
    }
    expect(actual).toEqual(GOLDEN_CLASSIC_STAGE_HASHES);
  });
});
