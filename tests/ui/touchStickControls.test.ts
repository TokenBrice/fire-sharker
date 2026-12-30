// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameActions } from '@app/hudStore';
import { InputPoller } from '@platform/inputPoller';
import { INPUT_BIT as BIT } from '@sim/constants';
import { TouchControls } from '@ui/hud/TouchControls';
import { SlimHud } from '@ui/hud/SlimHud';
import { TouchHud } from '@ui/hud/CombatFrame';
import { createHudFixture, createPilotHudFixture } from './hudFixture';

let root: Root | null;
let host: HTMLDivElement;
let input: InputPoller;
let setMask: GameActions['setTouchMask'];

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  window.history.replaceState({}, '', '/?touch=relative');
  host = document.createElement('div');
  document.body.appendChild(host);
  input = new InputPoller();
  input.setMode('solo');
  root = createRoot(host);
  setMask = input.setTouchMask.bind(input);
  render(false);
});

function render(autofireEnabled: boolean) {
  const pilot = createPilotHudFixture(0, { bombs: 1, maxBombs: 2, autofireEnabled, modules: ['sys_active_echo'] });
  act(() => root!.render(createElement(TouchControls, { pilot, setMask })));
}

afterEach(() => {
  act(() => root?.unmount());
  host.remove();
  window.history.replaceState({}, '', '/');
});

function pointer(target: HTMLElement, type: string, x: number, id = 1) {
  target.setPointerCapture ??= vi.fn();
  act(() => {
    target.dispatchEvent(new PointerEvent(type, { pointerId: id, bubbles: true, clientX: x }));
  });
}

it.each(['pointerup', 'pointercancel', 'lostpointercapture', 'resize', 'blur', 'visibilitychange', 'unmount'])(
  'discards pending travel on %s, ignoring stale pointer moves',
  event => {
    const pad = host.querySelector<HTMLElement>('.fs-touch-stick-zone')!;
    pointer(pad, 'pointerdown', 20);
    pointer(pad, 'pointermove', 110);
    expect(input.consumeTickInput()).toBe(BIT.RIGHT);
    if (event === 'unmount') {
      act(() => root!.unmount());
      root = null;
    } else if (event === 'visibilitychange' || event === 'blur' || event === 'resize') {
      const target = event === 'visibilitychange' ? document : window;
      act(() => { target.dispatchEvent(new Event(event)); });
    } else {
      pointer(pad, event, 110);
    }
    pointer(pad, 'pointermove', 30);
    expect(input.consumeTickInput()).toBe(0);
  },
);

it('click-only pulses preserve a held Fire and do not repeat after a pointer release', () => {
  const fire = host.querySelector<HTMLButtonElement>('[aria-label="Fire"]')!;
  const bomb = host.querySelector<HTMLButtonElement>('[aria-label="Bomb"]')!;
  const echo = host.querySelector<HTMLButtonElement>('[aria-label="Echo"]')!;
  pointer(fire, 'pointerdown', 0);
  act(() => echo.click());
  expect(input.consumeTickInput()).toBe(BIT.FIRE | BIT.ACTIVE);
  expect(input.consumeTickInput()).toBe(BIT.FIRE);
  pointer(bomb, 'pointerdown', 0, 2);
  expect(input.consumeTickInput()).toBe(BIT.FIRE | BIT.BOMB);
  pointer(bomb, 'pointerup', 0, 2);
  act(() => { bomb.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true })); });
  expect(input.consumeTickInput()).toBe(BIT.FIRE);
  pointer(fire, 'pointerup', 0);
  expect(input.consumeTickInput()).toBe(0);
});

it('keeps the manual Fire capture target through an autofire toggle until lift', () => {
  const fire = host.querySelector<HTMLButtonElement>('[aria-label="Fire"]')!;
  pointer(fire, 'pointerdown', 0);
  render(true);
  expect(fire.isConnected).toBe(true);
  pointer(fire, 'pointerup', 0);
  expect(fire.isConnected).toBe(false);
  expect(input.consumeTickInput()).toBe(0);
});

it('claims native swipes only on the mounted pad so the first tap after blur can resume', () => {
  const pad = host.querySelector<HTMLElement>('.fs-touch-stick-zone')!;
  const touch = (el: Element) => el.dispatchEvent(new Event('touchstart', { bubbles: true, cancelable: true }));
  expect(touch(pad.firstElementChild!)).toBe(false);
  expect(touch(host.querySelector('.fs-touch-actions')!)).toBe(true);
  act(() => root!.unmount());
  root = null;
  expect(touch(pad)).toBe(true);
});

it('re-binds relative readTouchDirection on stick move after clearHeldUntilRelease and ignores setPointerCapture errors', () => {
  const pad = host.querySelector<HTMLElement>('.fs-touch-stick-zone')!;
  pad.setPointerCapture = vi.fn(() => {
    throw new DOMException('Invalid pointer', 'NotFoundError');
  });
  pointer(pad, 'pointerdown', 20);
  input.clearHeldUntilRelease();
  pointer(pad, 'pointermove', 60);
  expect(input.consumeTickInput()).toBe(BIT.RIGHT);
});

it('SlimHud Pause supports secondary-finger touch pointerup without double-firing on synthetic click', () => {
  const s = createHudFixture({ screen: 'combat' });
  const setPaused = vi.fn();
  const actions = { setPaused } as unknown as GameActions;
  act(() => root!.render(createElement(SlimHud, { s, pilot: s.pilots[0], actions, modalOpen: false, caption: null })));
  const pauseBtn = host.querySelector<HTMLButtonElement>('.fs-slim-pause')!;
  act(() => {
    pauseBtn.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 2, pointerType: 'touch', button: 0, bubbles: true }));
    pauseBtn.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2, pointerType: 'touch', button: 0, bubbles: true }));
    pauseBtn.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true }));
  });
  expect(setPaused).toHaveBeenCalledTimes(1);
  expect(setPaused).toHaveBeenCalledWith(true);

  // Keyboard activation (detail === 0) still fires cleanly after a touch pause.
  act(() => {
    pauseBtn.dispatchEvent(new MouseEvent('click', { detail: 0, bubbles: true }));
  });
  expect(setPaused).toHaveBeenCalledTimes(2);
});

it.each(['throws', 'is missing'])('BUG-31: releases steering and Fire lifted outside the controls when pointer capture %s', (mode) => {
  const pad = host.querySelector<HTMLElement>('.fs-touch-stick-zone')!;
  const fire = host.querySelector<HTMLButtonElement>('[aria-label="Fire"]')!;
  const down = (el: HTMLElement, id: number, x: number) => {
    Object.defineProperty(el, 'setPointerCapture', {
      configurable: true,
      writable: true,
      value: mode === 'throws' ? () => { throw new DOMException('gone', 'NotFoundError'); } : undefined,
    });
    act(() => void el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: id, bubbles: true, clientX: x })));
  };
  const removed = vi.spyOn(document, 'removeEventListener');
  const lift = (type: string, id: number) => act(() => void document.dispatchEvent(new PointerEvent(type, { pointerId: id, bubbles: true })));
  down(pad, 1, 20);
  pointer(pad, 'pointermove', 110);
  down(fire, 2, 0);
  expect(input.consumeTickInput()).toBe(BIT.RIGHT | BIT.FIRE);
  lift('pointerup', 9); // someone else's finger
  expect(input.consumeTickInput()).toBe(BIT.RIGHT | BIT.FIRE);
  lift('pointerup', 2);
  expect(input.consumeTickInput()).toBe(BIT.RIGHT);
  expect(fire.getAttribute('aria-pressed')).toBe('false');
  expect(removed.mock.calls.some(([type]) => type === 'pointerup')).toBe(false);
  lift('pointercancel', 1);
  pointer(pad, 'pointermove', 200);
  expect(input.consumeTickInput()).toBe(0);
  expect(removed.mock.calls.some(([type]) => type === 'pointerup')).toBe(true);
  removed.mockRestore();
});

it('BUG-31: one assistive press toggles Focus once and drops one bomb, and later clicks still work', () => {
  const press = (el: HTMLElement) => {
    pointer(el, 'pointerdown', 0, 5);
    pointer(el, 'pointerup', 0, 5);
    act(() => void el.dispatchEvent(new MouseEvent('click', { detail: 0, bubbles: true })));
  };
  const focusBtn = host.querySelector<HTMLButtonElement>('[aria-label="Focus"]')!;
  press(focusBtn);
  expect(focusBtn.getAttribute('aria-pressed')).toBe('true');
  act(() => focusBtn.click()); // screen-reader activation has no pointer events
  expect(focusBtn.getAttribute('aria-pressed')).toBe('false');

  const masks: (number | null)[] = [];
  const record = setMask;
  setMask = (mask, read) => { masks.push(mask); record(mask, read); };
  render(false);
  press(host.querySelector<HTMLButtonElement>('[aria-label="Bomb"]')!);
  const rises = masks.filter((m, i) => ((m ?? 0) & BIT.BOMB) !== 0 && ((masks[i - 1] ?? 0) & BIT.BOMB) === 0);
  expect(rises).toHaveLength(1);
});

it('BUG-31: losing and regaining the display clears Focus, and one tap arms it again', () => {
  const pilot = createPilotHudFixture(0, { bombs: 1, maxBombs: 2, autofireEnabled: false });
  const at = (captureLost: boolean) => act(() => root!.render(createElement(TouchControls, { pilot, setMask, captureLost })));
  const focusBtn = () => host.querySelector<HTMLButtonElement>('[aria-label="Focus"]')!;
  const tap = () => {
    pointer(focusBtn(), 'pointerdown', 0, 7);
    pointer(focusBtn(), 'pointerup', 0, 7);
  };
  at(false);
  tap();
  expect(focusBtn().getAttribute('aria-pressed')).toBe('true');
  at(true);
  at(false);
  expect(focusBtn().getAttribute('aria-pressed')).toBe('false');
  tap();
  expect(focusBtn().getAttribute('aria-pressed')).toBe('true');
  expect(input.consumeTickInput() & BIT.FOCUS).toBe(BIT.FOCUS);
});

describe('BUG-32: HUD buttons work for a second finger', () => {
  const s = createHudFixture({ screen: 'combat' });
  const huds = {
    SlimHud: (actions: GameActions, modalOpen: boolean) => createElement(SlimHud, { s, pilot: s.pilots[0], actions, modalOpen, caption: null }),
    TouchHud: (actions: GameActions, modalOpen: boolean) => createElement(TouchHud, { s, p1: s.pilots[0], actions, modalOpen, wingCaption: null }),
  };
  it.each([
    ['SlimHud', '.fs-slim-pause', 'setPaused'],
    ['TouchHud', '.fs-touch-pause-btn', 'setPaused'],
    ['TouchHud', '.fs-touch-icon-btn', 'toggleFullscreen'],
  ] as const)('%s %s', (hud, selector, action) => {
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
    try {
      const actions = { setPaused: vi.fn(), toggleFullscreen: vi.fn() };
      act(() => root!.render(huds[hud](actions as unknown as GameActions, false)));
      const button = host.querySelector<HTMLButtonElement>(selector)!;
      button.getBoundingClientRect = () => new DOMRect(100, 0, 50, 50);
      const touch = (type: string, x: number) =>
        act(() => void button.dispatchEvent(new PointerEvent(type, { pointerId: 2, pointerType: 'touch', button: 0, bubbles: true, clientX: x, clientY: 20 })));
      touch('pointerdown', 120);
      touch('pointerup', 300); // slid off: cancelled
      expect(actions[action]).not.toHaveBeenCalled();
      touch('pointerdown', 120);
      touch('pointerup', 120); // no click follows while the other thumb steers
      expect(actions[action]).toHaveBeenCalledOnce();
      act(() => void button.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true })));
      expect(actions[action]).toHaveBeenCalledOnce();
      act(() => void button.dispatchEvent(new MouseEvent('click', { detail: 0, bubbles: true })));
      expect(actions[action]).toHaveBeenCalledTimes(2);
    } finally {
      Reflect.deleteProperty(document, 'fullscreenEnabled');
    }
  });
});
