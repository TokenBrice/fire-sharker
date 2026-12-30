/**
 * Fire Sharker v0.9 — `ReplayFileV4` schema verification, JSON + `FSHK` binary codecs and verifier.
 *
 *  - `formatVersion: 4` + `simSchemaVersion: 10` are the only accepted pair (legacy 1–3 explicitly rejected
 *    by both decoders, stale schema rejected before any world is created).
 *  - `LaunchRunSpecV4` round-trips every v0.7 launch field (weapon-bound `weapons`, Core & Classic
 *    `CampaignSectorId`, Doctrine Kits, Boss Practice snapshots, Threat Rank, Arcade Pure) through JSON + FSHK.
 *  - `DraftCommand[]` round-trip, ordered same-tick application, rejection of invalid / out-of-order /
 *    trailing commands and complete-consumption checking in `verifyReplay`.
 *  - The binary decoder bounds-checks the tick count BEFORE allocating and rejects truncated containers.
 *  - Every array handed out by the recorder is a deep copy (a live world / caller mutation never leaks in).
 */
import { describe, expect, it, vi } from 'vitest';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import type { CampaignSectorId, WeaponId } from '@content/types';
import type { DraftCommand, LaunchRunSpecV4, PracticeBuildSnapshot } from '@content/v07SimTypes';
import { REPLAY_FORMAT_VERSION, SIM_SCHEMA_VERSION } from '@sim/constants';
import { scaleBps } from '@sim/math/fixed';
import {
  MAX_REPLAY_TICKS,
  ReplayRecorder,
  buildWorldFromLaunchSpec,
  decodeReplayBinary,
  decodeReplayJson,
  encodeReplayBinary,
  encodeReplayJson,
  replayHeaderFromLaunchSpec,
  verifyReplay,
  type ReplayFileV4,
} from '@sim/replay';
import { INPUT_BIT, computeStateHash, type WorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { applyDraftCommandToWorld, openSectorRefitOffer } from '@sim/systems/progression';
import { campaignBotInput, createV07WorldInit, launchSpecFromWorldInit, pickRefitOfferForBot, type CampaignBotStyle } from './bots/campaignBots';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

interface SpecOptions {
  readonly seed?: number;
  readonly sectorId?: CampaignSectorId;
  readonly weapons?: readonly [WeaponId, WeaponId | null];
  readonly mode?: 'solo' | 'coop';
  readonly runKind?: 'campaign' | 'boss_practice' | 'drop_in';
  readonly startSegmentIndex?: number;
  readonly maxSectorIndex?: number;
  readonly startWeaponLevel?: 1 | 2 | 3 | 4 | 5 | 6;
  readonly practicePhase?: 1 | 2 | 3;
  readonly practiceBossId?: LaunchRunSpecV4['practiceBossId'];
  readonly threatRank?: number;
  readonly arcadePure?: boolean;
  readonly doctrineKits?: LaunchRunSpecV4['doctrineKits'];
  readonly practiceSnapshot?: LaunchRunSpecV4['practiceSnapshot'];
  readonly initialAutofire?: readonly [boolean, boolean];
}

/** Freezes a v0.7 `LaunchRunSpecV4` through the canonical bot factory (same path as live launch). */
function coreSpec(opts: SpecOptions = {}): LaunchRunSpecV4 {
  return launchSpecFromWorldInit(
    createV07WorldInit({
      seed: opts.seed ?? 1234,
      sectorId: opts.sectorId ?? 'sec_1_emerald_foothills',
      weapons: opts.weapons ?? ['wpn_spread', null],
      mode: opts.mode,
      runKind: opts.runKind,
      startWeaponLevel: opts.startWeaponLevel ?? 1,
      maxSectorIndex: opts.maxSectorIndex,
      threatRank: opts.threatRank,
      arcadePure: opts.arcadePure,
      doctrineKits: opts.doctrineKits,
      practiceSnapshot: opts.practiceSnapshot,
      initialAutofire: opts.initialAutofire,
      rules: { startSegmentIndex: opts.startSegmentIndex ?? 0, practicePhase: opts.practicePhase ?? 1, practiceBossId: opts.practiceBossId ?? null },
    }),
  );
}

interface RecordOptions {
  readonly ticks: number;
  readonly checkpointEvery?: number;
  /** Deterministic Campaign AI style piloting P1 (idle stick when omitted). */
  readonly bot?: CampaignBotStyle;
}

interface Recorded {
  readonly replay: ReplayFileV4;
  readonly world: WorldState;
  readonly draftCommands: readonly DraftCommand[];
}

/**
 * Records `ticks` real `stepWorld` ticks of `spec` exactly like `GameController` does: a Refit Bay is
 * resolved through the deterministic bot picker with every command recorded BEFORE the tick resumes,
 * every input is recorded BEFORE the step it drives, checkpoints land on `checkpointEvery` boundaries.
 */
function recordRun(spec: LaunchRunSpecV4, opts: RecordOptions): Recorded {
  const world = buildWorldFromLaunchSpec(spec, CONTENT_REGISTRY, CONTENT_HASH);
  const recorder = new ReplayRecorder(replayHeaderFromLaunchSpec(spec, CONTENT_HASH));
  const stepOpts = { maxSectorIndex: spec.maxSectorIndex };
  const draftCommands: DraftCommand[] = [];
  let lastCheckpoint = -1;
  let bombsUsedBeforeBoss = 0;
  for (;;) {
    if (world.phase === 'RefitOffer' && world.refitOffer.active) {
      const applied = pickRefitOfferForBot(world, CONTENT_REGISTRY);
      if (applied.length === 0) break;
      for (const cmd of applied) {
        recorder.recordDraftCommand(cmd);
        draftCommands.push(cmd);
      }
      continue;
    }
    if (opts.checkpointEvery !== undefined && world.tick % opts.checkpointEvery === 0 && world.tick !== lastCheckpoint) {
      lastCheckpoint = world.tick;
      recorder.recordCheckpoint(world.tick, computeStateHash(world));
    }
    if (world.phase !== 'Playing' || world.tick >= opts.ticks) break;
    const mask = opts.bot === undefined ? 0 : campaignBotInput(opts.bot, world, 0, bombsUsedBeforeBoss);
    recorder.recordTick(mask, 0);
    stepWorld(world, mask, 0, CONTENT_REGISTRY, stepOpts);
    if (bombsUsedBeforeBoss === 0 && world.boss.active) bombsUsedBeforeBoss = world.players[0].stats.bombsUsed;
  }
  return { replay: recorder.finalize(computeStateHash(world)), world, draftCommands };
}

/** Re-simulates `replay` from tick 0 with the live step / world / draft functions (mirrors `GameController.verifyReplay`). */
function verifyRecorded(replay: ReplayFileV4) {
  return verifyReplay(
    replay,
    (world, p1, p2) => stepWorld(world, p1, p2, CONTENT_REGISTRY, { maxSectorIndex: replay.launchSpec.maxSectorIndex }),
    (file) => buildWorldFromLaunchSpec(file.launchSpec, CONTENT_REGISTRY, file.contentHash),
    (world, cmd) => applyDraftCommandToWorld(world, cmd, CONTENT_REGISTRY),
    CONTENT_REGISTRY.contentHash,
  );
}

function recordShortReplay(ticks = 10): ReplayFileV4 {
  return recordRun(coreSpec(), { ticks }).replay;
}

function firstDiffIndex(a: Uint8Array, b: Uint8Array): number {
  const limit = Math.min(a.length, b.length);
  for (let i = 0; i < limit; i++) if (a[i] !== b[i]) return i;
  throw new Error('buffers identical up to the shared length');
}

/** Byte offset of the `u32` tick count inside an `FSHK` container (the field that precedes the input stream). */
function tickCountOffset(replay: ReplayFileV4): number {
  const zero = encodeReplayBinary({ ...replay, inputs: [], checkpointHashes: [] });
  const one = encodeReplayBinary({ ...replay, inputs: [0, 0], checkpointHashes: [] });
  return firstDiffIndex(zero, one);
}

describe('sim/replay V4 schema verification & codecs', () => {
  it('rejects mismatched seeds, excessive lengths and co-op without P2 across replay codecs', () => {
    const replay = recordShortReplay();
    const wrongSeed = { ...replay, runSeed: replay.runSeed + 1 };
    const oversized = { ...replay, inputs: new Array<number>(2 * (MAX_REPLAY_TICKS + 1)).fill(0) };
    const noP2 = { ...replay, launchSpec: { ...replay.launchSpec, mode: 'coop' as const } };
    for (const bad of [wrongSeed, oversized, noP2]) {
      expect(() => decodeReplayJson(JSON.stringify(bad))).toThrow();
      expect(() => encodeReplayJson(bad)).toThrow();
      expect(() => encodeReplayBinary(bad)).toThrow();
      expect(verifyRecorded(bad).ok).toBe(false);
    }
  });

  it.each(['GameOver', 'Victory'] as const)('rejects surplus inputs after %s even with a matching final hash', (phase) => {
    const { replay, world } = recordRun(coreSpec(), { ticks: 1 });
    world.phase = phase;
    const terminal = { ...replay, finalStateHash: computeStateHash(world) };
    const verify = (file: ReplayFileV4) => verifyReplay(file, (w, a, b) => {
      stepWorld(w, a, b, CONTENT_REGISTRY);
      w.phase = phase;
    }, (r) => buildWorldFromLaunchSpec(r.launchSpec, CONTENT_REGISTRY, r.contentHash));
    expect(verify(terminal).ok).toBe(true);
    expect(verify({ ...terminal, inputs: [...terminal.inputs, 0, 0] })).toMatchObject({
      ok: false, mismatchTick: 1, reason: expect.stringContaining('surplus input'),
    });
  });

  it('pins formatVersion 4 + simSchemaVersion 10 on every recorded replay and rejects a stale simSchemaVersion before creating or stepping the world', () => {
    const valid = recordShortReplay(8);
    const formatType: 4 = valid.formatVersion;
    const schemaType: 10 = valid.simSchemaVersion;
    expect(formatType).toBe(REPLAY_FORMAT_VERSION);
    expect(schemaType).toBe(SIM_SCHEMA_VERSION);

    const staleSchema: ReplayFileV4 = { ...valid, simSchemaVersion: (SIM_SCHEMA_VERSION - 1) as 10 };
    const createWorldFn = vi.fn(() => {
      throw new Error('createWorldFn must not be called on schema mismatch');
    });
    const stepFn = vi.fn();
    const result = verifyReplay(staleSchema, stepFn, createWorldFn);
    expect(result).toEqual({ ok: false, mismatchTick: 0, expectedHash: staleSchema.finalStateHash, actualHash: 0 });
    expect(createWorldFn).not.toHaveBeenCalled();
    expect(stepFn).not.toHaveBeenCalled();

    // The decoders refuse the stale schema outright (never hand a V3-world-shaped file to the verifier).
    expect(() => decodeReplayJson(JSON.stringify(staleSchema))).toThrow(/not a ReplayFileV4/);
    const staleBin = encodeReplayBinary(valid);
    staleBin[6] = (SIM_SCHEMA_VERSION - 1) & 0xff;
    staleBin[7] = 0;
    expect(() => decodeReplayBinary(staleBin)).toThrow(/unsupported sim schema/);
  });

  it('rejects a mismatched contentHash with an explicit incompatible-content reason (SIM_R2_AUDIT P2-7)', () => {
    const valid = recordShortReplay(8);
    const staleContent: ReplayFileV4 = { ...valid, contentHash: (valid.contentHash ^ 0x1234_5678) >>> 0 };
    const createWorldFn = vi.fn(() => {
      throw new Error('createWorldFn must not be called when expectedContentHash mismatches');
    });
    const stepFn = vi.fn();
    const byExpected = verifyReplay(staleContent, stepFn, createWorldFn, undefined, CONTENT_REGISTRY.contentHash);
    expect(byExpected.ok).toBe(false);
    expect(byExpected.mismatchTick).toBe(0);
    expect(byExpected.reason).toContain('incompatible content hash');
    expect(createWorldFn).not.toHaveBeenCalled();
    expect(stepFn).not.toHaveBeenCalled();

    // Even without the 5th argument, comparing against world.contentHash catches stale replays before stepping.
    const byWorld = verifyReplay(
      staleContent,
      stepFn,
      (file) => buildWorldFromLaunchSpec(file.launchSpec, CONTENT_REGISTRY, CONTENT_REGISTRY.contentHash),
    );
    expect(byWorld.ok).toBe(false);
    expect(byWorld.mismatchTick).toBe(0);
    expect(byWorld.reason).toContain('incompatible content hash');
    expect(stepFn).not.toHaveBeenCalled();
  });

  it('JSON and FSHK binary codecs round-trip a current-schema replay (header + paired u16 inputs + checkpoints) and verify cleanly', () => {
    const { replay, world } = recordRun(coreSpec({ seed: 1234 }), { ticks: 240, checkpointEvery: 60 });
    expect(replay.inputs).toHaveLength(480);
    expect(replay.runSeed).toBe(1234);
    expect(replay.launchSpec.startSectorId).toBe('sec_1_emerald_foothills');
    expect(replay.launchSpec.campaignMode).toBe('core');
    expect(replay.finalSectorIndex).toBe(0);
    expect(replay.checkpointHashes.map((cp) => cp.tick)).toEqual([0, 60, 120, 180, 240]);
    expect(replay.finalStateHash).toBe(computeStateHash(world));

    const fromJson = decodeReplayJson(encodeReplayJson(replay));
    expect(fromJson).toEqual(replay);

    const bytes = encodeReplayBinary(replay);
    expect(Array.from(bytes.subarray(0, 4))).toEqual([0x46, 0x53, 0x48, 0x4b]);
    expect(bytes[4]).toBe(4);
    expect(bytes[5]).toBe(0);
    expect(bytes[6]).toBe(SIM_SCHEMA_VERSION);
    const fromBinary = decodeReplayBinary(bytes);
    expect(fromBinary).toEqual(replay);

    for (const decoded of [fromJson, fromBinary]) {
      expect(verifyRecorded(decoded)).toEqual({ ok: true, mismatchTick: -1, expectedHash: replay.finalStateHash, actualHash: replay.finalStateHash });
    }

    // A single flipped checkpoint hash is caught at exactly that tick; trailing bytes never decode.
    const tampered: ReplayFileV4 = {
      ...fromBinary,
      checkpointHashes: fromBinary.checkpointHashes.map((cp, i) => (i === 2 ? { ...cp, hash: (cp.hash ^ 1) >>> 0 } : cp)),
    };
    const verdict = verifyRecorded(tampered);
    expect(verdict.ok).toBe(false);
    expect(verdict.mismatchTick).toBe(120);
    // The verifier reports the (tampered) expected hash and the real re-simulated hash at that checkpoint.
    expect(verdict.expectedHash).toBe((fromBinary.checkpointHashes[2]!.hash ^ 1) >>> 0);
    expect(verdict.actualHash).toBe(fromBinary.checkpointHashes[2]!.hash);
    const padded = new Uint8Array(bytes.length + 1);
    padded.set(bytes);
    expect(() => decodeReplayBinary(padded)).toThrow(/trailing bytes/);
  });

  it('explicitly rejects legacy ReplayFileV1, V2 and V3 in both the JSON and the FSHK binary codecs', () => {
    const replay = recordShortReplay(4);
    for (const legacy of [1, 2, 3]) {
      expect(() => decodeReplayJson(JSON.stringify({ ...replay, formatVersion: legacy }))).toThrow(
        new RegExp(`formatVersion ${legacy} is unsupported; expected ReplayFileV4`),
      );
      const legacyBin = encodeReplayBinary(replay);
      legacyBin[4] = legacy;
      legacyBin[5] = 0;
      expect(() => decodeReplayBinary(legacyBin)).toThrow(new RegExp(`ReplayFileV${legacy} is unsupported`));
    }
    // Unknown future formats are rejected too (never silently accepted).
    expect(() => decodeReplayJson(JSON.stringify({ ...replay, formatVersion: 5 }))).toThrow(/not a ReplayFileV4/);
    const futureBin = encodeReplayBinary(replay);
    futureBin[4] = 5;
    expect(() => decodeReplayBinary(futureBin)).toThrow(/unsupported format version 5/);
  });

  it('v0.7 ReplayFileV4 round-trips WeaponLevel 1..6, weapon-bound planes, Doctrine Kits, Boss Practice snapshots, Threat Rank & Arcade Pure across JSON + FSHK', () => {
    const snapshot: PracticeBuildSnapshot = {
      weaponId: 'wpn_beam',
      weaponLevel: 6,
      upgradeMask: 0b011_011_001,
      modules: ['sys_tac_salvage_rig', 'sys_focus_knife_edge', 'sys_hull_ram_prow'],
    };
    const spec = coreSpec({
      seed: 7777,
      sectorId: 'sec_5_frostbound_perimeter',
      weapons: ['wpn_beam', null],
      runKind: 'boss_practice',
      startSegmentIndex: 7,
      maxSectorIndex: 4,
      startWeaponLevel: 6,
      practicePhase: 3,
      practiceBossId: 'boss_s5_cryo_carrier',
      threatRank: 4,
      doctrineKits: ['kit_beam_rail', null],
      practiceSnapshot: [snapshot, null],
      initialAutofire: [true, false],
    });
    const { replay, world } = recordRun(spec, { ticks: 135, checkpointEvery: 45 });
    // The rebuilt live world received the snapshot (it wins over the kit) at tick 0 with zero modals.
    expect(world.phase).toBe('Playing');
    expect(world.players[0].weaponId).toBe('wpn_beam');
    expect(world.players[0].weaponLevel).toBe(6);
    expect(world.players[0].upgradeMask).toBe(snapshot.upgradeMask);
    expect(world.players[0].modules).toEqual([...snapshot.modules]);
    expect(world.rules.threatRank).toBe(4);
    expect(world.rules.practicePhase).toBe(3);
    expect(world.boss.active).toBe(true);
    expect(world.boss.bossId).toBe('boss_s5_cryo_carrier');
    expect(replay.draftCommands).toEqual([]);

    // Every WeaponLevel 1..6 survives the codecs (the level is a typed 1..6 literal on the wire).
    for (const level of [1, 2, 3, 4, 5, 6] as const) {
      const leveled = recordRun(coreSpec({ startWeaponLevel: level }), { ticks: 2 }).replay;
      expect(decodeReplayBinary(encodeReplayBinary(leveled)).launchSpec.startWeaponLevel, `FSHK Lv ${level}`).toBe(level);
      expect(decodeReplayJson(encodeReplayJson(leveled)).launchSpec.startWeaponLevel, `JSON Lv ${level}`).toBe(level);
    }

    for (const decoded of [decodeReplayJson(encodeReplayJson(replay)), decodeReplayBinary(encodeReplayBinary(replay))]) {
      expect(decoded).toEqual(replay);
      expect(decoded.formatVersion).toBe(4);
      expect(decoded.launchSpec.weapons).toEqual(['wpn_beam', null]);
      expect(decoded.launchSpec.campaignMode).toBe('core');
      expect(decoded.launchSpec.runKind).toBe('boss_practice');
      expect(decoded.launchSpec.startSegmentIndex).toBe(7);
      expect(decoded.launchSpec.maxSectorIndex).toBe(4);
      expect(decoded.launchSpec.practicePhase).toBe(3);
      expect(decoded.launchSpec.practiceBossId).toBe('boss_s5_cryo_carrier');
      expect(decoded.launchSpec.threatRank).toBe(4);
      expect(decoded.launchSpec.arcadePure).toBe(false);
      expect(decoded.launchSpec.doctrineKits).toEqual(['kit_beam_rail', null]);
      expect(decoded.launchSpec.practiceSnapshot).toEqual([snapshot, null]);
      expect(decoded.launchSpec.initialAutofire).toEqual([true, false]);
      expect(decoded.finalSectorIndex).toBe(4);
      expect(verifyRecorded(decoded)).toMatchObject({ ok: true, mismatchTick: -1 });
    }

    // Arcade Pure round-trips as well (and never opens a Refit Bay).
    const pure = recordRun(coreSpec({ arcadePure: true }), { ticks: 600 }).replay;
    expect(decodeReplayBinary(encodeReplayBinary(pure)).launchSpec.arcadePure).toBe(true);
    expect(pure.draftCommands).toEqual([]);
    expect(verifyRecorded(pure).ok).toBe(true);
  });

  it('LaunchRunSpecV4 carries CampaignSectorId end-to-end for BOTH Core and Classic campaigns (header, codecs, rebuilt world and verification)', () => {
    for (const cfg of [
      { label: 'Core S3', sectorId: 'sec_3_foundry_rail' as CampaignSectorId, campaignMode: 'core', sectorIndex: 2, order: CONTENT_REGISTRY.sectorOrder },
      { label: 'Classic C5', sectorId: 'classic_s5' as CampaignSectorId, campaignMode: 'classic', sectorIndex: 4, order: CONTENT_REGISTRY.classicSectorOrder ?? [] },
    ]) {
      const spec = coreSpec({ seed: 4242, sectorId: cfg.sectorId, weapons: ['wpn_flame', null], maxSectorIndex: cfg.sectorIndex });
      expect(spec.campaignMode, cfg.label).toBe(cfg.campaignMode);
      expect((cfg.order as readonly string[]).indexOf(cfg.sectorId), `${cfg.label} campaign index`).toBe(cfg.sectorIndex);
      expect(spec.maxSectorIndex, cfg.label).toBe(cfg.sectorIndex);
      const { replay, world } = recordRun(spec, { ticks: 300, checkpointEvery: 100 });
      expect(world.timeline.sectorId, cfg.label).toBe(cfg.sectorId);
      expect(world.timeline.sectorIndex, cfg.label).toBe(cfg.sectorIndex);
      expect(world.rules.campaignMode, cfg.label).toBe(cfg.campaignMode);
      expect(replay.finalSectorIndex, cfg.label).toBe(cfg.sectorIndex);

      for (const [codec, decoded] of [
        ['JSON', decodeReplayJson(encodeReplayJson(replay))],
        ['FSHK', decodeReplayBinary(encodeReplayBinary(replay))],
      ] as const) {
        expect(decoded, cfg.label).toEqual(replay);
        expect(decoded.launchSpec.campaignMode, `${cfg.label} ${codec}`).toBe(cfg.campaignMode);
        expect(decoded.launchSpec.startSectorId, `${cfg.label} ${codec}`).toBe(cfg.sectorId);
        const rebuilt = buildWorldFromLaunchSpec(decoded.launchSpec, CONTENT_REGISTRY, decoded.contentHash);
        expect(rebuilt.timeline.sectorId, `${cfg.label} ${codec} rebuilt sector`).toBe(cfg.sectorId);
        expect(rebuilt.timeline.sectorIndex, `${cfg.label} ${codec} rebuilt index`).toBe(cfg.sectorIndex);
        expect(rebuilt.rules.campaignMode, `${cfg.label} ${codec} rebuilt mode`).toBe(cfg.campaignMode);
        expect(verifyRecorded(decoded), `${cfg.label} ${codec}`).toEqual({ ok: true, mismatchTick: -1, expectedHash: replay.finalStateHash, actualHash: replay.finalStateHash });
      }
    }
  });

  it('ordered multi-command same-tick verification applies every command in recorded order BEFORE the tick checkpoint, and rejects bad / out-of-order / trailing commands', () => {
    const spec = coreSpec({ seed: 7777, sectorId: 'sec_5_frostbound_perimeter', weapons: ['wpn_seeker', null] });
    const buildWorld = (): WorldState => buildWorldFromLaunchSpec(spec, CONTENT_REGISTRY, CONTENT_HASH);
    const appliedOrder: string[] = [];
    const applyOrdered = (w: WorldState, cmd: DraftCommand): boolean => {
      appliedOrder.push(`${cmd.atTick}:${cmd.pilot}:${cmd.action}`);
      w.economy.score += cmd.action === 'reroll' ? 1 : 10;
      return true;
    };
    const step = (w: WorldState, p1: number, p2: number): void => stepWorld(w, p1, p2, CONTENT_REGISTRY, { maxSectorIndex: 0 });
    const verifyWith = (file: ReplayFileV4, apply?: (w: WorldState, cmd: DraftCommand) => boolean) =>
      verifyReplay(file, step, buildWorld, apply);

    const recorder = new ReplayRecorder(replayHeaderFromLaunchSpec(spec, CONTENT_HASH));
    const world = buildWorld();
    const cmds: DraftCommand[] = [
      { atTick: 0, pilot: 0, action: 'reroll' },
      { atTick: 0, pilot: 0, action: 'pick_1' },
      { atTick: 0, pilot: 0, action: 'swap_7' },
      { atTick: 2, pilot: 1, action: 'swap_cancel' },
    ];
    for (const c of cmds.slice(0, 3)) {
      recorder.recordDraftCommand(c);
      applyOrdered(world, c);
    }
    recorder.recordCheckpoint(0, computeStateHash(world));
    for (let t = 0; t < 4; t++) {
      if (t === 2) {
        recorder.recordDraftCommand(cmds[3]!);
        applyOrdered(world, cmds[3]!);
      }
      recorder.recordTick(0, 0);
      stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
    }
    const replay = recorder.finalize(computeStateHash(world));

    for (const decoded of [decodeReplayJson(encodeReplayJson(replay)), decodeReplayBinary(encodeReplayBinary(replay))]) {
      expect(decoded.draftCommands).toEqual(cmds);
      appliedOrder.length = 0;
      const verdict = verifyReplay(decoded, step, buildWorld, applyOrdered);
      expect(verdict).toEqual({ ok: true, mismatchTick: -1, expectedHash: replay.finalStateHash, actualHash: replay.finalStateHash });
      expect(appliedOrder).toEqual(['0:0:reroll', '0:0:pick_1', '0:0:swap_7', '2:1:swap_cancel']);
    }

    // A command stamped exactly at the replay length is a legal end-of-replay command and must be consumed.
    const endRecorder = new ReplayRecorder(replayHeaderFromLaunchSpec(spec, CONTENT_HASH));
    const endWorld = buildWorld();
    for (let t = 0; t < 2; t++) {
      endRecorder.recordTick(0, 0);
      stepWorld(endWorld, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
    }
    const endCmd: DraftCommand = { atTick: 2, pilot: 0, action: 'swap_skip' };
    endRecorder.recordDraftCommand(endCmd);
    applyOrdered(endWorld, endCmd);
    appliedOrder.length = 0;
    expect(verifyWith(endRecorder.finalize(computeStateHash(endWorld)), applyOrdered)).toMatchObject({ ok: true, mismatchTick: -1 });
    expect(appliedOrder).toEqual(['2:0:swap_skip']);

    // Invalid pilot, invalid action, negative tick, out-of-order and trailing unapplied commands all fail closed.
    const badPilot = { ...replay, draftCommands: [{ atTick: 0, pilot: 2 as unknown as 0, action: 'pick_0' as const }] };
    expect(verifyWith(badPilot, () => true)).toMatchObject({ ok: false, reason: /invalid command pilot '2' at tick 0/ });

    const badAction = { ...replay, draftCommands: [{ atTick: 0, pilot: 0 as const, action: 'pick_9' as unknown as 'pick_0' }] };
    expect(verifyWith(badAction, () => true)).toMatchObject({ ok: false, reason: /invalid command action 'pick_9' at tick 0/ });

    const negativeTick = { ...replay, draftCommands: [{ atTick: -1, pilot: 0 as const, action: 'pick_0' as const }] };
    expect(verifyWith(negativeTick, () => true)).toMatchObject({ ok: false, reason: /invalid command tick at index 0/ });

    const outOfOrder: ReplayFileV4 = {
      ...replay,
      draftCommands: [
        { atTick: 2, pilot: 0, action: 'pick_0' },
        { atTick: 1, pilot: 0, action: 'pick_1' },
      ],
    };
    expect(verifyWith(outOfOrder, () => true).reason).toMatch(/out-of-order command at tick 1 after tick 2/);

    const beyondLength = { ...replay, draftCommands: [{ atTick: 99, pilot: 0 as const, action: 'pick_0' as const }] };
    expect(verifyWith(beyondLength, () => true).reason).toMatch(/trailing unapplied command at tick 99 beyond replay length 4/);

    // A handler that rejects a command fails the verification at that tick (zero silent drops).
    const rejected = verifyWith(replay, () => false);
    expect(rejected.ok).toBe(false);
    expect(rejected.mismatchTick).toBe(0);
    expect(rejected.reason).toMatch(/rejected draft command 'reroll' \(pilot 0\) at tick 0/);

    // Missing handler for a recorded command is a hard failure too.
    expect(verifyWith(replay).reason).toMatch(/no handler/);

    // Checkpoints must be strictly monotonic and inside the replay length (both at decode and verify time).
    const nonMonotonic: ReplayFileV4 = { ...replay, checkpointHashes: [{ tick: 3, hash: 1 }, { tick: 2, hash: 1 }] };
    expect(() => decodeReplayJson(JSON.stringify(nonMonotonic))).toThrow(/not a ReplayFileV4/);
    expect(verifyWith(nonMonotonic, () => true).reason).toMatch(/checkpoint ticks must be strictly monotonic/);
    const outOfRange: ReplayFileV4 = { ...replay, checkpointHashes: [{ tick: 5, hash: 1 }] };
    expect(verifyWith(outOfRange, () => true).reason).toMatch(/checkpoint ticks must be strictly monotonic/);

    // The input stream must be a paired u16 sequence.
    const oddInputs: ReplayFileV4 = { ...replay, inputs: [...replay.inputs, 1] };
    expect(verifyWith(oddInputs, () => true).reason).toMatch(/not a paired u16 mask sequence/);
    const wideMask: ReplayFileV4 = { ...replay, inputs: [...replay.inputs.slice(0, -1), 0x1_0000] };
    expect(verifyWith(wideMask, () => true).reason).toMatch(/not a paired u16 mask sequence/);
    expect(() => decodeReplayJson(JSON.stringify(wideMask))).toThrow(/not a ReplayFileV4/);
    expect(() => encodeReplayBinary(wideMask)).toThrow(/paired u16 stream/);
  });

  it('P0-1: Boss Practice replay preserves startSegmentIndex=7 and practicePhase=3 across JSON + FSHK and rebuilds straight into Phase 3', () => {
    const spec = coreSpec({
      seed: 4242,
      runKind: 'boss_practice',
      startSegmentIndex: 7,
      maxSectorIndex: 0,
      startWeaponLevel: 4,
      practicePhase: 3,
      practiceBossId: 'boss_s1_colossus',
      weapons: ['wpn_spread', null],
    });
    const { replay, world: liveWorld } = recordRun(spec, { ticks: 135 });
    expect(liveWorld.timeline.segmentIndex).toBe(7);
    expect(liveWorld.timeline.isBossSegment).toBe(true);
    expect(liveWorld.players[0].weaponLevel).toBe(4);
    expect(liveWorld.boss.active).toBe(true);
    expect(liveWorld.boss.bossId).toBe('boss_s1_colossus');
    expect(liveWorld.boss.phaseIndex).toBe(2);
    const bossDef = CONTENT_REGISTRY.bosses.boss_s1_colossus;
    const stageBps = CONTENT_REGISTRY.sectors.sec_1_emerald_foothills.bossHpMultBps ?? 10_000;
    const hpScaleBps = scaleBps(scaleBps(10_000, CONTENT_REGISTRY.threatRanks[0].bossHpBps), stageBps);
    const thresholdBps = bossDef.phases[2]!.hpThresholdBps;
    expect(liveWorld.boss.coreHpSub).toBe(
      bossDef.parts.filter((p) => p.role === 'core').reduce((s, p) => s + scaleBps(scaleBps(p.maxHpSub, hpScaleBps), thresholdBps), 0),
    );
    // Must not spawn skipped Phase-2 recovery Red Blimp when starting directly in Phase 3.
    expect(liveWorld.pools.enemies.some((e) => e.active && e.enemyId === 'enemy_red_blimp')).toBe(false);

    for (const [codec, decoded] of [
      ['JSON', decodeReplayJson(encodeReplayJson(replay))],
      ['FSHK', decodeReplayBinary(encodeReplayBinary(replay))],
    ] as const) {
      expect(decoded, codec).toEqual(replay);
      const rebuilt = buildWorldFromLaunchSpec(decoded.launchSpec, CONTENT_REGISTRY, decoded.contentHash);
      expect(rebuilt.timeline.segmentIndex, `${codec} startSegmentIndex`).toBe(7);
      expect(rebuilt.timeline.isBossSegment, `${codec} isBossSegment`).toBe(true);
      expect(rebuilt.rules.practicePhase, `${codec} practicePhase`).toBe(3);
      for (let t = 0; t < 135; t++) stepWorld(rebuilt, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: decoded.finalSectorIndex });
      expect(rebuilt.boss.active, `${codec} boss active`).toBe(true);
      expect(rebuilt.boss.phaseIndex, `${codec} boss phaseIndex`).toBe(2);
      expect(verifyRecorded(decoded), `${codec} verifyReplay`).toEqual({ ok: true, mismatchTick: -1, expectedHash: replay.finalStateHash, actualHash: replay.finalStateHash });
    }
  });

  it('records a real S1 post-boss Refit Bay: draft commands round-trip, consume in order and rebuild the identical Overhaul + Module build', { timeout: 120_000 }, () => {
    // S1 alone is final (no bay); S1 -> S2 mounts S1's combined post-boss Refit Bay before S2 resumes.
    const spec = coreSpec({ seed: 20260301, weapons: ['wpn_spread', null], maxSectorIndex: 1, startWeaponLevel: 3 });
    const { replay, world, draftCommands } = recordRun(spec, { ticks: 30_000, checkpointEvery: 300, bot: 'mastered' });
    expect(world.phase).toBe('Victory');
    expect(draftCommands.length).toBeGreaterThanOrEqual(2);
    expect(draftCommands[0]).toMatchObject({ pilot: 0, action: 'pick_0' });
    expect(replay.draftCommands).toEqual(draftCommands);
    expect(world.players[0].upgradeMask).not.toBe(0);
    expect(world.players[0].modules.length).toBeGreaterThanOrEqual(1);
    expect(replay.inputs).toHaveLength(2 * world.tick);
    for (const cp of replay.checkpointHashes) expect(cp.tick).toBeLessThanOrEqual(world.tick);

    const fromJson = decodeReplayJson(encodeReplayJson(replay));
    const fromBinary = decodeReplayBinary(encodeReplayBinary(replay));
    expect(fromJson.draftCommands).toEqual(draftCommands);
    expect(fromBinary.draftCommands).toEqual(draftCommands);
    for (const decoded of [fromJson, fromBinary]) {
      const verdict = verifyRecorded(decoded);
      expect(verdict, 'S1 Refit Bay replay verifies').toEqual({ ok: true, mismatchTick: -1, expectedHash: replay.finalStateHash, actualHash: replay.finalStateHash });
    }
    // Tampering with a recorded pick (swap the Overhaul for a different card) breaks the hash chain.
    const swapped: ReplayFileV4 = {
      ...fromBinary,
      draftCommands: fromBinary.draftCommands.map((cmd, i) => (i === 0 ? { ...cmd, action: 'pick_1' as const } : cmd)),
    };
    expect(verifyRecorded(swapped).ok).toBe(false);
  });

  it('FSHK bounds-checks the tick count BEFORE allocating and rejects truncated / corrupt containers', () => {
    const replay = recordRun(coreSpec(), { ticks: 12, checkpointEvery: 6 }).replay;
    const bytes = encodeReplayBinary(replay);
    const ticksAt = tickCountOffset(replay);
    expect(bytes[ticksAt]).toBe(12);
    expect(bytes[ticksAt + 1]).toBe(0);

    // Hostile length prefix: the ceiling rejects before any array is sized (432_000 ticks = 2 h at 60 Hz).
    const hostile = bytes.slice();
    hostile[ticksAt] = 0xff;
    hostile[ticksAt + 1] = 0xff;
    hostile[ticksAt + 2] = 0xff;
    hostile[ticksAt + 3] = 0xff;
    expect(() => decodeReplayBinary(hostile)).toThrow(new RegExp(`exceeds the ${MAX_REPLAY_TICKS} tick ceiling`));
    expect(MAX_REPLAY_TICKS).toBe(432_000);

    // Just under the ceiling but far past the real payload: the truncation guard fires instead.
    const inflated = bytes.slice();
    inflated[ticksAt] = 0xa0;
    inflated[ticksAt + 1] = 0x86;
    inflated[ticksAt + 2] = 0x01;
    inflated[ticksAt + 3] = 0x00; // 100_000 ticks
    expect(() => decodeReplayBinary(inflated)).toThrow(/FSHK: truncated replay/);

    // Truncated payloads, bad magic and bad schema are all rejected.
    expect(() => decodeReplayBinary(bytes.subarray(0, bytes.length - 1))).toThrow(/FSHK: truncated replay/);
    const badMagic = bytes.slice();
    badMagic[0] = 0x58;
    expect(() => decodeReplayBinary(badMagic)).toThrow(/FSHK: bad magic/);
    const badSchema = bytes.slice();
    badSchema[6] = 5;
    expect(() => decodeReplayBinary(badSchema)).toThrow(/FSHK: unsupported sim schema 5/);

    // Tail layout of a 1-tick / 0-checkpoint / 1-command container: [atTick u32][pilot u8][action u8][cpCount u32][finalHash u32].
    const cmdReplay: ReplayFileV4 = {
      ...recordRun(coreSpec(), { ticks: 1 }).replay,
      draftCommands: [{ atTick: 0, pilot: 0, action: 'pick_0' }],
    };
    const cmdBytes = encodeReplayBinary(cmdReplay);
    const pilotAt = cmdBytes.length - 10;
    expect(cmdBytes[pilotAt]).toBe(0);
    expect(cmdBytes[pilotAt + 1]).toBe(0); // 'pick_0' wire code
    const badPilotBytes = cmdBytes.slice();
    badPilotBytes[pilotAt] = 2;
    expect(() => decodeReplayBinary(badPilotBytes)).toThrow(/FSHK: invalid pilot 2 at command 0/);
    const badActionBytes = cmdBytes.slice();
    badActionBytes[pilotAt + 1] = 99;
    expect(() => decodeReplayBinary(badActionBytes)).toThrow(/FSHK: unknown draft action at command 0/);
  });

  it('both encoders refuse any value its wire field cannot carry exactly, and accept each field at its maximum', () => {
    const base = recordRun(coreSpec(), { ticks: 4 }).replay;
    const snapshot: PracticeBuildSnapshot = { weaponId: 'wpn_spread', weaponLevel: 3, upgradeMask: 0b1, modules: [] };
    const withSpec = (patch: Partial<LaunchRunSpecV4>): ReplayFileV4 => ({ ...base, launchSpec: { ...base.launchSpec, ...patch } });
    const withSnapshot = (patch: Partial<PracticeBuildSnapshot>): ReplayFileV4 => withSpec({ practiceSnapshot: [{ ...snapshot, ...patch }, null] });
    const u32 = 0xffff_ffff;
    const cases: readonly [string, number, (v: number) => ReplayFileV4][] = [
      ['contentHash', u32, (v) => ({ ...base, contentHash: v })],
      ['finalStateHash', u32, (v) => ({ ...base, finalStateHash: v })],
      ['finalSectorIndex', u32, (v) => ({ ...base, finalSectorIndex: v })],
      ['seed', u32, (v) => ({ ...withSpec({ seed: v }), runSeed: v })],
      ['startSegmentIndex', u32, (v) => withSpec({ startSegmentIndex: v })],
      ['maxSectorIndex', u32, (v) => withSpec({ maxSectorIndex: v })],
      ['threatRank', 0xff, (v) => withSpec({ threatRank: v })],
      ['snapshot upgradeMask', 0xffff, (v) => withSnapshot({ upgradeMask: v })],
      ['input mask', 0xffff, (v) => ({ ...base, inputs: [v, 0] })],
      ['checkpoint hash', u32, (v) => ({ ...base, checkpointHashes: [{ tick: 0, hash: v }] })],
      ['command tick', u32, (v) => ({ ...base, draftCommands: [{ atTick: v, pilot: 0, action: 'pick_0' }] })],
    ];
    for (const [label, max, build] of cases) {
      const file = build(max);
      expect(decodeReplayBinary(encodeReplayBinary(file)), `${label} max`).toEqual(decodeReplayJson(encodeReplayJson(file)));
      for (const bad of [max + 1, -1, 0.5, Number.NaN]) {
        expect(() => encodeReplayBinary(build(bad)), `${label} FSHK ${bad}`).toThrow(/FSHK/);
        expect(() => encodeReplayJson(build(bad)), `${label} JSON ${bad}`).toThrow(/not a ReplayFileV4/);
      }
    }
    // A lone surrogate has no UTF-8 encoding; a full pair does.
    expect(() => encodeReplayBinary(withSnapshot({ modules: ['\ud800' as never] }))).toThrow(/FSHK/);
    const astral = withSnapshot({ modules: ['\u{1F988}' as never] });
    expect(decodeReplayBinary(encodeReplayBinary(astral)).launchSpec.practiceSnapshot[0]!.modules).toEqual(['\u{1F988}']);
  });

  it('FSHK rejects tag bytes above 1 and every non-canonical UTF-8 sequence', () => {
    const base = recordRun(coreSpec(), { ticks: 1 }).replay;
    const flip = (patch: Partial<LaunchRunSpecV4>): { bytes: Uint8Array; at: number } => {
      const bytes = encodeReplayBinary({ ...base, launchSpec: { ...base.launchSpec, ...patch } });
      return { bytes, at: firstDiffIndex(encodeReplayBinary(base), bytes) };
    };
    const boolean = flip({ initialAutofire: [!base.launchSpec.initialAutofire[0], base.launchSpec.initialAutofire[1]] });
    boolean.bytes[boolean.at] = 2;
    expect(() => decodeReplayBinary(boolean.bytes)).toThrow(/FSHK: invalid boolean byte 2/);
    const nullable = flip({ doctrineKits: ['kit_spread_flak', null] });
    nullable.bytes[nullable.at] = 2;
    expect(() => decodeReplayBinary(nullable.bytes)).toThrow(/FSHK: invalid nullable tag 2/);

    // 'kit_spread_flak' overwritten in place: overlong 2 / 3 / 4-byte forms, an encoded surrogate, and past U+10FFFF.
    const text = flip({ doctrineKits: ['kit_spread_flak', null] }).bytes;
    const kitAt = text.findIndex((_, i) => String.fromCharCode(...text.subarray(i, i + 15)) === 'kit_spread_flak');
    expect(kitAt).toBeGreaterThan(0);
    for (const seq of [[0xc1, 0xa1], [0xe0, 0x80, 0xaf], [0xf0, 0x80, 0x80, 0xaf], [0xed, 0xa0, 0x80], [0xf4, 0x90, 0x80, 0x80]]) {
      const bytes = text.slice();
      bytes.set(seq, kitAt);
      expect(() => decodeReplayBinary(bytes), seq.map((b) => b.toString(16)).join(' ')).toThrow(/FSHK/);
    }
  });

  it('deep-copies every snapshot the recorder hands out (launch spec, commands, checkpoints, inputs): caller mutation never leaks into a finished replay', () => {
    const spec = coreSpec({
      seed: 99,
      sectorId: 'sec_4_scorched_dune',
      weapons: ['wpn_spread', null],
      doctrineKits: ['kit_spread_flak', null],
      practiceSnapshot: [{ weaponId: 'wpn_spread', weaponLevel: 3, upgradeMask: 0b1, modules: ['sys_focus_knife_edge'] }, null],
      initialAutofire: [false, true],
    });
    const frozen = JSON.parse(JSON.stringify(spec)) as LaunchRunSpecV4;
    const recorder = new ReplayRecorder(replayHeaderFromLaunchSpec(spec, CONTENT_HASH));
    const header = replayHeaderFromLaunchSpec(spec, CONTENT_HASH);

    // Mutate the caller-owned spec AFTER handing it to the recorder / header builder.
    (spec.weapons as unknown as string[])[0] = 'wpn_beam';
    (spec.doctrineKits as unknown as (string | null)[])[0] = 'kit_beam_rail';
    (spec.practiceSnapshot[0] as unknown as { modules: string[] }).modules.push('sys_hull_heavy_plating');
    (spec.initialAutofire as unknown as boolean[])[0] = true;
    expect(spec.weapons[0]).toBe('wpn_beam');
    expect(header.launchSpec).toEqual(frozen);

    const cmd: DraftCommand = { atTick: 0, pilot: 0, action: 'pick_0' };
    recorder.recordDraftCommand(cmd);
    (cmd as { action: string }).action = 'swap_skip';
    recorder.recordCheckpoint(0, 7);
    recorder.recordTick(0xffff, 1);
    const replay = recorder.finalize(11);

    expect(replay.launchSpec).toEqual(frozen);
    expect(replay.draftCommands).toEqual([{ atTick: 0, pilot: 0, action: 'pick_0' }]);
    expect(replay.checkpointHashes).toEqual([{ tick: 0, hash: 7 }]);
    expect(replay.inputs).toEqual([0xffff, 1]);
    expect(replay.finalStateHash).toBe(11);

    // Mutating a finished replay never reaches the recorder's private state nor a sibling finalization.
    (replay.inputs as number[]).push(9);
    (replay.launchSpec.weapons as unknown as string[])[0] = 'wpn_flamer';
    (replay.draftCommands[0] as { action: string }).action = 'reroll';
    (replay.checkpointHashes[0] as { hash: number }).hash = 0;
    const again = recorder.finalize(11);
    expect(again.launchSpec).toEqual(frozen);
    expect(again.draftCommands).toEqual([{ atTick: 0, pilot: 0, action: 'pick_0' }]);
    expect(again.checkpointHashes).toEqual([{ tick: 0, hash: 7 }]);
    expect(again.inputs).toEqual([0xffff, 1]);
    expect(again.inputs).not.toBe(replay.inputs);
    expect(again.launchSpec).not.toBe(replay.launchSpec);
    expect(again.launchSpec.weapons).not.toBe(replay.launchSpec.weapons);
    expect(again.draftCommands[0]).not.toBe(replay.draftCommands[0]);
    expect(again.checkpointHashes[0]).not.toBe(replay.checkpointHashes[0]);

    // Decoders hand out copies too: mutating a decoded file never changes what the wire bytes decode to.
    const decoded = decodeReplayBinary(encodeReplayBinary(again));
    (decoded.launchSpec.weapons as unknown as string[])[0] = 'wpn_flamer';
    (decoded.inputs as number[]).push(0);
    expect(decodeReplayBinary(encodeReplayBinary(again)).launchSpec.weapons).toEqual(frozen.weapons);
  });

  it('co-op launch pairs round-trip with both pilots and the reader refuses a coop header without a P2 weapon', () => {
    const spec = coreSpec({ seed: 5, weapons: ['wpn_spread', 'wpn_beam'], mode: 'coop' });
    const { replay, world } = recordRun(spec, { ticks: 30, checkpointEvery: 10 });
    expect(world.mode).toBe('coop');
    expect(world.players[1].active).toBe(true);
    expect(world.players[1].weaponId).toBe('wpn_beam');
    const decoded = decodeReplayBinary(encodeReplayBinary(replay));
    expect(decoded.launchSpec.mode).toBe('coop');
    expect(decoded.launchSpec.weapons).toEqual(['wpn_spread', 'wpn_beam']);
    expect(verifyRecorded(decoded).ok).toBe(true);

    // Hand-encode a coop header with a null P2 weapon: the reader refuses it.
    const solo = recordRun(coreSpec({ seed: 5 }), { ticks: 1 }).replay;
    const soloBytes = encodeReplayBinary(solo);
    // The mode byte opens the launch spec right after the 16-byte fixed header (magic 4 + format 2 + schema 2 + hash 4 + seed 4).
    expect(soloBytes[16]).toBe(0);
    const fakeCoop = soloBytes.slice();
    fakeCoop[16] = 1;
    expect(() => decodeReplayBinary(fakeCoop)).toThrow(/FSHK: coop launch without a P2 weapon/);
  });

  it('Schema-10 round-trip: live-moving wpn_seeker (podTrail) and catching wpn_chakram (returnPhase / Kinetic Tempo) verify bit-identically across JSON + FSHK', () => {
    // 1. Live-moving wpn_seeker (VX-5 Volt Wasp): weave + focus-lock to exercise podTrail ring buffer.
    const waspSpec = coreSpec({ seed: 10_051, weapons: ['wpn_seeker', null], startWeaponLevel: 3 });
    const waspWorld = buildWorldFromLaunchSpec(waspSpec, CONTENT_REGISTRY, CONTENT_HASH);
    const waspRec = new ReplayRecorder(replayHeaderFromLaunchSpec(waspSpec, CONTENT_HASH));
    for (let t = 0; t < 240 && waspWorld.phase === 'Playing'; t++) {
      if (t % 60 === 0) waspRec.recordCheckpoint(waspWorld.tick, computeStateHash(waspWorld));
      const dir = ((t >> 4) & 1) === 0 ? INPUT_BIT.RIGHT | INPUT_BIT.UP : INPUT_BIT.LEFT | INPUT_BIT.DOWN;
      const focus = t >= 120 && t < 160 ? INPUT_BIT.FOCUS : 0;
      const mask = INPUT_BIT.FIRE | dir | focus;
      waspRec.recordTick(mask, 0);
      stepWorld(waspWorld, mask, 0, CONTENT_REGISTRY, { maxSectorIndex: waspSpec.maxSectorIndex });
    }
    const waspReplay = waspRec.finalize(computeStateHash(waspWorld));
    expect(waspReplay.finalStateHash, 'frozen wpn_seeker (podTrail) finalStateHash').toBe(0xeae6c815);
    const waspP1 = waspWorld.players[0];
    expect(waspP1.podTrailHead).toBeGreaterThan(0);
    expect(new Set(waspP1.podTrailX).size).toBeGreaterThan(1);
    expect(new Set(waspP1.podTrailY).size).toBeGreaterThan(1);
    for (const decoded of [decodeReplayJson(encodeReplayJson(waspReplay)), decodeReplayBinary(encodeReplayBinary(waspReplay))]) {
      expect(decoded).toEqual(waspReplay);
      expect(verifyRecorded(decoded)).toEqual({
        ok: true,
        mismatchTick: -1,
        expectedHash: waspReplay.finalStateHash,
        actualHash: waspReplay.finalStateHash,
      });
    }

    // 2. Live-catching wpn_chakram (KX-6 Cobalt Glaive): fight S1 enemies so returning discs score hits & raise Kinetic Tempo.
    const glaiveSpec = coreSpec({ seed: 10_061, weapons: ['wpn_chakram', null], startWeaponLevel: 3 });
    const glaiveWorld = buildWorldFromLaunchSpec(glaiveSpec, CONTENT_REGISTRY, CONTENT_HASH);
    const glaiveRec = new ReplayRecorder(replayHeaderFromLaunchSpec(glaiveSpec, CONTENT_HASH));
    let sawReturningDisc = false;
    let peakKineticTempo = 0;
    for (let t = 0; t < 480 && glaiveWorld.phase === 'Playing'; t++) {
      if (t % 60 === 0) glaiveRec.recordCheckpoint(glaiveWorld.tick, computeStateHash(glaiveWorld));
      const mask = campaignBotInput('baseline', glaiveWorld, 0);
      glaiveRec.recordTick(mask, 0);
      stepWorld(glaiveWorld, mask, 0, CONTENT_REGISTRY, { maxSectorIndex: glaiveSpec.maxSectorIndex });
      for (const s of glaiveWorld.pools.playerShots) {
        if (s.active && s.weaponId === 'wpn_chakram' && s.returnPhase > 0) sawReturningDisc = true;
      }
      const tempo = glaiveWorld.players[0].overhaulRegs[2] ?? 0;
      if (tempo > peakKineticTempo) {
        peakKineticTempo = tempo;
      }
    }
    const glaiveReplay = glaiveRec.finalize(computeStateHash(glaiveWorld));
    expect(glaiveReplay.finalStateHash, 'frozen wpn_chakram (returnPhase / Kinetic Tempo) finalStateHash').toBe(0xd58bbfaf);
    expect(sawReturningDisc, 'wpn_chakram exercised returnPhase > 0').toBe(true);
    expect(peakKineticTempo, 'wpn_chakram caught returning discs for Kinetic Tempo').toBeGreaterThan(0);
    for (const decoded of [decodeReplayJson(encodeReplayJson(glaiveReplay)), decodeReplayBinary(encodeReplayBinary(glaiveReplay))]) {
      expect(decoded).toEqual(glaiveReplay);
      expect(verifyRecorded(decoded)).toEqual({
        ok: true,
        mismatchTick: -1,
        expectedHash: glaiveReplay.finalStateHash,
        actualHash: glaiveReplay.finalStateHash,
      });
    }
  });
});

describe('verifyReplay hardening', () => {
  type Step = (world: WorldState, p1: number, p2: number) => void;
  const liveStep: Step = (world, p1, p2) => stepWorld(world, p1, p2, CONTENT_REGISTRY, { maxSectorIndex: 0 });

  /** Records `ticks` idle ticks driven by `step`, whatever phase it leaves the world in. */
  function recordWith(step: Step, ticks: number): ReplayFileV4 {
    const spec = coreSpec();
    const world = buildWorldFromLaunchSpec(spec, CONTENT_REGISTRY, CONTENT_HASH);
    const recorder = new ReplayRecorder(replayHeaderFromLaunchSpec(spec, CONTENT_HASH));
    for (let t = 0; t < ticks; t++) {
      recorder.recordTick(0, 0);
      step(world, 0, 0);
    }
    return recorder.finalize(computeStateHash(world));
  }

  function verifyWith(replay: ReplayFileV4, step: Step) {
    return verifyReplay(
      replay,
      step,
      (file) => buildWorldFromLaunchSpec(file.launchSpec, CONTENT_REGISTRY, file.contentHash),
      (world, cmd) => applyDraftCommandToWorld(world, cmd, CONTENT_REGISTRY),
      CONTENT_REGISTRY.contentHash,
    );
  }

  it('rejects unknown launch ids, inherited names included, with a reason instead of throwing', () => {
    const replay = recordShortReplay();
    const spec = replay.launchSpec;
    const forged: readonly [string, Partial<Record<keyof LaunchRunSpecV4, unknown>>][] = [
      ['unknown weapon', { weapons: ['wpn_missing', null] }],
      ['inherited weapon name', { weapons: ['toString', null] }],
      ['inherited sector name', { startSectorId: 'constructor' }],
      ['unknown sector', { startSectorId: 'sec_99_nowhere' }],
      ['unknown practice boss', { runKind: 'boss_practice', practiceBossId: 'boss_missing' }],
      ['inherited practice boss name', { runKind: 'boss_practice', practiceBossId: 'hasOwnProperty' }],
    ];
    for (const [label, patch] of forged) {
      const result = verifyRecorded({ ...replay, launchSpec: { ...spec, ...patch } as LaunchRunSpecV4 });
      expect(result, label).toMatchObject({ ok: false, mismatchTick: 0 });
      expect(result.reason, label).toMatch(/\S/);
    }
  });

  it('Arcade Pure flies the bare airframe: a practice snapshot in the spec is never installed', () => {
    const snapshot: PracticeBuildSnapshot = { weaponId: 'wpn_spread', weaponLevel: 6, upgradeMask: 0b11, modules: ['sys_focus_knife_edge'] };
    const opts = { runKind: 'boss_practice', practiceBossId: 'boss_s1_colossus', startWeaponLevel: 3 } as const;
    const spec = { ...coreSpec(opts), practiceSnapshot: [snapshot, null] } as LaunchRunSpecV4;
    const normal = buildWorldFromLaunchSpec(spec, CONTENT_REGISTRY, CONTENT_HASH).players[0];
    expect([normal.weaponLevel, normal.upgradeMask, normal.modules]).toEqual([6, 0b11, ['sys_focus_knife_edge']]);
    const pure = buildWorldFromLaunchSpec({ ...spec, arcadePure: true }, CONTENT_REGISTRY, CONTENT_HASH).players[0];
    expect([pure.weaponLevel, pure.upgradeMask, pure.modules]).toEqual([3, 0, []]);
  });

  it('fails on input recorded past a paused phase, but accepts a recording that ends inside an offer', () => {
    const intoOffer: Step = (world, p1, p2) => {
      liveStep(world, p1, p2);
      if (world.tick === 4) world.phase = 'RefitOffer';
    };
    expect(verifyWith(recordWith(intoOffer, 4), intoOffer).ok).toBe(true);

    const replay = recordWith(intoOffer, 4);
    const surplus = verifyWith({ ...replay, inputs: [...replay.inputs, 0, 0] }, intoOffer);
    expect(surplus).toMatchObject({ ok: false, mismatchTick: 4 });
    expect(surplus.reason).toContain("paused in 'RefitOffer'");
  });

  it('keeps consuming input through hit-stop, one world tick per input tick', () => {
    const withHitStop: Step = (world, p1, p2) => {
      if (world.tick === 3) world.hitStopTicks = 4;
      liveStep(world, p1, p2);
    };
    expect(verifyWith(recordWith(withHitStop, 12), withHitStop).ok).toBe(true);
  });

  it('fails when the step function does not advance exactly one tick per input', () => {
    const replay = recordWith(liveStep, 6);
    const doubleStep: Step = (world, p1, p2) => {
      liveStep(world, p1, p2);
      if (world.tick === 3) liveStep(world, p1, p2);
    };
    const result = verifyWith(replay, doubleStep);
    expect(result).toMatchObject({ ok: false, mismatchTick: 2 });
    expect(result.reason).toContain('out of step');
  });

  it('a draft command stamped for another tick is refused with zero mutation', () => {
    const world = buildWorldFromLaunchSpec(coreSpec(), CONTENT_REGISTRY, CONTENT_HASH);
    for (let t = 0; t < 5; t++) liveStep(world, 0, 0);
    expect(openSectorRefitOffer(world, CONTENT_REGISTRY, 0)).toBe(true);
    const before = computeStateHash(world);
    for (const atTick of [world.tick - 1, world.tick + 1, 0]) {
      expect(applyDraftCommandToWorld(world, { atTick, pilot: 0, action: 'pick_0' }, CONTENT_REGISTRY), `atTick ${atTick}`).toBe(false);
      expect(computeStateHash(world), `atTick ${atTick}`).toBe(before);
    }
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action: 'pick_0' }, CONTENT_REGISTRY)).toBe(true);
  });

  it('a sparse array never passes validation: a hole is not a valid entry', () => {
    const replay = recordShortReplay(3);
    // eslint-disable-next-line no-sparse-arrays
    const inputs = [1, , 3, 0, 0, 0] as unknown as number[];
    expect(verifyRecorded({ ...replay, inputs })).toMatchObject({ ok: false, mismatchTick: 0 });
    expect(() => encodeReplayJson({ ...replay, inputs })).toThrow();
    // eslint-disable-next-line no-sparse-arrays
    const modules = ['sys_focus_knife_edge', , 'sys_tac_gold_rush'] as unknown as PracticeBuildSnapshot['modules'];
    const practiceSnapshot = [{ weaponId: 'wpn_spread', weaponLevel: 3, upgradeMask: 0, modules }, null];
    const launchSpec = { ...replay.launchSpec, practiceSnapshot } as unknown as LaunchRunSpecV4;
    expect(verifyRecorded({ ...replay, launchSpec })).toMatchObject({ ok: false, mismatchTick: 0 });
  });

  it('the recorder reports the cap: past MAX_REPLAY_TICKS it stops recording and flags the replay as truncated', () => {
    const recorder = new ReplayRecorder(replayHeaderFromLaunchSpec(coreSpec(), CONTENT_HASH));
    for (let t = 0; t < MAX_REPLAY_TICKS; t++) recorder.recordTick(1, 0);
    expect([recorder.tickCount, recorder.truncated]).toEqual([MAX_REPLAY_TICKS, false]);
    recorder.recordTick(1, 0);
    recorder.recordCheckpoint(MAX_REPLAY_TICKS + 1, 7);
    recorder.recordDraftCommand({ atTick: MAX_REPLAY_TICKS + 1, pilot: 0, action: 'pick_0' });
    expect([recorder.tickCount, recorder.truncated]).toEqual([MAX_REPLAY_TICKS, true]);
    const replay = recorder.finalize(0);
    expect([replay.checkpointHashes, replay.draftCommands]).toEqual([[], []]);
  });
});
