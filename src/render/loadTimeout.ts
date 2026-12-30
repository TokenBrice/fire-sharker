// Keep the request shorter than the complete attempt (imports, download and decode).
const FETCH_TIMEOUT_MS = 5_000;
const LOAD_TIMEOUT_MS = 6_000;

/** Abort cooperative requests and reject on time even if an import, decoder or fetch ignores abort. */
export async function withLoadTimeout<T>(
  load: (signal: AbortSignal) => Promise<T>,
  timeoutMs = LOAD_TIMEOUT_MS,
  outerSignal?: AbortSignal,
): Promise<T> {
  outerSignal?.throwIfAborted();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: () => void;
  const deadline = new Promise<never>((_, reject) => {
    cancel = () => {
      reject(outerSignal?.reason);
      controller.abort(outerSignal?.reason);
    };
    outerSignal?.addEventListener('abort', cancel, { once: true });
    timer = setTimeout(() => {
      const error = new Error(`Asset load timed out after ${timeoutMs} ms`);
      reject(error);
      controller.abort();
    }, timeoutMs);
  });
  try {
    return await Promise.race([load(controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
    outerSignal?.removeEventListener('abort', cancel!);
  }
}

/** Reading the body shares the network deadline, including a stall after HTTP headers. */
export function fetchAsset<T>(
  url: string,
  read: (response: Response) => Promise<T>,
  timeoutMs = FETCH_TIMEOUT_MS,
  outerSignal?: AbortSignal,
): Promise<T> {
  return withLoadTimeout(async (signal) => {
    const response = await fetch(url, { signal });
    if (signal.aborted) throw signal.reason;
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return read(response);
  }, timeoutMs, outerSignal);
}
