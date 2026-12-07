// @vitest-environment jsdom
// Phase 2 committee regressions for the overlays: held-button edge guard on mount, 2P
// Retrofit source ownership, DownedBeacon auto-confirm, empty-card guard, blocked 2P
// launches and the mid-combat 2P disconnect warning on Pause.
import { createElement } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoopInputBannerState, GameActions, HudSnapshot } from '@app/hudStore';
import { RETROFITS } from '@content/retrofits';
import type { RetrofitId } from '@content/types';
import type { PilotStatus } from '@sim/state/world';
import { isPilotBenched, retrofitBenchedLabel, synergyLabel } from '@ui/format';
import { DebriefOverlay } from '@ui/overlays/DebriefOverlay';
import type { DebriefSummarySnapshot } from '@app/hudStore';
import { KEYBOARD_PRIMARY, KEYBOARD_SECONDARY, gamepadSource, heldGamepadNavButtons } from '@ui/nav/useFocusNav';
import { CoopInputWarning, coopWarningText, isCoopInputBlocked } from '@ui/overlays/CoopInputWarning';
import { PauseOverlay } from '@ui/overlays/PauseOverlay';
import { RetrofitPickerOverlay, coopNavBindings } from '@ui/overlays/RetrofitPickerOverlay';
import { WeaponSelectOverlay } from '@ui/overlays/WeaponSelectOverlay';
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

// ── manual rAF + gamepad stubs ───────────────────────────────────────────────
let rafQueue: FrameRequestCallback[] = [];
const pads: (Gamepad | null)[] = [null, null, null, null];

function fakePad(index: number, pressedButtons: readonly number[]): Gamepad {
  const buttons = Array.from({ length: 16 }, (_, b) => ({ pressed: pressedButtons.includes(b), touched: false, value: pressedButtons.includes(b) ? 1 : 0 }));
  return { index, id: `pad${index}`, connected: true, buttons, axes: [0, 0, 0, 0], mapping: 'standard', timestamp: 0, hapticActuals: [], vibrationActuator: null } as unknown as Gamepad;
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
  vi.unstubAllGlobals();
});

const byId = (c: HTMLElement, id: string): HTMLElement => {
  const el = c.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  if (!el) throw new Error(`missing ${id}`);
  return el;
};
const click = (c: HTMLElement, id: string): void => act(() => byId(c, id).click());

const RETROFIT_IDS = Object.keys(RETROFITS) as RetrofitId[];
const VALID_KB_PAD: CoopInputBannerState = { valid: true, reason: 'ok', p1Source: 'keyboard', p2Source: 'gamepad:0' };
const MISSING_P2: CoopInputBannerState = { valid: false, reason: 'missing_p2_source', p1Source: 'keyboard', p2Source: null };

function coopRetrofit(opts: {
  readonly coopInputStatus?: CoopInputBannerState;
  readonly p1Options?: readonly RetrofitId[];
  readonly p2Status?: PilotStatus;
}): HudSnapshot {
  const base = makeHudSnapshot();
  return makeHudSnapshot({
    screen: 'combat',
    mode: 'coop',
    phase: 'RetrofitOffer',
    coopInputStatus: opts.coopInputStatus ?? VALID_KB_PAD,
    pilots: [{ ...base.pilots[0], status: 'Alive' }, { ...base.pilots[1], status: opts.p2Status ?? 'Alive' }],
    retrofitOffer: {
      active: true,
      pickIndex: 1,
      pendingDrafts: 0,
      draftTotal: 1,
      options: [opts.p1Options ?? RETROFIT_IDS.slice(0, 3), RETROFIT_IDS.slice(3, 6)],
      confirmed: [false, false],
      rerollsRemaining: [0, 0],
      chosen: [null, null],
    },
  });
}

// ─────────────────────────────────────────────────────────────────────────────

describe('held-button edge guard (useFocusNav / useDualCursorNav)', () => {
  it('a pad first seen mid-menu with A already down is a baseline, not a press', async () => {
    const actions = mockActions();
    mount(createElement(RetrofitPickerOverlay, { snapshot: coopRetrofit({}), actions }));
    await frames(1);
    pads[0] = fakePad(0, [0]); // (re)connects while held
    await frames(3);
    expect(actions.submitRetrofitAction).not.toHaveBeenCalled();
  });

  it('heldGamepadNavButtons reports only nav buttons currently held', () => {
    expect([...heldGamepadNavButtons(0)]).toEqual([]);
    pads[0] = fakePad(0, [0, 3, 5]);
    expect([...heldGamepadNavButtons(0)].sort()).toEqual([0, 5]);
  });

  it('holding A (Fire) when a Retrofit crate opens never auto-picks option 0; release + press does', async () => {
    pads[0] = fakePad(0, [0]); // P2 is holding Fire through the crate
    const actions = mockActions();
    mount(createElement(RetrofitPickerOverlay, { snapshot: coopRetrofit({}), actions }));
    await frames(4);
    expect(actions.submitRetrofitAction).not.toHaveBeenCalled();

    pads[0] = fakePad(0, []); // release
    await frames(1);
    pads[0] = fakePad(0, [0]); // fresh press
    await frames(2);
    expect(actions.submitRetrofitAction).toHaveBeenCalledTimes(1);
    expect(actions.submitRetrofitAction).toHaveBeenCalledWith(1, 'pick_0');
  });

  it('solo picker (useFocusNav) also ignores a button held at mount', async () => {
    pads[0] = fakePad(0, [0]);
    const actions = mockActions();
    const snap = makeHudSnapshot({
      screen: 'combat',
      phase: 'RetrofitOffer',
      retrofitOffer: { active: true, pickIndex: 1, pendingDrafts: 0, draftTotal: 1, options: [RETROFIT_IDS.slice(0, 3), []], confirmed: [false, false], rerollsRemaining: [0, 0], chosen: [null, null] },
    });
    mount(createElement(RetrofitPickerOverlay, { snapshot: snap, actions }));
    await frames(4);
    expect(actions.submitRetrofitAction).not.toHaveBeenCalled();
  });
});

describe('2P Retrofit source ownership', () => {
  it('derives each pilot’s nav sources from coopInputStatus (P1 never steals P2’s pad)', () => {
    const kbPad = coopNavBindings({ p1Source: 'keyboard', p2Source: 'gamepad:0' });
    expect(kbPad.p1.sources).toEqual([KEYBOARD_PRIMARY]);
    expect(kbPad.p2.sources).toEqual([gamepadSource(0)]);
    expect(kbPad.p1.sources).not.toContainEqual(gamepadSource(0));

    const twoPads = coopNavBindings({ p1Source: 'gamepad:1', p2Source: 'gamepad:0' });
    expect(twoPads.p1.sources).toEqual([gamepadSource(1)]);
    expect(twoPads.p2.sources).toEqual([gamepadSource(0)]);
    expect(twoPads.p1.hint).toContain('PAD 2');
    expect(twoPads.p2.hint).toContain('PAD 1');

    // Headless / unassigned P2: secondary keyboard fallback, never a P1-owned device.
    expect(coopNavBindings({ p1Source: 'keyboard', p2Source: null }).p2.sources).toEqual([KEYBOARD_SECONDARY]);
    expect(coopNavBindings({ p1Source: 'gamepad:0', p2Source: null }).p2.sources).toEqual([KEYBOARD_PRIMARY]);
  });

  it('per-column footer hints follow the live sources', () => {
    const c = mount(createElement(RetrofitPickerOverlay, { snapshot: coopRetrofit({}), actions: mockActions() }));
    expect(byId(c, 'retrofit-hint-p1').textContent).toContain('ARROWS/WASD · Z/ENTER');
    expect(byId(c, 'retrofit-hint-p1').textContent).not.toContain('PAD');
    expect(byId(c, 'retrofit-hint-p2').textContent).toContain('PAD 1 · D-PAD · A');
    expect(byId(c, 'retrofit-hint-p2').textContent).not.toContain('IJKL');
  });

  it('P2’s pad (gamepad:0) drives ONLY the P2 cursor', async () => {
    pads[0] = fakePad(0, []); // P2's pad connected, idle
    const actions = mockActions();
    mount(createElement(RetrofitPickerOverlay, { snapshot: coopRetrofit({}), actions }));
    await frames(1);
    pads[0] = fakePad(0, [0]);
    await frames(2);
    expect(actions.submitRetrofitAction).toHaveBeenCalledTimes(1);
    expect(actions.submitRetrofitAction).toHaveBeenCalledWith(1, 'pick_0');
  });
});

describe('DownedBeacon auto-confirm + empty-card guard', () => {
  it('format: DownedBeacon / SittingOut / Eliminated are benched with explicit labels', () => {
    expect(isPilotBenched('DownedBeacon')).toBe(true);
    expect(isPilotBenched('SittingOut')).toBe(true);
    expect(isPilotBenched('Eliminated')).toBe(true);
    expect(isPilotBenched('Alive')).toBe(false);
    expect(isPilotBenched('PendingDeathbomb')).toBe(false);
    expect(retrofitBenchedLabel('DownedBeacon')).toBe('AUTO-CONFIRMED (DOWNED)');
    expect(retrofitBenchedLabel('SittingOut')).toBe('AUTO-CONFIRMED (SITTING OUT)');
    expect(retrofitBenchedLabel('Eliminated')).toBe('ELIMINATED');
    expect(retrofitBenchedLabel('Alive')).toBeNull();
  });

  it('a downed P2 is auto-confirmed (one pick submitted) and badged AUTO-CONFIRMED (DOWNED)', () => {
    const actions = mockActions();
    const c = mount(createElement(RetrofitPickerOverlay, { snapshot: coopRetrofit({ p2Status: 'DownedBeacon' }), actions }));
    expect(byId(c, 'retrofit-status-p2').textContent).toContain('AUTO-CONFIRMED (DOWNED)');
    expect(byId(c, 'retrofit-status-p1').textContent).toContain('CHOOSING');
    expect(actions.submitRetrofitAction).toHaveBeenCalledTimes(1);
    expect(actions.submitRetrofitAction).toHaveBeenCalledWith(1, 'pick_0');
  });

  it('activating an empty “— NO OFFER —” slot plays ui_error and never sticks in SENDING…', async () => {
    const actions = mockActions();
    const c = mount(createElement(RetrofitPickerOverlay, { snapshot: coopRetrofit({ p1Options: RETROFIT_IDS.slice(0, 2) }), actions }));
    expect(byId(c, 'retrofit-p1-option-2').textContent).toContain('NO OFFER');
    click(c, 'retrofit-p1-option-2');
    await act(async () => Promise.resolve());
    expect(actions.playUiCue).toHaveBeenCalledWith('ui_error');
    expect(actions.submitRetrofitAction).not.toHaveBeenCalledWith(0, expect.anything());
    expect(byId(c, 'retrofit-status-p1').textContent).toContain('CHOOSING');
    expect(byId(c, 'retrofit-status-p1').textContent).not.toContain('SENDING');
  });
});

describe('blocked 2P launches + Pause disconnect warning', () => {
  it('missing-P2 copy no longer suggests a shared keyboard', () => {
    const text = coopWarningText(MISSING_P2);
    expect(text).toBe('2P INPUT MISSING: CONNECT A GAMEPAD FOR PLAYER 2 (KEYBOARD + GAMEPAD OR 2 GAMEPADS).');
    expect(text).not.toContain('SECONDARY KEYBOARD');
    expect(isCoopInputBlocked('coop', MISSING_P2)).toBe(true);
    expect(isCoopInputBlocked('solo', MISSING_P2)).toBe(false);
    expect(isCoopInputBlocked('coop', VALID_KB_PAD)).toBe(false);
  });

  it('title: invalid 2P disables all 5 weapon LAUNCH buttons', () => {
    const actions = mockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: makeHudSnapshot({ mode: 'coop', coopInputStatus: MISSING_P2 }), actions }));
    for (const id of ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer']) {
      const btn = byId(c, `weapon-${id}`);
      expect(btn.getAttribute('aria-disabled')).toBe('true');
      expect(btn.textContent).toContain('NEED 2P INPUT');
      click(c, `weapon-${id}`);
    }
    expect(actions.startSortie).not.toHaveBeenCalled();
    expect(byId(c, 'coop-warning')).toBeTruthy();
  });

  it('title: valid 2P (keyboard + gamepad) launches normally', () => {
    const actions = mockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: makeHudSnapshot({ mode: 'coop', coopInputStatus: VALID_KB_PAD }), actions }));
    expect(byId(c, 'weapon-wpn_spread').getAttribute('aria-disabled')).toBeNull();
    click(c, 'weapon-wpn_spread');
    expect(actions.startSortie).toHaveBeenCalledWith({ mode: 'coop', p1PrimaryWeapon: 'wpn_spread' });
  });

  it('pause: mid-combat 2P disconnect shows the warning and locks RESUME (RESTART / ABORT still work)', () => {
    const actions = mockActions();
    const snap = makeHudSnapshot({ screen: 'combat', paused: true, mode: 'coop', coopInputStatus: MISSING_P2 });
    const c = mount(createElement(PauseOverlay, { snapshot: snap, actions }));
    expect(byId(c, 'pause-overlay').querySelector('[data-testid="coop-warning"]')).not.toBeNull();
    const resume = byId(c, 'pause-resume');
    expect(resume.getAttribute('aria-disabled')).toBe('true');
    click(c, 'pause-resume');
    expect(actions.setPaused).not.toHaveBeenCalled();
    expect(byId(c, 'pause-restart').getAttribute('aria-disabled')).toBeNull();
    click(c, 'pause-abort');
    click(c, 'pause-confirm-yes');
    expect(actions.abortToHangar).toHaveBeenCalledTimes(1);
  });

  it('pause: valid 2P / solo resume normally and show no warning', () => {
    const actions = mockActions();
    const snap = makeHudSnapshot({ screen: 'combat', paused: true, mode: 'coop', coopInputStatus: VALID_KB_PAD });
    const c = mount(createElement(PauseOverlay, { snapshot: snap, actions }));
    expect(c.querySelector('[data-testid="coop-warning"]')).toBeNull();
    click(c, 'pause-resume');
    expect(actions.setPaused).toHaveBeenCalledWith(false);
  });

  it('CoopInputWarning renders nothing for a valid status', () => {
    const c = mount(createElement(CoopInputWarning, { status: VALID_KB_PAD }));
    expect(c.querySelector('[data-testid="coop-warning"]')).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// v0.2 FLIGHT DECK screens
// ─────────────────────────────────────────────────────────────────────────────

const key = (type: 'keydown' | 'keyup', k: string): void =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent(type, { key: k, bubbles: true, cancelable: true }));
  });
const tap = (k: string): void => {
  key('keydown', k);
  key('keyup', k);
};

function pausedSnapshot(patch: Partial<HudSnapshot> = {}): HudSnapshot {
  const base = makeHudSnapshot();
  const settings = { ...base.saveV3.settings, masterVolume: 0.5, muted: false };
  return makeHudSnapshot({
    screen: 'combat',
    paused: true,
    save: { ...base.save, settings },
    saveV3: { ...base.saveV3, settings },
    ...patch,
  });
}

describe('Pause (2-column command modal)', () => {
  it('←/→ on a focused settings row adjusts the value in place (no nav move)', () => {
    const actions = mockActions();
    const c = mount(createElement(PauseOverlay, { snapshot: pausedSnapshot(), actions }));
    act(() => byId(c, 'pause-master').focus());
    tap('ArrowRight');
    expect(actions.updateSettings).toHaveBeenLastCalledWith({ masterVolume: 0.6 });
    tap('ArrowLeft');
    expect(actions.updateSettings).toHaveBeenLastCalledWith({ masterVolume: 0.4 });
    expect(byId(c, 'pause-master').getAttribute('data-focused')).toBe('true');
    // Toggle rows flip with ←/→ too.
    act(() => byId(c, 'pause-hitbox').focus());
    tap('ArrowRight');
    expect(actions.updateSettings).toHaveBeenLastCalledWith({ alwaysShowHitbox: true });
  });

  it('X (bomb key) resumes on RELEASE only, so the held bomb never leaks into the sortie', () => {
    const actions = mockActions();
    mount(createElement(PauseOverlay, { snapshot: pausedSnapshot(), actions }));
    key('keydown', 'x');
    expect(actions.setPaused).not.toHaveBeenCalled();
    key('keyup', 'x');
    expect(actions.setPaused).toHaveBeenCalledWith(false);
  });

  it('Escape is ignored (the platform pause toggle owns it: no double toggle)', () => {
    const actions = mockActions();
    mount(createElement(PauseOverlay, { snapshot: pausedSnapshot(), actions }));
    tap('Escape');
    expect(actions.setPaused).not.toHaveBeenCalled();
  });

  it('B/X resume is blocked while 2P input is invalid', () => {
    const actions = mockActions();
    mount(createElement(PauseOverlay, { snapshot: pausedSnapshot({ mode: 'coop', coopInputStatus: MISSING_P2 }), actions }));
    tap('x');
    expect(actions.setPaused).not.toHaveBeenCalled();
    expect(actions.playUiCue).toHaveBeenCalledWith('ui_error');
  });

  it('shows the live run summary, Hammers & Sponsor Boons list, and audioAlerts toggle next to the menu', () => {
    const actions = mockActions();
    const base = pausedSnapshot({ score: 12_345 });
    const snap: HudSnapshot = {
      ...base,
      pilots: [
        {
          ...base.pilots[0],
          boons: [{ boonId: 'boon_inferno_cinder_shots', rarity: 'rare', rank: 2 }],
          build: {
            ...base.pilots[0].build,
            hammers: [{ weaponId: 'wpn_spread', hammerId: 'ham1_spread_flak' }],
            sponsorCounts: { inferno: 1 },
            totalBoons: 1,
          },
        },
        base.pilots[1],
      ],
    };
    const c = mount(createElement(PauseOverlay, { snapshot: snap, actions }));
    expect(byId(c, 'pause-summary')).toBeTruthy();
    expect(byId(c, 'pause-weapons-p1').textContent).toContain('LV 1');
    expect(byId(c, 'pause-build-p1').textContent).toContain('FLAK');
    expect(byId(c, 'pause-build-p1').textContent).toContain('CINDER');
    expect(byId(c, 'abort-note')).toBeTruthy();
    // Audio Alert Banners toggle works in place (defaults true -> flips false).
    act(() => byId(c, 'pause-audio-alerts').focus());
    tap('ArrowRight');
    expect(actions.updateSettings).toHaveBeenLastCalledWith({ audioAlertBanners: false });
  });
});

describe('v0.4 Sponsor-Crested Boon / Hammer / Duo Draft Picker', () => {
  it('solo Boon & Duo draft reads snapshot.draftOffer, renders Sponsor crests + ranks, and dispatches submitDraftPick', () => {
    const actions = mockActions();
    const base = makeHudSnapshot({ screen: 'combat', phase: 'RetrofitOffer' });
    const snap = makeHudSnapshot({
      screen: 'combat',
      phase: 'RetrofitOffer',
      pilots: [
        {
          ...base.pilots[0],
          boons: [{ boonId: 'boon_inferno_cinder_shots', rarity: 'common', rank: 1 }],
        },
        base.pilots[1],
      ],
      draftOffer: {
        ...base.draftOffer,
        active: true,
        draftKind: 'boon',
        isBossDraft: true,
        pickIndex: 1,
        draftTotal: 2,
        pendingQueue: ['boon'],
        sharedRerollsRemaining: 2,
        options: [
          [
            { kind: 'boon', id: 'boon_inferno_cinder_shots', sponsorId: 'inferno', weaponId: null, rarity: 'rare', nextRank: 2 },
            { kind: 'boon', id: 'boon_volt_static_arc', sponsorId: 'volt', weaponId: null, rarity: 'heroic', nextRank: 1 },
            { kind: 'boon', id: 'duo_plasma_storm', sponsorId: 'inferno', weaponId: null, rarity: 'duo', nextRank: 1 },
          ],
          [],
        ],
        confirmed: [false, false],
        chosen: [null, null],
      },
    });
    const c = mount(createElement(RetrofitPickerOverlay, { snapshot: snap, actions }));
    expect(byId(c, 'retrofit-crate').textContent).toContain('SPONSOR BOON DRAFT');
    expect(byId(c, 'boss-draft-badge').textContent).toContain('BOSS REWARD');
    expect(byId(c, 'retrofit-draft-progress').textContent).toBe('DRAFT 1/2');
    expect(byId(c, 'retrofit-option-0').textContent).toContain('INFERNO');
    expect(byId(c, 'retrofit-option-0').textContent).toContain('RANK 1 → 2');
    expect(byId(c, 'retrofit-option-1').textContent).toContain('HEROIC');
    expect(byId(c, 'retrofit-option-2').textContent).toContain('DUO SYNERGY');
    expect(byId(c, 'retrofit-option-0').querySelector('.is-boss-draft')).not.toBeNull();

    click(c, 'retrofit-option-1');
    expect(actions.submitDraftPick).toHaveBeenNthCalledWith(1, 0, 'pick_1');
    click(c, 'retrofit-reroll');
    expect(actions.submitDraftPick).toHaveBeenNthCalledWith(2, 0, 'reroll');
    expect(actions.submitRetrofitAction).not.toHaveBeenCalled();
  });

  it('solo Weapon Hammer draft renders Hammer anvil cards and dispatches submitDraftPick', () => {
    const actions = mockActions();
    const base = makeHudSnapshot();
    const snap = makeHudSnapshot({
      screen: 'combat',
      phase: 'RetrofitOffer',
      draftOffer: {
        ...base.draftOffer,
        active: true,
        draftKind: 'hammer_1',
        isBossDraft: false,
        pickIndex: 1,
        draftTotal: 1,
        pendingQueue: [],
        sharedRerollsRemaining: 1,
        options: [
          [
            { kind: 'hammer_1', id: 'ham1_spread_flak', sponsorId: null, weaponId: 'wpn_spread', rarity: 'common', nextRank: 1 },
            { kind: 'hammer_1', id: 'ham1_spread_buckshot', sponsorId: null, weaponId: 'wpn_spread', rarity: 'common', nextRank: 1 },
            { kind: 'hammer_1', id: 'ham1_spread_ricochet', sponsorId: null, weaponId: 'wpn_spread', rarity: 'common', nextRank: 1 },
          ],
          [],
        ],
        confirmed: [false, false],
        chosen: [null, null],
      },
    });
    const c = mount(createElement(RetrofitPickerOverlay, { snapshot: snap, actions }));
    expect(byId(c, 'retrofit-crate').textContent).toContain('WEAPON HAMMER #1');
    expect(byId(c, 'retrofit-option-0').querySelector('[data-draft-kind="hammer_1"]')).not.toBeNull();
    click(c, 'retrofit-option-2');
    expect(actions.submitDraftPick).toHaveBeenCalledWith(0, 'pick_2');
  });

  it('2P dual-pane Boon draft renders a single Shared Reroll in the footer and compact 1-line BuildStrips', () => {
    const actions = mockActions();
    const base = makeHudSnapshot();
    const snap = makeHudSnapshot({
      screen: 'combat',
      mode: 'coop',
      phase: 'RetrofitOffer',
      coopInputStatus: VALID_KB_PAD,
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
        options: [
          [
            { kind: 'boon', id: 'boon_inferno_cinder_shots', sponsorId: 'inferno', weaponId: null, rarity: 'common', nextRank: 1 },
            { kind: 'boon', id: 'boon_volt_static_arc', sponsorId: 'volt', weaponId: null, rarity: 'rare', nextRank: 1 },
            { kind: 'boon', id: 'boon_aegis_reinforced_cell', sponsorId: 'aegis', weaponId: null, rarity: 'common', nextRank: 1 },
          ],
          [
            { kind: 'boon', id: 'boon_swarm_flank_turrets', sponsorId: 'swarm', weaponId: null, rarity: 'common', nextRank: 1 },
            { kind: 'boon', id: 'boon_ballistics_armor_breaker', sponsorId: 'ballistics', weaponId: null, rarity: 'rare', nextRank: 1 },
            { kind: 'boon', id: 'boon_inferno_napalm_barrage', sponsorId: 'inferno', weaponId: null, rarity: 'common', nextRank: 1 },
          ],
        ],
        confirmed: [false, false],
        chosen: [null, null],
      },
    });
    const c = mount(createElement(RetrofitPickerOverlay, { snapshot: snap, actions }));
    expect(byId(c, 'shared-rerolls').textContent).toContain('SHARED REROLLS: 2');
    expect(byId(c, 'retrofit-build-p1').classList.contains('is-compact')).toBe(true);
    expect(byId(c, 'retrofit-build-p2').classList.contains('is-compact')).toBe(true);
    // Single shared footer reroll bar — zero duplicated reroll rows inside the 2P columns.
    expect(c.querySelectorAll('.fs-rf-col .fs-rf-reroll')).toHaveLength(0);
    click(c, 'retrofit-reroll-p1');
    expect(actions.submitDraftPick).toHaveBeenNthCalledWith(1, 0, 'reroll');
    click(c, 'retrofit-reroll-p2');
    expect(actions.submitDraftPick).toHaveBeenNthCalledWith(2, 1, 'reroll');
  });
});

describe('Retrofit card draft', () => {
  it('synergy requirements render as human-readable labels', () => {
    const withReq = RETROFIT_IDS.filter((id) => RETROFITS[id].requires.length > 0).slice(0, 3);
    expect(withReq.length).toBeGreaterThan(0);
    const snap = makeHudSnapshot({
      screen: 'combat',
      phase: 'RetrofitOffer',
      retrofitOffer: { active: true, pickIndex: 0, pendingDrafts: 0, draftTotal: 1, options: [withReq, []], confirmed: [false, false], rerollsRemaining: [0, 0], chosen: [null, null] },
    });
    const c = mount(createElement(RetrofitPickerOverlay, { snapshot: snap, actions: mockActions() }));
    for (const id of withReq) {
      const text = byId(c, `synergy-${id}`).textContent ?? '';
      for (const tag of RETROFITS[id].requires) {
        expect(text).toContain(synergyLabel(tag));
        expect(text).not.toContain(tag);
      }
    }
    expect(byId(c, 'retrofit-build-p1')).toBeTruthy();
  });
});

function debriefSnapshot(salvage: number): HudSnapshot {
  const base = makeHudSnapshot();
  const debrief: DebriefSummarySnapshot = {
    outcome: 'victory',
    mode: 'solo',
    tick: 3_600,
    score: 42_000,
    finalStateHash: 0xdeadbeef,
    bossDefeated: true,
    bossTimedOut: false,
    bossFullDismantled: true,
    sectorNoHit: true,
    rewards: {
      salvage: 180,
      squadronXp: 420,
      blueprintFragments: 1,
      blueprintFragmentProgress: {},
      newBlueprints: [],
      clearedBossIds: [],
      reachedBossIds: [],
    },
    contractSalvageBonus: 150,
    boonsTaken: [{ boonId: 'boon_inferno_cinder_shots', rarity: 'rare', rank: 2 }],
    hammersTaken: [{ weaponId: 'wpn_spread', hammerId: 'ham1_spread_flak' }],
    hasReplay: true,
    kills: 87,
    grazes: 140,
    peakWeaponLevel: 6,
  };
  return makeHudSnapshot({
    screen: 'combat',
    debrief,
    pilots: [
      {
        ...base.pilots[0],
        boons: [{ boonId: 'boon_inferno_cinder_shots', rarity: 'rare', rank: 2 }],
        build: {
          ...base.pilots[0].build,
          hammers: [{ weaponId: 'wpn_spread', hammerId: 'ham1_spread_flak' }],
          sponsorCounts: { inferno: 1 },
          totalBoons: 1,
        },
      },
      base.pilots[1],
    ],
    save: { ...base.save, salvage },
    saveV3: { ...base.saveV3, salvage },
  });
}

describe('Debrief Sortie Report (v0.4 Salvage & Mirror)', () => {
  it('funnels an affordable Mirror upgrade straight into the Tech Tree Hangar deep link', () => {
    const actions = mockActions();
    const c = mount(createElement(DebriefOverlay, { snapshot: debriefSnapshot(1_000_000), actions }));
    const craft = byId(c, 'debrief-craft');
    expect(craft.textContent).toContain('UNLOCK GRAZE SIPHON ARRAY IN HANGAR');
    click(c, 'debrief-craft');
    expect(actions.openHangar).toHaveBeenCalledWith({ tab: 'tech_tree', focusId: 'mirror_graze_collector' });
    // The plain hangar exit keeps its legacy hook.
    click(c, 'debrief-hangar');
    expect(actions.openHangar).toHaveBeenLastCalledWith();
  });

  it('without an affordable upgrade it shows progress toward the next Mirror node', () => {
    const c = mount(createElement(DebriefOverlay, { snapshot: debriefSnapshot(30), actions: mockActions() }));
    expect(c.querySelector('[data-testid="debrief-craft"]')).toBeNull();
    expect(byId(c, 'debrief-funnel').textContent).toContain('GRAZE SIPHON ARRAY');
    expect(byId(c, 'debrief-funnel').textContent).toContain('NEED 120 MORE');
  });

  it('displays Salvage, Contract Bounty, Hammers & Boons, Mirror Ready count, zero XP/Fragments clutter, and tucks replay + hash in a disclosure', () => {
    const actions = mockActions();
    const c = mount(createElement(DebriefOverlay, { snapshot: debriefSnapshot(500), actions }));
    expect(byId(c, 'debrief-outcome').getAttribute('data-outcome')).toBe('victory');
    for (const id of ['debrief-score', 'debrief-time', 'debrief-boss', 'debrief-nohit', 'debrief-payout', 'debrief-salvage', 'debrief-contract-bonus', 'debrief-mirror-ready', 'debrief-build']) {
      expect(byId(c, id)).toBeTruthy();
    }
    expect(c.querySelector('[data-testid="debrief-xp"]')).toBeNull();
    expect(c.querySelector('[data-testid="debrief-fragments"]')).toBeNull();
    expect(byId(c, 'debrief-kills').textContent).toBe('87');
    expect(byId(c, 'debrief-peak-lv').textContent).toBe('MAX');
    expect(byId(c, 'debrief-salvage').textContent).toBe('+180');
    expect(byId(c, 'debrief-contract-bonus').textContent).toContain('+150');
    expect(byId(c, 'debrief-build').textContent).toContain('FLAK');
    expect(byId(c, 'debrief-build').textContent).toContain('CINDER');
    const details = byId(c, 'debrief-hash').closest('details');
    expect(details).not.toBeNull();
    expect(details?.contains(byId(c, 'debrief-replay'))).toBe(true);
    click(c, 'debrief-replay');
    expect(actions.downloadReplay).toHaveBeenCalledTimes(1);
  });
});

describe('Title / Pause micro-polish', () => {
  it('title: Shark Torch & Flamer cards carry distinctive v0.5 subtitles and unmasked .fs-spp-lv badges', () => {
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: makeHudSnapshot(), actions: mockActions() }));
    const flameCard = c.querySelector('[data-weapon="wpn_flame"]');
    expect(flameCard?.querySelector('.fs-wcard-name')?.textContent).toBe('SHARK TORCH');
    expect(flameCard?.querySelector('.fs-wcard-full')?.textContent).toBe('COBALT PLASMA TORCH');
    const flamerCard = c.querySelector('[data-weapon="wpn_flamer"]');
    expect(flamerCard?.querySelector('.fs-wcard-name')?.textContent).toBe('FLAMER');
    expect(flamerCard?.querySelector('.fs-wcard-full')?.textContent).toBe('1989 ROTATING INFERNO');
    expect(c.querySelector('[data-weapon="wpn_beam"] .fs-wcard-full')?.textContent).toBe('EMERALD PRISM LASER');
    // Unmasked .fs-spp-lv badges exist on all 5 Flight Deck weapon cards
    expect(c.querySelectorAll('.fs-wcard .fs-spp-lv')).toHaveLength(5);

    // Quick-compare AUTO | LV 1 | LV 6 MAX toggles switch all 5 previews and pressing `0` preserves AUTO pill!
    expect(byId(c, 'preview-mode-auto').getAttribute('aria-pressed')).toBe('true');
    click(c, 'preview-mode-6');
    expect(byId(c, 'preview-mode-6').getAttribute('aria-pressed')).toBe('true');
    for (const id of ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer']) {
      expect(byId(c, `preview-${id}`).getAttribute('data-pinned')).toBe('6');
    }
    click(c, 'preview-mode-1');
    expect(byId(c, 'preview-mode-1').getAttribute('aria-pressed')).toBe('true');
    for (const id of ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer']) {
      expect(byId(c, `preview-${id}`).getAttribute('data-pinned')).toBe('1');
    }
    click(c, 'preview-mode-auto');
    expect(byId(c, 'preview-mode-auto').getAttribute('aria-pressed')).toBe('true');
    // Pin focused card via '6', then press '0' -> card returns to AUTO and AUTO pill stays highlighted!
    tap('6');
    expect(byId(c, 'preview-mode-auto').getAttribute('aria-pressed')).toBe('false');
    tap('0');
    expect(byId(c, 'preview-mode-auto').getAttribute('aria-pressed')).toBe('true');
  });

  it('pause: the multiplier tile is labelled MULT (fits its tile at 1280×720)', () => {
    const c = mount(createElement(PauseOverlay, { snapshot: pausedSnapshot(), actions: mockActions() }));
    const labels = [...c.querySelectorAll('.fs-readout-label')].map((e) => e.textContent);
    expect(labels).toContain('MULT');
    expect(labels).not.toContain('MULTIPLIER');
  });
});

describe('WT5A + v0.4 5-Weapon Title SORTIE TYPE, Retrofit DRAFT n/k, and Mode-aware Debrief', () => {
  it('Title mounts 5 weapons, compact bottom Hangar bar with [H] shortcut, 3-way SORTIE TYPE, and v0.4 Drop-In/Boss Practice sub-pickers', () => {
    const actions = mockActions();
    const base = makeHudSnapshot();
    const unlockedSaveV3 = {
      ...base.saveV3,
      salvage: 260,
      threatRankUnlocked: true,
      unlockedActCiphers: 2,
      unlockedBossPractice: ['boss_s1_colossus', 'boss_s4_twin_leviathan'] as const,
    };
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: makeHudSnapshot({ saveV3: unlockedSaveV3 }), actions }));

    // All 5 weapons unlocked on Flight Deck + compact bottom Hangar bar with Mirror ready count.
    for (const id of ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer']) {
      expect(byId(c, `weapon-${id}`)).toBeTruthy();
    }
    expect(byId(c, 'hangar-bar')).toBeTruthy();
    expect(byId(c, 'title-salvage').textContent).toBe('260');
    expect(Number(byId(c, 'upgrades-ready').getAttribute('data-count'))).toBeGreaterThan(0);

    // [H] shortcut opens Hangar.
    tap('h');
    expect(actions.openHangar).toHaveBeenCalledTimes(1);

    // 3-way segmented control lives inside fs-title-mode.
    const modeBox = c.querySelector('.fs-title-mode')!;
    expect(modeBox.querySelector('[data-testid="sortie-type-campaign"]')).not.toBeNull();
    expect(modeBox.querySelector('[data-testid="sortie-type-drop_in"]')).not.toBeNull();
    expect(modeBox.querySelector('[data-testid="sortie-type-boss_practice"]')).not.toBeNull();

    // Threat Rank sub-picker appears when threatRankUnlocked=true; selecting Threat 3 launches with sortie.
    expect(c.querySelector('[data-testid="sortie-sub-campaign"]')).not.toBeNull();
    click(c, 'threat-rank-3');
    expect(byId(c, 'threat-rank-info').textContent).toContain('3.90×');
    click(c, 'weapon-wpn_seeker');
    expect(actions.startSortie).toHaveBeenCalledWith({
      mode: 'solo',
      p1PrimaryWeapon: 'wpn_seeker',
      sortie: { kind: 'campaign', threatRank: 3 },
    });

    // Switch to Drop-In -> displays PAR LV 5 / PAR LV 6 -> select Act III -> launch with Flamer.
    click(c, 'sortie-type-drop_in');
    expect(c.querySelector('[data-testid="sortie-sub-drop_in"]')).not.toBeNull();
    expect(byId(c, 'dropin-act-2').textContent).toContain('PAR LV 5');
    expect(byId(c, 'dropin-act-3').textContent).toContain('PAR LV 6');
    click(c, 'dropin-act-3');
    click(c, 'weapon-wpn_flamer');
    expect(actions.startSortie).toHaveBeenLastCalledWith({
      mode: 'solo',
      p1PrimaryWeapon: 'wpn_flamer',
      sortie: { kind: 'drop_in', act: 3 },
    });

    // Switch to Boss Practice -> select S4 Twin Leviathan (PAR LV 5), Phase 3, Weapon Lv 6 -> launch.
    click(c, 'sortie-type-boss_practice');
    expect(c.querySelector('[data-testid="sortie-sub-boss_practice"]')).not.toBeNull();
    click(c, 'practice-boss-boss_s4_twin_leviathan');
    expect(byId(c, 'practice-par-badge').textContent).toContain('PAR LV 5');
    click(c, 'practice-phase-3');
    click(c, 'practice-lv-6');
    click(c, 'weapon-wpn_spread');
    expect(actions.startSortie).toHaveBeenLastCalledWith({
      mode: 'solo',
      p1PrimaryWeapon: 'wpn_spread',
      sortie: { kind: 'boss_practice', bossId: 'boss_s4_twin_leviathan', phase: 3, weaponLevel: 6 },
    });
  });

  it('Title blocks launch with explicit reason when Drop-In or Boss Practice is locked', () => {
    const actions = mockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: makeHudSnapshot(), actions }));
    // Fresh save: no campaign Threat sub-picker.
    expect(c.querySelector('[data-testid="sortie-sub-campaign"]')).toBeNull();

    click(c, 'sortie-type-drop_in');
    expect(byId(c, 'dropin-info').textContent).toContain('ACT II CIPHER');
    click(c, 'weapon-wpn_spread');
    expect(actions.startSortie).not.toHaveBeenCalled();

    click(c, 'sortie-type-boss_practice');
    expect(byId(c, 'sortie-lock-reason').textContent).toContain('REACH ANY BOSS');
    click(c, 'weapon-wpn_spread');
    expect(actions.startSortie).not.toHaveBeenCalled();
  });

  it('RetrofitPickerOverlay shows retrofit-draft-progress (DRAFT n/k) alongside CRATE n when draftTotal > 1', () => {
    const base = makeHudSnapshot({ screen: 'combat', phase: 'RetrofitOffer' });
    const ids = Object.keys(RETROFITS) as RetrofitId[];
    const snap = makeHudSnapshot({
      screen: 'combat',
      phase: 'RetrofitOffer',
      retrofitOffer: {
        ...base.retrofitOffer,
        active: true,
        pickIndex: 2,
        pendingDrafts: 2,
        draftTotal: 2,
        options: [ids.slice(0, 3), []],
      },
    });
    const c = mount(createElement(RetrofitPickerOverlay, { snapshot: snap, actions: mockActions() }));
    expect(byId(c, 'retrofit-crate').textContent).toContain('CRATE 2');
    expect(byId(c, 'retrofit-draft-progress').textContent).toBe('DRAFT 1/2');
  });

  it('DebriefOverlay renders Boss Practice ZERO SAVE IMPACT, Campaign Clear, and completed contracts banners', () => {
    const practiceSnap = debriefSnapshot(0);
    const withPractice = makeHudSnapshot({
      ...practiceSnap,
      debrief: {
        ...practiceSnap.debrief!,
        sortieSelection: { kind: 'boss_practice', bossId: 'boss_s1_colossus', phase: 2, weaponLevel: 3 },
        rewards: {
          ...practiceSnap.debrief!.rewards,
          salvage: 0,
          squadronXp: 0,
          blueprintFragments: 0,
          newBlueprints: [],
        },
      },
    });
    const c1 = mount(createElement(DebriefOverlay, { snapshot: withPractice, actions: mockActions() }));
    expect(byId(c1, 'debrief-outcome').textContent).toBe('BOSS PRACTICE COMPLETE');
    expect(byId(c1, 'debrief-practice-notice').textContent).toContain('ZERO SAVE IMPACT');

    const campaignClearSnap = makeHudSnapshot({
      ...practiceSnap,
      debrief: {
        ...practiceSnap.debrief!,
        trueClear: true,
        sortieSelection: { kind: 'campaign', threatRank: 2 },
        completedContracts: ['contract_ghost_flight'],
      },
    });
    act(() => root?.render(createElement(DebriefOverlay, { snapshot: campaignClearSnap, actions: mockActions() })));
    expect(byId(c1, 'debrief-outcome').textContent).toBe('CAMPAIGN CLEARED!');
    expect(byId(c1, 'debrief-overlay').textContent).toContain('FULL-CLEAR BONUS CREDITED');
    expect(byId(c1, 'debrief-overlay').textContent).toContain('THREAT RANKS UNLOCKED');
    expect(byId(c1, 'debrief-completed-contracts').textContent).toContain('GHOST FLIGHT');
  });

  it('WT5-Rem-UI P0-1: Title TITLE_ZONES traversal (top <-> mode <-> submode <-> deck <-> hangar <-> checkpoint) & discarding checkpoint via Enter never leaves BODY focus or duplicate/hole indices', () => {
    const rect = (x: number, y: number, w = 100, h = 32) => ({ x, y, w, h });
    const RECTS: Record<string, ReturnType<typeof rect>> = {
      'open-options': rect(900, 20),
      'open-controls': rect(1020, 20),
      'mode-toggle': rect(200, 100),
      'sortie-type-campaign': rect(400, 100),
      'sortie-type-drop_in': rect(520, 100),
      'sortie-type-boss_practice': rect(640, 100),
      'preview-mode-auto': rect(780, 100),
      'preview-mode-1': rect(860, 100),
      'preview-mode-6': rect(940, 100),
      'threat-rank-0': rect(400, 150),
      'threat-rank-1': rect(460, 150),
      'threat-rank-2': rect(520, 150),
      'threat-rank-3': rect(580, 150),
      'threat-rank-4': rect(640, 150),
      'threat-rank-5': rect(700, 150),
      'weapon-wpn_spread': rect(120, 320),
      'weapon-wpn_flame': rect(340, 320),
      'weapon-wpn_beam': rect(560, 320),
      'weapon-wpn_seeker': rect(780, 320),
      'weapon-wpn_flamer': rect(1000, 320),
      'open-hangar': rect(1000, 440),
      'resume-checkpoint': rect(400, 520),
      'discard-checkpoint': rect(560, 520),
    };
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const r = RECTS[this.getAttribute('data-testid') ?? ''] ?? rect(-4000, -4000, 1, 1);
      return { x: r.x, y: r.y, left: r.x, top: r.y, width: r.w, height: r.h, right: r.x + r.w, bottom: r.y + r.h, toJSON: () => r } as DOMRect;
    });

    try {
      const base = makeHudSnapshot();
      let hasCheckpoint = true;
      const unlockedSaveV3 = {
        ...base.saveV3,
        threatRankUnlocked: true,
        p1Loadout: { ...base.saveV3.p1Loadout, primaryWeaponId: 'wpn_flame' as const },
      };
      const actions = mockActions();
      vi.mocked(actions.discardCheckpoint).mockImplementation(() => {
        hasCheckpoint = false;
      });
      const makeSnap = () =>
        makeHudSnapshot({
          saveV3: unlockedSaveV3,
          hasResumableCheckpoint: hasCheckpoint,
          checkpointSectorId: hasCheckpoint ? 'sec_2_azure_armada' : null,
        });

      const c = mount(createElement(WeaponSelectOverlay, { snapshot: makeSnap(), actions }));
      const activeId = (): string | null => (document.activeElement as HTMLElement | null)?.getAttribute('data-testid') ?? null;

      // Verify contiguous indices with zero duplicates and zero holes (0..N-1).
      const navIndices = () =>
        [...c.querySelectorAll<HTMLElement>('[data-nav-index]')]
          .map((el) => Number(el.getAttribute('data-nav-index')))
          .sort((a, b) => a - b);
      expect(navIndices()).toEqual(Array.from({ length: navIndices().length }, (_, i) => i));
      // Hangar bar index follows the 5 weapon cards cleanly (index 5).
      expect(Number(byId(c, 'open-hangar').getAttribute('data-nav-index'))).toBe(5);

      // Initial focus starts on resume-checkpoint when a checkpoint is banked.
      expect(activeId()).toBe('resume-checkpoint');

      // Directional traversal: checkpoint -> hangar -> deck -> submode -> campaign -> mode -> top -> back down to checkpoint.
      tap('ArrowUp');
      expect(document.activeElement?.getAttribute('data-nav-zone')).toBe('hangar');
      tap('ArrowUp');
      expect(document.activeElement?.getAttribute('data-nav-zone')).toBe('deck');
      tap('ArrowUp');
      expect(document.activeElement?.getAttribute('data-nav-zone')).toBe('submode');
      tap('ArrowUp');
      expect(document.activeElement?.getAttribute('data-nav-zone')).toBe('campaign');
      tap('ArrowUp');
      expect(document.activeElement?.getAttribute('data-nav-zone')).toBe('mode');
      tap('ArrowUp');
      expect(document.activeElement?.getAttribute('data-nav-zone')).toBe('top');
      tap('ArrowDown');
      expect(document.activeElement?.getAttribute('data-nav-zone')).toBe('mode');
      tap('ArrowDown');
      expect(document.activeElement?.getAttribute('data-nav-zone')).toBe('campaign');
      tap('ArrowDown');
      expect(document.activeElement?.getAttribute('data-nav-zone')).toBe('submode');
      tap('ArrowDown');
      expect(document.activeElement?.getAttribute('data-nav-zone')).toBe('deck');
      tap('ArrowDown');
      expect(document.activeElement?.getAttribute('data-nav-zone')).toBe('hangar');
      tap('ArrowDown');
      expect(document.activeElement?.getAttribute('data-nav-zone')).toBe('checkpoint');

      // Move to discard-checkpoint and discard via keyboard Enter.
      tap('ArrowRight');
      expect(activeId()).toBe('discard-checkpoint');
      tap('Enter');
      expect(actions.discardCheckpoint).toHaveBeenCalledTimes(1);

      // Re-render with hasResumableCheckpoint = false.
      act(() => root?.render(createElement(WeaponSelectOverlay, { snapshot: makeSnap(), actions })));

      // Focus MUST land on a mounted deck weapon card (lastWeapon = wpn_flame), NEVER BODY, and zero index holes!
      expect(document.activeElement?.tagName).not.toBe('BODY');
      expect(activeId()).toBe('weapon-wpn_flame');
      expect(navIndices()).toEqual(Array.from({ length: navIndices().length }, (_, i) => i));

      // ArrowUp from deck goes cleanly to submode (NEVER teleports to open-controls!).
      tap('ArrowUp');
      expect(document.activeElement?.getAttribute('data-nav-zone')).toBe('submode');
      expect(activeId()).not.toBe('open-controls');

      // Also verify launchBlocked (invalid 2P co-op) falls back to open-hangar when discarding checkpoint.
      hasCheckpoint = true;
      const blockedActions = mockActions();
      vi.mocked(blockedActions.discardCheckpoint).mockImplementation(() => {
        hasCheckpoint = false;
      });
      const makeBlockedSnap = () =>
        makeHudSnapshot({
          mode: 'coop',
          coopInputStatus: MISSING_P2,
          hasResumableCheckpoint: hasCheckpoint,
          checkpointSectorId: hasCheckpoint ? 'sec_2_azure_armada' : null,
        });
      act(() => root?.unmount());
      const c2 = mount(createElement(WeaponSelectOverlay, { snapshot: makeBlockedSnap(), actions: blockedActions }));
      expect((document.activeElement as HTMLElement | null)?.getAttribute('data-testid')).toBe('resume-checkpoint');
      tap('ArrowRight');
      expect((document.activeElement as HTMLElement | null)?.getAttribute('data-testid')).toBe('discard-checkpoint');
      tap('Enter');
      act(() => root?.render(createElement(WeaponSelectOverlay, { snapshot: makeBlockedSnap(), actions: blockedActions })));
      expect(document.activeElement?.tagName).not.toBe('BODY');
      expect((document.activeElement as HTMLElement | null)?.getAttribute('data-testid')).toBe('open-hangar');
      expect(c2.querySelector('[data-testid="discard-checkpoint"]')).toBeNull();
    } finally {
      rectSpy.mockRestore();
    }
  });

  it('v0.4 Boss Practice: zero Squadron Rank gate — ALL Phases 1/2/3 immediately available and Weapon Level floored at PAR_BUILD_BY_SECTOR..6', () => {
    const actions = mockActions();
    const base = makeHudSnapshot();
    const practiceSaveV3 = {
      ...base.saveV3,
      unlockedBossPractice: ['boss_s4_twin_leviathan'] as const,
    };
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: makeHudSnapshot({ saveV3: practiceSaveV3 }), actions }));
    click(c, 'sortie-type-boss_practice');

    // All Phases 1, 2, 3 are immediately enabled (zero Squadron Rank gate).
    for (const ph of [1, 2, 3]) {
      expect(byId(c, `practice-phase-${ph}`).getAttribute('aria-disabled')).toBeNull();
    }
    // S4 Twin Leviathan par level is 5 -> levels 5..6 are offered and enabled, levels 1..4 are omitted.
    expect(byId(c, 'practice-par-badge').textContent).toContain('PAR LV 5');
    expect(c.querySelector('[data-testid="practice-lv-1"]')).toBeNull();
    expect(c.querySelector('[data-testid="practice-lv-4"]')).toBeNull();
    for (const lv of [5, 6]) {
      expect(byId(c, `practice-lv-${lv}`).getAttribute('aria-disabled')).toBeNull();
    }

    click(c, 'practice-phase-3');
    click(c, 'practice-lv-5');
    click(c, 'weapon-wpn_seeker');
    expect(actions.startSortie).toHaveBeenLastCalledWith({
      mode: 'solo',
      p1PrimaryWeapon: 'wpn_seeker',
      sortie: { kind: 'boss_practice', bossId: 'boss_s4_twin_leviathan', phase: 3, weaponLevel: 5 },
    });
  });
});
