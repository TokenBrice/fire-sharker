/** Maximum decoded streaming AudioBuffers retained in RAM (LRU-2 eviction). */
export const MAX_DECODED_STREAM_CACHE = 2;
// C5 → C6 is the largest pair. With the clear cue, 234.7 s of stereo float PCM is ~86 MiB at 48 kHz.
export const CLASSIC_MUSIC_CACHE = {
  maxDecodedCache: 3,
  maxDecodedBytes: 88 * 1024 * 1024,
  prewarmClassic: true,
} as const;

/** Maximum download inactivity, or time waiting on a wedged decoder. */
export const STREAM_FETCH_TIMEOUT_MS = 15_000;

function decodedBytes(buffer: AudioBuffer): number {
  return (buffer.length ?? 0) * (buffer.numberOfChannels ?? 0) * Float32Array.BYTES_PER_ELEMENT;
}

type DecodeWaiter = (buffer: AudioBuffer | null, err?: unknown) => void;

/** One shared fetch + decode per URL. `waiters` counts the callers that still want the result. */
interface InflightDecode {
  readonly ctx: AudioContext;
  readonly ctrl: AbortController | null;
  readonly waiters: Set<DecodeWaiter>;
  /** Cache generation of the latest caller. */
  epoch: number | undefined;
  /** The encoded bytes are in hand: `decodeAudioData` cannot be cancelled, so later callers reuse it. */
  owned: boolean;
  decodeTimer?: ReturnType<typeof setTimeout>;
  settle(buffer: AudioBuffer | null, err?: unknown): void;
}

export function streamAbortError(): Error {
  return new Error('Stream fetch aborted');
}

function controller(): AbortController | null {
  return typeof AbortController !== 'undefined' ? new AbortController() : null;
}

/** Only a missing asset or an explicit unsupported-codec result is conclusive. */
export class PermanentStreamError extends Error {}

async function readStream(reader: ReadableStreamDefaultReader<Uint8Array>, progress: () => void): Promise<ArrayBuffer> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value.byteLength) continue;
      progress();
      length += value.byteLength;
      chunks.push(value);
    }
  } finally {
    reader.releaseLock?.();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes.buffer;
}

function fetchArrayBufferWithTimeout(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  if (typeof fetch !== 'function') return Promise.reject(new Error('fetch unavailable'));
  if (signal?.aborted) return Promise.reject(streamAbortError());
  const ctrl = controller();
  return new Promise<ArrayBuffer>((resolve, reject) => {
    let timeoutId: ReturnType<typeof setTimeout>;
    let finished = false;
    let body: ReadableStream<Uint8Array> | null = null;
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    const cleanup = (): void => {
      finished = true;
      clearTimeout(timeoutId);
      signal?.removeEventListener('abort', onAbort);
    };
    const fail = (err: unknown): void => {
      cleanup();
      reject(err);
      ctrl?.abort();
      // Rejects when the stream already failed or `arrayBuffer()` holds its lock. The fetch abort covers both.
      (reader ?? body)?.cancel?.()?.catch(() => undefined);
    };
    const onAbort = (): void => {
      // A stalled read may never settle by itself.
      if (reader) return fail(streamAbortError());
      // A pending fetch rejects on abort, unless it lost the race and still delivers usable bytes.
      cleanup();
      ctrl?.abort();
    };
    const resetTimer = (): void => {
      if (finished) return;
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        fail(new Error(`Stream fetch timed out after ${STREAM_FETCH_TIMEOUT_MS}ms: ${url}`));
      }, STREAM_FETCH_TIMEOUT_MS);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    resetTimer();
    try {
      const request = ctrl ? fetch(url, { signal: ctrl.signal }) : fetch(url);
      request.then((res) => {
        body = res.body;
        if (res.status === 404 || res.status === 410) return fail(new PermanentStreamError(`HTTP ${res.status}`));
        if (!res.ok) return fail(new Error(`HTTP ${res.status}`));
        const streams = typeof body?.getReader === 'function';
        if (finished && streams) return fail(streamAbortError());
        reader = streams ? body!.getReader() : null;
        const download = reader ? readStream(reader, resetTimer) : res.arrayBuffer();
        download.then((bytes) => {
          cleanup();
          resolve(bytes);
        }, fail);
      }).catch(fail);
    } catch (err) {
      fail(err);
    }
  });
}

/** Per-engine stream data. Playback owns its active buffer independently of cache eviction. */
export class StreamCache {
  private classicEpoch = 0;
  private readonly decoded = new Map<string, AudioBuffer>();
  private readonly classicDecodedUrls = new Set<string>();
  private readonly inflightDecode = new Map<string, InflightDecode>();
  private readonly prefetchedEncoded = new Map<string, ArrayBuffer>();
  private readonly inflightPrefetch = new Map<string, Promise<ArrayBuffer | null>>();
  // All speculative loads in one Classic epoch are cancelled together. Foreground callers own separate signals.
  private background: AbortController | null = null;

  constructor(
    private readonly maxDecodedCache: number,
    readonly maxDecodedBytes: number,
    private readonly getContext: () => AudioContext | null,
    private readonly cachePriority: (url: string) => number,
  ) {}

  get epoch(): number { return this.classicEpoch; }
  get backgroundSignal(): AbortSignal | undefined {
    this.background ??= controller();
    return this.background?.signal;
  }

  get decodedCacheSize(): number { return this.decoded.size; }
  get decodedCacheKeys(): readonly string[] { return Array.from(this.decoded.keys()); }
  get prefetchedEncodedSize(): number { return this.prefetchedEncoded.size; }
  get prefetchedEncodedKeys(): readonly string[] { return Array.from(this.prefetchedEncoded.keys()); }

  get decodedCacheBytes(): number {
    let bytes = 0;
    for (const buffer of this.decoded.values()) bytes += decodedBytes(buffer);
    return bytes;
  }

  abortDecodes(): void {
    for (const entry of [...this.inflightDecode.values()]) {
      entry.ctrl?.abort();
      entry.settle(null, streamAbortError());
    }
    this.inflightDecode.clear();
  }

  cancelBackground(): void {
    this.classicEpoch++;
    this.background?.abort();
    this.background = null;
    // Their fetches are aborted, so a play starting now must not join one.
    this.inflightPrefetch.clear();
  }

  evictClassic(): void {
    this.cancelBackground();
    this.prefetchedEncoded.clear();
    for (const url of this.classicDecodedUrls) this.deleteDecodedUrl(url);
  }

  clear(): void {
    this.evictClassic();
    this.decoded.clear();
  }

  evictUnprioritized(): void {
    for (const url of this.decoded.keys()) {
      if (this.cachePriority(url) === 0) this.deleteDecodedUrl(url);
    }
  }

  getCachedBuffer(url: string): AudioBuffer | undefined {
    const existing = this.decoded.get(url);
    if (existing !== undefined) {
      // Refresh recency for LRU eviction.
      this.decoded.delete(url);
      this.decoded.set(url, existing);
    }
    return existing;
  }

  private deleteDecodedUrl(url: string): void {
    this.decoded.delete(url);
    this.classicDecodedUrls.delete(url);
  }

  private putCachedBuffer(url: string, buffer: AudioBuffer, isClassic: boolean): void {
    if (decodedBytes(buffer) > this.maxDecodedBytes) return;
    this.decoded.delete(url);
    this.decoded.set(url, buffer);
    if (isClassic) this.classicDecodedUrls.add(url);
    let bytes = this.decodedCacheBytes;
    if (this.decoded.size <= this.maxDecodedCache && bytes <= this.maxDecodedBytes) return;
    const oldestFirst = [...this.decoded].sort(([a], [b]) => this.cachePriority(a) - this.cachePriority(b));
    // Plan the eviction first. A prewarm that cannot fit alongside playback should
    // leave the previously warm buffers intact.
    let count = 0;
    for (const [key, victim] of oldestFirst) {
      if (this.decoded.size - count <= this.maxDecodedCache && bytes <= this.maxDecodedBytes) break;
      if (key === url) {
        this.deleteDecodedUrl(url);
        return;
      }
      bytes -= decodedBytes(victim);
      count++;
    }
    for (const [key] of oldestFirst.slice(0, count)) this.deleteDecodedUrl(key);
  }

  hasPrefetched(url: string): boolean {
    return this.prefetchedEncoded.has(url);
  }

  prefetchEncodedCandidate(url: string, epoch: number): Promise<ArrayBuffer | null> {
    const existing = this.prefetchedEncoded.get(url);
    if (existing) return Promise.resolve(existing);
    const inflight = this.inflightPrefetch.get(url);
    if (inflight) return inflight;
    if (typeof fetch !== 'function') return Promise.resolve(null);
    const pending = fetchArrayBufferWithTimeout(url, this.backgroundSignal).then((bytes) => {
      const ctx = this.getContext();
      if (epoch !== this.classicEpoch || !ctx || ctx.state === 'closed') return null;
      this.prefetchedEncoded.set(url, bytes);
      return bytes;
    }).finally(() => {
      if (this.inflightPrefetch.get(url) === pending) this.inflightPrefetch.delete(url);
    });
    this.inflightPrefetch.set(url, pending);
    return pending;
  }

  decodeCandidate(
    ctx: AudioContext,
    url: string,
    isClassic: boolean,
    callerSignal?: AbortSignal,
    expectedClassicEpoch?: number,
  ): Promise<AudioBuffer> {
    if (callerSignal?.aborted) return Promise.reject(streamAbortError());
    const cached = this.getCachedBuffer(url);
    if (cached) return Promise.resolve(cached);
    const epoch = expectedClassicEpoch ?? (isClassic ? this.classicEpoch : undefined);
    let entry = this.inflightDecode.get(url);
    if (entry && entry.ctx === ctx) {
      entry.epoch = epoch;
    } else {
      if (!this.prefetchedEncoded.has(url) && !this.inflightPrefetch.has(url) && typeof fetch !== 'function') {
        return Promise.reject(new Error('fetch unavailable'));
      }
      entry = this.beginDecode(ctx, url, isClassic, epoch);
    }
    return this.joinDecode(url, entry, callerSignal);
  }

  /** Wait on a shared decode. The last caller to abort cancels the fetch, but not a running decode. */
  private joinDecode(url: string, entry: InflightDecode, callerSignal?: AbortSignal): Promise<AudioBuffer> {
    return new Promise<AudioBuffer>((resolve, reject) => {
      const onAbort = (): void => {
        if (!entry.waiters.delete(waiter)) return;
        if (entry.waiters.size === 0 && !entry.owned) {
          if (this.inflightDecode.get(url) === entry) this.inflightDecode.delete(url);
          entry.ctrl?.abort();
        }
        reject(streamAbortError());
      };
      const waiter: DecodeWaiter = (buffer, err) => {
        callerSignal?.removeEventListener('abort', onAbort);
        if (buffer) resolve(buffer);
        else reject(err);
      };
      entry.waiters.add(waiter);
      callerSignal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  private beginDecode(ctx: AudioContext, url: string, isClassic: boolean, epoch: number | undefined): InflightDecode {
    let settled = false;
    const entry: InflightDecode = {
      ctx,
      epoch,
      ctrl: controller(),
      waiters: new Set(),
      owned: false,
      settle: (buffer, err) => {
        if (settled) return;
        settled = true;
        clearTimeout(entry.decodeTimer);
        if (this.inflightDecode.get(url) === entry) {
          this.inflightDecode.delete(url);
          // A prefetched ending may be truncated. A retry needs fresh encoded bytes.
          if (!buffer && entry.owned) this.prefetchedEncoded.delete(url);
        }
        if (buffer && this.getContext() === ctx && (entry.epoch === undefined || entry.epoch === this.classicEpoch)) {
          this.putCachedBuffer(url, buffer, isClassic);
        }
        const waiters = [...entry.waiters];
        entry.waiters.clear();
        for (const waiter of waiters) waiter(buffer, err);
      },
    };
    this.inflightDecode.set(url, entry);
    this.fetchAndDecode(url, entry).then(entry.settle, (err: unknown) => entry.settle(null, err));
    return entry;
  }

  private async fetchAndDecode(url: string, entry: InflightDecode): Promise<AudioBuffer> {
    let bytes = this.prefetchedEncoded.get(url);
    const pendingPrefetch = bytes ? undefined : this.inflightPrefetch.get(url);
    if (pendingPrefetch) {
      const epoch = this.classicEpoch;
      try {
        bytes = (await pendingPrefetch) ?? undefined;
      } catch (err) {
        // A prefetch cancelled under a waiting play says nothing about the file, so fetch it again.
        if (epoch === this.classicEpoch) throw err;
      }
      if (entry.ctrl?.signal.aborted) throw streamAbortError();
    }
    const rawBytes = bytes ? bytes.slice(0) : await fetchArrayBufferWithTimeout(url, entry.ctrl?.signal);
    if (this.getContext() !== entry.ctx) throw streamAbortError();
    // An abort can lose the race with a finished download. Publish these bytes again unless
    // a newer load has replaced them.
    const current = this.inflightDecode.get(url);
    if (current && current !== entry) throw streamAbortError();
    if (entry.waiters.size === 0 && entry.epoch !== undefined && entry.epoch !== this.classicEpoch) throw streamAbortError();
    this.inflightDecode.set(url, entry);
    entry.owned = true;
    // The download (including a shared ending prefetch) has its own inactivity timer.
    entry.decodeTimer = setTimeout(() => {
      entry.settle(null, new Error(`Stream decode timed out after ${STREAM_FETCH_TIMEOUT_MS}ms: ${url}`));
    }, STREAM_FETCH_TIMEOUT_MS);
    try {
      return await entry.ctx.decodeAudioData(rawBytes);
    } catch (err) {
      // EncodingError can also mean truncated data. Retry that on the next play.
      if (err instanceof Error && err.name === 'NotSupportedError') throw new PermanentStreamError(err.message);
      throw err;
    }
  }
}
