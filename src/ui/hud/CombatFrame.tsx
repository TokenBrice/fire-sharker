// Fire Sharker v0.2 — Combat Frame: integer-scaled 270×360 playfield well flanked by
// tactical telemetry wings (Solo: score wing + 1P wing · Local 2P: 1P crimson + 2P gold).
// Vertical chrome is limited to the 52px boss strip so a 800px-tall window still fits 2×.
//
// Strictly outside the playfield: nothing here is ever positioned over the canvas.
// The only thing that may cover it is `children` (modal overlays: pause / retrofit / debrief).
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { BossHudSnapshot, GameActions, HudSnapshot, PilotHudSnapshot } from '@app/hudStore';
import { RENDER_H, RENDER_W, type DisplayScaleMode } from '@content/display';
import type { PilotLoadoutV3, UserSettingsSave } from '@content/saveTypes';
import { AIRFRAMES } from '@content/airframes';
import { HAMMERS, SPONSORS, SPONSOR_ORDER } from '@content/boons';
import { CONTENT_REGISTRY } from '@content/registry';
import { STRINGS_EN } from '@content/strings.en';
import { MEDAL_CHAIN_MAX_BPS, pIconsRequiredForNextTier } from '@sim/constants';
import type { WeaponId } from '@content/types';
import { Badge, Gauge, Icon, Pips, Readout, cx, promptGlyphs } from '../kit';
import { detectPadFamily, useInputModality, type InputModality, type PadFamily } from '../nav/inputModality';
import {
  SPONSOR_TONE,
  WEAPON_HUE,
  WEAPON_SHORT,
  fitPlayfieldDisplay,
  formatBpsPercent,
  formatCount,
  formatCountdown,
  formatMultiplier,
  formatScore,
  formatSeconds,
  inactiveWeaponId,
  nextLevelHint,
  overdriveBps,
  pilotStatusLabel,
  pipStates,
  pomOverchargeLabel,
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
/** Weapon-swap HUD cue pulse duration in sim ticks (10s @ 60 Hz; pause-safe). */
export const SWAP_CUE_PULSE_TICKS = 600;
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
// Weapon-swap HUD cue tracking (pure reducer — pause-safe & StrictMode idempotent)
// ─────────────────────────────────────────────────────────────────────────────

export interface SwapCueTrack {
  readonly weaponId: WeaponId;
  readonly startTick: number;
  readonly lastTick: number;
  readonly dismissed: boolean;
  readonly pulsing: boolean;
}

export interface SwapCueSample {
  readonly activeWeaponId: WeaponId;
  readonly hasSecondary: boolean;
  readonly swapRampTicksRemaining: number;
  readonly tick: number;
  readonly inCombat: boolean;
  readonly reducedFlash: boolean;
}

/**
 * Tracks the non-intrusive HUD weapon-swap cue pulse.
 *  - Driven strictly from sim `s.tick` (pause-safe).
 *  - Resets on `tick === 0 || tick < prev.lastTick || !inCombat`.
 *  - Dismisses once the pilot swaps (`activeWeaponId !== prev.weaponId || swapRampTicksRemaining > 0`)
 *    or after `SWAP_CUE_PULSE_TICKS` (600 ticks).
 *  - Pulse is disabled whenever `reducedFlash` is enabled.
 */
export function swapCueReducer(prev: SwapCueTrack | null, n: SwapCueSample): SwapCueTrack {
  if (prev === null || !n.inCombat || n.tick === 0 || n.tick < prev.lastTick) {
    const dismissed = !n.hasSecondary || n.swapRampTicksRemaining > 0;
    const pulsing = n.inCombat && !dismissed && !n.reducedFlash;
    if (
      prev !== null &&
      prev.weaponId === n.activeWeaponId &&
      prev.startTick === n.tick &&
      prev.lastTick === n.tick &&
      prev.dismissed === dismissed &&
      prev.pulsing === pulsing
    ) {
      return prev;
    }
    return { weaponId: n.activeWeaponId, startTick: n.tick, lastTick: n.tick, dismissed, pulsing };
  }
  const swapped = n.activeWeaponId !== prev.weaponId || n.swapRampTicksRemaining > 0;
  const dismissed = prev.dismissed || !n.hasSecondary || swapped;
  const pulsing = !dismissed && !n.reducedFlash && n.tick - prev.startTick < SWAP_CUE_PULSE_TICKS;
  if (
    prev.weaponId === n.activeWeaponId &&
    prev.lastTick === n.tick &&
    prev.dismissed === dismissed &&
    prev.pulsing === pulsing
  ) {
    return prev;
  }
  return {
    weaponId: n.activeWeaponId,
    startTick: prev.startTick,
    lastTick: n.tick,
    dismissed,
    pulsing,
  };
}

/** Format a KeyboardEvent `code` into a short keycap label for the swap cue chip. */
export function formatSwapKeyCap(code: string): string {
  if (code.startsWith('Key') && code.length === 4) return code.slice(3).toUpperCase();
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  if (code === 'Space') return 'SPC';
  if (code === 'Tab') return 'TAB';
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'SHIFT';
  if (code === 'ControlLeft' || code === 'ControlRight') return 'CTRL';
  return code.toUpperCase();
}

/** Primary swap keycap derived from `settings.keyBindings.swap` (defaults to `['C']`). */
export function swapPromptKeys(keyBindings: UserSettingsSave['keyBindings']): readonly string[] {
  const bound = keyBindings['swap'];
  const first = bound?.[0];
  if (first !== undefined && first.length > 0) return [formatSwapKeyCap(first)];
  return ['C'];
}

/**
 * Resolve per-pilot swap-cue glyph modality:
 * - In local 2P (`mode === 'coop'`), reads the pilot's own source from `coopInputStatus`
 *   (`p1Source` / `p2Source`) so P2 on gamepad never flips to `C` when P1 presses keys.
 * - In solo, follows the global input modality (`gamepad` vs `keyboard`).
 */
export function pilotSwapModality(
  pilot: 0 | 1,
  mode: HudSnapshot['mode'],
  coopInputStatus: HudSnapshot['coopInputStatus'],
  globalModality: InputModality,
): InputModality {
  if (mode === 'coop') {
    const src = pilot === 0 ? coopInputStatus.p1Source : coopInputStatus.p2Source;
    if (src !== null && src.startsWith('gamepad')) return 'gamepad';
    if (src === 'keyboard') return 'keyboard';
  }
  return globalModality === 'gamepad' ? 'gamepad' : 'keyboard';
}

/** Resolve per-pilot gamepad family in co-op when a specific `gamepad:<index>` source is bound. */
export function pilotSwapPadFamily(
  pilot: 0 | 1,
  mode: HudSnapshot['mode'],
  coopInputStatus: HudSnapshot['coopInputStatus'],
  globalPadFamily: PadFamily,
): PadFamily {
  if (mode === 'coop') {
    const src = pilot === 0 ? coopInputStatus.p1Source : coopInputStatus.p2Source;
    if (src !== null && src.startsWith('gamepad:')) {
      const idx = Number(src.slice('gamepad:'.length));
      if (Number.isInteger(idx) && typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
        try {
          const pad = navigator.getGamepads()[idx];
          if (pad?.id) return detectPadFamily(pad.id);
        } catch {
          // ignore headless / sandboxed navigator
        }
      }
    }
  }
  return globalPadFamily;
}

export type PilotWeaponSlots = Pick<PilotHudSnapshot, 'activeWeaponId' | 'secondaryWeaponId'> & {
  readonly activeWeaponSlot?: 0 | 1;
  readonly primaryWeaponId?: WeaponId;
};

export interface PrimaryWeaponTrack {
  readonly primaryWeaponId: WeaponId | null;
  readonly secondaryWeaponId: WeaponId | null;
  readonly lastTick: number;
}

/** Tracks the pilot's primary weapon across swaps during a sortie (pure & StrictMode idempotent). */
export function primaryWeaponReducer(
  prev: PrimaryWeaponTrack | null,
  n: {
    readonly activeWeaponId: WeaponId;
    readonly secondaryWeaponId: WeaponId | null;
    readonly tick: number;
    readonly inCombat: boolean;
  },
): PrimaryWeaponTrack {
  if (n.secondaryWeaponId === null) {
    if (prev !== null && prev.primaryWeaponId === null && prev.secondaryWeaponId === null && prev.lastTick === n.tick) {
      return prev;
    }
    return { primaryWeaponId: null, secondaryWeaponId: null, lastTick: n.tick };
  }
  const reset =
    prev === null ||
    !n.inCombat ||
    n.tick === 0 ||
    n.tick < prev.lastTick ||
    prev.secondaryWeaponId !== n.secondaryWeaponId;
  const knownPrimary = !reset ? prev.primaryWeaponId : null;
  const primaryWeaponId = n.activeWeaponId !== n.secondaryWeaponId ? n.activeWeaponId : knownPrimary;
  if (
    prev !== null &&
    prev.primaryWeaponId === primaryWeaponId &&
    prev.secondaryWeaponId === n.secondaryWeaponId &&
    prev.lastTick === n.tick
  ) {
    return prev;
  }
  return { primaryWeaponId, secondaryWeaponId: n.secondaryWeaponId, lastTick: n.tick };
}

/**
 * Resolve the holstered (inactive) weapon displayed on the `2ND` HUD badge:
 *  - Returns `null` when no secondary weapon is fitted.
 *  - Uses `activeWeaponSlot === 0 ? secondaryWeaponId : primaryWeaponId` when present.
 *  - Otherwise derives the holstered weapon from `activeWeaponId`, `secondaryWeaponId`,
 *    and the tracked primary weapon so swapping accurately flips `2ND` to the weapon you'll swap back to.
 */
export function holsteredWeaponId(p: PilotWeaponSlots, trackedPrimary: WeaponId | null = null): WeaponId | null {
  if (p.secondaryWeaponId === null) return null;
  if (p.activeWeaponSlot !== undefined && p.primaryWeaponId !== undefined) {
    return p.activeWeaponSlot === 0 ? p.secondaryWeaponId : p.primaryWeaponId;
  }
  if (p.activeWeaponId !== p.secondaryWeaponId) return p.secondaryWeaponId;
  return trackedPrimary ?? p.secondaryWeaponId;
}

function useHolsteredWeaponId(p: PilotHudSnapshot, s: HudSnapshot): WeaponId | null {
  const ref = useRef<PrimaryWeaponTrack | null>(null);
  ref.current = primaryWeaponReducer(ref.current, {
    activeWeaponId: p.activeWeaponId,
    secondaryWeaponId: p.secondaryWeaponId,
    tick: s.tick,
    inCombat: s.screen === 'combat',
  });
  const savedLoadout = p.pilot === 0 ? s.saveV3.p1Loadout : s.saveV3.p2Loadout;
  return inactiveWeaponId(p, savedLoadout, ref.current.primaryWeaponId);
}

function useSwapCue(p: PilotHudSnapshot, s: HudSnapshot): SwapCueTrack {
  const ref = useRef<SwapCueTrack | null>(null);
  ref.current = swapCueReducer(ref.current, {
    activeWeaponId: p.activeWeaponId,
    hasSecondary: p.secondaryWeaponId !== null,
    swapRampTicksRemaining: p.swapRampTicksRemaining,
    tick: s.tick,
    inCombat: s.screen === 'combat',
    reducedFlash: s.saveV3.settings.reducedFlash,
  });
  return ref.current;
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

// ─────────────────────────────────────────────────────────────────────────────
// Telemetry blocks
// ─────────────────────────────────────────────────────────────────────────────

const ACT_ROMAN = ['', 'I', 'II', 'III'] as const;

function ScoreBlock({ s, part }: { readonly s: HudSnapshot; readonly part: 'all' | 'score' | 'sector' }) {
  const chainPct = ratioPercent(s.medalChainBps, MEDAL_CHAIN_MAX_BPS);
  const sectorDef = CONTENT_REGISTRY.sectors[s.sectorId];
  const sel = s.sortieSelection;
  const showActMult = sectorDef.actSalvageBps > 10_000 && sel.kind !== 'boss_practice';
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
          <div className="fs-sector-name">{STRINGS_EN.sectors[s.sectorId].name.toUpperCase()}</div>
          {(showActMult || modeBadge !== null) && (
            <div className="fs-score-badges">
              {showActMult && (
                <Badge tone="amber" testId="hud-act-mult">
                  ACT {ACT_ROMAN[sectorDef.actIndex] ?? sectorDef.actIndex} · {formatMultiplier(sectorDef.actSalvageBps)}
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
  const airframe = AIRFRAMES[activeAirframeId];
  const swapMax = Math.max(airframe.swapRampTicks, p.swapRampTicksRemaining, 1);
  const isMax = p.weaponLevel >= p.maxWeaponLevel;
  const lockout = p.capacitorLockoutTicks > 0;
  const capTone = lockout ? 'crimson' : p.capacitorPercent >= 100 ? 'cyan' : 'emerald';
  const benched = p.status === 'SittingOut' || p.status === 'Eliminated' || !p.active;
  const levelUp = useLevelUpFlash(p, s);
  const swapCue = useSwapCue(p, s);
  const holsteredWeapon = useHolsteredWeaponId(p, s);
  const { modality, padFamily } = useInputModality();
  const swapModality = pilotSwapModality(p.pilot, s.mode, s.coopInputStatus, modality);
  const swapPadFamily = pilotSwapPadFamily(p.pilot, s.mode, s.coopInputStatus, padFamily);
  const swapGlyphs = promptGlyphs('alt2', swapModality, swapPadFamily, swapPromptKeys(s.saveV3.settings.keyBindings));
  const pNeed = pIconsRequiredForNextTier(p.weaponLevel, p.maxWeaponLevel);
  const overdrive = overdriveBps(p.weaponLevel, p.pProgress, p.maxWeaponLevel);
  const hint = nextLevelHint(p.activeWeaponId, p.weaponLevel, p.pProgress, p.maxWeaponLevel);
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
      className={cx('fs-panel fs-pilot', `is-${slot}`, benched && 'is-benched', p.status === 'DownedBeacon' && 'is-downed')}
      aria-label={`Pilot ${p.pilot + 1} telemetry`}
      data-testid={`hud-pilot-${slot}`}
      data-status={p.status}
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
          <Pips states={pipStates(p.bombs, p.maxBombs)} tone="amber" label="Bombs" testId={`hud-bombs-${slot}`} />
          <span className="fs-frag" title="Bomb fragment">
            +<Gauge percent={p.bombFragmentPercent} tone="amber" segments={5} label="Bomb fragment" className="is-mini" />
          </span>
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
        className={cx('fs-weapon', `hue-${WEAPON_HUE[p.activeWeaponId]}`, levelUp !== null && 'is-levelup')}
        data-testid={`hud-loadout-${slot}`}
        data-weapon={p.activeWeaponId}
        data-evolution={p.activeEvolutionId ?? ''}
        data-secondary={holsteredWeapon ?? ''}
      >
        <div className="fs-weapon-head">
          <span className="fs-weapon-name" data-testid={`hud-weapon-${slot}`}>
            {WEAPON_SHORT[p.activeWeaponId]}
          </span>
          <span className={cx('fs-weapon-lv', isMax && 'is-max')}>{isMax ? 'MAX' : `Lv ${p.weaponLevel}`}</span>
        </div>
        {levelUp !== null && (
          <div className="fs-levelup" role="status" data-testid={`hud-levelup-${slot}`} key={levelUp.startTick}>
            <Icon name="powerUp" size={12} /> {levelUp.delta.text}
          </div>
        )}
        <div className="fs-weapon-sub">
          {!isMax ? (
            <span className="fs-p-progress" data-testid={`hud-p-progress-${slot}`} data-need={pNeed}>
              P <Pips states={pipStates(Math.min(p.pProgress, pNeed), pNeed)} tone="amber" label="Power progress" />
              {overdrive > 0 && (
                <span className="fs-overdrive" data-testid={`hud-overdrive-${slot}`}>
                  +{overdrive / 100}%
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
              <span className="fs-pom-label">{pomOverchargeLabel(p.build.surplusPCount, p.build.surplusPTarget)}</span>
              <Pips
                states={pipStates(p.build.surplusPCount, p.build.surplusPTarget)}
                tone="amber"
                shape="round"
                label="Pom Overcharge progress"
              />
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
        <div className="fs-weapon-sub">
          {holsteredWeapon !== null ? (
            <span className="fs-secondary-row">
              <Badge tone="neutral">2ND {WEAPON_SHORT[holsteredWeapon]}</Badge>
              <span
                className={cx('fs-swap-cue', swapCue.pulsing && 'is-pulsing')}
                data-testid={`hud-swap-cue-${slot}`}
                data-pulsing={swapCue.pulsing ? 'true' : 'false'}
              >
                {swapGlyphs.map((g, i) =>
                  g.kind === 'cap' || g.kind === 'face' ? (
                    <kbd key={i} className="fs-swap-key">
                      {g.text}
                    </kbd>
                  ) : g.kind === 'ps' ? (
                    <kbd key={i} className="fs-swap-key" aria-label={g.shape}>
                      <svg width="10" height="10" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                        <path d="M8 3.2L12.8 12H3.2Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
                      </svg>
                    </kbd>
                  ) : (
                    <Icon key={i} name={g.icon} size={11} />
                  ),
                )}
                <span>SWAP</span>
              </span>
            </span>
          ) : (
            <span className="fs-dim">NO SECONDARY</span>
          )}
          {p.autofireEnabled && (
            <Badge tone="emerald" testId={`hud-auto-${slot}`}>
              AUTO
            </Badge>
          )}
        </div>
        {p.swapRampTicksRemaining > 0 && (
          <div className="fs-swap" data-testid={`hud-swap-${slot}`}>
            <span className="fs-readout-label">{STRINGS_EN.hud.swap}</span>
            <Gauge percent={100 - ratioPercent(p.swapRampTicksRemaining, swapMax)} tone="cyan" segments={8} label="Swap ramp" className="is-thin" />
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
          {STRINGS_EN.hud.sector} {s.sectorIndex + 1} · {STRINGS_EN.sectors[s.sectorId].name.toUpperCase()}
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
        <span className="fs-boss-name">{STRINGS_EN.bosses[boss.bossId].name.toUpperCase()}</span>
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
