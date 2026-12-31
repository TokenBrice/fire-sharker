import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, {
  CoopRooms,
  GRACE_MS,
  HELLO_TIMEOUT_MS,
  IDLE_LOBBY_TTL_MS,
  MAX_ROOM_SOCKETS,
  SNAPSHOT_HEARTBEAT_MS,
  WATCHDOG_MS,
  createWorker,
} from '../../server/cloudflare/worker.mjs';

interface FakeSocket {
  readyState?: number | undefined;
  closedCode: number | null;
  closeCalls: Array<{ code: number; reason?: string | undefined }>;
  attachment: unknown;
  throwOnSend: boolean;
  onSend?: (data: string | Uint8Array) => void;
  send(data: string | Uint8Array): void;
  close(code?: number, reason?: string): void;
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
  addEventListener(type: string, listener: (event: { data?: unknown }) => void): void;
}

interface FakeStorage {
  map: Map<string, unknown>;
  alarmAt: number | null;
  onPut?: (key: string, value: unknown) => void;
  puts: string[];
  setAlarmCalls: number;
  /** Runs before each write takes effect; await for latency, throw to fail the write. */
  beforeWrite?: ((op: 'put' | 'delete' | 'setAlarm') => void | Promise<void>) | undefined;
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
    puts: [],
    setAlarmCalls: 0,
    async get(key: string) {
      const v = map.get(key);
      return v === undefined ? undefined : structuredClone(v);
    },
    async put(key: string, value: unknown) {
      const saved = structuredClone(value);
      await storage.beforeWrite?.('put');
      storage.puts.push(key);
      map.set(key, saved);
      storage.onPut?.(key, value);
    },
    async delete(key: string) {
      await storage.beforeWrite?.('delete');
      return map.delete(key);
    },
    async getAlarm() {
      return storage.alarmAt;
    },
    async setAlarm(ts: number) {
      storage.setAlarmCalls++;
      await storage.beforeWrite?.('setAlarm');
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
    closedCode: null,
    closeCalls: [],
    attachment: null,
    throwOnSend: false,
    send(data: string | Uint8Array) {
      onServerMessage(server, data);
    },
    close(code = 1000, reason?: string) {
      client.closeCalls.push({ code, reason });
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
  };

  server = {
    closedCode: null,
    closeCalls: [],
    attachment: null,
    throwOnSend: false,
    send(data: string | Uint8Array) {
      if (server.throwOnSend) throw new Error('Simulated broken peer socket');
      server.onSend?.(data);
      for (const fn of clientListeners.get('message') ?? []) fn({ data });
    },
    close(code = 1000, reason?: string) {
      server.closeCalls.push({ code, reason });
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
  };

  return [client, server];
}

function createTestEnv(
  opts: {
    now?: () => number;
    randomHex?: (byteLength: number) => string;
    maxSockets?: number;
    createLimit?: number;
    createWindowMs?: number;
  } = {},
) {
  const testWorker = createWorker({ randomHex: opts.randomHex });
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
      now: opts.now,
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
    async connect(hello: Record<string, unknown>, extra: { ip?: string } = {}) {
      const code = typeof hello.code === 'string' ? hello.code : '';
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
    expect(routedIds).toEqual(['ip:203.0.113.10', code1, 'ip:203.0.113.10', code2]);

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

    // Passing an unused ?code= cannot bypass create rate-limiting to create a room with code: null.
    const bypassRes = await testWorker.fetch(
      new Request('https://coop.example/coop?code=DEADBEEF', {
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
    const hostSeat = host.next('seat');
    const code = String(hostSeat.code);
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
    const hostSeat = host.next('seat');
    const code = String(hostSeat.code);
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
    const hostSeat = host.next('seat');
    const code = String(hostSeat.code);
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
    const hostSeat = host.next('seat');
    const code = String(hostSeat.code);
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
    const hostSeat = host.next('seat');
    const code = String(hostSeat.code);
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

  it('persists drafts and heartbeat saves before ack so live DO wake preserves sequence, history, and hash continuity', async () => {
    let clock = 400_000;
    const { connect, getDo, evictDo, serverOf } = createTestEnv({ now: () => clock });

    const host = await connect({});
    const hostSeat = host.next('seat');
    const code = String(hostSeat.code);
    const guest = await connect({ code });
    const { token: guestToken } = guest.next('seat');
    await host.send(ready);
    await guest.send(ready);
    host.drain('state');
    guest.drain('state');

    const slot = getDo(code);
    const order: string[] = [];
    slot.ctx.storage.onPut = (key) => {
      if (key === 'room_snapshot_v1') order.push('storage.put');
    };
    serverOf(host.client).onSend = (raw) => {
      if (typeof raw === 'string') {
        const pkt = JSON.parse(raw) as { type: string };
        order.push(`host.send:${pkt.type}`);
      }
    };

    // Ordered input + draft + unmatched hash with NO hold or disconnect in between.
    // Inputs inside the heartbeat window are acknowledged without a save.
    await host.send({ type: 'input', seq: 1, tick: 0, mask: 4 });
    expect(host.next('ack')).toEqual({ type: 'ack', seq: 1 });
    await guest.send({ type: 'input', seq: 1, tick: 0, mask: 8 });
    expect(guest.next('ack')).toEqual({ type: 'ack', seq: 1 });
    expect(order).not.toContain('storage.put');

    // A draft is saved, together with those inputs, before anyone hears about it.
    order.length = 0;
    await host.send({ type: 'draft', seq: 2, tick: 0, action: 'pick_0' });
    expect(host.next('ack')).toEqual({ type: 'ack', seq: 2 });
    expect(order).toEqual(['storage.put', 'host.send:event', 'host.send:ack']);

    // So is the first command past the heartbeat.
    order.length = 0;
    clock += SNAPSHOT_HEARTBEAT_MS;
    await host.send({ type: 'hash', seq: 3, tick: 0, hash: 0x12345678 });
    expect(host.next('ack')).toEqual({ type: 'ack', seq: 3 });
    expect(order).toEqual(['storage.put', 'host.send:ack']);

    // Wake a hibernated DO while BOTH sockets remain open (no hold/disconnect occurred).
    evictDo(code);

    // Sequence & next continuity: host's seq 4 (tick 1) MUST be accepted and broadcast as id 4.
    await host.send({ type: 'input', seq: 4, tick: 1, mask: 1 });
    expect(host.next('ack')).toEqual({ type: 'ack', seq: 4 });
    expect(guest.drain('event').at(-1)).toMatchObject({ id: 4, kind: 'input', pilot: 0, tick: 1, mask: 1 });

    // History continuity: guest reconnects from cursor 0 and receives all 4 ordered events.
    await guest.close();
    const resumed = await connect({ code, token: guestToken, cursor: 0 });
    expect(resumed.next('seat')).toMatchObject({ pilot: 1, received: 1 });
    expect(resumed.next('event')).toMatchObject({ id: 1, kind: 'input', pilot: 0, tick: 0, mask: 4 });
    expect(resumed.next('event')).toMatchObject({ id: 2, kind: 'input', pilot: 1, tick: 0, mask: 8 });
    expect(resumed.next('event')).toMatchObject({ id: 3, kind: 'draft', pilot: 0, tick: 0, action: 'pick_0' });
    expect(resumed.next('event')).toMatchObject({ id: 4, kind: 'input', pilot: 0, tick: 1, mask: 1 });

    // Unmatched hash continuity: guest sends a conflicting hash for tick 0 -> desync detected!
    await resumed.send({ type: 'hash', seq: 2, tick: 0, hash: 0xdeadbeef });
    expect(host.next('end').reason).toMatch(/out of sync/);
    expect(resumed.next('end').reason).toMatch(/out of sync/);
  });

  it('retries colliding creates across DOs, reserves codes atomically before hello, and returns 503 after 8 collisions', async () => {
    const seq = [
      'AAAA1111',
      'AAAA1111',
      'BBBB2222',
      'CCCC3333',
      'CCCC3333',
      'DDDD4444',
      ...Array(8).fill('AAAA1111'),
    ];
    let idx = 0;
    const { env, worker: testWorker, connect, socketOf, flush, getDo } = createTestEnv({
      randomHex: () => seq[idx++] ?? 'FFFF9999',
      createLimit: 20,
    });

    // Host 1 creates AAAA1111.
    const host1 = await connect({});
    expect(host1.next('seat').code).toBe('AAAA1111');

    // Host 2 initially collides on AAAA1111 (409 from DO), Worker retries and creates BBBB2222.
    const host2 = await connect({});
    expect(host2.next('seat').code).toBe('BBBB2222');
    expect(getDo('AAAA1111').instance.hub.roomCount()).toBe(1);
    expect(getDo('BBBB2222').instance.hub.roomCount()).toBe(1);

    // Guest 2 joins BBBB2222 and reaches Host 2 in its owning DO.
    const guest2 = await connect({ code: 'BBBB2222' });
    expect(guest2.next('seat')).toMatchObject({ code: 'BBBB2222', pilot: 1 });

    // Atomic reservation before hello: Host A upgrades on CCCC3333 without sending hello yet.
    const pendingRes = await testWorker.fetch(
      new Request('https://coop.example/coop', {
        headers: { origin: 'https://tokenbrice.github.io', upgrade: 'websocket' },
      }),
      env,
    );
    expect(pendingRes.status).toBe(200);
    const hostA = createPeer(socketOf(pendingRes), flush);

    // Host B collides on reserved CCCC3333 (409 before WS upgrade) and retries onto DDDD4444.
    const hostB = await connect({});
    expect(hostB.next('seat').code).toBe('DDDD4444');

    // Host A now sends hello and claims CCCC3333 cleanly.
    await hostA.send({ type: 'hello', version: 'cf-test' });
    expect(hostA.next('seat').code).toBe('CCCC3333');

    // 8 consecutive collisions exhaust retries and return 503.
    const exhausted = await testWorker.fetch(
      new Request('https://coop.example/coop', {
        headers: { origin: 'https://tokenbrice.github.io', upgrade: 'websocket' },
      }),
      env,
    );
    expect(exhausted.status).toBe(503);
  });

  it('preserves unseated connectedAt in socket attachment and closes idle unseated sockets at the first hello alarm after wake', async () => {
    let clock = 500_000;
    const { env, worker: testWorker, socketOf, getDo, evictDo } = createTestEnv({
      now: () => clock,
      randomHex: () => 'CAFEBABE',
    });

    const res = await testWorker.fetch(
      new Request('https://coop.example/coop', {
        headers: { origin: 'https://tokenbrice.github.io', upgrade: 'websocket' },
      }),
      env,
    );
    const client = socketOf(res);
    const slot = getDo('CAFEBABE');
    expect(slot.ctx.storage.alarmAt).toBe(clock + HELLO_TIMEOUT_MS + 1);

    // Hibernate/evict the DO before the first hello alarm fires.
    const woken = evictDo('CAFEBABE');
    clock = woken.ctx.storage.alarmAt!;
    await woken.instance.alarm();

    expect(client.closedCode).toBe(1000);
    expect(woken.ctx.storage.alarmAt).toBeNull();
    expect(woken.instance.hub.roomCount()).toBe(0);
  });

  it('ignores closing, mismatched-token, wrong-code, and disconnected-seat sockets during hydration', async () => {
    let clock = 600_000;
    const { connect, getDo, evictDo, serverOf } = createTestEnv({ now: () => clock });

    const host = await connect({});
    const hostSeat = host.next('seat');
    const code = String(hostSeat.code);
    const guest1 = await connect({ code });
    const guest1Seat = guest1.next('seat');
    const guest1Server = serverOf(guest1.client);

    // Scenario A: Guest 1 disconnects in lobby and Guest 2 reclaims pilot 1 with a new token.
    await guest1.close();
    const guest2 = await connect({ code });
    const guest2Seat = guest2.next('seat');
    expect(guest2Seat.token).not.toBe(guest1Seat.token);

    // Inject stale open zombie sockets: (1) old token for pilot 1, (2) wrong room code, (3) CLOSING readyState for pilot 0.
    const slot = getDo(code);
    const zombieOldToken: FakeSocket = {
      readyState: 1,
      closedCode: null,
      closeCalls: [],
      attachment: {
        mode: 'join',
        routedCode: code,
        connectedAt: clock,
        closed: false,
        seat: { code, pilot: 1, token: guest1Seat.token, lastRx: clock + 5000 },
      },
      throwOnSend: false,
      send() {},
      close(c = 1000) {
        zombieOldToken.closedCode = c;
      },
      serializeAttachment(v: unknown) {
        zombieOldToken.attachment = structuredClone(v);
      },
      deserializeAttachment() {
        return structuredClone(zombieOldToken.attachment);
      },
      addEventListener() {},
    };
    const zombieWrongCode: FakeSocket = {
      ...zombieOldToken,
      closedCode: null,
      closeCalls: [],
      attachment: {
        mode: 'join',
        routedCode: 'OTHER999',
        connectedAt: clock,
        closed: false,
        seat: { code: 'OTHER999', pilot: 1, token: guest2Seat.token, lastRx: clock + 5000 },
      },
      close(c = 1000) {
        zombieWrongCode.closedCode = c;
      },
      deserializeAttachment() {
        return structuredClone(zombieWrongCode.attachment);
      },
    };
    const closingPilot0: FakeSocket = {
      ...zombieOldToken,
      readyState: 2, // CLOSING
      closedCode: null,
      closeCalls: [],
      attachment: {
        mode: 'create',
        routedCode: code,
        connectedAt: clock,
        closed: false,
        seat: { code, pilot: 0, token: hostSeat.token, lastRx: clock + 9000 },
      },
      close(c = 1000) {
        closingPilot0.closedCode = c;
      },
      deserializeAttachment() {
        return structuredClone(closingPilot0.attachment);
      },
    };
    slot.ctx.hibernatedSockets.add(zombieOldToken);
    slot.ctx.hibernatedSockets.add(zombieWrongCode);
    slot.ctx.hibernatedSockets.add(closingPilot0);
    // Sanity check old closed server socket had its attachment invalidated.
    expect(guest1Server.deserializeAttachment()).toEqual({ closed: true });

    // Wake DO: stale sockets are closed, while real host & guest2 stay bound. The CLOSING socket is ignored
    // so webSocketClose can still answer it with its real close code.
    evictDo(code);
    await host.send({ type: 'ping', t: 1 });
    expect(host.next('pong')).toEqual({ type: 'pong', t: 1 });
    await guest2.send({ type: 'ping', t: 2 });
    expect(guest2.next('pong')).toEqual({ type: 'pong', t: 2 });
    expect(zombieOldToken.closedCode).toBe(1000);
    expect(zombieWrongCode.closedCode).toBe(1000);
    expect(closingPilot0.closedCode).toBeNull();

    // Scenario B: Start game, disconnect guest2, inject open zombie carrying guest2's token -> must NOT resurrect disconnected pilot!
    await host.send(ready);
    await guest2.send(ready);
    await guest2.close();
    host.drain('state');

    const zombieResurrect: FakeSocket = {
      ...zombieOldToken,
      readyState: 1,
      closedCode: null,
      closeCalls: [],
      attachment: {
        mode: 'join',
        routedCode: code,
        connectedAt: clock,
        closed: false,
        seat: { code, pilot: 1, token: guest2Seat.token, lastRx: clock + 5000 },
      },
      close(c = 1000) {
        zombieResurrect.closedCode = c;
      },
      deserializeAttachment() {
        return structuredClone(zombieResurrect.attachment);
      },
    };
    slot.ctx.hibernatedSockets.add(zombieResurrect);
    evictDo(code);
    await host.send({ type: 'hold', value: true });
    expect(zombieResurrect.closedCode).toBe(1000);
    expect(host.next('state')).toMatchObject({ connected: [true, false] });
  });

  it('enforces shared per-IP creation quota across distinct Worker isolates via IP-keyed DO storage', async () => {
    let clock = 700_000;
    const { env, evictDo, getDo } = createTestEnv({
      now: () => clock,
      createLimit: 2,
      createWindowMs: 60_000,
    });
    const workerA = createWorker();
    const workerB = createWorker();

    const reqFor = (ip: string) =>
      new Request('https://coop.example/coop', {
        headers: {
          origin: 'https://tokenbrice.github.io',
          upgrade: 'websocket',
          'cf-connecting-ip': ip,
        },
      });

    // Isolate A consumes 1 of 2; Isolate B consumes 2 of 2 on the shared IP DO.
    const r1 = await workerA.fetch(reqFor('198.51.100.7'), env);
    expect(r1.status).toBe(200);
    const r2 = await workerB.fetch(reqFor('198.51.100.7'), env);
    expect(r2.status).toBe(200);

    // Both isolates are now blocked with 429, even across IP DO eviction.
    evictDo('ip:198.51.100.7');
    const r3 = await workerA.fetch(reqFor('198.51.100.7'), env);
    expect(r3.status).toBe(429);
    expect(Number(r3.headers.get('retry-after'))).toBeGreaterThan(0);

    const r4 = await workerB.fetch(reqFor('198.51.100.7'), env);
    expect(r4.status).toBe(429);

    // Distinct IP uses its own DO and is unaffected.
    const otherIp = await workerB.fetch(reqFor('198.51.100.8'), env);
    expect(otherIp.status).toBe(200);

    // Advancing past windowMs and running alarm prunes IP DO storage and restores quota.
    const ipSlot = getDo('ip:198.51.100.7');
    clock += 60_001;
    await ipSlot.instance.alarm();
    expect(ipSlot.ctx.storage.map.size).toBe(0);
    expect(ipSlot.ctx.storage.alarmAt).toBeNull();

    const r5 = await workerA.fetch(reqFor('198.51.100.7'), env);
    expect(r5.status).toBe(200);
  });

  it('sends reciprocal close frames in webSocketClose with normalized codes when not already closed', async () => {
    const { connect, getDo, serverOf } = createTestEnv();

    const host = await connect({});
    const hostSeat = host.next('seat');
    const code = String(hostSeat.code);
    const slot = getDo(code);
    const hostServer = serverOf(host.client);

    // Normal close code 1001 while socket is CLOSING (readyState = 2).
    hostServer.readyState = 2;
    await slot.instance.webSocketClose(hostServer, 1001, 'going away', true);
    expect(hostServer.closeCalls).toEqual([{ code: 1001, reason: 'going away' }]);

    // Non-sendable close codes (1005, 1006, 1015) normalize to 1000.
    for (const badCode of [1005, 1006, 1015]) {
      const dummy: FakeSocket = {
        readyState: 2,
        closedCode: null,
        closeCalls: [],
        attachment: null,
        throwOnSend: false,
        send() {},
        close(c = 1000, r?: string) {
          dummy.closeCalls.push({ code: c, reason: r });
          dummy.closedCode = c;
        },
        serializeAttachment() {},
        deserializeAttachment() {
          return null;
        },
        addEventListener() {},
      };
      await slot.instance.webSocketClose(dummy, badCode, 'abnormal', false);
      expect(dummy.closeCalls).toEqual([{ code: 1000, reason: 'abnormal' }]);
    }

    // Already CLOSED socket (readyState = 3) does not call ws.close again.
    const closedSock: FakeSocket = {
      readyState: 3,
      closedCode: 1000,
      closeCalls: [],
      attachment: null,
      throwOnSend: false,
      send() {},
      close(c = 1000, r?: string) {
        closedSock.closeCalls.push({ code: c, reason: r });
      },
      serializeAttachment() {},
      deserializeAttachment() {
        return null;
      },
      addEventListener() {},
    };
    await slot.instance.webSocketClose(closedSock, 1000, 'done', true);
    expect(closedSock.closeCalls).toEqual([]);
  });

  it('reconciles a CLOSING socket skipped during hibernation wake in a long game without immediate expiry', async () => {
    let clock = 50_000;
    const { connect, getDo, evictDo, serverOf } = createTestEnv({ now: () => clock });

    const host = await connect({});
    const code = String(host.next('seat').code);
    const guest = await connect({ code });
    guest.next('seat');
    await host.send({ type: 'ready', weapon: 'wpn_spread', autofire: true });
    await guest.send({ type: 'ready', weapon: 'wpn_beam', autofire: true });
    host.drain('state');
    guest.drain('state');

    // Advance well beyond GRACE_MS while both pilots actively heartbeat (fresh lastRx, stale pre-game lastSeen).
    clock += GRACE_MS * 3;
    await host.send({ type: 'ping', t: clock });
    host.next('pong');
    await guest.send({ type: 'ping', t: clock });
    guest.next('pong');
    const guestServer = serverOf(guest.client);
    // Simulate DO hibernation eviction followed by wake via webSocketClose while guest's socket is CLOSING (2).
    guestServer.readyState = 2;
    evictDo(code);
    const woken = getDo(code);
    await woken.instance.webSocketClose(guestServer, 1001, 'going away', true);

    // Peer receives disconnect/hold state with a full GRACE_MS window immediately on wake.
    expect(guestServer.closeCalls.at(-1)).toEqual({ code: 1001, reason: 'going away' });
    const state = host.next('state');
    expect(state).toMatchObject({
      connected: [true, false],
      held: [false, true],
      reconnectMs: GRACE_MS,
    });

    // Running an alarm right after wake must NOT expire the room early from stale pre-hibernation lastSeen.
    clock += 1000;
    await woken.instance.alarm();
    expect(woken.instance.hub.roomCount()).toBe(1);
    expect(host.drain('end')).toEqual([]);

    // Keep host heartbeating until the fresh GRACE_MS window elapses, then alarm expires the room cleanly.
    const expireAt = clock + GRACE_MS;
    while (clock < expireAt) {
      clock = Math.min(expireAt, clock + 10_000);
      await host.send({ type: 'ping', t: clock });
      host.next('pong');
    }
    clock += 5;
    await woken.instance.alarm();
    expect(woken.instance.hub.roomCount()).toBe(0);
    expect(host.next('end').reason).toMatch(/expired after disconnection/);
  });

  const SNAPSHOT_KEY = 'room_snapshot_v1';
  type Snapshot = { rooms: { serial: number; slots: ({ connected: boolean; received: number } | null)[] }[] };
  const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  const upgrade = (query = '', headers: Record<string, string> = {}) =>
    new Request('https://coop.example/coop' + query, {
      headers: { origin: 'https://tokenbrice.github.io', upgrade: 'websocket', ...headers },
    });

  /** Two launched pilots with drained queues, plus direct access to their DO and server sockets. */
  async function launch(t: ReturnType<typeof createTestEnv>) {
    const host = await t.connect({});
    const hostSeat = host.next('seat');
    const code = String(hostSeat.code);
    const guest = await t.connect({ code });
    const guestSeat = guest.next('seat');
    await host.send(ready);
    await guest.send(ready);
    host.drain('state');
    guest.drain('state');
    const slot = t.getDo(code);
    return {
      host,
      guest,
      code,
      hostToken: String(hostSeat.token),
      guestToken: String(guestSeat.token),
      storage: slot.ctx.storage,
      hostServer: t.serverOf(host.client),
      guestServer: t.serverOf(guest.client),
      say: (server: FakeSocket, msg: object) => t.getDo(code).instance.webSocketMessage(server, JSON.stringify(msg)),
      snapshot: () => slot.ctx.storage.map.get(SNAPSHOT_KEY) as Snapshot,
    };
  }

  describe('durability and ordering (BUG-16)', () => {
    it('keeps event ids monotone when both pilots send while the first save is still pending', async () => {
      const { host, guest, storage, hostServer, guestServer, say, snapshot } = await launch(createTestEnv());
      let writes = 0;
      storage.beforeWrite = () => sleep(writes++ === 0 ? 15 : 0);
      await Promise.all([
        say(hostServer, { type: 'draft', seq: 1, tick: 0, action: 'pick_0' }),
        say(guestServer, { type: 'draft', seq: 1, tick: 0, action: 'pick_1' }),
      ]);
      for (const peer of [host, guest]) {
        expect(peer.drain('event')).toMatchObject([{ id: 1, pilot: 0 }, { id: 2, pilot: 1 }]);
      }
      expect(snapshot().rooms[0]!.serial).toBe(2);
    });

    it('never acknowledges a command whose save failed, and accepts it again after a reconnect', async () => {
      const t = createTestEnv();
      const { host, guest, code, hostToken, storage, hostServer, guestServer, say, snapshot } = await launch(t);
      const draft = { type: 'draft', seq: 1, tick: 0, action: 'pick_0' };
      storage.beforeWrite = async (op) => {
        await sleep(1);
        if (op === 'put') throw new Error('Simulated storage failure');
      };
      const failed = say(hostServer, draft);
      const queuedRetry = say(hostServer, draft);
      await expect(failed).rejects.toThrow('Simulated storage failure');
      await expect(queuedRetry).rejects.toThrow('Simulated storage failure');
      storage.beforeWrite = undefined;
      await say(hostServer, draft);
      expect(host.drain('ack')).toEqual([]);
      expect(guest.drain('event')).toEqual([]);
      expect(hostServer.closedCode).toBe(1000);
      expect(guestServer.closedCode).toBeNull();
      expect(snapshot().rooms[0]!.serial).toBe(0);

      const resumed = await t.connect({ code, token: hostToken, cursor: 0 });
      expect(resumed.next('seat')).toMatchObject({ pilot: 0, received: 0 });
      await resumed.send(draft);
      expect(resumed.next('ack')).toEqual({ type: 'ack', seq: 1 });
      expect(guest.drain('event')).toMatchObject([{ id: 1, pilot: 0, action: 'pick_0' }]);
    });

    it('rolls a failed save back to the last acknowledged command, not to the older saved snapshot', async () => {
      const t = createTestEnv();
      const { host, guest, code, hostToken, storage, hostServer, guestServer, say, snapshot } = await launch(t);
      await say(hostServer, { type: 'input', seq: 1, tick: 0, mask: 4 });
      await say(guestServer, { type: 'input', seq: 1, tick: 0, mask: 8 });
      expect(host.next('ack')).toEqual({ type: 'ack', seq: 1 });
      expect(snapshot().rooms[0]!.serial).toBe(0);

      storage.beforeWrite = (op) => {
        if (op === 'put') throw new Error('Simulated storage failure');
      };
      const draft = { type: 'draft', seq: 2, tick: 1, action: 'pick_0' };
      await expect(say(hostServer, draft)).rejects.toThrow('Simulated storage failure');
      expect(hostServer.closedCode).toBe(1000);
      storage.beforeWrite = undefined;

      const resumed = await t.connect({ code, token: hostToken, cursor: 2 });
      expect(resumed.next('seat')).toMatchObject({ pilot: 0, received: 1 });
      await resumed.send(draft);
      expect(resumed.next('ack')).toEqual({ type: 'ack', seq: 2 });
      expect(guest.drain('event').at(-1)).toMatchObject({ id: 3, pilot: 0, action: 'pick_0' });
      await say(guestServer, { type: 'input', seq: 2, tick: 1, mask: 8 });
      expect(guest.next('ack')).toEqual({ type: 'ack', seq: 2 });
    });

    it('keeps the other pilot attached when deleting the room fails', async () => {
      const { guest, storage, hostServer, guestServer, say, snapshot } = await launch(createTestEnv());
      const attachment = guestServer.deserializeAttachment();
      storage.beforeWrite = op => {
        if (op === 'delete') throw new Error('Simulated delete failure');
      };
      await expect(say(hostServer, { type: 'leave' })).rejects.toThrow('delete failure');
      expect(hostServer.deserializeAttachment()).toEqual({ closed: true });
      expect(guestServer.deserializeAttachment()).toEqual(attachment);
      expect(guest.drain('end')).toEqual([]);
      storage.beforeWrite = undefined;
      await say(guestServer, { type: 'ping', t: 1 });
      expect(guest.next('pong')).toMatchObject({ t: 1 });
      expect(guestServer.closeCalls).toEqual([]);
      expect(snapshot().rooms[0]!.slots).toMatchObject([{ connected: false }, { connected: true }]);
    });

    it('closes a broken socket only once when its end packet fails', async () => {
      const { host, guestServer } = await launch(createTestEnv());
      guestServer.throwOnSend = true;
      await host.send({ type: 'leave' });
      expect(guestServer.closeCalls).toEqual([{ code: 1000 }]);
      expect(guestServer.deserializeAttachment()).toEqual({ closed: true });
    });

    it.each(['error', 'close'])('sends one close frame when %s arrives first', async first => {
      const t = createTestEnv();
      const { code, host, guestServer } = await launch(t);
      const { instance } = t.getDo(code);
      guestServer.readyState = 2;
      const close = () => instance.webSocketClose(guestServer, 1001, 'going away');
      const error = () => instance.webSocketError(guestServer);
      if (first === 'error') {
        await error();
        await close();
      } else {
        await close();
        await error();
      }
      expect(guestServer.closeCalls).toEqual([first === 'error' ? { code: 1000 } : { code: 1001, reason: 'going away' }]);
      expect(host.drain('state')).toMatchObject([{ connected: [true, false] }]);
    });

    it('still delivers a saved event when scheduling the alarm fails, and schedules it on the next message', async () => {
      let clock = 100_000;
      const { host, guest, storage, hostServer, say } = await launch(createTestEnv({ now: () => clock }));
      clock = storage.alarmAt! + 1;
      const staleAlarm = storage.alarmAt;
      storage.beforeWrite = (op) => {
        if (op === 'setAlarm') throw new Error('Simulated alarm failure');
      };
      await expect(say(hostServer, { type: 'input', seq: 1, tick: 0, mask: 4 })).rejects.toThrow('alarm failure');
      expect(guest.drain('event')).toMatchObject([{ id: 1 }]);
      expect(host.next('ack')).toEqual({ type: 'ack', seq: 1 });
      expect(storage.alarmAt).toBe(staleAlarm);
      storage.beforeWrite = undefined;
      await say(hostServer, { type: 'ping', t: 1 });
      expect(storage.alarmAt).toBeGreaterThanOrEqual(clock);
    });

    it.each([2, undefined])('answers a close that wakes the DO only with its own code (readyState %s)', async (state) => {
      const t = createTestEnv();
      const { code, host, guestServer } = await launch(t);
      guestServer.readyState = state;
      await t.evictDo(code).instance.webSocketClose(guestServer, 1001, 'going away', true);
      expect(guestServer.closeCalls).toEqual([{ code: 1001, reason: 'going away' }]);
      expect(host.drain('state')).toMatchObject([{ connected: [true, false], held: [false, true] }]);
    });

    it('saves a send-error disconnect before webSocketMessage settles', async () => {
      const { guest, storage, hostServer, guestServer, say, snapshot } = await launch(createTestEnv());
      storage.beforeWrite = () => sleep(2);
      hostServer.throwOnSend = true;
      await say(guestServer, { type: 'input', seq: 1, tick: 0, mask: 8 });
      expect(snapshot().rooms[0]!.slots).toMatchObject([{ connected: false }, { connected: true, received: 1 }]);
      expect(guest.next('event')).toMatchObject({ id: 1 });
      expect(guest.next('state')).toMatchObject({ connected: [false, true] });
    });

    it('saves alarm() changes before broadcasting them and finishes cleanup before it settles', async () => {
      let clock = 100_000;
      const t = createTestEnv({ now: () => clock });
      const { code, host, storage, hostServer, guestServer, say, snapshot } = await launch(t);
      clock += WATCHDOG_MS - 1;
      await say(hostServer, { type: 'ping', t: clock });
      clock += 2;
      const connectedWhenSent: boolean[] = [];
      hostServer.onSend = () => connectedWhenSent.push(snapshot().rooms[0]!.slots[1]!.connected);
      storage.beforeWrite = () => sleep(2);
      await t.getDo(code).instance.alarm();
      expect(guestServer.closedCode).toBe(1000);
      expect(host.drain('state')).toMatchObject([{ connected: [true, false] }]);
      expect(connectedWhenSent).toEqual([false]);

      // The surviving socket breaks while the expiry notice is sent; the alarm must still settle cleanly.
      clock += GRACE_MS + 1;
      hostServer.throwOnSend = true;
      await t.getDo(code).instance.alarm();
      expect(storage.map.size).toBe(0);
      expect(storage.alarmAt).toBeNull();
    });
  });

  describe('snapshot write throttling (BUG-97)', () => {
    afterEach(() => {
      vi.useRealTimers();
    });
    const snapshotWrites = (storage: FakeStorage) => storage.puts.filter((key) => key === SNAPSHOT_KEY).length;

    it('cuts steady-state input writes by more than 99%, to one save per heartbeat', async () => {
      let clock = 100_000;
      const { host, guest, storage, snapshot } = await launch(createTestEnv({ now: () => clock }));
      storage.puts.length = 0;
      const ticks = 3_600;
      const startedAt = clock;
      for (let tick = 0, seq = 0; tick < ticks; tick++) {
        clock += 17;
        seq++;
        await host.send({ type: 'input', tick, mask: 4, seq });
        await guest.send({ type: 'input', tick, mask: 5, seq });
        if ((tick + 1) % 300 === 0 && tick + 1 < ticks) {
          seq++;
          for (const pilot of [host, guest]) await pilot.send({ type: 'hash', tick: tick + 1, hash: 7, seq });
        }
      }
      expect(guest.drain('event').at(-1)).toMatchObject({ id: ticks * 2 });
      const writes = snapshotWrites(storage);
      expect(writes).toBeGreaterThanOrEqual(Math.floor((clock - startedAt) / (SNAPSHOT_HEARTBEAT_MS + 17)));
      expect(writes).toBeLessThanOrEqual(Math.ceil((clock - startedAt) / SNAPSHOT_HEARTBEAT_MS));
      expect(writes / (ticks * 2)).toBeLessThan(0.01);
      // Storage never trails the room by more than one heartbeat of two-pilot input.
      expect(ticks * 2 - snapshot().rooms[0]!.serial).toBeLessThanOrEqual((SNAPSHOT_HEARTBEAT_MS / 17) * 2 + 2);
    });

    it('saves every structural room event at once, inside the heartbeat window', async () => {
      const clock = 100_000;
      const t = createTestEnv({ now: () => clock });
      const host = await t.connect({});
      const code = String(host.next('seat').code);
      const { storage } = t.getDo(code).ctx;
      let hostSeq = 0;
      let guest: Awaited<ReturnType<typeof t.connect>> | undefined;
      let guestToken = '';
      expect(snapshotWrites(storage)).toBe(1);
      const steps: [string, () => Promise<unknown>][] = [
        ['join', async () => {
          guest = await t.connect({ code });
          guestToken = String(guest.next('seat').token);
        }],
        ['host ready', () => host.send(ready)],
        ['guest ready and start', () => guest!.send(ready)],
        ['hold', () => host.send({ type: 'hold', value: true })],
        ['release', () => host.send({ type: 'hold', value: false })],
        ['draft', () => host.send({ type: 'draft', seq: ++hostSeq, tick: 0, action: 'pick_0' })],
        ['disconnect', () => guest!.close()],
        ['reconnect', async () => {
          guest = await t.connect({ code, token: guestToken, cursor: 0 });
        }],
        ['finished', () => host.send({ type: 'finished', tick: 0, finalStateHash: 1 })],
      ];
      for (const [label, step] of steps) {
        // Unsaved input precedes each event, so the event itself has to force the save.
        if (hostSeq > 0) await host.send({ type: 'input', seq: ++hostSeq, tick: hostSeq - 2, mask: 0 });
        storage.puts.length = 0;
        await step();
        expect(snapshotWrites(storage), label).toBe(1);
        expect(storage.map.get(SNAPSHOT_KEY), label).toEqual(t.getDo(code).instance.hub.exportSnapshot());
      }
      // An error ends the room and removes its snapshot at once.
      await guest!.send({ type: 'input', seq: 99, tick: 0, mask: 0 });
      expect(host.next('end').reason).toBe('Missing command.');
      expect(storage.map.has(SNAPSHOT_KEY)).toBe(false);
    });

    it('saves the tail once traffic stops, retries a failed save, then lets the DO hibernate', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const t = createTestEnv({ now: () => 100_000 });
      const { host, guest, code, guestToken, storage, hostServer, guestServer, snapshot } = await launch(t);
      expect(vi.getTimerCount()).toBe(0);
      await host.send({ type: 'input', seq: 1, tick: 0, mask: 4 });
      await guest.send({ type: 'input', seq: 1, tick: 0, mask: 8 });
      expect(snapshot().rooms[0]!.serial).toBe(0);
      expect(vi.getTimerCount()).toBe(1);

      storage.beforeWrite = () => {
        throw new Error('Simulated storage failure');
      };
      await vi.advanceTimersByTimeAsync(SNAPSHOT_HEARTBEAT_MS);
      expect(snapshot().rooms[0]!.serial).toBe(0);
      expect([hostServer.closedCode, guestServer.closedCode]).toEqual([null, null]);
      storage.beforeWrite = undefined;
      await vi.advanceTimersByTimeAsync(SNAPSHOT_HEARTBEAT_MS);
      expect(snapshot().rooms[0]!.serial).toBe(2);
      // A pending timer blocks hibernation, so none may remain after the save.
      expect(vi.getTimerCount()).toBe(0);

      t.evictDo(code);
      await host.send({ type: 'input', seq: 2, tick: 1, mask: 1 });
      expect(guest.drain('event').at(-1)).toMatchObject({ id: 3, pilot: 0, tick: 1 });
      await guest.close();
      const resumed = await t.connect({ code, token: guestToken, cursor: 0 });
      expect(resumed.drain('event')).toMatchObject([{ id: 1 }, { id: 2 }, { id: 3 }]);
    });

    it('ends the room instead of desyncing when a crash loses inputs since the last heartbeat', async () => {
      const t = createTestEnv({ now: () => 100_000 });
      const { host, guest, code, guestToken } = await launch(t);
      await host.send({ type: 'input', seq: 1, tick: 0, mask: 4 });
      await guest.send({ type: 'input', seq: 1, tick: 0, mask: 8 });
      host.drain('ack');
      guest.drain('ack');
      t.evictDo(code);
      const resumed = await t.connect({ code, token: guestToken, cursor: 2 });
      expect(resumed.next('end').reason).toBe('Reconnect window expired.');
      await host.send({ type: 'input', seq: 2, tick: 1, mask: 4 });
      expect(host.next('end').reason).toBe('Missing command.');
      expect(guest.next('end').reason).toBe('Missing command.');
      expect(t.getDo(code).instance.hub.roomCount()).toBe(0);
    });
  });

  it('holds a lone host lobby for the reconnect grace across eviction, then deletes it by alarm', async () => {
    let clock = 100_000;
    const t = createTestEnv({ now: () => clock });
    const host = await t.connect({});
    const seat = host.next('seat');
    const code = String(seat.code);
    const { storage } = t.getDo(code).ctx;
    await host.close();
    expect(storage.alarmAt).toBe(clock + GRACE_MS + 1);
    t.evictDo(code);

    clock += GRACE_MS;
    const returned = await t.connect({ code, token: seat.token, cursor: 0 });
    expect(returned.next('seat')).toMatchObject({ pilot: 0, code, token: seat.token });
    await returned.close();
    const evicted = t.evictDo(code);
    clock = storage.alarmAt!;
    await evicted.instance.alarm();
    expect(evicted.instance.hub.roomCount()).toBe(0);
    expect(storage.map.size).toBe(0);
    expect(storage.alarmAt).toBeNull();
  });

  describe('write amplification and quotas (BUG-17)', () => {
    it('sets at most 2 alarms across 600 steady ticks', async () => {
      let clock = 100_000;
      const { host, guest, storage } = await launch(createTestEnv({ now: () => clock }));
      storage.setAlarmCalls = 0;
      for (let tick = 0; tick < 600; tick++) {
        clock += 17;
        await host.send({ type: 'input', tick, mask: 4, seq: tick + 1 });
        await guest.send({ type: 'input', tick, mask: 5, seq: tick + 1 });
      }
      expect(guest.drain('event').at(-1)).toMatchObject({ id: 1200 });
      expect(storage.setAlarmCalls).toBeLessThanOrEqual(2);
      expect(storage.alarmAt).not.toBeNull();
    });

    it('writes nothing for repeated 429s until an old entry expires', async () => {
      let clock = 100_000;
      const t = createTestEnv({ now: () => clock, createLimit: 1 });
      const request = () => t.worker.fetch(upgrade('', { 'cf-connecting-ip': '203.0.113.5' }), t.env);
      expect((await request()).status).toBe(200);
      const { storage } = t.getDo('ip:203.0.113.5').ctx;
      storage.puts.length = 0;
      storage.setAlarmCalls = 0;
      for (let i = 0; i < 5; i++) expect((await request()).status).toBe(429);
      expect(storage.puts).toEqual([]);
      expect(storage.setAlarmCalls).toBe(0);
      clock += 60_000;
      expect((await request()).status).toBe(200);
    });

    it('ignores a hold that changes nothing', async () => {
      const { host, guest, storage } = await launch(createTestEnv());
      await host.send({ type: 'hold', value: true });
      expect(guest.drain('state')).toHaveLength(1);
      storage.puts.length = 0;
      for (let i = 0; i < 5; i++) await host.send({ type: 'hold', value: true });
      expect(guest.drain('state')).toEqual([]);
      expect(storage.puts).toEqual([]);
      await host.send({ type: 'hold', value: false });
      expect(guest.drain('state')).toMatchObject([{ held: [false, false] }]);
    });

    it('accepts only 8-digit hex codes and never writes to the DO behind an unused one', async () => {
      const t = createTestEnv();
      for (const bad of ['ABCD', 'ABCDEFGH', 'DEADBEEF0']) {
        expect((await t.worker.fetch(upgrade('?code=' + bad), t.env)).status).toBe(400);
      }
      expect(t.getDoCalls()).toBe(0);
      const ghost = createPeer(t.socketOf(await t.worker.fetch(upgrade('?code=deadbeef'), t.env)), t.flush);
      const { storage } = t.getDo('DEADBEEF').ctx;
      await ghost.send({ type: 'hello', version: 'cf-test', code: 'DEADBEEF' });
      expect(ghost.next('end').reason).toMatch(/not found or expired/);
      expect(storage.setAlarmCalls).toBe(0);
      expect(storage.puts).toEqual([]);
    });

    it('caps a room at 16 sockets by default', async () => {
      const t = createTestEnv();
      const code = String((await t.connect({})).next('seat').code);
      expect(MAX_ROOM_SOCKETS).toBe(16);
      for (let i = 1; i < MAX_ROOM_SOCKETS; i++) {
        expect((await t.worker.fetch(upgrade('?code=' + code), t.env)).status).toBe(200);
      }
      expect((await t.worker.fetch(upgrade('?code=' + code), t.env)).status).toBe(503);
    });

    it.each([
      ['2001:db8:1:2::1', '2001:db8:1:2::/64'],
      ['2001:0DB8:0001:0002:ffff:eeee:dddd:cccc', '2001:db8:1:2::/64'],
      ['2001:db8:1:3::1', '2001:db8:1:3::/64'],
      ['2001:db8::1', '2001:db8:0:0::/64'],
      ['::1', '0:0:0:0::/64'],
      ['64:ff9b::192.0.2.1', '64:ff9b:0:0::/64'],
      ['::ffff:192.0.2.1', '192.0.2.1'],
      ['192.0.2.1', '192.0.2.1'],
    ])('keys the quota of %s as %s', async (ip, key) => {
      const t = createTestEnv();
      await t.worker.fetch(upgrade('', { 'cf-connecting-ip': ip }), t.env);
      expect(t.routedIds[0]).toBe('ip:' + key);
    });

    it('shares one quota across an IPv6 /64', async () => {
      const t = createTestEnv({ createLimit: 1 });
      const from = async (ip: string) => (await t.worker.fetch(upgrade('', { 'cf-connecting-ip': ip }), t.env)).status;
      expect(await from('2001:db8:1:2::1')).toBe(200);
      expect(await from('2001:db8:1:2:aaaa::9')).toBe(429);
      expect(await from('2001:db8:1:3::1')).toBe(200);
    });

    it('trusts x-forwarded-for only with TRUST_XFF=1 and treats an empty header as unknown', async () => {
      const t = createTestEnv();
      const key = async (headers: Record<string, string>, trust?: string) => {
        t.routedIds.length = 0;
        await t.worker.fetch(upgrade('', headers), { ...t.env, TRUST_XFF: trust });
        return t.routedIds[0];
      };
      const forwarded = { 'x-forwarded-for': '198.51.100.1, 10.0.0.1' };
      expect(await key(forwarded)).toBe('ip:unknown');
      expect(await key(forwarded, '1')).toBe('ip:198.51.100.1');
      expect(await key({ 'x-forwarded-for': '' }, '1')).toBe('ip:unknown');
      expect(await key({ ...forwarded, 'cf-connecting-ip': '203.0.113.9' }, '1')).toBe('ip:203.0.113.9');
    });
  });

  describe('protocol parity with the Node relay (BUG-56)', () => {
    it('accepts a configured origin with a trailing slash', async () => {
      const t = createTestEnv();
      const env = { ...t.env, COOP_ORIGINS: 'https://other.example/, https://tokenbrice.github.io/' };
      expect((await t.worker.fetch(upgrade(), env)).status).toBe(200);
    });

    it('accepts a lowercase padded room code in hello', async () => {
      const t = createTestEnv({ randomHex: () => 'cafebabe' });
      const code = String((await t.connect({})).next('seat').code);
      expect(code).toBe('CAFEBABE');
      const guest = createPeer(t.socketOf(await t.worker.fetch(upgrade('?code=' + code), t.env)), t.flush);
      await guest.send({ type: 'hello', version: 'cf-test', code: ' cafebabe ' });
      expect(guest.next('seat')).toMatchObject({ code, pilot: 1 });
    });

    it('measures the frame limit in UTF-8 bytes and ends the room for both pilots', async () => {
      const { host, guest } = await launch(createTestEnv());
      await host.send({ type: 'ping', pad: 'é'.repeat(900) });
      expect(host.next('pong').type).toBe('pong');
      await host.send({ type: 'ping', pad: 'é'.repeat(1100) });
      expect(host.next('end').reason).toBe('Invalid room message.');
      expect(guest.next('end').reason).toBe('Invalid room message.');
    });

    it('extends the lobby on a join but not on pings, across eviction', async () => {
      let clock = 100_000;
      const t = createTestEnv({ now: () => clock });
      const host = await t.connect({});
      const code = String(host.next('seat').code);
      const pilots = [host];
      const idle = async (until: number) => {
        // The relay sweeps only on alarm(), so one ping after the jump keeps the watchdog satisfied.
        clock = until;
        for (const pilot of pilots) await pilot.send({ type: 'ping', t: clock });
      };
      await idle(clock + 9 * 60_000);
      const guest = await t.connect({ code });
      expect(guest.next('seat').pilot).toBe(1);
      pilots.push(guest);
      const joinedAt = clock;
      t.evictDo(code);
      await idle(joinedAt + IDLE_LOBBY_TTL_MS);
      await t.getDo(code).instance.alarm();
      expect(host.drain('end')).toEqual([]);
      clock += 1;
      await t.getDo(code).instance.alarm();
      expect(host.next('end').reason).toMatch(/inactivity/);
    });

    it('lets both pilots leave a finished run without a wingmate-left notice', async () => {
      const { host, guest, storage } = await launch(createTestEnv());
      const result = { type: 'finished', tick: 0, finalStateHash: 1 };
      await host.send(result);
      await guest.send(result);
      await host.send({ type: 'leave' });
      expect(host.client.closedCode).toBe(1000);
      expect(guest.client.closedCode).toBeNull();
      await guest.send({ type: 'leave' });
      for (const peer of [host, guest]) expect(peer.drain('end')).toEqual([]);
      expect(storage.map.size).toBe(0);
    });

    it('caps drafts at 128 per 32 accepted ticks, across eviction', async () => {
      const t = createTestEnv();
      const { host, guest, code } = await launch(t);
      let seq = 0;
      const draft = (tick: number) => host.send({ type: 'draft', seq: ++seq, tick, action: 'pick_0' });
      for (let i = 0; i < 128; i++) await draft(0);
      for (let tick = 0; tick < 32; tick++) {
        await host.send({ type: 'input', seq: ++seq, tick, mask: 0 });
      }
      for (let i = 0; i < 128; i++) await draft(32 - (i % 32));
      expect(guest.drain('event')).toHaveLength(288);
      t.evictDo(code);
      await draft(32);
      expect(guest.next('end').reason).toBe('Draft limit exceeded.');
    });
  });
});
