/**
 * Capacitor economy: every credit source funnels through `creditCapacitor`, which
 * applies the pilot's resolved chassis rate modifier (under the +50% ceiling; Graze Battery
 * pilots accept graze credit only) and routes units either into the shield-charge gauge
 * (clamped at 100%) or, when all charges are held, into bomb fragments at 25% by default.
 * Reserve Pump routes 50% with an empty bay and 12.5% with any stock.
 * Passive `trickle` never feeds bomb fragments. Volt Wasp (no bomb bay) banks every
 * `600_000` full-shield overflow into a flat `+5,000` Score burst instead.
 */
import { BOMB_OVERFLOW_RATE_BPS, GAUGE_FULL, SYS_FLAG, SYSTEM_MODULE_PARAMS } from '@sim/constants';
import { maxInt, minInt, scaleBps } from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import { effectiveBombStockCap, effectiveCapacitorRateBps, hasSystemFlag, usesHalfCharges } from '@sim/state/pilotStats';
import type { PlayerState, WorldState } from '@sim/state/world';

/** `cell`: a collected Salvage Rig shield cell; `catch`: KX-6 Cobalt Glaive Kinetic Catch. */
export type CapSource = 'trickle' | 'graze' | 'kill' | 'medal' | 'close_kill' | 'cell' | 'catch';

/** Volt Wasp `no_bomb_bay`: raw Capacitor per full-shield overflow step that pays one Score burst. */
export const WASP_OVERFLOW_SCORE_STEP_CAP = 600_000;
/** Volt Wasp `no_bomb_bay`: flat Score paid per overflow step (0 DPS, 0 bombs). */
export const WASP_OVERFLOW_SCORE_BURST = 5_000;

/** Routes raw units into the bomb-fragment gauge, minting one stock unit (a bomb, or a half-charge under Split Charges) at `GAUGE_FULL`. */
function routeBombFragments(world: WorldState, p: PlayerState, units: number): void {
  const maxBombs = effectiveBombStockCap(p);
  if (maxBombs <= 0) {
    p.bombFragmentGauge = 0;
    return;
  }
  p.bombFragmentGauge += units;
  while (p.bombFragmentGauge >= GAUGE_FULL && p.bombs < maxBombs) {
    p.bombFragmentGauge -= GAUGE_FULL;
    p.bombs += 1;
    const e = pushEvent(world.events, 'pickup_collected', world.tick, p.pilot);
    if (e !== null) e.kind = 'bomb';
  }
  if (p.bombs >= maxBombs) p.bombFragmentGauge = minInt(p.bombFragmentGauge, GAUGE_FULL);
}

/**
 * Direct bomb fragments (graze `BOMB_FRAG_GRAZE_DIRECT`, Demolition refunds), bypassing the capacitor rate
 * modifier (graze callers gate on `capacitorLockoutTicks === 0`).
 */
export function addBombFragments(world: WorldState, p: PlayerState, rawUnits: number): void {
  routeBombFragments(world, p, rawUnits);
}

/** Full-bomb fractions (Rail Feast) buy twice as many stock units under Split Charges. */
export function grantFullBombFractionFragments(world: WorldState, p: PlayerState, bps: number): void {
  routeBombFragments(world, p, scaleBps(usesHalfCharges(p) ? 2 * GAUGE_FULL : GAUGE_FULL, bps));
}

/** Adds one stock unit (a Split Charges half-charge) up to the bay ceiling; false when the bay is full. */
export function addBombStockUnit(p: PlayerState): boolean {
  if (p.bombs >= effectiveBombStockCap(p)) return false;
  p.bombs += 1;
  return true;
}

/**
 * Credits `rawUnits` to pilot `p`. Returns the units actually added (0 when gated).
 * While charges remain the capacitor gauge fills up to `GAUGE_FULL`; with a full
 * shield a fraction of the scaled units flows into bomb fragments
 * (never from passive `trickle`). Graze Battery (`GRAZE_BATTERY`) pilots take credit from grazes only.
 */
export function creditCapacitor(world: WorldState, p: PlayerState, rawUnits: number, source: CapSource): number {
  if (!p.active || p.status !== 'Alive' || p.iFrames > 0 || p.capacitorLockoutTicks > 0) return 0;
  // The final grace tick still counts down in Step 3 while invulnerability holds: gate on both.
  if (world.timeline.sectorClearInvuln || world.timeline.sectorClearGraceTicks > 0 || rawUnits <= 0) return 0;
  if (source === 'trickle' && world.timeline.isBossSegment) return 0;
  if (source !== 'graze' && hasSystemFlag(p, SYS_FLAG.GRAZE_BATTERY)) return 0;

  const scaled = scaleBps(rawUnits, effectiveCapacitorRateBps(p));
  if (scaled <= 0) return 0;

  if (p.shieldCharges >= p.combatStats.maxShieldCharges) {
    // Passive trickle never feeds bomb fragments; Volt Wasp banks full-shield overflow into Score bursts.
    if (source === 'trickle') return 0;
    if (p.combatStats.maxBombs <= 0) {
      p.waspCapOverflowAccum += scaled;
      while (p.waspCapOverflowAccum >= WASP_OVERFLOW_SCORE_STEP_CAP) {
        p.waspCapOverflowAccum -= WASP_OVERFLOW_SCORE_STEP_CAP;
        world.economy.score += WASP_OVERFLOW_SCORE_BURST;
      }
      return scaled;
    }
    // Sample stock once, even if this credit mints the first bomb or half-charge.
    const overflowBps = hasSystemFlag(p, SYS_FLAG.RESERVE_PUMP)
      ? (p.bombs <= 0 ? SYSTEM_MODULE_PARAMS.reservePumpEmptyBps : SYSTEM_MODULE_PARAMS.reservePumpLoadedBps)
      : BOMB_OVERFLOW_RATE_BPS;
    const overflowUnits = scaleBps(scaled, overflowBps);
    routeBombFragments(world, p, overflowUnits);
    return overflowUnits;
  }
  const next = minInt(p.capacitorGauge + scaled, GAUGE_FULL);
  const added = maxInt(0, next - p.capacitorGauge);
  p.capacitorGauge = next;
  return added;
}
