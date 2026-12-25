// @vitest-environment jsdom
// Fire Sharker v0.7 — Wave 3 Council Remediation regressions covering the P0 / P1 / P2 UI findings on the
// live overlays: co-op Refit Bay input ownership + dedicated reroll buttons, Pause build readouts, Flight
// Deck kit cycling (keyboard + gamepad) and reduced-flash previews, modal focus traps, single audio
// captions, Seeker/Flamer preview parity and the socket-less schematic. Zero Hangar / Mirror / Retrofit.
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameActions, PilotHudSnapshot } from '@app/hudStore';
import { PLANE_HULLS } from '@content/planeHulls';
import { SYSTEM_MODULE_ORDER, isModuleEligibleForPlane, moduleMaskOf, type SystemModuleId } from '@content/systemModules';
import { getWeaponTier } from '@content/types';
import { WEAPONS } from '@content/weapons';
import { WEAPON_FAMILIES_BY_WEAPON, type WeaponUpgradeId } from '@content/weaponUpgrades';
import { WEAPON_PLANES } from '@content/weaponPlanes';
import type { DraftAction, PilotRefitState, RefitOfferState } from '@content/v07SimTypes';
import { KEYBOARD_PRIMARY, NO_INPUT } from '@ui/nav/useFocusNav';
import { coopNavBindings } from '@ui/nav/coopNav';
import { CombatFrame } from '@ui/hud/CombatFrame';
import { DebriefOverlay } from '@ui/overlays/DebriefOverlay';
import { DraftPickerOverlay } from '@ui/overlays/DraftPickerOverlay';
import { PauseOverlay } from '@ui/overlays/PauseOverlay';
import { WeaponSelectOverlay } from '@ui/overlays/WeaponSelectOverlay';
import { PREVIEW_PLAYER_X, PatternSim, WASP_BASE_SWIVEL_ANG, WASP_WHIP_SWIVEL_ANG, falloffAt, powerScore } from '@ui/viz/patternModel';
import { ShipSchematic } from '@ui/viz/ShipSchematic';
import { ShotPatternPreview, shouldRenderStaticPreview } from '@ui/viz/ShotPatternPreview';
import { previewPilotStats, type RefitPilotInput } from '@ui/overlays/refitModel';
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
const q = (c: HTMLElement, id: string): HTMLElement | null => c.querySelector<HTMLElement>(`[data-testid="${id}"]`);

const tap = (key: string, init: KeyboardEventInit = {}): void => {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  });
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true, ...init }));
  });
};

/* ------------------------------------------------------------------ */
/* Refit Bay fixtures (co-op)                                          */
/* ------------------------------------------------------------------ */

const FLAK1: WeaponUpgradeId = WEAPON_FAMILIES_BY_WEAPON.wpn_spread[0]!.cards[0];
const BUCK1: WeaponUpgradeId = WEAPON_FAMILIES_BY_WEAPON.wpn_spread[1]!.cards[0];
const RICO1: WeaponUpgradeId = WEAPON_FAMILIES_BY_WEAPON.wpn_spread[2]!.cards[0];
const HYDRA1: WeaponUpgradeId = WEAPON_FAMILIES_BY_WEAPON.wpn_flamer[0]!.cards[0];
const NOVA1: WeaponUpgradeId = WEAPON_FAMILIES_BY_WEAPON.wpn_flamer[1]!.cards[0];
const DRAGON1: WeaponUpgradeId = WEAPON_FAMILIES_BY_WEAPON.wpn_flamer[2]!.cards[0];
const SHRIKE_MODS: SystemModuleId[] = SYSTEM_MODULE_ORDER.filter((m) => isModuleEligibleForPlane(m, 'wpn_spread')).slice(0, 3);
const SHARK_MODS: SystemModuleId[] = SYSTEM_MODULE_ORDER.filter((m) => isModuleEligibleForPlane(m, 'wpn_flamer')).slice(0, 3);

function pilotInput(weaponId: keyof typeof WEAPON_PLANES, modules: readonly SystemModuleId[], patch: Partial<RefitPilotInput> = {}): RefitPilotInput {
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
  return { slotQueue: ['module'], slotIndex: 0, overhaulOptions: [], moduleOptions: [], moduleRerollCount: 0, pendingSwapModuleId: null, ...patch };
}

function offerOf(p1: PilotRefitState, p2: PilotRefitState): RefitOfferState {
  return { active: true, deferredCrateCount: 0, sectorIndex: 0, pickIndex: 0, pilots: [p1, p2] };
}

function mountBay(
  offer: RefitOfferState,
  pilots: readonly [RefitPilotInput, RefitPilotInput | null],
  coopInputStatus: { p1Source: string; p2Source: string | null } = { p1Source: 'keyboard', p2Source: 'gamepad:0' },
  confirmDebounceMs = 0,
) {
  const onDraftAction = vi.fn<(pilot: 0 | 1, action: DraftAction) => void>();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(createElement(DraftPickerOverlay, { offer, pilots, coopInputStatus, onDraftAction, confirmDebounceMs })));
  return { c: host, onDraftAction };
}

const P1_OVERHAUL = (): PilotRefitState => refitState({ slotQueue: ['overhaul'], overhaulOptions: [FLAK1, BUCK1, RICO1] });
const P1_MODULE = (): PilotRefitState => refitState({ moduleOptions: SHRIKE_MODS });
const P2_OVERHAUL = (): PilotRefitState => refitState({ slotQueue: ['overhaul'], overhaulOptions: [HYDRA1, NOVA1, DRAGON1] });
const P2_MODULE = (): PilotRefitState => refitState({ moduleOptions: SHARK_MODS });

function coopNavOf(status: { p1Source: string; p2Source: string | null }) {
  return coopNavBindings(status);
}

function renderMarkup(node: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(node);
}

/** jsdom has no layout: stack each 2P pane's cards + reroll vertically so Up/Down spatial nav resolves. */
function stubPaneLayout(): ReturnType<typeof vi.spyOn> {
  return vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const m = /^refit-(card|reroll)-(p[12])(?:-(\d))?$/.exec(this.getAttribute('data-testid') ?? '');
    let r = { x: 0, y: 0, w: 0, h: 0 };
    if (m !== null) {
      const row = m[1] === 'reroll' ? 3 : Number(m[3]);
      const col = m[2] === 'p2' ? 400 : 0;
      r = { x: col, y: row * 102, w: 300, h: 96 };
    }
    return { x: r.x, y: r.y, left: r.x, top: r.y, width: r.w, height: r.h, right: r.x + r.w, bottom: r.y + r.h, toJSON: () => r } as DOMRect;
  });
}

describe('P0-1: Co-op Refit Bay keyboard ownership when the P1 pad disconnects', () => {
  it('assigns NO_INPUT to an absent P1 and retains KEYBOARD_PRIMARY for P2 so Enter submits the P2 pick', async () => {
    const bindings = coopNavOf({ p1Source: 'none', p2Source: 'keyboard' });
    expect(bindings.p1.sources).toEqual([NO_INPUT]);
    expect(bindings.p2.sources).toEqual([KEYBOARD_PRIMARY]);

    const { c, onDraftAction } = mountBay(offerOf(P1_OVERHAUL(), P2_OVERHAUL()), [pilotInput('wpn_spread', []), pilotInput('wpn_flamer', [])], {
      p1Source: 'none',
      p2Source: 'keyboard',
    });
    tap('Enter');
    await frames(1);
    expect(onDraftAction).toHaveBeenCalledTimes(1);
    expect(onDraftAction).toHaveBeenCalledWith(1, 'pick_0');
    expect(onDraftAction).not.toHaveBeenCalledWith(0, expect.anything());
    expect(c.querySelector('.fs-rb-hint.is-p1')?.textContent).toContain('INPUT DISCONNECTED');
  });
});

describe('P1-1: Co-op dedicated reroll buttons and directional nav', () => {
  it('Down from the last card reaches each pilot’s own Reroll button, Up returns to the card, Left/Right never crosses', async () => {
    stubPaneLayout();
    pads[0] = fakePad(0, []);
    const { c, onDraftAction } = mountBay(offerOf(P1_MODULE(), P2_MODULE()), [pilotInput('wpn_spread', []), pilotInput('wpn_flamer', [])]);
    await frames(1);

    // Dedicated Reroll buttons (no ambiguous outer clickable wrapper).
    expect(c.querySelector('.fs-rf-shared-reroll')).toBeNull();
    expect(byId(c, 'refit-reroll-p1').tagName).toBe('BUTTON');
    expect(byId(c, 'refit-reroll-p2').tagName).toBe('BUTTON');

    // P1 (keyboard): card 0 → 1 → 2 → reroll (index 3); Left/Right stay on the P1 reroll; Up returns to card 2.
    tap('ArrowDown');
    tap('ArrowDown');
    tap('ArrowDown');
    await frames(1);
    expect(byId(c, 'refit-reroll-p1').getAttribute('data-focused')).toBe('true');
    expect(byId(c, 'refit-reroll-p2').getAttribute('data-focused')).toBe('false');
    tap('ArrowRight');
    tap('ArrowLeft');
    await frames(1);
    expect(byId(c, 'refit-reroll-p1').getAttribute('data-focused')).toBe('true');
    expect(byId(c, 'refit-reroll-p2').getAttribute('data-focused')).toBe('false');
    tap('Enter');
    await frames(1);
    expect(onDraftAction).toHaveBeenCalledWith(0, 'reroll');
    tap('ArrowUp');
    await frames(1);
    expect(byId(c, 'refit-card-p1-2').getAttribute('data-focused')).toBe('true');

    // P2 (gamepad:0): D-pad Down ×3 → P2 reroll; D-pad Left never crosses to P1; A triggers the P2 reroll; Up → card 2.
    for (let step = 0; step < 3; step++) {
      pads[0] = fakePad(0, [13]); // D-pad Down
      await frames(1);
      pads[0] = fakePad(0, []);
      await frames(1);
    }
    expect(byId(c, 'refit-reroll-p2').getAttribute('data-focused')).toBe('true');
    expect(byId(c, 'refit-card-p1-2').getAttribute('data-focused')).toBe('true'); // P1 cursor never moved by P2's pad
    pads[0] = fakePad(0, [14]); // D-pad Left
    await frames(1);
    pads[0] = fakePad(0, []);
    await frames(1);
    expect(byId(c, 'refit-reroll-p2').getAttribute('data-focused')).toBe('true');
    pads[0] = fakePad(0, [0]); // A confirm
    await frames(2);
    expect(onDraftAction).toHaveBeenCalledWith(1, 'reroll');
    pads[0] = fakePad(0, []);
    await frames(1);
    pads[0] = fakePad(0, [12]); // D-pad Up
    await frames(1);
    expect(byId(c, 'refit-card-p2-2').getAttribute('data-focused')).toBe('true');
  });
});

describe('P1-5: Overhaul card rank readouts', () => {
  it('shows RANK I / II / III with pips and never repeats a rank in the capstone slot', () => {
    const ranks: WeaponUpgradeId[] = [FLAK1, WEAPON_FAMILIES_BY_WEAPON.wpn_spread[0]!.cards[1], WEAPON_FAMILIES_BY_WEAPON.wpn_spread[0]!.cards[2]];
    const { c } = mountBay(offerOf(refitState({ slotQueue: ['overhaul'], overhaulOptions: ranks }), refitState({ slotQueue: [], slotIndex: 0 })), [pilotInput('wpn_spread', []), null], {
      p1Source: 'keyboard',
      p2Source: null,
    });
    const texts = [0, 1, 2].map((i) => byId(c, `refit-card-p1-${i}`).textContent ?? '');
    expect(texts[0]).toContain('RANK I');
    expect(texts[1]).toContain('RANK II');
    expect(texts[2]).toContain('RANK III');
    expect(texts[2]).toContain('CAPSTONE');
    for (const t of texts) expect(t).not.toMatch(/RANK I{1,3} → I{1,3}/);
    for (const t of texts) expect(t).toContain(WEAPON_FAMILIES_BY_WEAPON.wpn_spread[0]!.name); // family 0 (Refit v2: Buckshot)
  });
});

describe('P0-3 + P1-6: Co-op Pause build readouts with distinct OVERHAUL / MODULE counts', () => {
  it('renders both pilots side-by-side with per-plane Overhaul pills, System Module names and exact totals', () => {
    const base = createHudFixture({ screen: 'combat', mode: 'coop', paused: true, coopInputStatus: { valid: true, reason: 'ok', p1Source: 'keyboard', p2Source: 'gamepad:0' } });
    const p1: PilotHudSnapshot = {
      ...base.pilots[0],
      weaponId: 'wpn_spread',
      weaponLevel: 6,
      upgradeMask: 0b011_111_011, // BUCKSHOT II · SLIPSTREAM III · FLAK II (Refit v2 order)
      modules: ['sys_focus_knife_edge', 'sys_active_afterburner'],
    };
    const p2: PilotHudSnapshot = {
      ...base.pilots[1],
      active: true,
      status: 'Alive',
      weaponId: 'wpn_flamer',
      weaponLevel: 5,
      upgradeMask: 0b000_100_000, // HYDRA III (Refit v2: Hydra is family 1)
      modules: ['sys_focus_tractor', 'sys_active_afterburner', 'sys_hull_heavy_plating'],
    };
    const c = mount(createElement(PauseOverlay, { snapshot: { ...base, pilots: [p1, p2] }, actions: mockActions() }));
    expect(c.querySelector('.fs-run-pilots.is-coop')).not.toBeNull();
    expect(byId(c, "pause-overhauls-count").textContent).toBe("10");
    expect(byId(c, 'pause-modules-count').textContent).toBe('5');
    expect(byId(c, 'pause-weapons-p1').textContent).toContain('CYAN SHRIKE');
    expect(byId(c, 'pause-weapons-p1').textContent).toContain('MAX');
    expect(byId(c, 'pause-overhauls-p1').querySelectorAll('li')).toHaveLength(3);
    expect(byId(c, 'pause-overhauls-p1').textContent).toContain('FLAK II');
    expect(byId(c, 'pause-overhauls-p1').textContent).toContain('SLIPSTREAM III');
    expect(byId(c, 'pause-overhauls-p1').textContent).toContain('BUCKSHOT II');
    expect(byId(c, 'pause-overhauls-p1').querySelector('.is-capstone')?.textContent).toBe('SLIPSTREAM III');
    expect(byId(c, 'pause-modules-p1').querySelectorAll('li')).toHaveLength(3); // bay counter + 2 modules
    expect(byId(c, 'pause-weapons-p2').textContent).toContain('FIRE SHARK');
    expect(byId(c, 'pause-weapons-p2').textContent).toContain('LV 5');
    expect(byId(c, 'pause-overhauls-p2').textContent).toContain('HYDRA III');
    expect(byId(c, 'pause-overhauls-p2').textContent).toContain('NOVA —');
    expect(byId(c, 'pause-modules-p2').querySelectorAll('li')).toHaveLength(4);
    expect(byId(c, 'pause-modules-p2').textContent).toContain('TRACTOR FOCUS');
    // Single-weapon airframes: no 2ND badge anywhere.
    expect(c.textContent).not.toContain('2ND');
  });
});

describe('P0-4 + P0-5 + P1-2: Flight Deck kit cycling (keyboard + gamepad) and reduced-flash previews', () => {
  it('E / Q and RB / LB cycle the focused plane’s Doctrine Kit (3 per plane, wrapping) with an inline selection', async () => {
    pads[0] = fakePad(0, []);
    const actions = mockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture(), actions }));
    // Kits are relevant for Drop-In / Boss Practice only (zero tick-0 kits in Campaign).
    expect(q(c, 'doctrine-kits')).toBeNull();
    act(() => byId(c, 'sortie-type-drop_in').click());
    expect(q(c, 'doctrine-kits')).not.toBeNull();
    expect(byId(c, 'doctrine-kit-0').getAttribute('aria-pressed')).toBe('true');
    await frames(1);

    // Keyboard E (tabNext) → kit 2; Q (tabPrev) → back to kit 1; Q again → wraps to kit 3.
    tap('e');
    expect(byId(c, 'doctrine-kit-1').getAttribute('aria-pressed')).toBe('true');
    tap('q');
    expect(byId(c, 'doctrine-kit-0').getAttribute('aria-pressed')).toBe('true');
    tap('q');
    expect(byId(c, 'doctrine-kit-2').getAttribute('aria-pressed')).toBe('true');

    // Gamepad RB (button 5, tabNext) wraps 3 → 1; LB (button 4, tabPrev) steps back to 3.
    pads[0] = fakePad(0, [5]);
    await frames(1);
    pads[0] = fakePad(0, []);
    await frames(1);
    expect(byId(c, 'doctrine-kit-0').getAttribute('aria-pressed')).toBe('true');
    pads[0] = fakePad(0, [4]);
    await frames(1);
    pads[0] = fakePad(0, []);
    await frames(1);
    expect(byId(c, 'doctrine-kit-2').getAttribute('aria-pressed')).toBe('true');

    // Launching carries the selected kit for P1 only.
    act(() => byId(c, 'weapon-wpn_spread').click());
    expect(actions.startSortie).toHaveBeenLastCalledWith(expect.objectContaining({ runKind: 'drop_in', doctrineKits: ['kit_spread_flak', null] }));
  });

  it('gamepad Y / Triangle (button 3) toggles 1P / 2P mode on the Flight Deck (no Hangar shortcut exists)', async () => {
    pads[0] = fakePad(0, []);
    const actions = mockActions();
    mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture(), actions }));
    await frames(1);
    pads[0] = fakePad(0, [3]); // Y / Triangle
    await frames(2);
    expect(actions.setCoopMode).toHaveBeenCalledWith(true);
    pads[0] = fakePad(0, []);
    await frames(1);
    // Keyboard V is the same intent.
    tap('v');
    expect(actions.setCoopMode).toHaveBeenCalledTimes(2);
    expect(q(document.body, 'open-hangar')).toBeNull();
  });

  it('reducedFlash switches every ShotPatternPreview into static rendering (no rAF strobes) even when OS reduced-motion is off', () => {
    expect(shouldRenderStaticPreview(true, false)).toBe(true);
    expect(shouldRenderStaticPreview(false, false)).toBe(false);
    expect(shouldRenderStaticPreview(false, true)).toBe(true);

    const base = createHudFixture();
    const rfSnap = createHudFixture({ profileV4: { ...base.profileV4, settings: { ...base.settings, reducedFlash: true } } });
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: rfSnap, actions: mockActions() }));
    for (const id of Object.keys(WEAPON_PLANES) as (keyof typeof WEAPON_PLANES)[]) {
      expect(q(c, `preview-${id}`)?.getAttribute('data-static'), id).toBe('true');
    }

    // Direct canvas rAF check with a non-jsdom userAgent: reducedFlash=true never schedules rAF!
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
      act(() => root?.render(createElement(ShotPatternPreview, { weaponId: 'wpn_spread', level: 3, reducedFlash: true, testId: 'direct-spp' })));
      expect(rafSpy).not.toHaveBeenCalled();
      expect(q(c, 'direct-spp')?.getAttribute('data-static')).toBe('true');

      act(() => root?.render(createElement(ShotPatternPreview, { weaponId: 'wpn_spread', level: 3, reducedFlash: false, testId: 'direct-spp' })));
      expect(rafSpy).toHaveBeenCalled();

      // fillRect-only mount safety across ALL 6 weapons + Wasp/Chakram Overhauls (zero arc/stroke/beginPath calls on a minimal Canvas2D stub).
      for (const weaponId of Object.keys(WEAPON_PLANES) as (keyof typeof WEAPON_PLANES)[]) {
        for (const lv of [1, 6] as const) {
          (fakeCtx.fillRect as ReturnType<typeof vi.fn>).mockClear();
          expect(() => {
            act(() => root?.render(createElement(ShotPatternPreview, { weaponId, level: lv, reducedFlash: true, testId: `fillrect-${weaponId}-${lv}` })));
          }, `fillRect-only mount ${weaponId} Lv${lv}`).not.toThrow();
          expect(fakeCtx.fillRect, `fillRect called for ${weaponId} Lv${lv}`).toHaveBeenCalled();
        }
      }
      for (const weaponId of ['wpn_seeker', 'wpn_chakram'] as const) {
        for (const mask of [0b000_000_111, 0b000_111_000, 0b111_000_000]) {
          (fakeCtx.fillRect as ReturnType<typeof vi.fn>).mockClear();
          expect(() => {
            act(() => root?.render(createElement(ShotPatternPreview, { weaponId, level: 6, baseUpgradeMask: 0, previewUpgradeMask: mask, reducedFlash: true })));
          }, `fillRect-only overhaul ${weaponId} mask ${mask}`).not.toThrow();
          expect(fakeCtx.fillRect).toHaveBeenCalled();
        }
      }
    } finally {
      Object.defineProperty(navigator, 'userAgent', { configurable: true, value: origUa });
    }
  });
});

describe('P1-3: Modal Tab / Shift+Tab focus trap & focus restoration', () => {
  it('traps Tab inside PauseOverlay mounted over CombatFrame so focus never escapes to the bezel buttons', () => {
    const snap = createHudFixture({ screen: 'combat', paused: true });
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

  it('traps Tab inside OptionsOverlay and restores focus to open-options on close', () => {
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture(), actions: mockActions() }));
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

  it('traps Tab inside DebriefOverlay and inside the 2P Refit Bay', () => {
    const snap = createHudFixture({
      screen: 'combat',
      debrief: {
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
        kills: 1,
        grazes: 1,
        maxMedalChainBps: 0,
        peakWeaponLevel: 1,
        fullDismantles: 0,
        bossesCleared: [],
        weapons: ['wpn_spread', null],
        builds: [{ pilot: 0, weaponId: 'wpn_spread', weaponLevel: 1, upgradeMask: 0, overhauls: [], modules: [] }],
        highScoreRank: 1,
        highScores: [],
        sectorClearTicks: [],
        bestSectorTicks: null,
        campaignTicks: null,
        bestCampaignTicks: null,
        threatBadgesLit: 0,
        newThreatBadge: false,
        rewardsBanked: true,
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
    act(() => root?.unmount());
    root = null;
    host?.remove();
    host = null;

    const bay = mountBay(offerOf(P1_OVERHAUL(), P2_OVERHAUL()), [pilotInput('wpn_spread', []), pilotInput('wpn_flamer', [])]);
    const bayModal = byId(bay.c, 'refit-bay');
    for (let i = 0; i < 12; i++) {
      tap('Tab');
      expect(bayModal.contains(document.activeElement)).toBe(true);
    }
  });
});

describe('P1-4 + P1-6: CombatFrame single captions and the afterburner row', () => {
  it('keeps strictly ONE audio caption while the BossStrip banner is active and aligns miniboss_caution to [CHIME]', () => {
    const base = createHudFixture({ screen: 'combat' });
    const p1: PilotHudSnapshot = { ...base.pilots[0], weaponId: 'wpn_flame', modules: ['sys_active_afterburner'], activeCooldownTicks: 120 };
    const snap = createHudFixture({
      screen: 'combat',
      pilots: [p1, base.pilots[1]],
      boss: { ...base.boss, active: true, bossId: 'boss_s1_colossus', warningBannerTicks: 60 },
      banner: { kind: 'boss_warning', headline: 'WARNING!', ticksRemaining: 60, totalTicks: 120 },
      alertBanner: '[KLAXON] BOSS WARNING',
    });
    const c = mount(createElement(CombatFrame, { snapshot: snap, actions: mockActions(), canvasMountRef: { current: null } }));
    expect(c.querySelectorAll('[data-testid="hud-audio-caption"]')).toHaveLength(1);
    expect(c.querySelectorAll('.fs-wing-foot .fs-alert, .fs-wing-foot .fs-audio-caption')).toHaveLength(0);
    expect(q(c, 'hud-active-p1')?.textContent).toContain('AFTERBURNER');
    expect(q(c, 'hud-active-p1')?.textContent).toContain('2.0s');

    // A wing alert with no banner is rendered once in the wing footer.
    const wingSnap = { ...snap, boss: { ...base.boss, active: false, bossId: null, warningBannerTicks: 0 }, banner: null, alertBanner: '[CHIME] CAUTION' };
    act(() => root?.render(createElement(CombatFrame, { snapshot: wingSnap, actions: mockActions(), canvasMountRef: { current: null } })));
    expect(c.querySelectorAll('[data-testid="hud-audio-caption"]')).toHaveLength(1);
    expect(byId(c, 'hud-audio-caption').textContent).toBe('[CHIME] CAUTION');

    // miniboss_caution without an authored caption falls back to [CHIME] CAUTION.
    const cautionSnap = { ...snap, boss: { ...base.boss, active: false, bossId: null, warningBannerTicks: 0 }, banner: { kind: 'miniboss_caution' as const, headline: 'CAUTION', ticksRemaining: 60, totalTicks: 120 }, alertBanner: null };
    act(() => root?.render(createElement(CombatFrame, { snapshot: cautionSnap, actions: mockActions(), canvasMountRef: { current: null } })));
    expect(byId(c, 'hud-audio-caption').textContent).toBe('[CHIME] CAUTION');
  });
});

describe('P1-7 + P1-8: Seeker/Flamer preview parity & socket-less schematic', () => {
  it('wpn_seeker preview emits non-homing Volt Wing-Pods bolts that weave and counter-swivel; wpn_chakram boomerangs back to the plane', () => {
    expect(WASP_BASE_SWIVEL_ANG).toBe(72);
    expect(WASP_WHIP_SWIVEL_ANG).toBe(102);
    const sim = new PatternSim({ weaponId: 'wpn_seeker', level: 4 });
    sim.step();
    expect(sim.pods).toHaveLength(4);
    const hull = sim.shots.find((s) => s.kind === 'seeker_hull');
    const pod = sim.shots.find((s) => s.kind === 'seeker_pod');
    expect(hull).toBeDefined();
    expect(pod).toBeDefined();
    expect(hull!.vx).toBe(0);
    expect(pod!.homingTargetIdx).toBe(-1);
    // Pod bolts fly straight along their launch swivel heading (zero enemy-homing turn).
    const launchVx = pod!.vx;
    const launchVy = pod!.vy;
    expect(launchVx).not.toBe(0);
    for (let i = 0; i < 12; i++) {
      sim.step();
      if (sim.shots.includes(pod!)) {
        expect(pod!.vx).toBe(launchVx);
        expect(pod!.vy).toBe(launchVy);
      }
    }
    // Plane weaves away from centre while trailing pods follow behind it.
    expect(sim.playerX).not.toBe(PREVIEW_PLAYER_X);

    // Kinetic Chakram launches outbound, hovers at apex, returns toward the plane, and emits a catch glint.
    const chk = new PatternSim({ weaponId: 'wpn_chakram', level: 3 });
    let sawReturn = false;
    let sawCatch = false;
    for (let i = 0; i < 100; i++) {
      chk.step();
      if (chk.shots.some((s) => s.kind === 'chakram_disc' && s.returnPhase === 2)) sawReturn = true;
      if (chk.sparks.some((sp) => sp.kind === 'catch_glint')) sawCatch = true;
    }
    expect(sawReturn).toBe(true);
    expect(sawCatch).toBe(true);
  });

  it('wpn_flamer powerScore accounts for the full static center core + 0.28× duty cycle on the sweeping flank emitters', () => {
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

  it('ShipSchematic is socket-less (no hardpoint labels) and keys every part off the weapon-bound hull', () => {
    for (const weaponId of Object.keys(WEAPON_PLANES) as (keyof typeof WEAPON_PLANES)[]) {
      const html = renderMarkup(createElement(ShipSchematic, { weaponId }));
      expect(html).not.toMatch(/socket|hardpoint/i);
      expect(html).toContain(`data-plane="${PLANE_HULLS[weaponId].shortKey}"`);
      expect(html).toContain(`data-propulsion="${PLANE_HULLS[weaponId].propulsion.kind}"`);
      expect(html).toContain('data-part="hitbox"');
      expect(html).toContain('data-part="canopy"');
      expect(html).toContain('data-part="wing-pods"');
      expect(html).toContain('data-part="muzzle"');
    }
  });
});

describe('Final Release Council: active-run readouts', () => {
  it('Pause shows the active-run Flight Deck plane and tier (never a stale profile plane or a 2ND badge)', () => {
    const base = createHudFixture({ screen: 'combat', paused: true });
    const snap = createHudFixture({
      ...base,
      profileV4: { ...base.profileV4, lastP1Weapon: 'wpn_beam' },
      pilots: [{ ...base.pilots[0], weaponId: 'wpn_flamer', weaponLevel: 4, maxWeaponLevel: 6 }, base.pilots[1]],
    });
    const c = mount(createElement(PauseOverlay, { snapshot: snap, actions: mockActions() }));
    expect(byId(c, 'pause-weapons-p1').textContent).toContain('FIRE SHARK');
    expect(byId(c, 'pause-weapons-p1').textContent).toContain('LV 4');
    expect(byId(c, 'pause-weapons-p1').textContent).not.toContain('PRISM LANCER');
    expect(byId(c, 'pause-weapons-p1').textContent).not.toContain('2ND');
  });

  it('CombatFrame reads the live pilot minChargeRechargeTicks (32s in Boss Practice) rather than any profile flag', () => {
    const base = createHudFixture({ screen: 'combat' });
    const snap = createHudFixture({
      ...base,
      sortieSelection: { kind: 'boss_practice', bossId: 'boss_s1_colossus', phase: 1, weaponLevel: 3 },
      pilots: [{ ...base.pilots[0], shieldCharges: 0, chargeMintCooldownTicks: 1_920, minChargeRechargeTicks: 1_920 }, base.pilots[1]],
    });
    const c = mount(createElement(CombatFrame, { snapshot: snap, actions: mockActions(), canvasMountRef: { current: null } }));
    expect(byId(c, 'hud-pilot-p1').textContent).toContain('32s COOLDOWN');
    expect(byId(c, 'hud-pilot-p1').textContent).not.toContain('40s COOLDOWN');
    expect(q(c, 'hud-mode-badge')?.textContent).toBe('PRACTICE · PH1');
  });
});
