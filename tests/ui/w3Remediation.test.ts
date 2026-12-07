// @vitest-environment jsdom
// Wave 3 Council Remediation regressions covering ALL P0, P1, and P2 UI findings.
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameActions, HudSnapshot, PilotHudSnapshot } from '@app/hudStore';
import { BOON_ORDER, BOONS } from '@content/boons';
import { WEAPONS } from '@content/weapons';
import { getWeaponTier, type ActiveBoonEntry, type DraftOption } from '@content/types';
import { CombatFrame } from '@ui/hud/CombatFrame';
import { HangarScreen } from '@ui/hangar/HangarScreen';
import { mirrorActivePerks } from '@ui/hangar/hangarModel';
import { KEYBOARD_PRIMARY, NO_INPUT } from '@ui/nav/useFocusNav';
import { DebriefOverlay } from '@ui/overlays/DebriefOverlay';
import { PauseOverlay } from '@ui/overlays/PauseOverlay';
import { RetrofitPickerOverlay, coopNavBindings } from '@ui/overlays/RetrofitPickerOverlay';
import { WeaponSelectOverlay } from '@ui/overlays/WeaponSelectOverlay';
import { PREVIEW_PLAYER_X, PatternSim, SEEKER_LAUNCH_COAST_TICKS, SEEKER_MAX_TURN_RAD, falloffAt, powerScore } from '@ui/viz/patternModel';
import { SOCKET_LABEL } from '@ui/viz/ShipSchematic';
import { ShotPatternPreview, shouldRenderStaticPreview } from '@ui/viz/ShotPatternPreview';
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

let rafQueue: FrameRequestCallback[] = [];
const pads: (Gamepad | null)[] = [null, null, null, null];

function fakePad(index: number, pressedButtons: readonly number[]): Gamepad {
  const buttons = Array.from({ length: 16 }, (_, b) => ({
    pressed: pressedButtons.includes(b),
    touched: false,
    value: pressedButtons.includes(b) ? 1 : 0,
  }));
  return {
    index,
    id: `Xbox Controller ${index}`,
    connected: true,
    buttons,
    axes: [0, 0, 0, 0],
    mapping: 'standard',
    timestamp: 0,
    hapticActuals: [],
    vibrationActuator: null,
  } as unknown as Gamepad;
}

async function frames(n = 1): Promise<void> {
  for (let i = 0; i < n; i++) {
    await act(async () => {
      const q = rafQueue;
      rafQueue = [];
      for (const cb of q) cb(performance.now());
      await Promise.resolve();
    });
  }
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

beforeEach(() => {
  rafQueue = [];
  pads.fill(null);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    rafQueue.push(cb);
    return rafQueue.length;
  });
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => pads });
});

afterEach(() => {
  const r = root;
  if (r) act(() => r.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const byId = (c: HTMLElement, id: string): HTMLElement => {
  const el = c.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  if (!el) throw new Error(`missing ${id}`);
  return el;
};

const tap = (key: string, init: KeyboardEventInit = {}): void => {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  });
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true, ...init }));
  });
};

const DRAFT_OPTIONS_P1: readonly DraftOption[] = [
  { kind: 'boon', id: 'boon_inferno_cinder_shots', sponsorId: 'inferno', weaponId: null, rarity: 'common', nextRank: 1 },
  { kind: 'boon', id: 'boon_volt_static_arc', sponsorId: 'volt', weaponId: null, rarity: 'rare', nextRank: 2 },
  { kind: 'boon', id: 'boon_aegis_reinforced_cell', sponsorId: 'aegis', weaponId: null, rarity: 'common', nextRank: 1 },
];

const DRAFT_OPTIONS_P2: readonly DraftOption[] = [
  { kind: 'boon', id: 'boon_swarm_flank_turrets', sponsorId: 'swarm', weaponId: null, rarity: 'common', nextRank: 1 },
  { kind: 'boon', id: 'boon_ballistics_armor_breaker', sponsorId: 'ballistics', weaponId: null, rarity: 'rare', nextRank: 1 },
  { kind: 'boon', id: 'boon_inferno_napalm_barrage', sponsorId: 'inferno', weaponId: null, rarity: 'common', nextRank: 1 },
];

function coopDraftSnapshot(patch: Partial<HudSnapshot> = {}): HudSnapshot {
  const base = makeHudSnapshot({ screen: 'combat', mode: 'coop', phase: 'RetrofitOffer' });
  return makeHudSnapshot({
    screen: 'combat',
    mode: 'coop',
    phase: 'RetrofitOffer',
    coopInputStatus: { valid: true, reason: 'ok', p1Source: 'keyboard', p2Source: 'gamepad:0' },
    pilots: [{ ...base.pilots[0], status: 'Alive' }, { ...base.pilots[1], status: 'Alive' }],
    draftOffer: {
      ...base.draftOffer,
      active: true,
      draftKind: 'boon',
      isBossDraft: false,
      pickIndex: 1,
      draftTotal: 1,
      pendingQueue: [],
      sharedRerollsRemaining: 2,
      options: [DRAFT_OPTIONS_P1, DRAFT_OPTIONS_P2],
      confirmed: [false, false],
      chosen: [null, null],
    },
    ...patch,
  });
}

describe('P0-1: Co-op draft keyboard ownership when P1 pad disconnects', () => {
  it('assigns NO_INPUT to absent P1 and retains KEYBOARD_PRIMARY for P2 so Enter submits P2 pick', async () => {
    const bindings = coopNavBindings({ p1Source: 'none', p2Source: 'keyboard' });
    expect(bindings.p1.sources).toEqual([NO_INPUT]);
    expect(bindings.p2.sources).toEqual([KEYBOARD_PRIMARY]);

    const actions = mockActions();
    mount(
      createElement(RetrofitPickerOverlay, {
        snapshot: coopDraftSnapshot({
          coopInputStatus: { valid: false, reason: 'missing_p2_source', p1Source: 'none', p2Source: 'keyboard' },
        }),
        actions,
      }),
    );

    tap('Enter');
    await frames(1);
    expect(actions.submitDraftPick).toHaveBeenCalledTimes(1);
    expect(actions.submitDraftPick).toHaveBeenCalledWith(1, 'pick_0');
    expect(actions.submitDraftPick).not.toHaveBeenCalledWith(0, expect.anything());
  });
});

describe('P1-1: Co-op dedicated reroll buttons and vertical directional nav', () => {
  it('Down from card 2 reaches each pilot’s own Reroll button, Up returns to card 2, Left/Right never crosses', async () => {
    pads[0] = fakePad(0, []);
    const actions = mockActions();
    const c = mount(createElement(RetrofitPickerOverlay, { snapshot: coopDraftSnapshot(), actions }));
    await frames(1);

    // No ambiguous outer clickable wrapper around reroll buttons.
    expect(c.querySelector('.fs-rf-shared-reroll')).toBeNull();
    expect(byId(c, 'retrofit-reroll-p1').tagName).toBe('BUTTON');
    expect(byId(c, 'retrofit-reroll-p2').tagName).toBe('BUTTON');

    // P1 (keyboard): card 0 -> 1 -> 2 -> reroll (index 3), Left/Right stays on P1 reroll, Up returns to card 2.
    tap('ArrowDown');
    tap('ArrowDown');
    tap('ArrowDown');
    await frames(1);
    expect(byId(c, 'retrofit-reroll-p1').getAttribute('data-cursor')).toBe('true');
    expect(byId(c, 'retrofit-reroll-p2').getAttribute('data-cursor')).toBe('false');

    tap('ArrowRight');
    tap('ArrowLeft');
    await frames(1);
    expect(byId(c, 'retrofit-reroll-p1').getAttribute('data-cursor')).toBe('true');
    expect(byId(c, 'retrofit-reroll-p2').getAttribute('data-cursor')).toBe('false');

    tap('Enter');
    await frames(1);
    expect(actions.submitDraftPick).toHaveBeenCalledWith(0, 'reroll');

    tap('ArrowUp');
    await frames(1);
    expect(byId(c, 'retrofit-p1-option-2').getAttribute('data-cursor')).toBe('true');

    // P2 (gamepad:0): card 0 -> 1 -> 2 -> P2 reroll (index 3), D-pad Left/Right never crosses to P1, A triggers P2 reroll.
    for (let step = 0; step < 3; step++) {
      pads[0] = fakePad(0, [13]); // D-pad Down
      await frames(1);
      pads[0] = fakePad(0, []);
      await frames(1);
    }
    expect(byId(c, 'retrofit-reroll-p2').getAttribute('data-cursor')).toBe('true');

    pads[0] = fakePad(0, [14]); // D-pad Left
    await frames(1);
    pads[0] = fakePad(0, []);
    await frames(1);
    expect(byId(c, 'retrofit-reroll-p2').getAttribute('data-cursor')).toBe('true');

    pads[0] = fakePad(0, [0]); // A confirm
    await frames(2);
    expect(actions.submitDraftPick).toHaveBeenCalledWith(1, 'reroll');

    pads[0] = fakePad(0, []);
    await frames(1);
    pads[0] = fakePad(0, [12]); // D-pad Up
    await frames(1);
    expect(byId(c, 'retrofit-p2-option-2').getAttribute('data-cursor')).toBe('true');
  });
});

describe('P1-5: Confirmed co-op card rank delta never repeats N → N', () => {
  it('shows NEW · RANK 1 for confirmed rank-1 pick and RANK 1 → 2 for confirmed rank-2 upgrade', () => {
    const base = coopDraftSnapshot();
    const snap: HudSnapshot = {
      ...base,
      pilots: [
        {
          ...base.pilots[0],
          // Sim has already applied P1's confirmed pick to pilot.boons!
          boons: [
            { boonId: 'boon_inferno_cinder_shots', rarity: 'common', rank: 1 },
            { boonId: 'boon_volt_static_arc', rarity: 'rare', rank: 2 },
          ],
        },
        base.pilots[1],
      ],
      draftOffer: {
        ...base.draftOffer,
        confirmed: [true, false],
        chosen: [DRAFT_OPTIONS_P1[0]!, null],
      },
    };
    const c = mount(createElement(RetrofitPickerOverlay, { snapshot: snap, actions: mockActions() }));
    const card0Text = byId(c, 'retrofit-p1-option-0').textContent ?? '';
    expect(card0Text).toContain('NEW · RANK 1');
    expect(card0Text).not.toContain('RANK 1 → 1');

    // Now test confirmed Rank 2 upgrade (option 1).
    const snap2: HudSnapshot = {
      ...snap,
      draftOffer: {
        ...snap.draftOffer,
        chosen: [DRAFT_OPTIONS_P1[1]!, null],
      },
    };
    act(() => root?.render(createElement(RetrofitPickerOverlay, { snapshot: snap2, actions: mockActions() })));
    const card1Text = byId(c, 'retrofit-p1-option-1').textContent ?? '';
    expect(card1Text).toContain('RANK 1 → 2');
    expect(card1Text).not.toContain('RANK 2 → 2');
  });
});

describe('P0-3 + P1-6: Late-run Co-op Pause layout, distinct BOONS/HAMMERS, and swapped 2ND weapon', () => {
  it('renders 9 Boons + 2 Hammers per pilot side-by-side with distinct BOONS/HAMMERS counts and non-duplicate 2ND weapon', () => {
    const base = makeHudSnapshot({ screen: 'combat', mode: 'coop', paused: true });
    const nineBoons: readonly ActiveBoonEntry[] = BOON_ORDER.filter((id) => !BOONS[id].isDuo)
      .slice(0, 9)
      .map((boonId, i) => ({ boonId, rarity: i % 2 === 0 ? 'common' : 'rare', rank: ((i % 3) + 1) as 1 | 2 | 3 }));

    const p1: PilotHudSnapshot = {
      ...base.pilots[0],
      // Pilot 1 swapped onto secondary weapon (`wpn_flame`)!
      activeWeaponId: 'wpn_flame',
      secondaryWeaponId: 'wpn_flame',
      weaponLevel: 6,
      boons: nineBoons,
      build: {
        ...base.pilots[0].build,
        hammers: [
          { weaponId: 'wpn_spread', hammerId: 'ham1_spread_flak' },
          { weaponId: 'wpn_flame', hammerId: 'ham1_flame_jet_lance' },
        ],
        totalBoons: nineBoons.length,
      },
    };
    const p2: PilotHudSnapshot = {
      ...base.pilots[1],
      active: true,
      status: 'Alive',
      activeWeaponId: 'wpn_flamer',
      secondaryWeaponId: 'wpn_seeker',
      weaponLevel: 5,
      boons: nineBoons,
      build: {
        ...base.pilots[1].build,
        hammers: [
          { weaponId: 'wpn_flamer', hammerId: 'ham1_flamer_hydra_sweep' },
          { weaponId: 'wpn_flamer', hammerId: 'ham2_flamer_dragon_focus' },
        ],
        totalBoons: nineBoons.length,
      },
    };
    const snap = makeHudSnapshot({
      screen: 'combat',
      mode: 'coop',
      paused: true,
      coopInputStatus: { valid: true, reason: 'ok', p1Source: 'keyboard', p2Source: 'gamepad:0' },
      pilots: [p1, p2],
      saveV3: {
        ...base.saveV3,
        p1Loadout: { ...base.saveV3.p1Loadout, primaryWeaponId: 'wpn_spread', secondaryWeaponId: 'wpn_flame' },
      },
    });
    const c = mount(createElement(PauseOverlay, { snapshot: snap, actions: mockActions() }));
    expect(c.querySelector('.fs-run-pilots.is-coop')).not.toBeNull();
    expect(byId(c, 'pause-boons-count').textContent).toBe('18');
    expect(byId(c, 'pause-hammers-count').textContent).toBe('4');
    // Single-weapon Pause header shows only active focused weapon (no 2ND badge).
    const p1Head = byId(c, 'pause-weapons-p1').querySelector('.fs-run-pilot-head')?.textContent ?? '';
    expect(p1Head).toContain('SHARK TORCH');
    expect(p1Head).not.toContain('2ND');
    expect(byId(c, 'pause-build-p1').querySelectorAll('li')).toHaveLength(11);
    expect(byId(c, 'pause-build-p2').querySelectorAll('li')).toHaveLength(11);
  });
});

describe('P0-4 + P0-5 + P1-2: Weapon preview keyboard/gamepad levels, reducedFlash, and X/Square Hangar shortcut', () => {
  it('cycles/pins focused weapon preview level via keyboard (E/[/]/1-6) and gamepad (RB/LB) with inline cue', async () => {
    pads[0] = fakePad(0, []);
    const actions = mockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: makeHudSnapshot(), actions }));
    await frames(1);

    const preview = byId(c, 'preview-wpn_spread');
    expect(preview.getAttribute('data-pinned')).toBe('auto');
    expect(byId(c, 'preview-wpn_spread-cue').textContent).toContain('AUTO');

    // Keyboard E steps AUTO -> 1 -> 2
    tap('e');
    expect(preview.getAttribute('data-pinned')).toBe('1');
    expect(byId(c, 'preview-wpn_spread-cue').textContent).toContain('LV 1');
    tap(']');
    expect(preview.getAttribute('data-pinned')).toBe('2');
    tap('[');
    expect(preview.getAttribute('data-pinned')).toBe('1');
    tap('6');
    expect(preview.getAttribute('data-pinned')).toBe('6');

    // Gamepad RB (button 5) wraps 6 -> AUTO
    pads[0] = fakePad(0, [5]);
    await frames(1);
    pads[0] = fakePad(0, []);
    await frames(1);
    expect(preview.getAttribute('data-pinned')).toBe('auto');

    // Gamepad LB (button 4) steps AUTO -> 6
    pads[0] = fakePad(0, [4]);
    await frames(1);
    pads[0] = fakePad(0, []);
    await frames(1);
    expect(preview.getAttribute('data-pinned')).toBe('6');
  });

  it('gamepad X / Square (button 2) opens Hangar on WeaponSelectOverlay', async () => {
    pads[0] = fakePad(0, []);
    const actions = mockActions();
    mount(createElement(WeaponSelectOverlay, { snapshot: makeHudSnapshot(), actions }));
    await frames(1);

    pads[0] = fakePad(0, [2]); // X / Square
    await frames(2);
    expect(actions.openHangar).toHaveBeenCalledTimes(1);
  });

  it('reducedFlash setting switches ShotPatternPreview into static rendering (no rAF strobes) even when OS reduced-motion is off', () => {
    expect(shouldRenderStaticPreview(true, false)).toBe(true);
    expect(shouldRenderStaticPreview(false, false)).toBe(false);
    expect(shouldRenderStaticPreview(false, true)).toBe(true);

    const base = makeHudSnapshot();
    const rfSnap = makeHudSnapshot({
      saveV3: { ...base.saveV3, settings: { ...base.saveV3.settings, reducedFlash: true } },
    });
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: rfSnap, actions: mockActions() }));
    expect(byId(c, 'preview-wpn_spread').getAttribute('data-static')).toBe('true');

    // Also verify HangarScreen forwards reducedFlash and removes unreachable tabIndex=-1 Open Tech Tree button.
    act(() => root?.render(createElement(HangarScreen, { snapshot: { ...rfSnap, screen: 'hangar' }, actions: mockActions() })));
    expect(byId(c, 'bay-pattern').getAttribute('data-static')).toBe('true');
    expect(byId(c, 'mirror-perks-summary').querySelector('button[tabindex="-1"]')).toBeNull();
    expect(byId(c, 'mirror-perks-hint').textContent).toContain('TECH TREE [E / RB]');

    // Direct canvas rAF check with non-jsdom userAgent mock: reducedFlash=true never schedules rAF!
    const rafSpy = vi.fn(() => 1);
    vi.stubGlobal('requestAnimationFrame', rafSpy);
    const origUa = navigator.userAgent;
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Chromium' });
    const fakeCtx = {
      setTransform: vi.fn(),
      fillRect: vi.fn(),
      imageSmoothingEnabled: false,
      fillStyle: '',
      globalAlpha: 1,
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx as never);
    try {
      act(() =>
        root?.render(
          createElement(ShotPatternPreview, { weaponId: 'wpn_spread', level: 3, reducedFlash: true, testId: 'direct-spp' }),
        ),
      );
      expect(rafSpy).not.toHaveBeenCalled();

      act(() =>
        root?.render(
          createElement(ShotPatternPreview, { weaponId: 'wpn_spread', level: 3, reducedFlash: false, testId: 'direct-spp' }),
        ),
      );
      expect(rafSpy).toHaveBeenCalled();

      // v0.5 fillRect-only mount safety across ALL 5 weapons (zero arc/stroke/beginPath calls on minimal Canvas2D stub!)
      for (const weaponId of ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer'] as const) {
        for (const lv of [1, 6] as const) {
          (fakeCtx.fillRect as ReturnType<typeof vi.fn>).mockClear();
          expect(() => {
            act(() =>
              root?.render(
                createElement(ShotPatternPreview, { weaponId, level: lv, reducedFlash: true, testId: `fillrect-${weaponId}-${lv}` }),
              ),
            );
          }, `fillRect-only mount ${weaponId} Lv${lv}`).not.toThrow();
          expect(fakeCtx.fillRect, `fillRect called for ${weaponId} Lv${lv}`).toHaveBeenCalled();
        }
      }
    } finally {
      Object.defineProperty(navigator, 'userAgent', { configurable: true, value: origUa });
    }
  });
});

describe('P1-3: Modal Tab / Shift+Tab focus trap & focus restoration', () => {
  it('traps Tab inside PauseOverlay mounted over CombatFrame so focus never escapes to Pause/Fullscreen buttons', () => {
    const snap = makeHudSnapshot({ screen: 'combat', paused: true });
    const c = mount(
      createElement(
        CombatFrame,
        { snapshot: snap, actions: mockActions(), canvasMountRef: { current: null } },
        createElement(PauseOverlay, { snapshot: snap, actions: mockActions() }),
      ),
    );
    const modal = byId(c, 'pause-overlay');
    expect(byId(c, 'btn-fullscreen').getAttribute('tabindex')).toBe('-1');
    expect(byId(c, 'btn-pause').getAttribute('tabindex')).toBe('-1');

    for (let i = 0; i < 20; i++) {
      tap('Tab');
      expect(modal.contains(document.activeElement)).toBe(true);
    }
    for (let i = 0; i < 5; i++) {
      tap('Tab', { shiftKey: true });
      expect(modal.contains(document.activeElement)).toBe(true);
    }
  });

  it('traps Tab inside OptionsOverlay and restores focus to open-options button on close', () => {
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: makeHudSnapshot(), actions: mockActions() }));
    const openBtn = byId(c, 'open-options');
    act(() => openBtn.focus());
    act(() => openBtn.click());

    const opts = byId(c, 'options-overlay');
    for (let i = 0; i < 16; i++) {
      tap('Tab');
      expect(opts.contains(document.activeElement)).toBe(true);
    }
    act(() => byId(c, 'options-close').click());
    expect(c.querySelector('[data-testid="options-overlay"]')).toBeNull();
    expect(document.activeElement).toBe(openBtn);
  });

  it('traps Tab inside DebriefOverlay', () => {
    const snap = makeHudSnapshot({
      screen: 'combat',
      debrief: {
        outcome: 'victory',
        mode: 'solo',
        tick: 600,
        score: 5_000,
        finalStateHash: 1,
        bossDefeated: true,
        bossTimedOut: false,
        bossFullDismantled: false,
        sectorNoHit: false,
        rewards: {
          salvage: 100,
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
    const c = mount(
      createElement(
        CombatFrame,
        { snapshot: snap, actions: mockActions(), canvasMountRef: { current: null } },
        createElement(DebriefOverlay, { snapshot: snap, actions: mockActions() }),
      ),
    );
    const modal = byId(c, 'debrief-overlay');
    for (let i = 0; i < 8; i++) {
      tap('Tab');
      expect(modal.contains(document.activeElement)).toBe(true);
    }
  });
});

describe('P1-4 + P2-10 + P1-6: CombatFrame single captions, active weapon Hammers, dynamic cooldown, Phantom & Purist readouts', () => {
  it('suppresses wing alert duplicate when BossStrip banner is active, aligns miniboss_caution to [CHIME], filters active weapon Hammers, and shows dynamic 40s/32s cooldown', () => {
    const base = makeHudSnapshot({ screen: 'combat' });
    const p1: PilotHudSnapshot = {
      ...base.pilots[0],
      activeWeaponId: 'wpn_flame',
      secondaryWeaponId: 'wpn_flame',
      chargeMintCooldownTicks: 600,
      build: {
        ...base.pilots[0].build,
        hammers: [
          { weaponId: 'wpn_spread', hammerId: 'ham1_spread_flak' },
          { weaponId: 'wpn_flame', hammerId: 'ham1_flame_jet_lance' },
        ],
      },
    };
    const snap = makeHudSnapshot({
      screen: 'combat',
      pilots: [p1, base.pilots[1]],
      boss: { ...base.boss, active: true, bossId: 'boss_s1_colossus', warningBannerTicks: 60 },
      banner: { kind: 'boss_warning', headline: 'WARNING!', ticksRemaining: 60, totalTicks: 120 },
      alertBanner: '[KLAXON] BOSS WARNING',
    });
    const c = mount(createElement(CombatFrame, { snapshot: snap, actions: mockActions(), canvasMountRef: { current: null } }));

    // Strictly ONE audio caption, ZERO wing duplicate alert!
    expect(c.querySelectorAll('[data-testid="hud-audio-caption"]')).toHaveLength(1);
    expect(c.querySelectorAll('.fs-wing-foot .fs-alert, .fs-wing-foot .fs-audio-caption')).toHaveLength(0);

    // Active weapon (`wpn_flame`) shows ONLY Jet Lance hammer, NOT Spread's Flak hammer!
    const hammersText = byId(c, 'hud-hammers-p1').textContent ?? '';
    expect(hammersText).toContain('JET LANCE');
    expect(hammersText).not.toContain('FLAK');

    // Dynamic cooldown: 40s base -> 32s with mirror_shield_cap >= 1 -> 40s under Purist Run!
    expect(byId(c, 'hud-mint-cooldown-p1').textContent).toContain('40s COOLDOWN');

    const withMirror = {
      ...snap,
      saveV3: { ...snap.saveV3, mirrorRanks: { ...snap.saveV3.mirrorRanks, mirror_shield_cap: 1 } },
    };
    act(() => root?.render(createElement(CombatFrame, { snapshot: withMirror, actions: mockActions(), canvasMountRef: { current: null } })));
    expect(byId(c, 'hud-mint-cooldown-p1').textContent).toContain('32s COOLDOWN');

    const withPurist = {
      ...withMirror,
      saveV3: { ...withMirror.saveV3, contracts: { ...withMirror.saveV3.contracts, armedId: 'contract_purist_run' } },
    };
    act(() => root?.render(createElement(CombatFrame, { snapshot: withPurist, actions: mockActions(), canvasMountRef: { current: null } })));
    expect(byId(c, 'hud-mint-cooldown-p1').textContent).toContain('40s COOLDOWN');

    // miniboss_caution fallback caption aligns to [CHIME]
    const cautionSnap = {
      ...snap,
      boss: { ...base.boss, active: false, bossId: null, warningBannerTicks: 0 },
      banner: { kind: 'miniboss_caution' as const, headline: 'CAUTION', ticksRemaining: 60, totalTicks: 120 },
      alertBanner: null,
    };
    act(() => root?.render(createElement(CombatFrame, { snapshot: cautionSnap, actions: mockActions(), canvasMountRef: { current: null } })));
    expect(byId(c, 'hud-audio-caption').textContent).toBe('[CHIME] CAUTION');
  });

  it('respects Phantom 1-shield cap and displays PURIST RUN · MIRROR OFF · MK-I ENFORCED across Hangar, Contracts, and Flight Deck', () => {
    const perksPhantom = mirrorActivePerks({ mirror_shield_cap: 2 }, { airframeId: 'chassis_phantom' });
    expect(perksPhantom.map((p) => p.label)).toContain('1 MAX SHIELD (PHANTOM CAP)');
    expect(perksPhantom.map((p) => p.label)).not.toContain('2 MAX SHIELDS');

    const perksPurist = mirrorActivePerks({ mirror_shield_cap: 2, mirror_thrusters: 2 }, { armedContractId: 'contract_purist_run' });
    expect(perksPurist).toHaveLength(1);
    expect(perksPurist[0]!.label).toBe('PURIST RUN · MIRROR OFF · MK-I ENFORCED');

    const base = makeHudSnapshot();
    const puristSnap = makeHudSnapshot({
      saveV3: {
        ...base.saveV3,
        contracts: { ...base.saveV3.contracts, armedId: 'contract_purist_run' },
      },
    });
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: puristSnap, actions: mockActions() }));
    expect(byId(c, 'flight-deck-purist-badge').textContent).toBe('PURIST RUN · MIRROR OFF · MK-I ENFORCED');

    act(() => root?.render(createElement(HangarScreen, { snapshot: { ...puristSnap, screen: 'hangar' }, actions: mockActions() })));
    expect(byId(c, 'purist-perks-badge').textContent).toBe('PURIST RUN · MIRROR OFF · MK-I ENFORCED');
    act(() => byId(c, 'hangar-tab-squadron').click());
    act(() => byId(c, 'squadron-subtab-contracts').click());
    expect(byId(c, 'purist-contract-notice').textContent).toBe('PURIST RUN · MIRROR OFF · MK-I ENFORCED');
  });
});

describe('P1-7 + P1-8: Seeker/Flamer preview parity & retired schematic sockets removed', () => {
  it('wpn_seeker preview matches v0.6 sim turn rate (22 Ang/t) with an 8-tick straight wing-pod launch coast before homing engages', () => {
    expect(SEEKER_MAX_TURN_RAD).toBeCloseTo((22 / 1024) * Math.PI * 2, 6);
    expect(SEEKER_LAUNCH_COAST_TICKS).toBe(8);
    const sim = new PatternSim({ weaponId: 'wpn_seeker', level: 2 });
    sim.step(); // fires on tick 0: wing-pod fan launch at age 0, zero steering on the launch step
    const homing = sim.shots.find((s) => s.kind === 'seeker_homing');
    expect(homing).toBeDefined();
    if (homing) {
      // Macross bloom: launched outward along the wing-pod fan angle (never straight up the centre lane).
      const launchVx = homing.vx;
      const launchVy = homing.vy;
      expect(launchVx).not.toBe(0);
      expect(Math.sign(launchVx)).toBe(Math.sign(homing.x - PREVIEW_PLAYER_X));
      let prevAng = Math.atan2(launchVy, launchVx);

      // Launch coast (age 0..7): velocity untouched, so every step flies dead straight along the fan angle (diff === 0).
      for (let step = 2; step <= SEEKER_LAUNCH_COAST_TICKS; step++) {
        sim.step();
        const ang = Math.atan2(homing.vy, homing.vx);
        expect(Math.abs(ang - prevAng)).toBe(0);
        expect(homing.vx).toBe(launchVx);
        expect(homing.vy).toBe(launchVy);
        prevAng = ang;
      }
      expect(homing.age).toBe(SEEKER_LAUNCH_COAST_TICKS);
      expect(homing.hit.size).toBe(0);

      // Coast complete (age >= 8): homing engages on this very step, clamped to the sim's 22 Ang/t turn rate.
      sim.step();
      const ang2 = Math.atan2(homing.vy, homing.vx);
      const diff = Math.abs(ang2 - prevAng);
      expect(diff).toBeGreaterThan(0);
      expect(diff).toBeLessThanOrEqual(SEEKER_MAX_TURN_RAD + 1e-6);
      expect(Math.hypot(homing.vx, homing.vy)).toBeCloseTo(homing.speed, 9);
    }
  });

  it('wpn_flamer powerScore accounts for full static center core + 0.28× duty cycle on sweeping flank emitters', () => {
    const tier = getWeaponTier(WEAPONS.wpn_flamer, 6);
    expect(tier.emitters.length).toBeGreaterThan(2);
    const coreSum = tier.emitters
      .filter((e) => (e.sweepSide ?? 0) === 0)
      .reduce((acc, e) => acc + e.damageSub * e.count, 0);
    const sweepSum = tier.emitters
      .filter((e) => (e.sweepSide ?? 0) !== 0)
      .reduce((acc, e) => acc + e.damageSub * e.count, 0);
    const expected = ((coreSum + sweepSum * 0.28) * falloffAt('wpn_flamer', 96) * 60) / tier.cooldownTicks / 100;
    const inflatedAll = ((coreSum + sweepSum) * falloffAt('wpn_flamer', 96) * 60) / tier.cooldownTicks / 100;
    expect(powerScore('wpn_flamer', 6)).toBeCloseTo(expected, 4);
    expect(powerScore('wpn_flamer', 6)).toBeLessThan(inflatedAll);
  });

  it('ShipSchematic exposes only the single active primary hardpoint socket', () => {
    expect(Object.keys(SOCKET_LABEL)).toEqual(['primary']);
  });
});

describe('Final Release Council fixes: Pause chips, active-run weapon/cooldown, Squadron hint', () => {
  it('Pause shows active-run Flight Deck weapon (never stale saved Hangar weapon or 2ND badge)', () => {
    const base = makeHudSnapshot({ screen: 'combat', paused: true });
    const snap = makeHudSnapshot({
      screen: 'combat',
      paused: true,
      saveV3: {
        ...base.saveV3,
        p1Loadout: { airframeId: 'chassis_balanced', primaryWeaponId: 'wpn_spread', secondaryWeaponId: null },
      },
      pilots: [
        {
          ...base.pilots[0],
          activeWeaponId: 'wpn_flamer',
          primaryWeaponId: 'wpn_flamer',
          activeWeaponSlot: 0,
          secondaryWeaponId: null,
        },
        base.pilots[1],
      ],
    });
    const c = mount(createElement(PauseOverlay, { snapshot: snap, actions: mockActions() }));
    expect(byId(c, 'pause-weapons-p1').textContent).toContain('FLAMER');
    expect(byId(c, 'pause-weapons-p1').textContent).not.toContain('SPREAD');
    expect(byId(c, 'pause-weapons-p1').textContent).not.toContain('2ND');
  });

  it('CombatFrame reads active-run minChargeRechargeTicks (32s in Boss Practice even when Purist is armed in Hangar)', () => {
    const base = makeHudSnapshot({ screen: 'combat' });
    const snap = makeHudSnapshot({
      screen: 'combat',
      saveV3: {
        ...base.saveV3,
        mirrorRanks: { ...base.saveV3.mirrorRanks, mirror_shield_cap: 1 },
        contracts: { armedId: 'contract_purist_run', completedIds: [] },
      },
      pilots: [
        {
          ...base.pilots[0],
          shieldCharges: 0,
          chargeMintCooldownTicks: 1_920,
          minChargeRechargeTicks: 1_920,
        },
        base.pilots[1],
      ],
    });
    const c = mount(createElement(CombatFrame, { snapshot: snap, actions: mockActions(), canvasMountRef: { current: null } }));
    expect(byId(c, 'hud-pilot-p1').textContent).toContain('32s COOLDOWN');
    expect(byId(c, 'hud-pilot-p1').textContent).not.toContain('40s COOLDOWN');
  });

  it('Hangar empty Mirror hint switches to TECH TREE [Q / LB] when viewing Squadron tab', () => {
    const snap = makeHudSnapshot({ screen: 'hangar' });
    const c = mount(createElement(HangarScreen, { snapshot: snap, actions: mockActions() }));
    expect(byId(c, 'mirror-perks-hint').textContent).toBe('TECH TREE [E / RB]');
    act(() => byId(c, 'hangar-tab-squadron').click());
    expect(byId(c, 'mirror-perks-hint').textContent).toBe('TECH TREE [Q / LB]');
  });
});
