/**
 * Gamepad-first spatial focus navigation (keyboard + Standard Gamepad mapping): `useFocusNav`, the single cursor
 * behind the Flight Deck strip, Pause, Debrief and Options, which owns native DOM focus; and `useModalFocusTrap`.
 *
 * v0.2 zoned navigation: items may declare a `zone`; movement searches the current zone first, then
 * follows explicit `zoneLinks`, otherwise stays put (soft `onBlocked` bump) — never a global teleport.
 * The pointer only steals the cursor after real travel (see `inputModality.ts`).
 *
 * Decision logic lives in pure helpers (`spatial.ts`, `navInput.ts`, `dualCursor.ts`). This module re-exports the
 * public surface of all three, so callers import navigation from here.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { prefersTouchLayout } from '../useTouchLayout';
import { getModality, ensureModalityListeners } from './inputModality';
import {
  DEFAULT_SOURCES,
  focusedNativeControl,
  isDir,
  isHoverMove,
  toNavRect,
  useNavInput,
  type NavHandoff,
  type NavInputHooks,
  type NavInputSource,
  type NavIntent,
  type NavPointerMove,
} from './navInput';
import {
  nearestEnabledIndex,
  resolveLinearNext,
  resolveSpatialNext,
  resolveZonedNext,
  type NavDir,
  type SpatialCandidate,
  type ZoneLinks,
  type ZonedCandidate,
} from './spatial';

export * from './spatial';
export * from './dualCursor';
export {
  DEFAULT_SOURCES,
  KEYBOARD_PRIMARY,
  KEYBOARD_SECONDARY,
  MENU_GAMEPAD_SLOTS,
  NO_INPUT,
  REPEAT_IDLE,
  REPEAT_INITIAL_MS,
  REPEAT_INTERVAL_MS,
  advanceRepeat,
  gamepadSource,
  isHoverMove,
  isLinuxXboxRawPad,
  mapKeyToIntent,
  normalizeNavGamepad,
  type NavHandoff,
  type NavInputSource,
  type NavIntent,
  type NavPointerMove,
  type RepeatState,
} from './navInput';

export interface FocusNavOptions {
  readonly itemCount: number;
  readonly enabled?: boolean;
  /**
   * Wrap at the edges. Default: `true` for legacy un-zoned screens, `false` as soon as any item declares a
   * `zone` (or `zoneLinks` is given) — zoned screens never teleport.
   */
  readonly wrap?: boolean;
  readonly initialIndex?: number;
  readonly sources?: readonly NavInputSource[];
  /**
   * Another zone owns this cursor for now: input stays bound (so held keys and pads keep their state) but no
   * intent fires and native focus is left alone.
   */
  readonly suspended?: boolean;
  /** Set (with the same object) on both hooks that pass a pilot between them. */
  readonly handoff?: NavHandoff;
  /** Move native focus to the cursor item (default true). */
  readonly manageFocus?: boolean;
  /** Stable identity per item, so zone memory follows an item when the list is reshaped. */
  readonly itemKeys?: readonly string[] | undefined;
  /** Zone graph: `zoneLinks[fromZone][dir] = toZone`. Missing link = stay put + `onBlocked`. */
  readonly zoneLinks?: ZoneLinks | undefined;
  /**
   * Keyboard `Escape` never maps to `cancel` (it stays owned by the platform `InputPoller` pause toggle, so a
   * Pause overlay never double-toggles). `X` / gamepad `B` still cancel.
   */
  readonly ignoreEscapeCancel?: boolean;
  /** Fire `onCancel` on the button/key RELEASE (not press), so a held B/X can never leak into combat. */
  readonly cancelOnRelease?: boolean;
  readonly onConfirm?: (index: number) => void;
  readonly onCancel?: () => void;
  readonly onTab?: (step: -1 | 1) => void;
  /** Gamepad Y / keyboard V. */
  readonly onAlt2?: () => void;
  /**
   * 4-way directional override for the focused item: return `true` to consume the move (e.g. deterministic
   * grid navigation) instead of DOM-spatial / linear resolution.
   */
  readonly onDirection?: (index: number, dir: NavDir) => boolean;
  /**
   * Left/Right on the focused item: return `true` to consume the press as a value adjustment (settings rows,
   * steppers) instead of moving the cursor.
   */
  readonly onAdjust?: (index: number, dir: -1 | 1) => boolean;
  /** A directional move found no target (zone edge without link): play a soft `ui_error`. */
  readonly onBlocked?: (dir: NavDir) => void;
  readonly onFocusChange?: (index: number) => void;
  /** Any accepted keyboard / gamepad intent, before it is acted on. */
  readonly onInput?: () => void;
}

export interface FocusNavItemOptions {
  readonly disabled?: boolean;
  /** Spatial-nav zone (default `''`). */
  readonly zone?: string;
}

export interface FocusNavItemProps {
  ref: (el: HTMLElement | null) => void;
  tabIndex: number;
  'data-nav-index': number;
  'data-focused': boolean;
  'data-nav-zone'?: string;
  'aria-disabled'?: boolean;
  /** Pointer focus only after real travel in pointer modality (a resting cursor never steals focus). */
  onPointerMove: (e: NavPointerMove) => void;
  onFocus: () => void;
}

export interface FocusNavResult {
  readonly focusedIndex: number;
  setFocusedIndex(index: number): void;
  /** Clear remembered last-focused index for one zone (or all zones when omitted). */
  resetZoneMemory(zone?: string): void;
  getItemProps(index: number, opts?: FocusNavItemOptions): FocusNavItemProps;
}

/** Pure intent filter used by `useFocusNav` (exported for tests). */
export function focusNavAccepts(
  o: Pick<FocusNavOptions, 'ignoreEscapeCancel' | 'onAlt2'>,
  intent: NavIntent,
  key: string | null,
): boolean {
  switch (intent) {
    case 'cancel':
      return !(o.ignoreEscapeCancel === true && key !== null && key.toLowerCase() === 'escape');
    case 'alt2':
      return o.onAlt2 !== undefined;
    default:
      return true;
  }
}

export function useFocusNav(options: FocusNavOptions): FocusNavResult {
  const { itemCount, enabled = true, suspended = false, initialIndex = 0, sources = DEFAULT_SOURCES, manageFocus = true } = options;
  const [focusedIndex, setFocused] = useState(() => Math.min(Math.max(0, initialIndex), Math.max(0, itemCount - 1)));
  const indexRef = useRef(focusedIndex);
  indexRef.current = focusedIndex;
  const els = useRef(new Map<number, HTMLElement>());
  const disabled = useRef(new Map<number, boolean>());
  const zones = useRef(new Map<number, string>());
  const lastByZone = useRef(new Map<string, { readonly index: number; readonly key: string | undefined }>());
  const optsRef = useRef(options);
  optsRef.current = options;

  useEffect(() => ensureModalityListeners(), []);

  const setFocusedIndex = useCallback(
    (i: number) => {
      if (i < 0 || i >= itemCount || disabled.current.get(i)) return;
      lastByZone.current.set(zones.current.get(i) ?? '', { index: i, key: optsRef.current.itemKeys?.[i] });
      if (i !== indexRef.current) {
        indexRef.current = i;
        setFocused(i);
        optsRef.current.onFocusChange?.(i);
      }
    },
    [itemCount],
  );

  const resetZoneMemory = useCallback((zone?: string) => {
    if (zone === undefined) lastByZone.current.clear();
    else lastByZone.current.delete(zone);
  }, []);

  const rememberedByZone = (): Map<string, number> => {
    const keys = optsRef.current.itemKeys;
    const out = new Map<string, number>();
    for (const [zone, last] of lastByZone.current) {
      const i = keys && last.key !== undefined ? keys.indexOf(last.key) : last.index;
      if (i >= 0) out.set(zone, i);
    }
    return out;
  };

  // Clamp if the list shrinks (read `indexRef.current` so a parent `useLayoutEffect` redirect isn't clobbered).
  useEffect(() => {
    if (itemCount <= 0 || indexRef.current < itemCount) return;
    const next = nearestEnabledIndex(itemCount - 1, itemCount, (i) => disabled.current.get(i) === true);
    if (next !== null) setFocusedIndex(next);
    else {
      // Nothing is enabled: stay in range so the cursor recovers once an item is.
      indexRef.current = itemCount - 1;
      setFocused(itemCount - 1);
    }
  }, [itemCount, focusedIndex, setFocusedIndex]);

  // The single cursor is the only owner of native focus. Scroll minimally (no centre-jumping).
  const ownsFocus = enabled && !suspended && manageFocus;
  const ownsFocusRef = useRef(ownsFocus);
  ownsFocusRef.current = ownsFocus;
  /** The node this hook last focused, so a replacement at the same index is focused too. */
  const lastFocus = useRef<{ readonly index: number; readonly el: HTMLElement } | null>(null);
  const focusElement = useCallback((index: number, el: HTMLElement) => {
    lastFocus.current = { index, el };
    if (document.activeElement !== el) el.focus({ preventScroll: true });
    // Preserve the reader's scroll position when a touch menu opens or its cards expand.
    if (prefersTouchLayout() && getModality() === 'pointer') return;
    if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, []);
  useEffect(() => {
    if (!ownsFocus) {
      lastFocus.current = null;
      return;
    }
    const el = els.current.get(focusedIndex);
    if (el) focusElement(focusedIndex, el);
  }, [ownsFocus, focusedIndex, focusElement]);
  const adoptReplacement = useCallback(
    (index: number, el: HTMLElement) => {
      const last = lastFocus.current;
      if (!ownsFocusRef.current || last === null || last.index !== index || indexRef.current !== index || last.el === el) return;
      // Only recover focus the old node dropped, or that sits on a sibling item. Never take it from elsewhere.
      const active = document.activeElement;
      const lost = active === null || active === document.body || active === last.el || !active.isConnected;
      if (lost || [...els.current.values()].some((item) => item === active)) focusElement(index, el);
      else lastFocus.current = { index, el };
    },
    [focusElement],
  );

  const bindings = useMemo(() => [['menu', sources] as const], [sources]);
  const hooks = useMemo<NavInputHooks<'menu'>>(
    () => ({
      accepts: (_owner, intent, key) => focusNavAccepts(optsRef.current, intent, key),
      onRelease: (_owner, intent) => {
        if (intent === 'cancel' && optsRef.current.cancelOnRelease === true) optsRef.current.onCancel?.();
      },
      active: () => optsRef.current.suspended !== true,
      handoff: () => optsRef.current.handoff,
      yieldsNativeConfirm: () => {
        const control = focusedNativeControl();
        if (!control) return false;
        for (const el of els.current.values()) if (el.contains(control)) return false;
        return true;
      },
    }),
    [],
  );
  useNavInput(
    bindings,
    enabled,
    (_owner, intent) => {
      const o = optsRef.current;
      const cur = indexRef.current;
      o.onInput?.();
      if (isDir(intent)) {
        if (o.onDirection?.(cur, intent) === true) return;
        if ((intent === 'left' || intent === 'right') && o.onAdjust?.(cur, intent === 'left' ? -1 : 1) === true) return;
        const curEl = els.current.get(cur);
        const zoneOf = (i: number): string => zones.current.get(i) ?? '';
        let usesZones = o.zoneLinks !== undefined;
        if (!usesZones) for (const [i] of els.current) if (zoneOf(i) !== '') usesZones = true;
        let next: number | null = null;
        if (curEl && usesZones) {
          const cands: ZonedCandidate<number>[] = [];
          for (const [i, el] of els.current) {
            if (i >= itemCount || i === cur) continue;
            cands.push({ key: i, rect: toNavRect(el), zone: zoneOf(i), disabled: disabled.current.get(i) === true });
          }
          next = resolveZonedNext({
            current: cur,
            currentRect: toNavRect(curEl),
            currentZone: zoneOf(cur),
            candidates: cands,
            dir: intent,
            zoneLinks: o.zoneLinks,
            lastByZone: rememberedByZone(),
            wrap: o.wrap ?? false,
          }).next;
        } else if (curEl) {
          const cands: SpatialCandidate<number>[] = [];
          for (const [i, el] of els.current) {
            if (i >= itemCount || i === cur) continue;
            cands.push({ key: i, rect: toNavRect(el), disabled: disabled.current.get(i) === true });
          }
          next = resolveSpatialNext(toNavRect(curEl), cands, intent, o.wrap ?? true);
        } else {
          next = resolveLinearNext(cur, itemCount, intent, o.wrap ?? !usesZones, (i) => disabled.current.get(i) === true);
        }
        if (next !== null) setFocusedIndex(next);
        else o.onBlocked?.(intent);
        return;
      }
      switch (intent) {
        case 'confirm':
          if (!disabled.current.get(cur)) o.onConfirm?.(cur);
          else {
            // Same feedback as a click: a `NavButton` answers with its `onDisabledActivate`.
            const el = els.current.get(cur);
            if (el instanceof HTMLButtonElement && el.getAttribute('aria-disabled') === 'true') el.click();
          }
          return;
        case 'cancel':
          if (o.cancelOnRelease !== true) o.onCancel?.();
          return;
        case 'tabPrev':
        case 'tabNext':
          o.onTab?.(intent === 'tabPrev' ? -1 : 1);
          return;
        case 'alt2':
          o.onAlt2?.();
          return;
      }
    },
    hooks,
  );

  const getItemProps = useCallback(
    (index: number, opts?: FocusNavItemOptions): FocusNavItemProps => {
      const isDisabled = opts?.disabled === true;
      const zone = opts?.zone ?? '';
      disabled.current.set(index, isDisabled);
      zones.current.set(index, zone);
      const props: FocusNavItemProps = {
        ref: (el) => {
          if (el) {
            els.current.set(index, el);
            disabled.current.set(index, isDisabled);
            zones.current.set(index, zone);
            adoptReplacement(index, el);
          } else {
            els.current.delete(index);
            disabled.current.delete(index);
            zones.current.delete(index);
          }
        },
        tabIndex: index === focusedIndex ? 0 : -1,
        'data-nav-index': index,
        'data-focused': index === focusedIndex,
        onPointerMove: (e) => {
          if (isHoverMove(e)) setFocusedIndex(index);
        },
        onFocus: () => setFocusedIndex(index),
      };
      if (zone !== '') props['data-nav-zone'] = zone;
      if (isDisabled) props['aria-disabled'] = true;
      return props;
    },
    [focusedIndex, setFocusedIndex, adoptReplacement],
  );

  return { focusedIndex, setFocusedIndex, resetZoneMemory, getItemProps };
}

// ─────────────────────────────────────────────────────────────────────────────
// Modal dialog Tab / Shift+Tab focus trap + focus restoration on close
// ─────────────────────────────────────────────────────────────────────────────

const MODAL_FOCUSABLE_SELECTOR = [
  '[data-nav-index]',
  'button:not([disabled]):not([tabindex="-1"])',
  'a[href]:not([tabindex="-1"])',
  'input:not([disabled]):not([tabindex="-1"])',
  'select:not([disabled]):not([tabindex="-1"])',
  'textarea:not([disabled]):not([tabindex="-1"])',
  'summary:not([tabindex="-1"])',
  '[tabindex="0"]',
].join(', ');

function collectModalFocusables(root: HTMLElement): HTMLElement[] {
  const seen = new Set<HTMLElement>();
  const out: HTMLElement[] = [];
  for (const node of root.querySelectorAll<HTMLElement>(MODAL_FOCUSABLE_SELECTOR)) {
    if (seen.has(node)) continue;
    if (node.hasAttribute('disabled') || node.getAttribute('aria-disabled') === 'true') continue;
    if (node.closest('[hidden], [aria-hidden="true"]')) continue;
    seen.add(node);
    out.push(node);
  }
  return out;
}

/**
 * Trap `Tab` / `Shift+Tab` inside an active modal dialog container so keyboard Tab navigation
 * never escapes to background controls (`CombatFrame`, launcher, etc.), and restore focus to
 * the element that triggered the dialog when it closes.
 */
export function useModalFocusTrap(containerRef: RefObject<HTMLElement | null>, enabled = true): void {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || typeof document === 'undefined') return;
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevFocus = active && !(containerRef.current?.contains(active) ?? false) ? active : null;

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const root = containerRef.current;
      if (!root) return;
      // Native Tab focus is synchronous. The virtual cursor can belong to another
      // pilot or still reflect the previous card until React commits the focus update.
      const button = document.activeElement;
      if ((e.key === 'Enter' || e.key === ' ') && button instanceof HTMLButtonElement &&
          root.contains(button) && button.matches('[data-confirm-focused]')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) button.click();
        return;
      }
      if (e.key !== 'Tab') return;
      e.preventDefault();
      const focusables = collectModalFocusables(root);
      if (focusables.length === 0) {
        if (!root.contains(document.activeElement) && typeof root.focus === 'function') {
          root.focus({ preventScroll: true });
        }
        return;
      }
      const cur = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const idx = cur ? focusables.indexOf(cur) : -1;
      const nextIdx = e.shiftKey
        ? idx <= 0
          ? focusables.length - 1
          : idx - 1
        : idx < 0 || idx >= focusables.length - 1
          ? 0
          : idx + 1;
      focusables[nextIdx]?.focus({ preventScroll: true });
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      if (prevFocus && prevFocus.isConnected && typeof prevFocus.focus === 'function') {
        prevFocus.focus({ preventScroll: true });
      }
    };
  }, [containerRef, enabled]);
}
