/**
 * Fire Sharker v1.0 — Reusable deterministic Campaign AI bots (`campaignBots.ts`).
 *
 * Pure-integer policies over `WorldState` (zero `Math.random`, zero wall clock) supporting:
 *  - Any single sector (`sec_1` .. `sec_4`+) OR continuous multi-sector Campaigns
 *  - Solo 1P and Simultaneous 2P Co-op (`mode: 'coop'`)
 *  - Oriented capsule beams (both active & telegraphing beams via `fxSegmentHitsCircle`)
 *  - Multi-core bosses (`isBossCoreUid` + independent `armorGroup` dismantling)
 *  - Rail bosses (`rail_traverse`), twin-orbit bosses (`twin_orbit`), and shutter bunkers
 */
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import type { PilotLoadout, RetrofitCommand, RunMode } from '@content/saveTypes';
import {
  DEFAULT_RUN_RULES,
  getWeaponTier,
  type BlueprintId,
  type BossId,
  type RunRules,
  type SectorId,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import {
  BOMB_BOSS_DAMAGE_CAP_SUB,
  BOSS_RESERVED_SLOTS,
  MAX_WEAPON_LEVEL,
  PLAYER_HITBOX_R_FX,
  PLAYER_MAX_X_FX,
  PLAYER_MAX_Y_FX,
  PLAYER_MIN_X_FX,
  PLAYER_MIN_Y_FX,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  TICK_HZ,
} from '@sim/constants';
import {
  FX_INV_SQRT2,
  absInt,
  clampInt,
  divTrunc,
  fxCos,
  fxMul,
  fxSegmentHitsCircle,
  fxSin,
  maxInt,
  minInt,
} from '@sim/math/fixed';
import {
  ReplayRecorder,
  encodeReplayJson,
  type ReplayFileV3,
} from '@sim/replay';
import type { EnemySlot, PickupSlot } from '@sim/state/pools';
import { computeStateHash, createWorldState, INPUT_BIT, type PlayerState, type WorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { isBossCoreUid } from '@sim/systems/boss';
import { applyRetrofitCommand, resolvePlayerLoadout } from '@sim/systems/progression';
import { initSectorTimeline } from '@sim/systems/timeline';

/* ------------------------------------------------------------------ */
/* Public types                                                        */
/* ------------------------------------------------------------------ */

export type CampaignBotStyle = 'baseline' | 'mastered';

export interface SectorRunTelemetry {
  readonly sectorId: SectorId;
  readonly sectorIndex: number;
  readonly startTick: number;
  readonly endTick: number;
  readonly clearTicks: number;
  readonly stageTicks: number;
  readonly bossTicks: number;
  readonly bossDefeated: boolean;
  readonly bossTimedOut: boolean;
  readonly fullDismantled: boolean;
  readonly destroyedHardpoints: number;
  readonly totalHardpoints: number;
  readonly powerRetentionUsedAtEnd: boolean;
}

export interface CampaignRunOptions {
  readonly style: CampaignBotStyle;
  readonly seed: number;
  readonly startSectorId: SectorId;
  /** Inclusive final sector index; defaults to `startSectorIndex` (single sector). */
  readonly maxSectorIndex?: number;
  readonly mode?: RunMode;
  readonly p1WeaponId?: WeaponId;
  readonly p2WeaponId?: WeaponId;
  readonly p1Loadout?: PilotLoadout;
  readonly p2Loadout?: PilotLoadout;
  readonly startWeaponLevel?: WeaponLevel;
  readonly rules?: Partial<RunRules>;
  readonly alreadyUnlockedBlueprints?: readonly BlueprintId[];
  readonly alreadyClearedBossIds?: readonly BossId[];
  readonly maxTicks?: number;
}

export interface CampaignRunResult {
  readonly world: WorldState;
  readonly clearTicks: number;
  readonly stageTicks: number;
  readonly bossTicks: number;
  readonly stateHash: number;
  readonly totalShatters: number;
  readonly sectors: readonly SectorRunTelemetry[];
  readonly retrofitCommands: readonly RetrofitCommand[];
}

/* ------------------------------------------------------------------ */
/* World factory                                                       */
/* ------------------------------------------------------------------ */

const EMPTY_MODULES = { shield_core: null, wingman: null, ordnance: null, avionics: null } as const;

export function createStarterPilotLoadout(weaponId: WeaponId): PilotLoadout {
  return {
    airframeId: 'chassis_balanced',
    primaryWeaponId: weaponId,
    primaryEvolutionId: null,
    secondaryWeaponId: null,
    secondaryEvolutionId: null,
    modules: EMPTY_MODULES,
  };
}

export function createCampaignWorld(opts: CampaignRunOptions): WorldState {
  const mode: RunMode = opts.mode ?? 'solo';
  const startSectorIndex = maxInt(0, CONTENT_REGISTRY.sectorOrder.indexOf(opts.startSectorId));
  const maxSectorIndex = opts.maxSectorIndex ?? startSectorIndex;
  const p1Def = opts.p1Loadout ?? createStarterPilotLoadout(opts.p1WeaponId ?? 'wpn_spread');
  const p2Def = opts.p2Loadout ?? createStarterPilotLoadout(opts.p2WeaponId ?? opts.p1WeaponId ?? 'wpn_spread');
  const p1Resolved = resolvePlayerLoadout(p1Def, CONTENT_REGISTRY, { secondaryUnlocked: false, masteryBps: 0 });
  const p2Resolved =
    mode === 'coop' ? resolvePlayerLoadout(p2Def, CONTENT_REGISTRY, { secondaryUnlocked: false, masteryBps: 0 }) : null;
  const rules: RunRules = {
    ...DEFAULT_RUN_RULES,
    maxWeaponLevel: MAX_WEAPON_LEVEL,
    startSectorIndex,
    maxSectorIndex,
    ...opts.rules,
  };
  const world = createWorldState({
    contentHash: CONTENT_HASH,
    runSeed: opts.seed >>> 0,
    mode,
    sectorId: opts.startSectorId,
    sectorIndex: startSectorIndex,
    loadouts: [p1Resolved, p2Resolved],
    startWeaponLevel: opts.startWeaponLevel ?? 1,
    initialAutofire: [false, false],
    initialRerolls: 0,
    rules,
  });
  initSectorTimeline(world, opts.startSectorId, startSectorIndex, CONTENT_REGISTRY, rules.startSegmentIndex);
  return world;
}

/* ------------------------------------------------------------------ */
/* Shared integer policy helpers                                       */
/* ------------------------------------------------------------------ */

const SHOT_SPEED_FX = 2048;
const AIM_DEADZONE_FX = 640;
const BOSS_AIM_DEADZONE_FX = 320;
const PICKUP_FALL_FX = 160;
const PICKUP_INTERCEPT_LEAD_TICKS = 6;

const EVADE_HORIZON_TICKS = 14;
const EVADE_SOFT_CLEARANCE_FX = 512;
const EVADE_SAFE_CLEARANCE_FX = 1_024;
const EVADE_SCAN_RANGE_FX = 20_000;
const EVADE_SLACK_BUCKET = 262_144;
/** Sidestep telegraphing capsule beams once they are within this many ticks of firing. */
const BEAM_TELEGRAPH_DODGE_TICKS = 20;
const BEAM_EXTRA_CLEARANCE_FX = 1_280; // 5 px extra clearance around beams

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

interface Danger {
  readonly needEvade: boolean;
  readonly doomed: boolean;
  readonly dirMask: number;
}

interface BeamObstacle {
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

interface HazardObstacle {
  readonly x: number;
  readonly y: number;
  readonly shape: 'circle' | 'rect';
  readonly r: number;
  readonly halfW: number;
  readonly halfH: number;
  readonly telegraphTicks: number;
  readonly softOnly: boolean;
}

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

function activeWeaponId(p: PlayerState): WeaponId {
  return p.activeWeaponSlot === 0
    ? p.loadout.primaryWeaponId
    : (p.loadout.secondaryWeaponId ?? p.loadout.primaryWeaponId);
}

function weaponShotSpeedFx(p: PlayerState): number {
  const tier = getWeaponTier(CONTENT_REGISTRY.weapons[activeWeaponId(p)], p.weaponLevel);
  return tier.emitters[0]?.speedFx ?? SHOT_SPEED_FX;
}

function distSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function moveTo(p: PlayerState, x: number, y: number, deadzone: number = AIM_DEADZONE_FX): number {
  let mask = 0;
  const dx = x - p.x;
  const dy = y - p.y;
  if (absInt(dx) > deadzone) mask |= dx > 0 ? INPUT_BIT.RIGHT : INPUT_BIT.LEFT;
  if (absInt(dy) > deadzone) mask |= dy > 0 ? INPUT_BIT.DOWN : INPUT_BIT.UP;
  return mask;
}

function directionBits(dirX: number, dirY: number): number {
  return (
    (dirX < 0 ? INPUT_BIT.LEFT : 0) |
    (dirX > 0 ? INPUT_BIT.RIGHT : 0) |
    (dirY < 0 ? INPUT_BIT.UP : 0) |
    (dirY > 0 ? INPUT_BIT.DOWN : 0)
  );
}

function canBomb(p: PlayerState): boolean {
  return p.bombs > 0 && !p.bombHolding && p.status === 'Alive';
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

function evaluateDanger(world: WorldState, p: PlayerState, desiredMask: number, minYFx: number = PLAYER_MIN_Y_FX): Danger {
  // Flat point-obstacle rows: x, y, vx, vy, combined hit radius.
  const obs: number[] = [];
  const beams: BeamObstacle[] = [];
  const hazards: HazardObstacle[] = [];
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
        r: PLAYER_HITBOX_R_FX + b.radiusFx,
        telegraphTicks: b.telegraphTicks,
      });
      continue;
    }
    if (b.telegraphTicks > 0) continue;
    if (absInt(b.x - p.x) > EVADE_SCAN_RANGE_FX || absInt(b.y - p.y) > EVADE_SCAN_RANGE_FX) continue;
    obs.push(b.x, b.y, b.vx, b.vy, PLAYER_HITBOX_R_FX + b.radiusFx);
  }
  for (const e of world.pools.enemies) {
    if (!e.active || e.hpSub <= 0 || e.layer !== 'air') continue;
    if (absInt(e.x - p.x) > EVADE_SCAN_RANGE_FX || absInt(e.y - p.y) > EVADE_SCAN_RANGE_FX) continue;
    obs.push(e.x, e.y, e.vx, e.vy, PLAYER_HITBOX_R_FX + e.radiusFx);
  }
  for (const h of world.pools.hazards) {
    if (!h.active) continue;
    if (h.kind === 'thermal_aura' || h.kind === 'slag_pool' || h.kind === 'mortar_zone') {
      if (h.telegraphTicks > 24) continue;
      hazards.push({
        x: h.x,
        y: h.y,
        shape: h.shape,
        r: PLAYER_HITBOX_R_FX + h.radiusFx,
        halfW: h.halfWFx,
        halfH: h.halfHFx,
        telegraphTicks: h.telegraphTicks,
        softOnly: false,
      });
    } else if (h.kind === 'cryo_zone' && h.telegraphTicks <= 16) {
      hazards.push({
        x: h.x,
        y: h.y,
        shape: h.shape,
        r: PLAYER_HITBOX_R_FX + h.radiusFx,
        halfW: h.halfWFx,
        halfH: h.halfHFx,
        telegraphTicks: h.telegraphTicks,
        softOnly: true,
      });
    }
  }
  const boss = world.boss;
  const bossDef = boss.active && boss.bossId !== null ? CONTENT_REGISTRY.bosses[boss.bossId] : undefined;
  const airBossHullBox = bossDef !== undefined && bossDef.layer === 'air' ? bossDef.hullContactBox : undefined;
  if ((obs.length === 0 && beams.length === 0 && hazards.length === 0 && airBossHullBox === undefined) || p.iFrames >= EVADE_HORIZON_TICKS) {
    return { needEvade: false, doomed: false, dirMask: 0 };
  }

  const speed = p.chillTicks > 0 ? divTrunc(p.loadout.moveSpeedFx * 7, 10) : p.loadout.moveSpeedFx;
  const diag = fxMul(FX_INV_SQRT2, speed);
  const windX = boss.active && !boss.defeated && !boss.timedOut && boss.windActiveTicks > 0 ? boss.windForceFx : 0;
  const desiredDx = (desiredMask & INPUT_BIT.LEFT) !== 0 ? -1 : (desiredMask & INPUT_BIT.RIGHT) !== 0 ? 1 : 0;
  const desiredDy = (desiredMask & INPUT_BIT.UP) !== 0 ? -1 : (desiredMask & INPUT_BIT.DOWN) !== 0 ? 1 : 0;

  let bestRank = Number.MAX_SAFE_INTEGER;
  let bestBucket = Number.MIN_SAFE_INTEGER;
  let bestBonus = -1;
  let bestMask = 0;
  let bestSlack = Number.MAX_SAFE_INTEGER;
  let desiredSoftSq = Number.MAX_SAFE_INTEGER;

  for (const [dx, dy] of EVADE_CANDIDATES) {
    const moveVx = dx * (dy === 0 ? speed : diag);
    let appliedWind = windX;
    if ((moveVx > 0 && appliedWind < 0) || (moveVx < 0 && appliedWind > 0)) {
      const maxOpp = divTrunc(absInt(moveVx), 2);
      appliedWind = clampInt(appliedWind, -maxOpp, maxOpp);
    }
    const vx = moveVx + appliedWind;
    const vy = dy * (dx === 0 ? speed : diag);
    let minSafeSq = Number.MAX_SAFE_INTEGER;
    let minSlack = Number.MAX_SAFE_INTEGER;
    let softSq = Number.MAX_SAFE_INTEGER;

    for (let t = 1; t <= EVADE_HORIZON_TICKS; t++) {
      const px = clampInt(p.x + vx * t, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX);
      const py = clampInt(p.y + vy * t, minYFx, PLAYER_MAX_Y_FX);

      for (let i = 0; i < obs.length; i += 5) {
        const r = at(obs, i + 4);
        const bx = at(obs, i) + at(obs, i + 2) * t - px;
        const by = at(obs, i + 1) + at(obs, i + 3) * t - py;
        const dSq = bx * bx + by * by;
        const slack = dSq - r * r;
        if (slack < minSlack) minSlack = slack;
        const safeSq = dSq - (r + EVADE_SAFE_CLEARANCE_FX) * (r + EVADE_SAFE_CLEARANCE_FX);
        if (safeSq < minSafeSq) minSafeSq = safeSq;
        const soft = dSq - (r + EVADE_SOFT_CLEARANCE_FX) * (r + EVADE_SOFT_CLEARANCE_FX);
        if (soft < softSq) softSq = soft;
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
          const softR = bm.r + EVADE_SOFT_CLEARANCE_FX;
          const soft = dSq - softR * softR;
          if (soft < softSq) softSq = soft;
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
          r = PLAYER_HITBOX_R_FX;
        } else {
          const bx = hz.x - px;
          const by = hz.y - py;
          dSq = bx * bx + by * by;
          r = hz.r;
        }
        if (hz.softOnly) {
          const soft = dSq - (r + EVADE_SOFT_CLEARANCE_FX) * (r + EVADE_SOFT_CLEARANCE_FX);
          if (soft < softSq) softSq = soft;
          const safeSq = dSq - (r + EVADE_SAFE_CLEARANCE_FX) * (r + EVADE_SAFE_CLEARANCE_FX);
          if (safeSq < minSafeSq) minSafeSq = safeSq;
        } else {
          const slack = dSq - r * r;
          if (slack < minSlack) minSlack = slack;
          const safeR = r + EVADE_SAFE_CLEARANCE_FX + 512;
          const safeSq = dSq - safeR * safeR;
          if (safeSq < minSafeSq) minSafeSq = safeSq;
          const softR = r + EVADE_SOFT_CLEARANCE_FX;
          const soft = dSq - softR * softR;
          if (soft < softSq) softSq = soft;
        }
      }

      if (airBossHullBox !== undefined) {
        const cx = boss.x + boss.vx * t;
        const cy = boss.y + boss.vy * t;
        const nx = clampInt(px, cx - airBossHullBox.halfW, cx + airBossHullBox.halfW);
        const ny = clampInt(py, cy - airBossHullBox.halfH, cy + airBossHullBox.halfH);
        const bx = nx - px;
        const by = ny - py;
        const dSq = bx * bx + by * by;
        const r = PLAYER_HITBOX_R_FX;
        const slack = dSq - r * r;
        if (slack < minSlack) minSlack = slack;
        const safeR = r + EVADE_SAFE_CLEARANCE_FX + 1_024;
        const safeSq = dSq - safeR * safeR;
        if (safeSq < minSafeSq) minSafeSq = safeSq;
        const softR = r + EVADE_SOFT_CLEARANCE_FX + 512;
        const soft = dSq - softR * softR;
        if (soft < softSq) softSq = soft;
      }
    }

    // For beams or lethal hazards still telegraphing beyond the 14t horizon, evaluate clearance at t = EVADE_HORIZON_TICKS
    // so a pilot inside the telegraph zone walks cleanly out well before ignition / detonation.
    if (beams.length > 0 || hazards.length > 0) {
      const endX = clampInt(p.x + vx * EVADE_HORIZON_TICKS, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX);
      const endY = clampInt(p.y + vy * EVADE_HORIZON_TICKS, minYFx, PLAYER_MAX_Y_FX);
      for (const bm of beams) {
        if (bm.telegraphTicks < EVADE_HORIZON_TICKS) continue;
        const x0 = bm.x0 + bm.vx * EVADE_HORIZON_TICKS;
        const y0 = bm.y0 + bm.vy * EVADE_HORIZON_TICKS;
        const x1 = x0 + fxMul(fxCos(bm.angleAng), bm.lengthFx);
        const y1 = y0 + fxMul(fxSin(bm.angleAng), bm.lengthFx);
        const dSq = distSqPointToSegment(x0, y0, x1, y1, endX, endY);
        const safeR = bm.r + BEAM_EXTRA_CLEARANCE_FX + 1_536;
        const safeSq = dSq - safeR * safeR;
        if (safeSq < minSafeSq) minSafeSq = safeSq;
        if (safeSq < softSq) softSq = safeSq;
        if (fxSegmentHitsCircle(x0, y0, x1, y1, endX, endY, bm.r + 512)) {
          minSlack = minInt(minSlack, dSq - (bm.r + 512) * (bm.r + 512));
        }
      }
      for (const hz of hazards) {
        if (hz.softOnly || hz.telegraphTicks < EVADE_HORIZON_TICKS) continue;
        let dSq: number;
        let r: number;
        if (hz.shape === 'rect') {
          const nx = clampInt(endX, hz.x - hz.halfW, hz.x + hz.halfW);
          const ny = clampInt(endY, hz.y - hz.halfH, hz.y + hz.halfH);
          const bx = nx - endX;
          const by = ny - endY;
          dSq = bx * bx + by * by;
          r = PLAYER_HITBOX_R_FX;
        } else {
          const bx = hz.x - endX;
          const by = hz.y - endY;
          dSq = bx * bx + by * by;
          r = hz.r;
        }
        const safeR = r + EVADE_SAFE_CLEARANCE_FX + 1_536;
        const safeSq = dSq - safeR * safeR;
        if (safeSq < minSafeSq) minSafeSq = safeSq;
        if (safeSq < softSq) softSq = safeSq;
      }
    }

    if (dx === desiredDx && dy === desiredDy) desiredSoftSq = softSq;
    const rank = minSafeSq >= 0 ? 0 : minSlack >= 0 ? 1 : 2;
    const bucket = divTrunc(minSafeSq, EVADE_SLACK_BUCKET);
    const bonus = (dx === desiredDx ? 1 : 0) + (dy === desiredDy ? 1 : 0) + (dx === 0 && dy === 0 ? 1 : 0);
    const better =
      rank < bestRank ||
      (rank === bestRank &&
        (rank === 2
          ? bucket > bestBucket || (bucket === bestBucket && bonus > bestBonus)
          : bonus > bestBonus || (bonus === bestBonus && bucket > bestBucket)));
    if (better) {
      bestRank = rank;
      bestBucket = bucket;
      bestBonus = bonus;
      bestMask = directionBits(dx, dy);
      bestSlack = minSlack;
    }
  }
  return { needEvade: desiredSoftSq < 0, doomed: bestSlack < 0, dirMask: bestMask };
}

function enemyOnField(e: EnemySlot): boolean {
  return e.active && e.hpSub > 0 && e.shutterOpen && e.y > -4_096 && e.y < PLAYFIELD_H_FX;
}

function isBossPart(e: EnemySlot): boolean {
  return e.active && e.bossPartId !== null && e.hpSub > 0;
}

function isHardpoint(e: EnemySlot, world: WorldState): boolean {
  return isBossPart(e) && !isBossCoreUid(world.boss, e.uid) && e.shutterOpen;
}

function bossActive(world: WorldState): boolean {
  const boss = world.boss;
  return boss.active && !boss.defeated && !boss.timedOut;
}

function nearestEnemy(
  world: WorldState,
  p: PlayerState,
  filter: (e: EnemySlot) => boolean,
  weight: (e: EnemySlot) => number = () => 1,
): EnemySlot | null {
  let best: EnemySlot | null = null;
  let bestD = Number.MAX_SAFE_INTEGER;
  for (const e of world.pools.enemies) {
    if (!filter(e)) continue;
    const d = divTrunc(distSq(e.x, e.y, p.x, p.y), weight(e));
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

function nearestBossPartByX(world: WorldState, p: PlayerState, filter: (e: EnemySlot) => boolean): EnemySlot | null {
  let best: EnemySlot | null = null;
  let bestScore = Number.MAX_SAFE_INTEGER;
  for (const e of world.pools.enemies) {
    if (!filter(e)) continue;
    const score = absInt(e.x - p.x) * 4 + (PLAYFIELD_H_FX - e.y);
    if (score < bestScore) {
      bestScore = score;
      best = e;
    }
  }
  return best;
}

function catchablePickup(world: WorldState, p: PlayerState): PickupSlot | null {
  let best: PickupSlot | null = null;
  let bestScore = Number.MAX_SAFE_INTEGER;
  for (const pk of world.pools.pickups) {
    if (!pk.active) continue;
    if (pk.kind !== 'power' && pk.kind !== 'retrofit_crate' && pk.kind !== 'bomb') continue;
    if (pk.y < 0 || pk.y > PLAYFIELD_H_FX) continue;
    const score = (pk.kind === 'power' ? 0 : 20_000) + absInt(pk.x - p.x) * 2 + absInt(pk.y - p.y);
    if (score < bestScore) {
      bestScore = score;
      best = pk;
    }
  }
  return best;
}

function pickupIntercept(pk: PickupSlot, minY: number): number {
  return maxInt(minY, pk.y + PICKUP_FALL_FX * PICKUP_INTERCEPT_LEAD_TICKS);
}

const SINE_AMPLITUDE_FX = 7_680;
const SEA_DRIFT_AMPLITUDE_FX = 3_072;
const HOVER_TICKS = 240;
const STRAFE_DURATION_TICKS = 240;

function predictX(p: PlayerState, e: EnemySlot): number {
  const shotSpeed = maxInt(1, weaponShotSpeedFx(p));
  const travel = clampInt(divTrunc(p.y - e.y, shotSpeed), 0, 60);
  switch (e.path) {
    case 'sine':
      return e.spawnX + fxMul(fxSin(((e.ageTicks + travel) * 8) & 1023), SINE_AMPLITUDE_FX);
    case 'sea_drift':
      return e.spawnX + fxMul(fxSin(((e.ageTicks + travel) * 4) & 1023), SEA_DRIFT_AMPLITUDE_FX);
    case 'dive':
      return e.x + divTrunc(e.vx * travel, 2);
    case 'rail':
      return e.spawnX;
    default:
      return clampInt(e.x + e.vx * travel, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX);
  }
}

function ticksLeft(p: PlayerState, e: EnemySlot): number {
  if (e.path === 'hover_then_leave') return maxInt(0, HOVER_TICKS - e.ageTicks) + 20;
  if (e.path === 'strafe_h') return maxInt(0, STRAFE_DURATION_TICKS - e.ageTicks) + 20;
  if (e.vy > 0) return divTrunc(p.y - e.y, e.vy);
  if (e.vy < 0) return divTrunc(e.y + 10_240, -e.vy);
  return Number.MAX_SAFE_INTEGER;
}

/* ------------------------------------------------------------------ */
/* Baseline bot policy (starter MK-I, burst fire, clean boss clear)    */
/* ------------------------------------------------------------------ */

const BASELINE_HOLD_Y_FX = 74_000;
const BASELINE_AIR_STANDOFF_FX = 9_500;
const BASELINE_BOSS_STANDOFF_FX = 13_500;
/**
 * Burst fire: 30 of every 95 ticks on stage and 30 of every 56 ticks on boss — 30 is the LCM
 * of all weapon cooldowns (3t Beam, 5t Flame/Lv4 Spread, 6t Spread), ensuring exact weapon parity.
 */
const BASELINE_STAGE_FIRE_PERIOD_TICKS = 90;
const BASELINE_STAGE_FIRE_ON_TICKS = 60;
const BASELINE_BOSS_FIRE_PERIOD_TICKS = 60;
const BASELINE_BOSS_FIRE_ON_TICKS = 48;
const BASELINE_WEAVE_AMPLITUDE_FX = 1_536;
const BASELINE_PICKUP_REACH_FX = 38_000;
const BASELINE_PICKUP_MIN_Y_FX = 10_000;

function isDropCarrier(e: EnemySlot): boolean {
  return enemyOnField(e) && e.bossPartId === null && e.layer === 'air' && e.guaranteedDrop !== null;
}

function dropCarrierOnField(world: WorldState, p: PlayerState): EnemySlot | null {
  return nearestEnemy(world, p, isDropCarrier);
}

/** Picks an unarmored core if available, otherwise strips hardpoints of the nearest group first. */
function selectBossTarget(world: WorldState, p: PlayerState, preferHardpoints: boolean): EnemySlot | null {
  if (preferHardpoints) {
    let best: EnemySlot | null = null;
    let bestScore = Number.MAX_SAFE_INTEGER;
    for (const e of world.pools.enemies) {
      if (!isHardpoint(e, world)) continue;
      const score = divTrunc(e.hpSub, 1_000) + divTrunc(absInt(e.x - p.x), 2_000);
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    if (best !== null) return best;
  } else {
    const hardpoint = nearestBossPartByX(world, p, (e) => isHardpoint(e, world));
    if (hardpoint !== null) return hardpoint;
  }
  // Prefer an unarmored (`!coreArmoredAtTickStart`) core before an armored core.
  const openCore = nearestBossPartByX(
    world,
    p,
    (e) => isBossPart(e) && isBossCoreUid(world.boss, e.uid) && !e.coreArmoredAtTickStart,
  );
  if (openCore !== null) return openCore;
  return nearestBossPartByX(world, p, (e) => isBossPart(e) && (isBossCoreUid(world.boss, e.uid) || e.shutterOpen));
}

function baselineAim(world: WorldState, p: PlayerState, carrier: EnemySlot | null): number {
  const boss = bossActive(world);
  if (!boss && carrier === null) {
    const pk = catchablePickup(world, p);
    if (pk !== null && pk.y > BASELINE_PICKUP_MIN_Y_FX && absInt(pk.x - p.x) < BASELINE_PICKUP_REACH_FX) {
      return moveTo(p, pk.x, pickupIntercept(pk, BASELINE_PICKUP_MIN_Y_FX));
    }
  }
  const target = boss
    ? selectBossTarget(world, p, false)
    : carrier ?? nearestEnemy(world, p, enemyOnField);
  if (target === null) return moveTo(p, divTrunc(PLAYFIELD_W_FX, 2), BASELINE_HOLD_Y_FX);

  const bossLeadTicks = clampInt(divTrunc(maxInt(0, p.y - target.y), maxInt(1, weaponShotSpeedFx(p))), 1, 5);
  let aimX = target.bossPartId !== null ? target.x + world.boss.vx * bossLeadTicks : predictX(p, target);
  if (target.bossPartId !== null && !isBossCoreUid(world.boss, target.uid) && target.y < world.boss.y) {
    aimX += target.x >= world.boss.x ? 1_536 : -1_536;
  }
  if (carrier === null && world.tick % BASELINE_STAGE_FIRE_PERIOD_TICKS >= BASELINE_STAGE_FIRE_ON_TICKS && !boss) {
    aimX += fxMul(fxSin((world.tick * 24) & 1023), BASELINE_WEAVE_AMPLITUDE_FX);
  }
  const flameCapY = activeWeaponId(p) === 'wpn_flame' ? target.y + 42_000 : PLAYER_MAX_Y_FX;
  const holdY =
    target.bossPartId !== null
      ? minInt(flameCapY, maxInt(world.boss.y + BASELINE_BOSS_STANDOFF_FX, target.y + BASELINE_BOSS_STANDOFF_FX))
      : target.layer === 'air'
        ? minInt(flameCapY, maxInt(PLAYER_MIN_Y_FX + 8_192, target.y + BASELINE_AIR_STANDOFF_FX))
        : minInt(flameCapY, BASELINE_HOLD_Y_FX);
  return moveTo(p, clampInt(aimX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), clampInt(holdY, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX), boss ? BOSS_AIM_DEADZONE_FX : AIM_DEADZONE_FX);
}

function baselinePilotInput(world: WorldState, pilot: 0 | 1): number {
  const p = world.players[pilot];
  if (!p.active) return 0;
  if (p.status === 'PendingDeathbomb') return p.bombs > 0 ? INPUT_BIT.BOMB : 0;
  if (p.status !== 'Alive') return 0;
  const boss = bossActive(world);
  const carrier = boss ? null : dropCarrierOnField(world, p);
  const firing = boss
    ? world.tick % BASELINE_BOSS_FIRE_PERIOD_TICKS < BASELINE_BOSS_FIRE_ON_TICKS
    : carrier !== null || world.tick % BASELINE_STAGE_FIRE_PERIOD_TICKS < BASELINE_STAGE_FIRE_ON_TICKS;
  const desired = baselineAim(world, p, carrier);
  const danger = evaluateDanger(world, p, desired);
  if (danger.doomed && canBomb(p)) return INPUT_BIT.BOMB;
  if (danger.needEvade) return (firing && !danger.doomed ? INPUT_BIT.FIRE : 0) | danger.dirMask;
  return (firing ? INPUT_BIT.FIRE : 0) | desired;
}

/* ------------------------------------------------------------------ */
/* Mastered bot policy (EDF air clear, Full Dismantle, 1 boss bomb)    */
/* ------------------------------------------------------------------ */

const MASTERED_HOLD_Y_FX = 48_000;
const MASTERED_PICKUP_MIN_Y_FX = 12_000;
const MASTERED_PICKUP_LAST_Y_FX = 84_000;
const MASTERED_REGROUP_TICKS = 90;
const MASTERED_REGROUP_X_FX = 34_560;
const MASTERED_FRONT_STANDOFF_FX = 9_500;
const MASTERED_REAR_STANDOFF_FX = 11_500;
const MASTERED_REAR_OUTWARD_OFFSET_FX = 1_200;
const MASTERED_CORE_STANDOFF_FX = 10_600;
const MASTERED_STAGE_DPS_SUB = 16_000;

type StageObjective = { readonly enemy: EnemySlot } | { readonly powerPickup: PickupSlot };

function masteredBossStandpoint(world: WorldState, p: PlayerState, part: EnemySlot): readonly [number, number] {
  const boss = world.boss;
  const shotSpeed = maxInt(1, weaponShotSpeedFx(p));
  if (isBossCoreUid(boss, part.uid)) {
    const travel = divTrunc(MASTERED_CORE_STANDOFF_FX, shotSpeed);
    return [clampInt(part.x + boss.vx * travel, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), part.y + MASTERED_CORE_STANDOFF_FX];
  }
  if (part.y < boss.y) {
    const outward = part.x >= boss.x ? 1 : -1;
    const travel = divTrunc(MASTERED_REAR_STANDOFF_FX, shotSpeed);
    return [
      clampInt(part.x + boss.vx * travel + outward * MASTERED_REAR_OUTWARD_OFFSET_FX, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX),
      part.y + MASTERED_REAR_STANDOFF_FX,
    ];
  }
  const travel = divTrunc(MASTERED_FRONT_STANDOFF_FX, shotSpeed);
  return [clampInt(part.x + boss.vx * travel, PLAYER_MIN_X_FX, PLAYER_MAX_X_FX), part.y + MASTERED_FRONT_STANDOFF_FX];
}

function bossBombReady(world: WorldState, p: PlayerState, bombsUsedBeforeBoss: number): boolean {
  const boss = world.boss;
  if (p.stats.bombsUsed > bombsUsedBeforeBoss || !bossActive(world) || boss.entryRemainingTicks > 0) return false;
  let alive = 0;
  let minHp = Number.MAX_SAFE_INTEGER;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i);
    if (!isHardpoint(slot, world)) continue;
    alive += 1;
    minHp = minInt(minHp, slot.hpSub);
  }
  const bossCap = boss.bossId !== null ? CONTENT_REGISTRY.bosses[boss.bossId].bombDamageCapSub : BOMB_BOSS_DAMAGE_CAP_SUB;
  return alive === 2 && minHp > divTrunc(bossCap, 2);
}

function masteredStageObjective(world: WorldState, p: PlayerState): StageObjective | null {
  let best: StageObjective | null = null;
  let bestBucket = Number.MAX_SAFE_INTEGER;
  let bestKey = Number.MAX_SAFE_INTEGER;
  const speed = maxInt(1, p.loadout.moveSpeedFx);
  const consider = (objective: StageObjective, cost: number, deadline: number, carrier: boolean): void => {
    if (deadline <= 0) return;
    const bucket = cost <= deadline || (carrier && divTrunc(cost, 4) <= deadline) ? 0 : 1;
    const key = carrier ? divTrunc(deadline, 4) : deadline;
    const ordered = bucket === 0 ? key : -(deadline - cost);
    if (bucket < bestBucket || (bucket === bestBucket && ordered < bestKey)) {
      bestBucket = bucket;
      bestKey = ordered;
      best = objective;
    }
  };
  const shotSpeed = maxInt(1, weaponShotSpeedFx(p));
  for (const e of world.pools.enemies) {
    if (!enemyOnField(e) || e.bossPartId !== null || e.layer !== 'air') continue;
    const cost =
      divTrunc(absInt(e.x - p.x), speed) +
      divTrunc(absInt(p.y - e.y), shotSpeed) +
      divTrunc(e.hpSub * TICK_HZ, MASTERED_STAGE_DPS_SUB);
    consider({ enemy: e }, cost, ticksLeft(p, e), e.guaranteedDrop !== null);
  }
  for (const pk of world.pools.pickups) {
    if (!pk.active || pk.kind !== 'power' || pk.y < 0 || pk.y > MASTERED_PICKUP_LAST_Y_FX) continue;
    consider(
      { powerPickup: pk },
      divTrunc(absInt(pk.x - p.x), speed),
      divTrunc(MASTERED_PICKUP_LAST_Y_FX - pk.y, PICKUP_FALL_FX),
      false,
    );
  }
  if (best !== null) return best;
  let any: EnemySlot | null = null;
  let anyScore = Number.MAX_SAFE_INTEGER;
  for (const e of world.pools.enemies) {
    if (!enemyOnField(e) || e.bossPartId !== null || e.layer !== 'air') continue;
    const d = distSq(e.x, e.y, p.x, p.y);
    if (d < anyScore) {
      anyScore = d;
      any = e;
    }
  }
  return any === null ? null : { enemy: any };
}

function regrouping(world: WorldState): boolean {
  const t = world.timeline;
  if (t.segmentKind !== 'fixed_set_piece') return false;
  const seg = CONTENT_REGISTRY.sectors[t.sectorId].segments[t.segmentIndex];
  return seg !== undefined && seg.kind === 'fixed_set_piece' && t.segmentTick >= seg.durationTicks - MASTERED_REGROUP_TICKS;
}

function masteredAim(world: WorldState, p: PlayerState, pilot: 0 | 1): number {
  if (bossActive(world)) {
    // In 2P co-op, P2 prefers right-side hardpoints/cores while P1 prefers left-side so both hulls melt in parallel!
    let part: EnemySlot | null = null;
    if (world.mode === 'coop' && pilot === 1) {
      let bestScore = Number.MAX_SAFE_INTEGER;
      for (const e of world.pools.enemies) {
        if (!isHardpoint(e, world)) continue;
        const rightBias = e.x >= world.boss.x ? 0 : 12_000;
        const score = rightBias + divTrunc(e.hpSub, 1_000);
        if (score < bestScore) {
          bestScore = score;
          part = e;
        }
      }
      if (part === null) {
        part =
          nearestBossPartByX(world, p, (e) => isBossPart(e) && isBossCoreUid(world.boss, e.uid) && !e.coreArmoredAtTickStart) ??
          nearestBossPartByX(world, p, (e) => isBossPart(e) && (isBossCoreUid(world.boss, e.uid) || e.shutterOpen));
      }
    } else {
      part = selectBossTarget(world, p, true);
    }
    if (part === null) return 0;
    const [tx, ty] = masteredBossStandpoint(world, p, part);
    return moveTo(p, tx, ty, BOSS_AIM_DEADZONE_FX);
  }
  const objective = masteredStageObjective(world, p);
  if (objective !== null) {
    if ('powerPickup' in objective) {
      const pk = objective.powerPickup;
      return moveTo(p, pk.x, pk.y > MASTERED_HOLD_Y_FX ? pickupIntercept(pk, MASTERED_PICKUP_MIN_Y_FX) : MASTERED_HOLD_Y_FX);
    }
    return moveTo(p, predictX(p, objective.enemy), MASTERED_HOLD_Y_FX);
  }
  if (regrouping(world)) return moveTo(p, MASTERED_REGROUP_X_FX, MASTERED_HOLD_Y_FX);
  const pk = catchablePickup(world, p);
  if (pk !== null) return moveTo(p, pk.x, pickupIntercept(pk, MASTERED_PICKUP_MIN_Y_FX));
  const ground = nearestEnemy(world, p, enemyOnField);
  if (ground !== null) return moveTo(p, predictX(p, ground), MASTERED_HOLD_Y_FX);
  return moveTo(p, MASTERED_REGROUP_X_FX, MASTERED_HOLD_Y_FX);
}

function masteredPilotInput(world: WorldState, pilot: 0 | 1, bombsUsedBeforeBoss: number): number {
  const p = world.players[pilot];
  if (!p.active) return 0;
  if (p.status === 'PendingDeathbomb') return p.bombs > 0 ? INPUT_BIT.BOMB : 0;
  if (p.status !== 'Alive') return 0;
  const desired = masteredAim(world, p, pilot);
  const danger = evaluateDanger(world, p, desired);
  if (canBomb(p) && (danger.doomed || bossBombReady(world, p, bombsUsedBeforeBoss))) return INPUT_BIT.BOMB;
  if (danger.needEvade) return INPUT_BIT.FIRE | danger.dirMask;
  return INPUT_BIT.FIRE | desired;
}

/* ------------------------------------------------------------------ */
/* Public runner                                                       */
/* ------------------------------------------------------------------ */

export function campaignBotInput(
  style: CampaignBotStyle,
  world: WorldState,
  pilot: 0 | 1 = 0,
  bombsUsedBeforeBoss = 0,
): number {
  return style === 'baseline' ? baselinePilotInput(world, pilot) : masteredPilotInput(world, pilot, bombsUsedBeforeBoss);
}

export function runCampaignBot(opts: CampaignRunOptions): CampaignRunResult {
  const world = createCampaignWorld(opts);
  const startSectorIndex = maxInt(0, CONTENT_REGISTRY.sectorOrder.indexOf(opts.startSectorId));
  const maxSectorIndex = opts.maxSectorIndex ?? startSectorIndex;
  const maxTicks = opts.maxTicks ?? (maxSectorIndex - startSectorIndex + 1) * 20_000;
  const unlockedBps = opts.alreadyUnlockedBlueprints ?? [];
  const clearedBossIds = opts.alreadyClearedBossIds ?? [];
  const stepOpts = { maxSectorIndex, alreadyUnlockedBlueprints: unlockedBps, alreadyClearedBossIds: clearedBossIds };
  const retrofitCommands: RetrofitCommand[] = [];
  const sectors: SectorRunTelemetry[] = [];

  let currentSectorId: SectorId = world.timeline.sectorId;
  let currentSectorIndex = world.timeline.sectorIndex;
  let currentSectorStartTick = 0;
  let currentBossSpawnTick = -1;
  let bombsUsedBeforeBoss: [number, number] = [0, 0];
  let lastBossDefeated = false;
  let lastBossTimedOut = false;
  let lastFullDismantled = false;
  let lastDestroyedHardpoints = 0;
  let lastTotalHardpoints = 0;

  while (world.tick < maxTicks) {
    // Auto-resolve any open Retrofit / Hades Draft offer (both P1 and P2 in co-op) with pick_0.
    if (world.phase === 'RetrofitOffer' && world.retrofitOffer.active) {
      let progressed = false;
      for (const pilot of [0, 1] as const) {
        const hasChoice =
          world.retrofitOffer.options[pilot].length > 0 || world.retrofitOffer.draftOptions[pilot].length > 0;
        if (!world.retrofitOffer.confirmed[pilot] && hasChoice) {
          const cmd: RetrofitCommand = { atTick: world.tick, pilot, action: 'pick_0' };
          if (applyRetrofitCommand(world, cmd, CONTENT_REGISTRY)) {
            retrofitCommands.push(cmd);
            progressed = true;
          }
        }
      }
      if (progressed) continue;
      break;
    }
    if (world.phase !== 'Playing') break;

    const p1Mask = campaignBotInput(opts.style, world, 0, bombsUsedBeforeBoss[0]);
    const p2Mask = world.mode === 'coop' ? campaignBotInput(opts.style, world, 1, bombsUsedBeforeBoss[1]) : 0;
    const prevSectorIndex = world.timeline.sectorIndex;
    const prevRetention = world.players[0].powerRetentionUsedThisAct;
    stepWorld(world, p1Mask, p2Mask, CONTENT_REGISTRY, stepOpts);

    if (currentBossSpawnTick < 0 && world.boss.active) {
      currentBossSpawnTick = world.tick;
      bombsUsedBeforeBoss = [world.players[0].stats.bombsUsed, world.players[1].stats.bombsUsed];
    }
    if (world.boss.defeated || world.boss.timedOut) {
      lastBossDefeated = world.boss.defeated;
      lastBossTimedOut = world.boss.timedOut;
      lastFullDismantled = world.boss.fullDismantled;
      lastDestroyedHardpoints = world.boss.destroyedHardpoints;
      lastTotalHardpoints = world.boss.totalHardpoints;
    }

    if (world.timeline.sectorIndex !== prevSectorIndex) {
      const stageTicks = currentBossSpawnTick >= 0 ? currentBossSpawnTick - currentSectorStartTick : world.tick - currentSectorStartTick;
      const clearTicks = world.tick - currentSectorStartTick;
      sectors.push({
        sectorId: currentSectorId,
        sectorIndex: currentSectorIndex,
        startTick: currentSectorStartTick,
        endTick: world.tick,
        clearTicks,
        stageTicks,
        bossTicks: clearTicks - stageTicks,
        bossDefeated: lastBossDefeated,
        bossTimedOut: lastBossTimedOut,
        fullDismantled: lastFullDismantled,
        destroyedHardpoints: lastDestroyedHardpoints,
        totalHardpoints: lastTotalHardpoints,
        powerRetentionUsedAtEnd: prevRetention,
      });
      currentSectorId = world.timeline.sectorId;
      currentSectorIndex = world.timeline.sectorIndex;
      currentSectorStartTick = world.tick;
      currentBossSpawnTick = -1;
      lastBossDefeated = false;
      lastBossTimedOut = false;
      lastFullDismantled = false;
      lastDestroyedHardpoints = 0;
      lastTotalHardpoints = 0;
    }
  }

  // Record final sector telemetry.
  const finalStageTicks =
    currentBossSpawnTick >= 0 ? currentBossSpawnTick - currentSectorStartTick : world.tick - currentSectorStartTick;
  const finalClearTicks = world.tick - currentSectorStartTick;
  sectors.push({
    sectorId: currentSectorId,
    sectorIndex: currentSectorIndex,
    startTick: currentSectorStartTick,
    endTick: world.tick,
    clearTicks: finalClearTicks,
    stageTicks: finalStageTicks,
    bossTicks: finalClearTicks - finalStageTicks,
    bossDefeated: lastBossDefeated || world.boss.defeated,
    bossTimedOut: lastBossTimedOut || world.boss.timedOut,
    fullDismantled: lastFullDismantled || world.boss.fullDismantled,
    destroyedHardpoints: lastDestroyedHardpoints || world.boss.destroyedHardpoints,
    totalHardpoints: lastTotalHardpoints || world.boss.totalHardpoints,
    powerRetentionUsedAtEnd: world.players[0].powerRetentionUsedThisAct,
  });

  const firstStage = sectors[0]?.stageTicks ?? 0;
  return {
    world,
    clearTicks: world.tick,
    stageTicks: firstStage,
    bossTicks: world.tick - firstStage,
    stateHash: computeStateHash(world),
    totalShatters: world.players[0].stats.shatters + world.players[1].stats.shatters,
    sectors,
    retrofitCommands,
  };
}

export const GOLDEN_SECTOR_SEEDS: Readonly<Record<SectorId, number>> = {
  sec_1_emerald_foothills: 20261001,
  sec_2_azure_armada: 20261002,
  sec_3_foundry_rail: 20261003,
  sec_4_scorched_dune: 20261004,
  sec_5_frostbound_perimeter: 20261005,
  sec_6_sky_citadel: 20261006,
};

/**
 * Frozen v0.6 per-sector golden `finalStateHash` values (1,000 ticks, `mastered` Spread bot,
 * `GOLDEN_SECTOR_SEEDS`). Asserted across Node, Chromium, and Firefox so any cross-engine
 * determinism drift fails immediately even if all engines drift identically.
 * Re-frozen for Wave 3 final Core Sectors 1–6 Toaplan spline/formation/heavy-vehicle overhaul, Final
 * Release Council remediation, and built-in Classic 10-Stage Campaign integration into `CONTENT_REGISTRY`
 * (which shifts `CONTENT_HASH` inside `WorldState` while Core Sector 1–6 trajectories remain unchanged).
 */
export const GOLDEN_SECTOR_HASHES: Readonly<Record<SectorId, number>> = {
  sec_1_emerald_foothills: 0x9a6417f7,
  sec_2_azure_armada: 0x284b2519,
  sec_3_foundry_rail: 0xfff35271,
  sec_4_scorched_dune: 0xa8253582,
  sec_5_frostbound_perimeter: 0x19360d15,
  sec_6_sky_citadel: 0xb3f4948f,
};

export interface SectorGoldenReplayOptions {
  readonly seed?: number;
  readonly ticks?: number;
  readonly weaponId?: WeaponId;
  readonly style?: CampaignBotStyle;
}

const GOLDEN_CHECKPOINT_INTERVAL_TICKS = 300;

/**
 * Generates a deterministic single-sector `ReplayFileV3` (default 1,000 ticks exercising stage
 * waves & combat) for cross-engine Node vs. Chromium/Firefox bit-identical verification.
 */
export function generateSectorGoldenReplay(
  sectorId: SectorId,
  opts: SectorGoldenReplayOptions = {},
): ReplayFileV3 {
  const seed = (opts.seed ?? GOLDEN_SECTOR_SEEDS[sectorId]) >>> 0;
  const ticks = opts.ticks ?? 1_000;
  const style: CampaignBotStyle = opts.style ?? 'mastered';
  const weaponId: WeaponId = opts.weaponId ?? 'wpn_spread';
  const startSectorIndex = maxInt(0, CONTENT_REGISTRY.sectorOrder.indexOf(sectorId));
  const world = createCampaignWorld({
    style,
    seed,
    startSectorId: sectorId,
    maxSectorIndex: startSectorIndex,
    p1WeaponId: weaponId,
  });
  const recorder = new ReplayRecorder({
    simSchemaVersion: world.schemaVersion,
    contentHash: CONTENT_HASH,
    runSeed: seed,
    mode: 'solo',
    sectorStart: sectorId,
    finalSectorIndex: startSectorIndex,
    startSegmentIndex: world.rules.startSegmentIndex,
    practicePhase: world.rules.practicePhase,
    rules: world.rules,
    startWeaponLevel: world.players[0].weaponLevel,
    initialAutofire: [false, false],
    initialRerolls: 0,
    loadouts: [world.players[0].loadout, null],
  });
  const stepOpts = { maxSectorIndex: startSectorIndex };
  let lastCheckpointTick = -1;
  let bombsUsedBeforeBoss = 0;
  let sawBoss = false;

  for (;;) {
    if (world.phase === 'RetrofitOffer' && world.retrofitOffer.active) {
      const hasChoice = world.retrofitOffer.options[0].length > 0 || world.retrofitOffer.draftOptions[0].length > 0;
      if (!world.retrofitOffer.confirmed[0] && hasChoice) {
        const cmd: RetrofitCommand = { atTick: world.tick, pilot: 0, action: 'pick_0' };
        if (applyRetrofitCommand(world, cmd, CONTENT_REGISTRY)) {
          recorder.recordRetrofitCommand(cmd);
          continue;
        }
      }
      break;
    }
    if (world.tick % GOLDEN_CHECKPOINT_INTERVAL_TICKS === 0 && world.tick !== lastCheckpointTick) {
      lastCheckpointTick = world.tick;
      recorder.recordCheckpoint(world.tick, computeStateHash(world));
    }
    if (world.phase !== 'Playing' || world.tick >= ticks) break;
    const mask = campaignBotInput(style, world, 0, bombsUsedBeforeBoss);
    recorder.recordTick(mask, 0);
    stepWorld(world, mask, 0, CONTENT_REGISTRY, stepOpts);
    if (!sawBoss && world.boss.active) {
      sawBoss = true;
      bombsUsedBeforeBoss = world.players[0].stats.bombsUsed;
    }
  }

  return recorder.finalize(computeStateHash(world));
}

export function generateSectorGoldenReplayJson(
  sectorId: SectorId,
  opts: SectorGoldenReplayOptions = {},
): string {
  return encodeReplayJson(generateSectorGoldenReplay(sectorId, opts));
}
