/**
 * Replay container (V4), recorder, JSON + binary codecs and verifier.
 * The `FSHK` binary container is hand-rolled (no TextEncoder/TextDecoder): fixed
 * little-endian header fields, length-prefixed UTF-8 strings, `u8` draft action codes
 * (`0..13`) and a flat paired `u16` input stream. Formats 1–3 are explicitly rejected by
 * both decoders. Every array handed out by the recorder is deep-copied so a live world can
 * never mutate a finished replay.
 */
import type { CampaignSectorId, ContentRegistry } from '@content/types';
import type {
  DraftAction,
  DraftCommand,
  LaunchRunSpecV4,
  PracticeBuildSnapshot,
  ReplayCheckpointV4,
  ReplayFileV4,
  V07CampaignMode,
  V07RunKind,
  V07RunMode,
} from '@content/v07SimTypes';
import { REPLAY_FORMAT_VERSION, SIM_SCHEMA_VERSION } from '@sim/constants';
import { divTrunc, maxInt } from '@sim/math/fixed';
import {
  computeStateHash,
  createWorldState,
  worldInitFromLaunchSpec,
  worldRulesFromLaunchSpec,
  type WorldState,
} from './state/world';
import { initSectorTimeline } from './systems/timeline';

export type { ReplayFileV4, ReplayCheckpointV4 as ReplayCheckpoint };

/** Deep-copied header fields of a replay (everything but the streams and the final hash). */
export type ReplayHeader = Omit<ReplayFileV4, 'formatVersion' | 'inputs' | 'draftCommands' | 'checkpointHashes' | 'finalStateHash'>;

export interface ReplayRecorderHeader extends Omit<ReplayHeader, 'finalSectorIndex'> {
  readonly finalSectorIndex?: number;
}

/** Value-level twin of `@content/v07SimTypes.CODE_TO_DRAFT_ACTION` (index = `u8` wire code `0..13`). */
export const DRAFT_ACTIONS: readonly DraftAction[] = [
  'pick_0',
  'pick_1',
  'pick_2',
  'reroll',
  'swap_0',
  'swap_1',
  'swap_2',
  'swap_3',
  'swap_4',
  'swap_5',
  'swap_6',
  'swap_7',
  'swap_cancel',
  'swap_skip',
];

/** Upper bound on recorded ticks accepted by the decoders (2 h at 60 Hz) before any array is allocated. */
export const MAX_REPLAY_TICKS = 432_000;

const MODES: readonly V07RunMode[] = ['solo', 'coop'];
const CAMPAIGN_MODES: readonly V07CampaignMode[] = ['core', 'classic'];
const RUN_KINDS: readonly V07RunKind[] = ['campaign', 'boss_practice', 'drop_in'];

/* ------------------------------------------------------------------ */
/* Deep copies                                                         */
/* ------------------------------------------------------------------ */

function copySnapshot(snapshot: PracticeBuildSnapshot | null): PracticeBuildSnapshot | null {
  if (snapshot === null) return null;
  return { weaponId: snapshot.weaponId, weaponLevel: snapshot.weaponLevel, upgradeMask: snapshot.upgradeMask, modules: [...snapshot.modules] };
}

function copyLaunchSpec(spec: LaunchRunSpecV4): LaunchRunSpecV4 {
  return {
    seed: spec.seed >>> 0,
    mode: spec.mode,
    campaignMode: spec.campaignMode,
    runKind: spec.runKind,
    weapons: [spec.weapons[0], spec.weapons[1]],
    startSectorId: spec.startSectorId,
    startSegmentIndex: spec.startSegmentIndex,
    maxSectorIndex: spec.maxSectorIndex,
    startWeaponLevel: spec.startWeaponLevel,
    practicePhase: spec.practicePhase,
    practiceBossId: spec.practiceBossId,
    threatRank: spec.threatRank,
    arcadePure: spec.arcadePure,
    doctrineKits: [spec.doctrineKits[0], spec.doctrineKits[1]],
    practiceSnapshot: [copySnapshot(spec.practiceSnapshot[0]), copySnapshot(spec.practiceSnapshot[1])],
    initialAutofire: [spec.initialAutofire[0], spec.initialAutofire[1]],
  };
}

function copyCommand(cmd: DraftCommand): DraftCommand {
  return { atTick: cmd.atTick, pilot: cmd.pilot, action: cmd.action };
}

function copyCheckpoint(cp: ReplayCheckpointV4): ReplayCheckpointV4 {
  return { tick: cp.tick, hash: cp.hash >>> 0 };
}

export function copyReplay(replay: ReplayFileV4): ReplayFileV4 {
  return {
    formatVersion: REPLAY_FORMAT_VERSION,
    simSchemaVersion: replay.simSchemaVersion,
    contentHash: replay.contentHash,
    runSeed: replay.runSeed >>> 0,
    launchSpec: copyLaunchSpec(replay.launchSpec),
    finalSectorIndex: replay.finalSectorIndex,
    inputs: [...replay.inputs],
    draftCommands: replay.draftCommands.map(copyCommand),
    checkpointHashes: replay.checkpointHashes.map(copyCheckpoint),
    finalStateHash: replay.finalStateHash >>> 0,
  };
}

/* ------------------------------------------------------------------ */
/* Recorder                                                            */
/* ------------------------------------------------------------------ */

export class ReplayRecorder {
  private readonly header: ReplayHeader;
  private readonly inputs: number[] = [];
  private readonly draftCommands: DraftCommand[] = [];
  private readonly checkpointHashes: ReplayCheckpointV4[] = [];

  constructor(header: ReplayRecorderHeader) {
    this.header = {
      simSchemaVersion: SIM_SCHEMA_VERSION,
      contentHash: header.contentHash,
      runSeed: header.runSeed >>> 0,
      launchSpec: copyLaunchSpec(header.launchSpec),
      finalSectorIndex: header.finalSectorIndex ?? header.launchSpec.maxSectorIndex,
    };
  }

  get tickCount(): number {
    return divTrunc(this.inputs.length, 2);
  }

  recordTick(p1Mask: number, p2Mask: number): void {
    this.inputs.push(p1Mask & 0xffff, p2Mask & 0xffff);
  }

  recordDraftCommand(cmd: DraftCommand): void {
    this.draftCommands.push(copyCommand(cmd));
  }

  recordCheckpoint(tick: number, hash: number): void {
    this.checkpointHashes.push({ tick, hash: hash >>> 0 });
  }

  finalize(finalStateHash: number): ReplayFileV4 {
    return {
      formatVersion: REPLAY_FORMAT_VERSION,
      simSchemaVersion: this.header.simSchemaVersion,
      contentHash: this.header.contentHash,
      runSeed: this.header.runSeed,
      launchSpec: copyLaunchSpec(this.header.launchSpec),
      finalSectorIndex: this.header.finalSectorIndex,
      inputs: [...this.inputs],
      draftCommands: this.draftCommands.map(copyCommand),
      checkpointHashes: this.checkpointHashes.map(copyCheckpoint),
      finalStateHash: finalStateHash >>> 0,
    };
  }
}

/* ------------------------------------------------------------------ */
/* Validation helpers                                                  */
/* ------------------------------------------------------------------ */

function isWeaponLevel(v: unknown): v is 1 | 2 | 3 | 4 | 5 | 6 {
  return v === 1 || v === 2 || v === 3 || v === 4 || v === 5 || v === 6;
}

function isDraftAction(v: unknown): v is DraftAction {
  return typeof v === 'string' && DRAFT_ACTIONS.includes(v as DraftAction);
}

function isNonNegativeInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v % 1 === 0;
}

function isValidDraftCommand(v: unknown): v is DraftCommand {
  if (v === null || typeof v !== 'object') return false;
  const c = v as Record<string, unknown>;
  return isNonNegativeInt(c['atTick']) && (c['pilot'] === 0 || c['pilot'] === 1) && isDraftAction(c['action']);
}

/** Paired `u16` input stream: even length, every mask an integer in `0..65535`. */
function isValidInputStream(inputs: readonly unknown[]): boolean {
  if (inputs.length > MAX_REPLAY_TICKS * 2 || inputs.length % 2 !== 0) return false;
  for (const v of inputs) {
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 0xffff) return false;
  }
  return true;
}

/** Strictly monotonic checkpoints inside `0..ticks`. */
function isValidCheckpointStream(checkpoints: readonly ReplayCheckpointV4[], ticks: number): boolean {
  let prev = -1;
  for (const cp of checkpoints) {
    if (cp === null || typeof cp !== 'object' || !isNonNegativeInt(cp.tick) || !isNonNegativeInt(cp.hash)) return false;
    if (cp.tick <= prev || cp.tick > ticks) return false;
    prev = cp.tick;
  }
  return true;
}

function isPracticeSnapshot(v: unknown): v is PracticeBuildSnapshot {
  if (v === null || typeof v !== 'object') return false;
  const s = v as Record<string, unknown>;
  return (
    typeof s['weaponId'] === 'string' &&
    isWeaponLevel(s['weaponLevel']) &&
    isNonNegativeInt(s['upgradeMask']) &&
    Array.isArray(s['modules']) &&
    s['modules'].every((m) => typeof m === 'string')
  );
}

function isSnapshotPair(v: unknown): v is readonly [PracticeBuildSnapshot | null, PracticeBuildSnapshot | null] {
  return Array.isArray(v) && v.length === 2 && v.every((s) => s === null || isPracticeSnapshot(s));
}

function isKitPair(v: unknown): v is readonly [string | null, string | null] {
  return Array.isArray(v) && v.length === 2 && v.every((k) => k === null || typeof k === 'string');
}

function isLaunchRunSpecV4(v: unknown): v is LaunchRunSpecV4 {
  if (v === null || typeof v !== 'object') return false;
  const s = v as Record<string, unknown>;
  return (
    typeof s['seed'] === 'number' &&
    (s['mode'] === 'solo' || s['mode'] === 'coop') &&
    (s['campaignMode'] === 'core' || s['campaignMode'] === 'classic') &&
    (s['runKind'] === 'campaign' || s['runKind'] === 'boss_practice' || s['runKind'] === 'drop_in') &&
    Array.isArray(s['weapons']) &&
    s['weapons'].length === 2 &&
    typeof s['weapons'][0] === 'string' &&
    ((s['mode'] === 'solo' && s['weapons'][1] === null) || typeof s['weapons'][1] === 'string') &&
    typeof s['startSectorId'] === 'string' &&
    isNonNegativeInt(s['startSegmentIndex']) &&
    isNonNegativeInt(s['maxSectorIndex']) &&
    isWeaponLevel(s['startWeaponLevel']) &&
    (s['practicePhase'] === 1 || s['practicePhase'] === 2 || s['practicePhase'] === 3) &&
    (s['practiceBossId'] === null || typeof s['practiceBossId'] === 'string') &&
    isNonNegativeInt(s['threatRank']) &&
    typeof s['arcadePure'] === 'boolean' &&
    isKitPair(s['doctrineKits']) &&
    isSnapshotPair(s['practiceSnapshot']) &&
    Array.isArray(s['initialAutofire']) &&
    s['initialAutofire'].length === 2 &&
    typeof s['initialAutofire'][0] === 'boolean' &&
    typeof s['initialAutofire'][1] === 'boolean'
  );
}

function isReplayFileV4(data: unknown): data is ReplayFileV4 {
  if (data === null || typeof data !== 'object') return false;
  const r = data as Record<string, unknown>;
  return (
    r['formatVersion'] === REPLAY_FORMAT_VERSION &&
    r['simSchemaVersion'] === SIM_SCHEMA_VERSION &&
    typeof r['contentHash'] === 'number' &&
    isNonNegativeInt(r['runSeed']) && r['runSeed'] <= 0xffff_ffff &&
    isLaunchRunSpecV4(r['launchSpec']) &&
    r['launchSpec'].seed === r['runSeed'] &&
    isNonNegativeInt(r['finalSectorIndex']) &&
    Array.isArray(r['inputs']) &&
    isValidInputStream(r['inputs']) &&
    Array.isArray(r['draftCommands']) &&
    r['draftCommands'].every(isValidDraftCommand) &&
    Array.isArray(r['checkpointHashes']) &&
    isValidCheckpointStream(r['checkpointHashes'] as ReplayCheckpointV4[], divTrunc(r['inputs'].length, 2)) &&
    typeof r['finalStateHash'] === 'number'
  );
}

/* ------------------------------------------------------------------ */
/* JSON codec                                                          */
/* ------------------------------------------------------------------ */

export function encodeReplayJson(replay: ReplayFileV4): string {
  if (!isReplayFileV4(replay)) throw new Error('encodeReplayJson: not a ReplayFileV4');
  return JSON.stringify(replay);
}

function decodeReplayJsonChecked(data: unknown): ReplayFileV4 {
  if (data !== null && typeof data === 'object') {
    const version = (data as Record<string, unknown>)['formatVersion'];
    if (version === 1 || version === 2 || version === 3) {
      throw new Error(`decodeReplayJson: formatVersion ${String(version)} is unsupported; expected ReplayFileV4 (formatVersion: 4)`);
    }
  }
  if (!isReplayFileV4(data)) throw new Error('decodeReplayJson: not a ReplayFileV4');
  return copyReplay(data);
}

export function decodeReplayJson(json: string): ReplayFileV4 {
  return decodeReplayJsonChecked(JSON.parse(json) as unknown);
}

export function decodeReplayObject(data: unknown): ReplayFileV4 {
  return decodeReplayJsonChecked(data);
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
/* Binary container `FSHK` (v4)                                        */
/* ------------------------------------------------------------------ */

const MAGIC = [0x46, 0x53, 0x48, 0x4b] as const;
const NULLABLE_STRING_NONE = 0;
const NULLABLE_STRING_SOME = 1;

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

  optStr(s: string | null): void {
    if (s === null) {
      this.u8(NULLABLE_STRING_NONE);
      return;
    }
    this.u8(NULLABLE_STRING_SOME);
    this.str(s);
  }

  bool(b: boolean): void {
    this.u8(b ? 1 : 0);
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

  optStr(): string | null {
    return this.u8() === NULLABLE_STRING_SOME ? this.str() : null;
  }

  bool(): boolean {
    return this.u8() === 1;
  }

  /** Bytes not yet consumed. */
  get remaining(): number {
    return this.buf.length - this.pos;
  }

  get exhausted(): boolean {
    return this.pos === this.buf.length;
  }
}

function writeSnapshot(w: ByteWriter, snapshot: PracticeBuildSnapshot | null): void {
  if (snapshot === null) {
    w.bool(false);
    return;
  }
  w.bool(true);
  w.str(snapshot.weaponId);
  w.u8(snapshot.weaponLevel);
  w.u16(snapshot.upgradeMask);
  w.u8(snapshot.modules.length);
  for (const id of snapshot.modules) w.str(id);
}

function readSnapshot(r: ByteReader): PracticeBuildSnapshot | null {
  if (!r.bool()) return null;
  const weaponId = r.str();
  const weaponLevel = r.u8();
  if (!isWeaponLevel(weaponLevel)) throw new Error(`FSHK: snapshot weaponLevel ${weaponLevel} out of range 1..6`);
  const upgradeMask = r.u16();
  const moduleCount = r.u8();
  const modules: string[] = [];
  for (let i = 0; i < moduleCount; i++) modules.push(r.str());
  return { weaponId, weaponLevel, upgradeMask, modules } as PracticeBuildSnapshot;
}

function writeLaunchSpec(w: ByteWriter, spec: LaunchRunSpecV4): void {
  w.u8(MODES.indexOf(spec.mode));
  w.u8(CAMPAIGN_MODES.indexOf(spec.campaignMode));
  w.u8(RUN_KINDS.indexOf(spec.runKind));
  w.str(spec.weapons[0]);
  w.optStr(spec.weapons[1]);
  w.str(spec.startSectorId);
  w.u32(spec.startSegmentIndex);
  w.u32(spec.maxSectorIndex);
  w.u8(spec.startWeaponLevel);
  w.u8(spec.practicePhase);
  w.optStr(spec.practiceBossId);
  w.u8(spec.threatRank);
  w.bool(spec.arcadePure);
  w.optStr(spec.doctrineKits[0]);
  w.optStr(spec.doctrineKits[1]);
  writeSnapshot(w, spec.practiceSnapshot[0]);
  writeSnapshot(w, spec.practiceSnapshot[1]);
  w.bool(spec.initialAutofire[0]);
  w.bool(spec.initialAutofire[1]);
}

function readLaunchSpec(r: ByteReader): LaunchRunSpecV4 {
  const mode = MODES[r.u8()];
  const campaignMode = CAMPAIGN_MODES[r.u8()];
  const runKind = RUN_KINDS[r.u8()];
  if (mode === undefined || campaignMode === undefined || runKind === undefined) {
    throw new Error('FSHK: unknown launch mode / campaign / run kind');
  }
  const p1Weapon = r.str();
  const p2Weapon = r.optStr();
  if (mode === 'coop' && p2Weapon === null) throw new Error('FSHK: coop launch without a P2 weapon');
  const startSectorId = r.str() as CampaignSectorId;
  const startSegmentIndex = r.u32();
  const maxSectorIndex = r.u32();
  const startWeaponLevel = r.u8();
  if (!isWeaponLevel(startWeaponLevel)) throw new Error(`FSHK: startWeaponLevel ${startWeaponLevel} out of range 1..6`);
  const practicePhase = r.u8() as 1 | 2 | 3;
  if (practicePhase < 1 || practicePhase > 3) throw new Error(`FSHK: practicePhase ${practicePhase} out of range 1..3`);
  const practiceBossId = r.optStr();
  const threatRank = r.u8();
  const arcadePure = r.bool();
  const doctrineKits = [r.optStr(), r.optStr()] as [string | null, string | null];
  const practiceSnapshot = [readSnapshot(r), readSnapshot(r)] as [PracticeBuildSnapshot | null, PracticeBuildSnapshot | null];
  const initialAutofire = [r.bool(), r.bool()] as [boolean, boolean];
  return {
    seed: 0,
    mode,
    campaignMode,
    runKind,
    weapons: [p1Weapon as LaunchRunSpecV4['weapons'][0], p2Weapon as LaunchRunSpecV4['weapons'][1]],
    startSectorId,
    startSegmentIndex,
    maxSectorIndex,
    startWeaponLevel,
    practicePhase,
    practiceBossId: practiceBossId as LaunchRunSpecV4['practiceBossId'],
    threatRank,
    arcadePure,
    doctrineKits: doctrineKits as LaunchRunSpecV4['doctrineKits'],
    practiceSnapshot,
    initialAutofire,
  };
}

export function encodeReplayBinary(replay: ReplayFileV4): Uint8Array {
  // FSHK stores only runSeed. Reject disagreement before the launch seed would be lost.
  if (replay.launchSpec.seed !== replay.runSeed || (replay.runSeed >>> 0) !== replay.runSeed) {
    throw new Error('FSHK: launch seed must match the u32 runSeed');
  }
  if (replay.launchSpec.mode === 'coop' && replay.launchSpec.weapons[1] === null) {
    throw new Error('FSHK: coop launch without a P2 weapon');
  }
  if (!isValidInputStream(replay.inputs)) throw new Error('FSHK: replay inputs must be a paired u16 stream');
  for (const cmd of replay.draftCommands) {
    const action: unknown = cmd.action;
    if (!isValidDraftCommand(cmd)) throw new Error(`FSHK: invalid draft command '${String(action)}'`);
  }
  const w = new ByteWriter();
  for (const m of MAGIC) w.u8(m);
  w.u16(REPLAY_FORMAT_VERSION);
  w.u16(replay.simSchemaVersion);
  w.u32(replay.contentHash);
  w.u32(replay.runSeed);
  writeLaunchSpec(w, replay.launchSpec);
  w.u32(replay.finalSectorIndex);
  const ticks = divTrunc(replay.inputs.length, 2);
  w.u32(ticks);
  for (let t = 0; t < ticks; t++) w.u16(replay.inputs[2 * t] ?? 0);
  for (let t = 0; t < ticks; t++) w.u16(replay.inputs[2 * t + 1] ?? 0);
  w.u32(replay.draftCommands.length);
  for (const cmd of replay.draftCommands) {
    w.u32(cmd.atTick);
    w.u8(cmd.pilot);
    w.u8(DRAFT_ACTIONS.indexOf(cmd.action));
  }
  w.u32(replay.checkpointHashes.length);
  for (const cp of replay.checkpointHashes) {
    w.u32(cp.tick);
    w.u32(cp.hash);
  }
  w.u32(replay.finalStateHash);
  return w.toBytes();
}

export function decodeReplayBinary(bytes: Uint8Array): ReplayFileV4 {
  const r = new ByteReader(bytes);
  for (const m of MAGIC) {
    if (r.u8() !== m) throw new Error('FSHK: bad magic');
  }
  const formatVersion = r.u16();
  if (formatVersion >= 1 && formatVersion <= 3) throw new Error(`FSHK: ReplayFileV${formatVersion} is unsupported (expected format version 4)`);
  if (formatVersion !== REPLAY_FORMAT_VERSION) throw new Error(`FSHK: unsupported format version ${formatVersion}`);
  const simSchemaVersion = r.u16();
  if (simSchemaVersion !== SIM_SCHEMA_VERSION) throw new Error(`FSHK: unsupported sim schema ${simSchemaVersion}`);
  const contentHash = r.u32();
  const runSeed = r.u32();
  const launchSpec = { ...readLaunchSpec(r), seed: runSeed };
  const finalSectorIndex = r.u32();
  // Bounds-check the tick count BEFORE allocating the input array (never trust a corrupt length prefix).
  const ticks = r.u32();
  if (ticks > MAX_REPLAY_TICKS) throw new Error(`FSHK: replay length ${ticks} ticks exceeds the ${MAX_REPLAY_TICKS} tick ceiling`);
  const inputsBytes = ticks * 4;
  if (r.remaining < inputsBytes + 4) throw new Error('FSHK: truncated replay');
  const inputs: number[] = new Array<number>(2 * ticks);
  for (let t = 0; t < ticks; t++) inputs[2 * t] = r.u16();
  for (let t = 0; t < ticks; t++) inputs[2 * t + 1] = r.u16();
  const draftCommands: DraftCommand[] = [];
  const commandCount = r.u32();
  for (let i = 0; i < commandCount; i++) {
    const atTick = r.u32();
    const pilotRaw = r.u8();
    if (pilotRaw !== 0 && pilotRaw !== 1) throw new Error(`FSHK: invalid pilot ${pilotRaw} at command ${i}`);
    const action = DRAFT_ACTIONS[r.u8()];
    if (action === undefined) throw new Error(`FSHK: unknown draft action at command ${i}`);
    draftCommands.push({ atTick, pilot: pilotRaw, action });
  }
  const checkpointHashes: ReplayCheckpointV4[] = [];
  const checkpointCount = r.u32();
  for (let i = 0; i < checkpointCount; i++) checkpointHashes.push({ tick: r.u32(), hash: r.u32() });
  const finalStateHash = r.u32();
  if (!r.exhausted) throw new Error('FSHK: trailing bytes');
  const replay: ReplayFileV4 = {
    formatVersion: REPLAY_FORMAT_VERSION,
    simSchemaVersion,
    contentHash,
    runSeed,
    launchSpec,
    finalSectorIndex,
    inputs,
    draftCommands,
    checkpointHashes,
    finalStateHash,
  };
  if (!isValidCheckpointStream(checkpointHashes, ticks)) throw new Error('FSHK: checkpoint ticks must be strictly monotonic and in range');
  return replay;
}

/* ------------------------------------------------------------------ */
/* Shared launch-spec -> WorldState / ReplayHeader helpers             */
/* ------------------------------------------------------------------ */

/**
 * Single shared world-construction path for live `launchSortie`, `resumeCheckpoint`
 * and `buildWorldFromReplay` (replay reconstruction).
 */
export function buildWorldFromLaunchSpec(
  spec: LaunchRunSpecV4,
  registry: ContentRegistry,
  contentHash: number = registry.contentHash,
): WorldState {
  const rules = worldRulesFromLaunchSpec(spec, registry);
  const world = createWorldState(worldInitFromLaunchSpec(spec, registry, contentHash));
  initSectorTimeline(world, spec.startSectorId, rules.startSectorIndex, registry, spec.startSegmentIndex);
  return world;
}

/** Builds a `ReplayHeader` directly from a frozen `LaunchRunSpecV4`. */
export function replayHeaderFromLaunchSpec(spec: LaunchRunSpecV4, contentHash: number): ReplayHeader {
  return {
    simSchemaVersion: SIM_SCHEMA_VERSION,
    contentHash,
    runSeed: spec.seed >>> 0,
    launchSpec: copyLaunchSpec(spec),
    finalSectorIndex: spec.maxSectorIndex,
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
  /** Descriptive failure reason (e.g. rejected draft command). */
  readonly reason?: string;
}

export interface ReplayStepFn {
  (world: WorldState, p1Mask: number, p2Mask: number): void;
}

export interface ReplayWorldFn {
  (replay: ReplayFileV4): WorldState;
}

export interface ReplayDraftFn {
  (world: WorldState, cmd: DraftCommand): boolean | void;
}

/**
 * Re-simulates from tick 0.
 *  - Validates every command's pilot, action, monotonic non-negative tick and in-range bound
 *    (`atTick <= ticks`), and strictly monotonic in-range checkpoints.
 *  - Applies ALL commands stamped with `atTick === tick` in recorded order (including chained
 *    tick-0 commands) BEFORE checking checkpoint hashes at that tick; a rejected command fails.
 *  - Requires complete consumption of `draftCommands` (zero trailing unapplied commands).
 *  - Compares `finalStateHash` after the last tick (and any end-of-replay commands).
 */
export function verifyReplay(
  replay: ReplayFileV4,
  stepFn: ReplayStepFn,
  createWorldFn: ReplayWorldFn,
  applyDraftFn?: ReplayDraftFn,
  expectedContentHash?: number,
): ReplayVerifyResult {
  const fail = (tick: number, expectedHash: number, actualHash: number, reason?: string): ReplayVerifyResult =>
    reason !== undefined
      ? { ok: false, mismatchTick: tick, expectedHash, actualHash, reason }
      : { ok: false, mismatchTick: tick, expectedHash, actualHash };
  if (replay.simSchemaVersion !== SIM_SCHEMA_VERSION || replay.formatVersion !== REPLAY_FORMAT_VERSION) {
    return fail(0, replay.finalStateHash, 0);
  }
  if (expectedContentHash !== undefined && (replay.contentHash >>> 0) !== (expectedContentHash >>> 0)) {
    return fail(
      0,
      replay.finalStateHash,
      0,
      `incompatible content hash (replay=${replay.contentHash >>> 0}, expected=${expectedContentHash >>> 0})`,
    );
  }
  if (!isLaunchRunSpecV4(replay.launchSpec) || replay.runSeed !== replay.launchSpec.seed || (replay.runSeed >>> 0) !== replay.runSeed) {
    const first = replay.checkpointHashes[0];
    return fail(0, first?.tick === 0 ? first.hash : replay.finalStateHash, 0, 'invalid launch spec or mismatched runSeed');
  }
  if (!isValidInputStream(replay.inputs)) {
    return fail(0, replay.finalStateHash, 0, 'input stream is not a paired u16 mask sequence');
  }
  const ticks = divTrunc(replay.inputs.length, 2);
  const commands = replay.draftCommands;
  const checkpoints = replay.checkpointHashes;
  // Pre-validate command stream ordering, pilot, action, and bounds.
  let prevCmdTick = 0;
  for (let i = 0; i < commands.length; i++) {
    const cmd = commands[i] as DraftCommand;
    if (!isNonNegativeInt(cmd.atTick)) {
      return fail(0, replay.finalStateHash, 0, `invalid command tick at index ${i}`);
    }
    if (cmd.pilot !== 0 && cmd.pilot !== 1) {
      return fail(cmd.atTick, replay.finalStateHash, 0, `invalid command pilot '${String(cmd.pilot)}' at tick ${cmd.atTick}`);
    }
    if (!isDraftAction(cmd.action)) {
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
  if (!isValidCheckpointStream(checkpoints, ticks)) {
    return fail(0, replay.finalStateHash, 0, 'checkpoint ticks must be strictly monotonic and inside the replay length');
  }

  const world = createWorldFn(replay);
  if ((replay.contentHash >>> 0) !== (world.contentHash >>> 0)) {
    return fail(
      0,
      replay.finalStateHash,
      0,
      `incompatible content hash (replay=${replay.contentHash >>> 0}, world=${world.contentHash >>> 0})`,
    );
  }
  let nextCommand = 0;
  let nextCheckpoint = 0;
  for (let tick = 0; ; tick++) {
    while (nextCommand < commands.length && (commands[nextCommand] as DraftCommand).atTick === tick) {
      const cmd = commands[nextCommand++] as DraftCommand;
      if (applyDraftFn === undefined) {
        return fail(cmd.atTick, 0, 0, `draft command '${cmd.action}' (pilot ${cmd.pilot}) at tick ${cmd.atTick} rejected: no handler`);
      }
      const applied = applyDraftFn(world, cmd);
      if (applied === false) {
        return fail(
          cmd.atTick,
          0,
          computeStateHash(world),
          `rejected draft command '${cmd.action}' (pilot ${cmd.pilot}) at tick ${cmd.atTick}`,
        );
      }
    }
    while (nextCheckpoint < checkpoints.length && (checkpoints[nextCheckpoint] as ReplayCheckpointV4).tick <= tick) {
      const cp = checkpoints[nextCheckpoint++] as ReplayCheckpointV4;
      const actual = computeStateHash(world);
      if (actual !== cp.hash) return fail(cp.tick, cp.hash, actual);
    }
    if (tick >= ticks) break;
    if (world.phase === 'GameOver' || world.phase === 'Victory') {
      return fail(tick, replay.finalStateHash, computeStateHash(world), 'surplus input after terminal phase');
    }
    stepFn(world, replay.inputs[2 * tick] ?? 0, replay.inputs[2 * tick + 1] ?? 0);
  }
  if (nextCommand < commands.length) {
    const leftover = commands[nextCommand] as DraftCommand;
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
