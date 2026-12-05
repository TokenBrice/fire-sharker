/**
 * Replay container (v1), recorder, JSON + binary codecs and verifier.
 * The `FSHK` binary container is hand-rolled (no TextEncoder/TextDecoder): fixed
 * little-endian header fields, length-prefixed UTF-8 strings, uint16 input pairs.
 */
import type { RetrofitCommand, RetrofitCommandAction, RunMode } from '@content/saveTypes';
import type { BlueprintId, ResolvedPilotLoadout, SectorId } from '@content/types';
import { SIM_SCHEMA_VERSION } from '@sim/constants';
import { divTrunc, maxInt } from '@sim/math/fixed';
import { computeStateHash, type WorldState } from './state/world';

export interface ReplayCheckpoint {
  readonly tick: number;
  readonly hash: number;
}

export interface ReplayFileV1 {
  readonly formatVersion: 1;
  readonly simSchemaVersion: number;
  readonly contentHash: number;
  /** uint32 (normalized with `>>> 0` by the recorder). */
  readonly runSeed: number;
  readonly mode: RunMode;
  readonly sectorStart: SectorId;
  readonly finalSectorIndex: number;
  readonly startWeaponLevel: 1 | 2 | 3 | 4;
  readonly initialAutofire: readonly [boolean, boolean];
  readonly initialRerolls: readonly [number, number];
  /**
   * Hangar blueprints already owned at recording time. Boss first-clear payouts branch on
   * it, so a replay only re-verifies when it carries the list itself.
   */
  readonly alreadyUnlockedBlueprints?: readonly BlueprintId[];
  readonly loadouts: readonly [ResolvedPilotLoadout, ResolvedPilotLoadout | null];
  /** Flat uint16 stream: `inputs[2 * tick]` = P1 mask, `inputs[2 * tick + 1]` = P2 mask. */
  readonly inputs: readonly number[];
  readonly retrofitCommands: readonly RetrofitCommand[];
  readonly checkpointHashes: readonly ReplayCheckpoint[];
  readonly finalStateHash: number;
}

export type ReplayHeader = Omit<
  ReplayFileV1,
  'formatVersion' | 'inputs' | 'retrofitCommands' | 'checkpointHashes' | 'finalStateHash'
>;

export class ReplayRecorder {
  private readonly header: ReplayHeader;
  private readonly inputs: number[] = [];
  private readonly retrofitCommands: RetrofitCommand[] = [];
  private readonly checkpointHashes: ReplayCheckpoint[] = [];

  constructor(header: ReplayHeader) {
    this.header = { ...header, runSeed: header.runSeed >>> 0 };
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

  finalize(finalStateHash: number): ReplayFileV1 {
    return {
      formatVersion: 1,
      simSchemaVersion: this.header.simSchemaVersion,
      contentHash: this.header.contentHash,
      runSeed: this.header.runSeed,
      mode: this.header.mode,
      sectorStart: this.header.sectorStart,
      finalSectorIndex: this.header.finalSectorIndex,
      startWeaponLevel: this.header.startWeaponLevel,
      initialAutofire: this.header.initialAutofire,
      initialRerolls: this.header.initialRerolls,
      alreadyUnlockedBlueprints: this.header.alreadyUnlockedBlueprints ?? [],
      loadouts: this.header.loadouts,
      inputs: this.inputs,
      retrofitCommands: this.retrofitCommands,
      checkpointHashes: this.checkpointHashes,
      finalStateHash,
    };
  }
}

/* ------------------------------------------------------------------ */
/* JSON codec                                                          */
/* ------------------------------------------------------------------ */

function isReplayFileV1(data: unknown): data is ReplayFileV1 {
  if (data === null || typeof data !== 'object') return false;
  const r = data as Record<string, unknown>;
  const unlocked = r['alreadyUnlockedBlueprints'];
  return (
    r['formatVersion'] === 1 &&
    typeof r['simSchemaVersion'] === 'number' &&
    typeof r['contentHash'] === 'number' &&
    typeof r['runSeed'] === 'number' &&
    (r['mode'] === 'solo' || r['mode'] === 'coop') &&
    typeof r['sectorStart'] === 'string' &&
    typeof r['finalSectorIndex'] === 'number' &&
    typeof r['startWeaponLevel'] === 'number' &&
    Array.isArray(r['initialAutofire']) &&
    Array.isArray(r['initialRerolls']) &&
    (unlocked === undefined || (Array.isArray(unlocked) && unlocked.every((id) => typeof id === 'string'))) &&
    Array.isArray(r['loadouts']) &&
    r['loadouts'].length === 2 &&
    Array.isArray(r['inputs']) &&
    Array.isArray(r['retrofitCommands']) &&
    Array.isArray(r['checkpointHashes']) &&
    typeof r['finalStateHash'] === 'number'
  );
}

export function encodeReplayJson(replay: ReplayFileV1): string {
  return JSON.stringify(replay);
}

export function decodeReplayJson(json: string): ReplayFileV1 {
  const data: unknown = JSON.parse(json);
  if (!isReplayFileV1(data)) throw new Error('decodeReplayJson: not a ReplayFileV1');
  // Older headers omit the unlock list; a replay recorded without it behaves as "nothing unlocked".
  return data.alreadyUnlockedBlueprints === undefined ? { ...data, alreadyUnlockedBlueprints: [] } : data;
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
/* Binary container `FSHK`                                             */
/* ------------------------------------------------------------------ */

const MAGIC = [0x46, 0x53, 0x48, 0x4b] as const;
const RETROFIT_ACTIONS = ['pick_0', 'pick_1', 'pick_2', 'reroll'] as const satisfies readonly RetrofitCommandAction[];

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

export function encodeReplayBinary(replay: ReplayFileV1): Uint8Array {
  const w = new ByteWriter();
  for (const m of MAGIC) w.u8(m);
  w.u16(replay.formatVersion);
  w.u16(replay.simSchemaVersion);
  w.u32(replay.contentHash);
  w.u32(replay.runSeed);
  w.u8(replay.mode === 'coop' ? 1 : 0);
  w.str(replay.sectorStart);
  w.u32(replay.finalSectorIndex);
  w.u8(replay.startWeaponLevel);
  w.u8(replay.initialAutofire[0] ? 1 : 0);
  w.u8(replay.initialAutofire[1] ? 1 : 0);
  w.u16(replay.initialRerolls[0]);
  w.u16(replay.initialRerolls[1]);
  const unlocked = replay.alreadyUnlockedBlueprints ?? [];
  w.u32(unlocked.length);
  for (const id of unlocked) w.str(id);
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
    w.u32(cmd.atTick);
    w.u8(cmd.pilot);
    const action = RETROFIT_ACTIONS.indexOf(cmd.action);
    if (action === -1) throw new Error(`FSHK: unknown retrofit action '${cmd.action}'`);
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

export function decodeReplayBinary(bytes: Uint8Array): ReplayFileV1 {
  const r = new ByteReader(bytes);
  for (const m of MAGIC) {
    if (r.u8() !== m) throw new Error('FSHK: bad magic');
  }
  const formatVersion = r.u16();
  if (formatVersion !== 1) throw new Error(`FSHK: unsupported format version ${formatVersion}`);
  const simSchemaVersion = r.u16();
  if (simSchemaVersion !== SIM_SCHEMA_VERSION) throw new Error(`FSHK: unsupported sim schema ${simSchemaVersion}`);
  const contentHash = r.u32();
  const runSeed = r.u32();
  const mode: RunMode = r.u8() === 1 ? 'coop' : 'solo';
  const sectorStart = r.str() as SectorId;
  const finalSectorIndex = r.u32();
  const startWeaponLevel = r.u8() as 1 | 2 | 3 | 4;
  if (startWeaponLevel < 1 || startWeaponLevel > 4) throw new Error(`FSHK: startWeaponLevel ${startWeaponLevel} out of range 1..4`);
  const initialAutofire: [boolean, boolean] = [r.u8() === 1, r.u8() === 1];
  const initialRerolls: [number, number] = [r.u16(), r.u16()];
  const alreadyUnlockedBlueprints: BlueprintId[] = [];
  const unlockedCount = r.u32();
  for (let i = 0; i < unlockedCount; i++) alreadyUnlockedBlueprints.push(r.str() as BlueprintId);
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
    const pilot = r.u8() as 0 | 1;
    const action = RETROFIT_ACTIONS[r.u8()];
    if (action === undefined) throw new Error(`FSHK: unknown retrofit action at command ${i}`);
    retrofitCommands.push({ atTick, pilot, action });
  }
  const checkpointHashes: ReplayCheckpoint[] = [];
  const checkpointCount = r.u32();
  for (let i = 0; i < checkpointCount; i++) checkpointHashes.push({ tick: r.u32(), hash: r.u32() });
  const finalStateHash = r.u32();
  if (!r.exhausted) throw new Error('FSHK: trailing bytes');
  return {
    formatVersion: 1,
    simSchemaVersion,
    contentHash,
    runSeed,
    mode,
    sectorStart,
    finalSectorIndex,
    startWeaponLevel,
    initialAutofire,
    initialRerolls,
    alreadyUnlockedBlueprints,
    loadouts,
    inputs,
    retrofitCommands,
    checkpointHashes,
    finalStateHash,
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
}

export interface ReplayStepFn {
  (world: WorldState, p1Mask: number, p2Mask: number): void;
}

export interface ReplayWorldFn {
  (replay: ReplayFileV1): WorldState;
}

export interface ReplayRetrofitFn {
  (world: WorldState, cmd: RetrofitCommand): void;
}

/**
 * Re-simulates from tick 0. Retrofit commands are applied before the tick they are
 * stamped with; checkpoint hashes are compared before stepping that tick; the final
 * hash is compared after the last tick.
 */
export function verifyReplay(
  replay: ReplayFileV1,
  stepFn: ReplayStepFn,
  createWorldFn: ReplayWorldFn,
  applyRetrofitFn?: ReplayRetrofitFn,
): ReplayVerifyResult {
  const fail = (tick: number, expectedHash: number, actualHash: number): ReplayVerifyResult =>
    ({ ok: false, mismatchTick: tick, expectedHash, actualHash });
  if (replay.simSchemaVersion !== SIM_SCHEMA_VERSION) {
    return fail(0, replay.finalStateHash, 0);
  }
  const world = createWorldFn(replay);
  const ticks = divTrunc(replay.inputs.length, 2);
  const commands = replay.retrofitCommands;
  const checkpoints = replay.checkpointHashes;
  let nextCommand = 0;
  let nextCheckpoint = 0;
  for (let tick = 0; ; tick++) {
    while (nextCommand < commands.length && (commands[nextCommand] as RetrofitCommand).atTick <= tick) {
      const cmd = commands[nextCommand++] as RetrofitCommand;
      if (applyRetrofitFn === undefined) return fail(cmd.atTick, 0, 0);
      applyRetrofitFn(world, cmd);
    }
    while (nextCheckpoint < checkpoints.length && (checkpoints[nextCheckpoint] as ReplayCheckpoint).tick <= tick) {
      const cp = checkpoints[nextCheckpoint++] as ReplayCheckpoint;
      const actual = computeStateHash(world);
      if (actual !== cp.hash) return fail(cp.tick, cp.hash, actual);
    }
    if (tick >= ticks) break;
    stepFn(world, replay.inputs[2 * tick] ?? 0, replay.inputs[2 * tick + 1] ?? 0);
  }
  const actual = computeStateHash(world);
  if (actual !== replay.finalStateHash) return fail(ticks, replay.finalStateHash, actual);
  return { ok: true, mismatchTick: -1, expectedHash: replay.finalStateHash, actualHash: actual };
}
