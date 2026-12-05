// Fire Sharker v0.2 — Title / Quick-Launch "FLIGHT DECK" (screen === 'title').
//
//   Top bar   : FIRE SHARKER stencil marquee · [OPTIONS] · [CONTROLS]
//   Mode row  : [ 1P SOLO | 2P CO-OP ] (single toggle) + inline 2P input warning   ← first interactive row
//   Deck      : 3 live Weapon Launch cards (ShotPatternPreview + REACH/POWER/CONTROL) + Squadron Hangar card
//   Checkpoint: [RESUME CHECKPOINT] [DISCARD] (when present)
//   Footer    : modality-aware PromptBar
//
// Zoned single-cursor nav (top ↕ mode ↕ deck ↕ checkpoint) — no global wrap teleports. Every
// activation funnels through `onClick`, so mouse, keyboard and gamepad share one code path.
import { useState } from 'react';
import type { GameActions, HudSnapshot } from '@app/hudStore';
import type { WeaponId } from '@content/types';
import { STRINGS_EN } from '@content/strings.en';
import { craftableNow, nextUpgradeGoal } from '../progressModel';
import { useFocusNav, type ZoneLinks } from '../nav/useFocusNav';
import { Badge, Icon, NavButton, PromptBar, cx, useClickOnConfirm } from '../kit';
import { WEAPON_HUE, WEAPON_ORDER, WEAPON_SHORT, WEAPON_TAGLINE, formatCount } from '../format';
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

const TITLE_ZONES: ZoneLinks = {
  top: { down: 'mode' },
  mode: { up: 'top', down: 'deck' },
  deck: { up: 'mode', down: 'checkpoint' },
  checkpoint: { up: 'deck' },
};

// Index map: 0..2 weapons · 3 hangar · 4 mode · 5 options · 6 controls · [7 resume · 8 discard].
/**
 * Card subtitle under the short name. Defaults to the full weapon name; Shark Fire's full name equals its
 * short name, so it gets a distinct descriptor instead of repeating "SHARK FIRE" under "SHARK FIRE".
 */
const WEAPON_SUBTITLE: Partial<Readonly<Record<WeaponId, string>>> = { wpn_flame: 'MULTI-PLUME TORRENT' };

const IDX_HANGAR = 3;
const IDX_MODE = 4;
const IDX_OPTIONS = 5;
const IDX_CONTROLS = 6;
const IDX_RESUME = 7;
const IDX_DISCARD = 8;

type Sheet = 'options' | 'controls' | null;

export function WeaponSelectOverlay({ snapshot: s, actions }: WeaponSelectOverlayProps) {
  const coop = s.mode === 'coop';
  // Never launch into a broken 2P state: both pilots need distinct input sources first.
  const coopBlocked = isCoopInputBlocked(s.mode, s.coopInputStatus);
  const hasCheckpoint = s.hasResumableCheckpoint;
  const [sheet, setSheet] = useState<Sheet>(null);
  const [hover, setHover] = useState<number | null>(null);
  const { containerRef, onConfirm } = useClickOnConfirm();

  const lastWeapon = Math.max(0, WEAPON_ORDER.indexOf(s.save.p1Loadout.primaryWeaponId));
  const toggleMode = (): void => {
    actions.playUiCue('ui_confirm');
    actions.setCoopMode(!coop);
  };
  const nav = useFocusNav({
    itemCount: hasCheckpoint ? 9 : 7,
    enabled: sheet === null,
    initialIndex: hasCheckpoint ? IDX_RESUME : lastWeapon,
    zoneLinks: TITLE_ZONES,
    onConfirm,
    onAlt2: toggleMode,
    onBlocked: () => actions.playUiCue('ui_error'),
    onFocusChange: () => actions.playUiCue('ui_nav'),
  });

  const launch = (weaponId: WeaponId): void => {
    if (coopBlocked) return;
    actions.playUiCue('ui_confirm');
    actions.startSortie({ mode: s.mode, p1PrimaryWeapon: weaponId });
  };
  const openSheet = (next: Sheet): void => {
    actions.playUiCue('ui_confirm');
    setSheet(next);
  };

  const focusInDeck = nav.focusedIndex <= 2;
  const primaryWeapon = hasCheckpoint ? -1 : focusInDeck ? nav.focusedIndex : lastWeapon;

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
          <span className="fs-kicker">SORTIE MODE</span>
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
          {coop ? (
            <CoopInputWarning status={s.coopInputStatus} />
          ) : (
            <span className="fs-dim fs-title-mode-hint">SELECT A STARTER WEAPON TO LAUNCH SECTOR 1 · UPGRADE IN THE HANGAR</span>
          )}
          {coop && !coopBlocked && (
            <Badge tone="emerald" className="fs-title-mode-ok">
              2P READY · {s.coopInputStatus.p1Source.toUpperCase()} + {(s.coopInputStatus.p2Source ?? '').toUpperCase()}
            </Badge>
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
              blocked={coopBlocked}
              nav={nav.getItemProps(i, { zone: 'deck', disabled: coopBlocked })}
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
            <NavButton nav={nav.getItemProps(IDX_RESUME, { zone: 'checkpoint' })} onActivate={() => actions.resumeCheckpoint()} className="fs-btn-cta" testId="resume-checkpoint">
              <Icon name="play" size={12} /> RESUME CHECKPOINT
              {s.checkpointSectorId !== null && <small> · {STRINGS_EN.sectors[s.checkpointSectorId].name.toUpperCase()}</small>}
            </NavButton>
            <NavButton nav={nav.getItemProps(IDX_DISCARD, { zone: 'checkpoint' })} onActivate={() => actions.discardCheckpoint()} className="fs-btn-danger" testId="discard-checkpoint">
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
        ariaLabel={p.blocked ? `${name}: launch blocked, need 2P input` : `Launch with ${name}`}
      >
        {p.blocked ? (
          <>
            <Icon name="warning" size={12} /> NEED 2P INPUT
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
