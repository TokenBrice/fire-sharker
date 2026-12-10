import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import type { PilotHudSnapshot } from '@app/hudStore';
import { INPUT_BIT as BIT } from '@sim/constants';
import { formatSeconds } from '../format';
import { fittedActiveModule, formatBombStock } from './activeModule';
import {
  clampVisualRingCenter,
  moveTouchStick,
  startTouchStick,
  touchStickConfigForRing,
  type TouchStickState,
} from './touchStickMath';

type Props = {
  pilot: PilotHudSnapshot;
  setMask: (mask: number | null) => void;
};

const COMPASS_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315] as const;

export function TouchControls({ pilot, setMask }: Props) {
  const fingers = useRef(new Map<number, number>());
  const stickPointer = useRef<number | null>(null);
  const stickState = useRef<TouchStickState | null>(null);
  const focus = useRef(false);
  const [focused, setFocused] = useState(false);
  const [heldButtons, setHeldButtons] = useState(0);
  const zoneRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef<HTMLDivElement>(null);

  const publish = useCallback(() => {
    let mask = focus.current ? BIT.FOCUS : 0;
    let actionBits = 0;
    for (const [id, held] of fingers.current.entries()) {
      mask |= held;
      if (id !== stickPointer.current) actionBits |= held;
    }
    setHeldButtons(actionBits);
    setMask(mask);
  }, [setMask]);

  const resetStickVisual = useCallback(() => {
    const ring = stickRef.current;
    if (!ring) return;
    ring.dataset.active = 'false';
    delete ring.dataset.sector;
    ring.style.removeProperty('--ring-x');
    ring.style.removeProperty('--ring-y');
    ring.style.removeProperty('--knob-x');
    ring.style.removeProperty('--knob-y');
    ring.style.removeProperty('--dir-deg');
  }, []);

  const applyStickVisual = useCallback((state: TouchStickState, zoneW: number, zoneH: number) => {
    const ring = stickRef.current;
    if (!ring) return;
    const diameter = ring.offsetWidth || 132;
    const center = clampVisualRingCenter(state.originX, state.originY, { width: zoneW, height: zoneH }, diameter);
    ring.dataset.active = 'true';
    ring.style.setProperty('--ring-x', `${center.x.toFixed(1)}px`);
    ring.style.setProperty('--ring-y', `${center.y.toFixed(1)}px`);
    ring.style.setProperty('--knob-x', `${state.knobX.toFixed(1)}px`);
    ring.style.setProperty('--knob-y', `${state.knobY.toFixed(1)}px`);
    if (state.sector === null) {
      delete ring.dataset.sector;
      ring.style.removeProperty('--dir-deg');
    } else {
      ring.dataset.sector = String(state.sector);
      ring.style.setProperty('--dir-deg', `${state.sector * 45}deg`);
    }
  }, []);

  const reset = useCallback(() => {
    fingers.current.clear();
    stickPointer.current = null;
    stickState.current = null;
    focus.current = false;
    setFocused(false);
    setHeldButtons(0);
    resetStickVisual();
    setMask(null);
  }, [resetStickVisual, setMask]);

  useEffect(() => {
    window.addEventListener('blur', reset);
    window.addEventListener('resize', reset);
    document.addEventListener('visibilitychange', reset);
    return () => {
      window.removeEventListener('blur', reset);
      window.removeEventListener('resize', reset);
      document.removeEventListener('visibilitychange', reset);
      reset();
    };
  }, [reset]);

  function release(e: PointerEvent<HTMLElement>) {
    const wasStick = stickPointer.current === e.pointerId;
    const deleted = fingers.current.delete(e.pointerId);
    if (wasStick) {
      stickPointer.current = null;
      stickState.current = null;
      resetStickVisual();
    }
    if (deleted || wasStick) publish();
  }

  function handleStickDown(e: PointerEvent<HTMLDivElement>) {
    if (stickPointer.current !== null) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const box = e.currentTarget.getBoundingClientRect();
    const next = startTouchStick(e.clientX - box.left, e.clientY - box.top, {
      width: box.width,
      height: box.height,
    });
    stickPointer.current = e.pointerId;
    stickState.current = next;
    fingers.current.set(e.pointerId, next.directionMask);
    applyStickVisual(next, box.width, box.height);
    publish();
  }

  function handleStickMove(e: PointerEvent<HTMLDivElement>) {
    if (stickPointer.current !== e.pointerId || stickState.current === null) return;
    const box = e.currentTarget.getBoundingClientRect();
    const diameter = stickRef.current?.offsetWidth || 132;
    const config = touchStickConfigForRing(diameter);
    const next = moveTouchStick(
      stickState.current,
      e.clientX - box.left,
      e.clientY - box.top,
      { width: box.width, height: box.height },
      config,
    );
    stickState.current = next;
    fingers.current.set(e.pointerId, next.directionMask);
    applyStickVisual(next, box.width, box.height);
    publish();
  }

  function toggleFocus() {
    focus.current = !focus.current;
    setFocused(focus.current);
    publish();
  }

  function actionButton(
    label: string,
    bit: number,
    variant: 'bomb' | 'fire' | 'boost',
    sublabel?: string,
    opts?: { readonly empty?: boolean; readonly cooldown?: boolean },
  ) {
    const pressed = (heldButtons & bit) !== 0;
    return (
      <button
        type="button"
        className={`fs-touch-btn is-${variant}`}
        aria-label={label}
        data-pressed={pressed ? 'true' : undefined}
        data-empty={opts?.empty ? 'true' : undefined}
        data-cooldown={opts?.cooldown ? 'true' : undefined}
        onKeyDown={(e) => {
          if (e.key !== ' ' && e.key !== 'Enter') return;
          e.preventDefault();
          fingers.current.set(-bit, bit);
          publish();
        }}
        onKeyUp={() => {
          if (fingers.current.delete(-bit)) publish();
        }}
        onBlur={() => {
          if (fingers.current.delete(-bit)) publish();
        }}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          fingers.current.set(e.pointerId, bit);
          publish();
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
      >
        <span className="fs-touch-btn-label" aria-hidden="true">{label}</span>
        {sublabel !== undefined && (
          <span className="fs-touch-btn-sub" aria-hidden="true">{sublabel}</span>
        )}
      </button>
    );
  }

  const hasBomb = pilot.maxBombs > 0;
  const hasFire = !pilot.autofireEnabled;
  // Any fitted Active gets the ACTIVE button; it reports press-and-hold (Stasis Field holds its bubble open).
  const activeModule = fittedActiveModule(pilot.modules);
  const hasBoost = activeModule !== null;
  const buttonCount = 1 + (hasBomb ? 1 : 0) + (hasFire ? 1 : 0) + (hasBoost ? 1 : 0);

  return (
    <>
      <div
        className="fs-touch-stick-zone"
        ref={zoneRef}
        role="group"
        aria-label="Eight-way movement pad"
        data-testid="touch-stick-zone"
        onPointerDown={handleStickDown}
        onPointerMove={handleStickMove}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
      >
        <div className="fs-touch-stick" ref={stickRef} data-active="false" aria-hidden="true">
          <div className="fs-touch-stick-dir" />
          {COMPASS_ANGLES.map((deg) => (
            <span
              key={deg}
              className="fs-touch-stick-tick"
              style={{ transform: `translate(-50%, -50%) rotate(${deg}deg)` }}
            />
          ))}
          <span className="fs-touch-stick-knob">✥</span>
        </div>
      </div>

      <div className="fs-touch-actions" role="group" aria-label="Flight controls" data-count={buttonCount}>
        <button
          type="button"
          className="fs-touch-btn is-focus"
          aria-label="Focus"
          aria-pressed={focused}
          onPointerDown={(e) => {
            e.preventDefault();
            toggleFocus();
          }}
          onClick={(e) => {
            if (e.detail === 0) toggleFocus();
          }}
        >
          <span className="fs-touch-btn-label" aria-hidden="true">Focus</span>
          <span className="fs-touch-btn-sub" aria-hidden="true">{focused ? 'ON' : 'OFF'}</span>
        </button>
        {hasBomb &&
          actionButton('Bomb', BIT.BOMB, 'bomb', `×${formatBombStock(pilot)}`, {
            empty: pilot.bombs <= 0,
          })}
        {hasFire && actionButton('Fire', BIT.FIRE, 'fire', 'HOLD')}
        {hasBoost &&
          actionButton(
            activeModule.button,
            BIT.ACTIVE,
            'boost',
            activeModule.hold
              ? `${pilot.stasisPercent}%`
              : pilot.activeCooldownTicks > 0
                ? formatSeconds(pilot.activeCooldownTicks)
                : 'RDY',
            { cooldown: activeModule.hold ? pilot.stasisPercent < 25 : pilot.activeCooldownTicks > 0 },
          )}
      </div>
    </>
  );
}
