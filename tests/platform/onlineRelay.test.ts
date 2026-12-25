import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once, on } from 'node:events';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';
import WebSocket from 'ws';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import {
  IDLE_LOBBY_TTL_MS,
  RELAY_WEAPONS,
  WATCHDOG_MS,
  attachRooms,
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
  for (const socket of sockets) socket.terminate();
  sockets.clear();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function peer(hello: object, targetUrl = url) {
  const socket = new WebSocket(targetUrl);
  sockets.add(socket);
  const stream = on(socket, 'message');
  await once(socket, 'open');
  const send = (m: object) => socket.send(JSON.stringify(m));
  send({ type: 'hello', version: 'test', ...hello });
  return {
    socket,
    send,
    async read(type: string): Promise<Record<string, unknown>> {
      for (;;) {
        const message = await stream.next();
        if (message.done) throw new Error('Room closed');
        const packet = JSON.parse(String(message.value[0]));
        if (packet.type === type) return packet;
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
  host.send({ type: 'input', seq: 1, tick: 0, mask: 8 });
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
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for condition');
    await new Promise((r) => setTimeout(r, 5));
  }
}

it('immediately drops unstarted empty rooms on close and sweeps finished disconnected rooms', async () => {
  // Unstarted empty room drops immediately when sole pilot closes.
  const lone = await peer({});
  await lone.read('seat');
  expect(roomsHandle.roomCount()).toBe(1);
  lone.socket.terminate();
  await once(lone.socket, 'close');
  await waitUntil(() => roomsHandle.roomCount() === 0);
  expect(roomsHandle.roomCount()).toBe(0);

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
  await host.read('state');
  await guest.read('state');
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
  host.send({ type: 'ready', weapon: 'wpn_chakram', autofire: true });
  await host.read('state');

  const guest = await peer({ code });
  const { token: oldToken } = await guest.read('seat');
  guest.socket.terminate();
  await once(guest.socket, 'close');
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
    const [_req, res] = await once(overflow, 'unexpected-response');
    expect((res as { statusCode?: number }).statusCode).toBe(503);
    first.terminate();
  } finally {
    cappedRooms.close();
    await new Promise<void>((resolve) => cappedServer.close(() => resolve()));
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
