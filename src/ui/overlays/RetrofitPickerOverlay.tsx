// Fire Sharker v0.1 — Field Retrofit 1-of-3 picker (phase === 'RetrofitOffer' && offer.active).
//
// Solo:     single cursor (`useFocusNav`) over 3 cards + optional REROLL.
// Local 2P: two simultaneous LOGICAL cursors (`useDualCursorNav`) inside ONE focusable
//           listbox — row i holds P1's card i (crimson column) and P2's card i (gold column),
//           row 3 is each pilot's REROLL. No per-cursor DOM focus, so zero focus fighting.
//
// The sim snapshot is the source of truth: a pick is submitted exactly once per offer, and
// a locally cancelled-but-already-submitted pick is re-locked from `offer.confirmed`.
import { useEffect, useRef } from 'react';
import type { CoopInputBannerState, GameActions, HudSnapshot, RetrofitOfferHudSnapshot } from '@app/hudStore';
import type { RetrofitCommandAction } from '@content/saveTypes';
import type { RetrofitId } from '@content/types';
import { RETROFITS } from '@content/retrofits';
import { STRINGS_EN } from '@content/strings.en';
import {
  KEYBOARD_PRIMARY,
  KEYBOARD_SECONDARY,
  gamepadSource,
  useDualCursorNav,
  useFocusNav,
  type DualCursorState,
  type NavInputSource,
  type PlayerSlot,
} from '../nav/useFocusNav';
import { Badge, NavButton, cx, useClickOnConfirm } from '../kit';
import { isPilotBenched, retrofitBenchedLabel } from '../format';
import type { PilotStatus } from '@sim/state/world';

export interface RetrofitPickerOverlayProps {
  readonly snapshot: HudSnapshot;
  readonly actions: GameActions;
}

const CARD_COUNT = 3;
const REROLL_ROW = CARD_COUNT;
const PICKS: readonly RetrofitCommandAction[] = ['pick_0', 'pick_1', 'pick_2'];

const EFFECT_GLYPH: Readonly<Record<string, string>> = {
  armor_break: '⛨',
  pickup_magnet: '◎',
  graze_overcharge: '⚡',
  bomb_shrapnel: '✸',
  graze_radar: '◌',
  weapon_bonus: '▲',
  swap_shockwave: '◈',
  swap_quickdraw: '⇄',
  wingman_sync: '⧉',
};

function RetrofitCard(p: {
  readonly id: RetrofitId | undefined;
  readonly slot: PlayerSlot | 'solo';
  readonly chosen: boolean;
  readonly locked: boolean;
}) {
  if (p.id === undefined) return <div className="fs-rf-card is-empty">— NO OFFER —</div>;
  const def = RETROFITS[p.id];
  const str = STRINGS_EN.retrofits[p.id];
  return (
    <div className={cx('fs-rf-card', p.slot !== 'solo' && `is-${p.slot}`, p.chosen && 'is-chosen', p.locked && !p.chosen && 'is-dim')} data-retrofit={p.id}>
      <span className="fs-rf-glyph" aria-hidden="true">
        {EFFECT_GLYPH[def.effect.kind] ?? '◆'}
      </span>
      <span className="fs-rf-body">
        <span className="fs-rf-name">{str.name.toUpperCase()}</span>
        <span className="fs-rf-desc">{str.desc}</span>
        {def.requires.length > 0 && <span className="fs-rf-req">SYNERGY · {def.requires.join(' · ').replace(/wpn_|evol_|has_/g, '').toUpperCase()}</span>}
      </span>
      {p.chosen && <span className="fs-rf-stamp">CONFIRMED</span>}
    </div>
  );
}

export function RetrofitPickerOverlay({ snapshot: s, actions }: RetrofitPickerOverlayProps) {
  return s.mode === 'coop' ? <CoopPicker snapshot={s} actions={actions} /> : <SoloPicker snapshot={s} actions={actions} />;
}

/**
 * 1-based crate number. `openRetrofitOffer` pre-increments `pickIndex` (0 → 1) before the
 * offer is shown, so the live value already IS the crate number.
 */
export function retrofitCrateNumber(pickIndex: number): number {
  return Math.max(1, pickIndex);
}

function PickerHeader({ offer }: { readonly offer: RetrofitOfferHudSnapshot }) {
  return (
    <header className="fs-rf-head">
      <span className="fs-rf-kicker" data-testid="retrofit-crate">
        FIELD RETROFIT · CRATE {retrofitCrateNumber(offer.pickIndex)}
      </span>
      <h2 className="fs-modal-title" id="rf-title">
        SELECT 1 OF 3
      </h2>
    </header>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Solo
// ─────────────────────────────────────────────────────────────────────────────

function SoloPicker({ snapshot: s, actions }: RetrofitPickerOverlayProps) {
  const offer = s.retrofitOffer;
  const options = offer.options[0];
  const confirmed = offer.confirmed[0];
  const rerolls = offer.rerollsRemaining[0];
  const canReroll = rerolls > 0 && !confirmed;
  const { containerRef, onConfirm } = useClickOnConfirm();
  const nav = useFocusNav({
    itemCount: CARD_COUNT + (rerolls > 0 ? 1 : 0),
    enabled: !confirmed,
    onConfirm,
    onFocusChange: () => actions.playUiCue('ui_nav'),
  });

  const submit = (action: RetrofitCommandAction): void => {
    if (confirmed) return;
    // `submitRetrofitAction` plays ui_confirm / ui_error itself.
    actions.submitRetrofitAction(0, action);
  };

  return (
    <div className="fs-modal" ref={containerRef} role="dialog" aria-modal="true" aria-labelledby="rf-title" data-testid="retrofit-picker" data-mode="solo">
      <div className="fs-modal-card is-wide">
        <PickerHeader offer={offer} />
        <div className="fs-rf-column is-solo" role="group" aria-label="Retrofit options">
          {PICKS.map((action, i) => {
            const id = options[i];
            const chosen = confirmed && offer.chosen[0] === id;
            return (
              <NavButton
                key={`${offer.pickIndex}-${i}-${id ?? 'none'}`}
                nav={nav.getItemProps(i, { disabled: id === undefined || confirmed })}
                disabled={id === undefined || confirmed}
                className="fs-rf-slot"
                testId={`retrofit-option-${i}`}
                onActivate={() => submit(action)}
              >
                <RetrofitCard id={id} slot="solo" chosen={chosen} locked={confirmed} />
              </NavButton>
            );
          })}
        </div>
        <footer className="fs-rf-foot">
          {rerolls > 0 && (
            <NavButton nav={nav.getItemProps(REROLL_ROW, { disabled: !canReroll })} disabled={!canReroll} className="fs-btn-wide" testId="retrofit-reroll" onActivate={() => submit('reroll')}>
              ↻ REROLL <Badge tone="amber">{rerolls} LEFT</Badge>
            </NavButton>
          )}
          {confirmed && <Badge tone="emerald">CONFIRMED · RESUMING SORTIE</Badge>}
        </footer>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Local 2P (dual virtual cursors)
// ─────────────────────────────────────────────────────────────────────────────

const PILOT_OF: Readonly<Record<PlayerSlot, 0 | 1>> = { p1: 0, p2: 1 };

export interface CoopNavBinding {
  readonly sources: readonly NavInputSource[];
  readonly hint: string;
}

function gamepadIndexOf(source: string): number | null {
  if (!source.startsWith('gamepad:')) return null;
  const n = Number(source.slice('gamepad:'.length));
  return Number.isInteger(n) && n >= 0 ? n : null;
}

function bindingFor(source: NavInputSource): CoopNavBinding {
  if (source.kind === 'gamepad') return { sources: [source], hint: `PAD ${source.index + 1} · D-PAD · A PICK · B BACK` };
  return source.layout === 'primary'
    ? { sources: [source], hint: 'ARROWS/WASD · Z/ENTER PICK · X BACK' }
    : { sources: [source], hint: 'IJKL · N PICK · M BACK' };
}

const toNavSource = (source: string): NavInputSource => {
  const pad = gamepadIndexOf(source);
  return pad === null ? KEYBOARD_PRIMARY : gamepadSource(pad);
};

/**
 * Per-pilot nav sources + footer hints, derived from the live 2P input assignment so each
 * pilot's cursor only listens to the device that pilot actually flies with (P1 never gets
 * `gamepad:0` when that pad belongs to P2). A missing P2 source (headless / not yet
 * assigned) falls back to the secondary keyboard layout, or the primary layout when P1 is
 * on a gamepad — never to a device already owned by P1.
 */
export function coopNavBindings(status: Pick<CoopInputBannerState, 'p1Source' | 'p2Source'>): Record<PlayerSlot, CoopNavBinding> {
  const p1 = toNavSource(status.p1Source);
  const p2 = status.p2Source !== null ? toNavSource(status.p2Source) : p1.kind === 'keyboard' ? KEYBOARD_SECONDARY : KEYBOARD_PRIMARY;
  return { p1: bindingFor(p1), p2: bindingFor(p2) };
}

/** First offered card index for `pilot`, or `null` when the pilot has no offer at all. */
function firstOfferedIndex(options: readonly (RetrofitId | undefined)[]): number | null {
  for (let i = 0; i < CARD_COUNT; i++) if (options[i] !== undefined) return i;
  return null;
}

function CoopPicker({ snapshot: s, actions }: RetrofitPickerOverlayProps) {
  const offer = s.retrofitOffer;
  const benched: Readonly<Record<PlayerSlot, boolean>> = {
    p1: isPilotBenched(s.pilots[0].status),
    p2: isPilotBenched(s.pilots[1].status),
  };

  const bindings = coopNavBindings(s.coopInputStatus);

  const dual = useDualCursorNav({
    itemCount: CARD_COUNT + 1,
    wrap: true,
    exclusive: false, // each pilot drafts from their own column
    p1Sources: bindings.p1.sources,
    p2Sources: bindings.p2.sources,
    p1SittingOut: benched.p1,
    p2SittingOut: benched.p2,
    rerollKey: offer.pickIndex,
  });
  const { state, dispatch } = dual;

  // Translate local confirmations → sim commands, once per (offer, pilot, choice).
  const sent = useRef<Record<PlayerSlot, string | null>>({ p1: null, p2: null });
  useEffect(() => {
    for (const slot of ['p1', 'p2'] as const) {
      const pilot = PILOT_OF[slot];
      const c = state[slot];
      if (!c.confirmed || c.choice === null) continue;
      if (c.autoConfirmed) {
        // Downed / benched pilot: lock a card on their behalf unless the sim already did.
        const key = `${offer.pickIndex}:auto`;
        if (offer.confirmed[pilot] || sent.current[slot] === key) continue;
        // Never auto-pick an empty "NO OFFER" slot: fall back to the first real card.
        const auto = offer.options[pilot][c.choice] !== undefined ? c.choice : firstOfferedIndex(offer.options[pilot]);
        if (auto === null) continue;
        sent.current[slot] = key;
        actions.submitRetrofitAction(pilot, PICKS[auto] ?? 'pick_0');
        continue;
      }
      if (c.choice === REROLL_ROW) {
        // REROLL row: fire once, then release the cursor so the pilot can pick from the new cards.
        if (offer.rerollsRemaining[pilot] > 0 && !offer.confirmed[pilot]) {
          actions.submitRetrofitAction(pilot, 'reroll'); // plays ui_confirm / ui_error itself
        } else {
          actions.playUiCue('ui_error');
        }
        dispatch({ type: 'cancel', player: slot });
        continue;
      }
      if (offer.confirmed[pilot]) continue; // sim already locked (or auto-confirmed) this pilot
      if (offer.options[pilot][c.choice] === undefined) {
        // Empty "— NO OFFER —" slot: refuse instead of hanging in SENDING….
        actions.playUiCue('ui_error');
        dispatch({ type: 'cancel', player: slot });
        continue;
      }
      const key = `${offer.pickIndex}:${c.choice}`;
      if (sent.current[slot] === key) continue;
      sent.current[slot] = key;
      const action = PICKS[c.choice];
      if (action) actions.submitRetrofitAction(pilot, action); // plays ui_confirm / ui_error itself
    }
  }, [state, offer, actions, dispatch]);

  // Both cursors start on the top card of each new offer (the reducer parks P2 at the last item).
  useEffect(() => {
    dispatch({ type: 'setIndex', player: 'p2', index: 0 });
  }, [state.generation, dispatch]);

  // Snapshot is authoritative: re-lock any pilot the sim reports as confirmed.
  useEffect(() => {
    for (const slot of ['p1', 'p2'] as const) {
      const pilot = PILOT_OF[slot];
      const chosenId = offer.chosen[pilot];
      if (!offer.confirmed[pilot] || state[slot].confirmed || state[slot].sittingOut) continue;
      const idx = chosenId === null ? -1 : offer.options[pilot].indexOf(chosenId);
      if (idx < 0) continue;
      dispatch({ type: 'batch', actions: [{ type: 'setIndex', player: slot, index: idx }, { type: 'confirm', player: slot }] });
    }
  }, [offer, state, dispatch]);

  const pointer = (slot: PlayerSlot, index: number): void => dispatch({ type: 'setIndex', player: slot, index });
  const click = (slot: PlayerSlot, index: number): void =>
    dispatch({ type: 'batch', actions: [{ type: 'setIndex', player: slot, index }, { type: 'confirm', player: slot }] });

  return (
    <div className="fs-modal" role="dialog" aria-modal="true" aria-labelledby="rf-title" data-testid="retrofit-picker" data-mode="coop">
      <div className="fs-modal-card is-wide">
        <PickerHeader offer={offer} />
        <div className="fs-rf-cols-head" aria-hidden="true">
          <ColumnHead slot="p1" state={state} offer={offer} status={s.pilots[0].status} />
          <ColumnHead slot="p2" state={state} offer={offer} status={s.pilots[1].status} />
        </div>
        <div className="fs-rf-dual" {...dual.getContainerProps()} aria-label="Retrofit draft: Player 1 and Player 2" data-testid="retrofit-dual">
          {[0, 1, 2, REROLL_ROW].map((row) => {
            const { onPointerEnter: _ignored, ...rowProps } = dual.getItemProps(row);
            const isReroll = row === REROLL_ROW;
            const label = isReroll
              ? 'Reroll'
              : `Slot ${row + 1}: P1 ${nameOf(offer.options[0][row])}, P2 ${nameOf(offer.options[1][row])}`;
            return (
              <div key={row} {...rowProps} aria-label={label} className={cx('fs-rf-row', isReroll && 'is-reroll')}>
                {(['p1', 'p2'] as const).map((slot) => {
                  const pilot = PILOT_OF[slot];
                  const c = state[slot];
                  const cursor = c.index === row && !c.sittingOut && !offer.confirmed[pilot];
                  const id = offer.options[pilot][row];
                  const chosen = offer.confirmed[pilot] && offer.chosen[pilot] !== null && offer.chosen[pilot] === id;
                  return (
                    <div
                      key={slot}
                      className={cx('fs-rf-cell', `is-${slot}`, cursor && 'has-cursor', benched[slot] && 'is-benched')}
                      data-testid={isReroll ? `retrofit-reroll-${slot}` : `retrofit-${slot}-option-${row}`}
                      data-cursor={cursor}
                      onPointerEnter={() => pointer(slot, row)}
                      onClick={() => click(slot, row)}
                    >
                      {cursor && (
                        <span className="fs-cursor-tag" aria-hidden="true">
                          {slot === 'p1' ? '1P ▶' : '◀ 2P'}
                        </span>
                      )}
                      {isReroll ? (
                        <span className={cx('fs-rf-reroll', offer.rerollsRemaining[pilot] <= 0 && 'is-dim')}>
                          ↻ REROLL · {offer.rerollsRemaining[pilot]} LEFT
                        </span>
                      ) : (
                        <RetrofitCard id={id} slot={slot} chosen={chosen} locked={offer.confirmed[pilot]} />
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
        <footer className="fs-rf-foot fs-dim">
          <span data-testid="retrofit-hint-p1">
            <Badge tone="p1">1P</Badge> {bindings.p1.hint}
          </span>
          <span data-testid="retrofit-hint-p2">
            <Badge tone="p2">2P</Badge> {bindings.p2.hint}
          </span>
        </footer>
      </div>
    </div>
  );
}

const nameOf = (id: RetrofitId | undefined): string => (id === undefined ? 'none' : STRINGS_EN.retrofits[id].name);

function ColumnHead(p: {
  readonly slot: PlayerSlot;
  readonly state: DualCursorState;
  readonly offer: RetrofitOfferHudSnapshot;
  readonly status: PilotStatus;
}) {
  const pilot = PILOT_OF[p.slot];
  const locked = p.offer.confirmed[pilot];
  const benchedLabel = retrofitBenchedLabel(p.status);
  return (
    <div className={cx('fs-rf-col-head', `is-${p.slot}`)} data-testid={`retrofit-status-${p.slot}`}>
      <span className="fs-pilot-tag">{p.slot === 'p1' ? '1P' : '2P'}</span>
      {benchedLabel !== null ? (
        <Badge tone="off">{benchedLabel}</Badge>
      ) : locked ? (
        <Badge tone="emerald">CONFIRMED</Badge>
      ) : p.state[p.slot].confirmed ? (
        <Badge tone="amber">SENDING…</Badge>
      ) : (
        <Badge tone="neutral">CHOOSING</Badge>
      )}
    </div>
  );
}
