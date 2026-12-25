// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { GameActions, HudSnapshot } from '@app/hudStore';
import { WEAPON_PLANES, WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { CombatFrame } from '@ui/hud/CombatFrame';
import { PRECISION_DODGE_DESC } from '@ui/format';
import { useTouchLayout } from '@ui/useTouchLayout';
import { createHudFixture, createPilotHudFixture } from './hudFixture';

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
