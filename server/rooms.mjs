import { WebSocketServer, WebSocket } from 'ws';
import {
  GRACE_MS,
  IDLE_LOBBY_TTL_MS,
  MAX_PAYLOAD_BYTES,
  MAX_SOCKETS,
  RELAY_WEAPONS,
  WATCHDOG_MS,
  createRoomHub,
  parseAllowedOrigins,
} from './roomCore.mjs';

export { GRACE_MS, IDLE_LOBBY_TTL_MS, MAX_SOCKETS, RELAY_WEAPONS, WATCHDOG_MS };

const DEFAULT_SWEEP_INTERVAL_MS = 5_000;

function getPathname(url) {
  try {
    return new URL(url ?? '/', 'http://localhost').pathname;
  } catch {
    return '';
  }
}

export function attachRooms(server, allowedOrigins, options = {}) {
  const allowed = parseAllowedOrigins(allowedOrigins);
  const maxSockets = options.maxSockets ?? MAX_SOCKETS;
  const sweepIntervalMs = options.sweepIntervalMs ?? DEFAULT_SWEEP_INTERVAL_MS;
  const hub = createRoomHub({
    now: options.now,
    randomHex: options.randomHex,
    randomUint32: options.randomUint32,
  });
  // Leave headroom above the protocol limit so roomCore, not `ws`, rejects slightly oversized frames.
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_PAYLOAD_BYTES + 256,
    perMessageDeflate: false,
  });
  let closed = false;

  function upgrade(req, socket, head) {
    if (getPathname(req.url) !== '/coop') return;
    if (allowed.length && !allowed.includes(req.headers.origin)) {
      socket.destroy();
      return;
    }
    if (wss.clients.size >= maxSockets) {
      // `end` flushes the response before closing; destroying straight away could drop it.
      socket.on('error', () => socket.destroy());
      socket.once('finish', () => socket.destroy());
      socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
  }
  server.on('upgrade', upgrade);

  let pingTick = 0;
  const timer = setInterval(() => {
    pingTick = (pingTick + 1) % 2;
    if (pingTick === 0) {
      for (const ws of wss.clients) {
        if (!ws.alive) ws.terminate();
        else {
          ws.alive = false;
          ws.ping();
        }
      }
    }
    hub.sweep();
  }, sweepIntervalMs);
  timer.unref();

  wss.on('connection', (ws) => {
    ws.alive = true;
    ws.on('pong', () => {
      ws.alive = true;
    });
    const adapter = {
      isOpen: () => ws.readyState === WebSocket.OPEN,
      send(text) {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (ws.bufferedAmount > 256 * 1024) ws.terminate();
        else ws.send(text);
      },
      close: (code) => ws.close(code),
      terminate: () => ws.terminate(),
    };

    const conn = hub.attachConnection(adapter);
    ws.on('error', (err) => {
      // Frames beyond `maxPayload` never reach `message`; end the room as roomCore does for smaller ones.
      if (/** @type {NodeJS.ErrnoException} */ (err).code === 'WS_ERR_UNSUPPORTED_MESSAGE_LENGTH') {
        conn.onMessage(null);
      }
      ws.terminate();
    });
    ws.on('message', (raw, isBinary) => conn.onMessage(isBinary ? null : raw.toString()));
    ws.on('close', () => conn.onClose());
  });

  function close() {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    server.off('upgrade', upgrade);
    server.off('close', close);
    for (const ws of wss.clients) ws.terminate();
    wss.close();
  }

  server.on('close', close);

  return {
    close,
    roomCount: () => hub.roomCount(),
    sweep: () => hub.sweep(),
  };
}
