// Fire Sharker v0.2 — segmented horizontal stat bar with an emerald (gain) / crimson (loss) delta ghost.
import { cx, type Tone } from '../kit';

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

/** Pure segment states for `value` → `preview` (exported for tests). */
export function statSegments(value: number, preview: number | null | undefined, segments: number): SegmentState[] {
  const n = Math.max(1, Math.floor(segments));
  const v = Math.max(0, Math.min(n, Math.round(value)));
  const pv = preview === null || preview === undefined ? v : Math.max(0, Math.min(n, Math.round(preview)));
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
  const delta = p.preview === null || p.preview === undefined ? 0 : Math.round(p.preview) - Math.round(p.value);
  return (
    <div
      className={cx('fs-statbar', `tone-${p.tone ?? 'cyan'}`, p.compact === true && 'is-compact', delta > 0 && 'has-gain', delta < 0 && 'has-loss', p.className)}
      role="meter"
      aria-label={p.label}
      aria-valuemin={0}
      aria-valuemax={segments}
      aria-valuenow={Math.round(p.value)}
      data-testid={p.testId}
      data-value={Math.round(p.value)}
      data-preview={p.preview ?? undefined}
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
