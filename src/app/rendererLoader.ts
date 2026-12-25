// Async loader for `PixiRenderer` so Flight Deck startup never preloads PixiJS, bakery, or terrain chunks.
import type { PixiRenderer } from '@render/renderer';

export type PixiRendererCtor = typeof PixiRenderer;

let cachedRendererCtor: PixiRendererCtor | null = null;
let rendererCtorPromise: Promise<PixiRendererCtor> | null = null;

/** Dynamically import `PixiRenderer`, caching the constructor on success and clearing failures for retry. */
export function loadPixiRenderer(): Promise<PixiRendererCtor> {
  if (cachedRendererCtor !== null) return Promise.resolve(cachedRendererCtor);
  if (rendererCtorPromise === null) {
    rendererCtorPromise = import('@render/renderer').then(
      (mod) => {
        cachedRendererCtor = mod.PixiRenderer;
        return mod.PixiRenderer;
      },
      (err) => {
        rendererCtorPromise = null;
        throw err;
      },
    );
  }
  return rendererCtorPromise;
}

/** Synchronously returns the cached `PixiRenderer` constructor once loaded, or `null` beforehand. */
export function peekPixiRenderer(): PixiRendererCtor | null {
  return cachedRendererCtor;
}

/** Fire-and-forget post-paint idle prefetch so launching combat from Flight Deck feels instant. */
export function prefetchPixiRenderer(): void {
  if (cachedRendererCtor !== null || rendererCtorPromise !== null) return;
  void loadPixiRenderer().catch(() => undefined);
}
