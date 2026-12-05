import { describe, expect, it, vi } from 'vitest';
import {
  ALL_SIM_INPUT_BITS,
  DEFAULT_STICK_DEADZONE,
  EDGE_LATCH_MASK,
  InputPoller,
  PLATFORM_INPUT_BIT,
  type GamepadLike,
  type InputPollerOptions,
  type KeyBindings,
} from '../../src/platform/inputPoller';

const { UP, DOWN, LEFT, RIGHT, FIRE, FOCUS, BOMB, SWAP, ACTIVE, AUTOFIRE_TOGGLE } = PLATFORM_INPUT_BIT;

const PAD_BUTTON_COUNT = 17;

function makePad(index: number, pressed: readonly number[] = [], axes: readonly number[] = [0, 0]): GamepadLike {
  const buttons = Array.from({ length: PAD_BUTTON_COUNT }, (_, i) => ({
    pressed: pressed.includes(i),
    value: pressed.includes(i) ? 1 : 0,
  }));
  return { index, connected: true, buttons, axes };
}

type HarnessOptions = Omit<
  InputPollerOptions,
  'getGamepads' | 'now' | 'onPauseToggle' | 'onCoopValidationChange'
>;

function makeHarness(options: HarnessOptions = {}) {
  let pads: (GamepadLike | null)[] = [];
  let clock = 100;
  const pause = vi.fn();
  const coop = vi.fn();
  const poller = new InputPoller({
    ...options,
    getGamepads: () => pads,
    now: () => clock,
    onPauseToggle: pause,
    onCoopValidationChange: coop,
  });
  return {
    poller,
    pause,
    coop,
    setPads(next: (GamepadLike | null)[]): void {
      pads = next;
    },
    tick(ms = 1): void {
      clock += ms;
    },
    clock(): number {
      return clock;
    },
  };
}

function makeFakeWindow() {
  const listeners = new Map<string, Set<(event: never) => void>>();
  const target = {
    addEventListener(type: string, listener: (event: never) => void): void {
      const set = listeners.get(type) ?? new Set();
      set.add(listener);
      listeners.set(type, set);
    },
    removeEventListener(type: string, listener: (event: never) => void): void {
      listeners.get(type)?.delete(listener);
    },
  };
  const dispatch = (type: string, event?: unknown): void => {
    for (const listener of listeners.get(type) ?? []) listener(event as never);
  };
  const listenerCount = (type: string): number => listeners.get(type)?.size ?? 0;
  return { target: target as unknown as Window, dispatch, listenerCount };
}

describe('InputPoller — bit layout', () => {
  it('matches the sim INPUT_BIT layout and edge-latch set exactly', () => {
    expect(PLATFORM_INPUT_BIT).toEqual({
      UP: 1 << 0,
      DOWN: 1 << 1,
      LEFT: 1 << 2,
      RIGHT: 1 << 3,
      FIRE: 1 << 4,
      FOCUS: 1 << 5,
      BOMB: 1 << 6,
      SWAP: 1 << 7,
      ACTIVE: 1 << 8,
      AUTOFIRE_TOGGLE: 1 << 9,
    });
    expect(ALL_SIM_INPUT_BITS).toBe(0x3ff);
    expect(EDGE_LATCH_MASK).toBe(BOMB | SWAP | ACTIVE | AUTOFIRE_TOGGLE);
    expect(DEFAULT_STICK_DEADZONE).toBe(0.25);
  });
});

describe('InputPoller — keyboard bindings', () => {
  it('maps default solo/P1 bindings to sim bits', () => {
    const h = makeHarness();
    const cases: ReadonlyArray<readonly [string, number]> = [
      ['ArrowUp', UP],
      ['KeyW', UP],
      ['ArrowDown', DOWN],
      ['KeyS', DOWN],
      ['ArrowLeft', LEFT],
      ['KeyA', LEFT],
      ['ArrowRight', RIGHT],
      ['KeyD', RIGHT],
      ['KeyZ', FIRE],
      ['KeyJ', FIRE],
      ['Space', FIRE],
      ['ShiftLeft', FOCUS],
      ['ShiftRight', FOCUS],
      ['KeyX', BOMB],
      ['KeyK', BOMB],
      ['KeyC', SWAP],
      ['KeyL', SWAP],
      ['KeyV', ACTIVE],
      ['KeyE', ACTIVE],
      ['KeyT', AUTOFIRE_TOGGLE],
      ['Tab', AUTOFIRE_TOGGLE],
    ];
    for (const [code, bit] of cases) {
      h.poller.onKeyDown(code);
      expect(h.poller.consumeTickInput(), code).toBe(bit);
      h.poller.onKeyUp(code);
      expect(h.poller.consumeTickInput(), `${code} released`).toBe(0);
    }
  });

  it('ORs simultaneously held keys', () => {
    const h = makeHarness();
    h.poller.onKeyDown('ArrowUp');
    h.poller.onKeyDown('KeyD');
    h.poller.onKeyDown('KeyZ');
    h.poller.onKeyDown('ShiftLeft');
    expect(h.poller.consumeTickInput()).toBe(UP | RIGHT | FIRE | FOCUS);
    expect(h.poller.consumeTickInput()).toBe(UP | RIGHT | FIRE | FOCUS);
  });

  it('supports custom remapping via setKeyBindings(UserSettingsSave.keyBindings)', () => {
    const h = makeHarness();
    h.poller.setKeyBindings({ bomb: ['KeyQ'], fire: ['KeyF'] });
    h.poller.onKeyDown('KeyQ');
    h.poller.onKeyDown('KeyF');
    expect(h.poller.consumeTickInput()).toBe(BOMB | FIRE);
    h.poller.onKeyUp('KeyQ');
    h.poller.onKeyUp('KeyF');
    h.poller.onKeyDown('KeyX');
    expect(h.poller.consumeTickInput()).toBe(0);
    h.poller.onKeyUp('KeyX');
    // Unmapped actions and empty arrays fall back to defaults.
    h.poller.onKeyDown('KeyC');
    expect(h.poller.consumeTickInput()).toBe(SWAP);
  });

  it('can be constructed with custom bindings', () => {
    const bindings: KeyBindings = {
      up: ['KeyI'],
      down: ['KeyK'],
      left: ['KeyJ'],
      right: ['KeyL'],
      fire: ['KeyZ'],
      focus: ['ShiftLeft'],
      bomb: ['KeyX'],
      swap: ['KeyC'],
      active: ['KeyV'],
      autofireToggle: ['KeyT'],
      pause: ['Escape'],
    };
    const h = makeHarness({ bindings });
    h.poller.onKeyDown('KeyI');
    expect(h.poller.consumeTickInput()).toBe(UP);
    h.poller.onKeyDown('ArrowUp');
    expect(h.poller.consumeTickInput()).toBe(UP);
  });
});

describe('InputPoller — 144 Hz edge latching', () => {
  it('delivers BOMB on the next tick even when pressed+released between ticks, then clears', () => {
    const h = makeHarness();
    h.poller.consumeTickInput();
    h.poller.onKeyDown('KeyX');
    h.poller.onKeyUp('KeyX');
    expect(h.poller.consumeTickInput()).toBe(BOMB);
    expect(h.poller.consumeTickInput()).toBe(0);
    expect(h.poller.consumeTickInput()).toBe(0);
  });

  it('ignores OS key repeat and latches only on a fresh rising edge', () => {
    const h = makeHarness();
    h.poller.onKeyDown('KeyX');
    h.poller.onKeyDown('KeyX');
    h.poller.onKeyDown('KeyX');
    expect(h.poller.consumeTickInput()).toBe(BOMB);
    // Repeat keydowns while held neither re-latch nor drop the held bit.
    h.poller.onKeyDown('KeyX');
    expect(h.poller.consumeTickInput()).toBe(BOMB);
    h.poller.onKeyUp('KeyX');
    expect(h.poller.consumeTickInput()).toBe(0);
    h.poller.onKeyDown('KeyX');
    expect(h.poller.consumeTickInput()).toBe(BOMB);
    h.poller.onKeyUp('KeyX');
    expect(h.poller.consumeTickInput()).toBe(0);
  });

  it('latches SWAP, ACTIVE and AUTOFIRE_TOGGLE edges, but reads FIRE/FOCUS/directions as held state', () => {
    const h = makeHarness();
    h.poller.onKeyDown('KeyC');
    h.poller.onKeyUp('KeyC');
    h.poller.onKeyDown('KeyV');
    h.poller.onKeyUp('KeyV');
    h.poller.onKeyDown('KeyT');
    h.poller.onKeyUp('KeyT');
    h.poller.onKeyDown('KeyZ');
    h.poller.onKeyUp('KeyZ');
    h.poller.onKeyDown('ArrowLeft');
    h.poller.onKeyUp('ArrowLeft');
    expect(h.poller.consumeTickInput()).toBe(SWAP | ACTIVE | AUTOFIRE_TOGGLE);
    expect(h.poller.consumeTickInput()).toBe(0);
  });

  it('ORs latched edges with held state on the same tick', () => {
    const h = makeHarness();
    h.poller.onKeyDown('ArrowDown');
    h.poller.onKeyDown('KeyX');
    h.poller.onKeyUp('KeyX');
    expect(h.poller.consumeTickInput()).toBe(DOWN | BOMB);
    expect(h.poller.consumeTickInput()).toBe(DOWN);
    h.poller.onKeyUp('ArrowDown');
    expect(h.poller.consumeTickInput()).toBe(0);
  });

  it('keeps per-pilot latches independent', () => {
    const h = makeHarness();
    h.setPads([makePad(0)]);
    h.poller.onKeyDown('KeyC');
    h.poller.onKeyUp('KeyC');
    expect(h.poller.consumeTickInput(0)).toBe(SWAP);
    expect(h.poller.consumeTickInput(1)).toBe(0);
  });

  it('records the timestamp of the last hardware press for the latency probe', () => {
    const h = makeHarness();
    expect(h.poller.getLastInputEventMs()).toBe(-1);
    h.tick(5);
    h.poller.onKeyDown('KeyZ');
    expect(h.poller.getLastInputEventMs()).toBe(h.clock());
    h.tick(5);
    h.poller.onKeyDown('KeyZ'); // repeat: not a new press
    expect(h.poller.getLastInputEventMs()).toBe(h.clock() - 5);
    h.poller.onKeyUp('KeyZ');
    h.tick(5);
    h.poller.onKeyDown('KeyZ');
    expect(h.poller.getLastInputEventMs()).toBe(h.clock());
  });
});

describe('InputPoller — clearHeldUntilRelease', () => {
  it('suppresses held keys until they are released and re-pressed', () => {
    const h = makeHarness();
    h.poller.onKeyDown('ArrowLeft');
    h.poller.onKeyDown('KeyZ');
    h.poller.onKeyDown('KeyX');
    expect(h.poller.consumeTickInput()).toBe(LEFT | FIRE | BOMB);

    h.poller.clearHeldUntilRelease();
    expect(h.poller.consumeTickInput()).toBe(0);

    // Still physically held: repeat keydowns stay suppressed, nothing sticks.
    h.poller.onKeyDown('ArrowLeft');
    h.poller.onKeyDown('KeyZ');
    expect(h.poller.consumeTickInput()).toBe(0);

    h.poller.onKeyUp('ArrowLeft');
    h.poller.onKeyUp('KeyZ');
    h.poller.onKeyUp('KeyX');
    expect(h.poller.consumeTickInput()).toBe(0);

    h.poller.onKeyDown('ArrowLeft');
    h.poller.onKeyDown('KeyZ');
    expect(h.poller.consumeTickInput()).toBe(LEFT | FIRE);
  });

  it('clears pending latched edges on clearHeldUntilRelease so pause/menu keys never leak a bomb', () => {
    const h = makeHarness();
    h.poller.onKeyDown('KeyX');
    h.poller.onKeyUp('KeyX');
    h.poller.clearHeldUntilRelease();
    expect(h.poller.consumeTickInput()).toBe(0);
    expect(h.poller.consumeTickInput()).toBe(0);
  });

  it('wires window blur → clearHeldUntilRelease and respects keyup/keydown listeners', () => {
    const h = makeHarness();
    const win = makeFakeWindow();
    h.poller.attach(win.target as Window);
    expect(win.listenerCount('keydown')).toBe(1);
    expect(win.listenerCount('keyup')).toBe(1);
    expect(win.listenerCount('blur')).toBe(1);
    expect(win.listenerCount('gamepadconnected')).toBe(1);
    expect(win.listenerCount('gamepaddisconnected')).toBe(1);

    const keydown = (code: string, repeat = false) => {
      const preventDefault = vi.fn();
      win.dispatch('keydown', { code, repeat, preventDefault });
      return preventDefault;
    };
    const keyup = (code: string) => win.dispatch('keyup', { code });

    const prevented = keydown('KeyX');
    expect(prevented).toHaveBeenCalledTimes(1);
    keydown('KeyX', true); // OS repeat ignored
    keydown('ArrowLeft');
    expect(h.poller.consumeTickInput()).toBe(LEFT | BOMB);
    keyup('KeyX');
    expect(h.poller.consumeTickInput()).toBe(LEFT);
    keydown('F13');
    expect(h.poller.consumeTickInput()).toBe(LEFT);

    win.dispatch('blur');
    expect(h.poller.consumeTickInput()).toBe(0);
    keydown('ArrowLeft');
    expect(h.poller.consumeTickInput()).toBe(0);
    keyup('ArrowLeft');
    keyup('KeyX');
    keydown('ArrowLeft');
    expect(h.poller.consumeTickInput()).toBe(LEFT);

    h.poller.detach();
    expect(win.listenerCount('keydown')).toBe(0);
    expect(win.listenerCount('blur')).toBe(0);
  });
});

describe('InputPoller — pause (UI-only)', () => {
  it('Escape and KeyP invoke onPauseToggle without setting any sim bit', () => {
    const h = makeHarness();
    h.poller.onKeyDown('Escape');
    expect(h.pause).toHaveBeenCalledTimes(1);
    expect(h.poller.consumeTickInput()).toBe(0);
    h.poller.onKeyDown('Escape');
    expect(h.pause).toHaveBeenCalledTimes(1);
    h.poller.onKeyUp('Escape');
    h.poller.consumeTickInput();
    h.poller.onKeyDown('KeyP');
    expect(h.pause).toHaveBeenCalledTimes(2);
    expect(h.poller.consumeTickInput()).toBe(0);
    h.poller.onKeyUp('KeyP');
  });

  it('gamepad Start (9) invokes onPauseToggle without setting any sim bit', () => {
    const h = makeHarness();
    h.setPads([makePad(0, [9])]);
    h.poller.update();
    expect(h.pause).toHaveBeenCalledTimes(1);
    expect(h.poller.consumeTickInput(1)).toBe(0);
    h.poller.update();
    expect(h.pause).toHaveBeenCalledTimes(1);
    h.setPads([makePad(0)]);
    h.poller.update();
    h.setPads([makePad(0, [9])]);
    h.poller.update();
    expect(h.pause).toHaveBeenCalledTimes(2);
    expect(h.poller.consumeTickInput(1)).toBe(0);
  });
});

describe('InputPoller — gamepad', () => {
  it('applies stick deadzone filtering (default 0.25, configurable)', () => {
    const h = makeHarness();
    h.setPads([makePad(0, [], [0.2, 0.1])]);
    h.poller.update();
    expect(h.poller.consumeTickInput(1)).toBe(0);

    h.setPads([makePad(0, [], [0.9, 0])]);
    h.poller.update();
    expect(h.poller.consumeTickInput(1)).toBe(RIGHT);
    h.setPads([makePad(0, [], [-0.9, 0])]);
    h.poller.update();
    expect(h.poller.consumeTickInput(1)).toBe(LEFT);
    h.setPads([makePad(0, [], [0, -0.9])]);
    h.poller.update();
    expect(h.poller.consumeTickInput(1)).toBe(UP);
    h.setPads([makePad(0, [], [0, 0.9])]);
    h.poller.update();
    expect(h.poller.consumeTickInput(1)).toBe(DOWN);
    h.setPads([makePad(0, [], [0.7, -0.7])]);
    h.poller.update();
    expect(h.poller.consumeTickInput(1)).toBe(RIGHT | UP);

    const custom = makeHarness({ deadzone: 0.1 });
    custom.setPads([makePad(0, [], [0.2, 0])]);
    custom.poller.update();
    expect(custom.poller.consumeTickInput(1)).toBe(RIGHT);

    custom.poller.setDeadzone(0.5);
    custom.setPads([makePad(0, [], [0.3, 0])]);
    custom.poller.update();
    expect(custom.poller.consumeTickInput(1)).toBe(0);
  });

  it('maps D-pad and Standard-mapping buttons to sim bits', () => {
    const h = makeHarness();
    const cases: ReadonlyArray<readonly [number[], number]> = [
      [[12], UP],
      [[13], DOWN],
      [[14], LEFT],
      [[15], RIGHT],
      [[0], FIRE],
      [[7], FIRE],
      [[4], FOCUS],
      [[6], FOCUS],
      [[1], BOMB],
      [[2], BOMB],
      [[5], SWAP],
      [[3], SWAP],
      [[10], ACTIVE],
      [[8], ACTIVE],
      [[0, 4, 12], FIRE | FOCUS | UP],
      [[], 0],
    ];
    for (const [pressed, expected] of cases) {
      h.setPads([makePad(0, pressed)]);
      h.poller.update();
      expect(h.poller.consumeTickInput(1), `buttons ${pressed.join(',')}`).toBe(expected);
    }
  });

  it('treats analog triggers (value > 0.5, pressed=false) as pressed', () => {
    const h = makeHarness();
    const pad = makePad(0, [], [0, 0]);
    const buttons = pad.buttons.map((button, i) =>
      i === 6 ? { pressed: false, value: 0.7 } : button,
    );
    h.setPads([{ ...pad, buttons }]);
    h.poller.update();
    expect(h.poller.consumeTickInput(1)).toBe(FOCUS);
  });

  it('edge-latches gamepad BOMB when pressed+released between ticks', () => {
    const h = makeHarness();
    h.setPads([makePad(0)]);
    h.poller.update();
    h.setPads([makePad(0, [1])]);
    h.poller.update();
    h.setPads([makePad(0)]);
    h.poller.update();
    expect(h.poller.consumeTickInput(1)).toBe(BOMB);
    expect(h.poller.consumeTickInput(1)).toBe(0);
    expect(h.poller.getLastInputEventMs()).toBe(h.clock());
  });

  it('reports a held BOMB button for as long as it is held, then clears', () => {
    const h = makeHarness();
    h.setPads([makePad(0, [1])]);
    expect(h.poller.consumeTickInput(1)).toBe(BOMB);
    expect(h.poller.consumeTickInput(1)).toBe(BOMB);
    h.setPads([makePad(0)]);
    expect(h.poller.consumeTickInput(1)).toBe(0);
  });

  it('clearHeldUntilRelease suppresses held pad buttons until released (stick is sampled live)', () => {
    const h = makeHarness();
    h.setPads([makePad(0, [0, 1], [0.9, 0])]);
    h.poller.update();
    expect(h.poller.consumeTickInput(1)).toBe(FIRE | BOMB | RIGHT);

    h.poller.clearHeldUntilRelease();
    h.poller.update();
    // Buttons are wait-for-release; the analog stick is a live axis.
    expect(h.poller.consumeTickInput(1)).toBe(RIGHT);
    h.setPads([makePad(0, [1], [0.9, 0])]);
    h.poller.update();
    expect(h.poller.consumeTickInput(1)).toBe(RIGHT);

    h.setPads([makePad(0)]);
    h.poller.update();
    expect(h.poller.consumeTickInput(1)).toBe(0);

    h.setPads([makePad(0, [1])]);
    h.poller.update();
    expect(h.poller.consumeTickInput(1)).toBe(BOMB);
  });

  it('ignores disconnected pads', () => {
    const h = makeHarness();
    h.setPads([{ ...makePad(0, [0]), connected: false }, null]);
    expect(h.poller.validateCoopInputs().p2Source).toBeNull();
    expect(h.poller.consumeTickInput(1)).toBe(0);
  });

  it('hot-plug disconnect clears held state and re-validates sources', () => {
    const h = makeHarness();
    h.setPads([makePad(0, [0]), makePad(1, [1])]);
    h.poller.update();
    expect(h.poller.getInputSources()).toEqual({ p1: 'gamepad:0', p2: 'gamepad:1' });
    expect(h.poller.consumeTickInput(0)).toBe(FIRE);
    expect(h.poller.consumeTickInput(1)).toBe(BOMB);

    h.setPads([makePad(0)]);
    h.poller.update();
    expect(h.poller.getInputSources()).toEqual({ p1: 'keyboard', p2: 'gamepad:0' });
    expect(h.coop).toHaveBeenLastCalledWith({
      valid: true,
      reason: 'ok',
      p1Source: 'keyboard',
      p2Source: 'gamepad:0',
    });
    // Pad 1 held state is gone, and pad 0 (released) feeds P2 now.
    expect(h.poller.consumeTickInput(1)).toBe(0);
    expect(h.poller.consumeTickInput(0)).toBe(0);

    h.setPads([]);
    h.poller.update();
    expect(h.poller.getInputSources()).toEqual({ p1: 'keyboard', p2: null });
    expect(h.coop).toHaveBeenLastCalledWith({
      valid: false,
      reason: 'missing_p2_source',
      p1Source: 'keyboard',
      p2Source: null,
    });

    // Re-plug a single pad: it becomes P2 again.
    h.setPads([makePad(0, [5])]);
    h.poller.update();
    expect(h.poller.getInputSources()).toEqual({ p1: 'keyboard', p2: 'gamepad:0' });
    expect(h.poller.consumeTickInput(1)).toBe(SWAP);
  });
});

describe('InputPoller — validateCoopInputs', () => {
  it('passes with keyboard + 1 gamepad (P1 keyboard, P2 gamepad:0)', () => {
    const h = makeHarness();
    h.setPads([makePad(0)]);
    expect(h.poller.validateCoopInputs()).toEqual({
      valid: true,
      reason: 'ok',
      p1Source: 'keyboard',
      p2Source: 'gamepad:0',
    });
    // Keyboard feeds P1, the pad feeds P2.
    h.poller.onKeyDown('KeyZ');
    h.setPads([makePad(0, [12])]);
    expect(h.poller.consumeTickInput(0)).toBe(FIRE);
    expect(h.poller.consumeTickInput(1)).toBe(UP);
    h.poller.onKeyUp('KeyZ');
  });

  it('passes with 2 gamepads (P1 gamepad:0, P2 gamepad:1)', () => {
    const h = makeHarness();
    h.setPads([makePad(0), makePad(1)]);
    expect(h.poller.validateCoopInputs()).toEqual({
      valid: true,
      reason: 'ok',
      p1Source: 'gamepad:0',
      p2Source: 'gamepad:1',
    });
    // Keyboard edges are not attributed to any pilot in this configuration.
    h.poller.onKeyDown('KeyX');
    h.poller.onKeyUp('KeyX');
    expect(h.poller.consumeTickInput(0)).toBe(0);
    expect(h.poller.consumeTickInput(1)).toBe(0);

    h.setPads([makePad(0, [1]), makePad(1, [0])]);
    h.poller.update();
    expect(h.poller.consumeTickInput(0)).toBe(BOMB);
    expect(h.poller.consumeTickInput(1)).toBe(FIRE);
  });

  it('rejects 2P with 0 gamepads (2P-on-1-keyboard) as missing_p2_source', () => {
    const h = makeHarness();
    const result = h.poller.validateCoopInputs();
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('missing_p2_source');
    expect(result.p1Source).toBe('keyboard');
    expect(result.p2Source).toBeNull();
    expect(h.poller.getInputSources()).toEqual({ p1: 'keyboard', p2: null });
  });

  it('explicitly rejects two pilots sharing the keyboard', () => {
    const h = makeHarness();
    h.poller.setInputSources('keyboard', 'keyboard');
    const result = h.poller.validateCoopInputs();
    expect(result).toEqual({
      valid: false,
      reason: 'shared_keyboard_unsupported',
      p1Source: 'keyboard',
      p2Source: 'keyboard',
    });
    expect(h.coop).toHaveBeenCalledWith(result);
  });

  it('supports user-swapped P1/P2 assignment', () => {
    const h = makeHarness({ swapP1P2: true });
    h.setPads([makePad(0)]);
    expect(h.poller.validateCoopInputs()).toEqual({
      valid: true,
      reason: 'ok',
      p1Source: 'gamepad:0',
      p2Source: 'keyboard',
    });
    h.setPads([makePad(0, [12])]);
    h.poller.onKeyDown('KeyZ');
    expect(h.poller.consumeTickInput(0)).toBe(UP);
    expect(h.poller.consumeTickInput(1)).toBe(FIRE);
    h.poller.onKeyUp('KeyZ');

    const twoPads = makeHarness({ swapP1P2: true });
    twoPads.setPads([makePad(0), makePad(1)]);
    expect(twoPads.poller.validateCoopInputs()).toMatchObject({
      valid: true,
      p1Source: 'gamepad:1',
      p2Source: 'gamepad:0',
    });

    const toggled = makeHarness();
    toggled.setPads([makePad(0)]);
    toggled.poller.update();
    toggled.poller.setSwapP1P2(true);
    expect(toggled.poller.getInputSources()).toEqual({ p1: 'gamepad:0', p2: 'keyboard' });
    toggled.poller.setSwapP1P2(false);
    expect(toggled.poller.getInputSources()).toEqual({ p1: 'keyboard', p2: 'gamepad:0' });
  });

  it('invokes onCoopValidationChange only when the validation result changes', () => {
    const h = makeHarness();
    expect(h.coop).not.toHaveBeenCalled();

    h.setPads([makePad(0)]);
    h.poller.validateCoopInputs();
    expect(h.coop).toHaveBeenCalledTimes(1);
    expect(h.coop).toHaveBeenLastCalledWith({
      valid: true,
      reason: 'ok',
      p1Source: 'keyboard',
      p2Source: 'gamepad:0',
    });

    h.poller.validateCoopInputs();
    h.poller.update();
    expect(h.coop).toHaveBeenCalledTimes(1);

    h.setPads([makePad(0), makePad(1)]);
    h.poller.update();
    expect(h.coop).toHaveBeenCalledTimes(2);
    expect(h.coop).toHaveBeenLastCalledWith({
      valid: true,
      reason: 'ok',
      p1Source: 'gamepad:0',
      p2Source: 'gamepad:1',
    });

    // Dispatching the DOM gamepad events through a fake window re-validates too.
    const win = makeFakeWindow();
    h.poller.attach(win.target as Window);
    h.setPads([]);
    win.dispatch('gamepaddisconnected', {});
    expect(h.coop).toHaveBeenCalledTimes(3);
    expect(h.coop).toHaveBeenLastCalledWith({
      valid: false,
      reason: 'missing_p2_source',
      p1Source: 'keyboard',
      p2Source: null,
    });
    win.dispatch('gamepadconnected', {});
    expect(h.coop).toHaveBeenCalledTimes(3);
    h.poller.detach();
  });

  it('allows a single connected gamepad to fly P1 in solo mode while blocking menu edge leaks', () => {
    const h = makeHarness();
    h.poller.setMode('solo');
    h.setPads([makePad(0, [0])]); // button 0 (A) = FIRE
    h.poller.update();
    expect(h.poller.consumeTickInput(0) & FIRE).toBe(FIRE);

    // Disable combat capture during menus: Pause still fires, BOMB does not leak!
    h.poller.setCombatCaptureEnabled(false);
    h.poller.onKeyDown('KeyX');
    h.poller.onKeyUp('KeyX');
    h.poller.onKeyDown('Escape');
    expect(h.pause).toHaveBeenCalledTimes(1);
    h.poller.setCombatCaptureEnabled(true);
    expect(h.poller.consumeTickInput(0)).toBe(0);
  });
});

describe('InputPoller — combat source lock (hot-plug during live 2P combat)', () => {
  it('disconnecting P2 pad keeps P1 on gamepad:0, reports an invalid pair, and restores P2 on re-plug', () => {
    const h = makeHarness();
    h.setPads([makePad(0), makePad(1)]);
    expect(h.poller.validateCoopInputs().valid).toBe(true);
    h.poller.setCombatSourceLock(true);

    h.setPads([makePad(0)]);
    h.poller.update();
    expect(h.poller.getInputSources()).toEqual({ p1: 'gamepad:0', p2: null });
    expect(h.coop).toHaveBeenLastCalledWith({
      valid: false,
      reason: 'missing_p2_source',
      p1Source: 'gamepad:0',
      p2Source: null,
    });
    // P1 keeps flying on pad 0; P2 is silent.
    h.setPads([makePad(0, [0])]);
    h.poller.update();
    expect(h.poller.consumeTickInput(0)).toBe(FIRE);
    expect(h.poller.consumeTickInput(1)).toBe(0);

    // The same pad returns: it goes back to the pilot who lost it.
    h.setPads([makePad(0), makePad(1, [1])]);
    h.poller.update();
    expect(h.poller.getInputSources()).toEqual({ p1: 'gamepad:0', p2: 'gamepad:1' });
    expect(h.coop).toHaveBeenLastCalledWith({ valid: true, reason: 'ok', p1Source: 'gamepad:0', p2Source: 'gamepad:1' });
    expect(h.poller.consumeTickInput(1)).toBe(BOMB);
    expect(h.poller.consumeTickInput(0)).toBe(0);
  });

  it("disconnecting P1's pad blanks only P1 ('none') and never steals P2's keyboard", () => {
    const h = makeHarness({ swapP1P2: true });
    h.setPads([makePad(0)]);
    h.poller.update();
    expect(h.poller.getInputSources()).toEqual({ p1: 'gamepad:0', p2: 'keyboard' });
    h.poller.setCombatSourceLock(true);

    h.setPads([]);
    h.poller.update();
    expect(h.poller.getInputSources()).toEqual({ p1: 'none', p2: 'keyboard' });
    expect(h.coop).toHaveBeenLastCalledWith({
      valid: false,
      reason: 'missing_p2_source',
      p1Source: 'none',
      p2Source: 'keyboard',
    });
    // P2's keyboard still flies P2; P1 is silent.
    h.poller.onKeyDown('KeyZ');
    expect(h.poller.consumeTickInput(1)).toBe(FIRE);
    expect(h.poller.consumeTickInput(0)).toBe(0);
    h.poller.onKeyUp('KeyZ');

    // Re-plug: the pad returns to P1, distinct from P2's keyboard.
    h.setPads([makePad(0)]);
    h.poller.update();
    expect(h.poller.getInputSources()).toEqual({ p1: 'gamepad:0', p2: 'keyboard' });
    expect(h.poller.validateCoopInputs()).toEqual({ valid: true, reason: 'ok', p1Source: 'gamepad:0', p2Source: 'keyboard' });
  });

  it('fills a missing slot with a newly arrived pad when it is distinct from the other pilot', () => {
    const h = makeHarness();
    h.setPads([makePad(0), makePad(1)]);
    h.poller.validateCoopInputs();
    h.poller.setCombatSourceLock(true);
    // Pad 1 leaves and a different pad (index 2) shows up in the same frame.
    h.setPads([makePad(0), makePad(2)]);
    h.poller.update();
    expect(h.poller.getInputSources()).toEqual({ p1: 'gamepad:0', p2: 'gamepad:2' });
    expect(h.poller.validateCoopInputs().valid).toBe(true);
  });

  it('keeps normal hot-plug re-assignment while unlocked and restores it on unlock', () => {
    const h = makeHarness();
    h.setPads([makePad(0), makePad(1)]);
    h.poller.validateCoopInputs();
    h.setPads([makePad(0)]);
    h.poller.update();
    expect(h.poller.getInputSources()).toEqual({ p1: 'keyboard', p2: 'gamepad:0' });

    const locked = makeHarness();
    locked.setPads([makePad(0), makePad(1)]);
    locked.poller.validateCoopInputs();
    locked.poller.setCombatSourceLock(true);
    locked.setPads([makePad(0)]);
    locked.poller.update();
    expect(locked.poller.getInputSources()).toEqual({ p1: 'gamepad:0', p2: null });
    locked.poller.setCombatSourceLock(false);
    expect(locked.poller.getInputSources()).toEqual({ p1: 'keyboard', p2: 'gamepad:0' });
    expect(locked.poller.validateCoopInputs().valid).toBe(true);
  });
});
