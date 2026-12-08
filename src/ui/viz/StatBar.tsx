// Fire Sharker v0.2 — segmented horizontal stat bar with an emerald (gain) / crimson (loss) delta ghost.
// v0.7: deltas are computed from the CLAMPED segment values (a preview past the cap never reads as a gain),
// exposed as `data-delta` / `is-clamped` for crisp hatched gain / struck loss indicators (`viz.css`).
import { cx, type Tone } from '../kit';
import './viz.css';

export interface StatBarProps {
  readonly label: string;
  /** Current value in segments (0..segments; fractional values round). */
  readonly value: number;
  /** Previewed value (focus / hover): gains render as emerald ghosts, losses as crimson ghosts. */
  readonly preview?: number | null;
  readonly segments?: number;
  readonly tone?: Tone;
  /** Optional right-aligned readout (e.g. `"+15%"`, `"704"`). */
  readonly valueText?: string;
  readonly compact?: boolean;
  readonly testId?: string;
  readonly className?: string;
}

export type SegmentState = 'on' | 'off' | 'gain' | 'loss';

/** Clamp a stat value into `0..segments` whole segments (non-finite → `0`). */
export function clampSegments(value: number, segments: number): number {
  const n = Math.max(1, Math.floor(segments));
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(n, Math.round(value)));
}

export interface StatDelta {
  /** Clamped current segments. */
  readonly value: number;
  /** Clamped previewed segments (`=== value` when no preview). */
  readonly preview: number;
  /** `preview - value` on clamped segments. */
  readonly delta: number;
  /** True when the raw preview lies outside `0..segments` (clamped at the cap / floor). */
  readonly clamped: boolean;
}

/** Pure clamped delta of `value` → `preview` (exported for tests). */
export function statDelta(value: number, preview: number | null | undefined, segments: number): StatDelta {
  const n = Math.max(1, Math.floor(segments));
  const v = clampSegments(value, n);
  if (preview === null || preview === undefined) return { value: v, preview: v, delta: 0, clamped: false };
  const pv = clampSegments(preview, n);
  const raw = Math.round(preview);
  return { value: v, preview: pv, delta: pv - v, clamped: Number.isFinite(preview) && (raw > n || raw < 0) };
}

/** Pure segment states for `value` → `preview` (exported for tests). */
export function statSegments(value: number, preview: number | null | undefined, segments: number): SegmentState[] {
  const n = Math.max(1, Math.floor(segments));
  const { value: v, preview: pv } = statDelta(value, preview, n);
  const out: SegmentState[] = [];
  for (let i = 0; i < n; i++) {
    if (i < Math.min(v, pv)) out.push('on');
    else if (i < pv) out.push('gain');
    else if (i < v) out.push('loss');
    else out.push('off');
  }
  return out;
}

export function StatBar(p: StatBarProps) {
  const segments = p.segments ?? 5;
  const states = statSegments(p.value, p.preview, segments);
  const d = statDelta(p.value, p.preview, segments);
  const delta = d.delta;
  return (
    <div
      className={cx(
        'fs-statbar',
        `tone-${p.tone ?? 'cyan'}`,
        p.compact === true && 'is-compact',
        delta > 0 && 'has-gain',
        delta < 0 && 'has-loss',
        d.clamped && 'is-clamped',
        p.className,
      )}
      role="meter"
      aria-label={p.label}
      aria-valuemin={0}
      aria-valuemax={segments}
      aria-valuenow={d.value}
      data-testid={p.testId}
      data-value={Math.round(p.value)}
      data-preview={p.preview ?? undefined}
      data-delta={delta !== 0 ? (delta > 0 ? `+${delta}` : String(delta)) : undefined}
      aria-valuetext={delta !== 0 ? `${d.value} → ${d.preview}${d.clamped ? ' (capped)' : ''}` : undefined}
    >
      <span className="fs-statbar-label">{p.label}</span>
      <span className="fs-statbar-track" aria-hidden="true">
        {states.map((st, i) => (
          <i key={i} className={`is-${st}`} />
        ))}
      </span>
      {p.valueText !== undefined && <span className="fs-statbar-value">{p.valueText}</span>}
    </div>
  );
}
