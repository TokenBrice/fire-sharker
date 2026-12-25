// @vitest-environment jsdom
// Fire Sharker v0.7 — overlay regressions: Refit Bay held-button edge guard + 2P source ownership +
// benched / blocked dispatch, the 2-column Pause command modal, the pure-arcade Debrief "Sortie
// Report" and the Flight Deck's sortie-kind gates / zone traversal / Boss Practice stepper.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoopInputBannerState, DebriefSummarySnapshot, GameActions, HudSnapshot, PilotHudSnapshot } from '@app/hudStore';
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
import { formatMultiplier, isPilotBenched, refitBenchedLabel } from '@ui/format';
import { KEYBOARD_PRIMARY, KEYBOARD_SECONDARY, gamepadSource, heldGamepadNavButtons } from '@ui/nav/useFocusNav';
import { coopNavBindings } from '@ui/nav/coopNav';
import { CombatOverlays, PREPARING_SECTOR_DELAY_MS } from '@ui/overlays/CombatOverlays';
import { CoopInputWarning, coopWarningText, isCoopInputBlocked } from '@ui/overlays/CoopInputWarning';
import { DebriefOverlay } from '@ui/overlays/DebriefOverlay';
import { DraftPickerOverlay } from '@ui/overlays/DraftPickerOverlay';
import { OnlineLobby } from '@ui/overlays/OnlineLobby';
import { ControlsLegend, OptionsOverlay } from '@ui/overlays/OptionsOverlay';
import { V8AttractScreen } from '@ui/overlays/V8TitleStage';
import { PauseOverlay } from '@ui/overlays/PauseOverlay';
import { TITLE_ZONES, TITLE_ZONES_SOLO, WeaponSelectOverlay } from '@ui/overlays/WeaponSelectOverlay';
import { previewPilotStats, type RefitPilotInput } from '@ui/overlays/refitModel';
import { useTouchLayout } from '@ui/useTouchLayout';
import { createHudFixture } from './hudFixture';

vi.mock('@ui/useTouchLayout', () => ({ useTouchLayout: vi.fn(() => false), prefersTouchLayout: vi.fn(() => false) }));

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
    weapons: ['wpn_spread', null],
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
    sectorClearTicks: [{ sectorId: 'sec_1_emerald_foothills', ticks: 3_600 }],
    bestSectorTicks: 3_600,
    campaignTicks: null,
    bestCampaignTicks: null,
    threatBadgesLit: 0,
    newThreatBadge: false,
    rewardsBanked: true,
    ...patch,
  };
}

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
let rafQueue: FrameRequestCallback[] = [];
const pads: (Gamepad | null)[] = [null, null, null, null];

function fakePad(index: number, pressedButtons: readonly number[]): Gamepad {
  const buttons = Array.from({ length: 16 }, (_, b) => ({ pressed: pressedButtons.includes(b), touched: false, value: pressedButtons.includes(b) ? 1 : 0 }));
  return { index, id: `pad${index}`, connected: true, buttons, axes: [0, 0, 0, 0], mapping: 'standard', timestamp: 0 } as unknown as Gamepad;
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
    pads[0] = fakePad(0, [0]); // (re)connects while held
    await frames(3);
    expect(onDraftAction).not.toHaveBeenCalled();
    expect(c.textContent).toContain('REFIT');
  });

  it('dismisses Attract on Linux Xbox Start and ignores raw L3', async () => {
    const onDismiss = vi.fn();
    const raw = (b: number): Gamepad => {
      const pad = fakePad(0, [b]);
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

  it('heldGamepadNavButtons reports only nav buttons currently held', () => {
    expect([...heldGamepadNavButtons(0)]).toEqual([]);
    pads[0] = fakePad(0, [0, 3, 5]);
    expect([...heldGamepadNavButtons(0)].sort()).toEqual([0, 5]);
  });

  it('holding A (Fire) when the bay opens never auto-picks card 0; release + press does (P2 only)', async () => {
    pads[0] = fakePad(0, [0]); // P2 is holding Fire through the bay opening
    const { onDraftAction } = mountBay(offerOf(overhaulStep(), overhaulStep()), [pilotInput('wpn_spread', []), pilotInput('wpn_flamer', [])], { p1Source: 'keyboard', p2Source: 'gamepad:0' });
    await frames(4);
    expect(onDraftAction).not.toHaveBeenCalled();

    pads[0] = fakePad(0, []); // release
    await frames(1);
    pads[0] = fakePad(0, [0]); // fresh press
    await frames(2);
    expect(onDraftAction).toHaveBeenCalledTimes(1);
    expect(onDraftAction).toHaveBeenCalledWith(1, 'pick_0');
  });

  it('solo bay (useFocusNav) also ignores a button held at mount', async () => {
    pads[0] = fakePad(0, [0]);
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
    pads[0] = fakePad(0, []); // P2's pad connected, idle
    const { onDraftAction } = mountBay(offerOf(overhaulStep(), overhaulStep()), [pilotInput('wpn_spread', []), pilotInput('wpn_flamer', [])], { p1Source: 'keyboard', p2Source: 'gamepad:0' });
    await frames(1);
    pads[0] = fakePad(0, [0]);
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
  it('format: DownedBeacon / SittingOut / Eliminated labels', () => {
    expect(isPilotBenched('DownedBeacon')).toBe(true);
    expect(isPilotBenched('SittingOut')).toBe(true);
    expect(isPilotBenched('Eliminated')).toBe(true);
    expect(isPilotBenched('Alive')).toBe(false);
    expect(isPilotBenched('PendingDeathbomb')).toBe(false);
    expect(refitBenchedLabel('DownedBeacon')).toBe('AUTO-CONFIRMED (DOWNED)');
    expect(refitBenchedLabel('SittingOut')).toBe('AUTO-CONFIRMED (SITTING OUT)');
    expect(refitBenchedLabel('Eliminated')).toBe('ELIMINATED');
    expect(refitBenchedLabel('Alive')).toBeNull();
  });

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
    pads[0] = fakePad(0, [0]);
    pads[0] = fakePad(0, []);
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
    const actions = mockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ mode: 'coop', coopInputStatus: MISSING_P2 }), actions }));
    expect(q(c, 'coop-warning')).not.toBeNull();
    expect(byId(c, 'launch-sortie').getAttribute('aria-disabled')).toBe('true');
    expect(byId(c, 'launch-sortie').textContent).toContain('NEED 2P INPUT');
    click(c, 'launch-sortie');
    expect(actions.startSortie).not.toHaveBeenCalled();
  });

  it('title: valid 2P (keyboard + gamepad) shows the READY strip and never the warning', () => {
    const actions = mockActions();
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture({ mode: 'coop', coopInputStatus: VALID_KB_PAD }), actions }));
    expect(c.querySelector('[data-testid="coop-warning"]')).toBeNull();
    expect(q(c, 'p1-ready')).not.toBeNull();
    expect(q(c, 'swap-coop-inputs')).not.toBeNull();
    expect(byId(c, 'launch-sortie').textContent).toContain('WAITING');
  });

  it('pause: mid-combat 2P disconnect shows the warning and locks RESUME (RESTART / ABORT still work)', () => {
    const actions = mockActions();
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
    const actions = mockActions();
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
  const settings = { ...base.settings, masterVolume: 0.5, muted: false };
  return createHudFixture({ screen: 'combat', paused: true, profileV4: { ...base.profileV4, settings }, ...patch });
}

describe('Pause (2-column command modal)', () => {
  it('does not resume when Enter activates the slim fullscreen toggle', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-aspect-ratio'), addEventListener: noop, removeEventListener: noop }));
    Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true });
    try {
      const actions = mockActions();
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
    const actions = mockActions();
    const c = mount(createElement(PauseOverlay, { snapshot: pausedSnapshot({ campaignMode: 'classic' }), actions }));
    expect(byId(c, 'abort-note').textContent).toContain('STAGE CHECKPOINT');
    act(() => root!.render(createElement(PauseOverlay, { snapshot: pausedSnapshot({ runKind: 'boss_practice' }), actions })));
    expect(byId(c, 'abort-note').textContent).toContain('PRACTICE ENDS');
    expect(byId(c, 'abort-note').textContent).not.toContain('BANKED');
  });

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

  it('shows the live run summary (plane · LV, Overhaul pills, System Modules, counts) and the audioAlerts toggle', () => {
    const actions = mockActions();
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
    const c = mount(createElement(PauseOverlay, { snapshot: pausedSnapshot({ sortieMultiplierBps: 14_500 }), actions: mockActions() }));
    const labels = [...c.querySelectorAll('.fs-readout-label')].map((e) => e.textContent);
    expect(labels).toContain('MULT');
    expect(labels).not.toContain('MULTIPLIER');
    expect(q(c, 'pause-summary')?.textContent).toContain(formatMultiplier(14_500));
  });

  it('reducedFlash / CVD attributes on the cabinet root follow profileV4.settings', () => {
    const base = createHudFixture({ screen: 'combat' });
    const snap = createHudFixture({
      ...base,
      profileV4: { ...base.profileV4, settings: { ...base.settings, reducedFlash: true, colorBlindMode: 'deuteranopia' } },
    });
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: snap, actions: mockActions() }));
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
    const actions = mockActions();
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
        actions: mockActions(),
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
      return mount(createElement(DebriefOverlay, { snapshot: createHudFixture({ screen: 'combat', debrief: d }), actions: mockActions() }));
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

  it('RETURN TO FLIGHT DECK / RETRY route through openTitle / restartSortie; replay + hash tuck into a disclosure', () => {
    const actions = mockActions();
    const c = mount(createElement(DebriefOverlay, { snapshot: createHudFixture({ screen: 'combat', debrief: debriefFixture() }), actions }));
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
    const actions = mockActions();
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
    const actions = mockActions();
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

  it('Drop-In sub-picker: Act I–III pills with PAR stage names, unlock gates and launch sector', () => {
    const actions = mockActions();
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
    pads[0] = fakePad(0, []);
    const actions = mockActions();
    const snapshot = createHudFixture({ mode: 'coop', coopInputStatus: VALID_KB_PAD, hasCheckpoint: true, runCheckpoint: checkpoint });
    const c = mount(createElement(WeaponSelectOverlay, { snapshot, actions }));
    act(() => byId(c, id).focus());
    expect(document.activeElement).toBe(byId(c, id));
    const deck = c.querySelector('[aria-activedescendant]')!;
    expect(deck.contains(document.getElementById(deck.getAttribute('aria-activedescendant')!))).toBe(true);
    await frames();
    pads[0] = fakePad(0, [0]);
    await frames(2);
    expect([...byId(c, 'coop-ready-state').children].map(el => el.getAttribute('data-ready'))).toEqual(['false', 'true']);
    expect(actions.discardCheckpoint).not.toHaveBeenCalled();
    expect(actions.startSortie).not.toHaveBeenCalled();
  });

  it('checks co-op checkpoint input readiness on a solo deck', () => {
    const actions = mockActions();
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
    const actions = mockActions();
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
    const actions = mockActions();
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
    const actions = mockActions();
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
      const actions = mockActions();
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
    const c = mount(createElement(WeaponSelectOverlay, { snapshot: createHudFixture(), actions: mockActions() }));
    expect(c.querySelector('[data-weapon="wpn_seeker"] .fs-wcard-name')?.textContent).toBe('VOLT WASP');
    expect(c.querySelector('[data-weapon="wpn_seeker"] .fs-wcard-full')?.textContent).toBe('VX-5 · GRAZE / DODGER');
    expect(c.querySelector('[data-weapon="wpn_flame"] .fs-wcard-full')?.textContent).toBe('HG-9 · ARMOR / BRAWLER');
    expect(c.querySelector('[data-weapon="wpn_beam"] .fs-wcard-full')?.textContent).toBe('PL-7 · CAPACITOR / SNIPER');
    expect(c.querySelector('[data-weapon="wpn_chakram"] .fs-wcard-name')?.textContent).toBe('COBALT GLAIVE');
    expect(c.querySelector('[data-weapon="wpn_chakram"] .fs-wcard-full')?.textContent).toBe('KX-6 · TEMPO / CATCHER');
    expect(c.querySelector('[data-weapon="wpn_chakram"]')?.classList.contains('hue-cobalt')).toBe(true);
    expect(c.querySelectorAll('.fs-plane-card')).toHaveLength(WEAPON_PLANE_ORDER.length);
    // Every card shows a live pattern preview + socket-less schematic.
    expect(c.querySelectorAll('.fs-plane-preview')).toHaveLength(6);
    expect(c.querySelectorAll('.fs-plane-schematic')).toHaveLength(6);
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
    const actions = mockActions();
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
    const actions = mockActions();
    const base = createHudFixture();
    const snap = createHudFixture({
      profileV4: { ...base.profileV4, settings: { ...base.settings, crtMode: 'scanlines', graphicsQuality: 'balanced' } },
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
      const actions = mockActions();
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

    const actions = mockActions();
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

  it('R4-Neon #2: CVD [data-cvd] --lime/--cobalt overrides outrank .fs-root and v8cabinet accent classes consume CSS variables', () => {
    const tokensCss = readFileSync(resolve(__dirname, '../../src/ui/styles/tokens.css'), 'utf8');
    const arcadeCss = readFileSync(resolve(__dirname, '../../src/ui/styles/arcade.css'), 'utf8');
    const v8Css = readFileSync(resolve(__dirname, '../../src/ui/styles/v8cabinet.css'), 'utf8');

    for (const mode of ['high_contrast', 'deuteranopia', 'protanopia', 'tritanopia'] as const) {
      expect(tokensCss).toContain(`.fs-root[data-cvd='${mode}']`);
    }
    const fsRootBlock = /\.fs-root\s*\{([^}]*)\}/.exec(arcadeCss)?.[1] ?? '';
    expect(fsRootBlock).not.toMatch(/--lime\s*:/);
    expect(fsRootBlock).not.toMatch(/--cobalt\s*:/);

    expect(v8Css).toMatch(/\.fs-v8ui \.hue-lime\s*\{[^}]*--hue:\s*var\(--lime\)/);
    expect(v8Css).toMatch(/\.fs-v8ui \.hue-cobalt\s*\{[^}]*--hue:\s*var\(--cobalt(?:,\s*#4294ff)?\)/);
    expect(v8Css).toMatch(/\.fs-v8ui \.tone-cobalt\s*\{[^}]*--tone:\s*var\(--cobalt\);[^}]*color:\s*var\(--cobalt\)/);
  });

  it('R4-Neon #5: RoomPausedDialog cancels on X release only and re-syncs DOM focus when mine flips at the same focusedIndex', () => {
    const actions = mockActions();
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
