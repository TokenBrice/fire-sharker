// @vitest-environment jsdom
// Fire Sharker v0.7 — overlay regressions: Refit Bay held-button edge guard + 2P source ownership +
// benched / blocked dispatch, the 2-column Pause command modal, the pure-arcade Debrief "Sortie
// Report" and the Flight Deck's sortie-kind gates / zone traversal / Boss Practice stepper.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { StrictMode, act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoopInputBannerState, DebriefSummarySnapshot, HudSnapshot, PilotHudSnapshot } from '@app/hudStore';
import type { ProfileSaveV4 } from '@content/saveTypes';
import type { DraftAction, PilotRefitState, RefitOfferState } from '@content/v07SimTypes';
import {
  SYSTEM_MODULE_ORDER,
  SYSTEM_MODULES,
  isModuleEligibleForPlane,
  moduleMaskOf,
  type SystemModuleId,
} from '@content/systemModules';
import { WEAPON_FAMILIES_BY_WEAPON, type WeaponUpgradeId } from '@content/weaponUpgrades';
import { WEAPON_PLANES, WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { derivePilotStats } from '@sim/systems/pilotStatsMut';
import { createDefaultPilotStatBlock } from '@sim/state/pilotStats';
import type { PilotStatus } from '@sim/state/world';
import { formatMultiplier } from '@ui/format';
import { KEYBOARD_PRIMARY, KEYBOARD_SECONDARY, gamepadSource } from '@ui/nav/useFocusNav';
import { coopNavBindings } from '@ui/nav/coopNav';
import { CombatOverlays, PREPARING_SECTOR_DELAY_MS } from '@ui/overlays/CombatOverlays';
import { CoopInputWarning, coopWarningText, isCoopInputBlocked } from '@ui/overlays/CoopInputWarning';
import { DebriefOverlay } from '@ui/overlays/DebriefOverlay';
import { DraftPickerOverlay } from '@ui/overlays/DraftPickerOverlay';
import { OnlineLobby, roomInviteUrl } from '@ui/overlays/OnlineLobby';
import { ControlsLegend, OptionsOverlay } from '@ui/overlays/OptionsOverlay';
import { V8AttractScreen } from '@ui/overlays/V8TitleStage';
import { PauseOverlay, SlimFullscreen } from '@ui/overlays/PauseOverlay';
import { debriefEarnedStamps } from '@ui/overlays/refitIcons';
import { dispatchModality, getModality, resetInputModality } from '@ui/nav/inputModality';
import { TITLE_ZONES, TITLE_ZONES_SOLO, WeaponSelectOverlay } from '@ui/overlays/WeaponSelectOverlay';
import { previewPilotStats, type RefitPilotInput } from '@ui/overlays/refitModel';
import { useTouchLayout } from '@ui/useTouchLayout';
import {
  createDebriefFixture,
  createFakePad,
  createHudFixture,
  createMockActions,
  installFakeRafAndPads,
} from './hudFixture';

vi.mock('@ui/useTouchLayout', () => ({ useTouchLayout: vi.fn(() => false), prefersTouchLayout: vi.fn(() => false) }));

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const noop = (): void => undefined;

const debriefFixture = (patch: Partial<DebriefSummarySnapshot> = {}): DebriefSummarySnapshot =>
  createDebriefFixture({
    builds: [
      {
        pilot: 0,
        weaponId: 'wpn_spread',
        weaponLevel: 4,
        upgradeMask: 0b001,
        overhauls: ['wu_spread_flak_1'],
        modules: ['sys_focus_knife_edge', 'sys_active_afterburner'],
      },
    ],
    highScoreRank: 2,
    highScores: [
      { score: 50_000, sector: 2, weaponId: 'wpn_beam', atIso: '2026-12-07T00:00:00.000Z' },
      { score: 42_000, sector: 1, weaponId: 'wpn_spread', atIso: '2026-12-08T00:00:00.000Z' },
    ],
    ...patch,
  });

function unlockedProfile(patch: Partial<ProfileSaveV4> = {}): ProfileSaveV4 {
  return {
    ...createHudFixture().profileV4,
    reachedBossIds: ['boss_s1_colossus', 'boss_s4_twin_leviathan', 'boss_s5_cryo_carrier', 'boss_s10_crimson_sovereign'],
    clearedBossIds: ['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s4_twin_leviathan', 'boss_s6_otakebi', 'boss_s10_crimson_sovereign'],
    ...patch,
  };
}

/* ------------------------------------------------------------------ */
/* DOM + rAF + gamepad harness                                         */
/* ------------------------------------------------------------------ */

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let pads: (Gamepad | null)[];
let frames: (n?: number) => Promise<void>;

beforeEach(() => {
  ({ pads, frames } = installFakeRafAndPads());
});

function mount(node: ReturnType<typeof createElement>): HTMLDivElement {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}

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
const click = (c: HTMLElement, id: string): void => act(() => byId(c, id).click());

const key = (type: 'keydown' | 'keyup', k: string): void =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent(type, { key: k, bubbles: true, cancelable: true }));
  });
const tap = (k: string): void => {
  key('keydown', k);
  key('keyup', k);
};

const VALID_KB_PAD: CoopInputBannerState = { valid: true, reason: 'ok', p1Source: 'keyboard', p2Source: 'gamepad:0' };
const MISSING_P2: CoopInputBannerState = { valid: false, reason: 'missing_p2_source', p1Source: 'keyboard', p2Source: null };

/* ------------------------------------------------------------------ */
/* Refit Bay fixtures                                                  */
/* ------------------------------------------------------------------ */

function rankCards(weaponId: keyof typeof WEAPON_PLANES, rank: 0 | 1 | 2, families: readonly number[] = [0, 1, 2]): WeaponUpgradeId[] {
  return families.map((f) => WEAPON_FAMILIES_BY_WEAPON[weaponId][f]!.cards[rank]);
}

function eligibleModules(weaponId: keyof typeof WEAPON_PLANES): SystemModuleId[] {
  return SYSTEM_MODULE_ORDER.filter((m) => isModuleEligibleForPlane(m, weaponId));
}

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
  return { slotQueue: ['overhaul', 'module'], slotIndex: 0, overhaulOptions: [], moduleOptions: [], moduleRerollCount: 0, pendingSwapModuleId: null, ...patch };
}

function offerOf(p1: PilotRefitState, p2: PilotRefitState = refitState({ slotQueue: [], slotIndex: 0 })): RefitOfferState {
  return { active: true, deferredCrateCount: 0, sectorIndex: 0, pickIndex: 0, pilots: [p1, p2] };
}

const MODS3: SystemModuleId[] = ['sys_focus_knife_edge', 'sys_active_afterburner', 'sys_focus_tractor'];
const SHRIKE_FULL = eligibleModules('wpn_spread').slice(0, 8);

const overhaulStep = (weaponId: keyof typeof WEAPON_PLANES = 'wpn_spread', families: readonly number[] = [0, 1, 2]): PilotRefitState =>
  refitState({ slotIndex: 0, overhaulOptions: rankCards(weaponId, 0, families) });
const moduleStep = (opts: readonly SystemModuleId[] = MODS3): PilotRefitState => refitState({ slotIndex: 1, moduleOptions: [...opts] });
const moduleStepPilot = (weaponId: keyof typeof WEAPON_PLANES, rerolls = 1): RefitPilotInput =>
  pilotInput(weaponId, [], { moduleRerollsRemaining: rerolls });

function mountBay(
  offer: RefitOfferState,
  pilots: readonly [RefitPilotInput, RefitPilotInput | null],
  coopInputStatus: { p1Source: string; p2Source: string | null } = { p1Source: 'keyboard', p2Source: null },
  confirmDebounceMs = 0,
) {
  const onDraftAction = vi.fn<(pilot: 0 | 1, action: DraftAction) => void>();
  const onBlocked = vi.fn<(pilot: 0 | 1) => void>();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(createElement(DraftPickerOverlay, { offer, pilots, coopInputStatus, onDraftAction, onBlocked, confirmDebounceMs })));
  return { c: host, onDraftAction, onBlocked };
}

/* ------------------------------------------------------------------ */
/* Held-button edge guard                                              */
/* ------------------------------------------------------------------ */

describe('held-button edge guard (useFocusNav / useDualCursorNav → Refit Bay)', () => {
  it('a pad first seen mid-menu with A already down is a baseline, not a press', async () => {
    const { c, onDraftAction } = mountBay(offerOf(overhaulStep(), overhaulStep()), [pilotInput('wpn_spread', []), pilotInput('wpn_flamer', [])], { p1Source: 'keyboard', p2Source: 'gamepad:0' });
    await frames(1);
    pads[0] = createFakePad(0, [0]); // (re)connects while held
    await frames(3);
    expect(onDraftAction).not.toHaveBeenCalled();
    expect(c.textContent).toContain('REFIT');
  });

  it('dismisses Attract on Linux Xbox Start and ignores raw L3', async () => {
    const onDismiss = vi.fn();
    const raw = (b: number): Gamepad => {
      const pad = createFakePad(0, [b]);
      return { ...pad, id: 'Xbox 360 Controller', mapping: '', buttons: pad.buttons.slice(0, 11), axes: Array(8).fill(0) };
    };
    pads[0] = raw(-1);
    mount(createElement(V8AttractScreen, { onDismiss }));
    await frames();
    pads[0] = raw(9);
    await frames();
    expect(onDismiss).not.toHaveBeenCalled();
    pads[0] = raw(7);
    await frames();
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('holding A (Fire) when the bay opens never auto-picks card 0; release + press does (P2 only)', async () => {
    pads[0] = createFakePad(0, [0]); // P2 is holding Fire through the bay opening
    const { onDraftAction } = mountBay(offerOf(overhaulStep(), overhaulStep()), [pilotInput('wpn_spread', []), pilotInput('wpn_flamer', [])], { p1Source: 'keyboard', p2Source: 'gamepad:0' });
    await frames(4);
    expect(onDraftAction).not.toHaveBeenCalled();

    pads[0] = createFakePad(0, []); // release
    await frames(1);
    pads[0] = createFakePad(0, [0]); // fresh press
    await frames(2);
    expect(onDraftAction).toHaveBeenCalledTimes(1);
    expect(onDraftAction).toHaveBeenCalledWith(1, 'pick_0');
  });

  it('solo bay (useFocusNav) also ignores a button held at mount', async () => {
    pads[0] = createFakePad(0, [0]);
    const { onDraftAction } = mountBay(offerOf(overhaulStep()), [pilotInput('wpn_spread', []), null]);
    await frames(4);
    expect(onDraftAction).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------------ */
/* 2P source ownership                                                 */
/* ------------------------------------------------------------------ */

describe('2P Refit Bay source ownership', () => {
  it('routes Tab then Enter to the focused P2 card only', () => {
    const { c, onDraftAction } = mountBay(offerOf(overhaulStep(), overhaulStep()), [pilotInput('wpn_spread', []), pilotInput('wpn_flamer', [])], VALID_KB_PAD);
    for (let i = 0; i < 5; i++) tap('Tab');
    expect(document.activeElement).toBe(c.querySelectorAll('button[data-nav-index]')[4]);
    tap('Enter');
    expect(onDraftAction.mock.calls).toEqual([[1, 'pick_1']]);
  });

  it('matches sim stats across all planes, individual modules and full builds', () => {
    const tables = { weaponPlanes: WEAPON_PLANES, systemModules: SYSTEM_MODULES };
    for (const id of WEAPON_PLANE_ORDER) {
      const modules = eligibleModules(id);
      for (const build of [[], ...modules.map(m => [m]), modules.slice(0, 6), modules.slice(-6)]) {
        const out = createDefaultPilotStatBlock(id, tables);
        expect(previewPilotStats(id, build)).toEqual(derivePilotStats(out, id, moduleMaskOf(build), tables));
      }
    }
  });

  it('derives each pilot’s nav sources from coopInputStatus (P1 never steals P2’s pad)', () => {
    const bindings = coopNavBindingsOf(VALID_KB_PAD);
    expect(bindings.p1.sources).toEqual([KEYBOARD_PRIMARY]);
    expect(bindings.p2.sources).toEqual([gamepadSource(0)]);
    expect(bindings.p1.sources).not.toContainEqual(gamepadSource(0));

    const twoPads = coopNavBindingsOf({ p1Source: 'gamepad:1', p2Source: 'gamepad:0' });
    expect(twoPads.p1.sources).toEqual([gamepadSource(1)]);
    expect(twoPads.p2.sources).toEqual([gamepadSource(0)]);
    expect(twoPads.p1.hint).toContain('PAD 2');
    expect(twoPads.p2.hint).toContain('PAD 1');

    // Headless / unassigned P2: secondary keyboard fallback, never a P1-owned device.
    expect(coopNavBindingsOf({ p1Source: 'keyboard', p2Source: null }).p2.sources).toEqual([KEYBOARD_SECONDARY]);
    expect(coopNavBindingsOf({ p1Source: 'gamepad:0', p2Source: null }).p2.sources).toEqual([KEYBOARD_PRIMARY]);
  });

  it('prompts a ready local pilot to wait for the online partner', () => {
    const c = mount(createElement(DraftPickerOverlay, {
      offer: offerOf(overhaulStep()), pilots: [pilotInput('wpn_spread', []), pilotInput('wpn_beam', [])],
      localPilot: 1, onDraftAction: vi.fn(),
    }));
    expect(byId(c, 'refit-prompt').textContent).toContain('Waiting for partner');
    expect(byId(c, 'refit-prompt').textContent).not.toContain('Choose');
  });

  it('per-column footer hints follow the live sources', () => {
    const { c } = mountBay(offerOf(overhaulStep(), overhaulStep()), [pilotInput('wpn_spread', []), pilotInput('wpn_flamer', [])], { p1Source: 'keyboard', p2Source: 'gamepad:0' });
    const hints = [...c.querySelectorAll('.fs-rb-hint')].map((e) => e.textContent);
    expect(hints[0]).toContain('P1 · ARROWS/WASD · Z/ENTER');
    expect(hints[0]).not.toContain('PAD');
    expect(hints[1]).toContain('P2 · PAD 1 · D-PAD · A');
    expect(hints[1]).not.toContain('IJKL');
  });

  it('P2’s pad (gamepad:0) drives ONLY the P2 cursor', async () => {
    pads[0] = createFakePad(0, []); // P2's pad connected, idle
    const { onDraftAction } = mountBay(offerOf(overhaulStep(), overhaulStep()), [pilotInput('wpn_spread', []), pilotInput('wpn_flamer', [])], { p1Source: 'keyboard', p2Source: 'gamepad:0' });
    await frames(1);
    pads[0] = createFakePad(0, [0]);
    await frames(2);
    expect(onDraftAction).toHaveBeenCalledTimes(1);
    expect(onDraftAction).toHaveBeenCalledWith(1, 'pick_0');
  });
});

function coopNavBindingsOf(status: { p1Source: string; p2Source: string | null }) {
  // Resolved through the same module the bay and the Flight Deck share.
  return coopNavBindings(status);
}

/* ------------------------------------------------------------------ */
/* Benched / ready / blocked dispatch                                  */
/* ------------------------------------------------------------------ */

describe('benched pilots, READY — WAITING and blocked dispatch', () => {
  it.each<PilotStatus>(['SittingOut', 'Eliminated'])('%s P2 renders BENCHED and dispatches nothing', (status) => {
    const p2 = pilotInput('wpn_flamer', [], { status });
    const { c, onDraftAction } = mountBay(offerOf(overhaulStep(), refitState({ slotQueue: ['overhaul'], overhaulOptions: rankCards('wpn_flamer', 0) })), [pilotInput('wpn_spread', []), p2]);
    expect(q(c, 'refit-pane-p2')!.getAttribute('data-pane')).toBe('benched');
    expect(q(c, 'refit-benched-p2')!.textContent).toContain('BENCHED');
    expect(q(c, 'refit-benched-p2')!.textContent).toContain(status === 'SittingOut' ? 'SITTING OUT' : 'ELIMINATED');
    expect(q(c, 'refit-pane-p2')!.querySelectorAll('button')).toHaveLength(0);
    tap('n');
    tap('l');
    expect(onDraftAction).not.toHaveBeenCalled();
  });

  it('a pilot with nothing left to pick sits in READY — WAITING while the partner keeps choosing', () => {
    const p1 = pilotInput('wpn_spread', SHRIKE_FULL);
    const p2 = pilotInput('wpn_flamer', MODS3);
    const { c, onDraftAction } = mountBay(offerOf(overhaulStep(), refitState({ slotQueue: [], slotIndex: 0 })), [p1, p2], { p1Source: 'keyboard', p2Source: 'gamepad:0' });
    expect(q(c, 'refit-ready-p2')!.textContent).toBe('READY — WAITING');
    expect(q(c, 'refit-bay')!.classList.contains('is-waiting')).toBe(true);
    pads[0] = createFakePad(0, [0]);
    pads[0] = createFakePad(0, []);
    tap('n');
    tap('k');
    expect(onDraftAction).not.toHaveBeenCalled();
    // P1 still picks normally.
    tap('Enter');
    expect(onDraftAction).toHaveBeenCalledWith(0, 'pick_0');
  });

  it('a 2-card offer renders no dead 3rd slot, and a disabled Reroll (×0) never dispatches', () => {
    const offer = offerOf(overhaulStep('wpn_spread', [0, 2]), refitState({ slotQueue: [], slotIndex: 0 }));
    const { c, onDraftAction } = mountBay(offer, [pilotInput('wpn_spread', []), null]);
    expect(c.querySelectorAll('.fs-rb-card')).toHaveLength(2);
    expect(q(c, 'refit-card-p1-2')).toBeNull();
    click(c, 'refit-card-p1-1');
    expect(onDraftAction).toHaveBeenLastCalledWith(0, 'pick_1');

    const noReroll = offerOf(moduleStep());
    const bay2 = mountBay(noReroll, [moduleStepPilot('wpn_spread', 0), null]);
    const reroll = q(bay2.c, 'refit-reroll-p1') as HTMLButtonElement;
    expect(reroll.disabled).toBe(true);
    expect(reroll.textContent).toBe('REROLL ×0');
    click(bay2.c, 'refit-reroll-p1');
    expect(bay2.onDraftAction).not.toHaveBeenCalled();
  });

  it('repeated activation of the same card dispatches once per pane identity (no double-submit on repeat confirm)', () => {
    const { c, onDraftAction } = mountBay(offerOf(overhaulStep()), [pilotInput('wpn_spread', []), null]);
    click(c, 'refit-card-p1-1');
    click(c, 'refit-card-p1-1');
    tap('Enter');
    expect(onDraftAction).toHaveBeenCalledTimes(1);
    expect(onDraftAction).toHaveBeenCalledWith(0, 'pick_1');
  });
});

/* ------------------------------------------------------------------ */
/* Blocked 2P launches + Pause disconnect warning                      */
/* ------------------------------------------------------------------ */

describe('blocked 2P launches + Pause disconnect warning', () => {
  it('missing-P2 copy no longer suggests a shared keyboard', () => {
    const text = coopWarningText(MISSING_P2);
    expect(text).toBe('P2 INPUT MISSING · CONNECT A GAMEPAD FOR PLAYER 2.');
    expect(text).not.toContain('SECONDARY KEYBOARD');
    expect(coopWarningText({ ...MISSING_P2, p1Source: 'none', p2Source: 'keyboard' })).toContain('P1 DISCONNECTED');
    expect(isCoopInputBlocked('coop', MISSING_P2)).toBe(true);
    expect(isCoopInputBlocked('solo', MISSING_P2)).toBe(false);
    expect(isCoopInputBlocked('coop', VALID_KB_PAD)).toBe(false);
  });

  it('title: invalid 2P blocks LAUNCH with NEED 2P INPUT and shows the warning', () => {
    const actions = createMockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ mode: 'coop', coopInputStatus: MISSING_P2 }), actions }));
    expect(q(c, 'coop-warning')).not.toBeNull();
    expect(byId(c, 'launch-sortie').getAttribute('aria-disabled')).toBe('true');
    expect(byId(c, 'launch-sortie').textContent).toContain('NEED 2P INPUT');
    click(c, 'launch-sortie');
    expect(actions.startSortie).not.toHaveBeenCalled();
  });

  it('title: valid 2P (keyboard + gamepad) shows the READY strip and never the warning', () => {
    const actions = createMockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ mode: 'coop', coopInputStatus: VALID_KB_PAD }), actions }));
    expect(c.querySelector('[data-testid="coop-warning"]')).toBeNull();
    expect(q(c, 'p1-ready')).not.toBeNull();
    expect(q(c, 'swap-coop-inputs')).not.toBeNull();
    expect(byId(c, 'launch-sortie').textContent).toContain('WAITING');
  });

  it('pause: mid-combat 2P disconnect shows the warning and locks RESUME (RESTART / ABORT still work)', () => {
    const actions = createMockActions();
    const snap = createHudFixture({ screen: 'combat', paused: true, mode: 'coop', coopInputStatus: MISSING_P2 });
    const c = mount(createElement(PauseOverlay, { snapshot: snap, actions }));
    expect(byId(c, 'pause-overlay').querySelector('[data-testid="coop-warning"]')).not.toBeNull();
    const resume = byId(c, 'pause-resume');
    expect(resume.getAttribute('aria-disabled')).toBe('true');
    expect(resume.textContent).toContain('NEED 2P INPUT');
    click(c, 'pause-resume');
    expect(actions.setPaused).not.toHaveBeenCalled();
    expect(byId(c, 'pause-restart').getAttribute('aria-disabled')).toBeNull();
    click(c, 'pause-abort');
    click(c, 'pause-confirm-yes');
    expect(actions.abortToFlightDeck).toHaveBeenCalledTimes(1);
  });

  it('pause: valid 2P / solo resume normally and show no warning', () => {
    const actions = createMockActions();
    const snap = createHudFixture({ screen: 'combat', paused: true, mode: 'coop', coopInputStatus: VALID_KB_PAD });
    const c = mount(createElement(PauseOverlay, { snapshot: snap, actions }));
    expect(c.querySelector('[data-testid="coop-warning"]')).toBeNull();
    expect(q(c, 'pause-swap-inputs')).not.toBeNull();
    click(c, 'pause-swap-inputs');
    expect(actions.swapCoopInputSources).toHaveBeenCalledTimes(1);
    click(c, 'pause-resume');
    expect(actions.setPaused).toHaveBeenCalledWith(false);
  });

  it('CoopInputWarning renders nothing for a valid status', () => {
    const c = mount(createElement(CoopInputWarning, { status: VALID_KB_PAD }));
    expect(c.querySelector('[data-testid="coop-warning"]')).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* Pause                                                               */
/* ------------------------------------------------------------------ */

function pausedSnapshot(patch: Partial<HudSnapshot> = {}): HudSnapshot {
  const base = createHudFixture();
  const settings = { ...base.profileV4.settings, masterVolume: 0.5, muted: false };
  return createHudFixture({ screen: 'combat', paused: true, profileV4: { ...base.profileV4, settings }, ...patch });
}

describe('Pause (2-column command modal)', () => {
  it('does not resume when Enter activates the slim fullscreen toggle', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-aspect-ratio'), addEventListener: noop, removeEventListener: noop }));
    Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true });
    try {
      const actions = createMockActions();
      const c = mount(createElement(PauseOverlay, { snapshot: pausedSnapshot(), actions }));
      const fullscreen = c.querySelector<HTMLButtonElement>('header button')!;
      act(() => fullscreen.focus());
      tap('Enter');
      expect(actions.toggleFullscreen).toHaveBeenCalledOnce();
      expect(actions.setPaused).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(document, 'fullscreenEnabled');
    }
  });

  it('uses Classic stage terminology and explains practice aborts', () => {
    const actions = createMockActions();
    const c = mount(createElement(PauseOverlay, { snapshot: pausedSnapshot({ campaignMode: 'classic' }), actions }));
    expect(byId(c, 'abort-note').textContent).toContain('STAGE CHECKPOINT');
    act(() => root!.render(createElement(PauseOverlay, { snapshot: pausedSnapshot({ runKind: 'boss_practice' }), actions })));
    expect(byId(c, 'abort-note').textContent).toContain('PRACTICE ENDS');
    expect(byId(c, 'abort-note').textContent).not.toContain('BANKED');
  });

  it('offers SAVE & EXIT only for offline campaign runs with a saved checkpoint', () => {
    const actions = createMockActions();
    const c = mount(createElement(PauseOverlay, { snapshot: pausedSnapshot({ hasCheckpoint: false }), actions }));
    expect(q(c, 'pause-save-exit')).toBeNull();
    act(() => root!.render(createElement(PauseOverlay, { snapshot: pausedSnapshot({ hasCheckpoint: true, runKind: 'boss_practice' }), actions })));
    expect(q(c, 'pause-save-exit')).toBeNull();
    act(() => root!.render(createElement(PauseOverlay, { snapshot: pausedSnapshot({ hasCheckpoint: true, runKind: 'campaign' }), actions })));
    expect(byId(c, 'abort-note').textContent).toContain('SAVE & EXIT');
    click(c, 'pause-save-exit');
    expect(byId(c, 'pause-confirm').textContent).toContain('SAVE & EXIT?');
    expect(byId(c, 'pause-confirm').textContent).toContain('last sector-start checkpoint');
    expect(byId(c, 'pause-confirm').textContent).toContain('All progress since then will be lost');
    expect(actions.playUiCue).not.toHaveBeenCalledWith('ui_confirm');
    click(c, 'pause-confirm-no');
    expect(actions.saveAndExitToFlightDeck).not.toHaveBeenCalled();
    act(() => root!.render(createElement(PauseOverlay, { snapshot: pausedSnapshot({ hasCheckpoint: true, campaignMode: 'classic' }), actions })));
    click(c, 'pause-save-exit');
    expect(byId(c, 'pause-confirm').textContent).toContain('last stage-start checkpoint');
    click(c, 'pause-confirm-yes');
    expect(actions.saveAndExitToFlightDeck).toHaveBeenCalledOnce();
    expect(actions.restartSortie).not.toHaveBeenCalled();
    expect(actions.abortToFlightDeck).not.toHaveBeenCalled();
  });

  it('←/→ on a focused settings row adjusts the value in place (no nav move)', () => {
    const actions = createMockActions();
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
    const actions = createMockActions();
    mount(createElement(PauseOverlay, { snapshot: pausedSnapshot(), actions }));
    key('keydown', 'x');
    expect(actions.setPaused).not.toHaveBeenCalled();
    key('keyup', 'x');
    expect(actions.setPaused).toHaveBeenCalledWith(false);
  });

  it('Escape is ignored (the platform pause toggle owns it: no double toggle)', () => {
    const actions = createMockActions();
    mount(createElement(PauseOverlay, { snapshot: pausedSnapshot(), actions }));
    tap('Escape');
    expect(actions.setPaused).not.toHaveBeenCalled();
  });

  it('B/X resume is blocked while 2P input is invalid', () => {
    const actions = createMockActions();
    mount(createElement(PauseOverlay, { snapshot: pausedSnapshot({ mode: 'coop', coopInputStatus: MISSING_P2 }), actions }));
    tap('x');
    expect(actions.setPaused).not.toHaveBeenCalled();
    expect(actions.playUiCue).toHaveBeenCalledWith('ui_error');
  });

  it('shows the live run summary (plane · LV, Overhaul pills, System Modules, counts) and the audioAlerts toggle', () => {
    const actions = createMockActions();
    const base = pausedSnapshot({ score: 12_345, mode: 'coop', coopInputStatus: VALID_KB_PAD });
    const p1: PilotHudSnapshot = {
      ...base.pilots[0],
      weaponId: 'wpn_spread',
      weaponLevel: 4,
      upgradeMask: 0b001_000_001, // BUCKSHOT I · FLAK I (Refit v2 order: Buckshot / Slipstream / Flak)
      modules: ['sys_focus_knife_edge', 'sys_active_afterburner'],
      moduleRerollsRemaining: 2,
    };
    const p2: PilotHudSnapshot = { ...base.pilots[1], active: true, status: 'Alive', weaponId: 'wpn_flamer', modules: ['sys_focus_tractor'] };
    const c = mount(createElement(PauseOverlay, { snapshot: { ...base, pilots: [p1, p2] }, actions }));
    expect(q(c, 'pause-summary')).not.toBeNull();
    expect(byId(c, 'pause-weapons-p1').textContent).toContain('CYAN SHRIKE');
    expect(byId(c, 'pause-weapons-p1').textContent).toContain('LV 4');
    expect(byId(c, 'pause-overhauls-p1').textContent).toContain('FLAK I');
    expect(byId(c, 'pause-overhauls-p1').textContent).toContain('BUCKSHOT I');
    expect(byId(c, 'pause-overhauls-p1').textContent).toContain('SLIPSTREAM —');
    expect(byId(c, 'pause-modules-p1').textContent).toContain('MODULES 2/6');
    expect(byId(c, 'pause-modules-p1').textContent).toContain('KNIFE-EDGE');
    expect(byId(c, 'pause-weapons-p2').textContent).toContain('FIRE SHARK');
    expect(byId(c, 'pause-overhauls-count').textContent).toBe('2');
    expect(byId(c, 'pause-modules-count').textContent).toBe('3');
    expect(byId(c, 'pause-score').textContent).toBe('00012345');
    expect(q(c, 'abort-note')).not.toBeNull();
    expect(c.textContent).toContain('ABORT TO FLIGHT DECK');
    expect(c.textContent).not.toMatch(/HANGAR|SALVAGE/i);
    // Audio Alert Banners toggle works in place (defaults true -> flips false).
    act(() => byId(c, 'pause-audio-alerts').focus());
    tap('ArrowRight');
    expect(actions.updateSettings).toHaveBeenLastCalledWith({ audioAlertBanners: false });
  });

  it('the multiplier tile is labelled MULT (fits its tile at 1280×720)', () => {
    const c = mount(createElement(PauseOverlay, { snapshot: pausedSnapshot({ sortieMultiplierBps: 14_500 }), actions: createMockActions() }));
    const labels = [...c.querySelectorAll('.fs-readout-label')].map((e) => e.textContent);
    expect(labels).toContain('MULT');
    expect(labels).not.toContain('MULTIPLIER');
    expect(q(c, 'pause-summary')?.textContent).toContain(formatMultiplier(14_500));
  });

  it('reducedFlash / CVD attributes on the cabinet root follow profileV4.settings', () => {
    const base = createHudFixture({ screen: 'combat' });
    const snap = createHudFixture({
      ...base,
      profileV4: { ...base.profileV4, settings: { ...base.profileV4.settings, reducedFlash: true, colorBlindMode: 'deuteranopia' } },
    });
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: snap, actions: createMockActions() }));
    const rootEl = c.firstElementChild!;
    expect(rootEl.getAttribute('data-reduced-flash')).toBe('on');
    expect(rootEl.getAttribute('data-cvd')).toBe('deuteranopia');
  });
});

/* ------------------------------------------------------------------ */
/* Debrief — pure-arcade Sortie Report                                 */
/* ------------------------------------------------------------------ */

describe('Debrief Sortie Report (Score, records, build — zero meta-currency)', () => {
  it('renders Score / time / boss / no-hit / kills / grazes / chain / peak tiles and the build summary', () => {
    const actions = createMockActions();
    const c = mount(createElement(DebriefOverlay, { snapshot: createHudFixture({ screen: 'combat', debrief: debriefFixture() }), actions }));
    expect(byId(c, 'debrief-outcome').getAttribute('data-outcome')).toBe('victory');
    expect(byId(c, 'debrief-outcome').textContent).toBe('SECTOR CLEARED!');
    for (const id of ['debrief-score', 'debrief-time', 'debrief-boss', 'debrief-nohit', 'debrief-kills', 'debrief-grazes', 'debrief-chain', 'debrief-peak-lv', 'debrief-build']) {
      expect(q(c, id), id).not.toBeNull();
    }
    expect(byId(c, 'debrief-score').textContent).toBe('00042000');
    expect(byId(c, 'debrief-boss').textContent).toContain('FULL DISMANTLE!');
    expect(byId(c, 'debrief-nohit').textContent).toContain('SECTOR NO-HIT');
    expect(byId(c, 'debrief-kills').textContent).toBe('87');
    expect(byId(c, 'debrief-grazes').textContent).toBe('140');
    expect(byId(c, 'debrief-chain').textContent).toBe('+125%');
    expect(byId(c, 'debrief-peak-lv').textContent).toBe('MAX');
    expect(byId(c, 'debrief-build').textContent).toContain('CYAN SHRIKE');
    expect(byId(c, 'debrief-build').textContent).toContain('LV 4');
    expect(byId(c, 'debrief-build').querySelectorAll('[data-testid="debrief-overhaul"]')).toHaveLength(1);
    expect(byId(c, 'debrief-build').querySelectorAll('[data-testid="debrief-module"]')).toHaveLength(2);
    expect(byId(c, 'debrief-build').textContent).toContain(SYSTEM_MODULES.sys_focus_knife_edge.name.toUpperCase());
    expect(byId(c, 'debrief-build').textContent).not.toContain('P-LEVELS ONLY');
    // Records: rank, top scores, best sector / campaign, bosses, badges.
    expect(byId(c, 'debrief-high-score-rank').textContent).toContain('#2');
    expect(byId(c, 'debrief-high-scores').querySelectorAll('li')).toHaveLength(2);
    expect(byId(c, 'debrief-high-scores').querySelector('.is-current')?.textContent).toContain('00042000');
    expect(byId(c, 'debrief-best-sector').textContent).toContain('/ BEST');
    expect(byId(c, 'debrief-best-campaign').textContent).toContain('—');
    expect(byId(c, 'debrief-bosses-cleared').getAttribute('data-count')).toBe('1');
    expect(byId(c, 'debrief-threat-badges').getAttribute('data-count')).toBe('0');
    expect(q(c, 'debrief-practice-notice')).toBeNull();
    // Zero Salvage / XP / Fragments / Hangar copy anywhere on the report.
    expect(c.textContent).not.toMatch(/SALVAGE|SQUADRON XP|FRAGMENT|HANGAR|MIRROR|LIVERY|CONTRACT/i);
    expect(c.querySelector('[data-testid="debrief-hangar"]')).toBeNull();
    expect(c.querySelector('[data-testid="debrief-craft"]')).toBeNull();
  });

  it('NEW threat badge, best campaign time and an unranked run render distinctly', () => {
    const c = mount(
      createElement(DebriefOverlay, {
        snapshot: createHudFixture({
          screen: 'combat',
          debrief: debriefFixture({
            trueClear: true,
            campaignTicks: 70_000,
            bestCampaignTicks: 70_000,
            threatBadgesLit: 1,
            newThreatBadge: true,
            highScoreRank: null,
            highScores: [],
            bossesCleared: ['boss_s1_colossus', 'boss_s6_otakebi'],
            builds: [{ pilot: 0, weaponId: 'wpn_spread', weaponLevel: 6, upgradeMask: 0, overhauls: [], modules: [] }],
          }),
        }),
        actions: createMockActions(),
      }),
    );
    expect(byId(c, 'debrief-outcome').textContent).toBe('CAMPAIGN CLEARED!');
    expect(c.querySelector('.fs-debrief-sub')?.textContent).toContain('CORE CAMPAIGN CONQUERED · FULL-CLEAR BONUS CREDITED');
    expect(byId(c, 'debrief-threat-badges').textContent).toContain('1/36');
    expect(byId(c, 'debrief-threat-badges').textContent).toContain('NEW!');
    expect(byId(c, 'debrief-best-campaign').textContent).not.toContain('—');
    expect(byId(c, 'debrief-high-score-rank').textContent).toContain('—');
    expect(byId(c, 'debrief-high-scores').textContent).toContain('NO SCORES YET');
    expect(byId(c, 'debrief-build').textContent).toContain('P-LEVELS ONLY · NO OVERHAULS OR MODULES');
    expect(byId(c, 'debrief-bosses-cleared').getAttribute('data-count')).toBe('2');
  });

  it('Boss Practice (NOT BANKED), Drop-In, Game Over and Abort banners are mode-aware', () => {
    const mountWith = (d: DebriefSummarySnapshot): HTMLDivElement => {
      act(() => root?.unmount());
      return mount(createElement(DebriefOverlay, { snapshot: createHudFixture({ screen: 'combat', debrief: d }), actions: createMockActions() }));
    };
    let c = mountWith(
      debriefFixture({
        runKind: 'boss_practice',
        sortieSelection: { kind: 'boss_practice', bossId: 'boss_s4_twin_leviathan', phase: 2, weaponLevel: 5 },
        rewardsBanked: false,
        highScoreRank: null,
        arcadePure: true,
      }),
    );
    expect(byId(c, 'debrief-outcome').textContent).toBe('BOSS PRACTICE COMPLETE');
    expect(byId(c, 'debrief-practice-notice').textContent).toContain('NOT BANKED');
    expect(c.querySelector('.fs-debrief-head')?.textContent).toContain('BOSS PRACTICE · PH2 · LV 5 · ARCADE PURE');
    expect(byId(c, 'debrief-build').textContent).toContain('ARCADE PURE');

    c = mountWith(debriefFixture({ runKind: 'drop_in', sortieSelection: { kind: 'drop_in', act: 2 } }));
    expect(byId(c, 'debrief-outcome').textContent).toBe('DROP-IN CLEARED!');
    expect(c.querySelector('.fs-debrief-head')?.textContent).toContain('DROP-IN ACT II');

    c = mountWith(debriefFixture({ outcome: 'game_over', bossDefeated: false, bossFullDismantled: false }));
    expect(byId(c, 'debrief-outcome').getAttribute('data-outcome')).toBe('game_over');
    expect(byId(c, 'debrief-outcome').textContent).toBe('SORTIE FAILED');

    c = mountWith(debriefFixture({ outcome: 'abort', bossDefeated: false, bossFullDismantled: false }));
    expect(byId(c, 'debrief-outcome').textContent).toBe('SORTIE ABORTED');

    c = mountWith(debriefFixture({ trueClear: true, campaignMode: 'classic', campaignTicks: 120_000 }));
    expect(c.querySelector('.fs-debrief-sub')?.textContent).toContain('CLASSIC CAMPAIGN CONQUERED');

    c = mountWith(debriefFixture({ mode: 'coop', weapons: ['wpn_beam', 'wpn_flame'], builds: [
      { pilot: 0, weaponId: 'wpn_beam', weaponLevel: 3, upgradeMask: 0, overhauls: [], modules: [] },
      { pilot: 1, weaponId: 'wpn_flame', weaponLevel: 3, upgradeMask: 0, overhauls: [], modules: [] },
    ] }));
    expect(c.querySelector('.fs-debrief-head')?.textContent).toContain('2P CO-OP');
    expect(c.querySelectorAll('[data-testid="debrief-build-p1"], [data-testid="debrief-build-p2"]')).toHaveLength(2);
  });

  it('blocks both taps and keyboard confirms for the first 250 ms of Debrief', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const actions = createMockActions();
      const snapshot = createHudFixture({ screen: 'combat', debrief: debriefFixture() });
      const c = mount(createElement(DebriefOverlay, { snapshot, actions }));
      tap('Enter');
      act(() => { vi.advanceTimersByTime(249); });
      click(c, 'debrief-again');
      click(c, 'debrief-flight-deck');
      expect(actions.openTitle).not.toHaveBeenCalled();
      expect(actions.restartSortie).not.toHaveBeenCalled();
      act(() => { vi.advanceTimersByTime(1); });
      tap('Enter');
      expect(actions.openTitle).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('RETURN TO FLIGHT DECK / RETRY route through openTitle / restartSortie; replay + hash tuck into a disclosure', () => {
    const actions = createMockActions();
    const c = mount(createElement(DebriefOverlay, { confirmDebounceMs: 0, snapshot: createHudFixture({ screen: 'combat', debrief: debriefFixture() }), actions }));
    const details = byId(c, 'debrief-hash').closest('details');
    expect(details).not.toBeNull();
    expect(byId(c, 'debrief-hash').textContent).toBe('0xDEADBEEF');
    expect(details?.contains(byId(c, 'debrief-replay'))).toBe(true);
    click(c, 'debrief-replay');
    expect(actions.downloadReplay).toHaveBeenCalledTimes(1);
    click(c, 'debrief-again');
    expect(actions.restartSortie).toHaveBeenCalledTimes(1);
    expect(actions.startSortie).not.toHaveBeenCalled();
    click(c, 'debrief-flight-deck');
    expect(actions.openTitle).toHaveBeenCalledTimes(1);
    // Without a replay the download button is disabled.
    act(() => root!.render(createElement(DebriefOverlay, { snapshot: createHudFixture({ screen: 'combat', debrief: debriefFixture({ hasReplay: false }) }), actions })));
    expect(byId(c, 'debrief-replay').getAttribute('aria-disabled')).toBe('true');
    act(() => details!.querySelector('summary')!.click());
    expect(actions.downloadReplay).toHaveBeenCalledTimes(1);
  });
});

/* ------------------------------------------------------------------ */
/* Flight Deck — sortie-kind gates, zone traversal, Boss Practice      */
/* ------------------------------------------------------------------ */

describe('Flight Deck — sortie kinds, gates and zone traversal', () => {
  it('three-way SORTIE TYPE lives in the mode zone and each kind swaps the submode row', () => {
    const actions = createMockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ profileV4: unlockedProfile() }), actions }));
    const modeBox = c.querySelector('.fs-title-mode')!;
    for (const kind of ['campaign', 'drop_in', 'boss_practice']) {
      const pill = modeBox.querySelector(`[data-testid="sortie-type-${kind}"]`)!;
      expect(pill.getAttribute('data-nav-zone')).toBe('mode');
      expect(pill.classList.contains('is-locked'), kind).toBe(false);
    }
    expect(c.querySelector('[data-testid="sortie-sub-campaign"]')).not.toBeNull();
    click(c, 'sortie-type-drop_in');
    expect(c.querySelector('[data-testid="sortie-sub-drop_in"]')).not.toBeNull();
    expect(c.querySelector('[data-testid="sortie-sub-campaign"]')).toBeNull();
    expect(c.querySelector('[data-testid="campaign-strip"]')?.textContent).toContain('DROP-IN FLIES THE 10-SECTOR CAMPAIGN');
    click(c, 'sortie-type-boss_practice');
    expect(c.querySelector('[data-testid="sortie-sub-boss_practice"]')).not.toBeNull();
    click(c, 'sortie-type-campaign');
    expect(c.querySelector('[data-testid="sortie-sub-campaign"]')).not.toBeNull();
  });

  it('Title blocks launch with an explicit reason when Drop-In or Boss Practice is locked', () => {
    const actions = createMockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture(), actions }));
    click(c, 'sortie-type-drop_in');
    click(c, 'dropin-act-2');
    expect(byId(c, 'sortie-lock-reason').textContent).toContain('ACT II LOCKED');
    expect(byId(c, 'dropin-info').textContent).toContain('FOUNDRY RAIL CORRIDOR · PAR BUILD'); // locked act still previews its stage
    click(c, 'weapon-wpn_spread');
    expect(actions.startSortie).not.toHaveBeenCalled();

    click(c, 'sortie-type-boss_practice');
    expect(byId(c, 'sortie-lock-reason').textContent).toContain('REACH ANY BOSS');
    click(c, 'weapon-wpn_spread');
    expect(actions.startSortie).not.toHaveBeenCalled();
    click(c, 'launch-sortie');
    expect(actions.startSortie).not.toHaveBeenCalled();
  });

  it('remembers Act, boss and phase across deck remounts and drops unavailable choices', () => {
    const actions = createMockActions();
    const deck = (key: number, profileV4 = unlockedProfile()) =>
      createElement(WeaponSelectOverlay, { key, snapshot: createHudFixture({ profileV4 }), actions });
    const c = mount(deck(1));
    click(c, 'sortie-type-drop_in');
    click(c, 'dropin-act-3');
    click(c, 'sortie-type-boss_practice');
    click(c, 'practice-boss');
    click(c, 'practice-phase');
    act(() => root!.render(deck(2)));
    click(c, 'sortie-type-drop_in');
    expect(byId(c, 'dropin-act-3').getAttribute('aria-pressed')).toBe('true');
    click(c, 'sortie-type-boss_practice');
    expect(byId(c, 'practice-boss').querySelector('[data-boss]')?.getAttribute('data-boss')).toBe('boss_s4_twin_leviathan');
    expect(byId(c, 'practice-phase').textContent).toContain('PH 2');
    act(() => root!.render(deck(3, unlockedProfile({ clearedBossIds: [], reachedBossIds: ['boss_s1_colossus'] }))));
    click(c, 'sortie-type-drop_in');
    expect(byId(c, 'dropin-act-1').getAttribute('aria-pressed')).toBe('true');
    click(c, 'sortie-type-boss_practice');
    expect(byId(c, 'practice-boss').textContent).toContain('COLOSSUS');
    expect(byId(c, 'practice-phase').textContent).toContain('PH 1');
  });

  it('Drop-In sub-picker: Act I–III pills with PAR stage names, unlock gates and launch sector', () => {
    const actions = createMockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ profileV4: unlockedProfile() }), actions }));
    click(c, 'sortie-type-drop_in');
    expect(byId(c, 'dropin-act-1').textContent).toContain('ACT I · S1');
    expect(byId(c, 'dropin-act-2').textContent).toContain('ACT II · S3');
    expect(byId(c, 'dropin-act-3').textContent).toContain('ACT III · S5');
    expect(byId(c, 'dropin-act-1').classList.contains('is-locked')).toBe(false);
    expect(byId(c, 'dropin-act-2').classList.contains('is-locked')).toBe(false);
    expect(byId(c, 'dropin-act-3').classList.contains('is-locked')).toBe(false);
    click(c, 'dropin-act-3');
    expect(byId(c, 'dropin-act-3').getAttribute('aria-pressed')).toBe('true');
    expect(byId(c, 'dropin-info').textContent).toContain('FROSTBOUND PERIMETER · PAR BUILD');
    click(c, 'weapon-wpn_flamer');
    expect(actions.startSortie).toHaveBeenLastCalledWith(expect.objectContaining({ runKind: 'drop_in', startSectorId: 'sec_5_frostbound_perimeter', weapons: ['wpn_flamer', null] }));
  });

  const checkpoint: NonNullable<HudSnapshot['runCheckpoint']> = {
    runId: 'two', nextSectorId: 'classic_s3', sectorName: 'AZURE ARCHIPELAGO', sectorIndex: 2,
    campaignMode: 'classic', mode: 'coop', weapons: ['wpn_beam', 'wpn_flamer'], threatRank: 0,
    arcadePure: false, savedAtIso: '2026-12-08T00:00:00.000Z',
  };

  it.each(['discard-checkpoint', 'p1-ready', 'launch-sortie'])('P2 A only readies P2 while %s has focus', async id => {
    pads[0] = createFakePad(0, []);
    const actions = createMockActions();
    const snapshot = createHudFixture({ mode: 'coop', coopInputStatus: VALID_KB_PAD, hasCheckpoint: true, runCheckpoint: checkpoint });
    const c = mount(createElement(WeaponSelectOverlay, { snapshot, actions }));
    act(() => byId(c, id).focus());
    expect(document.activeElement).toBe(byId(c, id));
    const deck = c.querySelector('[aria-activedescendant]')!;
    expect(deck.contains(document.getElementById(deck.getAttribute('aria-activedescendant')!))).toBe(true);
    await frames();
    pads[0] = createFakePad(0, [0]);
    await frames(2);
    expect([...byId(c, 'coop-ready-state').children].map(el => el.getAttribute('data-ready'))).toEqual(['false', 'true']);
    expect(actions.discardCheckpoint).not.toHaveBeenCalled();
    expect(actions.startSortie).not.toHaveBeenCalled();
  });

  it('checks co-op checkpoint input readiness on a solo deck', () => {
    const actions = createMockActions();
    const snapshot = createHudFixture({ mode: 'solo', coopInputStatus: MISSING_P2, runCheckpoint: checkpoint });
    const c = mount(createElement(WeaponSelectOverlay, { snapshot, actions }));
    expect(byId(c, 'checkpoint-row').textContent).toContain('2P CHECKPOINT');
    click(c, 'resume-checkpoint');
    expect(actions.resumeCheckpoint).not.toHaveBeenCalled();
    act(() => root!.render(createElement(WeaponSelectOverlay, { snapshot: { ...snapshot, coopInputStatus: VALID_KB_PAD }, actions })));
    click(c, 'resume-checkpoint');
    expect(actions.resumeCheckpoint).toHaveBeenCalledOnce();
  });

  it('cycles only the two available S4 phases and leaves arrows free for navigation', () => {
    const actions = createMockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ profileV4: unlockedProfile() }), actions }));
    click(c, 'sortie-type-boss_practice');
    click(c, 'practice-phase');
    click(c, 'practice-phase');
    click(c, 'practice-boss');
    const boss = byId(c, 'practice-boss');
    const phase = byId(c, 'practice-phase');
    expect(phase.textContent).toContain('PH 1');
    vi.spyOn(boss, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 60, 20));
    vi.spyOn(phase, 'getBoundingClientRect').mockReturnValue(new DOMRect(180, 100, 60, 20));
    act(() => boss.focus());
    tap('ArrowRight');
    expect(document.activeElement).toBe(phase);
    tap('q');
    expect(phase.textContent).toContain('PH 2');
    tap('Enter');
    expect(phase.textContent).toContain('PH 1');
    tap('ArrowLeft');
    expect(document.activeElement).toBe(boss);
  });

  it('Boss Practice: zero rank gate — every reached boss, all Phases 1/2/3 immediately, ◂▸ steppers and MY LAST BUILD', () => {
    const actions = createMockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ profileV4: unlockedProfile() }), actions }));
    click(c, 'sortie-type-boss_practice');
    expect(q(c, 'sortie-lock-reason')).toBeNull();
    const bossOf = (): string => q(c, 'practice-boss')!.querySelector('[data-boss]')?.getAttribute('data-boss') ?? '';
    // Boss stepper starts on the first reached boss in canonical order and cycles through the roster.
    expect(bossOf()).toBe('boss_s1_colossus');
    expect(q(c, 'practice-boss')!.textContent).toContain('S-1 COLOSSUS');
    expect(q(c, 'practice-boss')!.getAttribute('aria-label')).toContain('Confirm to advance');
    // All phases are immediately available (zero Squadron Rank gate): 1 → 2 → 3 → 1.
    expect(byId(c, 'practice-phase').textContent).toContain('PH 1');
    click(c, 'practice-phase');
    expect(byId(c, 'practice-phase').textContent).toContain('PH 2');
    click(c, 'practice-phase');
    expect(byId(c, 'practice-phase').textContent).toContain('PH 3');
    click(c, 'practice-phase');
    expect(byId(c, 'practice-phase').textContent).toContain('PH 1');
    click(c, 'practice-boss');
    expect(bossOf()).toBe('boss_s4_twin_leviathan');
    // MY LAST BUILD toggles; with no saved snapshot for the plane it says NONE.
    expect(byId(c, 'practice-last-build').getAttribute('aria-checked')).toBe('false');
    click(c, 'practice-last-build');
    expect(byId(c, 'practice-last-build').getAttribute('aria-checked')).toBe('true');
    click(c, 'practice-phase'); // PH 2
    click(c, 'weapon-wpn_beam');
    expect(actions.startSortie).toHaveBeenLastCalledWith({
      weapons: ['wpn_beam', null],
      mode: 'solo',
      campaignMode: 'core',
      runKind: 'boss_practice',
      arcadePure: false,
      threatRank: 0,
      doctrineKits: ['kit_beam_rail', null],
      useLastBuild: true,
      practiceBossId: 'boss_s4_twin_leviathan',
      practicePhase: 2,
    });
  });

  it('Threat sub-picker only appears for Campaign and launches with the chosen rank', () => {
    const actions = createMockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ profileV4: unlockedProfile() }), actions }));
    expect(c.querySelector('[data-testid="sortie-sub-campaign"]')).not.toBeNull();
    for (let rank = 0; rank <= 5; rank++) expect(q(c, `threat-rank-${rank}`), `T${rank}`).not.toBeNull();
    for (let rank = 0; rank <= 5; rank++) expect(byId(c, `threat-rank-${rank}`).getAttribute('aria-disabled'), `T${rank}`).toBeNull();
    click(c, 'threat-rank-4');
    expect(byId(c, 'threat-rank-info').textContent).toContain('SCORCHED SKY');
    expect(byId(c, 'threat-rank-info').textContent).not.toContain('MEDALS REPLACE CRATES');
    click(c, 'threat-rank-5');
    expect(byId(c, 'threat-rank-info').textContent).toContain('ACE OVERDRIVE');
    expect(byId(c, 'threat-rank-info').textContent).toContain('2 MODULE CHOICES');
    expect(byId(c, 'threat-rank-info').textContent).not.toContain('MEDALS REPLACE CRATES');
    expect(byId(c, 'threat-rank-5').getAttribute('aria-pressed')).toBe('true');
    expect(byId(c, 'threat-rank-info').textContent).toContain('THREAT 5');
    click(c, 'sortie-type-drop_in');
    for (let rank = 0; rank <= 5; rank++) expect(q(c, `threat-rank-${rank}`), `T${rank}`).toBeNull();
    click(c, 'sortie-type-campaign');
    click(c, 'weapon-wpn_spread');
    expect(actions.startSortie).toHaveBeenLastCalledWith(expect.objectContaining({ runKind: 'campaign', threatRank: 5 }));
  });

  it('TITLE_ZONES traversal (checkpoint → launch → deck → submode → campaign → mode → top) keeps BODY out of focus and indices hole-free', () => {
    const rect = (x: number, y: number, w = 100, h = 32) => ({ x, y, w, h });
    const RECTS: Record<string, ReturnType<typeof rect>> = {
      'open-options': rect(900, 20),
      'open-controls': rect(1020, 20),
      'mode-toggle': rect(200, 100),
      'sortie-type-campaign': rect(400, 100),
      'sortie-type-drop_in': rect(520, 100),
      'sortie-type-boss_practice': rect(640, 100),
      'campaign-mode-core': rect(200, 140),
      'campaign-mode-classic': rect(380, 140),
      'arcade-pure-toggle': rect(200, 180, 120),
      'threat-rank-0': rect(340, 180, 40),
      'threat-rank-1': rect(390, 180, 40),
      'threat-rank-2': rect(440, 180, 40),
      'threat-rank-3': rect(490, 180, 40),
      'threat-rank-4': rect(540, 180, 40),
      'threat-rank-5': rect(590, 180, 40),
      'plane-card-wpn_seeker': rect(120, 320),
      'plane-card-wpn_beam': rect(340, 320),
      'plane-card-wpn_spread': rect(560, 320),
      'plane-card-wpn_flamer': rect(780, 320),
      'plane-card-wpn_flame': rect(1000, 320),
      'plane-card-wpn_chakram': rect(1160, 320),
      'launch-sortie': rect(640, 440),
      'resume-checkpoint': rect(400, 520),
      'discard-checkpoint': rect(560, 520),
    };
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const key = this.getAttribute('data-testid') ?? '';
      const r = RECTS[key] ?? RECTS[this.closest('[data-testid^="plane-card-"]')?.getAttribute('data-testid') ?? ''] ?? rect(-4000, -4000, 1, 1);
      return { x: r.x, y: r.y, left: r.x, top: r.y, width: r.w, height: r.h, right: r.x + r.w, bottom: r.y + r.h, toJSON: () => r } as DOMRect;
    });
    try {
      let hasCheckpoint = true;
      const actions = createMockActions();
      vi.mocked(actions.discardCheckpoint).mockImplementation(() => {
        hasCheckpoint = false;
      });
      const makeSnap = (): HudSnapshot =>
        createHudFixture({
          profileV4: unlockedProfile({ lastP1Weapon: 'wpn_beam' }),
          hasCheckpoint,
          runCheckpoint: hasCheckpoint
            ? { runId: 'run_cp', nextSectorId: 'sec_2_azure_armada', sectorName: 'Azure Armada', sectorIndex: 1, campaignMode: 'core', mode: 'solo', weapons: ['wpn_beam', null], threatRank: 0, arcadePure: false, savedAtIso: '2026-12-08T00:00:00.000Z' }
            : null,
        });
      const c = mount(createElement(WeaponSelectOverlay, { snapshot: makeSnap(), actions }));
      const activeId = (): string | null => (document.activeElement as HTMLElement | null)?.getAttribute('data-testid') ?? null;
      const zone = (): string | null => document.activeElement?.getAttribute('data-nav-zone') ?? null;
      const navIndices = (): number[] =>
        [...c.querySelectorAll<HTMLElement>('[data-nav-index]')]
          .map((el) => Number(el.getAttribute('data-nav-index')))
          .sort((a, b) => a - b);
      expect(navIndices()).toEqual(Array.from({ length: navIndices().length }, (_, i) => i));
      // Initial focus starts on RESUME when a checkpoint is banked.
      expect(activeId()).toBe('resume-checkpoint');
      expect(zone()).toBe('launch');
      expect(TITLE_ZONES.launch).toEqual({ up: 'deck' });

      // Directional traversal: launch → deck → submode → campaign → mode → top → back down to launch.
      tap('ArrowUp');
      expect(zone()).toBe('deck');
      tap('ArrowUp');
      expect(zone()).toBe('submode');
      tap('ArrowUp');
      expect(zone()).toBe('campaign');
      tap('ArrowUp');
      expect(zone()).toBe('mode');
      tap('ArrowUp');
      expect(zone()).toBe('top');
      tap('ArrowDown');
      expect(zone()).toBe('mode');
      tap('ArrowDown');
      expect(zone()).toBe('campaign');
      tap('ArrowDown');
      expect(zone()).toBe('submode');
      tap('ArrowDown');
      expect(zone()).toBe('deck');
      tap('ArrowDown');
      expect(zone()).toBe('launch');

      // Move to DISCARD and discard via keyboard Enter.
      tap('ArrowRight');
      expect(activeId()).toBe('discard-checkpoint');
      tap('Enter');
      expect(actions.discardCheckpoint).toHaveBeenCalledTimes(1);

      // Re-render with no checkpoint: focus lands back on the launch strip (same zone), never BODY.
      act(() => root!.render(createElement(WeaponSelectOverlay, { snapshot: makeSnap(), actions })));
      expect(document.activeElement?.tagName).not.toBe('BODY');
      expect(activeId()).toBe('launch-sortie');
      expect(navIndices()).toEqual(Array.from({ length: navIndices().length }, (_, i) => i));
      expect(q(c, 'resume-checkpoint')).toBeNull();

      // ArrowUp from the launch strip goes cleanly to the deck (NEVER teleports to open-controls).
      tap('ArrowUp');
      expect(zone()).toBe('deck');
      expect(activeId()).toBe('weapon-wpn_beam');
      tap('ArrowUp');
      expect(zone()).toBe('submode');
      expect(activeId()).not.toBe('open-controls');

      // Classic campaign still resumes with the real stage name.
      hasCheckpoint = true;
      act(() =>
        root!.render(
          createElement(WeaponSelectOverlay, {
            snapshot: createHudFixture({
              campaignMode: 'classic',
              hasCheckpoint: true,
              runCheckpoint: { runId: 'run_c5', nextSectorId: 'classic_s3', sectorName: 'AZURE ARCHIPELAGO', sectorIndex: 2, campaignMode: 'classic', mode: 'coop', weapons: ['wpn_beam', 'wpn_flamer'], threatRank: 0, arcadePure: false, savedAtIso: '2026-12-08T00:00:00.000Z' },
            }),
            actions,
          }),
        ),
      );
      expect(byId(c, 'resume-checkpoint').textContent).toContain('RESUME');
      expect(c.querySelector('[data-testid="checkpoint-row"]')?.textContent).toContain('AZURE ARCHIPELAGO');
      expect(navIndices()).toEqual(Array.from({ length: navIndices().length }, (_, i) => i));
    } finally {
      rectSpy.mockRestore();
    }
  });

  it('plane cards carry distinctive v0.7 code · pillar subtitles and the hard-tradeoff badge for the Wasp', () => {
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture(), actions: createMockActions() }));
    expect(c.querySelector('[data-weapon="wpn_seeker"] .fs-wcard-name')?.textContent).toBe('VOLT WASP');
    expect(c.querySelector('[data-weapon="wpn_seeker"] .fs-wcard-full')?.textContent).toBe('VX-5 · GRAZE / DODGER');
    expect(c.querySelector('[data-weapon="wpn_flame"] .fs-wcard-full')?.textContent).toBe('HG-9 · ARMOR / BRAWLER');
    expect(c.querySelector('[data-weapon="wpn_beam"] .fs-wcard-full')?.textContent).toBe('PL-7 · CAPACITOR / SNIPER');
    expect(c.querySelector('[data-weapon="wpn_chakram"] .fs-wcard-name')?.textContent).toBe('COBALT GLAIVE');
    expect(c.querySelector('[data-weapon="wpn_chakram"] .fs-wcard-full')?.textContent).toBe('KX-6 · TEMPO / CATCHER');
    expect(c.querySelector('[data-weapon="wpn_chakram"]')?.classList.contains('hue-cobalt')).toBe(true);
    expect(c.querySelectorAll('.fs-plane-card')).toHaveLength(WEAPON_PLANE_ORDER.length);
    // Every card shows a live pattern preview + plane portrait.
    expect(c.querySelectorAll('.fs-plane-preview')).toHaveLength(6);
    expect(c.querySelectorAll('.fs-v8-plane-bay[role="img"]')).toHaveLength(6);
    expect(c.querySelector('[data-testid="chassis-rule-wpn_seeker"]')?.textContent).toContain('NO BOMB BAY');
    expect(c.querySelector('[data-testid="chassis-rule-wpn_chakram"]')?.textContent).toContain('KINETIC CATCH');
  });

  it('touch controls guide tells pilots to tap Active when ready (zero "hold Stasis" copy)', () => {
    vi.mocked(useTouchLayout).mockReturnValue(true);
    try {
      const c = mount(createElement(ControlsLegend));
      const guide = c.querySelector('.fs-touch-guide')?.textContent ?? '';
      expect(guide).toContain('Tap your Active when it is ready.');
      expect(guide).not.toMatch(/hold Stasis/i);
    } finally {
      vi.mocked(useTouchLayout).mockReturnValue(false);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Phase 4 overlays, accessibility & online dialogs                    */
/* ------------------------------------------------------------------ */

describe('Phase 4 overlays: Debrief Q2, Attract ARIA, Settings ARIA, CombatOverlays, OnlineLobby & Flight Deck 2P', () => {
  it('Debrief Q2: suppresses STAGE NO-HIT on failed/aborted/timed-out runs and shows TIME UP / TARGET ESCAPED on bossTimedOut', () => {
    const actions = createMockActions();
    // Failed run with sectorNoHit still set -> no-hit badge must NOT appear.
    const fail = mount(
      createElement(DebriefOverlay, {
        snapshot: createHudFixture({
          screen: 'combat',
          debrief: debriefFixture({ outcome: 'game_over', bossDefeated: false, bossFullDismantled: false, sectorNoHit: true }),
        }),
        actions,
      }),
    );
    expect(q(fail, 'debrief-nohit')).toBeNull();
    expect(byId(fail, 'debrief-outcome').textContent).toBe('SORTIE FAILED');

    // Boss timeout -> TIME UP / TARGET ESCAPED (not SQUADRON DOWN), no NO-HIT badge.
    act(() => root!.render(
      createElement(DebriefOverlay, {
        snapshot: createHudFixture({
          screen: 'combat',
          debrief: debriefFixture({ outcome: 'game_over', bossDefeated: false, bossTimedOut: true, bossFullDismantled: false, sectorNoHit: true }),
        }),
        actions,
      }),
    ));
    expect(byId(fail, 'debrief-outcome').textContent).toBe('TIME UP / TARGET ESCAPED');
    expect(fail.textContent).not.toContain('SQUADRON DOWN');
    expect(q(fail, 'debrief-nohit')).toBeNull();

    // Abort with sectorNoHit -> no NO-HIT badge.
    act(() => root!.render(
      createElement(DebriefOverlay, {
        snapshot: createHudFixture({
          screen: 'combat',
          debrief: debriefFixture({ outcome: 'abort', bossDefeated: false, bossFullDismantled: false, sectorNoHit: true }),
        }),
        actions,
      }),
    ));
    expect(q(fail, 'debrief-nohit')).toBeNull();
  });

  it('V8AttractScreen exposes role="dialog" aria-modal="true", focusable PRESS START button, and traps Tab', () => {
    const onDismiss = vi.fn();
    const c = mount(createElement(V8AttractScreen, { onDismiss }));
    const dialog = byId(c, 'v8-attract-screen');
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const startBtn = byId(c, 'v8-attract-press-start');
    expect(startBtn.tagName).toBe('BUTTON');
    expect(document.activeElement).toBe(startBtn);
    tap('Tab');
    expect(document.activeElement).toBe(startBtn);
    act(() => startBtn.click());
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('SettingsPanel appends current value (+ crtWhy) to cycle-row aria-label and has zero nested buttons', () => {
    const actions = createMockActions();
    const base = createHudFixture();
    const snap = createHudFixture({
      profileV4: { ...base.profileV4, settings: { ...base.profileV4.settings, crtMode: 'scanlines', graphicsQuality: 'balanced' } },
    });
    const c = mount(createElement(OptionsOverlay, { snapshot: snap, actions, onClose: vi.fn() }));
    const graphicsRow = byId(c, 'options-graphics');
    expect(graphicsRow.getAttribute('aria-label')).toBe('GRAPHICS: BALANCED');
    const crtRow = byId(c, 'options-crt');
    expect(crtRow.getAttribute('aria-label')).toMatch(/^CRT FILTER: SCANLINES \(OFF BELOW 3× SCALE/);
    // Zero nested <button> elements inside role="button"|"switch"|"slider" rows!
    for (const row of c.querySelectorAll('.fs-setting-row')) {
      expect(row.querySelectorAll('button')).toHaveLength(0);
    }
    // Stepper spans still adjust the value on click.
    const steps = graphicsRow.querySelectorAll<HTMLElement>('.fs-step');
    expect(steps).toHaveLength(2);
    act(() => steps[1]!.click());
    expect(actions.updateSettings).toHaveBeenCalledWith({ graphicsQuality: 'retro' });
  });

  it('CombatOverlays adds focus nav + trap to Online Room paused, keeps sectorLoadError precedence, and delays LOADING STAGE... by 250 ms', () => {
    vi.useFakeTimers();
    try {
      const actions = createMockActions();
      const onlineRoom = {
        code: 'ABCD1234',
        pilot: 0 as const,
        campaign: 'core' as const,
        status: 'playing' as const,
        connected: [true, true] as [boolean, boolean],
        ready: [{ weapon: 'wpn_spread' as const, autofire: true }, { weapon: 'wpn_flamer' as const, autofire: true }] as [
          { weapon: 'wpn_spread'; autofire: boolean },
          { weapon: 'wpn_flamer'; autofire: boolean },
        ],
        held: [true, false] as [boolean, boolean],
        finished: [false, false] as [boolean, boolean],
        rttMs: 20,
        reconnectUntil: null,
        message: '',
      };
      const snap = createHudFixture({ screen: 'combat', paused: true, online: onlineRoom, preparingSector: true });
      const c = mount(createElement(CombatOverlays, { snapshot: snap, actions }));

      // Room paused dialog has focus nav + modal trap.
      const dlg = byId(c, 'room-paused-dialog');
      expect(dlg.getAttribute('role')).toBe('dialog');
      expect(dlg.getAttribute('aria-modal')).toBe('true');
      const btns = dlg.querySelectorAll<HTMLButtonElement>('button[data-nav-index]');
      expect(btns).toHaveLength(2);
      vi.spyOn(btns[0]!, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 200, 32));
      vi.spyOn(btns[1]!, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 148, 200, 32));
      expect(document.activeElement).toBe(btns[0]);
      tap('ArrowDown');
      expect(document.activeElement).toBe(btns[1]);
      tap('Tab');
      expect(document.activeElement).toBe(btns[0]);
      tap('Enter');
      expect(actions.setPaused).toHaveBeenCalledWith(false);

      // Loading chip is delayed by 250 ms.
      expect(q(c, 'preparing-sector-chip')).toBeNull();
      act(() => {
        vi.advanceTimersByTime(PREPARING_SECTOR_DELAY_MS - 1);
      });
      expect(q(c, 'preparing-sector-chip')).toBeNull();
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(byId(c, 'preparing-sector-chip').textContent).toBe('LOADING STAGE...');

      // sectorLoadError takes precedence over Online Room paused AND hides loading chip.
      act(() => root!.render(
        createElement(CombatOverlays, {
          snapshot: {
            ...snap,
            sectorLoadError: {
              kind: 'assets',
              sectorId: 'sec_2_azure_armada',
              message: 'Failed to load',
              failedPacks: ['s2-boss'],
              tileKitFailed: false,
            },
          },
          actions,
        }),
      ));
      expect(q(c, 'room-paused-dialog')).toBeNull();
      expect(q(c, 'preparing-sector-chip')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('OnlineLobby indexes only mounted controls, shifts focus to back when connecting/ready, and exits inputs on Escape/ArrowDown', () => {
    const connect = vi.fn();
    const ready = vi.fn();
    const back = vi.fn();
    const baseSnap = createHudFixture();
    const c = mount(
      createElement(OnlineLobby, {
        snapshot: baseSnap,
        invite: '',
        available: true,
        connect,
        ready,
        back,
      }),
    );
    // Initial view mounts: campaign, create, code, join, back (5 controls, indices 0..4 hole-free).
    const indices = () =>
      [...c.querySelectorAll<HTMLElement>('[data-nav-index]')]
        .map((el) => Number(el.getAttribute('data-nav-index')))
        .sort((a, b) => a - b);
    expect(indices()).toEqual([0, 1, 2, 3, 4]);

    // ArrowDown and Escape exit <input> cleanly.
    const codeInput = c.querySelector<HTMLInputElement>('input')!;
    const joinBtn = c.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    const backBtn = [...c.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Back to Flight Deck')!;
    act(() => codeInput.focus());
    act(() => {
      codeInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    });
    expect(document.activeElement).toBe(joinBtn);
    act(() => codeInput.focus());
    act(() => {
      codeInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    expect(document.activeElement).toBe(backBtn);

    // Connecting state mounts only back (index 0) and shifts focus to it.
    act(() => root!.render(
      createElement(OnlineLobby, {
        snapshot: {
          ...baseSnap,
          online: {
            code: 'ABCD1234',
            pilot: 0,
            campaign: 'core',
            status: 'connecting',
            connected: [false, false],
            ready: [null, null],
            held: [false, false],
            finished: [false, false],
            rttMs: null,
            reconnectUntil: null,
            message: 'Connecting…',
          },
        },
        invite: '',
        available: true,
        connect,
        ready,
        back,
      }),
    ));
    expect(indices()).toEqual([0]);
    expect(document.activeElement?.textContent).toBe('Leave room');

    // Ready-locked lobby shifts focus to Leave room.
    act(() => root!.render(
      createElement(OnlineLobby, {
        snapshot: {
          ...baseSnap,
          online: {
            code: 'ABCD1234',
            pilot: 1,
            campaign: 'core',
            status: 'lobby',
            connected: [true, true],
            ready: [null, { weapon: 'wpn_flamer', autofire: true }],
            held: [false, false],
            finished: [false, false],
            rttMs: 12,
            reconnectUntil: null,
            message: '',
          },
        },
        invite: '',
        available: true,
        connect,
        ready,
        back,
      }),
    ));
    expect(indices()).toEqual([0, 1, 2]);
    expect(document.activeElement?.textContent).toBe('Leave room');
  });

  it('Flight Deck uses horizontal mode <-> campaign links when solo, non-focusable 2P card footer, and P1 [V]/Y onAlt2 in 2P deck', async () => {
    expect(TITLE_ZONES_SOLO.mode?.right).toBe('campaign');
    expect(TITLE_ZONES_SOLO.campaign?.left).toBe('mode');
    expect(TITLE_ZONES.mode?.right).toBeUndefined();

    const actions = createMockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ mode: 'coop', coopInputStatus: VALID_KB_PAD }), actions }));
    // 2P card footer is a non-focusable <span> inside role="option" (zero nested buttons).
    const card = byId(c, 'plane-card-wpn_spread');
    expect(card.getAttribute('role')).toBe('option');
    expect(card.querySelectorAll('button')).toHaveLength(0);
    expect(byId(c, 'weapon-wpn_spread').tagName).toBe('SPAN');

    // Card click locks P1.
    act(() => card.click());
    expect(card.classList.contains('is-p1-locked')).toBe(true);

    // While P1 is inside the 2P deck, pressing V (alt2) toggles back to 1P mode.
    tap('v');
    expect(actions.setCoopMode).toHaveBeenCalledWith(false);
  });

  it('R4-Neon #1: OnlineLobby preserves native ArrowDown on <select> and exits Invite <input> even when targetIdx === focusedIndex', () => {
    const connect = vi.fn();
    const ready = vi.fn();
    const back = vi.fn();
    const baseSnap = createHudFixture();
    const c = mount(
      createElement(OnlineLobby, {
        snapshot: baseSnap,
        invite: '',
        available: true,
        connect,
        ready,
        back,
      }),
    );

    // Campaign <select>: ArrowDown must NOT be prevented or steal focus; Escape exits to back.
    const campaignSelect = c.querySelector<HTMLSelectElement>('select')!;
    const backBtn = [...c.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Back to Flight Deck')!;
    act(() => campaignSelect.focus());
    const downEvt = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    act(() => {
      campaignSelect.dispatchEvent(downEvt);
    });
    expect(downEvt.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(campaignSelect);
    act(() => {
      campaignSelect.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    expect(document.activeElement).toBe(backBtn);

    // Host lobby with Invite link <input> + Aircraft <select>.
    act(() =>
      root!.render(
        createElement(OnlineLobby, {
          snapshot: {
            ...baseSnap,
            online: {
              code: 'ABCD1234',
              pilot: 0,
              campaign: 'core',
              status: 'lobby',
              connected: [true, false],
              ready: [null, null],
              held: [false, false],
              finished: [false, false],
              rttMs: 18,
              reconnectUntil: null,
              message: '',
            },
          },
          invite: '',
          available: true,
          connect,
          ready,
          back,
        }),
      ),
    );

    const inviteInput = c.querySelector<HTMLInputElement>('input[aria-label="Invite link"]')!;
    const copyBtn = [...c.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Copy link')!;
    const leaveBtn = [...c.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Leave room')!;
    const aircraftSelect = c.querySelector<HTMLSelectElement>('select')!;

    // Aircraft <select> also preserves native ArrowDown.
    act(() => aircraftSelect.focus());
    const aircraftDown = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    act(() => {
      aircraftSelect.dispatchEvent(aircraftDown);
    });
    expect(aircraftDown.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(aircraftSelect);

    // Invite <input> ArrowDown exits to Copy link even when nav.focusedIndex is ALREADY copy's index (0).
    act(() => copyBtn.focus());
    expect(copyBtn.getAttribute('data-focused')).toBe('true');
    act(() => inviteInput.focus());
    expect(document.activeElement).toBe(inviteInput);
    act(() => {
      inviteInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    });
    expect(document.activeElement).toBe(copyBtn);

    // Invite <input> Escape exits to Leave room even when nav.focusedIndex is ALREADY back's index.
    act(() => leaveBtn.focus());
    expect(leaveBtn.getAttribute('data-focused')).toBe('true');
    act(() => inviteInput.focus());
    expect(document.activeElement).toBe(inviteInput);
    act(() => {
      inviteInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    expect(document.activeElement).toBe(leaveBtn);
  });

  it('computes distinct AA signals on cabinet surfaces and carries them into every HUD and Refit', () => {
    const style = document.createElement('style');
    const sheets = ['styles/tokens', 'styles/v8chrome', 'styles/v8deck', 'styles/v8combat', 'styles/refitBay', 'styles/touch', 'hud/slim'];
    // Apply the short-screen and coarse pointer rules that jsdom cannot select itself.
    style.textContent = sheets.map(name => readFileSync(resolve(__dirname, '../../src/ui', name + '.css'), 'utf8')).join('\n')
      .replace('@media (pointer: coarse) {', '@media screen {')
      .replaceAll('@media (max-height: 800px) {', '@media screen {');
    const cabinet = document.createElement('div');
    cabinet.className = 'fs-root fs-cabinet';
    cabinet.innerHTML = `
      <span class="fs-badge tone-crimson"></span>
      <div class="fs-pause"><h3 class="fs-section-head"></h3></div>
      <span class="hue-emerald"></span>
      <button class="fs-touch-btn is-bomb"></button>
      <button class="fs-touch-btn is-focus"></button>
      <button class="fs-touch-btn is-boost"></button>
      <span class="fs-touch-tempo"><i></i><i class="is-on"></i></span>
      <span class="fs-plane-cursor is-p1"></span>
      <span class="fs-boss-hp tone-crimson"></span>
      <div class="fs-rb-backdrop"><span class="fs-rb-bay-loss is-gain"></span></div>
      <div class="fs-slim-readouts"><span data-locked="true"></span></div>`;
    document.head.append(style);
    document.body.append(cabinet);
    const luminance = (hex: string) => {
      expect(hex).toMatch(/^#[a-f0-9]{6}$/i);
      return [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
        const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
        return sum + weight * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      }, 0);
    };
    const css = (selector: string) => getComputedStyle(cabinet.querySelector(selector)!);
    const signals = ['danger', 'ok', 'warn', 'p1-c', 'p2-c', 'gain', 'loss', 'boss-hp', 'ink-0', 'ink-1', 'ink-2'];
    try {
      cabinet.dataset.cvd = 'off';
      const off = getComputedStyle(cabinet);
      const normal = Object.fromEntries([...signals, 'surface'].map(name => [name, off.getPropertyValue('--' + name)]));
      expect(normal.danger).toBe('#e2483a');
      expect(normal.surface).toBe('#252c39');
      expect(css('.fs-section-head').marginBottom).toBe('6px');
      for (const mode of ['off', 'deuteranopia', 'protanopia', 'tritanopia', 'high_contrast']) {
        cabinet.dataset.cvd = mode;
        const computed = getComputedStyle(cabinet);
        const token = (name: string) => computed.getPropertyValue('--' + name);
        const rgb = (hex: string) => 'rgb(' + hex.slice(1).match(/../g)!.map(v => parseInt(v, 16)).join(', ') + ')';
        const empty = css('.fs-touch-tempo i');
        const filled = css('.fs-touch-tempo .is-on');
        expect(empty.backgroundColor, mode).toBe(rgb(token('bg-0')));
        expect(empty.borderTopColor, mode).toBe(rgb(token('steel-hi')));
        expect(filled.backgroundColor, mode).toBe(rgb(token('info')));
        expect(filled.borderTopColor, mode).toBe(filled.backgroundColor);
        expect((luminance(token('info')) + 0.05) / (luminance(token('bg-0')) + 0.05), mode).toBeGreaterThanOrEqual(4.5);
        if (mode === 'off') continue;
        expect(css('.hue-emerald').getPropertyValue('--hue')).toBe(token('ok'));
        for (const [button, signal] of [['bomb', 'danger'], ['focus', 'info'], ['boost', 'ok']] as const) {
          const style = css('.fs-touch-btn.is-' + button);
          expect(style.borderTopColor, mode + ' ' + button).toBe(rgb(token(signal)));
          expect(style.getPropertyValue('--touch-accent')).toBe(token(signal));
        }
        expect(token('surface')).not.toBe(normal.surface);
        for (const name of signals) {
          expect(token(name)).not.toBe(normal[name]);
          const ratio = (luminance(token(name)) + 0.05) / (luminance(token('surface-hi')) + 0.05);
          expect(ratio, mode + ' ' + name).toBeGreaterThanOrEqual(4.5);
        }
        expect(token('p1-c')).not.toBe(token('p2-c'));
        expect(css('.fs-boss-hp').getPropertyValue('--tone')).toBe(token('boss-hp'));
        expect(css('.fs-rb-backdrop').getPropertyValue('--rb-loss')).toBe(token('loss'));
        expect(css('.fs-rb-backdrop').getPropertyValue('--rb-p2')).toBe(token('p2-c'));
        expect(css('.fs-badge').color).toBe(rgb(token('danger')));
        expect(css('.fs-plane-cursor').color).toBe(rgb(token('p1-c')));
        expect(css('.fs-rb-bay-loss').color).toBe(rgb(token('gain')));
        expect(css('[data-locked]').borderTopColor).toBe(rgb(token('danger')));
      }
      expect(style.textContent).toContain('.fs-touch-cap.tone-crimson .fs-touch-cap-fill { background: var(--touch-danger,');
    } finally {
      cabinet.remove();
      style.remove();
    }
  });

  it('R4-Neon #2: CVD [data-cvd] --lime/--cobalt overrides outrank .fs-root and cabinet accent classes consume CSS variables', () => {
    const tokensCss = readFileSync(resolve(__dirname, '../../src/ui/styles/tokens.css'), 'utf8');
    const chromeCss = readFileSync(resolve(__dirname, '../../src/ui/styles/v8chrome.css'), 'utf8');

    for (const mode of ['high_contrast', 'deuteranopia', 'protanopia', 'tritanopia'] as const) {
      expect(tokensCss).toContain(`.fs-root[data-cvd='${mode}']`);
    }
    const fsRootBlock = /\.fs-root\s*\{([^}]*)\}/.exec(chromeCss)?.[1] ?? '';
    expect(fsRootBlock).not.toMatch(/--lime\s*:/);
    expect(fsRootBlock).not.toMatch(/--cobalt\s*:/);

    expect(chromeCss).toMatch(/\.hue-lime\s*\{[^}]*--hue:\s*var\(--lime\)/);
    expect(chromeCss).toMatch(/\.hue-cobalt\s*\{[^}]*--hue:\s*var\(--cobalt(?:,\s*#4294ff)?\)/);
    expect(chromeCss).toMatch(/\.tone-cobalt\s*\{[^}]*--tone:\s*var\(--cobalt\);[^}]*color:\s*var\(--cobalt\)/);
  });

  it('R4-Neon #5: RoomPausedDialog cancels on X release only and re-syncs DOM focus when mine flips at the same focusedIndex', () => {
    const actions = createMockActions();
    const makeRoom = (mineHeld: boolean) => ({
      code: 'ABCD1234',
      pilot: 0 as const,
      campaign: 'core' as const,
      status: 'playing' as const,
      connected: [true, true] as [boolean, boolean],
      ready: [{ weapon: 'wpn_spread' as const, autofire: true }, { weapon: 'wpn_flamer' as const, autofire: true }] as [
        { weapon: 'wpn_spread'; autofire: boolean },
        { weapon: 'wpn_flamer'; autofire: boolean },
      ],
      held: [mineHeld, !mineHeld] as [boolean, boolean],
      finished: [false, false] as [boolean, boolean],
      rttMs: 20,
      reconnectUntil: null,
      message: '',
    });

    const c = mount(createElement(CombatOverlays, { snapshot: createHudFixture({ screen: 'combat', paused: true, online: makeRoom(true) }), actions }));
    const resumeBtn = () => [...c.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Resume flight') ?? null;
    const leaveBtn = () => [...c.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Leave room')!;

    expect(document.activeElement).toBe(resumeBtn());

    // X resumes on keyup only (never on keydown, matching PauseOverlay).
    key('keydown', 'x');
    expect(actions.setPaused).not.toHaveBeenCalled();
    key('keyup', 'x');
    expect(actions.setPaused).toHaveBeenCalledExactlyOnceWith(false);

    // Flip mine true -> false while focusedIndex stays 0: Leave room shifts to index 0 and receives DOM focus (not BODY).
    act(() =>
      root!.render(createElement(CombatOverlays, { snapshot: createHudFixture({ screen: 'combat', paused: true, online: makeRoom(false) }), actions })),
    );
    expect(resumeBtn()).toBeNull();
    expect(leaveBtn().getAttribute('data-nav-index')).toBe('0');
    expect(document.activeElement).toBe(leaveBtn());

    // Flip mine false -> true while focusedIndex stays 0: Resume flight mounts at index 0 and takes DOM focus from Leave room.
    act(() =>
      root!.render(createElement(CombatOverlays, { snapshot: createHudFixture({ screen: 'combat', paused: true, online: makeRoom(true) }), actions })),
    );
    expect(resumeBtn()?.getAttribute('data-nav-index')).toBe('0');
    expect(document.activeElement).toBe(resumeBtn());
  });
});

/* ------------------------------------------------------------------ */
/* Focus, hydration and recovery regressions                           */
/* ------------------------------------------------------------------ */

describe('Flight Deck before and after the save loads', () => {
  const savedProfile = (): ProfileSaveV4 => unlockedProfile({ lastP1Weapon: 'wpn_beam', lastP2Weapon: 'wpn_chakram' });
  const SOLO_CHECKPOINT: NonNullable<HudSnapshot['runCheckpoint']> = {
    runId: 'one', nextSectorId: 'classic_s3', sectorName: 'AZURE ARCHIPELAGO', sectorIndex: 2,
    campaignMode: 'classic', mode: 'solo', weapons: ['wpn_beam', null], threatRank: 0,
    arcadePure: false, savedAtIso: '2026-12-08T00:00:00.000Z',
  };
  const deckEl = (snapshot: HudSnapshot, actions: ReturnType<typeof createMockActions>, storageReady: boolean) =>
    createElement(WeaponSelectOverlay, { snapshot, actions, storageReady });

  it('BUG-01: blocks launch until storage is ready, then lands on the saved plane', () => {
    const actions = createMockActions();
    const c = mount(deckEl(createHudFixture(), actions, false));
    expect(byId(c, 'launch-sortie').getAttribute('aria-disabled')).toBe('true');
    expect(byId(c, 'launch-sortie').textContent).toContain('LOADING SAVE');

    act(() => root!.render(deckEl(createHudFixture({ profileV4: savedProfile() }), actions, true)));
    expect(document.activeElement).toBe(byId(c, 'weapon-wpn_beam'));
    click(c, 'launch-sortie');
    expect(actions.startSortie).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ weapons: ['wpn_beam', null] }));
  });

  it('BUG-01: launching early does nothing, and hydration focuses Resume when a checkpoint loads', () => {
    const actions = createMockActions();
    const c = mount(deckEl(createHudFixture(), actions, false));
    click(c, 'launch-sortie');
    tap('Enter');
    expect(actions.startSortie).not.toHaveBeenCalled();
    act(() => root!.render(deckEl(createHudFixture({ profileV4: savedProfile(), hasCheckpoint: true, runCheckpoint: SOLO_CHECKPOINT }), actions, true)));
    expect(document.activeElement).toBe(byId(c, 'resume-checkpoint'));
    click(c, 'launch-sortie');
    expect(actions.startSortie).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ weapons: ['wpn_beam', null] }));
  });

  it('BUG-01: keeps a choice the pilot already made while loading', () => {
    const actions = createMockActions();
    const c = mount(deckEl(createHudFixture(), actions, false));
    click(c, 'weapon-wpn_flamer');
    expect(actions.startSortie).not.toHaveBeenCalled();
    act(() => root!.render(deckEl(createHudFixture({ profileV4: savedProfile() }), actions, true)));
    expect(document.activeElement).toBe(byId(c, 'weapon-wpn_flamer'));
    click(c, 'launch-sortie');
    expect(actions.startSortie).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ weapons: ['wpn_flamer', null] }));
  });

  it('BUG-01: both saved 2P planes survive StrictMode', () => {
    const snapshot = createHudFixture({ mode: 'coop', coopInputStatus: VALID_KB_PAD, profileV4: savedProfile() });
    const c = mount(createElement(StrictMode, null, createElement(WeaponSelectOverlay, { snapshot, actions: createMockActions() })));
    expect(byId(c, 'plane-card-wpn_beam').getAttribute('data-p1-cursor')).toBe('true');
    expect(byId(c, 'plane-card-wpn_chakram').getAttribute('data-p2-cursor')).toBe('true');
  });

  const COOP_CHECKPOINT = { ...SOLO_CHECKPOINT, mode: 'coop' as const, weapons: ['wpn_beam', 'wpn_flamer'] as ['wpn_beam', 'wpn_flamer'] };
  const coopSnapshot = (patch: Partial<HudSnapshot> = {}): HudSnapshot =>
    createHudFixture({ mode: 'coop', coopInputStatus: VALID_KB_PAD, hasCheckpoint: true, runCheckpoint: COOP_CHECKPOINT, ...patch });
  const deckList = (c: HTMLElement): HTMLElement => c.querySelector<HTMLElement>('[role="listbox"]')!;

  it.each([false, true])('hydrates both 2P cursors with checkpoint %s', hasCheckpoint => {
    const actions = createMockActions();
    const c = mount(deckEl(createHudFixture(), actions, false));
    const snapshot = coopSnapshot({ profileV4: savedProfile(), hasCheckpoint, runCheckpoint: hasCheckpoint ? COOP_CHECKPOINT : null });
    act(() => root!.render(deckEl(snapshot, actions, true)));
    expect(byId(c, 'plane-card-wpn_beam').getAttribute('data-p1-cursor')).toBe('true');
    expect(byId(c, 'plane-card-wpn_chakram').getAttribute('data-p2-cursor')).toBe('true');
    expect(document.activeElement).toBe(hasCheckpoint ? byId(c, 'resume-checkpoint') : deckList(c));
  });

  it('still seeds saved aircraft and Resume after switching modes during loading', () => {
    const actions = createMockActions();
    const c = mount(deckEl(createHudFixture(), actions, false));
    click(c, 'mode-toggle');
    act(() => root!.render(deckEl(coopSnapshot({ hasCheckpoint: false, runCheckpoint: null }), actions, false)));
    act(() => root!.render(deckEl(coopSnapshot({ profileV4: savedProfile() }), actions, true)));
    expect(byId(c, 'plane-card-wpn_beam').getAttribute('data-p1-cursor')).toBe('true');
    expect(document.activeElement).toBe(byId(c, 'resume-checkpoint'));
  });

  it('seeds an already loaded 2P deck without navigation cues', () => {
    const actions = createMockActions();
    const snapshot = coopSnapshot({ profileV4: savedProfile(), hasCheckpoint: false, runCheckpoint: null });
    const c = mount(deckEl(snapshot, actions, true));
    expect(byId(c, 'plane-card-wpn_beam').getAttribute('data-p1-cursor')).toBe('true');
    expect(actions.playUiCue).not.toHaveBeenCalledWith('ui_nav');
  });

  it('BUG-27: focus landing on the 2P deck hands P1 over, so Enter readies a plane instead of discarding', async () => {
    const actions = createMockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: coopSnapshot(), actions }));
    act(() => byId(c, 'discard-checkpoint').focus());
    expect(byId(c, 'title-screen').getAttribute('data-p1-in-deck')).toBe('false');
    act(() => deckList(c).focus());
    expect(byId(c, 'title-screen').getAttribute('data-p1-in-deck')).toBe('true');
    tap('Enter');
    await frames(1);
    expect(actions.discardCheckpoint).not.toHaveBeenCalled();
    expect(byId(c, 'p1-ready').textContent).toContain('P1 UNREADY');
    // BUG-88: readying from the deck is audible.
    expect(actions.playUiCue).toHaveBeenLastCalledWith('ui_confirm');
  });

  it('BUG-27: walking into the 2P deck moves native focus onto it', () => {
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: coopSnapshot(), actions: createMockActions() }));
    act(() => byId(c, 'discard-checkpoint').focus());
    tap('ArrowUp');
    expect(byId(c, 'title-screen').getAttribute('data-p1-in-deck')).toBe('true');
    expect(document.activeElement).toBe(deckList(c));
  });

  it('BUG-27: Enter on audio-unlock stays with that button, while a pad confirm still launches', async () => {
    const actions = createMockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ audioUnlocked: false }), actions }));
    act(() => byId(c, 'audio-unlock').focus());
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    act(() => void byId(c, 'audio-unlock').dispatchEvent(enter));
    expect(enter.defaultPrevented).toBe(false);
    expect(actions.startSortie).not.toHaveBeenCalled();
    pads[0] = createFakePad(0, []);
    await frames(1);
    pads[0] = createFakePad(0, [0]);
    await frames(1);
    expect(actions.startSortie).toHaveBeenCalledOnce();
  });

  it('BUG-28: P1 entering the deck neither skips a card nor drops P2 pressing A on the same frame', async () => {
    pads[0] = createFakePad(0, []);
    pads[1] = createFakePad(1, []);
    const snapshot = coopSnapshot({ coopInputStatus: { valid: true, reason: 'ok', p1Source: 'gamepad:0', p2Source: 'gamepad:1' }, profileV4: savedProfile() });
    const c = mount(createElement(WeaponSelectOverlay, { snapshot, actions: createMockActions() }));
    act(() => byId(c, 'discard-checkpoint').focus());
    await frames(2);
    pads[0] = createFakePad(0, [12]);
    pads[1] = createFakePad(1, [0]);
    await frames(1);
    expect(byId(c, 'title-screen').getAttribute('data-p1-in-deck')).toBe('true');
    expect([...byId(c, 'coop-ready-state').children].map((el) => el.getAttribute('data-ready'))).toEqual(['false', 'true']);
    const landed = c.querySelector('[data-p1-cursor="true"]')!.getAttribute('data-weapon');
    await frames(3); // still holding Up
    expect(byId(c, 'title-screen').getAttribute('data-p1-in-deck')).toBe('true');
    expect(c.querySelector('[data-p1-cursor="true"]')!.getAttribute('data-weapon')).toBe(landed);
  });

  it('BUG-30: discarding a 2P checkpoint keeps the cursor in the launch zone', () => {
    const actions = createMockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: coopSnapshot(), actions }));
    act(() => byId(c, 'discard-checkpoint').focus());
    act(() => root!.render(createElement(WeaponSelectOverlay, { snapshot: coopSnapshot({ hasCheckpoint: false, runCheckpoint: null }), actions })));
    expect(document.activeElement).toBe(byId(c, 'p1-ready'));
  });

  it('BUG-88: the Drop-In brief names the Core campaign it launches', () => {
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ campaignMode: 'classic', profileV4: unlockedProfile() }), actions: createMockActions() }));
    expect(byId(c, 'v8-launch-brief').textContent).toContain('CLASSIC 10 STAGES');
    click(c, 'sortie-type-drop_in');
    expect(byId(c, 'v8-launch-brief').textContent).toContain('10 SECTORS');
    expect(byId(c, 'v8-launch-brief').textContent).not.toContain('CLASSIC');
  });
});

describe('failed loads and local faults keep a way out', () => {
  const err = { kind: 'assets' as const, message: 'boom', retrying: false };
  const failed = (patch: Partial<HudSnapshot>, extra: { onLeaveFailedLoad?: () => void; hasSteppedCombat?: boolean } = {}) => {
    const actions = createMockActions();
    const snapshot = createHudFixture({ screen: 'combat', sectorLoadError: err as unknown as NonNullable<HudSnapshot['sectorLoadError']>, ...patch });
    const c = mount(createElement(CombatOverlays, { snapshot, actions, ...extra }));
    return { c, actions };
  };

  it('BUG-02: a resumed run that never stepped leaves through onLeaveFailedLoad, not an abort', () => {
    const onLeaveFailedLoad = vi.fn();
    const { c, actions } = failed({ tick: 9000 }, { onLeaveFailedLoad, hasSteppedCombat: false });
    expect(byId(c, 'sector-load-title').textContent).toContain('RETURN TO FLIGHT DECK');
    click(c, 'sector-load-title');
    expect(onLeaveFailedLoad).toHaveBeenCalledOnce();
    expect(actions.abortToFlightDeck).not.toHaveBeenCalled();
    expect(actions.openTitle).not.toHaveBeenCalled();
  });

  it('BUG-02: labels an abort once combat has run, and keeps the old routing without the new props', () => {
    expect(failed({ tick: 9000 }, { onLeaveFailedLoad: noop, hasSteppedCombat: true }).c.textContent).toContain('ABORT SORTIE');
    act(() => root!.unmount());
    host!.remove();
    const aborted = failed({ tick: 9000 });
    click(aborted.c, 'sector-load-title');
    expect(aborted.actions.abortToFlightDeck).toHaveBeenCalledOnce();
    act(() => root!.unmount());
    host!.remove();
    const fresh = failed({ tick: 0 });
    click(fresh.c, 'sector-load-title');
    expect(fresh.actions.openTitle).toHaveBeenCalledOnce();
  });

  it('BUG-49: a local fault after the wingmate finished shows Resume and Leave', () => {
    const actions = createMockActions();
    const room = (connected: [boolean, boolean]): NonNullable<HudSnapshot['online']> => ({
      code: 'ABCD1234', pilot: 0, campaign: 'core', status: 'playing', connected,
      ready: [{ weapon: 'wpn_spread', autofire: true }, { weapon: 'wpn_flamer', autofire: true }],
      held: [false, false], finished: [false, true], rttMs: 20, reconnectUntil: null, message: '',
    });
    const at = (connected: [boolean, boolean]) =>
      createElement(CombatOverlays, { snapshot: createHudFixture({ screen: 'combat', paused: true, online: room(connected) }), actions });
    const c = mount(at([true, true]));
    const button = (text: string) => [...c.querySelectorAll('button')].find((b) => b.textContent === text)!;
    expect(byId(c, 'room-paused-dialog').textContent).toContain('This device hit an error');
    act(() => button('Resume flight').click());
    expect(actions.setPaused).toHaveBeenCalledExactlyOnceWith(false);
    act(() => button('Leave room').click());
    expect(actions.abortToFlightDeck).toHaveBeenCalledOnce();
    // A reconnect after the wingmate finished resolves by itself and still needs no dialog.
    act(() => root!.render(at([false, true])));
    expect(q(c, 'room-paused-dialog')).toBeNull();
  });
});

describe('modal focus and confirm feedback', () => {
  it('BUG-29: the Refit Bay takes focus, and P1 arrow keys never confirm a P2 card that Tab had focused', () => {
    resetInputModality();
    const { c, onDraftAction } = mountBay(offerOf(overhaulStep(), overhaulStep('wpn_flamer')), [pilotInput('wpn_spread', []), pilotInput('wpn_flamer', [])]);
    expect(document.activeElement).toBe(byId(c, 'refit-bay'));
    const p2Card = byId(c, 'refit-pane-p2').querySelector<HTMLElement>('[data-confirm-focused]')!;
    act(() => p2Card.focus());
    tap('ArrowDown');
    expect(document.activeElement).toBe(byId(c, 'refit-bay'));
    tap('Enter');
    expect(onDraftAction).toHaveBeenCalledExactlyOnceWith(0, 'pick_1');
  });

  it('BUG-30: swapping Pause for its confirm dialog and back never drops focus to the page', () => {
    const c = mount(createElement(PauseOverlay, { snapshot: createHudFixture({ screen: 'combat', paused: true }), actions: createMockActions() }));
    act(() => byId(c, 'pause-restart').focus());
    click(c, 'pause-restart');
    expect(document.activeElement).toBe(byId(c, 'pause-confirm-no'));
    click(c, 'pause-confirm-no');
    expect(document.activeElement).toBe(byId(c, 'pause-restart'));
  });

  it('BUG-88: Pause RESUME confirms audibly, and BUG-70: a blocked one answers Enter with an error', () => {
    const actions = createMockActions();
    const c = mount(createElement(PauseOverlay, { snapshot: createHudFixture({ screen: 'combat', paused: true }), actions }));
    click(c, 'pause-resume');
    expect(actions.playUiCue).toHaveBeenLastCalledWith('ui_confirm');
    expect(actions.setPaused).toHaveBeenCalledExactlyOnceWith(false);
    act(() => root!.unmount());
    host!.remove();

    const locked = createMockActions();
    const deck = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture(), actions: locked }));
    click(deck, 'sortie-type-boss_practice');
    act(() => byId(deck, 'weapon-wpn_spread').focus());
    vi.mocked(locked.playUiCue).mockClear();
    tap('Enter');
    expect(locked.playUiCue).toHaveBeenCalledExactlyOnceWith('ui_error');
    expect(locked.startSortie).not.toHaveBeenCalled();
  });

  it('BUG-88: Attract dismisses once however many inputs arrive', () => {
    const onDismiss = vi.fn();
    const c = mount(createElement(V8AttractScreen, { onDismiss }));
    act(() => {
      byId(c, 'v8-attract-press-start').click();
      byId(c, 'v8-attract-screen').click();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
    });
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('BUG-88: touch autofire is a switch, and Fullscreen renders nothing without a document', () => {
    vi.mocked(useTouchLayout).mockReturnValue(true);
    try {
      const c = mount(createElement(OptionsOverlay, { snapshot: createHudFixture(), actions: createMockActions(), onClose: noop }));
      expect(byId(c, 'options-autofire').getAttribute('role')).toBe('switch');
      expect(byId(c, 'options-autofire').getAttribute('aria-checked')).toBe('true');
    } finally {
      vi.mocked(useTouchLayout).mockReturnValue(false);
    }
    expect(readFileSync(resolve(process.cwd(), 'src/ui/overlays/PauseOverlay.tsx'), 'utf8')).toMatch(/typeof document === 'undefined'/);
    expect(SlimFullscreen).toBeTypeOf('function');
  });

  it('BUG-88: the remote pilot refit pane schedules no polling of its own', () => {
    const raf = vi.fn(() => 1);
    vi.stubGlobal('requestAnimationFrame', raf);
    const offer = offerOf(overhaulStep(), overhaulStep('wpn_flamer'));
    const pilots = [pilotInput('wpn_spread', []), pilotInput('wpn_flamer', [])] as const;
    mount(createElement(DraftPickerOverlay, { offer, pilots, localPilot: 0, onDraftAction: noop, confirmDebounceMs: 0 }));
    expect(raf).toHaveBeenCalledOnce();
  });
});

describe('BUG-70: debrief stamps, online lobby and touch scrolling', () => {
  it('debriefEarnedStamps withholds NO-HIT when the boss timed out', () => {
    const kinds = (bossTimedOut: boolean) =>
      debriefEarnedStamps(debriefFixture({ outcome: 'victory', sectorNoHit: true, bossTimedOut })).map((st) => st.kind);
    expect(kinds(false)).toContain('no_hit');
    expect(kinds(true)).not.toContain('no_hit');
  });

  it('requires explicit confirmation to leave a connected room, including gamepad B', async () => {
    const back = vi.fn();
    const online: NonNullable<HudSnapshot['online']> = {
      code: 'AAAA1111', pilot: 1, campaign: 'core', status: 'lobby', connected: [true, true], ready: [null, null],
      held: [false, false], finished: [false, false], rttMs: 12, reconnectUntil: null, message: '',
    };
    pads[0] = createFakePad(0, []);
    const c = mount(createElement(OnlineLobby, {
      snapshot: createHudFixture({ online }), invite: '', available: true, connect: noop, ready: noop, back,
    }));
    await frames();
    tap('Escape');
    expect(document.activeElement?.textContent).toBe('Stay in room');
    tap('x');
    expect(c.querySelector('[role="alertdialog"]')).toBeNull();
    pads[0] = createFakePad(0, [1]);
    await frames(2);
    expect(document.activeElement?.textContent).toBe('Stay in room');
    tap('Enter');
    tap('x');
    expect(back).not.toHaveBeenCalled();
    act(() => c.querySelector<HTMLButtonElement>('[role="alertdialog"] button:last-child')!.click());
    expect(back).toHaveBeenCalledOnce();
  });

  it('traps Tab in the leave dialog and restores Back when the wingmate disconnects', () => {
    const back = vi.fn();
    const lobby = (connected: boolean) => createElement(OnlineLobby, {
      snapshot: createHudFixture({ online: {
        code: 'AAAA1111', pilot: 1, campaign: 'core', status: 'lobby', connected: [connected, true], ready: [null, null],
        held: [false, false], finished: [false, false], rttMs: 12, reconnectUntil: null, message: '',
      } }),
      invite: '', available: true, connect: noop, ready: noop, back,
    });
    const c = mount(lobby(true));
    tap('Escape');
    const dialog = c.querySelector('[role="alertdialog"]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const [stay, leave] = dialog.querySelectorAll('button');
    expect(document.activeElement).toBe(stay);
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true })); });
    expect(document.activeElement).toBe(leave);
    tap('Tab');
    expect(document.activeElement).toBe(stay);
    act(() => root!.render(lobby(false)));
    expect(c.querySelector('[role="alertdialog"]')).toBeNull();
    expect(document.activeElement).toBe(c.querySelector('article > button:last-child'));
    expect(document.activeElement?.textContent).toBe('Leave room');
    expect(back).not.toHaveBeenCalled();
  });

  it('a new room code clears a pending Ready, and no button submits by accident', () => {
    const ready = vi.fn();
    const room = (code: string): NonNullable<HudSnapshot['online']> => ({
      code, pilot: 0, campaign: 'core', status: 'lobby', connected: [true, true], ready: [null, null],
      held: [false, false], finished: [false, false], rttMs: 20, reconnectUntil: null, message: '',
    });
    const at = (code: string) =>
      createElement(OnlineLobby, { snapshot: createHudFixture({ online: room(code) }), invite: '', available: true, connect: noop, ready, back: noop });
    const c = mount(at('AAAA1111'));
    const readyBtn = () => c.querySelector<HTMLButtonElement>('.fs-btn-cta')!;
    act(() => readyBtn().click());
    act(() => readyBtn().click());
    expect(ready).toHaveBeenCalledOnce();
    expect(readyBtn().disabled).toBe(true);
    act(() => root!.render(at('BBBB2222')));
    expect(readyBtn().disabled).toBe(false);
    expect([...c.querySelectorAll('button')].every((b) => b.type === 'button')).toBe(true);
  });

  it('builds invite links on opaque origins', () => {
    expect(roomInviteUrl('AB12CD34', 'file:///games/fire/index.html?room=OLD#x')).toBe('file:///games/fire/index.html?room=AB12CD34');
    expect(roomInviteUrl('AB12CD34', 'https://play.example/fire/?touch=relative')).toBe('https://play.example/fire/?room=AB12CD34');
  });

  it('a finger scrolling settings or the debrief neither moves the cursor nor claims pointer modality', () => {
    const move = (el: Element, pointerType: string, x: number): void =>
      act(() => void el.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType, clientX: x, clientY: x })));
    const swipe = (el: Element, pointerType: string): void => [0, 40, 80].forEach((x) => move(el, pointerType, x));

    resetInputModality();
    const c = mount(createElement(OptionsOverlay, { snapshot: createHudFixture(), actions: createMockActions(), onClose: noop }));
    const row = c.querySelectorAll<HTMLElement>('.fs-setting-row')[2]!;
    swipe(row, 'touch');
    expect(getModality()).toBe('keyboard');
    act(() => dispatchModality({ type: 'pointerDown', x: 0, y: 0 }));
    swipe(row, 'touch');
    expect(row.dataset.focused).toBe('false');
    swipe(row, 'mouse');
    expect(row.dataset.focused).toBe('true');
    act(() => root!.unmount());
    host!.remove();

    const d = mount(createElement(DebriefOverlay, { snapshot: createHudFixture({ screen: 'combat', debrief: debriefFixture() }), actions: createMockActions() }));
    const summary = d.querySelector<HTMLElement>('summary')!;
    swipe(summary, 'touch');
    expect(summary.dataset.focused).toBe('false');
    resetInputModality();
  });

  it('settings follow the playfield element and fit coarse pointers like the cabinet does', () => {
    const observed: Element[] = [];
    vi.stubGlobal('ResizeObserver', class {
      constructor(private readonly cb: () => void) { fire = () => this.cb(); }
      observe(el: Element): void { observed.push(el); }
      disconnect(): void { observed.length = 0; }
    });
    let fire = noop;
    const mountEl = document.createElement('div');
    mountEl.dataset.testid = 'playfield-mount';
    document.body.appendChild(mountEl);
    let width = 270;
    mountEl.getBoundingClientRect = () => ({ width, height: (width * 4) / 3 }) as DOMRect;
    try {
      const profileV4 = createHudFixture().profileV4;
      const crt = { ...profileV4, settings: { ...profileV4.settings, crtMode: 'scanlines' as const } };
      const c = mount(createElement(OptionsOverlay, { snapshot: createHudFixture({ profileV4: crt }), actions: createMockActions(), onClose: noop }));
      expect(observed).toEqual([mountEl]);
      expect(q(c, 'options-crt-why')?.textContent).toContain('NOW 1×');
      width = 1080;
      act(() => fire());
      expect(q(c, 'options-crt-why')).toBeNull();
    } finally {
      mountEl.remove();
    }
  });
});
