// Fire Sharker v0.4 — 3-Tab Mirror Hangar panel <-> zoned single-cursor plumbing.
//
// The whole Hangar is ONE zoned `useFocusNav` index space (topbar · coop · bay · tabs · inspector, then the
// active Arsenal panel). Panels allocate local indices 0..n-1 in render order, tag each stop with the
// `HangarSubject` it represents (so the live Inspector follows focus) and report `n` so the screen can
// size the cursor space.
import { createElement, useLayoutEffect } from 'react';
import type { GameActions, HangarTabIdV3, MirrorHudNode } from '@app/hudStore';
import type { PilotLoadoutV3, SquadronSaveV3 } from '@content/saveTypes';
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

export type HangarTab = HangarTabIdV3;

export interface HangarPanelProps {
  readonly save: SquadronSaveV3;
  readonly mirrorNodes: readonly MirrorHudNode[];
  readonly coop: boolean;
  readonly pilot: 0 | 1;
  readonly loadout: PilotLoadoutV3;
  readonly actions: GameActions;
  readonly nav: PanelNav;
  /** Switch tab; optionally land the cursor on the first stop whose subject matches. */
  readonly goToTab: (tab: HangarTab, match?: (s: HangarSubject) => boolean) => void;
  /** Subject currently shown in the Inspector (drives card highlight / preview morph). */
  readonly inspecting: HangarSubject | null;
}

/**
 * Sequential local index allocator for one panel render.
 * Locked items stay navigable so gamepad pilots can reach and inspect them;
 * `NavButton`'s `aria-disabled` guard blocks activation.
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
 * Runs a Hangar mutation. The cabinet cue is NOT played here: `GameController`
 * already plays exactly one `ui_confirm` on success or `ui_error` on refusal.
 */
export function craftWithCue(_actions: GameActions, craft: () => boolean): void {
  craft();
}

/** Card state ribbon (EQUIPPED · OWNED · UNLOCK · READY · MAXED · …). */
export function StateRibbon(p: { readonly ribbon: Ribbon; readonly testId?: string }) {
  return createElement('span', { className: cx('fs-hangar-ribbon', `tone-${p.ribbon.tone}`), 'data-testid': p.testId }, p.ribbon.label);
}
