// Fire Sharker v0.4 — Debrief "Sortie Report" (debrief !== null).
//
// Displays Salvage earned, Contract Bounty bonus (`debrief.contractSalvageBonus`), Hammers & Sponsor
// Boons taken (`debrief.hammersTaken` / `debrief.boonsTaken`), and Mirror Upgrades Ready count
// (`snapshot.mirrorNodes.filter(n => n.canAfford).length`). Zero retired XP / Rank / Fragments /
// Blueprints clutter!
import { useEffect, useState, type ReactNode } from 'react';
import type { DebriefSummarySnapshot, GameActions, HudSnapshot } from '@app/hudStore';
import { BOONS, HAMMERS, SPONSORS } from '@content/boons';
import { CONTRACTS } from '@content/contracts';
import { STRINGS_EN } from '@content/strings.en';
import { MAX_WEAPON_LEVEL } from '@sim/constants';
import { craftableNow, nextUpgradeGoal, type CraftableEntry } from '../progressModel';
import { useFocusNav, useModalFocusTrap, type ZoneLinks } from '../nav/useFocusNav';
import { Badge, Gauge, Icon, NavButton, PromptBar, cx, useClickOnConfirm, type IconName, type Tone } from '../kit';
import { SPONSOR_TONE, bossOutcomeLabel, formatBpsPercent, formatClock, formatCount, formatHash, formatScore } from '../format';
import { CostTag } from '../viz/CostTag';

export interface DebriefOverlayProps {
  readonly snapshot: HudSnapshot;
  readonly actions: GameActions;
}

function outcomeBanner(d: DebriefSummarySnapshot): { readonly text: string; readonly sub: string; readonly tone: 'emerald' | 'crimson' | 'amber' } {
  const sel = d.sortieSelection;
  if (sel?.kind === 'boss_practice') {
    if (d.outcome === 'victory') {
      return { text: 'BOSS PRACTICE COMPLETE', sub: 'ZERO SAVE IMPACT · SIMULATION RECORD ONLY', tone: 'emerald' };
    }
    return {
      text: 'PRACTICE ENDED',
      sub: 'ZERO SAVE IMPACT · ADJUST PHASE OR LOADOUT TO RETRY',
      tone: d.outcome === 'abort' ? 'amber' : 'crimson',
    };
  }
  switch (d.outcome) {
    case 'victory':
      if (d.trueClear === true) {
        return { text: 'CAMPAIGN CLEARED!', sub: 'ALL 6 SECTORS CONQUERED · FULL-CLEAR BONUS CREDITED · THREAT RANKS UNLOCKED', tone: 'emerald' };
      }
      if (sel?.kind === 'drop_in') {
        return { text: 'DROP-IN CLEARED!', sub: 'FORWARD AIRBASE SORTIE COMPLETE · 50% SALVAGE AWARDED', tone: 'emerald' };
      }
      return { text: 'SECTOR CLEARED!', sub: 'MISSION ACCOMPLISHED · ALL PILOTS RETURN TO BASE', tone: 'emerald' };
    case 'game_over':
      return { text: 'SORTIE FAILED', sub: 'SQUADRON DOWN · SALVAGE RECOVERED FROM THE WRECKAGE', tone: 'crimson' };
    case 'abort':
      return { text: 'SORTIE ABORTED', sub: 'PILOTS RECALLED · MID-SECTOR SALVAGE FORFEITED', tone: 'amber' };
  }
}

function sortieModeTag(d: DebriefSummarySnapshot): string | null {
  const sel = d.sortieSelection;
  if (!sel) return null;
  if (sel.kind === 'boss_practice') return `BOSS PRACTICE · PH${sel.phase} · LV ${sel.weaponLevel}`;
  if (sel.kind === 'drop_in') return `DROP-IN ACT ${sel.act === 2 ? 'II' : 'III'} · 50%`;
  if (sel.threatRank > 0) return `THREAT ${sel.threatRank}`;
  return null;
}

const DEBRIEF_ZONES: ZoneLinks = {
  funnel: { down: 'actions' },
  actions: { up: 'funnel', down: 'meta' },
  meta: { up: 'actions' },
};

const COUNT_UP_MS = 900;

function canAnimate(): boolean {
  if (typeof window === 'undefined' || typeof requestAnimationFrame !== 'function') return false;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return false;
  return !(typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function useCountUp(skip: boolean): number {
  const [t, setT] = useState(() => (canAnimate() ? 0 : 1));
  useEffect(() => {
    if (skip || !canAnimate()) {
      setT(1);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const frame = (now: number): void => {
      const k = Math.min(1, (now - start) / COUNT_UP_MS);
      setT(k);
      if (k < 1) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [skip]);
  return t;
}

const counted = (v: number, t: number): number => (t >= 1 ? v : Math.floor(v * (1 - (1 - t) * (1 - t))));

function Tile(p: { readonly icon: IconName; readonly label: string; readonly tone?: Tone; readonly testId?: string; readonly wide?: boolean; readonly children: ReactNode }) {
  return (
    <div className={cx('fs-tile', p.wide === true && 'is-wide', p.tone !== undefined && `tone-${p.tone}`)}>
      <span className="fs-readout-label">
        <Icon name={p.icon} size={12} /> {p.label}
      </span>
      <b data-testid={p.testId}>{p.children}</b>
    </div>
  );
}

function pickFunnel(entries: readonly CraftableEntry[]): CraftableEntry | null {
  // Prioritize permanent Mirror Tech Tree upgrades -> Airframes -> Cosmetic Liveries.
  const rank: Readonly<Record<CraftableEntry['kind'], number>> = { mirror: 0, airframe: 1, livery: 2 };
  let best: CraftableEntry | null = null;
  for (const e of entries) {
    if (best === null || rank[e.kind] < rank[best.kind] || (rank[e.kind] === rank[best.kind] && e.cost < best.cost)) {
      best = e;
    }
  }
  return best;
}

export function DebriefOverlay({ snapshot: s, actions }: DebriefOverlayProps) {
  const { containerRef, onConfirm } = useClickOnConfirm();
  const d = s.debrief;
  useModalFocusTrap(containerRef, d !== null);
  const [skip, setSkip] = useState(false);
  const [openMeta, setOpenMeta] = useState(false);
  const save = s.saveV3;
  const mirrorReadyCount = s.mirrorNodes.filter((n) => n.canAfford).length;
  const ready = craftableNow(save, s.mirrorNodes);
  const funnel = pickFunnel(ready);
  const goal = funnel === null ? nextUpgradeGoal(save, s.mirrorNodes) : null;

  const base = funnel !== null ? 1 : 0;
  const IDX_HANGAR = base;
  const IDX_AGAIN = base + 1;
  const IDX_META = base + 2;
  const IDX_REPLAY = base + 3;
  const nav = useFocusNav({
    itemCount: IDX_META + 1 + (openMeta ? 1 : 0),
    enabled: d !== null,
    initialIndex: 0,
    zoneLinks: DEBRIEF_ZONES,
    onConfirm: (i) => {
      setSkip(true);
      onConfirm(i);
    },
    onBlocked: () => actions.playUiCue('ui_error'),
    onFocusChange: () => actions.playUiCue('ui_nav'),
  });
  const t = useCountUp(skip);
  if (d === null) return null;

  const banner = outcomeBanner(d);
  const modeTag = sortieModeTag(d);
  const isPractice = d.sortieSelection?.kind === 'boss_practice';
  const boss = bossOutcomeLabel(d);
  const r = d.rewards;
  const contractBonus = d.contractSalvageBonus ?? 0;
  const hammersTaken = d.hammersTaken ?? [];
  const boonsTaken = d.boonsTaken ?? [];

  return (
    <div
      className="fs-modal"
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="debrief-title"
      data-testid="debrief-overlay"
      onPointerDown={() => setSkip(true)}
    >
      <div className="fs-modal-card fs-deck-card is-wide fs-debrief">
        <header className={cx('fs-debrief-head', `tone-${banner.tone}`)}>
          <span className="fs-kicker">
            {STRINGS_EN.debrief.title} · SORTIE REPORT · {d.mode === 'coop' ? '2P CO-OP' : 'SOLO'}
            {modeTag !== null && ` · ${modeTag}`}
          </span>
          <h2 id="debrief-title" className="fs-debrief-banner" data-testid="debrief-outcome" data-outcome={d.outcome}>
            {banner.text}
          </h2>
          <span className="fs-debrief-sub">{banner.sub}</span>
        </header>

        <div className="fs-debrief-body">
          <section className="fs-debrief-stats" aria-label="Sortie telemetry">
            <div className="fs-tiles">
              <Tile icon="star" label={STRINGS_EN.debrief.score} tone="amber" testId="debrief-score" wide>
                <span className="fs-pixel">{formatScore(counted(d.score, t))}</span>
              </Tile>
              <Tile icon="clock" label="TIME" tone="cyan" testId="debrief-time">
                {formatClock(d.tick)}
              </Tile>
              <div className="fs-tile">
                <span className="fs-readout-label">
                  <Icon name="target" size={12} /> BOSS
                </span>
                <b data-testid="debrief-boss">
                  <Badge tone={boss === 'FULL DISMANTLE!' ? 'emerald' : boss === 'DEFEATED' ? 'cyan' : boss === 'RETREATED' ? 'amber' : 'off'} pulse={boss === 'FULL DISMANTLE!'}>
                    {boss}
                  </Badge>
                </b>
              </div>
              <div className="fs-tile">
                <span className="fs-readout-label">
                  <Icon name="shield" size={12} /> NO-HIT
                </span>
                <b>
                  {d.sectorNoHit ? (
                    <Badge tone="emerald" testId="debrief-nohit">
                      <Icon name="star" size={10} /> SECTOR NO-HIT
                    </Badge>
                  ) : (
                    <span className="fs-dim">—</span>
                  )}
                </b>
              </div>
              {d.kills !== undefined && (
                <Tile icon="skull" label="KILLS" testId="debrief-kills">
                  {formatCount(counted(d.kills, t))}
                </Tile>
              )}
              {d.grazes !== undefined && (
                <Tile icon="graze" label={STRINGS_EN.debrief.grazeCount} testId="debrief-grazes">
                  {formatCount(counted(d.grazes, t))}
                </Tile>
              )}
              {d.maxMedalChainBps !== undefined && (
                <Tile icon="chain" label={STRINGS_EN.debrief.maxChain} tone="emerald" testId="debrief-chain">
                  {formatBpsPercent(d.maxMedalChainBps)}
                </Tile>
              )}
              {d.peakWeaponLevel !== undefined && (
                <Tile icon="powerUp" label="PEAK LV" tone={d.peakWeaponLevel >= MAX_WEAPON_LEVEL ? 'amber' : 'cyan'} testId="debrief-peak-lv">
                  {d.peakWeaponLevel >= MAX_WEAPON_LEVEL ? 'MAX' : `LV ${d.peakWeaponLevel}`}
                </Tile>
              )}
            </div>

            {/* Hammers & Boons Run Build Recap */}
            <section className="fs-debrief-build" aria-label="Sortie build" data-testid="debrief-build">
              <div className="fs-debrief-build-head">
                <span className="fs-readout-label">RUN BUILD · HAMMERS &amp; SPONSOR BOONS</span>
                <span className="fs-dim">
                  {hammersTaken.length} HAMMER{hammersTaken.length === 1 ? '' : 'S'} · {boonsTaken.length} BOON{boonsTaken.length === 1 ? '' : 'S'}
                </span>
              </div>
              {hammersTaken.length > 0 || boonsTaken.length > 0 ? (
                <ul className="fs-build-chips">
                  {hammersTaken.map((h) => (
                    <li key={`${h.weaponId}-${h.hammerId}`} className="is-hammer">
                      <Icon name="hammer" size={10} /> {(HAMMERS[h.hammerId]?.name ?? h.hammerId).toUpperCase()}
                    </li>
                  ))}
                  {boonsTaken.map((entry) => {
                    const def = BOONS[entry.boonId];
                    const sp = def ? SPONSORS[def.sponsorId] : null;
                    const tone = def ? SPONSOR_TONE[def.sponsorId] : 'cyan';
                    return (
                      <li key={entry.boonId} className={cx('is-boon', `tone-${tone}`, def?.isDuo && 'is-duo')}>
                        {sp !== null && <em>{sp.shortName}</em>} {(def?.name ?? entry.boonId).toUpperCase()}{' '}
                        <span>{def?.isDuo ? 'DUO' : `RK ${entry.rank}`}</span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <span className="fs-dim fs-mini">NO HAMMERS OR BOONS DRAFTED THIS SORTIE</span>
              )}
            </section>
          </section>

          <aside className="fs-debrief-side">
            <section className="fs-payout" aria-label="Squadron payout" data-testid="debrief-payout">
              <h3 className="fs-section-head">
                SQUADRON PAYOUT
                {isPractice && (
                  <Badge tone="violet" testId="debrief-practice-notice">
                    ZERO SAVE IMPACT
                  </Badge>
                )}
              </h3>
              <div className="fs-ledger-row is-salvage">
                <span>
                  <Icon name="salvage" size={14} /> {STRINGS_EN.hangar.salvage} EARNED
                </span>
                <b data-testid="debrief-salvage">+{formatCount(counted(r.salvage, t))}</b>
              </div>
              {contractBonus > 0 && (
                <div className="fs-ledger-row is-bounty" data-testid="debrief-contract-bonus">
                  <span>
                    <Icon name="target" size={14} /> CONTRACT BOUNTY
                  </span>
                  <b>+{formatCount(counted(contractBonus, t))}</b>
                </div>
              )}
              <div className="fs-ledger-row is-mirror" data-testid="debrief-mirror-ready" data-count={mirrorReadyCount}>
                <span>
                  <Icon name="craft" size={14} /> MIRROR UPGRADES READY
                </span>
                <b className={mirrorReadyCount > 0 ? 'tone-amber' : 'fs-dim'}>{mirrorReadyCount}</b>
              </div>
              {d.completedContracts !== undefined && d.completedContracts.length > 0 && (
                <div className="fs-new-bps" data-testid="debrief-completed-contracts">
                  <span className="fs-readout-label">CONTRACTS CLEARED</span>
                  <ul>
                    {d.completedContracts.map((id) => (
                      <li key={id}>
                        <Badge tone="emerald">CLEARED</Badge>{' '}
                        {(id in CONTRACTS ? CONTRACTS[id as keyof typeof CONTRACTS].name : id).toUpperCase()}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            <section className={cx('fs-funnel', funnel !== null && 'is-ready')} aria-label="Next upgrade" data-testid="debrief-funnel">
              {funnel !== null ? (
                <>
                  <span className="fs-kicker">
                    <Icon name="craft" size={12} /> UPGRADE READY{ready.length > 1 ? ` · ${ready.length} AVAILABLE` : ''}
                  </span>
                  <span className="fs-funnel-name">{funnel.name.toUpperCase()}</span>
                  <CostTag cost={funnel.cost} currency="salvage" have={save.salvage} />
                  <NavButton
                    nav={nav.getItemProps(0, { zone: 'funnel' })}
                    className="fs-btn-cta fs-btn-wide"
                    testId="debrief-craft"
                    onActivate={() => {
                      actions.playUiCue('ui_confirm');
                      actions.openHangar({ tab: funnel.tab, focusId: funnel.focusId });
                    }}
                  >
                    <Icon name="craft" size={14} /> UNLOCK {funnel.name.toUpperCase()} IN HANGAR
                  </NavButton>
                </>
              ) : goal !== null ? (
                <>
                  <span className="fs-kicker">NEXT UPGRADE</span>
                  <span className="fs-funnel-name">{goal.name.toUpperCase()}</span>
                  <Gauge percent={(goal.have * 100) / Math.max(1, goal.cost)} tone="amber" segments={12} label="Progress to next upgrade" testId="debrief-goal-bar" />
                  <CostTag cost={goal.cost} currency="salvage" have={goal.have} />
                </>
              ) : (
                <>
                  <span className="fs-kicker">HANGAR COMPLETE</span>
                  <span className="fs-funnel-name">ALL MIRROR NODES &amp; AIRFRAMES UNLOCKED</span>
                </>
              )}
            </section>
          </aside>
        </div>

        <div className="fs-row fs-debrief-actions">
          <NavButton
            nav={nav.getItemProps(IDX_HANGAR, { zone: 'actions' })}
            className={cx(funnel === null && 'fs-btn-cta')}
            testId="debrief-hangar"
            onActivate={() => actions.openHangar()}
          >
            <Icon name="hangar" size={14} /> {STRINGS_EN.debrief.returnToHangar}
          </NavButton>
          <NavButton nav={nav.getItemProps(IDX_AGAIN, { zone: 'actions' })} testId="debrief-again" onActivate={() => actions.restartSortie()}>
            <Icon name="restart" size={14} /> SORTIE AGAIN
          </NavButton>
        </div>

        <details className="fs-disclosure" open={openMeta} onToggle={(e) => setOpenMeta((e.currentTarget as HTMLDetailsElement).open)}>
          <summary
            {...navAttrs(nav.getItemProps(IDX_META, { zone: 'meta' }))}
            onClick={(e) => {
              e.preventDefault();
              setOpenMeta((o) => !o);
            }}
          >
            <Icon name="chevronRight" size={10} className="fs-disclosure-caret" /> REPLAY &amp; VERIFICATION
          </summary>
          <div className="fs-disclosure-body">
            <div className="fs-hash" aria-label="Deterministic final state hash">
              STATE HASH <code data-testid="debrief-hash">{formatHash(d.finalStateHash)}</code>
            </div>
            <ReplayButton
              nav={openMeta ? nav.getItemProps(IDX_REPLAY, { zone: 'meta', disabled: !d.hasReplay }) : null}
              hasReplay={d.hasReplay}
              onDownload={() => actions.downloadReplay()}
            />
          </div>
        </details>

        <PromptBar
          actions={[
            { intent: 'move', label: 'SELECT' },
            { intent: 'confirm', label: 'CONFIRM' },
          ]}
        />
      </div>
    </div>
  );
}

type NavProps = ReturnType<ReturnType<typeof useFocusNav>['getItemProps']>;

function navAttrs(n: NavProps) {
  return {
    ref: n.ref,
    tabIndex: n.tabIndex,
    onFocus: n.onFocus,
    onPointerMove: n.onPointerMove,
    'data-nav-index': n['data-nav-index'],
    'data-focused': n['data-focused'],
    'data-nav-zone': n['data-nav-zone'],
  };
}

function ReplayButton(p: { readonly nav: NavProps | null; readonly hasReplay: boolean; readonly onDownload: () => void }) {
  const label = (
    <>
      <Icon name="download" size={14} /> DOWNLOAD REPLAY (.json)
    </>
  );
  if (p.nav !== null) {
    return (
      <NavButton nav={p.nav} disabled={!p.hasReplay} testId="debrief-replay" className="fs-btn-ghost" onActivate={p.onDownload}>
        {label}
      </NavButton>
    );
  }
  return (
    <button
      type="button"
      className="fs-btn fs-btn-ghost"
      tabIndex={-1}
      data-testid="debrief-replay"
      aria-disabled={!p.hasReplay ? true : undefined}
      onClick={() => {
        if (p.hasReplay) p.onDownload();
      }}
    >
      {label}
    </button>
  );
}
