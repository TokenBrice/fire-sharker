// Fire Sharker v1.0 — Zero-dependency Tauri v2 runtime bridge.
//
// Desktop integration reads the `__TAURI__` global that Tauri injects when
// `app.withGlobalTauri: true`, so the web bundle never links the Tauri SDK npm
// packages (`scripts/check-web-bundle.mjs` enforces this on `dist/`). Every accessor is
// defensive: a missing or malformed global yields `null` and the host adapter
// falls back to Web APIs.

export interface TauriCoreBridge {
  invoke<T = unknown>(cmd: string, args?: Record<string, unknown> | null): Promise<T>;
}

/** Event delivered to `onCloseRequested`; `preventDefault()` keeps the window open. */
export interface TauriCloseRequestedEvent {
  preventDefault(): void;
}

export type TauriUnlistenFn = () => void;

export interface TauriWindowBridge {
  setFullscreen(fullscreen: boolean): Promise<void>;
  isFullscreen(): Promise<boolean>;
  /** Closes the window without re-firing `onCloseRequested` (used after a clean flush). */
  destroy(): Promise<void>;
  close(): Promise<void>;
  onCloseRequested(handler: (event: TauriCloseRequestedEvent) => void | Promise<void>): Promise<TauriUnlistenFn>;
}

export interface TauriRuntimeBridge {
  readonly core: TauriCoreBridge;
  readonly window: TauriWindowBridge;
}

/** Rust command names served by `src-tauri/src/lib.rs`. */
export const TauriStoreCommands = {
  read: 'fs_store_read',
  writeAtomic: 'fs_store_write_atomic',
  exportFile: 'fs_export_file',
} as const;

/** Shape of the `withGlobalTauri` global (`window.__TAURI__`): module namespaces. */
interface TauriGlobal {
  readonly core: TauriCoreBridge;
  readonly window: { getCurrentWindow(): TauriWindowBridge };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Returns `obj` typed as `T` only when every named method is present. */
function withMethods<T extends object>(obj: unknown, methods: readonly (keyof T & string)[]): T | null {
  if (!isRecord(obj)) return null;
  for (const method of methods) if (typeof obj[method] !== 'function') return null;
  return obj as T;
}

/**
 * Reads the Tauri runtime from `win` (defaults to `globalThis`). Returns `null` on the
 * Web build, under Node, or when the global is incomplete — callers then use DOM APIs.
 */
export function getTauriBridge(win: unknown = globalThis): TauriRuntimeBridge | null {
  try {
    if (!isRecord(win)) return null;
    const api: unknown = win.__TAURI__;
    if (!isRecord(api)) return null;
    const core = withMethods<TauriCoreBridge>(api.core, ['invoke']);
    const windowNs = withMethods<TauriGlobal['window']>(api.window, ['getCurrentWindow']);
    if (core === null || windowNs === null) return null;
    const current = withMethods<TauriWindowBridge>(windowNs.getCurrentWindow(), [
      'setFullscreen',
      'isFullscreen',
      'destroy',
      'close',
      'onCloseRequested',
    ]);
    return current === null ? null : { core, window: current };
  } catch {
    // Runtime getters and getCurrentWindow() can throw during startup.
    return null;
  }
}

export function isTauriRuntime(win?: unknown): boolean {
  return getTauriBridge(win) !== null;
}
