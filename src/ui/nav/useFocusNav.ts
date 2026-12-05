/**
 * Gamepad-first spatial focus navigation (keyboard + Standard Gamepad mapping).
 *
 * Two modes:
 *  - `useFocusNav`            — single cursor (Hangar, Pause, Debrief, WeaponSelect). Owns native DOM focus.
 *  - `useDualCursorNav`       — two LOGICAL cursors (Retrofit picker, local 2P). NEVER calls `el.focus()` per
 *                               cursor: `document.activeElement` is singular, so only the container is focused
 *                               (once) and the accessible cursor is exposed through `aria-activedescendant`.
 *
 * All decision logic lives in pure, DOM-free helpers (`resolveSpatialNext`, `advanceRepeat`, `mapKeyToIntent`,
 * `dualCursorReducer`) so it is fully unit-testable.
 */
import { useCallback, useEffect, useId, useMemo, useReducer, useRef, useState } from 'react';

// ─────────────────────────────────────────────────────────────────────────────
// Types & constants
// ─────────────────────────────────────────────────────────────────────────────

export type NavDir = 'up' | 'down' | 'left' | 'right';
export type NavIntent = NavDir | 'confirm' | 'cancel' | 'tabPrev' | 'tabNext';
export type PlayerSlot = 'p1' | 'p2';

export interface NavRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface SpatialCandidate<K = number> {
  readonly key: K;
  readonly rect: NavRect;
  readonly disabled?: boolean;
}

/**
 * Input sources. Keyboard `primary` = arrows/WASD, Enter/Space/Z, Escape/X, Q/E.
 * Keyboard `secondary` (shared-keyboard P2) = I/J/K/L, N confirm, M cancel, U/O tabs.
 * Gamepad = Standard mapping: A(0) confirm, B(1) cancel, LB(4)/RB(5) tabs, D-pad 12–15 + left stick.
 */
export type NavInputSource =
  | { readonly kind: 'keyboard'; readonly layout: 'primary' | 'secondary' }
  | { readonly kind: 'gamepad'; readonly index: number };

export const KEYBOARD_PRIMARY: NavInputSource = { kind: 'keyboard', layout: 'primary' };
export const KEYBOARD_SECONDARY: NavInputSource = { kind: 'keyboard', layout: 'secondary' };
export const gamepadSource = (index: number): NavInputSource => ({ kind: 'gamepad', index });

export const REPEAT_INITIAL_MS = 320;
export const REPEAT_INTERVAL_MS = 90;
/** Cross-axis weight in the spatial score `primaryAxisDist + 2.5 * crossAxisDist`. */
export const CROSS_AXIS_WEIGHT = 2.5;
/** Half-angle of the search cone (±60°). */
export const CONE_HALF_ANGLE_DEG = 60;
const CONE_TAN = Math.tan((CONE_HALF_ANGLE_DEG * Math.PI) / 180);
const EPS = 0.5;
const STICK_DEADZONE = 0.5;

// ─────────────────────────────────────────────────────────────────────────────
// Pure helpers
// ─────────────────────────────────────────────────────────────────────────────

const centerOf = (r: NavRect): readonly [number, number] => [r.x + r.w / 2, r.y + r.h / 2];

/** Signed primary-axis distance and absolute cross-axis distance from `from` to `to` for `dir`. */
function axisDistances(from: NavRect, to: NavRect, dir: NavDir): readonly [number, number] {
  const [fx, fy] = centerOf(from);
  const [tx, ty] = centerOf(to);
  switch (dir) {
    case 'right':
      return [tx - fx, Math.abs(ty - fy)];
    case 'left':
      return [fx - tx, Math.abs(ty - fy)];
    case 'down':
      return [ty - fy, Math.abs(tx - fx)];
    case 'up':
      return [fy - ty, Math.abs(tx - fx)];
  }
}

/**
 * Pick the best candidate in `dir` from `currentRect`.
 * - Only enabled candidates whose centre is ahead within a ±60° cone qualify; score = primary + 2.5·cross.
 * - With `wrap`, if nothing qualifies, wrap to the candidate furthest *behind* (opposite edge), preferring the
 *   same row/column (score = distance from the far edge + 2.5·cross). Candidates not behind never wrap-match,
 *   so e.g. pressing right in a single vertical column stays put.
 * - The candidate whose centre coincides with `currentRect` is treated as self and skipped.
 * Returns the winning candidate's key, or `null`.
 */
export function resolveSpatialNext<K>(
  currentRect: NavRect,
  candidates: readonly SpatialCandidate<K>[],
  dir: NavDir,
  wrap: boolean,
): K | null {
  let best: K | null = null;
  let bestScore = Infinity;
  const behind: { key: K; primary: number; cross: number }[] = [];

  for (const c of candidates) {
    if (c.disabled) continue;
    const [primary, cross] = axisDistances(currentRect, c.rect, dir);
    if (Math.abs(primary) < EPS && cross < EPS) continue; // self
    if (primary > EPS) {
      if (cross > primary * CONE_TAN + EPS) continue; // outside ±60° cone
      const score = primary + CROSS_AXIS_WEIGHT * cross;
      if (score < bestScore) {
        bestScore = score;
        best = c.key;
      }
    } else if (primary < -EPS) {
      behind.push({ key: c.key, primary, cross });
    }
  }
  if (best !== null || !wrap || behind.length === 0) return best;

  // Wrap: the far edge is the most negative primary (furthest behind).
  let farEdge = 0;
  for (const b of behind) farEdge = Math.min(farEdge, b.primary);
  for (const b of behind) {
    const score = b.primary - farEdge + CROSS_AXIS_WEIGHT * b.cross;
    if (score < bestScore) {
      bestScore = score;
      best = b.key;
    }
  }
  return best;
}

/** Linear fallback (no layout known): left/up = previous, right/down = next, skipping disabled. */
export function resolveLinearNext(
  index: number,
  count: number,
  dir: NavDir,
  wrap: boolean,
  isDisabled: (i: number) => boolean = () => false,
): number | null {
  if (count <= 0) return null;
  const step = dir === 'left' || dir === 'up' ? -1 : 1;
  let i = index;
  for (let n = 0; n < count; n++) {
    i += step;
    if (i < 0 || i >= count) {
      if (!wrap) return null;
      i = (i + count) % count;
    }
    if (i === index) return null;
    if (!isDisabled(i)) return i;
  }
  return null;
}

export interface RepeatState {
  readonly dir: NavDir | null;
  readonly nextAt: number;
}
export const REPEAT_IDLE: RepeatState = { dir: null, nextAt: 0 };

/** Directional auto-repeat: fire on press, then after 320 ms, then every 90 ms while held. */
export function advanceRepeat(
  state: RepeatState,
  held: NavDir | null,
  nowMs: number,
): { state: RepeatState; fire: NavDir | null } {
  if (held === null) return { state: REPEAT_IDLE, fire: null };
  if (held !== state.dir) return { state: { dir: held, nextAt: nowMs + REPEAT_INITIAL_MS }, fire: held };
  if (nowMs >= state.nextAt) {
    // Catch up without bursting if a frame stalled.
    const nextAt = Math.max(state.nextAt + REPEAT_INTERVAL_MS, nowMs + 1);
    return { state: { dir: held, nextAt }, fire: held };
  }
  return { state, fire: null };
}

const PRIMARY_KEYS: Readonly<Record<string, NavIntent>> = {
  arrowup: 'up',
  arrowdown: 'down',
  arrowleft: 'left',
  arrowright: 'right',
  w: 'up',
  s: 'down',
  a: 'left',
  d: 'right',
  enter: 'confirm',
  ' ': 'confirm',
  z: 'confirm',
  escape: 'cancel',
  x: 'cancel',
  q: 'tabPrev',
  e: 'tabNext',
};
const SECONDARY_KEYS: Readonly<Record<string, NavIntent>> = {
  i: 'up',
  k: 'down',
  j: 'left',
  l: 'right',
  n: 'confirm',
  m: 'cancel',
  u: 'tabPrev',
  o: 'tabNext',
};

/** Map a `KeyboardEvent.key` to an intent for the given keyboard layout. */
export function mapKeyToIntent(key: string, layout: 'primary' | 'secondary' = 'primary'): NavIntent | null {
  const table = layout === 'primary' ? PRIMARY_KEYS : SECONDARY_KEYS;
  return table[key.toLowerCase()] ?? null;
}

/** Standard-mapping gamepad buttons → intent (edge-triggered by the caller). */
export const GAMEPAD_BUTTON_INTENTS: readonly (readonly [number, NavIntent])[] = [
  [0, 'confirm'], // A
  [1, 'cancel'], // B
  [4, 'tabPrev'], // LB
  [5, 'tabNext'], // RB
];

const isDir = (i: NavIntent): i is NavDir => i === 'up' || i === 'down' || i === 'left' || i === 'right';

// ─────────────────────────────────────────────────────────────────────────────
// Dual virtual-cursor reducer (pure)
// ─────────────────────────────────────────────────────────────────────────────

export interface PlayerCursor {
  readonly index: number;
  readonly confirmed: boolean;
  /** Index of the confirmed card (null while choosing). */
  readonly choice: number | null;
  /** Pilot is downed / SittingOut: input ignored, auto-confirmed on every (re)roll. */
  readonly sittingOut: boolean;
  readonly autoConfirmed: boolean;
}

export interface DualCursorState {
  readonly itemCount: number;
  readonly disabled: readonly boolean[];
  /** When true, a card confirmed by one pilot cannot be confirmed by the other. */
  readonly exclusive: boolean;
  readonly wrap: boolean;
  /** Bumped on every reset/reroll so consumers can key animations. */
  readonly generation: number;
  readonly p1: PlayerCursor;
  readonly p2: PlayerCursor;
}

export type DualCursorAction =
  | { readonly type: 'navigate'; readonly player: PlayerSlot; readonly dir: NavDir; readonly layout?: readonly NavRect[] }
  | { readonly type: 'setIndex'; readonly player: PlayerSlot; readonly index: number }
  | { readonly type: 'confirm'; readonly player: PlayerSlot }
  | { readonly type: 'cancel'; readonly player: PlayerSlot }
  | { readonly type: 'setSittingOut'; readonly player: PlayerSlot; readonly sittingOut: boolean }
  | {
      readonly type: 'reset';
      readonly itemCount?: number;
      readonly disabled?: readonly boolean[];
    }
  /** Several actions from the same frame, applied in order (P1 then P2 by convention). */
  | { readonly type: 'batch'; readonly actions: readonly DualCursorAction[] };

export interface DualCursorInit {
  readonly itemCount: number;
  readonly disabled?: readonly boolean[];
  readonly exclusive?: boolean;
  readonly wrap?: boolean;
  readonly p1SittingOut?: boolean;
  readonly p2SittingOut?: boolean;
}

const other = (p: PlayerSlot): PlayerSlot => (p === 'p1' ? 'p2' : 'p1');

function isItemDisabled(s: Pick<DualCursorState, 'itemCount' | 'disabled'>, i: number): boolean {
  return i < 0 || i >= s.itemCount || s.disabled[i] === true;
}

function firstEnabled(s: Pick<DualCursorState, 'itemCount' | 'disabled'>, fromEnd: boolean): number {
  for (let n = 0; n < s.itemCount; n++) {
    const i = fromEnd ? s.itemCount - 1 - n : n;
    if (!isItemDisabled(s, i)) return i;
  }
  return 0;
}

function isTakenBy(s: DualCursorState, player: PlayerSlot, index: number): boolean {
  const c = s[player];
  return c.confirmed && c.choice === index;
}

function canConfirm(s: DualCursorState, player: PlayerSlot, index: number): boolean {
  if (isItemDisabled(s, index)) return false;
  return !(s.exclusive && isTakenBy(s, other(player), index));
}

function withPlayer(s: DualCursorState, player: PlayerSlot, c: PlayerCursor): DualCursorState {
  return player === 'p1' ? { ...s, p1: c } : { ...s, p2: c };
}

/** Auto-confirm a SittingOut pilot on its current card (or the next confirmable one). */
function applyAutoConfirm(s: DualCursorState, player: PlayerSlot): DualCursorState {
  const c = s[player];
  if (!c.sittingOut) return s;
  let pick: number | null = null;
  for (let n = 0; n < s.itemCount; n++) {
    const i = (c.index + n) % s.itemCount;
    if (canConfirm(s, player, i)) {
      pick = i;
      break;
    }
  }
  return withPlayer(s, player, {
    ...c,
    index: pick ?? c.index,
    confirmed: true,
    choice: pick,
    autoConfirmed: true,
  });
}

function freshCursor(index: number, sittingOut: boolean): PlayerCursor {
  return { index, confirmed: false, choice: null, sittingOut, autoConfirmed: false };
}

export function createDualCursorState(init: DualCursorInit): DualCursorState {
  const base = { itemCount: Math.max(0, init.itemCount), disabled: init.disabled ?? [] };
  let s: DualCursorState = {
    ...base,
    exclusive: init.exclusive ?? false,
    wrap: init.wrap ?? true,
    generation: 0,
    p1: freshCursor(firstEnabled(base, false), init.p1SittingOut ?? false),
    p2: freshCursor(firstEnabled(base, true), init.p2SittingOut ?? false),
  };
  s = applyAutoConfirm(s, 'p1');
  s = applyAutoConfirm(s, 'p2');
  return s;
}

export function dualCursorReducer(s: DualCursorState, a: DualCursorAction): DualCursorState {
  switch (a.type) {
    case 'batch':
      return a.actions.reduce(dualCursorReducer, s);

    case 'navigate': {
      const c = s[a.player];
      if (c.confirmed || c.sittingOut || s.itemCount === 0) return s;
      let next: number | null;
      const cur = a.layout?.[c.index];
      if (a.layout && cur) {
        const cands: SpatialCandidate<number>[] = [];
        for (let i = 0; i < s.itemCount; i++) {
          const rect = a.layout[i];
          if (rect) cands.push({ key: i, rect, disabled: isItemDisabled(s, i) || i === c.index });
        }
        next = resolveSpatialNext(cur, cands, a.dir, s.wrap);
      } else {
        next = resolveLinearNext(c.index, s.itemCount, a.dir, s.wrap, (i) => isItemDisabled(s, i));
      }
      return next === null || next === c.index ? s : withPlayer(s, a.player, { ...c, index: next });
    }

    case 'setIndex': {
      const c = s[a.player];
      if (c.confirmed || c.sittingOut || isItemDisabled(s, a.index) || c.index === a.index) return s;
      return withPlayer(s, a.player, { ...c, index: a.index });
    }

    case 'confirm': {
      const c = s[a.player];
      if (c.confirmed || c.sittingOut || !canConfirm(s, a.player, c.index)) return s;
      return withPlayer(s, a.player, { ...c, confirmed: true, choice: c.index, autoConfirmed: false });
    }

    case 'cancel': {
      const c = s[a.player];
      if (!c.confirmed || c.sittingOut) return s;
      return withPlayer(s, a.player, { ...c, confirmed: false, choice: null });
    }

    case 'setSittingOut': {
      const c = s[a.player];
      if (c.sittingOut === a.sittingOut) return s;
      if (a.sittingOut) return applyAutoConfirm(withPlayer(s, a.player, { ...c, sittingOut: true }), a.player);
      return withPlayer(s, a.player, freshCursor(c.index, false));
    }

    case 'reset': {
      const base = {
        itemCount: Math.max(0, a.itemCount ?? s.itemCount),
        disabled: a.disabled ?? (a.itemCount === undefined ? s.disabled : []),
      };
      let next: DualCursorState = {
        ...s,
        ...base,
        generation: s.generation + 1,
        p1: freshCursor(firstEnabled(base, false), s.p1.sittingOut),
        p2: freshCursor(firstEnabled(base, true), s.p2.sittingOut),
      };
      next = applyAutoConfirm(next, 'p1');
      next = applyAutoConfirm(next, 'p2');
      return next;
    }
  }
}

export function isDualCursorComplete(s: DualCursorState): boolean {
  return s.p1.confirmed && s.p2.confirmed;
}

/** Which pilot's cursor is mirrored to the single native accessible focus (`aria-activedescendant`). */
export function accessibleCursorOwner(s: DualCursorState): PlayerSlot {
  if (!s.p1.confirmed && !s.p1.sittingOut) return 'p1';
  if (!s.p2.confirmed && !s.p2.sittingOut) return 'p2';
  return 'p1';
}

// ─────────────────────────────────────────────────────────────────────────────
// Input pump (keyboard + gamepad → intents per source), shared by both hooks
// ─────────────────────────────────────────────────────────────────────────────

const sourceKey = (s: NavInputSource): string => (s.kind === 'keyboard' ? `kb:${s.layout}` : `gp:${s.index}`);

function isEditableTarget(t: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(t instanceof HTMLElement)) return false;
  return t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT';
}

function readGamepad(index: number): { dir: NavDir | null; pressed: (b: number) => boolean } | null {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return null;
  const pad = navigator.getGamepads()[index];
  if (!pad || !pad.connected) return null;
  const pressed = (b: number): boolean => pad.buttons[b]?.pressed === true;
  const ax = pad.axes[0] ?? 0;
  const ay = pad.axes[1] ?? 0;
  let dir: NavDir | null = null;
  if (pressed(12)) dir = 'up';
  else if (pressed(13)) dir = 'down';
  else if (pressed(14)) dir = 'left';
  else if (pressed(15)) dir = 'right';
  else if (Math.abs(ax) >= STICK_DEADZONE || Math.abs(ay) >= STICK_DEADZONE) {
    dir = Math.abs(ax) > Math.abs(ay) ? (ax > 0 ? 'right' : 'left') : ay > 0 ? 'down' : 'up';
  }
  return { dir, pressed };
}

/**
 * Buttons (from `GAMEPAD_BUTTON_INTENTS`) currently held on gamepad `index`. Used to seed
 * the edge detector so a button already held when a menu opens (e.g. Fire/A held through
 * a Retrofit crate) never registers as a fresh press — it must be released first.
 */
export function heldGamepadNavButtons(index: number): Set<number> {
  const held = new Set<number>();
  const pad = readGamepad(index);
  if (!pad) return held;
  for (const [btn] of GAMEPAD_BUTTON_INTENTS) if (pad.pressed(btn)) held.add(btn);
  return held;
}

/**
 * Subscribe `bindings` (each a list of sources → an owner tag) to keyboard + gamepad input.
 * `onIntent(owner, intent)` fires for edge-triggered buttons and auto-repeated directions.
 */
function useNavInput<O extends string>(
  bindings: readonly (readonly [O, readonly NavInputSource[]])[],
  enabled: boolean,
  onIntent: (owner: O, intent: NavIntent) => void,
): void {
  const onIntentRef = useRef(onIntent);
  onIntentRef.current = onIntent;
  const bindingsKey = bindings.map(([o, srcs]) => `${o}=${srcs.map(sourceKey).join('+')}`).join('|');

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const owners = new Map<string, O>();
    for (const [owner, srcs] of bindings) for (const s of srcs) if (!owners.has(sourceKey(s))) owners.set(sourceKey(s), owner);

    const heldKeys = new Map<string, NavDir[]>(); // per keyboard layout: press-order stack
    const repeat = new Map<string, RepeatState>();
    // Seed from the buttons held right now (mount / enabled false→true): only a release
    // followed by a new press counts as an edge. A pad first seen later (connect or
    // reconnect) is seeded the same way in `frame` before any edge is evaluated.
    const padPrev = new Map<string, Set<number>>();
    for (const key of owners.keys()) {
      if (key.startsWith('gp:') && readGamepad(Number(key.slice(3)))) padPrev.set(key, heldGamepadNavButtons(Number(key.slice(3))));
    }
    const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

    const pumpDir = (key: string, held: NavDir | null, t: number): void => {
      const owner = owners.get(key);
      if (owner === undefined) return;
      const r = advanceRepeat(repeat.get(key) ?? REPEAT_IDLE, held, t);
      repeat.set(key, r.state);
      if (r.fire) onIntentRef.current(owner, r.fire);
    };

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.altKey || e.ctrlKey || e.metaKey || isEditableTarget(e.target)) return;
      for (const layout of ['primary', 'secondary'] as const) {
        const key = `kb:${layout}`;
        const owner = owners.get(key);
        if (owner === undefined) continue;
        const intent = mapKeyToIntent(e.key, layout);
        if (!intent) continue;
        e.preventDefault();
        if (e.repeat) return; // we run our own repeat timing
        if (isDir(intent)) {
          const stack = (heldKeys.get(key) ?? []).filter((d) => d !== intent);
          stack.push(intent);
          heldKeys.set(key, stack);
          pumpDir(key, intent, now());
        } else {
          onIntentRef.current(owner, intent);
        }
        return;
      }
    };
    const onKeyUp = (e: KeyboardEvent): void => {
      for (const layout of ['primary', 'secondary'] as const) {
        const intent = mapKeyToIntent(e.key, layout);
        if (!intent || !isDir(intent)) continue;
        const key = `kb:${layout}`;
        const stack = (heldKeys.get(key) ?? []).filter((d) => d !== intent);
        heldKeys.set(key, stack);
        if (stack.length === 0) repeat.set(key, REPEAT_IDLE);
      }
    };
    const onBlur = (): void => {
      heldKeys.clear();
      repeat.clear();
    };

    let raf = 0;
    const frame = (): void => {
      const t = now();
      for (const [key, stack] of heldKeys) if (stack.length > 0) pumpDir(key, stack[stack.length - 1] ?? null, t);
      for (const [key, owner] of owners) {
        if (!key.startsWith('gp:')) continue;
        const pad = readGamepad(Number(key.slice(3)));
        if (!pad) {
          repeat.set(key, REPEAT_IDLE);
          padPrev.delete(key);
          continue;
        }
        pumpDir(key, pad.dir, t);
        const prev = padPrev.get(key);
        const cur = new Set<number>();
        for (const [btn, intent] of GAMEPAD_BUTTON_INTENTS) {
          if (!pad.pressed(btn)) continue;
          cur.add(btn);
          // `prev === undefined` → first sighting of this pad: baseline only, no edges.
          if (prev && !prev.has(btn)) onIntentRef.current(owner, intent);
        }
        padPrev.set(key, cur);
      }
      raf = requestAnimationFrame(frame);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    raf = requestAnimationFrame(frame);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- bindingsKey captures `bindings` structurally
  }, [enabled, bindingsKey]);
}

const toNavRect = (el: Element): NavRect => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
};

// ─────────────────────────────────────────────────────────────────────────────
// Single-cursor hook
// ─────────────────────────────────────────────────────────────────────────────

export interface FocusNavOptions {
  readonly itemCount: number;
  readonly enabled?: boolean;
  readonly wrap?: boolean;
  readonly initialIndex?: number;
  readonly sources?: readonly NavInputSource[];
  /** Move native focus to the cursor item (default true). */
  readonly manageFocus?: boolean;
  readonly onConfirm?: (index: number) => void;
  readonly onCancel?: () => void;
  readonly onTab?: (step: -1 | 1) => void;
  readonly onFocusChange?: (index: number) => void;
}

export interface FocusNavItemProps {
  ref: (el: HTMLElement | null) => void;
  tabIndex: number;
  'data-nav-index': number;
  'data-focused': boolean;
  'aria-disabled'?: boolean;
  onPointerEnter: () => void;
  onFocus: () => void;
}

export interface FocusNavResult {
  readonly focusedIndex: number;
  setFocusedIndex(index: number): void;
  getItemProps(index: number, opts?: { disabled?: boolean }): FocusNavItemProps;
}

const DEFAULT_SOURCES: readonly NavInputSource[] = [KEYBOARD_PRIMARY, gamepadSource(0)];

export function useFocusNav(options: FocusNavOptions): FocusNavResult {
  const {
    itemCount,
    enabled = true,
    wrap = true,
    initialIndex = 0,
    sources = DEFAULT_SOURCES,
    manageFocus = true,
  } = options;
  const [focusedIndex, setFocused] = useState(() => Math.min(Math.max(0, initialIndex), Math.max(0, itemCount - 1)));
  const indexRef = useRef(focusedIndex);
  indexRef.current = focusedIndex;
  const els = useRef(new Map<number, HTMLElement>());
  const disabled = useRef(new Map<number, boolean>());
  const optsRef = useRef(options);
  optsRef.current = options;

  const setFocusedIndex = useCallback(
    (i: number) => {
      if (i < 0 || i >= itemCount || disabled.current.get(i)) return;
      if (i !== indexRef.current) {
        indexRef.current = i;
        setFocused(i);
        optsRef.current.onFocusChange?.(i);
      }
    },
    [itemCount],
  );

  // Clamp if the list shrinks.
  useEffect(() => {
    if (itemCount > 0 && focusedIndex >= itemCount) setFocusedIndex(itemCount - 1);
  }, [itemCount, focusedIndex, setFocusedIndex]);

  // The single cursor is the only owner of native focus.
  useEffect(() => {
    if (!enabled || !manageFocus) return;
    const el = els.current.get(focusedIndex);
    if (el && typeof document !== 'undefined' && document.activeElement !== el) el.focus({ preventScroll: false });
  }, [enabled, manageFocus, focusedIndex]);

  const bindings = useMemo(() => [['menu', sources] as const], [sources]);
  useNavInput(bindings, enabled, (_owner, intent) => {
    const o = optsRef.current;
    const cur = indexRef.current;
    if (isDir(intent)) {
      const curEl = els.current.get(cur);
      let next: number | null = null;
      if (curEl) {
        const cands: SpatialCandidate<number>[] = [];
        for (const [i, el] of els.current) {
          if (i >= itemCount || i === cur) continue;
          cands.push({ key: i, rect: toNavRect(el), disabled: disabled.current.get(i) === true });
        }
        next = resolveSpatialNext(toNavRect(curEl), cands, intent, wrap);
      } else {
        next = resolveLinearNext(cur, itemCount, intent, wrap, (i) => disabled.current.get(i) === true);
      }
      if (next !== null) setFocusedIndex(next);
      return;
    }
    if (intent === 'confirm') {
      if (!disabled.current.get(cur)) o.onConfirm?.(cur);
    } else if (intent === 'cancel') o.onCancel?.();
    else o.onTab?.(intent === 'tabPrev' ? -1 : 1);
  });

  const getItemProps = useCallback(
    (index: number, opts?: { disabled?: boolean }): FocusNavItemProps => {
      const isDisabled = opts?.disabled === true;
      disabled.current.set(index, isDisabled);
      const props: FocusNavItemProps = {
        ref: (el) => {
          if (el) els.current.set(index, el);
          else els.current.delete(index);
        },
        tabIndex: index === focusedIndex ? 0 : -1,
        'data-nav-index': index,
        'data-focused': index === focusedIndex,
        onPointerEnter: () => setFocusedIndex(index),
        onFocus: () => setFocusedIndex(index),
      };
      if (isDisabled) props['aria-disabled'] = true;
      return props;
    },
    [focusedIndex, setFocusedIndex],
  );

  return { focusedIndex, setFocusedIndex, getItemProps };
}

// ─────────────────────────────────────────────────────────────────────────────
// Dual virtual-cursor hook (Retrofit picker, local 2P)
// ─────────────────────────────────────────────────────────────────────────────

export interface DualCursorNavOptions {
  readonly itemCount: number;
  readonly disabled?: readonly boolean[];
  readonly enabled?: boolean;
  readonly wrap?: boolean;
  readonly exclusive?: boolean;
  readonly p1Sources?: readonly NavInputSource[];
  readonly p2Sources?: readonly NavInputSource[];
  /** Downed / SittingOut pilots are auto-confirmed and ignore input. */
  readonly p1SittingOut?: boolean;
  readonly p2SittingOut?: boolean;
  /** Change this (e.g. reroll counter) to reset both cursors and confirmations. */
  readonly rerollKey?: string | number;
  /** Which pilot the mouse pointer drives (default p1). */
  readonly pointerPlayer?: PlayerSlot;
  readonly onCancel?: (player: PlayerSlot) => void;
  readonly onComplete?: (choices: { p1: number | null; p2: number | null }) => void;
}

export interface DualCursorItemProps {
  ref: (el: HTMLElement | null) => void;
  id: string;
  role: 'option';
  'aria-selected': boolean;
  'aria-disabled'?: boolean;
  'data-p1-cursor': boolean;
  'data-p2-cursor': boolean;
  'data-p1-confirmed': boolean;
  'data-p2-confirmed': boolean;
  onPointerEnter: () => void;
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
    disabled,
    enabled = true,
    wrap = true,
    exclusive = false,
    p1Sources = [KEYBOARD_PRIMARY, gamepadSource(0)],
    p2Sources = [KEYBOARD_SECONDARY, gamepadSource(1)],
    p1SittingOut = false,
    p2SittingOut = false,
    rerollKey,
    pointerPlayer = 'p1',
  } = options;

  const [state, dispatch] = useReducer(dualCursorReducer, undefined, () =>
    createDualCursorState({
      itemCount,
      ...(disabled ? { disabled } : {}),
      exclusive,
      wrap,
      p1SittingOut,
      p2SittingOut,
    }),
  );
  const baseId = useId();
  const els = useRef(new Map<number, HTMLElement>());
  const container = useRef<HTMLElement | null>(null);
  const optsRef = useRef(options);
  optsRef.current = options;

  // Sitting-out changes (pilot downed mid-pick or rejoins).
  useEffect(() => dispatch({ type: 'setSittingOut', player: 'p1', sittingOut: p1SittingOut }), [p1SittingOut]);
  useEffect(() => dispatch({ type: 'setSittingOut', player: 'p2', sittingOut: p2SittingOut }), [p2SittingOut]);

  // Reroll / card-set change → clean reset.
  const disabledKey = disabled?.map((d) => (d ? 1 : 0)).join('') ?? '';
  const firstReset = useRef(true);
  useEffect(() => {
    if (firstReset.current) {
      firstReset.current = false;
      return;
    }
    dispatch({ type: 'reset', itemCount, disabled: disabled ?? [] });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- disabledKey captures `disabled`
  }, [rerollKey, itemCount, disabledKey]);

  // Completion notification (once per generation).
  const completedGen = useRef(-1);
  useEffect(() => {
    if (isDualCursorComplete(state) && completedGen.current !== state.generation) {
      completedGen.current = state.generation;
      optsRef.current.onComplete?.({ p1: state.p1.choice, p2: state.p2.choice });
    } else if (!isDualCursorComplete(state) && completedGen.current === state.generation) {
      completedGen.current = -1; // a cancel re-opens this generation
    }
  }, [state]);

  // Exactly ONE native focus: the container, focused once when enabled. Never per-cursor `el.focus()`.
  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return;
    const c = container.current;
    if (c && !c.contains(document.activeElement)) c.focus({ preventScroll: true });
  }, [enabled]);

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
  useNavInput<PlayerSlot>(bindings, enabled, (player, intent) => {
    let action: DualCursorAction | null = null;
    if (isDir(intent)) {
      const layout: NavRect[] = [];
      for (let i = 0; i < itemCount; i++) {
        const el = els.current.get(i);
        if (!el) {
          layout.length = 0;
          break;
        }
        layout.push(toNavRect(el));
      }
      action = layout.length === itemCount ? { type: 'navigate', player, dir: intent, layout } : { type: 'navigate', player, dir: intent };
    } else if (intent === 'confirm') action = { type: 'confirm', player };
    else if (intent === 'cancel') {
      action = { type: 'cancel', player };
      optsRef.current.onCancel?.(player);
    }
    if (!action) return;
    queue.current.push(action);
    if (!flushScheduled.current) {
      flushScheduled.current = true;
      queueMicrotask(flush);
    }
  });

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
      const isDisabled = isItemDisabled(state, index);
      const props: DualCursorItemProps = {
        ref: (el) => {
          if (el) els.current.set(index, el);
          else els.current.delete(index);
        },
        id: itemId(index),
        role: 'option',
        'aria-selected': state[owner].index === index,
        'data-p1-cursor': state.p1.index === index && !state.p1.sittingOut,
        'data-p2-cursor': state.p2.index === index && !state.p2.sittingOut,
        'data-p1-confirmed': state.p1.confirmed && state.p1.choice === index,
        'data-p2-confirmed': state.p2.confirmed && state.p2.choice === index,
        onPointerEnter: () => dispatch({ type: 'setIndex', player: pointerPlayer, index }),
      };
      if (isDisabled) props['aria-disabled'] = true;
      return props;
    },
    [state, owner, itemId, pointerPlayer],
  );

  return { state, dispatch, getContainerProps, getItemProps };
}
