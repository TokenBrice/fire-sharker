// Cloudflare Worker + SQLite-backed Durable Object relay for Fire Sharker online co-op.
// Shares the exact room protocol with `server/rooms.mjs` via `server/roomCore.mjs`.
// Uses per-room DO routing, WebSocket Hibernation API, Alarms, and SQLite grace snapshots.
import {
  GRACE_MS,
  HELLO_TIMEOUT_MS,
  IDLE_LOBBY_TTL_MS,
  MAX_SOCKETS,
  WATCHDOG_MS,
  createRoomHub,
  defaultRandomHex,
  parseAllowedOrigins,
} from '../roomCore.mjs';

export { GRACE_MS, HELLO_TIMEOUT_MS, IDLE_LOBBY_TTL_MS, MAX_SOCKETS, WATCHDOG_MS };

const SNAPSHOT_KEY = 'room_snapshot_v1';
const QUOTA_KEY = 'create_quota_v1';
const ROOM_CODE_RE = /^[0-9A-Z]{4,16}$/;
const DEFAULT_CREATE_LIMIT = 10;
const DEFAULT_CREATE_WINDOW_MS = 60_000;
const MAX_CREATE_ATTEMPTS = 8;
const INTERNAL_HEADER_MODE = 'x-coop-room-mode';
const INTERNAL_HEADER_CODE = 'x-coop-room-code';
const INTERNAL_HEADER_LIMIT = 'x-coop-create-limit';
const INTERNAL_HEADER_WINDOW = 'x-coop-create-window-ms';

function safeClose(ws, code) {
  try {
    if (code === 1000 || code === 1008 || (typeof code === 'number' && code >= 3000 && code <= 4999)) {
      ws.close(code);
    } else {
      ws.close(1000);
    }
  } catch {
    /* Already closed or closing. */
  }
}

function textResponse(body, status, extraHeaders = undefined) {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', ...extraHeaders },
  });
}

function parsePositiveInt(raw, fallback) {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export function createWorker(options = {}) {
  const randomHex = options.randomHex ?? defaultRandomHex;

  function checkCreateQuota(env, ip, limit, windowMs) {
    const id = env.COOP_ROOMS.idFromName('ip:' + ip);
    const stub = env.COOP_ROOMS.get(id);
    const quotaReq = new Request('https://coop.internal/quota', {
      method: 'POST',
      headers: {
        [INTERNAL_HEADER_MODE]: 'quota',
        [INTERNAL_HEADER_LIMIT]: String(limit),
        [INTERNAL_HEADER_WINDOW]: String(windowMs),
      },
    });
    return stub.fetch(quotaReq);
  }

  function forwardToDo(request, env, mode, code) {
    const headers = new Headers(request.headers);
    headers.delete(INTERNAL_HEADER_MODE);
    headers.delete(INTERNAL_HEADER_CODE);
    headers.delete(INTERNAL_HEADER_LIMIT);
    headers.delete(INTERNAL_HEADER_WINDOW);
    headers.set(INTERNAL_HEADER_MODE, mode);
    headers.set(INTERNAL_HEADER_CODE, code);
    const forwarded = new Request(request.url, { method: request.method, headers });
    const id = env.COOP_ROOMS.idFromName(code);
    const stub = env.COOP_ROOMS.get(id);
    return stub.fetch(forwarded);
  }

  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      if (url.pathname === '/health') {
        return textResponse('ok\n', 200);
      }
      if (url.pathname !== '/coop') {
        return textResponse('Not found\n', 404);
      }
      const allowed = parseAllowedOrigins(env?.COOP_ORIGINS);
      if (allowed.length) {
        const origin = request.headers.get('origin') ?? '';
        if (!allowed.includes(origin)) {
          return textResponse('Forbidden origin\n', 403);
        }
      }
      if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
        return textResponse('Expected WebSocket upgrade\n', 426);
      }

      const rawCode = url.searchParams.get('code') ?? url.searchParams.get('room');
      if (rawCode !== null && rawCode.trim() !== '') {
        const code = rawCode.trim().toUpperCase();
        if (!ROOM_CODE_RE.test(code)) {
          return textResponse('Invalid room code\n', 400);
        }
        return forwardToDo(request, env, 'join', code);
      }

      const limit = parsePositiveInt(env?.COOP_CREATE_LIMIT, DEFAULT_CREATE_LIMIT);
      const windowMs = parsePositiveInt(env?.COOP_CREATE_WINDOW_MS, DEFAULT_CREATE_WINDOW_MS);
      const ip =
        request.headers.get('cf-connecting-ip') ??
        request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
        'unknown';
      const quotaRes = await checkCreateQuota(env, ip, limit, windowMs);
      if (quotaRes.status === 429) {
        return textResponse('Too many room creations. Try again later.\n', 429, {
          'retry-after': quotaRes.headers.get('retry-after') ?? '1',
        });
      }
      if (!quotaRes.ok) {
        return textResponse('Room quota service unavailable.\n', 503);
      }

      for (let attempt = 0; attempt < MAX_CREATE_ATTEMPTS; attempt++) {
        const code = randomHex(4).toUpperCase();
        const res = await forwardToDo(request, env, 'create', code);
        if (res.status !== 409) return res;
      }
      return textResponse('All rooms are busy. Try again later.\n', 503);
    },
  };
}

export default createWorker();

export class CoopRooms {
  constructor(ctx, env, options = {}) {
    this.ctx = ctx ?? null;
    this.env = env ?? null;
    this.now = options.now ?? (() => Date.now());
    this.maxSockets = options.maxSockets ?? MAX_SOCKETS;
    this.createWebSocketPair = options.createWebSocketPair ?? (() => new WebSocketPair());
    this.createUpgradeResponse =
      options.createUpgradeResponse ?? ((client) => new Response(null, { status: 101, webSocket: client }));
    this.connections = new Map();
    this.hydrated = false;
    this.hydrating = null;
    this.snapshotDirty = false;
    this.alarmAt = null;
    this.activeOutbox = null;
    this.quotaLock = Promise.resolve();
    this.quotaExpiry = null;
    this.quotaFallback = null;
    this.hub = createRoomHub({
      ...options,
      now: this.now,
      useInternalTimers: false,
      strictRoutedCode: true,
      onStateChange: () => {
        this.snapshotDirty = true;
      },
    });
    if (typeof this.ctx?.blockConcurrencyWhile === 'function') {
      this.ctx.blockConcurrencyWhile(() => this.ensureHydrated());
    }
  }

  deliverSend(server, entry, text) {
    if (entry.wireClosed) return;
    try {
      server.send(text);
    } catch {
      entry.open = false;
      entry.wireClosed = true;
      if (!entry.cleanupScheduled) {
        entry.cleanupScheduled = true;
        queueMicrotask(() => {
          safeClose(server, 1000);
          void this.cleanupConnection(server);
        });
      }
    }
  }

  flushOutbox(outbox) {
    for (const op of outbox) {
      if (op.kind === 'send') {
        this.deliverSend(op.server, op.entry, op.text);
      } else {
        op.entry.wireClosed = true;
        safeClose(op.server, op.code);
      }
    }
  }

  createEntry(server, connOptions) {
    const connectedAt = Number.isFinite(connOptions.connectedAt) ? connOptions.connectedAt : this.now();
    const entry = {
      open: true,
      wireClosed: false,
      cleaned: false,
      cleanupScheduled: false,
      conn: null,
      mode: connOptions.mode ?? null,
      routedCode: connOptions.preferredCode ?? null,
      connectedAt,
    };

    const adapter = {
      isOpen: () => entry.open,
      send: (text) => {
        if (!entry.open) return;
        if (this.activeOutbox) {
          this.activeOutbox.push({ kind: 'send', server, entry, text });
        } else {
          this.deliverSend(server, entry, text);
        }
      },
      close: (code) => {
        entry.open = false;
        if (this.activeOutbox) {
          this.activeOutbox.push({ kind: 'close', server, entry, code });
          this.detachConnectionSync(server);
        } else {
          entry.wireClosed = true;
          safeClose(server, code);
          void this.cleanupConnection(server);
        }
      },
      terminate: () => {
        entry.open = false;
        if (this.activeOutbox) {
          this.activeOutbox.push({ kind: 'close', server, entry, code: 1000 });
          this.detachConnectionSync(server);
        } else {
          entry.wireClosed = true;
          safeClose(server, 1000);
          void this.cleanupConnection(server);
        }
      },
    };

    entry.conn = this.hub.attachConnection(adapter, { ...connOptions, connectedAt });
    this.connections.set(server, entry);
    return entry;
  }

  syncAttachment(server, entry) {
    if (typeof server.serializeAttachment !== 'function') return;
    const seat = entry.conn?.getSeatInfo() ?? null;
    try {
      server.serializeAttachment({
        mode: entry.mode,
        routedCode: entry.routedCode,
        connectedAt: entry.connectedAt,
        seat,
        closed: false,
      });
    } catch {
      /* Socket already closed. */
    }
  }

  hasPendingCreate(code) {
    for (const entry of this.connections.values()) {
      if (entry.open && !entry.cleaned && entry.mode === 'create' && entry.routedCode === code) {
        return true;
      }
    }
    return false;
  }

  async ensureHydrated() {
    if (this.hydrated) return;
    if (this.hydrating) return this.hydrating;
    this.hydrating = (async () => {
      const storage = this.ctx?.storage;
      if (storage && typeof storage.get === 'function') {
        const snap = await storage.get(SNAPSHOT_KEY);
        if (snap) this.hub.importSnapshot(snap);
        const quota = await storage.get(QUOTA_KEY);
        if (quota && Array.isArray(quota.timestamps) && quota.timestamps.length > 0 && Number.isFinite(quota.windowMs)) {
          this.quotaExpiry = quota.timestamps[0] + quota.windowMs + 1;
        }
      }
      if (storage && typeof storage.getAlarm === 'function') {
        this.alarmAt = (await storage.getAlarm()) ?? null;
      }
      const existingSockets =
        typeof this.ctx?.getWebSockets === 'function' ? this.ctx.getWebSockets() : [];
      const seatedCandidates = [];
      const unseatedCandidates = [];
      for (const ws of existingSockets) {
        if (this.connections.has(ws)) continue;
        if (typeof ws.readyState === 'number' && ws.readyState !== 1) {
          safeClose(ws, 1000);
          continue;
        }
        const attachment =
          typeof ws.deserializeAttachment === 'function' ? ws.deserializeAttachment() : null;
        if (attachment?.closed === true) {
          safeClose(ws, 1000);
          continue;
        }
        const mode = attachment?.mode ?? null;
        const routedCode = attachment?.routedCode ?? null;
        const connectedAt = Number.isFinite(attachment?.connectedAt) ? attachment.connectedAt : undefined;
        const seatInfo = attachment?.seat ?? null;
        if (seatInfo) {
          seatedCandidates.push({ ws, mode, routedCode, connectedAt, seatInfo });
        } else {
          unseatedCandidates.push({ ws, mode, routedCode, connectedAt });
        }
      }
      seatedCandidates.sort((a, b) => (Number(b.seatInfo?.lastRx) || 0) - (Number(a.seatInfo?.lastRx) || 0));
      for (const cand of seatedCandidates) {
        if (!this.hub.canReattach(cand.seatInfo)) {
          safeClose(cand.ws, 1000);
          continue;
        }
        this.createEntry(cand.ws, {
          mode: cand.mode,
          preferredCode: cand.mode === 'create' ? cand.routedCode : null,
          allowCreate: cand.mode !== 'join',
          connectedAt: cand.connectedAt,
          reattach: {
            code: cand.seatInfo.code,
            pilot: cand.seatInfo.pilot,
            token: cand.seatInfo.token,
            lastRx: cand.seatInfo.lastRx,
          },
        });
      }
      for (const cand of unseatedCandidates) {
        this.createEntry(cand.ws, {
          mode: cand.mode,
          preferredCode: cand.mode === 'create' ? cand.routedCode : null,
          allowCreate: cand.mode !== 'join',
          connectedAt: cand.connectedAt,
        });
      }
      const reconciled = this.hub.reconcileDisconnectedSeats();
      this.hydrated = true;
      if (reconciled) {
        await this.flushState();
      }
    })();
    try {
      await this.hydrating;
    } finally {
      this.hydrating = null;
    }
  }

  async syncAlarm(force = false) {
    const storage = this.ctx?.storage;
    if (!storage || typeof storage.setAlarm !== 'function') return;
    let next = this.hub.nextDeadline();
    if (this.quotaExpiry !== null && (next === null || this.quotaExpiry < next)) {
      next = this.quotaExpiry;
    }
    if (next === null) {
      if (this.alarmAt !== null || force) {
        this.alarmAt = null;
        if (typeof storage.deleteAlarm === 'function') await storage.deleteAlarm();
      }
      return;
    }
    const t = this.now();
    const scheduled = Math.max(next, t);
    if (this.alarmAt === null || scheduled < this.alarmAt || this.alarmAt <= t || (force && scheduled !== this.alarmAt)) {
      this.alarmAt = scheduled;
      await storage.setAlarm(scheduled);
    }
  }

  async flushState(forceAlarm = false) {
    const storage = this.ctx?.storage;
    const stateChanged = this.snapshotDirty;
    if (storage && stateChanged) {
      this.snapshotDirty = false;
      const snap = this.hub.exportSnapshot();
      if (snap) {
        await storage.put(SNAPSHOT_KEY, snap);
      } else {
        await storage.delete(SNAPSHOT_KEY);
      }
    }
    await this.syncAlarm(stateChanged || forceAlarm);
  }

  detachConnectionSync(server) {
    const entry = this.connections.get(server);
    if (!entry || entry.cleaned) return false;
    entry.cleaned = true;
    entry.open = false;
    this.connections.delete(server);
    if (typeof server.serializeAttachment === 'function') {
      try {
        server.serializeAttachment({ closed: true });
      } catch {
        /* Already closed. */
      }
    }
    entry.conn?.onClose();
    return true;
  }

  async cleanupConnection(server) {
    if (!this.detachConnectionSync(server)) return;
    await this.flushState();
  }

  handleQuotaRequest(request) {
    const run = async () => {
      const limit = parsePositiveInt(request.headers.get(INTERNAL_HEADER_LIMIT), DEFAULT_CREATE_LIMIT);
      const windowMs = parsePositiveInt(request.headers.get(INTERNAL_HEADER_WINDOW), DEFAULT_CREATE_WINDOW_MS);
      const t = this.now();
      const storage = this.ctx?.storage;
      let stored = null;
      if (storage && typeof storage.get === 'function') {
        stored = await storage.get(QUOTA_KEY);
      } else {
        stored = this.quotaFallback;
      }
      const rawTimestamps = Array.isArray(stored?.timestamps) ? stored.timestamps : [];
      const timestamps = rawTimestamps.filter(
        (ts) => typeof ts === 'number' && Number.isFinite(ts) && t - ts < windowMs,
      );

      if (timestamps.length >= limit) {
        const oldest = timestamps[0] ?? t;
        const remainingMs = Math.max(1000, windowMs - (t - oldest));
        this.quotaExpiry = oldest + windowMs + 1;
        if (storage && typeof storage.put === 'function') {
          await storage.put(QUOTA_KEY, { timestamps, windowMs });
        } else {
          this.quotaFallback = { timestamps, windowMs };
        }
        await this.syncAlarm();
        return textResponse('Too many room creations. Try again later.\n', 429, {
          'retry-after': String(Math.ceil(remainingMs / 1000)),
        });
      }

      timestamps.push(t);
      this.quotaExpiry = timestamps[0] + windowMs + 1;
      if (storage && typeof storage.put === 'function') {
        await storage.put(QUOTA_KEY, { timestamps, windowMs });
      } else {
        this.quotaFallback = { timestamps, windowMs };
      }
      await this.syncAlarm();
      return textResponse('ok\n', 200);
    };
    const next = this.quotaLock.then(run, run);
    this.quotaLock = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async pruneQuotaStorage() {
    const storage = this.ctx?.storage;
    const t = this.now();
    let stored = null;
    if (storage && typeof storage.get === 'function') {
      stored = await storage.get(QUOTA_KEY);
    } else {
      stored = this.quotaFallback;
    }
    if (!stored || !Array.isArray(stored.timestamps)) {
      this.quotaExpiry = null;
      return;
    }
    const windowMs = parsePositiveInt(stored.windowMs, DEFAULT_CREATE_WINDOW_MS);
    const active = stored.timestamps.filter(
      (ts) => typeof ts === 'number' && Number.isFinite(ts) && t - ts < windowMs,
    );
    if (active.length === 0) {
      this.quotaExpiry = null;
      if (storage && typeof storage.delete === 'function') {
        await storage.delete(QUOTA_KEY);
      } else {
        this.quotaFallback = null;
      }
      return;
    }
    this.quotaExpiry = active[0] + windowMs + 1;
    if (storage && typeof storage.put === 'function') {
      await storage.put(QUOTA_KEY, { timestamps: active, windowMs });
    } else {
      this.quotaFallback = { timestamps: active, windowMs };
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/quota' && request.headers.get(INTERNAL_HEADER_MODE) === 'quota') {
      return this.handleQuotaRequest(request);
    }

    await this.ensureHydrated();
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return textResponse('Expected WebSocket upgrade\n', 426);
    }

    const mode = request.headers.get(INTERNAL_HEADER_MODE);
    const routedCode = request.headers.get(INTERNAL_HEADER_CODE);
    if (mode === 'create') {
      if (!routedCode) {
        return textResponse('Missing room code\n', 400);
      }
      if (this.hub.hasRoom(routedCode) || this.hasPendingCreate(routedCode)) {
        this.hub.sweep();
        await this.flushState();
        if (this.hub.hasRoom(routedCode) || this.hasPendingCreate(routedCode)) {
          return textResponse('Room code conflict\n', 409);
        }
      }
    }

    if (this.connections.size >= this.maxSockets) {
      return textResponse('Too many connections\n', 503);
    }

    const pair = this.createWebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const connOptions = {
      mode,
      preferredCode: mode === 'create' ? routedCode : null,
      allowCreate: mode !== 'join',
    };

    if (typeof this.ctx?.acceptWebSocket === 'function') {
      this.ctx.acceptWebSocket(server);
    } else {
      server.accept();
      server.addEventListener('message', (event) => {
        void this.webSocketMessage(server, event.data);
      });
      server.addEventListener('close', (event) => {
        void this.webSocketClose(server, event?.code, event?.reason, event?.wasClean);
      });
      server.addEventListener('error', () => {
        void this.webSocketError(server);
      });
    }

    const entry = this.createEntry(server, connOptions);
    this.syncAttachment(server, entry);
    await this.syncAlarm();
    return this.createUpgradeResponse(client);
  }

  async webSocketMessage(ws, message) {
    await this.ensureHydrated();
    const entry = this.connections.get(ws);
    if (!entry) return;
    const raw = typeof message === 'string' ? message : null;
    const outbox = [];
    this.activeOutbox = outbox;
    try {
      entry.conn?.onMessage(raw);
    } finally {
      this.activeOutbox = null;
    }
    if (this.connections.has(ws)) {
      this.syncAttachment(ws, entry);
    }
    await this.flushState();
    this.flushOutbox(outbox);
  }

  async webSocketClose(ws, code, reason) {
    await this.ensureHydrated();
    const replyCode =
      typeof code === 'number' &&
      Number.isInteger(code) &&
      code >= 1000 &&
      code < 5000 &&
      code !== 1005 &&
      code !== 1006 &&
      code !== 1015
        ? code
        : 1000;
    if (ws.readyState !== 3) {
      try {
        ws.close(replyCode, typeof reason === 'string' ? reason : '');
      } catch {
        /* Already closed. */
      }
    }
    await this.cleanupConnection(ws);
  }

  async webSocketError(ws) {
    await this.ensureHydrated();
    safeClose(ws, 1000);
    await this.cleanupConnection(ws);
  }

  async alarm() {
    await this.ensureHydrated();
    this.alarmAt = null;
    this.hub.sweep();
    await this.pruneQuotaStorage();
    await this.flushState(true);
  }
}
