// @vitest-environment jsdom
// Squadron Hangar "Command Deck" regressions: preview blueprints can't burn Fragments (now behind the
// CLASSIFIED disclosure, zero dev strings), no duplicate ui_confirm / ui_error on craft, blocked invalid 2P
// launch (click + Start/F), the full starter-weapon trinity, 1-click CRAFT & EQUIP vs craft-only inline
// buttons, real airframe unlocks, Debrief deep links, READY badges and zoned no-teleport navigation.
import { createElement } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CoopInputBannerState, GameActions, HangarDeepLink, HudSnapshot } from '@app/hudStore';
import type { SquadronSaveV2 } from '@content/saveTypes';
import type { BlueprintId } from '@content/types';
import { AIRFRAME_UNLOCK_RULES } from '@content/airframes';
import { BLUEPRINTS } from '@content/modules';
import { HANGAR_ZONES, HangarScreen } from '@ui/hangar/HangarScreen';
import {
  airframeUnlockInfo,
  blueprintState,
  craftRibbon,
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
    unlockBlueprintWithFragments: vi.fn(() => true),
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

function hangarSnapshot(savePatch: Partial<SquadronSaveV2> = {}, patch: Partial<HudSnapshot> = {}): HudSnapshot {
  const base = makeHudSnapshot();
  return makeHudSnapshot({ screen: 'hangar', save: { ...base.save, ...savePatch }, ...patch });
}

const ALL_BLUEPRINTS = Object.keys(BLUEPRINTS) as BlueprintId[];
const TIER_LOCKED_BP: BlueprintId = 'bp_mod_shield_reinforced_cell';
const PLAYABLE_BP: BlueprintId = 'bp_mod_wing_point_defense';

describe('blueprint tech-tier gate', () => {
  it('blueprints above current Tech Tier are tier_locked, never exchangeable', () => {
    const richT1 = hangarSnapshot({ blueprintFragments: 9, techTier: 1 }).save;
    for (const id of ALL_BLUEPRINTS) {
      const eligible = BLUEPRINTS[id].techTier <= richT1.techTier;
      expect(blueprintState(richT1, id), id).toBe(eligible ? 'exchangeable' : 'tier_locked');
    }
    expect(blueprintState(richT1, TIER_LOCKED_BP)).toBe('tier_locked');
    expect(blueprintState({ ...richT1, techTier: 2 }, TIER_LOCKED_BP)).toBe('exchangeable');
    // An already-unlocked blueprint stays unlocked even if above current tech tier.
    expect(blueprintState({ ...richT1, unlockedBlueprints: [TIER_LOCKED_BP] }, TIER_LOCKED_BP)).toBe('unlocked');
    // Airframe blueprints are strictly Campaign boss drops: never exchangeable with Fragments even at Tech Tier 3.
    const richT3 = hangarSnapshot({ blueprintFragments: 9, techTier: 3 }).save;
    for (const id of ['bp_chassis_interceptor', 'bp_chassis_gunship', 'bp_chassis_phantom'] as const) {
      expect(blueprintState(richT3, id), id).toBe('collecting');
    }
  });

  it('shows Tech-Tier-locked blueprints directly with TECH LOCKED badge and refuses to spend Fragments on them', () => {
    const actions = mockActions();
    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot({ blueprintFragments: 9, techTier: 1 }), actions }));
    click(c, 'hangar-tab-blueprints');
    expect(has(c, 'classified-toggle-blueprints')).toBe(false);
    expect(byId(c, `blueprint-${TIER_LOCKED_BP}`).getAttribute('data-state')).toBe('tier_locked');
    const badge = byId(c, `blueprint-tier-lock-${TIER_LOCKED_BP}`).textContent ?? '';
    expect(badge).toContain('REQUIRES TECH LV 2');
    expect(badge).not.toContain('POST-v0.1');
    const btn = byId(c, `unlock-${TIER_LOCKED_BP}`);
    expect(btn.getAttribute('aria-disabled')).toBe('true');
    click(c, `unlock-${TIER_LOCKED_BP}`);
    expect(actions.unlockBlueprintWithFragments).not.toHaveBeenCalled();
    // Tech Tier 1 blueprints are still exchangeable and never badged as tier-locked.
    expect(byId(c, `blueprint-${PLAYABLE_BP}`).getAttribute('data-state')).toBe('exchangeable');
    expect(has(c, `blueprint-tier-lock-${PLAYABLE_BP}`)).toBe(false);
  });

  it('ships zero dev strings (v0.1b / POST-v0.1) on any tab', () => {
    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot({ blueprintFragments: 9, salvage: 999 }), actions: mockActions() }));
    for (const tab of ['loadout', 'evolutions', 'modules', 'blueprints', 'mastery', 'squadron']) {
      click(c, `hangar-tab-${tab}`);
      expect(byId(c, `panel-${tab}`)).toBeTruthy();
      expect(c.textContent).not.toMatch(/v0\.1|POST-v0|v0\.2/i);
    }
  });
});

describe('no duplicate UI cue on craft / unlock', () => {
  it('craftWithCue runs the action without playing its own cue (GameController plays it)', () => {
    for (const ok of [true, false]) {
      const actions = mockActions();
      const craft = vi.fn(() => ok);
      craftWithCue(actions, craft);
      expect(craft).toHaveBeenCalledTimes(1);
      expect(actions.playUiCue).not.toHaveBeenCalled();
    }
  });

  it('a successful Fragment exchange plays no UI-side ui_confirm', () => {
    const actions = mockActions();
    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot({ blueprintFragments: 3 }), actions }));
    click(c, 'hangar-tab-blueprints');
    vi.mocked(actions.playUiCue).mockClear();
    click(c, `unlock-${PLAYABLE_BP}`);
    expect(actions.unlockBlueprintWithFragments).toHaveBeenCalledWith(PLAYABLE_BP);
    expect(actions.playUiCue).not.toHaveBeenCalledWith('ui_confirm');
    expect(actions.playUiCue).not.toHaveBeenCalledWith('ui_error');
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

describe('loadout: full starter-weapon trinity', () => {
  it('with all 3 weapons unlocked and secondary hardpoint unlocked, both hardpoints expose and swap the whole trinity', () => {
    const base = makeHudSnapshot().save;
    const save: Partial<SquadronSaveV2> = {
      secondaryHardpointUnlocked: true,
      unlockedWeapons: ['wpn_spread', 'wpn_flame', 'wpn_beam'],
      p1Loadout: { ...base.p1Loadout, primaryWeaponId: 'wpn_flame', primaryEvolutionId: null, secondaryWeaponId: 'wpn_spread', secondaryEvolutionId: null },
    };
    const actions = mockActions();
    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot(save), actions }));
    for (const id of ['wpn_spread', 'wpn_flame', 'wpn_beam']) expect(byId(c, `primary-${id}`).getAttribute('aria-disabled')).toBeNull();
    expect(byId(c, 'secondary-wpn_beam').getAttribute('aria-disabled')).toBeNull();
    expect(byId(c, 'secondary-wpn_spread').getAttribute('aria-disabled')).toBeNull();
    expect(byId(c, 'secondary-wpn_flame').getAttribute('aria-disabled')).toBe('true'); // on Primary
    expect(byId(c, 'primary-wpn_spread').textContent).toContain('SWAPS WITH 2ND');
    expect(byId(c, 'primary-wpn_flame').getAttribute('aria-pressed')).toBe('true');
    expect(byId(c, 'secondary-wpn_spread').getAttribute('aria-pressed')).toBe('true');

    click(c, 'primary-wpn_spread'); // Primary ⇄ Secondary swap
    expect(actions.updatePilotLoadout).toHaveBeenLastCalledWith(0, {
      primaryWeaponId: 'wpn_spread',
      primaryEvolutionId: null,
      secondaryWeaponId: 'wpn_flame',
      secondaryEvolutionId: null,
    });
    click(c, 'secondary-wpn_beam');
    expect(actions.updatePilotLoadout).toHaveBeenLastCalledWith(0, { secondaryWeaponId: 'wpn_beam', secondaryEvolutionId: null });
    click(c, 'primary-wpn_beam');
    expect(actions.updatePilotLoadout).toHaveBeenLastCalledWith(0, { primaryWeaponId: 'wpn_beam', primaryEvolutionId: null });
  });

  it('module slots open their MODULES section instead of blind cycling', () => {
    const actions = mockActions();
    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot({ unlockedModules: { mod_shield_graze_siphon: ['standard'] } }), actions }));
    click(c, 'slot-shield_core');
    expect(activeTab(c)).toBe('modules');
    expect(actions.equipModule).not.toHaveBeenCalled();
    expect(activeTestId()).toBe('equip-mod_shield_graze_siphon-standard');
  });
});

describe('CRAFT & EQUIP (Inspector) vs inline craft-only / equip buttons', () => {
  it('inline craft-* only crafts; the Inspector CRAFT & EQUIP crafts and equips atomically in one call', () => {
    const actions = mockActions({ craftEvolution: vi.fn(() => true) });
    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot({ salvage: 500 }), actions }));
    click(c, 'hangar-tab-evolutions');

    // Inline buttons work without focusing first, and NEVER auto-equip.
    click(c, 'craft-evol_flame_backdraft');
    expect(actions.craftEvolution).toHaveBeenCalledWith('evol_flame_backdraft');
    expect(actions.updatePilotLoadout).not.toHaveBeenCalled();

    // Focus moves the live Inspector; its amber CTA calls a SINGLE atomic craft+equip action.
    focusEl(c, 'craft-evol_flame_backdraft');
    expect(byId(c, 'hangar-inspector').getAttribute('data-subject')).toBe('evol_flame_backdraft');
    const cta = byId(c, 'craft-equip-evol_flame_backdraft');
    expect(cta.textContent).toContain('CRAFT & EQUIP');
    expect(cta.classList.contains('fs-btn-cta')).toBe(true);
    vi.mocked(actions.craftEvolution).mockClear();
    click(c, 'craft-equip-evol_flame_backdraft');
    expect(actions.craftEvolution).toHaveBeenCalledTimes(1);
    expect(actions.craftEvolution).toHaveBeenCalledWith('evol_flame_backdraft', 0);
    expect(actions.updatePilotLoadout).not.toHaveBeenCalled();
  });

  it('a refused craft never triggers a separate equip; an unaffordable one shows the shortfall disabled', () => {
    const actions = mockActions({ craftEvolution: vi.fn(() => false) });
    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot({ salvage: 500 }), actions }));
    click(c, 'hangar-tab-evolutions');
    focusEl(c, 'craft-evol_spread_flak');
    click(c, 'craft-equip-evol_spread_flak');
    expect(actions.craftEvolution).toHaveBeenCalledWith('evol_spread_flak', 0);
    expect(actions.updatePilotLoadout).not.toHaveBeenCalled();
    unmount();

    const poor = mockActions();
    const c2 = mount(createElement(HangarScreen, { snapshot: hangarSnapshot({ salvage: 50 }), actions: poor }));
    click(c2, 'hangar-tab-evolutions');
    focusEl(c2, 'craft-evol_flame_backdraft');
    const cta = byId(c2, 'craft-equip-evol_flame_backdraft');
    expect(cta.getAttribute('aria-disabled')).toBe('true');
    expect(cta.textContent).toContain('NEED 70 MORE');
    expect(byId(c2, 'inspector-cost').getAttribute('data-short')).toBe('70');
    click(c2, 'craft-equip-evol_flame_backdraft');
    expect(poor.craftEvolution).not.toHaveBeenCalled();
  });

  it('module tiers: inline craft/equip hooks stay, CRAFT & EQUIP crafts+equips atomically', () => {
    const snap = { salvage: 500, unlockedBlueprints: ['bp_mod_shield_graze_siphon' as BlueprintId] };
    const actions = mockActions({ craftModuleTier: vi.fn(() => true) });
    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot(snap), actions }));
    click(c, 'hangar-tab-modules');
    click(c, 'craft-mod_shield_graze_siphon-standard');
    expect(actions.craftModuleTier).toHaveBeenCalledWith('mod_shield_graze_siphon', 'standard');
    expect(actions.equipModule).not.toHaveBeenCalled();
    vi.mocked(actions.craftModuleTier).mockClear();
    focusEl(c, 'craft-mod_shield_graze_siphon-standard');
    click(c, 'craft-equip-mod_shield_graze_siphon-standard');
    expect(actions.craftModuleTier).toHaveBeenCalledWith('mod_shield_graze_siphon', 'standard', 0);
    expect(actions.equipModule).not.toHaveBeenCalled();
    unmount();

    // Owned tier: inline equip button is directly clickable.
    const owned = mockActions();
    const c2 = mount(createElement(HangarScreen, { snapshot: hangarSnapshot({ ...snap, unlockedModules: { mod_shield_graze_siphon: ['standard'] } }), actions: owned }));
    click(c2, 'hangar-tab-modules');
    click(c2, 'equip-mod_shield_graze_siphon-standard');
    expect(owned.equipModule).toHaveBeenCalledWith(0, 'shield_core', 'mod_shield_graze_siphon', 'standard');
  });

  it('never renders duplicate data-testids (cards vs Inspector) on any tab', () => {
    const snap = hangarSnapshot({ salvage: 500, blueprintFragments: 9, unlockedBlueprints: ['bp_mod_shield_graze_siphon'] }, { mode: 'coop' });
    const c = mount(createElement(HangarScreen, { snapshot: snap, actions: mockActions() }));
    for (const tab of ['loadout', 'evolutions', 'modules', 'blueprints', 'mastery', 'squadron']) {
      click(c, `hangar-tab-${tab}`);
      const first = c.querySelector<HTMLElement>(`[data-testid="panel-${tab}"] button[data-nav-index]`);
      if (first) act(() => first.focus());
      const ids = [...c.querySelectorAll('[data-testid]')].map((e) => e.getAttribute('data-testid'));
      const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
      expect(dupes, `tab ${tab}`).toEqual([]);
    }
    // Check every Squadron sub-tab too.
    for (const sub of ['rank', 'presets', 'liveries', 'contracts']) {
      click(c, `squadron-subtab-${sub}`);
      const ids = [...c.querySelectorAll('[data-testid]')].map((e) => e.getAttribute('data-testid'));
      const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
      expect(dupes, `squadron subtab ${sub}`).toEqual([]);
    }
  });
});

describe('real airframe unlocks', () => {
  it('exposes the exact AIRFRAME_UNLOCK_RULES and unlocks + equips atomically via actions.unlockAirframe once blueprint & techTier are met', () => {
    const actions = mockActions({ unlockAirframe: vi.fn(() => true) });
    const c = mount(
      createElement(HangarScreen, {
        snapshot: hangarSnapshot({ salvage: 320, techTier: 2, unlockedBlueprints: ['bp_chassis_interceptor'] }),
        actions,
      }),
    );
    expect(byId(c, 'bay-airframe-name').textContent).toBe('MK-I FIRE SHARK');
    click(c, 'airframe-next');
    expect(byId(c, 'bay-airframe-name').textContent).toBe('VALKYRIE');
    expect(byId(c, 'airframe-unlock-rule').textContent).toContain(AIRFRAME_UNLOCK_RULES.chassis_interceptor.summary);
    expect(actions.selectAirframe).not.toHaveBeenCalled(); // locked: browse only
    const cta = byId(c, 'unlock-airframe-chassis_interceptor');
    expect(cta.getAttribute('aria-disabled')).toBeNull();
    click(c, 'unlock-airframe-chassis_interceptor');
    expect(actions.unlockAirframe).toHaveBeenCalledWith('chassis_interceptor', 0);
    expect(actions.selectAirframe).not.toHaveBeenCalled();

    // Ironclad (Act II boss blueprint + 350 Salvage) & Phantom (Act III boss blueprint + 400 Salvage) stay locked.
    click(c, 'airframe-next');
    expect(byId(c, 'airframe-unlock-rule').textContent).toContain('ACT II BOSS BLUEPRINT');
    expect(byId(c, 'unlock-airframe-chassis_gunship').getAttribute('aria-disabled')).toBe('true');
    click(c, 'airframe-next');
    expect(byId(c, 'airframe-unlock-rule').textContent).toContain('ACT III BOSS BLUEPRINT');
    expect(byId(c, 'unlock-airframe-chassis_phantom').getAttribute('aria-disabled')).toBe('true');
  });

  it('PgDn / PgUp cycle airframes; unlocked ones are selected, Loadout cards keep airframe-* hooks', () => {
    const actions = mockActions();
    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot({ unlockedAirframes: ['chassis_balanced', 'chassis_interceptor'] }), actions }));
    press('PageDown');
    expect(byId(c, 'bay-airframe-name').textContent).toBe('VALKYRIE');
    expect(actions.selectAirframe).toHaveBeenCalledWith(0, 'chassis_interceptor');
    press('PageUp');
    press('PageUp');
    expect(byId(c, 'bay-airframe-name').textContent).toBe('PHANTOM EXPERIMENTAL');
    for (const id of ['chassis_balanced', 'chassis_interceptor', 'chassis_gunship', 'chassis_phantom']) expect(has(c, `airframe-${id}`)).toBe(true);
    expect(byId(c, 'airframe-chassis_gunship').getAttribute('aria-disabled')).toBe('true');
    expect(has(c, 'phantom-tradeoff')).toBe(true);
  });

  it('M2: an affordable Loadout airframe card (blueprint + salvage + techTier) is clickable and unlocks + equips atomically; genuinely locked cards stay aria-disabled', () => {
    const actions = mockActions({ unlockAirframe: vi.fn(() => true) });
    const c = mount(
      createElement(HangarScreen, {
        snapshot: hangarSnapshot({
          salvage: 520,
          techTier: 3,
          unlockedAirframes: ['chassis_balanced', 'chassis_interceptor'],
          unlockedBlueprints: ['bp_chassis_gunship'],
        }),
        actions,
      }),
    );
    expect(activeTab(c)).toBe('loadout');
    // Owned-but-unequipped is OWNED (READY is reserved for "craftable now" on the tabs).
    expect(byId(c, 'airframe-chassis_interceptor').textContent).toContain('OWNED');
    expect(byId(c, 'airframe-chassis_interceptor').textContent).not.toContain('READY');
    // Ironclad (blueprint + 350 salvage + T3) is affordable with 360: enabled, and a click unlocks + equips atomically.
    const gunship = byId(c, 'airframe-chassis_gunship');
    expect(gunship.getAttribute('aria-disabled')).toBeNull();
    expect(gunship.textContent).toContain('UNLOCK');
    click(c, 'airframe-chassis_gunship');
    expect(actions.unlockAirframe).toHaveBeenCalledWith('chassis_gunship', 0);
    expect(actions.selectAirframe).not.toHaveBeenCalled();
    // Phantom (missing blueprint + 400 salvage) is locked: aria-disabled and inert.
    expect(byId(c, 'airframe-chassis_phantom').getAttribute('aria-disabled')).toBe('true');
    click(c, 'airframe-chassis_phantom');
    expect(actions.unlockAirframe).toHaveBeenCalledTimes(1);
    // An owned card still just equips (no unlock).
    click(c, 'airframe-chassis_interceptor');
    expect(actions.selectAirframe).toHaveBeenCalledWith(0, 'chassis_interceptor');
    expect(actions.unlockAirframe).toHaveBeenCalledTimes(1);
  });

  it('M3: clicking a ShipSchematic socket while already on LOADOUT focuses and inspects the matching slot', () => {
    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot(), actions: mockActions() }));
    expect(activeTab(c)).toBe('loadout');
    const socket = (id: string): Element => {
      const el = byId(c, 'bay-schematic').querySelector(`[data-socket="${id}"]`);
      if (!el) throw new Error(`missing socket ${id}`);
      return el;
    };
    act(() => socket('wingman').dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(activeTab(c)).toBe('loadout');
    expect(activeTestId()).toBe('slot-wingman');
    act(() => socket('avionics').dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(activeTestId()).toBe('slot-avionics');
    // The bay's own socket nav buttons take the same path.
    click(c, 'socket-primary');
    expect(activeTab(c)).toBe('loadout');
    expect(activeTestId()).toMatch(/^primary-wpn_/);
    expect(byId(c, 'hangar-inspector').getAttribute('data-subject')).toBe(activeTestId());
  });

  it('airframeUnlockInfo mirrors the v1.0 blueprint + salvage + techTier rule table', () => {
    const noBp = {
      salvage: 500,
      techTier: 3 as const,
      blueprintFragments: 3,
      unlockedAirframes: ['chassis_balanced' as const],
      unlockedBlueprints: [] as BlueprintId[],
    };
    expect(airframeUnlockInfo(noBp, 'chassis_balanced').state).toBe('unlocked');
    expect(airframeUnlockInfo(noBp, 'chassis_interceptor')).toMatchObject({ state: 'locked', needsBlueprint: true, cost: 300, currency: 'salvage' });

    const withBps = {
      salvage: 340,
      techTier: 3 as const,
      blueprintFragments: 3,
      unlockedAirframes: ['chassis_balanced' as const],
      unlockedBlueprints: ['bp_chassis_interceptor', 'bp_chassis_gunship', 'bp_chassis_phantom'] as BlueprintId[],
    };
    expect(airframeUnlockInfo(withBps, 'chassis_interceptor')).toMatchObject({ state: 'affordable', needsBlueprint: false, cost: 300, currency: 'salvage' });
    // Tech Tier gate enforced even when blueprint + salvage are owned.
    expect(airframeUnlockInfo({ ...withBps, techTier: 1 as const }, 'chassis_interceptor').state).toBe('locked');
    expect(airframeUnlockInfo({ ...withBps, salvage: 500, techTier: 2 as const }, 'chassis_gunship').state).toBe('locked');
    expect(airframeUnlockInfo(withBps, 'chassis_gunship')).toMatchObject({ state: 'locked', needsBlueprint: false, cost: 500, currency: 'salvage' });
    expect(airframeUnlockInfo({ ...withBps, salvage: 800 }, 'chassis_phantom')).toMatchObject({ state: 'affordable', needsBlueprint: false, cost: 800, currency: 'salvage' });
  });
});

describe('hangarFocusTarget deep link (Debrief → CRAFT {NAME} IN HANGAR)', () => {
  const mountLinked = (target: HangarDeepLink, savePatch: Partial<SquadronSaveV2>) =>
    mount(createElement(HangarScreen, { snapshot: hangarSnapshot(savePatch, { hangarFocusTarget: target }), actions: mockActions() }));

  it('lands on the affordable evolution card with CRAFT & EQUIP ready', () => {
    const c = mountLinked({ tab: 'evolutions', focusId: 'evol_flame_backdraft' }, { salvage: 500 });
    expect(activeTab(c)).toBe('evolutions');
    expect(activeTestId()).toBe('craft-evol_flame_backdraft');
    expect(byId(c, 'hangar-inspector').getAttribute('data-subject')).toBe('evol_flame_backdraft');
    expect(byId(c, 'craft-equip-evol_flame_backdraft').getAttribute('aria-disabled')).toBeNull();
  });

  it('honours module-tier, blueprint and airframe focus ids from craftableNow', () => {
    const save = hangarSnapshot({
      salvage: 500,
      techTier: 2,
      blueprintFragments: 3,
      unlockedBlueprints: ['bp_mod_shield_graze_siphon', 'bp_chassis_interceptor'],
    }).save;
    const entries = craftableNow(save);
    for (const kind of ['module', 'blueprint', 'airframe'] as const) {
      const entry = entries.find((e) => e.kind === kind);
      expect(entry, kind).toBeDefined();
      if (!entry) continue;
      const c = mountLinked({ tab: entry.tab, focusId: entry.focusId }, save);
      expect(activeTab(c)).toBe(entry.tab);
      expect(byId(c, 'hangar-inspector').getAttribute('data-subject')).toBe(entry.focusId);
      unmount();
    }
  });
});

describe('READY badges & tabs', () => {
  it('tab badges are computed from craftableNow(save)', () => {
    const save = hangarSnapshot({ salvage: 500, blueprintFragments: 3, unlockedBlueprints: ['bp_mod_shield_graze_siphon'] }).save;
    const counts = readyCountByTab(save);
    expect(counts.evolutions + counts.modules + counts.blueprints + counts.loadout).toBe(craftableNow(save).length);
    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot(save), actions: mockActions() }));
    for (const tab of ['loadout', 'evolutions', 'modules', 'blueprints'] as const) {
      if (counts[tab] === 0) expect(has(c, `hangar-tab-ready-${tab}`)).toBe(false);
      else expect(byId(c, `hangar-tab-ready-${tab}`).getAttribute('data-count')).toBe(String(counts[tab]));
    }
    expect(counts.evolutions).toBe(3);
  });

  it('Q/E cycle all 6 tabs (LOADOUT · EVOS · MODULES · PRINTS · MASTERY · SQUADRON), Esc returns to Title', () => {
    const actions = mockActions();
    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot(), actions }));
    expect(activeTab(c)).toBe('loadout');
    press('e');
    expect(activeTab(c)).toBe('evolutions');
    press('e');
    expect(activeTab(c)).toBe('modules');
    press('e');
    expect(activeTab(c)).toBe('blueprints');
    press('e');
    expect(activeTab(c)).toBe('mastery');
    press('e');
    expect(activeTab(c)).toBe('squadron');
    press('e');
    expect(activeTab(c)).toBe('loadout');
    press('q');
    expect(activeTab(c)).toBe('squadron');
    press('Escape');
    expect(actions.openTitle).toHaveBeenCalledTimes(1);
    for (const id of ['hangar-screen', 'hangar-back', 'squadron-rank', 'salvage-readout', 'fragments-readout', 'power-budget', 'budget-dps', 'budget-capacitor', 'budget-shields', 'prompt-bar']) {
      expect(has(c, id), id).toBe(true);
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
    expect(move('tab', 'up').next).toBe('launch'); // via the (empty in 1P) coop zone hop
  });

  it('live DOM: arrows from the deep-linked card stay inside arsenal → inspector', () => {
    const RECTS: Record<string, ReturnType<typeof rect>> = {
      'launch-sortie': rect(1150, 20),
      'hangar-back': rect(20, 20),
      'hangar-tab-evolutions': rect(800, 150),
      'craft-evol_flame_backdraft': rect(600, 300),
      'craft-evol_beam_pierce': rect(1000, 300),
      'craft-evol_flame_napalm': rect(600, 450),
      'craft-evol_spread_buckshot': rect(1000, 450),
      'craft-evol_beam_arc': rect(600, 520),
      'craft-evol_spread_flak': rect(1000, 520),
      'craft-equip-evol_spread_flak': rect(1100, 620),
    };
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const r = RECTS[this.getAttribute('data-testid') ?? ''] ?? rect(4000, 4000, 1, 1);
      return { x: r.x, y: r.y, left: r.x, top: r.y, width: r.w, height: r.h, right: r.x + r.w, bottom: r.y + r.h, toJSON: () => r } as DOMRect;
    });
    const actions = mockActions();
    mount(createElement(HangarScreen, { snapshot: hangarSnapshot({ salvage: 500 }, { hangarFocusTarget: { tab: 'evolutions', focusId: 'evol_spread_flak' } }), actions }));
    expect(activeTestId()).toBe('craft-evol_spread_flak');
    press('ArrowRight');
    expect(activeTestId()).toBe('craft-evol_spread_flak');
    expect(actions.playUiCue).toHaveBeenCalledWith('ui_error');
    press('ArrowDown');
    press('ArrowDown');
    press('ArrowDown');
    press('ArrowDown');
    expect(activeTestId()).toBe('craft-equip-evol_spread_flak');
    expect(activeTestId()).not.toBe('launch-sortie');
    expect(activeTestId()).not.toBe('hangar-back');
  });
});

describe('Command Deck view-model', () => {
  it('ship stats mirror the loadout resolver (Phantom lock, prototype drawbacks) with signed deltas', () => {
    const empty = { shield_core: null, wingman: null, ordnance: null, avionics: null };
    const base = shipStatRows(shipStats('chassis_balanced', empty));
    expect(base.map((r) => r.label)).toEqual(['SPEED', 'FOCUS SPEED', 'SHIELDS', 'BOMBS', 'SWAP TIME', 'GAUGE CHARGE']);
    expect(base[0]!.text).toBe('150 PX/S');
    expect(base[2]!.segments).toBe(2); // MAX_SHIELD_CHARGES_CAP = 2
    const valk = shipStatRows(shipStats('chassis_interceptor', empty));
    expect(statDelta(base[0]!, valk[0])).toBe(1);
    expect(statDelta(base[5]!, valk[5])).toBe(1);
    const iron = shipStatRows(shipStats('chassis_gunship', empty));
    expect(statDelta(base[0]!, iron[0])).toBe(-1);
    expect(statDelta(base[3]!, iron[3])).toBe(1);
    const proto = shipStats('chassis_balanced', { ...empty, shield_core: { moduleId: 'mod_shield_graze_siphon', tier: 'prototype' } });
    expect(proto.moveSpeedFx).toBeLessThan(640);
    const phantom = shipStats('chassis_phantom', { ...empty, shield_core: { moduleId: 'mod_shield_reinforced_cell', tier: 'prototype' } });
    expect(phantom.maxShieldCharges).toBe(1);
    expect(phantom.capacitorRateBonusBps).toBe(-4_000);
  });

  it('state ribbons and focus ids', () => {
    expect(craftRibbon('owned', true, 0).label).toBe('EQUIPPED');
    expect(craftRibbon('owned', false, 0).label).toBe('OWNED');
    expect(craftRibbon('craftable', false, 0).label).toBe('CRAFTABLE');
    expect(craftRibbon('insufficient_salvage', false, 40).label).toBe('NEED 40');
    expect(craftRibbon('needs_blueprint', false, 0).label).toBe('NEEDS BLUEPRINT');
    expect(subjectFocusId({ kind: 'module', id: 'mod_shield_graze_siphon', tier: 'standard' })).toBe('mod_shield_graze_siphon-standard');
  });
});

describe('WT5A 6-Tab Hangar: Mastery, Squadron, and Drone Focus warning', () => {
  it('MasteryPanel shows calibration vs DPS-neutral nodes, 2nd Evo gate, ready count, and invokes unlockMasteryNode', () => {
    const actions = mockActions({ unlockMasteryNode: vi.fn(() => true) });
    const baseSave = hangarSnapshot({ salvage: 500 }).save;
    const save: SquadronSaveV2 = {
      ...baseSave,
      weaponMastery: {
        ...baseSave.weaponMastery,
        wpn_spread: { xp: 350, unlockedNodeIds: ['mastery_spread_n1'] },
      },
    };
    const counts = readyCountByTab(save);
    expect(counts.mastery).toBe(1);

    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot(save), actions }));
    expect(byId(c, 'hangar-tab-ready-mastery').getAttribute('data-count')).toBe('1');
    click(c, 'hangar-tab-mastery');
    expect(has(c, 'mastery-tree-wpn_spread')).toBe(true);
    expect(has(c, 'mastery-tree-wpn_flame')).toBe(true);
    expect(has(c, 'mastery-tree-wpn_beam')).toBe(true);
    expect(byId(c, 'mastery-wpn_spread-0').textContent).toContain('+5% CALIBRATION');
    expect(byId(c, 'mastery-wpn_spread-1').textContent).toContain('DPS-NEUTRAL UTILITY');
    expect(byId(c, 'mastery-wpn_spread-1').textContent).toContain('2ND EVO GATE');
    expect(byId(c, 'mastery-cal-wpn_spread').textContent).toContain('+5% / +15% MAX');

    click(c, 'unlock-mastery-wpn_spread-1');
    expect(actions.unlockMasteryNode).toHaveBeenCalledWith('wpn_spread', 1);
  });

  it('SquadronPanel renders 4 sub-tabs (Rank, Presets, Liveries + contrast notice, Contracts) and wires mutations', () => {
    const actions = mockActions({
      savePreset: vi.fn(() => true),
      applyPreset: vi.fn(() => true),
      purchaseLivery: vi.fn(() => true),
      armContract: vi.fn(() => true),
    });
    const baseSave = hangarSnapshot({ salvage: 1_500, squadronRank: 2, squadronXp: 200 }).save;
    const save: SquadronSaveV2 = {
      ...baseSave,
      // Both P1 & P2 in crimson group -> auto-contrast notice must render
      equippedLiveries: ['livery_crimson', 'livery_crimson'],
      loadoutPresets: [{ id: 'preset_1', name: 'Boss Rush', loadout: baseSave.p1Loadout }],
    };

    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot(save), actions }));
    click(c, 'hangar-tab-squadron');

    // Rank sub-tab is default and sits under subtabs focus zone.
    expect(has(c, 'squadron-pane-rank')).toBe(true);
    expect(byId(c, 'squadron-subtab-rank').getAttribute('data-nav-zone')).toBe('subtabs');
    expect(has(c, 'squadron-rank-1')).toBe(true);
    expect(has(c, 'squadron-rank-6')).toBe(true);

    // Presets sub-tab: R2 unlocks slots 0 & 1; slot 2 locked.
    click(c, 'squadron-subtab-presets');
    expect(has(c, 'squadron-pane-presets')).toBe(true);
    expect(byId(c, 'preset-slot-0').getAttribute('data-state')).toBe('saved');
    expect(byId(c, 'preset-slot-2').getAttribute('data-state')).toBe('locked');
    click(c, 'preset-save-1');
    expect(actions.savePreset).toHaveBeenCalledWith(1, undefined, 0);
    click(c, 'preset-apply-0');
    expect(actions.applyPreset).toHaveBeenCalledWith(0, 0);

    // Liveries sub-tab: solo hides 2P contrast banner so solo players aren't confused.
    click(c, 'squadron-subtab-liveries');
    expect(has(c, 'squadron-pane-liveries')).toBe(true);
    expect(has(c, 'livery-contrast-notice')).toBe(false);
    click(c, 'livery-equip-livery_amber');
    expect(actions.equipLivery).toHaveBeenCalledWith(0, 'livery_amber');
    click(c, 'livery-buy-livery_arctic');
    expect(actions.purchaseLivery).toHaveBeenCalledWith('livery_arctic');

    // Contracts sub-tab: arming a contract invokes actions.armContract and shows persistent non-refundable hint.
    click(c, 'squadron-subtab-contracts');
    expect(has(c, 'squadron-pane-contracts')).toBe(true);
    expect(byId(c, 'contracts-header-hint').textContent).toContain('ENTRY FEE IS NON-REFUNDABLE');
    click(c, 'contract-arm-contract_ghost_flight');
    expect(actions.armContract).toHaveBeenCalledWith('contract_ghost_flight');
  });

  it('WT5-Rem-UI P0-1 & P1-1: arming/disarming a contract via keyboard keeps focus index & Inspector locked and keeps NON-REFUNDABLE visible', () => {
    const baseSave = hangarSnapshot({ salvage: 2_000 }).save;
    let curSave: SquadronSaveV2 = { ...baseSave };
    const actions = mockActions({
      armContract: vi.fn((id) => {
        curSave = { ...curSave, contracts: { ...curSave.contracts, armedId: id } };
        return true;
      }),
    });

    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot(curSave), actions }));
    click(c, 'hangar-tab-squadron');
    click(c, 'squadron-subtab-contracts');

    // Focus the 2nd contract card (index invariant before/after arming).
    const card2Before = byId(c, 'contract-arm-contract_surgical_dismantle');
    const navIdxBefore = card2Before.getAttribute('data-nav-index');
    focusEl(c, 'contract-arm-contract_surgical_dismantle');
    expect(activeTestId()).toBe('contract-arm-contract_surgical_dismantle');
    expect(byId(c, 'hangar-inspector').getAttribute('data-subject')).toBe('contract-contract_surgical_dismantle');
    expect(byId(c, 'hangar-inspector').textContent).toContain('ENTRY FEE IS NON-REFUNDABLE');

    // 1st Enter arms contract_surgical_dismantle -> re-render with updated save.
    press('Enter');
    expect(actions.armContract).toHaveBeenLastCalledWith('contract_surgical_dismantle');
    act(() => root?.render(createElement(HangarScreen, { snapshot: hangarSnapshot(curSave), actions })));

    // Card focus index MUST be 100% invariant, CLEAR ARMED CONTRACT is placed AFTER all 8 cards,
    // native focus stays on the exact same card, and Inspector stays synced with DISARM + NON-REFUNDABLE.
    const card2After = byId(c, 'contract-arm-contract_surgical_dismantle');
    expect(card2After.getAttribute('data-nav-index')).toBe(navIdxBefore);
    expect(Number(byId(c, 'contract-clear').getAttribute('data-nav-index'))).toBeGreaterThan(Number(navIdxBefore));
    expect(activeTestId()).toBe('contract-arm-contract_surgical_dismantle');
    expect(byId(c, 'hangar-inspector').getAttribute('data-subject')).toBe('contract-contract_surgical_dismantle');
    expect(byId(c, 'inspector-action').textContent).toContain('DISARM CONTRACT');
    expect(byId(c, 'hangar-inspector').textContent).toContain('ENTRY FEE IS NON-REFUNDABLE');
    expect(byId(c, 'contracts-header-hint').textContent).toContain('ARMED:');
    expect(byId(c, 'contracts-header-hint').textContent).toContain('ENTRY FEE IS NON-REFUNDABLE');

    // Inspecting a different contract while one is armed also warns NON-REFUNDABLE & REPLACES ARMED CONTRACT.
    focusEl(c, 'contract-arm-contract_ghost_flight');
    expect(byId(c, 'hangar-inspector').textContent).toContain('ENTRY FEE IS NON-REFUNDABLE');
    expect(byId(c, 'hangar-inspector').textContent).toContain('REPLACES ARMED CONTRACT');

    // Refocus armed card and press Enter a 2nd time -> disarms the SAME contract (never arms a neighbor!).
    focusEl(c, 'contract-arm-contract_surgical_dismantle');
    press('Enter');
    expect(actions.armContract).toHaveBeenLastCalledWith(null);
    act(() => root?.render(createElement(HangarScreen, { snapshot: hangarSnapshot(curSave), actions })));
    expect(activeTestId()).toBe('contract-arm-contract_surgical_dismantle');
    expect(byId(c, 'contract-arm-contract_surgical_dismantle').getAttribute('data-nav-index')).toBe(navIdxBefore);
    expect(byId(c, 'hangar-inspector').getAttribute('data-subject')).toBe('contract-contract_surgical_dismantle');
    expect(has(c, 'contract-clear')).toBe(false);
  });

  it('WT5-Rem-UI P1-2 & P1-3: tabs <-> subtabs <-> arsenal traversal, skipping subtabs, resetting stale arsenal memory, Inspector sync & 2P Presets/Liveries', () => {
    const rect = (x: number, y: number, w = 80, h = 28) => ({ x, y, w, h });
    const RECTS: Record<string, ReturnType<typeof rect>> = {
      'hangar-tab-loadout': rect(600, 140),
      'hangar-tab-evolutions': rect(700, 140),
      'hangar-tab-modules': rect(800, 140),
      'hangar-tab-blueprints': rect(900, 140),
      'hangar-tab-mastery': rect(1000, 140),
      'hangar-tab-squadron': rect(1100, 140),
      'squadron-subtab-rank': rect(600, 200),
      'squadron-subtab-presets': rect(720, 200),
      'squadron-subtab-liveries': rect(840, 200),
      'squadron-subtab-contracts': rect(960, 200),
      'squadron-rank-1': rect(600, 280),
      'squadron-rank-2': rect(600, 320),
      'squadron-rank-3': rect(600, 360),
      'squadron-rank-4': rect(600, 400),
      'squadron-rank-5': rect(600, 440),
      'squadron-rank-6': rect(600, 480),
      'preset-save-0': rect(720, 280),
      'preset-apply-0': rect(820, 280),
      'preset-save-1': rect(720, 360),
      'preset-apply-1': rect(820, 360),
      'preset-save-2': rect(720, 440),
      'preset-apply-2': rect(820, 440),
      'livery-equip-livery_crimson': rect(840, 280),
      'livery-buy-livery_arctic': rect(840, 360),
      'craft-evol_flame_backdraft': rect(700, 280),
      'craft-evol_spread_flak': rect(700, 360),
      'slot-avionics': rect(600, 500),
    };
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const r = RECTS[this.getAttribute('data-testid') ?? ''] ?? rect(4000, 4000, 1, 1);
      return { x: r.x, y: r.y, left: r.x, top: r.y, width: r.w, height: r.h, right: r.x + r.w, bottom: r.y + r.h, toJSON: () => r } as DOMRect;
    });

    const baseSave = hangarSnapshot({ salvage: 1_500, squadronRank: 2, squadronXp: 200 }).save;
    const save: SquadronSaveV2 = {
      ...baseSave,
      equippedLiveries: ['livery_crimson', 'livery_crimson'],
      loadoutPresets: [{ id: 'preset_1', name: 'Boss Rush', loadout: baseSave.p1Loadout }],
    };
    const actions = mockActions({
      savePreset: vi.fn(() => true),
      applyPreset: vi.fn(() => true),
      purchaseLivery: vi.fn(() => true),
    });

    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot(save, { mode: 'coop' }), actions }));

    // Focus a deep item in LOADOUT (populates `arsenal` zone memory with a deep index).
    focusEl(c, 'slot-avionics');
    expect(activeTestId()).toBe('slot-avionics');

    // Switch to EVOS via `e`: non-Squadron tab skips `subtabs` and resets stale `arsenal` zone memory.
    press('e');
    expect(activeTab(c)).toBe('evolutions');
    expect(activeTestId()).toBe('hangar-tab-evolutions');
    press('ArrowDown');
    expect(activeTestId()).toBe('craft-evol_flame_backdraft');
    press('ArrowUp');
    expect(activeTestId()).toBe('hangar-tab-evolutions');

    // Switch to SQUADRON -> tabs -> ArrowDown lands in `subtabs` -> ArrowDown lands in `arsenal` -> ArrowUp returns to `subtabs` -> ArrowUp returns to `tabs`.
    click(c, 'hangar-tab-squadron');
    expect(activeTestId()).toBe('hangar-tab-squadron');
    press('ArrowDown');
    expect(document.activeElement?.getAttribute('data-nav-zone')).toBe('subtabs');
    focusEl(c, 'squadron-subtab-rank');
    press('ArrowDown');
    expect(activeTestId()).toBe('squadron-rank-1');
    // Move deep inside RANK & PERKS (Rank 5).
    focusEl(c, 'squadron-rank-5');
    expect(activeTestId()).toBe('squadron-rank-5');
    // Traverse back up to subtabs, switch to LIVERIES, inspect an affordable buyable livery.
    focusEl(c, 'squadron-subtab-liveries');
    press('Enter');
    expect(byId(c, 'hangar-inspector').getAttribute('data-subject')).toBe('livery-livery_crimson');
    // In 2P co-op, auto-contrast notice AND Inspector chip render when P1/P2 share colorGroup.
    expect(has(c, 'livery-contrast-notice')).toBe(true);
    expect(byId(c, 'hangar-inspector').textContent).toContain('2P CO-OP: AUTO-CONTRAST TRIM');

    focusEl(c, 'livery-buy-livery_arctic');
    expect(byId(c, 'hangar-inspector').getAttribute('data-subject')).toBe('livery-livery_arctic');
    expect(byId(c, 'inspector-action').textContent).toContain('BUY & EQUIP');

    // Switch to PRESETS sub-pill -> Inspector MUST immediately sync to Preset Slot 1 (no stale BUY & EQUIP livery!)
    // AND stale `arsenal` zone memory must reset so ArrowDown lands cleanly on item 0 (`preset-save-0`).
    focusEl(c, 'squadron-subtab-presets');
    press('Enter');
    expect(byId(c, 'hangar-inspector').getAttribute('data-subject')).toBe('preset-0');
    expect(byId(c, 'inspector-action').textContent).not.toContain('BUY & EQUIP');
    press('ArrowDown');
    expect(activeTestId()).toBe('preset-save-0');
    press('ArrowUp');
    expect(activeTestId()).toBe('squadron-subtab-presets');
    press('ArrowUp');
    expect(document.activeElement?.getAttribute('data-nav-zone')).toBe('tabs');

    // 2P Presets & Liveries equip: switch pilot to 2P and verify pilot=1 is passed.
    click(c, 'pilot-select-p2');
    click(c, 'preset-save-1');
    expect(actions.savePreset).toHaveBeenCalledWith(1, undefined, 1);
    click(c, 'preset-apply-0');
    expect(actions.applyPreset).toHaveBeenCalledWith(0, 1);
    click(c, 'squadron-subtab-liveries');
    click(c, 'livery-equip-livery_amber');
    expect(actions.equipLivery).toHaveBeenCalledWith(1, 'livery_amber');
  });

  it('WT5-Rem-UI Mastery polish: shows NEED SALVAGE when XP is met and missing XP delta in Inspector', () => {
    const baseSave = hangarSnapshot({ salvage: 10 }).save;
    const save: SquadronSaveV2 = {
      ...baseSave,
      weaponMastery: {
        ...baseSave.weaponMastery,
        wpn_spread: { xp: 150, unlockedNodeIds: [] }, // N1 needs 120 XP (met) + 60 Salvage (short -> NEED SALVAGE)
        wpn_flame: { xp: 40, unlockedNodeIds: [] }, // N1 needs 120 XP (short by 80 XP -> NEED 80 MORE XP)
      },
    };
    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot(save), actions: mockActions() }));
    click(c, 'hangar-tab-mastery');
    expect(byId(c, 'unlock-mastery-wpn_spread-0').textContent).toContain('NEED SALVAGE');
    expect(byId(c, 'unlock-mastery-wpn_spread-0').textContent).not.toContain('LOCKED');

    focusEl(c, 'unlock-mastery-wpn_flame-0');
    expect(byId(c, 'hangar-inspector').textContent).toContain('NEED 80 MORE XP');
  });

  it('ModulePanel and Inspector show crimson Drone Focus no-wingman warning when wingman slot is empty', () => {
    const actions = mockActions();
    const emptySave = hangarSnapshot({ salvage: 500, techTier: 3 }).save;
    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot(emptySave), actions }));
    click(c, 'hangar-tab-modules');
    expect(has(c, 'drone-focus-warning')).toBe(true);
    expect(byId(c, 'drone-focus-warning').textContent).toContain('NO WINGMAN EQUIPPED');
    unmount();

    // Once a wingman module is equipped, the warning disappears.
    const withWingman: SquadronSaveV2 = {
      ...emptySave,
      p1Loadout: {
        ...emptySave.p1Loadout,
        modules: {
          ...emptySave.p1Loadout.modules,
          wingman: { moduleId: 'mod_wing_point_defense', tier: 'standard' },
        },
      },
    };
    const c2 = mount(createElement(HangarScreen, { snapshot: hangarSnapshot(withWingman), actions }));
    click(c2, 'hangar-tab-modules');
    expect(has(c2, 'drone-focus-warning')).toBe(false);
  });
});
