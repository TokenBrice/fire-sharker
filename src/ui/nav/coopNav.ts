// Fire Sharker v0.7 — shared local-2P co-op input bindings (IMPLEMENTATION_PLAN_V0.7 §3.3, Council P1-7).
//
// `coopNavBindings` is the one source→binding resolver for the Flight Deck (3.1C) and the combined Refit Bay (1D).
// This module is in the eager `ui` chunk: Refit-only navigation lives in `../overlays/useCoopRefitNav.ts`
// (async `ui-combat`), and importing it or `refitPaneNav.ts` here would create a `ui` ↔ `ui-combat` chunk cycle.
import type { CoopInputBannerState } from '@app/hudStore';
import {
  KEYBOARD_PRIMARY,
  KEYBOARD_SECONDARY,
  NO_INPUT,
  gamepadSource,
  type NavInputSource,
  type PlayerSlot,
} from './useFocusNav';

/* ------------------------------------------------------------------ */
/* Source → binding resolution (relocated verbatim)                    */
/* ------------------------------------------------------------------ */

export interface CoopNavBinding {
  readonly sources: readonly NavInputSource[];
  readonly hint: string;
}

function gamepadIndexOf(source: string): number | null {
  if (!source.startsWith('gamepad:')) return null;
  const n = Number(source.slice('gamepad:'.length));
  return Number.isInteger(n) && n >= 0 ? n : null;
}

export function bindingFor(source: NavInputSource): CoopNavBinding {
  if (source.kind === 'none') return { sources: [NO_INPUT], hint: 'INPUT DISCONNECTED · RECONNECT PAD' };
  if (source.kind === 'gamepad') return { sources: [source], hint: `PAD ${source.index + 1} · D-PAD · A PICK · B BACK` };
  return source.layout === 'primary'
    ? { sources: [source], hint: 'ARROWS/WASD · Z/ENTER PICK · X BACK' }
    : { sources: [source], hint: 'IJKL · N PICK · M BACK' };
}

export const toNavSource = (source: string): NavInputSource => {
  if (source === 'keyboard') return KEYBOARD_PRIMARY;
  const pad = gamepadIndexOf(source);
  return pad !== null ? gamepadSource(pad) : NO_INPUT;
};

/** Resolve the live co-op input assignment into one explicit nav binding per pilot. */
export function coopNavBindings(status: Pick<CoopInputBannerState, 'p1Source' | 'p2Source'>): Record<PlayerSlot, CoopNavBinding> {
  const p1 = toNavSource(status.p1Source);
  const p2 =
    status.p2Source !== null
      ? toNavSource(status.p2Source)
      : p1.kind === 'keyboard'
        ? KEYBOARD_SECONDARY
        : p1.kind === 'gamepad'
          ? KEYBOARD_PRIMARY
          : NO_INPUT;
  return { p1: bindingFor(p1), p2: bindingFor(p2) };
}
