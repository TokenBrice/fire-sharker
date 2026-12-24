import type { PilotHudSnapshot } from '@app/hudStore';
import type { SystemModuleId } from '@content/systemModules';
import { REFIT_MODULE_MINI_ICONS } from '../overlays/refitIcons';

/** HUD/touch labels for the fitted ACTIVE Module (one Active per bay). */
const ACTIVE_LABELS: readonly (readonly [SystemModuleId, string, string])[] = [
  ['sys_active_afterburner', 'AFTERBURNER', 'Boost'],
  ['sys_active_echo', 'PHANTOM ECHO', 'Echo'],
  ['sys_active_stasis', 'STASIS', 'Stasis'],
  ['sys_active_hijack', 'HIJACK', 'Tether'],
];

export interface ActiveModuleView {
  readonly id: SystemModuleId;
  readonly icon: string;
  /** Readout label on the pilot panel. */
  readonly label: string;
  /** Short touch-button label. */
  readonly button: string;
  /** Hold-to-use Active (all current Actives are tap-once). */
  readonly hold: boolean;
  /** Gauge-backed Active (Stasis Field): renders its 6-segment gauge instead of a cooldown timer. */
  readonly gauge?: boolean;
}

/** The pilot's fitted ACTIVE Module, or null when the bay carries none. */
export function fittedActiveModule(modules: readonly SystemModuleId[]): ActiveModuleView | null {
  for (const [id, label, button] of ACTIVE_LABELS) {
    if (modules.includes(id)) {
      return { id, icon: REFIT_MODULE_MINI_ICONS[id], label, button, hold: false, gauge: id === 'sys_active_stasis' };
    }
  }
  return null;
}

/** Split Charges stock in whole bombs (`3` half-charges → `1½`). */
export function formatBombStock(p: Pick<PilotHudSnapshot, 'bombs' | 'halfCharges'>): string {
  if (!p.halfCharges) return String(p.bombs);
  const whole = p.bombs >> 1;
  if ((p.bombs & 1) === 0) return String(whole);
  return whole === 0 ? '½' : `${whole}½`;
}
