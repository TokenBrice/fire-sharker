// Fire Sharker v0.1 — Hangar panel ↔ single-cursor plumbing.
//
// The whole Hangar is ONE `useFocusNav` index space: header items, then the 4 tabs, then
// the active panel's items. Panels allocate local indices 0..n-1 in render order and
// report `n` so the screen can size the cursor space (spatial nav does the rest).
import { useLayoutEffect } from 'react';
import type { GameActions } from '@app/hudStore';
import type { PilotLoadout, SquadronSaveV1 } from '@content/saveTypes';
import type { FocusNavItemProps } from '../nav/useFocusNav';

export interface PanelNav {
  readonly item: (local: number, opts?: { disabled?: boolean }) => FocusNavItemProps;
  readonly setCount: (count: number) => void;
}

export type HangarTab = 'loadout' | 'evolutions' | 'blueprints' | 'modules';

export interface HangarPanelProps {
  readonly save: SquadronSaveV1;
  readonly pilot: 0 | 1;
  readonly loadout: PilotLoadout;
  readonly actions: GameActions;
  readonly nav: PanelNav;
  readonly goToTab: (tab: HangarTab) => void;
}

/**
 * Sequential local index allocator for one panel render.
 *
 * Locked items stay *navigable* on purpose (a gamepad pilot must be able to reach a locked
 * card to read why it is locked); `NavButton`'s `aria-disabled` guard blocks activation.
 */
export function createAllocator(nav: PanelNav): {
  next(): FocusNavItemProps;
  readonly count: () => number;
} {
  let n = 0;
  return {
    next: () => nav.item(n++),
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
