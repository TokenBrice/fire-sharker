// Cloudflare Worker + SQLite-backed Durable Object relay for Fire Sharker online co-op.
// Shares the exact room protocol with `server/rooms.mjs` via `server/roomCore.mjs`.
import { createRoomHub, parseAllowedOrigins } from '../roomCore.mjs';

const ROOM_HUB_NAME = 'fire-sharker-coop';
const SWEEP_INTERVAL_MS = 15_000;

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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return new Response('ok\n', {
        status: 200,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    }
    if (url.pathname !== '/coop') {
      return new Response('Not found\n', {
        status: 404,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    }
    const allowed = parseAllowedOrigins(env?.COOP_ORIGINS);
    if (allowed.length) {
      const origin = request.headers.get('origin') ?? '';
      if (!allowed.includes(origin)) {
        return new Response('Forbidden origin\n', {
          status: 403,
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        });
      }
    }
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade\n', {
        status: 426,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    }
    const id = env.COOP_ROOMS.idFromName(ROOM_HUB_NAME);
    const stub = env.COOP_ROOMS.get(id);
    return stub.fetch(request);
  },
};

export class CoopRooms {
  constructor(_state, _env, options = {}) {
    this.hub = createRoomHub(options);
    this.createWebSocketPair = options.createWebSocketPair ?? (() => new WebSocketPair());
    this.createUpgradeResponse =
      options.createUpgradeResponse ?? ((client) => new Response(null, { status: 101, webSocket: client }));
    this.sockets = new Set();
    this.sweepTimer = null;
  }

  ensureSweep() {
    if (this.sweepTimer !== null) return;
    this.sweepTimer = setInterval(() => {
      this.hub.sweep();
      this.maybeStopSweep();
    }, SWEEP_INTERVAL_MS);
    if (typeof this.sweepTimer === 'object' && typeof this.sweepTimer.unref === 'function') {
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
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade\n', { status: 426 });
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

    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      open = false;
      this.sockets.delete(server);
      conn?.onClose();
      this.maybeStopSweep();
    };

    const adapter = {
      isOpen: () => open,
      send(text) {
        if (!open) return;
        try {
          server.send(text);
        } catch {
          safeClose(server, 1000);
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
        safeClose(server, 1000);
        cleanup();
      },
    };

    conn = this.hub.attachConnection(adapter);
    server.addEventListener('message', (event) => {
      conn.onMessage(typeof event.data === 'string' ? event.data : null);
    });
    server.addEventListener('close', cleanup);
    server.addEventListener('error', cleanup);

    return this.createUpgradeResponse(client);
  }
}
