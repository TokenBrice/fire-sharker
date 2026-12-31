import { afterEach, expect, it, vi } from 'vitest';
import { HEARTBEAT_INTERVAL_MS, OnlineRoom, roomEndpoint, WATCHDOG_MS } from '../../src/platform/onlineRoom';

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

const seat = { type: 'seat', pilot: 1, code: 'ABCDEF12', token: 'guest', received: 0 };
const choice = { weapon: 'wpn_spread', autofire: true };
const playing = {
  type: 'state', campaign: 'core', ready: [choice, choice], connected: [true, true],
  held: [false, false], start: { seed: 7 },
};
const draft = { type: 'event', kind: 'draft', id: 1, pilot: 0, action: 'pick_0', tick: 0 };
const input = { type: 'event', kind: 'input', id: 1, pilot: 0, mask: 4, tick: 0 };

function startRoom(launch = true) {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', Socket);
  const callbacks = { changed: vi.fn(), draftAvailable: vi.fn(), ended: vi.fn(), launch: vi.fn() };
  const room = new OnlineRoom('ws://localhost/coop', 'test', '', 'core', callbacks);
  room.connect();
  const ws = Socket.latest;
  if (launch) {
    ws.onopen();
    ws.receive(seat);
    ws.receive(playing);
  }
  return { room, ws, ...callbacks };
}

it('has no implicit room endpoint outside a browser', () => {
  vi.stubGlobal('location', undefined);
  vi.stubEnv('VITE_COOP_URL', '');
  try {
    expect(roomEndpoint()).toBeNull();
  } finally {
    vi.unstubAllEnvs();
  }
});

it.each([
  ['http://localhost:4173/', 'ws://localhost:4173/coop'],
  ['https://192.168.1.20:4173/', 'wss://192.168.1.20:4173/coop'],
  ['https://tokenbrice.github.io/fire-sharker/', null],
  ['http://tauri.localhost/', null],
  ['https://tauri.localhost/', null],
  ['tauri://localhost/', null],
])('resolves the room endpoint of %s as %s', (page, endpoint) => {
  // Node parses `tauri:` as a non-special scheme, but still fills `hostname` and `protocol` as WebKit does.
  vi.stubGlobal('location', new URL(page));
  vi.stubEnv('VITE_COOP_URL', '');
  try {
    expect(roomEndpoint()).toBe(endpoint);
    vi.stubEnv('VITE_COOP_URL', 'wss://relay.example/coop');
    expect(roomEndpoint()).toBe('wss://relay.example/coop');
  } finally {
    vi.unstubAllEnvs();
  }
});

it('has no implicit room endpoint in a Tauri window, whatever its origin', () => {
  const noop = () => undefined;
  vi.stubGlobal('location', new URL('http://localhost:4173/'));
  vi.stubGlobal('__TAURI__', {
    core: { invoke: noop },
    window: { getCurrentWindow: () => ({ setFullscreen: noop, isFullscreen: noop, destroy: noop, onCloseRequested: noop }) },
  });
  vi.stubEnv('VITE_COOP_URL', '');
  try {
    expect(roomEndpoint()).toBeNull();
  } finally {
    vi.unstubAllEnvs();
  }
});

it('stops retrying after 120 seconds when the relay keeps seating the pilot but never sends state', () => {
  const { ws, room, ended } = startRoom();
  ws.close();
  const deadline = room.view.reconnectUntil!;
  expect(deadline).toBe(Date.now() + 120_000);
  let attempts = 0;
  while (room.view.status === 'reconnecting' && attempts < 500) {
    vi.advanceTimersByTime(1000);
    if (room.view.status !== 'reconnecting') break;
    attempts++;
    expect(room.view.reconnectUntil).toBe(deadline);
    Socket.latest.onopen();
    Socket.latest.receive(seat);
    Socket.latest.close();
  }
  expect(room.view.status).toBe('ended');
  expect(ended).toHaveBeenCalledExactlyOnceWith('Connection timed out. Create a new room.');
  expect(Date.now()).toBe(deadline);
  expect(vi.getTimerCount()).toBe(0);
});

it('gives up within 120 seconds when a seated relay answers pings but never sends state', () => {
  const { ws, room, ended } = startRoom();
  ws.close();
  const deadline = room.view.reconnectUntil!;
  let opened: Socket = ws;
  for (let second = 1; second <= 300 && room.view.status === 'reconnecting'; second++) {
    vi.advanceTimersByTime(1000);
    if (room.view.status !== 'reconnecting') break;
    if (Socket.latest !== opened) {
      opened = Socket.latest;
      opened.onopen();
      opened.receive(seat);
    }
    if (second % 10 === 0 && opened.readyState === Socket.OPEN) opened.receive({ type: 'pong', t: 0 });
  }
  expect(ended).toHaveBeenCalledExactlyOnceWith('Connection timed out. Create a new room.');
  expect(Date.now()).toBeLessThanOrEqual(deadline);
  expect(Socket.all.every((socket) => socket.readyState !== Socket.OPEN)).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

it('allows eight seconds between seat and state, then keeps the seated transport open', () => {
  const { ws, room } = startRoom(false);
  ws.onopen();
  vi.advanceTimersByTime(7000);
  ws.receive(seat);
  vi.advanceTimersByTime(7000);
  // A repeated seat must not extend the deadline.
  ws.receive(seat);
  ws.receive(playing);
  vi.advanceTimersByTime(10_000);
  expect(ws.closeCalls).toBe(0);
  room.close();

  const stalled = startRoom(false);
  stalled.ws.onopen();
  stalled.ws.receive(seat);
  vi.advanceTimersByTime(7000);
  stalled.ws.receive(seat);
  vi.advanceTimersByTime(1000);
  expect(stalled.ws.closeCalls).toBe(1);
  expect(stalled.room.view.status).toBe('reconnecting');
  stalled.room.close();
});

it('starts a fresh retry budget once state arrives', () => {
  const { ws, room } = startRoom();
  ws.close();
  vi.advanceTimersByTime(1000);
  Socket.latest.onopen();
  Socket.latest.receive(seat);
  Socket.latest.receive(playing);
  vi.advanceTimersByTime(5000);
  Socket.latest.close();
  expect(room.view.reconnectUntil).toBe(Date.now() + 120_000);
  room.close();
});

it.each([playing, draft, { type: 'ack', seq: 0 }])('rejects $type before receiving a seat', (packet) => {
  const { ws, room, ended, launch, draftAvailable } = startRoom(false);
  ws.onopen();
  ws.receive(packet);
  expect(room.view.status).toBe('ended');
  expect(ended).toHaveBeenCalledWith('Invalid room response.');
  expect(launch).not.toHaveBeenCalled();
  expect(draftAvailable).not.toHaveBeenCalled();
});

it.each([playing, draft, { type: 'ack', seq: 0 }])('rejects $type on a reconnected transport before its own seat', (packet) => {
  const { ws, room, ended, launch, draftAvailable } = startRoom();
  launch.mockClear();
  ws.close();
  vi.advanceTimersByTime(1000);
  const retry = Socket.latest;
  expect(retry).not.toBe(ws);
  retry.onopen();
  retry.receive(packet);
  expect(room.view.status).toBe('ended');
  expect(room.blocked).toBe(true);
  expect(ended).toHaveBeenCalledWith('Invalid room response.');
  expect(launch).not.toHaveBeenCalled();
  expect(draftAvailable).not.toHaveBeenCalled();
});

it('plays on once the reconnected transport is seated', () => {
  const { ws, room, ended } = startRoom();
  ws.close();
  vi.advanceTimersByTime(1000);
  Socket.latest.onopen();
  Socket.latest.receive({ type: 'pong', t: 0 });
  Socket.latest.receive(seat);
  expect(room.blocked).toBe(true);
  Socket.latest.receive(playing);
  expect(room.view.status).toBe('playing');
  expect(room.blocked).toBe(false);
  expect(ended).not.toHaveBeenCalled();
  room.close();
});

it.each([{ pilot: 0 }, { code: 'OTHER123' }])('refuses a changed seat after launch (%o)', (change) => {
  const { ws, room, ended } = startRoom();
  ws.receive({ ...seat, ...change });
  expect(ended).toHaveBeenCalledWith('Invalid room response.');
  expect(room.view).toMatchObject({ status: 'ended', pilot: seat.pilot, code: seat.code });
});

it('retries pending input when replay send throws and closes the failed transport', () => {
  const { room, ws, ended } = startRoom();
  room.frame(0, () => 3);
  ws.close();
  vi.advanceTimersByTime(1000);
  const failed = Socket.latest;
  failed.onopen();
  vi.spyOn(failed, 'send').mockImplementationOnce(() => { throw new Error('send failed'); });
  expect(() => failed.receive(seat)).not.toThrow();
  expect(failed.closeCalls).toBe(1);
  expect(room.view.status).toBe('reconnecting');
  expect(ended).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1000);
  const retry = Socket.latest;
  retry.onopen();
  retry.receive(seat);
  expect(retry.packets.at(-1)).toEqual({ type: 'input', tick: 0, seq: 1, mask: 3 });
  room.close();
});

it('closes exactly once and cancels timers when the leave send throws', () => {
  const { room, ws, ended } = startRoom();
  vi.spyOn(ws, 'send').mockImplementationOnce(() => { throw new Error('closed'); });
  expect(() => room.close()).not.toThrow();
  room.close();
  expect(ws.closeCalls).toBe(1);
  expect(vi.getTimerCount()).toBe(0);
  expect(ended).not.toHaveBeenCalled();
});

it('samples successfully before advancing the input tick or starting the RTT probe', () => {
  const { room, ws } = startRoom();
  expect(() => room.frame(0, () => { throw new Error('poll'); })).toThrow('poll');
  vi.advanceTimersByTime(1000);
  room.frame(0, () => 7);
  expect(ws.packets.at(-1)).toEqual({ type: 'input', tick: 0, mask: 7, seq: 1 });
  vi.advanceTimersByTime(50);
  ws.receive({ type: 'ack', seq: 1 });
  expect(room.view.rttMs).toBe(50);
  room.close();
});

it('continues retrying after a transient WebSocket constructor exception', () => {
  const { room, ws, ended } = startRoom();
  ws.close();
  vi.stubGlobal('WebSocket', class { constructor() { throw new Error('offline'); } });
  vi.advanceTimersByTime(1000);
  expect(room.view.status).toBe('reconnecting');
  expect(ended).not.toHaveBeenCalled();
  vi.stubGlobal('WebSocket', Socket);
  vi.advanceTimersByTime(1000);
  expect(Socket.latest).not.toBe(ws);
  Socket.latest.onopen();
  Socket.latest.receive(seat);
  Socket.latest.receive(playing);
  expect(room.view.status).toBe('playing');
  room.close();
});

it('gives a slow open a fresh eight seconds to seat, bounded by reconnect expiry', () => {
  const { ws, room, ended } = startRoom(false);
  vi.advanceTimersByTime(7900);
  ws.onopen();
  vi.advanceTimersByTime(7999);
  expect(ws.closeCalls).toBe(0);
  ws.receive(seat);
  ws.close();
  vi.advanceTimersByTime(1000);
  const retry = Socket.latest;
  vi.setSystemTime(room.view.reconnectUntil! - 500);
  retry.onopen();
  vi.advanceTimersByTime(499);
  expect(ended).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(retry.closeCalls).toBe(1);
  expect(ended).toHaveBeenCalledWith(expect.stringContaining('timed out'));
  expect(vi.getTimerCount()).toBe(0);
});

it.each(['queued', 'late'])('ends on a %s past-tick draft without applying it', (when) => {
  const { ws, room, ended } = startRoom();
  if (when === 'queued') ws.receive(draft);
  expect(room.takeDrafts(1)).toEqual([]);
  if (when === 'late') ws.receive(draft);
  expect(room.takeDrafts(1)).toEqual([]);
  expect(ended).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('out of sync'));
  expect(ws.closeCalls).toBe(1);
  expect(room.view.status).toBe('ended');
});

it('prunes queued past inputs and ignores late masks while advancing the event cursor', () => {
  const { ws, room } = startRoom();
  ws.receive(input);
  ws.receive({ ...input, id: 2, pilot: 1 });
  room.takeDrafts(1);
  expect(room.frame(0, () => 0)).toBeNull();
  ws.receive({ ...input, id: 3 });
  ws.receive({ ...input, id: 4, pilot: 1 });
  expect(room.frame(0, () => 0)).toBeNull();
  ws.receive({ ...input, id: 5, tick: 1 });
  ws.receive({ ...input, id: 6, pilot: 1, tick: 1 });
  expect(room.frame(1, () => 0)).toEqual([4, 4]);
  room.close();
});
