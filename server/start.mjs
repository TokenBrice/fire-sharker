import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachRooms } from './rooms.mjs';

function getPathname(url) {
  try {
    return new URL(url ?? '/', 'http://localhost').pathname;
  } catch {
    return '';
  }
}

export function createRelayServer(allowedOrigins = process.env.COOP_ORIGINS, options) {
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

  server.listen(Number(process.env.PORT ?? 8787), process.env.HOST ?? '0.0.0.0', () => {
    console.info('Co-op relay listening on port', /** @type {import('node:net').AddressInfo} */ (server.address()).port);
  });
}
