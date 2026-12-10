import { useSyncExternalStore } from 'react';

let query: MediaQueryList | undefined;

function touchQuery() {
  if (typeof window === 'undefined' || !window.matchMedia) return null;
  return query ??= window.matchMedia('(pointer: coarse)');
}

function subscribe(callback: () => void) {
  const query = touchQuery();
  query?.addEventListener('change', callback);
  return () => query?.removeEventListener('change', callback);
}

export function prefersTouchLayout(): boolean {
  return touchQuery()?.matches ?? false;
}

export function useTouchLayout(): boolean {
  return useSyncExternalStore(subscribe, prefersTouchLayout, () => false);
}
