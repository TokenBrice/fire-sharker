// Fire Sharker v0.2 — Hangar Arsenal panel ↔ zoned single-cursor plumbing.
//
// The whole Hangar is ONE zoned `useFocusNav` index space (topbar · coop · bay · tabs · inspector, then the
// active Arsenal panel). Panels allocate local indices 0..n-1 in render order, tag each stop with the
// `HangarSubject` it represents (so the live Inspector follows focus) and report `n` so the screen can
// size the cursor space. Every panel stop lives in the `arsenal` zone.
import { createElement, useLayoutEffect } from 'react';
import type { GameActions, HangarTabId } from '@app/hudStore';
import type { ModuleSlot } from '@content/types';
import type { PilotLoadout, SquadronSaveV2 } from '@content/saveTypes';
import type { FocusNavItemProps } from '../nav/useFocusNav';
import { cx } from '../kit';
import type { HangarSubject, Ribbon } from './hangarModel';

export interface PanelItemOptions {
  readonly disabled?: boolean;
  /** What the Inspector shows while this stop holds the cursor. */
  readonly subject?: HangarSubject;
  /** Focus zone inside the Arsenal pane (`'arsenal'` default; `'subtabs'` for Squadron sub-pills). */
  readonly zone?: 'arsenal' | 'subtabs';
}

export interface PanelNav {
  readonly item: (local: number, opts?: PanelItemOptions) => FocusNavItemProps;
  readonly setCount: (count: number) => void;
  /** Pointer travel over a card (pointer modality only): preview it in the Inspector without moving the cursor. */
  readonly inspect: (subject: HangarSubject) => void;
  /** Explicitly sync or clear the Inspector subject (e.g. when switching Squadron sub-pills). */
  readonly syncInspect: (subject: HangarSubject | null) => void;
  /** Clear remembered cursor memory for the `arsenal` zone (e.g. when switching sub-pills). */
  readonly resetArsenalZone: () => void;
}

export type HangarTab = HangarTabId;

export interface HangarPanelProps {
  readonly save: SquadronSaveV2;
  readonly coop: boolean;
  readonly pilot: 0 | 1;
  readonly loadout: PilotLoadout;
  readonly actions: GameActions;
  readonly nav: PanelNav;
  /** Switch tab; optionally land the cursor on the first stop whose subject matches. */
  readonly goToTab: (tab: HangarTab, match?: (s: HangarSubject) => boolean) => void;
  /** Jump to the Modules tab, focused on the first module for `slot`. */
  readonly browseSlot: (slot: ModuleSlot) => void;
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
  next(subject?: HangarSubject, opts?: Omit<PanelItemOptions, 'subject'>): FocusNavItemProps;
  readonly count: () => number;
} {
  let n = 0;
  return {
    next: (subject, opts) =>
      nav.item(
        n++,
        subject === undefined && opts === undefined
          ? undefined
          : { ...(subject !== undefined ? { subject } : {}), ...opts },
      ),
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

/** Card state ribbon (EQUIPPED · OWNED · CRAFTABLE · NEED X · NEEDS BLUEPRINT · TECH LOCKED). */
export function StateRibbon(p: { readonly ribbon: Ribbon; readonly testId?: string }) {
  return createElement('span', { className: cx('fs-hangar-ribbon', `tone-${p.ribbon.tone}`), 'data-testid': p.testId }, p.ribbon.label);
}
