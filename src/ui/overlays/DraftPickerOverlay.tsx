// Fire Sharker v0.7 — Combined Refit Bay (IMPLEMENTATION_PLAN_V0.7 §3.3 / Phase 1D; dark-launched until 3.1C).
//
// Single modal with an inline stepper `[1 OVERHAUL] → [2 MODULE] → [3 CRATE]`, ≤ 3 cards per step, per-pilot
// Reroll on Module / Crate steps only, an inline 306 px 2×4 SWAP drawer when a 9th module arrives, a
// `READY — WAITING` pane when one co-op pilot finishes early and a `BENCHED` pane for `SittingOut` /
// `Eliminated` pilots (zero dispatch). Geometry is pinned by `refitModel.REFIT_LAYOUT_PX` (2P ≤ 512 px).
import { useMemo, useRef, type CSSProperties } from 'react';
import type { CoopInputBannerState } from '@app/hudStore';
import type { DraftAction, RefitOfferState } from '@content/v07SimTypes';
import { StatBar } from '../viz/StatBar';
import { cx } from '../kit';
import { isV8UiEnabled } from '../v8ui'; // p6 (§5.5)
import { useModalFocusTrap, type PlayerSlot } from '../nav/useFocusNav';
import {
  SOLO_NAV_BINDING,
  SWAP_CANCEL_INDEX,
  SWAP_SKIP_INDEX,
  coopNavBindings,
  useAsymmetricCoopRefitNav,
  type CoopNavBinding,
  type PilotPaneCursor,
} from '../nav/coopNav';
import {
  REFIT_LAYOUT_PX,
  buildRefitBayView,
  type ModuleCardView,
  type OverhaulCardView,
  type RefitBayView,
  type RefitPilotInput,
  type RefitPilotView,
  type StatDeltaView,
  type StepperStepView,
  type SwapBayView,
} from './refitModel';
import '../styles/refitBay.css';

export interface DraftPickerOverlayProps {
  readonly offer: RefitOfferState;
  /** `[p1, null]` → 1P layout; `[p1, p2]` → 2P side-by-side panes. */
  readonly pilots: readonly [RefitPilotInput, RefitPilotInput | null];
  /** Live co-op input assignment (2P only); defaults to keyboard P1 + secondary keyboard P2. */
  readonly coopInputStatus?: Pick<CoopInputBannerState, 'p1Source' | 'p2Source'>;
  readonly onDraftAction: (pilot: 0 | 1, action: DraftAction) => void;
  /** Soft error cue for blocked confirms (e.g. Reroll at `0`). */
  readonly onBlocked?: (pilot: 0 | 1) => void;
  readonly enabled?: boolean;
}

const DEFAULT_COOP_STATUS: Pick<CoopInputBannerState, 'p1Source' | 'p2Source'> = { p1Source: 'keyboard', p2Source: null };

const BENCHED_LABEL = { SittingOut: 'SITTING OUT', Eliminated: 'ELIMINATED' } as const;

// p6 (§5.5): static pixel-art icons for Refit Bay overhaul primitives & module categories (flag-gated under ?v8art=1)
const V8_OVERHAUL_ICON: Readonly<Record<string, string>> = {
  FUSE: new URL('../../../assets/ui/refit-fuse.png', import.meta.url).href,
  ANCHOR: new URL('../../../assets/ui/refit-anchor.png', import.meta.url).href,
  ORBIT: new URL('../../../assets/ui/refit-orbit.png', import.meta.url).href,
  TUNE: new URL('../../../assets/ui/refit-tune.png', import.meta.url).href,
  CAPSTONE: new URL('../../../assets/ui/refit-capstone.png', import.meta.url).href,
};
const V8_MODULE_ICON: Readonly<Record<ModuleCardView['category'], string>> = {
  aegis: new URL('../../../assets/ui/refit-cat-aegis.png', import.meta.url).href,
  thrusters: new URL('../../../assets/ui/refit-cat-thrusters.png', import.meta.url).href,
  ordnance: new URL('../../../assets/ui/refit-cat-ordnance.png', import.meta.url).href,
  cap_graze: new URL('../../../assets/ui/refit-cat-cap_graze.png', import.meta.url).href,
  utility: new URL('../../../assets/ui/refit-cat-utility.png', import.meta.url).href,
};

function layoutVars(view: RefitBayView): CSSProperties {
  const L = REFIT_LAYOUT_PX;
  return {
    '--rb-height': `${view.heightPx}px`,
    '--rb-modal-pad': `${L.modalPad}px`,
    '--rb-header': `${L.header}px`,
  } as CSSProperties;
}

export function DraftPickerOverlay(props: DraftPickerOverlayProps) {
  const { offer, pilots, onDraftAction, onBlocked, enabled = true } = props;
  const view = useMemo(() => buildRefitBayView(offer, pilots), [offer, pilots]);
  const coop = view.mode === 'coop';
  const bindings = useMemo<Readonly<Record<PlayerSlot, CoopNavBinding>>>(
    () => (coop ? coopNavBindings(props.coopInputStatus ?? DEFAULT_COOP_STATUS) : { p1: SOLO_NAV_BINDING, p2: SOLO_NAV_BINDING }),
    [coop, props.coopInputStatus],
  );
  const p1View = view.pilots[0]!;
  const p2View = view.pilots[1];
  const nav = useAsymmetricCoopRefitNav({
    panes: [p1View.nav, p2View?.nav ?? p1View.nav],
    coop,
    bindings,
    enabled: enabled && offer.active,
    onAction: onDraftAction,
    ...(onBlocked ? { onBlocked } : {}),
  });
  const modalRef = useRef<HTMLDivElement | null>(null);
  useModalFocusTrap(modalRef, enabled && offer.active);

  if (!offer.active) return null;

  return (
    <div className="fs-rb-backdrop">
      <div
        ref={modalRef}
        className={cx('fs-rb', `is-${view.mode}`, view.waiting && 'is-waiting')}
        role="dialog"
        aria-modal="true"
        aria-label="Refit Bay"
        data-testid="refit-bay"
        data-mode={view.mode}
        data-height-px={view.heightPx}
        style={layoutVars(view)}
      >
        <header className="fs-rb-head">
          <h2 className="fs-rb-title">{view.title}</h2>
          <Stepper steps={view.steps} coop={coop} />
        </header>
        <div className="fs-rb-body">
          {view.pilots.map((pv) => (
            <PilotPane key={pv.slot} pv={pv} coop={coop} cursor={pv.slot === 'p1' ? nav.p1 : nav.p2} />
          ))}
        </div>
        <footer className="fs-rb-prompt" data-testid="refit-prompt">
          {coop ? (
            <>
              <span className="fs-rb-hint is-p1">P1 · {bindings.p1.hint}</span>
              <span className="fs-rb-hint is-p2">P2 · {bindings.p2.hint}</span>
            </>
          ) : (
            <span className="fs-rb-hint">{bindings.p1.hint}</span>
          )}
        </footer>
      </div>
    </div>
  );
}

function Stepper({ steps, coop }: { readonly steps: readonly StepperStepView[]; readonly coop: boolean }) {
  return (
    <ol className="fs-rb-stepper" aria-label="Refit steps">
      {steps.map((st, i) => (
        <li key={`${st.kind}-${st.number}`} className={cx('fs-rb-step', `is-${st.state}`)} data-step={st.kind} data-state={st.state}>
          {i > 0 && (
            <span className="fs-rb-step-arrow" aria-hidden="true">
              →
            </span>
          )}
          <span className="fs-rb-step-chip">
            [{st.number} {st.label}]
          </span>
          {coop &&
            st.activeFor.map((slot) => (
              <span key={slot} className={cx('fs-rb-step-dot', `is-${slot}`)} aria-label={`${slot.toUpperCase()} here`} />
            ))}
        </li>
      ))}
    </ol>
  );
}

function PilotPane({ pv, coop, cursor }: { readonly pv: RefitPilotView; readonly coop: boolean; readonly cursor: PilotPaneCursor }) {
  const pane = pv.pane;
  return (
    <section
      className={cx('fs-rb-pane', `is-${pv.slot}`, `is-pane-${pane.kind}`)}
      aria-label={`${pv.tag} refit`}
      data-testid={`refit-pane-${pv.slot}`}
      data-pane={pane.kind}
    >
      <div className="fs-rb-pane-head">
        <span className={cx('fs-rb-tag', `is-${pv.slot}`)}>{pv.tag}</span>
        <span className="fs-rb-plane">{pv.planeName}</span>
        {pv.progress !== null && <span className="fs-rb-progress">{pv.progress}</span>}
        <span className="fs-rb-bays">{pv.bays}</span>
      </div>
      {pane.kind === 'cards' && (
        <>
          <div className={cx('fs-rb-cards', `n-${pane.cards.length}`)} data-testid={`refit-cards-${pv.slot}`} data-card-count={pane.cards.length}>
            {pane.cards.map((card, i) => (
              <button
                key={card.id}
                type="button"
                {...cursor.getItemProps(i)}
                className={cx(
                  'fs-rb-card',
                  `is-${card.kind}`,
                  card.kind === 'overhaul' && card.isCapstone && 'is-capstone',
                  cursorClass(pv.slot, cursor, i),
                )}
                data-action={`pick_${i}`}
                data-testid={`refit-card-${pv.slot}-${i}`}
                onClick={() => cursor.activate(i)}
              >
                {card.kind === 'overhaul' ? <OverhaulCard card={card} coop={coop} /> : <ModuleCard card={card} coop={coop} />}
              </button>
            ))}
          </div>
          {pane.reroll !== null && (
            <button
              type="button"
              {...cursor.getItemProps(pane.cards.length)}
              className={cx('fs-rb-reroll', cursorClass(pv.slot, cursor, pane.cards.length))}
              disabled={!pane.reroll.enabled}
              data-action="reroll"
              data-remaining={pane.reroll.remaining}
              data-testid={`refit-reroll-${pv.slot}`}
              onClick={() => cursor.activate(pane.cards.length)}
            >
              {pane.reroll.label}
            </button>
          )}
        </>
      )}
      {pane.kind === 'swap' && <SwapDrawer slot={pv.slot} incoming={pane.incoming} bays={pane.bays} cursor={cursor} coop={coop} />}
      {pane.kind === 'ready' && (
        <div className="fs-rb-banner is-ready" data-testid={`refit-ready-${pv.slot}`}>
          {coop ? 'READY — WAITING' : 'READY'}
        </div>
      )}
      {pane.kind === 'benched' && (
        <div className="fs-rb-banner is-benched" data-testid={`refit-benched-${pv.slot}`}>
          <span className="fs-rb-benched-badge">BENCHED</span>
          <span className="fs-rb-benched-why">{BENCHED_LABEL[pane.status]}</span>
        </div>
      )}
    </section>
  );
}

function cursorClass(slot: 'p1' | 'p2', cursor: PilotPaneCursor, i: number): string | false {
  return cursor.active && cursor.index === i && `has-cursor cursor-${slot}`;
}

function OverhaulCard({ card, coop }: { readonly card: OverhaulCardView; readonly coop: boolean }) {
  const v8 = isV8UiEnabled();
  const iconSrc = v8 ? (card.isCapstone ? V8_OVERHAUL_ICON.CAPSTONE : V8_OVERHAUL_ICON[card.primitiveLabel] ?? V8_OVERHAUL_ICON.TUNE) : null;
  const titleEl = (
    <span className="fs-rb-card-title">
      {card.title}
      <span className="fs-rb-card-sub"> · {card.subtitle}</span>
    </span>
  );
  return (
    <>
      <span className="fs-rb-card-top">
        <span className="fs-rb-badge is-family">{card.familyBadge}</span>
        <span className="fs-rb-pips" aria-label={`Rank ${card.rankNumeral}`}>
          {card.pips.map((on, i) => (
            <i key={i} className={on ? 'is-on' : 'is-off'} />
          ))}
        </span>
        <span className="fs-rb-rank">RANK {card.rankNumeral}</span>
        {card.isCapstone && <span className="fs-rb-badge is-capstone">CAPSTONE</span>}
        <span className="fs-rb-prim">{card.primitiveLabel}</span>
      </span>
      {v8 ? (
        <>
          {!coop && titleEl}
          <span className="fs-v8-rb-main">
            <span className={cx('fs-v8-rb-icon', card.isCapstone && 'is-capstone')} aria-hidden="true">
              <img src={iconSrc!} alt="" width={16} height={16} decoding="async" />
            </span>
            <span className="fs-v8-rb-copy">
              {coop && titleEl}
              <span className="fs-rb-card-sum">{card.summary}</span>
            </span>
          </span>
          <span className="fs-v8-rb-delta" aria-hidden="true">
            <StatBar
              compact
              label="FAMILY"
              segments={3}
              value={card.rank - 1}
              preview={card.rank}
              valueText={card.isCapstone ? 'MAX' : `+1 RK`}
              tone="emerald"
            />
          </span>
        </>
      ) : (
        <>
          {titleEl}
          <span className="fs-rb-card-sum">{card.summary}</span>
        </>
      )}
    </>
  );
}

function StatRows({ stats }: { readonly stats: readonly StatDeltaView[] }) {
  if (stats.length === 0) return null;
  return (
    <span className="fs-rb-stats">
      {stats.map((s) => (
        <StatBar
          key={s.key}
          compact
          label={s.label}
          segments={s.segments}
          value={s.value}
          preview={s.preview}
          valueText={s.deltaText}
          tone={s.sign > 0 ? 'emerald' : 'crimson'}
        />
      ))}
    </span>
  );
}

function ModuleCard({ card, coop }: { readonly card: ModuleCardView; readonly coop: boolean }) {
  const v8 = isV8UiEnabled();
  return (
    <>
      <span className="fs-rb-card-top">
        <span className={cx('fs-rb-badge', 'is-category', `cat-${card.category}`)}>{card.categoryBadge}</span>
      </span>
      {v8 ? (
        <>
          {!coop && <span className="fs-rb-card-title">{card.title}</span>}
          <span className={cx('fs-rb-card-body', coop && 'is-row')}>
            <span className="fs-v8-rb-main">
              <span className={cx('fs-v8-rb-icon', `cat-${card.category}`)} aria-hidden="true">
                <img src={V8_MODULE_ICON[card.category]} alt="" width={16} height={16} decoding="async" />
              </span>
              <span className="fs-v8-rb-copy">
                {coop && <span className="fs-rb-card-title">{card.title}</span>}
                <span className="fs-rb-card-sum">{card.summary}</span>
              </span>
            </span>
            <StatRows stats={card.stats} />
          </span>
        </>
      ) : (
        <>
          <span className="fs-rb-card-title">{card.title}</span>
          <span className={cx('fs-rb-card-body', coop && 'is-row')}>
            <span className="fs-rb-card-sum">{card.summary}</span>
            <StatRows stats={card.stats} />
          </span>
        </>
      )}
    </>
  );
}

function SwapDrawer(p: {
  readonly slot: 'p1' | 'p2';
  readonly incoming: ModuleCardView;
  readonly bays: readonly SwapBayView[];
  readonly cursor: PilotPaneCursor;
  readonly coop: boolean;
}) {
  const { slot, incoming, bays, cursor } = p;
  const focusedBay = cursor.index < bays.length ? bays[cursor.index] : undefined;
  const warning = focusedBay?.clampWarning ?? null;
  return (
    <div className="fs-rb-swap" data-testid={`refit-swap-${slot}`}>
      <div className="fs-rb-swap-in">
        <span className="fs-rb-swap-label">BAYS FULL · INSTALL</span>
        <span className={cx('fs-rb-badge', 'is-category', `cat-${incoming.category}`)}>{incoming.categoryBadge}</span>
        <span className="fs-rb-swap-name">{incoming.title}</span>
        <span className="fs-rb-swap-hint">REPLACE WHICH BAY?</span>
      </div>
      <div className="fs-rb-swap-grid" role="group" aria-label="Module bays">
        {bays.map((b) => (
          <button
            key={b.bay}
            type="button"
            {...cursor.getItemProps(b.bay)}
            className={cx('fs-rb-bay', b.clampWarning !== null && 'has-warning', cursorClass(slot, cursor, b.bay))}
            disabled={b.moduleId === null}
            data-action={`swap_${b.bay}`}
            data-testid={`refit-bay-${slot}-${b.bay}`}
            onClick={() => cursor.activate(b.bay)}
          >
            <span className="fs-rb-bay-num">BAY {b.bay + 1}</span>
            <span className="fs-rb-badge is-category">{b.categoryBadge}</span>
            <span className="fs-rb-bay-name">{b.title}</span>
            {b.stats[0] !== undefined && (
              <span className={cx('fs-rb-bay-loss', b.stats[0].sign > 0 ? 'is-gain' : 'is-loss')}>
                {b.stats[0].label} {b.stats[0].deltaText}
              </span>
            )}
            {b.clampWarning !== null && <span className="fs-rb-bay-warn">⚠</span>}
          </button>
        ))}
      </div>
      <div className={cx('fs-rb-swap-warn', warning !== null && 'is-on')} data-testid={`refit-swap-warn-${slot}`} role="status">
        {warning ?? 'STATS SHOWN = CHANGE AFTER SWAP'}
      </div>
      <div className="fs-rb-swap-actions">
        <button
          type="button"
          {...cursor.getItemProps(SWAP_CANCEL_INDEX)}
          className={cx('fs-rb-swap-btn', 'is-cancel', cursorClass(slot, cursor, SWAP_CANCEL_INDEX))}
          data-action="swap_cancel"
          data-testid={`refit-swap-cancel-${slot}`}
          onClick={() => cursor.activate(SWAP_CANCEL_INDEX)}
        >
          CANCEL
        </button>
        <button
          type="button"
          {...cursor.getItemProps(SWAP_SKIP_INDEX)}
          className={cx('fs-rb-swap-btn', 'is-skip', cursorClass(slot, cursor, SWAP_SKIP_INDEX))}
          data-action="swap_skip"
          data-testid={`refit-swap-skip-${slot}`}
          onClick={() => cursor.activate(SWAP_SKIP_INDEX)}
        >
          SKIP MODULE
        </button>
      </div>
    </div>
  );
}
