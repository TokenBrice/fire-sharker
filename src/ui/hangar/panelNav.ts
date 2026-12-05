// Fire Sharker v0.2 — Hangar Arsenal panel ↔ zoned single-cursor plumbing.
//
// The whole Hangar is ONE zoned `useFocusNav` index space (topbar · coop · bay · tabs · inspector, then the
// active Arsenal panel). Panels allocate local indices 0..n-1 in render order, tag each stop with the
// `HangarSubject` it represents (so the live Inspector follows focus) and report `n` so the screen can
// size the cursor space. Every panel stop lives in the `arsenal` zone.
import { createElement, useLayoutEffect, type ReactNode } from 'react';
import type { GameActions, HangarTabId } from '@app/hudStore';
import type { ModuleSlot } from '@content/types';
import type { PilotLoadout, SquadronSaveV1 } from '@content/saveTypes';
import type { FocusNavItemProps } from '../nav/useFocusNav';
import { Icon, cx } from '../kit';
import type { HangarSubject, Ribbon } from './hangarModel';

export interface PanelItemOptions {
  readonly disabled?: boolean;
  /** What the Inspector shows while this stop holds the cursor. */
  readonly subject?: HangarSubject;
}

export interface PanelNav {
  readonly item: (local: number, opts?: PanelItemOptions) => FocusNavItemProps;
  readonly setCount: (count: number) => void;
  /** Pointer travel over a card (pointer modality only): preview it in the Inspector without moving the cursor. */
  readonly inspect: (subject: HangarSubject) => void;
}

export type HangarTab = HangarTabId;

export interface HangarPanelProps {
  readonly save: SquadronSaveV1;
  readonly pilot: 0 | 1;
  readonly loadout: PilotLoadout;
  readonly actions: GameActions;
  readonly nav: PanelNav;
  /** Switch tab; optionally land the cursor on the first stop whose subject matches. */
  readonly goToTab: (tab: HangarTab, match?: (s: HangarSubject) => boolean) => void;
  /** Jump to the Modules tab, focused on the first module for `slot`. */
  readonly browseSlot: (slot: ModuleSlot) => void;
  /** `CLASSIFIED · HIGHER TECH LEVELS` disclosure state for this tab. */
  readonly classifiedOpen: boolean;
  readonly onToggleClassified: () => void;
  /** Subject currently shown in the Inspector (drives card highlight / preview morph). */
  readonly inspecting: HangarSubject | null;
}

/**
 * Sequential local index allocator for one panel render.
 *
 * Locked items stay *navigable* on purpose (a gamepad pilot must be able to reach a locked
 * card to read why it is locked); `NavButton`'s `aria-disabled` guard blocks activation.
 */
export function createAllocator(nav: PanelNav): {
  next(subject?: HangarSubject): FocusNavItemProps;
  readonly count: () => number;
} {
  let n = 0;
  return {
    next: (subject) => nav.item(n++, subject === undefined ? undefined : { subject }),
    count: () => n,
  };
}

export function useReportCount(nav: PanelNav, count: number): void {
  const { setCount } = nav;
  useLayoutEffect(() => {
    setCount(count);
  }, [setCount, count]);
}

/**
 * Runs a crafting / unlock action. The cabinet cue is NOT played here: the GameController
 * craft path (`craftEvolution` / `craftModuleTier` / `unlockBlueprintWithFragments`)
 * already plays exactly one `ui_confirm` on success or `ui_error` on refusal.
 */
export function craftWithCue(_actions: GameActions, craft: () => boolean): void {
  craft();
}

// ─────────────────────────────────────────────────────────────────────────────
// Shared Arsenal parts (plain createElement so this module stays a .ts file)
// ─────────────────────────────────────────────────────────────────────────────

/** Card state ribbon (EQUIPPED · OWNED · CRAFTABLE · NEED X · NEEDS BLUEPRINT · CLASSIFIED). */
export function StateRibbon(p: { readonly ribbon: Ribbon; readonly testId?: string }) {
  return createElement('span', { className: cx('fs-hangar-ribbon', `tone-${p.ribbon.tone}`), 'data-testid': p.testId }, p.ribbon.label);
}

/**
 * Single collapsed `CLASSIFIED · HIGHER TECH LEVELS` teaser for non-playable previews. Children only mount
 * (and only join spatial nav) while open, so a closed disclosure never leaves zero-size phantom stops.
 */
export function ClassifiedDisclosure(p: {
  readonly tab: HangarTab;
  readonly nav: FocusNavItemProps;
  readonly open: boolean;
  readonly count: number;
  readonly onToggle: () => void;
  readonly children: ReactNode;
}) {
  if (p.count === 0) return null;
  const summary = createElement(
    'summary',
    {
      ...p.nav,
      className: 'fs-hangar-classified-bar',
      'data-testid': `classified-toggle-${p.tab}`,
      'aria-expanded': p.open,
      onClick: (e: { preventDefault(): void }) => {
        e.preventDefault();
        p.onToggle();
      },
    },
    createElement(Icon, { name: 'lock', size: 12 }),
    createElement('b', null, 'CLASSIFIED · HIGHER TECH LEVELS'),
    createElement('span', { className: 'fs-hangar-classified-count' }, `${p.count} FILE${p.count === 1 ? '' : 'S'}`),
    createElement('span', { className: 'fs-hangar-classified-hint' }, p.open ? 'HIDE' : 'REVEAL'),
    createElement(Icon, { name: p.open ? 'arrowUp' : 'arrowDown', size: 10 }),
  );
  return createElement(
    'details',
    { className: cx('fs-hangar-classified', p.open && 'is-open'), open: p.open, 'data-testid': `classified-${p.tab}` },
    summary,
    p.open ? createElement('div', { className: 'fs-hangar-classified-body' }, p.children) : null,
  );
}
