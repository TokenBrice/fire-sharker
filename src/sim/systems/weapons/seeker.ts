/**
 * Fire Sharker Roster v2 — `wpn_seeker` (VX-5 Volt Wasp — Volt Wing-Pods) Wave 1 base stub.
 * Wave 2A (`W2A-Wasp`) replaces this stub with full trailing swivel wing-pods + Focus formation lock +
 * `VECTOR` / `WHIP` / `ESCORT` Overhaul behaviors.
 */
import { BPS_ONE } from '@sim/constants';
import type { WeaponBehaviorHandler } from './behavior';
import { createBaseWeaponBehavior, fanVolleyExpectation } from './shared';

export const SEEKER_BEHAVIOR: WeaponBehaviorHandler = createBaseWeaponBehavior((_tables, tierDef, _level, geo) =>
  fanVolleyExpectation(tierDef, BPS_ONE, BPS_ONE, 0, geo),
);
