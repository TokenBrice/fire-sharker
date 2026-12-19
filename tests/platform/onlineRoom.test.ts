import { afterEach, expect, it, vi } from 'vitest';
import { OnlineRoom } from '../../src/platform/onlineRoom';

class Socket {
  static OPEN = 1;
  static latest: Socket;
  readyState = Socket.OPEN;
  packets: unknown[] = [];
  onopen!: () => void;
  onmessage!: (event: { data: string }) => void;
  onclose!: () => void;

  constructor() {
    Socket.latest = this;
  }
  send(raw: string) {
    this.packets.push(JSON.parse(raw));
  }
  receive(packet: object) {
    this.onmessage({ data: JSON.stringify(packet) });
  }
  close() {
    this.readyState = 3;
    this.onclose();
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('drains the final input on reconnect, then resends completion after outstanding commands', () => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', Socket);
  const launch = vi.fn();
  const room = new OnlineRoom('ws://localhost/coop', 'test', 'ABCDEF12', 'core', {
    changed: vi.fn(), draftAvailable: vi.fn(), ended: vi.fn(), launch,
  });
  const seat = { type: 'seat', pilot: 1, code: 'ABCDEF12', token: 'guest', received: 0 };
  const choice = { weapon: 'wpn_spread', autofire: true };
  const state = {
    type: 'state', campaign: 'core', ready: [choice, choice], connected: [true, true],
    held: [false, false], start: { seed: 7 },
  };
  room.connect();
  const first = Socket.latest;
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
