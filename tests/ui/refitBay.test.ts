// @vitest-environment jsdom
// Fire Sharker v0.7 — Phase 1D Combined Refit Bay: height-budget proof, stepper/cards/reroll/SWAP view
// models, asymmetric 2P per-pane navigation, benched zero-dispatch and banned-legacy-copy guard.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import type { WeaponId } from '@content/types';
import type { DraftAction, PilotRefitState, RefitOfferState, RefitSlotKind } from '@content/v07SimTypes';
import { SYSTEM_MODULE_ORDER, moduleMaskOf, type SystemModuleId } from '@content/systemModules';
import { WEAPON_FAMILIES_BY_WEAPON, type WeaponUpgradeId } from '@content/weaponUpgrades';
import { createWorldState, type PilotStatus } from '@sim/state/world';
import { applyDraftCommandToWorld, openSectorRefitOffer } from '@sim/systems/progression';
import { KEYBOARD_PRIMARY, KEYBOARD_SECONDARY, NO_INPUT, gamepadSource } from '@ui/nav/useFocusNav';
import {
  SWAP_CANCEL_INDEX,
  SWAP_SKIP_INDEX,
  buildCardsPaneNav,
  buildInertPaneNav,
  buildSwapPaneNav,
  layoutRows,
  paneActionAt,
  paneCancelAction,
  stepPaneCursor,
} from '@ui/nav/refitPaneNav';
import { coopNavBindings } from '@ui/nav/coopNav';
import { dispatchModality, resetInputModality } from '@ui/nav/inputModality';
import { DraftPickerOverlay, REFIT_CONFIRM_DEBOUNCE_MS } from '@ui/overlays/DraftPickerOverlay';
import { formatPaneHint } from '@ui/overlays/useCoopRefitNav';
import { missingGlyphs, textWidthPx } from '../content/refitCardTextFit';
import {
  REFIT_BUDGET_HARD_PX,
  REFIT_BUDGET_STANDARD_PX,
  REFIT_LAYOUT_PX,
  REFIT_MIN_FONT_PX,
  SWAP_DRAWER_PX,
  buildRefitBayView,
  paneNavModel,
  computeRefitBayHeightPx,
  overhaulCardView,
  previewPilotStats,
  swapDrawerHeightPx,
  type RefitLayoutInput,
  type RefitPaneLayout,
  type RefitPilotInput,
} from '@ui/overlays/refitModel';

const CSS_PATH = resolve(__dirname, '../../src/ui/styles/refitBay.css');
const CSS = readFileSync(CSS_PATH, 'utf8');
/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

function rankCards(weaponId: WeaponId, rank: 0 | 1 | 2, families: readonly number[] = [0, 1, 2]): WeaponUpgradeId[] {
  return families.map((f) => WEAPON_FAMILIES_BY_WEAPON[weaponId][f]!.cards[rank]);
}


function pilotInput(weaponId: WeaponId, modules: readonly SystemModuleId[], patch: Partial<RefitPilotInput> = {}): RefitPilotInput {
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
  return {
    slotQueue: ['overhaul', 'module', 'crate_module'],
    slotIndex: 0,
    overhaulOptions: [],
    moduleOptions: [],
    moduleRerollCount: 0,
    pendingSwapModuleId: null,
    ...patch,
  };
}

function offerOf(p1: PilotRefitState, p2: PilotRefitState = refitState({ slotQueue: [], slotIndex: 0 })): RefitOfferState {
  return { active: true, deferredCrateCount: 1, sectorIndex: 2, pickIndex: 7, pilots: [p1, p2] };
}

const MODS3: SystemModuleId[] = ['sys_focus_knife_edge', 'sys_active_afterburner', 'sys_focus_tractor'];
/** Legal full 6-bay builds (1 Active). */
const SHRIKE_FULL: SystemModuleId[] = ['sys_hull_heavy_plating', 'sys_active_afterburner', 'sys_focus_strafe_rails', 'sys_focus_tractor', 'sys_hull_reactive_armor', 'sys_tac_gold_rush'];
const SHARK_FULL: SystemModuleId[] = ['sys_warhead_demolition', 'sys_active_afterburner', 'sys_hull_heavy_plating', 'sys_focus_tractor', 'sys_tac_point_defense', 'sys_hull_ram_prow'];

const overhaulStep = (weaponId: WeaponId, families: readonly number[] = [0, 1, 2]): PilotRefitState =>
  refitState({ slotIndex: 0, overhaulOptions: rankCards(weaponId, 0, families) });
const moduleStep = (opts: readonly SystemModuleId[] = MODS3, slotIndex = 1): PilotRefitState =>
  refitState({ slotIndex, moduleOptions: [...opts] });
const swapStep = (incoming: SystemModuleId = 'sys_focus_knife_edge', slotIndex = 1): PilotRefitState =>
  refitState({ slotIndex, moduleOptions: [incoming, 'sys_warhead_split_charges', 'sys_tac_point_defense'], pendingSwapModuleId: incoming });
const doneStep = (): PilotRefitState => refitState({ slotIndex: 3 });

/* ------------------------------------------------------------------ */
/* DOM harness                                                         */
/* ------------------------------------------------------------------ */

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function mount(
  offer: RefitOfferState,
  pilots: readonly [RefitPilotInput, RefitPilotInput | null],
  coopInputStatus: { p1Source: string; p2Source: string | null } = { p1Source: 'keyboard', p2Source: null },
  localPilot?: 0 | 1,
  confirmDebounceMs = 0,
) {
  const onDraftAction = vi.fn<(pilot: 0 | 1, action: DraftAction) => void>();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(createElement(DraftPickerOverlay, {
    offer, pilots, coopInputStatus, onDraftAction, confirmDebounceMs, ...(localPilot === undefined ? {} : { localPilot }),
  })));
  return { c: host, onDraftAction };
}

const q = (c: HTMLElement, id: string): HTMLElement | null => c.querySelector(`[data-testid="${id}"]`);
const click = (el: Element | null): void =>
  act(() => {
    (el as HTMLElement).click();
  });
const tap = (k: string): void =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    window.dispatchEvent(new KeyboardEvent('keyup', { key: k, bubbles: true, cancelable: true }));
  });

/* ------------------------------------------------------------------ */
/* 1. Height budget proof                                              */
/* ------------------------------------------------------------------ */

describe('Refit Bay height budget (1280×720)', () => {
  const C3R: RefitPaneLayout = { kind: 'cards', cardCount: 3, reroll: true };
  const C3: RefitPaneLayout = { kind: 'cards', cardCount: 3, reroll: false };
  const C2R: RefitPaneLayout = { kind: 'cards', cardCount: 2, reroll: true };
  const SW: RefitPaneLayout = { kind: 'swap' };
  const RD: RefitPaneLayout = { kind: 'ready' };
  const BN: RefitPaneLayout = { kind: 'benched' };

  it('SWAP drawer geometry sums to exactly 306 px', () => {
    expect(swapDrawerHeightPx()).toBe(306);
    expect(REFIT_LAYOUT_PX.swapDrawer).toBe(306);
  });

  const cases: readonly (readonly [string, RefitLayoutInput, number])[] = [
    ['1P overhaul', { mode: 'solo', panes: [C3] }, 314],
    ['1P module', { mode: 'solo', panes: [C3R] }, 350],
    ['1P crate (T5, 2 cards)', { mode: 'solo', panes: [C2R] }, 350],
    ['1P swap', { mode: 'solo', panes: [SW] }, 444],
    ['2P overhaul', { mode: 'coop', panes: [C3, C3] }, 438],
    ['2P module', { mode: 'coop', panes: [C3R, C3R] }, 474],
    ['2P crate', { mode: 'coop', panes: [C3R, C3R] }, 474],
    ['2P P1 swap + P2 overhaul', { mode: 'coop', panes: [SW, C3] }, 444],
    ['2P P1 swap + P2 module', { mode: 'coop', panes: [SW, C3R] }, 474],
    ['2P P1 swap + P2 ready', { mode: 'coop', panes: [SW, RD] }, 444],
    ['2P dual swap', { mode: 'coop', panes: [SW, SW] }, 444],
    ['2P module + benched', { mode: 'coop', panes: [C3R, BN] }, 474],
  ];

  it.each(cases)('%s → %i px (≤ 512 standard, ≤ 572 hard)', (_name, layout, expected) => {
    const h = computeRefitBayHeightPx(layout);
    expect(h).toBe(expected);
    expect(h).toBeLessThanOrEqual(REFIT_BUDGET_STANDARD_PX);
    expect(h).toBeLessThanOrEqual(REFIT_BUDGET_HARD_PX);
  });

  it('exhaustive: every 2P pane combination stays ≤ 512 px', () => {
    const panes: RefitPaneLayout[] = [RD, BN, SW];
    for (let n = 0; n <= 3; n++) for (const reroll of [false, true]) panes.push({ kind: 'cards', cardCount: n, reroll });
    let worst = 0;
    for (const a of panes) for (const b of panes) worst = Math.max(worst, computeRefitBayHeightPx({ mode: 'coop', panes: [a, b] }));
    expect(worst).toBe(474);
    expect(worst).toBeLessThanOrEqual(REFIT_BUDGET_STANDARD_PX);
  });

  it('view-model heights for real offers match the budget at every step', () => {
    const p = pilotInput('wpn_spread', SHRIKE_FULL, { shieldCharges: 2 });
    const q2 = pilotInput('wpn_flamer', MODS3);
    const offers: RefitOfferState[] = [
      offerOf(overhaulStep('wpn_spread'), overhaulStep('wpn_flamer')),
      offerOf(moduleStep(), moduleStep()),
      offerOf(moduleStep(MODS3, 2), moduleStep(MODS3, 2)),
      offerOf(swapStep(), overhaulStep('wpn_flamer')),
      offerOf(swapStep(), moduleStep()),
      offerOf(swapStep(), doneStep()),
      offerOf(swapStep(), swapStep()),
    ];
    for (const o of offers) {
      const v = buildRefitBayView(o, [p, q2]);
      expect(v.mode).toBe('coop');
      expect(v.heightPx).toBeLessThanOrEqual(REFIT_BUDGET_STANDARD_PX);
    }
  });

  it('CSS custom properties mirror REFIT_LAYOUT_PX / SWAP_DRAWER_PX exactly', () => {
    const cssVar = (name: string): number => {
      const m = new RegExp(`--rb-${name}:\\s*(\\d+)px`).exec(CSS);
      expect(m, `--rb-${name}`).not.toBeNull();
      return Number(m![1]);
    };
    const L = REFIT_LAYOUT_PX;
    expect(cssVar('modal-pad')).toBe(L.modalPad);
    expect(cssVar('header')).toBe(L.header);
    expect(cssVar('section-gap')).toBe(L.sectionGap);
    expect(cssVar('pane-head')).toBe(L.paneHead);
    expect(cssVar('pane-gap')).toBe(L.paneGap);
    expect(cssVar('card-2p')).toBe(L.card2p);
    expect(cssVar('card-1p')).toBe(L.card1p);
    expect(cssVar('card-gap')).toBe(L.cardGap);
    expect(cssVar('reroll-row')).toBe(L.rerollRow);
    expect(cssVar('swap-drawer')).toBe(L.swapDrawer);
    expect(cssVar('banner')).toBe(L.banner);
    expect(cssVar('prompt')).toBe(L.promptBar);
    const D = SWAP_DRAWER_PX;
    expect(cssVar('swap-pad')).toBe(D.pad);
    expect(cssVar('swap-incoming')).toBe(D.incoming);
    expect(cssVar('swap-gap')).toBe(D.gap);
    expect(cssVar('swap-tile')).toBe(D.bayTile);
    expect(cssVar('swap-warn')).toBe(D.warn);
    expect(cssVar('swap-actions')).toBe(D.actions);
  });

  it('CSS enforces font-size ≥ 11px on every declaration and clips overflow', () => {
    const sizes: number[] = [];
    const decl = /(?:^|[;{\s])font(-size)?\s*:\s*([^;}]+)/g;
    for (const [, longhand, raw] of CSS.matchAll(decl)) {
      const value = raw!.trim();
      if (longhand === undefined && value.startsWith('inherit')) continue;
      const px = /(\d+(?:\.\d+)?)px/.exec(value);
      expect(px, `font declaration without px size: "${value}"`).not.toBeNull();
      expect(/\b\d+(?:\.\d+)?(?:em|rem|%|vw|vh)\b/.test(value.split('/')[0]!), `relative font size: "${value}"`).toBe(false);
      sizes.push(Number(px![1]));
    }
    expect(sizes.length).toBeGreaterThan(20);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(REFIT_MIN_FONT_PX);
    expect(CSS).not.toMatch(/overflow(-y)?:\s*(auto|scroll)/);
    expect(CSS).toMatch(/\.fs-rb \{[^}]*overflow: hidden/);
  });

  it('rendered 2P modal carries its computed height (≤ 512 px)', () => {
    const { c } = mount(offerOf(swapStep(), moduleStep()), [pilotInput('wpn_spread', SHRIKE_FULL), pilotInput('wpn_flamer', MODS3)], {
      p1Source: 'gamepad:0',
      p2Source: 'gamepad:1',
    });
    const modal = q(c, 'refit-bay')!;
    expect(Number(modal.dataset.heightPx)).toBe(474);
    expect(modal.style.getPropertyValue('--rb-height')).toBe('474px');
  });
});

/* ------------------------------------------------------------------ */
/* 2. Stepper / cards / reroll                                         */
/* ------------------------------------------------------------------ */

describe('Refit Bay steps, cards & reroll', () => {
  it('renders the inline stepper [1 OVERHAUL] → [2 MODULE] → [3 CRATE]', () => {
    const { c } = mount(offerOf(overhaulStep('wpn_beam')), [pilotInput('wpn_beam', []), null]);
    const chips = [...c.querySelectorAll('.fs-rb-step-chip')].map((e) => e.textContent);
    expect(chips).toEqual(['[1 OVERHAUL]', '[2 MODULE]', '[3 CRATE]']);
    expect(c.querySelectorAll('.fs-rb-step-arrow')).toHaveLength(2);
    expect(c.querySelector('[data-step="overhaul"]')!.getAttribute('data-state')).toBe('active');
    expect(c.querySelector('[data-step="module"]')!.getAttribute('data-state')).toBe('todo');
  });

  it('S5 shows both Overhaul steps and advances each pilot independently, then S9 opens no dialog', () => {
    const world = createWorldState({
      registry: CONTENT_REGISTRY, contentHash: CONTENT_REGISTRY.contentHash, runSeed: 7, mode: 'coop',
      sectorId: 'sec_5_frostbound_perimeter', sectorIndex: 4, weapons: ['wpn_spread', 'wpn_beam'],
      startWeaponLevel: 6, initialAutofire: [true, true],
    });
    expect(openSectorRefitOffer(world, CONTENT_REGISTRY, 4)).toBe(true);
    const { c, onDraftAction } = mount(world.refitOffer, world.players);
    const renderOffer = () => act(() => root!.render(createElement(DraftPickerOverlay, {
      offer: { ...world.refitOffer }, pilots: world.players, onDraftAction,
    })));
    onDraftAction.mockImplementation((pilot, action) => {
      expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot, action }, CONTENT_REGISTRY)).toBe(true);
      renderOffer();
    });
    expect([...c.querySelectorAll('.fs-rb-step-chip')].map((el) => el.textContent)).toEqual(['[1 OVERHAUL]', '[2 OVERHAUL]']);
    const steps = c.querySelectorAll('[data-step="overhaul"]');
    expect(steps[1]!.getAttribute('data-state')).toBe('todo');
    click(q(c, 'refit-card-p1-0'));
    expect(steps[0]!.querySelector('[aria-label="P2 here"]')).not.toBeNull();
    expect(steps[1]!.querySelector('[aria-label="P1 here"]')).not.toBeNull();
    expect(q(c, 'refit-pane-p1')!.textContent).toContain('STEP 2/2');
    expect(q(c, 'refit-pane-p2')!.textContent).toContain('STEP 1/2');
    const card = q(c, 'refit-card-p1-0')!;
    expect(card.querySelector('.is-family')!.textContent).toBe(WEAPON_FAMILIES_BY_WEAPON.wpn_spread[0].name);
    expect(card.querySelectorAll('.fs-rb-pips i.is-on')).toHaveLength(2);
    expect(q(c, 'refit-reroll-p1')).toBeNull();
    click(card);
    expect(q(c, 'refit-ready-p1')).not.toBeNull();
    click(q(c, 'refit-card-p2-0'));
    expect(steps[0]!.getAttribute('data-state')).toBe('done');
    click(q(c, 'refit-card-p2-0'));
    expect(q(c, 'refit-bay')).toBeNull();
    expect(openSectorRefitOffer(world, CONTENT_REGISTRY, 8)).toBe(false);
    renderOffer();
    expect(q(c, 'refit-bay')).toBeNull();
  });

  it('Overhaul step hides Reroll and shows family badge, rank pips & capstone rim', () => {
    const opts: WeaponUpgradeId[] = [...rankCards('wpn_beam', 0, [0]), ...rankCards('wpn_beam', 1, [1]), ...rankCards('wpn_beam', 2, [2])];
    const offer = offerOf(refitState({ overhaulOptions: opts }));
    const view = buildRefitBayView(offer, [pilotInput('wpn_beam', []), null]);
    const pane = view.pilots[0]!.pane;
    expect(pane.kind).toBe('cards');
    if (pane.kind !== 'cards') return;
    expect(pane.reroll).toBeNull();
    expect(view.pilots[0]!.nav.actions).toEqual(['pick_0', 'pick_1', 'pick_2']);
    const { c } = mount(offer, [pilotInput('wpn_beam', []), null]);
    expect(q(c, 'refit-reroll-p1')).toBeNull();
    expect(c.textContent).not.toMatch(/REROLL/);
    const cards = c.querySelectorAll('.fs-rb-card.is-overhaul');
    expect(cards).toHaveLength(3);
    expect(cards[0]!.querySelectorAll('.fs-rb-pips i.is-on')).toHaveLength(1);
    expect(cards[1]!.querySelectorAll('.fs-rb-pips i.is-on')).toHaveLength(2);
    expect(cards[2]!.classList.contains('is-capstone')).toBe(true);
    expect(cards[2]!.textContent).toContain('CAPSTONE');
    expect(cards[0]!.querySelector('.fs-rb-badge.is-family')!.textContent).toBe(WEAPON_FAMILIES_BY_WEAPON.wpn_beam[0].name);
  });

  it('explains how to use Choke and previews the next action until the last pick or Capstone', () => {
    const { c } = mount(offerOf(overhaulStep('wpn_spread')), [pilotInput('wpn_spread', []), null]);
    const card = q(c, 'refit-card-p1-0')!;
    expect(card.textContent).toMatch(/Focus narrows the fan at any range.*Release for the full fan/);
    expect(card.querySelector('.fs-rb-next')!.textContent).toContain('Jam, shred & +2 pierce');
    expect(c.textContent).not.toMatch(/TUNE|FUSE|\+1 RK|FAMILY/);
    for (const families of Object.values(WEAPON_FAMILIES_BY_WEAPON)) {
      for (const { cards } of families) {
        for (const id of [cards[0], cards[1]]) {
          const cue = overhaulCardView(id).nextRank!;
          expect(cue).toBeTruthy();
          expect(missingGlyphs(cue)).toEqual([]);
          expect(textWidthPx('NEXT → ' + cue)).toBeLessThanOrEqual(280);
        }
        expect(overhaulCardView(cards[2]).nextRank).toBeNull();
      }
    }
    expect(overhaulCardView('wu_spread_buckshot_2', 0b000_111_001).nextRank).toBeNull();
  });

  it.each([
    ['sys_tac_salvage_rig', 'sys_hull_graze_battery'],
    ['sys_hull_graze_battery', 'sys_tac_salvage_rig'],
  ] as const)('warns before adding %s alongside %s in solo without blocking installation', (incoming, held) => {
    const { c, onDraftAction } = mount(offerOf(moduleStep([incoming, 'sys_active_echo'])), [pilotInput('wpn_spread', [held]), null]);
    const card = q(c, 'refit-card-p1-0')!;
    expect(card.textContent).toContain('Graze Battery blocks charge from Salvage Rig cells.');
    expect(c.querySelectorAll('.fs-rb-pair-warning')).toHaveLength(1);
    click(card);
    expect(onDraftAction).toHaveBeenCalledExactlyOnceWith(0, 'pick_0');
  });

  it('keeps both cell and resource warnings visible during a full swap', () => {
    const modules = [...SHRIKE_FULL.slice(0, 5), 'sys_tac_salvage_rig'] as const;
    const { c } = mount(offerOf(swapStep('sys_hull_graze_battery')), [pilotInput('wpn_spread', modules, { shieldCharges: 2 }), null]);
    expect(q(c, 'refit-swap-warn-p1')!.textContent).toMatch(/DROPS 1 HELD SHIELD.*Graze Battery blocks charge/);
    expect(q(c, 'refit-bay-p1-0')!.textContent).toContain('DROPS 1 HELD SHIELD');
  });

  it.each([0, 1] as const)('online pilot %i gets the full solo card width and nav, with co-op sharing intact', (localPilot) => {
    const offer = offerOf(moduleStep(), moduleStep());
    offer.pilots[localPilot].moduleOptions = ['sys_hull_graze_battery', 'sys_active_echo', 'sys_hull_heavy_plating'];
    const pilot = pilotInput('wpn_spread', ['sys_tac_salvage_rig', 'sys_active_afterburner']);
    const { c, onDraftAction } = mount(offer, [pilot, pilot], undefined, localPilot);
    expect(q(c, 'refit-bay')!.dataset.heightPx).toBe('350');
    expect(c.querySelectorAll('.fs-rb-pane')).toHaveLength(1);
    expect(c.querySelectorAll('.fs-rb-card > .fs-rb-card-title')).toHaveLength(3);
    expect(c.querySelector('.fs-rb-card-body.is-row')).toBeNull();
    expect(c.querySelector('.fs-rb-pair-warning')).toBeNull();
    expect(q(c, 'refit-replaces-sys_active_echo')!.textContent).toBe('REPLACES AFTERBURNER THRUSTERS');
    tap('ArrowRight');
    tap('Enter');
    expect(onDraftAction).toHaveBeenCalledExactlyOnceWith(localPilot, 'pick_1');
  });

  it('Module step shows per-pilot Reroll with exact remaining count and disables at 0', () => {
    const offer = offerOf(moduleStep(), moduleStep());
    const p1 = pilotInput('wpn_spread', [], { moduleRerollsRemaining: 2 });
    const p2 = pilotInput('wpn_flamer', [], { moduleRerollsRemaining: 0 });
    const { c, onDraftAction } = mount(offer, [p1, p2], { p1Source: 'gamepad:0', p2Source: 'gamepad:1' });
    const r1 = q(c, 'refit-reroll-p1') as HTMLButtonElement;
    const r2 = q(c, 'refit-reroll-p2') as HTMLButtonElement;
    expect(r1.textContent).toBe('REROLL ×2');
    expect(r1.dataset.remaining).toBe('2');
    expect(r1.disabled).toBe(false);
    expect(r2.textContent).toBe('REROLL ×0');
    expect(r2.disabled).toBe(true);
    click(r2);
    expect(onDraftAction).not.toHaveBeenCalled();
    click(r1);
    expect(onDraftAction).toHaveBeenCalledWith(0, 'reroll');
    const v = buildRefitBayView(offer, [p1, p2]);
    expect(paneActionAt(v.pilots[1]!.nav, 3)).toBeNull();
  });

  it('Module cards preview clamped post-equip stat deltas via StatBar', () => {
    const { c } = mount(offerOf(moduleStep(['sys_hull_heavy_plating', 'sys_active_afterburner', 'sys_focus_knife_edge'])), [pilotInput('wpn_spread', []), null]);
    const cell = q(c, 'refit-card-p1-0')!;
    expect(cell.querySelector('.fs-rb-badge.cat-hull')!.textContent).toBe('HULL');
    const meters = [...cell.querySelectorAll('[role="meter"]')];
    const shield = meters.find((m) => m.getAttribute('aria-label') === 'SHIELD')!;
    expect(shield.getAttribute('data-value')).toBe('1');
    expect(shield.getAttribute('data-preview')).toBe('2');
    const speed = meters.find((m) => m.getAttribute('aria-label') === 'SPEED')!;
    expect(speed.textContent).toContain('-10%');
    // Clamp: a 2-shield Bulwark-class build never previews past the 2-charge cap.
    const view = buildRefitBayView(offerOf(moduleStep(['sys_hull_heavy_plating'])), [pilotInput('wpn_flame', []), null]);
    const pane = view.pilots[0]!.pane;
    if (pane.kind !== 'cards' || pane.cards[0]!.kind !== 'module') throw new Error('expected module card');
    expect(pane.cards[0]!.stats.find((s) => s.key === 'shield')).toBeUndefined();
  });

  it('Vector Thrusters card previews +10% SPEED on every plane (Focus stays exactly half) with its legacy icon', () => {
    const weapons: WeaponId[] = ['wpn_seeker', 'wpn_beam', 'wpn_spread', 'wpn_flamer', 'wpn_flame', 'wpn_chakram'];
    for (const w of weapons) {
      const pane = buildRefitBayView(offerOf(moduleStep(['sys_hull_vector_thrusters'])), [pilotInput(w, []), null]).pilots[0]!.pane;
      if (pane.kind !== 'cards' || pane.cards[0]!.kind !== 'module') throw new Error('expected module card');
      const card = pane.cards[0]!;
      expect([card.categoryBadge, card.title, card.summary]).toEqual(['HULL', 'Vector Thrusters', '+10% move speed (Focus stays exactly half).']);
      expect(card.stats.map((s) => [s.key, s.deltaText, s.sign])).toEqual([['speed', '+10%', 1]]);
      // The 5-segment bar (0..864 Fx) is coarse: +10 % never lowers it and steps up only where a segment is crossed.
      expect(card.stats[0]!.preview).toBeGreaterThanOrEqual(card.stats[0]!.value);
      const preview = previewPilotStats(w, ['sys_hull_vector_thrusters']);
      expect(preview.focusSpeedFx * 2).toBe(preview.moveSpeedFx);
      expect(preview.moveSpeedFx).toBeLessThanOrEqual(864);
    }
    // Shrike 784 → 862 sits at the top segment (5/5 → 5/5) while Vector Thrusters still adds +10% in derived stats above.
    const shrike = buildRefitBayView(offerOf(moduleStep(['sys_hull_vector_thrusters'])), [pilotInput('wpn_spread', []), null]).pilots[0]!.pane;
    if (shrike.kind !== 'cards' || shrike.cards[0]!.kind !== 'module') throw new Error('expected module card');
    expect([shrike.cards[0]!.stats[0]!.value, shrike.cards[0]!.stats[0]!.preview]).toEqual([5, 5]);
    const { c } = mount(offerOf(moduleStep(['sys_hull_vector_thrusters', 'sys_active_afterburner', 'sys_focus_knife_edge'])), [pilotInput('wpn_spread', []), null]);
    const cell = q(c, 'refit-card-p1-0')!;
    expect(cell.querySelector('.fs-rb-badge.cat-hull')!.textContent).toBe('HULL');
    expect(cell.querySelector('.fs-rb-card-title')!.textContent).toBe('Vector Thrusters');
    expect(cell.querySelector('.fs-rb-card-sum')!.textContent).toBe('+10% move speed (Focus stays exactly half).');
    const speed = [...cell.querySelectorAll('[role="meter"]')].find((m) => m.getAttribute('aria-label') === 'SPEED')!;
    expect(speed.textContent).toContain('+10%');
    const icon = cell.querySelector('.fs-v8-rb-icon > img')!;
    expect(icon.getAttribute('data-icon-id')).toBe('sys_hull_vector_thrusters');
    expect(icon.getAttribute('src')).toContain('mod_sys_thruster_overdrive.png');

    // SWAP drawer: the Heavy Plating tile leads with its SHIELD loss; a stat-less bay shows the shared speed gain.
    const paneOf = (modules: readonly SystemModuleId[]) => {
      const pane = buildRefitBayView(offerOf(swapStep('sys_hull_vector_thrusters')), [pilotInput('wpn_spread', modules, { shieldCharges: 2 }), null]).pilots[0]!.pane;
      if (pane.kind !== 'swap') throw new Error('expected swap pane');
      return pane;
    };
    const plated = paneOf(SHRIKE_FULL);
    expect(plated.incoming.id).toBe('sys_hull_vector_thrusters');
    expect(plated.bays[0]!.stats[0]).toMatchObject({ key: 'shield', sign: -1, deltaText: '-1' });
    expect(plated.bays[0]!.clampWarning).toBe('DROPS 1 HELD SHIELD');
    const unplated: SystemModuleId[] = ['sys_active_afterburner', 'sys_focus_strafe_rails', 'sys_focus_knife_edge', 'sys_focus_tractor', 'sys_hull_reactive_armor', 'sys_tac_gold_rush'];
    const bare = paneOf(unplated);
    expect(bare.bays[unplated.indexOf('sys_tac_gold_rush')]!.stats[0]).toMatchObject({ key: 'speed', sign: 1, deltaText: '+10%' });
  });

  it.each([
    ['sys_tac_sabot_core', 'tactical', 'Sabot Core', 'Primary shots gain +1 pierce against stage foes (boss parts still stop shots).'],
    ['sys_focus_dive_planes', 'focus', 'Dive Planes', 'Pure vertical Focus moves at 87.5% speed. Diagonals stay half; Strafe Rails wins laterally.'],
    ['sys_focus_flywheel', 'focus', 'Flywheel', 'Hold Focus 0.8 s, then release to keep focused fire for 10 ticks at full move speed.'],
    ['sys_hull_breakaway', 'hull', 'Breakaway Mounts', 'After a shield shatter, gain speed per empty shield slot for 1.5 s (capped at max speed).'],
    ['sys_warhead_reserve_pump', 'warhead', 'Reserve Pump', 'Full-shield overflow refills bombs at 50% when empty, or 12.5% while holding any bomb.'],
  ] as const)('%s previews its category, name, effect and bespoke icon', (id, category, title, summary) => {
    const offer = offerOf(moduleStep([id, 'sys_active_afterburner']));
    const { c } = mount(offer, [pilotInput('wpn_spread', []), null]);
    const cell = q(c, 'refit-card-p1-0')!;
    expect(cell.querySelector(`.fs-rb-badge.cat-${category}`)!.textContent).toBe(category.toUpperCase());
    expect(cell.querySelector('.fs-rb-card-title')!.textContent).toBe(title);
    expect(cell.querySelector('.fs-rb-card-sum')!.textContent).toBe(summary);
    const icon = cell.querySelector('.fs-v8-rb-icon > img')!;
    expect(icon.getAttribute('data-icon-id')).toBe(id);
    expect(icon.getAttribute('src')).toContain(`mod_${id}.png`);
  });

  it('Threat 5 2-card Module offer renders exactly 2 cards with no dead 3rd slot', () => {
    const offer = offerOf(moduleStep(MODS3.slice(0, 2)), moduleStep(MODS3.slice(0, 2)));
    const { c } = mount(offer, [pilotInput('wpn_spread', []), pilotInput('wpn_flamer', [])], { p1Source: 'gamepad:0', p2Source: 'gamepad:1' });
    for (const slot of ['p1', 'p2']) {
      const list = q(c, `refit-cards-${slot}`)!;
      expect(list.dataset.cardCount).toBe('2');
      expect(list.querySelectorAll('.fs-rb-card')).toHaveLength(2);
      expect(q(c, `refit-card-${slot}-2`)).toBeNull();
    }
    const v = buildRefitBayView(offer, [pilotInput('wpn_spread', []), pilotInput('wpn_flamer', [])]);
    expect(v.pilots[0]!.nav.actions).toEqual(['pick_0', 'pick_1', 'reroll']);
    expect(v.heightPx).toBe(computeRefitBayHeightPx({ mode: 'coop', panes: [{ kind: 'cards', cardCount: 2, reroll: true }, { kind: 'cards', cardCount: 2, reroll: true }] }));
  });

  it('2-family exhausted Overhaul offer renders 2 cards cleanly', () => {
    const offer = offerOf(overhaulStep('wpn_seeker', [0, 2]));
    const { c, onDraftAction } = mount(offer, [pilotInput('wpn_seeker', []), null]);
    expect(c.querySelectorAll('.fs-rb-card')).toHaveLength(2);
    expect(q(c, 'refit-card-p1-2')).toBeNull();
    click(q(c, 'refit-card-p1-1'));
    expect(onDraftAction).toHaveBeenCalledWith(0, 'pick_1');
  });
});

/* ------------------------------------------------------------------ */
/* 3. SWAP drawer                                                      */
/* ------------------------------------------------------------------ */

describe('inline 2×3 SWAP drawer', () => {
  it('renders 6 bay tiles + Cancel + Skip and dispatches swap_i / swap_cancel / swap_skip', () => {
    const offer = offerOf(swapStep());
    const { c, onDraftAction } = mount(offer, [pilotInput('wpn_spread', SHRIKE_FULL), null]);
    const drawer = q(c, 'refit-swap-p1')!;
    expect(drawer.querySelectorAll('.fs-rb-bay')).toHaveLength(6);
    expect(q(c, 'refit-reroll-p1')).toBeNull();
    click(q(c, 'refit-bay-p1-5'));
    expect(onDraftAction).toHaveBeenLastCalledWith(0, 'swap_5');
  });

  it('Cancel and Skip map to swap_cancel / swap_skip; Back inside the drawer cancels', () => {
    const m = buildSwapPaneNav(6, 'k');
    expect(paneActionAt(m, SWAP_CANCEL_INDEX)).toBe('swap_cancel');
    expect(paneActionAt(m, SWAP_SKIP_INDEX)).toBe('swap_skip');
    expect(paneCancelAction(m)).toBe('swap_cancel');
    expect(paneCancelAction(buildCardsPaneNav(3, null, 1, 'k'))).toBeNull();
    const { c, onDraftAction } = mount(offerOf(swapStep()), [pilotInput('wpn_spread', SHRIKE_FULL), null]);
    click(q(c, 'refit-swap-skip-p1'));
    expect(onDraftAction).toHaveBeenLastCalledWith(0, 'swap_skip');
  });

  it('warns about held-shield clamp when dropping sys_hull_heavy_plating', () => {
    expect(SHRIKE_FULL[0]).toBe('sys_hull_heavy_plating');
    const v = buildRefitBayView(offerOf(swapStep()), [pilotInput('wpn_spread', SHRIKE_FULL, { shieldCharges: 2 }), null]);
    const pane = v.pilots[0]!.pane;
    if (pane.kind !== 'swap') throw new Error('expected swap pane');
    expect(pane.bays[0]!.moduleId).toBe('sys_hull_heavy_plating');
    expect(pane.bays[0]!.clampWarning).toBe('DROPS 1 HELD SHIELD');
    expect(pane.bays[0]!.stats[0]).toMatchObject({ key: 'shield', sign: -1, deltaText: '-1' });
    expect(pane.bays.slice(1).every((b) => b.clampWarning === null)).toBe(true);
    // Cursor starts on bay 0 → the drawer warning line surfaces the clamp.
    const { c } = mount(offerOf(swapStep()), [pilotInput('wpn_spread', SHRIKE_FULL, { shieldCharges: 2 }), null]);
    expect(q(c, 'refit-swap-warn-p1')!.textContent).toBe('DROPS 1 HELD SHIELD');
    expect(q(c, 'refit-bay-p1-0')!.classList.contains('has-warning')).toBe(true);
  });

  it('no Refit v2 bay drop clamps held bombs (Warheads never touch the bomb stock)', () => {
    const bay = SHARK_FULL.indexOf('sys_warhead_demolition');
    expect(bay).toBeGreaterThanOrEqual(0);
    const v = buildRefitBayView(offerOf(swapStep()), [pilotInput('wpn_flamer', SHARK_FULL, { bombs: 3 }), null]);
    const pane = v.pilots[0]!.pane;
    if (pane.kind !== 'swap') throw new Error('expected swap pane');
    expect(pane.bays.every((b) => b.clampWarning === null || !b.clampWarning.includes('BOMB'))).toBe(true);
    expect(pane.bays[bay]!.clampWarning).toBeNull();
  });

  it('counts held bombs in half-charges under Split Charges, like the sim rebase + clamp', () => {
    const mods: SystemModuleId[] = ['sys_warhead_split_charges', 'sys_active_afterburner', 'sys_hull_heavy_plating', 'sys_focus_tractor', 'sys_tac_point_defense', 'sys_hull_ram_prow'];
    const halves = previewPilotStats('wpn_flamer', mods).maxBombs * 2;
    const view = (bombs: number) => {
      const pane = buildRefitBayView(offerOf(swapStep()), [pilotInput('wpn_flamer', mods, { bombs }), null]).pilots[0]!.pane;
      if (pane.kind !== 'swap') throw new Error('expected swap pane');
      return pane.bays;
    };
    // A full half-charge stock survives every swap that keeps Split Charges, and halves back to whole bombs on removal.
    expect(view(halves).every((b) => b.clampWarning === null)).toBe(true);
    // An odd half-charge is floored away when Split Charges itself is swapped out.
    const odd = view(halves - 1);
    expect(odd[0]!.clampWarning).toBe('DROPS 1 HELD HALF-CHARGE');
    expect(odd.slice(1).every((b) => b.clampWarning === null)).toBe(true);
  });

  it('pure grid navigation walks the 2×3 drawer and the Cancel/Skip row', () => {
    const m = buildSwapPaneNav(6, 'k');
    expect(layoutRows(m)).toEqual([[0, 1, 2], [3, 4, 5], [6, 7]]);
    expect(SWAP_CANCEL_INDEX).toBe(6);
    expect(SWAP_SKIP_INDEX).toBe(7);
    expect(stepPaneCursor(m, 0, 'right')).toBe(1);
    expect(stepPaneCursor(m, 2, 'right')).toBe(2);
    expect(stepPaneCursor(m, 1, 'down')).toBe(4);
    expect(stepPaneCursor(m, 5, 'down')).toBe(SWAP_SKIP_INDEX);
    expect(stepPaneCursor(m, 3, 'down')).toBe(SWAP_CANCEL_INDEX);
    expect(stepPaneCursor(m, SWAP_CANCEL_INDEX, 'up')).toBe(3);
    expect(stepPaneCursor(m, SWAP_CANCEL_INDEX, 'right')).toBe(SWAP_SKIP_INDEX);
    expect(stepPaneCursor(m, 1, 'up')).toBe(1);
    // Disabled (empty) bays are skipped.
    const partial = buildSwapPaneNav(4, 'k');
    expect(paneActionAt(partial, 5)).toBeNull();
    expect(stepPaneCursor(partial, 3, 'right')).toBe(3);
    expect(stepPaneCursor(partial, 1, 'down')).toBe(3);
  });
});

/* ------------------------------------------------------------------ */
/* 4. Asymmetric 2P navigation                                         */
/* ------------------------------------------------------------------ */

describe('asymmetric 2P per-pane navigation', () => {
  it('coopNavBindings resolves each pilot to its own input source (P1 never steals P2’s pad)', () => {
    expect(coopNavBindings({ p1Source: 'keyboard', p2Source: null })).toEqual({
      p1: { sources: [KEYBOARD_PRIMARY], hint: 'ARROWS/WASD · Z/ENTER PICK · X BACK' },
      p2: { sources: [KEYBOARD_SECONDARY], hint: 'IJKL · N PICK · M BACK' },
    });
    // Headless P2 on a P1 pad falls back to the primary keyboard, never to P1's device.
    expect(coopNavBindings({ p1Source: 'gamepad:0', p2Source: null }).p2.sources).toEqual([KEYBOARD_PRIMARY]);
    const twoPads = coopNavBindings({ p1Source: 'gamepad:0', p2Source: 'gamepad:1' });
    expect(twoPads.p1.sources).toEqual([gamepadSource(0)]);
    expect(twoPads.p2.sources).toEqual([gamepadSource(1)]);
    expect(twoPads.p1.hint).toBe('PAD 1 · D-PAD · A PICK · B BACK');
    expect(twoPads.p2.hint).toBe('PAD 2 · D-PAD · A PICK · B BACK');
    const disconnected = coopNavBindings({ p1Source: 'none', p2Source: null });
    expect(disconnected.p1.sources).toEqual([NO_INPUT]);
    expect(disconnected.p2.sources).toEqual([NO_INPUT]);
    expect(disconnected.p1.hint).toBe('INPUT DISCONNECTED · RECONNECT PAD');
  });

  it('2P keyboard Tab then Enter confirms only the focused pilot, including rapid traversal', () => {
    const { c, onDraftAction } = mount(
      offerOf(overhaulStep('wpn_spread'), overhaulStep('wpn_flamer')),
      [pilotInput('wpn_spread', []), pilotInput('wpn_flamer', [])],
    );
    for (let i = 0; i < 4; i++) tap('Tab');
    expect(document.activeElement).toBe(q(c, 'refit-card-p2-0'));
    // The native focus move can precede the React commit for the virtual cursor.
    act(() => {
      tap('Tab');
      tap('Enter');
    });
    expect(onDraftAction.mock.calls).toEqual([[1, 'pick_1']]);
    tap('Tab');
    tap('Tab');
    expect(document.activeElement).toBe(q(c, 'refit-card-p1-0'));
    tap('Enter');
    expect(onDraftAction.mock.calls).toEqual([[1, 'pick_1'], [0, 'pick_0']]);
  });

  it('P1 navigates the SWAP drawer while P2 picks an Overhaul card (independent inputs)', () => {
    const offer = offerOf(swapStep('sys_focus_knife_edge', 2), overhaulStep('wpn_flamer'));
    const { c, onDraftAction } = mount(offer, [pilotInput('wpn_spread', SHRIKE_FULL), pilotInput('wpn_flamer', [])]);
    expect(q(c, 'refit-pane-p1')!.dataset.pane).toBe('swap');
    expect(q(c, 'refit-pane-p2')!.dataset.pane).toBe('cards');
    // P1 = primary keyboard: Right ×2 then confirm → swap_2. P2 = secondary keyboard (IJKL / N).
    tap('ArrowRight');
    tap('ArrowRight');
    expect(q(c, 'refit-bay-p1-2')!.classList.contains('cursor-p1')).toBe(true);
    expect(q(c, 'refit-card-p2-0')!.classList.contains('cursor-p2')).toBe(true);
    tap('Enter');
    expect(onDraftAction).toHaveBeenCalledTimes(1);
    expect(onDraftAction).toHaveBeenLastCalledWith(0, 'swap_2');
    tap('n');
    expect(onDraftAction).toHaveBeenCalledTimes(2);
    expect(onDraftAction).toHaveBeenLastCalledWith(1, 'pick_0');
    // Stepper marks each pilot's own active step.
    const stepper = [...c.querySelectorAll('[data-state="active"]')].map((e) => e.getAttribute('data-step'));
    expect(stepper).toEqual(['overhaul', 'crate_module']);
  });

  it('P1 Back in the drawer dispatches swap_cancel; P2 Module pick stays independent', () => {
    const offer = offerOf(swapStep(), moduleStep());
    const { c, onDraftAction } = mount(offer, [pilotInput('wpn_spread', SHRIKE_FULL), pilotInput('wpn_flamer', [])], {
      p1Source: 'keyboard',
      p2Source: 'gamepad:1',
    });
    tap('x');
    expect(onDraftAction).toHaveBeenCalledWith(0, 'swap_cancel');
    click(q(c, 'refit-card-p2-2'));
    expect(onDraftAction).toHaveBeenLastCalledWith(1, 'pick_2');
    expect(onDraftAction.mock.calls.every(([pilot, a]) => (pilot === 0 ? a.startsWith('swap') : a.startsWith('pick')))).toBe(true);
  });

  it('P1 in SWAP while P2 sits READY — WAITING (P2 dispatches nothing)', () => {
    const offer = offerOf(swapStep(), doneStep());
    const p1 = pilotInput('wpn_spread', SHRIKE_FULL);
    const p2 = pilotInput('wpn_flamer', MODS3);
    const v = buildRefitBayView(offer, [p1, p2]);
    expect(v.waiting).toBe(true);
    expect(v.pilots[1]!.nav.kind).toBe('ready');
    expect(paneActionAt(v.pilots[1]!.nav, 0)).toBeNull();
    const { c, onDraftAction } = mount(offer, [p1, p2]);
    expect(q(c, 'refit-ready-p2')!.textContent).toBe('READY — WAITING');
    expect(q(c, 'refit-bay')!.classList.contains('is-waiting')).toBe(true);
    tap('n');
    tap('k');
    tap('n');
    expect(onDraftAction).not.toHaveBeenCalled();
    tap('Enter');
    expect(onDraftAction).toHaveBeenCalledTimes(1);
    expect(onDraftAction).toHaveBeenLastCalledWith(0, 'swap_0');
  });

  it.each<PilotStatus>(['SittingOut', 'Eliminated'])('%s P2 renders BENCHED with zero action dispatch', (status) => {
    const offer = offerOf(moduleStep(), refitState({ slotQueue: [], slotIndex: 0, moduleOptions: [...MODS3] }));
    const p2 = pilotInput('wpn_flamer', [], { status });
    const { c, onDraftAction } = mount(offer, [pilotInput('wpn_spread', []), p2]);
    const pane = q(c, 'refit-pane-p2')!;
    expect(pane.dataset.pane).toBe('benched');
    expect(q(c, 'refit-benched-p2')!.textContent).toContain('BENCHED');
    expect(q(c, 'refit-benched-p2')!.textContent).toContain(status === 'SittingOut' ? 'SITTING OUT' : 'ELIMINATED');
    expect(pane.querySelectorAll('button')).toHaveLength(0);
    tap('n');
    tap('l');
    tap('n');
    tap('m');
    expect(onDraftAction).not.toHaveBeenCalled();
    // Even a benched pilot with a stale non-empty queue is inert.
    const offer2 = offerOf(moduleStep(), moduleStep());
    const v = buildRefitBayView(offer2, [pilotInput('wpn_spread', []), p2]);
    expect(v.pilots[1]!.pane.kind).toBe('benched');
    expect(v.pilots[1]!.nav.actions).toHaveLength(0);
    expect(v.waiting).toBe(false);
    // Stepper ignores the benched pilot.
    expect(v.steps.every((s) => !s.activeFor.includes('p2'))).toBe(true);
  });

  it('inert panes never resolve an action', () => {
    for (const kind of ['ready', 'benched'] as const) {
      const m = buildInertPaneNav(kind, 'k');
      expect(m.actions).toHaveLength(0);
      for (let i = -1; i < 12; i++) expect(paneActionAt(m, i)).toBeNull();
      expect(paneCancelAction(m)).toBeNull();
    }
  });

  it('dispatches one command per pane identity (no double-submit on repeat confirm)', () => {
    const { c, onDraftAction } = mount(offerOf(moduleStep()), [pilotInput('wpn_spread', []), null]);
    click(q(c, 'refit-card-p1-1'));
    click(q(c, 'refit-card-p1-1'));
    tap('Enter');
    expect(onDraftAction).toHaveBeenCalledTimes(1);
  });

  it('solo mode accepts any default source and ignores the P2 pane', () => {
    const { c, onDraftAction } = mount(offerOf(moduleStep()), [pilotInput('wpn_spread', []), null]);
    expect(q(c, 'refit-pane-p2')).toBeNull();
    tap('ArrowRight');
    tap('z');
    expect(onDraftAction).toHaveBeenCalledWith(0, 'pick_1');
  });
});

/* ------------------------------------------------------------------ */
/* 5. Banned legacy copy                                               */
/* ------------------------------------------------------------------ */

describe('zero banned legacy strings', () => {
  // The Refit v2 'Salvage Rig' Module (plan §5) is the one sanctioned use of the retired currency's word.
  const BANNED = /salvage(?![ _]rig)|hangar|\bpoms?\b|boon|hammer/i;
  const scenarios: readonly (readonly [string, RefitOfferState, readonly [RefitPilotInput, RefitPilotInput | null]])[] = [
    ['1P overhaul', offerOf(overhaulStep('wpn_flamer')), [pilotInput('wpn_flamer', []), null]],
    ['1P module', offerOf(moduleStep(SYSTEM_MODULE_ORDER.slice(0, 3))), [pilotInput('wpn_flame', []), null]],
    ['1P swap', offerOf(swapStep()), [pilotInput('wpn_spread', SHRIKE_FULL, { shieldCharges: 2 }), null]],
    ['2P overhaul+module', offerOf(overhaulStep('wpn_beam'), moduleStep(SYSTEM_MODULE_ORDER.slice(10, 13))), [pilotInput('wpn_beam', []), pilotInput('wpn_seeker', [])]],
    ['2P swap+ready', offerOf(swapStep(), doneStep()), [pilotInput('wpn_flamer', SHARK_FULL, { bombs: 3 }), pilotInput('wpn_flame', [])]],
    ['2P module+benched', offerOf(moduleStep(), doneStep()), [pilotInput('wpn_spread', []), pilotInput('wpn_flame', [], { status: 'Eliminated' })]],
  ];

  it.each(scenarios)('%s markup is clean', (_n, offer, pilots) => {
    const { c } = mount(offer, pilots);
    expect(c.innerHTML.length).toBeGreaterThan(200);
    expect(c.innerHTML).not.toMatch(BANNED);
  });

  it('every Overhaul and Module card the bay can show is clean', () => {
    const weapons: WeaponId[] = ['wpn_seeker', 'wpn_beam', 'wpn_spread', 'wpn_flamer', 'wpn_flame', 'wpn_chakram'];
    for (const w of weapons) {
      for (const rank of [0, 1, 2] as const) {
        const v = buildRefitBayView(offerOf(refitState({ overhaulOptions: rankCards(w, rank) })), [pilotInput(w, []), null]);
        expect(JSON.stringify(v)).not.toMatch(BANNED);
      }
    }
    for (let i = 0; i < SYSTEM_MODULE_ORDER.length; i += 3) {
      const v = buildRefitBayView(offerOf(moduleStep(SYSTEM_MODULE_ORDER.slice(i, i + 3))), [pilotInput('wpn_flamer', []), null]);
      expect(JSON.stringify(v)).not.toMatch(BANNED);
    }
  });

  it('inactive offer renders nothing', () => {
    const offer: RefitOfferState = { ...offerOf(moduleStep()), active: false };
    const { c } = mount(offer, [pilotInput('wpn_spread', []), null]);
    expect(c.innerHTML).toBe('');
  });
});

/* ------------------------------------------------------------------ */
/* 6. Phase 4 Refit Bay hardening & polish                             */
/* ------------------------------------------------------------------ */

describe('Phase 4 Refit Bay polish (debounce, 4-way nav, per-bay SWAP pairing, 0-card SKIP, hints & CSS)', () => {
  it('enforces a 250 ms confirm debounce on mount and across Overhaul → Module step transitions', () => {
    let now = 1000;
    const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => now);
    try {
      const p1 = pilotInput('wpn_spread', []);
      const overOffer = offerOf(overhaulStep('wpn_spread'));
      const modOffer = offerOf(moduleStep());
      const { onDraftAction } = mount(overOffer, [p1, null], undefined, undefined, REFIT_CONFIRM_DEBOUNCE_MS);

      // Immediate confirm on mount is debounced.
      tap('Enter');
      expect(onDraftAction).not.toHaveBeenCalled();

      // Still debounced at 249 ms.
      now += REFIT_CONFIRM_DEBOUNCE_MS - 1;
      tap('Enter');
      expect(onDraftAction).not.toHaveBeenCalled();

      // Accepted at >= 250 ms.
      now += 1;
      tap('Enter');
      expect(onDraftAction).toHaveBeenCalledExactlyOnceWith(0, 'pick_0');

      // Step transition Overhaul -> Module re-arms the 250 ms debounce so rapid double-taps cannot auto-pick Module card 0.
      act(() => root!.render(createElement(DraftPickerOverlay, {
        offer: modOffer,
        pilots: [p1, null],
        onDraftAction,
      })));
      tap('Enter');
      expect(onDraftAction).toHaveBeenCalledTimes(1);

      now += REFIT_CONFIRM_DEBOUNCE_MS;
      tap('Enter');
      expect(onDraftAction).toHaveBeenCalledTimes(2);
      expect(onDraftAction).toHaveBeenLastCalledWith(0, 'pick_0');
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('R4-Neon #4: debounces Tab-focused Enter/Space within 250 ms of mount and step transition while keeping real mouse clicks instant', () => {
    let now = 2000;
    const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => now);
    try {
      const p1 = pilotInput('wpn_spread', []);
      const overOffer = offerOf(overhaulStep('wpn_spread'));
      const modOffer = offerOf(moduleStep());
      const { c, onDraftAction } = mount(overOffer, [p1, null], undefined, undefined, REFIT_CONFIRM_DEBOUNCE_MS);

      // Tab focuses card 0 (which carries data-confirm-focused -> intercepted by useModalFocusTrap).
      tap('Tab');
      const card0 = q(c, 'refit-card-p1-0')!;
      expect(document.activeElement).toBe(card0);
      expect(card0.getAttribute('data-confirm-focused')).toBe('true');

      // Enter and Space within 250 ms of mount MUST be debounced.
      tap('Enter');
      tap(' ');
      expect(onDraftAction).not.toHaveBeenCalled();

      now += REFIT_CONFIRM_DEBOUNCE_MS - 1;
      tap('Enter');
      tap(' ');
      expect(onDraftAction).not.toHaveBeenCalled();

      // At >= 250 ms, Tab-focused Space confirms cleanly.
      now += 1;
      tap(' ');
      expect(onDraftAction).toHaveBeenCalledExactlyOnceWith(0, 'pick_0');

      // Step transition Overhaul -> Module re-arms the 250 ms debounce for Tab-focused Enter/Space.
      act(() =>
        root!.render(
          createElement(DraftPickerOverlay, {
            offer: modOffer,
            pilots: [p1, null],
            onDraftAction,
            confirmDebounceMs: REFIT_CONFIRM_DEBOUNCE_MS,
          }),
        ),
      );
      tap('Tab');
      expect(document.activeElement).toBe(q(c, 'refit-card-p1-0'));
      tap('Enter');
      tap(' ');
      expect(onDraftAction).toHaveBeenCalledTimes(1);

      // A genuine mouse click (detail > 0) stays immediately responsive inside the 250 ms window.
      act(() => {
        q(c, 'refit-card-p1-1')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
      });
      expect(onDraftAction).toHaveBeenCalledTimes(2);
      expect(onDraftAction).toHaveBeenLastCalledWith(0, 'pick_1');
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('4-way stepPaneCursor reaches REROLL from every 1P card column and 2P column without DOM layout, and reaches SWAP CANCEL/SKIP', () => {
    // 1P horizontal cards: card 0, 1, or 2 + ArrowDown -> REROLL (index 3); ArrowUp -> card 0.
    const { c } = mount(offerOf(moduleStep()), [pilotInput('wpn_spread', []), null]);
    tap('ArrowRight');
    tap('ArrowRight');
    expect(q(c, 'refit-card-p1-2')!.classList.contains('has-cursor')).toBe(true);
    tap('ArrowDown');
    expect(q(c, 'refit-reroll-p1')!.classList.contains('has-cursor')).toBe(true);
    tap('ArrowUp');
    expect(q(c, 'refit-card-p1-0')!.classList.contains('has-cursor')).toBe(true);

    // SWAP drawer: bay 0 -> Down -> bay 3 -> Down -> CANCEL; bay 5 -> Down -> SKIP.
    act(() => root!.render(createElement(DraftPickerOverlay, {
      offer: offerOf(swapStep()),
      pilots: [pilotInput('wpn_spread', SHRIKE_FULL), null],
      onDraftAction: vi.fn(),
      confirmDebounceMs: 0,
    })));
    tap('ArrowDown');
    expect(q(c, 'refit-bay-p1-3')!.classList.contains('has-cursor')).toBe(true);
    tap('ArrowDown');
    expect(q(c, 'refit-swap-cancel-p1')!.classList.contains('has-cursor')).toBe(true);
    tap('ArrowRight');
    expect(q(c, 'refit-swap-skip-p1')!.classList.contains('has-cursor')).toBe(true);
  });

  it('computes per-bay SWAP pairingWarning from remaining 5 bays + incoming candidate', () => {
    const modules = [...SHRIKE_FULL.slice(0, 5), 'sys_tac_salvage_rig'] as const;
    const { c } = mount(offerOf(swapStep('sys_hull_graze_battery')), [pilotInput('wpn_spread', modules, { shieldCharges: 2 }), null]);
    // Bay 0 keeps Salvage Rig in bay 5 -> shows both shield clamp + pairing warning.
    expect(q(c, 'refit-swap-warn-p1')!.textContent).toMatch(/DROPS 1 HELD SHIELD.*Graze Battery blocks charge/);
    // Move to Bay 5 (Salvage Rig): replacing Salvage Rig with Graze Battery resolves the conflict!
    tap('ArrowDown');
    tap('ArrowRight');
    tap('ArrowRight');
    expect(q(c, 'refit-bay-p1-5')!.classList.contains('has-cursor')).toBe(true);
    expect(q(c, 'refit-swap-warn-p1')!.textContent).toBe('STATS SHOWN = CHANGE AFTER SWAP');
  });

  it('provides a 0-card Overhaul SKIP fallback dispatching pick_0', () => {
    const emptyOverhaul = offerOf(refitState({ slotQueue: ['overhaul', 'module'], slotIndex: 0, overhaulOptions: [] }));
    const { c, onDraftAction } = mount(emptyOverhaul, [pilotInput('wpn_spread', []), null]);
    expect(q(c, 'refit-skip-p1')).not.toBeNull();
    expect(q(c, 'refit-skip-p1')!.textContent).toBe('SKIP');
    tap('Enter');
    expect(onDraftAction).toHaveBeenCalledExactlyOnceWith(0, 'pick_0');
  });

  it('shows BACK hint ONLY when a pilot pane is in swap mode', () => {
    expect(formatPaneHint('ARROWS/D-PAD · Z/A PICK · X/B BACK', 'cards')).toBe('ARROWS/D-PAD · Z/A PICK');
    expect(formatPaneHint('ARROWS/D-PAD · Z/A PICK · X/B BACK', 'swap')).toBe('ARROWS/D-PAD · Z/A PICK · X/B BACK');
    expect(formatPaneHint('PAD 1 · D-PAD · A PICK · B BACK', 'cards')).toBe('PAD 1 · D-PAD · A PICK');
    expect(formatPaneHint('PAD 1 · D-PAD · A PICK · B BACK', 'swap')).toBe('PAD 1 · D-PAD · A PICK · B BACK');

    const { c } = mount(offerOf(overhaulStep('wpn_spread')), [pilotInput('wpn_spread', []), null]);
    expect(q(c, 'refit-prompt')!.textContent).not.toContain('BACK');
    act(() => root!.render(createElement(DraftPickerOverlay, {
      offer: offerOf(swapStep()),
      pilots: [pilotInput('wpn_spread', SHRIKE_FULL), null],
      onDraftAction: vi.fn(),
      confirmDebounceMs: 0,
    })));
    expect(q(c, 'refit-prompt')!.textContent).toContain('BACK');
  });

  it('gates :hover highlight to pointer modality and enforces Refit inset cursor specificity + P1 hint AA contrast', () => {
    resetInputModality();
    const { c } = mount(offerOf(overhaulStep('wpn_spread')), [pilotInput('wpn_spread', []), null]);
    expect(q(c, 'refit-bay')!.getAttribute('data-modality')).toBe('keyboard');
    act(() => dispatchModality({ type: 'pointerDown', x: 5, y: 5 }));
    expect(q(c, 'refit-bay')!.getAttribute('data-modality')).toBe('pointer');
    act(() => resetInputModality());

    expect(CSS).not.toMatch(/^\.fs-rb-card:hover/m);
    expect(CSS).toContain(".fs-rb[data-modality='pointer'] .fs-rb-card:hover");
    expect(CSS).toMatch(/\.fs-root \.fs-rb \.has-cursor\s*\{[^}]*outline-color:\s*var\(--rb-cursor\);[^}]*outline-offset:\s*calc\(-1 \* var\(--px\)\)/);
    expect(CSS).toContain('.fs-rb-hint.is-p1 { color: var(--p1-bright); }');
  });
});

describe('BUG-69: cursor travel follows the touch grid', () => {
  const pilots = [pilotInput('wpn_spread', SYSTEM_MODULE_ORDER.slice(0, 6)), null] as const;
  const cards = refitState({ slotIndex: 1, moduleOptions: SYSTEM_MODULE_ORDER.slice(6, 9) });
  const swap = { ...cards, pendingSwapModuleId: SYSTEM_MODULE_ORDER[6]! };
  const navFor = (state: PilotRefitState, touch: 'narrow' | 'wide' | null) => buildRefitBayView(offerOf(state), pilots, undefined, touch).pilots[0]!.nav;

  it('stacked cards: Down walks card by card before Reroll', () => {
    const narrow = navFor(cards, 'narrow');
    expect(layoutRows(narrow)).toEqual([[0], [1], [2], [3]]);
    expect(stepPaneCursor(narrow, 0, 'down')).toBe(1);
    for (const touch of ['wide', null] as const) expect(stepPaneCursor(navFor(cards, touch), 0, 'down')).toBe(3);
  });

  it('two-column SWAP bays: Down from bay 0 reaches bay 2', () => {
    const narrow = navFor(swap, 'narrow');
    expect(narrow.kind).toBe('swap');
    expect(stepPaneCursor(narrow, 0, 'down')).toBe(2);
    expect(stepPaneCursor(narrow, 1, 'right')).toBe(1);
    expect(stepPaneCursor(narrow, 5, 'down')).toBe(SWAP_SKIP_INDEX);
    for (const touch of ['wide', null] as const) expect(stepPaneCursor(navFor(swap, touch), 0, 'down')).toBe(3);
  });

  it('2P panes keep two bay columns on wide touch screens', () => {
    const pane = buildRefitBayView(offerOf(swap), pilots).pilots[0]!.pane;
    expect(paneNavModel(pane, 'coop', 'k', 6, 'wide').cols).toBe(2);
    expect(paneNavModel(pane, 'coop', 'k', 6, null).cols).toBe(3);
  });

  it('the mounted bay reads the same media queries as touchRefit.css', () => {
    const touchCss = readFileSync(resolve(__dirname, '../../src/ui/styles/touchRefit.css'), 'utf8');
    expect(touchCss).toContain('@media (pointer: coarse) and (min-width: 680px)');
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)', addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    try {
      const { c } = mount(offerOf(cards), pilots);
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      });
      expect(c.querySelector('[data-focused="true"]')!.getAttribute('data-nav-index')).toBe('1');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// Keep the slot-kind import exercised for type coverage of crate steps.
const _crate: RefitSlotKind = 'crate_module';
void _crate;
