// Fire Sharker v0.1 — Title / Quick-Sortie launcher (screen === 'title').
//
// Stencil marquee, P1 starter-weapon pick (launches immediately), checkpoint resume,
// Hangar entry, 1P/2P toggle with live co-op input validation and a controls legend.
// Single-cursor `useFocusNav` + mouse; every activation funnels through `onClick`.
import type { GameActions, HudSnapshot } from '@app/hudStore';
import type { WeaponId } from '@content/types';
import { STRINGS_EN } from '@content/strings.en';
import { useFocusNav } from '../nav/useFocusNav';
import { Badge, NavButton, cx, useClickOnConfirm } from '../kit';
import { WEAPON_HUE, WEAPON_ORDER, WEAPON_SHORT } from '../format';
import { BezelBadges } from '../hud/BezelBadges';
import { CoopInputWarning, isCoopInputBlocked } from './CoopInputWarning';

export interface WeaponSelectOverlayProps {
  readonly snapshot: HudSnapshot;
  readonly actions: GameActions;
}

const WEAPON_TAGLINE: Readonly<Record<WeaponId, string>> = {
  wpn_spread: 'WIDE FAN · CROWD CONTROL',
  wpn_flame: 'SHORT RANGE · HEAVY BURN',
  wpn_beam: 'FULL RANGE · FOCUSED',
};

export function WeaponSelectOverlay({ snapshot: s, actions }: WeaponSelectOverlayProps) {
  const coop = s.mode === 'coop';
  // Never launch into a broken 2P state: both pilots need distinct input sources first.
  const coopBlocked = isCoopInputBlocked(s.mode, s.coopInputStatus);
  const hasCheckpoint = s.hasResumableCheckpoint;
  const { containerRef, onConfirm } = useClickOnConfirm();

  // Index map: 0..2 weapons · 3 mode toggle · 4 hangar · [5 resume · 6 discard].
  const IDX_MODE = 3;
  const IDX_HANGAR = 4;
  const IDX_RESUME = 5;
  const IDX_DISCARD = 6;
  const itemCount = hasCheckpoint ? 7 : 5;
  const startWeapon = WEAPON_ORDER.indexOf(s.save.p1Loadout.primaryWeaponId);
  const nav = useFocusNav({
    itemCount,
    initialIndex: hasCheckpoint ? IDX_RESUME : Math.max(0, startWeapon),
    onConfirm,
    onFocusChange: () => actions.playUiCue('ui_nav'),
  });

  const launch = (weaponId: WeaponId): void => {
    if (coopBlocked) return;
    actions.playUiCue('ui_confirm');
    actions.startSortie({ mode: s.mode, p1PrimaryWeapon: weaponId });
  };

  return (
    <div className="fs-root fs-screen fs-title" ref={containerRef} data-testid="title-screen">
      <div className="fs-title-frame">
        <header className="fs-logo" aria-label="Fire Sharker">
          <span className="fs-logo-kicker">TACTICAL AIR SQUADRON · 19X9</span>
          <h1 className="fs-logo-main">
            <span>FIRE</span>
            <span>SHARKER</span>
          </h1>
          <span className="fs-logo-rule" aria-hidden="true" />
        </header>

        <section className="fs-title-section" aria-labelledby="ws-head">
          <h2 id="ws-head" className="fs-section-head">
            {coop ? 'CO-OP SORTIE' : 'SOLO SORTIE'} · SELECT 1P STARTER WEAPON
          </h2>
          <div className="fs-weapon-cards" role="group" aria-label="Starter weapon">
            {WEAPON_ORDER.map((id, i) => (
              <NavButton
                key={id}
                nav={nav.getItemProps(i, { disabled: coopBlocked })}
                disabled={coopBlocked}
                onActivate={() => launch(id)}
                className={cx('fs-weapon-card', `hue-${WEAPON_HUE[id]}`, coopBlocked && 'is-disabled')}
                testId={`weapon-${id}`}
                ariaLabel={coopBlocked ? `${STRINGS_EN.weapons[id].name}: launch blocked, need 2P input` : `Launch with ${STRINGS_EN.weapons[id].name}`}
              >
                <span className="fs-weapon-card-glyph" aria-hidden="true" data-weapon={id} />
                <span className="fs-weapon-card-name">{WEAPON_SHORT[id]}</span>
                <span className="fs-weapon-card-sub">{WEAPON_TAGLINE[id]}</span>
                <span className="fs-weapon-card-cta">{coopBlocked ? '⚠ NEED 2P INPUT' : '▶ LAUNCH'}</span>
              </NavButton>
            ))}
          </div>
        </section>

        <section className="fs-title-actions" aria-label="Sortie options">
          <NavButton
            nav={nav.getItemProps(IDX_MODE)}
            onActivate={() => {
              actions.playUiCue('ui_confirm');
              actions.setCoopMode(!coop);
            }}
            className="fs-mode-toggle"
            testId="mode-toggle"
            pressed={coop}
            ariaLabel={coop ? 'Mode: 2P co-op. Switch to 1P solo' : 'Mode: 1P solo. Switch to 2P co-op'}
          >
            <span className={cx('fs-seg', !coop && 'on')}>1P SOLO</span>
            <span className={cx('fs-seg is-p2', coop && 'on')}>2P CO-OP</span>
          </NavButton>
          <NavButton nav={nav.getItemProps(IDX_HANGAR)} onActivate={() => actions.openHangar()} className="fs-btn-wide" testId="open-hangar">
            ⚙ OPEN SQUADRON HANGAR
          </NavButton>
          {hasCheckpoint && (
            <>
              <NavButton nav={nav.getItemProps(IDX_RESUME)} onActivate={() => actions.resumeCheckpoint()} className="fs-btn-primary fs-btn-wide" testId="resume-checkpoint">
                ▶ RESUME CHECKPOINT
                {s.checkpointSectorId !== null && <small> · {STRINGS_EN.sectors[s.checkpointSectorId].name.toUpperCase()}</small>}
              </NavButton>
              <NavButton nav={nav.getItemProps(IDX_DISCARD)} onActivate={() => actions.discardCheckpoint()} className="fs-btn-danger" testId="discard-checkpoint">
                ✕ DISCARD CHECKPOINT
              </NavButton>
            </>
          )}
        </section>

        {coop && <CoopInputWarning status={s.coopInputStatus} />}

        <section className="fs-legend" aria-label="Controls">
          <div>
            <Badge tone="p1">1P KEYBOARD</Badge> ARROWS/WASD MOVE · Z/SPACE SHOT · X BOMB · SHIFT FOCUS · C SWAP · V AVIONICS · T AUTO · ESC PAUSE
          </div>
          <div>
            <Badge tone="neutral">GAMEPAD</Badge> D-PAD/STICK MOVE · A/RT SHOT · B BOMB · LB/LT FOCUS · RB/Y SWAP · SELECT AVIONICS · START PAUSE
          </div>
          {coop && (
            <div>
              <Badge tone="p2">2P</Badge> SECOND GAMEPAD (RECOMMENDED) · MENUS: IJKL MOVE · N CONFIRM · M BACK
            </div>
          )}
          <div className="fs-dim">MENUS: ARROWS/D-PAD NAVIGATE · ENTER/Z/A CONFIRM · Q/E LB/RB TABS</div>
        </section>
      </div>
      <BezelBadges snapshot={s} actions={actions} className="is-docked" />
    </div>
  );
}
