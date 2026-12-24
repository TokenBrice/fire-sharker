/**
 * Roster v2 Wave 1 — `wpn_seeker` (VX-5 Volt Wasp — Volt Wing-Pods) spine smoke test.
 * Wave 2A (`W2A-Wasp`) replaces this stub with the full Volt Wing-Pods & `VECTOR`/`WHIP`/`ESCORT` suite.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { WEAPON_UPGRADES_BY_WEAPON } from '@content/weaponUpgrades';
import { SEEKER_BEHAVIOR } from '@sim/systems/weapons/index';

describe('Roster v2 Wave 1 — wpn_seeker spine stub', () => {
  it('registers 9 Volt Wing-Pods Overhaul cards and exports SEEKER_BEHAVIOR', () => {
    expect(WEAPON_UPGRADES_BY_WEAPON.wpn_seeker).toHaveLength(9);
    expect(CONTENT_REGISTRY.weapons.wpn_seeker.tiers).toHaveLength(6);
    expect(typeof SEEKER_BEHAVIOR.fire).toBe('function');
  });
});
