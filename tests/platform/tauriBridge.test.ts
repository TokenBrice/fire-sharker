import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { getTauriBridge, isTauriRuntime } from '@platform/tauriBridge';

describe('desktop bridge and room transport', () => {
  it('requires the native command and window APIs before selecting desktop behavior', () => {
    const core = { invoke: vi.fn() };
    const win = {
      setFullscreen: vi.fn(), isFullscreen: vi.fn(), destroy: vi.fn(), close: vi.fn(), onCloseRequested: vi.fn(),
    };
    expect(isTauriRuntime({ __TAURI__: { core } })).toBe(false);
    expect(getTauriBridge({ __TAURI__: { core, window: { getCurrentWindow: () => win } } })).toEqual({ core, window: win });
  });

  it('allows native IPC and secure room relays, limiting plaintext WebSockets to loopback', () => {
    const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
    const connect = config.app.security.csp.match(/connect-src [^;]+/)[0].split(' ');
    expect(config.app.withGlobalTauri).toBe(true);
    expect(connect).toEqual(expect.arrayContaining(['ipc:', 'wss:', 'ws://127.0.0.1:*', 'ws://localhost:*']));
    expect(connect).not.toContain('ws:');
    expect(connect).not.toContain('*');
  });
});
