// Fire Sharker v1.0 — Title / Quick-Launch "FLIGHT DECK" (screen === 'title').
//
//   Top bar   : FIRE SHARKER stencil marquee · [OPTIONS] · [CONTROLS]
//   Mode row  : [ 1P SOLO | 2P CO-OP ] · [ CAMPAIGN | DROP-IN | BOSS PRACTICE ] + conditional sub-picker
//   Deck      : 3 live Weapon Launch cards (ShotPatternPreview + REACH/POWER/CONTROL) + Squadron Hangar card
//   Checkpoint: [RESUME CHECKPOINT] [DISCARD] (when present)
//   Footer    : modality-aware PromptBar
//
// Zoned single-cursor nav (top ↕ mode ↕ submode ↕ deck ↕ checkpoint) — no global wrap teleports.
// Every activation funnels through `onClick`, so mouse, keyboard and gamepad share one code path.
import { useLayoutEffect, useRef, useState } from 'react';
import type { GameActions, HudSnapshot, SortieSelection } from '@app/hudStore';
import type { BossId, SortieKind, WeaponId } from '@content/types';
import { STRINGS_EN } from '@content/strings.en';
import { THREAT_RANKS, type ThreatRank } from '@content/threatRanks';
import { practicePerksForRank } from '@content/unlockRules';
import { craftableNow, nextUpgradeGoal } from '../progressModel';
import { useFocusNav, type ZoneLinks } from '../nav/useFocusNav';
import { Badge, Icon, NavButton, PromptBar, cx, useClickOnConfirm } from '../kit';
import { WEAPON_HUE, WEAPON_ORDER, WEAPON_SHORT, WEAPON_TAGLINE, formatCount, formatMultiplier } from '../format';
import { BezelBadges } from '../hud/BezelBadges';
import { ShotPatternPreview } from '../viz/ShotPatternPreview';
import { ShipSchematic, type SocketId, type SocketState } from '../viz/ShipSchematic';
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
  top: { down: 'mode' },
  mode: { up: 'top', down: 'submode' },
  submode: { up: 'mode', down: 'deck' },
  deck: { up: 'submode', down: 'checkpoint' },
  checkpoint: { up: 'deck' },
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
 * Card subtitle under the short name. Defaults to the full weapon name; Shark Fire's full name equals its
 * short name, so it gets a distinct descriptor instead of repeating "SHARK FIRE" under "SHARK FIRE".
 */
const WEAPON_SUBTITLE: Partial<Readonly<Record<WeaponId, string>>> = { wpn_flame: 'MULTI-PLUME TORRENT' };

// Stable base index map: 0..2 weapons · 3 hangar · 4 mode · 5 options · 6 controls
// · 7..9 sortie type · 10..10+subItemCount-1 conditional sub-picker pills
// · [idxResume · idxDiscard] optional checkpoint controls (always trailing so discarding never leaves holes).
const IDX_HANGAR = 3;
const IDX_MODE = 4;
const IDX_OPTIONS = 5;
const IDX_CONTROLS = 6;
const IDX_SORTIE_BASE = 7;
const IDX_SUB_BASE = 10;

type Sheet = 'options' | 'controls' | null;

export function WeaponSelectOverlay({ snapshot: s, actions }: WeaponSelectOverlayProps) {
  const save = s.save;
  const coop = s.mode === 'coop';
  // Never launch into a broken 2P state: both pilots need distinct input sources first.
  const coopBlocked = isCoopInputBlocked(s.mode, s.coopInputStatus);
  const hasCheckpoint = s.hasResumableCheckpoint;
  const [sheet, setSheet] = useState<Sheet>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [sortieKind, setSortieKind] = useState<SortieKind>('campaign');
  const [threatRank, setThreatRank] = useState<ThreatRank>(0);
  const [dropInAct, setDropInAct] = useState<2 | 3>(2);
  const [practiceBoss, setPracticeBoss] = useState<BossId | null>(null);
  const [practicePhase, setPracticePhase] = useState<1 | 2 | 3>(1);
  const [practiceWeaponLv, setPracticeWeaponLv] = useState<3 | 4>(3);
  const { containerRef, onConfirm } = useClickOnConfirm();

  const unlockedBosses = BOSS_ORDER.filter((id) => save.unlockedBossPractice.includes(id));
  const selectedBoss: BossId | null =
    practiceBoss !== null && unlockedBosses.includes(practiceBoss) ? practiceBoss : (unlockedBosses[0] ?? null);
  const perks = practicePerksForRank(save.squadronRank);
  const effectivePhase: 1 | 2 | 3 = perks.phaseSelect ? practicePhase : 1;
  const effectiveWeaponLv: 3 | 4 = perks.level4Toggle ? practiceWeaponLv : 3;

  const dropInAct2Unlocked = save.unlockedActCiphers >= 1;
  const dropInAct3Unlocked = save.unlockedActCiphers >= 2;
  const dropInUnlocked = dropInAct2Unlocked;
  const bossPracticeUnlocked = unlockedBosses.length > 0;

  // Determine whether the active sortie configuration is valid and launchable.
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

  // Count conditional sub-picker focus items.
  const showCampaignSub = sortieKind === 'campaign' && save.threatRankUnlocked;
  const showDropInSub = sortieKind === 'drop_in';
  const showPracticeSub = sortieKind === 'boss_practice' && bossPracticeUnlocked;
  const subItemCount = showCampaignSub
    ? THREAT_RANKS.length
    : showDropInSub
      ? 2
      : showPracticeSub
        ? unlockedBosses.length + 3 + 2
        : 0;

  const subEnd = IDX_SUB_BASE + subItemCount;
  const idxResume = subEnd;
  const idxDiscard = subEnd + 1;

  const lastWeapon = Math.max(0, WEAPON_ORDER.indexOf(save.p1Loadout.primaryWeaponId));
  const toggleMode = (): void => {
    actions.playUiCue('ui_confirm');
    actions.setCoopMode(!coop);
  };
  const nav = useFocusNav({
    itemCount: subEnd + (hasCheckpoint ? 2 : 0),
    enabled: sheet === null,
    initialIndex: hasCheckpoint ? idxResume : lastWeapon,
    zoneLinks: TITLE_ZONES,
    onConfirm,
    onAlt2: toggleMode,
    onBlocked: () => actions.playUiCue('ui_error'),
    onFocusChange: () => actions.playUiCue('ui_nav'),
  });

  const { focusedIndex, setFocusedIndex, resetZoneMemory } = nav;
  const prevHasCheckpoint = useRef(hasCheckpoint);
  useLayoutEffect(() => {
    const wasCheckpoint = prevHasCheckpoint.current;
    prevHasCheckpoint.current = hasCheckpoint;
    if (wasCheckpoint && !hasCheckpoint) {
      resetZoneMemory('checkpoint');
      if (focusedIndex >= subEnd) {
        setFocusedIndex(launchBlocked ? IDX_HANGAR : lastWeapon);
      }
    }
  }, [hasCheckpoint, focusedIndex, subEnd, launchBlocked, lastWeapon, setFocusedIndex, resetZoneMemory]);

  const prevSortieKind = useRef(sortieKind);
  useLayoutEffect(() => {
    if (prevSortieKind.current !== sortieKind) {
      prevSortieKind.current = sortieKind;
      resetZoneMemory('submode');
      resetZoneMemory('checkpoint');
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
        phase: effectivePhase,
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

  const focusInDeck = nav.focusedIndex <= 2;
  const primaryWeapon = hasCheckpoint ? -1 : focusInDeck ? nav.focusedIndex : lastWeapon;
  const activeThreatDef = THREAT_RANKS[threatRank];

  let subCursor = IDX_SUB_BASE;

  return (
    <div className={cx('fs-root fs-screen fs-shell fs-title', coop && 'is-coop')} data-testid="title-screen">
      <div className="fs-frame" ref={containerRef}>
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
                    nav={nav.getItemProps(IDX_SORTIE_BASE + idx, { zone: 'mode' })}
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

            {coop ? (
              <CoopInputWarning status={s.coopInputStatus} />
            ) : sortieKind === 'campaign' && !save.threatRankUnlocked ? (
              <span className="fs-dim fs-title-mode-hint">SELECT A STARTER WEAPON · SECTORS 1–6</span>
            ) : null}
            {coop && !coopBlocked && (
              <Badge tone="emerald" className="fs-title-mode-ok">
                2P READY · {s.coopInputStatus.p1Source.toUpperCase()} + {(s.coopInputStatus.p2Source ?? '').toUpperCase()}
              </Badge>
            )}
          </div>

          {/* Conditional compact sub-picker strip (mounted ONLY when needed inside fs-title-mode) */}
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
                      {act === 2 ? 'ACT II · S3' : 'ACT III · S5'}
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
                  'START LV 3 · MAX LV 3 · 50% SALVAGE & XP'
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
                  const locked = ph > 1 && !perks.phaseSelect;
                  const selected = effectivePhase === ph;
                  return (
                    <NavButton
                      key={ph}
                      nav={nav.getItemProps(idx, { zone: 'submode' })}
                      disabled={locked}
                      pressed={selected}
                      className={cx('fs-sub-pill', selected && 'is-active', locked && 'is-locked')}
                      testId={`practice-phase-${ph}`}
                      ariaLabel={locked ? `Phase ${ph} (locked: requires Squadron Rank 2)` : `Phase ${ph}`}
                      onDisabledActivate={() => actions.playUiCue('ui_error')}
                      onActivate={() => {
                        actions.playUiCue('ui_confirm');
                        setPracticePhase(ph);
                      }}
                    >
                      {locked && <Icon name="lock" size={11} />}
                      PH {ph}
                      {locked && ' (R2)'}
                    </NavButton>
                  );
                })}
              </div>
              <span className="fs-readout-label">WPN</span>
              <div className="fs-sortie-sub-pills">
                {([3, 4] as const).map((lv) => {
                  const idx = subCursor++;
                  const locked = lv === 4 && !perks.level4Toggle;
                  const selected = effectiveWeaponLv === lv;
                  return (
                    <NavButton
                      key={lv}
                      nav={nav.getItemProps(idx, { zone: 'submode' })}
                      disabled={locked}
                      pressed={selected}
                      className={cx('fs-sub-pill', selected && 'is-active', locked && 'is-locked')}
                      testId={`practice-lv-${lv}`}
                      ariaLabel={locked ? 'Weapon Level 4 (locked: requires Squadron Rank 4)' : `Weapon Level ${lv}`}
                      onDisabledActivate={() => actions.playUiCue('ui_error')}
                      onActivate={() => {
                        actions.playUiCue('ui_confirm');
                        setPracticeWeaponLv(lv);
                      }}
                    >
                      {locked && <Icon name="lock" size={11} />}
                      LV {lv}
                      {locked && ' (R4)'}
                    </NavButton>
                  );
                })}
              </div>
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
              active={nav.focusedIndex === i || hover === i}
              primary={primaryWeapon === i}
              blocked={launchBlocked}
              blockLabel={coopBlocked ? 'NEED 2P INPUT' : 'MODE LOCKED'}
              nav={nav.getItemProps(i, { zone: 'deck', disabled: launchBlocked })}
              onHover={(on) => setHover((h) => (on ? i : h === i ? null : h))}
              onLaunch={() => launch(id)}
            />
          ))}
          <HangarCard snapshot={s} nav={nav.getItemProps(IDX_HANGAR, { zone: 'deck' })} onOpen={() => actions.openHangar()} />
        </section>

        {hasCheckpoint && (
          <section className="fs-checkpoint" aria-label="Checkpoint">
            <span className="fs-checkpoint-tag">
              <Icon name="star" size={12} /> CHECKPOINT BANKED
            </span>
            <NavButton nav={nav.getItemProps(idxResume, { zone: 'checkpoint' })} onActivate={() => actions.resumeCheckpoint()} className="fs-btn-cta" testId="resume-checkpoint">
              <Icon name="play" size={12} /> RESUME CHECKPOINT
              {s.checkpointSectorId !== null && <small> · {STRINGS_EN.sectors[s.checkpointSectorId].name.toUpperCase()}</small>}
            </NavButton>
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
              { intent: 'confirm', label: nav.focusedIndex <= 2 ? 'LAUNCH' : 'CONFIRM' },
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
// Weapon launch card
// ─────────────────────────────────────────────────────────────────────────────

function WeaponCard(p: {
  readonly weaponId: WeaponId;
  readonly index: number;
  readonly active: boolean;
  readonly primary: boolean;
  readonly blocked: boolean;
  readonly blockLabel: string;
  readonly nav: ReturnType<ReturnType<typeof useFocusNav>['getItemProps']>;
  readonly onHover: (on: boolean) => void;
  readonly onLaunch: () => void;
}) {
  const id = p.weaponId;
  const [lv, setLv] = useState<PreviewLevel>(1);
  const cur = weaponProfile(id, lv);
  const max = weaponProfile(id, 4);
  const ghost = (v: number, m: number): number | null => (lv < 4 && m > v ? m : null);
  const name = STRINGS_EN.weapons[id].name;
  const subtitle = WEAPON_SUBTITLE[id] ?? name.toUpperCase();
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
        showLevelPills
        onLevelChange={setLv}
        className="fs-wcard-preview"
        testId={`preview-${id}`}
      />
      <p className="fs-wcard-tagline">{WEAPON_TAGLINE[id]}</p>
      <div className="fs-wcard-bars">
        <StatBar label="REACH" value={cur.reachBars} preview={ghost(cur.reachBars, max.reachBars)} tone={WEAPON_HUE[id]} valueText={`${cur.reach.pct}%`} compact />
        <StatBar label="POWER" value={cur.powerBars} preview={ghost(cur.powerBars, max.powerBars)} tone={WEAPON_HUE[id]} compact />
        <StatBar label="CONTROL" value={cur.controlBars} preview={ghost(cur.controlBars, max.controlBars)} tone={WEAPON_HUE[id]} compact />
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
// Squadron Hangar card
// ─────────────────────────────────────────────────────────────────────────────

function HangarCard(p: {
  readonly snapshot: HudSnapshot;
  readonly nav: ReturnType<ReturnType<typeof useFocusNav>['getItemProps']>;
  readonly onOpen: () => void;
}) {
  const save = p.snapshot.save;
  const ready = craftableNow(save);
  const goal = ready.length === 0 ? nextUpgradeGoal(save) : null;
  const lo = save.p1Loadout;
  const sockets: Partial<Record<SocketId, SocketState>> = {
    primary: { filled: true, label: WEAPON_SHORT[lo.primaryWeaponId], tone: WEAPON_HUE[lo.primaryWeaponId] },
    secondary: lo.secondaryWeaponId !== null ? { filled: true, label: WEAPON_SHORT[lo.secondaryWeaponId], tone: WEAPON_HUE[lo.secondaryWeaponId] } : { filled: false },
    shield_core: { filled: lo.modules.shield_core !== null },
    wingman: { filled: lo.modules.wingman !== null },
    ordnance: { filled: lo.modules.ordnance !== null },
    avionics: { filled: lo.modules.avionics !== null },
  };
  return (
    <article className={cx('fs-hcard', ready.length > 0 && 'has-ready')} aria-label="Squadron hangar">
      <header className="fs-wcard-head">
        <span className="fs-wcard-idx">
          <Icon name="hangar" size={14} />
        </span>
        <span className="fs-wcard-titles">
          <h3 className="fs-wcard-name">HANGAR</h3>
          <span className="fs-wcard-full">RANK {String(save.squadronRank).padStart(2, '0')} · {STRINGS_EN.airframes[lo.airframeId].name.toUpperCase()}</span>
        </span>
      </header>
      <div className="fs-hcard-ship">
        <ShipSchematic airframeId={lo.airframeId} sockets={sockets} compact />
      </div>
      <div className="fs-hcard-wallet">
        <span className="fs-hcard-bal">
          <span className="fs-readout-label">SALVAGE</span>
          <CurrencyAmount amount={save.salvage} currency="salvage" testId="title-salvage" />
        </span>
        <span className="fs-hcard-bal">
          <span className="fs-readout-label">FRAGMENTS</span>
          <CurrencyAmount amount={save.blueprintFragments} currency="fragments" testId="title-fragments" />
        </span>
      </div>
      {ready.length > 0 ? (
        <span className="fs-ready-pill is-ready" data-testid="upgrades-ready" data-count={ready.length}>
          <Icon name="craft" size={12} /> {ready.length} UPGRADE{ready.length === 1 ? '' : 'S'} READY
        </span>
      ) : (
        <span className="fs-ready-pill" data-testid="upgrades-ready" data-count={0}>
          {goal !== null ? (
            <>
              NEXT: {goal.name.toUpperCase()} · NEED {formatCount(goal.missing)}
            </>
          ) : (
            'ALL UPGRADES CRAFTED'
          )}
        </span>
      )}
      <NavButton nav={p.nav} onActivate={p.onOpen} className="fs-hcard-open" testId="open-hangar">
        <Icon name="hangar" size={14} /> OPEN SQUADRON HANGAR
      </NavButton>
    </article>
  );
}
