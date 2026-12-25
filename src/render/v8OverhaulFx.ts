/**
 * Fire Sharker v0.8 wave 4 (x2) — sprite routing for the HG-9 Iron Bastion (`wpn_flame`) Breach Flak Cannon
 * and the v0.7 Overhaul variants of `wpn_flame`, `wpn_flamer` and `wpn_spread` (FUSE shells, ANCHOR beacons/hazards,
 * ORBIT satellites, shrapnel children) that would otherwise fall back to legacy 2× art.
 *
 * Pure, zero PixiJS imports: every function reads a shot slot and returns a v0.8 sprite id, or `null` to let the
 * caller keep its existing routing. `wpn_beam` / `wpn_seeker` always return `null` (owned by another task).
 * Active unconditionally on the single v0.8 visual path.
 */
import { FUSE_PAYLOAD } from '@content/v07SimTypes';
import type { PlayerShotSlot } from '@sim/state/pools';
import type { MuzzleKind } from './vfx';
import { OVERHAUL_BITS, isLiveFuse, isOrbiter } from './overhaulVisuals';
import type { SpriteId } from './sprites/proceduralBakery';
import {
  V8_CHAKRAM_DISC_IDS,
  V8_CHAKRAM_GRAND_IDS,
  V8_CHAKRAM_MUZZLE_IDS,
  V8_CHAKRAM_RET_IDS,
  V8_FLAMER_DART_IDS,
  V8_FLAMER_NOVA_FRAG_IDS,
  V8_FLAMER_ORBIT_IDS,
  V8_FLAMER_SOLAR_IDS,
  V8_SPREAD_BLADE_IDS,
  V8_SPREAD_BURST_IDS,
  V8_SPREAD_FLAK_IDS,
  V8_SPREAD_FUSE_C_IDS,
  V8_SPREAD_FUSE_S_IDS,
  V8_TORCH_AEGIS_IDS,
  V8_TORCH_BACKDRAFT_IDS,
  V8_TORCH_CINDER_IDS,
  V8_TORCH_GOUT_IDS,
  V8_TORCH_MUZZLE_T1_IDS,
  V8_TORCH_MUZZLE_T2_IDS,
  V8_TORCH_MUZZLE_T3_IDS,
  V8_TORCH_ORB_IDS,
  V8_TORCH_SCORCH_IDS,
  V8_TORCH_SLAG_IDS,
  V8_TORCH_SLAG_LG_IDS,
} from './sprites/bakery/v8Fx';

/** Mirrors `CHAKRAM_GUILLOTINE_CLASS` in `src/sim/systems/weapons/chakram.ts` (render cannot value-import sim systems). */
const CHAKRAM_GUILLOTINE_CLASS = 4;

type ShotView = Readonly<
  Pick<
    PlayerShotSlot,
    | 'uid'
    | 'weaponId'
    | 'ageTicks'
    | 'maxAgeTicks'
    | 'radiusFx'
    | 'isShrapnel'
    | 'genDepth'
    | 'upgradeMask'
    | 'shotClass'
    | 'vx'
    | 'shotBehavior'
    | 'anchorState'
    | 'active'
    | 'isInterceptor'
    | 'x'
    | 'y'
    | 'originX'
    | 'originY'
    | 'hardRangeCapFx'
    | 'rangeFx'
    | 'fusePayloadKind'
  > &
    Partial<Pick<PlayerShotSlot, 'returnPhase'>>
>;

/** Iron Bastion flak shell size class from hit radius (px): `< 8` → 0 (12×16), `< 9.5` → 1 (15×19), `< 10.5` → 2 (18×22), else 3 (21×25). */
export function torchGoutClass(radiusFx: number): 0 | 1 | 2 | 3 {
  const r = radiusFx / 256;
  if (r >= 10.5) return 3;
  if (r >= 9.5) return 2;
  if (r >= 8) return 1;
  return 0;
}

/**
 * Torch gout frame `0..5` (ignition → roll → cooling) from the larger of the plume's travel fraction (distance from the
 * nozzle over its range cap) and its life fraction, with a small per-uid stagger. Distance keeps range-end-anchored
 * Napalm plumes (long `maxAgeTicks`) cooling on schedule; age keeps plumes pinned at the range wall cooling.
 */
export function torchGoutFrame(shot: Readonly<Pick<PlayerShotSlot, 'ageTicks' | 'maxAgeTicks' | 'uid' | 'x' | 'y' | 'originX' | 'originY' | 'hardRangeCapFx' | 'rangeFx'>>): number {
  const range = shot.hardRangeCapFx > 0 ? shot.hardRangeCapFx : shot.rangeFx;
  const travel = range > 0 ? Math.hypot(shot.x - shot.originX, shot.y - shot.originY) / range : 0;
  const life = shot.maxAgeTicks > 0 ? shot.ageTicks / shot.maxAgeTicks : 0;
  const t = Math.max(travel, life);
  const jitter = ((shot.uid % 3) + 3) % 3 * 0.2 - 0.2;
  return Math.max(0, Math.min(5, Math.floor(t * 6 + (shot.ageTicks > 0 ? jitter : 0))));
}

/**
 * v0.8 sprite for a player shot of `wpn_flame` / `wpn_flamer` / `wpn_spread`, or `null` to keep the caller's routing
 * (base flamer ribbons, spread bolts and flak, and every beam / seeker shot).
 */
export function x2V8ShotSpriteId(shot: ShotView): SpriteId | null {
  const p3 = (shot.uid + (shot.ageTicks >> 1)) % 3;
  const p4 = (shot.uid + (shot.ageTicks >> 1)) & 3;
  if (isOrbiter(shot)) {
    switch (shot.weaponId) {
      case 'wpn_spread':
        return V8_SPREAD_BLADE_IDS[p4]!;
      case 'wpn_flame':
        return V8_TORCH_AEGIS_IDS[p4]!;
      case 'wpn_flamer':
        return V8_FLAMER_ORBIT_IDS[p4]!;
      case 'wpn_chakram':
        return V8_CHAKRAM_RET_IDS[p4]!;
      default:
        return null;
    }
  }
  switch (shot.weaponId) {
    case 'wpn_chakram':
      return v8ChakramShotSpriteId(shot);
    case 'wpn_flame': {
      if (shot.isShrapnel || shot.genDepth > 0) return V8_TORCH_CINDER_IDS[p3]!;
      // Plasma Bolt orb = shard-payload fuse; Anchored Slag plumes are anchor-payload fuses and stay napalm gouts.
      if (isLiveFuse(shot) && shot.fusePayloadKind !== FUSE_PAYLOAD.ANCHOR) return V8_TORCH_ORB_IDS[(shot.ageTicks >> 1) & 3]!;
      const cls = torchGoutClass(shot.radiusFx);
      const f = torchGoutFrame(shot);
      return (shot.upgradeMask & OVERHAUL_BITS.flameBackdraft) !== 0 ? V8_TORCH_BACKDRAFT_IDS[cls]![f]! : V8_TORCH_GOUT_IDS[cls]![f]!;
    }
    case 'wpn_flamer':
      if (shot.genDepth > 0) return V8_FLAMER_NOVA_FRAG_IDS[p4]!;
      if (shot.isShrapnel) return V8_FLAMER_DART_IDS[p3]!;
      return null;
    case 'wpn_spread':
      if (shot.isShrapnel || shot.genDepth > 0 || !isLiveFuse(shot)) return null;
      return shot.shotClass === 1 || (shot.shotClass === 0 && shot.vx === 0) ? V8_SPREAD_FUSE_C_IDS[p3]! : V8_SPREAD_FUSE_S_IDS[p3]!;
    default:
      return null;
  }
}

/** True when an x2 sprite should be rotated along velocity (p1: directional Torch teardrop/crescent gouts, Jet Lance, and cinders fly nose-first on angled lanes). */
export function x2V8RotatesAlongVelocity(spriteId: SpriteId): boolean {
  return (
    spriteId.startsWith('v8_shot_torch_gout_') ||
    spriteId.startsWith('v8_shot_torch_bd_') ||
    spriteId.startsWith('v8_shot_torch_lance_') ||
    spriteId.startsWith('v8_shot_torch_cinder_')
  );
}

/** Kinetic Chakram (`wpn_chakram`) spinning disc sprite: outbound (`0`), high-RPM apex hover (`1`), bright return (`2`), Grand Glaive (`shotClass === 4`), or compact reflected Blade Parry shrapnel. */
export function v8ChakramShotSpriteId(shot: ShotView): SpriteId {
  if (shot.isShrapnel || shot.genDepth > 0) return V8_SPREAD_FLAK_IDS[(shot.uid + (shot.ageTicks >> 1)) & 1]!;
  const phase = shot.returnPhase ?? 0;
  const f4 = phase === 1 ? (shot.uid + shot.ageTicks) & 3 : (shot.uid + (shot.ageTicks >> 1)) & 3;
  if (shot.shotClass === CHAKRAM_GUILLOTINE_CLASS) return V8_CHAKRAM_GRAND_IDS[f4]!;
  if (phase >= 1) return V8_CHAKRAM_RET_IDS[f4]!;
  return V8_CHAKRAM_DISC_IDS[f4]!;
}

/** v0.8 nozzle blast for the Torch (`wpn_flame`) and Cobalt Glaive (`wpn_chakram`), or `null` for every other muzzle kind. */
export function x2V8MuzzleSpriteId(kind: MuzzleKind, weaponLevel: number, tick: number): SpriteId | null {
  const f3 = (tick >> 1) % 3;
  if (kind === 'chakram') return V8_CHAKRAM_MUZZLE_IDS[f3]!;
  if (kind !== 'flame') return null;
  return weaponLevel >= 5 ? V8_TORCH_MUZZLE_T3_IDS[f3]! : weaponLevel >= 3 ? V8_TORCH_MUZZLE_T2_IDS[f3]! : V8_TORCH_MUZZLE_T1_IDS[f3]!;
}

/** v0.8 N2 anchor hazard sprite: Napalm Slag pool (`wpn_flame`) or Solar Flare (`wpn_flamer`); `null` otherwise. */
export function x2V8AnchorSpriteId(weaponId: PlayerShotSlot['weaponId'], anchorRadiusFx: number, tick: number, uid: number): SpriteId | null {
  const f4 = ((tick >> 2) + uid) & 3;
  if (weaponId === 'wpn_flame') return anchorRadiusFx / 256 >= 22 ? V8_TORCH_SLAG_LG_IDS[f4]! : V8_TORCH_SLAG_IDS[f4]!;
  if (weaponId === 'wpn_flamer') return V8_FLAMER_SOLAR_IDS[f4]!;
  return null;
}

/** Opaque range-wall scorch decal id for a Torch gout (3 variants by uid). */
export function x2V8TorchScorchId(uid: number): SpriteId {
  return V8_TORCH_SCORCH_IDS[((uid % 3) + 3) % 3]!;
}

/** Spread Flak / Cluster airburst frames (L5). */
export const X2_V8_SPREAD_BURST_FRAMES: readonly SpriteId[] = V8_SPREAD_BURST_IDS;
