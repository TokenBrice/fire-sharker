// Fire Sharker v0.7 — Combat Frame: integer-scaled 270×360 playfield well flanked by
// tactical telemetry wings (Solo: score wing + 1P wing · Local 2P: 1P crimson + 2P gold).
// Zero vertical chrome (IMPLEMENTATION_PLAN_V0.8 §4): the well takes the full cabinet height so 720p
// lands on 2× and 1080p on 3× logical. The only HUD drawn over the canvas is the slim in-field boss bar
// and its banners (owner decision D11) at the top of the playfield; sector/stage titles live in the wings.
//
// Pilot panel: plane callsign, Lv 1–6 P-progress bar, Overhaul family / rank pills, Module Bays x/6,
// module rerolls left, 1–2 shield pips, Volt Wasp `NO BAY`, pure Score. Zero meta-currency text.
//
// Otherwise only `children` (modal overlays: pause / Refit Bay / debrief) may cover the playfield.
import { memo, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { BossHudSnapshot, GameActions, HudSnapshot, PilotHudSnapshot } from '@app/hudStore';
import { RENDER_H, RENDER_W, type DisplayScaleMode } from '@content/display';
import { STRINGS_EN } from '@content/strings.en';
import { CHAKRAM_TEMPO_MAX_STACKS, MAX_EXTENDS_PER_SORTIE, pIconsRequiredForNextTier } from '@sim/constants';
import type { WeaponId } from '@content/types';
import { WEAPON_PLANES } from '@content/weaponPlanes';
import { CLASSIC_SECTOR_ORDER } from '@content/classic';
import { Badge, Gauge, Icon, Pips, Readout, cx } from '../kit';
import {
  WEAPON_HUE,
  fitPlayfieldDisplay,
  formatBpsPercent,
  formatCount,
  formatCountdown,
  formatMultiplier,
  formatScore,
  formatSeconds,
  medalProgress,
  nextLevelHint,
  pilotStatusLabel,
  pipStates,
  ratioPercent,
  stageWord,
  weaponLevelDelta,
  type PlayfieldDisplayFit,
  type WeaponLevelDelta,
} from '../format';
import { moduleBayLabel, overhaulFamilyPills, overhaulPillLabel } from '../buildModel';
import { BezelBadges } from './BezelBadges';
import { V8WingCabinet, resolveActiveBossDossier } from './V8WingCabinet'; // p6 (#18) + R2-1C
import { activeOverlay } from '../overlays/visibility';
import '../styles/r2Presentation.css';
import './combatTelemetry.css';
import { TouchControls } from './TouchControls';
import { GuardPips } from './GuardPips';
import { SlimHud, useTouchPress } from './SlimHud';
import { useSlimFlight } from './useSlimFlight';
import { fittedActiveModule, formatBombStock } from './activeModule';
import { useTouchLayout } from '../useTouchLayout';

export interface CombatFrameProps {
  readonly snapshot: HudSnapshot;
  readonly actions: GameActions;
  readonly canvasMountRef: RefObject<HTMLDivElement | null>;
  readonly children?: ReactNode;
}

/** Level-up delta badge lifetime in sim ticks (frozen while paused). */
export const LEVEL_UP_FLASH_TICKS = 150;
/** Fresh power-pip bloom lifetime in sim ticks (~320 ms at 60 Hz). */
export const PIP_FRESH_TICKS = 20;
/** Level-badge punch lifetime in sim ticks (~400 ms at 60 Hz). */
export const LEVEL_PUNCH_TICKS = 24;
const MAX_SHIP_PIPS = 6;
/** Dense-peak VFX coverage budget (D-044). */
const VFX_COVERAGE_BUDGET_PCT = 50;

// ─────────────────────────────────────────────────────────────────────────────
// Unified 540×720 playfield display scaling
// ─────────────────────────────────────────────────────────────────────────────

function isCoarsePointer(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches
  );
}

function sameFit(a: PlayfieldDisplayFit, b: PlayfieldDisplayFit): boolean {
  return (
    a.displayW === b.displayW &&
    a.displayH === b.displayH &&
    a.logicalScale === b.logicalScale &&
    a.outDevW === b.outDevW &&
    a.outDevH === b.outDevH &&
    a.isExactInteger === b.isExactInteger
  );
}

function usePlayfieldDisplay(
  wellRef: RefObject<HTMLDivElement | null>,
  mode: DisplayScaleMode,
): PlayfieldDisplayFit {
  const [fit, setFit] = useState<PlayfieldDisplayFit>(() =>
    fitPlayfieldDisplay(RENDER_W, RENDER_H, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, mode, {
      coarsePointer: isCoarsePointer(),
    }),
  );
  useLayoutEffect(() => {
    const el = wellRef.current;
    if (!el) return;
    const measure = (): void => {
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      const next = fitPlayfieldDisplay(el.clientWidth, el.clientHeight, dpr, mode, { coarsePointer: isCoarsePointer() });
      setFit((prev) => (sameFit(prev, next) ? prev : next));
    };
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(el);
    window.addEventListener('resize', measure);
    // Docking a mouse or folding a hybrid device changes the fit rules without resizing the well.
    const coarse = typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)') : null;
    coarse?.addEventListener?.('change', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
      coarse?.removeEventListener?.('change', measure);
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
  ref.current = levelUpReducer(ref.current, { weaponId: p.weaponId, level: p.weaponLevel, tick: s.tick, inCombat: s.screen === 'combat' });
  return ref.current.flash;
}

export interface PowerPipTrack {
  readonly weaponId: WeaponId;
  readonly level: number;
  /** P icons collected toward the next tier. */
  readonly pIconsInTier: number;
  readonly tick: number;
  /** 0-based index of the P segment that just filled (`-1` when idle). */
  readonly freshPipIdx: number;
  readonly freshStartTick: number;
  /** Start tick of a weapon-level punch (`null` when idle). */
  readonly levelPunchStartTick: number | null;
}

export interface PowerPipSample {
  readonly weaponId: WeaponId;
  readonly level: number;
  readonly maxLevel: number;
  readonly pIconsInTier: number;
  readonly tick: number;
  readonly inCombat: boolean;
}

/**
 * Pure, idempotent tracker for the fresh P-segment bloom (320 ms on a P icon) and the level badge
 * punch on weapon tier-up. Lv 6 is MAX: surplus P pays Score + Capacitor, never a HUD tier.
 */
export function powerPipReducer(prev: PowerPipTrack | null, n: PowerPipSample): PowerPipTrack {
  if (prev === null || !n.inCombat || n.tick === 0 || n.tick < prev.tick || prev.weaponId !== n.weaponId) {
    return {
      weaponId: n.weaponId,
      level: n.level,
      pIconsInTier: n.pIconsInTier,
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
  } else if (n.level < n.maxLevel && n.pIconsInTier > prev.pIconsInTier) {
    freshPipIdx = n.pIconsInTier - 1;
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
    prev.pIconsInTier === n.pIconsInTier &&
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
    pIconsInTier: n.pIconsInTier,
    tick: n.tick,
    freshPipIdx,
    freshStartTick,
    levelPunchStartTick,
  };
}

function usePowerPipTrack(p: PilotHudSnapshot, s: HudSnapshot): PowerPipTrack {
  const ref = useRef<PowerPipTrack | null>(null);
  ref.current = powerPipReducer(ref.current, {
    weaponId: p.weaponId,
    level: p.weaponLevel,
    maxLevel: p.maxWeaponLevel,
    pIconsInTier: p.pIconsInTier,
    tick: s.tick,
    inCombat: s.screen === 'combat',
  });
  return ref.current;
}

// ─────────────────────────────────────────────────────────────────────────────
// Telemetry blocks
// ─────────────────────────────────────────────────────────────────────────────

function resolveSectorName(s: HudSnapshot): string {
  return s.sectorName.length > 0 ? s.sectorName : s.sectorId;
}

function modeBadgeFor(s: HudSnapshot): { readonly text: string; readonly tone: 'violet' | 'cyan' | 'crimson' } | null {
  const sel = s.sortieSelection;
  if (sel.kind === 'boss_practice') return { text: `PRACTICE · PH${sel.phase}`, tone: 'violet' };
  if (sel.kind === 'drop_in') return { text: `DROP-IN · ACT ${sel.act}`, tone: 'cyan' };
  if (sel.threatRank > 0) return { text: `THREAT ${sel.threatRank}`, tone: 'crimson' };
  return null;
}

const ScoreBlock = memo(
  function ScoreBlock({ s, part }: { readonly s: HudSnapshot; readonly part: 'all' | 'score' | 'sector' }) {
    const chainPct = ratioPercent(s.medalChainBps, s.medalChainMaxBps);
    const sectorName = resolveSectorName(s);
    const modeBadge = modeBadgeFor(s);
    const classic = s.campaignMode === 'classic';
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
            <Readout
              label={classic ? stageWord('classic') : STRINGS_EN.hud.sector}
              value={`${String(s.sectorIndex + 1).padStart(2, '0')}`}
              testId="hud-sector"
            />
            <div className="fs-sector-name">{sectorName.toUpperCase()}</div>
            {(modeBadge !== null || s.arcadePure || classic) && (
              <div className="fs-score-badges">
                {classic && (
                  <Badge tone="amber" testId="hud-classic-badge">
                    CLASSIC · {s.sectorIndex + 1}/{CLASSIC_SECTOR_ORDER.length}
                  </Badge>
                )}
                {modeBadge !== null && (
                  <Badge tone={modeBadge.tone} testId="hud-mode-badge">
                    {modeBadge.text}
                  </Badge>
                )}
                {s.arcadePure && (
                  <Badge tone="violet" testId="hud-arcade-pure">
                    ARCADE PURE
                  </Badge>
                )}
              </div>
            )}
            <div className="fs-readout">
              <span className="fs-readout-label">1UP · MEDALS {medalProgress(s.rawMedals, s.extendsAwarded)}</span>
              <Pips states={pipStates(s.extendsAwarded, MAX_EXTENDS_PER_SORTIE)} tone="emerald" label="Extends" testId="hud-extends" />
            </div>
          </>
        )}
      </section>
    );
  },
  (prev, next) =>
    prev.part === next.part &&
    prev.s.score === next.s.score &&
    prev.s.sortieMultiplierBps === next.s.sortieMultiplierBps &&
    prev.s.medalChainBps === next.s.medalChainBps &&
    prev.s.medalChainMaxBps === next.s.medalChainMaxBps &&
    prev.s.sectorId === next.s.sectorId &&
    prev.s.sectorName === next.s.sectorName &&
    prev.s.sectorIndex === next.s.sectorIndex &&
    prev.s.campaignMode === next.s.campaignMode &&
    prev.s.sortieSelection === next.s.sortieSelection &&
    prev.s.arcadePure === next.s.arcadePure &&
    prev.s.rawMedals === next.s.rawMedals &&
    prev.s.extendsAwarded === next.s.extendsAwarded,
);

/** ACTIVE row: shown while any Active Module is fitted or its cooldown is cycling. */
export function showActiveRow(p: Pick<PilotHudSnapshot, 'modules' | 'activeCooldownTicks'>): boolean {
  return fittedActiveModule(p.modules) !== null || p.activeCooldownTicks > 0;
}

function ModuleCues({ p, boss }: { p: PilotHudSnapshot; boss: boolean }) {
  const cues = [];
  if ((p.focusCoastTicks ?? 0) > 0) cues.push('COAST');
  if (p.modules.includes('sys_hull_vector_thrusters')) cues.push('VEC +10%');
  if (!boss && p.modules.includes('sys_tac_sabot_core')) cues.push('PIERCE +1');
  if (p.focusHeld && p.modules.includes('sys_focus_dive_planes')) cues.push('DIVE');
  if (p.modules.includes('sys_hull_breakaway')) {
    cues.push('BREAKAWAY');
    if ((p.breakawayTicks ?? 0) > 0) cues.push('BOOST');
  }
  if (p.modules.includes('sys_warhead_reserve_pump') && p.shieldCharges === p.maxShieldCharges &&
      p.bombs < (p.halfCharges ? p.maxBombs * 2 : p.maxBombs)) {
    cues.push(p.bombs === 0 ? 'PUMP 50%' : 'PUMP 12.5%');
  }
  if (cues.length === 0) return null;
  return (
    <div className="fs-module-cues" aria-label="Module effects">
      {cues.map(cue => <span key={cue}>{cue}</span>)}
    </div>
  );
}

function modulesEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function pilotHudEqual(a: PilotHudSnapshot, b: PilotHudSnapshot, coop: boolean): boolean {
  if (a === b) return true;
  return (
    a.pilot === b.pilot &&
    a.active === b.active &&
    a.status === b.status &&
    a.weaponId === b.weaponId &&
    a.weaponLevel === b.weaponLevel &&
    a.maxWeaponLevel === b.maxWeaponLevel &&
    a.pIconsInTier === b.pIconsInTier &&
    a.upgradeMask === b.upgradeMask &&
    a.moduleMask === b.moduleMask &&
    a.moduleRerollsRemaining === b.moduleRerollsRemaining &&
    a.lives === b.lives &&
    a.bombs === b.bombs &&
    a.maxBombs === b.maxBombs &&
    a.halfCharges === b.halfCharges &&
    a.bombFragmentPercent === b.bombFragmentPercent &&
    a.shieldCharges === b.shieldCharges &&
    a.maxShieldCharges === b.maxShieldCharges &&
    a.capacitorPercent === b.capacitorPercent &&
    a.capacitorLockoutTicks === b.capacitorLockoutTicks &&
    a.chargeMintCooldownTicks === b.chargeMintCooldownTicks &&
    a.minChargeRechargeTicks === b.minChargeRechargeTicks &&
    a.activeCooldownTicks === b.activeCooldownTicks &&
    a.stasisPercent === b.stasisPercent &&
    a.stasisActive === b.stasisActive &&
    a.autofireEnabled === b.autofireEnabled &&
    a.focusHeld === b.focusHeld &&
    a.chilled === b.chilled &&
    a.windDir === b.windDir &&
    a.beaconRemainingTicks === b.beaconRemainingTicks &&
    a.beaconTouched === b.beaconTouched &&
    (a.trophyGuardUses ?? 0) === (b.trophyGuardUses ?? 0) &&
    ((a.focusCoastTicks ?? 0) > 0) === ((b.focusCoastTicks ?? 0) > 0) &&
    ((a.breakawayTicks ?? 0) > 0) === ((b.breakawayTicks ?? 0) > 0) &&
    (a.kineticTempo ?? 0) === (b.kineticTempo ?? 0) &&
    (!coop || (a.stats.grazes === b.stats.grazes && a.stats.kills === b.stats.kills)) &&
    modulesEqual(a.modules, b.modules)
  );
}

export const PilotPanel = memo(
  function PilotPanel({ p, s }: { readonly p: PilotHudSnapshot; readonly s: HudSnapshot }) {
  const slot = p.pilot === 0 ? 'p1' : 'p2';
  const status = pilotStatusLabel(p.status);
  const plane = WEAPON_PLANES[p.weaponId];
  const isMax = p.weaponLevel >= p.maxWeaponLevel;
  const lockout = p.capacitorLockoutTicks > 0;
  const capTone = lockout ? 'crimson' : p.capacitorPercent >= 100 ? 'cyan' : 'emerald';
  const benched = p.status === 'SittingOut' || p.status === 'Eliminated' || !p.active;
  const activeModule = fittedActiveModule(p.modules);
  const levelUp = useLevelUpFlash(p, s);
  const pipTrack = usePowerPipTrack(p, s);
  const levelPunchActive = pipTrack.levelPunchStartTick !== null;
  const focusHeld = p.focusHeld;
  const pNeed = pIconsRequiredForNextTier(p.weaponLevel, p.maxWeaponLevel);
  const clampedP = Math.min(Math.max(0, p.pIconsInTier), pNeed);
  const pPercent = isMax ? 100 : ratioPercent(clampedP, Math.max(1, pNeed));
  const hint = nextLevelHint(p.weaponId, p.weaponLevel, p.pIconsInTier, p.maxWeaponLevel);
  const pills = overhaulFamilyPills(p.weaponId, p.upgradeMask);
  const hasDebuff = p.chilled || p.windDir !== 0;
  const shieldCooldownSec = Math.round(p.minChargeRechargeTicks / 60);
  const showRefitBuild = !s.arcadePure;

  return (
    <section
      className={cx('fs-panel fs-pilot', `is-${slot}`, benched && 'is-benched', p.status === 'DownedBeacon' && 'is-downed', focusHeld && 'is-focused')}
      aria-label={`Pilot ${p.pilot + 1} telemetry`}
      data-testid={`hud-pilot-${slot}`}
      data-status={p.status}
      data-focus={focusHeld ? 'on' : 'off'}
    >
      <header className="fs-pilot-head">
        <span className="fs-pilot-tag">{p.pilot === 0 ? '1P' : '2P'}{s.online?.pilot === p.pilot && ' · YOU'}</span>
        <span className={cx('fs-pilot-airframe', `hue-${WEAPON_HUE[p.weaponId]}`)} data-testid={`hud-plane-${slot}`} title={plane.displayName}>
          {plane.callsign.toUpperCase()}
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
          {s.sortieSelection.kind === 'boss_practice' ? 'SITTING OUT · PRACTICE' : `SITTING OUT · REJOINS NEXT ${stageWord(s.campaignMode)}`}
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
              NO BAY
            </span>
          ) : (
            <>
              {p.halfCharges ? (
                <Pips
                  states={pipStates(p.bombs, p.maxBombs * 2)}
                  tone="amber"
                  label={`Half-charges (${formatBombStock(p)} bombs)`}
                  testId={`hud-bombs-${slot}`}
                />
              ) : (
                <Pips states={pipStates(p.bombs, p.maxBombs)} tone="amber" label="Bombs" testId={`hud-bombs-${slot}`} />
              )}
              <span className="fs-frag" title="Bomb fragment">
                +<Gauge percent={p.bombFragmentPercent} tone="amber" segments={5} label="Bomb fragment" className="is-mini" />
              </span>
            </>
          )}
        </span>

        <span className="fs-readout-label">{STRINGS_EN.hud.shield}</span>
        <span className="fs-pilot-val fs-shield-cells" data-testid={`hud-shield-${slot}`} data-value={p.shieldCharges} data-max={p.maxShieldCharges}>
          {pipStates(p.shieldCharges, p.maxShieldCharges).map((on, i) => (
            <span key={i} className={cx('fs-cell', on && 'on')} aria-hidden="true">
              <Icon name="shield" size={11} />
            </span>
          ))}
          <GuardPips pilot={p} />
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
          `hue-${WEAPON_HUE[p.weaponId]}`,
          levelUp !== null && 'is-levelup',
          levelPunchActive && 'is-level-punch',
          isMax && 'is-max',
          focusHeld && 'is-focused',
        )}
        data-testid={`hud-loadout-${slot}`}
        data-weapon={p.weaponId}
        data-upgrade-mask={p.upgradeMask}
      >
        <div className="fs-weapon-head">
          <span className="fs-weapon-name" data-testid={`hud-weapon-${slot}`}>
            {plane.pillarLabel.toUpperCase()}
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
          <span className="fs-p-progress" data-testid={`hud-p-progress-${slot}`} data-need={pNeed} data-value={clampedP}>
            <span className={cx('fs-power-tag', isMax && 'is-max')} data-testid={`hud-power-tag-${slot}`}>
              {isMax ? `LV ${p.weaponLevel} · MAX` : `LV ${p.weaponLevel} · ${clampedP}/${pNeed} P`}
            </span>
            <Gauge
              percent={pPercent}
              tone="amber"
              segments={Math.max(1, isMax ? 6 : pNeed)}
              label={isMax ? 'Weapon level MAX' : `Power progress ${clampedP} of ${pNeed}`}
              className={cx('fs-p-bar', pipTrack.freshPipIdx >= 0 && 'is-fresh')}
            />
          </span>
        </div>
        {hint !== null && (
          <div className="fs-next-hint" data-testid={`hud-next-${slot}`}>
            {hint}
          </div>
        )}
        {p.weaponId === 'wpn_chakram' && (() => {
          const tempo = Math.max(0, Math.min(CHAKRAM_TEMPO_MAX_STACKS, Math.floor(p.kineticTempo ?? 0)));
          return (
            <div className="fs-tempo-row" data-testid={`hud-tempo-${slot}`} data-tempo={tempo}>
              <span className="fs-readout-label">TEMPO</span>
              <Pips
                states={pipStates(tempo, CHAKRAM_TEMPO_MAX_STACKS)}
                tone="cobalt"
                label={`Kinetic Tempo ${tempo} of ${CHAKRAM_TEMPO_MAX_STACKS}`}
                testId={`hud-tempo-pips-${slot}`}
              />
              <span className="fs-tempo-val">{tempo}/{CHAKRAM_TEMPO_MAX_STACKS}</span>
            </div>
          );
        })()}
        {showRefitBuild && (
          <div className="fs-hud-overhauls" data-testid={`hud-overhauls-${slot}`} aria-label="Overhaul families">
            {pills.map((pill) => (
              <Badge
                key={pill.familyIndex}
                tone={pill.rank === 0 ? 'off' : pill.isCapstone ? 'amber' : 'cyan'}
                className={cx('fs-overhaul-pill', pill.isCapstone && 'is-capstone')}
              >
                {overhaulPillLabel(pill)}
              </Badge>
            ))}
          </div>
        )}
        {showRefitBuild && (
          <div className="fs-hud-modules" data-testid={`hud-modules-${slot}`}>
            <Badge tone={p.modules.length > 0 ? 'emerald' : 'off'} testId={`hud-module-count-${slot}`}>
              MODULES {moduleBayLabel(p.modules)}
            </Badge>
            <Badge tone={p.moduleRerollsRemaining > 0 ? 'cyan' : 'off'} testId={`hud-rerolls-${slot}`}>
              REROLL {p.moduleRerollsRemaining}
            </Badge>
          </div>
        )}
        {showRefitBuild && <ModuleCues p={p} boss={s.boss.active} />}
        {hasDebuff && (
          <div className="fs-hud-debuffs" data-testid={`hud-debuffs-${slot}`} role="status">
            {p.chilled && (
              <Badge tone="cyan" testId={`hud-chilled-${slot}`}>
                <Icon name="frost" size={10} /> CHILLED
              </Badge>
            )}
            {p.windDir !== 0 && (
              <Badge tone="cobalt" testId={`hud-wind-${slot}`}>
                <Icon name="wind" size={10} /> {p.windDir < 0 ? '◄ CROSSWIND' : 'CROSSWIND ►'}
              </Badge>
            )}
          </div>
        )}
        <div className={cx('fs-weapon-sub fs-stance-row', !(focusHeld || p.autofireEnabled) && 'is-idle')} data-testid={`hud-stance-${slot}`}>
          {focusHeld && (
            <Badge tone="cyan" className="fs-focus-pill" testId={`hud-focus-${slot}`}>
              <Icon name="target" size={10} /> DODGE
            </Badge>
          )}
          <span
            className={cx('fs-auto-slot', !p.autofireEnabled && 'is-inactive')}
            data-active={p.autofireEnabled ? 'true' : 'false'}
            aria-hidden={!p.autofireEnabled || undefined}
          >
            {p.autofireEnabled ? (
              <Badge tone="emerald" testId={`hud-auto-${slot}`}>
                AUTO
              </Badge>
            ) : (
              <Badge tone="off">AUTO</Badge>
            )}
          </span>
        </div>
        {showActiveRow(p) && (
          <div className="fs-avionics" data-testid={`hud-active-${slot}`}>
            <span className="fs-readout-label">
              {activeModule && <img src={activeModule.icon} alt="" width={16} height={16} />}
              {activeModule?.label ?? 'ACTIVE'}
            </span>
            {activeModule?.gauge ? (
              <Gauge
                percent={p.stasisPercent}
                tone={p.stasisActive ? 'cyan' : p.stasisPercent >= 100 ? 'emerald' : 'amber'}
                segments={6}
                label="Stasis gauge"
                className="is-mini"
                testId={`hud-stasis-${slot}`}
              />
            ) : p.activeCooldownTicks > 0 ? (
              <span className="fs-dim">{formatSeconds(p.activeCooldownTicks)}</span>
            ) : (
              <span className="tone-emerald">READY</span>
            )}
          </div>
        )}
      </div>

      {s.mode === 'coop' && (
        <div className="fs-pilot-stats" aria-label="Pilot stats">
          <span>GRZ {p.stats.grazes}</span>
          <span>KIL {p.stats.kills}</span>
        </div>
      )}
    </section>
  );
  },
  (prev, next) =>
    prev.s.tick === next.s.tick &&
    (prev.s.screen === 'combat') === (next.s.screen === 'combat') &&
    prev.s.arcadePure === next.s.arcadePure &&
    prev.s.mode === next.s.mode &&
    prev.s.campaignMode === next.s.campaignMode &&
    prev.s.boss.active === next.s.boss.active &&
    prev.s.online?.pilot === next.s.online?.pilot &&
    prev.s.sortieSelection.kind === next.s.sortieSelection.kind &&
    pilotHudEqual(prev.p, next.p, next.s.mode === 'coop'),
);

function defaultBannerCaption(banner: HudSnapshot['banner'], bossWarning: boolean, classic: boolean): string | null {
  if (banner?.audioCaption !== undefined && banner.audioCaption.length > 0) return banner.audioCaption;
  if (banner?.kind === 'boss_warning' || bossWarning) return '[KLAXON] BOSS WARNING';
  if (banner?.kind === 'miniboss_caution') return '[CHIME] CAUTION';
  if (banner?.kind === 'sector_clear') return `[FANFARE] ${classic ? 'STAGE' : 'SECTOR'} CLEAR`;
  if (banner?.kind === 'boss_phase') return '[CHIME] PHASE SHIFT';
  if (banner?.kind === 'sector_start') return `[CHIME] ${classic ? 'STAGE' : 'SECTOR'} START`;
  return null;
}

const BossStrip = memo(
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

export function TouchHud({
  s,
  p1,
  actions,
  modalOpen,
  wingCaption,
}: {
  readonly s: HudSnapshot;
  readonly p1: PilotHudSnapshot;
  readonly actions: GameActions;
  readonly modalOpen: boolean;
  readonly wingCaption: string | null;
}) {
  const isMax = p1.weaponLevel >= p1.maxWeaponLevel;
  const pNeed = pIconsRequiredForNextTier(p1.weaponLevel, p1.maxWeaponLevel);
  const clampedP = Math.min(Math.max(0, p1.pIconsInTier), pNeed);
  const lockout = p1.capacitorLockoutTicks > 0;
  const capTone = lockout ? 'crimson' : p1.capacitorPercent >= 100 ? 'cyan' : 'emerald';
  const stageCode = `${s.campaignMode === 'classic' ? 'C' : 'S'}${String(s.sectorIndex + 1).padStart(2, '0')}`;
  const sectorName = resolveSectorName(s).toUpperCase();
  const canFullscreen = typeof document !== 'undefined' && Boolean(document.fullscreenEnabled);
  const fullscreenPress = useTouchPress(() => actions.toggleFullscreen(), modalOpen);
  const pausePress = useTouchPress(() => actions.setPaused(true), modalOpen);

  return (
    <div className="fs-touch-hud" data-testid="touch-hud">
      <section className="fs-touch-hud-stats" aria-label="Sortie status">
        <div className="fs-touch-stat-row is-primary">
          {s.online && <strong>P{s.online.pilot + 1}</strong>}
          <span className="fs-touch-score" aria-label={`Score ${s.score}`}>
            {formatCount(s.score)}
          </span>
          <span className="fs-touch-stage" aria-label={`${stageWord(s.campaignMode)} ${s.sectorIndex + 1}`}>
            <b>{stageCode}</b>
            <span className="fs-touch-sector-name">{sectorName}</span>
          </span>
          <span className={cx('fs-touch-lv', `hue-${WEAPON_HUE[p1.weaponId]}`, isMax && 'is-max')}>
            {isMax ? 'MAX' : `LV${p1.weaponLevel}`}
            {!isMax && <small className="fs-touch-p">{clampedP}/{pNeed}P</small>}
          </span>
        </div>

        <div className="fs-touch-stat-row is-vitals">
          <span className="fs-touch-metric">
            <span className="fs-touch-k">LIVES</span> <b>{p1.lives}</b>
          </span>
          <span className="fs-touch-metric fs-touch-shields">
            <span className="fs-touch-k">SH</span>
            <span className="fs-touch-shield-pips" aria-label={`${p1.shieldCharges} of ${p1.maxShieldCharges} shield charges`}>
              {pipStates(p1.shieldCharges, p1.maxShieldCharges).map((on, i) => (
                <span key={i} className={cx('fs-touch-pip', on && 'is-on')} />
              ))}
            </span>
            <GuardPips pilot={p1} />
          </span>
          <span
            className={cx('fs-touch-cap', `tone-${capTone}`, lockout && 'is-locked')}
            aria-label={`Capacitor ${p1.capacitorPercent}%`}
          >
            <span className="fs-touch-cap-track" aria-hidden="true">
              <span className="fs-touch-cap-fill" style={{ width: `${Math.min(100, Math.max(0, p1.capacitorPercent))}%` }} />
            </span>
            <span className="fs-touch-cap-pct">{lockout ? 'LCK' : `${p1.capacitorPercent}%`}</span>
          </span>
          {p1.maxBombs > 0 ? (
            <span className="fs-touch-metric is-bombs">
              <span className="fs-touch-k">B</span> <b>{formatBombStock(p1)}</b>
            </span>
          ) : (
            <span className="fs-touch-metric is-nobay">NO BAY</span>
          )}
        </div>
        <div className="fs-touch-stat-row fs-touch-progress">
          <span>1UP · MEDALS {medalProgress(s.rawMedals, s.extendsAwarded)}</span>
          <span data-focus={p1.focusHeld ? 'on' : 'off'}>{(p1.focusCoastTicks ?? 0) > 0 ? 'COAST' : p1.focusHeld ? 'FOCUS ON' : 'TAP FOCUS'}</span>
        </div>
      </section>

      <div className="fs-touch-hud-ctrl" aria-label="Cabinet controls">
        <div className="fs-touch-ctrl-btns">
          {canFullscreen && (
            <button
              type="button"
              className="fs-touch-icon-btn"
              aria-label="Toggle fullscreen"
              disabled={modalOpen}
              {...fullscreenPress}
            >
              <Icon name="fullscreen" size={16} />
            </button>
          )}
          <button
            type="button"
            className="fs-touch-pause-btn"
            disabled={modalOpen}
            {...pausePress}
          >
            Pause
          </button>
        </div>
        {wingCaption && (
          <span className="fs-touch-caption" role="status" aria-live="polite">
            {wingCaption}
          </span>
        )}
        <BezelBadges snapshot={s} actions={actions} />
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Frame
// ─────────────────────────────────────────────────────────────────────────────

export function CombatFrame({ snapshot: s, actions, canvasMountRef, children }: CombatFrameProps) {
  const wellRef = useRef<HTMLDivElement | null>(null);
  const touch = useTouchLayout();
  const settings = s.profileV4.settings;
  const displayFit = usePlayfieldDisplay(wellRef, settings.displayScaleMode);
  const coop = s.mode === 'coop';
  const [p1, p2] = s.pilots;
  const singleGrip = !coop || !!s.online;
  const portraitPhone = useSlimFlight();
  const slim = touch && singleGrip && portraitPhone;
  const fieldSize = slim ? { width: '100%', height: '100%' } : { width: displayFit.displayW, height: displayFit.displayH };
  const localPilot = s.pilots[s.online?.pilot ?? 0];
  const modalOpen = activeOverlay(s) !== null;
  const fieldShowsBanner = s.banner !== null || s.boss.warningBannerTicks > 0;
  const showWingAlert = !fieldShowsBanner && s.alertBanner !== null;
  // Touch layouts have a single alert line, so it shows whether or not captions are on.
  const touchAlert = showWingAlert ? s.alertBanner : null;
  const wingCaption = settings.audioAlertBanners ? touchAlert : null;
  const bossDossier = resolveActiveBossDossier(s);
  const eliteAlert =
    Boolean(s.eliteActive) ||
    s.banner?.kind === 'miniboss_caution' ||
    s.banner?.kind === 'boss_warning' ||
    s.boss.warningBannerTicks > 0;

  return (
    <div
      className={cx('fs-root fs-cabinet', coop ? 'is-coop' : 'is-solo', s.online && 'is-online')}
      data-testid="combat-frame"
      data-slim={slim || undefined}
      data-mode={s.mode}
      data-campaign={s.campaignMode}
      data-reduced-flash={settings.reducedFlash ? 'on' : 'off'}
      data-cvd={settings.colorBlindMode}
    >
      {(!touch || !singleGrip) && <aside className="fs-wing fs-wing-left" aria-label={coop ? 'Player 1 wing' : 'Score wing'}>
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
            <PilotPanel p={p1} s={s} />
          </>
        ) : (
          <ScoreBlock s={s} part="all" />
        )}
        {s.showF3Overlay && <DevReadout s={s} />}
        {!s.showF3Overlay && (
          <V8WingCabinet
            side="left"
            coop={coop}
            bossActive={s.boss.active}
            eliteAlert={eliteAlert}
            weaponId={p1.weaponId}
            capacitorPct={p1.capacitorPercent}
            capacitorLockout={p1.capacitorLockoutTicks > 0}
            shieldCharges={p1.shieldCharges}
            kineticTempo={p1.kineticTempo ?? 0}
            bossDossierId={bossDossier?.bossId ?? null}
            bossDossierName={bossDossier?.name ?? null}
            bossWarning={bossDossier?.warning ?? false}
          />
        )}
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
      </aside>}

      {touch && singleGrip && (
        <>
          {slim
            ? <SlimHud s={s} pilot={localPilot} actions={actions} modalOpen={modalOpen} caption={touchAlert} />
            : <TouchHud s={s} p1={localPilot} actions={actions} modalOpen={modalOpen} wingCaption={touchAlert} />}
          {!modalOpen && <TouchControls pilot={localPilot} setMask={actions.setTouchMask} slim={slim} watch={actions.watchTouchZones}
            captureLost={s.webglContextLost} />}
        </>
      )}

      <main className="fs-stage">
        <div className="fs-well" ref={wellRef}>
          <div className="fs-playfield-frame" style={fieldSize}>
            <div
              className="fs-playfield"
              ref={canvasMountRef}
              data-testid="playfield-mount"
              data-scale={displayFit.logicalScale}
              data-scale-mode={settings.displayScaleMode}
              data-slim={slim || undefined}
              style={fieldSize}
            />
            <BossStrip boss={s.boss} s={s} />
          </div>
        </div>
      </main>

      {(!touch || !singleGrip) && <aside className="fs-wing fs-wing-right" aria-label={coop ? 'Player 2 wing' : 'Player 1 wing'}>
        <header className="fs-wing-cap is-right">
          <button
            type="button"
            className="fs-btn fs-bezel-btn"
            tabIndex={modalOpen ? -1 : undefined}
            aria-hidden={modalOpen ? true : undefined}
            onClick={(e) => {
              e.currentTarget.blur();
              actions.toggleFullscreen();
            }}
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
            onClick={(e) => {
              e.currentTarget.blur();
              actions.setPaused(!s.paused);
            }}
            data-testid="btn-pause"
            data-paused={s.paused ? 'true' : 'false'}
            aria-label={s.paused ? 'Resume (Esc)' : 'Pause (Esc)'}
          >
            <Icon name={s.paused ? 'play' : 'pause'} size={12} /> <kbd>ESC</kbd>
          </button>
        </header>
        {coop ? (
          <>
            <ScoreBlock s={s} part="sector" />
            <PilotPanel p={p2} s={s} />
          </>
        ) : (
          <PilotPanel p={p1} s={s} />
        )}
        <V8WingCabinet side="right" coop={coop} />
      </aside>}

      <div className="fs-overlay-slot">{children}</div>
      {s.webglContextLost && (
        <div role="status" className="fs-alert tone-amber"
          style={{ position: 'absolute', inset: '4% 0 auto', zIndex: 60, textAlign: 'center',
            background: '#101621', padding: '8px', pointerEvents: 'none' }}>
          Display interrupted. Restoring graphics…
        </div>
      )}
    </div>
  );
}
