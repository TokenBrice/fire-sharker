// Fire Sharker v0.2 — currency cost tag: custom SVG Salvage gear (amber) / Fragment shard (violet)
// with a clear `NEED X MORE` affordance when the squadron can't pay yet.
import { formatCount } from '../format';
import { Icon, cx } from '../kit';

export type Currency = 'salvage' | 'fragments';

export interface CostTagProps {
  readonly cost: number;
  readonly currency: Currency;
  /** Current balance; omit to render a plain price. */
  readonly have?: number;
  readonly compact?: boolean;
  readonly testId?: string;
  readonly className?: string;
}

export const CURRENCY_LABEL: Readonly<Record<Currency, string>> = { salvage: 'SALVAGE', fragments: 'FRAGMENTS' };

/** Units still missing (0 when affordable or no balance given). */
export function costShortfall(cost: number, have: number | undefined): number {
  return have === undefined ? 0 : Math.max(0, cost - have);
}

/** Inline currency amount with its glyph (no affordability state). */
export function CurrencyAmount(p: { readonly amount: number | string; readonly currency: Currency; readonly testId?: string; readonly className?: string }) {
  return (
    <span className={cx('fs-currency', `is-${p.currency}`, p.className)} data-testid={p.testId}>
      <Icon name={p.currency === 'salvage' ? 'salvage' : 'fragment'} size={14} />
      <b>{typeof p.amount === 'number' ? formatCount(p.amount) : p.amount}</b>
    </span>
  );
}

export function CostTag(p: CostTagProps) {
  const short = costShortfall(p.cost, p.have);
  const label = CURRENCY_LABEL[p.currency];
  return (
    <span
      className={cx('fs-cost', `is-${p.currency}`, short > 0 && 'is-short', p.compact === true && 'is-compact', p.className)}
      data-testid={p.testId}
      data-short={short}
      aria-label={short > 0 ? `${p.cost} ${label}, need ${short} more` : `${p.cost} ${label}`}
    >
      <Icon name={p.currency === 'salvage' ? 'salvage' : 'fragment'} size={14} />
      <b>{formatCount(p.cost)}</b>
      {short > 0 && <span className="fs-cost-need">NEED {formatCount(short)} MORE</span>}
    </span>
  );
}
