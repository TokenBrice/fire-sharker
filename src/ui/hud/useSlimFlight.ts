import { useSyncExternalStore } from 'react';

// Reserve the existing side wings for unfolded devices and the desktop cabinet
// for local co-op. Reevaluate on unfolding without remounting the game canvas.
let query: MediaQueryList | undefined;
function slimQuery() {
  if (typeof window === 'undefined' || !window.matchMedia) return null;
  return query ??= window.matchMedia('(pointer: coarse) and (max-aspect-ratio: 2/3)');
}
function current(): boolean {
  return slimQuery()?.matches ?? false;
}
function subscribe(notify: () => void): () => void {
  const media = slimQuery();
  media?.addEventListener?.('change', notify);
  return () => media?.removeEventListener?.('change', notify);
}

export function useSlimFlight(): boolean {
  return useSyncExternalStore(subscribe, current, () => false);
}
