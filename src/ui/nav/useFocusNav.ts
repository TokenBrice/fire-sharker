/**
 * Gamepad-first spatial focus navigation (keyboard + Standard Gamepad mapping).
 *
 * Two modes:
 *  - `useFocusNav`            — single cursor (Flight Deck strip, Pause, Debrief, Options). Owns native DOM focus.
 *  - `useDualCursorNav`       — two LOGICAL cursors (Refit Bay, local 2P). NEVER calls `el.focus()` per
 *                               cursor: `document.activeElement` is singular, so only the container is focused
 *                               (once) and the accessible cursor is exposed through `aria-activedescendant`.
 *
 * v0.2 zoned navigation: items may declare a `zone`; movement searches the current zone first, then
 * follows explicit `zoneLinks`, otherwise stays put (soft `onBlocked` bump) — never a global teleport.
 * The pointer only steals the cursor after real travel (see `inputModality.ts`).
 *
 * All decision logic lives in pure, DOM-free helpers (`resolveSpatialNext`, `resolveZonedNext`, `advanceRepeat`,
 * `mapKeyToIntent`, `dualCursorReducer`) so it is fully unit-testable.
 */
import { useCallback, useEffect, useId, useMemo, useReducer, useRef, useState, type RefObject } from 'react';
import { prefersTouchLayout } from '../useTouchLayout';
import { getModality, ensureModalityListeners, noteNavIntent, notePointerMove } from './inputModality';

// ─────────────────────────────────────────────────────────────────────────────
// Types & constants
// ─────────────────────────────────────────────────────────────────────────────

export type NavDir = 'up' | 'down' | 'left' | 'right';
export type NavIntent =
  | NavDir
  | 'confirm'
  | 'cancel'
  | 'tabPrev'
  | 'tabNext'
  /** Menu-only secondary action: gamepad X / keyboard C. */
  | 'alt'
  /** Menu-only tertiary action: gamepad Y / keyboard V. */
  | 'alt2'
  /** Menu-only launch shortcut: gamepad Start / keyboard F. */
  | 'start'
  /** Menu-only paging: gamepad LT / RT · keyboard PageUp / PageDown. */
  | 'pagePrev'
  | 'pageNext';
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
  | { readonly kind: 'gamepad'; readonly index: number }
  | { readonly kind: 'none' };

export const KEYBOARD_PRIMARY: NavInputSource = { kind: 'keyboard', layout: 'primary' };
export const KEYBOARD_SECONDARY: NavInputSource = { kind: 'keyboard', layout: 'secondary' };
export const NO_INPUT: NavInputSource = { kind: 'none' };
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

// ─────────────────────────────────────────────────────────────────────────────
// Zoned spatial routing (pure)
// ─────────────────────────────────────────────────────────────────────────────

export type ZoneLinks = Readonly<Record<string, Partial<Record<NavDir, string>>>>;

export interface ZonedCandidate<K> extends SpatialCandidate<K> {
  readonly zone: string;
}

export interface ZonedNavInput<K> {
  readonly current: K;
  readonly currentRect: NavRect;
  readonly currentZone: string;
  /** Every other navigable item (the current one is ignored if present). */
  readonly candidates: readonly ZonedCandidate<K>[];
  readonly dir: NavDir;
  readonly zoneLinks?: ZoneLinks | undefined;
  /** Last-focused item per zone (restored when re-entering a zone). */
  readonly lastByZone?: ReadonlyMap<string, K> | undefined;
  /** Zones whose rows wrap horizontally (left/right) inside the zone. */
  readonly rowWrap?: readonly string[] | undefined;
  /** Wrap inside the current zone in every direction (default false). */
  readonly wrap?: boolean | undefined;
}

export interface ZonedNavResult<K> {
  readonly next: K | null;
  /** Target zone when the move followed a `zoneLinks` edge. */
  readonly crossedZone: string | null;
  /** True when no in-zone move and no link exist: the cursor stays put (soft error bump). */
  readonly blocked: boolean;
}

const MAX_ZONE_HOPS = 8;

function nearestCandidate<K>(from: NavRect, cands: readonly SpatialCandidate<K>[]): K | null {
  const [fx, fy] = centerOf(from);
  let best: K | null = null;
  let bestD = Infinity;
  for (const c of cands) {
    if (c.disabled) continue;
    const [cx2, cy2] = centerOf(c.rect);
    const d = (cx2 - fx) * (cx2 - fx) + (cy2 - fy) * (cy2 - fy);
    if (d < bestD) {
      bestD = d;
      best = c.key;
    }
  }
  return best;
}

/**
 * Zone-scoped spatial move: search the current zone first (no wrap unless `wrap` / `rowWrap`), then follow
 * `zoneLinks[zone][dir]` (skipping empty zones, max 8 hops) to the target zone's remembered item, else the
 * best spatial match there, else its nearest item. No link → `blocked` (never a global teleport).
 */
export function resolveZonedNext<K>(i: ZonedNavInput<K>): ZonedNavResult<K> {
  const horizontal = i.dir === 'left' || i.dir === 'right';
  const same = i.candidates.filter((c) => c.zone === i.currentZone && c.key !== i.current);
  const wrapHere = i.wrap === true || (horizontal && (i.rowWrap?.includes(i.currentZone) ?? false));
  const inZone = resolveSpatialNext(i.currentRect, same, i.dir, wrapHere);
  if (inZone !== null) return { next: inZone, crossedZone: null, blocked: false };

  let zone = i.currentZone;
  const visited = new Set<string>([zone]);
  for (let hop = 0; hop < MAX_ZONE_HOPS; hop++) {
    const target = i.zoneLinks?.[zone]?.[i.dir];
    if (target === undefined || visited.has(target)) break;
    visited.add(target);
    const inTarget = i.candidates.filter((c) => c.zone === target && c.key !== i.current && !c.disabled);
    if (inTarget.length > 0) {
      const remembered = i.lastByZone?.get(target);
      if (remembered !== undefined && inTarget.some((c) => c.key === remembered)) {
        return { next: remembered, crossedZone: target, blocked: false };
      }
      const pick = resolveSpatialNext(i.currentRect, inTarget, i.dir, false) ?? nearestCandidate(i.currentRect, inTarget);
      return { next: pick, crossedZone: target, blocked: pick === null };
    }
    zone = target;
  }
  return { next: null, crossedZone: null, blocked: true };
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

const PRIMARY_NAMED_KEYS: Readonly<Record<string, NavIntent>> = {
  arrowup: 'up',
  arrowdown: 'down',
  arrowleft: 'left',
  arrowright: 'right',
  enter: 'confirm',
  ' ': 'confirm',
  escape: 'cancel',
  pageup: 'pagePrev',
  pagedown: 'pageNext',
};
const PRIMARY_CODES: Readonly<Record<string, NavIntent>> = {
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
  KeyZ: 'confirm',
  KeyX: 'cancel',
  KeyQ: 'tabPrev',
  KeyE: 'tabNext',
  KeyC: 'alt',
  KeyV: 'alt2',
  KeyF: 'start',
};
const PRIMARY_KEYS: Readonly<Record<string, NavIntent>> = {
  ...PRIMARY_NAMED_KEYS,
  w: 'up',
  s: 'down',
  a: 'left',
  d: 'right',
  z: 'confirm',
  x: 'cancel',
  q: 'tabPrev',
  e: 'tabNext',
  c: 'alt',
  v: 'alt2',
  f: 'start',
};
const SECONDARY_CODES: Readonly<Record<string, NavIntent>> = {
  KeyI: 'up',
  KeyK: 'down',
  KeyJ: 'left',
  KeyL: 'right',
  KeyN: 'confirm',
  KeyM: 'cancel',
  KeyU: 'tabPrev',
  KeyO: 'tabNext',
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

/**
 * Map a keyboard event (`key`, plus physical `code` when present) to an intent for the given layout.
 * Named keys (`Arrow*`, `Enter`, `Space`, `Escape`, `PageUp`/`PageDown`) resolve via `key`; letter
 * shortcuts resolve via physical `code` when provided so AZERTY / QWERTZ / non-Latin layouts stay
 * consistent (`KeyW` = up, `KeyZ` = confirm, never AZERTY `W` confirming). Falls back to `key` when
 * `code` is omitted/empty (synthetic events).
 */
export function mapKeyToIntent(key: string, layout: 'primary' | 'secondary' = 'primary', code?: string): NavIntent | null {
  const lower = key.toLowerCase();
  if (layout === 'primary') {
    const named = PRIMARY_NAMED_KEYS[lower];
    if (named !== undefined) return named;
  }
  if (code !== undefined && code !== '') {
    const codeTable = layout === 'primary' ? PRIMARY_CODES : SECONDARY_CODES;
    return codeTable[code] ?? null;
  }
  const table = layout === 'primary' ? PRIMARY_KEYS : SECONDARY_KEYS;
  return table[lower] ?? null;
}

/** Standard-mapping gamepad buttons → intent (edge-triggered by the caller). */
export const GAMEPAD_BUTTON_INTENTS: readonly (readonly [number, NavIntent])[] = [
  [0, 'confirm'], // A
  [1, 'cancel'], // B
  [4, 'tabPrev'], // LB
  [5, 'tabNext'], // RB
];

/**
 * Menu-only extra buttons (X / Y / LT / RT / Start). Only edge-detected for intents the screen actually
 * handles (`onAlt`, `onAlt2`, `onPage`, `onStart`), so e.g. Start stays owned by the platform pause toggle.
 */
export const GAMEPAD_MENU_EXTRA_INTENTS: readonly (readonly [number, NavIntent])[] = [
  [2, 'alt'], // X
  [3, 'alt2'], // Y
  [6, 'pagePrev'], // LT
  [7, 'pageNext'], // RT
  [9, 'start'], // Start
];

const ALL_GAMEPAD_INTENTS: readonly (readonly [number, NavIntent])[] = [...GAMEPAD_BUTTON_INTENTS, ...GAMEPAD_MENU_EXTRA_INTENTS];

const CORE_INTENTS: ReadonlySet<NavIntent> = new Set<NavIntent>(['up', 'down', 'left', 'right', 'confirm', 'cancel', 'tabPrev', 'tabNext']);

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
  | {
      readonly type: 'navigate';
      readonly player: PlayerSlot;
      readonly dir: NavDir;
      readonly layout?: readonly NavRect[];
      readonly orientation?: 'spatial' | 'vertical';
    }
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
      if (a.orientation === 'vertical') {
        if (a.dir === 'left' || a.dir === 'right') return s;
        const next = resolveLinearNext(c.index, s.itemCount, a.dir, s.wrap, (i) => isItemDisabled(s, i));
        return next === null || next === c.index ? s : withPlayer(s, a.player, { ...c, index: next });
      }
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

const sourceKey = (s: NavInputSource): string =>
  s.kind === 'none' ? 'none' : s.kind === 'keyboard' ? `kb:${s.layout}` : `gp:${s.index}`;

function isEditableTarget(t: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(t instanceof HTMLElement)) return false;
  return t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT';
}

const XBOX_RAW_VENDOR_RE = /(?:^|[^0-9a-f])045e(?:[^0-9a-f]|$)/i;
const XBOX_RAW_TOKEN_RE = /\bx-?box\b|\bxpad\b|\bxinput\b/i;

/**
 * Strictly identifies Linux raw-evdev Xbox pads (`xpad` / `xone`, `mapping !== 'standard'`).
 * Matches the canonical `isLinuxXboxRawPad` predicate in `src/platform/inputPoller.ts`
 * (kept local to respect `UI_LAYER_LEAK`, which forbids `ui/` from importing `platform/`,
 * and locked against drift by cross-layer parity tests in `tests/ui/focusNav.test.ts`).
 */
export function isLinuxXboxRawPad(
  pad: Pick<Gamepad, 'axes' | 'buttons'> & { readonly mapping?: string | undefined; readonly id?: string | undefined },
): boolean {
  if (pad.mapping === undefined || pad.mapping === 'standard') return false;
  const btnLen = pad.buttons.length;
  if (pad.axes.length < 8 || (btnLen !== 11 && btnLen !== 15)) return false;
  const id = pad.id;
  if (!id) return false;
  return XBOX_RAW_VENDOR_RE.test(id) || XBOX_RAW_TOKEN_RE.test(id);
}

/** Alias for `isLinuxXboxRawPad`. */
export const isXboxRawPad = isLinuxXboxRawPad;

const RAW_TRIGGER_CAL_LT = 1 << 0;
const RAW_TRIGGER_CAL_RT = 1 << 1;

function readRawAxisTrigger(
  pad: Pick<Gamepad, 'axes'>,
  axisIndex: 2 | 5,
  calBit: number,
  cal: number,
): { readonly cal: number; readonly pressed: boolean } {
  const val = pad.axes[axisIndex];
  if (val === undefined || !Number.isFinite(val)) return { cal, pressed: false };
  const nextCal = val < -0.5 ? cal | calBit : cal;
  const pressed = (nextCal & calBit) !== 0 ? val > -0.65 : val > 0.25;
  return { cal: nextCal, pressed };
}

type GamepadSnapshot = readonly (Gamepad | null)[];
const NO_PADS: GamepadSnapshot = [];

function sampleGamepads(): GamepadSnapshot {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return NO_PADS;
  return navigator.getGamepads();
}

function readGamepad(
  index: number,
  triggerCal?: Map<number, number>,
  pads: GamepadSnapshot = sampleGamepads(),
): { id: string; dir: NavDir | null; pressed: (b: number) => boolean } | null {
  const pad = pads[index];
  if (!pad || !pad.connected) return null;
  return normalizeNavGamepad(pad, triggerCal);
}

export function normalizeNavGamepad(pad: Gamepad, triggerCal?: Map<number, number>) {
  const index = pad.index;
  const rawPressed = (b: number): boolean => pad.buttons[b]?.pressed === true;
  const xboxRaw = isLinuxXboxRawPad(pad);
  let ltPressed = false;
  let rtPressed = false;
  if (xboxRaw) {
    let cal = triggerCal?.get(index) ?? 0;
    const lt = readRawAxisTrigger(pad, 2, RAW_TRIGGER_CAL_LT, cal);
    cal = lt.cal;
    ltPressed = lt.pressed;
    const rt = readRawAxisTrigger(pad, 5, RAW_TRIGGER_CAL_RT, cal);
    cal = rt.cal;
    rtPressed = rt.pressed;
    if (triggerCal && cal !== 0) triggerCal.set(index, cal);
  } else {
    triggerCal?.delete(index);
  }
  const pressed = xboxRaw
    ? (b: number): boolean => {
        if (b === 9) return rawPressed(7); // Linux raw-evdev Start (7) -> logical 'start' (9); L3 (9) ignored
        if (b === 6) return ltPressed; // Calibrated raw LT (axes[2]) -> logical pagePrev (6); Back (btn 6) ignored
        if (b === 7) return rtPressed; // Calibrated raw RT (axes[5]) -> logical pageNext (7); Start (btn 7) ignored
        return rawPressed(b);
      }
    : rawPressed;
  const ax = pad.axes[0] ?? 0;
  const ay = pad.axes[1] ?? 0;
  let dir: NavDir | null = null;
  if (xboxRaw) {
    // Raw Linux Xbox pads rely strictly on hat axes[6..7]; drop buttons[12..15] so 15-button
    // Xbox 360 Wireless Receivers (11:L, 12:R, 13:U, 14:D) never scramble menu directions.
    const hatX = pad.axes[6];
    const hatY = pad.axes[7];
    if (hatY !== undefined && Number.isFinite(hatY) && hatY < -0.5) dir = 'up';
    else if (hatY !== undefined && Number.isFinite(hatY) && hatY > 0.5) dir = 'down';
    else if (hatX !== undefined && Number.isFinite(hatX) && hatX < -0.5) dir = 'left';
    else if (hatX !== undefined && Number.isFinite(hatX) && hatX > 0.5) dir = 'right';
  } else {
    if (rawPressed(12)) dir = 'up';
    else if (rawPressed(13)) dir = 'down';
    else if (rawPressed(14)) dir = 'left';
    else if (rawPressed(15)) dir = 'right';
  }
  if (dir === null && (Math.abs(ax) >= STICK_DEADZONE || Math.abs(ay) >= STICK_DEADZONE)) {
    dir = Math.abs(ax) > Math.abs(ay) ? (ax > 0 ? 'right' : 'left') : ay > 0 ? 'down' : 'up';
  }
  return { id: pad.id, dir, pressed };
}

/**
 * Buttons (from `GAMEPAD_BUTTON_INTENTS`) currently held on gamepad `index`. Used to seed
 * the edge detector so a button already held when a menu opens (e.g. Fire/A held through
 * a module crate) never registers as a fresh press — it must be released first.
 */
export function heldGamepadNavButtons(
  index: number,
  buttons: readonly (readonly [number, NavIntent])[] = GAMEPAD_BUTTON_INTENTS,
): Set<number> {
  const held = new Set<number>();
  const pad = readGamepad(index);
  if (!pad) return held;
  for (const [btn] of buttons) if (pad.pressed(btn)) held.add(btn);
  return held;
}

interface NavInputHooks<O extends string> {
  /**
   * Whether `intent` (from keyboard `key`, or `null` for gamepad) is handled right now. Rejected keys are NOT
   * `preventDefault`-ed and rejected pad buttons never fire. Default: core intents only.
   */
  readonly accepts?: (owner: O, intent: NavIntent, key: string | null) => boolean;
  /** Release of a previously-fired (edge) button intent. */
  readonly onRelease?: (owner: O, intent: NavIntent) => void;
  /**
   * Whether `owner` currently routes to this hook. An inactive owner stays bound (nobody else's held state is
   * disturbed) but fires nothing, and whatever it holds when it becomes active must be released first.
   */
  readonly active?: (owner: O) => boolean;
  /** Leave native `Enter` / `Space` activation to the focused control instead of confirming the cursor item. */
  readonly yieldsNativeConfirm?: (owner: O) => boolean;
  readonly handoff?: () => NavHandoff | undefined;
}

/**
 * Shared by the two hooks of a screen that pass one pilot between them. The key that causes the hand-off is
 * recorded here, so the receiving hook does not act on the same event.
 */
export interface NavHandoff {
  handledKey: KeyboardEvent | null;
}

/** The focused native control that `Enter` / `Space` would activate by itself, if any. */
function focusedNativeControl(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const el = document.activeElement;
  return el instanceof HTMLElement && el.matches('button, a[href], summary') ? el : null;
}

/** A held direction that must be released before it can fire. */
const heldRepeat = (dir: NavDir | null): RepeatState => (dir === null ? REPEAT_IDLE : { dir, nextAt: Infinity });

/**
 * Subscribe `bindings` (each a list of sources → an owner tag) to keyboard + gamepad input.
 * `onIntent(owner, intent)` fires for edge-triggered buttons and auto-repeated directions.
 */
function useNavInput<O extends string>(
  bindings: readonly (readonly [O, readonly NavInputSource[]])[],
  enabled: boolean,
  onIntent: (owner: O, intent: NavIntent) => void,
  hooks?: NavInputHooks<O>,
): void {
  const onIntentRef = useRef(onIntent);
  onIntentRef.current = onIntent;
  const hooksRef = useRef(hooks);
  hooksRef.current = hooks;
  const bindingsKey = bindings.map(([o, srcs]) => `${o}=${srcs.map(sourceKey).join('+')}`).join('|');

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const owners = new Map<string, O>();
    for (const [owner, srcs] of bindings) {
      for (const s of srcs) {
        if (s.kind === 'none') continue;
        if (!owners.has(sourceKey(s))) owners.set(sourceKey(s), owner);
      }
    }
    if (owners.size === 0) return;
    const padKeys = [...owners.keys()].filter((key) => key.startsWith('gp:'));
    const accepts = (owner: O, intent: NavIntent, key: string | null): boolean => {
      const fn = hooksRef.current?.accepts;
      return fn ? fn(owner, intent, key) : CORE_INTENTS.has(intent);
    };
    const isActive = (owner: O): boolean => hooksRef.current?.active?.(owner) !== false;
    /** Keys / pad buttons whose press fired an intent (so only their own release is reported). */
    const armedKeys = new Map<string, { owner: O; intent: NavIntent }>();
    const armedPad = new Map<string, Set<number>>();

    const heldKeys = new Map<string, NavDir[]>(); // per keyboard layout: press-order stack
    const repeat = new Map<string, RepeatState>();
    // Seed from the buttons and direction held right now (mount / enabled false→true): only a
    // release followed by a new press counts as an edge. A pad first seen later (connect or
    // reconnect), or whose owner was inactive, is seeded the same way in `frame`.
    const padTriggerCal = new Map<number, number>();
    const padPrev = new Map<string, Set<number>>();
    const seedPad = (key: string, pad: NonNullable<ReturnType<typeof readGamepad>>): void => {
      const held = new Set<number>();
      for (const [btn] of ALL_GAMEPAD_INTENTS) if (pad.pressed(btn)) held.add(btn);
      padPrev.set(key, held);
      repeat.set(key, heldRepeat(pad.dir));
    };
    if (padKeys.length > 0) {
      const pads = sampleGamepads();
      for (const key of padKeys) {
        const pad = readGamepad(Number(key.slice(3)), padTriggerCal, pads);
        // An inactive owner is left unseeded so its first active frame is the baseline.
        if (pad && isActive(owners.get(key)!)) seedPad(key, pad);
      }
    }
    const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

    const pumpDir = (key: string, held: NavDir | null, t: number, padId?: string): void => {
      const owner = owners.get(key);
      if (owner === undefined) return;
      if (held !== null && (!isActive(owner) || !accepts(owner, held, null))) {
        repeat.set(key, heldRepeat(held));
        return;
      }
      const r = advanceRepeat(repeat.get(key) ?? REPEAT_IDLE, held, t);
      repeat.set(key, r.state);
      if (r.fire) {
        noteNavIntent(padId === undefined ? 'keyboard' : 'gamepad', padId);
        onIntentRef.current(owner, r.fire);
      }
    };

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.altKey || e.ctrlKey || e.metaKey || isEditableTarget(e.target)) return;
      const handoff = hooksRef.current?.handoff?.();
      if (handoff?.handledKey === e) return;
      for (const layout of ['primary', 'secondary'] as const) {
        const key = `kb:${layout}`;
        const owner = owners.get(key);
        if (owner === undefined || !isActive(owner)) continue;
        const intent = mapKeyToIntent(e.key, layout, e.code);
        if (!intent || !accepts(owner, intent, e.key)) continue;
        if (intent === 'confirm' && (e.key === 'Enter' || e.key === ' ') && hooksRef.current?.yieldsNativeConfirm?.(owner)) return;
        e.preventDefault();
        if (handoff) handoff.handledKey = e;
        if (e.repeat) return; // we run our own repeat timing
        if (isDir(intent)) {
          const stack = (heldKeys.get(key) ?? []).filter((d) => d !== intent);
          stack.push(intent);
          heldKeys.set(key, stack);
          pumpDir(key, intent, now());
        } else {
          armedKeys.set(e.code || e.key.toLowerCase(), { owner, intent });
          noteNavIntent('keyboard');
          onIntentRef.current(owner, intent);
        }
        return;
      }
    };
    const onKeyUp = (e: KeyboardEvent): void => {
      const armedId = e.code || e.key.toLowerCase();
      const armed = armedKeys.get(armedId);
      if (armed) {
        armedKeys.delete(armedId);
        hooksRef.current?.onRelease?.(armed.owner, armed.intent);
      }
      for (const layout of ['primary', 'secondary'] as const) {
        const intent = mapKeyToIntent(e.key, layout, e.code);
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
      armedKeys.clear();
      armedPad.clear();
      padPrev.clear(); // still-held pads re-baseline on the next frame
    };

    let raf = 0;
    const frame = (): void => {
      const t = now();
      for (const [key, stack] of heldKeys) if (stack.length > 0) pumpDir(key, stack[stack.length - 1] ?? null, t);
      const pads = padKeys.length > 0 ? sampleGamepads() : NO_PADS;
      for (const key of padKeys) {
        const owner = owners.get(key)!;
        const idx = Number(key.slice(3));
        const pad = readGamepad(idx, padTriggerCal, pads);
        if (!pad) {
          repeat.set(key, REPEAT_IDLE);
          padPrev.delete(key);
          armedPad.delete(key);
          padTriggerCal.delete(idx);
          continue;
        }
        const prev = padPrev.get(key);
        if (!isActive(owner)) {
          padPrev.delete(key);
          armedPad.delete(key);
          continue;
        }
        if (prev === undefined) {
          seedPad(key, pad); // first sighting: baseline only, no edges
          continue;
        }
        pumpDir(key, pad.dir, t, pad.id);
        const cur = new Set<number>();
        const armed = armedPad.get(key) ?? new Set<number>();
        armedPad.set(key, armed);
        for (const [btn, intent] of ALL_GAMEPAD_INTENTS) {
          if (!pad.pressed(btn)) {
            if (armed.delete(btn)) hooksRef.current?.onRelease?.(owner, intent);
            continue;
          }
          cur.add(btn);
          if (!prev.has(btn) && accepts(owner, intent, null)) {
            armed.add(btn);
            noteNavIntent('gamepad', pad.id);
            onIntentRef.current(owner, intent);
          }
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
  /** Zones whose rows wrap horizontally inside the zone (e.g. a carousel). */
  readonly rowWrap?: readonly string[];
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
  /** Gamepad X / keyboard C. */
  readonly onAlt?: () => void;
  /** Gamepad Y / keyboard V. */
  readonly onAlt2?: () => void;
  /** Gamepad Start / keyboard F. */
  readonly onStart?: () => void;
  /** Gamepad LT / RT · keyboard PageUp / PageDown. */
  readonly onPage?: (dir: -1 | 1) => void;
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

export interface NavPointerMove {
  readonly clientX: number;
  readonly clientY: number;
  readonly pointerType?: string;
}

/** Real hover travel. A touch drag is a scroll gesture and never moves the cursor. */
export function isHoverMove(e: NavPointerMove): boolean {
  return e.pointerType !== 'touch' && notePointerMove(e.clientX, e.clientY);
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

/** Standard Gamepad API slots a single-focus menu listens to (any connected controller navigates). */
export const MENU_GAMEPAD_SLOTS = 4;
/**
 * Default single-cursor sources: the primary keyboard + EVERY gamepad slot 0..3, so a lone controller
 * that the browser enumerated at slot 1 (slot 0 empty after a reconnect) still drives the Flight Deck / Pause /
 * Debrief / Options. `useDualCursorNav` keeps each pilot pinned to their explicit pad source.
 */
export const DEFAULT_SOURCES: readonly NavInputSource[] = [KEYBOARD_PRIMARY, ...Array.from({ length: MENU_GAMEPAD_SLOTS }, (_, i) => gamepadSource(i))];

/** Pure intent filter used by `useFocusNav` (exported for tests). */
export function focusNavAccepts(
  o: Pick<FocusNavOptions, 'ignoreEscapeCancel' | 'onAlt' | 'onAlt2' | 'onStart' | 'onPage'>,
  intent: NavIntent,
  key: string | null,
): boolean {
  switch (intent) {
    case 'cancel':
      return !(o.ignoreEscapeCancel === true && key !== null && key.toLowerCase() === 'escape');
    case 'alt':
      return o.onAlt !== undefined;
    case 'alt2':
      return o.onAlt2 !== undefined;
    case 'start':
      return o.onStart !== undefined;
    case 'pagePrev':
    case 'pageNext':
      return o.onPage !== undefined;
    default:
      return true;
  }
}

/** Nearest enabled index to `from`, searching backward first, then forward. */
export function nearestEnabledIndex(from: number, itemCount: number, isDisabled: (i: number) => boolean): number | null {
  const start = Math.min(from, itemCount - 1);
  for (let i = start; i >= 0; i--) if (!isDisabled(i)) return i;
  for (let i = Math.max(0, start + 1); i < itemCount; i++) if (!isDisabled(i)) return i;
  return null;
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
            rowWrap: o.rowWrap,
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
        case 'alt':
          o.onAlt?.();
          return;
        case 'alt2':
          o.onAlt2?.();
          return;
        case 'start':
          o.onStart?.();
          return;
        case 'pagePrev':
        case 'pageNext':
          o.onPage?.(intent === 'pagePrev' ? -1 : 1);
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
// Dual virtual-cursor hook (Refit Bay, local 2P)
// ─────────────────────────────────────────────────────────────────────────────

export interface DualCursorNavOptions {
  readonly itemCount: number;
  readonly disabled?: readonly boolean[];
  readonly enabled?: boolean;
  readonly wrap?: boolean;
  readonly exclusive?: boolean;
  /** Navigation geometry: `'vertical'` moves strictly up/down within each pilot's column and ignores left/right. */
  readonly orientation?: 'spatial' | 'vertical';
  readonly p1Sources?: readonly NavInputSource[];
  readonly p2Sources?: readonly NavInputSource[];
  /**
   * Whether P1's input drives this list (default true). Toggling it never rebinds either pilot, so P2's held
   * directions and buttons survive P1 walking in and out.
   */
  readonly p1Active?: boolean;
  /** Set (with the same object) on both hooks that pass a pilot between them. */
  readonly handoff?: NavHandoff;
  /** Downed / SittingOut pilots are auto-confirmed and ignore input. */
  readonly p1SittingOut?: boolean;
  readonly p2SittingOut?: boolean;
  /** Change this (e.g. reroll counter) to reset both cursors and confirmations. */
  readonly rerollKey?: string | number;
  /** Which pilot the mouse pointer drives (default p1). */
  readonly pointerPlayer?: PlayerSlot;
  /** A pilot's confirm landed on a selectable item and locked it. */
  readonly onConfirm?: (player: PlayerSlot) => void;
  readonly onCancel?: (player: PlayerSlot) => void;
  readonly onComplete?: (choices: { p1: number | null; p2: number | null }) => void;
  /**
   * A pilot pushed a direction with no in-list target (or while READY-locked). Lets a host hand the pilot's
   * input off to a neighbouring single-cursor zone (e.g. the Flight Deck strip). The pilot's cursor and READY
   * lock are left untouched — a locked pilot never detaches from its choice.
   */
  readonly onEdge?: (player: PlayerSlot, dir: NavDir) => void;
  /** Per-pilot tab (Q/E · U/O · LB/RB) — e.g. cycle the pilot's Doctrine Kit. */
  readonly onTab?: (player: PlayerSlot, step: -1 | 1) => void;
  /** Per-pilot tertiary action (`[V]` / Gamepad Y) — e.g. P1 toggling 1P/2P mode while in the deck. */
  readonly onAlt2?: (player: PlayerSlot) => void;
  /** Any accepted keyboard / gamepad intent, before it is acted on. */
  readonly onInput?: () => void;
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
  /** Moves the pointer-assigned pilot's cursor only after real pointer travel (pointer modality). */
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
    disabled,
    enabled = true,
    wrap = true,
    exclusive = false,
    orientation = 'spatial',
    p1Sources = [KEYBOARD_PRIMARY, gamepadSource(0)],
    p2Sources = [KEYBOARD_SECONDARY, gamepadSource(1)],
    p1Active = true,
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
  // Compared structurally: StrictMode replays the mount effect, which must not wipe seeded cursors.
  const resetKey = JSON.stringify([rerollKey ?? null, itemCount, disabledKey]);
  const appliedResetKey = useRef(resetKey);
  useEffect(() => {
    if (appliedResetKey.current === resetKey) return;
    appliedResetKey.current = resetKey;
    dispatch({ type: 'reset', itemCount, disabled: disabled ?? [] });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resetKey captures `itemCount` and `disabled`
  }, [resetKey]);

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
      accepts: (_player, intent) => {
        if (intent === 'alt2') return optsRef.current.onAlt2 !== undefined;
        return CORE_INTENTS.has(intent);
      },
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
    if (isDir(intent) && optsRef.current.onEdge) {
      const cur = stateRef.current;
      const c = cur[player];
      let moves = false;
      if (!c.confirmed && !c.sittingOut && cur.itemCount > 0) {
        if (orientation === 'vertical') {
          if (intent === 'up' || intent === 'down') {
            const n = resolveLinearNext(c.index, cur.itemCount, intent, cur.wrap, (i) => isItemDisabled(cur, i));
            moves = n !== null && n !== c.index;
          }
        } else {
          const curEl = els.current.get(c.index);
          if (curEl) {
            const cands: SpatialCandidate<number>[] = [];
            for (let i = 0; i < itemCount; i++) {
              const el = els.current.get(i);
              if (el) cands.push({ key: i, rect: toNavRect(el), disabled: isItemDisabled(cur, i) || i === c.index });
            }
            const n = resolveSpatialNext(toNavRect(curEl), cands, intent, cur.wrap);
            moves = n !== null && n !== c.index;
          } else {
            const n = resolveLinearNext(c.index, cur.itemCount, intent, cur.wrap, (i) => isItemDisabled(cur, i));
            moves = n !== null && n !== c.index;
          }
        }
      }
      if (!moves) {
        optsRef.current.onEdge(player, intent);
        return;
      }
    }
    if (isDir(intent)) {
      if (orientation === 'vertical') {
        action = { type: 'navigate', player, dir: intent, orientation: 'vertical' };
      } else {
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
        onPointerMove: (e) => {
          if (isHoverMove(e)) dispatch({ type: 'setIndex', player: pointerPlayer, index });
        },
      };
      if (isDisabled) props['aria-disabled'] = true;
      return props;
    },
    [state, owner, itemId, pointerPlayer],
  );

  return { state, dispatch, getContainerProps, getItemProps };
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
      // A Tab-focused button may belong to a different virtual cursor, or none at all.
      const button = document.activeElement;
      if ((e.key === 'Enter' || e.key === ' ') && button instanceof HTMLButtonElement &&
          root.contains(button) && button.matches('[data-confirm-focused]:not([data-focused="false"])')) {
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
