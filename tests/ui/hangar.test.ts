// @vitest-environment jsdom
// v0.4 3-Tab Mirror Hangar ("Command Deck") regressions:
// - Exact 3 tabs (LOADOUT · TECH TREE · SQUADRON), single SALVAGE currency header, zero retired V2 panels/clutter.
// - Direct Salvage airframe unlocks (0 / 300 / 500 / 800), zero Blueprint/Tech gates.
// - All 5 weapons selectable on Primary & Secondary; Secondary locked until mirror_dual_hardpoint >= 1 with jump CTA to TECH TREE.
// - 10-node Mirror of Night Tech Tree (rank pips, costs, MAXED, upgradeMirrorNode).
// - 2-sub-tab Squadron panel (LIVERIES + FREE opt-in CONTRACTS with zero entry fee / zero NON-REFUNDABLE copy) + Threat Rank banner.
// - Trimmed 2-socket ShipSchematic (primary / secondary), 6-level preview strip ("1".."6"), Mirror Active Perks Summary.
// - Blocked 2P launch, deep links, READY badges, zero duplicate testids, zoned navigation never teleports.
import { createElement } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CoopInputBannerState, GameActions, HangarDeepLink, HudSnapshot } from '@app/hudStore';
import { MIRROR_NODE_ORDER } from '@content/mirror';
import type { SquadronSaveV3 } from '@content/saveTypes';
import { HANGAR_ZONES, HangarScreen } from '@ui/hangar/HangarScreen';
import {
  airframeUnlockInfo,
  mirrorRankTotals,
  readyCountByTab,
  shipStatRows,
  shipStats,
  statDelta,
  subjectFocusId,
} from '@ui/hangar/hangarModel';
import { craftWithCue } from '@ui/hangar/panelNav';
import { craftableNow } from '@ui/progressModel';
import { resolveZonedNext, type ZonedCandidate } from '@ui/nav/useFocusNav';
import { makeHudSnapshot } from './hudFixture';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

function mockActions(overrides: Partial<GameActions> = {}): GameActions {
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
    ...overrides,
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

function unmount(): void {
  const r = root;
  if (r) act(() => r.unmount());
  host?.remove();
  root = null;
  host = null;
}

afterEach(() => {
  unmount();
  vi.restoreAllMocks();
});

const byId = (c: HTMLElement, id: string): HTMLElement => {
  const el = c.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  if (!el) throw new Error(`missing ${id}`);
  return el;
};
const has = (c: HTMLElement, id: string): boolean => c.querySelector(`[data-testid="${id}"]`) !== null;
const click = (c: HTMLElement, id: string): void => act(() => byId(c, id).click());
const focusEl = (c: HTMLElement, id: string): void => act(() => byId(c, id).focus());
const press = (key: string): void => {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true }));
  });
};
const activeTestId = (): string | null => (document.activeElement as HTMLElement | null)?.getAttribute('data-testid') ?? null;
const activeTab = (c: HTMLElement): string | null => c.querySelector('[role="tabpanel"]')?.getAttribute('data-tab') ?? null;

function hangarSnapshot(savePatch: Partial<SquadronSaveV3> = {}, patch: Partial<HudSnapshot> = {}): HudSnapshot {
  const base = makeHudSnapshot();
  const saveV3: SquadronSaveV3 = { ...base.saveV3, ...savePatch };
  return makeHudSnapshot({ screen: 'hangar', saveV3, ...patch });
}

describe('3-Tab Mirror Hangar structure & zero V2 clutter', () => {
  it('Q/E cycle exact 3 tabs (LOADOUT · TECH TREE · SQUADRON), single Salvage header, Esc returns to Title', () => {
    const actions = mockActions();
    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot({ salvage: 420 }), actions }));
    expect(activeTab(c)).toBe('loadout');
    press('e');
    expect(activeTab(c)).toBe('tech_tree');
    press('e');
    expect(activeTab(c)).toBe('squadron');
    press('e');
    expect(activeTab(c)).toBe('loadout');
    press('q');
    expect(activeTab(c)).toBe('squadron');
    press('Escape');
    expect(actions.openTitle).toHaveBeenCalledTimes(1);

    // Single SALVAGE currency header + Mirror Perks Summary + 6-level preview pills.
    expect(byId(c, 'salvage-readout').textContent).toBe('420');
    expect(has(c, 'mirror-perks-summary')).toBe(true);
    expect(has(c, 'prompt-bar')).toBe(true);
    for (const lv of [1, 2, 3, 4, 5, 6]) expect(has(c, `bay-level-${lv}`)).toBe(true);

    // Zero retired V2 currency/tab/budget clutter.
    for (const retired of [
      'squadron-rank',
      'fragments-readout',
      'power-budget',
      'hangar-tab-evolutions',
      'hangar-tab-modules',
      'hangar-tab-blueprints',
      'hangar-tab-mastery',
    ]) {
      expect(has(c, retired), retired).toBe(false);
    }
  });

  it('ships zero dev strings (v0.1 / POST-v0 / v0.2) and zero duplicate data-testids on any tab or subtab', () => {
    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot({ salvage: 999 }, { mode: 'coop' }), actions: mockActions() }));
    for (const tab of ['loadout', 'tech_tree', 'squadron'] as const) {
      click(c, `hangar-tab-${tab}`);
      expect(byId(c, `panel-${tab}`)).toBeTruthy();
      expect(c.textContent).not.toMatch(/v0\.1|POST-v0|v0\.2/i);
      const first = c.querySelector<HTMLElement>(`[data-testid="panel-${tab}"] button[data-nav-index]`);
      if (first) act(() => first.focus());
      const ids = [...c.querySelectorAll('[data-testid]')].map((e) => e.getAttribute('data-testid'));
      const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
      expect(dupes, `tab ${tab}`).toEqual([]);
    }
    for (const sub of ['liveries', 'contracts'] as const) {
      click(c, `squadron-subtab-${sub}`);
      const ids = [...c.querySelectorAll('[data-testid]')].map((e) => e.getAttribute('data-testid'));
      const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
      expect(dupes, `squadron subtab ${sub}`).toEqual([]);
    }
  });
});

describe('no duplicate UI cue on craft / upgrade', () => {
  it('craftWithCue runs the action without playing its own cue (GameController plays it)', () => {
    for (const ok of [true, false]) {
      const actions = mockActions();
      const fn = vi.fn(() => ok);
      craftWithCue(actions, fn);
      expect(fn).toHaveBeenCalledTimes(1);
      expect(actions.playUiCue).not.toHaveBeenCalled();
    }
  });
});

describe('blocked 2P launch', () => {
  const MISSING_P2: CoopInputBannerState = { valid: false, reason: 'missing_p2_source', p1Source: 'keyboard', p2Source: null };
  const VALID: CoopInputBannerState = { valid: true, reason: 'ok', p1Source: 'keyboard', p2Source: 'gamepad:0' };

  it('LAUNCH is disabled while 2P inputs are invalid (click and Start/F)', () => {
    const actions = mockActions();
    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot({}, { mode: 'coop', coopInputStatus: MISSING_P2 }), actions }));
    const launch = byId(c, 'launch-sortie');
    expect(launch.getAttribute('aria-disabled')).toBe('true');
    expect(launch.textContent).toContain('NEED 2P INPUT');
    click(c, 'launch-sortie');
    press('f');
    expect(actions.startSortie).not.toHaveBeenCalled();
    expect(byId(c, 'coop-warning').textContent).not.toContain('SECONDARY KEYBOARD');
    expect(has(c, 'swap-inputs')).toBe(true);
    expect(c.querySelector('.fs-hangar-frame')?.classList.contains('has-coop')).toBe(true);
  });

  it('LAUNCH works for valid 2P and for solo (click and Start/F)', () => {
    for (const patch of [{ mode: 'coop' as const, coopInputStatus: VALID }, { mode: 'solo' as const, coopInputStatus: MISSING_P2 }]) {
      for (const how of ['click', 'start'] as const) {
        const actions = mockActions();
        const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot({}, patch), actions }));
        if (how === 'click') click(c, 'launch-sortie');
        else press('f');
        expect(actions.startSortie).toHaveBeenCalledWith({ mode: patch.mode });
        expect(c.querySelector('.fs-hangar-frame')?.classList.contains('has-coop')).toBe(patch.mode === 'coop');
        unmount();
      }
    }
  });
});

describe('LOADOUT: 5 weapons, Secondary Mirror gate, 4 direct-Salvage airframes, 2-socket schematic', () => {
  it('all 5 weapons are selectable on Primary with single-weapon focus (no Secondary section)', () => {
    const actions = mockActions();
    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot({ salvage: 200 }), actions }));
    for (const id of ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer']) {
      expect(byId(c, `primary-${id}`).getAttribute('aria-disabled')).toBeNull();
    }
    click(c, 'primary-wpn_flamer');
    expect(actions.setLoadout).toHaveBeenLastCalledWith(0, { primaryWeaponId: 'wpn_flamer' });

    // Single focused weapon per sortie: no secondary hardpoint section or unlock banner.
    expect(has(c, 'secondary-unlock-cta')).toBe(false);
    expect(has(c, 'secondary-locked-banner')).toBe(false);
    expect(has(c, 'secondary-none')).toBe(false);
  });

  it('mounts primary weapons cleanly with Phantom graze sensor badge and single primary schematic socket', () => {
    const base = makeHudSnapshot().saveV3;
    const actions = mockActions();
    const c = mount(
      createElement(HangarScreen, {
        snapshot: hangarSnapshot({
          mirrorRanks: { ...base.mirrorRanks, mirror_graze_collector: 1 },
          p1Loadout: { ...base.p1Loadout, primaryWeaponId: 'wpn_flame', secondaryWeaponId: null },
        }),
        actions,
      }),
    );
    expect(byId(c, 'phantom-tradeoff').textContent).toContain('+6PX GRAZE');
    click(c, 'primary-wpn_seeker');
    expect(actions.setLoadout).toHaveBeenLastCalledWith(0, { primaryWeaponId: 'wpn_seeker' });
    expect(byId(c, 'mirror-perks-summary').textContent).toContain('GRAZE +4px · +15% CAP');
  });

  it('4 airframes unlock directly with Salvage (300 / 500 / 800, zero Blueprint/Tech gates) and equip via setLoadout', () => {
    const actions = mockActions({ unlockAirframe: vi.fn(() => true) });
    const c = mount(
      createElement(HangarScreen, {
        snapshot: hangarSnapshot({
          salvage: 500,
          unlockedAirframes: ['chassis_balanced', 'chassis_interceptor'],
        }),
        actions,
      }),
    );
    // MK-I & Valkyrie owned -> click equips via setLoadout.
    expect(byId(c, 'airframe-chassis_interceptor').textContent).toContain('OWNED');
    click(c, 'airframe-chassis_interceptor');
    expect(actions.setLoadout).toHaveBeenCalledWith(0, { airframeId: 'chassis_interceptor' });

    // Ironclad (500 Salvage) is directly affordable -> click unlocks via unlockAirframe.
    const gunship = byId(c, 'airframe-chassis_gunship');
    expect(gunship.getAttribute('aria-disabled')).toBeNull();
    expect(gunship.textContent).toContain('UNLOCK');
    click(c, 'airframe-chassis_gunship');
    expect(actions.unlockAirframe).toHaveBeenCalledWith('chassis_gunship', 0);

    // Phantom (800 Salvage) is short by 300 -> disabled.
    expect(byId(c, 'airframe-chassis_phantom').getAttribute('aria-disabled')).toBe('true');
    click(c, 'airframe-chassis_phantom');
    expect(actions.unlockAirframe).toHaveBeenCalledTimes(1);

    // Bay schematic has exact 1 socket: primary only.
    const sockets = [...byId(c, 'bay-schematic').querySelectorAll('[data-socket]')].map((el) => el.getAttribute('data-socket'));
    expect(sockets).toEqual(['primary']);
  });
});

describe('TECH TREE: 10-node Mirror of Night grid', () => {
  it('renders all 10 Mirror nodes, rank pips, costs / MAXED state, and invokes upgradeMirrorNode', () => {
    const base = makeHudSnapshot().saveV3;
    const actions = mockActions({ upgradeMirrorNode: vi.fn(() => true) });
    const c = mount(
      createElement(HangarScreen, {
        snapshot: hangarSnapshot({
          salvage: 260,
          mirrorRanks: { ...base.mirrorRanks, mirror_graze_collector: 1, mirror_rerolls: 2 },
        }),
        actions,
      }),
    );
    click(c, 'hangar-tab-tech_tree');
    expect(activeTab(c)).toBe('tech_tree');

    for (const id of MIRROR_NODE_ORDER) {
      expect(has(c, `upgrade-${id}`), id).toBe(true);
    }
    expect(byId(c, 'mirror-node-mirror_graze_collector').getAttribute('data-state')).toBe('maxed');
    expect(byId(c, 'upgrade-mirror_graze_collector').textContent).toContain('MAXED');
    expect(byId(c, 'mirror-node-mirror_reserve_hull').getAttribute('data-state')).toBe('affordable');
    expect(byId(c, 'mirror-node-mirror_vanguard_drop').getAttribute('data-state')).toBe('locked'); // 350 > 260

    click(c, 'upgrade-mirror_reserve_hull');
    expect(actions.upgradeMirrorNode).toHaveBeenCalledWith('mirror_reserve_hull');

    // Focusing an unaffordable node shows shortfall in Inspector and disabled CTA.
    focusEl(c, 'upgrade-mirror_vanguard_drop');
    expect(byId(c, 'inspector-action').getAttribute('aria-disabled')).toBe('true');
    expect(byId(c, 'inspector-action').textContent).toContain('NEED 90 MORE');
  });
});

describe('SQUADRON: 2 sub-tabs (LIVERIES + FREE opt-in CONTRACTS) & Threat Rank banner', () => {
  it('renders Threat Rank banner, LIVERIES, and FREE opt-in CONTRACTS (zero NON-REFUNDABLE or entry fee text)', () => {
    const base = makeHudSnapshot().saveV3;
    let curSave: SquadronSaveV3 = {
      ...base,
      salvage: 1_500,
      threatRankUnlocked: true,
      maxThreatCleared: 3,
      equippedLiveries: ['livery_crimson', 'livery_crimson'],
    };
    const actions = mockActions({
      purchaseLivery: vi.fn(() => true),
      armContract: vi.fn((id) => {
        curSave = { ...curSave, contracts: { ...curSave.contracts, armedId: id } };
        return true;
      }),
      clearContract: vi.fn(() => {
        curSave = { ...curSave, contracts: { ...curSave.contracts, armedId: null } };
      }),
    });

    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot(curSave, { mode: 'coop' }), actions }));
    click(c, 'hangar-tab-squadron');

    // Threat Rank banner + exact 2 sub-tabs (no Rank/Presets tabs).
    expect(byId(c, 'threat-rank-banner').textContent).toContain('MAX CLEARED: THREAT 3');
    expect(has(c, 'squadron-subtab-liveries')).toBe(true);
    expect(has(c, 'squadron-subtab-contracts')).toBe(true);
    expect(has(c, 'squadron-subtab-rank')).toBe(false);
    expect(has(c, 'squadron-subtab-presets')).toBe(false);

    // Liveries sub-tab (default): 2P auto-contrast notice renders when both pilots share colorGroup.
    expect(has(c, 'squadron-pane-liveries')).toBe(true);
    expect(has(c, 'livery-contrast-notice')).toBe(true);
    click(c, 'livery-equip-livery_amber');
    expect(actions.equipLivery).toHaveBeenCalledWith(0, 'livery_amber');
    click(c, 'livery-buy-livery_arctic');
    expect(actions.purchaseLivery).toHaveBeenCalledWith('livery_arctic');

    // Contracts sub-tab: FREE opt-in bounties — ZERO NON-REFUNDABLE or entry fee text!
    click(c, 'squadron-subtab-contracts');
    expect(has(c, 'squadron-pane-contracts')).toBe(true);
    expect(c.textContent).not.toMatch(/NON-REFUNDABLE|ENTRY FEE/i);
    expect(byId(c, 'contracts-header-hint').textContent).toContain('FREE OPT-IN BOUNTIES');

    // Focus invariance when arming and disarming via keyboard Enter!
    const card2 = byId(c, 'contract-arm-contract_surgical_dismantle');
    const navIdxBefore = card2.getAttribute('data-nav-index');
    focusEl(c, 'contract-arm-contract_surgical_dismantle');
    expect(byId(c, 'hangar-inspector').getAttribute('data-subject')).toBe('contract-contract_surgical_dismantle');
    expect(byId(c, 'hangar-inspector').textContent).not.toMatch(/NON-REFUNDABLE|ENTRY FEE/i);

    press('Enter');
    expect(actions.armContract).toHaveBeenLastCalledWith('contract_surgical_dismantle');
    act(() => root?.render(createElement(HangarScreen, { snapshot: hangarSnapshot(curSave, { mode: 'coop' }), actions })));

    expect(byId(c, 'contract-arm-contract_surgical_dismantle').getAttribute('data-nav-index')).toBe(navIdxBefore);
    expect(activeTestId()).toBe('contract-arm-contract_surgical_dismantle');
    expect(byId(c, 'inspector-action').textContent).toContain('DISARM CONTRACT');

    // 2nd Enter disarms via clearContract().
    press('Enter');
    expect(actions.clearContract).toHaveBeenCalledTimes(1);
    act(() => root?.render(createElement(HangarScreen, { snapshot: hangarSnapshot(curSave, { mode: 'coop' }), actions })));
    expect(activeTestId()).toBe('contract-arm-contract_surgical_dismantle');
    expect(has(c, 'contract-clear')).toBe(false);
  });
});

describe('hangarFocusTarget deep link & READY badges', () => {
  const mountLinked = (target: HangarDeepLink, savePatch: Partial<SquadronSaveV3>) =>
    mount(createElement(HangarScreen, { snapshot: hangarSnapshot(savePatch, { hangarFocusTarget: target }), actions: mockActions() }));

  it('deep-links cleanly into tech_tree Mirror nodes and loadout Airframes', () => {
    const save = hangarSnapshot({ salvage: 500 }).saveV3;
    const entries = craftableNow(save);
    for (const kind of ['mirror', 'airframe'] as const) {
      const entry = entries.find((e) => e.kind === kind);
      expect(entry, kind).toBeDefined();
      if (!entry) continue;
      const c = mountLinked({ tab: entry.tab, focusId: entry.focusId }, save);
      expect(activeTab(c)).toBe(entry.tab);
      expect(byId(c, 'hangar-inspector').getAttribute('data-subject')).toBe(entry.focusId);
      unmount();
    }
  });

  it('tab READY badges match readyCountByTab(saveV3) across the 3 Mirror Hangar tabs', () => {
    const save = hangarSnapshot({ salvage: 500 }).saveV3;
    const counts = readyCountByTab(save);
    expect(Object.keys(counts).sort()).toEqual(['loadout', 'squadron', 'tech_tree']);
    expect(counts.tech_tree + counts.loadout + counts.squadron).toBe(craftableNow(save).length);

    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot(save), actions: mockActions() }));
    for (const tab of ['loadout', 'tech_tree', 'squadron'] as const) {
      if (counts[tab] === 0) expect(has(c, `hangar-tab-ready-${tab}`)).toBe(false);
      else expect(byId(c, `hangar-tab-ready-${tab}`).getAttribute('data-count')).toBe(String(counts[tab]));
    }
  });
});

describe('zoned spatial navigation never teleports', () => {
  const rect = (x: number, y: number, w = 80, h = 30) => ({ x, y, w, h });
  const cand = (key: string, zone: string, r: ReturnType<typeof rect>): ZonedCandidate<string> => ({ key, zone, rect: r });
  const LAYOUT: ZonedCandidate<string>[] = [
    cand('back', 'topbar', rect(20, 20)),
    cand('launch', 'topbar', rect(1150, 20)),
    cand('afNext', 'bay', rect(450, 120)),
    cand('tab', 'tabs', rect(700, 150)),
    cand('card-left', 'arsenal', rect(600, 300)),
    cand('card-right', 'arsenal', rect(1000, 300)),
    cand('cta', 'inspector', rect(1100, 620)),
  ];
  const move = (from: string, dir: 'up' | 'down' | 'left' | 'right') => {
    const cur = LAYOUT.find((x) => x.key === from)!;
    return resolveZonedNext({ current: from, currentRect: cur.rect, currentZone: cur.zone, candidates: LAYOUT, dir, zoneLinks: HANGAR_ZONES, wrap: false });
  };

  it('→ from the right-most Arsenal card is blocked (never LAUNCH); ↓ from the Inspector is blocked (never the header)', () => {
    expect(move('card-right', 'right')).toMatchObject({ next: null, blocked: true });
    expect(move('card-right', 'down').next).toBe('cta');
    expect(move('cta', 'down')).toMatchObject({ next: null, blocked: true });
    expect(move('cta', 'right')).toMatchObject({ next: null, blocked: true });
    expect(move('card-left', 'left').next).toBe('afNext');
    expect(move('afNext', 'right').next).not.toBe('launch');
    expect(move('afNext', 'down')).toMatchObject({ next: null, blocked: true });
    expect(move('tab', 'up').next).toBe('launch');
  });
});

describe('Command Deck view-model (v0.4)', () => {
  it('ship stats reflect airframe traits + Mirror ranks (with Phantom shield lock) and signed deltas', () => {
    const empty = {};
    const base = shipStatRows(shipStats('chassis_balanced', empty));
    expect(base.map((r) => r.label)).toEqual(['SPEED', 'DODGE SPEED', 'SHIELDS', 'BOMBS', 'GAUGE CHARGE']);
    expect(base[0]!.text).toBe('150 PX/S');
    expect(base[2]!.segments).toBe(2);
    // v0.6 tight bomb caps: standard airframes 1/2, Ironclad 2/3.
    expect(base[3]!.text).toBe('1/2');
    const valk = shipStatRows(shipStats('chassis_interceptor', empty));
    expect(statDelta(base[0]!, valk[0])).toBe(1);
    expect(statDelta(base[4]!, valk[4])).toBe(1);
    const iron = shipStatRows(shipStats('chassis_gunship', empty));
    expect(statDelta(base[0]!, iron[0])).toBe(-1);
    expect(statDelta(base[3]!, iron[3])).toBe(1);
    expect(iron[3]!.text).toBe('2/3');
    const upgraded = shipStats('chassis_balanced', {
      mirror_graze_collector: 1,
      mirror_thrusters: 2,
      mirror_shield_cap: 2,
      mirror_ordnance_bay: 1,
    });
    expect(upgraded.moveSpeedFx).toBeGreaterThan(640);
    expect(upgraded.maxShieldCharges).toBe(2);
    // Mirror Ordnance Bay: R1 adds +1 max (1/3), R2 adds +1 start (2/3 standard, 3/4 Ironclad).
    expect(upgraded.startingBombs).toBe(1);
    expect(upgraded.maxBombs).toBe(3);
    expect(shipStats('chassis_balanced', { mirror_ordnance_bay: 2 })).toMatchObject({ startingBombs: 2, maxBombs: 3 });
    expect(shipStats('chassis_gunship', { mirror_ordnance_bay: 2 })).toMatchObject({ startingBombs: 3, maxBombs: 4 });
    expect(upgraded.capacitorRateBonusBps).toBe(1_500);
    const phantom = shipStats('chassis_phantom', { mirror_shield_cap: 2, mirror_graze_collector: 1 });
    expect(phantom.maxShieldCharges).toBe(1);
    expect(phantom.capacitorRateBonusBps).toBe(0);
  });

  it('airframeUnlockInfo & mirrorRankTotals & subjectFocusId', () => {
    const save = hangarSnapshot({ salvage: 500 }).saveV3;
    expect(airframeUnlockInfo(save, 'chassis_balanced')).toMatchObject({ state: 'unlocked', cost: 0 });
    expect(airframeUnlockInfo(save, 'chassis_interceptor')).toMatchObject({ state: 'affordable', cost: 300 });
    expect(airframeUnlockInfo(save, 'chassis_gunship')).toMatchObject({ state: 'affordable', cost: 500 });
    expect(airframeUnlockInfo(save, 'chassis_phantom')).toMatchObject({ state: 'locked', cost: 800 });
    expect(mirrorRankTotals(save.mirrorRanks).invested).toBe(0);
    expect(mirrorRankTotals(save.mirrorRanks).max).toBeGreaterThan(0);
    expect(subjectFocusId({ kind: 'mirror', id: 'mirror_graze_collector' })).toBe('mirror_graze_collector');
  });
});
