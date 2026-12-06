import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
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
  const anchor = { href: '', download: '', click: vi.fn<() => void>() };
  const createElement = vi.fn<() => typeof anchor>(() => anchor);
  const raw = { fullscreenElement: null as Element | null, documentElement: { requestFullscreen }, exitFullscreen, createElement };
  return { raw, doc: raw as unknown as Document, element, requestFullscreen, exitFullscreen, anchor, createElement };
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
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-1');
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

  it('leaves the window open and propagates a rejected flush', async () => {
    const { adapter, mocks, dispatchClose } = createTauriHost();
    const onFlushTimeout = vi.fn();
    adapter.bindCloseFlush(async () => {
      throw new Error('disk full');
    }, 5000, onFlushTimeout);
    const event = { preventDefault: vi.fn() };
    await expect(dispatchClose(event)).rejects.toThrow('disk full');
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(mocks.destroy).not.toHaveBeenCalled();
    expect(onFlushTimeout).not.toHaveBeenCalled();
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
});
