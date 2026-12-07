// Fire Sharker v0.4 — Sponsor-Crested Hades Boon / Weapon Hammer / Duo Synergy Picker
// (phase === 'RetrofitOffer' && (draftOffer.active || retrofitOffer.active)).
//
// Primary path: reads `snapshot.draftOffer` and dispatches via `actions.submitDraftPick(pilot, action)`.
// Safe fallback: if `draftOffer.active` is false and `retrofitOffer.active` is true, renders legacy
// Retrofit cards dispatching `actions.submitRetrofitAction(pilot, action)`.
//
// 2P Dual-Pane 1280×720 Compact Budget (<= 572 px height):
//   - Single Shared Reroll control lives in `.fs-rf-foot` (removed from both pilot columns).
//   - 2P `.fs-rf-build` collapses to a 1-line Sponsor-count summary (<= 26 px).
//   - 2P cards stay compact (<= 104 px each) so 3 cards + header + footer fit with zero overflow.
import { useEffect, useRef } from 'react';
import type {
  CoopInputBannerState,
  DraftOfferHudSnapshot,
  GameActions,
  HudSnapshot,
  PilotHudSnapshot,
  RetrofitOfferHudSnapshot,
} from '@app/hudStore';
import type { PilotLoadoutV3, RetrofitCommandAction } from '@content/saveTypes';
import type { BoonId, BoonRarity, DraftKind, DraftOption, HammerId, LoadoutTag, RetrofitId, SponsorId } from '@content/types';
import { BOONS, HAMMERS, SPONSORS, SPONSOR_ORDER } from '@content/boons';
import { RETROFITS } from '@content/retrofits';
import { STRINGS_EN } from '@content/strings.en';
import {
  KEYBOARD_PRIMARY,
  KEYBOARD_SECONDARY,
  NO_INPUT,
  accessibleCursorOwner,
  gamepadSource,
  useDualCursorNav,
  useFocusNav,
  useModalFocusTrap,
  type DualCursorState,
  type NavInputSource,
  type PlayerSlot,
} from '../nav/useFocusNav';
import { notePointerMove } from '../nav/inputModality';
import { Badge, Icon, NavButton, PromptBar, cx, useClickOnConfirm, type IconName, type Tone } from '../kit';
import {
  SPONSOR_TONE,
  WEAPON_HUE,
  WEAPON_SHORT,
  describeRetrofitEffect,
  inactiveWeaponId,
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

const SPONSOR_ICON: Readonly<Record<SponsorId, IconName>> = {
  inferno: 'flame',
  volt: 'bolt',
  ballistics: 'armorBreak',
  swarm: 'wingman',
  aegis: 'shield',
};

const RARITY_LABEL: Readonly<Record<BoonRarity, string>> = {
  common: 'COMMON',
  rare: 'RARE',
  heroic: 'HEROIC',
  duo: 'DUO',
};

const RARITY_TONE: Readonly<Record<BoonRarity, Tone>> = {
  common: 'neutral',
  rare: 'cyan',
  heroic: 'amber',
  duo: 'amber',
};

const CATEGORY_LABEL: Readonly<Record<RetrofitCategory, string>> = {
  offense: 'OFFENSE',
  defense: 'DEFENSE',
  utility: 'UTILITY',
};

/** Unified offer view over canonical `draftOffer` (preferred) or legacy `retrofitOffer` (safe fallback). */
interface NormalizedOffer {
  readonly isV4: boolean;
  readonly draftKind: DraftKind;
  readonly isBossDraft: boolean;
  readonly pickIndex: number;
  readonly draftCurrent: number;
  readonly draftTotal: number;
  readonly sharedRerolls: number;
  readonly legacyRerolls: readonly [number, number];
  readonly confirmed: readonly [boolean, boolean];
  readonly options: readonly [readonly (DraftOption | RetrofitId)[], readonly (DraftOption | RetrofitId)[]];
  readonly chosen: readonly [DraftOption | RetrofitId | null, DraftOption | RetrofitId | null];
}

function normalizeOffer(draft: DraftOfferHudSnapshot, legacy: RetrofitOfferHudSnapshot): NormalizedOffer {
  if (draft.active) {
    const draftTotal = Math.max(1, draft.draftTotal);
    const draftCurrent =
      draftTotal > 1 ? Math.max(1, Math.min(draftTotal, draftTotal - draft.pendingQueue.length)) : 1;
    return {
      isV4: true,
      draftKind: draft.draftKind,
      isBossDraft: draft.isBossDraft === true,
      pickIndex: draft.pickIndex,
      draftCurrent,
      draftTotal,
      sharedRerolls: draft.sharedRerollsRemaining,
      legacyRerolls: [draft.sharedRerollsRemaining, draft.sharedRerollsRemaining],
      confirmed: draft.confirmed,
      options: draft.options,
      chosen: draft.chosen,
    };
  }
  const draftTotal = Math.max(1, legacy.draftTotal);
  const draftCurrent =
    draftTotal > 1 ? Math.max(1, Math.min(draftTotal, draftTotal - legacy.pendingDrafts + 1)) : 1;
  return {
    isV4: false,
    draftKind: 'boon',
    isBossDraft: false,
    pickIndex: legacy.pickIndex,
    draftCurrent,
    draftTotal,
    sharedRerolls: Math.max(legacy.rerollsRemaining[0], legacy.rerollsRemaining[1]),
    legacyRerolls: legacy.rerollsRemaining,
    confirmed: legacy.confirmed,
    options: legacy.options,
    chosen: legacy.chosen,
  };
}

function isDraftOption(item: DraftOption | RetrofitId | null | undefined): item is DraftOption {
  return typeof item === 'object' && item !== null && 'kind' in item;
}

function optionKey(item: DraftOption | RetrofitId | null | undefined): string {
  if (item === null || item === undefined) return 'none';
  return isDraftOption(item) ? `${item.kind}:${item.id}` : item;
}

function optionName(item: DraftOption | RetrofitId | undefined): string {
  if (item === undefined) return 'none';
  if (isDraftOption(item)) {
    if (item.kind === 'boon') return BOONS[item.id as BoonId]?.name ?? item.id;
    return HAMMERS[item.id as HammerId]?.name ?? item.id;
  }
  return STRINGS_EN.retrofits[item]?.name ?? item;
}

/** Does the pilot's live build already satisfy a legacy synergy tag? */
export function pilotHasTag(p: Pick<PilotHudSnapshot, 'activeWeaponId' | 'secondaryWeaponId' | 'activeEvolutionId'>, tag: LoadoutTag): boolean {
  if (tag === 'has_secondary') return p.secondaryWeaponId !== null;
  return tag === p.activeWeaponId || tag === p.secondaryWeaponId || tag === p.activeEvolutionId;
}

/** Human-readable synergy chip labels for a legacy retrofit. */
export function retrofitSynergyLabels(id: RetrofitId): string[] {
  return RETROFITS[id].requires.map(synergyLabel);
}

/** 1-based crate/draft number. */
export function retrofitCrateNumber(pickIndex: number): number {
  return Math.max(1, pickIndex);
}

// ─────────────────────────────────────────────────────────────────────────────
// Cards (v0.4 Hammer / Boon / Duo + safe legacy Retrofit fallback)
// ─────────────────────────────────────────────────────────────────────────────

function DraftOptionCard(p: {
  readonly option: DraftOption;
  readonly slot: PlayerSlot | 'solo';
  readonly chosen: boolean;
  readonly locked: boolean;
  readonly isBossDraft: boolean;
  readonly deal: number;
  readonly pilot?: PilotHudSnapshot;
  readonly compact?: boolean;
}) {
  const { option } = p;
  if (option.kind === 'hammer_1' || option.kind === 'hammer_2') {
    const hammer = HAMMERS[option.id as HammerId];
    const weaponId = option.weaponId ?? hammer?.weaponId ?? p.pilot?.activeWeaponId ?? 'wpn_spread';
    const tierLabel = option.kind === 'hammer_1' ? 'WEAPON HAMMER #1' : 'WEAPON HAMMER #2';
    return (
      <span
        className={cx(
          'fs-rf-card fs-draft-card is-hammer',
          p.isBossDraft && 'is-boss-draft',
          p.slot !== 'solo' && `is-${p.slot}`,
          p.chosen && 'is-chosen',
          p.locked && !p.chosen && 'is-dim',
          p.compact === true && 'is-compact',
        )}
        data-draft-kind={option.kind}
        data-hammer={option.id}
        data-weapon={weaponId}
        style={{ ['--deal' as string]: p.deal }}
      >
        <span className="fs-rf-stripe is-hammer">
          <span className="fs-rf-cat">
            <Icon name="hammer" size={12} /> {tierLabel}
          </span>
          <span className={cx('fs-draft-wpntag', `hue-${WEAPON_HUE[weaponId]}`)}>{WEAPON_SHORT[weaponId]}</span>
        </span>
        <span className="fs-rf-glyph is-hammer" aria-hidden="true">
          <Icon name="hammer" size={p.compact ? 18 : 24} />
        </span>
        <span className="fs-rf-name">{(hammer?.name ?? option.id).toUpperCase()}</span>
        <span className="fs-draft-desc">{hammer?.description ?? ''}</span>
        {p.chosen && <span className="fs-rf-stamp">CONFIRMED</span>}
      </span>
    );
  }

  const boon = BOONS[option.id as BoonId];
  const sponsorId: SponsorId = option.sponsorId ?? boon?.sponsorId ?? 'inferno';
  const sponsor = SPONSORS[sponsorId];
  const isDuo = boon?.isDuo === true || option.rarity === 'duo';
  const duoPair = boon?.duoSponsors ?? null;
  const targetRank = Math.max(1, option.nextRank);
  const owned = p.pilot?.boons.find((b) => b.boonId === option.id);
  const prevRank = p.chosen
    ? targetRank - 1
    : owned !== undefined && owned.rank > 0 && owned.rank < targetRank
      ? owned.rank
      : targetRank - 1;
  const rankBadge = isDuo
    ? 'DUO SYNERGY'
    : prevRank <= 0
      ? 'NEW · RANK 1'
      : `RANK ${prevRank} → ${targetRank}`;

  const crestText =
    isDuo && duoPair !== null
      ? `${SPONSORS[duoPair[0]].name} × ${SPONSORS[duoPair[1]].name}`
      : sponsor.name;

  return (
    <span
      className={cx(
        'fs-rf-card fs-draft-card is-boon',
        `sponsor-${sponsorId}`,
        `rarity-${option.rarity}`,
        isDuo && 'is-duo',
        p.isBossDraft && 'is-boss-draft',
        p.slot !== 'solo' && `is-${p.slot}`,
        p.chosen && 'is-chosen',
        p.locked && !p.chosen && 'is-dim',
        p.compact === true && 'is-compact',
      )}
      data-draft-kind="boon"
      data-boon={option.id}
      data-sponsor={sponsorId}
      data-rarity={option.rarity}
      style={{ ['--deal' as string]: p.deal }}
    >
      <span className="fs-rf-stripe">
        <span className="fs-rf-cat">
          <Icon name={isDuo ? 'duo' : SPONSOR_ICON[sponsorId]} size={11} /> {crestText}
        </span>
        <span className="fs-draft-rarity">{RARITY_LABEL[option.rarity]}</span>
      </span>
      <span className="fs-rf-glyph" aria-hidden="true">
        <Icon name={isDuo ? 'duo' : SPONSOR_ICON[sponsorId]} size={p.compact ? 18 : 24} />
      </span>
      <span className="fs-draft-title-row">
        <span className="fs-rf-name">{(boon?.name ?? option.id).toUpperCase()}</span>
        <Badge tone={RARITY_TONE[option.rarity]} className="fs-draft-rank">
          {rankBadge}
        </Badge>
      </span>
      <span className="fs-draft-desc">{boon?.description ?? ''}</span>
      {p.chosen && <span className="fs-rf-stamp">CONFIRMED</span>}
    </span>
  );
}

function LegacyRetrofitCard(p: {
  readonly id: RetrofitId;
  readonly slot: PlayerSlot | 'solo';
  readonly chosen: boolean;
  readonly locked: boolean;
  readonly deal: number;
  readonly pilot?: PilotHudSnapshot;
}) {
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
        <Icon name={EFFECT_ICON[def.effect.kind] ?? 'star'} size={24} />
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

function OfferCard(p: {
  readonly item: DraftOption | RetrofitId | undefined;
  readonly slot: PlayerSlot | 'solo';
  readonly chosen: boolean;
  readonly locked: boolean;
  readonly isBossDraft: boolean;
  readonly deal: number;
  readonly pilot?: PilotHudSnapshot;
  readonly compact?: boolean;
}) {
  if (p.item === undefined) {
    return (
      <span className="fs-rf-card is-empty" style={{ ['--deal' as string]: p.deal }}>
        — NO OFFER —
      </span>
    );
  }
  if (isDraftOption(p.item)) {
    return (
      <DraftOptionCard
        option={p.item}
        slot={p.slot}
        chosen={p.chosen}
        locked={p.locked}
        isBossDraft={p.isBossDraft}
        deal={p.deal}
        {...(p.pilot !== undefined ? { pilot: p.pilot } : {})}
        {...(p.compact !== undefined ? { compact: p.compact } : {})}
      />
    );
  }
  return (
    <LegacyRetrofitCard
      id={p.item}
      slot={p.slot}
      chosen={p.chosen}
      locked={p.locked}
      deal={p.deal}
      {...(p.pilot !== undefined ? { pilot: p.pilot } : {})}
    />
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Build summary strip (solo full vs 2P ultra-compact 1-line <= 26 px)
// ─────────────────────────────────────────────────────────────────────────────

function BuildStrip({
  p,
  savedLoadout,
  label,
  compact = false,
}: {
  readonly p: PilotHudSnapshot;
  readonly savedLoadout?: Pick<PilotLoadoutV3, 'primaryWeaponId' | 'secondaryWeaponId'>;
  readonly label?: string;
  readonly compact?: boolean;
}) {
  const isMax = p.weaponLevel >= p.maxWeaponLevel;
  const activeSponsors = SPONSOR_ORDER.filter((sp) => (p.build.sponsorCounts[sp] ?? 0) > 0);
  const hammerCount = p.build.hammers.length;
  const holstered = inactiveWeaponId(p, savedLoadout);

  if (compact) {
    return (
      <div className="fs-rf-build is-compact" data-testid={`retrofit-build-p${p.pilot + 1}`}>
        <span className={cx('fs-run-weapon', `hue-${WEAPON_HUE[p.activeWeaponId]}`)}>{WEAPON_SHORT[p.activeWeaponId]}</span>
        <Badge tone={isMax ? 'amber' : 'cyan'}>{isMax ? 'MAX' : `LV ${p.weaponLevel}`}</Badge>
        {holstered !== null && <span className="fs-dim">2ND {WEAPON_SHORT[holstered]}</span>}
        {hammerCount > 0 && <Badge tone="amber">HAM {hammerCount}</Badge>}
        {activeSponsors.length > 0 ? (
          activeSponsors.map((sp) => (
            <Badge key={sp} tone={SPONSOR_TONE[sp]} className={`sponsor-pill-${sp}`}>
              {SPONSORS[sp].shortName} {p.build.sponsorCounts[sp]}
            </Badge>
          ))
        ) : (
          <span className="fs-dim">NO BOONS</span>
        )}
      </div>
    );
  }

  return (
    <div className="fs-rf-build" data-testid={`retrofit-build-p${p.pilot + 1}`}>
      <span className="fs-readout-label">{label ?? 'CURRENT BUILD'}</span>
      <span className={cx('fs-run-weapon', `hue-${WEAPON_HUE[p.activeWeaponId]}`)}>{WEAPON_SHORT[p.activeWeaponId]}</span>
      <Badge tone={isMax ? 'amber' : 'cyan'}>{isMax ? 'MAX' : `LV ${p.weaponLevel}`}</Badge>
      {p.build.hammers.map((h) => (
        <Badge key={h.hammerId} tone="amber">
          <Icon name="hammer" size={10} /> {(HAMMERS[h.hammerId]?.name ?? h.hammerId).toUpperCase()}
        </Badge>
      ))}
      {holstered !== null && <span className="fs-dim">2ND {WEAPON_SHORT[holstered]}</span>}
      {activeSponsors.length > 0 ? (
        <span className="fs-rf-sponsor-counts">
          {activeSponsors.map((sp) => (
            <Badge key={sp} tone={SPONSOR_TONE[sp]} className={`sponsor-pill-${sp}`}>
              {SPONSORS[sp].shortName} {p.build.sponsorCounts[sp]}
            </Badge>
          ))}
        </span>
      ) : p.retrofits.length > 0 ? (
        <ul className="fs-retrofit-chips" aria-label="Retrofits taken">
          {p.retrofits.map((id, i) => (
            <li key={`${id}-${i}`}>{STRINGS_EN.retrofits[id].name.toUpperCase()}</li>
          ))}
        </ul>
      ) : (
        <span className="fs-dim">NO BOONS YET</span>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Header
// ─────────────────────────────────────────────────────────────────────────────

function PickerHeader({ offer }: { readonly offer: NormalizedOffer }) {
  const isHammer = offer.isV4 && (offer.draftKind === 'hammer_1' || offer.draftKind === 'hammer_2');
  const kicker = !offer.isV4
    ? `FIELD RETROFIT · CRATE ${retrofitCrateNumber(offer.pickIndex)}`
    : offer.draftKind === 'hammer_1'
      ? 'WEAPON HAMMER #1 · GEOMETRY TRANSFORM'
      : offer.draftKind === 'hammer_2'
        ? 'WEAPON HAMMER #2 · APEX MUTATOR'
        : `SPONSOR BOON DRAFT · CRATE ${retrofitCrateNumber(offer.pickIndex)}`;

  const title = !offer.isV4
    ? offer.draftTotal > 1
      ? `DRAFT ${offer.draftCurrent} OF ${offer.draftTotal}`
      : 'DRAFT 1 OF 3'
    : isHammer
      ? offer.draftKind === 'hammer_1'
        ? 'FORGE WEAPON HAMMER #1'
        : 'FORGE WEAPON HAMMER #2'
      : offer.isBossDraft
        ? 'BOSS SPONSOR BOON'
        : 'SELECT 1 OF 3 BOONS';

  return (
    <header className={cx('fs-rf-head', isHammer && 'is-hammer', offer.isBossDraft && 'is-boss-draft')}>
      <div className="fs-rf-kicker-row">
        <span className="fs-kicker fs-rf-kicker" data-testid="retrofit-crate">
          {isHammer && <Icon name="hammer" size={12} />}
          {kicker}
        </span>
        {offer.isBossDraft && (
          <Badge tone="amber" testId="boss-draft-badge">
            <Icon name="star" size={10} /> BOSS REWARD
          </Badge>
        )}
        {offer.draftTotal > 1 && (
          <Badge tone="cyan" testId="retrofit-draft-progress">
            DRAFT {offer.draftCurrent}/{offer.draftTotal}
          </Badge>
        )}
      </div>
      <h2 className="fs-modal-title" id="rf-title">
        {title}
      </h2>
    </header>
  );
}

export function RetrofitPickerOverlay({ snapshot: s, actions }: RetrofitPickerOverlayProps) {
  const offer = normalizeOffer(s.draftOffer, s.retrofitOffer);
  const dispatchPick = (pilot: 0 | 1, action: RetrofitCommandAction): void => {
    if (offer.isV4) actions.submitDraftPick(pilot, action);
    else actions.submitRetrofitAction(pilot, action);
  };
  return s.mode === 'coop' ? (
    <CoopPicker snapshot={s} actions={actions} offer={offer} dispatchPick={dispatchPick} />
  ) : (
    <SoloPicker snapshot={s} actions={actions} offer={offer} dispatchPick={dispatchPick} />
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Solo
// ─────────────────────────────────────────────────────────────────────────────

function SoloPicker({
  snapshot: s,
  actions,
  offer,
  dispatchPick,
}: RetrofitPickerOverlayProps & {
  readonly offer: NormalizedOffer;
  readonly dispatchPick: (pilot: 0 | 1, action: RetrofitCommandAction) => void;
}) {
  const options = offer.options[0];
  const confirmed = offer.confirmed[0];
  const rerolls = offer.isV4 ? offer.sharedRerolls : offer.legacyRerolls[0];
  const canReroll = rerolls > 0 && !confirmed;
  const { containerRef, onConfirm } = useClickOnConfirm();
  useModalFocusTrap(containerRef, true);
  const nav = useFocusNav({
    itemCount: CARD_COUNT + (rerolls > 0 ? 1 : 0),
    enabled: !confirmed,
    onConfirm,
    onFocusChange: () => actions.playUiCue('ui_nav'),
  });

  const submit = (action: RetrofitCommandAction): void => {
    if (confirmed) return;
    dispatchPick(0, action);
  };

  return (
    <div
      className="fs-modal"
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="rf-title"
      data-testid="retrofit-picker"
      data-mode="solo"
      data-draft-kind={offer.draftKind}
      data-boss-draft={offer.isBossDraft ? 'true' : 'false'}
    >
      <div className={cx('fs-modal-card fs-deck-card is-wide fs-rf', offer.isBossDraft && 'is-boss-draft')}>
        <PickerHeader offer={offer} />
        <BuildStrip p={s.pilots[0]} savedLoadout={s.saveV3.p1Loadout} />
        <div className="fs-rf-hand is-solo" role="group" aria-label="Draft options">
          {PICKS.map((action, i) => {
            const item = options[i];
            const chosen = confirmed && offer.chosen[0] !== null && optionKey(offer.chosen[0]) === optionKey(item);
            return (
              <NavButton
                key={`${offer.pickIndex}-${i}-${optionKey(item)}`}
                nav={nav.getItemProps(i, { disabled: item === undefined || confirmed })}
                disabled={item === undefined || confirmed}
                className="fs-rf-slot"
                testId={`retrofit-option-${i}`}
                onActivate={() => submit(action)}
              >
                <OfferCard
                  item={item}
                  slot="solo"
                  chosen={chosen}
                  locked={confirmed}
                  isBossDraft={offer.isBossDraft}
                  deal={i}
                  pilot={s.pilots[0]}
                />
              </NavButton>
            );
          })}
        </div>
        <footer className="fs-rf-foot">
          {rerolls > 0 && (
            <NavButton
              nav={nav.getItemProps(REROLL_ROW, { disabled: !canReroll })}
              disabled={!canReroll}
              className="fs-btn-ghost"
              testId="retrofit-reroll"
              onActivate={() => submit('reroll')}
            >
              <Icon name="restart" size={12} /> REROLL <Badge tone="amber" testId="shared-rerolls">SHARED REROLLS: {rerolls}</Badge>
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
// Local 2P (dual virtual cursors, compact <= 572 px height with shared footer reroll)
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
  if (source.kind === 'none') return { sources: [NO_INPUT], hint: 'INPUT DISCONNECTED · RECONNECT PAD' };
  if (source.kind === 'gamepad') return { sources: [source], hint: `PAD ${source.index + 1} · D-PAD · A PICK · B BACK` };
  return source.layout === 'primary'
    ? { sources: [source], hint: 'ARROWS/WASD · Z/ENTER PICK · X BACK' }
    : { sources: [source], hint: 'IJKL · N PICK · M BACK' };
}

const toNavSource = (source: string): NavInputSource => {
  if (source === 'keyboard') return KEYBOARD_PRIMARY;
  const pad = gamepadIndexOf(source);
  return pad !== null ? gamepadSource(pad) : NO_INPUT;
};

export function coopNavBindings(status: Pick<CoopInputBannerState, 'p1Source' | 'p2Source'>): Record<PlayerSlot, CoopNavBinding> {
  const p1 = toNavSource(status.p1Source);
  const p2 =
    status.p2Source !== null
      ? toNavSource(status.p2Source)
      : p1.kind === 'keyboard'
        ? KEYBOARD_SECONDARY
        : p1.kind === 'gamepad'
          ? KEYBOARD_PRIMARY
          : NO_INPUT;
  return { p1: bindingFor(p1), p2: bindingFor(p2) };
}

function firstOfferedIndex(options: readonly (DraftOption | RetrofitId | undefined)[]): number | null {
  for (let i = 0; i < CARD_COUNT; i++) if (options[i] !== undefined) return i;
  return null;
}

function CoopPicker({
  snapshot: s,
  actions,
  offer,
  dispatchPick,
}: RetrofitPickerOverlayProps & {
  readonly offer: NormalizedOffer;
  readonly dispatchPick: (pilot: 0 | 1, action: RetrofitCommandAction) => void;
}) {
  const benched: Readonly<Record<PlayerSlot, boolean>> = {
    p1: isPilotBenched(s.pilots[0].status),
    p2: isPilotBenched(s.pilots[1].status),
  };

  const modalRef = useRef<HTMLDivElement | null>(null);
  useModalFocusTrap(modalRef, true);
  const bindings = coopNavBindings(s.coopInputStatus);
  const rerollRowDisabled = offer.sharedRerolls <= 0 && offer.legacyRerolls[0] <= 0 && offer.legacyRerolls[1] <= 0;

  const dual = useDualCursorNav({
    itemCount: CARD_COUNT + 1,
    disabled: [false, false, false, rerollRowDisabled],
    wrap: true,
    exclusive: false,
    orientation: 'vertical',
    p1Sources: bindings.p1.sources,
    p2Sources: bindings.p2.sources,
    p1SittingOut: benched.p1,
    p2SittingOut: benched.p2,
    rerollKey: `${offer.pickIndex}-${offer.draftKind}`,
  });
  const { state, dispatch } = dual;

  const rerollsFor = (pilot: 0 | 1): number => (offer.isV4 ? offer.sharedRerolls : offer.legacyRerolls[pilot]);

  const sent = useRef<Record<PlayerSlot, string | null>>({ p1: null, p2: null });
  useEffect(() => {
    for (const slot of ['p1', 'p2'] as const) {
      const pilot = PILOT_OF[slot];
      const c = state[slot];
      if (!c.confirmed || c.choice === null) continue;
      if (c.autoConfirmed) {
        const key = `${offer.pickIndex}:auto`;
        if (offer.confirmed[pilot] || sent.current[slot] === key) continue;
        const auto = firstOfferedIndex(offer.options[pilot]);
        if (auto === null) continue;
        sent.current[slot] = key;
        dispatchPick(pilot, PICKS[auto] ?? 'pick_0');
        continue;
      }
      if (c.choice === REROLL_ROW) {
        if (rerollsFor(pilot) > 0 && !offer.confirmed[pilot]) {
          dispatchPick(pilot, 'reroll');
        } else {
          actions.playUiCue('ui_error');
        }
        dispatch({ type: 'cancel', player: slot });
        continue;
      }
      if (offer.confirmed[pilot]) continue;
      if (offer.options[pilot][c.choice] === undefined) {
        actions.playUiCue('ui_error');
        dispatch({ type: 'cancel', player: slot });
        continue;
      }
      const key = `${offer.pickIndex}:${c.choice}`;
      if (sent.current[slot] === key) continue;
      sent.current[slot] = key;
      const action = PICKS[c.choice];
      if (action) dispatchPick(pilot, action);
    }
  }, [state, offer, actions, dispatch, dispatchPick]);

  useEffect(() => {
    dispatch({ type: 'setIndex', player: 'p2', index: 0 });
  }, [state.generation, dispatch]);

  useEffect(() => {
    for (const slot of ['p1', 'p2'] as const) {
      const pilot = PILOT_OF[slot];
      const chosenItem = offer.chosen[pilot];
      if (!offer.confirmed[pilot] || state[slot].confirmed || state[slot].sittingOut) continue;
      const chosenKey = optionKey(chosenItem);
      const idx = chosenItem === null ? -1 : offer.options[pilot].findIndex((o) => optionKey(o) === chosenKey);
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
        <BuildStrip p={pilotHud} savedLoadout={pilot === 0 ? s.saveV3.p1Loadout : s.saveV3.p2Loadout} compact />
        <div className="fs-rf-hand is-coop-compact">
          {[0, 1, 2].map((row) => {
            const cursor = c.index === row && !c.sittingOut && !offer.confirmed[pilot];
            const item = offer.options[pilot][row];
            const chosen = offer.confirmed[pilot] && offer.chosen[pilot] !== null && optionKey(offer.chosen[pilot]) === optionKey(item);
            const { onPointerMove: _ignored, ...itemProps } = dual.getItemProps(row);
            const label = `Slot ${row + 1}: P1 ${optionName(offer.options[0][row])}, P2 ${optionName(offer.options[1][row])}`;
            const shared = slot === 'p1' ? { ...itemProps, 'aria-label': label } : {};
            return (
              <div
                key={row}
                {...shared}
                className={cx('fs-rf-cell', `is-${slot}`, cursor && 'has-cursor', benched[slot] && 'is-benched')}
                data-testid={`retrofit-${slot}-option-${row}`}
                data-cursor={cursor}
                onPointerMove={(e) => pointer(slot, row, e)}
                onClick={() => click(slot, row)}
              >
                {cursor && (
                  <span className="fs-cursor-tag" aria-hidden="true">
                    {slot === 'p1' ? '1P' : '2P'}
                  </span>
                )}
                <OfferCard
                  item={item}
                  slot={slot}
                  chosen={chosen}
                  locked={offer.confirmed[pilot]}
                  isBossDraft={offer.isBossDraft}
                  deal={row + (slot === 'p2' ? 1 : 0)}
                  pilot={pilotHud}
                  compact
                />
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

  const p1RerollCursor = state.p1.index === REROLL_ROW && !state.p1.sittingOut && !offer.confirmed[0];
  const p2RerollCursor = state.p2.index === REROLL_ROW && !state.p2.sittingOut && !offer.confirmed[1];
  const canP1Reroll = rerollsFor(0) > 0 && !offer.confirmed[0] && !benched.p1;
  const canP2Reroll = rerollsFor(1) > 0 && !offer.confirmed[1] && !benched.p2;
  const owner = accessibleCursorOwner(state);
  const { onPointerMove: _rrIgnore, ...rerollItemProps } = dual.getItemProps(REROLL_ROW);

  return (
    <div
      className="fs-modal"
      ref={modalRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="rf-title"
      data-testid="retrofit-picker"
      data-mode="coop"
      data-draft-kind={offer.draftKind}
      data-boss-draft={offer.isBossDraft ? 'true' : 'false'}
    >
      <div className={cx('fs-modal-card fs-deck-card is-wide fs-rf is-coop', offer.isBossDraft && 'is-boss-draft')}>
        <PickerHeader offer={offer} />
        <div className="fs-rf-dual-wrap" {...dual.getContainerProps()} aria-label="Draft: Player 1 and Player 2" data-testid="retrofit-dual">
          <div className="fs-rf-dual">
            {hand('p1')}
            {hand('p2')}
          </div>
          <footer className="fs-rf-foot is-coop-foot">
            <button
              type="button"
              {...(owner === 'p1' ? rerollItemProps : {})}
              tabIndex={-1}
              className={cx('fs-rf-reroll-pilot is-p1', p1RerollCursor && 'has-cursor')}
              disabled={!canP1Reroll}
              data-testid="retrofit-reroll-p1"
              data-cursor={p1RerollCursor}
              onPointerMove={(e) => pointer('p1', REROLL_ROW, e)}
              onClick={() => click('p1', REROLL_ROW)}
            >
              {p1RerollCursor && <span className="fs-cursor-tag is-p1" aria-hidden="true">1P</span>}
              <Icon name="restart" size={12} /> 1P REROLL
            </button>
            <span
              className={cx('fs-rf-shared-count', offer.sharedRerolls <= 0 && 'is-dim')}
              data-testid="shared-rerolls"
              aria-live="polite"
            >
              <Icon name="restart" size={12} />
              SHARED REROLLS: {offer.sharedRerolls}
            </span>
            <button
              type="button"
              {...(owner === 'p2' ? rerollItemProps : {})}
              tabIndex={-1}
              className={cx('fs-rf-reroll-pilot is-p2', p2RerollCursor && 'has-cursor')}
              disabled={!canP2Reroll}
              data-testid="retrofit-reroll-p2"
              data-cursor={p2RerollCursor}
              onPointerMove={(e) => pointer('p2', REROLL_ROW, e)}
              onClick={() => click('p2', REROLL_ROW)}
            >
              {p2RerollCursor && <span className="fs-cursor-tag is-p2" aria-hidden="true">2P</span>}
              <Icon name="restart" size={12} /> 2P REROLL
            </button>
          </footer>
        </div>
      </div>
    </div>
  );
}

function ColumnHead(p: {
  readonly slot: PlayerSlot;
  readonly state: DualCursorState;
  readonly offer: NormalizedOffer;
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
