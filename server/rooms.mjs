import { WebSocketServer, WebSocket } from 'ws';
import { MAX_PAYLOAD_BYTES, RELAY_WEAPONS, createRoomHub, parseAllowedOrigins } from './roomCore.mjs';

export { RELAY_WEAPONS };

export function attachRooms(server, allowedOrigins) {
  const allowed = parseAllowedOrigins(allowedOrigins);
  const hub = createRoomHub();
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD_BYTES, perMessageDeflate: false });

  function upgrade(req, socket, head) {
    if (req.url?.split('?')[0] !== '/coop') return;
    if (allowed.length && !allowed.includes(req.headers.origin)) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
  }
  server.on('upgrade', upgrade);

  const timer = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) ws.terminate();
      else {
        ws.alive = false;
        ws.ping();
      }
    }
    hub.sweep();
  }, 15_000);
  timer.unref();

  wss.on('connection', (ws) => {
    ws.alive = true;
    ws.on('pong', () => {
      ws.alive = true;
    });
    ws.on('error', () => ws.terminate());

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
    ws.on('message', (raw) => conn.onMessage(raw.toString()));
    ws.on('close', () => conn.onClose());
  });

  server.on('close', () => {
    clearInterval(timer);
    server.off('upgrade', upgrade);
    wss.close();
  });
}
