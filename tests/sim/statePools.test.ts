/**
 * Step A2c → v0.7: sim state pools, zero-alloc event ring, schema-driven `WorldState` v6
 * (`SIM_SCHEMA_VERSION = 6`, flat `PlayerShotSlot` primitive fields, 16-slot beam graze ring,
 * `BossRuntimeState.bombDamageCapSub`, `refitOffer`) and the `ReplayFileV4` recorder, JSON + FSHK
 * codecs and verifier.
 */
import { describe, expect, it } from 'vitest';
import { DOCTRINE_KITS } from '@content/doctrineKits';
import { CONTENT_REGISTRY } from '@content/registry';
import { SYSTEM_MODULES } from '@content/systemModules';
import type { CampaignSectorId, WeaponId } from '@content/types';
import {
  FUSE_MODE,
  FUSE_PAYLOAD,
  MAX_SHOT_HIT_UIDS,
  SHOT_BEHAVIOR,
  type DraftCommand,
  type LaunchRunSpecV4,
  type PracticeBuildSnapshot,
} from '@content/v07SimTypes';
import {
  BEAM_GRAZE_RING_SLOTS,
  BOSS_RESERVED_SLOTS,
  MAX_ENEMIES,
  MAX_ENEMY_BULLETS,
  MAX_EVENTS_PER_TICK,
  MAX_HAZARDS,
  MAX_PICKUPS,
  MAX_PLAYER_SHOTS,
  PLAYER_PICKUP_R_FX,
  REPLAY_FORMAT_VERSION,
  SIM_SCHEMA_VERSION,
  SYS_FLAG,
} from '@sim/constants';
import { nextU32 } from '@sim/math/rng';
import {
  MAX_REPLAY_TICKS,
  ReplayRecorder,
  buildWorldFromLaunchSpec,
  decodeReplayBinary,
  decodeReplayJson,
  encodeReplayBinary,
  encodeReplayJson,
  verifyReplay,
  type ReplayDraftFn,
  type ReplayFileV4,
  type ReplayRecorderHeader,
  type ReplayStepFn,
} from '@sim/replay';
import {
  ENEMY_BULLET_DEFAULTS,
  ENEMY_DEFAULTS,
  HAZARD_DEFAULTS,
  nextLiveBullet,
  PICKUP_DEFAULTS,
  PLAYER_SHOT_DEFAULTS,
  allocBossEnemy,
  allocEnemy,
  allocEnemyBullet,
  allocHazard,
  allocPickup,
  allocPlayerShot,
  createPools,
  freeSlot,
} from '@sim/state/pools';
import { clearEvents, createEventRing, getEvents, pushEvent } from '@sim/state/events';
import {
  INPUT_BIT,
  cloneWorldState,
  computeStateHash,
  createWorldState,
  deserializeWorldState,
  restoreWorldState,
  serializeWorldState,
  validateResumedWorld,
  type WorldState,
} from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { spawnBoss } from '@sim/systems/boss';
import { isPilotFocused, stepPlayerMovement } from '@sim/systems/movement';
import { applyDraftCommandToWorld, openSectorRefitOffer } from '@sim/systems/progression';
import { pushHitUidRing } from '@sim/systems/weapons/index';

const CONTENT_HASH = 0xdead_beef;
const WEAPONS: readonly [WeaponId, WeaponId] = ['wpn_spread', 'wpn_flame'];

function makeWorld(): WorldState {
  return createWorldState({
    contentHash: CONTENT_HASH,
    runSeed: 12_345,
    mode: 'coop',
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    registry: CONTENT_REGISTRY,
    weapons: WEAPONS,
    startWeaponLevel: 2,
    initialAutofire: [true, false],
  });
}

/** Writes garbage into every own field so a partial reset would be caught. */
function poison(slot: object): void {
  const rec = slot as Record<string, unknown>;
  for (const key of Object.keys(rec)) {
    const v = rec[key];
    if (Array.isArray(v)) v.push(1, 2, 3);
    else if (typeof v === 'boolean') rec[key] = !v;
    else if (typeof v === 'number') rec[key] = -77;
    else rec[key] = 'zzz';
  }
}

describe('sim pools', () => {
  it('nextLiveBullet visits exactly the live slots in index order, including changes made mid-scan', () => {
    const { enemyBullets: pool } = createPools();
    const scan = (): number[] => {
      const seen: number[] = [];
      for (let i = nextLiveBullet(pool, 0); i < pool.length; i = nextLiveBullet(pool, i + 1)) seen.push(i);
      return seen;
    };
    const plain = (): number[] => pool.flatMap((b, i) => (b.active ? [i] : []));
    expect(scan()).toEqual([]);
    for (const i of [0, 1, 31, 32, 63, 64, 1000, MAX_ENEMY_BULLETS - 1]) pool[i]!.active = true;
    expect(scan()).toEqual(plain());
    pool[31]!.active = false;
    pool[31]!.active = false; // A repeated write must not flip the bit back.
    pool[1000]!.active = false;
    expect(scan()).toEqual([0, 1, 32, 63, 64, MAX_ENEMY_BULLETS - 1]);

    const midScan: number[] = [];
    for (let i = nextLiveBullet(pool, 0); i < pool.length; i = nextLiveBullet(pool, i + 1)) {
      midScan.push(i);
      if (i === 1) {
        pool[32]!.active = false;
        pool[40]!.active = true;
        pool[0]!.active = false;
      }
    }
    expect(midScan).toEqual([0, 1, 40, 63, 64, MAX_ENEMY_BULLETS - 1]);
    expect(nextLiveBullet([...pool], 2)).toBe(40);
  });

  it('nextLiveBullet finds nothing from a start at or past the end', () => {
    const { enemyBullets: indexed } = createPools();
    indexed[0]!.active = true;
    for (const pool of [indexed, [...indexed]]) {
      expect(nextLiveBullet(pool, 0)).toBe(0);
      for (const from of [pool.length, pool.length + 1, 2 ** 32]) expect(nextLiveBullet(pool, from), String(from)).toBe(pool.length);
    }
  });

  it('a full pool recycles the oldest standard bullet, never a boss, beam or ordnance round', () => {
    const world = makeWorld();
    const pool = world.pools.enemyBullets;
    for (let i = 0; i < MAX_ENEMY_BULLETS; i++) allocEnemyBullet(world);
    pool[900]!.uid = -4;
    pool[901]!.uid = -3;
    pool[70]!.uid = -2;
    pool[1_500]!.uid = -1;
    pool[900]!.isBoss = true;
    pool[901]!.isBeam = true;
    pool[70]!.ordnanceKind = 'mine';
    expect(allocEnemyBullet(world)).toBe(1_500);
    expect(allocEnemyBullet(world)).toBe(0);
    for (const b of pool) b.isBoss = true;
    const before = computeStateHash(world);
    expect(allocEnemyBullet(world)).toBe(-1);
    expect(computeStateHash(world)).toBe(before);
  });

  it('counts bullet occupancy through direct cuts, repeated frees, clone and restore without scanning idle slots', () => {
    const world = makeWorld();
    allocEnemyBullet(world);
    allocEnemyBullet(world);
    const pool = world.pools.enemyBullets;
    pool[0]!.active = false;
    freeSlot(pool, 0);
    const snapshot = cloneWorldState(world);
    allocEnemyBullet(world);
    allocEnemyBullet(world);
    expect(world.bulletHighWater).toBe(3);
    restoreWorldState(world, snapshot);
    for (const w of [world, snapshot, deserializeWorldState(serializeWorldState(snapshot))]) {
      allocEnemyBullet(w);
      expect(w.bulletHighWater).toBe(2);
      allocEnemyBullet(w);
      expect(w.bulletHighWater).toBe(3);
    }
    // An allocation at the free cursor must never read a distant, unrelated slot.
    Object.defineProperty(pool, MAX_ENEMY_BULLETS - 1, { get() { throw new Error('scanned pool'); } });
    allocEnemyBullet(world);
    expect(world.bulletHighWater).toBe(4);
  });

  it('pre-allocates fixed capacity and fully resets every field on reuse', () => {
    const world = makeWorld();
    const { pools } = world;
    expect(pools.enemyBullets).toHaveLength(MAX_ENEMY_BULLETS);
    expect(pools.playerShots).toHaveLength(MAX_PLAYER_SHOTS);
    expect(pools.enemies).toHaveLength(MAX_ENEMIES);
    expect(pools.pickups).toHaveLength(MAX_PICKUPS);
    expect(pools.hazards).toHaveLength(MAX_HAZARDS);

    const cases = [
      { pool: pools.playerShots, offset: 0, defaults: PLAYER_SHOT_DEFAULTS, alloc: () => allocPlayerShot(world) },
      { pool: pools.enemies, offset: BOSS_RESERVED_SLOTS, defaults: ENEMY_DEFAULTS, alloc: () => allocEnemy(world) },
      { pool: pools.enemies, offset: 0, defaults: ENEMY_DEFAULTS, alloc: () => allocBossEnemy(world) },
      { pool: pools.pickups, offset: 0, defaults: PICKUP_DEFAULTS, alloc: () => allocPickup(world) },
      { pool: pools.hazards, offset: 0, defaults: HAZARD_DEFAULTS, alloc: () => allocHazard(world) },
    ];
    for (const c of cases) {
      const uidBefore = world.nextUid;
      const first = c.alloc();
      expect(first).toBeGreaterThanOrEqual(c.offset);
      expect(world.nextUid).toBe(uidBefore + 1);
      const slot = c.pool[first]!;
      const expected = { ...c.defaults, uid: uidBefore };
      expect(slot).toEqual(expected);
      poison(slot);
      expect(slot).not.toEqual(expected);
      freeSlot(c.pool, first);
      expect(c.pool[first]!.active).toBe(false);
      const second = c.alloc();
      expect(second).toBe(first);
      expect(c.pool[second]).toEqual({ ...c.defaults, uid: uidBefore + 1 });
    }

    // Enemy bullets use the persisted circular `bulletAllocCursor`: freeing slot 0 advances to slot 1,
    // and wrapping back around to slot 0 fully resets every poisoned field while tracking `bulletHighWater`.
    const bulletUid0 = world.nextUid;
    const b0 = allocEnemyBullet(world);
    expect(b0).toBe(0);
    expect(world.bulletAllocCursor).toBe(1);
    expect(world.bulletHighWater).toBe(1);
    expect(pools.enemyBullets[0]).toEqual({ ...ENEMY_BULLET_DEFAULTS, uid: bulletUid0 });
    poison(pools.enemyBullets[0]!);
    freeSlot(pools.enemyBullets, 0);
    expect(pools.enemyBullets[0]!.active).toBe(false);

    const b1 = allocEnemyBullet(world);
    expect(b1).toBe(1);
    expect(world.bulletAllocCursor).toBe(2);
    expect(world.bulletHighWater).toBe(1);
    freeSlot(pools.enemyBullets, 1);

    // Advance cursor to the last slot and wrap back to slot 0 to verify poisoned reuse reset.
    world.bulletAllocCursor = MAX_ENEMY_BULLETS - 1;
    const bLast = allocEnemyBullet(world);
    expect(bLast).toBe(MAX_ENEMY_BULLETS - 1);
    expect(world.bulletAllocCursor).toBe(0);
    const wrappedUid = world.nextUid;
    const bWrap = allocEnemyBullet(world);
    expect(bWrap).toBe(0);
    expect(world.bulletAllocCursor).toBe(1);
    expect(world.bulletHighWater).toBe(2);
    expect(pools.enemyBullets[0]).toEqual({ ...ENEMY_BULLET_DEFAULTS, uid: wrappedUid });
  });

  it('reserves enemy slots 0..31 exclusively for boss parts', () => {
    const world = makeWorld();
    for (let i = 0; i < MAX_ENEMIES - BOSS_RESERVED_SLOTS; i++) expect(allocEnemy(world)).toBe(BOSS_RESERVED_SLOTS + i);
    expect(allocEnemy(world)).toBe(-1);
    for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) expect(allocBossEnemy(world)).toBe(i);
    expect(allocBossEnemy(world)).toBe(-1);
    freeSlot(world.pools.enemies, 5);
    expect(allocEnemy(world)).toBe(-1);
    expect(allocBossEnemy(world)).toBe(5);
    freeSlot(world.pools.enemies, 100);
    expect(allocBossEnemy(world)).toBe(-1);
    expect(allocEnemy(world)).toBe(100);
  });

  it('drops the oldest standard bullet on exhaustion and never boss/beam/ordnance', () => {
    const world = makeWorld();
    for (let i = 0; i < MAX_ENEMY_BULLETS; i++) expect(allocEnemyBullet(world)).toBe(i);
    const b = world.pools.enemyBullets;
    b[0]!.isBoss = true;
    b[1]!.isBeam = true;
    b[2]!.ordnanceKind = 'mine';
    b[3]!.x = 1234;
    const uidBefore = world.nextUid;
    expect(allocEnemyBullet(world)).toBe(3);
    expect(world.bulletAllocCursor).toBe(4);
    expect(world.bulletHighWater).toBe(MAX_ENEMY_BULLETS);
    expect(b[3]).toEqual({ ...ENEMY_BULLET_DEFAULTS, uid: uidBefore });
    expect(b[0]!.active && b[1]!.active && b[2]!.active).toBe(true);
    // Oldest is decided by uid, so the next recycle moves on to slot 4 (slot 3 is now youngest).
    expect(allocEnemyBullet(world)).toBe(4);
    expect(world.bulletAllocCursor).toBe(5);
    for (const s of b) s.isBoss = true;
    const before = computeStateHash(world);
    const cursorBefore = world.bulletAllocCursor;
    expect(allocEnemyBullet(world)).toBe(-1);
    expect(world.bulletAllocCursor).toBe(cursorBefore);
    expect(computeStateHash(world)).toBe(before);
    expect(b.filter((s) => s.active)).toHaveLength(MAX_ENEMY_BULLETS);
  });

  it('v0.7 PlayerShotSlot carries only flat primitive Overhaul fields, a strict ≤ 8 hitUids ring and resets them on reuse', () => {
    const keys = Object.keys(PLAYER_SHOT_DEFAULTS);
    for (const field of [
      'upgradeMask', 'genDepth', 'shotBehavior', 'fuseMode', 'fuseTicksRemaining', 'fuseTriggerRadiusFx', 'fusePayloadKind',
      'anchorState', 'anchorTicksRemaining', 'anchorPulseInterval', 'anchorPulseTimer', 'anchorRadiusFx',
      'orbitRadiusFx', 'orbitAngleAng', 'orbitAngVelAng', 'spawnedTick',
    ]) {
      expect(keys, field).toContain(field);
      expect(typeof PLAYER_SHOT_DEFAULTS[field as keyof typeof PLAYER_SHOT_DEFAULTS], field).toBe('number');
    }
    for (const field of ['isInterceptor', 'isShrapnel', 'isBombShrapnel', 'ordnanceBreaker']) {
      expect(keys, field).toContain(field);
      expect(PLAYER_SHOT_DEFAULTS[field as keyof typeof PLAYER_SHOT_DEFAULTS], field).toBe(false);
    }
    expect(PLAYER_SHOT_DEFAULTS.isInterceptor).toBe(false);
    expect(PLAYER_SHOT_DEFAULTS.hitUids).toEqual([]);
    // The retired V1–V3 weapon-swap / Hades fields never come back.
    for (const retired of ['evolutionId', 'isArc', 'hammerFlags', 'isWingman']) expect(retired in PLAYER_SHOT_DEFAULTS).toBe(false);

    const world = makeWorld();
    const idx = allocPlayerShot(world);
    const shot = world.pools.playerShots[idx]!;
    expect(MAX_SHOT_HIT_UIDS).toBe(8);
    for (let uid = 0; uid < 12; uid++) pushHitUidRing(shot, uid);
    // Ring overwrite: the oldest entries are dropped, never grown past 8.
    expect(shot.hitUids).toHaveLength(8);
    expect(shot.hitUids).toEqual([4, 5, 6, 7, 8, 9, 10, 11]);

    const ring = shot.hitUids;
    shot.upgradeMask = 0b101;
    shot.genDepth = 1;
    shot.fuseTicksRemaining = 3;
    shot.orbitAngleAng = 256;
    shot.spawnedTick = 40;
    freeSlot(world.pools.playerShots, idx);
    expect(allocPlayerShot(world)).toBe(idx);
    // Same array instance: truncated in place on reuse, never re-allocated.
    expect(shot.hitUids).toBe(ring);
    expect(shot.hitUids).toEqual([]);
    expect(shot.upgradeMask).toBe(0);
    expect(shot.genDepth).toBe(0);
    expect(shot.fuseTicksRemaining).toBe(0);
    expect(shot.orbitAngleAng).toBe(0);
    expect(shot.spawnedTick).toBe(0);
  });

  it('gives every pilot an independent resolved combatStats block and a fixed 16-slot live-safe beam graze ring', () => {
    expect(BEAM_GRAZE_RING_SLOTS).toBe(16);
    expect(SIM_SCHEMA_VERSION).toBe(10);
    const world = makeWorld();
    const [p1, p2] = world.players;
    for (const p of [p1, p2]) {
      expect(p.beamGrazeBeamIds).toHaveLength(16);
      expect(p.beamGrazeExpiresTicks).toHaveLength(16);
      expect(p.beamGrazeBeamIds.every((id) => id === -1)).toBe(true);
      expect(p.beamGrazeExpiresTicks.every((t) => t === 0)).toBe(true);
      expect('beamGrazeCooldowns' in p).toBe(false);
      expect('retrofits' in p).toBe(false);
    }
    // Per-pilot stat blocks are never aliased (the v0.6 `world.ts` P2 reference-aliasing bug).
    expect(p1.combatStats).not.toBe(p2.combatStats);
    expect(p1.beamGrazeBeamIds).not.toBe(p2.beamGrazeBeamIds);
    expect(p1.combatStats.focusSpeedFx).toBe(p1.combatStats.moveSpeedFx >> 1);
    expect(p2.combatStats.hitboxRadiusFx).toBe(CONTENT_REGISTRY.weaponPlanes.wpn_flame.hitboxRadiusFx);
    expect(world.boss.bombDamageCapSub).toBe(0);
  });
});

describe('event ring', () => {
  it('exposes only the written slots, never stale ones beyond count', () => {
    const ring = createEventRing();
    expect(getEvents(ring)).toHaveLength(0);
    expect(ring.events).toHaveLength(MAX_EVENTS_PER_TICK);
    const first = pushEvent(ring, 'graze', 10, 1)!;
    first.xFx = 5;
    first.weapon = 'wpn_beam';
    first.chain = 3;
    pushEvent(ring, 'enemy_destroyed', 10);
    expect(ring.count).toBe(2);
    expect(getEvents(ring)[1]).toMatchObject({ type: 'enemy_destroyed', tick: 10, pilot: 0, xFx: 0, weapon: '', chain: 0 });
    expect(getEvents(ring)[2]).toBeUndefined();
    clearEvents(ring);
    expect(ring.count).toBe(0);
    expect(getEvents(ring)).toHaveLength(0);
    const again = pushEvent(ring, 'bomb_launched', 11)!;
    expect(again).toBe(first);
    expect(again).toMatchObject({ type: 'bomb_launched', tick: 11, xFx: 0, weapon: '', chain: 0, size: 'small', armored: false });
    expect(getEvents(ring)).toHaveLength(1);
    for (let i = 1; i < MAX_EVENTS_PER_TICK; i++) expect(pushEvent(ring, 'graze', 11)).not.toBeNull();
    expect(pushEvent(ring, 'graze', 11)).toBeNull();
    expect(ring.count).toBe(MAX_EVENTS_PER_TICK);
    expect(getEvents(ring)).toHaveLength(MAX_EVENTS_PER_TICK);
    expect(getEvents(ring)[MAX_EVENTS_PER_TICK - 1]).toMatchObject({ type: 'graze', tick: 11 });

    // Empty ring returns a frozen, stable shared empty view; distinct rings never alias each other's views.
    const other = createEventRing();
    expect(getEvents(other)).toHaveLength(0);
    expect(Object.isFrozen(getEvents(other))).toBe(true);
    clearEvents(ring);
    expect(getEvents(ring)).toBe(getEvents(other));
    pushEvent(ring, 'graze', 20, 0);
    pushEvent(other, 'bomb_launched', 21, 1);
    pushEvent(other, 'player_death', 21, 1);
    const viewA = getEvents(ring);
    const viewB = getEvents(other);
    expect(viewA).toHaveLength(1);
    expect(viewB).toHaveLength(2);
    expect(viewA[0]!.type).toBe('graze');
    expect(viewB[0]!.type).toBe('bomb_launched');
  });
});

function populate(world: WorldState): void {
  const bullet = world.pools.enemyBullets[allocEnemyBullet(world)]!;
  bullet.x = 1_000;
  bullet.vx = -64;
  bullet.shape = 'needle';
  bullet.grazedMask = 3;
  bullet.maxAgeTicks = 600;
  bullet.bindOffsetXFx = -3_328;
  bullet.bindOffsetYFx = 1_280;

  // One player shot carrying every flat v0.7 primitive field at a non-default value.
  const shot = world.pools.playerShots[allocPlayerShot(world)]!;
  shot.pilot = 1;
  shot.weaponId = 'wpn_flame';
  shot.upgradeMask = 0b101;
  shot.genDepth = 1;
  shot.shotBehavior = SHOT_BEHAVIOR.FUSE;
  shot.fuseMode = FUSE_MODE.PROXY | FUSE_MODE.TIMER;
  shot.fuseTicksRemaining = 4;
  shot.fuseTriggerRadiusFx = 4_608;
  shot.fusePayloadKind = FUSE_PAYLOAD.SHARDS;
  shot.anchorState = 1;
  shot.anchorTicksRemaining = 7;
  shot.anchorPulseInterval = 5;
  shot.anchorPulseTimer = 2;
  shot.anchorRadiusFx = 5_120;
  shot.orbitRadiusFx = 5_632;
  shot.orbitAngleAng = 256;
  shot.orbitAngVelAng = 12;
  shot.spawnedTick = 40;
  shot.isShrapnel = true;
  shot.ordnanceBreaker = true;
  shot.hitUids.push(11, 12);

  const enemy = world.pools.enemies[allocEnemy(world)]!;
  enemy.enemyId = 'enemy_light_tank';
  enemy.attackTimers.push(30, 45);
  enemy.burnTicks = 90;
  enemy.splinePathKey = 'sweep_right_wave';
  enemy.formationId = 3;
  const bossPart = world.pools.enemies[allocBossEnemy(world)]!;
  bossPart.bossPartId = 'boss_s1_colossus_turret_fl';
  bossPart.layer = 'air';
  world.pools.pickups[allocPickup(world)]!.magnetizedBy = 1;
  world.pools.hazards[allocHazard(world)]!.kind = 'swap_shockwave';
  world.pools.hazards[allocHazard(world)]!.remainingTicks = 20;
  freeSlot(world.pools.hazards, 0);

  world.tick = 77;
  world.rules = { ...world.rules, runKind: 'drop_in', threatRank: 3, maxWeaponLevel: 4 };
  world.economy.score = 123_456;
  world.economy.medalChainBps = 1_500;
  world.economy.grazeMomentumBps = 700;
  world.economy.shatterDebtBps = 300;
  world.economy.rawMedalsCollected = 29;
  world.economy.extendsAwarded = 1;
  world.economy.fullDismantles = 1;
  world.economy.noHitSectors = 1;
  world.economy.bankedRewards.reachedBossIds.push('boss_s1_colossus');
  world.economy.bankedRewards.clearedBossIds.push('boss_s1_colossus');

  const p0 = world.players[0];
  p0.x += 100;
  p0.stats.grazes = 5;
  p0.pIconsInTier = 2;
  p0.upgradeMask = 1 | (1 << 3) | (1 << 7);
  p0.modules.push('sys_tac_gold_rush', 'sys_focus_knife_edge');
  p0.moduleMask = (1 << SYSTEM_MODULES.sys_tac_gold_rush.ordinal) | (1 << SYSTEM_MODULES.sys_focus_knife_edge.ordinal);
  p0.moduleRerollsRemaining = 2;
  p0.combatStats.tractorRadiusFx = 12_288;
  p0.combatStats.systemFlags = 0x5a5a;
  p0.chillTicks = 30;
  p0.chillCdAccumBps = 2_000;
  p0.volleyCounter = 3;
  p0.beamResonanceTargetUid = 77;
  p0.beamResonanceHits = 4;
  p0.beamHitRemainder = 7;
  p0.bossDpsWindowStartTick = 60;
  p0.bossDpsWindowDmgSub = 123_456;
  p0.cadenceAccumBps = 400;
  p0.seekerRrIndex = 2;
  p0.waspCapOverflowAccum = 600_000;
  p0.activeCooldownTicks = 50;
  p0.dashTicksRemaining = 4;
  p0.dashVx = 1_000;
  p0.dashVy = -2_000;
  p0.droneCooldownTicks = 12;
  p0.beamGrazeBeamIds[0] = 3;
  p0.beamGrazeExpiresTicks[0] = 40;
  p0.beamGrazeBeamIds[15] = 9;
  p0.beamGrazeExpiresTicks[15] = 100;
  p0.hitStopLatchedInputMask = INPUT_BIT.BOMB;
  p0.beacon.active = true;
  const p1 = world.players[1];
  p1.upgradeMask = 1 << 8;
  p1.volleyCounter = 1;
  p1.modules.push('sys_tac_salvage_rig');
  p1.moduleMask = 1 << SYSTEM_MODULES.sys_tac_salvage_rig.ordinal;
  p1.status = 'DownedBeacon';

  world.refitOffer = {
    active: true,
    deferredCrateCount: 1,
    sectorIndex: 2,
    pickIndex: 1,
    pilots: [
      {
        slotQueue: ['overhaul', 'module', 'crate_module'],
        slotIndex: 1,
        overhaulOptions: ['wu_spread_flak_1', 'wu_spread_buckshot_1', 'wu_spread_slipstream_1'],
        moduleOptions: ['sys_tac_gold_rush', 'sys_focus_knife_edge', 'sys_tac_salvage_rig'],
        moduleRerollCount: 1,
        pendingSwapModuleId: null,
      },
      {
        slotQueue: ['overhaul', 'module'],
        slotIndex: 0,
        overhaulOptions: ['wu_flame_napalm_1', 'wu_flame_backdraft_1'],
        moduleOptions: [],
        moduleRerollCount: 0,
        pendingSwapModuleId: 'sys_hull_graze_battery',
      },
    ],
  };

  world.boss.active = true;
  world.boss.bossId = 'boss_s1_colossus';
  world.boss.attackTimers.push(5);
  world.boss.enrageVariant = 1;
  world.boss.windForceFx = -64;
  world.boss.windTelegraphTicks = 12;
  world.boss.windActiveTicks = 90;
  world.boss.windCycleTick = 140;
  world.boss.coopSoloRescaled = true;
  world.boss.summonTimers.push(180);
  world.boss.summonPayoutCount = 2;
  world.boss.shutterCycleTick = 60;
  world.boss.lastBombDamageTick = 40;
  world.boss.bombDamageCapSub = 60_000;
  world.boss.coreUid = bossPart.uid;
  world.boss.coreUids.push(bossPart.uid, 99);
  world.boss.coreHpSub = 500;
  world.boss.coreMaxHpSub = 1_000;
  world.boss.motionState = { waypointIndex: 1, dwellTicks: 3, phaseAng: 128 };

  world.timeline.sectorStartScrollPxFx = 500;
  world.timeline.totalScrollPxFx = 9_999;
  world.timeline.segmentKind = 'elastic_transit';
  world.timeline.segmentScrollPxFx = 300;
  world.timeline.scrollSpawnCursor = 2;
  world.timeline.takeoffTicksRemaining = 69;
  world.timeline.takeoffTotalTicks = 120;
  world.timeline.noBossMiniBossWaitTicks = 25;
  world.timeline.formations[0] = { id: 3, spawned: 4, remaining: 2, killedByPlayer: 2, totalExpected: 4 };
  nextU32(world.simRng);
  nextU32(world.lootRng);
}

describe('WorldState schema', () => {
  it('rejects corrupted tuple lengths, missing structure, invalid scalars and malformed pool rows', () => {
    const world = makeWorld();
    allocEnemyBullet(world);
    const data = serializeWorldState(world);
    expect(() => restoreWorldState(world, { ...world, schemaVersion: 8 })).toThrow(/incompatible/);
    restoreWorldState(world, world);
    expect(serializeWorldState(world)).toEqual(data);
    const players = data.players as Record<string, unknown>[];
    const pools = data.pools as Record<string, unknown>;
    const rows = pools.enemyBullets as unknown[];
    for (const patch of [
      { players: [] }, { players: players.slice(0, 1) }, { players: [...players, players[0]] },
      { players: [{ ...players[0], shatterWindowTicks: [0] }, players[1]] },
      { players: [{ ...players[0], overhaulRegs: [] }, players[1]] },
      { players: [{ ...players[0], combatStats: undefined }, players[1]] },
      { refitOffer: { ...world.refitOffer, pilots: [] } },
      { stageMech: { ...world.stageMech, searchlightSpotTicks: null } },
      { tick: undefined }, { hitStopTicks: false }, { phase: null }, { boss: [] },
      ...[null, [null], [rows[0], rows[0]], [[-1, []]], [[0, []]], [[0, [true, 1]]], [[MAX_ENEMY_BULLETS, [true, 1]]]]
        .map((enemyBullets) => ({ pools: { ...pools, enemyBullets } })),
    ]) expect(() => deserializeWorldState({ ...data, ...patch })).toThrow(/WorldState restore/);
  });

  it('clone → mutate → restore is bit-identical by state hash', () => {
    const world = makeWorld();
    populate(world);
    const hash = computeStateHash(world);
    const snapshot = cloneWorldState(world);
    expect(computeStateHash(snapshot)).toBe(hash);
    expect(serializeWorldState(snapshot)).toEqual(serializeWorldState(world));
    expect(snapshot.pools.enemyBullets[0]).not.toBe(world.pools.enemyBullets[0]);
    expect(snapshot.players[0].combatStats).not.toBe(world.players[0].combatStats);
    expect(snapshot.refitOffer.pilots[0]).not.toBe(world.refitOffer.pilots[0]);

    world.tick += 1;
    world.players[0].stats.grazes += 1;
    world.economy.score += 1;
    freeSlot(world.pools.enemyBullets, 0);
    expect(computeStateHash(world)).not.toBe(hash);

    const poolsRef = world.pools;
    const playersRef = world.players[0];
    const refitRef = world.refitOffer.pilots[1];
    restoreWorldState(world, snapshot);
    expect(world.pools).toBe(poolsRef);
    expect(world.players[0]).toBe(playersRef);
    expect(world.refitOffer.pilots[1]).toBe(refitRef);
    expect(computeStateHash(world)).toBe(hash);
    expect(serializeWorldState(world)).toEqual(serializeWorldState(snapshot));
  });

  it('serializes to plain JSON and back with an identical hash', () => {
    const world = makeWorld();
    populate(world);
    expect(world.schemaVersion).toBe(SIM_SCHEMA_VERSION);
    const data = serializeWorldState(world);
    const json = JSON.parse(JSON.stringify(data)) as unknown;
    const restored = deserializeWorldState(json);
    expect(computeStateHash(restored)).toBe(computeStateHash(world));
    expect(serializeWorldState(restored)).toEqual(data);
    const serializedPools = (data as { pools: Record<string, unknown> }).pools;
    expect((serializedPools['enemyBullets'] as unknown[]).length).toBe(1);
    expect((serializedPools['hazards'] as unknown[]).length).toBe(1);
    // Every flat v0.7 shot field survives the round-trip with its exact value.
    const shot = restored.pools.playerShots[0]!;
    expect([shot.upgradeMask, shot.genDepth, shot.shotBehavior, shot.fuseMode, shot.fuseTicksRemaining, shot.fuseTriggerRadiusFx, shot.fusePayloadKind]).toEqual([5, 1, 1, 3, 4, 4_608, 1]);
    expect([shot.anchorState, shot.anchorTicksRemaining, shot.anchorPulseInterval, shot.anchorPulseTimer, shot.anchorRadiusFx]).toEqual([1, 7, 5, 2, 5_120]);
    expect([shot.orbitRadiusFx, shot.orbitAngleAng, shot.orbitAngVelAng, shot.spawnedTick, shot.isShrapnel, shot.ordnanceBreaker]).toEqual([5_632, 256, 12, 40, true, true]);
    expect(shot.hitUids).toEqual([11, 12]);
    expect(restored.players[0].beamGrazeBeamIds[15]).toBe(9);
    expect(restored.players[0].beamGrazeExpiresTicks[0]).toBe(40);
    expect(restored.players[0].beamGrazeBeamIds).toHaveLength(16);
    expect(restored.players[0].hitStopLatchedInputMask).toBe(INPUT_BIT.BOMB);
    expect(restored.pools.enemyBullets[0]!.bindOffsetXFx).toBe(-3_328);
    expect(restored.pools.enemyBullets[0]!.bindOffsetYFx).toBe(1_280);
    expect(restored.boss.bombDamageCapSub).toBe(60_000);
    expect(restored.refitOffer.pilots[1].pendingSwapModuleId).toBe('sys_hull_graze_battery');
    expect(restored.rules).toEqual(world.rules);
    expect(() => deserializeWorldState({ schemaVersion: 999 })).toThrow();
    expect(() => deserializeWorldState({ schemaVersion: 5 })).toThrow(/incompatible/);
  });

  it('hashes every authoritative struct and ignores per-tick events', () => {
    const world = makeWorld();
    populate(world);
    const base = computeStateHash(world);
    const mutations: ((w: WorldState) => void)[] = [
      (w) => void (w.schemaVersion += 1),
      (w) => void (w.contentHash += 1),
      (w) => void (w.runSeed += 1),
      (w) => void (w.mode = 'solo'),
      (w) => void ((w.rules as unknown as { threatRank: number }).threatRank += 1),
      (w) => void (w.rules = { ...w.rules, arcadePure: true }),
      (w) => void (w.nextUid += 1),
      (w) => void (w.bulletAllocCursor = (w.bulletAllocCursor + 1) % MAX_ENEMY_BULLETS),
      (w) => void (w.bulletHighWater += 1),
      (w) => void (w.phase = 'SectorClear'),
      (w) => void (w.simRng.state ^= 1),
      (w) => void (w.lootRng.state ^= 1),
      (w) => void (w.players[1].lives -= 1),
      (w) => void (w.players[1].beacon.remainingTicks += 1),
      (w) => void (w.players[1].stats.deaths += 1),
      (w) => void (w.players[1].upgradeMask |= 1 << 4),
      (w) => void w.players[1].modules.push('sys_focus_strafe_rails'),
      (w) => void (w.players[1].moduleMask ^= 1),
      (w) => void (w.players[1].moduleRerollsRemaining += 1),
      (w) => void (w.players[1].pIconsInTier += 1),
      (w) => void (w.players[1].combatStats.hitboxRadiusFx += 1),
      (w) => void (w.players[1].combatStats.moveSpeedFx += 2),
      (w) => void (w.players[1].combatStats.systemFlags ^= 1),
      (w) => void (w.players[1].combatStats.tractorRadiusFx += 1),
      (w) => void (w.players[1].volleyCounter += 1),
      (w) => void (w.players[1].beamResonanceTargetUid += 1),
      (w) => void (w.players[1].beamResonanceHits += 1),
      (w) => void (w.players[1].beamHitRemainder += 1),
      (w) => void (w.players[1].bossDpsWindowStartTick += 1),
      (w) => void (w.players[1].bossDpsWindowDmgSub += 1),
      (w) => void (w.players[1].cadenceAccumBps += 1),
      (w) => void (w.players[1].seekerRrIndex += 1),
      (w) => void (w.players[1].waspCapOverflowAccum += 1),
      (w) => void (w.players[0].beamGrazeBeamIds[15] = w.players[0].beamGrazeBeamIds[15]! + 1),
      (w) => void (w.players[0].beamGrazeExpiresTicks[0] = w.players[0].beamGrazeExpiresTicks[0]! + 1),
      (w) => void (w.players[0].dashTicksRemaining += 1),
      (w) => void (w.players[0].dashVx += 1),
      (w) => void (w.players[0].dashVy += 1),
      (w) => void (w.players[0].activeCooldownTicks += 1),
      (w) => void (w.players[0].droneCooldownTicks += 1),
      (w) => void (w.players[0].hitStopLatchedInputMask ^= INPUT_BIT.ACTIVE),
      (w) => void (w.boss.hazardTicks += 1),
      (w) => void (w.boss.attackTimers.push(9)),
      (w) => void (w.boss.bombDamageCapSub += 1),
      (w) => void (w.boss.lastBombDamageTick += 1),
      (w) => void (w.boss.summonPayoutCount += 1),
      (w) => void w.boss.coreUids.push(9),
      (w) => void (w.boss.motionState.dwellTicks += 1),
      (w) => void (w.boss.windForceFx += 1),
      (w) => void (w.timeline.spawnCursor += 1),
      (w) => void (w.timeline.sectorStartScrollPxFx += 1),
      (w) => void (w.timeline.segmentScrollPxFx += 1),
      (w) => void (w.timeline.scrollSpawnCursor += 1),
      (w) => void (w.timeline.formations[0]!.spawned += 1),
      (w) => void (w.timeline.takeoffTicksRemaining += 1),
      (w) => void (w.timeline.takeoffTotalTicks += 1),
      (w) => void (w.timeline.noBossMiniBossWaitTicks += 1),
      (w) => void (w.timeline.sectorId = 'sec_2_azure_armada'),
      (w) => void (w.economy.fullDismantles += 1),
      (w) => void (w.economy.noHitSectors += 1),
      (w) => void (w.economy.extendsAwarded += 1),
      (w) => void (w.economy.rawMedalsCollected += 1),
      (w) => void (w.economy.medalChainBps += 1),
      (w) => void w.economy.bankedRewards.clearedBossIds.push('boss_s3_rail_fortress'),
      (w) => void w.economy.bankedRewards.reachedBossIds.push('boss_s3_rail_fortress'),
      (w) => void (w.economy.bankedRewards.trueClear = true),
      (w) => void (w.refitOffer.active = false),
      (w) => void (w.refitOffer.deferredCrateCount = 0),
      (w) => void (w.refitOffer.sectorIndex += 1),
      (w) => void (w.refitOffer.pickIndex += 1),
      (w) => void (w.refitOffer.pilots[0].slotIndex += 1),
      (w) => void w.refitOffer.pilots[0].slotQueue.push('module'),
      (w) => void w.refitOffer.pilots[0].overhaulOptions.push('wu_spread_flak_2'),
      (w) => void w.refitOffer.pilots[0].moduleOptions.push('sys_focus_strafe_rails'),
      (w) => void (w.refitOffer.pilots[0].moduleRerollCount += 1),
      (w) => void (w.refitOffer.pilots[0].pendingSwapModuleId = 'sys_hull_graze_battery'),
      (w) => void (w.refitOffer.pilots[1].pendingSwapModuleId = null),
      (w) => void (w.pools.enemyBullets[0]!.grazedMask ^= 2),
      (w) => void (w.pools.enemyBullets[0]!.bindOffsetXFx += 1),
      (w) => void (w.pools.enemyBullets[0]!.bindOffsetYFx += 1),
      (w) => void w.pools.playerShots[0]!.hitUids.push(99),
      (w) => void (w.pools.playerShots[0]!.upgradeMask ^= 1),
      (w) => void (w.pools.playerShots[0]!.genDepth = 0),
      (w) => void (w.pools.playerShots[0]!.shotBehavior += 1),
      (w) => void (w.pools.playerShots[0]!.fuseMode ^= 1),
      (w) => void (w.pools.playerShots[0]!.fuseTicksRemaining += 1),
      (w) => void (w.pools.playerShots[0]!.fuseTriggerRadiusFx += 1),
      (w) => void (w.pools.playerShots[0]!.fusePayloadKind += 1),
      (w) => void (w.pools.playerShots[0]!.anchorState ^= 1),
      (w) => void (w.pools.playerShots[0]!.anchorTicksRemaining ^= 1),
      (w) => void (w.pools.playerShots[0]!.anchorPulseInterval += 1),
      (w) => void (w.pools.playerShots[0]!.anchorPulseTimer += 1),
      (w) => void (w.pools.playerShots[0]!.anchorRadiusFx += 1),
      (w) => void (w.pools.playerShots[0]!.orbitRadiusFx += 1),
      (w) => void (w.pools.playerShots[0]!.orbitAngleAng += 1),
      (w) => void (w.pools.playerShots[0]!.orbitAngVelAng += 1),
      (w) => void (w.pools.playerShots[0]!.spawnedTick += 1),
      (w) => void (w.pools.playerShots[0]!.isInterceptor = true),
      (w) => void (w.pools.enemies[BOSS_RESERVED_SLOTS]!.burnTicks += 1),
      (w) => void (w.pools.enemies[BOSS_RESERVED_SLOTS]!.splinePathKey = 'custom:0'),
      (w) => void (w.pools.enemies[BOSS_RESERVED_SLOTS]!.formationId += 1),
      (w) => void (w.pools.enemies[0]!.hpSub += 1),
      (w) => void (w.pools.pickups[0]!.value += 1),
      (w) => void (w.pools.hazards[1]!.budgetRemainingSub += 1),
      (w) => void allocPickup(w),
    ];
    for (const mutate of mutations) {
      const copy = cloneWorldState(world);
      mutate(copy);
      expect(computeStateHash(copy), String(mutate)).not.toBe(base);
    }
    pushEvent(world.events, 'graze', world.tick, 0)!.value = 42;
    expect(computeStateHash(world)).toBe(base);
    clearEvents(world.events);
    expect(computeStateHash(world)).toBe(base);
    // Inactive (freed) slots are not authoritative: allocs reset them, so their stale payload is ignored.
    expect(world.pools.hazards[0]!.active).toBe(false);
    world.pools.hazards[0]!.budgetRemainingSub += 1;
    expect(computeStateHash(world)).toBe(base);
    world.pools.hazards[0]!.active = true;
    expect(computeStateHash(world)).not.toBe(base);
  });
});

/* ------------------------------------------------------------------ */
/* Replay (V4)                                                          */
/* ------------------------------------------------------------------ */

const LAUNCH_SPEC: LaunchRunSpecV4 = {
  seed: 0x1234_5678,
  mode: 'coop',
  campaignMode: 'core',
  runKind: 'campaign',
  weapons: WEAPONS,
  startSectorId: 'sec_1_emerald_foothills',
  startSegmentIndex: 0,
  maxSectorIndex: 0,
  startWeaponLevel: 1,
  practicePhase: 1,
  practiceBossId: null,
  threatRank: 0,
  arcadePure: false,
  doctrineKits: [null, null],
  practiceSnapshot: [null, null],
  initialAutofire: [true, false],
};

const HEADER: ReplayRecorderHeader = {
  simSchemaVersion: SIM_SCHEMA_VERSION,
  contentHash: CONTENT_HASH,
  runSeed: LAUNCH_SPEC.seed,
  launchSpec: LAUNCH_SPEC,
};

const INPUTS: readonly (readonly [number, number])[] = [
  [INPUT_BIT.RIGHT | INPUT_BIT.FIRE, 0],
  [INPUT_BIT.RIGHT | INPUT_BIT.FOCUS, INPUT_BIT.LEFT],
  [INPUT_BIT.BOMB, INPUT_BIT.UP | INPUT_BIT.FIRE],
  [0, 0],
  [INPUT_BIT.ACTIVE, 0],
  [0, INPUT_BIT.RIGHT | INPUT_BIT.FIRE],
];

const DRAFT_CMD: DraftCommand = { atTick: 2, pilot: 1, action: 'reroll' };

function emptyReplay(launchSpec: LaunchRunSpecV4 = LAUNCH_SPEC): ReplayFileV4 {
  return {
    formatVersion: REPLAY_FORMAT_VERSION,
    simSchemaVersion: SIM_SCHEMA_VERSION,
    contentHash: CONTENT_HASH,
    runSeed: launchSpec.seed,
    launchSpec,
    finalSectorIndex: launchSpec.maxSectorIndex,
    inputs: [],
    draftCommands: [],
    checkpointHashes: [],
    finalStateHash: 0,
  };
}

function createWorldFromReplay(replay: ReplayFileV4): WorldState {
  return buildWorldFromLaunchSpec(replay.launchSpec, CONTENT_REGISTRY, replay.contentHash);
}

/** Tiny deterministic stand-in for the real simulation step. */
const step: ReplayStepFn = (world, p1Mask, p2Mask) => {
  clearEvents(world.events);
  world.tick += 1;
  const pilots: readonly (readonly [0 | 1, number])[] = [
    [0, p1Mask],
    [1, p2Mask],
  ];
  for (const [pilot, mask] of pilots) {
    const pl = world.players[pilot];
    if (!pl.active) continue;
    pl.prevInputMask = mask;
    pl.x += (mask & INPUT_BIT.RIGHT ? 16 : 0) - (mask & INPUT_BIT.LEFT ? 16 : 0);
    pl.y += (mask & INPUT_BIT.DOWN ? 16 : 0) - (mask & INPUT_BIT.UP ? 16 : 0);
    if (mask & INPUT_BIT.FIRE) {
      pl.fireCooldownTicks = 6;
      pl.volleyCounter += 1;
      const shot = world.pools.playerShots[allocPlayerShot(world)]!;
      shot.pilot = pilot;
      shot.weaponId = pl.weaponId;
      shot.x = pl.x;
      shot.spawnedTick = world.tick;
    }
    if (mask & INPUT_BIT.BOMB) {
      pl.bombs -= 1;
      pushEvent(world.events, 'bomb_launched', world.tick, pilot);
      allocHazard(world);
    }
    if (mask & INPUT_BIT.ACTIVE) {
      pl.activeCooldownTicks = 180;
      pl.dashTicksRemaining = 10;
    }
  }
  world.timeline.totalScrollPxFx += world.timeline.scrollSpeedFx;
  nextU32(world.simRng);
};

/** Stand-in for the Refit Bay: a reroll spends the pilot's token, any pick installs one Module. */
const applyDraft: ReplayDraftFn = (world, cmd) => {
  const pl = world.players[cmd.pilot];
  if (cmd.action === 'reroll') pl.moduleRerollsRemaining -= 1;
  else pl.modules.push('sys_tac_gold_rush');
};

function buildReplay(): ReplayFileV4 {
  const recorder = new ReplayRecorder(HEADER);
  const world = createWorldFromReplay(emptyReplay());
  recorder.recordCheckpoint(0, computeStateHash(world));
  for (let t = 0; t < INPUTS.length; t++) {
    if (t === 2) {
      recorder.recordDraftCommand(DRAFT_CMD);
      applyDraft(world, DRAFT_CMD);
    }
    if (t === 3) recorder.recordCheckpoint(t, computeStateHash(world));
    const [p1, p2] = INPUTS[t]!;
    recorder.recordTick(p1, p2);
    step(world, p1, p2);
  }
  expect(recorder.tickCount).toBe(INPUTS.length);
  recorder.recordCheckpoint(INPUTS.length, computeStateHash(world));
  return recorder.finalize(computeStateHash(world));
}

/** Byte offset of `launchSpec.startWeaponLevel` inside the FSHK binary container. */
function weaponLevelOffset(spec: LaunchRunSpecV4): number {
  const str = (s: string): number => 4 + s.length;
  const optStr = (s: string | null): number => (s === null ? 1 : 1 + str(s));
  // magic(4) + version(2) + schema(2) + contentHash(4) + runSeed(4) + mode(1) + campaignMode(1) + runKind(1)
  // + P1 weapon + P2 weapon + startSectorId + startSegmentIndex(4) + maxSectorIndex(4)
  return 4 + 2 + 2 + 4 + 4 + 1 + 1 + 1 + str(spec.weapons[0]) + optStr(spec.weapons[1]) + str(spec.startSectorId) + 4 + 4;
}

describe('replay codec (V4)', () => {
  it('records ticks, draft commands and checkpoints from a frozen LaunchRunSpecV4 and deep-copies every array', () => {
    const replay = buildReplay();
    expect(REPLAY_FORMAT_VERSION).toBe(4);
    expect(replay.formatVersion).toBe(4);
    expect(replay.simSchemaVersion).toBe(10);
    expect(replay.inputs).toHaveLength(2 * INPUTS.length);
    expect(replay.inputs.slice(0, 2)).toEqual([INPUTS[0]![0], INPUTS[0]![1]]);
    expect(replay.draftCommands).toEqual([DRAFT_CMD]);
    expect(replay.checkpointHashes.map((c) => c.tick)).toEqual([0, 3, INPUTS.length]);
    expect([replay.runSeed, replay.launchSpec.seed]).toEqual([0x1234_5678, 0x1234_5678]);
    expect(replay.launchSpec).toEqual(LAUNCH_SPEC);
    expect(replay.finalSectorIndex).toBe(0);
    expect(new ReplayRecorder({ ...HEADER, runSeed: -1 }).finalize(0).runSeed).toBe(0xffff_ffff);
    expect(new ReplayRecorder({ ...HEADER, launchSpec: { ...LAUNCH_SPEC, maxSectorIndex: 4 }, finalSectorIndex: 2 }).finalize(0).finalSectorIndex).toBe(2);

    // Deep copies: a mutated header spec or a later finalize can never change a finished replay.
    const recorder = new ReplayRecorder(HEADER);
    recorder.recordTick(1, 2);
    const first = recorder.finalize(7);
    recorder.recordTick(3, 4);
    (first.inputs as number[]).push(99);
    (first.draftCommands as DraftCommand[]).push(DRAFT_CMD);
    const second = recorder.finalize(8);
    expect(second.inputs).toEqual([1, 2, 3, 4]);
    expect(second.draftCommands).toEqual([]);
    expect(second.finalStateHash).toBe(8);
  });

  it('round-trips JSON and explicitly rejects ReplayFileV1, V2 and V3', () => {
    const replay = buildReplay();
    const json = encodeReplayJson(replay);
    expect(json).toContain('"formatVersion":4');
    expect(decodeReplayJson(json)).toEqual(replay);
    for (const v of [1, 2, 3]) {
      expect(() => decodeReplayJson(`{"formatVersion":${v}}`)).toThrow(new RegExp(`formatVersion ${v} is unsupported`));
    }
    expect(() => decodeReplayJson('{"formatVersion":5}')).toThrow(/not a ReplayFileV4/);
    expect(() => decodeReplayJson(JSON.stringify({ ...replay, simSchemaVersion: 5 }))).toThrow(/not a ReplayFileV4/);
    expect(() => decodeReplayJson(JSON.stringify({ ...replay, inputs: [...replay.inputs, 1] }))).toThrow(/not a ReplayFileV4/);
    expect(() => decodeReplayJson(JSON.stringify({ ...replay, inputs: replay.inputs.map((v, i) => (i === 0 ? 0x1_0000 : v)) }))).toThrow(/not a ReplayFileV4/);
    expect(() => decodeReplayJson(JSON.stringify({ ...replay, draftCommands: [{ ...DRAFT_CMD, pilot: 2 }] }))).toThrow(/not a ReplayFileV4/);
    expect(() => decodeReplayJson(JSON.stringify({ ...replay, draftCommands: [{ ...DRAFT_CMD, action: 'pick_3' }] }))).toThrow(/not a ReplayFileV4/);
    // An out-of-range command tick decodes (the stream stays well-formed) but never verifies.
    const beyondEnd: ReplayFileV4 = { ...replay, draftCommands: [{ ...DRAFT_CMD, atTick: INPUTS.length + 5 }] };
    expect(decodeReplayJson(JSON.stringify(beyondEnd))).toEqual(beyondEnd);
    expect(verifyReplay(beyondEnd, step, createWorldFromReplay, applyDraft).ok).toBe(false);
    expect(() => decodeReplayJson('not json')).toThrow();
  });

  it('round-trips the hand-rolled FSHK binary container and rejects V1–V3, wrong schema and malformed frames', () => {
    const replay = buildReplay();
    const bytes = encodeReplayBinary(replay);
    expect(Array.from(bytes.subarray(0, 4))).toEqual([0x46, 0x53, 0x48, 0x4b]);
    expect(Array.from(bytes.subarray(4, 8))).toEqual([4, 0, SIM_SCHEMA_VERSION, 0]);
    const decoded = decodeReplayBinary(bytes)!;
    expect(decoded).toEqual(replay);
    expect(decoded.launchSpec.weapons[1]).toBe('wpn_flame');
    expect(decoded.launchSpec.doctrineKits).toEqual([null, null]);

    // Explicit V1 / V2 / V3 rejection in the FSHK binary container, plus future formats and foreign schemas.
    for (const v of [1, 2, 3]) {
      const old = bytes.slice();
      old[4] = v;
      old[5] = 0;
      expect(() => decodeReplayBinary(old)).toThrow(new RegExp(`ReplayFileV${v}`));
    }
    const future = bytes.slice();
    future[4] = 5;
    expect(() => decodeReplayBinary(future)).toThrow(/unsupported format version 5/);
    const staleSchema = bytes.slice();
    staleSchema[6] = 5;
    expect(() => decodeReplayBinary(staleSchema)).toThrow(/unsupported sim schema 5/);

    // Hand-rolled UTF-8: a multi-byte / astral sector id survives byte-identically.
    const unicode: LaunchRunSpecV4 = { ...LAUNCH_SPEC, mode: 'solo', weapons: ['wpn_beam', null], startSectorId: 'sec_châssis_✈_foo' as CampaignSectorId };
    const solo = new ReplayRecorder({ ...HEADER, launchSpec: unicode }).finalize(0);
    expect(decodeReplayBinary(encodeReplayBinary(solo))).toEqual(solo);
    expect(decodeReplayBinary(encodeReplayBinary(solo))!.launchSpec.weapons[1]).toBeNull();

    const tampered = bytes.slice();
    tampered[0] = 0x58;
    expect(() => decodeReplayBinary(tampered)).toThrow(/magic/);
    expect(() => decodeReplayBinary(bytes.subarray(0, bytes.length - 1))).toThrow(/truncated/);
    expect(() => decodeReplayBinary(new Uint8Array([...bytes, 0]))).toThrow(/trailing/);
    expect(() => encodeReplayBinary({ ...replay, inputs: [...replay.inputs, 1] })).toThrow(/paired u16/);
    expect(() => encodeReplayBinary({ ...replay, inputs: replay.inputs.map((v, i) => (i === 0 ? -1 : v)) })).toThrow(/paired u16/);
  });

  it('bounds-checks the tick count before allocating and never trusts a corrupt length prefix', () => {
    const lone = new ReplayRecorder(HEADER).finalize(0);
    const bytes = encodeReplayBinary(lone);
    // Tail layout: finalSectorIndex(4) + ticks(4) + draftCount(4) + checkpointCount(4) + finalStateHash(4).
    const ticksOffset = bytes.length - 16;
    expect(Array.from(bytes.subarray(ticksOffset, ticksOffset + 4))).toEqual([0, 0, 0, 0]);
    const huge = bytes.slice();
    huge[ticksOffset] = 0xff;
    huge[ticksOffset + 1] = 0xff;
    huge[ticksOffset + 2] = 0x0f; // 0x000f_ffff ticks > MAX_REPLAY_TICKS
    expect(() => decodeReplayBinary(huge)).toThrow(new RegExp(`exceeds the ${MAX_REPLAY_TICKS} tick ceiling`));
    // A plausible but unsatisfiable tick count fails on the truncated input stream before any command is read.
    const short = bytes.slice();
    short[ticksOffset] = 1;
    expect(() => decodeReplayBinary(short)).toThrow(/truncated replay/);
  });

  it('round-trips Boss Practice "My Last Build" + Doctrine Kit launch specs through JSON + FSHK and injects them at tick 0 with 0 modals', () => {
    const snapshot: PracticeBuildSnapshot = { weaponId: 'wpn_beam', weaponLevel: 3, upgradeMask: 0b11, modules: ['sys_tac_gold_rush', 'sys_focus_knife_edge'] };
    const practiceSpec: LaunchRunSpecV4 = {
      ...LAUNCH_SPEC,
      mode: 'solo',
      weapons: ['wpn_beam', null],
      runKind: 'boss_practice',
      startSegmentIndex: 7,
      practicePhase: 3,
      practiceBossId: 'boss_s1_colossus',
      threatRank: 5,
      doctrineKits: ['kit_beam_arc', null],
      practiceSnapshot: [snapshot, null],
      startWeaponLevel: 3,
    };
    const practiceRec = new ReplayRecorder({ ...HEADER, launchSpec: practiceSpec });
    practiceRec.recordTick(INPUT_BIT.FIRE, 0);
    const practiceReplay = practiceRec.finalize(0x1122_3344);
    for (const decoded of [decodeReplayJson(encodeReplayJson(practiceReplay)), decodeReplayBinary(encodeReplayBinary(practiceReplay))]) {
      expect(decoded).toEqual(practiceReplay);
      expect([decoded.launchSpec.practicePhase, decoded.launchSpec.startSegmentIndex, decoded.launchSpec.practiceBossId]).toEqual([3, 7, 'boss_s1_colossus']);
      expect(decoded.launchSpec.doctrineKits).toEqual(['kit_beam_arc', null]);
      expect(decoded.launchSpec.practiceSnapshot[0]).toEqual(snapshot);
      expect(decoded.launchSpec.weapons[1]).toBeNull();
      expect(decoded.launchSpec.threatRank).toBe(5);
    }

    // Tick 0: the snapshot wins over the kit, clamps the level to the practice cap and opens 0 modals.
    const practice = createWorldFromReplay(practiceReplay);
    expect([practice.phase, practice.refitOffer.active, practice.refitOffer.pickIndex]).toEqual(['Playing', false, 0]);
    expect([practice.players[0].upgradeMask, practice.players[0].modules]).toEqual([snapshot.upgradeMask, snapshot.modules]);
    expect(practice.players[0].weaponLevel).toBe(3);
    // Stats are re-derived from the snapshot's modules (Gold Rush + Knife-Edge: flags only, the pickup radius stays base).
    expect(practice.players[0].combatStats.pickupCollectRadiusFx).toBe(PLAYER_PICKUP_R_FX);
    expect(practice.players[0].combatStats.systemFlags).toBe(SYS_FLAG.GOLD_RUSH | SYS_FLAG.KNIFE_EDGE);
    expect(practice.players[0].combatStats.hitboxRadiusFx).toBe(CONTENT_REGISTRY.weaponPlanes.wpn_beam.hitboxRadiusFx);
    expect(practice.players[0].moduleRerollsRemaining).toBe(1);
    expect(practice.players[1].active).toBe(false);
    expect([practice.rules.runKind, practice.rules.rewardsEnabled, practice.rules.threatRank, practice.rules.practicePhase]).toEqual(['boss_practice', false, 5, 3]);
    expect([practice.timeline.segmentIndex, practice.mode, practice.contentHash]).toEqual([7, 'solo', CONTENT_HASH]);

    // A kit-only Drop-In into S4 injects the par build (2 Overhauls + 2 modules) across all Threat Ranks 0–5 (D-096).
    const kit = DOCTRINE_KITS.kit_beam_arc;
    const kitSpec = (threatRank: number): LaunchRunSpecV4 => ({
      ...LAUNCH_SPEC,
      mode: 'solo',
      weapons: ['wpn_beam', null],
      runKind: 'drop_in',
      startSectorId: 'sec_4_scorched_dune',
      maxSectorIndex: 3,
      threatRank,
      startWeaponLevel: 5,
      doctrineKits: ['kit_beam_arc', null],
    });
    const kitWorld = (threatRank: number): WorldState => createWorldFromReplay(new ReplayRecorder({ ...HEADER, launchSpec: kitSpec(threatRank) }).finalize(0));
    const expectedMask = (1 << kit.overhaulBitOrder[0]) | (1 << kit.overhaulBitOrder[1]);
    const t0 = kitWorld(0);
    expect([t0.phase, t0.refitOffer.active, t0.players[0].upgradeMask]).toEqual(['Playing', false, expectedMask]);
    expect(t0.players[0].modules).toEqual(kit.moduleOrder.slice(0, 2));
    expect(t0.players[0].moduleRerollsRemaining).toBe(1);
    for (const threatRank of [4, 5]) {
      const highThreat = kitWorld(threatRank);
      expect([highThreat.phase, highThreat.refitOffer.active, highThreat.players[0].upgradeMask]).toEqual(['Playing', false, expectedMask]);
      expect(highThreat.players[0].modules).toEqual(kit.moduleOrder.slice(0, 2));
      expect(highThreat.rules.threatRank).toBe(threatRank);
    }
  });

  it('round-trips a live 7-command tick-0 co-op Drop-In Refit Bay (Overhaul ×2 → reroll → Crate) through JSON + FSHK and rejects invalid commands', () => {
    const dropInSpec: LaunchRunSpecV4 = {
      ...LAUNCH_SPEC,
      runKind: 'drop_in',
      startSectorId: 'sec_5_frostbound_perimeter',
      maxSectorIndex: 4,
      startWeaponLevel: 4,
    };
    const openDropInBay = (replay: ReplayFileV4): WorldState => {
      const w = createWorldFromReplay(replay);
      expect(w.refitOffer.deferredCrateCount).toBe(0);
      expect(w.timeline.sectorIndex).toBe(4);
      w.refitOffer.deferredCrateCount = 1;
      expect(openSectorRefitOffer(w, CONTENT_REGISTRY, 4)).toBe(true);
      expect(w.phase).toBe('RefitOffer');
      expect(w.refitOffer.pilots.map((st) => st.slotQueue)).toEqual([
        ['overhaul', 'overhaul', 'crate_module'],
        ['overhaul', 'overhaul', 'crate_module'],
      ]);
      // Only the active step holds cards: the Crate Module step is populated once the Overhaul pick advances.
      expect(w.refitOffer.pilots.map((st) => st.overhaulOptions.length)).toEqual([3, 3]);
      expect(w.refitOffer.pilots.map((st) => st.moduleOptions)).toEqual([[], []]);
      return w;
    };
    const applyDropInCmd: ReplayDraftFn = (world, cmd) => applyDraftCommandToWorld(world, cmd, CONTENT_REGISTRY);

    const untouchedWorld = openDropInBay(emptyReplay(dropInSpec));
    const simRngBefore = untouchedWorld.simRng.state;
    const lootRngBefore = untouchedWorld.lootRng.state;
    const liveWorld = openDropInBay(emptyReplay(dropInSpec));
    const dropInRec = new ReplayRecorder({ ...HEADER, launchSpec: dropInSpec });
    const tickZeroDrafts: readonly DraftCommand[] = [
      { atTick: 0, pilot: 0, action: 'pick_0' },
      { atTick: 0, pilot: 1, action: 'pick_0' },
      { atTick: 0, pilot: 0, action: 'pick_0' },
      { atTick: 0, pilot: 1, action: 'pick_0' },
      { atTick: 0, pilot: 0, action: 'reroll' },
      { atTick: 0, pilot: 0, action: 'pick_1' },
      { atTick: 0, pilot: 1, action: 'pick_2' },
    ];
    for (const [i, cmd] of tickZeroDrafts.entries()) {
      expect(applyDropInCmd(liveWorld, cmd), `cmd ${cmd.pilot}:${cmd.action}`).toBe(true);
      dropInRec.recordDraftCommand(cmd);
      if (i === 3) {
        // Both pilots advanced to their Crate Module step: 3 cards each (Threat 0) from the per-pilot sub-stream.
        expect(liveWorld.refitOffer.pilots.map((st) => st.slotIndex)).toEqual([2, 2]);
        expect(liveWorld.refitOffer.pilots.map((st) => st.moduleOptions.length)).toEqual([3, 3]);
        expect(liveWorld.players[0].upgradeMask).not.toBe(0);
        expect(liveWorld.players[1].upgradeMask).not.toBe(0);
      }
      if (i === 4) {
        // The reroll regenerates only P0's cards and consumes the single launch reroll.
        expect(liveWorld.players[0].moduleRerollsRemaining).toBe(0);
        expect(liveWorld.refitOffer.pilots.map((st) => st.moduleRerollCount)).toEqual([1, 0]);
      }
    }
    expect(liveWorld.phase).toBe('Playing');
    expect(liveWorld.refitOffer.active).toBe(false);
    expect(liveWorld.refitOffer.deferredCrateCount).toBe(0);
    expect(liveWorld.refitOffer.pilots.every((st) => st.slotIndex === st.slotQueue.length)).toBe(true);
    expect(liveWorld.players[0].moduleRerollsRemaining).toBe(0);
    expect(liveWorld.players[1].moduleRerollsRemaining).toBe(1);
    expect(liveWorld.players[0].modules).toHaveLength(1);
    expect(liveWorld.players[1].modules).toHaveLength(1);
    expect(liveWorld.players[0].upgradeMask).not.toBe(0);
    expect(liveWorld.players[1].upgradeMask).not.toBe(0);
    // Overhaul offers consume 0 RNG and Module offers draw from their own sub-stream: both world streams are untouched.
    expect([liveWorld.simRng.state, liveWorld.lootRng.state]).toEqual([simRngBefore, lootRngBefore]);
    const afterPicks = computeStateHash(liveWorld);
    // Every command is now rejected (bay closed) with zero mutation.
    for (const cmd of tickZeroDrafts) expect(applyDropInCmd(liveWorld, cmd)).toBe(false);
    expect(computeStateHash(liveWorld)).toBe(afterPicks);

    dropInRec.recordTick(0, 0);
    step(liveWorld, 0, 0);
    const postPickHash = computeStateHash(liveWorld);
    expect(postPickHash).not.toBe(computeStateHash(untouchedWorld));

    const dropInReplay = dropInRec.finalize(postPickHash);
    for (const decoded of [decodeReplayJson(encodeReplayJson(dropInReplay)), decodeReplayBinary(encodeReplayBinary(dropInReplay))]) {
      expect(decoded.draftCommands).toEqual(tickZeroDrafts);
      expect(decoded.launchSpec).toEqual(dropInSpec);
      const okVerdict = verifyReplay(decoded, step, openDropInBay, applyDropInCmd);
      expect(okVerdict).toEqual({ ok: true, mismatchTick: -1, expectedHash: postPickHash, actualHash: postPickHash });

      // Rejected command (a second P0 reroll after the single launch reroll is spent) MUST fail immediately!
      const badReroll: ReplayFileV4 = {
        ...decoded,
        draftCommands: [...tickZeroDrafts.slice(0, 5), { atTick: 0, pilot: 0, action: 'reroll' }, ...tickZeroDrafts.slice(5)],
      };
      const rejectedReroll = verifyReplay(badReroll, step, openDropInBay, applyDropInCmd);
      expect(rejectedReroll.ok).toBe(false);
      expect(rejectedReroll.mismatchTick).toBe(0);
      expect(rejectedReroll.reason).toContain("'reroll' (pilot 0) at tick 0");

      // Rejected command: an Overhaul step never offers a reroll.
      const rerollOnOverhaul: ReplayFileV4 = { ...decoded, draftCommands: [{ atTick: 0, pilot: 0, action: 'reroll' }, ...tickZeroDrafts] };
      const rejectedOverhaulReroll = verifyReplay(rerollOnOverhaul, step, openDropInBay, applyDropInCmd);
      expect(rejectedOverhaulReroll.ok).toBe(false);
      expect(rejectedOverhaulReroll.reason).toContain("'reroll' (pilot 0) at tick 0");

      // Rejected command: `swap_0` outside an inline SWAP.
      const straySwap: ReplayFileV4 = { ...decoded, draftCommands: [{ atTick: 0, pilot: 0, action: 'swap_0' }, ...tickZeroDrafts] };
      expect(verifyReplay(straySwap, step, openDropInBay, applyDropInCmd).ok).toBe(false);

      // Rejected command when no offer is active (tick 1) MUST also fail immediately!
      const badTick1: ReplayFileV4 = { ...decoded, draftCommands: [...tickZeroDrafts, { atTick: 1, pilot: 0, action: 'pick_0' }] };
      const rejectedLate = verifyReplay(badTick1, step, openDropInBay, applyDropInCmd);
      expect(rejectedLate.ok).toBe(false);
      expect(rejectedLate.mismatchTick).toBe(1);
      expect(rejectedLate.reason).toContain("'pick_0' (pilot 0) at tick 1");

      // A command stamped past the end of the replay is rejected up-front without rebuilding a world.
      const trailing: ReplayFileV4 = { ...decoded, draftCommands: [...tickZeroDrafts, { atTick: 2, pilot: 0, action: 'pick_0' }] };
      const rejectedTrailing = verifyReplay(trailing, step, openDropInBay, applyDropInCmd);
      expect(rejectedTrailing.ok).toBe(false);
      expect(rejectedTrailing.mismatchTick).toBe(2);
      // (the drop-in replay holds exactly one recorded tick)
      expect(rejectedTrailing.reason).toContain('beyond replay length 1');

      // Missing draft handler: the first recorded command is rejected with a descriptive reason.
      const noHandler = verifyReplay(decoded, step, openDropInBay);
      expect(noHandler.ok).toBe(false);
      expect(noHandler.mismatchTick).toBe(0);
      expect(noHandler.reason).toContain('no handler');
    }

    // Threat 5 offers 2 Module cards: `pick_2` is rejected without mutation on the live engine AND inside verification.
    const t5Spec: LaunchRunSpecV4 = { ...dropInSpec, threatRank: 5 };
    const t5World = openDropInBay(emptyReplay(t5Spec));
    expect(applyDropInCmd(t5World, { atTick: 0, pilot: 0, action: 'pick_0' })).toBe(true);
    expect(applyDropInCmd(t5World, { atTick: 0, pilot: 0, action: 'pick_0' })).toBe(true);
    expect(t5World.refitOffer.pilots[0].moduleOptions).toHaveLength(2);
    const t5Hash = computeStateHash(t5World);
    expect(applyDropInCmd(t5World, { atTick: 0, pilot: 0, action: 'pick_2' })).toBe(false);
    expect(computeStateHash(t5World)).toBe(t5Hash);
    const t5Rec = new ReplayRecorder({ ...HEADER, launchSpec: t5Spec });
    const t5Cmds: readonly DraftCommand[] = [
      { atTick: 0, pilot: 0, action: 'pick_0' },
      { atTick: 0, pilot: 0, action: 'pick_0' },
      { atTick: 0, pilot: 0, action: 'pick_2' },
    ];
    for (const cmd of t5Cmds) t5Rec.recordDraftCommand(cmd);
    const t5Replay = t5Rec.finalize(0);
    const t5Verdict = verifyReplay(t5Replay, step, openDropInBay, applyDropInCmd);
    expect(t5Verdict.ok).toBe(false);
    expect(t5Verdict.mismatchTick).toBe(0);
    expect(t5Verdict.reason).toContain("'pick_2' (pilot 0) at tick 0");
  });

  it('verification honours the recorded Doctrine Kit: stripping it from the header diverges at the first checkpoint', () => {
    const kitSpec: LaunchRunSpecV4 = {
      ...LAUNCH_SPEC,
      mode: 'solo',
      weapons: ['wpn_beam', null],
      runKind: 'drop_in',
      startSectorId: 'sec_4_scorched_dune',
      maxSectorIndex: 3,
      doctrineKits: ['kit_beam_arc', null],
      startWeaponLevel: 5,
    };
    /** Stand-in for a system that reads the injected build (module count pays out at tick 3). */
    const stepWithKitBonus: ReplayStepFn = (world, p1, p2) => {
      step(world, p1, p2);
      if (world.tick === 3) world.economy.score += world.players[0].modules.length * 100;
    };
    const recorder = new ReplayRecorder({ ...HEADER, launchSpec: kitSpec });
    const world = createWorldFromReplay(recorder.finalize(0));
    expect(world.players[0].modules).toHaveLength(2); // 10-sector Core S4 par: 2 Modules
    for (const [p1, p2] of INPUTS) {
      recorder.recordTick(p1, p2);
      stepWithKitBonus(world, p1, p2);
      if (world.tick === 3) recorder.recordCheckpoint(3, computeStateHash(world));
    }
    const replay = recorder.finalize(computeStateHash(world));
    expect(world.economy.score).toBe(200); // 10-sector Core S4 par: 2 Modules

    for (const decoded of [decodeReplayJson(encodeReplayJson(replay)), decodeReplayBinary(encodeReplayBinary(replay))]) {
      expect(decoded).toEqual(replay);
      expect(decoded.launchSpec.doctrineKits).toEqual(['kit_beam_arc', null]);
      expect(verifyReplay(decoded, stepWithKitBonus, createWorldFromReplay).ok).toBe(true);
      // Without the recorded kit the rebuilt pilot carries no modules: caught at the tick-3 checkpoint.
      const blind: ReplayFileV4 = { ...decoded, launchSpec: { ...decoded.launchSpec, doctrineKits: [null, null] } };
      const verdict = verifyReplay(blind, stepWithKitBonus, createWorldFromReplay);
      expect(verdict.ok).toBe(false);
      expect(verdict.mismatchTick).toBe(3);
      expect(verdict.expectedHash).toBe(replay.checkpointHashes[0]!.hash);
      // A kit for another plane is ignored at injection (never a modal, never a crash).
      const foreign: ReplayFileV4 = { ...decoded, launchSpec: { ...decoded.launchSpec, doctrineKits: ['kit_flame_napalm', null] } };
      const foreignWorld = createWorldFromReplay(foreign);
      expect([foreignWorld.players[0].upgradeMask, foreignWorld.players[0].modules.length]).toEqual([0, 0]);
    }

    // Malformed kit / snapshot shapes are rejected by the JSON decoder; an out-of-range snapshot level by FSHK.
    const base = buildReplay();
    expect(() => decodeReplayJson(JSON.stringify({ ...base, launchSpec: { ...base.launchSpec, doctrineKits: 'kit_beam_arc' } }))).toThrow(/not a ReplayFileV4/);
    expect(() => decodeReplayJson(JSON.stringify({ ...base, launchSpec: { ...base.launchSpec, doctrineKits: [null] } }))).toThrow(/not a ReplayFileV4/);
    expect(() => decodeReplayJson(JSON.stringify({ ...base, launchSpec: { ...base.launchSpec, practiceSnapshot: [{ weaponId: 'wpn_beam' }, null] } }))).toThrow(/not a ReplayFileV4/);
    expect(() => decodeReplayJson(JSON.stringify({ ...base, launchSpec: { ...base.launchSpec, weapons: ['wpn_spread'] } }))).toThrow(/not a ReplayFileV4/);
    expect(() => decodeReplayJson(JSON.stringify({ ...base, launchSpec: { ...base.launchSpec, startWeaponLevel: 7 } }))).toThrow(/not a ReplayFileV4/);
    expect(() => decodeReplayJson(JSON.stringify({ ...base, launchSpec: { ...base.launchSpec, initialAutofire: [true] } }))).toThrow(/not a ReplayFileV4/);
    const snapSpec: LaunchRunSpecV4 = { ...LAUNCH_SPEC, practiceSnapshot: [{ weaponId: 'wpn_beam', weaponLevel: 6, upgradeMask: 1, modules: [] }, null] };
    const snapBytes = encodeReplayBinary(new ReplayRecorder({ ...HEADER, launchSpec: snapSpec }).finalize(0));
    const snapWeapon: LaunchRunSpecV4 = { ...LAUNCH_SPEC, practiceSnapshot: [null, null] };
    const noSnapBytes = encodeReplayBinary(new ReplayRecorder({ ...HEADER, launchSpec: snapWeapon }).finalize(0));
    // Present flag(1) + str weaponId + u8 weaponLevel + u16 upgradeMask + u8 moduleCount replace the absent flag(1).
    const snapExtra = 1 + 4 + 'wpn_beam'.length + 1 + 2 + 1 - 1;
    expect(snapBytes.length - noSnapBytes.length).toBe(snapExtra);
    // After startWeaponLevel: practicePhase(1) + practiceBossId(1, null) + threatRank(1) + arcadePure(1) + 2 kit slots (2).
    const kitless = weaponLevelOffset(snapWeapon) + 7;
    const snapLevel = kitless + 1 + 4 + 'wpn_beam'.length;
    expect(snapBytes[kitless]).toBe(1);
    expect(snapBytes[snapLevel]).toBe(6);
    const badSnap = snapBytes.slice();
    badSnap[snapLevel] = 7;
    expect(() => decodeReplayBinary(badSnap)).toThrow(/snapshot weaponLevel 7 out of range/);
    expect(decodeReplayBinary(snapBytes)!.launchSpec.practiceSnapshot[0]).toEqual(snapSpec.practiceSnapshot[0]);
  });

  it('rejects malformed binary headers and draft commands', () => {
    const replay = buildReplay();
    const bytes = encodeReplayBinary(replay);
    const weaponLevelOffset_ = weaponLevelOffset(replay.launchSpec);
    expect(bytes[weaponLevelOffset_]).toBe(replay.launchSpec.startWeaponLevel);
    const badLevel = bytes.slice();
    badLevel[weaponLevelOffset_] = 7;
    expect(() => decodeReplayBinary(badLevel)).toThrow(/startWeaponLevel 7/);
    const zeroLevel = bytes.slice();
    zeroLevel[weaponLevelOffset_] = 0;
    expect(() => decodeReplayBinary(zeroLevel)).toThrow(/startWeaponLevel 0/);
    expect(() =>
      encodeReplayBinary({ ...replay, launchSpec: { ...replay.launchSpec, practicePhase: 4 as unknown as 1 } }),
    ).toThrow(/not a ReplayFileV4/);
    const badPhase = bytes.slice();
    badPhase[weaponLevelOffset_ + 1] = 4;
    expect(() => decodeReplayBinary(badPhase)).toThrow(/practicePhase 4 out of range/);

    const noP2 = encodeReplayBinary({ ...replay, launchSpec: { ...replay.launchSpec, mode: 'solo', weapons: ['wpn_spread', null] } });
    noP2[16] = 1; // Corrupt a solo header into co-op without adding a second weapon.
    expect(() => decodeReplayBinary(noP2)).toThrow(/coop launch without a P2 weapon/);
    expect(() =>
      encodeReplayBinary({ ...replay, launchSpec: { ...replay.launchSpec, runKind: 'patrol' as unknown as 'campaign' } }),
    ).toThrow(/not a ReplayFileV4/);
    const badKind = bytes.slice();
    badKind[18] = 9;
    expect(() => decodeReplayBinary(badKind)).toThrow(/unknown launch mode/);
    const unknownMode = bytes.slice();
    unknownMode[16] = 7;
    expect(() => decodeReplayBinary(unknownMode)).toThrow(/unknown launch mode/);

    // Non-monotonic checkpoints are rejected by both codecs (and by binary decoder on corrupted bytes).
    const badCp: ReplayFileV4 = { ...replay, checkpointHashes: [{ tick: 3, hash: 1 }, { tick: 0, hash: 1 }] };
    expect(() => decodeReplayJson(JSON.stringify(badCp))).toThrow(/not a ReplayFileV4/);
    expect(() => encodeReplayBinary(badCp)).toThrow(/strictly monotonic/);
    const cpBytes = encodeReplayBinary({
      ...replay,
      checkpointHashes: [{ tick: 1, hash: 1 }, { tick: 3, hash: 1 }],
    });
    const nonMonoBytes = cpBytes.slice();
    // Tail layout: cp[0](tick u32, hash u32), cp[1](tick u32, hash u32), finalStateHash(u32).
    // Overwrite cp[0].tick = 3, cp[1].tick = 0 (big-endian).
    new DataView(nonMonoBytes.buffer, nonMonoBytes.byteOffset).setUint32(nonMonoBytes.length - 20, 3);
    new DataView(nonMonoBytes.buffer, nonMonoBytes.byteOffset).setUint32(nonMonoBytes.length - 12, 0);
    expect(() => decodeReplayBinary(nonMonoBytes)).toThrow(/strictly monotonic/);
    const lateCp: ReplayFileV4 = { ...replay, checkpointHashes: [{ tick: INPUTS.length + 1, hash: 1 }] };
    expect(() => encodeReplayBinary(lateCp)).toThrow(/strictly monotonic/);
    const lateBytes = encodeReplayBinary({ ...replay, checkpointHashes: [{ tick: 1, hash: 1 }] });
    new DataView(lateBytes.buffer, lateBytes.byteOffset).setUint32(lateBytes.length - 12, INPUTS.length + 1);
    expect(() => decodeReplayBinary(lateBytes)).toThrow(/strictly monotonic/);

    // A lone draft command is the last record before checkpointCount(4) + finalStateHash(4): atTick(4) + pilot(1) + action(1).
    const lone = new ReplayRecorder(HEADER);
    lone.recordDraftCommand(DRAFT_CMD);
    const cmdBytes = encodeReplayBinary(lone.finalize(0));
    cmdBytes[cmdBytes.length - 9] = 0xff;
    expect(() => decodeReplayBinary(cmdBytes)).toThrow(/unknown draft action at command 0/);
    const badPilot = encodeReplayBinary(lone.finalize(0));
    badPilot[badPilot.length - 10] = 2;
    expect(() => decodeReplayBinary(badPilot)).toThrow(/invalid pilot 2 at command 0/);
    // A command past the end of the replay is out of range for the checkpoint stream as well.
    const beyond = new ReplayRecorder(HEADER);
    beyond.recordTick(0, 0);
    beyond.recordDraftCommand({ ...DRAFT_CMD, atTick: 2 });
    expect(() => decodeReplayBinary(encodeReplayBinary(beyond.finalize(0)))).not.toThrow();
    expect(() => decodeReplayJson(encodeReplayJson(beyond.finalize(0)))).not.toThrow();
    expect(verifyReplay(beyond.finalize(0), step, createWorldFromReplay, applyDraft).ok).toBe(false);
  });

  it('verifies a faithful replay and detects tampering', () => {
    const replay = buildReplay();
    const ok = verifyReplay(replay, step, createWorldFromReplay, applyDraft);
    expect(ok).toEqual({ ok: true, mismatchTick: -1, expectedHash: replay.finalStateHash, actualHash: replay.finalStateHash });
    expect(() => verifyReplay(replay, step, createWorldFromReplay)).not.toThrow();

    const midTickInput = replay.inputs.map((v, i) => (i === 2 ? (v ^ INPUT_BIT.RIGHT) & 0xffff : v));
    const mid = verifyReplay({ ...replay, inputs: midTickInput }, step, createWorldFromReplay, applyDraft);
    expect(mid.ok).toBe(false);
    expect(mid.mismatchTick).toBe(3);
    expect(mid.expectedHash).toBe(replay.checkpointHashes[1]!.hash);
    expect(mid.actualHash).not.toBe(mid.expectedHash);

    const lastTickInput = replay.inputs.map((v, i) => (i === 2 * INPUTS.length - 1 ? (v ^ INPUT_BIT.UP) & 0xffff : v));
    const late = verifyReplay({ ...replay, inputs: lastTickInput }, step, createWorldFromReplay, applyDraft);
    expect(late.ok).toBe(false);
    expect(late.mismatchTick).toBe(INPUTS.length);
    expect(late.expectedHash).toBe(replay.finalStateHash);

    const wrongCommand = verifyReplay({ ...replay, draftCommands: [{ ...DRAFT_CMD, action: 'pick_0' }] }, step, createWorldFromReplay, applyDraft);
    expect(wrongCommand.ok).toBe(false);
    expect(wrongCommand.mismatchTick).toBe(3);

    const noDraftFn = verifyReplay(replay, step, createWorldFromReplay);
    expect(noDraftFn.ok).toBe(false);
    expect(noDraftFn.mismatchTick).toBe(2);
    expect(noDraftFn.reason).toContain('no handler');

    const wrongSeed = verifyReplay({ ...replay, launchSpec: { ...replay.launchSpec, seed: 99 } }, step, createWorldFromReplay, applyDraft);
    expect(wrongSeed.ok).toBe(false);
    expect(wrongSeed.mismatchTick).toBe(0);
    expect(wrongSeed.expectedHash).toBe(replay.checkpointHashes[0]!.hash);

    const wrongContent = verifyReplay({ ...replay, contentHash: replay.contentHash ^ 1 }, step, createWorldFromReplay, applyDraft);
    expect(wrongContent.ok).toBe(false);
    expect(wrongContent.mismatchTick).toBe(0);

    const wrongSchema = verifyReplay({ ...replay, simSchemaVersion: 5 as unknown as 10 }, step, createWorldFromReplay, applyDraft);
    expect(wrongSchema.ok).toBe(false);
    expect(wrongSchema.mismatchTick).toBe(0);

    // A forged checkpoint hash is caught at exactly that checkpoint.
    const forgedCp = verifyReplay(
      { ...replay, checkpointHashes: replay.checkpointHashes.map((c, i) => (i === 0 ? { ...c, hash: (c.hash ^ 1) >>> 0 } : c)) },
      step,
      createWorldFromReplay,
      applyDraft,
    );
    expect(forgedCp.ok).toBe(false);
    expect(forgedCp.mismatchTick).toBe(0);
    expect(forgedCp.actualHash).toBe(replay.checkpointHashes[0]!.hash);
  });
});

describe('resuming a checkpoint', () => {
  /** A live world with something in every pool a checkpoint can carry. */
  function resumable(): WorldState {
    const world = makeWorld();
    world.pools.enemies[allocEnemy(world)]!.enemyId = 'enemy_scout_fighter';
    world.pools.enemies[allocEnemy(world)]!.enemyId = 'enemy_scout_fighter';
    allocEnemyBullet(world);
    allocEnemyBullet(world);
    world.pools.playerShots[allocPlayerShot(world)]!.weaponId = 'wpn_spread';
    allocPickup(world);
    allocHazard(world);
    return world;
  }

  /** What the app hands over: the checkpoint after a JSON round trip. */
  const resumed = (world: WorldState): WorldState => deserializeWorldState(JSON.parse(JSON.stringify(serializeWorldState(world))));

  it('accepts a valid checkpoint, mid-fight or inside an open Refit Bay, and never changes it', () => {
    const playing = resumed(resumable());
    const inBay = resumable();
    expect(openSectorRefitOffer(inBay, CONTENT_REGISTRY, 0)).toBe(true);
    for (const world of [playing, resumed(inBay)]) {
      const before = computeStateHash(world);
      expect(() => validateResumedWorld(world, CONTENT_REGISTRY)).not.toThrow();
      expect(computeStateHash(world)).toBe(before);
    }
  });

  it('keeps a Refit Bay whose other pilot already finished or sat it out', () => {
    for (const benched of [false, true]) {
      const world = resumable();
      if (benched) world.players[1].status = 'SittingOut';
      expect(openSectorRefitOffer(world, CONTENT_REGISTRY, 0)).toBe(true);
      const partner = world.refitOffer.pilots[1];
      if (benched) expect(partner.slotQueue).toHaveLength(0);
      else partner.slotIndex = partner.slotQueue.length;
      expect(() => validateResumedWorld(resumed(world), CONTENT_REGISTRY)).not.toThrow();
    }
  });

  /** Opens the bay, then marks the listed pilots' queues as consumed. */
  const openBay = (w: WorldState, ...finished: readonly (0 | 1)[]): void => {
    expect(openSectorRefitOffer(w, CONTENT_REGISTRY, 0)).toBe(true);
    for (const pilot of finished) w.refitOffer.pilots[pilot].slotIndex = w.refitOffer.pilots[pilot].slotQueue.length;
  };
  const liveEnemies = (w: WorldState) => w.pools.enemies.filter((e) => e.active);
  const liveBullets = (w: WorldState) => w.pools.enemyBullets.filter((b) => b.active);
  it.each<[string, (w: WorldState) => void, RegExp]>([
    ['an unknown weapon', (w) => void (w.players[0].weaponId = 'wpn_missing' as WeaponId), /unknown pilot 0 weapon 'wpn_missing'/],
    ['an inherited weapon name', (w) => void (w.players[1].weaponId = 'toString' as WeaponId), /unknown pilot 1 weapon 'toString'/],
    ['an unknown module', (w) => void w.players[0].modules.push('sys_missing' as never), /unknown pilot 0 module/],
    ['an unknown enemy', (w) => void (liveEnemies(w)[0]!.enemyId = 'enemy_missing' as never), /unknown enemy/],
    ['an unknown boss', (w) => void (w.boss.bossId = 'boss_missing' as never), /unknown boss/],
    ['an unknown sector', (w) => void (w.timeline.sectorId = 'sec_missing' as CampaignSectorId), /sector/],
    ['a sector that is not at its index', (w) => void (w.timeline.sectorIndex = 3), /is not sector 3/],
    ['a sector index past the campaign', (w) => void (w.timeline.sectorIndex = 99), /sector index 99 is outside/],
    ['a segment index past the stage', (w) => void (w.timeline.segmentIndex = 999), /segment index 999 is outside/],
    ['a Refit phase without an offer', (w) => void (w.phase = 'RefitOffer'), /refitOffer\.active = false/],
    ['a Refit offer with empty queues', (w) => { w.phase = 'RefitOffer'; w.refitOffer.active = true; }, /no slot left/],
    ['a Refit offer both pilots finished', (w) => openBay(w, 0, 1), /no slot left/],
    ['a Refit offer only an inactive pilot can finish', (w) => { openBay(w, 0); w.players[1].active = false; }, /pilot 1 cannot finish/],
    ['a Refit offer waiting on an eliminated partner', (w) => { openBay(w); w.players[1].status = 'Eliminated'; }, /pilot 1 cannot finish/],
    ['a terminal phase', (w) => void (w.phase = 'GameOver'), /cannot be resumed/],
    ['a weapon level past the cap', (w) => void (w.players[0].weaponLevel = 9 as never), /weapon level 9 is outside/],
    ['a bullet cursor outside the pool', (w) => void (w.bulletAllocCursor = MAX_ENEMY_BULLETS), /bullet alloc cursor/],
    ['two enemies sharing a uid', (w) => void (liveEnemies(w)[1]!.uid = liveEnemies(w)[0]!.uid), /live enemy reuses uid/],
    ['two bullets sharing a uid', (w) => void (liveBullets(w)[1]!.uid = liveBullets(w)[0]!.uid), /live enemy bullet reuses uid/],
    ['a bullet and an enemy sharing a uid', (w) => void (liveEnemies(w)[0]!.uid = liveBullets(w)[0]!.uid), /reuses uid/],
    ['a stale nextUid', (w) => void (w.nextUid = Math.max(...liveEnemies(w).map((e) => e.uid))), /nextUid \d+ is not above/],
  ])('refuses %s', (_label, corrupt, message) => {
    const world = resumable();
    corrupt(world);
    const loaded = resumed(world);
    expect(() => validateResumedWorld(loaded, CONTENT_REGISTRY)).toThrow(message);
  });

  it('a checkpoint without formations restores idle squadrons, never the ones of the world being overwritten', () => {
    const snapshot = cloneWorldState(makeWorld());
    const idle = structuredClone(snapshot.timeline.formations);
    delete (snapshot.timeline as { formations?: unknown }).formations;
    const world = makeWorld();
    for (const slot of world.timeline.formations) poison(slot);
    expect(world.timeline.formations).not.toEqual(idle);
    restoreWorldState(world, snapshot);
    expect(world.timeline.formations).toEqual(idle);
  });

  it('an in-place restore forgets the takeoff lock of the overwritten timeline', () => {
    const world = makeWorld();
    const p = world.players[0];
    p.status = 'Alive';
    p.prevInputMask = INPUT_BIT.FOCUS;
    world.timeline.takeoffTicksRemaining = 0;
    const snapshot = cloneWorldState(world);
    expect(isPilotFocused(world, p)).toBe(true);
    // Step 2 runs under the takeoff lock on this very tick, then the checkpoint is restored over it.
    world.timeline.takeoffTicksRemaining = 1;
    stepPlayerMovement(world, [0, 0]);
    restoreWorldState(world, snapshot);
    expect(isPilotFocused(world, world.players[0])).toBe(true);
  });
});

describe('enemy-bullet scans skip idle slots', () => {
  it('nextLiveBullet treats a negative start as 0', () => {
    const { enemyBullets: pool } = createPools();
    expect(nextLiveBullet(pool, -5)).toBe(pool.length);
    pool[3]!.active = true;
    for (const from of [-1, -40, 0]) expect(nextLiveBullet(pool, from), String(from)).toBe(3);
  });

  it.each<readonly [WeaponId, WeaponId]>([
    ['wpn_spread', 'wpn_flame'],
    ['wpn_beam', 'wpn_chakram'],
    ['wpn_seeker', 'wpn_flamer'],
  ])('live combat, a boss timeout and the stage hand-over never read an idle slot (%s + %s)', (w1, w2) => {
    const world = createWorldState({
      contentHash: CONTENT_HASH, runSeed: 7, mode: 'coop', sectorId: 'sec_1_emerald_foothills', sectorIndex: 0, registry: CONTENT_REGISTRY,
      weapons: [w1, w2], startWeaponLevel: 6, initialAutofire: [true, true],
    });
    world.timeline.takeoffTicksRemaining = 0;
    for (const p of world.players) {
      p.iFrames = 100_000;
      p.upgradeMask = 0b011_111_000;
    }
    for (let i = 0; i < 4; i++) {
      const b = world.pools.enemyBullets[allocEnemyBullet(world)]!;
      b.x = (20 + 40 * i) * 256;
      b.y = 60 * 256;
      b.maxAgeTicks = 6_000;
      b.ordnanceKind = i === 0 ? 'mine' : 'none';
    }
    const trapped = MAX_ENEMY_BULLETS - 1;
    Object.defineProperty(world.pools.enemyBullets, trapped, { get() { throw new Error('read an idle bullet slot'); } });
    expect(() => validateResumedWorld(world, CONTENT_REGISTRY)).not.toThrow();
    // Every per-tick reader: slow fields, shots, enemy AI, bullet motion, bombs, collisions, damage, transitions.
    const run = (ticks: number, bombAt = -1): void => {
      for (let t = 0; t < ticks; t++) {
        stepWorld(world, INPUT_BIT.FIRE | INPUT_BIT.FOCUS | (t === bombAt ? INPUT_BIT.BOMB : 0), INPUT_BIT.FIRE, CONTENT_REGISTRY, { maxSectorIndex: 1 });
      }
    };
    run(60, 5);
    spawnBoss(world, 'boss_s1_colossus', CONTENT_REGISTRY);
    world.boss.entryRemainingTicks = 0;
    run(60);
    world.boss.elapsedTicks = CONTENT_REGISTRY.bosses.boss_s1_colossus.timeoutTicks - 1;
    run(20);
    expect(world.boss.timedOut).toBe(true);
    world.timeline.sectorClearGraceTicks = 1;
    run(1);
    expect(world.timeline.sectorId).toBe('sec_2_azure_armada');
  });

  it('the free cursor still wraps past the end of the pool', () => {
    const world = makeWorld();
    world.bulletAllocCursor = MAX_ENEMY_BULLETS - 1;
    expect(allocEnemyBullet(world)).toBe(MAX_ENEMY_BULLETS - 1);
    expect(allocEnemyBullet(world)).toBe(0);
    expect(allocEnemyBullet(world)).toBe(1);
  });
});
