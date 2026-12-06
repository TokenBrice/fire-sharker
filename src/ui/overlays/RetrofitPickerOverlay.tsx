// Fire Sharker v0.2 — Field Retrofit "Arcade Card Draft" (phase === 'RetrofitOffer' && offer.active).
//
// Solo:     single cursor (`useFocusNav`) over a 3-card hand + optional REROLL, with a current-build strip.
// Local 2P: two simultaneous LOGICAL cursors (`useDualCursorNav`) inside ONE focusable listbox, rendered as
//           side-by-side independent hands (1P crimson left · 2P gold right). Item i is P1's card i (its
//           layout rect also drives P2's identical hand); item 3 is each pilot's REROLL. No per-cursor DOM
//           focus, so zero focus fighting.
//
// Cards carry a category stripe (OFFENSE amber · DEFENSE cyan · UTILITY violet), a crisp SVG effect icon,
// a numeric effect line and human-readable Synergy chips (weapon / evolution names from STRINGS_EN).
// The deal-in is a purely visual CSS animation: inputs are never gated on it (held-button mask still applies).
//
// The sim snapshot is the source of truth: a pick is submitted exactly once per offer, and
// a locally cancelled-but-already-submitted pick is re-locked from `offer.confirmed`.
import { useEffect, useRef } from 'react';
import type { CoopInputBannerState, GameActions, HudSnapshot, PilotHudSnapshot, RetrofitOfferHudSnapshot } from '@app/hudStore';
import type { RetrofitCommandAction } from '@content/saveTypes';
import type { LoadoutTag, RetrofitId } from '@content/types';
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
import { notePointerMove } from '../nav/inputModality';
import { Badge, Icon, NavButton, PromptBar, cx, useClickOnConfirm, type IconName } from '../kit';
import {
  WEAPON_HUE,
  WEAPON_SHORT,
  describeRetrofitEffect,
  isPilotBenched,
  retrofitBenchedLabel,
  retrofitCategory,
  synergyLabel,
  type RetrofitCategory,
} from '../format';
import type { PilotStatus } from '@sim/state/world';

export interface RetrofitPickerOverlayProps {
  readonly snapshot: HudSnapshot;
  readonly actions: GameActions;
}

const CARD_COUNT = 3;
const REROLL_ROW = CARD_COUNT;
const PICKS: readonly RetrofitCommandAction[] = ['pick_0', 'pick_1', 'pick_2'];

const EFFECT_ICON: Readonly<Record<string, IconName>> = {
  armor_break: 'armorBreak',
  pickup_magnet: 'magnet',
  graze_overcharge: 'bolt',
  bomb_shrapnel: 'burst',
  graze_radar: 'radar',
  weapon_bonus: 'powerUp',
  swap_shockwave: 'shockwave',
  swap_quickdraw: 'swap',
  wingman_sync: 'wingman',
};

const CATEGORY_LABEL: Readonly<Record<RetrofitCategory, string>> = {
  offense: 'OFFENSE',
  defense: 'DEFENSE',
  utility: 'UTILITY',
};

/** Does the pilot's live build already satisfy a synergy tag? (chip highlight only) */
export function pilotHasTag(p: Pick<PilotHudSnapshot, 'activeWeaponId' | 'secondaryWeaponId' | 'activeEvolutionId'>, tag: LoadoutTag): boolean {
  if (tag === 'has_secondary') return p.secondaryWeaponId !== null;
  return tag === p.activeWeaponId || tag === p.secondaryWeaponId || tag === p.activeEvolutionId;
}

/** Human-readable synergy chip labels for a retrofit (empty for universal picks). */
export function retrofitSynergyLabels(id: RetrofitId): string[] {
  return RETROFITS[id].requires.map(synergyLabel);
}

function RetrofitCard(p: {
  readonly id: RetrofitId | undefined;
  readonly slot: PlayerSlot | 'solo';
  readonly chosen: boolean;
  readonly locked: boolean;
  readonly deal: number;
  readonly pilot?: PilotHudSnapshot;
}) {
  if (p.id === undefined) {
    return (
      <span className="fs-rf-card is-empty" style={{ ['--deal' as string]: p.deal }}>
        — NO OFFER —
      </span>
    );
  }
  const def = RETROFITS[p.id];
  const str = STRINGS_EN.retrofits[p.id];
  const cat = retrofitCategory(def.effect);
  return (
    <span
      className={cx('fs-rf-card', `cat-${cat}`, p.slot !== 'solo' && `is-${p.slot}`, p.chosen && 'is-chosen', p.locked && !p.chosen && 'is-dim')}
      data-retrofit={p.id}
      data-category={cat}
      style={{ ['--deal' as string]: p.deal }}
    >
      <span className="fs-rf-stripe">
        <span className="fs-rf-cat">{CATEGORY_LABEL[cat]}</span>
      </span>
      <span className="fs-rf-glyph" aria-hidden="true">
        <Icon name={EFFECT_ICON[def.effect.kind] ?? 'star'} size={26} />
      </span>
      <span className="fs-rf-name">{str.name.toUpperCase()}</span>
      <span className="fs-rf-effect">{describeRetrofitEffect(def.effect, def.behavior)}</span>
      <span className="fs-rf-desc">{str.desc}</span>
      {def.requires.length > 0 && (
        <span className="fs-rf-synergy" data-testid={`synergy-${p.id}`}>
          <span className="fs-rf-synergy-head">SYNERGY</span>
          {def.requires.map((tag) => (
            <span key={tag} className={cx('fs-chip-tag', p.pilot !== undefined && pilotHasTag(p.pilot, tag) && 'is-match')}>
              {synergyLabel(tag)}
            </span>
          ))}
        </span>
      )}
      {p.chosen && <span className="fs-rf-stamp">CONFIRMED</span>}
    </span>
  );
}

/** Current build: active weapon + level, evolution, secondary and retrofits already taken. */
function BuildStrip({ p, label }: { readonly p: PilotHudSnapshot; readonly label?: string }) {
  const isMax = p.weaponLevel >= p.maxWeaponLevel;
  return (
    <div className="fs-rf-build" data-testid={`retrofit-build-p${p.pilot + 1}`}>
      <span className="fs-readout-label">{label ?? 'CURRENT BUILD'}</span>
      <span className={cx('fs-run-weapon', `hue-${WEAPON_HUE[p.activeWeaponId]}`)}>{WEAPON_SHORT[p.activeWeaponId]}</span>
      <Badge tone={isMax ? 'amber' : 'cyan'}>{isMax ? 'MAX' : `LV ${p.weaponLevel}`}</Badge>
      {p.activeEvolutionId !== null && <Badge tone="emerald">{STRINGS_EN.evolutions[p.activeEvolutionId].name.toUpperCase()}</Badge>}
      {p.secondaryWeaponId !== null && <span className="fs-dim">2ND {WEAPON_SHORT[p.secondaryWeaponId]}</span>}
      {p.retrofits.length > 0 ? (
        <ul className="fs-retrofit-chips" aria-label="Retrofits taken">
          {p.retrofits.map((id, i) => (
            <li key={`${id}-${i}`}>{STRINGS_EN.retrofits[id].name.toUpperCase()}</li>
          ))}
        </ul>
      ) : (
        <span className="fs-dim">NO RETROFITS YET</span>
      )}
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
  const draftCurrent =
    offer.draftTotal > 1 ? Math.max(1, Math.min(offer.draftTotal, offer.draftTotal - offer.pendingDrafts + 1)) : 0;
  return (
    <header className="fs-rf-head">
      <div className="fs-rf-kicker-row">
        <span className="fs-kicker fs-rf-kicker" data-testid="retrofit-crate">
          FIELD RETROFIT · CRATE {retrofitCrateNumber(offer.pickIndex)}
        </span>
        {offer.draftTotal > 1 && (
          <Badge tone="cyan" testId="retrofit-draft-progress">
            DRAFT {draftCurrent}/{offer.draftTotal}
          </Badge>
        )}
      </div>
      <h2 className="fs-modal-title" id="rf-title">
        {offer.draftTotal > 1 ? `DRAFT ${draftCurrent} OF ${offer.draftTotal}` : 'DRAFT 1 OF 3'}
      </h2>
      <span className="fs-rf-legend" aria-hidden="true">
        <i className="cat-offense" /> OFFENSE <i className="cat-defense" /> DEFENSE <i className="cat-utility" /> UTILITY
      </span>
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
      <div className="fs-modal-card fs-deck-card is-wide fs-rf">
        <PickerHeader offer={offer} />
        <BuildStrip p={s.pilots[0]} />
        <div className="fs-rf-hand is-solo" role="group" aria-label="Retrofit options">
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
                <RetrofitCard id={id} slot="solo" chosen={chosen} locked={confirmed} deal={i} pilot={s.pilots[0]} />
              </NavButton>
            );
          })}
        </div>
        <footer className="fs-rf-foot">
          {rerolls > 0 && (
            <NavButton nav={nav.getItemProps(REROLL_ROW, { disabled: !canReroll })} disabled={!canReroll} className="fs-btn-ghost" testId="retrofit-reroll" onActivate={() => submit('reroll')}>
              <Icon name="restart" size={12} /> REROLL <Badge tone="amber">{rerolls} LEFT</Badge>
            </NavButton>
          )}
          {confirmed && <Badge tone="emerald">CONFIRMED · RESUMING SORTIE</Badge>}
          <PromptBar
            actions={[
              { intent: 'move', label: 'BROWSE' },
              { intent: 'confirm', label: 'DRAFT' },
            ]}
          />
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

  const pointer = (slot: PlayerSlot, index: number, e: { readonly clientX: number; readonly clientY: number }): void => {
    if (notePointerMove(e.clientX, e.clientY)) dispatch({ type: 'setIndex', player: slot, index });
  };
  const click = (slot: PlayerSlot, index: number): void =>
    dispatch({ type: 'batch', actions: [{ type: 'setIndex', player: slot, index }, { type: 'confirm', player: slot }] });

  const hand = (slot: PlayerSlot) => {
    const pilot = PILOT_OF[slot];
    const pilotHud = s.pilots[pilot];
    const c = state[slot];
    return (
      <section key={slot} className={cx('fs-rf-player', `is-${slot}`, benched[slot] && 'is-benched')} aria-label={slot === 'p1' ? 'Player 1 hand' : 'Player 2 hand'}>
        <ColumnHead slot={slot} state={state} offer={offer} status={pilotHud.status} />
        <BuildStrip p={pilotHud} label={slot === 'p1' ? '1P BUILD' : '2P BUILD'} />
        <div className="fs-rf-hand">
          {[0, 1, 2, REROLL_ROW].map((row) => {
            const isReroll = row === REROLL_ROW;
            const cursor = c.index === row && !c.sittingOut && !offer.confirmed[pilot];
            const id = offer.options[pilot][row];
            const chosen = offer.confirmed[pilot] && offer.chosen[pilot] !== null && offer.chosen[pilot] === id;
            // P1's cells own the shared item registration (ref / id / role=option) that drives BOTH cursors'
            // layout: the two hands are geometrically identical, so P1's rects are valid for P2 as well.
            const { onPointerMove: _ignored, ...itemProps } = dual.getItemProps(row);
            const label = isReroll ? 'Reroll' : `Slot ${row + 1}: P1 ${nameOf(offer.options[0][row])}, P2 ${nameOf(offer.options[1][row])}`;
            const shared = slot === 'p1' ? { ...itemProps, 'aria-label': label } : {};
            return (
              <div
                key={row}
                {...shared}
                className={cx('fs-rf-cell', `is-${slot}`, isReroll && 'is-reroll', cursor && 'has-cursor', benched[slot] && 'is-benched')}
                data-testid={isReroll ? `retrofit-reroll-${slot}` : `retrofit-${slot}-option-${row}`}
                data-cursor={cursor}
                onPointerMove={(e) => pointer(slot, row, e)}
                onClick={() => click(slot, row)}
              >
                {cursor && (
                  <span className="fs-cursor-tag" aria-hidden="true">
                    {slot === 'p1' ? '1P' : '2P'}
                  </span>
                )}
                {isReroll ? (
                  <span className={cx('fs-rf-reroll', offer.rerollsRemaining[pilot] <= 0 && 'is-dim')}>
                    <Icon name="restart" size={12} /> REROLL · {offer.rerollsRemaining[pilot]} LEFT
                  </span>
                ) : (
                  <RetrofitCard id={id} slot={slot} chosen={chosen} locked={offer.confirmed[pilot]} deal={row + (slot === 'p2' ? 1 : 0)} pilot={pilotHud} />
                )}
              </div>
            );
          })}
        </div>
        <footer className="fs-rf-hint fs-dim" data-testid={`retrofit-hint-${slot}`}>
          <Badge tone={slot}>{slot === 'p1' ? '1P' : '2P'}</Badge> {bindings[slot].hint}
        </footer>
      </section>
    );
  };

  return (
    <div className="fs-modal" role="dialog" aria-modal="true" aria-labelledby="rf-title" data-testid="retrofit-picker" data-mode="coop">
      <div className="fs-modal-card fs-deck-card is-wide fs-rf is-coop">
        <PickerHeader offer={offer} />
        <div className="fs-rf-dual" {...dual.getContainerProps()} aria-label="Retrofit draft: Player 1 and Player 2" data-testid="retrofit-dual">
          {hand('p1')}
          {hand('p2')}
        </div>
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
