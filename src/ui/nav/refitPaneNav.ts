// Fire Sharker — pure Refit Bay pane navigation (cards, inline SWAP drawer, ready / benched). No React, no DOM.
import type { DraftAction } from '@content/v07SimTypes';
import type { NavDir } from './spatial';

export type RefitPaneKind = 'cards' | 'swap' | 'ready' | 'benched';

export interface PaneNavModel {
  readonly kind: RefitPaneKind;
  /** Action fired when item `i` is confirmed (`null` = inert slot). */
  readonly actions: readonly (DraftAction | null)[];
  readonly disabled: readonly boolean[];
  /** Rendered column count (cards: 1 stacked / N in a row; SWAP drawer: 3, or 2 on narrow touch panes). */
  readonly cols: number;
  /** Stable identity: a change resets this pilot's cursor (new step / reroll / swap open). */
  readonly key: string;
}

export const MAX_REFIT_CARDS = 3;
export const SWAP_BAY_COUNT = 6;
export const SWAP_GRID_COLS = 3;
export const SWAP_CANCEL_INDEX = SWAP_BAY_COUNT;
export const SWAP_SKIP_INDEX = SWAP_BAY_COUNT + 1;

const PICK_ACTIONS: readonly DraftAction[] = ['pick_0', 'pick_1', 'pick_2'];
const SWAP_ACTIONS: readonly DraftAction[] = ['swap_0', 'swap_1', 'swap_2', 'swap_3', 'swap_4', 'swap_5'];

/**
 * Cards pane: `cardCount` (1..3) pick items, then — on Module / Crate steps only — a Reroll item.
 * `reroll === null` hides it entirely (Overhaul); `{ enabled: false }` renders it disabled (`0` left).
 * When `allowEmptySkip` is true and `cardCount === 0` (exhausted Overhaul fallback), exposes a single
 * `'pick_0'` SKIP action matching the sim's clean-skip contract.
 */
export function buildCardsPaneNav(
  cardCount: number,
  reroll: { readonly enabled: boolean } | null,
  cols: number,
  key: string,
  allowEmptySkip = false,
): PaneNavModel {
  const n = Math.max(0, Math.min(MAX_REFIT_CARDS, cardCount));
  const actions: (DraftAction | null)[] = n === 0 && allowEmptySkip ? ['pick_0'] : PICK_ACTIONS.slice(0, n);
  const disabled: boolean[] = actions.map(() => false);
  if (reroll !== null) {
    actions.push('reroll');
    disabled.push(!reroll.enabled);
  }
  return { kind: 'cards', actions, disabled, cols: Math.max(1, cols), key };
}

/** Inline SWAP drawer: 6 bay tiles in `cols` columns (`swap_0..5`, empty bays disabled) + Cancel + Skip. */
export function buildSwapPaneNav(filledBays: number, key: string, cols: number = SWAP_GRID_COLS): PaneNavModel {
  const actions: (DraftAction | null)[] = [...SWAP_ACTIONS, 'swap_cancel', 'swap_skip'];
  const disabled = actions.map((_, i) => i < SWAP_BAY_COUNT && i >= filledBays);
  return { kind: 'swap', actions, disabled, cols: Math.max(1, cols), key };
}

/** `ready` (`READY — WAITING`) and `benched` panes: zero items, zero dispatch. */
export function buildInertPaneNav(kind: 'ready' | 'benched', key: string): PaneNavModel {
  return { kind, actions: [], disabled: [], cols: 1, key };
}

export function firstEnabledIndex(m: PaneNavModel): number {
  for (let i = 0; i < m.actions.length; i++) if (m.disabled[i] !== true) return i;
  return 0;
}

/** Action for confirming item `index`, or `null` (inert pane, out of range, or disabled). */
export function paneActionAt(m: PaneNavModel, index: number): DraftAction | null {
  if (m.kind === 'ready' || m.kind === 'benched') return null;
  if (index < 0 || index >= m.actions.length || m.disabled[index] === true) return null;
  return m.actions[index] ?? null;
}

/** Back / B / X inside the SWAP drawer cancels the swap; elsewhere it is a no-op. */
export function paneCancelAction(m: PaneNavModel): DraftAction | null {
  return m.kind === 'swap' ? 'swap_cancel' : null;
}

/**
 * Pure grid step used for keyboard/gamepad navigation inside one pilot's pane (no wrap). Rows are filled
 * left→right; a trailing short row (Reroll, or Cancel/Skip) is reached from any column above it and
 * maps back proportionally. Disabled items are skipped in the travel direction.
 */
export function stepPaneCursor(m: PaneNavModel, index: number, dir: NavDir): number {
  const count = m.actions.length;
  if (count === 0) return 0;
  const rows = layoutRows(m);
  const r = rows.findIndex((row) => row.includes(index));
  if (r < 0) return firstEnabledIndex(m);
  const c = rows[r]!.indexOf(index);
  if (dir === 'left' || dir === 'right') {
    const step = dir === 'left' ? -1 : 1;
    for (let cc = c + step; cc >= 0 && cc < rows[r]!.length; cc += step) {
      const i = rows[r]![cc]!;
      if (m.disabled[i] !== true) return i;
    }
    return index;
  }
  const step = dir === 'up' ? -1 : 1;
  for (let rr = r + step; rr >= 0 && rr < rows.length; rr += step) {
    const row = rows[rr]!;
    const width = rows[r]!.length;
    const mapped = width === row.length ? c : Math.min(row.length - 1, Math.floor((c * row.length) / Math.max(1, width)));
    // nearest enabled item in the target row, preferring the mapped column
    for (let d = 0; d < row.length; d++) {
      for (const cc of d === 0 ? [mapped] : [mapped - d, mapped + d]) {
        const i = row[cc];
        if (i !== undefined && m.disabled[i] !== true) return i;
      }
    }
  }
  return index;
}

/** Row partition of the pane: SWAP = `cols`-wide bay rows + `[cancel, skip]`; cards = `cols`-wide rows + Reroll row. */
export function layoutRows(m: PaneNavModel): number[][] {
  const rows: number[][] = [];
  if (m.kind === 'swap') {
    for (let i = 0; i < SWAP_BAY_COUNT; i += m.cols) {
      const row: number[] = [];
      for (let j = i; j < Math.min(SWAP_BAY_COUNT, i + m.cols); j++) row.push(j);
      rows.push(row);
    }
    rows.push([SWAP_CANCEL_INDEX, SWAP_SKIP_INDEX]);
    return rows;
  }
  const rerollIdx = m.actions.indexOf('reroll');
  const cardCount = rerollIdx >= 0 ? rerollIdx : m.actions.length;
  for (let i = 0; i < cardCount; i += m.cols) {
    const row: number[] = [];
    for (let j = i; j < Math.min(cardCount, i + m.cols); j++) row.push(j);
    rows.push(row);
  }
  if (rerollIdx >= 0) rows.push([rerollIdx]);
  return rows;
}

/** Dispatch de-duplication: one command per pane identity (a reroll / step change mints a new key). */
export function shouldDispatch(lastSentKey: string | null, paneKey: string): boolean {
  return lastSentKey !== paneKey;
}
