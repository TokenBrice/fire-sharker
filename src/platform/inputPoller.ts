/**
 * Platform input poller: keyboard + Standard-mapping gamepad → per-pilot sim
 * input bitmasks.
 *
 * - BOMB / SWAP / ACTIVE / AUTOFIRE_TOGGLE are event-latched on their rising
 *   edge and OR-ed into the next `consumeTickInput()`, so a press+release that
 *   happens entirely between two sim ticks is never dropped (deathbomb window).
 * - `clearHeldUntilRelease()` (window blur / pause resume) drops every held
 *   key/button and suppresses them until they are physically released.
 * - 2P requires two distinct input sources (keyboard + pad, or two pads);
 *   two pilots on one keyboard is rejected explicitly.
 *
 * Platform layer only — the deterministic sim never imports this module.
 */
import { INPUT_BIT } from '@sim/constants';
import type { UserSettingsSave } from '../content/saveTypes';

export { INPUT_BIT as PLATFORM_INPUT_BIT };

export const ALL_SIM_INPUT_BITS =
  INPUT_BIT.UP |
  INPUT_BIT.DOWN |
  INPUT_BIT.LEFT |
  INPUT_BIT.RIGHT |
  INPUT_BIT.FIRE |
  INPUT_BIT.FOCUS |
  INPUT_BIT.BOMB |
  INPUT_BIT.SWAP |
  INPUT_BIT.ACTIVE |
  INPUT_BIT.AUTOFIRE_TOGGLE;

/** Bits that are latched on press rather than read as held state. */
export const EDGE_LATCH_MASK =
  INPUT_BIT.BOMB |
  INPUT_BIT.SWAP |
  INPUT_BIT.ACTIVE |
  INPUT_BIT.AUTOFIRE_TOGGLE;

export type PilotIndex = 0 | 1;

export type InputAction =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'fire'
  | 'focus'
  | 'bomb'
  | 'swap'
  | 'active'
  | 'autofireToggle'
  | 'pause';

export type KeyBindings = Readonly<Record<InputAction, readonly string[]>>;

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  up: ['ArrowUp', 'KeyW'],
  down: ['ArrowDown', 'KeyS'],
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  fire: ['KeyZ', 'KeyJ', 'Space'],
  focus: ['ShiftLeft', 'ShiftRight'],
  bomb: ['KeyX', 'KeyK'],
  swap: ['KeyC', 'KeyL'],
  active: ['KeyV', 'KeyE'],
  autofireToggle: ['KeyT', 'Tab'],
  pause: ['Escape', 'KeyP'],
};

const ACTION_BITS: Readonly<Record<Exclude<InputAction, 'pause'>, number>> = {
  up: INPUT_BIT.UP,
  down: INPUT_BIT.DOWN,
  left: INPUT_BIT.LEFT,
  right: INPUT_BIT.RIGHT,
  fire: INPUT_BIT.FIRE,
  focus: INPUT_BIT.FOCUS,
  bomb: INPUT_BIT.BOMB,
  swap: INPUT_BIT.SWAP,
  active: INPUT_BIT.ACTIVE,
  autofireToggle: INPUT_BIT.AUTOFIRE_TOGGLE,
};

/* Standard-mapping & Linux raw-evdev gamepad */
export interface GamepadLike {
  readonly index: number;
  readonly connected: boolean;
  readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[];
  readonly axes: readonly number[];
  readonly mapping?: string;
  readonly id?: string;
}

export const DEFAULT_STICK_DEADZONE = 0.15;
export const MAX_STICK_DEADZONE = 0.95;
export const ANALOG_TRIGGER_THRESHOLD = 0.15;
export const ANALOG_TRIGGER_RELEASE_THRESHOLD = 0.10;
export const GAMEPAD_PAUSE_BUTTON = 9;
export const RAW_GAMEPAD_PAUSE_BUTTON = 7;

function clampDeadzone(deadzone: number): number {
  if (!Number.isFinite(deadzone)) return DEFAULT_STICK_DEADZONE;
  return Math.max(0, Math.min(MAX_STICK_DEADZONE, deadzone));
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: unknown; isContentEditable?: unknown; closest?: unknown };
  if (el.isContentEditable === true) return true;
  if (typeof el.tagName === 'string') {
    const tag = el.tagName.toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  }
  if (typeof el.closest === 'function') {
    if ((el.closest as (selector: string) => unknown)('[contenteditable=""], [contenteditable="true"]')) return true;
  }
  return false;
}

const XBOX_RAW_VENDOR_RE = /(?:^|[^0-9a-f])045e(?:[^0-9a-f]|$)/i;
const XBOX_RAW_TOKEN_RE = /\bx-?box\b|\bxpad\b|\bxinput\b/i;

/**
 * Strictly identifies Linux raw-evdev Xbox pads (`xpad`/`xone`, `mapping !== 'standard'`).
 * Requires BOTH the Linux xpad axis/button geometry (`axes.length >= 8` and 11 or 15 buttons)
 * AND a strict Microsoft vendor ID (`045e`) or whole-word Xbox/xpad/xinput token in `pad.id`.
 * Generic 8-axis/15-button Android/8BitDo/SteelSeries HID pads, 6-axis DirectInput pads,
 * and DualShock/DualSense raw pads return `false` so they safely use the standard button
 * table and never calibrate right-stick axes as triggers or map button 7 to Pause.
 */
export function isLinuxXboxRawPad(
  pad: Pick<GamepadLike, 'axes' | 'buttons'> & { readonly mapping?: string | undefined; readonly id?: string | undefined },
): boolean {
  if (pad.mapping === undefined || pad.mapping === 'standard') return false;
  const btnLen = pad.buttons.length;
  if (pad.axes.length < 8 || (btnLen !== 11 && btnLen !== 15)) return false;
  const id = pad.id;
  if (!id) return false;
  return XBOX_RAW_VENDOR_RE.test(id) || XBOX_RAW_TOKEN_RE.test(id);
}

const STANDARD_GAMEPAD_BUTTON_BITS: Readonly<Record<number, number>> = {
  12: INPUT_BIT.UP,
  13: INPUT_BIT.DOWN,
  14: INPUT_BIT.LEFT,
  15: INPUT_BIT.RIGHT,
  0: INPUT_BIT.FIRE,
  7: INPUT_BIT.FIRE,
  4: INPUT_BIT.FOCUS,
  5: INPUT_BIT.FOCUS,
  6: INPUT_BIT.FOCUS,
  1: INPUT_BIT.BOMB,
  2: INPUT_BIT.BOMB,
  3: INPUT_BIT.ACTIVE,
  8: INPUT_BIT.ACTIVE,
  10: INPUT_BIT.ACTIVE,
};

/**
 * Linux raw-evdev Xbox (`xpad`/`xone`) button map (11- and 15-button layouts).
 * D-pad directions come strictly from hat `axes[6..7]` — standard `buttons[12..15]` are
 * omitted because 15-button Xbox 360 Wireless Receivers also report D-pad on `buttons[11..14]`
 * (L/R/U/D), which would cause opposing `UP|DOWN` cancellation and scrambled directions.
 * Raw L3 (`buttons[9]`) maps to `ACTIVE` to match `OptionsOverlay.tsx` (`Y / VIEW / L3`).
 */
const RAW_GAMEPAD_BUTTON_BITS: Readonly<Record<number, number>> = {
  0: INPUT_BIT.FIRE,
  1: INPUT_BIT.BOMB,
  2: INPUT_BIT.BOMB,
  3: INPUT_BIT.ACTIVE,
  4: INPUT_BIT.FOCUS,
  5: INPUT_BIT.FOCUS,
  6: INPUT_BIT.ACTIVE,
  9: INPUT_BIT.ACTIVE,
};

const TRIGGER_CAL_LT = 1 << 0;
const TRIGGER_CAL_RT = 1 << 1;

/* 2P input sources */
export type InputSource = 'keyboard' | `gamepad:${number}`;

/** A pilot's source; `'none'` = the assigned gamepad was hot-unplugged mid-combat. */
export type PilotInputSource = InputSource | 'none';

export type CoopValidationReason = 'ok' | 'shared_keyboard_unsupported' | 'missing_p2_source';

export interface CoopValidation {
  readonly valid: boolean;
  readonly reason: CoopValidationReason;
  readonly p1Source: PilotInputSource;
  readonly p2Source: InputSource | null;
}

export interface InputPollerOptions {
  /** Injectable for DOM-free unit tests; defaults to `navigator.getGamepads()`. */
  readonly getGamepads?: () => readonly (GamepadLike | null)[];
  readonly deadzone?: number;
  readonly bindings?: KeyBindings;
  /** Swap the auto-assigned P1/P2 sources (e.g. P1 on gamepad, P2 on keyboard). */
  readonly swapP1P2?: boolean;
  readonly now?: () => number;
  readonly onPauseToggle?: () => void;
  readonly onCoopValidationChange?: (validation: CoopValidation) => void;
}

export function gamepadIndexOf(source: InputSource): number | null {
  return source.startsWith('gamepad:') ? Number(source.slice('gamepad:'.length)) : null;
}

const defaultNow = (): number =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();

const defaultGetGamepads = (): readonly (GamepadLike | null)[] => {
  try {
    return typeof navigator !== 'undefined' ? navigator.getGamepads?.() ?? [] : [];
  } catch {
    // Permissions Policy can deny the Gamepad API even when it exists.
    return [];
  }
};

function readPadButtons(pad: GamepadLike, useStandardTriggerHysteresis: boolean, prevRaw: number): number {
  let mask = 0;
  for (let i = 0; i < pad.buttons.length && i < 32; i++) {
    const button = pad.buttons[i];
    if (!button) continue;
    if (useStandardTriggerHysteresis && (i === 6 || i === 7)) {
      const val = Number.isFinite(button.value) ? button.value : 0;
      if (val === 0) {
        if (button.pressed) mask |= 1 << i;
      } else {
        const wasHeld = (prevRaw & (1 << i)) !== 0;
        const threshold = wasHeld ? ANALOG_TRIGGER_RELEASE_THRESHOLD : ANALOG_TRIGGER_THRESHOLD;
        if (val >= threshold) mask |= 1 << i;
      }
    } else if (button.pressed || button.value > 0.5) {
      mask |= 1 << i;
    }
  }
  return mask;
}

function sameValidation(a: CoopValidation | null, b: CoopValidation): boolean {
  return (
    a !== null &&
    a.valid === b.valid &&
    a.reason === b.reason &&
    a.p1Source === b.p1Source &&
    a.p2Source === b.p2Source
  );
}

export class InputPoller {
  private readonly keyToActions = new Map<string, readonly InputAction[]>();
  private deadzone: number;
  private readonly getGamepads: () => readonly (GamepadLike | null)[];
  private readonly now: () => number;
  private readonly onPauseToggle: (() => void) | undefined;
  private readonly onCoopValidationChange: ((validation: CoopValidation) => void) | undefined;

  private swapP1P2: boolean;
  private mode: 'solo' | 'coop' = 'coop';
  private combatCaptureEnabled = true;
  private combatSourceLock = false;
  private p1Source: PilotInputSource = 'keyboard';
  private p2Source: InputSource | null = null;
  private lastValidation: CoopValidation | null = null;
  /** Pad index → pilot that lost it during a combat-source lock (restored on re-plug). */
  private readonly lostPads = new Map<number, PilotIndex>();

  private touchHeld = 0;
  private readTouchDirection: (() => number) | undefined;
  private touchEdges = 0;
  /** Touch edge bits suppressed until released. */
  private touchSuppressed = 0;
  private readonly heldCodes = new Set<string>();
  private readonly heldPauseCodes = new Set<string>();
  private readonly suppressedCodes = new Set<string>();
  private readonly knownPads = new Set<number>();
  /** Previous sampled unsuppressed button-index bitmask per pad (for rising edges). */
  private readonly padPrevButtons = new Map<number, number>();
  /** Previous sampled raw physical button-index bitmask per pad (for trigger hysteresis & suppression). */
  private readonly padPrevRawButtons = new Map<number, number>();
  /** Button-index bitmask suppressed until released, per pad. */
  private readonly padSuppressedButtons = new Map<number, number>();
  /** Latest held sim-bitmask per pad (buttons + stick + raw axes). */
  private readonly padHeld = new Map<number, number>();
  /** Per-pad raw-evdev trigger calibration bitmask (bit 0 = LT axes[2], bit 1 = RT axes[5] seen < -0.5). */
  private readonly padTriggerCalibrated = new Map<number, number>();
  /** Previous sampled Xbox raw axis-derived sim bits per pad (FOCUS | FIRE | UP | DOWN | LEFT | RIGHT). */
  private readonly padPrevRawAxisBits = new Map<number, number>();
  /** Suppressed Xbox raw axis-derived sim bits until released, per pad. */
  private readonly padSuppressedAxisBits = new Map<number, number>();
  private readonly padMaps = [
    this.padPrevButtons, this.padPrevRawButtons, this.padSuppressedButtons, this.padHeld,
    this.padTriggerCalibrated, this.padPrevRawAxisBits, this.padSuppressedAxisBits,
  ];
  private readonly latchedEdges: [number, number] = [0, 0];
  private lastInputEventMs = -1;
  private target: Window | null = null;

  constructor(opts: InputPollerOptions = {}) {
    this.getGamepads = opts.getGamepads ?? defaultGetGamepads;
    this.now = opts.now ?? defaultNow;
    this.deadzone = clampDeadzone(opts.deadzone ?? DEFAULT_STICK_DEADZONE);
    this.swapP1P2 = opts.swapP1P2 ?? false;
    this.onPauseToggle = opts.onPauseToggle;
    this.onCoopValidationChange = opts.onCoopValidationChange;
    this.setKeyBindings(opts.bindings ?? DEFAULT_KEY_BINDINGS);
    this.reassignSources();
  }

  /* ------------------------------------------------------------ */
  /* Configuration                                                 */
  /* ------------------------------------------------------------ */

  /** Accepts `UserSettingsSave['keyBindings']`; missing actions fall back to defaults. */
  setKeyBindings(bindings: UserSettingsSave['keyBindings'] | Readonly<Partial<Record<InputAction, readonly string[]>>>): void {
    const merged: Record<InputAction, readonly string[]> = { ...DEFAULT_KEY_BINDINGS };
    for (const action of Object.keys(DEFAULT_KEY_BINDINGS) as InputAction[]) {
      const codes = bindings[action];
      if (codes && codes.length > 0) merged[action] = codes;
    }
    this.keyToActions.clear();
    for (const action of Object.keys(merged) as InputAction[]) {
      for (const code of merged[action]) {
        const existing = this.keyToActions.get(code);
        this.keyToActions.set(code, existing ? [...existing, action] : [action]);
      }
    }
  }

  /** Solo touch controls share replay bits with the physical controls. Null cancels pending taps. */
  setTouchMask(mask: number | null, readDirection?: () => number): void {
    if (mask === null || !this.combatCaptureEnabled || this.mode !== 'solo') {
      this.readTouchDirection = undefined;
      this.touchHeld = 0;
      this.touchEdges = 0;
      this.touchSuppressed = 0;
      return;
    }
    const pressed = mask & ~this.touchHeld;
    this.touchEdges |= pressed & EDGE_LATCH_MASK;
    if (pressed) this.lastInputEventMs = this.now();
    this.touchHeld = mask;
    this.touchSuppressed &= mask;
    this.readTouchDirection = readDirection;
  }

  setDeadzone(deadzone: number): void {
    this.deadzone = clampDeadzone(deadzone);
  }

  setSwapP1P2(swapped: boolean): void {
    const changed = swapped !== this.swapP1P2;
    this.swapP1P2 = swapped;
    if (this.sourceLockActive()) {
      if (!changed) return;
      const p1 = this.p1Source;
      this.p1Source = this.p2Source ?? 'none';
      this.p2Source = p1 === 'none' ? null : p1;
      for (const [index, owner] of this.lostPads) this.lostPads.set(index, owner === 0 ? 1 : 0);
    } else {
      this.reassignSources();
    }
    this.emitValidation();
  }

  /**
   * In `'solo'` mode, P1 receives inputs from keyboard AND all connected gamepads
   * so controllers shifted to OS slot 2+ by virtual Linux HID devices work seamlessly.
   * In `'coop'` mode, P1 and P2 strictly read their distinct assigned sources.
   */
  setMode(mode: 'solo' | 'coop'): void {
    if (this.mode !== mode) this.setTouchMask(null);
    this.mode = mode;
  }

  /**
   * While `false` (Title / Flight Deck / Pause / Refit Bay menus), Pause & hot-plug remain
   * active, but combat edges (BOMB/SWAP/ACTIVE/AUTOFIRE) are not latched and menu
   * keys like Space/Tab are not preventDefault-swallowed.
   */
  setCombatCaptureEnabled(enabled: boolean): void {
    if (this.combatCaptureEnabled === enabled) return;
    this.combatCaptureEnabled = enabled;
    if (!enabled) this.clearHeldUntilRelease();
  }

  /**
   * While locked (live 2P combat), hot-plug never reshuffles the pair: a disconnected pad
   * only blanks its own pilot's source and a re-plugged pad returns to that pilot. Unlocking
   * restores the normal menu auto-assignment.
   */
  setCombatSourceLock(locked: boolean): void {
    if (this.combatSourceLock === locked) return;
    this.combatSourceLock = locked;
    if (locked) return;
    this.lostPads.clear();
    this.reassignSources();
    this.emitValidation();
  }

  /* ------------------------------------------------------------ */
  /* DOM wiring                                                    */
  /* ------------------------------------------------------------ */

  attach(target: Window): void {
    this.detach();
    this.target = target;
    target.addEventListener('keydown', this.handleKeyDownEvent);
    target.addEventListener('keyup', this.handleKeyUpEvent);
    target.addEventListener('blur', this.handleBlur);
    target.addEventListener('gamepadconnected', this.handleGamepadEvent);
    target.addEventListener('gamepaddisconnected', this.handleGamepadEvent);
  }

  detach(): void {
    this.heldCodes.clear();
    this.heldPauseCodes.clear();
    this.suppressedCodes.clear();
    this.setTouchMask(null);
    this.latchedEdges.fill(0);
    const target = this.target;
    if (!target) return;
    target.removeEventListener('keydown', this.handleKeyDownEvent);
    target.removeEventListener('keyup', this.handleKeyUpEvent);
    target.removeEventListener('blur', this.handleBlur);
    target.removeEventListener('gamepadconnected', this.handleGamepadEvent);
    target.removeEventListener('gamepaddisconnected', this.handleGamepadEvent);
    this.target = null;
  }

  private readonly handleKeyDownEvent = (event: KeyboardEvent): void => {
    if (event.repeat) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code !== 'Escape' && isEditableTarget(event.target)) return;
    // A fresh DOM press proves the previous key was released, even if blur swallowed keyup.
    this.suppressedCodes.delete(event.code);
    this.heldPauseCodes.delete(event.code);
    const actions = this.keyToActions.get(event.code);
    if (actions) {
      const isPauseOnly = actions.every((a) => a === 'pause');
      if (this.combatCaptureEnabled || isPauseOnly) event.preventDefault();
    }
    this.onKeyDown(event.code);
  };

  private readonly handleKeyUpEvent = (event: KeyboardEvent): void => {
    this.onKeyUp(event.code);
  };

  private readonly handleBlur = (): void => {
    this.clearHeldUntilRelease();
  };

  private readonly handleGamepadEvent = (): void => {
    this.update();
  };

  /* ------------------------------------------------------------ */
  /* Keyboard events (public so non-DOM hosts / tests can drive them) */
  /* ------------------------------------------------------------ */

  onKeyDown(code: string): void {
    if (this.heldCodes.has(code) || this.suppressedCodes.has(code)) return;
    const actions = this.keyToActions.get(code);
    if (!actions) return;
    let hasPause = false;
    let hasCombat = false;
    let edgeBits = 0;
    for (const action of actions) {
      if (action === 'pause') {
        hasPause = true;
        continue;
      }
      hasCombat = true;
      const bit = ACTION_BITS[action];
      if ((EDGE_LATCH_MASK & bit) !== 0) edgeBits |= bit;
    }
    const wasCapturing = this.combatCaptureEnabled;
    if (hasPause) {
      if (this.heldPauseCodes.has(code)) return;
      this.heldPauseCodes.add(code);
      this.onPauseToggle?.();
    }
    if (!hasCombat || !wasCapturing || !this.combatCaptureEnabled) {
      if (!hasPause) this.suppressedCodes.add(code);
      return;
    }
    this.heldCodes.add(code);
    this.lastInputEventMs = this.now();
    if (edgeBits !== 0) {
      const pilot = this.pilotForSource('keyboard');
      if (pilot !== null) this.latchedEdges[pilot] |= edgeBits;
    }
  }

  onKeyUp(code: string): void {
    if (code === 'MetaLeft' || code === 'MetaRight') this.clearHeldUntilRelease();
    this.heldCodes.delete(code);
    this.heldPauseCodes.delete(code);
    this.suppressedCodes.delete(code);
  }

  /**
   * Drop every held key/button and suppress each one until it is released, so
   * a key held across a blur/pause-resume cannot stick or leak into the sim.
   */
  clearHeldUntilRelease(): void {
    this.setTouchMask(null);
    for (const code of this.heldCodes) this.suppressedCodes.add(code);
    this.heldCodes.clear();
    this.latchedEdges[0] = 0;
    this.latchedEdges[1] = 0;
    const liveByIndex = new Map<number, GamepadLike>();
    for (const pad of this.getGamepads()) {
      if (pad && pad.connected) liveByIndex.set(pad.index, pad);
    }
    const indices = new Set<number>([...this.knownPads, ...liveByIndex.keys()]);
    for (const index of indices) {
      const pad = liveByIndex.get(index);
      let liveRaw = 0;
      let liveAxes = 0;
      if (pad) {
        const isXboxRaw = isLinuxXboxRawPad(pad);
        const prevRaw = this.padPrevRawButtons.get(index) ?? 0;
        liveRaw = readPadButtons(pad, !isXboxRaw, prevRaw);
        this.padPrevRawButtons.set(index, liveRaw);
        if (isXboxRaw) {
          liveAxes = this.readRawTriggerAndHatBits(pad);
          this.padPrevRawAxisBits.set(index, liveAxes);
        }
      }
      const pressed = (this.padPrevButtons.get(index) ?? 0) | (this.padPrevRawButtons.get(index) ?? 0) | liveRaw;
      this.padSuppressedButtons.set(index, (this.padSuppressedButtons.get(index) ?? 0) | pressed);
      this.padPrevButtons.set(index, 0);
      const heldRawAxes = (this.padPrevRawAxisBits.get(index) ?? 0) | liveAxes;
      this.padSuppressedAxisBits.set(index, (this.padSuppressedAxisBits.get(index) ?? 0) | heldRawAxes);
      this.padHeld.set(index, 0);
    }
  }

  /**
   * Stage entry: drop BOMB / SWAP / ACTIVE / AUTOFIRE presses made while the stage was loading, and
   * suppress the ones still held until release, so none fires on the first tick. Held directions,
   * fire and focus carry over.
   */
  suppressHeldEdges(): void {
    this.latchedEdges.fill(0);
    this.touchEdges = 0;
    this.touchSuppressed = this.touchHeld & EDGE_LATCH_MASK;
    for (const code of this.heldCodes) {
      if (!this.keyToActions.get(code)?.some((a) => a !== 'pause' && (ACTION_BITS[a] & EDGE_LATCH_MASK) !== 0)) continue;
      this.heldCodes.delete(code);
      this.suppressedCodes.add(code);
    }
    for (const pad of this.getGamepads()) {
      if (!pad?.connected) continue;
      const isXboxRaw = isLinuxXboxRawPad(pad);
      const buttonBits = isXboxRaw ? RAW_GAMEPAD_BUTTON_BITS : STANDARD_GAMEPAD_BUTTON_BITS;
      const raw = readPadButtons(pad, !isXboxRaw, this.padPrevRawButtons.get(pad.index) ?? 0);
      let edges = 0;
      for (let button = 0; button < 32; button++) {
        if (((buttonBits[button] ?? 0) & EDGE_LATCH_MASK) !== 0) edges |= raw & (1 << button);
      }
      this.padSuppressedButtons.set(pad.index, (this.padSuppressedButtons.get(pad.index) ?? 0) | edges);
      this.padPrevButtons.set(pad.index, (this.padPrevButtons.get(pad.index) ?? 0) & ~edges);
      this.padHeld.set(pad.index, (this.padHeld.get(pad.index) ?? 0) & ~EDGE_LATCH_MASK);
    }
  }

  /* ------------------------------------------------------------ */
  /* Gamepad sampling                                              */
  /* ------------------------------------------------------------ */

  /** Frame pump: sample pads, detect hot-plug, and latch button edges. */
  update(): void {
    this.pollGamepads();
  }

  private pollGamepads(): void {
    const pads = this.getGamepads();
    const seen = new Set<number>();
    for (const pad of pads) if (pad && pad.connected) seen.add(pad.index);
    // A live clear can suppress a pad that disconnects before its first poll.
    for (const map of this.padMaps) {
      for (const index of map.keys()) if (!seen.has(index)) map.delete(index);
    }
    let hotPlugged = false;
    const locked = this.sourceLockActive();
    for (const index of this.knownPads) {
      if (seen.has(index)) continue;
      this.knownPads.delete(index);
      if (locked) this.onPadDisconnected(index);
      hotPlugged = true;
    }
    // Restore known owners before a different pad can take their vacant seat.
    if (locked) {
      for (const index of seen) {
        if (!this.knownPads.has(index) && this.lostPads.has(index)) {
          this.onPadConnected(index);
          this.knownPads.add(index);
          hotPlugged = true;
        }
      }
    }
    for (const index of seen) {
      if (this.knownPads.has(index)) continue;
      this.knownPads.add(index);
      if (locked) this.onPadConnected(index);
      hotPlugged = true;
    }
    if (hotPlugged && !locked) this.reassignSources(pads);
    let pauseRequested = false;
    for (const pad of pads) {
      if (pad?.connected && this.samplePad(pad)) pauseRequested = true;
    }
    if (hotPlugged) this.emitValidation();
    if (pauseRequested) this.onPauseToggle?.();
  }

  private samplePad(pad: GamepadLike): boolean {
    const isXboxRaw = isLinuxXboxRawPad(pad);
    const buttonBits = isXboxRaw ? RAW_GAMEPAD_BUTTON_BITS : STANDARD_GAMEPAD_BUTTON_BITS;
    const prevRaw = this.padPrevRawButtons.get(pad.index) ?? 0;
    const raw = readPadButtons(pad, !isXboxRaw, prevRaw);
    this.padPrevRawButtons.set(pad.index, raw);
    const suppressed = this.padSuppressedButtons.get(pad.index) ?? 0;
    const pressed = raw & ~suppressed;
    // Releasing a suppressed button lifts its suppression.
    this.padSuppressedButtons.set(pad.index, suppressed & raw);
    const previous = this.padPrevButtons.get(pad.index) ?? 0;
    const rising = pressed & ~previous;
    this.padPrevButtons.set(pad.index, pressed);

    let held = 0;
    let edgeBits = 0;
    let pauseRequested = false;
    const pauseButton = isXboxRaw ? RAW_GAMEPAD_PAUSE_BUTTON : GAMEPAD_PAUSE_BUTTON;
    for (let button = 0; button < 32; button++) {
      if ((pressed & (1 << button)) === 0) continue;
      held |= buttonBits[button] ?? 0;
      if ((rising & (1 << button)) !== 0) {
        if (button === pauseButton) {
          pauseRequested = true;
        } else {
          edgeBits |= buttonBits[button] ?? 0;
        }
      }
    }

    let activeRawAxisBits = 0;
    if (isXboxRaw) {
      const rawAxisBits = this.readRawTriggerAndHatBits(pad);
      const suppressedAxes = this.padSuppressedAxisBits.get(pad.index) ?? 0;
      activeRawAxisBits = rawAxisBits & ~suppressedAxes;
      this.padSuppressedAxisBits.set(pad.index, suppressedAxes & rawAxisBits);
      this.padPrevRawAxisBits.set(pad.index, rawAxisBits);
    }

    if (!this.combatCaptureEnabled) {
      this.padHeld.set(pad.index, 0);
      return pauseRequested;
    }
    held |= this.readAxes(pad.axes) | activeRawAxisBits;
    this.padHeld.set(pad.index, held);

    if (rising !== 0) this.lastInputEventMs = this.now();
    edgeBits &= EDGE_LATCH_MASK;
    if (edgeBits !== 0) {
      const pilot = this.pilotForSource(`gamepad:${pad.index}`);
      if (pilot !== null) this.latchedEdges[pilot] |= edgeBits;
    }
    return pauseRequested;
  }

  private readAxes(axes: readonly number[]): number {
    const x = axes[0] ?? 0;
    const y = axes[1] ?? 0;
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.hypot(x, y) <= this.deadzone) return 0;
    // tan(22.5°) bounds each cardinal sector. The intervening 45° sectors use both bits.
    const slope = Math.SQRT2 - 1;
    let bits = 0;
    if (Math.abs(x) > Math.abs(y) * slope) bits |= x < 0 ? INPUT_BIT.LEFT : INPUT_BIT.RIGHT;
    if (Math.abs(y) > Math.abs(x) * slope) bits |= y < 0 ? INPUT_BIT.UP : INPUT_BIT.DOWN;
    return bits;
  }

  private readRawTriggerAndHatBits(pad: GamepadLike): number {
    const axes = pad.axes;
    let cal = this.padTriggerCalibrated.get(pad.index) ?? 0;
    const ltVal = axes.length > 2 ? axes[2] : undefined;
    const rtVal = axes.length > 5 ? axes[5] : undefined;
    if (ltVal !== undefined && Number.isFinite(ltVal) && ltVal < -0.5) cal |= TRIGGER_CAL_LT;
    if (rtVal !== undefined && Number.isFinite(rtVal) && rtVal < -0.5) cal |= TRIGGER_CAL_RT;
    if (cal !== 0) this.padTriggerCalibrated.set(pad.index, cal);

    let bits = 0;
    if (ltVal !== undefined && Number.isFinite(ltVal)) {
      const ltPressed = (cal & TRIGGER_CAL_LT) !== 0 ? ltVal > -0.65 : ltVal > 0.25;
      if (ltPressed) bits |= INPUT_BIT.FOCUS;
    }
    if (rtVal !== undefined && Number.isFinite(rtVal)) {
      const rtPressed = (cal & TRIGGER_CAL_RT) !== 0 ? rtVal > -0.65 : rtVal > 0.25;
      if (rtPressed) bits |= INPUT_BIT.FIRE;
    }
    const hatX = axes.length > 6 ? axes[6] : undefined;
    const hatY = axes.length > 7 ? axes[7] : undefined;
    if (hatX !== undefined && Number.isFinite(hatX)) {
      if (hatX < -0.5) bits |= INPUT_BIT.LEFT;
      if (hatX > 0.5) bits |= INPUT_BIT.RIGHT;
    }
    if (hatY !== undefined && Number.isFinite(hatY)) {
      if (hatY < -0.5) bits |= INPUT_BIT.UP;
      if (hatY > 0.5) bits |= INPUT_BIT.DOWN;
    }
    return bits;
  }

  /* ------------------------------------------------------------ */
  /* 2P input sources                                              */
  /* ------------------------------------------------------------ */

  getInputSources(): { readonly p1: PilotInputSource; readonly p2: InputSource | null } {
    return { p1: this.p1Source, p2: this.p2Source };
  }

  /** Manual override (user-swappable). Hot-plug events re-run auto-assignment. */
  setInputSources(p1: InputSource, p2: InputSource | null): void {
    this.p1Source = p1;
    this.p2Source = p2;
    this.clearLostPadsForPilot(0);
    if (p2 !== null) this.clearLostPadsForPilot(1);
    this.emitValidation();
  }

  /**
   * 2 pads → P1=gamepad:0 / P2=gamepad:1; 1 pad → P1=keyboard / P2=gamepad:0;
   * no pads → P2 missing. `swapP1P2` flips the pair.
   */
  private reassignSources(connected = this.getGamepads()): void {
    this.knownPads.clear();
    for (const pad of connected) if (pad?.connected) this.knownPads.add(pad.index);
    const pads = [...this.knownPads].sort((a, b) => a - b);
    let p1: PilotInputSource = 'keyboard';
    let p2: InputSource | null = null;
    if (pads.length >= 2) {
      const first = pads[0];
      const second = pads[1];
      if (first !== undefined && second !== undefined) {
        p1 = `gamepad:${first}`;
        p2 = `gamepad:${second}`;
      }
    } else if (pads.length === 1) {
      const only = pads[0];
      if (only !== undefined) p2 = `gamepad:${only}`;
    }
    if (this.swapP1P2 && p2 !== null) {
      this.p1Source = p2;
      this.p2Source = p1;
    } else {
      this.p1Source = p1;
      this.p2Source = p2;
    }
  }

  private clearLostPadsForPilot(pilot: PilotIndex): void {
    for (const [lostIndex, lostOwner] of this.lostPads) {
      if (lostOwner === pilot) this.lostPads.delete(lostIndex);
    }
  }

  /** Under combat lock a re-plugged pad returns to the pilot it was taken from. */
  private onPadConnected(index: number): void {
    const source: InputSource = `gamepad:${index}`;
    const owner = this.lostPads.get(index) ?? null;
    this.lostPads.delete(index);
    const restoreP1 = this.p1Source === 'none' && source !== this.p2Source;
    const restoreP2 = this.p2Source === null && source !== this.p1Source;
    if (owner === 0 && restoreP1) {
      this.p1Source = source;
      this.clearLostPadsForPilot(0);
    } else if (owner === 1 && restoreP2) {
      this.p2Source = source;
      this.clearLostPadsForPilot(1);
    } else if (restoreP1) {
      this.p1Source = source;
      this.clearLostPadsForPilot(0);
    } else if (restoreP2) {
      this.p2Source = source;
      this.clearLostPadsForPilot(1);
    }
  }

  /** Under combat lock only the pilot flying the unplugged pad loses their source. */
  private onPadDisconnected(index: number): void {
    const source: InputSource = `gamepad:${index}`;
    if (this.p1Source === source) {
      this.p1Source = 'none';
      this.lostPads.set(index, 0);
    }
    if (this.p2Source === source) {
      this.p2Source = null;
      this.lostPads.set(index, 1);
    }
  }

  private sourceLockActive(): boolean {
    return this.combatSourceLock && this.mode === 'coop';
  }

  validateCoopInputs(): CoopValidation {
    this.pollGamepads();
    return this.currentValidation();
  }

  private currentValidation(): CoopValidation {
    const p2 = this.p2Source;
    if (this.p1Source === 'none') {
      return { valid: false, reason: 'missing_p2_source', p1Source: 'none', p2Source: p2 };
    }
    if (p2 === null) {
      return { valid: false, reason: 'missing_p2_source', p1Source: this.p1Source, p2Source: null };
    }
    if (this.p1Source === p2) {
      return { valid: false, reason: 'shared_keyboard_unsupported', p1Source: this.p1Source, p2Source: p2 };
    }
    return { valid: true, reason: 'ok', p1Source: this.p1Source, p2Source: p2 };
  }

  private emitValidation(): void {
    const validation = this.currentValidation();
    if (sameValidation(this.lastValidation, validation)) return;
    this.lastValidation = validation;
    if (this.onCoopValidationChange) this.onCoopValidationChange(validation);
  }

  private pilotForSource(source: InputSource): PilotIndex | null {
    if (this.mode === 'solo') {
      if (source === 'keyboard' || gamepadIndexOf(source) !== null) return 0;
      return null;
    }
    if (this.p1Source === source) return 0;
    if (this.p2Source === source) return 1;
    return null;
  }

  private readKeyboardMask(): number {
    let mask = 0;
    for (const code of this.heldCodes) {
      const actions = this.keyToActions.get(code);
      if (!actions) continue;
      for (const action of actions) {
        if (action !== 'pause') mask |= ACTION_BITS[action];
      }
    }
    return mask;
  }

  private readSourceMask(source: PilotInputSource | null): number {
    if (source === null || source === 'none') return 0;
    if (source === 'keyboard') return this.readKeyboardMask();
    const index = gamepadIndexOf(source);
    return index !== null ? (this.padHeld.get(index) ?? 0) : 0;
  }

  /* ------------------------------------------------------------ */
  /* Sim consumption                                               */
  /* ------------------------------------------------------------ */

  /**
   * Called once per sim tick: samples pads, returns the pilot's held mask
   * OR-ed with any edges latched since the previous tick, then clears the latch.
   * Edge-latched bits are therefore reported for at least one tick even if the
   * press was released between ticks; while still physically held they remain
   * set as held state (the sim does its own rising-edge detection).
   */
  consumeTickInput(pilot: PilotIndex = 0): number {
    this.pollGamepads();
    let mask = 0;
    if (this.mode === 'solo') {
      if (pilot === 0) {
        mask = this.readKeyboardMask() | (this.touchHeld & ~this.touchSuppressed) | this.touchEdges;
        this.touchEdges = 0;
        // Consume bounded relative travel once per local tick, even on catch-up frames.
        if (this.readTouchDirection) {
          const dir = this.readTouchDirection();
          if (dir !== 0) {
            mask |= dir;
            this.lastInputEventMs = this.now();
          }
        }
        for (const held of this.padHeld.values()) {
          mask |= held;
        }
      }
    } else {
      const source = pilot === 0 ? this.p1Source : this.p2Source;
      mask = this.readSourceMask(source);
    }
    mask |= this.latchedEdges[pilot];
    this.latchedEdges[pilot] = 0;
    return mask;
  }

  /** Timestamp (ms) of the most recent hardware key/button press; -1 before any. */
  getLastInputEventMs(): number {
    return this.lastInputEventMs;
  }
}
