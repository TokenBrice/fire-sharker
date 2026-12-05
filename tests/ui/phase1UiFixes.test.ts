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
      save: {
        ...base.save,
        p1Loadout: { ...base.save.p1Loadout, primaryWeaponId: 'wpn_beam', primaryEvolutionId: null, secondaryWeaponId: 'wpn_spread', secondaryEvolutionId: null },
      },
    });
    const c = mount(createElement(CombatFrame, { snapshot, actions: mockActions(), canvasMountRef: { current: null } }));
    expect(c.querySelector('[data-testid="hud-weapon-p1"]')?.textContent).toBe(WEAPON_SHORT.wpn_flame);
    const panel = c.querySelector<HTMLElement>('[data-testid="hud-loadout-p1"]');
    expect(panel?.dataset['weapon']).toBe('wpn_flame');
    expect(panel?.dataset['secondary']).toBe('');
    expect(panel?.textContent).toContain('NO SECONDARY');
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
