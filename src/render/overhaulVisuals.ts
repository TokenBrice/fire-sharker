/**
 * Fire Sharker v0.7 — render-side Overhaul card lookups (IMPLEMENTATION_PLAN_V0.7 §3.2, Wave 3.1D).
 *
 * Replaces the retired v0.6 `HAMMER_FLAG` / `evolutionId` / `isArc` / `isWingman` / `isSuperCrown`
 * shot fields with pure reads of the v0.7 `PlayerShotSlot` primitives (`upgradeMask`, `shotBehavior`,
 * `genDepth`, `isInterceptor`, `fuseMode`, `anchorState`). Zero PixiJS imports: headless-testable.
 */
import { WEAPON_UPGRADES, type WeaponUpgradeId } from '@content/weaponUpgrades';
import { ANCHOR_STATE, SHOT_BEHAVIOR } from '@content/v07SimTypes';
import type { PlayerShotSlot } from '@sim/state/pools';

/** Bit (`1 << card.bit`) of an Overhaul card inside its weapon's `upgradeMask`. */
export function overhaulBit(id: WeaponUpgradeId): number {
  return 1 << WEAPON_UPGRADES[id].bit;
}

/** True when `mask` (a pilot's or shot's `upgradeMask`) carries the Overhaul card `id`. */
export function hasOverhaul(mask: number, id: WeaponUpgradeId): boolean {
  return (mask & overhaulBit(id)) !== 0;
}

/** Pre-resolved card bits used on hot render paths (zero per-frame table lookups). */
export const OVERHAUL_BITS = {
  flameJetLance: overhaulBit('wu_flame_lance_1'),
  flameRecoilDrive: overhaulBit('wu_flame_napalm_1'),
  flameBeacons: overhaulBit('wu_flame_napalm_2'),
  flameIronCurtain: overhaulBit('wu_flame_napalm_3'),
  flameBackdraft: overhaulBit('wu_flame_backdraft_1'),
  flameAegisRing: overhaulBit('wu_flame_backdraft_3'),
  beamShockRail: overhaulBit('wu_beam_rail_1'),
  beamRailCannon: overhaulBit('wu_beam_rail_3'),
  spreadOverpressure: overhaulBit('wu_spread_buckshot_2'),
  // VX-5 Volt Wasp (Volt Wing-Pods: VECTOR / WHIP / ESCORT)
  seekerVectorLock: overhaulBit('wu_seeker_vector_1'),
  seekerVectorLattice: overhaulBit('wu_seeker_vector_2'),
  seekerVectorArray: overhaulBit('wu_seeker_vector_3'),
  seekerWhipPendulum: overhaulBit('wu_seeker_whip_1'),
  seekerWhipBrake: overhaulBit('wu_seeker_whip_2'),
  seekerWhipOverdrive: overhaulBit('wu_seeker_whip_3'),
  seekerEscortCutters: overhaulBit('wu_seeker_escort_1'),
  seekerEscortScreen: overhaulBit('wu_seeker_escort_2'),
  seekerEscortLink: overhaulBit('wu_seeker_escort_3'),
  // KX-6 Cobalt Glaive (Kinetic Chakram: SAWLANCE / SLINGSHOT / AEGIS)
  chakramSawlanceLance: overhaulBit('wu_chakram_sawlance_1'),
  chakramSawlanceSaw: overhaulBit('wu_chakram_sawlance_2'),
  chakramSawlanceGuillotine: overhaulBit('wu_chakram_sawlance_3'),
  chakramSlingshotCurve: overhaulBit('wu_chakram_slingshot_1'),
  chakramSlingshotChain: overhaulBit('wu_chakram_slingshot_2'),
  chakramSlingshotRicochet: overhaulBit('wu_chakram_slingshot_3'),
  chakramAegisParry: overhaulBit('wu_chakram_aegis_1'),
  chakramAegisWake: overhaulBit('wu_chakram_aegis_2'),
  chakramAegisRelay: overhaulBit('wu_chakram_aegis_3'),
  flamerDragonCore: overhaulBit('wu_flamer_dragon_1'),
  flamerSupernova: overhaulBit('wu_flamer_nova_2'),
} as const;

type ShotView = Readonly<
  Pick<PlayerShotSlot, 'active' | 'weaponId' | 'shotBehavior' | 'anchorState' | 'genDepth' | 'upgradeMask' | 'isInterceptor'> &
    Partial<Pick<PlayerShotSlot, 'moduleShot'>>
>;

/** N2 `ANCHOR` hazard planted on the field (rendered on L5 at `<= 40%` alpha, never on L4). */
export function isPlantedAnchor(s: ShotView): boolean {
  return s.shotBehavior === SHOT_BEHAVIOR.ANCHOR && s.anchorState === ANCHOR_STATE.PLANTED;
}

/** N3 `ORBIT` satellite (Blade Escort, Thermal Aegis Ring, Wasp Escort, Fire-Ring Whirls). */
export function isOrbiter(s: ShotView): boolean {
  return s.shotBehavior === SHOT_BEHAVIOR.ORBIT;
}

/** N1 `FUSE` primary still in flight (glowing fuse pip; children never fuse again). */
export function isLiveFuse(s: ShotView): boolean {
  return s.shotBehavior === SHOT_BEHAVIOR.FUSE && s.genDepth === 0;
}

/** Supernova Crown splitting orb (`wpn_flamer` N1 primary carrying Flamer Nova II). */
export function isSupernovaCrownShot(s: ShotView): boolean {
  return s.weaponId === 'wpn_flamer' && isLiveFuse(s) && (s.upgradeMask & OVERHAUL_BITS.flamerSupernova) !== 0;
}

/** Compact escort-drone routed shot (Point-Defense Drone interceptor, Hijack Tether wingman round). */
export function isCompactDroneShot(s: ShotView): boolean {
  return s.isInterceptor || s.moduleShot === true;
}
