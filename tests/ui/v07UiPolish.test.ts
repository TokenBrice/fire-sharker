// @vitest-environment jsdom
// Fire Sharker v0.7 — Phase 5B UI polish regressions.
//
//  1. Zero retired vocabulary (`Salvage`, `Hangar`, `Pom`, `Boon`, `Hammer`, `Mirror`, `Livery`, `Contract`,
//     `Blueprint`, `Retrofit`) anywhere in the rendered markup — copy, class names, test ids and icon names —
//     across the Flight Deck, combat HUD, Pause, Debrief, Options / Controls and the Refit Bay.
//  2. Stylesheets: 11 px font floor and no dead Hangar-era selectors.
//  3. Flight Deck: full-width `CODE · PILLAR` line, P1/P2 cursor tags in the visual well, "My Last Build" indicators.
//  4. Classic 10-Stage wording (STAGE vs SECTOR) on the HUD, Pause and Debrief + the CLASSIC HUD badge.
//  5. Debrief full-width build row (2P worst case fits 1280×720), capstone / rank chips; Pause Arcade Pure state.
//  6. SWAP bay tiles lead with what replacing that bay costs.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DebriefSummarySnapshot, GameActions, HudSnapshot, PilotBuildSummary } from '@app/hudStore';
import type { ProfileSaveV4 } from '@content/saveTypes';
import { SYSTEM_MODULE_ORDER, isModuleEligibleForPlane, moduleMaskOf, type SystemModuleId } from '@content/systemModules';
import type { WeaponId } from '@content/types';
import type { PilotRefitState, RefitOfferState } from '@content/v07SimTypes';
import { WEAPON_PLANES, WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { WEAPON_FAMILIES_BY_WEAPON, type WeaponUpgradeId } from '@content/weaponUpgrades';
import { practiceBuildLabel } from '@ui/buildModel';
import { COMBAT_CONTROL_LABELS, sortieModeTag, stageWord } from '@ui/format';
import { CombatFrame } from '@ui/hud/CombatFrame';
import { Icon } from '@ui/kit';
import { DebriefOverlay } from '@ui/overlays/DebriefOverlay';
import { DraftPickerOverlay } from '@ui/overlays/DraftPickerOverlay';
import { COMBAT_CONTROLS, ControlsOverlay, OptionsOverlay } from '@ui/overlays/OptionsOverlay';
import { PauseOverlay } from '@ui/overlays/PauseOverlay';
import { WeaponSelectOverlay } from '@ui/overlays/WeaponSelectOverlay';
import { previewPilotStats, swapBayHeadline, swapBayViews, type RefitPilotInput, type StatDeltaView, type StatKey } from '@ui/overlays/refitModel';
import { createHudFixture, createPilotHudFixture } from './hudFixture';

/** Retired v0.6 meta vocabulary — must never reach the rendered UI (copy, classes, ids or icons). */
const RETIRED = /salvage|hangar|\bpoms?\b|boon|hammer|mirror|liver(?:y|ies)|contract|blueprint|retrofit/i;

const STYLES_DIR = resolve(__dirname, '../../src/ui/styles');
const ARCADE_CSS = readFileSync(resolve(STYLES_DIR, 'arcade.css'), 'utf8');
const REFIT_CSS = readFileSync(resolve(STYLES_DIR, 'refitBay.css'), 'utf8');
const V8_CSS = readFileSync(resolve(STYLES_DIR, 'v8cabinet.css'), 'utf8');

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function unmount(): void {
  root?.unmount();
  host?.remove();
  root = null;
  host = null;
}

afterEach(async () => {
  await act(async () => unmount());
  vi.restoreAllMocks();
});

function mount(node: ReturnType<typeof createElement>): HTMLDivElement {
  if (root) act(unmount);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}

function rerender(node: ReturnType<typeof createElement>): void {
  act(() => root!.render(node));
}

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

const q = (c: ParentNode, id: string): HTMLElement | null => c.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const byId = (c: ParentNode, id: string): HTMLElement => {
  const el = q(c, id);
  if (el === null) throw new Error(`missing [data-testid="${id}"]`);
  return el;
};
const click = (c: ParentNode, id: string): void => {
  act(() => byId(c, id).click());
};

const ALL_BOSSES = [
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
] as const;

/** Every Flight Deck gate open + a saved Boss Practice build for the Fire Shark. */
function veteranProfile(patch: Partial<ProfileSaveV4> = {}): ProfileSaveV4 {
  const base = createHudFixture().profileV4;
  return {
    ...base,
    lastP1Weapon: 'wpn_flamer',
    reachedBossIds: [...ALL_BOSSES],
    clearedBossIds: [...ALL_BOSSES],
    maxThreatClearedByPlane: { wpn_seeker: 5, wpn_beam: 3, wpn_spread: 0, wpn_flamer: 1, wpn_flame: -1, wpn_chakram: 0 },
    clearedCampaignPlanes: ['wpn_seeker', 'wpn_beam', 'wpn_spread', 'wpn_flamer'],
    practiceSnapshots: {
      wpn_flamer: {
        weaponId: 'wpn_flamer',
        weaponLevel: 6,
        upgradeMask: 0b001_001_011,
        modules: ['sys_hull_reactive_armor', 'sys_focus_knife_edge', 'sys_focus_tractor', 'sys_warhead_demolition', 'sys_tac_salvage_rig'],
      },
    },
    ...patch,
  };
}

function cardsOf(weaponId: WeaponId, picks: readonly (readonly [number, number])[]): WeaponUpgradeId[] {
  return picks.map(([family, rank]) => WEAPON_FAMILIES_BY_WEAPON[weaponId][family]!.cards[rank]!);
}

function eligible(weaponId: WeaponId): SystemModuleId[] {
  return SYSTEM_MODULE_ORDER.filter((m) => isModuleEligibleForPlane(m, weaponId));
}

/** Worst-case Debrief build: 5 Overhauls (incl. a Capstone) + 6 Modules (1 Active). */
function maxBuild(pilot: 0 | 1, weaponId: WeaponId): PilotBuildSummary {
  const overhauls = cardsOf(weaponId, [
    [0, 0],
    [0, 1],
    [0, 2],
    [2, 0],
    [2, 1],
  ]);
  return { pilot, weaponId, weaponLevel: 6, upgradeMask: 0b011_000_111, overhauls, modules: ['sys_active_afterburner', ...eligible(weaponId).filter((m) => !m.startsWith('sys_active_')).slice(0, 5)] };
}

function debriefFixture(patch: Partial<DebriefSummarySnapshot> = {}): DebriefSummarySnapshot {
  return {
    outcome: 'victory',
    mode: 'solo',
    campaignMode: 'core',
    runKind: 'campaign',
    arcadePure: false,
    threatRank: 0,
    sortieSelection: { kind: 'campaign', threatRank: 0 },
    tick: 3_600,
    score: 42_000,
    finalStateHash: 0xdeadbeef,
    bossDefeated: true,
    bossTimedOut: false,
    bossFullDismantled: true,
    sectorNoHit: true,
    trueClear: false,
    hasReplay: true,
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    sectorName: 'Emerald Foothills',
    kills: 87,
    grazes: 140,
    maxMedalChainBps: 12_500,
    peakWeaponLevel: 6,
    fullDismantles: 1,
    bossesCleared: ['boss_s1_colossus'],
    weapons: ['wpn_flamer', null],
    builds: [maxBuild(0, 'wpn_flamer')],
    highScoreRank: 1,
    highScores: [{ score: 42_000, sector: 1, weaponId: 'wpn_flamer', atIso: '2026-12-08T00:00:00.000Z' }],
    sectorClearTicks: [{ sectorId: 'sec_1_emerald_foothills', ticks: 3_600 }],
    bestSectorTicks: 3_600,
    campaignTicks: null,
    bestCampaignTicks: null,
    threatBadgesLit: 4,
    newThreatBadge: true,
    rewardsBanked: true,
    ...patch,
  };
}

function combatSnap(patch: Partial<HudSnapshot> = {}): HudSnapshot {
  return createHudFixture({
    screen: 'combat',
    pilots: [
      createPilotHudFixture(0, { weaponId: 'wpn_flamer', weaponLevel: 6, upgradeMask: 0b100_001_011, modules: ['sys_active_afterburner', 'sys_focus_knife_edge'] }),
      createPilotHudFixture(1, { weaponId: 'wpn_seeker', status: 'Alive', active: true, weaponLevel: 4 }),
    ],
    ...patch,
  });
}

function refitPilot(weaponId: WeaponId, modules: readonly SystemModuleId[], patch: Partial<RefitPilotInput> = {}): RefitPilotInput {
  return {
    weaponId,
    upgradeMask: 0,
    modules,
    moduleMask: moduleMaskOf(modules),
    moduleRerollsRemaining: 1,
    status: 'Alive',
    combatStats: previewPilotStats(weaponId, modules),
    shieldCharges: 0,
    bombs: 0,
    ...patch,
  };
}

function refitState(patch: Partial<PilotRefitState> = {}): PilotRefitState {
  return {
    slotQueue: ['overhaul', 'module', 'crate_module'],
    slotIndex: 0,
    overhaulOptions: [],
    moduleOptions: [],
    moduleRerollCount: 0,
    pendingSwapModuleId: null,
    ...patch,
  };
}

/* ================================================================== */
/* 1. Zero retired vocabulary                                          */
/* ================================================================== */

describe('zero retired vocabulary in rendered markup (copy, classes, ids, icons)', () => {
  it('Flight Deck: solo + 2P across Campaign / Drop-In / Boss Practice with every gate, kit and checkpoint shown', () => {
    const actions = mockActions();
    const snap = createHudFixture({
      profileV4: veteranProfile(),
      upgradeNotice: 'Profile upgraded to v4.',
      runCheckpoint: {
        runId: 'run_polish',
        nextSectorId: 'sec_3_foundry_rail',
        sectorName: 'FOUNDRY RAIL CORRIDOR',
        sectorIndex: 2,
        campaignMode: 'core',
        mode: 'solo',
        weapons: ['wpn_flamer', null],
        threatRank: 0,
        arcadePure: false,
        savedAtIso: '2026-12-08T00:00:00.000Z',
      },
    });
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: snap, actions }));
    expect(q(c, 'checkpoint-row')).not.toBeNull();
    for (const kind of ['campaign', 'drop_in', 'boss_practice'] as const) {
      click(c, `sortie-type-${kind}`);
      expect(c.innerHTML, `solo ${kind}`).not.toMatch(RETIRED);
    }
    click(c, 'practice-last-build');
    expect(c.innerHTML).not.toMatch(RETIRED);
    rerender(createElement(WeaponSelectOverlay, { snapshot: { ...snap, mode: 'coop' }, actions }));
    for (const kind of ['campaign', 'drop_in', 'boss_practice'] as const) {
      click(c, `sortie-type-${kind}`);
      expect(c.innerHTML, `2P ${kind}`).not.toMatch(RETIRED);
    }
  });

  it('combat HUD + Pause: solo / 2P, Core / Classic, Refit build / Arcade Pure', () => {
    const actions = mockActions();
    for (const mode of ['solo', 'coop'] as const) {
      for (const campaignMode of ['core', 'classic'] as const) {
        for (const arcadePure of [false, true]) {
          const snap = combatSnap({ mode, campaignMode, arcadePure, paused: true, sectorIndex: 2, sectorId: campaignMode === 'classic' ? 'classic_s3' : 'sec_3_foundry_rail' });
          const c = mount(createElement(CombatFrame, { snapshot: snap, actions, canvasMountRef: { current: null } }, createElement(PauseOverlay, { snapshot: snap, actions })));
          expect(c.innerHTML, `${mode} ${campaignMode} pure=${arcadePure}`).not.toMatch(RETIRED);
          act(unmount);
        }
      }
    }
  });

  it('Debrief (solo + 2P worst-case builds), Options and Controls', () => {
    const actions = mockActions();
    const solo = mount(createElement(DebriefOverlay, { snapshot: createHudFixture({ screen: 'combat', debrief: debriefFixture() }), actions }));
    expect(solo.innerHTML.length).toBeGreaterThan(500);
    expect(solo.innerHTML).not.toMatch(RETIRED);
    rerender(
      createElement(DebriefOverlay, {
        snapshot: createHudFixture({
          screen: 'combat',
          debrief: debriefFixture({ mode: 'coop', weapons: ['wpn_flamer', 'wpn_beam'], builds: [maxBuild(0, 'wpn_flamer'), maxBuild(1, 'wpn_beam')] }),
        }),
        actions,
      }),
    );
    expect(solo.innerHTML).not.toMatch(RETIRED);
    rerender(createElement(OptionsOverlay, { snapshot: createHudFixture(), actions, onClose: noop }));
    expect(solo.innerHTML).not.toMatch(RETIRED);
    rerender(createElement(ControlsOverlay, { actions, onClose: noop, coop: true, swapped: false }));
    expect(solo.innerHTML).not.toMatch(RETIRED);
  });

  it('Refit Bay: overhaul, module and SWAP steps in 2P', () => {
    const shark = eligible('wpn_flamer').slice(0, 8);
    const offer: RefitOfferState = {
      active: true,
      deferredCrateCount: 1,
      sectorIndex: 2,
      pickIndex: 4,
      pilots: [
        refitState({ slotIndex: 1, moduleOptions: ['sys_hull_heavy_plating', 'sys_warhead_split_charges', 'sys_tac_point_defense'], pendingSwapModuleId: 'sys_hull_heavy_plating' }),
        refitState({ slotIndex: 0, overhaulOptions: cardsOf('wpn_beam', [[0, 0], [1, 0], [2, 0]]) }),
      ],
    };
    const c = mount(
      createElement(DraftPickerOverlay, { offer, pilots: [refitPilot('wpn_flamer', shark), refitPilot('wpn_beam', [])], onDraftAction: noop }),
    );
    expect(q(c, 'refit-swap-p1')).not.toBeNull();
    expect(c.innerHTML).not.toMatch(RETIRED);
  });

  it('the icon set carries no retired glyphs (`overhaul` replaces `hammer`)', () => {
    const c = mount(createElement(Icon, { name: 'overhaul', size: 12 }));
    expect(c.querySelector('svg.fs-icon')).not.toBeNull();
    const kitSrc = readFileSync(resolve(__dirname, '../../src/ui/kit.tsx'), 'utf8');
    const icons = kitSrc.slice(kitSrc.indexOf('const ICONS = {'), kitSrc.indexOf('} as const;', kitSrc.indexOf('const ICONS = {')));
    expect(icons).not.toMatch(/^\s{2}(hammer|hangar|craft|wingman|duo):/m);
  });
});

/* ================================================================== */
/* 2. Stylesheets                                                      */
/* ================================================================== */

describe('stylesheets', () => {
  const pxFonts = (css: string): number[] => {
    const out: number[] = [];
    for (const m of css.matchAll(/font(?:-size)?\s*:\s*([^;]+);/g)) {
      for (const px of m[1]!.matchAll(/(?<![\w.-])(\d+(?:\.\d+)?)px/g)) {
        // `font: 700 11px/1.2 …` — the line-height is unitless; only `<n>px` sizes are collected.
        out.push(Number(px[1]));
      }
    }
    return out;
  };

  it('every literal px font size is ≥ 11 px (arcade.css + refitBay.css)', () => {
    const sizes = [...pxFonts(ARCADE_CSS), ...pxFonts(REFIT_CSS)];
    expect(sizes.length).toBeGreaterThan(50);
    expect(sizes.filter((n) => n < 11)).toEqual([]);
  });

  it('the type-scale floor token is 11 px and cobalt 6-card Flight Deck rules are wired', () => {
    const tokens = readFileSync(resolve(STYLES_DIR, 'tokens.css'), 'utf8');
    expect(tokens).toMatch(/--t-micro:\s*11px;/);
    expect(tokens).toMatch(/--cobalt:\s*#4294ff;/);
    expect(ARCADE_CSS).toMatch(/grid-template-columns:\s*repeat\(6,\s*minmax\(0,\s*1fr\)\)/);
    expect(V8_CSS).toMatch(/\.fs-v8ui \.hue-cobalt\s*\{[^}]*--hue:\s*var\(--cobalt,\s*#4294ff\)/);
    expect(V8_CSS).toMatch(/\.fs-v8ui \.fs-fd-deck\s*\{[^}]*repeat\(6,\s*minmax\(0,\s*1fr\)\)/);
  });

  it('no dead Hangar-era selectors survive', () => {
    for (const css of [ARCADE_CSS, REFIT_CSS]) {
      const selectors = css.replace(/\/\*[\s\S]*?\*\//g, '').match(/[^{}]+(?=\{)/g) ?? [];
      const bad = selectors.filter((sel) =>
        /\.(?:fs-)?(?:hangar|salvage|pom|hammer|sponsor|bp-|blueprint|exchange|funnel|currency|cost|xp\b|evo-card|airframe-card|tier-cell|vbar|budget|retrofit|rf-)/.test(sel),
      );
      expect(bad).toEqual([]);
    }
  });
});

/* ================================================================== */
/* 3. Flight Deck                                                      */
/* ================================================================== */

describe('Flight Deck cards', () => {
  it('keep `CODE · PILLAR` as one full-width line with a hue-coded code (textContent unchanged)', () => {
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture(), actions: mockActions() }));
    for (const id of WEAPON_PLANE_ORDER) {
      const plane = WEAPON_PLANES[id];
      const card = byId(c, `plane-card-${id}`);
      const full = card.querySelector('.fs-wcard-full')!;
      expect(full.textContent, id).toBe(`${plane.code} · ${plane.pillarLabel.toUpperCase()}`);
      expect(full.querySelector('.fs-wcard-code')?.textContent, id).toBe(plane.code);
      expect(card.querySelector('.fs-wcard-head .fs-wcard-name')?.textContent).toBe(plane.callsign.toUpperCase());
    }
  });

  it('2P cursor tags sit in the visual well (never in the title row) and mark READY locks', () => {
    const actions = mockActions();
    const snap = createHudFixture({ mode: 'coop', profileV4: veteranProfile({ lastP1Weapon: 'wpn_seeker', lastP2Weapon: 'wpn_flame' }) });
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: snap, actions }));
    const p1Card = byId(c, 'plane-card-wpn_seeker');
    const p2Card = byId(c, 'plane-card-wpn_flame');
    expect(p1Card.querySelector('.fs-wcard-head .fs-plane-cursors')).toBeNull();
    expect(p1Card.querySelector('.fs-plane-visual .fs-plane-cursor.is-p1')?.textContent).toBe('P1');
    expect(p2Card.querySelector('.fs-plane-visual .fs-plane-cursor.is-p2')?.textContent).toBe('P2');
    click(c, 'p1-ready');
    expect(p1Card.querySelector('.fs-plane-cursor.is-p1.is-locked')?.textContent).toBe('P1 ✓');
  });

  it('"My Last Build": toggle summarises the saved build, cards swap the kit line for it, saved planes are tagged', () => {
    const profile = veteranProfile();
    const snap = practiceBuildLabel(profile.practiceSnapshots.wpn_flamer!);
    expect(snap).toBe('LV 6 · 4 OVH · 5 MOD');
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ profileV4: profile }), actions: mockActions() }));
    click(c, 'sortie-type-boss_practice');

    const toggle = byId(c, 'practice-last-build');
    expect(toggle.textContent).toBe(`MY LAST BUILD OFF · ${snap}`);
    expect(byId(c, 'plane-card-wpn_flamer').getAttribute('data-saved-build')).toBe('true');
    expect(q(c, 'saved-build-wpn_flamer')?.textContent).toContain('SAVED');
    expect(q(c, 'saved-build-wpn_seeker')).toBeNull();
    // OFF: the focused plane flies its Doctrine Kit.
    expect(byId(c, 'plane-loadout-wpn_flamer').querySelector('[data-kind="kit"]')).not.toBeNull();

    click(c, 'practice-last-build');
    expect(toggle.textContent).toBe(`MY LAST BUILD ON · ${snap}`);
    const line = byId(c, 'plane-loadout-wpn_flamer').querySelector('[data-kind="last"]');
    expect(line?.textContent).toBe(`LAST BUILD · ${snap}`);
    expect(line?.classList.contains('is-last')).toBe(true);
  });

  it('"My Last Build" with no saved build for the plane falls back to the kit (toggle says NONE)', () => {
    const c = mount(
      createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ profileV4: veteranProfile({ lastP1Weapon: 'wpn_beam' }) }), actions: mockActions() }),
    );
    click(c, 'sortie-type-boss_practice');
    click(c, 'practice-last-build');
    expect(byId(c, 'practice-last-build').textContent).toBe('MY LAST BUILD ON · NONE');
    expect(byId(c, 'plane-loadout-wpn_beam').querySelector('[data-kind="kit"]')).not.toBeNull();
  });

  it('Saved-build tags only appear in Boss Practice (never in Campaign or Arcade Pure)', () => {
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ profileV4: veteranProfile() }), actions: mockActions() }));
    expect(q(c, 'saved-build-wpn_flamer')).toBeNull();
    const pure = mount(
      createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ profileV4: veteranProfile({ arcadePureDefault: true }) }), actions: mockActions() }),
    );
    act(() => byId(pure, 'sortie-type-boss_practice').click());
    expect(q(pure, 'saved-build-wpn_flamer')).toBeNull();
    expect(q(pure, 'practice-last-build')).toBeNull();
  });

  it('36-badge Threat counter and per-plane 6-cell rows read from maxThreatClearedByPlane (0/36..36/36)', () => {
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ profileV4: veteranProfile() }), actions: mockActions() }));
    // seeker 0..5 (6) + beam 0..3 (4) + spread 0 (1) + flamer 0..1 (2) + flame none (0) + chakram uncleared (0) = 13
    expect(byId(c, 'threat-badge-total').getAttribute('data-value')).toBe('13');
    expect(byId(c, 'threat-badge-total').textContent).toContain('13/36');
    expect(byId(c, 'threat-badges-wpn_seeker').querySelectorAll('.fs-plane-threat-cell.is-lit')).toHaveLength(6);
    expect(byId(c, 'threat-badges-wpn_flame').querySelectorAll('.fs-plane-threat-cell.is-lit')).toHaveLength(0);

    // Full 36/36 clear across all 6 planes
    const all36 = veteranProfile({
      clearedCampaignPlanes: [...WEAPON_PLANE_ORDER],
      maxThreatClearedByPlane: { wpn_seeker: 5, wpn_beam: 5, wpn_spread: 5, wpn_flamer: 5, wpn_flame: 5, wpn_chakram: 5 },
    });
    rerender(createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ profileV4: all36 }), actions: mockActions() }));
    expect(byId(c, 'threat-badge-total').getAttribute('data-value')).toBe('36');
    expect(byId(c, 'threat-badge-total').textContent).toContain('36/36');
    expect(byId(c, 'threat-badges-wpn_chakram').querySelectorAll('.fs-plane-threat-cell.is-lit')).toHaveLength(6);
  });
});

/* ================================================================== */
/* 4. Classic 10-Stage wording                                         */
/* ================================================================== */

describe('Classic 10-Stage labels', () => {
  it('stageWord / sortieModeTag', () => {
    expect(stageWord('classic')).toBe('STAGE');
    expect(stageWord('core')).toBe('SECTOR');
    expect(sortieModeTag({ kind: 'campaign', threatRank: 3 }, 'classic', false)).toBe('CLASSIC · THREAT 3');
    expect(sortieModeTag({ kind: 'campaign', threatRank: 0 }, 'core', true)).toBe('CORE · THREAT 0 · ARCADE PURE');
    expect(sortieModeTag({ kind: 'drop_in', act: 2 }, 'core', false)).toBe('DROP-IN ACT II');
    expect(sortieModeTag({ kind: 'boss_practice', phase: 2, weaponLevel: 6 }, 'core', false)).toBe('BOSS PRACTICE · PH2 · LV 6');
  });

  it('HUD: CLASSIC n/10 badge + STAGE readouts; Core shows neither', () => {
    const actions = mockActions();
    const classic = combatSnap({ campaignMode: 'classic', sectorId: 'classic_s3', sectorIndex: 2, sectorName: 'Azure Archipelago' });
    const c = mount(createElement(CombatFrame, { snapshot: classic, actions, canvasMountRef: { current: null } }));
    expect(byId(c, 'hud-classic-badge').textContent).toBe('CLASSIC · 3/10');
    expect(byId(c, 'hud-sector').closest('.fs-readout')?.textContent).toContain('STAGE');
    // v0.8 merge (zero vertical chrome, D11): no idle strip over the playfield; the STAGE number and the stage
    // name live in the wing ScoreBlock instead.
    expect(c.querySelector('.fs-boss-strip')).toBeNull();
    expect(byId(c, 'hud-sector').closest('.fs-readout')?.textContent).toContain('03');
    expect(c.querySelector('.fs-wing .fs-sector-name')?.textContent).toBe('AZURE ARCHIPELAGO');
    expect(q(c, 'hud-mode-badge')).toBeNull();

    rerender(createElement(CombatFrame, { snapshot: combatSnap(), actions, canvasMountRef: { current: null } }));
    expect(q(c, 'hud-classic-badge')).toBeNull();
    expect(c.querySelector('.fs-boss-strip')).toBeNull();
    expect(byId(c, 'hud-sector').closest('.fs-readout')?.textContent).toContain('SECTOR');
    expect(byId(c, 'hud-sector').closest('.fs-readout')?.textContent).toContain('01');
  });

  it('Pause: STAGE tile + CLASSIC sortie tag in the kicker', () => {
    const actions = mockActions();
    const snap = combatSnap({ paused: true, campaignMode: 'classic', sectorId: 'classic_s7', sectorIndex: 6, sectorName: 'Iron Gorge' });
    const c = mount(createElement(PauseOverlay, { snapshot: snap, actions }));
    expect(byId(c, 'pause-stage-label').textContent).toBe('STAGE');
    expect(byId(c, 'pause-kicker').textContent).toBe('SORTIE HOLD · SOLO · CLASSIC · THREAT 0');
    rerender(createElement(PauseOverlay, { snapshot: combatSnap({ paused: true }), actions }));
    expect(byId(c, 'pause-stage-label').textContent).toBe('SECTOR');
  });

  it('Debrief: STAGE CLEARED / STAGE NO-HIT / BEST STAGE in Classic', () => {
    const c = mount(
      createElement(DebriefOverlay, {
        snapshot: createHudFixture({ screen: 'combat', debrief: debriefFixture({ campaignMode: 'classic', sectorId: 'classic_s2', sectorIndex: 1 }) }),
        actions: mockActions(),
      }),
    );
    expect(byId(c, 'debrief-outcome').textContent).toBe('STAGE CLEARED!');
    expect(byId(c, 'debrief-nohit').textContent).toContain('STAGE NO-HIT');
    expect(byId(c, 'debrief-best-sector').textContent).toContain('BEST STAGE');
  });
});

/* ================================================================== */
/* 5. Debrief build row & Pause Arcade Pure                            */
/* ================================================================== */

describe('Debrief build summary', () => {
  it('sits full-width under telemetry + records; 2P pilots side by side with 5 Overhauls + 6 Modules each', () => {
    const c = mount(
      createElement(DebriefOverlay, {
        snapshot: createHudFixture({
          screen: 'combat',
          debrief: debriefFixture({ mode: 'coop', weapons: ['wpn_flamer', 'wpn_beam'], builds: [maxBuild(0, 'wpn_flamer'), maxBuild(1, 'wpn_beam')] }),
        }),
        actions: mockActions(),
      }),
    );
    const build = byId(c, 'debrief-build');
    expect(build.parentElement?.classList.contains('fs-debrief-body')).toBe(true);
    expect(build.classList.contains('is-coop')).toBe(true);
    for (const slot of ['p1', 'p2'] as const) {
      const row = byId(build, `debrief-build-${slot}`);
      expect(row.querySelectorAll('[data-testid="debrief-overhaul"]')).toHaveLength(5);
      expect(row.querySelectorAll('[data-testid="debrief-module"]')).toHaveLength(6);
      expect(row.textContent).toContain('5 OVERHAULS · BAYS 6/6');
      // Exactly one Capstone (rank III) per legal run, rendered as the filled amber chip.
      const caps = row.querySelectorAll('[data-testid="debrief-overhaul"].is-capstone');
      expect(caps).toHaveLength(1);
      expect(caps[0]!.getAttribute('data-rank')).toBe('3');
      expect(caps[0]!.querySelector('.fs-chip-rk')?.textContent).toBe('III');
    }
  });

  it('solo build row keeps the CSS-driven 4-column chip grid hook', () => {
    expect(ARCADE_CSS).toMatch(/\.fs-debrief-build \.fs-run-pilot \.fs-build-chips \{[^}]*repeat\(4/);
    expect(ARCADE_CSS).toMatch(/\.fs-debrief-build\.is-coop \.fs-run-pilot \.fs-build-chips \{[^}]*repeat\(2/);
    expect(ARCADE_CSS).toMatch(/grid-template-areas:\s*'stats side' 'build build'/);
  });
});

describe('Pause Arcade Pure', () => {
  it('replaces the Overhaul / Module rows with a P-levels-only note and badges the build header', () => {
    const c = mount(createElement(PauseOverlay, { snapshot: combatSnap({ paused: true, arcadePure: true }), actions: mockActions() }));
    expect(q(c, 'pause-overhauls-p1')).toBeNull();
    expect(q(c, 'pause-modules-p1')).toBeNull();
    expect(byId(c, 'pause-pure-p1').textContent).toBe('ARCADE PURE · P-LEVELS ONLY · NO REFIT BAY');
    expect(byId(c, 'pause-arcade-pure').textContent).toBe('ARCADE PURE');
    expect(byId(c, 'pause-kicker').textContent).toContain('ARCADE PURE');
  });

  it('Refit runs keep the family pills with the Capstone marker', () => {
    const c = mount(createElement(PauseOverlay, { snapshot: combatSnap({ paused: true }), actions: mockActions() }));
    const pills = byId(c, 'pause-overhauls-p1').querySelectorAll('li.is-overhaul');
    expect(pills).toHaveLength(3);
    expect(byId(c, 'pause-overhauls-p1').querySelector('li.is-capstone')).not.toBeNull();
  });
});

/* ================================================================== */
/* 6. SWAP bay headline & controls                                     */
/* ================================================================== */

describe('SWAP bay tiles', () => {
  const delta = (key: StatKey, sign: 1 | -1): StatDeltaView => ({ key, label: key.toUpperCase(), segments: 5, value: 1, preview: 2, deltaText: sign > 0 ? '+1' : '-1', sign });

  it('swapBayHeadline leads with the first loss, else the shared gain', () => {
    expect(swapBayHeadline([delta('shield', 1), delta('speed', -1)]).map((d) => d.key)).toEqual(['speed']);
    expect(swapBayHeadline([delta('shield', 1), delta('graze', 1)]).map((d) => d.key)).toEqual(['shield']);
    expect(swapBayHeadline([])).toEqual([]);
  });

  it('replacing Heavy Plating with Tractor Focus shows the SHIELD loss, not the magnet gain every bay shares', () => {
    const mods: SystemModuleId[] = [
      'sys_active_afterburner',
      'sys_hull_heavy_plating',
      'sys_hull_reactive_armor',
      'sys_focus_knife_edge',
      'sys_hull_graze_battery',
      'sys_tac_gold_rush',
    ];
    const bays = swapBayViews(refitPilot('wpn_flamer', mods), 'sys_focus_tractor');
    const plating = bays[mods.indexOf('sys_hull_heavy_plating')]!;
    expect(plating.stats).toHaveLength(1);
    expect(plating.stats[0]!.key).toBe('shield');
    expect(plating.stats[0]!.sign).toBe(-1);
    const knife = bays[mods.indexOf('sys_focus_knife_edge')]!;
    expect(knife.stats[0]!.key).toBe('tractor');
    expect(knife.stats[0]!.sign).toBe(1);
    // Every bay shows exactly one headline delta; any bay whose removal costs a tracked stat leads with that loss.
    for (const bay of bays) {
      expect(bay.stats.length).toBeLessThanOrEqual(1);
    }
  });

});

describe('combat controls', () => {
  it('the ACTIVE input covers all four Active modules', () => {
    expect(COMBAT_CONTROL_LABELS.active).toBe('ACTIVE');
    expect(COMBAT_CONTROLS.map((r) => r.action)).toContain('ACTIVE');
    expect(COMBAT_CONTROLS.map((r) => r.action)).not.toContain('AVIONICS');
  });
});
