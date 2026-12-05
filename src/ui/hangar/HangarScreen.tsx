// Fire Sharker v0.1 — Squadron Hangar (single cursor: Gamepad + Keyboard + Mouse).
//
// Header (rank · salvage · fragments · 1P/2P · pilot selector · LAUNCH) → 4 tabs → panel,
// with a live Vertical Power Budget meter docked on the right. Q/E (LB/RB) switch tabs,
// X/Esc (B) returns to the title screen.
import { useCallback, useMemo, useState } from 'react';
import type { GameActions, HudSnapshot, PowerBudgetReadout } from '@app/hudStore';
import { STRINGS_EN } from '@content/strings.en';
import { useFocusNav } from '../nav/useFocusNav';
import { Badge, NavButton, cx, useClickOnConfirm } from '../kit';
import { MAX_SHIELD_CHARGES_CAP, formatBpsPercent, formatCount, ratioPercent } from '../format';
import { BezelBadges } from '../hud/BezelBadges';
import { CoopInputWarning, isCoopInputBlocked } from '../overlays/CoopInputWarning';
import { LoadoutPanel } from './LoadoutPanel';
import { EvolutionPanel } from './EvolutionPanel';
import { BlueprintPanel } from './BlueprintPanel';
import { ModulePanel } from './ModulePanel';
import type { HangarTab, PanelNav } from './panelNav';

export interface HangarScreenProps {
  readonly snapshot: HudSnapshot;
  readonly actions: GameActions;
}

export const HANGAR_TABS: readonly { readonly id: HangarTab; readonly label: string }[] = [
  { id: 'loadout', label: 'LOADOUT' },
  { id: 'evolutions', label: 'EVOLUTIONS' },
  { id: 'blueprints', label: 'BLUEPRINTS' },
  { id: 'modules', label: 'MODULES' },
];

// ─────────────────────────────────────────────────────────────────────────────
// Vertical Power Budget meter
// ─────────────────────────────────────────────────────────────────────────────

function VBar(p: { readonly label: string; readonly value: string; readonly cap: string; readonly percent: number; readonly tone: string; readonly testId: string }) {
  const pct = Math.max(0, Math.min(100, p.percent));
  return (
    <div className={cx('fs-vbar', `tone-${p.tone}`, pct >= 100 && 'is-capped')} data-testid={p.testId}>
      <span className="fs-vbar-value">{p.value}</span>
      <div className="fs-vbar-track" role="meter" aria-label={`${p.label} ${p.value} of ${p.cap}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <div className="fs-vbar-fill" style={{ height: `${pct}%` }} />
      </div>
      <span className="fs-vbar-label">{p.label}</span>
      <span className="fs-vbar-cap">/ {p.cap}</span>
    </div>
  );
}

export function PowerBudgetMeter({ budget, pilot }: { readonly budget: PowerBudgetReadout; readonly pilot: 0 | 1 }) {
  const shieldCap = Math.max(MAX_SHIELD_CHARGES_CAP, budget.maxShieldCharges);
  const cells: boolean[] = [];
  for (let i = shieldCap; i >= 1; i--) cells.push(i <= budget.maxShieldCharges);
  return (
    <aside className={cx('fs-budget', `is-${pilot === 0 ? 'p1' : 'p2'}`)} aria-label="Vertical power budget" data-testid="power-budget">
      <header className="fs-budget-head">
        <span className="fs-pilot-tag">{pilot === 0 ? '1P' : '2P'}</span> POWER BUDGET
      </header>
      <div className="fs-vbars">
        <VBar
          label="DPS"
          value={formatBpsPercent(budget.dpsBonusBps)}
          cap={formatBpsPercent(budget.maxDpsBonusBps, false)}
          percent={ratioPercent(budget.dpsBonusBps, budget.maxDpsBonusBps)}
          tone="amber"
          testId="budget-dps"
        />
        <VBar
          label="CAP"
          value={formatBpsPercent(budget.capacitorBonusBps)}
          cap={formatBpsPercent(budget.maxCapacitorBonusBps, false)}
          percent={ratioPercent(Math.max(0, budget.capacitorBonusBps), budget.maxCapacitorBonusBps)}
          tone="cyan"
          testId="budget-capacitor"
        />
        <div className="fs-vbar tone-emerald" data-testid="budget-shields" data-value={budget.maxShieldCharges}>
          <span className="fs-vbar-value">{budget.maxShieldCharges}</span>
          <div className="fs-vcells" role="img" aria-label={`Max shields ${budget.maxShieldCharges} of ${MAX_SHIELD_CHARGES_CAP}`}>
            {cells.map((on, i) => (
              <i key={i} className={cx(on && 'on', i < shieldCap - MAX_SHIELD_CHARGES_CAP && 'is-over')} />
            ))}
          </div>
          <span className="fs-vbar-label">SHLD</span>
          <span className="fs-vbar-cap">/ {MAX_SHIELD_CHARGES_CAP}</span>
        </div>
      </div>
      {budget.hasDrawbackPrototype && (
        <Badge tone="crimson" testId="budget-proto">
          ▼ PROTOTYPE DRAWBACK
        </Badge>
      )}
      {budget.capacitorBonusBps < 0 && <Badge tone="amber">CAP PENALTY</Badge>}
    </aside>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Screen
// ─────────────────────────────────────────────────────────────────────────────

export function HangarScreen({ snapshot: s, actions }: HangarScreenProps) {
  const save = s.save;
  const coop = s.mode === 'coop';
  // 2P launch requires two distinct input sources (keyboard + gamepad or 2 gamepads).
  const coopBlocked = isCoopInputBlocked(s.mode, s.coopInputStatus);
  const [tab, setTab] = useState(0);
  const [pilotSel, setPilotSel] = useState<0 | 1>(0);
  const pilot: 0 | 1 = coop ? pilotSel : 0;
  const loadout = pilot === 0 ? save.p1Loadout : save.p2Loadout;
  const budget = pilot === 0 ? s.p1Budget : s.p2Budget;
  const [panelCount, setPanelCount] = useState(0);
  const { containerRef, onConfirm } = useClickOnConfirm();

  // ── index space: header → tabs → panel ──
  let n = 0;
  const IDX = {
    back: n++,
    mode: n++,
    swap: coop ? n++ : -1,
    pilotP1: coop ? n++ : -1,
    pilotP2: coop ? n++ : -1,
    launch: n++,
  };
  const tabBase = n;
  n += HANGAR_TABS.length;
  const panelBase = n;
  const itemCount = panelBase + panelCount;

  const switchTab = (next: number): void => {
    const t = ((next % HANGAR_TABS.length) + HANGAR_TABS.length) % HANGAR_TABS.length;
    if (t !== tab) actions.playUiCue('ui_nav');
    setTab(t);
    focus.setFocusedIndex(tabBase + t);
  };

  const focus = useFocusNav({
    itemCount,
    initialIndex: IDX.launch,
    onConfirm,
    onCancel: () => {
      actions.playUiCue('ui_cancel');
      actions.openTitle();
    },
    onTab: (step) => switchTab(tab + step),
  });

  const { getItemProps } = focus;
  const panelNav: PanelNav = useMemo(
    () => ({ item: (local, opts) => getItemProps(panelBase + local, opts), setCount: setPanelCount }),
    [getItemProps, panelBase],
  );
  const goToTab = useCallback(
    (id: HangarTab) => {
      const t = HANGAR_TABS.findIndex((x) => x.id === id);
      if (t >= 0) {
        setTab(t);
        focus.setFocusedIndex(tabBase + t);
      }
    },
    [focus, tabBase],
  );

  const activeTab = HANGAR_TABS[tab] ?? HANGAR_TABS[0]!;
  const panelProps = { save, pilot, loadout, actions, nav: panelNav, goToTab };

  return (
    <div className={cx('fs-root fs-screen fs-hangar', coop && 'is-coop')} ref={containerRef} data-testid="hangar-screen">
      <header className="fs-hangar-header">
        <NavButton nav={getItemProps(IDX.back)} className="fs-btn-icon" ariaLabel="Back to title" testId="hangar-back" onActivate={() => actions.openTitle()}>
          ◀
        </NavButton>
        <div className="fs-hangar-title">
          <span className="fs-logo-mini">
            FIRE<em>SHARKER</em>
          </span>
          <span className="fs-hangar-sub">SQUADRON {STRINGS_EN.hangar.title}</span>
        </div>
        <div className="fs-hangar-stats">
          <div className="fs-stat" data-testid="squadron-rank">
            <span className="fs-readout-label">RANK</span>
            <b className="tone-cyan">{String(save.squadronRank).padStart(2, '0')}</b>
            <small>{formatCount(save.squadronXp)} XP · TECH {save.techTier}</small>
          </div>
          <div className="fs-stat">
            <span className="fs-readout-label">{STRINGS_EN.hangar.salvage}</span>
            <b className="tone-amber" data-testid="salvage-readout">
              {formatCount(save.salvage)}
            </b>
          </div>
          <div className="fs-stat">
            <span className="fs-readout-label">{STRINGS_EN.hangar.fragments}</span>
            <b className="tone-emerald" data-testid="fragments-readout">
              {save.blueprintFragments}
            </b>
          </div>
        </div>
        <div className="fs-hangar-controls">
          <NavButton
            nav={getItemProps(IDX.mode)}
            className="fs-mode-toggle"
            testId="mode-toggle"
            role="switch"
            pressed={coop}
            ariaLabel="2P co-op mode"
            onActivate={() => {
              actions.playUiCue('ui_confirm');
              actions.setCoopMode(!coop);
            }}
          >
            <span className={cx('fs-seg', !coop && 'on')}>1P SOLO</span>
            <span className={cx('fs-seg is-p2', coop && 'on')}>2P CO-OP</span>
          </NavButton>
          {coop && (
            <div className="fs-pilot-select" role="tablist" aria-label="Pilot loadout">
              <span className="fs-select-label" aria-hidden="true">
                EDIT
              </span>
              <NavButton nav={getItemProps(IDX.pilotP1)} role="tab" selected={pilot === 0} className={cx('fs-seg-btn is-p1', pilot === 0 && 'on')} testId="pilot-select-p1" onActivate={() => setPilotSel(0)}>
                1P
              </NavButton>
              <NavButton nav={getItemProps(IDX.pilotP2)} role="tab" selected={pilot === 1} className={cx('fs-seg-btn is-p2', pilot === 1 && 'on')} testId="pilot-select-p2" onActivate={() => setPilotSel(1)}>
                2P
              </NavButton>
            </div>
          )}
          <NavButton
            nav={getItemProps(IDX.launch, { disabled: coopBlocked })}
            disabled={coopBlocked}
            className="fs-btn-primary fs-launch"
            testId="launch-sortie"
            {...(coopBlocked ? { ariaLabel: 'Launch blocked: need 2P input' } : {})}
            onActivate={() => {
              if (coopBlocked) return;
              actions.playUiCue('ui_confirm');
              actions.startSortie({ mode: coop ? 'coop' : 'solo' });
            }}
          >
            {coopBlocked ? '⚠ NEED 2P INPUT' : '▶ LAUNCH SORTIE'}
          </NavButton>
        </div>
      </header>

      {coop && (
        <div className="fs-hangar-warn">
          <CoopInputWarning status={s.coopInputStatus} />
          <NavButton nav={getItemProps(IDX.swap)} testId="swap-inputs" onActivate={() => actions.swapCoopInputSources()}>
            ⇄ SWAP P1/P2 INPUTS
          </NavButton>
        </div>
      )}

      <nav className="fs-tabs" role="tablist" aria-label="Hangar sections">
        <kbd className="fs-tab-hint" aria-hidden="true">
          Q · LB
        </kbd>
        {HANGAR_TABS.map((t, i) => (
          <NavButton
            key={t.id}
            nav={getItemProps(tabBase + i)}
            role="tab"
            selected={i === tab}
            controls="hangar-panel"
            className={cx('fs-tab', i === tab && 'is-active')}
            testId={`hangar-tab-${t.id}`}
            onActivate={() => switchTab(i)}
          >
            {t.label}
          </NavButton>
        ))}
        <kbd className="fs-tab-hint" aria-hidden="true">
          E · RB
        </kbd>
      </nav>

      <div className="fs-hangar-body">
        <div id="hangar-panel" className="fs-hangar-panel" role="tabpanel" aria-label={activeTab.label} data-tab={activeTab.id}>
          {activeTab.id === 'loadout' && <LoadoutPanel key={`lo-${pilot}`} {...panelProps} />}
          {activeTab.id === 'evolutions' && <EvolutionPanel {...panelProps} />}
          {activeTab.id === 'blueprints' && <BlueprintPanel {...panelProps} />}
          {activeTab.id === 'modules' && <ModulePanel {...panelProps} />}
        </div>
        <PowerBudgetMeter budget={budget} pilot={pilot} />
      </div>

      <footer className="fs-hangar-foot">
        <span>
          <kbd>↑↓←→</kbd> NAVIGATE · <kbd>Z / A</kbd> SELECT · <kbd>Q E / LB RB</kbd> TABS · <kbd>X / B</kbd> BACK
        </span>
        <BezelBadges snapshot={s} actions={actions} />
      </footer>
    </div>
  );
}
