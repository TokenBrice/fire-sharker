/**
 * Replay container (v3), recorder, JSON + binary codecs and verifier.
 * The `FSHK` binary container is hand-rolled (no TextEncoder/TextDecoder): fixed
 * little-endian header fields, length-prefixed UTF-8 strings, uint16 input pairs.
 * Formats v1 (`ReplayFileV1`) and v2 (`ReplayFileV2`) are explicitly rejected by
 * both JSON and binary decoders.
 */
import { MIRROR_NODES, MIRROR_NODE_ORDER, createDefaultMirrorRanks } from '@content/mirror';
import type { LaunchRunSpec, RetrofitCommand, RetrofitCommandAction, RunMode } from '@content/saveTypes';
import type {
  BlueprintId,
  BossId,
  ContentRegistry,
  ContractId,
  DraftKind,
  MirrorNodeId,
  ResolvedPilotLoadout,
  RunRules,
  SectorId,
  SortieKind,
  WeaponLevel,
} from '@content/types';
import { SIM_SCHEMA_VERSION } from '@sim/constants';
import { clampInt, divTrunc, maxInt } from '@sim/math/fixed';
import { computeStateHash, createWorldState, type WorldState } from './state/world';
import { initSectorTimeline } from './systems/timeline';

export interface ReplayCheckpoint {
  readonly tick: number;
  readonly hash: number;
}

export interface ReplayFileV3 {
  readonly formatVersion: 3;
  readonly simSchemaVersion: number;
  readonly contentHash: number;
  /** uint32 (normalized with `>>> 0` by the recorder). */
  readonly runSeed: number;
  readonly mode: RunMode;
  readonly sectorStart: SectorId;
  readonly finalSectorIndex: number;
  readonly startSegmentIndex: number;
  readonly practicePhase: 1 | 2 | 3;
  readonly startWeaponLevel: WeaponLevel;
  readonly rules: RunRules;
  readonly initialAutofire: readonly [boolean, boolean];
  /** Shared Squadron draft reroll token count frozen at sortie launch (D6). */
  readonly initialRerolls: number;
  /** Frozen v0.4 Mirror of Night node ranks at sortie launch. */
  readonly mirrorRanks: Readonly<Record<MirrorNodeId, number>>;
  /**
   * Hangar blueprints already owned at recording time (preserved for legacy compatibility
   * until Wave 3 retires V2 blueprints).
   */
  readonly alreadyUnlockedBlueprints: readonly BlueprintId[];
  /**
   * Campaign bosses already cleared prior to recording time.
   */
  readonly alreadyClearedBossIds?: readonly BossId[];
  readonly loadouts: readonly [ResolvedPilotLoadout, ResolvedPilotLoadout | null];
  /** Flat uint16 stream: `inputs[2 * tick]` = P1 mask, `inputs[2 * tick + 1]` = P2 mask. */
  readonly inputs: readonly number[];
  readonly retrofitCommands: readonly RetrofitCommand[];
  readonly checkpointHashes: readonly ReplayCheckpoint[];
  readonly finalStateHash: number;
}

export type ReplayHeader = Omit<
  ReplayFileV3,
  | 'formatVersion'
  | 'inputs'
  | 'retrofitCommands'
  | 'checkpointHashes'
  | 'finalStateHash'
  | 'mirrorRanks'
  | 'alreadyUnlockedBlueprints'
  | 'alreadyClearedBossIds'
> & {
  readonly mirrorRanks?: Readonly<Record<MirrorNodeId, number>>;
  readonly alreadyUnlockedBlueprints?: readonly BlueprintId[];
  readonly alreadyClearedBossIds?: readonly BossId[];
};

function normalizeMirrorRanks(raw: Readonly<Partial<Record<MirrorNodeId, number>>> | undefined): Record<MirrorNodeId, number> {
  const out = createDefaultMirrorRanks();
  if (raw === undefined) return out;
  for (const id of MIRROR_NODE_ORDER) {
    const v = raw[id];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      const floored = v - (v % 1);
      out[id] = clampInt(floored, 0, MIRROR_NODES[id].maxRank);
    }
  }
  return out;
}

function normalizeRules(rules: RunRules): RunRules {
  return {
    ...rules,
    mirrorDisabled: rules.mirrorDisabled ?? false,
    initialDraftQueue: rules.initialDraftQueue !== undefined ? [...rules.initialDraftQueue] : [],
  };
}

export class ReplayRecorder {
  private readonly header: Omit<ReplayHeader, 'mirrorRanks' | 'alreadyUnlockedBlueprints' | 'alreadyClearedBossIds'> & {
    readonly mirrorRanks: Readonly<Record<MirrorNodeId, number>>;
    readonly alreadyUnlockedBlueprints: readonly BlueprintId[];
    readonly alreadyClearedBossIds: readonly BossId[];
  };
  private readonly inputs: number[] = [];
  private readonly retrofitCommands: RetrofitCommand[] = [];
  private readonly checkpointHashes: ReplayCheckpoint[] = [];

  constructor(header: ReplayHeader) {
    this.header = {
      ...header,
      runSeed: header.runSeed >>> 0,
      rules: normalizeRules(header.rules),
      mirrorRanks: normalizeMirrorRanks(header.mirrorRanks),
      alreadyUnlockedBlueprints: [...(header.alreadyUnlockedBlueprints ?? [])],
      alreadyClearedBossIds: [...(header.alreadyClearedBossIds ?? [])],
    };
  }

  get tickCount(): number {
    return divTrunc(this.inputs.length, 2);
  }

  recordTick(p1Mask: number, p2Mask: number): void {
    this.inputs.push(p1Mask & 0xffff, p2Mask & 0xffff);
  }

  recordRetrofitCommand(cmd: RetrofitCommand): void {
    this.retrofitCommands.push(cmd);
  }

  recordCheckpoint(tick: number, hash: number): void {
    this.checkpointHashes.push({ tick, hash });
  }

  finalize(finalStateHash: number): ReplayFileV3 {
    return {
      formatVersion: 3,
      simSchemaVersion: this.header.simSchemaVersion,
      contentHash: this.header.contentHash,
      runSeed: this.header.runSeed,
      mode: this.header.mode,
      sectorStart: this.header.sectorStart,
      finalSectorIndex: this.header.finalSectorIndex,
      startSegmentIndex: this.header.startSegmentIndex,
      practicePhase: this.header.practicePhase,
      startWeaponLevel: this.header.startWeaponLevel,
      rules: this.header.rules,
      initialAutofire: this.header.initialAutofire,
      initialRerolls: this.header.initialRerolls,
      mirrorRanks: this.header.mirrorRanks,
      alreadyUnlockedBlueprints: this.header.alreadyUnlockedBlueprints,
      alreadyClearedBossIds: this.header.alreadyClearedBossIds,
      loadouts: this.header.loadouts,
      inputs: this.inputs,
      retrofitCommands: this.retrofitCommands,
      checkpointHashes: this.checkpointHashes,
      finalStateHash,
    };
  }
}

/* ------------------------------------------------------------------ */
/* Validation helpers                                                  */
/* ------------------------------------------------------------------ */

const SORTIE_KINDS = ['campaign', 'boss_practice', 'drop_in'] as const satisfies readonly SortieKind[];
const DRAFT_KINDS = ['boon', 'hammer_1', 'hammer_2'] as const satisfies readonly DraftKind[];
const RETROFIT_ACTIONS = ['pick_0', 'pick_1', 'pick_2', 'reroll'] as const satisfies readonly RetrofitCommandAction[];

function isWeaponLevel(v: unknown): v is WeaponLevel {
  return v === 1 || v === 2 || v === 3 || v === 4 || v === 5 || v === 6;
}

function isDraftKind(v: unknown): v is DraftKind {
  return v === 'boon' || v === 'hammer_1' || v === 'hammer_2';
}

function isRetrofitAction(v: unknown): v is RetrofitCommandAction {
  return v === 'pick_0' || v === 'pick_1' || v === 'pick_2' || v === 'reroll';
}

function isNonNegativeInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v % 1 === 0;
}

function isValidRetrofitCommand(v: unknown): v is RetrofitCommand {
  if (v === null || typeof v !== 'object') return false;
  const c = v as Record<string, unknown>;
  return isNonNegativeInt(c['atTick']) && (c['pilot'] === 0 || c['pilot'] === 1) && isRetrofitAction(c['action']);
}

function isMirrorRanksRecord(v: unknown): v is Readonly<Record<MirrorNodeId, number>> {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const rec = v as Record<string, unknown>;
  for (const id of MIRROR_NODE_ORDER) {
    const val = rec[id];
    if (val !== undefined && !isNonNegativeInt(val)) return false;
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* JSON codec                                                          */
/* ------------------------------------------------------------------ */

function isRunRules(data: unknown): data is RunRules {
  if (data === null || typeof data !== 'object') return false;
  const r = data as Record<string, unknown>;
  const kind = r['kind'];
  const practicePhase = r['practicePhase'];
  const maxWeaponLevel = r['maxWeaponLevel'];
  const contractId = r['armedContractId'];
  const mirrorDisabled = r['mirrorDisabled'];
  const initialDraftQueue = r['initialDraftQueue'];
  return (
    (kind === 'campaign' || kind === 'boss_practice' || kind === 'drop_in') &&
    typeof r['startSectorIndex'] === 'number' &&
    typeof r['startSegmentIndex'] === 'number' &&
    (practicePhase === 1 || practicePhase === 2 || practicePhase === 3) &&
    typeof r['maxSectorIndex'] === 'number' &&
    isWeaponLevel(maxWeaponLevel) &&
    typeof r['rewardRateBps'] === 'number' &&
    typeof r['rewardsEnabled'] === 'boolean' &&
    typeof r['fragmentsEnabled'] === 'boolean' &&
    typeof r['fullClearEligible'] === 'boolean' &&
    typeof r['threatRank'] === 'number' &&
    typeof r['sortieMultCapBps'] === 'number' &&
    typeof r['grazeMomentumMaxBps'] === 'number' &&
    (contractId === null || typeof contractId === 'string') &&
    (mirrorDisabled === undefined || typeof mirrorDisabled === 'boolean') &&
    (initialDraftQueue === undefined || (Array.isArray(initialDraftQueue) && initialDraftQueue.every(isDraftKind)))
  );
}

function isReplayFileV3(data: unknown): data is ReplayFileV3 {
  if (data === null || typeof data !== 'object') return false;
  const r = data as Record<string, unknown>;
  const unlocked = r['alreadyUnlockedBlueprints'];
  const clearedBosses = r['alreadyClearedBossIds'];
  const mirrorRanks = r['mirrorRanks'];
  const practicePhase = r['practicePhase'];
  const startWeaponLevel = r['startWeaponLevel'];
  const commands = r['retrofitCommands'];
  return (
    r['formatVersion'] === 3 &&
    typeof r['simSchemaVersion'] === 'number' &&
    typeof r['contentHash'] === 'number' &&
    typeof r['runSeed'] === 'number' &&
    (r['mode'] === 'solo' || r['mode'] === 'coop') &&
    typeof r['sectorStart'] === 'string' &&
    typeof r['finalSectorIndex'] === 'number' &&
    typeof r['startSegmentIndex'] === 'number' &&
    (practicePhase === 1 || practicePhase === 2 || practicePhase === 3) &&
    isWeaponLevel(startWeaponLevel) &&
    isRunRules(r['rules']) &&
    Array.isArray(r['initialAutofire']) &&
    r['initialAutofire'].length === 2 &&
    typeof r['initialRerolls'] === 'number' &&
    r['initialRerolls'] >= 0 &&
    (mirrorRanks === undefined || isMirrorRanksRecord(mirrorRanks)) &&
    (unlocked === undefined || (Array.isArray(unlocked) && unlocked.every((id) => typeof id === 'string'))) &&
    (clearedBosses === undefined || (Array.isArray(clearedBosses) && clearedBosses.every((id) => typeof id === 'string'))) &&
    Array.isArray(r['loadouts']) &&
    r['loadouts'].length === 2 &&
    Array.isArray(r['inputs']) &&
    Array.isArray(commands) &&
    commands.every(isValidRetrofitCommand) &&
    Array.isArray(r['checkpointHashes']) &&
    typeof r['finalStateHash'] === 'number'
  );
}

export function encodeReplayJson(replay: ReplayFileV3): string {
  return JSON.stringify(replay);
}

export function decodeReplayJson(json: string): ReplayFileV3 {
  const data: unknown = JSON.parse(json);
  if (data !== null && typeof data === 'object') {
    const version = (data as Record<string, unknown>)['formatVersion'];
    if (version === 1) {
      throw new Error('decodeReplayJson: ReplayFileV1 is unsupported; expected ReplayFileV3 (formatVersion: 3)');
    }
    if (version === 2) {
      throw new Error('decodeReplayJson: ReplayFileV2 is unsupported; expected ReplayFileV3 (formatVersion: 3)');
    }
  }
  if (!isReplayFileV3(data)) throw new Error('decodeReplayJson: not a ReplayFileV3');
  return {
    ...data,
    rules: normalizeRules(data.rules),
    mirrorRanks: normalizeMirrorRanks(data.mirrorRanks),
    alreadyUnlockedBlueprints: data.alreadyUnlockedBlueprints ?? [],
    alreadyClearedBossIds: data.alreadyClearedBossIds ?? [],
  };
}

/* ------------------------------------------------------------------ */
/* Hand-rolled UTF-8                                                   */
/* ------------------------------------------------------------------ */

function utf8Encode(s: string): Uint8Array {
  let length = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) length += 1;
    else if (c < 0x800) length += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && s.charCodeAt(i + 1) >= 0xdc00) {
      i++;
      length += 4;
    } else length += 3;
  }
  const out = new Uint8Array(length);
  let o = 0;
  for (let i = 0; i < s.length; i++) {
    let cp = s.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < s.length && s.charCodeAt(i + 1) >= 0xdc00) {
      cp = 0x10000 + ((cp - 0xd800) << 10) + (s.charCodeAt(++i) - 0xdc00);
    }
    if (cp < 0x80) out[o++] = cp;
    else if (cp < 0x800) {
      out[o++] = 0xc0 | (cp >> 6);
      out[o++] = 0x80 | (cp & 0x3f);
    } else if (cp < 0x10000) {
      out[o++] = 0xe0 | (cp >> 12);
      out[o++] = 0x80 | ((cp >> 6) & 0x3f);
      out[o++] = 0x80 | (cp & 0x3f);
    } else {
      out[o++] = 0xf0 | (cp >> 18);
      out[o++] = 0x80 | ((cp >> 12) & 0x3f);
      out[o++] = 0x80 | ((cp >> 6) & 0x3f);
      out[o++] = 0x80 | (cp & 0x3f);
    }
  }
  return out;
}

function utf8Decode(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i++] as number;
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
      continue;
    }
    let cp: number;
    let extra: number;
    if (b0 >= 0xc2 && b0 <= 0xdf) {
      cp = b0 & 0x1f;
      extra = 1;
    } else if (b0 >= 0xe0 && b0 <= 0xef) {
      cp = b0 & 0x0f;
      extra = 2;
    } else if (b0 >= 0xf0 && b0 <= 0xf4) {
      cp = b0 & 0x07;
      extra = 3;
    } else throw new Error('FSHK: invalid UTF-8 lead byte');
    for (let k = 0; k < extra; k++) {
      if (i >= bytes.length) throw new Error('FSHK: truncated UTF-8 sequence');
      const b = bytes[i++] as number;
      if ((b & 0xc0) !== 0x80) throw new Error('FSHK: invalid UTF-8 continuation byte');
      cp = (cp << 6) | (b & 0x3f);
    }
    if (cp > 0xffff) {
      const v = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (v >> 10), 0xdc00 + (v & 0x3ff));
    } else out += String.fromCharCode(cp);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Binary container `FSHK` (v3)                                        */
/* ------------------------------------------------------------------ */

const MAGIC = [0x46, 0x53, 0x48, 0x4b] as const;

class ByteWriter {
  private buf = new Uint8Array(256);
  private len = 0;

  private ensure(n: number): void {
    if (this.len + n <= this.buf.length) return;
    const grown = new Uint8Array(maxInt(this.buf.length * 2, this.len + n));
    grown.set(this.buf.subarray(0, this.len));
    this.buf = grown;
  }

  u8(v: number): void {
    this.ensure(1);
    this.buf[this.len++] = v & 0xff;
  }

  u16(v: number): void {
    this.u8(v);
    this.u8(v >>> 8);
  }

  u32(v: number): void {
    this.u16(v);
    this.u16(v >>> 16);
  }

  str(s: string): void {
    const bytes = utf8Encode(s);
    this.u32(bytes.length);
    this.ensure(bytes.length);
    this.buf.set(bytes, this.len);
    this.len += bytes.length;
  }

  toBytes(): Uint8Array {
    return this.buf.slice(0, this.len);
  }
}

class ByteReader {
  private pos = 0;
  private readonly buf: Uint8Array;

  constructor(buf: Uint8Array) {
    this.buf = buf;
  }

  private need(n: number): void {
    if (this.pos + n > this.buf.length) throw new Error('FSHK: truncated replay');
  }

  u8(): number {
    this.need(1);
    return this.buf[this.pos++] as number;
  }

  u16(): number {
    return this.u8() | (this.u8() << 8);
  }

  u32(): number {
    return (this.u16() | (this.u16() << 16)) >>> 0;
  }

  str(): string {
    const len = this.u32();
    this.need(len);
    const s = utf8Decode(this.buf.subarray(this.pos, this.pos + len));
    this.pos += len;
    return s;
  }

  get exhausted(): boolean {
    return this.pos === this.buf.length;
  }
}

export function encodeReplayBinary(replay: ReplayFileV3): Uint8Array {
  const w = new ByteWriter();
  for (const m of MAGIC) w.u8(m);
  w.u16(replay.formatVersion);
  w.u16(replay.simSchemaVersion);
  w.u32(replay.contentHash);
  w.u32(replay.runSeed);
  w.u8(replay.mode === 'coop' ? 1 : 0);
  w.str(replay.sectorStart);
  w.u32(replay.finalSectorIndex);
  w.u16(replay.startSegmentIndex);
  w.u8(replay.practicePhase);
  w.u8(replay.startWeaponLevel);
  // RunRules
  const kindIdx = SORTIE_KINDS.indexOf(replay.rules.kind);
  if (kindIdx === -1) throw new Error(`FSHK: unknown sortie kind '${replay.rules.kind}'`);
  w.u8(kindIdx);
  w.u32(replay.rules.startSectorIndex);
  w.u16(replay.rules.startSegmentIndex);
  w.u8(replay.rules.practicePhase);
  w.u32(replay.rules.maxSectorIndex);
  w.u8(replay.rules.maxWeaponLevel);
  w.u32(replay.rules.rewardRateBps);
  const ruleFlags =
    (replay.rules.rewardsEnabled ? 1 : 0) |
    (replay.rules.fragmentsEnabled ? 2 : 0) |
    (replay.rules.fullClearEligible ? 4 : 0) |
    (replay.rules.mirrorDisabled ? 8 : 0);
  w.u8(ruleFlags);
  w.u8(replay.rules.threatRank);
  w.u32(replay.rules.sortieMultCapBps);
  w.u32(replay.rules.grazeMomentumMaxBps);
  if (replay.rules.armedContractId === null) {
    w.u8(0);
  } else {
    w.u8(1);
    w.str(replay.rules.armedContractId);
  }
  const initialDraftQueue = replay.rules.initialDraftQueue ?? [];
  w.u16(initialDraftQueue.length);
  for (const dk of initialDraftQueue) {
    const dkIdx = DRAFT_KINDS.indexOf(dk);
    if (dkIdx === -1) throw new Error(`FSHK: unknown draft kind '${dk}'`);
    w.u8(dkIdx);
  }
  w.u8(replay.initialAutofire[0] ? 1 : 0);
  w.u8(replay.initialAutofire[1] ? 1 : 0);
  w.u16(replay.initialRerolls);
  // Mirror ranks (fixed 10-node canonical order)
  const mirrorRanks = normalizeMirrorRanks(replay.mirrorRanks);
  for (const id of MIRROR_NODE_ORDER) {
    w.u8(mirrorRanks[id] ?? 0);
  }
  const unlocked = replay.alreadyUnlockedBlueprints;
  w.u32(unlocked.length);
  for (const id of unlocked) w.str(id);
  const clearedBosses = replay.alreadyClearedBossIds ?? [];
  w.u32(clearedBosses.length);
  for (const id of clearedBosses) w.str(id);
  for (const loadout of replay.loadouts) {
    w.u8(loadout === null ? 0 : 1);
    if (loadout !== null) w.str(JSON.stringify(loadout));
  }
  const ticks = divTrunc(replay.inputs.length, 2);
  w.u32(ticks);
  for (let t = 0; t < ticks; t++) w.u16(replay.inputs[2 * t] ?? 0);
  for (let t = 0; t < ticks; t++) w.u16(replay.inputs[2 * t + 1] ?? 0);
  w.u32(replay.retrofitCommands.length);
  for (const cmd of replay.retrofitCommands) {
    if (cmd.pilot !== 0 && cmd.pilot !== 1) throw new Error(`FSHK: invalid command pilot ${String(cmd.pilot)}`);
    if (!isNonNegativeInt(cmd.atTick)) throw new Error(`FSHK: invalid command tick ${String(cmd.atTick)}`);
    const action = RETROFIT_ACTIONS.indexOf(cmd.action);
    if (action === -1) throw new Error(`FSHK: unknown retrofit action '${cmd.action}'`);
    w.u32(cmd.atTick);
    w.u8(cmd.pilot);
    w.u8(action);
  }
  w.u32(replay.checkpointHashes.length);
  for (const cp of replay.checkpointHashes) {
    w.u32(cp.tick);
    w.u32(cp.hash);
  }
  w.u32(replay.finalStateHash);
  return w.toBytes();
}

export function decodeReplayBinary(bytes: Uint8Array): ReplayFileV3 {
  const r = new ByteReader(bytes);
  for (const m of MAGIC) {
    if (r.u8() !== m) throw new Error('FSHK: bad magic');
  }
  const formatVersion = r.u16();
  if (formatVersion === 1) throw new Error('FSHK: ReplayFileV1 is unsupported (expected format version 3)');
  if (formatVersion === 2) throw new Error('FSHK: ReplayFileV2 is unsupported (expected format version 3)');
  if (formatVersion !== 3) throw new Error(`FSHK: unsupported format version ${formatVersion}`);
  const simSchemaVersion = r.u16();
  if (simSchemaVersion !== SIM_SCHEMA_VERSION) throw new Error(`FSHK: unsupported sim schema ${simSchemaVersion}`);
  const contentHash = r.u32();
  const runSeed = r.u32();
  const mode: RunMode = r.u8() === 1 ? 'coop' : 'solo';
  const sectorStart = r.str() as SectorId;
  const finalSectorIndex = r.u32();
  const startSegmentIndex = r.u16();
  const practicePhase = r.u8() as 1 | 2 | 3;
  if (practicePhase < 1 || practicePhase > 3) throw new Error(`FSHK: practicePhase ${practicePhase} out of range 1..3`);
  const startWeaponLevel = r.u8() as WeaponLevel;
  if (!isWeaponLevel(startWeaponLevel)) {
    throw new Error(`FSHK: startWeaponLevel ${startWeaponLevel} out of range 1..6`);
  }
  // RunRules
  const kind = SORTIE_KINDS[r.u8()];
  if (kind === undefined) throw new Error('FSHK: unknown sortie kind');
  const ruleStartSectorIndex = r.u32();
  const ruleStartSegmentIndex = r.u16();
  const rulePracticePhase = r.u8() as 1 | 2 | 3;
  if (rulePracticePhase < 1 || rulePracticePhase > 3) {
    throw new Error(`FSHK: rules.practicePhase ${rulePracticePhase} out of range 1..3`);
  }
  const ruleMaxSectorIndex = r.u32();
  const ruleMaxWeaponLevel = r.u8() as WeaponLevel;
  if (!isWeaponLevel(ruleMaxWeaponLevel)) {
    throw new Error(`FSHK: rules.maxWeaponLevel ${ruleMaxWeaponLevel} out of range 1..6`);
  }
  const rewardRateBps = r.u32();
  const ruleFlags = r.u8();
  const threatRank = r.u8();
  const sortieMultCapBps = r.u32();
  const grazeMomentumMaxBps = r.u32();
  const hasContract = r.u8() === 1;
  const armedContractId: ContractId | null = hasContract ? r.str() : null;
  const initialDraftQueueLen = r.u16();
  const initialDraftQueue: DraftKind[] = [];
  for (let i = 0; i < initialDraftQueueLen; i++) {
    const dk = DRAFT_KINDS[r.u8()];
    if (dk === undefined) throw new Error(`FSHK: unknown draft kind at index ${i}`);
    initialDraftQueue.push(dk);
  }
  const rules: RunRules = {
    kind,
    startSectorIndex: ruleStartSectorIndex,
    startSegmentIndex: ruleStartSegmentIndex,
    practicePhase: rulePracticePhase,
    maxSectorIndex: ruleMaxSectorIndex,
    maxWeaponLevel: ruleMaxWeaponLevel,
    rewardRateBps,
    rewardsEnabled: (ruleFlags & 1) !== 0,
    fragmentsEnabled: (ruleFlags & 2) !== 0,
    fullClearEligible: (ruleFlags & 4) !== 0,
    threatRank,
    sortieMultCapBps,
    grazeMomentumMaxBps,
    armedContractId,
    mirrorDisabled: (ruleFlags & 8) !== 0,
    initialDraftQueue,
  };
  const initialAutofire: [boolean, boolean] = [r.u8() === 1, r.u8() === 1];
  const initialRerolls = r.u16();
  const mirrorRanks = createDefaultMirrorRanks();
  for (const id of MIRROR_NODE_ORDER) {
    mirrorRanks[id] = r.u8();
  }
  const alreadyUnlockedBlueprints: BlueprintId[] = [];
  const unlockedCount = r.u32();
  for (let i = 0; i < unlockedCount; i++) alreadyUnlockedBlueprints.push(r.str() as BlueprintId);
  const alreadyClearedBossIds: BossId[] = [];
  const clearedBossCount = r.u32();
  for (let i = 0; i < clearedBossCount; i++) alreadyClearedBossIds.push(r.str() as BossId);
  const loadouts: [ResolvedPilotLoadout, ResolvedPilotLoadout | null] = [null as unknown as ResolvedPilotLoadout, null];
  for (let i = 0; i < 2; i++) {
    const present = r.u8() === 1;
    if (present) loadouts[i] = JSON.parse(r.str()) as ResolvedPilotLoadout;
  }
  if (loadouts[0] === null) throw new Error('FSHK: P1 loadout missing');
  const ticks = r.u32();
  const inputs: number[] = new Array<number>(2 * ticks).fill(0);
  for (let t = 0; t < ticks; t++) inputs[2 * t] = r.u16();
  for (let t = 0; t < ticks; t++) inputs[2 * t + 1] = r.u16();
  const retrofitCommands: RetrofitCommand[] = [];
  const commandCount = r.u32();
  for (let i = 0; i < commandCount; i++) {
    const atTick = r.u32();
    const pilotRaw = r.u8();
    if (pilotRaw !== 0 && pilotRaw !== 1) throw new Error(`FSHK: invalid pilot ${pilotRaw} at command ${i}`);
    const action = RETROFIT_ACTIONS[r.u8()];
    if (action === undefined) throw new Error(`FSHK: unknown retrofit action at command ${i}`);
    retrofitCommands.push({ atTick, pilot: pilotRaw, action });
  }
  const checkpointHashes: ReplayCheckpoint[] = [];
  const checkpointCount = r.u32();
  for (let i = 0; i < checkpointCount; i++) checkpointHashes.push({ tick: r.u32(), hash: r.u32() });
  const finalStateHash = r.u32();
  if (!r.exhausted) throw new Error('FSHK: trailing bytes');
  return {
    formatVersion: 3,
    simSchemaVersion,
    contentHash,
    runSeed,
    mode,
    sectorStart,
    finalSectorIndex,
    startSegmentIndex,
    practicePhase,
    startWeaponLevel,
    rules,
    initialAutofire,
    initialRerolls,
    mirrorRanks,
    alreadyUnlockedBlueprints,
    alreadyClearedBossIds,
    loadouts,
    inputs,
    retrofitCommands,
    checkpointHashes,
    finalStateHash,
  };
}

/* ------------------------------------------------------------------ */
/* Shared launch-spec -> WorldState / ReplayHeader helpers             */
/* ------------------------------------------------------------------ */

/**
 * Single shared world-construction path for live `launchSortie`, `resumeCheckpoint`,
 * and `buildWorldFromHeader` (replay reconstruction).
 */
export function buildWorldFromLaunchSpec(
  spec: LaunchRunSpec,
  registry: ContentRegistry,
  contentHash: number = registry.contentHash,
): WorldState {
  const startWeaponLevel = clampInt(spec.startWeaponLevel, 1, spec.rules.maxWeaponLevel) as WeaponLevel;
  const loadouts: readonly [ResolvedPilotLoadout, ResolvedPilotLoadout | null] =
    spec.mode === 'coop' ? [spec.p1Loadout, spec.p2Loadout] : [spec.p1Loadout, null];
  const world = createWorldState({
    contentHash,
    runSeed: spec.seed,
    mode: spec.mode,
    sectorId: spec.sectorStart,
    sectorIndex: spec.rules.startSectorIndex,
    loadouts,
    startWeaponLevel,
    initialAutofire: spec.initialAutofire,
    initialRerolls: spec.initialRerolls,
    rules: spec.rules,
  });
  initSectorTimeline(world, spec.sectorStart, spec.rules.startSectorIndex, registry, spec.rules.startSegmentIndex);
  return world;
}

/** Converts a `ReplayHeader` / `ReplayFileV3` into the canonical `LaunchRunSpec`. */
export function launchSpecFromReplayHeader(header: ReplayHeader): LaunchRunSpec {
  const rules: RunRules = normalizeRules({
    ...header.rules,
    startSegmentIndex: header.rules.startSegmentIndex !== 0 ? header.rules.startSegmentIndex : header.startSegmentIndex,
    practicePhase: header.rules.practicePhase !== 1 ? header.rules.practicePhase : header.practicePhase,
  });
  const startWeaponLevel = clampInt(header.startWeaponLevel, 1, rules.maxWeaponLevel) as WeaponLevel;
  return {
    rules,
    seed: header.runSeed,
    mode: header.mode,
    sectorStart: header.sectorStart,
    startWeaponLevel,
    initialAutofire: header.initialAutofire,
    p1Loadout: header.loadouts[0],
    p2Loadout: header.mode === 'coop' ? header.loadouts[1] : null,
    ownedBlueprints: [...(header.alreadyUnlockedBlueprints ?? [])],
    alreadyClearedBossIds: [...(header.alreadyClearedBossIds ?? [])],
    initialRerolls: header.initialRerolls,
    ...(header.mirrorRanks !== undefined ? { mirrorRanks: normalizeMirrorRanks(header.mirrorRanks) } : {}),
  };
}

/** Builds a `ReplayHeader` directly from a frozen `LaunchRunSpec`. */
export function replayHeaderFromLaunchSpec(spec: LaunchRunSpec, contentHash: number): ReplayHeader {
  const startWeaponLevel = clampInt(spec.startWeaponLevel, 1, spec.rules.maxWeaponLevel) as WeaponLevel;
  return {
    simSchemaVersion: SIM_SCHEMA_VERSION,
    contentHash,
    runSeed: spec.seed,
    mode: spec.mode,
    sectorStart: spec.sectorStart,
    finalSectorIndex: spec.rules.maxSectorIndex,
    startSegmentIndex: spec.rules.startSegmentIndex,
    practicePhase: spec.rules.practicePhase,
    rules: normalizeRules(spec.rules),
    startWeaponLevel,
    initialAutofire: spec.initialAutofire,
    initialRerolls: spec.initialRerolls,
    mirrorRanks: normalizeMirrorRanks(spec.mirrorRanks),
    alreadyUnlockedBlueprints: [...spec.ownedBlueprints],
    alreadyClearedBossIds: [...(spec.alreadyClearedBossIds ?? [])],
    loadouts: [spec.p1Loadout, spec.mode === 'coop' ? spec.p2Loadout : null],
  };
}

/* ------------------------------------------------------------------ */
/* Verification                                                        */
/* ------------------------------------------------------------------ */

export interface ReplayVerifyResult {
  readonly ok: boolean;
  /** Tick of the first mismatch, or -1 when the replay verifies. */
  readonly mismatchTick: number;
  readonly expectedHash: number;
  readonly actualHash: number;
  /** Descriptive failure reason (e.g. rejected retrofit command). */
  readonly reason?: string;
}

export interface ReplayStepFn {
  (world: WorldState, p1Mask: number, p2Mask: number): void;
}

export interface ReplayWorldFn {
  (replay: ReplayFileV3): WorldState;
}

export interface ReplayRetrofitFn {
  (world: WorldState, cmd: RetrofitCommand): boolean | void;
}

/**
 * Re-simulates from tick 0.
 *  - Validates command pilot, action, monotonic non-negative ticks, and zero trailing
 *    unapplied commands (`cmd.atTick <= ticks`).
 *  - Applies ALL commands stamped with `atTick === tick` in recorded order (including
 *    chained tick-0 commands) BEFORE checking checkpoint hashes at that tick.
 *  - Compares `finalStateHash` after the last tick (and any end-of-replay commands).
 */
export function verifyReplay(
  replay: ReplayFileV3,
  stepFn: ReplayStepFn,
  createWorldFn: ReplayWorldFn,
  applyRetrofitFn?: ReplayRetrofitFn,
): ReplayVerifyResult {
  const fail = (tick: number, expectedHash: number, actualHash: number, reason?: string): ReplayVerifyResult =>
    reason !== undefined
      ? { ok: false, mismatchTick: tick, expectedHash, actualHash, reason }
      : { ok: false, mismatchTick: tick, expectedHash, actualHash };
  if (replay.simSchemaVersion !== SIM_SCHEMA_VERSION) {
    return fail(0, replay.finalStateHash, 0);
  }
  const ticks = divTrunc(replay.inputs.length, 2);
  const commands = replay.retrofitCommands;
  // Pre-validate command stream ordering, pilot, action, and bounds.
  let prevCmdTick = 0;
  for (let i = 0; i < commands.length; i++) {
    const cmd = commands[i] as RetrofitCommand;
    if (!isNonNegativeInt(cmd.atTick)) {
      return fail(0, replay.finalStateHash, 0, `invalid command tick at index ${i}`);
    }
    if (cmd.pilot !== 0 && cmd.pilot !== 1) {
      return fail(cmd.atTick, replay.finalStateHash, 0, `invalid command pilot '${String(cmd.pilot)}' at tick ${cmd.atTick}`);
    }
    if (!isRetrofitAction(cmd.action)) {
      return fail(cmd.atTick, replay.finalStateHash, 0, `invalid command action '${String(cmd.action)}' at tick ${cmd.atTick}`);
    }
    if (cmd.atTick < prevCmdTick) {
      return fail(cmd.atTick, replay.finalStateHash, 0, `out-of-order command at tick ${cmd.atTick} after tick ${prevCmdTick}`);
    }
    if (cmd.atTick > ticks) {
      return fail(cmd.atTick, replay.finalStateHash, 0, `trailing unapplied command at tick ${cmd.atTick} beyond replay length ${ticks}`);
    }
    prevCmdTick = cmd.atTick;
  }

  const world = createWorldFn(replay);
  const checkpoints = replay.checkpointHashes;
  let nextCommand = 0;
  let nextCheckpoint = 0;
  for (let tick = 0; ; tick++) {
    while (nextCommand < commands.length && (commands[nextCommand] as RetrofitCommand).atTick === tick) {
      const cmd = commands[nextCommand++] as RetrofitCommand;
      if (applyRetrofitFn === undefined) {
        return fail(cmd.atTick, 0, 0, `retrofit command '${cmd.action}' (pilot ${cmd.pilot}) at tick ${cmd.atTick} rejected: no handler`);
      }
      const applied = applyRetrofitFn(world, cmd);
      if (applied === false) {
        return fail(
          cmd.atTick,
          0,
          computeStateHash(world),
          `rejected retrofit command '${cmd.action}' (pilot ${cmd.pilot}) at tick ${cmd.atTick}`,
        );
      }
    }
    while (nextCheckpoint < checkpoints.length && (checkpoints[nextCheckpoint] as ReplayCheckpoint).tick <= tick) {
      const cp = checkpoints[nextCheckpoint++] as ReplayCheckpoint;
      const actual = computeStateHash(world);
      if (actual !== cp.hash) return fail(cp.tick, cp.hash, actual);
    }
    if (tick >= ticks) break;
    stepFn(world, replay.inputs[2 * tick] ?? 0, replay.inputs[2 * tick + 1] ?? 0);
  }
  if (nextCommand < commands.length) {
    const leftover = commands[nextCommand] as RetrofitCommand;
    return fail(
      leftover.atTick,
      replay.finalStateHash,
      computeStateHash(world),
      `trailing unapplied command at tick ${leftover.atTick}`,
    );
  }
  const actual = computeStateHash(world);
  if (actual !== replay.finalStateHash) return fail(ticks, replay.finalStateHash, actual);
  return { ok: true, mismatchTick: -1, expectedHash: replay.finalStateHash, actualHash: actual };
}
