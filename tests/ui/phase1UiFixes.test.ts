// @vitest-environment jsdom
// Phase 1 (v0.1a) committee regressions for the Solo UI: crate numbering, single
// ui_confirm per retrofit pick, SORTIE AGAIN preserving the launch, and the combat pilot
// panel reading the ACTIVE run loadout (never the saved Hangar weapons).
import { createElement } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GameActions, HudSnapshot, PilotHudSnapshot } from '@app/hudStore';
import { RETROFITS } from '@content/retrofits';
import type { RetrofitId } from '@content/types';
import { CombatFrame, pilotPanelHangarTags, showAvionicsRow } from '@ui/hud/CombatFrame';
import { DebriefOverlay } from '@ui/overlays/DebriefOverlay';
import { RetrofitPickerOverlay, retrofitCrateNumber } from '@ui/overlays/RetrofitPickerOverlay';
import { WEAPON_SHORT } from '@ui/format';
import { pIconsRequiredForNextTier } from '@sim/constants';
import { makeHudSnapshot } from './hudFixture';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

function mockActions(): GameActions {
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
  };
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(el: ReturnType<typeof createElement>): HTMLDivElement {
  host = document.createElement('div');
  document.body.appendChild(host);
  const r = createRoot(host);
  root = r;
  act(() => r.render(el));
  return host;
}

afterEach(() => {
  const r = root;
  if (r) act(() => r.unmount());
  host?.remove();
  root = null;
  host = null;
});

function click(container: HTMLElement, testId: string): void {
  const el = container.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  if (!el) throw new Error(`missing ${testId}`);
  act(() => el.click());
}

const RETROFIT_IDS = Object.keys(RETROFITS) as RetrofitId[];

function retrofitSnapshot(pickIndex: number): HudSnapshot {
  return makeHudSnapshot({
    screen: 'combat',
    phase: 'RetrofitOffer',
    retrofitOffer: {
      active: true,
      pickIndex,
      pendingDrafts: 0,
      draftTotal: 1,
      options: [RETROFIT_IDS.slice(0, 3), []],
      confirmed: [false, false],
      rerollsRemaining: [1, 0],
      chosen: [null, null],
    },
  });
}

describe('retrofit picker (solo)', () => {
  it('crate header is 1-based on the pre-incremented pickIndex (no off-by-one)', () => {
    expect(retrofitCrateNumber(0)).toBe(1);
    expect(retrofitCrateNumber(1)).toBe(1);
    expect(retrofitCrateNumber(2)).toBe(2);
    const c = mount(createElement(RetrofitPickerOverlay, { snapshot: retrofitSnapshot(1), actions: mockActions() }));
    expect(c.querySelector('[data-testid="retrofit-crate"]')?.textContent).toContain('CRATE 1');
  });

  it('a pick or reroll submits once and never plays its own duplicate ui_confirm', () => {
    const actions = mockActions();
    const c = mount(createElement(RetrofitPickerOverlay, { snapshot: retrofitSnapshot(1), actions }));
    click(c, 'retrofit-option-1');
    click(c, 'retrofit-reroll');
    expect(actions.submitRetrofitAction).toHaveBeenNthCalledWith(1, 0, 'pick_1');
    expect(actions.submitRetrofitAction).toHaveBeenNthCalledWith(2, 0, 'reroll');
    expect(actions.playUiCue).not.toHaveBeenCalledWith('ui_confirm');
  });
});

describe('debrief', () => {
  it('SORTIE AGAIN restarts the last launch (keeps the Title starter weapon)', () => {
    const actions = mockActions();
    const snapshot = makeHudSnapshot({
      screen: 'combat',
      debrief: {
        outcome: 'victory',
        mode: 'solo',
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
    });
    const c = mount(createElement(DebriefOverlay, { snapshot, actions }));
    click(c, 'debrief-again');
    expect(actions.restartSortie).toHaveBeenCalledTimes(1);
    expect(actions.startSortie).not.toHaveBeenCalled();
  });
});

describe('combat pilot panel shows the ACTIVE run loadout', () => {
  it('weapon / evolution / secondary come from the live pilot snapshot, not the saved Hangar loadout', () => {
    const base = makeHudSnapshot();
    const live: PilotHudSnapshot = {
      ...base.pilots[0],
      activeWeaponId: 'wpn_flame',
      activeEvolutionId: null,
      secondaryWeaponId: null,
    };
    const snapshot = makeHudSnapshot({
      screen: 'combat',
      pilots: [live, base.pilots[1]],
      saveV3: {
        ...base.saveV3,
        p1Loadout: { ...base.saveV3.p1Loadout, primaryWeaponId: 'wpn_beam', secondaryWeaponId: 'wpn_spread' },
      },
    });
    const c = mount(createElement(CombatFrame, { snapshot, actions: mockActions(), canvasMountRef: { current: null } }));
    expect(c.querySelector('[data-testid="hud-weapon-p1"]')?.textContent).toBe(WEAPON_SHORT.wpn_flame);
    const panel = c.querySelector<HTMLElement>('[data-testid="hud-loadout-p1"]');
    expect(panel?.dataset['weapon']).toBe('wpn_flame');
    expect(panel?.textContent).not.toContain('NO SECONDARY');
    expect(panel?.textContent).not.toContain('2ND');
    expect(panel?.textContent).not.toContain(WEAPON_SHORT.wpn_beam);
  });

  it('hangar tags expose only airframe + avionics; avionics row also follows live cooldown', () => {
    const save = makeHudSnapshot().save;
    const tags = pilotPanelHangarTags(save.p1Loadout);
    expect(Object.keys(tags).sort()).toEqual(['airframeId', 'avionicsFitted']);
    expect(tags.airframeId).toBe(save.p1Loadout.airframeId);
    const none = { ...tags, avionicsFitted: false };
    expect(showAvionicsRow({ avionicsCooldownRemaining: 0 }, none)).toBe(false);
    expect(showAvionicsRow({ avionicsCooldownRemaining: 30 }, none)).toBe(true);
    expect(showAvionicsRow({ avionicsCooldownRemaining: 0 }, { ...tags, avionicsFitted: true })).toBe(true);
  });
});

describe('HUD weapon tier telemetry (v0.4)', () => {
  const frame = (level: 1 | 2 | 3 | 4 | 5 | 6, pProgress: number, tick: number) => {
    const base = makeHudSnapshot();
    const p1: PilotHudSnapshot = { ...base.pilots[0], activeWeaponId: 'wpn_spread', weaponLevel: level, maxWeaponLevel: 6, pProgress };
    return createElement(CombatFrame, {
      snapshot: makeHudSnapshot({ screen: 'combat', tick, pilots: [p1, base.pilots[1]] }),
      actions: mockActions(),
      canvasMountRef: { current: null },
    });
  };
  const q = (c: HTMLElement, id: string) => c.querySelector<HTMLElement>(`[data-testid="${id}"]`);

  it('P pips match the icons needed for the next tier, with proportional overdrive, LV N · x/y tag, and next-level hint', () => {
    const c = mount(frame(2, 1, 100));
    const pips = q(c, 'hud-p-progress-p1');
    expect(pips?.dataset['need']).toBe(String(pIconsRequiredForNextTier(2)));
    expect(pips?.querySelectorAll('.fs-pips i')).toHaveLength(pIconsRequiredForNextTier(2));
    expect(q(c, 'hud-power-tag-p1')?.textContent).toBe('LV 2 · 1/2');
    expect(q(c, 'hud-overdrive-p1')?.textContent).toBe('+5%');
    expect(q(c, 'hud-next-p1')?.textContent).toMatch(/^NEXT: \d+-WAY · \d+ P$/);
    expect(q(c, 'hud-weapon-p1')?.textContent).toBe(WEAPON_SHORT.wpn_spread);
  });

  it('flashes a level-up delta badge when the tier rises, and clears on restart', () => {
    const c = mount(frame(1, 0, 100));
    expect(q(c, 'hud-levelup-p1')).toBeNull();
    act(() => root?.render(frame(2, 0, 101)));
    expect(q(c, 'hud-levelup-p1')?.textContent).toContain('LV1→2 · 5-WAY · +61%');
    act(() => root?.render(frame(2, 0, 0)));
    expect(q(c, 'hud-levelup-p1')).toBeNull();
  });

  it('MAX tier (Lv 6) hides the next-tier pips/hint and shows MAX · OC x/3 counter + live DODGE pill when focused', () => {
    const base = makeHudSnapshot();
    const p1: PilotHudSnapshot = {
      ...base.pilots[0],
      activeWeaponId: 'wpn_spread',
      weaponLevel: 6,
      maxWeaponLevel: 6,
      pProgress: 2,
      focusHeld: true,
      build: { ...base.pilots[0].build, surplusPCount: 2, surplusPTarget: 3 },
    };
    const c = mount(
      createElement(CombatFrame, {
        snapshot: makeHudSnapshot({ screen: 'combat', tick: 50, pilots: [p1, base.pilots[1]] }),
        actions: mockActions(),
        canvasMountRef: { current: null },
      }),
    );
    expect(q(c, 'hud-p-progress-p1')).toBeNull();
    expect(q(c, 'hud-next-p1')).toBeNull();
    expect(q(c, 'hud-pom-p1')?.textContent).toContain('MAX · OC 2/3');
    expect(q(c, 'hud-power-tag-p1')?.textContent).toBe('MAX · OC 2/3');
    expect(q(c, 'hud-pilot-p1')?.dataset['focus']).toBe('on');
    // v0.6 Precision Dodge: the pill keeps its `hud-focus-p1` testId + `data-focus` but reads DODGE (zero weapon FOCUS copy).
    expect(q(c, 'hud-focus-p1')?.textContent).toContain('DODGE');
    expect(q(c, 'hud-focus-p1')?.textContent).not.toContain('FOCUS');
  });

  it('v0.5 HUD: renders Flamer Hammers, Sponsor counts, S5 Chilled/Crosswind debuffs, reduced-flash/CVD attributes, and audioAlertBanners captions', () => {
    const base = makeHudSnapshot({ screen: 'combat' });
    const p1: PilotHudSnapshot = {
      ...base.pilots[0],
      activeWeaponId: 'wpn_flamer',
      weaponLevel: 6,
      maxWeaponLevel: 6,
      pProgress: 1,
      boons: [
        { boonId: 'boon_inferno_cinder_shots', rarity: 'rare', rank: 2 },
        { boonId: 'boon_volt_static_arc', rarity: 'common', rank: 1 },
      ],
      build: {
        ...base.pilots[0].build,
        hammers: [
          { weaponId: 'wpn_flamer', hammerId: 'ham1_flamer_hydra_sweep' },
          { weaponId: 'wpn_flamer', hammerId: 'ham2_flamer_dragon_focus' },
        ],
        sponsorCounts: { inferno: 1, volt: 1 },
        totalBoons: 2,
        surplusPCount: 1,
        surplusPTarget: 3,
        chilled: true,
        chillTicks: 90,
        windDir: 1,
      },
    };
    const snap = makeHudSnapshot({
      screen: 'combat',
      pilots: [p1, base.pilots[1]],
      banner: { kind: 'boss_warning', headline: 'WARNING!', subtitle: 'BOSS APPROACHING', ticksRemaining: 120, totalTicks: 150 },
      saveV3: {
        ...base.saveV3,
        settings: {
          ...base.saveV3.settings,
          reducedFlash: true,
          colorBlindMode: 'deuteranopia',
          audioAlertBanners: true,
        },
      },
    });
    const c = mount(createElement(CombatFrame, { snapshot: snap, actions: mockActions(), canvasMountRef: { current: null } }));
    const rootEl = q(c, 'combat-frame');
    expect(rootEl?.dataset['reducedFlash']).toBe('on');
    expect(rootEl?.dataset['cvd']).toBe('deuteranopia');
    expect(q(c, 'hud-weapon-p1')?.textContent).toBe('FLAMER');
    expect(q(c, 'hud-hammers-p1')?.textContent).toContain('HYDRA');
    expect(q(c, 'hud-sponsors-p1')?.textContent).toContain('INF 1');
    expect(q(c, 'hud-sponsors-p1')?.textContent).toContain('VLT 1');
    expect(q(c, 'hud-chilled-p1')?.textContent).toContain('CHILLED');
    expect(q(c, 'hud-wind-p1')?.textContent).toContain('CROSSWIND');
    expect(q(c, 'hud-banner')?.textContent).toContain('WARNING!');
    expect(q(c, 'hud-audio-caption')?.textContent).toContain('[KLAXON]');

    // Turning audioAlertBanners off suppresses the caption pill cleanly.
    const quietSnap = {
      ...snap,
      saveV3: { ...snap.saveV3, settings: { ...snap.saveV3.settings, audioAlertBanners: false } },
    };
    act(() => root?.render(createElement(CombatFrame, { snapshot: quietSnap, actions: mockActions(), canvasMountRef: { current: null } })));
    expect(q(c, 'hud-audio-caption')).toBeNull();
  });

  it('WT5A: CombatFrame renders dual-core BossStrip, dormant PH2 pills, Act mult/mode badges, Drop-In Lv 3 MAX, and Sector 6 sit-out banner', () => {
    const base = makeHudSnapshot({ screen: 'combat' });
    const p1: PilotHudSnapshot = { ...base.pilots[0], weaponLevel: 3, maxWeaponLevel: 3, pProgress: 0 };
    const p2: PilotHudSnapshot = { ...base.pilots[1], status: 'SittingOut', active: false };
    const snap = makeHudSnapshot({
      screen: 'combat',
      mode: 'coop',
      sectorId: 'sec_6_sky_citadel',
      sectorIndex: 5,
      sortieSelection: { kind: 'drop_in', act: 3 },
      pilots: [p1, p2],
      boss: {
        ...base.boss,
        active: true,
        bossId: 'boss_s6_otakebi',
        phaseIndex: 0,
        coreHpSub: 500,
        coreMaxHpSub: 1000,
        cores: [
          { id: 'boss_s4_twin_leviathan_core_l', hpPct: 50, armorActive: true },
          { id: 'boss_s4_twin_leviathan_core_r', hpPct: 75, armorActive: false },
        ],
        parts: [
          { id: 'boss_s4_twin_leviathan_core_l', label: 'CORE-L', role: 'core', armorGroup: 0, state: 'alive', hpPct: 50 },
          { id: 'boss_s4_twin_leviathan_core_r', label: 'CORE-R', role: 'core', armorGroup: 1, state: 'alive', hpPct: 75 },
          { id: 'boss_s6_otakebi_wing_fl', label: 'T-L', role: 'turret', armorGroup: 0, state: 'alive', hpPct: 100 },
          { id: 'boss_s6_otakebi_pylon_l', label: 'SP-L', role: 'hardpoint', armorGroup: 0, state: 'dormant', hpPct: 100, activeFromPhase: 1 },
        ],
        aliveHardpoints: 1,
        totalHardpoints: 2,
        armorActive: true,
      },
    });
    const c = mount(createElement(CombatFrame, { snapshot: snap, actions: mockActions(), canvasMountRef: { current: null } }));
    expect(q(c, 'boss-core-hp')).not.toBeNull();
    expect(q(c, 'boss-core-hp-1')).not.toBeNull();
    const dormant = c.querySelector('.fs-hardpoint.is-dormant');
    expect(dormant?.textContent).toContain('SP-L');
    expect(dormant?.textContent).toContain('PH2');
    expect(q(c, 'hud-act-mult')?.textContent).toContain('ACT III · 1.60×');
    expect(q(c, 'hud-mode-badge')?.textContent).toContain('DROP-IN · 50%');
    expect(q(c, 'hud-p-progress-p1')).toBeNull();
    expect(c.querySelector('[data-testid="hud-pilot-p1"] .fs-weapon-lv')?.textContent).toBe('MAX');
    expect(q(c, 'hud-sitout-p2')?.textContent).toBe('SITTING OUT · FINAL SECTOR');
  });
});
