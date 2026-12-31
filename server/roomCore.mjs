// Transport-agnostic online co-op room protocol shared by the Node (`ws`) relay and the Cloudflare Durable Object relay.
// Uses only standard ECMAScript + Web Crypto (`crypto.getRandomValues`) so it runs identically in Node and Workers.

export const RELAY_WEAPONS = Object.freeze([
  'wpn_spread',
  'wpn_seeker',
  'wpn_flamer',
  'wpn_flame',
  'wpn_beam',
  'wpn_chakram',
]);
const WEAPONS = new Set(RELAY_WEAPONS);
const DRAFT_ACTION = /^(pick_[0-2]|reroll|swap_([0-7]|cancel|skip))$/;
export const GRACE_MS = 120_000;
export const HELLO_TIMEOUT_MS = 10_000;
export const IDLE_LOBBY_TTL_MS = 10 * 60_000;
export const WATCHDOG_MS = 20_000;
export const MAX_SOCKETS = 2048;
export const DEFAULT_CREATE_LIMIT = 10;
export const DEFAULT_CREATE_WINDOW_MS = 60_000;
const MAX_ROOMS = 512;
const MAX_HISTORY = 512;
const MAX_MSG_PER_SEC = 360;
const MAX_PING_PER_SEC = 10;
const MAX_CODE_ATTEMPTS = 8;
// A pilot can lead its wingmate by at most 32 ticks, so capping drafts per 32 ticks of that pilot's own
// input keeps a flood from evicting the inputs a disconnected wingmate still has to replay.
const DRAFT_WINDOW_TICKS = 32;
// Refit Bay freezes the tick while pilots can repeatedly pick and cancel a swap.
const MAX_DRAFTS_PER_WINDOW = 128;
export const MAX_PAYLOAD_BYTES = 2048;
const utf8 = new TextEncoder();

const integer = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;

function exceedsPayloadLimit(text) {
  // A UTF-16 code unit encodes to at most 3 UTF-8 bytes, so ordinary packets skip the encoder.
  if (text.length * 3 <= MAX_PAYLOAD_BYTES) return false;
  return text.length > MAX_PAYLOAD_BYTES || utf8.encode(text).length > MAX_PAYLOAD_BYTES;
}

export function defaultRandomHex(byteLength) {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function defaultRandomUint32() {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0];
}

export function getPathname(url) {
  try {
    return new URL(url ?? '/', 'http://localhost').pathname;
  } catch {
    return '';
  }
}

export function parseAllowedOrigins(raw) {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : String(raw).split(',');
  return list.map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
}

/** Collapses an IPv6 address to its /64, the block one subscriber controls. Other values pass through. */
export function quotaKeyForIp(ip) {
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

export function parsePositiveInt(raw, fallback) {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/**
 * Creates a room hub managing up to 512 in-memory 2-pilot lockstep rooms.
 *
 * Each connected transport passes a lightweight socket adapter:
 *   `{ isOpen(): boolean, send(text: string): void, close(code?: number): void, terminate(): void }`
 *
 * `onStateChange(structural)` reports every change a snapshot must hold. `structural` is `false` only for
 * accepted input and hash commands, the 60 Hz traffic a durable host may save on a heartbeat.
 *
 * Connections attached with an `ip` are held to `maxRoomsPerIp` live rooms and `createLimit` new rooms per
 * `createWindowMs`.
 */
export function createRoomHub(options = {}) {
  const now = options.now ?? (() => Date.now());
  const randomHex = options.randomHex ?? defaultRandomHex;
  const randomUint32 = options.randomUint32 ?? defaultRandomUint32;
  const useInternalTimers = options.useInternalTimers ?? true;
  const strictRoutedCode = Boolean(options.strictRoutedCode);
  const onStateChange = options.onStateChange;
  const rooms = new Map();
  const unseated = new Set();
  const maxRoomsPerIp = options.maxRoomsPerIp ?? Infinity;
  const createLimit = options.createLimit ?? DEFAULT_CREATE_LIMIT;
  const createWindowMs = options.createWindowMs ?? DEFAULT_CREATE_WINDOW_MS;
  /** Creation times inside the current window, oldest first, by client address. */
  const creations = new Map();

  function notifyStateChange(structural = true) {
    onStateChange?.(structural);
  }

  function recentCreations(ip, t) {
    return (creations.get(ip) ?? []).filter((ts) => t - ts < createWindowMs);
  }

  function creationRefusal(ip, t) {
    if (ip === undefined) return null;
    let live = 0;
    for (const room of rooms.values()) if (room.ownerIp === ip) live++;
    if (live >= maxRoomsPerIp) return 'Too many open rooms from this network. Close one and try again.';
    if (recentCreations(ip, t).length >= createLimit) return 'Too many room creations. Try again later.';
    return null;
  }

  function sendJson(socket, data) {
    if (!socket?.isOpen()) return;
    socket.send(JSON.stringify(data));
  }

  function state(room) {
    if (!room.start && room.slots.every((p) => p?.ws && p.choice)) {
      room.start = { seed: randomUint32() };
    }
    const offline = room.slots.find((p) => p && !p.ws && !p.finished);
    const data = {
      type: 'state',
      connected: room.slots.map((p) => !!(p?.ws || p?.finished)),
      finished: room.slots.map((p) => !!p?.finished),
      // Send a duration so the client's clock need not match the relay's.
      reconnectMs: offline ? Math.max(0, GRACE_MS - (now() - offline.lastSeen)) : null,
      ready: room.slots.map((p) => p?.choice ?? null),
      held: room.slots.map((p) => !!p?.held),
      campaign: room.campaign,
      start: room.start,
    };
    for (const p of room.slots) sendJson(p?.ws, data);
  }

  function end(room, reason, offender = null, offenderCode = 1008) {
    rooms.delete(room.code);
    for (const p of room.slots) {
      const ws = p?.ws;
      if (!ws) continue;
      p.ws = null;
      sendJson(ws, { type: 'end', reason });
      ws.close(ws === offender ? offenderCode : undefined);
    }
    notifyStateChange();
  }

  function broadcast(room, event) {
    const packet = { type: 'event', id: ++room.serial, ...event };
    room.history.push(packet);
    if (room.history.length > MAX_HISTORY) room.history.shift();
    for (const p of room.slots) sendJson(p?.ws, packet);
  }

  // Every unfinished pilot gets a reconnect window, including a lone host who left the app to share the code.
  function canDiscardRoom(room) {
    return room.slots.every((p) => !p || (!p.ws && p.finished));
  }

  // The idle timeout is for pilots who stay connected. Once all are offline, the reconnect window decides.
  function lobbyCanIdle(room) {
    return !room.start && room.slots.some((p) => p?.ws);
  }

  // Checked on join as well as by the sweep, so a late arrival cannot win the race against the next sweep.
  function reconnectExpired(room, t) {
    return room.slots.some((p) => p && !p.finished && !p.ws && t - p.lastSeen > GRACE_MS);
  }

  function endExpired(room) {
    end(room, 'Room expired after disconnection.');
  }

  function disconnectSeat(room, targetSeat, t) {
    targetSeat.ws = null;
    targetSeat.disconnected = true;
    targetSeat.lastSeen = t;
    if (canDiscardRoom(room)) {
      rooms.delete(room.code);
      notifyStateChange();
      return;
    }
    targetSeat.held = !!room.start && !room.slots.some((p) => p?.finished);
    state(room);
    notifyStateChange();
  }

  function reconcileDisconnectedSeats() {
    const t = now();
    let changed = false;
    for (const room of Array.from(rooms.values())) {
      if (!rooms.has(room.code)) continue;
      const missingSeats = [];
      for (const p of room.slots) {
        if (p && !p.disconnected && !p.ws) {
          missingSeats.push(p);
        }
      }
      if (missingSeats.length === 0) continue;
      changed = true;
      for (const targetSeat of missingSeats) {
        targetSeat.ws = null;
        targetSeat.disconnected = true;
        targetSeat.lastSeen = t;
      }
      if (canDiscardRoom(room)) {
        rooms.delete(room.code);
        continue;
      }
      const anyFinished = room.slots.some((p) => p?.finished);
      for (const targetSeat of missingSeats) {
        targetSeat.held = !!room.start && !anyFinished;
      }
      state(room);
    }
    if (changed) notifyStateChange();
    return changed;
  }

  function removeUnseated(entry) {
    unseated.delete(entry);
    if (entry.timeout !== null) {
      clearTimeout(entry.timeout);
      entry.timeout = null;
    }
  }

  function sweep() {
    const t = now();
    let changed = false;

    for (const entry of Array.from(unseated)) {
      if (t - entry.connectedAt > HELLO_TIMEOUT_MS) {
        removeUnseated(entry);
        entry.socket.terminate();
      }
    }

    for (const room of Array.from(rooms.values())) {
      if (!rooms.has(room.code)) continue;

      for (const p of room.slots) {
        if (p?.ws && t - p.lastRx > WATCHDOG_MS) {
          const stale = p.ws;
          disconnectSeat(room, p, t);
          stale.terminate();
          changed = true;
          if (!rooms.has(room.code)) break;
        }
      }
      if (!rooms.has(room.code)) continue;

      if (canDiscardRoom(room)) {
        rooms.delete(room.code);
        changed = true;
        continue;
      }
      if (lobbyCanIdle(room) && t - room.lastLobbyActivityAt > IDLE_LOBBY_TTL_MS) {
        end(room, 'Room expired due to inactivity.');
        changed = true;
        continue;
      }
      if (reconnectExpired(room, t)) {
        endExpired(room);
        changed = true;
      }
    }

    for (const ip of creations.keys()) {
      const recent = recentCreations(ip, t);
      if (recent.length > 0) creations.set(ip, recent);
      else creations.delete(ip);
    }

    if (changed) notifyStateChange();
  }

  function nextDeadline() {
    let earliest = null;
    const consider = (ts) => {
      if (earliest === null || ts < earliest) earliest = ts;
    };

    for (const entry of unseated) {
      consider(entry.connectedAt + HELLO_TIMEOUT_MS + 1);
    }

    for (const room of rooms.values()) {
      if (canDiscardRoom(room)) {
        consider(now());
        continue;
      }
      if (lobbyCanIdle(room)) consider(room.lastLobbyActivityAt + IDLE_LOBBY_TTL_MS + 1);
      for (const p of room.slots) {
        if (!p) continue;
        if (p.ws) {
          consider(p.lastRx + WATCHDOG_MS + 1);
        } else if (!p.finished) {
          consider(p.lastSeen + GRACE_MS + 1);
        }
      }
    }

    return earliest;
  }

  function exportSnapshot() {
    if (rooms.size === 0) return null;
    const list = [];
    const fallbackNow = now();
    for (const room of rooms.values()) {
      list.push({
        code: room.code,
        version: room.version,
        createdAt: room.createdAt,
        lastLobbyActivityAt: room.lastLobbyActivityAt,
        start: room.start,
        campaign: room.campaign,
        serial: room.serial,
        history: room.history.slice(),
        hashes: Array.from(room.hashes.entries()),
        slots: room.slots.map((p) =>
          p
            ? {
                token: p.token,
                choice: p.choice,
                next: p.next,
                received: p.received,
                draftWindow: p.draftWindow,
                draftCount: p.draftCount,
                held: p.held,
                finished: p.finished,
                connected: Boolean(p.ws),
                lastSeen: p.lastSeen ?? fallbackNow,
                lastRx: p.lastRx ?? fallbackNow,
              }
            : null,
        ),
      });
    }
    return { v: 1, rooms: list };
  }

  function importSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== 'object' || !Array.isArray(snapshot.rooms)) return;
    const fallbackNow = now();
    for (const raw of snapshot.rooms) {
      if (!raw || typeof raw.code !== 'string' || !Array.isArray(raw.slots) || raw.slots.length !== 2) continue;
      if (rooms.has(raw.code)) continue;
      const createdAt = Number.isFinite(raw.createdAt) ? raw.createdAt : fallbackNow;
      const room = {
        code: raw.code,
        version: String(raw.version ?? ''),
        createdAt,
        lastLobbyActivityAt: Number.isFinite(raw.lastLobbyActivityAt) ? raw.lastLobbyActivityAt : createdAt,
        slots: raw.slots.map((p) =>
          p
            ? {
                token: String(p.token),
                choice: p.choice ?? null,
                next: Number.isInteger(p.next) ? p.next : 0,
                received: Number.isInteger(p.received) ? p.received : 0,
                draftWindow: Number.isInteger(p.draftWindow) ? p.draftWindow : 0,
                draftCount: Number.isInteger(p.draftCount) ? p.draftCount : 0,
                held: Boolean(p.held),
                finished: p.finished,
                disconnected: p.connected === false,
                lastSeen: Number.isFinite(p.lastSeen) ? p.lastSeen : fallbackNow,
                lastRx: Number.isFinite(p.lastRx) ? p.lastRx : fallbackNow,
                ws: null,
              }
            : null,
        ),
        start: raw.start ?? null,
        campaign: raw.campaign === 'classic' ? 'classic' : 'core',
        serial: Number.isInteger(raw.serial) ? raw.serial : 0,
        history: Array.isArray(raw.history) ? raw.history.slice(-MAX_HISTORY) : [],
        hashes: new Map(Array.isArray(raw.hashes) ? raw.hashes : []),
      };
      rooms.set(room.code, room);
    }
  }

  function canReattach(reattach) {
    if (!reattach || typeof reattach !== 'object') return false;
    const { code, pilot: reattachPilot, token: reattachToken } = reattach;
    if (
      typeof code !== 'string' ||
      (reattachPilot !== 0 && reattachPilot !== 1) ||
      typeof reattachToken !== 'string' ||
      reattachToken.length === 0
    ) {
      return false;
    }
    const existingRoom = rooms.get(code);
    const existingSeat = existingRoom?.slots?.[reattachPilot];
    return Boolean(
      existingRoom &&
        existingRoom.code === code &&
        existingSeat &&
        existingSeat.token === reattachToken &&
        !existingSeat.disconnected &&
        !existingSeat.ws,
    );
  }

  function attachConnection(socket, connOptions = {}) {
    let room;
    let seat;
    let pilot;
    let count = 0;
    let pingCount = 0;
    let since = now();
    const connectedAt = Number.isFinite(connOptions.connectedAt) ? connOptions.connectedAt : since;
    const unseatedEntry = { socket, connectedAt, timeout: null };

    if (connOptions.reattach && canReattach(connOptions.reattach)) {
      const { code, pilot: reattachPilot, lastRx } = connOptions.reattach;
      const existingRoom = rooms.get(code);
      const existingSeat = existingRoom.slots[reattachPilot];
      room = existingRoom;
      pilot = reattachPilot;
      seat = existingSeat;
      seat.ws = socket;
      seat.disconnected = false;
      seat.lastRx = Number.isFinite(lastRx) ? lastRx : since;
    }

    if (!seat) {
      unseated.add(unseatedEntry);
      if (useInternalTimers) {
        const remaining = Math.max(0, connectedAt + HELLO_TIMEOUT_MS - since);
        unseatedEntry.timeout = setTimeout(() => {
          unseated.delete(unseatedEntry);
          if (!seat) socket.terminate();
        }, remaining);
        unseatedEntry.timeout.unref?.();
      }
    }

    function reject(reason) {
      removeUnseated(unseatedEntry);
      if (seat && seat.ws === socket && rooms.has(room.code)) {
        end(room, reason, socket, 1008);
        return;
      }
      sendJson(socket, { type: 'end', reason });
      socket.close(1008);
    }

    function onMessage(raw) {
      if (seat && (seat.ws !== socket || !rooms.has(room.code))) return;
      if (typeof raw !== 'string' || exceedsPayloadLimit(raw)) {
        return reject('Invalid room message.');
      }
      let m;
      try {
        m = JSON.parse(raw);
      } catch {
        return reject('Invalid room message.');
      }
      if (!socket.isOpen()) return;
      if (!m || typeof m !== 'object' || Array.isArray(m)) {
        return reject('Invalid room message.');
      }

      const t = now();
      if (t - since > 1000) {
        count = 0;
        pingCount = 0;
        since = t;
      }

      if (seat && m.type === 'ping') {
        if (++pingCount > MAX_PING_PER_SEC) return reject('Room message limit exceeded.');
        seat.lastRx = t;
        sendJson(socket, {
          type: 'pong',
          t: typeof m.t === 'number' && Number.isFinite(m.t) ? m.t : t,
        });
        return;
      }

      if (++count > MAX_MSG_PER_SEC) return reject('Room message limit exceeded.');

      if (!seat) {
        if (m.type !== 'hello' || typeof m.version !== 'string' || m.version.length > 100) {
          return reject('Incompatible game version.');
        }
        if (m.code == null) {
          if (connOptions.allowCreate === false) return reject('Room not found or expired.');
          if (m.token) return reject('Seat expired.');
          if (rooms.size >= MAX_ROOMS) return reject('All rooms are busy. Try again later.');
          const refusal = creationRefusal(connOptions.ip, t);
          if (refusal) return reject(refusal);
          let code;
          if (strictRoutedCode) {
            if (
              typeof connOptions.preferredCode !== 'string' ||
              connOptions.preferredCode.length === 0 ||
              rooms.has(connOptions.preferredCode)
            ) {
              return reject('Room code unavailable. Try again.');
            }
            code = connOptions.preferredCode;
          } else {
            code = '';
            for (let attempt = 0; !code && attempt < MAX_CODE_ATTEMPTS; attempt++) {
              const candidate = randomHex(4).toUpperCase();
              if (!rooms.has(candidate)) code = candidate;
            }
            if (!code) return reject('All rooms are busy. Try again later.');
          }
          room = {
            code,
            version: m.version,
            createdAt: t,
            lastLobbyActivityAt: t,
            slots: [null, null],
            start: null,
            campaign: m.campaign === 'classic' ? 'classic' : 'core',
            serial: 0,
            history: [],
            hashes: new Map(),
            ownerIp: connOptions.ip,
          };
          rooms.set(code, room);
          if (connOptions.ip !== undefined) creations.set(connOptions.ip, [...recentCreations(connOptions.ip, t), t]);
        } else {
          room = typeof m.code === 'string' ? rooms.get(m.code.trim().toUpperCase()) : undefined;
          if (room && reconnectExpired(room, t)) {
            endExpired(room);
            room = undefined;
          }
          if (!room) return reject('Room not found or expired.');
          if (room.version !== m.version) return reject('Game versions differ. Refresh both devices.');
        }
        let reclaimedLobbySeat = false;
        if (m.token) {
          pilot = room.slots.findIndex((p) => p?.token === m.token);
        } else {
          pilot = room.slots.indexOf(null);
          if (pilot < 0 && !room.start) {
            pilot = room.slots.findIndex((p) => p && !p.ws);
            reclaimedLobbySeat = pilot >= 0;
          }
        }
        if (pilot < 0) return reject(m.token ? 'Seat expired.' : 'Both seats are taken.');
        if (m.token && (!integer(m.cursor, room.serial) || room.serial - m.cursor > room.history.length)) {
          return reject('Reconnect window expired.');
        }
        if (reclaimedLobbySeat || !room.slots[pilot]) {
          room.slots[pilot] = {
            token: randomHex(24),
            choice: null,
            next: 0,
            received: 0,
            draftWindow: 0,
            draftCount: 0,
            held: false,
            disconnected: false,
            lastSeen: t,
            lastRx: t,
            ws: null,
          };
        }
        seat = room.slots[pilot];
        removeUnseated(unseatedEntry);
        const old = seat.ws;
        seat.ws = socket;
        seat.disconnected = false;
        seat.lastRx = t;
        room.lastLobbyActivityAt = t;
        old?.close();
        sendJson(socket, { type: 'seat', pilot, code: room.code, token: seat.token, received: seat.received });
        if (m.token) {
          for (const e of room.history) if (e.id > m.cursor) sendJson(socket, e);
        }
        state(room);
        notifyStateChange();
        return;
      }

      seat.lastRx = t;

      if (m.type === 'finished' && room.start) {
        if (seat.finished) return;
        if (
          (m.tick !== undefined && !integer(m.tick, Number.MAX_SAFE_INTEGER)) ||
          (m.finalStateHash !== undefined && !integer(m.finalStateHash, 0xffffffff))
        ) {
          return reject('Invalid game result.');
        }
        const other = room.slots[1 - pilot].finished;
        const differs = (key) => other?.[key] !== undefined && m[key] !== undefined && m[key] !== other[key];
        if (differs('tick') || differs('finalStateHash')) {
          return end(room, 'The games fell out of sync. Create a new room.');
        }
        seat.finished = { tick: m.tick, finalStateHash: m.finalStateHash };
        // Both final masks have already been relayed. Let the trailing pilot drain
        // them even if a blur or reconnect raced the last tick.
        for (const p of room.slots) p.held = false;
        state(room);
        notifyStateChange();
        return;
      }
      // Leaving after a finished run is not a desertion, so the wingmate gets no alarming end reason.
      if (m.type === 'leave' && seat.finished) {
        socket.close();
        return;
      }
      if (m.type === 'leave') return end(room, 'Your wingmate left the room.');
      if (m.type === 'ready' && (seat.choice || room.start)) return;
      if (m.type === 'ready') {
        if (!WEAPONS.has(m.weapon) || typeof m.autofire !== 'boolean') return reject('Invalid aircraft.');
        seat.choice = { weapon: m.weapon, autofire: m.autofire };
        room.lastLobbyActivityAt = t;
        state(room);
        notifyStateChange();
        return;
      }
      if (!room.start) return;
      if (m.type === 'hold' && typeof m.value === 'boolean') {
        if (room.slots.some((p) => p.finished)) return;
        if (seat.held === m.value) return;
        seat.held = m.value;
        state(room);
        notifyStateChange();
        return;
      }
      // A resumed socket may retransmit a command whose acknowledgement was lost.
      if (!integer(m.seq, Number.MAX_SAFE_INTEGER)) return reject('Invalid command.');
      if (m.seq <= seat.received) {
        sendJson(socket, { type: 'ack', seq: seat.received });
        return;
      }
      if (m.seq !== seat.received + 1) return reject('Missing command.');
      if (
        m.type === 'input' &&
        m.tick === seat.next &&
        integer(m.mask, 65535) &&
        seat.next < room.slots[1 - pilot].next + 32
      ) {
        seat.next++;
        broadcast(room, { kind: 'input', pilot, tick: m.tick, mask: m.mask });
      } else if (
        m.type === 'draft' &&
        integer(m.tick, seat.next) &&
        m.tick >= seat.next - 32 &&
        typeof m.action === 'string' &&
        DRAFT_ACTION.test(m.action)
      ) {
        // Keyed on accepted inputs, not `m.tick`, which the sender may pick freely inside the 32-tick range.
        const draftWindow = Math.floor(seat.next / DRAFT_WINDOW_TICKS);
        if (seat.draftWindow !== draftWindow) {
          seat.draftWindow = draftWindow;
          seat.draftCount = 0;
        }
        if (++seat.draftCount > MAX_DRAFTS_PER_WINDOW) return reject('Draft limit exceeded.');
        broadcast(room, { kind: 'draft', pilot, tick: m.tick, action: m.action });
      } else if (
        m.type === 'hash' &&
        integer(m.tick, seat.next) &&
        m.tick >= seat.next - 32 &&
        m.tick % 300 === 0 &&
        integer(m.hash, 0xffffffff)
      ) {
        const other = room.hashes.get(m.tick);
        if (other && other.pilot !== pilot) {
          if (other.hash !== m.hash) return end(room, 'The games fell out of sync. Create a new room.');
          room.hashes.delete(m.tick);
        } else {
          if (room.hashes.size >= 4) return end(room, 'A pilot stopped confirming the game state.');
          room.hashes.set(m.tick, { pilot, hash: m.hash });
        }
      } else {
        return reject('Game input sequence mismatch.');
      }
      seat.received = m.seq;
      notifyStateChange(m.type === 'draft');
      sendJson(socket, { type: 'ack', seq: m.seq });
    }

    function onClose() {
      removeUnseated(unseatedEntry);
      if (seat && seat.ws === socket && rooms.has(room.code)) {
        disconnectSeat(room, seat, now());
      }
    }

    function getSeatInfo() {
      if (!seat || !room || !rooms.has(room.code) || seat.ws !== socket) return null;
      return { code: room.code, pilot, token: seat.token, lastRx: seat.lastRx };
    }

    return { onMessage, onClose, getSeatInfo };
  }

  return {
    attachConnection,
    reconcileDisconnectedSeats,
    sweep,
    nextDeadline,
    exportSnapshot,
    importSnapshot,
    canReattach,
    hasRoom: (code) => rooms.has(code),
    roomCount: () => rooms.size,
  };
}
