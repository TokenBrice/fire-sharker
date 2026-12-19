import type { PilotHudSnapshot } from '@app/hudStore';

/** Gold diamonds stay distinct from ordinary shield charges on all three HUD layouts. */
export function GuardPips({ pilot }: { pilot: PilotHudSnapshot }) {
  const uses = pilot.trophyGuardUses ?? 0;
  if (uses <= 0) return null;
  const label = `Sovereign Trophy · ${uses} fatal-hit guard${uses === 1 ? '' : 's'} remaining`;
  return (
    <span className="fs-guard-pips" role="img" title={label} aria-label={label}>
      {Array.from({ length: uses }, (_, i) => <i key={i} />)}
    </span>
  );
}
