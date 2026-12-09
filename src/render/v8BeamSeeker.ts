/**
 * Fire Sharker v0.8 (wave 4, task x1) — render-only routing for the new PL-7 Prism Lancer (`wpn_beam`) and
 * VX-5 Volt Wasp (`wpn_seeker`) shot art behind `?v8art=1` (sprites: `sprites/bakery/v8Fx.ts`, x1 blocks).
 *
 * Pure reads of existing shot fields (`weaponLevel`, `shotClass`, `upgradeMask`, `genDepth`, `isShrapnel`,
 * `armorPenBps`, `vx/vy`, orbit angle): no sim value is read for anything but picking a sprite. Zero PixiJS imports.
 *
 * Coverage of every v0.7 family that changes how these shots look:
 *  - BEAM core Lv 1–6 (`shotClass 1`, Lv 2 twin cores), inner prism rails (`2`), outer harmonic wings (`3`),
 *    RAILBEAM I–III cores (Shock-Rail / Harmonic Lock / Rail Cannon) → wider rail column, Rail Cannon 28 px/t
 *    slug → lance, REFRACTION / Kaleidoscope flank beams → wing column (rotated), Prism Split rays, Prism Nova
 *    sparks and Harmonic wave-pulse rays (`genDepth > 0`) → prism shards, ARC chain hops → `v8_fx_beam_arc_*`.
 *  - SEEKER micro Lv 1–6 (3 sizes), Cruise lo/hi, Hunter-Killer Breach warheads, MIRV carriers (live fuse) → cruise,
 *    MIRV / Swarm Echo / Overlock children → small micro, Wasp Escort Ring orbit drones → `wasp`.
 */
import type { PlayerShotSlot } from '@sim/state/pools';
import { OVERHAUL_BITS, isLiveFuse } from './overhaulVisuals';
import { V03_LIVING, WEAPON } from './palette';
import {
  V8_BEAM_ARC_IDS,
  V8_BEAM_CORE_IDS,
  V8_BEAM_LANCE_IDS,
  V8_BEAM_MUZZLE_T1_IDS,
  V8_BEAM_MUZZLE_T2_IDS,
  V8_BEAM_MUZZLE_T3_IDS,
  V8_BEAM_PRISM_HI_IDS,
  V8_BEAM_PRISM_LO_IDS,
  V8_BEAM_RAIL_IDS,
  V8_BEAM_SHARD_IDS,
  V8_BEAM_WELD_IDS,
  V8_BEAM_WING_IDS,
  V8_SEEKER_BURST_IDS,
  V8_SEEKER_DIR_IDS,
  V8_SEEKER_DIR_ID_SET,
  V8_SEEKER_ION_IDS,
  V8_SEEKER_MUZZLE_T1_IDS,
  V8_SEEKER_MUZZLE_T2_IDS,
  V8_SEEKER_MUZZLE_T3_IDS,
  V8_SEEKER_PUFF_IDS,
  type V8FxSpriteId,
  type V8SeekerKind,
} from './sprites/bakery/v8Fx';

type Tier = 1 | 2 | 3 | 4 | 5 | 6;
type ShotView = Readonly<
  Pick<
    PlayerShotSlot,
    | 'uid'
    | 'weaponId'
    | 'weaponLevel'
    | 'shotClass'
    | 'upgradeMask'
    | 'genDepth'
    | 'isShrapnel'
    | 'armorPenBps'
    | 'radiusFx'
    | 'vx'
    | 'vy'
    | 'ageTicks'
    | 'shotBehavior'
    | 'active'
    | 'anchorState'
    | 'isInterceptor'
  >
>;

function tierOf(level: number): Tier {
  return Math.max(1, Math.min(6, Math.trunc(level) || 1)) as Tier;
}

/** Rail Cannon slug flies 28 px/t (7 168 Fx); the column 14 px/t (3 584 Fx). */
const LANCE_MIN_SPEED_FX = 5_000;
/** Mirrors `BEAM_WING_MAX_RADIUS_FX(_LV4)` / `BEAM_LV4_CORE_MIN_RADIUS_FX` in `vfx.ts` (legacy `shotClass 0` fallback). */
const WING_MAX_RADIUS_FX = 768;
const WING_MAX_RADIUS_FX_LV4 = 512;
const CORE_MIN_RADIUS_FX = 1_024;

/** v0.8 beam sprite for a `wpn_beam` shot (frame = `ageTicks & 3`, phase-locked with the 42 px segment pitch). */
export function v8BeamShotSpriteId(shot: ShotView): V8FxSpriteId {
  const tier = tierOf(shot.weaponLevel);
  const f4 = shot.ageTicks & 3;
  const f2 = (shot.uid + (shot.ageTicks >> 1)) & 1;
  if (shot.genDepth > 0) return V8_BEAM_SHARD_IDS[f2]!;
  // Kaleidoscope Array flanks are flagged `isShrapnel` (non-boss) but are still flank beams.
  if (shot.shotClass === 3) return V8_BEAM_WING_IDS[f4]!;
  if (shot.isShrapnel) return V8_BEAM_SHARD_IDS[f2]!;
  if (shot.shotClass === 2) return tier >= 5 ? V8_BEAM_PRISM_HI_IDS[f4]! : V8_BEAM_PRISM_LO_IDS[f4]!;
  if (shot.shotClass !== 1) {
    const wingMax = tier >= 4 ? WING_MAX_RADIUS_FX_LV4 : WING_MAX_RADIUS_FX;
    if (shot.radiusFx > 0 && shot.radiusFx <= wingMax) return V8_BEAM_WING_IDS[f4]!;
    if (tier >= 3 && shot.radiusFx > 0 && shot.radiusFx < CORE_MIN_RADIUS_FX) return tier >= 5 ? V8_BEAM_PRISM_HI_IDS[f4]! : V8_BEAM_PRISM_LO_IDS[f4]!;
  }
  if (Math.abs(shot.vy) + Math.abs(shot.vx) >= LANCE_MIN_SPEED_FX) return V8_BEAM_LANCE_IDS[f2]!;
  if ((shot.upgradeMask & (OVERHAUL_BITS.beamShockRail | OVERHAUL_BITS.beamRailCannon)) !== 0) return V8_BEAM_RAIL_IDS[tier][f4]!;
  return V8_BEAM_CORE_IDS[tier][f4]!;
}

/** Heading index 0..15 (0 = up, clockwise, 22.5° steps) for a renderer rotation `r` (radians, 0 = nose up). */
export function v8Dir16FromRotation(r: number): number {
  const step = Math.PI / 8;
  return ((Math.round(r / step) % 16) + 16) % 16;
}

/** Heading index 0..15 for a velocity (screen y down). A stationary shot points up. */
export function v8Dir16FromVelocity(vx: number, vy: number): number {
  if (vx === 0 && vy === 0) return 0;
  return v8Dir16FromRotation(Math.atan2(vy, vx) + Math.PI / 2);
}

/** Seeker missile family for a `wpn_seeker` shot. */
export function v8SeekerKind(shot: ShotView): V8SeekerKind {
  const tier = tierOf(shot.weaponLevel);
  if ((shot.upgradeMask & OVERHAUL_BITS.seekerBreach) !== 0 && shot.armorPenBps > 0) return 'breach';
  if (shot.shotClass === 3) return tier >= 5 ? 'cruise_hi' : 'cruise_lo';
  if (shot.genDepth > 0) return 'micro_s';
  // MIRV Circus carriers (every 4th micro at Lv 1–2) fly as Cruise-class warheads.
  if (isLiveFuse(shot)) return 'cruise_lo';
  return tier >= 5 ? 'micro_l' : tier >= 3 ? 'micro_m' : 'micro_s';
}

/** v0.8 seeker sprite: pre-baked heading (16 directions) + 2-frame thruster flicker (draw with rotation 0). */
export function v8SeekerShotSpriteId(shot: ShotView): V8FxSpriteId {
  const dir = v8Dir16FromVelocity(shot.vx, shot.vy);
  return V8_SEEKER_DIR_IDS[v8SeekerKind(shot)][dir]![(shot.uid + (shot.ageTicks >> 1)) & 1]!;
}

/** Wasp Escort Ring orbit drone, nose along the orbit tangent (same heading rule as the legacy rotation). */
export function v8SeekerWaspSpriteId(shot: ShotView & Readonly<Pick<PlayerShotSlot, 'orbitAngleAng' | 'orbitAngVelAng'>>): V8FxSpriteId {
  const r = (shot.orbitAngleAng / 1024) * Math.PI * 2 + (shot.orbitAngVelAng >= 0 ? Math.PI : 0);
  return V8_SEEKER_DIR_IDS.wasp[v8Dir16FromRotation(r)]![(shot.uid + (shot.ageTicks >> 2)) & 1]!;
}

/** True for sprites whose heading is baked in (the renderer must not rotate them again). */
export function isV8DirectionalSprite(id: string): boolean {
  return V8_SEEKER_DIR_ID_SET.has(id);
}

/** Beam nose emitter flare / seeker launch flash (`t1` Lv 1–2, `t2` Lv 3–4, `t3` Lv 5–6), 3 frames 2 ticks each. */
export function v8BeamSeekerMuzzleId(kind: 'beam' | 'seeker', weaponLevel: number, tick: number): V8FxSpriteId {
  const f3 = (tick >> 1) % 3;
  if (kind === 'beam') {
    return (weaponLevel >= 5 ? V8_BEAM_MUZZLE_T3_IDS : weaponLevel >= 3 ? V8_BEAM_MUZZLE_T2_IDS : V8_BEAM_MUZZLE_T1_IDS)[f3]!;
  }
  return (weaponLevel >= 5 ? V8_SEEKER_MUZZLE_T3_IDS : weaponLevel >= 3 ? V8_SEEKER_MUZZLE_T2_IDS : V8_SEEKER_MUZZLE_T1_IDS)[f3]!;
}

/** ARC chain hop sprite (2-frame flicker). */
export function v8BeamArcId(ageTicks: number, flip: boolean): V8FxSpriteId {
  return V8_BEAM_ARC_IDS[((ageTicks >> 1) + (flip ? 1 : 0)) & 1]!;
}

/** Contact weld (beam) and lock/impact burst (seeker) frames for `VfxSystem.spawnFrames` (2 ticks per frame). */
export const V8_BEAM_HIT_FRAMES: readonly V8FxSpriteId[] = V8_BEAM_WELD_IDS;
export const V8_SEEKER_HIT_FRAMES: readonly V8FxSpriteId[] = V8_SEEKER_BURST_IDS;

const SEEKER_VAPOR_COLOR = V03_LIVING.contrail;
const SEEKER_ION_COLOR = WEAPON.seeker.core;

/**
 * Seeker trail pip → 4-frame sprite (vapor puff or volt ion), or `null` for every other pip sharing the pool
 * (afterburner dash streaks keep their legacy look).
 */
export function v8SeekerTrailSpriteId(color: number, ageTicks: number, maxTicks: number): V8FxSpriteId | null {
  const f = Math.min(3, Math.floor((ageTicks / Math.max(1, maxTicks)) * 4));
  if (color === SEEKER_VAPOR_COLOR) return V8_SEEKER_PUFF_IDS[f]!;
  if (color === SEEKER_ION_COLOR) return V8_SEEKER_ION_IDS[f]!;
  return null;
}
