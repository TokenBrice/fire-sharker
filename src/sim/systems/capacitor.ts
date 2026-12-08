/**
 * Capacitor economy: every credit source funnels through `creditCapacitor`, which
 * applies the pilot's resolved rate modifier (chassis + source-specific System Module
 * bonus + Emergency Bulwark surcharge while on the last life; all under the +50% ceiling)
 * and routes units either into the shield-charge gauge (clamped at 100%) or, when all
 * charges are held, `BOMB_OVERFLOW_RATE_BPS` (25%) of the scaled units into bomb fragments.
 * Passive `trickle` never feeds bomb fragments. Volt Wasp (no bomb bay) banks every
 * `600_000` full-shield overflow into a flat `+5,000` Score burst instead.
 */
import { BOMB_OVERFLOW_RATE_BPS, BPS_ONE, GAUGE_FULL, MAX_CAPACITOR_BONUS_BPS } from '@sim/constants';
import { clampInt, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import { MIN_CAPACITOR_BONUS_BPS, emergencyCapacitorBonusBps } from '@sim/state/pilotStats';
import type { PlayerState, WorldState } from '@sim/state/world';

export type CapSource = 'trickle' | 'graze' | 'kill' | 'medal' | 'close_kill';

/** Volt Wasp `no_bomb_bay`: raw Capacitor per full-shield overflow step that pays one Score burst. */
export const WASP_OVERFLOW_SCORE_STEP_CAP = 600_000;
/** Volt Wasp `no_bomb_bay`: flat Score paid per overflow step (0 DPS, 0 bombs). */
export const WASP_OVERFLOW_SCORE_BURST = 5_000;

/** Routes raw units into the bomb-fragment gauge (Ordnance Rack bonus applied), minting whole bombs at `GAUGE_FULL`. */
function routeBombFragments(world: WorldState, p: PlayerState, units: number): void {
  const maxBombs = p.combatStats.maxBombs;
  if (maxBombs <= 0) {
    p.bombFragmentGauge = 0;
    return;
  }
  p.bombFragmentGauge += scaleBps(units, BPS_ONE + p.combatStats.bombFragRateBonusBps);
  while (p.bombFragmentGauge >= GAUGE_FULL && p.bombs < maxBombs) {
    p.bombFragmentGauge -= GAUGE_FULL;
    p.bombs += 1;
    const e = pushEvent(world.events, 'pickup_collected', world.tick, p.pilot);
    if (e !== null) e.kind = 'bomb';
  }
  if (p.bombs >= maxBombs) p.bombFragmentGauge = minInt(p.bombFragmentGauge, GAUGE_FULL);
}

/** Direct graze bomb fragments (`BOMB_FRAG_GRAZE_DIRECT`), bypassing the capacitor rate modifier (callers gate on `capacitorLockoutTicks === 0`). */
export function addBombFragments(world: WorldState, p: PlayerState, rawUnits: number): void {
  routeBombFragments(world, p, rawUnits);
}

/**
 * Credits `rawUnits` to pilot `p`. Returns the units actually added (0 when gated).
 * While charges remain the capacitor gauge fills up to `GAUGE_FULL`; with a full
 * shield `BOMB_OVERFLOW_RATE_BPS` (25%) of the scaled units flow into bomb fragments
 * (never from passive `trickle`). `rateBps` is the pilot's resolved source rate
 * (`effectiveGrazeCapacitorRateBps` / `effectiveKillCapacitorRateBps`, default: generic).
 */
export function creditCapacitor(
  world: WorldState,
  p: PlayerState,
  rawUnits: number,
  source: CapSource,
  rateBps: number = BPS_ONE + p.combatStats.capacitorRateBonusBps,
): number {
  if (!p.active || p.status !== 'Alive' || p.iFrames > 0 || p.capacitorLockoutTicks > 0) return 0;
  // The final grace tick still counts down in Step 3 while invulnerability holds: gate on both.
  if (world.timeline.sectorClearInvuln || world.timeline.sectorClearGraceTicks > 0 || rawUnits <= 0) return 0;
  if (source === 'trickle' && world.timeline.isBossSegment) return 0;

  const bonus = clampInt(
    rateBps - BPS_ONE + emergencyCapacitorBonusBps(p, p.lives),
    MIN_CAPACITOR_BONUS_BPS,
    MAX_CAPACITOR_BONUS_BPS,
  );
  const scaled = scaleBps(rawUnits, BPS_ONE + bonus);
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
    const overflowUnits = scaleBps(scaled, BOMB_OVERFLOW_RATE_BPS);
    routeBombFragments(world, p, overflowUnits);
    return overflowUnits;
  }
  const next = minInt(p.capacitorGauge + scaled, GAUGE_FULL);
  const added = maxInt(0, next - p.capacitorGauge);
  p.capacitorGauge = next;
  return added;
}
