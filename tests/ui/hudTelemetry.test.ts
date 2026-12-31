// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameActions, HudSnapshot } from '@app/hudStore';
import { WEAPON_PLANES, WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { CombatFrame, PilotPanel } from '@ui/hud/CombatFrame';
import { useSlimFlight } from '@ui/hud/useSlimFlight';
import { PRECISION_DODGE_DESC } from '@ui/format';
import { useTouchLayout } from '@ui/useTouchLayout';
import { createHudFixture, createMockActions, createPilotHudFixture } from './hudFixture';

vi.mock('@ui/useTouchLayout', () => ({ useTouchLayout: vi.fn(() => false) }));

function frame(patch: Partial<HudSnapshot>) {
  const root = document.createElement('div');
  root.innerHTML = renderToStaticMarkup(createElement(CombatFrame, {
    snapshot: createHudFixture({ screen: 'combat', ...patch }),
    actions: {} as GameActions,
    canvasMountRef: { current: null },
  }));
  return root;
}

describe('Combat telemetry', () => {
  it('shows Sovereign guards beside shields and compact module cues without claiming extra shields', () => {
    const pilot = createPilotHudFixture(0, {
      trophyGuardUses: 2, shieldCharges: 2, maxShieldCharges: 2, focusCoastTicks: 6, bombs: 0, maxBombs: 3,
      modules: ['sys_hull_vector_thrusters', 'sys_tac_sabot_core', 'sys_focus_dive_planes',
        'sys_focus_flywheel', 'sys_hull_breakaway', 'sys_warhead_reserve_pump'],
    });
    const root = frame({ pilots: [pilot, createPilotHudFixture(1)] });
    expect(root.querySelectorAll('.fs-shield-cells .fs-guard-pips i')).toHaveLength(2);
    expect(root.querySelectorAll('.fs-shield-cells .fs-cell.on')).toHaveLength(2);
    const cues = root.querySelector('.fs-module-cues')?.textContent;
    for (const text of ['VEC +10%', 'PIERCE +1', 'COAST', 'BREAKAWAY', 'PUMP 50%']) expect(cues).toContain(text);
    const focused = frame({ pilots: [{ ...pilot, trophyGuardUses: 0, focusHeld: true, focusCoastTicks: 0, iFrames: 0, breakawayTicks: 10 }, createPilotHudFixture(1)] });
    expect(focused.querySelector('.fs-guard-pips')).toBeNull();
    expect(focused.querySelector('.fs-module-cues')?.textContent).toContain('DIVE');
    expect(focused.querySelector('.fs-module-cues')?.textContent).toContain('BOOST');
    expect(focused.querySelector('.fs-module-cues')?.textContent).not.toContain('INVULN');
    expect(focused.querySelector('.fs-module-cues')?.textContent).not.toContain('COAST');
  });

  it.each([false, true])('shows Pump only with room for more bombs (split charges %s)', halfCharges => {
    const cues = (bombs: number) => frame({ pilots: [createPilotHudFixture(0, {
      shieldCharges: 2, maxShieldCharges: 2, bombs, maxBombs: 3, halfCharges, iFrames: 10,
      modules: ['sys_hull_breakaway', 'sys_warhead_reserve_pump'],
    }), createPilotHudFixture(1)] }).querySelector('.fs-module-cues')?.textContent;
    const full = halfCharges ? 6 : 3;
    expect(cues(full - 1)).toContain('PUMP 12.5%');
    expect(cues(full)).not.toMatch(/PUMP|BOOST|INVULN/);
  });

  it('announces display recovery even over the pause overlay', () => {
    expect(frame({ paused: true, webglContextLost: true }).textContent).toContain('Restoring graphics');
    expect(frame({ paused: true }).textContent).not.toContain('Restoring graphics');
  });

  it('keeps escaped railcars distinct from destroyed or guarding hardpoints', () => {
    const root = frame({ boss: {
      ...createHudFixture().boss, active: true, bossId: 'boss_s3_rail_fortress',
      parts: [{ id: 'boss_s3_rail_fortress_turret_rl', label: 'RAIL', role: 'turret', armorGroup: 0, state: 'escaped', hpPct: 0 }],
    } });
    const rail = root.querySelector('.fs-hardpoint.is-escaped');
    expect(rail?.getAttribute('aria-label')).toBe('RAIL escaped');
    expect(rail?.textContent).toBe('RAIL ESCAPED');
    expect(root.querySelector('.is-down')).toBeNull();
  });

  it.each(['UNDERPASS', 'SUBMERGED'] as const)('reserves a separate status column for %s beside dormant chips', presenceLabel => {
    const root = frame({ boss: {
      ...createHudFixture().boss, active: true, bossId: 'boss_s6_otakebi', presenceLabel,
      parts: [{ id: 'boss_s6_otakebi_pylon_l', label: 'PYL', role: 'hardpoint', armorGroup: 0, state: 'dormant', hpPct: 0, activeFromPhase: 2 }],
    } });
    expect(root.querySelector('.fs-boss-parts > .fs-hardpoints + .fs-boss-presence')?.textContent).toBe(presenceLabel);
    expect(root.querySelector('.fs-hardpoint')?.getAttribute('aria-label')).toContain('dormant until PH3');
  });

  it.each([
    [24, 0, '24/30'],
    [24, 1, '24/30'],
    [30, 1, '30/75'],
    [54, 1, '54/75'],
    [54, 2, 'MAX'],
    [75, 2, 'MAX'],
  ] as const)('shows %i medals with %i shared extends', (rawMedals, extendsAwarded, expected) => {
    const pips = frame({ rawMedals, extendsAwarded }).querySelector('[data-testid="hud-extends"]');
    expect(pips?.parentElement?.textContent).toContain('1UP · MEDALS ' + expected);
    expect(pips?.querySelectorAll('i.on')).toHaveLength(extendsAwarded);
  });

  it.each([true, false])('keeps the C3 hatch optional with guard active = %s', guarded => {
    const root = frame({
      boss: {
        ...createHudFixture().boss,
        active: true,
        bossId: 'boss_c3_battleship',
        armorActive: true,
        aliveHardpoints: guarded ? 2 : 1,
        cores: [{ id: 'boss_c3_battleship_core', hpPct: 0, armorActive: guarded }],
        parts: [
          { id: 'boss_c3_battleship_core', role: 'core', label: 'CORE', armorGroup: 0, state: 'alive', hpPct: 0 },
          { id: 'boss_c3_battleship_flak_fl', role: 'turret', label: 'FL', armorGroup: 0, state: guarded ? 'alive' : 'destroyed', hpPct: guarded ? 50 : 0 },
          { id: 'boss_c3_battleship_hatch', role: 'hardpoint', label: 'HATCH', armorGroup: 1, state: 'alive', hpPct: 100 },
        ],
      },
    });
    expect(root.querySelector('.is-optional')?.textContent).toBe('OPT HATCH');
    expect(root.querySelector('.fs-boss-hp')?.getAttribute('data-armor')).toBe(guarded ? 'active' : 'broken');
    expect(root.querySelector('[data-testid="boss-armor"]')?.textContent).toBe(guarded ? 'ARMOR ACTIVE' : 'ARMOR BROKEN!');
    expect(root.querySelector('[aria-label="FL guards core 1"]') !== null).toBe(guarded);
  });

  it('Otakebi’s early wing batteries gate the dormant core and cannot be skipped', () => {
    const root = frame({
      boss: {
        ...createHudFixture().boss,
        active: true, bossId: 'boss_s6_otakebi', coreHpSub: 1000, coreMaxHpSub: 1000,
        cores: [{ id: 'boss_s6_otakebi_core', hpPct: 0, armorActive: false }],
        parts: [
          { id: 'boss_s6_otakebi_core', role: 'core', label: 'CORE', armorGroup: 0, state: 'dormant', hpPct: 0, activeFromPhase: 2 },
          { id: 'boss_s6_otakebi_wing_fl', role: 'turret', label: 'FL', armorGroup: 0, state: 'alive', hpPct: 100 },
        ],
      },
    });
    expect(root.querySelector('.is-optional')).toBeNull();
    expect(root.querySelector('.fs-boss-parts > .fs-hardpoints + [data-testid="boss-armor"]')?.textContent).toBe('CORE SEALED');
    expect(root.querySelector('[data-armor="sealed"]')?.getAttribute('aria-valuenow')).toBe('100');
  });

  it('distinguishes a destroyed twin from an open core even with a surviving mount', () => {
    const root = frame({
      boss: {
        ...createHudFixture().boss,
        active: true,
        bossId: 'boss_s4_twin_leviathan',
        cores: [
          { id: 'boss_s4_twin_leviathan_core_l', hpPct: 0, armorActive: true },
          { id: 'boss_s4_twin_leviathan_core_r', hpPct: 60, armorActive: false },
        ],
        parts: [
          { id: 'boss_s4_twin_leviathan_core_l', role: 'core', label: 'L', armorGroup: 0, state: 'destroyed', hpPct: 0 },
          { id: 'boss_s4_twin_leviathan_core_r', role: 'core', label: 'R', armorGroup: 1, state: 'alive', hpPct: 60 },
          { id: 'boss_s4_twin_leviathan_turret_rl', role: 'turret', label: 'RL', armorGroup: 0, state: 'alive', hpPct: 50 },
        ],
      },
    });
    expect(root.querySelector('.fs-core-states')?.textContent).toContain('1 DOWN');
    expect(root.querySelector('.fs-core-states')?.textContent).toContain('2 OPEN');
    expect(root.querySelector('.is-optional')?.textContent).toBe('OPT RL');
  });

  it('shows medal progress and the applied Focus state on touch', () => {
    for (const focusHeld of [true, false]) {
      vi.mocked(useTouchLayout).mockReturnValueOnce(true);
      const root = frame({ rawMedals: 54, pilots: [createPilotHudFixture(0, { focusHeld }), createPilotHudFixture(1)] });
      const progress = root.querySelector('.fs-touch-progress');
      expect(progress?.textContent).toContain('1UP · MEDALS 54/75');
      expect(progress?.textContent).toContain(focusHeld ? 'FOCUS ON' : 'TAP FOCUS');
    }
  });

  it('explains Focus inputs, base movement, core visibility and refit effects', () => {
    expect(PRECISION_DODGE_DESC).toMatch(/Hold on keyboard or gamepad.*Tap Focus to toggle on touch/);
    expect(PRECISION_DODGE_DESC).toContain('Focus halves base speed and shows your core. Refits can change your fire.');
  });

  it('displays the real UNIT plane code on the tactical scope and renders Cobalt Glaive 5-pip Kinetic Tempo HUD readout', () => {
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const root = frame({ pilots: [createPilotHudFixture(0, { weaponId, kineticTempo: 3 }), createPilotHudFixture(1)] });
      expect(root.querySelector('.fs-v8-radar-meta')?.textContent).toContain(`UNIT ${WEAPON_PLANES[weaponId].code}`);
      expect(root.textContent).not.toContain('UNIT FS-08');
      if (weaponId === 'wpn_chakram') {
        expect(root.querySelector('[data-testid="hud-tempo-p1"]')?.getAttribute('data-tempo')).toBe('3');
        expect(root.querySelectorAll('[data-testid="hud-tempo-pips-p1"] i.on')).toHaveLength(3);
        expect(root.querySelector('[data-testid="v8-wing-tempo"]')?.getAttribute('data-tempo')).toBe('3');
        expect(root.querySelectorAll('[data-testid="v8-wing-tempo"] i.is-on')).toHaveLength(3);
      } else {
        expect(root.querySelector('[data-testid="hud-tempo-p1"]')).toBeNull();
        expect(root.querySelector('[data-testid="v8-wing-tempo"]')).toBeNull();
      }
    }
  });

  it('marks the left wing cabinet has-dossier during boss encounters and blurs bezel F11/ESC buttons on click', () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const bossRoot = frame({
      boss: { ...createHudFixture().boss, active: true, bossId: 'boss_s1_colossus' },
    });
    expect(bossRoot.querySelector('[data-testid="v8-wing-cabinet-left"]')?.classList.contains('has-dossier')).toBe(true);

    const actions = { toggleFullscreen: vi.fn(), setPaused: vi.fn() } as unknown as GameActions;
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(createElement(CombatFrame, {
      snapshot: createHudFixture({ screen: 'combat' }),
      actions,
      canvasMountRef: { current: null },
    })));
    try {
      const fsBtn = host.querySelector<HTMLButtonElement>('[data-testid="btn-fullscreen"]')!;
      const pauseBtn = host.querySelector<HTMLButtonElement>('[data-testid="btn-pause"]')!;
      act(() => {
        fsBtn.focus();
        fsBtn.click();
      });
      expect(actions.toggleFullscreen).toHaveBeenCalledOnce();
      expect(document.activeElement).not.toBe(fsBtn);

      act(() => {
        pauseBtn.focus();
        pauseBtn.click();
      });
      expect(actions.setPaused).toHaveBeenCalledWith(true);
      expect(document.activeElement).not.toBe(pauseBtn);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});

describe('BUG-73: touch alerts, budgets and Classic wording', () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  afterEach(() => {
    vi.mocked(useTouchLayout).mockReturnValue(false);
    vi.unstubAllGlobals();
  });
  const media = (matches: (query: string) => boolean) => {
    const listeners = new Map<string, Set<() => void>>();
    vi.stubGlobal('matchMedia', (query: string) => ({
      get matches() { return matches(query); },
      addEventListener: (_: string, cb: () => void) => void (listeners.get(query) ?? listeners.set(query, new Set()).get(query)!).add(cb),
      removeEventListener: (_: string, cb: () => void) => void listeners.get(query)?.delete(cb),
    }));
    return listeners;
  };
  const render = (snapshot: HudSnapshot) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const canvasMountRef = { current: null };
    const show = (s: HudSnapshot) => act(() => root.render(createElement(CombatFrame, { snapshot: s, actions: createMockActions(), canvasMountRef })));
    show(snapshot);
    return { host, show, done: () => { act(() => root.unmount()); host.remove(); } };
  };

  it.each([true, false])('keeps the online partner distinct from local Tempo (slim=%s)', slim => {
    vi.mocked(useTouchLayout).mockReturnValue(true);
    media(query => slim && query.includes('max-aspect-ratio'));
    const online: NonNullable<HudSnapshot['online']> = {
      code: 'ABCD1234', pilot: 1, campaign: 'core', status: 'playing', connected: [true, true], ready: [null, null],
      held: [false, false], finished: [false, false], rttMs: 20, reconnectUntil: null, message: '',
    };
    const remote = createPilotHudFixture(0, { weaponId: 'wpn_beam', status: 'Alive' });
    const local = createPilotHudFixture(1, { weaponId: 'wpn_chakram', kineticTempo: 3, status: 'Alive' });
    const s = createHudFixture({ screen: 'combat', mode: 'coop', online, pilots: [remote, local] });
    const view = render(s);
    try {
      const hud = view.host.querySelector(slim ? '.fs-slim-hud' : '.fs-touch-hud')!;
      const partner = () => hud.querySelector('.fs-touch-partner');
      expect(partner()?.textContent).toBe('P1 ACTIVE');
      expect(hud.querySelector('[aria-label="Kinetic Tempo 3 of 5"]')?.children).toHaveLength(5);
      expect(hud.querySelectorAll('.fs-touch-tempo .is-on')).toHaveLength(3);
      view.show({ ...s, pilots: [{ ...remote, status: 'DownedBeacon', beaconRemainingTicks: 121 }, { ...local, kineticTempo: 5 }] });
      expect(partner()?.textContent).toBe('P1 RESCUE 2.1s');
      expect(partner()?.getAttribute('role')).toBe('alert');
      expect(hud.querySelectorAll('.fs-touch-tempo .is-on')).toHaveLength(5);
      view.show({ ...s, pilots: [{ ...remote, status: 'SittingOut' }, { ...local, kineticTempo: 0 }] });
      expect(partner()?.textContent).toBe('P1 SITTING OUT');
      expect(hud.querySelectorAll('.fs-touch-tempo .is-on')).toHaveLength(0);
      view.show({ ...s, online: { ...online, pilot: 0 } });
      expect(partner()?.textContent).toBe('P2 ACTIVE');
      expect(hud.querySelector('.fs-touch-tempo')).toBeNull();
      view.show({ ...s, mode: 'solo', online: null });
      expect(partner()).toBeNull();
    } finally {
      view.done();
    }
  });

  it.each([['SlimHud', true], ['TouchHud', false]] as const)('%s shows the degraded-assets alert with audio captions off', (_name, slim) => {
    vi.mocked(useTouchLayout).mockReturnValue(true);
    media((query) => slim && query.includes('max-aspect-ratio'));
    const base = createHudFixture();
    const settings = { ...base.profileV4.settings, audioAlertBanners: false };
    const view = render(createHudFixture({ screen: 'combat', alertBanner: 'STAGE ART DEGRADED', banner: null, profileV4: { ...base.profileV4, settings } }));
    try {
      expect(view.host.querySelector('.fs-slim-hud') !== null).toBe(slim);
      expect(view.host.textContent).toContain('STAGE ART DEGRADED');
    } finally {
      view.done();
    }
  });

  it('useSlimFlight reads the current media query, not one cached by an earlier screen', () => {
    const read = () => {
      let slim: boolean | null = null;
      const Probe = () => { slim = useSlimFlight(); return null; };
      const root = createRoot(document.createElement('div'));
      act(() => root.render(createElement(Probe)));
      act(() => root.unmount());
      return slim;
    };
    media(() => true);
    expect(read()).toBe(true);
    media(() => false);
    expect(read()).toBe(false);
  });

  it('the F3 readout budgets VFX coverage at 50% (D-044)', () => {
    const at = (vfxCoveragePct: number) =>
      frame({ showF3Overlay: true, vfxCoveragePct }).textContent;
    expect(at(45)).toContain('45.0% ≤ 50%');
    expect(at(51)).toContain('51.0% > 50%');
  });

  it('Classic says STAGE in the sit-out plate and the default stage-start caption', () => {
    const out = createPilotHudFixture(1, { status: 'SittingOut' });
    const at = (campaignMode: 'core' | 'classic') => createHudFixture({ screen: 'combat', mode: 'coop', campaignMode, pilots: [createPilotHudFixture(0), out] });
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() => root.render(createElement(PilotPanel, { p: out, s: at('core') })));
    expect(host.textContent).toContain('REJOINS NEXT SECTOR');
    act(() => root.render(createElement(PilotPanel, { p: out, s: at('classic') })));
    expect(host.textContent).toContain('REJOINS NEXT STAGE');
    act(() => root.unmount());
    const banner = { kind: 'sector_start', headline: 'GO', ticksRemaining: 60 } as unknown as NonNullable<HudSnapshot['banner']>;
    expect(frame({ campaignMode: 'classic', banner }).textContent).toContain('[CHIME] STAGE START');
    expect(frame({ campaignMode: 'core', banner }).textContent).toContain('[CHIME] SECTOR START');
  });

  it('refits the playfield when the pointer type changes, and an identical fit renders nothing', () => {
    const listeners = media(() => false);
    let renders = 0;
    vi.mocked(useTouchLayout).mockImplementation(() => { renders++; return false; });
    const view = render(createHudFixture({ screen: 'combat' }));
    try {
      const coarse = listeners.get('(pointer: coarse)')!;
      expect(coarse.size).toBeGreaterThan(0);
      const before = renders;
      act(() => { for (const cb of coarse) cb(); window.dispatchEvent(new Event('resize')); });
      expect(renders).toBe(before);
      view.done();
      expect(coarse.size).toBe(0);
    } finally {
      view.host.remove();
    }
  });
});

describe('BUG-71: narrow cabinet columns and the relative-steering cursor', () => {
  const css = (file: string) => readFileSync(resolve(process.cwd(), 'src/ui', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

  it('three cabinet tracks exist only above the 900px stacking breakpoint', () => {
    const rules: { readonly media: string; readonly columns: string }[] = [];
    let mediaQuery = '';
    let depth = 0;
    for (const m of css('styles/v8combat.css').matchAll(/([^{}]*)([{}])/g)) {
      const text = m[1]!.trim();
      if (m[2] === '{') {
        if (text.startsWith('@media')) mediaQuery = text;
        else if (text === '.fs-cabinet') rules.push({ media: mediaQuery, columns: '' });
        depth++;
      } else {
        const last = rules.at(-1);
        const columns = /grid-template-columns:([^;]+)/.exec(text)?.[1];
        if (last && last.columns === '' && columns) rules[rules.length - 1] = { ...last, columns: columns.trim() };
        if (--depth === 0) mediaQuery = '';
      }
    }
    const tracked = rules.filter((r) => /minmax\(\d+px/.test(r.columns));
    expect(tracked.length).toBeGreaterThan(0);
    for (const r of tracked) expect(Number(/min-width:\s*(\d+)px/.exec(r.media)?.[1] ?? 0), r.media).toBeGreaterThan(900);
  });

  it('the slim relative stick keeps its dashed cursor while active', () => {
    const rule = /\.fs-cabinet\[data-slim\] \.fs-touch-stick-zone\[data-steering='relative'\] \.fs-touch-stick\[data-active=true\]\s*\{([^}]*)\}/.exec(css('hud/slim.css'))?.[1];
    expect(rule).toMatch(/width:\s*min\(78px, 75%\)/);
    expect(rule).toMatch(/border-style:\s*dashed/);
  });
});
