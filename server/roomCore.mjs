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
const GRACE_MS = 120_000;
const HELLO_TIMEOUT_MS = 10_000;
const MAX_ROOMS = 512;
const MAX_HISTORY = 512;
const MAX_MSG_PER_SEC = 360;
export const MAX_PAYLOAD_BYTES = 2048;

const integer = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;

function defaultRandomHex(byteLength) {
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

export function parseAllowedOrigins(raw) {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : String(raw).split(',');
  return list.map((s) => s.trim()).filter(Boolean);
}

/**
 * Creates a room hub managing up to 512 in-memory 2-pilot lockstep rooms.
 *
 * Each connected transport passes a lightweight socket adapter:
 *   `{ isOpen(): boolean, send(text: string): void, close(code?: number): void, terminate(): void }`
 */
export function createRoomHub(options = {}) {
  const now = options.now ?? (() => Date.now());
  const randomHex = options.randomHex ?? defaultRandomHex;
  const randomUint32 = options.randomUint32 ?? defaultRandomUint32;
  const rooms = new Map();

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

  function end(room, reason) {
    rooms.delete(room.code);
    for (const p of room.slots) {
      sendJson(p?.ws, { type: 'end', reason });
      p?.ws?.close();
    }
  }

  function broadcast(room, event) {
    const packet = { type: 'event', id: ++room.serial, ...event };
    room.history.push(packet);
    if (room.history.length > MAX_HISTORY) room.history.shift();
    for (const p of room.slots) sendJson(p?.ws, packet);
  }

  function sweep() {
    const t = now();
    for (const room of rooms.values()) {
      if (room.slots.some((p) => p && !p.finished && !p.ws && t - p.lastSeen > GRACE_MS)) {
        end(room, 'Room expired after disconnection.');
      }
    }
  }

  function attachConnection(socket) {
    let room;
    let seat;
    let pilot;
    let count = 0;
    let since = now();
    const timeout = setTimeout(() => {
      if (!seat) socket.terminate();
    }, HELLO_TIMEOUT_MS);
    if (typeof timeout === 'object' && typeof timeout.unref === 'function') timeout.unref();

    function reject(reason) {
      sendJson(socket, { type: 'end', reason });
      socket.close(1008);
    }

    function onMessage(raw) {
      const t = now();
      if (t - since > 1000) {
        count = 0;
        since = t;
      }
      if (++count > MAX_MSG_PER_SEC) return reject('Room message limit exceeded.');
      if (typeof raw !== 'string' || raw.length > MAX_PAYLOAD_BYTES) {
        return reject('Invalid room message.');
      }
      let m;
      try {
        m = JSON.parse(raw);
      } catch {
        return reject('Invalid room message.');
      }
      if (!m || typeof m !== 'object' || !socket.isOpen()) return;

      if (!seat) {
        if (m.type !== 'hello' || typeof m.version !== 'string' || m.version.length > 100) {
          return reject('Incompatible game version.');
        }
        if (m.code == null) {
          if (m.token) return reject('Seat expired.');
          if (rooms.size >= MAX_ROOMS) return reject('All rooms are busy. Try again later.');
          let code;
          do {
            code = randomHex(4).toUpperCase();
          } while (rooms.has(code));
          room = {
            code,
            version: m.version,
            slots: [null, null],
            start: null,
            campaign: m.campaign === 'classic' ? 'classic' : 'core',
            serial: 0,
            history: [],
            hashes: new Map(),
          };
          rooms.set(code, room);
        } else {
          room = rooms.get(m.code);
          if (!room) return reject('Room not found or expired.');
          if (room.version !== m.version) return reject('Game versions differ. Refresh both devices.');
        }
        pilot = m.token ? room.slots.findIndex((p) => p?.token === m.token) : room.slots.indexOf(null);
        if (pilot < 0) return reject(m.token ? 'Seat expired.' : 'Both seats are taken.');
        if (m.token && (!integer(m.cursor, room.serial) || room.serial - m.cursor > room.history.length)) {
          return reject('Reconnect window expired.');
        }
        seat = room.slots[pilot] ??= {
          token: randomHex(24),
          choice: null,
          next: 0,
          received: 0,
          held: false,
        };
        clearTimeout(timeout);
        const old = seat.ws;
        seat.ws = socket;
        old?.close();
        sendJson(socket, { type: 'seat', pilot, code: room.code, token: seat.token, received: seat.received });
        if (m.token) {
          for (const e of room.history) if (e.id > m.cursor) sendJson(socket, e);
        }
        state(room);
        return;
      }

      if (seat.ws !== socket || !rooms.has(room.code)) return;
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
        return;
      }
      if (m.type === 'leave' && seat.finished && !room.slots.every((p) => p?.finished)) {
        socket.close();
        return;
      }
      if (m.type === 'leave') return end(room, 'Your wingmate left the room.');
      if (m.type === 'ready' && (seat.choice || room.start)) return;
      if (m.type === 'ready') {
        if (!WEAPONS.has(m.weapon) || typeof m.autofire !== 'boolean') return reject('Invalid aircraft.');
        seat.choice = { weapon: m.weapon, autofire: m.autofire };
        state(room);
        return;
      }
      if (!room.start) return;
      if (m.type === 'hold' && typeof m.value === 'boolean') {
        if (room.slots.some((p) => p.finished)) return;
        seat.held = m.value;
        state(room);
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
      sendJson(socket, { type: 'ack', seq: m.seq });
    }

    function onClose() {
      clearTimeout(timeout);
      if (seat && seat.ws === socket && rooms.has(room.code)) {
        seat.ws = null;
        seat.lastSeen = now();
        seat.held = !!room.start && !room.slots.some((p) => p.finished);
        state(room);
      }
    }

    return { onMessage, onClose };
  }

  return {
    attachConnection,
    sweep,
    roomCount: () => rooms.size,
  };
}
