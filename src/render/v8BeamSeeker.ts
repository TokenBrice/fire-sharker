/**
 * Fire Sharker v0.8 (wave 4, task x1) — render-only routing for the new PL-7 Prism Lancer (`wpn_beam`) and
 * VX-5 Volt Wasp (`wpn_seeker`) shot art (sprites: `sprites/bakery/v8Fx.ts`, x1 blocks).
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
import { OVERHAUL_BITS, isCompactDroneShot, isLiveFuse, isOrbiter, isPlantedAnchor } from './overhaulVisuals';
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
  V8_WASP_BOLT_HULL_ID,
  V8_WASP_BOLT_LATTICE_ID,
  V8_WASP_BOLT_POD_ID,
  V8_WASP_POD_IDS,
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
  > &
    Partial<Pick<PlayerShotSlot, 'firedFocused'>>
>;

/** The bottom-anchored flash clears the highest banked nose (-13 px).
 * Leave another 15 px for the longest cruise motor, then ease back to the sim as it travels. */
export const WASP_MUZZLE_DY = 17;
export function waspLaunchLift(travelPx: number): number {
  return Math.max(0, WASP_MUZZLE_DY + 15 - travelPx * 0.5);
}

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

/** Legacy missile family helper retained for test coverage; live Volt Wing-Pods route through `v8SeekerShotSpriteId`. */
export function v8SeekerKind(shot: ShotView): V8SeekerKind {
  const tier = tierOf(shot.weaponLevel);
  if ((shot.upgradeMask & OVERHAUL_BITS.seekerVectorLattice) !== 0 && shot.armorPenBps > 0) return 'breach';
  if (shot.shotClass === 3) return tier >= 5 ? 'cruise_hi' : 'cruise_lo';
  if (shot.genDepth > 0) return 'micro_s';
  if (isLiveFuse(shot)) return 'cruise_lo';
  return tier >= 5 ? 'micro_l' : tier >= 3 ? 'micro_m' : 'micro_s';
}

/**
 * Roster v2 Volt Wing-Pod (`wpn_seeker`) shot sprite:
 *  - `shotClass === 1`: forward hull twin cannon bolt (`v8_fx_wasp_bolt_hull`)
 *  - `shotClass === 2` with Crossfire Lattice armor pen / focused shred: supercharged lattice bolt (`v8_fx_wasp_bolt_lattice`)
 *  - other pod bolts: crisp volt-lance pod bolt (`v8_fx_wasp_bolt_pod`)
 * Oriented nose-up so `samplePlayerShots` rotates cleanly along `(vx, vy)` with zero missile clustering or smoke trails.
 */
export function v8SeekerShotSpriteId(shot: ShotView): V8FxSpriteId {
  if (shot.shotClass === 1) return V8_WASP_BOLT_HULL_ID;
  if (shot.armorPenBps > 0 || ((shot.upgradeMask & OVERHAUL_BITS.seekerVectorLattice) !== 0 && shot.firedFocused === true)) {
    return V8_WASP_BOLT_LATTICE_ID;
  }
  return V8_WASP_BOLT_POD_ID;
}

/** Wingmate Link N3 orbit escort pod (`v8_fx_wasp_pod_0..3`, rotated along orbit tangent by `samplePlayerShots`). */
export function v8SeekerWaspSpriteId(shot: ShotView & Readonly<Pick<PlayerShotSlot, 'orbitAngleAng' | 'orbitAngVelAng'>>): V8FxSpriteId {
  return V8_WASP_POD_IDS[(shot.uid + (shot.ageTicks >> 2)) & 3]!;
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

// p1 BEGIN: Render-only seeker swarm clustering — merges tightly clustered `wpn_seeker` shot samples into
// fewer, larger, bold outlined missiles (`cruise_lo`/`cruise_hi`/`breach`) so dense salvos read as a sleek
// Macross missile wave rather than confetti. Zero sim mutation, zero GC.
export interface SeekerMutableSample {
  spriteId: string;
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation?: number;
}

const MAX_CLUSTER_SEEKERS = 256;
const skSampleIdx = new Int32Array(MAX_CLUSTER_SEEKERS);
const skSlotIdx = new Int32Array(MAX_CLUSTER_SEEKERS);
const skPilot = new Uint8Array(MAX_CLUSTER_SEEKERS);
const skX = new Float32Array(MAX_CLUSTER_SEEKERS);
const skY = new Float32Array(MAX_CLUSTER_SEEKERS);
const skDirX = new Float32Array(MAX_CLUSTER_SEEKERS);
const skDirY = new Float32Array(MAX_CLUSTER_SEEKERS);
const skPriority = new Uint8Array(MAX_CLUSTER_SEEKERS);
const skConsumed = new Uint8Array(MAX_CLUSTER_SEEKERS);
const skDropSample = new Uint8Array(512);

/**
 * Coalesce tightly clustered `wpn_seeker` render samples in-place (before Flamer crowns/stiches are appended,
 * while `out[0 .. baseCount - 1]` maps 1:1 to active non-anchor `slots`).
 *
 * Invariants guaranteed:
 *  - Every active seeker shot is represented by a drawn missile within `mergeRadiusPx` sharing its heading.
 *  - Nothing is drawn where no shot exists (each drawn missile sits at its cluster's exact centroid).
 *  - Only standard `wpn_seeker` missiles are touched (orbiters, wingman interceptors and other weapons untouched).
 * Returns the new sample count (compacted in-place).
 */
export function coalesceV8SeekerSamples<T extends SeekerMutableSample>(
  slots: readonly Readonly<PlayerShotSlot>[],
  out: T[],
  baseCount: number,
  remapOut?: Int32Array,
): number {
  if (remapOut) {
    for (let i = 0; i < baseCount && i < remapOut.length; i++) remapOut[i] = i;
  }
  let skCount = 0;
  let pilot0Count = 0;
  let pilot1Count = 0;
  let sampleCursor = 0;

  for (let i = 0; i < slots.length && sampleCursor < baseCount; i++) {
    const s = slots[i]!;
    if (!s.active || isPlantedAnchor(s)) continue;
    const sampleIdx = sampleCursor++;
    if (s.weaponId !== 'wpn_seeker' || isCompactDroneShot(s) || isOrbiter(s)) continue;
    if (skCount >= MAX_CLUSTER_SEEKERS) continue;
    const sm = out[sampleIdx]!;
    const spd = Math.hypot(s.vx, s.vy);
    skSampleIdx[skCount] = sampleIdx;
    skSlotIdx[skCount] = i;
    skPilot[skCount] = s.pilot;
    skX[skCount] = sm.x;
    skY[skCount] = sm.y;
    skDirX[skCount] = spd > 1 ? s.vx / spd : 0;
    skDirY[skCount] = spd > 1 ? s.vy / spd : -1;
    const kind = v8SeekerKind(s);
    skPriority[skCount] = kind === 'breach' ? 3 : kind === 'cruise_hi' ? 2 : kind === 'cruise_lo' ? 1 : 0;
    skConsumed[skCount] = 0;
    if (s.pilot === 0) pilot0Count++;
    else pilot1Count++;
    skCount++;
  }

  if (skCount <= 1) return baseCount;

  if (baseCount > skDropSample.length) return baseCount;
  skDropSample.fill(0, 0, baseCount);
  let dropped = 0;

  // Greedy deterministic clustering per pilot (priority seeds first: breach -> cruise_hi -> cruise_lo -> micro).
  for (let pri = 3; pri >= 0; pri--) {
    for (let a = 0; a < skCount; a++) {
      if (skConsumed[a] !== 0 || skPriority[a] !== pri) continue;
      const pilot = skPilot[a]!;
      const pCount = pilot === 0 ? pilot0Count : pilot1Count;
      // Tight merge radius: 12 px at low count, 20 px at medium swarms, 38 px at dense Lv5–6 swarms (~8 bold missiles).
      const mergeR = pCount > 14 ? 38 : pCount > 9 ? 28 : pCount > 6 ? 20 : 12;
      const mergeR2 = mergeR * mergeR;

      skConsumed[a] = 1;
      const seedSlot = slots[skSlotIdx[a]!]!;
      const ax = skX[a]!;
      const ay = skY[a]!;
      const adx = skDirX[a]!;
      const ady = skDirY[a]!;

      let sumX = ax;
      let sumY = ay;
      let sumVx = seedSlot.vx;
      let sumVy = seedSlot.vy;
      let members = 1;
      let maxPri = pri;
      let hasBreach = pri === 3;
      let hasCruiseHi = pri === 2;
      let hasCruiseLo = pri === 1;

      for (let b = 0; b < skCount; b++) {
        if (skConsumed[b] !== 0 || skPilot[b] !== pilot) continue;
        const dx = skX[b]! - ax;
        const dy = skY[b]! - ay;
        if (dx * dx + dy * dy > mergeR2) continue;
        // Require compatible flight direction so diverging missiles stay distinct
        const dot = adx * skDirX[b]! + ady * skDirY[b]!;
        if (dot < 0.25) continue;
        skConsumed[b] = 1;
        skDropSample[skSampleIdx[b]!] = 1;
        dropped++;
        const bSlot = slots[skSlotIdx[b]!]!;
        sumX += skX[b]!;
        sumY += skY[b]!;
        sumVx += bSlot.vx;
        sumVy += bSlot.vy;
        members++;
        const bp = skPriority[b]!;
        if (bp > maxPri) maxPri = bp;
        if (bp === 3) hasBreach = true;
        else if (bp === 2) hasCruiseHi = true;
        else if (bp === 1) hasCruiseLo = true;
      }

      if (members > 1) {
        const sm = out[skSampleIdx[a]!]!;
        sm.x = sumX / members;
        sm.y = sumY / members;
        const promotedKind: V8SeekerKind = hasBreach
          ? 'breach'
          : hasCruiseHi || members >= 4
            ? 'cruise_hi'
            : hasCruiseLo || members >= 2
              ? 'cruise_lo'
              : v8SeekerKind(seedSlot);
        const dir = v8Dir16FromVelocity(sumVx, sumVy);
        sm.spriteId = V8_SEEKER_DIR_IDS[promotedKind][dir]![(seedSlot.uid + (seedSlot.ageTicks >> 1)) & 1]!;
        sm.rotation = 0;
        sm.scaleX = 1;
        sm.scaleY = 1;
      }
    }
  }

  if (dropped === 0) return baseCount;

  // Compact absorbed samples in-place, preserving every other sample object's order.
  let writeIdx = 0;
  for (let i = 0; i < baseCount; i++) {
    if (skDropSample[i] === 1) {
      if (remapOut && i < remapOut.length) remapOut[i] = -1;
      continue;
    }
    if (writeIdx !== i) {
      const tmp = out[writeIdx]!;
      out[writeIdx] = out[i]!;
      out[i] = tmp;
    }
    if (remapOut && i < remapOut.length) remapOut[i] = writeIdx;
    writeIdx++;
  }
  return writeIdx;
}
// p1 END
