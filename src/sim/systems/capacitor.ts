/**
 * Capacitor economy: every credit source funnels through `creditCapacitor`, which
 * applies the loadout rate modifier and routes units either into the shield-charge
 * gauge (clamped at 100%) or, when all charges are held, 1:1 into bomb fragments.
 */
import { getActiveBoonValue } from '@content/boons';
import { LOADOUT_FLAG } from '@content/types';
import { BPS_ONE, GAUGE_FULL, MAX_CAPACITOR_BONUS_BPS } from '@sim/constants';
import { clampInt, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import type { PlayerState, WorldState } from '@sim/state/world';

export type CapSource = 'trickle' | 'graze' | 'kill' | 'medal' | 'close_kill' | 'tempest';

const GRAZE_OVERCHARGE_BPS = 2_500;
const MIN_CAPACITOR_BONUS_BPS = -9_000;

/** Routes raw units into the bomb-fragment gauge, minting whole bombs at `GAUGE_FULL`. */
function routeBombFragments(world: WorldState, p: PlayerState, units: number): void {
  p.bombFragmentGauge += units;
  while (p.bombFragmentGauge >= GAUGE_FULL && p.bombs < p.loadout.maxBombs) {
    p.bombFragmentGauge -= GAUGE_FULL;
    p.bombs += 1;
    const e = pushEvent(world.events, 'pickup_collected', world.tick, p.pilot);
    if (e !== null) e.kind = 'bomb';
  }
  if (p.bombs >= p.loadout.maxBombs) p.bombFragmentGauge = minInt(p.bombFragmentGauge, GAUGE_FULL);
}

/** Direct graze bomb fragments (`BOMB_FRAG_GRAZE_DIRECT`), bypassing the capacitor rate modifier. */
export function addBombFragments(world: WorldState, p: PlayerState, rawUnits: number): void {
  routeBombFragments(world, p, rawUnits);
}

/**
 * Credits `rawUnits` to pilot `p`. Returns the units actually added (0 when gated).
 * While charges remain the capacitor gauge fills up to `GAUGE_FULL`; with a full
 * shield the same units flow 1:1 into bomb fragments. `extraBonusBps` is a source-specific
 * rate bonus that joins the loadout bonus under the same +50% ceiling (never on the Phantom).
 */
export function creditCapacitor(
  world: WorldState,
  p: PlayerState,
  rawUnits: number,
  source: CapSource,
  extraBonusBps = 0,
): number {
  if (!p.active || p.status !== 'Alive' || p.iFrames > 0 || p.capacitorLockoutTicks > 0) return 0;
  // The final grace tick still counts down in Step 3 while invulnerability holds: gate on both.
  if (world.timeline.sectorClearInvuln || world.timeline.sectorClearGraceTicks > 0 || rawUnits <= 0) return 0;
  if (source === 'trickle' && world.timeline.isBossSegment) return 0;

  let scaled = rawUnits;
  if (source !== 'tempest') {
    const isPhantom = (p.loadout.flags & LOADOUT_FLAG.PHANTOM_LOCK) !== 0;
    const capCeiling = isPhantom ? 0 : MAX_CAPACITOR_BONUS_BPS;
    // Phantom hard-blocks positive bonuses (ceiling 0) while still honoring negative Prototype drawbacks.
    let effectiveBonus = clampInt(p.loadout.capacitorRateBonusBps, MIN_CAPACITOR_BONUS_BPS, capCeiling);
    const appliedExtra = isPhantom ? minInt(0, extraBonusBps) : extraBonusBps;
    effectiveBonus = clampInt(effectiveBonus + appliedExtra, MIN_CAPACITOR_BONUS_BPS, capCeiling);
    // v0.4 Aegis Boon: Emergency Bulwark (+25%..+60% Capacitor recharge when down to 1 life; respects ceiling & Phantom lock).
    if (!isPhantom && p.lives <= 1) {
      const bulwarkBps = getActiveBoonValue(p.boons, 'boon_aegis_emergency_bulwark');
      if (bulwarkBps > 0) {
        effectiveBonus = minInt(effectiveBonus + bulwarkBps, capCeiling);
      }
    }
    if (!isPhantom && source === 'graze' && p.retrofits.includes('rf_graze_overcharge')) {
      effectiveBonus = minInt(effectiveBonus + GRAZE_OVERCHARGE_BPS, capCeiling);
    }
    scaled = scaleBps(rawUnits, BPS_ONE + effectiveBonus);
  }
  if (scaled <= 0) return 0;

  if (p.shieldCharges >= p.loadout.maxShieldCharges) {
    routeBombFragments(world, p, scaled);
    return scaled;
  }
  const next = minInt(p.capacitorGauge + scaled, GAUGE_FULL);
  const added = maxInt(0, next - p.capacitorGauge);
  p.capacitorGauge = next;
  return added;
}
