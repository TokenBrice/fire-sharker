/**
 * Step A2c: sim state pools, zero-alloc event ring, schema-driven WorldState and replay codec.
 */
import { describe, expect, it } from 'vitest';
import { createDefaultMirrorRanks } from '@content/mirror';
import { CONTENT_REGISTRY } from '@content/registry';
import type { RetrofitCommand } from '@content/saveTypes';
import { DEFAULT_RUN_RULES, type AirframeId, type BlueprintId, type BossId, type ResolvedPilotLoadout, type RunRules } from '@content/types';
import { applyRetrofitCommand, openRetrofitOffer } from '@sim/systems/progression';
import { DEFAULT_RESOLVED_LOADOUT_EXTRAS } from './helpers/testRegistry';
import {
  BOSS_RESERVED_SLOTS,
  MAX_ENEMIES,
  MAX_ENEMY_BULLETS,
  MAX_EVENTS_PER_TICK,
  MAX_HAZARDS,
  MAX_PICKUPS,
  MAX_PLAYER_SHOTS,
  SIM_SCHEMA_VERSION,
} from '@sim/constants';
import { nextU32 } from '@sim/math/rng';
import {
  ReplayRecorder,
  decodeReplayBinary,
  decodeReplayJson,
  encodeReplayBinary,
  encodeReplayJson,
  verifyReplay,
  type ReplayFileV3,
  type ReplayStepFn,
} from '@sim/replay';
import {
  ENEMY_BULLET_DEFAULTS,
  ENEMY_DEFAULTS,
  HAZARD_DEFAULTS,
  PICKUP_DEFAULTS,
  PLAYER_SHOT_DEFAULTS,
  allocBossEnemy,
  allocEnemy,
  allocEnemyBullet,
  allocHazard,
  allocPickup,
  allocPlayerShot,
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
  type WorldState,
} from '@sim/state/world';

const LOADOUT: ResolvedPilotLoadout = {
  ...DEFAULT_RESOLVED_LOADOUT_EXTRAS,
  airframeId: 'chassis_balanced',
  primaryWeaponId: 'wpn_spread',
  primaryEvolutionId: 'evol_spread_flak',
  secondaryWeaponId: 'wpn_beam',
  secondaryEvolutionId: null,
  shieldCore: { moduleId: 'mod_shield_graze_siphon', tier: 'standard' },
  wingman: null,
  ordnance: { moduleId: 'mod_ord_salvage_emp', tier: 'military' },
  avionics: null,
  weaponMasteryBps: 500,
  verticalDpsBonusBps: 0,
  capacitorRateBonusBps: 1000,
  maxShieldCharges: 2,
  startingBombs: 3,
  maxBombs: 5,
  moveSpeedFx: 640,
  focusSpeedFx: 256,
  swapRampTicks: 15,
  avionicsCooldownTicks: 600,
  bombBossDamageCapSub: 60_000,
  empBulletCap: 50,
  shatterLockoutTicks: 180,
  flags: 0x3c,
};

function makeWorld(): WorldState {
  return createWorldState({
    contentHash: 0xdead_beef,
    runSeed: 12_345,
    mode: 'coop',
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    loadouts: [LOADOUT, LOADOUT],
    startWeaponLevel: 2,
    initialAutofire: [true, false],
    initialRerolls: [2, 1],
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
  });
});

function populate(world: WorldState): void {
  const bullet = world.pools.enemyBullets[allocEnemyBullet(world)]!;
  bullet.x = 1_000;
  bullet.vx = -64;
  bullet.shape = 'needle';
  bullet.grazedMask = 3;
  bullet.maxAgeTicks = 600;
  const shot = world.pools.playerShots[allocPlayerShot(world)]!;
  shot.pilot = 1;
  shot.weaponId = 'wpn_flame';
  shot.evolutionId = 'evol_flame_napalm';
  shot.hitUids.push(11, 12);
  const enemy = world.pools.enemies[allocEnemy(world)]!;
  enemy.enemyId = 'enemy_light_tank';
  enemy.attackTimers.push(30, 45);
  enemy.burnTicks = 90;
  const bossPart = world.pools.enemies[allocBossEnemy(world)]!;
  bossPart.bossPartId = 'boss_s1_colossus_turret_fl';
  bossPart.layer = 'air';
  world.pools.pickups[allocPickup(world)]!.magnetizedBy = 1;
  world.pools.hazards[allocHazard(world)]!.kind = 'swap_shockwave';
  world.pools.hazards[allocHazard(world)]!.remainingTicks = 20;
  freeSlot(world.pools.hazards, 0);
  world.tick = 77;
  world.economy.score = 123_456;
  world.economy.bankedRewards.blueprintFragmentProgress['bp_mod_wing_point_defense'] = 2;
  world.economy.bankedRewards.newBlueprints.push('bp_evol_beam_arc');
  world.timeline.totalScrollPxFx = 9_999;
  world.timeline.segmentKind = 'elastic_transit';
  world.players[0].x += 100;
  world.players[0].stats.grazes = 5;
  world.players[0].retrofits.push('rf_armor_breaker');
  world.players[0].chillTicks = 30;
  world.players[0].chillCdAccumBps = 2_000;
  world.players[0].flamerTick = 9;
  world.players[0].flamerVolleyCounter = 3;
  world.players[0].surplusPCount = 2;
  world.players[0].boons.push({ boonId: 'boon_inferno_cinder_shots', rarity: 'rare', rank: 2 });
  world.players[0].hammers.push({ weaponId: 'wpn_spread', hammerId: 'ham1_spread_flak' });
  world.players[0].pendingTempestRefill = true;
  world.players[0].shatterWindowTicks = [10, 20];
  world.players[0].beamGrazeCooldowns.push({ beamId: 3, expiresTick: 40 });
  world.players[0].beacon.active = true;
  world.players[1].loadout = { ...LOADOUT, primaryEvolutionId: null };
  world.retrofitOffer = {
    active: true,
    pickIndex: 1,
    pendingDrafts: 0,
    draftTotal: 1,
    sharedRerollsRemaining: 1,
    options: [['rf_armor_breaker', 'rf_medal_magnet'], ['rf_bomb_shrapnel']],
    confirmed: [true, false],
    rerollCounts: [1, 0],
    chosen: ['rf_armor_breaker', null],
    draftKind: 'hammer_1',
    pendingQueue: ['boon'],
    draftOptions: [
      [
        {
          kind: 'hammer_1',
          id: 'ham1_spread_flak',
          rarity: 'common',
          sponsorId: null,
          weaponId: 'wpn_spread',
          nextRank: 1,
        },
      ],
      [],
    ],
    isBossDraft: true,
  };
  world.boss.bossId = 'boss_s1_colossus';
  world.boss.attackTimers.push(5);
  world.boss.enrageVariant = 1;
  world.boss.windForceFx = -64;
  world.boss.windTelegraphTicks = 12;
  world.boss.windActiveTicks = 90;
  world.boss.windCycleTick = 140;
  world.boss.coopSoloRescaled = true;
  world.boss.summonTimers.push(180);
  world.boss.summonSalvagePaid = 45;
  world.boss.shutterCycleTick = 60;
  nextU32(world.simRng);
  nextU32(world.lootRng);
}

describe('WorldState schema', () => {
  it('clone → mutate → restore is bit-identical by state hash', () => {
    const world = makeWorld();
    populate(world);
    const hash = computeStateHash(world);
    const snapshot = cloneWorldState(world);
    expect(computeStateHash(snapshot)).toBe(hash);
    expect(serializeWorldState(snapshot)).toEqual(serializeWorldState(world));
    expect(snapshot.pools.enemyBullets[0]).not.toBe(world.pools.enemyBullets[0]);

    world.tick += 1;
    world.players[0].stats.grazes += 1;
    world.economy.score += 1;
    freeSlot(world.pools.enemyBullets, 0);
    expect(computeStateHash(world)).not.toBe(hash);

    const poolsRef = world.pools;
    const playersRef = world.players[0];
    restoreWorldState(world, snapshot);
    expect(world.pools).toBe(poolsRef);
    expect(world.players[0]).toBe(playersRef);
    expect(computeStateHash(world)).toBe(hash);
    expect(serializeWorldState(world)).toEqual(serializeWorldState(snapshot));
  });

  it('serializes to plain JSON and back with an identical hash', () => {
    const world = makeWorld();
    populate(world);
    const data = serializeWorldState(world);
    const json = JSON.parse(JSON.stringify(data)) as unknown;
    const restored = deserializeWorldState(json);
    expect(computeStateHash(restored)).toBe(computeStateHash(world));
    expect(serializeWorldState(restored)).toEqual(data);
    const serializedPools = (data as { pools: Record<string, unknown> }).pools;
    expect((serializedPools['enemyBullets'] as unknown[]).length).toBe(1);
    expect((serializedPools['hazards'] as unknown[]).length).toBe(1);
    expect(() => deserializeWorldState({ schemaVersion: 999 })).toThrow();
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
      (w) => void (w.nextUid += 1),
      (w) => void (w.bulletAllocCursor = (w.bulletAllocCursor + 1) % MAX_ENEMY_BULLETS),
      (w) => void (w.bulletHighWater += 1),
      (w) => void (w.phase = 'SectorClear'),
      (w) => void (w.simRng.state ^= 1),
      (w) => void (w.lootRng.state ^= 1),
      (w) => void (w.players[1].lives -= 1),
      (w) => void (w.players[1].beacon.remainingTicks += 1),
      (w) => void (w.players[1].stats.deaths += 1),
      (w) => void (w.players[1].retrofits.push('rf_medal_magnet')),
      (w) => void (w.boss.hazardTicks += 1),
      (w) => void (w.boss.attackTimers.push(9)),
      (w) => void (w.timeline.spawnCursor += 1),
      (w) => void (w.economy.currentSectorXp += 1),
      (w) => void (w.economy.bankedRewards.blueprintFragmentProgress['bp_evol_beam_arc'] = 1),
      (w) => void (w.retrofitOffer.rerollCounts[1] += 1),
      (w) => void (w.pools.enemyBullets[0]!.grazedMask ^= 2),
      (w) => void (w.pools.playerShots[0]!.hitUids.push(99)),
      (w) => void (w.pools.enemies[BOSS_RESERVED_SLOTS]!.burnTicks += 1),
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
/* Replay                                                               */
/* ------------------------------------------------------------------ */

const HEADER = {
  simSchemaVersion: SIM_SCHEMA_VERSION,
  contentHash: 0xdead_beef,
  runSeed: 0x1234_5678,
  mode: 'coop',
  sectorStart: 'sec_1_emerald_foothills',
  finalSectorIndex: 0,
  startSegmentIndex: 0,
  practicePhase: 1 as const,
  rules: DEFAULT_RUN_RULES,
  startWeaponLevel: 1 as const,
  initialAutofire: [true, false] as const,
  initialRerolls: 1,
  loadouts: [LOADOUT, LOADOUT] as const,
} as const;

const INPUTS: readonly (readonly [number, number])[] = [
  [INPUT_BIT.RIGHT | INPUT_BIT.FIRE, 0],
  [INPUT_BIT.RIGHT | INPUT_BIT.FOCUS, INPUT_BIT.LEFT],
  [INPUT_BIT.BOMB, INPUT_BIT.UP | INPUT_BIT.FIRE],
  [0, 0],
  [INPUT_BIT.SWAP, 0],
  [0, INPUT_BIT.RIGHT | INPUT_BIT.FIRE],
];

const RETROFIT_CMD: RetrofitCommand = { atTick: 2, pilot: 1, action: 'reroll' };

function createWorldFromReplay(replay: ReplayFileV3): WorldState {
  return createWorldState({
    contentHash: replay.contentHash,
    runSeed: replay.runSeed,
    mode: replay.mode,
    sectorId: replay.sectorStart,
    sectorIndex: replay.finalSectorIndex,
    loadouts: [replay.loadouts[0], replay.loadouts[1]],
    startWeaponLevel: replay.startWeaponLevel,
    initialAutofire: [replay.initialAutofire[0], replay.initialAutofire[1]],
    initialRerolls: replay.initialRerolls,
    rules: replay.rules,
  });
}

/** Tiny deterministic stand-in for the real simulation step. */
function step(world: WorldState, p1Mask: number, p2Mask: number): void {
  clearEvents(world.events);
  world.tick += 1;
  const pilots: readonly [0 | 1, number][] = [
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
      const shot = world.pools.playerShots[allocPlayerShot(world)]!;
      shot.pilot = pilot;
      shot.x = pl.x;
    }
    if (mask & INPUT_BIT.BOMB) {
      pl.bombs -= 1;
      pushEvent(world.events, 'bomb_launched', world.tick, pilot);
      allocHazard(world);
    }
    if (mask & INPUT_BIT.SWAP) {
      pl.activeWeaponSlot = pl.activeWeaponSlot === 0 ? 1 : 0;
      pl.swapRampTicksRemaining = 15;
    }
  }
  world.timeline.totalScrollPxFx += world.timeline.scrollSpeedFx;
  nextU32(world.simRng);
}

function applyRetrofit(world: WorldState, cmd: RetrofitCommand): void {
  const pl = world.players[cmd.pilot];
  if (cmd.action === 'reroll') pl.retrofitRerollsRemaining -= 1;
  else pl.retrofits.push('rf_medal_magnet');
}

function buildReplay(): ReplayFileV3 {
  const recorder = new ReplayRecorder(HEADER);
  const world = createWorldFromReplay({ ...HEADER, formatVersion: 3, mirrorRanks: createDefaultMirrorRanks(), alreadyUnlockedBlueprints: [], inputs: [], retrofitCommands: [], checkpointHashes: [], finalStateHash: 0 });
  recorder.recordCheckpoint(0, computeStateHash(world));
  for (let t = 0; t < INPUTS.length; t++) {
    if (t === 2) {
      recorder.recordRetrofitCommand(RETROFIT_CMD);
      applyRetrofit(world, RETROFIT_CMD);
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

describe('replay codec', () => {
  it('records ticks, retrofit commands and checkpoints', () => {
    const replay = buildReplay();
    expect(replay.formatVersion).toBe(3);
    expect(replay.inputs).toHaveLength(2 * INPUTS.length);
    expect(replay.inputs.slice(0, 2)).toEqual([INPUTS[0]![0], INPUTS[0]![1]]);
    expect(replay.retrofitCommands).toEqual([RETROFIT_CMD]);
    expect(replay.checkpointHashes.map((c) => c.tick)).toEqual([0, 3, INPUTS.length]);
    expect(replay.runSeed).toBe(0x1234_5678);
    expect(new ReplayRecorder({ ...HEADER, runSeed: -1 }).finalize(0).runSeed).toBe(0xffff_ffff);
  });

  it('round-trips JSON and explicitly rejects ReplayFileV1 and ReplayFileV2', () => {
    const replay = buildReplay();
    const json = encodeReplayJson(replay);
    expect(json).toContain('"formatVersion":3');
    expect(decodeReplayJson(json)).toEqual(replay);
    expect(() => decodeReplayJson('{"formatVersion":1}')).toThrow(/ReplayFileV1/);
    expect(() => decodeReplayJson('{"formatVersion":2}')).toThrow(/ReplayFileV2/);
    expect(() => decodeReplayJson('{"formatVersion":4}')).toThrow(/ReplayFileV3/);
  });

  it('round-trips the hand-rolled FSHK binary container and rejects V1 and V2', () => {
    const replay = buildReplay();
    const bytes = encodeReplayBinary(replay);
    expect(Array.from(bytes.subarray(0, 4))).toEqual([0x46, 0x53, 0x48, 0x4b]);
    expect(decodeReplayBinary(bytes)).toEqual(replay);
    expect(decodeReplayBinary(bytes)!.loadouts[1]).toEqual(LOADOUT);

    // Explicit V1 and V2 rejection in FSHK binary container.
    const v1Bytes = bytes.slice();
    v1Bytes[4] = 1;
    v1Bytes[5] = 0;
    expect(() => decodeReplayBinary(v1Bytes)).toThrow(/ReplayFileV1/);
    const v2Bytes = bytes.slice();
    v2Bytes[4] = 2;
    v2Bytes[5] = 0;
    expect(() => decodeReplayBinary(v2Bytes)).toThrow(/ReplayFileV2/);

    const unicode: ResolvedPilotLoadout = { ...LOADOUT, airframeId: 'châssis_✈_balanced' as AirframeId };
    const solo = new ReplayRecorder({ ...HEADER, mode: 'solo', loadouts: [unicode, null] }).finalize(0);
    expect(decodeReplayBinary(encodeReplayBinary(solo))).toEqual(solo);
    expect(decodeReplayBinary(encodeReplayBinary(solo))!.loadouts[1]).toBeNull();

    const tampered = bytes.slice();
    tampered[0] = 0x58;
    expect(() => decodeReplayBinary(tampered)).toThrow(/magic/);
    expect(() => decodeReplayBinary(bytes.subarray(0, bytes.length - 1))).toThrow(/truncated/);
    expect(() => decodeReplayBinary(new Uint8Array([...bytes, 0]))).toThrow(/trailing/);
  });

  it('round-trips Phase-3 Boss Practice and 4 ordered tick-0 co-op Drop-In drafts through JSON + FSHK and rejects invalid commands', () => {
    const practiceRules: RunRules = {
      ...DEFAULT_RUN_RULES,
      kind: 'boss_practice',
      startSegmentIndex: 7,
      practicePhase: 3,
      rewardRateBps: 0,
      rewardsEnabled: false,
      fragmentsEnabled: false,
      fullClearEligible: false,
    };
    const practiceRec = new ReplayRecorder({
      ...HEADER,
      mode: 'solo',
      loadouts: [LOADOUT, null],
      startSegmentIndex: 7,
      practicePhase: 3,
      rules: practiceRules,
      startWeaponLevel: 3,
      initialRerolls: 0,
    });
    practiceRec.recordTick(INPUT_BIT.FIRE, 0);
    const practiceReplay = practiceRec.finalize(0x1122_3344);
    expect(decodeReplayJson(encodeReplayJson(practiceReplay))).toEqual(practiceReplay);
    expect(decodeReplayBinary(encodeReplayBinary(practiceReplay))).toEqual(practiceReplay);
    expect(decodeReplayBinary(encodeReplayBinary(practiceReplay)).practicePhase).toBe(3);
    expect(decodeReplayBinary(encodeReplayBinary(practiceReplay)).startSegmentIndex).toBe(7);

    // Real 4-draft tick-0 co-op Drop-In offer verification + rejected-command failure check.
    const dropInRules: RunRules = {
      ...DEFAULT_RUN_RULES,
      kind: 'drop_in',
      startSectorIndex: 4,
      maxWeaponLevel: 3,
      rewardRateBps: 5_000,
      fragmentsEnabled: false,
      fullClearEligible: false,
      armedContractId: 'contract_ghost_flight',
    };
    const createDropInWorld = (file: ReplayFileV3): WorldState => {
      const w = createWorldFromReplay(file);
      w.retrofitOffer.pendingDrafts = 4;
      w.retrofitOffer.draftTotal = 4;
      openRetrofitOffer(w, CONTENT_REGISTRY);
      return w;
    };
    const applyDropInCmd = (w: WorldState, cmd: RetrofitCommand): boolean =>
      applyRetrofitCommand(w, cmd, CONTENT_REGISTRY);

    const dropInHeader = {
      ...HEADER,
      mode: 'coop' as const,
      rules: dropInRules,
      startWeaponLevel: 3 as const,
      initialRerolls: 1,
    };
    const untouchedWorld = createDropInWorld({
      ...dropInHeader,
      formatVersion: 3,
      mirrorRanks: createDefaultMirrorRanks(),
      alreadyUnlockedBlueprints: [],
      inputs: [],
      retrofitCommands: [],
      checkpointHashes: [],
      finalStateHash: 0,
    });
    step(untouchedWorld, 0, 0);
    const untouchedHash = computeStateHash(untouchedWorld);

    const liveWorld = createDropInWorld({
      ...dropInHeader,
      formatVersion: 3,
      mirrorRanks: createDefaultMirrorRanks(),
      alreadyUnlockedBlueprints: [],
      inputs: [],
      retrofitCommands: [],
      checkpointHashes: [],
      finalStateHash: 0,
    });
    const dropInRec = new ReplayRecorder(dropInHeader);
    const tickZeroDrafts: readonly RetrofitCommand[] = [
      { atTick: 0, pilot: 0, action: 'pick_0' },
      { atTick: 0, pilot: 1, action: 'pick_1' },
      { atTick: 0, pilot: 0, action: 'pick_2' },
      { atTick: 0, pilot: 1, action: 'pick_0' },
      { atTick: 0, pilot: 0, action: 'reroll' },
      { atTick: 0, pilot: 0, action: 'pick_1' },
      { atTick: 0, pilot: 1, action: 'pick_2' },
      { atTick: 0, pilot: 0, action: 'pick_0' },
      { atTick: 0, pilot: 1, action: 'pick_1' },
    ];
    for (const cmd of tickZeroDrafts) {
      expect(applyDropInCmd(liveWorld, cmd), `cmd ${cmd.pilot}:${cmd.action}`).toBe(true);
      dropInRec.recordRetrofitCommand(cmd);
    }
    expect(liveWorld.retrofitOffer.active).toBe(false);
    expect(liveWorld.retrofitOffer.pendingDrafts).toBe(0);
    expect(liveWorld.retrofitOffer.sharedRerollsRemaining).toBe(0);
    expect(liveWorld.players[0].retrofits).toHaveLength(4);
    expect(liveWorld.players[1].retrofits).toHaveLength(4);

    dropInRec.recordTick(0, 0);
    step(liveWorld, 0, 0);
    const postPickHash = computeStateHash(liveWorld);
    expect(postPickHash).not.toBe(untouchedHash);

    const dropInReplay = dropInRec.finalize(postPickHash);
    for (const decoded of [
      decodeReplayJson(encodeReplayJson(dropInReplay)),
      decodeReplayBinary(encodeReplayBinary(dropInReplay)),
    ]) {
      expect(decoded.retrofitCommands).toEqual(tickZeroDrafts);
      expect(decoded.rules).toEqual(dropInRules);
      const okVerdict = verifyReplay(decoded, step, createDropInWorld, applyDropInCmd);
      expect(okVerdict).toEqual({
        ok: true,
        mismatchTick: -1,
        expectedHash: postPickHash,
        actualHash: postPickHash,
      });

      // Rejected command (extra reroll after shared reroll token is spent) MUST fail immediately!
      const badReroll: ReplayFileV3 = {
        ...decoded,
        retrofitCommands: [
          ...tickZeroDrafts.slice(0, 5),
          { atTick: 0, pilot: 1, action: 'reroll' },
          ...tickZeroDrafts.slice(5),
        ],
      };
      const rejectedReroll = verifyReplay(badReroll, step, createDropInWorld, applyDropInCmd);
      expect(rejectedReroll.ok).toBe(false);
      expect(rejectedReroll.mismatchTick).toBe(0);
      expect(rejectedReroll.reason).toContain('reroll');
      expect(rejectedReroll.reason).toContain('0');

      // Rejected command when no offer is active (tick 1) MUST also fail immediately!
      const badTick1: ReplayFileV3 = {
        ...decoded,
        retrofitCommands: [...tickZeroDrafts, { atTick: 1, pilot: 0, action: 'pick_0' }],
      };
      const rejectedLate = verifyReplay(badTick1, step, createDropInWorld, applyDropInCmd);
      expect(rejectedLate.ok).toBe(false);
      expect(rejectedLate.mismatchTick).toBe(1);
      expect(rejectedLate.reason).toContain('pick_0');
      expect(rejectedLate.reason).toContain('1');
    }
  });

  it('round-trips alreadyUnlockedBlueprints through JSON + FSHK and verification honours it', () => {
    const unlocked: readonly BlueprintId[] = ['bp_mod_shield_graze_siphon'];
    /** Stand-in for the boss first-clear branch: the recorded unlock list decides payout vs blueprint. */
    const stepWithFirstClear = (owned: readonly BlueprintId[]): ReplayStepFn => (world, p1, p2) => {
      step(world, p1, p2);
      if (world.tick !== 3) return;
      if (owned.includes(unlocked[0]!)) world.economy.currentSectorSalvage += 150;
      else world.economy.bankedRewards.newBlueprints.push(unlocked[0]!);
    };
    const recorder = new ReplayRecorder({ ...HEADER, alreadyUnlockedBlueprints: unlocked });
    const world = createWorldFromReplay({ ...HEADER, formatVersion: 3, mirrorRanks: createDefaultMirrorRanks(), alreadyUnlockedBlueprints: unlocked, inputs: [], retrofitCommands: [], checkpointHashes: [], finalStateHash: 0 });
    for (const [p1, p2] of INPUTS) {
      recorder.recordTick(p1, p2);
      stepWithFirstClear(unlocked)(world, p1, p2);
      if (world.tick === 3) recorder.recordCheckpoint(3, computeStateHash(world));
    }
    const replay = recorder.finalize(computeStateHash(world));
    expect(replay.alreadyUnlockedBlueprints).toEqual(unlocked);
    expect(replay.checkpointHashes.map((c) => c.tick)).toEqual([3]);

    for (const decoded of [decodeReplayJson(encodeReplayJson(replay)), decodeReplayBinary(encodeReplayBinary(replay))]) {
      expect(decoded).toEqual(replay);
      expect(decoded.alreadyUnlockedBlueprints).toEqual(unlocked);
      expect(verifyReplay(decoded, stepWithFirstClear(unlocked), createWorldFromReplay).ok).toBe(true);
      // Without the recorded list the step would have minted the blueprint instead: caught at tick 3.
      const blind = verifyReplay(decoded, stepWithFirstClear([]), createWorldFromReplay);
      expect(blind.ok).toBe(false);
      expect(blind.mismatchTick).toBe(3);
    }

    // Headers recorded without the field decode as "nothing unlocked"; a non-list is malformed.
    const legacy = buildReplay();
    const { alreadyUnlockedBlueprints: _omitted, alreadyClearedBossIds: _omittedCleared, ...withoutList } = legacy;
    expect(decodeReplayJson(JSON.stringify(withoutList))).toEqual({
      ...legacy,
      alreadyUnlockedBlueprints: [],
      alreadyClearedBossIds: [],
    });
    expect(() => decodeReplayJson(JSON.stringify({ ...withoutList, alreadyUnlockedBlueprints: 'bp_mod_shield_graze_siphon' }))).toThrow(/ReplayFileV3/);
    expect(() => decodeReplayJson(JSON.stringify({ ...withoutList, alreadyClearedBossIds: 'boss_s3_rail_fortress' }))).toThrow(/ReplayFileV3/);

    // Round-trip alreadyClearedBossIds through JSON + FSHK binary codecs.
    const clearedBosses: readonly BossId[] = ['boss_s1_colossus', 'boss_s3_rail_fortress'];
    const recCleared = new ReplayRecorder({ ...HEADER, alreadyUnlockedBlueprints: unlocked, alreadyClearedBossIds: clearedBosses });
    const repCleared = recCleared.finalize(0);
    expect(repCleared.alreadyClearedBossIds).toEqual(clearedBosses);
    for (const decoded of [
      decodeReplayJson(encodeReplayJson(repCleared)),
      decodeReplayBinary(encodeReplayBinary(repCleared)),
    ]) {
      expect(decoded).toEqual(repCleared);
      expect(decoded.alreadyClearedBossIds).toEqual(clearedBosses);
    }
  });

  it('rejects malformed binary headers and retrofit commands', () => {
    const replay = buildReplay();
    const bytes = encodeReplayBinary(replay);
    // magic(4) + version(2) + schema(2) + contentHash(4) + runSeed(4) + mode(1) + str(4 + 23) + finalSectorIndex(4) + startSegmentIndex(2) + practicePhase(1)
    const weaponLevelOffset = 4 + 2 + 2 + 4 + 4 + 1 + 4 + replay.sectorStart.length + 4 + 2 + 1;
    expect(bytes[weaponLevelOffset]).toBe(replay.startWeaponLevel);
    const badLevel = bytes.slice();
    badLevel[weaponLevelOffset] = 7;
    expect(() => decodeReplayBinary(badLevel)).toThrow(/startWeaponLevel 7/);
    const zeroLevel = bytes.slice();
    zeroLevel[weaponLevelOffset] = 0;
    expect(() => decodeReplayBinary(zeroLevel)).toThrow(/startWeaponLevel 0/);

    const noP1 = encodeReplayBinary({ ...replay, loadouts: [null, null] as unknown as ReplayFileV3['loadouts'] });
    expect(() => decodeReplayBinary(noP1)).toThrow(/P1 loadout missing/);

    // A lone retrofit command is the last record before checkpointCount(4) + finalStateHash(4).
    const lone = new ReplayRecorder(HEADER);
    lone.recordRetrofitCommand(RETROFIT_CMD);
    const cmdBytes = encodeReplayBinary(lone.finalize(0));
    cmdBytes[cmdBytes.length - 9] = 0xff;
    expect(() => decodeReplayBinary(cmdBytes)).toThrow(/unknown retrofit action at command 0/);
  });

  it('verifies a faithful replay and detects tampering', () => {
    const replay = buildReplay();
    const ok = verifyReplay(replay, step, createWorldFromReplay, applyRetrofit);
    expect(ok).toEqual({ ok: true, mismatchTick: -1, expectedHash: replay.finalStateHash, actualHash: replay.finalStateHash });
    expect(() => verifyReplay(replay, step, createWorldFromReplay)).not.toThrow();

    const midTickInput = replay.inputs.map((v, i) => (i === 2 ? (v ^ INPUT_BIT.RIGHT) & 0xffff : v));
    const mid = verifyReplay({ ...replay, inputs: midTickInput }, step, createWorldFromReplay, applyRetrofit);
    expect(mid.ok).toBe(false);
    expect(mid.mismatchTick).toBe(3);
    expect(mid.expectedHash).toBe(replay.checkpointHashes[1]!.hash);
    expect(mid.actualHash).not.toBe(mid.expectedHash);

    const lastTickInput = replay.inputs.map((v, i) => (i === 2 * INPUTS.length - 1 ? (v ^ INPUT_BIT.UP) & 0xffff : v));
    const late = verifyReplay({ ...replay, inputs: lastTickInput }, step, createWorldFromReplay, applyRetrofit);
    expect(late.ok).toBe(false);
    expect(late.mismatchTick).toBe(INPUTS.length);
    expect(late.expectedHash).toBe(replay.finalStateHash);

    const wrongCommand = verifyReplay(
      { ...replay, retrofitCommands: [{ ...RETROFIT_CMD, action: 'pick_0' }] },
      step,
      createWorldFromReplay,
      applyRetrofit,
    );
    expect(wrongCommand.ok).toBe(false);
    expect(wrongCommand.mismatchTick).toBe(3);

    const noRetrofitFn = verifyReplay(replay, step, createWorldFromReplay);
    expect(noRetrofitFn.ok).toBe(false);
    expect(noRetrofitFn.mismatchTick).toBe(2);

    const wrongSeed = verifyReplay({ ...replay, runSeed: 99 }, step, createWorldFromReplay, applyRetrofit);
    expect(wrongSeed.ok).toBe(false);
    expect(wrongSeed.mismatchTick).toBe(0);
  });
});
