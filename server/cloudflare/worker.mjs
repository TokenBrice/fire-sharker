// Cloudflare Worker + SQLite-backed Durable Object relay for Fire Sharker online co-op.
// Shares the exact room protocol with `server/rooms.mjs` via `server/roomCore.mjs`.
// Uses per-room DO routing, WebSocket Hibernation API, Alarms, and SQLite grace snapshots.
import {
  GRACE_MS,
  IDLE_LOBBY_TTL_MS,
  MAX_SOCKETS,
  WATCHDOG_MS,
  createRoomHub,
  defaultRandomHex,
  parseAllowedOrigins,
} from '../roomCore.mjs';

export { GRACE_MS, IDLE_LOBBY_TTL_MS, MAX_SOCKETS, WATCHDOG_MS };

const SNAPSHOT_KEY = 'room_snapshot_v1';
const ROOM_CODE_RE = /^[0-9A-Z]{4,16}$/;
const DEFAULT_CREATE_LIMIT = 10;
const DEFAULT_CREATE_WINDOW_MS = 60_000;
const MAX_TRACKED_IPS = 4096;
const INTERNAL_HEADER_MODE = 'x-coop-room-mode';
const INTERNAL_HEADER_CODE = 'x-coop-room-code';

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
  const now = options.now ?? (() => Date.now());
  const randomHex = options.randomHex ?? defaultRandomHex;
  const createBuckets = new Map();

  function checkCreateRateLimit(ip, limit, windowMs) {
    const t = now();
    if (createBuckets.size >= MAX_TRACKED_IPS) {
      for (const [key, entry] of createBuckets) {
        if (t - entry.windowStart >= windowMs) createBuckets.delete(key);
      }
      if (createBuckets.size >= MAX_TRACKED_IPS) createBuckets.clear();
    }
    const bucket = createBuckets.get(ip);
    if (!bucket || t - bucket.windowStart >= windowMs) {
      createBuckets.set(ip, { count: 1, windowStart: t });
      return { allowed: true, retryAfterSec: 0 };
    }
    if (bucket.count >= limit) {
      const remainingMs = Math.max(1000, windowMs - (t - bucket.windowStart));
      return { allowed: false, retryAfterSec: Math.ceil(remainingMs / 1000) };
    }
    bucket.count++;
    return { allowed: true, retryAfterSec: 0 };
  }

  function forwardToDo(request, env, mode, code) {
    const headers = new Headers(request.headers);
    headers.delete(INTERNAL_HEADER_MODE);
    headers.delete(INTERNAL_HEADER_CODE);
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
      const rate = checkCreateRateLimit(ip, limit, windowMs);
      if (!rate.allowed) {
        return textResponse('Too many room creations. Try again later.\n', 429, {
          'retry-after': String(rate.retryAfterSec),
        });
      }

      const code = randomHex(4).toUpperCase();
      return forwardToDo(request, env, 'create', code);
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
    this.hub = createRoomHub({
      ...options,
      now: this.now,
      useInternalTimers: false,
      onStateChange: () => {
        this.snapshotDirty = true;
      },
    });
    if (typeof this.ctx?.blockConcurrencyWhile === 'function') {
      this.ctx.blockConcurrencyWhile(() => this.ensureHydrated());
    }
  }

  createEntry(server, connOptions) {
    const entry = {
      open: true,
      cleaned: false,
      cleanupScheduled: false,
      conn: null,
      mode: connOptions.mode ?? null,
      routedCode: connOptions.preferredCode ?? null,
    };

    const adapter = {
      isOpen: () => entry.open,
      send: (text) => {
        if (!entry.open) return;
        try {
          server.send(text);
        } catch {
          entry.open = false;
          if (!entry.cleanupScheduled) {
            entry.cleanupScheduled = true;
            queueMicrotask(() => {
              safeClose(server, 1000);
              void this.cleanupConnection(server);
            });
          }
        }
      },
      close: (code) => {
        entry.open = false;
        safeClose(server, code);
        void this.cleanupConnection(server);
      },
      terminate: () => {
        entry.open = false;
        safeClose(server, 1000);
        void this.cleanupConnection(server);
      },
    };

    entry.conn = this.hub.attachConnection(adapter, connOptions);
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
        seat,
      });
    } catch {
      /* Socket already closed. */
    }
  }

  async ensureHydrated() {
    if (this.hydrated) return;
    if (this.hydrating) return this.hydrating;
    this.hydrating = (async () => {
      const storage = this.ctx?.storage;
      if (storage && typeof storage.get === 'function') {
        const snap = await storage.get(SNAPSHOT_KEY);
        if (snap) this.hub.importSnapshot(snap);
      }
      if (storage && typeof storage.getAlarm === 'function') {
        this.alarmAt = (await storage.getAlarm()) ?? null;
      }
      const existingSockets =
        typeof this.ctx?.getWebSockets === 'function' ? this.ctx.getWebSockets() : [];
      for (const ws of existingSockets) {
        if (this.connections.has(ws)) continue;
        const attachment =
          typeof ws.deserializeAttachment === 'function' ? ws.deserializeAttachment() : null;
        const mode = attachment?.mode ?? null;
        const routedCode = attachment?.routedCode ?? null;
        const seatInfo = attachment?.seat ?? null;
        this.createEntry(ws, {
          mode,
          preferredCode: mode === 'create' ? routedCode : null,
          allowCreate: mode !== 'join',
          reattach: seatInfo
            ? { code: seatInfo.code, pilot: seatInfo.pilot, lastRx: seatInfo.lastRx }
            : undefined,
        });
      }
      this.hydrated = true;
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
    const next = this.hub.nextDeadline();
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

  async flushState() {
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
    await this.syncAlarm(stateChanged);
  }

  async cleanupConnection(server) {
    const entry = this.connections.get(server);
    if (!entry || entry.cleaned) return;
    entry.cleaned = true;
    entry.open = false;
    this.connections.delete(server);
    entry.conn?.onClose();
    await this.flushState();
  }

  async fetch(request) {
    await this.ensureHydrated();
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return textResponse('Expected WebSocket upgrade\n', 426);
    }
    if (this.connections.size >= this.maxSockets) {
      return textResponse('Too many connections\n', 503);
    }

    const pair = this.createWebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const mode = request.headers.get(INTERNAL_HEADER_MODE);
    const routedCode = request.headers.get(INTERNAL_HEADER_CODE);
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
      server.addEventListener('close', () => {
        void this.webSocketClose(server);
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
    const wasPing = raw !== null && raw.includes('"ping"');
    entry.conn?.onMessage(raw);
    if (this.connections.has(ws) && (this.snapshotDirty || wasPing)) {
      this.syncAttachment(ws, entry);
    }
    await this.flushState();
  }

  async webSocketClose(ws) {
    await this.ensureHydrated();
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
    await this.flushState();
  }
}
