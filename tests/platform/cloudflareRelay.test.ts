import { describe, expect, it } from 'vitest';
import worker, {
  CoopRooms,
  GRACE_MS,
  WATCHDOG_MS,
  createWorker,
  type CoopWorker,
} from '../../server/cloudflare/worker.mjs';

interface FakeSocket {
  accepted: boolean;
  closedCode: number | null;
  sent: string[];
  attachment: unknown;
  throwOnSend: boolean;
  accept(): void;
  send(data: string | Uint8Array): void;
  close(code?: number): void;
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
  addEventListener(type: string, listener: (event: { data?: unknown }) => void): void;
  emit(type: string, event?: { data?: unknown }): void;
}

interface FakeStorage {
  map: Map<string, unknown>;
  alarmAt: number | null;
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<boolean>;
  getAlarm(): Promise<number | null>;
  setAlarm(ts: number): Promise<void>;
  deleteAlarm(): Promise<void>;
}

interface FakeDoCtx {
  storage: FakeStorage;
  hibernatedSockets: Set<FakeSocket>;
  acceptWebSocket(ws: FakeSocket): void;
  getWebSockets(): FakeSocket[];
  blockConcurrencyWhile<T>(fn: () => Promise<T>): Promise<T>;
}

function createFakeStorage(): FakeStorage {
  const map = new Map<string, unknown>();
  const storage: FakeStorage = {
    map,
    alarmAt: null,
    async get(key: string) {
      const v = map.get(key);
      return v === undefined ? undefined : structuredClone(v);
    },
    async put(key: string, value: unknown) {
      map.set(key, structuredClone(value));
    },
    async delete(key: string) {
      return map.delete(key);
    },
    async getAlarm() {
      return storage.alarmAt;
    },
    async setAlarm(ts: number) {
      storage.alarmAt = ts;
    },
    async deleteAlarm() {
      storage.alarmAt = null;
    },
  };
  return storage;
}

function createHibernationPair(
  onServerMessage: (server: FakeSocket, data: unknown) => void,
  onServerClose: (server: FakeSocket, code: number) => void,
): [FakeSocket, FakeSocket] {
  const clientListeners = new Map<string, Set<(event: { data?: unknown }) => void>>();
  let client!: FakeSocket;
  let server!: FakeSocket;

  client = {
    accepted: true,
    closedCode: null,
    sent: [],
    attachment: null,
    throwOnSend: false,
    accept() {},
    send(data: string | Uint8Array) {
      if (typeof data === 'string') client.sent.push(data);
      onServerMessage(server, data);
    },
    close(code = 1000) {
      if (client.closedCode !== null) return;
      client.closedCode = code;
      for (const fn of clientListeners.get('close') ?? []) fn({});
      if (server.closedCode === null) {
        server.closedCode = code;
        onServerClose(server, code);
      }
    },
    serializeAttachment(v: unknown) {
      client.attachment = structuredClone(v);
    },
    deserializeAttachment() {
      return structuredClone(client.attachment);
    },
    addEventListener(type, listener) {
      let set = clientListeners.get(type);
      if (!set) {
        set = new Set();
        clientListeners.set(type, set);
      }
      set.add(listener);
    },
    emit(type, event = {}) {
      for (const fn of clientListeners.get(type) ?? []) fn(event);
    },
  };

  server = {
    accepted: false,
    closedCode: null,
    sent: [],
    attachment: null,
    throwOnSend: false,
    accept() {
      server.accepted = true;
    },
    send(data: string | Uint8Array) {
      if (server.throwOnSend) throw new Error('Simulated broken peer socket');
      if (typeof data === 'string') server.sent.push(data);
      for (const fn of clientListeners.get('message') ?? []) fn({ data });
    },
    close(code = 1000) {
      if (server.closedCode !== null) return;
      server.closedCode = code;
      if (client.closedCode === null) {
        client.closedCode = code;
        for (const fn of clientListeners.get('close') ?? []) fn({});
      }
    },
    serializeAttachment(v: unknown) {
      server.attachment = structuredClone(v);
    },
    deserializeAttachment() {
      return structuredClone(server.attachment);
    },
    addEventListener() {},
    emit() {},
  };

  return [client, server];
}

function createTestEnv(
  opts: {
    now?: () => number;
    maxSockets?: number;
    createLimit?: number;
    createWindowMs?: number;
    customWorker?: CoopWorker;
  } = {},
) {
  let clockNow = opts.now ?? (() => Date.now());
  const testWorker = opts.customWorker ?? createWorker({ now: () => clockNow() });
  let doCalls = 0;
  const routedIds: string[] = [];
  const sockets = new Map<Response, FakeSocket>();
  const serverByClient = new Map<FakeSocket, FakeSocket>();
  const pendingAsync: Promise<unknown>[] = [];

  interface DoSlot {
    ctx: FakeDoCtx;
    instance: CoopRooms;
  }
  const doInstances = new Map<string, DoSlot>();

  function makeDoInstance(name: string, ctx: FakeDoCtx): CoopRooms {
    const slotRef = { instance: null as unknown as CoopRooms };
    const instance = new CoopRooms(ctx, null, {
      now: () => clockNow(),
      maxSockets: opts.maxSockets,
      createWebSocketPair() {
        const pair = createHibernationPair(
          (server, data) => {
            const current = doInstances.get(name)?.instance ?? slotRef.instance;
            pendingAsync.push(current.webSocketMessage(server, data as string | ArrayBuffer));
          },
          (server, code) => {
            ctx.hibernatedSockets.delete(server);
            const current = doInstances.get(name)?.instance ?? slotRef.instance;
            pendingAsync.push(current.webSocketClose(server, code, '', true));
          },
        );
        serverByClient.set(pair[0], pair[1]);
        return pair;
      },
      createUpgradeResponse(client: unknown) {
        const res = new Response(null, { status: 200 });
        sockets.set(res, client as FakeSocket);
        return res;
      },
    });
    slotRef.instance = instance;
    return instance;
  }

  function getOrCreateSlot(name: string): DoSlot {
    let slot = doInstances.get(name);
    if (!slot) {
      const storage = createFakeStorage();
      const hibernatedSockets = new Set<FakeSocket>();
      const ctx: FakeDoCtx = {
        storage,
        hibernatedSockets,
        acceptWebSocket(ws: FakeSocket) {
          ws.accepted = true;
          hibernatedSockets.add(ws);
        },
        getWebSockets() {
          return Array.from(hibernatedSockets).filter((ws) => ws.closedCode === null);
        },
        blockConcurrencyWhile<T>(fn: () => Promise<T>) {
          return fn();
        },
      };
      slot = { ctx, instance: makeDoInstance(name, ctx) };
      doInstances.set(name, slot);
    }
    return slot;
  }

  const env = {
    COOP_ORIGINS: 'https://tokenbrice.github.io',
    COOP_CREATE_LIMIT: opts.createLimit,
    COOP_CREATE_WINDOW_MS: opts.createWindowMs,
    COOP_ROOMS: {
      idFromName: (name: string) => name,
      get: (id: unknown) => {
        const name = String(id);
        return {
          fetch: (req: Request) => {
            doCalls++;
            routedIds.push(name);
            return getOrCreateSlot(name).instance.fetch(req);
          },
        };
      },
    },
  };

  async function flush() {
    while (pendingAsync.length > 0) {
      const batch = pendingAsync.splice(0, pendingAsync.length);
      await Promise.all(batch);
    }
    await Promise.resolve();
  }

  return {
    env,
    worker: testWorker,
    doInstances,
    routedIds,
    flush,
    getDo(code: string) {
      const slot = doInstances.get(code);
      if (!slot) throw new Error(`No DO for room ${code}`);
      return slot;
    },
    evictDo(code: string) {
      const slot = doInstances.get(code);
      if (!slot) throw new Error(`No DO for room ${code}`);
      // Simulate Cloudflare DO memory eviction: keep ctx (SQLite storage + hibernated WS) and rebuild CoopRooms!
      slot.instance = makeDoInstance(code, slot.ctx);
      return slot;
    },
    async connect(hello: Record<string, unknown>, extra: { ip?: string; omitCodeQuery?: boolean } = {}) {
      const code = typeof hello.code === 'string' && !extra.omitCodeQuery ? hello.code : '';
      const url = code
        ? `https://coop.example/coop?code=${encodeURIComponent(code)}`
        : 'https://coop.example/coop';
      const headers: Record<string, string> = {
        origin: 'https://tokenbrice.github.io',
        upgrade: 'websocket',
      };
      if (extra.ip) headers['cf-connecting-ip'] = extra.ip;
      const res = await testWorker.fetch(new Request(url, { headers }), env);
      const client = sockets.get(res);
      if (!client) throw new Error(`Expected upgraded socket, got status ${res.status}`);
      const peer = createPeer(client, flush);
      await peer.send({ type: 'hello', version: 'cf-test', ...hello });
      return peer;
    },
    getDoCalls: () => doCalls,
    socketOf: (res: Response) => {
      const s = sockets.get(res);
      if (!s) throw new Error('Expected upgraded socket');
      return s;
    },
    serverOf: (client: FakeSocket) => {
      const s = serverByClient.get(client);
      if (!s) throw new Error('Expected server socket');
      return s;
    },
  };
}

function createPeer(client: FakeSocket, flush: () => Promise<void>) {
  const queue: Record<string, unknown>[] = [];
  client.addEventListener('message', ({ data }) => {
    if (typeof data === 'string') queue.push(JSON.parse(data) as Record<string, unknown>);
  });
  return {
    client,
    async send(msg: object) {
      client.send(JSON.stringify(msg));
      await flush();
    },
    async close(code = 1000) {
      client.close(code);
      await flush();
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
  it('serves /health (including query strings), enforces origin, Upgrade and code format without waking a DO', async () => {
    const { env, getDoCalls } = createTestEnv();

    const health = await worker.fetch(new Request('https://coop.example/health?check=1'), env);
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

    const badCode = await worker.fetch(
      new Request('https://coop.example/coop?code=bad!code', {
        headers: { origin: 'https://tokenbrice.github.io', upgrade: 'websocket' },
      }),
      env,
    );
    expect(badCode.status).toBe(400);
    expect(getDoCalls()).toBe(0);
  });

  it('routes per room code via idFromName(code), enforces IP create rate limit, and prevents join-mode create bypass', async () => {
    let clock = 50_000;
    const { env, worker: testWorker, routedIds, connect, socketOf, flush } = createTestEnv({
      now: () => clock,
      createLimit: 2,
      createWindowMs: 60_000,
    });

    const host1 = await connect({}, { ip: '203.0.113.10' });
    const code1 = String(host1.next('seat').code);
    const host2 = await connect({}, { ip: '203.0.113.10' });
    const code2 = String(host2.next('seat').code);
    expect(code1).not.toBe(code2);
    expect(routedIds).toEqual([code1, code2]);

    // Third create within window from the same IP is rate limited with 429.
    const limited = await testWorker.fetch(
      new Request('https://coop.example/coop', {
        headers: {
          origin: 'https://tokenbrice.github.io',
          upgrade: 'websocket',
          'cf-connecting-ip': '203.0.113.10',
        },
      }),
      env,
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);

    // Joining an existing room with ?code= is NOT blocked by create rate limit and hits the same DO.
    const guest1 = await connect({ code: code1 }, { ip: '203.0.113.10' });
    expect(guest1.next('seat').code).toBe(code1);
    expect(routedIds.at(-1)).toBe(code1);

    // Passing ?code=FAKE cannot bypass create rate-limiting to create a room with code: null.
    const bypassRes = await testWorker.fetch(
      new Request('https://coop.example/coop?code=FAKE1234', {
        headers: {
          origin: 'https://tokenbrice.github.io',
          upgrade: 'websocket',
          'cf-connecting-ip': '203.0.113.10',
        },
      }),
      env,
    );
    const bypassPeer = createPeer(socketOf(bypassRes), flush);
    await bypassPeer.send({ type: 'hello', version: 'cf-test', code: null });
    expect(bypassPeer.next('end').reason).toMatch(/not found or expired/);

    // Another IP is unaffected, and original IP resets after windowMs.
    const host3 = await connect({}, { ip: '203.0.113.11' });
    expect(typeof host3.next('seat').code).toBe('string');

    clock += 60_000;
    const host4 = await connect({}, { ip: '203.0.113.10' });
    expect(typeof host4.next('seat').code).toBe('string');
  });

  it('runs a full 2-pilot lifecycle via Hibernation API, clears storage/alarms when idle, and rejects oversized/binary frames', async () => {
    let clock = 10_000;
    const { env, worker: testWorker, socketOf, connect, getDo, flush } = createTestEnv({
      now: () => clock,
    });

    const host = await connect({});
    const code = String(host.next('seat').code);
    const slot = getDo(code);
    expect(slot.ctx.storage.alarmAt).not.toBeNull();
    expect(slot.ctx.hibernatedSockets.size).toBe(1);

    const wrongVersion = await connect({ code, version: 'stale' });
    expect(wrongVersion.next('end').reason).toMatch(/versions differ/);

    const guest = await connect({ code });
    const { token } = guest.next('seat');
    const extra = await connect({ code });
    expect(extra.next('end').reason).toMatch(/seats are taken/);

    await host.send({ type: 'ready', weapon: 'wpn_chakram', autofire: true });
    await guest.send({ type: 'ready', weapon: 'wpn_spread', autofire: true });
    const startStates = guest.drain('state').filter((s) => Boolean(s.start));
    expect(startStates.length).toBeGreaterThan(0);

    await guest.send({ type: 'input', seq: 1, tick: 0, mask: 4 });
    expect(host.next('event')).toMatchObject({ id: 1, pilot: 1, tick: 0, mask: 4 });

    // Disconnect guest, queue host input, then reconnect and replay missed events.
    await guest.close();
    await host.send({ type: 'input', seq: 1, tick: 0, mask: 8 });
    const resumed = await connect({ code, token, cursor: 0 });
    expect(resumed.next('seat')).toMatchObject({ pilot: 1, received: 1 });
    expect(resumed.next('event')).toMatchObject({ id: 1, mask: 4 });
    expect(resumed.next('event')).toMatchObject({ id: 2, mask: 8 });

    // Desync ends the room for both pilots, deletes SQLite snapshot, and clears the alarm.
    await host.send({ type: 'hash', seq: 2, tick: 0, hash: 111 });
    await resumed.send({ type: 'hash', seq: 2, tick: 0, hash: 222 });
    expect(host.next('end').reason).toMatch(/out of sync/);
    expect(resumed.next('end').reason).toMatch(/out of sync/);
    expect(slot.instance.hub.roomCount()).toBe(0);
    expect(slot.ctx.storage.map.size).toBe(0);
    expect(slot.ctx.storage.alarmAt).toBeNull();

    // Oversized & binary frames are cleanly rejected with close code 1008.
    const badRes = await testWorker.fetch(
      new Request('https://coop.example/coop?code=' + code, {
        headers: { origin: 'https://tokenbrice.github.io', upgrade: 'websocket' },
      }),
      env,
    );
    const badPeer = createPeer(socketOf(badRes), flush);
    badPeer.client.send('x'.repeat(3000));
    await flush();
    expect(badPeer.next('end').reason).toMatch(/Invalid room message/);
    expect(badPeer.client.closedCode).toBe(1008);

    const binRes = await testWorker.fetch(
      new Request('https://coop.example/coop?code=' + code, {
        headers: { origin: 'https://tokenbrice.github.io', upgrade: 'websocket' },
      }),
      env,
    );
    const binPeer = createPeer(socketOf(binRes), flush);
    binPeer.client.send(new Uint8Array([1, 2, 3]));
    await flush();
    expect(binPeer.next('end').reason).toMatch(/Invalid room message/);
    expect(binPeer.client.closedCode).toBe(1008);
    expect(slot.ctx.storage.alarmAt).toBeNull();
  });

  it('persists disconnect-grace snapshots in SQLite storage across DO eviction and expires via alarm()', async () => {
    let clock = 100_000;
    const { connect, getDo, evictDo } = createTestEnv({ now: () => clock });

    const host = await connect({});
    const hostSeat = host.next('seat');
    const code = String(hostSeat.code);
    const guest = await connect({ code });
    const guestSeat = guest.next('seat');

    await host.send({ type: 'ready', weapon: 'wpn_beam', autofire: true });
    await guest.send({ type: 'ready', weapon: 'wpn_chakram', autofire: true });
    await host.send({ type: 'input', seq: 1, tick: 0, mask: 4 });
    await guest.send({ type: 'input', seq: 1, tick: 0, mask: 8 });

    // Both pilots disconnect simultaneously -> DO enters dual-disconnect grace.
    clock += 1000;
    await host.close();
    await guest.close();

    const slotBefore = getDo(code);
    expect(slotBefore.ctx.storage.map.size).toBe(1);
    expect(slotBefore.ctx.storage.alarmAt).toBe(clock + GRACE_MS + 1);

    // Simulate DO memory eviction during the 2-minute disconnect grace window.
    const evictedSlot = evictDo(code);
    expect(evictedSlot.instance.hub.roomCount()).toBe(0);

    // 60 seconds later, Host reconnects to the freshly instantiated DO -> restored from SQLite!
    clock += 60_000;
    const hostResumed = await connect({ code, token: hostSeat.token, cursor: 0 });
    expect(hostResumed.next('seat')).toMatchObject({ pilot: 0, code, received: 1 });
    expect(hostResumed.next('event')).toMatchObject({ id: 1, pilot: 0, mask: 4 });
    expect(hostResumed.next('event')).toMatchObject({ id: 2, pilot: 1, mask: 8 });
    expect(hostResumed.next('state')).toMatchObject({ connected: [true, false] });

    // Now test grace expiry via alarm() after eviction: both disconnect again and nobody returns.
    await hostResumed.close();
    const slot2 = evictDo(code);
    clock = slot2.ctx.storage.alarmAt!;
    await slot2.instance.alarm();
    expect(slot2.instance.hub.roomCount()).toBe(0);
    expect(slot2.ctx.storage.map.size).toBe(0);
    expect(slot2.ctx.storage.alarmAt).toBeNull();

    // Guest trying to reconnect after alarm expiry gets room-expired.
    const lateGuest = await connect({ code, token: guestSeat.token, cursor: 2 });
    expect(lateGuest.next('end').reason).toMatch(/not found or expired/);
  });

  it('restores live hibernated WebSockets via getWebSockets() + deserializeAttachment() and enforces 20s watchdog via alarm()', async () => {
    let clock = 200_000;
    const { connect, evictDo } = createTestEnv({ now: () => clock });

    const host = await connect({});
    const code = String(host.next('seat').code);
    const guest = await connect({ code });
    guest.next('seat');
    host.drain('state');
    guest.drain('state');

    // Simulate DO hibernation while BOTH sockets stay open in the lobby.
    const slot = evictDo(code);

    // Host sends heartbeat after hibernation wakeup; DO restores sockets from ctx.getWebSockets().
    clock += 10_000;
    await host.send({ type: 'ping', t: clock });
    expect(host.next('pong')).toEqual({ type: 'pong', t: clock });

    // Advance past WATCHDOG_MS for silent guest (20_001ms silent) while host is fresh (10_001ms).
    clock += WATCHDOG_MS - 9_999;
    await slot.instance.alarm();
    expect(guest.client.closedCode).toBe(1000);
    expect(host.next('state')).toMatchObject({ connected: [true, false], reconnectMs: GRACE_MS });
  });

  it('defers send-error cleanup via queueMicrotask so broadcast snapshots stay in causal order', async () => {
    let clock = 300_000;
    const { connect, serverOf, flush } = createTestEnv({ now: () => clock });

    const host = await connect({});
    const code = String(host.next('seat').code);
    const guest = await connect({ code });
    guest.next('seat');
    guest.drain('state');

    // Make pilot 0's server socket throw on the next send (mid-broadcast!).
    serverOf(host.client).throwOnSend = true;

    // Guest sends Ready -> hub broadcasts state(ready=[null, choice], connected=[true, true]).
    // Pilot 0 throws during send; deferred microtask cleanup MUST emit connected=[false, true] AFTER!
    await guest.send({ type: 'ready', weapon: 'wpn_beam', autofire: true });
    await flush();

    const states = guest.drain('state');
    expect(states).toHaveLength(2);
    expect(states[0]).toMatchObject({
      connected: [true, true],
      ready: [null, { weapon: 'wpn_beam', autofire: true }],
    });
    expect(states[1]).toMatchObject({
      connected: [false, true],
      ready: [null, { weapon: 'wpn_beam', autofire: true }],
    });
  });

  it('enforces maxSockets cap with HTTP 503 inside CoopRooms', async () => {
    const { env, worker: testWorker, connect } = createTestEnv({ maxSockets: 1 });
    const host = await connect({});
    const code = String(host.next('seat').code);
    const overflow = await testWorker.fetch(
      new Request('https://coop.example/coop?code=' + code, {
        headers: { origin: 'https://tokenbrice.github.io', upgrade: 'websocket' },
      }),
      env,
    );
    expect(overflow.status).toBe(503);
  });

  const ready = { type: 'ready', weapon: 'wpn_beam', autofire: true };
  it('keeps the first choice and ignores repeated Ready commands before and after launch', async () => {
    const { connect } = createTestEnv();
    const host = await connect({});
    const guest = await connect({ code: host.next('seat').code });
    await host.send(ready);
    await host.send({ ...ready, weapon: 'wpn_spread' });
    await guest.send(ready);
    await guest.send(ready);
    const starts = guest.drain('state').filter((packet) => packet.start);
    expect(starts).toHaveLength(1);
    expect(starts[0]).toMatchObject({ ready: [{ weapon: ready.weapon }, { weapon: ready.weapon }] });
    await guest.send({ type: 'input', tick: 0, mask: 0, seq: 1 });
    expect(guest.next('ack').seq).toBe(1);
    await guest.send({ type: 'leave' });
  });

  it('unblocks a paused, disconnected guest for the last tick after host victory at 390 and cleans up when both finish', async () => {
    let clock = 0;
    const { connect, getDo } = createTestEnv({ now: () => clock });
    const host = await connect({});
    const code = String(host.next('seat').code);
    const guest = await connect({ code });
    const { token } = guest.next('seat');
    await host.send(ready);
    await guest.send(ready);
    for (let tick = 0; tick < 390; tick++) {
      clock += 17;
      await host.send({ type: 'input', tick, mask: 4, seq: tick + 1 });
      await guest.send({ type: 'input', tick, mask: 5, seq: tick + 1 });
    }
    expect(host.drain('event').at(-1)).toMatchObject({ tick: 389, id: 780 });
    const victory = { type: 'finished', tick: 390, finalStateHash: 1234 };
    await host.send({ type: 'hold', value: true });
    await guest.send({ type: 'hold', value: true });
    expect(host.drain('state').at(-1)).toMatchObject({ held: [true, true] });
    await guest.close();
    await host.send(victory);
    expect(host.drain('state').at(-1)).toMatchObject({ held: [false, false], finished: [true, false] });
    await host.send({ type: 'leave' });
    const resumed = await connect({ code, token, cursor: 778 });
    expect(resumed.next('event')).toMatchObject({ tick: 389, mask: 4 });
    expect(resumed.next('event')).toMatchObject({ tick: 389, mask: 5 });
    expect(resumed.next('state')).toMatchObject({
      held: [false, false],
      connected: [true, true],
      finished: [true, false],
      reconnectMs: null,
    });
    await resumed.send({ type: 'hold', value: true });
    expect(resumed.drain('state')).toEqual([]);
    await resumed.send(victory);
    expect(resumed.next('state')).toMatchObject({ finished: [true, true] });
    await resumed.close();
    const slot = getDo(code);
    expect(slot.instance.hub.roomCount()).toBe(0);
    expect(slot.ctx.storage.map.size).toBe(0);
    expect(slot.ctx.storage.alarmAt).toBeNull();
  });

  it.each([{ tick: 391 }, { finalStateHash: 4321 }])('rejects mismatched terminal results %o', async (change) => {
    const { connect } = createTestEnv();
    const host = await connect({});
    const guest = await connect({ code: host.next('seat').code });
    await host.send(ready);
    await guest.send(ready);
    const result = { type: 'finished', tick: 390, finalStateHash: 1234 };
    await host.send(result);
    await host.send(result);
    await guest.send({ ...result, ...change });
    expect(host.next('end').reason).toMatch(/out of sync/);
    expect(guest.next('end').reason).toMatch(/out of sync/);
  });
});
