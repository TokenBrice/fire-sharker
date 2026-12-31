import { describe, expect, it, vi } from 'vitest';
import {
  ALL_SIM_INPUT_BITS,
  ANALOG_TRIGGER_RELEASE_THRESHOLD,
  ANALOG_TRIGGER_THRESHOLD,
  DEFAULT_STICK_DEADZONE,
  EDGE_LATCH_MASK,
  InputPoller,
  PLATFORM_INPUT_BIT,
  isLinuxXboxRawPad,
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
    expect(DEFAULT_STICK_DEADZONE).toBe(0.15);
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
    keydown('ArrowLeft', true);
    expect(h.poller.consumeTickInput()).toBe(0);
    keydown('ArrowLeft'); // released off-window, then pressed again
    expect(h.poller.consumeTickInput()).toBe(LEFT);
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
  it('applies stick deadzone filtering (default 0.15, configurable)', () => {
    const h = makeHarness();
    h.setPads([makePad(0, [], [0.1, 0.1])]);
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

    h.setPads([makePad(0, [], [0.2, -0.2])]);
    expect(h.poller.consumeTickInput(1)).toBe(RIGHT | UP);
    h.setPads([makePad(0, [], [-0.3, 0.9])]);
    expect(h.poller.consumeTickInput(1)).toBe(DOWN);
    h.setPads([makePad(0, [], [-0.4, 0.9])]);
    expect(h.poller.consumeTickInput(1)).toBe(LEFT | DOWN);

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
      [[5], FOCUS],
      [[6], FOCUS],
      [[1], BOMB],
      [[2], BOMB],
      [[3], ACTIVE],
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

    // Re-plug a single pad: it becomes P2 again (RB/5 -> FOCUS in v0.5).
    h.setPads([makePad(0, [5])]);
    h.poller.update();
    expect(h.poller.getInputSources()).toEqual({ p1: 'keyboard', p2: 'gamepad:0' });
    expect(h.poller.consumeTickInput(1)).toBe(FOCUS);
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
  it('swaps the missing slot and its reconnect owner without reassigning the remaining pad', () => {
    const h = makeHarness();
    h.setPads([makePad(0), makePad(1)]);
    h.poller.update();
    h.poller.setCombatSourceLock(true);
    h.setPads([makePad(0)]);
    h.poller.update();
    h.poller.setSwapP1P2(true);
    expect(h.poller.getInputSources()).toEqual({ p1: 'none', p2: 'gamepad:0' });
    h.setPads([makePad(0), makePad(1)]);
    h.poller.update();
    expect(h.poller.getInputSources()).toEqual({ p1: 'gamepad:1', p2: 'gamepad:0' });
  });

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

function makeCustomPad(opts: {
  index?: number;
  buttonCount?: number;
  pressed?: readonly number[];
  buttonValues?: Readonly<Record<number, { pressed?: boolean; value: number }>>;
  axes?: readonly number[];
  mapping?: string;
  id?: string;
}): GamepadLike {
  const count = opts.buttonCount ?? PAD_BUTTON_COUNT;
  const pressed = opts.pressed ?? [];
  const overrides = opts.buttonValues ?? {};
  const buttons = Array.from({ length: count }, (_, i) => {
    const ov = overrides[i];
    if (ov !== undefined) return { pressed: ov.pressed ?? false, value: ov.value };
    const isPressed = pressed.includes(i);
    return { pressed: isPressed, value: isPressed ? 1 : 0 };
  });
  return {
    index: opts.index ?? 0,
    connected: true,
    buttons,
    axes: opts.axes ?? [0, 0],
    ...(opts.mapping !== undefined ? { mapping: opts.mapping } : {}),
    ...(opts.id !== undefined ? { id: opts.id } : {}),
  };
}

describe('InputPoller — v0.5 Controller FOCUS & Linux Evdev Hardening', () => {
  it('enforces standard analog trigger hysteresis (0.14 off, 0.15 on, 0.10 held, 0.09 off) on LT(6) & RT(7)', () => {
    expect(ANALOG_TRIGGER_THRESHOLD).toBe(0.15);
    expect(ANALOG_TRIGGER_RELEASE_THRESHOLD).toBe(0.10);

    const h = makeHarness();
    h.poller.setMode('solo');

    // LT (button 6 -> FOCUS): 0.14 stays off, 0.15 engages, 0.10 stays held, 0.09 releases.
    h.setPads([makeCustomPad({ mapping: 'standard', buttonValues: { 6: { pressed: false, value: 0.14 } } })]);
    expect(h.poller.consumeTickInput(0)).toBe(0);

    h.setPads([makeCustomPad({ mapping: 'standard', buttonValues: { 6: { pressed: false, value: 0.15 } } })]);
    expect(h.poller.consumeTickInput(0)).toBe(FOCUS);

    h.setPads([makeCustomPad({ mapping: 'standard', buttonValues: { 6: { pressed: false, value: 0.10 } } })]);
    expect(h.poller.consumeTickInput(0)).toBe(FOCUS);

    h.setPads([makeCustomPad({ mapping: 'standard', buttonValues: { 6: { pressed: false, value: 0.09 } } })]);
    expect(h.poller.consumeTickInput(0)).toBe(0);

    // Must reach >= 0.15 again to re-engage (0.12 does not re-engage).
    h.setPads([makeCustomPad({ mapping: 'standard', buttonValues: { 6: { pressed: false, value: 0.12 } } })]);
    expect(h.poller.consumeTickInput(0)).toBe(0);

    // RT (button 7 -> FIRE): same hysteresis + digital fallback (pressed=true, value=0).
    h.setPads([makeCustomPad({ mapping: 'standard', buttonValues: { 7: { pressed: false, value: 0.14 } } })]);
    expect(h.poller.consumeTickInput(0)).toBe(0);

    h.setPads([makeCustomPad({ mapping: 'standard', buttonValues: { 7: { pressed: false, value: 0.15 } } })]);
    expect(h.poller.consumeTickInput(0)).toBe(FIRE);

    h.setPads([makeCustomPad({ mapping: 'standard', buttonValues: { 7: { pressed: false, value: 0.10 } } })]);
    expect(h.poller.consumeTickInput(0)).toBe(FIRE);

    h.setPads([makeCustomPad({ mapping: 'standard', buttonValues: { 7: { pressed: false, value: 0.09 } } })]);
    expect(h.poller.consumeTickInput(0)).toBe(0);

    h.setPads([makeCustomPad({ mapping: 'standard', buttonValues: { 7: { pressed: true, value: 0 } } })]);
    expect(h.poller.consumeTickInput(0)).toBe(FIRE);
  });

  it('strictly detects Linux Xbox raw evdev pads via isLinuxXboxRawPad and excludes standard/generic/8BitDo/SteelSeries/DualSense pads', () => {
    // True positives: BOTH raw Xbox geometry (axes >= 8, buttons 11 or 15) AND strict Xbox ID (045e or whole-word xbox/xpad/xinput).
    expect(
      isLinuxXboxRawPad(
        makeCustomPad({
          mapping: '',
          buttonCount: 11,
          axes: [0, 0, 0, 0, 0, 0, 0, 0],
          id: 'Microsoft X-Box One pad (Vendor: 045e Product: 02ea)',
        }),
      ),
    ).toBe(true);
    expect(
      isLinuxXboxRawPad(
        makeCustomPad({
          mapping: '',
          buttonCount: 15,
          axes: [0, 0, -1, 0, 0, -1, 0, 0],
          id: '045e-0719-Xbox 360 Wireless Receiver',
        }),
      ),
    ).toBe(true);
    expect(
      isLinuxXboxRawPad(
        makeCustomPad({
          mapping: '',
          buttonCount: 11,
          axes: [0, 0, -1, 0, 0, -1, 0, 0],
          id: '045e-028e',
        }),
      ),
    ).toBe(true);
    expect(
      isLinuxXboxRawPad(
        makeCustomPad({
          mapping: '',
          buttonCount: 11,
          axes: [0, 0, 0, 0, 0, 0, 0, 0],
          id: 'xpadneo Xbox Wireless Controller',
        }),
      ),
    ).toBe(true);
    expect(
      isLinuxXboxRawPad(
        makeCustomPad({
          mapping: '',
          buttonCount: 11,
          axes: [0, 0, 0, 0, 0, 0, 0, 0],
          id: 'Generic XInput Controller',
        }),
      ),
    ).toBe(true);
    expect(
      isLinuxXboxRawPad(
        makeCustomPad({
          mapping: '',
          buttonCount: 15,
          axes: [0, 0, 0, 0, 0, 0, 0, 0],
          id: 'Linux xpad Gamepad',
        }),
      ),
    ).toBe(true);

    // True negatives: standard mapping, missing mapping, anonymous 8-axis/11|15-btn pads, non-raw geometry,
    // 8BitDo/SteelSeries/Honey/360 false-positives, generic 6-axis DirectInput, DualSense raw.
    expect(
      isLinuxXboxRawPad(
        makeCustomPad({
          mapping: 'standard',
          buttonCount: 11,
          axes: [0, 0, 0, 0, 0, 0, 0, 0],
          id: 'Microsoft X-Box One pad (Vendor: 045e Product: 02ea)',
        }),
      ),
    ).toBe(false);
    expect(
      isLinuxXboxRawPad(
        makeCustomPad({
          buttonCount: 11,
          axes: [0, 0, 0, 0, 0, 0, 0, 0],
          id: 'Microsoft X-Box One pad (Vendor: 045e Product: 02ea)',
        }),
      ),
    ).toBe(false);
    expect(isLinuxXboxRawPad(makeCustomPad({ mapping: '', buttonCount: 11, axes: [0, 0, 0, 0, 0, 0, 0, 0] }))).toBe(false);
    expect(isLinuxXboxRawPad(makeCustomPad({ mapping: '', buttonCount: 15, axes: [0, 0, -1, 0, 0, -1, 0, 0] }))).toBe(false);
    expect(
      isLinuxXboxRawPad(
        makeCustomPad({
          mapping: '',
          buttonCount: 14,
          axes: [0, 0, 0, 0, 0, 0],
          id: 'Microsoft X-Box One pad (Vendor: 045e Product: 02ea)',
        }),
      ),
    ).toBe(false);
    expect(
      isLinuxXboxRawPad(
        makeCustomPad({
          mapping: '',
          buttonCount: 15,
          axes: [0, 0, -1, 0, 0, -1, 0, 0],
          id: '2dc8-6101-8BitDo SN30 Pro+',
        }),
      ),
    ).toBe(false);
    expect(
      isLinuxXboxRawPad(
        makeCustomPad({
          mapping: '',
          buttonCount: 15,
          axes: [0, 0, -1, 0, 0, -1, 0, 0],
          id: 'SteelSeries Stratus Duo',
        }),
      ),
    ).toBe(false);
    expect(
      isLinuxXboxRawPad(
        makeCustomPad({
          mapping: '',
          buttonCount: 15,
          axes: [0, 0, 0, 0, 0, 0, 0, 0],
          id: 'Honeycomb Alpha Controller',
        }),
      ),
    ).toBe(false);
    expect(
      isLinuxXboxRawPad(
        makeCustomPad({
          mapping: '',
          buttonCount: 15,
          axes: [0, 0, 0, 0, 0, 0, 0, 0],
          id: 'Generic 360 Flight Stick',
        }),
      ),
    ).toBe(false);
    expect(
      isLinuxXboxRawPad(
        makeCustomPad({
          mapping: '',
          buttonCount: 11,
          axes: [0, 0, 0, 0, 0, 0, 0, 0],
          id: 'Vendor: 1045e Product: 0001',
        }),
      ),
    ).toBe(false);
    expect(
      isLinuxXboxRawPad(
        makeCustomPad({
          mapping: '',
          buttonCount: 12,
          axes: [0, 0, 0, 0, 0, 0],
          id: 'Generic USB Joystick (Vendor: 0079 Product: 0006)',
        }),
      ),
    ).toBe(false);
    expect(
      isLinuxXboxRawPad(
        makeCustomPad({
          mapping: '',
          buttonCount: 14,
          axes: [0, 0, 0, 0, 0, 0],
          id: 'Sony Interactive Entertainment DualSense Wireless Controller',
        }),
      ),
    ).toBe(false);
  });

  it('calibrates Linux Xbox raw LT/RT axes[2]/[5], reads axes[6..7] hat, maps L3 (buttons[9]) -> ACTIVE and Start (buttons[7]) -> Pause, and suppresses raw axes on clearHeldUntilRelease()', () => {
    const h = makeHarness();
    h.poller.setMode('solo');

    const rawPad = (axes: readonly number[], pressed: readonly number[] = []): GamepadLike =>
      makeCustomPad({
        index: 0,
        mapping: '',
        buttonCount: 11,
        axes,
        pressed,
        id: 'Microsoft X-Box 360 pad',
      });

    // 1. Untouched Linux evdev kernel default (axes[2]=0.0, axes[5]=0.0): MUST NOT misfire!
    h.setPads([rawPad([0, 0, 0, 0, 0, 0, 0, 0])]);
    expect(h.poller.consumeTickInput(0)).toBe(0);

    // Uncalibrated pull > 0.25 engages FOCUS / FIRE cleanly.
    h.setPads([rawPad([0, 0, 0.3, 0, 0, 0.3, 0, 0])]);
    expect(h.poller.consumeTickInput(0)).toBe(FOCUS | FIRE);

    // 2. Resting -1.0 calibrates LT/RT (< -0.5) and reads 0 (no misfire).
    h.setPads([rawPad([0, 0, -1, 0, 0, -1, 0, 0])]);
    expect(h.poller.consumeTickInput(0)).toBe(0);

    // Calibrated threshold is > -0.65: -0.66 stays off, -0.64 engages!
    h.setPads([rawPad([0, 0, -0.66, 0, 0, -0.66, 0, 0])]);
    expect(h.poller.consumeTickInput(0)).toBe(0);

    h.setPads([rawPad([0, 0, -0.64, 0, 0, -0.64, 0, 0])]);
    expect(h.poller.consumeTickInput(0)).toBe(FOCUS | FIRE);

    // 3. D-pad hat on axes[6..7] maps to LEFT / RIGHT / UP / DOWN.
    h.setPads([rawPad([0, 0, -1, 0, 0, -1, -1, -1])]);
    expect(h.poller.consumeTickInput(0)).toBe(LEFT | UP);
    h.setPads([rawPad([0, 0, -1, 0, 0, -1, 1, 1])]);
    expect(h.poller.consumeTickInput(0)).toBe(RIGHT | DOWN);

    // 4. Raw L3 (buttons[9]) maps to ACTIVE (matching OptionsOverlay Y/VIEW/L3) and MUST NOT pause; Start (buttons[7]) pauses.
    h.setPads([rawPad([0, 0, -1, 0, 0, -1, 0, 0], [9])]);
    h.poller.update();
    expect(h.pause).toHaveBeenCalledTimes(0);
    expect(h.poller.consumeTickInput(0)).toBe(ACTIVE);
    // Release L3, then press between ticks -> still edge-latches ACTIVE cleanly.
    h.setPads([rawPad([0, 0, -1, 0, 0, -1, 0, 0], [])]);
    h.poller.update();
    expect(h.poller.consumeTickInput(0)).toBe(0);
    h.setPads([rawPad([0, 0, -1, 0, 0, -1, 0, 0], [9])]);
    h.poller.update();
    h.setPads([rawPad([0, 0, -1, 0, 0, -1, 0, 0], [])]);
    h.poller.update();
    expect(h.poller.consumeTickInput(0)).toBe(ACTIVE);
    expect(h.poller.consumeTickInput(0)).toBe(0);

    h.setPads([rawPad([0, 0, -1, 0, 0, -1, 0, 0], [7])]);
    h.poller.update();
    expect(h.pause).toHaveBeenCalledTimes(1);
    expect(h.poller.consumeTickInput(0)).toBe(0);

    // 5. clearHeldUntilRelease() suppresses held raw trigger & hat axis bits until released!
    h.setPads([rawPad([0, 0, 0.5, 0, 0, 0.5, -1, 0])]);
    expect(h.poller.consumeTickInput(0)).toBe(FOCUS | FIRE | LEFT);

    h.poller.clearHeldUntilRelease();
    // Still physically held -> suppressed!
    expect(h.poller.consumeTickInput(0)).toBe(0);
    // Releasing LT & hat lifts suppression for them while RT remains suppressed.
    h.setPads([rawPad([0, 0, -1, 0, 0, 0.5, 0, 0])]);
    expect(h.poller.consumeTickInput(0)).toBe(0);
    // Re-pulling LT works while RT is still suppressed until released.
    h.setPads([rawPad([0, 0, 0.5, 0, 0, 0.5, 0, 0])]);
    expect(h.poller.consumeTickInput(0)).toBe(FOCUS);
    // Releasing RT then re-pulling restores FIRE.
    h.setPads([rawPad([0, 0, -1, 0, 0, -1, 0, 0])]);
    expect(h.poller.consumeTickInput(0)).toBe(0);
    h.setPads([rawPad([0, 0, -1, 0, 0, 0.5, 0, 0])]);
    expect(h.poller.consumeTickInput(0)).toBe(FIRE);
  });

  it('15-button Xbox 360 Wireless Receiver uses hat axes[6..7] cleanly and ignores raw D-pad buttons[11..14] (no UP|DOWN cancellation)', () => {
    const h = makeHarness();
    h.poller.setMode('solo');

    const wireless360 = (axes: readonly number[], pressed: readonly number[] = []): GamepadLike =>
      makeCustomPad({
        index: 0,
        mapping: '',
        buttonCount: 15,
        axes,
        pressed,
        id: '045e-0719-Xbox 360 Wireless Receiver',
      });

    expect(isLinuxXboxRawPad(wireless360([0, 0, -1, 0, 0, -1, 0, 0]))).toBe(true);

    // Calibrate resting triggers.
    h.setPads([wireless360([0, 0, -1, 0, 0, -1, 0, 0])]);
    expect(h.poller.consumeTickInput(0)).toBe(0);

    // Simultaneous hardware reporting on 15-button xpad: buttons[11:L, 12:R, 13:U, 14:D] + hat axes[6..7].
    // Hat Left + raw btn 11 -> strictly LEFT.
    h.setPads([wireless360([0, 0, -1, 0, 0, -1, -1, 0], [11])]);
    expect(h.poller.consumeTickInput(0)).toBe(LEFT);

    // Hat Right + raw btn 12 -> strictly RIGHT (never RIGHT | UP!).
    h.setPads([wireless360([0, 0, -1, 0, 0, -1, 1, 0], [12])]);
    expect(h.poller.consumeTickInput(0)).toBe(RIGHT);

    // Hat Up + raw btn 13 -> strictly UP (never UP | DOWN cancellation!).
    h.setPads([wireless360([0, 0, -1, 0, 0, -1, 0, -1], [13])]);
    expect(h.poller.consumeTickInput(0)).toBe(UP);

    // Hat Down + raw btn 14 -> strictly DOWN (never DOWN | LEFT!).
    h.setPads([wireless360([0, 0, -1, 0, 0, -1, 0, 1], [14])]);
    expect(h.poller.consumeTickInput(0)).toBe(DOWN);

    // Pressing raw buttons[11..14] alone with neutral hat produces zero directional bits.
    h.setPads([wireless360([0, 0, -1, 0, 0, -1, 0, 0], [11, 12, 13, 14])]);
    expect(h.poller.consumeTickInput(0)).toBe(0);

    // Raw L3 (buttons[9]) still triggers ACTIVE without pausing.
    h.setPads([wireless360([0, 0, -1, 0, 0, -1, 0, 0], [9])]);
    expect(h.poller.consumeTickInput(0)).toBe(ACTIVE);
    expect(h.pause).toHaveBeenCalledTimes(0);
  });

  it('never misclassifies 8-axis/15-button 8BitDo or SteelSeries pads as Xbox raw (right-stick flick never latches FOCUS, buttons[7] never pauses)', () => {
    for (const id of ['2dc8-6101-8BitDo SN30 Pro+', 'SteelSeries Stratus Duo']) {
      const h = makeHarness();
      h.poller.setMode('solo');

      const pad = (axes: readonly number[], pressed: readonly number[] = []): GamepadLike =>
        makeCustomPad({
          index: 0,
          mapping: '',
          buttonCount: 15,
          axes,
          pressed,
          id,
        });

      expect(isLinuxXboxRawPad(pad([0, 0, 0, 0, 0, 0, 0, 0])), id).toBe(false);

      // Right-stick flick on axes[2] (-1 -> 0) and axes[5] (-1 -> 0) MUST NOT calibrate or latch FOCUS/FIRE!
      h.setPads([pad([0, 0, -1, 0, 0, -1, 0, 0])]);
      expect(h.poller.consumeTickInput(0), `${id} stick -1`).toBe(0);
      h.setPads([pad([0, 0, 0, 0, 0, 0, 0, 0])]);
      expect(h.poller.consumeTickInput(0), `${id} stick return to 0`).toBe(0);
      h.setPads([pad([0, 0, 0.9, 0, 0, 0.9, 0, 0])]);
      expect(h.poller.consumeTickInput(0), `${id} stick +0.9`).toBe(0);

      // buttons[7] MUST NOT trigger Pause (falls through to standard FIRE); buttons[9] pauses.
      h.setPads([pad([0, 0, 0, 0, 0, 0, 0, 0], [7])]);
      expect(h.poller.consumeTickInput(0), `${id} btn 7`).toBe(FIRE);
      expect(h.pause, `${id} btn 7 no pause`).toHaveBeenCalledTimes(0);

      h.setPads([pad([0, 0, 0, 0, 0, 0, 0, 0], [9])]);
      h.poller.update();
      expect(h.pause, `${id} btn 9 pauses`).toHaveBeenCalledTimes(1);
    }
  });

  it('keeps generic 6-axis & DualSense raw pads out of Xbox axis calibration and never pauses on R2 (buttons[7])', () => {
    const h = makeHarness();
    h.poller.setMode('solo');

    const dualSenseRaw = (axes: readonly number[], pressed: readonly number[] = []): GamepadLike =>
      makeCustomPad({
        index: 0,
        mapping: '',
        buttonCount: 14,
        axes,
        pressed,
        id: 'Sony Interactive Entertainment DualSense Wireless Controller',
      });

    // Right-stick deflection on axes[2]/[5] MUST NOT trigger FOCUS/FIRE.
    h.setPads([dualSenseRaw([0, 0, -1, 0, 0, -1])]);
    expect(h.poller.consumeTickInput(0)).toBe(0);
    h.setPads([dualSenseRaw([0, 0, 0.9, 0, 0, 0.9])]);
    expect(h.poller.consumeTickInput(0)).toBe(0);

    // R2 (buttons[7]) fires weapon and MUST NOT trigger Pause; buttons[9] triggers Pause.
    h.setPads([dualSenseRaw([0, 0, 0, 0, 0, 0], [7])]);
    expect(h.poller.consumeTickInput(0)).toBe(FIRE);
    expect(h.pause).toHaveBeenCalledTimes(0);

    h.setPads([dualSenseRaw([0, 0, 0, 0, 0, 0], [9])]);
    h.poller.update();
    expect(h.pause).toHaveBeenCalledTimes(1);
  });

  it('routes pads at OS index 2+ to P1 in solo mode (both held state and edge-latched actions)', () => {
    const h = makeHarness();
    h.poller.setMode('solo');

    // Virtual HID devices occupy slots 0 & 1 (null/disconnected); real controller is at index 2 and 3.
    h.setPads([null, null, makeCustomPad({ index: 2, mapping: 'standard', pressed: [5, 0] })]);
    expect(h.poller.consumeTickInput(0)).toBe(FOCUS | FIRE);

    // Edge-latched BOMB and ACTIVE (Y = 3) pressed + released between ticks from slot 3.
    h.setPads([null, null, null, makeCustomPad({ index: 3, mapping: 'standard', pressed: [1, 3] })]);
    h.poller.update();
    h.setPads([null, null, null, makeCustomPad({ index: 3, mapping: 'standard', pressed: [] })]);
    h.poller.update();
    expect(h.poller.consumeTickInput(0)).toBe(BOMB | ACTIVE);
    expect(h.poller.consumeTickInput(0)).toBe(0);
  });

  it('deduplicates simultaneous Pause presses across two pads within the same poll frame', () => {
    const h = makeHarness();
    h.setPads([makePad(0, [9]), makePad(1, [9])]);
    h.poller.update();
    expect(h.pause).toHaveBeenCalledTimes(1);

    // Releasing both and pressing again fires once more.
    h.setPads([makePad(0), makePad(1)]);
    h.poller.update();
    h.setPads([makePad(0, [9]), makePad(1, [9])]);
    h.poller.update();
    expect(h.pause).toHaveBeenCalledTimes(2);
  });
});

describe('solo touch controls', () => {
  it('combines independent held directions and latches brief action taps for P1', () => {
    const input = new InputPoller();
    input.setMode('solo');
    input.setTouchMask(UP | RIGHT | FOCUS | BOMB);
    input.setTouchMask(UP | RIGHT | FOCUS);
    expect(input.consumeTickInput(1)).toBe(0);
    expect(input.consumeTickInput(0)).toBe(UP | RIGHT | FOCUS | BOMB);
    expect(input.consumeTickInput(0)).toBe(UP | RIGHT | FOCUS);
    input.setTouchMask(ACTIVE);
    input.setTouchMask(null);
    expect(input.consumeTickInput(0)).toBe(0);
  });

  it('samples relative steering only for the local pilot and drops its reader on release or suppression', () => {
    const input = new InputPoller();
    input.setMode('solo');
    const read = vi.fn((): number => RIGHT).mockReturnValueOnce(LEFT);
    input.setTouchMask(FOCUS | BOMB, read);
    input.setTouchMask(FOCUS, read);
    input.update();
    expect(input.consumeTickInput(1)).toBe(0);
    expect(read).not.toHaveBeenCalled();
    expect(input.consumeTickInput()).toBe(LEFT | FOCUS | BOMB);
    expect(input.consumeTickInput()).toBe(RIGHT | FOCUS);
    input.setTouchMask(FOCUS);
    expect(input.consumeTickInput()).toBe(FOCUS);

    input.setTouchMask(0, read);
    input.setTouchMask(null);
    expect(input.consumeTickInput()).toBe(0);
    input.setTouchMask(0, read);
    input.setCombatCaptureEnabled(false);
    input.setTouchMask(0, read);
    input.setCombatCaptureEnabled(true);
    expect(input.consumeTickInput()).toBe(0);
    input.setTouchMask(0, read);
    input.setMode('coop');
    input.setMode('solo');
    expect(input.consumeTickInput()).toBe(0);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('clears pending input when a modal opens or source ownership changes', () => {
    const input = new InputPoller();
    input.setMode('solo');
    input.setTouchMask(BOMB | FIRE);
    input.setCombatCaptureEnabled(false);
    input.setTouchMask(DOWN);
    input.setCombatCaptureEnabled(true);
    expect(input.consumeTickInput(0)).toBe(0);
    input.setTouchMask(LEFT | ACTIVE);
    input.setMode('coop');
    input.setTouchMask(RIGHT);
    expect(input.consumeTickInput(0)).toBe(0);
    input.setMode('solo');
    expect(input.consumeTickInput(0)).toBe(0);
  });

  it('updates lastInputEventMs when readTouchDirection emits non-zero bits', () => {
    const h = makeHarness();
    h.poller.setMode('solo');
    let dir = 0;
    h.poller.setTouchMask(0, () => dir);
    expect(h.poller.consumeTickInput(0)).toBe(0);
    expect(h.poller.getLastInputEventMs()).toBe(-1);
    h.tick(25);
    dir = RIGHT;
    expect(h.poller.consumeTickInput(0)).toBe(RIGHT);
    expect(h.poller.getLastInputEventMs()).toBe(h.clock());
  });
});

describe('InputPoller — hardening (modifiers, editable targets, pause, deadlock, deadzone & live clear)', () => {
  it('ignores Ctrl/Meta/Alt combos (keeping Shift for Focus), ignores non-Escape in editable targets, and skips lastInputEventMs on pause', () => {
    const h = makeHarness();
    const win = makeFakeWindow();
    h.poller.attach(win.target);

    const dispatchDown = (opts: Record<string, unknown>) => {
      const preventDefault = vi.fn();
      win.dispatch('keydown', { repeat: false, preventDefault, ...opts });
      return preventDefault;
    };

    // Ctrl/Meta/Alt combos are ignored and not preventDefault-swallowed.
    expect(dispatchDown({ code: 'KeyX', ctrlKey: true })).not.toHaveBeenCalled();
    expect(dispatchDown({ code: 'KeyZ', metaKey: true })).not.toHaveBeenCalled();
    expect(dispatchDown({ code: 'KeyP', altKey: true })).not.toHaveBeenCalled();
    expect(h.poller.consumeTickInput()).toBe(0);
    expect(h.pause).not.toHaveBeenCalled();

    // Shift preserves Focus.
    expect(dispatchDown({ code: 'ShiftLeft', shiftKey: true })).toHaveBeenCalledTimes(1);
    expect(h.poller.consumeTickInput()).toBe(FOCUS);
    win.dispatch('keyup', { code: 'ShiftLeft' });

    // Editable targets ignore combat/KeyP keys, but still allow Escape.
    const inputEl = { tagName: 'INPUT', isContentEditable: false };
    expect(dispatchDown({ code: 'KeyZ', target: inputEl })).not.toHaveBeenCalled();
    expect(dispatchDown({ code: 'KeyP', target: inputEl })).not.toHaveBeenCalled();
    expect(h.poller.consumeTickInput()).toBe(0);
    expect(h.pause).not.toHaveBeenCalled();

    expect(dispatchDown({ code: 'Escape', target: inputEl })).toHaveBeenCalledTimes(1);
    expect(h.pause).toHaveBeenCalledTimes(1);
    win.dispatch('keyup', { code: 'Escape' });

    // Pause-only actions do not update lastInputEventMs or populate heldCodes.
    const h2 = makeHarness();
    h2.poller.onKeyDown('KeyP');
    expect(h2.pause).toHaveBeenCalledTimes(1);
    expect(h2.poller.getLastInputEventMs()).toBe(-1);
    h2.poller.clearHeldUntilRelease();
    h2.poller.onKeyUp('KeyP');
    h2.poller.onKeyDown('KeyP');
    expect(h2.pause).toHaveBeenCalledTimes(2);
    h.poller.detach();
  });

  it('prevents 2P combat-locked gamepad reconnect deadlock when a pilot slot refills with another pad', () => {
    const h = makeHarness();
    h.setPads([makePad(0), makePad(1)]);
    h.poller.update();
    h.poller.setCombatSourceLock(true);

    // P1 loses pad 0, then pad 2 refills P1 (clearing stale lostPads owner for P1).
    h.setPads([makePad(1)]);
    h.poller.update();
    expect(h.poller.getInputSources()).toEqual({ p1: 'none', p2: 'gamepad:1' });
    h.setPads([makePad(1), makePad(2)]);
    h.poller.update();
    expect(h.poller.getInputSources()).toEqual({ p1: 'gamepad:2', p2: 'gamepad:1' });

    // Now P2 loses pad 1, and original pad 0 reconnects: it must fill P2 instead of deadlocking.
    h.setPads([makePad(2)]);
    h.poller.update();
    expect(h.poller.getInputSources()).toEqual({ p1: 'gamepad:2', p2: null });
    h.setPads([makePad(0), makePad(2)]);
    h.poller.update();
    expect(h.poller.getInputSources()).toEqual({ p1: 'gamepad:2', p2: 'gamepad:0' });
    expect(h.poller.validateCoopInputs().valid).toBe(true);
  });

  it('live-polls gamepads in clearHeldUntilRelease and clamps setDeadzone to finite [0, 0.95]', () => {
    const h = makeHarness();
    h.poller.setMode('solo');

    // Button pressed on a pad before update() has ever seen it; clearHeldUntilRelease() suppresses it live.
    h.setPads([makePad(0, [0, 1])]);
    h.poller.clearHeldUntilRelease();
    expect(h.poller.consumeTickInput(0)).toBe(0);
    // Releasing and re-pressing restores normal input.
    h.setPads([makePad(0)]);
    expect(h.poller.consumeTickInput(0)).toBe(0);
    h.setPads([makePad(0, [0])]);
    expect(h.poller.consumeTickInput(0)).toBe(FIRE);

    // Deadzone clamping: NaN/Infinity fall back to default (0.15), >0.95 clamps to 0.95, <0 clamps to 0.
    h.poller.setDeadzone(Number.NaN);
    h.setPads([makePad(0, [], [0.2, 0])]);
    expect(h.poller.consumeTickInput(0)).toBe(RIGHT);
    h.setPads([makePad(0, [], [0.1, 0])]);
    expect(h.poller.consumeTickInput(0)).toBe(0);

    h.poller.setDeadzone(2.5);
    h.setPads([makePad(0, [], [0.96, 0])]);
    expect(h.poller.consumeTickInput(0)).toBe(RIGHT);
    h.setPads([makePad(0, [], [0.94, 0])]);
    expect(h.poller.consumeTickInput(0)).toBe(0);

    h.poller.setDeadzone(-1);
    h.setPads([makePad(0, [], [0.05, 0])]);
    expect(h.poller.consumeTickInput(0)).toBe(RIGHT);
  });
});

describe('InputPoller — input ownership across lifecycle changes', () => {
  it('notices a pad removed between construction and the first poll', () => {
    const pads = [makePad(0)];
    const poller = new InputPoller({ getGamepads: () => pads });
    expect(poller.getInputSources().p2).toBe('gamepad:0');
    pads.pop();
    expect(poller.validateCoopInputs()).toEqual({
      valid: false, reason: 'missing_p2_source', p1Source: 'keyboard', p2Source: null,
    });
  });

  it('keeps keyboard controls usable when browser policy denies gamepad access', () => {
    vi.stubGlobal('navigator', { getGamepads() { throw new DOMException('denied', 'SecurityError'); } });
    try {
      const poller = new InputPoller();
      poller.clearHeldUntilRelease();
      poller.onKeyDown('KeyZ');
      expect(poller.consumeTickInput()).toBe(FIRE);
      expect(poller.validateCoopInputs().valid).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('forgets suppression for a pad seen only during a live clear', () => {
    const h = makeHarness();
    h.setPads([makePad(2, [0, 1])]);
    h.poller.clearHeldUntilRelease();
    h.setPads([]);
    h.poller.update();
    h.setPads([makePad(2, [0, 1])]);
    expect(h.poller.consumeTickInput(1)).toBe(FIRE | BOMB);
  });

  it('forgets raw trigger calibration and hat suppression when an unseen pad disappears', () => {
    const h = makeHarness();
    const pad = (trigger: number) => makeCustomPad({
      mapping: '', buttonCount: 15, id: '045e-0719-Xbox 360 Wireless Receiver',
      axes: [0, 0, trigger, 0, 0, trigger, -1, 0],
    });
    h.setPads([pad(-1)]);
    h.poller.clearHeldUntilRelease();
    h.setPads([]);
    h.poller.update();
    h.setPads([pad(0)]);
    expect(h.poller.consumeTickInput(1)).toBe(LEFT);
  });

  it('never latches a dual-bound bomb on pause or resume', () => {
    let capturing = true;
    const poller = new InputPoller({
      onPauseToggle: () => poller.setCombatCaptureEnabled(capturing = !capturing),
    });
    poller.setKeyBindings({ pause: ['KeyX'], bomb: ['KeyX'] });
    for (const expected of [false, true]) {
      poller.onKeyDown('KeyX');
      poller.onKeyDown('KeyX');
      expect(capturing).toBe(expected);
      expect(poller.consumeTickInput()).toBe(0);
      poller.onKeyUp('KeyX');
      expect(poller.consumeTickInput()).toBe(0);
    }
  });

  it('restores a returning pilot before assigning a lower-index newcomer', () => {
    const h = makeHarness();
    h.setPads([makePad(1), makePad(2)]);
    h.poller.update();
    h.poller.setCombatSourceLock(true);
    h.setPads([]);
    h.poller.update();
    h.setPads([makePad(0, [1]), makePad(1, [0])]);
    h.poller.update();
    expect(h.poller.getInputSources()).toEqual({ p1: 'gamepad:1', p2: 'gamepad:0' });
    expect(h.poller.consumeTickInput(0)).toBe(FIRE);
    expect(h.poller.consumeTickInput(1)).toBe(BOMB);
  });

  it('drops held keys, pending taps and touch travel when detached', () => {
    const { poller } = makeHarness();
    poller.attach(makeFakeWindow().target);
    poller.setMode('solo');
    poller.onKeyDown('KeyZ');
    poller.onKeyDown('KeyX');
    poller.onKeyUp('KeyX');
    poller.setTouchMask(ACTIVE | RIGHT, () => UP);
    poller.detach();
    expect(poller.consumeTickInput()).toBe(0);
    poller.onKeyDown('KeyZ');
    expect(poller.consumeTickInput()).toBe(FIRE);
  });

  it('suppressHeldEdges drops edge presses until release and keeps directions, fire and focus', () => {
    const h = makeHarness();
    const { poller } = h;
    poller.setMode('solo');
    poller.onKeyDown('KeyC'); // tapped: only the latch remembers it
    poller.onKeyUp('KeyC');
    poller.onKeyDown('KeyX');
    poller.onKeyDown('KeyZ');
    poller.setTouchMask(ACTIVE | RIGHT);
    h.setPads([makePad(0, [1, 12])]); // pressed but never sampled yet
    poller.suppressHeldEdges();
    expect(poller.consumeTickInput()).toBe(FIRE | RIGHT | UP);
    expect(poller.consumeTickInput()).toBe(FIRE | RIGHT | UP);

    // Released and pressed again, each source works at once.
    poller.onKeyUp('KeyX');
    poller.setTouchMask(RIGHT);
    h.setPads([makePad(0, [12])]);
    expect(poller.consumeTickInput()).toBe(FIRE | RIGHT | UP);
    poller.setTouchMask(ACTIVE | RIGHT);
    expect(poller.consumeTickInput()).toBe(FIRE | RIGHT | UP | ACTIVE);
    poller.setTouchMask(RIGHT);
    h.setPads([makePad(0, [1, 12])]);
    expect(poller.consumeTickInput()).toBe(FIRE | RIGHT | UP | BOMB);
    h.setPads([makePad(0, [12])]);
    poller.consumeTickInput();
    poller.onKeyDown('KeyX');
    expect(poller.consumeTickInput()).toBe(FIRE | RIGHT | UP | BOMB);
  });

  it.each(['MetaLeft', 'MetaRight'])('clears keys whose release was swallowed by %s', (code) => {
    const { poller } = makeHarness();
    poller.onKeyDown('KeyZ');
    poller.onKeyDown('KeyX');
    poller.onKeyUp(code);
    poller.onKeyDown('KeyZ');
    expect(poller.consumeTickInput()).toBe(0);
    poller.onKeyUp('KeyZ');
    poller.onKeyDown('KeyZ');
    expect(poller.consumeTickInput()).toBe(FIRE);
  });
});
