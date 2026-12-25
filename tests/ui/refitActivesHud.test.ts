// @vitest-environment jsdom
/**
 * Refit v2 W2 HUD: the ACTIVE row names any fitted Active (Stasis shows its gauge instead of a cooldown), Split Charges
 * shows half-charge pips, and the touch ACTIVE button follows the fitted Active and reports a held press.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fittedActiveCooldownTicks, type GameActions, type PilotHudSnapshot } from '@app/hudStore';
import { INPUT_BIT, SYS_FLAG } from '@sim/constants';
import { CombatFrame, showActiveRow } from '@ui/hud/CombatFrame';
import { TouchControls } from '@ui/hud/TouchControls';
import { fittedActiveModule, formatBombStock } from '@ui/hud/activeModule';
import { REFIT_MODULE_MINI_ICONS } from '@ui/overlays/refitIcons';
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

function q(c: HTMLElement, id: string): HTMLElement | null {
  return c.querySelector(`[data-testid="${id}"]`);
}

function frameWith(patch: Partial<PilotHudSnapshot>): HTMLDivElement {
  const base = createHudFixture({ screen: 'combat', arcadePure: true });
  const pilot: PilotHudSnapshot = { ...base.pilots[0], ...patch };
  return mount(
    createElement(CombatFrame, { snapshot: { ...base, pilots: [pilot, base.pilots[1]] }, actions: mockActions(), canvasMountRef: { current: null } }),
  );
}

describe('Refit v2 W2 HUD helpers', () => {
  it('names the fitted Active and formats a half-charge stock', () => {
    expect(fittedActiveModule([])).toBeNull();
    expect(fittedActiveModule(['sys_focus_tractor', 'sys_active_echo'])).toMatchObject({ label: 'PHANTOM ECHO', hold: false, gauge: false });
    expect(fittedActiveModule(['sys_active_stasis'])).toMatchObject({ label: 'STASIS', button: 'Stasis', hold: false, gauge: true });
    expect(fittedActiveModule(['sys_active_hijack'])).toMatchObject({ label: 'HIJACK', hold: false, gauge: false });
    expect(showActiveRow({ modules: ['sys_active_hijack'], activeCooldownTicks: 0 })).toBe(true);
    expect([0, 1, 2, 3, 4].map((bombs) => formatBombStock({ bombs, halfCharges: true }))).toEqual(['0', '½', '1', '1½', '2']);
    expect(formatBombStock({ bombs: 3, halfCharges: false })).toBe('3');
  });
});

describe('Refit v2 W2 combat HUD', () => {
  it.each(['sys_active_afterburner', 'sys_active_echo', 'sys_active_hijack', 'sys_active_stasis'] as const)(
    'uses the Refit mini icon for %s on the wing and touch button',
    id => {
      const pilot = { ...createHudFixture().pilots[0], modules: [id] };
      const c = frameWith(pilot);
      const checkIcon = (element: Element) => {
        const icon = element.querySelector('img');
        expect(icon?.src).toBe(REFIT_MODULE_MINI_ICONS[id]);
        expect(icon?.alt).toBe('');
      };
      checkIcon(q(c, 'hud-active-p1')!);
      act(() => root!.render(createElement(TouchControls, { pilot, setMask: noop })));
      checkIcon(c.querySelector('button.is-boost')!);
    },
  );

  it('Echo / Hijack rows show their cooldown; the Stasis row shows its gauge', () => {
    const echo = frameWith({ modules: ['sys_active_echo'], activeCooldownTicks: 480 });
    expect(q(echo, 'hud-active-p1')?.textContent).toContain('PHANTOM ECHO');
    expect(q(echo, 'hud-active-p1')?.textContent).toContain('8');
    act(() => root!.unmount());
    root = null;
    const stasis = frameWith({ modules: ['sys_active_stasis'], stasisPercent: 40, stasisActive: true });
    expect(q(stasis, 'hud-active-p1')?.textContent).toContain('STASIS');
    expect(q(stasis, 'hud-stasis-p1')).not.toBeNull();
  });

  it('Split Charges shows two pips per bomb slot', () => {
    const c = frameWith({ maxBombs: 2, bombs: 3, halfCharges: true });
    const pips = q(c, 'hud-bombs-p1')!;
    expect(pips.querySelectorAll('i')).toHaveLength(4);
    expect(pips.querySelectorAll('i.on')).toHaveLength(3);
  });
});

describe('Refit v2 W2 touch ACTIVE button', () => {
  it('renders Stasis as a tap-once button (RDY / ON / % without HOLD/LIFT) and publishes ACTIVE when ready', () => {
    const base = createHudFixture({ screen: 'combat' }).pilots[0];
    const setMask = vi.fn<(mask: number | null) => void>();
    const readyPilot: PilotHudSnapshot = { ...base, modules: ['sys_active_stasis'], stasisPercent: 100, stasisActive: false, maxBombs: 2, bombs: 3, halfCharges: true };
    const c = mount(createElement(TouchControls, { pilot: readyPilot, setMask }));
    const btn = c.querySelector<HTMLButtonElement>('button[aria-label="Stasis"]');
    expect(btn).not.toBeNull();
    expect(btn!.textContent).toContain('RDY');
    expect(btn!.textContent).not.toContain('HOLD');
    expect(btn!.textContent).not.toContain('LIFT');
    expect(btn!.getAttribute('aria-pressed')).toBeNull();
    expect(btn!.getAttribute('aria-description')).toBe('100% charge. Ready. Tap to use.');
    const bombBtn = c.querySelector<HTMLButtonElement>('button[aria-label="Bomb"]')!;
    expect(bombBtn.textContent).toContain('×1½');
    expect(bombBtn.getAttribute('aria-description')).toBe('1½ of 2 bombs remaining. Tap to detonate.');
    act(() => {
      btn!.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    });
    expect((setMask.mock.lastCall?.[0] ?? 0) & INPUT_BIT.ACTIVE).toBe(INPUT_BIT.ACTIVE);
    act(() => {
      btn!.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true }));
    });
    expect((setMask.mock.lastCall?.[0] ?? 0) & INPUT_BIT.ACTIVE).toBe(0);

    // Active state shows live remaining seconds, data-active="true", blocks redundant taps, and uses Field active description.
    act(() => {
      root!.render(createElement(TouchControls, { pilot: { ...readyPilot, stasisPercent: 60, stasisActive: true }, setMask }));
    });
    expect(btn!.textContent).toContain('1.8s');
    expect(btn!.getAttribute('data-active')).toBe('true');
    expect(btn!.getAttribute('data-cooldown')).toBeNull();
    expect(btn!.getAttribute('aria-disabled')).toBe('true');
    expect(btn!.getAttribute('aria-description')).toBe('60% charge. Field active.');
    setMask.mockClear();
    act(() => {
      btn!.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    });
    expect(setMask).not.toHaveBeenCalled();

    // Recharging state shows percent sublabel and cooldown state.
    act(() => {
      root!.render(createElement(TouchControls, { pilot: { ...readyPilot, stasisPercent: 75, stasisActive: false }, setMask }));
    });
    expect(btn!.textContent).toContain('75%');
    expect(btn!.getAttribute('data-active')).toBeNull();
    expect(btn!.getAttribute('data-cooldown')).toBe('true');
    expect(btn!.getAttribute('aria-disabled')).toBe('true');
    expect(btn!.getAttribute('aria-description')).toBe('75% charge. Recharging.');
  });
});

describe('Refit v2 W5 — fitted Active cooldown', () => {
  it('shows only the fitted Active’s timer, never one left over from a swapped-out Active', () => {
    const timers = { activeCooldownTicks: 30, echoCooldownTicks: 420, hijackCooldownTicks: 200 };
    expect(fittedActiveCooldownTicks(SYS_FLAG.AFTERBURNER_DASH, timers)).toBe(30);
    expect(fittedActiveCooldownTicks(SYS_FLAG.PHANTOM_ECHO, timers)).toBe(420);
    expect(fittedActiveCooldownTicks(SYS_FLAG.HIJACK_TETHER, timers)).toBe(200);
    expect(fittedActiveCooldownTicks(SYS_FLAG.STASIS_FIELD, timers)).toBe(0);
    expect(fittedActiveCooldownTicks(0, timers)).toBe(0);
  });
});
