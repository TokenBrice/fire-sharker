/**
 * Menu input: keyboard / gamepad mapping, auto-repeat, and the pump that turns bound sources into intents.
 * `useNavInput` is shared by the single-cursor and dual-cursor hooks.
 */
import { useEffect, useRef } from 'react';
import { noteNavIntent, notePointerMove } from './inputModality';
import type { NavDir, NavRect } from './spatial';

export type NavIntent =
  | NavDir
  | 'confirm'
  | 'cancel'
  | 'tabPrev'
  | 'tabNext'
  /** Menu-only secondary action: gamepad Y / keyboard V. */
  | 'alt2';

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

/** Standard Gamepad API slots a single-focus menu listens to (any connected controller navigates). */
export const MENU_GAMEPAD_SLOTS = 4;
/**
 * Default single-cursor sources: the primary keyboard + EVERY gamepad slot 0..3, so a lone controller
 * that the browser enumerated at slot 1 (slot 0 empty after a reconnect) still drives the Flight Deck / Pause /
 * Debrief / Options. `useDualCursorNav` keeps each pilot pinned to their explicit pad source.
 */
export const DEFAULT_SOURCES: readonly NavInputSource[] = [KEYBOARD_PRIMARY, ...Array.from({ length: MENU_GAMEPAD_SLOTS }, (_, i) => gamepadSource(i))];

export const REPEAT_INITIAL_MS = 320;
export const REPEAT_INTERVAL_MS = 90;

const STICK_DEADZONE = 0.5;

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
  KeyV: 'alt2',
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
  v: 'alt2',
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
 * Named keys (`Arrow*`, `Enter`, `Space`, `Escape`) resolve via `key`; letter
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
const GAMEPAD_BUTTON_INTENTS: readonly (readonly [number, NavIntent])[] = [
  [0, 'confirm'], // A
  [1, 'cancel'], // B
  [4, 'tabPrev'], // LB
  [5, 'tabNext'], // RB
  [3, 'alt2'], // Y
];

export const isDir = (i: NavIntent): i is NavDir => i === 'up' || i === 'down' || i === 'left' || i === 'right';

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

type GamepadSnapshot = readonly (Gamepad | null)[];
const NO_PADS: GamepadSnapshot = [];

function sampleGamepads(): GamepadSnapshot {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return NO_PADS;
  return navigator.getGamepads();
}

function readGamepad(
  index: number,
  pads: GamepadSnapshot,
): ReturnType<typeof normalizeNavGamepad> | null {
  const pad = pads[index];
  if (!pad || !pad.connected) return null;
  return normalizeNavGamepad(pad);
}

export function normalizeNavGamepad(pad: Gamepad): { id: string; dir: NavDir | null; pressed: (b: number) => boolean } {
  const rawPressed = (b: number): boolean => pad.buttons[b]?.pressed === true;
  const xboxRaw = isLinuxXboxRawPad(pad);
  // Linux raw-evdev Start is button 7; its button 9 is L3, which menus ignore.
  const pressed = xboxRaw ? (b: number): boolean => rawPressed(b === 9 ? 7 : b) : rawPressed;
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

export interface NavInputHooks<O extends string> {
  /**
   * Whether `intent` (from keyboard `key`, or `null` for gamepad) is handled right now. Rejected keys are NOT
   * `preventDefault`-ed and rejected pad buttons never fire.
   */
  readonly accepts: (owner: O, intent: NavIntent, key: string | null) => boolean;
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
export function focusedNativeControl(): HTMLElement | null {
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
export function useNavInput<O extends string>(
  bindings: readonly (readonly [O, readonly NavInputSource[]])[],
  enabled: boolean,
  onIntent: (owner: O, intent: NavIntent) => void,
  hooks: NavInputHooks<O>,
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
    const accepts = (owner: O, intent: NavIntent, key: string | null): boolean => hooksRef.current.accepts(owner, intent, key);
    const isActive = (owner: O): boolean => hooksRef.current.active?.(owner) !== false;
    /** Keys / pad buttons whose press fired an intent (so only their own release is reported). */
    const armedKeys = new Map<string, { owner: O; intent: NavIntent }>();
    const armedPad = new Map<string, Set<number>>();

    const heldKeys = new Map<string, NavDir[]>(); // per keyboard layout: press-order stack
    const repeat = new Map<string, RepeatState>();
    // Seed from the buttons and direction held right now (mount / enabled false→true): only a
    // release followed by a new press counts as an edge. A pad first seen later (connect or
    // reconnect), or whose owner was inactive, is seeded the same way in `frame`.
    const padPrev = new Map<string, Set<number>>();
    const seedPad = (key: string, pad: NonNullable<ReturnType<typeof readGamepad>>): void => {
      const held = new Set<number>();
      for (const [btn] of GAMEPAD_BUTTON_INTENTS) if (pad.pressed(btn)) held.add(btn);
      padPrev.set(key, held);
      repeat.set(key, heldRepeat(pad.dir));
    };
    if (padKeys.length > 0) {
      const pads = sampleGamepads();
      for (const key of padKeys) {
        const pad = readGamepad(Number(key.slice(3)), pads);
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
      const handoff = hooksRef.current.handoff?.();
      if (handoff?.handledKey === e) return;
      for (const layout of ['primary', 'secondary'] as const) {
        const key = `kb:${layout}`;
        const owner = owners.get(key);
        if (owner === undefined || !isActive(owner)) continue;
        const intent = mapKeyToIntent(e.key, layout, e.code);
        if (!intent || !accepts(owner, intent, e.key)) continue;
        if (intent === 'confirm' && (e.key === 'Enter' || e.key === ' ') && hooksRef.current.yieldsNativeConfirm?.(owner)) return;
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
        hooksRef.current.onRelease?.(armed.owner, armed.intent);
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
        const pad = readGamepad(Number(key.slice(3)), pads);
        if (!pad) {
          repeat.set(key, REPEAT_IDLE);
          padPrev.delete(key);
          armedPad.delete(key);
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
        for (const [btn, intent] of GAMEPAD_BUTTON_INTENTS) {
          if (!pad.pressed(btn)) {
            if (armed.delete(btn)) hooksRef.current.onRelease?.(owner, intent);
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

export const toNavRect = (el: Element): NavRect => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
};

export interface NavPointerMove {
  readonly clientX: number;
  readonly clientY: number;
  readonly pointerType?: string;
}

/** Real hover travel. A touch drag is a scroll gesture and never moves the cursor. */
export function isHoverMove(e: NavPointerMove): boolean {
  return e.pointerType !== 'touch' && notePointerMove(e.clientX, e.clientY);
}
