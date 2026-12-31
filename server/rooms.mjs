import { isIP } from 'node:net';
import { WebSocketServer, WebSocket } from 'ws';
import {
  GRACE_MS,
  IDLE_LOBBY_TTL_MS,
  MAX_PAYLOAD_BYTES,
  MAX_SOCKETS,
  RELAY_WEAPONS,
  WATCHDOG_MS,
  createRoomHub,
  getPathname,
  parseAllowedOrigins,
  quotaKeyForIp,
} from './roomCore.mjs';

export { GRACE_MS, IDLE_LOBBY_TTL_MS, MAX_SOCKETS, RELAY_WEAPONS, WATCHDOG_MS };

const DEFAULT_SWEEP_INTERVAL_MS = 5_000;
/** Generous enough for a shared network, low enough that one client cannot fill the relay. */
const DEFAULT_MAX_SOCKETS_PER_IP = 32;
const DEFAULT_MAX_ROOMS_PER_IP = 16;

/** Strips the optional port and IPv6 brackets of a proxy header entry; `null` when it is not an address. */
function proxyAddress(raw) {
  const text = raw?.trim() ?? '';
  const host = /^\[([^\]]+)\](?::\d+)?$/.exec(text)?.[1] ?? /^([^:]+):\d+$/.exec(text)?.[1] ?? text;
  return isIP(host) ? host : null;
}

/**
 * The address the per-IP caps count. Proxy headers are client-controlled, so they are read only with
 * `trustProxy`, and only their last entry: the one the trusted proxy itself appended.
 */
function clientIp(req, trustProxy) {
  let address = null;
  if (trustProxy) {
    // Node joins repeated `X-Forwarded-For` and `Forwarded` headers with commas.
    const forwardedFor = req.headers['x-forwarded-for'];
    address = forwardedFor
      ? proxyAddress(String(forwardedFor).split(',').at(-1))
      : proxyAddress(
          /(?:^|;)\s*for\s*=\s*("?)([^";]+)\1/i.exec(String(req.headers.forwarded ?? '').split(',').at(-1))?.[2],
        );
  }
  return quotaKeyForIp(address ?? req.socket?.remoteAddress ?? 'unknown');
}

/** Answers a refused upgrade. `end` flushes the response before closing; destroying straight away could drop it. */
function refuse(socket, status) {
  socket.on('error', () => socket.destroy());
  socket.once('finish', () => socket.destroy());
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

export function attachRooms(server, allowedOrigins, options = {}) {
  const allowed = parseAllowedOrigins(allowedOrigins);
  const maxSockets = options.maxSockets ?? MAX_SOCKETS;
  const maxSocketsPerIp = options.maxSocketsPerIp ?? DEFAULT_MAX_SOCKETS_PER_IP;
  const trustProxy = options.trustProxy ?? false;
  const sweepIntervalMs = options.sweepIntervalMs ?? DEFAULT_SWEEP_INTERVAL_MS;
  const hub = createRoomHub({
    now: options.now,
    randomHex: options.randomHex,
    randomUint32: options.randomUint32,
    maxRoomsPerIp: options.maxRoomsPerIp ?? DEFAULT_MAX_ROOMS_PER_IP,
    createLimit: options.createLimit,
    createWindowMs: options.createWindowMs,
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
      refuse(socket, '503 Service Unavailable');
      return;
    }
    const ip = clientIp(req, trustProxy);
    let fromIp = 0;
    for (const ws of wss.clients) if (ws.ip === ip) fromIp++;
    if (fromIp >= maxSocketsPerIp) {
      refuse(socket, '429 Too Many Requests');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.ip = ip;
      wss.emit('connection', ws);
    });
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

    const conn = hub.attachConnection(adapter, { ip: ws.ip });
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
