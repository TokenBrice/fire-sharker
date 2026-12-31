// Fire Sharker v0.7 — shared local-2P co-op navigation (IMPLEMENTATION_PLAN_V0.7 §3.3 Refit Bay, Council P1-7).
//
// 1. `coopNavBindings` — the shared per-pilot 2P input bindings so the v0.7 Flight Deck (3.1C) and the
//    combined Refit Bay (1D) share one source→binding resolver with zero circular dependency (this module only
//    depends on `useFocusNav` + a type-only `hudStore` import).
// 2. Asymmetric per-pane navigation — each pilot owns an independent pane (`cards`, inline 2×3 `swap` drawer,
//    `ready` or `benched`). The pure pane helpers live in `refitPaneNav.ts`; `useAsymmetricCoopRefitNav` runs TWIN
//    per-pilot `useFocusNav` instances (one per input binding) so P1 can browse the SWAP drawer while P2 is
//    still on Overhaul/Module cards or already `READY — WAITING`. Benched (`SittingOut` / `Eliminated`) and
//    finished panes expose zero items and never dispatch.
import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { CoopInputBannerState } from '@app/hudStore';
import type { DraftAction } from '@content/v07SimTypes';
import {
  DEFAULT_SOURCES,
  KEYBOARD_PRIMARY,
  KEYBOARD_SECONDARY,
  NO_INPUT,
  gamepadSource,
  useFocusNav,
  type FocusNavItemProps,
  type NavInputSource,
  type PlayerSlot,
} from './useFocusNav';
import { getModality } from './inputModality';
import {
  firstEnabledIndex,
  paneActionAt,
  paneCancelAction,
  shouldDispatch,
  stepPaneCursor,
  type PaneNavModel,
  type RefitPaneKind,
} from './refitPaneNav';

export * from './refitPaneNav';

/* ------------------------------------------------------------------ */
/* Source → binding resolution (relocated verbatim)                    */
/* ------------------------------------------------------------------ */

export interface CoopNavBinding {
  readonly sources: readonly NavInputSource[];
  readonly hint: string;
}

function gamepadIndexOf(source: string): number | null {
  if (!source.startsWith('gamepad:')) return null;
  const n = Number(source.slice('gamepad:'.length));
  return Number.isInteger(n) && n >= 0 ? n : null;
}

export function bindingFor(source: NavInputSource): CoopNavBinding {
  if (source.kind === 'none') return { sources: [NO_INPUT], hint: 'INPUT DISCONNECTED · RECONNECT PAD' };
  if (source.kind === 'gamepad') return { sources: [source], hint: `PAD ${source.index + 1} · D-PAD · A PICK · B BACK` };
  return source.layout === 'primary'
    ? { sources: [source], hint: 'ARROWS/WASD · Z/ENTER PICK · X BACK' }
    : { sources: [source], hint: 'IJKL · N PICK · M BACK' };
}

export const toNavSource = (source: string): NavInputSource => {
  if (source === 'keyboard') return KEYBOARD_PRIMARY;
  const pad = gamepadIndexOf(source);
  return pad !== null ? gamepadSource(pad) : NO_INPUT;
};

/** Resolve the live co-op input assignment into one explicit nav binding per pilot. */
export function coopNavBindings(status: Pick<CoopInputBannerState, 'p1Source' | 'p2Source'>): Record<PlayerSlot, CoopNavBinding> {
  const p1 = toNavSource(status.p1Source);
  const p2 =
    status.p2Source !== null
      ? toNavSource(status.p2Source)
      : p1.kind === 'keyboard'
        ? KEYBOARD_SECONDARY
        : p1.kind === 'gamepad'
          ? KEYBOARD_PRIMARY
          : NO_INPUT;
  return { p1: bindingFor(p1), p2: bindingFor(p2) };
}

/** Solo binding: primary keyboard + every gamepad slot (a lone pad enumerated at slot 1 still drives). */
export const SOLO_NAV_BINDING: CoopNavBinding = { sources: DEFAULT_SOURCES, hint: 'ARROWS/D-PAD · Z/A PICK · X/B BACK' };

const BACK_HINT_RE = /\s*·\s*(?:X\/B|X|B|M)\s+BACK$/;

/** Strip the `BACK` hint unless this pilot is inside the SWAP drawer (where Back cancels the swap). */
export function formatPaneHint(hint: string, kind: RefitPaneKind): string {
  return kind === 'swap' ? hint : hint.replace(BACK_HINT_RE, '');
}

/* ------------------------------------------------------------------ */
/* Hook: twin per-pilot cursors over asymmetric panes                  */
/* ------------------------------------------------------------------ */

export interface AsymmetricCoopRefitNavOptions {
  /** Index 1 is ignored in solo mode. */
  readonly panes: readonly [PaneNavModel, PaneNavModel];
  readonly coop: boolean;
  readonly bindings: Readonly<Record<PlayerSlot, CoopNavBinding>>;
  readonly enabled?: boolean;
  readonly onAction: (pilot: 0 | 1, action: DraftAction) => void;
  /** Soft error cue for a blocked confirm (e.g. Reroll at `0`). */
  readonly onBlocked?: (pilot: 0 | 1) => void;
  /** Confirm debounce (ms) applied on mount and every pane/step transition (keyboard/gamepad confirm). */
  readonly confirmDebounceMs?: number;
}

export interface PilotPaneCursor {
  readonly index: number;
  readonly active: boolean;
  getItemProps(index: number): FocusNavItemProps;
  /** Pointer / click activation of item `index` (same guards as a pad confirm). */
  activate(index: number, event?: { readonly detail?: number; readonly isTrusted?: boolean }): void;
}

export interface AsymmetricCoopRefitNavResult {
  readonly p1: PilotPaneCursor;
  readonly p2: PilotPaneCursor;
}

function isInert(m: PaneNavModel): boolean {
  return m.kind === 'ready' || m.kind === 'benched' || m.actions.length === 0;
}

/**
 * Keyboard travel moves a virtual cursor, so a card button focused earlier by Tab or a click must let go of native
 * focus. Otherwise the modal trap would send this pilot's Enter to that button, which may be the other pilot's.
 */
function releaseCardFocus(): void {
  if (typeof document === 'undefined' || getModality() !== 'keyboard') return;
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !active.matches('[data-confirm-focused]')) return;
  const root = active.closest<HTMLElement>('[aria-modal="true"]');
  if (root) root.focus({ preventScroll: true });
  if (document.activeElement === active) active.blur();
}

const nowMs = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function usePilotPane(
  pilot: 0 | 1,
  pane: PaneNavModel,
  sources: readonly NavInputSource[],
  enabled: boolean,
  opts: AsymmetricCoopRefitNavOptions,
  keyboardActivatingRef: { current: boolean },
): PilotPaneCursor {
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const paneRef = useRef(pane);
  paneRef.current = pane;
  const sent = useRef<string | null>(null);
  const active = enabled && !isInert(pane);
  const confirmUnlockedAt = useRef<number>(nowMs() + (opts.confirmDebounceMs ?? 0));

  const fire = useCallback(
    (action: DraftAction | null) => {
      const m = paneRef.current;
      if (action === null) {
        if (!isInert(m)) optsRef.current.onBlocked?.(pilot);
        return;
      }
      if (!shouldDispatch(sent.current, m.key)) return;
      sent.current = m.key;
      optsRef.current.onAction(pilot, action);
    },
    [pilot],
  );

  const indexRef = useRef(0);
  const nav = useFocusNav({
    itemCount: pane.actions.length,
    enabled: active,
    sources,
    manageFocus: false,
    wrap: false,
    ignoreEscapeCancel: true,
    onConfirm: (i) => {
      if (nowMs() < confirmUnlockedAt.current) return;
      fire(paneActionAt(paneRef.current, i));
    },
    onCancel: () => {
      const a = paneCancelAction(paneRef.current);
      if (a !== null) fire(a);
    },
    // Deterministic 4-way grid travel via the pure stepper so Reroll and SWAP Cancel/Skip are
    // reachable from every column in both 1P and 2P regardless of button alignment.
    onDirection: (i, dir) => {
      releaseCardFocus();
      const next = stepPaneCursor(paneRef.current, i, dir);
      if (next !== i) setIndexRef.current(next);
      return true;
    },
  });
  indexRef.current = nav.focusedIndex;
  const setIndexRef = useRef(nav.setFocusedIndex);
  setIndexRef.current = nav.setFocusedIndex;

  // Pane identity change (new step, reroll, SWAP drawer open/close) → fresh cursor + confirm debounce.
  useEffect(() => {
    sent.current = null;
    confirmUnlockedAt.current = nowMs() + (optsRef.current.confirmDebounceMs ?? 0);
    nav.setFocusedIndex(firstEnabledIndex(pane));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on pane identity and activation
  }, [pane.key, active]);

  const activate = useCallback(
    (i: number, event?: { readonly detail?: number; readonly isTrusted?: boolean }) => {
      if (!active) return;
      const fromKeyboardKey = keyboardActivatingRef.current;
      keyboardActivatingRef.current = false;
      const fromKeyboard = (event?.detail ?? 0) === 0 && (event?.isTrusted === true || fromKeyboardKey);
      if (fromKeyboard && nowMs() < confirmUnlockedAt.current) return;
      nav.setFocusedIndex(i);
      fire(paneActionAt(paneRef.current, i));
    },
    [active, nav, fire, keyboardActivatingRef],
  );

  return {
    index: nav.focusedIndex,
    active,
    getItemProps: (i: number) => ({
      ...nav.getItemProps(i, { disabled: pane.disabled[i] === true }),
      'data-confirm-focused': true,
    }),
    activate,
  };
}

/**
 * Asymmetric 2P Refit Bay navigation (Council P1-7): each pilot drives ONLY their own pane through their own
 * explicit binding. In solo mode P1 listens on every default source and P2 is fully disabled.
 */
export function useAsymmetricCoopRefitNav(opts: AsymmetricCoopRefitNavOptions): AsymmetricCoopRefitNavResult {
  const enabled = opts.enabled ?? true;
  const keyboardActivatingRef = useRef(false);
  // Track capture-phase Enter/Space before `useModalFocusTrap` synthesizes `button.click()`, so
  // Tab-focused keyboard confirms honour the 250 ms debounce while real mouse/touch clicks stay instant.
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key !== 'Enter' && e.key !== ' ') return;
      keyboardActivatingRef.current = true;
      queueMicrotask(() => {
        keyboardActivatingRef.current = false;
      });
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      keyboardActivatingRef.current = false;
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [enabled]);

  const p1Sources = opts.coop ? opts.bindings.p1.sources : SOLO_NAV_BINDING.sources;
  const p2Sources = useMemo<readonly NavInputSource[]>(() => (opts.coop ? opts.bindings.p2.sources : []), [opts.coop, opts.bindings.p2.sources]);
  const p1 = usePilotPane(0, opts.panes[0], p1Sources, enabled, opts, keyboardActivatingRef);
  const p2 = usePilotPane(1, opts.panes[1], p2Sources, enabled && opts.coop, opts, keyboardActivatingRef);
  return { p1, p2 };
}
