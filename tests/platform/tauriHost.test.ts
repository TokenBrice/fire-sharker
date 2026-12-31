import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import viteConfig from '../../vite.config.ts';
import {
  getTauriBridge,
  isTauriRuntime,
  TauriStoreCommands,
  type TauriCloseRequestedEvent,
  type TauriCoreBridge,
  type TauriRuntimeBridge,
  type TauriWindowBridge,
} from '../../src/platform/tauriBridge';
import { CLOSE_FLUSH_TIMEOUT_MS, createHostWindowAdapter } from '../../src/platform/hostWindow';

// Desktop packaging contract fixtures: the web build must stay SDK-free and the
// Tauri shell must grant hostWindow.ts/tauriBridge.ts exactly what they call.
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const readText = (rel: string): string => readFileSync(path.join(repoRoot, rel), 'utf8');
const readJson = <T>(rel: string): T => JSON.parse(readText(rel)) as T;

interface PackageJsonContract {
  readonly scripts: Record<string, string>;
  readonly dependencies?: Record<string, string>;
  readonly devDependencies?: Record<string, string>;
}

interface TauriConf {
  readonly build: {
    readonly beforeDevCommand: string;
  };
  readonly app: {
    readonly withGlobalTauri: boolean;
    readonly windows: readonly { readonly label?: string; readonly backgroundColor?: string }[];
    readonly security: { readonly csp: string };
  };
}

interface CapabilityFile {
  readonly identifier: string;
  readonly windows: readonly string[];
  readonly permissions: readonly string[];
}

/** `default-src 'self'; script-src 'self' blob:; ...` -> name -> ordered sources. */
function parseCsp(csp: string): Map<string, string[]> {
  const directives = new Map<string, string[]>();
  for (const part of csp.split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name !== undefined && name.length > 0) directives.set(name, sources);
  }
  return directives;
}

/** Every `#[tauri::command]` function name declared in `src-tauri/src/lib.rs`. */
function rustCommandNames(libSource: string): string[] {
  return [...libSource.matchAll(/#\[tauri::command\]\s*(?:pub\s+)?(?:async\s+)?fn\s+(\w+)/g)].map((m) => m[1] ?? '');
}

type CloseHandler = (event: TauriCloseRequestedEvent) => Promise<void>;
/** Non-generic view of `invoke` (vitest `Mock` cannot model generic call signatures). */
type InvokeMock = (cmd: string, args?: Record<string, unknown> | null) => Promise<unknown>;

interface BridgeMocks {
  invoke: Mock<InvokeMock>;
  setFullscreen: Mock<(fullscreen: boolean) => Promise<void>>;
  isFullscreen: Mock<() => Promise<boolean>>;
  destroy: Mock<() => Promise<void>>;
  close: Mock<() => Promise<void>>;
  onCloseRequested: Mock<(handler: CloseHandler) => Promise<() => void>>;
  getCurrentWindow: Mock<() => TauriWindowBridge>;
}

/** Mock of the `window.__TAURI__` global injected by `app.withGlobalTauri: true`. */
function createMockBridge(): { bridge: TauriRuntimeBridge; mocks: BridgeMocks; tauriGlobal: unknown } {
  const mocks: BridgeMocks = {
    invoke: vi.fn<InvokeMock>().mockResolvedValue(null),
    setFullscreen: vi.fn<(fullscreen: boolean) => Promise<void>>(async () => undefined),
    isFullscreen: vi.fn<() => Promise<boolean>>(async () => false),
    destroy: vi.fn<() => Promise<void>>(async () => undefined),
    close: vi.fn<() => Promise<void>>(async () => undefined),
    onCloseRequested: vi.fn<(handler: CloseHandler) => Promise<() => void>>(async () => () => undefined),
    getCurrentWindow: vi.fn<() => TauriWindowBridge>(),
  };
  const window: TauriWindowBridge = {
    setFullscreen: mocks.setFullscreen,
    isFullscreen: mocks.isFullscreen,
    destroy: mocks.destroy,
    close: mocks.close,
    onCloseRequested: mocks.onCloseRequested,
  };
  mocks.getCurrentWindow.mockReturnValue(window);
  const core: TauriCoreBridge = { invoke: mocks.invoke as TauriCoreBridge['invoke'] };
  const bridge: TauriRuntimeBridge = { core, window };
  return { bridge, mocks, tauriGlobal: { core, window: { getCurrentWindow: mocks.getCurrentWindow } } };
}

/** Tauri-backed adapter whose close handler is captured for manual dispatch. */
function createTauriHost(): {
  adapter: ReturnType<typeof createHostWindowAdapter>;
  mocks: BridgeMocks;
  unlisten: Mock<() => void>;
  dispatchClose: (event: TauriCloseRequestedEvent) => Promise<void>;
} {
  const { bridge, mocks } = createMockBridge();
  const handlers: CloseHandler[] = [];
  const unlisten = vi.fn<() => void>();
  mocks.onCloseRequested.mockImplementation(async (handler) => {
    handlers.push(handler);
    return unlisten;
  });
  return {
    adapter: createHostWindowAdapter({ bridge, doc: null }),
    mocks,
    unlisten,
    dispatchClose: (event) => {
      const handler = handlers[0];
      if (handler === undefined) throw new Error('onCloseRequested was not registered');
      return handler(event);
    },
  };
}

function createMockDoc() {
  const element = {} as Element;
  const requestFullscreen = vi.fn<() => Promise<void>>(async () => undefined);
  const exitFullscreen = vi.fn<() => Promise<void>>(async () => undefined);
  const addEventListener = vi.fn<(type: string) => void>();
  const removeEventListener = vi.fn<(type: string) => void>();
  const anchor = { href: '', download: '', click: vi.fn<() => void>(), remove: vi.fn<() => void>() };
  const createElement = vi.fn<() => typeof anchor>(() => anchor);
  const raw = {
    fullscreenElement: null as Element | null | undefined,
    documentElement: { requestFullscreen },
    exitFullscreen,
    createElement,
    addEventListener,
    removeEventListener,
  };
  return { raw, doc: raw as unknown as Document, element, requestFullscreen, exitFullscreen, addEventListener, removeEventListener, anchor, createElement };
}

afterEach(() => {
  delete (globalThis as { __TAURI__?: unknown }).__TAURI__;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('tauriBridge', () => {
  it('returns null on Web (no __TAURI__) and never throws on non-object scopes', () => {
    expect(getTauriBridge({})).toBeNull();
    expect(getTauriBridge(null)).toBeNull();
    expect(getTauriBridge(42)).toBeNull();
    expect(isTauriRuntime({})).toBe(false);
    expect(isTauriRuntime(undefined)).toBe(false);
  });

  it('resolves the withGlobalTauri shape into core + current window', () => {
    const { bridge, mocks, tauriGlobal } = createMockBridge();
    const resolved = getTauriBridge({ __TAURI__: tauriGlobal });
    expect(resolved).not.toBeNull();
    expect(resolved?.core).toBe(bridge.core);
    expect(resolved?.window).toBe(bridge.window);
    expect(mocks.getCurrentWindow).toHaveBeenCalledTimes(1);
    expect(isTauriRuntime({ __TAURI__: tauriGlobal })).toBe(true);
  });

  it('falls back to Web APIs when getCurrentWindow throws', async () => {
    const { tauriGlobal, mocks } = createMockBridge();
    mocks.getCurrentWindow.mockImplementation(() => {
      throw new Error('window unavailable');
    });
    const win = { __TAURI__: tauriGlobal };
    expect(getTauriBridge(win)).toBeNull();
    expect(isTauriRuntime(win)).toBe(false);
    const { doc, requestFullscreen } = createMockDoc();
    await createHostWindowAdapter({ win, doc }).toggleFullscreen();
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
  });

  it('returns null when reading the window namespace throws', () => {
    const { bridge } = createMockBridge();
    const api = {
      core: bridge.core,
      get window() {
        throw new Error('window API unavailable');
      },
    };
    expect(getTauriBridge({ __TAURI__: api })).toBeNull();
  });

  it('reads globalThis by default so detection needs no imports', () => {
    expect(getTauriBridge()).toBeNull();
    expect(isTauriRuntime()).toBe(false);
    const { bridge, tauriGlobal } = createMockBridge();
    (globalThis as { __TAURI__?: unknown }).__TAURI__ = tauriGlobal;
    expect(getTauriBridge()?.core).toBe(bridge.core);
    expect(isTauriRuntime()).toBe(true);
  });

  it.each([
    { label: 'non-object global', win: { __TAURI__: 'nope' } },
    { label: 'missing core.invoke', win: { __TAURI__: { window: { getCurrentWindow: () => ({}) } } } },
    { label: 'missing window namespace', win: { __TAURI__: { core: { invoke: async (): Promise<null> => null } } } },
    {
      label: 'incomplete current window',
      win: {
        __TAURI__: { core: { invoke: async (): Promise<null> => null }, window: { getCurrentWindow: () => ({ destroy: async () => undefined }) } },
      },
    },
  ])('returns null for a malformed runtime: $label', ({ win }) => {
    expect(getTauriBridge(win)).toBeNull();
    expect(isTauriRuntime(win)).toBe(false);
  });

  it('exposes the Rust command names consumed by src-tauri/src/lib.rs', () => {
    expect(TauriStoreCommands).toEqual({
      read: 'fs_store_read',
      writeAtomic: 'fs_store_write_atomic',
      exportFile: 'fs_export_file',
    });
  });
});

describe('createHostWindowAdapter — fullscreen', () => {
  it('toggles native fullscreen on Tauri so Escape stays bound to Pause', async () => {
    const { adapter, mocks } = createTauriHost();
    expect(await adapter.isFullscreen()).toBe(false);
    expect(await adapter.toggleFullscreen()).toBe(true);
    expect(mocks.setFullscreen).toHaveBeenLastCalledWith(true);
    mocks.isFullscreen.mockResolvedValue(true);
    expect(await adapter.isFullscreen()).toBe(true);
    expect(await adapter.toggleFullscreen()).toBe(false);
    expect(mocks.setFullscreen).toHaveBeenLastCalledWith(false);
  });

  it('falls back to the DOM Fullscreen API on Web', async () => {
    const { raw, doc, element, requestFullscreen, exitFullscreen } = createMockDoc();
    const adapter = createHostWindowAdapter({ bridge: null, doc });
    expect(await adapter.isFullscreen()).toBe(false);
    expect(await adapter.toggleFullscreen()).toBe(true);
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    raw.fullscreenElement = element;
    expect(await adapter.isFullscreen()).toBe(true);
    expect(await adapter.toggleFullscreen()).toBe(false);
    expect(exitFullscreen).toHaveBeenCalledTimes(1);
  });

  it('requests fullscreen when fullscreenElement is undefined', async () => {
    const { raw, doc, requestFullscreen, exitFullscreen } = createMockDoc();
    raw.fullscreenElement = undefined;
    const adapter = createHostWindowAdapter({ bridge: null, doc });
    expect(await adapter.isFullscreen()).toBe(false);
    expect(await adapter.toggleFullscreen()).toBe(true);
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    expect(exitFullscreen).not.toHaveBeenCalled();
  });

  it('auto-detects the runtime from win.__TAURI__ when bridge is omitted', async () => {
    const { tauriGlobal, mocks } = createMockBridge();
    const adapter = createHostWindowAdapter({ win: { __TAURI__: tauriGlobal }, doc: null });
    expect(await adapter.toggleFullscreen()).toBe(true);
    expect(mocks.setFullscreen).toHaveBeenCalledWith(true);
    expect(mocks.onCloseRequested).not.toHaveBeenCalled();
  });

  it('rejects cleanly when the Web fallback has no Document', async () => {
    const adapter = createHostWindowAdapter({ bridge: null, doc: null });
    await expect(adapter.toggleFullscreen()).rejects.toThrow(/no Document/);
    await expect(adapter.saveTextFile('x.json', '{}')).rejects.toThrow(/no Document/);
  });
});

describe('createHostWindowAdapter — saveTextFile', () => {
  it('exports through the fs_export_file command on Tauri', async () => {
    const { adapter, mocks } = createTauriHost();
    await adapter.saveTextFile('fire_sharker_save.json', '{"schemaVersion":1}', 'application/json');
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.invoke).toHaveBeenCalledWith(TauriStoreCommands.exportFile, {
      filename: 'fire_sharker_save.json',
      contents: '{"schemaVersion":1}',
    });
  });

  it('downloads via <a download> Blob URL and revokes it on Web', async () => {
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-1');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const { doc, anchor, createElement } = createMockDoc();
    const adapter = createHostWindowAdapter({ bridge: null, doc });
    await adapter.saveTextFile('replay.json', '{"tick":1}', 'application/json');
    expect(createElement).toHaveBeenCalledWith('a');
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0]?.[0] as Blob | undefined;
    expect(blob).toBeInstanceOf(Blob);
    expect(blob?.type).toBe('application/json');
    expect(await blob?.text()).toBe('{"tick":1}');
    expect(anchor.href).toBe('blob:mock-1');
    expect(anchor.download).toBe('replay.json');
    expect(anchor.click).toHaveBeenCalledTimes(1);
    expect(anchor.remove).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-1');
  });

  it('removes the anchor and revokes the Blob URL even when click throws', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:failed');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const { doc, anchor } = createMockDoc();
    anchor.click.mockImplementation(() => {
      throw new Error('download blocked');
    });
    const adapter = createHostWindowAdapter({ bridge: null, doc });
    await expect(adapter.saveTextFile('notes.txt', 'pilot log')).rejects.toThrow('download blocked');
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:failed');
    expect(anchor.remove).toHaveBeenCalledTimes(1);
  });
});

describe('createHostWindowAdapter — bindCloseFlush', () => {
  it('is a no-op on Web', () => {
    const { doc } = createMockDoc();
    const adapter = createHostWindowAdapter({ bridge: null, doc });
    expect(() => adapter.bindCloseFlush(async () => undefined)()).not.toThrow();
  });

  it('prevents the default close and destroys the window after a clean flush', async () => {
    const { adapter, mocks, unlisten, dispatchClose } = createTauriHost();
    const flush = vi.fn<() => Promise<void>>(async () => undefined);
    const onFlushTimeout = vi.fn();
    const cleanup = adapter.bindCloseFlush(flush, 5000, onFlushTimeout);
    expect(mocks.onCloseRequested).toHaveBeenCalledTimes(1);
    const event = { preventDefault: vi.fn() };
    await dispatchClose(event);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(flush).toHaveBeenCalledTimes(1);
    expect(mocks.destroy).toHaveBeenCalledTimes(1);
    expect(mocks.close).not.toHaveBeenCalled();
    expect(onFlushTimeout).not.toHaveBeenCalled();
    cleanup();
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it('does not destroy the window when unbound during a close flush', async () => {
    const { adapter, mocks, dispatchClose } = createTauriHost();
    const flush = vi.fn(async () => undefined);
    const unbind = adapter.bindCloseFlush(flush);
    const closing = dispatchClose({ preventDefault: vi.fn() });
    expect(flush).toHaveBeenCalledTimes(1);
    unbind();
    await closing;
    expect(mocks.destroy).not.toHaveBeenCalled();
  });

  it('ignores a stale close handler after unbinding', async () => {
    const { adapter, mocks, dispatchClose } = createTauriHost();
    const flush = vi.fn(async () => undefined);
    adapter.bindCloseFlush(flush)();
    const event = { preventDefault: vi.fn() };
    await dispatchClose(event);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();
    expect(mocks.destroy).not.toHaveBeenCalled();
  });

  it('keeps the window open and surfaces onFlushTimeout when the flush exceeds the 1500 ms default', async () => {
    vi.useFakeTimers();
    const { adapter, mocks, dispatchClose } = createTauriHost();
    const flush = vi.fn<() => Promise<void>>(() => new Promise<void>(() => undefined));
    const onFlushTimeout = vi.fn();
    adapter.bindCloseFlush(flush, undefined, onFlushTimeout);
    const event = { preventDefault: vi.fn() };
    const closing = dispatchClose(event);
    await vi.advanceTimersByTimeAsync(CLOSE_FLUSH_TIMEOUT_MS - 1);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(mocks.destroy).not.toHaveBeenCalled();
    expect(onFlushTimeout).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await closing;
    expect(flush).toHaveBeenCalledTimes(1);
    expect(mocks.destroy).not.toHaveBeenCalled();
    expect(mocks.close).not.toHaveBeenCalled();
    expect(onFlushTimeout).toHaveBeenCalledTimes(1);
    expect(CLOSE_FLUSH_TIMEOUT_MS).toBe(1500);
  });

  it('ignores re-entrant close clicks while a flush is already in flight', async () => {
    const { adapter, mocks, dispatchClose } = createTauriHost();
    let resolveFlush: () => void = () => undefined;
    const flush = vi.fn<() => Promise<void>>(
      () =>
        new Promise<void>((resolve) => {
          resolveFlush = resolve;
        }),
    );
    adapter.bindCloseFlush(flush, 5000);
    const firstEvent = { preventDefault: vi.fn() };
    const secondEvent = { preventDefault: vi.fn() };
    const first = dispatchClose(firstEvent);
    const second = dispatchClose(secondEvent);
    await second;
    expect(firstEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(secondEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(flush).toHaveBeenCalledTimes(1);
    expect(mocks.destroy).not.toHaveBeenCalled();
    resolveFlush();
    await first;
    expect(flush).toHaveBeenCalledTimes(1);
    expect(mocks.destroy).toHaveBeenCalledTimes(1);
  });

  it('allows a second close click to retry flush and force-destroy the window after a flush timeout', async () => {
    vi.useFakeTimers();
    const { adapter, mocks, dispatchClose } = createTauriHost();
    const flush = vi.fn<() => Promise<void>>(() => new Promise<void>(() => undefined));
    const onFlushTimeout = vi.fn();
    adapter.bindCloseFlush(flush, undefined, onFlushTimeout);
    const first = dispatchClose({ preventDefault: vi.fn() });
    await vi.advanceTimersByTimeAsync(CLOSE_FLUSH_TIMEOUT_MS);
    await first;
    expect(onFlushTimeout).toHaveBeenCalledTimes(1);
    expect(mocks.destroy).not.toHaveBeenCalled();
    const secondEvent = { preventDefault: vi.fn() };
    const second = dispatchClose(secondEvent);
    await vi.advanceTimersByTimeAsync(CLOSE_FLUSH_TIMEOUT_MS);
    await second;
    expect(secondEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(flush).toHaveBeenCalledTimes(2);
    expect(mocks.destroy).toHaveBeenCalledTimes(1);
  });

  it('handles a rejected flush cleanly via onFlushError and retries flush before force-destroying on the second close click', async () => {
    const { adapter, mocks, dispatchClose } = createTauriHost();
    const onFlushTimeout = vi.fn();
    const onFlushError = vi.fn();
    const boom = new Error('disk full');
    const flush = vi.fn<() => Promise<void>>(async () => {
      throw boom;
    });
    adapter.bindCloseFlush(flush, 5000, onFlushTimeout, onFlushError);
    const firstEvent = { preventDefault: vi.fn() };
    await expect(dispatchClose(firstEvent)).resolves.toBeUndefined();
    expect(firstEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(mocks.destroy).not.toHaveBeenCalled();
    expect(onFlushTimeout).not.toHaveBeenCalled();
    expect(onFlushError).toHaveBeenCalledTimes(1);
    expect(onFlushError).toHaveBeenCalledWith(boom);
    const secondEvent = { preventDefault: vi.fn() };
    await expect(dispatchClose(secondEvent)).resolves.toBeUndefined();
    expect(secondEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(flush).toHaveBeenCalledTimes(2);
    expect(mocks.destroy).toHaveBeenCalledTimes(1);
  });

  it('retries flush on a forced close and resets forceCloseOnNext when the retry succeeds', async () => {
    const { adapter, mocks, dispatchClose } = createTauriHost();
    const onFlushError = vi.fn();
    let call = 0;
    const flush = vi.fn<() => Promise<void>>(async () => {
      call += 1;
      if (call === 1 || call === 3) throw new Error(`transient-${call}`);
    });
    adapter.bindCloseFlush(flush, 5000, undefined, onFlushError);

    // 1st close fails: stays open, arms forceCloseOnNext.
    await dispatchClose({ preventDefault: vi.fn() });
    expect(mocks.destroy).not.toHaveBeenCalled();
    expect(onFlushError).toHaveBeenCalledTimes(1);

    // 2nd close retries flush, succeeds, destroys window and resets forceCloseOnNext.
    await dispatchClose({ preventDefault: vi.fn() });
    expect(flush).toHaveBeenCalledTimes(2);
    expect(mocks.destroy).toHaveBeenCalledTimes(1);

    // 3rd close (simulated if window stayed alive) fails again: stays open instead of force-destroying.
    await dispatchClose({ preventDefault: vi.fn() });
    expect(flush).toHaveBeenCalledTimes(3);
    expect(mocks.destroy).toHaveBeenCalledTimes(1);
    expect(onFlushError).toHaveBeenCalledTimes(2);
  });

  it('resets forceCloseOnNext when a timed-out flush resolves later in the background', async () => {
    vi.useFakeTimers();
    const { adapter, mocks, dispatchClose } = createTauriHost();
    const onFlushTimeout = vi.fn();
    const onFlushError = vi.fn();
    let resolveFirst: () => void = () => undefined;
    let call = 0;
    const flush = vi.fn<() => Promise<void>>(() => {
      call += 1;
      if (call === 1) {
        return new Promise<void>((resolve) => {
          resolveFirst = resolve;
        });
      }
      return Promise.reject(new Error('later failure'));
    });
    adapter.bindCloseFlush(flush, 500, onFlushTimeout, onFlushError);

    // 1st close times out and arms forceCloseOnNext.
    const first = dispatchClose({ preventDefault: vi.fn() });
    await vi.advanceTimersByTimeAsync(500);
    await first;
    expect(onFlushTimeout).toHaveBeenCalledTimes(1);
    expect(mocks.destroy).not.toHaveBeenCalled();

    // First flush resolves late in the background -> disarms forceCloseOnNext.
    resolveFirst();
    await Promise.resolve();
    await Promise.resolve();

    // A later close whose flush rejects warns via onFlushError instead of force-destroying immediately.
    await dispatchClose({ preventDefault: vi.fn() });
    expect(flush).toHaveBeenCalledTimes(2);
    expect(mocks.destroy).not.toHaveBeenCalled();
    expect(onFlushError).toHaveBeenCalledTimes(1);
  });

  it('swallows onCloseRequested registration rejections without an unhandled rejection', async () => {
    const { bridge, mocks } = createMockBridge();
    mocks.onCloseRequested.mockRejectedValue(new Error('listener failed'));
    const adapter = createHostWindowAdapter({ bridge, doc: null });
    const cleanup = adapter.bindCloseFlush(async () => undefined);
    await Promise.resolve();
    await Promise.resolve();
    expect(() => cleanup()).not.toThrow();
  });

  it('unbinds a late-resolving listener immediately when cleanup ran first', async () => {
    const { bridge, mocks } = createMockBridge();
    let resolveListen: (fn: () => void) => void = () => undefined;
    mocks.onCloseRequested.mockImplementation(
      () =>
        new Promise<() => void>((resolve) => {
          resolveListen = resolve;
        }),
    );
    const adapter = createHostWindowAdapter({ bridge, doc: null });
    const unlisten = vi.fn<() => void>();
    adapter.bindCloseFlush(async () => undefined)();
    expect(unlisten).not.toHaveBeenCalled();
    resolveListen(unlisten);
    await Promise.resolve();
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it('routes close handling exclusively through tauri://close-requested (no DOM beforeunload/visibility hook)', async () => {
    const { bridge, mocks } = createMockBridge();
    const { doc, addEventListener } = createMockDoc();
    const adapter = createHostWindowAdapter({ bridge, doc });
    adapter.bindCloseFlush(async () => undefined);
    await Promise.resolve();
    expect(mocks.onCloseRequested).toHaveBeenCalledTimes(1);
    expect(addEventListener).not.toHaveBeenCalled();
  });
});

describe('createHostWindowAdapter — pure Web fallback (no window.__TAURI__)', () => {
  it('auto-detects Web when the global has no __TAURI__ and uses the DOM Fullscreen API', async () => {
    const { doc, requestFullscreen } = createMockDoc();
    const adapter = createHostWindowAdapter({ win: { __TAURI__: undefined }, doc });
    expect(await adapter.toggleFullscreen()).toBe(true);
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
  });

  it('downloads with the text/plain default MIME when none is given', async () => {
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-2');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const { doc, anchor } = createMockDoc();
    const adapter = createHostWindowAdapter({ bridge: null, doc });
    await adapter.saveTextFile('notes.txt', 'pilot log');
    const blob = createObjectURL.mock.calls[0]?.[0] as Blob | undefined;
    expect(blob?.type).toBe('text/plain');
    expect(await blob?.text()).toBe('pilot log');
    expect(anchor.download).toBe('notes.txt');
    expect(anchor.click).toHaveBeenCalledTimes(1);
  });

  it('bindCloseFlush stays a no-op: no beforeunload/visibilitychange/pagehide listener, flush untouched (storage owns pagehide)', () => {
    const { doc, addEventListener, removeEventListener } = createMockDoc();
    const flush = vi.fn<() => Promise<void>>(async () => undefined);
    const adapter = createHostWindowAdapter({ bridge: null, doc });
    const unbind = adapter.bindCloseFlush(flush);
    expect(typeof unbind).toBe('function');
    expect(() => unbind()).not.toThrow();
    expect(addEventListener).not.toHaveBeenCalled();
    expect(removeEventListener).not.toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();
  });
});

describe('desktop packaging contract — package.json', () => {
  it('ships the v1.0 verification, campaign test and optional Tauri CLI scripts', () => {
    const pkg = readJson<PackageJsonContract>('package.json');
    expect(pkg.scripts['test:campaign']).toBe('vitest run tests/sim/campaignClear.test.ts tests/sim/campaignClearMastered.test.ts tests/sim/campaignContracts.test.ts');
    expect(pkg.scripts['verify:v1']).toBe('pnpm check:boundaries && pnpm typecheck && pnpm test && pnpm build:bundle && pnpm exec playwright test --project=chromium-timing && pnpm test:smoke');
    expect(pkg.scripts['tauri:dev']).toBe('tauri dev');
    expect(pkg.scripts['tauri:build']).toBe('tauri build');
  });

  it('keeps the web bundle SDK-free: zero @tauri-apps/* dependencies and zero SDK imports anywhere under src/', () => {
    const pkg = readJson<PackageJsonContract>('package.json');
    const deps = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
    expect(deps.filter((dep) => dep === '@tauri-apps' || dep.startsWith('@tauri-apps/'))).toEqual([]);
    const offenders: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(name) && /@tauri-apps|__TAURI_INTERNALS__/.test(readFileSync(full, 'utf8'))) {
          offenders.push(path.relative(repoRoot, full));
        }
      }
    };
    walk(path.join(repoRoot, 'src'));
    expect(offenders).toEqual([]);
  });
});

describe('desktop packaging contract — src-tauri/tauri.conf.json', () => {
  it('injects the global bridge and ships the strict CSP3 header the Blob-URL worklet fallback needs', () => {
    const conf = readJson<TauriConf>('src-tauri/tauri.conf.json');
    expect(conf.app.withGlobalTauri).toBe(true);
    const csp = parseCsp(conf.app.security.csp);
    expect(csp.get('script-src')).toEqual(["'self'", 'blob:']);
    expect(csp.get('script-src-elem')).toEqual(["'self'", 'blob:']);
    expect(csp.get('worker-src')).toEqual(["'self'", 'blob:']);
    expect(conf.app.security.csp).not.toContain('unsafe-eval');
    // These three do not inherit from default-src.
    expect(csp.get('object-src')).toEqual(["'none'"]);
    expect(csp.get('base-uri')).toEqual(["'self'"]);
    expect(csp.get('form-action')).toEqual(["'self'"]);
    expect(csp.get('media-src')).toEqual(["'self'", 'blob:']);
    expect(conf.app.security.csp).not.toContain('asset');
  });

  it('passes dev flags directly in beforeDevCommand (no stray --) and paints the dark window background', () => {
    const conf = readJson<TauriConf>('src-tauri/tauri.conf.json');
    expect(conf.build.beforeDevCommand).not.toMatch(/\s--\s/);
    expect(conf.build.beforeDevCommand).toBe('pnpm dev --host 127.0.0.1 --port 5173 --strictPort');
    expect(conf.app.windows[0]?.backgroundColor).toBe('#060a0f');
  });
});

describe('desktop packaging contract — src-tauri/capabilities/default.json', () => {
  const WINDOW_PERMISSIONS = [
    'core:window:allow-set-fullscreen',
    'core:window:allow-is-fullscreen',
    'core:window:allow-destroy',
    'core:window:allow-close',
  ];
  const EVENT_PERMISSIONS = ['core:event:allow-listen', 'core:event:allow-unlisten'];

  it('grants exactly the window + event permissions hostWindow.ts needs, scoped to the main window', () => {
    const cap = readJson<CapabilityFile>('src-tauri/capabilities/default.json');
    const conf = readJson<TauriConf>('src-tauri/tauri.conf.json');
    expect(cap.identifier).toBe('default');
    expect(cap.windows).toEqual([conf.app.windows[0]?.label ?? 'main']);
    expect([...cap.permissions].sort()).toEqual([...WINDOW_PERMISSIONS, ...EVENT_PERMISSIONS].sort());
  });

  it('is least-privilege: no wildcards, no blanket default sets, no drag/fs/dialog grants', () => {
    const cap = readJson<CapabilityFile>('src-tauri/capabilities/default.json');
    for (const permission of cap.permissions) {
      expect(permission).not.toContain('*');
      expect(permission).toMatch(/^core:(event|window):allow-[a-z-]+$/);
    }
    for (const broad of ['core:default', 'core:event:default', 'core:window:default', 'core:window:allow-start-dragging']) {
      expect(cap.permissions).not.toContain(broad);
    }
    expect(cap.permissions.filter((p) => /^(fs|dialog|opener|shell|store|core:path):/.test(p))).toEqual([]);
  });

  it('maps 1:1 onto the JS API tauriBridge.ts resolves: window.* -> core:window:allow-*, onCloseRequested -> event listen/unlisten', () => {
    const cap = readJson<CapabilityFile>('src-tauri/capabilities/default.json');
    for (const method of ['setFullscreen', 'isFullscreen', 'destroy', 'close']) {
      const permission = `core:window:allow-${method.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
      expect(cap.permissions).toContain(permission);
    }
    expect(cap.permissions).toContain('core:event:allow-listen');
    expect(cap.permissions).toContain('core:event:allow-unlisten');
  });

  it('serves every TauriStoreCommands name as a #[tauri::command] in src-tauri/src/lib.rs (app commands need no capability entry)', () => {
    const lib = readText('src-tauri/src/lib.rs');
    const registered = rustCommandNames(lib);
    for (const command of Object.values(TauriStoreCommands)) {
      expect(registered).toContain(command);
      expect(lib).toMatch(new RegExp(`generate_handler!\\[[^\\]]*\\b${command}\\b`));
    }
    const cap = readJson<CapabilityFile>('src-tauri/capabilities/default.json');
    expect(cap.permissions.filter((p) => Object.values(TauriStoreCommands).some((c) => p.includes(c)))).toEqual([]);
  });
});

describe('desktop packaging contract — .gitignore + vite.config.ts', () => {
  it('ignores the Rust target dir and the generated capability schemas', () => {
    const lines = readText('.gitignore')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#'));
    expect(lines).toContain('src-tauri/target/');
    expect(lines).toContain('src-tauri/gen/schemas/');
  });

  it('splits the production bundle with Rolldown codeSplitting groups (vendors first), not the deprecated rollupOptions alias', () => {
    const build = viteConfig.build;
    expect(build?.rollupOptions).toBeUndefined();
    const output = build?.rolldownOptions?.output;
    const codeSplitting = Array.isArray(output) ? output[0]?.codeSplitting : output?.codeSplitting;
    expect(typeof codeSplitting).toBe('object');
    const groups = (codeSplitting as { groups?: { name: string }[] }).groups ?? [];
    const names = groups.map((g) => g.name);
    for (const expected of ['pixi', 'react', 'audio-tracks', 'render-bakery', 'content-sectors']) expect(names).toContain(expected);
    // Vendor groups must be declared before app groups so the latter never swallow shared vendor deps.
    expect(names.slice(0, 2)).toEqual(['pixi', 'react']);
  });
});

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
    const config = readJson<TauriConf>('src-tauri/tauri.conf.json');
    const connect = parseCsp(config.app.security.csp).get('connect-src');
    expect(config.app.withGlobalTauri).toBe(true);
    expect(connect).toEqual(expect.arrayContaining(['ipc:', 'wss:', 'ws://127.0.0.1:*', 'ws://localhost:*']));
    expect(connect).not.toContain('ws:');
    expect(connect).not.toContain('*');
  });
});
