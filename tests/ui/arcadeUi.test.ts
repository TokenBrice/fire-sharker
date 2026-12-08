// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GameActions, PilotHudSnapshot } from '@app/hudStore';
import type { AirframeId, SectorId } from '@content/types';
import type { PilotLoadoutV3, SquadronSaveV3 } from '@content/saveTypes';
import {
  COMBAT_CONTROL_LABELS,
  WEAPON_BLURB,
  WEAPON_HUE,
  WEAPON_ORDER,
  bossOutcomeLabel,
  describeDrawback,
  describeModuleEffect,
  describeRetrofitEffect,
  fitPlayfieldDisplay,
  fitPlayfieldScale,
  formatBpsPercent,
  formatClock,
  formatCountdown,
  formatHash,
  formatMultiplier,
  formatScore,
  formatSeconds,
  pipStates,
  pomOverchargeLabel,
  ratioPercent,
} from '@ui/format';
import { activeOverlay, showPause, showRetrofitPicker } from '@ui/overlays/visibility';
import {
  airframeUnlockInfo,
  mirrorActivePerks,
  mirrorRankTotals,
  primaryWeaponPatch,
  readyCountByTab,
  shipStatRows,
  shipStats,
} from '@ui/hangar/hangarModel';
import { coopWarningText } from '@ui/overlays/CoopInputWarning';
import {
  WEAPON_TAGLINE,
  nextLevelHint,
  overdriveBps,
  pIconsRemaining,
  retrofitCategory,
  synergyLabel,
  weaponLevelDelta,
  weaponPatternLabel,
  xpMilestone,
} from '@ui/format';
import { RETROFITS } from '@content/retrofits';
import { craftableNow, nextUpgradeGoal } from '@ui/progressModel';
import {
  PREVIEW_LEVELS,
  PatternSim,
  computeFlamerSweepOffsetAng,
  flamerInitialTickForPrewarm,
  patternFrameAt,
  remapFlamerSweepTick,
  simulatedReachPx,
  weaponProfile,
  weaponReach,
} from '@ui/viz/patternModel';
import { COMBAT_CONTROLS } from '@ui/overlays/OptionsOverlay';
import { FX_SCALE } from '@sim/constants';
import { getWeaponTier } from '@content/types';
import { WEAPONS } from '@content/weapons';
import { HangarScreen } from '@ui/hangar/HangarScreen';
import { statSegments } from '@ui/viz/StatBar';
import { costShortfall } from '@ui/viz/CostTag';
import { SETTING_ROWS, activateSetting, adjustSetting, stepFireOpacity, stepVolume } from '@ui/settings/SettingsPanel';
import { promptGlyphs } from '@ui/kit';
import {
  CombatFrame,
  LEVEL_UP_FLASH_TICKS,
  levelUpReducer,
} from '@ui/hud/CombatFrame';
import { PauseOverlay } from '@ui/overlays/PauseOverlay';
import {
  IDX_CONTROLS,
  IDX_HANGAR,
  IDX_MODE,
  IDX_OPTIONS,
  IDX_PREVIEW_MODE,
  IDX_SORTIE_KIND,
  IDX_SUB_PICKER,
  TITLE_ZONES,
  WeaponSelectOverlay,
} from '@ui/overlays/WeaponSelectOverlay';
import { makeHudSnapshot } from './hudFixture';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const withSaveV3 = (patch: Partial<SquadronSaveV3>): SquadronSaveV3 => ({ ...makeHudSnapshot().saveV3, ...patch });

describe('format', () => {
  it('formats arcade readouts', () => {
    expect(formatScore(12_345)).toBe('00012345');
    expect(formatMultiplier(10_000)).toBe('1.00×');
    expect(formatMultiplier(30_000)).toBe('3.00×');
    expect(formatMultiplier(12_550)).toBe('1.25×');
    expect(formatBpsPercent(25_000)).toBe('+250%');
    expect(formatBpsPercent(-4_000)).toBe('−40%');
    expect(formatBpsPercent(2_500, false)).toBe('25%');
  });

  it('formats clock, countdown and seconds from ticks', () => {
    expect(formatClock(0)).toBe('00:00.0');
    expect(formatClock(60 * 83 + 30)).toBe('01:23.5');
    expect(formatCountdown(5_400)).toBe('01:30');
    expect(formatCountdown(1)).toBe('00:01');
    expect(formatSeconds(15)).toBe('0.3s');
    expect(formatSeconds(180)).toBe('3.0s');
  });

  it('formats the state hash as unsigned 32-bit hex', () => {
    expect(formatHash(0)).toBe('0x00000000');
    expect(formatHash(-1)).toBe('0xFFFFFFFF');
    expect(formatHash(0x1a2b3c)).toBe('0x001A2B3C');
  });

  it('builds clamped pip patterns and ratios', () => {
    expect(pipStates(2, 5)).toEqual([true, true, false, false, false]);
    expect(pipStates(9, 2)).toEqual([true, true]);
    expect(pipStates(-1, 1)).toEqual([false]);
    expect(ratioPercent(50, 200)).toBe(25);
    expect(ratioPercent(5, 0)).toBe(0);
    expect(ratioPercent(500, 100)).toBe(100);
  });

  it('picks the largest crisp integer playfield scale', () => {
    expect(fitPlayfieldScale(540, 720)).toBe(2);
    expect(fitPlayfieldScale(1000, 800)).toBe(2);
    expect(fitPlayfieldScale(1200, 1100)).toBe(3);
    expect(fitPlayfieldScale(300, 400)).toBe(1);
    expect(fitPlayfieldScale(135, 180)).toBeCloseTo(0.5);
  });

  it('fitPlayfieldDisplay auto: v0.8 §4 presentation policy table, counted in logical 270×360 pixels', () => {
    // Zero vertical chrome: the well is the full available height; width = 16:9 screen minus both 236 px wings,
    // 6 px side padding and 6 px column gaps (or a narrower windowed width).
    const table: readonly (readonly [availH: number, wellW: number, scale: number, w: number, h: number])[] = [
      [720, 784, 2, 540, 720], // fullscreen 720p: 2×, nothing unused
      [768, 846, 2, 540, 720], // 1366×768: 2×, 48 px spare
      [800, 784, 2, 540, 720], // 1280×800 / Steam Deck: 2×, 80 px spare
      [900, 1076, 2.5, 675, 900], // 1600×900: 2× would leave 20% unused -> fractional 2.5×
      [1008, 1400, 2.8, 756, 1008], // windowed 1080p (browser chrome): fractional 2.8×
      [1080, 1400, 3, 810, 1080], // fullscreen 1080p: 3× logical (1.5× backbuffer)
      [1440, 2040, 4, 1080, 1440],
      [2160, 3320, 6, 1620, 2160],
    ];
    for (const [availH, wellW, scale, w, h] of table) {
      const fit = fitPlayfieldDisplay(wellW, availH, 1, 'auto');
      expect(fit.logicalScale, `logical scale @ ${availH}`).toBe(scale);
      expect([fit.displayW, fit.displayH], `display size @ ${availH}`).toEqual([w, h]);
      expect([fit.outDevW, fit.outDevH], `device size @ ${availH}`).toEqual([w, h]);
      // isExactInteger keeps its meaning: whole multiple of the 540×720 backbuffer (even logical k).
      expect(fit.isExactInteger, `backbuffer-integer @ ${availH}`).toBe(Number.isInteger(scale) && scale % 2 === 0);
      // Never smaller than the old sharp_fit inside the old 72 px-chrome well.
      const old = fitPlayfieldDisplay(wellW, availH - 72, 1, 'sharp_fit');
      expect(fit.displayH, `not smaller than v0.7 @ ${availH}`).toBeGreaterThanOrEqual(old.displayH);
    }

    // DPR 2: k is counted in device pixels. A 1280×720 CSS window is 1440 device px tall -> 4× logical,
    // i.e. 1080×1440 device px shown in a 540×720 CSS box.
    expect(fitPlayfieldDisplay(784, 720, 2, 'auto')).toEqual({
      displayW: 540,
      displayH: 720,
      logicalScale: 2,
      outDevW: 1080,
      outDevH: 1440,
      isExactInteger: true,
    });
    // DPR 1.25 on a 1080p panel (864 CSS px tall = 1080 device px) -> 3× logical in device pixels.
    expect(fitPlayfieldDisplay(1040, 864, 1.25, 'auto')).toEqual({
      displayW: 648,
      displayH: 864,
      logicalScale: 2.4,
      outDevW: 810,
      outDevH: 1080,
      isExactInteger: false,
    });
    // Width-limited well: best fit 2.22× -> integer 2× (10% unused).
    expect(fitPlayfieldDisplay(600, 1080, 1, 'auto').logicalScale).toBe(2);
    // Tiny well: 1× would waste 45% -> fractional fill.
    expect(fitPlayfieldDisplay(796, 648, 1, 'auto')).toEqual({
      displayW: 486,
      displayH: 648,
      logicalScale: 1.8,
      outDevW: 486,
      outDevH: 648,
      isExactInteger: false,
    });
  });

  it('fitPlayfieldDisplay keeps sharp_fit (±3% backbuffer snap) and integer (backbuffer multiples) working', () => {
    // A 728 px well is within ±3% of 720 -> snaps cleanly to exact 540×720 (data-scale = 2).
    expect(fitPlayfieldDisplay(796, 728, 1, 'sharp_fit')).toEqual({
      displayW: 540,
      displayH: 720,
      logicalScale: 2,
      outDevW: 540,
      outDevH: 720,
      isExactInteger: true,
    });
    expect(fitPlayfieldDisplay(796, 728, 2, 'sharp_fit')).toEqual({
      displayW: 540,
      displayH: 720,
      logicalScale: 2,
      outDevW: 1080,
      outDevH: 1440,
      isExactInteger: true,
    });
    // A full-height 1080 well fills 810×1080 (1.5× backbuffer, presented by the sharp-bilinear pass).
    expect(fitPlayfieldDisplay(1400, 1080, 1, 'sharp_fit')).toEqual({
      displayW: 810,
      displayH: 1080,
      logicalScale: 3,
      outDevW: 810,
      outDevH: 1080,
      isExactInteger: false,
    });
    expect(fitPlayfieldDisplay(1436, 1008, 1, 'sharp_fit')).toEqual({
      displayW: 756,
      displayH: 1008,
      logicalScale: 2.8,
      outDevW: 756,
      outDevH: 1008,
      isExactInteger: false,
    });
    // Integer mode picks the largest k >= 1 of 540×720 when the well >= 540×720 device px.
    expect(fitPlayfieldDisplay(1400, 1080, 1, 'integer')).toEqual({
      displayW: 540,
      displayH: 720,
      logicalScale: 2,
      outDevW: 540,
      outDevH: 720,
      isExactInteger: true,
    });
    expect(fitPlayfieldDisplay(2400, 2088, 1, 'integer')).toEqual({
      displayW: 1080,
      displayH: 1440,
      logicalScale: 4,
      outDevW: 1080,
      outDevH: 1440,
      isExactInteger: true,
    });
    // Integer mode falls back cleanly to 3:4 fit when the device well < 540×720.
    expect(fitPlayfieldDisplay(796, 648, 1, 'integer')).toEqual({
      displayW: 486,
      displayH: 648,
      logicalScale: 1.8,
      outDevW: 486,
      outDevH: 648,
      isExactInteger: false,
    });
    // Integer mode gates on device pixels: fractional DPR 1.25 and HiDPI DPR 2 fit >= 540×720 device px.
    expect(fitPlayfieldDisplay(796, 648, 1.25, 'integer')).toEqual({
      displayW: 432,
      displayH: 576,
      logicalScale: 1.6,
      outDevW: 540,
      outDevH: 720,
      isExactInteger: true,
    });
    expect(fitPlayfieldDisplay(796, 648, 2, 'integer')).toEqual({
      displayW: 270,
      displayH: 360,
      logicalScale: 1,
      outDevW: 540,
      outDevH: 720,
      isExactInteger: true,
    });
    // Guard dpr < 1 (browser zoom-out) so CSS width/height NEVER exceed wellW / wellH.
    for (const mode of ['auto', 'sharp_fit', 'integer'] as const) {
      for (const dpr of [0.5, 0.75, 0.8, 0.9, 1.25]) {
        for (const [w, h] of [
          [486, 648],
          [501, 700],
          [540, 720],
          [796, 728],
          [1000, 1000],
        ] as const) {
          const fit = fitPlayfieldDisplay(w, h, dpr, mode);
          expect(fit.displayW, `${mode} ${w}x${h}@${dpr}`).toBeLessThanOrEqual(w);
          expect(fit.displayH, `${mode} ${w}x${h}@${dpr}`).toBeLessThanOrEqual(h);
        }
      }
    }
  });

  it('labels boss outcomes with dismantle precedence', () => {
    expect(bossOutcomeLabel({ bossDefeated: true, bossTimedOut: false, bossFullDismantled: true })).toBe('FULL DISMANTLE!');
    expect(bossOutcomeLabel({ bossDefeated: true, bossTimedOut: false, bossFullDismantled: false })).toBe('DEFEATED');
    expect(bossOutcomeLabel({ bossDefeated: false, bossTimedOut: true, bossFullDismantled: false })).toBe('RETREATED');
    expect(bossOutcomeLabel({ bossDefeated: false, bossTimedOut: false, bossFullDismantled: false })).toBe('NOT ENGAGED');
  });

  it('describes module behaviors and drawbacks for all 12 modules', () => {
    expect(
      describeModuleEffect({
        kind: 'graze_siphon',
        grazeBonusBps: 5_000,
        overflowFragBonusBps: 2_500,
        grazeMomentumBonusBps: 1_500,
      }),
    ).toBe('+50% GRAZE CAP · +25% OVERFLOW FRAGS · +15% MOMENTUM');
    expect(
      describeModuleEffect({
        kind: 'flank_turrets',
        damageSub: 120,
        cooldownTicks: 12,
        dartsPerPod: 3,
        tracksAirborneRadiusFx: 16_384,
      }),
    ).toBe('6 FLANK DARTS · 0.2s CD · TRACKS AIR 64px · 0 BOSS DMG');
    expect(
      describeModuleEffect({
        kind: 'micro_missile',
        missileCount: 4,
        damageSub: 600,
        cooldownTicks: 60,
        retargetTicks: 6,
        targetsGround: true,
      }),
    ).toBe('4 HOMING MISSILES · 1.0s CD · AIR + GROUND · 0 BOSS DMG');
    expect(
      describeModuleEffect({
        kind: 'napalm_barrage',
        zoneCount: 6,
        radiusFx: 6_144,
        dpsSub: 4_000,
        durationTicks: 240,
      }),
    ).toBe('6 GROUND NAPALM ZONES · 4.0s · 0 BOSS DMG');
    expect(describeDrawback({ kind: 'capacitor_rate_bps', bps: -4_000 })).toBe('−40% CAPACITOR RATE');
    expect(describeDrawback({ kind: 'graze_capacitor_bps', bps: -5_000 })).toBe('−50% GRAZE CAPACITOR');
    expect(describeDrawback({ kind: 'bomb_boss_cap_bps', bps: -4_000 })).toBe('−40% BOSS BOMB CAP');
    expect(describeDrawback({ kind: 'max_bombs', delta: -1 })).toBe('−1 MAX BOMBS');
  });
});

describe('overlay routing', () => {
  it('routes exactly one modal with debrief > retrofit > pause precedence', () => {
    const combat = makeHudSnapshot({ screen: 'combat' });
    expect(activeOverlay(combat)).toBeNull();
    expect(activeOverlay(makeHudSnapshot())).toBe('weaponSelect');
    expect(activeOverlay({ ...combat, paused: true })).toBe('pause');

    const offer = { ...combat.retrofitOffer, active: true, options: [['rf_armor_breaker'], []] as const };
    const retro = { ...combat, phase: 'RetrofitOffer' as const, paused: true, retrofitOffer: offer };
    expect(showPause(retro)).toBe(false);
    expect(showRetrofitPicker(retro)).toBe(true);
    expect(activeOverlay(retro)).toBe('retrofit');

    // v0.4 Hades Draft Offer also routes to 'retrofit' and suppresses pause.
    const draft = {
      ...combat,
      phase: 'RetrofitOffer' as const,
      paused: true,
      draftOffer: {
        ...combat.draftOffer,
        active: true,
        draftKind: 'boon' as const,
        options: [
          [{ kind: 'boon' as const, id: 'boon_inferno_cinder_shots' as const, sponsorId: 'inferno' as const, weaponId: null, rarity: 'common' as const, nextRank: 1 }],
          [],
        ] as const,
      },
    };
    expect(showPause(draft)).toBe(false);
    expect(showRetrofitPicker(draft)).toBe(true);
    expect(activeOverlay(draft)).toBe('retrofit');

    const debrief = makeHudSnapshot().debrief;
    expect(debrief).toBeNull();
    const withDebrief = {
      ...retro,
      debrief: {
        outcome: 'victory' as const,
        mode: 'solo' as const,
        tick: 100,
        score: 1,
        finalStateHash: 1,
        bossDefeated: true,
        bossTimedOut: false,
        bossFullDismantled: false,
        sectorNoHit: false,
        rewards: {
          salvage: 0,
          squadronXp: 0,
          blueprintFragments: 0,
          blueprintFragmentProgress: {},
          newBlueprints: [],
          clearedBossIds: [],
          reachedBossIds: [],
        },
        hasReplay: true,
      },
    };
    expect(activeOverlay(withDebrief)).toBe('debrief');
  });
});

describe('hangar model (v0.4 Mirror & Salvage)', () => {
  const base = makeHudSnapshot().saveV3;
  const loadout: PilotLoadoutV3 = { ...base.p1Loadout, primaryWeaponId: 'wpn_flame', secondaryWeaponId: 'wpn_spread' };

  it('unlocks airframes directly with Salvage (zero blueprint or tech-tier gates)', () => {
    expect(airframeUnlockInfo(base, 'chassis_balanced')).toMatchObject({ state: 'unlocked', cost: 0 });
    expect(airframeUnlockInfo(base, 'chassis_interceptor')).toMatchObject({ state: 'locked', cost: 300 });
    expect(airframeUnlockInfo(withSaveV3({ salvage: 300 }), 'chassis_interceptor')).toMatchObject({ state: 'affordable', cost: 300 });
    expect(airframeUnlockInfo(withSaveV3({ salvage: 500 }), 'chassis_gunship')).toMatchObject({ state: 'affordable', cost: 500 });
    expect(airframeUnlockInfo(withSaveV3({ salvage: 800 }), 'chassis_phantom')).toMatchObject({ state: 'affordable', cost: 800 });
  });

  it('patches primary weapon cleanly across all 5 weapons (single focused weapon)', () => {
    expect(primaryWeaponPatch(loadout, 'wpn_flame')).toEqual({});
    expect(primaryWeaponPatch(loadout, 'wpn_spread')).toEqual({ primaryWeaponId: 'wpn_spread' });
    expect(primaryWeaponPatch(loadout, 'wpn_seeker')).toEqual({ primaryWeaponId: 'wpn_seeker' });
    expect(primaryWeaponPatch(loadout, 'wpn_flamer')).toEqual({ primaryWeaponId: 'wpn_flamer' });
  });

  it('projects Mirror ranks onto ship stats & active perks while keeping legacy tab counts at 0', () => {
    const maxed = withSaveV3({
      salvage: 200,
      mirrorRanks: {
        ...base.mirrorRanks,
        mirror_thrusters: 2,
        mirror_shield_cap: 2,
        mirror_ordnance_bay: 2,
      },
    });
    const st = shipStats('chassis_balanced', maxed.mirrorRanks);
    expect(st.moveSpeedFx).toBeGreaterThan(640);
    expect(st.maxShieldCharges).toBe(2);
    // v0.6 tight bomb caps: standard airframe is 1/2; Ordnance Bay R1 adds +1 max (1/3) and R2 adds +1 start (2/3).
    expect(st.startingBombs).toBe(2);
    expect(st.maxBombs).toBe(3);
    expect(shipStats('chassis_balanced', { ...maxed.mirrorRanks, mirror_ordnance_bay: 1 })).toMatchObject({
      startingBombs: 1,
      maxBombs: 3,
    });
    // Volt-Seeker hard-locks the bomb bay to 0/0 even with a maxed Ordnance Bay.
    const seekerStats = shipStats('chassis_balanced', maxed.mirrorRanks, 'wpn_seeker');
    expect(seekerStats.startingBombs).toBe(0);
    expect(seekerStats.maxBombs).toBe(0);
    expect(shipStatRows(seekerStats).find((r) => r.key === 'bombs')?.text).toContain('0 / 0');
    // Phantom remains locked to 1 shield charge even with Mirror Shield Cap R2.
    expect(shipStats('chassis_phantom', maxed.mirrorRanks).maxShieldCharges).toBe(1);
    expect(mirrorRankTotals(maxed.mirrorRanks).invested).toBe(6);
    expect(mirrorActivePerks(maxed.mirrorRanks).length).toBe(3);

    const counts = readyCountByTab(maxed);
    expect(Object.keys(counts).sort()).toEqual(['loadout', 'squadron', 'tech_tree']);
    expect(counts.tech_tree).toBeGreaterThan(0);
  });
});

describe('co-op input warning', () => {
  it('maps validation reasons to banner text', () => {
    expect(coopWarningText({ valid: true, reason: 'ok', p1Source: 'keyboard', p2Source: 'gamepad:0' })).toBeNull();
    expect(coopWarningText({ valid: false, reason: 'shared_keyboard_unsupported', p1Source: 'keyboard', p2Source: 'keyboard' })).toMatch(/ONE KEYBOARD/);
    expect(coopWarningText({ valid: false, reason: 'missing_p2_source', p1Source: 'keyboard', p2Source: null })).toMatch(/GAMEPAD/);
  });
});

describe('reinforced cell & salvage emp summaries', () => {
  it('describes behavioral reinforced_cell tiers without dead CHARGE HP text', () => {
    const proto = describeModuleEffect({
      kind: 'reinforced_cell',
      extraCharges: 1,
      shatterLockoutTicks: 180,
      clearsOrdnance: true,
      ramBoost: true,
    });
    expect(proto).toContain('+1 MAX CHARGE');
    expect(proto).toContain('3.0s LOCKOUT');
    expect(proto).not.toContain('CHARGE HP');

    const std = describeModuleEffect({
      kind: 'reinforced_cell',
      extraCharges: 0,
      shatterLockoutTicks: 144,
      clearsOrdnance: true,
      ramBoost: false,
    });
    expect(std).toBe('2.4s LOCKOUT · CLEARS ORDNANCE');
    expect(std).not.toContain('CHARGE HP');

    const emp = describeModuleEffect({
      kind: 'salvage_emp',
      bulletCap: 50,
      salvagePerBullet: 2,
      ordnanceSalvage: 3,
    });
    expect(emp).toBe('CONVERT 50 BULLETS · 2 SALVAGE/EA · +3 ORDNANCE');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// v0.4 5-WEAPON FLIGHT DECK view-models
// ─────────────────────────────────────────────────────────────────────────────

const WEAPON_IDS = WEAPON_ORDER;

describe('patternModel (5-weapon, 6-level shot pattern preview)', () => {
  it('5-weapon CVD-safe hues: zero forbidden magenta/purple on weapons (v0.5 Cobalt Torch + Scarlet Flamer)', () => {
    expect(WEAPON_IDS).toEqual(['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer']);
    expect(WEAPON_HUE.wpn_spread).toBe('cyan');
    expect(WEAPON_HUE.wpn_flame).toBe('cobalt');
    expect(WEAPON_HUE.wpn_beam).toBe('emerald');
    expect(WEAPON_HUE.wpn_seeker).toBe('lime');
    expect(WEAPON_HUE.wpn_flamer).toBe('crimson');
    expect(Object.values(WEAPON_HUE)).not.toContain('violet');
    expect(PREVIEW_LEVELS).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('reach parity with the sim tables across all 5 weapons, including wpn_flame per-tier 170→260 px reach', () => {
    expect(weaponReach('wpn_spread').pct).toBe(100);
    expect(weaponReach('wpn_beam').pct).toBe(100);
    expect(weaponReach('wpn_flame').pct).toBe(72); // 260 / 360
    expect(weaponReach('wpn_seeker').pct).toBe(100);
    expect(weaponReach('wpn_flamer').pct).toBe(100);
    // Shark Plasma Torch grows 170 -> 190 -> 210 -> 228 -> 244 -> 260 px across Lv 1..6!
    expect(PREVIEW_LEVELS.map((lv) => weaponReach('wpn_flame', lv).px)).toEqual([170, 190, 210, 228, 244, 260]);
    let prevSimReach = 0;
    for (const lv of PREVIEW_LEVELS) {
      const r = simulatedReachPx({ weaponId: 'wpn_flame', level: lv });
      expect(r, `wpn_flame Lv${lv} sim reach <= cap`).toBeLessThanOrEqual(weaponReach('wpn_flame', lv).px + 2);
      expect(r, `wpn_flame Lv${lv} sim reach monotone`).toBeGreaterThan(prevSimReach);
      prevSimReach = r;
    }
  });

  it('weapon profiles are 1..5 bars, monotone in level 1..6, and differentiate the 5 weapons', () => {
    for (const id of WEAPON_IDS) {
      let prev = 0;
      for (const lv of PREVIEW_LEVELS) {
        const p = weaponProfile(id, lv);
        for (const b of [p.reachBars, p.powerBars, p.controlBars]) {
          expect(b).toBeGreaterThanOrEqual(1);
          expect(b).toBeLessThanOrEqual(5);
        }
        expect(p.powerBars).toBeGreaterThanOrEqual(prev);
        prev = p.powerBars;
      }
    }
    expect(weaponProfile('wpn_flame', 6).reachBars).toBeLessThan(weaponProfile('wpn_spread', 6).reachBars);
    expect(weaponProfile('wpn_flamer', 6).streams).toBe(6);
  });

  it('the deterministic mini-sim emits shots for all 5 weapons, including 100% homing seekers + cruise seekers and static-core + sweeping Flamer', () => {
    for (const id of WEAPON_IDS) {
      expect(patternFrameAt({ weaponId: id, level: 6 }, 40).length).toBeGreaterThan(0);
      expect(simulatedReachPx({ weaponId: id, level: 6 })).toBeLessThanOrEqual(weaponReach(id, 6).px + 2);
    }
    expect(simulatedReachPx({ weaponId: 'wpn_flame', level: 4 })).toBeLessThan(simulatedReachPx({ weaponId: 'wpn_beam', level: 4 }));
    // Pure: same config + tick → identical frame.
    expect(patternFrameAt({ weaponId: 'wpn_spread', level: 2 }, 40)).toEqual(patternFrameAt({ weaponId: 'wpn_spread', level: 2 }, 40));

    // Seeker is 100% homing (Micro-Seekers + Heavy Cruise Seekers, zero filler needles).
    const seekerShots = Array.from({ length: 60 }, (_, t) => patternFrameAt({ weaponId: 'wpn_seeker', level: 4 }, t)).flat();
    expect(seekerShots.some((s) => s.kind === 'seeker_homing')).toBe(true);
    expect(seekerShots.some((s) => s.kind === 'seeker_cruise')).toBe(true);

    // Flamer emits static 0° center cores + continuous back-and-forth sweeping flanks + boiling sparks.
    const flamerSim = new PatternSim({ weaponId: 'wpn_flamer', level: 6 });
    let sawCore = false;
    let sawSweep = false;
    let sawBoil = false;
    for (let t = 0; t < 120; t++) {
      flamerSim.step();
      for (const s of flamerSim.shots) {
        if (s.kind === 'flamer_core') {
          sawCore = true;
          expect(s.vx).toBe(0); // static 0° center core never wobbles off-target
        }
        if (s.kind === 'flamer_sweep') sawSweep = true;
      }
      if (flamerSim.sparks.some((sp) => sp.kind === 'flamer_boil')) sawBoil = true;
    }
    expect(sawCore).toBe(true);
    expect(sawSweep).toBe(true);
    expect(sawBoil).toBe(true);
  });

  it('Flamer continuous sweep phase is preserved seamlessly across Lv 5 → 6 transitions (zero phase discontinuity)', () => {
    const prewarm = 72;
    const sim5 = new PatternSim({ weaponId: 'wpn_flamer', level: 5 }).advance(prewarm + 39);
    const targetTick = sim5.flamerTick;
    const initTick = flamerInitialTickForPrewarm(6, targetTick, prewarm);
    const sim6 = new PatternSim({ weaponId: 'wpn_flamer', level: 6, initialFlamerTick: initTick }).advance(prewarm);
    expect(sim6.flamerTick).toBe(targetTick);

    // Both Lv 5 and Lv 6 share period 150 -> exact same triangle-wave sweep progress at targetTick!
    const tier5 = WEAPONS.wpn_flamer.tiers[4]!;
    const tier6 = WEAPONS.wpn_flamer.tiers[5]!;
    const sideA5 = tier5.emitters.find((e) => e.sweepSide === 1 && (e.sweepPhaseTicks ?? 0) === 0)!;
    const sideA6 = tier6.emitters.find((e) => e.sweepSide === 1 && (e.sweepPhaseTicks ?? 0) === 0)!;
    const off5 = computeFlamerSweepOffsetAng(tier5, sideA5, sim5.flamerTick);
    const off6 = computeFlamerSweepOffsetAng(tier6, sideA6, sim6.flamerTick);
    // Same phase fraction (difference is only the +2° Lv 6 ceiling stretch: ±60° -> ±62°, <= 6 angle1024 units)
    expect(Math.abs(off6 - off5)).toBeLessThanOrEqual(6);
  });

  it('Flamer continuous sweep phase is remapped seamlessly across Lv 3 (period=120) → Lv 4 (period=150) at tick 300', () => {
    const prewarm = 72;
    // Advance Lv 3 sim to exact tick 300 (100 volleys × 3t = 300; 300 % 120 = 60 = 50% outward peak!).
    const sim3 = new PatternSim({ weaponId: 'wpn_flamer', level: 3 }).advance(300);
    expect(sim3.flamerTick).toBe(300);

    const tier3 = WEAPONS.wpn_flamer.tiers[2]!;
    const tier4 = WEAPONS.wpn_flamer.tiers[3]!;
    const sideA3 = tier3.emitters.find((e) => e.sweepSide === 1 && (e.sweepPhaseTicks ?? 0) === 0)!;
    const sideA4 = tier4.emitters.find((e) => e.sweepSide === 1 && (e.sweepPhaseTicks ?? 0) === 0)!;
    expect(computeFlamerSweepOffsetAng(tier3, sideA3, sim3.flamerTick)).toBe(137); // Lv 3 peak outward

    const initTick = flamerInitialTickForPrewarm(4, sim3.flamerTick, prewarm, 3);
    const sim4 = new PatternSim({ weaponId: 'wpn_flamer', level: 4, initialFlamerTick: initTick }).advance(prewarm);
    expect(sim4.flamerTick).toBe(remapFlamerSweepTick(300, 120, 150));
    expect(sim4.flamerTick).toBe(75); // exact 50% outward peak of Lv 4 period=150 (NOT 0!)

    const peakOff4 = computeFlamerSweepOffsetAng(tier4, sideA4, sim4.flamerTick);
    expect(peakOff4).toBe(171); // stays at outward peak (~60°), zero teleport back to 22 Ang (~8°)!

    // Advancing continues smoothly inward from peak (171 -> 165 -> 159).
    sim4.advance(3);
    const nextOff4 = computeFlamerSweepOffsetAng(tier4, sideA4, sim4.flamerTick);
    sim4.advance(3);
    const nextOff4b = computeFlamerSweepOffsetAng(tier4, sideA4, sim4.flamerTick);
    expect(nextOff4).toBeLessThan(peakOff4);
    expect(nextOff4b).toBeLessThan(nextOff4);
    expect(peakOff4 - nextOff4).toBeLessThanOrEqual(8);
  });
});

describe('weapon level copy & v0.6 COMBAT_CONTROLS', () => {
  it('weaponLevelDelta reads like an arcade power-up callout', () => {
    expect(weaponLevelDelta('wpn_spread', 1, 2).text).toBe('LV1→2 · 5-WAY · +61%');
    expect(weaponLevelDelta('wpn_beam', 3, 4)).toMatchObject({ to: 4, isMax: false, pattern: '3-LANE' });
    expect(weaponLevelDelta('wpn_beam', 5, 6)).toMatchObject({ to: 6, isMax: true, pattern: '5-LANE' });
    expect(weaponPatternLabel('wpn_flame', 1)).toBe('1-NOZZLE');
    expect(weaponPatternLabel('wpn_flamer', 6)).toBe('6-STREAM');
  });

  it('next-level hint, P icons remaining, proportional zero-dead-pip substepBonusBps, and Lv 6 Pom overcharge', () => {
    expect(nextLevelHint('wpn_spread', 1, 0)).toBe('NEXT: 5-WAY · 1 P');
    expect(nextLevelHint('wpn_beam', 6, 0)).toBeNull();
    expect(pIconsRemaining(6, 0)).toBe(0);
    // Proportional zero-dead-pip formula: divTrunc(pProgress * 1000, req) for [1, 2, 3, 4, 5]
    expect(overdriveBps(2, 1)).toBe(500); // 1/2 -> +5%
    expect(overdriveBps(3, 1)).toBe(333); // 1/3 -> +3.3%
    expect(overdriveBps(3, 2)).toBe(666); // 2/3 -> +6.7%
    expect(overdriveBps(4, 3)).toBe(750); // 3/4 -> +7.5%
    expect(overdriveBps(5, 4)).toBe(800); // 4/5 -> +8%
    expect(overdriveBps(6, 3)).toBe(0);
    expect(pomOverchargeLabel(0)).toBe('POM 0/3');
    expect(pomOverchargeLabel(2)).toBe('POM 2/3');
    expect(pomOverchargeLabel(3)).toBe('POM 3/3');
    for (const id of WEAPON_IDS) expect(WEAPON_TAGLINE[id].length).toBeGreaterThan(0);

    // v0.6 COMBAT_CONTROLS bindings: PRECISION DODGE (LB / LT / RB) and AVIONICS (Y / VIEW / L3)
    const dodgeRow = COMBAT_CONTROLS.find((r) => r.action === COMBAT_CONTROL_LABELS.dodge);
    const avionicsRow = COMBAT_CONTROLS.find((r) => r.action === 'AVIONICS');
    expect(dodgeRow).toEqual({ action: 'PRECISION DODGE', keys: ['SHIFT'], pad: ['LB', 'LT', 'RB'] });
    expect(COMBAT_CONTROLS.find((r) => r.action === 'FOCUS')).toBeUndefined();
    expect(avionicsRow).toEqual({ action: 'AVIONICS', keys: ['V', 'E'], pad: ['Y', 'VIEW', 'L3'] });
    expect(WEAPON_BLURB.wpn_seeker).toContain('8-tick outward launch arc');
    expect(WEAPON_BLURB.wpn_seeker).not.toContain('12-tick');
  });

  it('Wave 1 Rem-1B: Spread patternModel matches sim shotClass & hitboxRadiusFx (no visualWeight) and Volt-Seeker HUD/Hangar copy stays consistent', () => {
    // 1. Spread patternModel: shotClass 1 = spear, 2 = chevron (never crescent), 3 = crescent; radius = exact hitboxRadiusFx / FX_SCALE.
    for (const lv of PREVIEW_LEVELS) {
      const sim = new PatternSim({ weaponId: 'wpn_spread', level: lv });
      sim.step();
      const tier = getWeaponTier(WEAPONS.wpn_spread, lv);
      let idx = 0;
      for (const em of tier.emitters) {
        const expectedRadius = em.hitboxRadiusFx / FX_SCALE;
        const expectedKind =
          em.shotClass === 1 ? 'spread_spear' : em.shotClass === 3 ? 'spread_crescent' : 'spread_chevron';
        for (let i = 0; i < em.count; i++) {
          const shot = sim.shots[idx++]!;
          expect(shot.kind, `wpn_spread Lv${lv} class ${em.shotClass}`).toBe(expectedKind);
          expect(shot.radius, `wpn_spread Lv${lv} radius`).toBeCloseTo(expectedRadius, 6);
          expect('visualWeight' in shot).toBe(false);
        }
      }
      if (lv <= 2) {
        expect(sim.shots.some((s) => s.kind === 'spread_crescent')).toBe(false);
      } else {
        expect(sim.shots.some((s) => s.kind === 'spread_crescent')).toBe(true);
      }
    }

    // 2. CombatFrame narrow HUD bomb cell renders compact '0/0 · NO BAY' (never 'NO BOMB BAY') when maxBombs === 0.
    const noop = (): void => undefined;
    const actions: GameActions = {
      startSortie: noop,
      resumeCheckpoint: noop,
      discardCheckpoint: noop,
      openHangar: noop,
      openTitle: noop,
      setPaused: noop,
      restartSortie: noop,
      abortToHangar: noop,
      submitRetrofitAction: noop,
      submitDraftPick: noop,
      upgradeMirrorNode: () => false,
      setLoadout: noop,
      clearContract: noop,
      exportReplayJson: () => null,
      downloadReplay: noop,
      toggleFullscreen: noop,
      unlockAudio: noop,
      setCoopMode: noop,
      swapCoopInputSources: noop,
      updatePilotLoadout: noop,
      equipModule: noop,
      craftEvolution: () => false,
      craftModuleTier: () => false,
      unlockBlueprintWithFragments: () => false,
      unlockAirframe: () => false,
      selectAirframe: noop,
      unlockMasteryNode: () => false,
      savePreset: () => false,
      applyPreset: () => false,
      purchaseLivery: () => false,
      equipLivery: noop,
      armContract: () => false,
      updateSettings: noop,
      playUiCue: noop,
    };
    const base = makeHudSnapshot({ screen: 'combat' });
    const seekerCombat = makeHudSnapshot({
      screen: 'combat',
      pilots: [
        { ...base.pilots[0], activeWeaponId: 'wpn_seeker', primaryWeaponId: 'wpn_seeker', bombs: 0, maxBombs: 0, bombFragmentPercent: 0 },
        base.pilots[1],
      ],
    });
    const combatHtml = renderToStaticMarkup(
      createElement(CombatFrame, { snapshot: seekerCombat, actions, canvasMountRef: { current: null } }),
    );
    expect(combatHtml).toContain('0/0 · NO BAY');
    expect(combatHtml).not.toContain('0/0 · NO BOMB BAY');

    // 3. Hangar airframe inspector renders 'BOMBS 0/0' beside 'NO BOMB BAY · VOLT-SEEKER' when wpn_seeker is mounted.
    const seekerHangar = makeHudSnapshot({
      screen: 'hangar',
      saveV3: {
        ...base.saveV3,
        p1Loadout: { ...base.saveV3.p1Loadout, airframeId: 'chassis_balanced', primaryWeaponId: 'wpn_seeker' },
      },
    });
    const hangarHtml = renderToStaticMarkup(createElement(HangarScreen, { snapshot: seekerHangar, actions }));
    expect(hangarHtml).toContain('BOMBS 0/0');
    expect(hangarHtml).toContain('NO BOMB BAY · VOLT-SEEKER');
    expect(hangarHtml).not.toContain('BOMBS 1/2');
  });

  it('HUD level-up reducer flashes on a tier rise and clears on expiry / restart / swap', () => {
    let t = levelUpReducer(null, { weaponId: 'wpn_spread', level: 1, tick: 10, inCombat: true });
    expect(t.flash).toBeNull();
    t = levelUpReducer(t, { weaponId: 'wpn_spread', level: 2, tick: 20, inCombat: true });
    expect(t.flash?.delta.text).toBe('LV1→2 · 5-WAY · +61%');
    // Idempotent for the same snapshot (StrictMode double render).
    expect(levelUpReducer(t, { weaponId: 'wpn_spread', level: 2, tick: 20, inCombat: true })).toBe(t);
    expect(levelUpReducer(t, { weaponId: 'wpn_spread', level: 2, tick: 20 + LEVEL_UP_FLASH_TICKS - 1, inCombat: true }).flash).not.toBeNull();
    expect(levelUpReducer(t, { weaponId: 'wpn_spread', level: 2, tick: 20 + LEVEL_UP_FLASH_TICKS, inCombat: true }).flash).toBeNull();
    expect(levelUpReducer(t, { weaponId: 'wpn_spread', level: 2, tick: 0, inCombat: true }).flash).toBeNull();
    expect(levelUpReducer(t, { weaponId: 'wpn_beam', level: 2, tick: 21, inCombat: true }).flash).toBeNull();
    expect(levelUpReducer(t, { weaponId: 'wpn_spread', level: 2, tick: 21, inCombat: false }).flash).toBeNull();
  });
});

describe('progression funnel (v0.4 Mirror + Airframes + Liveries)', () => {
  it('craftableNow is empty on a fresh saveV3 and lists deep-linkable Mirror/Airframe/Livery upgrades once affordable', () => {
    const fresh = makeHudSnapshot().saveV3;
    expect(craftableNow(fresh)).toEqual([]);
    expect(nextUpgradeGoal(fresh)).toMatchObject({ tab: 'tech_tree', missing: 150, currency: 'salvage' });
    const rich = craftableNow({ ...fresh, salvage: 1_000_000 });
    expect(rich.length).toBeGreaterThan(0);
    for (const e of rich) {
      expect(['loadout', 'tech_tree', 'squadron']).toContain(e.tab);
      expect(e.focusId.length).toBeGreaterThan(0);
      expect(e.currency).toBe('salvage');
    }
    expect(rich.some((e) => e.kind === 'mirror' && e.focusId === 'mirror_graze_collector')).toBe(true);
    expect(rich.some((e) => e.kind === 'airframe' && e.focusId === 'chassis_interceptor')).toBe(true);
  });

  it('XP milestones, cost shortfall', () => {
    // Matches canonical SQUADRON_RANK_THRESHOLDS: [0, 150, 450, 1_000, 1_800, 3_000] + 1_500/rank.
    expect(xpMilestone(0)).toMatchObject({ milestone: 150, into: 0, span: 150, percent: 0 });
    expect(xpMilestone(75)).toMatchObject({ milestone: 150, into: 75, span: 150, percent: 50 });
    expect(xpMilestone(1_250)).toMatchObject({ milestone: 1_800, into: 250, span: 800, percent: 31 });
    expect(xpMilestone(3_750)).toMatchObject({ milestone: 4_500, into: 750, span: 1_500, percent: 50 });
    expect(costShortfall(120, 50)).toBe(70);
    expect(costShortfall(120, 500)).toBe(0);
    expect(costShortfall(120, undefined)).toBe(0);
  });
});

describe('retrofit draft copy', () => {
  it('synergy tags render as human-readable labels (never raw ids)', () => {
    expect(synergyLabel('wpn_flame')).toBe('Shark Plasma Torch');
    expect(synergyLabel('wpn_flamer')).toBe('Fire Shark Flamer');
    expect(synergyLabel('has_secondary' as never)).toBe('Secondary Weapon');
    for (const def of Object.values(RETROFITS)) {
      for (const tag of def.requires) expect(synergyLabel(tag)).not.toMatch(/^(wpn|evol|chassis|has)_/);
    }
  });

  it('every retrofit maps to an offense / defense / utility category', () => {
    for (const def of Object.values(RETROFITS)) expect(['offense', 'defense', 'utility']).toContain(retrofitCategory(def.effect));
  });
});

describe('viz + settings helpers', () => {
  it('statSegments marks preview gains and losses', () => {
    expect(statSegments(2, null, 5)).toEqual(['on', 'on', 'off', 'off', 'off']);
    expect(statSegments(2, 4, 5)).toEqual(['on', 'on', 'gain', 'gain', 'off']);
    expect(statSegments(4, 2, 5)).toEqual(['on', 'on', 'loss', 'loss', 'off']);
    expect(statSegments(9, null, 5)).toEqual(['on', 'on', 'on', 'on', 'on']);
  });

  it('settings: 12 rows with fireOpacity, audioAlerts, graphics/scaling cycles, bounded volume adjust, and confirm wrap', () => {
    const s = makeHudSnapshot().saveV3.settings;
    expect(SETTING_ROWS).toHaveLength(12);
    expect(SETTING_ROWS).toEqual(['sound', 'master', 'music', 'sfx', 'graphics', 'scaling', 'hitbox', 'shake', 'flash', 'fireOpacity', 'audioAlerts', 'colorblind']);
    expect(adjustSetting({ ...s, playerFireOpacity: 1 }, 'fireOpacity', 1)).toBeNull();
    expect(adjustSetting({ ...s, playerFireOpacity: 0.5 }, 'fireOpacity', -1)).toBeNull();
    expect(adjustSetting({ ...s, playerFireOpacity: 1 }, 'fireOpacity', -1)).toEqual({ playerFireOpacity: 0.9 });
    expect(activateSetting({ ...s, playerFireOpacity: 1 }, 'fireOpacity')).toEqual({ playerFireOpacity: 0.5 });
    expect(stepFireOpacity(0.4, -1)).toBe(0.5);
    expect(stepFireOpacity(1.1, 1)).toBe(1);
    expect(adjustSetting({ ...s, audioAlertBanners: false }, 'audioAlerts', 1)).toEqual({ audioAlertBanners: true });
    expect(activateSetting({ ...s, audioAlertBanners: true }, 'audioAlerts')).toEqual({ audioAlertBanners: false });
    expect(adjustSetting({ ...s, masterVolume: 1 }, 'master', 1)).toBeNull();
    expect(adjustSetting({ ...s, masterVolume: 0.5 }, 'master', -1)).toEqual({ masterVolume: 0.4 });
    expect(activateSetting({ ...s, masterVolume: 1 }, 'master')).toEqual({ masterVolume: 0 });
    expect(adjustSetting({ ...s, screenShake: 'full' }, 'shake', -1)).toEqual({ screenShake: 'off' });
    expect(adjustSetting({ ...s, muted: false }, 'sound', 1)).toEqual({ muted: true });
    // Graphics quality cycle: auto -> high -> balanced -> retro -> auto
    expect(adjustSetting({ ...s, graphicsQuality: 'auto' }, 'graphics', 1)).toEqual({ graphicsQuality: 'high' });
    expect(adjustSetting({ ...s, graphicsQuality: 'high' }, 'graphics', 1)).toEqual({ graphicsQuality: 'balanced' });
    expect(adjustSetting({ ...s, graphicsQuality: 'balanced' }, 'graphics', 1)).toEqual({ graphicsQuality: 'retro' });
    expect(adjustSetting({ ...s, graphicsQuality: 'retro' }, 'graphics', 1)).toEqual({ graphicsQuality: 'auto' });
    expect(adjustSetting({ ...s, graphicsQuality: 'auto' }, 'graphics', -1)).toEqual({ graphicsQuality: 'retro' });
    expect(activateSetting({ ...s, graphicsQuality: 'auto' }, 'graphics')).toEqual({ graphicsQuality: 'high' });
    // Display scaling cycle: auto -> sharp_fit -> integer -> auto
    expect(adjustSetting({ ...s, displayScaleMode: 'auto' }, 'scaling', 1)).toEqual({ displayScaleMode: 'sharp_fit' });
    expect(adjustSetting({ ...s, displayScaleMode: 'sharp_fit' }, 'scaling', 1)).toEqual({ displayScaleMode: 'integer' });
    expect(adjustSetting({ ...s, displayScaleMode: 'integer' }, 'scaling', 1)).toEqual({ displayScaleMode: 'auto' });
    expect(adjustSetting({ ...s, displayScaleMode: 'auto' }, 'scaling', -1)).toEqual({ displayScaleMode: 'integer' });
    expect(activateSetting({ ...s, displayScaleMode: 'auto' }, 'scaling')).toEqual({ displayScaleMode: 'sharp_fit' });
    expect(stepVolume(0.95, 1)).toBe(1);
  });

  it('prompt glyphs follow the active modality and pad family', () => {
    expect(promptGlyphs('confirm', 'gamepad', 'xbox')).toEqual([{ kind: 'face', face: 'a', text: 'A' }]);
    expect(promptGlyphs('confirm', 'gamepad', 'ps')[0]).toMatchObject({ kind: 'ps' });
    expect(promptGlyphs('confirm', 'pointer', 'generic')).toEqual([{ kind: 'icon', icon: 'mouse' }]);
    expect(promptGlyphs('cancel', 'keyboard', 'generic', ['X'])).toEqual([{ kind: 'cap', text: 'X' }]);
  });

  it('CombatFrame displays the active sortie airframe name even when saved p1Loadout is chassis_balanced', () => {
    const noop = (): void => undefined;
    const actions: GameActions = {
      startSortie: noop,
      resumeCheckpoint: noop,
      discardCheckpoint: noop,
      openHangar: noop,
      openTitle: noop,
      setPaused: noop,
      restartSortie: noop,
      abortToHangar: noop,
      submitRetrofitAction: noop,
      submitDraftPick: noop,
      upgradeMirrorNode: () => false,
      setLoadout: noop,
      clearContract: noop,
      exportReplayJson: () => null,
      downloadReplay: noop,
      toggleFullscreen: noop,
      unlockAudio: noop,
      setCoopMode: noop,
      swapCoopInputSources: noop,
      updatePilotLoadout: noop,
      equipModule: noop,
      craftEvolution: () => false,
      craftModuleTier: () => false,
      unlockBlueprintWithFragments: () => false,
      unlockAirframe: () => false,
      selectAirframe: noop,
      unlockMasteryNode: () => false,
      savePreset: () => false,
      applyPreset: () => false,
      purchaseLivery: () => false,
      equipLivery: noop,
      armContract: () => false,
      updateSettings: noop,
      playUiCue: noop,
    };

    const cases: readonly (readonly [AirframeId, string])[] = [
      ['chassis_interceptor', 'VALKYRIE'],
      ['chassis_gunship', 'IRONCLAD'],
      ['chassis_phantom', 'PHANTOM'],
    ];

    for (const [airframeId, expectedLabel] of cases) {
      const base = makeHudSnapshot({ screen: 'combat' });
      expect(base.save.p1Loadout.airframeId).toBe('chassis_balanced');
      const liveP1: PilotHudSnapshot = { ...base.pilots[0], airframeId };
      const snapshot = makeHudSnapshot({
        screen: 'combat',
        pilots: [liveP1, base.pilots[1]],
        save: {
          ...base.save,
          p1Loadout: { ...base.save.p1Loadout, airframeId: 'chassis_balanced' },
        },
      });
      const html = renderToStaticMarkup(
        createElement(CombatFrame, { snapshot, actions, canvasMountRef: { current: null } }),
      );
      expect(html).toContain(expectedLabel);
      expect(html).not.toContain('MK-I FIRE SHARK');
    }
  });

  it('WT5-Rem-UI: S4 dual-core per-core data-armor cue, Boss Practice hides Act Salvage multiplier, and 2P Boss Practice sit-out banner', () => {
    const noop = (): void => undefined;
    const actions: GameActions = {
      startSortie: noop,
      resumeCheckpoint: noop,
      discardCheckpoint: noop,
      openHangar: noop,
      openTitle: noop,
      setPaused: noop,
      restartSortie: noop,
      abortToHangar: noop,
      submitRetrofitAction: noop,
      submitDraftPick: noop,
      upgradeMirrorNode: () => false,
      setLoadout: noop,
      clearContract: noop,
      exportReplayJson: () => null,
      downloadReplay: noop,
      toggleFullscreen: noop,
      unlockAudio: noop,
      setCoopMode: noop,
      swapCoopInputSources: noop,
      updatePilotLoadout: noop,
      equipModule: noop,
      craftEvolution: () => false,
      craftModuleTier: () => false,
      unlockBlueprintWithFragments: () => false,
      unlockAirframe: () => false,
      selectAirframe: noop,
      unlockMasteryNode: () => false,
      savePreset: () => false,
      applyPreset: () => false,
      purchaseLivery: () => false,
      equipLivery: noop,
      armContract: () => false,
      updateSettings: noop,
      playUiCue: noop,
    };

    // 1. S4 Twin-Hull Leviathan dual cores: core 0 armored (amber, data-armor="active"), core 1 exposed (crimson, data-armor="broken").
    const base = makeHudSnapshot({ screen: 'combat', sectorId: 'sec_4_scorched_dune', sectorIndex: 3 });
    const s4Snap = makeHudSnapshot({
      ...base,
      boss: {
        ...base.boss,
        active: true,
        bossId: 'boss_s4_twin_leviathan',
        coreHpSub: 800,
        coreMaxHpSub: 1000,
        armorActive: true,
        cores: [
          { id: 'boss_s4_twin_leviathan_core_l', hpPct: 90, armorActive: true },
          { id: 'boss_s4_twin_leviathan_core_r', hpPct: 55, armorActive: false },
        ],
      },
    });
    const s4Html = renderToStaticMarkup(createElement(CombatFrame, { snapshot: s4Snap, actions, canvasMountRef: { current: null } }));
    expect(s4Html).toContain('data-testid="boss-core-hp"');
    expect(s4Html).toContain('data-testid="boss-core-hp-1"');
    expect(s4Html).toContain('aria-label="Boss core 1 HP (armored)"');
    expect(s4Html).toContain('aria-label="Boss core 2 HP (exposed)"');
    expect(s4Html).toContain('data-armor="active"');
    expect(s4Html).toContain('data-armor="broken"');
    expect(s4Html).toContain('tone-amber fs-boss-hp is-armored');
    expect(s4Html).toContain('tone-crimson fs-boss-hp is-exposed');
    expect(s4Html).toContain('data-testid="boss-armor"');

    // 2. Act III Campaign shows Act Salvage multiplier; Boss Practice on Act III hides it; 2P sit-out text varies by mode/sector.
    const act3Campaign = makeHudSnapshot({
      screen: 'combat',
      mode: 'coop',
      sectorId: 'sec_6_sky_citadel',
      sectorIndex: 5,
      sortieSelection: { kind: 'campaign', threatRank: 0 },
      pilots: [base.pilots[0], { ...base.pilots[1], status: 'SittingOut' }],
    });
    const act3CampaignHtml = renderToStaticMarkup(
      createElement(CombatFrame, { snapshot: act3Campaign, actions, canvasMountRef: { current: null } }),
    );
    expect(act3CampaignHtml).toContain('data-testid="hud-act-mult"');
    expect(act3CampaignHtml).toContain('ACT III · 1.60×');
    expect(act3CampaignHtml).toContain('SITTING OUT · FINAL SECTOR');

    const practiceAct3 = makeHudSnapshot({
      ...act3Campaign,
      sortieSelection: { kind: 'boss_practice', bossId: 'boss_s6_otakebi', phase: 2, weaponLevel: 4 },
    });
    const practiceHtml = renderToStaticMarkup(
      createElement(CombatFrame, { snapshot: practiceAct3, actions, canvasMountRef: { current: null } }),
    );
    expect(practiceHtml).not.toContain('data-testid="hud-act-mult"');
    expect(practiceHtml).not.toContain('ACT III · 1.60×');
    expect(practiceHtml).toContain('SITTING OUT · PRACTICE');

    const midSectorCampaign = makeHudSnapshot({
      ...act3Campaign,
      sectorId: 'sec_3_foundry_rail',
      sectorIndex: 2,
    });
    const midSectorHtml = renderToStaticMarkup(
      createElement(CombatFrame, { snapshot: midSectorCampaign, actions, canvasMountRef: { current: null } }),
    );
    expect(midSectorHtml).toContain('SITTING OUT · REJOINS NEXT SECTOR');
  });

  it('v1.0 visual audit: every one of all 21 retrofits formats a non-zero numeric headline (no +0% fallback)', () => {
    const entries = Object.values(RETROFITS);
    expect(entries).toHaveLength(21);
    for (const def of entries) {
      const headline = describeRetrofitEffect(def.effect, def.behavior);
      expect(headline.length, `${def.id} non-empty headline`).toBeGreaterThan(0);
      expect(headline, `${def.id} must not render +0% fallback`).not.toContain('+0%');
    }
    expect(describeRetrofitEffect(RETROFITS.rf_dismantle_specialist.effect, RETROFITS.rf_dismantle_specialist.behavior)).toBe(
      '+25% HARDPOINT SALVAGE',
    );
    expect(describeRetrofitEffect(RETROFITS.rf_napalm_linger.effect, RETROFITS.rf_napalm_linger.behavior)).toBe(
      '+1.0s NAPALM DURATION',
    );
    expect(describeRetrofitEffect(RETROFITS.rf_emp_overclock.effect, RETROFITS.rf_emp_overclock.behavior)).toBe(
      '+1 SALVAGE / BULLET (CAP 50)',
    );
    expect(describeRetrofitEffect(RETROFITS.rf_coop_tether.effect, RETROFITS.rf_coop_tether.behavior)).toBe(
      '5.0s RESCUE BEACON',
    );
  });
});

describe('Wave 2 Rem-2B — Classic HUD/Pause safety (P0-3) & Flight Deck campaign nav (P1-4)', () => {
  let host: HTMLDivElement | null = null;
  let root: Root | null = null;

  function mountUi(node: ReturnType<typeof createElement>): HTMLDivElement {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root!.render(node));
    return host;
  }

  function makeSpiedActions(): GameActions {
    const noop = (): void => undefined;
    return {
      startSortie: vi.fn(noop),
      resumeCheckpoint: vi.fn(noop),
      discardCheckpoint: vi.fn(noop),
      openHangar: vi.fn(noop),
      openTitle: vi.fn(noop),
      setPaused: vi.fn(noop),
      restartSortie: vi.fn(noop),
      abortToHangar: vi.fn(noop),
      submitRetrofitAction: vi.fn(noop),
      submitDraftPick: vi.fn(noop),
      upgradeMirrorNode: vi.fn(() => false),
      setLoadout: vi.fn(noop),
      clearContract: vi.fn(noop),
      exportReplayJson: vi.fn(() => null),
      downloadReplay: vi.fn(noop),
      toggleFullscreen: vi.fn(noop),
      unlockAudio: vi.fn(noop),
      setCoopMode: vi.fn(noop),
      swapCoopInputSources: vi.fn(noop),
      updatePilotLoadout: vi.fn(noop),
      equipModule: vi.fn(noop),
      craftEvolution: vi.fn(() => false),
      craftModuleTier: vi.fn(() => false),
      unlockBlueprintWithFragments: vi.fn(() => false),
      unlockAirframe: vi.fn(() => false),
      selectAirframe: vi.fn(noop),
      unlockMasteryNode: vi.fn(() => false),
      savePreset: vi.fn(() => false),
      applyPreset: vi.fn(() => false),
      purchaseLivery: vi.fn(() => false),
      equipLivery: vi.fn(noop),
      armContract: vi.fn(() => false),
      updateSettings: vi.fn(noop),
      playUiCue: vi.fn(noop),
      setCampaignMode: vi.fn(noop),
    };
  }

  afterEach(() => {
    if (root) {
      act(() => root!.unmount());
      root = null;
    }
    if (host) {
      host.remove();
      host = null;
    }
  });

  it('P0-3: mounts real CombatFrame AND PauseOverlay with Classic HudSnapshot without crashing, rendering sectorName & Act salvage multiplier badge', () => {
    const actions = makeSpiedActions();
    const classicSnap = makeHudSnapshot({
      screen: 'combat',
      paused: true,
      sectorId: 'classic_s1' as SectorId,
      sectorIndex: 0,
      sectorName: 'EMERALD HARBOR',
      sectorActIndex: 2,
      sectorActSalvageBps: 13_000,
      campaignMode: 'classic',
    });

    const el = mountUi(
      createElement(
        CombatFrame,
        { snapshot: classicSnap, actions, canvasMountRef: { current: null } },
        createElement(PauseOverlay, { snapshot: classicSnap, actions }),
      ),
    );

    // CombatFrame wing ScoreBlock renders EMERALD HARBOR and ACT II · 1.30× badge; with no boss and no
    // banner nothing is overlaid on the playfield (v0.8: zero vertical chrome, sector title lives in the wing).
    expect(el.querySelector('.fs-sector-name')?.textContent).toBe('EMERALD HARBOR');
    expect(el.querySelector('.fs-wing-left')?.textContent).toContain('EMERALD HARBOR');
    expect(el.querySelector('.fs-boss-strip')).toBeNull();
    expect(el.querySelector('.fs-stage')?.textContent).not.toContain('EMERALD HARBOR');
    const actBadge = el.querySelector('[data-testid="hud-act-mult"]');
    expect(actBadge).not.toBeNull();
    expect(actBadge?.textContent).toContain(`ACT II · ${formatMultiplier(13_000)}`);

    // PauseOverlay RunSummary renders EMERALD HARBOR with zero crash
    const pauseSummary = el.querySelector('[data-testid="pause-summary"]');
    expect(pauseSummary).not.toBeNull();
    expect(pauseSummary?.textContent).toContain('EMERALD HARBOR');

    // Defensive fallback when optional Classic metadata fields are omitted
    const minimalClassic = makeHudSnapshot({
      screen: 'combat',
      paused: true,
      sectorId: 'classic_s9' as SectorId,
      sectorIndex: 8,
    });
    act(() =>
      root!.render(
        createElement(
          CombatFrame,
          { snapshot: minimalClassic, actions, canvasMountRef: { current: null } },
          createElement(PauseOverlay, { snapshot: minimalClassic, actions }),
        ),
      ),
    );
    expect(el.querySelector('.fs-sector-name')?.textContent).toBe('CLASSIC_S9');
    expect(el.querySelector('[data-testid="pause-summary"]')?.textContent).toContain('CLASSIC_S9');
    expect(el.querySelector('[data-testid="hud-act-mult"]')).toBeNull();
  });

  it('v0.8 D11: boss bar and every former boss-strip banner state render inside the playfield frame, never above it', () => {
    const actions = makeSpiedActions();
    const base = makeHudSnapshot({ screen: 'combat' });
    const inField = (el: HTMLElement, testId: string): boolean => {
      const node = el.querySelector(`[data-testid="${testId}"]`);
      const frame = node?.closest('.fs-playfield-frame');
      return frame !== null && frame !== undefined && frame.querySelector('[data-testid="playfield-mount"]') !== null;
    };
    const el = mountUi(
      createElement(CombatFrame, {
        snapshot: makeHudSnapshot({
          screen: 'combat',
          boss: { ...base.boss, active: true, bossId: 'boss_s1_colossus', coreHpSub: 600, coreMaxHpSub: 1000, phaseIndex: 1 },
        }),
        actions,
        canvasMountRef: { current: null },
      }),
    );
    // No strip row above the well: the stage holds only the full-height well.
    expect(el.querySelector('.fs-stage')?.children).toHaveLength(1);
    expect(el.querySelector('.fs-stage > .fs-well')).not.toBeNull();
    expect(inField(el, 'boss-bar')).toBe(true);
    const bar = el.querySelector('[data-testid="boss-bar"]')!;
    expect(bar.querySelector('.fs-boss-name')?.textContent).not.toBe('');
    expect(bar.querySelector('.fs-boss-phase')?.textContent).toBe('PH 2');
    for (const id of ['boss-core-hp', 'boss-timer', 'boss-hardpoints', 'boss-armor']) {
      expect(bar.querySelector(`[data-testid="${id}"]`), id).not.toBeNull();
    }

    // Non-boss banners (sector start / caution / clear / boss warning) also land in the playfield.
    for (const kind of ['sector_start', 'miniboss_caution', 'sector_clear', 'boss_warning'] as const) {
      act(() =>
        root!.render(
          createElement(CombatFrame, {
            snapshot: makeHudSnapshot({
              screen: 'combat',
              banner: { kind, headline: 'HEAD', subtitle: 'SUB', ticksRemaining: 60, totalTicks: 90 },
            }),
            actions,
            canvasMountRef: { current: null },
          }),
        ),
      );
      expect(inField(el, 'hud-banner'), kind).toBe(true);
      expect(el.querySelector('[data-testid="hud-banner"]')?.getAttribute('data-banner-kind')).toBe(kind);
    }
  });

  it('P0-3: WeaponSelectOverlay renders checkpointSectorName for Classic checkpoints without crashing', () => {
    const actions = makeSpiedActions();
    const snap = makeHudSnapshot({
      hasResumableCheckpoint: true,
      checkpointSectorId: 'classic_s3' as SectorId,
      checkpointSectorName: 'AZURE ARMADA',
    });
    const el = mountUi(createElement(WeaponSelectOverlay, { snapshot: snap, actions }));
    expect(el.querySelector('[data-testid="resume-checkpoint"]')?.textContent).toContain('AZURE ARMADA');
  });

  it('P1-4 / Phase C: keeps Flight Deck nav indices 0..14 untouched, unlocks Classic 10-Stage immediately with contiguous campaign NavButtons >= 15, supports D-pad mode <-> campaign <-> submode <-> deck, and toggles campaign via Enter without calling startSortie', () => {
    const actions = makeSpiedActions();
    const coreSnap = makeHudSnapshot({
      campaignMode: 'core',
      saveV3: withSaveV3({ threatRankUnlocked: true }),
    });
    const el = mountUi(createElement(WeaponSelectOverlay, { snapshot: coreSnap, actions }));

    // Existing Flight Deck nav indices 0..14 are strictly untouched!
    expect(IDX_HANGAR).toBe(5);
    expect(IDX_MODE).toBe(6);
    expect(IDX_SORTIE_KIND).toBe(7);
    expect(IDX_PREVIEW_MODE).toBe(10);
    expect(IDX_OPTIONS).toBe(13);
    expect(IDX_CONTROLS).toBe(14);
    expect(IDX_SUB_PICKER).toBe(15);
    expect(Number(el.querySelector('[data-testid="weapon-wpn_spread"]')?.getAttribute('data-nav-index'))).toBe(0);
    expect(Number(el.querySelector('[data-testid="weapon-wpn_flamer"]')?.getAttribute('data-nav-index'))).toBe(4);
    expect(Number(el.querySelector('[data-testid="open-hangar"]')?.getAttribute('data-nav-index'))).toBe(5);
    expect(Number(el.querySelector('[data-testid="mode-toggle"]')?.getAttribute('data-nav-index'))).toBe(6);
    expect(Number(el.querySelector('[data-testid="open-options"]')?.getAttribute('data-nav-index'))).toBe(13);
    expect(Number(el.querySelector('[data-testid="open-controls"]')?.getAttribute('data-nav-index'))).toBe(14);

    // Classic 10-Stage pill is IMMEDIATELY unlocked on boot — zero lock class and zero ROM controls!
    expect(TITLE_ZONES.campaign).toBeDefined();
    const corePill = el.querySelector<HTMLButtonElement>('[data-testid="campaign-mode-core"]')!;
    const classicPill = el.querySelector<HTMLButtonElement>('[data-testid="campaign-mode-classic"]')!;
    expect(corePill).not.toBeNull();
    expect(classicPill).not.toBeNull();
    expect(classicPill.classList.contains('is-locked')).toBe(false);
    expect(el.querySelector('[data-testid="classic-rom-file-input"]')).toBeNull();
    expect(el.querySelector('[data-testid="classic-rom-import-btn"]')).toBeNull();
    expect(el.querySelector('[data-testid="classic-rom-remove-btn"]')).toBeNull();
    expect(el.querySelector('[data-testid="classic-rom-error"]')).toBeNull();
    expect(el.querySelector('[data-testid="classic-rom-ext-hint"]')).toBeNull();
    expect(el.querySelector('[data-testid="classic-campaign-badge"]')).toBeNull();

    // Campaign pills sit in the 'campaign' zone at contiguous indices >= 15 (after 6 threat submode pills: 21, 22)
    expect(corePill.getAttribute('data-nav-zone')).toBe('campaign');
    expect(classicPill.getAttribute('data-nav-zone')).toBe('campaign');
    const coreNavIdx = Number(corePill.getAttribute('data-nav-index'));
    const classicNavIdx = Number(classicPill.getAttribute('data-nav-index'));
    expect(coreNavIdx).toBeGreaterThanOrEqual(15);
    expect(classicNavIdx).toBe(coreNavIdx + 1);

    const checkContiguous = () => {
      const allIndices = [...el.querySelectorAll<HTMLElement>('[data-nav-index]')]
        .map((n) => Number(n.getAttribute('data-nav-index')))
        .sort((a, b) => a - b);
      expect(allIndices).toEqual(Array.from({ length: allIndices.length }, (_, i) => i));
    };
    checkContiguous();

    // Pressing Enter on CLASSIC 10-STAGE selects 'classic' mode and NEVER launches a sortie!
    act(() => classicPill.focus());
    expect(document.activeElement).toBe(classicPill);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    expect(actions.setCampaignMode).toHaveBeenCalledWith('classic');
    expect(actions.startSortie).not.toHaveBeenCalled();

    // D-pad navigation cleanly traverses mode <-> campaign <-> submode <-> deck
    const rect = (x: number, y: number, w = 100, h = 28) => ({ x, y, w, h });
    const RECTS: Record<string, ReturnType<typeof rect>> = {
      'open-options': rect(900, 20),
      'open-controls': rect(1020, 20),
      'mode-toggle': rect(200, 90),
      'sortie-type-campaign': rect(360, 90),
      'sortie-type-drop_in': rect(480, 90),
      'sortie-type-boss_practice': rect(600, 90),
      'preview-mode-auto': rect(740, 90),
      'preview-mode-1': rect(820, 90),
      'preview-mode-6': rect(900, 90),
      'campaign-mode-core': rect(200, 130),
      'campaign-mode-classic': rect(380, 130),
      'threat-rank-0': rect(200, 170, 40),
      'threat-rank-1': rect(250, 170, 40),
      'threat-rank-2': rect(300, 170, 40),
      'threat-rank-3': rect(350, 170, 40),
      'threat-rank-4': rect(400, 170, 40),
      'threat-rank-5': rect(450, 170, 40),
      'weapon-wpn_spread': rect(120, 320),
      'weapon-wpn_flame': rect(340, 320),
      'weapon-wpn_beam': rect(560, 320),
      'weapon-wpn_seeker': rect(780, 320),
      'weapon-wpn_flamer': rect(1000, 320),
      'open-hangar': rect(1000, 440),
    };
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const r = RECTS[this.getAttribute('data-testid') ?? ''] ?? rect(-4000, -4000, 1, 1);
      return { x: r.x, y: r.y, left: r.x, top: r.y, width: r.w, height: r.h, right: r.x + r.w, bottom: r.y + r.h, toJSON: () => r } as DOMRect;
    });
    try {
      const tap = (key: string) => {
        act(() => {
          window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
          window.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true }));
        });
      };
      // From classic pill -> ArrowLeft moves to core pill -> ArrowRight returns to classic pill
      tap('ArrowLeft');
      expect(document.activeElement).toBe(corePill);
      tap('ArrowRight');
      expect(document.activeElement).toBe(classicPill);
      // ArrowUp enters mode, ArrowDown returns to campaign, ArrowDown enters submode, ArrowDown enters deck
      tap('ArrowUp');
      expect(document.activeElement?.getAttribute('data-nav-zone')).toBe('mode');
      tap('ArrowDown');
      expect(document.activeElement?.getAttribute('data-nav-zone')).toBe('campaign');
      tap('ArrowDown');
      expect(document.activeElement?.getAttribute('data-nav-zone')).toBe('submode');
      tap('ArrowDown');
      expect(document.activeElement?.getAttribute('data-nav-zone')).toBe('deck');
      // Reverse walk: deck -> submode -> campaign -> mode
      tap('ArrowUp');
      expect(document.activeElement?.getAttribute('data-nav-zone')).toBe('submode');
      tap('ArrowUp');
      expect(document.activeElement?.getAttribute('data-nav-zone')).toBe('campaign');
      tap('ArrowUp');
      expect(document.activeElement?.getAttribute('data-nav-zone')).toBe('mode');
    } finally {
      rectSpy.mockRestore();
    }

    // Re-render with campaignMode: 'classic' (and fresh save without threatRankUnlocked):
    // badge appears, indices are exactly 15 & 16, and Enter on FIRE SHARKER switches back to 'core' without launching!
    const classicSnap = makeHudSnapshot({ campaignMode: 'classic' });
    act(() => root!.render(createElement(WeaponSelectOverlay, { snapshot: classicSnap, actions })));
    const badge = el.querySelector('[data-testid="classic-campaign-badge"]');
    expect(badge).not.toBeNull();
    expect(badge?.textContent).toContain('10 STAGES · TOAPLAN ARCADE');

    const corePillAfter = el.querySelector<HTMLButtonElement>('[data-testid="campaign-mode-core"]')!;
    const classicPillAfter = el.querySelector<HTMLButtonElement>('[data-testid="campaign-mode-classic"]')!;
    expect(Number(corePillAfter.getAttribute('data-nav-index'))).toBe(15);
    expect(Number(classicPillAfter.getAttribute('data-nav-index'))).toBe(16);
    checkContiguous();

    act(() => corePillAfter.focus());
    expect(document.activeElement).toBe(corePillAfter);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    expect(actions.setCampaignMode).toHaveBeenCalledWith('core');
    expect(actions.startSortie).not.toHaveBeenCalled();
  });

  it('keeps checkpoint and campaign NavButton indices strictly contiguous when a resumable Classic checkpoint is banked', () => {
    const actions = makeSpiedActions();
    const snap = makeHudSnapshot({
      campaignMode: 'classic',
      hasResumableCheckpoint: true,
      checkpointSectorId: 'classic_s5' as SectorId,
      checkpointSectorName: 'JUNGLE RIVERFRONT',
    });
    const el = mountUi(createElement(WeaponSelectOverlay, { snapshot: snap, actions }));
    expect(el.querySelector('[data-testid="resume-checkpoint"]')?.textContent).toContain('JUNGLE RIVERFRONT');
    const discardBtn = el.querySelector<HTMLButtonElement>('[data-testid="discard-checkpoint"]');
    expect(discardBtn).not.toBeNull();
    expect(el.querySelector('.fs-checkpoint-tag')?.textContent).toContain('CHECKPOINT BANKED');

    // Nav indices remain strictly contiguous with zero holes or duplicates.
    const navIndices = [...el.querySelectorAll<HTMLElement>('[data-nav-index]')]
      .map((node) => Number(node.getAttribute('data-nav-index')))
      .sort((a, b) => a - b);
    expect(navIndices).toEqual(Array.from({ length: navIndices.length }, (_, i) => i));

    act(() => discardBtn!.click());
    expect(actions.discardCheckpoint).toHaveBeenCalledTimes(1);
  });
});
