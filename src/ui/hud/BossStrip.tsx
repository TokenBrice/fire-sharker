// Slim in-field boss bar and its banners (owner decision D11): the only HUD drawn over the playfield canvas.
import { memo } from 'react';
import type { BossHudSnapshot, HudSnapshot } from '@app/hudStore';
import { STRINGS_EN } from '@content/strings.en';
import { Badge, Gauge, Icon, cx } from '../kit';
import { formatCountdown, ratioPercent } from '../format';

function defaultBannerCaption(banner: HudSnapshot['banner'], bossWarning: boolean, classic: boolean): string | null {
  if (banner?.audioCaption !== undefined && banner.audioCaption.length > 0) return banner.audioCaption;
  if (banner?.kind === 'boss_warning' || bossWarning) return '[KLAXON] BOSS WARNING';
  if (banner?.kind === 'miniboss_caution') return '[CHIME] CAUTION';
  if (banner?.kind === 'sector_clear') return `[FANFARE] ${classic ? 'STAGE' : 'SECTOR'} CLEAR`;
  if (banner?.kind === 'boss_phase') return '[CHIME] PHASE SHIFT';
  if (banner?.kind === 'sector_start') return `[CHIME] ${classic ? 'STAGE' : 'SECTOR'} START`;
  return null;
}

export const BossStrip = memo(
  function BossStrip({ boss, s }: { readonly boss: BossHudSnapshot; readonly s: HudSnapshot }) {
  const banner = s.banner;
  const showCaptions = s.profileV4.settings.audioAlertBanners;
  const isBossWarning = banner?.kind === 'boss_warning' || boss.warningBannerTicks > 0;
  const audioCaption = showCaptions ? (defaultBannerCaption(banner, isBossWarning, s.campaignMode === 'classic') ?? s.alertBanner) : null;

  if (!boss.active || boss.bossId === null) {
    if (isBossWarning) {
      return (
        <div className="fs-boss-strip is-banner" role="region" aria-label="Boss warning">
          <div className="fs-boss-warning fs-banner-chevrons" role="alert" data-testid="hud-banner" data-banner-kind="boss_warning">
            <span className="fs-boss-warning-text">
              <Icon name="warning" size={14} /> {banner?.headline ?? 'WARNING! WARNING! WARNING!'} <Icon name="warning" size={14} />
              {banner?.subtitle !== undefined && <small className="fs-boss-warning-sub">{banner.subtitle}</small>}
            </span>
            {audioCaption !== null && (
              <span className="fs-audio-caption" role="status" aria-live="polite" data-testid="hud-audio-caption">
                {audioCaption}
              </span>
            )}
          </div>
        </div>
      );
    }

    if (banner !== null) {
      const isCaution = banner.kind === 'miniboss_caution';
      return (
        <div
          className={cx('fs-boss-strip is-banner', `kind-${banner.kind}`, isCaution && 'fs-banner-chevrons')}
          role="status"
          aria-live="polite"
          data-testid="hud-banner"
          data-banner-kind={banner.kind}
        >
          <div className="fs-hud-banner-body">
            {isCaution && <Icon name="warning" size={14} />}
            <strong className="fs-hud-banner-head">{banner.headline}</strong>
            {banner.subtitle !== undefined && <span className="fs-hud-banner-sub">{banner.subtitle}</span>}
          </div>
          {audioCaption !== null && (
            <span className="fs-audio-caption" role="status" aria-live="polite" data-testid="hud-audio-caption">
              {audioCaption}
            </span>
          )}
        </div>
      );
    }

    // Idle: nothing over the playfield. The sector title lives in the wing ScoreBlock and the
    // alert / audio caption in the left wing foot.
    return null;
  }
  const hpPct = ratioPercent(boss.coreHpSub, boss.coreMaxHpSub);
  const nonCoreParts = boss.parts.filter((part) => part.role !== 'core');
  // Dense strips (S7–S10) drop the `OPT ` prefix: the teal optional chip already carries the meaning, and the
  // extra 4 characters on every unguarded chip push `ARMOR ACTIVE` off the right edge.
  const compactChips = boss.parts.length > 5;
  const cores = boss.cores.map(core => {
    const part = boss.parts.find(candidate => candidate.id === core.id);
    // HP rounds down to 0% even while the last sliver of a core is alive.
    const destroyed = part?.state === 'destroyed';
    const dormant = part?.state === 'dormant';
    return { ...core, destroyed, dormant, armored: !destroyed && !dormant && core.armorActive, group: part?.armorGroup };
  });
  const split = cores.length > 1;
  const dormant = cores[0]?.dormant;
  const armored = cores[0]?.armored ?? boss.armorActive;
  const remaining = Math.max(0, boss.timeoutTicks - boss.elapsedTicks);
  const urgent = remaining <= 15 * 60;
  // a6: settle the in-playfield boss bar after entrance so it never hides large boss art (flag-gated in CSS)
  const settled = boss.elapsedTicks >= 150 && !urgent && !isBossWarning && banner === null;
  // end a6
  return (
    <div
      className={cx('fs-boss-strip', settled && 'is-settled')}
      role="region"
      aria-label="Boss telemetry"
      data-testid="boss-bar"
      data-boss-settled={settled ? 'true' : 'false'}
    >
      {isBossWarning && (
        <div className="fs-boss-warning fs-banner-chevrons" role="alert" data-testid="hud-banner" data-banner-kind="boss_warning">
          <span className="fs-boss-warning-text">
            <Icon name="warning" size={14} /> {banner?.headline ?? 'WARNING! WARNING! WARNING!'} <Icon name="warning" size={14} />
            {banner?.subtitle !== undefined && <small className="fs-boss-warning-sub">{banner.subtitle}</small>}
          </span>
          {audioCaption !== null && (
            <span className="fs-audio-caption" role="status" aria-live="polite" data-testid="hud-audio-caption">
              {audioCaption}
            </span>
          )}
        </div>
      )}
      {!isBossWarning && banner !== null && (
        <div
          className={cx('fs-boss-phase-banner', `kind-${banner.kind}`)}
          role="status"
          aria-live="polite"
          data-testid="hud-banner"
          data-banner-kind={banner.kind}
        >
          <strong>{banner.headline}</strong>
          {banner.subtitle !== undefined && <span>{banner.subtitle}</span>}
          {audioCaption !== null && (
            <span className="fs-audio-caption" data-testid="hud-audio-caption">
              {audioCaption}
            </span>
          )}
        </div>
      )}
      <div className="fs-boss-row fs-boss-summary">
        <span className="fs-boss-name">{(STRINGS_EN.bosses[boss.bossId]?.name ?? boss.bossId).toUpperCase()}</span>
        <span className="fs-boss-phase">PH {boss.phaseIndex + 1}</span>
        {boss.formCount > 1 && <BossFormPips formIndex={boss.formIndex} formCount={boss.formCount} />}
        {split ? (
          cores.map((core, idx) => (
            <Gauge
              key={core.id}
              percent={core.hpPct}
              tone={core.armored ? 'amber' : 'crimson'}
              segments={15}
              label={`Boss core ${idx + 1} HP (${core.destroyed ? 'destroyed' : core.dormant ? 'sealed' : core.armored ? 'armored' : 'exposed'})`}
              className={cx('fs-boss-hp', core.armored ? 'is-armored' : 'is-exposed')}
              testId={idx === 0 ? 'boss-core-hp' : `boss-core-hp-${idx}`}
              data-armor={core.armored ? 'active' : 'broken'}
            />
          ))
        ) : (
          <Gauge
            percent={dormant ? hpPct : (cores[0]?.hpPct ?? hpPct)}
            tone={dormant || armored ? 'amber' : 'crimson'}
            segments={30}
            label={`Boss core HP (${dormant ? 'sealed' : armored ? 'armored' : 'exposed'})`}
            className={cx('fs-boss-hp', dormant ? 'is-dormant' : armored ? 'is-armored' : 'is-exposed')}
            testId="boss-core-hp"
            data-armor={dormant ? 'sealed' : armored ? 'active' : 'broken'}
          />
        )}
        <span className={cx('fs-boss-timer', urgent && 'is-urgent')} data-testid="boss-timer">
          {formatCountdown(remaining)}
        </span>
      </div>
      <div className="fs-boss-row fs-boss-parts">
        <span className="fs-hardpoints" role="list" aria-label="Hardpoints" data-testid="boss-hardpoints" data-alive={boss.aliveHardpoints}>
          {nonCoreParts.map(part => {
            const phTag = part.state === 'dormant' ? `PH${(part.activeFromPhase ?? 1) + 1}` : null;
            const guard = cores.findIndex(core => (core.armored || core.dormant) && core.group === part.armorGroup);
            const optional = part.state === 'alive' && guard < 0;
            const escaped = part.state === 'escaped';
            const status = escaped ? 'escaped' : part.state === 'destroyed' ? 'destroyed' : phTag ? `dormant until ${phTag}`
              : optional ? 'does not guard a core, destroy for Full Dismantle' : `guards core ${guard + 1}`;
            return (
              <span
                key={part.id}
                role="listitem"
                className={cx('fs-hardpoint', escaped ? 'is-escaped' : part.state === 'alive' ? 'is-up' : phTag ? 'is-dormant' : 'is-down', optional && 'is-optional')}
                data-state={part.state}
                aria-label={`${part.label} ${status}`}
              >
                {optional && !compactChips && <span className="fs-hardpoint-opt">OPT </span>}{part.label}
                {escaped && ' ESCAPED'}
                {phTag !== null && <span className="fs-hardpoint-ph">{phTag}</span>}
              </span>
            );
          })}
        </span>
        {boss.presenceLabel ? (
          <Badge tone="cyan" testId="boss-presence" className="fs-boss-presence">{boss.presenceLabel}</Badge>
        ) : split ? (
          <span className="fs-core-states" data-testid="boss-armor">
            {cores.map((core, index) => (
              <Badge key={core.id} tone={core.destroyed ? 'off' : core.armored ? 'amber' : 'emerald'}>
                {index + 1} {core.destroyed ? 'DOWN' : core.dormant ? 'SEALED' : core.armored ? 'ARMOR' : 'OPEN'}
              </Badge>
            ))}
          </span>
        ) : dormant ? (
          <Badge tone="amber" testId="boss-armor">CORE SEALED</Badge>
        ) : armored ? (
          <Badge tone="amber" testId="boss-armor">ARMOR ACTIVE</Badge>
        ) : (
          <Badge tone="emerald" pulse testId="boss-armor" className="fs-boss-armor-broken">
            ARMOR BROKEN!
          </Badge>
        )}
      </div>
    </div>
  );
  },
  (prev, next) =>
    prev.boss === next.boss &&
    prev.s.banner === next.s.banner &&
    prev.s.alertBanner === next.s.alertBanner &&
    prev.s.campaignMode === next.s.campaignMode &&
    prev.s.profileV4.settings.audioAlertBanners === next.s.profileV4.settings.audioAlertBanners,
);

/** Multi-form boss progress on row 1 beside `PH n` (D-045: zero added strip height): active gold, defeated dim, upcoming slate. */
function BossFormPips({ formIndex, formCount }: { readonly formIndex: number; readonly formCount: number }) {
  return (
    <span
      className="fs-boss-form-pips"
      role="img"
      aria-label={`Form ${formIndex + 1} of ${formCount}`}
      title={`Form ${formIndex + 1} of ${formCount}`}
      data-testid="boss-form-pips"
      data-form-index={formIndex}
      data-form-count={formCount}
    >
      {Array.from({ length: formCount }, (_, i) => (
        <i key={i} className={i < formIndex ? 'is-done' : i === formIndex ? 'is-active' : 'is-next'} />
      ))}
    </span>
  );
}
