/**
 * Fire Sharker — Parameterised Human-Like AI Pilots (`humanBots.ts`).
 *
 * Test-side simulation model for human balance measurement (zero edits under `src/`).
 * Pure-integer, 100% deterministic given a seed (uses `@sim/math/rng`, zero `Math.random`).
 *
 * Models realistic human shmup limitations that `campaignBots.ts` (`baseline` / `mastered`) lack:
 *  1. Reaction delay before noticing new enemies, switching targets, or reacting to freshly fired bullets.
 *  2. Imperfect tracking: lagged enemy position reading, slowly drifting horizontal aim error, wider deadzone,
 *     and horizontal steering overshoot when chasing moving spline/sine targets.
 *  3. Limited attention span: locks onto a nearby / threatening enemy with stickiness rather than solving
 *     global EDF scheduling, switches lanes with ship travel time, cannot cover two lanes simultaneously.
 *  4. Dodging priority with imperfect skill: bullets take priority over aiming when nearby, but the pilot can
 *     only track up to `maxTrackedBullets` threats at once (tunnel vision under enemy accumulation), commits
 *     to dodge directions for `dodgeCommitTicks`, perceives bullet positions with error, and occasionally
 *     misjudges tight gaps or fails the 3-tick deathbomb window — so it genuinely gets hit and dies when
 *     overwhelmed.
 *  5. Safe pickup collection (power > crate > bomb > medal) when local bullet pressure is low.
 *  6. Panic bomb usage when cornered / doomed (with imperfect reaction so pilots can die holding bombs).
 *  7. Plausible Refit Bay selection (overhaul family commitment + intuitive survival/mobility module ranking).
 */
import type { SystemModuleId } from '@content/systemModules';
import { CONTENT_REGISTRY } from '@content/registry';
import {
  getWeaponTier,
  type CampaignSectorId,
  type ContentRegistry,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import type { DraftAction, DraftCommand, PracticeBuildSnapshot } from '@content/v07SimTypes';
import { WEAPON_PLANES } from '@content/weaponPlanes';
import {
  CHILL_SPEED_BPS,
  PLAYER_MAX_X_FX,
  PLAYER_MAX_Y_FX,
  PLAYER_MIN_X_FX,
  PLAYER_MIN_Y_FX,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  SYS_FLAG,
  SYSTEM_MODULE_PARAMS,
  TICK_NEVER,
} from '@sim/constants';
import {
  FX_INV_SQRT2,
  absInt,
  clampInt,
  divTrunc,
  fxCos,
  fxMul,
  fxSin,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import { createRng, hash32, nextInt, type RngState } from '@sim/math/rng';
import type { EnemySlot, PickupSlot } from '@sim/state/pools';
import { MAX_MOVE_SPEED_FX, effectiveMoveSpeedFx, hasSystemFlag, pilotHitboxRadiusFx } from '@sim/state/pilotStats';
import { INPUT_BIT, type PlayerState, type WorldState } from '@sim/state/world';
import { isBossCoreUid } from '@sim/systems/boss';
import { PLAYER_BOUNDS, resolvePlayerBounds } from '@sim/systems/movement';
import { applyDraftCommandToWorld } from '@sim/systems/progression';
import { FAMILY_FOCUS, ownedRank, type BossHitGeometry } from '@sim/systems/weapons/behavior';
import { WEAPON_BEHAVIORS } from '@sim/systems/weapons/index';

/* ------------------------------------------------------------------ */
/* Public types & explicit numeric skill presets                       */
/* ------------------------------------------------------------------ */

export type HumanSkillPreset = 'novice' | 'average' | 'skilled';

export interface HumanBotParams {
  readonly preset: HumanSkillPreset;

  // --- Perception & attention ---
  /** Minimum age (ticks) an enemy must live on-screen before being noticed. */
  readonly enemyNoticeTicks: number;
  /** Minimum Y (Fx) before noticing an enemy entering from top. */
  readonly noticeMinYFx: number;
  /** Reaction delay (ticks) after losing a target before acquiring the next one. */
  readonly retargetDelayTicks: number;
  /** Minimum ticks to stay locked on a living target unless a much closer threat appears. */
  readonly targetStickyTicks: number;

  // --- Aiming, tracking error & overshoot ---
  /** Ticks of position lag when tracking a moving target (imperfect human velocity tracking). */
  readonly aimLagTicks: number;
  /** Max horizontal aim drift / error amplitude (Fx; 256 = 1 px). */
  readonly aimErrorFx: number;
  /** Deadzone around target X before steering (Fx). */
  readonly aimDeadzoneFx: number;
  /** Extra horizontal ticks the pilot keeps sliding past target X (overshoot). */
  readonly overshootTicks: number;
  /** Boss aim deadzone (Fx). */
  readonly bossAimDeadzoneFx: number;
  /** Baseline cruising Y position (Fx; playfield height is 92_160 = 360 px). */
  readonly holdYFx: number;
  /** How close `wpn_flame` pushes up toward enemies (fraction of hardRangeCapFx, bps). */
  readonly flameRangeFracBps: number;
  /** Firing duty cycle during stages (bps, 10_000 = constant autofire). */
  readonly stageFireDutyBps: number;
  /** Firing duty cycle during bosses (bps). */
  readonly bossFireDutyBps: number;
  /** Probability (bps) of continuing to fire while actively dodging. */
  readonly fireWhileDodgingBps: number;

  // --- Dodging (priority over aiming, imperfect under pressure) ---
  /** Newly fired enemy bullets younger than this many ticks are not yet perceived. */
  readonly bulletReactionTicks: number;
  /** Maximum nearest threatening bullets tracked simultaneously (tunnel vision under accumulation). */
  readonly maxTrackedBullets: number;
  /** Forward lookahead horizon (ticks) when evaluating escape directions. */
  readonly dodgeHorizonTicks: number;
  /** Lookahead sampling stride (ticks). */
  readonly dodgeStepTicks: number;
  /** Desired soft clearance around bullets (Fx). */
  readonly dodgeSoftClearanceFx: number;
  /** Scan range for dodge consideration (Fx). */
  readonly dodgeScanRangeFx: number;
  /** Ticks to commit to a chosen dodge vector (prevents inhuman 60Hz micro-jitter). */
  readonly dodgeCommitTicks: number;
  /** Perceptual error on bullet positions (Fx; causes misjudged narrow gaps). */
  readonly dodgePerceptErrorFx: number;
  /** Chance (bps) per dodge decision to slip / hesitate / choose suboptimal vector. */
  readonly dodgeSlipBps: number;
  /** Ticks after a dodge finishes before aim cleanly settles back onto target. */
  readonly dodgeRecoveryTicks: number;
  /** Chance (bps) to execute a 3-tick PendingDeathbomb save. */
  readonly deathbombChanceBps: number;

  // --- Panic bomb use ---
  /** Nearby bullet count within `panicRadiusFx` that triggers cornered bomb check (when shield down or doomed). */
  readonly panicBulletCount: number;
  /** Radius (Fx) for cornered bullet density check. */
  readonly panicRadiusFx: number;
  /** Chance (bps) to trigger a bomb when doomed or cornered. */
  readonly panicBombChanceBps: number;
  /** Minimum ticks between panic bomb checks. */
  readonly panicBombCooldownTicks: number;

  // --- Pickups (when safe) ---
  /** Max horizontal reach (Fx) to collect power / crate / bomb pickups. */
  readonly pickupReachFx: number;
  /** Max horizontal reach (Fx) to collect medals when idle & safe. */
  readonly medalReachFx: number;
  /** Minimum Y (Fx) before noticing a falling pickup. */
  readonly pickupMinYFx: number;
  /** Age (ticks) before noticing a newly dropped pickup. */
  readonly pickupNoticeTicks: number;
  /** Max nearby bullets within `panicRadiusFx` allowed while diverting for a pickup. */
  readonly pickupMaxNearbyBullets: number;
}

/**
 * Calibrated human skill presets (all explicit integer parameters).
 * Tuned against the owner's Threat-0 runs (Classic Fire Shark clear; Core S2 deaths on Beam/Spread/Flame;
 * Core S1 early death on Volt Wasp).
 */
export const HUMAN_BOT_PRESETS: Readonly<Record<HumanSkillPreset, HumanBotParams>> = {
  novice: {
    preset: 'novice',
    enemyNoticeTicks: 22,
    noticeMinYFx: 6_144, // 24 px
    retargetDelayTicks: 20,
    targetStickyTicks: 48,

    aimLagTicks: 10,
    aimErrorFx: 3_584, // ±14 px
    aimDeadzoneFx: 2_304, // 9 px
    overshootTicks: 6,
    bossAimDeadzoneFx: 1_792, // 7 px
    holdYFx: 79_360, // 310 px (hugs bottom)
    flameRangeFracBps: 7_800,
    stageFireDutyBps: 8_600,
    bossFireDutyBps: 8_800,
    fireWhileDodgingBps: 6_500,

    bulletReactionTicks: 16,
    maxTrackedBullets: 3,
    dodgeHorizonTicks: 8,
    dodgeStepTicks: 2,
    dodgeSoftClearanceFx: 1_536, // 6 px
    dodgeScanRangeFx: 16_384, // 64 px
    dodgeCommitTicks: 10,
    dodgePerceptErrorFx: 1_280, // ±5 px
    dodgeSlipBps: 1_800,
    dodgeRecoveryTicks: 14,
    deathbombChanceBps: 500,

    panicBulletCount: 5,
    panicRadiusFx: 16_384,
    panicBombChanceBps: 2_500,
    panicBombCooldownTicks: 90,

    pickupReachFx: 23_040, // 90 px
    medalReachFx: 10_240, // 40 px
    pickupMinYFx: 30_720, // 120 px
    pickupNoticeTicks: 24,
    pickupMaxNearbyBullets: 1,
  },
  average: {
    preset: 'average',
    enemyNoticeTicks: 16,
    noticeMinYFx: 4_608, // 18 px
    retargetDelayTicks: 16,
    targetStickyTicks: 38,

    aimLagTicks: 7,
    aimErrorFx: 2_048, // ±8 px
    aimDeadzoneFx: 1_536, // 6 px
    overshootTicks: 4,
    bossAimDeadzoneFx: 1_280, // 5 px
    holdYFx: 69_632, // 272 px (75% down playfield)
    flameRangeFracBps: 7_200,
    stageFireDutyBps: 9_300,
    bossFireDutyBps: 9_400,
    fireWhileDodgingBps: 7_800,

    bulletReactionTicks: 11,
    maxTrackedBullets: 4,
    dodgeHorizonTicks: 10,
    dodgeStepTicks: 2,
    dodgeSoftClearanceFx: 1_280, // 5 px
    dodgeScanRangeFx: 18_432, // 72 px
    dodgeCommitTicks: 6,
    dodgePerceptErrorFx: 640, // ±2.5 px
    dodgeSlipBps: 950,
    dodgeRecoveryTicks: 10,
    deathbombChanceBps: 1_200,

    panicBulletCount: 4,
    panicRadiusFx: 17_920,
    panicBombChanceBps: 3_500,
    panicBombCooldownTicks: 60,

    pickupReachFx: 30_720, // 120 px
    medalReachFx: 14_336, // 56 px
    pickupMinYFx: 20_480, // 80 px
    pickupNoticeTicks: 16,
    pickupMaxNearbyBullets: 2,
  },
  skilled: {
    preset: 'skilled',
    enemyNoticeTicks: 10,
    noticeMinYFx: 3_072, // 12 px
    retargetDelayTicks: 10,
    targetStickyTicks: 26,

    aimLagTicks: 4,
    aimErrorFx: 1_280, // ±5 px
    aimDeadzoneFx: 1_024, // 4 px
    overshootTicks: 2,
    bossAimDeadzoneFx: 768, // 3 px
    holdYFx: 66_560, // 260 px (72% down playfield)
    flameRangeFracBps: 6_400,
    stageFireDutyBps: 9_700,
    bossFireDutyBps: 9_800,
    fireWhileDodgingBps: 9_000,

    bulletReactionTicks: 8,
    maxTrackedBullets: 7,
    dodgeHorizonTicks: 12,
    dodgeStepTicks: 2,
    dodgeSoftClearanceFx: 1_024, // 4 px
    dodgeScanRangeFx: 20_480, // 80 px
    dodgeCommitTicks: 5,
    dodgePerceptErrorFx: 384, // ±1.5 px
    dodgeSlipBps: 350,
    dodgeRecoveryTicks: 6,
    deathbombChanceBps: 3_000,

    panicBulletCount: 4,
    panicRadiusFx: 18_432,
    panicBombChanceBps: 7_000,
    panicBombCooldownTicks: 40,

    pickupReachFx: 40_960, // 160 px
    medalReachFx: 18_432, // 72 px
    pickupMinYFx: 14_336, // 56 px
    pickupNoticeTicks: 10,
    pickupMaxNearbyBullets: 4,
  },
};

/* ------------------------------------------------------------------ */
/* Plausible Refit Bay picker                                          */
/* ------------------------------------------------------------------ */

/**
 * Intuitive human module priority (higher = preferred). Bots never press ACTIVE and hold FOCUS only in boss fights
 * with a FOCUS-family Overhaul (`holdsFocusInBoss`), so passive Hull / Tactical / Warhead Modules lead and the Focus
 * Modules and Actives trail.
 */
const HUMAN_MODULE_SCORE: Readonly<Record<SystemModuleId, number>> = {
  sys_hull_heavy_plating: 100,
  sys_hull_reactive_armor: 90,
  sys_tac_point_defense: 85,
  sys_hull_ram_prow: 76,
  sys_warhead_demolition: 72,
  sys_tac_gold_rush: 68,
  sys_tac_sabot_core: 66,
  sys_warhead_reserve_pump: 64,
  sys_tac_salvage_rig: 62,
  sys_hull_vector_thrusters: 60,
  sys_warhead_split_charges: 58,
  sys_hull_breakaway: 56,
  sys_warhead_carpet_run: 54,
  sys_hull_graze_battery: 50,
  sys_focus_tractor: 46,
  sys_focus_dive_planes: 44,
  sys_focus_knife_edge: 42,
  sys_focus_flywheel: 41,
  sys_focus_strafe_rails: 40,
  sys_active_afterburner: 36,
  sys_active_stasis: 34,
  sys_active_echo: 32,
  sys_active_hijack: 30,
};

function modulePriority(id: SystemModuleId, seed: number, weaponId: WeaponId): number {
  const needsPierce = weaponId === 'wpn_spread' || weaponId === 'wpn_seeker';
  const base = id === 'sys_tac_sabot_core' && needsPierce ? 88 : HUMAN_MODULE_SCORE[id];
  // Small deterministic seed preference (±3) so different runs pick realistic variety.
  const jitter = (hash32(seed >>> 0, base, id.length) % 7) - 3;
  return base + jitter;
}

/**
 * Picks a plausible human Refit Bay decision:
 *  - Overhauls: prefers continuing a started family (Rank II/III commitment) and higher single-target boss DPS,
 *    with mild seed-driven variety among families.
 *  - Modules: picks highest intuitive survival/mobility/utility score; on inline SWAP replaces the weakest
 *    equipped module only if the offered one is better, else skips.
 */
export function humanRefitPickCommandFor(
  world: WorldState,
  pilot: 0 | 1,
  seed: number,
  registry: ContentRegistry = CONTENT_REGISTRY,
): DraftCommand | null {
  const offer = world.refitOffer;
  if (world.phase !== 'RefitOffer' || !offer.active) return null;
  const p = world.players[pilot];
  const st = offer.pilots[pilot];
  if (!p.active || st.slotIndex >= st.slotQueue.length) return null;

  if (st.pendingSwapModuleId !== null) {
    const incomingScore = modulePriority(st.pendingSwapModuleId, seed, p.weaponId);
    let worstIdx = -1;
    let worstScore = Number.MAX_SAFE_INTEGER;
    for (let i = 0; i < p.modules.length; i++) {
      const s = modulePriority(p.modules[i]!, seed, p.weaponId);
      if (s < worstScore) {
        worstScore = s;
        worstIdx = i;
      }
    }
    if (worstIdx >= 0 && incomingScore > worstScore) {
      return { atTick: world.tick, pilot, action: `swap_${worstIdx}` as DraftAction };
    }
    return { atTick: world.tick, pilot, action: 'swap_skip' };
  }

  const slot = st.slotQueue[st.slotIndex];
  if (slot === 'overhaul') {
    if (st.overhaulOptions.length === 0) return null;
    let bestIdx = 0;
    let bestScore = Number.MIN_SAFE_INTEGER;
    const preferredFam = hash32(seed >>> 0, p.weaponId.length, 0x4f56_4831) % 3;
    for (let i = 0; i < st.overhaulOptions.length; i++) {
      const upgId = st.overhaulOptions[i]!;
      const def = registry.weaponUpgrades[upgId];
      if (!def) continue;
      // Humans tend to deepen a family they already picked (rank > 1) and favor straightforward damage.
      const depthBonus = (def.rank - 1) * 250;
      const prefBonus = def.familyIndex === preferredFam ? 120 : 0;
      const score = def.bossPeakDeltaBps + depthBonus + prefBonus;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    return { atTick: world.tick, pilot, action: `pick_${bestIdx}` as DraftAction };
  }

  if (slot === 'module' || slot === 'crate_module') {
    if (st.moduleOptions.length === 0) return null;
    let bestIdx = 0;
    let bestScore = Number.MIN_SAFE_INTEGER;
    for (let i = 0; i < st.moduleOptions.length; i++) {
      const modId = st.moduleOptions[i]!;
      const s = modulePriority(modId, seed, p.weaponId);
      if (s > bestScore) {
        bestScore = s;
        bestIdx = i;
      }
    }
    return { atTick: world.tick, pilot, action: `pick_${bestIdx}` as DraftAction };
  }

  return { atTick: world.tick, pilot, action: 'pick_0' };
}

export function pickRefitOfferForHuman(
  world: WorldState,
  seed: number,
  registry: ContentRegistry = CONTENT_REGISTRY,
): DraftCommand[] {
  const applied: DraftCommand[] = [];
  while (world.phase === 'RefitOffer' && world.refitOffer.active) {
    let progressed = false;
    for (const pilot of [0, 1] as const) {
      const cmd = humanRefitPickCommandFor(world, pilot, seed, registry);
      if (cmd === null || !applyDraftCommandToWorld(world, cmd, registry)) continue;
      applied.push(cmd);
      progressed = true;
    }
    if (!progressed) break;
  }
  return applied;
}

/* ------------------------------------------------------------------ */
/* Geometry & dodge helpers (pure integer)                             */
/* ------------------------------------------------------------------ */

const EVADE_CANDIDATES: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

const BEAM_TELEGRAPH_DODGE_TICKS = 16;
/**
 * W8d: boss-fight FOCUS is held only while the aim point sits within 20 px horizontally (the fused / narrowed focused
 * volley's reach onto a ~13–18 px boss part); farther off, the pilot lets go to reposition at full speed.
 */
const FOCUS_LINEUP_WINDOW_FX = 5_120;
/** Target-score penalty a focusing pilot puts on a hardpoint that guards no armored core (outweighs any `|dx| × 3`). */
const FOCUS_NON_GUARD_PENALTY_FX = PLAYFIELD_W_FX * 4;
const BEAM_EXTRA_CLEARANCE_FX = 1_024;
const PICKUP_FALL_FX = 160;
/**
 * v0.9 c1 (d1 bot-artefact fix): a non-boss stage target must sit at least 16 px above the ship. A human does not
 * steer to hover over a ground unit that has slid level with or behind the ship (no forward weapon reaches it, and it
 * fires point-blank); the old picker scored `|dy|` and kept such locks until 40 px from the bottom edge.
 */
export const STAGE_TARGET_MIN_AHEAD_FX = 16 * 256;

function directionBits(dirX: number, dirY: number): number {
  return (
    (dirX < 0 ? INPUT_BIT.LEFT : 0) |
    (dirX > 0 ? INPUT_BIT.RIGHT : 0) |
    (dirY < 0 ? INPUT_BIT.UP : 0) |
    (dirY > 0 ? INPUT_BIT.DOWN : 0)
  );
}

function distSqPointToSegment(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  px: number,
  py: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const apx = px - ax;
  const apy = py - ay;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq <= 0) return apx * apx + apy * apy;
  const dot = apx * abx + apy * aby;
  if (dot <= 0) return apx * apx + apy * apy;
  if (dot >= abLenSq) {
    const bpx = px - bx;
    const bpy = py - by;
    return bpx * bpx + bpy * bpy;
  }
  const t = dot / abLenSq;
  const cx = ax + abx * t - px;
  const cy = ay + aby * t - py;
  return Math.trunc(cx * cx + cy * cy);
}

function bossActive(world: WorldState): boolean {
  const b = world.boss;
  return b.active && !b.defeated && !b.timedOut;
}

/**
 * W8d (owner decision 2026-12-10): a human whose build owns a FOCUS-family Overhaul card (family index 0) plays the
 * boss fight focused, as the card asks. The Overhaul pick rule scores `bossPeakDeltaBps`, so a bot that never focused
 * fought every FOCUS build at its floor. `nextInput` holds FOCUS while lined up on a target the focused volley reaches
 * (`FOCUS_LINEUP_WINDOW_FX`, `focusedVolleyReaches`),
 * plans those dodges at the focused speed (`focusSpeedFx`, 50%; Strafe Rails strafes at full speed and drops vertical
 * input), and lets go only to reposition or when no focused move keeps a clean escape.
 */
export function holdsFocusInBoss(world: WorldState, p: PlayerState): boolean {
  return bossActive(world) && ownedRank(p.upgradeMask, FAMILY_FOCUS) > 0;
}

/** Scratch geometry for `focusedVolleyReaches` (never retained). */
const FOCUS_GEO: BossHitGeometry = { cx: 0, cy: 0, tx: 0, ty: 0, tr: 0 };

/**
 * Would the focused volley reach this boss part if the pilot lined up below it at the current height?
 * Choke narrows the fan at any range, so the weapon's own volley geometry determines reach.
 */
export function focusedVolleyReaches(p: PlayerState, target: EnemySlot, registry: ContentRegistry): boolean {
  const tierDef = getWeaponTier(registry.weapons[p.weaponId], p.weaponLevel);
  FOCUS_GEO.cx = target.x;
  FOCUS_GEO.cy = p.y;
  FOCUS_GEO.tx = target.x;
  FOCUS_GEO.ty = target.y;
  FOCUS_GEO.tr = target.radiusFx;
  return WEAPON_BEHAVIORS[p.weaponId].bossVolleyExpectation(registry, tierDef, p.weaponLevel, p.upgradeMask, FOCUS_GEO, true) > 0;
}

function isBossPart(e: EnemySlot): boolean {
  return e.active && e.bossPartId !== null && e.hpSub > 0;
}

function isHardpoint(e: EnemySlot, world: WorldState): boolean {
  return isBossPart(e) && !isBossCoreUid(world.boss, e.uid) && e.shutterOpen;
}

/** Boss hardpoint `e` shares its `armorGroup` (`stateParam`) with a core that is armored this tick. */
function guardsArmoredCore(world: WorldState, e: EnemySlot): boolean {
  for (const c of world.pools.enemies) {
    if (isBossPart(c) && isBossCoreUid(world.boss, c.uid) && c.coreArmoredAtTickStart && c.stateParam === e.stateParam) return true;
  }
  return false;
}

function canBomb(p: PlayerState): boolean {
  return p.bombs > 0 && !p.bombHolding && p.status === 'Alive';
}

interface HumanDangerEval {
  readonly needEvade: boolean;
  readonly doomed: boolean;
  readonly dirMask: number;
  readonly nearbyBullets: number;
  readonly slipDirMask: number;
  /** The chosen move keeps the full safe clearance over the whole horizon. */
  readonly safe: boolean;
}

interface TrackedPointThreat {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  dSq: number;
}

interface BeamThreat {
  readonly x0: number;
  readonly y0: number;
  readonly vx: number;
  readonly vy: number;
  readonly angleAng: number;
  readonly angVel: number;
  readonly lengthFx: number;
  readonly r: number;
  readonly telegraphTicks: number;
}

interface HazardThreat {
  readonly x: number;
  readonly y: number;
  readonly shape: 'circle' | 'rect';
  readonly r: number;
  readonly halfW: number;
  readonly halfH: number;
  readonly telegraphTicks: number;
}

/* ------------------------------------------------------------------ */
/* Stateful deterministic HumanBotController                           */
/* ------------------------------------------------------------------ */

export class HumanBotController {
  readonly params: HumanBotParams;
  readonly seed: number;
  private rng: RngState;

  // Target attention state
  private lockedTargetUid = -1;
  private lockRemainingTicks = 0;
  private retargetWaitTicks = 0;
  private lastTargetX = PLAYFIELD_W_FX >> 1;
  // Circular buffer of lagged positions for the locked target (up to 16 ticks)
  private readonly lagBufX = new Int32Array(16);
  private readonly lagBufY = new Int32Array(16);
  private lagHead = 0;
  private lagFilled = 0;

  // Aim drift & overshoot state
  private aimDriftPhase = 0;
  private lastMoveDirX = 0;
  private overshootRemainingTicks = 0;

  // Dodge commit & recovery state
  private dodgeCommitRemaining = 0;
  private dodgeCommitMask = 0;
  /** FOCUS state the committed dodge was planned in (a dodge that let go of FOCUS keeps it released). */
  private dodgeCommitFocus = false;
  private dodgeRecoveryRemaining = 0;

  // Panic bomb & deathbomb state
  private panicBombCooldown = 0;
  private lastDeathbombRollTick = -1;
  private deathbombDecision = false;

  // Firing duty cycle state
  private firePauseRemaining = 0;

  // Reusable scratch arrays for zero-GC threat sorting
  private readonly threatBuf: TrackedPointThreat[] = [];
  private readonly beamBuf: BeamThreat[] = [];
  private readonly hazardBuf: HazardThreat[] = [];

  constructor(params: HumanBotParams, seed: number) {
    this.params = params;
    this.seed = seed >>> 0;
    this.rng = createRng(this.seed, 0x4855_4d41); // 'HUMA'
    this.aimDriftPhase = nextInt(this.rng, 1024);
  }

  private randBps(): number {
    return nextInt(this.rng, 10_000);
  }

  private resetTargetHistory(x: number, y: number): void {
    this.lagHead = 0;
    this.lagFilled = 1;
    this.lagBufX[0] = x;
    this.lagBufY[0] = y;
    this.lastTargetX = x;
  }

  private pushTargetPos(x: number, y: number): void {
    this.lagHead = (this.lagHead + 1) & 15;
    this.lagBufX[this.lagHead] = x;
    this.lagBufY[this.lagHead] = y;
    if (this.lagFilled < 16) this.lagFilled += 1;
    this.lastTargetX = x;
  }

  private laggedTargetPos(): readonly [number, number] {
    const lag = minInt(this.params.aimLagTicks, maxInt(0, this.lagFilled - 1));
    const idx = (this.lagHead - lag) & 15;
    return [this.lagBufX[idx]!, this.lagBufY[idx]!];
  }

  private findEnemyByUid(world: WorldState, uid: number): EnemySlot | null {
    if (uid < 0) return null;
    for (const e of world.pools.enemies) {
      if (e.active && e.uid === uid && e.hpSub > 0 && e.shutterOpen && e.y > -2_048 && e.y < PLAYFIELD_H_FX) {
        return e;
      }
    }
    return null;
  }

  private enemyPerceivable(e: EnemySlot): boolean {
    if (!e.active || e.hpSub <= 0 || !e.shutterOpen) return false;
    if (e.leadInTicks > 0) return false;
    if (e.y < this.params.noticeMinYFx || e.y > PLAYFIELD_H_FX - 4_096) return false;
    if (e.x < 0 || e.x > PLAYFIELD_W_FX) return false;
    if (e.bossPartId === null && e.ageTicks < this.params.enemyNoticeTicks) return false;
    return true;
  }

  /**
   * Human-like target selection: prioritizes immediate threat (low on screen / air enemies near player)
   * and nearby lanes rather than optimal global EDF DPS. Notices drop carriers moderately (not omnisciently).
   */
  private selectStageTarget(world: WorldState, p: PlayerState): EnemySlot | null {
    let best: EnemySlot | null = null;
    let bestScore = Number.MAX_SAFE_INTEGER;
    for (const e of world.pools.enemies) {
      if (!this.enemyPerceivable(e) || e.bossPartId !== null) continue;
      if (e.y > p.y - STAGE_TARGET_MIN_AHEAD_FX) continue; // never chase what a forward gun cannot reach
      const dx = absInt(e.x - p.x);
      const dy = absInt(p.y - e.y);
      // Lower score = higher attention priority.
      // Humans attend most to enemies close horizontally and vertically threatening (far down screen).
      let score = dx * 2 + dy;
      // Air enemies feel more threatening than ground units; enemies below mid-screen demand attention.
      if (e.layer === 'air') score = divTrunc(score * 8, 10);
      if (e.y > PLAYFIELD_H_FX >> 1) score = divTrunc(score * 7, 10);
      // Red blimps / power carriers draw visual attention once clearly on screen.
      if (e.guaranteedDrop === 'power' || e.guaranteedDrop === 'retrofit_crate') {
        score = divTrunc(score * 6, 10);
      }
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  private selectBossTarget(world: WorldState, p: PlayerState, focused: boolean): EnemySlot | null {
    // Humans generally shoot visible side turrets/hardpoints near them, or the core if open. A focusing pilot's
    // fused volley has no flank spill onto neighbouring parts, so it aims first at the hardpoints that keep a core
    // armored (W8d).
    let best: EnemySlot | null = null;
    let bestScore = Number.MAX_SAFE_INTEGER;
    for (const e of world.pools.enemies) {
      if (!isHardpoint(e, world)) continue;
      const guardPenalty = focused && !guardsArmoredCore(world, e) ? FOCUS_NON_GUARD_PENALTY_FX : 0;
      const score = absInt(e.x - p.x) * 3 + (PLAYFIELD_H_FX - e.y) + guardPenalty;
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    if (best !== null) return best;
    for (const e of world.pools.enemies) {
      if (!isBossPart(e)) continue;
      if (isBossCoreUid(world.boss, e.uid) && !e.coreArmoredAtTickStart) {
        const score = absInt(e.x - p.x);
        if (score < bestScore) {
          bestScore = score;
          best = e;
        }
      }
    }
    if (best !== null) return best;
    for (const e of world.pools.enemies) {
      if (!isBossPart(e) || !e.shutterOpen) continue;
      const score = absInt(e.x - p.x);
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  private selectSafePickup(world: WorldState, p: PlayerState, nearbyBullets: number): PickupSlot | null {
    if (nearbyBullets > this.params.pickupMaxNearbyBullets) return null;
    let best: PickupSlot | null = null;
    let bestScore = Number.MAX_SAFE_INTEGER;
    for (const pk of world.pools.pickups) {
      if (!pk.active) continue;
      if (pk.ageTicks < this.params.pickupNoticeTicks) continue;
      if (pk.y < this.params.pickupMinYFx || pk.y > PLAYFIELD_H_FX - 2_048) continue;
      const dx = absInt(pk.x - p.x);
      const isMedal = pk.kind === 'medal' || pk.kind === 'medal_cache';
      const reach = isMedal ? this.params.medalReachFx : this.params.pickupReachFx;
      if (dx > reach) continue;
      let kindPenalty = 0;
      if (pk.kind === 'power') kindPenalty = 0;
      else if (pk.kind === 'retrofit_crate') kindPenalty = 6_000;
      else if (pk.kind === 'bomb') kindPenalty = 10_000;
      else kindPenalty = 28_000; // medals only when very close & idle
      const score = kindPenalty + dx * 2 + absInt(pk.y - p.y);
      if (score < bestScore) {
        bestScore = score;
        best = pk;
      }
    }
    return best;
  }

  /**
   * Imperfect human danger evaluation:
   *  - Ignores bullets younger than `bulletReactionTicks`.
   *  - Tracks only the `maxTrackedBullets` closest threats (tunnel vision under screen accumulation!).
   *  - Adds deterministic perceptual position noise (`dodgePerceptErrorFx`) so tight micro-gaps get misjudged.
   *  - Samples at coarser `dodgeStepTicks` over `dodgeHorizonTicks`.
   */
  private evaluateHumanDanger(
    world: WorldState,
    p: PlayerState,
    desiredMask: number,
    registry: ContentRegistry,
    focused: boolean,
  ): HumanDangerEval {
    const hitboxRFx = pilotHitboxRadiusFx(p);
    resolvePlayerBounds(WEAPON_PLANES[p.weaponId]);
    const boundMinX = PLAYER_BOUNDS.minXFx;
    const boundMaxX = PLAYER_BOUNDS.maxXFx;
    const boundMinY = PLAYER_BOUNDS.minYFx;
    const boundMaxY = PLAYER_BOUNDS.maxYFx;

    const scanR = this.params.dodgeScanRangeFx;
    const panicRSq = this.params.panicRadiusFx * this.params.panicRadiusFx;
    const minAge = this.params.bulletReactionTicks;
    const errAmp = this.params.dodgePerceptErrorFx;

    this.threatBuf.length = 0;
    const beams = this.beamBuf;
    const hazards = this.hazardBuf;
    beams.length = 0;
    hazards.length = 0;
    let nearbyBullets = 0;

    for (const b of world.pools.enemyBullets) {
      if (!b.active) continue;
      if (b.isBeam && b.lengthFx > 0) {
        if (b.telegraphTicks > BEAM_TELEGRAPH_DODGE_TICKS) continue;
        beams.push({
          x0: b.x,
          y0: b.y,
          vx: b.vx,
          vy: b.vy,
          angleAng: b.angleAng,
          angVel: b.beamAngVelAng,
          lengthFx: b.lengthFx,
          r: hitboxRFx + b.radiusFx,
          telegraphTicks: b.telegraphTicks,
        });
        continue;
      }
      if (b.telegraphTicks > 0) continue;
      const dx = b.x - p.x;
      const dy = b.y - p.y;
      if (absInt(dx) > scanR || absInt(dy) > scanR) continue;
      const dSq = dx * dx + dy * dy;
      if (dSq <= panicRSq) nearbyBullets += 1;
      // Reaction lag: bullets just fired haven't been processed yet!
      if (b.ageTicks < minAge) continue;
      // Ignore bullets clearly moving away & already past the ship
      const approach = dx * b.vx + dy * b.vy;
      if (approach > 0 && dSq > 4_096 * 4_096) continue;

      // Deterministic perceptual error per bullet uid (simulates misreading exact bullet edge)
      const h = hash32(this.seed, b.uid, 0x5045_5243);
      const ex = errAmp > 0 ? ((h & 255) - 128) * divTrunc(errAmp, 128) : 0;
      const ey = errAmp > 0 ? (((h >>> 8) & 255) - 128) * divTrunc(errAmp, 128) : 0;

      this.threatBuf.push({
        x: b.x + ex,
        y: b.y + ey,
        vx: b.vx,
        vy: b.vy,
        r: hitboxRFx + b.radiusFx,
        dSq,
      });
    }

    // Air enemies (body collision danger)
    for (const e of world.pools.enemies) {
      if (!e.active || e.hpSub <= 0 || e.layer !== 'air') continue;
      const dx = e.x - p.x;
      const dy = e.y - p.y;
      if (absInt(dx) > scanR || absInt(dy) > scanR) continue;
      this.threatBuf.push({
        x: e.x,
        y: e.y,
        vx: e.vx,
        vy: e.vy,
        r: hitboxRFx + e.bodyRadiusFx,
        dSq: dx * dx + dy * dy,
      });
    }

    // Ground/boss lethal hazards
    for (const h of world.pools.hazards) {
      if (!h.active) continue;
      if (h.kind === 'thermal_aura' || h.kind === 'slag_pool' || h.kind === 'mortar_zone' || h.kind === 'trench_wall') {
        if (h.telegraphTicks > 18) continue;
        hazards.push({
          x: h.x,
          y: h.y,
          shape: h.shape,
          r: hitboxRFx + h.radiusFx,
          halfW: h.halfWFx,
          halfH: h.halfHFx,
          telegraphTicks: h.telegraphTicks,
        });
      }
    }

    const boss = world.boss;
    const bossDef = boss.active && boss.bossId !== null ? registry.bosses[boss.bossId] : undefined;
    const airBossHullBox = bossDef !== undefined && bossDef.layer === 'air' ? bossDef.hullContactBox : undefined;

    if (
      (this.threatBuf.length === 0 && beams.length === 0 && hazards.length === 0 && airBossHullBox === undefined) ||
      p.iFrames >= this.params.dodgeHorizonTicks
    ) {
      return { needEvade: false, doomed: false, dirMask: 0, nearbyBullets, slipDirMask: 0, safe: true };
    }

    // Attention cap: only track the `maxTrackedBullets` nearest threats!
    if (this.threatBuf.length > this.params.maxTrackedBullets) {
      this.threatBuf.sort((a, b) => a.dSq - b.dSq);
      this.threatBuf.length = this.params.maxTrackedBullets;
    }

    // Mirrors `stepPlayerMovement`: Breakaway Mounts adds +96 Fx/empty socket for 90t; FOCUS halves speed;
    // Dive Planes overrides Strafe Rails on pure vertical input at 87.5% speed; Rails wins laterally/diagonally.
    let baseMoveFx = effectiveMoveSpeedFx(p);
    if (
      hasSystemFlag(p, SYS_FLAG.BREAKAWAY_MOUNTS) &&
      p.lastShatterTick !== TICK_NEVER &&
      world.tick >= p.lastShatterTick &&
      world.tick - p.lastShatterTick < SYSTEM_MODULE_PARAMS.breakawayDurationTicks
    ) {
      const empty = maxInt(0, p.combatStats.maxShieldCharges - p.shieldCharges);
      baseMoveFx = minInt(MAX_MOVE_SPEED_FX, baseMoveFx + empty * SYSTEM_MODULE_PARAMS.breakawaySpeedPerEmptyFx) & ~1;
    }
    const rails = focused && hasSystemFlag(p, SYS_FLAG.STRAFE_RAILS);
    const divePlanes = focused && hasSystemFlag(p, SYS_FLAG.DIVE_PLANES);
    const diveMoveFx = minInt(MAX_MOVE_SPEED_FX, scaleBps(baseMoveFx, SYSTEM_MODULE_PARAMS.divePlanesSpeedBps));
    const chill = (spd: number): number => (p.chillTicks > 0 ? scaleBps(spd, CHILL_SPEED_BPS) : spd);
    const baseSpeed = chill(baseMoveFx);
    const focusSpeed = chill(baseMoveFx >> 1);
    const diveSpeed = chill(diveMoveFx);
    const windX = boss.active && !boss.defeated && !boss.timedOut && boss.windActiveTicks > 0 ? boss.windForceFx : 0;

    const desiredDx = (desiredMask & INPUT_BIT.LEFT) !== 0 ? -1 : (desiredMask & INPUT_BIT.RIGHT) !== 0 ? 1 : 0;
    const desiredDy = (desiredMask & INPUT_BIT.UP) !== 0 ? -1 : (desiredMask & INPUT_BIT.DOWN) !== 0 ? 1 : 0;

    const horizon = this.params.dodgeHorizonTicks;
    const step = maxInt(1, this.params.dodgeStepTicks);
    const softClear = this.params.dodgeSoftClearanceFx;
    const safeClear = softClear + 512;

    let bestRank = Number.MAX_SAFE_INTEGER;
    let bestScore = Number.MIN_SAFE_INTEGER;
    let bestMask = 0;
    let secondMask = 0;
    let bestSlack = Number.MAX_SAFE_INTEGER;
    let desiredSoftSq = Number.MAX_SAFE_INTEGER;

    for (const [dx, dy] of EVADE_CANDIDATES) {
      const pureVert = dy !== 0 && dx === 0;
      const effDy = rails && (!pureVert || !divePlanes) ? 0 : dy;
      const candSpeed =
        rails && (!pureVert || !divePlanes)
          ? baseSpeed
          : divePlanes && pureVert
            ? diveSpeed
            : focused
              ? focusSpeed
              : baseSpeed;
      const candDiag = fxMul(FX_INV_SQRT2, candSpeed);
      const moveVx = dx * (effDy === 0 ? candSpeed : candDiag);
      let appliedWind = windX;
      if ((moveVx > 0 && appliedWind < 0) || (moveVx < 0 && appliedWind > 0)) {
        const maxOpp = divTrunc(absInt(moveVx), 2);
        appliedWind = clampInt(appliedWind, -maxOpp, maxOpp);
      }
      const vx = moveVx + appliedWind;
      const vy = effDy * (dx === 0 ? candSpeed : candDiag);

      let minSafeSq = Number.MAX_SAFE_INTEGER;
      let minSlack = Number.MAX_SAFE_INTEGER;
      let softSq = Number.MAX_SAFE_INTEGER;

      for (let t = step; t <= horizon; t += step) {
        const px = clampInt(p.x + vx * t, boundMinX, boundMaxX);
        const py = clampInt(p.y + vy * t, boundMinY, boundMaxY);

        for (let i = 0; i < this.threatBuf.length; i++) {
          const th = this.threatBuf[i]!;
          const bx = th.x + th.vx * t - px;
          const by = th.y + th.vy * t - py;
          const dSq = bx * bx + by * by;
          const slack = dSq - th.r * th.r;
          if (slack < minSlack) minSlack = slack;
          const safeR = th.r + safeClear;
          const safeSq = dSq - safeR * safeR;
          if (safeSq < minSafeSq) minSafeSq = safeSq;
          const softR = th.r + softClear;
          const sSq = dSq - softR * softR;
          if (sSq < softSq) softSq = sSq;
        }

        for (const bm of beams) {
          if (bm.telegraphTicks < t) {
            const activeSteps = maxInt(0, t - bm.telegraphTicks);
            const ang = (bm.angleAng + bm.angVel * activeSteps) & 1023;
            const x0 = bm.x0 + bm.vx * t;
            const y0 = bm.y0 + bm.vy * t;
            const x1 = x0 + fxMul(fxCos(ang), bm.lengthFx);
            const y1 = y0 + fxMul(fxSin(ang), bm.lengthFx);
            const dSq = distSqPointToSegment(x0, y0, x1, y1, px, py);
            const slack = dSq - bm.r * bm.r;
            if (slack < minSlack) minSlack = slack;
            const safeR = bm.r + BEAM_EXTRA_CLEARANCE_FX;
            const safeSq = dSq - safeR * safeR;
            if (safeSq < minSafeSq) minSafeSq = safeSq;
            const softR = bm.r + softClear;
            const sSq = dSq - softR * softR;
            if (sSq < softSq) softSq = sSq;
          }
        }

        for (const hz of hazards) {
          if (hz.telegraphTicks >= t) continue;
          let dSq: number;
          let r: number;
          if (hz.shape === 'rect') {
            const nx = clampInt(px, hz.x - hz.halfW, hz.x + hz.halfW);
            const ny = clampInt(py, hz.y - hz.halfH, hz.y + hz.halfH);
            const bx = nx - px;
            const by = ny - py;
            dSq = bx * bx + by * by;
            r = hitboxRFx;
          } else {
            const bx = hz.x - px;
            const by = hz.y - py;
            dSq = bx * bx + by * by;
            r = hz.r;
          }
          const slack = dSq - r * r;
          if (slack < minSlack) minSlack = slack;
          const safeR = r + safeClear;
          const safeSq = dSq - safeR * safeR;
          if (safeSq < minSafeSq) minSafeSq = safeSq;
          const softR = r + softClear;
          const sSq = dSq - softR * softR;
          if (sSq < softSq) softSq = sSq;
        }

        if (airBossHullBox !== undefined) {
          const cx = boss.x + boss.vx * t;
          const cy = boss.y + boss.vy * t;
          const nx = clampInt(px, cx - airBossHullBox.halfW, cx + airBossHullBox.halfW);
          const ny = clampInt(py, cy - airBossHullBox.halfH, cy + airBossHullBox.halfH);
          const bx = nx - px;
          const by = ny - py;
          const dSq = bx * bx + by * by;
          const r = hitboxRFx;
          const slack = dSq - r * r;
          if (slack < minSlack) minSlack = slack;
          const safeR = r + safeClear + 512;
          const safeSq = dSq - safeR * safeR;
          if (safeSq < minSafeSq) minSafeSq = safeSq;
          const softR = r + softClear;
          const sSq = dSq - softR * softR;
          if (sSq < softSq) softSq = sSq;
        }
      }

      if (dx === desiredDx && dy === desiredDy) desiredSoftSq = softSq;
      const rank = minSafeSq >= 0 ? 0 : minSlack >= 0 ? 1 : 2;
      // Mild preference to stay near center-bottom (humans avoid trapping themselves on screen walls)
      const endX = clampInt(p.x + vx * horizon, boundMinX, boundMaxX);
      const edgePenalty =
        endX < PLAYER_MIN_X_FX + 4_096 || endX > PLAYER_MAX_X_FX - 4_096 ? -500_000 : 0;
      const alignBonus = ((dx === desiredDx ? 1 : 0) + (dy === desiredDy ? 1 : 0)) * 200_000;
      const score = divTrunc(minSafeSq, 64) + edgePenalty + alignBonus;

      if (rank < bestRank || (rank === bestRank && score > bestScore)) {
        secondMask = bestMask;
        bestRank = rank;
        bestScore = score;
        bestMask = directionBits(dx, dy);
        bestSlack = minSlack;
      }
    }

    return {
      needEvade: desiredSoftSq < 0,
      doomed: bestSlack < 0,
      dirMask: bestMask,
      nearbyBullets,
      slipDirMask: secondMask,
      safe: bestRank === 0,
    };
  }

  /**
   * Computes one tick's input bitmask for `pilot`.
   */
  nextInput(world: WorldState, pilot: 0 | 1 = 0, registry: ContentRegistry = CONTENT_REGISTRY): number {
    const p = world.players[pilot];
    if (!p.active) return 0;

    // 1. Imperfect 3-tick PendingDeathbomb window
    if (p.status === 'PendingDeathbomb') {
      if (p.bombs <= 0) return 0;
      if (this.lastDeathbombRollTick !== world.tick - p.deathbombWindowTicks) {
        // Roll once per deathbomb trigger
        if (this.lastDeathbombRollTick < world.tick - 6) {
          this.lastDeathbombRollTick = world.tick;
          this.deathbombDecision = this.randBps() < this.params.deathbombChanceBps;
        }
      }
      return this.deathbombDecision ? INPUT_BIT.BOMB : 0;
    }
    if (p.status !== 'Alive') {
      // Reset attention on respawn
      this.lockedTargetUid = -1;
      this.dodgeCommitRemaining = 0;
      return 0;
    }

    if (this.panicBombCooldown > 0) this.panicBombCooldown -= 1;
    if (this.lockRemainingTicks > 0) this.lockRemainingTicks -= 1;
    if (this.retargetWaitTicks > 0) this.retargetWaitTicks -= 1;
    if (this.dodgeRecoveryRemaining > 0) this.dodgeRecoveryRemaining -= 1;
    if (this.firePauseRemaining > 0) this.firePauseRemaining -= 1;

    const inBoss = bossActive(world);

    // 2. Determine desired aim movement (with target lock, retarget delay, lag, drift, overshoot)
    let desiredX = PLAYFIELD_W_FX >> 1;
    let desiredY = this.params.holdYFx;
    let deadzone = inBoss ? this.params.bossAimDeadzoneFx : this.params.aimDeadzoneFx;

    // Quick nearby bullet count for pickup safety check
    let quickBullets = 0;
    const panicR = this.params.panicRadiusFx;
    for (const b of world.pools.enemyBullets) {
      if (!b.active || b.telegraphTicks > 0) continue;
      if (absInt(b.x - p.x) <= panicR && absInt(b.y - p.y) <= panicR) quickBullets += 1;
    }

    const pickup = !inBoss ? this.selectSafePickup(world, p, quickBullets) : null;
    let hasActiveTarget = false;
    /** W8d: a boss target is locked and the focused volley reaches it from here (`focusedVolleyReaches`). */
    let focusTargetInReach = false;

    if (pickup !== null && pickup.kind !== 'medal' && pickup.kind !== 'medal_cache') {
      // Divert to power / crate / bomb when safe
      desiredX = pickup.x;
      desiredY = clampInt(pickup.y + PICKUP_FALL_FX * 6, PLAYER_MIN_Y_FX + 12_000, PLAYER_MAX_Y_FX);
      deadzone = 1_024;
      hasActiveTarget = true;
    } else {
      let target = this.findEnemyByUid(world, this.lockedTargetUid);
      // Drop a non-boss lock once it slides level with or behind the ship (STAGE_TARGET_MIN_AHEAD_FX).
      if (target !== null && target.bossPartId === null && target.y > p.y - STAGE_TARGET_MIN_AHEAD_FX) target = null;
      if (target === null) {
        if (this.lockedTargetUid >= 0) {
          // Just lost target -> enter human retarget reaction delay
          this.lockedTargetUid = -1;
          this.retargetWaitTicks = this.params.retargetDelayTicks + nextInt(this.rng, 5) - 2;
        }
        if (this.retargetWaitTicks <= 0) {
          target = inBoss ? this.selectBossTarget(world, p, holdsFocusInBoss(world, p)) : this.selectStageTarget(world, p);
          if (target !== null) {
            this.lockedTargetUid = target.uid;
            this.lockRemainingTicks = this.params.targetStickyTicks;
            this.resetTargetHistory(target.x, target.y);
          }
        }
      } else {
        this.pushTargetPos(target.x, target.y);
        // Reconsider target only after sticky period expires
        if (this.lockRemainingTicks <= 0) {
          const candidate = inBoss ? this.selectBossTarget(world, p, holdsFocusInBoss(world, p)) : this.selectStageTarget(world, p);
          if (candidate !== null && candidate.uid !== target.uid) {
            // Switch only if clearly closer or current target is moving off-screen
            const curDist = absInt(target.x - p.x);
            const candDist = absInt(candidate.x - p.x);
            if (candDist + 6_144 < curDist || target.y > PLAYFIELD_H_FX - 10_240) {
              this.lockedTargetUid = -1;
              this.retargetWaitTicks = divTrunc(this.params.retargetDelayTicks, 2);
            } else {
              this.lockRemainingTicks = divTrunc(this.params.targetStickyTicks, 2);
            }
          }
        }
      }

      if (target !== null) {
        hasActiveTarget = true;
        focusTargetInReach = inBoss && holdsFocusInBoss(world, p) && focusedVolleyReaches(p, target, registry);
        const [lagX, lagY] = this.laggedTargetPos();
        // Slow sinusoidal human aim error drift (changes over ~2 seconds)
        const driftAng = (world.tick * 6 + this.aimDriftPhase) & 1023;
        const driftX = fxMul(fxSin(driftAng), this.params.aimErrorFx);
        desiredX = clampInt(lagX + driftX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX);

        // Preferred Y: HG-9 Iron Bastion (`wpn_flame`) must push closer to keep targets inside its 115–180 px hard range cap
        if (p.weaponId === 'wpn_flame') {
          const tier = getWeaponTier(registry.weapons.wpn_flame, p.weaponLevel);
          const cap = tier.hardRangeCapFx ?? 29_440;
          const idealDist = minInt(cap - 4_096, scaleBps(cap, this.params.flameRangeFracBps));
          const flameY = lagY + idealDist;
          desiredY = clampInt(minInt(this.params.holdYFx, maxInt(lagY + 12_288, flameY)), PLAYER_MIN_Y_FX + 18_432, PLAYER_MAX_Y_FX);
        } else if (inBoss) {
          desiredY = clampInt(maxInt(this.params.holdYFx, world.boss.y + 20_480), PLAYER_MIN_Y_FX + 24_576, PLAYER_MAX_Y_FX);
        } else {
          desiredY = this.params.holdYFx;
        }
      } else if (pickup !== null) {
        // Grab nearby medal while waiting/idle
        desiredX = pickup.x;
        desiredY = clampInt(pickup.y + PICKUP_FALL_FX * 6, PLAYER_MIN_Y_FX + 16_000, PLAYER_MAX_Y_FX);
      } else {
        // Mildly drift back toward center-bottom when no target
        desiredX = clampInt(this.lastTargetX + divTrunc((PLAYFIELD_W_FX >> 1) - this.lastTargetX, 2), PLAYER_MIN_X_FX, PLAYER_MAX_X_FX);
        desiredY = this.params.holdYFx;
      }
    }

    // Horizontal overshoot inertia when tracking moving targets
    let desiredMask = 0;
    const dxToAim = desiredX - p.x;
    const dyToAim = desiredY - p.y;
    const wantDirX = absInt(dxToAim) > deadzone ? (dxToAim > 0 ? 1 : -1) : 0;

    if (this.overshootRemainingTicks > 0) {
      this.overshootRemainingTicks -= 1;
      if (this.lastMoveDirX < 0) desiredMask |= INPUT_BIT.LEFT;
      else if (this.lastMoveDirX > 0) desiredMask |= INPUT_BIT.RIGHT;
    } else {
      if (wantDirX !== 0) {
        desiredMask |= wantDirX > 0 ? INPUT_BIT.RIGHT : INPUT_BIT.LEFT;
        this.lastMoveDirX = wantDirX;
      } else if (this.lastMoveDirX !== 0 && hasActiveTarget) {
        // Just arrived at target X -> overshoot slightly
        this.overshootRemainingTicks = this.params.overshootTicks;
        if (this.overshootRemainingTicks > 0) {
          desiredMask |= this.lastMoveDirX > 0 ? INPUT_BIT.RIGHT : INPUT_BIT.LEFT;
        }
        this.lastMoveDirX = 0;
      }
    }
    if (absInt(dyToAim) > deadzone) {
      desiredMask |= dyToAim > 0 ? INPUT_BIT.DOWN : INPUT_BIT.UP;
    }

    // 3. Dodging (takes priority over aiming!)
    // W8d: FOCUS while lined up on a boss target the focused volley reaches; dodge focused when a clean focused escape exists, otherwise let go
    // (and keep it released for the rest of a dodge committed unfocused).
    let focusHeld = focusTargetInReach && absInt(dxToAim) <= FOCUS_LINEUP_WINDOW_FX;
    let danger = this.evaluateHumanDanger(world, p, desiredMask, registry, focusHeld);
    const commitReleased = this.dodgeCommitRemaining > 0 && !this.dodgeCommitFocus;
    if (focusHeld && (commitReleased || (danger.needEvade && !danger.safe))) {
      focusHeld = false;
      danger = this.evaluateHumanDanger(world, p, desiredMask, registry, false);
    }

    // 4. Panic bomb when cornered or doomed
    if (canBomb(p) && this.panicBombCooldown <= 0) {
      const cornered =
        danger.doomed ||
        (p.shieldCharges <= 0 && danger.nearbyBullets >= this.params.panicBulletCount) ||
        danger.nearbyBullets >= this.params.panicBulletCount + 3;
      if (cornered) {
        this.panicBombCooldown = this.params.panicBombCooldownTicks;
        if (this.randBps() < this.params.panicBombChanceBps) {
          this.dodgeCommitRemaining = 0;
          return INPUT_BIT.BOMB | (focusHeld ? INPUT_BIT.FOCUS : 0);
        }
      }
    }

    let moveMask = desiredMask;
    let isDodging = false;

    if (this.dodgeCommitRemaining > 0) {
      this.dodgeCommitRemaining -= 1;
      moveMask = this.dodgeCommitMask;
      isDodging = true;
    } else if (danger.needEvade) {
      isDodging = true;
      // Cognitive-load-scaled dodge slip: humans rarely blunder on 1-2 isolated bullets,
      // but slip more often when swarmed by accumulated enemy crossfire.
      let effSlipBps = this.params.dodgeSlipBps;
      if (danger.nearbyBullets <= 1) effSlipBps = divTrunc(effSlipBps, 4);
      else if (danger.nearbyBullets === 2) effSlipBps = divTrunc(effSlipBps, 2);
      else if (danger.nearbyBullets > this.params.maxTrackedBullets) effSlipBps = divTrunc(effSlipBps * 3, 2);
      const slipped = this.randBps() < effSlipBps;
      const chosen = slipped ? (this.randBps() < 5_000 ? 0 : danger.slipDirMask) : danger.dirMask;
      this.dodgeCommitMask = chosen;
      this.dodgeCommitFocus = focusHeld;
      this.dodgeCommitRemaining = maxInt(0, this.params.dodgeCommitTicks - 1);
      this.dodgeRecoveryRemaining = this.params.dodgeRecoveryTicks;
      moveMask = chosen;
      this.overshootRemainingTicks = 0;
      this.lastMoveDirX = 0;
    } else if (this.dodgeRecoveryRemaining > 0) {
      // Brief post-dodge hesitation before snapping back onto target
      moveMask = 0;
    }

    // 5. Firing duty cycle (human autofire with brief lapses while dodging/repositioning)
    const dutyBps = inBoss ? this.params.bossFireDutyBps : this.params.stageFireDutyBps;
    if (this.firePauseRemaining <= 0 && this.randBps() >= dutyBps) {
      this.firePauseRemaining = 8 + nextInt(this.rng, 10);
    }
    let firing = this.firePauseRemaining <= 0;
    if (firing && isDodging && this.randBps() >= this.params.fireWhileDodgingBps) {
      firing = false;
    }

    return (firing ? INPUT_BIT.FIRE : 0) | (focusHeld ? INPUT_BIT.FOCUS : 0) | moveMask;
  }
}

/* ------------------------------------------------------------------ */
/* Convenience single-run driver                                       */
/* ------------------------------------------------------------------ */

export interface HumanRunOptions {
  readonly preset: HumanSkillPreset;
  /** Add held FIRE after the controller has made all its decisions, including its usual pause rolls. */
  readonly firePolicy?: 'ordinary' | 'continuous';
  readonly paramsOverride?: Partial<HumanBotParams> | undefined;
  readonly seed: number;
  readonly startSectorId: CampaignSectorId;
  readonly maxSectorIndex?: number | undefined;
  readonly p1WeaponId: WeaponId;
  readonly startWeaponLevel?: WeaponLevel | undefined;
  readonly threatRank?: number | undefined;
  readonly registry?: ContentRegistry | undefined;
  readonly practiceSnapshot?: readonly [PracticeBuildSnapshot | null, PracticeBuildSnapshot | null] | undefined;
  readonly startSegmentIndex?: number | undefined;
  readonly maxTicks?: number | undefined;
}

export function resolveHumanParams(preset: HumanSkillPreset, override?: Partial<HumanBotParams>): HumanBotParams {
  const base = HUMAN_BOT_PRESETS[preset];
  return override ? { ...base, ...override } : base;
}
