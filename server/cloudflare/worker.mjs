// Cloudflare Worker + SQLite-backed Durable Object relay for Fire Sharker online co-op.
// Shares the exact room protocol with `server/rooms.mjs` via `server/roomCore.mjs`.
// Uses per-room DO routing, WebSocket Hibernation API, Alarms, and SQLite grace snapshots.
import {
  GRACE_MS,
  HELLO_TIMEOUT_MS,
  IDLE_LOBBY_TTL_MS,
  WATCHDOG_MS,
  createRoomHub,
  defaultRandomHex,
  parseAllowedOrigins,
} from '../roomCore.mjs';

export { GRACE_MS, HELLO_TIMEOUT_MS, IDLE_LOBBY_TTL_MS, WATCHDOG_MS };

/** Per-room cap: two pilots plus reconnects and refreshes still waiting on hello. */
export const MAX_ROOM_SOCKETS = 16;

const SNAPSHOT_KEY = 'room_snapshot_v1';
const QUOTA_KEY = 'create_quota_v1';
const ROOM_CODE_RE = /^[0-9A-F]{8}$/;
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

/** Collapses an IPv6 address to its /64, the block one subscriber controls. Other values pass through. */
function quotaKeyForIp(ip) {
  const address = ip.toLowerCase().split('%')[0];
  if (!address.includes(':')) return address;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address);
  if (mapped) return mapped[1];
  const halves = address.split('::');
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves[1] ? halves[1].split(':') : [];
  // A trailing dotted quad (`64:ff9b::192.0.2.1`) fills two groups.
  const tailGroups = tail.length + (tail.at(-1)?.includes('.') ? 1 : 0);
  const zeros = halves.length === 2 ? Math.max(0, 8 - head.length - tailGroups) : 0;
  const prefix = [...head, ...Array(zeros).fill('0'), ...tail].slice(0, 4);
  if (halves.length > 2 || prefix.length < 4 || !prefix.every((g) => /^[0-9a-f]{1,4}$/.test(g))) {
    return address;
  }
  return prefix.map((g) => g.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}

/** `x-forwarded-for` is client-controlled unless a trusted proxy sets it, so it needs `TRUST_XFF=1`. */
function clientQuotaKey(request, env) {
  const forwarded =
    env?.TRUST_XFF === '1' ? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() : '';
  return quotaKeyForIp(request.headers.get('cf-connecting-ip')?.trim() || forwarded || 'unknown');
}

export function createWorker(options = {}) {
  const randomHex = options.randomHex ?? defaultRandomHex;

  function checkCreateQuota(env, quotaKey, limit, windowMs) {
    const id = env.COOP_ROOMS.idFromName('ip:' + quotaKey);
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
      const quotaRes = await checkCreateQuota(env, clientQuotaKey(request, env), limit, windowMs);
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
    this.maxSockets = options.maxSockets ?? MAX_ROOM_SOCKETS;
    this.createWebSocketPair = options.createWebSocketPair ?? (() => new WebSocketPair());
    this.createUpgradeResponse =
      options.createUpgradeResponse ?? ((client) => new Response(null, { status: 101, webSocket: client }));
    this.connections = new Map();
    this.hydrated = false;
    this.hydrating = null;
    this.snapshotDirty = false;
    this.alarmAt = null;
    this.closingSockets = new WeakSet();
    // Everything the hub emits queues here and reaches the wire only after `commit` persists it.
    this.activeOutbox = [];
    this.opLock = Promise.resolve();
    this.quotaExpiry = null;
    this.quotaFallback = null;
    this.createHub = () =>
      createRoomHub({
        ...options,
        now: this.now,
        useInternalTimers: false,
        strictRoutedCode: true,
        onStateChange: () => {
          this.snapshotDirty = true;
        },
      });
    this.hub = this.createHub();
    if (typeof this.ctx?.blockConcurrencyWhile === 'function') {
      this.ctx.blockConcurrencyWhile(() => this.ensureHydrated());
    }
  }

  /** Runs `op` after every earlier operation on this Durable Object has settled. */
  runExclusive(op) {
    const next = this.opLock.then(op);
    this.opLock = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  /**
   * Applies a synchronous hub mutation, persists it, then releases the packets it produced.
   * Must run inside `runExclusive` (or hydration), so no other operation can interleave.
   */
  async commit(work, { reschedule = false, forceAlarm = false, offender = null } = {}) {
    let outbox;
    let stateChanged;
    try {
      work();
      outbox = this.activeOutbox;
      this.activeOutbox = [];
      stateChanged = await this.flushState();
    } catch (err) {
      this.discardUnsaved(offender);
      throw err;
    }
    try {
      await this.syncAlarm(forceAlarm || (reschedule && stateChanged), forceAlarm);
    } finally {
      // The snapshot is saved, so its packets must go out even if scheduling the alarm failed.
      await this.flushOutbox(outbox);
    }
  }

  /**
   * After a failed save the hub is ahead of storage, and acknowledging a retry would lose the command.
   * Drop the in-memory room so the next event reloads the last saved snapshot, and close the socket whose
   * command was refused so its client reconnects and retransmits.
   */
  discardUnsaved(offender) {
    const orphaned = typeof this.ctx?.getWebSockets === 'function' ? [] : [...this.connections.keys()];
    for (const entry of this.connections.values()) {
      entry.open = false;
      entry.wireClosed = true;
      entry.cleaned = true;
    }
    this.connections.clear();
    this.activeOutbox = [];
    this.snapshotDirty = false;
    this.hydrated = false;
    this.hub = this.createHub();
    for (const server of offender ? new Set([offender, ...orphaned]) : orphaned) {
      this.markAttachmentClosed(server);
      safeClose(server, 1000);
    }
  }

  async flushOutbox(outbox) {
    const broken = new Set();
    for (const op of outbox) {
      if (op.kind === 'close') {
        op.entry.wireClosed = true;
        safeClose(op.server, op.code);
      } else if (!op.entry.wireClosed) {
        try {
          op.server.send(op.text);
        } catch {
          op.entry.open = false;
          op.entry.wireClosed = true;
          broken.add(op.server);
        }
      }
    }
    // Only after the whole batch, so the resulting disconnect state follows it on every other socket.
    for (const server of broken) {
      safeClose(server, 1000);
      await this.cleanupConnection(server);
    }
  }

  createEntry(server, connOptions) {
    const connectedAt = Number.isFinite(connOptions.connectedAt) ? connOptions.connectedAt : this.now();
    const entry = {
      open: true,
      wireClosed: false,
      cleaned: false,
      conn: null,
      mode: connOptions.mode ?? null,
      routedCode: connOptions.preferredCode ?? null,
      connectedAt,
    };

    const close = (code) => {
      entry.open = false;
      this.activeOutbox.push({ kind: 'close', server, entry, code });
      this.detachConnectionSync(server);
    };
    const adapter = {
      isOpen: () => entry.open,
      send: (text) => {
        if (entry.open) this.activeOutbox.push({ kind: 'send', server, entry, text });
      },
      close,
      terminate: () => close(1000),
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

  /** `closingWs` is the socket whose close event is being handled; hydration must not close or reattach it. */
  async ensureHydrated(closingWs = null) {
    if (closingWs) this.closingSockets.add(closingWs);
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
        // A socket that is already closing gets its real close code from `webSocketClose`.
        if (this.closingSockets.has(ws) || (typeof ws.readyState === 'number' && ws.readyState !== 1)) {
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
      if (this.hub.reconcileDisconnectedSeats()) {
        await this.commit(() => undefined, { reschedule: true });
      }
      this.hydrated = true;
    })();
    try {
      await this.hydrating;
    } finally {
      this.hydrating = null;
    }
  }

  /**
   * Keeps one alarm at or before the next deadline. During steady flight the deadline only moves later, so
   * the pending alarm stays put and `alarm()` reschedules it. `reschedule` also moves it later, and
   * `force` clears it even when no alarm is known to be pending.
   */
  async syncAlarm(reschedule = false, force = false) {
    const storage = this.ctx?.storage;
    if (!storage || typeof storage.setAlarm !== 'function') return;
    let next = this.hub.nextDeadline();
    if (this.quotaExpiry !== null && (next === null || this.quotaExpiry < next)) {
      next = this.quotaExpiry;
    }
    if (next === null) {
      if (this.alarmAt !== null || force) {
        if (typeof storage.deleteAlarm === 'function') await storage.deleteAlarm();
        this.alarmAt = null;
      }
      return;
    }
    const t = this.now();
    const scheduled = Math.max(next, t);
    if (
      this.alarmAt === null ||
      scheduled < this.alarmAt ||
      this.alarmAt <= t ||
      (reschedule && scheduled !== this.alarmAt)
    ) {
      await storage.setAlarm(scheduled);
      this.alarmAt = scheduled;
    }
  }

  /** Saves the room if it changed. `snapshotDirty` clears only once storage has accepted the write. */
  async flushState() {
    if (!this.snapshotDirty) return false;
    const storage = this.ctx?.storage;
    if (storage) {
      const snap = this.hub.exportSnapshot();
      if (snap) {
        await storage.put(SNAPSHOT_KEY, snap);
      } else {
        await storage.delete(SNAPSHOT_KEY);
      }
    }
    this.snapshotDirty = false;
    return true;
  }

  markAttachmentClosed(server) {
    if (typeof server.serializeAttachment !== 'function') return;
    try {
      server.serializeAttachment({ closed: true });
    } catch {
      /* Already closed. */
    }
  }

  detachConnectionSync(server) {
    const entry = this.connections.get(server);
    if (!entry || entry.cleaned) return false;
    entry.cleaned = true;
    entry.open = false;
    this.connections.delete(server);
    this.markAttachmentClosed(server);
    entry.conn?.onClose();
    return true;
  }

  async cleanupConnection(server) {
    if (!this.connections.has(server)) return;
    await this.commit(() => this.detachConnectionSync(server), { reschedule: true });
  }

  handleQuotaRequest(request) {
    return this.runExclusive(async () => {
      await this.ensureHydrated();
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
        // A refusal changes nothing unless old entries expired, so a blocked client cannot force writes.
        if (timestamps.length !== rawTimestamps.length) await this.saveQuota(timestamps, windowMs);
        this.quotaExpiry = oldest + windowMs + 1;
        await this.syncAlarm();
        return textResponse('Too many room creations. Try again later.\n', 429, {
          'retry-after': String(Math.ceil(remainingMs / 1000)),
        });
      }

      timestamps.push(t);
      await this.saveQuota(timestamps, windowMs);
      this.quotaExpiry = timestamps[0] + windowMs + 1;
      await this.syncAlarm();
      return textResponse('ok\n', 200);
    });
  }

  async saveQuota(timestamps, windowMs) {
    const storage = this.ctx?.storage;
    if (storage && typeof storage.put === 'function') {
      await storage.put(QUOTA_KEY, { timestamps, windowMs });
    } else {
      this.quotaFallback = { timestamps, windowMs };
    }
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
    if (active.length !== stored.timestamps.length) await this.saveQuota(active, windowMs);
    this.quotaExpiry = active[0] + windowMs + 1;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/quota' && request.headers.get(INTERNAL_HEADER_MODE) === 'quota') {
      return this.handleQuotaRequest(request);
    }
    return this.runExclusive(() => this.handleUpgrade(request));
  }

  async handleUpgrade(request) {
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
        await this.commit(() => this.hub.sweep(), { reschedule: true });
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
        void this.webSocketClose(server, event?.code, event?.reason);
      });
      server.addEventListener('error', () => {
        void this.webSocketError(server);
      });
    }

    const entry = this.createEntry(server, connOptions);
    this.syncAttachment(server, entry);
    // A guessed code reaches an empty Durable Object; do not let it write an alarm there.
    if (mode !== 'join' || this.hub.hasRoom(routedCode)) await this.syncAlarm();
    return this.createUpgradeResponse(client);
  }

  webSocketMessage(ws, message) {
    return this.runExclusive(async () => {
      await this.ensureHydrated();
      const entry = this.connections.get(ws);
      if (!entry) return;
      await this.commit(
        () => {
          entry.conn.onMessage(typeof message === 'string' ? message : null);
          if (this.connections.has(ws)) this.syncAttachment(ws, entry);
        },
        { offender: ws },
      );
    });
  }

  webSocketClose(ws, code, reason) {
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
    return this.runExclusive(async () => {
      await this.ensureHydrated(ws);
      const entry = this.connections.get(ws);
      if (entry) entry.wireClosed = true;
      if (ws.readyState !== 3) {
        try {
          ws.close(replyCode, typeof reason === 'string' ? reason : '');
        } catch {
          /* Already closed. */
        }
      }
      await this.cleanupConnection(ws);
    });
  }

  webSocketError(ws) {
    return this.runExclusive(async () => {
      await this.ensureHydrated(ws);
      safeClose(ws, 1000);
      await this.cleanupConnection(ws);
    });
  }

  alarm() {
    return this.runExclusive(async () => {
      await this.ensureHydrated();
      this.alarmAt = null;
      await this.pruneQuotaStorage();
      await this.commit(() => this.hub.sweep(), { forceAlarm: true });
    });
  }
}
