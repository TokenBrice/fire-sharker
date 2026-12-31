import type { WeaponId } from '@content/types';
import { DRAFT_ACTION_CODE, type DraftAction } from '@content/v07SimTypes';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { isTauriRuntime } from './tauriBridge';

export const HEARTBEAT_INTERVAL_MS = 10_000;
export const WATCHDOG_MS = 20_000;

const VALID_WEAPONS: ReadonlySet<string> = new Set(WEAPON_PLANE_ORDER);
const DESYNC_MESSAGE = 'The games fell out of sync. Create a new room.';
const KNOWN_PACKET_TYPES = new Set(['pong', 'end', 'seat', 'ack', 'event', 'state']);

type Pilot = 0 | 1;
type Pair<T> = [T, T];
type Choice = { weapon: WeaponId; autofire: boolean };
type Campaign = 'core' | 'classic';
type State = {
  type: 'state';
  finished?: Pair<boolean>;
  reconnectMs?: number | null;
  campaign: Campaign;
  connected: Pair<boolean>;
  held: Pair<boolean>;
  ready: Pair<Choice | null>;
  start: { seed: number } | null;
};
type Event = { type: 'event'; id: number; pilot: Pilot; tick: number } & (
  { kind: 'input'; mask: number } | { kind: 'draft'; action: DraftAction }
);
type Packet =
  | State
  | Event
  | { type: 'seat'; code: string; token: string; received: number; pilot: Pilot }
  | { type: 'end'; reason: string }
  | { type: 'ack'; seq: number }
  | { type: 'pong'; t?: number };
export type OnlineView = {
  code: string;
  finished: Pair<boolean>;
  rttMs: number | null;
  reconnectUntil: number | null;
  pilot: Pilot;
  campaign: Campaign;
  connected: Pair<boolean>;
  ready: Pair<Choice | null>;
  held: Pair<boolean>;
  status: 'connecting' | 'lobby' | 'playing' | 'reconnecting' | 'ended';
  message: string;
};
type Callbacks = {
  changed(): void;
  launch(seed: number, campaign: Campaign, choices: Pair<Choice>): void;
  draftAvailable(): void;
  ended(message: string): void;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isPilot(value: unknown): value is Pilot {
  return value === 0 || value === 1;
}

function isNonNegInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isBoolPair(value: unknown): value is Pair<boolean> {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === 'boolean' &&
    typeof value[1] === 'boolean'
  );
}

function isChoice(value: unknown): value is Choice {
  return (
    isRecord(value) &&
    typeof value.weapon === 'string' &&
    VALID_WEAPONS.has(value.weapon) &&
    typeof value.autofire === 'boolean'
  );
}

function isReadyPair(value: unknown): value is Pair<Choice | null> {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    (value[0] === null || isChoice(value[0])) &&
    (value[1] === null || isChoice(value[1]))
  );
}

function isStart(value: unknown): value is { seed: number } | null {
  return value === null || (isRecord(value) && isNonNegInt(value.seed));
}

function validatePacket(
  raw: Record<string, unknown>,
): { status: 'ok'; packet: Packet } | { status: 'unknown' } | { status: 'invalid' } {
  const type = raw.type;
  if (typeof type !== 'string') return { status: 'invalid' };
  if (!KNOWN_PACKET_TYPES.has(type)) return { status: 'unknown' };

  switch (type) {
    case 'pong':
      if (raw.t !== undefined && (typeof raw.t !== 'number' || !Number.isFinite(raw.t))) {
        return { status: 'invalid' };
      }
      return { status: 'ok', packet: raw as Packet };
    case 'end':
      if (typeof raw.reason !== 'string') return { status: 'invalid' };
      return { status: 'ok', packet: raw as Packet };
    case 'seat':
      if (
        typeof raw.code !== 'string' ||
        raw.code.length === 0 ||
        typeof raw.token !== 'string' ||
        raw.token.length === 0 ||
        !isPilot(raw.pilot) ||
        !isNonNegInt(raw.received)
      ) {
        return { status: 'invalid' };
      }
      return { status: 'ok', packet: raw as Packet };
    case 'ack':
      if (!isNonNegInt(raw.seq)) return { status: 'invalid' };
      return { status: 'ok', packet: raw as Packet };
    case 'event':
      if (!isNonNegInt(raw.id) || !isPilot(raw.pilot) || !isNonNegInt(raw.tick)) {
        return { status: 'invalid' };
      }
      if (raw.kind === 'input') {
        if (!isNonNegInt(raw.mask) || raw.mask > 65535) return { status: 'invalid' };
        return { status: 'ok', packet: raw as Packet };
      }
      if (raw.kind === 'draft') {
        if (typeof raw.action !== 'string' || !Object.hasOwn(DRAFT_ACTION_CODE, raw.action)) {
          return { status: 'invalid' };
        }
        return { status: 'ok', packet: raw as Packet };
      }
      return { status: 'invalid' };
    case 'state':
      if (
        (raw.campaign !== 'core' && raw.campaign !== 'classic') ||
        !isBoolPair(raw.connected) ||
        !isBoolPair(raw.held) ||
        !isReadyPair(raw.ready) ||
        !isStart(raw.start) ||
        (raw.start !== null && (raw.ready[0] === null || raw.ready[1] === null)) ||
        (raw.finished !== undefined && !isBoolPair(raw.finished)) ||
        (raw.reconnectMs !== undefined &&
          raw.reconnectMs !== null &&
          (typeof raw.reconnectMs !== 'number' || !Number.isFinite(raw.reconnectMs) || raw.reconnectMs < 0))
      ) {
        return { status: 'invalid' };
      }
      return { status: 'ok', packet: raw as Packet };
    default:
      return { status: 'unknown' };
  }
}

/** The relay URL, or `null` where rooms are unavailable. Static and packaged desktop hosts serve no `/coop`. */
export function roomEndpoint(): string | null {
  const configured = import.meta.env?.VITE_COOP_URL;
  if (configured) return configured;
  if (typeof location === 'undefined' || location.hostname.endsWith('.github.io')) return null;
  // Packaged desktop pages load from `tauri://localhost`, or `http(s)://tauri.localhost` on Windows.
  if (isTauriRuntime() || location.hostname === 'tauri.localhost' || !location.protocol.startsWith('http')) return null;
  return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/coop';
}

// Each browser advances only after the relay has ordered both masks for the same tick.
// A small bounded lookahead keeps a round trip off the critical path on normal links.
export class OnlineRoom {
  view: OnlineView;
  private socket: WebSocket | null = null;
  private token = '';
  /** The current transport delivered a valid seat. A reconnect starts over, whatever the earlier one received. */
  private connectionSeated = false;
  private cursor = 0;
  private seq = 0;
  private nextInput = 0;
  private currentTick = 0;
  private measuredRtt = 50;
  private probe: { seq: number; at: number } | null = null;
  private draftPending = false;
  private launched = false;
  private result: { type: 'finished'; tick: number | undefined; finalStateHash: number | undefined } | null = null;
  private timeout: ReturnType<typeof setTimeout> | undefined;
  private heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  private watchdogTimer: ReturnType<typeof setTimeout> | undefined;
  private retryUntil = 0;
  private pending = new Map<number, string>();
  private inputs = [new Map<number, number>(), new Map<number, number>()] as const;
  private drafts: Extract<Event, { kind: 'draft' }>[] = [];

  constructor(
    private endpoint: string,
    private version: string,
    code: string,
    campaign: Campaign,
    private callbacks: Callbacks,
  ) {
    this.view = {
      code,
      campaign,
      pilot: 0,
      ready: [null, null],
      connected: [false, false],
      held: [false, false],
      finished: [false, false],
      rttMs: null,
      reconnectUntil: null,
      status: 'connecting',
      message: 'Connecting to room…',
    };
  }

  private buildEndpoint(): string {
    if (!this.view.code) return this.endpoint;
    try {
      const url = new URL(this.endpoint);
      url.searchParams.set('code', this.view.code);
      return url.toString();
    } catch {
      const sep = this.endpoint.includes('?') ? '&' : '?';
      return this.endpoint + sep + 'code=' + encodeURIComponent(this.view.code);
    }
  }

  private clearTimers() {
    clearTimeout(this.timeout);
    this.timeout = undefined;
    clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = undefined;
    clearTimeout(this.watchdogTimer);
    this.watchdogTimer = undefined;
  }

  private armWatchdog(ws: WebSocket) {
    clearTimeout(this.watchdogTimer);
    this.watchdogTimer = setTimeout(() => {
      if (this.socket !== ws) return;
      ws.close();
      if (this.socket === ws) this.handleDisconnect(ws);
    }, WATCHDOG_MS);
  }

  private armHandshakeTimeout(ws: WebSocket) {
    clearTimeout(this.timeout);
    const remaining = this.retryUntil ? this.retryUntil - Date.now() : 8000;
    this.timeout = setTimeout(() => {
      if (this.socket !== ws) return;
      ws.close();
      if (this.socket === ws) this.handleDisconnect(ws);
    }, Math.max(0, Math.min(8000, remaining)));
  }

  private handleDisconnect(ws: WebSocket | null) {
    if (this.socket !== ws) return;
    this.clearTimers();
    this.socket = null;
    if (!this.token) {
      this.end('Room service unavailable. Check the connection and try again.');
      return;
    }
    if (!this.retryUntil) this.retryUntil = Date.now() + 120000;
    if (Date.now() >= this.retryUntil) {
      this.end('Connection timed out. Create a new room.');
      return;
    }
    this.probe = null;
    this.view = {
      ...this.view,
      status: 'reconnecting',
      reconnectUntil: this.retryUntil,
      message: 'Reconnecting to your room…',
    };
    this.timeout = setTimeout(() => this.connect(), Math.min(1000, this.retryUntil - Date.now()));
    this.callbacks.changed();
  }

  connect(): void {
    if (this.retryUntil && Date.now() >= this.retryUntil) {
      this.end('Connection timed out. Create a new room.');
      return;
    }
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.buildEndpoint());
    } catch {
      if (this.token && Date.now() < this.retryUntil) this.handleDisconnect(null);
      else this.end('Could not open the room service.');
      return;
    }
    this.socket = ws;
    this.connectionSeated = false;
    this.clearTimers();
    this.armHandshakeTimeout(ws);
    // The production chunk filename is content-hashed by Vite. Old tabs on the
    // same relay must update together even when the replay schema is unchanged.
    const bundle = new URL(import.meta.url).pathname.split('/').pop();
    ws.onopen = () => {
      if (this.socket !== ws) return;
      this.armHandshakeTimeout(ws);
      this.armWatchdog(ws);
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = setInterval(() => {
        if (this.socket === ws && ws.readyState === WebSocket.OPEN) {
          this.send({ type: 'ping', t: Date.now() });
        }
      }, HEARTBEAT_INTERVAL_MS);
      this.send({
        type: 'hello',
        code: this.view.code || null,
        token: this.token || null,
        campaign: this.view.campaign,
        version: this.version + '/' + bundle,
        cursor: this.cursor,
      });
    };
    ws.onmessage = ({ data }) => {
      if (ws !== this.socket) return;
      if (typeof data !== 'string') {
        this.end('Invalid room response.');
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(data);
      } catch {
        this.end('Invalid room response.');
        return;
      }
      if (!isRecord(parsed)) {
        this.end('Invalid room response.');
        return;
      }
      const checked = validatePacket(parsed);
      if (checked.status === 'invalid') {
        this.end('Invalid room response.');
        return;
      }
      if (checked.status === 'unknown') {
        return;
      }
      const packet = checked.packet;
      if (
        (!this.connectionSeated && (packet.type === 'state' || packet.type === 'event' || packet.type === 'ack')) ||
        (packet.type === 'seat' && this.token && (packet.pilot !== this.view.pilot || packet.code !== this.view.code)) ||
        (packet.type === 'ack' && packet.seq > this.seq) ||
        (packet.type === 'seat' && packet.received > this.seq)
      ) {
        this.end('Invalid room response.');
        return;
      }
      if (packet.type !== 'end') {
        this.armWatchdog(ws);
      }
      switch (packet.type) {
        case 'pong':
          break;
        case 'end':
          this.end(packet.reason);
          break;
        case 'seat':
          // Pongs keep the watchdog quiet, so only `state` may cancel this deadline.
          if (!this.connectionSeated) this.armHandshakeTimeout(ws);
          this.connectionSeated = true;
          this.token = packet.token;
          this.view = { ...this.view, code: packet.code, pilot: packet.pilot };
          this.ack(packet.received);
          for (const raw of this.pending.values()) {
            if (!this.sendRaw(raw)) return;
          }
          // Completion is outside the sequenced input stream and may have been lost.
          if (this.result) this.send(this.result);
          break;
        case 'ack':
          this.ack(packet.seq);
          break;
        case 'event':
          if (packet.id <= this.cursor) break;
          if (packet.id !== this.cursor + 1) {
            this.end('Room history is incomplete.');
            break;
          }
          this.cursor = packet.id;
          if (packet.tick < this.currentTick) {
            if (packet.kind === 'draft') this.end(DESYNC_MESSAGE);
            break;
          }
          if (packet.kind === 'input') this.inputs[packet.pilot].set(packet.tick, packet.mask);
          else {
            if (packet.pilot === this.view.pilot) this.draftPending = false;
            this.drafts.push(packet);
            this.callbacks.draftAvailable();
          }
          break;
        case 'state': {
          // A seat alone is not recovery: a relay that drops before every `state` must run out of retries.
          this.retryUntil = 0;
          clearTimeout(this.timeout);
          this.timeout = undefined;
          const { campaign, ready, connected, held, start, finished = [false, false], reconnectMs } = packet;
          this.view = {
            ...this.view,
            campaign,
            ready,
            connected,
            held: finished.some(Boolean) ? [false, false] : held,
            finished,
            reconnectUntil: reconnectMs == null ? null : Date.now() + reconnectMs,
            status: start ? 'playing' : 'lobby',
            message: connected.every(Boolean)
              ? ''
              : start
                ? 'Waiting for your wingmate to reconnect…'
                : 'Waiting for your wingmate…',
          };
          if (start && !this.launched && ready[0] && ready[1]) {
            this.launched = true;
            this.callbacks.launch(start.seed, campaign, [ready[0], ready[1]]);
          }
          this.callbacks.changed();
          break;
        }
      }
    };
    ws.onclose = () => {
      this.handleDisconnect(ws);
    };
  }

  private ack(seq: number) {
    if (this.probe && seq >= this.probe.seq) {
      const sample = performance.now() - this.probe.at;
      this.measuredRtt = this.measuredRtt * 0.75 + Math.min(sample, 250) * 0.25;
      this.view = { ...this.view, rttMs: Math.round(this.measuredRtt) };
      this.probe = null;
    }
    for (const key of this.pending.keys()) if (key <= seq) this.pending.delete(key);
  }
  private sendRaw(raw: string): boolean {
    const ws = this.socket;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(raw);
      return true;
    } catch {
      this.handleDisconnect(ws);
      ws.close();
      return false;
    }
  }
  private send(data: object) {
    this.sendRaw(JSON.stringify(data));
  }
  private command(data: object) {
    const seq = ++this.seq;
    const raw = JSON.stringify({ ...data, seq });
    this.pending.set(seq, raw);
    this.sendRaw(raw);
  }
  finished(tick?: number, finalStateHash?: number) {
    this.result ??= { type: 'finished', tick, finalStateHash };
    this.send(this.result);
  }
  ready(weapon: WeaponId, autofire: boolean) {
    this.send({ type: 'ready', weapon, autofire });
  }
  hold(value: boolean) {
    this.send({ type: 'hold', value });
  }
  get blocked() {
    return this.view.status !== 'playing' || !this.view.connected.every(Boolean) || this.view.held.some(Boolean);
  }
  private advanceTick(tick: number): boolean {
    if (this.view.status === 'ended') return false;
    if (this.drafts.some((draft) => draft.tick < tick)) {
      this.end(DESYNC_MESSAGE);
      return false;
    }
    if (tick > this.currentTick) {
      this.currentTick = tick;
      for (const inputs of this.inputs) {
        for (const past of inputs.keys()) if (past < tick) inputs.delete(past);
      }
    }
    return true;
  }
  frame(tick: number, sample: () => number): Pair<number> | null {
    if (this.blocked || !this.advanceTick(tick)) return null;
    const horizon = Math.min(12, Math.max(3, Math.ceil(this.measuredRtt / (1000 / 60)) + 2));
    if (this.nextInput < tick + horizon) {
      const mask = sample();
      if (!this.probe && this.nextInput % 30 === 0) this.probe = { seq: this.seq + 1, at: performance.now() };
      this.command({ type: 'input', tick: this.nextInput++, mask });
    }
    const a = this.inputs[0].get(tick),
      b = this.inputs[1].get(tick);
    if (a === undefined || b === undefined) return null;
    this.currentTick = tick + 1;
    this.inputs[0].delete(tick);
    this.inputs[1].delete(tick);
    return [a, b];
  }
  hash(tick: number, hash: number) {
    this.command({ type: 'hash', tick, hash: hash >>> 0 });
  }
  pick(tick: number, action: DraftAction) {
    if (this.blocked || this.draftPending) return;
    this.draftPending = true;
    this.command({ type: 'draft', tick, action });
  }
  takeDrafts(tick: number) {
    if (!this.advanceTick(tick)) return [];
    const due = this.drafts.filter((draft) => draft.tick === tick);
    this.drafts = this.drafts.filter((draft) => draft.tick > tick);
    return due;
  }
  private end(message: string) {
    this.close(false);
    this.view = { ...this.view, status: 'ended', reconnectUntil: null, message };
    this.callbacks.ended(message);
  }
  close(notify = true) {
    this.clearTimers();
    const ws = this.socket;
    try {
      if (notify && ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'leave' }));
    } catch {
      // Leaving is best-effort and must never start a reconnect.
    } finally {
      this.socket = null;
      ws?.close();
    }
  }
}
