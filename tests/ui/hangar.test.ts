// @vitest-environment jsdom
// Phase 2 committee regressions for the Hangar: preview blueprints can't burn Fragments,
// no duplicate ui_confirm / ui_error on craft, blocked invalid 2P launch, and the full
// starter-weapon trinity across both hardpoints.
import { createElement } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CoopInputBannerState, GameActions, HudSnapshot } from '@app/hudStore';
import type { SquadronSaveV1 } from '@content/saveTypes';
import type { BlueprintId } from '@content/types';
import { BLUEPRINTS, V01B_PLAYABLE_EVOLUTIONS, V01B_PLAYABLE_MODULES } from '@content/modules';
import { HangarScreen } from '@ui/hangar/HangarScreen';
import { blueprintState, isBlueprintTargetPlayable } from '@ui/hangar/hangarModel';
import { craftWithCue } from '@ui/hangar/panelNav';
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

afterEach(() => {
  const r = root;
  if (r) act(() => r.unmount());
  host?.remove();
  root = null;
  host = null;
});

const byId = (c: HTMLElement, id: string): HTMLElement => {
  const el = c.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  if (!el) throw new Error(`missing ${id}`);
  return el;
};
const click = (c: HTMLElement, id: string): void => act(() => byId(c, id).click());

function hangarSnapshot(savePatch: Partial<SquadronSaveV1> = {}, patch: Partial<HudSnapshot> = {}): HudSnapshot {
  const base = makeHudSnapshot();
  return makeHudSnapshot({ screen: 'hangar', save: { ...base.save, ...savePatch }, ...patch });
}

const ALL_BLUEPRINTS = Object.keys(BLUEPRINTS) as BlueprintId[];
const PREVIEW_BP: BlueprintId = 'bp_mod_shield_reinforced_cell';
const PLAYABLE_BP: BlueprintId = 'bp_mod_wing_point_defense';

describe('blueprint preview gate', () => {
  it('blueprints whose target is not v0.1b-playable are previews, never exchangeable', () => {
    const rich = hangarSnapshot({ blueprintFragments: 9 }).save;
    for (const id of ALL_BLUEPRINTS) {
      const t = BLUEPRINTS[id].target;
      const playable = t.kind === 'module' ? V01B_PLAYABLE_MODULES.has(t.moduleId) : V01B_PLAYABLE_EVOLUTIONS.has(t.evolutionId);
      expect(isBlueprintTargetPlayable(id)).toBe(playable);
      expect(blueprintState(rich, id)).toBe(playable ? 'exchangeable' : 'preview');
    }
    expect(blueprintState(rich, PREVIEW_BP)).toBe('preview');
    // An already-unlocked blueprint stays unlocked even if its target is a preview.
    expect(blueprintState({ ...rich, unlockedBlueprints: [PREVIEW_BP] }, PREVIEW_BP)).toBe('unlocked');
  });

  it('BlueprintPanel badges previews and refuses to spend Fragments on them', () => {
    const actions = mockActions();
    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot({ blueprintFragments: 9 }), actions }));
    click(c, 'hangar-tab-blueprints');
    expect(byId(c, `blueprint-${PREVIEW_BP}`).getAttribute('data-state')).toBe('preview');
    expect(byId(c, `blueprint-preview-${PREVIEW_BP}`).textContent).toContain('PREVIEW · POST-v0.1');
    const btn = byId(c, `unlock-${PREVIEW_BP}`);
    expect(btn.getAttribute('aria-disabled')).toBe('true');
    click(c, `unlock-${PREVIEW_BP}`);
    expect(actions.unlockBlueprintWithFragments).not.toHaveBeenCalled();
    // Playable blueprints are still exchangeable.
    expect(byId(c, `blueprint-${PLAYABLE_BP}`).getAttribute('data-state')).toBe('exchangeable');
    expect(c.querySelector(`[data-testid="blueprint-preview-${PLAYABLE_BP}"]`)).toBeNull();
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

  it('LAUNCH is disabled while 2P inputs are invalid', () => {
    const actions = mockActions();
    const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot({}, { mode: 'coop', coopInputStatus: MISSING_P2 }), actions }));
    const launch = byId(c, 'launch-sortie');
    expect(launch.getAttribute('aria-disabled')).toBe('true');
    expect(launch.textContent).toContain('NEED 2P INPUT');
    click(c, 'launch-sortie');
    expect(actions.startSortie).not.toHaveBeenCalled();
    expect(byId(c, 'coop-warning').textContent).not.toContain('SECONDARY KEYBOARD');
  });

  it('LAUNCH works for valid 2P and for solo', () => {
    for (const patch of [{ mode: 'coop' as const, coopInputStatus: VALID }, { mode: 'solo' as const, coopInputStatus: MISSING_P2 }]) {
      const actions = mockActions();
      const c = mount(createElement(HangarScreen, { snapshot: hangarSnapshot({}, patch), actions }));
      click(c, 'launch-sortie');
      expect(actions.startSortie).toHaveBeenCalledWith({ mode: patch.mode });
      act(() => root?.unmount());
      root = null;
      host?.remove();
    }
  });
});

describe('loadout: full starter-weapon trinity', () => {
  it('with all 3 weapons unlocked, both hardpoints expose and swap the whole trinity', () => {
    const base = makeHudSnapshot().save;
    const save: Partial<SquadronSaveV1> = {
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
});
