// Fire Sharker v0.2 — input modality store (`pointer` | `keyboard` | `gamepad` + pad family).
//
// Drives two things:
//  1. Pointer focus-steal guard: a resting mouse cursor under a card must NEVER hijack the
//     gamepad / keyboard cursor. Pointer modality only activates after REAL pointer travel
//     (> 4 px) since the last navigation intent (or on an actual pointer press).
//  2. Modality-aware button glyphs in `<PromptBar>` (Xbox / PlayStation / Keyboard / Pointer).
//
// The decision logic is a pure reducer (`modalityReducer`) so it is unit-testable without a DOM;
// the module-level store only wires it to window events and `useSyncExternalStore`.
import { useSyncExternalStore } from 'react';

export type InputModality = 'pointer' | 'keyboard' | 'gamepad';
export type PadFamily = 'xbox' | 'ps' | 'generic';

export interface ModalityState {
  readonly modality: InputModality;
  readonly padFamily: PadFamily;
  /** Pointer position sampled at (or right after) the last nav intent; `null` until sampled. */
  readonly anchor: { readonly x: number; readonly y: number } | null;
}

export type ModalityEvent =
  | { readonly type: 'nav'; readonly source: 'keyboard' }
  | { readonly type: 'nav'; readonly source: 'gamepad'; readonly padId?: string }
  | { readonly type: 'pointerMove'; readonly x: number; readonly y: number }
  | { readonly type: 'pointerDown'; readonly x: number; readonly y: number };

/** Minimum pointer travel (px, Chebyshev-free Euclidean) before the pointer reclaims focus. */
export const POINTER_TRAVEL_PX = 4;

export const INITIAL_MODALITY: ModalityState = { modality: 'keyboard', padFamily: 'generic', anchor: null };

/** Controller family from a `Gamepad.id` string (vendor ids: 045e Microsoft, 054c Sony). */
export function detectPadFamily(id: string): PadFamily {
  const s = id.toLowerCase();
  if (/xbox|xinput|x-box|045e/.test(s)) return 'xbox';
  if (/playstation|dualshock|dualsense|sony|054c|ps4|ps5|wireless controller/.test(s)) return 'ps';
  return 'generic';
}

export function modalityReducer(s: ModalityState, e: ModalityEvent): ModalityState {
  switch (e.type) {
    case 'nav': {
      const padFamily = e.source === 'gamepad' && e.padId !== undefined ? detectPadFamily(e.padId) : s.padFamily;
      if (s.modality === e.source && s.anchor === null && padFamily === s.padFamily) return s;
      return { modality: e.source, padFamily, anchor: null };
    }
    case 'pointerDown':
      return s.modality === 'pointer' ? s : { ...s, modality: 'pointer', anchor: { x: e.x, y: e.y } };
    case 'pointerMove': {
      if (s.modality === 'pointer') return s;
      if (s.anchor === null) return { ...s, anchor: { x: e.x, y: e.y } };
      const dx = e.x - s.anchor.x;
      const dy = e.y - s.anchor.y;
      if (dx * dx + dy * dy <= POINTER_TRAVEL_PX * POINTER_TRAVEL_PX) return s;
      return { ...s, modality: 'pointer', anchor: { x: e.x, y: e.y } };
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Module store
// ─────────────────────────────────────────────────────────────────────────────

let state: ModalityState = INITIAL_MODALITY;
const listeners = new Set<() => void>();
let wired = false;

function syncDocumentModality(modality: InputModality): void {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.dataset.modality = modality;
  }
}

function emit(next: ModalityState): void {
  if (next === state) return;
  const changed = next.modality !== state.modality || next.padFamily !== state.padFamily;
  state = next;
  syncDocumentModality(state.modality);
  if (changed) for (const l of listeners) l();
}

export function dispatchModality(e: ModalityEvent): void {
  emit(modalityReducer(state, e));
}

export function getModalityState(): ModalityState {
  return state;
}

export function getModality(): InputModality {
  return state.modality;
}

/** A keyboard / gamepad navigation intent was just handled. */
export function noteNavIntent(source: 'keyboard' | 'gamepad', padId?: string): void {
  if (source === 'keyboard') dispatchModality({ type: 'nav', source });
  else dispatchModality(padId !== undefined ? { type: 'nav', source, padId } : { type: 'nav', source });
}

/** Feed one pointer sample; returns `true` when the pointer currently owns focus. */
export function notePointerMove(x: number, y: number): boolean {
  dispatchModality({ type: 'pointerMove', x, y });
  return state.modality === 'pointer';
}

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Tab']);

/** Attach the window-level keyboard / pointer listeners (idempotent). */
export function ensureModalityListeners(): void {
  wireWindow();
}

function wireWindow(): void {
  if (wired || typeof window === 'undefined') return;
  wired = true;
  syncDocumentModality(state.modality);
  window.addEventListener(
    'keydown',
    (e) => {
      if (!MODIFIER_KEYS.has(e.key)) dispatchModality({ type: 'nav', source: 'keyboard' });
    },
    { capture: true, passive: true },
  );
  window.addEventListener(
    'pointermove',
    (e) => {
      // A touch drag scrolls the menu; only its press (`pointerdown`) claims pointer modality.
      if (e.pointerType !== 'touch') dispatchModality({ type: 'pointerMove', x: e.clientX, y: e.clientY });
    },
    { capture: true, passive: true },
  );
  window.addEventListener('pointerdown', (e) => dispatchModality({ type: 'pointerDown', x: e.clientX, y: e.clientY }), {
    capture: true,
    passive: true,
  });
}

export function subscribeModality(listener: () => void): () => void {
  wireWindow();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getSnap = (): ModalityState => state;

/** React binding: re-renders only on modality / pad-family changes. */
export function useInputModality(): ModalityState {
  return useSyncExternalStore(subscribeModality, getSnap, getSnap);
}

/** Test hook: restore the initial store state. */
export function resetInputModality(next: ModalityState = INITIAL_MODALITY): void {
  state = next;
  syncDocumentModality(state.modality);
  for (const l of listeners) l();
}
