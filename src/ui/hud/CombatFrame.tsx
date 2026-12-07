// Fire Sharker v0.2 — Combat Frame: integer-scaled 270×360 playfield well flanked by
// tactical telemetry wings (Solo: score wing + 1P wing · Local 2P: 1P crimson + 2P gold).
// Vertical chrome is limited to the 52px boss strip so a 800px-tall window still fits 2×.
//
// Strictly outside the playfield: nothing here is ever positioned over the canvas.
// The only thing that may cover it is `children` (modal overlays: pause / retrofit / debrief).
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { BossHudSnapshot, GameActions, HudSnapshot, PilotHudSnapshot } from '@app/hudStore';
import { RENDER_H, RENDER_W, type DisplayScaleMode } from '@content/display';
import type { PilotLoadoutV3 } from '@content/saveTypes';
import { HAMMERS, SPONSORS, SPONSOR_ORDER } from '@content/boons';
import { CONTENT_REGISTRY } from '@content/registry';
import { STRINGS_EN } from '@content/strings.en';
import { MEDAL_CHAIN_MAX_BPS, pIconsRequiredForNextTier } from '@sim/constants';
import type { WeaponId } from '@content/types';
import { Badge, Gauge, Icon, Pips, Readout, cx } from '../kit';
import {
  SPONSOR_TONE,
  WEAPON_HUE,
  WEAPON_SHORT,
  fitPlayfieldDisplay,
  formatBpsPercent,
  formatCount,
  formatCountdown,
  formatMultiplier,
  formatOverdrivePercent,
  formatScore,
  formatSeconds,
  nextLevelHint,
  overdriveBps,
  pilotStatusLabel,
  pipStates,
  ratioPercent,
  weaponLevelDelta,
  type PlayfieldDisplayFit,
  type WeaponLevelDelta,
} from '../format';
import { BezelBadges } from './BezelBadges';
import { activeOverlay } from '../overlays/visibility';

export interface CombatFrameProps {
  readonly snapshot: HudSnapshot;
  readonly actions: GameActions;
  readonly canvasMountRef: RefObject<HTMLDivElement | null>;
  readonly children?: ReactNode;
}

const MAX_EXTENDS = 2;
/** Level-up delta badge lifetime in sim ticks (frozen while paused). */
export const LEVEL_UP_FLASH_TICKS = 150;
/** Fresh power-pip bloom lifetime in sim ticks (~320 ms at 60 Hz). */
export const PIP_FRESH_TICKS = 20;
/** Level-badge punch lifetime in sim ticks (~400 ms at 60 Hz). */
export const LEVEL_PUNCH_TICKS = 24;
const MAX_SHIP_PIPS = 6;
const HARDPOINT_LABELS = ['FL', 'FR', 'RL', 'RR'] as const;
const VFX_COVERAGE_BUDGET_PCT = 35;

// ─────────────────────────────────────────────────────────────────────────────
// Unified 540×720 playfield display scaling
// ─────────────────────────────────────────────────────────────────────────────

function usePlayfieldDisplay(
  wellRef: RefObject<HTMLDivElement | null>,
  mode: DisplayScaleMode,
): PlayfieldDisplayFit {
  const [fit, setFit] = useState<PlayfieldDisplayFit>(() =>
    fitPlayfieldDisplay(RENDER_W, RENDER_H, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, mode),
  );
  useLayoutEffect(() => {
    const el = wellRef.current;
    if (!el) return;
    const measure = (): void => {
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      setFit(fitPlayfieldDisplay(el.clientWidth, el.clientHeight, dpr, mode));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [wellRef, mode]);
  return fit;
}

// ─────────────────────────────────────────────────────────────────────────────
// Level-up delta tracking (pure reducer — idempotent for repeated renders of the same snapshot)
// ─────────────────────────────────────────────────────────────────────────────

export interface LevelUpTrack {
  readonly weaponId: WeaponId;
  readonly level: number;
  readonly tick: number;
  readonly flash: { readonly delta: WeaponLevelDelta; readonly startTick: number } | null;
}

export interface LevelUpSample {
  readonly weaponId: WeaponId;
  readonly level: number;
  readonly tick: number;
  readonly inCombat: boolean;
}

/**
 * Tracks the live weapon tier and raises a `LV1→LV2 · 5-WAY · +62% DMG` flash when it rises on the same
 * weapon. Restarts (tick rewinds / tick 0) and leaving combat clear the flash; swaps re-baseline silently.
 */
export function levelUpReducer(prev: LevelUpTrack | null, n: LevelUpSample): LevelUpTrack {
  if (prev === null || !n.inCombat || n.tick === 0 || n.tick < prev.tick || prev.weaponId !== n.weaponId) {
    return { weaponId: n.weaponId, level: n.level, tick: n.tick, flash: null };
  }
  let flash = prev.flash;
  if (n.level > prev.level) flash = { delta: weaponLevelDelta(n.weaponId, prev.level, n.level), startTick: n.tick };
  else if (n.level < prev.level) flash = null;
  if (flash !== null && n.tick - flash.startTick >= LEVEL_UP_FLASH_TICKS) flash = null;
  if (prev.level === n.level && prev.tick === n.tick && flash === prev.flash) return prev;
  return { weaponId: n.weaponId, level: n.level, tick: n.tick, flash };
}

function useLevelUpFlash(p: PilotHudSnapshot, s: HudSnapshot): LevelUpTrack['flash'] {
  const ref = useRef<LevelUpTrack | null>(null);
  ref.current = levelUpReducer(ref.current, { weaponId: p.activeWeaponId, level: p.weaponLevel, tick: s.tick, inCombat: s.screen === 'combat' });
  return ref.current.flash;
}

export interface PowerPipTrack {
  readonly weaponId: WeaponId;
  readonly level: number;
  readonly pProgress: number;
  readonly surplusPCount: number;
  readonly tick: number;
  /** 0-based index of the pip that just filled (`-1` when idle). */
  readonly freshPipIdx: number;
  readonly freshStartTick: number;
  /** Start tick of a weapon-level punch (`null` when idle). */
  readonly levelPunchStartTick: number | null;
}

export interface PowerPipSample {
  readonly weaponId: WeaponId;
  readonly level: number;
  readonly maxLevel: number;
  readonly pProgress: number;
  readonly surplusPCount: number;
  readonly tick: number;
  readonly inCombat: boolean;
}

/**
 * Pure, idempotent tracker for `.fs-pip.is-fresh` (320 ms bloom on P increment)
 * and `.power-pip--just-filled` / level badge punch on weapon tier-up.
 */
export function powerPipReducer(prev: PowerPipTrack | null, n: PowerPipSample): PowerPipTrack {
  if (prev === null || !n.inCombat || n.tick === 0 || n.tick < prev.tick || prev.weaponId !== n.weaponId) {
    return {
      weaponId: n.weaponId,
      level: n.level,
      pProgress: n.pProgress,
      surplusPCount: n.surplusPCount,
      tick: n.tick,
      freshPipIdx: -1,
      freshStartTick: -1,
      levelPunchStartTick: null,
    };
  }
  let freshPipIdx = prev.freshPipIdx;
  let freshStartTick = prev.freshStartTick;
  let levelPunchStartTick = prev.levelPunchStartTick;

  if (n.level > prev.level) {
    levelPunchStartTick = n.tick;
    freshPipIdx = -1;
    freshStartTick = -1;
  } else if (n.level < prev.level) {
    levelPunchStartTick = null;
    freshPipIdx = -1;
    freshStartTick = -1;
  } else if (n.level < n.maxLevel && n.pProgress > prev.pProgress) {
    freshPipIdx = n.pProgress - 1;
    freshStartTick = n.tick;
  } else if (n.level >= n.maxLevel && n.surplusPCount > prev.surplusPCount) {
    freshPipIdx = n.surplusPCount - 1;
    freshStartTick = n.tick;
  }

  if (freshPipIdx >= 0 && n.tick - freshStartTick >= PIP_FRESH_TICKS) {
    freshPipIdx = -1;
    freshStartTick = -1;
  }
  if (levelPunchStartTick !== null && n.tick - levelPunchStartTick >= LEVEL_PUNCH_TICKS) {
    levelPunchStartTick = null;
  }

  if (
    prev.level === n.level &&
    prev.pProgress === n.pProgress &&
    prev.surplusPCount === n.surplusPCount &&
    prev.tick === n.tick &&
    prev.freshPipIdx === freshPipIdx &&
    prev.freshStartTick === freshStartTick &&
    prev.levelPunchStartTick === levelPunchStartTick
  ) {
    return prev;
  }
  return {
    weaponId: n.weaponId,
    level: n.level,
    pProgress: n.pProgress,
    surplusPCount: n.surplusPCount,
    tick: n.tick,
    freshPipIdx,
    freshStartTick,
    levelPunchStartTick,
  };
}

function usePowerPipTrack(p: PilotHudSnapshot, s: HudSnapshot): PowerPipTrack {
  const ref = useRef<PowerPipTrack | null>(null);
  ref.current = powerPipReducer(ref.current, {
    weaponId: p.activeWeaponId,
    level: p.weaponLevel,
    maxLevel: p.maxWeaponLevel,
    pProgress: p.pProgress,
    surplusPCount: p.build.surplusPCount,
    tick: s.tick,
    inCombat: s.screen === 'combat',
  });
  return ref.current;
}

// ─────────────────────────────────────────────────────────────────────────────
// Telemetry blocks
// ─────────────────────────────────────────────────────────────────────────────

const ACT_ROMAN = ['', 'I', 'II', 'III'] as const;

function resolveSectorName(s: HudSnapshot): string {
  return s.sectorName ?? STRINGS_EN.sectors[s.sectorId]?.name ?? s.sectorId;
}

function ScoreBlock({ s, part }: { readonly s: HudSnapshot; readonly part: 'all' | 'score' | 'sector' }) {
  const chainPct = ratioPercent(s.medalChainBps, MEDAL_CHAIN_MAX_BPS);
  const fallbackSector = CONTENT_REGISTRY.sectors[s.sectorId];
  const sectorName = resolveSectorName(s);
  const actIndex = s.sectorActIndex ?? fallbackSector?.actIndex ?? 1;
  const actSalvageBps = s.sectorActSalvageBps ?? fallbackSector?.actSalvageBps ?? 10_000;
  const sel = s.sortieSelection;
  const showActMult = actSalvageBps > 10_000 && sel.kind !== 'boss_practice';
  const modeBadge: { readonly text: string; readonly tone: 'violet' | 'cyan' | 'crimson' } | null =
    sel.kind === 'boss_practice'
      ? { text: `PRACTICE · PH${sel.phase}`, tone: 'violet' }
      : sel.kind === 'drop_in'
        ? { text: 'DROP-IN · 50%', tone: 'cyan' }
        : sel.threatRank > 0
          ? { text: `THREAT ${sel.threatRank}`, tone: 'crimson' }
          : null;
  return (
    <section className="fs-panel fs-score-block" aria-label="Sortie telemetry">
      {part !== 'sector' && (
        <>
          <Readout big label={STRINGS_EN.hud.score} value={formatScore(s.score)} tone="amber" testId="hud-score" />
          <Readout label="SORTIE MULT" value={formatMultiplier(s.sortieMultiplierBps)} tone="cyan" testId="hud-multiplier" />
          <div className="fs-readout">
            <span className="fs-readout-label">MEDAL CHAIN</span>
            <span className="fs-readout-value tone-emerald" data-testid="hud-chain">
              {formatBpsPercent(s.medalChainBps)}
            </span>
          </div>
          <Gauge percent={chainPct} tone="emerald" segments={10} label="Medal chain" className="is-thin" />
        </>
      )}
      {part !== 'score' && (
        <>
          <Readout label={STRINGS_EN.hud.sector} value={`${String(s.sectorIndex + 1).padStart(2, '0')}`} testId="hud-sector" />
          <div className="fs-sector-name">{sectorName.toUpperCase()}</div>
          {(showActMult || modeBadge !== null) && (
            <div className="fs-score-badges">
              {showActMult && (
                <Badge tone="amber" testId="hud-act-mult">
                  ACT {ACT_ROMAN[actIndex] ?? actIndex} · {formatMultiplier(actSalvageBps)}
                </Badge>
              )}
              {modeBadge !== null && (
                <Badge tone={modeBadge.tone} testId="hud-mode-badge">
                  {modeBadge.text}
                </Badge>
              )}
            </div>
          )}
          <div className="fs-readout">
            <span className="fs-readout-label">{STRINGS_EN.hud.extend}S</span>
            <Pips states={pipStates(s.extendsAwarded, MAX_EXTENDS)} tone="emerald" label="Extends" testId="hud-extends" />
          </div>
          <Readout label={STRINGS_EN.hud.salvage} value={formatCount(s.currentSectorSalvage)} tone="amber" testId="hud-salvage" />
        </>
      )}
    </section>
  );
}

/**
 * The only Hangar-side facts a combat pilot panel may read: the airframe (fixed for the
 * whole sortie) and whether an avionics module is fitted. Weapons, evolutions and the
 * secondary hardpoint are NEVER taken from the saved loadout — they come strictly from
 * the live `PilotHudSnapshot`, so a Title-screen starter weapon (or an in-run swap /
 * evolution) is never contradicted by whatever the Hangar has saved.
 */
export interface PilotPanelHangarTags {
  readonly airframeId: PilotLoadoutV3['airframeId'];
  readonly avionicsFitted: boolean;
}

export function pilotPanelHangarTags(
  loadout: Readonly<Pick<PilotLoadoutV3, 'airframeId'> & { readonly modules?: { readonly avionics?: unknown } }>,
): PilotPanelHangarTags {
  return { airframeId: loadout.airframeId, avionicsFitted: loadout.modules?.avionics != null };
}

/** Active-dash row: Afterburner Thrusters boon owned, legacy avionics fitted, or cooldown cycling. */
export function showAvionicsRow(
  p: Pick<PilotHudSnapshot, 'avionicsCooldownRemaining'> & { readonly boons?: PilotHudSnapshot['boons'] },
  tags: PilotPanelHangarTags,
): boolean {
  const hasAfterburnerBoon = p.boons?.some((b) => b.boonId === 'boon_aegis_afterburner_thrusters') === true;
  return tags.avionicsFitted || hasAfterburnerBoon || p.avionicsCooldownRemaining > 0;
}

function PilotPanel({ p, tags, s }: { readonly p: PilotHudSnapshot; readonly tags: PilotPanelHangarTags; readonly s: HudSnapshot }) {
  const slot = p.pilot === 0 ? 'p1' : 'p2';
  const status = pilotStatusLabel(p.status);
  const activeAirframeId = p.airframeId ?? tags.airframeId;
  const isMax = p.weaponLevel >= p.maxWeaponLevel;
  const lockout = p.capacitorLockoutTicks > 0;
  const capTone = lockout ? 'crimson' : p.capacitorPercent >= 100 ? 'cyan' : 'emerald';
  const benched = p.status === 'SittingOut' || p.status === 'Eliminated' || !p.active;
  const levelUp = useLevelUpFlash(p, s);
  const pipTrack = usePowerPipTrack(p, s);
  const levelPunchActive = pipTrack.levelPunchStartTick !== null;
  const focusHeld = p.focusHeld === true;
  const pNeed = pIconsRequiredForNextTier(p.weaponLevel, p.maxWeaponLevel);
  const clampedP = Math.min(Math.max(0, p.pProgress), pNeed);
  const clampedSurplus = Math.min(Math.max(0, p.build.surplusPCount), p.build.surplusPTarget);
  const overdrive = overdriveBps(p.weaponLevel, p.pProgress, p.maxWeaponLevel);
  const hint = nextLevelHint(p.activeWeaponId, p.weaponLevel, p.pProgress, p.maxWeaponLevel);
  const powerPipStates = pipStates(clampedP, pNeed);
  const ocPipStates = pipStates(clampedSurplus, p.build.surplusPTarget);
  const hammers = p.build.hammers.filter((h) => h.weaponId === p.activeWeaponId).slice(0, 2);
  const activeSponsors = SPONSOR_ORDER.filter((sp) => (p.build.sponsorCounts[sp] ?? 0) > 0);
  const hasDebuff = p.build.chilled || p.build.windDir !== 0;
  const puristArmed = s.saveV3.contracts.armedId === 'contract_purist_run';
  const shieldCooldownSec =
    p.minChargeRechargeTicks !== undefined
      ? Math.round(p.minChargeRechargeTicks / 60)
      : (s.saveV3.mirrorRanks.mirror_shield_cap ?? 0) >= 1 && !puristArmed
        ? 32
        : 40;

  return (
    <section
      className={cx('fs-panel fs-pilot', `is-${slot}`, benched && 'is-benched', p.status === 'DownedBeacon' && 'is-downed', focusHeld && 'is-focused')}
      aria-label={`Pilot ${p.pilot + 1} telemetry`}
      data-testid={`hud-pilot-${slot}`}
      data-status={p.status}
      data-focus={focusHeld ? 'on' : 'off'}
    >
      <header className="fs-pilot-head">
        <span className="fs-pilot-tag">{p.pilot === 0 ? '1P' : '2P'}</span>
        <span className="fs-pilot-airframe" data-testid={`hud-airframe-${slot}`}>
          {STRINGS_EN.airframes[activeAirframeId].name.toUpperCase()}
        </span>
        <Badge tone={status.tone === 'ok' ? 'emerald' : status.tone === 'warn' ? 'amber' : status.tone === 'danger' ? 'crimson' : 'off'} pulse={status.tone === 'danger'}>
          {status.label}
        </Badge>
      </header>

      {p.status === 'DownedBeacon' && (
        <div className="fs-beacon" role="alert" data-testid={`hud-beacon-${slot}`}>
          <span className="fs-led tone-crimson is-blink" aria-hidden="true" />
          {p.beaconTouched ? 'RESCUE IN PROGRESS' : 'RESCUE BEACON'}
          <strong>{formatSeconds(p.beaconRemainingTicks)}</strong>
        </div>
      )}
      {p.status === 'SittingOut' && (
        <div className="fs-sitout" data-testid={`hud-sitout-${slot}`}>
          {s.sortieSelection.kind === 'boss_practice'
            ? 'SITTING OUT · PRACTICE'
            : s.sectorIndex >= 5
              ? 'SITTING OUT · FINAL SECTOR'
              : 'SITTING OUT · REJOINS NEXT SECTOR'}
        </div>
      )}

      <div className="fs-pilot-grid">
        <span className="fs-readout-label">{STRINGS_EN.hud.lives}</span>
        <span className="fs-pilot-val">
          <Pips states={pipStates(p.lives, Math.min(Math.max(p.lives, 3), MAX_SHIP_PIPS))} tone={slot} shape="ship" label="Ships" testId={`hud-lives-${slot}`} />
          {p.lives > MAX_SHIP_PIPS && <span className="fs-mini">×{p.lives}</span>}
        </span>

        <span className="fs-readout-label">{STRINGS_EN.hud.bombs}</span>
        <span className="fs-pilot-val">
          {p.maxBombs <= 0 ? (
            <span
              className="fs-badge tone-off fs-no-bomb-bay"
              role="img"
              aria-label="No bomb bay (0 of 0 bombs)"
              data-testid={`hud-bombs-${slot}`}
              data-value={0}
              data-max={0}
              data-no-bomb-bay="true"
            >
              0/0 · NO BAY
            </span>
          ) : (
            <>
              <Pips states={pipStates(p.bombs, p.maxBombs)} tone="amber" label="Bombs" testId={`hud-bombs-${slot}`} />
              <span className="fs-frag" title="Bomb fragment">
                +<Gauge percent={p.bombFragmentPercent} tone="amber" segments={5} label="Bomb fragment" className="is-mini" />
              </span>
            </>
          )}
        </span>

        <span className="fs-readout-label">{STRINGS_EN.hud.shield}</span>
        <span className="fs-pilot-val fs-shield-cells" data-testid={`hud-shield-${slot}`} data-value={p.shieldCharges}>
          {pipStates(p.shieldCharges, p.maxShieldCharges).map((on, i) => (
            <span key={i} className={cx('fs-cell', on && 'on')} aria-hidden="true">
              <Icon name="shield" size={11} />
            </span>
          ))}
          <span className="fs-sr">
            {p.shieldCharges} of {p.maxShieldCharges} shield charges
          </span>
        </span>
      </div>

      <div className="fs-cap">
        <div className="fs-cap-head">
          <span className="fs-readout-label">{STRINGS_EN.hud.capacitor}</span>
          <span className={cx('fs-readout-value', `tone-${capTone}`)} data-testid={`hud-capacitor-${slot}`}>
            {p.capacitorPercent}%
          </span>
        </div>
        <Gauge percent={p.capacitorPercent} tone={capTone} segments={20} label="Capacitor" className={cx(lockout && 'is-locked')} />
        <div className="fs-cap-flags">
          {lockout && (
            <Badge tone="crimson" pulse testId={`hud-lockout-${slot}`}>
              LOCKOUT {formatSeconds(p.capacitorLockoutTicks)}
            </Badge>
          )}
          {p.chargeMintCooldownTicks > 0 && (
            <Badge tone="amber" testId={`hud-mint-cooldown-${slot}`}>
              {shieldCooldownSec}s COOLDOWN {formatCountdown(p.chargeMintCooldownTicks)}
            </Badge>
          )}
        </div>
      </div>

      <div
        className={cx(
          'fs-weapon',
          `hue-${WEAPON_HUE[p.activeWeaponId]}`,
          levelUp !== null && 'is-levelup',
          levelPunchActive && 'is-level-punch',
          isMax && 'is-max',
          focusHeld && 'is-focused',
        )}
        data-testid={`hud-loadout-${slot}`}
        data-weapon={p.activeWeaponId}
        data-evolution={p.activeEvolutionId ?? ''}
      >
        <div className="fs-weapon-head">
          <span className="fs-weapon-name" data-testid={`hud-weapon-${slot}`}>
            {WEAPON_SHORT[p.activeWeaponId]}
          </span>
          <span
            key={levelPunchActive ? `lv-${pipTrack.levelPunchStartTick}` : `lv-${p.weaponLevel}`}
            className={cx('fs-weapon-lv', isMax && 'is-max', levelPunchActive && 'is-level-punch')}
          >
            {isMax ? 'MAX' : `Lv ${p.weaponLevel}`}
          </span>
        </div>
        {levelUp !== null && (
          <div className="fs-levelup" role="status" data-testid={`hud-levelup-${slot}`} key={levelUp.startTick}>
            <Icon name="powerUp" size={12} /> {levelUp.delta.text}
          </div>
        )}
        <div className="fs-weapon-sub">
          {!isMax ? (
            <span className="fs-p-progress" data-testid={`hud-p-progress-${slot}`} data-need={pNeed}>
              <span className="fs-power-tag" data-testid={`hud-power-tag-${slot}`}>
                LV {p.weaponLevel} · {clampedP}/{pNeed}
              </span>
              <span
                className="fs-pips tone-amber shape-square fs-power-pips"
                role="img"
                aria-label={`Power progress ${clampedP} of ${pNeed}`}
                data-value={clampedP}
              >
                {powerPipStates.map((on, i) => {
                  const isFresh = on && pipTrack.freshPipIdx === i;
                  return (
                    <i
                      key={isFresh ? `${i}-${pipTrack.freshStartTick}` : i}
                      className={cx('fs-pip', on ? 'on' : 'off', isFresh && 'is-fresh power-pip--just-filled')}
                    />
                  );
                })}
              </span>
              {overdrive > 0 && (
                <span className="fs-overdrive" data-testid={`hud-overdrive-${slot}`}>
                  {formatOverdrivePercent(overdrive)}
                </span>
              )}
            </span>
          ) : (
            <span
              className="fs-pom-progress"
              data-testid={`hud-pom-${slot}`}
              data-surplus={p.build.surplusPCount}
              data-target={p.build.surplusPTarget}
            >
              <span className="fs-pom-label fs-power-tag is-max" data-testid={`hud-power-tag-${slot}`}>
                MAX · OC {clampedSurplus}/{p.build.surplusPTarget}
              </span>
              <span
                className="fs-pips tone-amber shape-round fs-power-pips"
                role="img"
                aria-label={`Pom Overcharge progress ${clampedSurplus} of ${p.build.surplusPTarget}`}
                data-value={clampedSurplus}
              >
                {ocPipStates.map((on, i) => {
                  const isFresh = on && pipTrack.freshPipIdx === i;
                  return (
                    <i
                      key={isFresh ? `oc-${i}-${pipTrack.freshStartTick}` : `oc-${i}`}
                      className={cx('fs-pip', on ? 'on' : 'off', isFresh && 'is-fresh power-pip--just-filled')}
                    />
                  );
                })}
              </span>
            </span>
          )}
        </div>
        {hint !== null && (
          <div className="fs-next-hint" data-testid={`hud-next-${slot}`}>
            {hint}
          </div>
        )}
        {hammers.length > 0 && (
          <div className="fs-hud-hammers" data-testid={`hud-hammers-${slot}`}>
            {hammers.map((h) => (
              <Badge key={`${h.weaponId}-${h.hammerId}`} tone="amber" className="fs-hammer-pill">
                <Icon name="hammer" size={10} /> {(HAMMERS[h.hammerId]?.name ?? h.hammerId).toUpperCase()}
              </Badge>
            ))}
          </div>
        )}
        {activeSponsors.length > 0 && (
          <div className="fs-hud-sponsors" data-testid={`hud-sponsors-${slot}`} aria-label="Sponsor Boons">
            {activeSponsors.map((sp) => (
              <Badge key={sp} tone={SPONSOR_TONE[sp]} className={`sponsor-pill-${sp}`}>
                {SPONSORS[sp].shortName} {p.build.sponsorCounts[sp]}
              </Badge>
            ))}
          </div>
        )}
        {hasDebuff && (
          <div className="fs-hud-debuffs" data-testid={`hud-debuffs-${slot}`} role="status">
            {p.build.chilled && (
              <Badge tone="cyan" testId={`hud-chilled-${slot}`}>
                <Icon name="frost" size={10} /> CHILLED
              </Badge>
            )}
            {p.build.windDir !== 0 && (
              <Badge tone="cobalt" testId={`hud-wind-${slot}`}>
                <Icon name="wind" size={10} /> {p.build.windDir < 0 ? '◄ CROSSWIND' : 'CROSSWIND ►'}
              </Badge>
            )}
          </div>
        )}
        {(focusHeld || p.autofireEnabled) && (
          <div className="fs-weapon-sub fs-stance-row">
            {focusHeld && (
              <Badge tone="cyan" className="fs-focus-pill" testId={`hud-focus-${slot}`}>
                <Icon name="target" size={10} /> DODGE
              </Badge>
            )}
            {p.autofireEnabled && (
              <Badge tone="emerald" testId={`hud-auto-${slot}`}>
                AUTO
              </Badge>
            )}
          </div>
        )}
        {showAvionicsRow(p, tags) && (
          <div className="fs-avionics">
            <span className="fs-readout-label">AVIONICS</span>
            {p.avionicsCooldownRemaining > 0 ? (
              <span className="fs-dim">{formatSeconds(p.avionicsCooldownRemaining)}</span>
            ) : (
              <span className="tone-emerald">READY</span>
            )}
          </div>
        )}
      </div>

      {p.retrofits.length > 0 && activeSponsors.length === 0 && p.build.hammers.length === 0 && (
        <ul className="fs-retrofit-chips" aria-label="Active retrofits">
          {p.retrofits.map((id, i) => (
            <li key={`${id}-${i}`}>{STRINGS_EN.retrofits[id].name.toUpperCase()}</li>
          ))}
        </ul>
      )}
      {s.mode === 'coop' && (
        <div className="fs-pilot-stats" aria-label="Pilot stats">
          <span>GRZ {p.stats.grazes}</span>
          <span>KIL {p.stats.kills}</span>
        </div>
      )}
    </section>
  );
}

function defaultBannerCaption(banner: HudSnapshot['banner'], bossWarning: boolean): string | null {
  if (banner?.audioCaption !== undefined && banner.audioCaption.length > 0) return banner.audioCaption;
  if (banner?.kind === 'boss_warning' || bossWarning) return '[KLAXON] BOSS WARNING';
  if (banner?.kind === 'miniboss_caution') return '[CHIME] CAUTION';
  if (banner?.kind === 'sector_clear') return '[FANFARE] SECTOR CLEAR';
  if (banner?.kind === 'boss_phase') return '[CHIME] PHASE SHIFT';
  if (banner?.kind === 'sector_start') return '[CHIME] SECTOR START';
  return null;
}

function BossStrip({ boss, s }: { readonly boss: BossHudSnapshot; readonly s: HudSnapshot }) {
  const banner = s.banner;
  const showCaptions = s.saveV3.settings.audioAlertBanners;
  const isBossWarning = banner?.kind === 'boss_warning' || boss.warningBannerTicks > 0;
  const audioCaption = showCaptions ? (defaultBannerCaption(banner, isBossWarning) ?? s.alertBanner) : null;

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

    return (
      <div className="fs-boss-strip is-idle">
        <span className="fs-dim">
          {STRINGS_EN.hud.sector} {s.sectorIndex + 1} · {resolveSectorName(s).toUpperCase()}
        </span>
        {audioCaption !== null ? (
          <span className="fs-audio-caption" role="status" aria-live="polite" data-testid="hud-audio-caption">
            {audioCaption}
          </span>
        ) : s.alertBanner !== null ? (
          <span className="fs-alert tone-amber">{s.alertBanner}</span>
        ) : null}
      </div>
    );
  }
  const hpPct = ratioPercent(boss.coreHpSub, boss.coreMaxHpSub);
  const nonCoreParts = boss.parts.filter((part) => part.role !== 'core');
  const total = Math.max(boss.totalHardpoints, HARDPOINT_LABELS.length);
  const fallbackAlive = boss.hardpointsAlive ?? pipStates(boss.aliveHardpoints, total);
  const remaining = Math.max(0, boss.timeoutTicks - boss.elapsedTicks);
  const urgent = remaining <= 15 * 60;
  return (
    <div className="fs-boss-strip" role="region" aria-label="Boss telemetry" data-testid="boss-bar">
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
      <div className="fs-boss-row">
        <span className="fs-boss-name">{(STRINGS_EN.bosses[boss.bossId]?.name ?? boss.bossId).toUpperCase()}</span>
        <span className="fs-boss-phase">PH {boss.phaseIndex + 1}</span>
        {boss.cores.length > 1 ? (
          boss.cores.map((core, idx) => (
            <Gauge
              key={core.id}
              percent={core.hpPct}
              tone={core.armorActive ? 'amber' : 'crimson'}
              segments={15}
              label={`Boss core ${idx + 1} HP (${core.armorActive ? 'armored' : 'exposed'})`}
              className={cx('fs-boss-hp', core.armorActive ? 'is-armored' : 'is-exposed')}
              testId={idx === 0 ? 'boss-core-hp' : `boss-core-hp-${idx}`}
              data-armor={core.armorActive ? 'active' : 'broken'}
            />
          ))
        ) : (
          <Gauge percent={hpPct} tone="crimson" segments={30} label="Boss core HP" className="fs-boss-hp" testId="boss-core-hp" />
        )}
        <span className={cx('fs-boss-timer', urgent && 'is-urgent')} data-testid="boss-timer">
          {formatCountdown(remaining)}
        </span>
      </div>
      <div className="fs-boss-row">
        <span className="fs-hardpoints" role="list" aria-label="Hardpoints" data-testid="boss-hardpoints" data-alive={boss.aliveHardpoints}>
          {nonCoreParts.length > 0
            ? nonCoreParts.map((part) => {
                const phTag = part.state === 'dormant' ? `PH${(part.activeFromPhase ?? 1) + 1}` : null;
                return (
                  <span
                    key={part.id}
                    role="listitem"
                    className={cx('fs-hardpoint', part.state === 'alive' ? 'is-up' : part.state === 'dormant' ? 'is-dormant' : 'is-down')}
                    data-state={part.state}
                    aria-label={`${part.label} ${part.state === 'alive' ? 'online' : part.state === 'dormant' ? `dormant until ${phTag}` : 'destroyed'}`}
                  >
                    {part.label}
                    {phTag !== null && <span className="fs-hardpoint-ph">{phTag}</span>}
                  </span>
                );
              })
            : HARDPOINT_LABELS.map((label, i) => {
                const up = fallbackAlive[i] === true;
                return (
                  <span key={label} role="listitem" className={cx('fs-hardpoint', up ? 'is-up' : 'is-down')} aria-label={`${label} ${up ? 'online' : 'destroyed'}`}>
                    {label}
                  </span>
                );
              })}
        </span>
        {boss.armorActive ? (
          <Badge tone="amber" testId="boss-armor">
            75% ARMOR ACTIVE
          </Badge>
        ) : (
          <Badge tone="emerald" pulse testId="boss-armor" className="fs-boss-armor-broken">
            ARMOR BROKEN!
          </Badge>
        )}
      </div>
    </div>
  );
}

function DevReadout({ s }: { readonly s: HudSnapshot }) {
  const over = s.vfxCoveragePct > VFX_COVERAGE_BUDGET_PCT;
  return (
    <section className="fs-panel fs-dev" aria-label="F3 developer readout" data-testid="f3-overlay">
      <header className="fs-dev-head">F3 · DEV</header>
      <div>
        FPS <b>{Math.round(s.fps)}</b>
      </div>
      <div className={over ? 'tone-crimson' : 'tone-emerald'}>
        L4 VFX <b>{formatCount(s.vfxCoveragePx)}px</b> · <b>{s.vfxCoveragePct.toFixed(1)}%</b> {over ? '> ' : '≤ '}
        {VFX_COVERAGE_BUDGET_PCT}%
      </div>
      {s.latency.enabled && (
        <div>
          LAT p95 <b>{s.latency.p95Frames.toFixed(1)}f</b> · last {s.latency.lastInputToStepMs.toFixed(1)}ms · n={s.latency.sampleCount}
          {s.latency.markerEnabled && <span className={cx('fs-led', s.latency.markerFlash ? 'tone-cyan' : 'tone-off')} aria-hidden="true" />}
        </div>
      )}
      <div className="fs-dim">TICK {s.tick}</div>
    </section>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Frame
// ─────────────────────────────────────────────────────────────────────────────

export function CombatFrame({ snapshot: s, actions, canvasMountRef, children }: CombatFrameProps) {
  const wellRef = useRef<HTMLDivElement | null>(null);
  const settings = s.saveV3.settings;
  const displayFit = usePlayfieldDisplay(wellRef, settings.displayScaleMode);
  const coop = s.mode === 'coop';
  const [p1, p2] = s.pilots;
  const modalOpen = activeOverlay(s) !== null;
  const bossStripShowsBanner =
    !s.boss.active || s.boss.bossId === null || s.banner !== null || s.boss.warningBannerTicks > 0;
  const showWingAlert = !bossStripShowsBanner && s.alertBanner !== null;
  const wingCaption = showWingAlert && settings.audioAlertBanners ? s.alertBanner : null;

  return (
    <div
      className={cx('fs-root fs-cabinet', coop ? 'is-coop' : 'is-solo')}
      data-testid="combat-frame"
      data-mode={s.mode}
      data-reduced-flash={settings.reducedFlash ? 'on' : 'off'}
      data-cvd={settings.colorBlindMode}
    >
      <aside className="fs-wing fs-wing-left" aria-label={coop ? 'Player 1 wing' : 'Score wing'}>
        <header className="fs-wing-cap">
          <span className="fs-marquee-logo" aria-label="Fire Sharker">
            FIRE<em>SHARKER</em>
          </span>
          {coop ? (
            <span className="fs-wing-cap-mode">
              <Badge tone="p1">1P</Badge>
              <Badge tone="p2">2P</Badge>
            </span>
          ) : (
            <span className="fs-wing-cap-mode fs-dim">SOLO</span>
          )}
        </header>
        {coop ? (
          <>
            <ScoreBlock s={s} part="score" />
            <PilotPanel p={p1} tags={pilotPanelHangarTags(s.saveV3.p1Loadout)} s={s} />
          </>
        ) : (
          <ScoreBlock s={s} part="all" />
        )}
        {s.showF3Overlay && <DevReadout s={s} />}
        <div className="fs-wing-foot">
          {wingCaption !== null ? (
            <div className="fs-audio-caption" role="status" aria-live="polite" data-testid="hud-audio-caption">
              {wingCaption}
            </div>
          ) : showWingAlert ? (
            <div className="fs-alert tone-amber" role="status">
              {s.alertBanner}
            </div>
          ) : null}
          <BezelBadges snapshot={s} actions={actions} />
        </div>
      </aside>

      <main className="fs-stage">
        <BossStrip boss={s.boss} s={s} />
        <div className="fs-well" ref={wellRef}>
          <div
            className="fs-playfield"
            ref={canvasMountRef}
            data-testid="playfield-mount"
            data-scale={displayFit.logicalScale}
            data-scale-mode={settings.displayScaleMode}
            style={{ width: displayFit.displayW, height: displayFit.displayH }}
          />
        </div>
      </main>

      <aside className="fs-wing fs-wing-right" aria-label={coop ? 'Player 2 wing' : 'Player 1 wing'}>
        <header className="fs-wing-cap is-right">
          <button
            type="button"
            className="fs-btn fs-bezel-btn"
            tabIndex={modalOpen ? -1 : undefined}
            aria-hidden={modalOpen ? true : undefined}
            onClick={() => actions.toggleFullscreen()}
            data-testid="btn-fullscreen"
            aria-label="Toggle fullscreen (F11)"
          >
            <Icon name="fullscreen" size={12} /> <kbd>F11</kbd>
          </button>
          <button
            type="button"
            className="fs-btn fs-bezel-btn"
            tabIndex={modalOpen ? -1 : undefined}
            aria-hidden={modalOpen ? true : undefined}
            onClick={() => actions.setPaused(!s.paused)}
            data-testid="btn-pause"
            aria-label={s.paused ? 'Resume (Esc)' : 'Pause (Esc)'}
          >
            <Icon name={s.paused ? 'play' : 'pause'} size={12} /> <kbd>ESC</kbd>
          </button>
        </header>
        {coop ? (
          <>
            <ScoreBlock s={s} part="sector" />
            <PilotPanel p={p2} tags={pilotPanelHangarTags(s.saveV3.p2Loadout)} s={s} />
          </>
        ) : (
          <PilotPanel p={p1} tags={pilotPanelHangarTags(s.saveV3.p1Loadout)} s={s} />
        )}
      </aside>

      <div className="fs-overlay-slot">{children}</div>
    </div>
  );
}
