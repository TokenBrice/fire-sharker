import { spawn } from 'node:child_process';
import { createServer, request } from 'node:http';
import { once, on } from 'node:events';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { CODE_TO_DRAFT_ACTION } from '@content/v07SimTypes';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { OnlineRoom, WATCHDOG_MS as CLIENT_WATCHDOG_MS } from '@platform/onlineRoom';
import {
  GRACE_MS,
  IDLE_LOBBY_TTL_MS,
  RELAY_WEAPONS,
  WATCHDOG_MS,
  attachRooms,
  type AttachRoomsOptions,
  type AttachedRooms,
} from '../../server/rooms.mjs';

let server: ReturnType<typeof createServer>;
let roomsHandle: AttachedRooms;
let url: string;
let clock = 1_000_000;
const sockets = new Set<WebSocket>();

beforeEach(async () => {
  clock = 1_000_000;
  server = createServer();
  roomsHandle = attachRooms(server, undefined, { now: () => clock, sweepIntervalMs: 60_000 });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected a TCP port');
  url = 'ws://127.0.0.1:' + address.port + '/coop';
});
afterEach(async () => {
  roomsHandle.close();
  const closed = [...sockets].map(async (socket) => {
    if (socket.readyState === WebSocket.CLOSED) return;
    const done = once(socket, 'close');
    socket.terminate();
    await done;
  });
  await Promise.all([...closed, closeServer(server)]);
  for (const socket of sockets) expect(socket.readyState).toBe(WebSocket.CLOSED);
  sockets.clear();
});

async function closeServer(target: ReturnType<typeof createServer>) {
  await new Promise<void>((resolve, reject) => target.close((err) => err ? reject(err) : resolve()));
  expect(target.listening).toBe(false);
  expect(target.listenerCount('upgrade')).toBe(0);
}

async function peer(hello: object, targetUrl = url, headers: Record<string, string> = {}) {
  const socket = new WebSocket(targetUrl, { headers });
  sockets.add(socket);
  const stream = on(socket, 'message', { close: ['close'] });
  await once(socket, 'open');
  const send = (m: object) => socket.send(JSON.stringify(m));
  send({ type: 'hello', version: 'test', ...hello });
  return {
    socket,
    send,
    async read(...types: string[]): Promise<Record<string, unknown>> {
      for (;;) {
        const message = await stream.next();
        if (message.done) throw new Error('Room closed');
        const packet = JSON.parse(String(message.value[0]));
        if (types.includes(packet.type)) return packet;
      }
    },
  };
}

it('reserves both seats, rejects other builds, and restores unacknowledged input exactly once', async () => {
  const host = await peer({});
  const { code } = await host.read('seat');
  const mismatch = await peer({ code, version: 'different' });
  expect((await mismatch.read('end')).reason).toMatch(/versions differ/);
  const guest = await peer({ code });
  const { token } = await guest.read('seat');
  const extra = await peer({ code });
  expect((await extra.read('end')).reason).toMatch(/seats are taken/);
  for (const p of [host, guest]) p.send({ type: 'ready', weapon: 'wpn_flame', autofire: true });
  while (!(await guest.read('state')).start) {
    /* Both pilots must be ready. */
  }

  guest.send({ type: 'input', seq: 1, tick: 0, mask: 4 });
  expect(await host.read('event')).toMatchObject({ id: 1, pilot: 1, tick: 0 });
  guest.socket.terminate();
  await once(guest.socket, 'close');
  expect(await host.read('state')).toMatchObject({ connected: [true, false] });
  host.send({ type: 'input', seq: 1, tick: 0, mask: 8 });
  expect(await host.read('event')).toMatchObject({ id: 2, mask: 8 });
  const resumed = await peer({ code, token, cursor: 0 });
  expect(await resumed.read('seat')).toMatchObject({ pilot: 1, received: 1 });
  expect(await resumed.read('event')).toMatchObject({ id: 1, mask: 4 });
  expect(await resumed.read('event')).toMatchObject({ id: 2, mask: 8 });
  expect(await resumed.read('state')).toMatchObject({ held: [false, true] });
  resumed.send({ type: 'hold', value: false });
  resumed.send({ type: 'input', seq: 1, tick: 0, mask: 4 });
  expect(await resumed.read('ack')).toMatchObject({ seq: 1 });
  resumed.send({ type: 'input', seq: 2, tick: 1, mask: 0 });
  expect(await resumed.read('event')).toMatchObject({ id: 3, tick: 1 });

  host.send({ type: 'hash', seq: 2, tick: 0, hash: 10 });
  resumed.send({ type: 'hash', seq: 3, tick: 0, hash: 20 });
  expect((await host.read('end')).reason).toMatch(/out of sync/);
  expect((await resumed.read('end')).reason).toMatch(/out of sync/);
});

it('launches a room with every aircraft on the Flight Deck', async () => {
  expect([...RELAY_WEAPONS].sort()).toEqual([...WEAPON_PLANE_ORDER].sort());
  expect(WEAPON_PLANE_ORDER).toContain('wpn_chakram');
  for (const weapon of WEAPON_PLANE_ORDER) {
    const host = await peer({});
    const { code } = await host.read('seat');
    const guest = await peer({ code });
    await guest.read('seat');
    for (const p of [host, guest]) p.send({ type: 'ready', weapon, autofire: true });
    let state = await guest.read('state');
    while (!state.start) state = await guest.read('state');
    expect(state.ready, weapon).toEqual([{ weapon, autofire: true }, { weapon, autofire: true }]);
  }
});

it.each([
  ['an unknown aircraft', { weapon: 'wpn_unknown', autofire: true }],
  ['a missing autofire choice', { weapon: 'wpn_chakram' }],
])('rejects %s and ends the room immediately for both seated pilots', async (_label, choice) => {
  const host = await peer({});
  const { code } = await host.read('seat');
  const guest = await peer({ code });
  const { token: guestToken } = await guest.read('seat');
  host.send({ type: 'ready', ...choice });
  expect((await host.read('end')).reason).toBe('Invalid aircraft.');
  expect((await guest.read('end')).reason).toBe('Invalid aircraft.');
  expect(roomsHandle.roomCount()).toBe(0);
  const retry = await peer({ code, token: guestToken, cursor: 0 });
  expect((await retry.read('end')).reason).toMatch(/not found or expired/);
});

async function waitUntil(predicate: () => boolean, timeoutMs = 1000) {
  const deadline = performance.now() + timeoutMs;
  while (!predicate()) {
    if (performance.now() > deadline) throw new Error('Timed out waiting for condition');
    await new Promise((r) => setTimeout(r, 5));
  }
}

/** Retries `attempt` until it stops throwing. */
async function waitUntilAsync<T>(attempt: () => Promise<T>, timeoutMs = 1000): Promise<T> {
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    try {
      return await attempt();
    } catch (error) {
      if (performance.now() > deadline) throw error;
      await new Promise((r) => setTimeout(r, 5));
    }
  }
}

it('round-trips every draft action through OnlineRoom and uses the same watchdog and reconnect grace', async () => {
  expect(CLIENT_WATCHDOG_MS).toBe(WATCHDOG_MS);
  const callbacks = { changed: vi.fn(), launch: vi.fn(), draftAvailable: vi.fn(), ended: vi.fn() };
  const host = new OnlineRoom(url, 'test', '', 'core', callbacks);
  let guest: OnlineRoom | undefined;
  try {
    host.connect();
    await waitUntil(() => host.view.status === 'lobby');
    guest = new OnlineRoom(url, 'test', host.view.code, 'core', callbacks);
    guest.connect();
    await waitUntil(() => guest?.view.status === 'lobby');
    host.ready('wpn_spread', true);
    guest.ready('wpn_beam', true);
    await waitUntil(() => !host.blocked && guest?.blocked === false);

    // Exercise both private draft validators over the wire, including the sender's echo.
    for (const action of CODE_TO_DRAFT_ACTION) {
      callbacks.draftAvailable.mockClear();
      host.pick(0, action);
      await waitUntil(() => callbacks.draftAvailable.mock.calls.length === 2);
      for (const room of [host, guest]) {
        expect(room.takeDrafts(0)).toMatchObject([{ pilot: 0, action }]);
      }
    }

    vi.spyOn(Date, 'now').mockReturnValue(clock);
    roomsHandle.close();
    await waitUntil(() => host.view.status === 'reconnecting' && guest?.view.status === 'reconnecting');
    expect(host.view.reconnectUntil).toBe(clock + GRACE_MS);
    expect(callbacks.ended).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
    guest?.close(false);
    host.close(false);
  }
});

it('holds a lone host lobby for the reconnect grace, seats a guest meanwhile, then deletes it', async () => {
  const host = await peer({});
  const { code, token } = await host.read('seat');
  // A long wait before switching apps must not shorten the grace.
  for (let elapsed = 0; elapsed < IDLE_LOBBY_TTL_MS - 10_000; elapsed += 10_000) {
    clock += 10_000;
    host.send({ type: 'ping', t: clock });
    await host.read('pong');
  }
  host.socket.terminate();
  await once(host.socket, 'close');
  // The guest arrives while the host is still away and learns how long the host has left.
  let guest = await peer({ code });
  expect(await guest.read('seat')).toMatchObject({ pilot: 1 });
  expect(await guest.read('state')).toMatchObject({ connected: [false, true], reconnectMs: GRACE_MS });
  guest.socket.terminate();
  await once(guest.socket, 'close');

  clock += GRACE_MS;
  roomsHandle.sweep();
  expect(roomsHandle.roomCount()).toBe(1);
  const returned = await peer({ code, token, cursor: 0 });
  expect(await returned.read('seat')).toMatchObject({ pilot: 0, code, token });
  guest = await peer({ code });
  expect(await guest.read('seat')).toMatchObject({ pilot: 1 });
  guest.socket.terminate();
  returned.socket.terminate();
  await Promise.all([once(guest.socket, 'close'), once(returned.socket, 'close')]);

  // The relay sees each close on its own schedule, so keep the clock moving until both seats have expired.
  await waitUntil(() => {
    clock += GRACE_MS + 1;
    roomsHandle.sweep();
    return roomsHandle.roomCount() === 0;
  });
  const late = await peer({ code, token, cursor: 0 });
  expect((await late.read('end')).reason).toMatch(/not found or expired/);
});

it('expires a late host on join, before any sweep runs', async () => {
  for (const [late, accepted] of [[0, true], [1, false]] as const) {
    const host = await peer({});
    const { code, token } = await host.read('seat');
    // The guest's state packet proves that the relay has seen the host leave.
    const guest = await peer({ code });
    await guest.read('state');
    host.socket.terminate();
    while (((await guest.read('state')).connected as boolean[])[0]) { /* wait for the disconnect */ }
    for (let waited = 0; waited < GRACE_MS + late; ) {
      const step = Math.min(10_000, GRACE_MS + late - waited);
      clock += step;
      waited += step;
      guest.send({ type: 'ping', t: clock });
      await guest.read('pong');
    }
    const before = roomsHandle.roomCount();
    const returned = await peer({ code, token, cursor: 0 });
    if (accepted) {
      expect(await returned.read('seat')).toMatchObject({ pilot: 0, code, token });
      expect(roomsHandle.roomCount()).toBe(before);
    } else {
      expect((await returned.read('seat', 'end')).reason).toMatch(/not found or expired/);
      expect((await guest.read('end')).reason).toMatch(/expired after disconnection/);
      expect(roomsHandle.roomCount()).toBe(before - 1);
    }
  }
});

it('expires a lone host who returns after the grace without a sweep', async () => {
  const host = await peer({});
  const { code, token } = await host.read('seat');
  host.socket.terminate();
  await once(host.socket, 'close');
  // The relay may see the close a little later, so retry until the seat has been offline for the full grace.
  await waitUntilAsync(async () => {
    clock += GRACE_MS + 1;
    const late = await peer({ code, token, cursor: 0 });
    const packet = await late.read('seat', 'end');
    if (packet.type === 'seat') {
      late.socket.terminate();
      await once(late.socket, 'close');
    }
    expect(packet.reason).toMatch(/not found or expired/);
  });
  expect(roomsHandle.roomCount()).toBe(0);
});

it('drops a lobby at once when its host leaves on purpose', async () => {
  const host = await peer({});
  await host.read('seat');
  host.send({ type: 'leave' });
  await once(host.socket, 'close');
  expect(roomsHandle.roomCount()).toBe(0);
});

it('sweeps finished disconnected rooms', async () => {
  // Finished room drops immediately once all occupied seats are finished and disconnected.
  const host = await peer({});
  const { code } = await host.read('seat');
  const guest = await peer({ code });
  await guest.read('seat');
  host.send({ type: 'ready', weapon: 'wpn_chakram', autofire: true });
  guest.send({ type: 'ready', weapon: 'wpn_beam', autofire: true });
  while (!(await guest.read('state')).start) {
    /* wait for launch */
  }
  host.send({ type: 'finished', tick: 100, finalStateHash: 7 });
  guest.send({ type: 'finished', tick: 100, finalStateHash: 7 });
  // Wait for both completion messages to reach the relay before disconnecting either pilot.
  await guest.read('state');
  expect(await guest.read('state')).toMatchObject({ finished: [true, true] });
  host.socket.terminate();
  await once(host.socket, 'close');
  expect(roomsHandle.roomCount()).toBe(1);
  guest.socket.terminate();
  await once(guest.socket, 'close');
  await waitUntil(() => roomsHandle.roomCount() === 0);
  expect(roomsHandle.roomCount()).toBe(0);
});

it('expires idle connected unstarted lobbies after IDLE_LOBBY_TTL_MS', async () => {
  const host = await peer({});
  await host.read('seat');
  expect(roomsHandle.roomCount()).toBe(1);

  // Keep socket alive with periodic heartbeats past the 10-minute idle-lobby TTL.
  for (let elapsed = 0; elapsed < IDLE_LOBBY_TTL_MS; elapsed += 10_000) {
    clock += 10_000;
    host.send({ type: 'ping', t: clock });
    await host.read('pong');
  }
  roomsHandle.sweep();
  expect(roomsHandle.roomCount()).toBe(1);

  clock += 1;
  roomsHandle.sweep();
  expect((await host.read('end')).reason).toMatch(/inactivity/);
  expect(roomsHandle.roomCount()).toBe(0);
});

it('allows tokenless lobby refresh reclaim before start and blocks it after start', async () => {
  const host = await peer({});
  const { code } = await host.read('seat');
  await host.read('state');
  host.send({ type: 'ready', weapon: 'wpn_chakram', autofire: true });
  expect(await host.read('state')).toMatchObject({ ready: [{ weapon: 'wpn_chakram' }, null] });

  const guest = await peer({ code });
  const { token: oldToken } = await guest.read('seat');
  expect(await host.read('state')).toMatchObject({ connected: [true, true] });
  guest.socket.terminate();
  await once(guest.socket, 'close');
  expect(await host.read('state')).toMatchObject({ connected: [true, false] });
  expect(roomsHandle.roomCount()).toBe(1);

  // Guest refreshes in the lobby without a token and reclaims pilot 1 with a fresh token.
  const refreshed = await peer({ code });
  const seat = await refreshed.read('seat');
  expect(seat.pilot).toBe(1);
  expect(seat.token).not.toBe(oldToken);

  // Old lost token is now invalid.
  const stale = await peer({ code, token: oldToken, cursor: 0 });
  expect((await stale.read('end')).reason).toMatch(/Seat expired/);

  // Launch the room; once started, a tokenless join cannot hijack a disconnected seat.
  refreshed.send({ type: 'ready', weapon: 'wpn_spread', autofire: true });
  while (!(await host.read('state')).start) {
    /* wait for launch */
  }
  refreshed.socket.terminate();
  await once(refreshed.socket, 'close');
  expect(await host.read('state')).toMatchObject({ connected: [true, false] });
  const hijack = await peer({ code });
  expect((await hijack.read('end')).reason).toMatch(/seats are taken/);
});

it('acknowledges ping with pong without affecting input rate limits and closes silent sockets after WATCHDOG_MS', async () => {
  const host = await peer({});
  const { code } = await host.read('seat');
  const guest = await peer({ code });
  await guest.read('seat');
  host.send({ type: 'ready', weapon: 'wpn_spread', autofire: true });
  guest.send({ type: 'ready', weapon: 'wpn_beam', autofire: true });
  while (!(await host.read('state')).start) {
    /* wait for launch */
  }

  host.send({ type: 'ping', t: 12345 });
  expect(await host.read('pong')).toEqual({ type: 'pong', t: 12345 });

  // Advance half-way, ping only host so guest becomes silent > WATCHDOG_MS.
  clock += 15_000;
  host.send({ type: 'ping', t: clock });
  await host.read('pong');

  clock += WATCHDOG_MS - 14_999; // guest silent for 20_001ms, host silent for 5_001ms
  const guestClosed = once(guest.socket, 'close');
  roomsHandle.sweep();
  await guestClosed;
  const state = await host.read('state');
  expect(state.connected).toEqual([true, false]);
  expect(state.reconnectMs).toBe(120_000);
});

it('sweeps an idle socket awaiting hello without disconnecting a seated pilot', async () => {
  const host = await peer({});
  await host.read('seat');
  const idle = new WebSocket(url);
  sockets.add(idle);
  await once(idle, 'open');
  const closed = once(idle, 'close');
  clock += 10_001; // Past the hello deadline, before the seated pilot's watchdog.
  roomsHandle.sweep();
  await closed;
  host.send({ type: 'ping', t: clock });
  expect(await host.read('pong')).toMatchObject({ t: clock });
});

it('rejects binary WebSocket frames with 1008 and enforces maxSockets with HTTP 503', async () => {
  const binSocket = new WebSocket(url);
  sockets.add(binSocket);
  await once(binSocket, 'open');
  const closeEvent = once(binSocket, 'close');
  const msgEvent = once(binSocket, 'message');
  binSocket.send(Buffer.from([0x01, 0x02, 0x03]), { binary: true });
  const [rawMsg] = await msgEvent;
  expect(JSON.parse(String(rawMsg))).toEqual({ type: 'end', reason: 'Invalid room message.' });
  const [closeCode] = await closeEvent;
  expect(closeCode).toBe(1008);

  // Separate server with maxSockets: 1 enforces concurrent cap.
  const cappedServer = createServer();
  const cappedRooms = attachRooms(cappedServer, 'https://allowed.example', { maxSockets: 1 });
  cappedServer.listen(0, '127.0.0.1');
  await once(cappedServer, 'listening');
  try {
    const addr = cappedServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected TCP port');
    const cappedUrl = 'ws://127.0.0.1:' + addr.port + '/coop';

    const first = new WebSocket(cappedUrl, { headers: { origin: 'https://allowed.example' } });
    sockets.add(first);
    await once(first, 'open');

    const overflow = new WebSocket(cappedUrl, { headers: { origin: 'https://allowed.example' } });
    sockets.add(overflow);
    await expect(once(overflow, 'open')).rejects.toThrow('Unexpected server response: 503');
    first.terminate();
  } finally {
    cappedRooms.close();
    await closeServer(cappedServer);
  }
});

it('serves /health?check=1 and exits cleanly on SIGTERM in server/start.mjs', async () => {
  const startScript = fileURLToPath(new URL('../../server/start.mjs', import.meta.url));
  const child = spawn(process.execPath, [startScript], {
    env: { ...process.env, PORT: '0', HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    const port = await new Promise<number>((resolvePort, rejectPort) => {
      let buf = '';
      child.stdout.on('data', (chunk: Buffer) => {
        buf += chunk.toString();
        const match = buf.match(/listening on port\s+(\d+)/);
        if (match) resolvePort(Number(match[1]));
      });
      child.once('error', rejectPort);
      child.once('exit', (code) => rejectPort(new Error(`start.mjs exited early with ${code}`)));
    });

    const health = await fetch(`http://127.0.0.1:${port}/health?check=1`);
    expect(health.status).toBe(200);
    expect(await health.text()).toBe('ok\n');

    const missing = await fetch(`http://127.0.0.1:${port}/other?check=1`);
    expect(missing.status).toBe(404);

    const exited = once(child, 'exit');
    child.kill('SIGTERM');
    const [exitCode] = await exited;
    expect(exitCode).toBe(0);
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL');
  }
});

async function launchedPair() {
  const host = await peer({});
  const { code } = await host.read('seat');
  const guest = await peer({ code });
  await guest.read('seat');
  for (const p of [host, guest]) p.send({ type: 'ready', weapon: 'wpn_spread', autofire: true });
  for (const p of [host, guest]) {
    while (!(await p.read('state')).start) {
      /* wait for launch */
    }
  }
  return { host, guest };
}

it('removes every server listener on close so an HTTP server can be reused', () => {
  const reused = createServer();
  const count = () => ['upgrade', 'close'].map((event) => reused.listenerCount(event));
  const baseline = count();
  for (let i = 0; i < 3; i++) {
    const relay = attachRooms(reused);
    expect(count()).not.toEqual(baseline);
    relay.close();
    expect(count()).toEqual(baseline);
  }
});

it('accepts a configured origin with a trailing slash and answers a full relay with a complete 503', async () => {
  const slashServer = createServer();
  const slashRooms = attachRooms(slashServer, 'https://allowed.example/', { maxSockets: 1 });
  slashServer.listen(0, '127.0.0.1');
  await once(slashServer, 'listening');
  try {
    const addr = slashServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected TCP port');
    const first = new WebSocket(`ws://127.0.0.1:${addr.port}/coop`, { headers: { origin: 'https://allowed.example' } });
    sockets.add(first);
    await once(first, 'open');

    const overflow = request({
      port: addr.port,
      host: '127.0.0.1',
      path: '/coop',
      headers: { origin: 'https://allowed.example', connection: 'Upgrade', upgrade: 'websocket' },
    }).end();
    const [response] = await once(overflow, 'response');
    expect(response.statusCode).toBe(503);
    response.resume();
    await once(response, 'end');
    expect(response.complete).toBe(true);
  } finally {
    slashRooms.close();
    await closeServer(slashServer);
  }
});

it('accepts a lowercase padded room code in hello', async () => {
  const host = await peer({});
  const { code } = await host.read('seat');
  const guest = await peer({ code: ` ${String(code).toLowerCase()} ` });
  expect(await guest.read('seat')).toMatchObject({ code, pilot: 1 });
});

it.each([
  ['a multibyte frame over 2048 bytes', 'é'.repeat(1100)],
  ['a frame beyond the ws payload limit', 'x'.repeat(5000)],
])('ends the room for the wingmate on %s', async (_label, pad) => {
  const { host, guest } = await launchedPair();
  host.send({ type: 'ping', pad });
  expect((await guest.read('end')).reason).toBe('Invalid room message.');
  await waitUntil(() => roomsHandle.roomCount() === 0);
});

it('extends the lobby on a join or Ready but not on pings', async () => {
  const host = await peer({});
  const { code } = await host.read('seat');
  const pilots = [host];
  const idle = async (ms: number) => {
    // Only the explicit sweep below checks the watchdog, so one ping after the jump is enough.
    clock += ms;
    for (const pilot of pilots) {
      pilot.send({ type: 'ping', t: clock });
      await pilot.read('pong');
    }
    roomsHandle.sweep();
  };
  const nineMinutes = IDLE_LOBBY_TTL_MS - 60_000;
  await idle(nineMinutes);
  const guest = await peer({ code });
  await guest.read('seat');
  pilots.push(guest);
  await idle(nineMinutes);
  expect(roomsHandle.roomCount()).toBe(1);
  host.send({ type: 'ready', weapon: 'wpn_spread', autofire: true });
  while (!((await host.read('state')).ready as unknown[])[0]) {
    /* The relay must stamp Ready before the clock moves again. */
  }
  await idle(IDLE_LOBBY_TTL_MS);
  expect(roomsHandle.roomCount()).toBe(1);
  await idle(1);
  expect((await host.read('end')).reason).toMatch(/inactivity/);
  expect(roomsHandle.roomCount()).toBe(0);
});

it('lets both pilots leave a finished run without a wingmate-left notice', async () => {
  const { host, guest } = await launchedPair();
  const seen: string[] = [];
  for (const p of [host, guest]) p.socket.on('message', (raw) => seen.push(JSON.parse(String(raw)).type));
  for (const p of [host, guest]) p.send({ type: 'finished', tick: 0, finalStateHash: 1 });
  while (!((await guest.read('state')).finished as boolean[]).every(Boolean)) {
    /* wait for both results */
  }
  const hostClosed = once(host.socket, 'close');
  host.send({ type: 'leave' });
  await hostClosed;
  expect(guest.socket.readyState).toBe(WebSocket.OPEN);
  const guestClosed = once(guest.socket, 'close');
  guest.send({ type: 'leave' });
  await guestClosed;
  expect(seen).not.toContain('end');
  await waitUntil(() => roomsHandle.roomCount() === 0);
});

it('keeps both pilots playing after repeated Refit Bay picks and cancellations at a frozen tick', async () => {
  const { host, guest } = await launchedPair();
  let seq = 0;
  for (let cycle = 0; cycle < 12; cycle++) {
    for (const action of ['pick_0', 'swap_cancel']) {
      host.send({ type: 'draft', seq: ++seq, tick: 0, action });
      expect(await guest.read('event')).toMatchObject({ id: seq, kind: 'draft', tick: 0, action });
    }
  }
  host.send({ type: 'input', seq: ++seq, tick: 0, mask: 0 });
  expect(await guest.read('event')).toMatchObject({ id: seq, kind: 'input', tick: 0 });
});

it('rejects a 129th draft in one tick window, so a flood cannot evict reconnect history', async () => {
  const { host, guest } = await launchedPair();
  for (let seq = 1; seq <= 129; seq++) host.send({ type: 'draft', seq, tick: 0, action: 'reroll' });
  for (let id = 1; id <= 128; id++) expect(await guest.read('event')).toMatchObject({ id, kind: 'draft' });
  expect((await guest.read('end')).reason).toBe('Draft limit exceeded.');
});

it('gives up after 8 room-code collisions', async () => {
  const collidingServer = createServer();
  const randomHex = vi.fn(() => 'aaaa1111');
  const collidingRooms = attachRooms(collidingServer, undefined, { randomHex });
  collidingServer.listen(0, '127.0.0.1');
  await once(collidingServer, 'listening');
  try {
    const addr = collidingServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected TCP port');
    const target = `ws://127.0.0.1:${addr.port}/coop`;
    const first = await peer({}, target);
    expect((await first.read('seat')).code).toBe('AAAA1111');
    randomHex.mockClear();
    const second = await peer({}, target);
    expect((await second.read('end')).reason).toMatch(/rooms are busy/);
    expect(randomHex).toHaveBeenCalledTimes(8);
  } finally {
    collidingRooms.close();
    await closeServer(collidingServer);
  }
});

it.each(['abc', '65536', '-1', '80.5', '0x50'])('refuses to start with PORT=%s', async (port) => {
  const startScript = fileURLToPath(new URL('../../server/start.mjs', import.meta.url));
  const child = spawn(process.execPath, [startScript], {
    env: { ...process.env, PORT: port, HOST: '127.0.0.1' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
  const [exitCode] = await once(child, 'close');
  expect(exitCode).toBe(1);
  expect(stderr).toContain(`Invalid PORT "${port}"`);
});

describe('per-IP caps', () => {
  /** Runs `body` against its own relay on the shared test clock. */
  async function withRelay(options: AttachRoomsOptions, body: (url: string, rooms: AttachedRooms) => Promise<void>) {
    const relayServer = createServer();
    const rooms = attachRooms(relayServer, undefined, { now: () => clock, sweepIntervalMs: 60_000, ...options });
    relayServer.listen(0, '127.0.0.1');
    await once(relayServer, 'listening');
    try {
      const addr = relayServer.address();
      if (!addr || typeof addr === 'string') throw new Error('Expected TCP port');
      await body(`ws://127.0.0.1:${addr.port}/coop`, rooms);
    } finally {
      rooms.close();
      await closeServer(relayServer);
    }
  }
  const from = (ip: string) => ({ 'x-forwarded-for': ip });

  it('refuses sockets over the per-IP cap with 429 and frees the slot on close', async () => {
    await withRelay({ maxSocketsPerIp: 1 }, async (target) => {
      const first = await peer({}, target);
      await first.read('seat');
      // A spoofed proxy header must not buy a second slot.
      for (const headers of [{}, from('198.51.100.7'), { forwarded: 'for=198.51.100.7' }]) {
        await expect(peer({}, target, headers)).rejects.toThrow('Unexpected server response: 429');
      }
      first.socket.terminate();
      await waitUntilAsync(() => peer({}, target));
    });
  });

  it('separates clients by the address the trusted proxy appended', async () => {
    await withRelay({ maxSocketsPerIp: 1, trustProxy: true }, async (target) => {
      const accepted = [
        from('198.51.100.7'),
        // Only the last entry comes from the proxy. The client chose the rest.
        from('198.51.100.7, 198.51.100.8'),
        from('198.51.100.9:4711'),
        from('2001:db8:1:2::1'),
        { forwarded: 'for=198.51.100.7, for=192.0.2.1;proto=https;by=10.0.0.1' },
        { forwarded: 'proto=https; For="[2001:db8:1:3::1]:4711"' },
        // No usable header: the socket address counts.
        from('unknown'),
      ];
      for (const headers of accepted) await peer({}, target, headers);
      const refused = [
        from('203.0.113.1, 198.51.100.7'),
        from('198.51.100.9'),
        from('::ffff:198.51.100.8'),
        // One subscriber controls a whole IPv6 /64.
        from('2001:db8:1:2:ffff::9'),
        { forwarded: 'for=192.0.2.1' },
        from('2001:db8:1:3::2'),
        {},
      ];
      for (const headers of refused) {
        await expect(peer({}, target, headers), JSON.stringify(headers)).rejects.toThrow('429');
      }
    });
  });

  it('falls back to Forwarded when X-Forwarded-For is malformed', async () => {
    await withRelay({ maxSocketsPerIp: 1, trustProxy: true }, async (target) => {
      const headers = { ...from('invalid'), forwarded: 'for=198.51.100.7' };
      await peer({}, target, headers);
      await expect(peer({}, target, headers)).rejects.toThrow('429');
      await expect(peer({}, target, from('198.51.100.7'))).rejects.toThrow('429');
      // The socket address was never charged.
      await peer({}, target);
    });
  });

  it('caps live rooms per IP, counting a lobby held for its host, but never joins', async () => {
    await withRelay({ maxRoomsPerIp: 1, trustProxy: true }, async (target, rooms) => {
      const host = await peer({}, target, from('198.51.100.7'));
      const { code } = await host.read('seat');
      host.socket.terminate();
      await once(host.socket, 'close');
      const second = await peer({}, target, from('198.51.100.7'));
      const closed = once(second.socket, 'close');
      expect((await second.read('end')).reason).toMatch(/Too many open rooms/);
      expect((await closed)[0]).toBe(1008);
      expect(await (await peer({ code }, target, from('198.51.100.7'))).read('seat')).toMatchObject({ code, pilot: 1 });
      await (await peer({}, target, from('198.51.100.8'))).read('seat');
      expect(rooms.roomCount()).toBe(2);
    });
  });

  it('caps new rooms per IP inside the window and restores the allowance after it', async () => {
    await withRelay({ createLimit: 2, createWindowMs: 5_000 }, async (target) => {
      const create = async () => {
        const host = await peer({}, target);
        const packet = await host.read('seat', 'end');
        if (packet.type === 'seat') {
          host.send({ type: 'leave' });
          await once(host.socket, 'close');
        }
        return packet;
      };
      expect((await create()).type).toBe('seat');
      clock += 1_000;
      expect((await create()).type).toBe('seat');
      expect((await create()).reason).toMatch(/Too many room creations/);
      clock += 4_000;
      expect((await create()).type).toBe('seat');
      expect((await create()).reason).toMatch(/Too many room creations/);
    });
  });
});
