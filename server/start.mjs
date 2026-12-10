import { createServer } from 'node:http';
import { attachRooms } from './rooms.mjs';

const server = createServer((req, res) => {
  res.writeHead(req.url === '/health' ? 200 : 404, { 'Content-Type': 'text/plain' });
  res.end(req.url === '/health' ? 'ok\n' : 'Not found\n');
});
server.on('upgrade', (req, socket) => {
  if (req.url?.split('?')[0] !== '/coop') socket.destroy();
});
attachRooms(
  server,
  process.env.COOP_ORIGINS?.split(',').map((s) => s.trim()),
);
server.listen(Number(process.env.PORT ?? 8787), process.env.HOST ?? '0.0.0.0', () => {
  console.info('Co-op relay listening on port', server.address().port);
});
