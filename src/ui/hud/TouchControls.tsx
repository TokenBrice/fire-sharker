import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import type { PilotHudSnapshot } from '@app/hudStore';
import { INPUT_BIT as BIT } from '@sim/constants';

type Props = {
  pilot: PilotHudSnapshot;
  setMask: (mask: number | null) => void;
};

const DIRECTIONS = [
  BIT.RIGHT, BIT.RIGHT | BIT.DOWN, BIT.DOWN, BIT.DOWN | BIT.LEFT,
  BIT.LEFT, BIT.LEFT | BIT.UP, BIT.UP, BIT.UP | BIT.RIGHT,
] as const;

export function TouchControls({ pilot, setMask }: Props) {
  const fingers = useRef(new Map<number, number>());
  const stickPointer = useRef<number | null>(null);
  const focus = useRef(false);
  const [focused, setFocused] = useState(false);
  const stick = useRef<HTMLDivElement>(null);

  function publish() {
    let mask = focus.current ? BIT.FOCUS : 0;
    for (const held of fingers.current.values()) mask |= held;
    setMask(mask);
  }

  function centerStick() {
    stick.current?.style.removeProperty('--stick-x');
    stick.current?.style.removeProperty('--stick-y');
  }

  const reset = useCallback(() => {
    fingers.current.clear();
    stickPointer.current = null;
    focus.current = false;
    setFocused(false);
    centerStick();
    setMask(null);
  }, [setMask]);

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
    if (!fingers.current.delete(e.pointerId)) return;
    if (stickPointer.current === e.pointerId) {
      stickPointer.current = null;
      centerStick();
    }
    publish();
  }

  function steer(e: PointerEvent<HTMLDivElement>) {
    if (stickPointer.current !== e.pointerId) return;
    const box = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - box.left) / box.width * 2 - 1;
    const y = (e.clientY - box.top) / box.height * 2 - 1;
    const distance = Math.hypot(x, y);
    const sector = (Math.round(Math.atan2(y, x) / (Math.PI / 4)) + 8) % 8;
    fingers.current.set(e.pointerId, distance < 0.19 ? 0 : DIRECTIONS[sector]!);
    const scale = 30 / Math.max(1, distance);
    e.currentTarget.style.setProperty('--stick-x', x * scale + '%');
    e.currentTarget.style.setProperty('--stick-y', y * scale + '%');
    publish();
  }

  function toggleFocus() {
    focus.current = !focus.current;
    setFocused(focus.current);
    publish();
  }

  function actionButton(label: string, bit: number) {
    return <button type="button"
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
        e.currentTarget.setPointerCapture(e.pointerId);
        fingers.current.set(e.pointerId, bit);
        publish();
      }}
      onPointerUp={release} onPointerCancel={reset} onLostPointerCapture={release}>
      {label}
    </button>;
  }

  return <>
    <div className="fs-touch-stick" ref={stick} role="group" aria-label="Eight-way movement pad"
      onPointerDown={(e) => {
        if (stickPointer.current !== null) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        stickPointer.current = e.pointerId;
        steer(e);
      }}
      onPointerMove={steer} onPointerUp={release} onPointerCancel={reset} onLostPointerCapture={release}>
      <span aria-hidden="true">✥</span>
    </div>
    <div className="fs-touch-actions" role="group" aria-label="Flight controls">
      <button type="button" aria-pressed={focused}
        onPointerDown={toggleFocus} onClick={(e) => { if (e.detail === 0) toggleFocus(); }}>
        Focus
      </button>
      {pilot.maxBombs > 0 && actionButton('Bomb', BIT.BOMB)}
      {!pilot.autofireEnabled && actionButton('Fire', BIT.FIRE)}
      {pilot.modules.includes('sys_thruster_afterburner') && actionButton('Boost', BIT.ACTIVE)}
    </div>
  </>;
}
