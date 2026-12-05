// Fire Sharker v0.1 — tiny arcade UI primitives shared by HUD, overlays and Hangar.
import { useCallback, useRef, type ReactNode, type RefObject } from 'react';
import type { FocusNavItemProps } from './nav/useFocusNav';
import './styles/arcade.css';

export type Tone = 'neutral' | 'amber' | 'crimson' | 'emerald' | 'cyan' | 'p1' | 'p2' | 'off';

const cx = (...parts: (string | false | null | undefined)[]): string => parts.filter(Boolean).join(' ');
export { cx };

// ─────────────────────────────────────────────────────────────────────────────
// Focus-nav plumbing
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Pad / keyboard confirm → synthesize a click on the cursor item, so mouse, gamepad
 * and keyboard all funnel through the exact same `onClick` handler.
 */
export function useClickOnConfirm(): {
  readonly containerRef: RefObject<HTMLDivElement | null>;
  readonly onConfirm: (index: number) => void;
} {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onConfirm = useCallback((index: number) => {
    const el = containerRef.current?.querySelector<HTMLElement>(`[data-nav-index="${index}"]`);
    el?.click();
  }, []);
  return { containerRef, onConfirm };
}

export interface NavButtonProps {
  readonly nav: FocusNavItemProps;
  readonly onActivate: () => void;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly testId?: string;
  readonly pressed?: boolean;
  readonly ariaLabel?: string;
  readonly title?: string;
  readonly role?: 'tab' | 'option' | 'switch';
  readonly selected?: boolean;
  readonly controls?: string;
  readonly children: ReactNode;
}

/**
 * Focus-nav aware button. Uses `aria-disabled` (not the native attribute) so a locked
 * item still reads out to screen readers and still shows *why* it is locked.
 */
export function NavButton(p: NavButtonProps) {
  const { ref, tabIndex, onFocus, onPointerEnter } = p.nav;
  return (
    <button
      type="button"
      ref={ref}
      tabIndex={tabIndex}
      onFocus={onFocus}
      onPointerEnter={onPointerEnter}
      data-nav-index={p.nav['data-nav-index']}
      data-focused={p.nav['data-focused']}
      aria-disabled={p.disabled === true ? true : undefined}
      aria-pressed={p.role === undefined ? p.pressed : undefined}
      role={p.role}
      aria-selected={p.role === 'tab' || p.role === 'option' ? p.selected === true : undefined}
      aria-checked={p.role === 'switch' ? p.pressed === true : undefined}
      aria-controls={p.controls}
      aria-label={p.ariaLabel}
      title={p.title}
      data-testid={p.testId}
      className={cx('fs-btn', p.className)}
      onClick={() => {
        if (p.disabled !== true) p.onActivate();
      }}
    >
      {p.children}
    </button>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Readouts
// ─────────────────────────────────────────────────────────────────────────────

export function Badge(p: { readonly tone?: Tone; readonly pulse?: boolean; readonly testId?: string; readonly children: ReactNode }) {
  return (
    <span className={cx('fs-badge', `tone-${p.tone ?? 'neutral'}`, p.pulse === true && 'is-pulse')} data-testid={p.testId}>
      {p.children}
    </span>
  );
}

/** Horizontal segmented LED gauge (crisp 1px segments, no gradients). */
export function Gauge(p: {
  readonly percent: number;
  readonly tone?: Tone;
  readonly segments?: number;
  readonly label?: string;
  readonly testId?: string;
  readonly className?: string;
}) {
  const pct = Math.max(0, Math.min(100, Math.round(p.percent)));
  return (
    <div
      className={cx('fs-gauge', `tone-${p.tone ?? 'emerald'}`, p.className)}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-label={p.label}
      data-testid={p.testId}
      style={{ ['--fill' as string]: `${pct}%`, ['--segments' as string]: String(p.segments ?? 20) }}
    >
      <div className="fs-gauge-fill" />
    </div>
  );
}

/** Row of LED pips: `filled` lit, the rest dark. */
export function Pips(p: {
  readonly states: readonly boolean[];
  readonly tone?: Tone;
  readonly shape?: 'square' | 'round' | 'ship';
  readonly label: string;
  readonly testId?: string;
}) {
  const lit = p.states.filter(Boolean).length;
  return (
    <span
      className={cx('fs-pips', `tone-${p.tone ?? 'amber'}`, `shape-${p.shape ?? 'square'}`)}
      role="img"
      aria-label={`${p.label} ${lit} of ${p.states.length}`}
      data-testid={p.testId}
      data-value={lit}
    >
      {p.states.map((on, i) => (
        <i key={i} className={on ? 'on' : 'off'} />
      ))}
    </span>
  );
}

/** Label / value readout row used in wings and the Hangar header. */
export function Readout(p: {
  readonly label: string;
  readonly value: ReactNode;
  readonly tone?: Tone;
  readonly testId?: string;
  readonly big?: boolean;
}) {
  return (
    <div className={cx('fs-readout', p.big === true && 'is-big')}>
      <span className="fs-readout-label">{p.label}</span>
      <span className={cx('fs-readout-value', `tone-${p.tone ?? 'neutral'}`)} data-testid={p.testId}>
        {p.value}
      </span>
    </div>
  );
}
