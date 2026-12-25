import { createServer } from 'node:http';
import { once, on } from 'node:events';
import { afterEach, beforeEach, expect, it } from 'vitest';
import WebSocket from 'ws';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { RELAY_WEAPONS, attachRooms } from '../../server/rooms.mjs';

let server: ReturnType<typeof createServer>;
let url: string;
const sockets = new Set<WebSocket>();

beforeEach(async () => {
  server = createServer();
  attachRooms(server);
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

async function peer(hello: object) {
  const socket = new WebSocket(url);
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
])('rejects %s instead of leaving the lobby waiting', async (_label, choice) => {
  const host = await peer({});
  await host.read('seat');
  host.send({ type: 'ready', ...choice });
  expect((await host.read('end')).reason).toBe('Invalid aircraft.');
});
