// @vitest-environment jsdom
// Fire Sharker v0.7 — solo UI regressions: Refit Bay step numbering & single-command dispatch, Debrief
// RETRY, and the combat pilot panel reading the LIVE weapon-bound plane, tier telemetry, debuffs, boss
// strip and mode badges off the HudSnapshot (never any saved loadout).
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DebriefSummarySnapshot, GameActions, PilotHudSnapshot } from '@app/hudStore';
import { SYSTEM_MODULE_ORDER, isModuleEligibleForPlane, moduleMaskOf, type SystemModuleId } from '@content/systemModules';
import { WEAPON_FAMILIES_BY_WEAPON, type WeaponUpgradeId } from '@content/weaponUpgrades';
import { WEAPON_PLANES } from '@content/weaponPlanes';
import type { DraftAction, PilotRefitState, RefitOfferState } from '@content/v07SimTypes';
import { CombatFrame } from '@ui/hud/CombatFrame';
import { DebriefOverlay } from '@ui/overlays/DebriefOverlay';
import { DraftPickerOverlay } from '@ui/overlays/DraftPickerOverlay';
import { previewPilotStats, type RefitPilotInput } from '@ui/overlays/refitModel';
import { pIconsRequiredForNextTier } from '@sim/constants';
import { createHudFixture } from './hudFixture';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const noop = (): void => undefined;

function mockActions(): GameActions {
  return {
    startSortie: vi.fn(noop),
    selectWeapon: vi.fn(noop),
    resumeCheckpoint: vi.fn(noop),
    discardCheckpoint: vi.fn(noop),
    restartSortie: vi.fn(noop),
    abortToFlightDeck: vi.fn(noop),
    retrySectorLoad: vi.fn(noop),
    continueWithDegradedAssets: vi.fn(noop),
    openTitle: vi.fn(noop),
    setTouchMask: vi.fn(),
    setPaused: vi.fn(noop),
    submitDraftCommand: vi.fn(noop),
    setCoopMode: vi.fn(noop),
    swapCoopInputSources: vi.fn(noop),
    setCampaignMode: vi.fn(noop),
    setArcadePureDefault: vi.fn(noop),
    dismissUpgradeNotice: vi.fn(noop),
    exportReplayJson: vi.fn(() => null),
    downloadReplay: vi.fn(noop),
    toggleFullscreen: vi.fn(noop),
    unlockAudio: vi.fn(noop),
    updateSettings: vi.fn(noop),
    playUiCue: vi.fn(noop),
  };
}

function debriefFixture(): DebriefSummarySnapshot {
  return {
    outcome: 'victory',
    mode: 'solo',
    campaignMode: 'core',
    runKind: 'campaign',
    arcadePure: false,
    threatRank: 0,
    sortieSelection: { kind: 'campaign', threatRank: 0 },
    tick: 600,
    score: 5_000,
    finalStateHash: 1,
    bossDefeated: true,
    bossTimedOut: false,
    bossFullDismantled: false,
    sectorNoHit: false,
    trueClear: false,
    hasReplay: true,
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    sectorName: 'Emerald Foothills',
    kills: 3,
    grazes: 12,
    maxMedalChainBps: 0,
    peakWeaponLevel: 2,
    fullDismantles: 0,
    bossesCleared: ['boss_s1_colossus'],
    weapons: ['wpn_spread', null],
    builds: [{ pilot: 0, weaponId: 'wpn_spread', weaponLevel: 2, upgradeMask: 0, overhauls: [], modules: [] }],
    highScoreRank: 1,
    highScores: [{ score: 5_000, sector: 1, weaponId: 'wpn_spread', atIso: '2026-12-08T00:00:00.000Z' }],
    sectorClearTicks: [{ sectorId: 'sec_1_emerald_foothills', ticks: 600 }],
    bestSectorTicks: 600,
    campaignTicks: null,
    bestCampaignTicks: null,
    threatBadgesLit: 0,
    newThreatBadge: false,
    rewardsBanked: true,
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

const q = (c: HTMLElement, id: string): HTMLElement | null => c.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const click = (container: HTMLElement, testId: string): void => {
  const el = q(container, testId);
  if (!el) throw new Error(`missing ${testId}`);
  act(() => el.click());
};

/* ------------------------------------------------------------------ */
/* Refit Bay fixtures                                                  */
/* ------------------------------------------------------------------ */

const FLAK1: WeaponUpgradeId = WEAPON_FAMILIES_BY_WEAPON.wpn_spread[0]!.cards[0];
const BUCK1: WeaponUpgradeId = WEAPON_FAMILIES_BY_WEAPON.wpn_spread[1]!.cards[0];
const RICO1: WeaponUpgradeId = WEAPON_FAMILIES_BY_WEAPON.wpn_spread[2]!.cards[0];
const MODS3: SystemModuleId[] = SYSTEM_MODULE_ORDER.filter((m) => isModuleEligibleForPlane(m, 'wpn_spread')).slice(0, 3);

function pilotInput(modules: readonly SystemModuleId[], patch: Partial<RefitPilotInput> = {}): RefitPilotInput {
  return {
    weaponId: 'wpn_spread',
    upgradeMask: 0,
    modules,
    moduleMask: moduleMaskOf(modules),
    moduleRerollsRemaining: 1,
    status: 'Alive',
    combatStats: previewPilotStats('wpn_spread', modules),
    shieldCharges: 0,
    bombs: 0,
    ...patch,
  };
}

function refitState(patch: Partial<PilotRefitState> = {}): PilotRefitState {
  return { slotQueue: ['overhaul', 'module'], slotIndex: 0, overhaulOptions: [], moduleOptions: [], moduleRerollCount: 0, pendingSwapModuleId: null, ...patch };
}

function offerOf(p1: PilotRefitState): RefitOfferState {
  return { active: true, deferredCrateCount: 0, sectorIndex: 0, pickIndex: 0, pilots: [p1, refitState({ slotQueue: [], slotIndex: 0 })] };
}

function mountBay(offer: RefitOfferState, pilot: RefitPilotInput) {
  const onDraftAction = vi.fn<(pilot: 0 | 1, action: DraftAction) => void>();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(createElement(DraftPickerOverlay, { offer, pilots: [pilot, null], onDraftAction })));
  return { c: host, onDraftAction };
}

describe('Refit Bay (solo)', () => {
  it('pane header shows STEP n/N from the pre-incremented slotIndex (no off-by-one) and the stepper marks the active step', () => {
    const { c } = mountBay(offerOf(refitState({ slotIndex: 1, overhaulOptions: [FLAK1, BUCK1, RICO1], moduleOptions: MODS3 })), pilotInput([]));
    const pane = q(c, 'refit-pane-p1')!;
    expect(pane.querySelector('.fs-rb-progress')?.textContent).toBe('STEP 2/2');
    expect(pane.querySelector('.fs-rb-plane')?.textContent).toBe(WEAPON_PLANES.wpn_spread.displayName.toUpperCase());
    expect(pane.querySelector('.fs-rb-bays')?.textContent).toBe('BAYS 0/8');
    expect(c.querySelector('[data-step="overhaul"]')!.getAttribute('data-state')).toBe('done');
    expect(c.querySelector('[data-step="module"]')!.getAttribute('data-state')).toBe('active');
    expect(c.querySelector('.fs-rb-title')?.textContent).toBe('REFIT BAY');
    // slotIndex 0 with a 3-step queue reads STEP 1/3.
    const bay0 = mountBay(offerOf(refitState({ slotQueue: ['overhaul', 'module', 'crate_module'], overhaulOptions: [FLAK1, BUCK1, RICO1] })), pilotInput([]));
    expect(q(bay0.c, 'refit-pane-p1')!.querySelector('.fs-rb-progress')?.textContent).toBe('STEP 1/3');
    expect([...bay0.c.querySelectorAll('.fs-rb-step-chip')].map((e) => e.textContent)).toEqual(['[1 OVERHAUL]', '[2 MODULE]', '[3 CRATE]']);
  });

  it('a pick or a reroll submits exactly one command per pane identity and the bay itself never plays audio cues', () => {
    const pick = mountBay(offerOf(refitState({ slotIndex: 1, moduleOptions: MODS3 })), pilotInput([]));
    click(pick.c, 'refit-card-p1-1');
    click(pick.c, 'refit-card-p1-1');
    expect(pick.onDraftAction).toHaveBeenCalledTimes(1);
    expect(pick.onDraftAction).toHaveBeenCalledWith(0, 'pick_1');
    expect(pick.c.innerHTML).not.toMatch(/ui_confirm/);
    act(() => root!.unmount());
    root = null;
    host?.remove();
    host = null;

    const reroll = mountBay(offerOf(refitState({ slotIndex: 1, moduleOptions: MODS3 })), pilotInput([]));
    click(reroll.c, 'refit-reroll-p1');
    expect(reroll.onDraftAction).toHaveBeenCalledTimes(1);
    expect(reroll.onDraftAction).toHaveBeenCalledWith(0, 'reroll');
    expect(reroll.c.innerHTML).not.toMatch(/ui_confirm/);
  });

  it('the Overhaul step hides Reroll and shows family badges, rank pips & the capstone rim', () => {
    const ranks: WeaponUpgradeId[] = [FLAK1, BUCK1, WEAPON_FAMILIES_BY_WEAPON.wpn_spread[2]!.cards[2]];
    const { c } = mountBay(offerOf(refitState({ overhaulOptions: ranks })), pilotInput([]));
    expect(q(c, 'refit-reroll-p1')).toBeNull();
    expect(c.textContent).not.toMatch(/REROLL/);
    const cards = [...c.querySelectorAll('.fs-rb-card.is-overhaul')];
    expect(cards).toHaveLength(3);
    expect(cards[0]!.querySelector('.fs-rb-badge.is-family')!.textContent).toBe(WEAPON_FAMILIES_BY_WEAPON.wpn_spread[0]!.name);
    expect(cards[0]!.querySelectorAll('.fs-rb-pips i.is-on')).toHaveLength(1);
    expect(cards[2]!.querySelectorAll('.fs-rb-pips i.is-on')).toHaveLength(3);
    expect(cards[2]!.classList.contains('is-capstone')).toBe(true);
    expect(cards[2]!.textContent).toContain('CAPSTONE');
    for (const card of cards) expect(card.textContent).toMatch(/RANK [I]{1,3}/);
  });
});

describe('debrief', () => {
  it('RETRY restarts the last launch through restartSortie (never a bare startSortie)', () => {
    const actions = mockActions();
    const c = mount(createElement(DebriefOverlay, { snapshot: createHudFixture({ screen: 'combat', debrief: debriefFixture() }), actions }));
    expect(q(c, 'debrief-again')?.textContent).toContain('RETRY');
    click(c, 'debrief-again');
    expect(actions.restartSortie).toHaveBeenCalledTimes(1);
    expect(actions.startSortie).not.toHaveBeenCalled();
  });
});

describe('combat pilot panel shows the ACTIVE weapon-bound plane', () => {
  it('plane / tier / overhauls / modules come from the live pilot snapshot (there is no saved loadout to leak)', () => {
    const base = createHudFixture();
    const live: PilotHudSnapshot = {
      ...base.pilots[0],
      weaponId: 'wpn_flame',
      weaponLevel: 3,
      maxWeaponLevel: 6,
      upgradeMask: 0b000_000_011,
      modules: ['sys_thruster_afterburner'],
      moduleRerollsRemaining: 2,
    };
    const snapshot = createHudFixture({ screen: 'combat', pilots: [live, base.pilots[1]], profileV4: { ...base.profileV4, lastP1Weapon: 'wpn_beam' } });
    const c = mount(createElement(CombatFrame, { snapshot, actions: mockActions(), canvasMountRef: { current: null } }));
    expect(q(c, 'hud-plane-p1')?.textContent).toBe('TORCH BULWARK');
    expect(q(c, 'hud-plane-p1')?.getAttribute('title')).toBe('HG-9 Torch Bulwark');
    const panel = q(c, 'hud-loadout-p1');
    expect(panel?.dataset['weapon']).toBe('wpn_flame');
    expect(panel?.dataset['upgradeMask']).toBe(String(0b011));
    expect(q(c, 'hud-weapon-p1')?.textContent).toBe('ARMOR / BRAWLER');
    expect(c.textContent).not.toContain('PRISM LANCER'); // the profile's last plane never leaks in
    expect(q(c, 'hud-overhauls-p1')?.textContent).toContain('LANCE II'); // Refit v2: family 0 of the Torch is Lance
    expect(q(c, 'hud-modules-p1')?.textContent).toContain('MODULES 1/8');
    expect(q(c, 'hud-modules-p1')?.textContent).toContain('REROLL 2');
  });

  it('Arcade Pure hides the Overhaul / Module rows entirely and shows the afterburner ACTIVE row only while fitted or cooling', () => {
    const base = createHudFixture({ screen: 'combat', arcadePure: true });
    const withBurner: PilotHudSnapshot = { ...base.pilots[0], modules: ['sys_thruster_afterburner'], activeCooldownTicks: 0 };
    const c = mount(createElement(CombatFrame, { snapshot: { ...base, pilots: [withBurner, base.pilots[1]] }, actions: mockActions(), canvasMountRef: { current: null } }));
    expect(q(c, 'hud-overhauls-p1')).toBeNull();
    expect(q(c, 'hud-modules-p1')).toBeNull();
    expect(q(c, 'hud-active-p1')?.textContent).toContain('AFTERBURNER');
    expect(q(c, 'hud-active-p1')?.textContent).toContain('READY');
    // Cooling after the module was swapped out: the row stays until the cooldown expires.
    const cooling: PilotHudSnapshot = { ...base.pilots[0], modules: [], activeCooldownTicks: 90 };
    act(() => root!.render(createElement(CombatFrame, { snapshot: { ...base, pilots: [cooling, base.pilots[1]] }, actions: mockActions(), canvasMountRef: { current: null } })));
    expect(q(c, 'hud-active-p1')?.textContent).toContain('1.5s');
    const idle: PilotHudSnapshot = { ...base.pilots[0], modules: [], activeCooldownTicks: 0 };
    act(() => root!.render(createElement(CombatFrame, { snapshot: { ...base, pilots: [idle, base.pilots[1]] }, actions: mockActions(), canvasMountRef: { current: null } })));
    expect(q(c, 'hud-active-p1')).toBeNull();
  });
});

describe('HUD weapon tier telemetry', () => {
  const frame = (level: 1 | 2 | 3 | 4 | 5 | 6, pIconsInTier: number, tick: number, patch: Partial<PilotHudSnapshot> = {}) => {
    const base = createHudFixture();
    const p1: PilotHudSnapshot = { ...base.pilots[0], weaponId: 'wpn_spread', weaponLevel: level, maxWeaponLevel: 6, pIconsInTier, ...patch };
    return createElement(CombatFrame, {
      snapshot: createHudFixture({ screen: 'combat', tick, pilots: [p1, base.pilots[1]] }),
      actions: mockActions(),
      canvasMountRef: { current: null },
    });
  };

  it('P pips match the icons needed for the next tier, with LV N · x/y tag and next-level hint', () => {
    const c = mount(frame(2, 1, 100));
    const pips = q(c, 'hud-p-progress-p1');
    expect(pips?.dataset['need']).toBe(String(pIconsRequiredForNextTier(2)));
    expect(pips?.dataset['value']).toBe('1');
    expect(q(c, 'hud-power-tag-p1')?.textContent).toBe(`LV 2 · 1/${pIconsRequiredForNextTier(2)} P`);
    expect(q(c, 'hud-next-p1')?.textContent).toMatch(/^NEXT: \d+-WAY · \d+ P$/);
    expect(q(c, 'hud-weapon-p1')?.textContent).toBe('MOBILITY / SKIRMISHER');
    expect(q(c, 'hud-pilot-p1')?.querySelector('.fs-weapon-lv')?.textContent).toBe('Lv 2');
  });

  it('flashes a level-up delta badge when the tier rises, and clears on restart', () => {
    const c = mount(frame(1, 0, 100));
    expect(q(c, 'hud-levelup-p1')).toBeNull();
    act(() => root?.render(frame(2, 0, 101)));
    expect(q(c, 'hud-levelup-p1')?.textContent).toContain('LV1→2 · 5-WAY · +63%');
    act(() => root?.render(frame(2, 0, 0)));
    expect(q(c, 'hud-levelup-p1')).toBeNull();
  });

  it('MAX tier (Lv 6) hides the next-tier pips/hint and shows MAX · OC x/3 counter + live DODGE pill when focused', () => {
    const base = createHudFixture();
    const p1: PilotHudSnapshot = { ...base.pilots[0], weaponId: 'wpn_spread', weaponLevel: 6, maxWeaponLevel: 6, pIconsInTier: 0, focusHeld: true, autofireEnabled: true };
    const c = mount(
      createElement(CombatFrame, {
        snapshot: createHudFixture({ screen: 'combat', tick: 50, pilots: [p1, base.pilots[1]] }),
        actions: mockActions(),
        canvasMountRef: { current: null },
      }),
    );
    expect(q(c, 'hud-p-progress-p1')).not.toBeNull();
    expect(q(c, 'hud-power-tag-p1')?.textContent).toBe('LV 6 · MAX');
    expect(q(c, 'hud-next-p1')).toBeNull();
    expect(q(c, 'hud-pilot-p1')?.dataset['focus']).toBe('on');
    // v0.6 Precision Dodge: the pill keeps its `hud-focus-p1` testId + `data-focus` but reads DODGE (zero weapon FOCUS copy).
    expect(q(c, 'hud-focus-p1')?.textContent).toContain('DODGE');
    expect(q(c, 'hud-focus-p1')?.textContent).not.toContain('FOCUS');
    expect(q(c, 'hud-auto-p1')?.textContent).toContain('AUTO');
  });

  it('renders Flamer Overhaul pills, System Modules, S5 Chilled/Crosswind debuffs, reduced-flash/CVD attributes, and audioAlertBanners captions', () => {
    const base = createHudFixture({ screen: 'combat' });
    const p1: PilotHudSnapshot = {
      ...base.pilots[0],
      weaponId: 'wpn_flamer',
      weaponLevel: 6,
      maxWeaponLevel: 6,
      pIconsInTier: 0,
      upgradeMask: 0b001_100_010, // DRAGON II · HYDRA III · NOVA I (Refit v2 order: Dragon / Hydra / Nova)
      modules: ['sys_util_medal_tractor'],
      chilled: true,
      chillTicks: 90,
      windDir: 1,
    };
    const snap = createHudFixture({
      screen: 'combat',
      pilots: [p1, base.pilots[1]],
      banner: { kind: 'boss_warning', headline: 'WARNING!', subtitle: 'BOSS APPROACHING', ticksRemaining: 120, totalTicks: 150 },
      profileV4: { ...base.profileV4, settings: { ...base.settings, reducedFlash: true, colorBlindMode: 'deuteranopia', audioAlertBanners: true } },
    });
    const c = mount(createElement(CombatFrame, { snapshot: snap, actions: mockActions(), canvasMountRef: { current: null } }));
    const rootEl = q(c, 'combat-frame');
    expect(rootEl?.dataset['reducedFlash']).toBe('on');
    expect(rootEl?.dataset['cvd']).toBe('deuteranopia');
    expect(q(c, 'hud-plane-p1')?.textContent).toBe('FIRE SHARK');
    expect(q(c, 'hud-overhauls-p1')?.textContent).toContain('HYDRA III');
    expect(q(c, 'hud-overhauls-p1')?.textContent).toContain('NOVA I');
    expect(q(c, 'hud-overhauls-p1')?.textContent).toContain('DRAGON II');
    expect(q(c, 'hud-overhauls-p1')?.querySelector('.is-capstone')?.textContent).toContain('HYDRA III');
    expect(q(c, 'hud-modules-p1')?.textContent).toContain('MODULES 1/8');
    expect(q(c, 'hud-module-count-p1')?.textContent).toBe('MODULES 1/8');
    expect(q(c, 'hud-chilled-p1')?.textContent).toContain('CHILLED');
    expect(q(c, 'hud-wind-p1')?.textContent).toContain('CROSSWIND');
    expect(q(c, 'hud-banner')?.textContent).toContain('WARNING!');
    expect(q(c, 'hud-audio-caption')?.textContent).toContain('[KLAXON]');
    expect(c.querySelectorAll('[data-testid="hud-audio-caption"]')).toHaveLength(1);

    // Turning audioAlertBanners off suppresses the caption pill cleanly.
    const quietSnap = { ...snap, profileV4: { ...snap.profileV4, settings: { ...snap.profileV4.settings, audioAlertBanners: false } } };
    act(() => root?.render(createElement(CombatFrame, { snapshot: quietSnap, actions: mockActions(), canvasMountRef: { current: null } })));
    expect(q(c, 'hud-audio-caption')).toBeNull();
    expect(q(c, 'hud-banner')?.textContent).toContain('WARNING!'); // the visual banner stays
  });

  it('WT5A: CombatFrame renders dual-core BossStrip, dormant PH2 pills, Drop-In mode badge, Lv 3 MAX and the Sector 6 sit-out banner', () => {
    const base = createHudFixture({ screen: 'combat' });
    const p1: PilotHudSnapshot = { ...base.pilots[0], weaponLevel: 3, maxWeaponLevel: 3, pIconsInTier: 0 };
    const p2: PilotHudSnapshot = { ...base.pilots[1], status: 'SittingOut', active: false };
    const snap = createHudFixture({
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
    expect(q(c, 'hud-mode-badge')?.textContent).toContain('DROP-IN · ACT 3');
    expect(q(c, 'hud-p-progress-p1')?.getAttribute('data-need')).toBe('0');
    expect(c.querySelector('[data-testid="hud-pilot-p1"] .fs-weapon-lv')?.textContent).toBe('MAX');
    expect(q(c, 'hud-sitout-p2')?.textContent).toBe('SITTING OUT · REJOINS NEXT SECTOR');
    expect(q(c, 'hud-sector')?.textContent).toBe('06');
    expect(q(c, 'hud-extends')).not.toBeNull();
  });
});
