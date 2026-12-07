// Fire Sharker v0.4 — 5-Weapon Title / Quick-Launch "FLIGHT DECK" (screen === 'title').
//
//   Top bar    : FIRE SHARKER stencil marquee · [OPTIONS] · [CONTROLS]
//   Mode row   : [ 1P SOLO | 2P CO-OP ] · [ CAMPAIGN | DROP-IN | BOSS PRACTICE ] + conditional sub-picker
//   Deck       : 5-column horizontal live Weapon Launch cards (all 5 weapons unlocked from Sortie 1, Lv 1..6)
//   Hangar bar : compact 44–48 px single-row Hangar strip (SALVAGE · Airframe/2nd · Mirror Ready · [H] HANGAR)
//   Checkpoint : [RESUME CHECKPOINT] [DISCARD] (when present)
//   Footer     : modality-aware PromptBar
//
// All focus indices derive dynamically from `WEAPON_ORDER.length` (5) with zero duplicates or holes.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { GameActions, HudSnapshot, SortieSelection } from '@app/hudStore';
import { PAR_BUILD_BY_SECTOR, type BossId, type SortieKind, type WeaponId, type WeaponLevel } from '@content/types';
import { STRINGS_EN } from '@content/strings.en';
import { THREAT_RANKS, type ThreatRank } from '@content/threatRanks';
import { nextUpgradeGoal } from '../progressModel';
import { useFocusNav, type ZoneLinks } from '../nav/useFocusNav';
import { Badge, Icon, NavButton, PromptBar, cx, useClickOnConfirm } from '../kit';
import {
  WEAPON_HUE,
  WEAPON_ORDER,
  WEAPON_SHORT,
  WEAPON_TAGLINE,
  WEAPON_TRADEOFF_BADGE,
  formatCount,
  formatMultiplier,
} from '../format';
import { BezelBadges } from '../hud/BezelBadges';
import { ShotPatternPreview } from '../viz/ShotPatternPreview';
import { StatBar } from '../viz/StatBar';
import { CurrencyAmount } from '../viz/CostTag';
import { weaponProfile, type PreviewLevel } from '../viz/patternModel';
import { CoopInputWarning, isCoopInputBlocked } from './CoopInputWarning';
import { ControlsOverlay, OptionsOverlay } from './OptionsOverlay';

export interface WeaponSelectOverlayProps {
  readonly snapshot: HudSnapshot;
  readonly actions: GameActions;
}

export const TITLE_ZONES: ZoneLinks = {
  top: { up: 'campaign', down: 'mode' },
  mode: { up: 'top', down: 'campaign', left: 'campaign', right: 'campaign' },
  campaign: { up: 'mode', down: 'submode', left: 'mode' },
  submode: { up: 'campaign', down: 'deck' },
  deck: { up: 'submode', down: 'hangar' },
  hangar: { up: 'deck', down: 'checkpoint' },
  checkpoint: { up: 'hangar', down: 'campaign' },
};

const BOSS_ORDER: readonly BossId[] = [
  'boss_s1_colossus',
  'boss_s2_dreadnought',
  'boss_s3_rail_fortress',
  'boss_s4_twin_leviathan',
  'boss_s5_cryo_carrier',
  'boss_s6_otakebi',
];

const SORTIE_TYPES: readonly { readonly kind: SortieKind; readonly label: string }[] = [
  { kind: 'campaign', label: 'CAMPAIGN' },
  { kind: 'drop_in', label: 'DROP-IN' },
  { kind: 'boss_practice', label: 'BOSS PRACTICE' },
];

/**
 * Card subtitle under the short name. Defaults to the full weapon name; Shark Plasma Torch and
 * 1989 Fire Shark Flamer carry distinctive cabinet descriptors.
 */
const WEAPON_SUBTITLE: Partial<Readonly<Record<WeaponId, string>>> = {
  wpn_flame: 'COBALT PLASMA TORCH',
  wpn_flamer: '1989 ROTATING INFERNO',
};

export type DeckPreviewMode = 'auto' | 1 | 6;

const PREVIEW_MODES: readonly { readonly mode: DeckPreviewMode; readonly label: string }[] = [
  { mode: 'auto', label: 'AUTO' },
  { mode: 1, label: 'LV 1' },
  { mode: 6, label: 'LV 6 MAX' },
];

/** Cycle global Flight Deck quick-compare preview mode (`AUTO -> LV 1 -> LV 6 MAX -> AUTO`). */
export function cycleDeckPreviewMode(current: DeckPreviewMode, step: -1 | 1): DeckPreviewMode {
  const idx = PREVIEW_MODES.findIndex((m) => m.mode === current);
  const cur = idx < 0 ? 0 : idx;
  return PREVIEW_MODES[(cur + step + PREVIEW_MODES.length) % PREVIEW_MODES.length]!.mode;
}

// Dynamic, zero-duplicate focus index map derived from `WEAPON_ORDER.length` (5):
//   0..WEAPON_ORDER.length - 1  : weapon cards (zone: 'deck')
//   IDX_HANGAR                  : bottom Hangar bar CTA (zone: 'hangar')
//   IDX_MODE                    : 1P/2P toggle (zone: 'mode')
//   IDX_SORTIE_KIND..+2         : Campaign / Drop-In / Boss Practice pills (zone: 'mode')
//   IDX_PREVIEW_MODE..+2        : AUTO / LV 1 / LV 6 MAX quick-compare toggle (zone: 'mode')
//   IDX_OPTIONS                 : Options button (zone: 'top')
//   IDX_CONTROLS                : Controls button (zone: 'top')
//   IDX_SUB_PICKER..+subCount-1 : conditional Threat / Drop-In / Boss Practice sub-pills (zone: 'submode')
//   IDX_CHECKPOINT..+1          : optional Resume / Discard checkpoint controls (zone: 'checkpoint')
//   IDX_CAMPAIGN..+1/+2         : Campaign switcher pills + optional Remove ROM button (zone: 'campaign')
export const IDX_HANGAR = WEAPON_ORDER.length;
export const IDX_MODE = IDX_HANGAR + 1;
export const IDX_SORTIE_KIND = IDX_MODE + 1;
export const IDX_PREVIEW_MODE = IDX_SORTIE_KIND + SORTIE_TYPES.length;
export const IDX_OPTIONS = IDX_PREVIEW_MODE + PREVIEW_MODES.length;
export const IDX_CONTROLS = IDX_OPTIONS + 1;
export const IDX_SUB_PICKER = IDX_CONTROLS + 1;

const ALL_WEAPON_LEVELS: readonly WeaponLevel[] = [1, 2, 3, 4, 5, 6];
const PREVIEW_CYCLE: readonly (PreviewLevel | null)[] = [null, 1, 2, 3, 4, 5, 6];

/** Cycle a weapon card's preview level through `AUTO -> 1..6 -> AUTO`. */
export function cyclePreviewLevel(current: PreviewLevel | null, step: -1 | 1): PreviewLevel | null {
  const idx = PREVIEW_CYCLE.indexOf(current);
  const cur = idx < 0 ? 0 : idx;
  return PREVIEW_CYCLE[(cur + step + PREVIEW_CYCLE.length) % PREVIEW_CYCLE.length] ?? null;
}

const deckModePinnedLevel = (mode: DeckPreviewMode): PreviewLevel | null => (mode === 'auto' ? null : mode);

/**
 * Update per-card preview overrides, deleting redundant entries equal to the deck's active mode
 * so the `AUTO` / `LV 1` / `LV 6 MAX` pill stays highlighted whenever all 5 cards match it.
 */
export function applyCardPreviewOverride(
  prev: Partial<Record<WeaponId, PreviewLevel | null>>,
  id: WeaponId,
  next: PreviewLevel | null,
  mode: DeckPreviewMode,
): Partial<Record<WeaponId, PreviewLevel | null>> {
  if (next === deckModePinnedLevel(mode)) {
    if (!(id in prev)) return prev;
    const copy = { ...prev };
    delete copy[id];
    return copy;
  }
  if (prev[id] === next) return prev;
  return { ...prev, [id]: next };
}

type Sheet = 'options' | 'controls' | null;

export function WeaponSelectOverlay({ snapshot: s, actions }: WeaponSelectOverlayProps) {
  const save = s.saveV3;
  const coop = s.mode === 'coop';
  const coopBlocked = isCoopInputBlocked(s.mode, s.coopInputStatus);
  const hasCheckpoint = s.hasResumableCheckpoint;
  const puristArmed = save.contracts.armedId === 'contract_purist_run';
  const campaignMode = s.campaignMode ?? 'core';
  const classicRomReady = s.classicRomReady ?? false;
  const classicRomTitle = s.classicRomTitle ?? null;
  const classicRomStageCount = s.classicRomStageCount ?? 0;
  const classicRomSpawnCount = s.classicRomSpawnCount ?? 0;
  const classicRomError = s.classicRomError ?? null;
  const [sheet, setSheet] = useState<Sheet>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [dismissedRomError, setDismissedRomError] = useState<string | null>(null);
  const [romImporting, setRomImporting] = useState(false);
  const romInputRef = useRef<HTMLInputElement | null>(null);
  const visibleRomError =
    classicRomError !== null && dismissedRomError !== classicRomError ? classicRomError : null;
  const [deckPreviewMode, setDeckPreviewMode] = useState<DeckPreviewMode>('auto');
  const [pinnedLevels, setPinnedLevels] = useState<Partial<Record<WeaponId, PreviewLevel | null>>>({});
  const [sortieKind, setSortieKind] = useState<SortieKind>('campaign');
  const [threatRank, setThreatRank] = useState<ThreatRank>(0);
  const [dropInAct, setDropInAct] = useState<2 | 3>(2);
  const [practiceBoss, setPracticeBoss] = useState<BossId | null>(null);
  const [practicePhase, setPracticePhase] = useState<1 | 2 | 3>(1);
  const [practiceWeaponLv, setPracticeWeaponLv] = useState<WeaponLevel>(2);
  const { containerRef, onConfirm } = useClickOnConfirm();

  const unlockedBosses = BOSS_ORDER.filter((id) => save.unlockedBossPractice.includes(id));
  const selectedBoss: BossId | null =
    practiceBoss !== null && unlockedBosses.includes(practiceBoss) ? practiceBoss : (unlockedBosses[0] ?? null);
  const selectedBossIdx = selectedBoss !== null ? Math.max(0, BOSS_ORDER.indexOf(selectedBoss)) : 0;
  const parBuild = PAR_BUILD_BY_SECTOR[selectedBossIdx] ?? PAR_BUILD_BY_SECTOR[0];
  const parWeaponLevel: WeaponLevel = parBuild.parWeaponLevel;
  const practiceLevels: readonly WeaponLevel[] = ALL_WEAPON_LEVELS.filter((lv) => lv >= parWeaponLevel);
  const effectiveWeaponLv: WeaponLevel =
    practiceWeaponLv >= parWeaponLevel ? practiceWeaponLv : parWeaponLevel;

  const dropInAct2Unlocked = save.unlockedActCiphers >= 1;
  const dropInAct3Unlocked = save.unlockedActCiphers >= 2;
  const dropInUnlocked = dropInAct2Unlocked;
  const bossPracticeUnlocked = unlockedBosses.length > 0;

  let sortieLockReason: string | null = null;
  if (sortieKind === 'drop_in') {
    if (dropInAct === 2 && !dropInAct2Unlocked) sortieLockReason = 'NEEDS ACT II CIPHER (CLEAR SECTOR 2 BOSS)';
    else if (dropInAct === 3 && !dropInAct3Unlocked) sortieLockReason = 'NEEDS ACT III CIPHER (CLEAR SECTOR 4 BOSS)';
  } else if (sortieKind === 'boss_practice') {
    if (!bossPracticeUnlocked || selectedBoss === null) sortieLockReason = 'REACH ANY BOSS TO UNLOCK BOSS PRACTICE';
  } else if (threatRank > 0 && !save.threatRankUnlocked) {
    sortieLockReason = 'CLEAR SECTOR 6 CAMPAIGN TO UNLOCK THREAT RANKS';
  }
  const launchBlocked = coopBlocked || sortieLockReason !== null;

  const showCampaignSub = sortieKind === 'campaign' && save.threatRankUnlocked;
  const showDropInSub = sortieKind === 'drop_in';
  const showPracticeSub = sortieKind === 'boss_practice' && bossPracticeUnlocked;
  const subItemCount = showCampaignSub
    ? THREAT_RANKS.length
    : showDropInSub
      ? 2
      : showPracticeSub
        ? unlockedBosses.length + 3 + practiceLevels.length
        : 0;

  const hasUnavailableCheckpoint = !hasCheckpoint && s.hasDiscardableCheckpoint === true;
  const idxCheckpoint = IDX_SUB_PICKER + subItemCount;
  const idxResume = idxCheckpoint;
  const idxDiscard = hasCheckpoint ? idxCheckpoint + 1 : idxCheckpoint;
  const checkpointItemCount = hasCheckpoint ? 2 : hasUnavailableCheckpoint ? 1 : 0;
  const idxCampaign = idxCheckpoint + checkpointItemCount;
  const idxCampaignCore = idxCampaign;
  const idxCampaignClassic = idxCampaign + 1;
  const idxCampaignRemove = idxCampaign + 2;
  const campaignItemCount = classicRomReady ? 3 : 2;

  const lastWeapon = Math.max(0, WEAPON_ORDER.indexOf(save.p1Loadout.primaryWeaponId));
  const toggleMode = (): void => {
    actions.playUiCue('ui_confirm');
    actions.setCoopMode(!coop);
  };
  const openHangar = (): void => {
    actions.playUiCue('ui_confirm');
    actions.openHangar();
  };

  const focusedIndexRef = useRef(0);
  const deckPreviewModeRef = useRef<DeckPreviewMode>(deckPreviewMode);
  deckPreviewModeRef.current = deckPreviewMode;
  const applyDeckPreviewMode = (next: DeckPreviewMode): void => {
    actions.playUiCue('ui_nav');
    setDeckPreviewMode(next);
    setPinnedLevels({});
  };
  const setWeaponPinned = (id: WeaponId, next: PreviewLevel | null): void => {
    setPinnedLevels((prev) => applyCardPreviewOverride(prev, id, next, deckPreviewModeRef.current));
  };
  const effectivePinnedFor = (
    prev: Partial<Record<WeaponId, PreviewLevel | null>>,
    id: WeaponId,
    mode: DeckPreviewMode,
  ): PreviewLevel | null => (prev[id] !== undefined ? prev[id]! : deckModePinnedLevel(mode));

  const stepFocusedPreview = (step: -1 | 1): void => {
    const idx = focusedIndexRef.current;
    if (idx >= 0 && idx < WEAPON_ORDER.length) {
      const id = WEAPON_ORDER[idx]!;
      actions.playUiCue('ui_nav');
      setPinnedLevels((prev) => {
        const mode = deckPreviewModeRef.current;
        const next = cyclePreviewLevel(effectivePinnedFor(prev, id, mode), step);
        return applyCardPreviewOverride(prev, id, next, mode);
      });
      return;
    }
    applyDeckPreviewMode(cycleDeckPreviewMode(deckPreviewModeRef.current, step));
  };

  // [H] keyboard shortcut for Hangar + `[` / `]` / `1`–`6` / `0` preview level controls on focused weapon card.
  useEffect(() => {
    if (sheet !== null) return;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        actions.playUiCue('ui_confirm');
        actions.openHangar();
        return;
      }
      const idx = focusedIndexRef.current;
      if (idx < 0 || idx >= WEAPON_ORDER.length) return;
      const id = WEAPON_ORDER[idx]!;
      if (e.key === '[') {
        e.preventDefault();
        actions.playUiCue('ui_nav');
        setPinnedLevels((prev) => {
          const mode = deckPreviewModeRef.current;
          const next = cyclePreviewLevel(effectivePinnedFor(prev, id, mode), -1);
          return applyCardPreviewOverride(prev, id, next, mode);
        });
      } else if (e.key === ']') {
        e.preventDefault();
        actions.playUiCue('ui_nav');
        setPinnedLevels((prev) => {
          const mode = deckPreviewModeRef.current;
          const next = cyclePreviewLevel(effectivePinnedFor(prev, id, mode), 1);
          return applyCardPreviewOverride(prev, id, next, mode);
        });
      } else if (e.key >= '1' && e.key <= '6') {
        e.preventDefault();
        const lv = Number(e.key) as PreviewLevel;
        actions.playUiCue('ui_nav');
        setPinnedLevels((prev) => {
          const mode = deckPreviewModeRef.current;
          const next = effectivePinnedFor(prev, id, mode) === lv ? null : lv;
          return applyCardPreviewOverride(prev, id, next, mode);
        });
      } else if (e.key === '0') {
        e.preventDefault();
        actions.playUiCue('ui_nav');
        setPinnedLevels((prev) => applyCardPreviewOverride(prev, id, null, deckPreviewModeRef.current));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sheet, actions]);

  const handleNavConfirm = (index: number): void => {
    // Non-nav auxiliary buttons (e.g. file-picker trigger `IMPORT ROM` or error dismiss) must
    // activate themselves on Enter/Space and NEVER forward to `nav.focusedIndex` (launching a sortie).
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    if (
      active instanceof HTMLButtonElement &&
      containerRef.current?.contains(active) === true &&
      !active.hasAttribute('data-nav-index')
    ) {
      if (!active.disabled) active.click();
      return;
    }
    onConfirm(index);
  };

  const nav = useFocusNav({
    itemCount: idxCampaign + campaignItemCount,
    enabled: sheet === null,
    initialIndex: hasCheckpoint ? idxResume : lastWeapon,
    zoneLinks: TITLE_ZONES,
    onConfirm: handleNavConfirm,
    onTab: stepFocusedPreview,
    onAlt: openHangar,
    onAlt2: toggleMode,
    onBlocked: () => actions.playUiCue('ui_error'),
    onFocusChange: () => actions.playUiCue('ui_nav'),
  });
  focusedIndexRef.current = nav.focusedIndex;

  const { focusedIndex, setFocusedIndex, resetZoneMemory } = nav;
  const prevHasCheckpoint = useRef(hasCheckpoint);
  useLayoutEffect(() => {
    const wasCheckpoint = prevHasCheckpoint.current;
    prevHasCheckpoint.current = hasCheckpoint;
    if (wasCheckpoint && !hasCheckpoint) {
      resetZoneMemory('checkpoint');
      resetZoneMemory('campaign');
      if (focusedIndex >= idxCheckpoint && focusedIndex < idxCheckpoint + 2) {
        setFocusedIndex(launchBlocked ? IDX_HANGAR : lastWeapon);
      } else if (focusedIndex >= idxCheckpoint + 2) {
        setFocusedIndex(focusedIndex - 2);
      }
    }
  }, [hasCheckpoint, focusedIndex, idxCheckpoint, launchBlocked, lastWeapon, setFocusedIndex, resetZoneMemory]);

  const prevClassicRomReady = useRef(classicRomReady);
  useLayoutEffect(() => {
    const wasReady = prevClassicRomReady.current;
    prevClassicRomReady.current = classicRomReady;
    if (wasReady && !classicRomReady) {
      resetZoneMemory('campaign');
      if (focusedIndex >= idxCampaignRemove) {
        setFocusedIndex(idxCampaignCore);
      }
    }
  }, [classicRomReady, focusedIndex, idxCampaignRemove, idxCampaignCore, setFocusedIndex, resetZoneMemory]);

  const prevSortieKind = useRef(sortieKind);
  useLayoutEffect(() => {
    if (prevSortieKind.current !== sortieKind) {
      prevSortieKind.current = sortieKind;
      resetZoneMemory('submode');
      resetZoneMemory('checkpoint');
      resetZoneMemory('campaign');
    }
  }, [sortieKind, resetZoneMemory]);

  const buildSortieSelection = (): SortieSelection => {
    if (sortieKind === 'drop_in') {
      return { kind: 'drop_in', act: dropInAct };
    }
    if (sortieKind === 'boss_practice' && selectedBoss !== null) {
      return {
        kind: 'boss_practice',
        bossId: selectedBoss,
        phase: practicePhase,
        weaponLevel: effectiveWeaponLv,
      };
    }
    return { kind: 'campaign', threatRank: save.threatRankUnlocked ? threatRank : 0 };
  };

  const launch = (weaponId: WeaponId): void => {
    if (launchBlocked) {
      actions.playUiCue('ui_error');
      return;
    }
    actions.playUiCue('ui_confirm');
    const selection = buildSortieSelection();
    if (selection.kind === 'campaign' && selection.threatRank === 0) {
      actions.startSortie({ mode: s.mode, p1PrimaryWeapon: weaponId });
    } else {
      actions.startSortie({ mode: s.mode, p1PrimaryWeapon: weaponId, sortie: selection });
    }
  };
  const openSheet = (next: Sheet): void => {
    actions.playUiCue('ui_confirm');
    setSheet(next);
  };

  const focusInDeck = nav.focusedIndex < WEAPON_ORDER.length;
  const primaryWeapon = hasCheckpoint ? -1 : focusInDeck ? nav.focusedIndex : lastWeapon;
  const activeThreatDef = THREAT_RANKS[threatRank];

  let subCursor = IDX_SUB_PICKER;

  return (
    <div
      className={cx('fs-root fs-screen fs-shell fs-title', coop && 'is-coop')}
      data-testid="title-screen"
      data-reduced-flash={save.settings.reducedFlash ? 'on' : 'off'}
      data-cvd={save.settings.colorBlindMode}
    >
      <div className="fs-frame fs-title-frame" ref={containerRef}>
        <i className="fs-frame-corner is-tl" aria-hidden="true" />
        <i className="fs-frame-corner is-tr" aria-hidden="true" />
        <i className="fs-frame-corner is-bl" aria-hidden="true" />
        <i className="fs-frame-corner is-br" aria-hidden="true" />

        <header className="fs-topbar">
          <div className="fs-marquee" aria-label="Fire Sharker">
            <h1 className="fs-marquee-title">
              <span>FIRE</span>
              <span>SHARKER</span>
            </h1>
            <span className="fs-marquee-kicker">TACTICAL AIR SQUADRON · 19X9 · BAY-07 FLIGHT DECK</span>
          </div>
          <div className="fs-topbar-actions">
            <NavButton nav={nav.getItemProps(IDX_OPTIONS, { zone: 'top' })} className="fs-btn-ghost" testId="open-options" ariaLabel="Options" onActivate={() => openSheet('options')}>
              <Icon name="options" size={14} /> OPTIONS
            </NavButton>
            <NavButton nav={nav.getItemProps(IDX_CONTROLS, { zone: 'top' })} className="fs-btn-ghost" testId="open-controls" ariaLabel="Controls" onActivate={() => openSheet('controls')}>
              <Icon name="help" size={14} /> CONTROLS
            </NavButton>
          </div>
        </header>

        <section className="fs-title-mode" aria-label="Sortie mode">
          <div className="fs-title-mode-row">
            <span className="fs-kicker">MODE</span>
            <NavButton
              nav={nav.getItemProps(IDX_MODE, { zone: 'mode' })}
              onActivate={toggleMode}
              className="fs-mode-toggle"
              testId="mode-toggle"
              pressed={coop}
              ariaLabel={coop ? 'Mode: 2P co-op. Switch to 1P solo' : 'Mode: 1P solo. Switch to 2P co-op'}
            >
              <span className={cx('fs-seg', !coop && 'on')}>1P SOLO</span>
              <span className={cx('fs-seg is-p2', coop && 'on')}>2P CO-OP</span>
            </NavButton>

            <span className="fs-kicker fs-sortie-kicker">SORTIE TYPE</span>
            <div className="fs-sortie-seg" role="group" aria-label="Sortie type">
              {SORTIE_TYPES.map((st, idx) => {
                const locked =
                  (st.kind === 'drop_in' && !dropInUnlocked) ||
                  (st.kind === 'boss_practice' && !bossPracticeUnlocked);
                const active = sortieKind === st.kind;
                return (
                  <NavButton
                    key={st.kind}
                    nav={nav.getItemProps(IDX_SORTIE_KIND + idx, { zone: 'mode' })}
                    pressed={active}
                    className={cx('fs-sortie-pill', active && 'is-active', locked && 'is-locked')}
                    testId={`sortie-type-${st.kind}`}
                    ariaLabel={
                      locked
                        ? `${st.label} (locked: ${st.kind === 'drop_in' ? 'needs Act II Cipher' : 'reach any boss'})`
                        : st.label
                    }
                    onActivate={() => {
                      actions.playUiCue(locked ? 'ui_nav' : 'ui_confirm');
                      setSortieKind(st.kind);
                    }}
                  >
                    {locked && <Icon name="lock" size={11} />}
                    {st.label}
                  </NavButton>
                );
              })}
            </div>

            <span className="fs-kicker fs-sortie-kicker">PREVIEW</span>
            <div className="fs-sortie-seg fs-preview-seg" role="group" aria-label="Weapon preview compare level" data-testid="deck-preview-compare">
              {PREVIEW_MODES.map((pm, idx) => {
                const active = deckPreviewMode === pm.mode && Object.keys(pinnedLevels).length === 0;
                return (
                  <NavButton
                    key={String(pm.mode)}
                    nav={nav.getItemProps(IDX_PREVIEW_MODE + idx, { zone: 'mode' })}
                    pressed={active}
                    className={cx('fs-sortie-pill fs-preview-pill', active && 'is-active', pm.mode === 6 && 'is-max')}
                    testId={`preview-mode-${pm.mode}`}
                    ariaLabel={`Compare all 5 weapons at ${pm.label}`}
                    onActivate={() => applyDeckPreviewMode(pm.mode)}
                  >
                    {pm.label}
                  </NavButton>
                );
              })}
            </div>

            {coop ? (
              <CoopInputWarning status={s.coopInputStatus} />
            ) : sortieKind === 'campaign' && !save.threatRankUnlocked ? (
              <span className="fs-dim fs-title-mode-hint">
                {campaignMode === 'classic'
                  ? 'ALL 5 WEAPONS UNLOCKED · CLASSIC 10 STAGES · LV 1–6'
                  : 'ALL 5 WEAPONS UNLOCKED · SECTORS 1–6 · LV 1–6'}
              </span>
            ) : null}
            {coop && !coopBlocked && (
              <Badge tone="emerald" className="fs-title-mode-ok">
                2P READY · {s.coopInputStatus.p1Source.toUpperCase()} + {(s.coopInputStatus.p2Source ?? '').toUpperCase()}
              </Badge>
            )}
            {puristArmed && (
              <Badge tone="amber" testId="flight-deck-purist-badge">
                PURIST RUN · MIRROR OFF · MK-I ENFORCED
              </Badge>
            )}
          </div>

          <div className="fs-campaign-strip" data-testid="campaign-strip" role="group" aria-label="Campaign mode">
            <span className="fs-kicker">CAMPAIGN</span>
            <div className="fs-sortie-seg">
              <NavButton
                nav={nav.getItemProps(idxCampaignCore, { zone: 'campaign' })}
                pressed={campaignMode === 'core'}
                className={cx('fs-sortie-pill fs-campaign-pill', campaignMode === 'core' && 'is-active')}
                testId="campaign-mode-core"
                onActivate={() => {
                  actions.playUiCue('ui_confirm');
                  actions.setCampaignMode?.('core');
                }}
              >
                FIRE SHARKER (6 SECTORS)
              </NavButton>
              <NavButton
                nav={nav.getItemProps(idxCampaignClassic, { zone: 'campaign' })}
                pressed={campaignMode === 'classic'}
                className={cx(
                  'fs-sortie-pill fs-campaign-pill is-classic',
                  campaignMode === 'classic' && 'is-active',
                  !classicRomReady && 'is-locked',
                )}
                testId="campaign-mode-classic"
                ariaLabel={
                  classicRomReady
                    ? 'Classic 10-Stage Campaign'
                    : 'Classic 10-Stage Campaign (import local Fire Shark ROM .md, .bin, .gen, .smd, or .zip to enable)'
                }
                onActivate={() => {
                  if (classicRomReady) {
                    actions.playUiCue('ui_confirm');
                    actions.setCampaignMode?.('classic');
                    if (sortieKind !== 'campaign') setSortieKind('campaign');
                  } else {
                    actions.playUiCue('ui_nav');
                    romInputRef.current?.click();
                  }
                }}
              >
                {!classicRomReady && <Icon name="lock" size={11} />}
                CLASSIC 10-STAGE
              </NavButton>
            </div>

            <input
              ref={romInputRef}
              type="file"
              accept=".md,.bin,.gen,.smd,.zip"
              className="fs-sr-file-input"
              data-testid="classic-rom-file-input"
              aria-label="Import Fire Shark ROM (.md, .bin, .gen, .smd, or .zip)"
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                if (!file) return;
                setDismissedRomError(null);
                setRomImporting(true);
                void (async () => {
                  try {
                    const buf = await file.arrayBuffer();
                    const ok = await actions.importClassicRom?.(new Uint8Array(buf));
                    if (ok && sortieKind !== 'campaign') setSortieKind('campaign');
                  } catch {
                    actions.playUiCue('ui_error');
                  } finally {
                    setRomImporting(false);
                  }
                })();
              }}
            />

            {!classicRomReady ? (
              <>
                <button
                  type="button"
                  className="fs-btn fs-campaign-import"
                  data-testid="classic-rom-import-btn"
                  title="Import local Fire Shark ROM (.md, .bin, .gen, .smd, or .zip)"
                  aria-label="Import local Fire Shark ROM (.md, .bin, .gen, .smd, or .zip)"
                  disabled={romImporting}
                  onClick={() => {
                    actions.playUiCue('ui_nav');
                    romInputRef.current?.click();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ' || e.key === 'z' || e.key === 'Z') {
                      e.preventDefault();
                      e.stopPropagation();
                      if (!romImporting) {
                        actions.playUiCue('ui_nav');
                        romInputRef.current?.click();
                      }
                    }
                  }}
                >
                  <Icon name="download" size={12} /> {romImporting ? 'IMPORTING…' : 'IMPORT ROM (.MD / .ZIP)'}
                </button>
                <span className="fs-campaign-hint" data-testid="classic-rom-ext-hint">
                  .MD · .BIN · .GEN · .SMD · .ZIP
                </span>
              </>
            ) : (
              <div className="fs-campaign-rom-meta">
                <span
                  className="fs-campaign-ready"
                  data-testid="classic-rom-status"
                  title={
                    classicRomTitle !== null
                      ? `${classicRomTitle} · ${classicRomStageCount > 0 ? classicRomStageCount : 10} stages · ${formatCount(classicRomSpawnCount)} spawns`
                      : `Classic ROM ready · ${classicRomStageCount > 0 ? classicRomStageCount : 10} stages`
                  }
                >
                  <Icon name="star" size={11} /> READY · {classicRomStageCount > 0 ? classicRomStageCount : 10} STAGES
                </span>
                <NavButton
                  nav={nav.getItemProps(idxCampaignRemove, { zone: 'campaign' })}
                  className="fs-campaign-remove"
                  testId="classic-rom-remove-btn"
                  onActivate={() => {
                    setDismissedRomError(null);
                    void actions.removeClassicRom?.();
                  }}
                >
                  <Icon name="close" size={11} /> REMOVE
                </NavButton>
              </div>
            )}
          </div>

          {visibleRomError !== null && (
            <div className="fs-campaign-error" role="alert" data-testid="classic-rom-error">
              <Icon name="warning" size={12} />
              <span className="fs-campaign-error-text">{visibleRomError}</span>
              <button
                type="button"
                className="fs-btn fs-campaign-error-dismiss"
                data-testid="classic-rom-error-dismiss"
                aria-label="Dismiss ROM import error"
                onClick={() => {
                  actions.playUiCue('ui_cancel');
                  setDismissedRomError(classicRomError);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ' || e.key === 'z' || e.key === 'Z') {
                    e.preventDefault();
                    e.stopPropagation();
                    actions.playUiCue('ui_cancel');
                    setDismissedRomError(classicRomError);
                  }
                }}
              >
                <Icon name="close" size={11} />
              </button>
            </div>
          )}

          {showCampaignSub && (
            <div className="fs-sortie-sub" data-testid="sortie-sub-campaign" role="group" aria-label="Threat rank">
              <span className="fs-readout-label">THREAT RANK</span>
              <div className="fs-sortie-sub-pills">
                {THREAT_RANKS.map((def) => {
                  const idx = subCursor++;
                  const selected = threatRank === def.rank;
                  return (
                    <NavButton
                      key={def.rank}
                      nav={nav.getItemProps(idx, { zone: 'submode' })}
                      pressed={selected}
                      className={cx('fs-sub-pill', selected && 'is-active', def.rank >= 2 && 'is-hot')}
                      testId={`threat-rank-${def.rank}`}
                      onActivate={() => {
                        actions.playUiCue('ui_threat_select');
                        setThreatRank(def.rank);
                      }}
                    >
                      T{def.rank}
                    </NavButton>
                  );
                })}
              </div>
              <span className="fs-sortie-sub-info" data-testid="threat-rank-info">
                <b>{activeThreatDef.label}</b> · {activeThreatDef.subtitle} · {formatMultiplier(activeThreatDef.salvageBps)} SALVAGE · MAX {formatMultiplier(activeThreatDef.sortieMultCapBps)}
                {activeThreatDef.revengeBullets ? ' · REVENGE BULLETS' : ''}
              </span>
            </div>
          )}

          {showDropInSub && (
            <div className="fs-sortie-sub" data-testid="sortie-sub-drop_in" role="group" aria-label="Forward Airbase Drop-In Act">
              <span className="fs-readout-label">FORWARD AIRBASE</span>
              <div className="fs-sortie-sub-pills">
                {([2, 3] as const).map((act) => {
                  const idx = subCursor++;
                  const unlocked = act === 2 ? dropInAct2Unlocked : dropInAct3Unlocked;
                  const selected = dropInAct === act;
                  const actPar = act === 2 ? PAR_BUILD_BY_SECTOR[2].parWeaponLevel : PAR_BUILD_BY_SECTOR[4].parWeaponLevel;
                  return (
                    <NavButton
                      key={act}
                      nav={nav.getItemProps(idx, { zone: 'submode' })}
                      pressed={selected}
                      className={cx('fs-sub-pill', selected && 'is-active', !unlocked && 'is-locked')}
                      testId={`dropin-act-${act}`}
                      onActivate={() => {
                        actions.playUiCue(unlocked ? 'ui_confirm' : 'ui_error');
                        setDropInAct(act);
                      }}
                    >
                      {!unlocked && <Icon name="lock" size={11} />}
                      {act === 2 ? `ACT II · S3 · PAR LV ${actPar}` : `ACT III · S5 · PAR LV ${actPar}`}
                      {!unlocked && (act === 2 ? ' · NEEDS ACT II CIPHER' : ' · NEEDS ACT III CIPHER')}
                    </NavButton>
                  );
                })}
              </div>
              <span className="fs-sortie-sub-info" data-testid="dropin-info">
                {sortieLockReason !== null ? (
                  <Badge tone="crimson" testId="sortie-lock-reason">
                    <Icon name="lock" size={11} /> {sortieLockReason}
                  </Badge>
                ) : (
                  'PAR BUILD · FULL LV 6 CAP · 50% SALVAGE'
                )}
              </span>
            </div>
          )}

          {sortieKind === 'boss_practice' && !bossPracticeUnlocked && (
            <div className="fs-sortie-sub" data-testid="sortie-sub-boss_practice">
              <Badge tone="crimson" testId="sortie-lock-reason">
                <Icon name="lock" size={11} /> REACH ANY BOSS TO UNLOCK BOSS PRACTICE
              </Badge>
            </div>
          )}

          {showPracticeSub && (
            <div className="fs-sortie-sub" data-testid="sortie-sub-boss_practice" role="group" aria-label="Boss Practice configuration">
              <span className="fs-readout-label">BOSS</span>
              <div className="fs-sortie-sub-pills">
                {unlockedBosses.map((bossId) => {
                  const idx = subCursor++;
                  const selected = selectedBoss === bossId;
                  return (
                    <NavButton
                      key={bossId}
                      nav={nav.getItemProps(idx, { zone: 'submode' })}
                      pressed={selected}
                      className={cx('fs-sub-pill', selected && 'is-active')}
                      testId={`practice-boss-${bossId}`}
                      onActivate={() => {
                        actions.playUiCue('ui_confirm');
                        setPracticeBoss(bossId);
                      }}
                    >
                      {STRINGS_EN.bosses[bossId].name.toUpperCase()}
                    </NavButton>
                  );
                })}
              </div>
              <span className="fs-readout-label">PHASE</span>
              <div className="fs-sortie-sub-pills">
                {([1, 2, 3] as const).map((ph) => {
                  const idx = subCursor++;
                  const selected = practicePhase === ph;
                  return (
                    <NavButton
                      key={ph}
                      nav={nav.getItemProps(idx, { zone: 'submode' })}
                      pressed={selected}
                      className={cx('fs-sub-pill', selected && 'is-active')}
                      testId={`practice-phase-${ph}`}
                      ariaLabel={`Phase ${ph}`}
                      onActivate={() => {
                        actions.playUiCue('ui_confirm');
                        setPracticePhase(ph);
                      }}
                    >
                      PH {ph}
                    </NavButton>
                  );
                })}
              </div>
              <span className="fs-readout-label">WPN</span>
              <div className="fs-sortie-sub-pills">
                {practiceLevels.map((lv) => {
                  const idx = subCursor++;
                  const selected = effectiveWeaponLv === lv;
                  return (
                    <NavButton
                      key={lv}
                      nav={nav.getItemProps(idx, { zone: 'submode' })}
                      pressed={selected}
                      className={cx('fs-sub-pill', selected && 'is-active')}
                      testId={`practice-lv-${lv}`}
                      ariaLabel={`Weapon Level ${lv}${lv === parWeaponLevel ? ' (Par Level)' : ''}`}
                      onActivate={() => {
                        actions.playUiCue('ui_confirm');
                        setPracticeWeaponLv(lv);
                      }}
                    >
                      LV {lv}
                    </NavButton>
                  );
                })}
              </div>
              <Badge tone="amber" testId="practice-par-badge">
                PAR LV {parWeaponLevel}
              </Badge>
              <Badge tone="cyan">ZERO SAVE IMPACT</Badge>
            </div>
          )}
        </section>

        <section className="fs-deck" aria-label="Launch deck">
          {WEAPON_ORDER.map((id, i) => (
            <WeaponCard
              key={id}
              weaponId={id}
              index={i}
              focused={nav.focusedIndex === i}
              active={nav.focusedIndex === i || hover === i}
              primary={primaryWeapon === i}
              blocked={launchBlocked}
              blockLabel={coopBlocked ? 'NEED 2P INPUT' : 'MODE LOCKED'}
              pinnedLevel={effectivePinnedFor(pinnedLevels, id, deckPreviewMode)}
              onPinnedLevelChange={(lv) => setWeaponPinned(id, lv)}
              reducedFlash={save.settings.reducedFlash}
              nav={nav.getItemProps(i, { zone: 'deck', disabled: launchBlocked })}
              onHover={(on) => setHover((h) => (on ? i : h === i ? null : h))}
              onLaunch={() => launch(id)}
            />
          ))}
        </section>

        <HangarBar snapshot={s} nav={nav.getItemProps(IDX_HANGAR, { zone: 'hangar' })} onOpen={openHangar} />

        {(hasCheckpoint || hasUnavailableCheckpoint) && (
          <section className="fs-checkpoint" aria-label="Checkpoint">
            <span className="fs-checkpoint-tag">
              <Icon name="star" size={12} /> {hasCheckpoint ? 'CHECKPOINT BANKED' : 'CLASSIC CHECKPOINT (ROM REQUIRED)'}
            </span>
            {hasCheckpoint && (
              <NavButton nav={nav.getItemProps(idxResume, { zone: 'checkpoint' })} onActivate={() => actions.resumeCheckpoint()} className="fs-btn-cta" testId="resume-checkpoint">
                <Icon name="play" size={12} /> RESUME CHECKPOINT
                {s.checkpointSectorId !== null && (
                  <small>
                    {' '}
                    · {(s.checkpointSectorName ?? STRINGS_EN.sectors[s.checkpointSectorId]?.name ?? s.checkpointSectorId).toUpperCase()}
                  </small>
                )}
              </NavButton>
            )}
            <NavButton nav={nav.getItemProps(idxDiscard, { zone: 'checkpoint' })} onActivate={() => actions.discardCheckpoint()} className="fs-btn-danger" testId="discard-checkpoint">
              <Icon name="close" size={12} /> DISCARD CHECKPOINT
            </NavButton>
          </section>
        )}

        <div className="fs-statusbar">
          <BezelBadges snapshot={s} actions={actions} className="is-inline" />
          <PromptBar
            actions={[
              { intent: 'move', label: 'SELECT' },
              { intent: 'tabs', label: focusInDeck ? 'PREVIEW LV' : 'COMPARE LV', keys: ['Q', 'E'] },
              { intent: 'confirm', label: focusInDeck ? 'LAUNCH' : 'CONFIRM' },
              { intent: 'alt', label: 'HANGAR', keys: ['H'] },
              { intent: 'alt2', label: coop ? '1P SOLO' : '2P CO-OP' },
            ]}
          />
        </div>
      </div>

      {sheet === 'options' && <OptionsOverlay snapshot={s} actions={actions} onClose={() => setSheet(null)} />}
      {sheet === 'controls' && <ControlsOverlay actions={actions} coop={coop} onClose={() => setSheet(null)} />}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Weapon launch card (5-column deck, Lv 1..6)
// ─────────────────────────────────────────────────────────────────────────────

function WeaponCard(p: {
  readonly weaponId: WeaponId;
  readonly index: number;
  readonly focused: boolean;
  readonly active: boolean;
  readonly primary: boolean;
  readonly blocked: boolean;
  readonly blockLabel: string;
  readonly pinnedLevel: PreviewLevel | null;
  readonly onPinnedLevelChange: (lv: PreviewLevel | null) => void;
  readonly reducedFlash: boolean;
  readonly nav: ReturnType<ReturnType<typeof useFocusNav>['getItemProps']>;
  readonly onHover: (on: boolean) => void;
  readonly onLaunch: () => void;
}) {
  const id = p.weaponId;
  const [lv, setLv] = useState<PreviewLevel>(1);
  const cur = weaponProfile(id, lv);
  const max = weaponProfile(id, 6);
  const ghost = (v: number, m: number): number | null => (lv < 6 && m > v ? m : null);
  const name = STRINGS_EN.weapons[id].name;
  const subtitle = WEAPON_SUBTITLE[id] ?? name.toUpperCase();
  const tradeoff = WEAPON_TRADEOFF_BADGE[id];
  const levelCue = p.focused
    ? p.pinnedLevel === null
      ? 'Q/E · LB/RB: AUTO'
      : `Q/E · LB/RB: LV ${p.pinnedLevel}`
    : null;
  return (
    <article
      className={cx('fs-wcard', `hue-${WEAPON_HUE[id]}`, p.active && 'is-active', p.primary && 'is-primary', p.blocked && 'is-blocked')}
      data-weapon={id}
      aria-label={name}
      onPointerEnter={() => p.onHover(true)}
      onPointerLeave={() => p.onHover(false)}
    >
      <header className="fs-wcard-head">
        <span className="fs-wcard-idx">{String(p.index + 1).padStart(2, '0')}</span>
        <span className="fs-wcard-titles">
          <h3 className="fs-wcard-name">{WEAPON_SHORT[id]}</h3>
          <span className="fs-wcard-full">{subtitle}</span>
        </span>
      </header>
      <ShotPatternPreview
        weaponId={id}
        level={1}
        active={p.active}
        autoMorph
        ambientCycle
        showLevelPills
        pinnedLevel={p.pinnedLevel}
        onPinnedLevelChange={p.onPinnedLevelChange}
        onLevelChange={setLv}
        reducedFlash={p.reducedFlash}
        levelCue={levelCue}
        className="fs-wcard-preview"
        testId={`preview-${id}`}
      />
      {tradeoff !== undefined && (
        <span
          className="fs-badge tone-crimson fs-hangar-tradeoff"
          data-testid={`weapon-tradeoff-${id}`}
          style={{
            alignSelf: 'stretch',
            justifyContent: 'center',
            whiteSpace: 'normal',
            textAlign: 'center',
            lineHeight: 1.2,
            padding: '2px 5px',
          }}
        >
          <Icon name="warning" size={10} /> {tradeoff}
        </span>
      )}
      <p className="fs-wcard-tagline">{WEAPON_TAGLINE[id]}</p>
      <div className="fs-wcard-bars">
        <StatBar label="REACH" value={cur.reachBars} preview={ghost(cur.reachBars, max.reachBars)} tone={WEAPON_HUE[id]} valueText={`${cur.reach.pct}%`} compact />
        <StatBar label="POWER" value={cur.powerBars} preview={ghost(cur.powerBars, max.powerBars)} tone={WEAPON_HUE[id]} compact />
        <StatBar label="CTRL" value={cur.controlBars} preview={ghost(cur.controlBars, max.controlBars)} tone={WEAPON_HUE[id]} compact />
      </div>
      <NavButton
        nav={p.nav}
        disabled={p.blocked}
        onActivate={p.onLaunch}
        className={cx('fs-wcard-launch', p.primary && !p.blocked && 'fs-btn-cta', p.blocked && 'is-disabled')}
        testId={`weapon-${id}`}
        ariaLabel={p.blocked ? `${name}: launch blocked, ${p.blockLabel.toLowerCase()}` : `Launch with ${name}`}
      >
        {p.blocked ? (
          <>
            <Icon name="warning" size={12} /> {p.blockLabel}
          </>
        ) : (
          <>
            <Icon name="play" size={12} /> LAUNCH
          </>
        )}
      </NavButton>
    </article>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Compact 44–48 px single-row bottom Hangar bar
// ─────────────────────────────────────────────────────────────────────────────

function HangarBar(p: {
  readonly snapshot: HudSnapshot;
  readonly nav: ReturnType<ReturnType<typeof useFocusNav>['getItemProps']>;
  readonly onOpen: () => void;
}) {
  const save = p.snapshot.saveV3;
  const lo = save.p1Loadout;
  const mirrorReady = p.snapshot.mirrorNodes.filter((n) => n.canAfford).length;
  const goal = mirrorReady === 0 ? nextUpgradeGoal(save, p.snapshot.mirrorNodes) : null;

  return (
    <section
      className={cx('fs-hangar-bar', mirrorReady > 0 && 'has-ready')}
      aria-label="Squadron Hangar bar"
      data-testid="hangar-bar"
    >
      <div className="fs-hangar-bar-item">
        <span className="fs-readout-label">SALVAGE</span>
        <CurrencyAmount amount={save.salvage} currency="salvage" testId="title-salvage" />
      </div>
      <span className="fs-hangar-bar-sep" aria-hidden="true" />
      <div className="fs-hangar-bar-item" data-testid="title-loadout-summary">
        <Icon name="airframe" size={13} />
        <b>{STRINGS_EN.airframes[lo.airframeId].name.toUpperCase()}</b>
      </div>
      <span className="fs-hangar-bar-sep" aria-hidden="true" />
      {mirrorReady > 0 ? (
        <span className="fs-ready-pill is-ready" data-testid="upgrades-ready" data-count={mirrorReady}>
          <Icon name="craft" size={12} /> {mirrorReady} MIRROR UPGRADE{mirrorReady === 1 ? '' : 'S'} READY
        </span>
      ) : (
        <span className="fs-ready-pill" data-testid="upgrades-ready" data-count={0}>
          {goal !== null ? (
            <>
              NEXT: {goal.name.toUpperCase()} · NEED {formatCount(goal.missing)}
            </>
          ) : (
            'MIRROR COMPLETE'
          )}
        </span>
      )}
      <NavButton nav={p.nav} onActivate={p.onOpen} className="fs-hangar-bar-cta" testId="open-hangar">
        <kbd>H</kbd> <Icon name="hangar" size={13} /> HANGAR
      </NavButton>
    </section>
  );
}
