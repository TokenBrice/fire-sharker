/**
 * Two LOGICAL cursors over one list (local 2P Flight Deck): pure reducer + `useDualCursorNav`.
 * NEVER calls `el.focus()` per cursor: `document.activeElement` is singular, so only the container is focused
 * (once) and the accessible cursor is exposed through `aria-activedescendant`.
 */
import { useCallback, useEffect, useId, useMemo, useReducer, useRef } from 'react';
import {
  KEYBOARD_PRIMARY,
  KEYBOARD_SECONDARY,
  focusedNativeControl,
  gamepadSource,
  isDir,
  isHoverMove,
  toNavRect,
  useNavInput,
  type NavHandoff,
  type NavInputHooks,
  type NavInputSource,
  type NavPointerMove,
} from './navInput';
import { resolveLinearNext, resolveSpatialNext, type NavDir, type NavRect, type SpatialCandidate } from './spatial';

export type PlayerSlot = 'p1' | 'p2';

export interface PlayerCursor {
  readonly index: number;
  readonly confirmed: boolean;
  /** Index of the confirmed card (null while choosing). */
  readonly choice: number | null;
}

export interface DualCursorState {
  readonly itemCount: number;
  readonly wrap: boolean;
  readonly p1: PlayerCursor;
  readonly p2: PlayerCursor;
}

export type DualCursorAction =
  | {
      readonly type: 'navigate';
      readonly player: PlayerSlot;
      readonly dir: NavDir;
      readonly layout?: readonly NavRect[];
    }
  | { readonly type: 'setIndex'; readonly player: PlayerSlot; readonly index: number }
  | { readonly type: 'confirm'; readonly player: PlayerSlot }
  | { readonly type: 'cancel'; readonly player: PlayerSlot }
  /** Several actions from the same frame, applied in order (P1 then P2 by convention). */
  | { readonly type: 'batch'; readonly actions: readonly DualCursorAction[] };

export interface DualCursorInit {
  readonly itemCount: number;
  readonly wrap?: boolean;
}

function withPlayer(s: DualCursorState, player: PlayerSlot, c: PlayerCursor): DualCursorState {
  return player === 'p1' ? { ...s, p1: c } : { ...s, p2: c };
}

/** P1 starts on the first card, P2 on the last. */
export function createDualCursorState(init: DualCursorInit): DualCursorState {
  const itemCount = Math.max(0, init.itemCount);
  return {
    itemCount,
    wrap: init.wrap ?? true,
    p1: { index: 0, confirmed: false, choice: null },
    p2: { index: Math.max(0, itemCount - 1), confirmed: false, choice: null },
  };
}

export function dualCursorReducer(s: DualCursorState, a: DualCursorAction): DualCursorState {
  switch (a.type) {
    case 'batch':
      return a.actions.reduce(dualCursorReducer, s);

    case 'navigate': {
      const c = s[a.player];
      if (c.confirmed || s.itemCount === 0) return s;
      let next: number | null;
      const cur = a.layout?.[c.index];
      if (a.layout && cur) {
        const cands: SpatialCandidate<number>[] = [];
        for (let i = 0; i < s.itemCount; i++) {
          const rect = a.layout[i];
          if (rect && i !== c.index) cands.push({ key: i, rect });
        }
        next = resolveSpatialNext(cur, cands, a.dir, s.wrap);
      } else {
        next = resolveLinearNext(c.index, s.itemCount, a.dir, s.wrap);
      }
      return next === null || next === c.index ? s : withPlayer(s, a.player, { ...c, index: next });
    }

    case 'setIndex': {
      const c = s[a.player];
      if (c.confirmed || a.index < 0 || a.index >= s.itemCount || c.index === a.index) return s;
      return withPlayer(s, a.player, { ...c, index: a.index });
    }

    case 'confirm': {
      const c = s[a.player];
      if (c.confirmed || c.index >= s.itemCount) return s;
      return withPlayer(s, a.player, { ...c, confirmed: true, choice: c.index });
    }

    case 'cancel': {
      const c = s[a.player];
      if (!c.confirmed) return s;
      return withPlayer(s, a.player, { ...c, confirmed: false, choice: null });
    }
  }
}

/** Which pilot's cursor is mirrored to the single native accessible focus (`aria-activedescendant`). */
export function accessibleCursorOwner(s: DualCursorState): PlayerSlot {
  return s.p1.confirmed && !s.p2.confirmed ? 'p2' : 'p1';
}

export interface DualCursorNavOptions {
  readonly itemCount: number;
  readonly enabled?: boolean;
  readonly wrap?: boolean;
  readonly p1Sources?: readonly NavInputSource[];
  readonly p2Sources?: readonly NavInputSource[];
  /**
   * Whether P1's input drives this list (default true). Toggling it never rebinds either pilot, so P2's held
   * directions and buttons survive P1 walking in and out.
   */
  readonly p1Active?: boolean;
  /** Set (with the same object) on both hooks that pass a pilot between them. */
  readonly handoff?: NavHandoff;
  /** A pilot's confirm landed on a selectable item and locked it. */
  readonly onConfirm?: (player: PlayerSlot) => void;
  readonly onCancel?: (player: PlayerSlot) => void;
  /**
   * A pilot pushed a direction with no in-list target (or while READY-locked). Lets a host hand the pilot's
   * input off to a neighbouring single-cursor zone (e.g. the Flight Deck strip). The pilot's cursor and READY
   * lock are left untouched — a locked pilot never detaches from its choice.
   */
  readonly onEdge?: (player: PlayerSlot, dir: NavDir) => void;
  /** Per-pilot tab (Q/E · U/O · LB/RB) — e.g. cycle the pilot's Doctrine Kit. */
  readonly onTab?: (player: PlayerSlot, step: -1 | 1) => void;
  /** Per-pilot secondary action (`[V]` / Gamepad Y) — e.g. P1 toggling 1P/2P mode while in the deck. */
  readonly onAlt2?: (player: PlayerSlot) => void;
  /** Any accepted keyboard / gamepad intent, before it is acted on. */
  readonly onInput?: () => void;
}

export interface DualCursorItemProps {
  ref: (el: HTMLElement | null) => void;
  id: string;
  role: 'option';
  'aria-selected': boolean;
  'data-p1-cursor': boolean;
  'data-p2-cursor': boolean;
  'data-p1-confirmed': boolean;
  'data-p2-confirmed': boolean;
  /** Moves P1's cursor only after real pointer travel (pointer modality). */
  onPointerMove: (e: NavPointerMove) => void;
}

export interface DualCursorContainerProps {
  ref: (el: HTMLElement | null) => void;
  role: 'listbox';
  tabIndex: 0;
  'aria-activedescendant': string | undefined;
}

export interface DualCursorNavResult {
  readonly state: DualCursorState;
  dispatch(action: DualCursorAction): void;
  getContainerProps(): DualCursorContainerProps;
  getItemProps(index: number): DualCursorItemProps;
}

export function useDualCursorNav(options: DualCursorNavOptions): DualCursorNavResult {
  const {
    itemCount,
    enabled = true,
    wrap = true,
    p1Sources = [KEYBOARD_PRIMARY, gamepadSource(0)],
    p2Sources = [KEYBOARD_SECONDARY, gamepadSource(1)],
    p1Active = true,
  } = options;

  const [state, dispatch] = useReducer(dualCursorReducer, undefined, () => createDualCursorState({ itemCount, wrap }));
  const baseId = useId();
  const els = useRef(new Map<number, HTMLElement>());
  /** Card rects shared by both pilots' moves in one frame. Dropped after the task and whenever a card remounts. */
  const layoutCache = useRef<NavRect[] | null>(null);
  const readLayout = (): NavRect[] => {
    if (layoutCache.current) return layoutCache.current;
    const layout: NavRect[] = [];
    for (let i = 0; i < itemCount; i++) {
      const el = els.current.get(i);
      if (el) layout.push(toNavRect(el));
    }
    layoutCache.current = layout;
    queueMicrotask(() => {
      layoutCache.current = null;
    });
    return layout;
  };
  const container = useRef<HTMLElement | null>(null);
  const optsRef = useRef(options);
  optsRef.current = options;

  // Exactly ONE native focus: the container, focused when P1 takes the list. Never per-cursor `el.focus()`.
  useEffect(() => {
    if (!enabled || !p1Active || typeof document === 'undefined') return;
    const c = container.current;
    if (c && document.activeElement !== c) c.focus({ preventScroll: true });
  }, [enabled, p1Active]);

  // Same-frame intents are queued and flushed as ONE batch (P1 first) so simultaneous confirms both land.
  const queue = useRef<DualCursorAction[]>([]);
  const flushScheduled = useRef(false);
  const flush = useCallback(() => {
    flushScheduled.current = false;
    const actions = queue.current;
    queue.current = [];
    if (actions.length === 0) return;
    const ordered = [...actions.filter((a) => 'player' in a && a.player === 'p1'), ...actions.filter((a) => !('player' in a) || a.player !== 'p1')];
    dispatch({ type: 'batch', actions: ordered });
  }, []);

  const bindings = useMemo(
    () =>
      [
        ['p1', p1Sources],
        ['p2', p2Sources],
      ] as const,
    [p1Sources, p2Sources],
  );
  const stateRef = useRef(state);
  stateRef.current = state;
  const dualHooks = useMemo<NavInputHooks<PlayerSlot>>(
    () => ({
      accepts: (_player, intent) => intent !== 'alt2' || optsRef.current.onAlt2 !== undefined,
      active: (player) => player !== 'p1' || optsRef.current.p1Active !== false,
      handoff: () => optsRef.current.handoff,
      yieldsNativeConfirm: () => {
        const control = focusedNativeControl();
        return control !== null && !container.current?.contains(control) && !control.hasAttribute('data-nav-index');
      },
    }),
    [],
  );
  useNavInput<PlayerSlot>(bindings, enabled, (player, intent) => {
    let action: DualCursorAction | null = null;
    optsRef.current.onInput?.();
    if (intent === 'alt2') {
      optsRef.current.onAlt2?.(player);
      return;
    }
    if (intent === 'tabPrev' || intent === 'tabNext') {
      optsRef.current.onTab?.(player, intent === 'tabPrev' ? -1 : 1);
      return;
    }
    if (isDir(intent)) {
      const layout = readLayout();
      action = { type: 'navigate', player, dir: intent, ...(layout.length === itemCount ? { layout } : {}) };
      const cur = stateRef.current;
      if (optsRef.current.onEdge && dualCursorReducer(cur, action) === cur) {
        optsRef.current.onEdge(player, intent);
        return;
      }
    } else if (intent === 'confirm') {
      action = { type: 'confirm', player };
      const cur = stateRef.current;
      if (dualCursorReducer(cur, action) !== cur) optsRef.current.onConfirm?.(player);
    } else if (intent === 'cancel') {
      action = { type: 'cancel', player };
      optsRef.current.onCancel?.(player);
    }
    if (!action) return;
    queue.current.push(action);
    if (!flushScheduled.current) {
      flushScheduled.current = true;
      queueMicrotask(flush);
    }
  }, dualHooks);

  const owner = accessibleCursorOwner(state);
  const itemId = useCallback((i: number) => `${baseId}-card-${i}`, [baseId]);

  const getContainerProps = useCallback(
    (): DualCursorContainerProps => ({
      ref: (el) => {
        container.current = el;
      },
      role: 'listbox',
      tabIndex: 0,
      'aria-activedescendant': state.itemCount > 0 ? itemId(state[owner].index) : undefined,
    }),
    [state, owner, itemId],
  );

  const getItemProps = useCallback(
    (index: number): DualCursorItemProps => {
      return {
        ref: (el) => {
          layoutCache.current = null;
          if (el) els.current.set(index, el);
          else els.current.delete(index);
        },
        id: itemId(index),
        role: 'option',
        'aria-selected': state[owner].index === index,
        'data-p1-cursor': state.p1.index === index,
        'data-p2-cursor': state.p2.index === index,
        'data-p1-confirmed': state.p1.confirmed && state.p1.choice === index,
        'data-p2-confirmed': state.p2.confirmed && state.p2.choice === index,
        onPointerMove: (e) => {
          if (isHoverMove(e)) dispatch({ type: 'setIndex', player: 'p1', index });
        },
      };
    },
    [state, owner, itemId],
  );

  return { state, dispatch, getContainerProps, getItemProps };
}
