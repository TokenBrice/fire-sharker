// @vitest-environment jsdom
// Fire Sharker v0.7 — Flight Deck, HUD frame, overlay routing & shared UI helpers (pure-arcade).
//
// Covers the weapon-bound Flight Deck (`WeaponSelectOverlay`: 6 `TITLE_ZONES`, 6 planes, hybrid 2P nav,
// Doctrine Kits, Arcade Pure, Threat / Drop-In / Boss Practice gates), `CombatFrame` pilot telemetry,
// the pure viz / settings / format helpers and the shot-pattern preview model. Zero Hangar, zero
// Salvage, zero Retrofit / CostTag / progressModel imports.
import { act, createElement } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BossHudSnapshot, BossPartHudEntry } from '@app/hudStore';
import type { ProfileSaveV4 } from '@content/saveTypes';
import { STRINGS_EN } from '@content/strings.en';
import type { BossId, BossPartId, SectorId } from '@content/types';
import type { PilotRefitState } from '@content/v07SimTypes';
import { BOSS_BANNER_SUBTITLES } from '@render/arcadeBanners';
import { TROPHY_BOONS, TROPHY_BOON_ORDER } from '@content/trophyBoons';
import { DOCTRINE_KITS, DOCTRINE_KIT_ORDER } from '@content/doctrineKits';
import { PLANE_HULLS, SCHEMATIC_UNITS_PER_LOGICAL_PX } from '@content/planeHulls';
import { getWeaponTier } from '@content/types';
import { WEAPONS } from '@content/weapons';
import { WEAPON_PLANES, WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { WEAPON_UPGRADES, type WeaponUpgradeId } from '@content/weaponUpgrades';
import { moduleBayLabel, overhaulFamilyPills, overhaulPillLabel } from '@ui/buildModel';
import {
  COMBAT_CONTROL_LABELS,
  WEAPON_BLURB,
  WEAPON_HUE,
  WEAPON_ORDER,
  bossOutcomeLabel,
  fitPlayfieldDisplay,
  fitPlayfieldScale,
  formatBpsPercent,
  formatClock,
  formatCountdown,
  formatHash,
  formatMultiplier,
  formatScore,
  formatSeconds,
  nextLevelHint,
  pIconsRemaining,
  pipStates,
  ratioPercent,
  weaponLevelDelta,
  weaponPatternLabel,
} from '@ui/format';
import { CombatFrame, LEVEL_UP_FLASH_TICKS, PilotPanel, levelUpReducer } from '@ui/hud/CombatFrame';
import { CombatOverlays } from '@ui/overlays/CombatOverlays';
import { V8WingCabinet } from '@ui/hud/V8WingCabinet';
import { DebriefOverlay } from '@ui/overlays/DebriefOverlay';
import { promptGlyphs } from '@ui/kit';
import { SETTING_ROWS, activateSetting, activeSettingRows, adjustSetting, stepFireOpacity, stepVolume } from '@ui/settings/SettingsPanel';
import { ShipSchematic, SCHEMATIC_VIEWBOX, fxToSchematicUnits } from '@ui/viz/ShipSchematic';
import { ShotPatternPreview, planeMiniSilhouette, shouldRenderStaticPreview } from '@ui/viz/ShotPatternPreview';
import { statSegments } from '@ui/viz/StatBar';
import {
  OVERHAUL_CARD_VISUALS,
  PREVIEW_LEVELS,
  PatternSim,
  computeFlamerSweepOffsetAng,
  flamerInitialTickForPrewarm,
  overhaulPreviewSpec,
  patternFrameAt,
  remapFlamerSweepTick,
  simulatedReachPx,
  weaponProfile,
  weaponReach,
} from '@ui/viz/patternModel';
import { COMBAT_CONTROLS } from '@ui/overlays/OptionsOverlay';
import { PauseOverlay } from '@ui/overlays/PauseOverlay';
import {
  THREAT_BADGE_TOTAL,
  TITLE_ZONES,
  WeaponSelectOverlay,
  cycleKit,
  formatHitbox,
  formatPlaneSpeed,
  kitsForPlane,
} from '@ui/overlays/WeaponSelectOverlay';
import { coopWarningText } from '@ui/overlays/CoopInputWarning';
import { BOSS_TROPHY_BADGES, DraftPickerOverlay, decodeBossTrophies } from '@ui/overlays/DraftPickerOverlay';
import { previewPilotStats, type RefitPilotInput } from '@ui/overlays/refitModel';
import { activeOverlay, showPause, showRefitBay } from '@ui/overlays/visibility';
import { FX_SCALE } from '@sim/constants';
import {
  createDebriefFixture,
  createFakePad,
  createHudFixture,
  createMockActions,
  installFakeRafAndPads,
} from './hudFixture';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

/* ------------------------------------------------------------------ */
/* Shared DOM harness                                                  */
/* ------------------------------------------------------------------ */

let host: HTMLDivElement | null = null;
let root: Root | null = null;

function mount(node: ReturnType<typeof createElement>): HTMLDivElement {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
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
  vi.restoreAllMocks();
});

const byId = (c: HTMLElement, id: string): HTMLElement => {
  const el = c.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  if (!el) throw new Error(`missing ${id}`);
  return el;
};
const q = (c: HTMLElement, id: string): HTMLElement | null => c.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const click = (c: HTMLElement, id: string): void => act(() => byId(c, id).click());

const key = (type: 'keydown' | 'keyup', k: string): void =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent(type, { key: k, bubbles: true, cancelable: true }));
  });
const tap = (k: string): void => {
  key('keydown', k);
  key('keyup', k);
};

const VALID_KB_PAD = { valid: true, reason: 'ok', p1Source: 'keyboard', p2Source: 'gamepad:0' } as const;
const MISSING_P2 = { valid: false, reason: 'missing_p2_source', p1Source: 'keyboard', p2Source: null } as const;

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
});

describe('overlay routing (exactly one modal owns the cabinet)', () => {
  it('routes debrief > refit bay > pause, and the title screen hosts the Flight Deck', () => {
    const combat = createHudFixture({ screen: 'combat' });
    expect(activeOverlay(combat)).toBeNull();
    expect(activeOverlay(createHudFixture())).toBe('weaponSelect');
    expect(activeOverlay({ ...combat, paused: true })).toBe('pause');
    expect(showPause({ ...combat, paused: true })).toBe(true);

    // The v0.7 Refit Bay owns the cabinet while the sim sits in `'RefitOffer'` with an active offer.
    const refit = createHudFixture({
      screen: 'combat',
      phase: 'RefitOffer',
      worldPhase: 'RefitOffer',
      paused: true,
      refitOffer: {
        active: true,
        deferredCrateCount: 0,
        sectorIndex: 0,
        pickIndex: 1,
        pilots: [
          { slotQueue: ['overhaul'], slotIndex: 0, overhaulOptions: ['wu_spread_flak_1'], moduleOptions: [], moduleRerollCount: 0, pendingSwapModuleId: null },
          { slotQueue: [], slotIndex: 0, overhaulOptions: [], moduleOptions: [], moduleRerollCount: 0, pendingSwapModuleId: null },
        ],
      },
    });
    expect(showRefitBay(refit)).toBe(true);
    expect(showPause(refit)).toBe(false);
    expect(activeOverlay(refit)).toBe('refit');
    // An inactive offer never routes to the bay.
    expect(showRefitBay({ ...refit, refitOffer: { ...refit.refitOffer, active: false } })).toBe(false);

    expect(activeOverlay({ ...refit, debrief: createDebriefFixture() })).toBe('debrief');
  });
});

describe('co-op input warning', () => {
  it('maps validation reasons to banner text', () => {
    expect(coopWarningText({ valid: true, reason: 'ok', p1Source: 'keyboard', p2Source: 'gamepad:0' })).toBeNull();
    expect(coopWarningText({ valid: false, reason: 'shared_keyboard_unsupported', p1Source: 'keyboard', p2Source: 'keyboard' })).toMatch(/ONE KEYBOARD/);
    expect(coopWarningText({ valid: false, reason: 'missing_p2_source', p1Source: 'keyboard', p2Source: null })).toMatch(/GAMEPAD/);
  });
});

/* ------------------------------------------------------------------ */
/* Shot-pattern preview model                                          */
/* ------------------------------------------------------------------ */

const WEAPON_IDS = WEAPON_ORDER;

describe('patternModel (6-weapon, 6-level shot pattern preview)', () => {
  it('6-weapon CVD-safe hues: cobalt for Chakram, zero forbidden magenta/violet on weapons', () => {
    expect(WEAPON_IDS).toEqual(['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer', 'wpn_chakram']);
    expect(WEAPON_HUE.wpn_spread).toBe('cyan');
    expect(WEAPON_HUE.wpn_flame).toBe('amber');
    expect(WEAPON_HUE.wpn_beam).toBe('emerald');
    expect(WEAPON_HUE.wpn_seeker).toBe('lime');
    expect(WEAPON_HUE.wpn_flamer).toBe('crimson');
    expect(WEAPON_HUE.wpn_chakram).toBe('cobalt');
    expect(Object.values(WEAPON_HUE)).not.toContain('violet');
    expect(PREVIEW_LEVELS).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('reach parity with the sim tables across all 6 weapons, including wpn_flame 150→180 px and wpn_chakram 230→290 px reach', () => {
    expect(weaponReach('wpn_spread').pct).toBe(100);
    expect(weaponReach('wpn_beam').pct).toBe(100);
    expect(weaponReach('wpn_flame').pct).toBe(50); // 180 / 360
    expect(weaponReach('wpn_seeker').pct).toBe(100);
    expect(weaponReach('wpn_flamer').pct).toBe(100);
    expect(weaponReach('wpn_chakram').pct).toBe(80); // 290 / 360
    // HG-9 Iron Bastion Breach Flak grows 150 -> 156 -> 162 -> 168 -> 174 -> 180 px across Lv 1..6 (strictly <= 50% cap)!
    expect(PREVIEW_LEVELS.map((lv) => weaponReach('wpn_flame', lv).px)).toEqual([150, 156, 162, 168, 174, 180]);
    // Kinetic Chakram grows 230 -> 245 -> 260 -> 270 -> 280 -> 290 px across Lv 1..6!
    expect(PREVIEW_LEVELS.map((lv) => weaponReach('wpn_chakram', lv).px)).toEqual([230, 245, 260, 270, 280, 290]);
    let prevSimReach = 0;
    for (const lv of PREVIEW_LEVELS) {
      const r = simulatedReachPx({ weaponId: 'wpn_flame', level: lv });
      expect(r, `wpn_flame Lv${lv} sim reach <= cap`).toBeLessThanOrEqual(weaponReach('wpn_flame', lv).px + 2);
      expect(r, `wpn_flame Lv${lv} sim reach monotone`).toBeGreaterThan(prevSimReach);
      prevSimReach = r;
      const cr = simulatedReachPx({ weaponId: 'wpn_chakram', level: lv });
      expect(cr, `wpn_chakram Lv${lv} sim reach <= cap`).toBeLessThanOrEqual(weaponReach('wpn_chakram', lv).px + 2);
      expect(cr, `wpn_chakram Lv${lv} sim reach positive`).toBeGreaterThan(180);
    }
  });

  it('weapon profiles are 1..5 bars, monotone in level 1..6, and differentiate all 6 weapons', () => {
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
    expect(weaponProfile('wpn_chakram', 6).reachBars).toBe(4);
    expect(weaponProfile('wpn_flamer', 6).streams).toBe(6);
  });

  it('the deterministic mini-sim emits shots for all 6 weapons: Volt Wing-Pods (zero homing), two-phase Kinetic Chakram & sweeping Flamer', () => {
    for (const id of WEAPON_IDS) {
      expect(patternFrameAt({ weaponId: id, level: 6 }, 40).length).toBeGreaterThan(0);
      expect(simulatedReachPx({ weaponId: id, level: 6 })).toBeLessThanOrEqual(weaponReach(id, 6).px + 2);
    }
    expect(simulatedReachPx({ weaponId: 'wpn_flame', level: 4 })).toBeLessThan(simulatedReachPx({ weaponId: 'wpn_beam', level: 4 }));
    // Pure: same config + tick → identical frame.
    expect(patternFrameAt({ weaponId: 'wpn_spread', level: 2 }, 40)).toEqual(patternFrameAt({ weaponId: 'wpn_spread', level: 2 }, 40));

    // Volt Wing-Pods (`wpn_seeker`): hull twin cannon + 1..4 trailing pods with ZERO enemy-homing across Lv 1..6.
    for (const lv of PREVIEW_LEVELS) {
      const sim = new PatternSim({ weaponId: 'wpn_seeker', level: lv }).advance(40);
      expect(sim.pods).toHaveLength(Math.min(lv, 4));
      expect(sim.shots.some((s) => s.kind === 'seeker_hull')).toBe(true);
      expect(sim.shots.some((s) => s.kind === 'seeker_pod')).toBe(true);
      expect(sim.shots.every((s) => s.homingTargetIdx === -1)).toBe(true);
    }

    // Kinetic Chakram (`wpn_chakram`): outbound (0) -> apex hover (1) -> return curve (2) -> catch_glint across Lv 1..6.
    for (const lv of PREVIEW_LEVELS) {
      const sim = new PatternSim({ weaponId: 'wpn_chakram', level: lv });
      let sawOut = false;
      let sawApex = false;
      let sawReturn = false;
      let sawCatch = false;
      for (let t = 0; t < 110; t++) {
        sim.step();
        for (const s of sim.shots) {
          if (s.kind !== 'chakram_disc') continue;
          if (s.returnPhase === 0) sawOut = true;
          if (s.returnPhase === 1) sawApex = true;
          if (s.returnPhase === 2) sawReturn = true;
        }
        if (sim.sparks.some((sp) => sp.kind === 'catch_glint')) sawCatch = true;
      }
      expect([sawOut, sawApex, sawReturn, sawCatch], `wpn_chakram Lv${lv} phases`).toEqual([true, true, true, true]);
    }

    // Overhaul preview layer covers all 54 cards, all primitive cards (`wu_seeker_escort_3`, `wu_chakram_aegis_2`, `wu_chakram_aegis_3`),
    // and produces distinct visual preview effects across Wasp VECTOR/WHIP/ESCORT and Chakram SAWLANCE/SLINGSHOT/AEGIS.
    expect(Object.keys(WEAPON_UPGRADES)).toHaveLength(54);
    for (const id of Object.keys(WEAPON_UPGRADES) as WeaponUpgradeId[]) {
      const def = WEAPON_UPGRADES[id];
      if (def.primitive !== 'standard' && (def.weaponId === 'wpn_seeker' || def.weaponId === 'wpn_chakram')) {
        expect(OVERHAUL_CARD_VISUALS[id], `${id} primitive visual`).toBeDefined();
      }
    }
    expect(Object.keys(OVERHAUL_CARD_VISUALS).sort()).toEqual([
      'wu_chakram_aegis_2',
      'wu_chakram_aegis_3',
      'wu_flame_backdraft_3',
      'wu_flame_napalm_2',
      'wu_flame_napalm_3',
      'wu_seeker_escort_3',
    ]);

    // Wasp Overhaul preview checks: VECTOR focus array + pincer reticle, WHIP snap burst + overdrive arcs, ESCORT static screen + 4 orbiters.
    const waspVec = new PatternSim({ weaponId: 'wpn_seeker', level: 4, upgradeMask: 0b000_000_111 }).advance(40);
    expect(waspVec.pincerReticleY).toBe(170);
    expect(waspVec.focusArrayActive).toBe(true);
    const waspWhip = new PatternSim({ weaponId: 'wpn_seeker', level: 4, upgradeMask: 0b000_111_000 });
    let sawSnap = false;
    let sawArc = false;
    for (let t = 0; t < 80; t++) {
      waspWhip.step();
      if (waspWhip.sparks.some((sp) => sp.kind === 'snap_burst')) sawSnap = true;
      if (waspWhip.sparks.some((sp) => sp.kind === 'arc')) sawArc = true;
    }
    expect([sawSnap, sawArc]).toEqual([true, true]);
    const waspEscort = new PatternSim({ weaponId: 'wpn_seeker', level: 4, upgradeMask: 0b111_000_000 }).advance(90);
    expect(waspEscort.staticScreenActive).toBe(true);
    expect(waspEscort.orbiters()).toHaveLength(4);

    // Chakram Overhaul preview checks: SAWLANCE apex saw + grand glaive, SLINGSHOT catch chain + wall bounces, AEGIS vortex anchors + 4 relay blades.
    const chkSaw = new PatternSim({ weaponId: 'wpn_chakram', level: 4, upgradeMask: 0b000_000_111 });
    let sawGlaive = false;
    let sawSawSpark = false;
    for (let t = 0; t < 110; t++) {
      chkSaw.step();
      if (chkSaw.shots.some((s) => s.kind === 'chakram_glaive')) sawGlaive = true;
      if (chkSaw.sparks.some((sp) => sp.kind === 'saw_spark')) sawSawSpark = true;
    }
    expect([sawGlaive, sawSawSpark]).toEqual([true, true]);
    expect(overhaulPreviewSpec('wpn_chakram', 0b000_111_000).wallBounces).toEqual({ familyIndex: 1, count: 2 });
    const chkSling = new PatternSim({ weaponId: 'wpn_chakram', level: 6, upgradeMask: 0b000_111_000 }).advance(110);
    expect(chkSling.catchChainStacks).toBeGreaterThan(0);
    const chkAegis = new PatternSim({ weaponId: 'wpn_chakram', level: 4, upgradeMask: 0b111_000_000 }).advance(110);
    expect(chkAegis.anchors.some((a) => a.variant === 'vortex')).toBe(true);
    expect(chkAegis.orbiters()).toHaveLength(4);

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

    // Both Lv 5 and Lv 6 share period 90 -> exact same triangle-wave sweep progress at targetTick!
    const tier5 = WEAPONS.wpn_flamer.tiers[4]!;
    const tier6 = WEAPONS.wpn_flamer.tiers[5]!;
    const sideA5 = tier5.emitters.find((e) => e.sweepSide === 1 && (e.sweepPhaseTicks ?? 0) === 0)!;
    const sideA6 = tier6.emitters.find((e) => e.sweepSide === 1 && (e.sweepPhaseTicks ?? 0) === 0)!;
    const off5 = computeFlamerSweepOffsetAng(tier5, sideA5, sim5.flamerTick);
    const off6 = computeFlamerSweepOffsetAng(tier6, sideA6, sim6.flamerTick);
    // Same phase fraction and the same 6 -> 100 Ang arc at Lv 5 and Lv 6 (v0.9 c1), so the offsets match
    expect(Math.abs(off6 - off5)).toBeLessThanOrEqual(6);
  });

  it('Flamer continuous sweep phase carries seamlessly across Lv 3 → Lv 4 (v0.9 w50s: both period 90) at the outward peak', () => {
    const prewarm = 72;
    // Advance Lv 3 sim to exact tick 315 (105 volleys × 3t; 315 % 90 = 45 = 50% outward peak).
    const sim3 = new PatternSim({ weaponId: 'wpn_flamer', level: 3 }).advance(315);
    expect(sim3.flamerTick).toBe(315);

    const tier3 = WEAPONS.wpn_flamer.tiers[2]!;
    const tier4 = WEAPONS.wpn_flamer.tiers[3]!;
    const sideA3 = tier3.emitters.find((e) => e.sweepSide === 1 && (e.sweepPhaseTicks ?? 0) === 0)!;
    const sideA4 = tier4.emitters.find((e) => e.sweepSide === 1 && (e.sweepPhaseTicks ?? 0) === 0)!;
    expect(computeFlamerSweepOffsetAng(tier3, sideA3, sim3.flamerTick)).toBe(100); // Lv 3 peak outward (~35°)

    const initTick = flamerInitialTickForPrewarm(4, sim3.flamerTick, prewarm, 3);
    const sim4 = new PatternSim({ weaponId: 'wpn_flamer', level: 4, initialFlamerTick: initTick }).advance(prewarm);
    // Equal periods: no remap, the Lv 4 sweep resumes on the very tick Lv 3 left off.
    expect(sim4.flamerTick).toBe(315);
    // The remap helper still maps phase proportionally when periods differ (e.g. 120 → 150).
    expect(remapFlamerSweepTick(300, 120, 150)).toBe(75);

    const peakOff4 = computeFlamerSweepOffsetAng(tier4, sideA4, sim4.flamerTick);
    expect(peakOff4).toBe(100); // stays at outward peak, zero teleport back to 12 Ang (~4°)

    // Advancing continues smoothly inward from peak.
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
    expect(weaponLevelDelta('wpn_spread', 1, 2).text).toBe('LV1→2 · 5-WAY · +63%');
    expect(weaponLevelDelta('wpn_beam', 3, 4)).toMatchObject({ to: 4, isMax: false, pattern: '3-LANE' });
    expect(weaponLevelDelta('wpn_beam', 5, 6)).toMatchObject({ to: 6, isMax: true, pattern: '5-LANE' });
    expect(weaponPatternLabel('wpn_flame', 1)).toBe('3-SHELL');
    expect(weaponPatternLabel('wpn_flamer', 6)).toBe('6-STREAM');
    expect(weaponPatternLabel('wpn_seeker', 4)).toBe('6-POD');
    expect(weaponPatternLabel('wpn_chakram', 1)).toBe('1-DISC');
  });

  it('next-level hint, P icons remaining, and v0.6 COMBAT_CONTROLS bindings', () => {
    expect(nextLevelHint('wpn_spread', 1, 0)).toBe('NEXT: 5-WAY · 1 P');
    expect(nextLevelHint('wpn_beam', 6, 0)).toBeNull();
    expect(pIconsRemaining(6, 0)).toBe(0);
    expect(pIconsRemaining(2, 1)).toBe(1); // Lv 2 needs 2 P, 1 banked
    expect(pIconsRemaining(5, 9)).toBe(0); // never negative
    for (const id of WEAPON_IDS) expect(WEAPON_BLURB[id].length).toBeGreaterThan(0);

    // v0.7 COMBAT_CONTROLS bindings: PRECISION DODGE (LB / LT / RB) and the ACTIVE input (Y / VIEW / L3)
    const dodgeRow = COMBAT_CONTROLS.find((r) => r.action === COMBAT_CONTROL_LABELS.dodge);
    const activeRow = COMBAT_CONTROLS.find((r) => r.action === 'ACTIVE');
    expect(dodgeRow).toEqual({ action: 'PRECISION DODGE', keys: ['SHIFT'], pad: ['LB', 'LT', 'RB'] });
    expect(COMBAT_CONTROLS.find((r) => r.action === 'FOCUS')).toBeUndefined();
    expect(activeRow).toEqual({ action: 'ACTIVE', keys: ['V', 'E'], pad: ['Y', 'VIEW', 'L3'] });
    expect(COMBAT_CONTROLS.find((r) => r.action === 'AVIONICS')).toBeUndefined();
    expect(WEAPON_BLURB.wpn_seeker).toContain('trailing swivel wing-pods');
    expect(WEAPON_BLURB.wpn_seeker).toContain('NO BOMB BAY');
    expect(WEAPON_BLURB.wpn_chakram).toContain('boomerang discs');
  });

  it('Spread patternModel matches sim shotClass & hitboxRadiusFx (no visualWeight), and the Wasp NO BAY cell stays compact', () => {
    // 1. Spread patternModel: shotClass 1 = spear, 2 = chevron (never crescent), 3 = crescent; radius = exact hitboxRadiusFx / FX_SCALE.
    for (const lv of PREVIEW_LEVELS) {
      const sim = new PatternSim({ weaponId: 'wpn_spread', level: lv });
      sim.step();
      const tier = getWeaponTier(WEAPONS.wpn_spread, lv);
      let idx = 0;
      for (const em of tier.emitters) {
        const expectedRadius = em.hitboxRadiusFx / FX_SCALE;
        const expectedKind = em.shotClass === 1 ? 'spread_spear' : em.shotClass === 3 ? 'spread_crescent' : 'spread_chevron';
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

    // 2. CombatFrame narrow HUD bomb cell renders a compact 'NO BAY' badge (never 'NO BOMB BAY') when maxBombs === 0.
    const base = createHudFixture({ screen: 'combat' });
    const waspCombat = createHudFixture({
      screen: 'combat',
      pilots: [
        { ...base.pilots[0], weaponId: 'wpn_seeker', maxBombs: 0, bombs: 0, bombFragmentPercent: 0 },
        base.pilots[1],
      ],
    });
    const combatHtml = renderToStaticMarkup(createElement(CombatFrame, { snapshot: waspCombat, actions: createMockActions(), canvasMountRef: { current: null } }));
    expect(combatHtml).toContain('data-no-bomb-bay="true"');
    expect(combatHtml).toContain('NO BAY');
    expect(combatHtml).not.toContain('NO BOMB BAY');

    // 3. The Flight Deck Wasp card shows 'NO BAY' for its bomb bay and the hard-tradeoff chassis rule.
    const deckHtml = renderToStaticMarkup(createElement(WeaponSelectOverlay, { snapshot: createHudFixture(), actions: createMockActions() }));
    const waspCard = deckHtml.slice(deckHtml.indexOf('data-testid="plane-card-wpn_seeker"'));
    expect(waspCard).toContain('NO BAY');
    expect(waspCard).toContain('NO BOMB BAY');
    expect(waspCard).toContain(`${WEAPON_PLANES.wpn_seeker.startShieldCharges}/${WEAPON_PLANES.wpn_seeker.maxShieldCharges}`);
  });

  it('HUD level-up reducer flashes on a tier rise and clears on expiry / restart / swap', () => {
    let t = levelUpReducer(null, { weaponId: 'wpn_spread', level: 1, tick: 10, inCombat: true });
    expect(t.flash).toBeNull();
    t = levelUpReducer(t, { weaponId: 'wpn_spread', level: 2, tick: 20, inCombat: true });
    expect(t.flash?.delta.text).toBe('LV1→2 · 5-WAY · +63%');
    // Idempotent for the same snapshot (StrictMode double render).
    expect(levelUpReducer(t, { weaponId: 'wpn_spread', level: 2, tick: 20, inCombat: true })).toBe(t);
    expect(levelUpReducer(t, { weaponId: 'wpn_spread', level: 2, tick: 20 + LEVEL_UP_FLASH_TICKS - 1, inCombat: true }).flash).not.toBeNull();
    expect(levelUpReducer(t, { weaponId: 'wpn_spread', level: 2, tick: 20 + LEVEL_UP_FLASH_TICKS, inCombat: true }).flash).toBeNull();
    expect(levelUpReducer(t, { weaponId: 'wpn_spread', level: 2, tick: 0, inCombat: true }).flash).toBeNull();
    expect(levelUpReducer(t, { weaponId: 'wpn_beam', level: 2, tick: 21, inCombat: true }).flash).toBeNull();
    expect(levelUpReducer(t, { weaponId: 'wpn_spread', level: 2, tick: 21, inCombat: false }).flash).toBeNull();
  });
});

describe('build readouts (Overhaul pills & Module bays)', () => {
  it('derives family pills from the u16 upgradeMask with Roman ranks and capstones', () => {
    const empty = overhaulFamilyPills('wpn_spread', 0);
    expect(empty.map((p) => overhaulPillLabel(p))).toEqual(['BUCKSHOT —', 'SLIPSTREAM —', 'FLAK —']);
    expect(empty.every((p) => p.rank === 0 && !p.isCapstone)).toBe(true);
    // Refit v2 order (Focus / Flight / Role): bits 0..2 = BUCKSHOT I → III (capstone), bit 3 = SLIPSTREAM I.
    const pills = overhaulFamilyPills('wpn_spread', 0b1111);
    expect(pills.map((p) => overhaulPillLabel(p))).toEqual(['BUCKSHOT III', 'SLIPSTREAM I', 'FLAK —']);
    expect(pills[0]!.isCapstone).toBe(true);
    expect(pills[1]!.isCapstone).toBe(false);
    expect(pills.map((p) => p.familyIndex)).toEqual([0, 1, 2]);
    // Every plane exposes its own 3 family names.
    expect(overhaulFamilyPills('wpn_flamer', 1 << 6).map((p) => p.name)).toEqual(['DRAGON', 'HYDRA', 'NOVA']);
    expect(overhaulFamilyPills('wpn_seeker', 0).map((p) => p.name)).toEqual(['VECTOR', 'WHIP', 'ESCORT']);
    expect(overhaulFamilyPills('wpn_chakram', 0).map((p) => p.name)).toEqual(['SAWLANCE', 'SLINGSHOT', 'AEGIS']);
  });

  it('module bay label counts equipped modules against the 6-bay cap', () => {
    expect(moduleBayLabel([])).toBe('0/6');
    expect(moduleBayLabel(['sys_focus_knife_edge', 'sys_active_afterburner'])).toBe('2/6');
  });
});

describe('viz + settings helpers', () => {
  it('statSegments marks preview gains and losses', () => {
    expect(statSegments(2, null, 5)).toEqual(['on', 'on', 'off', 'off', 'off']);
    expect(statSegments(2, 4, 5)).toEqual(['on', 'on', 'gain', 'gain', 'off']);
    expect(statSegments(4, 2, 5)).toEqual(['on', 'on', 'loss', 'loss', 'off']);
    expect(statSegments(9, null, 5)).toEqual(['on', 'on', 'on', 'on', 'on']);
  });

  it('settings: 13 rows (including crt) with fireOpacity, audioAlerts, graphics/scaling cycles, bounded volume adjust, and confirm wrap', () => {
    const s = createHudFixture().settings;
    expect(SETTING_ROWS).toHaveLength(13);
    expect(SETTING_ROWS).toEqual(['sound', 'master', 'music', 'sfx', 'graphics', 'scaling', 'crt', 'hitbox', 'shake', 'flash', 'fireOpacity', 'audioAlerts', 'colorblind']);
    expect(activeSettingRows()).toEqual(SETTING_ROWS);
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

  it('CombatFrame publishes the live weapon-bound plane (callsign + pillar) per pilot', () => {
    const cases: readonly (readonly [keyof typeof WEAPON_PLANES, string, string])[] = [
      ['wpn_beam', 'PRISM LANCER', 'CAPACITOR / SNIPER'],
      ['wpn_flamer', 'FIRE SHARK', 'ORDNANCE / CLASSIC'],
      ['wpn_flame', 'IRON BASTION', 'ARMOR / BRAWLER'],
      ['wpn_chakram', 'COBALT GLAIVE', 'TEMPO / CATCHER'],
    ];
    for (const [weaponId, callsign, pillar] of cases) {
      const base = createHudFixture({ screen: 'combat' });
      const liveP1 = { ...base.pilots[0], weaponId };
      const html = renderToStaticMarkup(
        createElement(CombatFrame, {
          snapshot: createHudFixture({ screen: 'combat', pilots: [liveP1, base.pilots[1]] }),
          actions: createMockActions(),
          canvasMountRef: { current: null },
        }),
      );
      expect(html).toContain(`data-weapon="${weaponId}"`);
      expect(html).toContain(callsign);
      expect(html).toContain(pillar);
    }
    // A different plane never leaks the Fire Shark default into the panel.
    const base = createHudFixture({ screen: 'combat' });
    const html = renderToStaticMarkup(
      createElement(CombatFrame, {
        snapshot: createHudFixture({ screen: 'combat', pilots: [{ ...base.pilots[0], weaponId: 'wpn_seeker' }, base.pilots[1]] }),
        actions: createMockActions(),
        canvasMountRef: { current: null },
      }),
    );
    expect(html).not.toContain('MK-I FIRE SHARK');
  });

  it('S4 dual-core per-core data-armor cue, Boss Practice / Threat / Arcade Pure mode badges, and 2P sit-out copy', () => {
    const base = createHudFixture({ screen: 'combat', sectorId: 'sec_4_scorched_dune', sectorIndex: 3 });
    const s4Snap = createHudFixture({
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
    const s4Html = renderToStaticMarkup(createElement(CombatFrame, { snapshot: s4Snap, actions: createMockActions(), canvasMountRef: { current: null } }));
    expect(s4Html).toContain('data-testid="boss-core-hp"');
    expect(s4Html).toContain('data-testid="boss-core-hp-1"');
    expect(s4Html).toContain('aria-label="Boss core 1 HP (armored)"');
    expect(s4Html).toContain('aria-label="Boss core 2 HP (exposed)"');
    expect(s4Html).toContain('data-armor="active"');
    expect(s4Html).toContain('data-armor="broken"');
    expect(s4Html).toContain('tone-amber fs-boss-hp is-armored');
    expect(s4Html).toContain('tone-crimson fs-boss-hp is-exposed');
    expect(s4Html).toContain('data-testid="boss-armor"');
    expect(s4Html).toContain('1 ARMOR');
    expect(s4Html).toContain('2 OPEN');

    // Mode badges: Drop-In shows its Act, Arcade Pure shows its badge, a plain Threat-0 campaign shows neither.
    const coopBase = createHudFixture({
      screen: 'combat',
      mode: 'coop',
      sectorId: 'sec_6_sky_citadel',
      sectorIndex: 5,
      pilots: [base.pilots[0], { ...base.pilots[1], status: 'SittingOut' }],
    });
    const dropInHtml = renderToStaticMarkup(
      createElement(CombatFrame, { snapshot: { ...coopBase, sortieSelection: { kind: 'drop_in', act: 3 } }, actions: createMockActions(), canvasMountRef: { current: null } }),
    );
    expect(dropInHtml).toContain('data-testid="hud-mode-badge"');
    expect(dropInHtml).toContain('DROP-IN · ACT 3');
    expect(dropInHtml).toContain('SITTING OUT · REJOINS NEXT SECTOR');
    expect(dropInHtml).not.toContain('data-testid="hud-arcade-pure"');

    const pureHtml = renderToStaticMarkup(
      createElement(CombatFrame, { snapshot: { ...coopBase, sortieSelection: { kind: 'boss_practice', bossId: 'boss_s6_otakebi', phase: 2, weaponLevel: 4 }, arcadePure: true }, actions: createMockActions(), canvasMountRef: { current: null } }),
    );
    expect(pureHtml).toContain('PRACTICE · PH2');
    expect(pureHtml).toContain('data-testid="hud-arcade-pure"');
    expect(pureHtml).toContain('ARCADE PURE');
    expect(pureHtml).toContain('SITTING OUT · PRACTICE');

    const threatHtml = renderToStaticMarkup(
      createElement(CombatFrame, { snapshot: { ...coopBase, sortieSelection: { kind: 'campaign', threatRank: 3 } }, actions: createMockActions(), canvasMountRef: { current: null } }),
    );
    expect(threatHtml).toContain('THREAT 3');
    // v0.7 removed the Act Salvage multiplier: no act multiplier badge exists on any frame.
    for (const html of [s4Html, dropInHtml, pureHtml, threatHtml]) expect(html).not.toContain('hud-act-mult');
  });
});

describe('ShipSchematic (socket-less blueprint keyed by WeaponId)', () => {
  it('draws every plane inside the shared viewBox with a true-scale hitbox and its propulsion kind', () => {
    expect(SCHEMATIC_VIEWBOX).toBe('-92 -92 184 184');
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const plane = WEAPON_PLANES[weaponId];
      const hull = PLANE_HULLS[weaponId];
      const html = renderToStaticMarkup(createElement(ShipSchematic, { weaponId, testId: `bp-${weaponId}` }));
      expect(html).toContain(`viewBox="${SCHEMATIC_VIEWBOX}"`);
      expect(html).toContain(`data-plane="${hull.shortKey}"`);
      expect(html).toContain(`data-propulsion="${hull.propulsion.kind}"`);
      expect(html).toContain('data-part="hitbox"');
      expect(html).toContain(`r="${fxToSchematicUnits(plane.hitboxRadiusFx)}"`);
      // Hitbox is a true-scale disc: Q24.8 → 4 schematic units per logical px.
      expect(fxToSchematicUnits(plane.hitboxRadiusFx)).toBe((plane.hitboxRadiusFx * SCHEMATIC_UNITS_PER_LOGICAL_PX) / FX_SCALE);
      expect(html).not.toContain('<text'); // labels stay in HTML for the ≥ 11 px font floor
      expect(html).toContain(`hitbox ${(plane.hitboxRadiusFx / FX_SCALE).toFixed(2)} px`);
    }
    expect(fxToSchematicUnits(256)).toBe(4); // 1 logical px = 4 schematic units
    // Compact mode drops the grid / graze / pods but keeps hull + hitbox.
    const compact = renderToStaticMarkup(createElement(ShipSchematic, { weaponId: 'wpn_flamer', compact: true }));
    expect(compact).toContain('is-compact');
    expect(compact).not.toContain('data-part="graze"');
    expect(compact).toContain('data-part="hull"');
  });

  it('Flight Deck cards carry a true-scale mini silhouette per plane (distinct boxes for distinct hulls)', () => {
    const boxes = WEAPON_PLANE_ORDER.map((id) => {
      const m = planeMiniSilhouette(id);
      expect(m.w).toBeGreaterThan(0);
      expect(m.h).toBeGreaterThan(0);
      expect(m.spans.length).toBeGreaterThan(0);
      return `${m.w}x${m.h}`;
    });
    expect(new Set(boxes).size).toBe(WEAPON_PLANE_ORDER.length);
    // The widest plane (Torch Bulwark, 28 px) downsamples wider than the narrow Wasp (16 px).
    expect(planeMiniSilhouette('wpn_flame').w).toBeGreaterThan(planeMiniSilhouette('wpn_seeker').w);
  });
});

/* ------------------------------------------------------------------ */
/* Flight Deck (WeaponSelectOverlay)                                   */
/* ------------------------------------------------------------------ */

describe('Flight Deck — zones, 6 weapon-bound planes & solo launch', () => {
  it('keeps all six live TITLE_ZONES (top → mode → campaign → submode → deck → launch) with clean UP/DOWN hand-offs', () => {
    expect(Object.keys(TITLE_ZONES).sort()).toEqual(['campaign', 'deck', 'launch', 'mode', 'submode', 'top']);
    expect(TITLE_ZONES.top).toEqual({ down: 'mode' });
    expect(TITLE_ZONES.mode).toEqual({ up: 'top', down: 'campaign' });
    expect(TITLE_ZONES.campaign).toEqual({ up: 'mode', down: 'submode' });
    expect(TITLE_ZONES.submode).toEqual({ up: 'campaign', down: 'deck' });
    expect(TITLE_ZONES.deck).toEqual({ up: 'submode', down: 'launch' });
    expect(TITLE_ZONES.launch).toEqual({ up: 'deck' });
  });

  it('renders 6 weapon-bound plane cards (schematic + preview + hitbox/speed/shield/bombs + chassis rule + 6 Threat badges) and launches solo with weapons', () => {
    const actions = createMockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture(), actions }));

    expect(byId(c, 'flight-deck')).not.toBeNull();
    expect(byId(c, 'threat-badge-total').getAttribute('data-value')).toBe('0');
    expect(byId(c, 'threat-badge-total').textContent).toContain(`0/${THREAT_BADGE_TOTAL}`);
    expect(THREAT_BADGE_TOTAL).toBe(36);
    expect(WEAPON_PLANE_ORDER).toHaveLength(6);
    for (const id of WEAPON_PLANE_ORDER) {
      const plane = WEAPON_PLANES[id];
      const card = byId(c, `plane-card-${id}`);
      expect(card.getAttribute('data-weapon'), id).toBe(id);
      expect(card.querySelector('.fs-wcard-name')?.textContent, id).toBe(plane.callsign.toUpperCase());
      expect(card.querySelector('.fs-wcard-full')?.textContent, id).toContain(`${plane.code} · ${plane.pillarLabel.toUpperCase()}`);
      expect(q(c, `schematic-${id}`)?.getAttribute('data-plane'), id).toBe(PLANE_HULLS[id].shortKey);
      expect(q(c, `preview-${id}`), id).not.toBeNull();
      expect(byId(c, `plane-hitbox-${id}`).textContent, id).toBe(`${formatHitbox(plane.hitboxRadiusFx)}px`);
      expect(card.textContent, id).toContain(formatPlaneSpeed(plane.moveSpeedFx));
      expect(card.textContent, id).toContain(plane.maxBombs === 0 ? 'NO BAY' : `${plane.startBombs}/${plane.maxBombs}`);
      expect(card.textContent, id).toContain(`${plane.startShieldCharges}/${plane.maxShieldCharges}`);
      expect(byId(c, `chassis-rule-${id}`).getAttribute('data-rule'), id).toBe(plane.chassisRule);
      expect(byId(c, `chassis-rule-${id}`).textContent, id).toContain(plane.ruleTitle.toUpperCase());
      expect(byId(c, `threat-badges-${id}`).querySelectorAll('.fs-plane-threat-cell'), id).toHaveLength(6);
      expect(Number(byId(c, `weapon-${id}`).getAttribute('data-nav-index'))).toBe(WEAPON_PLANE_ORDER.indexOf(id));
    }
    // Pure formatting helpers used by the cards.
    expect(formatHitbox(384)).toBe('1.50');
    expect(formatPlaneSpeed(736)).toBe('2.88');

    // Deck cards are indices 0..5 and LAUNCH follows at 6; every nav index is contiguous with zero holes.
    const navIndices = [...c.querySelectorAll<HTMLElement>('[data-nav-index]')]
      .map((n) => Number(n.getAttribute('data-nav-index')))
      .sort((a, b) => a - b);
    expect(navIndices).toEqual(Array.from({ length: navIndices.length }, (_, i) => i));
    expect(Number(byId(c, 'launch-sortie').getAttribute('data-nav-index'))).toBe(6);
    expect(byId(c, 'launch-sortie').textContent).toContain('LAUNCH CYAN SHRIKE'); // profile.lastP1Weapon default

    // Launching the Fire Shark card deploys with `weapons: ['wpn_flamer', null]` (the weapon IS the plane).
    click(c, 'weapon-wpn_flamer');
    expect(actions.startSortie).toHaveBeenCalledTimes(1);
    expect(actions.startSortie).toHaveBeenCalledWith({
      weapons: ['wpn_flamer', null],
      mode: 'solo',
      campaignMode: 'core',
      runKind: 'campaign',
      arcadePure: false,
      threatRank: 0,
      doctrineKits: [null, null],
      useLastBuild: false,
    });
    // Zero retired Flight Deck affordances.
    for (const gone of ['open-hangar', 'hangar-bar', 'title-salvage', 'preview-mode-auto', 'classic-rom-file-input', 'flight-deck-purist-badge']) {
      expect(q(c, gone), gone).toBeNull();
    }
  });

  it('campaign pills are always unlocked: Enter on CLASSIC · 10 STAGES switches the campaign without launching, and back', () => {
    const actions = createMockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture(), actions }));
    const corePill = byId(c, 'campaign-mode-core');
    const classicPill = byId(c, 'campaign-mode-classic');
    expect(corePill.classList.contains('is-locked')).toBe(false);
    expect(classicPill.classList.contains('is-locked')).toBe(false);
    expect(corePill.getAttribute('data-nav-zone')).toBe('campaign');
    expect(classicPill.getAttribute('data-nav-zone')).toBe('campaign');
    expect(Number(classicPill.getAttribute('data-nav-index'))).toBe(Number(corePill.getAttribute('data-nav-index')) + 1);
    for (const gone of ['classic-rom-import-btn', 'classic-rom-remove-btn', 'classic-rom-error', 'classic-rom-ext-hint', 'classic-campaign-badge']) {
      expect(q(c, gone), gone).toBeNull();
    }

    act(() => classicPill.focus());
    tap('Enter');
    expect(actions.setCampaignMode).toHaveBeenCalledWith('classic');
    expect(actions.startSortie).not.toHaveBeenCalled();

    act(() => root!.render(createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ campaignMode: 'classic' }), actions })));
    expect(byId(c, 'campaign-mode-classic').getAttribute('aria-pressed')).toBe('true');
    act(() => byId(c, 'campaign-mode-core').focus());
    tap('Enter');
    expect(actions.setCampaignMode).toHaveBeenLastCalledWith('core');
    expect(actions.startSortie).not.toHaveBeenCalled();
  });

  it('zones walk D-pad style: deck ↔ submode ↔ campaign ↔ mode ↔ top, and deck ↓ enters the launch strip', () => {
    const actions = createMockActions();
    mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture(), actions }));
    const rect = (x: number, y: number, w = 100, h = 28) => ({ x, y, w, h });
    const RECTS: Record<string, ReturnType<typeof rect>> = {
      'open-options': rect(900, 20),
      'open-controls': rect(1020, 20),
      'mode-toggle': rect(200, 90),
      'sortie-type-campaign': rect(360, 90),
      'sortie-type-drop_in': rect(480, 90),
      'sortie-type-boss_practice': rect(600, 90),
      'campaign-mode-core': rect(200, 130),
      'campaign-mode-classic': rect(380, 130),
      'arcade-pure-toggle': rect(200, 170, 120),
      'threat-rank-0': rect(340, 170, 40),
      'threat-rank-1': rect(390, 170, 40),
      'threat-rank-2': rect(440, 170, 40),
      'threat-rank-3': rect(490, 170, 40),
      'threat-rank-4': rect(540, 170, 40),
      'threat-rank-5': rect(590, 170, 40),
      'plane-card-wpn_seeker': rect(120, 320),
      'plane-card-wpn_beam': rect(340, 320),
      'plane-card-wpn_spread': rect(560, 320),
      'plane-card-wpn_flamer': rect(780, 320),
      'plane-card-wpn_flame': rect(1000, 320),
      'plane-card-wpn_chakram': rect(1160, 320),
      'launch-sortie': rect(640, 440),
    };
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const key = this.getAttribute('data-testid') ?? '';
      const r = RECTS[key] ?? RECTS[this.closest('[data-testid^="plane-card-"]')?.getAttribute('data-testid') ?? ''] ?? rect(-4000, -4000, 1, 1);
      return { x: r.x, y: r.y, left: r.x, top: r.y, width: r.w, height: r.h, right: r.x + r.w, bottom: r.y + r.h, toJSON: () => r } as DOMRect;
    });
    const zone = (): string | null => document.activeElement?.getAttribute('data-nav-zone') ?? null;
    try {
      // Initial focus: the profile's P1 plane card (Cyan Shrike) in the deck.
      expect(zone()).toBe('deck');
      expect(document.activeElement?.getAttribute('data-testid')).toBe('weapon-wpn_spread');
      tap('ArrowLeft');
      expect(document.activeElement?.getAttribute('data-testid')).toBe('weapon-wpn_beam');
      tap('ArrowUp');
      expect(zone()).toBe('submode');
      tap('ArrowUp');
      expect(zone()).toBe('campaign');
      tap('ArrowUp');
      expect(zone()).toBe('mode');
      tap('ArrowUp');
      expect(zone()).toBe('top');
      expect(document.activeElement?.getAttribute('data-testid')).toBe('open-options');
      tap('ArrowDown');
      expect(zone()).toBe('mode');
      tap('ArrowDown');
      expect(zone()).toBe('campaign');
      tap('ArrowDown');
      expect(zone()).toBe('submode');
      tap('ArrowDown');
      expect(zone()).toBe('deck');
      expect(document.activeElement?.getAttribute('data-testid')).toBe('weapon-wpn_beam'); // remembered
      tap('ArrowDown');
      expect(zone()).toBe('launch');
      expect(document.activeElement?.getAttribute('data-testid')).toBe('launch-sortie');
      tap('ArrowUp');
      expect(zone()).toBe('deck');
    } finally {
      rectSpy.mockRestore();
    }
  });

  it('Threat 1–5 is gated behind a Sector 10 clear; Arcade Pure toggles through the action and hides nothing else', () => {
    const actions = createMockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture(), actions }));
    for (let rank = 1; rank <= 5; rank++) {
      const pill = byId(c, `threat-rank-${rank}`);
      expect(pill.getAttribute('aria-disabled'), `T${rank}`).toBe('true');
      expect(pill.classList.contains('is-locked'), `T${rank}`).toBe(true);
    }
    expect(byId(c, 'threat-rank-info').textContent).toContain('CLEAR SECTOR 10 TO UNLOCK THREAT 1–5');
    expect(byId(c, 'arcade-pure-toggle').textContent).toContain('ARCADE PURE OFF');
    click(c, 'arcade-pure-toggle');
    expect(actions.setArcadePureDefault).toHaveBeenCalledWith(true);

    // With S6 cleared every rank is selectable and Threat 3 launches with `threatRank: 3`.
    act(() => root!.render(createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ profileV4: unlockedProfile() }), actions })));
    for (let rank = 1; rank <= 5; rank++) expect(byId(c, `threat-rank-${rank}`).getAttribute('aria-disabled'), `T${rank}`).toBeNull();
    click(c, 'threat-rank-3');
    expect(byId(c, 'threat-rank-3').getAttribute('aria-pressed')).toBe('true');
    expect(byId(c, 'threat-rank-info').textContent).toContain('REVENGE BULLETS');
    click(c, 'weapon-wpn_beam');
    expect(actions.startSortie).toHaveBeenLastCalledWith(
      expect.objectContaining({ weapons: ['wpn_beam', null], runKind: 'campaign', threatRank: 3 }),
    );
  });

  it('Drop-In: Acts gated by boss clears, Doctrine Kits per plane, and launch carries the kit + start sector', () => {
    const actions = createMockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture(), actions }));
    click(c, 'sortie-type-drop_in');
    expect(c.querySelector('[data-testid="sortie-sub-drop_in"]')).not.toBeNull();
    expect(c.querySelector('[data-testid="doctrine-kits"]')).not.toBeNull(); // kits are relevant outside Campaign
    // Fresh save: Act I open, Act II / III locked (launch blocked with the exact reason).
    expect(byId(c, 'dropin-act-1').classList.contains('is-locked')).toBe(false);
    expect(byId(c, 'dropin-act-2').classList.contains('is-locked')).toBe(true);
    click(c, 'dropin-act-2');
    expect(byId(c, 'sortie-lock-reason').textContent).toContain('ACT II LOCKED · CLEAR S-2 DREADNOUGHT');
    expect(byId(c, 'launch-sortie').getAttribute('aria-disabled')).toBe('true');
    click(c, 'weapon-wpn_spread');
    expect(actions.startSortie).not.toHaveBeenCalled();

    // Three kits for the focused plane; the second one is selected and forwarded on launch.
    const kits = kitsForPlane('wpn_spread');
    expect(kits).toHaveLength(3);
    expect(kits).toEqual(['kit_spread_buckshot', 'kit_spread_slipstream', 'kit_spread_flak']);
    expect(byId(c, 'doctrine-kits').getAttribute('data-weapon')).toBe('wpn_spread');
    for (let i = 0; i < 3; i++) expect(byId(c, `doctrine-kit-${i}`).textContent).toBe(DOCTRINE_KITS[kits[i]!].name.toUpperCase());
    expect(byId(c, 'doctrine-kit-0').getAttribute('aria-pressed')).toBe('true');
    click(c, 'doctrine-kit-1');
    expect(byId(c, 'doctrine-kit-1').getAttribute('aria-pressed')).toBe('true');
    click(c, 'dropin-act-1');
    click(c, 'weapon-wpn_spread');
    expect(actions.startSortie).toHaveBeenLastCalledWith({
      weapons: ['wpn_spread', null],
      mode: 'solo',
      campaignMode: 'core',
      runKind: 'drop_in',
      arcadePure: false,
      threatRank: 0,
      doctrineKits: ['kit_spread_slipstream', null],
      useLastBuild: false,
      startSectorId: 'sec_1_emerald_foothills',
    });

    // With S2 + S4 cleared, Act III is selectable and launches from Sector 5.
    act(() => root!.render(createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ profileV4: unlockedProfile() }), actions })));
    click(c, 'sortie-type-drop_in');
    click(c, 'dropin-act-3');
    expect(q(c, 'sortie-lock-reason')).toBeNull();
    click(c, 'weapon-wpn_spread');
    expect(actions.startSortie).toHaveBeenLastCalledWith(expect.objectContaining({ runKind: 'drop_in', startSectorId: 'sec_5_frostbound_perimeter' }));

    // Pure kit helpers: every plane owns exactly 3 kits; cycling from nothing steps to the 2nd kit and wraps.
    for (const id of WEAPON_PLANE_ORDER) {
      const own = kitsForPlane(id);
      expect(own).toHaveLength(3);
      expect(own.every((k) => DOCTRINE_KITS[k].weaponId === id)).toBe(true);
      expect(cycleKit(id, undefined, 1)).toBe(own[1]);
      expect(cycleKit(id, undefined, -1)).toBe(own[2]);
      expect(cycleKit(id, own[2], 1)).toBe(own[0]);
      expect(cycleKit(id, own[0], -1)).toBe(own[2]);
      expect(cycleKit(id, own[0], 1)).toBe(own[1]);
    }
    expect(DOCTRINE_KIT_ORDER).toHaveLength(18);
  });

  it('Boss Practice: locked until a boss is reached, then boss ◂▸ / phase ◂▸ steppers, MY LAST BUILD and kit-aware launch', () => {
    const actions = createMockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture(), actions }));
    click(c, 'sortie-type-boss_practice');
    expect(byId(c, 'sortie-type-boss_practice').classList.contains('is-locked')).toBe(true);
    expect(byId(c, 'sortie-lock-reason').textContent).toContain('BOSS PRACTICE LOCKED · REACH ANY BOSS');
    expect(q(c, 'practice-boss')).toBeNull();
    click(c, 'weapon-wpn_spread');
    expect(actions.startSortie).not.toHaveBeenCalled();

    act(() =>
      root!.render(
        createElement(WeaponSelectOverlay, {
          snapshot: createHudFixture({ profileV4: unlockedProfile({ reached: ['boss_s1_colossus', 'boss_s4_twin_leviathan'], cleared: [] }) }),
          actions,
        }),
      ),
    );
    click(c, 'sortie-type-boss_practice');
    expect(q(c, 'sortie-lock-reason')).toBeNull();
    const boss = byId(c, 'practice-boss');
    expect(bob(boss)).toBe('boss_s1_colossus');
    expect(boss.textContent).toContain('S-1 COLOSSUS');
    expect(byId(c, 'practice-phase').textContent).toContain('PH 1');
    // ◂▸ cycling: phase 1 → 2 → 3 → 1; boss S1 → S4 → S1.
    click(c, 'practice-phase');
    click(c, 'practice-phase');
    expect(byId(c, 'practice-phase').textContent).toContain('PH 3');
    click(c, 'practice-phase');
    expect(byId(c, 'practice-phase').textContent).toContain('PH 1');
    click(c, 'practice-boss');
    expect(bob(boss)).toBe('boss_s4_twin_leviathan');
    // MY LAST BUILD: OFF (no snapshot for the plane yet) → ON.
    const last = byId(c, 'practice-last-build');
    expect(last.textContent).toContain('MY LAST BUILD OFF');
    expect(last.textContent).not.toContain('NONE');
    click(c, 'practice-last-build');
    expect(last.getAttribute('aria-checked')).toBe('true');
    expect(last.textContent).toContain('MY LAST BUILD ON · NONE');
    click(c, 'practice-phase');
    click(c, 'doctrine-kit-2');
    click(c, 'weapon-wpn_spread');
    expect(actions.startSortie).toHaveBeenLastCalledWith({
      weapons: ['wpn_spread', null],
      mode: 'solo',
      campaignMode: 'core',
      runKind: 'boss_practice',
      arcadePure: false,
      threatRank: 0,
      doctrineKits: ['kit_spread_flak', null],
      useLastBuild: true,
      practiceBossId: 'boss_s4_twin_leviathan',
      practicePhase: 2,
    });

    // Arcade Pure hides kits and MY LAST BUILD and forces `useLastBuild: false`.
    act(() =>
      root!.render(
        createElement(WeaponSelectOverlay, {
          snapshot: createHudFixture({ profileV4: { ...unlockedProfile({ reached: ['boss_s1_colossus'], cleared: [] }), arcadePureDefault: true } }),
          actions,
        }),
      ),
    );
    click(c, 'sortie-type-boss_practice');
    expect(q(c, 'doctrine-kits')).toBeNull();
    expect(q(c, 'practice-last-build')).toBeNull();
    click(c, 'weapon-wpn_spread');
    expect(actions.startSortie).toHaveBeenLastCalledWith(
      expect.objectContaining({ runKind: 'boss_practice', arcadePure: true, doctrineKits: [null, null], useLastBuild: false, practiceBossId: 'boss_s1_colossus' }),
    );
  });

  it('checkpoint row: RESUME / DISCARD live in the launch zone with contiguous indices and the real stage name', () => {
    const actions = createMockActions();
    const snap = createHudFixture({
      campaignMode: 'classic',
      hasCheckpoint: true,
      runCheckpoint: {
        runId: 'run_cp_classic5',
        nextSectorId: 'classic_s5',
        sectorName: 'JUNGLE RIVERFRONT',
        sectorIndex: 4,
        campaignMode: 'classic',
        mode: 'solo',
        weapons: ['wpn_beam', null],
        threatRank: 0,
        arcadePure: false,
        savedAtIso: '2026-12-08T00:00:00.000Z',
      },
    });
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: snap, actions }));
    expect(byId(c, 'checkpoint-row').textContent).toContain('CHECKPOINT · JUNGLE RIVERFRONT');
    expect(byId(c, 'resume-checkpoint').textContent).toContain('RESUME');
    expect(Number(byId(c, 'resume-checkpoint').getAttribute('data-nav-index'))).toBe(7);
    expect(Number(byId(c, 'discard-checkpoint').getAttribute('data-nav-index'))).toBe(8);
    expect(byId(c, 'resume-checkpoint').getAttribute('data-nav-zone')).toBe('launch');
    const navIndices = [...c.querySelectorAll<HTMLElement>('[data-nav-index]')]
      .map((n) => Number(n.getAttribute('data-nav-index')))
      .sort((a, b) => a - b);
    expect(navIndices).toEqual(Array.from({ length: navIndices.length }, (_, i) => i));
    // Initial focus lands on RESUME.
    expect(document.activeElement?.getAttribute('data-testid')).toBe('resume-checkpoint');
    click(c, 'discard-checkpoint');
    expect(actions.discardCheckpoint).toHaveBeenCalledTimes(1);
    click(c, 'resume-checkpoint');
    expect(actions.resumeCheckpoint).toHaveBeenCalledTimes(1);
    // Discarding re-homes focus onto the launch strip (never BODY) with zero index holes; UP re-enters the deck.
    act(() => root!.render(createElement(WeaponSelectOverlay, { snapshot: { ...snap, hasCheckpoint: false, runCheckpoint: null }, actions })));
    expect(document.activeElement?.tagName).not.toBe('BODY');
    expect(document.activeElement?.getAttribute('data-testid')).toBe('launch-sortie');
    const after = [...c.querySelectorAll<HTMLElement>('[data-nav-index]')]
      .map((n) => Number(n.getAttribute('data-nav-index')))
      .sort((a, b) => a - b);
    expect(after).toEqual(Array.from({ length: after.length }, (_, i) => i));
    expect(q(c, 'discard-checkpoint')).toBeNull();
    expect(q(c, 'resume-checkpoint')).toBeNull();
  });

  it('upgrade notice is dismissable from the top zone and shifts the strip indices contiguously', () => {
    const actions = createMockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ upgradeNotice: 'Legacy checkpoint retired.' }), actions }));
    expect(byId(c, 'upgrade-notice').textContent).toContain('Legacy checkpoint retired.');
    expect(byId(c, 'dismiss-upgrade-notice').getAttribute('data-nav-zone')).toBe('top');
    const navIndices = [...c.querySelectorAll<HTMLElement>('[data-nav-index]')]
      .map((n) => Number(n.getAttribute('data-nav-index')))
      .sort((a, b) => a - b);
    expect(navIndices).toEqual(Array.from({ length: navIndices.length }, (_, i) => i));
    click(c, 'dismiss-upgrade-notice');
    expect(actions.dismissUpgradeNotice).toHaveBeenCalledTimes(1);
  });
});

function bob(el: HTMLElement): string {
  return el.querySelector('[data-boss]')?.getAttribute('data-boss') ?? '';
}

/** A profile with every Core boss cleared (Threat unlocked, Drop-In Acts II/III open). */
function unlockedProfile(opts: { readonly reached?: readonly BossId[]; readonly cleared?: readonly BossId[] } = {}): ProfileSaveV4 {
  const base = createHudFixture().profileV4;
  const cleared = opts.cleared ?? [
    'boss_s1_colossus',
    'boss_s2_dreadnought',
    'boss_s3_rail_fortress',
    'boss_s4_twin_leviathan',
    'boss_s5_cryo_carrier',
    'boss_s6_otakebi',
    'boss_s7_magma_behemoth',
    'boss_s8_storm_kraken',
    'boss_s9_aegis_monolith',
    'boss_s10_crimson_sovereign',
  ];
  return { ...base, clearedBossIds: [...cleared], reachedBossIds: [...(opts.reached ?? cleared), ...cleared] };
}

describe('Flight Deck — hybrid 2P nav (P1 strip ↔ deck, P2 deck, READY lock, SWAP inputs)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('blocked 2P (missing P2 source) keeps the per-pilot READY cards live but disables LAUNCH with NEED 2P INPUT', () => {
    const actions = createMockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ mode: 'coop', coopInputStatus: MISSING_P2 }), actions }));
    expect(q(c, 'coop-warning')).not.toBeNull();
    // Cards stay interactive in 2P (each pilot can still READY); only LAUNCH is blocked.
    for (const id of WEAPON_PLANE_ORDER) expect(byId(c, `weapon-${id}`).getAttribute('aria-disabled'), id).toBeNull();
    expect(byId(c, 'launch-sortie').getAttribute('aria-disabled')).toBe('true');
    expect(byId(c, 'launch-sortie').textContent).toContain('NEED 2P INPUT');
    click(c, 'weapon-wpn_beam');
    expect(byId(c, 'plane-card-wpn_beam').classList.contains('is-p1-locked')).toBe(true);
    expect(actions.startSortie).not.toHaveBeenCalled();
    click(c, 'launch-sortie');
    expect(actions.startSortie).not.toHaveBeenCalled();
  });

  it('valid 2P: P1 READY via the strip cursor, P2 READY via her own pad, then LAUNCH 2P carries both planes', async () => {
    const { pads, frames } = installFakeRafAndPads();
    pads[0] = createFakePad(0, []);
    // jsdom has no layout: lay the 5 cards out in one row so the spatial resolver can move P1.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const idx = WEAPON_PLANE_ORDER.findIndex((id) => this.getAttribute('data-testid') === `plane-card-${id}`);
      const r = idx >= 0 ? { x: idx * 220, y: 100, w: 200, h: 300 } : { x: 0, y: 0, w: 0, h: 0 };
      return { x: r.x, y: r.y, left: r.x, top: r.y, width: r.w, height: r.h, right: r.x + r.w, bottom: r.y + r.h, toJSON: () => r } as DOMRect;
    });
    const actions = createMockActions();
    const c = mount(
      createElement(WeaponSelectOverlay, {
        snapshot: createHudFixture({
          mode: 'coop',
          coopInputStatus: VALID_KB_PAD,
          profileV4: { ...createHudFixture().profileV4, lastP1Weapon: 'wpn_spread', lastP2Weapon: 'wpn_flamer' },
        }),
        actions,
      }),
    );
    await frames(2);
    expect(byId(c, 'coop-ready-badge').textContent).toContain('2P · KEYBOARD + GAMEPAD:0');
    const p1InDeck = (): string | null => c.querySelector('[data-p1-in-deck]')?.getAttribute('data-p1-in-deck') ?? null;
    // P1 starts in the deck (dual cursor owns keyboard + pad); the single strip cursor is disabled.
    expect(p1InDeck()).toBe('true');
    expect(document.activeElement?.getAttribute('data-testid')).not.toBe('launch-sortie');
    expect(document.activeElement?.classList.contains('fs-deck')).toBe(true);
    expect(byId(c, 'plane-card-wpn_spread').classList.contains('has-p1')).toBe(true);
    expect(byId(c, 'plane-card-wpn_flamer').classList.contains('has-p2')).toBe(true);
    expect(byId(c, 'launch-sortie').getAttribute('aria-disabled')).toBe('true');
    expect(byId(c, 'launch-sortie').textContent).toContain('WAITING · P1 P2 READY');
    expect(q(c, 'swap-coop-inputs')).not.toBeNull();
    expect(byId(c, 'p1-ready').textContent).toContain('P1 READY');

    // P1 (keyboard) moves left onto Prism Lancer and confirms READY.
    tap('ArrowLeft');
    await frames(1);
    expect(byId(c, 'plane-card-wpn_beam').classList.contains('has-p1')).toBe(true);
    tap('Enter');
    await frames(1);
    expect(byId(c, 'plane-card-wpn_beam').classList.contains('is-p1-locked')).toBe(true);
    expect(byId(c, 'p1-ready').textContent).toContain('P1 UNREADY');
    expect(byId(c, 'launch-sortie').getAttribute('aria-disabled')).toBe('true'); // P2 still choosing

    // P2's pad (gamepad:0) A press → READY; a locked P1 ignores further left/right navigation.
    pads[0] = createFakePad(0, [0]);
    await frames(2);
    pads[0] = createFakePad(0, []);
    await frames(1);
    expect(byId(c, 'plane-card-wpn_flamer').classList.contains('is-p2-locked')).toBe(true);
    expect(byId(c, 'launch-sortie').getAttribute('aria-disabled')).toBeNull();
    expect(byId(c, 'launch-sortie').textContent).toContain('LAUNCH 2P');
    tap('ArrowLeft');
    await frames(1);
    expect(byId(c, 'plane-card-wpn_beam').classList.contains('has-p1')).toBe(true); // never detached
    expect(byId(c, 'plane-card-wpn_beam').classList.contains('is-p1-locked')).toBe(true);

    // P1 pushes DOWN off the deck → hand-off to the launch strip (both READY → LAUNCH 2P takes focus).
    tap('ArrowDown');
    await frames(1);
    expect(p1InDeck()).toBe('false');
    expect(document.activeElement?.getAttribute('data-testid')).toBe('launch-sortie');
    // UP from the launch strip hands P1 back into the deck (its lock and choice intact).
    tap('ArrowUp');
    await frames(1);
    expect(p1InDeck()).toBe('true');
    expect(byId(c, 'plane-card-wpn_beam').classList.contains('is-p1-locked')).toBe(true);

    // LAUNCH: both planes, coop mode, SWAP P1/P2 INPUTS routes through the action.
    click(c, 'launch-sortie');
    expect(actions.startSortie).toHaveBeenCalledWith({ weapons: ['wpn_beam', 'wpn_flamer'], mode: 'coop', campaignMode: 'core', runKind: 'campaign', arcadePure: false, threatRank: 0, doctrineKits: [null, null], useLastBuild: false });
    click(c, 'swap-coop-inputs');
    expect(actions.swapCoopInputSources).toHaveBeenCalledTimes(1);
    click(c, 'mode-toggle');
    expect(actions.setCoopMode).toHaveBeenCalledWith(false);
  });
});

describe('Classic HUD/Pause safety & preview modes', () => {
  it('mounts real CombatFrame AND PauseOverlay with a Classic HudSnapshot without crashing (stage name, no Act multiplier)', () => {
    const actions = createMockActions();
    const classicSnap = createHudFixture({
      screen: 'combat',
      paused: true,
      campaignMode: 'classic',
      sectorId: 'classic_s1',
      sectorIndex: 0,
      sectorName: 'EMERALD HARBOR',
      sectorActIndex: 1,
      profileV4: { ...createHudFixture().profileV4, settings: { ...createHudFixture().settings, masterVolume: 0.5, muted: false } },
    });
    const el = mount(
      createElement(
        CombatFrame,
        { snapshot: classicSnap, actions, canvasMountRef: { current: null } },
        createElement(PauseOverlay, { snapshot: classicSnap, actions }),
      ),
    );

    // CombatFrame wing ScoreBlock renders EMERALD HARBOR; with no boss and no banner nothing is overlaid on the
    // playfield (v0.8: zero vertical chrome, sector title lives in the wing).
    expect(el.querySelector('.fs-sector-name')?.textContent).toBe('EMERALD HARBOR');
    expect(el.querySelector('.fs-wing-left')?.textContent).toContain('EMERALD HARBOR');
    expect(el.querySelector('.fs-boss-strip')).toBeNull();
    expect(el.querySelector('.fs-stage')?.textContent).not.toContain('EMERALD HARBOR');
    expect(el.querySelector('[data-testid="hud-act-mult"]')).toBeNull(); // v0.7: no Act Salvage multiplier
    expect(el.querySelector('[data-testid="hud-mode-badge"]')).toBeNull(); // plain Classic campaign: no mode badge
    const pauseSummary = el.querySelector('[data-testid="pause-summary"]');
    expect(pauseSummary?.textContent).toContain('EMERALD HARBOR');

    // Defensive fallback when optional Classic metadata fields are omitted: CombatFrame falls back to the raw id.
    const minimalClassic = createHudFixture({ screen: 'combat', paused: true, sectorId: 'classic_s9', sectorIndex: 8, sectorName: '' });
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
    const minimalPause = el.querySelector('[data-testid="pause-summary"]');
    expect(minimalPause?.textContent).toContain('SECTOR');
    expect(minimalPause?.textContent).toContain('09');
    expect(el.querySelector('[data-testid="hud-act-mult"]')).toBeNull();
  });

  it('v0.8 D11: boss bar and every former boss-strip banner state render inside the playfield frame, never above it', () => {
    const actions = createMockActions();
    const base = createHudFixture({ screen: 'combat' });
    const inField = (el: HTMLElement, testId: string): boolean => {
      const node = el.querySelector(`[data-testid="${testId}"]`);
      const frame = node?.closest('.fs-playfield-frame');
      return frame !== null && frame !== undefined && frame.querySelector('[data-testid="playfield-mount"]') !== null;
    };
    const el = mount(
      createElement(CombatFrame, {
        snapshot: createHudFixture({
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
            snapshot: createHudFixture({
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

  it('reducedFlash switches every Flight Deck preview into static rendering (no rAF strobes)', () => {
    expect(shouldRenderStaticPreview(true, false)).toBe(true);
    expect(shouldRenderStaticPreview(false, false)).toBe(false);
    expect(shouldRenderStaticPreview(false, true)).toBe(true);
    const base = createHudFixture();
    const rfSnap = createHudFixture({ profileV4: { ...base.profileV4, settings: { ...base.settings, reducedFlash: true } } });
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: rfSnap, actions: createMockActions() }));
    for (const id of WEAPON_PLANE_ORDER) expect(q(c, `preview-${id}`)?.getAttribute('data-static'), id).toBe('true');
    expect(c.querySelector('[data-testid="flight-deck"]')?.closest('[data-reduced-flash]')?.getAttribute('data-reduced-flash')).toBe('on');
  });

  it('every plane preview renders a canvas with reach metadata for its live level and a LV readout', () => {
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture(), actions: createMockActions() }));
    for (const id of WEAPON_PLANE_ORDER) {
      const preview = q(c, `preview-${id}`)!;
      expect(preview.querySelector('canvas')).not.toBeNull();
      const level = Number(preview.getAttribute('data-level')) as 1 | 2 | 3 | 4 | 5 | 6;
      expect(PREVIEW_LEVELS).toContain(level);
      expect(preview.getAttribute('data-reach'), id).toBe(String(weaponReach(id, level).pct));
      expect(preview.querySelector('.fs-spp-lv')?.textContent, id).toMatch(new RegExp(`^LV ${level}`));
      expect(preview.querySelector('canvas')?.getAttribute('aria-label')).toContain(WEAPON_PLANES[id].displayName);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Core V2 — multi-form boss pips (BossStrip row 1) & Refit Bay trophy strip */
/* ------------------------------------------------------------------ */

describe('Core V2 boss form pips & Refit Bay trophy strip (Council 1 P1)', () => {
  const liveBoss = createHudFixture({
    screen: 'combat',
    boss: { ...createHudFixture().boss, active: true, bossId: 'boss_s1_colossus', coreHpSub: 600, coreMaxHpSub: 1000 },
  });
  const mountBoss = (formIndex: number, formCount: number): HTMLDivElement => {
    if (root) {
      act(() => root!.unmount());
      host?.remove();
    }
    return mount(
      createElement(CombatFrame, {
        snapshot: { ...liveBoss, boss: { ...liveBoss.boss, formIndex, formCount } },
        actions: createMockActions(),
        canvasMountRef: { current: null },
      }),
    );
  };

  it('renders compact form pips inside the boss bar beside `PH n` only for multi-form bosses', () => {
    const c = mountBoss(1, 3);
    const bar = byId(c, 'boss-bar');
    const pips = bar.querySelector<HTMLElement>('[data-testid="boss-form-pips"]');
    expect(pips).not.toBeNull();
    expect(pips?.getAttribute('data-form-index')).toBe('1');
    expect(pips?.getAttribute('data-form-count')).toBe('3');
    expect(pips?.getAttribute('aria-label')).toBe('Form 2 of 3');
    // Row 1, right after `PH n` and before the core HP gauge: zero added rows (D-045).
    expect(pips?.closest('.fs-boss-row')).toBe(byId(c, 'boss-core-hp').closest('.fs-boss-row'));
    expect(pips?.previousElementSibling?.textContent).toBe('PH 1');
    expect([...pips!.querySelectorAll('i')].map((el) => el.className)).toEqual(['is-done', 'is-active', 'is-next']);
    expect(bar.querySelectorAll('.fs-boss-form-pips')).toHaveLength(1);

    for (const [formIndex, formCount] of [
      [0, 1],
      [0, 0],
      [3, 1],
    ] as const) {
      const single = mountBoss(formIndex, formCount);
      expect(single.querySelector('[data-testid="boss-form-pips"]'), `${formIndex}/${formCount}`).toBeNull();
      expect(single.querySelector('.fs-boss-form-pips')).toBeNull();
      expect(byId(single, 'boss-core-hp')).not.toBeNull();
    }
  });

  it('styles the pips inside the 8 px row height (active amber) and disables their glow under reducedFlash', () => {
    const css = readFileSync(resolve(__dirname, '../../src/ui/styles/arcade.css'), 'utf8');
    expect(css).toMatch(/\.fs-boss-form-pips \{ display: inline-flex; flex: none; align-items: center; gap: 3px; height: 8px; \}/);
    expect(css).toMatch(/\.fs-boss-form-pips i\.is-active \{ background: var\(--amber\); animation: fs-form-pip-glow/);
    expect(css).toMatch(/\[data-reduced-flash='on'\] \.fs-boss-form-pips i\.is-active,/);
    // Zero extra height on the strip itself: the pips rule never touches `.fs-boss-strip` geometry.
    expect(css).not.toMatch(/\.fs-boss-strip[^{]*\{[^}]*fs-boss-form-pips/);
  });

  const idleRefit = (): PilotRefitState => ({
    slotQueue: [],
    slotIndex: 0,
    overhaulOptions: [],
    moduleOptions: [],
    moduleRerollCount: 0,
    pendingSwapModuleId: null,
  });
  const trophyPilot = (upgradeMask: number): RefitPilotInput => ({
    weaponId: 'wpn_beam',
    upgradeMask,
    modules: [],
    moduleMask: 0,
    moduleRerollsRemaining: 1,
    status: 'Alive',
    combatStats: previewPilotStats('wpn_beam', []),
  });
  const mountBay = (p1UpgradeMask: number): HTMLDivElement => {
    if (root) {
      act(() => root!.unmount());
      host?.remove();
    }
    return mount(
      createElement(DraftPickerOverlay, {
        offer: { active: true, deferredCrateCount: 0, sectorIndex: 2, pickIndex: 1, pilots: [idleRefit(), idleRefit()] },
        pilots: [trophyPilot(p1UpgradeMask), trophyPilot(0)],
        onDraftAction: vi.fn(),
      }),
    );
  };

  it('labels the trophy strip from the canonical TROPHY_BOONS (IRON GRIT / RAIL FEAST, never VANGUARD / CITADEL)', () => {
    expect(BOSS_TROPHY_BADGES.map((b) => b.label)).toEqual(TROPHY_BOON_ORDER.map((id) => TROPHY_BOONS[id].label));
    expect(BOSS_TROPHY_BADGES.map((b) => b.bit)).toEqual(TROPHY_BOON_ORDER.map((id) => TROPHY_BOONS[id].bit));
    expect(decodeBossTrophies(0x600).map((b) => [b.bit, b.label])).toEqual([
      [9, 'IRON GRIT'],
      [10, 'RAIL FEAST'],
    ]);
    expect(decodeBossTrophies(0x7e00).map((b) => b.label)).toEqual(TROPHY_BOON_ORDER.map((id) => TROPHY_BOONS[id].label));
    expect(decodeBossTrophies(0x1ff)).toEqual([]); // Overhaul bits 0..8 never read as trophies
    expect(decodeBossTrophies(0)).toEqual([]);

    const c = mountBay(0x600);
    const strip = byId(c, 'refit-trophies-p1');
    expect(strip.getAttribute('data-trophy-mask')).toBe('3');
    expect(strip.getAttribute('aria-label')).toBe('Trophies: IRON GRIT, RAIL FEAST');
    expect(strip.getAttribute('data-overclocked')).toBe('false');
    expect([...strip.querySelectorAll('[data-trophy-bit]')].map((el) => [el.getAttribute('data-trophy-bit'), el.getAttribute('data-trophy-label'), el.textContent])).toEqual([
      ['9', 'IRON GRIT', 'GRIT'],
      ['10', 'RAIL FEAST', 'RAIL'],
    ]);
    expect(strip.querySelector('[data-trophy-bit="9"]')?.getAttribute('title')).toBe('IRON GRIT: Boss hardpoint kills pay +50% Capacitor');
    expect(c.textContent).not.toContain('VANGUARD');
    expect(c.textContent).not.toContain('CITADEL');
    expect(q(c, 'refit-trophy-oc-p1')).toBeNull();
    expect(q(c, 'refit-trophies-p2')).toBeNull(); // no trophies → no strip
  });

  it('badges Synergy Overclock (`★ OC`) with the overclocked magnitude in the chip tooltips when any Rank-III capstone bit is held', () => {
    for (const capstoneBit of [2, 5, 8]) {
      const c = mountBay(0x600 | (1 << capstoneBit));
      const strip = byId(c, 'refit-trophies-p1');
      expect(strip.getAttribute('data-overclocked'), `bit ${capstoneBit}`).toBe('true');
      expect(byId(c, 'refit-trophy-oc-p1').textContent).toBe('★ OC');
      expect(strip.contains(byId(c, 'refit-trophy-oc-p1'))).toBe(true);
      expect(strip.getAttribute('aria-label')).toBe('Trophies: IRON GRIT, RAIL FEAST (Synergy Overclock)');
      expect(strip.querySelector('[data-trophy-bit="9"]')?.getAttribute('title')).toBe(
        'IRON GRIT: Boss hardpoint kills pay +50% Capacitor · OVERCLOCK: +100% Capacitor per hardpoint kill',
      );
      expect(strip.querySelector('[data-trophy-bit="10"]')?.getAttribute('title')).toBe(
        'RAIL FEAST: Boss phase shifts mint 25% of a bomb · OVERCLOCK: 50% of a bomb per phase shift',
      );
      expect(q(c, 'refit-trophy-oc-p2')).toBeNull();
    }
    // Rank-I / Rank-II Overhaul bits alone never overclock; a capstone without trophies shows no strip at all.
    const rank2 = mountBay(0x600 | 0b0_010_010);
    expect(byId(rank2, 'refit-trophies-p1').getAttribute('data-overclocked')).toBe('false');
    expect(q(rank2, 'refit-trophy-oc-p1')).toBeNull();
    const capstoneOnly = mountBay(1 << 8);
    expect(q(capstoneOnly, 'refit-trophies-p1')).toBeNull();
    expect(q(capstoneOnly, 'refit-trophy-oc-p1')).toBeNull();
  });

  it('keeps all six trophy chips plus `★ OC` on the single 28 px pane-head row (heading yields in 2P, zero added height, zero extra controls)', () => {
    const mountSix = (twoPlayer: boolean): HTMLDivElement => {
      if (root) {
        act(() => root!.unmount());
        host?.remove();
      }
      return mount(
        createElement(DraftPickerOverlay, {
          offer: { active: true, deferredCrateCount: 0, sectorIndex: 2, pickIndex: 1, pilots: [idleRefit(), idleRefit()] },
          pilots: twoPlayer ? [trophyPilot(0x7e00 | (1 << 2)), trophyPilot(0)] : [trophyPilot(0x7e00 | (1 << 2)), null],
          onDraftAction: vi.fn(),
        }),
      );
    };
    // 2P (half-width panes): the heading yields its space to the chips; nothing else is dropped.
    const two = mountSix(true);
    expect(byId(two, 'refit-bay').getAttribute('data-mode')).toBe('coop');
    const head = byId(two, 'refit-pane-p1').querySelector<HTMLElement>('.fs-rb-pane-head');
    const strip = byId(two, 'refit-trophies-p1');
    expect(strip.closest('.fs-rb-pane-head')).toBe(head);
    expect(strip.textContent).not.toContain('TROPHIES');
    expect([...head!.querySelectorAll('[data-trophy-bit]')].map((el) => el.textContent)).toEqual(['GRIT', 'RAIL', 'KILN', 'REEF', 'CTDL', 'SOV']);
    expect(byId(two, 'refit-trophy-oc-p1').closest('.fs-rb-pane-head')).toBe(head);
    expect(head?.querySelectorAll('button')).toHaveLength(0); // the strip is read-only: no extra buttons / modals
    expect(two.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(head?.querySelector('.fs-rb-bays')?.textContent).toBe('BAYS 0/6');
    // The heading stays whenever it fits: 1P always, and 2P up to five strip items (chips + `★ OC`).
    expect(byId(mountSix(false), 'refit-trophies-p1').textContent).toContain('TROPHIES');
    for (const [mask, heading] of [
      [0x7e00 ^ (1 << 14), true], // 5 chips
      [(0x7e00 ^ (1 << 13)) | (1 << 8), false], // 5 chips + ★ OC
      [0x600, true], // 2 chips
      [0x600 | (1 << 8), true], // 2 chips + ★ OC
    ] as const) {
      expect(byId(mountBay(mask), 'refit-trophies-p1').textContent?.includes('TROPHIES'), `mask ${mask}`).toBe(heading);
    }
    const css = readFileSync(resolve(__dirname, '../../src/ui/styles/refitBay.css'), 'utf8');
    expect(css).toMatch(/--rb-pane-head: 28px;/);
  });
});

/* ------------------------------------------------------------------ */
/* Council 2 — Wave 2 S7–S10 boss identities, dense hardpoint chips & single active-form bar */
/* ------------------------------------------------------------------ */

describe('Council 2 — Wave 2 S7–S10 boss identities, dense hardpoint chips & single active-form bar', () => {
  type PartState = BossPartHudEntry['state'];
  const hardpoint = (id: BossPartId, label: string, armorGroup: number, state: PartState = 'alive'): BossPartHudEntry => ({
    id, label, role: 'hardpoint', armorGroup, hpPct: state === 'alive' ? 100 : 0, state,
  });
  const corePart = (id: BossPartId, armorGroup: number, state: PartState = 'alive'): BossPartHudEntry => ({
    id, label: 'CORE', role: 'core', armorGroup, hpPct: state === 'alive' ? 100 : 0, state,
  });
  /** Mirrors `GameController.bossHud()`: a core is armored while any same-group hardpoint stands. */
  const bossFixture = (bossId: BossId, parts: readonly BossPartHudEntry[], patch: Partial<BossHudSnapshot> = {}): BossHudSnapshot => {
    const aliveGroups = new Set(parts.filter((part) => part.role !== 'core' && part.state === 'alive').map((part) => part.armorGroup));
    const cores = parts.filter((part) => part.role === 'core').map((part) => ({
      id: part.id,
      hpPct: part.hpPct,
      armorActive: part.state === 'alive' && aliveGroups.has(part.armorGroup),
    }));
    return {
      ...createHudFixture().boss,
      active: true,
      bossId,
      presence: 0,
      presenceLabel: null,
      coreHpSub: 600,
      coreMaxHpSub: 1000,
      parts,
      cores,
      armorActive: cores.some((core) => core.armorActive),
      ...patch,
    };
  };
  const mountBoss = (boss: BossHudSnapshot): HTMLDivElement => {
    if (root) {
      act(() => root!.unmount());
      host?.remove();
    }
    return mount(createElement(CombatFrame, { snapshot: createHudFixture({ screen: 'combat', boss }), actions: createMockActions(), canvasMountRef: { current: null } }));
  };
  const chips = (c: HTMLElement): string[] =>
    [...byId(c, 'boss-hardpoints').querySelectorAll<HTMLElement>('.fs-hardpoint')].map((el) => el.textContent ?? '');

  const S7_OUROBOROS: readonly BossPartHudEntry[] = [
    corePart('boss_s7_magma_behemoth_core', 0),
    // The neck ring (seg 0) shares the head's armor group: severed, the drill head is exposed and the
    // remaining chain links guard nothing (optional chips).
    hardpoint('boss_s7_wyrm_seg_0', 'S0', 0, 'destroyed'),
    hardpoint('boss_s7_wyrm_seg_1', 'S1', 1),
    hardpoint('boss_s7_wyrm_seg_2', 'S2', 1),
    hardpoint('boss_s7_wyrm_seg_3', 'S3', 1),
    hardpoint('boss_s7_wyrm_seg_4', 'S4', 1),
    hardpoint('boss_s7_wyrm_seg_5', 'S5', 1),
    hardpoint('boss_s7_wyrm_seg_6', 'S6', 1),
    hardpoint('boss_s7_wyrm_seg_7', 'S7', 1),
    hardpoint('boss_s7_wyrm_stinger', 'TAIL', 1),
  ];
  const S8_TEMPEST_MAW: readonly BossPartHudEntry[] = [
    corePart('boss_s8_storm_kraken_core', 0),
    hardpoint('boss_s8_arm_lasher_l', 'LL', 0),
    hardpoint('boss_s8_arm_lasher_r', 'LR', 0),
    hardpoint('boss_s8_arm_grappler_l', 'GL', 0),
    hardpoint('boss_s8_arm_grappler_r', 'GR', 0),
    hardpoint('boss_s8_arm_siphon_l', 'SL', 0),
    hardpoint('boss_s8_arm_siphon_r', 'SR', 0),
  ];
  const S9_GATEKEEPER: readonly BossPartHudEntry[] = [
    corePart('boss_s9_aegis_monolith_core', 0),
    hardpoint('boss_s9_spotlight_l', 'SL', 1),
    hardpoint('boss_s9_spotlight_r', 'SR', 1),
    hardpoint('boss_s9_carriage_l', 'CL', 1),
    hardpoint('boss_s9_carriage_r', 'CR', 1),
    hardpoint('boss_s9_portcullis_l', 'GL', 0),
    hardpoint('boss_s9_portcullis_c', 'GC', 0),
    hardpoint('boss_s9_portcullis_r', 'GR', 0),
  ];
  const S10_FLAGSHIP: readonly BossPartHudEntry[] = [
    corePart('boss_s10_crimson_sovereign_core', 0),
    hardpoint('boss_s10_broadside_fl', 'FL', 0),
    hardpoint('boss_s10_broadside_fr', 'FR', 0),
    hardpoint('boss_s10_broadside_rl', 'RL', 0),
    hardpoint('boss_s10_broadside_rr', 'RR', 0),
    hardpoint('boss_s10_prow_lance', 'LNC', 0),
    hardpoint('boss_s10_nacelle_l', 'NL', 0),
    hardpoint('boss_s10_nacelle_r', 'NR', 0),
  ];

  it('S7–S10 display names, sector blurbs and warning subtitles carry the Wave 2 identities on every UI surface (zero Wave 1 placeholders)', () => {
    const cases: ReadonlyArray<readonly [BossId, string, SectorId, string]> = [
      ['boss_s7_magma_behemoth', 'S-7 Obsidian Ouroboros', 'sec_7_volcanic_caldera', 'Volcanic Caldera'],
      ['boss_s8_storm_kraken', 'S-8 Tempest Maw', 'sec_8_tempest_trench', 'Tempest Trench'],
      ['boss_s9_aegis_monolith', 'S-9 The Gatekeeper', 'sec_9_iron_bastion', 'Iron Bastion'],
      ['boss_s10_crimson_sovereign', 'S-10 Crimson Sovereign', 'sec_10_apex_overlord', 'Apex Overlord'],
    ];
    const stale = ['Caldera Behemoth', 'Kiln Crawler', 'Tempest Supercarrier', 'Catamaran', 'Aegis Monolith', 'Twin-Core', 'Twin-Hull', 'Dual-Core', 'Wing Batteries', 'Storm Pylons'];
    for (const [bossId, name, sectorId, sectorName] of cases) {
      const boss = STRINGS_EN.bosses[bossId];
      const sector = STRINGS_EN.sectors[sectorId];
      expect(boss.name, bossId).toBe(name);
      expect(sector.name, sectorId).toBe(sectorName);
      expect(sector.desc, sectorId).toContain(name);
      expect(boss.desc.length, `${bossId} blurb`).toBeGreaterThan(40);
      // The React warning subtitle never drifts from the floating canvas banner subtitle table.
      expect(STRINGS_EN.bossSubtitles[bossId], bossId).toBe(BOSS_BANNER_SUBTITLES[bossId]);
      for (const text of [boss.name, boss.desc, sector.desc, STRINGS_EN.bossSubtitles[bossId]]) {
        for (const needle of stale) expect(text.toLowerCase(), `${bossId} still mentions "${needle}"`).not.toContain(needle.toLowerCase());
      }
    }
    // Boss name row + wing dossier plaque render the full name (no ellipsized Wave 1 placeholder).
    const c = mountBoss(bossFixture('boss_s10_crimson_sovereign', S10_FLAGSHIP, { formIndex: 0, formCount: 3 }));
    expect(byId(c, 'boss-bar').querySelector('.fs-boss-name')?.textContent).toBe('S-10 CRIMSON SOVEREIGN');
    expect(STRINGS_EN.threatBadges.lockedHint).toContain('S-10 Crimson Sovereign');

    // Regenerating the S7–S10 dossiers keeps the manifest locked to the same canonical labels.
    const manifest = JSON.parse(readFileSync(resolve(__dirname, '../../assets/ui/bosses/dossiers.manifest.json'), 'utf8')) as {
      dossiers: Array<{ bossId: string; name: string }>;
    };
    const generator = readFileSync(resolve(__dirname, '../../tools/spritegen/buildCoreBossDossiers7to10.ts'), 'utf8');
    for (const [bossId, name] of cases) {
      const canonical = name.toUpperCase();
      expect(manifest.dossiers.find((d) => d.bossId === bossId)?.name, `${bossId} manifest label`).toBe(canonical);
      expect(generator, `${bossId} generator CANONICAL_NAMES`).toContain(`${bossId}: '${canonical}'`);
    }
  });

  it('dense strips (S7 / S8 / S9 / S10) render unique compact chips without the `OPT ` prefix and keep the armor badge on the row', () => {
    const cases: ReadonlyArray<readonly [string, BossHudSnapshot, readonly string[], string, number]> = [
      ['S7 Ouroboros', bossFixture('boss_s7_magma_behemoth', S7_OUROBOROS), ['S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'TAIL'], 'ARMOR BROKEN!', 8],
      ['S8 Tempest Maw', bossFixture('boss_s8_storm_kraken', S8_TEMPEST_MAW), ['LL', 'LR', 'GL', 'GR', 'SL', 'SR'], 'ARMOR ACTIVE', 0],
      ['S9 Gatekeeper', bossFixture('boss_s9_aegis_monolith', S9_GATEKEEPER), ['SL', 'SR', 'CL', 'CR', 'GL', 'GC', 'GR'], 'ARMOR ACTIVE', 4],
      ['S10 Form 0', bossFixture('boss_s10_crimson_sovereign', S10_FLAGSHIP, { formIndex: 0, formCount: 3 }), ['FL', 'FR', 'RL', 'RR', 'LNC', 'NL', 'NR'], 'ARMOR ACTIVE', 0],
    ];
    for (const [label, boss, expectedChips, armorText, optionalCount] of cases) {
      const c = mountBoss(boss);
      const texts = chips(c);
      expect(texts, label).toEqual(expectedChips);
      expect(new Set(texts).size, `${label} unique chips`).toBe(texts.length);
      expect(texts.every((text) => text.length <= 4), `${label} compact chips`).toBe(true);
      for (const text of texts) expect(text.startsWith('OPT '), `${label} chip "${text}"`).toBe(false);
      expect(c.querySelectorAll('.fs-hardpoint.is-optional'), `${label} optional chips`).toHaveLength(optionalCount);
      expect(c.querySelectorAll('.fs-hardpoint.is-optional .fs-hardpoint-ph'), `${label}`).toHaveLength(0);
      expect(byId(c, 'boss-armor').textContent, `${label} armor badge`).toBe(armorText);
      expect(texts.some((text) => /^PH[23]$/.test(text)), `${label} dormant later-form tag`).toBe(false);
    }
  });

  it('D-091: swaps the armor badge for the dive label inside the same two-row boss strip', () => {
    for (const [boss, presenceLabel] of [
      [bossFixture('boss_s7_magma_behemoth', S7_OUROBOROS), 'SUBMERGED'],
      [bossFixture('boss_s6_otakebi', [corePart('boss_s6_otakebi_core', 0)]), 'UNDERPASS'],
    ] as const) {
      const diving = mountBoss({ ...boss, presence: 3, presenceLabel });
      const badge = byId(diving, 'boss-presence');
      expect(badge.textContent).toBe(presenceLabel);
      expect(badge.closest('.fs-boss-row')).toBe(byId(diving, 'boss-hardpoints').closest('.fs-boss-row'));
      expect(byId(diving, 'boss-bar').querySelectorAll('.fs-boss-row')).toHaveLength(2);
      expect(diving.querySelector('[data-testid="boss-armor"]')).toBeNull();

      const live = mountBoss(boss);
      expect(live.querySelector('[data-testid="boss-presence"]')).toBeNull();
      expect(byId(live, 'boss-armor').textContent).toBe('ARMOR BROKEN!');
    }
  });

  it('the S10 strip shows ONE active-form HP bar beside the form pips (no empty bars for the later forms truncating the title)', () => {
    const c = mountBoss(bossFixture('boss_s10_crimson_sovereign', S10_FLAGSHIP, { formIndex: 0, formCount: 3 }));
    expect(c.querySelectorAll('[data-testid="boss-core-hp"]')).toHaveLength(1);
    expect(c.querySelector('[data-testid="boss-core-hp-1"]')).toBeNull();
    expect(c.querySelector('.fs-core-states')).toBeNull();
    const pips = byId(c, 'boss-form-pips');
    expect(pips.getAttribute('data-form-index')).toBe('0');
    expect(pips.getAttribute('data-form-count')).toBe('3');
    expect([...pips.querySelectorAll('i')].map((el) => el.className)).toEqual(['is-active', 'is-next', 'is-next']);
    expect(pips.closest('.fs-boss-row')).toBe(byId(c, 'boss-core-hp').closest('.fs-boss-row'));
    expect(chips(c)).toEqual(['FL', 'FR', 'RL', 'RR', 'LNC', 'NL', 'NR']);

    // Form 1 / Form 2 snapshots swap the bar's core and the chip set seamlessly.
    const prisms = mountBoss(
      bossFixture(
        'boss_s10_crimson_sovereign',
        [corePart('boss_s10_aegis_core', 0), ...['P1', 'P2', 'P3', 'P4', 'P5', 'P6'].map((chip, i) => hardpoint(`boss_s10_prism_${i}` as BossPartId, chip, 0))],
        { formIndex: 1, formCount: 3, phaseIndex: 1 },
      ),
    );
    expect(prisms.querySelectorAll('[data-testid="boss-core-hp"]')).toHaveLength(1);
    expect(chips(prisms)).toEqual(['P1', 'P2', 'P3', 'P4', 'P5', 'P6']);
    expect(byId(prisms, 'boss-form-pips').getAttribute('data-form-index')).toBe('1');
    const fins = mountBoss(
      bossFixture(
        'boss_s10_crimson_sovereign',
        [corePart('boss_s10_sovereign_ace', 0), hardpoint('boss_s10_ace_fin_l', 'FL', 0), hardpoint('boss_s10_ace_fin_r', 'FR', 0)],
        { formIndex: 2, formCount: 3, phaseIndex: 2 },
      ),
    );
    expect(chips(fins)).toEqual(['FL', 'FR']);
    expect([...byId(fins, 'boss-form-pips').querySelectorAll('i')].map((el) => el.className)).toEqual(['is-done', 'is-done', 'is-active']);
  });

  it('keeps the explicit `OPT ` prefix on sparse strips (<= 5 parts) and drops it exactly past 5 parts', () => {
    const strip = (extra: readonly BossPartHudEntry[]): BossHudSnapshot =>
      bossFixture(
        'boss_s9_aegis_monolith',
        [corePart('boss_s9_aegis_monolith_core', 0), hardpoint('boss_s9_portcullis_l', 'GL', 0), hardpoint('boss_s9_spotlight_l', 'SL', 1), ...extra],
      );
    // 5 parts (core + gate + 3 unguarded mounts): the optional chips keep their prefix.
    const five = strip([hardpoint('boss_s9_spotlight_r', 'SR', 1), hardpoint('boss_s9_carriage_l', 'CL', 1)]);
    expect(five.parts).toHaveLength(5);
    expect(chips(mountBoss(five))).toEqual(['GL', 'OPT SL', 'OPT SR', 'OPT CL']);
    // 6 parts: prefix dropped; the teal `is-optional` chip still marks the unguarded hardpoints.
    const six = strip([
      hardpoint('boss_s9_portcullis_c', 'GC', 0),
      hardpoint('boss_s9_spotlight_r', 'SR', 1),
      hardpoint('boss_s9_carriage_l', 'CL', 1),
    ]);
    expect(six.parts).toHaveLength(6);
    const c = mountBoss(six);
    expect(chips(c)).toEqual(['GL', 'SL', 'GC', 'SR', 'CL']);
    expect(c.querySelectorAll('.fs-hardpoint.is-optional')).toHaveLength(3);
    expect(byId(c, 'boss-armor').textContent).toBe('ARMOR ACTIVE');
  });
});

/* ------------------------------------------------------------------ */
/* Wave 1 G1-UI — HUD, Boss Bar, Dossier & Debrief Surgical Fixes     */
/* ------------------------------------------------------------------ */

describe('G1-UI surgical fixes (sealed boss HP, radar elite alert, stable AUTO slot, Debrief rows & dossier framing)', () => {
  it('renders sealed/dormant boss core HP gauge with a filled sealed tone (never tone-off) while keeping is-dormant and CORE SEALED', () => {
    const base = createHudFixture({ screen: 'combat' });
    const c = mount(
      createElement(CombatFrame, {
        snapshot: createHudFixture({
          screen: 'combat',
          boss: {
            ...base.boss,
            active: true,
            bossId: 'boss_s6_otakebi',
            coreHpSub: 1000,
            coreMaxHpSub: 1000,
            cores: [{ id: 'boss_s6_otakebi_core', hpPct: 0, armorActive: false }],
            parts: [
              { id: 'boss_s6_otakebi_core', role: 'core', label: 'CORE', armorGroup: 0, state: 'dormant', hpPct: 0, activeFromPhase: 2 },
              { id: 'boss_s6_otakebi_wing_fl', role: 'turret', label: 'FL', armorGroup: 0, state: 'alive', hpPct: 100 },
            ],
            aliveHardpoints: 1,
            totalHardpoints: 1,
            armorActive: false,
          },
        }),
        actions: createMockActions(),
        canvasMountRef: { current: null },
      }),
    );

    const gauge = byId(c, 'boss-core-hp');
    expect(gauge.getAttribute('data-armor')).toBe('sealed');
    expect(gauge.getAttribute('aria-valuenow')).toBe('100');
    expect(gauge.classList.contains('is-dormant')).toBe(true);
    expect(gauge.classList.contains('tone-off')).toBe(false);
    expect(gauge.classList.contains('tone-amber')).toBe(true);
    expect(byId(c, 'boss-armor').textContent).toBe('CORE SEALED');

    const v8Css = readFileSync(resolve(__dirname, '../../src/ui/styles/v8cabinet.css'), 'utf8');
    expect(v8Css).toContain('.fs-v8ui .fs-boss-hp.is-dormant');
  });

  it('suppresses green AIRSPACE CLR on V8WingCabinet during elite/caution alerts and provides dark banner backing plates', () => {
    // CombatFrame with Classic S9 miniboss_caution banner passes eliteAlert to V8WingCabinet.
    const c = mount(
      createElement(CombatFrame, {
        snapshot: createHudFixture({
          screen: 'combat',
          campaignMode: 'classic',
          sectorId: 'classic_s9',
          banner: { kind: 'miniboss_caution', headline: 'CAUTION // ELITE UNIT', ticksRemaining: 90, totalTicks: 120 },
        }),
        actions: createMockActions(),
        canvasMountRef: { current: null },
      }),
    );
    const leftWing = byId(c, 'v8-wing-cabinet-left');
    expect(leftWing.textContent).not.toContain('AIRSPACE CLR');
    expect(leftWing.querySelector('.fs-v8-radar-panel.is-caution')).not.toBeNull();
    expect(leftWing.querySelector('.fs-v8-radar-led.is-alert.is-caution')?.textContent).toBe('CONTACT');
    expect(leftWing.querySelector('.fs-v8-radar-status.is-alert.is-caution')?.textContent).toBe('CAUTION // ELITE');

    // Live mini-boss presence keeps V8WingCabinet in CAUTION // ELITE after the 90-tick caution banner expires (`banner === null`).
    act(() => {
      root!.render(
        createElement(CombatFrame, {
          snapshot: createHudFixture({
            screen: 'combat',
            campaignMode: 'classic',
            sectorId: 'classic_s9',
            banner: null,
            eliteActive: true,
          }),
          actions: createMockActions(),
          canvasMountRef: { current: null },
        }),
      );
    });
    expect(leftWing.textContent).not.toContain('AIRSPACE CLR');
    expect(leftWing.querySelector('.fs-v8-radar-panel.is-caution')).not.toBeNull();
    expect(leftWing.querySelector('.fs-v8-radar-status.is-alert.is-caution')?.textContent).toBe('CAUTION // ELITE');

    // Once the mini-boss is destroyed (`eliteActive === false`, `banner === null`), radar returns to AIRSPACE CLR.
    act(() => {
      root!.render(
        createElement(CombatFrame, {
          snapshot: createHudFixture({
            screen: 'combat',
            campaignMode: 'classic',
            sectorId: 'classic_s9',
            banner: null,
            eliteActive: false,
          }),
          actions: createMockActions(),
          canvasMountRef: { current: null },
        }),
      );
    });
    expect(leftWing.textContent).toContain('AIRSPACE CLR');
    expect(leftWing.textContent).not.toContain('CAUTION // ELITE');

    // Direct V8WingCabinet check: idle shows AIRSPACE CLR, eliteAlert switches to CAUTION // ELITE.
    const idleMarkup = renderToStaticMarkup(createElement(V8WingCabinet, { side: 'left', coop: false, bossActive: false, eliteAlert: false }));
    expect(idleMarkup).toContain('AIRSPACE CLR');
    expect(idleMarkup).not.toContain('CAUTION // ELITE');
    const alertMarkup = renderToStaticMarkup(createElement(V8WingCabinet, { side: 'left', coop: false, bossActive: false, eliteAlert: true }));
    expect(alertMarkup).not.toContain('AIRSPACE CLR');
    expect(alertMarkup).toContain('CAUTION // ELITE');
    expect(alertMarkup).toContain('is-alert');

    const v8Css = readFileSync(resolve(__dirname, '../../src/ui/styles/v8cabinet.css'), 'utf8');
    expect(v8Css).toMatch(/\.fs-v8ui \.fs-boss-phase-banner\s*\{[^}]*background:\s*rgb\(/);
  });

  it('keeps the AUTO stance slot mounted when autofire is off so toggling autofire causes zero vertical HUD jump', () => {
    const base = createHudFixture({ screen: 'combat' });
    const p1Off = { ...base.pilots[0], autofireEnabled: false, focusHeld: false };
    const p1Auto = { ...base.pilots[0], autofireEnabled: true, focusHeld: false };
    const p1Dodge = { ...base.pilots[0], autofireEnabled: false, focusHeld: true };
    const actions = createMockActions();

    const c = mount(createElement(CombatFrame, { snapshot: { ...base, pilots: [p1Off, base.pilots[1]] }, actions, canvasMountRef: { current: null } }));
    const stanceRow = byId(c, 'hud-stance-p1');
    expect(stanceRow.classList.contains('fs-stance-row')).toBe(true);
    expect(q(c, 'hud-focus-p1')).toBeNull();
    expect(q(c, 'hud-auto-p1')).toBeNull();
    const inactiveSlot = stanceRow.querySelector<HTMLElement>('.fs-auto-slot');
    expect(inactiveSlot).not.toBeNull();
    expect(inactiveSlot?.classList.contains('is-inactive')).toBe(true);
    expect(inactiveSlot?.getAttribute('data-active')).toBe('false');

    act(() => root!.render(createElement(CombatFrame, { snapshot: { ...base, pilots: [p1Auto, base.pilots[1]] }, actions, canvasMountRef: { current: null } })));
    expect(byId(c, 'hud-stance-p1')).toBe(stanceRow);
    const activeSlot = stanceRow.querySelector<HTMLElement>('.fs-auto-slot');
    expect(activeSlot?.classList.contains('is-inactive')).toBe(false);
    expect(activeSlot?.getAttribute('data-active')).toBe('true');
    expect(byId(c, 'hud-auto-p1').textContent).toContain('AUTO');

    act(() => root!.render(createElement(CombatFrame, { snapshot: { ...base, pilots: [p1Dodge, base.pilots[1]] }, actions, canvasMountRef: { current: null } })));
    expect(byId(c, 'hud-focus-p1').textContent).toContain('DODGE');
    expect(byId(c, 'hud-focus-p1').closest('.fs-stance-row')).toBe(stanceRow);
  });

  it('prevents Debrief BEST CAMPAIGN / BEST SECTOR ledger rows from wrapping and frames boss dossiers with object-fit contain', () => {
    const c = mount(
      createElement(DebriefOverlay, {
        snapshot: createHudFixture({
          screen: 'combat',
          debrief: createDebriefFixture({
            trueClear: true,
            campaignTicks: 52_092,
            bestCampaignTicks: 52_092,
            bestSectorTicks: 3_600,
          }),
        }),
        actions: createMockActions(),
      }),
    );

    const bestSector = byId(c, 'debrief-best-sector');
    const bestCampaign = byId(c, 'debrief-best-campaign');
    for (const row of [bestSector, bestCampaign]) {
      expect(row.classList.contains('fs-ledger-row')).toBe(true);
      expect(row.classList.contains('is-clock-row')).toBe(true);
      expect(row.querySelector('.fs-ledger-label')).not.toBeNull();
      expect(row.querySelector('.fs-ledger-value')).not.toBeNull();
    }
    expect(bestCampaign.textContent).toContain('BEST CAMPAIGN');
    expect(bestCampaign.textContent).toContain('/ BEST 14:28.2');

    const v8Css = readFileSync(resolve(__dirname, '../../src/ui/styles/v8cabinet.css'), 'utf8');
    const r2Css = readFileSync(resolve(__dirname, '../../src/ui/styles/r2Presentation.css'), 'utf8');
    expect(v8Css).toMatch(/\.fs-v8ui \.fs-ledger-row > span\s*\{[^}]*white-space:\s*nowrap/);
    expect(v8Css).toMatch(/\.fs-v8ui \.fs-ledger-row > span\s*\{[^}]*flex-shrink:\s*0/);
    expect(v8Css).toMatch(/\.fs-v8ui \.fs-ledger-row\.is-clock-row > b\s*\{/);
    expect(r2Css).toMatch(/\.fs-v8ui \.fs-r2-dossier-img\s*\{[^}]*object-fit:\s*contain/);
    expect(r2Css).toMatch(/\.fs-v8ui \.fs-r2-dossier-img\s*\{[^}]*object-position:\s*center/);
    expect(r2Css).toMatch(/\.fs-v8ui \.fs-r2-dossier-img\s*\{[^}]*filter:\s*brightness\(/);
    expect(r2Css).toMatch(/\.fs-v8ui \.fs-r2-dossier-frame\s*\{[^}]*background:\s*#0c101b;/);
    expect(r2Css).not.toMatch(/\.fs-v8ui \.fs-r2-dossier-frame\s*\{[^}]*radial-gradient/);
    for (const darkBoss of ['boss_s7_magma_behemoth', 'boss_s9_aegis_monolith', 'boss_s10_crimson_sovereign', 'boss_c10_mega_fortress'] as const) {
      expect(r2Css).toContain(`[data-boss-id='${darkBoss}']`);
      const markup = renderToStaticMarkup(
        createElement(V8WingCabinet, { side: 'left', coop: false, bossActive: true, bossDossierId: darkBoss }),
      );
      expect(markup).toContain(`data-boss-id="${darkBoss}"`);
    }
  });

  it('Q5: tightens auto integer-scale waste threshold from 15% to 5% on coarse-pointer high-DPR tablets', () => {
    // 1024×600 @ DPR 2 -> 2048×1200 dev px; bestFit = 3.333, k = 3 wastes 10% (> 5%, <= 15%).
    const fineTablet = fitPlayfieldDisplay(1024, 600, 2, 'auto', { coarsePointer: false });
    expect(fineTablet.displayH).toBe(540); // keeps 3x integer on fine pointer (10% <= 15%)

    const coarseTablet = fitPlayfieldDisplay(1024, 600, 2, 'auto', { coarsePointer: true });
    expect(coarseTablet.displayW).toBe(450);
    expect(coarseTablet.displayH).toBe(600); // switches to sharp_fit fill (10% > 5%)

    // When waste <= 5% (1024×560 @ DPR 2 -> 1120 dev px, bestFit = 3.111, waste = 3.57%), coarse tablet keeps integer 3x.
    const lowWasteCoarse = fitPlayfieldDisplay(1024, 560, 2, 'auto', { coarsePointer: true });
    expect(lowWasteCoarse.displayW).toBe(405);
    expect(lowWasteCoarse.displayH).toBe(540);

    // Coarse pointer at DPR 1 keeps the standard 15% limit (only DPR >= 2 tightens to 5%).
    const coarseLowDpr = fitPlayfieldDisplay(1024, 800, 1, 'auto', { coarsePointer: true });
    expect(coarseLowDpr.displayH).toBe(720); // 10% waste stays 2x integer at DPR 1
  });

  it('keeps weapon blurbs, strings, CVD tokens and Pause/Debrief CSS polish in sync', () => {
    expect(STRINGS_EN.weapons.wpn_seeker.desc).toContain('240–1,200 DPS');
    expect(STRINGS_EN.weapons.wpn_seeker.desc).toContain('Capacitor');
    expect(STRINGS_EN.weapons.wpn_spread.desc).toContain('12°–57°');
    expect(STRINGS_EN.weapons.wpn_flamer.desc).toContain('3–6 streams');
    expect(WEAPON_BLURB.wpn_seeker).toContain('240–1,200 DPS');
    expect(WEAPON_BLURB.wpn_seeker).toContain('Capacitor');
    expect(WEAPON_BLURB.wpn_flamer).toContain('3–6 streams');

    const tokensCss = readFileSync(resolve(__dirname, '../../src/ui/styles/tokens.css'), 'utf8');
    const arcadeCss = readFileSync(resolve(__dirname, '../../src/ui/styles/arcade.css'), 'utf8');
    const v8Css = readFileSync(resolve(__dirname, '../../src/ui/styles/v8cabinet.css'), 'utf8');
    const r2Css = readFileSync(resolve(__dirname, '../../src/ui/styles/r2Presentation.css'), 'utf8');
    for (const mode of ['high_contrast', 'deuteranopia', 'protanopia', 'tritanopia'] as const) {
      expect(tokensCss).toContain(`[data-cvd='${mode}']`);
    }
    expect(arcadeCss).toMatch(/\.fs-pause \.fs-run-pilot\.is-coop \.fs-build-chips \{[^}]*display:\s*flex;[^}]*flex-wrap:\s*wrap/);
    expect(v8Css).toMatch(/\.fs-v8ui \.fs-plane-preview \.fs-spp-lv\s*\{\s*top:\s*4px;\s*bottom:\s*auto;/);
    expect(v8Css).toContain('width: calc(46 * var(--px));');
    expect(v8Css).toContain('height: calc(44 * var(--px));');
    expect(v8Css).toMatch(/\.fs-v8ui \.fs-audio-caption\s*\{[^}]*text-shadow:\s*none/);
    expect(v8Css).toMatch(/\.fs-v8ui \.fs-banner\s*\{/);
    expect(v8Css).toMatch(/\.fs-v8ui \.fs-v8-wing-cab\.is-left\.has-dossier \.fs-v8-cab-plate\.is-speaker/);
    expect(r2Css).toMatch(/\.fs-v8ui \.fs-debrief-head\.has-stamps \.fs-r2-ending-plate\s*\{[^}]*mask-image:\s*linear-gradient/);
  });

  it('R5-Neon #3 & #4: PilotPanel and CombatOverlays React.memo comparators skip renders on unrelated combat HUD updates', () => {
    const actions = createMockActions();
    const pilotRenderSpy = vi.spyOn(
      PilotPanel as unknown as { type: (props: unknown) => unknown },
      'type',
    );
    const overlaysRenderSpy = vi.spyOn(
      CombatOverlays as unknown as { type: (props: unknown) => unknown },
      'type',
    );

    const base = createHudFixture({
      screen: 'combat',
      mode: 'coop',
      tick: 120,
      score: 1_000,
      boss: { ...createHudFixture().boss, active: true, bossId: 'boss_s1_colossus', coreHpSub: 1000, coreMaxHpSub: 1000 },
    });

    // Mount PilotPanel (P1) and CombatOverlays directly.
    const c = mount(
      createElement(
        'div',
        null,
        createElement(PilotPanel, { p: base.pilots[0], s: base }),
        createElement(CombatOverlays, { snapshot: base, actions }),
      ),
    );
    expect(pilotRenderSpy).toHaveBeenCalledTimes(1);
    expect(overlaysRenderSpy).toHaveBeenCalledTimes(1);

    // Push unrelated HUD updates (score, boss HP, medal chain, P2 stats, freshly cloned P1 snapshot with identical fields):
    // neither PilotPanel nor CombatOverlays should re-render.
    const nextUnrelated = createHudFixture({
      ...base,
      score: 25_000,
      medalChainBps: 15_000,
      boss: { ...base.boss, coreHpSub: 400, elapsedTicks: 300 },
      pilots: [
        {
          ...base.pilots[0],
          modules: [...base.pilots[0].modules],
          combatStats: { ...base.pilots[0].combatStats },
          stats: { ...base.pilots[0].stats },
          iFrames: 12,
        },
        {
          ...base.pilots[1],
          lives: 1,
          capacitorPercent: 85,
          stats: { ...base.pilots[1].stats, kills: 99 },
        },
      ],
    });
    act(() => {
      root!.render(
        createElement(
          'div',
          null,
          createElement(PilotPanel, { p: nextUnrelated.pilots[0], s: nextUnrelated }),
          createElement(CombatOverlays, { snapshot: nextUnrelated, actions }),
        ),
      );
    });
    expect(pilotRenderSpy).toHaveBeenCalledTimes(1);
    expect(overlaysRenderSpy).toHaveBeenCalledTimes(1);

    // Changing P1's own telemetry re-renders PilotPanel (and STILL skips CombatOverlays).
    const nextPilotChanged = {
      ...nextUnrelated,
      pilots: [
        { ...nextUnrelated.pilots[0], capacitorPercent: 64 },
        nextUnrelated.pilots[1],
      ] as const,
    };
    act(() => {
      root!.render(
        createElement(
          'div',
          null,
          createElement(PilotPanel, { p: nextPilotChanged.pilots[0], s: nextPilotChanged }),
          createElement(CombatOverlays, { snapshot: nextPilotChanged, actions }),
        ),
      );
    });
    expect(pilotRenderSpy).toHaveBeenCalledTimes(2);
    expect(overlaysRenderSpy).toHaveBeenCalledTimes(1);
    expect(byId(c, 'hud-capacitor-p1').textContent).toBe('64%');

    // Opening pause re-renders CombatOverlays (and skips PilotPanel since pilot telemetry is unchanged).
    const nextPaused = { ...nextPilotChanged, paused: true };
    act(() => {
      root!.render(
        createElement(
          'div',
          null,
          createElement(PilotPanel, { p: nextPaused.pilots[0], s: nextPaused }),
          createElement(CombatOverlays, { snapshot: nextPaused, actions }),
        ),
      );
    });
    expect(pilotRenderSpy).toHaveBeenCalledTimes(2);
    expect(overlaysRenderSpy).toHaveBeenCalledTimes(2);
    expect(q(c, 'pause-overlay')).not.toBeNull();
  });
});

describe('BUG-72: pattern preview lifecycle', () => {
  const STEP_MS = 60_000;
  let hidden = false;
  let raf: ReturnType<typeof vi.fn>;

  function setup() {
    vi.useFakeTimers();
    raf = vi.fn(() => 1);
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('TestBrowser');
    const ctx = new Proxy({}, { get: (_t, k) => (k === 'globalAlpha' ? 1 : () => undefined), set: () => true });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as never);
    hidden = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  }
  afterEach(() => {
    Reflect.deleteProperty(document, 'hidden');
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const preview = (patch: Partial<Parameters<typeof ShotPatternPreview>[0]> = {}) =>
    createElement(ShotPatternPreview, { weaponId: 'wpn_spread', level: 1, ambientCycle: true, testId: 'spp', ...patch });
  const show = (node: ReturnType<typeof createElement>) => act(() => root!.render(node));
  const levelOf = (c: HTMLElement) => byId(c, 'spp').getAttribute('data-level');
  const pulsing = (c: HTMLElement) => c.querySelector('.is-tierup') !== null;

  it('schedules no frames or level steps while paused or hidden, then resumes', () => {
    setup();
    const c = mount(preview({ paused: true }));
    act(() => vi.advanceTimersByTime(STEP_MS));
    expect(raf).not.toHaveBeenCalled();
    expect(levelOf(c)).toBe('1');

    show(preview({ paused: false }));
    expect(raf).toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(3_000));
    const reached = levelOf(c);
    expect(reached).not.toBe('1');

    hidden = true;
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    raf.mockClear();
    act(() => vi.advanceTimersByTime(STEP_MS));
    expect(raf).not.toHaveBeenCalled();
    expect(levelOf(c)).toBe(reached);
  });

  it('the Flight Deck pauses every preview behind the attract screen', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/ui/overlays/WeaponSelectOverlay.tsx'), 'utf8');
    expect(src).toContain('previewPaused={attractOpen}');
    expect(src).toContain('paused={p.previewPaused}');
  });

  it('neighbouring ambient cards change level at different times', () => {
    setup();
    const changes = new Map<string, number>();
    const start = Date.now();
    mount(createElement('div', null, WEAPON_PLANE_ORDER.map((weaponId) =>
      createElement(ShotPatternPreview, {
        key: weaponId, weaponId, level: 1, ambientCycle: true,
        onLevelChange: (level) => { if (level === 2 && !changes.has(weaponId)) changes.set(weaponId, Date.now() - start); },
      }))));
    for (let t = 0; t < 2_500; t += 25) act(() => vi.advanceTimersByTime(25));
    expect(changes.size).toBe(WEAPON_PLANE_ORDER.length);
    expect(new Set(changes.values()).size).toBe(WEAPON_PLANE_ORDER.length);
  });

  it('flashes only on a real level gain and never gets stuck', () => {
    setup();
    const c = mount(preview({ level: 4, ambientCycle: false }));
    expect(pulsing(c)).toBe(false);
    show(preview({ level: 5, ambientCycle: false }));
    expect(pulsing(c)).toBe(true);
    show(preview({ level: 2, ambientCycle: false }));
    expect(pulsing(c)).toBe(false);
    show(preview({ level: 3, ambientCycle: false }));
    show(preview({ level: 3, ambientCycle: false, reducedFlash: true }));
    show(preview({ level: 3, ambientCycle: false }));
    expect(pulsing(c)).toBe(false);
  });

  it('switches to the still when the OS reduced-motion setting changes', () => {
    setup();
    let reduced = false;
    const listeners = new Set<() => void>();
    vi.stubGlobal('matchMedia', () => ({
      get matches() { return reduced; },
      addEventListener: (_: string, cb: () => void) => listeners.add(cb),
      removeEventListener: (_: string, cb: () => void) => listeners.delete(cb),
    }));
    const c = mount(preview());
    expect(byId(c, 'spp').getAttribute('data-static')).toBe('false');
    reduced = true;
    act(() => { for (const cb of listeners) cb(); });
    expect(byId(c, 'spp').getAttribute('data-static')).toBe('true');
  });
});
