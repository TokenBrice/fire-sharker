// The include globs prefer same-name .d.mts files. Check both implementations too.
/// <reference path="./rooms.mjs" />
/// <reference path="./cloudflare/worker.mjs" />

import 'ws';

declare global {
  class WebSocketPair {
    readonly 0: WebSocket;
    readonly 1: WebSocket & { accept(): void };
  }

  interface ResponseInit {
    webSocket?: unknown;
  }
}

declare module 'ws' {
  interface WebSocket {
    alive?: boolean;
    /** Client address the per-IP caps count. */
    ip?: string;
  }
}
