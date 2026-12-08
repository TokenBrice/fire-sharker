/**
 * Combat resolution (canonical Steps 6-9 Pass 1): bombs & deathbombs, core-hitbox
 * collisions with the shield-shatter breaker, co-op rescue beacons, the graze ring,
 * and player-shot damage / kill settlement.
 */
import {
  HAMMER_FLAG,
  getActiveBoonValue,
  hasActiveBoon,
  hasActiveHammer,
} from '@content/boons';
import { getThreatRankDef } from '@content/threatRanks';
import {
  LOADOUT_FLAG,
  getWeaponTier,
  type ContentRegistry,
  type EvolutionBehaviorDef,
  type GuaranteedDropKind,
  type ModuleBehaviorDef,
  type ModuleDef,
  type RetrofitEffectDef,
  type WeaponDef,
  type WeaponLevel,
} from '@content/types';
import {
  BEAM_GRAZE_COOLDOWN_TICKS,
  BLAZING_OVERDRIVE_KILL_WINDOW_TICKS,
  BOMB_BOSS_DAMAGE_CAP_SUB,
  BOMB_EMP_MAX_BULLETS,
  BOMB_FRAG_GRAZE_DIRECT,
  BOMB_MAX_HOLD_TICKS,
  BOMB_POST_BLAST_IFRAMES_TICKS,
  BOSS_BOMB_DAMAGE_COOLDOWN_TICKS,
  BOSS_CORE_ARMOR_MULT_BPS,
  BOSS_RESERVED_SLOTS,
  BPS_ONE,
  CAPACITOR_GRAZE_BASE,
  CAPACITOR_LOCKOUT_TICKS,
  CHILL_MAX_TICKS,
  DEATHBOMB_WINDOW_TICKS,
  DEATH_CLEAR_RADIUS_FX,
  FLAMER_POINT_BLANK_BONUS_BPS,
  FLAMER_POINT_BLANK_RADIUS_FX,
  FX_SCALE,
  MAX_ARC_BOLTS_PER_PILOT,
  PILOT_SENTINEL_ID,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  PLAYER_GRAZE_R_FX,
  PLAYER_HITBOX_R_FX,
  PLAYER_MAX_X_FX,
  PLAYER_MAX_Y_FX,
  PLAYER_MIN_X_FX,
  PLAYER_MIN_Y_FX,
  REINFORCED_CELL_LOCKOUT_FLOOR_TICKS,
  RESCUE_BEACON_FAST_TICKS,
  RESCUE_BEACON_FULL_TICKS,
  RESCUE_BEACON_TOUCH_R_FX,
  RESPAWN_IFRAMES_TICKS,
  SHATTER_BREAKER_WINDOW_TICKS,
  SHATTER_CHAIN_WINDOW_TICKS,
  SHATTER_IFRAMES_BASE_TICKS,
  SHATTER_IFRAMES_CHAIN_TICKS,
  SHATTER_PULSE_R_FX,
  SQUADRON_WIPE_BONUS_SCORE,
  SWAP_RETROFIT_ICD_TICKS,
  TICK_HZ,
  pIconsRequiredForNextTier,
} from '@sim/constants';
import {
  ANGLE_UP,
  absInt,
  clampInt,
  divTrunc,
  fxAimVelocity,
  fxAtan2,
  fxCos,
  fxMul,
  fxSegmentHitsCircle,
  fxSin,
  fxWithinRadius,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import { pushEvent } from '@sim/state/events';
import {
  allocEnemyBullet,
  allocHazard,
  allocPlayerShot,
  freeSlot,
  type EnemyBulletSlot,
  type EnemySlot,
  type HitSource,
  type PlayerShotSlot,
} from '@sim/state/pools';
import { INPUT_BIT, type PlayerState, type WorldState } from '@sim/state/world';
import { isBossCoreUid, rescaleCoopBossForSoloSurvivor } from './boss';
import { addBombFragments, creditCapacitor } from './capacitor';
import { cancelBeamsForSource } from './enemies';
import {
  KILL_SURGE_CHAIN_GRACE_ID,
  KILL_SURGE_CHAIN_GRACE_TICKS,
  LEVEL_UP_HITSTOP_TICKS,
  MAX_LEVEL_HITSTOP_TICKS,
  POWER_SURPLUS_SCORE,
  addFragmentProgress,
  addSalvage,
  addScaledSalvage,
  addScore,
  applyPowerIconToPilot,
  awardPowerSurplus,
  computeSortieMultiplierBps,
  evaluateArmedContract,
  spawnPickup,
} from './economy';
import { mirrorGrazeRadiusBonusFx, mirrorMinChargeRechargeTicks } from './progression';
import { recordFormationKill } from './timeline';
import { spawnBarrageProtocolSalvo, spawnReboundSeeker } from './weapons';

/* ------------------------------------------------------------------ */
/* Tunables                                                            */
/* ------------------------------------------------------------------ */

const BOMB_LAUNCH_IFRAMES_TICKS = 12;
const BOMB_HOLD_IFRAMES_TICKS = 4;
const BOMB_BLAST_RADIUS_FX = 46_080; // 180 px
const BOMB_BLAST_TICKS = 18;
const BOMB_ENEMY_DAMAGE_SUB = 60_000;
/** Blast centre projects 2 px forward per held tick (60 px on a full 30 t hold). */
const BOMB_HOLD_PROJECTION_FX = 512;
/** `rf_bomb_shrapnel` radial shards fly 4 px/tick for 0.5 s (120 px). */
const BOMB_SHRAPNEL_SPEED_FX = 1_024;
const FULL_TURN_ANG = 1024;
const BOSS_HARDPOINT_SCORE = 2_500;
/** Rescue beacons drift down 0.25 px/tick while waiting for the partner. */
const BEACON_DRIFT_FX = 64;
const SHATTER_PULSE_TICKS = 12;
/** Phantom Experimental innate expanded graze sensor (+6 px). */
export const PHANTOM_GRAZE_RADIUS_BONUS_FX = 1_536;
/** Concussion Shockwave (`boon_ballistics_quickdraw_shockwave`) hazard & brief surge constants. */
const SWAP_SHOCKWAVE_TICKS = 8;
const QUICKDRAW_SHOCKWAVE_RADIUS_FX = 14_336; // 56 px
const QUICKDRAW_SURGE_TICKS = 120;
const GRAZE_MOMENTUM_STEP_BPS = 100;
const GRAZE_MOMENTUM_MAX_BPS = 15_000;
const GRAZE_SCORE = 25;
const ARMOR_BREAKER_BPS = 2_000;
const NAPALM_RADIUS_FX = 4_096;
const NAPALM_MERGE_R_FX = 2_048; // 8 px zone refresh merge
/** `evol_spread_buckshot`: close-range <= 72 px burst, steep outer falloff to 45% by 144 px; +3_000 Cap on airborne kills <= 144 px. */
const BUCKSHOT_NEAR_FX = 18_432; // 72 px
const BUCKSHOT_FAR_FX = 36_864; // 144 px
const BUCKSHOT_FAR_BPS = 4_500;
const BUCKSHOT_CLOSE_KILL_RADIUS_FX = 36_864; // 144 px
const BUCKSHOT_CLOSE_KILL_CAP_UNITS = 3_000; // +0.5% of GAUGE_FULL (600_000)
/** `evol_beam_arc`: boss-part arc hop ceiling <= 12%, cumulative base arc budget <= 12%/shot, <= 1 boss-part hop per shot. */
const ARC_BOSS_PART_MAX_BPS = 1_200;
const ARC_SHOT_MAX_TOTAL_BPS = 1_200;
const ARC_BOSS_HOP_SENTINEL = -2;
const ARC_HIT_UID_OFFSET = -1_000_000;
/** `mod_ord_napalm_barrage`: spaced ground-only zone layout offsets (Q24.8 Fx). */
const NAPALM_BARRAGE_OFFSETS_4: readonly (readonly [number, number])[] = [
  [-9_216, -6_144],
  [9_216, -6_144],
  [-9_216, 6_144],
  [9_216, 6_144],
];
const NAPALM_BARRAGE_OFFSETS_6: readonly (readonly [number, number])[] = [
  [-12_288, -6_144],
  [0, -6_144],
  [12_288, -6_144],
  [-12_288, 6_144],
  [0, 6_144],
  [12_288, 6_144],
];
const SHRAPNEL_MAX_AGE_TICKS = 30;
const SHRAPNEL_RADIUS_FX = 640;
const BACKDRAFT_SHRAPNEL_SPEED_FX = 2_048;
const BACKDRAFT_SHRAPNEL_MAX_AGE_TICKS = 24;
/** Shielded airborne ramming: light craft threshold, ram damage (2,500 SubHp), and push distances. */
const LIGHT_AIR_MAX_HP_SUB = 12_000;
const SHIELD_RAM_DAMAGE_SUB = 2_500;
const SHIELD_RAM_PUSH_FX = 6_144; // 24 px
const SHIELD_RAM_BOOST_PUSH_FX = 10_240; // 40 px
const BOSS_PUSH_CLEARANCE_FX = 1_024; // 4 px beyond core hitbox
const ENEMY_PUSH_TOP_MARGIN_FX = 4_096;
/** Deterministic 5-medal symmetrical arc offsets for `medal_cache` drops (Q24.8 Fx). */
const MEDAL_CACHE_ARC_OFFSETS: readonly (readonly [number, number])[] = [
  [-4_096, 512],
  [-2_048, -512],
  [0, -1_024],
  [2_048, -512],
  [4_096, 512],
];
/** Close-range-safe Threat Rank >= 2 revenge bullet safeguards. */
const REVENGE_MAX_PER_TICK = 4;
const REVENGE_MIN_PLAYER_DIST_FX = 12_288; // 48 px universal distance backstop
const REVENGE_BULLET_SPEED_FX = 384; // <= 410 (ENEMY_BULLET_SLOW_FX)
const REVENGE_BULLET_RADIUS_FX = 384;
const REVENGE_BULLET_DAMAGE_SUB = 100;
const REVENGE_BULLET_MAX_AGE_TICKS = 600;

/** Centralized sentinels in `beamGrazeCooldowns` for Beam Harmonic Resonance & v0.4 boss DPS caps (<= -200). */
const BEAM_RESONANCE_TARGET_ID = PILOT_SENTINEL_ID.BEAM_RESONANCE_TARGET;
const BEAM_RESONANCE_HITS_ID = PILOT_SENTINEL_ID.BEAM_RESONANCE_HITS;
const SWARM_BOSS_WINDOW_START_ID = PILOT_SENTINEL_ID.SWARM_BOSS_WINDOW_START;
const SWARM_BOSS_WINDOW_DMG_ID = PILOT_SENTINEL_ID.SWARM_BOSS_WINDOW_DMG;
const HADES_BOSS_WINDOW_START_ID = PILOT_SENTINEL_ID.HADES_BOSS_WINDOW_START;
const HADES_BOSS_WINDOW_DMG_ID = PILOT_SENTINEL_ID.HADES_BOSS_WINDOW_DMG;
const OVERDRIVE_KILL_EXPIRES_ID = PILOT_SENTINEL_ID.OVERDRIVE_KILL_EXPIRES;
/** Per-60t boss-part caps (9.5% Swarm <= 10%; 192% full Hades build <= 200% even across boundary ticks). */
const SWARM_BOSS_CAP_BPS_SAFE = 950;
const HADES_BOSS_CAP_BPS_SAFE = 19_200;
const SCORCHED_DETONATION_RADIUS_FX = 7_168; // 28 px
const THERMAL_PURGE_RADIUS_FX = 9_216; // 36 px
const TEMPEST_CHAIN_RADIUS_FX = 14_336; // 56 px
const GRAZE_SPARK_RADIUS_FX = 12_288; // 48 px
const GRAZE_SPARK_DAMAGE_SUB = 1_200;
const SEEKER_PROXIMITY_RADIUS_FX = 4_608; // 18 px
const SEEKER_BREACH_SPLASH_RADIUS_FX = 4_608; // 18 px (`ham1_seeker_breach` passive non-boss splash)
const FLAME_ARMOR_MELT_RADIUS_FX = 24_576; // 96 px (25% Close Armor-Melt on e.armorBps)
const FLAME_ARMOR_MELT_PEN_BPS = 2_500;
const WILDFIRE_SPREAD_RADIUS_FX = 11_264; // 44 px
const FLAMER_CROWN_NOVA_RADIUS_FX = 6_656; // 26 px
const FLAMER_SOLAR_CROWN_RADIUS_FX = 7_168; // 28 px
const DISMANTLE_PAYDAY_SALVAGE_BPS = 3_000; // +30% hardpoint Salvage
const SHATTER_BONUS_KEEP_BPS = 7_500; // -25% sortie bonus trim on Shield Shatter

type AoePulseKind = 'inferno_blast' | 'volt_blast' | 'breach_blast' | 'buckshot_blast';

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

function getCombatSentinel(p: PlayerState, id: number): number {
  for (const c of p.beamGrazeCooldowns) {
    if (c.beamId === id) return c.expiresTick;
  }
  return 0;
}

function setCombatSentinel(p: PlayerState, id: number, value: number): void {
  for (const c of p.beamGrazeCooldowns) {
    if (c.beamId === id) {
      c.expiresTick = value;
      return;
    }
  }
  p.beamGrazeCooldowns.push({ beamId: id, expiresTick: value });
}

/** Emits a clearing Concussion Shockwave hazard (`swap_shockwave`) + brief surge for `boon_ballistics_quickdraw_shockwave`. */
function emitConcussionShockwave(world: WorldState, p: PlayerState, damageSub: number): void {
  const index = allocHazard(world);
  if (index !== -1) {
    const h = world.pools.hazards[index];
    if (h !== undefined) {
      h.kind = 'swap_shockwave';
      h.pilot = p.pilot;
      h.x = p.x;
      h.y = p.y;
      h.radiusFx = QUICKDRAW_SHOCKWAVE_RADIUS_FX;
      h.damageSub = damageSub;
      h.remainingTicks = SWAP_SHOCKWAVE_TICKS;
      h.maxTicks = SWAP_SHOCKWAVE_TICKS;
    }
  }
  for (const b of world.pools.enemyBullets) {
    if (!b.active || b.isBeam) continue;
    if (fxWithinRadius(b.x, b.y, p.x, p.y, QUICKDRAW_SHOCKWAVE_RADIUS_FX)) b.active = false;
  }
  setCombatSentinel(p, PILOT_SENTINEL_ID.QUICKDRAW_SURGE, world.tick + QUICKDRAW_SURGE_TICKS);
}

/** Increments pilot kill counter and refreshes the rolling kill window for Inferno `boon_inferno_blazing_overdrive`. */
function recordPilotKill(world: WorldState, p: PlayerState): void {
  p.stats.kills += 1;
  setCombatSentinel(p, OVERDRIVE_KILL_EXPIRES_ID, world.tick + BLAZING_OVERDRIVE_KILL_WINDOW_TICKS);
}

function bossCoreArmorMultBps(world: WorldState, registry: ContentRegistry): number {
  const bossId = world.boss.bossId;
  return bossId === null ? BOSS_CORE_ARMOR_MULT_BPS : (registry.bosses[bossId]?.coreArmorMultBps ?? BOSS_CORE_ARMOR_MULT_BPS);
}

/** True when core slot `e` was guarded by at least one spawned hardpoint in its `armorGroup` at tick start. */
function isCoreArmoredAtTickStart(world: WorldState, e: EnemySlot): boolean {
  if (!isBossCoreUid(world.boss, e.uid)) return false;
  return e.coreArmoredAtTickStart;
}

/** Computes effective armor after `rf_armor_breaker`, `boon_ballistics_armor_breaker`, `duo_vanguard_breaker` & shot `armorPenBps`. Never bypasses `coreArmorMultBps`! */
function effectiveEnemyArmorBps(e: EnemySlot, shooter: PlayerState | undefined, shotArmorPenBps = 0): number {
  if (e.armorBps <= 0) return 0;
  let armor = e.armorBps;
  if (shooter !== undefined && shooter.retrofits.includes('rf_armor_breaker')) {
    armor = maxInt(0, armor - ARMOR_BREAKER_BPS);
  }
  let shredBps = shotArmorPenBps;
  if (shooter !== undefined) {
    shredBps += getActiveBoonValue(shooter.boons, 'boon_ballistics_armor_breaker');
    if (shooter.shieldCharges > 0 && hasActiveBoon(shooter.boons, 'duo_vanguard_breaker')) {
      shredBps += 2_500;
    }
  }
  if (shredBps > 0) {
    armor = scaleBps(armor, maxInt(0, BPS_ONE - minInt(BPS_ONE, shredBps)));
  }
  return armor;
}

/** Per-world transient map of dead enemy uid -> killing weapon tier (consumed & cleared in `settleKills`). */
const pendingKillWeaponLevels = new WeakMap<WorldState, Map<number, number>>();

function setPendingKillWeaponLevel(world: WorldState, uid: number, weaponLevel: number): void {
  let map = pendingKillWeaponLevels.get(world);
  if (weaponLevel <= 0) {
    map?.delete(uid);
    return;
  }
  if (map === undefined) {
    map = new Map<number, number>();
    pendingKillWeaponLevels.set(world, map);
  }
  map.set(uid, weaponLevel);
}

function takePendingKillWeaponLevel(world: WorldState, uid: number): number {
  const map = pendingKillWeaponLevels.get(world);
  if (map === undefined) return 0;
  const level = map.get(uid) ?? 0;
  if (level !== 0) map.delete(uid);
  return level;
}

/** Emits a non-boss AoE pulse + crisp `aoe_pulse` VFX event ONLY when >= 1 non-boss target is hit. */
function applyNonBossAoePulse(
  world: WorldState,
  shooter: PlayerState,
  cx: number,
  cy: number,
  radiusFx: number,
  damageSub: number,
  source: HitSource,
  registry: ContentRegistry,
  excludeUid = -1,
  pulseKind: AoePulseKind = 'inferno_blast',
  weaponLevel = 0,
  excludeUids?: readonly number[],
): boolean {
  let hitCount = 0;
  for (const e of world.pools.enemies) {
    if (
      !e.active ||
      e.hpSub <= 0 ||
      e.uid === excludeUid ||
      (excludeUids !== undefined && excludeUids.includes(e.uid)) ||
      e.bossPartId !== null ||
      !e.shutterOpen
    ) {
      continue;
    }
    if (!fxWithinRadius(cx, cy, e.x, e.y, radiusFx + e.radiusFx)) continue;
    const res = secondaryDamage(world, e, damageSub, source, registry, shooter, weaponLevel);
    if (!res.applied) continue;
    hitCount += 1;
    if (e.hpSub <= 0) recordPilotKill(world, shooter);
    const hit = pushEvent(world.events, 'enemy_hit', world.tick, shooter.pilot);
    if (hit !== null) {
      hit.armored = res.armored;
      hit.xFx = e.x;
      hit.yFx = e.y;
      hit.chain = weaponLevel;
      hit.value = e.uid;
    }
  }
  if (hitCount > 0) {
    const pulseEv = pushEvent(world.events, 'aoe_pulse', world.tick, shooter.pilot);
    if (pulseEv !== null) {
      pulseEv.xFx = cx;
      pulseEv.yFx = cy;
      pulseEv.value = divTrunc(radiusFx, FX_SCALE);
      pulseEv.kind = pulseKind;
    }
  }
  return hitCount > 0;
}

/** Base weapon emitted SubHp/s at `weaponLevel`, used to hard-cap v0.4 Swarm Boon (<= 10%) & full Hades build (<= 2.0x) boss-part damage. */
function baseWeaponDpsSub(weaponDef: WeaponDef, level: WeaponLevel): number {
  const tier = getWeaponTier(weaponDef, level);
  let perVolley = 0;
  for (const em of tier.emitters) perVolley += em.damageSub * em.count;
  return divTrunc(perVolley * TICK_HZ, maxInt(1, tier.cooldownTicks));
}

/** Deterministic 60-tick sliding-bucket cap in `beamGrazeCooldowns` (zero STATE_SCHEMA changes). */
function clampPerSecondBossBucket(
  world: WorldState,
  shooter: PlayerState,
  startId: number,
  dmgId: number,
  budgetSubPerSec: number,
  proposedDmg: number,
): number {
  if (proposedDmg <= 0) return 0;
  let startTick = getCombatSentinel(shooter, startId);
  let used = getCombatSentinel(shooter, dmgId);
  if (startTick <= 0 || world.tick - startTick >= TICK_HZ) {
    startTick = world.tick + 1; // +1 so tick 0 is distinct from unset sentinel 0
    used = 0;
    setCombatSentinel(shooter, startId, startTick);
  }
  const remaining = maxInt(0, budgetSubPerSec - used);
  const clamped = minInt(proposedDmg, remaining);
  setCombatSentinel(shooter, dmgId, used + clamped);
  return clamped;
}

/* ------------------------------------------------------------------ */
/* Step 6 — Bombs & deathbombs                                         */
/* ------------------------------------------------------------------ */

/** Armored ricochet cue for a 0-damage bomb (`armored: true`, no weapon tint); false only when the event ring is exhausted. */
function emitArmoredClink(world: WorldState, pilot: 0 | 1, x: number, y: number, uid: number): boolean {
  const clink = pushEvent(world.events, 'enemy_hit', world.tick, pilot);
  if (clink === null) return false;
  clink.armored = true;
  clink.xFx = x;
  clink.yFx = y;
  clink.value = uid;
  return true;
}

/**
 * Inline smart-bomb detonation. All damage resolves here, so the blast hazard is
 * purely cosmetic and an exhausted hazard pool can never weaken a bomb. `holdTicks`
 * projects the blast centre forward (0 for an instant deathbomb).
 */
function detonateSmartBomb(world: WorldState, p: PlayerState, registry: ContentRegistry, holdTicks: number): void {
  // Smart Bomb immediately clears S5 Cryo chill.
  p.chillTicks = 0;
  p.chillCdAccumBps = 0;

  const blastY = maxInt(PLAYER_MIN_Y_FX, p.y - holdTicks * BOMB_HOLD_PROJECTION_FX);
  const boonEmpPerBullet = getActiveBoonValue(p.boons, 'boon_ballistics_salvage_emp');
  const boonNapalmCount = getActiveBoonValue(p.boons, 'boon_inferno_napalm_barrage');
  const boonShrapnelCount = getActiveBoonValue(p.boons, 'boon_ballistics_bomb_shrapnel');
  const salvageEmp =
    boonEmpPerBullet > 0 ||
    p.loadout.ordnanceKind === 'salvage_emp' ||
    (p.loadout.ordnanceKind === 'none' && (p.loadout.flags & LOADOUT_FLAG.SALVAGE_EMP) !== 0);
  const ev = pushEvent(world.events, 'bomb_detonated', world.tick, p.pilot);
  if (ev !== null) {
    ev.kind = salvageEmp
      ? 'salvage_emp'
      : boonNapalmCount > 0 || p.loadout.ordnanceKind === 'napalm_barrage'
        ? 'napalm_barrage'
        : 'standard';
    ev.xFx = p.x;
    ev.yFx = blastY;
  }
  const blastIndex = allocHazard(world);
  if (blastIndex !== -1) {
    const h = at(world.pools.hazards, blastIndex);
    h.kind = 'bomb_blast';
    h.pilot = p.pilot;
    h.x = p.x;
    h.y = blastY;
    h.radiusFx = BOMB_BLAST_RADIUS_FX;
    h.damageSub = 0;
    h.remainingTicks = BOMB_BLAST_TICKS;
    h.maxTicks = BOMB_BLAST_TICKS;
  }

  // Erase every bullet and destructible ordnance round (never touches the medal chain; 0 Capacitor during bomb i-frames).
  const empCap = minInt(p.loadout.empBulletCap, BOMB_EMP_MAX_BULLETS);
  const empOverclock = p.retrofits.includes('rf_emp_overclock')
    ? registry.retrofits.rf_emp_overclock.behavior
    : undefined;
  const extraPerBullet = empOverclock?.kind === 'emp_overclock' ? empOverclock.extraSalvagePerBullet : 0;
  const empPerBullet =
    boonEmpPerBullet > 0
      ? boonEmpPerBullet + extraPerBullet
      : (p.loadout.empSalvagePerBullet > 0 ? p.loadout.empSalvagePerBullet : 1) + extraPerBullet;
  const empOrdSalvage = boonEmpPerBullet > 0 ? boonEmpPerBullet : p.loadout.empOrdnanceSalvage;
  let empConverted = 0;
  for (const b of world.pools.enemyBullets) {
    if (!b.active) continue;
    if (b.isBeam) {
      const cancelEv = pushEvent(world.events, 'beam_cancelled', world.tick, p.pilot);
      if (cancelEv !== null) {
        cancelEv.xFx = b.x;
        cancelEv.yFx = b.y;
        cancelEv.value = b.uid;
      }
    } else if (salvageEmp && empConverted < empCap) {
      if (b.ordnanceKind === 'none') {
        addSalvage(world, empPerBullet);
        empConverted += 1;
      } else if (empOrdSalvage > 0) {
        addSalvage(world, empOrdSalvage);
        empConverted += 1;
      }
    }
    b.active = false;
  }

  // `mod_ord_napalm_barrage` or `boon_inferno_napalm_barrage`: deploy 4..6 spaced ground-only napalm zones (0 boss-part damage).
  if (p.loadout.ordnanceKind === 'napalm_barrage' || boonNapalmCount > 0) {
    deployNapalmBarrage(world, p, blastY, registry, boonNapalmCount);
  }

  // `boon_inferno_thermal_purge`: Smart Bomb emits a 36 px flare pulse against non-boss foes.
  const purgeFlareDmg = getActiveBoonValue(p.boons, 'boon_inferno_thermal_purge');
  if (purgeFlareDmg > 0) {
    applyNonBossAoePulse(world, p, p.x, p.y, THERMAL_PURGE_RADIUS_FX, purgeFlareDmg, 'splash', registry, -1, 'inferno_blast');
  }

  // Boss bomb anti-cheese: inside the 240t window after the last bomb damaged a boss part, later
  // bombs keep the full bullet wipe & i-frames (and still hit non-boss adds) but deal 0 boss damage.
  const boss = world.boss;
  const bombCooldownActive =
    boss.active && world.tick - boss.lastBombDamageTick < BOSS_BOMB_DAMAGE_COOLDOWN_TICKS;

  // `duo_barrage_protocol`: Smart Bomb fires a triple Swarm homing salvo. Inside the boss bomb-damage
  // cooldown the salvo may only seek & damage non-boss adds (0 boss damage, exactly like the parent bomb).
  if (hasActiveBoon(p.boons, 'duo_barrage_protocol')) {
    spawnBarrageProtocolSalvo(world, p, !bombCooldownActive);
  }

  // `boon_ballistics_quickdraw_shockwave` (Concussion Shockwave): Smart Bomb emits a clearing shockwave (6 s shared ICD).
  const quickdrawDmg = getActiveBoonValue(p.boons, 'boon_ballistics_quickdraw_shockwave');
  if (quickdrawDmg > 0 && p.swapRetrofitCooldownTicks === 0) {
    p.swapRetrofitCooldownTicks = SWAP_RETROFIT_ICD_TICKS;
    emitConcussionShockwave(world, p, quickdrawDmg);
  }

  // Regular enemies take a flat hit; ALL boss parts share ONE capped damage budget honoring both
  // `loadout.bombBossDamageCapSub` and `bossDef.bombDamageCapSub` plus per-group `coreArmorMultBps`.
  const bossDef = boss.bossId === null ? undefined : registry.bosses[boss.bossId];
  const shrapnel = p.retrofits.includes('rf_bomb_shrapnel') ? registry.retrofits.rf_bomb_shrapnel.effect : null;
  const loadoutCapBps = divTrunc(p.loadout.bombBossDamageCapSub * BPS_ONE, BOMB_BOSS_DAMAGE_CAP_SUB);
  const bossCapSub =
    bossDef !== undefined
      ? scaleBps(bossDef.bombDamageCapSub, loadoutCapBps)
      : p.loadout.bombBossDamageCapSub;
  let bossBudget = bossCapSub;
  if (bombCooldownActive) bossBudget = 0;
  let bossDamageDealt = 0;
  const coreArmorMult = bossCoreArmorMultBps(world, registry);
  const enemies = world.pools.enemies;
  const isCore = (e: EnemySlot): boolean => e.bossPartId !== null && isBossCoreUid(boss, e.uid);
  const isHardpoint = (e: EnemySlot): boolean => e.bossPartId !== null && !isBossCoreUid(boss, e.uid);

  // Pass 1 — hardpoints. Reserved slots are allocated in `bossDef.parts` declaration
  // order, so this spends the shared budget in canonical deterministic turret order.
  // Closed non-core blast shutters (e.g. S3 Rail-Fortress) are invulnerable to bombs too.
  for (let i = 0; i < BOSS_RESERVED_SLOTS && bossBudget > 0; i++) {
    const e = at(enemies, i);
    if (!e.active || e.hpSub <= 0 || !isHardpoint(e) || !e.shutterOpen) continue;
    const spent = minInt(bossBudget, e.hpSub);
    e.hpSub -= spent;
    e.lastHitSource = 'bomb';
    bossBudget -= spent;
    bossDamageDealt += spent;
    if (e.hpSub <= 0) {
      recordPilotKill(world, p);
      setPendingKillWeaponLevel(world, e.uid, 0);
    }
  }
  // Pass 2 — remaining shared budget hits surviving cores, each obeying its own `armorGroup`
  // tick-start snapshot (`coreArmorMultBps` while any hardpoint in its group stood at tick start).
  for (let i = 0; i < BOSS_RESERVED_SLOTS && bossBudget > 0; i++) {
    const e = at(enemies, i);
    if (!e.active || e.hpSub <= 0 || !isCore(e)) continue;
    const armored = isCoreArmoredAtTickStart(world, e);
    const maxDealt = armored ? scaleBps(bossBudget, coreArmorMult) : bossBudget;
    const dealt = minInt(maxDealt, e.hpSub);
    e.hpSub -= dealt;
    e.lastHitSource = 'bomb';
    bossDamageDealt += dealt;
    if (e.hpSub <= 0) setPendingKillWeaponLevel(world, e.uid, 0);
    if (e.hpSub > 0) {
      bossBudget = 0;
    } else if (!armored) {
      bossBudget -= dealt;
    } else if (coreArmorMult > 0) {
      const budgetUsed = divTrunc(dealt * BPS_ONE + coreArmorMult - 1, coreArmorMult);
      bossBudget = maxInt(0, bossBudget - budgetUsed);
    } else {
      bossBudget = 0;
    }
  }
  // Cooldown clink: the blast rings off the armored core(s) so the 0-damage bomb still reads crisply.
  // Staged bosses whose core only activates in a later phase (e.g. S6 Otakebi Phases 0-1) have no core
  // slot yet: clink once on the first active boss part instead, or on the hull when every part is down.
  if (bombCooldownActive) {
    let clinked = false;
    for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
      const e = at(enemies, i);
      if (!e.active || e.hpSub <= 0 || !isCore(e)) continue;
      clinked = emitArmoredClink(world, p.pilot, e.x, e.y, e.uid) || clinked;
    }
    if (!clinked) {
      let clinkX = boss.x;
      let clinkY = boss.y;
      let clinkUid = boss.coreUid;
      for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
        const e = at(enemies, i);
        if (!e.active || e.hpSub <= 0 || e.bossPartId === null) continue;
        clinkX = e.x;
        clinkY = e.y;
        clinkUid = e.uid;
        break;
      }
      emitArmoredClink(world, p.pilot, clinkX, clinkY, clinkUid);
    }
  }
  if (bossDamageDealt > 0) boss.lastBombDamageTick = world.tick;
  // Pass 3 — every other vulnerable enemy takes a flat hit (closed shutter bunkers are invulnerable).
  for (let i = BOSS_RESERVED_SLOTS; i < enemies.length; i++) {
    const e = at(enemies, i);
    if (!e.active || e.hpSub <= 0 || !e.shutterOpen) continue;
    e.hpSub -= BOMB_ENEMY_DAMAGE_SUB;
    e.lastHitSource = 'bomb';
    if (e.hpSub <= 0) {
      recordPilotKill(world, p);
      setPendingKillWeaponLevel(world, e.uid, 0);
    }
  }

  // `rf_bomb_shrapnel` or `boon_ballistics_bomb_shrapnel`: radial shards that only damage non-boss enemies.
  if (shrapnel !== null && shrapnel.kind === 'bomb_shrapnel') {
    spawnBombShrapnel(world, p, blastY, shrapnel);
  } else if (boonShrapnelCount > 0) {
    spawnBombShrapnel(world, p, blastY, { kind: 'bomb_shrapnel', count: boonShrapnelCount, damageBps: 2_500 });
  }
}

function shieldCoreBehavior(p: PlayerState, registry: ContentRegistry): ModuleBehaviorDef | undefined {
  const equipped = p.loadout.shieldCore;
  if (equipped === null) return undefined;
  const def: ModuleDef | undefined = registry.modules[equipped.moduleId];
  if (def === undefined) return undefined;
  return def.tiers[equipped.tier === 'standard' ? 0 : equipped.tier === 'military' ? 1 : 2].behavior;
}

function napalmLingerExtraTicks(p: PlayerState, registry: ContentRegistry, baseDurationTicks = 180): number {
  let extra = 0;
  if (p.retrofits.includes('rf_napalm_linger')) {
    const beh = registry.retrofits.rf_napalm_linger.behavior;
    extra += beh?.kind === 'napalm_linger' ? beh.extraDurationTicks : 60;
  }
  if (hasActiveHammer(p.hammers, 'wpn_flame', 'ham2_flame_napalm_linger')) {
    extra += divTrunc(baseDurationTicks, 2);
  }
  return extra;
}

function deployNapalmBarrage(
  world: WorldState,
  p: PlayerState,
  blastY: number,
  registry: ContentRegistry,
  boonZoneCount = 0,
): void {
  const equipped = p.loadout.ordnance;
  const def = equipped !== null ? registry.modules[equipped.moduleId] : undefined;
  const tierDef = def?.tiers[equipped?.tier === 'standard' ? 0 : equipped?.tier === 'military' ? 1 : 2];
  const beh = tierDef?.behavior;
  const zoneCount = boonZoneCount > 0 ? boonZoneCount : beh?.kind === 'napalm_barrage' ? beh.zoneCount : 4;
  let radiusFx = beh?.kind === 'napalm_barrage' ? beh.radiusFx : 6_144;
  if (hasActiveHammer(p.hammers, 'wpn_flame', 'ham2_flame_napalm_linger')) {
    radiusFx = scaleBps(radiusFx, 15_000);
  }
  const dpsSub = beh?.kind === 'napalm_barrage' ? beh.dpsSub : 4_000;
  const baseDur = beh?.kind === 'napalm_barrage' ? beh.durationTicks : 180;
  const durationTicks = baseDur + napalmLingerExtraTicks(p, registry, baseDur);
  const offsets = zoneCount >= 6 ? NAPALM_BARRAGE_OFFSETS_6 : NAPALM_BARRAGE_OFFSETS_4;
  const limit = minInt(zoneCount, offsets.length);
  for (let i = 0; i < limit; i++) {
    const [dx, dy] = offsets[i]!;
    const zx = clampInt(p.x + dx, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX);
    const zy = clampInt(blastY + dy, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX);
    const idx = allocHazard(world);
    if (idx === -1) break;
    const h = at(world.pools.hazards, idx);
    h.kind = 'napalm';
    h.pilot = p.pilot;
    h.x = zx;
    h.y = zy;
    h.radiusFx = radiusFx;
    h.damageSub = dpsSub;
    h.remainingTicks = durationTicks;
    h.maxTicks = durationTicks;
  }
}

function spawnBombShrapnel(
  world: WorldState,
  p: PlayerState,
  blastY: number,
  effect: Extract<RetrofitEffectDef, { kind: 'bomb_shrapnel' }>,
): void {
  const step = effect.count > 0 ? divTrunc(FULL_TURN_ANG, effect.count) : 0;
  for (let i = 0; i < effect.count; i++) {
    const index = allocPlayerShot(world);
    if (index === -1) return;
    const shard = at(world.pools.playerShots, index);
    const angle = step * i;
    shard.pilot = p.pilot;
    shard.weaponLevel = p.weaponLevel;
    shard.x = p.x;
    shard.y = blastY;
    shard.prevX = p.x;
    shard.prevY = blastY;
    shard.originX = p.x;
    shard.originY = blastY;
    shard.vx = fxMul(fxCos(angle), BOMB_SHRAPNEL_SPEED_FX);
    shard.vy = fxMul(fxSin(angle), BOMB_SHRAPNEL_SPEED_FX);
    shard.radiusFx = SHRAPNEL_RADIUS_FX;
    shard.damageSub = scaleBps(BOMB_ENEMY_DAMAGE_SUB, effect.damageBps);
    shard.maxAgeTicks = SHRAPNEL_MAX_AGE_TICKS;
    shard.rangeFx = BOMB_SHRAPNEL_SPEED_FX * SHRAPNEL_MAX_AGE_TICKS;
    shard.isShrapnel = true;
    shard.isBombShrapnel = true;
  }
}

export function stepBombsAndDeathbombs(
  world: WorldState,
  pressed: readonly [number, number],
  held: readonly [number, number],
  registry: ContentRegistry,
): void {
  const inBossVictoryGrace =
    world.timeline.sectorClearInvuln &&
    !world.boss.timedOut &&
    (world.boss.defeated || world.boss.bossId === null);

  for (const p of world.players) {
    if (!p.active) continue;

    if (p.status === 'PendingDeathbomb') {
      // Deathbomb save: no hold projection, the bomb fires immediately.
      if ((pressed[p.pilot] & INPUT_BIT.BOMB) !== 0 && p.bombs > 0) {
        p.bombs -= 1;
        p.status = 'Alive';
        p.deathbombWindowTicks = 0;
        p.iFrames = maxInt(p.iFrames, BOMB_POST_BLAST_IFRAMES_TICKS);
        p.stats.bombsUsed += 1;
        p.stats.deathbombs += 1;
        const save = pushEvent(world.events, 'deathbomb_save', world.tick, p.pilot);
        if (save !== null) {
          save.xFx = p.x;
          save.yFx = p.y;
        }
        detonateSmartBomb(world, p, registry, 0);
      }
      continue;
    }

    if (p.status !== 'Alive') continue;
    // Victory Dance Sim Contract: lock out new bomb launches during boss victory grace.
    if (!inBossVictoryGrace && (pressed[p.pilot] & INPUT_BIT.BOMB) !== 0 && !p.bombHolding && p.bombs > 0) {
      p.bombs -= 1;
      p.bombHolding = true;
      p.bombHoldTicks = 0;
      p.stats.bombsUsed += 1;
      p.iFrames = maxInt(p.iFrames, BOMB_LAUNCH_IFRAMES_TICKS);
      pushEvent(world.events, 'bomb_launched', world.tick, p.pilot);
    }
    if (!p.bombHolding) continue;

    p.bombHoldTicks += 1;
    p.iFrames = maxInt(p.iFrames, BOMB_HOLD_IFRAMES_TICKS);
    if ((held[p.pilot] & INPUT_BIT.BOMB) === 0 || p.bombHoldTicks >= BOMB_MAX_HOLD_TICKS) {
      p.bombHolding = false;
      p.iFrames = maxInt(p.iFrames, BOMB_POST_BLAST_IFRAMES_TICKS);
      detonateSmartBomb(world, p, registry, p.bombHoldTicks);
      p.bombHoldTicks = 0;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Step 7 — Collisions, shatters & rescue beacons                      */
/* ------------------------------------------------------------------ */

function emitAt(world: WorldState, type: 'shield_shatter' | 'player_death' | 'player_respawn' | 'rescue_beacon_spawned', p: PlayerState): void {
  const e = pushEvent(world.events, type, world.tick, p.pilot);
  if (e === null) return;
  e.xFx = p.x;
  e.yFx = p.y;
}

function rescueBeaconDurationTicks(world: WorldState, registry: ContentRegistry): number {
  for (const pl of world.players) {
    if (pl.active && pl.retrofits.includes('rf_coop_tether')) {
      const beh = registry.retrofits.rf_coop_tether.behavior;
      if (beh?.kind === 'coop_tether') return beh.beaconTicks;
    }
  }
  return RESCUE_BEACON_FULL_TICKS;
}

/** Emits a 48 px zero-credit safety bullet-clear shockwave on hull death / respawn. */
function emitDeathClearShockwave(world: WorldState, p: PlayerState): void {
  for (const b of world.pools.enemyBullets) {
    if (!b.active || b.isBeam) continue;
    if (fxWithinRadius(b.x, b.y, p.x, p.y, DEATH_CLEAR_RADIUS_FX)) b.active = false;
  }
  const idx = allocHazard(world);
  if (idx !== -1) {
    const h = at(world.pools.hazards, idx);
    h.kind = 'shatter_pulse';
    h.pilot = p.pilot;
    h.x = p.x;
    h.y = p.y;
    h.radiusFx = DEATH_CLEAR_RADIUS_FX;
    h.damageSub = 0;
    h.remainingTicks = SHATTER_PULSE_TICKS;
    h.maxTicks = SHATTER_PULSE_TICKS;
  }
}

function finalizeUnshieldedDeath(world: WorldState, p: PlayerState, registry: ContentRegistry): void {
  p.lives = maxInt(0, p.lives - 1);
  p.stats.deaths += 1;
  p.shieldCharges = 0;
  p.bombHolding = false;
  p.bombHoldTicks = 0;
  p.deathbombWindowTicks = 0;
  p.chillTicks = 0;
  p.chillCdAccumBps = 0;
  // v0.4 Zero Hit/Death Power Loss: weaponLevel, pProgress, Hammers, Boons, bombs & capacitor stay 100% intact.
  world.timeline.sectorNoHitValid = false;
  world.economy.medalChainBps = 0;
  world.economy.grazeMomentumBps = 0;
  world.economy.shatterDebtBps = 0;
  emitAt(world, 'player_death', p);

  if (p.lives <= 0) {
    p.status = world.mode === 'coop' ? 'SittingOut' : 'Eliminated';
    if (world.mode === 'coop') {
      rescaleCoopBossForSoloSurvivor(world, registry);
    }
    return;
  }

  if (world.mode === 'solo') {
    // Legacy Prototype Power Retention still drops its optional recovery shard once per Act if equipped.
    if (
      (p.loadout.flags & LOADOUT_FLAG.POWER_RETENTION) !== 0 &&
      !p.powerRetentionUsedThisAct &&
      p.loadout.powerRetentionDropsShard
    ) {
      p.powerRetentionUsedThisAct = true;
      spawnPickup(world, 'power', p.x, p.y, 0);
    }
    p.status = 'Alive';
    p.iFrames = RESPAWN_IFRAMES_TICKS;
    emitDeathClearShockwave(world, p);
    emitAt(world, 'player_respawn', p);
    return;
  }

  // Co-op: spawn Rescue Beacon preserving 100% of weaponLevel and pProgress on redeploy.
  const beacon = p.beacon;
  p.status = 'DownedBeacon';
  beacon.active = true;
  beacon.x = p.x;
  beacon.y = p.y;
  beacon.remainingTicks = rescueBeaconDurationTicks(world, registry);
  beacon.touchedByPartner = false;
  beacon.preDeathLevel = p.weaponLevel;
  beacon.preDeathPProgress = p.pProgress;
  beacon.interveningPIcons = 0;
  beacon.interveningPaidPIcons = 0;
  emitAt(world, 'rescue_beacon_spawned', p);
}

function absorbShatter(world: WorldState, p: PlayerState, registry: ContentRegistry): void {
  const wasMax = p.shieldCharges >= p.loadout.maxShieldCharges;
  p.shieldCharges -= 1;
  p.stats.shatters += 1;
  p.chillTicks = 0;
  p.chillCdAccumBps = 0;
  const minRechargeTicks = mirrorMinChargeRechargeTicks(p.loadout, world.rules.mirrorDisabled === true);
  if (wasMax && p.chargeMintCooldownTicks === 0) p.chargeMintCooldownTicks = minRechargeTicks;
  p.iFrames =
    world.tick - p.lastShatterTick < SHATTER_CHAIN_WINDOW_TICKS ? SHATTER_IFRAMES_CHAIN_TICKS : SHATTER_IFRAMES_BASE_TICKS;
  p.shatterWindowTicks = [p.shatterWindowTicks[1], world.tick];
  p.lastShatterTick = world.tick;

  const boonReinforcedLockout = getActiveBoonValue(p.boons, 'boon_aegis_reinforced_cell');
  let lockout = p.loadout.shatterLockoutTicks > 0 ? p.loadout.shatterLockoutTicks : CAPACITOR_LOCKOUT_TICKS;
  if (boonReinforcedLockout > 0) {
    lockout = minInt(lockout, maxInt(REINFORCED_CELL_LOCKOUT_FLOOR_TICKS, boonReinforcedLockout));
  }
  p.capacitorLockoutTicks = maxInt(REINFORCED_CELL_LOCKOUT_FLOOR_TICKS, lockout);

  const clearsOrdnance = p.loadout.shatterClearsOrdnance || boonReinforcedLockout > 0;
  const hasTempest = hasActiveBoon(p.boons, 'duo_tempest_capacitor');

  // Immediate zero-credit shatter pulse, before graze or any later pass this tick.
  for (const b of world.pools.enemyBullets) {
    if (!b.active || b.isBeam) continue;
    if (b.ordnanceKind !== 'none') {
      if (hasTempest && fxWithinRadius(b.x, b.y, p.x, p.y, TEMPEST_CHAIN_RADIUS_FX)) {
        b.active = false;
      } else if (clearsOrdnance && fxWithinRadius(b.x, b.y, p.x, p.y, SHATTER_PULSE_R_FX)) {
        b.active = false;
      }
      continue;
    }
    if (fxWithinRadius(b.x, b.y, p.x, p.y, SHATTER_PULSE_R_FX)) b.active = false;
  }

  // Volt x Aegis Tempest Capacitor Duo: unleash ordnance-clearing Volt chain & queue +25% Capacitor post-lockout.
  if (hasTempest) {
    p.pendingTempestRefill = true;
    applyNonBossAoePulse(world, p, p.x, p.y, TEMPEST_CHAIN_RADIUS_FX, 2_500, 'arc', registry, -1, 'volt_blast');
  }

  const pulseIndex = allocHazard(world);
  if (pulseIndex !== -1) {
    const h = at(world.pools.hazards, pulseIndex);
    h.kind = 'shatter_pulse';
    h.pilot = p.pilot;
    h.x = p.x;
    h.y = p.y;
    h.radiusFx = SHATTER_PULSE_R_FX;
    h.damageSub = 0;
    h.remainingTicks = SHATTER_PULSE_TICKS;
    h.maxTicks = SHATTER_PULSE_TICKS;
  }

  world.timeline.sectorNoHitValid = false;
  // v0.4: Shield Shatter trims the sortie bonus by -25% (keeping 75% of bonus above x1.00) with 0 power loss.
  const curMult = computeSortieMultiplierBps(world);
  const curBonus = maxInt(0, curMult - BPS_ONE);
  const needed = scaleBps(curBonus, SHATTER_BONUS_KEEP_BPS);
  if (world.economy.medalChainBps >= needed) {
    world.economy.grazeMomentumBps = 0;
    world.economy.shatterDebtBps = world.economy.medalChainBps - needed;
  } else {
    world.economy.shatterDebtBps = 0;
    world.economy.grazeMomentumBps = needed - world.economy.medalChainBps;
  }
  emitAt(world, 'shield_shatter', p);
}

type CoreHitOutcome = 'shatter' | 'deathbomb' | 'death';

function resolveCoreHit(world: WorldState, p: PlayerState, registry: ContentRegistry): CoreHitOutcome {
  // 2-Shatter Breaker: a third shatter inside 10 s cannot be absorbed.
  const recentA = world.tick - p.shatterWindowTicks[0] < SHATTER_BREAKER_WINDOW_TICKS ? 1 : 0;
  const recentB = world.tick - p.shatterWindowTicks[1] < SHATTER_BREAKER_WINDOW_TICKS ? 1 : 0;
  if (p.shieldCharges > 0 && recentA + recentB < 2) {
    absorbShatter(world, p, registry);
    return 'shatter';
  }
  if (p.bombs > 0) {
    // Frozen: Step 6 of T+1..T+3 still accepts the deathbomb.
    p.status = 'PendingDeathbomb';
    p.deathbombWindowTicks = DEATHBOMB_WINDOW_TICKS;
    return 'deathbomb';
  }
  finalizeUnshieldedDeath(world, p, registry);
  return 'death';
}

function stepRescueBeacons(world: WorldState): void {
  for (const p of world.players) {
    if (!p.active || p.status !== 'DownedBeacon') continue;
    const beacon = p.beacon;
    beacon.y = clampInt(beacon.y + BEACON_DRIFT_FX, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX);

    const other = at(world.players, p.pilot === 0 ? 1 : 0);
    if (
      other.active &&
      other.status === 'Alive' &&
      !beacon.touchedByPartner &&
      fxWithinRadius(other.x, other.y, beacon.x, beacon.y, RESCUE_BEACON_TOUCH_R_FX)
    ) {
      beacon.touchedByPartner = true;
      beacon.remainingTicks = minInt(beacon.remainingTicks, RESCUE_BEACON_FAST_TICKS);
      const e = pushEvent(world.events, 'rescue_beacon_touched', world.tick, p.pilot);
      if (e !== null) {
        e.xFx = beacon.x;
        e.yFx = beacon.y;
      }
    }

    beacon.remainingTicks -= 1;
    if (beacon.remainingTicks > 0) continue;

    // Redeploy in place: no free shield, bombs untouched, 0 power loss, 48 px safety bullet-clear shockwave.
    p.x = beacon.x;
    p.y = beacon.y;
    p.prevX = p.x;
    p.prevY = p.y;
    p.status = 'Alive';
    beacon.active = false;
    p.iFrames = RESPAWN_IFRAMES_TICKS;
    p.shieldCharges = 0;
    p.chillTicks = 0;
    p.chillCdAccumBps = 0;
    emitDeathClearShockwave(world, p);
    const maxLevel = world.rules.maxWeaponLevel;
    const preDeathLevel = minInt(maxLevel, beacon.preDeathLevel) as WeaponLevel;
    p.weaponLevel = preDeathLevel;
    p.pProgress = p.weaponLevel >= maxLevel ? 0 : beacon.preDeathPProgress;
    if (
      !beacon.touchedByPartner &&
      (p.loadout.flags & LOADOUT_FLAG.POWER_RETENTION) !== 0 &&
      !p.powerRetentionUsedThisAct &&
      p.loadout.powerRetentionDropsShard
    ) {
      p.powerRetentionUsedThisAct = true;
      spawnPickup(world, 'power', p.x, p.y, 0);
    }
    const startLevel = p.weaponLevel;
    const totalIcons = beacon.interveningPIcons;
    const paidIcons = minInt(totalIcons, beacon.interveningPaidPIcons);
    const unpaidIcons = totalIcons - paidIcons;
    beacon.interveningPIcons = 0;
    beacon.interveningPaidPIcons = 0;
    let replayedSubstep = false;
    let unpaidSurplusCount = 0;
    // Process unpaid icons first (advancing toward maxLevel before triggering surplus), then paid icons
    // (which already paid Squadron surplus at pickup time and must never trigger a second payout).
    for (let k = 0; k < unpaidIcons; k++) {
      const outcome = applyPowerIconToPilot(p, maxLevel);
      if (outcome === 'surplus') unpaidSurplusCount += 1;
      else if (outcome === 'substep') replayedSubstep = true;
    }
    for (let k = 0; k < paidIcons; k++) {
      const outcome = applyPowerIconToPilot(p, maxLevel);
      if (outcome === 'substep') replayedSubstep = true;
    }
    for (let k = 0; k < unpaidSurplusCount; k++) awardPowerSurplus(world);

    const activeWeapon =
      p.activeWeaponSlot === 0
        ? p.loadout.primaryWeaponId
        : (p.loadout.secondaryWeaponId ?? p.loadout.primaryWeaponId);
    if (p.weaponLevel < preDeathLevel) {
      const down = pushEvent(world.events, 'weapon_level_down', world.tick, p.pilot);
      if (down !== null) {
        down.xFx = p.x;
        down.yFx = p.y;
        down.value = p.weaponLevel;
      }
    }
    if (p.weaponLevel > startLevel) {
      const reachedMax = p.weaponLevel >= maxLevel;
      const up = pushEvent(world.events, 'weapon_level_up', world.tick, p.pilot);
      if (up !== null) {
        up.xFx = p.x;
        up.yFx = p.y;
        up.weapon = activeWeapon;
        up.chain = startLevel;
        up.value = p.weaponLevel;
        up.kind = reachedMax ? 'max' : 'level';
      }
      world.hitStopTicks = maxInt(
        world.hitStopTicks,
        reachedMax ? MAX_LEVEL_HITSTOP_TICKS : LEVEL_UP_HITSTOP_TICKS,
      );
    } else if (unpaidSurplusCount > 0) {
      const pk = pushEvent(world.events, 'power_pickup', world.tick, p.pilot);
      if (pk !== null) {
        pk.xFx = p.x;
        pk.yFx = p.y;
        pk.weapon = activeWeapon;
        pk.chain = p.pProgress;
        pk.value = POWER_SURPLUS_SCORE;
        pk.kind = 'surplus';
      }
    } else if (replayedSubstep) {
      const pk = pushEvent(world.events, 'power_pickup', world.tick, p.pilot);
      if (pk !== null) {
        pk.xFx = p.x;
        pk.yFx = p.y;
        pk.weapon = activeWeapon;
        pk.chain = p.pProgress;
        pk.value = p.weaponLevel;
        const req = pIconsRequiredForNextTier(p.weaponLevel, maxLevel);
        pk.kind = req > 1 && p.pProgress === req - 1 ? 'substep_near' : 'substep';
      }
    }
    emitAt(world, 'player_respawn', p);
  }
}

function stepPendingDeathbombs(world: WorldState, registry: ContentRegistry): void {
  for (const p of world.players) {
    if (!p.active || p.status !== 'PendingDeathbomb') continue;
    p.deathbombWindowTicks -= 1;
    if (p.deathbombWindowTicks <= 0) finalizeUnshieldedDeath(world, p, registry);
  }
}

/** BigInt 2D orientation cross product `(a - o) x (b - o)` for exact segment intersection. */
function crossBig(ox: bigint, oy: bigint, ax: bigint, ay: bigint, bx: bigint, by: bigint): bigint {
  return (ax - ox) * (by - oy) - (ay - oy) * (bx - ox);
}

function onSegmentBig(ax: bigint, ay: bigint, bx: bigint, by: bigint, px: bigint, py: bigint): boolean {
  const minX = ax < bx ? ax : bx;
  const maxX = ax > bx ? ax : bx;
  const minY = ay < by ? ay : by;
  const maxY = ay > by ? ay : by;
  return px >= minX && px <= maxX && py >= minY && py <= maxY;
}

/** Exact closed-segment intersection (proper or improper) in BigInt integer arithmetic. */
function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const Ax = BigInt(ax);
  const Ay = BigInt(ay);
  const Bx = BigInt(bx);
  const By = BigInt(by);
  const Cx = BigInt(cx);
  const Cy = BigInt(cy);
  const Dx = BigInt(dx);
  const Dy = BigInt(dy);
  const d1 = crossBig(Cx, Cy, Dx, Dy, Ax, Ay);
  const d2 = crossBig(Cx, Cy, Dx, Dy, Bx, By);
  const d3 = crossBig(Ax, Ay, Bx, By, Cx, Cy);
  const d4 = crossBig(Ax, Ay, Bx, By, Dx, Dy);
  if (((d1 > 0n && d2 < 0n) || (d1 < 0n && d2 > 0n)) && ((d3 > 0n && d4 < 0n) || (d3 < 0n && d4 > 0n))) {
    return true;
  }
  if (d1 === 0n && onSegmentBig(Cx, Cy, Dx, Dy, Ax, Ay)) return true;
  if (d2 === 0n && onSegmentBig(Cx, Cy, Dx, Dy, Bx, By)) return true;
  if (d3 === 0n && onSegmentBig(Ax, Ay, Bx, By, Cx, Cy)) return true;
  if (d4 === 0n && onSegmentBig(Ax, Ay, Bx, By, Dx, Dy)) return true;
  return false;
}

/** Swept test while dashing, point test otherwise. */
function touchesPilot(p: PlayerState, x: number, y: number, radiusFx: number): boolean {
  if (p.dashTicksRemaining > 0) return fxSegmentHitsCircle(p.prevX, p.prevY, p.x, p.y, x, y, radiusFx);
  return fxWithinRadius(p.x, p.y, x, y, radiusFx);
}

/**
 * Bullet / capsule-beam intersection test against pilot circle (radius `combinedRadiusFx`).
 * Capsule beams (`b.isBeam && b.lengthFx > 0`) test the segment along `(b.angleAng, b.lengthFx)`
 * via `fxSegmentHitsCircle`, and when `swept` is true (Afterburner dash) perform exact
 * segment-vs-segment distance <= radius so dashing across a beam midpoint can never tunnel.
 */
function bulletTouchesPilot(
  p: PlayerState,
  b: EnemyBulletSlot,
  combinedRadiusFx: number,
  swept: boolean,
): boolean {
  if (!b.isBeam || b.lengthFx <= 0) {
    if (swept) return fxSegmentHitsCircle(p.prevX, p.prevY, p.x, p.y, b.x, b.y, combinedRadiusFx);
    return fxWithinRadius(p.x, p.y, b.x, b.y, combinedRadiusFx);
  }
  const endX = b.x + fxMul(fxCos(b.angleAng), b.lengthFx);
  const endY = b.y + fxMul(fxSin(b.angleAng), b.lengthFx);
  if (!swept || (p.prevX === p.x && p.prevY === p.y)) {
    return fxSegmentHitsCircle(b.x, b.y, endX, endY, p.x, p.y, combinedRadiusFx);
  }
  return (
    segmentsIntersect(p.prevX, p.prevY, p.x, p.y, b.x, b.y, endX, endY) ||
    fxSegmentHitsCircle(b.x, b.y, endX, endY, p.prevX, p.prevY, combinedRadiusFx) ||
    fxSegmentHitsCircle(b.x, b.y, endX, endY, p.x, p.y, combinedRadiusFx) ||
    fxSegmentHitsCircle(p.prevX, p.prevY, p.x, p.y, b.x, b.y, combinedRadiusFx) ||
    fxSegmentHitsCircle(p.prevX, p.prevY, p.x, p.y, endX, endY, combinedRadiusFx)
  );
}

function circleHitsBox(
  px: number,
  py: number,
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  radiusFx: number,
): boolean {
  const nx = clampInt(px, cx - halfW, cx + halfW);
  const ny = clampInt(py, cy - halfH, cy + halfH);
  return fxWithinRadius(px, py, nx, ny, radiusFx);
}

/**
 * Exact circle-vs-AABB contact test (swept across dash segment while dashing).
 * Evaluates true rounded-corner distance (`distance(segment, AABB) <= radiusFx`) via
 * endpoint containment, the 4 offset AABB edges, and the 4 corner circles in BigInt
 * fixed-point arithmetic so diagonal dashes passing outside a corner never falsely shatter.
 */
function pilotTouchesBox(
  p: PlayerState,
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  radiusFx: number,
): boolean {
  if (circleHitsBox(p.x, p.y, cx, cy, halfW, halfH, radiusFx)) return true;
  if (p.dashTicksRemaining <= 0 || (p.prevX === p.x && p.prevY === p.y)) return false;
  if (circleHitsBox(p.prevX, p.prevY, cx, cy, halfW, halfH, radiusFx)) return true;
  const bx0 = cx - halfW;
  const bx1 = cx + halfW;
  const by0 = cy - halfH;
  const by1 = cy + halfH;
  const ax = p.prevX;
  const ay = p.prevY;
  const bx = p.x;
  const by = p.y;
  return (
    segmentsIntersect(ax, ay, bx, by, bx0, by0 - radiusFx, bx1, by0 - radiusFx) ||
    segmentsIntersect(ax, ay, bx, by, bx0, by1 + radiusFx, bx1, by1 + radiusFx) ||
    segmentsIntersect(ax, ay, bx, by, bx0 - radiusFx, by0, bx0 - radiusFx, by1) ||
    segmentsIntersect(ax, ay, bx, by, bx1 + radiusFx, by0, bx1 + radiusFx, by1) ||
    fxSegmentHitsCircle(ax, ay, bx, by, bx0, by0, radiusFx) ||
    fxSegmentHitsCircle(ax, ay, bx, by, bx1, by0, radiusFx) ||
    fxSegmentHitsCircle(ax, ay, bx, by, bx1, by1, radiusFx) ||
    fxSegmentHitsCircle(ax, ay, bx, by, bx0, by1, radiusFx)
  );
}

function isInsidePlayfield(x: number, y: number): boolean {
  return x >= PLAYER_MIN_X_FX && x <= PLAYER_MAX_X_FX && y >= PLAYER_MIN_Y_FX && y <= PLAYER_MAX_Y_FX;
}

function placePushedPilot(p: PlayerState, x: number, y: number): void {
  p.x = x;
  p.y = y;
  p.prevX = x;
  p.prevY = y;
  p.dashTicksRemaining = 0;
}

/** True iff `(x, y)` lies inside the playfield and clears the hull box, struck pod, and all active air boss parts. */
function isClearOfAirBossObstacles(
  world: WorldState,
  x: number,
  y: number,
  bossX: number,
  bossY: number,
  hullBox?: { readonly halfW: number; readonly halfH: number },
  struckPart?: EnemySlot,
): boolean {
  if (!isInsidePlayfield(x, y)) return false;
  if (hullBox !== undefined && circleHitsBox(x, y, bossX, bossY, hullBox.halfW, hullBox.halfH, PLAYER_HITBOX_R_FX)) {
    return false;
  }
  if (struckPart !== undefined && fxWithinRadius(x, y, struckPart.x, struckPart.y, struckPart.radiusFx + PLAYER_HITBOX_R_FX)) {
    return false;
  }
  const enemies = world.pools.enemies;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(enemies, i);
    if (!slot.active || slot.hpSub <= 0 || slot.bossPartId === null || slot.layer !== 'air') continue;
    if (fxWithinRadius(x, y, slot.x, slot.y, slot.radiusFx + PLAYER_HITBOX_R_FX)) return false;
  }
  return true;
}

/**
 * Deterministic post-shatter push-out placing `p` strictly inside the playfield and strictly
 * outside the airborne boss hull AABB, the struck pod's world circle (if any), and every active
 * airborne boss part. Handles exact-center and playfield-edge overlaps cleanly.
 */
function pushPilotOutOfAirBoss(
  world: WorldState,
  p: PlayerState,
  bossX: number,
  bossY: number,
  hullBox?: { readonly halfW: number; readonly halfH: number },
  struckPart?: EnemySlot,
): void {
  const pad = PLAYER_HITBOX_R_FX + BOSS_PUSH_CLEARANCE_FX;
  const clampedX = clampInt(p.x, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX);
  const clampedY = clampInt(p.y, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX);

  if (struckPart !== undefined) {
    const requiredR = struckPart.radiusFx + pad;
    const dx = p.x - struckPart.x;
    const dy = p.y - struckPart.y;
    const vel = dx === 0 && dy === 0 ? { vx: 0, vy: requiredR } : fxAimVelocity(dx, dy, requiredR);
    const candX = clampInt(struckPart.x + vel.vx, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX);
    const candY = clampInt(struckPart.y + vel.vy, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX);
    if (isClearOfAirBossObstacles(world, candX, candY, bossX, bossY, hullBox, struckPart)) {
      placePushedPilot(p, candX, candY);
      return;
    }
  }

  const exactCenter =
    struckPart !== undefined
      ? p.x === struckPart.x && p.y === struckPart.y
      : p.x === bossX && p.y === bossY;
  let bestX = clampedX;
  let bestY = clampedY;
  let bestDist = -1;

  const tryCandidate = (tx: number, ty: number): boolean => {
    if (!isClearOfAirBossObstacles(world, tx, ty, bossX, bossY, hullBox, struckPart)) return false;
    if (exactCenter) {
      bestX = tx;
      bestY = ty;
      bestDist = 0;
      return true;
    }
    const dist = absInt(tx - p.x) + absInt(ty - p.y);
    if (bestDist < 0 || dist < bestDist) {
      bestDist = dist;
      bestX = tx;
      bestY = ty;
    }
    return false;
  };

  // Priority order on tie or exact-center overlap: Down (+Y), Left (-X), Right (+X), Up (-Y).
  if (struckPart !== undefined) {
    const r = struckPart.radiusFx + pad;
    const px = struckPart.x;
    const py = struckPart.y;
    const podCandidates: readonly (readonly [number, number])[] = [
      [clampedX, py + r],
      [px, py + r],
      [px - r, clampedY],
      [px - r, py],
      [px + r, clampedY],
      [px + r, py],
      [clampedX, py - r],
      [px, py - r],
      [clampInt(px - r, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(py + r, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
      [clampInt(px + r, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(py + r, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
      [clampInt(px - r, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(py - r, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
      [clampInt(px + r, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(py - r, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
    ];
    for (const [tx, ty] of podCandidates) {
      if (tryCandidate(tx, ty)) {
        placePushedPilot(p, bestX, bestY);
        return;
      }
    }
  }

  if (hullBox !== undefined) {
    const downY = bossY + hullBox.halfH + pad;
    const upY = bossY - hullBox.halfH - pad;
    const leftX = bossX - hullBox.halfW - pad;
    const rightX = bossX + hullBox.halfW + pad;
    const hullCandidates: readonly (readonly [number, number])[] = [
      [clampedX, downY],
      [leftX, clampedY],
      [rightX, clampedY],
      [clampedX, upY],
      [clampInt(leftX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(downY, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
      [clampInt(rightX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(downY, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
      [clampInt(leftX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(upY, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
      [clampInt(rightX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(upY, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
    ];
    for (const [tx, ty] of hullCandidates) {
      if (tryCandidate(tx, ty)) {
        placePushedPilot(p, bestX, bestY);
        return;
      }
    }
  }

  if (bestDist < 0) {
    // Union AABB enclosing hull + struck pod + all active airborne boss parts guarantees clearance.
    let minX = hullBox !== undefined ? bossX - hullBox.halfW : struckPart !== undefined ? struckPart.x - struckPart.radiusFx : bossX;
    let maxX = hullBox !== undefined ? bossX + hullBox.halfW : struckPart !== undefined ? struckPart.x + struckPart.radiusFx : bossX;
    let minY = hullBox !== undefined ? bossY - hullBox.halfH : struckPart !== undefined ? struckPart.y - struckPart.radiusFx : bossY;
    let maxY = hullBox !== undefined ? bossY + hullBox.halfH : struckPart !== undefined ? struckPart.y + struckPart.radiusFx : bossY;
    if (struckPart !== undefined) {
      minX = minInt(minX, struckPart.x - struckPart.radiusFx);
      maxX = maxInt(maxX, struckPart.x + struckPart.radiusFx);
      minY = minInt(minY, struckPart.y - struckPart.radiusFx);
      maxY = maxInt(maxY, struckPart.y + struckPart.radiusFx);
    }
    const enemies = world.pools.enemies;
    for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
      const slot = at(enemies, i);
      if (!slot.active || slot.hpSub <= 0 || slot.bossPartId === null || slot.layer !== 'air') continue;
      minX = minInt(minX, slot.x - slot.radiusFx);
      maxX = maxInt(maxX, slot.x + slot.radiusFx);
      minY = minInt(minY, slot.y - slot.radiusFx);
      maxY = maxInt(maxY, slot.y + slot.radiusFx);
    }
    const uDownY = maxY + pad;
    const uUpY = minY - pad;
    const uLeftX = minX - pad;
    const uRightX = maxX + pad;
    const unionCandidates: readonly (readonly [number, number])[] = [
      [clampedX, uDownY],
      [uLeftX, clampedY],
      [uRightX, clampedY],
      [clampedX, uUpY],
      [clampInt(uLeftX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(uDownY, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
      [clampInt(uRightX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(uDownY, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
      [clampInt(uLeftX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(uUpY, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
      [clampInt(uRightX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(uUpY, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)],
      [PLAYER_MIN_X_FX, PLAYER_MAX_Y_FX],
      [PLAYER_MAX_X_FX, PLAYER_MAX_Y_FX],
      [PLAYER_MIN_X_FX, PLAYER_MIN_Y_FX],
      [PLAYER_MAX_X_FX, PLAYER_MIN_Y_FX],
    ];
    for (const [tx, ty] of unionCandidates) {
      if (tryCandidate(tx, ty)) {
        placePushedPilot(p, bestX, bestY);
        return;
      }
    }
  }

  placePushedPilot(p, bestX, bestY);
}

/** Shielded airborne ram: pushes light airborne craft away and deals 2,500 SubHp (or Aegis Shielded Ram Boon value) with `lastHitSource = 'ram'` (0 Capacitor). */
function applyShieldedAirborneRam(world: WorldState, p: PlayerState, e: EnemySlot): void {
  if (e.bossPartId !== null || e.layer !== 'air') return;
  if (maxInt(e.maxHpSub, e.hpSub) > LIGHT_AIR_MAX_HP_SUB) return;
  const boonRamDmg = getActiveBoonValue(p.boons, 'boon_aegis_shielded_ram');
  e.hpSub -= maxInt(SHIELD_RAM_DAMAGE_SUB, boonRamDmg);
  e.lastHitSource = 'ram';
  if (e.hpSub <= 0) {
    recordPilotKill(world, p);
    setPendingKillWeaponLevel(world, e.uid, 0);
  }
  const pushFx = p.loadout.shatterRamBoost || boonRamDmg > 0 ? SHIELD_RAM_BOOST_PUSH_FX : SHIELD_RAM_PUSH_FX;
  // A linked mount is welded to its hull: the ram damages it but never displaces it off its mount offset.
  if (e.parentEnemyUid >= 0) return;
  const dx = e.x - p.x;
  const dy = e.y - p.y;
  const push = dx === 0 && dy === 0 ? { vx: 0, vy: -pushFx } : fxAimVelocity(dx, dy, pushFx);
  e.x = clampInt(e.x + push.vx, 0, PLAYFIELD_W_FX);
  e.y = clampInt(e.y + push.vy, -ENEMY_PUSH_TOP_MARGIN_FX, PLAYFIELD_H_FX);
}

/** Detonates a mine / heavy_rocket with `blastRadiusFx > 0`, hitting every vulnerable pilot inside the blast. */
function detonateOrdnanceBlast(world: WorldState, b: EnemyBulletSlot, blastRadiusFx: number, registry: ContentRegistry): void {
  const bx = b.x;
  const by = b.y;
  b.active = false;
  const ev = pushEvent(world.events, 'enemy_destroyed', world.tick);
  if (ev !== null) {
    ev.xFx = bx;
    ev.yFx = by;
    ev.size = 'medium';
    ev.kind = 'ordnance';
  }
  for (const pl of world.players) {
    if (!pl.active || pl.status !== 'Alive' || pl.iFrames !== 0) continue;
    if (touchesPilot(pl, bx, by, PLAYER_HITBOX_R_FX + blastRadiusFx)) {
      resolveCoreHit(world, pl, registry);
    }
  }
}

function stepCoreHitboxCollisions(world: WorldState, registry: ContentRegistry): void {
  if (world.timeline.sectorClearInvuln) return;

  // Snapshot pre-collision i-frame eligibility so a living pilot who shatters on this tick
  // (from a bullet, beam, ordnance blast, hull, pod, or hazard) is always ejected out of
  // any overlapping airborne boss hull/pod without ever taking a second hit on the same tick.
  const hadZeroIFrames: readonly [boolean, boolean] = [
    world.players[0].iFrames === 0,
    world.players[1].iFrames === 0,
  ];

  // Fuse-expired ordnance with blastRadiusFx > 0 detonates before per-pilot checks.
  const bullets = world.pools.enemyBullets;
  for (let i = 0; i < bullets.length; i++) {
    const b = at(bullets, i);
    if (!b.active || b.telegraphTicks !== 0 || b.ordnanceKind === 'none') continue;
    if (b.ageTicks < b.maxAgeTicks) continue;
    const ord = registry.ordnance[b.ordnanceKind];
    if (ord !== undefined && ord.blastRadiusFx > 0) {
      detonateOrdnanceBlast(world, b, ord.blastRadiusFx, registry);
    }
  }

  const boss = world.boss;
  const bossDef = boss.active && boss.bossId !== null ? registry.bosses[boss.bossId] : undefined;
  const airBossHullBox = bossDef !== undefined && bossDef.layer === 'air' ? bossDef.hullContactBox : undefined;

  for (const p of world.players) {
    if (!p.active || p.status !== 'Alive') continue;
    const swept = p.dashTicksRemaining > 0;
    let hitResolved = false;

    if (p.iFrames === 0) {
      let hitBullet: EnemyBulletSlot | null = null;
      let hitBulletIndex = -1;
      for (let i = 0; i < bullets.length; i++) {
        const b = at(bullets, i);
        if (!b.active || b.telegraphTicks !== 0) continue;
        if (!bulletTouchesPilot(p, b, PLAYER_HITBOX_R_FX + b.radiusFx, swept)) continue;
        hitBullet = b;
        hitBulletIndex = i;
        break;
      }
      if (hitBullet !== null) {
        const ord = hitBullet.ordnanceKind === 'none' ? undefined : registry.ordnance[hitBullet.ordnanceKind];
        if (!hitBullet.isBeam) {
          if (ord !== undefined && ord.blastRadiusFx > 0) {
            detonateOrdnanceBlast(world, hitBullet, ord.blastRadiusFx, registry);
            hitResolved = true;
          } else {
            freeSlot(bullets, hitBulletIndex);
          }
        }
        if (!hitResolved) {
          resolveCoreHit(world, p, registry);
          hitResolved = true;
        }
      }

      // Airborne boss hull contact box (independent of destructible wing/pylon pods).
      if (
        !hitResolved &&
        airBossHullBox !== undefined &&
        pilotTouchesBox(p, boss.x, boss.y, airBossHullBox.halfW, airBossHullBox.halfH, PLAYER_HITBOX_R_FX)
      ) {
        resolveCoreHit(world, p, registry);
        hitResolved = true;
      }

      // Only air-layer bodies collide with the ship; ground units never do.
      // Preserve struck body identity for deterministic post-shatter push-out and shielded ramming.
      if (!hitResolved) {
        const enemies = world.pools.enemies;
        let struckEnemy: EnemySlot | null = null;
        for (let i = 0; i < enemies.length; i++) {
          const e = at(enemies, i);
          if (!e.active || e.hpSub <= 0 || e.layer !== 'air') continue;
          if (!touchesPilot(p, e.x, e.y, PLAYER_HITBOX_R_FX + e.radiusFx)) continue;
          struckEnemy = e;
          break;
        }
        if (struckEnemy !== null) {
          const outcome = resolveCoreHit(world, p, registry);
          if (outcome === 'shatter' && struckEnemy.bossPartId === null) {
            applyShieldedAirborneRam(world, p, struckEnemy);
          }
          hitResolved = true;
        }
      }

      if (!hitResolved) {
        let hitHazard = false;
        for (const h of world.pools.hazards) {
          if (!h.active || h.telegraphTicks > 0) continue;
          if (h.kind === 'thermal_aura' && touchesPilot(p, h.x, h.y, PLAYER_HITBOX_R_FX + h.radiusFx)) {
            hitHazard = true;
            break;
          }
          if (h.kind === 'slag_pool') {
            const touched =
              h.shape === 'rect'
                ? pilotTouchesBox(p, h.x, h.y, h.halfWFx, h.halfHFx, PLAYER_HITBOX_R_FX)
                : touchesPilot(p, h.x, h.y, PLAYER_HITBOX_R_FX + h.radiusFx);
            if (touched) {
              hitHazard = true;
              break;
            }
          }
          if (
            h.kind === 'mortar_zone' &&
            h.tickInterval > 0 &&
            h.remainingTicks === h.tickInterval &&
            touchesPilot(p, h.x, h.y, PLAYER_HITBOX_R_FX + h.radiusFx)
          ) {
            hitHazard = true;
            break;
          }
        }
        if (hitHazard) {
          resolveCoreHit(world, p, registry);
          hitResolved = true;
        }
      }
    }

    // S5 Cryo-zone: non-lethal debuff (never breaks sectorNoHitValid, never triggers shatter/death).
    if (p.status === 'Alive') {
      let inCryoZone = false;
      for (const h of world.pools.hazards) {
        if (!h.active || h.kind !== 'cryo_zone' || h.telegraphTicks > 0) continue;
        const touched =
          h.shape === 'rect'
            ? pilotTouchesBox(p, h.x, h.y, h.halfWFx, h.halfHFx, PLAYER_HITBOX_R_FX)
            : touchesPilot(p, h.x, h.y, PLAYER_HITBOX_R_FX + h.radiusFx);
        if (touched) {
          inCryoZone = true;
          break;
        }
      }
      if (inCryoZone) {
        const wasChilled = p.chillTicks > 0;
        p.chillTicks = minInt(CHILL_MAX_TICKS, p.chillTicks + 3);
        if (!wasChilled) {
          const chillEv = pushEvent(world.events, 'player_chilled', world.tick, p.pilot);
          if (chillEv !== null) {
            chillEv.xFx = p.x;
            chillEv.yFx = p.y;
          }
        }
      }
    }

    // Eject any living pilot who shattered a shield on this tick (including via a simultaneous
    // bullet, beam, or ordnance blast) outside any overlapping airborne boss hull or live pod.
    if (
      bossDef !== undefined &&
      bossDef.layer === 'air' &&
      p.status === 'Alive' &&
      hadZeroIFrames[p.pilot] &&
      p.iFrames > 0
    ) {
      const enemies = world.pools.enemies;
      let overlapPart: EnemySlot | undefined;
      for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
        const e = at(enemies, i);
        if (!e.active || e.hpSub <= 0 || e.layer !== 'air' || e.bossPartId === null) continue;
        if (touchesPilot(p, e.x, e.y, PLAYER_HITBOX_R_FX + e.radiusFx)) {
          overlapPart = e;
          break;
        }
      }
      const overlapsHull =
        airBossHullBox !== undefined &&
        pilotTouchesBox(p, boss.x, boss.y, airBossHullBox.halfW, airBossHullBox.halfH, PLAYER_HITBOX_R_FX);
      if (overlapPart !== undefined || overlapsHull) {
        pushPilotOutOfAirBoss(world, p, boss.x, boss.y, airBossHullBox, overlapPart);
      }
    }
  }
}

export function stepCollisionsShatterAndBeacons(world: WorldState, registry: ContentRegistry): void {
  stepRescueBeacons(world);
  stepPendingDeathbombs(world, registry);
  stepCoreHitboxCollisions(world, registry);
}

/* ------------------------------------------------------------------ */
/* Step 8 — Graze ring                                                 */
/* ------------------------------------------------------------------ */

function grazeRadiusFx(p: PlayerState, registry: ContentRegistry, mirrorDisabled = false): number {
  let radius = PLAYER_GRAZE_R_FX;
  if (p.retrofits.includes('rf_graze_radar')) {
    const effect = registry.retrofits.rf_graze_radar.effect;
    radius = scaleBps(radius, effect.kind === 'graze_radar' ? effect.radiusBps : BPS_ONE);
  }
  if (p.loadout.airframeId === 'chassis_phantom') {
    radius += PHANTOM_GRAZE_RADIUS_BONUS_FX;
  }
  radius += mirrorGrazeRadiusBonusFx(p.loadout, mirrorDisabled);
  const boonRadarFx = getActiveBoonValue(p.boons, 'boon_volt_graze_radar');
  if (boonRadarFx > 0) radius += boonRadarFx;
  return radius;
}

function beamGrazeOnCooldown(p: PlayerState, beamId: number, tick: number): boolean {
  for (const c of p.beamGrazeCooldowns) {
    if (c.beamId === beamId) {
      if (c.expiresTick > tick) return true;
      c.expiresTick = tick + BEAM_GRAZE_COOLDOWN_TICKS;
      return false;
    }
  }
  p.beamGrazeCooldowns.push({ beamId, expiresTick: tick + BEAM_GRAZE_COOLDOWN_TICKS });
  return false;
}

export function stepGrazeRing(world: WorldState, registry: ContentRegistry): void {
  // Sector-clear invulnerability: zero graze, zero bomb fragments, zero score.
  if (world.timeline.sectorClearInvuln) return;
  for (const p of world.players) {
    if (!p.active || p.status !== 'Alive' || p.iFrames !== 0) continue;
    const grazeR = grazeRadiusFx(p, registry, world.rules.mirrorDisabled);
    const pilotBit = 1 << p.pilot;
    const isPhantom = (p.loadout.flags & LOADOUT_FLAG.PHANTOM_LOCK) !== 0;
    const shieldBeh = shieldCoreBehavior(p, registry);
    // Graze Siphon (+25%/+35%/+50%) and Prototype Kill Surge (-50%) ride the capacitor rate modifier
    // (preserving the +50% ceiling and the Phantom lock).
    let grazeBonusBps = 0;
    let overflowFragBonusBps = 0;
    let grazeMomentumBonusBps = 0;
    const boonGrazeSiphonBps = getActiveBoonValue(p.boons, 'boon_volt_graze_siphon');
    if (shieldBeh?.kind === 'graze_siphon') {
      grazeBonusBps = shieldBeh.grazeBonusBps;
      overflowFragBonusBps = shieldBeh.overflowFragBonusBps;
      grazeMomentumBonusBps = shieldBeh.grazeMomentumBonusBps;
    } else if ((p.loadout.flags & LOADOUT_FLAG.GRAZE_SIPHON) !== 0) {
      grazeBonusBps = 2_500;
    }
    grazeBonusBps += boonGrazeSiphonBps;
    grazeBonusBps += p.loadout.grazeCapacitorDrawbackBps;
    let grazeSparksUsed = 0;
    const momentumStep =
      grazeMomentumBonusBps > 0
        ? scaleBps(GRAZE_MOMENTUM_STEP_BPS, BPS_ONE + grazeMomentumBonusBps)
        : GRAZE_MOMENTUM_STEP_BPS;
    const threatGrazeMaxBps = getThreatRankDef(world.rules.threatRank).grazeMomentumMaxBps;
    const ruleGrazeMaxBps = world.rules.grazeMomentumMaxBps > 0 ? world.rules.grazeMomentumMaxBps : GRAZE_MOMENTUM_MAX_BPS;
    const grazeMaxBps = maxInt(ruleGrazeMaxBps, threatGrazeMaxBps);
    const moved = p.prevX !== p.x || p.prevY !== p.y;
    for (const b of world.pools.enemyBullets) {
      if (!b.active || b.telegraphTicks !== 0 || !b.grazeEligible) continue;
      if (!bulletTouchesPilot(p, b, grazeR + b.radiusFx, b.isBeam && moved)) continue;
      if (b.isBeam) {
        const beamKey = b.logicalBeamId >= 0 ? b.logicalBeamId : b.uid;
        if (beamGrazeOnCooldown(p, beamKey, world.tick)) continue;
      } else {
        if ((b.grazedMask & pilotBit) !== 0) continue;
        b.grazedMask |= pilotBit;
      }
      // Grazing while out of shield charges charges the capacitor twice as fast.
      const grazeUnits = p.shieldCharges === 0 ? CAPACITOR_GRAZE_BASE * 2 : CAPACITOR_GRAZE_BASE;
      const shieldFull = p.shieldCharges >= p.loadout.maxShieldCharges;
      const credited = creditCapacitor(world, p, grazeUnits, 'graze', grazeBonusBps);
      addBombFragments(world, p, BOMB_FRAG_GRAZE_DIRECT);
      if (shieldFull && !isPhantom && overflowFragBonusBps > 0 && p.capacitorLockoutTicks === 0) {
        addBombFragments(world, p, scaleBps(credited + BOMB_FRAG_GRAZE_DIRECT, overflowFragBonusBps));
      }
      world.economy.grazeMomentumBps = minInt(grazeMaxBps, world.economy.grazeMomentumBps + momentumStep);
      p.stats.grazes += 1;
      addScore(world, GRAZE_SCORE);
      // Volt Graze Siphon Boon: spark nearest non-boss foe within 48 px (bounded by MAX_ARC_BOLTS_PER_PILOT).
      if (boonGrazeSiphonBps > 0 && grazeSparksUsed < MAX_ARC_BOLTS_PER_PILOT) {
        let sparkTarget: EnemySlot | null = null;
        let bestDistSq = 0;
        for (const e of world.pools.enemies) {
          if (!e.active || e.hpSub <= 0 || e.bossPartId !== null || !e.shutterOpen) continue;
          if (!fxWithinRadius(p.x, p.y, e.x, e.y, GRAZE_SPARK_RADIUS_FX)) continue;
          const dSq = (e.x - p.x) * (e.x - p.x) + (e.y - p.y) * (e.y - p.y);
          if (sparkTarget === null || dSq < bestDistSq) {
            sparkTarget = e;
            bestDistSq = dSq;
          }
        }
        if (sparkTarget !== null) {
          const res = secondaryDamage(world, sparkTarget, GRAZE_SPARK_DAMAGE_SUB, 'arc', registry, p);
          if (res.applied) {
            grazeSparksUsed += 1;
            if (sparkTarget.hpSub <= 0) recordPilotKill(world, p);
            const arcEv = pushEvent(world.events, 'evolution_proc', world.tick, p.pilot);
            if (arcEv !== null) {
              arcEv.kind = 'arc_chain';
              arcEv.fromXFx = p.x;
              arcEv.fromYFx = p.y;
              arcEv.xFx = sparkTarget.x;
              arcEv.yFx = sparkTarget.y;
            }
          }
        }
      }
      // Graze-burst triggers sharing `SWAP_RETROFIT_ICD_TICKS` (360t = 6 s):
      // - `boon_ballistics_quickdraw_shockwave` (Concussion Shockwave): every 6th graze emits clearing shockwave.
      // - `duo_barrage_protocol`: every 6th graze fires a triple Swarm homing salvo.
      if (p.swapRetrofitCooldownTicks === 0) {
        const isSixthGraze = p.stats.grazes % 6 === 0;
        const quickdrawDmg = isSixthGraze ? getActiveBoonValue(p.boons, 'boon_ballistics_quickdraw_shockwave') : 0;
        const triggerBarrage = isSixthGraze && hasActiveBoon(p.boons, 'duo_barrage_protocol');
        if (quickdrawDmg > 0 || triggerBarrage) {
          p.swapRetrofitCooldownTicks = SWAP_RETROFIT_ICD_TICKS;
          if (quickdrawDmg > 0) {
            emitConcussionShockwave(world, p, quickdrawDmg);
          }
          if (triggerBarrage) {
            spawnBarrageProtocolSalvo(world, p);
          }
        }
      }
      const e = pushEvent(world.events, 'graze', world.tick, p.pilot);
      if (e !== null) {
        e.xFx = b.x;
        e.yFx = b.y;
      }
    }
    if (world.rules.armedContractId === 'contract_graze_master' && p.stats.grazes >= 250) {
      evaluateArmedContract(world, 'graze', registry);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Step 9 Pass 1 — Player damage & kills                               */
/* ------------------------------------------------------------------ */

/** Spends one pierce charge; returns true when the shot is spent. */
function spendPierce(s: PlayerShotSlot): boolean {
  s.pierceRemaining -= 1;
  if (s.pierceRemaining < 0) {
    s.active = false;
    return true;
  }
  return false;
}

/** Plain-integer AABB pre-check before BigInt swept segment-circle intersection. */
function shotHitsCircle(s: PlayerShotSlot, cx: number, cy: number, radiusFx: number): boolean {
  const r = s.radiusFx + radiusFx;
  const minX = s.prevX < s.x ? s.prevX : s.x;
  const maxX = s.prevX > s.x ? s.prevX : s.x;
  const minY = s.prevY < s.y ? s.prevY : s.y;
  const maxY = s.prevY > s.y ? s.prevY : s.y;
  if (cx + r < minX || cx - r > maxX || cy + r < minY || cy - r > maxY) return false;
  return fxSegmentHitsCircle(s.prevX, s.prevY, s.x, s.y, cx, cy, r);
}

function spawnBackdraftOrdnanceShrapnel(
  world: WorldState,
  s: PlayerShotSlot,
  bx: number,
  by: number,
  registry: ContentRegistry,
): void {
  const beh = registry.retrofits.rf_backdraft_shrapnel.behavior;
  const count = beh?.kind === 'backdraft_shrapnel' ? beh.count : 3;
  const damageSub = beh?.kind === 'backdraft_shrapnel' ? beh.damageSub : 900;
  const spreadAng = beh?.kind === 'backdraft_shrapnel' ? beh.spreadAng : 96;
  for (let i = 0; i < count; i++) {
    const idx = allocPlayerShot(world);
    if (idx === -1) return;
    const shard = at(world.pools.playerShots, idx);
    const offset = count > 1 ? divTrunc(spreadAng * (2 * i - (count - 1)), 2 * (count - 1)) : 0;
    shard.pilot = s.pilot;
    shard.weaponId = s.weaponId;
    shard.evolutionId = s.evolutionId;
    shard.weaponLevel = s.weaponLevel;
    shard.x = bx;
    shard.y = by;
    shard.prevX = bx;
    shard.prevY = by;
    shard.originX = bx;
    shard.originY = by;
    shard.vx = fxMul(fxCos(ANGLE_UP + offset), BACKDRAFT_SHRAPNEL_SPEED_FX);
    shard.vy = fxMul(fxSin(ANGLE_UP + offset), BACKDRAFT_SHRAPNEL_SPEED_FX);
    shard.radiusFx = SHRAPNEL_RADIUS_FX;
    shard.damageSub = damageSub;
    shard.maxAgeTicks = BACKDRAFT_SHRAPNEL_MAX_AGE_TICKS;
    shard.rangeFx = BACKDRAFT_SHRAPNEL_SPEED_FX * BACKDRAFT_SHRAPNEL_MAX_AGE_TICKS;
    shard.isShrapnel = true;
  }
}

function stepOrdnanceIntercepts(world: WorldState, registry: ContentRegistry): void {
  const bullets = world.pools.enemyBullets;
  for (const s of world.pools.playerShots) {
    if (!s.active || !s.ordnanceBreaker) continue;
    const shooter = at(world.players, s.pilot);
    for (let i = 0; i < bullets.length; i++) {
      const b = at(bullets, i);
      if (!b.active || b.ordnanceKind === 'none' || s.hitUids.includes(b.uid)) continue;
      if (!shotHitsCircle(s, b.x, b.y, b.radiusFx)) continue;
      const ord = registry.ordnance[b.ordnanceKind];
      const minHitDamage = ord?.minHitDamageSub ?? 0;
      if (s.damageSub >= minHitDamage) {
        b.hpSub -= s.damageSub;
      }
      s.hitUids.push(b.uid);
      if (b.hpSub <= 0) {
        // Intercepted ordnance pays nothing.
        const bx = b.x;
        const by = b.y;
        const e = pushEvent(world.events, 'enemy_destroyed', world.tick, s.pilot);
        if (e !== null) {
          e.xFx = bx;
          e.yFx = by;
          e.chain = s.isWingman || s.isBombShrapnel ? 0 : s.weaponLevel;
        }
        freeSlot(bullets, i);
        if (s.evolutionId === 'evol_flame_backdraft') {
          const proc = pushEvent(world.events, 'evolution_proc', world.tick, s.pilot);
          if (proc !== null) {
            proc.kind = 'backdraft';
            proc.weapon = s.weaponId;
            proc.xFx = bx;
            proc.yFx = by;
          }
          if (shooter.retrofits.includes('rf_backdraft_shrapnel')) {
            spawnBackdraftOrdnanceShrapnel(world, s, bx, by, registry);
          }
        }
      }
      if (spendPierce(s)) break;
    }
  }
}

/** Range falloff: full damage within `nearFx`, linearly down to `farBps` at `farFx`. */
function applyFalloff(damageSub: number, s: PlayerShotSlot, shooter: PlayerState, registry: ContentRegistry): number {
  const dy = absInt(s.originY - s.y);
  // `ham2_spread_wide_sweep`: 100% outer falloff retention on Cyan Chevron Fan.
  if (s.weaponId === 'wpn_spread' && (s.hammerFlags & HAMMER_FLAG.SPREAD_WIDE_SWEEP) !== 0) {
    return damageSub;
  }
  if (s.evolutionId === 'evol_spread_buckshot') {
    let out = damageSub;
    if (dy <= BUCKSHOT_NEAR_FX && shooter.retrofits.includes('rf_buckshot_point')) {
      const beh = registry.retrofits.rf_buckshot_point.behavior;
      const bonus = beh?.kind === 'buckshot_point' ? beh.closeDamageBps : 1_500;
      out = scaleBps(out, BPS_ONE + bonus);
    }
    const span = BUCKSHOT_FAR_FX - BUCKSHOT_NEAR_FX;
    if (dy <= BUCKSHOT_NEAR_FX || span <= 0) return out;
    const past = minInt(dy, BUCKSHOT_FAR_FX) - BUCKSHOT_NEAR_FX;
    return scaleBps(out, BPS_ONE - divTrunc((BPS_ONE - BUCKSHOT_FAR_BPS) * past, span));
  }
  const falloff = registry.weapons[s.weaponId].falloff;
  const span = falloff.farFx - falloff.nearFx;
  if (dy <= falloff.nearFx || span <= 0) return damageSub;
  const past = minInt(dy, falloff.farFx) - falloff.nearFx;
  return scaleBps(damageSub, BPS_ONE - divTrunc((BPS_ONE - falloff.farBps) * past, span));
}

/** Boss-core armor while any hardpoint in that core's `armorGroup` stood at tick start; stops beam pierce. */
function armoredCoreDamage(
  world: WorldState,
  e: EnemySlot,
  damageSub: number,
  registry: ContentRegistry,
): number | null {
  if (!isCoreArmoredAtTickStart(world, e)) return null;
  return scaleBps(damageSub, bossCoreArmorMultBps(world, registry));
}

function spawnOrRefreshNapalmZone(
  world: WorldState,
  pilot: 0 | 1,
  x: number,
  y: number,
  ticks: number,
  dpsSub: number,
  radiusFx = NAPALM_RADIUS_FX,
): boolean {
  for (const h of world.pools.hazards) {
    if (!h.active || h.kind !== 'napalm' || h.pilot !== pilot) continue;
    if (!fxWithinRadius(h.x, h.y, x, y, NAPALM_MERGE_R_FX)) continue;
    h.remainingTicks = maxInt(h.remainingTicks, ticks);
    h.maxTicks = maxInt(h.maxTicks, ticks);
    h.damageSub = maxInt(h.damageSub, dpsSub);
    h.radiusFx = maxInt(h.radiusFx, radiusFx);
    return false;
  }
  const index = allocHazard(world);
  if (index === -1) return false;
  const h = at(world.pools.hazards, index);
  h.kind = 'napalm';
  h.pilot = pilot;
  h.x = x;
  h.y = y;
  h.radiusFx = radiusFx;
  h.damageSub = dpsSub;
  h.remainingTicks = ticks;
  h.maxTicks = ticks;
  return true;
}

/** Scales glancing side-plume napalm burn proportionally to the plume's emitter share of the core plume. */
function plumeBurnScaleBps(weaponDef: WeaponDef, weaponLevel: WeaponLevel, radiusFx: number): number {
  const tier = getWeaponTier(weaponDef, weaponLevel);
  if (tier.emitters.length === 0) return BPS_ONE;
  const coreDmg = tier.emitters[0]!.damageSub;
  if (coreDmg <= 0) return BPS_ONE;
  for (const emitter of tier.emitters) {
    if (emitter.hitboxRadiusFx === radiusFx) {
      return minInt(BPS_ONE, divTrunc(emitter.damageSub * BPS_ONE, coreDmg));
    }
  }
  return BPS_ONE;
}

function applyBurn(
  world: WorldState,
  e: EnemySlot,
  s: PlayerShotSlot,
  shooter: PlayerState,
  behavior: Extract<EvolutionBehaviorDef, { kind: 'burn' }>,
  registry: ContentRegistry,
): void {
  // Boss parts are ground-layer for contact purposes only; napalm never DoTs them or closed bunkers.
  if (e.layer !== 'ground' || e.bossPartId !== null || !e.shutterOpen) return;
  const wasBurning = e.burnTicks > 0;
  const durationTicks = behavior.durationTicks + napalmLingerExtraTicks(shooter, registry, behavior.durationTicks);
  const tierDpsSub =
    behavior.dpsSubByLevel !== undefined
      ? behavior.dpsSubByLevel[minInt(s.weaponLevel - 1, behavior.dpsSubByLevel.length - 1)]!
      : behavior.dpsSub;
  const rawDpsSub = scaleBps(tierDpsSub, plumeBurnScaleBps(registry.weapons[s.weaponId], s.weaponLevel, s.radiusFx));
  // Burn DPS honors Shark Fire's close-sear range falloff (100% <= 96 px -> 65% at 260 px edge).
  const dpsSub = applyFalloff(rawDpsSub, s, shooter, registry);
  // Non-stacking rule: overlapping active napalm refreshes duration and keeps the highest DPS;
  // when a previous burn has already expired (`!wasBurning`), overwrite with the new DPS.
  e.burnTicks = maxInt(e.burnTicks, durationTicks);
  if (!wasBurning || dpsSub >= e.burnDpsSub) {
    e.burnDpsSub = dpsSub;
    e.burnPilot = s.pilot;
  }
  const zoneRadiusFx =
    (s.hammerFlags & HAMMER_FLAG.FLAME_NAPALM_LINGER) !== 0
      ? scaleBps(NAPALM_RADIUS_FX, 15_000)
      : NAPALM_RADIUS_FX;
  const spawnedNewZone = spawnOrRefreshNapalmZone(world, s.pilot, e.x, e.y, durationTicks, dpsSub, zoneRadiusFx);
  if (!wasBurning || spawnedNewZone) {
    const ev = pushEvent(world.events, 'evolution_proc', world.tick, s.pilot);
    if (ev !== null) {
      ev.kind = 'napalm_ignite';
      ev.weapon = s.weaponId;
      ev.xFx = e.x;
      ev.yFx = e.y;
    }
  }
}

function spawnFlakShrapnel(
  world: WorldState,
  s: PlayerShotSlot,
  shooter: PlayerState,
  primaryUid: number,
  primaryDmgSub: number,
  behavior: Extract<EvolutionBehaviorDef, { kind: 'shrapnel' }>,
  registry: ContentRegistry,
): void {
  let count = behavior.count;
  let damageBps = behavior.damageBps;
  if (shooter.retrofits.includes('rf_flak_fuse')) {
    const fuse = registry.retrofits.rf_flak_fuse.behavior;
    if (fuse?.kind === 'flak_fuse') {
      count += fuse.extraShards;
      damageBps = scaleBps(damageBps, BPS_ONE + fuse.bonusDamageBps);
    }
  }
  const speedFx = maxInt(absInt(s.vx), absInt(s.vy));
  let spawned = false;
  for (let i = 0; i < count; i++) {
    const index = allocPlayerShot(world);
    if (index === -1) break;
    const shard = at(world.pools.playerShots, index);
    const offset = count > 1 ? divTrunc(behavior.spreadAng * (2 * i - (count - 1)), 2 * (count - 1)) : 0;
    shard.pilot = s.pilot;
    shard.weaponId = s.weaponId;
    shard.evolutionId = s.evolutionId;
    shard.weaponLevel = s.weaponLevel;
    shard.x = s.x;
    shard.y = s.y;
    shard.prevX = s.x;
    shard.prevY = s.y;
    shard.originX = s.x;
    shard.originY = s.y;
    shard.vx = fxMul(fxCos(ANGLE_UP + offset), speedFx);
    shard.vy = fxMul(fxSin(ANGLE_UP + offset), speedFx);
    shard.radiusFx = SHRAPNEL_RADIUS_FX;
    shard.damageSub = scaleBps(primaryDmgSub, damageBps);
    shard.maxAgeTicks = SHRAPNEL_MAX_AGE_TICKS;
    shard.rangeFx = speedFx * SHRAPNEL_MAX_AGE_TICKS;
    shard.isShrapnel = true;
    // Lateral flak shards damage adjacent non-boss targets only (never double-dipping the primary hit).
    shard.hitUids.push(primaryUid);
    spawned = true;
  }
  if (spawned) {
    const ev = pushEvent(world.events, 'evolution_proc', world.tick, s.pilot);
    if (ev !== null) {
      ev.kind = 'flak_burst';
      ev.weapon = s.weaponId;
      ev.xFx = s.x;
      ev.yFx = s.y;
    }
  }
}

/** Secondary damage honoring per-group boss-core armor, `armorBps` + `rf_armor_breaker`, closed shutters, and Hades boss DPS cap. */
function secondaryDamage(
  world: WorldState,
  e: EnemySlot,
  damageSub: number,
  source: HitSource,
  registry: ContentRegistry,
  shooter?: PlayerState,
  weaponLevel = 0,
): { readonly applied: boolean; readonly armored: boolean } {
  if (!isBossCoreUid(world.boss, e.uid) && !e.shutterOpen) return { applied: false, armored: false };
  const coreArmored = armoredCoreDamage(world, e, damageSub, registry);
  let dmg = coreArmored ?? damageSub;
  let armored = coreArmored !== null;
  if (coreArmored === null && e.armorBps > 0) {
    const effectiveArmor = effectiveEnemyArmorBps(e, shooter, 0);
    dmg = scaleBps(dmg, BPS_ONE - effectiveArmor);
    if (effectiveArmor > 0) armored = true;
  }
  // Route secondary damage on boss parts (arcs, graze sparks, swap shockwaves) through the Hades per-second boss cap bucket.
  if (
    e.bossPartId !== null &&
    shooter !== undefined &&
    (shooter.boons.length > 0 || shooter.hammers.length > 0)
  ) {
    const activeWpnId =
      shooter.activeWeaponSlot === 0
        ? shooter.loadout.primaryWeaponId
        : (shooter.loadout.secondaryWeaponId ?? shooter.loadout.primaryWeaponId);
    const weaponDef = registry.weapons[activeWpnId];
    const hadesBudget = scaleBps(baseWeaponDpsSub(weaponDef, shooter.weaponLevel), HADES_BOSS_CAP_BPS_SAFE);
    dmg = clampPerSecondBossBucket(
      world,
      shooter,
      HADES_BOSS_WINDOW_START_ID,
      HADES_BOSS_WINDOW_DMG_ID,
      hadesBudget,
      dmg,
    );
    if (dmg <= 0) return { applied: false, armored };
  }
  e.hpSub -= dmg;
  e.lastHitSource = source;
  if (e.hpSub <= 0) setPendingKillWeaponLevel(world, e.uid, weaponLevel);
  return { applied: true, armored };
}

function creditBuckshotCloseKill(world: WorldState, shooter: PlayerState, e: EnemySlot): boolean {
  if (e.hpSub > 0 || e.bossPartId !== null || e.layer !== 'air') return false;
  if (!fxWithinRadius(shooter.x, shooter.y, e.x, e.y, BUCKSHOT_CLOSE_KILL_RADIUS_FX)) return false;
  creditCapacitor(world, shooter, BUCKSHOT_CLOSE_KILL_CAP_UNITS, 'close_kill');
  return true;
}

function applySplash(
  world: WorldState,
  s: PlayerShotSlot,
  shooter: PlayerState,
  primary: EnemySlot,
  damageSub: number,
  behavior: Extract<EvolutionBehaviorDef, { kind: 'splash' }>,
  registry: ContentRegistry,
): boolean {
  let triggered = false;
  for (const e of world.pools.enemies) {
    // Boss parts never take secondary Buckshot splash (protects the 1.25x boss-cluster DPS budget).
    if (!e.active || e.hpSub <= 0 || e.uid === primary.uid || e.bossPartId !== null) continue;
    if (!fxWithinRadius(primary.x, primary.y, e.x, e.y, behavior.radiusFx)) continue;
    const res = secondaryDamage(world, e, damageSub, 'splash', registry, shooter, s.weaponLevel);
    if (!res.applied) continue;
    triggered = true;
    if (e.hpSub <= 0) {
      recordPilotKill(world, shooter);
      if (s.evolutionId === 'evol_spread_buckshot') creditBuckshotCloseKill(world, shooter, e);
    }
    const hit = pushEvent(world.events, 'enemy_hit', world.tick, s.pilot);
    if (hit !== null) {
      hit.armored = res.armored;
      hit.weapon = s.weaponId;
      hit.xFx = e.x;
      hit.yFx = e.y;
      hit.chain = s.weaponLevel;
      hit.value = e.uid;
    }
  }
  return triggered;
}

function applyArc(
  world: WorldState,
  s: PlayerShotSlot,
  shooter: PlayerState,
  primary: EnemySlot,
  primaryDmgSub: number,
  behavior: Extract<EvolutionBehaviorDef, { kind: 'arc' }>,
  registry: ContentRegistry,
  arcBoltsThisTick: [number, number],
): void {
  const baseHops = behavior.chainTargets;
  const extraBeh = shooter.retrofits.includes('rf_arc_extra_hop')
    ? registry.retrofits.rf_arc_extra_hop.behavior
    : undefined;
  const extraNonBossHops = extraBeh?.kind === 'arc_extra_hop' ? extraBeh.extraTargets : 0;
  const totalHops = baseHops + extraNonBossHops;
  let bossHopUsed = s.hitUids.includes(ARC_BOSS_HOP_SENTINEL);
  let baseBudgetBpsRemaining = ARC_SHOT_MAX_TOTAL_BPS;
  const hasPlasmaStorm = hasActiveBoon(shooter.boons, 'duo_plasma_storm');
  const hit: EnemySlot[] = [];
  let fromX = primary.x;
  let fromY = primary.y;
  for (let hop = 0; hop < totalHops; hop++) {
    if (arcBoltsThisTick[s.pilot] >= MAX_ARC_BOLTS_PER_PILOT) return;
    const isExtraRetrofitHop = hop >= baseHops;
    const allowBoss = !isExtraRetrofitHop && !bossHopUsed;
    let best: EnemySlot | null = null;
    let bestDistSq = 0;
    for (const e of world.pools.enemies) {
      if (
        !e.active ||
        e.hpSub <= 0 ||
        e.uid === primary.uid ||
        hit.includes(e) ||
        s.hitUids.includes(e.uid) ||
        s.hitUids.includes(ARC_HIT_UID_OFFSET - e.uid)
      ) {
        continue;
      }
      if (e.bossPartId !== null && !allowBoss) continue;
      if (!isBossCoreUid(world.boss, e.uid) && !e.shutterOpen) continue;
      if (!fxWithinRadius(fromX, fromY, e.x, e.y, behavior.chainRangeFx)) continue;
      const distSq = (e.x - fromX) * (e.x - fromX) + (e.y - fromY) * (e.y - fromY);
      if (best === null || distSq < bestDistSq) {
        best = e;
        bestDistSq = distSq;
      }
    }
    if (best === null) return;

    const isBossPart = best.bossPartId !== null;
    let hopBase = primaryDmgSub;
    if (isBossPart && primary.bossPartId === null && world.boss.aliveHardpointsAtTickStart > 0) {
      hopBase = scaleBps(hopBase, bossCoreArmorMultBps(world, registry));
    }
    let hopBps = isBossPart ? minInt(behavior.chainBps, ARC_BOSS_PART_MAX_BPS) : behavior.chainBps;
    if (!isExtraRetrofitHop) {
      hopBps = minInt(hopBps, baseBudgetBpsRemaining);
      if (hopBps <= 0) return;
    }
    const hopDmg = scaleBps(hopBase, hopBps);
    const res = secondaryDamage(world, best, hopDmg, 'arc', registry, shooter, s.weaponLevel);
    if (!res.applied) return;
    arcBoltsThisTick[s.pilot] += 1;
    if (!isExtraRetrofitHop) {
      baseBudgetBpsRemaining -= hopBps;
    }
    if (isBossPart) {
      bossHopUsed = true;
      s.hitUids.push(ARC_BOSS_HOP_SENTINEL);
    } else {
      s.hitUids.push(ARC_HIT_UID_OFFSET - best.uid);
    }
    if (best.hpSub <= 0) recordPilotKill(world, shooter);

    // Inferno x Volt Duo (`duo_plasma_storm`): Volt arcs detonate burning enemies.
    if (hasPlasmaStorm && best.burnTicks > 0 && best.bossPartId === null) {
      applyNonBossAoePulse(
        world,
        shooter,
        best.x,
        best.y,
        SCORCHED_DETONATION_RADIUS_FX,
        2_500,
        'splash',
        registry,
        best.uid,
        'volt_blast',
        s.weaponLevel,
      );
    }

    const proc = pushEvent(world.events, 'evolution_proc', world.tick, s.pilot);
    if (proc !== null) {
      proc.kind = 'arc_chain';
      proc.weapon = s.weaponId;
      proc.fromXFx = fromX;
      proc.fromYFx = fromY;
      proc.xFx = best.x;
      proc.yFx = best.y;
    }
    const evHit = pushEvent(world.events, 'enemy_hit', world.tick, s.pilot);
    if (evHit !== null) {
      evHit.armored = res.armored;
      evHit.weapon = s.weaponId;
      evHit.xFx = best.x;
      evHit.yFx = best.y;
      evHit.chain = s.weaponLevel;
      evHit.value = best.uid;
    }
    fromX = best.x;
    fromY = best.y;
    hit.push(best);
  }
}

/** Spawns radial non-boss sparks/embers (used by `ham2_flame_cinder_burst`, `ham2_beam_prism_nova`, `ham2_spread_shrapnel_fuse`). */
function spawnRadialMicroShards(
  world: WorldState,
  s: PlayerShotSlot,
  x: number,
  y: number,
  count: number,
  damageSub: number,
  speedFx: number,
  excludeUid: number,
): void {
  const step = divTrunc(FULL_TURN_ANG, maxInt(1, count));
  for (let i = 0; i < count; i++) {
    const idx = allocPlayerShot(world);
    if (idx === -1) return;
    const shard = at(world.pools.playerShots, idx);
    const ang = (step * i) & (FULL_TURN_ANG - 1);
    shard.pilot = s.pilot;
    shard.weaponId = s.weaponId;
    shard.evolutionId = null;
    shard.weaponLevel = s.weaponLevel;
    shard.x = x;
    shard.y = y;
    shard.prevX = x;
    shard.prevY = y;
    shard.originX = x;
    shard.originY = y;
    shard.vx = fxMul(fxCos(ang), speedFx);
    shard.vy = fxMul(fxSin(ang), speedFx);
    shard.radiusFx = SHRAPNEL_RADIUS_FX;
    shard.damageSub = damageSub;
    shard.maxAgeTicks = 18;
    shard.rangeFx = speedFx * 18;
    shard.isShrapnel = true;
    shard.hitUids.push(excludeUid);
  }
}

/** Applies a general burn DoT to a non-boss enemy (used by `boon_inferno_cinder_shots`, `duo_cinder_drones`, `ham1_flame_napalm`). */
function applySimpleBurn(
  world: WorldState,
  e: EnemySlot,
  pilot: 0 | 1,
  dpsSub: number,
  durationTicks: number,
  spawnGroundZone: boolean,
  zoneRadiusFx = NAPALM_RADIUS_FX,
): void {
  if (e.bossPartId !== null || !e.shutterOpen) return;
  const wasBurning = e.burnTicks > 0;
  e.burnTicks = maxInt(e.burnTicks, durationTicks);
  if (!wasBurning || dpsSub >= e.burnDpsSub) {
    e.burnDpsSub = dpsSub;
    e.burnPilot = pilot;
  }
  if (spawnGroundZone && e.layer === 'ground') {
    spawnOrRefreshNapalmZone(world, pilot, e.x, e.y, durationTicks, dpsSub, zoneRadiusFx);
  }
}

/** `ham2_flame_wildfire`: hitting a burning non-boss splashes 180t burn to nearest non-boss within 44 px + emits `wildfire_arc`. */
function spreadWildfireBurn(
  world: WorldState,
  s: PlayerShotSlot,
  shooter: PlayerState,
  primary: EnemySlot,
  registry: ContentRegistry,
  wildfireArcsThisTick: [number, number],
): void {
  if (wildfireArcsThisTick[s.pilot] >= MAX_ARC_BOLTS_PER_PILOT) return;
  let bestUnburned: EnemySlot | null = null;
  let bestUnburnedDistSq = 0;
  let bestAny: EnemySlot | null = null;
  let bestAnyDistSq = 0;
  for (const e of world.pools.enemies) {
    if (!e.active || e.hpSub <= 0 || e.uid === primary.uid || e.bossPartId !== null || !e.shutterOpen) continue;
    if (e.x < 0 || e.x > PLAYFIELD_W_FX || e.y < 0 || e.y > PLAYFIELD_H_FX) continue;
    if (!fxWithinRadius(primary.x, primary.y, e.x, e.y, WILDFIRE_SPREAD_RADIUS_FX)) continue;
    const dSq = (e.x - primary.x) * (e.x - primary.x) + (e.y - primary.y) * (e.y - primary.y);
    if (e.burnTicks <= 0) {
      if (bestUnburned === null || dSq < bestUnburnedDistSq) {
        bestUnburned = e;
        bestUnburnedDistSq = dSq;
      }
    }
    if (bestAny === null || dSq < bestAnyDistSq) {
      bestAny = e;
      bestAnyDistSq = dSq;
    }
  }
  const target = bestUnburned ?? bestAny;
  if (target === null) return;
  const dur = 180 + napalmLingerExtraTicks(shooter, registry, 180);
  const dpsSub = maxInt(1_800, primary.burnDpsSub);
  applySimpleBurn(world, target, s.pilot, dpsSub, dur, false);
  wildfireArcsThisTick[s.pilot] += 1;
  const ev = pushEvent(world.events, 'evolution_proc', world.tick, s.pilot);
  if (ev !== null) {
    ev.kind = 'wildfire_arc';
    ev.weapon = s.weaponId;
    ev.fromXFx = primary.x;
    ev.fromYFx = primary.y;
    ev.xFx = target.x;
    ev.yFx = target.y;
  }
}

/** Innate pierce count of the base weapon emitter matching this shot's level & hitbox radius. */
function baseEmitterPierce(weaponDef: WeaponDef, weaponLevel: WeaponLevel, radiusFx: number): number {
  const tier = getWeaponTier(weaponDef, weaponLevel);
  for (const emitter of tier.emitters) {
    if (emitter.hitboxRadiusFx === radiusFx) return emitter.pierce;
  }
  return tier.emitters[0]?.pierce ?? 0;
}

function stepShotsVsEnemies(world: WorldState, registry: ContentRegistry): void {
  const enemies = world.pools.enemies;
  const arcBoltsThisTick: [number, number] = [0, 0];
  const wildfireArcsThisTick: [number, number] = [0, 0];
  const staticArcUsedThisTick: [boolean, boolean] = [false, false];
  const crownNovaUsedThisTick: [boolean, boolean] = [false, false];

  for (const s of world.pools.playerShots) {
    // Point-defense wingman darts are ordnance-only: never damage or get consumed by regular hulls.
    if (!s.active || (s.isWingman && s.ordnanceBreaker)) continue;
    const shooter = at(world.players, s.pilot);
    const weaponDef = registry.weapons[s.weaponId];
    const evolution = s.evolutionId === null ? undefined : registry.evolutions[s.evolutionId];
    const isSwarmBoonShot = s.isWingman && (s.hammerFlags & HAMMER_FLAG.SWARM_BOON_SHOT) !== 0;

    let extraPierceDamageBps: number | null = null;
    if (evolution !== undefined && !s.isWingman) {
      for (const behavior of evolution.behaviors) {
        if (behavior.kind === 'pierce' && behavior.extraPierceDamageBps !== undefined) {
          extraPierceDamageBps = behavior.extraPierceDamageBps;
          break;
        }
      }
    }
    if (extraPierceDamageBps === null && (s.hammerFlags & HAMMER_FLAG.BEAM_RAILBEAM) !== 0) {
      extraPierceDamageBps = 1_200;
    }
    const basePierce = extraPierceDamageBps !== null ? baseEmitterPierce(weaponDef, s.weaponLevel, s.radiusFx) : 0;

    for (let i = 0; i < enemies.length; i++) {
      const e = at(enemies, i);
      if (!e.active || e.hpSub <= 0 || s.hitUids.includes(e.uid)) continue;
      // Legacy wingmen, bomb shrapnel, and flak/backdraft shrapnel deal strictly 0 damage to boss parts.
      // v0.4 Swarm Boons (SWARM_BOON_SHOT) deal <= 10% capped damage to boss parts.
      if ((s.isBombShrapnel || s.isShrapnel || (s.isWingman && !isSwarmBoonShot)) && e.bossPartId !== null) continue;
      if (!shotHitsCircle(s, e.x, e.y, e.radiusFx)) continue;

      // Closed shutter bunkers/boss turret shutters deflect shots with 0 damage and metallic armor clink.
      if (!isBossCoreUid(world.boss, e.uid) && !e.shutterOpen) {
        s.pierceRemaining = 0;
        s.hitUids.push(e.uid);
        const deflect = pushEvent(world.events, 'enemy_hit', world.tick, s.pilot);
        if (deflect !== null) {
          deflect.armored = true;
          deflect.weapon = weaponDef.id;
          deflect.xFx = s.x;
          deflect.yFx = s.y;
          deflect.chain = s.weaponLevel;
          deflect.value = e.uid;
        }
        const clang = pushEvent(world.events, 'boss_attack_cue', world.tick, s.pilot);
        if (clang !== null) {
          clang.kind = 'shutter_clang';
          clang.xFx = s.x;
          clang.yFx = s.y;
        }
        if (spendPierce(s)) break;
        continue;
      }

      let dmg = s.isWingman ? s.damageSub : applyFalloff(s.damageSub, s, shooter, registry);
      const wasBurning = e.burnTicks > 0;

      // Hard-cap v0.4 Swarm Boon boss-part damage strictly <= 10% of base weapon DPS (per-60t bucket).
      if (isSwarmBoonShot && e.bossPartId !== null) {
        const baseDpsSub = baseWeaponDpsSub(weaponDef, shooter.weaponLevel);
        const swarmBudget = scaleBps(baseDpsSub, SWARM_BOSS_CAP_BPS_SAFE);
        dmg = clampPerSecondBossBucket(
          world,
          shooter,
          SWARM_BOSS_WINDOW_START_ID,
          SWARM_BOSS_WINDOW_DMG_ID,
          swarmBudget,
          dmg,
        );
      }

      if (!s.isWingman && !s.isShrapnel) {
        // Conditional Hammer #1 / #2 & hardpoint impact bonuses (summed additively, never multiplicatively stacked).
        let impactBonusBps = 0;
        if ((s.hammerFlags & HAMMER_FLAG.SPREAD_BUCKSHOT) !== 0 && absInt(s.originY - s.y) <= BUCKSHOT_NEAR_FX) {
          impactBonusBps += 1_500;
        }
        if ((s.hammerFlags & HAMMER_FLAG.FLAME_WILDFIRE) !== 0 && e.burnTicks > 0) {
          impactBonusBps += 1_800;
        }
        if ((s.hammerFlags & HAMMER_FLAG.BEAM_RESONANCE) !== 0) {
          const prevTarget = getCombatSentinel(shooter, BEAM_RESONANCE_TARGET_ID);
          const hits = prevTarget === e.uid ? getCombatSentinel(shooter, BEAM_RESONANCE_HITS_ID) + 1 : 1;
          setCombatSentinel(shooter, BEAM_RESONANCE_TARGET_ID, e.uid);
          setCombatSentinel(shooter, BEAM_RESONANCE_HITS_ID, minInt(hits, 120));
          // +4%/s (every 20 beam hits @ 20/s) up to +24% (6 stacks).
          const stacks = minInt(6, divTrunc(hits, 20));
          if (stacks > 0) impactBonusBps += stacks * 400;
        }
        // Non-core boss hardpoint Boon bonuses (`boon_ballistics_dismantle_payday` + `duo_vanguard_breaker`).
        if (e.bossPartId !== null && !isBossCoreUid(world.boss, e.uid)) {
          let hpBonusBps = getActiveBoonValue(shooter.boons, 'boon_ballistics_dismantle_payday');
          if (shooter.shieldCharges > 0 && hasActiveBoon(shooter.boons, 'duo_vanguard_breaker')) {
            hpBonusBps += 1_500;
          }
          if (hpBonusBps > 0) impactBonusBps += minInt(hpBonusBps, 3_500);
        }
        // `ham2_flamer_dragon_focus` (Point-Blank Dragon Core): static center flames (shotClass 1) gain +22%
        // against foes within 120 px of the muzzle, summed inside the same additive impact cap (never stacked
        // multiplicatively on raw damage, and still bounded by the Hades boss-part bucket below).
        if (
          s.weaponId === 'wpn_flamer' &&
          s.shotClass === 1 &&
          (s.hammerFlags & HAMMER_FLAG.FLAMER_DRAGON_FOCUS) !== 0 &&
          fxWithinRadius(s.originX, s.originY, e.x, e.y, FLAMER_POINT_BLANK_RADIUS_FX)
        ) {
          impactBonusBps += FLAMER_POINT_BLANK_BONUS_BPS;
        }
        if (impactBonusBps > 0) {
          dmg = scaleBps(dmg, BPS_ONE + minInt(impactBonusBps, 4_500));
        }
      }

      // Progressive pierce attenuation on hits beyond base weapon's innate pierce count.
      if (extraPierceDamageBps !== null && s.hitUids.length > basePierce) {
        dmg = scaleBps(dmg, extraPierceDamageBps);
      }

      let armored = false;
      const coreDmg = armoredCoreDamage(world, e, dmg, registry);
      if (coreDmg !== null) {
        // Armored core: `coreArmorMultBps` damage (NEVER bypassed by armorPenBps!) and pierce stops here.
        dmg = coreDmg;
        armored = true;
        s.pierceRemaining = 0;
      } else if (e.armorBps > 0) {
        let shotPenBps = s.armorPenBps;
        // `wpn_flame` Close Armor-Melt: hits within <= 96 px from shot origin gain 25% armorPenBps strictly on e.armorBps.
        if (
          s.weaponId === 'wpn_flame' &&
          !s.isWingman &&
          !s.isShrapnel &&
          fxWithinRadius(s.originX, s.originY, s.x, s.y, FLAME_ARMOR_MELT_RADIUS_FX)
        ) {
          shotPenBps = maxInt(shotPenBps, FLAME_ARMOR_MELT_PEN_BPS);
        }
        const effectiveArmor = effectiveEnemyArmorBps(e, shooter, shotPenBps);
        dmg = scaleBps(dmg, BPS_ONE - effectiveArmor);
      }
      // Stop pierce on any boss part so innate pierce shreds waves without double-hitting stacked turrets.
      if (e.bossPartId !== null) s.pierceRemaining = 0;

      // Full Hades build boss-part DPS ceiling (<= 2.0x base weapon DPS across Hammers + Boons + Duos + Swarm).
      if (e.bossPartId !== null && (shooter.boons.length > 0 || shooter.hammers.length > 0)) {
        const hadesBudget = scaleBps(baseWeaponDpsSub(weaponDef, shooter.weaponLevel), HADES_BOSS_CAP_BPS_SAFE);
        dmg = clampPerSecondBossBucket(
          world,
          shooter,
          HADES_BOSS_WINDOW_START_ID,
          HADES_BOSS_WINDOW_DMG_ID,
          hadesBudget,
          dmg,
        );
      }

      e.hpSub -= dmg;
      e.lastHitSource = s.isBombShrapnel ? 'bomb_shrapnel' : s.isWingman ? 'wingman' : 'shot';
      let buckshotCloseKill = false;
      const killed = e.hpSub <= 0;
      if (killed) {
        recordPilotKill(world, shooter);
        setPendingKillWeaponLevel(world, e.uid, s.isBombShrapnel ? 0 : s.weaponLevel);
        if (s.evolutionId === 'evol_spread_buckshot') {
          buckshotCloseKill = creditBuckshotCloseKill(world, shooter, e);
        }
      }
      s.hitUids.push(e.uid);
      const hit = pushEvent(world.events, 'enemy_hit', world.tick, s.pilot);
      if (hit !== null) {
        hit.armored = armored;
        hit.weapon = weaponDef.id;
        hit.xFx = s.x;
        hit.yFx = s.y;
        hit.chain = s.weaponLevel;
        hit.value = e.uid;
      }

      // `duo_thermobaric_payload`: Bomb Shrapnel ignites mini-napalm puddles on impact (air or ground).
      if (s.isBombShrapnel && e.bossPartId === null && hasActiveBoon(shooter.boons, 'duo_thermobaric_payload')) {
        const dur = 120 + napalmLingerExtraTicks(shooter, registry, 120);
        applySimpleBurn(world, e, s.pilot, 2_400, dur, false, 3_072);
        spawnOrRefreshNapalmZone(world, s.pilot, e.x, e.y, dur, 2_400, 3_072);
      }

      // `duo_cinder_drones`: Swarm pod shots ignite non-boss foes with Inferno burn DoT.
      if (isSwarmBoonShot && e.bossPartId === null && hasActiveBoon(shooter.boons, 'duo_cinder_drones')) {
        applySimpleBurn(world, e, s.pilot, 1_800, 180 + napalmLingerExtraTicks(shooter, registry, 180), false);
      }

      // Legacy Evolution on-hit procs.
      if (evolution !== undefined && !s.isWingman) {
        for (const behavior of evolution.behaviors) {
          switch (behavior.kind) {
            case 'burn':
              applyBurn(world, e, s, shooter, behavior, registry);
              break;
            case 'shrapnel':
              if (!s.isShrapnel) spawnFlakShrapnel(world, s, shooter, e.uid, dmg, behavior, registry);
              break;
            case 'splash': {
              const splashed = applySplash(world, s, shooter, e, scaleBps(dmg, behavior.splashBps), behavior, registry);
              const closeBlast = absInt(s.originY - s.y) <= BUCKSHOT_NEAR_FX;
              if (s.evolutionId === 'evol_spread_buckshot' && (closeBlast || buckshotCloseKill || splashed)) {
                const proc = pushEvent(world.events, 'evolution_proc', world.tick, s.pilot);
                if (proc !== null) {
                  proc.kind = 'buckshot';
                  proc.weapon = s.weaponId;
                  proc.xFx = e.x;
                  proc.yFx = e.y;
                }
              }
              break;
            }
            case 'arc':
              if (!s.isArc) applyArc(world, s, shooter, e, dmg, behavior, registry, arcBoltsThisTick);
              break;
            default:
              break;
          }
        }
      }

      // v0.4 Weapon Hammer & Boon on-hit procs.
      if (!s.isWingman && !s.isShrapnel) {
        // Inferno Cinder Shots Boon: primary/secondary hits ignite non-boss foes.
        const cinderDps = getActiveBoonValue(shooter.boons, 'boon_inferno_cinder_shots');
        if (cinderDps > 0 && e.bossPartId === null) {
          applySimpleBurn(world, e, s.pilot, cinderDps, 180 + napalmLingerExtraTicks(shooter, registry, 180), false);
        }

        // `ham1_flame_napalm`: Shark Fire plumes ignite non-boss foes + ground napalm zones.
        if ((s.hammerFlags & HAMMER_FLAG.FLAME_NAPALM) !== 0 && e.bossPartId === null) {
          const napalmDps = 2_400 + (s.weaponLevel - 1) * 900;
          const dur = 180 + napalmLingerExtraTicks(shooter, registry, 180);
          const rad =
            (s.hammerFlags & HAMMER_FLAG.FLAME_NAPALM_LINGER) !== 0
              ? scaleBps(NAPALM_RADIUS_FX, 15_000)
              : NAPALM_RADIUS_FX;
          applySimpleBurn(world, e, s.pilot, napalmDps, dur, true, rad);
        } else if ((s.hammerFlags & HAMMER_FLAG.FLAME_NAPALM_LINGER) !== 0 && e.bossPartId === null) {
          // `ham2_flame_napalm_linger`: spawn compact 80t molten slag patch even without Napalm #1.
          const slagDps = 1_600 + (s.weaponLevel - 1) * 400;
          spawnOrRefreshNapalmZone(world, s.pilot, e.x, e.y, 80, slagDps, 3_072);
        }

        // `ham2_flame_wildfire`: hitting an already-burning non-boss leaps 180t burn to nearest on-screen non-boss within 44 px.
        if ((s.hammerFlags & HAMMER_FLAG.FLAME_WILDFIRE) !== 0 && e.bossPartId === null && wasBurning) {
          spreadWildfireBurn(world, s, shooter, e, registry, wildfireArcsThisTick);
        }

        // `ham1_spread_flak`: 3-shard forward flak burst (non-boss).
        if ((s.hammerFlags & HAMMER_FLAG.SPREAD_FLAK) !== 0) {
          spawnFlakShrapnel(
            world,
            s,
            shooter,
            e.uid,
            dmg,
            { kind: 'shrapnel', count: 3, spreadAng: 96, damageBps: 400 },
            registry,
          );
        }

        // `ham2_spread_shrapnel_fuse`: 2 non-boss micro-splinters.
        if ((s.hammerFlags & HAMMER_FLAG.SPREAD_SHRAPNEL_FUSE) !== 0) {
          spawnRadialMicroShards(world, s, e.x, e.y, 2, scaleBps(dmg, 1_500), 1_536, e.uid);
        }

        // `ham1_spread_buckshot`: 16 px non-boss splash on first contact only (zero piercing double-dip).
        if ((s.hammerFlags & HAMMER_FLAG.SPREAD_BUCKSHOT) !== 0 && s.hitUids.length === 1) {
          applyNonBossAoePulse(
            world,
            shooter,
            e.x,
            e.y,
            4_096,
            scaleBps(dmg, 2_000),
            'splash',
            registry,
            e.uid,
            'buckshot_blast',
            s.weaponLevel,
            s.hitUids,
          );
        }

        // `ham1_beam_arc`: Arc-Chain Laser (<= 1 boss-part hop @ 12%, shared MAX_ARC_BOLTS_PER_PILOT = 6).
        if ((s.hammerFlags & HAMMER_FLAG.BEAM_ARC) !== 0 && !s.isArc) {
          applyArc(
            world,
            s,
            shooter,
            e,
            dmg,
            { kind: 'arc', chainTargets: 2, chainRangeFx: 14_336, chainBps: 600 },
            registry,
            arcBoltsThisTick,
          );
        }

        // `ham1_seeker_breach`: Heavy Cruise Seekers (shotClass 3) and every Lv 1-2 volley seeker passively splash (18 px non-boss).
        if (
          (s.hammerFlags & HAMMER_FLAG.SEEKER_BREACH) !== 0 &&
          !s.isShrapnel &&
          !s.isWingman &&
          s.turnRateAng > 0 &&
          (s.shotClass === 3 || s.weaponLevel <= 2)
        ) {
          applyNonBossAoePulse(
            world,
            shooter,
            e.x,
            e.y,
            SEEKER_BREACH_SPLASH_RADIUS_FX,
            scaleBps(dmg, 2_500),
            'splash',
            registry,
            e.uid,
            'breach_blast',
            s.weaponLevel,
            s.hitUids,
          );
        }

        // `ham2_seeker_proximity_fuse`: 18 px non-boss AoE blast on seeker hit.
        if ((s.hammerFlags & HAMMER_FLAG.SEEKER_PROXIMITY_FUSE) !== 0 && s.turnRateAng > 0) {
          applyNonBossAoePulse(
            world,
            shooter,
            e.x,
            e.y,
            SEEKER_PROXIMITY_RADIUS_FX,
            scaleBps(dmg, 3_000),
            'splash',
            registry,
            e.uid,
            'breach_blast',
            s.weaponLevel,
            s.hitUids,
          );
        }

        // `ham1_flamer_crown_nova`: 26 px non-boss thermal splash on first contact (throttled per shot & pilot tick).
        if (
          (s.hammerFlags & HAMMER_FLAG.FLAMER_CROWN_NOVA) !== 0 &&
          s.hitUids.length === 1 &&
          !crownNovaUsedThisTick[s.pilot]
        ) {
          if (
            applyNonBossAoePulse(
              world,
              shooter,
              s.x,
              s.y,
              FLAMER_CROWN_NOVA_RADIUS_FX,
              scaleBps(dmg, 2_000),
              'splash',
              registry,
              e.uid,
              'inferno_blast',
              s.weaponLevel,
              s.hitUids,
            )
          ) {
            crownNovaUsedThisTick[s.pilot] = true;
          }
        }

        // `ham2_flamer_scorch_trail`: sweeping flank hits (`shotClass === 2`) apply 24 HP/s burn for 180t to non-boss foes.
        if ((s.hammerFlags & HAMMER_FLAG.FLAMER_SCORCH_TRAIL) !== 0 && s.shotClass === 2 && e.bossPartId === null) {
          applySimpleBurn(world, e, s.pilot, 2_400, 180 + napalmLingerExtraTicks(shooter, registry, 180), false);
        }

        // `ham2_flamer_solar_crown`: every 8th volley Supernova Crown detonates 30% non-boss splash on first contact only.
        if ((s.hammerFlags & HAMMER_FLAG.FLAMER_SOLAR_CROWN) !== 0 && s.isSuperCrown && s.hitUids.length === 1) {
          applyNonBossAoePulse(
            world,
            shooter,
            e.x,
            e.y,
            FLAMER_SOLAR_CROWN_RADIUS_FX,
            scaleBps(dmg, 3_000),
            'splash',
            registry,
            e.uid,
            'inferno_blast',
            s.weaponLevel,
            s.hitUids,
          );
        }

        // Volt `boon_volt_static_arc`: every 6th volley (tagged by `HAMMER_FLAG.STATIC_ARC_VOLLEY`) forks lightning bolt (<= 12% boss cap, shared 6-bolt cap).
        const staticArcBps = getActiveBoonValue(shooter.boons, 'boon_volt_static_arc');
        if (
          staticArcBps > 0 &&
          !s.isArc &&
          !staticArcUsedThisTick[s.pilot] &&
          (s.hammerFlags & HAMMER_FLAG.STATIC_ARC_VOLLEY) !== 0
        ) {
          staticArcUsedThisTick[s.pilot] = true;
          applyArc(
            world,
            s,
            shooter,
            e,
            dmg,
            { kind: 'arc', chainTargets: 1, chainRangeFx: 14_336, chainBps: minInt(staticArcBps, ARC_BOSS_PART_MAX_BPS) },
            registry,
            arcBoltsThisTick,
          );
        }

        // On-kill Hammer #2 procs (non-boss targets).
        if (killed && e.bossPartId === null) {
          if ((s.hammerFlags & HAMMER_FLAG.FLAME_CINDER_BURST) !== 0 && fxWithinRadius(shooter.x, shooter.y, e.x, e.y, 32_768)) {
            spawnRadialMicroShards(world, s, e.x, e.y, 6, scaleBps(dmg, 2_000), 1_536, e.uid);
          }
          if ((s.hammerFlags & HAMMER_FLAG.BEAM_PRISM_NOVA) !== 0) {
            spawnRadialMicroShards(world, s, e.x, e.y, 4, scaleBps(dmg, 2_500), 2_048, e.uid);
          }
          if ((s.hammerFlags & HAMMER_FLAG.SEEKER_SWARM_ECHO) !== 0) {
            spawnReboundSeeker(world, shooter, e.x, e.y, e.uid, scaleBps(dmg, 5_000));
          }
        }
      }

      const shotSpent = spendPierce(s);
      if (
        !shotSpent &&
        (s.evolutionId === 'evol_beam_pierce' ||
          (s.hammerFlags & (HAMMER_FLAG.BEAM_RAILBEAM | HAMMER_FLAG.BEAM_OVERPIERCE)) !== 0)
      ) {
        const proc = pushEvent(world.events, 'evolution_proc', world.tick, s.pilot);
        if (proc !== null) {
          proc.kind = 'rail_pierce';
          proc.weapon = weaponDef.id;
          proc.xFx = s.x;
          proc.yFx = s.y;
        }
      }
      if (shotSpent) break;
    }
  }
}

function stepHazardsAndBurn(world: WorldState, registry: ContentRegistry): void {
  const enemies = world.pools.enemies;
  // Scroll active ground napalm zones with terrain and refresh per-enemy burn (max DPS wins, never stacked).
  for (const h of world.pools.hazards) {
    if (!h.active) continue;
    if (h.kind === 'napalm') {
      if (h.remainingTicks < h.maxTicks) h.y += world.timeline.scrollSpeedFx;
      const zonePilot: 0 | 1 = h.pilot === 1 ? 1 : 0;
      for (const e of enemies) {
        if (!e.active || e.hpSub <= 0 || e.layer !== 'ground' || e.bossPartId !== null || !e.shutterOpen) continue;
        if (!fxWithinRadius(h.x, h.y, e.x, e.y, h.radiusFx + e.radiusFx)) continue;
        if (e.burnTicks <= 0 || h.damageSub > e.burnDpsSub) {
          e.burnDpsSub = h.damageSub;
          e.burnPilot = zonePilot;
        }
        if (h.remainingTicks > e.burnTicks) e.burnTicks = h.remainingTicks;
      }
      continue;
    }
    // Swap shockwaves are created in Step 1 and already counted down once by now,
    // so exactly one elapsed tick identifies their spawn tick.
    if (h.kind === 'swap_shockwave' && h.maxTicks - h.remainingTicks === 1) {
      const pilot = h.pilot === 1 ? world.players[1] : world.players[0];
      for (const e of enemies) {
        if (e.active && e.hpSub > 0 && fxWithinRadius(h.x, h.y, e.x, e.y, h.radiusFx)) {
          const res = secondaryDamage(world, e, h.damageSub, 'shockwave', registry, pilot);
          if (res.applied && e.hpSub <= 0) recordPilotKill(world, pilot);
        }
      }
    }
  }

  for (const e of enemies) {
    if (!e.active || e.hpSub <= 0 || e.burnTicks <= 0) continue;
    if (e.bossPartId !== null) {
      e.burnTicks = 0;
      e.burnDpsSub = 0;
      continue;
    }
    if (!e.shutterOpen) {
      e.burnTicks -= 1;
      if (e.burnTicks <= 0) e.burnDpsSub = 0;
      continue;
    }
    const burner = at(world.players, e.burnPilot);
    let burnDmg = divTrunc(e.burnDpsSub, TICK_HZ);
    if (e.armorBps > 0) {
      const effectiveArmor = effectiveEnemyArmorBps(e, burner, 0);
      burnDmg = scaleBps(burnDmg, BPS_ONE - effectiveArmor);
    }
    e.hpSub -= burnDmg;
    e.lastHitSource = 'burn';
    e.burnTicks -= 1;
    if (e.burnTicks <= 0) e.burnDpsSub = 0;
    if (e.hpSub <= 0) {
      recordPilotKill(world, burner);
      setPendingKillWeaponLevel(world, e.uid, 0);
    }
  }
}

function hasOtherLivingOrDormantCore(world: WorldState, deadCoreUid: number, registry: ContentRegistry): boolean {
  const boss = world.boss;
  const enemies = world.pools.enemies;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(enemies, i);
    if (slot.active && slot.bossPartId !== null && slot.uid !== deadCoreUid && isBossCoreUid(boss, slot.uid) && slot.hpSub > 0) {
      return true;
    }
  }
  const bossDef = boss.bossId === null ? undefined : registry.bosses[boss.bossId];
  if (bossDef !== undefined) {
    for (const part of bossDef.parts) {
      if (part.role === 'core' && (part.activeFromPhase ?? 0) > boss.phaseIndex) return true;
    }
  }
  return false;
}

function refreshKillSurgeChainGrace(world: WorldState, p: PlayerState): void {
  const expiresTick = world.tick + KILL_SURGE_CHAIN_GRACE_TICKS;
  for (const c of p.beamGrazeCooldowns) {
    if (c.beamId === KILL_SURGE_CHAIN_GRACE_ID) {
      c.expiresTick = expiresTick;
      return;
    }
  }
  p.beamGrazeCooldowns.push({ beamId: KILL_SURGE_CHAIN_GRACE_ID, expiresTick });
}

function creditKillCapacitorAndGrace(world: WorldState, capacitorValue: number, registry: ContentRegistry): void {
  for (const pl of world.players) {
    if (!pl.active) continue;
    const beh = shieldCoreBehavior(pl, registry);
    let killBonusBps = beh?.kind === 'kill_surge' ? beh.killBonusBps : 0;
    killBonusBps += getActiveBoonValue(pl.boons, 'boon_volt_kill_surge');
    creditCapacitor(world, pl, capacitorValue, 'kill', killBonusBps);
    if (pl.status === 'Alive' && beh?.kind === 'kill_surge' && beh.refreshesChainGrace) {
      refreshKillSurgeChainGrace(world, pl);
    }
  }
}

function hardpointSalvagePayout(world: WorldState, baseSalvage: number, registry: ContentRegistry): number {
  let bonusBps = 0;
  for (const pl of world.players) {
    if (!pl.active) continue;
    if (pl.retrofits.includes('rf_dismantle_specialist')) {
      const beh = registry.retrofits.rf_dismantle_specialist.behavior;
      bonusBps = maxInt(bonusBps, beh?.kind === 'dismantle_specialist' ? beh.hardpointSalvageBps : 2_500);
    }
    if (hasActiveBoon(pl.boons, 'boon_ballistics_dismantle_payday')) {
      bonusBps = maxInt(bonusBps, DISMANTLE_PAYDAY_SALVAGE_BPS);
    }
  }
  return bonusBps > 0 ? scaleBps(baseSalvage, BPS_ONE + bonusBps) : baseSalvage;
}

function isBossDyingThisTick(world: WorldState, registry: ContentRegistry): boolean {
  const boss = world.boss;
  if (boss.defeated || boss.timedOut) return true;
  if (!boss.active || boss.bossId === null) return false;
  const bossDef = registry.bosses[boss.bossId];
  if (bossDef === undefined) return false;
  let totalCoreDefs = 0;
  for (const part of bossDef.parts) {
    if (part.role === 'core') {
      totalCoreDefs += 1;
      if ((part.activeFromPhase ?? 0) > boss.phaseIndex) return false;
    }
  }
  if (totalCoreDefs === 0 || boss.coreUids.length < totalCoreDefs) return false;
  const enemies = world.pools.enemies;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(enemies, i);
    if (slot.active && slot.bossPartId !== null && isBossCoreUid(boss, slot.uid) && slot.hpSub > 0) {
      return false;
    }
  }
  return true;
}

/**
 * Spawns one Threat Rank >= 2 close-range-safe revenge bullet obeying ALL 7 Hard Safeguards:
 *  1. Standard recyclable bullet (`isBoss: false`, `ordnanceKind: 'none'`, `grazeEligible: true`, `speedFx <= 410`).
 *  2. Caller enforces world-global `<= 4` revenge bullets per tick.
 *  3. Suppressed for `'bomb'`, `'bomb_shrapnel'`, `'arc'`, and `'ram'` kills (`lastHitSource`).
 *  4. Suppressed during `sectorClearInvuln` (`sectorClearGraceTicks > 0`).
 *  5. Universal `r < 48 px` distance backstop from ANY active alive player.
 *  6. Never spawned by boss parts (`bossPartId === null`) or during boss death purge.
 */
function trySpawnRevengeBullet(world: WorldState, e: EnemySlot): boolean {
  if (e.bossPartId !== null) return false;
  if (world.timeline.sectorClearInvuln || world.timeline.sectorClearGraceTicks > 0) return false;
  if (
    e.lastHitSource === 'bomb' ||
    e.lastHitSource === 'bomb_shrapnel' ||
    e.lastHitSource === 'arc' ||
    e.lastHitSource === 'ram'
  ) {
    return false;
  }
  if (e.x < 0 || e.x > PLAYFIELD_W_FX || e.y < 0 || e.y > PLAYFIELD_H_FX) return false;

  let target: PlayerState | null = null;
  let bestDistSq = 0;
  for (const pl of world.players) {
    if (!pl.active || pl.status !== 'Alive') continue;
    // Universal r < 48 px distance backstop protects Shark Fire, Buckshot, and shielded ramming.
    if (fxWithinRadius(e.x, e.y, pl.x, pl.y, REVENGE_MIN_PLAYER_DIST_FX - 1)) return false;
    const dx = pl.x - e.x;
    const dy = pl.y - e.y;
    const dSq = dx * dx + dy * dy;
    if (target === null || dSq < bestDistSq) {
      target = pl;
      bestDistSq = dSq;
    }
  }
  if (target === null) return false;

  const idx = allocEnemyBullet(world);
  if (idx === -1) return false;
  const b = at(world.pools.enemyBullets, idx);
  const vel = fxAimVelocity(target.x - e.x, target.y - e.y, REVENGE_BULLET_SPEED_FX);
  b.x = e.x;
  b.y = e.y;
  b.vx = vel.vx;
  b.vy = vel.vy;
  b.radiusFx = REVENGE_BULLET_RADIUS_FX;
  b.lengthFx = 0;
  b.damageSub = REVENGE_BULLET_DAMAGE_SUB;
  b.shape = 'orb';
  b.ordnanceKind = 'none';
  b.sourceEnemyUid = e.uid;
  b.isBoss = false;
  b.isBeam = false;
  b.logicalBeamId = -1;
  b.telegraphTicks = 0;
  b.grazeEligible = true;
  b.maxAgeTicks = REVENGE_BULLET_MAX_AGE_TICKS;
  b.angleAng = fxAtan2(target.y - e.y, target.x - e.x) & (FULL_TURN_ANG - 1);
  return true;
}

/** Drops a `GuaranteedDropKind`: `medal_cache` fans out as a 5-medal arc, everything else as one pickup. */
function spawnGuaranteedDrop(world: WorldState, drop: GuaranteedDropKind, x: number, y: number): void {
  if (drop === 'medal_cache') {
    for (const [dx, dy] of MEDAL_CACHE_ARC_OFFSETS) {
      const mx = clampInt(x + dx, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX);
      const my = clampInt(y + dy, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX);
      spawnPickup(world, 'medal', mx, my, 0);
    }
    return;
  }
  spawnPickup(world, drop, x, y, 0);
}

/**
 * Sympathetic detonation of every mount still welded to hull `parent`: the pod pays its own score, Salvage,
 * Capacitor, drops and explosion, but is never a pilot kill and never touches boss hardpoint accounting.
 */
function cascadeDestroyLinkedTurrets(world: WorldState, parent: EnemySlot, registry: ContentRegistry): void {
  const enemies = world.pools.enemies;
  for (let j = 0; j < enemies.length; j++) {
    const turret = at(enemies, j);
    if (!turret.active || turret.bossPartId !== null || turret.parentEnemyUid !== parent.uid) continue;
    cancelBeamsForSource(world, turret.uid);
    takePendingKillWeaponLevel(world, turret.uid);
    if (!turret.coopOnly) addScaledSalvage(world, turret.salvageValue);
    addScore(world, turret.score);
    if (turret.lastHitSource !== 'ram') {
      creditKillCapacitorAndGrace(world, turret.capacitorValue, registry);
    }
    if (turret.guaranteedDrop !== null) spawnGuaranteedDrop(world, turret.guaranteedDrop, turret.x, turret.y);
    for (let m = 0; m < turret.medalCount; m++) spawnPickup(world, 'medal', turret.x, turret.y, 0);
    const ev = pushEvent(world.events, 'enemy_destroyed', world.tick);
    if (ev !== null) {
      ev.size = turret.explosionSize;
      ev.kind = turret.layer;
      ev.xFx = turret.x;
      ev.yFx = turret.y;
    }
    freeSlot(enemies, j);
  }
}

function settleKills(world: WorldState, registry: ContentRegistry): void {
  const enemies = world.pools.enemies;
  const boss = world.boss;
  let brokenGroupsMask = 0;
  let brokenGroupsOverflow: number[] | null = null;
  const revengeEnabled =
    getThreatRankDef(world.rules.threatRank).revengeBullets &&
    !world.timeline.sectorClearInvuln &&
    world.timeline.sectorClearGraceTicks === 0 &&
    !isBossDyingThisTick(world, registry);
  let revengeSpawnedThisTick = 0;
  // Fixpoint sweep: a death-AoE (Scorched Detonation / Thermal Purge) can drop a lower-index enemy to 0 HP after
  // this pass has already gone past it. Re-sweep while any slot was freed so every kill settles on this very tick
  // (bounded by the pool size: every further pass frees at least one slot, or is the last one).
  let settledAny = true;
  for (let pass = 0; settledAny && pass < enemies.length; pass++) {
    settledAny = false;
    for (let i = 0; i < enemies.length; i++) {
      const e = at(enemies, i);
      if (!e.active || e.hpSub > 0) continue;

      if (e.bossPartId !== null && isBossCoreUid(boss, e.uid)) {
        // Leave the final core to `settleBossOutcome`; retire non-final cores in multi-core bosses
        // without ever counting a core as a dismantled hardpoint.
        if (!hasOtherLivingOrDormantCore(world, e.uid, registry)) {
          takePendingKillWeaponLevel(world, e.uid);
          continue;
        }
        const killWeaponLevel = takePendingKillWeaponLevel(world, e.uid);
        cancelBeamsForSource(world, e.uid);
        if (e.lastHitSource !== 'ram') {
          creditKillCapacitorAndGrace(world, e.capacitorValue, registry);
        }
        const ev = pushEvent(world.events, 'enemy_destroyed', world.tick);
        if (ev !== null) {
          ev.size = 'large';
          ev.kind = e.layer;
          ev.xFx = e.x;
          ev.yFx = e.y;
          ev.chain = killWeaponLevel;
        }
        freeSlot(enemies, i);
        settledAny = true;
        if (boss.coreUid === e.uid) {
          boss.coreUid = -1;
          for (let j = 0; j < BOSS_RESERVED_SLOTS; j++) {
            const other = at(enemies, j);
            if (other.active && other.bossPartId !== null && isBossCoreUid(boss, other.uid) && other.hpSub > 0) {
              boss.coreUid = other.uid;
              break;
            }
          }
        }
        continue;
      }

      if (e.bossPartId !== null) {
        takePendingKillWeaponLevel(world, e.uid);
        cancelBeamsForSource(world, e.uid);
        const destroyedGroup = e.stateParam;
        boss.destroyedHardpoints += 1;
        addSalvage(world, hardpointSalvagePayout(world, e.salvageValue, registry));
        const bossDef = boss.bossId === null ? undefined : registry.bosses[boss.bossId];
        const part = bossDef === undefined ? undefined : bossDef.parts.find((candidate) => candidate.id === e.bossPartId);
        addFragmentProgress(world, part === undefined ? 0 : part.fragmentProgress);
        addScore(world, BOSS_HARDPOINT_SCORE);
        if (e.lastHitSource !== 'ram') {
          creditKillCapacitorAndGrace(world, e.capacitorValue, registry);
        }
        const ev = pushEvent(world.events, 'boss_hardpoint_destroyed', world.tick);
        if (ev !== null) {
          ev.xFx = e.x;
          ev.yFx = e.y;
        }
        freeSlot(enemies, i);
        settledAny = true;
        let remainingInGroup = 0;
        for (let j = 0; j < BOSS_RESERVED_SLOTS; j++) {
          const part2 = at(enemies, j);
          if (
            part2.active &&
            part2.bossPartId !== null &&
            !isBossCoreUid(boss, part2.uid) &&
            part2.hpSub > 0 &&
            part2.stateParam === destroyedGroup
          ) {
            remainingInGroup += 1;
          }
        }
        // Do not emit `boss_armor_broken` while dormant staged hardpoints remain in the same armorGroup,
        // or when the destroyed armorGroup guards no core part (e.g. standalone rear turrets in armorGroup 1).
        let groupGuardsCore = false;
        if (bossDef !== undefined) {
          for (const candidate of bossDef.parts) {
            if (candidate.armorGroup !== destroyedGroup) continue;
            if (candidate.role === 'core') {
              groupGuardsCore = true;
            } else if ((candidate.activeFromPhase ?? 0) > boss.phaseIndex) {
              remainingInGroup += 1;
            }
          }
        }
        if (remainingInGroup === 0 && groupGuardsCore) {
          let alreadyEmitted = false;
          if (destroyedGroup >= 0 && destroyedGroup < 31) {
            const bit = 1 << destroyedGroup;
            if ((brokenGroupsMask & bit) !== 0) {
              alreadyEmitted = true;
            } else {
              brokenGroupsMask |= bit;
            }
          } else {
            if (brokenGroupsOverflow === null) brokenGroupsOverflow = [];
            if (brokenGroupsOverflow.includes(destroyedGroup)) {
              alreadyEmitted = true;
            } else {
              brokenGroupsOverflow.push(destroyedGroup);
            }
          }
          if (!alreadyEmitted) {
            const broken = pushEvent(world.events, 'boss_armor_broken', world.tick);
            if (broken !== null) {
              broken.xFx = boss.x;
              broken.yFx = boss.y;
              broken.value = destroyedGroup;
            }
          }
        }
        continue;
      }

      cancelBeamsForSource(world, e.uid);
      if (!e.coopOnly) addScaledSalvage(world, e.salvageValue);
      addScore(world, e.score);
      // Ram kills (`lastHitSource === 'ram'`) credit 0 Capacitor to ANY pilot (1P or 2P).
      if (e.lastHitSource !== 'ram') {
        creditKillCapacitorAndGrace(world, e.capacitorValue, registry);
      }
      // Inferno Boons on regular enemy death: Scorched Detonation (burning kill AoE) & Thermal Purge (melts Cryo chill + flare).
      const wasBurningAtDeath = e.burnTicks > 0 || e.lastHitSource === 'burn';
      for (const pl of world.players) {
        if (!pl.active || pl.status !== 'Alive') continue;
        if (wasBurningAtDeath) {
          const scorchDmg = getActiveBoonValue(pl.boons, 'boon_inferno_scorched_detonation');
          if (scorchDmg > 0) {
            applyNonBossAoePulse(world, pl, e.x, e.y, SCORCHED_DETONATION_RADIUS_FX, scorchDmg, 'splash', registry, e.uid, 'inferno_blast');
          }
        }
        const purgeDmg = getActiveBoonValue(pl.boons, 'boon_inferno_thermal_purge');
        if (purgeDmg > 0 && (wasBurningAtDeath || pl.chillTicks > 0)) {
          pl.chillTicks = 0;
          pl.chillCdAccumBps = 0;
          applyNonBossAoePulse(world, pl, pl.x, pl.y, THERMAL_PURGE_RADIUS_FX, purgeDmg, 'splash', registry, e.uid, 'inferno_blast');
        }
      }
      if (e.guaranteedDrop !== null) spawnGuaranteedDrop(world, e.guaranteedDrop, e.x, e.y);
      for (let m = 0; m < e.medalCount; m++) spawnPickup(world, 'medal', e.x, e.y, 0);
      if (revengeEnabled && revengeSpawnedThisTick < REVENGE_MAX_PER_TICK) {
        if (trySpawnRevengeBullet(world, e)) revengeSpawnedThisTick += 1;
      }
      const killWeaponLevel = takePendingKillWeaponLevel(world, e.uid);
      const ev = pushEvent(world.events, 'enemy_destroyed', world.tick);
      if (ev !== null) {
        ev.size = e.explosionSize;
        ev.kind = e.layer;
        ev.xFx = e.x;
        ev.yFx = e.y;
        ev.chain = killWeaponLevel;
      }
      // v0.6 Squadron-Wipe Bonus: the last member of a fully spawned formation to fall with zero escapes banks
      // the bonus and drops the wave's `formationBonusDrop` right here.
      if (e.formationId > 0 && recordFormationKill(world.timeline, e.formationId)) {
        addScore(world, SQUADRON_WIPE_BONUS_SCORE);
        spawnGuaranteedDrop(world, e.formationDrop ?? 'medal_cache', e.x, e.y);
        const wiped = pushEvent(world.events, 'squadron_wiped', world.tick);
        if (wiped !== null) {
          wiped.xFx = e.x;
          wiped.yFx = e.y;
          wiped.value = SQUADRON_WIPE_BONUS_SCORE;
        }
      }
      freeSlot(enemies, i);
      settledAny = true;
      // Linked turret mounts detonate with their hull.
      cascadeDestroyLinkedTurrets(world, e, registry);
    }
  }
}

export function stepPlayerDamageAndKills(world: WorldState, registry: ContentRegistry): void {
  stepOrdnanceIntercepts(world, registry);
  stepShotsVsEnemies(world, registry);
  stepHazardsAndBurn(world, registry);
  settleKills(world, registry);
}
