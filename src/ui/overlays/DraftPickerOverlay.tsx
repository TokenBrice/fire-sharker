// Fire Sharker v0.7 — Combined Refit Bay (IMPLEMENTATION_PLAN_V0.7 §3.3 / Phase 1D; dark-launched until 3.1C).
//
// Single modal with an inline stepper `[1 OVERHAUL] → [2 MODULE] → [3 CRATE]`, ≤ 3 cards per step, per-pilot
// Reroll on Module / Crate steps only, an inline 306 px 2×3 SWAP drawer when a 7th module arrives, a
// `READY — WAITING` pane when one co-op pilot finishes early and a `BENCHED` pane for `SittingOut` /
// `Eliminated` pilots (zero dispatch). Geometry is pinned by `refitModel.REFIT_LAYOUT_PX` (2P ≤ 512 px).
import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type CSSProperties } from 'react';
import type { CoopInputBannerState } from '@app/hudStore';
import { SYSTEM_MODULES } from '@content/systemModules';
import { TROPHY_BOONS, TROPHY_BOON_ORDER, type TrophyBoonDef, type TrophyBoonId } from '@content/trophyBoons';
import type { DraftAction, RefitOfferState } from '@content/v07SimTypes';
import { trophySynergyOverclock } from '@sim/state/pilotStats';
import { StatBar } from '../viz/StatBar';
import { cx } from '../kit';
import { useInputModality } from '../nav/inputModality';
import { useModalFocusTrap, type PlayerSlot } from '../nav/useFocusNav';
import { coopNavBindings, type CoopNavBinding } from '../nav/coopNav';
import { SWAP_CANCEL_INDEX, SWAP_SKIP_INDEX } from '../nav/refitPaneNav';
import {
  REFIT_LAYOUT_PX,
  buildRefitBayView,
  type ModuleCardView,
  type OverhaulCardView,
  type RefitBayView,
  type RefitPilotInput,
  type RefitPilotView,
  type RefitTouchGrid,
  type StatDeltaView,
  type StepperStepView,
  type SwapBayView,
} from './refitModel';
import { SOLO_NAV_BINDING, formatPaneHint, useAsymmetricCoopRefitNav, type PilotPaneCursor } from './useCoopRefitNav';
import { REFIT_MODULE_ICONS, REFIT_MODULE_MINI_ICONS, REFIT_OVERHAUL_ICONS, REFIT_TROPHY_ICONS } from './refitIcons';
import '../styles/refitBay.css';
import '../styles/touchRefit.css';

/** Confirm debounce (ms) on mount and step transitions so rapid taps never double-pick across steps. */
export const REFIT_CONFIRM_DEBOUNCE_MS = 250;

export interface DraftPickerOverlayProps {
  readonly offer: RefitOfferState;
  /** `[p1, null]` → 1P layout; `[p1, p2]` → 2P side-by-side panes. */
  readonly pilots: readonly [RefitPilotInput, RefitPilotInput | null];
  /** Live co-op input assignment (2P only); defaults to keyboard P1 + secondary keyboard P2. */
  readonly localPilot?: 0 | 1;
  readonly coopInputStatus?: Pick<CoopInputBannerState, 'p1Source' | 'p2Source'>;
  readonly onDraftAction: (pilot: 0 | 1, action: DraftAction) => void;
  /** Soft error cue for blocked confirms (e.g. Reroll at `0`). */
  readonly onBlocked?: (pilot: 0 | 1) => void;
  readonly enabled?: boolean;
  /** Override the mount & step-transition confirm debounce in ms (defaults to 250 ms). */
  readonly confirmDebounceMs?: number;
}

const DEFAULT_COOP_STATUS: Pick<CoopInputBannerState, 'p1Source' | 'p2Source'> = { p1Source: 'keyboard', p2Source: null };

const BENCHED_LABEL = { SittingOut: 'SITTING OUT', Eliminated: 'ELIMINATED' } as const;

/** Read-only Core V2 Boss Trophy badges decoded from `PlayerState.upgradeMask` bits `9..14` (D-083). */
export interface BossTrophyBadge {
  readonly id: TrophyBoonId;
  /** Bit position in `upgradeMask` (`9..14`). */
  readonly bit: 9 | 10 | 11 | 12 | 13 | 14;
  /** Chip abbreviation; the label and effect always come from `TROPHY_BOONS`. */
  readonly short: string;
  readonly label: string;
  /** `LABEL: summary`, plus the overclocked magnitude while Synergy Overclock is active. */
  readonly detail: string;
}

/** Chip abbreviations (presentation only — never a second copy of the labels). */
const TROPHY_CHIP_SHORT: Readonly<Record<TrophyBoonId, string>> = {
  trophy_iron_grit: 'GRIT',
  trophy_rail_feast: 'RAIL',
  trophy_kiln_heart: 'KILN',
  trophy_sky_reef: 'REEF',
  trophy_gatekeeper: 'CTDL',
  trophy_sovereign: 'SOV',
};

/** The boon's magnitude in its own unit (a count for `fatal_guard`, bps otherwise). */
function trophyMagnitudeLabel(def: TrophyBoonDef, overclocked: boolean): string {
  const v = overclocked ? def.overclockValue : def.value;
  switch (def.effect) {
    case 'fatal_guard':
      return `${v} fatal hit${v === 1 ? '' : 's'} per boss`;
    case 'phase_bomb_fragments':
      return `${v / 100}% of a bomb per phase shift`;
    case 'thermal_slow':
      return `${v / 100}% bullet speed floor`;
    case 'wind_speed':
      return `+${(v - 10_000) / 100}% speed in a crosswind`;
    case 'hardpoint_capacitor':
      return `+${(v - 10_000) / 100}% Capacitor per hardpoint kill`;
    case 'beam_graze_capacitor':
      return `${v / 10_000}x Capacitor per beam graze`;
  }
}

function trophyBadgeDetail(def: TrophyBoonDef, overclocked: boolean): string {
  const base = `${def.label}: ${def.summary}`;
  return overclocked ? `${base} · OVERCLOCK: ${trophyMagnitudeLabel(def, true)}` : base;
}

export const BOSS_TROPHY_BADGES: readonly BossTrophyBadge[] = TROPHY_BOON_ORDER.map((id) => {
  const def: TrophyBoonDef = TROPHY_BOONS[id];
  return { id, bit: def.bit as BossTrophyBadge['bit'], short: TROPHY_CHIP_SHORT[id], label: def.label, detail: trophyBadgeDetail(def, false) };
});

const TROPHY_OVERCLOCK_TITLE = `Synergy Overclock: a Rank-III Overhaul capstone runs every Trophy at its overclocked magnitude`;

/** 2P pane heads fit the heading plus this many strip items (chips + `★ OC`); beyond it the heading yields its space. */
const COOP_TROPHY_HEADING_MAX_ITEMS = 5;

/**
 * 2P chips show emblem + abbreviation up to this many strip items (chips + `★ OC`); beyond it they go emblem-only (the
 * abbreviation stays in the DOM, visually hidden) so the plane name keeps >= ~100 px at 1280x720.
 */
const COOP_TROPHY_LABEL_MAX_ITEMS = 3;

/** Extract active Boss Trophy badges from `upgradeMask` bits `9..14` (`(upgradeMask >>> 9) & 0x3f`).
 * Under Synergy Overclock (any Trophy + a Rank-III capstone bit `2`, `5` or `8`) each detail carries the
 * overclocked magnitude.
 */
export function decodeBossTrophies(upgradeMask: number): readonly BossTrophyBadge[] {
  const bits = (upgradeMask >>> 9) & 0x3f;
  if (bits === 0) return [];
  const overclocked = trophySynergyOverclock({ upgradeMask });
  const out: BossTrophyBadge[] = [];
  for (let i = 0; i < BOSS_TROPHY_BADGES.length; i++) {
    if ((bits & (1 << i)) === 0) continue;
    const badge = BOSS_TROPHY_BADGES[i]!;
    out.push(overclocked ? { ...badge, detail: trophyBadgeDetail(TROPHY_BOONS[TROPHY_BOON_ORDER[i]!], true) } : badge);
  }
  return out;
}

const TROPHY_STRIP_STYLE: CSSProperties = {
  display: 'inline-flex',
  flexShrink: 0,
  alignItems: 'center',
  gap: '4px',
  minWidth: 0,
  overflow: 'hidden',
  fontSize: '11px',
  lineHeight: 1,
};

const TROPHY_HEADING_STYLE: CSSProperties = {
  flexShrink: 0,
  fontFamily: 'var(--font-mono)',
  fontWeight: 700,
  fontSize: '11px',
  lineHeight: 1,
  letterSpacing: '0.06em',
  color: 'var(--rb-gold)',
};

/** 16 px emblem flush against the 1 px chip border (18 px chip, still inside the 28 px pane head). */
const TROPHY_CHIP_STYLE: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '2px',
  height: '18px',
  padding: '0 3px 0 0',
  fontFamily: 'var(--font-mono)',
  fontWeight: 700,
  fontSize: '11px',
  lineHeight: 1,
  letterSpacing: '0.04em',
  color: 'var(--action-ink)',
  background: 'var(--rb-gold)',
  border: '1px solid #000',
};

/** Overclock highlight: hotter gold chip with a crimson rim. */
const TROPHY_CHIP_OVERCLOCK_STYLE: CSSProperties = {
  background: 'var(--overclock)',
  boxShadow: 'inset 0 0 0 1px var(--overclock-rim)',
};

/** Crowded 2P strip: emblem-only chip (the abbreviation stays in the DOM / tooltip, visually hidden). */
const TROPHY_CHIP_COMPACT_STYLE: CSSProperties = {
  position: 'relative',
  gap: 0,
  padding: 0,
};

const VISUALLY_HIDDEN_STYLE: CSSProperties = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  margin: '-1px',
  padding: 0,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

/** 16x16 Boss Trophy emblem at 16 CSS px (1:1 at 1280x720), nearest-neighbour, decorative only. */
const TROPHY_EMBLEM_STYLE: CSSProperties = {
  display: 'block',
  flex: 'none',
  width: '16px',
  height: '16px',
  imageRendering: 'pixelated',
};

const TROPHY_OVERCLOCK_STYLE: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  height: '18px',
  padding: '0 3px',
  fontFamily: 'var(--font-mono)',
  fontWeight: 700,
  fontSize: '11px',
  lineHeight: 1,
  letterSpacing: '0.04em',
  whiteSpace: 'nowrap',
  color: '#fff',
  background: 'var(--overclock-fill)',
  border: '1px solid #000',
};

function layoutVars(view: RefitBayView): CSSProperties {
  const L = REFIT_LAYOUT_PX;
  return {
    '--rb-height': `${view.heightPx}px`,
    '--rb-modal-pad': `${L.modalPad}px`,
    '--rb-header': `${L.header}px`,
    outline: 'none', // holds native focus, but the pilots' cursors are the visible ones
  } as CSSProperties;
}

const COARSE_QUERY = '(pointer: coarse)';
const WIDE_QUERY = '(min-width: 680px)';

/** Mirrors the media queries of `touchRefit.css`. */
function readRefitTouchGrid(): RefitTouchGrid {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  if (window.matchMedia(COARSE_QUERY)?.matches !== true) return null;
  return window.matchMedia(WIDE_QUERY)?.matches === true ? 'wide' : 'narrow';
}

function subscribeRefitTouchGrid(callback: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
  const queries = [window.matchMedia(COARSE_QUERY), window.matchMedia(WIDE_QUERY)];
  for (const q of queries) q?.addEventListener?.('change', callback);
  return () => {
    for (const q of queries) q?.removeEventListener?.('change', callback);
  };
}

function useRefitTouchGrid(): RefitTouchGrid {
  return useSyncExternalStore(subscribeRefitTouchGrid, readRefitTouchGrid, () => null);
}

export function DraftPickerOverlay(props: DraftPickerOverlayProps) {
  const { offer, pilots, onDraftAction, onBlocked, enabled = true, confirmDebounceMs = REFIT_CONFIRM_DEBOUNCE_MS } = props;
  const { modality } = useInputModality();
  const touchGrid = useRefitTouchGrid();
  const view = useMemo(() => buildRefitBayView(offer, pilots, props.localPilot, touchGrid), [offer, pilots, props.localPilot, touchGrid]);
  const coop = view.mode === 'coop';
  const bindings = useMemo<Readonly<Record<PlayerSlot, CoopNavBinding>>>(
    () => {
      if (props.localPilot !== undefined) {
        const remote = { sources: [], hint: '' };
        return {
          p1: props.localPilot === 0 ? SOLO_NAV_BINDING : remote,
          p2: props.localPilot === 1 ? SOLO_NAV_BINDING : remote,
        };
      }
      return coop ? coopNavBindings(props.coopInputStatus ?? DEFAULT_COOP_STATUS) : { p1: SOLO_NAV_BINDING, p2: SOLO_NAV_BINDING };
    },
    [coop, props.coopInputStatus, props.localPilot],
  );
  const p1View = view.pilots[0]!;
  const p2View = view.pilots[1];
  const nav = useAsymmetricCoopRefitNav({
    panes: [p1View.nav, p2View?.nav ?? p1View.nav],
    coop,
    bindings,
    enabled: enabled && offer.active,
    onAction: onDraftAction,
    confirmDebounceMs,
    ...(onBlocked ? { onBlocked } : {}),
  });
  const modalRef = useRef<HTMLDivElement | null>(null);
  const modalActive = enabled && offer.active;
  useModalFocusTrap(modalRef, modalActive);
  // After the trap has recorded what to restore: take native focus off whatever combat control held it.
  useEffect(() => {
    if (modalActive) modalRef.current?.focus({ preventScroll: true });
  }, [modalActive]);
  const localStep = view.layout === 'solo' ? view.pilots[props.localPilot ?? 0]?.nav.key : undefined;
  useLayoutEffect(() => {
    if (modalRef.current) modalRef.current.scrollTop = 0;
  }, [localStep]);

  if (!offer.active) return null;

  const p1Hint = formatPaneHint(bindings.p1.hint, p1View.pane.kind);
  const p2Hint = formatPaneHint(bindings.p2.hint, p2View?.pane.kind ?? 'cards');

  return (
    <div className="fs-rb-backdrop">
      <div
        ref={modalRef}
        tabIndex={-1}
        className={cx('fs-rb', `is-${view.layout}`, view.waiting && 'is-waiting')}
        role="dialog"
        aria-modal="true"
        aria-label="Refit Bay"
        data-testid="refit-bay"
        data-mode={view.mode}
        data-modality={modality}
        data-height-px={view.heightPx}
        style={layoutVars(view)}
      >
        <header className="fs-rb-head">
          <h2 className="fs-rb-title">{view.title}</h2>
          <Stepper steps={view.steps} coop={coop} />
        </header>
        <div className="fs-rb-body">
          {view.pilots.filter((_, index) => props.localPilot === undefined || props.localPilot === index).map((pv) => (
            <PilotPane
              key={pv.slot}
              pv={pv}
              upgradeMask={pilots[pv.pilot]?.upgradeMask ?? 0}
              coop={coop}
              stacked={view.layout === 'coop'}
              cursor={pv.slot === 'p1' ? nav.p1 : nav.p2}
            />
          ))}
        </div>
        <footer className="fs-rb-prompt" data-testid="refit-prompt">
          {props.localPilot !== undefined ? <span>Pilot {props.localPilot + 1} · {view.pilots[props.localPilot]?.nav.kind === 'ready' ? 'Ready · Waiting for partner' : 'Choose your refit'}</span> : coop ? (
            <>
              <span className="fs-rb-hint is-p1">P1 · {p1Hint}</span>
              <span className="fs-rb-hint is-p2">P2 · {p2Hint}</span>
            </>
          ) : (
            <span className="fs-rb-hint">{p1Hint}</span>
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

function PilotPane({ pv, upgradeMask, coop, stacked, cursor }: {
  readonly pv: RefitPilotView;
  readonly upgradeMask: number;
  readonly coop: boolean;
  readonly stacked: boolean;
  readonly cursor: PilotPaneCursor;
}) {
  const pane = pv.pane;
  const trophies = decodeBossTrophies(upgradeMask);
  const overclock = trophySynergyOverclock({ upgradeMask });
  // 2P panes are half as wide: past the label budget the chips go emblem-only (abbreviation kept for
  // tooltips / screen readers), and past the heading budget the heading yields its space too, so every
  // chip stays intact and the plane name keeps room. `.fs-rb-plane` owns the designed ellipsis.
  const stripItems = trophies.length + (overclock ? 1 : 0);
  const showTrophyHeading = !stacked || stripItems <= COOP_TROPHY_HEADING_MAX_ITEMS;
  const showChipLabels = !stacked || stripItems <= COOP_TROPHY_LABEL_MAX_ITEMS;
  const chipStyle = {
    ...TROPHY_CHIP_STYLE,
    ...(overclock ? TROPHY_CHIP_OVERCLOCK_STYLE : null),
    ...(showChipLabels ? null : TROPHY_CHIP_COMPACT_STYLE),
  };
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
        {trophies.length > 0 && (
          <span
            className="fs-rb-trophies"
            data-testid={`refit-trophies-${pv.slot}`}
            data-trophy-mask={(upgradeMask >>> 9) & 0x3f}
            data-overclocked={overclock ? 'true' : 'false'}
            aria-label={`Trophies: ${trophies.map((t) => t.label).join(', ')}${overclock ? ' (Synergy Overclock)' : ''}`}
            style={TROPHY_STRIP_STYLE}
          >
            {showTrophyHeading && <span style={TROPHY_HEADING_STYLE}>TROPHIES</span>}
            {trophies.map((t) => (
              <span
                key={t.bit}
                className="fs-rb-trophy-chip"
                title={t.detail}
                data-trophy-bit={t.bit}
                data-trophy-label={t.label}
                data-trophy-id={t.id}
                style={chipStyle}
              >
                <img
                  src={REFIT_TROPHY_ICONS[t.id]}
                  alt=""
                  aria-hidden="true"
                  width={16}
                  height={16}
                  decoding="async"
                  draggable={false}
                  style={TROPHY_EMBLEM_STYLE}
                />
                {showChipLabels ? t.short : <span style={VISUALLY_HIDDEN_STYLE}>{t.short}</span>}
              </span>
            ))}
            {overclock && (
              <span className="fs-rb-trophy-oc" title={TROPHY_OVERCLOCK_TITLE} data-testid={`refit-trophy-oc-${pv.slot}`} style={TROPHY_OVERCLOCK_STYLE}>
                ★ OC
              </span>
            )}
          </span>
        )}
        {pv.progress !== null && <span className="fs-rb-progress">{pv.progress}</span>}
        <span className="fs-rb-bays">{pv.bays}</span>
      </div>
      {pane.kind === 'cards' && (
        pane.cards.length === 0 && pane.step === 'overhaul' ? (
          <div className="fs-rb-banner is-empty-skip" data-testid={`refit-empty-skip-${pv.slot}`}>
            <span className="fs-rb-benched-why">NO OVERHAULS AVAILABLE</span>
            <button
              type="button"
              {...cursor.getItemProps(0)}
              className={cx('fs-rb-swap-btn', 'is-skip', cursorClass(pv.slot, cursor, 0))}
              data-action="pick_0"
              data-testid={`refit-skip-${pv.slot}`}
              onClick={(e) => cursor.activate(0, e.nativeEvent)}
            >
              SKIP
            </button>
          </div>
        ) : (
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
                  onClick={(e) => cursor.activate(i, e.nativeEvent)}
                >
                  {card.kind === 'overhaul' ? <OverhaulCard card={card} stacked={stacked} /> : <ModuleCard card={card} stacked={stacked} />}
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
                onClick={(e) => cursor.activate(pane.cards.length, e.nativeEvent)}
              >
                {pane.reroll.label}
              </button>
            )}
          </>
        )
      )}
      {pane.kind === 'swap' && <SwapDrawer slot={pv.slot} incoming={pane.incoming} bays={pane.bays} cursor={cursor} />}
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

function OverhaulCard({ card, stacked }: { readonly card: OverhaulCardView; readonly stacked: boolean }) {
  const iconSrc = REFIT_OVERHAUL_ICONS[card.id];
  const nextRank = card.nextRank && (
    <span className={cx('fs-rb-next', !stacked && 'fs-v8-rb-delta')}>
      <span>NEXT → </span>{card.nextRank}
    </span>
  );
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
        {stacked && nextRank}
      </span>
      {!stacked && titleEl}
      <span className="fs-v8-rb-main">
        <span className={cx('fs-v8-rb-icon', card.isCapstone && 'is-capstone')} aria-hidden="true">
          <img src={iconSrc} alt="" width={28} height={28} decoding="async" data-icon-id={card.id} />
        </span>
        <span className="fs-v8-rb-copy">
          {stacked && titleEl}
          <span className="fs-rb-card-sum">{card.summary}</span>
        </span>
      </span>
      {!stacked && nextRank}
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

function ModuleCard({ card, stacked }: { readonly card: ModuleCardView; readonly stacked: boolean }) {
  const replaces = card.replaces !== null && (
    <span className="fs-rb-card-replaces" data-testid={`refit-replaces-${card.id}`}>
      REPLACES {card.replaces.toUpperCase()}
    </span>
  );
  return (
    <>
      <span className="fs-rb-card-top">
        <span className={cx('fs-rb-badge', 'is-category', `cat-${card.category}`)}>{card.categoryBadge}</span>
      </span>
      {!stacked && <span className="fs-rb-card-title">{card.title}</span>}
      <span className={cx('fs-rb-card-body', stacked && 'is-row')}>
        <span className="fs-v8-rb-main">
          <span className={cx('fs-v8-rb-icon', `cat-${card.category}`)} aria-hidden="true">
            <img src={REFIT_MODULE_ICONS[card.id]} alt="" width={28} height={28} decoding="async" data-icon-id={card.id} />
          </span>
          <span className="fs-v8-rb-copy">
            {stacked && <span className="fs-rb-card-title">{card.title}</span>}
            <span className="fs-rb-card-sum">{card.summary}</span>
            {stacked && replaces}
          </span>
        </span>
        {!stacked && replaces}
        {card.pairingWarning && <span className="fs-rb-pair-warning">⚠ {card.pairingWarning}</span>}
        <StatRows stats={card.stats} />
      </span>
    </>
  );
}

function SwapDrawer(p: {
  readonly slot: 'p1' | 'p2';
  readonly incoming: ModuleCardView;
  readonly bays: readonly SwapBayView[];
  readonly cursor: PilotPaneCursor;
}) {
  const { slot, incoming, bays, cursor } = p;
  const focusedBay = cursor.index < bays.length ? bays[cursor.index] : undefined;
  const warning = [focusedBay?.clampWarning, focusedBay?.pairingWarning].filter(Boolean).join(' · ');
  return (
    <div className="fs-rb-swap" data-testid={`refit-swap-${slot}`}>
      <div className="fs-rb-swap-in">
        <span className="fs-v8-rb-swap-icon" aria-hidden="true">
          <img src={REFIT_MODULE_MINI_ICONS[incoming.id]} alt="" width={16} height={16} decoding="async" data-icon-id={incoming.id} />
        </span>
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
            onClick={(e) => cursor.activate(b.bay, e.nativeEvent)}
          >
            <span className="fs-rb-bay-head">
              {b.moduleId !== null && (
                <img
                  className="fs-v8-rb-bay-icon"
                  src={REFIT_MODULE_MINI_ICONS[b.moduleId]}
                  alt=""
                  width={16}
                  height={16}
                  decoding="async"
                  data-icon-id={b.moduleId}
                />
              )}
              <span className="fs-rb-bay-meta">
                <span className="fs-rb-bay-num">BAY {b.bay + 1}</span>
                <span className={cx('fs-rb-badge', 'is-category', b.moduleId !== null && `cat-${SYSTEM_MODULES[b.moduleId].category}`)}>
                  {b.categoryBadge}
                </span>
              </span>
            </span>
            <span className="fs-rb-bay-name">{b.title}</span>
            {b.stats[0] !== undefined && (
              <span className={cx('fs-rb-bay-loss', b.stats[0].sign > 0 ? 'is-gain' : 'is-loss')}>
                {b.stats[0].label} {b.stats[0].deltaText}
              </span>
            )}
            {b.clampWarning !== null && (
              <span className="fs-rb-bay-warn">⚠<span className="fs-rb-bay-detail"> {b.clampWarning}</span></span>
            )}
          </button>
        ))}
      </div>
      <div className={cx('fs-rb-swap-warn', warning && 'is-on')} data-testid={`refit-swap-warn-${slot}`} role="status">
        {warning || 'STATS SHOWN = CHANGE AFTER SWAP'}
      </div>
      <div className="fs-rb-swap-actions">
        <button
          type="button"
          {...cursor.getItemProps(SWAP_CANCEL_INDEX)}
          className={cx('fs-rb-swap-btn', 'is-cancel', cursorClass(slot, cursor, SWAP_CANCEL_INDEX))}
          data-action="swap_cancel"
          data-testid={`refit-swap-cancel-${slot}`}
          onClick={(e) => cursor.activate(SWAP_CANCEL_INDEX, e.nativeEvent)}
        >
          CANCEL
        </button>
        <button
          type="button"
          {...cursor.getItemProps(SWAP_SKIP_INDEX)}
          className={cx('fs-rb-swap-btn', 'is-skip', cursorClass(slot, cursor, SWAP_SKIP_INDEX))}
          data-action="swap_skip"
          data-testid={`refit-swap-skip-${slot}`}
          onClick={(e) => cursor.activate(SWAP_SKIP_INDEX, e.nativeEvent)}
        >
          SKIP MODULE
        </button>
      </div>
    </div>
  );
}
