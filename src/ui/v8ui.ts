// Fire Sharker v0.8 (Phase 6) — arcade-cabinet UI root class.
//
// The `?v8art=0` legacy opt-out has been removed; the document root unconditionally carries
// `fs-v8ui`, activating styles/v8cabinet.css.

export const V8_UI_ROOT_CLASS = 'fs-v8ui';

export function isV8UiEnabled(_search?: string | null): boolean {
  return true;
}

/** Add the cabinet root class unconditionally at module load. */
export function applyV8UiRootClass(root: Element | null = typeof document === 'undefined' ? null : document.documentElement): void {
  root?.classList.add(V8_UI_ROOT_CLASS);
}

applyV8UiRootClass();
