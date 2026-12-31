import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPathname, parsePositiveInt } from './roomCore.mjs';
import { attachRooms } from './rooms.mjs';

/** Returns the validated TCP port, or null when `raw` is not an integer in 0..65535. */
function parsePort(raw) {
  const text = raw?.trim();
  if (!text) return 8787;
  const port = Number(text);
  return /^\d+$/.test(text) && port <= 65535 ? port : null;
}

/** Unset or invalid limits fall back to the defaults in `rooms.mjs`. */
function optionsFromEnv(env = process.env) {
  return {
    trustProxy: env.TRUST_PROXY === '1',
    maxSocketsPerIp: parsePositiveInt(env.COOP_MAX_SOCKETS_PER_IP, undefined),
    maxRoomsPerIp: parsePositiveInt(env.COOP_MAX_ROOMS_PER_IP, undefined),
    createLimit: parsePositiveInt(env.COOP_CREATE_LIMIT, undefined),
    createWindowMs: parsePositiveInt(env.COOP_CREATE_WINDOW_MS, undefined),
  };
}

export function createRelayServer(allowedOrigins = process.env.COOP_ORIGINS, options = optionsFromEnv()) {
  const server = createServer((req, res) => {
    const ok = getPathname(req.url) === '/health';
    res.writeHead(ok ? 200 : 404, { 'Content-Type': 'text/plain' });
    res.end(ok ? 'ok\n' : 'Not found\n');
  });
  server.on('upgrade', (req, socket) => {
    if (getPathname(req.url) !== '/coop') socket.destroy();
  });
  const rooms = attachRooms(server, allowedOrigins, options);
  return { server, rooms };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = parsePort(process.env.PORT);
  if (port === null) {
    console.error(`Invalid PORT "${process.env.PORT}". Use an integer from 0 to 65535.`);
    process.exit(1);
  }
  const { server, rooms } = createRelayServer(process.env.COOP_ORIGINS);
  let shuttingDown = false;
  function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    rooms.close();
    server.close(() => process.exit(0));
    server.closeAllConnections?.();
    const forceExit = setTimeout(() => process.exit(0), 5_000);
    forceExit.unref();
  }
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  server.listen(port, process.env.HOST ?? '0.0.0.0', () => {
    console.info('Co-op relay listening on port', /** @type {import('node:net').AddressInfo} */ (server.address()).port);
  });
}
