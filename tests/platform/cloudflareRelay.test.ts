import { describe, expect, it } from 'vitest';
import worker, { CoopRooms } from '../../server/cloudflare/worker.mjs';

interface FakeSocket {
  accepted: boolean;
  closedCode: number | null;
  sent: string[];
  accept(): void;
  send(data: string): void;
  close(code?: number): void;
  addEventListener(type: string, listener: (event: { data?: unknown }) => void): void;
  emit(type: string, event?: { data?: unknown }): void;
}

function createFakePair(): [FakeSocket, FakeSocket] {
  const listenersA = new Map<string, Set<(event: { data?: unknown }) => void>>();
  const listenersB = new Map<string, Set<(event: { data?: unknown }) => void>>();

  const make = (
    ownListeners: Map<string, Set<(event: { data?: unknown }) => void>>,
    peerListeners: Map<string, Set<(event: { data?: unknown }) => void>>,
    getPeer: () => FakeSocket,
  ): FakeSocket => {
    const sock: FakeSocket = {
      accepted: false,
      closedCode: null,
      sent: [],
      accept() {
        sock.accepted = true;
      },
      send(data: string) {
        sock.sent.push(data);
        for (const fn of peerListeners.get('message') ?? []) fn({ data });
      },
      close(code = 1000) {
        if (sock.closedCode !== null) return;
        sock.closedCode = code;
        for (const fn of ownListeners.get('close') ?? []) fn({});
        const peer = getPeer();
        if (peer.closedCode === null) {
          peer.closedCode = code;
          for (const fn of peerListeners.get('close') ?? []) fn({});
        }
      },
      addEventListener(type, listener) {
        let set = ownListeners.get(type);
        if (!set) {
          set = new Set();
          ownListeners.set(type, set);
        }
        set.add(listener);
      },
      emit(type, event = {}) {
        for (const fn of ownListeners.get(type) ?? []) fn(event);
      },
    };
    return sock;
  };

  let a!: FakeSocket;
  let b!: FakeSocket;
  a = make(listenersA, listenersB, () => b);
  b = make(listenersB, listenersA, () => a);
  return [a, b];
}

function createTestEnv(now = () => Date.now()) {
  let doCalls = 0;
  const sockets = new Map<Response, FakeSocket>();
  const rooms = new CoopRooms(null, null, {
    now,
    createWebSocketPair: createFakePair,
    createUpgradeResponse(client: unknown) {
      const res = new Response(null, { status: 200 });
      sockets.set(res, client as FakeSocket);
      return res;
    },
  });
  const env = {
    COOP_ORIGINS: 'https://tokenbrice.github.io',
    COOP_ROOMS: {
      idFromName: (name: string) => name,
      get: () => ({
        fetch: (req: Request) => {
          doCalls++;
          return rooms.fetch(req);
        },
      }),
    },
  };
  return {
    env,
    rooms,
    getDoCalls: () => doCalls,
    socketOf: (res: Response) => {
      const s = sockets.get(res);
      if (!s) throw new Error('Expected upgraded socket');
      return s;
    },
  };
}

function createPeer(client: FakeSocket) {
  const queue: Record<string, unknown>[] = [];
  client.addEventListener('message', ({ data }) => {
    if (typeof data === 'string') queue.push(JSON.parse(data) as Record<string, unknown>);
  });
  return {
    client,
    send(msg: object) {
      client.send(JSON.stringify(msg));
    },
    drain(type: string) {
      const matches = queue.filter((m) => m.type === type);
      queue.length = 0;
      return matches;
    },
    next(type: string) {
      const idx = queue.findIndex((m) => m.type === type);
      if (idx < 0) throw new Error(`Expected packet of type ${type}, saw ${JSON.stringify(queue)}`);
      const [item] = queue.splice(idx, 1);
      return item!;
    },
  };
}

describe('Cloudflare Worker + Durable Object co-op relay', () => {
  it('serves /health, enforces origin and Upgrade headers without waking the Durable Object', async () => {
    const { env, getDoCalls } = createTestEnv();

    const health = await worker.fetch(new Request('https://coop.example/health'), env);
    expect(health.status).toBe(200);
    expect(await health.text()).toBe('ok\n');

    const missing = await worker.fetch(new Request('https://coop.example/other'), env);
    expect(missing.status).toBe(404);

    const badOrigin = await worker.fetch(
      new Request('https://coop.example/coop', {
        headers: { origin: 'https://evil.example', upgrade: 'websocket' },
      }),
      env,
    );
    expect(badOrigin.status).toBe(403);

    const noUpgrade = await worker.fetch(
      new Request('https://coop.example/coop', {
        headers: { origin: 'https://tokenbrice.github.io' },
      }),
      env,
    );
    expect(noUpgrade.status).toBe(426);
    expect(getDoCalls()).toBe(0);
  });

  it('runs a full 2-pilot room lifecycle, reconnect replay, desync end, and clears idle sweep timer', async () => {
    let clock = 1_000_000;
    const { env, rooms, socketOf } = createTestEnv(() => clock);

    const connect = async (hello: object) => {
      const res = await worker.fetch(
        new Request('https://coop.example/coop', {
          headers: { origin: 'https://tokenbrice.github.io', upgrade: 'websocket' },
        }),
        env,
      );
      const peer = createPeer(socketOf(res));
      peer.send({ type: 'hello', version: 'cf-test', ...hello });
      return peer;
    };

    const host = await connect({});
    const { code } = host.next('seat');
    expect(typeof code).toBe('string');
    expect(rooms.sweepTimer).not.toBeNull();

    const wrongVersion = await connect({ code, version: 'stale' });
    expect(wrongVersion.next('end').reason).toMatch(/versions differ/);

    const guest = await connect({ code });
    const { token } = guest.next('seat');
    const extra = await connect({ code });
    expect(extra.next('end').reason).toMatch(/seats are taken/);

    host.send({ type: 'ready', weapon: 'wpn_flamer', autofire: true });
    guest.send({ type: 'ready', weapon: 'wpn_spread', autofire: true });
    const startStates = guest.drain('state').filter((s) => Boolean(s.start));
    expect(startStates.length).toBeGreaterThan(0);

    guest.send({ type: 'input', seq: 1, tick: 0, mask: 4 });
    expect(host.next('event')).toMatchObject({ id: 1, pilot: 1, tick: 0, mask: 4 });

    // Disconnect guest, queue host input, then reconnect and replay missed events.
    guest.client.close();
    host.send({ type: 'input', seq: 1, tick: 0, mask: 8 });
    const resumed = await connect({ code, token, cursor: 0 });
    expect(resumed.next('seat')).toMatchObject({ pilot: 1, received: 1 });
    expect(resumed.next('event')).toMatchObject({ id: 1, mask: 4 });
    expect(resumed.next('event')).toMatchObject({ id: 2, mask: 8 });

    // Desync ends the room for both pilots and stops the sweep interval when idle.
    host.send({ type: 'hash', seq: 2, tick: 0, hash: 111 });
    resumed.send({ type: 'hash', seq: 2, tick: 0, hash: 222 });
    expect(host.next('end').reason).toMatch(/out of sync/);
    expect(resumed.next('end').reason).toMatch(/out of sync/);
    expect(rooms.hub.roomCount()).toBe(0);
    expect(rooms.sweepTimer).toBeNull();

    // Oversized messages are cleanly rejected with close code 1008.
    const badRes = await worker.fetch(
      new Request('https://coop.example/coop', {
        headers: { origin: 'https://tokenbrice.github.io', upgrade: 'websocket' },
      }),
      env,
    );
    const badPeer = createPeer(socketOf(badRes));
    badPeer.client.send('x'.repeat(3000));
    expect(badPeer.next('end').reason).toMatch(/Invalid room message/);
    expect(badPeer.client.closedCode).toBe(1008);
    expect(rooms.sweepTimer).toBeNull();
    clock += 150_000;
  });
});
