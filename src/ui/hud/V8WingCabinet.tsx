// Fire Sharker v0.8 (task p6, Wave A3) — Arcade Cabinet Wing Filler Modules.
// Arcade-cabinet side wing bay panels (unconditionally mounted on the v0.8 UI path).
// Pure decorative presentation (`aria-hidden="true"`, zero focusable elements) filling vertical cabinet
// bays beneath the last telemetry panel on the exact unified `--px` pixel grid. Radar & LED animations
// freeze static under reduced-motion / reduced-flash.
import type { WeaponId } from '@content/types';
import { cx } from '../kit';

const WING_SPEAKER_URL = new URL('../../../assets/ui/wing-speaker.png', import.meta.url).href;
const WING_AVIONICS_URL = new URL('../../../assets/ui/wing-avionics.png', import.meta.url).href;

export const WING_PLAQUE_URLS: Readonly<Record<WeaponId, string>> = {
  wpn_flamer: new URL('../../../assets/ui/wing-plaque-wpn_flamer.png', import.meta.url).href,
  wpn_spread: new URL('../../../assets/ui/wing-plaque-wpn_spread.png', import.meta.url).href,
  wpn_beam: new URL('../../../assets/ui/wing-plaque-wpn_beam.png', import.meta.url).href,
  wpn_seeker: new URL('../../../assets/ui/wing-plaque-wpn_seeker.png', import.meta.url).href,
  wpn_flame: new URL('../../../assets/ui/wing-plaque-wpn_flame.png', import.meta.url).href,
};

export interface V8WingCabinetProps {
  readonly side: 'left' | 'right';
  readonly coop: boolean;
  readonly bossActive: boolean;
  readonly weaponId?: WeaponId;
  readonly capacitorPct?: number;
  readonly capacitorLockout?: boolean;
  readonly shieldCharges?: number;
}

/** Decorative cabinet hardware bay filling spare wing space. */
export function V8WingCabinet({
  side,
  coop,
  bossActive,
  weaponId = 'wpn_flamer',
  capacitorPct = 0,
  capacitorLockout = false,
  shieldCharges = 0,
}: V8WingCabinetProps) {
  if (side === 'left') {
    const capReady = !capacitorLockout && capacitorPct >= 100;
    const capCharging = !capacitorLockout && !capReady && capacitorPct >= 50;
    const shieldLit = shieldCharges > 0;
    return (
      <div
        className={cx('fs-v8-wing-cab', 'is-left', coop && 'is-coop', bossActive && 'is-boss')}
        data-testid="v8-wing-cabinet-left"
        aria-hidden="true"
      >
        {!coop && (
          <>
            <div className="fs-v8-radar-panel">
              <div className="fs-v8-radar-head">
                <span className="fs-v8-radar-title">TACTICAL SCOPE</span>
                <span className={cx('fs-v8-radar-led', bossActive && 'is-alert')}>
                  {bossActive ? 'CONTACT' : 'SCAN'}
                </span>
              </div>
              <div className="fs-v8-radar-body">
                <div className="fs-v8-radar-scope">
                  <span className="fs-v8-radar-sweep" />
                  <span className="fs-v8-radar-blip is-b1" />
                  <span className="fs-v8-radar-blip is-b2" />
                  {bossActive && <span className="fs-v8-radar-blip is-boss-blip" />}
                </div>
                <div className="fs-v8-radar-meta">
                  <span>UNIT FS-08</span>
                  <span>GRID 270×360</span>
                  <span className={cx('fs-v8-radar-status', bossActive && 'is-alert')}>
                    {bossActive ? 'ALERT // BOSS' : 'AIRSPACE CLR'}
                  </span>
                </div>
              </div>
            </div>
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
}
