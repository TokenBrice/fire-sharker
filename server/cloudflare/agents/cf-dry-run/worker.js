var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// ../roomCore.mjs
var WEAPONS = /* @__PURE__ */ new Set(["wpn_spread", "wpn_seeker", "wpn_flamer", "wpn_flame", "wpn_beam"]);
var DRAFT_ACTION = /^(pick_[0-2]|reroll|swap_([0-7]|cancel|skip))$/;
var GRACE_MS = 12e4;
var HELLO_TIMEOUT_MS = 1e4;
var MAX_ROOMS = 512;
var MAX_HISTORY = 512;
var MAX_MSG_PER_SEC = 360;
var MAX_PAYLOAD_BYTES = 2048;
var integer = /* @__PURE__ */ __name((n, max) => Number.isInteger(n) && n >= 0 && n <= max, "integer");
function defaultRandomHex(byteLength) {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}
__name(defaultRandomHex, "defaultRandomHex");
function defaultRandomUint32() {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0];
}
__name(defaultRandomUint32, "defaultRandomUint32");
function parseAllowedOrigins(raw) {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : String(raw).split(",");
  return list.map((s) => s.trim()).filter(Boolean);
}
__name(parseAllowedOrigins, "parseAllowedOrigins");
function createRoomHub(options = {}) {
  const now = options.now ?? (() => Date.now());
  const randomHex = options.randomHex ?? defaultRandomHex;
  const randomUint32 = options.randomUint32 ?? defaultRandomUint32;
  const rooms = /* @__PURE__ */ new Map();
  function sendJson(socket, data) {
    if (!socket?.isOpen()) return;
    socket.send(JSON.stringify(data));
  }
  __name(sendJson, "sendJson");
  function state(room) {
    if (!room.start && room.slots.every((p) => p?.ws && p.choice)) {
      room.start = { seed: randomUint32() };
    }
    const data = {
      type: "state",
      connected: room.slots.map((p) => !!(p?.ws || p?.finished)),
      ready: room.slots.map((p) => p?.choice ?? null),
      held: room.slots.map((p) => !!p?.held),
      campaign: room.campaign,
      start: room.start
    };
    for (const p of room.slots) sendJson(p?.ws, data);
  }
  __name(state, "state");
  function end(room, reason) {
    rooms.delete(room.code);
    for (const p of room.slots) {
      sendJson(p?.ws, { type: "end", reason });
      p?.ws?.close();
    }
  }
  __name(end, "end");
  function broadcast(room, event) {
    const packet = { type: "event", id: ++room.serial, ...event };
    room.history.push(packet);
    if (room.history.length > MAX_HISTORY) room.history.shift();
    for (const p of room.slots) sendJson(p?.ws, packet);
  }
  __name(broadcast, "broadcast");
  function sweep() {
    const t = now();
    for (const room of rooms.values()) {
      if (room.slots.some((p) => p && !p.ws && t - p.lastSeen > GRACE_MS)) {
        end(room, "Room expired after disconnection.");
      }
    }
  }
  __name(sweep, "sweep");
  function attachConnection(socket) {
    let room;
    let seat;
    let pilot;
    let count = 0;
    let since = now();
    const timeout = setTimeout(() => {
      if (!seat) socket.terminate();
    }, HELLO_TIMEOUT_MS);
    if (typeof timeout === "object" && typeof timeout.unref === "function") timeout.unref();
    function reject(reason) {
      sendJson(socket, { type: "end", reason });
      socket.close(1008);
    }
    __name(reject, "reject");
    function onMessage(raw) {
      const t = now();
      if (t - since > 1e3) {
        count = 0;
        since = t;
      }
      if (++count > MAX_MSG_PER_SEC) return reject("Room message limit exceeded.");
      if (typeof raw !== "string" || raw.length > MAX_PAYLOAD_BYTES) {
        return reject("Invalid room message.");
      }
      let m;
      try {
        m = JSON.parse(raw);
      } catch {
        return reject("Invalid room message.");
      }
      if (!m || typeof m !== "object" || !socket.isOpen()) return;
      if (!seat) {
        if (m.type !== "hello" || typeof m.version !== "string" || m.version.length > 100) {
          return reject("Incompatible game version.");
        }
        if (m.code == null) {
          if (m.token) return reject("Seat expired.");
          if (rooms.size >= MAX_ROOMS) return reject("All rooms are busy. Try again later.");
          let code;
          do {
            code = randomHex(4).toUpperCase();
          } while (rooms.has(code));
          room = {
            code,
            version: m.version,
            slots: [null, null],
            start: null,
            campaign: m.campaign === "classic" ? "classic" : "core",
            serial: 0,
            history: [],
            hashes: /* @__PURE__ */ new Map()
          };
          rooms.set(code, room);
        } else {
          room = rooms.get(m.code);
          if (!room) return reject("Room not found or expired.");
          if (room.version !== m.version) return reject("Game versions differ. Refresh both devices.");
        }
        pilot = m.token ? room.slots.findIndex((p) => p?.token === m.token) : room.slots.indexOf(null);
        if (pilot < 0) return reject(m.token ? "Seat expired." : "Both seats are taken.");
        if (m.token && (!integer(m.cursor, room.serial) || room.serial - m.cursor > room.history.length)) {
          return reject("Reconnect window expired.");
        }
        seat = room.slots[pilot] ??= {
          token: randomHex(24),
          choice: null,
          next: 0,
          received: 0,
          held: false
        };
        clearTimeout(timeout);
        const old = seat.ws;
        seat.ws = socket;
        old?.close();
        sendJson(socket, { type: "seat", pilot, code: room.code, token: seat.token, received: seat.received });
        if (m.token) {
          for (const e of room.history) if (e.id > m.cursor) sendJson(socket, e);
        }
        state(room);
        return;
      }
      if (seat.ws !== socket || !rooms.has(room.code)) return;
      if (m.type === "finished" && room.start) {
        seat.finished = true;
        return;
      }
      if (m.type === "leave" && seat.finished && !room.slots.every((p) => p?.finished)) {
        socket.close();
        return;
      }
      if (m.type === "leave") return end(room, "Your wingmate left the room.");
      if (m.type === "ready" && !room.start && WEAPONS.has(m.weapon) && typeof m.autofire === "boolean") {
        seat.choice = { weapon: m.weapon, autofire: m.autofire };
        state(room);
        return;
      }
      if (!room.start) return;
      if (m.type === "hold" && typeof m.value === "boolean") {
        seat.held = !seat.finished && m.value;
        state(room);
        return;
      }
      if (!integer(m.seq, Number.MAX_SAFE_INTEGER)) return reject("Invalid command.");
      if (m.seq <= seat.received) {
        sendJson(socket, { type: "ack", seq: seat.received });
        return;
      }
      if (m.seq !== seat.received + 1) return reject("Missing command.");
      if (m.type === "input" && m.tick === seat.next && integer(m.mask, 65535) && seat.next < room.slots[1 - pilot].next + 32) {
        seat.next++;
        broadcast(room, { kind: "input", pilot, tick: m.tick, mask: m.mask });
      } else if (m.type === "draft" && integer(m.tick, seat.next) && m.tick >= seat.next - 32 && typeof m.action === "string" && DRAFT_ACTION.test(m.action)) {
        broadcast(room, { kind: "draft", pilot, tick: m.tick, action: m.action });
      } else if (m.type === "hash" && integer(m.tick, seat.next) && m.tick >= seat.next - 32 && m.tick % 300 === 0 && integer(m.hash, 4294967295)) {
        const other = room.hashes.get(m.tick);
        if (other && other.pilot !== pilot) {
          if (other.hash !== m.hash) return end(room, "The games fell out of sync. Create a new room.");
          room.hashes.delete(m.tick);
        } else {
          if (room.hashes.size >= 4) return end(room, "A pilot stopped confirming the game state.");
          room.hashes.set(m.tick, { pilot, hash: m.hash });
        }
      } else {
        return reject("Game input sequence mismatch.");
      }
      seat.received = m.seq;
      sendJson(socket, { type: "ack", seq: m.seq });
    }
    __name(onMessage, "onMessage");
    function onClose() {
      clearTimeout(timeout);
      if (seat && seat.ws === socket && rooms.has(room.code)) {
        seat.ws = null;
        seat.lastSeen = now();
        seat.held = !!room.start && !seat.finished;
        state(room);
      }
    }
    __name(onClose, "onClose");
    return { onMessage, onClose };
  }
  __name(attachConnection, "attachConnection");
  return {
    attachConnection,
    sweep,
    roomCount: /* @__PURE__ */ __name(() => rooms.size, "roomCount")
  };
}
__name(createRoomHub, "createRoomHub");

// worker.mjs
var ROOM_HUB_NAME = "fire-sharker-coop";
var SWEEP_INTERVAL_MS = 15e3;
function safeClose(ws, code) {
  try {
    if (code === 1e3 || code === 1008 || typeof code === "number" && code >= 3e3 && code <= 4999) {
      ws.close(code);
    } else {
      ws.close(1e3);
    }
  } catch {
  }
}
__name(safeClose, "safeClose");
var worker_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return new Response("ok\n", {
        status: 200,
        headers: { "content-type": "text/plain; charset=utf-8" }
      });
    }
    if (url.pathname !== "/coop") {
      return new Response("Not found\n", {
        status: 404,
        headers: { "content-type": "text/plain; charset=utf-8" }
      });
    }
    const allowed = parseAllowedOrigins(env?.COOP_ORIGINS);
    if (allowed.length) {
      const origin = request.headers.get("origin") ?? "";
      if (!allowed.includes(origin)) {
        return new Response("Forbidden origin\n", {
          status: 403,
          headers: { "content-type": "text/plain; charset=utf-8" }
        });
      }
    }
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade\n", {
        status: 426,
        headers: { "content-type": "text/plain; charset=utf-8" }
      });
    }
    const id = env.COOP_ROOMS.idFromName(ROOM_HUB_NAME);
    const stub = env.COOP_ROOMS.get(id);
    return stub.fetch(request);
  }
};
var CoopRooms = class {
  static {
    __name(this, "CoopRooms");
  }
  constructor(_state, _env, options = {}) {
    this.hub = createRoomHub(options);
    this.createWebSocketPair = options.createWebSocketPair ?? (() => new WebSocketPair());
    this.createUpgradeResponse = options.createUpgradeResponse ?? ((client) => new Response(null, { status: 101, webSocket: client }));
    this.sockets = /* @__PURE__ */ new Set();
    this.sweepTimer = null;
  }
  ensureSweep() {
    if (this.sweepTimer !== null) return;
    this.sweepTimer = setInterval(() => {
      this.hub.sweep();
      this.maybeStopSweep();
    }, SWEEP_INTERVAL_MS);
    if (typeof this.sweepTimer === "object" && typeof this.sweepTimer.unref === "function") {
      this.sweepTimer.unref();
    }
  }
  maybeStopSweep() {
    if (this.sockets.size === 0 && this.hub.roomCount() === 0 && this.sweepTimer !== null) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
  }
  async fetch(request) {
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade\n", { status: 426 });
    }
    const pair = this.createWebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();
    this.sockets.add(server);
    this.ensureSweep();
    let open = true;
    let cleaned = false;
    let conn;
    const cleanup = /* @__PURE__ */ __name(() => {
      if (cleaned) return;
      cleaned = true;
      open = false;
      this.sockets.delete(server);
      conn?.onClose();
      this.maybeStopSweep();
    }, "cleanup");
    const adapter = {
      isOpen: /* @__PURE__ */ __name(() => open, "isOpen"),
      send(text) {
        if (!open) return;
        try {
          server.send(text);
        } catch {
          safeClose(server, 1e3);
          cleanup();
        }
      },
      close(code) {
        open = false;
        safeClose(server, code);
        cleanup();
      },
      terminate() {
        open = false;
        safeClose(server, 1e3);
        cleanup();
      }
    };
    conn = this.hub.attachConnection(adapter);
    server.addEventListener("message", (event) => {
      conn.onMessage(typeof event.data === "string" ? event.data : null);
    });
    server.addEventListener("close", cleanup);
    server.addEventListener("error", cleanup);
    return this.createUpgradeResponse(client);
  }
};
export {
  CoopRooms,
  worker_default as default
};
//# sourceMappingURL=worker.js.map
