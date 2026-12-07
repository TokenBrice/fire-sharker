// Fire Sharker v0.4 — Hangar SQUADRON tab:
//   - Compact Threat Rank unlock banner (`threatRankUnlocked`, `maxThreatCleared`)
//   - 2 clean sub-tabs: `LIVERIES` (8 liveries) & `CONTRACTS` (8 FREE opt-in Bounty Contracts — ZERO entry fee!)
import { useState } from 'react';
import { CONTRACT_ORDER, CONTRACTS } from '@content/contracts';
import { LIVERIES, LIVERY_ORDER, needsCoopLiveryContrastTrim, type LiveryRamp } from '@content/liveries';
import { Badge, Icon, NavButton, cx } from '../kit';
import { formatCount } from '../format';
import { CostTag, CurrencyAmount } from '../viz/CostTag';
import { salvageShort, type HangarSubject } from './hangarModel';
import { StateRibbon, craftWithCue, createAllocator, useReportCount, type HangarPanelProps } from './panelNav';

export type SquadronSubTab = 'liveries' | 'contracts';

export const SQUADRON_SUBTABS: readonly { readonly id: SquadronSubTab; readonly label: string }[] = [
  { id: 'liveries', label: 'LIVERIES' },
  { id: 'contracts', label: 'CONTRACTS' },
];

function hexColor(rgb: number): string {
  return `#${(rgb & 0xffffff).toString(16).padStart(6, '0')}`;
}

function rampColors(ramp: LiveryRamp): readonly string[] {
  return [
    hexColor(ramp.outline),
    hexColor(ramp.deep),
    hexColor(ramp.dark),
    hexColor(ramp.main),
    hexColor(ramp.light),
    hexColor(ramp.hi),
    hexColor(ramp.stripe),
  ];
}

function firstSubjectForSubTab(st: SquadronSubTab): HangarSubject {
  return st === 'liveries'
    ? { kind: 'livery', id: LIVERY_ORDER[0]! }
    : { kind: 'contract', id: CONTRACT_ORDER[0]! };
}

export function SquadronPanel({ save, coop, pilot, actions, nav }: HangarPanelProps) {
  const [subTab, setSubTab] = useState<SquadronSubTab>('liveries');
  const alloc = createAllocator(nav);
  const tag = pilot === 0 ? '1P' : '2P';

  const contrastTrimActive = coop && needsCoopLiveryContrastTrim(save.equippedLiveries[0], save.equippedLiveries[1]);
  const armedContractId =
    save.contracts.armedId !== null && save.contracts.armedId in CONTRACTS
      ? (save.contracts.armedId as keyof typeof CONTRACTS)
      : null;

  const selectSubTab = (next: SquadronSubTab): void => {
    actions.playUiCue('ui_nav');
    setSubTab(next);
    nav.resetArsenalZone();
    nav.syncInspect(firstSubjectForSubTab(next));
  };

  const view = (
    <div className="fs-hangar-pane fs-hangar-squadron" data-testid="panel-squadron" data-subtab={subTab}>
      {/* Compact Threat Rank unlock banner */}
      <div
        className={cx('fs-threat-banner', save.threatRankUnlocked && 'is-unlocked')}
        data-testid="threat-rank-banner"
      >
        <Icon name={save.threatRankUnlocked ? 'star' : 'lock'} size={12} />
        {save.threatRankUnlocked ? (
          <span>
            <b>THREAT RANKS UNLOCKED</b> · MAX CLEARED: <b>THREAT {save.maxThreatCleared}</b> (SELECT ON FLIGHT DECK)
          </span>
        ) : (
          <span>
            <b>THREAT RANKS LOCKED</b> · CLEAR SECTOR 6 CAMPAIGN TO UNLOCK THREAT 1–5
          </span>
        )}
      </div>

      {/* 2 clean sub-tabs: LIVERIES | CONTRACTS */}
      <div className="fs-squadron-subtabs" role="tablist" aria-label="Squadron sections">
        {SQUADRON_SUBTABS.map((st) => (
          <NavButton
            key={st.id}
            nav={alloc.next(undefined, { zone: 'subtabs' })}
            role="tab"
            selected={subTab === st.id}
            className={cx('fs-squadron-subbtn', subTab === st.id && 'is-active')}
            testId={`squadron-subtab-${st.id}`}
            onActivate={() => selectSubTab(st.id)}
          >
            {st.label}
          </NavButton>
        ))}
      </div>

      {/* ── LIVERIES (4×2 compact grid, zero horizontal/vertical overflow) ── */}
      {subTab === 'liveries' && (
        <section className="fs-hangar-block" data-testid="squadron-pane-liveries" aria-label="Squadron liveries">
          <header className="fs-hangar-blockhead">
            SQUADRON LIVERIES ({save.unlockedLiveries.length}/{LIVERY_ORDER.length} OWNED)
            <span className="fs-hangar-blockhint">
              {coop
                ? `COSMETIC · 1P ${LIVERIES[save.equippedLiveries[0]].name} · 2P ${LIVERIES[save.equippedLiveries[1]].name}`
                : `COSMETIC ONLY · 1P: ${LIVERIES[save.equippedLiveries[0]].name}`}
            </span>
          </header>
          {contrastTrimActive && (
            <div className="fs-banner tone-amber fs-livery-contrast" data-testid="livery-contrast-notice">
              <Icon name="warning" size={11} /> 2P AUTO-CONTRAST TRIM ACTIVE — P1 &amp; P2 SHARE{' '}
              <strong>{LIVERIES[save.equippedLiveries[0]].colorGroup.toUpperCase()}</strong>.
            </div>
          )}
          <div className="fs-livery-grid">
            {LIVERY_ORDER.map((id) => {
              const def = LIVERIES[id];
              const owned = save.unlockedLiveries.includes(id);
              const equippedP1 = save.equippedLiveries[0] === id;
              const equippedP2 = save.equippedLiveries[1] === id;
              const equippedForPilot = pilot === 0 ? equippedP1 : equippedP2;
              const affordable = !owned && def.salvageCost > 0 && save.salvage >= def.salvageCost;
              const short = salvageShort(save, def.salvageCost);
              const subject = { kind: 'livery', id } as const;
              return (
                <article
                  key={id}
                  className={cx('fs-hangar-card fs-livery-card', equippedForPilot && 'is-equipped', affordable && 'is-craftable')}
                  data-testid={`livery-${id}`}
                  data-color-group={def.colorGroup}
                  data-owned={owned ? 'true' : 'false'}
                  onPointerMove={() => nav.inspect(subject)}
                >
                  <header className="fs-livery-top">
                    <span className="fs-hangar-card-kicker">{def.colorGroup.toUpperCase()}</span>
                    <StateRibbon
                      ribbon={
                        equippedForPilot
                          ? { label: `EQ ${tag}`, tone: 'emerald' }
                          : owned
                            ? { label: 'OWNED', tone: 'cyan' }
                            : affordable
                              ? { label: 'READY', tone: 'amber' }
                              : { label: `-${formatCount(short)}`, tone: 'crimson' }
                      }
                    />
                  </header>
                  <div className="fs-livery-title-row">
                    <h4 className="fs-hangar-card-title" title={def.name}>
                      {def.name}
                    </h4>
                    {(equippedP1 || equippedP2) && (
                      <span className="fs-livery-pilots">
                        {equippedP1 && <Badge tone="p1">1P</Badge>}
                        {equippedP2 && <Badge tone="p2">2P</Badge>}
                      </span>
                    )}
                  </div>
                  <div className="fs-livery-swatches" aria-label={`${def.name} color ramp`}>
                    {rampColors(def.ramp).map((hex, i) => (
                      <i key={i} style={{ backgroundColor: hex }} title={hex} />
                    ))}
                  </div>
                  <footer className="fs-livery-foot">
                    {!owned ? (
                      <CostTag cost={def.salvageCost} currency="salvage" have={save.salvage} compact />
                    ) : (
                      <span className="fs-livery-owned-note">{equippedForPilot ? `ACTIVE ${tag}` : 'READY'}</span>
                    )}
                    <NavButton
                      nav={alloc.next(subject)}
                      {...(owned ? { pressed: equippedForPilot } : {})}
                      disabled={owned ? equippedForPilot : !affordable}
                      className={cx('fs-hangar-btn fs-livery-btn', owned ? !equippedForPilot && 'is-go' : affordable && 'is-craft')}
                      testId={owned ? `livery-equip-${id}` : `livery-buy-${id}`}
                      onActivate={() => {
                        if (owned) actions.equipLivery(pilot, id);
                        else craftWithCue(actions, () => actions.purchaseLivery(id));
                      }}
                    >
                      {owned ? (
                        equippedForPilot ? `EQ ${tag}` : `EQUIP`
                      ) : (
                        <>
                          <Icon name="craft" size={11} /> BUY
                        </>
                      )}
                    </NavButton>
                  </footer>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* ── CONTRACTS (2×4 compact grid, FREE opt-in bounties — ZERO entry fee) ── */}
      {subTab === 'contracts' && (
        <section className="fs-hangar-block" data-testid="squadron-pane-contracts" aria-label="Bounty contracts">
          <header className="fs-hangar-blockhead">
            BOUNTY CONTRACTS ({save.contracts.completedIds.length}/{CONTRACT_ORDER.length} COMPLETED)
            <span className="fs-hangar-blockhint" data-testid="contracts-header-hint">
              {armedContractId === 'contract_purist_run'
                ? 'PURIST RUN · MIRROR OFF · MK-I ENFORCED'
                : armedContractId !== null
                  ? `ARMED: ${CONTRACTS[armedContractId].name.toUpperCase()} · FREE OPT-IN BOUNTY`
                  : 'FREE OPT-IN BOUNTIES · BONUS SALVAGE & COSMETICS'}
            </span>
          </header>
          <div className="fs-contract-grid">
            {CONTRACT_ORDER.map((id) => {
              const def = CONTRACTS[id];
              const completed = save.contracts.completedIds.includes(id);
              const armed = save.contracts.armedId === id;
              const subject = { kind: 'contract', id } as const;
              return (
                <article
                  key={id}
                  className={cx('fs-hangar-card fs-contract-card', completed && 'is-equipped', armed && 'is-craftable')}
                  data-testid={`contract-${id}`}
                  data-state={completed ? 'completed' : armed ? 'armed' : 'ready'}
                  onPointerMove={() => nav.inspect(subject)}
                >
                  <header className="fs-contract-top">
                    <h4 className="fs-hangar-card-title" title={def.name}>
                      {def.name.toUpperCase()}
                    </h4>
                    <span className="fs-contract-meta">
                      <CurrencyAmount amount={`+${formatCount(def.rewardSalvage)}`} currency="salvage" />
                      <StateRibbon
                        ribbon={
                          completed
                            ? { label: 'DONE', tone: 'emerald' }
                            : armed
                              ? { label: 'ARMED', tone: 'amber' }
                              : { label: 'FREE', tone: 'cyan' }
                        }
                      />
                    </span>
                  </header>
                  <div className="fs-contract-bottom">
                    <p className="fs-contract-rule" title={def.description}>
                      {def.description}
                    </p>
                    <NavButton
                      nav={alloc.next(subject)}
                      {...(armed ? { pressed: true } : {})}
                      disabled={completed}
                      className={cx('fs-hangar-btn fs-contract-btn', !completed && !armed && 'is-craft')}
                      testId={`contract-arm-${id}`}
                      onActivate={() => {
                        if (completed) return;
                        if (armed) {
                          actions.playUiCue('ui_confirm');
                          actions.clearContract();
                        } else {
                          craftWithCue(actions, () => actions.armContract(id));
                        }
                      }}
                    >
                      {completed ? (
                        '✓ DONE'
                      ) : armed ? (
                        'DISARM'
                      ) : (
                        <>
                          <Icon name="target" size={11} /> ARM
                        </>
                      )}
                    </NavButton>
                  </div>
                </article>
              );
            })}
          </div>
          {armedContractId !== null && (
            <div className="fs-contract-armed-bar">
              <Badge tone="amber" testId="contract-armed-badge">
                ARMED · {CONTRACTS[armedContractId].name.toUpperCase()} (+{formatCount(CONTRACTS[armedContractId].rewardSalvage)} SALVAGE)
              </Badge>
              {armedContractId === 'contract_purist_run' && (
                <Badge tone="crimson" testId="purist-contract-notice">
                  PURIST RUN · MIRROR OFF · MK-I ENFORCED
                </Badge>
              )}
              <NavButton
                nav={alloc.next({ kind: 'contract', id: armedContractId })}
                className="fs-hangar-btn fs-contract-btn"
                testId="contract-clear"
                onActivate={() => {
                  actions.playUiCue('ui_confirm');
                  actions.clearContract();
                }}
              >
                CLEAR
              </NavButton>
            </div>
          )}
        </section>
      )}
    </div>
  );
  useReportCount(nav, alloc.count());
  return view;
}
