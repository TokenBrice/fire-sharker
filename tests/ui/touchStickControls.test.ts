// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { GameActions } from '@app/hudStore';
import { InputPoller } from '@platform/inputPoller';
import { INPUT_BIT as BIT } from '@sim/constants';
import { TouchControls } from '@ui/hud/TouchControls';
import { SlimHud } from '@ui/hud/SlimHud';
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
