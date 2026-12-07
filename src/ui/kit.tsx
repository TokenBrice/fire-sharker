// Fire Sharker v0.2 — "FLIGHT DECK" UI primitives shared by HUD, overlays and Hangar.
//
// Crisp inline SVG icons (never unreliable unicode glyphs like ⛭ / ▸), focus-nav aware buttons,
// LED readouts and the modality-aware `<PromptBar>` (Xbox / PlayStation / Keyboard / Pointer glyphs).
import { useCallback, useRef, type ReactNode, type RefObject } from 'react';
import type { FocusNavItemProps } from './nav/useFocusNav';
import { useInputModality, type InputModality, type PadFamily } from './nav/inputModality';
import './styles/fonts.css';
import './styles/tokens.css';
import './styles/arcade.css';

export type Tone = 'neutral' | 'amber' | 'crimson' | 'emerald' | 'cyan' | 'lime' | 'cobalt' | 'violet' | 'p1' | 'p2' | 'off';

const cx = (...parts: (string | false | null | undefined)[]): string => parts.filter(Boolean).join(' ');
export { cx };

// ─────────────────────────────────────────────────────────────────────────────
// Icons (16×16 grid, currentColor)
// ─────────────────────────────────────────────────────────────────────────────

/** Gear polygon (`teeth` teeth, outer radius `ro`, root radius `ri`) centred on (8,8). */
function gearPath(teeth: number, ro: number, ri: number): string {
  const pts: string[] = [];
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i * step - Math.PI / 2;
    const corners: readonly (readonly [number, number])[] = [
      [ri, a - step * 0.5],
      [ro, a - step * 0.2],
      [ro, a + step * 0.2],
      [ri, a + step * 0.5],
    ];
    for (const [r, t] of corners) pts.push(`${(8 + r * Math.cos(t)).toFixed(2)},${(8 + r * Math.sin(t)).toFixed(2)}`);
  }
  return `M${pts.join('L')}Z`;
}

const OPTIONS_GEAR = gearPath(8, 7.4, 5.6);
const SALVAGE_GEAR = gearPath(6, 7.6, 5.4);

const ICONS = {
  options: (
    <>
      <path d={OPTIONS_GEAR} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx="8" cy="8" r="2.2" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </>
  ),
  salvage: <path d={`${SALVAGE_GEAR}M8 5.3L10.35 6.65V9.35L8 10.7L5.65 9.35V6.65Z`} fill="currentColor" fillRule="evenodd" />,
  fragment: (
    <>
      <path d="M8 1L13.5 6L8 15L2.5 6Z" fill="currentColor" />
      <path d="M2.5 6H13.5M8 1L6 6L8 15L10 6Z" fill="none" stroke="rgb(0 0 0 / 0.45)" strokeWidth="0.9" strokeLinejoin="round" />
    </>
  ),
  help: (
    <>
      <circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M5.9 6.1a2.1 2.1 0 1 1 3 1.9c-.6.3-.9.7-.9 1.4v.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
      <rect x="7.2" y="11.1" width="1.6" height="1.6" fill="currentColor" />
    </>
  ),
  play: <path d="M4 2L13.5 8L4 14Z" fill="currentColor" />,
  close: <path d="M3.5 3.5L12.5 12.5M12.5 3.5L3.5 12.5" stroke="currentColor" strokeWidth="2" strokeLinecap="square" />,
  restart: (
    <>
      <path d="M12.9 9.2A5 5 0 1 1 11.4 4.4" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M13.4 1.6V5.6H9.4Z" fill="currentColor" />
    </>
  ),
  abort: (
    <>
      <path d="M9 2.5H2.5V13.5H9" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M6 8H14M11 5L14 8L11 11" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="miter" />
    </>
  ),
  pause: (
    <>
      <rect x="3.5" y="2.5" width="3" height="11" fill="currentColor" />
      <rect x="9.5" y="2.5" width="3" height="11" fill="currentColor" />
    </>
  ),
  warning: (
    <>
      <path d="M8 1.5L15 14H1Z" fill="currentColor" />
      <rect x="7.1" y="5.6" width="1.8" height="4.6" fill="#000" />
      <rect x="7.1" y="11.2" width="1.8" height="1.6" fill="#000" />
    </>
  ),
  hangar: (
    <>
      <path d="M1 14.5V6.8L8 2.5L15 6.8V14.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M4.2 14.5V9.4H11.8V14.5M4.2 11.9H11.8" fill="none" stroke="currentColor" strokeWidth="1.3" />
    </>
  ),
  craft: (
    <path
      d="M10.6 1.8a3.6 3.6 0 0 0-3.4 4.8L1.8 12l2.2 2.2 5.4-5.4a3.6 3.6 0 0 0 4.8-3.4l-2.2 2.2-2.2-.4-.4-2.2z"
      fill="currentColor"
    />
  ),
  download: (
    <>
      <path d="M8 1.5V10M4.5 6.5L8 10L11.5 6.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M2 11V14H14V11" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </>
  ),
  shield: <path d="M8 1L14 3.4V7.6C14 11 11.4 13.7 8 15C4.6 13.7 2 11 2 7.6V3.4Z" fill="currentColor" />,
  armorBreak: (
    <>
      <path d="M8 1L14 3.4V7.6C14 11 11.4 13.7 8 15C4.6 13.7 2 11 2 7.6V3.4Z" fill="currentColor" />
      <path d="M8.6 2.4L6.6 6.6L9.4 8.2L7.2 13" fill="none" stroke="#000" strokeWidth="1.4" />
    </>
  ),
  bolt: <path d="M9.6 0.8L2.8 9.2H7.2L6.2 15.2L13.2 6.6H8.8Z" fill="currentColor" />,
  magnet: <path d="M2.5 1.5H6V8a2 2 0 0 0 4 0V1.5h3.5V8a5.5 5.5 0 0 1-11 0ZM2.5 4.2H6M10 4.2h3.5" fill="currentColor" stroke="#000" strokeWidth="0.8" />,
  radar: (
    <>
      <circle cx="8" cy="8" r="6.4" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="8" cy="8" r="3.4" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path d="M8 8L13.2 4.2A6.4 6.4 0 0 1 14.4 8Z" fill="currentColor" />
      <rect x="7" y="7" width="2" height="2" fill="currentColor" />
    </>
  ),
  burst: (
    <path
      d="M8 0.8L9.3 5.5L13.6 2.9L11 7.2L15.2 8L11 9.3L13.6 13.6L9.3 11L8 15.2L6.7 11L2.4 13.6L5 9.3L0.8 8L5 7.2L2.4 2.9L6.7 5.5Z"
      fill="currentColor"
    />
  ),
  powerUp: (
    <>
      <path d="M8 1.5L14 7.5H10.5V9H5.5V7.5H2Z" fill="currentColor" />
      <rect x="5.5" y="10.5" width="5" height="1.8" fill="currentColor" />
      <rect x="5.5" y="13.4" width="5" height="1.6" fill="currentColor" />
    </>
  ),
  shockwave: (
    <>
      <circle cx="8" cy="8" r="2.4" fill="currentColor" />
      <path d="M3.6 3.6a6.2 6.2 0 0 0 0 8.8M12.4 3.6a6.2 6.2 0 0 1 0 8.8" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </>
  ),
  swap: (
    <>
      <path d="M1.5 5H12M9 2L12 5L9 8" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <path d="M14.5 11H4M7 8L4 11L7 14" fill="none" stroke="currentColor" strokeWidth="1.7" />
    </>
  ),
  wingman: (
    <>
      <path d="M5 1.5L8 7.5H2Z" fill="currentColor" />
      <path d="M11 8.5L14 14.5H8Z" fill="currentColor" />
      <path d="M5 9V14.5M11 1.5V7" stroke="currentColor" strokeWidth="1.3" strokeDasharray="1.5 1.5" />
    </>
  ),
  star: <path d="M8 1L9.9 5.9L15 6.2L11 9.4L12.4 14.6L8 11.7L3.6 14.6L5 9.4L1 6.2L6.1 5.9Z" fill="currentColor" />,
  lock: (
    <>
      <path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <rect x="3" y="7" width="10" height="7.5" fill="currentColor" />
    </>
  ),
  fullscreen: (
    <path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" />
  ),
  target: (
    <>
      <circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M8 0.8V4.4M8 11.6V15.2M0.8 8H4.4M11.6 8H15.2" stroke="currentColor" strokeWidth="1.4" />
      <rect x="7" y="7" width="2" height="2" fill="currentColor" />
    </>
  ),
  chevronLeft: <path d="M10.5 2L4.5 8L10.5 14" fill="none" stroke="currentColor" strokeWidth="2.2" />,
  chevronRight: <path d="M5.5 2L11.5 8L5.5 14" fill="none" stroke="currentColor" strokeWidth="2.2" />,
  arrowUp: <path d="M8 2.5L13.5 10.5H2.5Z" fill="currentColor" />,
  arrowDown: <path d="M8 13.5L13.5 5.5H2.5Z" fill="currentColor" />,
  arrowLeft: <path d="M2.5 8L10.5 2.5V13.5Z" fill="currentColor" />,
  arrowRight: <path d="M13.5 8L5.5 2.5V13.5Z" fill="currentColor" />,
  dpad: (
    <path d="M5.8 1H10.2V5.8H15V10.2H10.2V15H5.8V10.2H1V5.8H5.8Z" fill="currentColor" stroke="#000" strokeWidth="0.6" />
  ),
  mouse: (
    <>
      <rect x="3.5" y="1" width="9" height="14" rx="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 1V6.5M3.5 6.5H12.5" stroke="currentColor" strokeWidth="1.3" />
      <path d="M8 1.6V6.2H4.2V5.5A3.8 3.8 0 0 1 8 1.6Z" fill="currentColor" />
    </>
  ),
  clock: (
    <>
      <circle cx="8" cy="8" r="6.4" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 4V8.5L11 10" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </>
  ),
  skull: (
    <>
      <path d="M8 1.5a6 6 0 0 0-6 6c0 2 1 3.4 2.4 4.1V14.5h7.2v-2.9C13 10.9 14 9.5 14 7.5a6 6 0 0 0-6-6Z" fill="currentColor" />
      <rect x="4.6" y="6.4" width="2.4" height="2.6" fill="#000" />
      <rect x="9" y="6.4" width="2.4" height="2.6" fill="#000" />
    </>
  ),
  chain: (
    <>
      <rect x="1.2" y="5.2" width="7.6" height="5.6" rx="2.8" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <rect x="7.2" y="5.2" width="7.6" height="5.6" rx="2.8" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </>
  ),
  graze: (
    <>
      <circle cx="6" cy="10" r="2.6" fill="currentColor" />
      <path d="M9.5 2.5A8 8 0 0 1 13.5 6.5M8.2 5.2A4.6 4.6 0 0 1 10.8 7.8" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </>
  ),
  plus: <path d="M8 2.5V13.5M2.5 8H13.5" stroke="currentColor" strokeWidth="2.2" />,
  minus: <path d="M2.5 8H13.5" stroke="currentColor" strokeWidth="2.2" />,
  sound: (
    <>
      <path d="M1.5 5.5H4.5L8.5 2V14L4.5 10.5H1.5Z" fill="currentColor" />
      <path d="M10.6 5.2a3.6 3.6 0 0 1 0 5.6M12.4 3.2a6.2 6.2 0 0 1 0 9.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </>
  ),
  muted: (
    <>
      <path d="M1.5 5.5H4.5L8.5 2V14L4.5 10.5H1.5Z" fill="currentColor" />
      <path d="M10.5 5.5L14.5 10.5M14.5 5.5L10.5 10.5" stroke="currentColor" strokeWidth="1.6" />
    </>
  ),
  airframe: (
    <path d="M8 0.8L9.4 5.6L15 9.4V11L9.4 9.6L9 12.6L11 14.2V15.2L8 14.4L5 15.2V14.2L7 12.6L6.6 9.6L1 11V9.4L6.6 5.6Z" fill="currentColor" />
  ),
  hammer: (
    <>
      <path d="M2 3.5H11.5L14 6L11.5 8.5H9.2V14.5H6.2V8.5H2V3.5Z" fill="currentColor" />
    </>
  ),
  frost: (
    <>
      <path d="M8 1.5V14.5M2.3 4.8L13.7 11.2M13.7 4.8L2.3 11.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
      <circle cx="8" cy="8" r="2" fill="currentColor" />
    </>
  ),
  wind: (
    <>
      <path d="M1.5 5H11.5a2 2 0 1 0-1.6-3.2M1.5 8.5H13.5a2 2 0 1 1-1.6 3.2M1.5 12H8.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
    </>
  ),
  flame: (
    <path d="M8.5 1.2C11.5 4.2 13.5 6.8 13.5 10a5.5 5.5 0 0 1-11 0c0-2.2 1.2-4.2 2.8-5.6 0 1.4.8 2.2 1.8 2.2-.3-2 .4-3.8 1.4-5.4Z" fill="currentColor" />
  ),
  duo: (
    <>
      <polygon points="5.5,2 10,8 5.5,14 1,8" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <polygon points="10.5,2 15,8 10.5,14 6,8" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </>
  ),
} as const;

export type IconName = keyof typeof ICONS;

export function Icon(p: { readonly name: IconName; readonly size?: number; readonly className?: string; readonly title?: string }) {
  const size = p.size ?? 16;
  return (
    <svg
      className={cx('fs-icon', p.className)}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-hidden={p.title === undefined ? true : undefined}
      role={p.title === undefined ? undefined : 'img'}
      focusable="false"
    >
      {p.title !== undefined && <title>{p.title}</title>}
      {ICONS[p.name]}
    </svg>
  );
}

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
  /** Optional feedback handler fired when a disabled (`aria-disabled`) button is clicked or confirmed. */
  readonly onDisabledActivate?: () => void;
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
 * item still reads out to screen readers and still shows *why* it is locked. Pointer
 * hover only moves the cursor in pointer modality; clicks ALWAYS work.
 */
export function NavButton(p: NavButtonProps) {
  const { ref, tabIndex, onFocus, onPointerMove } = p.nav;
  return (
    <button
      type="button"
      ref={ref}
      tabIndex={tabIndex}
      onFocus={onFocus}
      onPointerMove={onPointerMove}
      data-nav-index={p.nav['data-nav-index']}
      data-focused={p.nav['data-focused']}
      data-nav-zone={p.nav['data-nav-zone']}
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
        else p.onDisabledActivate?.();
      }}
    >
      {p.children}
    </button>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Readouts
// ─────────────────────────────────────────────────────────────────────────────

export function Badge(p: { readonly tone?: Tone; readonly pulse?: boolean; readonly testId?: string; readonly className?: string; readonly children: ReactNode }) {
  return (
    <span className={cx('fs-badge', `tone-${p.tone ?? 'neutral'}`, p.pulse === true && 'is-pulse', p.className)} data-testid={p.testId}>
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
  readonly 'data-armor'?: 'active' | 'broken';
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
      data-armor={p['data-armor']}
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

// ─────────────────────────────────────────────────────────────────────────────
// Modality-aware prompt bar
// ─────────────────────────────────────────────────────────────────────────────

export type PromptIntent = 'move' | 'adjust' | 'confirm' | 'cancel' | 'tabs' | 'alt' | 'alt2' | 'start' | 'page' | 'pause';

export interface PromptAction {
  readonly intent: PromptIntent;
  readonly label: string;
  /** Keyboard keycap override (e.g. `'X'` when Escape is owned by the pause toggle). */
  readonly keys?: readonly string[];
  readonly hidden?: boolean;
}

type GlyphSpec =
  | { readonly kind: 'face'; readonly face: 'a' | 'b' | 'x' | 'y'; readonly text: string }
  | { readonly kind: 'ps'; readonly shape: 'cross' | 'circle' | 'square' | 'triangle' }
  | { readonly kind: 'cap'; readonly text: string }
  | { readonly kind: 'icon'; readonly icon: IconName };

const PAD_GLYPHS: Readonly<Record<'xbox' | 'generic', Readonly<Record<PromptIntent, readonly GlyphSpec[]>>>> = {
  xbox: {
    move: [{ kind: 'icon', icon: 'dpad' }],
    adjust: [{ kind: 'icon', icon: 'arrowLeft' }, { kind: 'icon', icon: 'arrowRight' }],
    confirm: [{ kind: 'face', face: 'a', text: 'A' }],
    cancel: [{ kind: 'face', face: 'b', text: 'B' }],
    tabs: [{ kind: 'cap', text: 'LB' }, { kind: 'cap', text: 'RB' }],
    alt: [{ kind: 'face', face: 'x', text: 'X' }],
    alt2: [{ kind: 'face', face: 'y', text: 'Y' }],
    start: [{ kind: 'cap', text: 'MENU' }],
    page: [{ kind: 'cap', text: 'LT' }, { kind: 'cap', text: 'RT' }],
    pause: [{ kind: 'cap', text: 'MENU' }],
  },
  generic: {
    move: [{ kind: 'icon', icon: 'dpad' }],
    adjust: [{ kind: 'icon', icon: 'arrowLeft' }, { kind: 'icon', icon: 'arrowRight' }],
    confirm: [{ kind: 'cap', text: 'A' }],
    cancel: [{ kind: 'cap', text: 'B' }],
    tabs: [{ kind: 'cap', text: 'LB' }, { kind: 'cap', text: 'RB' }],
    alt: [{ kind: 'cap', text: 'X' }],
    alt2: [{ kind: 'cap', text: 'Y' }],
    start: [{ kind: 'cap', text: 'START' }],
    page: [{ kind: 'cap', text: 'LT' }, { kind: 'cap', text: 'RT' }],
    pause: [{ kind: 'cap', text: 'START' }],
  },
};

const PS_GLYPHS: Readonly<Record<PromptIntent, readonly GlyphSpec[]>> = {
  move: [{ kind: 'icon', icon: 'dpad' }],
  adjust: [{ kind: 'icon', icon: 'arrowLeft' }, { kind: 'icon', icon: 'arrowRight' }],
  confirm: [{ kind: 'ps', shape: 'cross' }],
  cancel: [{ kind: 'ps', shape: 'circle' }],
  tabs: [{ kind: 'cap', text: 'L1' }, { kind: 'cap', text: 'R1' }],
  alt: [{ kind: 'ps', shape: 'square' }],
  alt2: [{ kind: 'ps', shape: 'triangle' }],
  start: [{ kind: 'cap', text: 'OPTIONS' }],
  page: [{ kind: 'cap', text: 'L2' }, { kind: 'cap', text: 'R2' }],
  pause: [{ kind: 'cap', text: 'OPTIONS' }],
};

const KEY_GLYPHS: Readonly<Record<PromptIntent, readonly GlyphSpec[]>> = {
  move: [
    { kind: 'icon', icon: 'arrowLeft' },
    { kind: 'icon', icon: 'arrowUp' },
    { kind: 'icon', icon: 'arrowDown' },
    { kind: 'icon', icon: 'arrowRight' },
  ],
  adjust: [{ kind: 'icon', icon: 'arrowLeft' }, { kind: 'icon', icon: 'arrowRight' }],
  confirm: [{ kind: 'cap', text: 'ENTER' }],
  cancel: [{ kind: 'cap', text: 'ESC' }],
  tabs: [{ kind: 'cap', text: 'Q' }, { kind: 'cap', text: 'E' }],
  alt: [{ kind: 'cap', text: 'C' }],
  alt2: [{ kind: 'cap', text: 'V' }],
  start: [{ kind: 'cap', text: 'F' }],
  page: [{ kind: 'cap', text: 'PG UP' }, { kind: 'cap', text: 'PG DN' }],
  pause: [{ kind: 'cap', text: 'ESC' }],
};

/** Glyph specs for one prompt in the given modality (pure; exported for tests). */
export function promptGlyphs(intent: PromptIntent, modality: InputModality, family: PadFamily, keys?: readonly string[]): readonly GlyphSpec[] {
  if (modality === 'gamepad') return family === 'ps' ? PS_GLYPHS[intent] : PAD_GLYPHS[family][intent];
  if (modality === 'pointer' && intent === 'confirm') return [{ kind: 'icon', icon: 'mouse' }];
  if (keys !== undefined && keys.length > 0) return keys.map((text) => ({ kind: 'cap', text }) as const);
  return KEY_GLYPHS[intent];
}

const PS_SHAPES: Readonly<Record<'cross' | 'circle' | 'square' | 'triangle', ReactNode>> = {
  cross: <path d="M4.5 4.5L11.5 11.5M11.5 4.5L4.5 11.5" stroke="currentColor" strokeWidth="1.8" />,
  circle: <circle cx="8" cy="8" r="3.8" fill="none" stroke="currentColor" strokeWidth="1.7" />,
  square: <rect x="4.6" y="4.6" width="6.8" height="6.8" fill="none" stroke="currentColor" strokeWidth="1.7" />,
  triangle: <path d="M8 3.8L12.2 11.4H3.8Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />,
};

function Glyph({ g }: { readonly g: GlyphSpec }) {
  switch (g.kind) {
    case 'face':
      return <kbd className={cx('fs-glyph is-face', `face-${g.face}`)}>{g.text}</kbd>;
    case 'ps':
      return (
        <kbd className={cx('fs-glyph is-face is-ps', `ps-${g.shape}`)} aria-label={g.shape}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            {PS_SHAPES[g.shape]}
          </svg>
        </kbd>
      );
    case 'cap':
      return <kbd className="fs-glyph">{g.text}</kbd>;
    case 'icon':
      return (
        <kbd className="fs-glyph is-icon">
          <Icon name={g.icon} size={12} />
        </kbd>
      );
  }
}

/** Footer of live button glyphs matching the active input device. */
export function PromptBar(p: { readonly actions: readonly PromptAction[]; readonly className?: string; readonly testId?: string }) {
  const { modality, padFamily } = useInputModality();
  return (
    <footer className={cx('fs-prompt-bar', p.className)} data-modality={modality} data-pad={padFamily} data-testid={p.testId ?? 'prompt-bar'}>
      {p.actions
        .filter((a) => a.hidden !== true)
        .map((a) => (
          <span key={`${a.intent}-${a.label}`} className="fs-prompt" data-intent={a.intent}>
            <span className="fs-prompt-glyphs">
              {promptGlyphs(a.intent, modality, padFamily, a.keys).map((g, i) => (
                <Glyph key={i} g={g} />
              ))}
            </span>
            <span className="fs-prompt-label">{a.label}</span>
          </span>
        ))}
    </footer>
  );
}
