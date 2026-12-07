/**
 * Fire Sharker v0.4 — WT1A Comprehensive Sim & Content Core Verification Suite:
 *   1. `wpn_seeker` (Volt-Seeker Swarm) & `wpn_flamer` (Blaze-Crown Flamer) mechanics
 *   2. All 30 Weapon Hammers (15 Hammer #1 + 15 Hammer #2) + per-weapon slot isolation
 *   3. All 25 Core Sponsor Boons (5 Sponsors × 5) + 6 Cross-Sponsor Duos
 *   4. Guaranteed Draft Queue, Missed Zeppelin/Crate Recovery, 2P Shared Reroll & Pom Overcharge
 *   5. Zero Hit/Death Power Loss, Cryo Chill (+20% fractional CD / 70% move) & Boss Crosswind
 *   6. 180-Tick Victory Dance Sim Contract (ceasefire, vacuum, steering lock, fly-off, redeploy, timeout exclusion)
 *   7. Mirror V3 Resolution (all 10 nodes + mirrorDisabled), Salvage Rebalance & Free Contracts
 */
import { describe, expect, it } from 'vitest';
import { AIRFRAME_SALVAGE_COSTS } from '@content/airframes';
import {
  BOONS,
  CORE_BOON_ORDER,
  DUO_BOON_ORDER,
  HAMMER1_ORDER,
  HAMMER2_ORDER,
  HAMMERS,
  HAMMER_FLAG,
  SPONSOR_ORDER,
  SPONSORS,
  getBoonEffectiveValue,
  getEligibleDuoIds,
} from '@content/boons';
import { CONTRACTS, CONTRACT_ORDER } from '@content/contracts';
import {
  MIRROR_NODES,
  MIRROR_NODE_ORDER,
  MIRROR_TOTAL_SALVAGE_COST,
  createDefaultMirrorRanks,
} from '@content/mirror';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import type { PilotLoadoutV3, SquadronSaveV3 } from '@content/saveTypes';
import {
  BGM_BOSS_SECTOR,
  DEFAULT_RUN_RULES,
  PAR_BUILD_BY_SECTOR,
  type AirframeId,
  type BoonId,
  type ContentRegistry,
  type CoreBoonId,
  type DuoBoonId,
  type HammerId,
  type MirrorNodeId,
  type RunRules,
  type SectorDef,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import { STARTER_WEAPON_IDS } from '@content/unlockRules';
import { EMPTY_REWARDS, createDefaultSquadronSaveV3 } from '@platform/storage';
import {
  BLAZING_OVERDRIVE_KILL_WINDOW_TICKS,
  BOSS_CORE_ARMOR_MULT_BPS,
  BOSS_RESERVED_SLOTS,
  CAPACITOR_LOCKOUT_TICKS,
  CHILL_SPEED_BPS,
  DEATH_CLEAR_RADIUS_FX,
  FLAMER_POINT_BLANK_BONUS_BPS,
  FLAMER_POINT_BLANK_RADIUS_FX,
  GAUGE_FULL,
  MAX_ARC_BOLTS_PER_PILOT,
  MAX_BOONS_PER_PILOT,
  MAX_WEAPON_LEVEL,
  MAX_WIND_FORCE_FX,
  MIN_CHARGE_RECHARGE_TICKS,
  OVERCHARGE_SURPLUS_P_INTERVAL,
  PILOT_SENTINEL_ID,
  PLAYFIELD_W_FX,
  P_ICONS_FOR_NEXT_TIER,
  P_SUBSTEP_CAP_BPS,
  P_SUBSTEP_DMG_BONUS_BPS,
  REINFORCED_CELL_LOCKOUT_FLOOR_TICKS,
  RESPAWN_IFRAMES_TICKS,
  SALVAGE_MULT_BONUS_DIVISOR,
  SECTOR_CLEAR_GRACE_TICKS,
  SIM_SCHEMA_VERSION,
  SWAP_RETROFIT_ICD_TICKS,
  TICK_HZ,
  VICTORY_AUTOPILOT_LOCK_TICKS,
} from '@sim/constants';
import { ANGLE_UP, absInt, divTrunc, fxFromInt, scaleBps } from '@sim/math/fixed';
import { getEvents } from '@sim/state/events';
import {
  allocEnemy,
  allocEnemyBullet,
  allocHazard,
  type EnemyBulletSlot,
  type EnemySlot,
} from '@sim/state/pools';
import {
  INPUT_BIT,
  cloneWorldState,
  computeStateHash,
  createWorldState,
  type PlayerState,
  type WorldState,
} from '@sim/state/world';
import { ReplayRecorder } from '@sim/replay';
import { stepWorld } from '@sim/step';
import { snapshotBossArmorAtTickStart, spawnBoss } from '@sim/systems/boss';
import {
  POM_OVERCHARGE_CAPACITOR,
  POM_OVERCHARGE_SALVAGE,
  computeSalvageMultiplierBps,
  computeSortieMultiplierBps,
  evaluateArmedContract,
  spawnPickup,
} from '@sim/systems/economy';
import {
  MIRROR_SHIELD_CAP_R1_RECHARGE_TICKS,
  applyDebriefPayoutV3,
  applyRetrofitCommand,
  armContractV3,
  isHadesBuildcraftWorld,
  openDraftOffer,
  openRetrofitOffer,
  postBossDraftKindForSector,
  queueDraft,
  resolvePilotLoadoutV3,
  resolvePlayerLoadout,
  unlockAirframeV3,
  upgradeMirrorNodeV3,
} from '@sim/systems/progression';
import { initSectorTimeline } from '@sim/systems/timeline';
import { remapFlamerSweepTick } from '@sim/systems/weapons';

/* ------------------------------------------------------------------ */
/* Quiet test fixture                                                  */
/* ------------------------------------------------------------------ */

const QUIET_SECTOR_1: SectorDef = {
  id: 'sec_1_emerald_foothills',
  index: 0,
  actIndex: 1,
  actSalvageBps: 10_000,
  trackId: 'bgm_sector1',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 1,
  bossId: 'boss_s1_colossus',
  clearNoHitBonusSalvage: 100,
  clearXpReward: 50,
  segments: [{ kind: 'fixed_set_piece', index: 0, durationTicks: 1_000_000, scrollSpeedFx: 0, events: [] }],
};

const QUIET_SECTOR_2: SectorDef = {
  ...QUIET_SECTOR_1,
  id: 'sec_2_azure_armada',
  index: 1,
  bossId: 'boss_s2_dreadnought',
};

const QUIET_REGISTRY: ContentRegistry = {
  ...CONTENT_REGISTRY,
  sectors: {
    ...CONTENT_REGISTRY.sectors,
    sec_1_emerald_foothills: QUIET_SECTOR_1,
    sec_2_azure_armada: QUIET_SECTOR_2,
  },
};

function makeV3Loadout(
  primaryWeaponId: WeaponId = 'wpn_spread',
  secondaryWeaponId: WeaponId | null = null,
  airframeId: AirframeId = 'chassis_balanced',
): PilotLoadoutV3 {
  return { airframeId, primaryWeaponId, secondaryWeaponId };
}

function makeHadesWorld(opts: {
  readonly mode?: 'solo' | 'coop';
  readonly p1?: PilotLoadoutV3;
  readonly p2?: PilotLoadoutV3;
  readonly mirrorRanks?: Partial<Record<MirrorNodeId, number>>;
  readonly level?: WeaponLevel;
  readonly rules?: Partial<RunRules>;
  readonly seed?: number;
} = {}): WorldState {
  const ranks = { ...createDefaultMirrorRanks(), ...(opts.mirrorRanks ?? {}) };
  const rules: RunRules = { ...DEFAULT_RUN_RULES, maxWeaponLevel: 6, ...(opts.rules ?? {}) };
  const p1Resolved = resolvePilotLoadoutV3(opts.p1 ?? makeV3Loadout(), ranks, CONTENT_REGISTRY, {
    mirrorDisabled: rules.mirrorDisabled === true,
  });
  const mode = opts.mode ?? 'solo';
  const p2Resolved =
    mode === 'coop'
      ? resolvePilotLoadoutV3(opts.p2 ?? makeV3Loadout('wpn_beam'), ranks, CONTENT_REGISTRY, {
          mirrorDisabled: rules.mirrorDisabled === true,
        })
      : null;
  const world = createWorldState({
    contentHash: CONTENT_HASH,
    runSeed: opts.seed ?? 42,
    mode,
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    loadouts: [p1Resolved, p2Resolved],
    startWeaponLevel: opts.level ?? 4,
    initialAutofire: [false, false],
    initialRerolls: 0,
    rules,
  });
  initSectorTimeline(world, 'sec_1_emerald_foothills', 0, QUIET_REGISTRY);
  return world;
}

function spawnTarget(
  world: WorldState,
  xPx: number,
  yPx: number,
  opts: Partial<EnemySlot> = {},
): EnemySlot {
  const idx = allocEnemy(world);
  expect(idx).toBeGreaterThanOrEqual(0);
  const e = world.pools.enemies[idx]!;
  e.enemyId = 'enemy_scout_fighter';
  e.layer = 'air';
  e.path = 'straight';
  e.x = fxFromInt(xPx);
  e.y = fxFromInt(yPx);
  e.spawnX = e.x;
  e.spawnY = e.y;
  e.vx = 0;
  e.vy = 0;
  e.hpSub = 500_000;
  e.maxHpSub = 500_000;
  e.radiusFx = fxFromInt(12);
  e.attackTimers.length = 0;
  Object.assign(e, opts);
  return e;
}

function spawnBulletAt(
  world: WorldState,
  xFx: number,
  yFx: number,
  opts: Partial<EnemyBulletSlot> = {},
): EnemyBulletSlot {
  const idx = allocEnemyBullet(world);
  expect(idx).toBeGreaterThanOrEqual(0);
  const b = world.pools.enemyBullets[idx]!;
  b.x = xFx;
  b.y = yFx;
  b.vx = 0;
  b.vy = 0;
  b.radiusFx = 512;
  b.maxAgeTicks = 10_000;
  b.grazeEligible = true;
  Object.assign(b, opts);
  return b;
}

function addBoon(
  p: PlayerState,
  boonId: BoonId,
  rank = 1,
  rarity: 'common' | 'rare' | 'heroic' | 'duo' = 'common',
): void {
  p.boons.push({ boonId, rank, rarity });
}

function addHammer(p: PlayerState, weaponId: WeaponId, hammerId: HammerId): void {
  p.hammers.push({ weaponId, hammerId });
}

/* ------------------------------------------------------------------ */
/* 1. New Weapons: wpn_seeker & wpn_flamer                             */
/* ------------------------------------------------------------------ */

describe('WT1A — 5 Starter Weapons, wpn_seeker, wpn_flamer & v0.6 Precision Dodge (zero weapon FOCUS)', () => {
  it('unlocks all 5 weapons in STARTER_WEAPON_IDS and activates MAX_WEAPON_LEVEL = 6 & v0.5 P_ICONS_FOR_NEXT_TIER [1,2,3,4,5]', () => {
    expect(STARTER_WEAPON_IDS).toEqual(['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer']);
    expect(MAX_WEAPON_LEVEL).toBe(6);
    expect(P_ICONS_FOR_NEXT_TIER).toEqual([1, 2, 3, 4, 5]);
    expect(P_SUBSTEP_DMG_BONUS_BPS).toBe(400);
    expect(P_SUBSTEP_CAP_BPS).toBe(1_000);
  });

  it('wpn_seeker: curved Angle1024 homing hits off-axis targets; Precision Dodge (INPUT_BIT.FOCUS) is a pure movement hold and round-robins bit-identically', () => {
    // Two symmetric off-axis targets at x=75 and x=195 both receive homing hits, FOCUS or not.
    const runBoth = (focus: boolean): [number, number, number[]] => {
      const w = makeHadesWorld({ p1: makeV3Loadout('wpn_seeker'), level: 4 });
      const left = spawnTarget(w, 75, 130, { hpSub: 500_000, maxHpSub: 500_000 });
      const right = spawnTarget(w, 195, 130, { hpSub: 500_000, maxHpSub: 500_000 });
      const trace: number[] = [];
      for (let t = 0; t < 90; t++) {
        stepWorld(w, INPUT_BIT.FIRE | (focus ? INPUT_BIT.FOCUS : 0), 0, QUIET_REGISTRY);
        for (const sk of w.pools.playerShots) {
          if (sk.active) trace.push(sk.x, sk.y, sk.vx, sk.vy, sk.angleAng, sk.homingTargetUid);
        }
      }
      return [left.hpSub, right.hpSub, trace];
    };
    const unfoc = runBoth(false);
    const dodge = runBoth(true);
    for (const [label, hp] of [['unfocused', unfoc], ['dodge', dodge]] as const) {
      expect(hp[0], `${label} round-robin hits left target`).toBeLessThan(500_000);
      expect(hp[1], `${label} round-robin hits right target`).toBeLessThan(500_000);
    }
    // Precision Dodge never narrows, nose-locks or re-times the seeker stream.
    expect(dodge[2]).toEqual(unfoc[2]);
    expect(dodge[0]).toBe(unfoc[0]);
    expect(dodge[1]).toBe(unfoc[1]);
  });

  it('wpn_seeker Smart Boss Targeting: skips armored cores while group hardpoints live, and prefers lowest-HP unarmored core on S4', () => {
    // S1 Colossus: move boss onto playfield hoverY so all parts are visible on-screen.
    const w1 = makeHadesWorld({ p1: makeV3Loadout('wpn_seeker'), level: 4 });
    spawnBoss(w1, 'boss_s1_colossus', QUIET_REGISTRY);
    w1.boss.entryRemainingTicks = 0;
    w1.boss.y = fxFromInt(90);
    for (const e of w1.pools.enemies) {
      if (e.active && e.bossPartId !== null) e.y = fxFromInt(90);
    }
    snapshotBossArmorAtTickStart(w1);
    const core1 = w1.pools.enemies.find((e) => e.active && e.uid === w1.boss.coreUid)!;
    const hardpoints = w1.pools.enemies.filter((e) => e.active && e.bossPartId !== null && e.uid !== w1.boss.coreUid);
    // Core is armored via `coreArmoredAtTickStart` while `shutterOpen` stays strictly `true` (v0.4 Origin-Readability Law).
    expect(core1.coreArmoredAtTickStart).toBe(true);
    expect(core1.shutterOpen).toBe(true);
    expect(hardpoints.length).toBeGreaterThan(0);

    // Position P1 far to the side so straight needles miss the center core, isolating seeker target selection.
    w1.players[0].x = fxFromInt(30);
    w1.players[0].y = fxFromInt(280);
    w1.players[0].iFrames = 600;
    stepWorld(w1, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    // v0.6 launch coast: fresh missiles fly straight with no target for SEEKER_LAUNCH_COAST_TICKS (8t).
    const fresh = w1.pools.playerShots.filter((s) => s.active && s.turnRateAng > 0);
    expect(fresh.length).toBeGreaterThan(0);
    for (const sk of fresh) expect(sk.homingTargetUid).toBe(-1);
    for (let t = 0; t < 8; t++) stepWorld(w1, 0, 0, QUIET_REGISTRY);
    const seekers = w1.pools.playerShots.filter((s) => s.active && s.turnRateAng > 0);
    expect(seekers.length).toBeGreaterThan(0);
    for (const sk of seekers) {
      expect(sk.homingTargetUid).not.toBe(-1);
      expect(sk.homingTargetUid).not.toBe(core1.uid);
    }

    // S4 Twin-Hull Leviathan: destroy all hardpoints so both cores are unarmored, damage right core lower -> seekers prefer lowest-HP core!
    const w4 = makeHadesWorld({ p1: makeV3Loadout('wpn_seeker'), level: 4 });
    spawnBoss(w4, 'boss_s4_twin_leviathan', QUIET_REGISTRY);
    w4.boss.entryRemainingTicks = 0;
    const coreUids = w4.boss.coreUids;
    expect(coreUids.length).toBe(2);
    for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
      const slot = w4.pools.enemies[i]!;
      if (slot.active && slot.bossPartId !== null && !coreUids.includes(slot.uid)) {
        slot.active = false;
        slot.hpSub = 0;
      }
    }
    const coreA = w4.pools.enemies.find((e) => e.active && e.uid === coreUids[0])!;
    const coreB = w4.pools.enemies.find((e) => e.active && e.uid === coreUids[1])!;
    w4.boss.y = fxFromInt(90);
    coreA.x = fxFromInt(100);
    coreA.y = fxFromInt(90);
    coreB.x = fxFromInt(170);
    coreB.y = fxFromInt(90);
    coreA.hpSub = 200_000;
    coreB.hpSub = 40_000; // lowest-HP unarmored core
    snapshotBossArmorAtTickStart(w4);
    expect(coreA.coreArmoredAtTickStart).toBe(false);
    expect(coreB.coreArmoredAtTickStart).toBe(false);
    w4.players[0].iFrames = 600;
    stepWorld(w4, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    for (let t = 0; t < 8; t++) stepWorld(w4, 0, 0, QUIET_REGISTRY);
    const s4Seekers = w4.pools.playerShots.filter((s) => s.active && s.turnRateAng > 0);
    expect(s4Seekers.length).toBeGreaterThan(0);
    for (const sk of s4Seekers) {
      expect(sk.homingTargetUid).toBe(coreB.uid);
    }
  });

  it('wpn_flamer kinematics: Lv1 1 static ANGLE_UP, Lv2-6 2 strictly static ANGLE_UP cores (0 deg wobble), continuous triangle sweeps (120t Lv3 / 150t Lv4-6, opposite-phase Pair A/B), and bit-identical sweeps under Precision Dodge', () => {
    // 1. Lv 1: 1 static core strictly at ANGLE_UP (768), zero wobble across 60 volleys.
    const w1 = makeHadesWorld({ p1: makeV3Loadout('wpn_flamer'), level: 1 });
    for (let v = 0; v < 60; v++) {
      w1.players[0].fireCooldownTicks = 0;
      for (const s of w1.pools.playerShots) s.active = false;
      stepWorld(w1, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      const shots = w1.pools.playerShots.filter((s) => s.active);
      expect(shots).toHaveLength(1);
      expect(shots[0]!.angleAng).toBe(ANGLE_UP);
      expect(shots[0]!.vx).toBe(0);
      expect(shots[0]!.shotClass).toBe(1);
    }

    // 2. Lv 2..6: strictly 2 static core streams (tendrilIdx 0 & 1) ALWAYS at ANGLE_UP (0 deg wobble, vx === 0) across full sweep periods!
    for (const lv of [2, 3, 4, 5, 6] as const) {
      const wLv = makeHadesWorld({ p1: makeV3Loadout('wpn_flamer'), level: lv });
      for (let v = 0; v < 55; v++) {
        wLv.players[0].fireCooldownTicks = 0;
        for (const s of wLv.pools.playerShots) s.active = false;
        stepWorld(wLv, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
        const cores = wLv.pools.playerShots.filter((s) => s.active && s.shotClass === 1);
        expect(cores, `Lv${lv} volley ${v} static core count`).toHaveLength(2);
        for (const c of cores) {
          expect(c.angleAng, `Lv${lv} volley ${v} core angle === ANGLE_UP`).toBe(ANGLE_UP);
          expect(c.vx, `Lv${lv} volley ${v} core vx === 0`).toBe(0);
        }
      }
    }

    // 3. Lv 3 continuous back-and-forth triangle sweep (period = 120t: 60t out + 60t back, zero resets/jumps!).
    const w3 = makeHadesWorld({ p1: makeV3Loadout('wpn_flamer'), level: 3 });
    const lv3Offsets: number[] = [];
    for (let v = 0; v <= 40; v++) {
      // Each volley advances flamerTick by cooldownTicks = 3 -> 40 volleys = 120t = 1 full cycle!
      w3.players[0].fireCooldownTicks = 0;
      for (const s of w3.pools.playerShots) s.active = false;
      stepWorld(w3, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      const rightSide = w3.pools.playerShots.find((s) => s.active && s.tendrilIdx === 3)!;
      const leftSide = w3.pools.playerShots.find((s) => s.active && s.tendrilIdx === 2)!;
      const offR = (rightSide.angleAng - ANGLE_UP + 1024) & 1023;
      const offL = (ANGLE_UP - leftSide.angleAng + 1024) & 1023;
      expect(offL, `Lv3 symmetry volley ${v}`).toBe(offR);
      lv3Offsets.push(offR);
    }
    // Starts at sweepStartAng=22, climbs monotonically to peak=137 at half-cycle (v=20, t=60), returns monotonically to 22 at v=40 (t=120) with ZERO jump!
    expect(lv3Offsets[0]).toBe(22);
    expect(lv3Offsets[20]).toBe(137);
    expect(lv3Offsets[40]).toBe(22);
    for (let i = 1; i <= 20; i++) {
      expect(lv3Offsets[i]!).toBeGreaterThanOrEqual(lv3Offsets[i - 1]!);
      expect(lv3Offsets[i]! - lv3Offsets[i - 1]!).toBeLessThanOrEqual(8); // smooth continuous step, zero reset
    }
    for (let i = 21; i <= 40; i++) {
      expect(lv3Offsets[i]!).toBeLessThanOrEqual(lv3Offsets[i - 1]!);
      expect(lv3Offsets[i - 1]! - lv3Offsets[i]!).toBeLessThanOrEqual(8);
    }

    // 4. Lv 5-6: period = 150t, Pair A (tendrilIdx 2,3 phase 0) and Pair B (tendrilIdx 4,5 phase 75) sweep in exact opposite phase!
    const w6 = makeHadesWorld({ p1: makeV3Loadout('wpn_flamer'), level: 6 });
    const pairA: number[] = [];
    const pairB: number[] = [];
    for (let v = 0; v <= 50; v++) {
      w6.players[0].fireCooldownTicks = 0;
      for (const s of w6.pools.playerShots) s.active = false;
      stepWorld(w6, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      const aR = w6.pools.playerShots.find((s) => s.active && s.tendrilIdx === 3)!;
      const bR = w6.pools.playerShots.find((s) => s.active && s.tendrilIdx === 5)!;
      pairA.push((aR.angleAng - ANGLE_UP + 1024) & 1023);
      pairB.push((bR.angleAng - ANGLE_UP + 1024) & 1023);
    }
    expect(pairA[0]).toBe(28);
    expect(pairB[0]).toBe(176); // 50% opposite phase!
    expect(pairA[25]).toBe(176);
    expect(pairB[25]).toBe(28);
    expect(pairA[50]).toBe(28);
    expect(pairB[50]).toBe(176);

    // 5. Precision Dodge (INPUT_BIT.FOCUS) is a pure movement hold: the Lv 6 sweep triangle is bit-identical while dodging (no compression).
    const sweepTrace = (focus: boolean): number[] => {
      const w = makeHadesWorld({ p1: makeV3Loadout('wpn_flamer'), level: 6 });
      const trace: number[] = [];
      for (let v = 0; v <= 50; v++) {
        w.players[0].fireCooldownTicks = 0;
        for (const s of w.pools.playerShots) s.active = false;
        stepWorld(w, INPUT_BIT.FIRE | (focus ? INPUT_BIT.FOCUS : 0), 0, QUIET_REGISTRY);
        for (const s of w.pools.playerShots) {
          if (s.active) trace.push(s.tendrilIdx, s.angleAng, s.vx, s.vy, s.x, s.y, s.damageSub, s.radiusFx);
        }
      }
      return trace;
    };
    const unfocusedSweep = sweepTrace(false);
    expect(sweepTrace(true)).toEqual(unfocusedSweep);
    const maxOff = Math.max(
      ...unfocusedSweep
        .filter((_, i) => i % 8 === 1)
        .map((a) => Math.min((a - ANGLE_UP + 1024) & 1023, (ANGLE_UP - a + 1024) & 1023)),
    );
    expect(maxOff, 'uncompressed Lv 6 sweep still reaches 176 Ang').toBe(176);
  });

  it('wpn_flamer period-change continuity: Lv 3 (period=120) → Lv 4 (period=150) at tick 300 & Hydra Hammer (150 → 100) preserve phase & sweep direction with zero jump', () => {
    // 1. Pure integer remap helper invariants.
    expect(remapFlamerSweepTick(300, 120, 150)).toBe(75); // Lv 3 outward peak (60/120 = 50%) -> Lv 4 outward peak (75/150 = 50%)
    expect(remapFlamerSweepTick(75, 150, 100)).toBe(50); // Lv 4 peak -> Hydra peak (50/100 = 50%)
    expect(remapFlamerSweepTick(50, 100, 150)).toBe(75); // Hydra peak -> Lv 4 peak
    expect(remapFlamerSweepTick(300, 150, 150)).toBe(300); // unchanged period

    // 2. Live combat sim: fire wpn_flamer at Lv 3 for 100 volleys so p.flamerTick === 300 (peak outward 60/120).
    const w = makeHadesWorld({ p1: makeV3Loadout('wpn_flamer'), level: 3 });
    for (let v = 0; v < 100; v++) {
      w.players[0].fireCooldownTicks = 0;
      for (const s of w.pools.playerShots) s.active = false;
      stepWorld(w, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    }
    expect(w.players[0].flamerTick).toBe(300);
    expect(w.players[0].flamerSweepPeriod).toBe(120);

    // State hash & clone include flamerSweepPeriod authoritatively.
    const cloned = cloneWorldState(w);
    expect(cloned.players[0].flamerSweepPeriod).toBe(120);
    expect(computeStateHash(cloned)).toBe(computeStateHash(w));
    cloned.players[0].flamerSweepPeriod = 150;
    expect(computeStateHash(cloned)).not.toBe(computeStateHash(w));

    // Level up to Lv 4 (period 120 -> 150): very next volley stays at outward peak (~60 deg = 171 Ang, NOT 22 Ang / ~8 deg)!
    w.players[0].weaponLevel = 4;
    const lv4Offsets: number[] = [];
    for (let v = 0; v < 6; v++) {
      w.players[0].fireCooldownTicks = 0;
      for (const s of w.pools.playerShots) s.active = false;
      stepWorld(w, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      const rightSide = w.pools.playerShots.find((s) => s.active && s.tendrilIdx === 3)!;
      const leftSide = w.pools.playerShots.find((s) => s.active && s.tendrilIdx === 2)!;
      const offR = (rightSide.angleAng - ANGLE_UP + 1024) & 1023;
      const offL = (ANGLE_UP - leftSide.angleAng + 1024) & 1023;
      expect(offL, `Lv4 post-transition symmetry volley ${v}`).toBe(offR);
      lv4Offsets.push(offR);
    }
    expect(w.players[0].flamerSweepPeriod).toBe(150);
    expect(lv4Offsets[0], 'first Lv 4 volley stays at outward peak (171 Ang ≈ 60°), zero teleport back to 22 Ang').toBe(171);
    // Subsequent Lv 4 volleys sweep smoothly inward (strictly decreasing, step <= 8 Ang).
    for (let i = 1; i < lv4Offsets.length; i++) {
      expect(lv4Offsets[i]!, `Lv4 inward step ${i}`).toBeLessThan(lv4Offsets[i - 1]!);
      expect(lv4Offsets[i - 1]! - lv4Offsets[i]!, `Lv4 smooth step ${i}`).toBeLessThanOrEqual(8);
    }

    // 3. Mid-inward-sweep Hammer #1 (`ham1_flamer_hydra_sweep`, period 150 -> 100) also preserves inward phase & direction!
    const preHydraTick = w.players[0].flamerTick;
    const expectedRemapped = remapFlamerSweepTick(preHydraTick, 150, 100);
    expect(expectedRemapped).toBeGreaterThan(50); // still in inward half (> 50/100)
    addHammer(w.players[0], 'wpn_flamer', 'ham1_flamer_hydra_sweep');
    const hydraOffsets: number[] = [];
    for (let v = 0; v < 4; v++) {
      w.players[0].fireCooldownTicks = 0;
      for (const s of w.pools.playerShots) s.active = false;
      stepWorld(w, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      const rightSide = w.pools.playerShots.find((s) => s.active && s.tendrilIdx === 3)!;
      hydraOffsets.push((rightSide.angleAng - ANGLE_UP + 1024) & 1023);
    }
    expect(w.players[0].flamerSweepPeriod).toBe(100);
    // Continues smoothly inward (strictly decreasing, no jump back to outward start).
    expect(hydraOffsets[0]!).toBeGreaterThan(100);
    for (let i = 1; i < hydraOffsets.length; i++) {
      expect(hydraOffsets[i]!, `Hydra inward step ${i}`).toBeLessThan(hydraOffsets[i - 1]!);
    }
  });

  it('v0.6 Precision Dodge: INPUT_BIT.FOCUS is a pure movement hold (bit-identical volleys across all 5 weapons), with Flame growing caps 170->260 + 25% close armor-melt (never coreArmorMultBps), Beam Lv2 Overpierce 1.15x, Seeker 100% homing + +-12px wing pods + terminal snap + 64px cull margin', () => {
    /** Every spawned projectile of `volleys` one-volley bursts: position, velocity, angle, radius, damage, pierce, class, homing state. */
    const volleyTrace = (weaponId: WeaponId, level: WeaponLevel, volleys: number, focus: boolean): number[] => {
      const w = makeHadesWorld({ p1: makeV3Loadout(weaponId), level });
      const trace: number[] = [];
      for (let v = 0; v < volleys; v++) {
        w.players[0].fireCooldownTicks = 0;
        for (const s of w.pools.playerShots) s.active = false;
        stepWorld(w, INPUT_BIT.FIRE | (focus ? INPUT_BIT.FOCUS : 0), 0, QUIET_REGISTRY);
        for (const s of w.pools.playerShots) {
          if (!s.active) continue;
          trace.push(
            s.x, s.y, s.vx, s.vy, s.angleAng, s.radiusFx, s.damageSub, s.pierceRemaining, s.originX, s.originY,
            s.shotClass, s.tendrilIdx, s.homingTargetUid, s.retargetTimerTicks, s.turnRateAng, s.armorPenBps,
          );
        }
      }
      return trace;
    };
    // 1. Zero weapon effect: holding INPUT_BIT.FOCUS (Precision Dodge) leaves every volley bit-identical.
    for (const weaponId of ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer'] as const) {
      for (const level of [1, 3, 6] as const) {
        const unfoc = volleyTrace(weaponId, level, 40, false);
        expect(unfoc.length, `${weaponId} Lv${level} fires`).toBeGreaterThan(0);
        expect(volleyTrace(weaponId, level, 40, true), `${weaponId} Lv${level} Precision Dodge parity`).toEqual(unfoc);
      }
    }
    // 2. Spread: no choke. The Lv 6 fan still opens to its full +/-81 Ang (162 Ang spreadAng) outer crescents.
    const spUnf = makeHadesWorld({ p1: makeV3Loadout('wpn_spread'), level: 6 });
    stepWorld(spUnf, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    const spUnfMaxOff = Math.max(
      ...spUnf.pools.playerShots
        .filter((s) => s.active)
        .map((s) => Math.min((s.angleAng - ANGLE_UP + 1024) & 1023, (ANGLE_UP - s.angleAng + 1024) & 1023)),
    );
    expect(spUnfMaxOff).toBe(81);
    expect(spUnf.pools.playerShots.filter((s) => s.active)).toHaveLength(17);

    // 3. Flame: tier-growing hard cap 170 -> 190 -> 210 -> 228 -> 244 -> 260 px (0 DPS past cap) with full cone + offsets under Precision Dodge.
    const expectedFlameCaps = [170, 190, 210, 228, 244, 260] as const;
    for (let lv = 1 as WeaponLevel; lv <= 6; lv = (lv + 1) as WeaponLevel) {
      const wf = makeHadesWorld({ p1: makeV3Loadout('wpn_flame'), level: lv });
      stepWorld(wf, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      const shot = wf.pools.playerShots.find((s) => s.active)!;
      expect(shot.hardRangeCapFx, `wpn_flame Lv${lv} hardRangeCapFx`).toBe(expectedFlameCaps[lv - 1]! * 256);
    }
    const flFoc = makeHadesWorld({ p1: makeV3Loadout('wpn_flame'), level: 5 });
    stepWorld(flFoc, INPUT_BIT.FIRE | INPUT_BIT.FOCUS, 0, QUIET_REGISTRY);
    const flFocMaxOff = Math.max(
      ...flFoc.pools.playerShots
        .filter((s) => s.active)
        .map((s) => Math.min((s.angleAng - ANGLE_UP + 1024) & 1023, (ANGLE_UP - s.angleAng + 1024) & 1023)),
    );
    expect(flFocMaxOff, 'Precision Dodge keeps the Lv 5 full +/-47 Ang cone (94 Ang spreadAng)').toBe(47);
    expect(
      Math.max(
        ...flFoc.pools.playerShots.filter((s) => s.active && s.angleAng === ANGLE_UP).map((s) => absInt(s.originX - flFoc.players[0].x)),
      ),
      'Precision Dodge keeps the Lv 5 twin-core offsets',
    ).toBe(1_536);

    // Flame 25% Close Armor-Melt (<= 96 px): melts e.armorBps ONLY, NEVER bypasses boss coreArmorMultBps!
    const wMeltClose = makeHadesWorld({ p1: makeV3Loadout('wpn_flame'), level: 1 });
    const closeArmor = spawnTarget(wMeltClose, 135, 240, { armorBps: 4_000, hpSub: 100_000, maxHpSub: 100_000 }); // 56 px <= 96 px
    stepWorld(wMeltClose, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    for (let t = 0; t < 15 && wMeltClose.pools.playerShots.some((s) => s.active); t++) stepWorld(wMeltClose, 0, 0, QUIET_REGISTRY);
    // 40% armor with 25% melt -> 30% effective armor -> 70% of 2000 = 1400 SubHp!
    expect(100_000 - closeArmor.hpSub).toBe(1_400);

    const wMeltBoss = makeHadesWorld({ p1: makeV3Loadout('wpn_flame'), level: 1 });
    spawnBoss(wMeltBoss, 'boss_s1_colossus', QUIET_REGISTRY);
    wMeltBoss.boss.entryRemainingTicks = 0;
    wMeltBoss.boss.y = fxFromInt(90);
    const core = wMeltBoss.pools.enemies.find((e) => e.active && e.uid === wMeltBoss.boss.coreUid)!;
    core.x = fxFromInt(135);
    core.y = fxFromInt(90);
    for (const e of wMeltBoss.pools.enemies) {
      if (e.active && e.bossPartId !== null && e.uid !== core.uid) {
        e.x = fxFromInt(20);
        e.y = fxFromInt(90);
      }
    }
    wMeltBoss.players[0].x = core.x;
    wMeltBoss.players[0].y = core.y + fxFromInt(40); // 40 px <= 96 px close range
    wMeltBoss.players[0].iFrames = 600;
    const coreHp0 = core.hpSub;
    stepWorld(wMeltBoss, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    for (let t = 0; t < 15 && wMeltBoss.pools.playerShots.some((s) => s.active); t++) stepWorld(wMeltBoss, 0, 0, QUIET_REGISTRY);
    // Strictly 25% of 2000 = 500 SubHp (zero bypass of coreArmorMultBps!).
    expect(coreHp0 - core.hpSub).toBe(scaleBps(2_000, BOSS_CORE_ARMOR_MULT_BPS));

    // 4. Beam: no lateral convergence under Precision Dodge; ham2_beam_overpierce applies +15% to BOTH Lv 2 twin cores!
    const bmUnf = makeHadesWorld({ p1: makeV3Loadout('wpn_beam'), level: 6 });
    stepWorld(bmUnf, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    const bmUnfMaxDx = Math.max(...bmUnf.pools.playerShots.filter((s) => s.active).map((s) => absInt(s.originX - bmUnf.players[0].x)));
    const bmFoc = makeHadesWorld({ p1: makeV3Loadout('wpn_beam'), level: 6 });
    stepWorld(bmFoc, INPUT_BIT.FIRE | INPUT_BIT.FOCUS, 0, QUIET_REGISTRY);
    const bmFocMaxDx = Math.max(...bmFoc.pools.playerShots.filter((s) => s.active).map((s) => absInt(s.originX - bmFoc.players[0].x)));
    expect(bmUnfMaxDx).toBe(6_400);
    expect(bmFocMaxDx).toBe(bmUnfMaxDx);

    const bmLv2Base = makeHadesWorld({ p1: makeV3Loadout('wpn_beam'), level: 2 });
    stepWorld(bmLv2Base, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    const lv2BaseDmgs = bmLv2Base.pools.playerShots.filter((s) => s.active).map((s) => s.damageSub);
    expect(lv2BaseDmgs).toEqual([700, 700]);
    const bmLv2Over = makeHadesWorld({ p1: makeV3Loadout('wpn_beam'), level: 2 });
    addHammer(bmLv2Over.players[0], 'wpn_beam', 'ham2_beam_overpierce');
    stepWorld(bmLv2Over, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    const lv2OverDmgs = bmLv2Over.pools.playerShots.filter((s) => s.active).map((s) => s.damageSub);
    expect(lv2OverDmgs).toEqual([scaleBps(700, 11_500), scaleBps(700, 11_500)]); // 1.15x on BOTH Lv 2 twin cores!

    // 5. Seeker: 100% homing (zero filler needles Lv 1-6), +-12 px wing-pod launch, terminal snap (+12 Ang/t @ age >= 16), 64 px homing cull margin!
    for (let lv = 1 as WeaponLevel; lv <= 6; lv = (lv + 1) as WeaponLevel) {
      const ws = makeHadesWorld({ p1: makeV3Loadout('wpn_seeker'), level: lv });
      stepWorld(ws, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      const shots = ws.pools.playerShots.filter((s) => s.active);
      expect(shots.length, `wpn_seeker Lv${lv} missile count`).toBeGreaterThanOrEqual(2);
      for (const sk of shots) {
        expect(sk.turnRateAng, `wpn_seeker Lv${lv} 100% homing`).toBeGreaterThan(0);
        expect(absInt(sk.originX - ws.players[0].x), `wpn_seeker Lv${lv} +-12px wing-pod launch`).toBe(3_072);
        expect(sk.homingTargetUid, `wpn_seeker Lv${lv} launches with no target (8t coast)`).toBe(-1);
        expect(sk.retargetTimerTicks, `wpn_seeker Lv${lv} coast timer`).toBe(8);
      }
    }
    // Terminal snap: at ageTicks >= 16, steering turn step exceeds base 22 Ang/t (up to 22 + 12 = 34 Ang/t)!
    const wSnap = makeHadesWorld({ p1: makeV3Loadout('wpn_seeker'), level: 1 });
    const sideTarget = spawnTarget(wSnap, 240, 260, { hpSub: 500_000, maxHpSub: 500_000 });
    stepWorld(wSnap, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    const skSnap = wSnap.pools.playerShots.find((s) => s.active && s.turnRateAng > 0)!;
    skSnap.homingTargetUid = sideTarget.uid;
    skSnap.retargetTimerTicks = 10;
    skSnap.x = fxFromInt(135);
    skSnap.y = fxFromInt(260);
    skSnap.angleAng = ANGLE_UP; // 256 Ang away from right target (angle 0)
    skSnap.ageTicks = 16; // triggers terminal snap (+12 Ang/t -> 34 Ang/t)!
    stepWorld(wSnap, 0, 0, QUIET_REGISTRY);
    const turnedAng = (skSnap.angleAng - ANGLE_UP + 1024) & 1023;
    expect(turnedAng).toBe(34); // 22 base + 12 terminal snap!

    // 64 px (16_384 Fx) homing cull margin: seeker survives at x = -48 px (inside 64 px margin), culled past -64 px!
    const wCull = makeHadesWorld({ p1: makeV3Loadout('wpn_seeker'), level: 1 });
    stepWorld(wCull, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    const skCull = wCull.pools.playerShots.find((s) => s.active && s.turnRateAng > 0)!;
    skCull.x = -fxFromInt(48);
    skCull.y = fxFromInt(180);
    skCull.vx = 0;
    skCull.vy = 0;
    skCull.ageTicks = 1;
    stepWorld(wCull, 0, 0, QUIET_REGISTRY);
    expect(skCull.active, 'seeker survives at -48 px (inside 64 px homing cull margin)').toBe(true);
    skCull.x = -fxFromInt(66);
    stepWorld(wCull, 0, 0, QUIET_REGISTRY);
    expect(skCull.active, 'seeker culled past -64 px homing cull margin').toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* 2. All 30 Weapon Hammers & Secondary Slot Isolation                 */
/* ------------------------------------------------------------------ */

describe('WT1A — All 30 Weapon Hammers (15 #1 + 15 #2) & Slot Isolation', () => {
  it('registers 15 Hammer #1s and 15 Hammer #2s (3+3 per weapon) with Hammer #1 singleTargetBps <= 13_500', () => {
    expect(HAMMER1_ORDER).toHaveLength(15);
    expect(HAMMER2_ORDER).toHaveLength(15);
    expect(Object.keys(HAMMERS)).toHaveLength(30);
    for (const id of HAMMER1_ORDER) {
      expect(HAMMERS[id].tier).toBe(1);
      expect(HAMMERS[id].singleTargetBps).toBeLessThanOrEqual(13_500);
    }
    for (const id of HAMMER2_ORDER) {
      expect(HAMMERS[id].tier).toBe(2);
    }
  });

  it('stores Hammers per weaponId cleanly and enforces single focused weapon per V3 sortie', () => {
    const wFlamer = makeHadesWorld({
      p1: makeV3Loadout('wpn_flamer', 'wpn_seeker'),
      mirrorRanks: { mirror_graze_collector: 1 },
      level: 4,
    });
    const pFlamer = wFlamer.players[0];
    expect(pFlamer.loadout.secondaryWeaponId).toBeNull();
    addHammer(pFlamer, 'wpn_flamer', 'ham1_flamer_twin_core');
    addHammer(pFlamer, 'wpn_seeker', 'ham1_seeker_macross');

    // On wpn_flamer: Twin Core grants +18% core dmg, +1 core pierce, and 20% armorPenBps on static core streams!
    stepWorld(wFlamer, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    const coreShots = wFlamer.pools.playerShots.filter((s) => s.active && s.shotClass === 1);
    expect(coreShots).toHaveLength(2);
    expect(coreShots[0]!.armorPenBps).toBe(2_000);
    expect(coreShots[0]!.pierceRemaining).toBe(3); // Lv4 base 2 + 1
    expect(coreShots[0]!.damageSub).toBe(scaleBps(1_120, 11_800));

    // BTN_SWAP is a strict no-op on single-weapon V3 sorties.
    stepWorld(wFlamer, INPUT_BIT.SWAP, 0, QUIET_REGISTRY);
    expect(pFlamer.activeWeaponSlot).toBe(0);
    expect(pFlamer.swapRampTicksRemaining).toBe(0);

    // On wpn_seeker: Macross adds +2 micro-seekers (more shots than base Lv4 Seeker).
    const wSeeker = makeHadesWorld({ p1: makeV3Loadout('wpn_seeker'), level: 4 });
    addHammer(wSeeker.players[0], 'wpn_seeker', 'ham1_seeker_macross');
    stepWorld(wSeeker, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    const macrossCount = wSeeker.pools.playerShots.filter((s) => s.active).length;

    const wBase = makeHadesWorld({ p1: makeV3Loadout('wpn_seeker'), level: 4 });
    stepWorld(wBase, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    const baseSeekerCount = wBase.pools.playerShots.filter((s) => s.active).length;
    expect(macrossCount).toBe(baseSeekerCount + 2);
  });

  it('live sim exercises signature Hammer #1 & #2 behaviors across all 5 weapons', () => {
    // Spread ham1_spread_ricochet: side pellet reflects off right screen wall (vx flips sign).
    const wRic = makeHadesWorld({ p1: makeV3Loadout('wpn_spread'), level: 4 });
    addHammer(wRic.players[0], 'wpn_spread', 'ham1_spread_ricochet');
    wRic.players[0].x = PLAYFIELD_W_FX - fxFromInt(10);
    stepWorld(wRic, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    const rightGoing = wRic.pools.playerShots.filter((s) => s.active && s.vx > 0);
    expect(rightGoing.length).toBeGreaterThan(0);
    let flipped = false;
    for (let t = 0; t < 20; t++) {
      stepWorld(wRic, 0, 0, QUIET_REGISTRY);
      if (rightGoing.some((s) => s.active && s.vx < 0)) {
        flipped = true;
        break;
      }
    }
    expect(flipped, 'ham1_spread_ricochet reflects off screen wall').toBe(true);

    // Spread ham2_spread_wide_sweep: adds +2 flanking darts & retains 100% outer falloff.
    const wSweep = makeHadesWorld({ p1: makeV3Loadout('wpn_spread'), level: 2 });
    addHammer(wSweep.players[0], 'wpn_spread', 'ham2_spread_wide_sweep');
    stepWorld(wSweep, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    expect(wSweep.pools.playerShots.filter((s) => s.active).length).toBe(7); // Lv2 5 + 2 wide darts

    // Flame ham1_flame_jet_lance: +1 pierce and stays strictly within Lv 2's 190 px hardRangeCapFx (Lv 6 = 260 px).
    const wJet = makeHadesWorld({ p1: makeV3Loadout('wpn_flame'), level: 2 });
    addHammer(wJet.players[0], 'wpn_flame', 'ham1_flame_jet_lance');
    stepWorld(wJet, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    const jetShot = wJet.pools.playerShots.find((s) => s.active)!;
    expect(jetShot.hardRangeCapFx).toBe(190 * 256);
    expect(jetShot.pierceRemaining).toBe(3); // Lv2 base 2 + 1

    // Flame ham1_flame_napalm + ham2_flame_napalm_linger + ham2_flame_wildfire: extended burn & +18% vs burning.
    const wFire = makeHadesWorld({ p1: makeV3Loadout('wpn_flame'), level: 2 });
    addHammer(wFire.players[0], 'wpn_flame', 'ham1_flame_napalm');
    addHammer(wFire.players[0], 'wpn_flame', 'ham2_flame_napalm_linger');
    addHammer(wFire.players[0], 'wpn_flame', 'ham2_flame_wildfire');
    const burnTarget = spawnTarget(wFire, 135, 250, { layer: 'ground', hpSub: 500_000, maxHpSub: 500_000 });
    stepWorld(wFire, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    for (let t = 0; t < 20 && burnTarget.burnTicks === 0; t++) stepWorld(wFire, 0, 0, QUIET_REGISTRY);
    expect(burnTarget.burnTicks).toBeGreaterThan(180); // +50% linger duration > 180t

    // ham1_beam_refraction: two slim fixed +/-7 deg (40 Ang total) flanking prism beams, always active and untouched by Precision Dodge.
    interface RefTrace {
      readonly x: number;
      readonly y: number;
      readonly vx: number;
      readonly vy: number;
      readonly angleAng: number;
      readonly damageSub: number;
      readonly radiusFx: number;
      readonly shotClass: number;
    }
    const refractionTrace = (focus: boolean): RefTrace[] => {
      const w = makeHadesWorld({ p1: makeV3Loadout('wpn_beam'), level: 2 });
      addHammer(w.players[0], 'wpn_beam', 'ham1_beam_refraction');
      stepWorld(w, INPUT_BIT.FIRE | (focus ? INPUT_BIT.FOCUS : 0), 0, QUIET_REGISTRY);
      return w.pools.playerShots
        .filter((s) => s.active)
        .map((s) => ({ x: s.x, y: s.y, vx: s.vx, vy: s.vy, angleAng: s.angleAng, damageSub: s.damageSub, radiusFx: s.radiusFx, shotClass: s.shotClass }));
    };
    const refUnf = refractionTrace(false);
    expect(refUnf).toHaveLength(4); // 2 twin cores + 2 prism beams
    const prisms = refUnf.filter((t) => t.shotClass === 3);
    expect(prisms).toHaveLength(2);
    expect(prisms.map((t) => (t.angleAng - ANGLE_UP + 1024) & 1023).sort((a, b) => a - b)).toEqual([20, 1004]); // +/-20 Ang = +/-7 deg
    // Each prism dart carries 10% of the raw Lv 2 volley (140) under the Hammer's declared +5% single-target multiplier.
    const refrBps = HAMMERS.ham1_beam_refraction.singleTargetBps;
    expect(refrBps).toBe(10_500);
    expect(prisms.every((t) => t.damageSub === scaleBps(scaleBps(1_400, 1_000), refrBps))).toBe(true);
    expect(refUnf.filter((t) => t.shotClass === 1).map((t) => t.damageSub)).toEqual([scaleBps(700, refrBps), scaleBps(700, refrBps)]);
    expect(refractionTrace(true)).toEqual(refUnf); // zero FOCUS collapse

    // Seeker ham2_seeker_swarm_echo: killing a target spawns a free rebound seeker toward another target.
    const wEcho = makeHadesWorld({ p1: makeV3Loadout('wpn_seeker'), level: 3 });
    addHammer(wEcho.players[0], 'wpn_seeker', 'ham2_seeker_swarm_echo');
    const prey = spawnTarget(wEcho, 135, 220, { hpSub: 500, maxHpSub: 500 });
    const nextPrey = spawnTarget(wEcho, 195, 160, { hpSub: 500_000, maxHpSub: 500_000 });
    stepWorld(wEcho, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    for (let t = 0; t < 50; t++) stepWorld(wEcho, 0, 0, QUIET_REGISTRY);
    expect(prey.active).toBe(false);
    expect(nextPrey.hpSub).toBeLessThan(500_000);

    // All 6 Flamer Hammers (hydra_sweep, crown_nova, twin_core, scorch_trail, dragon_focus, solar_crown) + piercing splash single-contact guard!
    // (a) ham1_flamer_hydra_sweep: faster 100t sweep period, +28 Ang (+10 deg) wider ceiling, and non-boss flanking ember sparks every 3rd volley.
    const wHydra = makeHadesWorld({ p1: makeV3Loadout('wpn_flamer'), level: 6 });
    addHammer(wHydra.players[0], 'wpn_flamer', 'ham1_flamer_hydra_sweep');
    let hydraMaxOff = 0;
    let sawHydraSparks = false;
    for (let v = 0; v <= 34; v++) {
      wHydra.players[0].fireCooldownTicks = 0;
      for (const s of wHydra.pools.playerShots) s.active = false;
      stepWorld(wHydra, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      for (const s of wHydra.pools.playerShots) {
        if (!s.active) continue;
        if (s.isShrapnel) sawHydraSparks = true;
        else if (s.shotClass === 2) {
          const off = Math.min((s.angleAng - ANGLE_UP + 1024) & 1023, (ANGLE_UP - s.angleAng + 1024) & 1023);
          if (off > hydraMaxOff) hydraMaxOff = off;
        }
      }
    }
    expect(hydraMaxOff, 'ham1_flamer_hydra_sweep widens sweep past base 176 Ang to ~204 Ang').toBeGreaterThanOrEqual(200);
    expect(sawHydraSparks, 'ham1_flamer_hydra_sweep spawns non-boss ember sparks').toBe(true);

    // (b) ham1_flamer_crown_nova: +10% core dmg + 26 px non-boss thermal splash (aoe_pulse 'inferno_blast') + piercing single-contact guard!
    const wNova = makeHadesWorld({ p1: makeV3Loadout('wpn_flamer'), level: 3 });
    addHammer(wNova.players[0], 'wpn_flamer', 'ham1_flamer_crown_nova');
    const novaFirst = spawnTarget(wNova, 130, 240, { hpSub: 500_000, maxHpSub: 500_000, radiusFx: fxFromInt(6) });
    const novaNear1 = spawnTarget(wNova, 148, 240, { hpSub: 500_000, maxHpSub: 500_000, radiusFx: fxFromInt(4) });
    // Second victim further up along the core path (45 px above novaFirst) with a bystander beside it:
    // Because the piercing shot ALREADY hit novaFirst (hitUids.length === 2 on 2nd contact), Crown Nova MUST NOT splash a 2nd time!
    const novaSecond = spawnTarget(wNova, 130, 195, { hpSub: 500_000, maxHpSub: 500_000, radiusFx: fxFromInt(6) });
    const novaNear2 = spawnTarget(wNova, 148, 195, { hpSub: 500_000, maxHpSub: 500_000, radiusFx: fxFromInt(4) });
    stepWorld(wNova, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    // Keep only the single left core beam (x = 130 px) to isolate single-shot piercing splash guard cleanly!
    for (const s of wNova.pools.playerShots) {
      if (s.active && s.tendrilIdx !== 0) s.active = false;
    }
    let novaAoePulses = 0;
    for (let t = 0; t < 20; t++) {
      stepWorld(wNova, 0, 0, QUIET_REGISTRY);
      novaAoePulses += getEvents(wNova.events).filter((e) => e.type === 'aoe_pulse' && e.kind === 'inferno_blast').length;
    }
    expect(novaFirst.hpSub).toBeLessThan(500_000);
    expect(novaNear1.hpSub, 'ham1_flamer_crown_nova splashes neighbor on 1st contact').toBeLessThan(500_000);
    expect(novaSecond.hpSub, 'core beam pierces through to 2nd target').toBeLessThan(500_000);
    expect(novaNear2.hpSub, 'piercing splash single-contact guard blocks 2nd splash on pierced target').toBe(500_000);
    expect(novaAoePulses).toBe(1);

    // (c) ham1_flamer_twin_core: +18% core dmg, +1 pierce, 20% armorPenBps on e.armorBps (never coreArmorMultBps!).
    const wTwin = makeHadesWorld({ p1: makeV3Loadout('wpn_flamer'), level: 1 });
    addHammer(wTwin.players[0], 'wpn_flamer', 'ham1_flamer_twin_core');
    const twinArmored = spawnTarget(wTwin, 135, 240, { armorBps: 5_000, hpSub: 100_000, maxHpSub: 100_000 });
    stepWorld(wTwin, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    for (let t = 0; t < 15 && wTwin.pools.playerShots.some((s) => s.active); t++) stepWorld(wTwin, 0, 0, QUIET_REGISTRY);
    // Lv1 950 * 1.18 = 1121; 50% armor * (1 - 20% pen) = 40% armor -> 60% of 1121 = 672 SubHp!
    expect(100_000 - twinArmored.hpSub).toBe(scaleBps(scaleBps(950, 11_800), 6_000));

    // (d) ham2_flamer_scorch_trail: sweeping flank hits (shotClass === 2) ignite non-boss foes with 24 HP/s burn for 180t!
    const wScorch = makeHadesWorld({ p1: makeV3Loadout('wpn_flamer'), level: 3 });
    addHammer(wScorch.players[0], 'wpn_flamer', 'ham2_flamer_scorch_trail');
    const flankPrey = spawnTarget(wScorch, 152, 240, { hpSub: 500_000, maxHpSub: 500_000, radiusFx: fxFromInt(12) });
    stepWorld(wScorch, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    for (const s of wScorch.pools.playerShots) {
      if (s.active && s.shotClass !== 2) s.active = false;
    }
    for (let t = 0; t < 20 && flankPrey.burnTicks === 0; t++) stepWorld(wScorch, 0, 0, QUIET_REGISTRY);
    expect(flankPrey.burnTicks, 'ham2_flamer_scorch_trail ignites 180t burn').toBeGreaterThan(150);
    expect(flankPrey.burnDpsSub).toBe(2_400);

    // (e) ham2_flamer_dragon_focus (Point-Blank Dragon Core): static core streams deal +22% within 120 px of the muzzle, +0% beyond (no FOCUS).
    expect(FLAMER_POINT_BLANK_RADIUS_FX).toBe(120 * 256);
    expect(FLAMER_POINT_BLANK_BONUS_BPS).toBe(2_200);
    const dragonCoreHit = (distancePx: number): number => {
      const w = makeHadesWorld({ p1: makeV3Loadout('wpn_flamer'), level: 4 });
      addHammer(w.players[0], 'wpn_flamer', 'ham2_flamer_dragon_focus');
      const p = w.players[0];
      // The left static core launches from x - 5 px: park the prey squarely on that stream.
      const prey = spawnTarget(w, divTrunc(p.x, 256) - 5, divTrunc(p.y, 256) - distancePx, {
        hpSub: 500_000,
        maxHpSub: 500_000,
        radiusFx: fxFromInt(6),
      });
      stepWorld(w, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      // Keep only the left core stream (tendrilIdx 0) to isolate the single-contact bonus cleanly.
      for (const s of w.pools.playerShots) {
        if (s.active && s.tendrilIdx !== 0) s.active = false;
      }
      expect(w.pools.playerShots.find((s) => s.active)!.damageSub, 'muzzle damage stays 1_120').toBe(1_120);
      for (let t = 0; t < 90 && w.pools.playerShots.some((s) => s.active); t++) stepWorld(w, 0, 0, QUIET_REGISTRY);
      return 500_000 - prey.hpSub;
    };
    expect(dragonCoreHit(60)).toBe(scaleBps(1_120, 12_200)); // close range <= 120 px: +22%
    expect(dragonCoreHit(119)).toBe(scaleBps(1_120, 12_200));
    expect(dragonCoreHit(160)).toBe(1_120); // far range > 120 px: +0%
    // Precision Dodge never toggles the Dragon Core on or off.
    const wDfDod = makeHadesWorld({ p1: makeV3Loadout('wpn_flamer'), level: 4 });
    addHammer(wDfDod.players[0], 'wpn_flamer', 'ham2_flamer_dragon_focus');
    stepWorld(wDfDod, INPUT_BIT.FIRE | INPUT_BIT.FOCUS, 0, QUIET_REGISTRY);
    expect(wDfDod.pools.playerShots.find((s) => s.active && s.shotClass === 1)!.damageSub).toBe(1_120);

    // (f) ham2_flamer_solar_crown: every 8th volley launches oversized piercing isSuperCrown (+1 pierce, +512 radiusFx, 30% single-contact splash)!
    const wSolar = makeHadesWorld({ p1: makeV3Loadout('wpn_flamer'), level: 2 });
    addHammer(wSolar.players[0], 'wpn_flamer', 'ham2_flamer_solar_crown');
    const crownFlags: boolean[] = [];
    let sawSuperCrownEvent = false;
    for (let v = 1; v <= 8; v++) {
      wSolar.players[0].fireCooldownTicks = 0;
      for (const s of wSolar.pools.playerShots) s.active = false;
      stepWorld(wSolar, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      const cores = wSolar.pools.playerShots.filter((s) => s.active && s.shotClass === 1);
      crownFlags.push(cores.every((s) => s.isSuperCrown));
      if (v === 8) {
        expect(cores[0]!.radiusFx).toBe(1_280 + 512);
        expect(cores[0]!.pierceRemaining).toBe(2); // Lv2 base 1 + 1 super crown pierce
        sawSuperCrownEvent = getEvents(wSolar.events).some((e) => e.type === 'player_shot_fired' && e.kind === 'super_crown');
      }
    }
    expect(crownFlags).toEqual([false, false, false, false, false, false, false, true]);
    expect(sawSuperCrownEvent).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* 3. All 25 Core Sponsor Boons & 6 Cross-Sponsor Duos                 */
/* ------------------------------------------------------------------ */

describe('WT1A — All 25 Core Sponsor Boons & 6 Cross-Sponsor Duos', () => {
  it('registers 5 Sponsors × 5 Core Boons (Rank 1..5, zero drawbacks, safe literals) + 6 Duos', () => {
    expect(SPONSOR_ORDER).toHaveLength(5);
    expect(Object.keys(SPONSORS)).toHaveLength(5);
    expect(CORE_BOON_ORDER).toHaveLength(25);
    expect(DUO_BOON_ORDER).toHaveLength(6);
    expect(Object.keys(BOONS)).toHaveLength(31);

    for (const id of CORE_BOON_ORDER) {
      const def = BOONS[id];
      expect(def.isDuo).toBe(false);
      expect(def.maxRank).toBe(5);
      expect(def.valuesByRank).toHaveLength(5);
      expect(def.grantsShieldCharge).toBe(false);
      expect(def.bypassesCapacitorFloor).toBe(false);
      expect(def.grantsExtraLife).toBe(false);
      expect(def.erasesStandardBullets).toBe(false);
      // Rarity scaling: Rare 1.3x / Heroic 1.6x (inverted for cooldowns/lockout).
      const common1 = getBoonEffectiveValue(id, 1, 'common');
      const heroic1 = getBoonEffectiveValue(id, 1, 'heroic');
      expect(common1).toBeGreaterThan(0);
      expect(heroic1).not.toBe(common1);
    }

    for (const id of DUO_BOON_ORDER) {
      const def = BOONS[id];
      expect(def.isDuo).toBe(true);
      expect(def.maxRank).toBe(1);
      expect(def.duoSponsors).toHaveLength(2);
    }
  });

  it('Afterburner Thrusters is strictly opt-in Aegis Boon (never innate, never Mirror); Thermal Purge melts chill while raw wpn_flame does NOT', () => {
    // Max Mirror WITHOUT Afterburner Boon: pressing ACTIVE does NOT dash.
    const wNoDash = makeHadesWorld({
      mirrorRanks: { mirror_thrusters: 2 },
    });
    const pNo = wNoDash.players[0];
    const y0 = pNo.y;
    stepWorld(wNoDash, INPUT_BIT.ACTIVE | INPUT_BIT.UP, 0, QUIET_REGISTRY);
    expect(pNo.dashTicksRemaining).toBe(0);
    expect(y0 - pNo.y).toBe(pNo.loadout.moveSpeedFx); // normal thruster-boosted movement only

    // WITH Aegis Afterburner Thrusters Boon: ACTIVE dashes with 0 i-frames!
    const wDash = makeHadesWorld({});
    addBoon(wDash.players[0], 'boon_aegis_afterburner_thrusters', 1, 'common');
    stepWorld(wDash, INPUT_BIT.ACTIVE | INPUT_BIT.UP, 0, QUIET_REGISTRY);
    expect(wDash.players[0].dashTicksRemaining).toBeGreaterThan(0);
    expect(wDash.players[0].iFrames).toBe(0);

    // Raw wpn_flame does NOT grant passive chill immunity; Inferno Thermal Purge clears chill on burning kill!
    const wFlame = makeHadesWorld({ p1: makeV3Loadout('wpn_flame'), level: 3 });
    wFlame.players[0].chillTicks = 90;
    stepWorld(wFlame, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    expect(wFlame.players[0].chillTicks).toBe(89); // only natural 1t decay, NOT cleared

    const wPurge = makeHadesWorld({ p1: makeV3Loadout('wpn_spread'), level: 3 });
    addBoon(wPurge.players[0], 'boon_inferno_thermal_purge', 1, 'common');
    wPurge.players[0].chillTicks = 90;
    const burningMob = spawnTarget(wPurge, 135, 250, { hpSub: 100, maxHpSub: 100, burnTicks: 60 });
    stepWorld(wPurge, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    for (let t = 0; t < 15 && burningMob.active; t++) stepWorld(wPurge, 0, 0, QUIET_REGISTRY);
    expect(burningMob.active).toBe(false);
    expect(wPurge.players[0].chillTicks).toBe(0); // purged on burning kill!
  });

  it('Swarm Boons: Flank Turrets, Micro-Missile Pod & Point-Defense Drone all co-exist simultaneously with no FOCUS/FIRE hold (pods auto-fire at base cadence while a target lives)', () => {
    const w = makeHadesWorld({ p1: makeV3Loadout('wpn_spread'), level: 3 });
    const p = w.players[0];
    addBoon(p, 'boon_swarm_flank_turrets', 2, 'common');
    addBoon(p, 'boon_swarm_micro_missile', 2, 'common');
    addBoon(p, 'boon_swarm_point_defense', 2, 'common');
    addBoon(p, 'boon_swarm_wingman_sync', 2, 'common');
    addBoon(p, 'boon_swarm_focus_overclock', 2, 'common');

    spawnTarget(w, 135, 160, { hpSub: 500_000, maxHpSub: 500_000 });
    const ord = spawnBulletAt(w, p.x, p.y - fxFromInt(40), { ordnanceKind: 'missile', hpSub: 1_000, maxHpSub: 1_000 });

    const seenKinds = new Set<string>();
    for (let t = 0; t < 40; t++) {
      stepWorld(w, INPUT_BIT.FOCUS, 0, QUIET_REGISTRY);
      for (const ev of getEvents(w.events)) {
        if (ev.type === 'wingman_fired' && ev.kind !== undefined) seenKinds.add(ev.kind);
      }
    }
    expect(seenKinds.has('flank_turrets')).toBe(true);
    expect(seenKinds.has('micro_missile')).toBe(true);
    expect(seenKinds.has('point_defense')).toBe(true);
    expect(ord.active, 'Point-Defense Drone intercepts ordnance').toBe(false);
  });

  it('Reinforced Cell enforces >= 120t lockout floor, Static Arc respects global MAX_ARC_BOLTS_PER_PILOT = 6', () => {
    // Reinforced Cell Rank 5 Heroic still floors lockout at REINFORCED_CELL_LOCKOUT_FLOOR_TICKS (120t).
    const wCell = makeHadesWorld({});
    addBoon(wCell.players[0], 'boon_aegis_reinforced_cell', 5, 'heroic');
    wCell.players[0].shieldCharges = 1;
    spawnBulletAt(wCell, wCell.players[0].x, wCell.players[0].y);
    stepWorld(wCell, 0, 0, QUIET_REGISTRY);
    expect(wCell.players[0].capacitorLockoutTicks).toBeGreaterThanOrEqual(REINFORCED_CELL_LOCKOUT_FLOOR_TICKS);
    expect(wCell.players[0].capacitorLockoutTicks).toBe(120);

    // Global MAX_ARC_BOLTS_PER_PILOT = 6 across Static Arc / Beam Arc.
    expect(MAX_ARC_BOLTS_PER_PILOT).toBe(6);
    const wArc = makeHadesWorld({ p1: makeV3Loadout('wpn_beam'), level: 6 });
    addHammer(wArc.players[0], 'wpn_beam', 'ham1_beam_arc');
    addBoon(wArc.players[0], 'boon_volt_static_arc', 5, 'heroic');
    for (let i = 0; i < 12; i++) {
      spawnTarget(wArc, 90 + (i % 4) * 28, 180 + divTrunc(i, 4) * 24, { hpSub: 500_000, maxHpSub: 500_000 });
    }
    let maxArcsInSingleTick = 0;
    for (let t = 0; t < 30; t++) {
      stepWorld(wArc, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      const tickArcs = getEvents(wArc.events).filter((ev) => ev.type === 'evolution_proc' && ev.kind === 'arc_chain').length;
      if (tickArcs > maxArcsInSingleTick) maxArcsInSingleTick = tickArcs;
    }
    expect(maxArcsInSingleTick).toBeGreaterThan(0);
    expect(maxArcsInSingleTick).toBeLessThanOrEqual(MAX_ARC_BOLTS_PER_PILOT);
  });

  it('Tempest Capacitor Duo: sets pendingTempestRefill on shatter, credits 0 during lockout, and credits exact +25% on lockout===0 tick', () => {
    const w = makeHadesWorld({});
    const p = w.players[0];
    addBoon(p, 'duo_tempest_capacitor', 1, 'duo');
    p.shieldCharges = 1;
    p.capacitorGauge = 0;

    // Ordnance inside 56 px is cleared by Tempest shatter chain.
    const nearOrd = spawnBulletAt(w, p.x + fxFromInt(30), p.y, { ordnanceKind: 'missile', hpSub: 5_000, maxHpSub: 5_000 });
    spawnBulletAt(w, p.x, p.y); // shatter trigger
    stepWorld(w, 0, 0, QUIET_REGISTRY);

    expect(p.shieldCharges).toBe(0);
    expect(p.pendingTempestRefill).toBe(true);
    expect(p.capacitorLockoutTicks).toBe(CAPACITOR_LOCKOUT_TICKS);
    expect(nearOrd.active, 'Tempest Capacitor clears nearby ordnance on shatter').toBe(false);

    // Step through lockout: Capacitor stays strictly 0 while capacitorLockoutTicks > 0!
    for (let t = 0; t < CAPACITOR_LOCKOUT_TICKS - 1; t++) {
      stepWorld(w, 0, 0, QUIET_REGISTRY);
      expect(p.capacitorGauge, `tick ${t} during lockout must stay 0`).toBe(0);
      expect(p.pendingTempestRefill).toBe(true);
    }

    // Exact tick lockout reaches 0: +25% Capacitor (150_000) + 1t trickle (20) credited!
    stepWorld(w, 0, 0, QUIET_REGISTRY);
    expect(p.capacitorLockoutTicks).toBe(0);
    expect(p.pendingTempestRefill).toBe(false);
    expect(p.capacitorGauge).toBe(divTrunc(GAUGE_FULL, 4) + 20);
  });

  it('all other 5 Cross-Sponsor Duos (Plasma Storm, Cinder Drones, Barrage Protocol, Thermobaric Payload, Vanguard Breaker) fire live & Duo occupies 1 of 3 draft slots', () => {
    // 1. Plasma Storm: Volt arc hitting a burning foe detonates AoE onto adjacent foe.
    const wPs = makeHadesWorld({ p1: makeV3Loadout('wpn_beam'), level: 2 });
    addHammer(wPs.players[0], 'wpn_beam', 'ham1_beam_arc');
    addBoon(wPs.players[0], 'duo_plasma_storm', 1, 'duo');
    spawnTarget(wPs, 135, 220, { hpSub: 500_000, maxHpSub: 500_000 });
    const burningChain = spawnTarget(wPs, 165, 220, { hpSub: 500_000, maxHpSub: 500_000, burnTicks: 120 });
    const bystander = spawnTarget(wPs, 185, 220, { hpSub: 500_000, maxHpSub: 500_000 });
    for (let t = 0; t < 20; t++) stepWorld(wPs, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    expect(burningChain.hpSub).toBeLessThan(500_000);
    expect(bystander.hpSub, 'Plasma Storm detonates burning arc target onto bystander').toBeLessThan(500_000);

    // 2. Cinder Drones: Swarm pod shot ignites target with burnTicks > 0.
    const wCd = makeHadesWorld({});
    addBoon(wCd.players[0], 'boon_swarm_flank_turrets', 1, 'common');
    addBoon(wCd.players[0], 'duo_cinder_drones', 1, 'duo');
    const droneTarget = spawnTarget(wCd, 135, 220, { hpSub: 500_000, maxHpSub: 500_000 });
    for (let t = 0; t < 40 && droneTarget.burnTicks === 0; t++) stepWorld(wCd, 0, 0, QUIET_REGISTRY);
    expect(droneTarget.burnTicks, 'Cinder Drones ignites target').toBeGreaterThan(0);

    // 3. Barrage Protocol: Smart Bomb AND every 6th graze fire a triple Swarm salvo (6th graze shares SWAP_RETROFIT_ICD_TICKS = 360).
    const wBp = makeHadesWorld({
      p1: makeV3Loadout('wpn_spread'),
    });
    addBoon(wBp.players[0], 'duo_barrage_protocol', 1, 'duo');
    spawnTarget(wBp, 135, 160, { hpSub: 500_000, maxHpSub: 500_000 });
    wBp.players[0].stats.grazes = 5;
    spawnBulletAt(wBp, wBp.players[0].x + fxFromInt(10), wBp.players[0].y);
    stepWorld(wBp, 0, 0, QUIET_REGISTRY);
    expect(wBp.players[0].stats.grazes).toBe(6);
    const swarmShots = wBp.pools.playerShots.filter((s) => s.active && s.isWingman);
    expect(swarmShots.length).toBeGreaterThanOrEqual(3);
    expect(wBp.players[0].swapRetrofitCooldownTicks).toBe(SWAP_RETROFIT_ICD_TICKS);

    const wBpBomb = makeHadesWorld({ p1: makeV3Loadout('wpn_spread') });
    addBoon(wBpBomb.players[0], 'duo_barrage_protocol', 1, 'duo');
    spawnTarget(wBpBomb, 135, 160, { hpSub: 500_000, maxHpSub: 500_000 });
    stepWorld(wBpBomb, INPUT_BIT.BOMB, 0, QUIET_REGISTRY);
    stepWorld(wBpBomb, 0, 0, QUIET_REGISTRY); // release detonates Smart Bomb!
    expect(wBpBomb.pools.playerShots.filter((s) => s.active && s.isWingman).length).toBeGreaterThanOrEqual(3);

    // 4. Thermobaric Payload: Bomb Shrapnel hit spawns mini-napalm hazard puddle (blastY = p.y - 48 px, shard 0 flies +x).
    const wTp = makeHadesWorld({});
    addBoon(wTp.players[0], 'boon_ballistics_bomb_shrapnel', 1, 'common');
    addBoon(wTp.players[0], 'duo_thermobaric_payload', 1, 'duo');
    spawnTarget(wTp, 175, divTrunc(wTp.players[0].y, 256) - 48, {
      hpSub: 500_000,
      maxHpSub: 500_000,
      radiusFx: fxFromInt(24),
    });
    stepWorld(wTp, INPUT_BIT.BOMB, 0, QUIET_REGISTRY);
    for (let t = 0; t < 20; t++) stepWorld(wTp, 0, 0, QUIET_REGISTRY);
    expect(wTp.pools.hazards.some((h) => h.active && h.kind === 'napalm')).toBe(true);

    // 5. Vanguard Breaker: while shielded, +25% enemy armor shred.
    const wVb = makeHadesWorld({ p1: makeV3Loadout('wpn_beam'), level: 1 });
    addBoon(wVb.players[0], 'duo_vanguard_breaker', 1, 'duo');
    wVb.players[0].shieldCharges = 1;
    const armTarget = spawnTarget(wVb, 135, 250, { armorBps: 4_000, hpSub: 500_000, maxHpSub: 500_000 });
    stepWorld(wVb, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    for (let t = 0; t < 15 && wVb.pools.playerShots.some((s) => s.active); t++) stepWorld(wVb, 0, 0, QUIET_REGISTRY);
    const dmgWithDuo = 500_000 - armTarget.hpSub;

    const wNoVb = makeHadesWorld({ p1: makeV3Loadout('wpn_beam'), level: 1 });
    const armTarget2 = spawnTarget(wNoVb, 135, 250, { armorBps: 4_000, hpSub: 500_000, maxHpSub: 500_000 });
    stepWorld(wNoVb, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    for (let t = 0; t < 15 && wNoVb.pools.playerShots.some((s) => s.active); t++) stepWorld(wNoVb, 0, 0, QUIET_REGISTRY);
    expect(dmgWithDuo).toBeGreaterThan(500_000 - armTarget2.hpSub);

    // Duo eligibility & 1-of-3 draft slot presence.
    const wDraft = makeHadesWorld({ mirrorRanks: { mirror_duo_resonance: 2 }, seed: 7 });
    addBoon(wDraft.players[0], 'boon_inferno_cinder_shots', 1, 'common');
    addBoon(wDraft.players[0], 'boon_volt_graze_siphon', 1, 'common');
    expect(
      getEligibleDuoIds(
        new Set(['inferno', 'volt']),
        new Set(wDraft.players[0].boons.map((b) => b.boonId)),
      ),
    ).toContain('duo_plasma_storm' satisfies DuoBoonId);
    let sawDuoInSlot = false;
    for (let s = 1; s <= 25; s++) {
      const wd = makeHadesWorld({ mirrorRanks: { mirror_duo_resonance: 2 }, seed: s });
      addBoon(wd.players[0], 'boon_inferno_cinder_shots', 1, 'common');
      addBoon(wd.players[0], 'boon_volt_graze_siphon', 1, 'common');
      expect(openDraftOffer(wd, 'boon', true)).toBe(true);
      expect(wd.retrofitOffer.draftOptions[0]).toHaveLength(3);
      if (wd.retrofitOffer.draftOptions[0].some((c) => c.id === 'duo_plasma_storm')) {
        sawDuoInSlot = true;
        break;
      }
    }
    expect(sawDuoInSlot, 'eligible Duo occupies 1 of 3 draft slots').toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* 4. Draft Queue, Missed Zeppelin/Crate, 2P Reroll & Pom Overcharge   */
/* ------------------------------------------------------------------ */

describe('WT1A — Draft Cadence, Missed Crate Guarantee, 2P Shared Reroll & Pom Overcharge', () => {
  it('removes 5-retrofit cap (MAX_BOONS_PER_PILOT = 24), verifies post-boss Hammer #1/#2 cadence & initialDraftQueue chaining', () => {
    expect(MAX_BOONS_PER_PILOT).toBe(24);
    expect(postBossDraftKindForSector(0)).toBe('hammer_1');
    expect(postBossDraftKindForSector(1)).toBe('boon');
    expect(postBossDraftKindForSector(2)).toBe('boon');
    expect(postBossDraftKindForSector(3)).toBe('hammer_2');
    expect(postBossDraftKindForSector(4)).toBe('boon');

    // initialDraftQueue (PAR_BUILD_BY_SECTOR[1]: ['hammer_1', 'boon', 'boon']) chains 3 drafts cleanly at tick 0!
    const parS2 = PAR_BUILD_BY_SECTOR[1];
    const w = makeHadesWorld({
      rules: { initialDraftQueue: parS2.initialDraftQueue },
      level: parS2.parWeaponLevel,
    });
    expect(w.phase).toBe('RetrofitOffer');
    expect(w.retrofitOffer.draftKind).toBe('hammer_1');
    expect(w.retrofitOffer.draftTotal).toBe(3);

    expect(applyRetrofitCommand(w, { atTick: w.tick, pilot: 0, action: 'pick_0' }, QUIET_REGISTRY)).toBe(true);
    expect(w.players[0].hammers).toHaveLength(1);
    expect(w.phase).toBe('RetrofitOffer');
    expect(w.retrofitOffer.draftKind).toBe('boon');

    expect(applyRetrofitCommand(w, { atTick: w.tick, pilot: 0, action: 'pick_0' }, QUIET_REGISTRY)).toBe(true);
    expect(w.players[0].boons).toHaveLength(1);
    expect(w.phase).toBe('RetrofitOffer');

    expect(applyRetrofitCommand(w, { atTick: w.tick, pilot: 0, action: 'pick_0' }, QUIET_REGISTRY)).toBe(true);
    expect(w.players[0].boons).toHaveLength(2);
    expect(w.phase).toBe('Playing');
  });

  it('queues a guaranteed boon draft if mid-sector retrofit_zeppelin escapes off-screen OR retrofit_crate goes uncollected at boss clear', () => {
    // 1. Escaped zeppelin carrier past CULL_BOTTOM_FX (424 px) pushes 'boon' into pendingQueue.
    const wEsc = makeHadesWorld({});
    spawnTarget(wEsc, 135, 430, {
      enemyId: 'enemy_retrofit_zeppelin',
      guaranteedDrop: 'retrofit_crate',
      vy: 2_048,
      ageTicks: 200,
    });
    stepWorld(wEsc, 0, 0, QUIET_REGISTRY);
    expect(wEsc.retrofitOffer.pendingQueue).toContain('boon');

    // 2. Uncollected retrofit_crate pickup on field at boss clear queues 'boon' alongside post-S1 'hammer_1'.
    const wCrate = makeHadesWorld({});
    spawnPickup(wCrate, 'retrofit_crate', fxFromInt(10), fxFromInt(10), 0);
    wCrate.boss.active = true;
    wCrate.boss.defeated = true;
    wCrate.boss.timedOut = false;
    wCrate.timeline.sectorClearInvuln = true;
    wCrate.timeline.sectorClearGraceTicks = 1;
    stepWorld(wCrate, 0, 0, QUIET_REGISTRY, { maxSectorIndex: 5 });
    expect(wCrate.phase).toBe('RetrofitOffer');
    expect(wCrate.retrofitOffer.draftKind).toBe('hammer_1');
    expect(wCrate.retrofitOffer.pendingQueue).toContain('boon');
  });

  it('2P Shared Reroll decrements sharedRerollsRemaining by 1 and rerolls ONLY the pressing unconfirmed pilot’s 3 options', () => {
    const w = makeHadesWorld({
      mode: 'coop',
      mirrorRanks: { mirror_rerolls: 2 },
    });
    expect(w.retrofitOffer.sharedRerollsRemaining).toBe(2);
    expect(openDraftOffer(w, 'boon', false)).toBe(true);

    const p1Before = w.retrofitOffer.draftOptions[0].map((c) => `${c.id}:${c.rarity}`);
    const p2Before = w.retrofitOffer.draftOptions[1].map((c) => `${c.id}:${c.rarity}`);

    expect(applyRetrofitCommand(w, { atTick: w.tick, pilot: 0, action: 'reroll' }, QUIET_REGISTRY)).toBe(true);
    expect(w.retrofitOffer.sharedRerollsRemaining).toBe(1);
    const p1After = w.retrofitOffer.draftOptions[0].map((c) => `${c.id}:${c.rarity}`);
    const p2After = w.retrofitOffer.draftOptions[1].map((c) => `${c.id}:${c.rarity}`);
    expect(p2After).toEqual(p2Before); // P2 options untouched!
    expect(p1After).toHaveLength(3);
    expect(p1After).not.toEqual(p1Before);
  });

  it('Pom Overcharge at Lv 6 MAX: every 3 surplus P upgrades 1 owned Boon +1 Rank, emits pom_overcharge, pays +25 Salvage (replacing +12) & +8% Cap', () => {
    expect(OVERCHARGE_SURPLUS_P_INTERVAL).toBe(3);
    expect(POM_OVERCHARGE_SALVAGE).toBe(25);
    const w = makeHadesWorld({ level: 6 });
    const p = w.players[0];
    p.shieldCharges = 0;
    p.capacitorGauge = 0;
    addBoon(p, 'boon_volt_supercharge' satisfies CoreBoonId, 1, 'common');

    // Surplus #1 & #2: normal +12 Salvage each, rank stays 1.
    const sal0 = w.economy.currentSectorSalvage;
    spawnPickup(w, 'power', p.x, p.y, 0);
    stepWorld(w, 0, 0, QUIET_REGISTRY);
    expect(p.surplusPCount).toBe(1);
    expect(w.economy.currentSectorSalvage - sal0).toBe(12);
    expect(p.boons[0]!.rank).toBe(1);

    spawnPickup(w, 'power', p.x, p.y, 0);
    stepWorld(w, 0, 0, QUIET_REGISTRY);
    expect(p.surplusPCount).toBe(2);
    expect(w.economy.currentSectorSalvage - sal0).toBe(24);
    expect(p.boons[0]!.rank).toBe(1);

    // Surplus #3: POM OVERCHARGE! Upgrades Boon Rank 1 -> 2, pays +25 Salvage (replacing +12!), +8% Cap, emits 'pom_overcharge'.
    const salBefore3 = w.economy.currentSectorSalvage;
    const capBefore3 = p.capacitorGauge;
    spawnPickup(w, 'power', p.x, p.y, 0);
    stepWorld(w, 0, 0, QUIET_REGISTRY);
    expect(p.surplusPCount).toBe(0);
    expect(p.boons[0]!.rank).toBe(2);
    expect(w.economy.currentSectorSalvage - salBefore3).toBe(POM_OVERCHARGE_SALVAGE);
    expect(p.capacitorGauge - capBefore3).toBe(POM_OVERCHARGE_CAPACITOR + 20); // +8% Cap + 20 trickle
    expect(getEvents(w.events).some((ev) => ev.type === 'pom_overcharge')).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* 5. Zero Hit-Loss, Cryo Chill & Boss Crosswind                       */
/* ------------------------------------------------------------------ */

describe('WT1A — Zero Hit/Death Power Loss, Cryo Chill & Boss Crosswind', () => {
  it('hull death preserves Lv 5 + pips + Hammers + Boons, clears chillTicks, grants 120t i-frames & 48 px bullet-clear shockwave', () => {
    const w = makeHadesWorld({ level: 5 });
    const p = w.players[0];
    p.shieldCharges = 0;
    p.bombs = 0;
    p.pProgress = 3;
    p.chillTicks = 90;
    addHammer(p, 'wpn_spread', 'ham1_spread_flak');
    addBoon(p, 'boon_volt_supercharge', 2, 'rare');

    // Lethal bullet on pilot, near bullet within 48 px, far bullet beyond 48 px.
    spawnBulletAt(w, p.x, p.y);
    const nearB = spawnBulletAt(w, p.x + fxFromInt(36), p.y);
    const farB = spawnBulletAt(w, p.x + DEATH_CLEAR_RADIUS_FX + fxFromInt(12), p.y);

    stepWorld(w, 0, 0, QUIET_REGISTRY);
    expect(p.lives).toBe(2);
    expect(p.weaponLevel).toBe(5);
    expect(p.pProgress).toBe(3);
    expect(p.hammers).toHaveLength(1);
    expect(p.boons).toHaveLength(1);
    expect(p.chillTicks).toBe(0);
    expect(p.iFrames).toBe(RESPAWN_IFRAMES_TICKS);
    expect(nearB.active, '48 px death safety shockwave clears near bullet').toBe(false);
    expect(farB.active, 'bullet beyond 48 px spared').toBe(true);
  });

  it('cryo_zone slows move to 70% and weapon fire cadence by exact +20% (including 3t wpn_beam) without breaking sectorNoHitValid', () => {
    expect(CHILL_SPEED_BPS).toBe(7_000);
    const wMove = makeHadesWorld({});
    const pMove = wMove.players[0];
    const hIdx = allocHazard(wMove);
    const hz = wMove.pools.hazards[hIdx]!;
    hz.kind = 'cryo_zone';
    hz.x = pMove.x;
    hz.y = pMove.y;
    hz.radiusFx = fxFromInt(32);
    hz.remainingTicks = 60;
    hz.maxTicks = 60;

    // Step 1 applies cryo_zone -> chillTicks > 0, zero damage, sectorNoHitValid stays true!
    stepWorld(wMove, 0, 0, QUIET_REGISTRY);
    expect(pMove.chillTicks).toBeGreaterThan(0);
    expect(pMove.lives).toBe(3);
    expect(pMove.shieldCharges).toBe(1);
    expect(wMove.timeline.sectorNoHitValid).toBe(true);

    // Step 2 moving right under chill: displacement is exactly 70% of moveSpeedFx.
    const xBefore = pMove.x;
    stepWorld(wMove, INPUT_BIT.RIGHT, 0, QUIET_REGISTRY);
    expect(pMove.x - xBefore).toBe(scaleBps(pMove.loadout.moveSpeedFx, CHILL_SPEED_BPS));

    // Exact +20% fractional cooldown on 3-tick wpn_beam over 360 ticks:
    // Unchilled: 360 / 3 = 120 volleys. Chilled (+20% -> 3.6t avg): 360 / 3.6 = 100 volleys exact!
    const countVolleys = (weaponId: WeaponId, chilled: boolean): number => {
      const w = makeHadesWorld({ p1: makeV3Loadout(weaponId), level: 2 });
      let count = 0;
      for (let t = 0; t < 360; t++) {
        if (chilled) w.players[0].chillTicks = 30;
        stepWorld(w, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
        if (getEvents(w.events).some((ev) => ev.type === 'player_shot_fired')) count += 1;
      }
      return count;
    };
    expect(countVolleys('wpn_beam', false)).toBe(120);
    expect(countVolleys('wpn_beam', true)).toBe(100); // exact 1.20x slower (120 / 1.2 = 100)!
    expect(countVolleys('wpn_spread', false)).toBe(60);
    expect(countVolleys('wpn_spread', true)).toBe(50); // exact 1.20x slower (60 / 1.2 = 50)!
  });

  it('boss.windForceFx clamps at ±90 fx/t, preserves >= 50% upwind speed, and NEVER pushes DownedBeacon rescue beacons', () => {
    expect(MAX_WIND_FORCE_FX).toBe(90);
    const w = makeHadesWorld({ mode: 'coop' });
    const p1 = w.players[0];
    const p2 = w.players[1];
    w.boss.active = true;
    w.boss.windForceFx = 500; // over-cap wind -> clamped to +90 fx/t
    // During telegraph (windActiveTicks === 0), signed windForceFx is populated for render telegraphs with ZERO push!
    w.boss.windTelegraphTicks = 48;
    w.boss.windActiveTicks = 0;
    const xTele0 = p1.x;
    stepWorld(w, 0, 0, QUIET_REGISTRY);
    expect(p1.x).toBe(xTele0);

    w.boss.windTelegraphTicks = 0;
    w.boss.windActiveTicks = 60;

    // Down P2 to a rescue beacon.
    p2.status = 'DownedBeacon';
    p2.beacon.active = true;
    p2.beacon.x = fxFromInt(160);
    p2.beacon.y = fxFromInt(200);
    p2.beacon.remainingTicks = 200;

    // P1 idle: drifts +90 fx/t right.
    const xIdle0 = p1.x;
    const bx0 = p2.beacon.x;
    stepWorld(w, 0, 0, QUIET_REGISTRY);
    expect(p1.x - xIdle0).toBe(MAX_WIND_FORCE_FX);
    expect(p2.beacon.x).toBe(bx0); // Rescue Beacon untouched by wind!

    // P1 moving left against +90 wind under chill: upwind net speed >= 50% of current speed.
    p1.chillTicks = 30;
    const chilledSpeed = scaleBps(p1.loadout.moveSpeedFx, CHILL_SPEED_BPS);
    const xUpwind0 = p1.x;
    stepWorld(w, INPUT_BIT.LEFT, 0, QUIET_REGISTRY);
    expect(xUpwind0 - p1.x).toBeGreaterThanOrEqual(divTrunc(chilledSpeed, 2));
  });
});

/* ------------------------------------------------------------------ */
/* 6. Victory Dance Sim Contract                                       */
/* ------------------------------------------------------------------ */

describe('WT1A — 180-Tick Victory Dance Sim Contract', () => {
  it('enforces ceasefire, bomb/active lock, pickup auto-vacuum + no medal_missed, steering lock <= 112t, victory_flyoff at 40t & canonical redeploy', () => {
    expect(SECTOR_CLEAR_GRACE_TICKS).toBe(180);
    expect(VICTORY_AUTOPILOT_LOCK_TICKS).toBe(112);
    const VICTORY_FLYOFF_EVENT_TICKS = 40;

    const w = makeHadesWorld({ mode: 'coop' });
    const p1 = w.players[0];
    const p2 = w.players[1];
    addBoon(p1, 'boon_aegis_afterburner_thrusters', 1, 'common');
    p1.bombs = 3;
    w.boss.active = true;
    w.boss.defeated = true;
    w.boss.timedOut = false;
    w.timeline.sectorClearInvuln = true;
    w.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS;
    w.economy.medalChainBps = 10_000;

    // Distant medal auto-vacuums instead of falling off-screen / breaking chain.
    spawnPickup(w, 'medal', fxFromInt(20), fxFromInt(30), 100);

    // At graceTicks = 180 (> 112): pilot can still steer, but FIRE, BOMB & ACTIVE are locked!
    const x0 = p1.x;
    stepWorld(w, INPUT_BIT.FIRE | INPUT_BIT.BOMB | INPUT_BIT.ACTIVE | INPUT_BIT.RIGHT, 0, QUIET_REGISTRY, { maxSectorIndex: 5 });
    expect(p1.x).toBeGreaterThan(x0);
    expect(p1.bombs).toBe(3);
    expect(p1.dashTicksRemaining).toBe(0);
    expect(w.pools.playerShots.some((s) => s.active)).toBe(false);

    // Step until graceTicks reaches 112: steering freezes cleanly, medal gets vacuumed with zero medal_missed!
    let sawFlyoff = false;
    let flyoffTickGrace = -1;
    let sawMedalMissed = false;
    let steeringFrozenVerified = false;
    while (w.timeline.sectorIndex === 0 && w.phase === 'Playing') {
      const graceBefore = w.timeline.sectorClearGraceTicks;
      const pxBefore = p1.x;
      stepWorld(w, INPUT_BIT.LEFT | INPUT_BIT.FIRE, 0, QUIET_REGISTRY, { maxSectorIndex: 5 });
      if (graceBefore <= VICTORY_AUTOPILOT_LOCK_TICKS && w.timeline.sectorIndex === 0) {
        expect(p1.x).toBe(pxBefore);
        steeringFrozenVerified = true;
      }
      for (const ev of getEvents(w.events)) {
        if (ev.type === 'victory_flyoff') {
          sawFlyoff = true;
          flyoffTickGrace = graceBefore;
        }
        if (ev.type === 'medal_missed') sawMedalMissed = true;
      }
    }
    expect(steeringFrozenVerified).toBe(true);
    expect(sawFlyoff).toBe(true);
    expect(flyoffTickGrace).toBe(VICTORY_FLYOFF_EVENT_TICKS);
    expect(sawMedalMissed).toBe(false);
    expect(w.economy.rawMedalsCollected).toBe(1);

    // Canonical 2P bottom redeploy on S2: (111, 300) and (159, 300)!
    expect(w.timeline.sectorIndex).toBe(1);
    expect(p1.x).toBe(fxFromInt(111));
    expect(p1.y).toBe(fxFromInt(300));
    expect(p2.x).toBe(fxFromInt(159));
    expect(p2.y).toBe(fxFromInt(300));
  });

  it('boss timeout NEVER triggers victory ceasefire, steering lock, or victory_flyoff', () => {
    const w = makeHadesWorld({});
    const p1 = w.players[0];
    w.boss.active = true;
    w.boss.defeated = false;
    w.boss.timedOut = true;
    w.timeline.sectorClearInvuln = true;
    w.timeline.sectorClearGraceTicks = 40;

    const x0 = p1.x;
    stepWorld(w, INPUT_BIT.FIRE | INPUT_BIT.RIGHT, 0, QUIET_REGISTRY, { maxSectorIndex: 5 });
    expect(p1.x).toBeGreaterThan(x0); // steering NOT frozen
    expect(w.pools.playerShots.some((s) => s.active)).toBe(true); // ceasefire NOT active
    expect(getEvents(w.events).some((ev) => ev.type === 'victory_flyoff')).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* 7. Mirror V3 Resolution, Salvage Rebalance & Free Contracts         */
/* ------------------------------------------------------------------ */

describe('WT1A — Mirror V3 (10 Nodes + mirrorDisabled), Salvage Rebalance & Free Contracts', () => {
  it('resolves all 10 Mirror nodes with zero Mirror DPS, enforces Phantom shield lock, and suppresses all 10 under mirrorDisabled=true', () => {
    expect(MIRROR_NODE_ORDER).toHaveLength(10);
    expect(MIRROR_TOTAL_SALVAGE_COST).toBe(5_700);
    for (const id of MIRROR_NODE_ORDER) {
      expect(MIRROR_NODES[id].dpsBonusBps).toBe(0);
    }

    const maxedRanks: Record<MirrorNodeId, number> = {
      mirror_graze_collector: 1,
      mirror_reserve_hull: 2,
      mirror_shield_cap: 2,
      mirror_rerolls: 3,
      mirror_requisition: 3,
      mirror_duo_resonance: 2,
      mirror_vanguard_drop: 1,
      mirror_thrusters: 2,
      mirror_tractor_array: 2,
      mirror_ordnance_bay: 2,
    };

    // Normal maxed Mirror on MK-I.
    const wMax = makeHadesWorld({
      p1: makeV3Loadout('wpn_spread', 'wpn_flamer', 'chassis_balanced'),
      mirrorRanks: maxedRanks,
    });
    const pMax = wMax.players[0];
    expect(pMax.lives).toBe(5); // 3 + 2
    expect(pMax.loadout.maxShieldCharges).toBe(2); // 1 + 1
    expect(pMax.loadout.maxBombs).toBe(3); // v0.6 tight cap: MK-I maxBombs (2) + Mirror Ordnance Bay R1 (+1 max)
    expect(pMax.bombs).toBe(2); // MK-I startingBombs (1) + Mirror Ordnance Bay R2 (+1 start)
    expect(pMax.loadout.secondaryWeaponId).toBeNull(); // single focused weapon per sortie!
    expect(pMax.loadout.capacitorRateBonusBps).toBe(1_500); // mirror_graze_collector +15%
    expect(pMax.loadout.weaponMasteryBps).toBe(0);
    expect(pMax.loadout.verticalDpsBonusBps).toBe(0);
    expect(pMax.loadout.activeKind).toBe('none'); // NO innate dash!
    expect(wMax.retrofitOffer.sharedRerollsRemaining).toBe(3);

    // Vanguard Drop opens tick-0 Sponsor Boon draft on Campaign start!
    expect(wMax.phase).toBe('RetrofitOffer');
    expect(wMax.retrofitOffer.draftKind).toBe('boon');

    // Phantom hard-locked to 1 shield & <= 0 capacitor bonus even with Mirror Shield Cap R2 + Graze Siphon Array R1.
    const phantomResolved = resolvePilotLoadoutV3(
      makeV3Loadout('wpn_beam', null, 'chassis_phantom'),
      maxedRanks,
      CONTENT_REGISTRY,
    );
    expect(phantomResolved.maxShieldCharges).toBe(1);
    expect(phantomResolved.capacitorRateBonusBps).toBeLessThanOrEqual(0);

    // Shield Cap R1 lowers min recharge cooldown from base MIN_CHARGE_RECHARGE_TICKS -> 1920t (32s).
    expect(MIN_CHARGE_RECHARGE_TICKS).toBe(3_600);
    expect(MIRROR_SHIELD_CAP_R1_RECHARGE_TICKS).toBe(1_920);

    // Purist Run: rules.mirrorDisabled === true suppresses ALL 10 Mirror nodes!
    const wPurist = makeHadesWorld({
      p1: makeV3Loadout('wpn_spread', 'wpn_flamer', 'chassis_balanced'),
      mirrorRanks: maxedRanks,
      rules: { mirrorDisabled: true, armedContractId: 'contract_purist_run' },
    });
    const pPurist = wPurist.players[0];
    expect(pPurist.lives).toBe(3);
    expect(pPurist.loadout.maxShieldCharges).toBe(1);
    expect(pPurist.loadout.maxBombs).toBe(2); // MK-I base maxBombs (2)
    expect(pPurist.bombs).toBe(1); // MK-I base startingBombs (1)
    expect(pPurist.loadout.secondaryWeaponId).toBeNull();
    expect(pPurist.loadout.capacitorRateBonusBps).toBe(0);
    expect(wPurist.retrofitOffer.sharedRerollsRemaining).toBe(0);
    stepWorld(wPurist, 0, 0, QUIET_REGISTRY);
    expect(wPurist.phase).toBe('Playing'); // Vanguard Drop suppressed!

    // Purist contract succeeds on S6 boss defeat when mirrorDisabled === true.
    wPurist.timeline.sectorIndex = 5;
    wPurist.boss.defeated = true;
    wPurist.boss.timedOut = false;
    expect(evaluateArmedContract(wPurist, 'boss_defeat')).toBe('contract_purist_run');
  });

  it('decouples Salvage multiplier (SALVAGE_MULT_BONUS_DIVISOR = 4: 1.0x..1.5x T0 / 1.875x T5), updates airframe costs & free V3 Contract bounties', () => {
    expect(SALVAGE_MULT_BONUS_DIVISOR).toBe(4);
    expect(AIRFRAME_SALVAGE_COSTS).toEqual({
      chassis_balanced: 0,
      chassis_interceptor: 300,
      chassis_gunship: 500,
      chassis_phantom: 800,
    });

    const w = makeHadesWorld({});
    w.economy.medalChainBps = 0;
    w.economy.grazeMomentumBps = 0;
    expect(computeSortieMultiplierBps(w)).toBe(10_000);
    expect(computeSalvageMultiplierBps(w)).toBe(10_000);

    // Threat 0 max (3.0x score = 30_000 bps) -> 1.50x Salvage (15_000 bps)!
    w.economy.medalChainBps = 15_000;
    w.economy.grazeMomentumBps = 5_000;
    expect(computeSortieMultiplierBps(w)).toBe(30_000);
    expect(computeSalvageMultiplierBps(w)).toBe(15_000);

    // Threat 5 max (4.5x score = 45_000 bps) -> 1.875x Salvage (18_750 bps)!
    const wT5 = makeHadesWorld({ rules: { threatRank: 5, sortieMultCapBps: 45_000, grazeMomentumMaxBps: 20_000 } });
    wT5.economy.medalChainBps = 15_000;
    wT5.economy.grazeMomentumBps = 20_000;
    expect(computeSortieMultiplierBps(wT5)).toBe(45_000);
    expect(computeSalvageMultiplierBps(wT5)).toBe(18_750);

    // V3 Hangar mutations: Mirror upgrade, zero-blueprint Airframe unlock, free Contract arm/switch & one-time Salvage bounty.
    let save: SquadronSaveV3 = { ...createDefaultSquadronSaveV3(), salvage: 1_000 };
    save = upgradeMirrorNodeV3(save, 'mirror_graze_collector')!;
    expect(save.mirrorRanks.mirror_graze_collector).toBe(1);
    expect(save.salvage).toBe(850);

    save = unlockAirframeV3(save, 'chassis_interceptor')!;
    expect(save.unlockedAirframes).toContain('chassis_interceptor');
    expect(save.salvage).toBe(550);

    for (const id of CONTRACT_ORDER) {
      expect(CONTRACTS[id].feeSalvage).toBe(0);
      expect(CONTRACTS[id].entryFeeSalvage).toBe(0);
    }
    save = armContractV3(save, 'contract_ghost_flight')!;
    expect(save.salvage).toBe(550); // free!
    save = armContractV3(save, 'contract_ace_collector')!; // freely switchable!
    expect(save.contracts.armedId).toBe('contract_ace_collector');

    const paid = applyDebriefPayoutV3(
      save,
      { ...EMPTY_REWARDS, salvage: 100, completedContractIds: ['contract_ace_collector'] },
      { mode: 'solo', score: 50_000, sector1Ticks: null, fullDismantled: false },
    );
    expect(paid.salvage).toBe(550 + 100 + CONTRACTS.contract_ace_collector.rewardSalvage);
    expect(paid.contracts.completedIds).toContain('contract_ace_collector');
    expect(paid.contracts.armedId).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* 8. WT1-Rem-Sim — P0-1 Sentinel Collision & Opus P1 Regression Suite */
/* ------------------------------------------------------------------ */

describe('WT1-Rem-Sim — Sentinel Collision P0-1 & Opus P1 Buildcraft Integrity', () => {
  const spawnDummyEnemy = (
    world: WorldState,
    xFx: number,
    yFx: number,
    hpSub: number,
    opts: Partial<EnemySlot> = {},
  ): EnemySlot =>
    spawnTarget(world, divTrunc(xFx, 256), divTrunc(yFx, 256), {
      x: xFx,
      y: yFx,
      spawnX: xFx,
      spawnY: yFx,
      hpSub,
      maxHpSub: hpSub,
      ...opts,
    });

  it('P0-1: PILOT_SENTINEL_ID values are strictly unique and all <= -200', () => {
    const vals = Object.values(PILOT_SENTINEL_ID);
    expect(vals.length).toBeGreaterThanOrEqual(15);
    expect(new Set(vals).size).toBe(vals.length);
    for (const v of vals) {
      expect(v).toBeLessThanOrEqual(-200);
    }
  });

  it('P0-1a: Micro-Missile Pod boss damage & Point-Defense Drone ordnance intercepts keep growing over >= 10 1-second windows (zero plateau)', () => {
    // 1. Micro-Missile Pod boss damage over 12 consecutive 60-tick windows grows monotonically.
    const wM = makeHadesWorld({ p1: makeV3Loadout('wpn_spread'), level: 6 });
    const pM = wM.players[0];
    addBoon(pM, 'boon_swarm_micro_missile', 5, 'heroic');
    addBoon(pM, 'boon_swarm_wingman_sync', 5, 'heroic');
    const boss = spawnDummyEnemy(wM, pM.x, pM.y - fxFromInt(120), 50_000_000, {
      bossPartId: 'boss_s1_colossus_core',
      layer: 'ground',
    });
    const hp0 = boss.hpSub;
    let prevDamage = 0;
    const windowDeltas: number[] = [];
    for (let win = 0; win < 12; win++) {
      for (let t = 0; t < TICK_HZ; t++) {
        stepWorld(wM, 0, 0, QUIET_REGISTRY);
      }
      const totalDmg = hp0 - boss.hpSub;
      windowDeltas.push(totalDmg - prevDamage);
      prevDamage = totalDmg;
    }
    // After initial missile travel (window 0), every single subsequent 1-second window must deal > 0 boss damage!
    for (let win = 1; win < 12; win++) {
      expect(windowDeltas[win]!, `Micro-Missile window ${win} delta`).toBeGreaterThan(0);
    }

    // 2. Point-Defense Drone keeps firing & intercepting ordnance over 12 consecutive 60-tick windows while pilot fires at boss!
    const wPd = makeHadesWorld({ p1: makeV3Loadout('wpn_spread'), level: 6 });
    const pPd = wPd.players[0];
    addBoon(pPd, 'boon_swarm_point_defense', 5, 'heroic');
    spawnDummyEnemy(wPd, pPd.x, pPd.y - fxFromInt(72), 50_000_000, {
      bossPartId: 'boss_s1_colossus_core',
      layer: 'ground',
    });
    const pdShotsByWindow: number[] = [];
    for (let win = 0; win < 12; win++) {
      let fired = 0;
      for (let t = 0; t < TICK_HZ; t++) {
        if (t % 20 === 0) {
          const bIdx = allocEnemyBullet(wPd);
          if (bIdx !== -1) {
            const b = wPd.pools.enemyBullets[bIdx] as EnemyBulletSlot;
            b.x = pPd.x;
            b.y = pPd.y - fxFromInt(48);
            b.vx = 0;
            b.vy = 0;
            b.radiusFx = fxFromInt(5);
            b.ordnanceKind = 'missile';
            b.maxAgeTicks = 180;
          }
        }
        stepWorld(wPd, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
        for (const ev of getEvents(wPd.events)) {
          if (ev.type === 'wingman_fired' && ev.kind === 'point_defense') fired += 1;
        }
      }
      pdShotsByWindow.push(fired);
    }
    for (let win = 0; win < 12; win++) {
      expect(pdShotsByWindow[win]!, `Point-Defense window ${win} shots`).toBeGreaterThan(0);
    }
  });

  it('P0-1c: Quickdraw Shockwave + Swarm does NOT trigger phantom Quickdraw damage surges', () => {
    const runScenario = (withQuickdraw: boolean): { dmg: number; quickdrawSentinel: number } => {
      const w = makeHadesWorld({ p1: makeV3Loadout('wpn_spread', 'wpn_beam'), level: 4 });
      const p = w.players[0];
      addBoon(p, 'boon_swarm_flank_turrets', 5, 'heroic');
      addBoon(p, 'boon_swarm_micro_missile', 5, 'heroic');
      if (withQuickdraw) addBoon(p, 'boon_ballistics_quickdraw_shockwave', 5, 'heroic');
      const boss = spawnDummyEnemy(w, p.x, p.y - fxFromInt(56), 50_000_000, {
        bossPartId: 'boss_s1_colossus_core',
        layer: 'ground',
      });
      const hp0 = boss.hpSub;
      // Never press SWAP: Quickdraw surge must never trigger!
      for (let t = 0; t < 240; t++) stepWorld(w, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      const qEntry = p.beamGrazeCooldowns.find((c) => c.beamId === PILOT_SENTINEL_ID.QUICKDRAW_SURGE);
      return { dmg: hp0 - boss.hpSub, quickdrawSentinel: qEntry?.expiresTick ?? 0 };
    };

    const base = runScenario(false);
    const withQd = runScenario(true);
    expect(withQd.quickdrawSentinel).toBe(0);
    expect(withQd.dmg).toBe(base.dmg);
  });

  it('P0-1d & P1-1: Static Arc + Swarm produces the EXACT same arc count as Static Arc alone, Swarm boss damage stays <= 950 bps, and Static Arc gates by volley bit', () => {
    const runArcTest = (withSwarm: boolean): { arcCount: number; bossDmg: number; taggedShots: number } => {
      const w = makeHadesWorld({ p1: makeV3Loadout('wpn_spread'), level: 6 });
      const p = w.players[0];
      addBoon(p, 'boon_volt_static_arc', 5, 'common');
      if (withSwarm) {
        addBoon(p, 'boon_swarm_flank_turrets', 5, 'heroic');
        addBoon(p, 'boon_swarm_micro_missile', 5, 'heroic');
      }
      // Primary boss target at point-blank (radius 24 px so all 13 chevrons land cleanly) + adjacent non-boss target within Static Arc range.
      const boss = spawnDummyEnemy(w, p.x, p.y - fxFromInt(36), 50_000_000, {
        bossPartId: 'boss_s1_colossus_core',
        layer: 'ground',
        radiusFx: fxFromInt(24),
      });
      spawnDummyEnemy(w, p.x + fxFromInt(36), p.y - fxFromInt(36), 50_000_000);

      // Warm up 60t, then measure 600t (10 seconds).
      for (let t = 0; t < 60; t++) stepWorld(w, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      const hpStart = boss.hpSub;
      let arcCount = 0;
      let taggedShots = 0;
      for (let t = 0; t < 600; t++) {
        stepWorld(w, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
        for (const ev of getEvents(w.events)) {
          if (ev.type === 'evolution_proc' && ev.kind === 'arc_chain') arcCount += 1;
        }
        for (const s of w.pools.playerShots) {
          if (s.active && s.ageTicks === 1 && (s.hammerFlags & HAMMER_FLAG.STATIC_ARC_VOLLEY) !== 0) {
            taggedShots += 1;
          }
        }
      }
      return { arcCount, bossDmg: hpStart - boss.hpSub, taggedShots };
    };

    const alone = runArcTest(false);
    const withSwarm = runArcTest(true);
    expect(alone.arcCount).toBeGreaterThan(10);
    expect(alone.taggedShots).toBeGreaterThan(0);
    expect(withSwarm.arcCount).toBe(alone.arcCount);
    // Swarm delta over 10s must stay strictly > 0 and <= 950 bps (9.5%) of base weapon boss damage!
    const swarmDeltaBps = divTrunc((withSwarm.bossDmg - alone.bossDmg) * 10_000, alone.bossDmg);
    expect(swarmDeltaBps).toBeGreaterThan(0);
    expect(swarmDeltaBps).toBeLessThanOrEqual(950);
  });

  it('P1-2: Blazing Overdrive requires active medal/graze chain or rolling kill window (not lifetime p.stats.kills >= 3)', () => {
    const countVolleys = (setup: (w: WorldState, p: PlayerState) => void): number => {
      const w = makeHadesWorld({ p1: makeV3Loadout('wpn_spread'), level: 4 });
      const p = w.players[0];
      addBoon(p, 'boon_inferno_blazing_overdrive', 5, 'common');
      setup(w, p);
      let shots = 0;
      for (let t = 0; t < 120; t++) {
        stepWorld(w, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
        if (getEvents(w.events).some((ev) => ev.type === 'player_shot_fired')) shots += 1;
      }
      return shots;
    };

    // High lifetime kills alone with 0 chain & no recent kill -> NO cadence boost (v0.5 Lv 4 Spread cd=5t -> 24 volleys in 120t).
    const lifetimeOnly = countVolleys((_w, p) => {
      p.stats.kills = 50;
    });
    expect(lifetimeOnly).toBe(24);

    // Active medal chain >= 2_500 -> cadence boost active (> 24 volleys in 120t)!
    const withMedalChain = countVolleys((w) => {
      w.economy.medalChainBps = 2_500;
    });
    expect(withMedalChain).toBeGreaterThan(lifetimeOnly);

    // Active graze momentum >= 2_500 -> cadence boost active!
    const withGraze = countVolleys((w) => {
      w.economy.grazeMomentumBps = 2_500;
    });
    expect(withGraze).toBeGreaterThan(lifetimeOnly);

    // Rolling kill window: scoring a real kill grants boost during BLAZING_OVERDRIVE_KILL_WINDOW_TICKS, then expires cleanly!
    const wKill = makeHadesWorld({ p1: makeV3Loadout('wpn_spread'), level: 4 });
    const pKill = wKill.players[0];
    addBoon(pKill, 'boon_inferno_blazing_overdrive', 5, 'common');
    spawnDummyEnemy(wKill, pKill.x, pKill.y - fxFromInt(40), 100);
    // Kill the enemy in first ~10 ticks.
    for (let t = 0; t < 15; t++) stepWorld(wKill, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    expect(pKill.stats.kills).toBeGreaterThanOrEqual(1);
    let activeWindowShots = 0;
    for (let t = 0; t < 120; t++) {
      stepWorld(wKill, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      if (getEvents(wKill.events).some((ev) => ev.type === 'player_shot_fired')) activeWindowShots += 1;
    }
    expect(activeWindowShots).toBeGreaterThan(24);

    // Advance past rolling kill window with no further kills -> returns strictly to baseline cadence!
    for (let t = 0; t < BLAZING_OVERDRIVE_KILL_WINDOW_TICKS; t++) {
      stepWorld(wKill, 0, 0, QUIET_REGISTRY);
    }
    let expiredWindowShots = 0;
    for (let t = 0; t < 120; t++) {
      stepWorld(wKill, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      if (getEvents(wKill.events).some((ev) => ev.type === 'player_shot_fired')) expiredWindowShots += 1;
    }
    expect(expiredWindowShots).toBe(24);
  });

  it('P1-3 & P1-4: Boon rank-up upgrades rarity to max(existing, offered) and RetrofitOfferState.isBossDraft persists across rerolls', () => {
    const w = makeHadesWorld({ p1: makeV3Loadout('wpn_spread') });
    const p = w.players[0];
    addBoon(p, 'boon_volt_supercharge', 1, 'common');
    addBoon(p, 'boon_inferno_cinder_shots', 1, 'heroic');

    // Open a boss draft and verify `isBossDraft === true` is stored and retained across reroll!
    w.retrofitOffer.sharedRerollsRemaining = 2;
    expect(openDraftOffer(w, 'boon', true)).toBe(true);
    expect(w.retrofitOffer.isBossDraft).toBe(true);
    expect(applyRetrofitCommand(w, { atTick: w.tick, pilot: 0, action: 'reroll' }, CONTENT_REGISTRY)).toBe(true);
    expect(w.retrofitOffer.isBossDraft).toBe(true);

    // Inject offered Heroic upgrade for Common boon and Rare upgrade for Heroic boon.
    w.retrofitOffer.draftOptions[0] = [
      { kind: 'boon', id: 'boon_volt_supercharge', rarity: 'heroic', sponsorId: 'volt', weaponId: null, nextRank: 2 },
      { kind: 'boon', id: 'boon_inferno_cinder_shots', rarity: 'rare', sponsorId: 'inferno', weaponId: null, nextRank: 2 },
    ];
    expect(applyRetrofitCommand(w, { atTick: w.tick, pilot: 0, action: 'pick_0' }, CONTENT_REGISTRY)).toBe(true);
    const supercharge = p.boons.find((b) => b.boonId === 'boon_volt_supercharge')!;
    expect(supercharge.rank).toBe(2);
    expect(supercharge.rarity).toBe('heroic'); // Common -> Heroic upgraded!

    // Now test never downgrading Heroic -> Rare on rank-up.
    expect(openDraftOffer(w, 'boon', false)).toBe(true);
    expect(w.retrofitOffer.isBossDraft).toBe(false);
    w.retrofitOffer.draftOptions[0] = [
      { kind: 'boon', id: 'boon_inferno_cinder_shots', rarity: 'rare', sponsorId: 'inferno', weaponId: null, nextRank: 2 },
    ];
    expect(applyRetrofitCommand(w, { atTick: w.tick, pilot: 0, action: 'pick_0' }, CONTENT_REGISTRY)).toBe(true);
    const cinder = p.boons.find((b) => b.boonId === 'boon_inferno_cinder_shots')!;
    expect(cinder.rank).toBe(2);
    expect(cinder.rarity).toBe('heroic'); // Heroic never downgraded to Rare!
  });

  it('P1-6: secondaryDamage on boss parts routes through the Hades per-second boss cap bucket', () => {
    const w = makeHadesWorld({ p1: makeV3Loadout('wpn_spread', 'wpn_beam'), level: 1 });
    const p = w.players[0];
    addBoon(p, 'boon_ballistics_quickdraw_shockwave', 5, 'heroic');
    const boss = spawnDummyEnemy(w, p.x, p.y - fxFromInt(24), 50_000_000, {
      bossPartId: 'boss_s1_colossus_core',
      layer: 'ground',
    });
    // Pre-exhaust the Hades per-second boss bucket for the current tick window.
    p.beamGrazeCooldowns.push({ beamId: PILOT_SENTINEL_ID.HADES_BOSS_WINDOW_START, expiresTick: w.tick + 1 });
    p.beamGrazeCooldowns.push({ beamId: PILOT_SENTINEL_ID.HADES_BOSS_WINDOW_DMG, expiresTick: 999_999_999 });

    const hpBefore = boss.hpSub;
    // Trigger Concussion Shockwave (6th graze) right on top of the boss part!
    p.stats.grazes = 5;
    spawnBulletAt(w, p.x + fxFromInt(10), p.y);
    stepWorld(w, 0, 0, QUIET_REGISTRY);
    stepWorld(w, 0, 0, QUIET_REGISTRY);
    // Bucket is exhausted -> secondaryDamage (swap_shockwave) deals 0 damage to boss part!
    expect(boss.hpSub).toBe(hpBefore);
  });

  it('P1-7: Tempest Capacitor refill is NEVER lost during long i-frames (credits 0 during i-frames, exact +25% once i-frames end)', () => {
    const w = makeHadesWorld({ p1: makeV3Loadout('wpn_spread') });
    const p = w.players[0];
    addBoon(p, 'duo_tempest_capacitor', 1, 'duo');
    p.shieldCharges = 0;
    p.capacitorGauge = 0;
    p.pendingTempestRefill = true;
    p.capacitorLockoutTicks = 10;
    // Long i-frames (30t) outlasting lockout (10t) — e.g. Smart Bomb fired right before lockout ends!
    p.iFrames = 30;
    w.timeline.isBossSegment = true; // disable trickle so exact credit is isolated

    // Step 25 ticks: lockout reached 0 at tick 10, but iFrames still > 0 -> 0 Capacitor & refill MUST remain pending!
    for (let t = 0; t < 25; t++) stepWorld(w, 0, 0, QUIET_REGISTRY);
    expect(p.capacitorLockoutTicks).toBe(0);
    expect(p.iFrames).toBe(5);
    expect(p.capacitorGauge).toBe(0);
    expect(p.pendingTempestRefill).toBe(true);

    // Step remaining 5 ticks until iFrames hits 0 -> exact +25% (150_000) credited and pendingTempestRefill cleared!
    for (let t = 0; t < 5; t++) stepWorld(w, 0, 0, QUIET_REGISTRY);
    expect(p.iFrames).toBe(0);
    expect(p.pendingTempestRefill).toBe(false);
    expect(p.capacitorGauge).toBe(150_000);
  });

  it('P1-8: non-boss-damaging Swarm Echo rebound seekers NEVER lock onto boss parts', () => {
    const w = makeHadesWorld({ p1: makeV3Loadout('wpn_seeker'), level: 4 });
    const p = w.players[0];
    p.hammers.push({ weaponId: 'wpn_seeker', hammerId: 'ham2_seeker_swarm_echo' });
    // Spawn a boss part AND a frail non-boss foe right in front of the pilot.
    const bossPart = spawnDummyEnemy(w, p.x, p.y - fxFromInt(120), 50_000_000, {
      bossPartId: 'boss_s1_colossus_turret_fl',
      layer: 'ground',
    });
    spawnDummyEnemy(w, p.x, p.y - fxFromInt(40), 100);

    // Fire until the non-boss foe dies and spawns a Swarm Echo rebound seeker (`isShrapnel === true`).
    // With the 8t launch coast the bloomed wing-pod missiles pass the 40 px prey, orbit back and kill it at ~t33.
    let sawRebound = false;
    let reboundTick = -1;
    for (let t = 0; t < 60; t++) {
      stepWorld(w, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      for (const s of w.pools.playerShots) {
        if (s.active && s.isShrapnel && s.turnRateAng > 0) {
          sawRebound = true;
          if (reboundTick < 0) reboundTick = t;
          expect(s.homingTargetUid).not.toBe(bossPart.uid);
          expect(s.homingTargetUid).toBe(-1);
        }
      }
    }
    expect(sawRebound).toBe(true);
    expect(reboundTick, 'rebound spawns well inside the 60t window').toBeLessThan(45);
  });

  it('P1-9: Swarm Flank Turrets uses dedicated sentinel cooldown independent of legacy p.droneCooldownTicks', () => {
    const w = makeHadesWorld({ p1: makeV3Loadout('wpn_spread') });
    const p = w.players[0];
    addBoon(p, 'boon_swarm_flank_turrets', 1, 'common');
    p.droneCooldownTicks = 50; // Simulate legacy wingman on long cooldown
    spawnDummyEnemy(w, p.x, p.y - fxFromInt(80), 100_000);

    stepWorld(w, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    // Swarm Flank Turrets fired despite p.droneCooldownTicks > 0, and did NOT overwrite p.droneCooldownTicks!
    expect(getEvents(w.events).some((ev) => ev.type === 'wingman_fired' && ev.kind === 'flank_turrets')).toBe(true);
    expect(p.droneCooldownTicks).toBe(49); // Only decremented by 1 in stepInputAndTimers
    const flankSentinel = p.beamGrazeCooldowns.find((c) => c.beamId === PILOT_SENTINEL_ID.SWARM_FLANK_CD);
    expect(flankSentinel?.expiresTick ?? 0).toBeGreaterThan(w.tick);
  });

  it('P1-10: Heroic scaling clamps in getBoonEffectiveValue (Medal Tractor <= 76 px, Graze Radar <= 12 px, Swarm Overclock R5 Heroic = 1.50x hard cap)', () => {
    expect(getBoonEffectiveValue('boon_aegis_medal_tractor', 5, 'heroic')).toBeLessThanOrEqual(76 * 256);
    expect(getBoonEffectiveValue('boon_aegis_medal_tractor', 5, 'heroic')).toBe(76 * 256);
    expect(getBoonEffectiveValue('boon_volt_graze_radar', 5, 'heroic')).toBeLessThanOrEqual(12 * 256);
    expect(getBoonEffectiveValue('boon_volt_graze_radar', 5, 'heroic')).toBe(12 * 256);
    expect(getBoonEffectiveValue('boon_swarm_focus_overclock', 5, 'heroic')).toBeLessThanOrEqual(15_000);
    expect(getBoonEffectiveValue('boon_swarm_focus_overclock', 5, 'heroic')).toBe(15_000); // 1.50x: R5 ladder 13_000 + Heroic 2_000
    expect(getBoonEffectiveValue('boon_swarm_focus_overclock', 1, 'common')).toBe(12_000); // R1 Common 1.20x
    expect(getBoonEffectiveValue('boon_swarm_focus_overclock', 1, 'rare')).toBe(13_000); // R1 Rare 1.30x
    expect(getBoonEffectiveValue('boon_swarm_focus_overclock', 1, 'heroic')).toBe(14_000); // R1 Heroic 1.40x
    expect(getBoonEffectiveValue('boon_swarm_focus_overclock', 3, 'rare')).toBe(13_500); // R3 Rare 1.35x
    expect(getBoonEffectiveValue('boon_swarm_focus_overclock', 5, 'common')).toBe(13_000);
    expect(getBoonEffectiveValue('boon_swarm_focus_overclock', 5, 'rare')).toBe(14_000);
  });

  it('P1-11: Boss timeout in Hades mode advances cleanly to S2 without awarding the defeated-boss Hammer #1', () => {
    const w = makeHadesWorld({ p1: makeV3Loadout('wpn_spread') });
    w.boss.active = false;
    w.boss.defeated = false;
    w.boss.timedOut = true;
    w.timeline.sectorClearInvuln = true;
    w.timeline.sectorClearGraceTicks = 1;

    stepWorld(w, 0, 0, QUIET_REGISTRY, { maxSectorIndex: 5 });
    expect(w.timeline.sectorIndex).toBe(1);
    expect(w.phase).toBe('Playing');
    expect(w.retrofitOffer.active).toBe(false);
    expect(w.retrofitOffer.pendingQueue).toEqual([]);
  });

  it('P1-12: Legacy V2 worlds NEVER switch draft modes mid-run when a retrofit_crate falls off-screen or queueDraft is called', () => {
    const legacyLoadout = resolvePlayerLoadout(
      {
        airframeId: 'chassis_balanced',
        primaryWeaponId: 'wpn_spread',
        primaryEvolutionId: null,
        secondaryWeaponId: null,
        secondaryEvolutionId: null,
        modules: { shield_core: null, wingman: null, ordnance: null, avionics: null },
      },
      CONTENT_REGISTRY,
    );
    const wLegacy = createWorldState({
      contentHash: CONTENT_HASH,
      runSeed: 777,
      mode: 'solo',
      sectorId: 'sec_1_emerald_foothills',
      sectorIndex: 0,
      loadouts: [legacyLoadout, null],
      startWeaponLevel: 1,
      initialAutofire: [false, false],
      initialRerolls: 0,
      rules: { ...DEFAULT_RUN_RULES, maxWeaponLevel: 4 },
    });
    expect(isHadesBuildcraftWorld(wLegacy)).toBe(false);
    queueDraft(wLegacy, 'boon');
    expect(wLegacy.retrofitOffer.pendingQueue).toEqual([]);

    // Drop a retrofit_crate below the bottom edge so it misses off-screen.
    spawnPickup(wLegacy, 'retrofit_crate', fxFromInt(135), fxFromInt(400), 0);
    stepWorld(wLegacy, 0, 0, QUIET_REGISTRY);
    expect(wLegacy.retrofitOffer.pendingQueue).toEqual([]);
    expect(isHadesBuildcraftWorld(wLegacy)).toBe(false);
  });

  it('P1-13: Picking up a retrofit_crate while pendingQueue is non-empty pushes boon into queue instead of eating a queued draft', () => {
    const w = makeHadesWorld({ p1: makeV3Loadout('wpn_spread') });
    const p = w.players[0];
    w.retrofitOffer.pendingQueue = ['hammer_1'];
    spawnPickup(w, 'retrofit_crate', p.x, p.y, 0);
    stepWorld(w, 0, 0, QUIET_REGISTRY);

    // Opens queued hammer_1 first, and preserves the crate's 'boon' in pendingQueue (draftTotal === 2)!
    expect(w.phase).toBe('RetrofitOffer');
    expect(w.retrofitOffer.draftKind).toBe('hammer_1');
    expect(w.retrofitOffer.draftTotal).toBe(2);
    expect(w.retrofitOffer.pendingQueue).toEqual(['boon']);

    // Pick hammer_1 -> automatically opens the crate's 'boon' next!
    expect(applyRetrofitCommand(w, { atTick: w.tick, pilot: 0, action: 'pick_0' }, CONTENT_REGISTRY)).toBe(true);
    expect(w.phase).toBe('RetrofitOffer');
    expect(w.retrofitOffer.draftKind).toBe('boon');
    expect(applyRetrofitCommand(w, { atTick: w.tick, pilot: 0, action: 'pick_0' }, CONTENT_REGISTRY)).toBe(true);
    expect(w.phase).toBe('Playing');
    expect(p.hammers).toHaveLength(1);
    expect(p.boons).toHaveLength(1);
  });

  it('P1-14: Collecting a retrofit_crate during victory grace does NOT open a draft mid-victory-dance and opens cleanly after flyoff', () => {
    const w = makeHadesWorld({ p1: makeV3Loadout('wpn_spread') });
    const p = w.players[0];
    w.boss.active = true;
    w.boss.defeated = true;
    w.boss.timedOut = false;
    w.timeline.sectorClearInvuln = true;
    w.timeline.sectorClearGraceTicks = 10;
    spawnPickup(w, 'retrofit_crate', p.x, p.y, 0);

    // Step 1 tick during victory grace: crate is collected, NO modal opens mid-victory-dance, 'boon' queued!
    stepWorld(w, 0, 0, QUIET_REGISTRY, { maxSectorIndex: 5 });
    expect(w.phase).toBe('Playing');
    expect(w.retrofitOffer.active).toBe(false);
    expect(w.retrofitOffer.pendingQueue).toEqual(['boon']);

    // Finish remaining 9 grace ticks -> advances to S2 and opens Hammer #1 first, with crate 'boon' still queued right behind it!
    for (let t = 0; t < 9; t++) stepWorld(w, 0, 0, QUIET_REGISTRY, { maxSectorIndex: 5 });
    expect(w.timeline.sectorIndex).toBe(1);
    expect(w.phase).toBe('RetrofitOffer');
    expect(w.retrofitOffer.draftKind).toBe('hammer_1');
    expect(w.retrofitOffer.isBossDraft).toBe(true);
    expect(w.retrofitOffer.pendingQueue).toEqual(['boon']);
  });

  it('P1-15: DownedBeacon co-op pilot still participates in Hades Boon drafts (while Eliminated/SittingOut stay auto-confirmed)', () => {
    const w = makeHadesWorld({ mode: 'coop' });
    w.players[1].status = 'DownedBeacon';
    expect(openRetrofitOffer(w, CONTENT_REGISTRY)).toBe(true);
    expect(w.retrofitOffer.confirmed[0]).toBe(false);
    expect(w.retrofitOffer.confirmed[1]).toBe(false);
    expect(w.retrofitOffer.draftOptions[1]).toHaveLength(3);
    expect(applyRetrofitCommand(w, { atTick: w.tick, pilot: 1, action: 'pick_0' }, CONTENT_REGISTRY)).toBe(true);
    expect(w.players[1].boons).toHaveLength(1);
    expect(applyRetrofitCommand(w, { atTick: w.tick, pilot: 0, action: 'pick_0' }, CONTENT_REGISTRY)).toBe(true);
    expect(w.phase).toBe('Playing');

    // Eliminated pilot IS auto-confirmed.
    w.players[1].status = 'Eliminated';
    expect(openRetrofitOffer(w, CONTENT_REGISTRY)).toBe(true);
    expect(w.retrofitOffer.confirmed[1]).toBe(true);
    expect(w.retrofitOffer.draftOptions[1]).toEqual([]);
  });

  it('P1-17: Pom Overcharge pays exact +25 Salvage on 3rd surplus P at Lv 6 MAX with zero double-pay against +12 POWER_SURPLUS_SALVAGE', () => {
    const w = makeHadesWorld({ p1: makeV3Loadout('wpn_spread'), level: 6 });
    const p = w.players[0];
    addBoon(p, 'boon_volt_supercharge', 1, 'common');
    w.economy.currentSectorSalvage = 0;

    // 1st surplus P -> +12 Salvage
    spawnPickup(w, 'power', p.x, p.y, 0);
    stepWorld(w, 0, 0, QUIET_REGISTRY);
    expect(w.economy.currentSectorSalvage).toBe(12);
    expect(p.boons[0]!.rank).toBe(1);

    // 2nd surplus P -> +12 Salvage (24 total)
    spawnPickup(w, 'power', p.x, p.y, 0);
    stepWorld(w, 0, 0, QUIET_REGISTRY);
    expect(w.economy.currentSectorSalvage).toBe(24);
    expect(p.boons[0]!.rank).toBe(1);

    // 3rd surplus P -> Pom Overcharge: exact +25 Salvage (49 total, NOT 61!) + Rank 1->2!
    spawnPickup(w, 'power', p.x, p.y, 0);
    stepWorld(w, 0, 0, QUIET_REGISTRY);
    expect(w.economy.currentSectorSalvage).toBe(24 + POM_OVERCHARGE_SALVAGE);
    expect(w.economy.currentSectorSalvage).toBe(49);
    expect(p.boons[0]!.rank).toBe(2);
    expect(getEvents(w.events).some((ev) => ev.type === 'pom_overcharge')).toBe(true);
  });

  it('P1-20: ReplayRecorder clamps mirrorRanks to [0, MIRROR_NODES[id].maxRank]', () => {
    const lo = resolvePilotLoadoutV3(makeV3Loadout('wpn_spread'), createDefaultMirrorRanks(), CONTENT_REGISTRY);
    const oversized = {
      ...createDefaultMirrorRanks(),
      mirror_graze_collector: 99,
      mirror_rerolls: 42,
      mirror_reserve_hull: -5,
      mirror_shield_cap: 3.7,
    } as Record<MirrorNodeId, number>;
    const rec = new ReplayRecorder({
      simSchemaVersion: SIM_SCHEMA_VERSION,
      contentHash: CONTENT_HASH,
      runSeed: 1,
      mode: 'solo',
      sectorStart: 'sec_1_emerald_foothills',
      finalSectorIndex: 0,
      startSegmentIndex: 0,
      practicePhase: 1,
      startWeaponLevel: 1,
      initialAutofire: [false, false],
      initialRerolls: 0,
      rules: DEFAULT_RUN_RULES,
      mirrorRanks: oversized,
      loadouts: [lo, null],
    });
    const replay = rec.finalize(0);
    expect(replay.mirrorRanks.mirror_graze_collector).toBe(MIRROR_NODES.mirror_graze_collector.maxRank);
    expect(replay.mirrorRanks.mirror_rerolls).toBe(MIRROR_NODES.mirror_rerolls.maxRank);
    expect(replay.mirrorRanks.mirror_reserve_hull).toBe(0);
    expect(replay.mirrorRanks.mirror_shield_cap).toBe(MIRROR_NODES.mirror_shield_cap.maxRank);
  });

  it('Audio P1: stepTimeline emits sector_start strictly once per eligible sector start (campaign & drop-in seg 0 tick 1, never boss practice)', () => {
    // 1. Campaign seg 0 tick 1 emits sector_start once, never on tick 2+.
    const wCamp = makeHadesWorld({ p1: makeV3Loadout('wpn_spread') });
    stepWorld(wCamp, 0, 0, QUIET_REGISTRY);
    expect(getEvents(wCamp.events).filter((e) => e.type === 'sector_start')).toHaveLength(1);
    stepWorld(wCamp, 0, 0, QUIET_REGISTRY);
    expect(getEvents(wCamp.events).filter((e) => e.type === 'sector_start')).toHaveLength(0);

    // 2. Drop-In seg 0 tick 1 (after tick-0 draft closes) emits sector_start once.
    const wDrop = makeHadesWorld({
      p1: makeV3Loadout('wpn_spread'),
      rules: { kind: 'drop_in', initialDraftQueue: ['boon'] },
    });
    expect(wDrop.phase).toBe('RetrofitOffer');
    expect(applyRetrofitCommand(wDrop, { atTick: wDrop.tick, pilot: 0, action: 'pick_0' }, CONTENT_REGISTRY)).toBe(true);
    expect(wDrop.phase).toBe('Playing');
    stepWorld(wDrop, 0, 0, QUIET_REGISTRY);
    expect(getEvents(wDrop.events).filter((e) => e.type === 'sector_start')).toHaveLength(1);
    stepWorld(wDrop, 0, 0, QUIET_REGISTRY);
    expect(getEvents(wDrop.events).filter((e) => e.type === 'sector_start')).toHaveLength(0);

    // 3. Boss Practice NEVER emits sector_start!
    const wPrac = makeHadesWorld({
      p1: makeV3Loadout('wpn_spread'),
      rules: { kind: 'boss_practice', rewardsEnabled: false },
    });
    for (let t = 0; t < 10; t++) {
      stepWorld(wPrac, 0, 0, QUIET_REGISTRY);
      expect(getEvents(wPrac.events).some((e) => e.type === 'sector_start')).toBe(false);
    }
  });

  it('Softened power-up balloons (60 HP / 180 HP 0% armor) hold hover_then_leave for 420t while normal enemies exit at 240t', () => {
    const redBlimp = CONTENT_REGISTRY.enemies.enemy_red_blimp;
    expect(redBlimp.maxHpSub).toBe(6_000);
    expect(redBlimp.moveSpeedFx).toBe(192);

    const zeppelin = CONTENT_REGISTRY.enemies.enemy_retrofit_zeppelin;
    expect(zeppelin.maxHpSub).toBe(18_000);
    expect(zeppelin.armorBps).toBe(0);
    expect(zeppelin.moveSpeedFx).toBe(160);

    const w = makeHadesWorld({ p1: makeV3Loadout('wpn_spread') });
    const spawnHover = (enemyId: 'enemy_red_blimp' | 'enemy_retrofit_zeppelin' | 'enemy_heavy_gunship', xPx: number): EnemySlot => {
      const def = CONTENT_REGISTRY.enemies[enemyId];
      const idx = allocEnemy(w);
      const e = w.pools.enemies[idx]!;
      e.enemyId = enemyId;
      e.layer = def.layer;
      e.x = fxFromInt(xPx);
      e.y = fxFromInt(-10);
      e.spawnX = e.x;
      e.spawnY = e.y;
      e.vx = 0;
      e.vy = def.moveSpeedFx;
      e.hpSub = def.maxHpSub;
      e.maxHpSub = def.maxHpSub;
      e.armorBps = def.armorBps;
      e.radiusFx = def.hitboxRadiusFx;
      e.path = 'hover_then_leave';
      e.ageTicks = 0;
      e.attackTimers.length = 0; // suppress attacks to isolate hover timing
      return e;
    };

    const blimp = spawnHover('enemy_red_blimp', 60);
    const zepp = spawnHover('enemy_retrofit_zeppelin', 135);
    const normal = spawnHover('enemy_heavy_gunship', 210);

    // At tick 260 (> 240t HOVER_TICKS): normal enemy has begun climbing off-screen (vy < 0),
    // while both supply balloons remain hovered at y = 80 px (20_480 fx)!
    for (let t = 0; t < 260; t++) stepWorld(w, 0, 0, QUIET_REGISTRY);
    expect(normal.vy).toBeLessThan(0);
    expect(blimp.active).toBe(true);
    expect(blimp.y).toBe(20_480);
    expect(blimp.vy).toBe(0);
    expect(zepp.active).toBe(true);
    expect(zepp.y).toBe(20_480);
    expect(zepp.vy).toBe(0);

    // At tick 419 (< 420t SUPPLY_HOVER_TICKS): still hovered!
    for (let t = 260; t < 419; t++) stepWorld(w, 0, 0, QUIET_REGISTRY);
    expect(blimp.vy).toBe(0);
    expect(zepp.vy).toBe(0);

    // By tick 425 (>= 420t SUPPLY_HOVER_TICKS): both supply balloons begin climbing off the top!
    for (let t = 419; t < 425; t++) stepWorld(w, 0, 0, QUIET_REGISTRY);
    expect(blimp.vy).toBeLessThan(0);
    expect(zepp.vy).toBeLessThan(0);
  });

  it('mirror_graze_collector (+4 px graze, +15% cap except Phantom) & Phantom innate +6 px graze sensor work live', () => {
    // Base MK-I graze radius is 16 px (4_096 fx); bullet radius 2 px (512 fx) -> max touch = 18 px.
    // Bullet at dx = 20 px misses base MK-I, hits MK-I + mirror_graze_collector (+4 px -> 22 px touch).
    const testGrazeAt = (
      airframeId: AirframeId,
      mirrorRanks: Partial<Record<MirrorNodeId, number>>,
      dxPx: number,
      mirrorDisabled = false,
    ): { grazed: boolean; capBonusBps: number } => {
      const w = makeHadesWorld({
        p1: makeV3Loadout('wpn_spread', null, airframeId),
        mirrorRanks,
        rules: { mirrorDisabled },
      });
      const p = w.players[0];
      spawnBulletAt(w, p.x + fxFromInt(dxPx), p.y, { radiusFx: 512 });
      stepWorld(w, 0, 0, QUIET_REGISTRY);
      return { grazed: p.stats.grazes > 0, capBonusBps: p.loadout.capacitorRateBonusBps };
    };

    expect(testGrazeAt('chassis_balanced', {}, 20)).toEqual({ grazed: false, capBonusBps: 0 });
    expect(testGrazeAt('chassis_balanced', { mirror_graze_collector: 1 }, 20)).toEqual({
      grazed: true,
      capBonusBps: 1_500,
    });
    // Purist (mirrorDisabled) suppresses mirror_graze_collector completely.
    expect(testGrazeAt('chassis_balanced', { mirror_graze_collector: 1 }, 20, true)).toEqual({
      grazed: false,
      capBonusBps: 0,
    });
    // Valkyrie (+15% innate) + mirror_graze_collector (+15%) = +30% (<= 50% cap).
    expect(testGrazeAt('chassis_interceptor', { mirror_graze_collector: 1 }, 20)).toEqual({
      grazed: true,
      capBonusBps: 3_000,
    });
    // Phantom innate +6 px graze sensor reaches dx = 23 px (16 + 6 + 2 = 24 px), hard-locking capBonus <= 0!
    expect(testGrazeAt('chassis_phantom', {}, 23)).toEqual({ grazed: true, capBonusBps: 0 });
    expect(testGrazeAt('chassis_phantom', {}, 26)).toEqual({ grazed: false, capBonusBps: 0 });
    // Phantom + mirror_graze_collector (+6 + +4 = +10 px -> 28 px touch) reaches dx = 26 px while still locking capBonus <= 0!
    expect(testGrazeAt('chassis_phantom', { mirror_graze_collector: 1 }, 26)).toEqual({
      grazed: true,
      capBonusBps: 0,
    });
  });

  it('Concussion Shockwave (boon_ballistics_quickdraw_shockwave) triggers on Smart Bomb AND every 6th graze (sharing 6 s ICD)', () => {
    expect(BOONS.boon_ballistics_quickdraw_shockwave.name).toBe('Concussion Shockwave');
    expect(BOONS.boon_ballistics_quickdraw_shockwave.tags).toEqual(['ballistics', 'bomb', 'graze']);

    // 1. Trigger on Smart Bomb detonation (emits swap_shockwave hazard & sets 360t shared ICD).
    const wBomb = makeHadesWorld({ p1: makeV3Loadout('wpn_spread') });
    addBoon(wBomb.players[0], 'boon_ballistics_quickdraw_shockwave', 1, 'common');
    stepWorld(wBomb, INPUT_BIT.BOMB, 0, QUIET_REGISTRY);
    stepWorld(wBomb, 0, 0, QUIET_REGISTRY); // release detonates Smart Bomb!
    expect(wBomb.pools.hazards.some((h) => h.active && h.kind === 'swap_shockwave')).toBe(true);
    expect(wBomb.players[0].swapRetrofitCooldownTicks).toBe(SWAP_RETROFIT_ICD_TICKS);

    // 2. Trigger on every 6th graze (emits swap_shockwave hazard, clears nearby non-beam bullets, sets 360t shared ICD).
    const wGraze = makeHadesWorld({ p1: makeV3Loadout('wpn_spread') });
    const pg = wGraze.players[0];
    addBoon(pg, 'boon_ballistics_quickdraw_shockwave', 1, 'common');
    pg.stats.grazes = 5;
    spawnBulletAt(wGraze, pg.x + fxFromInt(10), pg.y);
    const nearbyBullet = spawnBulletAt(wGraze, pg.x + fxFromInt(40), pg.y);
    stepWorld(wGraze, 0, 0, QUIET_REGISTRY);
    expect(pg.stats.grazes).toBe(6);
    expect(wGraze.pools.hazards.some((h) => h.active && h.kind === 'swap_shockwave')).toBe(true);
    expect(nearbyBullet.active).toBe(false);
    expect(pg.swapRetrofitCooldownTicks).toBe(SWAP_RETROFIT_ICD_TICKS);
  });
});
