import { randomBytes, randomInt } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';

const weapons = new Set(['wpn_spread', 'wpn_seeker', 'wpn_flamer', 'wpn_flame', 'wpn_beam']);
const draftAction = /^(pick_[0-2]|reroll|swap_([0-7]|cancel|skip))$/;
const graceMs = 120_000;
const integer = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
const send = (ws, data) => {
  if (ws?.readyState !== WebSocket.OPEN) return;
  if (ws.bufferedAmount > 256 * 1024) ws.terminate();
  else ws.send(JSON.stringify(data));
};

export function attachRooms(server, allowedOrigins) {
  const rooms = new Map();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2048, perMessageDeflate: false });
  function upgrade(req, socket, head) {
    if (req.url?.split('?')[0] !== '/coop') return;
    if (allowedOrigins?.length && !allowedOrigins.includes(req.headers.origin)) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
  }
  server.on('upgrade', upgrade);
  function state(room) {
    if (!room.start && room.slots.every((p) => p?.ws && p.choice)) room.start = { seed: randomInt(0x100000000) };
    const data = {
      type: 'state',
      connected: room.slots.map((p) => !!(p?.ws || p?.finished)),
      ready: room.slots.map((p) => p?.choice ?? null),
      held: room.slots.map((p) => !!p?.held),
      campaign: room.campaign,
      start: room.start,
    };
    for (const p of room.slots) send(p?.ws, data);
  }
  function end(room, reason) {
    rooms.delete(room.code);
    for (const p of room.slots) {
      send(p?.ws, { type: 'end', reason });
      p?.ws?.close();
    }
  }
  function broadcast(room, event) {
    const packet = { type: 'event', id: ++room.serial, ...event };
    room.history.push(packet);
    if (room.history.length > 512) room.history.shift();
    for (const p of room.slots) send(p?.ws, packet);
  }
  const timer = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) ws.terminate();
      else {
        ws.alive = false;
        ws.ping();
      }
    }
    for (const room of rooms.values()) {
      if (room.slots.some((p) => p && !p.ws && Date.now() - p.lastSeen > graceMs))
        end(room, 'Room expired after disconnection.');
    }
  }, 15000);
  timer.unref();
  wss.on('connection', (ws) => {
    ws.alive = true;
    ws.on('pong', () => {
      ws.alive = true;
    });
    ws.on('error', () => ws.terminate());
    let room, seat, pilot;
    const timeout = setTimeout(() => {
      if (!seat) ws.terminate();
    }, 10000);
    function reject(reason) {
      send(ws, { type: 'end', reason });
      ws.close(1008);
    }
    let count = 0,
      since = Date.now();
    ws.on('message', (raw) => {
      if (Date.now() - since > 1000) {
        count = 0;
        since = Date.now();
      }
      if (++count > 360) return reject('Room message limit exceeded.');
      let m;
      try {
        m = JSON.parse(raw.toString());
      } catch {
        return reject('Invalid room message.');
      }
      if (!m || typeof m !== 'object' || ws.readyState !== WebSocket.OPEN) return;
      if (!seat) {
        if (m.type !== 'hello' || typeof m.version !== 'string' || m.version.length > 100)
          return reject('Incompatible game version.');
        if (m.code == null) {
          if (m.token) return reject('Seat expired.');
          if (rooms.size >= 512) return reject('All rooms are busy. Try again later.');
          let code;
          do {
            code = randomBytes(4).toString('hex').toUpperCase();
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
        if (m.token && (!integer(m.cursor, room.serial) || room.serial - m.cursor > room.history.length))
          return reject('Reconnect window expired.');
        seat = room.slots[pilot] ??= {
          token: randomBytes(24).toString('hex'),
          choice: null,
          next: 0,
          received: 0,
          held: false,
        };
        const old = seat.ws;
        seat.ws = ws;
        old?.close();
        send(ws, { type: 'seat', pilot, code: room.code, token: seat.token, received: seat.received });
        if (m.token) for (const e of room.history) if (e.id > m.cursor) send(ws, e);
        state(room);
        return;
      }
      if (seat.ws !== ws || !rooms.has(room.code)) return;
      if (m.type === 'finished' && room.start) {
        seat.finished = true;
        return;
      }
      if (m.type === 'leave' && seat.finished && !room.slots.every((p) => p?.finished)) {
        ws.close();
        return;
      }
      if (m.type === 'leave') return end(room, 'Your wingmate left the room.');
      if (m.type === 'ready' && !room.start && weapons.has(m.weapon) && typeof m.autofire === 'boolean') {
        seat.choice = { weapon: m.weapon, autofire: m.autofire };
        state(room);
        return;
      }
      if (!room.start) return;
      if (m.type === 'hold' && typeof m.value === 'boolean') {
        seat.held = !seat.finished && m.value;
        state(room);
        return;
      }
      // A resumed socket may retransmit a command whose acknowledgement was lost.
      if (!integer(m.seq, Number.MAX_SAFE_INTEGER)) return reject('Invalid command.');
      if (m.seq <= seat.received) {
        send(ws, { type: 'ack', seq: seat.received });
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
        draftAction.test(m.action)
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
      } else return reject('Game input sequence mismatch.');
      seat.received = m.seq;
      send(ws, { type: 'ack', seq: m.seq });
    });
    ws.on('close', () => {
      clearTimeout(timeout);
      if (seat && seat.ws === ws && rooms.has(room.code)) {
        seat.ws = null;
        seat.lastSeen = Date.now();
        seat.held = !!room.start && !seat.finished;
        state(room);
      }
    });
  });
  server.on('close', () => {
    clearInterval(timer);
    server.off('upgrade', upgrade);
    wss.close();
  });
}
