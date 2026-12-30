/**
 * Fire Sharker Overhauls v4 — `wpn_flame` (HG-9 Iron Bastion) Overhaul behaviors
 * (docs/plans/playtest-v2-bastion-chakram-stasis.md §1). No card takes anything away from the plain Iron Bastion.
 *
 *   FLAK WALL (FOCUS, key `lance`)
 *     I  Airburst Wall      — Focused: widens the flak arc (+35%, `coneBps: 13_500`), adds +1 pierce and strips 35%
 *                             of stage armor inside the 150–180 px cap (zero range extension).
 *     II Concussion Shells  — Focused primary shells deal instant +35% stage damage (zero ramp-up), shove non-boss
 *                             air enemies back 24 px (`6_144 Fx`, safe against welded mounts & mini-bosses) and JAM
 *                             struck enemies for 36 t (`0.6 s`, respecting D-071 boss-core immunity & hardpoint rules).
 *     III Bunker Buster     — Focused primary shells deal instant +75% stage damage, fracture stage targets so fractured
 *                             kills detonate 38 px (`9_728 Fx`) tungsten shrapnel chains (clipped to `wallY`, capped at
 *                             6 per tick), and burst a 48 t (`0.8 s`) 30 px (`7_680 Fx`) 50%-slow Flak Smoke cloud at
 *                             the flak wall (`wallY + radiusFx`, reusing `HazardSlot` + `availablePilotSlowFields`).
 *   BARRAGE (FLIGHT, key `napalm`)
 *     I  Recoil Strafe      — Moving in any direction (`UP|DOWN|LEFT|RIGHT`) grants +15% fire rate; unfocused horizontal
 *                             strafing leans the flak fan up to ±18° (`51 Ang`) into `steerBps`. End-cap bursts drop
 *                             28 px shrapnel craters (180 t = 3 s, clamped to `wallY + radiusFx`) that shred air/ground
 *                             and JAM ground guns.
 *     II Drop Mines         — While moving and firing (`stillTicks === 0`), automatically deploys a pulsing 24 px Flak
 *                             Mine (`ANCHOR`, cap 4) every 60 t (`1.0 s`) at the flak tip / first unit in path (clamped
 *                             strictly to `>= wallY + anchorRadiusFx`), pulsing ×2 concussive shrapnel and jamming ground.
 *     III Rolling Barrage   — Consecutive Drop Mines automatically link into a live 50%-slow Flak Curtain
 *                             (`SLOW_FIELD_KIND.SEGMENT`, `5_000 bps`, 8 px half-width) behind your path, burning air
 *                             and ground foes strictly inside `wallY`.
 *   BASTION (ROLE, key `backdraft`)
 *     I  Flak Screen        — 96 px flak pulses every 60 t while firing; shells and pulses cut ordnance for 24 px air bursts.
 *     II Counter-Battery    — Pulses every 45 t (85% volley dmg); cut rockets & missiles reflect at their launcher.
 *     III Aegis Flak Ring   — 6 flak shields at 56 px that reflect ordnance, shred close foes and JAM open boss guns;
 *                             partner within 96 px widens the ring around the pilots' midpoint.
 *
 * Boss share: only the primary fan reaches boss parts. Craters, smoke, mines, curtain links, cut bursts, reflected
 * rounds, orbiters, fractures and shrapnel chains are non-boss, so `bossVolleyExpectation` models the fan alone: its
 * focused cone (`13_500`), its Recoil Strafe moving cadence (`+15%`) and its unfocused `±51 Ang` strafe lean.
 * `bossConditionBps` blends one level per conditional family weighted by declared swing:
 *   FLAK WALL II/III  `shot.firedFocused ? BPS_ONE : 0` (instant peak on Focus, clean floor unfocused);
 *   BARRAGE III       hit time: a curtain link across the part `10_000`, a mine on it `5_000`;
 *   BASTION III       hit time: the Aegis ring reaching the part `10_000` (point blank).
 *
 * regs: 0 = next tick a Recoil Strafe crater may drop, 4 = mobile Drop Mine charge ticks (0..59 while moving & firing),
 *       5 = `tick + 1` of the last `syncPilotTick` advance, 6 = next Bastion pulse tick, 7 = moving input flag (0/1).
 * A pilot that is not Alive or in the deathbomb window drops its mine charge and smoke clouds.
 */
import { getWeaponTier, type ProjectileEmitterDef, type WeaponLevel, type WeaponTierDef } from '@content/types';
import { BPS_ONE, PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
import {
  absInt,
  clampInt,
  divTrunc,
  fanOffset,
  fxCos,
  fxMul,
  fxSegmentHitsCircle,
  fxSin,
  fxWithinRadius,
  intSqrt,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import {
  allocHazard,
  enemyIntangible,
  freeSlot,
  SLOW_FIELD_KIND,
  nextLiveBullet,
  type EnemyBulletSlot,
  type EnemySlot,
  type HazardSlot,
} from '@sim/state/pools';
import { INPUT_BIT } from '@sim/state/world';
import { pushSlowField } from '../overhaulCore';
import { hasLiveSolidWall, shotStoppedShortByWall } from '../stageMechanics';
import {
  ANCHOR_MERGE_RADIUS_FX,
  ANCHOR_STATE,
  SHOT_BEHAVIOR,
  cardBossFloorDeltaBps,
  cardBossPeakDeltaBps,
  cardParams,
  ownedRank,
  resetOverhaulVolley,
  resolveVolleyRanks,
  type BossHitGeometry,
  type OverhaulVolleyState,
  type V07PilotWeaponView,
  type V07ShotEmitterContext,
  type V07ShotSlotView,
  type V07WeaponTables,
  type WeaponBehaviorHandler,
} from './behavior';
import {
  ANCHOR_PULSE_DAMAGE_BPS,
  ORBIT_CENTER,
  availablePilotSlowFields,
  clampAnchorY,
  emitTierVolley,
  ensureOrbiters,
  normalizedBonusDamageSub,
  plantOrRefreshAnchor,
  pushHitUidRing,
  rangeFalloffDamageSub,
  runwayLocked,
  syncOrStepPilotOrbiters,
  tierTotalDmgSub,
} from './shared';

const FAMILY_LANCE = 0;
const FAMILY_NAPALM = 1;
const FAMILY_BACKDRAFT = 2;

const R_PATCH_NEXT_TICK = 0;
const R_MINE_CHARGE = 4;
const R_SYNC_TICK = 5;
const R_PULSE_NEXT_TICK = 6;
const R_MOVING = 7;

const ANGLE_UP = 768;
const ANGLE_MASK = 1023;
const MOVE_INPUT_MASK = INPUT_BIT.UP | INPUT_BIT.DOWN | INPUT_BIT.LEFT | INPUT_BIT.RIGHT;

/** Concussion Shells: non-boss air shove distance (24 px = 6_144 Fx) and top playfield margin (16 px = 4_096 Fx). */
const CONCUSSION_SHOVE_FX = 6_144;
const SHOVE_MIN_Y_FX = 4_096;
/** Bunker Buster: Flak Smoke clouds reuse the unused `swap_shockwave` hazard slot kind (zero schema change). */
const FLAK_SMOKE_KIND = 'swap_shockwave' as const;
const FLAK_SMOKE_CAP = 3;
/** Drop Mines: each mine pulse deals ×2 the shared anchor pulse (non-boss). */
const SLAG_PULSE_DAMAGE_BPS = ANCHOR_PULSE_DAMAGE_BPS * 2;
/** Drop Mines: half-width of the centre column searched for the unit the mine sticks to. */
const SLAG_COLUMN_HALF_WIDTH_FX = 1_024;
/** Rolling Barrage boss condition: one of the pilot's mines on the part (a curtain link across it is 10_000). */
const FIREWALL_ANCHOR_CONDITION_BPS = 5_000;
/** Aegis Flak Ring shield hit radius (the shared orbiter radius): the ring reaches a part within ring + part + this. */
const AEGIS_CUTTER_RADIUS_FX = 768;
/** Bunker Buster shrapnel burst: 50% of the pilot's tier volley to every non-boss unit inside the radius. */
const FIREBALL_DAMAGE_BPS = 5_000;
/** Per-tick, per-pilot proc throttle key of Bunker Buster shrapnel chains. */
const FIREBALL_PROC_KEY = 5;
/** Shrapnel chain queue capacity (the per-tick cap `procsPerTick` is clamped to it). */
const FIREBALL_QUEUE_CAP = 8;
/** Shrapnel burst VFX: the renderer's flame-tinted burst pop (`evolution_proc` kind). */
const FIREBALL_PROC_KIND = 'plasma_burst';
/** Recoil Strafe: at most 8 live shrapnel craters per pilot (oldest recycled); a ground hit may drop half a period early. */
const PATCH_CAP = 8;
/** Planted Drop Mines never spend out on contact (their pulse deals the damage). */
const ANCHOR_CONTACT_PIERCE = 1_000_000;
/** Rolling Barrage curtain link damage pulse (same cadence as the Drop Mine pulse). */
const LINK_PULSE_TICKS = 15;
/** Counter-Battery: reflected ordnance carries a full tier volley (non-boss). */
const REFLECT_DAMAGE_BPS = 10_000;
/** Flak Screen: every cut round bursts against air for 50% of the tier volley (non-boss). */
const CUT_BURST_DAMAGE_BPS = 5_000;
/** Aegis Flak Ring shields persist 10 s and are topped up every volley. */
const AEGIS_ORBIT_LIFETIME_TICKS = 600;
const AEGIS_ORBITER_KIND = 1;

function flameParams(tables: V07WeaponTables, family: number, rank: number) {
  return cardParams(tables, 'wpn_flame', family, rank);
}

/** True while the pilot can keep active overhaul state: active and Alive, or inside the deathbomb window. */
function pilotFights(ctx: V07ShotEmitterContext, pilot: 0 | 1): boolean {
  const plane = ctx.world.players[pilot];
  return plane.active && (plane.status === 'Alive' || plane.status === 'PendingDeathbomb');
}

/**
 * Advances the pilot's moving flag and mobile Drop Mine charge by this tick, at most once per tick
 * (`fire` runs it before emitting, `stepPilot` on every tick the pilot does not fire).
 */
function syncPilotTick(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): void {
  const regs = p.overhaulRegs;
  const stamp = ctx.world.tick + 1;
  if (regs[R_SYNC_TICK] === stamp) return;
  regs[R_SYNC_TICK] = stamp;
  const fights = pilotFights(ctx, p.pilot);
  const plane = ctx.world.players[p.pilot];
  const actuallyMoving =
    plane.active && plane.status === 'Alive' && p.stillTicks === 0 && (plane.prevInputMask & MOVE_INPUT_MASK) !== 0;
  regs[R_MOVING] = actuallyMoving ? 1 : 0;
  if (!fights || ownedRank(p.upgradeMask, FAMILY_NAPALM) < 2) {
    regs[R_MINE_CHARGE] = 0;
    return;
  }
  const firing = (plane.prevInputMask & INPUT_BIT.FIRE) !== 0 || plane.autofireEnabled;
  if (
    actuallyMoving &&
    firing &&
    !ctx.world.timeline.sectorClearInvuln &&
    !runwayLocked(ctx.world, ctx.tables)
  ) {
    regs[R_MINE_CHARGE] = (regs[R_MINE_CHARGE] ?? 0) + 1;
  }
}

/** True when `shot` is a FLAK WALL primary shell. */
function isLancePrimary(shot: V07ShotSlotView): boolean {
  return shot.genDepth === 0 && shot.shotBehavior === SHOT_BEHAVIOR.STANDARD;
}

/** Hit-local Airburst Wall armor strip. A piercing shell keeps its original penetration for the next target. */
export function lanceArmorPenBps(tables: V07WeaponTables, shot: V07ShotSlotView, e: EnemySlot): number {
  if (
    e.bossPartId !== null ||
    !shot.firedFocused ||
    !isLancePrimary(shot) ||
    shot.moduleShot ||
    shot.isShrapnel ||
    ownedRank(shot.upgradeMask, FAMILY_LANCE) < 1
  ) {
    return shot.armorPenBps;
  }
  return maxInt(shot.armorPenBps, flameParams(tables, FAMILY_LANCE, 1).armorPenBps ?? 0);
}

/** True when `shot` is a focused Bunker Buster primary shell (its hits fracture stage targets). */
function isBunkerBusterShot(shot: V07ShotSlotView): boolean {
  return shot.firedFocused && isLancePrimary(shot) && ownedRank(shot.upgradeMask, FAMILY_LANCE) >= 3;
}

function pilotTierTotal(tables: V07WeaponTables, level: WeaponLevel): number {
  return tierTotalDmgSub(getWeaponTier(tables.weapons.wpn_flame, level));
}

/** D-022 hard range ceiling Y for `p`'s current `wpn_flame` tier (0 secondary damage past this line; Phantom-Echo-aware). */
function tierWallY(tables: V07WeaponTables, p: V07PilotWeaponView): number {
  const capFx = getWeaponTier(tables.weapons.wpn_flame, p.weaponLevel).hardRangeCapFx ?? tables.weapons.wpn_flame.hardRangeCapFx ?? 0;
  return (p.echoTicks > 0 ? p.echoY : p.y) - capFx;
}

/** Originating D-022 wall Y for `shot` (preserves Echo & moving-UP origin), falling back to `tierWallY`. */
function shotWallY(tables: V07WeaponTables, p: V07PilotWeaponView, shot: V07ShotSlotView | null): number {
  return shot !== null && shot.hardRangeCapFx > 0 ? shot.originY - shot.hardRangeCapFx : tierWallY(tables, p);
}

function isNonBossTarget(e: EnemySlot): boolean {
  return e.active && e.hpSub > 0 && e.bossPartId === null && e.shutterOpen && e.leadInTicks === 0 && !enemyIntangible(e);
}

/** Same-tick dedupe for Concussion Shells shove so multi-shell volleys shove each air enemy once per tick (zero-GC, clone-safe). */
let shoveScratchWorld: object | null = null;
let shoveScratchTick = -1;
let shoveScratchCount = 0;
const SHOVE_SCRATCH_KEYS = new Int32Array(64);

/** Clears same-tick shove dedupe scratch at the start of every `stepWorld` so in-place snapshot replays stay deterministic. */
export function resetFlameStepScratch(): void {
  shoveScratchWorld = null;
  shoveScratchTick = -1;
  shoveScratchCount = 0;
}

function claimConcussionShove(world: { readonly tick: number }, pilot: 0 | 1, enemyUid: number): boolean {
  if (world !== shoveScratchWorld || world.tick !== shoveScratchTick) {
    shoveScratchWorld = world;
    shoveScratchTick = world.tick;
    shoveScratchCount = 0;
  }
  const key = (enemyUid << 1) | pilot;
  for (let i = 0; i < shoveScratchCount; i++) {
    if (SHOVE_SCRATCH_KEYS[i] === key) return false;
  }
  if (shoveScratchCount < SHOVE_SCRATCH_KEYS.length) SHOVE_SCRATCH_KEYS[shoveScratchCount++] = key;
  return true;
}

/** Fractures/burns every non-boss enemy inside `radiusFx` (air + ground; burn never DoTs boss parts). */
function igniteNonBossInRadius(
  ctx: V07ShotEmitterContext,
  pilot: 0 | 1,
  xFx: number,
  yFx: number,
  radiusFx: number,
  dpsSub: number,
  ticks: number,
  wallY: number,
): void {
  for (const e of ctx.world.pools.enemies) {
    if (!isNonBossTarget(e) || e.y + e.radiusFx < wallY || !fxWithinRadius(xFx, yFx, e.x, e.y, radiusFx + e.radiusFx)) continue;
    ctx.applyBurn(e, pilot, dpsSub, ticks);
  }
}

/** Craters and Drop Mines JAM ground guns. Craters also shred aircraft for their remaining lifetime. */
function stepSlagZone(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  xFx: number,
  yFx: number,
  radiusFx: number,
  ticks: number,
  scale: number,
  patch?: HazardSlot,
): void {
  for (const e of ctx.world.pools.enemies) {
    if (!e.active || e.hpSub <= 0 || e.leadInTicks > 0 || enemyIntangible(e) || !fxWithinRadius(xFx, yFx, e.x, e.y, radiusFx + e.radiusFx)) {
      continue;
    }
    if (e.layer === 'ground') {
      if (e.shutterOpen) ctx.jamEnemy(p, e, ticks, scale);
    } else if (patch && patch.remainingTicks > 1 && isNonBossTarget(e)) {
      // Short refresh window (capped by crater remaining life) so brushing a crater never stretches a Bunker Buster fracture.
      ctx.applyBurn(e, p.pilot, patch.damageSub, minInt(ticks + 1, patch.remainingTicks - 1));
    }
  }
}

/* ------------------------------------------------------------------ */
/* FLAK WALL III: Bunker Buster Flak Smoke clouds (`swap_shockwave`)   */
/* ------------------------------------------------------------------ */

function isPilotSmoke(h: HazardSlot, pilot: 0 | 1): boolean {
  return h.active && h.kind === FLAK_SMOKE_KIND && h.pilot === pilot;
}

/**
 * Drops (or refreshes) a 48 t, 30 px 50%-slow Flak Smoke cloud at the flak wall, strictly clamped at or below
 * `wallY + radiusFx`. Past `FLAK_SMOKE_CAP` (3), the oldest cloud is recycled.
 */
function dropFlakSmoke(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, xFx: number, yFx: number): void {
  const prm = flameParams(ctx.tables, FAMILY_LANCE, 3);
  const ticks = prm.durationTicks ?? 48;
  const radiusFx = prm.secondaryRadiusFx ?? 7_680;
  const slowScaleBps = prm.slowScaleBps ?? 5_000;
  const minY = maxInt(radiusFx, tierWallY(ctx.tables, p) + radiusFx);
  const y = clampInt(maxInt(yFx + radiusFx, minY), minY, PLAYFIELD_H_FX - radiusFx);
  const x = clampInt(xFx, radiusFx, PLAYFIELD_W_FX - radiusFx);
  const mergeRadiusFx = radiusFx >> 1;
  const hazards = ctx.world.pools.hazards;
  let count = 0;
  let oldest = -1;
  for (let i = 0; i < hazards.length; i++) {
    const h = hazards[i]!;
    if (!isPilotSmoke(h, p.pilot)) continue;
    if (fxWithinRadius(x, y, h.x, h.y, mergeRadiusFx)) {
      h.x = x;
      h.y = y;
      h.radiusFx = radiusFx;
      h.damageSub = slowScaleBps;
      h.remainingTicks = ticks;
      h.maxTicks = ticks;
      return;
    }
    count += 1;
    if (oldest < 0 || h.remainingTicks < hazards[oldest]!.remainingTicks) oldest = i;
  }
  if (count >= FLAK_SMOKE_CAP && oldest >= 0) freeSlot(hazards, oldest);
  const idx = allocHazard(ctx.world);
  if (idx < 0) return;
  const h = hazards[idx]!;
  h.kind = FLAK_SMOKE_KIND;
  h.pilot = p.pilot;
  h.x = x;
  h.y = y;
  h.radiusFx = radiusFx;
  h.damageSub = slowScaleBps;
  h.remainingTicks = ticks;
  h.maxTicks = ticks;
}

/** Registers the pilot's active Flak Smoke clouds as 50% bullet-slow circles, honoring the 2P slow budget. */
function stepFlakSmoke(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): void {
  const hazards = ctx.world.pools.hazards;
  if (!pilotFights(ctx, p.pilot)) {
    for (let i = 0; i < hazards.length; i++) {
      if (isPilotSmoke(hazards[i]!, p.pilot)) freeSlot(hazards, i);
    }
    return;
  }
  const prm = flameParams(ctx.tables, FAMILY_LANCE, 3);
  const slowScaleBps = prm.slowScaleBps ?? 5_000;
  const slots = ctx.world.players[1].active
    ? minInt(FLAK_SMOKE_CAP, availablePilotSlowFields(ctx.world, p.pilot))
    : FLAK_SMOKE_CAP;
  let pushed = 0;
  for (const h of hazards) {
    if (!isPilotSmoke(h, p.pilot)) continue;
    if (pushed >= slots) break;
    pushSlowField(ctx.world, SLOW_FIELD_KIND.CIRCLE, h.x, h.y, h.x, h.y, h.radiusFx, slowScaleBps, p.pilot);
    pushed += 1;
  }
}

/* ------------------------------------------------------------------ */
/* BARRAGE I: Recoil Strafe shrapnel craters (ground `napalm` hazards) */
/* ------------------------------------------------------------------ */

/** True when `h` is one of the pilot's live shrapnel craters. */
function isPilotPatch(h: HazardSlot, pilot: 0 | 1): boolean {
  return h.active && h.kind === 'napalm' && h.pilot === pilot;
}

/**
 * Drops (or refreshes) a 180 t, 28 px shrapnel crater at (`xFx`, `yFx`), strictly clamped at or below `wallY + radiusFx`.
 * A crater inside an existing one refreshes it; past `PATCH_CAP` the oldest one is recycled.
 */
function dropPatch(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, xFx: number, yFx: number, wallY = tierWallY(ctx.tables, p)): void {
  const prm = flameParams(ctx.tables, FAMILY_NAPALM, 1);
  const ticks = prm.durationTicks ?? 180;
  const radiusFx = prm.splashRadiusFx ?? 7_168;
  const y = maxInt(yFx, wallY + radiusFx);
  const x = clampInt(xFx, 0, PLAYFIELD_W_FX);
  const hazards = ctx.world.pools.hazards;
  let count = 0;
  let oldest = -1;
  for (let i = 0; i < hazards.length; i++) {
    const h = hazards[i]!;
    if (!isPilotPatch(h, p.pilot)) continue;
    if (fxWithinRadius(x, y, h.x, h.y, h.radiusFx)) {
      h.x = x;
      h.y = y;
      h.remainingTicks = h.maxTicks;
      return;
    }
    count += 1;
    if (oldest < 0 || h.remainingTicks < hazards[oldest]!.remainingTicks) oldest = i;
  }
  if (count >= PATCH_CAP && oldest >= 0) freeSlot(hazards, oldest);
  const idx = allocHazard(ctx.world);
  if (idx < 0) return;
  const h = hazards[idx]!;
  h.kind = 'napalm';
  h.pilot = p.pilot;
  h.x = x;
  h.y = y;
  h.radiusFx = radiusFx;
  h.damageSub = prm.burnDpsSub ?? 2_400;
  h.remainingTicks = ticks;
  h.maxTicks = ticks;
}

/* ------------------------------------------------------------------ */
/* BARRAGE II/III: Drop Mines + Rolling Barrage curtain links          */
/* ------------------------------------------------------------------ */

/** Live planted Drop Mines of the pilot in deploy order; module scratch, never retained. */
const LINK_ANCHORS: (V07ShotSlotView | null)[] = [null, null, null, null];

/** Collects the pilot's planted Drop Mines oldest → newest into `LINK_ANCHORS`; returns the count. */
function collectAnchorsByAge(ctx: V07ShotEmitterContext, pilot: 0 | 1): number {
  let n = 0;
  for (const s of ctx.world.pools.playerShots) {
    const a = s as V07ShotSlotView;
    if (!a.active || a.pilot !== pilot || a.shotBehavior !== SHOT_BEHAVIOR.ANCHOR || a.anchorState !== ANCHOR_STATE.PLANTED) continue;
    if (n >= LINK_ANCHORS.length) break;
    let i = n;
    while (i > 0 && LINK_ANCHORS[i - 1]!.spawnedTick > a.spawnedTick) {
      LINK_ANCHORS[i] = LINK_ANCHORS[i - 1]!;
      i -= 1;
    }
    LINK_ANCHORS[i] = a;
    n += 1;
  }
  return n;
}

/**
 * Drop Mines (`BARRAGE II`): deploys a pulsing 24 px Flak Mine (`ANCHOR`, cap 4) once `R_MINE_CHARGE` reaches
 * `periodTicks` (60 t = 1.0 s) of mobile firing (`stillTicks === 0`). Strictly clamped to `>= wallY + anchorRadiusFx`.
 */
function tryDeployDropMine(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): void {
  const rank = ownedRank(p.upgradeMask, FAMILY_NAPALM);
  if (rank < 2) return;
  const prm = flameParams(ctx.tables, FAMILY_NAPALM, rank);
  const period = maxInt(1, prm.periodTicks ?? 60);
  const regs = p.overhaulRegs;
  if ((regs[R_MINE_CHARGE] ?? 0) < period) return;
  regs[R_MINE_CHARGE] = 0;

  const tierDef = getWeaponTier(ctx.tables.weapons.wpn_flame, p.weaponLevel);
  const tipReach = tierDef.hardRangeCapFx ?? ctx.tables.weapons.wpn_flame.hardRangeCapFx ?? 0;
  const ox = p.echoTicks > 0 ? p.echoX : p.x;
  const oy = p.echoTicks > 0 ? p.echoY : p.y;
  const wallY = oy - tipReach;
  const anchorRadiusFx = prm.anchorRadiusFx ?? 6_144;
  const y = clampAnchorY(maxInt(slagTipY(ctx, ox, oy, tipReach), wallY + anchorRadiusFx));
  const merge = prm.mergeRadiusFx ?? ANCHOR_MERGE_RADIUS_FX;

  let pulseTimer = prm.anchorPulseTicks ?? 15;
  for (const a of ctx.world.pools.playerShots) {
    if (!a.active || a.pilot !== p.pilot || a.shotBehavior !== SHOT_BEHAVIOR.ANCHOR || a.anchorState !== ANCHOR_STATE.PLANTED) continue;
    if (fxWithinRadius(ox, y, a.x, a.y, merge)) {
      pulseTimer = a.anchorPulseTimer;
      break;
    }
  }
  const pulseDamageSub = scaleBps(tierTotalDmgSub(tierDef), SLAG_PULSE_DAMAGE_BPS);
  const anchor = plantOrRefreshAnchor(
    ctx,
    p,
    ox,
    y,
    prm.anchorTicks ?? 300,
    anchorRadiusFx,
    prm.anchorPulseTicks ?? 15,
    pulseDamageSub,
    prm.anchorCap ?? 4,
    merge,
  );
  if (anchor !== null) {
    anchor.anchorPulseTimer = pulseTimer;
    anchor.radiusFx = 0;
    anchor.pierceRemaining = ANCHOR_CONTACT_PIERCE;
    ctx.emitProc(p, 'slag_anchor', anchor.x, anchor.y);
  }
}

/** Rolling Barrage: every consecutive Drop Mine link registers a 50% slow-field segment, burns & pulses inside the mines' wall. */
function stepFirewall(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): void {
  const prm = flameParams(ctx.tables, FAMILY_NAPALM, 3);
  const halfW = prm.linkWidthFx ?? 2_048;
  const n = collectAnchorsByAge(ctx, p.pilot);
  const pulse = ctx.world.tick % LINK_PULSE_TICKS === 0;
  const slots = ctx.world.players[1].active ? availablePilotSlowFields(ctx.world, p.pilot) : n;
  let pushed = 0;
  for (let i = 1; i < n; i++) {
    const a = LINK_ANCHORS[i - 1]!;
    const b = LINK_ANCHORS[i]!;
    if (pushed < slots) {
      pushSlowField(ctx.world, SLOW_FIELD_KIND.SEGMENT, a.x, a.y, b.x, b.y, halfW, prm.slowScaleBps ?? 5_000, p.pilot);
      pushed += 1;
    }
    const linkWallY = minInt(a.y - a.anchorRadiusFx, b.y - b.anchorRadiusFx);
    const minX = minInt(a.x, b.x);
    const maxX = maxInt(a.x, b.x);
    const minY = minInt(a.y, b.y);
    const maxY = maxInt(a.y, b.y);
    for (const e of ctx.world.pools.enemies) {
      if (!isNonBossTarget(e) || e.y + e.radiusFx < linkWallY) continue;
      const r = halfW + e.radiusFx;
      if (e.x + r < minX || e.x - r > maxX || e.y + r < minY || e.y - r > maxY) continue;
      if (!fxSegmentHitsCircle(a.x, a.y, b.x, b.y, e.x, e.y, r)) continue;
      ctx.applyBurn(e, p.pilot, prm.burnDpsSub ?? 2_400, prm.burnTicks ?? 90);
      if (pulse) damageSecondary(ctx, p, e, a.damageSub, 'splash', linkWallY);
    }
  }
  for (let i = 0; i < n; i++) LINK_ANCHORS[i] = null;
}

/* ------------------------------------------------------------------ */
/* BASTION (ROLE): Flak Screen / Counter-Battery / Aegis Flak Ring     */
/* ------------------------------------------------------------------ */

/** Secondary kills bypass the primary hit hooks. Shrapnel chains have their own capped FIFO. */
function damageSecondary(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  e: EnemySlot,
  damage: number,
  source: 'shockwave' | 'splash',
  wallY?: number,
): void {
  if (ctx.damageEnemy(p, e, damage, source) > 0 && e.hpSub <= 0 && e.burnTicks > 0) {
    if (wallY !== undefined) {
      if (p.weaponId === 'wpn_flame' && ownedRank(p.upgradeMask, FAMILY_LANCE) >= 3) whiteHeatBurst(ctx, p, e.x, e.y, wallY);
    } else {
      FLAME_BEHAVIOR.onBurnKill?.(ctx, p, e);
    }
  }
}

/** A cut round bursts in place against non-boss air only (strictly inside the D-022 hard range wall). */
function burstCutRound(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  xFx: number,
  yFx: number,
  radiusFx: number,
  damageSub: number,
  wallY = tierWallY(ctx.tables, p),
): void {
  for (const e of ctx.world.pools.enemies) {
    if (!isNonBossTarget(e) || e.layer !== 'air' || e.y + e.radiusFx < wallY || !fxWithinRadius(xFx, yFx, e.x, e.y, radiusFx + e.radiusFx)) continue;
    damageSecondary(ctx, p, e, damageSub, 'splash', wallY);
  }
  ctx.emitProc(p, 'cinder_burst', xFx, yFx);
}

/** True when the pilot's shell or shield `s` touches ordnance at (`bx`, `by`) this tick. */
function flameTouches(s: V07ShotSlotView, bx: number, by: number, br: number): boolean {
  const r = s.radiusFx + br;
  if (s.shotBehavior === SHOT_BEHAVIOR.ORBIT) return fxWithinRadius(s.x, s.y, bx, by, r);
  if (bx + r < minInt(s.prevX, s.x) || bx - r > maxInt(s.prevX, s.x) || by + r < minInt(s.prevY, s.y) || by - r > maxInt(s.prevY, s.y)) {
    return false;
  }
  return fxSegmentHitsCircle(s.prevX, s.prevY, s.x, s.y, bx, by, r);
}

/** The first primary or shield touching a destructible round between pulses. */
function touchingFlame(ctx: V07ShotEmitterContext, pilot: 0 | 1, b: EnemyBulletSlot, solidWallLive: boolean): V07ShotSlotView | null {
  for (const shot of ctx.world.pools.playerShots) {
    if (!shot.active || shot.pilot !== pilot || !shot.ordnanceBreaker || shot.genDepth > 0 || shot.isInterceptor) continue;
    if (shot.shotBehavior === SHOT_BEHAVIOR.ANCHOR || !flameTouches(shot, b.x, b.y, b.radiusFx)) continue;
    // Shells stop on a solid blast wall later this tick; the orbiting flak ring is no shell and has no path.
    if (solidWallLive && shot.shotBehavior !== SHOT_BEHAVIOR.ORBIT && shotStoppedShortByWall(ctx.world, shot, b.x, b.y, b.radiusFx)) continue;
    return shot;
  }
  return null;
}

/**
 * Resolves a BASTION (`Flak Screen` / `Counter-Battery` / `Aegis Flak Ring`) ordnance intercept for a pulse,
 * primary shell, or shield orbiter, clipped to the originating D-022 `wallY`.
 *
 * Returns `true` when the pilot/shot owns BASTION I+ and the intercept was handled (Rank II+ reflects non-mine
 * ordnance; otherwise cuts and triggers the 24 px air burst); returns `false` without mutating `b` if BASTION is
 * unowned or `b` is not live ordnance so callers such as `combat.ts:stepOrdnanceIntercepts` can fall through.
 */
export function interceptBackdraft(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  b: EnemyBulletSlot,
  sourceShot: V07ShotSlotView | null = null,
): boolean {
  const rank = ownedRank(sourceShot !== null ? sourceShot.upgradeMask : p.upgradeMask, FAMILY_BACKDRAFT);
  if (rank < 1 || !b.active || b.ordnanceKind === 'none') return false;
  const tierSub = pilotTierTotal(ctx.tables, p.weaponLevel);
  const wallY = shotWallY(ctx.tables, p, sourceShot);
  if (rank >= 2 && b.ordnanceKind !== 'mine') {
    const reflected = ctx.reflectOrdnance(p, b, scaleBps(tierSub, REFLECT_DAMAGE_BPS));
    if (reflected !== null) {
      if (reflected.y - reflected.radiusFx <= wallY) {
        reflected.active = false;
      } else {
        reflected.originY = reflected.y;
        reflected.hardRangeCapFx = maxInt(reflected.radiusFx, reflected.y - wallY);
      }
    }
    return true;
  }
  const radius = flameParams(ctx.tables, FAMILY_BACKDRAFT, minInt(rank, 2)).splashRadiusFx ?? 6_144;
  const x = b.x;
  const y = b.y;
  if (ctx.cutOrdnance(p, b)) burstCutRound(ctx, p, x, y, radius, scaleBps(tierSub, CUT_BURST_DAMAGE_BPS), wallY);
  return true;
}

/**
 * BASTION runs before generic ordnance interception. Pulses damage both layers while firing and share the
 * contact cut with shells and shields. Rank II returns missiles and rockets to their launcher. Mines still burst.
 */
function stepBackdraft(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, rank: number): void {
  const { world, tables } = ctx;
  const plane = world.players[p.pilot];
  const firing = (plane.prevInputMask & INPUT_BIT.FIRE) !== 0 || plane.autofireEnabled;
  const prm = flameParams(tables, FAMILY_BACKDRAFT, minInt(rank, 2));
  let pulseRadiusFx = 0;
  if (
    plane.active &&
    plane.status === 'Alive' &&
    firing &&
    !world.timeline.sectorClearInvuln &&
    !runwayLocked(world, tables) &&
    world.tick >= p.overhaulRegs[R_PULSE_NEXT_TICK]!
  ) {
    p.overhaulRegs[R_PULSE_NEXT_TICK] = world.tick + (prm.periodTicks ?? 60);
    pulseRadiusFx = prm.nearRangeFx ?? 24_576;
    const tierSub = pilotTierTotal(tables, p.weaponLevel);
    const damage = scaleBps(tierSub, prm.nearDamageBps ?? 6_000);
    for (const e of world.pools.enemies) {
      if (!isNonBossTarget(e) || !fxWithinRadius(p.x, p.y, e.x, e.y, pulseRadiusFx + e.radiusFx)) continue;
      damageSecondary(ctx, p, e, damage, 'shockwave');
    }
  }
  const solidWallLive = hasLiveSolidWall(world);
  const liveBullets = world.pools.enemyBullets;
  for (let bi = nextLiveBullet(liveBullets, 0); bi < liveBullets.length; bi = nextLiveBullet(liveBullets, bi + 1)) {
    const b = liveBullets[bi]!;
    if (!b.active || b.ordnanceKind === 'none') continue;
    const pulsed = pulseRadiusFx > 0 && fxWithinRadius(p.x, p.y, b.x, b.y, pulseRadiusFx + b.radiusFx);
    const shot = pulsed ? null : touchingFlame(ctx, p.pilot, b, solidWallLive);
    if (!pulsed && shot === null) continue;
    interceptBackdraft(ctx, p, b, shot);
    if (shot !== null && shot.shotBehavior !== SHOT_BEHAVIOR.ORBIT) {
      pushHitUidRing(shot, b.uid);
      shot.pierceRemaining -= 1;
      if (shot.pierceRemaining < 0) shot.active = false;
    }
  }
}

/* ------------------------------------------------------------------ */
/* FLAK WALL III: Bunker Buster tungsten shrapnel chains               */
/* ------------------------------------------------------------------ */

/** Pending shrapnel burst centres (module scratch, drained FIFO within one call; never retained). */
const FIREBALL_X = new Int32Array(FIREBALL_QUEUE_CAP);
const FIREBALL_Y = new Int32Array(FIREBALL_QUEUE_CAP);

/** Queues a shrapnel burst for `p` at (`xFx`, `yFx`) when the per-tick cap allows; returns the new queue tail. */
function queueFireball(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, cap: number, tail: number, xFx: number, yFx: number): number {
  if (tail >= FIREBALL_QUEUE_CAP || !ctx.procAllowed(p, FIREBALL_PROC_KEY, cap)) return tail;
  FIREBALL_X[tail] = xFx;
  FIREBALL_Y[tail] = yFx;
  return tail + 1;
}

/**
 * Bunker Buster: a fractured (burning) unit died at (`xFx`, `yFx`) and detonates into 38 px (`9_728 Fx`) tungsten
 * shrapnel that damages every non-boss air and ground unit inside `splashRadiusFx` and strictly inside `wallY`.
 * Fractured units killed by the detonation chain in turn, FIFO in enemy pool order, up to `procsPerTick` (6).
 */
function whiteHeatBurst(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  xFx: number,
  yFx: number,
  wallY = tierWallY(ctx.tables, p),
): void {
  const prm = flameParams(ctx.tables, FAMILY_LANCE, 3);
  const cap = minInt(FIREBALL_QUEUE_CAP, prm.procsPerTick ?? 6);
  const radiusFx = prm.splashRadiusFx ?? 9_728;
  const damageSub = scaleBps(pilotTierTotal(ctx.tables, p.weaponLevel), FIREBALL_DAMAGE_BPS);
  let tail = queueFireball(ctx, p, cap, 0, xFx, yFx);
  for (let head = 0; head < tail; head++) {
    const fx = FIREBALL_X[head]!;
    const fy = FIREBALL_Y[head]!;
    ctx.emitProc(p, FIREBALL_PROC_KIND, fx, fy);
    for (const e of ctx.world.pools.enemies) {
      if (!isNonBossTarget(e) || e.y + e.radiusFx < wallY || !fxWithinRadius(fx, fy, e.x, e.y, radiusFx + e.radiusFx)) continue;
      const burning = e.burnTicks > 0;
      ctx.damageEnemy(p, e, damageSub, 'splash');
      if (burning && e.hpSub <= 0) tail = queueFireball(ctx, p, cap, tail, e.x, e.y);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Primary tagging (focused condition, Recoil Strafe variant & lean)   */
/* ------------------------------------------------------------------ */

/** Outermost half-spread angle (Ang) across `tierDef`'s flank emitters. */
function tierMaxHalfSpreadAng(tierDef: WeaponTierDef): number {
  let maxHalf = 0;
  for (const em of tierDef.emitters) {
    if (em.spreadAng > 0 && em.count > 1) {
      const half = em.spreadAng >> 1;
      if (half > maxHalf) maxHalf = half;
    }
  }
  return maxHalf;
}

/**
 * Recoil Strafe lean (Ang) for a flank lane at `offsetAng`: center core emitters (`spreadAng === 0`) and
 * trailing-side flank lanes stay unleaned so forward & trailing coverage are never lost (D-077), while
 * strafe-side flank lanes sweep smoothly in the strafe direction up to full `leanAng` (±51 Ang).
 * Shared verbatim by `tagPrimary` and `flameFanExpectation`.
 */
function recoilStrafeLeanAng(tierDef: WeaponTierDef, offsetAng: number, leanAng: number): number {
  if (leanAng === 0 || offsetAng === 0 || (offsetAng > 0) !== (leanAng > 0)) return 0;
  const maxHalf = tierMaxHalfSpreadAng(tierDef);
  if (maxHalf <= 0) return 0;
  return divTrunc(leanAng * absInt(offsetAng), maxHalf);
}

/** Per-volley plan read by `tagPrimary` (module scratch; set by `fire` right before the emit). */
const FIRE_PLAN = { tier: null as WeaponTierDef | null, focusedCondition: 0, recoilStrafe: 0, leanAng: 0 };

function tagPrimary(
  _ctx: V07ShotEmitterContext,
  _p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  _emitterIndex: number,
  emitter: ProjectileEmitterDef,
  volley: OverhaulVolleyState,
): void {
  // FLAK WALL condition is stamped at fire time (`BPS_ONE` focused, `0` unfocused); Recoil Strafe moving cadence bit
  // (bit 0) and signed unfocused strafe lean (`leanAng << 1`) pack losslessly into `orbitAngleAng` (only ORBIT reads it).
  // Hard range caps are NEVER stretched under Focus.
  shot.conditionBps = FIRE_PLAN.focusedCondition;
  shot.orbitAngleAng = (FIRE_PLAN.leanAng << 1) | FIRE_PLAN.recoilStrafe;
  if (FIRE_PLAN.leanAng !== 0 && emitter.spreadAng !== 0 && FIRE_PLAN.tier !== null) {
    let offset = (shot.angleAng - ANGLE_UP) & ANGLE_MASK;
    if (offset >= 512) offset -= 1024;
    const laneLean = recoilStrafeLeanAng(FIRE_PLAN.tier, offset, FIRE_PLAN.leanAng);
    if (laneLean !== 0) {
      const speedFx = scaleBps(emitter.speedFx, volley.speedBps);
      shot.angleAng = (shot.angleAng + laneLean) & ANGLE_MASK;
      shot.vx = fxMul(fxCos(shot.angleAng), speedFx);
      shot.vy = fxMul(fxSin(shot.angleAng), speedFx);
    }
  }
}

/* ------------------------------------------------------------------ */
/* BARRAGE II: where the Drop Mine lands                               */
/* ------------------------------------------------------------------ */

/**
 * Y of the Drop Mine: the centre of the nearest live unit (boss parts included) whose body crosses the centre column
 * within `reachFx` ahead of (`xFx`, `yFx`); the flak tip `yFx − reachFx` when nothing is in the way.
 */
function slagTipY(ctx: V07ShotEmitterContext, xFx: number, yFx: number, reachFx: number): number {
  let tip = yFx - reachFx;
  for (const e of ctx.world.pools.enemies) {
    if (!e.active || e.hpSub <= 0 || e.leadInTicks > 0 || enemyIntangible(e) || e.y >= yFx || e.y <= tip) continue;
    if (absInt(e.x - xFx) > e.radiusFx + SLAG_COLUMN_HALF_WIDTH_FX) continue;
    tip = e.y;
  }
  return tip;
}

/* ------------------------------------------------------------------ */
/* Boss conditions (FLAK WALL II/III, BARRAGE III, BASTION III)        */
/* ------------------------------------------------------------------ */

/** Rolling Barrage: 10_000 when a curtain link crosses part `e`, 5_000 when a Drop Mine sits on it, else 0. */
function firewallConditionBps(ctx: V07ShotEmitterContext, pilot: 0 | 1, e: EnemySlot): number {
  const halfW = flameParams(ctx.tables, FAMILY_NAPALM, 3).linkWidthFx ?? 2_048;
  const n = collectAnchorsByAge(ctx, pilot);
  let level = 0;
  for (let i = 0; i < n && level < BPS_ONE; i++) {
    const a = LINK_ANCHORS[i]!;
    if (level === 0 && fxWithinRadius(a.x, a.y, e.x, e.y, a.anchorRadiusFx + e.radiusFx)) level = FIREWALL_ANCHOR_CONDITION_BPS;
    if (i > 0) {
      const prev = LINK_ANCHORS[i - 1]!;
      if (fxSegmentHitsCircle(prev.x, prev.y, a.x, a.y, e.x, e.y, halfW + e.radiusFx)) level = BPS_ONE;
    }
  }
  for (let i = 0; i < n; i++) LINK_ANCHORS[i] = null;
  return level;
}

/** Aegis Flak Ring: 10_000 when the pilot's shield ring (owner- or midpoint-centred) reaches part `e`, else 0. */
function aegisConditionBps(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, e: EnemySlot): number {
  const linkRadius = aegisLinkRadiusFx(ctx.tables, ctx.world, p);
  let cx = p.x;
  let cy = p.y;
  let r = flameParams(ctx.tables, FAMILY_BACKDRAFT, 3).orbitRadiusFx ?? 14_336;
  if (linkRadius > 0) {
    const partner = ctx.world.players[p.pilot === 0 ? 1 : 0];
    cx = divTrunc(p.x + partner.x, 2);
    cy = divTrunc(p.y + partner.y, 2);
    r = linkRadius;
  }
  return fxWithinRadius(cx, cy, e.x, e.y, r + e.radiusFx + AEGIS_CUTTER_RADIUS_FX) ? BPS_ONE : 0;
}

/** Declared floor-to-peak boss swing (bps) of ranks I..`rank` of `family`. */
function familySwingBps(tables: V07WeaponTables, family: number, rank: number): number {
  let swing = 0;
  for (let r = 1; r <= rank; r++) swing += cardBossPeakDeltaBps(tables, 'wpn_flame', family, r) - cardBossFloorDeltaBps(tables, 'wpn_flame', family, r);
  return swing;
}

/* ------------------------------------------------------------------ */
/* Aegis Flak Ring                                                     */
/* ------------------------------------------------------------------ */

/** Aegis Flak Ring shield contact (non-boss only: shields are shrapnel): burn, and a full JAM of the stage enemy. */
function onAegisCutterHit(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, _shot: V07ShotSlotView, e: EnemySlot): void {
  if (e.hpSub <= 0) {
    if (e.burnTicks > 0) FLAME_BEHAVIOR.onBurnKill?.(ctx, p, e);
    return;
  }
  const prm = flameParams(ctx.tables, FAMILY_BACKDRAFT, 3);
  ctx.applyBurn(e, p.pilot, prm.burnDpsSub ?? 6_000, prm.burnTicks ?? 90);
  ctx.jamEnemy(p, e, prm.jamTicks ?? 40, prm.jamScaleBps ?? 0);
}

/**
 * Aegis partner link: the ring radius around the pilots' midpoint while the partner is Alive within
 * `partnerRangeFx` of `p` (half their distance plus the base ring, capped at `orbitRadiusMaxFx`); 0 when unlinked.
 */
function aegisLinkRadiusFx(tables: V07WeaponTables, world: V07ShotEmitterContext['world'], p: V07PilotWeaponView): number {
  if (ownedRank(p.upgradeMask, FAMILY_BACKDRAFT) < 3) return 0;
  const self = world.players[p.pilot];
  const partner = world.players[p.pilot === 0 ? 1 : 0];
  if (!self.active || self.status !== 'Alive' || !partner.active || partner.status !== 'Alive') return 0;
  const prm = flameParams(tables, FAMILY_BACKDRAFT, 3);
  const dx = partner.x - p.x;
  const dy = partner.y - p.y;
  if (!fxWithinRadius(p.x, p.y, partner.x, partner.y, prm.partnerRangeFx ?? 24_576)) return 0;
  const base = prm.orbitRadiusFx ?? 14_336;
  return minInt(prm.orbitRadiusMaxFx ?? 22_528, base + (intSqrt(dx * dx + dy * dy) >> 1));
}

/* ------------------------------------------------------------------ */
/* Boss expectation                                                    */
/* ------------------------------------------------------------------ */

/**
 * Falloff-weighted damage one straight shell lands on the static part `geo`, flown tick by tick exactly as the sim
 * flies it: LUT velocity, `maxAgeTicks` collision passes, the hard range cap pinning the leading edge by vertical
 * distance (`stepPlayerShots`), the swept segment test (`shotHitsCircle`) and the falloff at the hit point.
 * 0 when the lane misses.
 */
function laneFalloffDamageSub(
  tables: V07WeaponTables,
  x0: number,
  y0: number,
  ang: number,
  speedFx: number,
  radiusFx: number,
  maxAgeTicks: number,
  capFx: number,
  damageSub: number,
  geo: BossHitGeometry,
): number {
  const vx = fxMul(fxCos(ang), speedFx);
  const vy = fxMul(fxSin(ang), speedFx);
  const r = radiusFx + geo.tr;
  const minY = capFx > 0 ? y0 - capFx + radiusFx : 0;
  let x = x0;
  let y = y0;
  for (let age = 1; age <= maxAgeTicks; age++) {
    const px = x;
    const py = y;
    x += vx;
    y += vy;
    const pinned = capFx > 0 && y <= minY;
    if (pinned) y = minY;
    const inBox = geo.tx + r >= minInt(px, x) && geo.tx - r <= maxInt(px, x) && geo.ty + r >= minInt(py, y) && geo.ty - r <= maxInt(py, y);
    if (inBox && fxSegmentHitsCircle(px, py, x, y, geo.tx, geo.ty, r)) {
      return rangeFalloffDamageSub(tables.weapons.wpn_flame.falloff, damageSub, pinned ? capFx : absInt(y0 - y));
    }
    if (pinned) break;
  }
  return 0;
}

/**
 * Expected boss-part SubHp × bps per volley: the flak fan under `mask` in that FOCUS state — Airburst Wall's focused
 * cone widening (`coneBps: 13_500`) and Recoil Strafe's unfocused strafe lean (`leanAng`, ±51 Ang), never extending
 * the tier's `150–180 px` hard range cap. `mask = 0` is the bare tier.
 */
function flameFanExpectation(
  tables: V07WeaponTables,
  tierDef: WeaponTierDef,
  mask: number,
  focused: boolean,
  geo: BossHitGeometry,
  leanAng = 0,
): number {
  const capFx = tierDef.hardRangeCapFx ?? tables.weapons.wpn_flame.hardRangeCapFx ?? 0;
  const lanceRank = focused ? ownedRank(mask, FAMILY_LANCE) : 0;
  const cone = lanceRank >= 1 ? flameParams(tables, FAMILY_LANCE, lanceRank).coneBps ?? BPS_ONE : BPS_ONE;
  const skew = focused || ownedRank(mask, FAMILY_NAPALM) < 1 ? 0 : leanAng;
  let e = 0;
  for (const em of tierDef.emitters) {
    const spreadAng = scaleBps(em.spreadAng, cone);
    const rangeFx = em.rangeFx;
    const maxAge = maxInt(1, divTrunc(rangeFx, maxInt(1, em.speedFx)));
    const x0 = geo.cx + (em.offsetXFx ?? 0);
    for (let i = 0; i < em.count; i++) {
      const offset = fanOffset(spreadAng, em.count, i);
      const laneLean = skew !== 0 && em.spreadAng !== 0 ? recoilStrafeLeanAng(tierDef, offset, skew) : 0;
      const ang = (ANGLE_UP + offset + laneLean) & ANGLE_MASK;
      e += laneFalloffDamageSub(tables, x0, geo.cy, ang, em.speedFx, em.hitboxRadiusFx, maxAge, capFx, em.damageSub, geo) * BPS_ONE;
    }
  }
  return e;
}

/* ------------------------------------------------------------------ */
/* Handler                                                             */
/* ------------------------------------------------------------------ */

export const FLAME_BEHAVIOR: WeaponBehaviorHandler = {
  planVolley(tables, p, tierDef, volley) {
    resetOverhaulVolley(volley, tierDef, volley.volleyOrdinal);
    resolveVolleyRanks(volley, p.upgradeMask);
    if (volley.rank2 >= 1) volley.ordnanceBreaker = true;
    if (volley.rank0 >= 1 && p.focused) {
      const prm = flameParams(tables, FAMILY_LANCE, volley.rank0);
      volley.coneBps = prm.coneBps ?? BPS_ONE;
      volley.extraPierce += prm.pierceBonus ?? 0;
    }
    const rawInput = (p as { readonly prevInputMask?: number }).prevInputMask;
    const moving = p.stillTicks === 0 && (rawInput !== undefined ? (rawInput & MOVE_INPUT_MASK) !== 0 : p.overhaulRegs[R_MOVING] !== 0);
    if (volley.rank1 >= 1 && moving) {
      volley.cadenceBonusBps += flameParams(tables, FAMILY_NAPALM, 1).cadenceBonusBps ?? 1_500;
    }
  },

  fire(ctx, p, tierDef, params, volley) {
    p.volleyCounter += 1;
    volley.volleyOrdinal = p.volleyCounter;
    const tables = ctx.tables;
    const regs = p.overhaulRegs;
    syncPilotTick(ctx, p);
    FLAME_BEHAVIOR.planVolley(tables, p, tierDef, volley);
    FIRE_PLAN.tier = tierDef;
    FIRE_PLAN.focusedCondition = volley.rank0 >= 2 && p.focused ? BPS_ONE : 0;
    FIRE_PLAN.recoilStrafe = volley.rank1 >= 1 && volley.cadenceBonusBps > 0 ? 1 : 0;
    FIRE_PLAN.leanAng =
      volley.rank1 >= 1 && !p.focused
        ? divTrunc(p.steerBps * (flameParams(tables, FAMILY_NAPALM, 1).steerMaxAng ?? 51), BPS_ONE)
        : 0;
    emitTierVolley(ctx, p, tierDef, params, volley, tagPrimary);
    FIRE_PLAN.tier = null;

    const tipReach = params.hardRangeCapFx;
    if (volley.rank0 >= 3 && p.focused) {
      dropFlakSmoke(ctx, p, p.x, p.y - tipReach);
    }

    if (volley.rank1 >= 1) {
      // End-cap flak wall crater drop: shifted along the unfocused strafe lean from the firing origin (center shell stays straight up per D-077).
      const centerAng = (ANGLE_UP + FIRE_PLAN.leanAng) & ANGLE_MASK;
      const tipX = FIRE_PLAN.leanAng === 0 ? p.x : clampInt(p.x + fxMul(fxCos(centerAng), tipReach), 0, PLAYFIELD_W_FX);
      const tipY = FIRE_PLAN.leanAng === 0 ? p.y - tipReach : p.y + fxMul(fxSin(centerAng), tipReach);
      if (ctx.world.tick >= regs[R_PATCH_NEXT_TICK]!) {
        dropPatch(ctx, p, tipX, tipY, p.y - tipReach);
        regs[R_PATCH_NEXT_TICK] = ctx.world.tick + (flameParams(tables, FAMILY_NAPALM, 1).periodTicks ?? 20);
      }
      if (volley.rank1 >= 2) tryDeployDropMine(ctx, p);
    }

    if (volley.rank2 >= 3) {
      const prm = flameParams(tables, FAMILY_BACKDRAFT, 3);
      for (const s of ctx.world.pools.playerShots) {
        const o = s as V07ShotSlotView;
        if (!o.active || o.pilot !== p.pilot || o.shotBehavior !== SHOT_BEHAVIOR.ORBIT) continue;
        // Extend live shield expiry without resetting `ageTicks` so the 20 t rearm cadence stays intact.
        o.maxAgeTicks = o.ageTicks + AEGIS_ORBIT_LIFETIME_TICKS;
      }
      ensureOrbiters(
        ctx,
        p,
        prm.orbitCap ?? 6,
        prm.orbitRadiusFx ?? 14_336,
        prm.orbitAngVelAng ?? 10,
        normalizedBonusDamageSub(volley, ANCHOR_PULSE_DAMAGE_BPS),
        AEGIS_ORBIT_LIFETIME_TICKS,
        true,
        AEGIS_ORBITER_KIND,
        prm,
      );
    }
  },

  onShotHit(ctx, p, shot, enemy) {
    // FLAK WALL II / III (Concussion Shells / Bunker Buster): focused primaries JAM, shove non-boss air back 24 px,
    // and at Rank III fracture stage targets for 38 px shrapnel chains.
    if (shot.firedFocused && isLancePrimary(shot)) {
      const lanceRank = ownedRank(shot.upgradeMask, FAMILY_LANCE);
      if (lanceRank >= 2) {
        const prm = flameParams(ctx.tables, FAMILY_LANCE, lanceRank);
        ctx.jamEnemy(p, enemy, prm.jamTicks ?? 36, prm.jamScaleBps ?? 0);
        if (
          enemy.bossPartId === null &&
          enemy.layer === 'air' &&
          !enemy.isMiniBoss &&
          enemy.parentEnemyUid < 0 &&
          enemy.hpSub > 0 &&
          claimConcussionShove(ctx.world, p.pilot, enemy.uid)
        ) {
          const dx = fxMul(fxCos(shot.angleAng), CONCUSSION_SHOVE_FX);
          const dy = fxMul(fxSin(shot.angleAng), CONCUSSION_SHOVE_FX);
          if (enemy.y + dy >= SHOVE_MIN_Y_FX) {
            enemy.x = clampInt(enemy.x + dx, 0, PLAYFIELD_W_FX);
            enemy.y = clampInt(enemy.y + dy, SHOVE_MIN_Y_FX, PLAYFIELD_H_FX);
          } else if (enemy.y > SHOVE_MIN_Y_FX) {
            enemy.x = clampInt(enemy.x + dx, 0, PLAYFIELD_W_FX);
            enemy.y = SHOVE_MIN_Y_FX;
          }
        }
        if (enemy.bossPartId === null && lanceRank >= 3) {
          ctx.applyBurn(enemy, p.pilot, prm.burnDpsSub ?? 4_800, prm.burnTicks ?? 120);
        }
      }
    }
    // Recoil Strafe: shells striking a ground unit drop a shrapnel crater under it (up to half a period early).
    if (shot.genDepth > 0 || shot.shotBehavior !== SHOT_BEHAVIOR.STANDARD || enemy.layer !== 'ground') return;
    if (ownedRank(shot.upgradeMask, FAMILY_NAPALM) < 1) return;
    const regs = p.overhaulRegs;
    const period = flameParams(ctx.tables, FAMILY_NAPALM, 1).periodTicks ?? 20;
    if (ctx.world.tick < regs[R_PATCH_NEXT_TICK]! - (period >> 1)) return;
    dropPatch(ctx, p, enemy.x, enemy.y, shotWallY(ctx.tables, p, shot));
    regs[R_PATCH_NEXT_TICK] = ctx.world.tick + period;
  },

  onShotKill(ctx, p, shot, killed) {
    // Bunker Buster: a fractured unit (or one a focused Bunker Buster shell fractures as it kills) bursts into shrapnel.
    if (ownedRank(shot.upgradeMask, FAMILY_LANCE) < 3) return;
    if (killed.burnTicks > 0 || isBunkerBusterShot(shot)) whiteHeatBurst(ctx, p, killed.x, killed.y, shotWallY(ctx.tables, p, shot));
  },

  onBurnKill(ctx, p, killed) {
    // Bunker Buster: a unit this pilot's fracture DoT finishes bursts into shrapnel too.
    if (p.weaponId !== 'wpn_flame' || ownedRank(p.upgradeMask, FAMILY_LANCE) < 3) return;
    whiteHeatBurst(ctx, p, killed.x, killed.y, tierWallY(ctx.tables, p));
  },

  onFuseTrigger() {
    return true;
  },

  onAnchorPulse(ctx, p, shot) {
    const rank = ownedRank(shot.upgradeMask, FAMILY_NAPALM);
    if (rank < 2) return;
    const prm = flameParams(ctx.tables, FAMILY_NAPALM, rank);
    const wallY = shot.y - shot.anchorRadiusFx;
    igniteNonBossInRadius(ctx, p.pilot, shot.x, shot.y, shot.anchorRadiusFx, prm.burnDpsSub ?? 2_400, prm.burnTicks ?? 90, wallY);
  },

  stepOrbiters(ctx, p) {
    if (ownedRank(p.upgradeMask, FAMILY_BACKDRAFT) < 3) {
      syncOrStepPilotOrbiters(ctx, p, null);
      return;
    }
    const linkRadius = aegisLinkRadiusFx(ctx.tables, ctx.world, p);
    const centre = linkRadius > 0 ? ORBIT_CENTER.MIDPOINT : ORBIT_CENTER.OWNER;
    for (const o of ctx.world.pools.playerShots) {
      if (o.active && o.pilot === p.pilot && o.shotBehavior === SHOT_BEHAVIOR.ORBIT) o.orbitCenterPilot = centre;
    }
    const ring = flameParams(ctx.tables, FAMILY_BACKDRAFT, 3);
    const shieldDamageSub = scaleBps(pilotTierTotal(ctx.tables, p.weaponLevel), ANCHOR_PULSE_DAMAGE_BPS);
    if (syncOrStepPilotOrbiters(ctx, p, onAegisCutterHit, linkRadius, ring, 0, 0, shieldDamageSub, interceptBackdraft) === 0) return;
    // Only live shield contacts JAM hardpoints. The shared JAM rule protects cores and enforces immunity.
    for (const e of ctx.world.pools.enemies) {
      if (!e.active || e.bossPartId === null || e.hpSub <= 0 || e.leadInTicks > 0 || !e.shutterOpen || enemyIntangible(e)) continue;
      for (const o of ctx.world.pools.playerShots) {
        if (!o.active || o.pilot !== p.pilot || o.shotBehavior !== SHOT_BEHAVIOR.ORBIT) continue;
        if (!fxWithinRadius(o.x, o.y, e.x, e.y, o.radiusFx + e.radiusFx)) continue;
        ctx.jamEnemy(p, e, ring.jamTicks ?? 40, ring.jamScaleBps ?? 0);
        break;
      }
    }
  },

  stepPilot(ctx, p) {
    syncPilotTick(ctx, p);
    const mask = p.upgradeMask;
    if (ownedRank(mask, FAMILY_LANCE) >= 3) stepFlakSmoke(ctx, p);
    const rankNapalm = ownedRank(mask, FAMILY_NAPALM);
    if (rankNapalm >= 1) {
      const prm = flameParams(ctx.tables, FAMILY_NAPALM, rankNapalm);
      const jamTicks = prm.jamTicks ?? 20;
      const jamScale = prm.jamScaleBps ?? 0;
      // Ground units and turrets inside shrapnel craters (and Drop Mines) stay jammed while inside.
      for (const h of ctx.world.pools.hazards) {
        if (isPilotPatch(h, p.pilot)) stepSlagZone(ctx, p, h.x, h.y, h.radiusFx, jamTicks, jamScale, h);
      }
      if (rankNapalm >= 2) {
        tryDeployDropMine(ctx, p);
        for (const s of ctx.world.pools.playerShots) {
          const a = s as V07ShotSlotView;
          if (!a.active || a.pilot !== p.pilot || a.shotBehavior !== SHOT_BEHAVIOR.ANCHOR || a.anchorState !== ANCHOR_STATE.PLANTED) continue;
          stepSlagZone(ctx, p, a.x, a.y, a.anchorRadiusFx, jamTicks, jamScale);
        }
      }
      if (rankNapalm >= 3) stepFirewall(ctx, p);
    }
    const rankBackdraft = ownedRank(mask, FAMILY_BACKDRAFT);
    if (rankBackdraft >= 1) stepBackdraft(ctx, p, rankBackdraft);
  },

  onGraze() {},
  onBomb() {},

  hitDamageSub(ctx, _p, shot, e, dmgSub) {
    // Concussion Shells (+35%) / Bunker Buster (+75%): instant focused primary bonus against stage targets.
    // Boss parts take the focused condition through `bossConditionBps`, never here.
    if (!shot.firedFocused || !isLancePrimary(shot) || e.bossPartId !== null) return dmgSub;
    const rank = ownedRank(shot.upgradeMask, FAMILY_LANCE);
    if (rank < 2) return dmgSub;
    const bonusBps = flameParams(ctx.tables, FAMILY_LANCE, rank).rampMaxBps ?? 0;
    return bonusBps > 0 ? scaleBps(dmgSub, BPS_ONE + bonusBps) : dmgSub;
  },

  bossConditionBps(ctx, p, shot, e) {
    // Every non-primary shot sits at the peak. A primary blends one level per conditional family, weighted by that
    // family's declared floor-to-peak swing, so `T(c)` is exactly floor + Σ swing × level:
    // FLAK WALL II/III (`shot.firedFocused ? BPS_ONE : 0`), Rolling Barrage links/mines (BARRAGE III), and Aegis ring (BASTION III).
    if (!isLancePrimary(shot)) return BPS_ONE;
    const mask = shot.upgradeMask;
    const tables = ctx.tables;
    const swingLance = familySwingBps(tables, FAMILY_LANCE, ownedRank(mask, FAMILY_LANCE));
    const swingNapalm = familySwingBps(tables, FAMILY_NAPALM, ownedRank(mask, FAMILY_NAPALM));
    const swingBackdraft = familySwingBps(tables, FAMILY_BACKDRAFT, ownedRank(mask, FAMILY_BACKDRAFT));
    const total = swingLance + swingNapalm + swingBackdraft;
    if (total <= 0) return BPS_ONE;
    let acc = swingLance * (shot.firedFocused ? BPS_ONE : 0);
    if (swingNapalm > 0) acc += swingNapalm * firewallConditionBps(ctx, p.pilot, e);
    if (swingBackdraft > 0) acc += swingBackdraft * aegisConditionBps(ctx, p, e);
    return divTrunc(acc, total);
  },

  bossVolleyVariant(shot) {
    return shot.shotBehavior === SHOT_BEHAVIOR.ORBIT ? 0 : shot.orbitAngleAng;
  },

  bossVolleyExpectation(tables, tierDef, _level, mask, geo, focused, _shotClass, variant) {
    const hasNapalm = mask !== 0 && ownedRank(mask, FAMILY_NAPALM) >= 1;
    const leanAng = hasNapalm && !focused && variant !== undefined ? variant >> 1 : 0;
    let e = flameFanExpectation(tables, tierDef, mask, focused, geo, leanAng);
    if (hasNapalm && variant !== undefined && (variant & 1) !== 0) {
      const cadenceBonusBps = flameParams(tables, FAMILY_NAPALM, 1).cadenceBonusBps ?? 1_500;
      e = divTrunc(e * (BPS_ONE + cadenceBonusBps), BPS_ONE);
    }
    return e;
  },
};
