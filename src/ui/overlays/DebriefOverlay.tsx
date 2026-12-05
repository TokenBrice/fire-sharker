// Fire Sharker v0.1 — Debrief (debrief !== null): outcome, clear time, boss verdict,
// unified Squadron payout, deterministic state hash and exit actions.
import type { DebriefSummarySnapshot, GameActions, HudSnapshot } from '@app/hudStore';
import { STRINGS_EN } from '@content/strings.en';
import { useFocusNav } from '../nav/useFocusNav';
import { Badge, NavButton, Readout, cx, useClickOnConfirm } from '../kit';
import { bossOutcomeLabel, formatClock, formatCount, formatHash, formatScore } from '../format';

export interface DebriefOverlayProps {
  readonly snapshot: HudSnapshot;
  readonly actions: GameActions;
}

function outcomeBanner(d: DebriefSummarySnapshot): { readonly text: string; readonly tone: 'emerald' | 'crimson' | 'amber' } {
  switch (d.outcome) {
    case 'victory':
      return { text: 'SECTOR CLEARED!', tone: 'emerald' };
    case 'game_over':
      return { text: 'SORTIE FAILED', tone: 'crimson' };
    case 'abort':
      return { text: 'SORTIE ABORTED', tone: 'amber' };
  }
}

export function DebriefOverlay({ snapshot: s, actions }: DebriefOverlayProps) {
  const { containerRef, onConfirm } = useClickOnConfirm();
  const d = s.debrief;
  const nav = useFocusNav({
    itemCount: 3,
    enabled: d !== null,
    onConfirm,
    onFocusChange: () => actions.playUiCue('ui_nav'),
  });
  if (d === null) return null;

  const banner = outcomeBanner(d);
  const boss = bossOutcomeLabel(d);
  const r = d.rewards;

  return (
    <div className="fs-modal" ref={containerRef} role="dialog" aria-modal="true" aria-labelledby="debrief-title" data-testid="debrief-overlay">
      <div className="fs-modal-card is-wide fs-debrief">
        <span className="fs-rf-kicker">{STRINGS_EN.debrief.title} · {d.mode === 'coop' ? '2P CO-OP' : 'SOLO'}</span>
        <h2 id="debrief-title" className={cx('fs-debrief-banner', `tone-${banner.tone}`)} data-testid="debrief-outcome" data-outcome={d.outcome}>
          {banner.text}
        </h2>

        <div className="fs-debrief-grid">
          <section className="fs-panel" aria-label="Sortie result">
            <Readout big label={STRINGS_EN.debrief.score} value={formatScore(d.score)} tone="amber" testId="debrief-score" />
            <Readout label="CLEAR TIME" value={formatClock(d.tick)} tone="cyan" testId="debrief-time" />
            <Readout
              label="BOSS"
              value={
                <Badge tone={boss === 'FULL DISMANTLE!' ? 'emerald' : boss === 'DEFEATED' ? 'cyan' : boss === 'RETREATED' ? 'amber' : 'off'} pulse={boss === 'FULL DISMANTLE!'}>
                  {boss}
                </Badge>
              }
              testId="debrief-boss"
            />
            {d.sectorNoHit && (
              <div className="fs-readout">
                <span className="fs-readout-label">{STRINGS_EN.debrief.noHitBonus}</span>
                <Badge tone="emerald" testId="debrief-nohit">
                  SECTOR NO-HIT ★
                </Badge>
              </div>
            )}
          </section>

          <section className="fs-panel fs-payout" aria-label="Squadron payout" data-testid="debrief-payout">
            <header className="fs-section-head">UNIFIED SQUADRON PAYOUT</header>
            <Readout label={STRINGS_EN.hangar.salvage} value={`+${formatCount(r.salvage)}`} tone="amber" testId="debrief-salvage" />
            <Readout label={`SQUADRON ${STRINGS_EN.debrief.xp}`} value={`+${formatCount(r.squadronXp)}`} tone="cyan" testId="debrief-xp" />
            <Readout label={STRINGS_EN.hud.fragments} value={`+${r.blueprintFragments}`} tone="emerald" testId="debrief-fragments" />
            {r.newBlueprints.length > 0 && (
              <div className="fs-new-bps" data-testid="debrief-new-blueprints">
                <span className="fs-readout-label">NEW BLUEPRINTS</span>
                <ul>
                  {r.newBlueprints.map((id) => (
                    <li key={id}>
                      <Badge tone="emerald">UNLOCKED</Badge> {STRINGS_EN.blueprints[id].name.toUpperCase()}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>

        <div className="fs-hash" aria-label="Deterministic final state hash">
          STATE HASH <code data-testid="debrief-hash">{formatHash(d.finalStateHash)}</code>
        </div>

        <div className="fs-row fs-debrief-actions">
          <NavButton nav={nav.getItemProps(0)} className="fs-btn-primary" testId="debrief-hangar" onActivate={() => actions.openHangar()}>
            ⚙ {STRINGS_EN.debrief.returnToHangar}
          </NavButton>
          <NavButton nav={nav.getItemProps(1)} testId="debrief-again" onActivate={() => actions.startSortie({ mode: d.mode })}>
            ↻ SORTIE AGAIN
          </NavButton>
          <NavButton nav={nav.getItemProps(2, { disabled: !d.hasReplay })} disabled={!d.hasReplay} testId="debrief-replay" onActivate={() => actions.downloadReplay()}>
            ⤓ DOWNLOAD REPLAY (.json)
          </NavButton>
        </div>
      </div>
    </div>
  );
}
