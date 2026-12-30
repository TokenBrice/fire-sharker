// Fire Sharker v1.0 — Host window adapter: fullscreen, file export and close-time flush.
//
// Routes to the Tauri desktop shell when `tauriBridge.ts` finds a runtime — native
// fullscreen keeps `Escape` bound to Pause instead of the browser's fullscreen
// toast — and to DOM APIs on the Web. Every host object is injectable so the
// adapter runs in Node tests without a DOM or Tauri.
import {
  getTauriBridge,
  TauriStoreCommands,
  type TauriCloseRequestedEvent,
  type TauriRuntimeBridge,
} from './tauriBridge';

/** Close requests wait this long for the storage flush before the window is left open. */
export const CLOSE_FLUSH_TIMEOUT_MS = 1500;
const DEFAULT_EXPORT_MIME = 'text/plain';

export interface HostWindowAdapter {
  /** Enters or leaves fullscreen; resolves to the new fullscreen state. */
  toggleFullscreen(): Promise<boolean>;
  isFullscreen(): Promise<boolean>;
  /**
   * Desktop: `fs_export_file` writes atomically into `app_data_dir()/exports/`.
   * Web: `<a download>` against a revoked Blob URL.
   */
  saveTextFile(filename: string, contents: string, mimeType?: string): Promise<void>;
  /**
   * Desktop: intercepts the close request, prevents the default close, waits for
   * `flushFn` bounded by `timeoutMs`, and destroys the window only after a clean
   * flush. Re-entrant close clicks while a flush is in flight are ignored. If the
   * flush times out or rejects, the window stays open and `onFlushTimeout` or
   * `onFlushError` is notified; a subsequent close click retries `flushFn` bounded
   * by `timeoutMs` and destroys the window regardless of outcome so the user is
   * never trapped while still saving recoverable state. Web: no-op. Returns an
   * unlisten function.
   */
  bindCloseFlush(
    flushFn: () => Promise<void>,
    timeoutMs?: number,
    onFlushTimeout?: () => void,
    onFlushError?: (err: unknown) => void,
  ): () => void;
}

export interface HostWindowOptions {
  /** Tauri runtime; resolved from `win.__TAURI__` when omitted. `null` forces Web APIs. */
  readonly bridge?: TauriRuntimeBridge | null;
  /** Document for the Web fullscreen/download fallbacks; defaults to `globalThis.document`. */
  readonly doc?: Document | null;
  /** Global scope inspected for `__TAURI__` when `bridge` is omitted; defaults to `globalThis`. */
  readonly win?: unknown;
}

type FlushOutcome = 'flushed' | 'timeout';

export function createHostWindowAdapter(options: HostWindowOptions = {}): HostWindowAdapter {
  const bridge = options.bridge === undefined ? getTauriBridge(options.win) : options.bridge;
  const doc: Document | null =
    options.doc === undefined ? (typeof document === 'undefined' ? null : document) : options.doc;

  const requireDoc = (): Document => {
    if (doc === null) throw new Error('hostWindow: no Document available for the Web fallback');
    return doc;
  };

  return {
    async isFullscreen(): Promise<boolean> {
      return bridge === null ? Boolean(requireDoc().fullscreenElement) : bridge.window.isFullscreen();
    },

    async toggleFullscreen(): Promise<boolean> {
      if (bridge !== null) {
        const next = !(await bridge.window.isFullscreen());
        await bridge.window.setFullscreen(next);
        return next;
      }
      const d = requireDoc();
      if (Boolean(d.fullscreenElement)) {
        await d.exitFullscreen();
        return false;
      }
      await d.documentElement.requestFullscreen();
      return true;
    },

    async saveTextFile(filename: string, contents: string, mimeType: string = DEFAULT_EXPORT_MIME): Promise<void> {
      if (bridge !== null) {
        await bridge.core.invoke(TauriStoreCommands.exportFile, { filename, contents });
        return;
      }
      const anchor = requireDoc().createElement('a');
      const url = URL.createObjectURL(new Blob([contents], { type: mimeType }));
      try {
        anchor.href = url;
        anchor.download = filename;
        anchor.click();
      } finally {
        URL.revokeObjectURL(url);
        anchor.remove();
      }
    },

    bindCloseFlush(flushFn, timeoutMs = CLOSE_FLUSH_TIMEOUT_MS, onFlushTimeout, onFlushError) {
      if (bridge === null) return () => undefined;
      let unlisten: (() => void) | null = null;
      let disposed = false;
      let inFlight = false;
      let forceCloseOnNext = false;
      let flushSeq = 0;
      const handler = async (event: TauriCloseRequestedEvent): Promise<void> => {
        if (disposed) return;
        event.preventDefault();
        if (inFlight) return;
        inFlight = true;
        const mySeq = ++flushSeq;
        const forceClose = forceCloseOnNext;
        let shouldDestroy = false;
        try {
          const { outcome, pending } = await raceFlush(flushFn, timeoutMs);
          if (outcome === 'flushed') {
            forceCloseOnNext = false;
            shouldDestroy = true;
          } else if (forceClose) {
            shouldDestroy = true;
          } else {
            forceCloseOnNext = true;
            onFlushTimeout?.();
            void pending.then(
              () => {
                if (!inFlight && mySeq === flushSeq) forceCloseOnNext = false;
              },
              () => undefined,
            );
          }
        } catch (err: unknown) {
          if (forceClose) {
            shouldDestroy = true;
          } else {
            forceCloseOnNext = true;
            onFlushError?.(err);
          }
        }
        try {
          if (shouldDestroy && !disposed) await bridge.window.destroy();
        } catch (err: unknown) {
          if (!forceClose) {
            forceCloseOnNext = true;
            onFlushError?.(err);
          }
        } finally {
          inFlight = false;
        }
      };
      void bridge.window
        .onCloseRequested(handler)
        .then((stop) => {
          if (disposed) stop();
          else unlisten = stop;
        })
        .catch(() => undefined);
      return () => {
        disposed = true;
        unlisten?.();
        unlisten = null;
      };
    },
  };
}

/** Resolves `{ outcome: 'flushed', pending }` when `flushFn` settles first, or `{ outcome: 'timeout', pending }` after `timeoutMs`. Rejections propagate. */
function raceFlush(
  flushFn: () => Promise<void>,
  timeoutMs: number,
): Promise<{ outcome: FlushOutcome; pending: Promise<void> }> {
  return new Promise<{ outcome: FlushOutcome; pending: Promise<void> }>((resolve, reject) => {
    let pending: Promise<void>;
    try {
      pending = flushFn();
    } catch (err: unknown) {
      reject(err);
      return;
    }
    const timer = setTimeout(() => resolve({ outcome: 'timeout', pending }), timeoutMs);
    pending.then(
      () => {
        clearTimeout(timer);
        resolve({ outcome: 'flushed', pending });
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}
