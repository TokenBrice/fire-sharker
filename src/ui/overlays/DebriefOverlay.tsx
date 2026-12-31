// Fire Sharker v0.7 — pure-arcade Debrief "Sortie Report" (debrief !== null).
//
// Score, High Scores (top 5 + this run's rank), Best Sector / Campaign ticks, Bosses Cleared, Threat
// Clear badge progress (x/36), the per-pilot Build Summary (Overhauls + System Modules), Retry and
// Return to Flight Deck. Pure Score, zero meta-currency.
import { useEffect, useState, type ReactNode } from 'react';
import type { DebriefSummarySnapshot, GameActions, HudSnapshot, PilotBuildSummary } from '@app/hudStore';
import { STRINGS_EN } from '@content/strings.en';
import { SYSTEM_MODULES } from '@content/systemModules';
import { WEAPON_PLANES } from '@content/weaponPlanes';
import { WEAPON_FAMILIES_BY_WEAPON, WEAPON_UPGRADES } from '@content/weaponUpgrades';
import { MAX_SYSTEM_MODULES } from '@content/systemModules';
import { MAX_WEAPON_LEVEL } from '@sim/constants';
import { useFocusNav, useModalFocusTrap, type NavPointerMove, type ZoneLinks } from '../nav/useFocusNav';
import { Badge, Icon, NavButton, PromptBar, cx, useClickOnConfirm, type IconName, type Tone } from '../kit';
import { ROMAN, THREAT_BADGE_TOTAL, WEAPON_HUE, bossOutcomeLabel, formatBpsPercent, formatClock, formatCount, formatHash, formatScore, sortieModeTag, stageWord } from '../format';
import { v8PlaneSpriteUrl } from './V8TitleStage'; // p6 (§5.6)
import { debriefEarnedStamps } from './refitIcons';
import '../styles/r2Presentation.css';

export type DebriefEndingKind = 'victory' | 'gameover';

/** Illustrated 240x68 1x arcade ending key art plates (R2-1C). */
export const DEBRIEF_ENDING_URLS: Readonly<Record<DebriefEndingKind, string>> = {
  victory: new URL('../../../assets/ui/debrief/ending_victory.png', import.meta.url).href,
  gameover: new URL('../../../assets/ui/debrief/ending_gameover.png', import.meta.url).href,
};

export interface DebriefOverlayProps {
  readonly snapshot: HudSnapshot;
  readonly actions: GameActions;
  readonly confirmDebounceMs?: number;
}

function outcomeBanner(d: DebriefSummarySnapshot): { readonly text: string; readonly sub: string; readonly tone: 'emerald' | 'crimson' | 'amber' } {
  const sel = d.sortieSelection;
  if (sel.kind === 'boss_practice') {
    if (d.outcome === 'victory') return { text: 'BOSS PRACTICE COMPLETE', sub: 'PRACTICE RUN · NOTHING BANKED', tone: 'emerald' };
    if (d.bossTimedOut) return { text: 'TIME UP / TARGET ESCAPED', sub: 'PRACTICE RUN · ADJUST PHASE OR BUILD AND RETRY', tone: 'amber' };
    return { text: 'PRACTICE ENDED', sub: 'PRACTICE RUN · ADJUST PHASE OR BUILD AND RETRY', tone: d.outcome === 'abort' ? 'amber' : 'crimson' };
  }
  switch (d.outcome) {
    case 'victory':
      if (d.trueClear) {
        return {
          text: 'CAMPAIGN CLEARED!',
          sub: `${d.campaignMode === 'classic' ? 'CLASSIC' : 'CORE'} CAMPAIGN CONQUERED · FULL-CLEAR BONUS CREDITED`,
          tone: 'emerald',
        };
      }
      if (sel.kind === 'drop_in') return { text: 'DROP-IN CLEARED!', sub: 'FORWARD AIRBASE SORTIE COMPLETE', tone: 'emerald' };
      return { text: `${stageWord(d.campaignMode)} CLEARED!`, sub: 'MISSION ACCOMPLISHED · ALL PILOTS RETURN TO BASE', tone: 'emerald' };
    case 'game_over':
      if (d.bossTimedOut) {
        return { text: 'TIME UP / TARGET ESCAPED', sub: 'BOSS RETREATED · SCORE BANKED', tone: 'amber' };
      }
      return { text: 'SORTIE FAILED', sub: 'SQUADRON DOWN · SCORE BANKED', tone: 'crimson' };
    case 'abort':
      return { text: 'SORTIE ABORTED', sub: 'PILOTS RECALLED · SCORE BANKED', tone: 'amber' };
  }
}

const DEBRIEF_ZONES: ZoneLinks = {
  actions: { down: 'meta' },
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

function BuildRow({ build, coop }: { readonly build: PilotBuildSummary; readonly coop: boolean }) {
  const plane = WEAPON_PLANES[build.weaponId];
  const families = WEAPON_FAMILIES_BY_WEAPON[build.weaponId];
  const livery: 'p1' | 'p2' = build.pilot === 1 ? 'p2' : 'p1';
  return (
    <div className={cx('fs-run-pilot', build.pilot === 1 && 'is-p2', coop && 'is-coop')} data-testid={`debrief-build-p${build.pilot + 1}`}>
      <div className="fs-v8-debrief-pilot-row">
        <span className="fs-v8-debrief-plane-box" aria-hidden="true">
          <img
            className="fs-v8-debrief-plane"
            src={v8PlaneSpriteUrl(build.weaponId, livery)}
            alt=""
            width={46}
            height={48}
            decoding="async"
          />
        </span>
        <div className="fs-v8-debrief-pilot-info">
          <span className="fs-readout-label">
            {coop && <Badge tone={build.pilot === 0 ? 'p1' : 'p2'}>{`P${build.pilot + 1}`}</Badge>}{' '}
            <span className={`tone-${WEAPON_HUE[build.weaponId]}`}>{plane.displayName.toUpperCase()}</span> ·{' '}
            {build.weaponLevel >= MAX_WEAPON_LEVEL ? 'MAX' : `LV ${build.weaponLevel}`}
            {(build.overhauls.length > 0 || build.modules.length > 0) && (
              <span className="fs-dim">
                {' '}
                · {build.overhauls.length} OVERHAUL{build.overhauls.length === 1 ? '' : 'S'} · BAYS {build.modules.length}/{MAX_SYSTEM_MODULES}
              </span>
            )}
          </span>
          {build.overhauls.length > 0 || build.modules.length > 0 ? (
            <ul className="fs-build-chips">
              {build.overhauls.map((id) => {
                const def = WEAPON_UPGRADES[id];
                const family = families[def.familyIndex]?.name ?? '';
                return (
                  <li
                    key={id}
                    className={cx('is-overhaul', def.isCapstone && 'is-capstone')}
                    data-testid="debrief-overhaul"
                    data-rank={def.rank}
                    title={`${family} ${ROMAN[def.rank]}${def.isCapstone ? ' · CAPSTONE' : ''}`}
                  >
                    <Icon name={def.isCapstone ? 'star' : 'overhaul'} size={11} />
                    <span className="fs-chip-name">{def.title.toUpperCase()}</span>
                    <span className="fs-chip-rk">{ROMAN[def.rank]}</span>
                  </li>
                );
              })}
              {build.modules.map((id) => (
                <li key={id} className="is-module" data-testid="debrief-module" title={SYSTEM_MODULES[id].name}>
                  <Icon name="bolt" size={11} />
                  <span className="fs-chip-name">{SYSTEM_MODULES[id].name.toUpperCase()}</span>
                </li>
              ))}
            </ul>
          ) : (
            <span className="fs-dim fs-mini">P-LEVELS ONLY · NO OVERHAULS OR MODULES</span>
          )}
        </div>
      </div>
    </div>
  );
}

export function DebriefOverlay({ snapshot: s, actions, confirmDebounceMs = 250 }: DebriefOverlayProps) {
  const [confirmBlocked, setConfirmBlocked] = useState(confirmDebounceMs > 0);
  useEffect(() => {
    if (!confirmBlocked) return;
    const timer = window.setTimeout(() => setConfirmBlocked(false), confirmDebounceMs);
    return () => window.clearTimeout(timer);
  }, [confirmBlocked, confirmDebounceMs]);
  const { containerRef, onConfirm } = useClickOnConfirm();
  const d = s.debrief;
  useModalFocusTrap(containerRef, d !== null);
  const [skip, setSkip] = useState(false);
  const [openMeta, setOpenMeta] = useState(false);

  const IDX_DECK = 0;
  const IDX_AGAIN = 1;
  const IDX_META = 2;
  const IDX_REPLAY = 3;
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
  // Show illustrated Victory plate on clear and downed-wing plate on true Game Over (not Abort or Practice Ended)
  const endingKind: DebriefEndingKind | null =
    d.outcome === 'victory'
      ? 'victory'
      : d.outcome === 'game_over' && d.sortieSelection.kind !== 'boss_practice'
        ? 'gameover'
        : null;
  const stamps = debriefEarnedStamps(d);
  const showNoHit = stamps.some((st) => st.kind === 'no_hit');
  const modeTag = sortieModeTag(d.sortieSelection, d.campaignMode, d.arcadePure);
  const boss = bossOutcomeLabel(d);
  const coop = d.mode === 'coop';
  const bestClear = d.sectorClearTicks[d.sectorClearTicks.length - 1] ?? null;

  return (
    <div
      className="fs-modal"
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="debrief-title"
      data-testid="debrief-overlay"
      aria-disabled={confirmBlocked || undefined}
      onPointerDown={() => setSkip(true)}
      onClickCapture={(event) => {
        // Covers native clicks, taps and the virtual cursor’s synthesized click.
        if (confirmBlocked) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      <div className="fs-modal-card fs-deck-card is-wide fs-debrief">
        <header
          className={cx('fs-debrief-head', endingKind !== null && 'has-ending-art', `tone-${banner.tone}`, stamps.length > 0 && 'has-stamps')}
          data-ending-art={endingKind ?? undefined}
        >
          {endingKind !== null && (
            <>
              <div className="fs-r2-ending-plate" aria-hidden="true" data-testid="debrief-ending-plate" data-ending={endingKind}>
                <img
                  className="fs-r2-ending-art"
                  src={DEBRIEF_ENDING_URLS[endingKind]}
                  alt=""
                  width={240}
                  height={68}
                  decoding="async"
                />
              </div>
              <span className="fs-r2-ending-scrim" aria-hidden="true" />
            </>
          )}
          <div className="fs-debrief-head-copy">
            <span className="fs-kicker">
              {STRINGS_EN.debrief.title} · SORTIE REPORT · {coop ? '2P CO-OP' : 'SOLO'}
              {modeTag !== null && ` · ${modeTag}`}
            </span>
            <h2 id="debrief-title" className="fs-debrief-banner" data-testid="debrief-outcome" data-outcome={d.outcome}>
              {banner.text}
            </h2>
            <span className="fs-debrief-sub">{banner.sub}</span>
          </div>
          {stamps.length > 0 && (
            <div className="fs-v8-debrief-stamps" role="list" data-testid="debrief-stamps" aria-label="Sortie commendations">
              {stamps.map((st) => (
                <span
                  key={st.kind}
                  role="listitem"
                  className={cx('fs-v8-debrief-stamp', `is-${st.kind}`)}
                  data-testid={`debrief-stamp-${st.kind}`}
                  title={st.label}
                >
                  <img src={st.src} alt={st.label} width={36} height={36} decoding="async" />
                </span>
              ))}
            </div>
          )}
        </header>

        <div className="fs-debrief-body">
          <section className="fs-debrief-stats" aria-label="Sortie telemetry">
            <div className="fs-tiles">
              <Tile icon="star" label={STRINGS_EN.debrief.score} tone="amber" testId="debrief-score">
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
                  {showNoHit ? (
                    <Badge tone="emerald" testId="debrief-nohit">
                      <Icon name="star" size={10} /> {stageWord(d.campaignMode)} NO-HIT
                    </Badge>
                  ) : (
                    <span className="fs-dim">—</span>
                  )}
                </b>
              </div>
              <Tile icon="skull" label="KILLS" testId="debrief-kills">
                {formatCount(counted(d.kills, t))}
              </Tile>
              <Tile icon="graze" label={STRINGS_EN.debrief.grazeCount} testId="debrief-grazes">
                {formatCount(counted(d.grazes, t))}
              </Tile>
              <Tile icon="chain" label={STRINGS_EN.debrief.maxChain} tone="emerald" testId="debrief-chain">
                {formatBpsPercent(d.maxMedalChainBps)}
              </Tile>
              <Tile icon="powerUp" label="PEAK LV" tone={d.peakWeaponLevel >= MAX_WEAPON_LEVEL ? 'amber' : 'cyan'} testId="debrief-peak-lv">
                {d.peakWeaponLevel >= MAX_WEAPON_LEVEL ? 'MAX' : `LV ${d.peakWeaponLevel}`}
              </Tile>
            </div>
          </section>

          <aside className="fs-debrief-side">
            <section className="fs-payout" aria-label="Records" data-testid="debrief-records">
              <h3 className="fs-section-head">
                RECORDS
                {!d.rewardsBanked && (
                  <Badge tone="violet" testId="debrief-practice-notice">
                    NOT BANKED
                  </Badge>
                )}
              </h3>
              <div className="fs-ledger-row" data-testid="debrief-high-score-rank">
                <span>
                  <Icon name="star" size={14} /> HIGH SCORE
                </span>
                <b className={d.highScoreRank !== null ? 'tone-amber' : 'fs-dim'}>
                  {d.highScoreRank !== null ? `#${d.highScoreRank}` : '—'}
                </b>
              </div>
              <ol className="fs-debrief-highscores" data-testid="debrief-high-scores">
                {d.highScores.map((e, i) => (
                  <li key={`${e.atIso}-${i}`} className={cx(d.highScoreRank === i + 1 && 'is-current')}>
                    <span>{i + 1}.</span> <b>{formatScore(e.score)}</b> <em>{WEAPON_PLANES[e.weaponId].code}</em> <small>S{e.sector}</small>
                  </li>
                ))}
                {d.highScores.length === 0 && <li className="fs-dim">NO SCORES YET</li>}
              </ol>
              <div className="fs-ledger-row is-clock-row" data-testid="debrief-best-sector">
                <span className="fs-ledger-label">
                  <Icon name="clock" size={14} /> BEST {stageWord(d.campaignMode)}
                </span>
                <b className="fs-ledger-value">
                  {bestClear !== null ? formatClock(bestClear.ticks) : '—'}
                  {d.bestSectorTicks !== null && <small className="fs-dim"> / BEST {formatClock(d.bestSectorTicks)}</small>}
                </b>
              </div>
              <div className="fs-ledger-row is-clock-row" data-testid="debrief-best-campaign">
                <span className="fs-ledger-label">
                  <Icon name="clock" size={14} /> BEST CAMPAIGN
                </span>
                <b className="fs-ledger-value">
                  {d.campaignTicks !== null ? formatClock(d.campaignTicks) : '—'}
                  {d.bestCampaignTicks !== null && <small className="fs-dim"> / BEST {formatClock(d.bestCampaignTicks)}</small>}
                </b>
              </div>
              <div className="fs-ledger-row" data-testid="debrief-bosses-cleared" data-count={d.bossesCleared.length}>
                <span>
                  <Icon name="target" size={14} /> BOSSES CLEARED
                </span>
                <b>{d.bossesCleared.length}</b>
              </div>
              <div className="fs-ledger-row" data-testid="debrief-threat-badges" data-count={d.threatBadgesLit}>
                <span>
                  <Icon name="shield" size={14} /> THREAT CLEAR BADGES
                </span>
                <b className={d.newThreatBadge ? 'tone-amber' : undefined}>
                  {d.threatBadgesLit}/{THREAT_BADGE_TOTAL}
                  {d.newThreatBadge && ' · NEW!'}
                </b>
              </div>
            </section>
          </aside>

          <section className={cx('fs-debrief-build', coop && 'is-coop')} aria-label="Build summary" data-testid="debrief-build">
            <div className="fs-debrief-build-head">
              <span className="fs-readout-label">BUILD SUMMARY · OVERHAULS &amp; SYSTEM MODULES</span>
              {d.arcadePure && <Badge tone="violet">ARCADE PURE</Badge>}
            </div>
            {d.builds.map((b) => (
              <BuildRow key={b.pilot} build={b} coop={coop} />
            ))}
          </section>
        </div>

        <div className="fs-row fs-debrief-actions">
          <NavButton
            nav={nav.getItemProps(IDX_DECK, { zone: 'actions' })}
            className="fs-btn-cta"
            testId="debrief-flight-deck"
            onActivate={() => actions.openTitle()}
          >
            <Icon name="airframe" size={14} /> RETURN TO FLIGHT DECK
          </NavButton>
          <NavButton nav={nav.getItemProps(IDX_AGAIN, { zone: 'actions' })} testId="debrief-again" onActivate={() => actions.restartSortie()}>
            <Icon name="restart" size={14} /> {s.online ? 'NEW ROOM' : 'RETRY'}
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
              onUnavailable={() => actions.playUiCue('ui_error')}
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
    onPointerMove: (e: NavPointerMove) => {
      if (e.pointerType !== 'touch') n.onPointerMove(e);
    },
    'data-nav-index': n['data-nav-index'],
    'data-focused': n['data-focused'],
    'data-nav-zone': n['data-nav-zone'],
  };
}

function ReplayButton(p: {
  readonly nav: NavProps | null;
  readonly hasReplay: boolean;
  readonly onDownload: () => void;
  readonly onUnavailable: () => void;
}) {
  const label = (
    <>
      <Icon name="download" size={14} /> DOWNLOAD REPLAY (.json)
    </>
  );
  if (p.nav !== null) {
    return (
      <NavButton
        nav={p.nav}
        disabled={!p.hasReplay}
        testId="debrief-replay"
        className="fs-btn-ghost"
        onActivate={p.onDownload}
        onDisabledActivate={p.onUnavailable}
      >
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
