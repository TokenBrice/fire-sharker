// Fire Sharker v0.8 (task p6, Wave A3) — Arcade Cabinet Wing Filler Modules.
// Arcade-cabinet side wing bay panels (unconditionally mounted on the v0.8 UI path).
// Pure decorative presentation (`aria-hidden="true"`, zero focusable elements) filling vertical cabinet
// bays beneath the last telemetry panel on the exact unified `--px` pixel grid. Radar & LED animations
// freeze static under reduced-motion / reduced-flash.
import { memo } from 'react';
import type { HudSnapshot } from '@app/hudStore';
import { STRINGS_EN } from '@content/strings.en';
import type { BossId, WeaponId } from '@content/types';
import { WEAPON_PLANES } from '@content/weaponPlanes';
import { CHAKRAM_TEMPO_MAX_STACKS } from '@sim/constants';
import { cx } from '../kit';

const WING_SPEAKER_URL = new URL('../../../assets/ui/wing-speaker.png', import.meta.url).href;
const WING_AVIONICS_URL = new URL('../../../assets/ui/wing-avionics.png', import.meta.url).href;

export type BossDossierId = BossId | 'boss_c1_heavy_tank';

/** All 20 bespoke 64x40 Boss WARNING! Tactical Dossier Portraits (10 Core + 10 Classic). */
export const BOSS_DOSSIER_URLS: Readonly<Record<BossDossierId, string>> = {
  boss_s1_colossus: new URL('../../../assets/ui/bosses/dossier_boss_s1_colossus.png', import.meta.url).href,
  boss_s2_dreadnought: new URL('../../../assets/ui/bosses/dossier_boss_s2_dreadnought.png', import.meta.url).href,
  boss_s3_rail_fortress: new URL('../../../assets/ui/bosses/dossier_boss_s3_rail_fortress.png', import.meta.url).href,
  boss_s4_twin_leviathan: new URL('../../../assets/ui/bosses/dossier_boss_s4_twin_leviathan.png', import.meta.url).href,
  boss_s5_cryo_carrier: new URL('../../../assets/ui/bosses/dossier_boss_s5_cryo_carrier.png', import.meta.url).href,
  boss_s6_otakebi: new URL('../../../assets/ui/bosses/dossier_boss_s6_otakebi.png', import.meta.url).href,
  boss_s7_magma_behemoth: new URL('../../../assets/ui/bosses/dossier_boss_s7_magma_behemoth.png', import.meta.url).href,
  boss_s8_storm_kraken: new URL('../../../assets/ui/bosses/dossier_boss_s8_storm_kraken.png', import.meta.url).href,
  boss_s9_aegis_monolith: new URL('../../../assets/ui/bosses/dossier_boss_s9_aegis_monolith.png', import.meta.url).href,
  boss_s10_crimson_sovereign: new URL('../../../assets/ui/bosses/dossier_boss_s10_crimson_sovereign.png', import.meta.url).href,
  boss_c1_heavy_tank: new URL('../../../assets/ui/bosses/dossier_boss_c1_heavy_tank.png', import.meta.url).href,
  boss_c2_gantry: new URL('../../../assets/ui/bosses/dossier_boss_c2_gantry.png', import.meta.url).href,
  boss_c3_battleship: new URL('../../../assets/ui/bosses/dossier_boss_c3_battleship.png', import.meta.url).href,
  boss_c4_rail_dome: new URL('../../../assets/ui/bosses/dossier_boss_c4_rail_dome.png', import.meta.url).href,
  boss_c5_hover_tank: new URL('../../../assets/ui/bosses/dossier_boss_c5_hover_tank.png', import.meta.url).href,
  boss_c6_super_bomber: new URL('../../../assets/ui/bosses/dossier_boss_c6_super_bomber.png', import.meta.url).href,
  boss_c7_bomber_trio: new URL('../../../assets/ui/bosses/dossier_boss_c7_bomber_trio.png', import.meta.url).href,
  boss_c8_carrier: new URL('../../../assets/ui/bosses/dossier_boss_c8_carrier.png', import.meta.url).href,
  boss_c9_hovercraft_trio: new URL('../../../assets/ui/bosses/dossier_boss_c9_hovercraft_trio.png', import.meta.url).href,
  boss_c10_mega_fortress: new URL('../../../assets/ui/bosses/dossier_boss_c10_mega_fortress.png', import.meta.url).href,
};

export interface ActiveBossDossier {
  readonly bossId: BossDossierId;
  readonly name: string;
  readonly warning: boolean;
}

/** Resolves the active boss tactical dossier for left-wing presentation (zero playfield obstruction). */
export function resolveActiveBossDossier(
  s: Pick<HudSnapshot, 'boss' | 'banner' | 'sectorId' | 'eliteActive'>,
): ActiveBossDossier | null {
  if ((s.boss.active || s.boss.warningBannerTicks > 0) && s.boss.bossId !== null) {
    return {
      bossId: s.boss.bossId,
      name: (STRINGS_EN.bosses[s.boss.bossId]?.name ?? s.boss.bossId).toUpperCase(),
      warning: s.boss.warningBannerTicks > 0 || s.banner?.kind === 'boss_warning',
    };
  }
  // The C1 tank is an elite, not a boss, so its card stays up for the fight that follows the caution banner.
  const caution = s.banner?.kind === 'miniboss_caution';
  if (s.sectorId === 'classic_s1' && (caution || s.eliteActive)) {
    return {
      bossId: 'boss_c1_heavy_tank',
      name: 'HEAVY SUPER-TANK',
      warning: caution,
    };
  }
  return null;
}

export const WING_PLAQUE_URLS: Readonly<Record<WeaponId, string>> = {
  wpn_flamer: new URL('../../../assets/ui/wing-plaque-wpn_flamer.png', import.meta.url).href,
  wpn_spread: new URL('../../../assets/ui/wing-plaque-wpn_spread.png', import.meta.url).href,
  wpn_beam: new URL('../../../assets/ui/wing-plaque-wpn_beam.png', import.meta.url).href,
  wpn_seeker: new URL('../../../assets/ui/wing-plaque-wpn_seeker.png', import.meta.url).href,
  wpn_flame: new URL('../../../assets/ui/wing-plaque-wpn_flame.png', import.meta.url).href,
  wpn_chakram: new URL('../../../assets/ui/wing-plaque-wpn_chakram.png', import.meta.url).href,
};

export interface V8WingCabinetProps {
  readonly side: 'left' | 'right';
  readonly coop: boolean;
  /** Left wing only. */
  readonly bossActive?: boolean;
  readonly eliteAlert?: boolean;
  readonly weaponId?: WeaponId;
  readonly capacitorPct?: number;
  readonly capacitorLockout?: boolean;
  readonly shieldCharges?: number;
  readonly kineticTempo?: number;
  readonly bossDossierId?: BossDossierId | null;
  readonly bossDossierName?: string | null;
  readonly bossWarning?: boolean;
}

/** Decorative cabinet hardware bay filling spare wing space. */
export const V8WingCabinet = memo(function V8WingCabinet({
  side,
  coop,
  bossActive = false,
  eliteAlert = false,
  weaponId = 'wpn_flamer',
  capacitorPct = 0,
  capacitorLockout = false,
  shieldCharges = 0,
  kineticTempo = 0,
  bossDossierId = null,
  bossDossierName = null,
  bossWarning = false,
}: V8WingCabinetProps) {
  if (side === 'left') {
    const capReady = !capacitorLockout && capacitorPct >= 100;
    const capCharging = !capacitorLockout && !capReady && capacitorPct >= 50;
    const shieldLit = shieldCharges > 0;
    const showDossier = !coop && bossDossierId !== null;
    const alertActive = bossActive || bossWarning;
    const unitCode = WEAPON_PLANES[weaponId].code;
    const tempoStacks = Math.max(0, Math.min(CHAKRAM_TEMPO_MAX_STACKS, Math.floor(kineticTempo)));
    return (
      <div
        className={cx('fs-v8-wing-cab', 'is-left', coop && 'is-coop', alertActive && 'is-boss', showDossier && 'has-dossier')}
        data-testid="v8-wing-cabinet-left"
        aria-hidden="true"
      >
        {!coop && (
          <>
            {showDossier ? (
              <div
                className={cx('fs-v8-radar-panel fs-r2-boss-dossier', bossWarning && 'is-warning')}
                data-testid="v8-boss-dossier"
                data-boss-id={bossDossierId}
                data-warning={bossWarning ? 'true' : 'false'}
              >
                <div className="fs-v8-radar-head">
                  <span className="fs-v8-radar-title fs-r2-dossier-tag">
                    {bossWarning ? 'WARNING // TARGET LOCKED' : 'TARGET LOCKED'}
                  </span>
                  <span className="fs-v8-radar-led is-alert">BOSS</span>
                </div>
                <div className="fs-r2-dossier-body">
                  <div className="fs-r2-dossier-frame">
                    <img
                      className="fs-r2-dossier-img"
                      src={BOSS_DOSSIER_URLS[bossDossierId]}
                      alt=""
                      width={64}
                      height={40}
                      decoding="async"
                    />
                  </div>
                  <div className="fs-r2-dossier-name" data-testid="v8-boss-dossier-name">
                    {bossDossierName ?? bossDossierId.toUpperCase()}
                  </div>
                </div>
              </div>
            ) : (
              <div className={cx('fs-v8-radar-panel', eliteAlert && !bossActive && 'is-caution')}>
                <div className="fs-v8-radar-head">
                  <span className="fs-v8-radar-title">TACTICAL SCOPE</span>
                  <span className={cx('fs-v8-radar-led', (bossActive || eliteAlert) && 'is-alert', eliteAlert && !bossActive && 'is-caution')}>
                    {bossActive || eliteAlert ? 'CONTACT' : 'SCAN'}
                  </span>
                </div>
                <div className="fs-v8-radar-body">
                  <div className="fs-v8-radar-scope">
                    <span className="fs-v8-radar-sweep" />
                    <span className="fs-v8-radar-blip is-b1" />
                    <span className="fs-v8-radar-blip is-b2" />
                    {(bossActive || eliteAlert) && (
                      <span className={cx('fs-v8-radar-blip is-boss-blip', eliteAlert && !bossActive && 'is-caution')} />
                    )}
                  </div>
                  <div className="fs-v8-radar-meta">
                    <span>UNIT {unitCode}</span>
                    <span>GRID 270×360</span>
                    <span className={cx('fs-v8-radar-status', (bossActive || eliteAlert) && 'is-alert', eliteAlert && !bossActive && 'is-caution')}>
                      {bossActive ? 'ALERT // BOSS' : eliteAlert ? 'CAUTION // ELITE' : 'AIRSPACE CLR'}
                    </span>
                  </div>
                </div>
              </div>
            )}
            <div
              className={cx(
                'fs-v8-plaque-wrap',
                `is-${weaponId}`,
                bossActive && 'is-boss',
                capReady && 'is-cap-ready',
                shieldLit && 'is-shield-up',
              )}
              data-testid="v8-wing-plaque"
              data-weapon={weaponId}
              data-cap-ready={capReady ? 'true' : 'false'}
              data-boss-alert={bossActive ? 'true' : 'false'}
            >
              <img
                className="fs-v8-cab-plate is-emblem is-plaque"
                src={WING_PLAQUE_URLS[weaponId]}
                alt=""
                width={144}
                height={56}
                decoding="async"
              />
              <span className="fs-v8-plaque-leds">
                <span className={cx('fs-v8-plaque-led is-cap', capReady && 'is-on', capCharging && 'is-charging', capacitorLockout && 'is-locked')} />
                <span className={cx('fs-v8-plaque-led is-shield', shieldLit && 'is-on')} />
                <span className={cx('fs-v8-plaque-led is-boss-led', bossActive && 'is-alert')} />
              </span>
            </div>
            {weaponId === 'wpn_chakram' && (
              <div
                className={cx('fs-v8-wing-tempo', tempoStacks >= CHAKRAM_TEMPO_MAX_STACKS && 'is-max')}
                data-testid="v8-wing-tempo"
                data-tempo={tempoStacks}
              >
                <span className="fs-v8-wing-tempo-label">TEMPO</span>
                <span className="fs-v8-wing-tempo-pips">
                  {Array.from({ length: CHAKRAM_TEMPO_MAX_STACKS }, (_, idx) => (
                    <i key={idx} className={idx < tempoStacks ? 'is-on' : undefined} />
                  ))}
                </span>
                <span className="fs-v8-wing-tempo-val">{tempoStacks}/{CHAKRAM_TEMPO_MAX_STACKS}</span>
              </div>
            )}
          </>
        )}
        <img
          className="fs-v8-cab-plate is-speaker"
          src={WING_SPEAKER_URL}
          alt=""
          width={144}
          height={52}
          decoding="async"
        />
      </div>
    );
  }

  return (
    <div
      className={cx('fs-v8-wing-cab', 'is-right', coop && 'is-coop')}
      data-testid="v8-wing-cabinet-right"
      aria-hidden="true"
    >
      <img
        className="fs-v8-cab-plate is-avionics"
        src={WING_AVIONICS_URL}
        alt=""
        width={144}
        height={58}
        decoding="async"
      />
      {!coop && (
        <img
          className="fs-v8-cab-plate is-speaker"
          src={WING_SPEAKER_URL}
          alt=""
          width={144}
          height={52}
          decoding="async"
        />
      )}
    </div>
  );
});
