// Fire Sharker v0.8 (task h1, D12) — arcade-cabinet UI skin switch.
//
// Mirrors `isV8ArtEnabled()` (src/render/v8art.ts; ui/ may not import render/): with `?v8art=1` the
// document root gets `fs-v8ui`, which activates every rule in styles/v8cabinet.css. Flag off leaves the
// v0.7 Flight Deck look untouched. Visual-only: no markup, testid or focus-order changes hang off it.

export const V8_UI_ROOT_CLASS = 'fs-v8ui';

export function isV8UiEnabled(search: string | null = typeof location === 'undefined' ? null : location.search): boolean {
  return search !== null && new URLSearchParams(search).get('v8art') === '1';
}

/** Toggle the root class once at module load (the flag is a page-load constant). */
export function applyV8UiRootClass(root: Element | null = typeof document === 'undefined' ? null : document.documentElement): void {
  root?.classList.toggle(V8_UI_ROOT_CLASS, isV8UiEnabled());
}

applyV8UiRootClass();
