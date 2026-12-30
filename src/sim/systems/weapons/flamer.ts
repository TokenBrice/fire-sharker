/**
 * Fire Sharker Overhauls v4 — `wpn_flamer` (MK-I Fire Shark) Overhaul behaviors (docs/plans/overhauls-v4.md §3; the
 * bonuses of overhauls-v3.md §4). No card lowers the plain weapon (v4 §2).
 *
 *   DRAGON (Focus) I Dragon Core: focused, the flank tendrils stop sweeping and fuse forward into the core lanes (+1
 *         pierce, +40% stage damage, 360 px flank reach). Releasing Focus restores the sweep on the next volley → II
 *         Dragon Lance: the fused lanes pierce 40% of armor and hit +40% within 120 px of the muzzle → III Dragon
 *         Breath: after 60 ticks of Focus (cumulative: releasing Focus pauses the charge and the surge cycle, it never
 *         resets them), a 90-tick surge (every tendril ×3, wider, cutting ordnance, plus a burning furnace wall at the
 *         flame front), repeating every 150 focused ticks.
 *   HYDRA (Flight) I Hydra Steering: flanks reach 25% farther, sweep a 50% wider arc and lean against the strafe → II
 *         Wide Wings: the sweep widens up to +20° with speed and the flank roots leave a 90-tick fire trail that burns
 *         air and ground → III Fire-Ring Whirls: 6 orbiting fireballs that cut ordnance and stream behind the moving
 *         plane as a heavy wake (double hits), firing forward embers every 24 ticks.
 *   NOVA (Role) I White-Hot: 360 ticks after a bomb the flames sweep 50% wider, run +50%, +1 pierce and cut
 *         ordnance → II Recycler: primary boss hits earn fragments, White-Hot primary kills refill 3× (one bomb per window)
 *         → III Solar Flare: White-Hot lasts 480 ticks plus up to 240 from kills. Bombs plant a 240-tick anchor that pulses fire,
 *         pulls pickups and lends the partner's shots that cross it +50% on stage enemies.
 *
 * Stage damage: every card multiplier above lands in `hitDamageSub` on non-boss targets only (hit time). Boss parts
 * take their Overhaul damage only through the two-state calibration (D-076): each primary is stamped at fire time
 * with its condition level (`conditionStamp`: the swing-weighted mean of the owned cards' conditions — focused for
 * Dragon Core, inside a surge for Dragon Breath, plane speed for HYDRA, White-Hot for NOVA), and `bossConditionBps`
 * adds Dragon Lance's share at hit time when a focused lane strikes within 260 px. `bossVolleyExpectation` models the
 * geometry only (fused lanes, surge width, the flank sweep on its live angle lattice), so no condition is modelled
 * twice; each primary also carries its volley's shape (`volleyStamp`: the sweep arc Hydra, Wide Wings' speed and
 * White-Hot widened, Hydra's lean, White-Hot's wider flanks) so `E` models the volley that really flew. Trails,
 * fireballs, anchors, the furnace wall and the Solar partner bonus never touch boss parts.
 *
 * regs: 0 = plane x last tick (Fx), 1 = plane y last tick (Fx; 0/0 = unset), 2 = eased plane velocity (packed
 *       `vx + 4096 + (vy + 4096) × 8192`, Fx/tick), 3 = White-Hot expiry tick (0 = never; hit-stop slides
 *       it, see `slideTimestampDuringHitStop`), 4 = Recycler fragments paid
 *       this window + Dragon Breath charge + Solar Flare extension (see `REG_RECYCLED`), 5..7 = Wide Wings trail ring
 *       (packed px points, 0 = empty; slot `(tick / 30) % 3`).
 */
import { getWeaponTier, type ProjectileEmitterDef, type WeaponTierDef } from '@content/types';
import type { OverhaulParams, WeaponUpgradeId } from '@content/weaponUpgrades';
import { BPS_ONE, GAUGE_FULL, PLAYFIELD_H_FX, TICK_HZ } from '@sim/constants';
import { absInt, clampInt, divTrunc, fxCos, fxMul, fxSin, intSqrt, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import { effectiveBombStockCap } from '@sim/state/pilotStats';
import type { EnemySlot } from '@sim/state/pools';
import type { WorldState } from '@sim/state/world';
import { addBombFragments } from '../capacitor';
import {
  FAMILY_FLIGHT,
  FAMILY_FOCUS,
  FAMILY_ROLE,
  SEGMENT_FLAG,
  SHOT_BEHAVIOR,
  ANCHOR_STATE,
  VOLLEY_FLAG,
  cardBossFloorDeltaBps,
  cardBossPeakDeltaBps,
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
  closeRampConditionBps,
  closeRampDamageBps,
  countPilotOrbiters,
  emitTierVolley,
  laneCenterReachFx,
  laneHitsTarget,
  plantOrRefreshAnchor,
  spawnOrbiter,
  spawnShotAt,
  sweepLaneHitBps,
  syncOrStepPilotOrbiters,
  runwayLocked,
  tierTotalDmgSub,
} from './shared';

const ANGLE_UP = 768;
const ANGLE_MASK = 1023;
/** Zero-allocation card id table (`familyIndex * 3 + rank - 1`). */
const CARD_IDS: readonly WeaponUpgradeId[] = [
  'wu_flamer_dragon_1',
  'wu_flamer_dragon_2',
  'wu_flamer_dragon_3',
  'wu_flamer_hydra_1',
  'wu_flamer_hydra_2',
  'wu_flamer_hydra_3',
  'wu_flamer_nova_1',
  'wu_flamer_nova_2',
  'wu_flamer_nova_3',
];

/** Local volley flags (above the shared `VOLLEY_FLAG` bits; read only by `tagPrimary`). */
const FLAG_FUSED = 16;
const FLAG_BREATH = 32;
const FLAG_WHITE_HOT = 64;
const FLAG_STEER = 128;

/** Dragon Core: fused lanes hit stage enemies +40%. */
const DRAGON_CORE_DAMAGE_BPS = 14_000;
/** Dragon Lance armor pen default (its close-range ramp lives on the card). */
const DRAGON_LANCE_ARMOR_PEN_BPS = 4_000;
/** Dragon Breath: 1 s of Focus to charge, 1.5 s surge, 2.5 s cycle; surged tendrils ×3 on stage enemies. */
const BREATH_HOLD_TICKS = 60;
const BREATH_WALL_TICKS = 90;
const BREATH_PERIOD_TICKS = 150;
const BREATH_DAMAGE_BPS = 30_000;
/** Surged tendrils are 4 px wider during the furnace wall. */
const BREATH_SURGE_WIDTH_FX = 1_024;
/** Furnace wall: 112 px ahead of the plane, ±56 px wide, 8 px half-thickness; burns every 6 ticks for 25% of a volley. */
const BREATH_WALL_AHEAD_FX = 28_672;
const BREATH_WALL_HALF_SPAN_FX = 14_336;
const BREATH_WALL_HALF_WIDTH_FX = 2_048;
const BREATH_WALL_BURN_EVERY = 6;
const BREATH_WALL_DAMAGE_BPS = 2_500;
/** Hydra defaults: +25% reach, steer lean (20°), +50% sweep arc, Wide Wings +20° at full speed. */
const HYDRA_RANGE_BPS = 12_500;
const HYDRA_STEER_MAX_ANG = 57;
const HYDRA_ARC_BONUS_ANG = 47;
const WIDE_WINGS_SPEED_ARC_ANG = 57;
/** Trail sampling: 3 points every 30 ticks = a 90-tick trail. */
const TRAIL_SAMPLE_TICKS = 30;
const TRAIL_SLOTS = 3;
const TRAIL_REG0 = 5;
/** Trail burn half-width covers both flank roots (±8 px). */
const TRAIL_HALF_WIDTH_PX = 12;
const TRAIL_BURN_EVERY = 4;
const TRAIL_BURN_DPS_SUB = 12_000;
const TRAIL_BURN_TICKS = 90;
/** Packed px points: `1 + (x + 64) + (y + 64) × 512`, both clamped into `[0, 511]`. */
const TRAIL_PACK_OFFSET_PX = 64;
const TRAIL_PACK_SPAN = 512;
/** Eased-velocity packing (Fx/tick, clamped to ±4_095) and the ease rate (1/4 per tick). */
const VEL_PACK_OFFSET = 4_096;
const VEL_PACK_SPAN = 8_192;
const VEL_MAX_FX = 4_095;
/** A per-tick jump above 16 px is a teleport (respawn / sector start), not movement. */
const TELEPORT_FX = 4_096;
/** Fire-Ring Whirls: one fireball every 10 ticks up to the cap; 10 s life; wake 32 px behind at full speed. */
const FIRE_RING_ORBITER_KIND = 2;
const FIRE_RING_SPAWN_EVERY = 10;
const FIRE_RING_LIFETIME_TICKS = 600;
const FIRE_RING_WAKE_FX = 8_192;
const FIRE_RING_SLOTS = 6;
const FIRE_RING_SLOT_TOLERANCE_ANG = 64;
/** A fireball hit deals 40% of the tier volley; in the moving wake it hits twice. */
const FIRE_RING_HIT_DAMAGE_BPS = 4_000;
/** Below 15% speed the ring stays centred (and the wake does not burn heavy). */
const FIRE_RING_WAKE_MIN_BPS = 1_500;
/** Moving Whirls launch one forward ember at 12 px per tick for 60% of a volley. */
const EMBER_EVERY_TICKS = 24;
const EMBER_SPEED_FX = 3_072;
const EMBER_DAMAGE_BPS = 6_000;
/** White-Hot: 6 s (Solar Flare 8 s); +50% on stage enemies; flank tendrils 2 px wider. */
const WHITE_HOT_TICKS = 360;
const WHITE_HOT_DAMAGE_BPS = 15_000;
const WHITE_HOT_WIDTH_FX = 512;
/** Recycler: one bomb per 20 seconds of continuous boss contact with every lane. */
const RECYCLER_BOSS_FRAGMENTS_PER_SECOND = 30_000;
/** White-Hot pays 2.5% of a bomb per primary kill before the card's `fragmentBps` (3×). */
const RECYCLER_KILL_FRAGMENTS = 15_000;
const RECYCLER_FRAGMENT_BPS = 30_000;
/** Solar Flare: partner shots that crossed the anchor add +50% of their damage to stage enemies they touch. */
const SOLAR_PARTNER_BONUS_BPS = 5_000;
const SOLAR_PULL_FX = 384;

const REG_PREV_X = 0;
const REG_PREV_Y = 1;
const REG_VEL = 2;
export const REG_WHITE_HOT_UNTIL = 3;
/**
 * Reg 4 packs four counters, mirrored in the Flamer renderer:
 * `recycled + RECYCLED_SPAN × (breathBank + BREATH_SPAN × (breathCharge + BREATH_SPAN × solarExtUsed))`.
 *   solarExtUsed — extension ticks gained since the last bomb (≤ 240, so the packed value stays below 2^48);
 *   recycled     — Recycler fragments paid this White-Hot window (≤ `GAUGE_FULL` < `RECYCLED_SPAN`);
 *   breathCharge — Dragon Breath charge (focused ticks, cumulative) as of the pilot's last focused tick;
 *   breathBank   — the charge banked before the current Focus streak (folded from `breathCharge` on unfocused ticks).
 * Both breath values are normalized into `[0, hold + period)` (`< BREATH_SPAN`); the live charge is a pure function of
 * them and `focusHeldTicks` (`dragonBreathCharge`), so fire, the per-tick systems and hit time agree within a tick.
 */
const REG_RECYCLED = 4;
const RECYCLED_SPAN = 1_048_576;
const BREATH_SPAN = 1_024;
const SOLAR_EXT_SPAN = RECYCLED_SPAN * BREATH_SPAN * BREATH_SPAN;
const SOLAR_EXT_MAX_TICKS = 240; // 480 base + 240 extension = 720 ticks per bomb.

function prm(tables: V07WeaponTables, family: number, rank: number): OverhaulParams {
  return tables.weaponUpgrades[CARD_IDS[family * 3 + rank - 1]!].params;
}

/**
 * Fire-time volley stamp on every Fire Shark primary. It reuses `anchorPulseInterval`, which only planted `ANCHOR`
 * shots read (`stepPlantedAnchor`), so a `STANDARD` lane never pulses. `0` = unstamped (a geometric query).
 *   shape = 1 + arc + STAMP_ARC_SPAN × (lean + STAMP_LEAN_OFFSET): the sweep's arc bonus (Hydra Steering, Wide Wings'
 *           speed arc, White-Hot's full sweep) and Hydra's strafe lean, both Angle1024 — the volley `E` models;
 *   + STAMP_WHITE_HOT: fired inside White-Hot (the flanks fly 2 px wider);
 *   + STAMP_BREATH:    fired inside a Dragon Breath surge (its stage ×3 rides the lane after Focus is released).
 * `bossVolleyVariant` hands the boss calibration everything below `STAMP_BREATH` (shape + White-Hot).
 */
const STAMP_ARC_SPAN = 512;
const STAMP_LEAN_OFFSET = 512;
const STAMP_WHITE_HOT = 1 << 20;
const STAMP_BREATH = 1 << 21;

function volleyStamp(arcBonusAng: number, leanAng: number, whiteHot: boolean, breath: boolean): number {
  const shape = 1 + clampInt(arcBonusAng, 0, STAMP_ARC_SPAN - 1) + STAMP_ARC_SPAN * (clampInt(leanAng, 1 - STAMP_LEAN_OFFSET, STAMP_LEAN_OFFSET - 1) + STAMP_LEAN_OFFSET);
  return shape + (whiteHot ? STAMP_WHITE_HOT : 0) + (breath ? STAMP_BREATH : 0);
}

/** The lane left inside a Dragon Breath surge (stamped at launch). */
function firedInBreath(shot: V07ShotSlotView): boolean {
  return shot.anchorPulseInterval >= STAMP_BREATH;
}

/** Per-volley scratch handed from `fire` to `tagPrimary` (module-level: zero allocation). */
const TAG: { leanAng: number; tier: WeaponTierDef | null; condition: number; stamp: number } = { leanAng: 0, tier: null, condition: 0, stamp: 0 };

/* ------------------------------------------------------------------ */
/* Register helpers                                                    */
/* ------------------------------------------------------------------ */

function unpackVelX(packed: number): number {
  return packed === 0 ? 0 : (packed % VEL_PACK_SPAN) - VEL_PACK_OFFSET;
}

function unpackVelY(packed: number): number {
  return packed === 0 ? 0 : divTrunc(packed, VEL_PACK_SPAN) - VEL_PACK_OFFSET;
}

function packVel(vx: number, vy: number): number {
  return clampInt(vx, -VEL_MAX_FX, VEL_MAX_FX) + VEL_PACK_OFFSET + (clampInt(vy, -VEL_MAX_FX, VEL_MAX_FX) + VEL_PACK_OFFSET) * VEL_PACK_SPAN;
}

/** Trail point (px) packing; `0` = empty slot. */
function packPointPx(xFx: number, yFx: number): number {
  const x = clampInt((xFx >> 8) + TRAIL_PACK_OFFSET_PX, 0, TRAIL_PACK_SPAN - 1);
  const y = clampInt((yFx >> 8) + TRAIL_PACK_OFFSET_PX, 0, TRAIL_PACK_SPAN - 1);
  return 1 + x + y * TRAIL_PACK_SPAN;
}

function unpackPointXPx(packed: number): number {
  return ((packed - 1) % TRAIL_PACK_SPAN) - TRAIL_PACK_OFFSET_PX;
}

function unpackPointYPx(packed: number): number {
  return divTrunc(packed - 1, TRAIL_PACK_SPAN) - TRAIL_PACK_OFFSET_PX;
}

/** Plane speed (bps of the plane's unfocused move speed) from the eased velocity register. */
function planeSpeedBps(tables: V07WeaponTables, p: V07PilotWeaponView): number {
  const vx = unpackVelX(p.overhaulRegs[REG_VEL]!);
  const vy = unpackVelY(p.overhaulRegs[REG_VEL]!);
  const speed = intSqrt(vx * vx + vy * vy);
  return minInt(BPS_ONE, divTrunc(speed * BPS_ONE, maxInt(1, tables.weaponPlanes[p.weaponId].moveSpeedFx)));
}

/* Reg 4 accessors (`REG_RECYCLED`). */

function recycledPaid(regs: readonly number[]): number {
  return regs[REG_RECYCLED]! % RECYCLED_SPAN;
}

function breathBank(regs: readonly number[]): number {
  return divTrunc(regs[REG_RECYCLED]!, RECYCLED_SPAN) % BREATH_SPAN;
}

function breathStored(regs: readonly number[]): number {
  return divTrunc(regs[REG_RECYCLED]!, RECYCLED_SPAN * BREATH_SPAN) % BREATH_SPAN;
}

function solarExtUsed(regs: readonly number[]): number {
  return divTrunc(regs[REG_RECYCLED]!, SOLAR_EXT_SPAN);
}

function writeReg4(regs: number[], recycled: number, bank: number, charge: number, extUsed: number): void {
  regs[REG_RECYCLED] = recycled + RECYCLED_SPAN * (bank + BREATH_SPAN * (charge + BREATH_SPAN * extUsed));
}

/** Folds a Dragon Breath charge (focused ticks) into `[0, hold + period)`: past the hold only the cycle phase counts. */
function normalizeBreathCharge(tables: V07WeaponTables, ticks: number): number {
  const card = prm(tables, FAMILY_FOCUS, 3);
  const hold = card.focusHoldTicks ?? BREATH_HOLD_TICKS;
  return ticks < hold ? ticks : hold + ((ticks - hold) % maxInt(1, card.periodTicks ?? BREATH_PERIOD_TICKS));
}

/**
 * Dragon Breath charge (focused ticks, cumulative and normalized): the banked charge plus the current Focus streak while
 * focused, else the charge the last focused tick reached (releasing Focus pauses it). Pure in the registers and
 * `focusHeldTicks`, so every reader in a tick sees the same value.
 */
function dragonBreathCharge(tables: V07WeaponTables, p: V07PilotWeaponView): number {
  const regs = p.overhaulRegs;
  return p.focused ? normalizeBreathCharge(tables, breathBank(regs) + p.focusHeldTicks) : breathStored(regs);
}

/**
 * Per tick (`stepPilot`): a focused tick records the live charge; an unfocused tick banks it for the next streak. A
 * pilot that isn't Alive or PendingDeathbomb loses the charge (the orbiter rule).
 */
function stepBreathCharge(tables: V07WeaponTables, p: V07PilotWeaponView, fights: boolean): void {
  const regs = p.overhaulRegs;
  const recycled = recycledPaid(regs);
  const used = solarExtUsed(regs);
  if (!fights) writeReg4(regs, recycled, 0, 0, used);
  else if (p.focused) writeReg4(regs, recycled, breathBank(regs), dragonBreathCharge(tables, p), used);
  else writeReg4(regs, recycled, breathStored(regs), breathStored(regs), used);
}

/**
 * Dragon Breath phase of a focused pilot: `-1` = no surge, else the tick inside the current surge (0 = it just rose).
 * The surge clock is the cumulative Focus charge, so a release pauses a surge and the next Focus resumes it.
 */
function dragonBreathPhase(tables: V07WeaponTables, p: V07PilotWeaponView): number {
  const card = prm(tables, FAMILY_FOCUS, 3);
  const hold = card.focusHoldTicks ?? BREATH_HOLD_TICKS;
  if (!p.focused) return -1;
  const charge = dragonBreathCharge(tables, p);
  if (charge < hold) return -1;
  const phase = (charge - hold) % maxInt(1, card.periodTicks ?? BREATH_PERIOD_TICKS);
  return phase < (card.durationTicks ?? BREATH_WALL_TICKS) ? phase : -1;
}

function whiteHotActive(p: V07PilotWeaponView, tick: number): boolean {
  return p.overhaulRegs[REG_WHITE_HOT_UNTIL]! > tick;
}

/** Settle once per credited kill, including burn and bomb kills. Extending never resets Recycler. */
export function extendSolarFlare(p: V07PilotWeaponView, tick: number, partBreak: boolean): void {
  if (p.weaponId !== 'wpn_flamer' || ownedRank(p.upgradeMask, FAMILY_ROLE) < 3 || !whiteHotActive(p, tick)) return;
  const regs = p.overhaulRegs;
  const used = solarExtUsed(regs);
  const add = minInt(partBreak ? 60 : 15, maxInt(0, SOLAR_EXT_MAX_TICKS - used));
  if (add <= 0) return;
  const cur = regs[REG_WHITE_HOT_UNTIL]!;
  const next = minInt(tick + 720, cur + add);
  const gained = next - cur;
  if (gained <= 0) return;
  regs[REG_WHITE_HOT_UNTIL] = next;
  writeReg4(regs, recycledPaid(regs), breathBank(regs), breathStored(regs), used + gained);
}

/** Integer px segment (A→B) vs circle (C, r) test; every product stays far below 2^53 for on-screen px. */
function segmentNearPx(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, r: number): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const fx = cx - ax;
  const fy = cy - ay;
  const r2 = r * r;
  const l2 = dx * dx + dy * dy;
  const t = fx * dx + fy * dy;
  if (l2 === 0 || t <= 0) return fx * fx + fy * fy <= r2;
  if (t >= l2) return (cx - bx) * (cx - bx) + (cy - by) * (cy - by) <= r2;
  const cross = fx * dy - fy * dx;
  return cross * cross <= r2 * l2;
}

/* ------------------------------------------------------------------ */
/* Boss condition (D-076)                                              */
/* ------------------------------------------------------------------ */

/** Condition swing (`peak − floor`, bps) of one Fire Shark card. */
function cardSwingBps(tables: V07WeaponTables, family: number, rank: number): number {
  return cardBossPeakDeltaBps(tables, 'wpn_flamer', family, rank) - cardBossFloorDeltaBps(tables, 'wpn_flamer', family, rank);
}

/** Σ condition swing (bps) over every owned card of `mask`. */
function maskSwingBps(tables: V07WeaponTables, mask: number): number {
  let sum = 0;
  for (let family = 0; family < 3; family++) {
    const rank = ownedRank(mask, family);
    for (let r = 1; r <= rank; r++) sum += cardSwingBps(tables, family, r);
  }
  return sum;
}

/**
 * Fire-time condition stamp (bps) of a primary: `Σ swing_k × c_k / Σ swing_k` over the owned cards, so the shared
 * calibration lands every card on its own floor or peak (`T = floor + Σ swing_k × c_k`). Dragon Core counts a focused
 * shot, Dragon Breath a shot fired inside a surge, every HYDRA card the plane speed, every NOVA card White-Hot. Dragon
 * Lance counts 0 here: `bossConditionBps` adds its share at hit time.
 */
function conditionStamp(tables: V07WeaponTables, mask: number, focused: boolean, breath: boolean, speedBps: number, whiteHot: boolean): number {
  let num = 0;
  let den = 0;
  for (let family = 0; family < 3; family++) {
    const rank = ownedRank(mask, family);
    for (let r = 1; r <= rank; r++) {
      const swing = cardSwingBps(tables, family, r);
      den += swing;
      let c = 0;
      if (family === FAMILY_FOCUS) c = r === 1 ? (focused ? BPS_ONE : 0) : r === 3 ? (breath ? BPS_ONE : 0) : 0;
      else if (family === FAMILY_FLIGHT) c = speedBps;
      else c = whiteHot ? BPS_ONE : 0;
      num += swing * c;
    }
  }
  // Rounded to nearest so a fully met build lands on exactly 10_000 with Dragon Lance's hit-time share.
  return den <= 0 ? 0 : clampInt(divTrunc(num + (den >> 1), den), 0, BPS_ONE);
}

/** Dragon Lance's share (bps) of the mask's condition swing (0 below DRAGON II). */
function lanceShareBps(tables: V07WeaponTables, mask: number): number {
  if (ownedRank(mask, FAMILY_FOCUS) < 2) return 0;
  const den = maskSwingBps(tables, mask);
  return den <= 0 ? 0 : divTrunc(cardSwingBps(tables, FAMILY_FOCUS, 2) * BPS_ONE + (den >> 1), den);
}

/** A Fire Shark primary lane (the only shots that reach boss parts). */
function isPrimary(shot: V07ShotSlotView): boolean {
  return shot.genDepth === 0 && !shot.isShrapnel && !shot.isBombShrapnel && shot.shotBehavior === SHOT_BEHAVIOR.STANDARD;
}

/** Dragon Lance card params (the close-range ramp keys live on the card). */
function lanceParams(tables: V07WeaponTables): OverhaulParams {
  return prm(tables, FAMILY_FOCUS, 2);
}

/** How far the lane has flown from its muzzle (the Dragon Lance ramp distance). */
function laneFlownFx(shot: V07ShotSlotView): number {
  return absInt(shot.y - shot.originY);
}

/* ------------------------------------------------------------------ */
/* Volley                                                              */
/* ------------------------------------------------------------------ */

/** Core lane offset a flank fuses into (the nearest centre lane). */
function fusedOffsetFx(tierDef: WeaponTierDef, em: ProjectileEmitterDef): number {
  const own = em.offsetXFx ?? 0;
  if ((em.sweepSide ?? 0) === 0) return own;
  let best = own;
  let bestDist = -1;
  for (const core of tierDef.emitters) {
    if ((core.sweepSide ?? 0) !== 0) continue;
    const off = core.offsetXFx ?? 0;
    const dist = absInt(off - own);
    if (bestDist < 0 || dist < bestDist) {
      best = off;
      bestDist = dist;
    }
  }
  return best;
}

/** Hydra Steering's wider sweep arc (Angle1024; 0 below HYDRA I). */
function hydraArcBonusAng(tables: V07WeaponTables, rankHydra: number): number {
  return rankHydra >= 1 ? (prm(tables, FAMILY_FLIGHT, rankHydra).sweepArcBonusAng ?? HYDRA_ARC_BONUS_ANG) : 0;
}

/** Round up to the first collision pass that reaches the extended range. */
function flightTicks(rangeFx: number, speedFx: number): number {
  const speed = maxInt(1, speedFx);
  return divTrunc(rangeFx + speed - 1, speed);
}

function tagPrimary(
  ctx: V07ShotEmitterContext,
  p: V07PilotWeaponView,
  shot: V07ShotSlotView,
  _emitterIndex: number,
  emitter: ProjectileEmitterDef,
  volley: OverhaulVolleyState,
): void {
  shot.conditionBps = TAG.condition;
  shot.anchorPulseInterval = TAG.stamp;
  const isFlank = (emitter.sweepSide ?? 0) !== 0;
  const flags = volley.flags;
  if (isFlank && ((flags & FLAG_FUSED) !== 0 || volley.rank1 >= 1)) {
    shot.rangeFx = (flags & FLAG_FUSED) !== 0 ? PLAYFIELD_H_FX : scaleBps(emitter.rangeFx, HYDRA_RANGE_BPS);
    shot.maxAgeTicks = flightTicks(shot.rangeFx, scaleBps(emitter.speedFx, volley.speedBps));
  }
  if ((flags & FLAG_FUSED) !== 0) {
    // Dragon Core: every tendril flies straight up from a core lane (+`pierceBonus`); Lance adds armor pen.
    shot.pierceRemaining += prm(ctx.tables, FAMILY_FOCUS, volley.rank0).pierceBonus ?? 1;
    if (volley.rank0 >= 2) shot.armorPenBps = maxInt(shot.armorPenBps, DRAGON_LANCE_ARMOR_PEN_BPS);
    if (isFlank) {
      const x = p.x + fusedOffsetFx(TAG.tier!, emitter);
      shot.x = x;
      shot.prevX = x;
      shot.originX = x;
    }
    if ((flags & FLAG_BREATH) !== 0) {
      shot.radiusFx += BREATH_SURGE_WIDTH_FX;
      shot.ordnanceBreaker = true;
    }
  } else if ((flags & FLAG_STEER) !== 0 && isFlank && TAG.leanAng !== 0) {
    // Hydra Steering: the flank lane leans against the strafe.
    const ang = (shot.angleAng + TAG.leanAng) & ANGLE_MASK;
    shot.angleAng = ang;
    const speedFx = scaleBps(emitter.speedFx, volley.speedBps);
    shot.vx = fxMul(fxCos(ang), speedFx);
    shot.vy = fxMul(fxSin(ang), speedFx);
  }
  if ((flags & FLAG_WHITE_HOT) !== 0) {
    shot.pierceRemaining += prm(ctx.tables, FAMILY_ROLE, maxInt(1, volley.rank2)).pierceBonus ?? 1;
    shot.ordnanceBreaker = true;
    if (isFlank) shot.radiusFx += WHITE_HOT_WIDTH_FX;
  }
}

function planFlamerVolley(tables: V07WeaponTables, p: V07PilotWeaponView, tierDef: WeaponTierDef, volley: OverhaulVolleyState): void {
  resetOverhaulVolley(volley, tierDef, volley.volleyOrdinal);
  resolveVolleyRanks(volley, p.upgradeMask);
  if (volley.rank0 >= 1 && p.focused) {
    volley.flags |= VOLLEY_FLAG.LOCK_FORWARD | FLAG_FUSED;
    if (volley.rank0 >= 3 && dragonBreathPhase(tables, p) >= 0) volley.flags |= FLAG_BREATH;
    return;
  }
  if (volley.rank1 >= 1) {
    if (!p.focused) volley.flags |= FLAG_STEER;
    volley.sweepArcBonusAng += hydraArcBonusAng(tables, volley.rank1);
  }
  if (volley.rank1 >= 2) {
    volley.sweepArcBonusAng += scaleBps(prm(tables, FAMILY_FLIGHT, 2).flankAng ?? WIDE_WINGS_SPEED_ARC_ANG, planeSpeedBps(tables, p));
  }
}

/* ------------------------------------------------------------------ */
/* Per-tick card systems                                               */
/* ------------------------------------------------------------------ */

/** Eased plane velocity from the position deltas (teleports and the first tick read as no movement). */
function trackPlaneMotion(p: V07PilotWeaponView): void {
  const regs = p.overhaulRegs;
  const px = regs[REG_PREV_X]!;
  const py = regs[REG_PREV_Y]!;
  let dx = 0;
  let dy = 0;
  if (px !== 0 || py !== 0) {
    dx = p.x - px;
    dy = p.y - py;
    if (absInt(dx) > TELEPORT_FX || absInt(dy) > TELEPORT_FX) {
      dx = 0;
      dy = 0;
    }
  }
  const vx = unpackVelX(regs[REG_VEL]!);
  const vy = unpackVelY(regs[REG_VEL]!);
  // Ease a quarter of the way per tick; snap the last few Fx so a stopped plane reads exactly 0.
  const nx = absInt(dx - vx) < 4 ? dx : vx + divTrunc(dx - vx, 4);
  const ny = absInt(dy - vy) < 4 ? dy : vy + divTrunc(dy - vy, 4);
  regs[REG_VEL] = nx === 0 && ny === 0 ? 0 : packVel(nx, ny);
  regs[REG_PREV_X] = p.x;
  regs[REG_PREV_Y] = p.y;
}

/**
 * Samples the Wide Wings (`HYDRA II+`) trail ring during hit-stop on ticks where `world.tick % 30 === 0` so hit-stop
 * skipping `stepPilot` never leaves a 90-tick-old point in the ring (`O01-2`). Call inside the hit-stop branch of
 * `stepWorld` before `world.tick += 1`.
 */
export function sampleWideWingsTrailDuringHitStop(world: WorldState): void {
  const tick = world.tick;
  if (tick % TRAIL_SAMPLE_TICKS !== 0) return;
  const slot = TRAIL_REG0 + (divTrunc(tick, TRAIL_SAMPLE_TICKS) % TRAIL_SLOTS);
  for (const p of world.players) {
    if (!p.active || p.status !== 'Alive' || p.weaponId !== 'wpn_flamer') continue;
    if (ownedRank(p.upgradeMask, FAMILY_FLIGHT) < 2) continue;
    p.overhaulRegs[slot] = packPointPx(p.x, p.y);
  }
}

/** Wide Wings: samples the trail ring and burns non-boss air (and ground) units touching it. */
function stepHydraTrail(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): void {
  const regs = p.overhaulRegs;
  const tick = ctx.world.tick;
  if (tick % TRAIL_SAMPLE_TICKS === 0) regs[TRAIL_REG0 + (divTrunc(tick, TRAIL_SAMPLE_TICKS) % TRAIL_SLOTS)] = packPointPx(p.x, p.y);
  if (tick % TRAIL_BURN_EVERY !== 0) return;
  const card = prm(ctx.tables, FAMILY_FLIGHT, 2);
  const dps = card.burnDpsSub ?? TRAIL_BURN_DPS_SUB;
  const ticks = card.burnTicks ?? TRAIL_BURN_TICKS;
  const ground = card.hitsGround ?? true;
  const newest = divTrunc(tick, TRAIL_SAMPLE_TICKS) % TRAIL_SLOTS;
  for (const e of ctx.world.pools.enemies) {
    if (!e.active || e.hpSub <= 0 || e.bossPartId !== null || !e.shutterOpen || e.leadInTicks > 0) continue;
    if (e.layer !== 'air' && !ground) continue;
    const ex = e.x >> 8;
    const ey = e.y >> 8;
    const r = TRAIL_HALF_WIDTH_PX + (e.radiusFx >> 8);
    // plane → newest → … → oldest sample.
    let ax = p.x >> 8;
    let ay = p.y >> 8;
    for (let k = 0; k < TRAIL_SLOTS; k++) {
      const packed = regs[TRAIL_REG0 + ((newest - k + TRAIL_SLOTS) % TRAIL_SLOTS)]!;
      if (packed === 0) break;
      const bx = unpackPointXPx(packed);
      const by = unpackPointYPx(packed);
      if (segmentNearPx(ax, ay, bx, by, ex, ey, r)) {
        ctx.applyBurn(e, p.pilot, dps, ticks);
        break;
      }
      ax = bx;
      ay = by;
    }
  }
}

/** Dragon Breath furnace wall: cuts ordnance every tick and burns air / ground along it every 6 ticks (non-boss). */
function stepFurnaceWall(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, tierDef: WeaponTierDef, phase: number): void {
  const y = maxInt(BREATH_WALL_HALF_WIDTH_FX, p.y - BREATH_WALL_AHEAD_FX);
  const burn = ctx.world.tick % BREATH_WALL_BURN_EVERY === 0;
  const flags = SEGMENT_FLAG.ORDNANCE | (burn ? SEGMENT_FLAG.AIR | SEGMENT_FLAG.GROUND : 0);
  const dmg = burn ? scaleBps(tierTotalDmgSub(tierDef), BREATH_WALL_DAMAGE_BPS) : 0;
  ctx.damageSegment(p, p.x - BREATH_WALL_HALF_SPAN_FX, y, p.x + BREATH_WALL_HALF_SPAN_FX, y, BREATH_WALL_HALF_WIDTH_FX, dmg, flags);
  if (phase === 0) ctx.emitProc(p, 'supernova_split', p.x, y);
}

/** The pilot's planted Solar Flare anchor (`null` = none). */
function findSolarAnchor(shots: readonly V07ShotSlotView[], pilot: 0 | 1): V07ShotSlotView | null {
  for (const s of shots) {
    if (s.active && s.pilot === pilot && s.shotBehavior === SHOT_BEHAVIOR.ANCHOR && s.anchorState === ANCHOR_STATE.PLANTED && s.weaponId === 'wpn_flamer') return s;
  }
  return null;
}

/**
 * Sticky "flew through an ally's sun" stamp on a partner `STANDARD` shot. It reuses `orbitCenterPilot`, which only
 * `ORBIT` shots read (owner −1, pilots 0 / 1, midpoint 2), so the stamp never steers anything.
 */
const SOLAR_PASSED_STAMP = 3;

/**
 * Track partner shots through the anchor disc: this tick's real motion (prev → now) is tested every
 * tick and the first crossing stamps the shot, so a bounced pellet or a homing missile whose origin → now chord
 * merely spans the disc never counts.
 */
function stampSolarPass(s: V07ShotSlotView, anchor: V07ShotSlotView): void {
  if (s.orbitCenterPilot === SOLAR_PASSED_STAMP) return;
  if (!segmentNearPx(s.prevX >> 8, s.prevY >> 8, s.x >> 8, s.y >> 8, anchor.x >> 8, anchor.y >> 8, (anchor.anchorRadiusFx + s.radiusFx) >> 8)) return;
  s.orbitCenterPilot = SOLAR_PASSED_STAMP;
}

/** Only stamp the crossing here. Combat resolves walls, shutters and pierce before applying the bonus. */
function stepSolarAnchor(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, anchor: V07ShotSlotView): void {
  const world = ctx.world;
  const pullR = prm(ctx.tables, FAMILY_ROLE, 3).pullRadiusFx ?? 24_576;
  for (const pk of world.pools.pickups) {
    if (!pk.active || pk.magnetizedBy !== -1) continue;
    const dx = anchor.x - pk.x;
    const dy = anchor.y - pk.y;
    const d2 = dx * dx + dy * dy;
    if (d2 === 0 || d2 > pullR * pullR) continue;
    const dist = intSqrt(d2);
    const step = minInt(dist, SOLAR_PULL_FX);
    pk.x += divTrunc(dx * step, dist);
    pk.y += divTrunc(dy * step, dist);
  }
  const partner = world.players[p.pilot === 0 ? 1 : 0];
  if (!partner.active) return;
  for (const raw of world.pools.playerShots) {
    const s = raw as V07ShotSlotView;
    if (!s.active || s.pilot !== partner.pilot || s.isInterceptor || s.isShrapnel || s.shotBehavior !== SHOT_BEHAVIOR.STANDARD) continue;
    stampSolarPass(s, anchor);
  }
}

/**
 * Fireballs join one at a time while the ring spins, so a newcomer takes the first free sixth of the ring measured from
 * the oldest live fireball (every fireball turns at the same rate, so the slots stay evenly spaced).
 */
function slotIntoRing(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, orb: V07ShotSlotView): void {
  const shots = ctx.world.pools.playerShots as V07ShotSlotView[];
  let ref: V07ShotSlotView | null = null;
  for (const s of shots) {
    if (s === orb || !s.active || s.pilot !== p.pilot || s.shotBehavior !== SHOT_BEHAVIOR.ORBIT) continue;
    if (ref === null || s.spawnedTick < ref.spawnedTick) ref = s;
  }
  if (ref === null) return;
  for (let j = 1; j < FIRE_RING_SLOTS; j++) {
    const target = (ref.orbitAngleAng + divTrunc(1024 * j, FIRE_RING_SLOTS)) & ANGLE_MASK;
    let taken = false;
    for (const s of shots) {
      if (s === orb || !s.active || s.pilot !== p.pilot || s.shotBehavior !== SHOT_BEHAVIOR.ORBIT) continue;
      const d = (s.orbitAngleAng - target) & ANGLE_MASK;
      if (d < FIRE_RING_SLOT_TOLERANCE_ANG || d > 1024 - FIRE_RING_SLOT_TOLERANCE_ANG) {
        taken = true;
        break;
      }
    }
    if (!taken) {
      orb.orbitAngleAng = target;
      return;
    }
  }
}

function fireEmber(ctx: V07ShotEmitterContext, p: V07PilotWeaponView): void {
  const tier = getWeaponTier(ctx.tables.weapons[p.weaponId], p.weaponLevel);
  const damage = scaleBps(tierTotalDmgSub(tier), EMBER_DAMAGE_BPS);
  const ember = spawnShotAt(ctx, p, p.x, p.y, ANGLE_UP, EMBER_SPEED_FX, 1_280, damage, 0, flightTicks(PLAYFIELD_H_FX, EMBER_SPEED_FX), PLAYFIELD_H_FX);
  if (ember === null) return;
  ember.isShrapnel = true;
  ember.genDepth = 1;
}

/** Fireball contact: sets the trail burn; in the moving wake the fireball hits a second time (heavy wake). */
function onFireRingHit(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, shot: V07ShotSlotView, e: EnemySlot): void {
  const card = prm(ctx.tables, FAMILY_FLIGHT, 3);
  ctx.applyBurn(e, p.pilot, card.burnDpsSub ?? TRAIL_BURN_DPS_SUB, card.burnTicks ?? TRAIL_BURN_TICKS);
  if (planeSpeedBps(ctx.tables, p) >= FIRE_RING_WAKE_MIN_BPS && e.hpSub > 0) ctx.damageEnemy(p, e, shot.damageSub, 'splash');
}

/* ------------------------------------------------------------------ */
/* Stage damage (non-boss)                                             */
/* ------------------------------------------------------------------ */

/** Card multiplier (bps) of a Fire Shark primary striking a stage enemy at this tick. */
function stageDamageBps(ctx: V07ShotEmitterContext, p: V07PilotWeaponView, shot: V07ShotSlotView): number {
  const tables = ctx.tables;
  const mask = shot.upgradeMask;
  const rankDragon = ownedRank(mask, FAMILY_FOCUS);
  const rankNova = ownedRank(mask, FAMILY_ROLE);
  const fused = shot.firedFocused && rankDragon >= 1;
  // Bonuses only (v4): no card scales a lane below the plain weapon.
  let bps = BPS_ONE;
  if (fused) {
    bps = scaleBps(bps, DRAGON_CORE_DAMAGE_BPS);
    if (rankDragon >= 2) bps = scaleBps(bps, closeRampDamageBps(laneFlownFx(shot), lanceParams(tables)));
    // Stamped at launch, like the surge's width and ordnance cutting: releasing Focus never strips a surge in the air.
    if (rankDragon >= 3 && firedInBreath(shot)) bps = scaleBps(bps, BREATH_DAMAGE_BPS);
  }
  if (rankNova >= 1 && whiteHotActive(p, ctx.world.tick)) bps = scaleBps(bps, WHITE_HOT_DAMAGE_BPS);
  return bps;
}

/* ------------------------------------------------------------------ */
/* Boss expectation                                                    */
/* ------------------------------------------------------------------ */

// The shared sweep model truncates range to whole steps. Pass the exact last step on a scratch emitter.
const HYDRA_SWEEP = { rangeFx: 0 };

function hydraSweepEmitter(em: ProjectileEmitterDef): ProjectileEmitterDef {
  const lane = Object.assign(HYDRA_SWEEP, em);
  lane.rangeFx = flightTicks(scaleBps(em.rangeFx, HYDRA_RANGE_BPS), em.speedFx) * em.speedFx;
  return lane;
}

/**
 * Unfused volley: static core lanes + the triangle-wave flank sweeps over `a0 .. a1 + arcBonusAng`, sampled on the
 * live angle lattice and turned by `leanAng`; flanks `flankWidthFx` wider (White-Hot).
 */
function sweepExpectation(tierDef: WeaponTierDef, hydra: boolean, arcBonusAng: number, leanAng: number, flankWidthFx: number, geo: BossHitGeometry): number {
  let e = 0;
  for (const em of tierDef.emitters) {
    const side = em.sweepSide ?? 0;
    const x0 = geo.cx + (em.offsetXFx ?? 0);
    if (side === 0) {
      const reach = laneCenterReachFx(em.rangeFx, em.speedFx, 0, em.hitboxRadiusFx);
      if (laneHitsTarget(x0, geo.cy, ANGLE_UP, em.hitboxRadiusFx, reach, geo)) e += em.damageSub * em.count * BPS_ONE;
    } else {
      e += em.damageSub * em.count * sweepLaneHitBps(tierDef, hydra ? hydraSweepEmitter(em) : em, x0, geo.cy, arcBonusAng, leanAng, em.hitboxRadiusFx + flankWidthFx, geo);
    }
  }
  return e;
}

/**
 * Dragon Core fused volley: every tendril straight up from its core lane, `widthFx` wider (Dragon Breath surge), the
 * fused flanks `flankWidthFx` wider again (White-Hot).
 */
function fusedExpectation(tierDef: WeaponTierDef, widthFx: number, flankWidthFx: number, geo: BossHitGeometry): number {
  let e = 0;
  for (const em of tierDef.emitters) {
    const x0 = geo.cx + fusedOffsetFx(tierDef, em);
    const flank = (em.sweepSide ?? 0) !== 0;
    const radius = em.hitboxRadiusFx + widthFx + (flank ? flankWidthFx : 0);
    const reach = flank ? flightTicks(PLAYFIELD_H_FX, em.speedFx) * em.speedFx : laneCenterReachFx(em.rangeFx, em.speedFx, 0, radius);
    if (laneHitsTarget(x0, geo.cy, ANGLE_UP, radius, reach, geo)) e += em.damageSub * em.count * BPS_ONE;
  }
  return e;
}

/* ------------------------------------------------------------------ */
/* Handler                                                             */
/* ------------------------------------------------------------------ */

export const FLAMER_BEHAVIOR: WeaponBehaviorHandler = {
  planVolley: planFlamerVolley,

  fire(ctx, p, tierDef, params, volley) {
    p.volleyCounter += 1;
    volley.volleyOrdinal = p.volleyCounter;
    const tables = ctx.tables;
    planFlamerVolley(tables, p, tierDef, volley);
    const whiteHot = volley.rank2 >= 1 && whiteHotActive(p, ctx.world.tick);
    if (whiteHot) {
      volley.flags |= FLAG_WHITE_HOT;
      // Full sweep: the unfused flanks sweep a 50% wider arc while White-Hot burns.
      if ((volley.flags & FLAG_FUSED) === 0) volley.sweepArcBonusAng += prm(tables, FAMILY_ROLE, volley.rank2).sweepArcBonusAng ?? HYDRA_ARC_BONUS_ANG;
    }
    TAG.leanAng = 0;
    if ((volley.flags & FLAG_STEER) !== 0) {
      // Lean against the strafe: steer right (+) leans the flanks left (−), and vice versa.
      TAG.leanAng = -divTrunc(p.steerBps * (prm(tables, FAMILY_FLIGHT, 1).steerMaxAng ?? HYDRA_STEER_MAX_ANG), BPS_ONE);
    }
    const mask = p.upgradeMask;
    const breath = (volley.flags & FLAG_BREATH) !== 0;
    TAG.condition = mask === 0 ? 0 : conditionStamp(tables, mask, p.focused, breath, volley.rank1 >= 1 ? planeSpeedBps(tables, p) : 0, whiteHot);
    TAG.stamp = mask === 0 ? 0 : volleyStamp(volley.sweepArcBonusAng, TAG.leanAng, whiteHot, breath);
    TAG.tier = tierDef;
    emitTierVolley(ctx, p, tierDef, params, volley, tagPrimary);
    TAG.tier = null;
  },

  onShotHit(ctx, p, shot, e) {
    if (e.bossPartId === null || !isPrimary(shot) || ownedRank(shot.upgradeMask, FAMILY_ROLE) < 2) return;
    const pilot = ctx.world.players[p.pilot];
    if (pilot.status !== 'Alive' || pilot.bombs >= effectiveBombStockCap(pilot)) return;
    // Boss parts stop primary pierce. Divide each volley's credit over its lanes, independent of White-Hot kills.
    const tier = getWeaponTier(ctx.tables.weapons[shot.weaponId], shot.weaponLevel);
    let lanes = 0;
    for (const em of tier.emitters) lanes += em.count;
    addBombFragments(ctx.world, pilot, divTrunc(RECYCLER_BOSS_FRAGMENTS_PER_SECOND * tier.cooldownTicks, TICK_HZ * lanes));
  },

  onShotKill(ctx, p, shot) {
    // Recycler: primary kills during White-Hot refill bomb fragments, one bomb at most per window.
    if (!isPrimary(shot) || ownedRank(shot.upgradeMask, FAMILY_ROLE) < 2 || !whiteHotActive(p, ctx.world.tick)) return;
    const regs = p.overhaulRegs;
    const paid = recycledPaid(regs);
    const frag = minInt(scaleBps(RECYCLER_KILL_FRAGMENTS, prm(ctx.tables, FAMILY_ROLE, 2).fragmentBps ?? RECYCLER_FRAGMENT_BPS), GAUGE_FULL - paid);
    if (frag <= 0) return;
    writeReg4(regs, paid + frag, breathBank(regs), breathStored(regs), solarExtUsed(regs));
    addBombFragments(ctx.world, ctx.world.players[p.pilot], frag);
  },

  onFuseTrigger() {
    return true;
  },

  onAnchorPulse() {
    // Solar anchors pulse through the generic N2 non-boss ring; pull and the partner bonus run in `stepPilot`.
  },

  stepOrbiters(ctx, p) {
    if (ownedRank(p.upgradeMask, FAMILY_FLIGHT) < 3) {
      syncOrStepPilotOrbiters(ctx, p, null);
      return;
    }
    const ring = prm(ctx.tables, FAMILY_FLIGHT, 3);
    const speedBps = planeSpeedBps(ctx.tables, p);
    if (speedBps < FIRE_RING_WAKE_MIN_BPS) {
      syncOrStepPilotOrbiters(ctx, p, onFireRingHit, 0, ring);
      return;
    }
    // Wake: trail behind the plane and tighten by at most a quarter at full speed.
    const vx = unpackVelX(p.overhaulRegs[REG_VEL]!);
    const vy = unpackVelY(p.overhaulRegs[REG_VEL]!);
    const len = maxInt(1, intSqrt(vx * vx + vy * vy));
    const back = scaleBps(FIRE_RING_WAKE_FX, speedBps);
    const radius = scaleBps(ring.orbitRadiusFx ?? 12_288, BPS_ONE - (speedBps >> 2));
    syncOrStepPilotOrbiters(ctx, p, onFireRingHit, radius, ring, -divTrunc(vx * back, len), -divTrunc(vy * back, len));
  },

  stepPilot(ctx, p) {
    trackPlaneMotion(p);
    const mask = p.upgradeMask;
    if (mask === 0) return;
    const status = ctx.world.players[p.pilot].status;
    const alive = status === 'Alive';
    if (ownedRank(mask, FAMILY_FOCUS) >= 3) stepBreathCharge(ctx.tables, p, alive || status === 'PendingDeathbomb');
    const rankFlight = ownedRank(mask, FAMILY_FLIGHT);
    if (alive && rankFlight >= 2) stepHydraTrail(ctx, p);
    const timeline = ctx.world.timeline;
    const combatOpen = alive && !timeline.sectorClearInvuln && !runwayLocked(ctx.world, ctx.tables);
    if (combatOpen && rankFlight >= 3 && ctx.world.tick % EMBER_EVERY_TICKS === 0 && planeSpeedBps(ctx.tables, p) >= FIRE_RING_WAKE_MIN_BPS) {
      fireEmber(ctx, p);
    }
    if (alive && rankFlight >= 3 && ctx.world.tick % FIRE_RING_SPAWN_EVERY === 0) {
      const ring = prm(ctx.tables, FAMILY_FLIGHT, 3);
      if (countPilotOrbiters(ctx, p.pilot) < (ring.orbitCap ?? 6)) {
        const tierDef = getWeaponTier(ctx.tables.weapons[p.weaponId], p.weaponLevel);
        const dmg = scaleBps(tierTotalDmgSub(tierDef), FIRE_RING_HIT_DAMAGE_BPS);
        const orb = spawnOrbiter(ctx, p, ring.orbitRadiusFx ?? 12_288, ring.orbitAngVelAng ?? 10, dmg, FIRE_RING_LIFETIME_TICKS, ring.cutsOrdnance ?? true, FIRE_RING_ORBITER_KIND, ring);
        if (orb !== null) slotIntoRing(ctx, p, orb);
      }
    }
    if (alive && ownedRank(mask, FAMILY_FOCUS) >= 3) {
      const phase = dragonBreathPhase(ctx.tables, p);
      if (phase >= 0) stepFurnaceWall(ctx, p, getWeaponTier(ctx.tables.weapons[p.weaponId], p.weaponLevel), phase);
    }
    if (ownedRank(mask, FAMILY_ROLE) >= 3) {
      const anchor = findSolarAnchor(ctx.world.pools.playerShots as V07ShotSlotView[], p.pilot);
      if (anchor !== null) stepSolarAnchor(ctx, p, anchor);
    }
  },

  onGraze() {
    // No Fire Shark card keys off grazes.
  },

  onBomb(ctx, p, xFx, yFx) {
    const rankRole = ownedRank(p.upgradeMask, FAMILY_ROLE);
    if (rankRole < 1) return;
    // White-Hot: a fresh window (and a fresh Recycler allowance) from every bomb; Solar Flare stretches it to 8 s
    // and never truncates an already-extended White-Hot window when recasting early.
    const duration = prm(ctx.tables, FAMILY_ROLE, rankRole).durationTicks ?? WHITE_HOT_TICKS;
    p.overhaulRegs[REG_WHITE_HOT_UNTIL] = maxInt(p.overhaulRegs[REG_WHITE_HOT_UNTIL] ?? 0, ctx.world.tick + duration);
    writeReg4(p.overhaulRegs, 0, breathBank(p.overhaulRegs), breathStored(p.overhaulRegs), 0);
    ctx.emitProc(p, 'crown_nova', p.x, p.y);
    if (rankRole < 3) return;
    const solar = prm(ctx.tables, FAMILY_ROLE, 3);
    const tierDef = getWeaponTier(ctx.tables.weapons[p.weaponId], p.weaponLevel);
    const anchor = plantOrRefreshAnchor(
      ctx,
      p,
      xFx,
      yFx,
      solar.anchorTicks ?? 240,
      solar.anchorRadiusFx ?? 10_240,
      solar.anchorPulseTicks ?? 15,
      scaleBps(tierTotalDmgSub(tierDef), ANCHOR_PULSE_DAMAGE_BPS),
      solar.anchorCap ?? 1,
      solar.mergeRadiusFx ?? 4_096,
    );
    if (anchor !== null) ctx.emitProc(p, 'solar_flare', anchor.x, anchor.y);
  },

  hitDamageSub(ctx, p, shot, e, dmgSub) {
    // Stage enemies only: boss parts take the cards through the two-state calibration (`bossConditionBps`).
    if (e.bossPartId !== null || shot.upgradeMask === 0 || !isPrimary(shot)) return dmgSub;
    const bps = stageDamageBps(ctx, p, shot);
    return bps === BPS_ONE ? dmgSub : scaleBps(dmgSub, bps);
  },

  partnerHitDamageSub(ctx, owner, shot, e, dmgSub) {
    if (e.bossPartId !== null || shot.shotBehavior !== SHOT_BEHAVIOR.STANDARD || shot.orbitCenterPilot !== SOLAR_PASSED_STAMP) return dmgSub;
    if (ownedRank(owner.upgradeMask, FAMILY_ROLE) < 3 || findSolarAnchor(ctx.world.pools.playerShots, owner.pilot) === null) return dmgSub;
    return dmgSub + scaleBps(shot.damageSub, SOLAR_PARTNER_BONUS_BPS);
  },

  bossConditionBps(ctx, _p, shot) {
    // The fire-time stamp, plus Dragon Lance's share when a focused lane strikes inside the 260 px ramp.
    if (!isPrimary(shot) || !shot.firedFocused || ownedRank(shot.upgradeMask, FAMILY_FOCUS) < 2) return shot.conditionBps;
    return shot.conditionBps + divTrunc(lanceShareBps(ctx.tables, shot.upgradeMask) * closeRampConditionBps(laneFlownFx(shot), lanceParams(ctx.tables)), BPS_ONE);
  },

  // The sweep expectation is the live angle lattice and lane path of the volley that flew (`volleyStamp`), so it has no
  // analytic near-miss to guard: a leaned, widened sweep that lands 1/5 of the bare's hits on a part (strafing away
  // from it) is scaled back up to its target instead of stopping at the shared 4×.
  bossHitScaleMaxTMult: 8,

  bossVolleyVariant(shot) {
    // The volley's shape (sweep arc, lean, White-Hot), stamped at launch; the Breath bit is a stage-damage stamp.
    return isPrimary(shot) ? shot.anchorPulseInterval % STAMP_BREATH : 0;
  },

  bossVolleyExpectation(tables, tierDef, _level, mask, geo, focused, _shotClass, variant) {
    // Geometry only (every card's boss damage is the declared condition target). Focused Dragon fuses the lanes
    // (Dragon Breath's surge widens them for its share of the cycle); otherwise the flanks sweep on the live angle
    // lattice. A struck primary's `variant` is the shape its volley flew (Hydra's wider arc, Wide Wings' speed arc,
    // White-Hot's full sweep and wider flanks, Hydra's lean); a geometric query (no variant) models a still pilot
    // outside White-Hot (Hydra Steering's arc only). Trails / fireballs / anchors / the furnace wall never hit bosses.
    const stamp = variant ?? 0;
    const shape = mask === 0 ? 0 : stamp % STAMP_WHITE_HOT;
    const flankWidthFx = mask !== 0 && stamp >= STAMP_WHITE_HOT ? WHITE_HOT_WIDTH_FX : 0;
    const rankDragon = ownedRank(mask, FAMILY_FOCUS);
    if (focused && rankDragon >= 1) {
      const fused = fusedExpectation(tierDef, 0, flankWidthFx, geo);
      if (rankDragon < 3) return fused;
      // Dragon Breath steady state: the surged lanes are live `durationTicks / periodTicks` of a long hold.
      const breath = prm(tables, FAMILY_FOCUS, 3);
      const wallBps = divTrunc((breath.durationTicks ?? BREATH_WALL_TICKS) * BPS_ONE, maxInt(1, breath.periodTicks ?? BREATH_PERIOD_TICKS));
      const surged = fusedExpectation(tierDef, BREATH_SURGE_WIDTH_FX, flankWidthFx, geo);
      return divTrunc(fused * (BPS_ONE - wallBps) + surged * wallBps, BPS_ONE);
    }
    const hydra = ownedRank(mask, FAMILY_FLIGHT);
    if (shape <= 0) return sweepExpectation(tierDef, hydra >= 1, hydraArcBonusAng(tables, hydra), 0, 0, geo);
    const arc = (shape - 1) % STAMP_ARC_SPAN;
    const lean = divTrunc(shape - 1, STAMP_ARC_SPAN) - STAMP_LEAN_OFFSET;
    return sweepExpectation(tierDef, hydra >= 1, arc, lean, flankWidthFx, geo);
  },
};
