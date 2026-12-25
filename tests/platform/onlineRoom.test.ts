import { afterEach, expect, it, vi } from 'vitest';
import { HEARTBEAT_INTERVAL_MS, OnlineRoom, WATCHDOG_MS } from '../../src/platform/onlineRoom';

class Socket {
  static OPEN = 1;
  static latest: Socket;
  static all: Socket[] = [];
  static syncClose = true;
  readyState = Socket.OPEN;
  url: string;
  packets: unknown[] = [];
  closeCalls = 0;
  onopen!: () => void;
  onmessage!: (event: { data: unknown }) => void;
  onclose!: () => void;

  constructor(url: string) {
    this.url = url;
    Socket.latest = this;
    Socket.all.push(this);
  }
  send(raw: string) {
    this.packets.push(JSON.parse(raw));
  }
  receive(packet: object) {
    this.onmessage({ data: JSON.stringify(packet) });
  }
  receiveRaw(data: unknown) {
    this.onmessage({ data });
  }
  close() {
    this.closeCalls++;
    this.readyState = 3;
    if (Socket.syncClose) this.onclose();
  }
}

afterEach(() => {
  Socket.all = [];
  Socket.syncClose = true;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('drains the final input on reconnect, then resends completion after outstanding commands', () => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', Socket);
  const launch = vi.fn();
  const room = new OnlineRoom('ws://localhost/coop', 'test', 'ABCDEF12', 'core', {
    changed: vi.fn(),
    draftAvailable: vi.fn(),
    ended: vi.fn(),
    launch,
  });
  const seat = { type: 'seat', pilot: 1, code: 'ABCDEF12', token: 'guest', received: 0 };
  const choice = { weapon: 'wpn_spread', autofire: true };
  const state = {
    type: 'state',
    campaign: 'core',
    ready: [choice, choice],
    connected: [true, true],
    held: [false, false],
    start: { seed: 7 },
  };
  room.connect();
  const first = Socket.latest;
  expect(first.url).toBe('ws://localhost/coop?code=ABCDEF12');
  first.onopen();
  first.receive(seat);
  first.receive(state);
  for (let tick = 0; tick < 389; tick++) {
    for (const pilot of [0, 1]) {
      first.receive({ type: 'event', id: 2 * tick + pilot + 1, kind: 'input', tick, pilot, mask: pilot + 4 });
    }
    room.frame(tick, () => 5);
    vi.advanceTimersByTime(50);
    first.receive({ type: 'ack', seq: tick + 1 });
  }
  expect(room.frame(389, () => 5)).toBeNull();
  expect(room.view.rttMs).toBe(50);
  first.receive({ ...state, connected: [false, true], held: [true, true], reconnectMs: 90_000 });
  expect(room.view.reconnectUntil).toBe(Date.now() + 90_000);
  first.close();
  expect(room.view.reconnectUntil).toBe(Date.now() + 120_000);
  expect(room.blocked).toBe(true);

  vi.advanceTimersByTime(1000);
  const resumed = Socket.latest;
  expect(resumed.url).toBe('ws://localhost/coop?code=ABCDEF12');
  resumed.onopen();
  resumed.receive({ ...seat, received: 390 });
  for (const pilot of [0, 1]) {
    resumed.receive({ type: 'event', id: 779 + pilot, kind: 'input', tick: 389, pilot, mask: pilot + 4 });
  }
  resumed.receive({ ...state, held: [true, true], finished: [true, false] });
  expect(room.view.reconnectUntil).toBeNull();
  expect(room.frame(389, () => 0)).toEqual([4, 5]);
  room.finished(390, 0xffffffff);
  const finished = { type: 'finished', tick: 390, finalStateHash: 0xffffffff };
  expect(resumed.packets.at(-1)).toEqual(finished);
  resumed.close();

  vi.advanceTimersByTime(1000);
  const retry = Socket.latest;
  retry.onopen();
  retry.receive({ ...seat, received: 390 });
  expect(retry.packets).toMatchObject([
    { type: 'hello', cursor: 780 },
    { type: 'input', seq: 391, tick: 390 },
    finished,
  ]);
  retry.receive({ ...state, finished: [true, true] });
  expect(launch).toHaveBeenCalledTimes(1);
  room.close();
});

it('sends 10s heartbeats while held, resets watchdog on pong, and reconnects after 20s of silence', () => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', Socket);
  const changed = vi.fn();
  const ended = vi.fn();
  const room = new OnlineRoom('wss://coop.example/coop', 'test', '', 'core', {
    changed,
    draftAvailable: vi.fn(),
    ended,
    launch: vi.fn(),
  });
  room.connect();
  const first = Socket.latest;
  expect(first.url).toBe('wss://coop.example/coop');
  first.onopen();
  first.receive({ type: 'seat', pilot: 0, code: 'CAFE1234', token: 'host-tok', received: 0 });
  first.receive({
    type: 'state',
    campaign: 'core',
    ready: [
      { weapon: 'wpn_chakram', autofire: true },
      { weapon: 'wpn_beam', autofire: true },
    ],
    connected: [true, true],
    held: [true, false],
    start: { seed: 9 },
  });
  expect(room.blocked).toBe(true);

  // Even while held/paused, client sends ping every 10s and stays alive when pong arrives.
  vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
  const ping1 = first.packets.at(-1) as { type: string; t: number };
  expect(ping1.type).toBe('ping');
  expect(typeof ping1.t).toBe('number');
  first.receive({ type: 'pong', t: ping1.t });

  vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
  const ping2 = first.packets.at(-1) as { type: string; t: number };
  expect(ping2.type).toBe('ping');
  first.receive({ type: 'pong', t: ping2.t });
  expect(room.view.status).toBe('playing');

  // Simulate a half-open TCP link where ws.close() never synchronously fires onclose.
  Socket.syncClose = false;
  vi.advanceTimersByTime(WATCHDOG_MS);
  expect(first.closeCalls).toBe(1);
  expect(room.view.status).toBe('reconnecting');
  expect(ended).not.toHaveBeenCalled();

  // Reconnect includes the allocated room code query param for per-room DO routing.
  vi.advanceTimersByTime(1000);
  const second = Socket.latest;
  expect(second).not.toBe(first);
  expect(second.url).toBe('wss://coop.example/coop?code=CAFE1234');
  room.close();
});

it.each([
  ['null JSON', 'null'],
  ['JSON number', '42'],
  ['JSON array', '[]'],
  ['object without string type', '{"foo":1}'],
  ['binary/non-string payload', new Uint8Array([1, 2, 3])],
  ['incomplete state missing connected/held', JSON.stringify({ type: 'state', campaign: 'core' })],
  [
    'state with non-boolean connected array',
    JSON.stringify({
      type: 'state',
      campaign: 'core',
      connected: [true, 'yes'],
      held: [false, false],
      ready: [null, null],
      start: null,
    }),
  ],
  [
    'state with malformed finished array',
    JSON.stringify({
      type: 'state',
      campaign: 'core',
      connected: [true, true],
      held: [false, false],
      finished: [true],
      ready: [null, null],
      start: null,
    }),
  ],
  [
    'event with out-of-range pilot',
    JSON.stringify({ type: 'event', id: 1, pilot: 2, tick: 0, kind: 'input', mask: 4 }),
  ],
  [
    'event with invalid draft action',
    JSON.stringify({ type: 'event', id: 1, pilot: 0, tick: 0, kind: 'draft', action: 'hack' }),
  ],
  ['seat missing token', JSON.stringify({ type: 'seat', pilot: 0, code: 'ABCD1234', received: 0 })],
  ['seat with received above local seq', JSON.stringify({ type: 'seat', pilot: 0, code: 'ABCD1234', token: 'tok', received: 5 })],
  ['ack with unsafe integer seq (1e40)', JSON.stringify({ type: 'ack', seq: 1e40 })],
  ['ack with seq above local seq', JSON.stringify({ type: 'ack', seq: 1 })],
  [
    'state with non-null start and incomplete ready pair',
    JSON.stringify({
      type: 'state',
      campaign: 'core',
      connected: [true, true],
      held: [false, false],
      ready: [null, null],
      start: { seed: 1 },
    }),
  ],
  ['end with non-string reason', JSON.stringify({ type: 'end', reason: 123 })],
  ['pong with non-numeric timestamp', JSON.stringify({ type: 'pong', t: 'bad' })],
])('rejects malformed packet shapes cleanly without throwing (%s)', (_label, payload) => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', Socket);
  const changed = vi.fn();
  const ended = vi.fn();
  const room = new OnlineRoom('ws://localhost/coop', 'test', 'ABCD1234', 'core', {
    changed,
    draftAvailable: vi.fn(),
    ended,
    launch: vi.fn(),
  });
  room.connect();
  const ws = Socket.latest;
  ws.onopen();
  ws.receive({ type: 'seat', pilot: 0, code: 'ABCD1234', token: 'tok', received: 0 });
  changed.mockClear();
  const beforeStatus = room.view.status;
  const beforeConnected = [...room.view.connected];
  expect(() => ws.receiveRaw(payload)).not.toThrow();
  expect(ended).toHaveBeenCalledWith('Invalid room response.');
  expect(room.view.status).toBe('ended');
  expect(beforeStatus).toBe('connecting');
  expect(room.view.connected).toEqual(beforeConnected);
  expect(changed).not.toHaveBeenCalled();
});

it('ignores unknown packet types without throwing, mutating state, or resetting the silence watchdog', () => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', Socket);
  const changed = vi.fn();
  const ended = vi.fn();
  const room = new OnlineRoom('ws://localhost/coop', 'test', 'ABCD1234', 'core', {
    changed,
    draftAvailable: vi.fn(),
    ended,
    launch: vi.fn(),
  });
  room.connect();
  const ws = Socket.latest;
  ws.onopen();
  ws.receive({ type: 'seat', pilot: 0, code: 'ABCD1234', token: 'tok', received: 0 });
  ws.receive({
    type: 'state',
    campaign: 'core',
    ready: [
      { weapon: 'wpn_spread', autofire: true },
      { weapon: 'wpn_beam', autofire: true },
    ],
    connected: [true, true],
    held: [false, false],
    start: { seed: 7 },
  });
  changed.mockClear();

  // Send unknown packets periodically — they must NOT reset the 20s silence watchdog.
  Socket.syncClose = false;
  for (let i = 0; i < 3; i++) {
    vi.advanceTimersByTime(5_000);
    expect(() => ws.receive({ type: 'unknown_future_packet', payload: i })).not.toThrow();
    expect(room.view.status).toBe('playing');
    expect(changed).not.toHaveBeenCalled();
  }

  // After 20s total since the last valid packet, the silence watchdog MUST fire.
  vi.advanceTimersByTime(WATCHDOG_MS - 15_000);
  expect(ws.closeCalls).toBe(1);
  expect(room.view.status).toBe('reconnecting');
  expect(ended).not.toHaveBeenCalled();
  room.close();
});
