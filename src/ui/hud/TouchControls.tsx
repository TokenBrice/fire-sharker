import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import type { GameActions, PilotHudSnapshot } from '@app/hudStore';
import { INPUT_BIT as BIT, SYSTEM_MODULE_PARAMS } from '@sim/constants';
import { formatSeconds } from '../format';
import { fittedActiveModule, formatBombStock } from './activeModule';
import { useTouchZones } from './useTouchZones';
import {
  RelativeTravel,
  clampVisualRingCenter,
  moveTouchStick,
  startTouchStick,
  touchStickConfigForRing,
  type TouchStickState,
} from './touchStickMath';
import './touchSteering.css';

type Props = {
  pilot: PilotHudSnapshot;
  setMask: GameActions['setTouchMask'];
  slim?: boolean;
  watch?: GameActions['watchTouchZones'];
};

const COMPASS_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315] as const;
const STASIS_ACTIVE_TICKS = Math.round(
  SYSTEM_MODULE_PARAMS.stasisGaugeMax / Math.max(1, SYSTEM_MODULE_PARAMS.stasisDrainPerTick),
);

function safeCapture(target: HTMLElement, pointerId: number): void {
  try {
    target.setPointerCapture?.(pointerId);
  } catch {
    // Synthetic or already-released pointers can throw NotFoundError.
  }
}

export function TouchControls({ pilot, setMask, slim = false, watch }: Props) {
  const [relative] = useState(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('touch') === 'relative',
  );
  const travel = useRef<RelativeTravel | null>(null);
  const fingers = useRef(new Map<number, number>());
  const stickPointer = useRef<number | null>(null);
  const stickState = useRef<TouchStickState | null>(null);
  const focus = useRef(false);
  const [focused, setFocused] = useState(false);
  const [heldButtons, setHeldButtons] = useState(0);
  const padRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef<HTMLDivElement>(null);

  const readDirection = useCallback(() => travel.current?.consume() ?? 0, []);

  const publish = useCallback((tap = 0) => {
    let mask = focus.current ? BIT.FOCUS : 0;
    let actionBits = 0;
    for (const [id, held] of fingers.current.entries()) {
      mask |= held;
      if (id !== stickPointer.current) actionBits |= held;
    }
    setHeldButtons(actionBits);
    const read = travel.current ? readDirection : undefined;
    // Assistive click-only activation needs a rising edge and an immediate release.
    if (tap) setMask(mask | tap, read);
    setMask(mask, read);
  }, [readDirection, setMask]);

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
    const center = slim
      ? { x: state.originX, y: state.originY }
      : clampVisualRingCenter(state.originX, state.originY, { width: zoneW, height: zoneH }, diameter);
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
  }, [slim]);

  const reset = useCallback(() => {
    fingers.current.clear();
    stickPointer.current = null;
    stickState.current = null;
    travel.current = null;
    focus.current = false;
    setFocused(false);
    setHeldButtons(0);
    resetStickVisual();
    setMask(null);
  }, [resetStickVisual, setMask]);

  useEffect(() => {
    // A swipe can outlive this element when blur opens Pause. Claim its native
    // touch gesture up front or Chromium may swallow the next tap on Resume.
    // Keep the listener local so menus and the rest of the page still scroll.
    const pad = padRef.current;
    const claimGesture = (e: TouchEvent) => { if (e.cancelable) e.preventDefault(); };
    pad?.addEventListener('touchstart', claimGesture, { passive: false });
    window.addEventListener('blur', reset);
    window.addEventListener('resize', reset);
    document.addEventListener('visibilitychange', reset);
    return () => {
      pad?.removeEventListener('touchstart', claimGesture);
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
      travel.current = null;
      resetStickVisual();
    }
    if (deleted || wasStick) publish();
  }

  function handleStickDown(e: PointerEvent<HTMLDivElement>) {
    if (stickPointer.current !== null || e.button !== 0) return;
    e.preventDefault();
    safeCapture(e.currentTarget, e.pointerId);
    const box = e.currentTarget.getBoundingClientRect();
    const next = startTouchStick(e.clientX - box.left, e.clientY - box.top, {
      width: box.width,
      height: box.height,
    });
    if (relative) travel.current = new RelativeTravel(e.clientX, e.clientY);
    stickPointer.current = e.pointerId;
    stickState.current = next;
    fingers.current.set(e.pointerId, next.directionMask);
    applyStickVisual(next, box.width, box.height);
    publish();
  }

  function handleStickMove(e: PointerEvent<HTMLDivElement>) {
    if (stickPointer.current !== e.pointerId || stickState.current === null) return;
    const box = e.currentTarget.getBoundingClientRect();
    if (travel.current) {
      travel.current.move(e.clientX, e.clientY);
      // A relative pad follows the contact without suggesting a sustained heading.
      const cursor = startTouchStick(e.clientX - box.left, e.clientY - box.top, box);
      applyStickVisual(cursor, box.width, box.height);
      publish();
      return;
    }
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
    sublabel: string,
    description: string,
    opts: { hold?: boolean; empty?: boolean; cooldown?: boolean; active?: boolean } = {},
  ) {
    const pressed = (heldButtons & bit) !== 0;
    const unavailable = opts.empty || opts.cooldown || opts.active;
    // Keep receiving pointerup/keyup when a press spends the last charge.
    const blocked = unavailable && !pressed;
    return (
      <button
        type="button"
        className={`fs-touch-btn is-${variant}`}
        aria-label={label}
        aria-description={description}
        aria-disabled={blocked || undefined}
        aria-pressed={opts.hold ? pressed : undefined}
        data-pressed={pressed ? 'true' : undefined}
        data-active={opts.active ? 'true' : undefined}
        data-empty={opts.empty ? 'true' : undefined}
        data-cooldown={opts.cooldown ? 'true' : undefined}
        onKeyDown={(e) => {
          if (e.key !== ' ' && e.key !== 'Enter') return;
          e.preventDefault();
          e.stopPropagation();
          if (blocked || e.repeat) return;
          fingers.current.set(-bit, bit);
          publish();
        }}
        onKeyUp={(e) => {
          if (e.key !== ' ' && e.key !== 'Enter') return;
          e.preventDefault();
          if (fingers.current.delete(-bit)) publish();
        }}
        onBlur={() => {
          if (fingers.current.delete(-bit)) publish();
        }}
        onClick={(e) => {
          // Real pointer presses already published on down. Hold controls (Fire) require a hold.
          if (e.detail === 0 && !opts.hold && !blocked) publish(bit);
        }}
        onPointerDown={(e) => {
          e.preventDefault();
          if (blocked || e.button !== 0) return;
          safeCapture(e.currentTarget, e.pointerId);
          fingers.current.set(e.pointerId, bit);
          publish();
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
      >
        <span className="fs-touch-btn-label" aria-hidden="true">{label}</span>
        <span className="fs-touch-btn-sub" aria-hidden="true">
          {bit === BIT.ACTIVE && active && <img src={active.icon} alt="" width={16} height={16} />}
          {sublabel}
        </span>
      </button>
    );
  }

  // A physical autofire toggle can arrive mid-hold. Keep the capture target until its release.
  const showFire = !pilot.autofireEnabled || (heldButtons & BIT.FIRE) !== 0;
  const stock = formatBombStock(pilot);
  const active = fittedActiveModule(pilot.modules);
  const recharging = !pilot.stasisActive && pilot.stasisPercent < 100;
  const stasisRemaining = formatSeconds(Math.round((pilot.stasisPercent / 100) * STASIS_ACTIVE_TICKS));
  const cooldown = pilot.activeCooldownTicks > 0 ? formatSeconds(pilot.activeCooldownTicks) : null;
  useTouchZones(padRef, controlsRef, slim ? watch : undefined,
    [showFire, active?.id, pilot.maxBombs > 0].join('/'));

  return (
    <>
      <div
        ref={padRef}
        className="fs-touch-stick-zone"
        data-steering={relative ? 'relative' : 'stick'}
        aria-description={relative ? 'Drag to move. Lift to stop.' : 'Drag and hold to steer. Lift to stop.'}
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

      <div ref={controlsRef} className="fs-touch-actions" role="group" aria-label="Flight controls">
        <button
          type="button"
          className="fs-touch-btn is-focus"
          aria-label="Focus"
          aria-pressed={focused}
          aria-description="Tap to toggle Precision Dodge."
          onKeyDown={(e) => {
            if (e.key !== ' ' && e.key !== 'Enter') return;
            e.stopPropagation();
            if (e.repeat) e.preventDefault();
          }}
          onPointerDown={(e) => {
            e.preventDefault();
            if (e.button === 0) toggleFocus();
          }}
          onClick={(e) => {
            if (e.detail === 0) toggleFocus();
          }}
        >
          <span className="fs-touch-btn-label" aria-hidden="true">Focus</span>
          <span className="fs-touch-btn-sub" aria-hidden="true">{focused ? 'ON' : 'OFF'}</span>
        </button>
        {pilot.maxBombs > 0 && actionButton(
          'Bomb', BIT.BOMB, 'bomb', `×${stock}`,
          `${stock} of ${pilot.maxBombs} bombs remaining. Tap to detonate.`,
          { empty: pilot.bombs <= 0 },
        )}
        {showFire && actionButton('Fire', BIT.FIRE, 'fire', 'HOLD', 'Hold to fire.', { hold: true })}
        {active && (active.gauge
          ? actionButton(
              active.button, BIT.ACTIVE, 'boost',
              pilot.stasisActive ? stasisRemaining : pilot.stasisPercent >= 100 ? 'RDY' : `${pilot.stasisPercent}%`,
              pilot.stasisActive
                ? `${pilot.stasisPercent}% charge. Field active.`
                : recharging
                  ? `${pilot.stasisPercent}% charge. Recharging.`
                  : `${pilot.stasisPercent}% charge. Ready. Tap to use.`,
              { cooldown: recharging, active: pilot.stasisActive },
            )
          : actionButton(
              active.button, BIT.ACTIVE, 'boost', cooldown ?? 'RDY',
              cooldown ? `Cooldown ${cooldown}.` : 'Ready.',
              { cooldown: cooldown !== null },
            ))}
      </div>
    </>
  );
}
